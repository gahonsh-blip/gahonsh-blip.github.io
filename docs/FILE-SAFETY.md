# File Safety and Malware Scanning

GAHONSH accepts ordinary project deliverables and website source-code archives while keeping project files private. The browser pre-check is advisory; the authenticated server path is authoritative for access, file policy and download eligibility.

## ZIP MIME compatibility

Windows Chrome/Edge commonly report `.zip` uploads as `application/x-zip-compressed`, while the registered/common canonical type is `application/zip`. The private Storage bucket accepts both MIME labels to avoid rejecting older cached browser bundles. Current frontend code explicitly normalizes `.zip` uploads to `application/zip`. The MIME label is not treated as a malware verdict; archive structure checks still run.

## Accepted source-code ZIPs

A ZIP containing normal website source files such as `.html`, `.htm`, `.css`, `.js`, `.mjs`, `.php`, `.py`, `.rb`, `.json`, images, `.gitignore` and documentation is not rejected merely because those files are present. PHP/Python/Ruby source is inert inside a ZIP download; actual executable/launcher types and compiled Java `.class` files remain blocked. `.gitignore` is accepted as a known safe dotfile, while `.git/` repository metadata is blocked to avoid accidentally sharing repository internals. This is required for website development hand-offs.

## Browser pre-check

The browser performs bounded, local checks for supported file signatures, active PDF markers, ZIP central-directory structure, unsafe paths, symbolic links, private `.git/` metadata, entry counts, expanded sizes and compression ratios. It does not recursively inspect archive contents, recognize the EICAR test string, or provide an antivirus verdict. A browser result of `clean` means only that these local checks did not reject the file.

## Server-side gates

### Cloudflare R2 route

The deployed `gahonsh-freelancing-file-transfer` Worker independently verifies the Supabase JWT and project access, enforces the 150 MiB upload limit, applies its extension/signature policy, inspects ZIP entries, and rejects prohibited launchers, VBA payloads, nested archives, unsafe paths, symlinks and private Git metadata. It stores bytes in the private R2 bucket and uses the HMAC-protected Supabase finalization RPC to update scan metadata.

For this route, `scan_status = 'clean'` means the Worker structural checks passed. It is **not** an antivirus verdict. The production Worker has an R2 binding and the required Supabase/HMAC bindings; no Cloudflare Queue or antivirus consumer is currently provisioned.

### Legacy Supabase Storage route

The active `scan-file-transfer` Supabase Edge Function (JWT verification enabled) verifies the caller and uploader, checks the project-folder path, downloads the private object with server-side credentials, and performs server-side structural checks. It also requires `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN` to call an authenticated HTTPS scanner. Missing configuration, network failures or an unsupported scanner verdict must leave the file unavailable rather than treating it as clean. The presence and successful operation of those scanner settings were not verified in this audit.

## Security boundary — important

Neither browser heuristics nor the Cloudflare R2 Worker structural scan proves that a file is malware-free. Do not label these results “antivirus clean”. The legacy Supabase Storage path can use ClamAV only when its HTTPS scanner is configured and verified.

The unapplied migration `20261207010000_add_clamav_async_quarantine.sql` is deliberately **blocked**: it resets previously clean R2 rows to `pending`, but the Cloudflare account has no Queue/consumer to process them. Applying it now would quarantine existing project files without a working rescan path. Do not apply it until the scanner service, Queue, consumer, retries and clean/infected acceptance tests are deployed.

## Storage and access

- Cloudflare R2 route: 150 MiB maximum per file; multipart uploads use 8 MiB parts.
- Legacy Supabase Storage `job-attachments` bucket: 25 MiB limit. This is a separate fallback path, not the R2 limit.
- Both storage paths must remain private. Never expose R2 object keys or long-lived public URLs.
- Downloads require the existing project-participant/uploader/admin authorization and an eligible server-side status.
- Untrusted HTML, scripts and binaries are downloadable attachment data only; use safe attachment headers and `X-Content-Type-Options: nosniff`.

## Test cases

`npm run test:file-safety` builds small ZIP fixtures in memory and checks:

