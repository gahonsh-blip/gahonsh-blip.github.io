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
