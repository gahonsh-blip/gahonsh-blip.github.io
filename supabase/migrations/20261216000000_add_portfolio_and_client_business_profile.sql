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
    company_website, company_description
) ON public.profiles TO anon, authenticated;
GRANT SELECT (resume_name, resume_size_bytes, resume_updated_at)
ON public.profiles TO anon, authenticated;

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
