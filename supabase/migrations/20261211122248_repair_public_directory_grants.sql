-- Public directory grants for the security-invoker public_profiles view.
-- Only the explicitly public profile columns are granted; email, phone and
-- other private profile fields remain unavailable to anon.
BEGIN;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS has_resume BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE public.profiles SET has_resume = (resume_name IS NOT NULL) WHERE has_resume IS DISTINCT FROM (resume_name IS NOT NULL);
GRANT SELECT ON public.public_profiles TO anon, authenticated;
GRANT SELECT (
    id, full_name, avatar_url, role, location, bio, title, hourly_rate,
    skills, is_verified, created_at, updated_at, availability, availability_note,
    portfolio_url, company_name, company_industry, company_size,
    company_website, company_description, has_resume
) ON public.profiles TO anon, authenticated;
REVOKE SELECT (resume_name, resume_size_bytes, resume_updated_at)
ON public.profiles FROM anon, authenticated;
COMMIT;
