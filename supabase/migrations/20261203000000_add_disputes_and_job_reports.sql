-- Disputes and job reports.
--
-- The earlier draft of this migration also added funded-escrow columns and
-- `fund_escrow`/`release_escrow` RPCs. They were removed: Gahonsh has no
-- payment provider, no page claims to hold funds, and a `funded` state that
-- records a transfer nobody made is a false record. See
-- docs/PAYMENTS-DECISION.md. A project that ran the draft keeps five unused,
-- nullable columns on `contracts`; they are harmless and can be dropped with
-- the statement at the end of this file.
--
-- What is left is the record layer the platform can honestly back: one dispute
-- per open case, the reason, the admin outcome, and a public job-report queue.

DO $$ BEGIN
    CREATE TYPE dispute_status AS ENUM ('open', 'under_review', 'resolved_client', 'resolved_freelancer', 'split', 'withdrawn');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE report_status AS ENUM ('open', 'reviewed', 'removed', 'dismissed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ------------------------------------------------------------- disputes
CREATE TABLE IF NOT EXISTS public.disputes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
    opened_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 20 AND 4000),
    status dispute_status NOT NULL DEFAULT 'open',
    resolution_note TEXT CHECK (resolution_note IS NULL OR char_length(btrim(resolution_note)) BETWEEN 10 AND 4000),
    resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS disputes_contract_idx
    ON public.disputes (contract_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS disputes_one_open_idx
    ON public.disputes (contract_id)
    WHERE status IN ('open', 'under_review');
CREATE INDEX IF NOT EXISTS disputes_opened_by_fk_idx ON public.disputes (opened_by);
CREATE INDEX IF NOT EXISTS disputes_resolved_by_fk_idx ON public.disputes (resolved_by);

ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS disputes_party_read ON public.disputes;
CREATE POLICY disputes_party_read ON public.disputes FOR SELECT
TO authenticated
USING (
    (select public.is_admin())
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = disputes.contract_id
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
);

DROP POLICY IF EXISTS disputes_party_open ON public.disputes;
CREATE POLICY disputes_party_open ON public.disputes FOR INSERT
TO authenticated
WITH CHECK (
    opened_by = (select auth.uid())
    AND status = 'open'
    AND EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = disputes.contract_id
          AND c.status IN ('active', 'disputed')
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
);

DROP POLICY IF EXISTS disputes_admin_update ON public.disputes;
CREATE POLICY disputes_admin_update ON public.disputes FOR UPDATE
TO authenticated
USING ((select public.is_admin()))
WITH CHECK ((select public.is_admin()));

REVOKE ALL ON public.disputes FROM anon, authenticated;
GRANT SELECT, INSERT ON public.disputes TO authenticated;

-- --------------------------------------------------------- job reports
CREATE TABLE IF NOT EXISTS public.job_reports (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    reporter_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reporter_email TEXT CHECK (reporter_email IS NULL OR reporter_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 10 AND 2000),
    status report_status NOT NULL DEFAULT 'open',
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS job_reports_job_idx
    ON public.job_reports (job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS job_reports_reporter_id_fk_idx ON public.job_reports (reporter_id);
CREATE INDEX IF NOT EXISTS job_reports_reviewed_by_fk_idx ON public.job_reports (reviewed_by);

ALTER TABLE public.job_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS job_reports_anyone_insert ON public.job_reports;
CREATE POLICY job_reports_anyone_insert ON public.job_reports FOR INSERT
TO anon, authenticated
WITH CHECK (reporter_id IS NULL OR reporter_id = (select auth.uid()));

DROP POLICY IF EXISTS job_reports_admin_read ON public.job_reports;
CREATE POLICY job_reports_admin_read ON public.job_reports FOR SELECT
TO authenticated
USING ((select public.is_admin()));

DROP POLICY IF EXISTS job_reports_admin_update ON public.job_reports;
CREATE POLICY job_reports_admin_update ON public.job_reports FOR UPDATE
TO authenticated
USING ((select public.is_admin()))
WITH CHECK ((select public.is_admin()));

REVOKE ALL ON public.job_reports FROM anon, authenticated;
GRANT INSERT ON public.job_reports TO anon, authenticated;
GRANT SELECT, UPDATE ON public.job_reports TO authenticated;

-- A project that ran the earlier draft of this migration has the tables but
-- not these columns. CREATE TABLE IF NOT EXISTS would leave them missing, so
-- the repair is explicit and idempotent.
ALTER TABLE public.disputes
    ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW());
ALTER TABLE public.job_reports
    ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW());

-- ------------------------------------------------------------- RPCs
CREATE OR REPLACE FUNCTION public.open_contract_dispute(p_contract_id UUID, p_reason TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_contract public.contracts%ROWTYPE;
    v_reason TEXT := btrim(COALESCE(p_reason, ''));
    v_uid UUID := auth.uid();
    v_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    SELECT * INTO v_contract
    FROM public.contracts
    WHERE id = p_contract_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;

    IF v_contract.client_id IS DISTINCT FROM v_uid
       AND v_contract.freelancer_id IS DISTINCT FROM v_uid
       AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the client or the freelancer can dispute this contract.';
    END IF;

    IF v_contract.status <> 'active' THEN
        RAISE EXCEPTION 'Only active contracts can be disputed.';
    END IF;

    IF char_length(v_reason) < 20 THEN
        RAISE EXCEPTION 'Describe the problem in at least 20 characters.';
    END IF;

    IF char_length(v_reason) > 4000 THEN
        RAISE EXCEPTION 'Keep the description under 4000 characters.';
    END IF;

    INSERT INTO public.disputes (contract_id, opened_by, reason)
    VALUES (p_contract_id, v_uid, v_reason)
    RETURNING id INTO v_id;

    UPDATE public.contracts
    SET status = 'disputed', updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_contract_id;

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_dispute(
    p_dispute_id UUID,
    p_outcome TEXT,
    p_note TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_dispute public.disputes%ROWTYPE;
    v_status dispute_status;
    v_note TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
    v_contract_status contract_status;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only an admin can resolve a dispute.';
    END IF;

    IF p_outcome IS NULL OR p_outcome NOT IN
        ('resolved_client', 'resolved_freelancer', 'split', 'withdrawn') THEN
        RAISE EXCEPTION 'Unknown dispute outcome.';
    END IF;
    v_status := p_outcome::dispute_status;

    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = p_dispute_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dispute not found.';
    END IF;

    IF v_dispute.status NOT IN ('open', 'under_review') THEN
        RAISE EXCEPTION 'This dispute is already closed.';
    END IF;

    IF v_status = 'withdrawn' THEN
        v_contract_status := 'active';
    ELSE
        IF v_note IS NULL OR char_length(v_note) < 10 THEN
            RAISE EXCEPTION 'Write a resolution note of at least 10 characters.';
        END IF;
        v_contract_status := 'cancelled';
    END IF;

    UPDATE public.disputes
    SET status = v_status,
        resolution_note = v_note,
        resolved_by = auth.uid(),
        resolved_at = TIMEZONE('utc', NOW()),
        updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_dispute_id;

    UPDATE public.contracts
    SET status = v_contract_status, updated_at = TIMEZONE('utc', NOW())
    WHERE id = v_dispute.contract_id
      AND status = 'disputed';

    RETURN p_dispute_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.open_contract_dispute(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_dispute(UUID, TEXT, TEXT) TO authenticated;

-- The earlier no-reason RPC must also leave a resolvable case behind. A page
-- cached before this migration can still call it, and a contract marked
-- disputed with no case row could never be resolved.
CREATE OR REPLACE FUNCTION public.raise_contract_dispute(p_contract_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    PERFORM public.open_contract_dispute(p_contract_id, 'Dispute opened from the contract card.');
    RETURN p_contract_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.raise_contract_dispute(UUID) TO authenticated;

-- ------------------------------------------------- notifications
CREATE OR REPLACE FUNCTION public.notify_on_dispute()
RETURNS TRIGGER AS $$
DECLARE
    v_client UUID;
    v_freelancer UUID;
    v_title TEXT;
    v_other UUID;
BEGIN
    SELECT c.client_id, c.freelancer_id, j.title
      INTO v_client, v_freelancer, v_title
      FROM public.contracts c
      JOIN public.jobs j ON j.id = c.job_id
     WHERE c.id = NEW.contract_id;

    IF TG_OP = 'INSERT' THEN
        v_other := CASE WHEN NEW.opened_by = v_client THEN v_freelancer ELSE v_client END;
        PERFORM public.notify_user(
            v_other,
            'dispute',
            'A dispute was raised on "' || COALESCE(v_title, 'your contract') || '"',
            'The case is on the contract card. Gahonsh acknowledges it within 2 business days.',
            'marketplace-dashboard.html#contracts'
        );
        RETURN NEW;
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        PERFORM public.notify_user(
            v_client,
            'dispute',
            'Dispute ' || REPLACE(NEW.status::TEXT, '_', ' '),
            COALESCE(NEW.resolution_note, 'The case was updated.'),
            'marketplace-dashboard.html#contracts'
        );
        PERFORM public.notify_user(
            v_freelancer,
            'dispute',
            'Dispute ' || REPLACE(NEW.status::TEXT, '_', ' '),
            COALESCE(NEW.resolution_note, 'The case was updated.'),
            'marketplace-dashboard.html#contracts'
        );
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_dispute_notify ON public.disputes;
CREATE TRIGGER trg_dispute_notify
AFTER INSERT OR UPDATE OF status ON public.disputes
FOR EACH ROW EXECUTE FUNCTION public.notify_on_dispute();

-- A project that ran the earlier draft of this migration has five unused
-- columns on `contracts`. Dropping them is a data decision, so it is not run
-- here. Uncomment when the owner has confirmed nothing reads them:
-- ALTER TABLE public.contracts
--     DROP COLUMN IF EXISTS escrow_state,
--     DROP COLUMN IF EXISTS escrow_amount,
--     DROP COLUMN IF EXISTS escrow_funded_at,
--     DROP COLUMN IF EXISTS escrow_released_at,
--     DROP COLUMN IF EXISTS payout_due_at;
