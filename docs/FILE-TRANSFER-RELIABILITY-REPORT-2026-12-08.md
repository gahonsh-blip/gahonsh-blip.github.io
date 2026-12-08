# GAHONSH File Transfer Reliability Report — 8 December 2026

## Executive finding

The reported upload errors were caused by two independent server-side problems in the live R2 Worker: its Supabase API calls used only the publishable-key binding (the live logs had shown 401 Invalid API key), and its server-side extension allow-list rejected extensionless deliverables such as LICENSE. The browser-side extensionless fix alone could not resolve the server rejection.

A second release blocker was found: repository Worker source had moved to an asynchronous Queue + ClamAV design, but the live Cloudflare account had no Queue resource, no Queue binding, no scanner endpoint/token, and no service-role binding. Deploying that source unchanged would make the R2 completion path fail closed and leave uploads quarantined.

## Verified production state

- Supabase project: active.
- Private Supabase Storage bucket `job-attachments`: private, 25 MiB cap.
- `public.file_transfers`: RLS enabled. Read/insert/delete policies are scoped to uploader, job client, proposal/contract participants, and admins.
- Cloudflare Worker: `gahonsh-freelancing-file-transfer`, deployed Version 10.
- Version 10 source uses the legacy structural-scan path, signed `finalize_r2_file_scan` RPC, and no Queue consumer.
- Live Worker settings contain the R2 bucket, Supabase URL, publishable key binding, and HMAC secret. No Queue exists in the account.
- Current Supabase `scan-file-transfer` Edge Function is active at version 5 and requires a configured ClamAV endpoint for the legacy Supabase Storage path. It explicitly rejects R2 records because R2 scanning is handled by the Worker.
- No real ClamAV gateway was verified. A full antivirus verdict cannot be claimed.

## Changes prepared in this PR

1. Align the repository Worker with the currently provisioned R2 structural-scan runtime, rather than requiring unavailable Queue/ClamAV/service-role infrastructure.
2. Add a compatibility fallback to the active publishable API key for Worker-to-Supabase API-key headers. This is a public client key, not a service-role credential.
3. Accept common extensionless text deliverables (README, LICENSE, NOTICE, AUTHORS, COPYING, CONTRIBUTING, CODE_OF_CONDUCT, DOCKERFILE, MAKEFILE) while retaining the server-side file-type allow-list.
4. Remove unprovisioned Queue, consumer, cron and unused ClamAV configuration declarations from `wrangler.toml`.
5. Preserve the existing private R2 bucket, caller JWT authorization, RLS checks, HMAC-signed scan finalization, uploader-only multipart continuation, and private/no-store download behavior.
6. Align the browser client with the synchronous Worker response: it now treats only a definitive server-side `clean` verdict as upload success, rather than waiting for Queue states that do not exist in production.
7. Update the R2 regression test to validate the provisioned structural-scan path, key precedence, extensionless files, quarantine checks, private downloads, and absence of unconfigured Queue/ClamAV dependencies.

## Security boundary

The R2 scanner performs structural/archive validation. It is not ClamAV, VirusTotal, or a full antivirus engine. The UI and documentation must not describe a structural pass as “antivirus clean”. Files remain private unless the server-side scan gate marks them clean.

No RLS policy was relaxed. No service-role key was placed in source or configuration. No customer file was downloaded, modified, or deleted. No production Worker deployment was performed by this PR.

## Required release acceptance tests

After the approved Worker deployment, test with authenticated marketplace accounts:

1. Upload and download a ZIP deliverable.
2. Upload README.md and extensionless LICENSE.
3. Verify the other participant on the same active contract can download.
4. Verify a nonparticipant cannot read metadata or download the object.
5. Verify signed-out requests receive 401.
6. Verify malformed ZIP, path traversal, symlink and oversized expansion are quarantined.
7. Verify no object can be downloaded before a clean server-side verdict.
8. Verify the deployed Worker version and bindings match this repository source/config.

## Status

- PR #123 was merged to `main` as `f70939891f654eeebdcd0b70f97d69a84b9ff1ef`.
- Marketplace CI passed (run #1033); GitHub Pages deployment passed (run #78).
- Cloudflare Worker deployment workflow run #1 executed its Worker syntax and R2 regression checks successfully and confirmed the GitHub Actions Cloudflare token was present.
- The workflow then stopped at the pre-deployment binding gate because the live Worker does not have a `SUPABASE_PUBLISHABLE_KEY` secret binding. The deployment step was skipped; no production Worker release occurred.
- Cloudflare API verification confirms the live Worker is still Version 10 and currently has only the R2 bucket, HMAC secret, Supabase URL, and publishable-key bindings.
- The Worker code now prefers the legacy Supabase public anon key when that secret is provisioned, with the publishable key as fallback. Do not put a service-role key in the Worker.
- The next release prerequisite is to configure the Supabase legacy anon/public key as a Cloudflare Worker secret named `SUPABASE_PUBLISHABLE_KEY`. Do not share the key in chat or commit it to Git.
- Authenticated two-account upload/download, participant authorization, signed-out denial, malicious archive rejection, and live download tests remain outstanding. Structural archive checks are not a full antivirus scan.

Production is not yet redeployed or accepted as fully fixed.


## Publishable-key-only follow-up

Supabase's current API-key guidance confirms that `sb_publishable_...` keys are supported on the `apikey` header, including Auth API health and user endpoints. The Worker no longer requires a legacy anon key or a new Supabase secret. It uses `SUPABASE_PUBLISHABLE_KEY` (with the existing `SUPABASE_ANON_KEY` variable as a compatibility fallback), and exposes a non-sensitive `/health/supabase` readiness probe that checks `/auth/v1/health` using the configured publishable key. The deployment workflow checks the configured publishable-key binding and probes Supabase after deployment. This does not bypass user JWT authentication or RLS. A real signed-in upload/download test is still required to confirm the live project's key and Auth configuration.


## Follow-up production diagnosis — 8 December 2026

The Supabase project itself is `ACTIVE_HEALTHY`. Supabase Auth logs identify the exact cause of the Worker readiness failure: requests from the deployed Worker using the configured publishable key were rejected with HTTP 401 and gateway reason `bad_checksum`. The key configured in `wrangler.toml` had the correct prefix and length but did not exactly match the active, enabled publishable key returned by the Supabase project API. This was a configuration-value mismatch, not a Supabase outage and not an unsupported Auth health endpoint.

The configuration was corrected on branch `fix/valid-supabase-publishable-key` using the active project publishable key. The key remains public-client scope; no service-role key was added. This correction still requires the reviewed merge-triggered Worker deployment and a successful post-deploy health check before it can be considered live.

Current Supabase security review also reports two anonymous-executable SECURITY DEFINER functions (`get_client_record(uuid)` and `get_worker_record(uuid)`), plus broader authenticated SECURITY DEFINER advisories. These require function-by-function authorization review; no blanket privilege revocation was applied because marketplace RPCs may be required by legitimate application flows.

The live `scan-file-transfer` Edge Function is version 5 and explicitly rejects R2 records because R2 scanning is performed by the Worker. The Worker scanner is structural/archive validation only, not ClamAV or antivirus. No full antivirus gateway was verified. Real authenticated multi-account upload/download acceptance tests remain outstanding.
