-- Require a successful server-side structural scan before project files can be downloaded.
-- The scanner is free and self-hosted in Supabase Edge Functions; it does not call VirusTotal.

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
