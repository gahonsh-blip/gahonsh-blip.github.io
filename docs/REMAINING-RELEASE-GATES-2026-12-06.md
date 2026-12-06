# Gahonsh Freelancing — Follow-up Remediation & Release Gates
Date: 2026-12-06
Project: Supabase `freelancing` (`evdpmombgymthzqegqwr`)
Repository: `gahonsh-blip/gahonsh-blip.github.io`

## Executive status

This follow-up found and fixed the primary reason client-posted jobs were not visible to freelancers. Live database ACLs showed that the public role can read `jobs` and `public_profiles`, but cannot read `profiles`. The job feed embedded the restricted `profiles` table, so the joined request could fail as a whole even though the job row itself was public. The query now reads the job row and resolves the client without an embedded profile join: it tries `public_profiles`, then falls back to `get_client_record()`.

The job feed also previously waited for a private saved-jobs lookup before starting the public jobs query. Those two requests now start concurrently, and a request sequence guard prevents a slow, stale filter response from overwriting a newer result.

## Verified live diagnosis — freelancer job feed

- Live database currently contains 4 rows with `jobs.status = 'open'` and 9 with `in_progress`.
- `anon` has SELECT on `jobs` and `public_profiles`.
- `anon` does not have SELECT on `profiles`; authenticated has only limited/column-level access there, not a general table SELECT grant.
- Previous `Jobs.getOpenJobs()` used `client:profiles!jobs_client_id_fkey`.
- `Jobs.getJobById()` already used `public_profiles`, confirming the public view is the established public-profile boundary.
- Fix: `Jobs.getOpenJobs()` no longer embeds `profiles` or `public_profiles`; it reads the job row and resolves the client through `attachClientProfiles()`, which tries `public_profiles` and falls back to `get_client_record()`.
- Regression test added: `scripts/check-job-feed.mjs`, wired into `npm test`.
- Cache key for `supabase-client.js` bumped from v24 to v25 on all 21 pages that load the shared client.

PR: https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/73

## Feed responsiveness changes

- Saved shortlist IDs and public job feed are fetched in parallel rather than sequentially.
- Rapid filter requests are sequenced; only the latest request may update the page.
- This removes one avoidable network round trip from the critical path. It is a code-level improvement; real-user timing and mobile Lighthouse measurements still need to be captured after the PR deploys.

## Live Supabase advisor remediation

Applied migrations:

1. `20261206082627_marketplace_advisor_performance_hardening`
   - Wrapped direct `auth.uid()` policy calls in scalar subqueries.
   - Removed five exact duplicate indexes.
   - Added indexes to 12 previously unindexed foreign-key columns.
   - Split service-package SELECT and write policies while preserving their effective predicates.

2. `20261206082655_restrict_security_definer_trigger_and_storage_helpers`
   - Revoked API EXECUTE from trigger-only SECURITY DEFINER functions.
   - Removed anonymous EXECUTE from the two authenticated file-access helpers; retained authenticated execution for storage policy use.

Post-change verification:
- Critical Supabase findings: 0.
- Performance warning findings: 0 (Auth RLS initialization plan, duplicate indexes, multiple permissive policies and unindexed foreign keys cleared).
- Supabase still reports 43 unused-index notices. These were not dropped automatically: current usage counters on a small/quiet project do not prove an index is unnecessary, and some indexes are newly created for foreign-key maintenance. Reassess after representative production traffic.
- Security advisor still reports 3 public SECURITY DEFINER functions and 25 authenticated-callable SECURITY DEFINER functions. The remaining public functions are the public-safe client/freelancer record summaries and `is_admin()` boolean helper. Authenticated RPCs include guarded business/admin actions and file helpers. These are warnings requiring continued per-function authorization review and authenticated E2E; they are not being described as zero.
- One auth warning remains: leaked-password protection is disabled.

## Leaked-password protection — blocked by current plan

Supabase organization `gahonsh freelancing` is on the **Free** plan. Supabase documentation states leaked-password protection is available on Pro plan and above. This setting cannot be enabled on the current plan. No plan upgrade was made and no billing change was initiated.

