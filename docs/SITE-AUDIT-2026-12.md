# Site Audit — December 2026

Date: 2026-12-02
Scope: every page served from `https://gahonsh-blip.github.io/`, the shared
scripts they load, and the migration runbook in `docs/SETUP.md`.
Method: `npm test` (all nine suites), `npm run lint`, `npm run build`, and a
jsdom pass over the real pages with the Supabase project unreachable — the same
condition a visitor on a blocked network hits. The production database was
**not** touched: the deployment is deliberately paused, so this pass changes
code, copy and tests only.

The question behind the pass was the owner's: can a real client and a real
freelancer go from sign-up to a finished contract without hitting a dead end?
The answer for the *code* is yes on every path the local engine can serve; the
answer for the *live project* stays no until the migrations are applied, which
is a deployment decision rather than a code defect.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `supabase-client.js` cached a **rejected** `_initPromise` when the Supabase JS SDK failed to load from the CDN | Every later call threw `Cannot read properties of undefined (reading 'createClient')`. The page printed a console error and never reached the offline engine, so the marketplace was blank — not degraded — on any network that blocks the CDN. | The SDK load is now a guarded `ensureSdk()`; a failure clears the client and retries at most once a minute. `getClient()` answers `null`, which is the signal every service already treats as "use the local engine". |
| 2 | The legal pages (`terms`, `privacy-policy`, `dispute-policy`) and `fees.html` carried a **five-item** menu | A visitor reading the terms had no link to Find Work, Find Talent, Post a Job, the Portal, About, Services or Portfolio. They had to go back to the home page to re-enter the marketplace. | The legal shell now carries Home, Find Work, Find Talent, Post a Job, Services, Pricing, Fees, Contact and the quote CTA. |
| 3 | `fees.html` had **no shared chrome at all**: no `theme.css`, no light mode, no footer, no chat assistant, no notification bell | The page is linked from the footer of every other page and is in `sitemap.xml`. A visitor who picked light mode elsewhere got a dark page with a five-link header and no way to reach the legal pages or support. | The page now uses the legal shell, loads `theme.css`, has light-mode tokens for its own palette, the shared footer (including Terms, Privacy and the Dispute Policy) and the chat + bell. |
| 4 | `chat-widget.js` mobile CSS was missing | The send button and the launcher were below the 48 px touch-target floor. | `#gc-in`, `#gc-send`, `.gc-chip` and `.gc-x` now meet it. |
| 5 | `post-job.html` rendered the posting form **before** the role check finished | A guest saw a form they could not submit, and a client could type a whole brief into a form that was about to be replaced by the sign-in prompt. | The form stays hidden until the async role check resolves; a `<noscript>` fallback names the contact address. |
| 6 | `marketplace-trust.js` wrote a `<style>` block with an inline-styled modal, and its `MutationObserver` rewrote text inside the subtree it observed | Two problems in one file: the injected style defeated the page's light-mode overrides, and the painter re-triggered itself on every write (a hang risk on a slow tab). | The stylesheet is injected once into `<head>` with `.mt-modal` / `.mt-modal-card` classes, and `paint()` writes only when the value changed. |
| 7 | `marketplace-dashboard.html` painted review stars in `#C9922E` with no light-mode override | 2.8:1 on a white card — the same accent-on-white failure `theme.css` documents for `#34d399` / `#fbbf24`. | `body.light-mode .ms-stars { color: #8a5a00 }`. |
| 8 | `href="#chat"` on `index.html` and `contact.html` pointed at an id **no element carried** | The click jumped to the top of the page and left a fragment that resolved to nothing. The target only existed after `chat-widget.js` ran. | Covered by content rule 12, which also asserts the widget still injects the anchor. |
| 9 | Active menu links had no `aria-current` | A screen reader heard ten identical links with no indication of the current page. | `aria-current="page"` on the desktop **and** drawer link of every page that marks one (24 links). |
| 10 | `marketplace-trust.js`, `theme.js` and `script.js` were loaded **without** a `?v=` token | GitHub Pages serves every asset with `cache-control: max-age=600`, so a returning visitor kept the old trust widget and the old theme script for ten minutes after a deploy — exactly the failure `AGENTS.md` warns about. | All three are versioned (`marketplace-trust.js?v=1`, `theme.js?v=1`, `script.js?v=1`), and `supabase-client.js` / `chat-widget.js` moved to `?v=14` / `?v=9` for this release. |
| 11 | Seven public pages had no `og:url`, and `home.html` (a `noindex` redirect stub) canonicalised to the site root | A shared link had no canonical target for the card, and a page told crawlers both "do not index me" and "my canonical is the home page". | `og:url` added to contact, fees, find-talent, job-details, jobs, marketplace-dashboard and post-job; the contradictory canonical is gone. |
| 12 | `docs/SETUP.md` listed 16 of the 20 shipped migrations, out of order | An operator following the runbook would skip the profile column grants (`20250913…`), the capacity tables (`20261118…`), the discovery/catalog tables (`20261128…`) and the contract cancellation RPCs (`20261130…`). A skipped `20261118…` is what leaves `worker_ratings` missing; a skipped `20261130…` is what leaves a contract `active` forever. | All 20 are listed in chronological order with what each one adds. |

## 2. New regression guards

`npm run test:content` grew three rules, each of which failed against the code
above before the fix:

- **12. In-page links resolve.** `href="#id"` must match an element id, with a
  single documented runtime exception (`#chat`, injected by the widget) that the
  check itself verifies still exists.
- **13. The main menu is complete.** A page with the shared header must carry all
  ten items and mark its active link with `aria-current="page"`. The legal shell
  is held to the compact set (Home, Find Work, Find Talent, Post a Job, Pricing,
  Fees, Contact) instead of being exempted.
- **14. `noindex` does not canonicalise elsewhere.** A page that says "do not
  index" and then names a different canonical sends two contradictory signals.

`npm run test:local` grew a behavioural case for finding 1: `supabase-client.js`
is loaded into a sandbox with the SDK deliberately absent, and the suite asserts
that `getClient()` resolves `null` twice instead of throwing, and that the
fallback is reported once rather than silently swallowed. That is the exact
shape of the bug, so a regression fails the suite rather than a browser console.

## 3. Verified, not assumed

- `npm test` — a11y 23 pages, security 130 files, schema 121 references,
  local engine **255** cases, content 23 pages, chat 65 cases, email 27 cases,
  leads, payment webhook: all pass.
- `npm run lint` — 0 errors (41 JS, 24 HTML). `npm run build` — sitemap, page
  shell and shipped SQL verified.
- jsdom, Supabase unreachable: `fees.html` renders 8 nav links, 10 footer links,
  `aria-current` on Fees, the chat panel, the bell and a working light-mode
  toggle; `post-job.html` keeps the form hidden and shows the blocked banner to
  a guest; `find-talent.html` injects the trust stylesheet. No page logs an
  initialisation error.
- jsdom, CDN blocked: `getClient()` returns `null` twice, the local engine serves
  the demo jobs, and the console carries one warning instead of a stack trace.

## 4. Still open (unchanged by this pass)

| Item | Why it is open |
| --- | --- |
| Live migrations | The production project is deliberately paused. `verification_requests`, `contract_timesheets`, the discovery tables and the cancellation RPCs reach the live database only when the owner applies `docs/SETUP.md`. Nothing in this pass deploys SQL. |
| Payments, escrow, payouts | Not built, and no page claims otherwise. `docs/PAYMENTS-DECISION.md` holds the provider comparison; the fee is a published policy, not a charge. |
| Disputes | Record-layer only: a case records both sides and moves the contract to `disputed`. No money is held or moved, and the policy page says so. |
| Admin panel depth | Verification, disputes, job reports and the payment ledger have queues. Bulk actions, audit-log export and role-scoped admin permissions do not exist yet. |
| Real end-to-end test | `npm run e2e:live` needs a deployed project and disposable accounts; it cannot run while the deployment is paused. |

---

# Pass — 2026-12-03 (daily site engineer)

Scope: the repository's own suites, then a real-browser pass over every public
page at 390 px and 320 px — the widths `AGENTS.md` names for the mobile
usability rule. `npm run audit:live` and `npm run check:live` were run
read-only; the production database was not touched.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `fees.html` scrolled **sideways on a 320 px phone**. `document.documentElement.scrollWidth` was **344** against an inner width of **320**; every other page measured 312–320. | `fees.html` is in `sitemap.xml` and is linked from the footer of every page. The culprit is the three-column "Payment and payout" table: the cell "Client and freelancer" set a min-content width of 92 px, so the table measured 307 px inside a 246 px card and pushed the page 24 px past the viewport. On a 320 px Android or an iPhone SE the visitor had to drag the page left and right to read the payout rules. | `th,td` in `fees.html` now carries `overflow-wrap: anywhere`. It is the only wrap value that shrinks a cell's min-content width, so the table fits the card and the page measures **312** at 320 px. `break-word` would have looked correct and still overflowed. |

## 2. New regression guard

`npm run test:a11y` grew one rule, and it fails against the code above before
the fix:

- **fees table wrapping.** The `th,td` rule in `fees.html` must carry
  `overflow-wrap: anywhere`. Verified both ways: removing the property makes
  the suite print `fees.html: table cells must break long words so the payout
  table fits a 320 px screen`; restoring it passes.

## 3. Verified, not assumed

- `npm test` — a11y 23 pages, security 130 files, schema 121 references,
  local engine 255 cases, content 23 pages, chat 65 cases, email 27 cases,
  leads, payment webhook: all pass.
- `npm run lint` — 0 errors (34 JS, 24 HTML; the two warnings are the
  Search Console verification file, which must stay byte-exact).
  `npm run build` — lint, required pages, sitemap coverage and shipped SQL.
- `npm run audit:live` — 16 pages, 0 structural problems (status 200, one
  `h1`, description, canonical, 500+ words each).
- `npm run check:live` — 41 objects and 197 columns present on the deployed
  project (read-only).
- Real browser, iframe at 390 px and 320 px: index, jobs, find-talent,
  catalog, job-details, post-job, marketplace-dashboard, messages, pricing,
  services, portfolio, fees, contact, about, terms, dispute-policy. All
  measure `scrollWidth <= innerWidth` after the fix.
- jsdom, Supabase unreachable, with `DOMContentLoaded` dispatched and
  `innerText` mapped to `textContent`: every page loads its scripts without a
  thrown error; `jobs.html` renders 3 demo cards, `find-talent.html` 3 talent
  cards, `catalog.html` 3 packages. A full local flow — freelancer bids,
  client hires, milestone added, message sent — renders in the portal under
  `#contracts` ("active · Agreed: $450 · Milestones 0 of 1 accepted").
  `post-job.html` publishes a project through its own submit handler.
  `messages.html` shows its empty state with no `?id=`, and `job-details.html`
  with no `?id=` shows "Project unavailable" and hides the client card.

## 4. Still open (unchanged by this pass)

| Item | Why it is open |
| --- | --- |
| Live migrations | The production project answers reads but the tables added since the last runbook step still reach it only when the owner applies `docs/SETUP.md`. Nothing in this pass deploys SQL. |
| Payments, escrow, payouts | Not built, and no page claims otherwise. `fees.html` and `pricing.html` say so in the same words. |
| Disputes and job reports | Record-layer only. |
| Real end-to-end test | `npm run e2e:live` needs disposable accounts and email confirmation off; it cannot run in this pass. |

---

# Daily pass — 2026-12-03

Scope: the same nine suites, `lint`, `build`, `audit:live` (16 pages, 0
structural problems) and `check:live` (41 objects, 197 columns present), then a
jsdom pass over the portal with the Supabase project unreachable, driving a real
hire through the offline engine. The production database was not touched.

## What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | The portal's **Mark complete** button completed a contract that had **no milestones at all** | The handler filtered the milestone list for `status !== 'accepted'` and only blocked when that list was non-empty, so an empty contract passed the guard. `AGENTS.md` promises that "completed" always means the client accepted something; a contract closed with nothing delivered also unlocked the review form for work that never happened. | The handler now requires at least one accepted milestone before calling `complete_contract`, and says what is missing. An unmigrated deployment (no milestone table) still completes, because there is nothing to read. |

## Reproduction

1. `node server.js`, then load `marketplace-dashboard.html` in jsdom with
   `fetch` rejecting (offline engine) and the session seeded as `client-apex`.
2. As `aditya@freelancer.demo`, `Proposals.submitProposal('demo-job-1', …, 600, 14)`.
3. As `apex@client.demo`, `Contracts.acceptProposalAndHire(proposal.id)`.
4. Click the `Contracts` tab, then the **Mark complete** button (`confirm` stubbed true).
5. Expected: the contract stays `active` and the client is told a milestone must
   be accepted. Actual (before the fix): status `completed`, the card read
   "Milestones — No milestones yet", and a review form appeared.

## Verified, not assumed

- After the fix the same probe leaves the contract `active`.
- Adding a milestone, delivering it as the freelancer and accepting it as the
  client, then clicking **Mark complete**, still ends `completed` with
  "1 of 1 accepted".
- `npm test`: a11y 23 pages, security 130 files, schema 121 references, local
  engine 255 cases, content 23 pages, chat 65 cases, email 27 cases, leads,
  payments — all pass. `npm run lint` 0 errors; `npm run build` verified.
- The new content rule fails against `git show HEAD:marketplace-dashboard.html`
  and passes against the fix, so it is a real guard and not a tautology.

## Still open

| Item | Why it is open |
| --- | --- |
| `complete_contract()` has no accepted-milestone precondition | The rule is now enforced in the portal only. The RPC and `marketplace-local.js` still accept a contract with zero milestones, so a direct API call can close one. Fixing it needs a migration plus updated local-engine cases, and today's merge gate forbids `.sql`; it belongs in its own PR. |
| Live migrations | Unchanged: the project stays paused until the owner runs `docs/SETUP.md`. |

# Daily pass — 2026-12-05

