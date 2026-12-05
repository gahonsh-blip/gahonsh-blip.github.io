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
    resume_name,
    resume_size_bytes,
    resume_updated_at,
    (resume_name IS NOT NULL) AS has_resume,
    availability,
    availability_note,
    portfolio_url
FROM public.profiles;

ALTER VIEW public.public_profiles SET (security_invoker = on);
GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- The view runs as the caller, so the caller needs a column grant for the new
-- column. Without this the whole public directory answers "permission denied".
GRANT SELECT (portfolio_url) ON public.profiles TO anon, authenticated;
