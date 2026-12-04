-- Fix: the hired worker cannot upload a deliverable.
--
-- Measured on the live project on 4 Dec 2026 with two real accounts:
--   * client signs up, posts a job                      -> OK
--   * worker signs up, sends a proposal                 -> OK
--   * client accepts the proposal (contract = active)   -> OK
--   * public.can_upload_job_files(<job>) as the worker  -> TRUE
--   * POST /storage/v1/object/job-attachments/<job>/x.csv
--       -> 403 "new row violates row-level security policy"
--
-- So the permission function is right and the storage policy is what blocks
-- the upload. This file recreates every policy on storage.objects for the
-- job-attachments bucket from scratch, so a stale policy left over from an
-- earlier setup cannot keep denying inserts.
--
-- Safe to run more than once.

-- 1. Clear every policy on this bucket, whatever it was called.
DO $$
DECLARE
    p RECORD;
BEGIN
    FOR p IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'storage'
          AND tablename = 'objects'
          AND (qual ILIKE '%job-attachments%' OR with_check ILIKE '%job-attachments%')
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', p.policyname);
    END LOOP;
END $$;

-- 2. The bucket must stay private, with the same limits the app expects.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'job-attachments', 'job-attachments', FALSE, 26214400,
    ARRAY[
        'image/png', 'image/jpeg', 'image/webp', 'image/gif',
        'application/pdf', 'application/zip',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'text/plain', 'text/markdown', 'text/csv', 'text/tab-separated-values',
        'application/json', 'application/xml', 'text/xml'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Upload: anyone the permission function accepts (client, hired worker,
--    bidder) may write inside that job's folder. The folder is the first path
--    segment, which is the job id, exactly as the app uploads it.
DROP POLICY IF EXISTS "Project participants can upload files" ON storage.objects;
CREATE POLICY "Project participants can upload files"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'job-attachments'
    AND (select auth.uid()) IS NOT NULL
    AND public.can_upload_job_files((storage.foldername(name))[1])
);

-- 4. Read: participants, the uploader, or an admin.
DROP POLICY IF EXISTS "Project participants can read files" ON storage.objects;
CREATE POLICY "Project participants can read files"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'job-attachments'
    AND (
        public.can_access_job_files((storage.foldername(name))[1])
        OR owner = (select auth.uid())
        OR (select public.is_admin())
    )
);

-- 5. Delete: the uploader or an admin.
DROP POLICY IF EXISTS "Uploaders can delete their files" ON storage.objects;
CREATE POLICY "Uploaders can delete their files"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id = 'job-attachments'
    AND (owner = (select auth.uid()) OR (select public.is_admin()))
);

-- 6. Prove it after running: this must return true for the hired worker's id.
--    select public.can_upload_job_files('<job-id>');