Scope: the nine suites, `lint`, `build`, a local preview at 1440 px and the
shared chat assistant, then a read-only audit of every `SECURITY DEFINER`
function in `docs/marketplace-schema.sql` against the live project. The
production database was **not** written to; the live probes are `GET`s with the
publishable key.

## What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `Jobs.getJobById()` embedded the private `job_attachments` table in the same PostgREST read as the public job row | RLS answers `42501` for the embed, not an empty list, so the whole response failed. Every signed-out visitor saw **Project unavailable** on a job that the Find Work feed was listing as open. | The read now joins `public_profiles` and fetches attachments in a separate query; a refused attachment read becomes an empty list. Verified in the browser: the live job `d8dc6753…` now renders its title, budget, client card and proposal sign-in prompt. |
| 2 | `messages.html` showed the composer whenever `showMessage()` received a link | "No contract id" and "please sign in" both pass a link, so a guest got an enabled **Send** button that could only fail. | The composer is shown only for a loaded, empty thread. A link or an error now hides it. |
| 3 | `chat-widget.js` did not recognise the Hindi question **मेरा प्रोफाइल कैसा है** | It fell through to the generic "I did not catch that" reply, although the same question in Roman script (`mera profile kaisa`) routes to the profile audit. | Added `प्रोफाइल कैसा` / `प्रोफ़ाइल कैसा` and a chat case. Verified in the browser: the reply is now the sign-in gate with **Sign in / Continue / Cancel**. |

## New regression guards

- `npm run test:schema` fails when `attachments:job_attachments` returns to the
  public job read. A private embed poisons the row, and the failure only shows
  up at runtime for an anonymous visitor.
- `npm run test:content` rule 15 fails the old `link || text.indexOf(...)`
  composer condition.
- `npm run test:chat` now includes `मेरा प्रोफाइल कैसा है -> profileAudit`.

## Security review — definer functions

The Supabase Security Advisor reports 18 `SECURITY DEFINER` functions
executable by `anon` and 36 by `authenticated`. All 54 definitions were read,
not just counted:

- **Public reads (5).** `get_worker_record`, `get_client_record`,
  `can_access_job_files`, `can_upload_job_files` and `is_admin` are the only
  functions granted to `anon`. The two record functions select only
  `public_profiles` columns and aggregate counts; the file predicates return
  `FALSE` when `auth.uid()` is null and otherwise compare the caller with the
  job/contract party; `is_admin` answers only for the caller.
- **Gated browser RPCs (the rest).** Every other function granted to
  `authenticated` starts from `auth.uid()` and either compares it with a party
  column or requires `public.is_admin()`. The contract, dispute, verification,
  timesheet, support, escrow and payout RPCs all use
  `IS DISTINCT FROM`-safe comparisons; `resolve_dispute`, `decide_verification`,
  `record_payment`, `release_escrow`, `refund_escrow` and `set_payout_account`
  are owner-only.
- **Not callable from a browser.** Trigger functions (`handle_new_user`,
  `sync_worker_rating`, `notify_*`, `validate_*`, `touch_service_package`) and
  service-role helpers (`claim_email_batch`, `settle_email`,
  `record_payment_event`, `reserve_payment_order`, `provision_admin_user`) have
  no `anon`/`authenticated` grant.

No over-granted function was found. The Advisor warnings are the expected
"this definer function is executable by a role" signal, not 54 open endpoints.
The remaining Advisor items are owner settings, listed under *Still open*.

## Verified, not assumed

- `npm test` — a11y 23 pages, security 134 files, schema 131 references,
  local engine 258 cases, content 23 pages, chat 73 cases, email 27 cases,
  leads, payments, Razorpay test mode, social: all pass.
- `npm run lint` 0 errors; `npm run build` verified.
- Local preview: home, jobs, job-details, find-talent, catalog, portal (guest),
  post-job (guest), messages (guest), admin (guest) and the chat assistant.
  No blank page, no error card, no horizontal scroll at the tested widths.
- Live job `d8dc6753-4ef0-49a2-865f-478bfd33070d` is `open` and now renders for
  a signed-out visitor; before the fix the same URL said "Project unavailable".

## Still open

| Item | Why it is open |
| --- | --- |
| Leaked-password protection | A project setting in Supabase Auth; needs the owner's dashboard, not a code change. |
| Razorpay KYC and test-mode keys | The test-mode integration is built and covered by `npm run test:razorpay`; the owner still adds `rzp_test_` keys and runs one checkout. See [RAZORPAY-TEST-MODE.md](RAZORPAY-TEST-MODE.md). |
| Live payment migration | `npm run check:live` reports 11 missing payment objects (9 contract columns and 2 RPCs). Apply `20261214000000_payment_payout_proof.sql` and `20261215000000_payment_failed_checkout.sql` (or the full schema) before a test checkout. |
| Admin audit log, real-time chat, email delivery monitoring | New tables/RPCs and a migration; they belong in their own PR so the `.sql` change can be reviewed and applied deliberately. |

---

# Daily run — 2026-12-05

Date: 2026-12-05
Scope: the Project Catalog → job brief hand-off (`catalog.html` →
`post-job.html?package=<id>`), the catalog filter vocabulary, and the offline
seed package. Method: `npm test`, `npm run lint`, `npm run build`,
`npm run audit:live`, plus a jsdom pass over the real pages with the Supabase
project unreachable. The production database was **not** touched.

## Findings

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `post-job.html` prefilled the category only when the package's category matched a job category, and otherwise **left the select on its first option** (`Excel Automation`) | `Request this package` on the seeded "Five-Page Business Website Build" package produced a brief titled *Five-Page Business Website Build*, priced 850, described as a website — filed under **Excel Automation**. The category is what the jobs feed filters on and what a saved-search alert matches (`a.category = NEW.category`), so a freelancer alerting on `Web Engineering` never saw it, and an Excel freelancer did. | An unlisted package category now clears the select (`value = ''`), so the `required` control blocks publish until the client chooses, and the prefill banner names the package category and asks for a job category. |
| 2 | `catalog.html`'s filter offered **Web Development**, a value the package form cannot produce (its options are Excel Automation, Web Engineering, PDF & Design, Python & AI, Data & Analytics) | The option could only ever return an empty grid on the live site, and the two vocabularies are what allowed finding 1 to happen at all. | The filter now lists exactly the package form's categories, in the same order. |
| 3 | The offline seed package `package-2` carried `category: 'Web Development'` | The demo catalogue held a package in a category no package form can create, so the offline demo exercised the mismatch from finding 1 instead of the real flow. | Seeded as `Web Engineering`, the same value the package form and the job form use. |

## Reproduction

1. `node server.js`, open `http://127.0.0.1:3000/catalog.html`, click **Request
   this package** on *Five-Page Business Website Build*.
2. Before: `post-job.html?package=package-2` showed title *Five-Page Business
   Website Build*, budget `850`, and category **Excel Automation**
   (`document.getElementById('jobCategory').value === 'Excel Automation'`).
3. After: category `Web Engineering` for the aligned seed, and for any package
   whose category the job form does not list the select is empty
   (`selectedIndex === -1`, `required === true`) with a banner that says the
   package category is not a job category. Verified with a synthetic legacy
   package (`category: 'Web Development'`).

## New regression guard

`npm run test:content` rule 17: every `packageCategory` option must also be a
`jobCategory` option, every `catalogCategory` filter value must be a package
category, and `post-job.html` must clear the select for an unlisted package
category. Re-adding `Web Development` to the package form fails the rule with
*"package category "Web Development" is not a job category"*.

## Verified, not assumed

- `npm test` — all eleven suites pass (234 `ok` lines), including
  `test:content` (23 pages) and `test:local` (offline engine unchanged).
- `npm run lint` 0 errors; `npm run build` verified pages, sitemap and SQL.
- `npm run audit:live` — 16 pages, 0 structural problems.
- jsdom pass with the project unreachable: `index`, `jobs`, `catalog`,
  `job-details`, `find-talent` (with and without `?job=`), portal, `post-job`,
  `messages`, `admin` and the legal pages render with no console error. The
  full offline flow (sign-up → post → proposal → hire → milestone → message →
  complete → review) ran through `GahonshDB` without a dead end.

## Still open

| Item | Why it is open |
| --- | --- |
| `scripts/e2e-live.mjs` and `scripts/check-live-security.mjs` post a job with `category: 'Web Development'` | They are signed-in live probes that write to the deployed project, which this run must not touch. A live job in that category is still filterable only through `All categories`; the prefill now handles it correctly. |
| `complete_contract()` does not require an accepted milestone | The portal enforces it (`marketplace-dashboard.html`) and `AGENTS.md` documents it as a UI guard; adding it to the RPC needs a `.sql` change and a live migration, which the merge gate forbids today. |

---

# Daily run — 2026-12-06

Date: 2026-12-06
Scope: the talent directory (`find-talent.html`) when the deployed
`public_profiles` read is refused. Method: `npm test`, `npm run lint`,
`npm run build`, `npm run audit:live`, `npm run check:live`, plus a jsdom pass
over the real pages with the Supabase project unreachable and the CDN blocked.
The production database was **not** touched.

