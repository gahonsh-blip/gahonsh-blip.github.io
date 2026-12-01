-- Funded escrow, disputes and job reports.
--
-- Research (Dec 2026) showed the two things clients and freelancers both ask
-- for are funded escrow and a fair dispute path. This migration adds the
-- ledger fields, the two record tables and the RPCs that move money between
-- states. Nothing here charges anyone: it records what happened.

-- ---------------------------------------------------------------- escrow
DO $$ BEGIN
    CREATE TYPE escrow_state AS ENUM ('unfunded', 'funded', 'released', 'refunded', 'disputed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.contracts
    ADD COLUMN IF NOT EXISTS escrow_state escrow_state NOT NULL DEFAULT 'unfunded',
    ADD COLUMN IF NOT EXISTS escrow_amount numeric(12,2),
    ADD COLUMN IF NOT EXISTS escrow_funded_at timestamptz,
    ADD COLUMN IF NOT EXISTS escrow_released_at timestamptz,
    ADD COLUMN IF NOT EXISTS payout_due_at timestamptz;

COMMENT ON COLUMN public.contracts.escrow_amount IS 'Amount the client has funded into escrow for this contract.';
COMMENT ON COLUMN public.contracts.payout_due_at IS 'When the freelancer can expect the payout after acceptance (funded + release window).';

-- ------------------------------------------------------------- disputes
CREATE TABLE IF NOT EXISTS public.disputes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contract_id uuid NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
    opened_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    reason text NOT NULL CHECK (char_length(reason) BETWEEN 20 AND 4000),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved_client', 'resolved_freelancer', 'split', 'withdrawn')),
    resolution_note text,
    resolved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS disputes_contract_idx ON public.disputes (contract_id, created_at DESC);
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS disputes_party_read ON public.disputes;
CREATE POLICY disputes_party_read ON public.disputes FOR SELECT
    USING (EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = disputes.contract_id
          AND (c.client_id = auth.uid() OR c.freelancer_id = auth.uid())
    ));

DROP POLICY IF EXISTS disputes_party_open ON public.disputes;
CREATE POLICY disputes_party_open ON public.disputes FOR INSERT
    WITH CHECK (
        opened_by = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.contracts c
            WHERE c.id = disputes.contract_id
              AND (c.client_id = auth.uid() OR c.freelancer_id = auth.uid())
        )
    );

-- --------------------------------------------------------- job reports
CREATE TABLE IF NOT EXISTS public.job_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    reporter_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    reporter_email text,
    reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 2000),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'removed', 'dismissed')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_reports_job_idx ON public.job_reports (job_id, created_at DESC);
ALTER TABLE public.job_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS job_reports_anyone_insert ON public.job_reports;
CREATE POLICY job_reports_anyone_insert ON public.job_reports FOR INSERT
    WITH CHECK (true);

DROP POLICY IF EXISTS job_reports_admin_read ON public.job_reports;
CREATE POLICY job_reports_admin_read ON public.job_reports FOR SELECT
    USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

-- ------------------------------------------------------------- RPCs
-- Client funds the escrow for an agreed contract.
CREATE OR REPLACE FUNCTION public.fund_escrow(p_contract_id uuid, p_amount numeric)
RETURNS public.contracts LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.contracts;
BEGIN
    SELECT * INTO c FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found'; END IF;
    IF c.client_id <> auth.uid() THEN RAISE EXCEPTION 'not_the_client'; END IF;
    IF c.escrow_state = 'released' THEN RAISE EXCEPTION 'already_released'; END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'invalid_amount'; END IF;

    UPDATE public.contracts
       SET escrow_state = 'funded',
           escrow_amount = p_amount,
           escrow_funded_at = now(),
           payout_due_at = now() + interval '3 days'
     WHERE id = p_contract_id
     RETURNING * INTO c;
    RETURN c;
END $$;

-- Release escrow to the freelancer once the work is accepted.
CREATE OR REPLACE FUNCTION public.release_escrow(p_contract_id uuid)
RETURNS public.contracts LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.contracts;
BEGIN
    SELECT * INTO c FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found'; END IF;
    IF c.client_id <> auth.uid() THEN RAISE EXCEPTION 'not_the_client'; END IF;
    IF c.escrow_state <> 'funded' THEN RAISE EXCEPTION 'escrow_not_funded'; END IF;

    UPDATE public.contracts
       SET escrow_state = 'released', escrow_released_at = now()
     WHERE id = p_contract_id
     RETURNING * INTO c;
    RETURN c;
END $$;

-- Either party can open a dispute; escrow freezes while it is open.
CREATE OR REPLACE FUNCTION public.open_dispute(p_contract_id uuid, p_reason text)
RETURNS public.disputes LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.contracts; d public.disputes;
BEGIN
    SELECT * INTO c FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found'; END IF;
    IF c.client_id <> auth.uid() AND c.freelancer_id <> auth.uid() THEN
        RAISE EXCEPTION 'not_a_party';
    END IF;

    INSERT INTO public.disputes (contract_id, opened_by, reason)
    VALUES (p_contract_id, auth.uid(), p_reason)
    RETURNING * INTO d;

    UPDATE public.contracts SET escrow_state = 'disputed' WHERE id = p_contract_id;
    RETURN d;
END $$;

GRANT EXECUTE ON FUNCTION public.fund_escrow(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_escrow(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.open_dispute(uuid, text) TO authenticated;
