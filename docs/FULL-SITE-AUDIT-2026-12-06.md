# GAHONSH Freelancing — Full-Site Audit (Initial Deep Audit)
Date: 2026-12-06
Repository: gahonsh-blip/gahonsh-blip.github.io
Audited main baseline: 742490a74db117c30d73dbbc651b3dca36513a1c
Audit branch: fix/auth-state-signout-ui-audit

## Scope and evidence
Reviewed the repository structure and core auth, marketplace portal, project file-transfer, job posting, and Supabase client code. Queried the live Supabase public schema, RLS state, policies, view options, function privileges/definitions, Edge Function deployment metadata, and log-source inventory. This is a code/database configuration audit, not an authenticated browser penetration test. No production customer records or secrets were changed.

## Confirmed critical finding: sign-out UI can remain stale
The browser auth listener in supabase-client.js awaited Auth.getCurrentUser() from inside Supabase's onAuthStateChange callback. That calls back into Supabase Auth (getUser) while the auth event lock is active. This is a re-entrant async pattern that can stall or prevent the signed-out UI update. The UI depended on that callback to replace authenticated navigation and refresh the dashboard. The file-transfer component trusted the stale canUpload option and did not independently verify that a current user still existed before rendering or uploading.

### Fix prepared on this branch
- Auth event callback is now synchronous and does not call Supabase Auth from inside its callback.
- SIGNED_OUT immediately publishes a null user; profile hydration happens after the callback returns.
- Auth UI dispatches a shared gahonsh:auth-state-changed browser event.
- Mounted file-transfer panels are hidden on sign-out.
- File-transfer mount and upload path re-check current authenticated UI state; stale cached DOM cannot initiate another upload.
- Profile-controlled display names are HTML-escaped before insertion into navigation markup.
- Added an automated static regression test and wired it into npm test.

## Live Supabase findings

### Positive controls verified
- All 31 public tables listed by the live catalog query had RLS enabled.
- public_profiles view has security_invoker=on.
- job-attachments bucket was previously verified private with 25 MB size limit and ZIP MIME aliases.
- scan-file-transfer is ACTIVE v3 with verify_jwt=true.
- create-payment-order is ACTIVE v4 with verify_jwt=true.
- payment-webhook is ACTIVE v2 with verify_jwt=false (expected for a webhook only if its own signature verification is enforced; source review still required).
- send-email is ACTIVE v1 with verify_jwt=false (source review required before treating this as safe).

### Items requiring deeper security remediation/review
1. A number of public SECURITY DEFINER functions are executable by anon according to live privilege checks. Some are trigger/helper functions (direct execution may not be meaningful), but RPC-style functions such as get_client_record(uuid), get_worker_record(uuid), and is_admin() are directly callable. The record functions appear designed to return public-facing profile/work summaries, but their intended public data contract and rate limits should be explicitly documented. Every callable SECURITY DEFINER function must have an intentional grant, auth.uid() guard where needed, fixed search_path, and a least-privilege review.
2. The file_transfers_insert RLS policy checks uploaded_by = auth.uid(), but does not itself establish that the uploader is a project participant. Storage access helpers can constrain object access; the full insert path and storage-object policy must be reviewed together. A database row alone must never grant access to an object.
3. Live table grants include broad privileges for anon on several tables (including invitations, notifications, portfolio_items, saved_jobs, saved_talent, service_packages, reviews, and messages). RLS policies may still deny operations, but least-privilege grants should be narrowed to only intended public reads/inserts.
4. payment-webhook and send-email are deployed without platform JWT verification. This can be valid for webhooks/service endpoints only when the function performs strong request-level authentication (provider signature or secret); source code must be inspected and tested before approval.
5. Authenticated two-account tests are still required for client/freelancer isolation, file upload/download/delete, contract state transitions, and cross-user access denial.

## Regression scenarios to run after deployment
- Client signs in, opens a contract file panel, signs out: upload/download panel must disappear immediately.
- After sign-out, attempt file selection and drag/drop against stale DOM: no request should be sent.
- Refresh after sign-out: no authenticated actions should render.
- Freelancer and client can only access files for their own proposal/contract.
- Unrelated signed-in account cannot list, download, upload, or delete another project's files.
- Sign in again: authenticated navigation and portal restore without a hard refresh.
- Repeat on desktop and mobile navigation.

## Status
The code fix is on an audit branch and must pass CI before merge. No claim is made that the live authenticated two-account E2E tests have passed. The audit is intentionally recording additional live DB findings rather than applying broad permission changes without validating each feature's intended public behavior.


## Follow-up — sign-out fix merged and live grants hardened (2026-12-06)

### Authenticated UI / file-transfer fix
- PR #70 merged to `main` as commit `84a35ed036b04416549cd3ad2195ea46a85b9f12`.
- Marketplace CI passed after correcting all shared asset cache versions and the ZIP MIME regression-test expectations.
- GitHub Pages publish workflow reported success for the merge commit.
- The auth-state callback no longer awaits a second Supabase Auth request while the auth lock is held. SIGNED_OUT now publishes a null user immediately; profile hydration runs after the callback returns.
- Mounted file-transfer hosts are cleared/hidden on sign-out, and mount/upload paths re-check the current authenticated user.
- Navigation profile names are HTML-escaped.
- Regression test `test:auth-state` is part of `npm test`.

