# Security fixes from the 2 December 2026 audit

Every finding below is either fixed in SQL that ships in this repo, or is a
dashboard setting with the exact switch named. Nothing here needs a code change
to reason about.

## P0-1 — `complete_contract()` reachable anonymously (fixed)

The old guard was:

```sql
IF v_contract.client_id <> auth.uid() AND NOT public.is_admin() THEN
```

For an anonymous caller `auth.uid()` is NULL, so `client_id <> NULL` is NULL, not
TRUE, and the branch never fires. The function then completed a contract with no
owner check.

Fixed in `supabase/migrations/20261203010000_p0_security_hardening.sql`:

- `IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated.'` first
- `client_id IS DISTINCT FROM v_uid` so NULL can never pass
- `REVOKE ALL ... FROM PUBLIC` and grant only to `authenticated`

## P0-2 — SECURITY DEFINER views bypassed RLS (fixed)

`public.public_profiles` gets `ALTER VIEW ... SET (security_invoker = true)`, so
the caller's RLS applies instead of the view owner's rights. The migration also
raises a notice if `public_profiles` exposes `email`, `phone` or `phone_number`,
because contact details must never be public.

`worker_ratings` could not follow: an invoker view returns nothing to a visitor,
because `contracts` and `reviews` are party-only. It is now a table maintained by
triggers on those two tables, so the aggregate is public and the base rows stay
private. `admin_profiles` became a gated `SECURITY DEFINER` function for the same
reason (it reads `email`). No public view is owner-privileged any more.

## P0-3 — SECURITY DEFINER functions executable by `anon` (fixed)

The migration loops over every non-trigger SECURITY DEFINER function in `public`
and runs `REVOKE ALL FROM PUBLIC, anon` then `GRANT EXECUTE TO authenticated`.
That covers `complete_contract`, `set_proposal_status`, `notify_user`,
`get_worker_record`, `get_client_record`, `can_access_job_files`,
`can_upload_job_files` and the rest without needing each body rewritten.

## P1 — Migrations in the repo but not live

`scripts/build-apply-sql.mjs` concatenates the pending migrations into one
paste-ready file, in order:

```
npm run sql:apply          # writes supabase/apply/pending-migrations.sql
```

It contains:

1. `20261202000000_add_verification_and_timesheets.sql` (verification requests,
   timesheets, success score)
2. `20261203000000_add_escrow_disputes_reports.sql` (escrow states, disputes,
   job reports)
3. `20261203010000_p0_security_hardening.sql` (the three fixes above)

Paste the whole file once into the Supabase SQL editor for the production
project. It is idempotent: `IF NOT EXISTS`, `CREATE OR REPLACE`, `DO $$ ... $$`
guards, so running it twice is safe.

## Dashboard settings that SQL cannot change

| Setting | Where | Action |
| --- | --- | --- |
| Leaked password protection | Authentication → Providers → Email | Turn on "Prevent use of leaked passwords" |
| RLS performance warnings (23) | Database → Advisors | Wrap `auth.uid()` as `(select auth.uid())` when editing those policies; performance only |

## Development quality

The audit was right that `npm run lint` and `npm run build` printed a fixed
string. Both are real now:

- `scripts/lint.mjs` parses every `.js`/`.mjs` file (ESM aware), rejects
  duplicate element ids, unbalanced `div`/`section`/`article`/`main`, and any
  internal `.html` link with no target. Exit code 1 blocks a release.
- `scripts/build.mjs` runs the lint, checks the twelve required pages exist,
  checks the sitemap lists every public page, and checks each shipped `.sql`
  file has balanced `$$` blocks. Current state: 30 JS files, 24 HTML pages, 0
  errors.

Two pages had no viewport meta (`home.html`, `dasbord.html`) and were fixed, so
mobile layout is no longer zoomed out on those.

## What is still not real

Payments. There is no gateway, no wallet, no funded milestone and no automatic
payout: `fees.html` publishes the policy and the calculator, and the escrow
columns exist once the migration runs, but money does not move until a payment
provider is connected. Calling it escrow before that would be a claim the code
cannot back.
