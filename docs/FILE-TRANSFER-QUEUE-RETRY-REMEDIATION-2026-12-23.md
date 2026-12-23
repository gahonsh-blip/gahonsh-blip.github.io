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


## Release and production verification — 23 December 2026

### Main merge / website release

| Change | Result | Evidence |
|---|---|---|
| PR #257 — Queue consumer source, signed finalizer path, uploader retry UI and remediation docs | Merged at 17:58:43 UTC as `74bb0135606d3eff88b952205c1ad04aad2a80b9` | https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/257 |
| PR #257 Marketplace CI #2387 / #2388 | Both passed on reviewed PR head | https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/51400531621 |
| PR #257 Pages deployment #553 | Success | https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/51400812032 |
| PR #258 — production deployment prerequisite gate | Merged at 18:02:xx UTC as `509f408b793c365a2e79d47761fe0af0cabb68f3` | https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/258 |
| PR #258 Marketplace CI #2391 / #2392 | Both passed | https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/51401388548 |
| PR #258 Pages deployment #554 | Success | https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/51401694918 |
| Main Marketplace CI #2393 | Success on `509f408b793c365a2e79d47761fe0af0cabb68f3` | https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/51401698930 |

### Worker deployment outcome

The first automatic R2 Worker deploy workflow (#23) uploaded/activated the new Worker source version, then failed when Wrangler attempted the Cloudflare Queues API and received Authentication error `10000`. The active Worker source has the Queue handler, but Cloudflare still reports **zero consumers** for both the primary scan Queue and DLQ. The new deployment guard (PR #258) then ran successfully as workflow #24 and **skipped deployment**, because the two required scanner secrets are not present.

The live Worker bindings still include the existing R2 bucket, HMAC secret, Supabase URL/publishable key and Queue producer binding. No `CLAMAV_SCANNER_URL` or `CLAMAV_AUTH_TOKEN` secret binding exists. The Queue consumer is therefore not operational.

### Final live database and Edge Function state (read-only)

- Supabase migration ledger still ends at `20261222143936`; the new HMAC finalizer migration remains under `supabase/blocked/` and was not applied.
- Edge Function `finalize-r2-file-scan` is not deployed; existing `scan-file-transfer` remains v5.
- File-transfer aggregate remains **1 R2 pending + 7 Supabase Storage pending = 8 pending**.
- No file was marked clean, deleted or modified as part of this remediation.
- The Pages deployment contains the uploader-only **Retry scan** UI. Historical Supabase files remain pending until their original uploaders run the retry and the configured scanner produces a definitive result.

### Release decision

The two defects are **remediated in Main source and documentation**, and the website UI change is deployed. The R2 antivirus pipeline is **not production-operational yet**. Do not call FT-01 fully closed until a private HTTPS ClamAV gateway is running, the two scanner secrets exist, the Cloudflare API token has Queue permissions, the staged migration and finalizer Edge Function are deployed, the Queue consumer is registered, and a real clean/infected test reaches a signed database verdict. Do not call FT-02 fully closed for the historical seven rows until those rows have actually been retried and their resulting statuses are verified.
