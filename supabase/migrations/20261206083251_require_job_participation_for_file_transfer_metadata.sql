DROP POLICY IF EXISTS file_transfers_insert ON public.file_transfers;

CREATE POLICY file_transfers_insert
ON public.file_transfers
FOR INSERT TO authenticated
WITH CHECK (
    uploaded_by = (select auth.uid())
    AND job_id IS NOT NULL
    AND (
        EXISTS (
            SELECT 1
            FROM public.jobs j
            WHERE j.id = file_transfers.job_id
              AND j.client_id = (select auth.uid())
        )
        OR EXISTS (
            SELECT 1
            FROM public.proposals p
            WHERE p.id = file_transfers.proposal_id
              AND p.job_id = file_transfers.job_id
              AND p.freelancer_id = (select auth.uid())
              AND p.status IN ('submitted', 'shortlisted')
        )
        OR EXISTS (
            SELECT 1
            FROM public.contracts c
            WHERE c.job_id = file_transfers.job_id
              AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
              AND c.status = 'active'
        )
        OR is_admin()
    )
);
