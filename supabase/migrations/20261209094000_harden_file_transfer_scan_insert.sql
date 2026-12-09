-- Keep client-created file metadata in a non-downloadable pending state.
-- The Storage SELECT policy trusts scan_status='clean'; therefore an uploader
-- must never be able to create a row that already claims a successful verdict.
DROP POLICY IF EXISTS file_transfers_insert ON public.file_transfers;
CREATE POLICY file_transfers_insert
ON public.file_transfers
FOR INSERT
TO authenticated
WITH CHECK (
  uploaded_by = (SELECT auth.uid())
  AND job_id IS NOT NULL
  AND public.can_upload_job_files(job_id::TEXT)
  AND scan_status = 'pending'
  AND scan_engine IS NULL
  AND scan_detail IS NULL
  AND scan_report_url IS NULL
  AND scanned_at IS NULL
  AND storage_path LIKE job_id::TEXT || '/%'
);

-- Scan verdict columns are server-owned; authenticated users may not update
-- metadata after insertion. The trusted scanner/Worker uses service_role.
REVOKE UPDATE ON public.file_transfers FROM authenticated;
