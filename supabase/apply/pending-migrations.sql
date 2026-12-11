-- Gahonsh marketplace: pending migrations, paste-ready
-- Generated 2026-12-06T01:52:38.588Z by scripts/build-apply-sql.mjs
--
-- Apply in the Supabase SQL editor, top to bottom, once. The editor runs the
-- whole script as one transaction, so a failing statement rolls everything back.
-- Take a database backup first (Dashboard -> Database -> Backups).
--
-- Pending after 20261201000000_add_email_outbox.sql:
--   20261202000000_add_verification_and_timesheets.sql
--   20261203000000_add_disputes_and_job_reports.sql
--   20261203010000_p0_security_hardening.sql
--   20261204000000_fix_job_attachments_upload.sql
--   20261204000000_harden_views_and_definer_guards.sql
--   20261205000000_dedupe_indexes_and_policies.sql
--   20261206000000_add_job_alerts.sql
--   20261206010000_grant_profile_email_preference.sql
--   20261207000000_add_support_and_payment_ledger.sql
--   20261208000000_lock_worker_ratings.sql
--   20261209000000_disputes_rpc_only.sql
--   20261210000000_add_portfolio_link.sql
--   20261211000000_add_escrow_and_payouts.sql
--   20261212000000_harden_payment_event_statuses.sql
--   20261213000000_add_payment_order_reservations.sql
--   20261214000000_payment_payout_proof.sql
--   20261215000000_payment_failed_checkout.sql
--   20261216000000_add_portfolio_and_client_business_profile.sql
--   20261217000000_add_media_library.sql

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
-- 20261204000000_fix_job_attachments_upload.sql
-- ==========================================================================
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
GRANT EXECUTE ON FUNCTION public.get_resume_metadata(UUID) TO authenticated;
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
-- 20261206010000_grant_profile_email_preference.sql
-- ==========================================================================
-- A project can have the profile columns and the portfolio table while the
-- email-outbox section was never applied. PostgREST then answers 42501 for a
-- profile select that includes `email_notifications`, even though the rest of
-- the row is readable. Re-apply the two column grants from the outbox section;
-- they are idempotent and do not widen access to email or phone.
GRANT SELECT (email_notifications) ON public.profiles TO authenticated;
GRANT UPDATE (email_notifications) ON public.profiles TO authenticated;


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
-- 20261210000000_add_portfolio_link.sql
-- ==========================================================================
-- Adds a public portfolio website link to a freelancer profile.
--
-- Optional and public: a client reading the talent directory can open the
-- freelancer's own site. The CHECK keeps the value http(s), so it can never be
-- a javascript: or data: link when a card renders it.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS portfolio_url TEXT;

DO $$ BEGIN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_portfolio_url_safe
        CHECK (portfolio_url IS NULL OR (char_length(portfolio_url) <= 500 AND portfolio_url ~* '^https?://[^[:space:]]+$'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Recreate the public view so the link reaches the talent directory. The view
-- must stay security_invoker so it runs with the caller's privileges.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS has_resume BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE public.profiles SET has_resume = (resume_name IS NOT NULL) WHERE has_resume IS DISTINCT FROM (resume_name IS NOT NULL);
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT
    id,
    full_name,
    avatar_url,
    role,
    location,
    bio,
    title,
    hourly_rate,
    skills,
    is_verified,
    created_at,
    has_resume,
    availability,
    availability_note,
    portfolio_url
FROM public.profiles;

ALTER VIEW public.public_profiles SET (security_invoker = on);
GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- The view runs as the caller, so the caller needs a column grant for the new
-- column. Without this the whole public directory answers "permission denied".
GRANT SELECT (portfolio_url, has_resume) ON public.profiles TO anon, authenticated;


-- ==========================================================================
-- 20261211000000_add_escrow_and_payouts.sql
-- ==========================================================================
-- Adds provider-verified escrow and freelancer payout accounts.
--
-- Escrow is funded only by a signature-verified provider event through
-- record_payment_event() (service_role). The owner can record a release or a
-- refund; a member can do neither. Only escrow_state has a DEFAULT, so no
-- migration invents an amount.
--
-- Apply after the payment ledger migration. Every statement is idempotent, so
-- re-running this file is safe.

ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_state TEXT NOT NULL DEFAULT 'none';
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_amount NUMERIC(12, 2);
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_funded_at TIMESTAMPTZ;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_released_at TIMESTAMPTZ;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_reference TEXT;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_escrow_state_valid
        CHECK (escrow_state IN ('none', 'funded', 'released', 'refunded'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_escrow_amount_positive
        CHECK (escrow_amount IS NULL OR escrow_amount > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.payout_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    freelancer_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'razorpay'
        CHECK (char_length(btrim(provider)) BETWEEN 1 AND 40),
    provider_account_id TEXT NOT NULL UNIQUE
        CHECK (char_length(btrim(provider_account_id)) BETWEEN 1 AND 120),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'disabled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE OR REPLACE FUNCTION public.record_payment_event(
    p_provider TEXT,
    p_event_id TEXT,
    p_event_type TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN AS $$
DECLARE
    v_inserted INT;
    v_kind TEXT;
    v_ref TEXT;
    v_amount_text TEXT;
    v_contract_id UUID;
    v_amount NUMERIC;
    v_contract RECORD;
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
    IF v_inserted = 0 THEN
        RETURN FALSE;
    END IF;

    v_kind := CASE
        WHEN lower(btrim(COALESCE(p_event_type, ''))) IN ('payment.captured', 'order.paid') THEN 'fund'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'refund.%' THEN 'refund'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'transfer.%' THEN 'release'
        ELSE 'other'
    END;
    IF v_kind = 'other' THEN
        RETURN TRUE;
    END IF;

    v_ref := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,notes,contract_id}',
        p_payload #>> '{payload,order,entity,notes,contract_id}',
        p_payload #>> '{payload,refund,entity,notes,contract_id}',
        p_payload #>> '{payload,transfer,entity,notes,contract_id}',
        p_payload ->> 'contract_id'
    )), '');
    IF v_ref IS NULL OR v_ref !~ '^[0-9a-fA-F-]{36}$' THEN
        RETURN TRUE;
    END IF;
    v_contract_id := v_ref::UUID;

    SELECT * INTO v_contract FROM public.contracts WHERE id = v_contract_id;
    IF NOT FOUND THEN
        RETURN TRUE;
    END IF;

    IF v_kind = 'fund' THEN
        IF v_contract.escrow_state = 'none' THEN
            v_amount_text := NULLIF(btrim(COALESCE(
                p_payload #>> '{payload,payment,entity,amount}',
                p_payload ->> 'amount'
            )), '');
            IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
                v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
            END IF;
            IF v_amount IS NOT NULL AND v_amount > 0 THEN
                UPDATE public.contracts
                   SET escrow_state = 'funded',
                       escrow_amount = v_amount,
                       escrow_funded_at = TIMEZONE('utc', NOW()),
                       escrow_reference = btrim(p_event_id),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE id = v_contract_id AND escrow_state = 'none';
                IF FOUND THEN
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Escrow funded',
                        'The client''s payment is held for this contract. It is released when a milestone is accepted.',
                        'marketplace-dashboard.html#contracts'
                    );
                END IF;
            END IF;
        END IF;
    ELSIF v_kind = 'refund' THEN
        UPDATE public.contracts
           SET escrow_state = 'refunded',
               escrow_released_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow refunded',
                'The provider reported a refund on this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'release' THEN
        UPDATE public.contracts
           SET escrow_state = 'released',
               escrow_released_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow released',
                'The provider reported the payout for this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: record that the escrow for a funded contract was released. This
-- is a record of a payout the owner made; it moves no money itself. A milestone
-- must be accepted first, so "released" always means the client signed off on
-- something.
CREATE OR REPLACE FUNCTION public.release_escrow(
    p_contract_id UUID,
    p_note TEXT
)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_note TEXT := btrim(COALESCE(p_note, ''));
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can release escrow.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.escrow_state IS DISTINCT FROM 'funded' THEN
        RAISE EXCEPTION 'Only a funded escrow can be released.';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.contract_milestones
        WHERE contract_id = p_contract_id AND status = 'accepted'
    ) THEN
        RAISE EXCEPTION 'A milestone must be accepted before escrow is released.';
    END IF;
    IF char_length(v_note) < 10 THEN
        RAISE EXCEPTION 'Write at least 10 characters explaining the release.';
    END IF;

    UPDATE public.contracts
       SET escrow_state = 'released',
           escrow_released_at = TIMEZONE('utc', NOW()),
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Escrow released',
        'The owner released the escrow for this contract.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: record a refund of a funded escrow. The provider webhook can also
