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
