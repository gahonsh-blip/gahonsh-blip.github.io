-- P1: prevent members from forging profile identity timestamps and resume metadata.
-- Trusted resume metadata is synchronized only by the authenticated
-- sync-resume-metadata Edge Function using the service role after inspecting
-- the caller's private Storage object.
BEGIN;

REVOKE UPDATE ON TABLE public.profiles FROM authenticated;

GRANT UPDATE (
    full_name,
    avatar_url,
    role,
    location,
    bio,
    title,
    hourly_rate,
    skills,
    is_verified,
    email,
    phone_number,
    availability,
    availability_note,
    portfolio_url,
    email_notifications,
    company_name,
    company_industry,
    company_size,
    company_website,
    company_description
) ON public.profiles TO authenticated;

-- Explicitly document and enforce the fields that are never user-editable.
REVOKE UPDATE (
    id,
    created_at,
    updated_at,
    has_resume,
    resume_name,
    resume_size_bytes,
    resume_updated_at
) ON public.profiles FROM authenticated;

COMMIT;
