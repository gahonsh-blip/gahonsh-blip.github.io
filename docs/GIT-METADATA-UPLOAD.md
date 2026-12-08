# Project archive upload: root cause and remediation

Date: 8 December 2026

## Reported failures

- Project ZIPs containing `.git` metadata were rejected by an earlier browser scanner.
- ZIPs containing `package-delivery.ps1` were rejected with: "Archive contains a prohibited executable, script launcher or VBA macro".

## Confirmed root cause

The second message came from the deployed Supabase Edge Function `scan-file-transfer`, not a PostgreSQL trigger or check constraint. The live function was version 4 and contained `BLOCKED_ENTRY_EXT` entries for `ps1`, `psm1`, shell scripts and other launchers, plus a VBA macro check. That deployed code was older than the current repository implementation. The same database also had a 25 MiB `file_transfers_size_cap` and a MIME check that did not accept `application/octet-stream`, which can be emitted when a browser does not identify a file MIME type.

The browser scanner already had empty extension deny-lists for ordinary source deliverables. Its archive checks continue to reject unsafe paths, encrypted entries, symlinks, ZIP bombs, oversized entries, malformed directories and excessive entry counts.

## Changes applied

1. Supabase Edge Function `scan-file-transfer` deployed as version 5. Script extensions are no longer rejected solely by extension. ZIP structural checks remain server-side: up to 50,000 total entries, 20,000 files, 8 MiB central directory, 100 MiB per entry, 100:1 compression ratio, 250 MiB total expansion, encrypted entries and symlinks rejected, and path traversal rejected.
2. The Edge Function still requires a definitive ClamAV verdict before marking a Supabase Storage file clean. If ClamAV is unavailable or returns an indeterminate result, the file remains quarantined.
3. Live `file_transfers_size_cap` is now 150 MiB (157,286,400 bytes), matching the R2 Worker upload maximum; it was not removed.
4. `file_transfers_type_allowed` now also accepts `application/octet-stream`. This does not make a file executable: downloads are served as attachments with `X-Content-Type-Options: nosniff`.
5. Added regression coverage for a ZIP containing `package-delivery.ps1` and for inert `.git` metadata, while preserving traversal/encryption/ZIP-bomb rejection.

## Important boundaries

- Supabase Storage bucket uploads remain limited to 25 MiB. Files above that must use the R2 multipart path (150 MiB maximum).
- The live Cloudflare R2 Worker was also updated to version 10. It now allows `.ps1` and `.psm1` both as standalone deliverables and ZIP entries, removes the obsolete `.git` archive rejection, and aligns archive limits to 50,000 total entries, 20,000 files, 8 MiB central directory, 100 MiB per entry and 250 MiB expanded size. Folder entries do not consume the file-count or expansion budget.
- The deployed R2 Worker is still the legacy HMAC-signed structural scanner; it does not have the newer Queue/ClamAV bindings. Its clean verdict is structural-only, not antivirus. The UI labels it accordingly. The separate Supabase Storage Edge Function v5 requires ClamAV and leaves files quarantined if no definitive verdict is available.
- Accepting source scripts as files does not execute them. They are served as downloads/attachments; users should inspect downloaded scripts before running them.
- The Supabase Storage bucket remains capped at 25 MiB; the 150 MiB database metadata cap is for the R2 transfer path.
