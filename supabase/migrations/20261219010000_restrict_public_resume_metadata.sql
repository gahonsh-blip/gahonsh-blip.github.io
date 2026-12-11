-- Keep resume file metadata private while preserving a public availability flag.
-- The PDF remains in the private resumes bucket. Only the owner, an admin, or
-- a client with an active proposal relationship may read its metadata.

BEGIN;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS has_resume BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.profiles
   SET has_resume = (resume_name IS NOT NULL)
 WHERE has_resume IS DISTINCT FROM (resume_name IS NOT NULL);

-- Recreate the invoker view because CREATE OR REPLACE VIEW cannot remove
-- existing columns. No application view depends on this view's old shape.
DROP VIEW IF EXISTS public.public_profiles;

CREATE VIEW public.public_profiles
WITH (security_invoker = TRUE)
AS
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
    (SELECT COUNT(*)::INT
       FROM public.portfolio_items pi
      WHERE pi.freelancer_id = p.id) AS portfolio_count
FROM public.profiles p;

GRANT SELECT ON public.public_profiles TO anon, authenticated;
GRANT SELECT (has_resume) ON public.profiles TO anon, authenticated;
REVOKE SELECT (resume_name, resume_size_bytes, resume_updated_at)
    ON public.profiles FROM anon, authenticated;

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
GRANT EXECUTE ON FUNCTION public.get_resume_metadata(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
