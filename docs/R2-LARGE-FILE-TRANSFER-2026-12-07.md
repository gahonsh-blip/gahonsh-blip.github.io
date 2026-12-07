# GAHONSH Freelancing — asynchronous ClamAV file transfer

Date: 7 December 2026

## Architecture

- Supabase Auth remains the identity provider; `file_transfers` remains the metadata source of truth.
- Existing Supabase Storage objects remain private and retain their paths.
- New large uploads use private R2 multipart storage (150 MiB maximum).
- After multipart completion the Worker records `queued` and publishes only the file ID/object key to Cloudflare Queue. Upload does not wait for antivirus scanning.
- Queue consumers stream R2 objects to the authenticated ClamAV gateway.
- Only ClamAV `OK` sets `clean`; `FOUND` sets `infected`. Structural archive violations become `suspicious`; scan errors remain quarantined.
- Downloads require a clean ClamAV verdict; the Worker also checks the scan-engine marker.
- A five-minute scheduled recovery re-enqueues old pending R2 rows with completed objects.
- Legacy Supabase Storage uploads use the same ClamAV gateway through the Edge Function (25 MiB bucket ceiling).

## Required deployment steps — intentionally not performed

1. Apply `supabase/migrations/20261207010000_add_clamav_async_quarantine.sql`.
2. Run `scanner/` on a Docker host and publish its HTTP gateway through HTTPS. Keep ClamAV TCP port private.
3. Create Cloudflare Queue `gahonsh-file-scan`.
4. Set Worker secrets `SUPABASE_SERVICE_ROLE_KEY`, `CLAMAV_SCANNER_URL`, `CLAMAV_AUTH_TOKEN`.
5. Set Supabase Edge Function secrets `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN`.
6. Deploy the Worker and Edge Function only after scanner health and secrets are verified.
7. Run CI plus live EICAR, clean-script, infected-ZIP, timeout and client/freelancer access acceptance tests.

No secret values belong in Git, browser JavaScript or this document. This commit does not deploy services or change live resources.
