# Inert binary project-file policy — 11 December 2026

## Scope

This change allows legitimate audio, video, design and dataset deliverables without turning uploads into executable web content. It also gives unfamiliar extensions a conservative fallback: `application/octet-stream`.

## Supported binary families

- Audio: MP3, WAV, OGG, M4A, FLAC.
- Video: MP4, MOV, AVI, WebM, MKV.
- Design/images: PSD, AI, EPS, TIFF/TIF, HEIC.
- Data: Parquet, Feather/Arrow, Avro, NDJSON, SQLite.
- Other unknown extensions: accepted as inert `application/octet-stream`, except the existing blocked launcher/executable extension set.

The browser maps known types and treats unknown extensions as binary rather than rejecting them solely for not appearing in a narrow list. The R2 Worker preserves the explicit blocked-extension deny list, normalizes unknown extensions to `application/octet-stream`, checks known binary signatures where practical, and returns files with `Content-Disposition: attachment`, `Cache-Control: private, no-store`, and `X-Content-Type-Options: nosniff`.

## Limits and storage routes

- R2 Worker: 150 MiB per file; multipart transfer; existing archive protections remain unchanged.
- Legacy Supabase Storage: 25 MiB per file. The migration in this change expands the private `job-attachments` MIME list but intentionally does not increase its size limit.
- Folder ZIP: 500 selected files, 100 MiB per entry, 250 MiB expanded content and 150 MiB generated archive.

A single universal platform limit is not claimed. Actual route depends on whether the R2 transfer endpoint is configured.

## Safety boundary

- Unknown extensions are not interpreted or previewed by the server.
- Downloads remain authenticated and attachment-only with `nosniff`.
- Existing blocked extensions remain blocked at browser and Worker boundaries.
- Known media/data formats receive basic signature checks where a stable header exists.
- Unknown binaries are subject to the Worker executable-signature checks and are still not antivirus-scanned.
- ZIP central-directory, encrypted-entry, symlink, path traversal, entry-count, per-entry, expansion and compression-ratio protections are unchanged.
- Structural checks are not ClamAV and do not prove a file is malware-free.

## Live configuration observed before migration

Supabase project `evdpmombgymthzqegqwr` was ACTIVE_HEALTHY on 11 December 2026. The live private `job-attachments` bucket reported a 26,214,400-byte limit (25 MiB) and a restricted MIME list. Live RLS policies required project participation and a clean scan status for reads; upload metadata required the authenticated uploader, project upload permission and a pending scan state.

The migration only adds MIME values to that existing bucket. It does not change the bucket's privacy, size limit, table policies, scan verdict or download authorization.

## Verification

The added `test:inert-binary` regression checks keep browser, client MIME mapping, Worker policy and migration MIME entries aligned. CI must pass before merge. Authenticated browser testing, real media fixtures against the deployed Worker, and two-account delivery remain separate release gates.
