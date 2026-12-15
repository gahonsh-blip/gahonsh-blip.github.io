# File picker audit — 9 December 2026, 23:28 IST

## Scope and source baseline

Reviewed the current `main` branch at `2d04398e31f502e1834d3a06d3988d395e3ca2cb` (14:35:22 UTC), including:

- `assets/js/file-transfer.js` (`7edfe224a97df9e846238a0e456700450168308e`)
- `job-details.html` and `assets/js/job-details-flow.js`
- `marketplace-dashboard.html`
- `supabase-client.js` and `marketplace-local.js`
- `cloudflare/file-transfer-worker/worker.js` and `scripts/check-r2-file-transfer.mjs`
- Existing picker, fallback, ZIP safety and marketplace CI checks
- Open file-related pull requests, without modifying or closing unrelated work

The repository contains a single shared project-file panel. Its actual visible labels in this revision are **“Choose files”** and **“Choose folder”**, not “Upload files” and “Upload folder”.

## Confirmed source-level behavior

1. The two controls are real `type=button` elements. Their click handlers synchronously call the associated hidden input's `.click()` while the upload queue is idle.
2. The ordinary input is `multiple`; the folder input is `multiple` and sets `webkitdirectory` plus the legacy `directory` attribute. Both have change handlers.
3. Folder selection uses `webkitRelativePath` to preserve relative paths when packaging regular files. Existing archive files are kept as separate upload candidates.
4. The upload handler has a `busy` guard and a `finally` block that clears it. The component rechecks the current authenticated user before processing.
5. The component's `mount()` returns without rendering when `GahonshAuthUI.getCurrentUser()` is absent. The job-details entry point also refuses to mount unless `isMarketplaceReady()`, a real job record and the shared component exist. The marketplace dashboard has a similar backend-readiness gate.
6. The picker CSS clips the inputs to a 1px region; the buttons use explicit JavaScript activation rather than a label. Static source does not show an obvious click handler omission or a disabled attribute on either picker button.

## Root-cause status

**No native picker click failure was reproduced in this run.** A source-level assertion is not a browser reproduction. No supported browser automation/session or authenticated client/freelancer test accounts were available to inspect hit-testing, overlay/z-index, pointer-events, browser chooser activation, mobile behavior or actual file selection.

The strongest actionable mount-path hypothesis is the readiness/authentication gate: if the session is not yet hydrated when the host is mounted, or `isMarketplaceReady()` is false, the upload panel is not mounted at all. This would look like missing/non-responsive upload controls, but it is not proven to be the reported incident. The existing implementation must be exercised in a real browser before changing this gate; bypassing it could expose private files or offer uploads that RLS will reject.

## Backend and security path reviewed

- Browser flow: pre-check → `GahonshDB.Files.upload` → Supabase metadata / R2 multipart path → server structural scan verdict → refreshed file list.
- Worker source: 150 MiB object ceiling, 8 MiB multipart chunks, private R2 binding, caller JWT validation, RLS-visible metadata, HMAC-signed scan finalization and private/no-store attachment downloads.
- The Worker extension allow-list is still narrower than the requested all-content policy; audio, video, design assets and arbitrary datasets are not established as supported merely because the browser UI accepts a selection.
- Structural ZIP checks are not antivirus. No verified ClamAV verdict is claimed here.
- Individual and bulk download code should continue to be checked against the same `canDownloadRecord` eligibility gate and server-side authorization; source inspection is not a two-user authorization test.

No production customer file content, secret, Supabase policy, migration, storage object or Cloudflare binding was accessed or changed.

## Release / deployment evidence

The Marketplace CI run for this main commit passed:

- https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48325686746

The GitHub Pages publish job initially failed while fetching the just-uploaded artifact metadata (the job log reported zero artifacts although the upload step had finalized artifact `16297240985`). I retried only the failed deployment job. The retry completed successfully; job `148532996699` has all steps successful:

- https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48325686708

