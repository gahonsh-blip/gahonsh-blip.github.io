BEGIN;

-- The two authenticated SELECT policies are permissive and PostgreSQL ORs
-- them together. Keep the same access semantics in one policy to avoid
-- redundant policy evaluation and the multiple-permissive-policies warning.
DROP POLICY IF EXISTS profiles_member_public_read ON public.profiles;
DROP POLICY IF EXISTS profiles_member_own_read ON public.profiles;

CREATE POLICY profiles_member_read ON public.profiles
    FOR SELECT TO authenticated
    USING (
        role = 'freelancer'
        OR id = (SELECT auth.uid())
    );

COMMIT;

NOTIFY pgrst, 'reload schema';
