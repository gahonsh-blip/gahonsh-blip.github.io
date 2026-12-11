# File-transfer runtime audit — 11 December 2026

## Scope and evidence

Inspected the current `main` source after merge of PR #168. This is a source/configuration audit, not a claim of authenticated browser testing or live storage access. No customer file contents, credentials, or secrets were accessed.

- Main at audit start: `c45db04468e766e4b6a5fbed2280201f22a28138`.
- Browser transfer component: `assets/js/file-transfer.js`.
- Data facade: `supabase-client.js`.
- Offline/demo engine: `marketplace-local.js`.
- Cloudflare Worker: `cloudflare/file-transfer-worker/worker.js`.
- Picker regression: `tests/file-picker-controls.test.mjs`.
- Offline-fallback regression: `tests/file-transfer-fallback.test.mjs`.
- Prior detailed baseline and competitor benchmark: `docs/FILE-TRANSFER-AUDIT-2026-12-10.md`.

## Confirmed architecture findings

### Configured production transfers must not silently succeed locally

`marketplace-local.js` stores file bytes in browser IndexedDB and metadata in browser localStorage. Those bytes are private to that browser profile; they are not delivered to the other contract participant.

The current `supabase-client.js` wrapper explicitly avoids this failure mode for configured production file transfers:

- `liveFileTransfer` is true when the service label is `Files` and Supabase is configured.
- It attempts the remote service even if the reachability preflight reports false.
- Network failures are re-thrown for configured file transfers rather than being converted into a local IndexedDB success.
- Local mode remains available for intentionally unconfigured/demo deployments.

The existing `tests/file-transfer-fallback.test.mjs` contains two source regression checks for these guarantees. Do not remove or weaken them. This is an important trust boundary: a local-only upload must never be presented as shared with a client or freelancer.

### Two storage paths have different historical limits

The legacy Supabase bucket migration `supabase/migrations/20261204000000_fix_job_attachments_upload.sql` sets `job-attachments` to 25 MiB (26,214,400 bytes) and a narrow MIME list.

The R2 Worker source declares a 150 MiB maximum object, 8 MiB target multipart chunks, a 10 MiB maximum part size, and 50000 maximum central-directory records. The browser component also declares 150 MiB per file, a 500-selection ceiling, and a folder ZIP writer with 100 MiB per-entry and 250 MiB expanded-content bounds (the generated ZIP itself is capped at 150 MiB).

These are distinct transport paths. Do not describe 150 MiB as a universal platform limit until the UI routing, legacy Supabase path, R2 path, deployed Worker and live bucket settings are reconciled. The 25 MiB migration is historical source evidence, not proof of the currently applied live bucket configuration.

### Scanner wording

The R2 Worker identifies its engine as `gahonsh-r2-structure-v1`. It performs signature and ZIP-structure checks and signs its verdict. This is not ClamAV or a general antivirus engine. Do not equate a `clean` structural verdict with malware-free status. The separate asynchronous ClamAV migration history must not be described as an active scanner unless a deployed consumer and successful scan evidence are verified.

## Existing regression coverage inspected

- `tests/file-picker-controls.test.mjs`: source-level assertions for async auth hydration, stale mount token protection, file and folder click handlers, folder `webkitdirectory`, change handlers, browser/Worker blocked-extension parity, and inert `.ps1` classification.
- `tests/file-transfer-fallback.test.mjs`: source-level assertions that configured file transfers bypass a false-negative reachability preflight and do not silently fall back to local storage on network errors.
- PR #168 merged bulk-download visibility parity by using the same `canDownloadRecord` eligibility predicate as individual downloads; it did not alter server authorization or scan verdicts.

These are useful regression checks, but none opens a native picker or proves that two real accounts can exchange bytes.

## Remaining acceptance gaps

1. No authenticated desktop/mobile browser session was available for native file picker hit-testing, keyboard activation, browser provider behavior, or nested directory selection.
2. No two-account test verified freelancer upload, client listing, individual download, bulk download, or unauthorized denial.
3. Live Supabase bucket limits, allowed MIME configuration, migration history and RLS were not queried in this run.
4. Deployed Worker bindings, R2 multipart behavior under interruption, CORS preflight and runtime logs were not exercised.
5. Audio, video, design assets and datasets are not established as end-to-end supported by merely adding extension labels. Each family needs coordinated UI MIME mapping, Worker validation, safe attachment download headers, storage policy, quarantine/scanner behavior and regression fixtures.
6. Production deployment of the latest Main head and the exact deployed `file-transfer.js?v=19` response were not independently verified in this run.

## Recommended next implementation gate

Build a shared positive/negative fixture matrix for browser validation, Worker validation and each storage route. First test ordinary documents/images, source files including inert `.ps1`, unknown extension, MIME/signature mismatch, suspicious signatures, oversize boundary, nested folder ZIP, ZIP directory entries, path traversal, symlink, encrypted entry and expansion-ratio cases. Then reconcile live bucket limits and only broaden media/design/data formats when every layer agrees.

Do not weaken authorization, RLS, quarantine, ZIP safeguards, or the Worker download gate to make a UI control appear functional.

## Official product benchmark references

Checked for the previous 10 December 2026 benchmark; limits are workflow-specific and subject to change:

- Upwork Messages: https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages
- Upwork file sharing / Dropbox: https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- Upwork delivery: https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client
- Fiverr Inbox: https://help.fiverr.com/hc/en-us/articles/37030193818257-Using-your-inbox-effectively
- Fiverr order delivery: https://help.fiverr.com/hc/en-us/articles/360010639617-A-freelancer-s-guide-to-the-Fiverr-order-process
- Freelancer project delivery: https://www.br.freelancer.com/support/freelancer/Project/how-do-i-deliver-a-project
- Freelancer portfolio formats: https://www.freelancer.com/support/Profile/how-to-add-a-portfolio?w=f

Competitor limits are not GAHONSH capacity commitments.
