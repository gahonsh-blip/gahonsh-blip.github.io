# Three-Platform Audit — 16 December 2026

## Executive status
**Release gate: BLOCKED.** This is a verified findings and closure-plan record, not a claim that all 213 branches or every changed file have been exhaustively audited.

## GitHub
- Main was previously verified at `16c77da`; Marketplace CI and GitHub Pages deployment passed on that commit.
- Repository inventory previously reported 213 remote branches and zero open PRs. This pass retrieved the first 100 branch names; the remaining pages and a complete per-branch comparison are still outstanding.
- Only a priority subset of branches has been compared. The remaining branches still require triage and file-level review.
- Aged branches must not be merged wholesale: several are substantially behind Main and may reintroduce obsolete code.
- `feat/clamav-async-quarantine` currently compares as **5 commits ahead / 196 behind** Main and changes 18 files, including the Worker, scanner service, Edge Function, migration, scripts, and tests. It is not safe to merge wholesale.
- The `fix/profile-metadata-integrity-2026-12-14` branch's `supabase/functions/sync-resume-metadata/index.ts` was previously checked and was identical to Main; no source difference was available to remediate there.

## Cloudflare / File Transfer
- Production Worker `gahonsh-freelancing-file-transfer` was previously verified at active version 21 with 100% traffic and an R2 binding.
- No Queue was present, and no ClamAV scanner endpoint/auth binding was configured.
- Production code finalizes structural validation as `gahonsh-r2-structure-v1`; this is not equivalent to an antivirus verdict.
- The scanner branch's architecture requires a deployed scanner host, Queue producer/consumer, credentials, and operational monitoring before production use.
- Live `file_transfers` inspection found 7 Supabase-storage rows in `pending` / `legacy-pending-review` and 0 R2 rows. Therefore the R2 → Queue → ClamAV → authorized-download lifecycle remains unproven in production.

## Supabase
- Project was previously verified `ACTIVE_HEALTHY`.
- Security Advisor reported two anon-callable SECURITY DEFINER profile RPCs, 27 authenticated-callable SECURITY DEFINER functions, three RLS-enabled tables without policies, and Leaked Password Protection disabled.
- The two public profile RPCs expose public profile/company information and marketplace summaries (not email/phone) and may be intentional. Do not revoke anon execute without a reviewed public-profile field contract and regression tests.
- `email_outbox`, `payment_events`, and `payment_orders` appeared service-only by grants (postgres/service_role only); do not add policies blindly.
- `finalize_r2_file_scan` checks authenticated identity and HMAC signature. No migration was applied during this audit.
- **Migration-ledger chronology requires reconciliation:** `migration-status.json` says `verified_at=2026-12-15`, but its applied list includes migrations dated 2026-12-16, 2026-12-18 and 2026-12-19. Treat this as a source-of-truth inconsistency and verify against live `supabase_migrations.schema_migrations` before relying on the file.
- The same ledger records the daily security-posture cron migration as pending and the ClamAV quarantine migration as blocked pending a functioning Queue consumer/scanner.

## Release decision
**Do not merge the stale ClamAV branch, apply its migration, deploy Worker changes, or treat Messaging/File Transfer acceptance as release sign-off until the prerequisites below pass.**

## Required closure work
1. Complete paginated inventory of all 213 branches. Classify each as merged/equivalent, stale/no unique commits, candidate, or unsafe. Compare every candidate against current Main and inspect every changed file.
2. For each viable candidate, create a current-Main-based remediation branch; port only reviewed changes; add/update regression tests; open a PR; wait for CI; review; merge only after green checks.
3. Provision and secure the ClamAV scanner service (HTTPS/TLS, private clamd, authentication, resource sizing), configure Cloudflare Queue + consumer + DLQ/recovery + secrets/bindings, and prove health/observability.
4. Reconcile Supabase migration history with the repository ledger. Review the two public RPCs' field contract and rate limits; confirm service-only grants and all 27 authenticated definer functions individually. Track password protection as a separate platform-setting blocker.
5. Prove R2 upload, queueing, scanner verdict, quarantine/clean state, authorized download, retries, and failure behavior using separate uploader/recipient/unauthorized accounts; verify database rows and logs.
6. Run Messaging two-account and third-account isolation tests, including participant-only RLS, read receipts, realtime fail-closed behavior, and contract-linked conversations.
7. Only after all tests and CI pass: approve migrations, merge reviewed PRs, deploy, verify live behavior, and publish final closure evidence.

## Actions not performed in this pass
No production Worker deployment, Supabase migration, permission revocation, Auth setting change, source-code fix, or merge was performed. This documentation PR itself must pass CI and review before it can be merged. The remaining branch inventory and file-level review are not complete.
