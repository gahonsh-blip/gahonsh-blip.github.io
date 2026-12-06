-- Marketplace advisor remediation: policy init plans, duplicate indexes,
-- unindexed foreign keys, and the overlapping service-package SELECT policy.

DO $$
DECLARE
    pol record;
    v_using text;
    v_check text;
BEGIN
    FOR pol IN
        SELECT schemaname, tablename, policyname, qual, with_check
        FROM pg_policies
        WHERE schemaname = 'public'
          AND (COALESCE(qual, '') LIKE '%auth.uid()%'
               OR COALESCE(with_check, '') LIKE '%auth.uid()%')
    LOOP
        v_using := CASE WHEN pol.qual IS NULL THEN NULL
                        ELSE replace(pol.qual, 'auth.uid()', '(select auth.uid())') END;
        v_check := CASE WHEN pol.with_check IS NULL THEN NULL
                        ELSE replace(pol.with_check, 'auth.uid()', '(select auth.uid())') END;
        EXECUTE format(
            'ALTER POLICY %I ON %I.%I%s%s',
            pol.policyname,
            pol.schemaname,
            pol.tablename,
            CASE WHEN v_using IS NULL THEN '' ELSE format(' USING (%s)', v_using) END,
            CASE WHEN v_check IS NULL THEN '' ELSE format(' WITH CHECK (%s)', v_check) END
        );
    END LOOP;
END
$$;

DROP INDEX IF EXISTS public.idx_contracts_job_id;
DROP INDEX IF EXISTS public.idx_jobs_client_id;
DROP INDEX IF EXISTS public.idx_jobs_status_created;
DROP INDEX IF EXISTS public.proposals_worker_idx;
DROP INDEX IF EXISTS public.proposals_job_idx;

CREATE INDEX IF NOT EXISTS contract_milestones_created_by_fk_idx ON public.contract_milestones (created_by);
CREATE INDEX IF NOT EXISTS contract_timesheets_freelancer_id_fk_idx ON public.contract_timesheets (freelancer_id);
CREATE INDEX IF NOT EXISTS contract_timesheets_reviewed_by_fk_idx ON public.contract_timesheets (reviewed_by);
CREATE INDEX IF NOT EXISTS file_transfers_uploaded_by_fk_idx ON public.file_transfers (uploaded_by);
CREATE INDEX IF NOT EXISTS invitations_client_id_fk_idx ON public.invitations (client_id);
CREATE INDEX IF NOT EXISTS job_attachments_uploaded_by_fk_idx ON public.job_attachments (uploaded_by);
CREATE INDEX IF NOT EXISTS messages_sender_id_fk_idx ON public.messages (sender_id);
CREATE INDEX IF NOT EXISTS reviews_job_id_fk_idx ON public.reviews (job_id);
CREATE INDEX IF NOT EXISTS reviews_reviewer_id_fk_idx ON public.reviews (reviewer_id);
CREATE INDEX IF NOT EXISTS saved_jobs_job_id_fk_idx ON public.saved_jobs (job_id);
CREATE INDEX IF NOT EXISTS saved_talent_freelancer_id_fk_idx ON public.saved_talent (freelancer_id);
CREATE INDEX IF NOT EXISTS verification_requests_decided_by_fk_idx ON public.verification_requests (decided_by);

DROP POLICY IF EXISTS "Active packages are public" ON public.service_packages;
DROP POLICY IF EXISTS "Freelancers manage their own packages" ON public.service_packages;

CREATE POLICY "Active packages and owners can read"
ON public.service_packages FOR SELECT TO anon, authenticated
USING (is_active = true OR freelancer_id = (select auth.uid()) OR is_admin());

CREATE POLICY "Freelancers insert own packages"
ON public.service_packages FOR INSERT TO authenticated
WITH CHECK (
    freelancer_id = (select auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (select auth.uid())
          AND p.role IN ('freelancer', 'admin')
    )
);

CREATE POLICY "Freelancers update own packages"
ON public.service_packages FOR UPDATE TO authenticated
USING (freelancer_id = (select auth.uid()) OR is_admin())
WITH CHECK (
    freelancer_id = (select auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (select auth.uid())
          AND p.role IN ('freelancer', 'admin')
    )
);

CREATE POLICY "Freelancers delete own packages"
ON public.service_packages FOR DELETE TO authenticated
USING (freelancer_id = (select auth.uid()) OR is_admin());

NOTIFY pgrst, 'reload schema';
