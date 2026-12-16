# R2 Post-Merge Production and Security Audit — 2026-12-16

## Verified release state
- PR #212 was squash-merged to `main` as `7c55798681a353125ee3cbf8e35e48d688e215d6`.
- Post-merge Marketplace CI run `49731486627` completed successfully: Lint, Build, and Test Suite passed.
- Production Worker deployment run `49731486633` completed successfully. Its preflight, Worker syntax/R2 regression checks, deploy, post-deploy binding verification, and public health verification all passed.
- Cloudflare deployed Worker `gahonsh-freelancing-file-transfer` version `1dc67250-d586-4fc4-a594-5445681d6957` at 100% traffic. It has the R2 bucket and the scan queue producer binding.

## Confirmed R2 scanner blocker
- Cloudflare Queue `gahonsh-r2-scan` exists with one producer (`gahonsh-freelancing-file-transfer`) and zero consumers.
- Dead-letter queue `gahonsh-r2-scan-dlq` exists with zero producers and zero consumers.
- Worker source implements upload completion and sends pending files to `SCAN_QUEUE`, but exports only `fetch`; no `queue()` consumer handler is present.
- `scanner/` contains Docker/ClamAV gateway source, but repository documentation says it requires a separately provisioned host with at least 4 GiB RAM, HTTPS ingress, and secrets. No live scanner host/endpoint was verified.
- Active Supabase Edge Function `scan-file-transfer` is for the Supabase Storage path and explicitly returns conflict for R2 records because R2 is intended to be scanned asynchronously by Cloudflare Queue.
- No function-edge log records were returned for the scan function in the checked 24-hour window.
- Result: R2 uploads that reach the queue cannot receive a ClamAV verdict yet. Keep them quarantined; do not mark them clean or enable downloads.

## Supabase live audit
- Project `freelancing` (`evdpmombgymthzqegqwr`) is `ACTIVE_HEALTHY`.
- Three RLS-enabled tables have no policies: `email_outbox`, `payment_events`, `payment_orders`. Direct privilege checks confirmed `anon` and `authenticated` have no SELECT/INSERT/UPDATE/DELETE privileges; `service_role` has access. This is intentional service-only isolation, not a reason to add public policies.
- Supabase security advisor reports two anon-callable SECURITY DEFINER RPCs: `get_client_record(uuid)` and `get_worker_record(uuid)`. Source review shows they return the `public_profiles` view plus public job/rating/portfolio summaries, not private profile email/phone columns. Treat this as intentional public-directory behavior pending product confirmation; do not revoke without checking public profile routes.
- 27 authenticated-callable SECURITY DEFINER functions were detected. All inspected functions have a fixed `search_path`; the inventory check found auth identity or admin checks in the functions, with admin-only guards in `admin_overview` and `admin_profiles`. Continue deeper per-function authorization tests for money movement, contract state transitions, and file access before closing the audit.
- Supabase Auth leaked-password protection is still disabled. This is an Auth dashboard setting; it was not changed in this audit.
- Live migration history does not include the blocked ClamAV quarantine migration. The migration remains under `supabase/blocked/` and was not applied.

## Required completion gates
1. Provision a scanner host and private HTTPS endpoint; configure `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN` in the Worker, plus `SUPABASE_SERVICE_ROLE_KEY` only as a Worker secret. Never commit secret values.
2. Implement and test a Cloudflare Queue consumer with bounded concurrency, retries, DLQ handling, idempotent record transitions, and a service-role-only ClamAV verdict RPC. The current uploader-authenticated structure-only RPC is not a ClamAV service contract.
3. Add the consumer binding only after scanner endpoint and secrets are configured. Run scanner health checks and EICAR/clean/ZIP-contained-EICAR/timeout tests on the actual scanner host.
4. Validate the migration on a Supabase preview branch, verify service-only grants and scanner RPC authorization, and perform two-account uploader/participant/nonparticipant upload/download E2E tests.
5. Review the 27 SECURITY DEFINER functions individually, confirm the two public profile RPCs are intended, and enable leaked-password protection in Supabase Auth after checking the setting's impact.

## Changes made by this audit
- Read-only verification of GitHub Actions, Cloudflare Worker architecture/queues, Supabase project state, table grants/policies, SECURITY DEFINER inventory, migrations, Edge Function source, and logs.
- No live Supabase migration applied, no permissions revoked, no secrets changed, and no scanner host provisioned.
- This report is documentation only; it does not claim ClamAV scanning is operational.