### Additional live Supabase finding — excessive table grants
The live ACL inspection found that `anon` had broad table privileges (including DELETE/INSERT/UPDATE/TRUNCATE/REFERENCES/TRIGGER) on private marketplace tables, and `authenticated` had TRUNCATE/REFERENCES/TRIGGER on multiple application tables. RLS does not protect TRUNCATE, so this was a high-severity privilege issue.

Remediation migration: `20261206080613_least_privilege_table_grants`.
- Applied successfully to live project `evdpmombgymthzqegqwr`.
- Anonymous table privileges are now limited to SELECT on `jobs`, `public_profiles`, `portfolio_items`, `service_packages`, `reviews`, `worker_ratings`, plus INSERT on `contact_messages` and `job_reports`.
- All anonymous table privileges on other public-schema tables were revoked.
- Authenticated roles no longer have TRUNCATE, REFERENCES, or TRIGGER on public-schema tables.
- Default privileges were hardened so future tables do not inherit those anonymous/non-row-scoped grants.
- `platform_fee(numeric)` now has a pinned search_path; redundant duplicate worker-rating public-read policy removed.
- Live verification query returned zero remaining TRUNCATE/REFERENCES/TRIGGER grants to anon/authenticated/PUBLIC on public tables/views.

### Remaining items — not represented as passed
- Authenticated browser E2E with two independent client/freelancer accounts is still required to verify sign-out, re-login, upload/download/delete, and cross-account denial. No production account was used for this run.
- Supabase Advisor still reports intentional SECURITY DEFINER RPC/trigger warnings, 3 RLS-enabled service tables with no direct policies, duplicate indexes, multiple permissive policies, unindexed foreign keys, and unused indexes. These require per-object review; broad blanket revokes/drops were not applied.
- Edge Functions `payment-webhook` and `send-email` have platform JWT verification disabled; their request-level signature/secret checks still require source-level review and negative tests.
- Razorpay Test Mode checkout, real webhook delivery, and payout provider transfer remain separate owner-credential/integration tests.



## Follow-up — job-feed diagnosis, responsiveness and advisor remediation (2026-12-06)

See [REMAINING-RELEASE-GATES-2026-12-06.md](REMAINING-RELEASE-GATES-2026-12-06.md) for the full evidence and owner actions.

### Freelancer job visibility — root cause confirmed
Live grants confirmed that `anon` can SELECT `jobs` and `public_profiles`, but cannot SELECT the restricted `profiles` table. `Jobs.getOpenJobs()` embedded client details through `profiles`, which could make the whole PostgREST response fail for freelancers/public visitors. The query now joins through `public_profiles`, consistent with the existing public job-detail query. Live database currently has 4 open jobs.

### Responsiveness
The jobs page now starts the saved-jobs lookup and public jobs query in parallel, and discards stale responses from older filter requests. The shared Supabase client cache version is v25. Actual deployed field performance still needs post-deploy Lighthouse/mobile measurements.

### Advisor remediation
Live migrations `20261206082627_marketplace_advisor_performance_hardening` and `20261206082655_restrict_security_definer_trigger_and_storage_helpers` were applied. Verification shows zero critical findings and zero performance warnings for RLS init plans, duplicate indexes, multiple permissive policies and unindexed foreign keys. Forty-three unused-index notices remain for traffic-based review. Security Advisor still reports 3 public and 25 authenticated SECURITY DEFINER function warnings; the remaining functions were reviewed as public-summary/admin/guarded RPC or authenticated file helpers, but they still require continued per-function review and E2E validation. Leaked-password protection remains disabled because the Supabase organization is on the Free plan; Supabase documentation says the feature requires Pro or above.

### Still open release gates
- Two-account authenticated browser E2E (client/freelancer, sign-out, file access and cross-account denial) has not yet run.
- Razorpay Test Mode checkout, signed webhook delivery, refund and payout Route transfer have not run; live payment tables currently have no orders/events/transactions.
- Live Edge Function negative POST tests still need to be run.
- Upgrade to Supabase Pro (owner approval required) before leaked-password protection can be enabled.

PR #73: https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/73

### Merge and deployment confirmation
PR #73 was squash-merged to `main` as `3060055bf1e49fd9fb6c64e356f1091a1fc3d45c`. Marketplace CI passed, the Publish GitHub Pages workflow passed, and the official Pages build/report/deploy jobs all succeeded. The additional live file-transfer metadata policy migration `20261206083251_require_job_participation_for_file_transfer_metadata` also requires the uploader to be the job client, an eligible proposal freelancer, an active contract party, or an admin. The detailed follow-up report records remaining acceptance gates.

A live visual browser run was attempted but did not start because the TinyFish wallet balance was -$1.09. No browser timing or screenshot-based verification is claimed.
