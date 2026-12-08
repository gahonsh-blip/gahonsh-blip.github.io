-- Restrict private resume reads to the owner, a client with a submitted proposal,
-- or an authenticated administrator. Resume objects are stored at <user-id>/resume.pdf.
-- This does not change upload, replace, delete, bucket privacy, or existing files.

BEGIN;

-- This helper is used by authenticated-only policies and privileged RPCs.
-- Remove the inherited PUBLIC/anon execution path; authenticated callers retain it.
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can read resumes" ON storage.objects;
DROP POLICY IF EXISTS "Resume owners and hiring parties can read resumes" ON storage.objects;

CREATE POLICY "Resume owners and hiring parties can read resumes"
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'resumes'
    AND (
        owner = (SELECT auth.uid())
        OR public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.proposals p
            JOIN public.jobs j ON j.id = p.job_id
            WHERE p.freelancer_id::text = (storage.foldername(objects.name))[1]
              AND j.client_id = (SELECT auth.uid())
              AND p.status IN ('submitted', 'shortlisted', 'accepted')
        )
    )
);

COMMIT;
