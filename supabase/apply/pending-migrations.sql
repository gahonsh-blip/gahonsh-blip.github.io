-- GAHONSH marketplace: verified pending migrations
-- Generated 2026-12-15T08:12:15.086Z from migration-status.json
-- Project: evdpmombgymthzqegqwr
-- Inventory reconciled against live Supabase migration ledger on 2026-12-15.
-- Re-check the live migration ledger immediately before applying.
-- Blocked (do not apply): 20261207010000_add_clamav_async_quarantine.sql
-- It would quarantine existing R2 files while no Cloudflare Queue consumer exists.


-- ========================================================================
-- 20261206090000_add_daily_security_posture_cron.sql
-- ========================================================================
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


-- ========================================================================
-- 20261217000000_add_media_library.sql
-- ========================================================================
-- The owner console's media library was browser-local: rows disappeared on a
-- different device and the public site could not use them. This table keeps
-- the same small record (URL + caption) on the server. It is admin-only for
-- both reads and writes; the URL is a reference, so no Storage bucket or file
-- bytes are involved.
CREATE TABLE IF NOT EXISTS public.media_library (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    url TEXT NOT NULL CHECK (url ~* '^https?://[^[:space:]"<>]+$' AND char_length(url) <= 2048),
    caption TEXT CHECK (caption IS NULL OR char_length(btrim(caption)) BETWEEN 1 AND 300),
    created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS media_library_created_by_idx
    ON public.media_library (created_by);
CREATE INDEX IF NOT EXISTS media_library_created_idx
    ON public.media_library (created_at DESC);

REVOKE ALL ON public.media_library FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.media_library TO authenticated;

ALTER TABLE public.media_library ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_library_admin_read ON public.media_library;
CREATE POLICY media_library_admin_read ON public.media_library FOR SELECT
TO authenticated
USING ((select public.is_admin()));

DROP POLICY IF EXISTS media_library_admin_insert ON public.media_library;
CREATE POLICY media_library_admin_insert ON public.media_library FOR INSERT
TO authenticated
WITH CHECK ((select public.is_admin()) AND created_by = (select auth.uid()));

DROP POLICY IF EXISTS media_library_admin_delete ON public.media_library;
CREATE POLICY media_library_admin_delete ON public.media_library FOR DELETE
TO authenticated
USING ((select public.is_admin()));

