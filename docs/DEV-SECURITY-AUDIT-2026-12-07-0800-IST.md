# GAHONSH Development & Security Audit — 7 December 2026, 08:00 IST

Repository: [gahonsh-blip/gahonsh-blip.github.io](https://github.com/gahonsh-blip/gahonsh-blip.github.io)  
Production: https://gahonsh-blip.github.io/  
Supabase project: `evdpmombgymthzqegqwr`  
Audited main: `8958d4bcfe0c209662d58298fa98cbca6082bbfa`

## Executive result

The previous GitHub Pages deployment failure is no longer current: the latest main push has a successful Pages deployment. Marketplace CI and the scheduled daily audit are green. The highest-priority new finding is a broad authenticated SELECT policy on the private `resumes` bucket. This can expose resume objects to unrelated signed-in accounts when paths are known or discovered. It requires a separate owner-approved Storage policy migration; no production policy was changed.

## Scope and evidence

- GitHub repository metadata, main branch head, latest commits, open PRs/issues, workflow runs, workflow definitions and repository tree.
- Project scripts and CI workflow; file-transfer implementation and its ZIP safety regression test; file-transfer documentation.
- Live Supabase Advisor, public schema/migration inventory, deployed Edge Function metadata/source, selected SECURITY DEFINER function bodies and EXECUTE ACLs, storage.objects policies, and pg_cron extension presence.
- Read-only checks only. No customer rows, payment rows, credentials, or production configuration were changed.

## Verified findings

### High — resume bucket read policy is too broad

Live catalog result for `storage.objects`:

- Policy: `Authenticated users can read resumes`
- Command: SELECT
- Role: authenticated
- Predicate: `bucket_id = 'resumes'`

The predicate contains no owner, application/job relationship, recruiter/client, or admin condition. A private bucket is not sufficient when the object SELECT policy grants every authenticated user access to all objects in that bucket. Exact exploitability depends on object-path discovery and bucket API behavior, but the authorization boundary is clearly broader than least privilege. Owner approval is required for a policy migration and cross-account tests. **No change made.**

### Warning — Supabase Advisor privileged function notices

Live Advisor: 3 anonymous-executable and 25 authenticated-executable SECURITY DEFINER functions. The 3 anonymous-callable functions were inspected:

- `get_client_record(uuid)`: public profile view and aggregate job/contract counts.
- `get_worker_record(uuid)`: public profile, ratings, portfolio and work-summary fields.
- `is_admin()`: checks the current Auth identity and returns false for anonymous null identity.

These look like intended public profile helpers, not proven private-data disclosure. Keep output fields public-only and document/test the exception. The 25 authenticated definer RPCs need per-function authorization review; no blanket revoke is appropriate.

### Warning — leaked-password protection disabled

Supabase Advisor continues to report this Auth setting disabled. Owner action in Supabase Auth settings is required; not changed.

### Informational — three RLS-enabled tables have no policies

`email_outbox`, `payment_events`, `payment_orders` are default-deny for API roles. Confirm service-role-only access remains the intended model. No policies were added.

### Informational — 38 unused-index notices

Do not drop indexes based only on the advisor counter; observe production query workload and write cost first.

### GitHub process control

The main branch endpoint reports `protected: false`. Required CI / branch protection is not enabled. This is an owner governance decision; no protection setting was changed.

## Positive controls verified

- `scan-file-transfer`: active, JWT verification enabled; server ZIP scanner checks entry count and expanded size, blocked launchers, path traversal, symlinks, nested archives, encrypted/malformed ZIPs and private .git metadata.
- `payment-webhook`: active, JWT verification disabled for provider callback; raw-body HMAC-SHA256 is verified before parsing, event id/type are required, event storage uses a service-role idempotent RPC. Live provider signature delivery and secret presence were not tested.
- `send-email`: active, JWT verification disabled but a separate `EMAIL_DRAIN_SECRET` header is required before mail batch claim. Secret presence and scheduled invocation were not tested.
- `create-payment-order`: active, JWT verification enabled; validates bearer identity, loads contract amount server-side, requires the contract client and reserves one order. No payment was initiated.
- Storage bucket policies are private-object policies; however the resume SELECT policy above is overly broad.

## GitHub Actions / deployment

| Run | Result | Evidence |
| --- | --- | --- |
| Marketplace CI on main commit | PASS | [47728862966](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/47728862966) |
| Publish GitHub Pages | PASS | [47728862864](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/47728862864) |
| Pages build/deployment | PASS | [47728861808](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/47728861808) |
| Scheduled daily audit | PASS | [47707286194](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/47707286194) |

Scheduled audit steps all passed: `npm ci`, production dependency `npm audit --omit=dev --audit-level=high`, lint, build, full regression suite, live sitemap/SEO audit, and runner-side response-time sampler. The audit artifact is available for 14 days. The earlier deployment artifact retrieval failure noted in the previous report is superseded by the successful latest Pages run.

## Test and journey status

| Area | Status |
| --- | --- |
| npm production dependency audit | PASS (scheduled workflow) |
| Lint / build / full regression suite | PASS (scheduled workflow and latest CI) |
| Live sitemap / SEO structure | PASS (scheduled workflow) |
| Runner response-time sampler | PASS (sample step; values not independently extracted here) |
| Supabase Advisor security checks | Findings remain; not clean |
| Client/freelancer real-account E2E | NOT RUN — no test accounts/session available; real users avoided |
| Public browser console / visual route crawl | NOT RUN — available public browser could not render production; metered browser avoided under ₹0 rule |
| Mobile / desktop visual review | NOT MEASURED |
| Lighthouse / field Core Web Vitals | NOT MEASURED |
| Auth expiry / sign-out / role-boundary live E2E | NOT RUN |
| Live webhook signed delivery | NOT RUN; no test payment/provider event sent |
| Secret scan | NOT independently run this turn; GitHub Actions audit workflow does not claim one |

## Performance status

Core Web Vitals are **NOT MEASURED**. No field LCP/INP/CLS or Lighthouse report was produced. The scheduled workflow's lightweight response sampler passed, but that is not a Core Web Vitals result. Google web.dev's current good targets are LCP <= 2.5s, INP <= 200ms and CLS <= 0.1 at the 75th percentile, segmented by mobile and desktop: https://web.dev/articles/vitals (reviewed 7 Dec 2026).

## Marketplace / platform research

- Upwork Help, “How to share documents, files, and more on Upwork” (accessed 7 Dec 2026): Messages attachments are discoverable in Files & Links, with Dropbox and screen sharing options; this supports GAHONSH's one-project file workspace and clear participant-only sharing. https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- Supabase Changelog, “Supabase Storage: Versioning (Public Alpha)” (1 Dec 2026): versioning/lifecycle controls can help recover overwritten/deleted objects, but it is a public alpha feature and not assumed available or enabled on this free project. https://supabase.com/changelog?types=new-feature
- Supabase Security Changelog (6 Oct 2026): scoped personal access tokens are generally available; relevant to future least-privilege administrative automation credentials, not an invitation to add or store tokens in GitHub. https://supabase.com/changelog?tags=security
- GitHub Pages publishing source guidance (accessed 7 Dec 2026): recommended Actions flow uploads a Pages artifact then deploys it from the default branch; useful when diagnosing the earlier artifact lookup failure. https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
- Google web.dev Core Web Vitals thresholds (updated 7 May 2025; accessed 7 Dec 2026): use real-user 75th percentile data for LCP, INP and CLS; prevents treating a simple response-time sampler as a field UX measurement. https://web.dev/articles/defining-core-web-vitals-thresholds

## Recommendations / owner gates

1. **P1:** Approve a separate Storage RLS migration for `resumes` with owner-only read plus narrowly defined applicant/recruiter access and admin support; add cross-account regression tests first.
2. **P1:** Enable leaked-password protection after owner review.
3. **P1:** Review all 25 authenticated SECURITY DEFINER RPCs for `auth.uid()`, ownership/role checks, argument tampering, and server-only execution needs. Preserve intentional public profile helpers only.
4. **P1:** Enable main branch protection and require Marketplace CI checks; this is not currently active.
5. **P2:** Review the three default-deny tables and prove service-role-only workflow access.
6. **P2:** Verify `pg_cron` and PR #76 separately; live extension query returned no pg_cron row, so no Supabase cron job is claimed active.
7. **P2:** Run real but isolated two-account acceptance for folder upload/download, proposals, contracts, profile, messages, sign-out and session expiry when non-customer test accounts are available.
8. **P2:** Use a free authorized browser/performance workflow for mobile/desktop screenshots, console errors and Lighthouse/field metrics; do not use paid TinyFish wallet credits.

## Changes in this PR

Documentation only:
- Adds this dated audit report.
- Appends live-observation corrections and the resume Storage policy finding to `docs/SECURITY-ADVISOR-2026-12.md`.

No application code, schema, RLS, grants, Auth, Storage, payment, webhook, secrets, production data or deployment settings changed. No merge or manual deploy performed by this audit.
