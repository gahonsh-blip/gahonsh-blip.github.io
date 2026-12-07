# GAHONSH Freelancing — R2 file transfer and scanner deployment status

Date: 7 December 2026

## Live deployment status

The deployed Cloudflare Worker still uses the earlier free structural-safety flow. The new asynchronous ClamAV Worker source is in GitHub `main`, but its production prerequisites have not been deployed:
- no `gahonsh-file-scan` Queue was present at the last live account inspection;
- deployed Worker settings did not contain `SCAN_QUEUE`, `SUPABASE_SERVICE_ROLE_KEY`, `CLAMAV_SCANNER_URL` or `CLAMAV_AUTH_TOKEN`;
- no live ClamAV HTTPS gateway was available;
- migration `20261207010000_add_clamav_async_quarantine.sql` was not applied.

Do not infer that a merged Worker source file has been deployed. GitHub Pages auto-deployment does not deploy the Cloudflare Worker.

## Free-tier decision

The current free account can use Cloudflare R2 and Queues within their included quotas, but has no persistent compute host confirmed for a real ClamAV daemon. Cloudflare Workers Free (10 ms CPU, 128 MB memory) and Supabase Edge Functions Free (2 seconds CPU, 256 MB memory) are not appropriate places to host native `clamd`. VirusTotal Public API is prohibited for commercial products/services and must not receive private project files.

Until an already-owned, genuinely free always-on host is proven, production stays on the legacy structural checks. The legacy engine is not antivirus and must not be described as malware-free.

## Existing legacy scanner

The earlier Worker used `gahonsh-r2-structure-v1` and archive/path/size checks. Browser-side checks also inspect a limited set of file signatures, EICAR text and PDF active-content patterns. This is not a comprehensive antivirus engine.

The UI compatibility correction labels these results as **Structural safety checks passed (not antivirus)** and retains download access for previously clean legacy records, with a browser re-check before download.

## ClamAV source-only architecture (not activated)

The source code currently defines:
- private R2 multipart uploads (150 MiB);
- queue messages containing metadata references, not file bytes;
- an asynchronous queue consumer;
- authenticated streaming to a ClamAV gateway;
- retry/recovery behavior and clean/infected/error states.

This source is not production-ready until the gateway, queue, secrets, migration and Worker deployment all exist and pass acceptance tests.

## Required activation sequence

1. Prove an already-owned free, always-on scanner host is available and can keep signatures current.
2. Deploy and health-check ClamAV behind authenticated HTTPS; keep clamd TCP private.
3. Create the Cloudflare Queue and configure bindings within free quotas.
4. Configure Worker and Supabase secrets through their secure settings interfaces.
5. Review the migration, including its impact on existing clean rows and download gating.
6. Deploy the Worker and Edge Function only after end-to-end staging tests.
7. Run isolated EICAR, clean-file, infected-ZIP, scanner-unavailable, timeout and client/freelancer authorization tests.
8. Verify real downloads and quarantine recovery before changing production traffic.

Do not apply the migration or deploy the queue consumer before step 1. A premature migration can re-quarantine existing R2 rows and make old files unavailable.

## Cost guardrails

No paid plan, trial conversion, paid API, metered scan, Cloudflare Container, paid host or third-party file upload is permitted. If the only reliable ClamAV host requires payment, keep the legacy structural scanner and report the limitation.
