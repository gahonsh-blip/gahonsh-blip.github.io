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
2. Add a compatibility fallback to the active legacy public anon API key for Worker-to-Supabase API-key headers. This is a public client key, not a service-role credential.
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

PR #115 was merged to main after Marketplace CI passed (lint, build, and tests). GitHub Pages deployment is separate from Worker deployment. The live Worker remained at Version 10 after the merge because the repository had no Worker deployment workflow. A guarded GitHub Actions deployment workflow is now proposed separately; it requires the GitHub Actions secret `CLOUDFLARE_API_TOKEN` and verifies the R2/HMAC bindings plus the public health endpoint. The Worker has not yet been redeployed. Authenticated two-account acceptance tests remain outstanding. Do not label production fully fixed.