This establishes a successful Pages deployment workflow for commit `2d04398e31f502e1834d3a06d3988d395e3ca2cb`; it does not establish that the reported chooser issue is fixed or that authenticated file exchange works in production.

## Existing regression coverage

The repository already contains `tests/file-picker-controls.test.mjs`, which asserts button creation, type, click-handler wiring, folder attributes and change listeners. It is static source-pattern coverage, not a simulated DOM click or browser E2E test. The latest Marketplace CI run above passed, but no new test was added or executed locally during this audit.

## Next acceptance work

1. Reproduce on desktop Chromium and mobile Safari/Chrome using a signed-in client and freelancer.
2. Capture whether the host is mounted, whether `canUpload` is true, and whether the native file chooser opens for both controls. Check the browser console and computed hit target before changing CSS or event wiring.
3. Verify delayed auth hydration and backend readiness; if they are the cause, make mounting idempotent and re-run after auth readiness without weakening authorization.
4. Exercise nested folders, cancellation, multiple selections, upload interruption/resume, per-file errors, individual and bulk download, and nonparticipant denial.
5. Verify live Worker version/bindings, R2 multipart behavior and metadata RLS separately from the Pages deployment.

**Status:** repository source trace and deployment retry completed; picker click reproduction and authenticated end-to-end acceptance remain open.


## Additional source-level policy parity finding — 10 December 2026, 03:29 IST

A focused comparison of the current `main` source confirms a narrower mismatch than the earlier generic extension-policy note:

- In `assets/js/file-transfer.js`, `EXT_FAMILY` explicitly classifies `.sh`, `.bash`, `.zsh`, `.bat`, `.cmd`, `.vbs`, `.vbe`, `.jse`, `.wsf` and `.wsh` as text. `DANGEROUS_EXT` and `BLOCKED_EXT` are currently empty, so the browser-side extension checks do not reject these names.
- The same frontend's `contentTypeProblem()` rejects unknown extensions, so arbitrary audio/video/design/data extensions do **not** pass merely because the blocked set is empty.
- The Worker has a separate explicit `BLOCKED` set containing `sh`, `bash`, `zsh`, `bat`, `cmd`, `vbs`, `vbe`, `jse`, `wsf` and `wsh`, and a positive `ALLOWED` set that omits them. Therefore a text-looking shell/batch/script-launcher file can pass the browser pre-check and then be rejected by the authoritative `POST /v1/uploads/start` endpoint with HTTP 415.
- `.ps1` and `.psm1` are explicitly allowed by the Worker. They remain inert downloadable data; the Worker does not execute them.

This is a **confirmed frontend/Worker policy-parity defect**, not a confirmed cause of the native file chooser failing to open. The upload handler catches per-file failures and reports them after selection, so it can explain a subset of "file action failed" reports but cannot explain an absent picker UI or a chooser that never opens.

### Safe disposition

Do not solve this by simply removing the Worker block list. The server policy is authoritative. Choose one explicit policy for shell/batch formats, align both layers, and add table-driven tests that assert the same outcome at browser validation and Worker upload-start. Until a deliberate policy decision is made, the safer behavior is to reject those formats in the browser with the same actionable explanation rather than allow selection and fail later. Do not broaden support for arbitrary unknown types until matching content-family validation, private bucket constraints and server scan behavior have been reviewed.

### Evidence and limitations

- Source refs: `assets/js/file-transfer.js` (`EXT_FAMILY`, `DANGEROUS_EXT`, `BLOCKED_EXT`, `contentTypeProblem()`, `validate()`); `cloudflare/file-transfer-worker/worker.js` (`BLOCKED`, `ALLOWED`, `POST /v1/uploads/start`).
- No customer file was opened, no secret or live binding was read, and no Supabase/Cloudflare configuration was changed.
- No browser/account E2E was available in this run. The mismatch is established by source comparison; runtime HTTP 415 is the expected Worker branch for these extensions, not a captured production network trace.
