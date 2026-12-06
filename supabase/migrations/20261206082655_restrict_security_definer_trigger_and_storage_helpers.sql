-- Trigger functions execute through their attached triggers; they are not
-- public RPC endpoints. PostgreSQL checks EXECUTE when a trigger is created,
-- not on each trigger invocation. Remove unnecessary API grants.
REVOKE EXECUTE ON FUNCTION public.enqueue_notification_email() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_job_alerts() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_on_dispute() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_on_invitation_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_on_proposal_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_profile_immutable_fields() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_review_contract() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_worker_rating() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.touch_service_package() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_invitation_mutation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_milestone_mutation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_timesheet_mutation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_verification_mutation() FROM PUBLIC, anon, authenticated;

-- Storage RLS uses these helpers as authenticated users. Their function bodies
-- reject auth.uid() IS NULL, so anonymous EXECUTE is not required.
REVOKE EXECUTE ON FUNCTION public.can_access_job_files(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_upload_job_files(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_job_files(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_upload_job_files(text) TO authenticated;
