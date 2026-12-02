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
