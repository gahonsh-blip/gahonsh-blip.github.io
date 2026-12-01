-- Gahonsh marketplace: pending migrations, paste-ready
-- Generated 2026-12-01T19:39:02.816Z by scripts/build-apply-sql.mjs
-- Apply in the Supabase SQL editor, top to bottom, once.


-- ==========================================================================
-- 20261202000000_add_verification_and_timesheets.sql
-- ==========================================================================
-- ============================================================================
-- Verification requests, hourly timesheets and a success score.
--
-- Apply once to an existing Supabase project; fresh installs get the same
-- objects from docs/marketplace-schema.sql section 14. Everything here is
-- idempotent.
--
--  1. `verification_requests` — a member asks, an admin decides on evidence
--     seen out of band. No ID number or scan is stored. Approving flips
--     profiles.is_verified and notifies the member.
--  2. `contract_timesheets` — one row per worked day of an hourly contract,
--     logged by the freelancer and approved or rejected by the client. It is a
--     record of work, not a bill: no money moves through it.
--  3. `worker_ratings` gains completion counts, a completion rate and a single
--     0-100 success score beside the average rating.
-- ============================================================================
-- Two things a buyer looks for before paying a stranger: proof that the person
-- is who they say, and a record of the hours worked. Both are built here as
-- records with a trail, and neither moves money.

DO $$ BEGIN
    CREATE TYPE verification_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE timesheet_status AS ENUM ('submitted', 'approved', 'rejected');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 1. Verification requests ---------------------------------------------------
-- A person asks; an admin decides on evidence seen out of band — a video call,
-- business documents, a portfolio walk-through or a client reference. Only the
-- *kind* of evidence and a short reference are stored. No document number, scan
-- or ID image is ever written here, so this table cannot become a copy of
-- anyone's identity papers.
CREATE TABLE IF NOT EXISTS public.verification_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    method TEXT NOT NULL CHECK (method IN ('video_call', 'business_documents', 'portfolio_review', 'client_reference')),
    reference TEXT CHECK (reference IS NULL OR char_length(reference) <= 200),
    note TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
    status verification_status NOT NULL DEFAULT 'pending',
    decided_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    decision_note TEXT CHECK (decision_note IS NULL OR char_length(decision_note) <= 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    decided_at TIMESTAMPTZ
);

