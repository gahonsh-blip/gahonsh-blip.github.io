# Production Authentication Routing — Incident Fix

## Symptom
A production member could be unable to sign in even while Supabase Auth itself was healthy.

## Root cause
The shared `withFallback()` wrapper performed a preliminary browser request to
`/auth/v1/health` before every authentication operation. If that health probe
was blocked, timed out, or returned a false negative (for example due to browser
network policy, extensions, or a transient edge response), the wrapper routed
`Auth.signIn()` to the browser-local demo engine. That engine stores accounts in
local browser storage and cannot authenticate an account created in the live
Supabase project. The user therefore saw a misleading local "account not found"
or "incorrect password" result even though their production account was valid.

The production Auth endpoints themselves are the authoritative reachability
check. Authentication must not be routed based on a separate health preflight.

## Fix
- Added a dedicated `withAuthRouting()` wrapper for Auth methods.
- When the committed production Supabase configuration is active, Auth calls
  now go directly to Supabase JS Auth without consulting the generic health
  probe or silently switching to local demo accounts.
- Browser-local authentication remains available only when production is
  intentionally unconfigured (development/demo mode).
- Bumped the Supabase client cache token consistently across every marketplace
  page so browsers fetch the corrected wrapper.

## Security and data impact
- No schema, RLS, user, password, session, key, secret, payment, or storage
  policy was changed.
- No user account or password was read or modified.
- The publishable browser key remains public and unchanged.
- If Supabase is genuinely unreachable, the user now receives the real
  authentication/network error instead of being silently sent to an unrelated
  local account store.

## Verification
The auth-state test now asserts that configured production Auth bypasses the
generic reachability preflight and cannot route to local demo auth. The full
CI suite (lint, tests, build, live checks) must pass before merging.

## Browser acceptance checklist
1. Open the production homepage with a clean cache.
2. Confirm the Sign In modal opens and the SDK is available.
3. Sign in with a real, authorized test account.
4. Confirm a Supabase `/auth/v1/token?grant_type=password` request succeeds.
5. Confirm the header shows the authenticated member and the dashboard loads.
6. Sign out, sign in again, and confirm the session persists after reload.
7. Repeat on the dashboard page and a mobile viewport.

## Deployment note
GitHub Pages deployment is automatic after merge. Hard-refresh the browser
(`Ctrl+Shift+R`) once after deployment to bypass any previously cached script.
