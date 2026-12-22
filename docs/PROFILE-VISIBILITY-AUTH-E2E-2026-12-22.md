# Profile Privacy and Authentication Release Test — 22 December 2026

## Scope
- Replace the stale direct `profiles.full_name` read in Auth hydration with the owner-only `get_my_profile()` RPC.
- Remove legacy full-name SELECT fallbacks from the signed-in profile read path.
- Save profile edits without requesting revoked private columns in PostgREST's UPDATE response.
- Add freelancer visibility settings: Public, Members only, Private.
- Enforce visibility in PostgreSQL RLS and the `public_profiles` security-invoker view.

## Visibility contract

| Viewer | Public freelancer | Members-only freelancer | Private freelancer | Client profile |
|---|---:|---:|---:|---:|
| Anonymous | Visible | Hidden | Hidden | Hidden |
| Signed-in client/freelancer | Visible | Visible | Hidden | Hidden from directory |
| Profile owner | Visible | Visible | Own profile available through owner RPC | Own profile available through owner RPC |

Client profiles are never added to the public freelancer directory. Company identity, email, phone, contracts and financial data are not made public by any visibility setting.

## Automated checks
- `npm run test:profile-privacy-migration`
- `npm run test:profile-visibility-auth`
- Full `npm test`, lint and build in Marketplace CI.

These checks validate source and migration contracts. They do not replace authenticated browser testing with real separate accounts.

## Browser E2E — synthetic accounts only
Use two synthetic freelancer accounts (F-A, F-B) and two synthetic client accounts (C-A, C-B). Do not use real customer/payment data.

1. Sign in as F-A; open Marketplace Dashboard → Edit Profile.
2. Set visibility to Public and save. In a signed-out/incognito browser, open Find Talent and confirm F-A appears with masked display name.
3. Set visibility to Members only. Confirm F-A disappears in a signed-out browser, then sign in as C-A and confirm F-A appears.
4. Set visibility to Private. Confirm F-A disappears for anonymous and C-A; F-A can still open and edit their own dashboard/profile.
5. Sign in as F-B and try to open F-A's private profile URL directly. It must not return a profile.
6. Sign in as C-A and C-B. Confirm neither client's company fields, email or phone appear in the public freelancer directory.
7. Confirm Auth hydration, dashboard role, profile editing, refresh, sign-out and sign-in work for both client and freelancer accounts.
8. Switch from F-A to C-A in the same browser. Confirm the previous account's name, role, cached profile and dashboard data are not displayed after sign-out/sign-in.
9. Confirm an unrelated freelancer cannot retrieve C-A's client summary via `get_client_record`; only the client owner or an eligible proposal/contract relationship may receive the limited summary.

## Release gate
Do not call the browser E2E complete until the above checks have been run on the deployed site and the tester records the date, account role (not email), browser, URL, and pass/fail evidence. If no separate staging project is available, use synthetic test accounts only and do not create payment/contract records.

## Known deployment dependency
The visibility migration `20261222120000_add_profile_visibility_controls.sql` must be applied to the production Supabase project after PR review/merge and before using the new UI. The migration is additive and does not alter existing profile visibility values except to assign the default `public`; existing freelancer directory behavior is preserved. Do not claim the new setting works until the migration ledger confirms it is applied.
