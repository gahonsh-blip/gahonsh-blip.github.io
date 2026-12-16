# Three-Platform Audit — 16 December 2026

## Executive status
**Release gate: BLOCKED.** This is a verified findings and closure-plan record, not a claim that all 214 branches or every changed file have been exhaustively audited.

## GitHub
- Main was previously verified at `16c77da`; Marketplace CI and GitHub Pages deployment passed on that commit.
- A fresh paginated branch inventory returned **214 branch names** (100 + 100 + 14). An earlier report said 213; the count is corrected here. Inventory is complete at name level, but a per-branch comparison and file-level review are not.
- Only a priority subset of branches has been compared. The remaining branches still require triage and file-level review.
- Aged branches must not be merged wholesale: several are substantially behind Main and may reintroduce obsolete code.
- `feat/clamav-async-quarantine` compares as **5 commits ahead / 196 behind** Main and changes 18 files, including the Worker, scanner service, Edge Function, migration, scripts, and tests. It is not safe to merge wholesale.
- The `fix/profile-metadata-integrity-2026-12-14` branch's `supabase/functions/sync-resume-metadata/index.ts` was previously checked and was identical to Main; no source difference was available to remediate there.
- A documentation-only audit PR was opened as [PR #209](https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/209). Its head commit currently has no reported status checks/workflow runs yet; it has not been merged.

## Cloudflare / File Transfer
- A fresh live architecture read confirms the deployed Worker is connected to the R2 bucket. Cloudflare reports Worker logs and traces disabled.
- The prior production check found no Queue and no ClamAV scanner endpoint/auth binding. No scanner service or queue consumer was verified in the deployed architecture.
- Production code finalizes structural validation as `gahonsh-r2-structure-v1`; this is not equivalent to an antivirus verdict.
- The scanner branch's architecture requires a deployed scanner host, Queue producer/consumer, credentials, and operational monitoring before production use.
- Live `file_transfers` inspection found 7 Supabase-storage rows in `pending` / `legacy-pending-review` and 0 R2 rows. Therefore the R2 → Queue → ClamAV → authorized-download lifecycle remains unproven in production.

## Supabase
- Project was previously verified `ACTIVE_HEALTHY`.
- Security Advisor reported two anon-callable SECURITY DEFINER profile RPCs, 27 authenticated-callable SECURITY DEFINER functions, three RLS-enabled tables without policies, and Leaked Password Protection disabled.
- The two public profile RPCs expose public profile/company information and marketplace summaries (not email/phone) and may be intentional. Do not revoke anon execute without a reviewed public-profile field contract and regression tests.
- `email_outbox`, `payment_events`, and `payment_orders` appeared service-only by grants (postgres/service_role only); do not add policies blindly.
- `finalize_r2_file_scan` checks authenticated identity and HMAC signature. No migration was applied during this audit.
- **Confirmed migration-ledger inconsistency:** repository `supabase/apply/migration-status.json` says `verified_at=2026-12-15` but marks migrations dated 2026-12-16, 2026-12-18 and 2026-12-19 as applied. A direct read of live `supabase_migrations.schema_migrations` showed its newest 25 versions ending at `20261215081407` (15 December); none of the listed 16/18/19 versions appeared. The repository ledger must be reconciled against the full live migration history before anyone uses it to apply or skip migrations.
- The same ledger records the daily security-posture cron migration as pending and the ClamAV quarantine migration as blocked pending a functioning Queue consumer/scanner.

## Release decision
**Do not merge the stale ClamAV branch, apply its migration, deploy Worker changes, or treat Messaging/File Transfer acceptance as release sign-off until the prerequisites below pass.**

## Required closure work
1. Compare all 214 branches to current Main. Classify each as merged/equivalent, stale/no unique commits, candidate, or unsafe; inspect every changed file for each candidate.
2. For each viable candidate, create a current-Main-based remediation branch; port only reviewed changes; add/update regression tests; open a PR; wait for CI; review; merge only after green checks.
3. Provision and secure the ClamAV scanner service (HTTPS/TLS, private clamd, authentication, resource sizing), configure Cloudflare Queue + consumer + DLQ/recovery + secrets/bindings, and prove health/observability.
4. Reconcile the full Supabase migration history with the repository ledger. Review the two public RPCs' field contract and rate limits; confirm service-only grants and all 27 authenticated definer functions individually. Track password protection as a separate platform-setting blocker.
5. Prove R2 upload, queueing, scanner verdict, quarantine/clean state, authorized download, retries, and failure behavior using separate uploader/recipient/unauthorized accounts; verify database rows and logs.
6. Run Messaging two-account and third-account isolation tests, including participant-only RLS, read receipts, realtime fail-closed behavior, and contract-linked conversations.
7. Only after all tests and CI pass: approve migrations, merge reviewed PRs, deploy, verify live behavior, and publish final closure evidence.

## Actions not performed in this pass
No production Worker deployment, Supabase migration, permission revocation, Auth setting change, source-code fix, or merge was performed. PR #209 is documentation-only and awaits CI/review. The per-branch comparison, changed-file audit, code remediation, and production acceptance are not complete.
