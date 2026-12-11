-- Separate public anonymous reads from authenticated owner/admin reads.
-- The previous combined policies called is_admin() for anon even though that
-- function is intentionally not executable by anonymous visitors. That made
-- the public jobs feed and Project Catalog fail with 42501.
BEGIN;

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

ALTER TABLE public.service_packages
    ADD COLUMN IF NOT EXISTS deliverables TEXT;

UPDATE public.service_packages
SET deliverables = LEFT(description, 3000)
WHERE deliverables IS NULL;

ALTER TABLE public.service_packages
    ALTER COLUMN deliverables SET DEFAULT 'Confirm exact deliverables in the project brief before contract acceptance.',
    ALTER COLUMN deliverables SET NOT NULL;

ALTER TABLE public.service_packages
    ADD COLUMN IF NOT EXISTS exclusions TEXT,
    ADD COLUMN IF NOT EXISTS client_requirements TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'service_packages_deliverables_length_check'
          AND conrelid = 'public.service_packages'::regclass
    ) THEN
        ALTER TABLE public.service_packages
            ADD CONSTRAINT service_packages_deliverables_length_check
            CHECK (char_length(TRIM(deliverables)) BETWEEN 20 AND 3000);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'service_packages_exclusions_length_check'
          AND conrelid = 'public.service_packages'::regclass
    ) THEN
        ALTER TABLE public.service_packages
            ADD CONSTRAINT service_packages_exclusions_length_check
            CHECK (exclusions IS NULL OR char_length(TRIM(exclusions)) <= 2000);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'service_packages_requirements_length_check'
          AND conrelid = 'public.service_packages'::regclass
    ) THEN
        ALTER TABLE public.service_packages
            ADD CONSTRAINT service_packages_requirements_length_check
            CHECK (client_requirements IS NULL OR char_length(TRIM(client_requirements)) <= 2000);
    END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