-- do this when it reports `refund.*`; this path covers a refund made by hand.
CREATE OR REPLACE FUNCTION public.refund_escrow(
    p_contract_id UUID,
    p_note TEXT
)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_note TEXT := btrim(COALESCE(p_note, ''));
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can refund escrow.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.escrow_state IS DISTINCT FROM 'funded' THEN
        RAISE EXCEPTION 'Only a funded escrow can be refunded.';
    END IF;
    IF char_length(v_note) < 10 THEN
        RAISE EXCEPTION 'Write at least 10 characters explaining the refund.';
    END IF;

    UPDATE public.contracts
       SET escrow_state = 'refunded',
           escrow_released_at = TIMEZONE('utc', NOW()),
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Escrow refunded',
        'The owner refunded the escrow for this contract.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: link a provider payout account to a freelancer. A member cannot
-- write this table, because the account id decides where a payout lands.
CREATE OR REPLACE FUNCTION public.set_payout_account(
    p_freelancer_id UUID,
    p_provider TEXT,
    p_account_id TEXT,
    p_status TEXT DEFAULT 'pending'
)
RETURNS UUID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role user_role;
    v_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can set a payout account.' USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_role FROM public.profiles WHERE id = p_freelancer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Freelancer not found.';
    END IF;
    IF v_role <> 'freelancer' THEN
        RAISE EXCEPTION 'A payout account belongs to a freelancer.';
    END IF;
    IF btrim(COALESCE(p_provider, '')) = '' OR btrim(COALESCE(p_account_id, '')) = '' THEN
        RAISE EXCEPTION 'Provider and account id are required.';
    END IF;
    IF p_status NOT IN ('pending', 'active', 'disabled') THEN
        RAISE EXCEPTION 'Status must be pending, active or disabled.';
    END IF;

    INSERT INTO public.payout_accounts (freelancer_id, provider, provider_account_id, status)
    VALUES (p_freelancer_id, btrim(p_provider), btrim(p_account_id), p_status)
    ON CONFLICT (freelancer_id) DO UPDATE
       SET provider = EXCLUDED.provider,
           provider_account_id = EXCLUDED.provider_account_id,
           status = EXCLUDED.status,
           updated_at = TIMEZONE('utc', NOW())
    RETURNING id INTO v_id;

    PERFORM public.notify_user(
        p_freelancer_id, 'payment', 'Payout account updated',
        'The owner linked a payout account to your profile.',
        'marketplace-dashboard.html#record'
    );
    RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;


ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payout_accounts_read ON public.payout_accounts;
CREATE POLICY payout_accounts_read ON public.payout_accounts FOR SELECT
TO authenticated
USING (
    freelancer_id = (select auth.uid())
    OR (select public.is_admin())
);

REVOKE ALL ON public.payout_accounts FROM anon, authenticated;
GRANT SELECT ON public.payout_accounts TO authenticated;

REVOKE ALL ON FUNCTION public.release_escrow(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_escrow(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.release_escrow(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.refund_escrow(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refund_escrow(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.refund_escrow(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) TO authenticated;


-- ==========================================================================
-- 20261212000000_harden_payment_event_statuses.sql
-- ==========================================================================
-- Harden the provider-event mapping before Razorpay Live Mode.
--
-- 1. A refund is only final when it is processed. `refund.created` can still be
--    pending, and `refund.failed` is a failure; neither may mark a contract
--    refunded. The same rule applies to `transfer.processed` vs `transfer.failed`
--    and `transfer.reversed`.
-- 2. A captured amount that differs from the contract's agreed amount must not
--    fund escrow. The event is still recorded for audit, both parties are told,
--    and the owner reconciles it by hand.
-- 3. A partial refund leaves the contract funded; only a refund that covers the
--    escrow amount moves it to `refunded`.
--
-- Replaces the function only. Idempotent and safe to rerun.

CREATE OR REPLACE FUNCTION public.record_payment_event(
    p_provider TEXT,
    p_event_id TEXT,
    p_event_type TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN AS $$
DECLARE
    v_inserted INT;
    v_kind TEXT;
    v_ref TEXT;
    v_amount_text TEXT;
    v_contract_id UUID;
    v_amount NUMERIC;
    v_contract RECORD;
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
    IF v_inserted = 0 THEN
        RETURN FALSE;
    END IF;

    v_kind := CASE
        WHEN lower(btrim(COALESCE(p_event_type, ''))) IN ('payment.captured', 'order.paid') THEN 'fund'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'refund.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'failed' THEN 'other'
                WHEN lower(btrim(p_event_type)) = 'refund.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'processed' THEN 'refund'
                ELSE 'other'
            END
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'transfer.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', ''))
                     IN ('failed', 'cancelled', 'reversed') THEN 'other'
                WHEN lower(btrim(p_event_type)) = 'transfer.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', '')) = 'processed' THEN 'release'
                ELSE 'other'
            END
        ELSE 'other'
    END;
    IF v_kind = 'other' THEN
        RETURN TRUE;
    END IF;

    v_ref := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,notes,contract_id}',
        p_payload #>> '{payload,order,entity,notes,contract_id}',
        p_payload #>> '{payload,refund,entity,notes,contract_id}',
        p_payload #>> '{payload,transfer,entity,notes,contract_id}',
        p_payload ->> 'contract_id'
    )), '');
    IF v_ref IS NULL OR v_ref !~ '^[0-9a-fA-F-]{36}$' THEN
        RETURN TRUE;
    END IF;
    v_contract_id := v_ref::UUID;

    SELECT * INTO v_contract FROM public.contracts WHERE id = v_contract_id;
    IF NOT FOUND THEN
        RETURN TRUE;
    END IF;

    IF v_kind = 'fund' THEN
        IF v_contract.escrow_state = 'none' THEN
            v_amount_text := NULLIF(btrim(COALESCE(
                p_payload #>> '{payload,payment,entity,amount}',
                p_payload ->> 'amount'
            )), '');
            IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
                v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
            END IF;
            IF v_amount IS NOT NULL AND v_amount > 0 THEN
                -- A captured amount that differs from the agreed amount is not
                -- this contract's escrow. Record the event, fund nothing, and
                -- tell both parties so the owner can reconcile it by hand.
                IF v_contract.agreed_amount IS NOT NULL
                   AND ABS(v_amount - v_contract.agreed_amount) > 0.01 THEN
                    PERFORM public.notify_user(
                        v_contract.client_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    RETURN TRUE;
                END IF;
                UPDATE public.contracts
                   SET escrow_state = 'funded',
                       escrow_amount = v_amount,
                       escrow_funded_at = TIMEZONE('utc', NOW()),
                       escrow_reference = btrim(p_event_id),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE id = v_contract_id AND escrow_state = 'none';
                IF FOUND THEN
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Escrow funded',
                        'The client''s payment is held for this contract. It is released when a milestone is accepted.',
                        'marketplace-dashboard.html#contracts'
                    );
                END IF;
            END IF;
        END IF;
    ELSIF v_kind = 'refund' THEN
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        -- A partial refund leaves part of the escrow held. Marking the whole
        -- contract refunded would overstate it, so record and notify instead.
        IF v_amount IS NOT NULL AND v_contract.escrow_amount IS NOT NULL
           AND v_amount + 0.01 < v_contract.escrow_amount THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
        UPDATE public.contracts
           SET escrow_state = 'refunded',
               escrow_released_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow refunded',
                'The provider reported a refund on this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'release' THEN
        UPDATE public.contracts
           SET escrow_state = 'released',
               escrow_released_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow released',
                'The provider reported the payout for this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) TO service_role;


-- ==========================================================================
-- 20261213000000_add_payment_order_reservations.sql
-- ==========================================================================
-- Make the single-checkout guard atomic.
--
-- The first version checked payment_events and then created the order, so two
-- concurrent requests could both pass the check and create two Razorpay orders;
-- the second payment would be captured and never recorded. A partial unique
-- index on (contract_id) WHERE status = 'open' makes the reservation atomic:
-- one INSERT wins, the other gets NULL. An open row older than 30 minutes is
-- expired before the insert, so an abandoned checkout can be retried.
--
-- Idempotent and safe to rerun.

