# Supabase Security Advisor — December 2026

The advisor runs against the **deployed** project, not the repository. It lists
patterns that are worth a look; most are expected here, and a few need an owner
action. This file records what each finding means, what the committed schema
already guarantees, and the exact query or command that settles it.

Run the advisor from **Supabase Dashboard -> Advisors -> Security**. The
committed checks (`npm run check:sql`) prove the schema itself has no duplicate
index, no multiple permissive policy and no definer function without a pinned
`search_path`; a finding that survives that run is either a live-only object or
a pattern the advisor cannot see the intent behind.

## Findings and disposition

| Finding | Count | Risk | Disposition |
| --- | ---: | --- | --- |
| Anonymous `SECURITY DEFINER` functions | 18 | Low if each is a read helper | Expected. `check:sql` fails if `anon` can execute anything outside `is_admin`, `can_access_job_files`, `can_upload_job_files`, `get_worker_record`, `get_client_record`. Confirm the list with the query below. |
| Authenticated `SECURITY DEFINER` functions | 36 | Medium if one writes without a gate | Expected for the RPCs the portal calls. Each must start with `auth.uid()` and compare with `IS DISTINCT FROM`; `check:sql` fails the unsafe `<>` form. Review any name you do not recognise. |
| Leaked Password Protection Disabled | 1 | Medium | **Owner action.** Dashboard -> Authentication -> Providers -> Email -> enable *Leaked password protection*. This is a project setting, not SQL. |
| Mutable Search Path | 1 | Medium | The committed schema pins `search_path` on every definer function and `check:sql` now asserts it. The live finding is a function created outside the schema or by an older migration. Identify it with the query below and fix it with `ALTER FUNCTION`. |
| RLS Initialization Plan | 29 | Performance | Policies should call `(select auth.uid())`, not bare `auth.uid()`, so Postgres evaluates it once per statement. `check:sql` fails a policy that uses the bare call. The live count can include tables not in this repository's schema. |
| Duplicate Indexes | 5 | Low (write cost) | `check:sql` fails two indexes with the same definition, including after every migration. A live duplicate is usually a leftover from an earlier manual index. Identify and drop the redundant one. |
| Multiple Permissive Policies | 3 | Low if same intent | Two permissive policies for one command are OR-ed, which can widen access. `check:sql` fails a second permissive policy for the same command on the same table. Identify and consolidate. |

## Diagnostic queries

Paste these into the SQL editor. They only read the catalog.

### Definer functions without a pinned search_path

```sql
select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and not exists (
      select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c
      where c like 'search_path=%'
  );
```

Fix each one:

```sql
alter function public.<name>(<args>) set search_path = public, pg_temp;
```

### Anonymous and authenticated definer functions

```sql
select p.proname,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and p.prorettype <> 'trigger'::regtype
order by p.proname;
```

`anon = true` is only acceptable for the five read helpers listed above.
Everything else should be `revoke execute ... from anon, authenticated` and
granted by name where a member needs it.

### Duplicate indexes

```sql
select indrelid::regclass as table_name,
       array_agg(indexrelid::regclass) as indexes,
       indkey, indclass
from pg_index
where indrelid::regclass::text like 'public.%'
group by indrelid, indkey, indclass
having count(*) > 1;
```

Drop the newer or unused member of each pair after confirming with
`pg_stat_user_indexes.idx_scan`.

### Multiple permissive policies for one command

```sql
select schemaname, tablename, cmd, count(*) as policies
from pg_policies
where schemaname = 'public' and permissive = 'PERMISSIVE'
group by schemaname, tablename, cmd
having count(*) > 1;
```

Consolidate with `drop policy` and one policy that states the full rule.

### RLS policies that call auth.uid() bare

```sql
select schemaname, tablename, policyname
from pg_policies
where schemaname = 'public'
  and (qual like '%auth.uid()%' or with_check like '%auth.uid()%')
  and qual not like '%(select auth.uid())%';
```

Rewrite the predicate as `(select auth.uid())`.

## What the repository already guarantees

`npm run check:sql` loads `docs/marketplace-schema.sql` and every migration into
a real PostgreSQL and asserts:

- every public table has RLS enabled;
- every public view is `security_invoker = on`;
- every definer function pins `search_path`;
- no definer function compares a column with `auth.uid()` using `<>`;
- `anon` can execute only the five public read helpers;
- no two indexes share a definition, before and after the migrations;
- no two permissive policies exist for one command, before and after the
  migrations.

A live finding that contradicts one of those is a deployment gap: apply
`docs/marketplace-schema.sql` and re-run `npm run check:live` and
`npm run check:live-security`.
