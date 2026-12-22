-- Freelancer profile visibility controls: Public / Members only / Private.
-- Public directory remains discoverable only for profiles that opt into Public.
-- Signed-in members may discover Members-only profiles. Private profiles are
-- visible only to their owner through the owner-only RPC.

BEGIN;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS profile_visibility TEXT NOT NULL DEFAULT 'public';

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_profile_visibility_check;
ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_profile_visibility_check
    CHECK (profile_visibility IN ('public', 'members_only', 'private'));

-- Replace all legacy SELECT policies so permissive OR-combination cannot
-- override the visibility setting.
DROP POLICY IF EXISTS "Public can view basic profiles" ON public.profiles;
DROP POLICY IF EXISTS "Self or admin can view full profile" ON public.profiles;
DROP POLICY IF EXISTS profiles_public_read ON public.profiles;
DROP POLICY IF EXISTS profiles_member_public_read ON public.profiles;
DROP POLICY IF EXISTS profiles_member_own_read ON public.profiles;
DROP POLICY IF EXISTS profiles_member_read ON public.profiles;

CREATE POLICY profiles_public_read ON public.profiles
    FOR SELECT TO anon
    USING (role = 'freelancer' AND profile_visibility = 'public');

CREATE POLICY profiles_member_read ON public.profiles
    FOR SELECT TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR (role = 'freelancer' AND profile_visibility IN ('public', 'members_only'))
    );

-- Preserve the public view's existing column contract for frontend compatibility.
-- Visibility is enforced in the view predicate and the underlying RLS policy.
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT
    id,
    public_display_name AS full_name,
    avatar_url,
    role,
    location,
    bio,
    title,
    hourly_rate,
    skills,
    is_verified,
    created_at,
    has_resume,
    availability,
    availability_note,
    portfolio_url,
    NULL::text AS company_name,
    NULL::text AS company_industry,
    NULL::text AS company_size,
    NULL::text AS company_website,
    NULL::text AS company_description,
    (SELECT COUNT(*)::INT FROM public.portfolio_items pi WHERE pi.freelancer_id = p.id) AS portfolio_count
FROM public.profiles p
WHERE p.role = 'freelancer'
  AND (
      p.profile_visibility = 'public'
      OR (auth.uid() IS NOT NULL AND p.profile_visibility = 'members_only')
      OR p.id = auth.uid()
  );

ALTER VIEW public.public_profiles SET (security_invoker = on);
GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- Owner-only profile RPC is extended to include the visibility preference.
CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
    v_uid UUID := auth.uid();
    v_profile JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
    END IF;

    SELECT jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'role', p.role,
        'profile_visibility', p.profile_visibility,
        'avatar_url', p.avatar_url,
        'location', p.location,
        'bio', p.bio,
        'title', p.title,
        'hourly_rate', p.hourly_rate,
        'skills', p.skills,
        'is_verified', p.is_verified,
        'portfolio_url', p.portfolio_url,
        'email_notifications', (to_jsonb(p)->>'email_notifications')::BOOLEAN,
        'company_name', p.company_name,
        'company_industry', p.company_industry,
        'company_size', p.company_size,
        'company_website', p.company_website,
        'company_description', p.company_description,
        'created_at', p.created_at,
        'updated_at', p.updated_at
    )
    INTO v_profile
    FROM public.profiles p
    WHERE p.id = v_uid;

    RETURN v_profile;
END;
$fn$;

REVOKE ALL ON FUNCTION public.get_my_profile() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated;

CREATE OR REPLACE FUNCTION public.set_my_profile_visibility(p_visibility TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
    END IF;

    IF p_visibility NOT IN ('public', 'members_only', 'private') THEN
        RAISE EXCEPTION 'Invalid profile visibility.' USING ERRCODE = '22023';
    END IF;

    SELECT p.role INTO v_role
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF v_role IS DISTINCT FROM 'freelancer' THEN
        RAISE EXCEPTION 'Only freelancer profiles have public visibility settings.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.profiles
    SET profile_visibility = p_visibility,
        updated_at = now()
    WHERE id = v_uid;

    RETURN p_visibility;
END;
$fn$;

REVOKE ALL ON FUNCTION public.set_my_profile_visibility(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_profile_visibility(TEXT) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expected matrix:
-- anon: public freelancer profiles only.
-- authenticated: public + members_only freelancer profiles; never another
-- user's private profile.
-- owner: own private profile through get_my_profile and public_profiles.
-- client accounts: never listed in public_profiles at any visibility.
