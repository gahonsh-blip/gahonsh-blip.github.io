-- ============================================================================
-- GAHONSH FREELANCING MARKETPLACE - PRODUCTION-READY DATABASE SCHEMA
-- Phase 1 Foundation: Profiles, Public Profiles Directory, Jobs, Proposals,
-- Contracts, Attachments, Row Level Security, Triggers & Atomic RPCs.
-- ============================================================================
-- HOW TO USE:
-- 1. Open your Supabase Project Dashboard (https://supabase.com/dashboard)
-- 2. Navigate to SQL Editor -> New Query
-- 3. Paste this complete file and click "RUN"
-- 4. In the Gahonsh Freelancing app header, click "Connect Database" and enter
--    your Project URL and Anon Public Key.
-- ============================================================================

-- Enable required UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. ENUMS (Safe idempotent creation)
-- ----------------------------------------------------------------------------
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('client', 'freelancer', 'admin');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE job_type AS ENUM ('fixed', 'hourly');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE job_experience_level AS ENUM ('entry', 'intermediate', 'expert');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE job_status AS ENUM ('draft', 'open', 'in_progress', 'completed', 'cancelled');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE proposal_status AS ENUM ('submitted', 'shortlisted', 'accepted', 'rejected', 'withdrawn');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE contract_status AS ENUM ('active', 'completed', 'cancelled', 'disputed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE milestone_status AS ENUM ('pending', 'delivered', 'accepted');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE invitation_status AS ENUM ('invited', 'accepted', 'declined', 'withdrawn');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE dispute_status AS ENUM ('open', 'under_review', 'resolved_client', 'resolved_freelancer', 'split', 'withdrawn');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE report_status AS ENUM ('open', 'reviewed', 'removed', 'dismissed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- ----------------------------------------------------------------------------
-- 2. PROFILES TABLE (STRICTLY PRIVATE - STORES AUTH & PROFILE STATE)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL CHECK (char_length(TRIM(full_name)) >= 2),
    avatar_url TEXT,
    role user_role NOT NULL DEFAULT 'freelancer',
    phone_number TEXT,
    location TEXT,
    bio TEXT,
    title TEXT,
    hourly_rate NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (hourly_rate >= 0),
    skills TEXT[] NOT NULL DEFAULT '{}',
    -- Resume metadata only. The PDF itself lives in the private `resumes`
    -- storage bucket at `<user id>/resume.pdf`; the public view never exposes
    -- the storage path.
    resume_name TEXT,
    resume_size_bytes BIGINT CHECK (resume_size_bytes IS NULL OR resume_size_bytes >= 0),
    resume_updated_at TIMESTAMPTZ,
    has_resume BOOLEAN NOT NULL DEFAULT FALSE,
    -- Availability lets a client see who can start now before inviting them.
    -- It is a self-declared status, not a booking system.
    availability TEXT NOT NULL DEFAULT 'available'
        CHECK (availability IN ('available', 'busy', 'unavailable')),
    availability_note TEXT CHECK (availability_note IS NULL OR char_length(availability_note) <= 120),
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

-- Existing projects created before availability existed: add the columns
-- without touching the rows.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS availability TEXT NOT NULL DEFAULT 'available';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS availability_note TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS has_resume BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE public.profiles SET has_resume = (resume_name IS NOT NULL) WHERE has_resume IS DISTINCT FROM (resume_name IS NOT NULL);

-- A freelancer's own portfolio site. Optional and public, and restricted to
-- http(s) so a saved value can never become a javascript: link on a card.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS portfolio_url TEXT;
DO $$ BEGIN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_portfolio_url_safe
        CHECK (portfolio_url IS NULL OR (char_length(portfolio_url) <= 500 AND portfolio_url ~* '^https?://[^[:space:]"<>]+$'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- A client's business identity. A company name alone is not enough to judge a
-- client, so the industry, size, website and a short description are public
-- directory fields. They are optional; a solo client can leave them empty.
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

-- ----------------------------------------------------------------------------
-- 2b. FREELANCER PORTFOLIO ITEMS (STRUCTURED WORK SAMPLES)
-- ----------------------------------------------------------------------------
-- `profiles.portfolio_url` is one external link. A Work Passport needs named
-- samples, so each row is one project with a short brief, a link, an optional
-- preview image and the skills it demonstrates. Public read; only the owning
-- freelancer may write.
CREATE TABLE IF NOT EXISTS public.portfolio_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(TRIM(title)) BETWEEN 3 AND 120),
    description TEXT NOT NULL CHECK (char_length(TRIM(description)) BETWEEN 20 AND 1000),
    project_url TEXT CHECK (project_url IS NULL OR (char_length(project_url) <= 500 AND project_url ~* '^https?://[^[:space:]"<>]+$')),
    image_url TEXT CHECK (image_url IS NULL OR (char_length(image_url) <= 500 AND image_url ~* '^https?://[^[:space:]"<>]+$')),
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

-- Repair a project whose `profiles` lost the private contact columns. Both
-- `admin_profiles` and `admin_overview()` read `profiles.email`, so their
-- creation below would fail and roll the whole script back without this.
-- On a fresh install these statements are no-ops.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_number TEXT;

UPDATE public.profiles p
SET email = u.email
FROM auth.users u
WHERE u.id = p.id
  AND p.email IS NULL
  AND u.email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_key ON public.profiles (email);

-- ----------------------------------------------------------------------------
-- 3. PUBLIC PROFILES VIEW (SAFE PUBLIC DIRECTORY - EXCLUDES EMAIL & PHONE)
-- ----------------------------------------------------------------------------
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
    portfolio_url,
    company_name,
    company_industry,
    company_size,
    company_website,
    company_description,
    (SELECT COUNT(*)::INT FROM public.portfolio_items pi WHERE pi.freelancer_id = p.id) AS portfolio_count
FROM public.profiles p;

-- Grant public read access to the safe directory view
GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- A view runs with its owner's privileges by default, which bypasses RLS on the
-- base table and is what Supabase's Security Advisor flags. This view selects
-- only directory columns that anon already holds column grants for, and the
-- row policy on `profiles` is `USING (true)`, so it can run as the caller and
-- let RLS apply. `admin_profiles` cannot: it reads `email`, which anon must not
-- have, so it stays owner-privileged and gates every row on `is_admin()`.
-- `worker_ratings` is a trigger-maintained table, not a view; see its
-- definition for why an invoker view would return nothing to a visitor.
ALTER VIEW public.public_profiles SET (security_invoker = on);

-- Privacy hardening: `profiles` is a private table. Revoke the default
-- table-level SELECT and grant only the public directory columns. Email and
-- phone_number are never granted to anon/authenticated; the admin reads them
-- through the admin_profiles view, which returns rows only for is_admin().
REVOKE SELECT ON public.profiles FROM anon, authenticated;

GRANT SELECT (
    id, full_name, avatar_url, role, location, bio, title, hourly_rate,
    skills, is_verified, created_at, updated_at, availability, availability_note,
    portfolio_url, company_name, company_industry, company_size,
    company_website, company_description, has_resume
) ON public.profiles TO anon, authenticated;

REVOKE SELECT (resume_name, resume_size_bytes, resume_updated_at)
ON public.profiles FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3b. CONTACT MESSAGES TABLE (PUBLIC LEAD INTAKE - WRITE-ONLY FOR ANON)
-- ----------------------------------------------------------------------------
-- Written by contact.html and chat-widget.js with the public publishable key.
-- Anonymous visitors may INSERT a lead but can never read it back; only the
-- owner (admin) can SELECT, mark handled or delete. Without this table the
-- contact form and website chat lead capture fail with a 404 from PostgREST.
CREATE TABLE IF NOT EXISTS public.contact_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    service TEXT,
    budget TEXT,
    message TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'contact-page',
    is_handled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS contact_messages_created_at_idx
    ON public.contact_messages (created_at DESC);

-- RLS is enabled and policies are declared in section 11, after is_admin().

-- ----------------------------------------------------------------------------
-- 4. JOBS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    title TEXT NOT NULL CHECK (char_length(TRIM(title)) BETWEEN 5 AND 150),
    description TEXT NOT NULL CHECK (char_length(TRIM(description)) >= 20),
    category TEXT NOT NULL,
    required_skills TEXT[] NOT NULL DEFAULT '{}',
    job_type job_type NOT NULL DEFAULT 'fixed',
    budget_min NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (budget_min >= 0),
    budget_max NUMERIC(10, 2) CHECK (budget_max IS NULL OR budget_max >= budget_min),
    hourly_rate_min NUMERIC(10, 2) CHECK (hourly_rate_min IS NULL OR hourly_rate_min >= 0),
    hourly_rate_max NUMERIC(10, 2) CHECK (hourly_rate_max IS NULL OR hourly_rate_max >= hourly_rate_min),
    experience_level job_experience_level NOT NULL DEFAULT 'intermediate',
    estimated_duration TEXT,
    status job_status NOT NULL DEFAULT 'open',
    proposals_count INT NOT NULL DEFAULT 0 CHECK (proposals_count >= 0),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

-- ----------------------------------------------------------------------------
-- 5. JOB ATTACHMENTS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.job_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_url TEXT NOT NULL,
    file_type TEXT,
    file_size_bytes BIGINT CHECK (file_size_bytes > 0),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

-- ----------------------------------------------------------------------------
-- 6. PROPOSALS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.proposals (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    cover_letter TEXT NOT NULL CHECK (char_length(TRIM(cover_letter)) >= 20),
    bid_amount NUMERIC(10, 2) NOT NULL CHECK (bid_amount > 0),
    delivery_time_days INT NOT NULL CHECK (delivery_time_days > 0),
    attachment_urls TEXT[] NOT NULL DEFAULT '{}',
    status proposal_status NOT NULL DEFAULT 'submitted',
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    CONSTRAINT uq_job_freelancer UNIQUE (job_id, freelancer_id)
);

-- Partial Unique Index: Ensures only ONE proposal can be in 'accepted' status per job
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_accepted_proposal_per_job 
ON public.proposals (job_id) 
WHERE (status = 'accepted');

-- ----------------------------------------------------------------------------
-- 6b. FILE TRANSFERS TABLE (IN-SITE SEND / RECEIVE)
-- ----------------------------------------------------------------------------
-- Metadata for every file a client and a freelancer exchange inside the site.
-- The bytes themselves live in Supabase Storage (the `job-attachments` bucket,
-- under a folder per project); this table holds the searchable record and is
-- what RLS gates. `scope = 'proposal'` files belong to a proposal,
-- `scope = 'job'` files belong to the project workspace and stay visible to
-- the client and the hired freelancer for the life of the contract.
CREATE TABLE IF NOT EXISTS public.file_transfers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    proposal_id UUID REFERENCES public.proposals(id) ON DELETE SET NULL,
    uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    file_type TEXT,
    file_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
    scope TEXT NOT NULL DEFAULT 'job' CHECK (scope IN ('job', 'proposal')),
    scan_status TEXT NOT NULL DEFAULT 'pending',
    scan_engine TEXT,
    scan_detail TEXT,
    scan_report_url TEXT,
    scanned_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS file_transfers_job_idx
    ON public.file_transfers (job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS file_transfers_proposal_idx
    ON public.file_transfers (proposal_id);

-- A member may create and remove their own file record, but never rewrite it:
-- the scan verdict columns are written by the service-role scanner only.
-- Without this revoke, the default table grant would let an uploader insert a
-- row already marked `clean`, and the Storage read policy would trust it.
REVOKE ALL ON public.file_transfers FROM anon;
REVOKE UPDATE ON public.file_transfers FROM authenticated;
GRANT SELECT, INSERT, DELETE ON public.file_transfers TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. CONTRACTS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contracts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE RESTRICT,
    proposal_id UUID NOT NULL UNIQUE REFERENCES public.proposals(id) ON DELETE RESTRICT,
    client_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    agreed_amount NUMERIC(10, 2) NOT NULL CHECK (agreed_amount > 0),
    status contract_status NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

-- ----------------------------------------------------------------------------
-- 7b. REVIEWS, WORKER RATINGS & CONTRACT MESSAGES
-- ----------------------------------------------------------------------------
-- One review per completed engagement. `rating` is 1-5 stars; the talent
-- directory reads the aggregate `worker_ratings` view rather than the rows.
CREATE TABLE IF NOT EXISTS public.reviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID REFERENCES public.contracts(id) ON DELETE SET NULL,
    job_id UUID REFERENCES public.jobs(id) ON DELETE SET NULL,
    reviewer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    reviewee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS reviews_reviewee_idx
    ON public.reviews (reviewee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reviews_contract_idx
    ON public.reviews (contract_id);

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

-- Public to read, server-maintained on write. Supabase's default privileges
-- hand every new table INSERT/UPDATE/DELETE to anon and authenticated, so
-- without this block anyone holding the public key could rewrite their own
-- rating, delete a competitor's row, or fake a review count. The trigger
-- function is SECURITY DEFINER, so no member needs a write grant.
ALTER TABLE public.worker_ratings ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.worker_ratings FROM anon, authenticated;
DROP POLICY IF EXISTS worker_ratings_public_read ON public.worker_ratings;
CREATE POLICY worker_ratings_public_read ON public.worker_ratings
    FOR SELECT TO anon, authenticated USING (true);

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

-- One private conversation per client/freelancer/job pair. It starts before
-- hiring and remains the same thread after a contract is created.
CREATE TABLE IF NOT EXISTS public.conversations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    client_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    last_message_preview TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    CONSTRAINT conversations_distinct_parties CHECK (client_id <> freelancer_id),
    CONSTRAINT conversations_job_pair_unique UNIQUE (job_id, client_id, freelancer_id)
);

CREATE INDEX IF NOT EXISTS conversations_client_activity_idx
    ON public.conversations (client_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS conversations_freelancer_activity_idx
    ON public.conversations (freelancer_id, last_message_at DESC);

-- Contract messages remain supported. A row belongs to either a legacy
-- contract thread or the newer interview/project conversation thread.
CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID REFERENCES public.contracts(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    CONSTRAINT messages_context_required CHECK (contract_id IS NOT NULL OR conversation_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS messages_contract_idx
    ON public.messages (contract_id, created_at);
CREATE INDEX IF NOT EXISTS messages_conversation_idx
    ON public.messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS messages_recipient_idx
    ON public.messages (recipient_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7c. CONTRACT MILESTONES (MANUAL CHECKLIST)
-- ----------------------------------------------------------------------------
-- A written plan the client and the freelancer keep together: what will be
-- delivered, in what order, for how much of the agreed price, and by when.
-- It is a checklist, not an escrow: the platform never holds funds, so
-- `accepted` means the client signed the deliverable off, not that money
-- moved. The freelancer marks a milestone `delivered`; the client marks it
-- `accepted`. Both rules live in validate_milestone_mutation() below.
CREATE TABLE IF NOT EXISTS public.contract_milestones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(TRIM(title)) BETWEEN 3 AND 140),
    amount NUMERIC(10, 2) CHECK (amount IS NULL OR amount >= 0),
    due_date DATE,
    position INT NOT NULL DEFAULT 0 CHECK (position >= 0),
    status milestone_status NOT NULL DEFAULT 'pending',
    created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    delivered_at TIMESTAMPTZ,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS contract_milestones_contract_idx
    ON public.contract_milestones (contract_id, position, created_at);

-- ----------------------------------------------------------------------------
-- 7d. DISCOVERY: SAVED JOBS, SAVED TALENT AND DIRECT INVITATIONS
-- ----------------------------------------------------------------------------
-- Saved jobs and saved talent are private shortlists: one row per owner and
-- target, readable only by that owner. They carry no copy of the job or the
-- profile, so an edit or a delete upstream is reflected immediately.
CREATE TABLE IF NOT EXISTS public.saved_jobs (
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    PRIMARY KEY (freelancer_id, job_id)
);

CREATE TABLE IF NOT EXISTS public.saved_talent (
    client_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    PRIMARY KEY (client_id, freelancer_id),
    CONSTRAINT saved_talent_no_self CHECK (client_id <> freelancer_id)
);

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

-- A client may ask one freelancer to look at one job. The freelancer answers
-- accepted or declined; the client may withdraw before that. Accepting an
-- invitation does not create a proposal — the freelancer still writes their
-- own bid — it only records that they were asked.
CREATE TABLE IF NOT EXISTS public.invitations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    client_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    message TEXT CHECK (message IS NULL OR char_length(message) <= 1000),
    status invitation_status NOT NULL DEFAULT 'invited',
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    CONSTRAINT uq_invitation_job_freelancer UNIQUE (job_id, freelancer_id),
    CONSTRAINT invitations_no_self CHECK (client_id <> freelancer_id)
);

CREATE INDEX IF NOT EXISTS invitations_freelancer_idx
    ON public.invitations (freelancer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS invitations_job_idx
    ON public.invitations (job_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7e. PROJECT CATALOG (FIXED-PRICE SERVICE PACKAGES)
-- ----------------------------------------------------------------------------
-- A freelancer publishes up to three tiers of one service. Prices are what the
-- freelancer quotes; the platform takes no commission and moves no money, so
-- ordering a package opens a normal job brief the client and the freelancer
-- agree on in writing.
CREATE TABLE IF NOT EXISTS public.service_packages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(TRIM(title)) BETWEEN 5 AND 120),
    description TEXT NOT NULL CHECK (char_length(TRIM(description)) >= 20),
    deliverables TEXT NOT NULL DEFAULT 'Confirm exact deliverables in the project brief before contract acceptance.'
        CHECK (char_length(TRIM(deliverables)) BETWEEN 20 AND 3000),
    exclusions TEXT CHECK (exclusions IS NULL OR char_length(TRIM(exclusions)) <= 2000),
    client_requirements TEXT CHECK (client_requirements IS NULL OR char_length(TRIM(client_requirements)) <= 2000),
    category TEXT NOT NULL,
    tier TEXT NOT NULL DEFAULT 'basic' CHECK (tier IN ('basic', 'standard', 'premium')),
    price NUMERIC(10, 2) NOT NULL CHECK (price > 0),
    delivery_days INT NOT NULL DEFAULT 7 CHECK (delivery_days BETWEEN 1 AND 180),
    revisions INT NOT NULL DEFAULT 1 CHECK (revisions BETWEEN 0 AND 50),
    skills TEXT[] NOT NULL DEFAULT '{}',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS service_packages_active_idx
    ON public.service_packages (is_active, category, tier);
CREATE INDEX IF NOT EXISTS service_packages_owner_idx
    ON public.service_packages (freelancer_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7f. NOTIFICATIONS
-- ----------------------------------------------------------------------------
-- In-app notifications only. Rows are written by the SECURITY DEFINER triggers
-- below, never by a browser, so a member cannot post a notification to another
-- member. A member reads and dismisses their own rows.
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL CHECK (char_length(TRIM(title)) BETWEEN 1 AND 140),
    body TEXT,
    link TEXT,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS notifications_user_idx
    ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_unread_idx
    ON public.notifications (user_id, is_read);

-- ----------------------------------------------------------------------------
-- 7g. EMAIL OUTBOX
-- ----------------------------------------------------------------------------
-- Every notification is also queued as an email. The trigger copies the row
-- into `email_outbox`; `supabase/functions/send-email` drains it through
-- Resend with a key that lives only in that function's environment. Without
-- the function deployed and the Vault secrets set, rows stay `queued` and the
-- in-app notification is unaffected — nothing pretends to have been sent.
-- 1. Consent flag ------------------------------------------------------------
-- A member can turn the email off and keep the in-app notification.
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS email_notifications BOOLEAN NOT NULL DEFAULT TRUE;

GRANT SELECT (email_notifications) ON public.profiles TO authenticated;
GRANT UPDATE (email_notifications) ON public.profiles TO authenticated;

-- 2. The outbox --------------------------------------------------------------
-- Service-role only: RLS is on and no policy grants a browser a row. A member
-- must not be able to read another member's address or draft a message.
CREATE TABLE IF NOT EXISTS public.email_outbox (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    notification_id UUID REFERENCES public.notifications(id) ON DELETE SET NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
    link TEXT,
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'skipped')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    provider_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    claimed_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ
);

ALTER TABLE public.email_outbox
    ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

-- One email per notification, enforced. A retried trigger cannot send twice.
CREATE UNIQUE INDEX IF NOT EXISTS email_outbox_notification_key
    ON public.email_outbox (notification_id)
    WHERE notification_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS email_outbox_status_idx
    ON public.email_outbox (status, created_at);
CREATE INDEX IF NOT EXISTS email_outbox_user_idx
    ON public.email_outbox (user_id, created_at DESC);

ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_outbox FROM anon, authenticated;

-- 3. Queue one email per notification ---------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_notification_email()
RETURNS TRIGGER AS $$
DECLARE
    v_email TEXT;
    v_opt_in BOOLEAN;
    v_site TEXT := 'https://gahonsh-blip.github.io/';
    v_link TEXT;
BEGIN
    BEGIN
        SELECT NULLIF(TRIM(p.email), ''), COALESCE(p.email_notifications, TRUE)
        INTO v_email, v_opt_in
        FROM public.profiles p
        WHERE p.id = NEW.user_id;

        -- No address, or the member turned email off: the in-app row stands.
        IF v_email IS NULL OR v_opt_in IS NOT TRUE THEN
            RETURN NEW;
        END IF;

        v_link := CASE
            WHEN NEW.link IS NULL OR TRIM(NEW.link) = '' THEN NULL
            WHEN NEW.link ~* '^https?://' THEN NEW.link
            ELSE v_site || LTRIM(NEW.link, '/')
        END;

        INSERT INTO public.email_outbox (
            notification_id, user_id, to_email, subject, body, link
        ) VALUES (
            NEW.id,
            NEW.user_id,
            v_email,
            LEFT(NEW.title, 200),
            LEFT(
                COALESCE(NULLIF(TRIM(NEW.body), ''), NEW.title)
                || E'\n\n'
                || COALESCE(v_link, v_site),
                4000
            ),
            v_link
        )
        ON CONFLICT (notification_id) WHERE notification_id IS NOT NULL DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        -- Never let the email path cost the member their notification.
        NULL;
    END;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.enqueue_notification_email() FROM PUBLIC;

DROP TRIGGER IF EXISTS notifications_email_outbox ON public.notifications;
CREATE TRIGGER notifications_email_outbox
    AFTER INSERT ON public.notifications
    FOR EACH ROW EXECUTE FUNCTION public.enqueue_notification_email();

-- 4. Claim / settle helpers for the sender ----------------------------------
-- The Edge Function runs with the service role, but these keep the batch
-- atomic: two overlapping runs cannot send the same row twice.
CREATE OR REPLACE FUNCTION public.claim_email_batch(p_limit INTEGER DEFAULT 20)
RETURNS SETOF public.email_outbox AS $$
BEGIN
    RETURN QUERY
    WITH picked AS (
        SELECT o.id
        FROM public.email_outbox o
        -- A row left in 'sending' means the sender died mid-flight (a crash,
        -- a timeout, a redeploy). Without this the email is lost silently, so
        -- a claim older than ten minutes is taken back.
        WHERE (o.status = 'queued'
               OR (o.status = 'sending'
                   AND COALESCE(o.claimed_at, o.created_at) < TIMEZONE('utc', NOW()) - INTERVAL '10 minutes'))
          AND o.attempts < 5
        ORDER BY o.created_at
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50)
        FOR UPDATE SKIP LOCKED
    )
    UPDATE public.email_outbox o
    SET status = 'sending',
        attempts = o.attempts + 1,
        claimed_at = TIMEZONE('utc', NOW())
    FROM picked
    WHERE o.id = picked.id
    RETURNING o.*;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.settle_email(
    p_id UUID,
    p_ok BOOLEAN,
    p_provider_id TEXT DEFAULT NULL,
    p_error TEXT DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
    UPDATE public.email_outbox
    SET status = CASE
            WHEN p_ok THEN 'sent'
            WHEN attempts >= 5 THEN 'failed'
            ELSE 'queued'
        END,
        sent_at = CASE WHEN p_ok THEN TIMEZONE('utc', NOW()) ELSE sent_at END,
        provider_id = COALESCE(p_provider_id, provider_id),
        last_error = CASE WHEN p_ok THEN NULL ELSE LEFT(COALESCE(p_error, 'unknown error'), 500) END
    WHERE id = p_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.claim_email_batch(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.settle_email(UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC;

-- 5. Drain every minute ------------------------------------------------------
-- Skipped quietly when pg_cron, pg_net or the Vault secrets are absent, so a
-- project that has not configured email keeps working.
DO $$
DECLARE
    v_url TEXT;
    v_secret TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
       OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
        RAISE NOTICE 'Email drain not scheduled: enable pg_cron and pg_net first.';
        RETURN;
    END IF;

    SELECT decrypted_secret INTO v_url
    FROM vault.decrypted_secrets WHERE name = 'email_function_url';
    SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets WHERE name = 'email_function_secret';

    IF v_url IS NULL OR v_secret IS NULL THEN
        RAISE NOTICE 'Email drain not scheduled: add email_function_url and email_function_secret to Vault.';
        RETURN;
    END IF;

    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'gahonsh-email-drain') THEN
        PERFORM cron.unschedule('gahonsh-email-drain');
    END IF;

    PERFORM cron.schedule(
        'gahonsh-email-drain',
        '* * * * *',
        format(
            $job$SELECT net.http_post(
                url := %L,
                headers := jsonb_build_object('Content-Type', 'application/json', 'x-email-secret', %L),
                body := '{}'::jsonb,
                timeout_milliseconds := 20000
            );$job$,
            v_url,
            v_secret
        )
    );
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Email drain not scheduled: %', SQLERRM;
END $$;

-- ----------------------------------------------------------------------------
-- 7h. DISPUTES AND JOB REPORTS (WRITTEN RECORDS, NO MONEY)
-- ----------------------------------------------------------------------------
-- A dispute is the written record of a disagreement about one contract: who
-- raised it, why, and what an admin decided. It is not an escrow hold and it
-- cannot move money; the contract moves to `disputed` so the record shows the
-- engagement is under review. `open_contract_dispute()` and
-- `resolve_dispute()` in §9a are the only writers, and both enforce the party
-- and admin rules below.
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

-- One open case per contract. A second complaint is a reply on the same case,
-- not a second dispute, so the admin queue cannot fill with duplicates.
CREATE UNIQUE INDEX IF NOT EXISTS disputes_one_open_idx
    ON public.disputes (contract_id)
    WHERE status IN ('open', 'under_review');

-- A job report is a public write and an admin read. It carries the reporter's
-- account when there is one, an optional email when there is not, and the
-- owner's decision. It never carries a copy of the job.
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

-- Disputes are written through the RPC; the table grants stay minimal. A
-- report is the one table an anonymous visitor may insert into, because a
-- signed-out reader must be able to report a suspicious project.
REVOKE ALL ON public.disputes FROM anon, authenticated;
-- A dispute is opened only by open_contract_dispute(), which inserts the row
-- and flips the contract in one transaction. A member INSERT would create a
-- case the contract does not know about, and resolve_dispute() only moves a
-- `disputed` contract, so such a case could never be closed.
REVOKE INSERT ON public.disputes FROM anon, authenticated;
GRANT SELECT ON public.disputes TO authenticated;
REVOKE ALL ON public.job_reports FROM anon, authenticated;
GRANT INSERT ON public.job_reports TO anon, authenticated;
GRANT SELECT, UPDATE ON public.job_reports TO authenticated;

-- Repair path for a project that ran the earlier draft of the dispute
-- migration: the tables exist, but these columns do not, and
-- CREATE TABLE IF NOT EXISTS would not add them.
ALTER TABLE public.disputes
    ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW());
ALTER TABLE public.job_reports
    ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW());

-- ----------------------------------------------------------------------------
-- 8. HELPER FUNCTIONS & TRIGGERS
-- ----------------------------------------------------------------------------

-- Check if current authenticated user is an admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $admin$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.profiles 
        WHERE id = auth.uid() AND role = 'admin'
    );
END;
$admin$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- Admin-only profile directory, as a function rather than a view. A view that
-- reads `email` cannot run as the caller (`email` is not granted to anon or
-- authenticated), and a view that runs as its owner is the "Security Definer
-- View" the Advisor flags. A SECURITY DEFINER function with an explicit
-- `is_admin()` gate is the same data with one audited entry point.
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
           SELECT 1
           FROM public.proposals p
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
    )
    INTO v_result
    FROM public.profiles
    WHERE id = p_user_id;

    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_resume_metadata(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_resume_metadata(UUID) FROM anon;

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

REVOKE ALL ON FUNCTION public.admin_profiles() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_profiles() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_profiles() TO authenticated;

-- True when the current user may read files on a project: the client who owns
-- it, a freelancer with an active contract on it, or an admin. Declared after
-- is_admin() because it calls it, and used by the file_transfers policies.
-- Takes the project id as TEXT so a malformed storage path segment can never
-- raise a cast error inside a policy (it simply fails to match).
CREATE OR REPLACE FUNCTION public.can_access_job_files(target_job_id TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    IF auth.uid() IS NULL OR target_job_id IS NULL THEN
        RETURN FALSE;
    END IF;
    IF public.is_admin() THEN
        RETURN TRUE;
    END IF;
    RETURN EXISTS (
        SELECT 1 FROM public.jobs
        WHERE jobs.id::TEXT = target_job_id AND jobs.client_id = auth.uid()
    ) OR EXISTS (
        SELECT 1 FROM public.contracts
        WHERE contracts.job_id::TEXT = target_job_id
          AND contracts.freelancer_id = auth.uid()
          AND contracts.status IN ('active', 'completed')
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

-- True when the current user may add files to a project: the project owner,
-- an admin, the freelancer on an active contract, or a freelancer with a live
-- proposal (so samples and briefs can be attached before a contract exists).
-- A completed contract is read-only and cannot be used to add new files.
CREATE OR REPLACE FUNCTION public.can_upload_job_files(target_job_id TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    IF auth.uid() IS NULL OR target_job_id IS NULL THEN
        RETURN FALSE;
    END IF;
    IF public.is_admin() THEN
        RETURN TRUE;
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.jobs
        WHERE jobs.id::TEXT = target_job_id AND jobs.client_id = auth.uid()
    ) THEN
        RETURN TRUE;
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.contracts
        WHERE contracts.job_id::TEXT = target_job_id
          AND contracts.freelancer_id = auth.uid()
          AND contracts.status = 'active'
    ) THEN
        RETURN TRUE;
    END IF;
    RETURN EXISTS (
        SELECT 1 FROM public.proposals
        WHERE proposals.job_id::TEXT = target_job_id
          AND proposals.freelancer_id = auth.uid()
          AND proposals.status IN ('submitted', 'shortlisted')
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

-- Safe new user signup trigger: strictly defaults to client or freelancer (never admin)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    assigned_role user_role;
    raw_role TEXT;
BEGIN
    raw_role := NEW.raw_user_meta_data->>'role';
    IF raw_role = 'client' THEN
        assigned_role := 'client'::user_role;
    ELSE
        assigned_role := 'freelancer'::user_role;
    END IF;

    INSERT INTO public.profiles (id, email, full_name, role, avatar_url)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), 'Member'),
        assigned_role,
        NEW.raw_user_meta_data->>'avatar_url'
    )
    ON CONFLICT (id) DO UPDATE
    SET full_name = EXCLUDED.full_name,
        avatar_url = EXCLUDED.avatar_url,
        updated_at = TIMEZONE('utc', NOW());

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Protect profile immutables (prevents self privilege escalation).
-- The row is read through `to_jsonb` so the trigger still works on a
-- project that has not restored the `email` column yet: `NEW.email` would
-- raise "record NEW has no field email" and break every profile update.
CREATE OR REPLACE FUNCTION public.protect_profile_immutable_fields()
RETURNS TRIGGER AS $$
DECLARE
    old_row JSONB := to_jsonb(OLD);
    new_row JSONB := to_jsonb(NEW);
BEGIN
    IF (new_row->>'role' IS DISTINCT FROM old_row->>'role' OR
        new_row->>'is_verified' IS DISTINCT FROM old_row->>'is_verified' OR
        new_row->>'email' IS DISTINCT FROM old_row->>'email') THEN
        -- Only the owner, or trusted server-side code, may touch these fields.
        -- is_admin() covers a signed-in owner. current_user cannot be used
        -- here because a SECURITY DEFINER function runs as its owner, so the
        -- invoker's role is read from the role GUC that PostgREST sets. This is
        -- what lets provision_admin_user() create the very first owner, when no
        -- admin exists yet and is_admin() is still false.
        IF NOT public.is_admin()
           AND current_setting('role', true) IS DISTINCT FROM 'service_role' THEN
            RAISE EXCEPTION 'Unauthorized: Direct modification of role, email, or verification status is prohibited.';
        END IF;
    END IF;
    NEW.updated_at := TIMEZONE('utc', NOW());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE PROCEDURE public.protect_profile_immutable_fields();

-- State machine validation for jobs
CREATE OR REPLACE FUNCTION public.validate_job_mutation()
RETURNS TRIGGER AS $$
BEGIN
    NEW.client_id := OLD.client_id;
    -- proposals_count is maintained by sync_job_proposals_count(); direct
    -- browser updates are revoked at the end of this schema.
    NEW.updated_at := TIMEZONE('utc', NOW());

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF OLD.status = 'draft' AND NEW.status NOT IN ('open', 'cancelled') THEN
            RAISE EXCEPTION 'Draft jobs can only be published or cancelled.';
        ELSIF OLD.status = 'open' AND NEW.status NOT IN ('in_progress', 'cancelled') THEN
            RAISE EXCEPTION 'Open jobs can only move to in_progress or cancelled.';
        ELSIF OLD.status = 'in_progress' AND NEW.status NOT IN ('completed', 'cancelled') THEN
            RAISE EXCEPTION 'Active jobs can only be marked as completed or cancelled.';
        ELSIF OLD.status IN ('completed', 'cancelled') AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Closed jobs cannot be modified.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_validate_job_mutation ON public.jobs;
CREATE TRIGGER trg_validate_job_mutation
    BEFORE UPDATE ON public.jobs
    FOR EACH ROW EXECUTE PROCEDURE public.validate_job_mutation();

-- Maintain proposals count on job
CREATE OR REPLACE FUNCTION public.sync_job_proposals_count()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE public.jobs SET proposals_count = proposals_count + 1 WHERE id = NEW.job_id;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE public.jobs SET proposals_count = GREATEST(proposals_count - 1, 0) WHERE id = OLD.job_id;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_sync_job_proposals_count ON public.proposals;
CREATE TRIGGER trg_sync_job_proposals_count
    AFTER INSERT OR DELETE ON public.proposals
    FOR EACH ROW EXECUTE PROCEDURE public.sync_job_proposals_count();

-- Milestone state machine. The RLS policies decide who may touch a milestone
-- row at all; this trigger decides who may move it where:
--   pending  -> delivered   (the freelancer, once the work is ready)
--   delivered -> accepted   (the client, once they have checked it)
--   delivered -> pending    (the freelancer, reopening before acceptance)
-- Accepted milestones are final, and nothing may change on a closed contract.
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
           AND v_actor <> v_client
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

DROP TRIGGER IF EXISTS trg_validate_milestone_mutation ON public.contract_milestones;
CREATE TRIGGER trg_validate_milestone_mutation
    BEFORE INSERT OR UPDATE OR DELETE ON public.contract_milestones
    FOR EACH ROW EXECUTE PROCEDURE public.validate_milestone_mutation();

-- A review always belongs to the contract it was written for, and the comment
-- is trimmed and capped. Together with the INSERT policy below, that means a
-- review can never point at a job or a member outside its own contract.
CREATE OR REPLACE FUNCTION public.sync_review_contract()
RETURNS TRIGGER AS $$
BEGIN
    SELECT job_id INTO NEW.job_id
    FROM public.contracts
    WHERE id = NEW.contract_id;

    NEW.comment := NULLIF(LEFT(TRIM(COALESCE(NEW.comment, '')), 1000), '');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_sync_review_contract ON public.reviews;
CREATE TRIGGER trg_sync_review_contract
    BEFORE INSERT ON public.reviews
    FOR EACH ROW EXECUTE PROCEDURE public.sync_review_contract();

-- One review per contract per reviewer. Without this a member could post the
-- same five stars ten times and move the public average.
CREATE UNIQUE INDEX IF NOT EXISTS uq_review_per_contract_reviewer
    ON public.reviews (contract_id, reviewer_id)
    WHERE contract_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 8b. NOTIFICATION WRITERS AND INVITATION RULES
-- ----------------------------------------------------------------------------
-- `notify_user` is SECURITY DEFINER because a browser must never be able to
-- insert a notification for somebody else: the notification policies below
-- grant SELECT/UPDATE/DELETE only. It is revoked from every client role and
-- called from the triggers underneath.
CREATE OR REPLACE FUNCTION public.notify_user(
    target_user UUID,
    n_type TEXT,
    n_title TEXT,
    n_body TEXT DEFAULT NULL,
    n_link TEXT DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
    IF target_user IS NULL THEN
        RETURN;
    END IF;
    INSERT INTO public.notifications (user_id, type, title, body, link)
    VALUES (
        target_user,
        COALESCE(NULLIF(TRIM(n_type), ''), 'info'),
        LEFT(COALESCE(NULLIF(TRIM(n_title), ''), 'Marketplace update'), 140),
        NULLIF(LEFT(TRIM(COALESCE(n_body, '')), 1000), ''),
        NULLIF(TRIM(COALESCE(n_link, '')), '')
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.notify_user(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;

-- A new bid tells the client. A status change tells the freelancer, except for
-- the transition the freelancer caused themselves (withdrawing).
CREATE OR REPLACE FUNCTION public.notify_on_proposal_change()
RETURNS TRIGGER AS $$
DECLARE
    v_client UUID;
    v_title TEXT;
BEGIN
    SELECT client_id, title INTO v_client, v_title
    FROM public.jobs WHERE id = NEW.job_id;

    IF TG_OP = 'INSERT' THEN
        PERFORM public.notify_user(
            v_client,
            'proposal',
            'New proposal on "' || COALESCE(v_title, 'your project') || '"',
            'A freelancer submitted a bid. Review it in your portal.',
            'marketplace-dashboard.html#primary'
        );
        RETURN NEW;
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'withdrawn' THEN
        PERFORM public.notify_user(
            NEW.freelancer_id,
            'proposal-status',
            'Your proposal is now ' || NEW.status,
            'The client updated your bid on "' || COALESCE(v_title, 'a project') || '".',
            'marketplace-dashboard.html#primary'
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_notify_on_proposal_change ON public.proposals;
CREATE TRIGGER trg_notify_on_proposal_change
    AFTER INSERT OR UPDATE ON public.proposals
    FOR EACH ROW EXECUTE PROCEDURE public.notify_on_proposal_change();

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

-- An invitation tells the freelancer; an answer tells the client.
CREATE OR REPLACE FUNCTION public.notify_on_invitation_change()
RETURNS TRIGGER AS $$
DECLARE
    v_title TEXT;
BEGIN
    SELECT title INTO v_title FROM public.jobs WHERE id = NEW.job_id;

    IF TG_OP = 'INSERT' THEN
        PERFORM public.notify_user(
            NEW.freelancer_id,
            'invitation',
            'You were invited to "' || COALESCE(v_title, 'a project') || '"',
            'A client would like you to look at their project and send a proposal.',
            'marketplace-dashboard.html#invitations'
        );
        RETURN NEW;
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('accepted', 'declined') THEN
        PERFORM public.notify_user(
            NEW.client_id,
            'invitation-reply',
            'Invitation ' || NEW.status,
            'A freelancer ' || NEW.status || ' your invitation for "' || COALESCE(v_title, 'a project') || '".',
            'marketplace-dashboard.html#invitations'
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_notify_on_invitation_change ON public.invitations;
CREATE TRIGGER trg_notify_on_invitation_change
    AFTER INSERT OR UPDATE ON public.invitations
    FOR EACH ROW EXECUTE PROCEDURE public.notify_on_invitation_change();

-- Invitation answers are one-way: the freelancer accepts or declines while it
-- is still `invited`, the client may withdraw while it is still `invited`, and
-- nothing else moves. The invitation's job, client and freelancer are frozen.
CREATE OR REPLACE FUNCTION public.validate_invitation_mutation()
RETURNS TRIGGER AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_job_client UUID;
    v_job_status job_status;
    v_role user_role;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT client_id, status INTO v_job_client, v_job_status
        FROM public.jobs WHERE id = NEW.job_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Job not found.';
        END IF;

        IF v_actor IS NOT NULL AND v_actor <> v_job_client AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'Only the client who owns this project can send an invitation.';
        END IF;

        NEW.client_id := v_job_client;

        IF v_job_status <> 'open' THEN
            RAISE EXCEPTION 'Invitations can only be sent for an open project.';
        END IF;

        SELECT role INTO v_role FROM public.profiles WHERE id = NEW.freelancer_id;
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Freelancer not found.';
        END IF;
        IF v_role NOT IN ('freelancer', 'admin') THEN
            RAISE EXCEPTION 'Invitations can only be sent to a freelancer.';
        END IF;

        NEW.status := 'invited';
        NEW.responded_at := NULL;
        NEW.created_at := TIMEZONE('utc', NOW());
        RETURN NEW;
    END IF;

    -- Immutable identity of the invitation.
    NEW.job_id := OLD.job_id;
    NEW.client_id := OLD.client_id;
    NEW.freelancer_id := OLD.freelancer_id;
    NEW.created_at := OLD.created_at;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF OLD.status <> 'invited' THEN
            RAISE EXCEPTION 'This invitation has already been answered.';
        END IF;

        IF NEW.status IN ('accepted', 'declined') THEN
            IF v_actor IS NOT NULL AND v_actor <> OLD.freelancer_id AND NOT public.is_admin() THEN
                RAISE EXCEPTION 'Only the invited freelancer can answer this invitation.';
            END IF;
        ELSIF NEW.status = 'withdrawn' THEN
            IF v_actor IS NOT NULL AND v_actor <> OLD.client_id AND NOT public.is_admin() THEN
                RAISE EXCEPTION 'Only the client can withdraw this invitation.';
            END IF;
        ELSE
            RAISE EXCEPTION 'An invitation can only be accepted, declined or withdrawn.';
        END IF;

        NEW.responded_at := TIMEZONE('utc', NOW());
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_validate_invitation_mutation ON public.invitations;
CREATE TRIGGER trg_validate_invitation_mutation
    BEFORE INSERT OR UPDATE ON public.invitations
    FOR EACH ROW EXECUTE PROCEDURE public.validate_invitation_mutation();

-- Catalog rows keep their owner and their timestamps; price, delivery and
-- revision limits are already CHECK constraints on the table.
CREATE OR REPLACE FUNCTION public.touch_service_package()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        NEW.freelancer_id := OLD.freelancer_id;
        NEW.created_at := OLD.created_at;
        NEW.updated_at := TIMEZONE('utc', NOW());
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_touch_service_package ON public.service_packages;
CREATE TRIGGER trg_touch_service_package
    BEFORE INSERT OR UPDATE ON public.service_packages
    FOR EACH ROW EXECUTE PROCEDURE public.touch_service_package();

-- ----------------------------------------------------------------------------
-- 9. TRANSACTIONAL RPC: ATOMIC PROPOSAL ACCEPTANCE & CONTRACT CREATION
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 9a. PROPOSAL REVIEW (SHORTLIST / DECLINE) — CLIENT ONLY
-- ----------------------------------------------------------------------------
-- Hiring goes through accept_proposal_and_create_contract() above, which is
-- the only path that creates a contract. This function covers the two cheaper
-- decisions a client makes while a job is still open: shortlist a bid so the
-- freelancer knows it is in the running, or decline it so they can move on.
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

GRANT EXECUTE ON FUNCTION public.set_proposal_status(UUID, proposal_status) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9b. WORKER & CLIENT RECORDS
-- ----------------------------------------------------------------------------
-- Public worker record: completed/active counts, ratings and recent completed
-- job titles. Earnings and client identities stay private. Clients use this
-- before hiring; the worker's own dashboard adds the private earnings view.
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

-- Public client record: how many projects the client posted, how many were
-- hired and how many completed. No spend, budgets or freelancer names.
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

-- The signed-in user's full record. Worker earnings and the client's own
-- project/hire history are private and never returned by the public functions.
CREATE OR REPLACE FUNCTION public.get_my_record()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_profile JSONB;
    v_worker JSONB;
    v_worker_private JSONB;
    v_client_summary JSONB;
    v_recent_jobs JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Please sign in to view your record.';
    END IF;

    SELECT jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'role', p.role,
        'title', p.title,
        'avatar_url', p.avatar_url,
        'member_since', p.created_at
    ) INTO v_profile
    FROM public.public_profiles p
    WHERE p.id = v_uid;

    v_worker := public.get_worker_record(v_uid);

    SELECT jsonb_build_object(
        'total_earned', COALESCE(SUM(c.agreed_amount) FILTER (WHERE c.status = 'completed' OR j.status = 'completed'), 0),
        'recent', COALESCE((
            SELECT jsonb_agg(item ORDER BY completed_at DESC)
            FROM (
                SELECT jsonb_build_object(
                    'job_id', j2.id,
                    'title', j2.title,
                    'category', j2.category,
                    'amount', c2.agreed_amount,
                    'completed_at', COALESCE(c2.updated_at, j2.updated_at)
                ) AS item,
                COALESCE(c2.updated_at, j2.updated_at) AS completed_at
                FROM public.contracts c2
                JOIN public.jobs j2 ON j2.id = c2.job_id
                WHERE c2.freelancer_id = v_uid
                  AND (c2.status = 'completed' OR j2.status = 'completed')
                ORDER BY COALESCE(c2.updated_at, j2.updated_at) DESC
                LIMIT 10
            ) r
        ), '[]'::jsonb)
    ) INTO v_worker_private
    FROM public.contracts c
    JOIN public.jobs j ON j.id = c.job_id
    WHERE c.freelancer_id = v_uid;

    IF v_worker IS NOT NULL THEN
        v_worker := v_worker || jsonb_build_object(
            'earnings', COALESCE((v_worker_private->>'total_earned')::NUMERIC, 0),
            'recent', COALESCE(v_worker_private->'recent', '[]'::jsonb)
        );
    END IF;

    SELECT jsonb_build_object(
        'jobs_posted', COUNT(*) FILTER (WHERE j.status <> 'draft'),
        'open_jobs', COUNT(*) FILTER (WHERE j.status = 'open'),
        'in_progress_jobs', COUNT(*) FILTER (WHERE j.status = 'in_progress'),
        'completed_jobs', COUNT(*) FILTER (WHERE j.status = 'completed'),
        'cancelled_jobs', COUNT(*) FILTER (WHERE j.status = 'cancelled'),
        'hires', (SELECT COUNT(*) FROM public.contracts c WHERE c.client_id = v_uid),
        'total_spent', COALESCE((SELECT SUM(c.agreed_amount) FROM public.contracts c WHERE c.client_id = v_uid AND c.status = 'completed'), 0),
        'active_contracts', (SELECT COUNT(*) FROM public.contracts c WHERE c.client_id = v_uid AND c.status = 'active')
    ) INTO v_client_summary
    FROM public.jobs j
    WHERE j.client_id = v_uid;

    SELECT COALESCE(jsonb_agg(item ORDER BY created_at DESC), '[]'::jsonb)
    INTO v_recent_jobs
    FROM (
        SELECT jsonb_build_object(
            'job_id', j.id,
            'title', j.title,
            'status', j.status,
            'created_at', j.created_at,
            'budget_min', j.budget_min,
            'budget_max', j.budget_max,
            'contract_status', c.status,
            'contract_amount', c.agreed_amount,
            'hired_freelancer', CASE WHEN f.id IS NULL THEN NULL ELSE jsonb_build_object('id', f.id, 'full_name', f.full_name) END
        ) AS item,
        j.created_at
        FROM public.jobs j
        LEFT JOIN public.contracts c ON c.job_id = j.id AND c.client_id = v_uid
        LEFT JOIN public.public_profiles f ON f.id = c.freelancer_id
        WHERE j.client_id = v_uid
        ORDER BY j.created_at DESC
        LIMIT 20
    ) recent;

    RETURN jsonb_build_object(
        'profile', v_profile,
        'worker', v_worker,
        'client', jsonb_build_object('summary', v_client_summary, 'recent_jobs', v_recent_jobs)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_record() TO authenticated;

-- Client sign-off. Completing the contract closes the job and moves both
-- records forward atomically. Only the client (or an admin) may call it.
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

GRANT EXECUTE ON FUNCTION public.complete_contract(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9a. CONTRACT CANCELLATION AND DISPUTES
-- ----------------------------------------------------------------------------
-- Either party can stop an engagement that is not going ahead, and either party
-- can put one under review. Both are recorded on the contract so the portal and
-- the record agree; neither moves money, because payments are direct.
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

GRANT EXECUTE ON FUNCTION public.cancel_contract(UUID) TO authenticated;

-- Legacy no-reason entry point, kept for pages cached before the written case
-- existed. It delegates so every disputed contract has a case an admin can
-- resolve; the portal calls the reason-carrying open_contract_dispute().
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

-- The reason-carrying version of the same action. The portal calls this so the
-- record says *why* the engagement is under review, and one open case per
-- contract is enforced by disputes_one_open_idx. No money moves: the contract
-- status changes, the job stays in progress.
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

GRANT EXECUTE ON FUNCTION public.open_contract_dispute(UUID, TEXT) TO authenticated;

-- An admin closes a case with a written outcome. `withdrawn` returns the
-- contract to active so the work can continue; every other outcome ends the
-- engagement as cancelled, because the platform cannot move money and a
-- "resolved" case must not look like a live contract. A note is required for
-- every outcome except a withdrawal.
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

GRANT EXECUTE ON FUNCTION public.resolve_dispute(UUID, TEXT, TEXT) TO authenticated;

-- Both parties hear about a case, and about its outcome. The writer is
-- SECURITY DEFINER because a member must not be able to post a notification
-- into someone else's list; notify_user() is the only writer.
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

-- ----------------------------------------------------------------------------
-- 10. ADMIN PROVISIONING (RESTRICTED EXECUTION)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.provision_admin_user(target_user_id UUID)
RETURNS VOID AS $$
BEGIN
    UPDATE public.profiles
    SET role = 'admin'::user_role, is_verified = TRUE, updated_at = TIMEZONE('utc', NOW())
    WHERE id = target_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.provision_admin_user(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.provision_admin_user(UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_admin_user(UUID) TO service_role;

-- ----------------------------------------------------------------------------
-- 10b. ADMIN OVERVIEW RPC (OWNER KPI COUNTERS)
-- ----------------------------------------------------------------------------
-- admin.html calls this on load to fill its KPI tiles. Aggregates in the
-- database so the dashboard does not have to pull every row, and refuses to
-- run for anyone who is not the owner.
CREATE OR REPLACE FUNCTION public.admin_overview()
RETURNS JSONB AS $$
DECLARE
    result JSONB;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Unauthorized: admin_overview is owner-only.' USING ERRCODE = '42501';
    END IF;

    SELECT jsonb_build_object(
        'workers',          (SELECT COUNT(*) FROM public.profiles WHERE role = 'freelancer'),
        'clients',          (SELECT COUNT(*) FROM public.profiles WHERE role = 'client'),
        'verified_workers', (SELECT COUNT(*) FROM public.profiles WHERE role = 'freelancer' AND is_verified),
        'open_jobs',        (SELECT COUNT(*) FROM public.jobs WHERE status = 'open'),
        'proposals',        (SELECT COUNT(*) FROM public.proposals),
        'active_contracts', (SELECT COUNT(*) FROM public.contracts WHERE status = 'active'),
        'contract_value',   (SELECT COALESCE(SUM(agreed_amount), 0) FROM public.contracts)
    ) INTO result;

    RETURN result;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.admin_overview() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_overview() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_profiles() TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_talent ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Profiles: public directory read for non-sensitive data, owner/admin update.
-- This row policy is paired with the column grants above: `email` and
-- `phone_number` are not granted to anon/authenticated, so a direct table
-- read can only see the safe directory columns. The public directory uses
-- `public_profiles`; the admin uses `admin_profiles` for email.
DROP POLICY IF EXISTS "Public can view basic profiles" ON public.profiles;
CREATE POLICY "Public can view basic profiles" 
ON public.profiles FOR SELECT 
USING (true);

DROP POLICY IF EXISTS "Users can update own profile only" ON public.profiles;
CREATE POLICY "Users can update own profile only" 
ON public.profiles FOR UPDATE 
TO authenticated 
USING ((select auth.uid()) = id OR (select public.is_admin()))
WITH CHECK ((select auth.uid()) = id OR (select public.is_admin()));

-- Jobs RLS
DROP POLICY IF EXISTS "Viewable jobs policy" ON public.jobs;
DROP POLICY IF EXISTS jobs_read ON public.jobs;
DROP POLICY IF EXISTS "Viewable jobs policy" ON public.jobs;
DROP POLICY IF EXISTS jobs_public_read ON public.jobs;
DROP POLICY IF EXISTS jobs_member_read ON public.jobs;
CREATE POLICY jobs_public_read
ON public.jobs FOR SELECT
TO anon
USING (status IN ('open', 'in_progress', 'completed'));

CREATE POLICY jobs_member_read
ON public.jobs FOR SELECT
TO authenticated
USING (
    status IN ('open', 'in_progress', 'completed')
    OR client_id = (select auth.uid())
    OR (select public.is_admin())
);

DROP POLICY IF EXISTS "Clients can create jobs" ON public.jobs;
CREATE POLICY "Clients can create jobs" 
ON public.jobs FOR INSERT 
TO authenticated 
WITH CHECK (
    (select auth.uid()) = client_id AND
    EXISTS (SELECT 1 FROM public.profiles WHERE id = (select auth.uid()) AND (role = 'client' OR role = 'admin'))
);

DROP POLICY IF EXISTS "Clients can update own jobs" ON public.jobs;
CREATE POLICY "Clients can update own jobs" 
ON public.jobs FOR UPDATE 
TO authenticated 
USING ((select auth.uid()) = client_id OR (select public.is_admin()))
WITH CHECK ((select auth.uid()) = client_id OR (select public.is_admin()));

DROP POLICY IF EXISTS "Clients can delete own draft or open jobs" ON public.jobs;
CREATE POLICY "Clients can delete own draft or open jobs" 
ON public.jobs FOR DELETE 
TO authenticated 
USING (
    ((select auth.uid()) = client_id AND status IN ('draft', 'open'))
    OR (select public.is_admin())
);

-- Job Attachments RLS
DROP POLICY IF EXISTS "View attachments policy" ON public.job_attachments;
CREATE POLICY "View attachments policy" 
ON public.job_attachments FOR SELECT 
USING (
    EXISTS (
        SELECT 1 FROM public.jobs 
        WHERE jobs.id = job_attachments.job_id 
        AND (
            jobs.status IN ('open', 'in_progress', 'completed')
            OR jobs.client_id = (select auth.uid())
            OR (select public.is_admin())
        )
    )
);

DROP POLICY IF EXISTS "Job owners can upload attachments" ON public.job_attachments;
CREATE POLICY "Job owners can upload attachments" 
ON public.job_attachments FOR INSERT 
TO authenticated 
WITH CHECK (
    (select auth.uid()) = uploaded_by AND
    EXISTS (
        SELECT 1 FROM public.jobs 
        WHERE jobs.id = job_attachments.job_id 
        AND (jobs.client_id = (select auth.uid()) OR (select public.is_admin()))
    )
);

DROP POLICY IF EXISTS "Job owners can delete attachments" ON public.job_attachments;
CREATE POLICY "Job owners can delete attachments" 
ON public.job_attachments FOR DELETE 
TO authenticated 
USING (
    (select auth.uid()) = uploaded_by OR 
    EXISTS (SELECT 1 FROM public.jobs WHERE jobs.id = job_attachments.job_id AND jobs.client_id = (select auth.uid())) OR
    (select public.is_admin())
);

-- File Transfers RLS (in-site send / receive)
-- A participant sees a file when they uploaded it, own the project, hold the
-- active contract on it, or are an admin. Uploads are allowed to the project
-- owner, an active-contract freelancer or a freelancer with a live proposal;
-- only the uploader (or an admin) may remove a row, and storage objects are
-- gated by the matching policies in section 12.
DROP POLICY IF EXISTS "Participants can view project files" ON public.file_transfers;
CREATE POLICY "Participants can view project files"
ON public.file_transfers FOR SELECT
TO authenticated
USING (uploaded_by = (select auth.uid()) OR public.can_access_job_files(job_id::TEXT));

DROP POLICY IF EXISTS file_transfers_insert ON public.file_transfers;
DROP POLICY IF EXISTS "Participants can upload project files" ON public.file_transfers;
DROP POLICY IF EXISTS "Participants can upload project files" ON public.file_transfers;
DROP POLICY IF EXISTS file_transfers_insert ON public.file_transfers;
CREATE POLICY file_transfers_insert
ON public.file_transfers FOR INSERT
TO authenticated
WITH CHECK (
    uploaded_by = (select auth.uid())
    AND public.can_upload_job_files(job_id::TEXT)
    AND scan_status = 'pending'
    AND scan_engine IS NULL
    AND scan_detail IS NULL
    AND scan_report_url IS NULL
    AND scanned_at IS NULL
    AND storage_path LIKE job_id::TEXT || '/%'
);

DROP POLICY IF EXISTS "Uploaders can remove their files" ON public.file_transfers;
CREATE POLICY "Uploaders can remove their files"
ON public.file_transfers FOR DELETE
TO authenticated
USING (uploaded_by = (select auth.uid()) OR (select public.is_admin()));

-- Proposals RLS
DROP POLICY IF EXISTS "Proposals viewable by submitter, client, or admin" ON public.proposals;
CREATE POLICY "Proposals viewable by submitter, client, or admin" 
ON public.proposals FOR SELECT 
TO authenticated 
USING (
    freelancer_id = (select auth.uid()) 
    OR EXISTS (SELECT 1 FROM public.jobs WHERE jobs.id = proposals.job_id AND jobs.client_id = (select auth.uid()))
    OR (select public.is_admin())
);

DROP POLICY IF EXISTS "Freelancers can submit proposal to open jobs" ON public.proposals;
CREATE POLICY "Freelancers can submit proposal to open jobs" 
ON public.proposals FOR INSERT 
TO authenticated 
WITH CHECK (
    (select auth.uid()) = freelancer_id AND
    EXISTS (SELECT 1 FROM public.profiles WHERE id = (select auth.uid()) AND (role = 'freelancer' OR role = 'admin')) AND
    EXISTS (SELECT 1 FROM public.jobs WHERE jobs.id = proposals.job_id AND jobs.status = 'open')
);

DROP POLICY IF EXISTS "Freelancers can update or withdraw own proposal" ON public.proposals;
CREATE POLICY "Freelancers can update or withdraw own proposal" 
ON public.proposals FOR UPDATE 
TO authenticated 
USING (
    (freelancer_id = (select auth.uid()) AND status IN ('submitted', 'shortlisted'))
    OR (select public.is_admin())
)
WITH CHECK (
    (freelancer_id = (select auth.uid()) AND status IN ('submitted', 'shortlisted', 'withdrawn'))
    OR (select public.is_admin())
);

-- Contracts RLS
DROP POLICY IF EXISTS "Contracts viewable by involved parties or admin" ON public.contracts;
CREATE POLICY "Contracts viewable by involved parties or admin" 
ON public.contracts FOR SELECT 
TO authenticated 
USING (
    client_id = (select auth.uid()) OR 
    freelancer_id = (select auth.uid()) OR 
    (select public.is_admin())
);

DROP POLICY IF EXISTS "No direct client insert on contracts" ON public.contracts;
CREATE POLICY "No direct client insert on contracts" 
ON public.contracts FOR INSERT 
TO authenticated 
WITH CHECK ((select public.is_admin()));

-- Contact messages: write-only for visitors, owner-only to read or manage.
DROP POLICY IF EXISTS "Anyone can submit a contact message" ON public.contact_messages;
CREATE POLICY "Anyone can submit a contact message"
ON public.contact_messages FOR INSERT
TO anon, authenticated
WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Only admin can read contact messages" ON public.contact_messages;
CREATE POLICY "Only admin can read contact messages"
ON public.contact_messages FOR SELECT
TO authenticated
USING ((select public.is_admin()));

DROP POLICY IF EXISTS "Only admin can update contact messages" ON public.contact_messages;
CREATE POLICY "Only admin can update contact messages"
ON public.contact_messages FOR UPDATE
TO authenticated
USING ((select public.is_admin()))
WITH CHECK ((select public.is_admin()));

DROP POLICY IF EXISTS "Only admin can delete contact messages" ON public.contact_messages;
CREATE POLICY "Only admin can delete contact messages"
ON public.contact_messages FOR DELETE
TO authenticated
USING ((select public.is_admin()));

-- Reviews: public to read, participant-only to write, immutable once written.
DROP POLICY IF EXISTS "Reviews are public" ON public.reviews;
CREATE POLICY "Reviews are public"
ON public.reviews FOR SELECT
TO anon, authenticated
USING (TRUE);

-- A review is only possible after a completed contract, only about the other
-- party to that contract, and only once. The earlier policy accepted a review
-- with no contract at all, for any member, which let anyone inflate or sink a
-- rating that the talent directory publishes.
DROP POLICY IF EXISTS "Participants can review a contract" ON public.reviews;
DROP POLICY IF EXISTS "Participants can review a completed contract" ON public.reviews;
CREATE POLICY "Participants can review a completed contract"
ON public.reviews FOR INSERT
TO authenticated
WITH CHECK (
    reviewer_id = (select auth.uid())
    AND contract_id IS NOT NULL
    AND reviewer_id <> reviewee_id
    AND EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = reviews.contract_id
          AND c.status = 'completed'
          AND (
              (c.client_id = (select auth.uid()) AND c.freelancer_id = reviews.reviewee_id)
              OR (c.freelancer_id = (select auth.uid()) AND c.client_id = reviews.reviewee_id)
          )
    )
);

DROP POLICY IF EXISTS "Admins can delete reviews" ON public.reviews;
CREATE POLICY "Admins can delete reviews"
ON public.reviews FOR DELETE
TO authenticated
USING ((select public.is_admin()));

-- Contract milestones: the client and the freelancer share one checklist.
-- The policy decides who may touch a row; validate_milestone_mutation()
-- decides which status moves each of them may make.
DROP POLICY IF EXISTS "Contract parties can read milestones" ON public.contract_milestones;
CREATE POLICY "Contract parties can read milestones"
ON public.contract_milestones FOR SELECT
TO authenticated
USING (
    (select public.is_admin())
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_milestones.contract_id
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
);

DROP POLICY IF EXISTS "Contract parties can add milestones" ON public.contract_milestones;
CREATE POLICY "Contract parties can add milestones"
ON public.contract_milestones FOR INSERT
TO authenticated
WITH CHECK (
    created_by = (select auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_milestones.contract_id
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
);

DROP POLICY IF EXISTS "Contract parties can update milestones" ON public.contract_milestones;
CREATE POLICY "Contract parties can update milestones"
ON public.contract_milestones FOR UPDATE
TO authenticated
USING (
    (select public.is_admin())
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_milestones.contract_id
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
)
WITH CHECK (
    (select public.is_admin())
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_milestones.contract_id
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
);

DROP POLICY IF EXISTS "Contract parties can remove milestones" ON public.contract_milestones;
CREATE POLICY "Contract parties can remove milestones"
ON public.contract_milestones FOR DELETE
TO authenticated
USING (
    (select public.is_admin())
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_milestones.contract_id
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
);

-- Private conversations may be opened by the client who owns an open
-- project, or by a freelancer who has a proposal/invitation relationship to it.
DROP POLICY IF EXISTS conversations_read_participant ON public.conversations;
CREATE POLICY conversations_read_participant ON public.conversations
FOR SELECT TO authenticated
USING (client_id = (select auth.uid()) OR freelancer_id = (select auth.uid()));

DROP POLICY IF EXISTS conversations_start_related_project ON public.conversations;
CREATE POLICY conversations_start_related_project ON public.conversations
FOR INSERT TO authenticated
WITH CHECK (
    (
        client_id = (select auth.uid())
        AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = (select auth.uid()) AND p.role = 'client'
        )
        AND EXISTS (
            SELECT 1 FROM public.jobs j
            WHERE j.id = conversations.job_id
              AND j.client_id = (select auth.uid())
              AND (
                  j.status IN ('open', 'in_progress')
                  OR EXISTS (
                      SELECT 1 FROM public.contracts c
                      WHERE c.job_id = j.id
                        AND c.client_id = (select auth.uid())
                        AND c.freelancer_id = conversations.freelancer_id
                  )
              )
        )
        AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = conversations.freelancer_id AND p.role = 'freelancer'
        )
    )
    OR
    (
        freelancer_id = (select auth.uid())
        AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = (select auth.uid()) AND p.role = 'freelancer'
        )
        AND EXISTS (
            SELECT 1 FROM public.jobs j
            WHERE j.id = conversations.job_id
              AND j.client_id = conversations.client_id
              AND (
                  j.status IN ('open', 'in_progress')
                  OR EXISTS (
                      SELECT 1 FROM public.contracts c
                      WHERE c.job_id = j.id
                        AND c.client_id = conversations.client_id
                        AND c.freelancer_id = (select auth.uid())
                  )
              )
        )
        AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = conversations.client_id AND p.role = 'client'
        )
        AND (
            EXISTS (
                SELECT 1 FROM public.proposals p
                WHERE p.job_id = conversations.job_id
                  AND p.freelancer_id = (select auth.uid())
                  AND p.status IN ('submitted', 'shortlisted', 'accepted')
            )
            OR EXISTS (
                SELECT 1 FROM public.invitations i
                WHERE i.job_id = conversations.job_id
                  AND i.freelancer_id = (select auth.uid())
                  AND i.status IN ('invited', 'accepted')
            )
        )
    )
);

-- Message bodies are private to their sender and recipient. The trigger below
-- verifies the pair against the conversation/contract, not just caller input.
DROP POLICY IF EXISTS "Contract parties can read messages" ON public.messages;
DROP POLICY IF EXISTS "Contract parties can send messages" ON public.messages;
DROP POLICY IF EXISTS messages_read_own ON public.messages;
DROP POLICY IF EXISTS messages_insert_own ON public.messages;
DROP POLICY IF EXISTS messages_read_participant ON public.messages;
DROP POLICY IF EXISTS messages_send_participant ON public.messages;
CREATE POLICY messages_read_participant ON public.messages
FOR SELECT TO authenticated
USING (
    sender_id = (select auth.uid())
    OR recipient_id = (select auth.uid())
);

CREATE POLICY messages_send_participant ON public.messages
FOR INSERT TO authenticated
WITH CHECK (
    sender_id = (select auth.uid())
    AND (
        (
            conversation_id IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.conversations c
                WHERE c.id = messages.conversation_id
                  AND (
                      (c.client_id = (select auth.uid()) AND c.freelancer_id = messages.recipient_id)
                      OR (c.freelancer_id = (select auth.uid()) AND c.client_id = messages.recipient_id)
                  )
            )
        )
        OR
        (
            conversation_id IS NULL
            AND contract_id IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.contracts c
                WHERE c.id = messages.contract_id
                  AND (
                      (c.client_id = (select auth.uid()) AND c.freelancer_id = messages.recipient_id)
                      OR (c.freelancer_id = (select auth.uid()) AND c.client_id = messages.recipient_id)
                  )
            )
        )
    )
);

DROP POLICY IF EXISTS messages_mark_read ON public.messages;
CREATE POLICY messages_mark_read ON public.messages
FOR UPDATE TO authenticated
USING (recipient_id = (select auth.uid()))
WITH CHECK (recipient_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.validate_marketplace_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_client_id UUID;
    v_freelancer_id UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF auth.uid() IS NULL OR auth.uid() <> OLD.recipient_id THEN
            RAISE EXCEPTION 'Only the recipient can mark a message as read.' USING ERRCODE = '42501';
        END IF;
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.contract_id IS DISTINCT FROM OLD.contract_id
           OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
           OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
           OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
           OR NEW.body IS DISTINCT FROM OLD.body
           OR NEW.created_at IS DISTINCT FROM OLD.created_at
           OR OLD.read_at IS NOT NULL
           OR NEW.read_at IS NULL THEN
            RAISE EXCEPTION 'Messages are immutable; only the first read receipt may be recorded.' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    IF auth.uid() IS NULL OR NEW.sender_id <> auth.uid() THEN
        RAISE EXCEPTION 'The signed-in member must be the message sender.' USING ERRCODE = '42501';
    END IF;
    IF NEW.sender_id = NEW.recipient_id OR char_length(btrim(NEW.body)) NOT BETWEEN 1 AND 2000 THEN
        RAISE EXCEPTION 'Message recipient or body is invalid.' USING ERRCODE = '23514';
    END IF;

    IF NEW.conversation_id IS NOT NULL THEN
        SELECT client_id, freelancer_id
          INTO v_client_id, v_freelancer_id
          FROM public.conversations
         WHERE id = NEW.conversation_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = '23503';
        END IF;
        IF NOT (
            (NEW.sender_id = v_client_id AND NEW.recipient_id = v_freelancer_id)
            OR (NEW.sender_id = v_freelancer_id AND NEW.recipient_id = v_client_id)
        ) THEN
            RAISE EXCEPTION 'Only the two conversation participants can message each other.' USING ERRCODE = '42501';
        END IF;
        IF NEW.contract_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.contracts c
            JOIN public.conversations cv ON cv.id = NEW.conversation_id
            WHERE c.id = NEW.contract_id
              AND c.job_id = cv.job_id
              AND c.client_id = cv.client_id
              AND c.freelancer_id = cv.freelancer_id
        ) THEN
            RAISE EXCEPTION 'The contract does not belong to this conversation.' USING ERRCODE = '42501';
        END IF;
    ELSIF NEW.contract_id IS NOT NULL THEN
        SELECT client_id, freelancer_id
          INTO v_client_id, v_freelancer_id
          FROM public.contracts
         WHERE id = NEW.contract_id;
        IF NOT FOUND OR NOT (
            (NEW.sender_id = v_client_id AND NEW.recipient_id = v_freelancer_id)
            OR (NEW.sender_id = v_freelancer_id AND NEW.recipient_id = v_client_id)
        ) THEN
            RAISE EXCEPTION 'Only the two contract parties can message each other.' USING ERRCODE = '42501';
        END IF;
    ELSE
        RAISE EXCEPTION 'A message must belong to a conversation or contract.' USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_marketplace_message ON public.messages;
CREATE TRIGGER validate_marketplace_message
BEFORE INSERT OR UPDATE ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.validate_marketplace_message();

-- Update the private inbox preview and notify only the recipient. The function
-- is trigger-only and cannot be called as a public RPC.
CREATE OR REPLACE FUNCTION public.touch_conversation_after_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.uid() IS NULL OR NEW.sender_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Message notification requires the authenticated sender.' USING ERRCODE = '42501';
    END IF;

    IF NEW.conversation_id IS NOT NULL THEN
        UPDATE public.conversations
           SET last_message_at = NEW.created_at,
               last_message_preview = left(regexp_replace(NEW.body, '[[:space:]]+', ' ', 'g'), 180),
               updated_at = NEW.created_at
         WHERE id = NEW.conversation_id;
    END IF;

    -- The conversation-creation trigger already notified the recipient about
    -- the first message/thread. Later messages get their own generic alert.
    IF NEW.conversation_id IS NULL OR (
        SELECT count(*) FROM public.messages WHERE conversation_id = NEW.conversation_id
    ) > 1 THEN
        INSERT INTO public.notifications (user_id, type, title, body, link)
        VALUES (
            NEW.recipient_id,
            'message',
            'New private message',
            'You have a new private message.',
            CASE WHEN NEW.conversation_id IS NOT NULL
                 THEN 'messages.html?conversation=' || NEW.conversation_id::text
                 ELSE 'messages.html?contract=' || NEW.contract_id::text
            END
        );
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.touch_conversation_after_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS touch_conversation_after_message ON public.messages;
CREATE TRIGGER touch_conversation_after_message
AFTER INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.touch_conversation_after_message();

-- Starting a conversation notifies the other participant even when the
-- initiator has not sent the first message yet.
CREATE OR REPLACE FUNCTION public.notify_new_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_recipient UUID;
BEGIN
    IF auth.uid() = NEW.client_id THEN
        v_recipient := NEW.freelancer_id;
    ELSIF auth.uid() = NEW.freelancer_id THEN
        v_recipient := NEW.client_id;
    ELSE
        RAISE EXCEPTION 'Only a conversation participant can create the conversation.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.notifications (user_id, type, title, body, link)
    VALUES (
        v_recipient,
        'message',
        'New interview conversation',
        'A project participant has started a private conversation.',
        'messages.html?conversation=' || NEW.id::text
    );
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_new_conversation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_new_conversation ON public.conversations;
CREATE TRIGGER notify_new_conversation
AFTER INSERT ON public.conversations
FOR EACH ROW EXECUTE FUNCTION public.notify_new_conversation();

-- Realtime Postgres Changes is used for persisted messages. Private Broadcast
-- and Presence are used only for ephemeral typing/online state.
-- Supabase manages realtime.messages under a reserved owner role. Do not
-- attempt to alter its RLS/grants from the project migration. Persisted message
-- delivery uses public.messages in supabase_realtime and participant RLS.
-- Ephemeral Presence/Broadcast is deferred until managed authorization can be
-- configured by a supported owner-level path.


DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages') THEN
            EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.messages';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'conversations') THEN
            EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations';
        END IF;
    END IF;
EXCEPTION WHEN undefined_table OR feature_not_supported THEN
    NULL;
END;
$$;

-- Saved jobs: the freelancer's own shortlist, invisible to everyone else.
-- A saved search is private to the member who created it, like a shortlist.
DROP POLICY IF EXISTS "Members manage their job alerts" ON public.job_alerts;
CREATE POLICY "Members manage their job alerts"
ON public.job_alerts FOR ALL
TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (user_id = (select auth.uid()));

REVOKE ALL ON public.job_alerts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.job_alerts TO authenticated;

DROP POLICY IF EXISTS "Members manage their saved jobs" ON public.saved_jobs;
CREATE POLICY "Members manage their saved jobs"
ON public.saved_jobs FOR ALL
TO authenticated
USING (freelancer_id = (select auth.uid()) OR (select public.is_admin()))
WITH CHECK (freelancer_id = (select auth.uid()));

-- Saved talent: the client's own shortlist. The CHECK on the table stops a
-- member saving themselves, so the row always names two different people.
DROP POLICY IF EXISTS "Clients manage their saved talent" ON public.saved_talent;
CREATE POLICY "Clients manage their saved talent"
ON public.saved_talent FOR ALL
TO authenticated
USING (client_id = (select auth.uid()) OR (select public.is_admin()))
WITH CHECK (client_id = (select auth.uid()));

-- Invitations: both parties see the row, only the job owner may create one
-- (also enforced by validate_invitation_mutation), and only the invited
-- freelancer or the owning client may change its answer.
DROP POLICY IF EXISTS "Invitation parties can read invitations" ON public.invitations;
CREATE POLICY "Invitation parties can read invitations"
ON public.invitations FOR SELECT
TO authenticated
USING (client_id = (select auth.uid()) OR freelancer_id = (select auth.uid()) OR (select public.is_admin()));

DROP POLICY IF EXISTS "Clients can send invitations" ON public.invitations;
CREATE POLICY "Clients can send invitations"
ON public.invitations FOR INSERT
TO authenticated
WITH CHECK (
    client_id = (select auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = invitations.job_id AND j.client_id = (select auth.uid())
    )
);

DROP POLICY IF EXISTS "Parties can answer an invitation" ON public.invitations;
CREATE POLICY "Parties can answer an invitation"
ON public.invitations FOR UPDATE
TO authenticated
USING (client_id = (select auth.uid()) OR freelancer_id = (select auth.uid()) OR (select public.is_admin()))
WITH CHECK (client_id = (select auth.uid()) OR freelancer_id = (select auth.uid()) OR (select public.is_admin()));

DROP POLICY IF EXISTS "Clients can delete their invitation" ON public.invitations;
CREATE POLICY "Clients can delete their invitation"
ON public.invitations FOR DELETE
TO authenticated
USING (client_id = (select auth.uid()) OR (select public.is_admin()));

-- Project Catalog: an active package is public so a visitor can browse and a
-- signed-out reader can see prices. Only the owning freelancer may write.
DROP POLICY IF EXISTS "Active packages are public" ON public.service_packages;
DROP POLICY IF EXISTS "Active packages are public" ON public.service_packages;
DROP POLICY IF EXISTS "Active packages and owners can read" ON public.service_packages;
DROP POLICY IF EXISTS service_packages_public_read ON public.service_packages;
DROP POLICY IF EXISTS service_packages_member_read ON public.service_packages;
CREATE POLICY service_packages_public_read
ON public.service_packages FOR SELECT
TO anon
USING (is_active = TRUE);

CREATE POLICY service_packages_member_read
ON public.service_packages FOR SELECT
TO authenticated
USING (
    is_active = TRUE
    OR freelancer_id = (select auth.uid())
    OR (select public.is_admin())
);

DROP POLICY IF EXISTS "Freelancers manage their own packages" ON public.service_packages;
CREATE POLICY "Freelancers manage their own packages"
ON public.service_packages FOR ALL
TO authenticated
USING (freelancer_id = (select auth.uid()) OR (select public.is_admin()))
WITH CHECK (
    freelancer_id = (select auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (select auth.uid()) AND p.role IN ('freelancer', 'admin')
    )
);

-- Notifications: read, mark read and dismiss your own. There is deliberately
-- no INSERT policy — only notify_user() (SECURITY DEFINER) writes a row, so a
-- member cannot push a notification into somebody else's list.
DROP POLICY IF EXISTS "Members read their notifications" ON public.notifications;
CREATE POLICY "Members read their notifications"
ON public.notifications FOR SELECT
TO authenticated
USING (user_id = (select auth.uid()) OR (select public.is_admin()));

DROP POLICY IF EXISTS "Members update their notifications" ON public.notifications;
CREATE POLICY "Members update their notifications"
ON public.notifications FOR UPDATE
TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Members delete their notifications" ON public.notifications;
CREATE POLICY "Members delete their notifications"
ON public.notifications FOR DELETE
TO authenticated
USING (user_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- 11b. DISPUTES AND JOB REPORTS POLICIES
-- ----------------------------------------------------------------------------
-- Disputes: the two parties and an admin read the case. Only a party opens
-- one, and `open_contract_dispute()` (§9a) is the path that also flips the
-- contract; the insert policy is a second gate for a direct PostgREST write.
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

-- No INSERT policy: the write privilege is revoked above and the case is
-- created by open_contract_dispute(). Keeping a policy here would describe a
-- path that must not exist.
DROP POLICY IF EXISTS disputes_party_open ON public.disputes;

DROP POLICY IF EXISTS disputes_admin_update ON public.disputes;
CREATE POLICY disputes_admin_update ON public.disputes FOR UPDATE
TO authenticated
USING ((select public.is_admin()))
WITH CHECK ((select public.is_admin()));

-- Job reports: anyone may report, including a signed-out visitor, but a
-- signed-in reporter cannot file under someone else's account. Only an admin
-- reads the queue or records a decision.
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

-- ----------------------------------------------------------------------------
-- 12. STORAGE BUCKET FOR IN-SITE FILE TRANSFER
-- ----------------------------------------------------------------------------
-- Objects live under a folder per project (`<job_id>/<uuid>-<name>`). The
-- bucket is private: reading and writing require an authenticated participant,
-- and the path's first segment is checked against the same participant rule
-- used for the file_transfers table, so a client can only reach their own
-- projects' files and a freelancer only the projects they hold a contract on.
-- The bucket-level size and MIME allow-list are a second gate behind the
-- browser scanner; it stops a caller who bypasses the page from storing an
-- executable or an oversized object through the Storage API.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'job-attachments',
    'job-attachments',
    FALSE,
    26214400,
    ARRAY[
        'application/pdf',
        'image/png', 'image/jpeg', 'image/gif', 'image/webp',
        'application/zip',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.oasis.opendocument.text',
        'application/vnd.oasis.opendocument.spreadsheet',
        'application/vnd.oasis.opendocument.presentation',
        'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
        'text/plain', 'text/markdown', 'text/csv', 'text/tab-separated-values',
        'application/json', 'application/xml', 'text/xml', 'text/yaml', 'application/x-yaml'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Earlier setup scripts created a public read policy and an unrestricted
-- authenticated upload policy. Remove them before installing the participant
-- policies; leaving the public policy behind would make every project file
-- readable by anyone who knows its path.
DROP POLICY IF EXISTS "Public read job attachments" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated upload job attachments" ON storage.objects;

-- Reads: only a clean server-scan verdict authorizes the object, and the
-- metadata row must point at an object inside its own project folder. The
-- folder check stops a row from authorizing an object in another project.
DROP POLICY IF EXISTS "Project participants can read files" ON storage.objects;
DROP POLICY IF EXISTS "Project participants can read scanned files" ON storage.objects;
CREATE POLICY "Project participants can read scanned files"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'job-attachments'
    AND EXISTS (
        SELECT 1
        FROM public.file_transfers ft
        WHERE ft.storage_path = storage.objects.name
          AND ft.scan_status = 'clean'
          AND split_part(ft.storage_path, '/', 1) = ft.job_id::TEXT
          AND (
              ft.uploaded_by = (select auth.uid())
              OR public.can_access_job_files(ft.job_id::TEXT)
              OR (select public.is_admin())
          )
    )
);

-- Uploads: a participant may add files to their own project's folder.
DROP POLICY IF EXISTS "Project participants can upload files" ON storage.objects;
CREATE POLICY "Project participants can upload files"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'job-attachments'
    AND owner = (select auth.uid())
    AND public.can_upload_job_files((storage.foldername(name))[1])
);

-- Removals: the uploader or an admin may delete an object.
DROP POLICY IF EXISTS "Uploaders can delete their files" ON storage.objects;
CREATE POLICY "Uploaders can delete their files"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id = 'job-attachments'
    AND (owner = (select auth.uid()) OR (select public.is_admin()))
);

-- ----------------------------------------------------------------------------
-- 13. STORAGE BUCKET FOR FREELANCER RESUMES
-- ----------------------------------------------------------------------------
-- Each freelancer owns one object at `<user id>/resume.pdf` (uploaded with
-- upsert). The bucket is private: any authenticated user may read a resume
-- (clients reviewing talent), while writes are limited to the owner's folder.
-- The public_profiles view exposes only the display name and size.
INSERT INTO storage.buckets (id, name, public)
VALUES ('resumes', 'resumes', FALSE)
ON CONFLICT (id) DO UPDATE SET public = FALSE;

DROP POLICY IF EXISTS "Authenticated users can read resumes" ON storage.objects;
CREATE POLICY "Authenticated users can read resumes"
ON storage.objects FOR SELECT
TO authenticated
USING (bucket_id = 'resumes');

DROP POLICY IF EXISTS "Freelancers can upload their own resume" ON storage.objects;
CREATE POLICY "Freelancers can upload their own resume"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'resumes'
    AND owner = (select auth.uid())
    AND (storage.foldername(name))[1] = (select auth.uid())::text
);

DROP POLICY IF EXISTS "Freelancers can replace their own resume" ON storage.objects;
CREATE POLICY "Freelancers can replace their own resume"
ON storage.objects FOR UPDATE
TO authenticated
USING (
    bucket_id = 'resumes'
    AND owner = (select auth.uid())
    AND (storage.foldername(name))[1] = (select auth.uid())::text
)
WITH CHECK (
    bucket_id = 'resumes'
    AND owner = (select auth.uid())
    AND (storage.foldername(name))[1] = (select auth.uid())::text
);

DROP POLICY IF EXISTS "Freelancers can delete their own resume" ON storage.objects;
CREATE POLICY "Freelancers can delete their own resume"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id = 'resumes'
    AND owner = (select auth.uid())
);

-- ----------------------------------------------------------------------------
-- 14. VERIFICATION REQUESTS AND HOURLY TIMESHEETS
-- ----------------------------------------------------------------------------
-- Two things a buyer looks for before paying a stranger: proof that the person
-- is who they say, and a record of the hours worked. Both are built here as
-- records with a trail, and neither moves money.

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

-- 14a. Verification requests ---------------------------------------------------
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
USING (user_id = (select auth.uid()) OR (select public.is_admin()));

DROP POLICY IF EXISTS "Members request verification for themselves" ON public.verification_requests;
CREATE POLICY "Members request verification for themselves"
ON public.verification_requests FOR INSERT
TO authenticated
WITH CHECK (user_id = (select auth.uid()));

-- No UPDATE policy: decisions go through decide_verification(), so an admin
-- decision and the profile flip happen in one transaction.
DROP POLICY IF EXISTS "Members withdraw their own open request" ON public.verification_requests;
CREATE POLICY "Members withdraw their own open request"
ON public.verification_requests FOR DELETE
TO authenticated
USING ((user_id = (select auth.uid()) AND status = 'pending') OR (select public.is_admin()));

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

-- 14b. Hourly timesheets -------------------------------------------------------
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
-- `contract_timesheets_day_idx` is unique on (contract_id, work_date); Postgres
-- scans it backwards for `ORDER BY work_date DESC`, so a second DESC index on
-- the same columns only added write cost. Dropped for projects that have it.
DROP INDEX IF EXISTS public.contract_timesheets_contract_idx;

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

DROP TRIGGER IF EXISTS trg_validate_timesheet_mutation ON public.contract_timesheets;
CREATE TRIGGER trg_validate_timesheet_mutation
    BEFORE INSERT OR UPDATE OR DELETE ON public.contract_timesheets
    FOR EACH ROW EXECUTE PROCEDURE public.validate_timesheet_mutation();

DROP POLICY IF EXISTS "Contract parties read their timesheets" ON public.contract_timesheets;
CREATE POLICY "Contract parties read their timesheets"
ON public.contract_timesheets FOR SELECT
TO authenticated
USING (
    (select public.is_admin())
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_timesheets.contract_id
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
);

DROP POLICY IF EXISTS "Freelancers log their own hours" ON public.contract_timesheets;
CREATE POLICY "Freelancers log their own hours"
ON public.contract_timesheets FOR INSERT
TO authenticated
WITH CHECK (freelancer_id = (select auth.uid()));

DROP POLICY IF EXISTS "Clients review the hours on their contracts" ON public.contract_timesheets;
CREATE POLICY "Clients review the hours on their contracts"
ON public.contract_timesheets FOR UPDATE
TO authenticated
USING (
    (select public.is_admin())
    OR EXISTS (
        SELECT 1 FROM public.contracts c
        WHERE c.id = contract_timesheets.contract_id AND c.client_id = (select auth.uid())
    )
);

DROP POLICY IF EXISTS "A submitted day can be withdrawn" ON public.contract_timesheets;
CREATE POLICY "A submitted day can be withdrawn"
ON public.contract_timesheets FOR DELETE
TO authenticated
USING (
    (select public.is_admin())
    OR (freelancer_id = (select auth.uid()) AND status = 'submitted')
);

REVOKE ALL ON public.contract_timesheets FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contract_timesheets TO authenticated;


-- ----------------------------------------------------------------------------
-- 13. FUNCTION EXECUTION SURFACE
-- ----------------------------------------------------------------------------
-- PostgreSQL grants EXECUTE on every new function to PUBLIC, and Supabase's
-- default privileges grant it to anon and authenticated as well. Without the
-- block below, every trigger helper, internal RPC and maintenance function is
-- callable from a browser holding the publishable key — Supabase's Security
-- Advisor reports that as "SECURITY DEFINER function executable by anon".
--
-- Trigger functions cannot be invoked directly (PostgreSQL rejects a call
-- outside a trigger), and EXECUTE is checked when the trigger is created, not
-- when it fires, so revoking here costs nothing at runtime.
--
-- Re-grant only what a page actually calls. Keep this list in step with
-- `.rpc(...)` calls in the client; `npm run check:sql` asserts that every
-- browser RPC is executable by `authenticated`.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;

-- `uuid_generate_v4()` backs the primary-key defaults, so it runs as whichever
-- role inserts a row. Supabase installs it in the `extensions` schema, which the
-- revoke above does not touch; a project that installed it in `public` would
-- lose the default, so re-grant it when it lives here.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'uuid_generate_v4'
    ) THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.uuid_generate_v4() TO anon, authenticated, service_role';
    END IF;
END $$;

-- Read by row policies and storage policies, which run as the caller.
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_resume_metadata(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_job_files(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_upload_job_files(TEXT) TO anon, authenticated;

-- Public reputation records: a visitor may read a worker's or client's record
-- before signing in. The functions return aggregates, never contact details.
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

-- Server-side only: admin provisioning and the email outbox drain.
GRANT EXECUTE ON FUNCTION public.provision_admin_user(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_email_batch(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_email(UUID, BOOLEAN, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_user(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- Supabase's service role drives everything server-side; it never reaches a
-- browser. Trigger helpers stay unlisted on purpose: they run as the table
-- owner, and EXECUTE is not re-checked when a trigger fires.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;


-- ----------------------------------------------------------------------------
-- 14. FOREIGN KEY INDEXES
-- ----------------------------------------------------------------------------
-- Supabase's Performance Advisor reports "unindexed foreign key" for every FK
-- whose column is not the leading column of an index. Without one, a join, an
-- `ON DELETE CASCADE` and every row-policy check that filters on that column
-- scans the whole table. The four that matter most are the ones the policies
-- filter on: `contracts.client_id`, `contracts.freelancer_id`, `jobs.client_id`
-- and `proposals.freelancer_id`.
--
-- `npm run check:sql` fails when a new foreign key arrives without one.
CREATE INDEX IF NOT EXISTS contracts_client_id_fk_idx ON public.contracts (client_id);
CREATE INDEX IF NOT EXISTS contracts_freelancer_id_fk_idx ON public.contracts (freelancer_id);
CREATE INDEX IF NOT EXISTS contracts_job_id_fk_idx ON public.contracts (job_id);
CREATE INDEX IF NOT EXISTS jobs_client_id_fk_idx ON public.jobs (client_id);
CREATE INDEX IF NOT EXISTS proposals_freelancer_id_fk_idx ON public.proposals (freelancer_id);
CREATE INDEX IF NOT EXISTS reviews_job_id_fk_idx ON public.reviews (job_id);
CREATE INDEX IF NOT EXISTS reviews_reviewer_id_fk_idx ON public.reviews (reviewer_id);
CREATE INDEX IF NOT EXISTS messages_sender_id_fk_idx ON public.messages (sender_id);
CREATE INDEX IF NOT EXISTS saved_jobs_job_id_fk_idx ON public.saved_jobs (job_id);
CREATE INDEX IF NOT EXISTS saved_talent_freelancer_id_fk_idx ON public.saved_talent (freelancer_id);
CREATE INDEX IF NOT EXISTS invitations_client_id_fk_idx ON public.invitations (client_id);
CREATE INDEX IF NOT EXISTS job_attachments_job_id_fk_idx ON public.job_attachments (job_id);
CREATE INDEX IF NOT EXISTS job_attachments_uploaded_by_fk_idx ON public.job_attachments (uploaded_by);
CREATE INDEX IF NOT EXISTS file_transfers_uploaded_by_fk_idx ON public.file_transfers (uploaded_by);
CREATE INDEX IF NOT EXISTS contract_milestones_created_by_fk_idx ON public.contract_milestones (created_by);
CREATE INDEX IF NOT EXISTS contract_timesheets_freelancer_id_fk_idx ON public.contract_timesheets (freelancer_id);
CREATE INDEX IF NOT EXISTS contract_timesheets_reviewed_by_fk_idx ON public.contract_timesheets (reviewed_by);
CREATE INDEX IF NOT EXISTS verification_requests_decided_by_fk_idx ON public.verification_requests (decided_by);
CREATE INDEX IF NOT EXISTS disputes_opened_by_fk_idx ON public.disputes (opened_by);
CREATE INDEX IF NOT EXISTS disputes_resolved_by_fk_idx ON public.disputes (resolved_by);
CREATE INDEX IF NOT EXISTS job_reports_reporter_id_fk_idx ON public.job_reports (reporter_id);
CREATE INDEX IF NOT EXISTS job_reports_reviewed_by_fk_idx ON public.job_reports (reviewed_by);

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

-- ----------------------------------------------------------------------------
-- 15b. ESCROW (provider-verified) AND FREELANCER PAYOUT ACCOUNTS
-- ----------------------------------------------------------------------------
-- Escrow is a state on the contract, never a client-writable column. Only a
-- signature-verified provider event (record_payment_event, service_role) can
-- move `none` -> `funded` or `funded` -> `refunded`/`released`. The owner can
-- record a release or a refund from admin.html, because that is a payout the
-- owner made outside the platform; a member can do neither.
--
-- Only `escrow_state` gets a DEFAULT. The other columns stay NULL until an
-- event or the owner fills them, so a migration cannot invent an amount.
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

-- A freelancer's provider linked account (Razorpay Route `acc_...`). The
-- platform creates it after KYC, so only the owner writes here: a member who
-- could set `provider_account_id` could redirect another member's payout.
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
--
-- The same call is the only path that funds escrow. It reads the contract from
-- the provider notes, and only a captured payment (`payment.captured` /
-- `order.paid`) moves `none` -> `funded`. An authorization is not a capture,
-- so `payment.authorized` records the event but does not fund. A refund or a
-- Route transfer moves `funded` -> `refunded` / `released`. Every update is
-- guarded on the current state, so a retry or a racing delivery cannot double
-- it.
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

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;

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

-- A freelancer reads their own payout account; the owner reads all. There is no
-- write policy: set_payout_account() is the only writer.
DROP POLICY IF EXISTS payout_accounts_read ON public.payout_accounts;
CREATE POLICY payout_accounts_read ON public.payout_accounts FOR SELECT
TO authenticated
USING (
    freelancer_id = (select auth.uid())
    OR (select public.is_admin())
);

REVOKE ALL ON public.conversations FROM PUBLIC, anon;
REVOKE ALL ON public.messages FROM anon;
GRANT SELECT, INSERT ON public.conversations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.messages TO authenticated;

REVOKE ALL ON public.support_tickets FROM anon, authenticated;
REVOKE ALL ON public.support_messages FROM anon, authenticated;
REVOKE ALL ON public.payment_transactions FROM anon, authenticated;
REVOKE ALL ON public.payment_events FROM anon, authenticated;
REVOKE ALL ON public.payout_accounts FROM anon, authenticated;
GRANT SELECT ON public.support_tickets TO authenticated;
GRANT SELECT ON public.support_messages TO authenticated;
GRANT SELECT ON public.payment_transactions TO authenticated;
GRANT SELECT ON public.payout_accounts TO authenticated;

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

REVOKE ALL ON public.payment_orders FROM PUBLIC;
REVOKE ALL ON public.payment_orders FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.release_escrow(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_escrow(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.release_escrow(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.refund_escrow(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refund_escrow(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.refund_escrow(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_payment_issues() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_payment_issues() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_payment_issues() TO authenticated;

-- ----------------------------------------------------------------------------
-- 16. MEDIA LIBRARY
-- ----------------------------------------------------------------------------
-- The owner console keeps a small curated list of image URLs and captions.
-- It is an owner tool, not a public gallery: only an admin may read or change
-- the rows. The URL is a reference to an existing image, not an upload, so
-- this table never holds bytes and never needs a Storage bucket.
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

-- The proposal count is a database-maintained value. Browser roles must not
-- write it directly; sync_job_proposals_count() is SECURITY DEFINER and can.
-- Browser users may edit the job brief and state, but the ownership,
-- identity, timestamps and derived proposal counter are server-maintained.
REVOKE UPDATE ON public.jobs FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (id, client_id, proposals_count, created_at, updated_at)
    ON public.jobs FROM PUBLIC, anon, authenticated;
GRANT UPDATE (
    title, description, category, required_skills, job_type,
    budget_min, budget_max, hourly_rate_min, hourly_rate_max,
    experience_level, estimated_duration, status
) ON public.jobs TO authenticated;
