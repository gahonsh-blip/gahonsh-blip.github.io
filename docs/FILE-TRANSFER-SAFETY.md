# Project File Transfer & Archive Safety

## Purpose
Contract file transfers are safety-controlled; archive checks are not a guarantee that a file is malware-free.

## Upload flow
1. The browser validates selected files and checks folder contents before creating a folder ZIP.
2. ZIP contents are inspected in the browser for unsafe paths, private Git metadata, prohibited executable/script/macro content, and nested archives.
3. The Cloudflare file-transfer Worker performs a second server-side archive inspection before a file is available for download.
4. The R2 multipart-transfer path is used only when R2_FILE_TRANSFER_URL is configured. Otherwise the legacy Supabase Storage path and its configured limit apply.

## Nested archive policy
Nested .zip, .rar, .7z, .tar, and .gz entries are intentionally blocked. This avoids hiding unreviewed content inside an outer archive and keeps browser and server checks aligned.

When a folder upload contains archive files, the browser pauses before packaging and displays the relative paths found (up to eight, plus a count of additional files). Extract and review each archive separately. If an archive itself is a required deliverable, inspect it and upload it separately only after ensuring it contains no further archive. Do not rename an archive extension to bypass scanning.

A blocked archive is not proof that its contents are malicious; it means the archive contains another archive that requires separate review.

## Size limits and 100 MiB verification
The portal UI advertises a 150 MiB maximum packaged folder size and a 250 MiB expanded-content limit. These are application policy values, not evidence that a 100 MiB upload has succeeded. Cloudflare platform limits also apply to Worker requests.

A valid end-to-end acceptance test must use an authenticated test account; upload a non-nested test file of at least 100 MiB through the portal; confirm the object and record in the configured R2 bucket; download it through the portal; compare source and downloaded SHA-256 hashes; and confirm the clean scan status and expected file size. Do not report 100 MiB support as production-verified until all checks pass. Do not use confidential client data.

## Troubleshooting
- **Nested archive detected**: inspect the listed path, extract and review that archive, then choose the folder again. Upload the reviewed archive separately only if required and it contains no nested archive.
- **Folder upload pauses**: remove or extract archive files from the selected folder, or select only reviewed source files.
- **Legacy size limit still appears**: verify R2_FILE_TRANSFER_URL in public frontend configuration and confirm the Worker is deployed and reachable.
- **Upload succeeds but download fails**: check Worker deployment, R2 bucket binding, transfer record, Supabase authorization and matching worker-secret configuration. Never expose secret values in logs or frontend code.

## Maintainer validation
Run npm ci, npm test, and npm run build before merging. The file-safety regression suite must prove that a normal project ZIP is accepted, a ZIP containing another ZIP is blocked with the exact nested path, and prohibited executable content remains blocked.

After merging, verify production deployment and perform the authenticated end-to-end transfer test above. CI passing alone does not prove Cloudflare R2 connectivity or 100 MiB upload/download functionality.
