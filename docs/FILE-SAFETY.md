# File Safety and Malware Scanning

GAHONSH keeps marketplace attachments in private storage. The browser and server perform structural checks; those checks are **not antivirus** and do not prove that a file is malware-free.

## Browser pre-check

The browser validates supported file signatures and ZIP central-directory metadata. It rejects malformed, encrypted, multi-disk and unsupported ZIP64 archives; unsafe paths (including path traversal); symbolic links; private `.git/` repository metadata; excessive entry counts, expanded sizes and compression ratios; and active PDF content detected by the implemented marker checks.

The browser does not provide a trusted malware verdict. A browser result of `clean` means only that the implemented structural checks did not reject the file. Extension or filename heuristics must not be described as antivirus, and EICAR text is not a substitute for a real engine verdict.

## Server-side scanner

The authenticated `scan-file-transfer` Supabase Edge Function verifies the caller JWT, checks that the caller uploaded the referenced record, verifies project-folder ownership, downloads the private object using the server-only service key, and repeats size and ZIP structural checks.

For objects stored in Supabase Storage, the function requires `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN`, then calls the scanner over HTTPS with bearer authentication. Only an explicit `clean` or `infected` response is accepted. Missing configuration, network errors, malformed responses, or unsupported verdicts return an error; the file must remain quarantined. R2 asynchronous Queue scanning is a proposed architecture, not a currently provisioned production path: the connected Cloudflare account currently reports zero Queues. The deployed Worker currently performs synchronous structural checks only.

A scanner result is an engine verdict at a point in time, not an absolute guarantee. Keep engine name, timestamp and status with the transfer record.

## Download gate and privacy

- The `job-attachments` bucket remains private.
- Download authorization continues to require the existing project-participant/uploader/admin policy and an eligible server-side scan status.
- `pending`, `unknown`, `error`, `suspicious` and `infected` are not downloadable as clean.
- Never make `clamd` TCP port 3310 public. Use an authenticated HTTPS gateway and restrict network reachability.
- Do not upload private customer files to public multi-engine scanning services.
- VirusTotal Public API is not approved for this commercial marketplace.
- Structural validation is not an antivirus verdict.

## Current limitations and deployment status

The Supabase Edge Function source contains an optional ClamAV HTTPS call, but live configuration values were not read. The live Cloudflare account has zero Queues and the deployed Worker source uses `gahonsh-r2-structure-v1`; it contains a literal EICAR marker check and executable-magic heuristic, neither of which is antivirus. Current repository `main` no longer includes the literal EICAR Worker check, so production Worker and source are out of sync. A genuine ClamAV HTTPS endpoint, queue consumer, or production scanner configuration is not established. Do not claim production antivirus coverage without a successful staging end-to-end scan and direct production evidence.

No production migration, Worker deployment, RLS change, secret update or DNS/tunnel change is authorized by this document. PR #102 migration remains blocked until scanner endpoint, queue consumer, staging tests, rollback and impact on existing records are verified.

## Regression fixtures

`npm run test:file-safety` uses synthetic in-memory fixtures. It covers normal project archives, private `.git/` metadata, path traversal, encrypted entries, excessive compression ratios and malformed ZIP data. This test suite verifies structural behavior only; it does not emulate a ClamAV verdict or scan customer data.

The authenticated live end-to-end test still requires two authorized marketplace accounts and an isolated staging project.