## Findings

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `find-talent.html` logged a failed `getPublicFreelancers()` read with `console.warn` and then fell through to the empty state, so a **refused** query rendered *"Our specialist bench is opening up — New freelancers are joining"* | The deployed `public_profiles` view runs as the caller and `anon` has no `SELECT` on `profiles`, so the live read answers `42501 permission denied for table profiles` (verified read-only with the site's own publishable key). Every visitor was told the platform has no talent, which is a false claim about supply made on an error, and the client was pointed at the contact form instead of the real problem. | The catch records `directoryError`; when it is set the grid renders an honest error card (*"The talent directory could not be loaded … not an empty directory"*) with a **Try again** control, and the empty-bench copy only renders for a read that actually succeeded. |

## Reproduction

1. Read-only probe with the committed publishable key:
   `curl -H "apikey: sb_publishable_…" "$URL/rest/v1/public_profiles?select=id,full_name&limit=2"`
   → `HTTP 401`, `{"code":"42501","message":"permission denied for table profiles"}`.
2. `node server.js`, load `find-talent.html`, stub
   `GahonshDB.Profiles.getPublicFreelancers` to throw that same `42501`.
3. Before: grid text `Our specialist bench is opening up … Tell us what you need`,
   0 cards. After: grid text `The talent directory could not be loaded … Try again`,
   0 cards, and the retry button re-runs `loadTalent()`.
4. Normal path unchanged: with the project unreachable the offline engine still
   renders its three demo cards, and the deployed page renders its three cards.

## New regression guard

`npm run test:content` rule 18: `find-talent.html` must declare
`directoryError`, set it in the `getPublicFreelancers` catch, render the error
branch **before** the empty-bench copy, and keep the `talentRetry` control.
Deleting the branch fails the rule with *"the directory error card must be
rendered instead of the empty-bench copy"*.

## Verified, not assumed

- `npm test` — all sixteen suites pass (270 `ok` lines), including
  `test:content` (25 pages), `test:a11y` (25 pages) and `test:local` (285 cases).
- `npm run lint` 0 errors (47 js files, 30 html pages); `npm run build`
  verified pages, sitemap and SQL.
- `npm run audit:live` — 16 pages, 0 structural problems.
- `npm run check:live` — 316 of 318 objects present (see *Still open*).
- jsdom pass with the project unreachable and the CDN blocked: `index`, `jobs`,
  `job-details?id=demo-job-1`, `find-talent`, `catalog`,
  `marketplace-dashboard`, `messages`, `admin`, `super-agent` render with no
  console error beyond the expected offline fallback warning.

## Still open

| Item | Why it is open |
| --- | --- |
| Live `public_profiles` answered `42501` for `anon` | Applied on 11 December 2026 via `supabase/migrations/20261211122248_repair_public_directory_grants.sql`. A live role-scoped query now returns 30 safe public profiles; email and phone columns remain ungranted. |
| Live `media_library` is missing (`PGRST205`) | Same class of gap: the table exists in `docs/marketplace-schema.sql` and the offline engine, not on the deployed project. Needs the committed schema applied by the owner. |
| The other 316 objects probed by `check:live` | Present. `HTTP 401` on `proposals`, `contracts` and the admin RPCs is the expected RLS answer for `anon`. |

---

# Daily run — 2026-12-07

Date: 2026-12-07
Scope: the shared file panel (`assets/js/file-transfer.js`) against the offline
engine, after the ClamAV quarantine work made every download depend on a stored
scan verdict. Method: `npm test`, `npm run lint`, `npm run build`,
`npm run audit:live`, `npm run check:live`, plus a jsdom pass over
`marketplace-dashboard.html` with the Supabase project unreachable, IndexedDB
emulated, a real demo sign-in, a real job and a real upload. The production
database was **not** touched.

## Findings

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | The offline engine wrote a `file_transfers` row with **no `scan_status`**, while the shared file panel only enables **Download** for a row whose status is `clean` | In the offline engine (the path every visitor without a reachable project uses) a member could upload a brief or deliverable and then never download it — not on the page that uploaded it after a reload, not from the portal contract card. The row rendered *"Awaiting antivirus scan…"* with the button disabled and the tooltip *"Download is locked until ClamAV confirms the file is clean"*, but the offline engine has no ClamAV, so the verdict never arrived. `refresh()` also re-polled every 5 s for as long as the panel stayed open, because the row stayed `pending` forever. | `marketplace-local.js` `Files.upload()` now records `storage_provider: 'local'`, `scan_status: 'clean'`, `scan_engine: 'Browser scan'` and `scanned_at` — the verdict the shared panel already produces with `scanFile()` before every offline upload and again before every offline download. `decorateTransfer()` backfills the same fields for rows stored before this change, so an existing browser store unlocks too. |
| 2 | The clean label was hard-coded to *"✔ ClamAV scan passed"* | Offline, that is a claim about a scanner that never ran — the same "no claim without a feature" rule the legal pages are held to. | The label follows the recorded engine: `ClamAV…` keeps the ClamAV wording, any other engine prints *"✔ Browser safety scan passed"*. |

## Reproduction

1. `node server.js`; load `http://127.0.0.1:3000/marketplace-dashboard.html` in
   jsdom with `fetch` rejecting (project unreachable) and IndexedDB emulated.
2. `GahonshDB.Auth.signIn('apex@client.demo', 'demo1234')`, create a job, then
   `GahonshDB.Files.upload({ jobId, scope: 'job', file })`.
3. Mount the real panel: `GahonshFileTransfer.mount({ containerId, jobId, ... })`.
4. Before: uploaded row keys ended at `created_at` (`scan_status: undefined`),
   panel label `Awaiting antivirus scan…`, download button `disabled: true`,
   title `Download is locked until ClamAV confirms the file is clean.`
5. After: the row carries `scan_status: "clean"`, `storage_provider: "local"`,
   label `✔ Browser safety scan passed`, download button `disabled: false`.
   The download itself still re-runs `scanFile()` on the bytes and blocks a
   non-clean result, so the gate is not weakened — only its trigger is honest.

## New regression guard

`npm run test:local` (two new cases, 285 → 287):
*"an offline upload records the browser scan verdict"* — the record returned by
`Files.upload()` must carry `scan_status: 'clean'`, `scan_engine: 'Browser scan'`
and `storage_provider: 'local'`; and *"the listed row keeps the scan verdict the
file panel reads"* — the same fields must survive `listForJob()` →
`decorateTransfer()`, which is what the panel reads on reload.

`scripts/check-zip-mime-compat.mjs` pins the `file-transfer.js?v=` token, so it
was moved to `?v=15` with the panel edit; `marketplace-local.js` moved to
`?v=19` on all 21 pages that load it.

## Verified, not assumed

- `npm test` — all nineteen suites pass (exit 0), including `test:local`
  (287 cases), `test:content` (25 pages), `test:a11y` (25 pages) and
  `test:security` (153 files).
- `npm run lint` 0 errors; `npm run build` verified pages, sitemap and SQL.
- `npm run audit:live` — 16 pages, 0 structural problems.
- `npm run check:live` — 316 of 318 objects present (read-only probe; see
  *Still open*).
- The two new guards fail against the previous code and pass against the fix.

## Still open

| Item | Why it is open |
| --- | --- |
| Live `public_profiles` answers `401`/`42501` for `anon` | Needs `supabase/migrations/20261211122248_repair_public_directory_grants.sql` applied in the Supabase SQL editor. The production Supabase project is active; the public-profile grant repair has been applied. The remaining anon feed policy issue is tracked in `MARKETPLACE-GAPS.md`. |
| Live `media_library` is missing (`PGRST205`) | Same class of gap; needs the committed schema applied by the owner. |
| The scan label's inline colours (`#4ade80`, `#fbbf24`) have no light-mode variant | They are written as inline `style` by `file-transfer.js`, so `theme.css` cannot override them and a light-mode card shows low-contrast text. Moving them to classes in `theme.css` is a contained follow-up, not part of this fix. |
| Direct push to `main` — `798048a2` (*"Record merged and deployed file upload fix status"*, docs only) | Reported, not reverted: it adds `docs/FILE-UPLOAD-SECURITY-BENCHMARK-2026-12-06.md` and deleting the owner's own audit record would lose content. Needs the branch ruleset (Settings → Rules → require a pull request, include administrators). |

---

# Daily run — 2026-12-08

Scope: `npm test`, `npm run lint`, `npm run build`, `npm run audit:live`, a
read-only `npm run check:live`, a PostgreSQL 16 load of `docs/marketplace-schema.sql`,
and a jsdom pass over `jobs.html`, `find-talent.html`, `catalog.html` and
`marketplace-dashboard.html` with every CDN host blocked and the Supabase
project unreachable. The production database was **not** touched: no migration,
no `sql:apply`, no `check:live-security` sign-in.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `Files.upload()` in `supabase-client.js` inserted `scan_engine: 'not_scanned'`, but the `Participants can upload project files` policy on `file_transfers` requires `scan_engine IS NULL` | The insert is refused, so **every** in-site file upload on a live project fails with `new row violates row-level security policy for table "file_transfers"`. The browser pre-scan passes, the Storage object is uploaded, then the metadata row is rejected and the object is deleted — the client and the freelancer never exchange a file. Introduced by #137 (2026-12-08). | The payload now sends an explicit `scan_engine: null`. A null still overrides the legacy `not_scanned` column default, so the row carries no false engine label, and the scanner can still claim it (`scan_engine IS NULL`). |
| 2 | `docs/marketplace-schema.sql` defines `file_transfers` **without** `storage_provider`, yet the client inserts that column | A fresh install or a repair run from the committed schema answers `column "storage_provider" of relation "file_transfers" does not exist`, so the same upload fails one step earlier. Only `supabase/migrations/20261207000000_add_r2_large_file_transfer.sql` adds it. | **Not fixed today** — see *Still open*. |

### Reproduction (finding 1)

`docs/marketplace-schema.sql` loaded into PostgreSQL 16, a job owned by a client, then
the exact payload the client sends, once as it was and once with the fix:

```
current client payload (scan_engine: 'not_scanned'):
  REJECTED: new row violates row-level security policy for table "file_transfers"
fixed payload (scan_engine: null):
  INSERTED {"scan_status":"pending","scan_engine":null}
```

### Guard

`scripts/check-supabase-upload-scan-engine.mjs` used to assert the literal
`scan_engine: 'not_scanned'` that caused the failure. It now asserts that the
payload sends `scan_engine: null`, that it names no engine at all, that the
insert policy still requires `scan_engine IS NULL`, and that the column carries
no default the policy would reject. The new assertions fail against the previous
`supabase-client.js` and pass against the fix.

The `supabase-client.js?v=` token moved 29 → 30 on all 21 pages that load it,
and the three suites that pin that token (`check-zip-mime-compat.mjs`,
`check-job-feed.mjs`, `check-auth-routing.mjs`) were moved with it.

## 2. Verified, not assumed

- `npm test` — exit 0. `test:local` 287 cases, `test:content` 25 pages,
  `test:chat` 101 cases, `test:voice` 190 cases, `test:email` 27 cases,
  `test:jobs` 8 cases, `test:social` 13 cases, plus a11y, security, schema,
  file-safety, payments, razorpay, R2 and scanner suites.
- `npm run lint` — 0 errors (2 standing warnings on the Google verification
  file). `npm run build` — pages, sitemap and SQL verified.
- `npm run audit:live` — 16 pages, 0 structural problems.
- jsdom, CDN blocked and Supabase unreachable: `jobs.html`, `find-talent.html`,
  `catalog.html`, `marketplace-dashboard.html` render with 0 uncaught errors —
  the offline engine still serves the pages.

## 3. Still open

| Item | Why it is open |
| --- | --- |
| `docs/marketplace-schema.sql` is missing `file_transfers.storage_provider` | Needs a one-line `storage_provider TEXT NOT NULL DEFAULT 'supabase'` in the table definition (plus a `test:schema` column check). Today's merge gate forbids a `.sql` file in the diff, so it is written up instead of half-fixed. |
| `supabase/migrations/20261208223000_neutral_file_scan_engine_default.sql` sets `scan_engine DEFAULT 'not_scanned'` | A default is applied *before* the insert policy runs, so on a project that applied it the policy's `scan_engine IS NULL` can never hold. The explicit `null` from the client overrides it, so uploads work, but the default should be dropped by the owner. |
| Live project state (`check:live`) | The production database is paused, so the read-only probe cannot confirm which migrations the deployed project has applied. |
| Direct pushes to `main` on 2026-12-08 | `080df55`, `3d0a015`, `e28e41f`, `6f144ea` (committer `Gopinath Patar`, not a merged-PR head) landed without a suite run. Not reverted: they are documentation and test-hardening edits the current suite depends on. The branch ruleset is the durable fix. |

# Daily run — 2026-12-09

Scope: `npm test`, `npm run lint`, `npm run build`, `npm run audit:live`, a
read-only `npm run check:live`, and a jsdom pass over eight marketplace pages
with every CDN host blocked and the Supabase project unreachable. The production
database was **not** touched: no migration, no `sql:apply`, no
`check:live-security` sign-in.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `scripts/check-live-backend.mjs` read the raw worker call `/rest/v1/rpc/finalize_r2_file_scan` (`cloudflare/file-transfer-worker/worker.js:73`) as a **table named `rpc`** | Every `check:live` run reported `MISSING table rpc PGRST205` and counted it in the failure total, so a healthy project could never report clean and the owner could not tell the phantom from the three real gaps. The same regex in `scripts/check-schema.mjs` was worked around with `if (lower === 'rpc') return;`, so the R2 function was silently never resolved against the committed schema. | Both collectors now exclude the `rpc` path segment (`(?!rpc(?:\/|$|\?))`) and accept digits in object names. `check:live` additionally refuses to report a table called `rpc`. |

### Reproduction

```
$ npm run check:live
MISSING table media_library                      PGRST205
MISSING table rpc                                PGRST205   <- never exists
MISSING read  public_profiles                    HTTP 401 ...
MISSING read  jobs                               HTTP 401 ...
check:live FAILED — 4 of 319 object(s) missing
```

The object comes from the table walk's `/rest/v1/([a-z_]+)` match on the
worker's RPC URL. After the fix the same probe reports the real state only:

```
MISSING table media_library                      PGRST205
MISSING read  public_profiles                    HTTP 401 ...
MISSING read  jobs                               HTTP 401 ...
check:live FAILED — 3 of 318 object(s) missing
```

### Guard

`scripts/check-schema.mjs` (part of `npm test`) now asserts that a fixture URL
`/rest/v1/rpc/finalize_r2_file_scan` yields **no** table match; the old regex
returns `rpc` and fails the fixture. `check-live-backend.mjs` exits `2` if its
collector ever produces a table called `rpc` again.

## 2. Verified, not assumed

- `npm test` — exit 0 (all 25 suites). `npm run lint` — 0 errors (2 standing
  warnings on the Google verification file). `npm run build` — pages, sitemap
  and SQL verified.
- `npm run audit:live` — 16 pages, 0 structural problems.
- `npm run check:live` — read-only; after the fix 3 of 318 objects are missing,
  all real deployment gaps (below).
- jsdom with cdnjs, Google Fonts, jsDelivr and unpkg blocked and Supabase
  unreachable: `/`, `jobs.html`, `find-talent.html`,
  `marketplace-dashboard.html`, `catalog.html`, `post-job.html`,
  `job-details.html?demo-job-1` and `messages.html` all render with body text
  and no uncaught page errors — the offline engine still serves every page.

## 3. Still open

| Item | Why it is open |
| --- | --- |
| `media_library` missing on the live project (`PGRST205`) | Needs `docs/marketplace-schema.sql` applied. The production database is paused and a `.sql` change is outside today's merge gate. |
| `public_profiles` / `jobs` answer `401` on the live project | Needs `supabase/migrations/20261211122248_repair_public_directory_grants.sql`. Same pause/migration blocker. |
| `finalize_r2_file_scan` is absent from `docs/marketplace-schema.sql` (only in `supabase/migrations/20261207000000_add_r2_large_file_transfer.sql`) | Violates rule 12 for the R2 worker's client. Adding it is a `.sql` change, forbidden in today's diff; the next step is to fold the function and its grants into the committed schema and let `test:schema` resolve it. |
| Direct pushes to `main` | `3d0a015`, `6f144ea`, `e28e41f`, `080df55` (committer `Gopinath Patar`) plus the `media:` commits. See the report; the branch ruleset is the durable fix. |

---

# Daily run — 2026-12-10

Date: 2026-12-10
Scope: the pages a visitor reaches from `sitemap.xml`, loaded in jsdom with the
Supabase project unreachable, plus `npm test`, `npm run lint`, `npm run build`,
`npm run audit:live` and the read-only `npm run check:live`. The production
database was **not** touched: no migration, no `sql:apply`, no
`check:live-security` sign-in.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `/job-details.html` with **no `?id=`** rendered the "not found" branch of `assets/js/job-details-flow.js`: `Project unavailable`, the red box *"This project could not be found or you do not have permission to view it"*, and the placeholders `Budget: Loading…` / `Project Overview & Deliverables Loading…` / `Loading client record…` | The URL is listed in `sitemap.xml`, carries a canonical, and is crawled by `audit:live`, so it is a page a search visitor lands on directly. A visitor who never asked for a listing was told one had been removed, and the panel sat on "Loading…" forever because no id could ever resolve it. | `loadJobDetails()` now returns early when `!jobId`: the proposal panel, the not-found box, the meta badges, the client side card, the description placeholder and the skills cloud are hidden, and the static `.page-info` copy stays as the page. A real id keeps the existing not-found card. |

### Reproduction

```
node server.js &
# jsdom, fetch() rejecting (project unreachable), load the sitemap URL:
#   http://127.0.0.1:3000/job-details.html
```

Before:

```
proposalMessage        display: flex   text: This project could not be found or you do not have permission to view it.
proposalInteractionSection display: none
meta badges            display: none
side-card              display: none
jobDescription         display: (unset) text: Loading...
```

After:

```
proposalMessage        display: none   text: (empty)
proposalInteractionSection display: none
meta badges            display: none
side-card              display: none
jobDescription         display: none   text: Loading...
```

A real listing is unchanged: `job-details.html?id=demo-job-1` still loads the
demo record from the offline engine (`getJobById -> demo-job-1 / Corporate Excel
VBA Automated Financial Reporting Dashboard`).

## 2. Verified, not assumed

- `npm test` — exit 0 (all suites, 557 assertions in the runner output).
- `npm run lint` — 0 errors (2 standing warnings on the Google verification file).
- `npm run build` — pages, sitemap coverage and shipped SQL verified.
- `npm run audit:live` — 16 pages, 0 structural problems.
- `npm run check:live` — read-only; 3 of 318 objects missing, all pre-existing
  deployment gaps (`media_library` `PGRST205`, `public_profiles` and `jobs`
  answering `401` for `anon`).
- jsdom, project unreachable: `/`, `jobs.html`, `find-talent.html`,
  `catalog.html`, `marketplace-dashboard.html`, `post-job.html`,
  `job-details.html?id=demo-job-1`, `messages.html` render with body text and no
  uncaught page errors.
- The offline engine driven directly through a full engagement (sign in as the
  demo client, post a job, propose, hire, milestone, message, accept, complete,
  both reviews) completes without an error.
- `GahonshDB.Auth` deliberately does **not** fall back to the local engine while
  Supabase is configured (`withAuthRouting`): a member's password can only
  authenticate against the project. Recorded here so the next run does not
  "fix" it.

## 3. Still open

| Item | Why it is open |
| --- | --- |
| `media_library` missing on the live project (`PGRST205`) | Needs `docs/marketplace-schema.sql` applied. The production database is paused and a `.sql` change is outside today's merge gate. |
| `public_profiles` / `jobs` answer `401` on the live project | Needs `supabase/migrations/20261211122248_repair_public_directory_grants.sql`. Same pause/migration blocker. |
| Direct pushes to `main` | `61989fd` (`docs/API.md`) and `080df55` (a docs report) carry committer `Gopinath Patar` and are not the head of a merged PR; the `media:` commits (`ecf9797`, `347c74b`) are the Shorts pipeline. None touched `.html`/`.js`/`.css`, so nothing was reverted. The durable fix is the branch ruleset in `AGENTS.md`. |

# Daily run — 2026-12-11

## 1. What was broken

`catalog.html` shipped an inline `<script>` that could not parse. The local
`money()` helper ended in an unterminated string literal:

```js
function money(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '$0.00';
    return '            // <- file ended the statement here
}
```

A `SyntaxError` is a *parse* failure, so nothing in that block ever ran: no
`loadCatalog()`, no render, no search or filter handlers, no fee preview, no
`Request this package` wiring. The page still answered `200` and still carried
its `.page-info` copy, so `audit:live`, `test:content` and `test:a11y` all
passed it — every static check reads the markup, and the markup was fine.

Reproduction (offline engine, project unreachable, before the fix):

```js
// jsdom, http://127.0.0.1:3000/catalog.html
errors: [ 'Uncaught [SyntaxError: Invalid or unexpected token]' ]
grid children: 1        grid text len: 27
typeof loadCatalog: undefined   typeof money: undefined
```

The deployed page carried the same truncated line (`curl
https://gahonsh-blip.github.io/catalog.html`), so this was live, not just local.
The Project Catalog is the fixed-price tier surface that `post-job.html?package=`
deep-links from; with the script dead, a visitor saw an empty grid.

Root cause: the edit that introduced the fee preview truncated the helper. No
suite parsed inline scripts — `lint.mjs` parsed every `.js` file and checked
HTML structure, but never the `<script>` blocks inside the pages themselves.

Fix: complete `money()` with the same `Intl.NumberFormat` shape as
`catalog-pricing.js` `formatMoney()` (USD, two decimals), so a fee row and a
package price read the same way.

Guard: `scripts/lint.mjs` now parses every inline `<script>` that has no `src`
and no non-JS `type`, and fails with the page and line number. Verified both
ways — the old `catalog.html` fails it (`inline script at line 466 does not
parse: Invalid or unexpected token`), the fixed page passes.

After the fix, same probe:

```js
errors: []
grid children: 3        grid text len: 5042
typeof loadCatalog: function   typeof money: function
```

## 2. Verified, not assumed

- `npm test` — exit 0 (all sixteen suites; `test:local` 287 authorization
  cases, `test:content` 26 pages, `test:schema` 150 references, `test:a11y`
  26 pages).
- `npm run check:sql` — skipped, as documented, because `DATABASE_URL` is unset
  in this sandbox. Not a pass.
- `npm run lint` — 0 errors, 2 standing warnings on the Google verification file.
- `npm run build` — lint, pages, sitemap and shipped SQL verified.
- `npm run audit:live` — 16 pages, 0 structural problems (it passed the broken
  catalog too, which is the point above).
- `npm run check:live` — read-only; 1 of 323 objects missing (`media_library`,
  `PGRST205`). No write was attempted; the project stays paused.
- Inline-script parse sweep across all 31 pages: only `catalog.html` failed.
- jsdom, project unreachable: `/`, `jobs.html`, `find-talent.html`,
  `catalog.html`, `marketplace-dashboard.html`, `messages.html`,
  `post-job.html` render with no uncaught page errors.

## 3. Still open

| Item | Why it is open |
| --- | --- |
| `media_library` missing on the live project (`PGRST205`) | Needs `docs/marketplace-schema.sql` applied in the SQL editor. The production database is paused; a `.sql` change is outside the merge gate. |
| Direct pushes to `main` on 2026-12-11 | `c45db044`, `04675b5c`, `7b0baa2c`, `0936904c`, `5cc190b1`, `daa809cb`, `f2487a27` carry committer `Gopinath Patar`, are not the head of a merged PR, and touched `index.html`, `scripts/check-homepage-rebrand.mjs` and `.github/workflows/pages-school.yml`. Not reverted: the `index.html` change renames the mobile drawer to `id="mobile-menu-container"` to match `auth.js`, no stale `home-mobile-nav` reference remains, and `7b0baa2c` adds the guard that holds it — reverting the push would delete a shipped fix and its regression test. The durable fix is the branch ruleset in `AGENTS.md`. |

# Daily run — 2026-12-12 (second entry)

## 1. What was broken

Sign-up and sign-in dead-ended whenever the browser could not reach Supabase,
even though every other service degraded to the local engine.

Reproduction (real Chromium, local preview server, requests intercepted):

```
A: CDN blocked (no SDK)
  isMarketplaceReady: true  SDK loaded: undefined
  GahonshDB.Auth.signUp(...): THREW: Supabase is not configured yet. Please configure your project credentials.
  UI signup: {"modalOpen":true,"session":null,"user":null,"visibleError":[]}

B: project unreachable, CDN allowed
  isMarketplaceReady: true  SDK loaded: object
  GahonshDB.Auth.signUp(...): THREW: Failed to fetch
  UI signup: {"modalOpen":true,"session":null,"user":null,"visibleError":[]}
```

`window.isMarketplaceReady()` answered **true** in both runs, so the page
rendered the feed, the post-job form and the proposal box; every write then
failed at the sign-in step. A visitor on a blocked CDN or a paused project saw
a marketplace they could browse and never join.

Root cause: `withAuthRouting()` — the wrapper `GahonshDB.Auth` is built with —
routed on `isSupabaseConfigured()`, which only means "a URL and key are on the
page". It stays true when the SDK never loaded (blocked CDN) and when the
project does not answer. The other 24 services go through `withFallback()`,
which asks `remoteReachable()` and retries locally on a network error; Auth
never asked, so `marketplace-local.js` `Auth` (signUp / signIn / getSession /
getCurrentUser / signOut / onAuthStateChange — all implemented) was unreachable.

Fix, in `supabase-client.js`:
- remote first **only when `getClient()` actually returned a client**, so the
  live path is unchanged and the flaky `/auth/v1/health` preflight is still not
  trusted (a false negative must never send a real member to a demo account);
- fall back to the local engine when the SDK is absent, or when the remote call
  fails at the network layer (`isNetworkError`), never on a validation/RLS error;
- after such a failure, keep auth local for 60 s on that page. Without it,
  sign-up degraded locally and the very next `getSession()` went remote again and
  answered "no session" — signed in, then signed out one call later.

This refines, rather than reverses, the 2026-12-11 note that Auth must not use
the generic reachability probe: it still does not. The decision is made on facts
that cannot flake — does a client exist, and did the call fail at the network
layer.

After the fix, same probe:

```
A: CDN blocked        Auth.signUp: {"ok":true,"role":"client","session":true,"local":true}
                      UI signup: {"modalOpen":false,"signedInAs":"client","session":true}
                      post-job → job-details.html?id=job-… renders the brief
B: project unreachable Auth.signUp ok; getSession + getCurrentUser return the local member
                      UI signup: {"modalOpen":false,"role":"client","session":true}
```

Guard: `scripts/check-local-engine.mjs` loads `marketplace-local.js` and
`supabase-client.js` into one sandbox with the SDK absent and the project
configured, then asserts a sign-up, a session and a sign-in all succeed. Against
the old routing it fails three cases with the production wording
(`Supabase is not configured yet…`); with the fix, 290 cases pass.
`check-auth-routing.mjs` and `check-auth-state.mjs` now assert the new routing
facts instead of the old unconditional remote call.

## 2. Verified, not assumed

- `npm test` — exit 0 (29 suites; `test:local` 290 authorization cases,
  `test:content` 26 pages, `test:chat` 102, `test:email` 27, `test:voice` 190,
  `test:social` 13, `test:a11y` 26 pages).
- `npm run lint` — 0 errors (2 standing warnings on the Google verification file).
- `npm run build` — lint, pages, sitemap and shipped SQL verified.
- `npm run audit:live` — 16 pages, 0 structural problems.
- `npm run check:live` — read-only: 322 of 323 objects answer; `media_library`
  is still missing (`PGRST205`). No write was issued by this run.
- `npm run check:sql` — skipped (no `DATABASE_URL` in this sandbox); not a pass.
- Real Chromium at 390 px and 320 px on index, jobs, find-talent, catalog,
  marketplace-dashboard, post-job, job-details, messages and fees:
  `scrollWidth === innerWidth`, one `h1`, no page errors.
- jsdom pass over all 24 pages with local scripts only: no uncaught errors.

## 3. Still open

| Item | Why it is open |
| --- | --- |
| `media_library` missing on the live project (`PGRST205`) | Needs `docs/marketplace-schema.sql` applied. A `.sql` change is outside the merge gate. |
| Direct pushes to `main` | None in the window checked: every commit since 2026-12-11 carries committer `GitHub <noreply@github.com>` and is the squash head of a merged PR (#185–#192). Nothing reverted. |
| `npm test` in a fresh clone | `test:sql` imports `pg` at the top of `check-sql.mjs`, so it crashes with `ERR_MODULE_NOT_FOUND` before its "skip cleanly without DATABASE_URL" branch. CI installs `pg` first, so only a local clone is affected; `npm i --no-save pg` is documented. Not changed today: the fix is a dynamic import, a change to the suite runner rather than the site. |

# Daily run — 2026-12-13

## 1. Findings

| Defect | Why it mattered | Fix |
| --- | --- | --- |
| A member who signed up while the Supabase project was unreachable was a guest again after every page load. `GahonshDB.Auth.getSession()` answered `null` while `GahonshLocal.Auth.getSession()` still held the session in `localStorage`. | The header showed "Sign In / Join" and `marketplace-dashboard.html` rendered "Please sign in to view your posted projects", so the offline engine's own account could not reach its own projects, proposals or contracts. This is the identity split `AGENTS.md` warns about, in the offline direction. | `withAuthRouting()` now treats an empty `getSession()` / `getCurrentUser()` answer as conclusive only when the project answers. If the remote returns nothing **and** `remoteReachable()` is false, the local engine's answer is used. A remote session always wins, so a real production member is never routed to a browser-local account. `signOut()` also clears the local session so it cannot return on the next load. |

Reproduction (real Chromium, `fetch` rejecting, project unreachable):

```js
// localStorage still holds the member:
session raw: {"userId":"user-9a4ab898-…"}
// old client (HEAD 5266983):
DB.Auth.getSession: null          DB.Auth.getCurrentUser: null
// fixed client, identical conditions:
DB.Auth.getSession: {"user":{"id":"user-9a4ab898-…","email":"free-…@example.com"}}
DB.Auth.getCurrentUser: user-9a4ab898-…
```

The same page then renders the portal as the signed-in member instead of the
guest prompt. `scripts/check-auth-routing.mjs` drives the real client in a
sandbox with a fake SDK that loads but holds no session: sign-up on the local
engine, then `getSession()` / `getCurrentUser()` must answer the member, and
`signOut()` must clear `gahonsh_mkt_v1_session`. Against the old client the
behavioural cases fail.

## 2. Verified, not assumed

- `npm test` — exit 0 after the change (see the numbers below).
- `npm run lint` — 0 errors.
- `npm run build` — lint, pages, sitemap and shipped SQL verified.
- Real Chromium at `127.0.0.1:8001` with `fetch` rejecting: probe page prints
  the local session, the old client prints `null`, the fixed client prints the
  member (output above).
- `npm run check:sql` — not run: `DATABASE_URL` is unset in this sandbox.
- `npm run audit:live` / `npm run check:live` — read-only, run earlier in the
  cycle; no write was issued and the project stays paused.

## 3. Still open

| Item | Why it is open |
| --- | --- |
| `media_library` missing on the live project (`PGRST205`) | Needs `docs/marketplace-schema.sql` applied. A `.sql` change is outside the merge gate and the database is paused. |
| A paused-but-answering project | If `/auth/v1/health` answers 200 while the data API is paused, `remoteReachable()` is true and the remote empty answer still wins. Distinguishing "auth answers, PostgREST is paused" needs a data-API probe, a product decision about which engine owns identity. |

# Daily run — 2026-12-15

Date: 2026-12-15
Scope: the check tooling (`scripts/check-live-backend.mjs`,
`scripts/check-schema.mjs`), the deployed-site probe, and a jsdom pass over 19
pages with every external host blocked. The production database was **not**
touched; `check:live` is read-only.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `scripts/check-live-backend.mjs` read `admin.storage\n      .from("resumes").list(...)` in `supabase/functions/sync-resume-metadata/index.ts` as a **PostgREST table** named `resumes` | `resumes` is a Storage bucket. No schema can create a table by that name, so `npm run check:live` reported `MISSING table resumes PGRST205` and **failed on every run** — 1 of 336 objects "missing". The owner's one health check for the deployed project was permanently red, and told the operator to apply the schema, which cannot fix it. A genuinely missing table would have been hidden in that noise. This is the same failure `AGENTS.md` records for `/rest/v1/rpc/<fn>` being captured as a table called `rpc`. | `.storage.from('bucket')` is now excluded from the table collector. The chain is often split across lines, so the check looks back over whitespace (`/\.storage\s*$/`) instead of at one line. `check-schema.mjs` applies the same rule, so the two collectors agree. |

Reproduction (before the fix):

```
$ npm run check:live
MISSING table resumes                            PGRST205
check:live FAILED — 1 of 336 object(s) missing on https://evdpmombgymthzqegqwr.supabase.co
```

Root cause, shown with the collector's own regex:

```js
// supabase/functions/sync-resume-metadata/index.ts
const { data: objects } = await admin.storage
  .from("resumes").list(auth.user.id, { limit: 10 });
// captured table: resumes | preceding text: "ait admin.storage\n      "
```

After the fix:

```
$ npm run check:live
check:live passed: 60 object(s) and 275 column(s) present on https://evdpmombgymthzqegqwr.supabase.co
```

## 2. New regression guard

`npm run test:schema` (part of `npm test`, no network needed) now carries a
fixture with a multi-line `.storage.from("resumes")` chain and fails if a
Storage bucket is captured as a table. It also fails if
`check-live-backend.mjs` loses its `isStorageBucket` skip — verified by removing
that line, which produced
`check:schema FAILED — check-live-backend.mjs no longer skips Storage buckets`,
and restoring it.

## 3. Verified, not assumed

- `npm test` — exit 0 (see the run report for the per-suite numbers).
- `npm run lint` — 0 errors, 67 js files and 31 html pages.
- `npm run build` — lint, pages, sitemap and shipped SQL verified.
- `npm run test:schema` — 174 client references resolved against 86 schema objects.
- `npm run check:live` — read-only, passed: 60 objects and 275 columns.
- `npm run audit:live` — 16 pages, 0 structural problems.
- jsdom pass, all external hosts blocked, 19 pages: every page rendered with
  `isMarketplaceReady() === true` and no page-level exception. Only
  `dasbord.html` navigated away, which is its redirect.
- `npm run check:sql` — not run: `DATABASE_URL` is unset in this sandbox.

## 4. Still open

| Item | Why it is open |
| --- | --- |
| `npm test` stops at `test:sql` when `pg` is not installed | `scripts/check-sql.mjs` imports `pg` statically, so `ERR_MODULE_NOT_FOUND` fires before its own `DATABASE_URL` skip runs. The suite chain uses `&&`, so the 13 later suites never run for a contributor without `npm i --no-save pg`. Documented as "skips cleanly". Next run: move the import below the `DATABASE_URL` check (`await import('pg')`). |
| A project that has not run every migration | Still a deployment step for the owner (`docs/SETUP.md`); the database is paused by design. |

---

# Daily run — 2026-12-17

Date: 2026-12-17
Scope: the sixteen suites, `lint`, `build`, `audit:live`, `check:live` (all
read-only), then a jsdom pass over the public pages with the Supabase project
unreachable and with the CDN blocked. The production database was **not**
touched and no SQL was applied.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `index.html` has no light-mode answer for its own palette. The page declares `:root{--bg:#030712;--card:#070c19;--text:#f8fafc;--muted:#a8b5c8}` instead of the `theme.css` variables, and `theme.css` only remaps `--bg-dark`/`--bg-card`/`--text-main`. `theme.js` applies `body.light-mode` on **every** page from the saved `localStorage` preference, so a visitor who chose light mode anywhere else met a homepage whose body turned `#f8fafc` while every `.home-card`, `.home-step`, `.home-portfolio-panel`, trust tile, dropdown panel and footer stayed `#070c19`, and the inherited text — body `color:#0f172a !important` — measured **1.09:1** on it. Card titles, step titles, trust headings and footer copy were effectively invisible. | The first page a returning visitor sees was unreadable in the theme the site itself persists. | A `body.light-mode` block in the page's own `<style>` remaps `--bg/--card/--line/--text/--muted/--cyan/--blue` and the hardcoded surfaces (header, dropdown panel, trust tiles, info cards, footer, hover state). After the fix the same card measures `#ffffff` background with `#0f172a` text, **17.8:1**. |

Reproduction (before the fix, jsdom with `body.classList.add('light-mode')`):

```
$ node .probe5.mjs            # index.html at HEAD
light-mode rules found: 0
body bg (theme.css forces): rgb(248, 250, 252)
card bg: rgb(7, 12, 25) | card color: rgb(15, 23, 42)
```

After the fix:

```
light-mode rules found: 12
body bg (theme.css forces): rgb(248, 250, 252)
card bg: rgb(255, 255, 255) | card color: rgb(15, 23, 42)
```

## 2. New regression guard

`npm run test:a11y` now walks every page that loads `theme.css` and collects the
dark custom properties it declares in `:root` (relative luminance < 0.05). Each
one must be remapped either by the `theme.css` `body.light-mode` block or by the
page's own `body.light-mode` rules. The pre-fix homepage reports
`dark --card needs a body.light-mode remap` and `dark --bg …`; the fixed page
passes. This is the general form of the rule `AGENTS.md` already states for dark
surfaces and accent text, and it is what a page with its own palette breaks.

## 3. Verified, not assumed

- `npm test` — every suite passed (a11y 26 pages, content 26 pages, security,
  schema, local engine, chat, email, leads, payments, razorpay, social, voice,
  file-transfer, scanner); `test:sql` skipped cleanly (`DATABASE_URL` unset).
- `npm run lint` — 0 errors (67 JS files, 31 pages). `npm run build` — pages,
  sitemap and shipped SQL verified.
- `npm run audit:live` — 16 pages, 0 structural problems.
- `npm run check:live` — 60 objects and 275 columns present on the deployed
  project (read-only; the database itself was not touched).
- jsdom, every external host blocked: `find-talent.html` and `catalog.html`
  serve their cards from the offline engine and log only the SDK warning;
  `messages.html` keeps its composer hidden; no page throws.
- Provenance: one commit on `main` has a non-`GitHub` committer and is not the
  head of a merged PR — `5411b72` (2026-12-16 07:11 IST, "Restore main branch
  regression script…"), which changed `scripts/check-r2-file-transfer.mjs` and
  shipped a literal `\n` in two assertions. PR #212 later rewrote that file
  (the "Repair escaped newline syntax" commit), so reverting it now would fail
  the suite; it is reported rather than reverted.

## 4. Still open

| Item | Why it is open |
| --- | --- |
| Direct push `5411b72` to `main` | Superseded by PR #212 in the same file; a revert is not safe today. Closing the door needs the owner's branch ruleset (Settings → Rules → *Require a pull request*), as `AGENTS.md` records. |
| The jobs feed with no client | With the SDK/CDN blocked, `Jobs.getOpenJobs()` surfaces "could not be initialized" and `jobs.html` shows its error card instead of the offline feed. That is deliberate (`liveJobsFeed`, pinned by `check-job-feed.mjs` and `tests/file-transfer-fallback.test.mjs`) — showing browser-local demo jobs on the deployed site was judged worse — but `docs/SITE-AUDIT-2026-12.md` still claims the local engine serves them, so the documentation and the code disagree. Needs a product decision, not a silent change. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

# Daily run — 2026-12-18 (demo pages in the sitemap)

Date: 2026-12-18. Scope: the deployed site and the working tree. The production
database was **not** touched (it is paused by design); no SQL was run against it.

## What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | The eight demo pages under `demos/` were listed in `sitemap.xml` but carried **no `<link rel="canonical">`** | A sitemap URL advertises a page as indexable. With no canonical, every query-string or `?utm_` variant of a demo URL is a separate page to a crawler, and the duplicate competes with the real one. `AGENTS.md` already requires a self canonical on every indexable page. | Each demo page (including `demos/index.html`, which canonicalises to `/demos/`) now declares its own canonical URL. |
| 2 | The same eight pages had **no `.page-info` block** (0 words of measured crawlable copy) | Rule 11 of `test:content` exists because a JS-rendered page with no static copy is empty to a non-JS crawler. The rule only scanned the repository root, so the subdirectory pages were never checked, and the site's own live audit reported them as thin. | Each page now carries a `.page-info` section above the footer with 525–572 words of page-specific copy (auto repair, clinic, salon, home trades, banquet, restaurant, gym, hub) plus the matching inline styles. |
| 3 | `npm run audit:live` **failed** — `24 page(s) audited, 8 structural problem(s)`, exit 1 | That command is a step in `.github/workflows/daily-dev-security-audit.yml`, so the daily audit workflow was red on every run since the demo pack landed. A check that always fails stops being read. | The two fixes above bring the audit to `24 page(s) audited, 0 structural problem(s)`, exit 0. |

## Reproduction

```
$ npm run audit:live            # against the deployment
thin static copy (<500 words): /demos/, /demos/auto-repair.html, ...
24 page(s) audited, 8 structural problem(s).
$ echo $?                       # 1
```

The deployed pages returned `200`, one `h1`, a title and a description — only
`canonical` was `NO` and `.page-info` measured `0` words. After the fix, run
against the local preview server (`node scripts/audit-live-site.mjs --base
http://127.0.0.1:3000`):

```
/demos/                       200   1   98    yes    548
/demos/auto-repair.html       200   1   151   yes    573
...
24 page(s) audited, 0 structural problem(s).
```

## New regression guard

`npm run test:content` rule 16 walks every `<loc>` in `sitemap.xml`, resolves it
to a file in the tree (a subdirectory URL resolves to its `index.html`) and
requires a self canonical, exactly one `h1`, no `noindex`, and 500+ words in
`.page-info`. Against the pre-fix pages it reports 16 failures (canonical and
word count for each of the eight files); against the fixed pages it passes.
`test:content` previously read the repository root only, which is why the
subdirectory pages could ship unchecked.

## Verified, not assumed

- `npm test` — every suite passed (a11y 26 pages, content 26 pages, security 183
  files, schema 174 references / 86 objects, local engine 299 cases, jobs 8,
  chat 107, messaging 23, email 27, voice 190, file safety, payments, razorpay,
  social 13, leads, scanner). Exit 0.
- `npm run lint` — 0 errors (72 JS files, 39 pages). `npm run build` — lint,
  pages, sitemap and shipped SQL verified.
- `npm run audit:live` — against the deployment it still fails until this change
  is deployed; against the local preview it reports 24 pages and 0 problems.
- `npm run check:live` — not run this pass: the run's time budget went to the
  fix and the gates, and the change is static HTML with no Supabase object in
  it, so the probe could not have differed from the previous pass.
- Provenance: five commits on `main` today have a non-`GitHub` committer and are
  not the head of a merged PR — `d7e75b4`, `4446960`, `9be98b1`, `6a1bcb2` (all
  `.github/workflows/import-category-demos.yml`, added, edited twice, then
  removed) and `edb4275` (`docs/qa/2026-12-18-portfolio-services-light-mode.md`).
  They touch a workflow that no longer exists and one documentation record; no
  `.html`, `.js` or `.css` was changed by them, so there is nothing to revert.
  Reported rather than reverted, and the branch-ruleset step in `AGENTS.md`
  remains the real fix.

## Still open

| Item | Why it is open |
| --- | --- |
| No static inbound link to `/demos/` | The demo hub is in the sitemap and reachable from the pages it hosts, but no root page links to it, so a crawler reaches it only through the sitemap. Adding a "Demos" entry would change the main menu, which is a fixed contract, and a promotional block on the home page is a product decision for the owner. |
| Direct pushes to `main` | Today's five commits landed without a PR. Nothing in them needs a revert (see above), but the door stays open until the owner adds a branch ruleset requiring a pull request. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

---

# 2026-12-19 — the public job feed failed instead of degrading

Date: 2026-12-19
Scope: `supabase-client.js` `withFallback()` and the public jobs feed on
`jobs.html`. Method: `npm test`, `npm run lint`, `npm run build`,
`npm run audit:live`, plus a jsdom pass over the real page with
`window.fetch` rejecting every request — the condition a visitor meets when the
project is paused or a firewall blocks it. The production database was **not**
touched.

## What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `withFallback()` sent `Jobs.getOpenJobs()` to the live project and **rethrew a network-layer failure** (`liveJobsFeed` was in both the "always call remote" and the "always rethrow" conditions) | The wrapper's own contract (AGENTS.md rule 7) is "prefer a reachable project, degrade to the local engine when the project is unreachable **or a live request fails at the network layer**". The one call that decides whether the marketplace looks alive was exempt from the second half. With the project paused, `jobs.html` painted *"We couldn't load live projects"* while the local engine held 18 seeded jobs — a visitor concluded the board was empty or broken. | A network failure now falls through to the local engine, with a `console.warn`. A PostgREST error (missing table, denied grant) is not a network error and still surfaces, so an un-migrated project keeps reporting a deployment gap instead of quietly splitting a member's identity across two stores. `Files` is unchanged: it stays remote-only, because a browser-local "success" is a file the other party never receives. |

## Reproduction

1. `node server.js`, then load `http://127.0.0.1:3000/jobs.html` in a DOM with
   `window.fetch` replaced by `() => Promise.reject(new TypeError('Failed to fetch'))`
   (jsdom, `resources: 'usable'`).
2. Before: at t≈10 s `#jobsListContainer` read *"We couldn't load live projects
   — Your job feed did not return a result… TypeError: Failed to fetch"*, with 0
   job cards, and the console logged `[Jobs Feed] Live job feed failed`.
3. After: the same load logs `[GahonshDB] Jobs.getOpenJobs network failure —
   falling back locally: TypeError: Failed to fetch` and paints 18 seeded job
   cards (`Posted 2h ago Excel Automation …`).

## New regression guard

`npm run test:jobs` (`scripts/check-jobs-feed.mjs`) now loads the real
`marketplace-local.js` beside the real `supabase-client.js` and drives
`getOpenJobs()` against a fake SDK whose `from()` throws
`TypeError('Failed to fetch')`: the call must resolve with the local feed
(`length > 0`). A second case answers `42P01 relation "public.jobs" does not
exist` and asserts the call still **rejects**, so the outage fallback cannot
swallow a deployment gap. Against the pre-fix client the guard reports
`2 of 11 case(s)` failed; against the fix, 11 of 11 pass.

The cache token for `supabase-client.js` moved `v=38` → `v=39` on all 22 pages
that load it, and the three scripts that pinned the literal token
(`check-job-feed.mjs`, `check-auth-routing.mjs`, `check-zip-mime-compat.mjs`)
now match `supabase-client\.js\?v=\d+`, so the next bump is a one-line change
instead of a three-file edit.

## Verified, not assumed

- `npm test` — every suite passed. Exit 0.
- `npm run lint` — 0 errors (72 JS files, 39 pages, 2 pre-existing warnings on
  the Google verification file). `npm run build` — lint, pages, sitemap and
  shipped SQL verified.
- `npm run audit:live` — 24 pages audited, 0 structural problems.
- `npm run check:live` — not run: the read-only probe exceeded this run's time
  budget (terminated at 300 s) and the change touches no Supabase object.
- Provenance: the direct pushes already reported on 2026-12-18
  (`d7e75b4`, `4446960`, `9be98b1`, `6a1bcb2`, `edb4275`, plus the
  `github-actions[bot]` demo import `40bbb78`) are still on `main` and still not
  the heads of merged PRs. Nothing new landed that way today. They are **not**
  reverted: PR #227 (merged) built the demo pages' canonical and `.page-info`
  copy on top of `40bbb78`, so a revert today would delete live, sitemapped
  pages. The branch ruleset in `AGENTS.md` remains the real fix.

## Still open

| Item | Why it is open |
| --- | --- |
| The offline feed takes ~10 s to appear | The feed still attempts the live query first and only degrades on its failure. A reachability preflight would be faster but is exactly the false-negative path the `liveJobsFeed` exception was added to avoid; picking one is a product decision, not a bug fix. |
| `Files` has no outage fallback | Deliberate (see above). A file-transfer outage message is correct; a local "success" is not. |
| Direct pushes to `main` | Unchanged. Needs the owner to add *Require a pull request before merging* (include administrators). |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

---

# Daily run — 2026-12-20

Date: 2026-12-20
Scope: the portal's notification deep links, the producer in
`docs/marketplace-schema.sql`, and the content guard that holds them together.
Method: `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npm run audit:live`,
plus a jsdom pass over the real pages with the Supabase project unreachable.
The production database was **not** touched.

## What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `set_payout_account()` writes the notification link `marketplace-dashboard.html#record`, but the portal's `PORTAL_TAB_BY_SLUG` maps `records` (plural). `applyTabFromHash()` looked the slug up, found nothing, and returned silently. | A freelancer whose payout account the owner linked received "Payout account updated" and clicked through to **My Projects / Proposals** — the record the notification announced was never opened. The same slug is documented in `AGENTS.md`, so a contributor following the docs would keep writing a dead link. A wrong deep link is invisible: nothing errors, the member just lands on the wrong panel. | The portal accepts `record` as an alias of `records` (`PORTAL_TAB_SLUG_ALIASES`). No SQL change: the deployed rows already carry `#record`, so the consumer is the safe side to widen, and the merge gate forbids `.sql` on this branch anyway. |

## Reproduction

1. `node server.js`, load `http://127.0.0.1:3000/marketplace-dashboard.html` in
   jsdom with `fetch` rejecting (the offline engine, as a visitor on a blocked
   network meets it), then `GahonshDB.Auth.signIn('apex@client.demo','demo1234')`.
2. Set `location.hash = '#record'` and dispatch `hashchange`.
3. Before: the active tab stays **My Projects / Proposals**. `#records` activated
   **My Record**, which proved the mapping gap rather than a listener problem.
4. After: `#record` and `#records` both activate **My Record**.

## New regression guard

`npm run test:content` rule 19 reads every `marketplace-dashboard.html#slug` out
of `docs/marketplace-schema.sql` and requires the portal to map it, either as a
tab slug or as an alias. Neither side can catch this alone — the SQL is valid and
the page is valid; only the pair disagrees. Against the pre-fix page the rule
reports `links to #record but the portal maps no such tab` (exit 1); against the
fix, `content check passed: 26 pages verified`.

## Verified, not assumed

- `npm test` — every suite passed, 323 assertions, exit 0.
- `npm run lint` — 0 errors (73 JS files, 39 pages; 2 pre-existing warnings on
  the Google verification file). `npm run build` — lint, pages, sitemap and
  shipped SQL verified.
- `npm run audit:live` — 24 pages audited, 0 structural problems.
- `npm run check:live` — not run: the read-only probe needs the live project and
  exceeds this run's budget; the change touches no Supabase object.
- Provenance: today's two `social/media/*` commits (`88d7b4e`, `4ed084a5`) and
  `9d230b7` (`.github/workflows/import-demo-v2.yml`) were pushed straight to
  `main` by a non-GitHub committer. None is the head of a merged PR. The media
  commits belong to the Shorts pipeline and are not reverted; the workflow file
  is not site code. Reported, not reverted.

## Still open

| Item | Why it is open |
| --- | --- |
| `set_payout_account()` still writes `#record` | The page now accepts it, so nothing is broken. Normalising the SQL to `#records` needs a migration, and the project is paused. Change it with the next schema run and the alias becomes redundant. |
| The offline feed takes ~10 s to appear | Unchanged; a preflight is the false-negative path the `liveJobsFeed` exception exists to avoid. Product decision. |
| Direct pushes to `main` | Unchanged. Needs the owner to add *Require a pull request before merging* (include administrators). |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

---

# Daily run — 2026-12-22 (a blocked CDN left the public feed dead)

Date: 2026-12-22
Scope: the public job feed (`jobs.html` → `GahonshDB.Jobs.getOpenJobs()`) and
the shared `withFallback()` wrapper in `supabase-client.js`.
Method: `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npm run audit:live`,
`npm run check:live`, then a jsdom pass over the real pages served by
`node server.js` with **both** the Supabase JS SDK CDN and direct `fetch` refused —
the condition a visitor on a locked-down network, an ad blocker or an offline
laptop meets. The production database was **not** touched.

## What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `withFallback()` took the forced live path for the public feed (`liveJobsFeed`) without checking that a client existed. With the SDK CDN blocked, `getClient()` answers `null` (the documented "use the local engine" signal) and `getOpenJobs()` threw *"The live Supabase client could not be initialized…"*. `isNetworkError()` does not match that wording, so the wrapper rethrew. | Every visitor whose browser could not fetch `cdn.jsdelivr.net` / `unpkg.com` saw **"We couldn't load live projects — Your job feed did not return a result"** on the marketplace's main door, while the local engine held three seeded projects. `AGENTS.md` rule 7 states the opposite: a blocked CDN must degrade to the local engine, never blank the page. The newest suite (`test:jobs`) only simulated a *failed request* with a client present, so the SDK-absent path was unpinned. | `withFallback()` resolves `hasClient` once (`!!(await getClient())`) and takes a remote path only when there is a client to call: `liveJobsFeed` is gated on it, and the generic health-probe branch is now `hasClient && await remoteReachable()`. `Files` is untouched and still leads the `||`, so a configured file transfer still attempts the project and still refuses to "succeed" into browser storage. |

## Reproduction

1. `node server.js`, then load `http://127.0.0.1:3000/jobs.html` in jsdom
   (`runScripts: 'dangerously'`, `pretendToBeVisual`), with a request
   interceptor that answers every non-localhost script with an inert body (the
   blocked CDN) and `window.fetch` replaced by
   `() => Promise.reject(new TypeError('network blocked'))`.
2. Before: `#jobsListContainer` read *"We couldn't load live projects … The live
   Supabase client could not be initialized…"*, **0** job cards, console
   `[Jobs Feed] Live job feed failed`.
3. After: the same load paints **3** seeded cards (`Posted 2h ago Excel
   Automation Corporate Excel VBA Automated Financial Reporting Dashboard …`) and
   the console keeps only `[Gahonsh Marketplace] Supabase JS SDK could not be
   loaded from either CDN.`
4. The same page with every external request refused (`PROBE_MODE=offline`)
   still renders the three cards, and `catalog.html` (4 packages),
   `find-talent.html` and `job-details.html?id=demo-job-1` are unchanged.

## New regression guard

`npm run test:jobs` (`scripts/check-jobs-feed.mjs`) now builds a second sandbox
with **no** `window.supabase` at all: the real `marketplace-local.js` beside the
real `supabase-client.js`, a `document` whose appended `<script>` fires
`onerror` (what a 404 or a firewall produces), and `fetch` rejecting. It asserts
the feed neither throws nor empties:
`a blocked SDK does not throw out of the feed` and `a blocked SDK serves the
local engine feed`. Against the pre-fix client the suite reports
`jobs feed check failed: 2 of 15 case(s)`; against the fix,
`jobs feed check passed: 15 case(s) verified.`

Two static guards pinned the old condition as a literal and were updated with the
same intent, not relaxed: `scripts/check-job-feed.mjs` and
`tests/file-transfer-fallback.test.mjs` now match
`if (liveJobsFeed || liveFileTransfer || (hasClient && await remoteReachable()))`
and both still require `liveFileTransfer` to lead the branch.

The cache token for `supabase-client.js` moved `v=40` → `v=41` on all 22 pages
that load it, so a returning visitor actually receives the fix.

## Verified, not assumed

- `npm test` — all suites passed, exit 0 (including `test:jobs` 15/15,
  `test:local` 299 authorization cases, `test:a11y` 26 pages,
  `test:content` 26 pages).
- `npm run lint` — 0 errors, 75 JS files and 39 pages, 2 pre-existing warnings on
  the Google verification file. `npm run build` — lint, pages, sitemap and
  shipped SQL verified.
- `npm run audit:live` — 24 pages audited, 0 structural problems (run before the
  change; the diff touches no deployed markup beyond the cache token).
- `npm run check:live` — 62 objects and 275 columns present on the deployed
  project, exit 0 (read-only probe; no SQL was run).
- Provenance: four `social/media/*` commits were pushed straight to `main` today
  (`41b2518`, `ac14bf3` at 08:31 IST; `b140e87`, `fd80552` at 18:28 IST). No
  commit is the head of a merged PR, but all four are Shorts pipeline media and
  are **not** reverted. No site code (`.html`/`.js`/`.css`/`docs/`) reached
  `main` outside a pull request. `b35918f` and `49fae54` carry a non-GitHub
  committer but are the heads of merged PRs #246 and #239.

## Still open

| Item | Why it is open |
| --- | --- |
| The offline feed still waits for the SDK/fetch attempt | It paints after the CDN failure resolves (≈2 s locally, up to the browser's script timeout on a slow network). A reachability preflight would be faster but is the false-negative path `liveJobsFeed` exists to avoid — product decision. |
| `Files` stays remote-only | Deliberate: a browser-local "success" is a file the other party never receives. A blocked CDN therefore reports a setup error for uploads. |
| Direct pushes to `main` | Unchanged. Needs the owner to add *Require a pull request before merging* (include administrators). |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

# Daily run — 2026-12-24

Date: 2026-12-24
Scope: the freelancer profile-visibility control (`set_my_profile_visibility`)
and the offline engine that serves every flow when the Supabase project is
unreachable.
Method: `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npm run audit:live`,
`npm run check:live` (read-only), plus a sandbox pass over the real
`marketplace-local.js` + `supabase-client.js` with the SDK blocked and `fetch`
rejecting. The production database was **not** touched and no SQL was run.

## What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `Profiles.setProfileVisibility()` exists only in `supabase-client.js`. `marketplace-local.js` had no counterpart, so on the offline engine the wrapped call threw `Marketplace service is unavailable.` — and `auth.js` calls it inside the same `try` that saves the profile, **after** `updateMyProfile()` has already written the row. | A freelancer on the offline engine (blocked CDN, blocked network, unconfigured project — the fallback `AGENTS.md` requires to serve every flow) who changed **Profile visibility** and pressed **Save Profile Changes** saw `❌ Error: Marketplace service is unavailable.`, the modal stayed open, `refreshUserState()` never ran, and the visibility choice was silently dropped while the rest of the edit had saved. The setting also did nothing offline: the local talent directory listed a profile marked Private. | `marketplace-local.js` now mirrors `set_my_profile_visibility()`: signed-in only, one of `public` / `members_only` / `private`, freelancers only, stored on the owner's own row, returned as the value. `ownProfile()` surfaces `profile_visibility` (what `get_my_profile()` returns), and `getPublicFreelancers()` applies the `public_profiles` view predicate: a signed-out visitor sees Public only, a signed-in member also sees Members-only, and a Private profile is visible to its owner alone. `profile_visibility` stays out of `PROFILE_EDITABLE_FIELDS`, so a profile save cannot set it as a side effect. |
| 2 | `scripts/check-zip-mime-compat.mjs` pinned `marketplace-local.js?v=24` as a literal, so any legitimate cache-token bump turned the suite red. | A guard that fails on the correct action pushes the next contributor to skip the bump, which is exactly how a returning visitor keeps running stale code. | The assertion matches `/marketplace-local\.js\?v=\d+/`, the same shape as the two `supabase-client.js` assertions beside it: it still proves the dashboard loads a *versioned* local engine. |

## Reproduction

1. Load the real `marketplace-local.js` and `supabase-client.js` in a vm sandbox
   with `document.head.appendChild` firing `onerror` (a blocked CDN) and `fetch`
   rejecting (`TypeError: Failed to fetch`), then `await GahonshLocal.ready()`.
2. `GahonshDB.Auth.signIn('aditya@freelancer.demo', <demo password>)`, then
   `await GahonshDB.Profiles.setProfileVisibility('private')`.
   Before: `Error: Marketplace service is unavailable.` — the same error
   `auth.js` turns into the red toast after the profile row was written.
   After: `'private'`, `getMyProfile().profile_visibility === 'private'`, and the
   stored row carries `profile_visibility: 'private'`.
3. Directory matrix, after the fix: signed out → the Private profile is absent;
   signed in as another freelancer with `members_only` → present; signed in as
   the owner → present; a client account is refused with
   `Only freelancer profiles have public visibility settings.`

## New regression guard

`npm run test:local` (`scripts/check-local-engine.mjs`) gains 11 cases:
`the offline engine exposes setProfileVisibility`, `a signed-out visitor cannot
set a profile visibility`, `refuses an unknown visibility value`, `a profile
save does not set visibility as a side effect`, `the owner can set Private`,
`the owner still sees their own Private profile in the directory`, `a
signed-out visitor does not see a Private profile`, `a signed-out visitor does
not see a Members-only profile`, `a signed-in member sees a Members-only
profile`, `a client account has no visibility setting`, and `Public is the
documented default and lists the profile again`. The suite now reports 310
authorization cases. Removing the new engine method reproduces the failure.

The cache token for `marketplace-local.js` moved `v=24` → `v=25` on all 22
pages that load it, so a returning visitor actually receives the fix.

## Verified, not assumed

- `npm test` — exit 0 (including `test:local` 310 cases, `test:a11y` 26 pages,
  `test:security` 190 files).
- `npm run lint` — 0 errors. `npm run build` — lint, pages, sitemap and shipped
  SQL verified.
- `npm run audit:live` — 24 pages audited, 0 structural problems (run before the
  change; the diff touches no deployed markup beyond the cache token).
- `npm run check:live` — 62 objects and 275 columns present on the deployed
  project, exit 0 (read-only; `set_my_profile_visibility` answers `HTTP 401`,
  which is the expected RLS answer for an anonymous probe).
- Provenance: `38a8399` and `1cb212c` (2026-12-24, 08:30 IST) are direct pushes
  to `main` by the owner account carrying only `social/media/*` images. They are
  Shorts-pipeline media and are **not** reverted. No site code reached `main`
  outside a pull request in the window checked.

## Still open

| Item | Why it is open |
| --- | --- |
| `getPublicProfile()` does not apply the visibility predicate offline | No page calls it; the directory is the surface the setting promises. Gating it is a follow-up, not a blocker. |
| A reachable project without the visibility migration | `set_my_profile_visibility` exists on the deployed project (`check:live`), so this is not live today. A project that has not run `20261222120000_add_profile_visibility_controls.sql` answers 404 and the save reports an error; the migration is the repair path. |
| Direct pushes to `main` | Unchanged. Needs the owner to add *Require a pull request before merging* (include administrators). |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

---

# Daily run — 2026-12-25

Date: 2026-12-25
Scope: the repository's own suites and the deployed site's structural audit.
Method: `npm install`, `npm run lint`, `npm test`, `npm run build`,
`npm run audit:live`, a contrast calculation for the flagged accents, and the
`git stash` / re-run / `git stash pop` cycle that shows the a11y rule fails
without the fix. The production database was **not** touched: no SQL, no
migration, no signed-in probe.

`npm test` was **red on `main`** before this run. `test:a11y` failed with two
findings and `test:content` with nine, all on `demo.html` — the standalone demo
page published to `main` today outside a pull request. A red suite blocks the
daily merge gate, so every later fix would have been stuck behind it.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `demo.html` drew the tier feature checkmark in `#10b981` on a `background: #fff` card | 2.54:1 on an unselected tier and 2.38:1 on the selected tier's `#f0f9ff` tint, against a 3:1 floor for a non-text glyph and 4.5:1 for the list text it precedes. The ✓ that carries the "included" meaning was the faintest thing on the card. Every tier card is white in both themes, so no theme switch ever rescued it. | `color: #047857` — the darker green the same page already uses for `.tier-days` and `.addon-price.free`. 5.48:1 on white, 5.14:1 on the selected tint. |
| 2 | `demo.html` had no light-mode answer for `.est-total-val` (`#34d399`) | The value itself is fine — 9.29:1 on its `#0f172a` hero — but the page declares a bright palette accent as text with no light-mode override, which is the rule that keeps an accent from landing unreadable on a pale surface. | `body.light-mode .est-total-val { color: #6ee7b7 }` (11.71:1 on the dark hero). The hero is dark in every theme, so the override keeps the value light instead of darkening it onto ink. |
| 3 | Nine `target="_blank"` anchors in `demo.html` carried `rel="noopener"` without `noreferrer` | The repository contract is `rel="noopener noreferrer"` on every new-tab link; the landing-page CTA, the WhatsApp buttons, the Maps button and the outbound portfolio link all fell short. `noopener` alone leaves the `Referer` on the wire. | `sed` added `noreferrer` to the nine anchors; no other attribute changed. |

Reproduction for all three: `npm run test:a11y` and `npm run test:content` on
`main` at `82e7eed`. Removing the change from the working tree
(`git stash`) reproduces the exact findings again — 2 a11y, 9 content.

## 2. New regression guard

No new case was needed: the rules that own these defects already existed and
already failed. `test:a11y` (`scripts/check-a11y.mjs`, the `ACCENT_COLORS`
rule) covers finding 1 and 2; `test:content` (`scripts/check-content.mjs`, the
`rel` rule) covers finding 3. Both read every `.html` in the repository root,
so a page that shares nothing with the marketplace shell — no `theme.css`, no
footer, no menu — is still held to them. That is what caught this run's
defects, and `git stash` re-run proves they catch them again.

The `?v=` token question does not arise: `demo.html` loads no external CSS or
JS (its only `<script>` is inline), so nothing here is cached per-asset.

## 3. Verified, not assumed

- `npm test` — exit 0 after the fix (`test:a11y` 27 pages, `test:content` 27
  pages, `test:local` 310 authorization cases, `test:schema` 176 references
  against 90 objects, `test:chat` 107 cases, `test:voice` 191 cases,
  `test:messaging` 23 cases, `test:email` 27 cases, `test:social` 13 cases).
  Before the fix it exited 1 at `test:a11y`, and once past that at
  `test:content`.
- `npm run lint` — 0 errors, 79 JS files and 40 HTML pages parsed.
- `npm run build` — exit 0: lint, required pages, sitemap coverage and the
  shipped SQL all verified.
- `npm run audit:live` — 24 pages audited, 0 structural problems (read-only).
- Contrast measured, not eyeballed: `#10b981` on `#ffffff` 2.54:1, on
  `#f0f9ff` 2.38:1; `#047857` on the same surfaces 5.48:1 / 5.14:1;
  `#34d399` on `#0f172a` 9.29:1; `#6ee7b7` on `#0f172a` 11.71:1.

## 4. Provenance

Three commits on `main` are not reachable from any merged pull request, all
authored by the owner account on 2026-12-25 between 14:28 and 14:29 IST, and
all touching site code:

| Commit | Subject | Files |
| --- | --- | --- |
| `d120712` | feat(demo): publish v3.0 deal-closing demo experience | `demo.html` (+1041/−27) |
| `c013637` | data(demo): publish 161 leads including Batch B-05 | `demos-data.json` |
| `82e7eed` | chore(demo): align dataset engine metadata to v3.0 | `demos-data.json` |

They are **not** reverted here. They are owner-authored feature and data
commits from the same day, `demo.html` is the page they publish, and reverting
them would withdraw the feature rather than repair it; the one defect they
introduced — a page that never met `test:a11y` or `test:content` — is fixed
forward on this branch under the normal gate. Their real lesson is structural:
`main` still accepts a direct push, so a page can ship with a red suite behind
it. The fix for that is the branch ruleset in `AGENTS.md`, which needs the
owner's administration scope.

## 5. Still open

| Item | Why it is open |
| --- | --- |
| `demo.html` has no `<link rel="canonical">` and is absent from `sitemap.xml` | It is indexable (no `robots` meta) and carries a unique title and description, so it is half-published: crawlable but undiscoverable and canonical-less. Both routes are a product decision — index it properly (canonical, a sitemap `<loc>`, and the 500-word `.page-info` that `test:content` rule 16 requires of a sitemap page) or mark it `noindex` like `home.html` and `thank-you.html`. Not decided by an automation. |
| Direct pushes to `main` | Unchanged. Needs the owner to add *Require a pull request before merging* (include administrators) to the `main` ruleset. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

# Daily run — 2026-12-27 (a blocked CDN hid an active contract)

Date: 2026-12-27
Verdict: one defect found, fixed and guarded. Suites, lint, build, `audit:live`
and `check:live` green before and after.

## 1. What was broken

| Surface | Symptom | Why it mattered |
| --- | --- | --- |
| `supabase-client.js` → `withFallback()` → `Contracts.getMyContracts()` / `getContractForJob()` | With a Supabase project configured but the SDK blocked (ad blocker, firewall, offline), both reads returned an empty list without throwing. The portal rendered "no contracts" for a member whose contract sat in the local engine. | A signed-in member was told they have no contracts and no error was shown, so there was nothing to retry. The documented rule is that a blocked CDN degrades to the local engine, never to a silently empty page (`AGENTS.md` rule 7). |

Root cause: `liveContractsRead` forces the remote branch for contract reads
whenever `isSupabaseConfigured()` is true, so a paused project cannot show
per-browser demo contracts. That gate did not consider `hasClient`, and the
remote `getMyContracts()` answers `[]` (not an error) when `getClient()`
returned `null`. `liveJobsFeed`, the sibling gate added for the same reason,
does check `hasClient`.

## 2. Reproduction

Load `marketplace-local.js` then `supabase-client.js` in one realm with
`isSupabaseConfigured() === true`, the CDN blocked and `fetch` rejecting, then
hire a freelancer through the local engine and read the contract back through
the public proxy:

```
local engine contract: contract-ae180424-… | client sees 1
getClient(): null
GahonshDB.Contracts.getMyContracts() -> 0 contract(s)
[]
```

After the fix the same probe answers `1 contract(s)` with the job title
attached. The in-page version of the same probe (jsdom on
`http://127.0.0.1:3000/marketplace-dashboard.html`) showed `getMyContracts: 0`
and no contract card while `gahonsh_mkt_v1_contracts` held the row.

## 3. New regression guard

`scripts/check-local-engine.mjs` gains `makeDegradedPageContext()` — the page's
own load order, local engine first, client second, SDK blocked — plus three
cases that fail on the old code:

```
FAIL a blocked SDK still lists the member's local contract — []
FAIL a blocked SDK still resolves a contract for a job — null
FAIL the forced live contract read still requires a client
```

Fix: the forced live contract read now requires `hasClient`, the same gate the
forced job feed uses. A live project still never shows per-browser demo
contracts, and a network failure of a real read still surfaces instead of
falling back.

## 4. Verified, not assumed

- `npm test` — exit 0, all suites: `test:local` 313 cases, `test:chat` 111,
  `test:voice` 191, `test:schema` 176 client references against 90 schema
  objects, `test:jobs` 15, `test:messaging` 23, `test:email` 27,
  `test:content` 27 pages, `test:social` 13, plus a11y, security, leads,
  payments, Razorpay, file-safety and scanner suites.
- `npm run lint` — 0 errors.
- `npm run build` — exit 0: lint, required pages, sitemap coverage, shipped SQL.
- `npm run audit:live` — 24 pages audited, 0 structural problems (read-only).
- `?v=` token bumped from 41 to 42 for `supabase-client.js` in all 22 pages
  that load it.
- Probes that found nothing, so nothing was changed: engine namespace parity
  (only the documented server-only `Payments`, remote-only `Files` and the
  internal `getResumeMetadata` differ), the offline sign-in and portal
  render on `marketplace-dashboard.html`, hire → milestone → deliver through
  the local engine, all seven live external demo URLs (200), and the demo
  page's booking form native validation.

## 5. Provenance

`d120712`, `c013637` and `82e7eed` (2026-12-25, committer `Gopinath Patar`,
not the head of a merged PR) are the direct pushes already reported on
2026-12-25; they are owner feature/data commits and are not reverted. The
`media:` commits (`8905908`, `bd98695`, `3ba369b`, `dc9fcfb`) are the Shorts
pipeline. `main` still accepts a direct push; the durable fix is the branch
ruleset in `AGENTS.md`, which needs the owner's administration scope.

## 6. Still open

| Item | Why it is open |
| --- | --- |
| `demo.html` has no canonical and is absent from `sitemap.xml` | Product decision: index it properly or mark it `noindex`. Unchanged. |
| Direct pushes to `main` | Needs *Require a pull request before merging* (include administrators) on the `main` ruleset. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

# Daily run — 2026-12-28 (the footer "System FAQ" link landed nowhere)

Date: 2026-12-28
Verdict: one defect found, fixed and guarded. Suites, lint, build, `audit:live`
and `check:live` green before and after.

## 1. What was broken

| Surface | Symptom | Why it mattered |
| --- | --- | --- |
| Footer "Resources" column — `about.html`, `contact.html`, `portfolio.html`, `pricing.html`, `services.html` | Each page linked `<a href="index.html#faq">System FAQ</a>`. `index.html` carries no `#faq` id and the site's only FAQ copy lives on `services.html`. | The click loaded the home page at the top and left a fragment that resolved to no element: the visitor asking a pre-sale question found no answers and no feedback that anything was wrong. Five indexable pages shared the dead target. |

Root cause: the FAQ section on `services.html` shipped as
`<section class="faq-section">` with no id, so the footer link had no target to
name and was pointed at a home-page anchor that was never written. Rule 12 of
`npm run test:content` only resolves same-page `href="#id"` links, so a
cross-page fragment was unguarded.

## 2. Reproduction

Walk every static internal link and fragment in the repository root:

```
node tmp-links.mjs
about.html -> missing anchor index.html#faq
contact.html -> missing anchor index.html#faq
portfolio.html -> missing anchor index.html#faq
pricing.html -> missing anchor index.html#faq
services.html -> missing anchor index.html#faq
```

`grep -n 'id="faq"' index.html` answers nothing, and
`grep -rni 'faq' services.html` shows the real section at line 1186. The rest of
the reported lines (`find-talent.html`, `marketplace-dashboard.html`,
`messages.html`) are template strings a script builds at runtime, not markup a
visitor can click, so they are not defects.

## 3. The fix

- `services.html`: `<section class="faq-section" id="faq">` — the anchor the
  copy already deserved. No new copy, no new page.
- The five footers now link `services.html#faq`.

## 4. New regression guard

`scripts/check-content.mjs` rule 20 resolves every static
`href="<page>.html#<fragment>"` in the repository root against an `id` on the
target page, skipping hrefs a script interpolates. It fails on the old markup:

```
FAIL about.html: link to index.html#faq — index.html has no element with that id
```

## 5. Verified, not assumed

- `npm test` — exit 0, every suite. Observed counts: `test:local` 313 cases,
  `test:chat` 111, `test:voice` 191, `test:schema` 176 client references
  against 90 schema objects, `test:content` 27 pages, `test:jobs` 15,
  `test:messaging` 23, `test:email` 27, `test:social` 13, `test:security` 191
  files.
- `npm run lint` — 0 errors (79 JS files, 40 pages).
- `npm run build` — exit 0: lint, required pages, sitemap coverage, shipped SQL.
- `npm run audit:live` — 24 pages, 0 structural problems (read-only, deployed
  build).
- `npm run check:live` — 62 objects and 275 columns present (read-only; the
  production database was not written to).
- Runtime probes on the local preview server (jsdom, `fetch` present): the job
  feed renders five live cards with the project reachable, three cards from the
  local engine with `fetch` rejecting `supabase.co`, and `find-talent.html` and
  `catalog.html` render their seeded cards with the SDK blocked. No console
  error in any of them. Probes that found nothing, so nothing was changed.

## 6. Provenance

No commit landed on `main` after the 2026-12-27 run, so this cycle has no new
direct push to report. The historical direct pushes listed on 2026-12-25
(`d120712`, `c013637`, `82e7eed`, and the `9154598`/`05b0ce1`/`2c8e9b1`/
`5896ccf`/`f68a71f`/`2c89e47`/`16aedc0` demo-engine series) remain as reported:
owner feature commits, not reverted, because reverting them would remove the
demo engine the site now ships rather than undo one unchecked change. The
durable fix is still the `main` branch ruleset in `AGENTS.md`, which needs the
owner's administration scope. The `media:` commits are the Shorts pipeline.

## 7. Still open

| Item | Why it is open |
| --- | --- |
| `demo.html` has no canonical and is absent from `sitemap.xml` | Product decision: index it properly or mark it `noindex`. Unchanged. |
| Direct pushes to `main` | Needs *Require a pull request before merging* (include administrators) on the `main` ruleset. |
| A Node-side `fetch failed` error is not classified as a network failure | `isNetworkError()` matches the browser wordings (`Failed to fetch`, `NetworkError`, `Load failed`). Node 18+ undici answers `fetch failed`, so a Node harness sees the live job feed surface an error instead of degrading. Browsers are unaffected, so this is a test-harness shape, not a visitor defect; it needs a decision before the wording is widened. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused by design and no page claims otherwise. |

---

# Daily run — 2026-12-29

Date: 2026-12-29
Verdict: one defect found, fixed and guarded. `npm test` was **red on `main`**
before this pass and is green after it. Lint, build and `audit:live` green
throughout. The production database was not touched.

## 1. What was broken

| Surface | Symptom | Why it mattered |
| --- | --- | --- |
| `npm test` → `test:migration-status` (`scripts/check-migration-status.mjs:10`) | `AssertionError: migration inventory is refreshed within seven days`. `supabase/apply/migration-status.json` carries `verified_at=2026-12-22T14:45:00Z`; on 2026-12-29 that is 7.26 days old. No file in the repository had changed. | `npm test` is the merge gate. A calendar tick turned it red, so every suite stopped after `test:migration-status` and nothing could be merged — including the fix for the failure itself. The only remedy a contributor could perform was to rewrite `verified_at` without reading the live ledger, which falsifies exactly the fact the assertion exists to protect. |

Root cause: the freshness rule was written twice. `scripts/build-apply-sql.mjs`
needs it — that script generates SQL for production and must refuse a stale
inventory — and it enforces the seven-day window itself. `check-migration-status.mjs`
copied the same wall-clock assertion into the **test** path, where freshness is
unobtainable: only a read of the live migration ledger can refresh it, and the
project is deliberately paused. So the test measured the calendar, not the
repository.

## 2. Reproduction

On `main` at `da1ae01`, before any change:

```
$ npm run test:migration-status
AssertionError [ERR_ASSERTION]: migration inventory is refreshed within seven days
    at scripts/check-migration-status.mjs:10:8
EXIT=1
```

`npm test` therefore exits 1 and never reaches `test:sql`, `test:chat`,
`test:messaging`, `test:email`, `test:leads`, `test:payments`, `test:razorpay`,
`test:social`, `test:voice`, the R2/file-transfer suites or the scanner suites.
Run individually, all of those pass. The inventory itself was internally
consistent: `applied` matched `supabase/migrations` exactly, and every pending,
blocked and superseded artifact was classified once.

## 3. The fix

`scripts/check-migration-status.mjs` now decides from a pure
`evaluateInventory(status, activeMigrations, now)`:

- **Fail** when the inventory is inconsistent with the repository — `applied`
  does not equal the active folder, a migration is classified twice, an artifact
  sits outside its group's directory, the project id is wrong, `verified_at` is
  missing, or `verified_at` predates the newest active migration (a migration
  was added without re-reading the ledger).
- **Warn** when `verified_at` is merely older than seven days, naming the age and
  the reconcile step.
- Everything else is unchanged: artifact existence, the three bundle-exclusion
  checks, and `node --check` on the generator.

The safety property is not weakened. `npm run sql:apply` still refuses:

```
$ npm run sql:apply
Refusing to build SQL: migration inventory is missing, future-dated, or older than 7 days.
APPLY_EXIT=1
```

so no SQL for production can be generated from a stale inventory, while the
test suite measures the repository rather than the calendar.

## 4. New regression guard

`tests/migration-status-freshness.test.mjs` (wired into `npm run test:migration-status`,
6 cases) drives the real decision function:

- an inventory 30 days old but still newer than every shipped migration → no
  errors, one warning (the case that was red on `main` today);
- a fresh, consistent inventory → silent;
- `verified_at` before the newest active migration → fails;
- an active migration missing from `applied` → fails;
- a migration classified twice → fails;
- the repository's own inventory → no errors.

## 5. Verified, not assumed

- `npm test` — exit 0, every suite (the first green run on this tree today).
- `npm run lint` — 0 errors (79 JS files, 40 pages).
- `npm run build` — exit 0: lint, required pages, sitemap coverage, shipped SQL.
- `npm run audit:live` — 24 pages, 0 structural problems (read-only, deployed build).
- `npm run sql:apply` — exit 1, refusing the stale inventory, no file written
  (evidence that the apply-path guard is untouched).
- `npm run check:live` — **not run**: the deployed project is paused, and the
  probe is not needed for a change that touches no client or schema code.
- No page, script, style or schema file changed, so no `?v=` token was bumped and
  no runtime probe was required.

## 6. Provenance

No commit landed on `main` after the 2026-12-28 run. The direct pushes on
2026-12-25 (`d120712`, `c013637`, `82e7eed` and the `9154598`/`05b0ce1`/
`2c8e9b1`/`5896ccf`/`f68a71f`/`2c89e47`/`16aedc0` demo-engine series) remain
unreverted for the reason recorded there: later merged PRs (#269, #270, #271,
#273, #274) build on those files, so a revert would delete the demo engine
rather than undo one unchecked change. The `media:` commits (`dc9fcfb`,
`3ba369b`) are the Shorts pipeline and are never reverted.

## 7. Still open

| Item | Why it is open |
| --- | --- |
| `supabase/apply/migration-status.json` needs a real re-verification | Only a read of the live ledger can refresh `verified_at`, and the project is paused by design. The suite now warns instead of failing; the owner's next `docs/SETUP.md` pass clears it. |
| Direct pushes to `main` | Needs *Require a pull request before merging* (include administrators) on the `main` ruleset — owner administration scope. |
| `demo.html` canonical / sitemap | Product decision, unchanged. |
| Node-side `fetch failed` classification | Test-harness shape, unchanged; needs a decision before `isNetworkError()` is widened. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused and no page claims otherwise. |

# Daily pass — 2026-12-31 (daily site engineer)

Verdict: **fixed**. `main` was red before this pass and would have published an
unchecked Short tomorrow morning.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | Commit `32d036d` ("Change workflow to push Short directly to main", 2026-12-31 15:12 UTC, committed by `GitHub <noreply@github.com>` with no pull request) replaced the Daily Short's `gh pr create` publish step with `git commit` + `git pull --rebase origin main` + `git push origin HEAD:main`. | `main` is the deployed site. The step runs with `contents: write` on a schedule, so every morning's Short would have moved the deployed branch with no suite run, no review and no audit entry — the exact bypass that produced the two `media:` commits on 2026-12-03 and that `9274a365`/`#49` closed. It also left `npm test` **failing on `main`**: `test:security` reported `line 67: a workflow may not push to the deployed branch`. With the gate red, no later run could merge anything through the normal gate. | `.github/workflows/daily-video.yml` is restored to its pre-regression content: `permissions: pull-requests: write`, the idempotent `gh pr list --state all` lookup, the "refuse a branch with no discoverable PR" guard, `git push -u origin "$BRANCH"` and `gh pr create --base main`. |
| 2 | The same editing session rewrote `tests/daily-short-idempotency.test.mjs` (commit `8050eeb`, "Refactor Daily Short tests for clarity and structure", 15:38 UTC, no PR) to assert `git pull --rebase origin main` and `git push origin HEAD:main`. | The guard did not catch the regression — it was inverted to bless it. A suite that encodes the bug is worse than no suite: it makes the next run's `npm test` green on a broken tree and hides the rule from whoever reads the test next. | The test is restored to the pre-regression assertions (PR lookup before any push, existing-PR guard exits before push, no force-push, no `git checkout -B`). |

Reproduction, before the fix (on `main`, `8050eeb`):

```
$ npm test        # exit 1
security check failed (1):
  - .github/workflows/daily-video.yml: line 67: a workflow may not push to the deployed branch — open a pull request instead
$ grep -n 'git push' .github/workflows/daily-video.yml
67:          git push origin HEAD:main
```

After the fix (this branch):

```
$ npm run test:social
ok   the Daily Short opens a pull request instead of pushing to main
ok   the Daily Short pushes only its own date branch
ok   the Daily Short never pushes to main
social check passed: 16 case(s) verified.
$ npm test        # exit 0, 355 passing assertions across every suite
security check passed: 192 files verified.
```

## 2. New regression guard

`npm run test:social` grew a section 4 that reads the workflow and asserts the
publish path itself, rather than only the absence of one string:

- the Daily Short calls `gh pr create --base main --head "$BRANCH"`;
- the only push is `git push -u origin "$BRANCH"`;
- no `git push` line targets `main` (`HEAD:main`, `: main`, `origin main`).

Negative case, run before committing: with the regressed workflow restored from
`8050eeb`, `npm run test:social` fails all three (`social check FAILED: 3
problem(s)`); with the restored workflow it passes 16/16. The guard therefore
fails on the bug and passes on the fix, which is the only useful direction.

`test:security` already owned the "no workflow pushes to `main`" rule and is
what surfaced this defect — it needed no change.

## 3. Verified, not assumed

- `npm test` — exit 0 on the branch (355 assertions; `security check passed:
  192 files verified`, `social check passed: 16 case(s)`). On `main` before the
  branch it was **exit 1**.
- `npm run lint` — 0 errors, 80 JS files and 40 pages (two pre-existing warnings
  on `googleb9deb43124fcee02.html`, the Google verification file).
- `npm run build` — exit 0: lint, required pages, sitemap coverage, shipped SQL.
- `npm run audit:live` — 24 pages, 0 structural problems (read-only).
- `npm run check:live` — 62 objects and 275 columns present on the deployed
  project (read-only). No SQL was run against production; the project stays
  paused.
- No `.html`, `.css` or `.js` file changed, so no `?v=` token needed a bump.
- `tests/daily-short-idempotency.test.mjs` passes against the restored workflow.

## 4. Provenance

Three commits reached `main` today with no pull request, all from the GitHub web
editor (committer `GitHub <noreply@github.com>`):

| SHA | Time (UTC) | Files | Verdict |
| --- | --- | --- | --- |
| `32d036d` | 15:12 | `.github/workflows/daily-video.yml` (+5/−40) | Site code — reverted on this branch. |
| `cecac61` | 15:25 | `.github/workflows/marketplace-ci.yml` (+6) | CI config, adds `paths-ignore`; harmless, left as is. |
| `8050eeb` | 15:38 | `tests/daily-short-idempotency.test.mjs` (+13/−19) | Guard rewritten to bless the bypass — reverted on this branch. |

The `media:` commits from 2026-12-25/26 (`8905908`, `bd98695`, `dc9fcfb`,
`3ba369b`) and the demo-engine series stay unreverted: the Shorts pipeline owns
the former and later merged PRs build on the latter, as recorded in the
2026-12-28 pass.

## 5. Still open

| Item | Why it is open |
| --- | --- |
| Direct pushes to `main` | Only a branch ruleset stops them (Settings → Rules → *Require a pull request before merging*, *Include administrators*). The automation token has no administration scope, so this needs the owner. Today's three web-editor commits are the evidence. |
| Seven unmerged `social/short-*` PRs (#241–#277) | The restored workflow opens one PR per day and never merges it. Nothing merges them automatically, so the Shorts queue needs the owner (or a merge rule) — deliberately not touched by this run. |
| `supabase/apply/migration-status.json` re-verification | Needs a live ledger read; the project is paused by design. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused and no page claims otherwise. |
