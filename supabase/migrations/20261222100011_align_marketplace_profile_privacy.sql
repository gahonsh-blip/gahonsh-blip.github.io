-- Marketplace profile privacy alignment (Upwork / Fiverr / Freelancer patterns).
-- Public visitors may discover opted-in-by-default freelancer directory profiles,
-- but client identities/business details and full legal names are not public.
-- This migration changes schema only; apply to production only after PR review.

BEGIN;

-- 1) A public-safe display name: first name + last initial (or first name alone).
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS public_display_name TEXT;

CREATE OR REPLACE FUNCTION public.sync_profile_public_display_name()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
    v_name TEXT := btrim(COALESCE(NEW.full_name, ''));
    v_first TEXT;
    v_last TEXT;
BEGIN
    v_first := split_part(v_name, ' ', 1);
    v_last := reverse(split_part(reverse(v_name), ' ', 1));
    NEW.public_display_name := CASE
        WHEN v_name = '' THEN NULL
        WHEN position(' ' IN v_name) = 0 THEN v_first
        ELSE v_first || ' ' || left(v_last, 1) || '.'
    END;
    RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_sync_profile_public_display_name ON public.profiles;
CREATE TRIGGER trg_sync_profile_public_display_name
    BEFORE INSERT OR UPDATE OF full_name ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.sync_profile_public_display_name();

UPDATE public.profiles
SET public_display_name =
    CASE
        WHEN position(' ' IN btrim(full_name)) = 0 THEN split_part(btrim(full_name), ' ', 1)
        ELSE split_part(btrim(full_name), ' ', 1) || ' ' ||
             left(reverse(split_part(reverse(btrim(full_name)), ' ', 1)), 1) || '.'
    END
WHERE public_display_name IS DISTINCT FROM
    CASE
        WHEN position(' ' IN btrim(full_name)) = 0 THEN split_part(btrim(full_name), ' ', 1)
        ELSE split_part(btrim(full_name), ' ', 1) || ' ' ||
             left(reverse(split_part(reverse(btrim(full_name)), ' ', 1)), 1) || '.'
    END;

REVOKE ALL ON FUNCTION public.sync_profile_public_display_name() FROM PUBLIC, anon, authenticated;

-- 2) Separate public directory visibility from the private account table.
-- Remove the original permissive bootstrap policy as well. It is named
-- differently from the later repair policy and USING (true) would OR with
-- the restricted policies below, exposing client/admin rows on fresh installs.
DROP POLICY IF EXISTS "Public can view basic profiles" ON public.profiles;
DROP POLICY IF EXISTS "Self or admin can view full profile" ON public.profiles;
DROP POLICY IF EXISTS profiles_public_read ON public.profiles;
DROP POLICY IF EXISTS profiles_member_own_read ON public.profiles;
DROP POLICY IF EXISTS profiles_member_public_read ON public.profiles;

CREATE POLICY profiles_public_read ON public.profiles
    FOR SELECT TO anon
    USING (role = 'freelancer');

CREATE POLICY profiles_member_public_read ON public.profiles
    FOR SELECT TO authenticated
    USING (role = 'freelancer');

CREATE POLICY profiles_member_own_read ON public.profiles
    FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()));

-- The view remains security_invoker. It returns freelancer directory fields
-- only; client/company columns remain in the view shape for compatibility but
-- are NULL and no client rows are visible through this public surface.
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
WHERE p.role = 'freelancer';

ALTER VIEW public.public_profiles SET (security_invoker = on);
GRANT SELECT ON public.public_profiles TO anon, authenticated;
GRANT SELECT (public_display_name) ON public.profiles TO anon, authenticated;

-- Neither anonymous nor authenticated members may read legal names directly
-- from the base table. Owners use the authenticated get_my_profile() RPC.
REVOKE SELECT (full_name) ON public.profiles FROM anon, authenticated;
REVOKE SELECT (company_name, company_industry, company_size,
               company_website, company_description)
ON public.profiles FROM anon;

-- 3) Owner profile reads must not require a table-wide full_name grant.
-- The base-table column is revoked from both public roles; this RPC returns
-- only the authenticated caller's own editable profile fields.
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
        'avatar_url', p.avatar_url,
        'role', p.role,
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

-- The public worker-summary RPC remains intentionally callable by anon, but
-- it must not inherit a mutable search_path from the caller.
ALTER FUNCTION public.get_worker_record(UUID) SET search_path = '';