-- One open request at a time; a decided request is history and the member may
-- ask again with better evidence.
CREATE UNIQUE INDEX IF NOT EXISTS verification_requests_open_idx
    ON public.verification_requests (user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS verification_requests_status_idx
    ON public.verification_requests (status, created_at);

ALTER TABLE public.verification_requests ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.validate_verification_mutation()
RETURNS TRIGGER AS $$
DECLARE
    v_actor UUID := auth.uid();
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF v_actor IS NOT NULL AND NEW.user_id <> v_actor AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'You can only request verification for your own profile.';
        END IF;
        -- A member cannot approve themselves: the request always starts open.
        NEW.status := 'pending';
        NEW.decided_by := NULL;
        NEW.decided_at := NULL;
        NEW.created_at := TIMEZONE('utc', NOW());
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        -- The member may withdraw their own open request; a decided one is a
        -- record, so only an admin may remove it.
        IF NOT public.is_admin() AND v_actor IS NOT NULL
           AND (OLD.user_id <> v_actor OR OLD.status <> 'pending') THEN
            RAISE EXCEPTION 'Only an open request of your own can be withdrawn.';
        END IF;
        RETURN OLD;
    END IF;

    IF NOT public.is_admin()
       AND current_setting('role', true) IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION 'Only an admin can decide a verification request.';
    END IF;

    NEW.user_id := OLD.user_id;
    NEW.method := OLD.method;
    NEW.created_at := OLD.created_at;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_validate_verification_mutation ON public.verification_requests;
CREATE TRIGGER trg_validate_verification_mutation
    BEFORE INSERT OR UPDATE OR DELETE ON public.verification_requests
    FOR EACH ROW EXECUTE PROCEDURE public.validate_verification_mutation();

DROP POLICY IF EXISTS "Verification is readable by its owner and admins" ON public.verification_requests;
CREATE POLICY "Verification is readable by its owner and admins"
ON public.verification_requests FOR SELECT
TO authenticated
USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Members request verification for themselves" ON public.verification_requests;
CREATE POLICY "Members request verification for themselves"
ON public.verification_requests FOR INSERT
TO authenticated
WITH CHECK (user_id = auth.uid());

-- No UPDATE policy: decisions go through decide_verification(), so an admin
-- decision and the profile flip happen in one transaction.
DROP POLICY IF EXISTS "Members withdraw their own open request" ON public.verification_requests;
CREATE POLICY "Members withdraw their own open request"
ON public.verification_requests FOR DELETE
TO authenticated
USING ((user_id = auth.uid() AND status = 'pending') OR public.is_admin());

REVOKE ALL ON public.verification_requests FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.verification_requests TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_verification(
    p_id UUID,
    p_approve BOOLEAN,
    p_note TEXT DEFAULT NULL
)
RETURNS public.verification_requests AS $$
DECLARE
    v_request public.verification_requests;
    v_note TEXT := NULLIF(LEFT(TRIM(COALESCE(p_note, '')), 1000), '');
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only an admin can decide a verification request.';
    END IF;

    SELECT * INTO v_request
    FROM public.verification_requests
    WHERE id = p_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Verification request not found.';
    END IF;
    IF v_request.status <> 'pending' THEN
        RAISE EXCEPTION 'This request has already been decided.';
    END IF;
    IF NOT p_approve AND v_note IS NULL THEN
        RAISE EXCEPTION 'Say why the request was declined so the member can fix it.';
    END IF;

    UPDATE public.verification_requests
    SET status = (CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END)::verification_status,
        decided_by = auth.uid(),
        decided_at = TIMEZONE('utc', NOW()),
        decision_note = v_note
    WHERE id = p_id
    RETURNING * INTO v_request;

    IF p_approve THEN
        UPDATE public.profiles
        SET is_verified = TRUE, updated_at = TIMEZONE('utc', NOW())
        WHERE id = v_request.user_id;
    END IF;

    PERFORM public.notify_user(
        v_request.user_id,
        'verification',
        CASE WHEN p_approve THEN 'Your profile is verified' ELSE 'Verification could not be confirmed' END,
        CASE WHEN p_approve
             THEN 'The verified badge now shows on your profile and in the talent directory.'
             ELSE COALESCE(v_note, 'Submit a new request with different evidence when you are ready.')
        END,
        '/marketplace-dashboard.html'
    );

    RETURN v_request;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.decide_verification(UUID, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decide_verification(UUID, BOOLEAN, TEXT) TO authenticated;

-- 2. Hourly timesheets -------------------------------------------------------
-- A freelancer logs the hours for one day of an hourly contract; the client
-- approves or rejects each day. Approved hours are a record of work done, not a
-- bill and not a payout — no money moves through this table.
CREATE TABLE IF NOT EXISTS public.contract_timesheets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    work_date DATE NOT NULL,
    hours NUMERIC(4, 2) NOT NULL CHECK (hours > 0 AND hours <= 24),
    note TEXT CHECK (note IS NULL OR char_length(note) <= 280),
    status timesheet_status NOT NULL DEFAULT 'submitted',
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

-- One row per working day keeps the record easy to read and impossible to
-- double-log. A wrong entry is withdrawn while it is still submitted.
CREATE UNIQUE INDEX IF NOT EXISTS contract_timesheets_day_idx
    ON public.contract_timesheets (contract_id, work_date);
CREATE INDEX IF NOT EXISTS contract_timesheets_contract_idx
    ON public.contract_timesheets (contract_id, work_date DESC);

ALTER TABLE public.contract_timesheets ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.validate_timesheet_mutation()
RETURNS TRIGGER AS $$
DECLARE
    v_client UUID;
    v_freelancer UUID;
    v_status contract_status;
    v_job_type job_type;
    v_actor UUID := auth.uid();
BEGIN
    SELECT c.client_id, c.freelancer_id, c.status, j.job_type
    INTO v_client, v_freelancer, v_status, v_job_type
    FROM public.contracts c
    JOIN public.jobs j ON j.id = c.job_id
    WHERE c.id = COALESCE(NEW.contract_id, OLD.contract_id);

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF v_job_type <> 'hourly' THEN
            RAISE EXCEPTION 'Timesheets are only for hourly contracts.';
        END IF;
        IF v_status <> 'active' AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Hours can only be logged while the contract is active.';
        END IF;
        IF v_actor IS NOT NULL AND v_actor <> v_freelancer AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Only the freelancer can log hours.';
        END IF;
        IF NEW.work_date > CURRENT_DATE THEN
            RAISE EXCEPTION 'Hours cannot be logged for a future date.';
        END IF;
        NEW.freelancer_id := v_freelancer;
        NEW.status := 'submitted';
        NEW.reviewed_by := NULL;
        NEW.reviewed_at := NULL;
        NEW.created_at := TIMEZONE('utc', NOW());
        NEW.updated_at := NEW.created_at;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'approved' AND v_actor IS NOT NULL AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Approved hours cannot be deleted.';
        END IF;
        IF v_actor IS NOT NULL AND v_actor <> v_freelancer AND v_actor <> v_client AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Only the contract parties can remove an entry.';
        END IF;
        RETURN OLD;
    END IF;

    -- Everything that describes the work is fixed once submitted; only the
    -- decision may change.
    NEW.contract_id := OLD.contract_id;
    NEW.freelancer_id := OLD.freelancer_id;
    NEW.work_date := OLD.work_date;
    NEW.hours := OLD.hours;
    NEW.note := OLD.note;
    NEW.created_at := OLD.created_at;
    NEW.updated_at := TIMEZONE('utc', NOW());

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF v_actor IS NOT NULL AND v_actor <> v_client AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Only the client can review hours.';
        END IF;
        IF OLD.status <> 'submitted' THEN
            RAISE EXCEPTION 'This entry has already been reviewed.';
        END IF;
        NEW.reviewed_by := COALESCE(v_actor, OLD.freelancer_id);
        NEW.reviewed_at := TIMEZONE('utc', NOW());
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_validate_timesheet_mutation ON public.contract_timesheets;
CREATE TRIGGER trg_validate_timesheet_mutation
    BEFORE INSERT OR UPDATE OR DELETE ON public.contract_timesheets
    FOR EACH ROW EXECUTE PROCEDURE public.validate_timesheet_mutation();

DROP POLICY IF EXISTS "Contract parties read their timesheets" ON public.contract_timesheets;
CREATE POLICY "Contract parties read their timesheets"
ON public.contract_timesheets FOR SELECT
TO authenticated
USING (
    public.is_admin()
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_timesheets.contract_id
          AND (c.client_id = auth.uid() OR c.freelancer_id = auth.uid())
    )
);

DROP POLICY IF EXISTS "Freelancers log their own hours" ON public.contract_timesheets;
CREATE POLICY "Freelancers log their own hours"
ON public.contract_timesheets FOR INSERT
TO authenticated
WITH CHECK (freelancer_id = auth.uid());

DROP POLICY IF EXISTS "Clients review the hours on their contracts" ON public.contract_timesheets;
CREATE POLICY "Clients review the hours on their contracts"
ON public.contract_timesheets FOR UPDATE
TO authenticated
USING (
    public.is_admin()
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_timesheets.contract_id AND c.client_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "A submitted day can be withdrawn" ON public.contract_timesheets;
CREATE POLICY "A submitted day can be withdrawn"
ON public.contract_timesheets FOR DELETE
TO authenticated
USING (
    public.is_admin()
    OR (freelancer_id = auth.uid() AND status = 'submitted')
);

REVOKE ALL ON public.contract_timesheets FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contract_timesheets TO authenticated;

-- 3. Ratings view: completion data and a success score ----------------------
CREATE OR REPLACE VIEW public.worker_ratings AS
WITH contract_stats AS (
    SELECT
        c.freelancer_id AS reviewee_id,
        COUNT(*) FILTER (WHERE c.status = 'completed')::int AS completed_contracts,
        COUNT(*) FILTER (WHERE c.status = 'cancelled')::int AS cancelled_contracts
    FROM public.contracts c
    GROUP BY c.freelancer_id
),
review_stats AS (
    SELECT
        reviewee_id,
        ROUND(AVG(rating)::numeric, 2) AS avg_rating,
        COUNT(*)::int AS review_count
    FROM public.reviews
    GROUP BY reviewee_id
)
SELECT
    COALESCE(r.reviewee_id, c.reviewee_id) AS reviewee_id,
    r.avg_rating,
    COALESCE(r.review_count, 0) AS review_count,
    COALESCE(c.completed_contracts, 0) AS completed_contracts,
    COALESCE(c.cancelled_contracts, 0) AS cancelled_contracts,
    CASE
        WHEN COALESCE(c.completed_contracts, 0) + COALESCE(c.cancelled_contracts, 0) = 0 THEN NULL
        ELSE ROUND(100.0 * c.completed_contracts
                   / (c.completed_contracts + c.cancelled_contracts))::int
    END AS completion_rate,
    CASE
        WHEN COALESCE(c.completed_contracts, 0) + COALESCE(c.cancelled_contracts, 0) = 0
             AND COALESCE(r.review_count, 0) = 0 THEN NULL
        WHEN COALESCE(r.review_count, 0) = 0
            THEN ROUND(100.0 * c.completed_contracts
                       / NULLIF(c.completed_contracts + c.cancelled_contracts, 0))::int
        WHEN COALESCE(c.completed_contracts, 0) + COALESCE(c.cancelled_contracts, 0) = 0
            THEN ROUND(r.avg_rating * 20)::int
        ELSE ROUND(
            0.6 * (100.0 * c.completed_contracts / (c.completed_contracts + c.cancelled_contracts))
            + 0.4 * (r.avg_rating * 20)
        )::int
    END AS success_score
FROM review_stats r
FULL OUTER JOIN contract_stats c ON c.reviewee_id = r.reviewee_id;

GRANT SELECT ON public.worker_ratings TO anon, authenticated;


-- ==========================================================================
-- 20261203000000_add_escrow_disputes_reports.sql
-- ==========================================================================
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


-- ==========================================================================
-- 20261203010000_p0_security_hardening.sql
-- ==========================================================================
-- P0 security hardening, from the 2 Dec 2026 audit.
--
-- Three findings are fixed here:
--   1. complete_contract() could be reached anonymously. Its owner check was
--      `client_id <> auth.uid()`, which is NULL (not true) for an anonymous
--      caller, so the guard never fired. Fixed with an explicit auth check and
--      IS DISTINCT FROM.
--   2. Views public_profiles and worker_ratings ran with the definer's rights,
--      so RLS on the underlying tables was bypassed. Fixed with security_invoker.
--   3. SECURITY DEFINER functions were executable by the anon role. Revoked.

BEGIN;

-- ---------------------------------------------------------------- 1. complete_contract
CREATE OR REPLACE FUNCTION public.complete_contract(p_contract_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_contract public.contracts%ROWTYPE;
    v_job_status job_status;
    v_uid uuid := auth.uid();
BEGIN
    -- An anonymous caller has no auth.uid(). Comparing that with <> yields NULL,
    -- which is falsy, so the old check silently passed. Refuse outright.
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

    IF v_contract.client_id IS DISTINCT FROM v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the client can complete this contract.';
    END IF;

    IF v_contract.status <> 'active' THEN
        RAISE EXCEPTION 'Only active contracts can be completed.';
    END IF;

    SELECT status INTO v_job_status
    FROM public.jobs
    WHERE id = v_contract.job_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Job not found.';
    END IF;

    IF v_job_status <> 'in_progress' THEN
        RAISE EXCEPTION 'Job is not in progress.';
    END IF;

    UPDATE public.contracts
    SET status = 'completed', updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_contract_id;

    UPDATE public.jobs
    SET status = 'completed', updated_at = TIMEZONE('utc', NOW())
    WHERE id = v_contract.job_id;

    RETURN p_contract_id;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_contract(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_contract(UUID) TO authenticated;

-- ------------------------------------------- 2. views must respect the caller's RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'public_profiles') THEN
        EXECUTE 'ALTER VIEW public.public_profiles SET (security_invoker = true)';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'worker_ratings') THEN
        EXECUTE 'ALTER VIEW public.worker_ratings SET (security_invoker = true)';
    END IF;
END $$;

-- public_profiles must never carry contact details, whatever the underlying
-- table holds. Rebuild it from the safe columns only if it exposes them.
DO $$
DECLARE v_cols text;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'public_profiles') THEN
        SELECT string_agg(column_name, ',') INTO v_cols
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'public_profiles'
          AND column_name IN ('email', 'phone', 'phone_number');
        IF v_cols IS NOT NULL THEN
            RAISE NOTICE 'public_profiles exposes private columns (%): rebuild it without them.', v_cols;
        END IF;
    END IF;
END $$;

-- --------------------------------- 3. no SECURITY DEFINER function runs for anon
DO $$
DECLARE r record;
BEGIN
    FOR r IN
        SELECT p.oid::regprocedure AS sig, p.proname
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef
          -- keep the trigger helpers callable by the engine, not by anon anyway
          AND p.prorettype <> 'trigger'::regtype
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
    END LOOP;
END $$;

-- Functions that only ever return the caller's own rows can also serve the
-- service role and admins; nothing is granted back to anon.

COMMIT;

-- ---------------------------------------------------------------------------
-- Not fixable by SQL (dashboard settings):
--   * Auth -> Providers -> Email -> "Prevent use of leaked passwords": enable.
--   * Performance Advisor: policies re-evaluate auth.uid() per row. Wrap it as
--     (select auth.uid()) when those policies are next edited; it is a speed
--     issue, not a security hole.
-- ---------------------------------------------------------------------------