Owner action: approve a Pro plan upgrade if desired, then enable **Authentication → Providers → Email → Password security → Leaked password protection** and re-run the Security Advisor. This is a paid-plan gate, not a code migration.

## Two-account E2E — not yet passed

The repository already contains `scripts/e2e-live.mjs`, which creates disposable client and freelancer accounts when run with `E2E_SIGNUP=1`, or accepts separate test-account environment variables. It writes disposable credentials locally and exercises the live job/proposal/contract/milestone/dispute/support flows.

The test has not been executed in this session because no signed-in test-account browser sessions or execution environment with the two test credentials was available. No production passwords were requested or used. Required acceptance steps:
- client posts a fresh open job;
- freelancer sees the job in the feed and submits a proposal;
- client sees the proposal and hires;
- both parties see the contract;
- a third account cannot read the contract/files;
- client and freelancer file upload/download works for the relevant contract;
- sign-out immediately removes authenticated UI and stale upload actions;
- re-login restores the correct dashboard;
- unauthorised account cannot download or delete files.

## Razorpay E2E — provider credentials and merchant setup missing

- The live payment tables currently contain no payment orders, provider events or payment transactions.
- `payment-webhook` verifies the raw-body HMAC signature and maps Razorpay events.
- `create-payment-order` requires `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_MODE=test`, and Supabase service credentials.
- Existing `npm run test:razorpay` is an offline integration-contract test; it does not contact Razorpay.
- A live Test Mode checkout, webhook delivery, refund and Route transfer have not been performed.
- Required owner action: add Razorpay Test Mode keys and webhook secret to Supabase Edge Function secrets, configure the Test Mode webhook, and provide a fresh active contract with an approved milestone and a linked Route test account for payout testing. Never place secrets in Git or chat.

## Edge Function authentication review

- `payment-webhook` has `verify_jwt=false` intentionally because Razorpay does not send Supabase JWTs; the source checks the provider HMAC signature before processing.
- `send-email` has `verify_jwt=false` intentionally because the cron caller uses `EMAIL_DRAIN_SECRET`; the source refuses requests without an exact secret match.
- Source-level gates are present, but live negative POST tests (missing secret, invalid signature, valid signed event and duplicate event) remain to be executed against the deployed functions.

## Release decision

Do not mark the marketplace fully acceptance-tested yet. The public job feed root cause and low-risk performance/security advisor remediation are applied live; the follow-up branch removes the embedded profile join entirely and adds the runtime feed guard. The remaining release gates are two-account browser E2E, Supabase Pro-plan leaked-password protection, and real Razorpay Test Mode provider/webhook/payout testing.

## Additional file-transfer metadata hardening

A follow-up review found that the `file_transfers_insert` metadata-row policy checked only `uploaded_by = auth.uid()`. Storage object upload was already restricted by `can_upload_job_files()`, but a caller could still create a metadata-only row pointing at an unrelated job. Applied migration `20261206083251_require_job_participation_for_file_transfer_metadata` to require the uploader to be the job's client, a freelancer with a submitted/shortlisted proposal for that exact job, an active contract party, or an admin. The policy also requires a non-null job ID. A later migration removes the weaker duplicate policy and adds the missing rule: a row must start `pending` with empty verdict fields, its `storage_path` must stay inside its own `job_id` folder, and only the service-role scanner may write a verdict. Live policy inspection confirms the participant predicates are installed; the verdict and path rules are pending deployment. The two-account positive/negative upload/download/delete tests remain a release gate.

## Merge and deployment verification

- PR #73 merged into `main` with squash merge commit `3060055bf1e49fd9fb6c64e356f1091a1fc3d45c`.
- Marketplace CI passed for the merge commit.
- Publish GitHub Pages workflow passed for the merge commit.
- Official Pages build, report-build-status and deploy jobs all completed successfully.
- The TinyFish visual browser verification did not start: the connected TinyFish wallet was at **-$1.09**, so the run was rejected before opening a browser. No live browser timing or visual assertion is claimed from that failed attempt. Re-run after wallet top-up.

The front-end fix is therefore merged and published, but a logged-in two-account acceptance run and a visual browser pass remain outstanding.
