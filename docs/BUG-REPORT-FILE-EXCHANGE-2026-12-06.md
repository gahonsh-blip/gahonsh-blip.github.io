# Find Bug Documentation — File Exchange — 2026-12-06

## Summary
The File Transfer browser scanner rejected legitimate website source archives because the ZIP deny-list treated `.html`, `.htm`, `.xhtml` and `.svg` as dangerous entries. This produced false positives for ordinary site hand-offs such as `contact.html`, `routine.html` and `safety.html`.

## Findings
| ID | Severity | Finding | Resolution |
|---|---|---|---|
| FILE-001 | High usability | Normal HTML/CSS/JS source files inside a ZIP were blocked by extension alone. | Removed ordinary web source extensions from the ZIP dangerous-extension list; added regression fixture. |
| FILE-002 | High security | Browser-only scanning could be bypassed by calling Storage directly. | Added authenticated server-side scan Edge Function and made Storage SELECT require `scan_status = clean`. |
| FILE-003 | Medium security | ZIP central-directory metadata was not sufficiently validated for path traversal, symlinks, encryption, ZIP64, excessive entries, compression ratio and expanded size. | Added structural checks and fail-closed limits (500 entries, 25 MB per entry, 100 MB expanded, 100:1 ratio). |
| FILE-004 | Medium security | Existing scan metadata had seven pending records labelled with a legacy VirusTotal engine even though no active VirusTotal integration was configured. | Migration marks these rows `legacy-pending-review`; they remain private and unavailable for download until reviewed. |

## Implemented
- Browser pre-check accepts normal HTML/CSS/JS source entries in a website ZIP.
- Browser and server checks block executable/script-launcher entries, VBA markers, encrypted/multi-disk/ZIP64 archives, malformed metadata, path traversal, symlinks, nested archives and ZIP-bomb indicators.
- Authenticated `scan-file-transfer` Edge Function v3 checks the uploaded record belongs to the caller, downloads from the private bucket with the server-only key, and writes a server verdict.
- Project file downloads are blocked by Storage RLS unless the matching metadata row has a clean server verdict and the requester is an authorized participant/uploader/admin.
- No paid antivirus API, paid add-on, or new external service is used.

## Verification
- GitHub Actions Marketplace CI run #134: success.
- Lint: 0 errors.
- Build: success.
- Accessibility: 25 pages verified.
- Security: 142 files verified.
- File safety regression tests: 6/6 passed (website ZIP accepted; executable, traversal, encryption, high-ratio ZIP and malformed archive blocked).
- Schema, local authorization (285 cases), content, chat (101 cases), email (27 cases), leads, payment webhook, Razorpay and social checks passed.
- Supabase migration `20261218000000_gate_file_downloads_on_server_scan` applied successfully.
- Supabase Edge Function `scan-file-transfer` active, JWT verification enabled, version 3.
- Storage bucket `job-attachments` verified private with 25 MB object cap.

## Limitations / pending live test
This is a free structural scanner, not a full antivirus engine. It does not decompress and behaviorally analyze every compressed HTML/JavaScript file, and it does not call VirusTotal or ClamAV. The seven pre-existing pending uploads remain quarantined. A real two-account upload/download exchange still needs to be exercised in the authenticated live UI; automated CI tests validate the scanner logic, not the user's browser session.


## Follow-up incident — 2026-12-06: ZIP MIME alias rejection

### User-visible error
`gahans-play-school-website.zip` was rejected with:
`mime type application/x-zip-compressed is not supported`.

### Root cause
- The browser/runtime (commonly Windows Chrome/Edge) reported the ZIP MIME alias `application/x-zip-compressed`.
- The live `job-attachments` bucket allow-list contained only `application/zip`.
- Supabase Storage validates the upload Content-Type against `allowed_mime_types` and rejected the request before the server-side scan function could run.
- The frontend already mapped `.zip` to canonical `application/zip`, but the job page loaded versioned assets `supabase-client.js?v=22` and `file-transfer.js?v=8`; unchanged query versions allowed a browser/CDN cache to keep an older bundle that sent the browser-reported MIME alias.

### Fix
- Added `application/x-zip-compressed` to the private bucket MIME allow-list while retaining canonical `application/zip`.
- Kept new frontend uploads normalized to canonical `application/zip`, independent of `File.type`.
- Added `Files.contentTypeFor(file)` as the single upload MIME resolver.
- Bumped shared script cache versions across all 21 marketplace HTML pages found by repository code search: Supabase client v23 and file-transfer v9 where the component is loaded.
- Kept the 25 MB cap, private bucket setting, participant RLS and server-side clean-verdict download gate unchanged.
- No paid service or external antivirus API added.

### Verification required
- Confirm the live bucket accepts both ZIP MIME labels and remains private.
- ZIP MIME compatibility regression test: 7/7 passed.
- Full Marketplace CI run `47624060027`: success. Lint and build passed; accessibility 25 pages, security 145 files, file-safety 6/6, schema 141 references, authorization 285 cases, content 25 pages, chat 101, email 27, lead, payment webhook, Razorpay, social 13 and voice 189 checks passed.
- Supabase live bucket query confirms `public = false`, 25 MB cap and both ZIP MIME labels in `allowed_mime_types`.
- Authenticated two-account upload/download test remains the final live workflow verification; automated CI does not simulate your signed-in browser accounts.


## Follow-up incident — 6 December 2026: ordinary source files rejected

### User-visible behaviour
The Project Files panel showed a generic summary such as "uploaded, 9 failed" while some files appeared in the list. The summary hid the actual filename-specific causes because each validation/upload error overwrote the previous status message.

### Root cause confirmed in the current production client code
- The file-transfer allow-list's `EXT_FAMILY` map recognized PDFs, images, Office documents, ZIPs and a small set of text formats, but omitted common project source files such as `.html`, `.css`, `.js`, `.ts`, `.sql`, `.py` and `.php`.
- `contentTypeProblem()` immediately rejected every extension missing from that map, before any Storage request. This explains why the ZIP archive and README files could upload while individual source files were rejected.
- The shared MIME resolver accepts the browser-reported MIME type. The upload component now wraps recognized source files as `text/plain`; the private bucket already allows that MIME type, so no bucket allow-list expansion is needed.
- The panel overwrote per-file errors and then rendered only a count, so the user could not identify which files failed or why.

### Corrective changes in PR
- Add common web, application and programming-language source/documentation extensions to the text-content allow-list.
- Wrap those source files as `text/plain`; they remain downloadable text attachments and are never executed by the website.
- Keep the existing 25 MB per-file cap, ten-file selection cap, private bucket, participant-only Storage RLS, server-side scan and executable/script-launcher deny-list.
- Render a per-file failure list below the upload summary so future errors identify the exact file and reason.
- Add regression coverage for standalone HTML, CSS, JavaScript and Python source files, while retaining ZIP malware/path-traversal tests.
- Bump the shared file-transfer script query version on both job-details and marketplace dashboard pages to prevent stale browser/CDN bundles.

### Supabase production configuration checked
The live `job-attachments` bucket is private, has a 25 MiB object cap, and already allows `text/plain` plus the Windows ZIP MIME alias. No Storage policy relaxation or database migration is needed for this fix. Existing RLS policies remain in place.

### Verification boundary
The production database currently contains three successful project-file records for this project (one ZIP and two README files), each marked `clean`. Failed attempts are not persisted because the client removes the temporary object/metadata on failure. The exact names of the nine failed files cannot be reconstructed from the database. After deployment, repeat the upload with the same selected files and use the new per-file diagnostics to confirm each result. A true authenticated browser test still needs the user's signed-in session.