| Fixture | Expected |
| --- | --- |
| Website ZIP with HTML, CSS, JS, PHP source and `.gitignore` | Clean |
| Standalone `.gitignore` | Clean |
| ZIP containing `.git/config` | Suspicious |
| ZIP containing payload.exe | Suspicious |
| ZIP with a ../ path | Suspicious |
| ZIP with encrypted entry flag | Suspicious |
| ZIP with an excessive compression ratio | Suspicious |
| ZIP with a malformed central directory | Suspicious |

The live end-to-end check still requires two authenticated marketplace accounts and a real project: client uploads, hired freelancer downloads, freelancer uploads, client downloads. A browser-only static test is not a substitute for that authenticated live test.


---

## Repository reconciliation — 8 December 2026

**This section supersedes conflicting limits and extension statements above where they describe the current implementation.** The earlier sections are retained as historical notes; they must not be used as current operational configuration.

Current main-branch source inspection found:

- The browser transfer module declares a 150 MiB per-file ceiling (assets/js/file-transfer.js).
- The current Cloudflare Worker declares the same 150 MiB ceiling and accepts a configured extension set that includes .ps1 and .psm1 as inert project-file data. The Worker rejects a separate set of actual launcher/executable formats and checks file signatures where implemented.
- ZIP entries named with .ps1 are not in the Worker BLOCKED set. ZIP structural checks still reject configured dangerous launchers, VBA payloads, nested archives, unsafe paths, symlinks and configured archive-limit violations.
- The browser and Worker perform safety/structure checks; neither is a verified ClamAV deployment or a full antivirus verdict.
- The current source-level limit does not prove the live Supabase bucket, database constraint, R2 binding or deployed Worker is configured identically. Verify those independently before publishing a capacity promise.
- The Worker currently has an explicit ALLOWED extension set. It includes many development formats and PowerShell source files, but it is not yet the broad content-neutral policy requested for all audio, video, design and dataset formats. Do not describe every file type as supported.
- Storage downloads must remain attachment-only with X-Content-Type-Options: nosniff; untrusted HTML and scripts must never be served as active website content.

### Acceptance gap

A follow-up implementation is still required to reconcile the Worker extension policy, browser content-family checks, Supabase bucket MIME constraints and SQL constraints for legitimate audio/video/design/dataset formats. It must add positive and negative fixtures for each new family, retain path/ZIP protections, and prove the same authorization gate for individual and bulk downloads. Do not widen the server allow-list without matching validation and tests.

Last source review: 8 December 2026. This is a repository-source reconciliation, not a live account, bucket or deployed-Worker verification.

---

## Production file-transfer authentication gate — 13 December 2026

The marketplace Auth service can intentionally fall back to a browser-local demo session when Supabase cannot be reached. A local/demo identity is **not** a Supabase JWT and must never be treated as permission to use the private R2 Worker or private Supabase Storage.

The file-transfer panel now checks, before rendering upload controls or listing project files, that:

1. Supabase is configured for this deployment;
2. the Supabase SDK client is available;
3. auth.getSession() returns an access token; and
4. the verified remote session user ID matches the user hydrated by the marketplace UI.

If any check fails in a configured deployment, the panel shows an accessible status explaining that secure project files require a verified online session. It does not render upload controls and does not claim that a file was uploaded. Intentionally unconfigured/demo deployments retain their local-only behavior.

This prevents a local sign-in success from being mistaken for a remote project identity. The Worker continues to independently verify the Supabase JWT and project/contract authorization; the browser check is a UX guard, not an authorization boundary.

Regression coverage: tests/file-picker-controls.test.mjs verifies that the remote-session gate runs before upload controls are created and that the visible offline/demo message is present. This static regression test does not replace a real authenticated browser upload.

**Remaining acceptance requirement:** use two real Supabase accounts on the deployed site to test file picker activation, R2 upload, client delivery and third-party denial. Do not use local/demo sessions for this test.


---

## Marketplace file-sharing benchmark — 13 December 2026

