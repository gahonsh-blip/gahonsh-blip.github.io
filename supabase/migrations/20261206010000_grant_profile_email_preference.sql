-- A project can have the profile columns and the portfolio table while the
-- email-outbox section was never applied. PostgREST then answers 42501 for a
-- profile select that includes `email_notifications`, even though the rest of
-- the row is readable. Re-apply the two column grants from the outbox section;
-- they are idempotent and do not widen access to email or phone.
GRANT SELECT (email_notifications) ON public.profiles TO authenticated;
GRANT UPDATE (email_notifications) ON public.profiles TO authenticated;