-- 4) Client records are member-only and deliberately minimal.
CREATE OR REPLACE FUNCTION public.get_client_record(p_client_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_profile JSONB;
    v_summary JSONB;
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
    END IF;

    -- Limit client summaries to the account owner and members with a real
    -- marketplace relationship; authenticated access alone is not sufficient.
    IF p_client_id IS DISTINCT FROM v_uid
       AND NOT EXISTS (
           SELECT 1
           FROM public.proposals pr
           JOIN public.jobs j ON j.id = pr.job_id
           WHERE j.client_id = p_client_id
             AND pr.freelancer_id = v_uid
             AND pr.status IN ('submitted', 'shortlisted', 'accepted')
       )
       AND NOT EXISTS (
           SELECT 1
           FROM public.contracts c
           WHERE c.client_id = p_client_id
             AND c.freelancer_id = v_uid
       ) THEN
        RETURN NULL;
    END IF;

    SELECT jsonb_build_object(
        'id', p.id,
        'full_name', split_part(btrim(p.full_name), ' ', 1),
        'avatar_url', p.avatar_url,
        'member_since', p.created_at
    )
    INTO v_profile
    FROM public.profiles p
    WHERE p.id = p_client_id
      AND p.role = 'client';

    IF v_profile IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT jsonb_build_object(
        'jobs_posted', COUNT(*) FILTER (WHERE j.status <> 'draft'),
        'open_jobs', COUNT(*) FILTER (WHERE j.status = 'open'),
        'in_progress_jobs', COUNT(*) FILTER (WHERE j.status = 'in_progress'),
        'completed_jobs', COUNT(*) FILTER (WHERE j.status = 'completed'),
        'cancelled_jobs', COUNT(*) FILTER (WHERE j.status = 'cancelled'),
        'hires', (SELECT COUNT(*) FROM public.contracts c WHERE c.client_id = p_client_id)
    )
    INTO v_summary
    FROM public.jobs j
    WHERE j.client_id = p_client_id;

    RETURN jsonb_build_object('profile', v_profile, 'summary', v_summary);
END;
$$;

REVOKE ALL ON FUNCTION public.get_client_record(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_client_record(UUID) TO authenticated;

-- get_my_record is private and must still work for a client whose row is no
-- longer present in the public freelancer-only directory.
CREATE OR REPLACE FUNCTION public.get_my_record()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_profile JSONB;
    v_worker JSONB;
    v_worker_private JSONB;
    v_client_summary JSONB;
    v_recent_jobs JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Please sign in to view your record.' USING ERRCODE = '28000';
    END IF;

    SELECT jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'role', p.role,
        'title', p.title,
        'avatar_url', p.avatar_url,
        'member_since', p.created_at
    ) INTO v_profile
    FROM public.profiles p
    WHERE p.id = v_uid;

    v_worker := public.get_worker_record(v_uid);

    SELECT jsonb_build_object(
        'total_earned', COALESCE(SUM(c.agreed_amount) FILTER (WHERE c.status = 'completed' OR j.status = 'completed'), 0),
        'recent', COALESCE((
            SELECT jsonb_agg(item ORDER BY completed_at DESC)
            FROM (
                SELECT jsonb_build_object(
                    'job_id', j2.id,
                    'title', j2.title,
                    'category', j2.category,
                    'amount', c2.agreed_amount,
                    'completed_at', COALESCE(c2.updated_at, j2.updated_at)
                ) AS item,
                COALESCE(c2.updated_at, j2.updated_at) AS completed_at
                FROM public.contracts c2
                JOIN public.jobs j2 ON j2.id = c2.job_id
                WHERE c2.freelancer_id = v_uid
                  AND (c2.status = 'completed' OR j2.status = 'completed')
                ORDER BY COALESCE(c2.updated_at, j2.updated_at) DESC
                LIMIT 10
            ) r
        ), '[]'::jsonb)
    ) INTO v_worker_private
    FROM public.contracts c
    JOIN public.jobs j ON j.id = c.job_id
    WHERE c.freelancer_id = v_uid;

    IF v_worker IS NOT NULL THEN
        v_worker := v_worker || jsonb_build_object(
            'earnings', COALESCE((v_worker_private->>'total_earned')::NUMERIC, 0),
            'recent', COALESCE(v_worker_private->'recent', '[]'::jsonb)
        );
    END IF;

    SELECT jsonb_build_object(
        'jobs_posted', COUNT(*) FILTER (WHERE j.status <> 'draft'),
        'open_jobs', COUNT(*) FILTER (WHERE j.status = 'open'),
        'in_progress_jobs', COUNT(*) FILTER (WHERE j.status = 'in_progress'),
        'completed_jobs', COUNT(*) FILTER (WHERE j.status = 'completed'),
        'cancelled_jobs', COUNT(*) FILTER (WHERE j.status = 'cancelled'),
        'hires', (SELECT COUNT(*) FROM public.contracts c WHERE c.client_id = v_uid),
        'total_spent', COALESCE((SELECT SUM(c.agreed_amount) FROM public.contracts c WHERE c.client_id = v_uid AND c.status = 'completed'), 0),
        'active_contracts', (SELECT COUNT(*) FROM public.contracts c WHERE c.client_id = v_uid AND c.status = 'active')
    ) INTO v_client_summary
    FROM public.jobs j
    WHERE j.client_id = v_uid;

    SELECT COALESCE(jsonb_agg(item ORDER BY created_at DESC), '[]'::jsonb)
    INTO v_recent_jobs
    FROM (
        SELECT jsonb_build_object(
            'job_id', j.id,
            'title', j.title,
            'status', j.status,
            'created_at', j.created_at,
            'budget_min', j.budget_min,
            'budget_max', j.budget_max,
            'contract_status', c.status,
            'contract_amount', c.agreed_amount,
            'hired_freelancer', CASE WHEN f.id IS NULL THEN NULL ELSE jsonb_build_object('id', f.id, 'full_name', f.full_name) END
        ) AS item,
        j.created_at
        FROM public.jobs j
        LEFT JOIN public.contracts c ON c.job_id = j.id AND c.client_id = v_uid
        LEFT JOIN public.profiles f ON f.id = c.freelancer_id
        WHERE j.client_id = v_uid
        ORDER BY j.created_at DESC
        LIMIT 20
    ) recent;

    RETURN jsonb_build_object(
        'profile', v_profile,
        'worker', v_worker,
        'client', jsonb_build_object('summary', v_client_summary, 'recent_jobs', v_recent_jobs)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_record() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_record() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verification (run with anon and authenticated JWTs after review/deployment):
-- anon: public_profiles returns freelancer rows with masked names; no client rows.
-- anon: get_client_record(uuid) fails with permission denied.
-- authenticated: get_client_record(uuid) returns first name + public activity counts only.
-- authenticated: get_my_record() still returns the caller's own private record.
-- Neither role can read profiles.full_name or company fields as anon.
