# Supabase Security Advisor Triage — 22 December 2026

Project: `evdpmombgymthzqegqwr`  
Source: Supabase Security Advisor and read-only catalog queries  
Environment: connected production project; no settings or schema changed.

## Executive status

| Finding | Count | Severity / disposition |
|---|---:|---|
| Anonymous SECURITY DEFINER RPC executable | 2 | WARN; one private client RPC is a confirmed exposure, one public worker summary requires allowlist verification |
| Authenticated SECURITY DEFINER RPC executable | 27 | WARN; not automatically a vulnerability; each function needs authorization/ownership review |
| RLS enabled with no policies | 3 | INFO; currently default-deny for browser roles, verify service workflows |
| Leaked password protection disabled | 1 | WARN; Auth owner setting, not changed |

## A. Anonymous SECURITY DEFINER functions

### `get_client_record(uuid)`

- Live state: SECURITY DEFINER; executable by anon and authenticated.
- Classification: P1 confirmed exposure.
- Required target: authenticated only, with owner/relationship authorization; anonymous execution revoked.
- The function must return only the limited client summary required by the current proposal/contract relationship.
- Rejected and withdrawn proposals must not authorize access.
- Apply only through the blocked privacy migration after staging tests and owner approval.

### `get_worker_record(uuid)`

- Live state: SECURITY DEFINER; executable by anon and authenticated.
- Classification: public-read design requiring strict output review.
- Do not revoke blindly if the public freelancer profile depends on it.
- Verify it returns only allowlisted public aggregate/profile fields, no email, phone, legal name, KYC, payout, private activity or private record details.
- If the function returns more than public data, replace the public call path with a sanitized public view/RPC and revoke anonymous execution.
- Pin a safe search path and schema-qualify every referenced relation/function.

## B. Authenticated SECURITY DEFINER functions (27)

Supabase Advisor flags these because authenticated users can execute them. That fact alone is not proof of a vulnerability: these are often intended RPC entry points. The required review is function-specific:
- Does it check `auth.uid()` before using caller-controlled IDs?
- Does it verify ownership, role, proposal/contract relationship, state transition and amount?
- Does it reject cross-user object IDs (BOLA/IDOR)?
- Does it restrict Admin-only operations using server-controlled role data, not user-editable metadata?
- Does it pin `search_path` and schema-qualify references?
- Are EXECUTE grants limited to the intended roles?
- Do tests cover anon, owner, unrelated user, freelancer, client and admin cases?

The 27 Advisor entries observed:
`accept_proposal_and_create_contract`, `admin_overview`, `admin_payment_issues`, `admin_profiles`, `can_access_job_files`, `can_upload_job_files`, `cancel_contract`, `close_support_ticket`, `complete_contract`, `confirm_payout`, `decide_verification`, `finalize_r2_file_scan`, `get_client_record`, `get_my_record`, `get_resume_metadata`, `get_worker_record`, `is_admin`, `open_contract_dispute`, `open_support_ticket`, `raise_contract_dispute`, `record_payment`, `refund_escrow`, `release_escrow`, `reply_support_ticket`, `resolve_dispute`, `set_payout_account`, `set_proposal_status`.

Do not revoke EXECUTE from all 27 functions as a bulk response. That would break marketplace, admin, contract, dispute, support and payment workflows. Create/maintain per-function authorization tests and remediate only demonstrated gaps.

## C. RLS enabled, no policies

Observed:
- `public.email_outbox`
- `public.payment_events`
- `public.payment_orders`

No browser policies means browser reads/writes are denied by RLS unless another privileged path is used. This is generally safer than adding a permissive policy. Verify:
- service-role/Edge Function access is intentional and least-privileged;
- no frontend code attempts direct access;
- server-side jobs and webhook processing still work;
- no policy is added just to silence the Advisor.

## D. Leaked password protection disabled

- Advisor warning is an Auth configuration item, not a SQL migration.
- Owner should review Supabase Authentication → Providers → Email → leaked-password protection.
- Availability may depend on the project's Supabase plan.
- Do not upgrade or incur a charge without explicit approval.
- If unavailable on the current plan, document as an accepted residual risk and maintain strong password rules, rate limits and MFA where supported.

## Verification record

- Read-only Security Advisor inspection completed on 22 December 2026.
- Read-only function ACL/search_path and profile policy inspection completed.
- No live SQL mutation, ACL change, RLS change, Auth setting change, payment operation or migration was performed.
- Follow-up evidence must be attached after staging and after any owner-approved production rollout.
