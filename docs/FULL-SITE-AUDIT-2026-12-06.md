# GAHONSH Freelancing — Full-Site Audit (Initial Deep Audit)
Date: 2026-12-06
Repository: gahonsh-blip/gahonsh-blip.github.io
Audited main baseline: 742490a74db117c30d73dbbc651b3dca36513a1c
Audit branch: fix/auth-state-signout-ui-audit

## Scope and evidence
Reviewed the repository structure and core auth, marketplace portal, project file-transfer, job posting, and Supabase client code. Queried the live Supabase public schema, RLS state, policies, view options, function privileges/definitions, Edge Function deployment metadata, and log-source inventory. This is a code/database configuration audit, not an authenticated browser penetration test. No production customer records or secrets were changed.

## Confirmed critical finding: sign-out UI can remain stale
The browser auth listener in supabase-client.js awaited Auth.getCurrentUser() from inside Supabase's onAuthStateChange callback. That calls back into Supabase Auth (getUser) while the auth event lock is active. This is a re-entrant async pattern that can stall or prevent the signed-out UI update. The UI depended on that callback to replace authenticated navigation and refresh the dashboard. The file-transfer component trusted the stale canUpload option and did not independently verify that a current user still existed before rendering or uploading.

### Fix prepared on this branch
- Auth event callback is now synchronous and does not call Supabase Auth from inside its callback.
- SIGNED_OUT immediately publishes a null user; profile hydration happens after the callback returns.
- Auth UI dispatches a shared gahonsh:auth-state-changed browser event.
- Mounted file-transfer panels are hidden on sign-out.
- File-transfer mount and upload path re-check current authenticated UI state; stale cached DOM cannot initiate another upload.
- Profile-controlled display names are HTML-escaped before insertion into navigation markup.
- Added an automated static regression test and wired it into npm test.

## Live Supabase findings

### Positive controls verified
- All 31 public tables listed by the live catalog query had RLS enabled.
- public_profiles view has security_invoker=on.
- job-attachments bucket was previously verified private with 25 MB size limit and ZIP MIME aliases.
- scan-file-transfer is ACTIVE v3 with verify_jwt=true.
- create-payment-order is ACTIVE v4 with verify_jwt=true.
- payment-webhook is ACTIVE v2 with verify_jwt=false (expected for a webhook only if its own signature verification is enforced; source review still required).
- send-email is ACTIVE v1 with verify_jwt=false (source review required before treating this as safe).

### Items requiring deeper security remediation/review
1. A number of public SECURITY DEFINER functions are executable by anon according to live privilege checks. Some are trigger/helper functions (direct execution may not be meaningful), but RPC-style functions such as get_client_record(uuid), get_worker_record(uuid), and is_admin() are directly callable. The record functions appear designed to return public-facing profile/work summaries, but their intended public data contract and rate limits should be explicitly documented. Every callable SECURITY DEFINER function must have an intentional grant, auth.uid() guard where needed, fixed search_path, and a least-privilege review.
2. The file_transfers_insert RLS policy checks uploaded_by = auth.uid(), but does not itself establish that the uploader is a project participant. Storage access helpers can constrain object access; the full insert path and storage-object policy must be reviewed together. A database row alone must never grant access to an object.
3. Live table grants include broad privileges for anon on several tables (including invitations, notifications, portfolio_items, saved_jobs, saved_talent, service_packages, reviews, and messages). RLS policies may still deny operations, but least-privilege grants should be narrowed to only intended public reads/inserts.
4. payment-webhook and send-email are deployed without platform JWT verification. This can be valid for webhooks/service endpoints only when the function performs strong request-level authentication (provider signature or secret); source code must be inspected and tested before approval.
5. Authenticated two-account tests are still required for client/freelancer isolation, file upload/download/delete, contract state transitions, and cross-user access denial.

## Regression scenarios to run after deployment
- Client signs in, opens a contract file panel, signs out: upload/download panel must disappear immediately.
- After sign-out, attempt file selection and drag/drop against stale DOM: no request should be sent.
- Refresh after sign-out: no authenticated actions should render.
- Freelancer and client can only access files for their own proposal/contract.
- Unrelated signed-in account cannot list, download, upload, or delete another project's files.
- Sign in again: authenticated navigation and portal restore without a hard refresh.
- Repeat on desktop and mobile navigation.

## Status
The code fix is on an audit branch and must pass CI before merge. No claim is made that the live authenticated two-account E2E tests have passed. The audit is intentionally recording additional live DB findings rather than applying broad permission changes without validating each feature's intended public behavior.
