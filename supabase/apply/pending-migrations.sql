-- GAHONSH marketplace: verified pending migrations
-- Generated 2026-12-15T08:22:43.401Z from migration-status.json
-- Project: evdpmombgymthzqegqwr
-- Live migration ledger checked on 2026-12-15.
-- Re-check the live ledger immediately before applying this file.
-- Only staged files under supabase/pending/ are eligible for application.
-- Blocked (never auto-apply): supabase/blocked/20261207010000_add_clamav_async_quarantine.sql
-- Blocked (never auto-apply): supabase/blocked/20261222080000_align_marketplace_profile_privacy.sql
-- Profile privacy change requires relationship-scoped client RPC authorization, CI and owner approval.
-- It would quarantine existing R2 files while no Cloudflare Queue consumer exists.
-- Superseded (archived): supabase/archive/superseded/20261124000000_harden_profiles_read_access.sql
-- Pending: supabase/pending/20261206090000_add_daily_security_posture_cron.sql
-- This installs pg_cron and schedules twice-daily security snapshots; owner approval is required.

-- =========================================================================
-- supabase/pending/20261206090000_add_daily_security_posture_cron.sql
-- =========================================================================
-- GAHONSH: private, read-only Supabase security posture snapshots.
-- Runs twice daily at 02:30 and 14:30 UTC (08:00 and 20:00 Asia/Kolkata).
-- Does not read customer rows, modify application tables, or call paid services.

-- pg_cron is available on Supabase but not in the local PGlite test
-- runtime. Install it only where the extension is offered; the private audit
-- table remains useful in every environment.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA cron TO postgres';
  END IF;
END
$$;

create schema if not exists ops_private;
revoke all on schema ops_private from public, anon, authenticated;

create table if not exists ops_private.security_audit_snapshots (
  id bigint generated always as identity primary key,
  checked_at timestamptz not null default now(),
  public_security_definer_count integer not null,
  anon_executable_security_definer_count integer not null,
  authenticated_executable_security_definer_count integer not null,
  public_rls_disabled_table_count integer not null,
  public_rls_enabled_without_policy_count integer not null,
  audit_scope text not null default 'catalog-only; no application rows read'
);

revoke all on table ops_private.security_audit_snapshots from public, anon, authenticated;
revoke all on all sequences in schema ops_private from public, anon, authenticated;

comment on table ops_private.security_audit_snapshots is
  'Private twice-daily catalog-only security posture counts; no customer data.';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
  'gah-onsh-security-posture-snapshot',
  '30 2,14 * * *',
  $audit$
    with function_stats as (
      select
        count(*) filter (where p.prosecdef)::integer as definer_total,
        count(*) filter (
          where p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE')
        )::integer as anon_exec_total,
        count(*) filter (
          where p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE')
        )::integer as authenticated_exec_total
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
    ),
    table_stats as (
      select
        count(*) filter (where not c.relrowsecurity)::integer as rls_disabled_total,
        count(*) filter (
          where c.relrowsecurity
            and not exists (select 1 from pg_policy pol where pol.polrelid = c.oid)
        )::integer as rls_without_policy_total
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind in ('r', 'p')
    )
    insert into ops_private.security_audit_snapshots (
      checked_at,
      public_security_definer_count,
      anon_executable_security_definer_count,
      authenticated_executable_security_definer_count,
      public_rls_disabled_table_count,
      public_rls_enabled_without_policy_count
    )
    select
      now(),
      f.definer_total,
      f.anon_exec_total,
      f.authenticated_exec_total,
      t.rls_disabled_total,
      t.rls_without_policy_total
    from function_stats f
    cross join table_stats t;
  $audit$
);
  ELSE
    RAISE NOTICE 'pg_cron is unavailable in this database; the daily snapshot schedule was not created.';
  END IF;
END
$$;

-- Source: supabase/pending/20261222120000_add_profile_visibility_controls.sql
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

