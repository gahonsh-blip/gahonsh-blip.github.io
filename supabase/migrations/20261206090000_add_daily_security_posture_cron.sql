-- GAHONSH: private, read-only Supabase security posture snapshots.
-- Runs twice daily at 02:30 and 14:30 UTC (08:00 and 20:00 Asia/Kolkata).
-- Does not read customer rows, modify application tables, or call paid services.

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;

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

select cron.schedule(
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
