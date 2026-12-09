# File-transfer metadata authorization repair — 9 December 2026

## Severity: High

The live `file_transfers_insert` RLS policy was weaker than the repository's intended policy. It checked uploader identity and project participation, but did not require a new metadata row to be pending and free of scanner verdict fields. The Storage SELECT policy allows reads when a matching metadata row has `scan_status = 'clean'`. Consequently, an authenticated participant could attempt to create metadata that falsely claims a clean scan before any scanner/Worker verdict.

The live table also granted `UPDATE` to `authenticated`. Although no authenticated UPDATE policy was present, that grant contradicted the intended server-owned verdict boundary and the repository schema's explicit revoke.

## Production repair

Applied migration `20261209094000_harden_file_transfer_scan_insert` to project `evdpmombgymthzqegqwr`.

The new INSERT check requires:
- `uploaded_by = auth.uid()`;
- `public.can_upload_job_files(job_id::text)`;
- non-null job ID and a storage path scoped below that job ID;
- `scan_status = 'pending'`;
- null `scan_engine`, `scan_detail`, `scan_report_url` and `scanned_at`.

The migration also revokes `UPDATE` from `authenticated` on `public.file_transfers`. Trusted service-role scanner/Worker paths remain the verdict writers.

## Live verification

After application:
- migration ledger contains `20261209040958 / 20261209094000_harden_file_transfer_scan_insert`;
- `pg_policies` shows the INSERT policy includes all pending/null verdict conditions and job-scoped storage path;
- `information_schema.role_table_grants` shows authenticated retains DELETE, INSERT and SELECT but no UPDATE.

The previous migration `20261208223000_neutral_file_scan_engine_default` was also verified: new omitted `scan_engine` values default to `not_scanned`, not the misleading `virustotal` label.

## Tests

Updated `scripts/check-supabase-upload-scan-engine.mjs` to assert the schema's pending/null verdict constraints and the production repair migration's required clauses. The full Marketplace CI for this PR is the release gate; no local test result is claimed.

## Limits

No test customer file rows were created and no customer file contents were read. No Storage object, bucket MIME setting, Worker binding or ClamAV configuration was changed. The R2 Worker remains a structural scanner, not antivirus. Real authenticated browser tests and two-account client/freelancer delivery remain outstanding.
