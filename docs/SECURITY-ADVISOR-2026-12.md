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


## Live deployment recheck — 7 December 2026 (08:00 IST)

This dated snapshot supersedes the older counts above where they differ. It is based on the live Supabase Security Advisor and read-only PostgreSQL catalog queries; it does not change any privileges or policies.

| Live check | Observed result |
| --- | --- |
| Anonymous-executable public SECURITY DEFINER functions | 3: `get_client_record(uuid)`, `get_worker_record(uuid)`, `is_admin()` |
| Authenticated-executable public SECURITY DEFINER functions | 25 |
| RLS-enabled public tables without policies | 3: `email_outbox`, `payment_events`, `payment_orders` (default deny; service-role workflow must be verified) |
| Leaked password protection | Disabled; owner action required |
| Unused-index notices | 38 (informational; do not drop without workload evidence) |
| pg_cron extension | Not installed; no cron schedule can be assumed active |

The three anonymous-callable functions were inspected individually. `get_client_record` reads the public profile view and aggregate job/contract counts; `get_worker_record` reads public profile, rating and portfolio/work-summary information; `is_admin()` returns whether the current Auth user is an admin and evaluates false for a null anonymous identity. These appear intended as public profile helpers, but keep their response fields public-only and retain regression tests. The Advisor warning is still real and should be documented as an explicit public API exception, not described as a confirmed private-data leak.

### Additional live Storage finding — owner review required

The live `storage.objects` policy named `Authenticated users can read resumes` has predicate only `bucket_id = 'resumes'` and applies to the `authenticated` role. It does not restrict SELECT to the resume owner, an employer viewing a specific applicant, or an admin. The bucket is private, but this policy grants every signed-in account the policy-level ability to read objects in that bucket if the object path is known or discovered. Treat this as a **high-priority resume confidentiality / IDOR risk** until the intended access model is confirmed and a two-account test proves otherwise.

Do not change the policy in this documentation PR. The owner must approve a separate migration defining exactly who may read a resume (owner, relevant job applicant/recruiter relationship, and admin if appropriate), with least privilege and tests for anonymous, unrelated authenticated, owner, and authorized recruiter identities.

### Current Edge Function boundary review

- `scan-file-transfer`: active, JWT verification enabled; server-side ZIP checks include entry count/expanded size, blocked launchers, path traversal, symlink, nested archive, encrypted ZIP, and .git metadata checks.
- `payment-webhook`: active, platform JWT verification disabled as expected for a provider callback; handler rejects missing secret, verifies HMAC-SHA256 over the raw body before parsing, requires event id/type, and writes via an idempotent service-role RPC. Provider-specific live secret configuration and signed provider delivery were not tested.
- `send-email`: active, platform JWT verification disabled but requires a separate `EMAIL_DRAIN_SECRET` header before claiming mail; actual secret presence and cron invocation were not tested.
- `create-payment-order`: active, JWT verification enabled; verifies the supplied bearer token, loads amount from the contract server-side, checks the caller is the contract client and reserves one pending order. No live payment was attempted.

### Corrections to the earlier baseline counts

The previous table's counts (18 anonymous / 36 authenticated definer functions) are stale for the current deployment. Current observed counts are 3 / 25. The five-function allow-list mentioned above describes the repository's broader intended policy, not the current live anonymous-executable set; only the three listed functions currently have anonymous EXECUTE. Current unused-index count is 38, not the older count of 5 shown in the baseline table. Always re-query the live Advisor before acting.
