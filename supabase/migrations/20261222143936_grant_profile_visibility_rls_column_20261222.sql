-- Required by the security-invoker public_profiles view: its RLS policy
-- references profile_visibility. Grant only this non-sensitive column;
-- do not grant table-level SELECT or full_name.
GRANT SELECT (profile_visibility) ON public.profiles TO anon, authenticated;
