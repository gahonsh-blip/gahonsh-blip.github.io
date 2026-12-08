# GAHONSH UI/UX Page & Route Inventory

**Snapshot:** 7 December 2026, 09:30 IST  
**Repository:** `gahonsh-blip/gahonsh-blip.github.io`  
**Branch:** `docs/uiux-run11-status-2026-12-07` (PR #91; based on main after PR #89 merge)  
**Source:** recursive Git tree on `main`, not truncated

## Coverage rules

- This is a repository HTML-file inventory, not a claim that every URL is a working public route.
- Public content fetch means page text, metadata and links were retrieved; it is not a screenshot, visual viewport audit or keyboard/pointer interaction test.
- Finance and school sub-sites are included in the 82-file repository count but are not assumed to be part of the core freelancing marketplace.
- Authenticated dashboards, contract conversations and workspace data are not audited without isolated test sessions.
- Earlier inspection-client failures for the public URLs listed below are superseded by successful content fetches in Run 9; do not keep those URLs marked as currently blocked.
- Guessed root URLs signin.html, signup.html and reset-password.html returned 404 and are not registered standalone routes; authentication currently uses a modal entry.

## Current snapshot totals

| Measure | Count |
|---|---:|
| HTML files discovered | 82 |
| Source paths inventoried | 82 |
| Public pages content-fetched | 16 |
| Noindex contract pages fetched | 2 |
| Marketplace dashboard public shell fetched | 1 |
| Core marketplace files source-reviewed | 7 |
| Screenshot/visual audits | 0 |
| Keyboard/pointer interaction audits | 0 |
| Source-fixed pages | 1 (jobs.html, PR #86) |
| Visually pending pages | 82 |
| Current confirmed route-blocked public pages | 0 |
| Other HTML files not content-fetched | 57 |
| Authenticated states pending | Dashboard, workspace, messages |
| PR #83 | Merged |
| PR #86 | Merged |
| PR #89 | Merged; Marketplace CI #461 passed |
| PR #91 | Open; Marketplace CI #482 passed; one review thread and tracker correction pending |

## Core marketplace and company pages

| File / route | Main experience | Current audit status |
|---|---|---|
| `index.html` | Main landing / entry | Source inventoried; visual pending |
| `home.html` | Home / marketing | Source inventoried; visual pending |
| `about.html` | Company information | Source inventoried; visual pending |
| `services.html` | Services discovery | Source inventoried; visual pending |
| `catalog.html` | Service catalogue | Source inventoried; visual pending |
| `pricing.html` | Pricing | Source inventoried; visual pending |
| `fees.html` | Marketplace fee explanation | Source inventoried; visual pending |
| `contact.html` | Contact form | Source inventoried; visual pending |
| `privacy-policy.html` | Privacy policy | Source inventoried; visual pending |
| `terms.html` | Terms | Source inventoried; visual pending |
| `dispute-policy.html` | Dispute policy | Source inventoried; visual pending |
| `thank-you.html` | Submission confirmation | Source inventoried; visual pending |
| `googleb9deb43124fcee02.html` | Search verification endpoint | Technical endpoint; not a UX page |

## Marketplace discovery, hiring and work flows

| File / route | Main experience | Current audit status |
|---|---|---|
| `jobs.html` | Freelancer job feed, search and filters | Source-reviewed; PR #86 merged and `:focus-within` rule confirmed in default-branch source; live keyboard, visual and responsive verification pending |
| `job-details.html` | Job detail and proposal entry | Source inventoried; visual pending |
| `post-job.html` | Client job-post form | Source inventoried; visual pending |
| `find-talent.html` | Client talent search / matching | Source inventoried; visual pending |
| `portfolio.html` | Freelancer portfolio | Source inventoried; visual pending |
| `dashboard.html` | Private website editor; write APIs require server.js | Source inventoried; editor access/runtime visual pending |
| `marketplace-dashboard.html` | Role-based marketplace portal | Source inventoried; authenticated visual pending |
| `messages.html` | Messaging | Source inventoried; visual pending |
| `workspace.html` | Contract / milestone workspace | Source inventoried; visual pending |
| `admin.html` | Marketplace administration | Source inventoried; authenticated visual pending |
| `dasbord.html` | Legacy/misspelled dashboard path | Source inventoried; route purpose/redirect status pending |
| `super-agent.html` | Super-agent surface | Source inventoried; access and visual status pending |
| `lead-automation/index.html` | Lead automation app | Source inventoried; access and visual status pending |

## Finance sub-site — public information pages

All are inventoried from the repository; production accessibility and visual rendering were not verified in this run.

- `finance/site/index.html`
- `finance/site/404.html`
- `finance/site/about.html`
- `finance/site/accessibility.html`
- `finance/site/aml-policy.html`
- `finance/site/careers.html`
- `finance/site/client.html`
- `finance/site/contact.html`
- `finance/site/cookie-policy.html`
- `finance/site/eligibility-documents.html`
- `finance/site/emi-calculator.html`
- `finance/site/fair-practices.html`
- `finance/site/faq.html`
- `finance/site/glossary.html`
- `finance/site/grievance.html`
- `finance/site/how-it-works.html`
- `finance/site/insights.html`
- `finance/site/international-borrowers.html`
- `finance/site/loan-products.html`
- `finance/site/locations.html`
- `finance/site/partners.html`
- `finance/site/press.html`
- `finance/site/privacy.html`
- `finance/site/rates-fees.html`
- `finance/site/recovery.html`
- `finance/site/reset-password.html`
- `finance/site/responsible-lending.html`
- `finance/site/security.html`
- `finance/site/signin.html`
- `finance/site/signup.html`
- `finance/site/sitemap.html`
- `finance/site/terms.html`
- `finance/site/ways-to-repay.html`

## Finance sub-site — authenticated / operational pages

- Admin: `finance/admin/index.html`, `applications.html`, `audit.html`, `client-completion.html`, `customers.html`, `documents.html`, `imports.html`, `loan-products.html`, `loans.html`, `messaging.html`, `reports.html`, `reset-password.html`, `rules.html`, `settings.html` (14 files; admin subpaths are under `finance/admin/`).
- Agent: `finance/agent/index.html`.
- Customer: `finance/customer/index.html`.
- Mobile: `finance/mobile/applications.html`, `finance/mobile/loans.html`.
- Finance root: `finance/index.html`.

## Upper Wala Alam Play School sub-site

- `upper-wala-alam-play-school/index.html`
- `upper-wala-alam-play-school/admission-form.html`
- `upper-wala-alam-play-school/programme.html`
- `upper-wala-alam-play-school/rules.html`

## Shared layouts and runtime surfaces to map in the next browser pass

- Shared header, primary navigation, footer and mobile navigation.
- Authentication modal/page, sign-up, sign-in, password reset and role selection.
- Client dashboard tabs, received proposals, job management, talent shortlist and contract actions.
- Freelancer dashboard tabs, profile completion, saved jobs, submitted proposals and job feed.
- Job-card, job-detail, proposal, portfolio and public-profile overlays.
- Messaging conversation list, thread, attachments and empty/loading/error states.
- Workspace contract, milestones, time entries, delivery and file-transfer states.
- Admin moderation and user-management screens.
- Query-string routes and hash routes discovered from internal links and scripts.

## Next inventory update

For each path, record the exact live URL, HTTP result, page title, role/access requirement, sections, key interactions, tested viewport widths, keyboard/screen-reader notes, screenshot/evidence link, and issue IDs. Keep inaccessible/authenticated pages marked **blocked**, not audited.


## Run 4 inventory note — 6 December 2026, 21:32 IST

- `jobs.html` is the only page with a new source-level review in this run. It is **not** counted as visually audited.
- The default-branch source still has a hover-only Services submenu. PR #86 proposes the `:focus-within` rule; it is not merged or production-verified.
- PR #86 Marketplace CI run #440 passed dependency installation, lint, build and test suite. Browser keyboard and responsive checks remain pending.
- Production root and `/jobs.html` remain inaccessible to the current inspection client; all 82 HTML files remain visual-pending. Authenticated routes are separately blocked pending isolated test access.
- The 82-file count remains a repository file inventory, not proof that all 82 are core marketplace routes or live URLs.


## Run 6 status correction — 7 December 2026, 00:26 IST

- Repository tree rechecked: 82 HTML files remain in the source inventory.
- Four public marketplace URLs were attempted through the web inspection path (root, jobs.html, job-details.html, post-job.html) and returned inaccessible responses. This is an inspection-tool limitation, not confirmed site downtime.
- The other 78 HTML files are untested, not blocked. Their deployment host and route availability must be established separately.
- CodeRabbit's inventory correction applied: dashboard.html is the private website editor requiring server.js for write APIs; marketplace-dashboard.html is the role-based marketplace portal.
- jobs.html keyboard dropdown fix was merged via PR #86 (merge commit 9f59a1ce7ec3dd34681830f26e008b7fdefe7b99). It is source-fixed, not visually or production-verified.
- No authenticated client/freelancer/admin visual states or responsive screenshots were obtained.


## Run 7 source review — 7 December 2026, 02:04 IST

The following five core marketplace pages were source-inspected from `main` during this run. None is counted as visually audited.

| File / route | Source evidence reviewed | Remaining verification |
|---|---|---|
| `jobs.html` | Confirmed merged `:focus-within` Services submenu rule; search/feed, filters, saved-search alerts, loading/error and empty states; responsive breakpoints 600/900px | Live keyboard behavior, 360/768/1024/1440px rendering, contrast, reduced motion |
| `job-details.html` | Project overview, skills and proposal form; labelled bid, delivery and cover-letter controls with native constraints | Authenticated form reveal, validation recovery, submit feedback, responsive/keyboard test |
| `post-job.html` | Labelled project title/category/pricing/budget/duration/scope/skills controls and native constraints | Authenticated reveal, conditional pricing validation, error recovery, submit state and responsive test |
| `find-talent.html` | Named search/filter controls; resume and invite dialogs with dialog semantics and labelled headings | Focus trap/return, Escape behavior, async states, mobile dialog sizing |
| `marketplace-dashboard.html` | Role-based portal; responsive breakpoints 480/640/768px; `aria-live`/busy listing state and labelled milestone/time-entry controls | Authenticated client/freelancer states, empty/error states, keyboard traversal and responsive screenshots |

### Run 7 route/access notes

- Production inspection attempts for the public root, `jobs.html`, `job-details.html`, and `post-job.html` returned inaccessible-tool responses on 7 December. This is not proof of production downtime.
- The other 78 inventoried HTML files remain untested; do not mark them blocked without a specific attempt and observed access result.
- `jobs.html` is source-fixed through merged PR #86, but is not visually or production-verified.
- `job-details.html`, `post-job.html`, `find-talent.html`, and `marketplace-dashboard.html` are source-reviewed only, not visually audited.
- A source scan found no page-local `prefers-reduced-motion` or explicit `:focus-visible` rule in the five sampled pages. Shared runtime style coverage and actual browser focus rendering are still to be traced; no confirmed global defect is asserted.
- CI: Marketplace CI run #447 and GitHub Pages publish run #26 succeeded for merge commit `9f59a1ce7ec3dd34681830f26e008b7fdefe7b99`. PR #83 head CI run #448 succeeded; its two CodeRabbit minor threads are resolved/outdated. Supabase Preview remains skipped/disabled.


## Run 9 live content audit — 7 December 2026, 05:02 IST

A free public content-fetch route successfully retrieved 16 public pages and nine noindex/role-specific pages. This replaces earlier failed inspection-client attempts for the same URLs; those failures are not current production-blocked evidence. This is content/metadata/link inspection only, not visual or browser-interaction verification.

### Public pages fetched (15)
`/`, `jobs.html`, `job-details.html`, `post-job.html`, `find-talent.html`, `about.html`, `services.html`, `portfolio.html`, `pricing.html`, `fees.html`, `contact.html`, `catalog.html`, `privacy-policy.html`, `terms.html`, `dispute-policy.html`.

### Noindex/role-context pages fetched
- `messages.html`: noindex; tells users to open a conversation from a contract card; no private conversation content fetched.
- `workspace.html`: noindex; public shell describes milestones, billable hours and verification, and points users to sign in or the portal.
- `marketplace-dashboard.html`: public shell fetched; initial loading placeholder observed in extracted markup. Source confirms a guest sign-in prompt replaces the placeholder. No authenticated role data was accessed.

### Route discovery from public navigation
The main navigation exposes homepage, jobs, find talent, post job, marketplace dashboard, about, services and anchors (`#excel`, `#pdf`, `#web`), portfolio, pricing, fees, contact, catalog, privacy, terms and dispute policy. Dashboard links to workspace; messages links to marketplace dashboard.

Guessed standalone root routes `signin.html`, `signup.html`, and `reset-password.html` returned 404. Do not list them as broken features: current auth entry is modal-based from the homepage. Dynamic query/hash states still need mapping.

### Page-level observations
- `jobs.html`: initial count is 0 in fetched markup; this is not proof that the live database has zero jobs. Source has distinct empty, saved-shortlist-empty and error/retry states.
- `job-details.html`: static markup contains Loading placeholders; verify valid job ID, missing ID, nonexistent record and network failure to ensure a recoverable final state.
- `post-job.html`: fixed/hourly pricing and brief-writing guidance present; form validation and submission remain untested.
- `find-talent.html`: categories, profile verification and resume-access guidance present; dialog focus/Escape/mobile behavior remains untested.
- `marketplace-dashboard.html`: guest sign-in branch and retry/error logic exist in source; client/freelancer role journeys remain untested.
- Marketing/legal pages expose title/description/canonical/viewport metadata in returned metadata. Visual typography, spacing, responsive tables, calculators and form states remain pending.

### Coverage snapshot
| Metric | Value |
|---|---:|
| HTML source files in repository | 82 |
| Inventoried source paths | 82 |
| Public pages content-fetched | 15 |
| Noindex pages fetched | 2 |
| Portal shell fetched | 1 |
| Screenshot/visual audits | 0 |
| Browser-interaction audits | 0 |
| Core marketplace files source-reviewed | 5 |
| Source-fixed pages | 1 (`jobs.html`, PR #86) |
| Guessed auth root URLs returning 404 | 3 (not registered routes) |
| Other HTML files not content-fetched | 64 |
| PR #83 | Merged |
| PR #86 | Merged |
| PR #89 | Open; documentation-only; CI required for latest commit |

**Important:** the earlier five public URL inspection failures are superseded by the successful content fetches in this run. Do not continue to count those routes as currently blocked. Keep visual audit count at zero because content extraction is not a screenshot or rendered viewport review.


### Additional Run 9 pages and aliases

- `admin.html` — noindex owner dashboard; sign-in gate and owner-management navigation visible; no owner data accessed.
- `dashboard.html` — noindex GAHONSH Studio visual editor; controls for choosing/uploading assets and editing pages; no write action taken.
- `dasbord.html` — noindex redirect alias to `dashboard.html`, not a separate marketplace dashboard.
- `super-agent.html` — noindex command console; read-only commands execute, destructive/write commands require typed confirmation; no command executed.
- `thank-you.html` — noindex enquiry success/confirmation page.
- `home.html` — noindex redirect alias to `index.html`.
- `lead-automation/` — public adjacent lead-to-sales pipeline with Discover, Audit, Score and Draft stages; displayed sample state says `sent: false` and `requiresApproval: true`; not counted as a core marketplace workflow.

Run 9 total content-fetch coverage: 16 public/indexable pages plus nine noindex/role/alias surfaces = 25 fetched URLs. The remaining 57 HTML files have not been content-fetched. No screenshot, viewport or interaction audit has been completed.


### Additional source review — Run 9

- `messages.html`: contract query context is required; guest and error states hide the composer; the composer appears only after the authorized conversation loads. `aria-live` / `aria-busy` are used for the thread.
- `workspace.html`: for signed-out users, contract/milestone loading is gated, but `renderKyc()` still runs. The guest KYC submit handler stores only metadata (ID, null `user_id`, filename, size, timestamp and pending status) in browser localStorage; the selected file bytes are not uploaded by this handler. It then shows a success notice, which may misleadingly imply server-side verification. Guest timesheet entries also use null `user_id` and localStorage. This is a high-priority product-trust/data-ownership finding, not evidence of server-side KYC exposure or a confirmed exploit. Review separately before changing behavior. Milestone actions retain disabled/error recovery behavior.
- `admin.html`: noindex owner console checks session and admin-gated profile RPC before rendering private data.
- Seven core marketplace files are cumulatively source-reviewed: jobs, job-details, post-job, find-talent, marketplace-dashboard, messages and workspace. Owner admin is tracked separately.


## Run 10 review correction — 7 December 2026, 06:27 IST

- The historical Coverage snapshot above is explicitly labelled interim; authoritative current totals remain in “Current snapshot totals” and the final Run 9 coverage table.
- Workspace guest-state review: test KYC rendering/submission and timesheet save as a signed-out visitor in an isolated environment. Confirm intended ownership, retention and whether guest drafts are local-only. Do not test with real customer KYC data.
- PR #89 CI run #460 passed for the prior head; this correction requires a fresh CI run. PR #89 remains open pending CI and review-thread resolution.


## Run 11 current-state correction — 7 December 2026, 08:00 IST

- PR #89 merged as `20a42b18750e3399f5c0db3d86e4fbca77b21878`; Marketplace CI #461 passed all steps, including the test suite.
- Fresh source review of `workspace.html` confirms guest KYC stores metadata only in localStorage; the selected document is not uploaded by this handler. A success notice can still imply a server submission. Guest timesheet entries are also localStorage-only with null `user_id`. Track as a high-priority product-trust/data-ownership issue; do not describe it as a confirmed backend leak.
- Live visual client retries for root, jobs, job-details and post-job remain inaccessible. This is an inspection limitation, not proof of production downtime.
- Visual audits: 0. Browser interaction audits: 0. Production visual verification: 0. Keep these counts unchanged until screenshot and real interaction evidence exists.


## Run 12 correction — 7 December 2026, 09:30 IST

- PR #91 head CI #482 passed, but the PR remains open pending one inline review thread and corrected current-state tracker rows.
- `workspace.html` stores KYC metadata in localStorage for both signed-in and guest users; the selected document bytes are not uploaded by this handler. The same success notice (“Submitted for review”) is misleading in both states. This is not evidence of server-side KYC exposure.
- Application code remains unchanged. KYC behavior requires a separate reviewed implementation decision for both account states.
- Screenshot/visual audits: 0. Browser interaction audits: 0. Production visual verification: 0.


## Run 12 inventory and audit status — 7 December 2026, 16:58 IST

### Repository tree refresh

- Current `main` recursive tree: 430 entries, not truncated; 82 HTML files.
- Existing 82-path inventory remains unchanged in count. It includes 26 marketplace/company-root and nested HTML files, 52 Finance HTML files and four Play School HTML files. This is a source-tree classification, not proof that every file is deployed at the same host or is a core marketplace journey.
- Historical content-fetch coverage remains 16 public/indexable pages plus nine noindex/role-specific surfaces. Do not count these as screenshot audits.
- Public production URL attempts in this run: `/`, `jobs.html`, `job-details.html`, `post-job.html`, `find-talent.html`; the inspection path returned inaccessible responses for all five. Mark them **live visual check pending / inspection unavailable**, not confirmed downtime.
- Current verified visual audit count: **0**. Browser keyboard/pointer interaction audit count: **0**. Authenticated client/freelancer/admin data was not accessed.

### PR #95 release status

- PR: https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/95
- Head: `c13ee40aea14cd62eba1f40c6a5ca353981276ba`; CI run `47770519172` succeeded.
- Comparison `main...PR head`: diverged; PR is 4 commits ahead and 6 commits behind current main.
- Three inline findings remain open: tablet regex false-positive, stylesheet cache token not bumped across 18 loading pages, and policy-page content-box overflow risk.
- Keep PR #95 **blocked from merge** until it is reconciled with current main, findings are fixed, fresh CI passes, and visual browser QA is recorded. The six main-only commits include file-transfer worker/client, Supabase client/config and migration changes; do not overwrite or drop them.

### Current page-state labels

| Page group | Count | State |
|---|---:|---|
| Core marketplace/company HTML routes and aliases | 26 | Source inventory; content evidence varies by page; visual pending |
| Finance public/information HTML | 33 | Inventoried; not part of the core marketplace visual count |
| Finance authenticated/operational HTML | 19 | Inventoried; role access and visual review pending |
| Play School HTML | 4 | Inventoried; separate site surface; visual pending |
| Technical verification endpoint | Included in repository 82 | Not a UX page |
| Total repository HTML | 82 | Tree verified |

### Research references added 7 December 2026

- Upwork job search, saved jobs and saved searches: https://support.upwork.com/hc/en-us/articles/211063078-How-to-search-for-jobs-on-Upwork
- Upwork talent search and location/time-zone filters: https://support.upwork.com/hc/en-us/articles/211063528-How-to-search-for-freelancers-on-Upwork
- Upwork client proposal review states: https://support.upwork.com/hc/en-us/articles/211063268-Where-can-I-see-the-proposals-submitted-for-my-job
- Freelancer.com browse tabs, saved search, filter panel and sorting: https://www.freelancer.com/support/freelancer/general/browse-freelancers-projects-and-contests-pages
- Freelancer.com project search and budget/skill filters: https://www.freelancer.com/jobs/search
- Freelancer.com bidding and milestone structure: https://www.freelancer.com/support/Project/how-to-bid-1633

These are public help/search pages only. Authenticated proposal, messaging and dashboard screens were not inspected.
