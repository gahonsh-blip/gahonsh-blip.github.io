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