Official help pages checked on 13 December 2026. Limits below are the limits stated by those pages at access time; they are competitor-specific and are not GAHONSH capacity promises.

| Product | Official documentation and observed behavior | GAHONSH application |
| --- | --- | --- |
| Upwork | [How to submit work and milestones](https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client) states that deliverables and files sent through Messages may be 1 GB or less. [Share documents, files and more](https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork) describes message attachments and Dropbox sharing. | Keep contract/project-scoped delivery and private access. Offer external cloud links only as an explicit alternative; never silently publish a private storage URL. |
| Fiverr | [Using your inbox effectively](https://help.fiverr.com/hc/en-us/articles/37552118241809-Using-your-inbox-effectively) states that Inbox attachments can be up to 1 GB and recommends a cloud service such as Google Drive for larger files. | Keep in-site attachments for normal deliverables; for files exceeding configured GAHONSH limits, offer a clearly labelled external-link workflow with user-controlled permissions. |
| Freelancer.com | A targeted search of Freelancer.com official support/help pages did not return an authoritative current attachment-size or folder-upload specification. Public project pages are not reliable evidence of platform limits. | Do not copy or assume a limit. Verify official support documentation before publishing a benchmark figure. |

The current GAHONSH source limit remains 150 MiB per file for the R2 Worker route (subject to independent verification of deployed Worker, bucket and database configuration). It must not be described as equivalent to the 1 GB limits stated by Upwork or Fiverr.

The benchmark is about workflow patterns, not competitor UI: project-scoped access, message/order attachments, resumable or external alternatives for oversized files, visible transfer status, and permission-aware delivery. GAHONSH must preserve its own UI and security model.

Sources accessed: 13 December 2026. This benchmark records official help-page statements found in search excerpts; it does not establish any undocumented behavior such as folder upload, version history, or preview support.


---

## Current recovery implementation and production gate — 23 December 2026

The repository now contains a Cloudflare Queue consumer handler and a bounded retry/DLQ configuration in `cloudflare/file-transfer-worker/wrangler.toml`. The consumer streams the R2 object to an authenticated HTTPS ClamAV gateway, accepts only definitive ClamAV `clean` / `infected` verdicts, and signs the result for the service-side finalizer. Unknown results, missing configuration, object-size mismatch and finalizer errors are retried; they never authorize a download.

**This source implementation is not yet active in the Cloudflare account.** The live Queue inspection observed zero consumers for both `gahonsh-r2-scan` and `gahonsh-r2-scan-dlq`. The deployed Worker secret inventory contained `FILE_SCAN_HMAC_SECRET`, but not `CLAMAV_SCANNER_URL` or `CLAMAV_AUTH_TOKEN`. Keep the Queue consumer unregistered until an HTTPS ClamAV host is running and both Worker secrets are set. Registering it earlier would only consume/retry messages without a scanner.

The staged migration `supabase/blocked/20261223174500_finalize_r2_clamav_queue_verdicts.sql` allows service-side finalization of signed ClamAV verdicts while preserving the existing HMAC check, uploader-only authenticated structural rejection, pending-only state transition and least-privilege grants. It is deliberately outside the active migrations folder until CI is green and production activation is approved. The companion `finalize-r2-file-scan` Edge Function uses Supabase's server-side service-role key internally; that key is not sent to the Worker or browser. Apply the staged migration and deploy the Edge Function before registering the Queue consumer.

Pending legacy Supabase Storage files now expose a manual **Retry scan** action only to their original uploader. It invokes the existing authenticated `scan-file-transfer` function. The file remains quarantined if the scanner is unavailable or returns no definitive verdict. Pending R2 rows expose the requeue action only after `GAHONSH_CONFIG.R2_SCAN_QUEUE_READY` is explicitly set to `true` for a live deployment with a working consumer.

**Production acceptance is still outstanding:** the current aggregate remains 1 R2 + 7 Supabase Storage rows in `pending` at the last read-only check. No file was marked clean by this source change. A real scanner host test (including EICAR), Queue consumer registration, retry/DLQ observation and authenticated Client/Freelancer download checks are required before the antivirus pipeline can be called operational.
