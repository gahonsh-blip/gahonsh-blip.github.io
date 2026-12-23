# File Transfer Queue Consumer and Pending-File Recovery — 23 December 2026

Repository: `gahonsh-blip/gahonsh-blip.github.io`  
Scope: Cloudflare R2 Queue/ClamAV completion and legacy Supabase Storage pending-file retry.

## Findings confirmed by live reads

- Cloudflare Queue `gahonsh-r2-scan` had one producer and **zero consumers**.
- Dead-letter Queue `gahonsh-r2-scan-dlq` had zero producers and zero consumers.
- The current Worker had a Queue producer path but exported only `fetch`; no Queue consumer could process messages.
- Worker secret inventory contained `FILE_SCAN_HMAC_SECRET` only. No `CLAMAV_SCANNER_URL` or `CLAMAV_AUTH_TOKEN` was configured.
- The current production queue backlog was 0 at the audit timestamp; that does not mean the existing pending R2 record had been scanned.
- Supabase Production had 1 R2 + 7 Supabase Storage file-transfer rows in `pending` state (8 total).

## Code changes in this remediation branch

1. Added a Queue consumer processor that streams the private R2 object to the authenticated HTTPS ClamAV gateway, accepts only definitive `clean` / `infected` ClamAV verdicts, signs the result with the existing HMAC secret, and sends it to a server-side finalizer. Any missing configuration, indeterminate response, object mismatch or finalizer failure throws so Cloudflare retries the message; no error path marks a file clean.
2. Added a service-role-only database finalization path guarded by the existing private HMAC secret. It accepts ClamAV `clean` / `infected` outcomes, keeps structural rejection separate, and makes successful duplicate delivery idempotent. The service-role key stays inside Supabase Edge Function runtime and is never sent by the Worker.
3. Added Cloudflare Queue consumer settings (single-message batch, low concurrency, bounded retry and DLQ) to the repository's Wrangler configuration.
4. Added a manual **Retry scan** action for the original uploader on pending legacy Supabase Storage files. It calls the existing authenticated `scan-file-transfer` Edge Function; it does not bypass scan status or enable downloads on failure.
5. Added unit/static regression coverage and updated File Safety / Bug Report documentation.

## Production activation boundary

The Queue consumer must **not** be registered or deployed until an HTTPS ClamAV gateway is running and these two Worker secrets are configured:

- `CLAMAV_SCANNER_URL`
- `CLAMAV_AUTH_TOKEN`

The current Cloudflare secret inventory did not contain either value, and no scanner host/endpoint was available to verify. The Queue consumer is therefore code-ready but must remain unregistered in Production until the gateway is online. Registering it now would only consume and repeatedly fail/retry messages without being able to scan them. The existing HMAC secret and Supabase public key are already present.

The database migration is kept in `supabase/blocked/20261223174500_finalize_r2_clamav_queue_verdicts.sql` so the active migrations folder continues to match the live production ledger. It must not be applied until the current CI is green and the production activation steps are approved. The finalizer Edge Function must be deployed after that migration and before a consumer is registered. Do not mark any R2 file clean until a real ClamAV result is received and the signed database finalization succeeds.

## Test boundary

The new tests mock R2, ClamAV HTTP responses and finalization; they prove fail-closed behavior and HMAC payload shape. They do not prove a real scanner host, deployed Queue consumer, EICAR integration test, or live upload/download. Those remain explicitly NOT MEASURED.

No customer file/object, Queue message, payment, user record or R2 object was modified by the source audit.
