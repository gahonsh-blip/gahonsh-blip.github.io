# AGENTS.md

Repository guide for AI agents and human contributors working on the
**Gahonsh Freelancing & Marketplace** GitHub Pages repository.

## Project Type & Runtime

- **Type:** Agency Website & Freelance Marketplace.
- **Frontend Runtime:** Vanilla HTML5 / CSS3 / JavaScript (ES6+), zero heavy build bundlers required.
- **Backend & Database:** [Supabase](https://supabase.com) (PostgreSQL 15+, Auth, Row-Level Security, Triggers, RPC) with a built-in browser-local fallback engine (`marketplace-local.js`) so the marketplace stays fully usable — browse, post, apply, hire — even when no Supabase project is reachable.
- **Hosting:** Hosted directly on **GitHub Pages** (`https://gahonsh-blip.github.io/`) from the `main` branch.
- **Preview Server:** Node.js static preview server (`server.js`) on Port 3000.

## Non-Negotiable Rules

1. **Never break a page.** Every HTML file is a standalone page with dedicated layout styling and scripts. Any structural change to shared headers/footers must be applied across all active pages.
2. **Keep paths relative.** Links and assets use relative paths (`index.html`, `assets/logo.png`, `theme.css`). Do not introduce absolute local paths.
3. **No secrets in code.** Never commit database service-role secret keys, admin passwords, or personal credentials. The public Supabase `anon` key, Formspree endpoint, and WhatsApp number are public client-side contact points.
4. **Preserve SEO & Metadata assets.** `sitemap.xml`, `robots.txt`, `metadata.json`, Open Graph meta tags, Google verification file (`googleb9deb43124fcee02.html`), and JSON-LD structured data must remain intact and updated when URLs change.
5. **Enforce Row Level Security (RLS).** Any new tables in `docs/marketplace-schema.sql` must enforce RLS and validate user identity (`auth.uid()`). Supabase grants `INSERT`/`UPDATE`/`DELETE` on every new table in `public` to `anon` and `authenticated` by default, so a table that forgets `ENABLE ROW LEVEL SECURITY` is a public write endpoint, not a private one. A server-maintained table (like `worker_ratings`) needs RLS plus `REVOKE INSERT, UPDATE, DELETE`. `npm run check:sql` fails on any public table without RLS.
6. **Grant functions explicitly.** PostgreSQL gives `PUBLIC` (so `anon`) `EXECUTE` on
   every new function. Section 13 of the schema revokes that blanket grant, so a
   new function is *not* callable from the browser until it is granted there. Add
   the grant in the same edit, or the button that calls it fails with a 404 that
   looks like a missing function.
7. **Preserve Demo Fallback Capability.** `marketplace-local.js` is the offline data engine; `supabase-client.js` must keep preferring a reachable Supabase project and degrade to that local engine only when the project is unreachable (or a live request fails at the network layer). Pages gate on `window.isMarketplaceReady()`, never on raw `isSupabaseConfigured()`, so the marketplace stays fully testable before live credentials exist.
   - `Jobs.getOpenJobs()` skips the reachability preflight (a failed health
     probe is a false negative that would hide another browser's jobs) but a
     network failure of the query itself **must** degrade to the local engine:
     a rethrow painted "We couldn't load live projects" on every visitor's feed
     while the local engine held a seeded board. A PostgREST error (missing
     table, denied grant) is not a network error and still surfaces. `Files`
     stays remote-only for the opposite reason — a local "success" is a file the
     other party never receives. `npm run test:jobs` pins both.
   - Do **not** fall back to the local engine for a *reachable* project that has merely not been migrated yet (missing table or bucket). That splits the user's identity — Auth stays on Supabase while data goes to a per-browser store — so a signed-in user is told to sign in and an "uploaded" file never reaches the other party. Surface the deployment gap instead: `isBackendNotProvisioned()` classifies the error and the file-transfer panel shows a setup message. See `docs/SETUP.md` for the migration step.
   - A blocked CDN must not poison the client. `ensureSdk()` guards the SDK
     load, a failure clears `_client` and retries at most once a minute, and
     `getClient()` answers `null` — the signal every service already reads as
     "use the local engine". A rejected `_initPromise` was cached forever, so
     every later call threw `Cannot read properties of undefined (reading
     'createClient')` and the marketplace rendered blank instead of degrading.
     `npm run test:local` loads the client with the SDK absent and asserts this.
     `withFallback()` therefore refuses the remote branch when `getClient()`
     answered null (`hasClient`), including the forced live job feed: calling
     `getOpenJobs()` with no client threw "could not be initialized", which is
     not a network error, so `jobs.html` painted "We couldn't load live projects"
     over a seeded local board. `Files` stays ahead of that gate. The forced
     live contract read (`Contracts.getMyContracts` / `getContractForJob`)
     needs the same `hasClient` check: the remote read answers `[]` when no
     client exists, so without it a blocked CDN showed "no contracts" over the
     member's local contract with no error to retry. `npm run test:local` pins
     the degraded page load order.
     A client is not a session: the SDK loads from the CDN even when the project
     is paused, so `getClient()` answers a client while `auth.getUser()` answers
     "Auth session missing!" and the forced live read returns `[]` without
     throwing. `liveContractsRead` therefore also requires
     `remoteHasSession()`; with no remote session the local engine owns the
     member's identity, and a member the project *does* know still gets the live
     read and its error card.
     Auth follows the same rule: `withAuthRouting()` sends sign-in and sign-up to
     Supabase only when `getClient()` returned a client and the call did not fail
     at the network layer, so a blocked CDN or a paused project cannot dead-end
     the one page every other flow starts from. An empty `getSession()` /
     `getCurrentUser()` answer is only conclusive when the project answers: an
     unreachable project returns "no session" without throwing, so the local
     session must win there or the member is signed out after every reload.
     `signOut()` clears both engines for the same reason.
8. **Every `contract_status` value must be reachable.** `active` moves to
   `completed`, `cancelled` or `disputed`, and each transition is an RPC
   (`complete_contract`, `cancel_contract`, `raise_contract_dispute`) mirrored
   in `marketplace-local.js` and exposed on the portal contract card. A state
   the schema defines but no path reaches is how a contract sat `active`
   forever. The case row is written by `open_contract_dispute()` alone:
   `authenticated` has no `INSERT` on `disputes`, because a direct insert left
   the contract `active` while a case existed, and `resolve_dispute()` only
   moves a `disputed` contract. See `docs/DISPUTES.md` before touching the
   contract flow.
9. **A public view runs as the caller; a private read is a gated function.**
   Every view in `public` must set `security_invoker = on` (`npm run check:sql`
   fails otherwise). If a view needs a column the caller cannot read (`email`)
   or rows RLS hides (the `worker_ratings` aggregate), do not leave an
   owner-privileged view: use a `SECURITY DEFINER` function with an explicit
   gate (`admin_profiles()`) or a table maintained by triggers
   (`worker_ratings`). Never grant `authenticated` to every definer function:
   `provision_admin_user()` promotes any id to admin, so a blanket grant is a
   self-service escalation. Grant each RPC by name.
10. **A definer RPC refuses an anonymous caller.** Start the body with
    `IF auth.uid() IS NULL THEN RAISE EXCEPTION ... USING ERRCODE = '28000'`
    and compare with `IS DISTINCT FROM`, never `<>`: `column <> NULL` is NULL,
    which passes an `IF ... THEN RAISE` guard. `npm run check:sql` greps for the
    unsafe form and asserts anon cannot execute any internal definer function.
11. **Index the foreign keys, wrap the policy calls.** Every FK column must be the
   leading column of an index (section 14), no two indexes may share a
   definition (a partial unique index is a different object, not a duplicate),
   and every row policy must call `(select auth.uid())` /
   `(select public.is_admin())` rather than the bare function. `npm run check:sql`
   fails on all three, on the schema and again after every migration.
12. **Keep the schema and the client in step.** Any table, view or function the
   client reaches through PostgREST must exist in `docs/marketplace-schema.sql`
   (`npm run test:schema` enforces this). New tables need RLS plus policies, and
   new policies must be declared after the helper functions they call.

## Code Conventions

- **HTML:** Semantic sections with unique element IDs where required. CSS custom properties defined in each page's `:root` (`--bg-dark`, `--accent-cyan`, `--text-main`, etc.).
- **CSS:** Shared light-mode overrides and mobile touch-target rules in `theme.css`; page-specific styles in `<style>` blocks.
  - Never leave a hardcoded dark surface (e.g. `#070c19`, `#02050c`, a dark gradient) whose text is coloured by a theme variable: in light mode the variable turns dark and the text disappears. Add a `body.light-mode` override in `theme.css` that lightens the surface or fixes the text colour.
  - A page with its own palette (`index.html` declares `--bg`/`--card`/`--text`, not `--bg-dark`/`--text-main`) must remap those variables in its own `body.light-mode` block: `theme.js` applies light mode on every page from `localStorage`, and `theme.css` only remaps its own variable names, so the body whitens while the cards stay dark and the inherited text turns dark on dark. `npm run test:a11y` fails a dark `:root` property that neither `theme.css` nor the page remaps.
  - A `hidden` attribute is defeated by a `display:` rule on the element's own
    id or class, because an id selector outranks the user agent's
    `[hidden]{display:none}`. Pair the rule with `#id[hidden]{display:none}`;
    `messages.html` showed the contract composer to a signed-out visitor that way.
  - The accent palette has the mirror problem: `#34d399`, `#fbbf24` and `#a7f3d0` read on an ink card but measure 1.2-1.9:1 on a white one. Any literal accent used as `color:` needs a `body.light-mode` override (in `theme.css` or the page's own style block) that darkens the same hue, e.g. `#047857` for green and `#b91c1c` for red. `npm run test:a11y` enforces this for the palette accents.
- **JS:** Plain ES6 functions, modules, and clear comments.
  - A CHECK constraint is a rule both engines must apply before the write. A
    value the offline engine stores but Postgres refuses makes the same action
    succeed in one browser and fail in another; a value PostgREST refuses shows
    the user a `violates check constraint` message. Coerce with `Number()` and
    validate with the same wording in `supabase-client.js` and
    `marketplace-local.js`, and pin each rule in `npm run test:local`.
  - A `MutationObserver` must never observe mutations its own callback produces. `textContent` assignment always replaces the text node, so a painter that rewrites text inside an observed subtree re-triggers itself forever and hangs the tab. Guard by writing only when the value changed, and scope selectors to the specific placeholder (e.g. `.mt-rating[data-rating-uid]`, not every `[data-rating-uid]`).
- **Cache-busting:** GitHub Pages serves every asset with
  `cache-control: max-age=600`, and the `?v=N` token is the only thing that
  makes a returning visitor pick up a change. Bump the token on any CSS or JS
  you edit, in every page that loads it — a page left on the old token keeps
  running stale code after the deploy. `npm run test:content` fails when pages
  disagree on an asset version. Every local script carries a token, including
  `theme.js`, `script.js` and `marketplace-trust.js`; an unversioned one is a
  change that silently never reaches a returning visitor.
- **Mobile Usability:** Maintain at least 48px minimum touch targets for all interactive mobile buttons, links, and drawer close controls. Long CTA and search rows must wrap or shrink instead of forcing a horizontal scroll at 390px or 320px; `npm run test:a11y` guards the home hero CTA and the jobs/talent search rows.
  - A grid or flex child keeps `min-width: auto`, so one unbreakable row inside a card (a long title next to a `nowrap` badge) widens the whole column past the viewport. Give the column `minmax(0, 1fr)` and the children `min-width: 0`, then wrap the inner row below 600px. Check with `document.documentElement.scrollWidth` against `window.innerWidth` in the browser; `test:a11y` guards the jobs card and the portal tab strip.
  - A `<table>` keeps its cells' min-content width, so a padded card cannot shrink it: `fees.html` measured 344px at a 320px viewport because "Client and freelancer" set a 92px cell. Table cells need `overflow-wrap: anywhere` (only that value shrinks min-content; `break-word` does not), and `test:a11y` enforces it on the fees page.

## Marketplace Discovery Surfaces

The marketplace is more than a job board: clients find talent, freelancers find
work, both keep shortlists, and every contract has a private thread.

- **`find-talent.html`** — talent directory with search, availability, rate
  sort, verified-only and saved-only filters. Each card saves the freelancer
  (`SavedTalent`), records a public view, and opens the invite modal.
  A refused directory read is not an empty directory: `directoryError` renders
  its own error card with **Try again**, and the empty-bench copy only follows a
  read that succeeded (`test:content` rule 18).
- **`catalog.html`** — Project Catalog of fixed-price `service_packages` tiers.
  `Request this package` deep-links to `post-job.html?package=<id>`, which
  pre-fills the brief. Packages are the freelancer's own quote; no money moves.
  A package category must also be a job category: the deep link pre-fills that
  select, and a value the job form lacks used to leave the brief filed under
  `Excel Automation` — the field the feed filter and saved-search alerts match
  on. `npm run test:content` rule 17 holds the three option lists together.
- **`jobs.html`** — save/unsave jobs (`SavedJobs`) and filter to saved only.
  Public job reads must not embed `profiles`/`public_profiles`: a project that
  missed the directory column grants answers the whole query with `42501`, so
  the feed renders zero client posts. `getOpenJobs()`/`getJobById()` read the
  job row and resolve the client through `attachClientProfiles()`, which falls
  back to `get_client_record()`; `test:schema` guards the embed.
  The hero also carries a **saved search** row: `Save this search` stores the
  current filters in `job_alerts` and `JobAlerts` lists, applies, pauses and
  deletes them. A trigger on `jobs` writes the alert, so it arrives with the tab
  closed. Matching is the filter set only — no ranking, no recommendation.
- **`marketplace-dashboard.html`** — tabs are My Posted Projects, Active
  Contracts, Shortlist, Invitations, Notifications, Support and My Record. Tabs
  are hash-addressable (`#primary`, `#contracts`, `#shortlist`, `#invitations`,
  `#notifications`, `#support`, `#records`), which is what notification deep
  links use. `#record` is accepted as an alias of `#records` because
  `set_payout_account()` writes it; a producer slug the portal does not map
  fails silently, so `npm run test:content` rule 19 checks every
  `marketplace-dashboard.html#slug` in the schema against the portal's map.
- **`messages.html`** — one contract thread, reached from a contract card.
  It is `noindex`, follows the stored theme, and reads/writes through
  `GahonshDB.Messages`, so it works on the offline engine too.

Notifications are written by the engine/trigger only, never by the page: a
member cannot post one into another member's list. Every producer passes a
deep link (`#primary`, `#invitations`, …) so the bell leads somewhere useful.

### Talent growth (matching, Work Passport, client business profile)

`find-talent.html?job=<id>` scores each freelancer against the job's required
skills, verification, availability, rating and completed contracts. The score
is deterministic and printed with its reasons; there is no model or paid
placement. The job-details sidebar links to it with **Find matching talent**.

`portfolio_items` is the named work-sample table. Anyone may read; only the
owning freelancer may write; `validate_portfolio_item()` refuses a client
profile. `public_profiles.portfolio_count` exposes the count without listing
rows. The profile editor shows the portfolio manager to a freelancer only.
`supabase-client.js` and `marketplace-local.js` must keep the same title,
description and URL rules; `npm run test:local` and `npm run check:sql` cover
them.

A client may set `company_name`, `company_industry`, `company_size`
(`1-10`…`500+`), `company_website` (http/https) and `company_description`
(20–1000 characters). They are public through `public_profiles`; email and
phone stay private. The profile save is role-aware and never accepts `role`,
`is_verified` or `id`.

The record modal is a **Work Passport**: computed level, success score, work
samples and recent completed work. The level is derived, never granted. Keep
`get_worker_record()` and the offline `workerRecord()` in step. The migration
for existing projects is
`supabase/migrations/20261216000000_add_portfolio_and_client_business_profile.sql`.
See `docs/TALENT-GROWTH.md` and `docs/COMPETITIVE-ANALYSIS-2026-12-05.md`.

### Invitations

A client invites one freelancer to one **open** job; the freelancer accepts or
declines and the client may withdraw. Accepting records interest — it does not
create a proposal, so the freelancer still submits a bid. `Invitations.send()`
refuses a closed job and a non-client caller, and the invite modal disables
`Send invitation` when the client has no open project (it offers `Post a job`
instead). Keep that guard: an enabled button that cannot succeed reads as a
broken feature.

### Contract messages

`public.messages` is the private thread for one contract. Only the two parties
(and an admin) may read or post; the recipient is derived from the contract on
the server, never taken from the caller. `GahonshDB.Messages.list/send` are
implemented in both `supabase-client.js` and `marketplace-local.js` — change
them together and run `npm run test:local`, which asserts the party and
stranger rules.

### Disputes and project reports

A disputed contract carries a written case in `public.disputes`.
`open_contract_dispute(contract_id, reason)` takes the opener's account (20+
characters), flips the contract to `disputed`, and notifies the other party.
`resolve_dispute(case, outcome, note)` is admin-only: `withdrawn` returns the
contract to `active`, every other outcome cancels it, and a note of 10+
characters is required. One open case per contract, enforced by a partial unique
index. The portal lists the case and its outcome on the disputed card;
`admin.html` has **Disputes** and **Reports** tabs.

`public.job_reports` is the "Report this project" record. Anyone, including a
signed-out visitor, may write one with a reason of 10+ characters; only an admin
may read the queue or change its status, and a report never closes a job by
itself. `GahonshDB.Disputes` / `GahonshDB.Reports` exist in both engines, and
`npm run test:local` plus `npm run check:sql` cover the rules.

## Main Menu Contract

The header nav is duplicated in every page's inline markup, so the main menu
must be kept in sync manually. The shared behaviour lives in `theme.css`
(the `SHARED MAIN MENU` block); each page only needs the matching markup.

- **Items and order:** Home, Find Work, Find Talent, Post a Job, Portal, About,
  Services (dropdown), Portfolio, Pricing, Contact.
- **Active state:** mark exactly one desktop `<a>` and one mobile drawer `<a>`
  with `class="active"` **and** `aria-current="page"`. `job-details.html` marks
  Find Work; `home.html` marks Home. `npm run test:content` fails an active link
  without it, and fails a page whose header drops a menu item.
- **Legal shell.** `terms.html`, `privacy-policy.html`, `dispute-policy.html`
  and `fees.html` share `.legal-topbar`, which carries the compact menu (Home,
  Find Work, Find Talent, Post a Job, Services, Pricing, Fees, Contact). It is
  deliberately shorter than the main nav but must still reach the marketplace
  and the policy pages; `fees.html` was once a five-link dead end with no
  `theme.css`, no footer and no light mode.
- **Dropdown:** Services is a `.dropdown` wrapper containing `.dropdown-content`
  with `services.html#excel`, `#pdf`, `#web`.
- **Responsive:** the full nav needs about 1100px to fit on one line (home.html
  renders in a wider webfont), so `theme.css` collapses it below 1101px and
  shows the `.menu-toggle` hamburger. Do not rely on page-local breakpoints for
  the menu.
- **theme.css order:** the `theme.css` link must stay *after* the page's inline
  `<style>` block so the shared rules win the cascade. Do not add a second copy
  in `<head>`.

## SEO & Crawlable Content

- **Static content requirement.** JS-rendered listings (jobs, talent, portal,
  proposals) must always be backed by real copy in the HTML. Every indexable
  page carries a `.page-info` `<section>` just above the footer holding 500+
  words of crawlable body text, because audits and non-JS crawlers see only the
  raw HTML. Styles for it live in `theme.css` under `STATIC PAGE CONTENT`.
  `npm run test:content` rule 11 fails a page under 500 words, and
  `npm run audit:live` measures the same block on the deployment.
- **Heading outline.** Keep exactly one `<h1>` per page and do not skip levels
  (no `h2` -> `h4`). Footer column labels and card titles use
  `<p class="footer-heading">` / `<p class="project-name">`, not `<h4>`/`<h3>`,
  so they stay out of the outline.
- **Indexability contract.** Every URL in `sitemap.xml` must be indexable and
  must have at least one static inbound link from another page. Private pages
  (`admin.html`, `dasbord.html`, `dashboard.html`, `home.html`, `messages.html`,
  `thank-you.html`) stay `noindex` and out of the sitemap. `messages.html` shows
  one member's contract thread, so it must never be indexed or canonicalised.
  This covers subdirectory pages too: every `<loc>` must resolve to a file with
  a self canonical, one `h1` and 500+ words in `.page-info`, and
  `npm run test:content` rule 16 checks each one against the tree. `test:content`
  reads the repository root for its other rules, so a page under `demos/` is
  invisible to them — the sitemap loop is the only guard that sees it, and
  `npm run audit:live` measures the same block on the deployment.
- **Field names.** A placeholder is not a label. Every text, email, search,
  password, url, tel or number input and every `<textarea>` needs a `<label
  for>`, `aria-label`, `aria-labelledby` or `title`; `npm run test:a11y`
  enforces it.
- **Legal pages.** `terms.html`, `privacy-policy.html` and
  `dispute-policy.html` share the legal shell (`.legal-topbar`, `.container`,
  `.page-info`) and must link each other. The dispute policy is the customer
  facing half of `docs/DISPUTES.md`; keep the timelines in both in step
  (2 business days to acknowledge, 10 business days for a written view, 7 days
  to appeal, 7 days of bug support).
- **Meta.** Each indexable page needs a unique `<title>`, a unique
  `<meta name="description">` (roughly 70-160 characters) and a
  `<link rel="canonical">` pointing at its own URL.
- **External links.** Any `target="_blank"` anchor must carry
  `rel="noopener noreferrer"`.
- **Stat counters.** The markup carries the real figure and it matches
  `data-target`; the script must never zero a counter at load, because a
  crawler or a fetch tool that runs the script and stops then reads "0 Live
  Projects". The count-up starts from zero only when the counter scrolls into
  view, and the observer sits behind an `IntersectionObserver` feature check.
  `npm run test:content` enforces both halves.
- **Known limitation.** The `www.` host does not resolve (`www.gahonsh-blip.github.io`
  returns no response). A redirect cannot be added on GitHub Pages without a
  custom domain, so link only to the apex `https://gahonsh-blip.github.io/`.

## Testing & Verification

- **Local Preview:** Run `npm run dev` (Node.js) or `python3 -m http.server 8000` (Python).
- **Live checks:** `npm run audit:live` crawls the deployment (status, title,
  description length, canonical, `h1`, `.page-info` words, feature markers);
  `npm run check:live` probes the deployed Supabase project for every object the
  client reaches **and every column the schema declares for those tables**, and
  exits non-zero when one is missing. A table can answer `200` while a column is
  gone, so a table-only probe is not enough. Run it after any schema change and
  before blaming the frontend for an empty card.
  - A raw PostgREST URL `/rest/v1/rpc/<fn>` names a function, not a table. Both
    collectors must exclude the `rpc` path segment; capturing it invented a
    table that can never exist and made `check:live` fail on every run.
  - `.storage.from('bucket')` names a Storage bucket, not a PostgREST table. Both
    collectors must skip a `.from(...)` that follows `.storage` (the chain is
    often split across lines); capturing the `resumes` bucket invented a table
    no schema creates and kept `check:live` red on every run.
- **Automated checks:** `npm test` runs all sixteen suites.
  - `npm run lint` parses every `.js` file **and every inline `<script>` block**.
    A page script that does not parse never runs, so the section it renders stays
    dead while every markup-based check still passes — `catalog.html` shipped a
    `money()` with an unterminated string and an empty catalog grid for exactly
    that reason. Keep inline page code parseable, not just well-formed HTML.
  - `npm run test:a11y` — static accessibility contract across all pages,
    including light-mode overrides for the accent palette.
  - **A standalone page is still a page.** `test:a11y` and `test:content` read
    every `.html` in the repository root, so a template that loads no
    `theme.css`, no footer and no menu is held to the same contrast and
    `rel="noopener noreferrer"` rules. `demo.html` reached `main` by direct push
    with a 2.54:1 checkmark on a white tier card and nine `rel="noopener"`
    links; run `npm test` before publishing any new page.
  - `npm run test:security` — flags inline-handler interpolation, unescaped
    `innerHTML` sinks, and hardcoded studio passcodes. Run it after touching any
    rendering code.
  - `npm run test:file-safety` — loads the real `file-transfer.js` scanner and
    checks a website ZIP is accepted while an executable, path traversal,
    encrypted archive, zip bomb and malformed archive are blocked. Run it after
    touching the shared scanner.
  - `npm run test:jobs` — drives the real `getOpenJobs()` / `getJobById()`
    against a fake SDK that returns `42501` for `public_profiles`; the job must
    still render and the client name must come from `get_client_record()`.
  - `npm run test:schema` — verifies every table/view/function the client
    reaches through PostgREST exists in `docs/marketplace-schema.sql`. Run it
    after adding a `.from(...)`, `.rpc(...)` or `/rest/v1/...` call, or after
    editing the schema. A missing object otherwise 404s only at runtime.
  - `npm run check:auth-email` — measures whether the auth mailer can accept a signup (reads `/auth/v1/settings`, sends one probe). It is the fastest way to tell custom SMTP from the built-in sender. Runbook: `docs/SETUP.md`, "Step 0".
  - `npm run e2e:live` — not part of `npm test` (it writes to the deployed project). Signs up or signs in a client and a freelancer, then drives job → proposal → hire → milestone → deliver → accept → complete → review → dispute → support ticket, plus the negative cases. Needs email confirmation off, or a working SMTP sender; see `docs/SETUP.md` "Step 0".
  - `npm run check:live` — not part of `npm test` (it needs the network). Probes
    the **deployed** project, using the URL and publishable key from
    `supabase-config.js` (or `SUPABASE_URL` / `SUPABASE_ANON_KEY`), for every
    object the client calls, and exits non-zero listing what is missing. Run it
    after deploying a schema change, and whenever a live page reports a missing
    table or function. `test:schema` only compares the client with the committed
    SQL: the live project was once missing `contact_messages`,
    `contract_milestones`, `admin_overview` and five RPCs while every test
    passed. `HTTP 401` on a table means it exists and RLS blocks `anon`, which
    is expected for `proposals` and `contracts`.
  - `npm run check:live-security` — opts in with `AUDIT_EMAIL` / `AUDIT_PASSWORD`
    and signs in to the deployed project as a disposable account to assert the
    rules only a signed-in member can violate: a client cannot set `role` to
    `admin` or flip `is_verified` on their own row, cannot post a notification
    into their own list, cannot save themselves as talent, cannot post a job in
    someone else's name, and can still create and delete their own job. PGRST
    gaps in `admin_profiles`, `admin_overview()` and `profiles.email` come back
    as warnings, because they degrade the owner dashboard rather than break a
    rule. This check found a live privilege escalation that every committed file
    and every static suite said was prevented — RLS allows a member to update
    their own profile row, so `role`, `email` and `is_verified` are guarded by
    `trg_protect_profile_fields`, and a project missing that trigger lets any
    client become an admin.
  - `npm run check:sql` — loads `docs/marketplace-schema.sql` into a disposable PostgreSQL 16
    database and drives the outbox, verification, timesheet,
    dispute and job-report rules: who may approve a badge, whether hours can be
    logged twice on one day, whether a stranded email claim comes back, whether
    a stranger can open or resolve a case, and whether a report queue is
    admin-only. Needs `npm i --no-save pg` and `DATABASE_URL`; CI provisions
    PostgreSQL 16. Without DATABASE_URL the script skips cleanly. Run it after
    touching a policy, trigger or RPC.
  - `npm run test:local` — runs `marketplace-local.js` in a sandbox and asserts
    it enforces the same access rules as the SQL policies (who may hire,
    withdraw, shortlist, list proposals, read a contract, change a job status,
    add / deliver / accept a milestone, complete a contract, write a review,
    and which status transitions are legal, plus the client → freelancer file
    transfer flow). Run it after editing the offline engine or the matching
    policies/RPCs in the schema.
  - `npm run test:voice` — loads the real `assets/js/voice-input.js` detector in
    a sandbox and drives 190 audio/transcript cases: quiet, clipped, choppy,
    short, empty, low-confidence, multilingual and good recordings, plus the
    transcript and language helpers. Run it after changing the detector or the
    chat voice flow.
  - `npm run test:payments` — loads the webhook's real HMAC verifier and
    asserts a signed body passes, a tampered body, wrong secret, malformed
    header and empty secret fail, the handler reads its secret from the
    environment, refuses to run without one, verifies before parsing, and no
    provider key is committed.
  - `npm run test:razorpay` — drives the test-mode handshake through the real
    order and webhook helpers: test/live key guard, automatic capture,
    public order shape, a signed Razorpay-shaped capture, the failure/refund/
    transfer mapping, and the page's test badge, dismiss and failure states.
  - `npm run test:social` — guards the daily Short pipeline: `social/daily.json`
    must be valid, dated, point at an https page on the site and carry a
    caption; `social/render.py` must preserve the `title` / `description` /
    `tags` the Apps Script owns; and `server.js` must honour the `PORT` that
    `.env.example` documents. See "Daily Social Short" below.
  - `npm run test:migration-status` — the inventory must be *consistent* with
    the repository: `applied` equals `supabase/migrations` exactly, every
    artifact is classified once, and `verified_at` postdates the newest shipped
    migration. Age alone only warns, because only a read of the live ledger can
    refresh it and the project is routinely paused; the seven-day refusal lives
    in `npm run sql:apply`, which generates SQL for production. Never "fix" this
    suite by editing `verified_at` — that falsifies the fact it protects.
  - `npm run test:content` — guards the trust and legal contract: a stat
    counter must print its real figure in the markup (a `0` there is what a
    crawler reads), `target="_blank"` links need `rel="noopener noreferrer"`
    (including the ones a script writes), the Terms and Privacy clauses must
    stay present, no page may claim payment protection the platform does not
    provide, private pages stay `noindex` and out of the sitemap, every page
    keeps one `<h1>` with no skipped level, and the portal keeps its
    `aria-live` / error state. It also resolves every `href="#id"` against an
    element on the page, resolves every `href="page.html#id"` against an element
    on the target page (the footer's `index.html#faq` named an anchor that was
    never written, on five pages), holds the main menu (and the compact legal
    menu) to its full item list, requires `aria-current="page"` on the active
    link, and fails a `noindex` page that canonicalises to a different URL.
    See `docs/SITE-AUDIT-2026-11.md` and `docs/SITE-AUDIT-2026-12.md`.
- **Core Checks:**
  - Agency pages: Service flip cards, portfolio filters, FAQ accordions, Formspree form submission, WhatsApp deep links.
  - Marketplace pages: Job search & filters (`jobs.html`), proposal submission & hiring (`job-details.html`), job creation (`post-job.html`), talent directory (`find-talent.html`), portal tabs (`marketplace-dashboard.html`), in-site file send/receive (`job-details.html`, `marketplace-dashboard.html` contract cards), resume upload/view (`auth.js` profile modal, `find-talent.html`, `job-details.html` proposal cards), guided chat tasks (`chat-widget.js` — profile, job, proposal, resume handoff).
  - Auth & Theme: Sign in/out modal, role switching, light/dark mode persistence in `localStorage`.

## Contract Milestones, Proposal Review & Reviews

The three steps between "hired" and "done". All of them are records, not money
movement: there is still no escrow and no payment processing.

- **Milestones** (`contract_milestones`, `window.GahonshDB.Milestones`). The
  freelancer marks a milestone `delivered`; the client marks it `accepted` or
  sends it back to `pending`. `accepted` is final, a new row is forced to
  `pending`, and rows freeze once the contract is no longer `active`.
  `validate_milestone_mutation()` owns those rules in SQL; the offline engine
  must mirror them and `npm run test:local` asserts it.
- **Contract completion.** `contracts.status` only moves `active` →
  `completed`, and only once a milestone is accepted, so "completed" always
  means the client checked something. Do not add a client-side shortcut, and do
  not treat "no open milestones" as satisfied when there are none at all: the
  portal requires at least one `accepted` row before it calls `complete_contract`.
- **Proposal review.** Shortlist / decline go through the
  `set_proposal_status()` RPC; withdraw is the freelancer's own update. Hiring
  stays in `accept_proposal_and_create_contract()`, the only path that creates
  a contract. Never let `set_proposal_status()` accept `accepted`.
- **Reviews.** One per party per `completed` contract. The INSERT policy checks
  the contract and derives the other party; `sync_review_contract()` derives
  `job_id`; a unique index on `(contract_id, reviewer_id)` keeps the public
  average honest. `worker_ratings` publishes the aggregate.
- **Portal loading.** `initDashboard()` renders a guest sign-in prompt, an
  error card with **Try again**, and runs the activity load through
  `withPortalTimeout()`. Keep the timeout: a PostgREST call that never settles
  must not leave the placeholder on screen. `npm run test:content` guards it.
- Migration for existing projects:
  `supabase/migrations/20261127000000_add_milestones_and_review_rules.sql`.

## Resume Uploads (PDF)

Freelancers attach a CV from the profile editor (`auth.js` → Edit Profile).
The file goes to the private `resumes` Storage bucket at
`<user id>/resume.pdf`; only metadata (`resume_name`, `resume_size_bytes`,
`resume_updated_at`) is stored on `profiles`, and `public_profiles` exposes
only the `has_resume` boolean; private resume metadata is returned by an
owner/client-authorized RPC. Clients view it from the Resume button in
`find-talent.html` and on proposal cards in `job-details.html`. Viewing needs a
signed-in user because the bucket is private; anonymous visitors get a sign-in
prompt. The offline engine keeps the bytes in IndexedDB under
`resume:<user id>`.

Keep `uploadResume` / `getResume` / `removeResume` in step between
`supabase-client.js` and `marketplace-local.js`, and run `npm run test:local`
after changing either. Existing Supabase projects need
`supabase/migrations/20261123000000_add_freelancer_resumes.sql`; fresh
installs get the bucket and columns from `docs/marketplace-schema.sql`.

## Payments, escrow and payout accounts

The marketplace still does not move money by itself. `docs/PAYMENTS-DECISION.md`
holds the provider comparison (Razorpay Route vs Stripe Connect vs record-only),
the verified fee facts and the recommendation. `docs/PAYMENTS-GO-LIVE.md` is the
ordered runbook and `docs/RAZORPAY-TEST-MODE.md` is the test-mode runbook. The
ledger, RLS, 2% server-side fee, HMAC webhook, Razorpay mapping, escrow state
machine, order function and test-mode checkout are built and tested; live money
still needs the owner's KYC and live keys, so no production payment is charged
and no payout is sent.

- **Only a verified event funds escrow.** `record_payment_event()` is
  `service_role` only; there is no `fund_escrow` RPC and no member or admin can
  execute it. `payment.captured` / `order.paid` move `none` -> `funded`, but
  only when the captured amount matches `contracts.agreed_amount`; a mismatch
  records the event, funds nothing and notifies both parties.
  `payment.authorized` records the event but does **not** fund, because an
  authorization is a hold, not a capture.
- **A refund or release is final only when the provider says processed.**
  `refund.processed` (or a refund entity whose status is `processed`) moves
  `funded` -> `refunded`; `refund.created` while pending and `refund.failed`
  change nothing. `transfer.processed` moves `funded` -> `released`;
  `transfer.failed`, `transfer.cancelled` and `transfer.reversed` change
  nothing. A partial refund records and notifies but leaves the contract
  `funded`. Every update is guarded on the current state, so a retry cannot
  double it.
- **One open checkout per contract is a database rule.** `reserve_payment_order()`
  inserts an `open` row in `payment_orders`; the partial unique index on
  `(contract_id) WHERE status = 'open'` is the lock. A concurrent order gets
  `NULL`, so a check-then-insert in the Edge Function is not enough. The webhook
  marks the row `paid`, a provider failure marks it `cancelled`, and a row older
  than 30 minutes is expired before the next insert.
- **The owner's release is gated.** `release_escrow()` requires an accepted
  milestone and a 10-character note; `refund_escrow()` requires the same note.
  Both refuse a contract that is not `funded`. The admin page exposes them from
  **Admin → Payments**; the portal shows the escrow state on the contract card.
- **No invented amount.** Only `escrow_state` has a `DEFAULT 'none'`. The
  amount, funded time and reference are written by the event; a migration leaves
  them `NULL`.
- **Payout accounts are owner-written.** `payout_accounts` maps a freelancer to
  a provider linked account. A member could redirect a payout if they could
  write `provider_account_id`, so only `set_payout_account()` (admin) writes;
  the freelancer reads their own row through RLS.
- **The browser never sends an amount.** `supabase/functions/create-payment-order`
  reads `contracts.agreed_amount`, converts to paise once, requires the caller
  to be the contract's client, and returns only the public key id and order id.
  Without `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` it answers `503`, and the
  portal hides **Fund escrow** unless the health check says `enabled: true`. The
  check also probes `payment_orders` and `contracts.escrow_state`, so an
  un-migrated project stays disabled instead of opening a checkout that fails
  after the payment window appears.
- **Test mode is explicit.** `RAZORPAY_MODE` defaults to `test`; a `rzp_test_`
  key is refused in live mode and a `rzp_live_` key is refused in test mode. The
  order body sends `payment: { capture: 'automatic' }`, because an authorization is a hold and
  must not fund escrow. A test-mode deployment labels the checkout `TEST MODE`.
- **A failed checkout frees the slot.** `payment.failed` cancels the open
  `payment_orders` row, so a retry does not wait 30 minutes. It never touches the
  escrow.
- **The page waits for the webhook.** A checkout success is not a funded
  escrow. The portal polls its own contract for up to 45 seconds, says
  "confirming", and re-enables the button on dismiss or failure.
- **Test coverage.** `npm run test:payments` covers the signature, event and
  order helpers; `npm run test:razorpay` covers the order -> checkout -> signed
  webhook handshake and the page states; `npm run check:sql` covers the escrow
  and reservation transitions.
- **Native Razorpay shape is mapped in one place.**
  `supabase/functions/payment-webhook/razorpay.mjs` reads
  `X-Razorpay-Signature`, takes the event id from `X-Razorpay-Event-Id` and the
  type from the body's `event` field, and reads `notes.contract_id` from the
  payment, order, refund or transfer entity. `npm run test:payments` pins the
  mapping with a real signature over a Razorpay-shaped body.
- **No claim without a feature.** `npm run test:content` allows the word
  "escrow" only while the schema implements it, and still fails "escrow
  protection", "payment protection", "payment verified" and "money-back
  guarantee". A milestone is a written checklist; "funded" describes escrow
  money a webhook confirmed, never a milestone.
- **Keep the two engines in step.** Escrow and payouts are server-only: the
  offline engine has no `Payments` escrow methods, and the portal hides the Fund
  button offline. `npm run check:sql` covers every transition and refusal.

## Verification and Hourly Timesheets

Two records back the promises the marketplace makes: a verified badge and a
record of hourly work. Neither moves money.

- **Verification.** A member asks from the profile editor
  (`auth.js` → `renderVerificationState()`), choosing a method — video call,
  business documents, portfolio review or client reference — and an optional
  reference. The row starts `pending`; `decide_verification()` (admin only,
  `admin.html` → Verification tab) approves or declines with a required reason,
  flips `profiles.is_verified` on approval, and notifies the member. Only the
  kind of evidence and a short reference are stored: never an ID number, scan or
  image. One open request per member. A member can withdraw their own open
  request and cannot approve themselves — the trigger enforces it, not just the
  UI.
- **Timesheets.** On an hourly contract (`jobs.job_type = 'hourly'`) the
  portal shows an hours panel under the milestone panel. The freelancer logs one
  row per worked day (`work_date`, `hours`, optional note); the client approves
  or rejects it. `validate_timesheet_mutation()` refuses a fixed-price contract,
  a non-freelancer author, a future date, a second entry for the same day, and
  any edit to the hours after submission. Approved hours cannot be withdrawn.
- **The panel says what it is.** Hours are a record the client signs off, not a
  bill: the panel states this, and no money moves through the table. Do not
  relabel it as a payment, invoice or escrow without a real provider behind it.
- **Success score.** `worker_ratings` is a trigger-maintained table; `success_score` is 60% completion rate plus
  40% rating, shown beside the stars by `marketplace-trust.js`. It is `NULL`,
  never `0`, for a member with no finished work and no reviews.
- **Keep the two engines in step.** `Verification` and `Timesheets` exist in
  both `supabase-client.js` and `marketplace-local.js` with the same rules.
  Run `npm run test:local` and `npm run check:sql` after changing either, and
  add new tables to the `_reset()` list in `marketplace-local.js`.
- **Deployment.** Existing projects need
  `supabase/migrations/20261202000000_add_verification_and_timesheets.sql`;
  fresh installs get the objects from section 14 of
  `docs/marketplace-schema.sql`. Without it the editor, the admin queue and the
  hours panel each show a setup message instead of failing silently.

## Chat Assistant (guided tasks)

`chat-widget.js` answers questions from a curated knowledge base and can run
real tasks step by step: **post a job** (client), **build/update a profile**
(worker or client), **upload a resume** (worker) and **submit a proposal**
(worker). It calls the same `GahonshDB` services as the page forms, so RLS and
the offline fallback still apply. Every write is gated on sign-in and role; the
bot opens the normal auth modal and offers a **Continue** action. User input is
escaped before it reaches the chat log.

The task state lives in memory (`task` in the IIFE); it is deliberately not
persisted. Chat history is stored in `localStorage`. The chat panel uses
`z-index: 99998` so the auth and profile modals (`99999`) always sit above it.

Keep the knowledge-base action intents (`buildProfileBot`, `postJobBot`,
`proposalBot`, `uploadResumeBot`, `botHelp`) and the task step definitions in
step when a service field changes. See `docs/CHAT-ASSISTANT.md` for the
capability table, commands, safety rules and browser test steps.

## Chat Assistant (site-wide)

`chat-widget.js` is the assistant loaded on every page. It answers from a
curated knowledge base, runs guided tasks through `GahonshDB`, and audits a
saved profile or job post with a deterministic score. There is no LLM call and
no API key; keep it that way.

- **Audit engine.** `auditProfile()` and `auditJob()` return
  `{ score, items }` with `ok` / `warn` / `missing` states and both English and
  Hindi copy. `renderAudit()` escapes every value. The profile weights are
  name 10, title 20, location 10, skills 20, hourly rate 15, bio 15, resume 10
  (client: name 20, title 25, location 15, about 40); the job weights are title
  15, category 5, scope 30, budget 15, duration 10, experience 10, skills 15.
- **Guided fixes.** `startProfileFix()` / `startJobFix()` ask only the gaps,
  reuse `profileSteps()` / `jobSteps()`, save through
  `Profiles.updateMyProfile()` / `Jobs.updateJob()`, then re-audit. The job
  picker accepts a number, title, UUID, `job-*` or `demo-job-*` ID.
- **Auth changes clear private state.** `clearPrivateChat()` clears the log and
  `gc_hist`, resets the task, picker and quote flow, and bumps `chatEpoch`.
  Async reads/writes compare the epoch (and the task object) before rendering,
  so a late response cannot show the previous account's data. Do not remove
  these guards when adding a new async flow.
- **Bilingual.** `norm()` preserves Unicode combining marks (`\p{M}`), so
  Devanagari keywords such as `प्रोफाइल` match. Keep that behaviour.
- **Routing keywords decide which task runs.** A bare `mera profile` or
  `my profile` in the wizard's keyword list swallowed every "is my profile set
  up?" question into the six-step form. Status phrasings belong to
  `profileAudit` / `jobAudit`, edit phrasings to `buildProfileBot` /
  `postJobBot`, and a two-word phrase scores 5, so a longer phrase wins. Add a
  case to `npm run test:chat` for any new phrasing.
- **A pasted brief is parsed, not answered as a price question.**
  `looksLikeJobBrief()` runs after the privacy guard and before keyword routing,
  because "Full-Stack Web Development" used to match the website price card.
  `parseJobBrief()` extracts title, category, scope, pricing model, budget,
  duration, experience and skills locally (no LLM, no key). A platform minimum
  such as "USD $20" is never copied into the budget. `startTask('job', { seed,
  smart: true })` skips only values that pass the normal step parser, then
  asks the gaps and still requires **Confirm** before `Jobs.createJob()`. The
  paperclip reads TXT/MD/CSV/JSON locally; other files are held and uploaded
  through `Files.upload({ jobId, scope: 'job' })` after the job exists. Every
  attachment goes through the shared `GahonshFileTransfer.scanFile()` browser
  safety scan first; scripts/executables and a failed scan are refused. Keep
  the parser and `npm run test:chat` in step when a job field changes.
- **Voice input is browser-only and reviewed.** The mic button lazily loads
  `assets/js/voice-input.js?v=2`, records through `getUserMedia`, measures the
  stream with `AnalyserNode`, and asks the browser's own `SpeechRecognition`
  service for text. No audio is uploaded to GAHONSH or stored, and there is no
  speech API key. The detector flags quiet, clipped, choppy, short, empty and
  low-confidence takes. A good/fair take is placed in the message box; a poor
  take is shown with **Use text** but never fills or sends the box. Nothing is
  auto-sent: the member reviews the text and presses **Send**. A take stops at
  **15 seconds** (`MAX_RECORD_MS`), and four seconds of silence after speech
  ends it early; keep the countdown and `npm run test:voice` in step. Keep every
  rendered value behind `escapeHtml()`/`textContent`, keep the language select
  (`gc_voice_lang`), and add a `npm run test:voice` case for every new detector
  rule. Firefox without `SpeechRecognition` must fall back to typing.
- **Self-only reads.** The audits use `Profiles.getMyProfile()` and
  `Jobs.getMyJobs()`; no message text may become a user id or a lookup.
  `asksAboutSomeoneElse()` refuses a question about another member before
  intent routing. `npm run test:chat` fails if the widget reaches
  `getProfileById`, `public_profiles` or `from('profiles')`.
- **Every step offers three buttons.** Continue (accept what is there), Skip
  (leave it), Cancel (stop). A required-empty field in a create flow shows
  Continue and Cancel only, because Skip could never save.
- **Security.** User and DB values must stay behind `escapeHtml()` or
  `textContent`; `npm run test:security` scans this file. Never put an
  interpolated value into an inline handler.
- **Docs/tests.** See `docs/CHAT-ASSISTANT.md` and the chat section of
  `docs/BUG_REPORT.md`. `npm run test:chat` loads the real keyword table and
  scorer and asserts routing, the privacy guard and the step buttons; browser
  flows use the demo accounts and `demo-job-1`.

## Support Tickets and the Payment Record

Two record layers, neither of which moves money.

- **Support tickets** (`support_tickets`, `support_messages`, `GahonshDB.Support`).
  A member opens a private thread from the portal's **Support** tab; the owner
  answers from `admin.html` → **Support**. Writes go through
  `open_support_ticket()`, `reply_support_ticket()` and
  `close_support_ticket()`, never a raw table write, so a member cannot post as
  staff (`is_staff` is derived from `is_admin()`, not from the caller) and
  cannot read another member's thread. A staff reply sets `answered` and
  notifies the member; a member reply reopens it; `closed` refuses new replies.
- **Payment ledger** (`payment_transactions`, `payment_events`,
  `GahonshDB.Payments`). This records a payment that happened **outside** the
  platform. The owner enters it from `admin.html` → **Payments**; the parties
  come from the contract, never from the caller, and the 2% fee is computed by
  `platform_fee()` on the server, so a browser cannot record a smaller fee.
  It is separate from the escrow state machine below. Do not relabel the tab,
  or a page, as payment collection until a provider is connected.
- **Escrow and payout proof.** `contracts.escrow_state` moves only through the
  verified webhook or the owner: `none → funded → released/refunded`.
  `contracts.payout_state` is a **separate** record: `release_escrow()` sets
  `pending`, a provider `transfer.processed` event or `confirm_payout()`
  (owner-only, reference + note) sets `paid`, and a failed transfer sets
  `failed`. A released contract is an approved payout, not proof that money
  reached a bank account; the portal must never render "paid" from
  `escrow_state` alone. `admin_payment_issues()` is the reconciliation queue,
  and `admin.html` → **Payments** shows it as **Payment health**. See
  `docs/PAYMENT-READINESS-AUDIT-2026-12-05.md` before changing any payment path.
- **A capture can arrive without order notes.** `record_payment_event()`
  resolves the contract from `payment_orders.provider_order_id` when the
  provider payload omits `notes.contract_id`, and refuses a non-INR capture.
  Keep both guards: without them a real payment can be recorded while the
  contract stays `none`.
- **Webhook** (`supabase/functions/payment-webhook`). Verifies HMAC-SHA256
  against `PAYMENT_WEBHOOK_SECRET`, then calls `record_payment_event()`, which
  is `service_role` only and idempotent on `(provider, event_id)`. Without the
  secret the function answers 503. It stores the raw event; it does not mark a
  contract paid.
- **Never add a provider key to the repo.** The webhook secret lives in the Edge
  Function environment; `npm run test:payments` fails on a key-shaped string.

## Notifications and the proposal alert

- **In-app notifications are the record.** A proposal writes a `notifications`
  row for the client in both engines (trigger on Supabase, `pushNotification()`
  offline). The portal tab is not enough on its own: `notification-bell.js`
  puts a 48 px bell with the unread count on every page that loads the chat, so
  the count is visible without opening the portal. Keep the two in step.
- **The bell must bail out of the studio preview**
  (`window.__GAHONSH_STUDIO_PREVIEW__`) and must never interpolate a value into
  `innerHTML`; it writes text nodes.
- **Email is the studio Formspree form.** There is no mail server, so
  `GahonshAlerts.proposalSubmitted()` posts the project title, bid, delivery
  time and job link to the studio inbox. Never add a member's email, phone or
  resume to that payload, keep the call fire-and-forget, and raise it from
  every proposal path. Automatic email to the client needs a mail provider and
  must not be advertised before one exists.
- **A trigger that notifies several rows in one statement must de-duplicate in
  memory.** The rows it inserts are not visible to a later query in the same
  statement, so a `NOT EXISTS (SELECT ... FROM notifications)` guard inside a
  `FOR` loop cannot see the notification the previous iteration wrote.
  `notify_job_alerts()` keeps a `UUID[]` of members already notified; without
  it, two matching saved searches produced two notifications for one job.
- **A page that loads the chat loads the bell.** `npm run test:chat` fails if a
  page has one without the other, or loads the bell twice.

## Daily Social Short (`social/`)

`social/daily.json` is the manifest the Google Apps Script reads at 08:30 IST to
publish the day's post. It carries the video (`video_url`), `date`,
`duration_seconds`, `updated`, and the caption (`title`, `description`, `tags`).

- **Two writers, one file.** The Apps Script (via the `gahonsh-social-api`
  repository) writes the caption and points `video_url` at
  `.../gahonsh-social-api/media/...`. `.github/workflows/daily-video.yml` runs
  `social/render.py`, which renders `social/media/short-<date>.mp4` and rewrites
  the manifest. A renderer must **preserve the caption fields it does not own**:
  `render.py` merges `title` / `description` / `tags` from the manifest already
  on disk. It used to replace the whole object, so a render-and-merge silently
  left the next post with no caption.
- **The post is not sent from this repository.** No Facebook, Instagram or
  LinkedIn token lives here, and none should. Those credentials belong in the
  Apps Script project (script.google.com) and Meta's dashboard. A "token
  expired" failure is fixed there, not in the site; `npm run test:social` only
  checks the manifest this repository ships.
- **Check it.** `npm run test:social` asserts the manifest is valid, dated,
  points at an https page on the site and carries a caption.

## Daily Maintenance Automation

A cron automation ("Gahonsh Site — Daily Bug Hunt, Fix, Merge & Report", 02:30
Asia/Kolkata) runs one cycle a day against this repository: it runs the suites,
probes the pages the way a visitor meets them, fixes one reproducible defect,
adds a regression guard, merges the fix to `main`, and emails the owner a
report. The next run repeats the cycle.

What that means for a contributor:

- **`main` can move without a human.** Read the audit file for the month
  (`docs/SITE-AUDIT-YYYY-MM.md`) before assuming the tree is what you left.
- **The gate is the test suite.** The automation merges only when `npm test`,
  `npm run lint` and `npm run build` pass and the diff carries no `.sql` file,
  no `supabase-config.js` and no secret. A failing suite leaves the pull request
  open instead.
- **It never touches the live database.** No migration, no `sql:apply`, no
  signed-in probe. The deployment stays paused until the owner runs
  `docs/SETUP.md` by hand.
- **Every fix ships with a guard.** If you see a new case in `scripts/check-*.mjs`
  that reproduces a bug you have never seen, that is where it came from.

The prompt lives in the automation record, not in the repository, so editing the
run's behaviour means updating the automation itself.

### Only a pull request reaches `main`

`main` is the deployed site, so a commit that lands there without a PR ships with
no suite run, no review and no audit entry. Two `media:` commits did exactly that
on 2026-12-03, between a merged PR and the next Pages build, from a token outside
this repository's workflows.

- A workflow must never `git push` to the deployed branch. `npm run test:security`
  fails on one; publish through a PR (`gh pr create`) instead, the way
  `daily-video.yml` does. `npm run test:social` pins the Daily Short's publish
  path itself (PR created, only the date branch pushed, nothing pushed to
  `main`), because `test:security` only greps for the push line.
- **Never rewrite a guard to match a broken implementation.** A 2026-12-31 web
  edit switched the Shorts workflow to `git push origin HEAD:main` and rewrote
  `tests/daily-short-idempotency.test.mjs` to assert it, leaving `npm test` red
  on `main` and the test blessing the bug. Fix the code the guard describes, or
  say in the PR why the rule itself is wrong.
- If an outside token can still push, close it with a ruleset: Settings → Rules →
  New branch ruleset → target `main` → *Require a pull request before merging* →
  tick *Include administrators*. The API token used by the automations has no
  administration scope, so this step needs the owner.
- When a direct push does land, the next daily run reports it in the email
  instead of pretending the tree is clean.

## Owner Studio Editor (local only)

`dashboard.html` is a private visual editor served by `server.js`. Its write
APIs (`/api/save-page`, `/api/upload-file`, `/api/pages-list`) require the
`STUDIO_PASS` passcode, sent as the `x-studio-pass` header and checked in
constant time. The passcode is never stored in the page or committed: the page
verifies it against `/api/verify` and keeps it in `sessionStorage` for the tab.
If `STUDIO_PASS` is unset the server generates a random one and prints it on
startup. Never reintroduce a hardcoded passcode — `npm run test:security`
fails the build if one appears.

**Login.** There is no username/password pair and no default passcode. Start
the server with a passcode of your choice (`STUDIO_PASS=yourpass npm run dev`)
or read the random one it prints, then open
`http://localhost:3000/dashboard.html` and enter it. The dashboard only works
while `server.js` is running; on GitHub Pages it has no write API.

**Save model.** The editor fetches the page and previews it in an iframe with
`window.__GAHONSH_STUDIO_PREVIEW__` set before the page's own scripts run.
Every script that injects DOM at runtime (`script.js`, `auth.js`,
`chat-widget.js`, `marketplace-trust.js`) must bail out when that flag is set,
otherwise the injected widget is captured by `cleanForSave()` and baked into
the page. `cleanForSave()` also strips editor helpers, scroll-reveal classes
and the `light-mode` class before serializing, and the preview iframe is
recreated on each render so a re-render gets a fresh JS realm.

**Card templates.** The *add card* action injects markup into the edited page,
so each template must use that page's own classes. `services.html` styles
`.flip-card` / `.flip-front` / `.flip-back` inside `.services-flip-grid`;
`portfolio.html` styles `.project-card` and titles cards with
`<p class="project-name">` (a heading there would skip a level in the outline).
`pricing.html` uses `.pricing-card` with an `<h3>`.

**Save vs publish.** `/api/save-page` writes `.html`/`.htm` to the repo root
only, and `/api/upload-file` is limited to `images`, `assets/projects`,
`assets/media` and `assets/files`. A save updates the local file the server is
serving; it does **not** publish to GitHub Pages. To publish, commit and push
`main`. The UI labels say this — do not restore the old "LIVE" wording.

## Legal Pages & Public Claims

`terms.html` and `privacy-policy.html` are the contract with clients and
freelancers, so they change with the product, not after it.

- **Do not claim a feature the code does not have.** There is no escrow, no
  payment processing and no automated identity check. The platform records the
  amount and milestones agreed; money moves directly between client and
  freelancer. `npm run test:content` fails the build if a page says
  "payment verified", "escrow", "payment protection" or "money-back guarantee".
- **Name the processors.** The Privacy Policy lists GitHub Pages, Supabase,
  Formspree, cdnjs (Cloudflare), Google Fonts and WhatsApp (Meta). Add a new
  provider there in the same change that adds it to a page.
- **Keep the two pages in step.** A new fee, refund rule, retention period or
  dispute step belongs in the numbered clauses *and* in the `.page-info`
  summary that crawlers read.
- **Open items are tracked.** `docs/SITE-AUDIT-2026-11.md` records what is
  fixed, what is still missing (escrow, KYC, saved jobs, notifications,
  multi-currency) and which policy numbers the owner must confirm.

## Deployed Project vs Committed Schema

`supabase-config.js` points at the production project
`https://evdpmombgymthzqegqwr.supabase.co`. Never point `GAHONSH_PRODUCTION_URL`
at a placeholder such as `*.invalid`, even for local demos: `isSupabaseConfigured()`
compares the value with the constant, so the whole live site silently runs on
the per-browser engine and every real account becomes invisible. To exercise
the offline engine locally, keep the real URL and let the existing
network-failure fallback do the work.

A reachable project can drift from the committed SQL. Re-running
`docs/marketplace-schema.sql` is the repair path, but `CREATE TABLE IF NOT
EXISTS` never adds a column to an existing table, so a table that lost columns
needs the `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` block near the top of the
profiles section (that is how `email`, `phone_number` and the availability
columns come back). Everything in that file must stay idempotent and rerunnable:
guarded enums, `IF NOT EXISTS` tables and indexes, `DROP POLICY IF EXISTS`
before each `CREATE POLICY`, `CREATE OR REPLACE FUNCTION`. The Supabase SQL
editor runs the script as one transaction, so one failing statement rolls the
whole repair back — a missing column in a view definition breaks the entire
file. Check with `npm run check:live` and `npm run check:live-security` after
applying it.

## Automatic Email (notification outbox)

Every in-app notification is also queued as an email. The browser never sends
mail and never holds a key.

```
notifications INSERT -> trigger -> email_outbox (queued)
pg_cron (1 min) -> supabase/functions/send-email -> Resend -> sent
```

- **No key in the repo.** `RESEND_API_KEY` lives only in the Edge Function's
  environment. Never put it in `supabase-config.js`, a page, or a migration;
  `npm run test:email` fails on a key-shaped string or an `email_outbox` query
  in a browser script.
- **Service-role only.** `email_outbox` has RLS on and no policy, and no grant
  to `anon`/`authenticated`. The function reads it through
  `claim_email_batch()` / `settle_email()`, which use `FOR UPDATE SKIP LOCKED`
  so two runs cannot double-send.
- **Never block the notification.** The trigger's body is wrapped so any error
  is swallowed. A member who has no address on file still gets the in-app row.
- **Consent is a column, not a checkbox in the UI alone.** The gate is
  `profiles.email_notifications`; the editor sends it only when it changed, so a
  project that has not run the migration still saves the rest of the profile.
  `getMyProfile()` reads three select tiers (full, resume, base) for the same
  reason, and `public_profiles` must never expose the flag.
- **Setup is documented, not assumed.** `docs/SETUP.md` "Step 4" lists the
  deploy, the secrets and the Vault entries. Without them rows stay `queued`
  and nothing pretends to have been sent.
- **A half-migrated project loses the whole profile editor.** If the company
  columns exist but `GRANT SELECT (email_notifications)` does not, PostgREST
  answers `42501 permission denied for table profiles`, not `42703`, and the
  generic wording used to bypass the fallback. `getMyProfile()` and
  `updateMyProfile()` keep a company-without-email tier, and
  `isResumeSchemaGap()` recognises that wording. Do not remove either; a
  profile save must work before the owner applies the grant migration.

## Lead Files (`docs/leads/`)

`clients.csv` and `freelancers.csv` hold 100 public client posts and 100 public
freelancer profiles. They are **generated**, never hand-edited:
`npm run leads:refresh` rebuilds them, `npm run test:leads` validates them.

- **Every row carries the public URL it came from** and a `verification` value
  that says only how it was seen (`listing_page_fetched`, `api_record`,
  `profile_page_fetched`).
- **No contact data.** No email, phone or private address is read or written;
  the check fails on an address-shaped string.
- **No invented names.** When a marketplace hides the buyer, the row says
  `Not published` and keeps the post URL. `client_basis` / `name_basis` record
  what the source actually published.
- **Do not add a source that needs a login.** The build must run with no
  credentials beyond an optional `GITHUB_TOKEN` for rate limits.
- **Refresh before a campaign.** Posts close and profiles go quiet; anything
  older than about 30 days is stale. See `docs/leads/README.md`.

## Security Notes

- **A private table embedded in a public read fails the whole row.** PostgREST
  answers `42501` for the embed, not an empty list, so every anonymous visitor
  saw "Project unavailable" on a job the feed was listing as open.
  `Jobs.getJobById()` reads the job row, resolves the client through
  `attachClientProfiles()`, and fetches `job_attachments` in a separate query; a
  refused attachment read becomes an empty list. Do not put a private table
  back inside a public `.select()`, and keep the `test:schema` guard that names
  this case.
- **A page that cannot load a conversation must not show its composer.** In
  `messages.html`, a link or an error means there is nothing to send to; only a
  loaded, empty thread shows the form. `test:content` rule 15 guards it.

- **The owner media list is `public.media_library`, not localStorage.** It is
  admin-only for reads and writes, stores a URL plus an optional caption, and
  keeps the offline copy under `gahonsh_mkt_v1_media_library`. The Super Agent
  console must load `supabase-client.js` before `assets/js/super-agent.js`; a
  page that mentions `GahonshDB` without the client is a silent dead page and
  `npm run test:content` fails it.
- **The owner gate reads `Profiles.getMyProfile()`, not `Auth.getMyProfile()`.**
  Neither engine puts `getMyProfile` on `Auth`; calling it returns `null` through
  the wrapped helper, so every owner looked like a freelancer. On success the
  `#gateCard` must be hidden before `#console` is shown, or the sign-in notice
  stays above the command box.
- **File safety is a browser scan, not a server antivirus.** `file-transfer.js`
  scans content locally before upload and again before download. Do not
  reintroduce the retired external `scanFile` endpoint: it was credit-limited,
  the table has no verdict columns, and the download path stalled waiting for
  a `clean` status. The boundary and the optional ClamAV/VirusTotal design are
  documented in `docs/FILE-SAFETY.md`.
- **An upload row must carry the verdict the panel gates on.** The shared panel
  only enables Download for `scan_status === 'clean'`, so `marketplace-local.js`
  records `scan_status: 'clean'`, `scan_engine: 'Browser scan'` (never the
  ClamAV wording) and `storage_provider: 'local'`; a row with no verdict stays
  locked forever because no offline scanner will ever fill it in.
- The private `job-attachments` bucket keeps a 25 MB object limit and a MIME
  allow-list in `docs/marketplace-schema.sql` and
  `supabase/migrations/20261126000000_harden_file_transfers.sql`. Keep the
  browser extension list and the bucket allow-list in step.
- `file_transfers` verdict columns are server-only: `authenticated` has no
  `UPDATE`, a new row must be `pending`, and its `storage_path` must start with
  its own `job_id`. Storage reads require a clean verdict *and* a path inside
  the row's project folder, so a row cannot authorize another project's object.
  The insert policy also requires `scan_engine IS NULL`, so the upload payload
  must send `scan_engine: null` — a label such as `not_scanned` is a verdict the
  scanner did not write, and the policy rejects the whole row.
- User- and DB-supplied values must never reach `innerHTML` unescaped. Escape
  with `escapeHtml()`/`escHtml()`, or set the value with `textContent`.
- Never place interpolated values inside inline `onclick`/`onchange`
  attributes — HTML entity decoding happens before the JS parser, so escaping
  is not enough. Use `data-*` attributes with event delegation instead.
- Numeric fields (budgets, bids, amounts) must be coerced with `Number(...)`
  before interpolation; PostgREST returns them as strings.
- Profile privacy is documented in `docs/SECURITY.md`: public reads use
  `public_profiles`, the private `profiles` table grants only safe columns,
  email is admin-only through `admin_profiles`, and `updateMyProfile()` is
  allow-listed and scoped to `auth.uid()`. Never grant `email`/`phone_number`
  to `anon` or `authenticated`, and never accept an `id` in a profile update.
- Profile visibility is one rule in two engines: `Profiles.setProfileVisibility()`
  must exist beside `set_my_profile_visibility()`, and the offline
  `getPublicFreelancers()` must apply the `public_profiles` predicate (signed
  out: Public only; signed in: Public + Members-only; Private: owner alone).
  `auth.js` saves the profile and then calls it in the same `try`, so a missing
  offline method reports a failed save after the row was already written.


## Enquiry Delivery

`contact.html` and the chat assistant's quote flow deliver an enquiry twice:
first to `contact_messages` (the owner dashboard), then to the Formspree
endpoint. The second call is not decoration — the live project was missing the
table, so every enquiry was lost while the form showed a polite error. Keep
both paths: the dashboard write is the record, the email is the safety net.
The success copy must match the path that succeeded (the chat reports which
one). Never hardcode the Supabase URL or publishable key outside
`supabase-config.js`; `npm run test:security` fails the build if one appears
elsewhere (a stale key in `chat-widget.js` was answering 401).

## External Services & Endpoints

- **Supabase Cloud:** Client-side integration via `supabase-client.js` & `auth.js`
- **Formspree Endpoint:** `https://formspree.io/f/xzdqnoez` (enquiry fallback)
- **WhatsApp Support:** `+91 88251 83628` (`wa.me/918825183628`)
- **Official Email:** `gahonsh@gmail.com`
- **Google Maps Embed:** `https://maps.app.goo.gl/bPxXtFfKWn3NzwhJ7`
- **Font Awesome:** Version 6.4.0 via cdnjs

See [ARCHITECTURE.md](ARCHITECTURE.md), [docs/SETUP.md](docs/SETUP.md), and [docs/DATABASE.md](docs/DATABASE.md) for full technical references.
