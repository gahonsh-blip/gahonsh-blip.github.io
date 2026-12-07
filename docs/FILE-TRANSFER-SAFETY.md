# Project File Transfer & Malware Scanning

GAHONSH uses a private quarantine-first upload flow. A file is not downloadable merely because upload finished.

## Antivirus workflow

- New R2 uploads are stored privately and queued for asynchronous ClamAV scanning.
- The Worker streams the R2 object to the authenticated ClamAV gateway; file bytes are never placed in queue messages.
- Only a ClamAV `OK` result sets `scan_status=clean`.
- A ClamAV `FOUND` result is marked `infected` and remains blocked.
- Scanner outage, timeout, unknown response or retry exhaustion results in `error`; the file remains quarantined.
- Browser checks validate basic format and archive structure. They are not antivirus verdicts.
- Legacy Supabase Storage uploads call the same ClamAV gateway through the `scan-file-transfer` Edge Function.

Text scripts and source files are not rejected solely because of their extensions. PowerShell, shell, batch, VBScript and common source formats are accepted as text files and scanned by ClamAV. ZIP archives and Office Open XML files are scanned recursively by ClamAV. Structural controls still reject malformed/encrypted ZIPs, path traversal, symlinks, private `.git` metadata and configured ZIP-bomb limits; these are not malware detections.

## Status meanings

| Status | Meaning | Download |
|---|---|---|
| pending | Awaiting queue/recovery | Blocked |
| queued | Scan job accepted | Blocked |
| scanning | ClamAV is inspecting the file | Blocked |
| clean | ClamAV returned OK | Allowed |
| infected | ClamAV returned FOUND | Blocked |
| suspicious | Archive structure cannot be inspected safely | Blocked |
| error | Scan did not complete | Blocked |

## Limits

- R2 file maximum: 150 MiB.
- ZIP entries: 500; central directory: 2 MiB.
- Expanded ZIP budget: 250 MiB.
- ClamAV stream limit: 200 MiB; max file: 150 MiB; max scan size: 300 MiB.
- ClamAV archive recursion: 20; max files per scan: 2,000.

## Operations

The self-hosted scanner is in `scanner/`. It must be reachable by the Worker over HTTPS; keep ClamAV's TCP port private. See [scanner/README.md](../scanner/README.md) for setup, queue prerequisites, secrets and tests.

This code change does not deploy the scanner, create Cloudflare queues, set secrets or apply SQL migrations. Until those prerequisites are configured, R2 uploads remain quarantined and cannot be downloaded.
