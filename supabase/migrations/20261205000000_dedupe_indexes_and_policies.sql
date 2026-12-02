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
