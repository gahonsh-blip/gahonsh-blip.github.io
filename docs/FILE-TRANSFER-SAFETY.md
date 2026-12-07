# Project File Transfer & Archive Safety

## Purpose
GAHONSH supports legitimate freelance deliverables while applying layered safety checks. A browser or structural archive check is **not** a full antivirus scan and cannot guarantee that a file is malware-free.

## Supported deliverables
Common business and creative formats (PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, ODT/ODS/ODP, images, text, CSV, and common source-code files) are accepted when their content matches the declared file type and they pass safety checks. ZIP project archives are accepted subject to the archive rules below. The application limit is 150 MiB per file; folder packaging is limited to 500 files, 150 MiB packaged size, and 250 MiB expanded size.

Office Open XML files (DOCX, XLSX, PPTX) are ZIP-based document containers, not ordinary ZIP deliverables. They are inspected for unsafe paths, executable/script payloads, and VBA macro indicators, but their internal ZIP container alone is not grounds for rejecting them. Embedded ZIP/RAR/7Z content inside an Office document is not treated as a nested project archive by the current extension-based rule; it remains subject to the other checks and the recipient should only open expected attachments.

## Upload flow
1. The uploader selects files. The browser checks extension/content consistency and known risky signatures before transfer.
2. ZIP archives are checked for malformed metadata, encrypted entries, ZIP64 limitations, excessive compression ratios, oversized expanded content, symbolic links, unsafe paths, private .git metadata, executable/script launchers, and VBA macro indicators.
3. The Cloudflare Worker repeats structural and signature checks on the uploaded object before marking it clean and making it downloadable.
4. Files remain quarantined unless the server-side check completes successfully.
5. The portal uses the R2 multipart path only when configured; otherwise the legacy Supabase Storage path and its own configured limits apply.

## Nested archive and folder upload policy
Folder uploads no longer fail just because the selected folder contains ZIP/RAR/7Z/TAR/GZ files. The browser separates ordinary project files from archive deliverables: ordinary files are packaged into one folder ZIP, while each archive deliverable is queued as its own upload and scanned independently. This preserves intended ZIP deliverables without hiding them inside a newly generated outer ZIP.

A standalone `.zip` project archive containing another archive (`.zip`, `.rar`, `.7z`, `.tar`, or `.gz`) is still blocked with the exact nested entry path by the browser scanner and Cloudflare Worker. A clean standalone ZIP can upload; a ZIP with a nested archive must be extracted and reviewed before it can be shared. Unsupported archive formats such as RAR/7Z/TAR/GZ remain rejected unless a dedicated parser is added; they are not silently treated as clean. If one archive is blocked, the other files in the folder upload batch can still proceed.

DOCX/XLSX/PPTX are exempt from the *nested project archive* filename rule because their standard format is itself ZIP-based. They are still checked for dangerous content indicators. Do not rename a file extension to bypass checks.

## Uploader / freelancer security responsibility
Every uploader must scan files with a current, reputable antivirus or endpoint-security product **before** uploading and must only share files they are authorized to distribute. Freelancers are specifically responsible for scanning project files and final deliverables before sending them to a client. Clients have the same responsibility for briefs, reference files, and attachments they send to freelancers.

The upload interface displays a short reminder below the file controls asking users to scan files with antivirus before uploading. This reminder is advisory only: it is not a checkbox, declaration, or upload prerequisite. The application does not block an otherwise valid upload merely because the user has not confirmed an antivirus scan. GAHONSH performs additional browser and server-side structural checks, but does not currently provide a full antivirus engine or guarantee malware-free files. Recipients should keep their device protection enabled and scan downloaded files before opening them.

## Blocked / review conditions
Executable and script-launcher types, executable signatures, macro indicators, suspicious PDF active-content markers, malformed/encrypted/unsupported archives, unsafe paths, symbolic links, private Git metadata, and ZIP-bomb indicators are blocked. Unsupported archive formats or encrypted archives must be extracted and reviewed locally; do not disguise them by renaming extensions.

## Size limits and 100 MiB verification
The configured application maximum is 150 MiB. This is a configured limit, not proof of successful end-to-end transfer. A valid acceptance test must use an authenticated test account; upload a non-confidential file of at least 100 MiB through the portal; confirm the R2 object and database record; download it through the portal; compare source and downloaded SHA-256 hashes; and confirm a clean server scan status and exact size. Do not report 100 MiB production support as verified until every check passes.

## Troubleshooting
- **Folder contains archive deliverables**: ordinary files are packaged separately and each archive is scanned as an individual upload. A nested archive inside a ZIP is blocked; inspect/extract it and upload reviewed contents. RAR/7Z/TAR/GZ are not supported by the current scanner.
- **Office document rejected**: verify it is a valid DOCX/XLSX/PPTX and not renamed content; inspect macro-enabled content.
- **Antivirus reminder**: the upload page displays a one-line reminder below the file controls. It does not require a checkbox or block upload; the uploader should scan files before sharing.
- **Safety scan failed / pending**: the file remains unavailable until the server-side check completes. Do not retry repeatedly without checking the upload status.
- **100 MiB transfer failure**: record the upload error, object size, and transfer stage; do not claim successful large-file support without a hash comparison.
