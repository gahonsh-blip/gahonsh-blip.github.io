# GAHONSH ClamAV asynchronous file scanning

## Architecture

1. The authenticated Worker completes the R2 multipart upload into a private bucket.
2. The Worker leaves the database row `pending` and publishes only the file ID and object key to Cloudflare Queue; the database never treats queue acceptance itself as a scan verdict.
3. The Queue consumer streams the private R2 object to the authenticated scanner gateway.
4. The gateway streams bytes to ClamAV using the daemon's INSTREAM protocol; it does not buffer the entire 150 MiB file in memory.
5. Only a ClamAV `OK` result changes the database row to `clean`. A `FOUND` result becomes `infected`.
6. Scanner/network/time-out/unknown results are retried by the Cloudflare Queue. After configured retries, a message is sent to the DLQ; the database row remains `pending` and downloads stay blocked.
7. Existing pending R2 rows can be re-enqueued by the uploader through the authenticated `/v1/uploads/retry-scan` route once the Queue consumer is active. A scheduled five-minute recovery job is not implemented and must not be assumed.

The browser no longer blocks text scripts merely because of their extension. Scripts, ordinary source files, Office files and ZIP archives are passed to ClamAV. ZIP path traversal, symlinks, malformed directory structures, encrypted ZIPs and configured decompression limits remain structural safety controls; these are not reported as virus detections.

## Scanner host

Run this directory on a server that can keep Docker containers running. ClamAV needs substantial RAM: plan for at least 4 GiB on the scanner host because the signature engine itself can use more than 1 GiB and database reloads temporarily require additional memory. Keep queue concurrency low (the Worker is configured for one active scan at a time). The scanner HTTP gateway must be reachable by the Cloudflare Worker over HTTPS. Keep port 3310 private; it is only exposed on the Docker network. The Compose file binds the HTTP gateway to localhost, so publish it through a TLS reverse proxy or a Cloudflare Tunnel with access limited to the Worker source. Do not expose the ClamAV daemon port publicly.

1. Copy `.env.example` to `.env` and set a cryptographically random `CLAMAV_AUTH_TOKEN` (at least 32 random bytes).
2. Start with `docker compose up -d --build`. The first signature database download can take several minutes.
3. Confirm `GET /health` through the private HTTPS endpoint returns `200` and `{"ok":true}`.
4. Monitor ClamAV database update logs and disk space. The official image runs signature updates; do not disable freshclam.
5. Configure the HTTPS endpoint in the Cloudflare Worker secret `CLAMAV_SCANNER_URL` and set the same token in `CLAMAV_AUTH_TOKEN`.

## Cloudflare prerequisites and activation order

The repository already declares the `gahonsh-r2-scan` producer/consumer and `gahonsh-r2-scan-dlq` destination. The live account must be checked before enabling the consumer; do not create duplicate queues.

Set these Worker secrets only after an HTTPS scanner host is operating (never commit values):

```sh
npx wrangler secret put CLAMAV_SCANNER_URL
npx wrangler secret put CLAMAV_AUTH_TOKEN
```

The Worker already has `FILE_SCAN_HMAC_SECRET`, the R2 binding and the Supabase public URL/key. The `finalize-r2-file-scan` Edge Function uses Supabase's server-side `SUPABASE_SERVICE_ROLE_KEY`; the Worker never receives that key.

Activation order:
1. Run `npm test` and the dedicated R2 Queue tests.
2. After CI is green and the production activation is approved, apply the staged migration `supabase/blocked/20261223174500_finalize_r2_clamav_queue_verdicts.sql` through the controlled migration process. It is intentionally not in the active migrations folder yet.
3. Deploy `supabase/functions/finalize-r2-file-scan/index.ts` with JWT verification disabled only because the database independently validates the 256-bit HMAC signature. The endpoint must not update rows without a valid signature.
4. Confirm the private scanner `GET /health` returns 200 and perform clean, infected/EICAR, timeout and size-mismatch tests.
5. Set `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN` Worker secrets, then deploy/register the Queue consumer with one-message batches, one concurrent scan, bounded retries and the DLQ.
6. Re-enqueue the existing pending R2 row using the original uploader's signed-in account; verify the database status only changes after ClamAV and HMAC finalization succeed.

Do not apply the older blocked migration `20261207010000_add_clamav_async_quarantine.sql` blindly; it has a separate data-impact review and can reset historical R2 rows to pending. The staged finalizer migration does not reset or rewrite existing file rows.

## Status meanings

- `pending`: upload row exists; object may still be transferring or awaiting recovery.
- `queued`: upload finished and a queue message was accepted.
- `scanning`: the worker has started the ClamAV request.
- `clean`: ClamAV returned `OK`; the authenticated download route may serve the file.
- `infected`: ClamAV returned `FOUND`; download is denied.
- `suspicious`: structural safety guard could not safely inspect the archive; download is denied.
- `error`: scanner did not complete after retries; download remains denied.

## Verification

Run `npm run test:clamav`, `npm run test:r2-file-transfer`, `npm run test:file-safety`, and the full `npm test` suite. Integration testing on the scanner host must additionally use the official EICAR test string in a disposable test file, verify a clean text/script sample, test a ZIP containing the EICAR sample, verify scanner timeout/error leaves a file quarantined, and verify client/freelancer/nonparticipant access controls.

No scanner can guarantee detection of every zero-day or unknown malware. Keep endpoint protection enabled on client devices and scan downloaded files before opening them.
