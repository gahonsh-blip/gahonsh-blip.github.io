# GAHONSH Freelancing — Account Switching and Marketplace Reliability Audit

**Date:** 2026-12-21  
**Repository:** `gahonsh-blip/gahonsh-blip.github.io`  
**Branch:** `fix/marketplace-role-session-and-dashboard-races-2026-12-21`

## User-reported incidents recorded

1. Login takes too long and no clear full-screen success dialog appears.
2. After a client publishes a project, the project feed alternates between showing it and reporting no projects.
3. Project attachments do not reliably appear after upload.
4. After switching from a client account to a freelancer account, the client dashboard/profile content remains visible under the freelancer header.
5. Freelancer proposal replies and acceptance/status updates do not reliably appear to the client.
6. Client-published projects do not reliably appear to freelancers.

## Confirmed code-level findings

### A. Role hydration and stale account state
- `supabase-client.js` previously used editable `auth.user_metadata.role` as a fallback when the authoritative `public.profiles` row could not be read.
- `onAuthStateChange` published that provisional metadata role immediately, then asynchronously published a second profile-hydrated event.
- `marketplace-dashboard.html` could run multiple asynchronous initializations. A slower query from the previous account could finish after the new account's initialization and overwrite the new role's dashboard content.

**Changes prepared on this branch**
- Require a valid `public.profiles.role` value (`client`, `freelancer`, or `admin`) before returning an authenticated user.
- Do not publish a provisional role from editable user metadata.
- Add a monotonically increasing dashboard initialization token and ignore stale initialization results after account changes.
- Add regression assertions for these conditions.

### B. Login success feedback
- The prior success feedback was a small dark toast, not the requested full-screen white welcome/continue dialog.

**Change prepared**
- Add a white full-screen success dialog with the authenticated member's display name and a Continue button. The dashboard reload is deferred until Continue is selected.

### C. Live database snapshot (read-only)
Supabase project `freelancing` (`evdpmombgymthzqegqwr`) reported `ACTIVE_HEALTHY`.
Read-only row counts at audit time:
- `profiles`: 35
- `jobs`: 16
- `proposals`: 12
- `job_attachments`: 0
- `contracts`: 11

The zero `job_attachments` count is a signal to investigate attachment metadata creation, but it does not by itself prove that no files exist in Storage/R2. Storage and Worker object-level verification is still required.

### D. Security findings requiring a separate controlled review
Supabase Security Advisor reported:
- RLS enabled with no policies on `email_outbox`, `payment_events`, and `payment_orders`.
- Two SECURITY DEFINER functions executable by `anon`: `get_client_record(uuid)` and `get_worker_record(uuid)`.
- 27 SECURITY DEFINER functions executable by `authenticated`, including proposal acceptance and admin RPCs. Some may be intentional; each function body and grant must be reviewed before changing permissions.

No live database migration or policy change was made during this pass.

## Not yet verified / release blockers

- Full client → publish project → attachment upload → freelancer feed → proposal → client review/acceptance → contract visibility browser E2E.
- R2 Worker object existence, download authorization, scanner status and frontend metadata reconciliation.
- Live browser console/network traces for the reported loading flicker.
- End-to-end proposal acceptance and realtime/refresh visibility for both parties.
- GitHub Actions results for this branch and production Pages deployment.
- The remaining marketplace pages and every alternate dashboard/tab loader need a full race-condition audit.

## Safety and release status

This work is on a feature branch only. Main has not been modified by these fixes. No production data, user accounts, passwords, storage objects, secrets, RLS policies or migrations were changed. Do not merge or deploy until CI passes and the two-account browser acceptance checks pass.
