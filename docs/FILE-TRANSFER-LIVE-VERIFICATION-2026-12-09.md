# File-transfer live verification addendum — 9 December 2026

## Supabase migration applied

Project: `evdpmombgymthzqegqwr` (region `ap-southeast-2`).

Before applying, the project reported `ACTIVE_HEALTHY`. The live migration ledger did not contain the repository migration `20261208223000_neutral_file_scan_engine_default.sql`, and the live `public.file_transfers.scan_engine` default was `'virustotal'::text`.

Applied the repository migration SQL without modification:

```sql
ALTER TABLE public.file_transfers
  ALTER COLUMN scan_engine SET DEFAULT 'not_scanned';

COMMENT ON COLUMN public.file_transfers.scan_engine IS
  'Scanner or structural-check engine explicitly recorded for this file; not_scanned means no engine has recorded a verdict.';
```

Post-apply checks:
- Migration ledger records version `20261209040855`, name `20261208223000_neutral_file_scan_engine_default`.
- `information_schema.columns` reports `scan_engine` default `'not_scanned'::text`, nullable `YES`.
- Existing `file_transfers` SELECT/INSERT/DELETE policies were inspected read-only. No RLS policy was changed.
- No file rows, storage objects, secrets, Worker bindings or scanner settings were changed.

This migration changes only the default and column comment. It does **not** deploy or activate ClamAV.

## Current scanner truth

The latest repository Cloudflare audit records the deployed Worker with its private R2 binding, HMAC secret binding, Supabase URL and publishable key, but no Queue binding or ClamAV endpoint/token binding. The R2 Worker performs structural checks; a `clean` result from `gahonsh-r2-structure-v1` is not an antivirus verdict.

The Supabase `scan-file-transfer` Edge Function is active with JWT verification, but its source returns HTTP 503 and leaves a file quarantined when `CLAMAV_SCANNER_URL` or `CLAMAV_AUTH_TOKEN` is absent. Function deployment status alone is not evidence of a successful ClamAV scan.

## Upload UI verification status

Source inspection confirms that the component creates:
- a multiple-file input with an associated “Choose files” label;
- a directory input with `webkitdirectory` and an associated “Choose folder” label;
- change handlers for both inputs;
- folder-relative path packaging and per-file archive handling.

This is not a real click reproduction. No browser session, native file chooser, authenticated account, or client/freelancer pair was available in this run. The reported no-response picker issue therefore remains open; do not claim the controls are fixed based only on source inspection.

## Release gates still open

1. Browser E2E on desktop and mobile for both picker labels, file selection, folder-relative paths, cancellation and keyboard operation.
2. Authenticated two-account client ↔ freelancer upload and download.
3. Positive/negative fixtures across UI, Worker, Supabase bucket MIME and SQL constraints before widening file-type support.
4. Equal server authorization for individual and bulk downloads.
5. A genuinely deployed and verified malware scanner before any antivirus claim.

No production customer file contents were accessed. No browser or two-account test is claimed.
