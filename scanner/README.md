# GAHONSH ClamAV asynchronous file scanning

## Architecture

1. The authenticated Worker completes the R2 multipart upload into a private bucket.
2. The Worker writes `scan_status=queued` and publishes only the file ID and object key to Cloudflare Queue.
3. The Queue consumer streams the private R2 object to the authenticated scanner gateway.
4. The gateway streams bytes to ClamAV using the daemon's INSTREAM protocol; it does not buffer the entire 150 MiB file in memory.
5. Only a ClamAV `OK` result changes the database row to `clean`. A `FOUND` result becomes `infected`.
6. Scanner/network/time-out/unknown results are retried. After retries the row becomes `error`; it remains private and cannot be downloaded.
7. A five-minute scheduled recovery re-enqueues old pending R2 records that have a completed object. Existing R2 rows previously marked clean by the structural-only scanner are reset to pending by the migration.

The browser no longer blocks text scripts merely because of their extension. Scripts, ordinary source files, Office files and ZIP archives are passed to ClamAV. ZIP path traversal, symlinks, malformed directory structures, encrypted ZIPs and configured decompression limits remain structural safety controls; these are not reported as virus detections.

## Scanner host

Run this directory on a server that can keep Docker containers running. ClamAV needs substantial RAM: plan for at least 4 GiB on the scanner host because the signature engine itself can use more than 1 GiB and database reloads temporarily require additional memory. Keep queue concurrency low (the Worker is configured for one active scan at a time). The scanner HTTP gateway must be reachable by the Cloudflare Worker over HTTPS. Keep port 3310 private; it is only exposed on the Docker network. The Compose file binds the HTTP gateway to localhost, so publish it through a TLS reverse proxy or a Cloudflare Tunnel with access limited to the Worker source. Do not expose the ClamAV daemon port publicly.

1. Copy `.env.example` to `.env` and set a cryptographically random `CLAMAV_AUTH_TOKEN` (at least 32 random bytes).
2. Start with `docker compose up -d --build`. The first signature database download can take several minutes.
3. Confirm `GET /health` through the private HTTPS endpoint returns `200` and `{"ok":true}`.
4. Monitor ClamAV database update logs and disk space. The official image runs signature updates; do not disable freshclam.
5. Configure the HTTPS endpoint in the Cloudflare Worker secret `CLAMAV_SCANNER_URL` and set the same token in `CLAMAV_AUTH_TOKEN`.

## Cloudflare prerequisites (not deployed by this change)

Create the queues once in the Cloudflare account:

```sh
npx wrangler queues create gahonsh-file-scan
```

Set Worker secrets (never commit these values):

```sh
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put CLAMAV_SCANNER_URL
npx wrangler secret put CLAMAV_AUTH_TOKEN
```

The Worker also needs the existing R2 bucket binding and Supabase public URL/key. Apply the migration `supabase/migrations/20261207010000_add_clamav_async_quarantine.sql` before enabling the queue consumer. This work intentionally does not create queues, set secrets, run migrations, or deploy services.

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
