# Profile Privacy and Authentication Release Test — 22 December 2026

## Applied production migrations
- `20261222143850_add_profile_visibility_controls_20261222` — applied to Supabase project `evdpmombgymthzqegqwr`.
- `20261222143936_grant_profile_visibility_rls_column_20261222` — applied after a live anon-role regression exposed a missing column-level grant required by the security-invoker view.
- The corrective grant is limited to `profiles.profile_visibility` for `anon` and `authenticated`. It does not grant access to `full_name`, company fields, email, or phone.

## Production verification
- `profiles.profile_visibility` exists; 0 invalid/null values.
- Current profiles: 18 freelancer profiles are Public; no existing Members-only or Private profiles.
- Anonymous role query of `public_profiles`: 18 freelancer rows, 0 non-freelancer rows.
- Authenticated freelancer owner RPC: returns own role and visibility.
- Authenticated client owner RPC: returns own client role; member query sees 18 freelancer rows and only its own client row.
- Anonymous execution of `get_my_profile()` is denied.
- Anonymous and authenticated direct SELECT of `profiles.full_name` remain denied.
- `get_my_profile()` and `set_my_profile_visibility(text)` are executable by authenticated only, not anon.
- These are database-level role/RLS checks, not browser tests with four synthetic accounts.

## Browser E2E — still required
Use two synthetic freelancer accounts (F-A, F-B) and two synthetic client accounts (C-A, C-B), not real customer/payment data.

1. Sign in as F-A; open Marketplace Dashboard → Edit Profile.
2. Set visibility to Public and save; verify F-A appears signed out with masked display name.
3. Set Members only; verify F-A is hidden signed out and visible to C-A.
4. Set Private; verify F-A is hidden to anon and C-A, while F-A can still access their own dashboard.
5. As F-B, try to open F-A's private profile URL; it must not return a profile.
6. Confirm C-A and C-B company fields, email and phone do not appear in Find Talent.
7. Verify Auth hydration, dashboard role, profile editing, refresh, sign-out/sign-in, and switching F-A to C-A in one browser.
8. Confirm unrelated freelancer cannot retrieve C-A's client summary through `get_client_record`.

No synthetic account credentials were available in this session, and no accounts were created. The four-account browser E2E is therefore NOT MEASURED.

## Website test entry points
- Home: https://gahonsh-blip.github.io/
- Sign in / Sign up: https://gahonsh-blip.github.io/auth.html
- Find Talent: https://gahonsh-blip.github.io/find-talent.html
- Marketplace Dashboard: https://gahonsh-blip.github.io/dashboard.html

Automated HTTP/browser reachability could not be verified through the available zero-cost connected tools during this run. Please open the URLs above in your browser; record any visible error and the page URL. Do not treat CI success as proof of deployed website availability.

## Release state
Database migration and role-level checks are complete. The browser journey and live website visual/HTTP verification remain open. Do not mark Online Testing complete until the synthetic-account journey is recorded on the deployed site.
