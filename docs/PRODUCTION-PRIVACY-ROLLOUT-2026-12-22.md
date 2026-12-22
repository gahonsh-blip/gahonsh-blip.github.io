# Production Privacy Rollout Runbook — 22 December 2026

Repository: `gahonsh-blip/gahonsh-blip.github.io`  
Related implementation: PR #240  
Migration: `supabase/blocked/20261222080000_align_marketplace_profile_privacy.sql`  
Production project reference: `evdpmombgymthzqegqwr`

## Status

- Repository implementation and regression coverage: merged in PR #240.
- Main CI: run #2197 passed (lint, build, test suite, PostgreSQL SQL regression).
- Disposable PostgreSQL 16 migration/authorization integration test: passed in PR #240 CI.
- Separate live staging project: NOT AVAILABLE / NOT RUN. Only the connected production project was available for read-only inspection.
- Production migration: NOT APPLIED. The migration remains in `supabase/blocked/`.
- Production privacy exposure: CONFIRMED; owner-approved rollout is still required.

## Live findings from read-only inspection

Observed on 22 December 2026:
- `profiles_public_read` remains a permissive SELECT policy with `USING (true)` for anon and authenticated.
- Anonymous column grants include `profiles.full_name` and five client-company columns.
- `public_profiles` still returns full_name and the five company fields without the intended freelancer-only filter.
- `get_client_record(uuid)` and `get_worker_record(uuid)` are SECURITY DEFINER and executable by anon and authenticated.
- Both live functions currently have `search_path=public, pg_temp`.
- The proposed privacy migration is absent from the live migration ledger.

Do not treat the repository merge as proof that production is fixed.

## Required release gates

### Gate 1 — staging environment

A separate Supabase staging project must be provisioned by the owner and connected with least-privilege credentials. Do not use production data. Use synthetic accounts only:
- anonymous visitor;
- freelancer A and freelancer B;
- client A and unrelated client B;
- admin test account.

If no staging project is available, stop here. Disposable PostgreSQL CI is valuable but is not a substitute for a Supabase staging project with the same Data API/Auth/RLS behavior.

### Gate 2 — pre-migration snapshot

Before applying the migration in staging:
1. Export the current migration ledger and schema-only backup.
2. Record current grants, RLS policies, view definition, and function definitions for `profiles`, `public_profiles`, `get_client_record`, `get_worker_record`, and `get_my_record`.
3. Confirm a rollback operator and tested restore procedure.
4. Confirm the frontend branch expected to run against the new schema is deployed to staging.

### Gate 3 — apply to staging only

Move/copy the reviewed blocked migration into the staging migration workflow only after the owner approves the staging change. Apply using the project's normal migration process. Do not paste unreviewed SQL into production.

### Gate 4 — role-scoped verification

Expected results:
- Anonymous visitor can discover only approved public freelancer fields.
- Anonymous visitor cannot enumerate client or admin profile rows.
- Anonymous visitor cannot read legal full names or company identity fields.
- Anonymous visitor cannot execute the private client-record RPC.
- Public worker summary, if retained, returns only allowlisted public aggregate data.
- Freelancer A cannot read Client B's private summary.
- A freelancer with a submitted, shortlisted, or accepted proposal can see only the relationship-approved client summary.
- Rejected/withdrawn proposal alone grants no client-summary access.
- Client A can see the full hired freelancer name only inside Client A's own private Records response.
- A user can read their own full profile through the owner-only profile RPC.
- Admin access is restricted to the intended admin role and is audited.
- Public job feed, client cards, proposals, contracts, and private Records flows still work.

### Gate 5 — staging browser E2E

Run two-account browser tests with synthetic data:
1. Anonymous visitor opens freelancer directory and public job detail.
2. Freelancer A views a public freelancer profile.
3. Freelancer A views a related client card after submitting a proposal.
4. Freelancer B attempts the same client record without a qualifying relationship and is denied.
5. Client A opens their own private Records and sees the hired freelancer's full name.
6. Client B attempts to access Client A's records and is denied.
7. Admin-only views and actions are tested with an admin test account.

Capture request/response evidence with all tokens, emails, names and identifiers redacted.

### Gate 6 — production owner approval

Production rollout is a separate sensitive action. Before applying:
- attach the successful staging run and test evidence;
- review the exact migration diff and expected ACL/RLS changes;
- confirm a current backup and rollback plan;
- obtain explicit owner approval for the production migration window.

After approval, apply through the established migration process, then run read-only role-scoped probes and verify the migration ledger. If any expected check fails, stop and invoke the approved rollback plan. Never improvise a destructive rollback.

## Rollback principles

- Do not restore broad `USING (true)` policies or public full-name/company grants as a quick fix.
- Prefer a tested forward repair migration if the schema has advanced.
- Preserve audit evidence and migration history.
- Roll back application code only if the staging-tested compatibility plan explicitly requires it.
- Never delete production profiles, jobs, proposals, contracts, payments, or user records as part of privacy rollback.

## Owner actions required

1. Provide/authorize a separate staging Supabase project (no production data).
2. Confirm a safe staging test account set or authorize synthetic accounts.
3. Review and approve staging application of the blocked migration.
4. After staging evidence is attached, separately approve production rollout.

Until these gates are satisfied, production privacy status remains **BLOCKED — owner approval and staging environment required**.
