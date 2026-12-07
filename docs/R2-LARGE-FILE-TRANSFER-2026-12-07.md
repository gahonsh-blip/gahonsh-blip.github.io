# GAHONSH Freelancing — 100 MB+ project file transfer

Date: 7 December 2026

## Root cause confirmed

The 25 MB ceiling was enforced in three independent places:
1. Browser component assets/js/file-transfer.js rejected files over 25 MiB and capped folder ZIP creation.
2. Supabase Edge Function scan-file-transfer rejected stored objects over 25 MiB.
3. The live private Supabase bucket job-attachments has file_size_limit = 26214400 (25 MiB).

The Supabase organization is on the Free plan. Supabase documents a 50 MB global maximum on Free projects, so raising the existing bucket to 100 MB is not a valid free-tier fix. The dedicated R2 bucket is the separate storage path for larger files.

## Free-tier budget

The new bucket uses Standard storage. Cloudflare R2's published free tier includes 10 GB-month of Standard storage, 1 million Class A operations and 10 million Class B operations per month; internet egress is free. The free tier does not apply to Infrequent Access storage. A 100 MiB file kept for a full month uses about 0.1 GB-month, so approximately 100 such files stored for the entire month would use the 10 GB-month allowance before counting other files and operations. Monitor usage in the Cloudflare dashboard; exceeding the allowance can create charges.

## New architecture

- Supabase Auth remains the identity provider.
- Supabase file_transfers remains the metadata and participant-RLS source of truth.
- Existing records default to storage_provider = supabase and continue using the old private bucket.
- New records explicitly use storage_provider = r2.
- Cloudflare Worker gahonsh-freelancing-file-transfer uses the dedicated private R2 bucket gahonsh-freelancing-files.
- Uploads use 8 MiB multipart chunks, with up to three retries per part. Part ETags and the upload ID are saved in the browser so the same selected file can resume after refresh for up to 23 hours.
- Downloads are streamed through the authenticated Worker; R2 is never public.
- The Worker verifies the Supabase access token, and Supabase RLS controls metadata insertion and reads.
- The Worker scans uploaded object signatures and ZIP central-directory metadata before a signed database RPC can mark the row clean.
- A private HMAC secret is shared between the Worker and a non-exposed database secret table. It must never be committed to Git.

## Limits in this implementation

- Maximum single object: 150 MiB.
- Multipart chunk size: 8 MiB (last chunk may be smaller).
- ZIP entries: maximum 500.
- ZIP central directory: maximum 2 MiB.
- Individual expanded ZIP entry: maximum 100 MiB.
- Total expanded ZIP size: maximum 250 MiB.
- Encrypted, multi-disk, ZIP64, nested archives, symlinks, path traversal, .git metadata, executable/script-launcher entries and VBA macro payloads are rejected.

This is a structural safety scanner, not a full antivirus engine. It does not call a paid scanner, VirusTotal or ClamAV. The UI must not label files antivirus clean; the status is Safety scan passed.

## Deployment requirements

1. Apply migration 20261207000000_add_r2_large_file_transfer.sql.
2. Generate a random secret of at least 32 bytes. Store it in private.file_transfer_worker_secrets under r2-file-transfer and set the same value as the Worker secret FILE_SCAN_HMAC_SECRET. Never paste it into GitHub or browser code.
3. Deploy this Worker with the R2 binding FILES_BUCKET, plus the non-secret Supabase URL and publishable key variables.
4. Set window.GAHONSH_CONFIG.R2_FILE_TRANSFER_URL in supabase-config.js to the deployed Worker URL.
5. Bump the cache query version for supabase-client.js and file-transfer.js on every page that loads them.
6. Run CI, Worker health check, 20 MiB/100 MiB/150 MiB upload tests, retry/cancel tests, ZIP safety tests, and authenticated client/freelancer end-to-end tests.

## Rollback

Do not delete the R2 bucket or old Supabase bucket. To disable new R2 uploads, remove the Worker URL from the frontend config. Existing R2 files still require the Worker URL to download; restore the URL to re-enable them. Supabase-stored legacy files remain unchanged.

## Acceptance checklist

- [ ] Migration applied and verified.
- [ ] Worker deployed and health endpoint passes.
- [ ] HMAC secret matches in Worker and database.
- [ ] R2 binding points only to gahonsh-freelancing-files.
- [ ] New upload creates an R2 metadata row and receives a server scan verdict.
- [ ] 100 MiB upload succeeds.
- [ ] Client and hired freelancer can exchange files.
- [ ] Nonparticipant and signed-out download requests are denied.
- [ ] Old Supabase-backed files still download.
- [ ] CI and production browser tests pass.
