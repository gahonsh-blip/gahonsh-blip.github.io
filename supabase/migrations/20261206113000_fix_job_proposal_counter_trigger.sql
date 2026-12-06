-- The count trigger updates jobs.proposals_count after proposal INSERT/DELETE.
-- validate_job_mutation() previously overwrote that derived value with OLD.proposals_count,
-- so the counter never changed. Protect the column with SQL privileges instead.

REVOKE UPDATE ON public.jobs FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (id, client_id, proposals_count, created_at, updated_at)
    ON public.jobs FROM PUBLIC, anon, authenticated;
GRANT UPDATE (
    title, description, category, required_skills, job_type,
    budget_min, budget_max, hourly_rate_min, hourly_rate_max,
    experience_level, estimated_duration, status
) ON public.jobs TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_job_mutation()
RETURNS TRIGGER AS $$
BEGIN
    NEW.client_id := OLD.client_id;
    -- proposals_count is maintained only by sync_job_proposals_count().
    -- Browser roles cannot update the column (revoked above), while this
    -- SECURITY DEFINER trigger retains the ability to maintain it.
    NEW.updated_at := TIMEZONE('utc', NOW());

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF OLD.status = 'draft' AND NEW.status NOT IN ('open', 'cancelled') THEN
            RAISE EXCEPTION 'Draft jobs can only be published or cancelled.';
        ELSIF OLD.status = 'open' AND NEW.status NOT IN ('in_progress', 'cancelled') THEN
            RAISE EXCEPTION 'Open jobs can only move to in_progress or cancelled.';
        ELSIF OLD.status = 'in_progress' AND NEW.status NOT IN ('completed', 'cancelled') THEN
            RAISE EXCEPTION 'Active jobs can only be marked as completed or cancelled.';
        ELSIF OLD.status IN ('completed', 'cancelled')
          AND NOT public.is_admin()
          AND current_user NOT IN ('postgres', 'service_role') THEN
            RAISE EXCEPTION 'Closed jobs cannot be modified.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Reconcile counters for proposals that existed before the counter trigger
-- was working. Count every proposal row, regardless of its current status.
UPDATE public.jobs AS j
SET proposals_count = (
    SELECT COUNT(*)::INT
    FROM public.proposals AS p
    WHERE p.job_id = j.id
)
WHERE j.proposals_count IS DISTINCT FROM (
    SELECT COUNT(*)::INT
    FROM public.proposals AS p
    WHERE p.job_id = j.id
);
