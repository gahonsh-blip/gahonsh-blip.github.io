# Production Privacy Rollout Runbook — 22 December 2026

Repository: `gahonsh-blip/gahonsh-blip.github.io`  
Implementation: PR #240  
Documentation and advisor triage: PR #243  
Production migrations: `20261222100011_align_marketplace_profile_privacy.sql` and `20261222100604_combine_profile_select_policies.sql`  
Production project: `evdpmombgymthzqegqwr`

## Final status

- PR #240: merged; profile privacy code and PostgreSQL 16 role-based regression coverage included.
- PR #243: merged after Marketplace CI run #2203 passed (lint, build, PostgreSQL setup and test suite).
- Production migration `20261222100011_align_marketplace_profile_privacy`: **APPLIED** on 22 December 2026.\n- Production migration `20261222100604_combine_profile_select_policies`: **APPLIED** on 22 December 2026; combines the two authenticated profile SELECT policies without changing access semantics.
- Live catalog and anonymous-role verification: **PASSED**.
- Separate Supabase staging project: not available in the connected account. No separate Supabase staging browser run is claimed.
- Two-account browser E2E: deferred, consistent with the user's earlier instruction to defer two-account login testing. Synthetic role-based PostgreSQL regression tests passed in PR #240 CI.
- No Auth configuration, payment data, user records, secrets or billing settings were changed by this migration.

## Confirmed production issue and remediation

Before the migration, live inspection confirmed:
- `profiles_public_read` used `USING (true)` for anon and authenticated.
- Anonymous had SELECT grants for `profiles.full_name` and five company fields.
- `public_profiles` exposed full names and company columns without a freelancer-only filter.
- `get_client_record(uuid)` was a SECURITY DEFINER RPC executable by anon.
- The two record RPCs used `search_path=public, pg_temp`.

The applied migration:
1. Adds and maintains `public_display_name` (first name + last initial).
2. Replaces permissive profile policies with freelancer-only public visibility and authenticated own-row visibility.
3. Makes `public_profiles` a `security_invoker` view with freelancer rows only; company fields are NULL in the public view.
4. Revokes direct full-name SELECT from anon and authenticated, and revokes anonymous company-field SELECT.
5. Adds authenticated owner-only `get_my_profile()`.
6. Revokes anonymous execution of `get_client_record()` and adds authentication plus proposal/contract relationship checks.
7. Pins the affected SECURITY DEFINER record RPCs to an empty search path.\n8. Consolidates authenticated profile SELECT access into one policy, retaining public freelancer rows plus the caller's own row.

## Production verification evidence

Read-only checks were run after the migration:

| Check | Result |
|---|---|
| Migration ledger contains `20261222100011_align_marketplace_profile_privacy` | PASS |
| Profile SELECT policies | PASS — anon sees freelancer rows only; authenticated has one combined own-row-or-freelancer policy |
| Anonymous `profiles` rows | 18 freelancer rows; no client/admin rows |
| Anonymous `public_profiles` rows | 18 freelancer rows; no client/admin rows |
| Anon SELECT on `profiles.full_name` | DENIED |
| Anon SELECT on `profiles.company_name` | DENIED |
| Anon EXECUTE on `get_client_record(uuid)` | DENIED |
| Authenticated EXECUTE on `get_client_record(uuid)` | GRANTED; function enforces owner/relationship checks |
| Anon EXECUTE on `get_worker_record(uuid)` | GRANTED intentionally for public freelancer summaries |
| `public_profiles` view option | `security_invoker=on` |
| Record RPC search paths | Empty search path |

The anonymous role probe used a transaction with `SET LOCAL ROLE anon`; it returned only freelancer rows and confirmed the restricted privileges. No profile names, emails, company values or tokens were exported in the verification output.

## Remaining release checks

1. Run the deferred two-account browser E2E with synthetic accounts: freelancer A versus unrelated freelancer B; client A versus client B; admin-only views.
2. Confirm public directory, job cards, client relationship labels, profile editing and private Records work in the deployed browser.
3. Keep the 28 authenticated SECURITY DEFINER Advisor entries under per-function authorization review. Authenticated execution alone is not proof of a vulnerability; do not bulk revoke.
4. Keep the single anonymous SECURITY DEFINER warning for `get_worker_record()` under output allow-list monitoring; it is intentionally public and now uses the masked public view.
5. Keep `email_outbox`, `payment_events` and `payment_orders` default-deny to browser roles; do not add permissive policies just to silence Advisor.
6. Leaked-password protection remains disabled and may be plan-gated. No upgrade or charge was made.
7. The profile multiple-permissive-policy warning was resolved by `20261222100604_combine_profile_select_policies`; live inspection now shows one authenticated SELECT policy.

## Rollback and safety

The migration does not delete marketplace rows or payment records. It changes profile visibility, column grants, view definition, and record RPC behavior. Do not restore the old permissive policy or public PII grants as a rollback. If a compatibility issue is found, use a reviewed forward-fix migration and preserve the current privacy restrictions. The two-account browser checks should be completed before declaring the entire privacy rollout fully QA-closed.
