-- Require a successful server-side structural scan before project files can be downloaded.
-- The scanner is free and self-hosted in Supabase Edge Functions; it does not call VirusTotal.

-- A project that has not applied the server-scan migration yet has no
-- verdict columns. Add them before the policy and the backfill reference them;
-- fresh installs get the same columns from docs/marketplace-schema.sql.
ALTER TABLE public.file_transfers
    ADD COLUMN IF NOT EXISTS scan_status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS scan_engine TEXT,
    ADD COLUMN IF NOT EXISTS scan_detail TEXT,
    ADD COLUMN IF NOT EXISTS scan_report_url TEXT,
    ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ;

-- A member may create and remove their own file row, but only the service-role
-- scanner may write a verdict. Without the revoke, the default table grant
-- lets an uploader insert `scan_status = 'clean'` and skip the scan.
REVOKE ALL ON public.file_transfers FROM anon;
REVOKE UPDATE ON public.file_transfers FROM authenticated;
GRANT SELECT, INSERT, DELETE ON public.file_transfers TO authenticated;

-- Bind the metadata row to its own project folder and force every upload to
-- start pending, so a clean verdict can only come from the scanner.
DROP POLICY IF EXISTS file_transfers_insert ON public.file_transfers;
DROP POLICY IF EXISTS "Participants can upload project files" ON public.file_transfers;
CREATE POLICY "Participants can upload project files"
ON public.file_transfers FOR INSERT
TO authenticated
WITH CHECK (
    uploaded_by = (SELECT auth.uid())
    AND public.can_upload_job_files(job_id::TEXT)
    AND scan_status = 'pending'
    AND scan_engine IS NULL
    AND scan_detail IS NULL
    AND scan_report_url IS NULL
    AND scanned_at IS NULL
    AND storage_path LIKE job_id::TEXT || '/%'
);

DROP POLICY IF EXISTS "Project participants can read files" ON storage.objects;

CREATE POLICY "Project participants can read scanned files"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'job-attachments'
  AND EXISTS (
    SELECT 1
    FROM public.file_transfers ft
    WHERE ft.storage_path = storage.objects.name
      AND ft.scan_status = 'clean'
      AND split_part(ft.storage_path, '/', 1) = ft.job_id::TEXT
      AND (
        ft.uploaded_by = (SELECT auth.uid())
        OR public.can_access_job_files(ft.job_id::text)
        OR (SELECT public.is_admin())
      )
  )
);

-- Keep legacy unscanned objects quarantined. They remain in private storage
-- and metadata; a later administrative review can explicitly rescan/release.
UPDATE public.file_transfers
SET scan_engine = 'legacy-pending-review',
    scan_detail = COALESCE(scan_detail, 'Awaiting the new server-side safety scan.')
WHERE scan_status = 'pending'
  AND scan_engine = 'virustotal';

NOTIFY pgrst, 'reload schema';
