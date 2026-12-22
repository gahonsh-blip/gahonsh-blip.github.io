# Supabase Security Advisor Triage — 22 December 2026

Project: `evdpmombgymthzqegqwr`  
Environment: Production, rechecked after privacy migration `20261222100011_align_marketplace_profile_privacy`.

## Current findings

| Finding | Count | Current disposition |
|---|---:|---|
| Anonymous SECURITY DEFINER RPC executable | 1 | `get_worker_record()` intentionally public; returns public freelancer summary through masked `public_profiles` |
| Authenticated SECURITY DEFINER RPC executable | 28 | Warning inventory; requires function-by-function review, not blanket revocation |
| RLS enabled with no policies | 3 | Default-deny browser access; preserve unless a verified service workflow requires a policy |
| Leaked password protection disabled | 1 | Auth setting; plan-gated; no upgrade or charge |
| Multiple permissive authenticated profile SELECT policies | 0 | Resolved by `20261222100604_combine_profile_select_policies`; one combined policy remains |

## A. Anonymous SECURITY DEFINER RPCs

### `get_client_record(uuid)` — exposure closed

Before the migration this function was executable by anon and had no authentication guard. Production migration now:
- revokes EXECUTE from PUBLIC and anon;
- grants EXECUTE to authenticated only;
- rejects a missing `auth.uid()`;
- returns a limited first-name/activity summary only to the client owner or a freelancer with a submitted, shortlisted or accepted proposal / contract relationship;
- rejects unrelated users and rejected/withdrawn proposal-only relationships.

Live privilege check: anon EXECUTE = false; authenticated EXECUTE = true.

### `get_worker_record(uuid)` — intentionally public

- Remains executable by anon and authenticated because public freelancer summaries are part of directory discovery.
- Its profile data now comes from a freelancer-only, `security_invoker` `public_profiles` view with masked display names.
- The summary contains public work aggregates and portfolio items, not client company identity, email, phone, payout or private earnings.
- Its SECURITY DEFINER search path is now empty.

Do not revoke this RPC blindly; it supports public freelancer discovery.

## B. Authenticated SECURITY DEFINER functions (28)

Advisor reports 28 callable functions, including marketplace, profile, admin, contract, dispute, support, file-transfer and payment RPCs. This warning means authenticated users can call them; it does not establish that each function is exploitable.

Review each function for:
- `auth.uid()` guard before using caller-controlled IDs;
- ownership, role and relationship checks;
- state-transition and amount validation;
- admin checks based on server-controlled role data;
- empty or otherwise safe pinned `search_path` and schema-qualified references;
- least-privilege EXECUTE grants;
- tests for anon, owner, unrelated member, freelancer, client and admin.

Do not revoke all 28 in bulk: that would break intended workflows. The newly added `get_my_profile()` is owner-only and granted to authenticated; its appearance in the Advisor count is expected.

## C. RLS-enabled tables without policies

Observed:
- `public.email_outbox`
- `public.payment_events`
- `public.payment_orders`

These remain RLS-enabled with no browser policies, which is default-deny. Keep them closed to anon/authenticated. Verify service-role/Edge Function processing separately; do not add a permissive policy just to clear the Advisor warning.

## D. Leaked password protection disabled

This is a Supabase Auth configuration warning, not a SQL issue. It may require a paid plan. No plan upgrade or charge was made. Review the Authentication → Providers → Email setting only if available on the current plan; otherwise document as a residual risk and retain rate limits and supported MFA/password controls.

## E. Performance note

One warning reports multiple permissive authenticated SELECT policies on `profiles`: one permits public freelancer rows and one permits the caller's own row. Their OR behavior is deliberate. A consolidation migration could reduce the warning, but it is not a privacy exposure and should be done separately with regression coverage.

## Verification record

- PR #240 role-based PostgreSQL 16 regression suite: passed.
- PR #243 Marketplace CI run #2203: passed.
- Production migrations applied: `20261222100011_align_marketplace_profile_privacy` and `20261222100604_combine_profile_select_policies`.
- Live anonymous-role probe: only freelancer rows visible (18 rows); no client/admin rows.
- Live privilege checks: anon full_name SELECT denied; anon company_name SELECT denied; anon `get_client_record` EXECUTE denied.
- Live view: `security_invoker=on`, freelancer-only filter.\n- Live profile policy check: one anon freelancer-only SELECT policy and one authenticated combined policy; duplicate permissive-policy warning cleared.
- Live RPC checks: `get_client_record` is authenticated-only; `get_worker_record` remains public by design.
- No Auth setting, payment workflow, user record, secret or billing change was made.
- Two-account browser E2E remains deferred; no separate Supabase staging project was available.
