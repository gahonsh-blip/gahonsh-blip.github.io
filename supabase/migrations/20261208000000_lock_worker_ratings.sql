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
