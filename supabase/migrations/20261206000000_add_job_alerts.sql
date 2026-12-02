-- Saved searches and job alerts.
--
-- A member saves the filters they care about; a trigger on `jobs` notifies them
-- when a new open project matches. This is the "job alerts" gap from the
-- competitive audit, built on the same filters the jobs page applies.
--
-- Idempotent and safe to re-run.

BEGIN;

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

ALTER TABLE public.job_alerts ENABLE ROW LEVEL SECURITY;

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

-- A saved search is private to the member who created it, like a shortlist.
DROP POLICY IF EXISTS "Members manage their job alerts" ON public.job_alerts;
CREATE POLICY "Members manage their job alerts"
ON public.job_alerts FOR ALL
TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (user_id = (select auth.uid()));

REVOKE ALL ON public.job_alerts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.job_alerts TO authenticated;

COMMIT;
