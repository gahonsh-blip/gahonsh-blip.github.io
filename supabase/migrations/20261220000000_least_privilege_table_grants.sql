-- Least-privilege hardening for the exposed public schema.
-- RLS does not protect TRUNCATE; remove non-row-scoped privileges explicitly.

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;

-- Anonymous visitors need only public catalogue reads and the two intended
-- anonymous submission paths. RLS policies remain the row-level boundary.
GRANT SELECT ON TABLE
  public.jobs,
  public.public_profiles,
  public.portfolio_items,
  public.service_packages,
  public.reviews,
  public.worker_ratings
TO anon;

GRANT INSERT ON TABLE public.contact_messages, public.job_reports TO anon;

-- Browser clients never need to define triggers, add foreign-key references,
-- or truncate application tables. TRUNCATE bypasses row-level security.
REVOKE TRUNCATE, REFERENCES, TRIGGER
ON ALL TABLES IN SCHEMA public
FROM authenticated;

-- Keep future tables from silently inheriting broad anonymous grants or
-- non-row-scoped authenticated privileges.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM authenticated;

-- This function is SECURITY INVOKER; pin its search path to clear the linter
-- warning and keep name resolution deterministic.
ALTER FUNCTION public.platform_fee(numeric)
  SET search_path = public, pg_temp;

-- Remove the redundant duplicate public-read policy (the other policy remains).
DROP POLICY IF EXISTS worker_ratings_public_read ON public.worker_ratings;

NOTIFY pgrst, 'reload schema';