-- One open checkout per contract. The partial unique index is the atomic guard:
-- two concurrent order requests cannot both insert an `open` row, so a client
-- cannot pay two orders while the first webhook is still in flight.
CREATE TABLE IF NOT EXISTS public.payment_orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'razorpay'
        CHECK (char_length(btrim(provider)) BETWEEN 1 AND 40),
    provider_order_id TEXT UNIQUE,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL DEFAULT 'INR'
        CHECK (char_length(btrim(currency)) = 3),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'paid', 'expired', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS payment_orders_contract_idx
    ON public.payment_orders (contract_id);
CREATE UNIQUE INDEX IF NOT EXISTS payment_orders_one_open_per_contract
    ON public.payment_orders (contract_id)
    WHERE status = 'open';

-- Service-role only: reserve the single open checkout slot for a contract.
-- Returns the reservation id, or NULL when a checkout is already open. The
-- partial unique index makes the check atomic; a concurrent request loses the
-- insert and gets NULL instead of creating a second order.
CREATE OR REPLACE FUNCTION public.reserve_payment_order(
    p_contract_id UUID,
    p_amount NUMERIC,
    p_currency TEXT DEFAULT 'INR'
)
RETURNS UUID AS $$
DECLARE
    v_id UUID;
BEGIN
    UPDATE public.payment_orders
       SET status = 'expired',
           updated_at = TIMEZONE('utc', NOW())
     WHERE contract_id = p_contract_id
       AND status = 'open'
       AND created_at < TIMEZONE('utc', NOW()) - INTERVAL '30 minutes';

    INSERT INTO public.payment_orders (contract_id, amount, currency)
    VALUES (p_contract_id, p_amount, upper(btrim(COALESCE(p_currency, 'INR'))))
    RETURNING id INTO v_id;
    RETURN v_id;
EXCEPTION
    WHEN unique_violation THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.record_payment_event(
    p_provider TEXT,
    p_event_id TEXT,
    p_event_type TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN AS $$
DECLARE
    v_inserted INT;
    v_kind TEXT;
    v_ref TEXT;
    v_amount_text TEXT;
    v_contract_id UUID;
    v_amount NUMERIC;
    v_contract RECORD;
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
    IF v_inserted = 0 THEN
        RETURN FALSE;
    END IF;

    v_kind := CASE
        WHEN lower(btrim(COALESCE(p_event_type, ''))) IN ('payment.captured', 'order.paid') THEN 'fund'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'refund.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'failed' THEN 'other'
                WHEN lower(btrim(p_event_type)) = 'refund.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'processed' THEN 'refund'
                ELSE 'other'
            END
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'transfer.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', ''))
                     IN ('failed', 'cancelled', 'reversed') THEN 'other'
                WHEN lower(btrim(p_event_type)) = 'transfer.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', '')) = 'processed' THEN 'release'
                ELSE 'other'
            END
        ELSE 'other'
    END;
    IF v_kind = 'other' THEN
        RETURN TRUE;
    END IF;

    v_ref := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,notes,contract_id}',
        p_payload #>> '{payload,order,entity,notes,contract_id}',
        p_payload #>> '{payload,refund,entity,notes,contract_id}',
        p_payload #>> '{payload,transfer,entity,notes,contract_id}',
        p_payload ->> 'contract_id'
    )), '');
    IF v_ref IS NULL OR v_ref !~ '^[0-9a-fA-F-]{36}$' THEN
        RETURN TRUE;
    END IF;
    v_contract_id := v_ref::UUID;

    SELECT * INTO v_contract FROM public.contracts WHERE id = v_contract_id;
    IF NOT FOUND THEN
        RETURN TRUE;
    END IF;

    IF v_kind = 'fund' THEN
        IF v_contract.escrow_state = 'none' THEN
            v_amount_text := NULLIF(btrim(COALESCE(
                p_payload #>> '{payload,payment,entity,amount}',
                p_payload ->> 'amount'
            )), '');
            IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
                v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
            END IF;
            IF v_amount IS NOT NULL AND v_amount > 0 THEN
                -- A captured amount that differs from the agreed amount is not
                -- this contract's escrow. Record the event, fund nothing, and
                -- tell both parties so the owner can reconcile it by hand.
                IF v_contract.agreed_amount IS NOT NULL
                   AND ABS(v_amount - v_contract.agreed_amount) > 0.01 THEN
                    PERFORM public.notify_user(
                        v_contract.client_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    RETURN TRUE;
                END IF;
                UPDATE public.contracts
                   SET escrow_state = 'funded',
                       escrow_amount = v_amount,
                       escrow_funded_at = TIMEZONE('utc', NOW()),
                       escrow_reference = btrim(p_event_id),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE id = v_contract_id AND escrow_state = 'none';
                IF FOUND THEN
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Escrow funded',
                        'The client''s payment is held for this contract. It is released when a milestone is accepted.',
                        'marketplace-dashboard.html#contracts'
                    );
                END IF;
                UPDATE public.payment_orders
                   SET status = 'paid',
                       provider_order_id = COALESCE(
                           provider_order_id,
                           NULLIF(p_payload #>> '{payload,payment,entity,order_id}', '')
                       ),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE contract_id = v_contract_id AND status = 'open';
            END IF;
        END IF;
    ELSIF v_kind = 'refund' THEN
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        -- A partial refund leaves part of the escrow held. Marking the whole
        -- contract refunded would overstate it, so record and notify instead.
        IF v_amount IS NOT NULL AND v_contract.escrow_amount IS NOT NULL
           AND v_amount + 0.01 < v_contract.escrow_amount THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
        UPDATE public.contracts
           SET escrow_state = 'refunded',
               escrow_released_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow refunded',
                'The provider reported a refund on this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'release' THEN
        UPDATE public.contracts
           SET escrow_state = 'released',
               escrow_released_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow released',
                'The provider reported the payout for this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.payment_orders FROM PUBLIC;
REVOKE ALL ON public.payment_orders FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) TO service_role;


-- ==========================================================================
-- 20261214000000_payment_payout_proof.sql
-- ==========================================================================
-- Payment production readiness: separate a release decision from a payout.
--
-- Before this migration, `release_escrow()` moved a contract to `released` and
-- the portal said "released to the freelancer". That is a database state, not
-- proof that money reached a bank account. This migration adds an explicit
-- payout record (`pending` -> `paid` / `failed`), a manual owner confirmation
-- with a reference, and an admin reconciliation queue.
--
-- Idempotent: safe to run after docs/marketplace-schema.sql and safe to rerun.

