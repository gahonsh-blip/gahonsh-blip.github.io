# Login Incident and Bug-Fix Report — 2026-12-07

## Scope
Investigated the reported inability to sign in on the GAHONSH Freelancing website while continuing the private R2 file-transfer work on the existing feature branch. No production database records, user passwords, authentication settings, existing Cloudflare Workers, or existing R2 buckets were changed.

## Confirmed backend checks
- Supabase project `evdpmombgymthzqegqwr` reports `ACTIVE_HEALTHY`.
- Recent Auth logs include successful email/password token requests (HTTP 200) on 2026-12-06 and token-session logins on 2026-12-07.
- A historical `GET /user` request returned HTTP 500 with `context canceled` on 2026-12-06. This is a transient request error in the logs and does not establish a persistent authentication outage.
- Therefore, the evidence does **not** support claiming that Supabase Auth is down or that every login is failing. A user-specific browser/network/cache issue remains possible; an authenticated end-to-end browser sign-in was not completed in this pass.

## Bugs found and fixes prepared on this branch
1. **Single-CDN dependency for the Supabase browser SDK.** The client attempted only jsDelivr. Networks that block or fail that CDN could leave the login client unavailable. Added a second UMD CDN fallback (unpkg), validation that `createClient` actually exists after script load, and a clear failure log.
2. **Stale shared-client cache versions across pages.** The shared client version had drifted between pages. Bumped the `supabase-client.js` cache query version to `v28` and the `supabase-config.js` version to `v9` across the affected marketplace pages so the same client/config build is loaded consistently.
3. **CI regression assertion was stale.** `scripts/check-job-feed.mjs` still expected `supabase-client.js?v=26` while the page had moved to v27. Updated the assertion to v28.
4. **Regression coverage.** Added checks that both the primary and fallback Supabase SDK CDN URLs are present.

## Release gates still outstanding
- GitHub Actions must pass on the latest branch commit.
- PR #93 must be reviewed and merged before its changes reach `main`.
- Production R2 Worker deployment and required secret/binding configuration are not confirmed by this report.
- Test login in a real browser with the user's own account, then test a separate client and freelancer account. Do not share passwords or OTPs in chat.
- Only after those checks should the 100 MiB+ upload/download flow be accepted in production.

## Safety boundary
All changes in this report are on `feat/r2-large-file-transfer-2026-12-07`. The `main` branch and unrelated projects/workers/buckets were not modified by these commits.
