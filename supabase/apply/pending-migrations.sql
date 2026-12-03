-- Gahonsh marketplace: pending migrations, paste-ready
-- Generated 2026-12-03T05:24:28.303Z by scripts/build-apply-sql.mjs
--
-- Apply in the Supabase SQL editor, top to bottom, once. The editor runs the
-- whole script as one transaction, so a failing statement rolls everything back.
-- Take a database backup first (Dashboard -> Database -> Backups).
--
-- Pending after 20261201000000_add_email_outbox.sql:
--   20261202000000_add_verification_and_timesheets.sql
--   20261203000000_add_disputes_and_job_reports.sql
--   20261203010000_p0_security_hardening.sql
--   20261204000000_harden_views_and_definer_guards.sql
--   20261205000000_dedupe_indexes_and_policies.sql
--   20261206000000_add_job_alerts.sql
--   20261207000000_add_support_and_payment_ledger.sql
--   20261208000000_lock_worker_ratings.sql
--   20261209000000_disputes_rpc_only.sql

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

-- A view that runs as its owner bypasses RLS on `profiles`. Supabase flags that
-- as a Critical "Security Definer View"; the fix lives here so a deployment
-- does not depend on a later hardening migration.
ALTER VIEW public.public_profiles SET (security_invoker = on);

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
-- Public star-rating aggregate consumed by marketplace-trust.js.
--
-- This cannot be a view. A view runs as its owner by default, which bypasses
-- RLS (Supabase's "Security Definer View" finding); a `security_invoker` view
-- would return nothing to a visitor, because contracts and reviews are
-- readable only by the two parties. The aggregate is therefore a table kept in
-- step by triggers on the two source tables. It holds counts and averages
-- only: no contract, no review text, no identity beyond the worker id.
CREATE TABLE IF NOT EXISTS public.worker_ratings (
    reviewee_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    avg_rating NUMERIC(3, 2) CHECK (avg_rating IS NULL OR avg_rating BETWEEN 0 AND 5),
    review_count INT NOT NULL DEFAULT 0 CHECK (review_count >= 0),
    completed_contracts INT NOT NULL DEFAULT 0 CHECK (completed_contracts >= 0),
    cancelled_contracts INT NOT NULL DEFAULT 0 CHECK (cancelled_contracts >= 0),
    completion_rate INT CHECK (completion_rate IS NULL OR completion_rate BETWEEN 0 AND 100),
    success_score INT CHECK (success_score IS NULL OR success_score BETWEEN 0 AND 100),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

GRANT SELECT ON public.worker_ratings TO anon, authenticated;

-- Recompute one worker's row from the source tables. `success_score` is 60%
-- completion rate plus 40% rating, and NULL until there is something real to
-- average, so a new profile is never scored zero.
CREATE OR REPLACE FUNCTION public.refresh_worker_rating(p_worker UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_completed INT;
    v_cancelled INT;
    v_reviews INT;
    v_avg NUMERIC(3, 2);
    v_completion INT;
    v_score INT;
BEGIN
    IF p_worker IS NULL THEN
        RETURN;
    END IF;

    SELECT COUNT(*) FILTER (WHERE status = 'completed')::int,
           COUNT(*) FILTER (WHERE status = 'cancelled')::int
      INTO v_completed, v_cancelled
      FROM public.contracts
     WHERE freelancer_id = p_worker;

    SELECT COUNT(*)::int, ROUND(AVG(rating)::numeric, 2)
      INTO v_reviews, v_avg
      FROM public.reviews
     WHERE reviewee_id = p_worker;

    IF v_completed + v_cancelled + v_reviews = 0 THEN
        DELETE FROM public.worker_ratings WHERE reviewee_id = p_worker;
        RETURN;
    END IF;

    IF v_completed + v_cancelled = 0 THEN
        v_completion := NULL;
    ELSE
        v_completion := ROUND(100.0 * v_completed / (v_completed + v_cancelled))::int;
    END IF;

    IF v_reviews = 0 THEN
        v_score := v_completion;
    ELSIF v_completed + v_cancelled = 0 THEN
        v_score := ROUND(v_avg * 20)::int;
    ELSE
        v_score := ROUND(
            0.6 * (100.0 * v_completed / (v_completed + v_cancelled))
            + 0.4 * (v_avg * 20)
        )::int;
    END IF;

    INSERT INTO public.worker_ratings (
        reviewee_id, avg_rating, review_count, completed_contracts,
        cancelled_contracts, completion_rate, success_score, updated_at
    ) VALUES (
        p_worker, v_avg, v_reviews, v_completed, v_cancelled,
        v_completion, v_score, TIMEZONE('utc', NOW())
    )
    ON CONFLICT (reviewee_id) DO UPDATE SET
        avg_rating = EXCLUDED.avg_rating,
        review_count = EXCLUDED.review_count,
        completed_contracts = EXCLUDED.completed_contracts,
        cancelled_contracts = EXCLUDED.cancelled_contracts,
        completion_rate = EXCLUDED.completion_rate,
        success_score = EXCLUDED.success_score,
        updated_at = EXCLUDED.updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_worker_rating()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_TABLE_NAME = 'contracts' THEN
        IF TG_OP = 'DELETE' THEN
            PERFORM public.refresh_worker_rating(OLD.freelancer_id);
        ELSE
            PERFORM public.refresh_worker_rating(NEW.freelancer_id);
            IF TG_OP = 'UPDATE' AND OLD.freelancer_id IS DISTINCT FROM NEW.freelancer_id THEN
                PERFORM public.refresh_worker_rating(OLD.freelancer_id);
            END IF;
        END IF;
    ELSE
        IF TG_OP = 'DELETE' THEN
            PERFORM public.refresh_worker_rating(OLD.reviewee_id);
        ELSE
            PERFORM public.refresh_worker_rating(NEW.reviewee_id);
            IF TG_OP = 'UPDATE' AND OLD.reviewee_id IS DISTINCT FROM NEW.reviewee_id THEN
                PERFORM public.refresh_worker_rating(OLD.reviewee_id);
            END IF;
        END IF;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_contracts_worker_rating ON public.contracts;
CREATE TRIGGER trg_contracts_worker_rating
    AFTER INSERT OR DELETE OR UPDATE OF status, freelancer_id ON public.contracts
    FOR EACH ROW EXECUTE FUNCTION public.sync_worker_rating();

DROP TRIGGER IF EXISTS trg_reviews_worker_rating ON public.reviews;
CREATE TRIGGER trg_reviews_worker_rating
    AFTER INSERT OR DELETE OR UPDATE OF rating, reviewee_id ON public.reviews
    FOR EACH ROW EXECUTE FUNCTION public.sync_worker_rating();

-- Backfill for a project that had the old view. Runs once on a fresh install.
DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN
        SELECT DISTINCT freelancer_id AS id FROM public.contracts
        UNION
        SELECT DISTINCT reviewee_id AS id FROM public.reviews
    LOOP
        PERFORM public.refresh_worker_rating(r.id);
    END LOOP;
END $$;


-- ==========================================================================
-- 20261203000000_add_disputes_and_job_reports.sql
-- ==========================================================================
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

-- --------------------------------- 3. definer functions: revoke, then grant by name
-- PostgreSQL grants EXECUTE on every function to PUBLIC, and Supabase's default
-- privileges add anon and authenticated. Granting `authenticated` to every
-- definer function is not safe: `provision_admin_user()` promotes any id to
-- admin and is service-role only, so a blanket grant lets a signed-in member
-- make themselves an owner. Revoke everything, then grant only the calls a page
-- actually makes.
DO $$
DECLARE r record;
BEGIN
    FOR r IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef
          AND p.prorettype <> 'trigger'::regtype
          AND p.proname NOT IN (
              'is_admin', 'can_access_job_files', 'can_upload_job_files',
              'get_worker_record', 'get_client_record'
          )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.sig);
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.sig);
    END LOOP;
END $$;

-- Public read surface: these gate their own rows and anon needs them for the
-- directory, the rating aggregate and the storage policies.
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_job_files(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_upload_job_files(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_worker_record(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_client_record(UUID) TO anon, authenticated;

-- Signed-in member actions.
GRANT EXECUTE ON FUNCTION public.get_my_record() TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_proposal_and_create_contract(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_proposal_status(UUID, proposal_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_contract(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_contract(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.raise_contract_dispute(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.open_contract_dispute(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_dispute(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_profiles() TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_verification(UUID, BOOLEAN, TEXT) TO authenticated;

-- Server-side only.
GRANT EXECUTE ON FUNCTION public.provision_admin_user(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_email_batch(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_email(UUID, BOOLEAN, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_user(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

COMMIT;

-- ---------------------------------------------------------------------------
-- Not fixable by SQL (dashboard settings):
--   * Auth -> Providers -> Email -> "Prevent use of leaked passwords": enable.
--   * Performance Advisor: policies re-evaluate auth.uid() per row. Wrap it as
--     (select auth.uid()) when those policies are next edited; it is a speed
--     issue, not a security hole.
-- ---------------------------------------------------------------------------


-- ==========================================================================
-- 20261204000000_harden_views_and_definer_guards.sql
-- ==========================================================================
-- Security hardening that must not wait for a full schema re-run.
--
-- Supabase's Advisor reports two Critical "Security Definer View" findings on
-- a project that ran the earlier build: `public_profiles` and `worker_ratings`.
-- It also reports definer functions that an anonymous caller can execute, and
-- four RPCs still compare `column <> auth.uid()`, which is NULL (not true) for
-- an anonymous caller and therefore passes the party check.
--
-- This migration is idempotent and safe to re-run. It does not touch rows.

BEGIN;

-- 1. `public_profiles` must run as the caller so RLS on `profiles` applies.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'public_profiles') THEN
        EXECUTE 'ALTER VIEW public.public_profiles SET (security_invoker = on)';
    END IF;
END $$;

-- 2. `worker_ratings` becomes a trigger-maintained table. A definer view
--    bypasses RLS; an invoker view returns nothing to a visitor because
--    contracts and reviews are party-only. The aggregate carries counts and
--    averages only.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'worker_ratings') THEN
        EXECUTE 'DROP VIEW public.worker_ratings';
    END IF;
END $$;

-- Public star-rating aggregate consumed by marketplace-trust.js.
--
-- This cannot be a view. A view runs as its owner by default, which bypasses
-- RLS (Supabase's "Security Definer View" finding); a `security_invoker` view
-- would return nothing to a visitor, because contracts and reviews are
-- readable only by the two parties. The aggregate is therefore a table kept in
-- step by triggers on the two source tables. It holds counts and averages
-- only: no contract, no review text, no identity beyond the worker id.
CREATE TABLE IF NOT EXISTS public.worker_ratings (
    reviewee_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    avg_rating NUMERIC(3, 2) CHECK (avg_rating IS NULL OR avg_rating BETWEEN 0 AND 5),
    review_count INT NOT NULL DEFAULT 0 CHECK (review_count >= 0),
    completed_contracts INT NOT NULL DEFAULT 0 CHECK (completed_contracts >= 0),
    cancelled_contracts INT NOT NULL DEFAULT 0 CHECK (cancelled_contracts >= 0),
    completion_rate INT CHECK (completion_rate IS NULL OR completion_rate BETWEEN 0 AND 100),
    success_score INT CHECK (success_score IS NULL OR success_score BETWEEN 0 AND 100),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

GRANT SELECT ON public.worker_ratings TO anon, authenticated;

-- Recompute one worker's row from the source tables. `success_score` is 60%
-- completion rate plus 40% rating, and NULL until there is something real to
-- average, so a new profile is never scored zero.
CREATE OR REPLACE FUNCTION public.refresh_worker_rating(p_worker UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_completed INT;
    v_cancelled INT;
    v_reviews INT;
    v_avg NUMERIC(3, 2);
    v_completion INT;
    v_score INT;
BEGIN
    IF p_worker IS NULL THEN
        RETURN;
    END IF;

    SELECT COUNT(*) FILTER (WHERE status = 'completed')::int,
           COUNT(*) FILTER (WHERE status = 'cancelled')::int
      INTO v_completed, v_cancelled
      FROM public.contracts
     WHERE freelancer_id = p_worker;

    SELECT COUNT(*)::int, ROUND(AVG(rating)::numeric, 2)
      INTO v_reviews, v_avg
      FROM public.reviews
     WHERE reviewee_id = p_worker;

    IF v_completed + v_cancelled + v_reviews = 0 THEN
        DELETE FROM public.worker_ratings WHERE reviewee_id = p_worker;
        RETURN;
    END IF;

    IF v_completed + v_cancelled = 0 THEN
        v_completion := NULL;
    ELSE
        v_completion := ROUND(100.0 * v_completed / (v_completed + v_cancelled))::int;
    END IF;

    IF v_reviews = 0 THEN
        v_score := v_completion;
    ELSIF v_completed + v_cancelled = 0 THEN
        v_score := ROUND(v_avg * 20)::int;
    ELSE
        v_score := ROUND(
            0.6 * (100.0 * v_completed / (v_completed + v_cancelled))
            + 0.4 * (v_avg * 20)
        )::int;
    END IF;

    INSERT INTO public.worker_ratings (
        reviewee_id, avg_rating, review_count, completed_contracts,
        cancelled_contracts, completion_rate, success_score, updated_at
    ) VALUES (
        p_worker, v_avg, v_reviews, v_completed, v_cancelled,
        v_completion, v_score, TIMEZONE('utc', NOW())
    )
    ON CONFLICT (reviewee_id) DO UPDATE SET
        avg_rating = EXCLUDED.avg_rating,
        review_count = EXCLUDED.review_count,
        completed_contracts = EXCLUDED.completed_contracts,
        cancelled_contracts = EXCLUDED.cancelled_contracts,
        completion_rate = EXCLUDED.completion_rate,
        success_score = EXCLUDED.success_score,
        updated_at = EXCLUDED.updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_worker_rating()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_TABLE_NAME = 'contracts' THEN
        IF TG_OP = 'DELETE' THEN
            PERFORM public.refresh_worker_rating(OLD.freelancer_id);
        ELSE
            PERFORM public.refresh_worker_rating(NEW.freelancer_id);
            IF TG_OP = 'UPDATE' AND OLD.freelancer_id IS DISTINCT FROM NEW.freelancer_id THEN
                PERFORM public.refresh_worker_rating(OLD.freelancer_id);
            END IF;
        END IF;
    ELSE
        IF TG_OP = 'DELETE' THEN
            PERFORM public.refresh_worker_rating(OLD.reviewee_id);
        ELSE
            PERFORM public.refresh_worker_rating(NEW.reviewee_id);
            IF TG_OP = 'UPDATE' AND OLD.reviewee_id IS DISTINCT FROM NEW.reviewee_id THEN
                PERFORM public.refresh_worker_rating(OLD.reviewee_id);
            END IF;
        END IF;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_contracts_worker_rating ON public.contracts;
CREATE TRIGGER trg_contracts_worker_rating
    AFTER INSERT OR DELETE OR UPDATE OF status, freelancer_id ON public.contracts
    FOR EACH ROW EXECUTE FUNCTION public.sync_worker_rating();

DROP TRIGGER IF EXISTS trg_reviews_worker_rating ON public.reviews;
CREATE TRIGGER trg_reviews_worker_rating
    AFTER INSERT OR DELETE OR UPDATE OF rating, reviewee_id ON public.reviews
    FOR EACH ROW EXECUTE FUNCTION public.sync_worker_rating();

-- Backfill for a project that had the old view. Runs once on a fresh install.
DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN
        SELECT DISTINCT freelancer_id AS id FROM public.contracts
        UNION
        SELECT DISTINCT reviewee_id AS id FROM public.reviews
    LOOP
        PERFORM public.refresh_worker_rating(r.id);
    END LOOP;
END $$;

-- 3. Replace the RPCs whose party check passed for an anonymous caller.
--    `auth.uid() IS NULL` is refused outright and the comparison uses
--    IS DISTINCT FROM, which is true for a NULL caller.

CREATE OR REPLACE FUNCTION public.accept_proposal_and_create_contract(target_proposal_id UUID)
RETURNS UUID AS $$
DECLARE
    v_job_id UUID;
    v_client_id UUID;
    v_freelancer_id UUID;
    v_bid_amount NUMERIC(10, 2);
    v_job_status job_status;
    v_proposal_status proposal_status;
    v_contract_id UUID;
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    -- 1. Row lock on proposal to prevent concurrent race conditions
    SELECT job_id, freelancer_id, bid_amount, status
    INTO v_job_id, v_freelancer_id, v_bid_amount, v_proposal_status
    FROM public.proposals
    WHERE id = target_proposal_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Proposal not found.';
    END IF;

    -- 2. Row lock on parent job
    SELECT client_id, status
    INTO v_client_id, v_job_status
    FROM public.jobs
    WHERE id = v_job_id
    FOR UPDATE;

    -- 3. Authorization check
    IF v_client_id IS DISTINCT FROM v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Unauthorized: Only the client who posted the job can accept proposals.';
    END IF;

    -- 4. State validation
    IF v_job_status != 'open' THEN
        RAISE EXCEPTION 'Job is not open for hiring (Current status: %).', v_job_status;
    END IF;

    IF v_proposal_status IN ('accepted', 'withdrawn', 'rejected') THEN
        RAISE EXCEPTION 'Proposal cannot be accepted in its current state (%).', v_proposal_status;
    END IF;

    -- 5. Mark accepted
    UPDATE public.proposals
    SET status = 'accepted', updated_at = TIMEZONE('utc', NOW())
    WHERE id = target_proposal_id;

    -- 6. Automatically reject other active proposals for this job
    UPDATE public.proposals
    SET status = 'rejected', updated_at = TIMEZONE('utc', NOW())
    WHERE job_id = v_job_id AND id != target_proposal_id AND status != 'withdrawn';

    -- 7. Move job to in_progress
    UPDATE public.jobs
    SET status = 'in_progress', updated_at = TIMEZONE('utc', NOW())
    WHERE id = v_job_id;

    -- 8. Create contract atomically
    INSERT INTO public.contracts (job_id, proposal_id, client_id, freelancer_id, agreed_amount, status)
    VALUES (v_job_id, target_proposal_id, v_client_id, v_freelancer_id, v_bid_amount, 'active')
    RETURNING id INTO v_contract_id;

    RETURN v_contract_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.set_proposal_status(
    target_proposal_id UUID,
    new_status proposal_status
)
RETURNS UUID AS $$
DECLARE
    v_job_id UUID;
    v_client_id UUID;
    v_job_status job_status;
    v_proposal_status proposal_status;
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    IF new_status NOT IN ('submitted', 'shortlisted', 'rejected') THEN
        RAISE EXCEPTION 'Only shortlisted, submitted or rejected can be set here. Accept the proposal to hire.';
    END IF;

    SELECT job_id, status INTO v_job_id, v_proposal_status
    FROM public.proposals
    WHERE id = target_proposal_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Proposal not found.';
    END IF;

    SELECT client_id, status INTO v_client_id, v_job_status
    FROM public.jobs
    WHERE id = v_job_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Job not found.';
    END IF;

    IF v_client_id IS DISTINCT FROM v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the client who posted the job can review proposals.';
    END IF;

    IF v_job_status <> 'open' THEN
        RAISE EXCEPTION 'Proposals can only be reviewed while the job is open.';
    END IF;

    IF v_proposal_status IN ('accepted', 'withdrawn') THEN
        RAISE EXCEPTION 'This proposal can no longer be changed (%).', v_proposal_status;
    END IF;

    UPDATE public.proposals
    SET status = new_status, updated_at = TIMEZONE('utc', NOW())
    WHERE id = target_proposal_id;

    RETURN target_proposal_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.complete_contract(p_contract_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_contract public.contracts%ROWTYPE;
    v_job_status job_status;
    v_uid UUID := auth.uid();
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

CREATE OR REPLACE FUNCTION public.cancel_contract(p_contract_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_contract public.contracts%ROWTYPE;
    v_uid UUID := auth.uid();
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
        RAISE EXCEPTION 'Only the client or the freelancer can cancel this contract.';
    END IF;

    IF v_contract.status <> 'active' THEN
        RAISE EXCEPTION 'Only active contracts can be cancelled.';
    END IF;

    UPDATE public.contracts
    SET status = 'cancelled', updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_contract_id;

    UPDATE public.jobs
    SET status = 'cancelled', updated_at = TIMEZONE('utc', NOW())
    WHERE id = v_contract.job_id
      AND status = 'in_progress';

    RETURN p_contract_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_milestone_mutation()
RETURNS TRIGGER AS $$
DECLARE
    v_client UUID;
    v_freelancer UUID;
    v_status contract_status;
    v_actor UUID := auth.uid();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    SELECT client_id, freelancer_id, status
    INTO v_client, v_freelancer, v_status
    FROM public.contracts
    WHERE id = COALESCE(NEW.contract_id, OLD.contract_id);

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;

    IF v_status <> 'active' AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Milestones can only change while the contract is active.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF v_actor IS NOT NULL AND v_actor <> v_client AND v_actor <> v_freelancer
           AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Only the client or the freelancer can add milestones.';
        END IF;
        NEW.status := 'pending';
        NEW.delivered_at := NULL;
        NEW.accepted_at := NULL;
        NEW.created_at := TIMEZONE('utc', NOW());
        NEW.updated_at := NEW.created_at;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        -- An accepted milestone is the client's record of signed-off work, so
        -- only the client (or an admin) may delete it.
        IF OLD.status = 'accepted'
           AND auth.uid() IS NOT NULL
           AND auth.uid() <> v_client
           AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Only the client can remove an accepted milestone.';
        END IF;
        RETURN OLD;
    END IF;

    NEW.contract_id := OLD.contract_id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_at := TIMEZONE('utc', NOW());

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF NEW.status = 'delivered' THEN
            IF v_actor IS NOT NULL AND v_actor <> v_freelancer AND NOT public.is_admin() THEN
                RAISE EXCEPTION 'Only the freelancer can mark a milestone delivered.';
            END IF;
            IF OLD.status = 'accepted' THEN
                RAISE EXCEPTION 'An accepted milestone cannot be delivered again.';
            END IF;
            NEW.delivered_at := TIMEZONE('utc', NOW());
        ELSIF NEW.status = 'accepted' THEN
            IF v_actor IS NOT NULL AND v_actor <> v_client AND NOT public.is_admin() THEN
                RAISE EXCEPTION 'Only the client can accept a milestone.';
            END IF;
            IF OLD.status <> 'delivered' THEN
                RAISE EXCEPTION 'A milestone must be delivered before it can be accepted.';
            END IF;
            NEW.accepted_at := TIMEZONE('utc', NOW());
        ELSE
            IF OLD.status = 'accepted' AND NOT public.is_admin() THEN
                RAISE EXCEPTION 'An accepted milestone can no longer be reopened.';
            END IF;
            NEW.delivered_at := NULL;
            NEW.accepted_at := NULL;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.validate_timesheet_mutation()
RETURNS TRIGGER AS $$
DECLARE
    v_client UUID;
    v_freelancer UUID;
    v_status contract_status;
    v_job_type job_type;
    v_actor UUID := auth.uid();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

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

-- 3b. `admin_profiles` was a definer view that reads the private email
--     column. Replace it with a gated function so the only entry point is
--     audited and the Advisor's definer-view finding clears.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'admin_profiles') THEN
        EXECUTE 'DROP VIEW public.admin_profiles';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.admin_profiles()
RETURNS TABLE (
    id UUID,
    full_name TEXT,
    email TEXT,
    role user_role,
    is_verified BOOLEAN,
    location TEXT,
    title TEXT,
    hourly_rate NUMERIC,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT p.id, p.full_name, p.email, p.role, p.is_verified, p.location,
           p.title, p.hourly_rate, p.created_at
    FROM public.profiles p
    ORDER BY p.created_at DESC;
END;
$$;

-- 4. Function execution surface. Revoke the default PUBLIC grant from every
--    definer function, then grant only the calls a page makes. Without this a
--    migration-only project keeps `provision_admin_user()` executable by any
--    signed-in member, which is a self-service promotion to admin.
DO $$
DECLARE r record;
BEGIN
    FOR r IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef
          AND p.prorettype <> 'trigger'::regtype
          AND p.proname NOT IN (
              'is_admin', 'can_access_job_files', 'can_upload_job_files',
              'get_worker_record', 'get_client_record'
          )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.sig);
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.sig);
    END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_job_files(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_upload_job_files(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_worker_record(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_client_record(UUID) TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_my_record() TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_proposal_and_create_contract(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_proposal_status(UUID, proposal_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_contract(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_contract(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.raise_contract_dispute(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.open_contract_dispute(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_dispute(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_profiles() TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_verification(UUID, BOOLEAN, TEXT) TO authenticated;

GRANT EXECUTE ON FUNCTION public.provision_admin_user(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_email_batch(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_email(UUID, BOOLEAN, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_user(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

COMMIT;

-- Not fixable by SQL: Supabase dashboard -> Authentication -> Providers ->
-- Email -> "Prevent use of leaked passwords" must be enabled.


-- ==========================================================================
-- 20261205000000_dedupe_indexes_and_policies.sql
-- ==========================================================================
-- Advisor cleanup: duplicate indexes and duplicate permissive policies.
--
-- The first capacity migration (20261118) created its own index and policy
-- names for objects the schema now owns. On a project that ran both, that left
-- two indexes on the same column and two permissive policies for the same
-- command, which the Advisor reports and which makes RLS plan twice.
--
-- Each drop is guarded: the older object is removed only when the current one
-- exists, so a project that only ran migrations keeps its access.

BEGIN;

DO $$
BEGIN
    -- Duplicate indexes: keep the schema's FK index.
    IF to_regclass('public.jobs_client_id_fk_idx') IS NOT NULL THEN
        EXECUTE 'DROP INDEX IF EXISTS public.jobs_client_idx';
    END IF;
    IF to_regclass('public.proposals_freelancer_id_fk_idx') IS NOT NULL THEN
        EXECUTE 'DROP INDEX IF EXISTS public.proposals_worker_idx';
    END IF;
    IF to_regclass('public.contracts_job_id_fk_idx') IS NOT NULL THEN
        EXECUTE 'DROP INDEX IF EXISTS public.contracts_job_idx';
    END IF;

    -- Duplicate permissive policies: the schema's policies are the current
    -- ones and wrap auth.uid() in a subquery.
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
               AND tablename = 'reviews' AND policyname = 'Reviews are public') THEN
        EXECUTE 'DROP POLICY IF EXISTS reviews_read_all ON public.reviews';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
               AND tablename = 'reviews' AND policyname = 'Participants can review a completed contract') THEN
        EXECUTE 'DROP POLICY IF EXISTS reviews_insert_own ON public.reviews';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
               AND tablename = 'messages' AND policyname = 'Contract parties can read messages') THEN
        EXECUTE 'DROP POLICY IF EXISTS messages_read_own ON public.messages';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
               AND tablename = 'messages' AND policyname = 'Contract parties can send messages') THEN
        EXECUTE 'DROP POLICY IF EXISTS messages_insert_own ON public.messages';
    END IF;
END $$;

COMMIT;


-- ==========================================================================
-- 20261206000000_add_job_alerts.sql
-- ==========================================================================
-- Saved searches and job alerts.
--
-- A member saves the filters they care about; a trigger on `jobs` notifies them
-- when a new open project matches. This is the "job alerts" gap from the
-- competitive audit, built on the same filters the jobs page applies.
--
-- Idempotent and safe to re-run.

BEGIN;

-- A saved search. The member names the filters they care about; a trigger on
-- `jobs` notifies them when a new open project matches. Matching is simple and
-- deterministic (category, type, level, one keyword), not a recommendation
-- engine: the same filters the jobs page already applies.
CREATE TABLE IF NOT EXISTS public.job_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(TRIM(name)) BETWEEN 1 AND 80),
    search_text TEXT CHECK (search_text IS NULL OR char_length(search_text) <= 120),
    category TEXT CHECK (category IS NULL OR char_length(category) <= 80),
    job_type job_type,
    experience_level job_experience_level,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS job_alerts_user_idx
    ON public.job_alerts (user_id, created_at DESC);

ALTER TABLE public.job_alerts ENABLE ROW LEVEL SECURITY;

-- A new open job notifies every member whose saved search matches. The link is
-- the job itself, so the notification is actionable. One notification per
-- (member, job): a re-post or a later edit cannot spam the same person.
CREATE OR REPLACE FUNCTION public.notify_job_alerts()
RETURNS TRIGGER AS $$
DECLARE
    r RECORD;
    -- Two saved searches can match the same job. The notification INSERT is not
    -- visible to a later query inside this trigger (one snapshot per statement),
    -- so the de-duplication is kept in memory for the duration of the loop.
    v_notified UUID[] := '{}';
BEGIN
    IF NEW.status <> 'open' THEN
        RETURN NEW;
    END IF;

    FOR r IN
        SELECT a.user_id, a.name
        FROM public.job_alerts a
        WHERE a.is_active
          AND a.user_id <> NEW.client_id
          AND (a.category IS NULL OR a.category IN ('', 'all') OR a.category = NEW.category)
          AND (a.job_type IS NULL OR a.job_type = NEW.job_type)
          AND (a.experience_level IS NULL OR a.experience_level = NEW.experience_level)
          AND (
              a.search_text IS NULL OR TRIM(a.search_text) = ''
              OR NEW.title ILIKE '%' || a.search_text || '%'
              OR EXISTS (
                  SELECT 1 FROM unnest(NEW.required_skills) skill
                  WHERE skill ILIKE '%' || a.search_text || '%'
              )
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.notifications n
              WHERE n.user_id = a.user_id
                AND n.type = 'job_alert'
                AND n.link = 'job-details.html?id=' || NEW.id::text
          )
    LOOP
        IF r.user_id = ANY(v_notified) THEN
            CONTINUE;
        END IF;
        PERFORM public.notify_user(
            r.user_id,
            'job_alert',
            'New job matches "' || r.name || '"',
            NEW.title,
            'job-details.html?id=' || NEW.id::text
        );
        v_notified := array_append(v_notified, r.user_id);
    END LOOP;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_notify_job_alerts ON public.jobs;
CREATE TRIGGER trg_notify_job_alerts
    AFTER INSERT ON public.jobs
    FOR EACH ROW EXECUTE PROCEDURE public.notify_job_alerts();

-- A saved search is private to the member who created it, like a shortlist.
DROP POLICY IF EXISTS "Members manage their job alerts" ON public.job_alerts;
CREATE POLICY "Members manage their job alerts"
ON public.job_alerts FOR ALL
TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (user_id = (select auth.uid()));

REVOKE ALL ON public.job_alerts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.job_alerts TO authenticated;

COMMIT;


-- ==========================================================================
-- 20261207000000_add_support_and_payment_ledger.sql
-- ==========================================================================
-- Support tickets and the payment record.
--
-- A support thread is private to its member and the owner; the payment tables
-- record a payment that happened outside the platform, with the policy fee
-- computed on the server. Neither moves money.
--
-- Idempotent and safe to re-run.

BEGIN;

-- ----------------------------------------------------------------------------
-- 15. SUPPORT TICKETS AND THE PAYMENT RECORD
-- ----------------------------------------------------------------------------
-- Two record layers, neither of which moves money.
--
-- A support ticket is a private thread between one member and the owner. The
-- member opens it from the portal, the owner answers from the admin page, and
-- the thread closes when the member says so. Writes go through the RPCs below,
-- so a member can never post as staff and never read another member's thread.
--
-- The payment tables record a payment that happened outside the platform: the
-- amount, the method, the reference and the fee the policy says applies. There
-- is no checkout, no card data and no payout here. A provider webhook, once one
-- is connected, writes `payment_events`; the ledger is the record of what the
-- owner has confirmed.

DO $$ BEGIN
    CREATE TYPE support_status AS ENUM ('open', 'answered', 'closed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE payment_status AS ENUM ('recorded', 'refunded', 'failed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS public.support_tickets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    subject TEXT NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 5 AND 140),
    category TEXT NOT NULL DEFAULT 'General'
        CHECK (char_length(btrim(category)) BETWEEN 1 AND 40),
    status support_status NOT NULL DEFAULT 'open',
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE TABLE IF NOT EXISTS public.support_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
    is_staff BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS support_tickets_user_idx
    ON public.support_tickets (user_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx
    ON public.support_messages (ticket_id, created_at);
CREATE INDEX IF NOT EXISTS support_messages_sender_idx
    ON public.support_messages (sender_id);

-- A payment the owner has confirmed, with the policy fee computed on the
-- server. `amount` is what the client paid; `net_amount` is what the
-- freelancer keeps. No column holds card data.
CREATE TABLE IF NOT EXISTS public.payment_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE RESTRICT,
    client_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    recorded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    platform_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
    net_amount NUMERIC(12, 2) NOT NULL CHECK (net_amount >= 0),
    currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
    method TEXT NOT NULL CHECK (method IN ('upi', 'bank_transfer', 'card', 'other')),
    reference TEXT CHECK (reference IS NULL OR char_length(btrim(reference)) <= 120),
    note TEXT CHECK (note IS NULL OR char_length(btrim(note)) <= 500),
    status payment_status NOT NULL DEFAULT 'recorded',
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS payment_transactions_contract_idx
    ON public.payment_transactions (contract_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_transactions_client_idx
    ON public.payment_transactions (client_id);
CREATE INDEX IF NOT EXISTS payment_transactions_freelancer_idx
    ON public.payment_transactions (freelancer_id);
CREATE INDEX IF NOT EXISTS payment_transactions_recorded_by_idx
    ON public.payment_transactions (recorded_by);

-- Raw provider events. One row per provider event id, so a retried webhook is
-- idempotent. Service-role only: no policy and no grant to a browser role.
CREATE TABLE IF NOT EXISTS public.payment_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    provider TEXT NOT NULL CHECK (char_length(btrim(provider)) BETWEEN 1 AND 40),
    event_id TEXT NOT NULL CHECK (char_length(btrim(event_id)) BETWEEN 1 AND 200),
    event_type TEXT NOT NULL CHECK (char_length(btrim(event_type)) BETWEEN 1 AND 80),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    received_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    UNIQUE (provider, event_id)
);

-- The published policy: 2% of the agreed amount, charged to the freelancer.
-- One function so the browser cannot compute a smaller number.
CREATE OR REPLACE FUNCTION public.platform_fee(p_amount NUMERIC)
RETURNS NUMERIC AS $$
    SELECT ROUND(COALESCE(p_amount, 0) * 0.02, 2);
$$ LANGUAGE sql IMMUTABLE;

REVOKE ALL ON FUNCTION public.platform_fee(NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.platform_fee(NUMERIC) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.open_support_ticket(
    p_subject TEXT,
    p_category TEXT,
    p_body TEXT
)
RETURNS UUID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ticket UUID;
    v_subject TEXT := btrim(COALESCE(p_subject, ''));
    v_category TEXT := COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), 'General');
    v_body TEXT := btrim(COALESCE(p_body, ''));
    v_admin RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF char_length(v_subject) < 5 OR char_length(v_subject) > 140 THEN
        RAISE EXCEPTION 'A subject must be 5 to 140 characters.';
    END IF;
    IF char_length(v_category) > 40 THEN
        RAISE EXCEPTION 'A category can be at most 40 characters.';
    END IF;
    IF char_length(v_body) < 10 OR char_length(v_body) > 4000 THEN
        RAISE EXCEPTION 'A message must be 10 to 4000 characters.';
    END IF;

    INSERT INTO public.support_tickets (user_id, subject, category, status)
    VALUES (v_uid, v_subject, v_category, 'open')
    RETURNING id INTO v_ticket;

    INSERT INTO public.support_messages (ticket_id, sender_id, body, is_staff)
    VALUES (v_ticket, v_uid, v_body, public.is_admin());

    -- The owner sees every new thread. A member who is also an admin gets one
    -- notification, not two, because the loop is over admin rows.
    FOR v_admin IN SELECT id FROM public.profiles WHERE role = 'admin' LOOP
        PERFORM public.notify_user(
            v_admin.id,
            'support',
            'New support ticket',
            v_subject,
            'marketplace-dashboard.html#support'
        );
    END LOOP;

    RETURN v_ticket;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.reply_support_ticket(p_ticket_id UUID, p_body TEXT)
RETURNS UUID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ticket RECORD;
    v_staff BOOLEAN;
    v_body TEXT := btrim(COALESCE(p_body, ''));
    v_message UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Support ticket not found.';
    END IF;

    v_staff := public.is_admin();
    IF v_ticket.user_id IS DISTINCT FROM v_uid AND NOT v_staff THEN
        RAISE EXCEPTION 'Only the member or an admin can reply to this ticket.' USING ERRCODE = '42501';
    END IF;
    IF v_ticket.status = 'closed' THEN
        RAISE EXCEPTION 'This ticket is closed. Open a new one instead.';
    END IF;
    IF char_length(v_body) < 1 OR char_length(v_body) > 4000 THEN
        RAISE EXCEPTION 'A message must be 1 to 4000 characters.';
    END IF;

    INSERT INTO public.support_messages (ticket_id, sender_id, body, is_staff)
    VALUES (p_ticket_id, v_uid, v_body, v_staff)
    RETURNING id INTO v_message;

    UPDATE public.support_tickets
    SET status = CASE WHEN v_staff THEN 'answered'::support_status ELSE 'open'::support_status END,
        last_message_at = TIMEZONE('utc', NOW()),
        updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_ticket_id;

    IF v_staff THEN
        PERFORM public.notify_user(
            v_ticket.user_id,
            'support',
            'Support replied to your ticket',
            v_ticket.subject,
            'marketplace-dashboard.html#support'
        );
    END IF;

    RETURN v_message;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.close_support_ticket(p_ticket_id UUID)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_owner UUID;
    v_status support_status;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    SELECT user_id, status INTO v_owner, v_status
    FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Support ticket not found.';
    END IF;
    IF v_owner IS DISTINCT FROM v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the member or an admin can close this ticket.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.support_tickets
    SET status = 'closed', updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_ticket_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Admin-only: record a payment that happened outside the platform. The parties
-- come from the contract, never from the caller, and the fee is computed here.
CREATE OR REPLACE FUNCTION public.record_payment(
    p_contract_id UUID,
    p_amount NUMERIC,
    p_method TEXT,
    p_reference TEXT DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_amount NUMERIC := ROUND(COALESCE(p_amount, 0), 2);
    v_fee NUMERIC;
    v_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can record a payment.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.status NOT IN ('active', 'completed') THEN
        RAISE EXCEPTION 'Only an active or completed contract can carry a payment record.';
    END IF;
    IF v_amount <= 0 OR v_amount > 10000000 THEN
        RAISE EXCEPTION 'A payment amount must be between 0 and 10,000,000.';
    END IF;
    IF p_method IS NULL OR p_method NOT IN ('upi', 'bank_transfer', 'card', 'other') THEN
        RAISE EXCEPTION 'Choose a payment method: upi, bank_transfer, card or other.';
    END IF;

    v_fee := public.platform_fee(v_amount);

    INSERT INTO public.payment_transactions (
        contract_id, client_id, freelancer_id, recorded_by,
        amount, platform_fee, net_amount, method, reference, note
    ) VALUES (
        p_contract_id, v_contract.client_id, v_contract.freelancer_id, v_uid,
        v_amount, v_fee, v_amount - v_fee, p_method,
        NULLIF(btrim(COALESCE(p_reference, '')), ''),
        NULLIF(btrim(COALESCE(p_note, '')), '')
    ) RETURNING id INTO v_id;

    PERFORM public.notify_user(
        v_contract.freelancer_id,
        'payment',
        'A payment was recorded on your contract',
        'The owner recorded a payment. This is a record, not a payout.',
        'marketplace-dashboard.html#contracts'
    );

    RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Service-role only: a provider webhook stores its raw event once. The return
-- value says whether this event was new, so a retry can answer 200 without
-- writing twice.
CREATE OR REPLACE FUNCTION public.record_payment_event(
    p_provider TEXT,
    p_event_id TEXT,
    p_event_type TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN AS $$
DECLARE
    v_inserted INT;
BEGIN
    INSERT INTO public.payment_events (provider, event_id, event_type, payload)
    VALUES (
        btrim(COALESCE(p_provider, '')),
        btrim(COALESCE(p_event_id, '')),
        btrim(COALESCE(p_event_type, '')),
        COALESCE(p_payload, '{}'::jsonb)
    )
    ON CONFLICT (provider, event_id) DO NOTHING;

    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    RETURN v_inserted > 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;

-- A thread is readable by its member and by the owner. Writes go through the
-- RPCs, so there is no INSERT or UPDATE policy for a browser role.
DROP POLICY IF EXISTS support_tickets_read ON public.support_tickets;
CREATE POLICY support_tickets_read ON public.support_tickets FOR SELECT
TO authenticated
USING (user_id = (select auth.uid()) OR (select public.is_admin()));

DROP POLICY IF EXISTS support_messages_read ON public.support_messages;
CREATE POLICY support_messages_read ON public.support_messages FOR SELECT
TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.support_tickets t
    WHERE t.id = support_messages.ticket_id
      AND (t.user_id = (select auth.uid()) OR (select public.is_admin()))
));

-- The two parties read their own payments; the owner reads all.
DROP POLICY IF EXISTS payment_transactions_read ON public.payment_transactions;
CREATE POLICY payment_transactions_read ON public.payment_transactions FOR SELECT
TO authenticated
USING (
    client_id = (select auth.uid())
    OR freelancer_id = (select auth.uid())
    OR (select public.is_admin())
);

-- payment_events has RLS on and no policy: only service_role (which bypasses
-- RLS) can read the raw provider payloads.

REVOKE ALL ON public.support_tickets FROM anon, authenticated;
REVOKE ALL ON public.support_messages FROM anon, authenticated;
REVOKE ALL ON public.payment_transactions FROM anon, authenticated;
REVOKE ALL ON public.payment_events FROM anon, authenticated;
GRANT SELECT ON public.support_tickets TO authenticated;
GRANT SELECT ON public.support_messages TO authenticated;
GRANT SELECT ON public.payment_transactions TO authenticated;

REVOKE ALL ON FUNCTION public.open_support_ticket(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.open_support_ticket(TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.open_support_ticket(TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.reply_support_ticket(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reply_support_ticket(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.reply_support_ticket(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.close_support_ticket(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_support_ticket(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.close_support_ticket(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.record_payment(UUID, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment(UUID, NUMERIC, TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_payment(UUID, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) TO service_role;

COMMIT;


-- ==========================================================================
-- 20261208000000_lock_worker_ratings.sql
-- ==========================================================================
-- The ratings aggregate was readable and writable by anyone holding the public
-- anon key: the table had no RLS, and Supabase's default privileges grant
-- INSERT/UPDATE/DELETE on every new table in `public` to anon and authenticated.
-- A member could set their own avg_rating to 5 or delete a competitor's row.
--
-- The aggregate is meant to be public to read and written only by the
-- SECURITY DEFINER trigger, so the repair is: enable RLS, revoke the write
-- grants, and allow SELECT to everyone. Idempotent and safe to re-run.

ALTER TABLE public.worker_ratings ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON public.worker_ratings FROM anon, authenticated;

GRANT SELECT ON public.worker_ratings TO anon, authenticated;

DROP POLICY IF EXISTS worker_ratings_public_read ON public.worker_ratings;
CREATE POLICY worker_ratings_public_read ON public.worker_ratings
    FOR SELECT TO anon, authenticated USING (true);


-- ==========================================================================
-- 20261209000000_disputes_rpc_only.sql
-- ==========================================================================
-- A dispute must be opened by open_contract_dispute(), which inserts the case
-- and flips the contract to `disputed` in one transaction. `authenticated`
-- also held INSERT on the table, so a member could write a dispute row
-- directly: the case existed, the contract stayed `active`, and
-- resolve_dispute() (which only moves a `disputed` contract) could never close
-- it. The RPC is SECURITY DEFINER and needs no member grant.
--
-- Idempotent and safe to re-run.

REVOKE INSERT ON public.disputes FROM anon, authenticated;
GRANT SELECT ON public.disputes TO authenticated;

DROP POLICY IF EXISTS disputes_party_open ON public.disputes;


-- ==========================================================================
-- Verification: run after the script, before reloading the site.
-- ==========================================================================
select 'support_tickets' as object, to_regclass('public.support_tickets') is not null as ok
union all select 'payment_transactions', to_regclass('public.payment_transactions') is not null
union all select 'payment_events', to_regclass('public.payment_events') is not null
union all select 'job_alerts', to_regclass('public.job_alerts') is not null
union all select 'verification_requests', to_regclass('public.verification_requests') is not null
union all select 'contract_timesheets', to_regclass('public.contract_timesheets') is not null
union all select 'admin_profiles()', to_regprocedure('public.admin_profiles()') is not null
union all select 'record_payment_event()', to_regprocedure('public.record_payment_event(text,text,text,jsonb)') is not null;
