# Freelancer Find Work Feed — Incident Audit & Fix (2026-12-06)

## Incident

A client can publish a job, but the separate freelancer account sees an empty Find Work feed. The user repeated a hard refresh and opened `jobs.html`; the issue persisted.

## Live database evidence (2026-12-06)

- `public.jobs` contains **4 rows with `status = 'open'`**.
- The latest is **“Professional Website Development for GAHANS COACHING CENTER – Child Play School”**, created at 2026-12-06 06:53 UTC.
- `jobs_read` permits `anon` and `authenticated` to select open, in-progress and completed jobs.
- A SQL session using the `authenticated` role and a real freelancer profile UUID can read all **4 open jobs**.
- The same authenticated SQL check can read the four associated rows from `public.public_profiles`.
- The job feed query columns used by the frontend exist in the live `public.jobs` table, including `proposals_count` and `created_at`.

## Confirmed code-path defect

The shared `withFallback()` wrapper normally calls `remoteReachable()`, which probes `/auth/v1/health` before it calls the actual service. When that health probe returns a false negative, the wrapper skips the real Jobs API request and reads `marketplace-local.js` instead. That local engine is browser-local storage, not the shared production database. A client and freelancer using separate browsers can therefore see different job lists even though the job is saved in Supabase.

The Find Work page also swallowed a failed feed request into an empty array and displayed “No projects found matching your criteria”. That message conflated a genuine empty result with an API/SDK failure, hiding the actual failure from the user.

This is a verified failure mode in the deployed code and it matches the cross-account symptom. The available remote evidence does not expose the user's browser console or network trace, so the exact request that failed in their session cannot be claimed as directly observed.

## Changes in this fix

1. `Jobs.getOpenJobs()` now throws a clear initialization error if the production Supabase client is configured but the SDK/client could not initialize; it no longer silently returns an empty array in that state.
2. The production Find Work feed now attempts the live Supabase Jobs query directly instead of allowing the health preflight to route it to browser-local storage.
3. If the actual live query fails, the page shows a visible “We couldn't load live projects” error with the returned message/code and a Retry action. It no longer reports an API failure as “no jobs”.
4. Bumped the shared Supabase client cache key to `v=26` on all 21 HTML pages so every page uses the same client build.
5. Expanded `scripts/check-job-feed.mjs` to guard the direct-live-query path, initialization error, visible error state, and cache-busting version.

## Verification

- Live Supabase SQL: 4/4 open jobs visible under `authenticated` role.
- Live Supabase SQL: 4/4 corresponding public profile rows readable.
- Live schema: all fields used by the job query exist.
- Static regression test: added to the existing `npm run test:job-feed` suite.
- **Not claimed:** a real browser sign-in session using the user's own freelancer account was not available to this audit run. A browser-based two-account end-to-end check is still required to confirm the user's exact session and verify that the job card renders in their browser.

## Expected result after deployment

With the live API available, the freelancer Find Work feed should show all open jobs from Supabase, including the GAHANS COACHING CENTER listing. If the API is genuinely unavailable, the page will show a visible loading error and Retry action rather than silently displaying a false empty feed.
