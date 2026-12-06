-- ============================================================================
-- Repair the public profile directory grants
-- ----------------------------------------------------------------------------
-- WHY:
--   `public_profiles` is a security-invoker view. It reads the safe columns of
--   `profiles` as the caller, so every column in the view needs a column-level
--   SELECT grant. A project that applied the earlier profile migration before
--   `20261216000000_add_portfolio_and_client_business_profile.sql` can end up
--   with the new view (availability, portfolio_url, company_*) but without the
--   matching grants. PostgREST then answers `42501 permission denied for table
--   profiles` for the whole view, which made the talent directory and every
--   job embed return empty.
--
-- WHAT:
--   Re-grants the public directory columns on `profiles` to `anon` and
--   `authenticated`, and keeps the safe view readable. `email` and
--   `phone_number` are deliberately absent.
--
-- SAFETY:
--   Idempotent; safe to run more than once. Run after the schema or after the
--   business-profile migration on an existing project.
-- ============================================================================

BEGIN;

GRANT SELECT ON public.public_profiles TO anon, authenticated;

GRANT SELECT (
    id, full_name, avatar_url, role, location, bio, title, hourly_rate,
    skills, is_verified, created_at, updated_at, availability, availability_note,
    portfolio_url, company_name, company_industry, company_size,
    company_website, company_description
) ON public.profiles TO anon, authenticated;

GRANT SELECT (resume_name, resume_size_bytes, resume_updated_at)
ON public.profiles TO anon, authenticated;

COMMIT;