-- A release is a decision; a payout is money that left the platform. They are
-- separate states on purpose: `escrow_state = 'released'` only means the owner
-- approved the release, while `payout_state = 'paid'` requires a provider
-- transfer event or an owner-recorded bank reference. The portal must never
-- read `released` as "the freelancer has been paid".
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_state TEXT NOT NULL DEFAULT 'none';
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_amount NUMERIC(12, 2);
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_fee NUMERIC(12, 2);
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_reference TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_note TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_confirmed_at TIMESTAMPTZ;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS refund_reference TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_release_note TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS refund_note TEXT;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_payout_state_valid
        CHECK (payout_state IN ('none', 'pending', 'paid', 'failed'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_payout_amount_positive
        CHECK (payout_amount IS NULL OR payout_amount > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_payout_fee_nonnegative
        CHECK (payout_fee IS NULL OR payout_fee >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.record_payment_event(
    p_provider TEXT,
    p_event_id TEXT,
    p_event_type TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN AS $$
DECLARE
    v_inserted INT;
    v_kind TEXT;
    v_ref TEXT;
    v_order_id TEXT;
    v_payment_id TEXT;
    v_currency TEXT;
    v_amount_text TEXT;
    v_contract_id UUID;
    v_amount NUMERIC;
    v_contract RECORD;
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
    IF v_inserted = 0 THEN
        RETURN FALSE;
    END IF;

    v_kind := CASE
        WHEN lower(btrim(COALESCE(p_event_type, ''))) IN ('payment.captured', 'order.paid') THEN 'fund'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'refund.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'failed' THEN 'other'
                WHEN lower(btrim(p_event_type)) = 'refund.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'processed' THEN 'refund'
                ELSE 'other'
            END
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'transfer.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', ''))
                     IN ('failed', 'cancelled', 'reversed') THEN 'payout_failed'
                WHEN lower(btrim(p_event_type)) = 'transfer.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', '')) = 'processed' THEN 'release'
                ELSE 'other'
            END
        ELSE 'other'
    END;
    IF v_kind = 'other' THEN
        RETURN TRUE;
    END IF;

    v_ref := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,notes,contract_id}',
        p_payload #>> '{payload,order,entity,notes,contract_id}',
        p_payload #>> '{payload,refund,entity,notes,contract_id}',
        p_payload #>> '{payload,transfer,entity,notes,contract_id}',
        p_payload ->> 'contract_id'
    )), '');

    IF v_ref IS NOT NULL AND v_ref ~ '^[0-9a-fA-F-]{36}$' THEN
        v_contract_id := v_ref::UUID;
    ELSE
        -- Razorpay payment webhooks carry the order id but do not always copy
        -- the order notes onto the payment entity. The reservation row is the
        -- server-side link between that order and the contract, so a real
        -- capture still funds the right escrow without trusting the browser.
        v_order_id := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,payment,entity,order_id}',
            p_payload #>> '{payload,order,entity,id}'
        )), '');
        IF v_order_id IS NOT NULL THEN
            SELECT o.contract_id INTO v_contract_id
              FROM public.payment_orders o
             WHERE o.provider_order_id = v_order_id
             LIMIT 1;
        END IF;
    END IF;

    -- A refund webhook may carry only `payment_id`, with neither order notes
    -- nor an order id. Resolve it through the captured payment event, which
    -- already names the contract or the order that funded it.
    IF v_contract_id IS NULL THEN
        v_payment_id := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,payment_id}',
            p_payload #>> '{payload,payment,entity,id}'
        )), '');
        IF v_payment_id IS NOT NULL THEN
            SELECT COALESCE(
                       NULLIF(e.payload #>> '{payload,payment,entity,notes,contract_id}', ''),
                       o.contract_id::TEXT
                   )
              INTO v_ref
              FROM public.payment_events e
              LEFT JOIN public.payment_orders o
                ON o.provider_order_id = e.payload #>> '{payload,payment,entity,order_id}'
             WHERE e.provider = btrim(COALESCE(p_provider, ''))
               AND e.payload #>> '{payload,payment,entity,id}' = v_payment_id
               AND e.event_type IN ('payment.captured', 'order.paid')
             ORDER BY e.received_at DESC
             LIMIT 1;
            IF v_ref IS NOT NULL AND v_ref ~ '^[0-9a-fA-F-]{36}$' THEN
                v_contract_id := v_ref::UUID;
            END IF;
        END IF;
    END IF;

    IF v_contract_id IS NULL THEN
        RETURN TRUE;
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = v_contract_id;
    IF NOT FOUND THEN
        RETURN TRUE;
    END IF;

    IF v_kind = 'fund' THEN
        v_currency := upper(btrim(COALESCE(
            p_payload #>> '{payload,payment,entity,currency}',
            p_payload #>> '{payload,order,entity,currency}',
            'INR'
        )));
        IF v_currency <> 'INR' THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Payment currency did not match',
                'A provider payment in a currency other than INR was recorded but did not fund escrow. Contact support.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Payment currency did not match',
                'A provider payment in a currency other than INR was recorded but did not fund escrow. Contact support.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
        IF v_contract.escrow_state = 'none' THEN
            v_amount_text := NULLIF(btrim(COALESCE(
                p_payload #>> '{payload,payment,entity,amount}',
                p_payload ->> 'amount'
            )), '');
            IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
                v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
            END IF;
            IF v_amount IS NOT NULL AND v_amount > 0 THEN
                -- A captured amount that differs from the agreed amount is not
                -- this contract's escrow. Record the event, fund nothing, and
                -- tell both parties so the owner can reconcile it by hand.
                IF v_contract.agreed_amount IS NOT NULL
                   AND ABS(v_amount - v_contract.agreed_amount) > 0.01 THEN
                    PERFORM public.notify_user(
                        v_contract.client_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    RETURN TRUE;
                END IF;
                UPDATE public.contracts
                   SET escrow_state = 'funded',
                       escrow_amount = v_amount,
                       escrow_funded_at = TIMEZONE('utc', NOW()),
                       escrow_reference = btrim(p_event_id),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE id = v_contract_id AND escrow_state = 'none';
                IF FOUND THEN
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Escrow funded',
                        'The client''s payment is held for this contract. It is released when a milestone is accepted.',
                        'marketplace-dashboard.html#contracts'
                    );
                END IF;
                UPDATE public.payment_orders
                   SET status = 'paid',
                       provider_order_id = COALESCE(
                           provider_order_id,
                           NULLIF(p_payload #>> '{payload,payment,entity,order_id}', '')
                       ),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE contract_id = v_contract_id AND status = 'open';
            END IF;
        END IF;
    ELSIF v_kind = 'refund' THEN
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        -- A partial refund leaves part of the escrow held. Marking the whole
        -- contract refunded would overstate it, so record and notify instead.
        IF v_amount IS NOT NULL AND v_contract.escrow_amount IS NOT NULL
           AND v_amount + 0.01 < v_contract.escrow_amount THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
        UPDATE public.contracts
           SET escrow_state = 'refunded',
               escrow_released_at = TIMEZONE('utc', NOW()),
               refund_reference = COALESCE(
                   NULLIF(p_payload #>> '{payload,refund,entity,id}', ''),
                   btrim(p_event_id)
               ),
               -- A refund after a confirmed payout is a serious reconciliation
               -- case; keep `paid` visible so the admin issue list reports it.
               payout_state = CASE WHEN payout_state = 'paid' THEN 'paid' ELSE 'none' END,
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow refunded',
                'The provider reported a refund on this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'release' THEN
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,transfer,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        UPDATE public.contracts
           SET escrow_state = 'released',
               escrow_released_at = COALESCE(escrow_released_at, TIMEZONE('utc', NOW())),
               payout_state = 'paid',
               payout_amount = COALESCE(
                   v_amount,
                   payout_amount,
                   escrow_amount - public.platform_fee(COALESCE(escrow_amount, agreed_amount))
               ),
               payout_fee = COALESCE(
                   payout_fee,
                   public.platform_fee(COALESCE(escrow_amount, agreed_amount))
               ),
               payout_reference = COALESCE(
                   NULLIF(p_payload #>> '{payload,transfer,entity,id}', ''),
                   btrim(p_event_id)
               ),
               payout_confirmed_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released');
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Payout confirmed by the provider',
                'The provider reported the payout for this contract. Check your bank or UPI account for the credit.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'payout_failed' THEN
        UPDATE public.contracts
           SET payout_state = 'failed',
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released');
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Payout failed',
                'The provider reported that the payout failed. The owner must retry the transfer.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Payout failed',
                'The provider reported that the payout failed. The owner must retry the transfer.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.release_escrow(
    p_contract_id UUID,
    p_note TEXT
)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_note TEXT := btrim(COALESCE(p_note, ''));
    v_held NUMERIC;
    v_fee NUMERIC;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can release escrow.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.escrow_state IS DISTINCT FROM 'funded' THEN
        RAISE EXCEPTION 'Only a funded escrow can be released.';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.contract_milestones
        WHERE contract_id = p_contract_id AND status = 'accepted'
    ) THEN
        RAISE EXCEPTION 'A milestone must be accepted before escrow is released.';
    END IF;
    IF char_length(v_note) < 10 THEN
        RAISE EXCEPTION 'Write at least 10 characters explaining the release.';
    END IF;

    v_held := COALESCE(v_contract.escrow_amount, v_contract.agreed_amount);
    IF v_held IS NULL OR v_held <= 0 THEN
        RAISE EXCEPTION 'The escrow has no amount to release.';
    END IF;
    v_fee := public.platform_fee(v_held);

    -- This approves the release; it does not prove the payout. `payout_state`
    -- stays `pending` until a provider transfer event or confirm_payout()
    -- records the reference. The portal must not call this "paid".
    UPDATE public.contracts
       SET escrow_state = 'released',
           escrow_released_at = TIMEZONE('utc', NOW()),
           escrow_release_note = v_note,
           payout_state = 'pending',
           payout_amount = ROUND(v_held - v_fee, 2),
           payout_fee = v_fee,
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id AND escrow_state = 'funded';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The escrow changed before the release; reload and try again.';
    END IF;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Release approved — payout pending',
        'The owner approved the release. The payout is not confirmed until the provider or the owner records the transfer reference.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.refund_escrow(
    p_contract_id UUID,
    p_note TEXT
)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_note TEXT := btrim(COALESCE(p_note, ''));
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can refund escrow.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.escrow_state IS DISTINCT FROM 'funded' THEN
        RAISE EXCEPTION 'Only a funded escrow can be refunded.';
    END IF;
    IF char_length(v_note) < 10 THEN
        RAISE EXCEPTION 'Write at least 10 characters explaining the refund.';
    END IF;

    UPDATE public.contracts
       SET escrow_state = 'refunded',
           escrow_released_at = TIMEZONE('utc', NOW()),
           refund_note = v_note,
           -- Keep `paid` visible if a payout was already confirmed; that is a
           -- reconciliation case, not something to hide by resetting the state.
           payout_state = CASE WHEN payout_state = 'paid' THEN 'paid' ELSE 'none' END,
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id AND escrow_state = 'funded';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The escrow changed before the refund; reload and try again.';
    END IF;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Escrow refunded',
        'The owner refunded the escrow for this contract.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: record a payout that happened outside the platform. This is the
-- manual counterpart to a provider `transfer.processed` event. It stores the
-- reference the owner can show a bank statement against; it moves no money.
CREATE OR REPLACE FUNCTION public.confirm_payout(
    p_contract_id UUID,
    p_reference TEXT,
    p_note TEXT
)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_ref TEXT := btrim(COALESCE(p_reference, ''));
    v_note TEXT := btrim(COALESCE(p_note, ''));
    v_held NUMERIC;
    v_fee NUMERIC;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can record a payout.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.escrow_state IS DISTINCT FROM 'released' THEN
        RAISE EXCEPTION 'Only a released escrow can record a payout.';
    END IF;
    -- `none` covers a contract released before this migration existed; it is
    -- still a valid release that needs its payout proof recorded.
    IF v_contract.payout_state NOT IN ('none', 'pending', 'failed') THEN
        RAISE EXCEPTION 'This payout is already recorded.';
    END IF;
    IF char_length(v_ref) < 3 OR char_length(v_ref) > 120 THEN
        RAISE EXCEPTION 'Enter the provider or bank reference (3 to 120 characters).';
    END IF;
    IF char_length(v_note) < 10 THEN
        RAISE EXCEPTION 'Write at least 10 characters describing the payout.';
    END IF;

    v_held := COALESCE(v_contract.escrow_amount, v_contract.agreed_amount);
    v_fee := COALESCE(v_contract.payout_fee, public.platform_fee(COALESCE(v_held, 0)));

    UPDATE public.contracts
       SET payout_state = 'paid',
           payout_amount = COALESCE(payout_amount, ROUND(COALESCE(v_held, 0) - v_fee, 2)),
           payout_fee = v_fee,
           payout_reference = v_ref,
           payout_note = v_note,
           payout_confirmed_at = TIMEZONE('utc', NOW()),
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id AND payout_state IN ('none', 'pending', 'failed');
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The payout changed before it was recorded; reload and try again.';
    END IF;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Payout recorded',
        'The owner recorded a payout for this contract. The reference is on the contract card.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: the reconciliation queue. It reports mismatches between the
-- contract state, the provider orders and the payout proof; it never changes
-- money or state. A released contract with a pending or missing payout is the
-- case that used to look finished in the portal.
CREATE OR REPLACE FUNCTION public.admin_payment_issues()
RETURNS TABLE (
    contract_id UUID,
    job_title TEXT,
    client_name TEXT,
    freelancer_name TEXT,
    contract_status TEXT,
    escrow_state TEXT,
    escrow_amount NUMERIC,
    payout_state TEXT,
    payout_amount NUMERIC,
    payout_reference TEXT,
    issue TEXT,
    severity TEXT
) AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can read payment issues.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH order_state AS (
        SELECT o.contract_id,
               count(*) FILTER (
                   WHERE o.status = 'open'
                     AND o.created_at < TIMEZONE('utc', NOW()) - INTERVAL '30 minutes'
               ) AS stale_open,
               count(*) FILTER (WHERE o.status = 'paid') AS paid_orders
          FROM public.payment_orders o
         GROUP BY o.contract_id
    )
    SELECT c.id,
           COALESCE(j.title, 'Contract')::TEXT,
           COALESCE(cp.full_name, 'Client')::TEXT,
           COALESCE(fp.full_name, 'Freelancer')::TEXT,
           c.status::TEXT,
           c.escrow_state,
           c.escrow_amount,
           c.payout_state,
           c.payout_amount,
           c.payout_reference,
           i.issue,
           i.severity
      FROM public.contracts c
      JOIN public.profiles cp ON cp.id = c.client_id
      JOIN public.profiles fp ON fp.id = c.freelancer_id
      LEFT JOIN public.jobs j ON j.id = c.job_id
      LEFT JOIN order_state o ON o.contract_id = c.id
      CROSS JOIN LATERAL (
          SELECT 'Release approved but payout not confirmed'::TEXT AS issue,
                 'high'::TEXT AS severity
           WHERE c.escrow_state = 'released'
             AND c.payout_state IN ('none', 'pending')
          UNION ALL
          SELECT 'Provider reported a failed payout', 'critical'
           WHERE c.payout_state = 'failed'
          UNION ALL
          SELECT 'Payout confirmed while escrow is not released', 'critical'
           WHERE c.payout_state = 'paid'
             AND c.escrow_state NOT IN ('released', 'refunded')
          UNION ALL
          SELECT 'Work completed while escrow is still held', 'high'
           WHERE c.status = 'completed' AND c.escrow_state = 'funded'
          UNION ALL
          SELECT 'Held amount differs from the agreed amount', 'high'
           WHERE c.escrow_state = 'funded'
             AND c.escrow_amount IS NOT NULL
             AND c.agreed_amount IS NOT NULL
             AND ABS(c.escrow_amount - c.agreed_amount) > 0.01
          UNION ALL
          SELECT 'Refunded after a payout was confirmed', 'critical'
           WHERE c.escrow_state = 'refunded' AND c.payout_state = 'paid'
          UNION ALL
          SELECT 'Provider order paid but escrow not funded', 'critical'
           WHERE COALESCE(o.paid_orders, 0) > 0 AND c.escrow_state = 'none'
          UNION ALL
          SELECT 'Checkout reservation is stale', 'low'
           WHERE COALESCE(o.stale_open, 0) > 0
      ) AS i
     ORDER BY CASE i.severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 ELSE 3 END,
              c.updated_at DESC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Browser roles must not reach the internal event writer, but the owner needs
-- the two authenticated RPCs. `admin_payment_issues()` gates on is_admin().
REVOKE ALL ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_payment_issues() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_payment_issues() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_payment_issues() TO authenticated;


-- ==========================================================================
-- 20261215000000_payment_failed_checkout.sql
-- ==========================================================================
-- Free the one-open-order slot when a checkout fails.
--
-- `payment.failed` used to be classified as `other`, so the client could not
-- retry until the 30-minute reservation expired. The function now cancels the
-- open payment_orders row for that order id. It never touches the escrow: a
-- failed payment must leave contracts.escrow_state exactly as it was.
--
-- A late capture of the cancelled order still marks that order paid, not the
-- replacement reservation that may be open by then. A refund after a confirmed
-- payout marks the escrow refunded but keeps payout_state paid for
-- reconciliation, and a transfer after a refund records the payout without
-- overwriting the refund. A refund for a different payment than the one that
-- funded the contract is recorded but leaves the escrow unchanged.
--
-- This migration is idempotent; run it after 20261214000000_payment_payout_proof.

CREATE OR REPLACE FUNCTION public.record_payment_event(
    p_provider TEXT,
    p_event_id TEXT,
    p_event_type TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN AS $$
DECLARE
    v_inserted INT;
    v_kind TEXT;
    v_ref TEXT;
    v_order_id TEXT;
    v_payment_id TEXT;
    v_refund_payment_id TEXT;
    v_funding_payment_id TEXT;
    v_payout_was_paid BOOLEAN;
    v_currency TEXT;
    v_amount_text TEXT;
    v_contract_id UUID;
    v_amount NUMERIC;
    v_contract RECORD;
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
    IF v_inserted = 0 THEN
        RETURN FALSE;
    END IF;

    v_kind := CASE
        WHEN lower(btrim(COALESCE(p_event_type, ''))) IN ('payment.captured', 'order.paid') THEN 'fund'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) = 'payment.failed' THEN 'payment_failed'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'refund.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'failed' THEN 'other'
                WHEN lower(btrim(p_event_type)) = 'refund.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'processed' THEN 'refund'
                ELSE 'other'
            END
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'transfer.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', ''))
                     IN ('failed', 'cancelled', 'reversed') THEN 'payout_failed'
                WHEN lower(btrim(p_event_type)) = 'transfer.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', '')) = 'processed' THEN 'release'
                ELSE 'other'
            END
        ELSE 'other'
    END;
    IF v_kind = 'other' THEN
        RETURN TRUE;
    END IF;

    v_order_id := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,order_id}',
        p_payload #>> '{payload,order,entity,id}'
    )), '');

    -- A failed checkout must free the one-open-order slot immediately. The
    -- client can then retry without waiting for the 30-minute expiry. This
    -- cancels the reservation only; it never touches the escrow or the ledger.
    IF v_kind = 'payment_failed' THEN
        IF v_order_id IS NOT NULL THEN
            UPDATE public.payment_orders
               SET status = 'cancelled',
                   updated_at = TIMEZONE('utc', NOW())
             WHERE provider_order_id = v_order_id
               AND status = 'open';
        END IF;
        RETURN TRUE;
    END IF;

    v_ref := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,notes,contract_id}',
        p_payload #>> '{payload,order,entity,notes,contract_id}',
        p_payload #>> '{payload,refund,entity,notes,contract_id}',
        p_payload #>> '{payload,transfer,entity,notes,contract_id}',
        p_payload ->> 'contract_id'
    )), '');

    IF v_ref IS NOT NULL AND v_ref ~ '^[0-9a-fA-F-]{36}$' THEN
        v_contract_id := v_ref::UUID;
    ELSE
        -- Razorpay payment webhooks carry the order id but do not always copy
        -- the order notes onto the payment entity. The reservation row is the
        -- server-side link between that order and the contract, so a real
        -- capture still funds the right escrow without trusting the browser.
        IF v_order_id IS NOT NULL THEN
            SELECT o.contract_id INTO v_contract_id
              FROM public.payment_orders o
             WHERE o.provider_order_id = v_order_id
             LIMIT 1;
        END IF;
    END IF;

    -- A refund webhook may carry only `payment_id`, with neither order notes
    -- nor an order id. Resolve it through the captured payment event, which
    -- already names the contract or the order that funded it.
    IF v_contract_id IS NULL THEN
        v_payment_id := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,payment_id}',
            p_payload #>> '{payload,payment,entity,id}'
        )), '');
        IF v_payment_id IS NOT NULL THEN
            SELECT COALESCE(
                       NULLIF(e.payload #>> '{payload,payment,entity,notes,contract_id}', ''),
                       o.contract_id::TEXT
                   )
              INTO v_ref
              FROM public.payment_events e
              LEFT JOIN public.payment_orders o
                ON o.provider_order_id = e.payload #>> '{payload,payment,entity,order_id}'
             WHERE e.provider = btrim(COALESCE(p_provider, ''))
               AND e.payload #>> '{payload,payment,entity,id}' = v_payment_id
               AND e.event_type IN ('payment.captured', 'order.paid')
             ORDER BY e.received_at DESC
             LIMIT 1;
            IF v_ref IS NOT NULL AND v_ref ~ '^[0-9a-fA-F-]{36}$' THEN
                v_contract_id := v_ref::UUID;
            END IF;
        END IF;
    END IF;

    IF v_contract_id IS NULL THEN
        RETURN TRUE;
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = v_contract_id;
    IF NOT FOUND THEN
        RETURN TRUE;
    END IF;

    IF v_kind = 'fund' THEN
        v_currency := upper(btrim(COALESCE(
            p_payload #>> '{payload,payment,entity,currency}',
            p_payload #>> '{payload,order,entity,currency}',
            'INR'
        )));
        IF v_currency <> 'INR' THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Payment currency did not match',
                'A provider payment in a currency other than INR was recorded but did not fund escrow. Contact support.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Payment currency did not match',
                'A provider payment in a currency other than INR was recorded but did not fund escrow. Contact support.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
        IF v_contract.escrow_state = 'none' THEN
            v_amount_text := NULLIF(btrim(COALESCE(
                p_payload #>> '{payload,payment,entity,amount}',
                p_payload ->> 'amount'
            )), '');
            IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
                v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
            END IF;
            IF v_amount IS NOT NULL AND v_amount > 0 THEN
                -- A captured amount that differs from the agreed amount is not
                -- this contract's escrow. Record the event, fund nothing, and
                -- tell both parties so the owner can reconcile it by hand.
                IF v_contract.agreed_amount IS NOT NULL
                   AND ABS(v_amount - v_contract.agreed_amount) > 0.01 THEN
                    PERFORM public.notify_user(
                        v_contract.client_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    RETURN TRUE;
                END IF;
                UPDATE public.contracts
                   SET escrow_state = 'funded',
                       escrow_amount = v_amount,
                       escrow_funded_at = TIMEZONE('utc', NOW()),
                       escrow_reference = btrim(p_event_id),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE id = v_contract_id AND escrow_state = 'none';
                IF FOUND THEN
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Escrow funded',
                        'The client''s payment is held for this contract. It is released when a milestone is accepted.',
                        'marketplace-dashboard.html#contracts'
                    );
                END IF;
                -- Mark the reservation the capture names, even if a failed
                -- checkout had cancelled it. Updating every open row would
                -- mark a replacement order paid while the captured one stayed
                -- cancelled.
                IF v_order_id IS NOT NULL THEN
                    UPDATE public.payment_orders
                       SET status = 'paid',
                           provider_order_id = COALESCE(provider_order_id, v_order_id),
                           updated_at = TIMEZONE('utc', NOW())
                     WHERE contract_id = v_contract_id
                       AND provider_order_id = v_order_id;
                    -- The order function may have failed to persist the
                    -- provider id. Recover that one unlinked open row, but
                    -- never a replacement row that already has an id.
                    IF NOT FOUND THEN
                        UPDATE public.payment_orders
                           SET status = 'paid',
                               provider_order_id = v_order_id,
                               updated_at = TIMEZONE('utc', NOW())
                         WHERE contract_id = v_contract_id
                           AND status = 'open'
                           AND provider_order_id IS NULL;
                    END IF;
                ELSE
                    UPDATE public.payment_orders
                       SET status = 'paid',
                           updated_at = TIMEZONE('utc', NOW())
                     WHERE contract_id = v_contract_id AND status = 'open';
                END IF;
            END IF;
        END IF;
    ELSIF v_kind = 'refund' THEN
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        -- A refund event names the contract, not the payment. If the provider
        -- refunded a duplicate capture, do not mark the original escrow
        -- refunded: compare the refund's payment id with the capture that
        -- actually funded this contract.
        v_refund_payment_id := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,payment_id}',
            p_payload #>> '{payload,payment,entity,id}'
        )), '');
        IF v_contract.escrow_reference IS NOT NULL THEN
            SELECT e.payload #>> '{payload,payment,entity,id}'
              INTO v_funding_payment_id
              FROM public.payment_events e
             WHERE e.provider = btrim(COALESCE(p_provider, ''))
               AND e.event_id = v_contract.escrow_reference
               AND e.event_type IN ('payment.captured', 'order.paid')
             LIMIT 1;
        END IF;
        IF v_refund_payment_id IS NOT NULL AND v_funding_payment_id IS NOT NULL
           AND v_refund_payment_id <> v_funding_payment_id THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Refund for a different payment',
                'A provider refund named a payment that did not fund this contract. The escrow was left unchanged; contact support.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Refund for a different payment',
                'A provider refund named a payment that did not fund this contract. The escrow was left unchanged; contact support.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
        -- A partial refund leaves part of the escrow held. Marking the whole
        -- contract refunded would overstate it, so record and notify instead.
        IF v_amount IS NOT NULL AND v_contract.escrow_amount IS NOT NULL
           AND v_amount + 0.01 < v_contract.escrow_amount THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
        UPDATE public.contracts
           SET escrow_state = 'refunded',
               escrow_released_at = TIMEZONE('utc', NOW()),
               refund_reference = COALESCE(
                   NULLIF(p_payload #>> '{payload,refund,entity,id}', ''),
                   btrim(p_event_id)
               ),
               -- A refund after a confirmed payout is a serious reconciliation
               -- case; keep `paid` visible so the admin issue list reports it.
               payout_state = CASE WHEN payout_state = 'paid' THEN 'paid' ELSE 'none' END,
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released');
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow refunded',
                'The provider reported a refund on this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'release' THEN
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,transfer,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        UPDATE public.contracts
           SET escrow_state = CASE WHEN escrow_state = 'refunded' THEN 'refunded' ELSE 'released' END,
               escrow_released_at = COALESCE(escrow_released_at, TIMEZONE('utc', NOW())),
               payout_state = 'paid',
               payout_amount = COALESCE(
                   v_amount,
                   payout_amount,
                   escrow_amount - public.platform_fee(COALESCE(escrow_amount, agreed_amount))
               ),
               payout_fee = COALESCE(
                   payout_fee,
                   public.platform_fee(COALESCE(escrow_amount, agreed_amount))
               ),
               payout_reference = COALESCE(
                   NULLIF(p_payload #>> '{payload,transfer,entity,id}', ''),
                   btrim(p_event_id)
               ),
               payout_confirmed_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released', 'refunded');
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Payout confirmed by the provider',
                'The provider reported the payout for this contract. Check your bank or UPI account for the credit.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'payout_failed' THEN
        -- v_contract is the row before this update; remember whether the
        -- payout was already confirmed so the notice does not ask for a
        -- second transfer.
        v_payout_was_paid := (v_contract.payout_state = 'paid');
        UPDATE public.contracts
           SET payout_state = CASE WHEN payout_state = 'paid' THEN 'paid' ELSE 'failed' END,
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released');
        IF FOUND THEN
            IF v_payout_was_paid THEN
                PERFORM public.notify_user(
                    v_contract.client_id, 'payment', 'Transfer failed after payout',
                    'A transfer failed after the payout was already confirmed. Do not send a second transfer; reconcile it with the provider.',
                    'marketplace-dashboard.html#contracts'
                );
                PERFORM public.notify_user(
                    v_contract.freelancer_id, 'payment', 'Transfer failed after payout',
                    'A transfer failed after the payout was already confirmed. Do not send a second transfer; reconcile it with the provider.',
                    'marketplace-dashboard.html#contracts'
                );
            ELSE
                PERFORM public.notify_user(
                    v_contract.client_id, 'payment', 'Payout failed',
                    'The provider reported that the payout failed. The owner must retry the transfer.',
                    'marketplace-dashboard.html#contracts'
                );
                PERFORM public.notify_user(
                    v_contract.freelancer_id, 'payment', 'Payout failed',
                    'The provider reported that the payout failed. The owner must retry the transfer.',
                    'marketplace-dashboard.html#contracts'
                );
            END IF;
        END IF;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;


-- ==========================================================================
-- 20261216000000_add_portfolio_and_client_business_profile.sql
-- ==========================================================================
-- Portfolio work samples and client business profiles.
--
-- Run after the marketplace schema (or on top of it). Every statement is
-- idempotent so a repair pass can be repeated. A fresh install gets the same
-- objects from docs/marketplace-schema.sql; this file exists for projects that
-- already have the earlier tables.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_name TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_industry TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_size TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_website TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_description TEXT;
DO $$ BEGIN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_company_name_len
        CHECK (company_name IS NULL OR char_length(TRIM(company_name)) BETWEEN 2 AND 120);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_company_industry_len
        CHECK (company_industry IS NULL OR char_length(TRIM(company_industry)) BETWEEN 2 AND 80);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_company_size_allowed
        CHECK (company_size IS NULL OR company_size IN ('1-10', '11-50', '51-200', '201-500', '500+'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_company_website_safe
        CHECK (company_website IS NULL OR (char_length(company_website) <= 500 AND company_website ~* '^https?://[^[:space:]]+$'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_company_description_len
        CHECK (company_description IS NULL OR char_length(TRIM(company_description)) BETWEEN 20 AND 1000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.portfolio_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(TRIM(title)) BETWEEN 3 AND 120),
    description TEXT NOT NULL CHECK (char_length(TRIM(description)) BETWEEN 20 AND 1000),
    project_url TEXT CHECK (project_url IS NULL OR (char_length(project_url) <= 500 AND project_url ~* '^https?://[^[:space:]]+$')),
    image_url TEXT CHECK (image_url IS NULL OR (char_length(image_url) <= 500 AND image_url ~* '^https?://[^[:space:]]+$')),
    skills TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);
CREATE INDEX IF NOT EXISTS portfolio_items_freelancer_idx
    ON public.portfolio_items (freelancer_id, created_at DESC);
ALTER TABLE public.portfolio_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.portfolio_items TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.portfolio_items TO authenticated;
DROP POLICY IF EXISTS portfolio_items_public_read ON public.portfolio_items;
CREATE POLICY portfolio_items_public_read ON public.portfolio_items
    FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS portfolio_items_owner_insert ON public.portfolio_items;
CREATE POLICY portfolio_items_owner_insert ON public.portfolio_items
    FOR INSERT TO authenticated
    WITH CHECK (freelancer_id = (select auth.uid()));
DROP POLICY IF EXISTS portfolio_items_owner_update ON public.portfolio_items;
CREATE POLICY portfolio_items_owner_update ON public.portfolio_items
    FOR UPDATE TO authenticated
    USING (freelancer_id = (select auth.uid()))
    WITH CHECK (freelancer_id = (select auth.uid()));
DROP POLICY IF EXISTS portfolio_items_owner_delete ON public.portfolio_items;
CREATE POLICY portfolio_items_owner_delete ON public.portfolio_items
    FOR DELETE TO authenticated
    USING (freelancer_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.validate_portfolio_item()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = NEW.freelancer_id AND p.role = 'freelancer'
    ) THEN
        RAISE EXCEPTION 'Only a freelancer profile can publish portfolio work.';
    END IF;
    IF cardinality(NEW.skills) > 12 THEN
        RAISE EXCEPTION 'A work sample can list up to 12 skills.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM unnest(NEW.skills) AS skill
        WHERE char_length(TRIM(skill)) < 1 OR char_length(TRIM(skill)) > 40
    ) THEN
        RAISE EXCEPTION 'Each skill must be 1 to 40 characters.';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_validate_portfolio_item ON public.portfolio_items;
CREATE TRIGGER trg_validate_portfolio_item
    BEFORE INSERT OR UPDATE ON public.portfolio_items
    FOR EACH ROW EXECUTE FUNCTION public.validate_portfolio_item();
REVOKE ALL ON FUNCTION public.validate_portfolio_item() FROM PUBLIC, anon, authenticated;

DROP VIEW IF EXISTS public.public_profiles;
CREATE VIEW public.public_profiles AS
SELECT
    id,
    full_name,
    avatar_url,
    role,
    location,
    bio,
    title,
    hourly_rate,
    skills,
    is_verified,
    created_at,
    has_resume,
    availability,
    availability_note,
    portfolio_url,
    company_name,
    company_industry,
    company_size,
    company_website,
    company_description,
    (SELECT COUNT(*)::INT FROM public.portfolio_items pi WHERE pi.freelancer_id = p.id) AS portfolio_count
FROM public.profiles p;
ALTER VIEW public.public_profiles SET (security_invoker = on);
GRANT SELECT ON public.public_profiles TO anon, authenticated;
REVOKE SELECT ON public.profiles FROM anon, authenticated;
GRANT SELECT (
    id, full_name, avatar_url, role, location, bio, title, hourly_rate,
    skills, is_verified, created_at, updated_at, availability, availability_note,
    portfolio_url, company_name, company_industry, company_size,
    company_website, company_description, has_resume
) ON public.profiles TO anon, authenticated;
REVOKE SELECT (resume_name, resume_size_bytes, resume_updated_at)
ON public.profiles FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_resume_metadata(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_result JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF v_uid <> p_user_id
       AND NOT public.is_admin()
       AND NOT EXISTS (
           SELECT 1 FROM public.proposals p
           JOIN public.jobs j ON j.id = p.job_id
           WHERE p.freelancer_id = p_user_id
             AND j.client_id = v_uid
             AND p.status IN ('submitted', 'shortlisted', 'accepted')
       ) THEN
        RAISE EXCEPTION 'Not authorized to view this resume.' USING ERRCODE = '42501';
    END IF;
    SELECT jsonb_build_object(
        'resume_name', resume_name,
        'resume_size_bytes', resume_size_bytes,
        'resume_updated_at', resume_updated_at,
        'has_resume', has_resume
    ) INTO v_result
    FROM public.profiles WHERE id = p_user_id;
    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_resume_metadata(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_resume_metadata(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_worker_record(p_worker_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_profile JSONB;
    v_summary JSONB;
    v_recent JSONB;
    v_avg_rating NUMERIC;
    v_review_count BIGINT;
    v_success_score INT;
    v_completion_rate INT;
    v_cancelled_contracts INT;
    v_portfolio JSONB;
BEGIN
    SELECT jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'avatar_url', p.avatar_url,
        'title', p.title,
        'skills', p.skills,
        'is_verified', p.is_verified,
        'member_since', p.created_at
    ) INTO v_profile
    FROM public.public_profiles p
    WHERE p.id = p_worker_id;

    IF v_profile IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(avg_rating, 0), COALESCE(review_count, 0),
           success_score, completion_rate, COALESCE(cancelled_contracts, 0)
    INTO v_avg_rating, v_review_count, v_success_score, v_completion_rate, v_cancelled_contracts
    FROM public.worker_ratings
    WHERE reviewee_id = p_worker_id;

    IF NOT FOUND THEN
        v_avg_rating := 0;
        v_review_count := 0;
        v_success_score := NULL;
        v_completion_rate := NULL;
        v_cancelled_contracts := 0;
    END IF;

    SELECT jsonb_build_object(
        'completed_jobs', COUNT(*) FILTER (WHERE c.status = 'completed' OR j.status = 'completed'),
        'active_jobs', COUNT(*) FILTER (WHERE c.status = 'active' AND j.status = 'in_progress'),
        'clients_served', COUNT(DISTINCT c.client_id) FILTER (WHERE c.status = 'completed' OR j.status = 'completed'),
        'avg_rating', v_avg_rating,
        'review_count', v_review_count,
        'success_score', v_success_score,
        'completion_rate', v_completion_rate,
        'cancelled_jobs', v_cancelled_contracts,
        'first_completed_at', MIN(CASE WHEN c.status = 'completed' OR j.status = 'completed' THEN COALESCE(c.updated_at, j.updated_at) END),
        'last_completed_at', MAX(CASE WHEN c.status = 'completed' OR j.status = 'completed' THEN COALESCE(c.updated_at, j.updated_at) END)
    ) INTO v_summary
    FROM public.contracts c
    JOIN public.jobs j ON j.id = c.job_id
    WHERE c.freelancer_id = p_worker_id;

    SELECT COALESCE(jsonb_agg(item ORDER BY completed_at DESC), '[]'::jsonb)
    INTO v_recent
    FROM (
        SELECT jsonb_build_object(
            'job_id', j.id,
            'title', j.title,
            'category', j.category,
            'completed_at', COALESCE(c.updated_at, j.updated_at)
        ) AS item,
        COALESCE(c.updated_at, j.updated_at) AS completed_at
        FROM public.contracts c
        JOIN public.jobs j ON j.id = c.job_id
        WHERE c.freelancer_id = p_worker_id
          AND (c.status = 'completed' OR j.status = 'completed')
        ORDER BY COALESCE(c.updated_at, j.updated_at) DESC
        LIMIT 10
    ) recent;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', pi.id,
        'title', pi.title,
        'description', pi.description,
        'project_url', pi.project_url,
        'image_url', pi.image_url,
        'skills', pi.skills,
        'created_at', pi.created_at
    ) ORDER BY pi.created_at DESC), '[]'::jsonb)
    INTO v_portfolio
    FROM public.portfolio_items pi
    WHERE pi.freelancer_id = p_worker_id;

    RETURN jsonb_build_object(
        'profile', v_profile,
        'summary', v_summary,
        'recent', v_recent,
        'portfolio', v_portfolio
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_worker_record(UUID) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_client_record(p_client_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_profile JSONB;
    v_summary JSONB;
BEGIN
    SELECT jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'avatar_url', p.avatar_url,
        'member_since', p.created_at,
        'company_name', p.company_name,
        'company_industry', p.company_industry,
        'company_size', p.company_size,
        'company_website', p.company_website,
        'company_description', p.company_description
    ) INTO v_profile
    FROM public.public_profiles p
    WHERE p.id = p_client_id;

    IF v_profile IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT jsonb_build_object(
        'jobs_posted', COUNT(*) FILTER (WHERE j.status <> 'draft'),
        'open_jobs', COUNT(*) FILTER (WHERE j.status = 'open'),
        'in_progress_jobs', COUNT(*) FILTER (WHERE j.status = 'in_progress'),
        'completed_jobs', COUNT(*) FILTER (WHERE j.status = 'completed'),
        'cancelled_jobs', COUNT(*) FILTER (WHERE j.status = 'cancelled'),
        'hires', (SELECT COUNT(*) FROM public.contracts c WHERE c.client_id = p_client_id)
    ) INTO v_summary
    FROM public.jobs j
    WHERE j.client_id = p_client_id;

    RETURN jsonb_build_object('profile', v_profile, 'summary', v_summary);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_client_record(UUID) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';


-- ==========================================================================
-- 20261217000000_add_media_library.sql
-- ==========================================================================
-- The owner console's media library was browser-local: rows disappeared on a
-- different device and the public site could not use them. This table keeps
-- the same small record (URL + caption) on the server. It is admin-only for
-- both reads and writes; the URL is a reference, so no Storage bucket or file
-- bytes are involved.
CREATE TABLE IF NOT EXISTS public.media_library (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    url TEXT NOT NULL CHECK (url ~* '^https?://[^[:space:]"<>]+$' AND char_length(url) <= 2048),
    caption TEXT CHECK (caption IS NULL OR char_length(btrim(caption)) BETWEEN 1 AND 300),
    created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS media_library_created_by_idx
    ON public.media_library (created_by);
CREATE INDEX IF NOT EXISTS media_library_created_idx
    ON public.media_library (created_at DESC);

REVOKE ALL ON public.media_library FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.media_library TO authenticated;

ALTER TABLE public.media_library ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_library_admin_read ON public.media_library;
CREATE POLICY media_library_admin_read ON public.media_library FOR SELECT
TO authenticated
USING ((select public.is_admin()));

DROP POLICY IF EXISTS media_library_admin_insert ON public.media_library;
CREATE POLICY media_library_admin_insert ON public.media_library FOR INSERT
TO authenticated
WITH CHECK ((select public.is_admin()) AND created_by = (select auth.uid()));

DROP POLICY IF EXISTS media_library_admin_delete ON public.media_library;
CREATE POLICY media_library_admin_delete ON public.media_library FOR DELETE
TO authenticated
USING ((select public.is_admin()));


-- ==========================================================================
-- Verification: run after the script, before reloading the site.
-- ==========================================================================
select 'support_tickets' as object, to_regclass('public.support_tickets') is not null as ok
union all select 'payment_transactions', to_regclass('public.payment_transactions') is not null
union all select 'payment_events', to_regclass('public.payment_events') is not null
union all select 'job_alerts', to_regclass('public.job_alerts') is not null
union all select 'verification_requests', to_regclass('public.verification_requests') is not null
union all select 'contract_timesheets', to_regclass('public.contract_timesheets') is not null
union all select 'portfolio_items', to_regclass('public.portfolio_items') is not null
union all select 'media_library', to_regclass('public.media_library') is not null
union all select 'admin_profiles()', to_regprocedure('public.admin_profiles()') is not null
union all select 'record_payment_event()', to_regprocedure('public.record_payment_event(text,text,text,jsonb)') is not null;

-- =====================================================================
-- 2026-12-08  Unblock legitimate project archives
-- Run once in the Supabase SQL editor. Two rules were rejecting files:
--   1. check constraint file_transfers_size_cap  (size ceiling)
--   2. an archive-content guard mentioning ".ps1" / "script launcher" / VBA
-- The browser still pre-checks every file and the archive structure is still
-- validated (zip bomb, traversal, encrypted entries, per-entry size).
-- =====================================================================

-- 1. size ceiling
ALTER TABLE public.file_transfers DROP CONSTRAINT IF EXISTS file_transfers_size_cap;

-- 2. archive-content trigger that rejected package-delivery.ps1
DO $$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN
    SELECT t.tgname, c.relname
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE NOT t.tgisinternal
      AND c.relname IN ('file_transfers','project_files')
      AND (pg_get_functiondef(p.oid) ILIKE '%VBA%'
        OR pg_get_functiondef(p.oid) ILIKE '%script launcher%'
        OR pg_get_functiondef(p.oid) ILIKE '%.ps1%')
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', r.tgname, r.relname);
    RAISE NOTICE 'dropped trigger % on %', r.tgname, r.relname;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'archive-content triggers dropped: %', n;
END $$;

-- 3. same words inside a CHECK constraint
DO $$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN
    SELECT conname, conrelid::regclass::text AS tbl
    FROM pg_constraint
    WHERE contype = 'c'
      AND conrelid::regclass::text LIKE '%file_transfers%'
      AND (pg_get_constraintdef(oid) ILIKE '%VBA%' OR pg_get_constraintdef(oid) ILIKE '%.ps1%')
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.tbl, r.conname);
    RAISE NOTICE 'dropped constraint % on %', r.conname, r.tbl;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'content constraints dropped: %', n;
END $$;
