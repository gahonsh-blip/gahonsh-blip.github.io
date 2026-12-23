# Bug Fix Report

Date: 2026-11-16
Scope: full repository audit of `gahonsh-blip.github.io` (vanilla HTML/CSS/JS +
Supabase marketplace, hosted on GitHub Pages) with fixes, plus the local
Owner Studio preview server (`server.js`).

Method: static audit of every page, stylesheet and script; a runtime sweep of
all pages in headless Chromium (console errors, warnings, failed requests,
4xx/5xx responses); `npm run test:a11y`; and a new dependency-free security
regression check `npm run test:security`.

## Summary

| # | Severity | Area | Bug | Status |
|---|----------|------|-----|--------|
| 1 | High | Stored XSS | `job-details.html` rendered unescaped DB/user values | Fixed |
| 2 | High | XSS | `auth.js` `showToast()` interpolated text into `innerHTML` | Fixed |
| 3 | High | Auth | Owner Studio guarded by a hardcoded passcode in the page | Fixed |
| 4 | High | Auth | `server.js` write APIs had no authentication at all | Fixed |
| 5 | Medium | XSS | `admin.html` row ids interpolated into inline `onclick` | Fixed |
| 6 | Medium | XSS | `dashboard.html` file names / URLs interpolated into `innerHTML` | Fixed |
| 7 | Medium | XSS | Numeric money fields used raw in `innerHTML` (4 pages) | Fixed |
| 8 | Low | SEO/content | `portfolio.html` had no `.page-info` crawlable section | Fixed |
| 9 | Low | Layout/CLS | `thank-you.html` logo `<img>` had no width/height | Fixed |
| 10 | Low | Console | `dashboard.html` preview iframe logged a sandbox warning | Fixed |
| 11 | Low | Privacy | `contact.html` Maps embed lacked `referrerpolicy` | Fixed |
| 12 | Medium | CSS cascade | 5 marketplace pages loaded `theme.css` before their inline `<style>`, inverting the documented cascade order | Fixed |
| 13 | Info | A11y | `dashboard.html` heading order skips `h1` → `h3` | Not a bug (private page) |
| 14 | High | Database | `contact_messages` table was missing from the committed schema, so every contact-form and chat-lead submission 404'd | Fixed |
| 15 | High | Database | `admin_overview()` RPC was missing, so the admin dashboard KPIs failed to load | Fixed |
| 16 | High | Database | `provision_admin_user()` could never promote the first owner — the immutability trigger rejected its own write, so `admin.html` was unreachable | Fixed |
| 17 | Low | Docs | `docs/DATABASE.md` documented a `reviews` table that the schema never created | Fixed |

## 1. Stored XSS in the job marketplace (High)

`post-job.html` accepts free-typed `required_skills` and a free-typed
description, stores them, and `job-details.html` renders them through
`assets/js/job-details-flow.js`. Several of those sinks used `innerHTML`
without escaping, so a job posted with a skill such as
`<img src=x onerror=alert(document.cookie)>` would execute for every visitor
who opened that job — a classic stored XSS in a multi-user marketplace.

Fixed by escaping every DB/user value that reaches `innerHTML`:
skills cloud, category/experience/duration badges, contract status, proposal
status, and the server error message. Budget and bid amounts are now coerced
with `Number(...)` before interpolation. The per-row hire button was moved
from an inline `onclick="hireFreelancer('${p.id}')"` to a
`data-proposal-id` attribute read by one delegated click listener, because a
value placed inside an inline handler is decoded from HTML *before* the JS
parser sees it — escaping alone cannot make it safe.

## 2. `showToast()` innerHTML sink (High)

`auth.js` built its toast as
`toast.innerHTML = '… <span>${message}</span>'`. `message` can be a server
error or an email the user typed. It now creates the icon and a `<span>`,
sets the span with `textContent`, and appends both, so no value is ever parsed
as markup.

## 3. Hardcoded editor passcode (High)

`dashboard.html` guarded the whole Owner Studio editor with
`const AUTH_PASS = "8825";`, and the login input even displayed
`placeholder="… (Default: 8825)"`. The file is published to GitHub Pages, so
the passcode was public to anyone who read the page source, and it also
unlocked the write APIs.

Fixed by removing the constant and the hint. The page now posts the entered
passcode to a new `/api/verify` endpoint and stores the verified value only in
`sessionStorage` for the tab. The passcode itself lives in the server
environment (`STUDIO_PASS`); see `.env.example`. Locking the editor clears
both `owner_auth` and the stored passcode.

## 4. Unauthenticated write APIs (High)

`server.js` exposed `POST /api/save-page`, `POST /api/upload-file` and
`GET /api/pages-list`, all of which write to (or read) the working tree with
no authentication. Anyone able to reach the preview server could overwrite any
allowed file or upload arbitrary content.

Fixed by adding `requireStudioAuth`, a constant-time passcode check
(`crypto.timingSafeEqual`) on all three routes plus the new `/api/verify`.
When `STUDIO_PASS` is unset the server generates a random passcode at startup
and prints it, so no secret is ever committed. Static file serving stays
public, as a preview server should be.

## 5. Inline handlers in the admin console (Medium)

`admin.html` rendered table rows with
`onclick="toggleVerify('${esc(p.id)}', …)"`. HTML-escaping the id is not
sufficient inside an inline handler, because the browser decodes entities
before the JS parser runs. Rows now carry
`data-action` / `data-id` / `data-value` attributes and a single delegated
listener on `#tableArea` dispatches to the three action functions.

## 6. `dashboard.html` innerHTML sinks (Medium)

The file-upload status line and the link-label editor interpolated
`file.name`, the returned upload URL, the formatted size and the operator's
link text straight into `innerHTML`. A file named `<img src=x onerror=…>`
would execute. All four now pass through a small local `escHtml()` helper.

## 7. Unescaped numeric money fields (Medium)

`job-details-flow.js`, `jobs.html` and `marketplace-dashboard.html`
interpolated `bid_amount`, `agreed_amount` and the budget fields directly.
These are numeric in the schema, but PostgREST returns them as strings, and a
string is a string until coerced. All are now wrapped in `Number(...) || 0`.

## 8. Missing crawlable content on the portfolio page (Low)

The repository contract requires every indexable page to carry a `.page-info`
section with 500+ words of static body copy, because non-JS crawlers only see
raw HTML. `portfolio.html` was the one indexable page without it. A section
with headings, paragraphs and internal links was added, and the heading
outline still passes (`h1` count 1, no skipped levels).

## 9. Missing image dimensions (Low)

`thank-you.html`'s logo `<img>` had no `width`/`height`, so the browser had to
reflow once the image loaded — a layout-shift (CLS) source. Explicit
`width="100" height="100"` were added to match the CSS box.

## 10. Preview iframe sandbox warning (Low)

`dashboard.html`'s editor iframe used
`sandbox="allow-scripts allow-same-origin allow-forms"`. A frame carrying both
`allow-scripts` and `allow-same-origin` can remove its own sandbox, so the
combination provides no isolation and Chrome logs a console warning. The
attribute was removed: the preview is same-origin content the parent writes
itself, and the parent needs `contentDocument` access for the editor.

## 11. Maps embed referrer policy (Low)

`contact.html`'s Google Maps iframe had no `referrerpolicy`. A
`no-referrer-when-downgrade` policy was added, matching best practice for
third-party embeds.

## 12. Inverted stylesheet cascade on marketplace pages (Medium)

`AGENTS.md` requires each page's `theme.css` link to sit *after* its inline
`<style>` block, so the shared rules (light-mode overrides, mobile touch
targets, shared main menu) win the cascade. Five pages — `jobs.html`,
`find-talent.html`, `post-job.html`, `job-details.html` and
`marketplace-dashboard.html` — linked `theme.css` in the head *before* the
inline block instead, so their page-local rules overrode the shared ones.

The visible effect: with light mode saved, the five pages kept the inline
dark background (`rgb(11,17,32)`) while every other page switched to the
shared light background (`rgb(248,250,252)`), and the shared
`.mobile-nav-close` light-mode rule never applied. Verified by reading computed
styles in headless Chromium with `theme=light` before and after the fix; all
six pages now report identical body, header and drawer-close colours.

Fixed by moving the single `<link rel="stylesheet" href="theme.css">` line to
just after the inline `</style>` on those five pages.

## 13. Heading order in the editor (Informational)

`dashboard.html` jumps `h1` → `h3` in its modal titles. It is a private,
`noindex` tool, so the SEO impact is nil; left unchanged to avoid churning the
editor markup.

## 14. `contact_messages` missing from the schema (High)

`contact.html` posts leads to `/rest/v1/contact_messages`, and
`chat-widget.js` posts quote requests to the same table, but
`docs/marketplace-schema.sql` never created it. On a project built from the
committed schema, every contact-form and website-chat submission failed with a
404 from PostgREST, so the site silently lost all enquiries. `admin.html` also
reads the table for its Enquiries list, which failed the same way.

The table was added with RLS enabled: anonymous and authenticated visitors may
`INSERT` a lead, and only the owner (`public.is_admin()`) may `SELECT`,
`UPDATE` or `DELETE`. A visitor can never read other people's submissions back
with the public key. The policies are declared in section 11, after
`is_admin()` exists, because a policy that references a function before it is
created fails to compile.

## 15. `admin_overview()` missing from the schema (High)

`admin.html` fills its KPI tiles by calling `client.rpc('admin_overview')`, but
no such function existed, so the dashboard's counters never loaded. Added as a
`SECURITY DEFINER` function returning JSONB with the exact keys the page reads
(`workers`, `clients`, `verified_workers`, `open_jobs`, `proposals`,
`active_contracts`, `contract_value`). It raises `42501` unless
`public.is_admin()`, so the aggregate counts are never exposed to non-owners.
Execute is granted to `authenticated` only.

## 16. The first owner could never be created (High)

`provision_admin_user()` is the documented, `service_role`-only way to promote
a user to `admin`. It was unusable: `protect_profile_immutable_fields` (a
`BEFORE UPDATE` trigger) guards `role`, `is_verified` and `email` with
`IF NOT public.is_admin() THEN RAISE`, and it is `SECURITY DEFINER`. Two
independent reasons made that check always fail for this call:

1. `current_user` inside a `SECURITY DEFINER` function is the function's owner,
   not the caller, so a role check on it cannot work at all.
2. During bootstrap there is no admin yet, so `is_admin()` is false by
   definition — the function that creates the first admin was blocked by the
   rule that only an admin may set a role.

Net effect: `admin.html` was unreachable on any project built from this schema.
Verified by running the schema against a real PostgreSQL 17 instance and
calling `provision_admin_user()` as `service_role`; it raised
`Unauthorized: Direct modification of role…`.

Fixed by also accepting callers whose PostgREST role is `service_role`, read
from the `role` GUC (`current_setting('role', true)`), which PostgREST sets to
the JWT role and which survives into a `SECURITY DEFINER` function. A normal
signed-in user's role is `authenticated`, and an anonymous visitor's is `anon`,
so self-promotion stays blocked. Confirmed both ways: `service_role` promotes
the first owner, while an `authenticated` freelancer updating their own row to
`admin` is still rejected.

## 17. `reviews` table documented but never created (Low)

`docs/DATABASE.md` listed a `reviews` table with its RLS policies, but the
schema never created it and no client code uses it. The documentation row was
replaced with the real `contact_messages` table, and a note records that
`reviews` is not implemented so nobody builds a review UI against a
non-existent table.

## Verification

- `npm run test:a11y` — 19 pages, passes.
- `npm run test:security` — new check: inline-handler interpolation, unescaped
  `innerHTML` sinks, and hardcoded studio passcodes. 30 files, passes.
- `npm run test:schema` — new check: every `.from('x')` / `.rpc('x')` /
  `/rest/v1/x` reference in the client resolves to an object in
  `docs/marketplace-schema.sql`. 30 references, passes. Negative-tested by
  removing the table and confirming it fails on all four call sites.
- `docs/marketplace-schema.sql` executed against PostgreSQL 17 (with `auth`
  stubbed) — loads clean and is idempotent on a second run.
- RLS and bootstrap verified end-to-end in that database: anon inserts a lead
  but reads none back; signup creates a freelancer; `service_role` promotes the
  first owner; the owner reads leads and gets the `admin_overview()` KPI keys;
  a non-admin can neither read leads, call `admin_overview()`, nor self-promote.
- Headless-Chromium sweep of all pages: 0 console errors, warnings or failed
  requests.
- Server auth exercised with `curl`: no/wrong passcode → 401, correct → 200,
  static assets stay 200.
- Editor login exercised end-to-end: wrong passcode rejected, correct passcode
  unlocks and loads `index.html` into the preview.

---

# Live-site follow-up — 2026-11-23

Scope: the live GitHub Pages deployment (`https://gahonsh-blip.github.io/`)
plus the linked finance site under `/finance/`. Focus: light-mode text that
was hard to read and reports of pages that appeared to hang or crash Chrome on
load.

Method: headless Chromium at 1440×1000 and 390×844 (4× CPU throttle), both
light and dark themes, on 18 main pages and 11 finance pages. Captured console
errors, `pageerror`, dialogs, failed requests, 4xx responses, long tasks and an
alpha-composited WCAG contrast scan of every visible text node.

## Summary

| # | Severity | Area | Bug | Status |
|---|----------|------|-----|--------|
| 1 | Medium | Light mode | Accent `#0284c7` reached only 4.1:1 on white and 3.6:1 on tinted pills; active nav, category pills and links were hard to read | Fixed (`#0369a1`) |
| 2 | Medium | Light mode | `.project-tag` pills sit on a dark thumbnail but used the dark light-mode accent (3.33:1) | Fixed (light pill + dark text) |
| 3 | Medium | Contrast | Contact page WhatsApp button was white on `#25d366` (1.98:1) | Fixed (`#0f7a3d`, 5.6:1) |
| 4 | Medium | Load | Scroll-reveal cards could stay at `opacity: 0` if `IntersectionObserver` never fired | Fixed (2.5s fail-safe reveal) |
| 5 | Low | Redirect | `finance/index.html` meta refresh pointed at `/site/` (404) instead of `/finance/site/` | Fixed |
| 6 | Low | PWA | Finance manifest `id`/`start_url`/`scope`/icons used root `/site/` paths | Fixed |

## 1–2. Light-mode text contrast

`theme.css` sets the light-theme accent in `body.light-mode`. It was
`#0284c7`; against the page background `#f8fafc` that is 3.91:1, and against
the `rgba(2,132,199,.08)` active-nav tint it is 3.7:1. Both are below the WCAG
AA 4.5:1 threshold for normal text, so links, badges and the active menu item
looked washed out. The accent is now `#0369a1` (5.9:1 on white, 5.6:1 on the
tint).

Portfolio thumbnails keep a dark image overlay in both themes, so the
`.project-tag` pill needs a light surface in light mode. It now uses a white
pill with `#0369a1` text instead of the dark accent on a dark overlay.

`npm run test:a11y` now computes the contrast of the light accent, the theme
toggle background and the WhatsApp button, and fails the build below 4.5:1.

## 3. WhatsApp button

`.btn-whatsapp-direct` on `contact.html` used white text on `#25d366`
(1.98:1). The background is now `#0f7a3d` (5.6:1), with the shadow matched to
the new green.

## 4. Scroll-reveal fail-safe

`script.js` hides below-the-fold cards with `.gs-hide` and reveals them from
an `IntersectionObserver`. If the observer never reports (background tab,
zero-height container, browser quirk), the cards stay invisible. A 2.5-second
fail-safe now removes `.gs-hide` from anything still hidden and adds the
visible classes, so content cannot stay blank.

## 5–6. Finance redirect and manifest

`finance/index.html` carried both a script redirect to `/finance/site/` and a
meta refresh to `/site/`, which 404s on GitHub Pages. The meta refresh now
matches the script. `finance/site/manifest.webmanifest` used `/site/` for its
`id`, `start_url`, `scope` and icon URLs, so a PWA install or icon fetch hit
the 404 root path; all now use `/finance/site/`.

## Load-audit result

No uncaught JS errors, page errors, dialogs, failed requests or long tasks were
reproduced on the 18 main pages at desktop or mobile sizes. The finance pages
log 404s only for the optional `/api/public/config` and
`/api/public/loan-products` backend calls; the app already falls back to its
bundled catalogue, so the pages render. The only reproducible load-blocking
patterns were the finance redirect race and the reveal fail-safe above, both
fixed.

## Verification

- `npm test` — a11y (20 pages), security (115 files), schema (47 references)
  and local engine (17 cases) all pass.
- Alpha-composited contrast sweep of 13 main pages in light and dark themes —
  0 violations below 4.5:1 (3:1 for large text).
- Desktop and mobile load sweep — 0 console errors, page errors, dialogs or
  failed requests.

---

# Profile privacy & authorization audit — 2026-11-23

Scope: who may read or change a marketplace profile, and whether email,
phone number or password material can leak. Reviewed
`docs/marketplace-schema.sql`, `supabase-client.js`, `marketplace-local.js`,
`auth.js`, `chat-widget.js`, `admin.html` and the profile callers.

## Summary

| # | Severity | Area | Bug | Status |
|---|----------|------|-----|--------|
| 1 | High | Offline engine | `publicProfile()` was a black-list: it removed `_salt`/`_hash` but returned `email`, `_email` and `phone_number`, so the demo talent directory exposed private contact data | Fixed |
| 2 | High | Schema install | `docs/marketplace-schema.sql` granted only the resume columns after the view but never revoked the default table-level `SELECT`, so a fresh install could expose `email`/`phone_number` | Fixed |
| 3 | Medium | Client update | `updateMyProfile()` used a black-list and accepted unknown fields; no client-side validation | Fixed (allow-list + validation) |
| 4 | Medium | Admin email | `admin.html` read `email` from `profiles`; granting that column to all authenticated users would expose every email | Fixed (`admin_profiles` view gated by `is_admin()`) |
| 5 | Info | Passwords | Supabase Auth owns passwords; the offline engine stores a salted SHA-256 hash only, never plaintext | Verified |

## 1. Offline public profile leaked private fields

`publicProfile()` returned the whole profile row after deleting `_salt` and
`_hash`. Every demo profile carries `_email`, and real local profiles can carry
`email`/`phone_number`, so `getPublicFreelancers()` and `getPublicProfile()`
handed those to any caller. It is now an explicit allow-list that matches the
`public_profiles` view: `id`, `full_name`, `avatar_url`, `role`, `location`,
`bio`, `title`, `hourly_rate`, `skills`, `is_verified`, `created_at`, resume
metadata and `has_resume`. A new private column cannot leak by default.

## 2. Fresh schema install could expose email and phone

The hardening migration `20250913000000_harden_profiles_column_privileges.sql`
revoked table-level `SELECT`, but the canonical schema file only added the
resume-column grant. Running the schema alone on a fresh Supabase project left
the default grants in place. The schema now revokes table-level `SELECT` and
grants only the safe directory columns, so the install and the migration agree.

## 3. Profile updates are now allow-listed

Both `supabase-client.js` and `marketplace-local.js` accepted a payload and
removed a few known-bad keys. A future column (or an alias such as `_email`)
could slip through. Both now copy only `full_name`, `avatar_url`, `location`,
`bio`, `title`, `hourly_rate`, `skills` and `phone_number`, validate the values,
and keep the update scoped to the signed-in user (`auth.uid() = id` in SQL,
`profiles[index]` in the offline engine). `id`, `email`, `role`, `is_verified`,
`_salt`, `_hash` and `_email` are never writable through this path. The SQL
`protect_profile_immutable_fields` trigger remains the second line of defence.

## 4. Admin email without a public email grant

`admin.html` needs contact email. Granting `email` to `authenticated` while the
`profiles` read policy is public would expose every address. The new
`admin_profiles` view is owned by the schema owner and filtered with
`WHERE public.is_admin()`: an admin sees all rows, a signed-in non-admin sees
zero rows, and anonymous callers have no grant. `admin.html` uses the view and
falls back to the safe columns plus `session.user.email` on an older
deployment that has not applied the migration.

## 5. Password handling

Supabase Auth stores password hashes outside `public.profiles`; the client never
selects `auth.users`. The offline engine stores only a per-user salt and a
SHA-256 hash, and the new public allow-list removes both. The profile editor and
the chat assistant never receive them.

## Verification

- `npm run test:local` — 28 cases, including: anonymous cannot update; public
  and own profiles exclude `email`, `phone_number`, `_email`, `_hash`, `_salt`;
  a crafted update with another `id` cannot edit that row; `role`,
  `is_verified`, `email`, `_hash` and `_salt` cannot be changed; invalid name,
  rate, skills and avatar URL are rejected.
- `npm run test:security` — asserts the schema revokes table-level `SELECT`,
  the safe grant excludes `email`/`phone_number`, `public_profiles` excludes
  them, and `admin_profiles` exists and is gated by `is_admin()`.
- `npm run test:schema` — 50 client references resolve against 22 schema
  objects, including the new `admin_profiles` view.
- RLS UPDATE remains `auth.uid() = id OR public.is_admin()`, and the trigger
  blocks self-service `role` / `email` / `is_verified` changes.

---

# Chat assistant audit & guided fixes — 2026-11-23

Scope: the `chat-widget.js` profile/job audit engine, the guided fix flows, the
bilingual matcher, auth-change privacy and `Jobs.updateJob()` in
`supabase-client.js` / `marketplace-local.js`.

## Summary

| # | Severity | Area | Bug | Status |
|---|----------|------|-----|--------|
| 1 | High | Privacy | A previous account's chat log and `gc_hist` survived sign-out or an account switch on a shared browser | Fixed |
| 2 | High | Privacy | An in-flight audit or save could render the previous account's profile/job after the chat was cleared | Fixed |
| 3 | High | Functional | Job links with the offline `demo-job-*` IDs were rejected by `extractJobId()` | Fixed |
| 4 | Medium | Bilingual | Devanagari keywords did not match because `norm()` stripped combining marks | Fixed |
| 5 | Medium | UX | Role-specific chips stayed stale when the visitor signed in with the chat already open | Fixed |
| 6 | Medium | Privacy | The quote form (`flow`) survived a sign-out and could take the next message | Fixed |
| 7 | Low | A11y | Light-mode audit warnings used the dark-theme amber and red | Fixed |
| 8 | Low | Robustness | A synchronous `getCurrentUser()` throw could stop the chat widget from initialising | Fixed |
| 9 | Info | Service gap | The job-fix flow needed `Jobs.updateJob()`, which neither client provided | Added |

## 1. Previous account's chat survived an auth change

`chat-widget.js` kept its log, `localStorage` history and in-memory task when
the user signed out or signed in as someone else. On a shared browser the next
visitor could read the previous profile audit, job titles or proposal details.
The widget now watches `GahonshDB.Auth.onAuthStateChange`, clears the log and
`gc_hist`, resets the task, job picker, quote flow and greeting, and shows a
short "previous chat was cleared" message.

## 2. Late responses could leak the previous account's data

Clearing the DOM was not enough while an audit or save was awaiting the
service. The continuation still held the old profile/job and could append it
after the clear. A `chatEpoch` counter is bumped on every auth change, and
`startProfileAudit`, `startJobAudit`, `startProfileFix`, `greetUser`,
`handleContinue`, `startResumeUpload`, `startTask` and `submitTask` compare the
epoch after each await. `submitTask` and `handleTaskInput` also compare the
task object, so a late result cannot mutate a replacement task. The service
call may still complete for the old account, but its result is never rendered
in the new session.

## 3. Demo job links were rejected

`extractJobId()` accepted UUIDs and IDs starting with `job-` / `job_`. The
site's own demo job link is `job-details.html?id=demo-job-1`, so the proposal
and job-check steps answered "That does not look like a job link or ID." The
pattern now accepts `demo-job-*`, and the ID is lower-cased. Verified with the
proposal flow: `demo-job-1` advanced to the bid step and saved a proposal.

## 4. Devanagari keywords did not match

`norm()` removed every character in `\p{M}`, which includes the vowel signs
and virama that Hindi/Devanagari needs. `प्रोफाइल` was reduced to a different
string from the keyword. The normaliser now preserves combining marks while
still lower-casing and collapsing whitespace. Verified: the Hindi profile
audit heading and items render in Devanagari.

## 5. Stale role-specific chips

The greeting and its chips ran only when the panel opened. A visitor who
opened the chat as a guest and then signed in kept the guest chips. The
`SIGNED_IN` handler now calls `greetUser()` when the panel is open and no task,
pending task, job picker or quote form is active, and a `greetedUserId` guard
prevents duplicate welcomes. The freelancer chips also include **Submit a
proposal**.

## 6. The quote form survived a sign-out

`clearPrivateChat()` reset the task and picker but not `flow`, so a signed-out
visitor could still be asked for the previous account's quote details. It now
resets `flow` to idle.

## 7. Light-mode audit warnings were hard to read

The audit card used the dark-theme amber (`#f59e0b`) and red for `warn` and
`missing` items. On the light card those colours were low-contrast. `theme.css`
now sets `#b45309` (amber) and `#b91c1c` (red) in light mode. The browser check
reported `rgb(180, 83, 9)` and `rgb(185, 28, 28)` against the light background.

## 8. A synchronous auth probe could stop the widget

`watchPrivateChatAuth()` called `auth.getCurrentUser()` inside
`Promise.resolve(...)`, which still evaluates the call synchronously. A custom
or broken auth implementation that throws would abort the rest of the widget
setup. The probe is now wrapped in `try/catch`; auth state remains optional.

## 9. Job edits needed a service

The **Improve this job** flow cannot save through `createJob()`. Both clients
now expose `Jobs.updateJob(jobId, updates)`:

- `supabase-client.js` strips `id`, `client_id`, counters, `status` and
  timestamps, coerces numeric budget fields, normalises `required_skills`, and
  refuses a job whose status is `completed` or `cancelled`.
- `marketplace-local.js` mirrors the owner-or-admin UPDATE policy and the SQL
  CHECK constraints (title length, description length, category, job type,
  experience level, non-negative and ordered budgets/rates), and refuses a
  closed job.
- `scripts/check-local-engine.mjs` now covers an owner edit, a non-owner
  refusal, immutable fields and a closed-job refusal.

## Verification

- `npm test` — all four suites pass. `test:local` now reports 32 authorization
  cases, including the four new job-edit cases.
- Browser E2E (headless Chromium, Supabase network aborted, offline engine):
  - Profile audit `20/100` → fix flow → `90/100`; the remaining gap is the
    resume.
  - Job audit `40/100` → fix flow → `100/100`.
  - Job posting flow: 8 steps, review, save, re-audit `100/100`.
  - Proposal flow: `demo-job-1`, bid, days, cover letter, save.
  - Hindi audit renders Devanagari; light mode shows the corrected warning
    colours; a 390 px viewport keeps 48 px chips and a contained panel.
  - Sign-out clears the log and history; signing in as another demo account
    shows the "different account" message and the new role chips.

---

# Mobile layout audit — 2026-11-23

Scope: 320 px and 390 px viewports across 14 public pages, in dark and light
mode. The browser run also checked page errors, dialogs, failed requests,
broken images and unresponsive-page timeouts.

## Summary

| # | Page | Bug | Status |
|---|------|-----|--------|
| 1 | `index.html` / `home.html` | The hero CTA row was 456 px wide on a 390 px screen, clipping **Start Your Project** on the left and **Ask the Assistant** on the right | Fixed |
| 2 | `jobs.html` | The search input's intrinsic width pushed the **Search Jobs** button past a 320 px viewport | Fixed |
| 3 | `find-talent.html` | The same search-row overflow appeared at 320 px, clipping the **Search** button | Fixed |

## 1. Home hero CTA row

`.cta-group` was `display: flex` with a 20 px gap and no wrapping. The three
buttons need 456 px, so at 390 px the group started at `left: -33` and ended at
`right: 423`, and `document.documentElement.scrollWidth` was 423. The row now
uses `flex-wrap: wrap` and `justify-content: center`, so the buttons stack and
centre on narrow screens. Measured at 390 px: the group is 328 px wide,
`left: 31`, `right: 359`, and `scrollWidth` equals `innerWidth` (390).

## 2. Jobs search row

The input had `flex: 1` but no `min-width: 0`, so its placeholder's minimum
content width kept the flex row wider than the container. The button was
clipped at 320 px. The input now has `min-width: 0` and the button has
`flex-shrink: 0`; the input truncates and the button stays fully visible.
Measured at 390 px: the wrapper is 343 px wide and the button ends at 358.

## 3. Find-talent search row

The same pattern in `.search-talent-box` overflowed by 42 px at 320 px, with
the **Search** button ending at `right: 362`. The input now has
`min-width: 0` and the button `flex-shrink: 0`. Measured at 320 px:
`scrollWidth` equals `innerWidth` (320).

## Verification

- `npm run test:a11y` passes and now fails if any of the three rules is
  removed.
- Headless Chromium at 390 px and 320 px: `index.html`, `jobs.html` and
  `find-talent.html` all report `scrollWidth === innerWidth`.
- The same run covered the other public pages: no page errors, dialogs, failed
  requests, broken images or unresponsive-page timeouts.
- Screenshots confirm the stacked hero CTAs and the fully visible search
  buttons.

## 2026-11-23 — File transfer and light-mode follow-up

| Severity | Area | Bug | Status |
| --- | --- | --- | --- |
| High | File transfer | The upload scanner called an external `scanFile` endpoint that returned HTTP 402, and `file_transfers` has no scan columns, so the download path waited forever for a `clean` verdict | Fixed: browser safety scan with a local verdict |
| High | File transfer | The download handler called an undefined `scan()` and `sanitizeFileName()` was scoped inside `mount()`, so opening a project with a file threw a page error and froze the panel | Fixed: module-level download helper and in-browser scan |
| High | Access control | A freelancer lost read access as soon as a contract was completed, so delivered files disappeared; uploads were still allowed on completed work | Fixed: completed contracts are readable and read-only |
| Medium | Storage | The private `job-attachments` bucket had no size or MIME limit, so a caller could bypass the page scanner through the Storage API | Fixed: 25 MB limit and MIME allow-list in the schema and migration |
| Medium | Light theme | `.step-num` inherited dark body text on the blue step circle (2.89:1 contrast) and became unreadable | Fixed: white text in light mode |
| Low | Docs | There was no user-facing explanation of what the scanner does and does not guarantee | Fixed: `docs/FILE-SAFETY.md` |

Verified with a two-account local flow: client uploads a brief, hired
freelancer downloads it and sends a reply, client downloads the reply, and the
files remain readable after the contract is completed. `npm test` now covers
the same authorization rules in the local engine.

## 2026-11-24 — Counters, portal loading and the missing engagement steps

| Severity | Area | Bug | Status |
| --- | --- | --- | --- |
| Medium | Homepage / About / Contact | The count-up script zeroed every `.counter-num` on load, so a crawler, a fetch tool or a screenshot read "0 Live Projects" while the markup said 4 | Fixed: no load-time zeroing; the animation starts from zero only when the counter enters the viewport |
| Medium | Homepage / About / Contact | `new IntersectionObserver(...)` ran unguarded, so a browser without it threw and took the rest of the inline script (back-to-top, newsletter) down with it | Fixed: behind an `IntersectionObserver` feature check |
| Medium | Marketplace portal | `try/catch` covered a failed request but not one that never settles, so a stalled PostgREST call left "Loading your projects, proposals and contracts…" on screen indefinitely | Fixed: `withPortalTimeout()` renders the retry card after 20 s |
| Medium | Proposals | A client could only hire or reject, and a freelancer could only wait; there was no shortlist step and no way to withdraw a bid | Fixed: `set_proposal_status()` RPC plus **Shortlist**, **Decline** and **Withdraw** |
| High | Contracts | Nothing recorded what was delivered, so "completed" meant only that someone pressed a button, and there was no way to review the other party | Fixed: `contract_milestones`, a delivery/accept state machine, and one review per party on a completed contract |

### 1. Stat counters

The markup carried `data-target="4"` with the real figure as its text, and the
first audit pass fixed the `0` that used to sit in the HTML. The script still
ran `counters.forEach(c => { c.textContent = '0'; ... })` on every load
though, so anything that executed the script and then stopped — a JS-capable
crawler, a fetch tool, a screenshot, a tab that never scrolled — read 0. The
zeroing is gone: the figure stays in the DOM and the count-up starts from zero
only once a counter is actually on screen. Verified in Chromium: the hero reads
4 / 100% before, during and after the animation, and the animation still runs
when the counter scrolls into view.

`scripts/check-content.mjs` now fails the build if `counters.forEach(...)`
writes `'0'` again, and it was checked against the previous revision of
`index.html` to confirm it catches the old code.

### 2. Portal loading state

`initDashboard()` caught a rejected request but awaited it with no deadline. A
request that never settles therefore left the placeholder in place with
`aria-busy="true"`. `withPortalTimeout()` races the activity load against a
20-second timer and renders the existing retry card on timeout; the late
response still paints if it arrives. The guest sign-in prompt, the
`isBackendNotProvisioned()` setup message, the empty states and the
`<noscript>` fallback were already in place.

### 3. Proposal review and milestones

Walked end to end in Chromium against the offline engine as **Apex Global
Logistics** (client) and **Aditya Sharma** (freelancer): submit a proposal on
`demo-job-1`, shortlist it, hire, add a milestone, mark it delivered, accept
it, complete the contract, submit a review. Each step re-rendered after a
reload. The rules are enforced in SQL (`validate_milestone_mutation()`,
`set_proposal_status()`, the reviews INSERT policy, the unique index on
`(contract_id, reviewer_id)`) and mirrored in `marketplace-local.js`, which
`npm run test:local` now covers with 94 cases.

### Verification

```
npm test
  a11y check passed: 20 pages verified.
  security check passed: 110 files verified.
  schema check passed: 64 client reference(s) resolved against 30 schema object(s).
  local engine check passed: 94 authorization case(s) verified.
  content check passed: 20 pages verified.
```

---

## 2026-11-24 (second pass) — live deployment gap, lost enquiries, milestone freeze

Scope: the deployed Supabase project (`evdpmombgymthzqegqwr`) behind
`gahonsh-blip.github.io`, the contact and chat enquiry paths, and the
milestone → completion → review lifecycle. Method: probe every PostgREST
object the client uses against the live project, then walk the marketplace
flows in headless Chromium against the offline engine with the live project
blocked at the network layer.

| # | Severity | Area | Bug | Status |
|---|----------|------|-----|--------|
| 1 | Critical | Leads | The live project has no `contact_messages` table, so every contact-form enquiry failed and was lost | Fixed (Formspree fallback) |
| 2 | High | Security | `chat-widget.js` hardcoded a stale publishable key that the project rejects with `401 Invalid API key` | Fixed |
| 3 | High | State | A contract could be completed with a milestone still open; milestones freeze on completion, so the row could never be resolved | Fixed |
| 4 | High | Deployment | Nine objects the client calls were missing from the live project and no check could see it | Fixed (`npm run check:live`) |
| 5 | Low | Copy | The chat said "the enquiry is in the dashboard" even when only the email fallback ran | Fixed |

### 1. Enquiries were lost on the live site (Critical)

`contact.html` posted to `{project}/rest/v1/contact_messages`. The live project
answers that path with `PGRST205 — Could not find the table`, so the form
showed "Could not send your message just now. Please email … or WhatsApp us
instead." and the enquiry never reached the owner. The chat assistant's quote
flow failed the same way (it shows a graceful message, but the lead was still
lost).

The form now writes to the dashboard first and posts the same JSON to the
documented Formspree endpoint (`https://formspree.io/f/xzdqnoez`) second. It
redirects to `thank-you.html` when either path succeeds and only shows the
error when both fail. `chat-widget.js` follows the same order and reports which
path was used. Verified in Chromium with `window.fetch` stubbed to reproduce
each of the three outcomes: dashboard only, dashboard → email, both failing.

### 2. Stale publishable key in the chat widget (High)

`submitLead()` fell back to
`sb_publishable_Fe8rUHg-7tN3RpxhjPijw_fX4c786Z` when
`window.GAHONSH_CONFIG.SUPABASE_ANON_KEY` was unset. The project answers that
key with `401 {"message":"Invalid API key"}`, and the correct key is
`sb_publishable_2r2qEViIYoChRsXGFvpGqg__PeH8GFy` in `supabase-config.js`. The
fallback is removed — the widget reads the config only — and
`npm run test:security` now fails when any file other than
`supabase-config.js` contains a publishable key or a project URL.

### 3. Completing a contract froze an open milestone (High)

Milestone rows are only writable while the contract is `active`
(`validate_milestone_mutation()`), and the offline engine mirrors that. The
client could still press **Mark complete** with a `pending` row, and the card
then read "COMPLETED · 1 of 2 accepted" with no way to accept or remove the
remaining row. **Mark complete** now lists the open milestones and refuses;
accepting or removing them first completes normally. A deployment without the
`contract_milestones` table returns `[]` and is not blocked.

### 4. The deployed project was behind the committed schema (High)

`npm run test:schema` compares the client with `docs/marketplace-schema.sql`,
so every test passed while the live project was missing:

| Object | Live response | Effect |
|---|---|---|
| `contact_messages` | `PGRST205` | Contact form and chat leads lost |
| `contract_milestones` | `PGRST205` | Milestone panel shows the setup message |
| `admin_profiles` | `PGRST205` | Owner console cannot read contact email |
| `admin_overview` | `PGRST202` | Owner KPIs empty |
| `set_proposal_status` | `PGRST202` | Shortlist / decline unavailable |
| `get_my_record`, `get_worker_record`, `get_client_record` | `PGRST202` | Records tab unavailable |
| `complete_contract` | `PGRST202` | Client sign-off unavailable |

`proposals` and `contracts` answer `401` because RLS blocks the anonymous
role, which is correct. The new `npm run check:live` probes each object and
lists what is missing; `docs/SETUP.md` documents re-running the idempotent
schema script and verifying with that command.

### 5. Chat success copy claimed the wrong destination (Low)

`finishQuote()` always said "the enquiry is in the dashboard". With the email
fallback the row is not in the dashboard, so the copy now depends on the path
that succeeded.

### Verification

```
npm test
  a11y check passed: 20 pages verified.
  security check passed: 111 files verified.
  schema check passed: 64 client reference(s) resolved against 30 schema object(s).
  local engine check passed: 94 authorization case(s) verified.
  content check passed: 20 pages verified.
```

Browser flows (headless Chromium, offline engine, `*supabase.co*` blocked):
contact form all three delivery paths; chat quote flow with the dashboard
write failing; milestone add → deliver → accept → complete → review as both
parties; completion refused with an open milestone and allowed after removing
it.

---

## 2026-11-24 (third pass) — phone layout, probe storm, sign-up validation

Scope: every public page rendered in headless Chromium at 390×844 and 320×568
with the live project blocked, plus the auth and proposal flows. Method: a CDP
harness that loads each page, measures `document.documentElement.scrollWidth`
against the viewport, walks the DOM for elements that widen it, audits text
contrast in both themes, and drives the marketplace forms; `npm test` for the
static contract.

| # | Severity | Area | Bug | Status |
|---|----------|------|-----|--------|
| 1 | High | Mobile layout | `jobs.html` scrolled 45 px sideways at 320 px: a grid child's `min-width: auto` let a job card widen the single column to 347 px | Fixed |
| 2 | Medium | Mobile layout | `marketplace-dashboard.html` tab strip was 404 px wide at 390 px, cutting off `My Record` | Fixed |
| 3 | Medium | Performance / console | An unreachable project was probed five times per page load and logged five identical warnings | Fixed |
| 4 | Medium | Auth | The offline engine accepted a 3-character password and a malformed email that Supabase Auth refuses | Fixed |
| 5 | Info | A11y | Light-mode text contrast, jobs/talent search, proposal submit and duplicate guard, chat launcher | Verified, no defect |

### 1. The jobs page scrolled sideways on a phone (High)

`jobs.html` is a two-column grid. Below 900 px it collapses to one column, but a
grid item's automatic minimum is `min-content`, not zero, so the column was
sized by its widest child. `.job-card-header` is a flex row holding the title
and a `white-space: nowrap` budget badge; together they could not shrink below
293 px, and the card's 26 px padding made the card 347 px inside a 320 px
viewport. The filter sidebar then inherited that width and the page gained
45 px of horizontal scroll — the one thing the repository rules say must not
happen at 320 px.

Fixed with `minmax(0, 1fr)` for the collapsed column, `min-width: 0` on the
grid children, and a 600 px block that wraps the card header and footer and
lets the budget badge break. Measured: `scrollWidth` 365 → 312 at 320 px.

### 2. The portal tab strip pushed the last tab off-screen (Medium)

`.portal-tabs` was `display: flex` with no `flex-wrap`, so the three buttons
kept their intrinsic width and the row measured 404 px inside 390 px and 400 px
inside 320 px. `My Record` sat outside the viewport on both sizes. The strip now
wraps, the buttons carry `min-width: 0`, and below 480 px they use tighter
padding. Measured: 404 → 382 at 390 px, 400 → 312 at 320 px.

Both layout fixes are guarded by `npm run test:a11y`, which fails if the
`min-width: 0` rule, the 600 px card rules or the tab wrap go missing.

### 3. One unreachable database was probed five times (Medium)

`remoteReachable()` cached its answer for 30 s but not the request that produced
it. A page load starts several services at once, so each caller entered the
function before the first `fetch` resolved, opened its own
`/auth/v1/health` request, and logged its own "Supabase project unreachable"
warning — four or five per page. The in-flight promise is now shared, so the
probe runs once and the warning is logged once. Measured: 5 warnings per page →
1 on every page tested.

### 4. The offline engine accepted credentials Supabase would refuse (Medium)

`marketplace-local.js` `Auth.signUp()` checked only that the password was
non-empty and never validated the email, so `signUp('qa@example.com', '123')`
created an account. Supabase Auth rejects that password before the account
exists, so the demo would work offline and fail the moment a project was
configured — and a weak password would be in the user's head by then. The
engine now requires a plausible email and at least six characters, matching the
`minlength="6"` already on the sign-up input. `npm run test:local` covers the
short password, the malformed email and the accepted case (94 → 97 cases).

### 5. Checked and found correct (Info)

- **Light mode.** Text contrast was audited on 13 pages in both themes, skipping
  gradient surfaces (a gradient reports a transparent `background-color`, which
  made bright gradient buttons look like dark-on-dark). No text fell below 3:1.
- **Job search and filters.** `jobs.html` filters by keyword and category
  correctly, and shows the empty state for a keyword that matches nothing.
- **Proposal flow.** A bid submits, survives a reload, and the page then hides
  the form, shows *Your Proposal* and refuses a second bid with a clear message.
- **Talent search, chat launcher, auth modal.** Search filters, the widget
  opens, a wrong password is refused with "Incorrect password".

### Verification

```
npm test
  a11y check passed: 20 pages verified.
  security check passed: 111 files verified.
  schema check passed: 64 client reference(s) resolved against 30 schema object(s).
  local engine check passed: 97 authorization case(s) verified.
  content check passed: 20 pages verified.
```

Browser sweep (headless Chromium, `*supabase.co*` blocked): 19 pages at
390×844 and 320×568 — every page now reports `scrollWidth` equal to the
viewport, and exactly one fallback warning per page.

---

# Live Project Audit

Date: 2026-11-24
Scope: the **deployed** project (`https://evdpmombgymthzqegqwr.supabase.co`)
and the live site behaviour against it, rather than the committed files.

Method: `npm run check:live`, an authenticated probe of the deployed REST API
as a disposable client account (now `npm run check:live-security`), a real
sign-in and job-post through the browser UI against the live project, and a
request-by-request comparison of every embedded PostgREST select.

Two of these bugs could not be seen from the repository: every committed file
and every static suite was correct, and the site was still broken.

## Summary

| # | Severity | Area | Bug | Status |
|---|----------|------|-----|--------|
| 1 | Critical | Production config | `GAHONSH_PRODUCTION_URL` was a reserved placeholder (`https://offline-probe.invalid`), so the deployed site never talked to the real project | Fixed |
| 2 | Critical | Database (live) | A signed-in client could set `role: "admin"` and `is_verified: true` on their own profile — the immutability trigger was not attached in the live project | Fix shipped, needs one SQL run |
| 3 | High | PostgREST embeds | `client:profiles(...)` was ambiguous, so the jobs feed, the job details page and saved jobs all failed with PGRST201 | Fixed |
| 4 | High | PostgREST embeds | The invitation queries embedded `profiles` twice with no FK hint, so both invitation tabs failed with PGRST201 | Fixed |
| 5 | High | Database (live) | `admin_profiles`, `admin_overview()` and `contact_messages` missing, and `profiles.email` / `phone_number` dropped, which is why the view and RPC could not be created | Fix shipped, needs one SQL run |
| 6 | Medium | Owner dashboard | The KPI row showed eight zeros when `admin_overview()` was missing, reading as "no activity" instead of "not migrated" | Fixed |

## 1. The deployed site pointed at a placeholder project (Critical)

`supabase-config.js` carried

```js
var GAHONSH_PRODUCTION_URL = "https://offline-probe.invalid";
```

`isSupabaseConfigured()` compares the stored URL with that constant, and `.invalid`
is reserved and never resolves. On the live site every request failed at the
network layer, so `withFallback()` served the marketplace from
`marketplace-local.js`: the site looked like it worked, on a per-browser store.
Two consequences:

- Any account created on the live site existed only in that browser's
  `localStorage`; signing in from another device or browser failed, and the
  production project appeared to have no users.
- The real project was never exercised, which is how bugs 2, 3, 4 and 5
  survived several releases.

Fixed by pointing the constant at the real project. The offline engine is
still reachable: it stays in the fallback path for genuine network failures,
which is what it was written for.

## 2. A client could promote themselves to admin (Critical)

RLS lets a member update their own profile row, so the column rules live in
`trg_protect_profile_fields`. On the live project:

```
PATCH /rest/v1/profiles?id=eq.<me>   {"role":"admin"}     -> 200
PATCH /rest/v1/profiles?id=neq.<me>  {"is_verified":true}  -> 403
```

The second request shows RLS itself is correct. The first shows the trigger
was missing: the write was accepted and the row came back with `role: admin`.
`npm run test:local` covered this case in the offline engine and
`npm run test:security` asserted the SQL text, but nothing checked the
deployed database.

`supabase/migrations/20261129000000_restore_profile_pii_columns.sql` attaches
the trigger and restores the columns; `npm run check:live-security` now fails
the build when a project accepts the promotion. The trigger function also reads
the row through `to_jsonb(OLD/NEW)` instead of `NEW.email`, because the live
project has no `email` column yet and `NEW.email` would have raised
`record "new" has no field "email"` on every profile update — a trigger that
blocks all writes is not a safe fallback.

## 3–4. Ambiguous embedded relations broke the core pages (High)

`jobs` reaches `profiles` twice: directly through `jobs.client_id`, and through
`saved_jobs`, which PostgREST treats as a junction table. `client:profiles(...)`
therefore returned

```
300 PGRST201  Could not embed because more than one relationship was found
```

`getJobById()` wraps that as a thrown error, so `job-details.html` rendered
*Project unavailable* for a job that had just been created by the same user and
was readable at `/rest/v1/jobs?id=eq.<id>` (200). `getOpenJobs()` failed the
same way, so a posted job never appeared in the feed either.

`invitations` reaches `profiles` through both `client_id` and `freelancer_id`,
so `client:profiles` and `freelancer:profiles` were ambiguous too, breaking
both invitation lists. `contracts` had already been written with the hint
(`!contracts_client_id_fkey`), which is what made the omission visible.

Fixed with explicit hints on every embed of `profiles`
(`!jobs_client_id_fkey`, `!invitations_client_id_fkey`,
`!invitations_freelancer_id_fkey`, `!proposals_freelancer_id_fkey`).
`npm run test:schema` now walks the schema's foreign keys, treats a table with
two FKs to the same target — or a junction table linking the pair — as an
ambiguous embed, and fails when the select has no hint. It reproduces the
original bug when the hint is removed.

## 5. Live objects missing (High)

```
MISSING table admin_profiles      PGRST205
MISSING table contact_messages    PGRST205
MISSING rpc   admin_overview      PGRST202
MISSING column profiles.email / profiles.phone_number
```

`docs/marketplace-schema.sql` never adds a column to an existing table, and the
live project had lost `email` and `phone_number` from `profiles`. The
`admin_profiles` view and `admin_overview()` are built on `profiles.email`, so
re-running the schema failed at the view — and the Supabase SQL editor runs the
script as one transaction, so the whole repair would have rolled back. The
schema now restores both columns with `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`,
backfills email from `auth.users`, and adds the unique index.

The contact form degrades gracefully: the missing table makes the write fail and
the enquiry goes to the Formspree fallback, so leads still arrive.

## Verification

```
npm test
  a11y check passed: 21 pages verified.
  security check passed: 113 files verified.
  schema check passed: 92 client reference(s) resolved against 40 schema object(s).
  local engine check passed: 142 authorization case(s) verified.
  content check passed: 21 pages verified.

npm run check:live
  MISSING table admin_profiles / contact_messages, rpc admin_overview   (needs the SQL run)

npm run check:live-security   (before the SQL run)
  FAIL  a client cannot promote themselves to admin — role change was accepted
  FAIL  a member cannot verify themselves — is_verified change was accepted
  PASS  a client can post a job / delete their own job
  PASS  a client cannot post a job for someone else
  PASS  a member cannot post into their own notification list
  PASS  a member cannot save themselves as talent
  WARN  admin_profiles, admin_overview(), contact_messages, profiles.email
```

Browser, signed in to the live project from the local preview: sign-in,
session persistence across pages, posting a job (`post-job.html` →
`job-details.html`), the feed listing it, the details page, the client record
panel, the invitation tab and the project files panel all work. The temporary
job was deleted afterwards (`204`).

---

# Light-mode contrast and dead-end states — 2026-11-24

Scope: the deployed `main` after PR #20 (site pointed at the live Supabase
project). Focus: what a real visitor sees that the static checks cannot — text
that disappears when the light theme is on, and pages that keep showing
placeholders after their data lookup fails.

Method: a dependency-free CDP driver over headless Chromium
(`chromium --headless --remote-debugging-port`), no added npm dependencies.
Each page was loaded at 390×844 and 1280×900 in both themes while collecting
console errors, uncaught exceptions, 4xx/5xx responses, broken images, the
document `scrollWidth` against the viewport, and a WCAG contrast pass over
every visible text node. A second pass injected the components that only
render when the database has rows (status pills, tier badges, proposal
feedback) and measured their computed colours, because an empty marketplace
never renders them.

## Findings

| # | Severity | Area | Bug | Fixed value |
|---|----------|------|-----|-------------|
| 18 | Medium | Light-mode contrast | `find-talent.html` availability pill: `#34d399` "Available now" at **1.92:1**, `#fbbf24` "Busy" at **1.67:1** on a white card | 5.48:1 / 7.09:1 |
| 19 | Medium | Light-mode contrast | `job-details.html` proposal feedback: the success box (`#a7f3d0`) at **1.23:1** and the error box (`#fca5a5`) at **1.81:1** — a freelancer cannot tell an accepted bid from a rejected one | 5.24:1 / 6.18:1 |
| 20 | Medium | Light-mode contrast | `catalog.html` premium tier pill and `job-details.html` Shortlist button, both `#fbbf24` at **1.60:1** | 6.78:1 |
| 21 | Low | Light-mode contrast | `find-talent.html` decline/withdraw hover turns the label `#f87171` (2.8:1) on a light surface | `#b91c1c` |
| 22 | Low | Light-mode contrast | `marketplace-dashboard.html` Accepted/Completed chips at 3.6:1, under the 4.5:1 needed for small text | 5.24:1 |
| 23 | High | Dead-end state | `job-details.html` with no id left "Budget: Loading…", "Category", "0 Proposals" in the badge row, a client card claiming **"Identity Verified"** for an account that does not exist, "Loading client record…" and an empty "Skills & Expertise Needed" section | Only the real explanation remains |
| 24 | Info | Deep link | `#chat` only opens the assistant on a full page load; a same-document hash change does not re-run the widget. Expected browser behaviour, not a bug | Documented |

## 18-22. Accent colours that vanish in light mode (Medium)

The site has two themes and one accent palette. `theme.css` lightens the
surfaces, so a hue picked against an ink card keeps its value but loses its
contrast: `#34d399` on white is 1.92:1, `#fbbf24` is 1.67:1, `#a7f3d0` is
1.23:1. None of these components appeared in the first sweep because they only
render once the database has rows, which is exactly the state a new
marketplace is in: the bug waits for the first real customer.

Every accent now has a `body.light-mode` override in `theme.css` that darkens
the same hue instead of dropping the colour, so the state is still obvious:

```css
body.light-mode .availability-pill.is-available { color: #047857; }
body.light-mode .proposal-success-box { color: #047857; }
body.light-mode .proposal-error-box { color: #b91c1c; }
```

Measured after the change: 5.24-7.09:1 in light mode, unchanged in dark mode.

## 23. "Project unavailable" still claimed a verified client (High)

`assets/js/job-details-flow.js` hid the proposal section on a failed lookup and
returned, leaving everything else as authored: the badge row still read
"Budget: Loading…" and "0 Proposals", and the sidebar rendered a client named
"Unknown" with an "Identity Verified" shield, "Member of Gahonsh", a spinning
"Loading client record…" line and a "View client record" button.

The verification badge is a trust claim, so showing it for a nonexistent
account is worse than a cosmetic defect. The failure path now hides the badge
row, the client card and the empty skills block, so the page states one fact
and stops.

## Regression guard

`npm run test:a11y` gained a fifth section: any of the palette accents used as
a literal `color:` in a page stylesheet must have a `body.light-mode` override,
in `theme.css` or in the page's own style block. It flagged the
decline/withdraw hover that the manual sweep had missed, and it fails if any of
these overrides is removed.

## Verification

```
npm test
  a11y check passed: 21 pages verified.        (now includes the light-mode accent rule)
  security check passed: 113 files verified.
  schema check passed: 92 client reference(s) resolved against 40 schema object(s).
  local engine check passed: 142 authorization case(s) verified.
  content check passed: 21 pages verified.
```

Headless Chromium, 15 pages at 390×844 dark, 390×844 light and 1280×900 dark:
no console errors, no uncaught exceptions, no failed requests, no broken
images, `scrollWidth` never exceeds the viewport, and no text below 3:1.
Component probes for the pills, badges, feedback boxes and buttons: all
≥5.2:1 in light mode and ≥7.3:1 in dark mode.

Browser, local preview: `job-details.html` without an id now shows only
"Project unavailable" and its explanation; the assistant opens from `?chat=1`
and answers the "What I can do" prompt with the task list.

## 25. Deploys stayed invisible for the cache window (Low)

GitHub Pages answers with `cache-control: max-age=600`, and the `?v=` token on
every stylesheet and script is the only thing that invalidates that cache. The
token had not moved since the previous release, so after this merge the site
served the fixed `theme.css` and `job-details-flow.js` from the origin while a
browser that had already visited kept running the old copy for up to ten
minutes: the "Project unavailable" page still claimed a verified client on a
deploy that had removed that claim.

The deployed files were correct — a cold-cache load measured
`display: none` on the badge row, client card and skills block — so this is a
delivery problem, not a code problem. `theme.css` and
`assets/js/job-details-flow.js` now carry `?v=9`, and `npm run test:content`
gained a thirteenth rule that fails when two pages disagree on an asset
version. Negative-tested: pinning `about.html` to `v=8` fails 14 pages.

---

# Dispute policy and the missing contract exits — 2026-11-24 (second pass)

Scope: what a one-specialist marketplace needs before a real client and a real
freelancer can work through it without a support email. The marketplace had one
verified specialist (Gopinath Patar) and no second bench, so every gap that a
busy marketplace hides behind volume is exposed: an engagement that stops going
ahead had nowhere to go, and a disagreement had no written process.

Method: read the client against the schema for every state the schema declares,
then traced each one to the UI. `contract_status` and `job_status` both declare
`cancelled`, and `contract_status` declares `disputed`; the client could reach
none of them. Search and fetch tools were unavailable for this pass (the
TinyFish key is not present in this environment and the Tavily plan limit is
exhausted), so the policy is written from this platform's actual mechanics
rather than copied from a competitor: no escrow, direct payment, manual
milestones.

## Findings

| # | Severity | Area | Bug | Status |
|---|----------|------|-----|--------|
| 26 | High | Contract lifecycle | `contract_status` declared `cancelled` and `disputed` but no client path reached either: `complete_contract` was the only transition, so an engagement that stopped going ahead stayed `active` and its job stayed `in_progress` forever | Fixed |
| 27 | High | Legal / trust | No dispute, cancellation or refund policy page existed, while the terms referred to "a refund ... reviewed case by case" with no process, timeline or evidence list | Fixed |
| 28 | Medium | Portal | A client had no way to stop a project after hiring, and a freelancer had no way to record that a client was not paying | Fixed |
| 29 | Low | Test guard | The "no unbuilt payment feature" rule flagged denials too, so the honest sentence "we do not operate an escrow account" failed the build | Fixed |
| 30 | Low | Copy | Footer column labelled "Legal Matrix", link labelled "Terms Structure" | Fixed |

## 26-28. An engagement had no exit

The schema has always had the states. The client did not:

```
contract_status: active | completed | cancelled | disputed
client paths:    active -> completed            (complete_contract)
                 active -> ?                    (nothing)
```

So the only way out of an engagement was success. A client whose project was no
longer needed, or a freelancer who was not being paid, had no record to point
at, and the job sat `in_progress` on the feed.

Both engines now expose the two missing transitions, and the portal shows the
buttons on active contracts only:

```js
// supabase-client.js and marketplace-local.js, same rules
Contracts.cancelContract(contractId)   // either party -> contract + job cancelled
Contracts.raiseDispute(contractId)     // either party -> contract disputed, job stays in_progress
```

A dispute deliberately leaves the job `in_progress`: the work has not stopped,
it is under review. A cancelled or completed contract is final and refuses both
new actions. The reason a user gives is carried by the `confirm()` copy and the
contract thread, so there is no reason column to migrate.

`docs/marketplace-schema.sql` §9a and
`supabase/migrations/20261130000000_add_contract_cancellation.sql` add the
RPCs (`SECURITY DEFINER`, `search_path` pinned, `auth.uid()` checked, admin
allowed). `npm run test:schema` resolves the two new calls; `npm run
test:local` grew 11 cases:

```
ok   a stranger cannot cancel a contract they are not on
ok   a stranger cannot dispute a contract they are not on
ok   the freelancer can put an active contract under review
ok   a disputed contract keeps the job in progress
ok   a disputed contract cannot be disputed twice
ok   a disputed contract cannot be cancelled
ok   the client can cancel an active contract
ok   cancelling the contract also closes the job
ok   a cancelled contract cannot be cancelled twice
ok   a cancelled contract cannot be completed
ok   a cancelled contract cannot be disputed
```

## 27. The policy that the terms kept promising

`terms.html` said a refund is "reviewed case by case" and a dispute is "handled
between the two parties in writing within 7 days", with no page behind either
sentence. `dispute-policy.html` now carries the process:

- **Cancellation** before and after work starts, and what the milestone
  checklist does to what is owed.
- **Refundable / not refundable**, in two lists, including the deposit rule and
  third-party costs.
- **Raising a dispute**: the four things to send, acknowledged in 2 business
  days, written view in 10.
- **What the platform can and cannot do**: it cannot reverse a transfer, and
  the policy says so plainly instead of implying protection that does not exist.
- **Chargebacks, abuse, appeals** (7 days), and where to write.

It is linked from every footer, from `terms.html` in both places that describe
refunds and disputes, from `pricing.html`, and it is in `sitemap.xml`. The
implementation map for the code is `docs/DISPUTES.md`.

## 29. The payment-claim guard was too blunt

The rule that keeps the site from advertising escrow it does not run matched the
word anywhere, including in the denial. It now skips a mention that is preceded
by `no`, `not`, `cannot`, `never`, `without`, `does not` or `do not` within the
same sentence, and still fails a real claim. Negative-tested both ways:

```
+ <p>Your money is held in escrow until delivery.</p>   -> content check failed (1)
+ <p>We do not operate an escrow account.</p>           -> content check passed
```

## 30. Footer copy

"Legal Matrix" and "Terms Structure" are not English anyone writes; the column
is now "Legal" and the link "Terms & Conditions", with "Dispute & Refund Policy"
added beside it on all 12 pages that carry the four-column footer.

## 31. Both engines accepted values the database rejects

`public.jobs` and `public.proposals` carry CHECK constraints — a title of 5-150
characters, a description of at least 20, a non-negative budget, a bid above
zero, a delivery time of one day or more. Neither engine enforced them.

- `marketplace-local.js` coerced with `parseFloat(x) || 0`, so a bid typed as
  `abc` was stored as a **0-dollar bid** and a delivery time of `0` was stored
  as `0` days. The offline engine accepted the row, so the browser showed a
  saved proposal that could never have existed online.
- `supabase-client.js` sent the raw number to PostgREST, which answered with
  `new row for relation "proposals" violates check constraint
  "proposals_bid_amount_check"` — a message that means nothing to the person
  filling in the form.

Both engines now coerce with `Number()` (a non-numeric value is refused, not
silently zeroed) and validate against the same rules before the write, with the
same wording in both. `assertJobPayload()` / `assertProposalPayload()` in
`supabase-client.js`; `coerceAmount()` / `validateJobRow()` /
`validateProposalRow()` in `marketplace-local.js`.

Fourteen cases in `npm run test:local` now pin this down — a zero bid, a
negative bid, a non-numeric bid, a zero-day delivery, a fractional delivery
time, a two-character cover letter, a four-character title, a nineteen-character
description, a non-numeric budget, a maximum below the minimum, and the same two
checks on the edit path — plus one positive case so the rules cannot be
satisfied by refusing everything.

## 32. The "sign in" prompt on the post-job page was a dead end

`post-job.html` told a signed-out visitor "Please **sign in** as a Client", but
the link was `href="#"` with an inline handler that opens the **signup** modal.
With JS blocked or `auth.js` failing to load, the link jumped to the top of the
page and nothing else happened. The link now falls back to `index.html` and the
wording matches what the click does: "sign in or create a Client account".

## 33. Asset version tags

`marketplace-local.js` and `supabase-client.js` changed, so every page now asks
for `?v=10`. Without the bump a returning visitor keeps the cached v=9 copy for
up to a year and the new validation never reaches the browser.

## 34. The assistant started a six-step form when asked for a report

Reported from a real session:

> Dekhiye to mera profile set huwa hai ya nahi to batayen?
> Pahle ap mera profile dekhen or rwport batayen to

Both times the assistant answered `Step 1 / 6 — आपका पूरा नाम क्या है?`. The
question was "is my profile set up?", and the reply asked for a name.

`buildProfileBot` — the intent that starts the wizard — carried the keywords
`'mera profile'` and `'my profile'`. `score()` gives a two-word phrase
`3 + 2 = 5`, and no audit intent matched at all, so the wizard won every
message that merely *mentioned* the profile:

| Message | Before | After |
| :--- | :--- | :--- |
| `mera profile kitna set hai` | Step 1 / 6 | profile check, 10/100 |
| `mera profile set huwa hai ya nahi` | Step 1 / 6 | profile check |
| `Pahle ap mera profile dekhen or rwport batayen to` | Step 1 / 6 | profile check |
| `मेरा प्रोफाइल कितना सेटअप हुआ है` | Step 1 / 6 | profile check |
| `mera profile banao` | wizard | wizard (unchanged) |

The fix removes the two greedy keywords, keeps only phrasings that ask to
*edit* (`profile banao`, `profile update`, `mera profile banao`), and gives
`profileAudit` the status phrasings in English, Hinglish and Devanagari —
`profile kitna`, `profile set hua`, `profile status`, `mera profile dekho`,
`प्रोफाइल कितना`, `प्रोफाइल रिपोर्ट` and the rest. `jobAudit` gained the same
treatment for clients, who say *project* and *posting* more often than *job
post*: `mere project me kya kami hai`, `project posting me kya kami hai`,
`प्रोजेक्ट में क्या कमी है`.

## 35. The report only named two gaps out of seven

The welcome message scored the profile and then printed
`audit.items.filter(...).slice(0, 2)` — the first two gaps only. A profile at
10/100 listed "Professional title" and "Location" and stopped, so the six other
missing checks were invisible and the number looked wrong.

The greeting now prints `N of M checks need attention:` followed by every gap
(up to six, then "…and N more — tap Check my profile"), and the full report
behind **Check my profile** already listed every item with ✅ / ⚠️ / ❌. A
missing title is reported as missing and a filled one as passed, which is the
"what is set and what is left" answer that was asked for.

## 36. Two buttons on a step, and no way to say "keep this and go on"

Each step showed **Skip** and **Cancel** — and only **Cancel** when the field
was required and empty. There was no button that said "this value is right,
next one", which is the common case when the form is pre-filled from the saved
profile.

Every step now carries three:

- **Continue** — submits the text in the box if there is any, otherwise accepts
  the value already saved, and moves on.
- **Skip** — leaves this field alone.
- **Cancel** — stops the task.

In a *fix* flow (`Fix my profile`, `Improve this job`) the steps are marked
optional, so skipping a gap is a real choice: the value that is already there
is written back, nothing is cleared and nothing is invented. A required field
that is still empty in a *create* flow shows Continue and Cancel only, because
Skip there could never save; `handleTaskInput('skip')` would answer "This one
is required".

## 37. The assistant could be asked about another member

Nothing stopped a visitor from typing `kisi aur ka profile dikhao` or
`show me the profile of john`. No such lookup existed, so the reply was the
generic "I did not catch that" — but a question about someone else's data
deserves a clear answer, and the guarantee should not depend on nobody adding
such a lookup later.

`asksAboutSomeoneElse()` now runs before intent routing and refuses, in both
languages, when the message names another person (`kisi aur`, `uska`, `unki`,
`किसी और`, `उसका`, `someone else`, `another member`) together with a private
field (`profile`, `email`, `phone`, `number`, `contact`, `resume`, `cv`,
`whatsapp`, `प्रोफाइल`, `ईमेल`, `नंबर`), or when it says `profile of <name>`.
The refusal points at the in-site message thread as the correct route.

The guard is deliberately narrow: `uska price kya hai`, `number of pages in the
deck` and `what is the email of gahonsh` all pass through, because only a
person plus a private field is a request for someone else's data.

Beneath the guard, the read paths were already self-only and stay that way:
`Profiles.getMyProfile()` and `Jobs.getMyJobs()`, both scoped to `auth.uid()`
by RLS. There is no `getProfileById`, no `public_profiles` read and no
`from('profiles')` in the widget, and `npm run test:chat` fails if one appears.

## 38. Asset version tags

`chat-widget.js` changed, so the 16 pages that load it ask for `?v=7`.

## 39. "Upload resume" opened the editor and then went quiet

The bot opened the profile editor and never came back. If the member uploaded
the PDF, nothing in the chat changed: no confirmation, no new score, and the
same instruction on the next ask. The only way to know it worked was to open
the portal and look.

The step now:

1. reads the profile first, so a file that is already on record is reported
   with its name, size and date instead of reopening the editor;
2. opens the editor and **starts the watcher before awaiting the modal** —
   `openProfileModal()` settles when the member *closes* the editor, so
   awaiting it first meant the watch only began after the upload was over
   (bug found by the browser run, not by reading the code);
3. polls `getMyProfile()` every 2.5 s for three minutes, comparing
   `resume_updated_at`;
4. on a change, confirms the file and re-runs the profile check, so the score
   visibly moves from 90 to 100;
5. offers **View my resume**, which opens the private file through a signed
   URL (the tab is opened before the await so the popup is not blocked).

A client account is still refused, and a page without `GahonshDB.Profiles`
still gets the portal link instead of a dead end.

## 40. The job review had no quality gate

The bot collected the answers and published them. A brief that scored 40/100
("Excel help needed", 12 words of scope, no skills) went live exactly like a
complete one, and the client only found out when proposals came in thin.

The review now scores the draft with the same rubric as a saved post and shows
it before the publish step:

```
Draft check: 78/100.
Still thin: 2 items. You can publish now, or tap Edit to improve it.
• Scope: add the deliverables, the file formats and the tools.
• Required skills: list the 3-5 skills the work needs.
```

Publishing is still allowed — the check informs, it does not block a client who
knows what they want.

## 41. Nothing told a client that a proposal had arrived

`notifications` rows were already written by the proposals trigger (and by the
offline engine), but the only place they surfaced was a badge inside the
portal's Notifications tab. A client who never opens that tab never learned
that a bid existed. There was no email at all.

Two additions:

- **`notification-bell.js`** on the 16 pages that carry the chat. A signed-in
  member with unread items gets one 48 px button (bottom-left, away from the
  chat launcher) with the count, an `aria-label` such as
  "1 new notification — open your portal", and a link to
  `marketplace-dashboard.html#notifications`. It polls once a minute while the
  tab is visible, refreshes on `visibilitychange` and on auth changes, retries
  on first load because the session restore can finish later, and bails out of
  the studio preview so it is never baked into a saved page.
- **A studio email on every proposal.** There is no mail server, and the only
  working channel is the studio's Formspree form, so
  `GahonshAlerts.proposalSubmitted()` posts the project title, the bid, the
  delivery time and the job link. It carries **no member email, phone or
  resume**, is fire-and-forget (a failed email never affects the saved
  proposal), and fires from both proposal paths: the page form and the chat.
  `emailDigest()` gives a member a `mailto:` draft of their unread list.

Per-client automatic email still needs a mail provider; that is stated plainly
in `docs/CHAT-ASSISTANT.md` rather than implied by a switch that does nothing.

## 42. Asset version tags

`notification-bell.js` is new (`?v=1`). `chat-widget.js` went from `?v=7` to
`?v=8` and `assets/js/job-details-flow.js` from `?v=9` to `?v=10`, because both
files changed in this round: a cached copy would keep the old review and the
old proposal path.

## 43. The email opt-out was saved and then ignored

**Symptom.** A member unticks "Email me about proposals, hires and contract
updates", saves, and keeps receiving mail on the offline engine. Reopening the
editor shows the box ticked again.

**Cause.** Two independent gaps, both found by the new engine cases, not by
reading the code:

1. `PROFILE_EDITABLE_FIELDS` in `marketplace-local.js` did not list
   `email_notifications`, so `sanitizeProfileUpdates()` dropped it before the
   write. The UI reported success.
2. `authUser()` and `getMyProfile()` returned `publicProfile()`, which by design
   has no preference flag, so the editor read `undefined` and treated it as on.

**Fix.** The flag is in both allow-lists; the local engine now has two
projections — `publicProfile()` for the directory, `ownProfile()` for the owner
— and `authUser().profile` uses the owner's. Six engine cases pin the behaviour,
including the coercion of a non-boolean value to `false` rather than the string
`'yes'`.

**Why it mattered.** A consent flag that silently reverts is worse than no flag:
it tells a member their choice was recorded when it was not.

## 44. The public directory leaked a private preference

`publicProfile()` in the offline engine returned `email_notifications`, while
the Supabase `public_profiles` view has no such column. Two members reading the
talent directory from different backends would see different fields, and the
offline path exposed a preference nobody agreed to publish. The flag now lives
only in `ownProfile()`, and a case asserts the directory row does not contain it.

## 45. A profile save could break on a project without the migration

The flag was added to every `updateMyProfile()` payload and to the two profile
select lists. On a project that had not run the new migration that meant:

- `getMyProfile()` threw, because both selects asked for a missing column;
- every save failed, because the payload always carried it.

**Fix.** Three select tiers (full, resume, base) with the existing schema-gap
retry, the flag stripped from the retry payload, and the editor sends it only
when the checkbox changed. If the flag is the *only* thing being saved and the
column is missing, the save fails with a message naming the migration — it does
not silently discard an opt-out.

## 46. A check that failed on a comment

`test:email` flagged `supabase-client.js` for "reading the outbox" because the
new error message names the migration file. The check now looks for an actual
query (`from('email_outbox')` or `/rest/v1/email_outbox`), not for the word. A
check that trips on prose trains people to ignore it.

## 47. The lead files

Built from public listings by `scripts/build-leads.mjs` and validated by
`scripts/check-leads.mjs`. Four rounds of the build went wrong in ways worth
recording, because each one produced a plausible-looking file:

| Round | What was wrong | Fix |
|-------|----------------|-----|
| 1 | Every client row came from one board, because the first source filled the quota | Per-source quotas, then top up |
| 2 | Relevance matched `api` and `ai ` inside long descriptions, so an iOS contractor and an account executive were "Excel leads" | An explicit service vocabulary, matched against the title and tags only |
| 3 | Hacker News titles ran into the body, producing 160-character blobs | Take the first paragraph; fall through when it is a bullet or a city |
| 4 | One employer filled four rows and a marketplace's own advert counted as a client | Two rows per buyer, and a filter for "join our freelancer network" posts |

`compensation` replaced `budget` for the same reason: a salary band on a remote
job board is not a project budget, so it stays in `notes` where it can be read
as what it is.

## 48. Two queue bugs that only a database could show

The outbox was written, reviewed and covered by a static check, and it still had
two defects that no amount of reading caught. Both were found by loading the
schema into a real PostgreSQL (PGlite, in WASM) and driving the queue:

**A stranded claim.** `claim_email_batch()` moved a row to `sending` and
returned it. If the sender then died — a timeout, a redeploy mid-request, a
network cut — the row stayed `sending` forever: `settle_email()` was never
called, and the claim query only looked at `queued`. The email was lost with no
error anywhere. Fixed with a `claimed_at` column and a reclaim window: a claim
older than ten minutes is taken back and counted as another attempt.

**A duplicate queue row.** Nothing stopped two rows for the same notification.
The trigger fires once per insert, but a replayed migration, a manual re-queue
or a future retry path could produce a second row and a second email. Fixed with
a partial unique index on `notification_id` and `ON CONFLICT DO NOTHING`.

`npm run check:sql` now drives all of it: queue on insert, absolute link, claim
exclusivity, stranded reclaim, five failures to `failed`, provider error kept, a
failed row never reclaimed, opt-out stops the queue but not the notification,
and `authenticated` denied a read. The static check pins the same four
invariants as text, so a refactor that drops one fails `npm test` even where
PGlite is not installed. The runner lives in `scripts/check-sql.mjs` and has
since grown to 41 cases across the outbox, verification and timesheets (see
below).

## 49. Five bugs the new feature work exposed

Building the verification queue and hourly timesheets is where these turned up.
Four were caught by a check before the code shipped; one was a pre-existing gap
the feature could not work without.

**An enum assignment that only fails at run time.** `decide_verification()`
wrote `SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END`.
PL/pgSQL does not type-check a function body at creation, so the schema loaded
cleanly and the function failed with `42804` — "column status is of type
verification_status but expression is of type text" — the first time an admin
pressed Approve. Fixed with an explicit `::verification_status` cast. This is
exactly the class of bug the SQL check exists for.

**A member could not withdraw their own request.** The trigger that guards the
table checked "is an admin" before it looked at the operation, so a DELETE by
the member who created the row was refused — even though the RLS policy allowed
it. The guard now handles DELETE first and allows the owner to remove an open
request, while a decided request stays a record.

**The portal could not tell an hourly contract from a fixed one.**
`Contracts.getMyContracts()` selected `job:jobs (id, title, category)` and left
`job_type` out, so the timesheet panel had nothing to key on. One column added.

**Amber and red disappeared in light mode.** The two new status colours were
hardcoded for the dark card. `npm run test:a11y` failed the build with "bright
accent text needs a light-mode override", and `theme.css` now carries the darker
shades.

**A reset left the new tables behind.** `GahonshLocal._reset()` clears a fixed
list of tables; without the two new names, a demo reset kept old verification
requests and timesheet rows and the next test run saw stale state.

Two behaviours are now pinned by tests rather than assumed:

- **RLS filters, it does not throw.** A member the policy does not match changes
  zero rows instead of getting an error. The first version of the timesheet
  check asserted an exception and failed; the check now asserts the resulting
  state, which is what a caller actually experiences. The trigger raises only
  where the message helps — a fixed-price contract, a future date, a second
  entry for the same day.
- **A success score is `NULL`, never `0`, for a member with no history.** Zero
  would read as "failed everything" to a buyer, which is the opposite of true.

## 50. The crawl found thin copy, and the live project was six objects behind

Two findings from re-running the live tools after PR #30.

**Three pages read as thin to a crawler.** The audit measures the `.page-info`
block, not the whole page, and the block on `/`, `/pricing.html` and
`/services.html` held 247, 296 and 209 words — under the 500-word floor
`AGENTS.md` has always documented, while every check passed because nothing
measured it. Six more pages sat between 435 and 499. All nine were extended
with page-specific copy (who we work with, what handover includes, how payment
works, what happens after you publish a brief). The floor is now enforced:
`test:content` rule 11 fails under 500 words and `audit:live` flags the same
threshold on the deployment, so a new page cannot ship thin.

**The live Supabase project is missing six objects.** `npm run check:live`
reported `contact_messages`, `admin_profiles`, `admin_overview`,
`verification_requests`, `contract_timesheets` and `decide_verification` as
absent. Three predate this work: the contact form has been delivering through
Formspree while the dashboard kept no record of those enquiries, and the admin
views were never created. The other three are the feature added in PR #30.
`docs/SETUP.md` now carries a step-by-step with a backup warning, the
idempotent short path, the migration order, and SQL that confirms each object.

**One dead click found while writing that guide.** With `verification_requests`
absent, the profile editor still said "Not verified yet" and offered a Request
button, because the failed read was only logged to the console; pressing it
surfaced a raw `PGRST205` message. `auth.js` now classifies that error
(`verificationUnavailable()`), states that verification is not set up on the
site yet, and hides the button. The same guard covers the request and withdraw
paths.

## 51. `check:live` was blind to missing columns, so the drift survived two rounds

A review of the deployed project reported that `profiles.email` and
`profiles.phone_number` were gone and concluded that running
`docs/marketplace-schema.sql` was unsafe. Half of that was right.

**Right:** the columns really are missing. `GET /rest/v1/profiles?select=email`
answers `42703 column profiles.email does not exist` on
`evdpmombgymthzqegqwr`, while `full_name`, `role`, `is_verified` and
`availability` answer `200`. Probing every declared column also found a third
one nobody had named: `profiles.email_notifications`.

**Wrong:** the schema is not unsafe to run. It already carries
`ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email / phone_number`, the
backfill from `auth.users` and the `profiles_email_key` index, all *before* it
builds `admin_profiles` and `admin_overview()`, and it re-attaches
`trg_protect_profile_fields`. The claim came from the header of
`20261129000000_restore_profile_pii_columns.sql`, which described the state
before that repair block was added. The header is now corrected, and
`docs/SETUP.md` says plainly that the narrow migration is optional.

**Why it was missed twice:** `npm run check:live` probed tables, views and
functions, and every table answered `200`. A missing column is invisible to
that. The script now probes every column the committed schema declares for a
table the client reads — 171 probes against the live project — and reports
`MISSING col profiles.email 42703`. It fails the run, so the drift cannot pass
again.

**The repair is tested, not asserted.** `npm run check:sql` case 5 drops
`admin_profiles`, `admin_overview()`, the trigger and both columns to reproduce
the live state, re-runs the whole schema file, and asserts the columns, both
admin objects and the trigger come back. Six new cases, 47 total.

**Still unverified live:** whether the role-escalation guard is attached right
now. `npm run check:live-security` needs `AUDIT_EMAIL` / `AUDIT_PASSWORD` for a
disposable account and skipped without them; until it runs, the escalation fix
is proven in SQL but not against the deployment.

## 52. Every function was callable by anon, and one view bypassed RLS

Prompted by the Security Advisor warnings on the deployed project, the schema was
audited for the three shapes it reports. Two were real.

**The whole function surface was executable with the publishable key.**
PostgreSQL grants `EXECUTE` on a new function to `PUBLIC`, and Supabase's default
privileges add `anon` and `authenticated`. The probe:

```
anon can execute accept_proposal_and_create_contract, cancel_contract,
complete_contract, raise_contract_dispute, set_proposal_status,
can_upload_job_files, handle_new_user, notify_user, protect_profile_immutable_fields,
validate_*, sync_*, touch_service_package, get_my_record …
```

Most of those raise on a null `auth.uid()`, and trigger functions cannot be
invoked directly, so nothing was exploitable. But "we happen to check inside
every body" is not an access control, and one future function without a check
would be. Section 13 of the schema now revokes the blanket grant and re-grants
exactly four public read functions (`is_admin`, `can_access_job_files`,
`can_upload_job_files`, the two record functions), the ten RPCs a page calls,
and the service-role helpers.

**`public_profiles` ran with the owner's privileges.** A view bypasses RLS on its
base table unless `security_invoker` is on, so the directory view ignored the row
policy entirely. It now sets `security_invoker = on`; the caller has column
grants for every column it selects and the row policy is `USING (true)`, so the
directory still returns every profile to a visitor. `admin_profiles` and
`worker_ratings` cannot follow: the first reads `email`, the second aggregates
tables a visitor cannot select. Both stay owner-privileged and gate their own
rows, which is now asserted rather than assumed.

**Twenty-seven new cases** in `npm run check:sql` (47 → 74) cover the pinned
`search_path`, the invoker setting, the `is_admin()` gate in the admin view, who
may execute what, and that a non-admin sees zero rows in `admin_profiles` while
an admin sees the directory with email.

**Leaked password protection** is an Auth setting, not SQL, so it cannot be fixed
in the repository. `docs/SETUP.md` Step 2c now lists it with the three other Auth
settings that break sign-in when left at defaults.

## 53. The Performance Advisor, and one recommendation that would have broken the score

The same audit reported unindexed foreign keys, duplicate indexes, policies that
re-run `auth.uid()` per row, unused indexes and two permissive policies. Four
were real; the recommended fix for one view was wrong.

**Fixed: 18 foreign keys had no index.** Measured against the schema, 18 FK
columns were not the leading column of any index. The four that cost the most
are the ones every row policy filters on — `contracts.client_id`,
`contracts.freelancer_id`, `jobs.client_id`, `proposals.freelancer_id` — because
a policy check without an index is a sequential scan per query. Section 14 adds
all 18, and the suite now fails when a new FK arrives without one.

**Fixed: one duplicate index.** `contract_timesheets_contract_idx` covered
`(contract_id, work_date DESC)` while `contract_timesheets_day_idx` is unique on
`(contract_id, work_date)`; PostgreSQL scans a btree backwards for `DESC`, so the
second index bought nothing and cost a write on every row. Dropped.

**Fixed: 45 of 48 policies re-evaluated `auth.uid()` per row.** Every policy now
writes `(select auth.uid())` and `(select public.is_admin())`, which the planner
evaluates once per statement. The suite strips the wrapped form and fails on a
bare call, so the pattern cannot come back.

**Wrong: `ALTER VIEW public.worker_ratings SET (security_invoker = true)`.**
Applied as written, this does not "enforce RLS" — it silently corrupts the public
success score. A visitor holds a `SELECT` grant on `contracts`, but RLS hides
every contract row from them, so the invoker view still returns a row: the
rating survives, `completed_contracts` drops to 0, and the score reads "no work
done" for a freelancer who has finished contracts. Measured in the suite:

```
ok  a visitor sees no contract rows through RLS
ok  the owner-privileged score still counts the finished contract
ok  security_invoker would report an empty history, so it stays off
```

`public_profiles` is the view that *can* take the setting, and does.

**Left alone: 16 unused indexes.** The database has almost no traffic, so
"unused" describes a young project rather than a bad index.

**Not reproducible: two permissive policies.** The committed schema creates no
two permissive policies for the same table and command, so a project showing two
is carrying a policy under an old name that `DROP POLICY IF EXISTS` no longer
matches. `docs/DATABASE.md` §4c has the query to find it.

**Also corrected: leaked password protection is Pro-plan-only.** Supabase's
password-security page states it plainly, so `docs/SETUP.md` no longer presents
it as a free toggle; Step 2e lists the free controls that partly cover the gap.

## Verification (this round)

```
a11y check passed: 22 pages verified.
security check passed: 121 files verified.
schema check passed: 103 client reference(s) resolved against 51 schema object(s).
local engine check passed: 197 authorization case(s) verified.   (173 -> 197)
content check passed: 22 pages verified.
chat check passed: 65 case(s) verified.
email check passed: 27 case(s) verified.
lead check passed.
sql check passed: 41 case(s).                                     (real PostgreSQL)
```

```
audit:live  15 pages, 0 structural problems, .page-info 505-772 words, 0 thin
check:live  6 of 29 objects missing on the deployed project (documented in SETUP.md)
```

The 24 new engine cases cover who may request verification, who may decide it,
the one-open-request rule, the verified flip, and the timesheet rules: hourly
only, freelancer only, no future day, one entry per day, client-only approval,
approved hours not withdrawable, and a signed-out visitor seeing nothing.

- The two new suites are wired into `npm test`, so neither can be skipped
  quietly: `test:email` pins the outbox contract, `test:leads` pins the CSV
  promises.
- The consent flag was driven through the real profile editor in headless
  Chromium: the checkbox renders on `find-talent.html` and
  `marketplace-dashboard.html` with its label text, and the six engine cases
  cover save, re-read, opt back in, coercion and the public projection.
- The lead files were rebuilt three times against live sources on 2026-11-27;
  the committed files are the third build, and `test:leads` re-validates every
  row offline.

## What is still not ready for a second specialist

The empty states are honest — `find-talent.html` says "Our specialist bench is
opening up" and routes the visitor to the contact form, and the feed says "No
projects found matching your criteria" — so a single-specialist roster does not
look broken. What is still manual, and should stay manual until volume justifies
it: identity checks, the verification badge, and dispute resolution. The next
functional gap is a **review and rating** write path, because a one-specialist
marketplace has no reputation signal yet; that is a product decision, not a bug.

## Verification

```
npm test
  a11y check passed: 22 pages verified.        (dispute-policy.html added)
  security check passed: 114 files verified.
  schema check passed: 94 client reference(s) resolved against 42 schema object(s).
  local engine check passed: 167 authorization case(s) verified.   (+14)
  chat check passed: 48 case(s) verified.                          (new)
  content check passed: 22 pages verified.
```

`dispute-policy.html` renders through the shared legal shell with one `h1`, no
skipped heading levels, its own canonical, a unique description and a 600-word
`.page-info` section. It is reachable from every footer, so the sitemap entry
has a static inbound link.

The cancel and dispute buttons were then driven through the real portal, not
just the engine: sign in as `apex@client.demo`, hire `aditya@freelancer.demo` on
`demo-job-1`, open **Active Contracts**, and click. Cancel answers its
confirmation, the badge flips to `cancelled`, the job closes, and the buttons
disappear; after a reload the badge is still `cancelled`. Dispute flips the
contract to `disputed`, leaves the job `in_progress`, and removes the buttons.
No console error in either run.

---

## Cycle 3 (2026-12-02) — saved-search alerts and the duplicate-index cleanup

### The alert fired twice

`notify_job_alerts()` originally guarded duplicates with
`NOT EXISTS (SELECT 1 FROM public.notifications WHERE ...)`. A trigger runs
inside the `INSERT` statement that fired it, and every query in that statement
uses the same snapshot, so the guard could not see the row the previous loop
iteration had just inserted. Two saved searches matching one job produced two
notifications for the same member.

Fix: collect the members already notified in a `UUID[]` for the duration of the
loop. The database cannot see its own uncommitted insert from a later query in
the same statement, so the state has to live in the function.

The offline engine did not have this bug: it pushes each notification into the
array it is checking, so the next iteration sees it. `npm run check:sql` and
`npm run test:local` now assert one notification per member per job in both.

### The duplicate-index check was wrong

The check grouped indexes by `(table, columns)`. A partial unique index
(`idx_single_accepted_proposal_per_job`, `WHERE status = 'accepted'`) shares its
columns with a plain `job_id` index but is a different object with a different
job. The check reported it as a duplicate. It now groups by the full definition,
including `indpred`, `indexprs` and `indisunique`, which matches what the
Advisor flags.

### What the cleanup migration does

`20261205000000_dedupe_indexes_and_policies.sql` drops the three genuinely
duplicated indexes and the four duplicated permissive policies left by
`20261118`, each guarded on the current object existing. The new
`20261206000000_add_job_alerts.sql` adds the saved-search table, its owner-only
policy and the notification trigger.

---

## Cycle 4 (2026-12-02) — support threads and the payment record

### A revoked grant is not an empty list

The first payment tests read `payment_transactions` as `anon` and expected zero
rows. The table is revoked from `anon` entirely, so PostgreSQL raises
`permission denied` instead. The behaviour is right — a signed-out visitor must
not learn whether a payment exists — but the assertion was wrong, and a test
that expects the wrong error hides a regression in either direction. It now
asserts the refusal.

The same applies to `payment_events`: no browser role holds a grant, so even an
admin gets `permission denied`, not an empty set. Only `service_role` reads the
raw provider payloads.

### Staff identity is derived, never sent

`support_messages.is_staff` looks like a field a caller could set. It is not:
the table has no INSERT policy and the only writer is
`reply_support_ticket()`, which sets it from `public.is_admin()`. The local
engine mirrors that, and `npm run test:local` asserts a member reply is never
staff.

### The admin payment form had no labels

Four fields were wrapped in a `<label>` without `for`, which the accessibility
check does not accept. Each now has an `id` and a matching `for`.

---

## Cycle 5 (2026-12-02) — a public write endpoint behind the stars

### `worker_ratings` had no RLS

`worker_ratings` is the aggregate the star row and the success score read. It is
a table, not a view, because its sources (`contracts`, `reviews`) are readable
only by the two parties. The schema granted `SELECT` to `anon, authenticated`
and did nothing else.

Supabase grants `INSERT`/`UPDATE`/`DELETE` on every new table in `public` to
`anon` and `authenticated` by default. So the table was writable with the
public anon key: set your own `avg_rating` to 5, fake `review_count`, or delete
a competitor's row. The `SECURITY DEFINER` trigger never needed that grant.

Fixed by enabling RLS, revoking the three write privileges and adding a
SELECT-only policy (`20261208000000_lock_worker_ratings.sql`).

### Why no earlier test caught it

Every suite tested the *rules the app enforces* — who may hire, review, log
hours. None asked "does every public table have RLS", because the schema was
assumed to follow rule 5. The assumption was the bug. `check:sql` now queries
`pg_class` for tables without RLS and fails on any, so the next one is caught
before it ships.

---

## Cycle 6 (2026-12-02) — signup dead end on the deployed project

### A member could create an account and never get in

`mailer_autoconfirm` is `false` on the deployed project, so sign-in is refused
until the confirmation link is opened. The link comes from Supabase's built-in
sender, which is capped at a few messages an hour — two signups in one hour
already answer `429 email rate limit exceeded`.

The UI showed `❌ Error: Email not confirmed` and stopped there. No resend, no
explanation, no next step: the account existed and was unusable.

Fixed in `auth.js`:

- provider wording is mapped to plain sentences;
- a sign-in failure caused by an unconfirmed address resends the link and says
  so.

The rate limit itself is configuration (`docs/SETUP.md`, "Step 0"): custom SMTP,
or confirmation off during the beta.

---

## Cycle 7 (2026-12-02) — a dispute that could never be closed

### `disputes` accepted a direct INSERT

`authenticated` held `INSERT` on `disputes`, and the insert policy allowed a
party to write a case on an active contract. `open_contract_dispute()` normally
writes the case *and* moves the contract to `disputed`; a direct insert wrote
only the case.

The result was a dispute row whose contract still said `active`. Notifications
went to both parties, the admin queue showed a case, and `resolve_dispute()`
could not close it, because it only moves a contract out of `disputed`.

Fixed by revoking `INSERT` and dropping the policy: the RPC is the only writer,
and it is `SECURITY DEFINER`, so nothing needed the grant.

### Why the first test passed when it should not have

The first attempt inserted on a contract that already had an open case, so the
`disputes_one_open_idx` unique index refused it — a pass for the wrong reason.
The committed test now builds its own contract.

---

## Cycle 8 (2026-12-05) — the live profile editor could not read or save

### A missing column grant looked like a missing table

The deployed project had the portfolio migration and the client business
columns, but it had never run the email-outbox grant from the schema:

```sql
GRANT SELECT (email_notifications) ON public.profiles TO authenticated;
```

`getMyProfile()` and `updateMyProfile()` start with the richest select, which
includes `email_notifications`. PostgREST answered `42501` with the generic
message **permission denied for table profiles**, not `42703` and not a
column-specific message. `isResumeSchemaGap()` only recognised the resume
wording, so neither method retried.

The visible result on the deployed site:

- the profile editor opened with blank company fields, because the read fell
  back nowhere and the page used the auth metadata instead;
- **Save Profile Changes** answered `Error: permission denied for table
  profiles` for a client, and would have done the same for a freelancer.

The portfolio table itself was fine. A work sample added through the deployed
editor was written (`201`) and appeared on the public Work Passport.

### The fix

`supabase-client.js` now has a **company-without-email** tier between the full
select and the resume select. It keeps the business profile readable when the
company columns exist but the outbox grant does not, and the 42501 table-level
wording is treated as a schema gap so the retry actually runs.

`supabase/migrations/20261206010000_grant_profile_email_preference.sql`
re-applies the two idempotent grants. It does not widen access to email or
phone. The code fallback is still needed: a project can be half-migrated, and a
profile save must not depend on the owner running one more grant first.

`npm run test:security` now fails if the 42501 table-level wording or either
company-without-email tier disappears.

### Live evidence

- `python3 scripts/e2e-marketplace.py` — **9 / 9**, real client, real worker,
  real file, 22 bytes downloaded byte-for-byte.
- Deployed client and worker sign-in, portfolio sample added through the real
  editor, Work Passport showed two named samples.
- Matching: `find-talent.html?job=<id>` put the matching worker first with
  **Good match · 60 / 100**, "3 of 3 required skills", "Available now".
- Before the grant is applied, the local build (patched client) opened the same
  live profile with company fields populated and saved it successfully through
  the company-without-email fallback.

---

## Cycle 9 (2026-12-06) — the Super Agent console could not reach its own data

### The console loaded the brain but not the data layer

`super-agent.html` loaded `assets/js/super-agent.js` and nothing else. The
module reads `window.GahonshDB`, so `db()` was always `null` and the owner
console stopped at **"Marketplace data layer load nahi hua."** before any
command ran. `workspace.html` had the mirror bug: it loaded
`marketplace-local.js`, which defines `window.GahonshLocal`, but read
`window.GahonshDB`, so every contract lookup returned an empty list and the
milestone, hours and verification panels stayed empty even for a signed-in
member.

Fixed by loading `supabase-config.js`, `marketplace-local.js` and
`supabase-client.js` in the right order on both pages. `npm run test:content`
now fails any page that mentions `GahonshDB` without loading
`supabase-client.js`, because the failure is silent: the page renders, the
buttons look live, and every action returns nothing.

### Escalation called a method that does not exist

`super-agent.js` escalated an unanswered question through
`api.Support.create(...)`. The service method is `Support.open(...)`, so the
call was skipped and every escalation went to the browser-local fallback. The
visitor was told a ticket was sent; no ticket reached the owner. It now calls
`Support.open()` with a subject, category and the question as the body, and
`npm run test:content` fails if `Support.create` returns.

### The media library was browser-local

The console's `media` commands read and wrote
`localStorage.gahonsh_media_library`. A row added on one device disappeared on
another, and the owner dashboard could not use the list. `public.media_library`
now stores the same small record (`url`, optional `caption`, `created_by`,
`created_at`) on the server.

The table is **admin-only for both reads and writes**: a member gets an empty
list, cannot insert, and cannot delete. The URL must be http/https and the
caption at most 300 characters, enforced by the table as well as the client.
This is a reference list, not an upload — no Storage bucket and no bytes.

`GahonshDB.Media` (`list`, `add`, `remove`) exists in both engines. The console
asks for the same typed `ADD` / `REMOVE <n>` confirmations, keeps the last
removed row for `undo`, and shows the service error instead of claiming a write
succeeded. The offline engine keeps the rows under the existing
`gahonsh_mkt_v1_media_library` key, so an unreachable Supabase project does not
empty the screen.

### Baseline accessibility failures

The same pass found `npm test` failing at the first suite on `main`:

- `super-agent.html` had an unlabelled command input and three bright log
  accents with no light-mode override;
- `workspace.html` had an unlabelled contract picker, milestone title, amount,
  due date and identity-document input.

All now carry labels/`aria-label`, and the console has a light-mode log palette.
`npm run test:a11y` passes 25 pages.

### The owner gate read a method that does not exist

The console checked the signed-in role with `api.Auth.getMyProfile()`. Neither
engine puts `getMyProfile` on `Auth`; it lives on `Profiles`. The call was
wrapped, so it returned `null`, the role fell back to `freelancer`, and the
owner was told the console was not for them. `super-agent.html` and
`super-agent.js` now call `api.Profiles.getMyProfile()`, and
`npm run test:content` fails if `Auth.getMyProfile` returns.

A second gate defect hid the console even after a successful check: the
`#gateCard` element was never hidden, so it sat above the command box for an
admin. The success path now hides it before showing `#console`.

### The console had no way in, and its header never settled

`super-agent.html` was not linked from any page, so the owner could only reach
it by typing the URL. `admin.html` now carries a **Super Agent** link beside
**Website**. When no member is signed in, the header pill stayed on
`checking sign-in…` forever; it now reads `role: signed out` with
`Not signed in`, and a missing data layer reads `role: unavailable` instead of
looking like a slow network.

`workspace.html` also gained a `Sign in or open your portal` link, so its
signed-out message is no longer a dead end.

### 5. Lint resolved a nested page's links from the repo root

`scripts/lint.mjs` checked every `href="page.html"` with `existsSync(link)`
relative to the repository root. The newly merged
`upper-wala-alam-play-school/index.html` links to `admission-form.html` in its
own folder, so the PR merge run reported four missing targets even though all
five files existed. Resolve the link against `dirname(page)` instead. The
branch-only run passed because it did not yet contain the nested folder; the
merge run caught it.

### Regression guards

- `npm run test:local` covers the media rules: a member sees no rows, cannot add
  or remove, a `javascript:` URL and a 301-character caption are refused, and
  the owner can add, list and remove.
- `npm run check:sql` drives the same rules against PostgreSQL, including an
  anonymous insert and a member delete that must leave the row in place.
- `npm run test:content` covers the missing data-layer script, the wrong
  escalation method, the `Auth.getMyProfile` call, the admin-to-console link and
  the signed-out gate text.

### Deployment

Existing projects need
`supabase/migrations/20261217000000_add_media_library.sql`. Until it runs, the
console reports the media load error and the rest of the console still works;
the local engine keeps the list available offline.

## Smart job brief and chat file upload — 2026-12-06

The owner asked the assistant to behave like a smart job board: paste a whole
brief, or attach the file, and let the bot do the rest. A browser run with the
local engine (`apex@client.demo` / `demo1234`) found four chat defects; the
PR merge gate exposed one more in the lint script.

### 1. A pasted brief was answered as a price question

A client brief beginning `# 1. Project Title … # 2. Category Full-Stack Web
Development` contains the phrase "Web Development", which matched the website
price intent. The bot replied with the service price card and never opened the
job wizard, so a client with a ready brief could not post it from the chat.

Fixed by running `looksLikeJobBrief()` after the privacy guard and before
keyword routing. It requires a long message (80+ characters) plus a job signal:
a labelled section, or a project word with a budget, duration or skills signal.
A short service question such as "excel dashboard price" still goes to the
knowledge base.

### 2. The parser invented a budget and cut the scope

The first parser took the first dollar amount it saw. The brief says the form
requires a "minimum fixed budget of USD $20"; that is a platform floor, not the
client's budget. The review showed `$20` and would have posted a false amount.

The same run showed the scope stopped at `PROJECT REQUIREMENTS:` because every
`Requirements` / `Deliverables` line was treated as a new section. The posted
job would have lost most of the brief.

Fixed by parsing budget only from a line that names a budget, rejecting
`minimum` / `at least` / `starting` / `from`, and requiring the amount to be
present. If no amount is present the field stays missing and the bot asks for
it. Scope parsing now stops only at the next numbered heading or a top-level
field; numbered requirements and sub-headings stay inside the scope.

### 3. There was no way to attach the brief file

The chat had a text box only. Added a paperclip and a hidden file input.
TXT/MD/CSV/JSON is read locally and parsed; PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX,
ZIP and images are held as an attachment. The file is uploaded with
`Files.upload({ jobId, scope: 'job' })` only after the job is created, so a
failed post does not leave an orphan transfer.

The first attempt uploaded without the shared browser safety scan. The chat now
loads `assets/js/file-transfer.js` on first use and calls the same `scanFile()`
the contract panel uses. A script/executable, an oversized file, a PDF with
active content, an Office/ZIP archive with a macro, or a scan that cannot run is
refused before it is held.

### 4. The scanner was not actually callable

`scanFile()` was defined inside `mount()`, so exporting it as
`window.GahonshFileTransfer.scanFile` raised a `ReferenceError` at load time and
the chat reported "The file safety scanner is unavailable." The scan helpers
(`EXT_FAMILY`, `sniff`, `looksBinary`, the scan block and `scanFile`) now live
at the IIFE scope, beside `mount()`, so the panel and the chat share one
implementation. `file-transfer.js?v=8` is the new token.

### 5. Lint resolved a nested page's links from the repo root

`scripts/lint.mjs` checked every `href="page.html"` with `existsSync(link)`
relative to the repository root. The newly merged
`upper-wala-alam-play-school/index.html` links to `admission-form.html` in its
own folder, so the PR merge run reported four missing targets even though all
five files existed. Resolve the link against `dirname(page)` instead. The
branch-only run passed because it did not yet contain the nested folder; the
merge run caught it.

### Regression guards

- `npm run test:chat` now runs the real `parseJobBrief()` against a
  client-style brief and checks:
  - the title, category, fixed price, duration and expert level are extracted;
  - `HTML` and `Supabase` are in the skills;
  - `Complete Website Development` stays in the scope;
  - the `$20` platform minimum is not used as the budget;
  - only `budget` is reported missing;
  - an explicit `$500` and a two-week duration are read.
- It runs the real `handleBriefFile()` with fake `File` objects: a TXT brief
  starts the smart flow, a binary file is held, a script is refused, a file
  over 25 MB is refused, and a safety-scan rejection starts no task.
- It asserts the smart path runs before keyword routing, the file picker
  exists, the attachment goes through `Files.upload()`, and cancelling clears
  the pending file. 101 chat cases pass.
- The browser run used the local engine: pasted brief → review → job posted;
  missing budget → only the budget question → review → job posted; TXT file →
  parsed, attached, job posted; active-content PDF → blocked. The local
  `file_transfers` row carried `marketplace-brief.txt` (300 bytes).

## Voice input and detector — 2026-12-06

The chat composer now has a microphone button beside the paperclip. A client or
worker can speak instead of typing; the recognised text is placed in the
message box for review and is never sent automatically. The voice module is
`assets/js/voice-input.js?v=2`, loaded only when the mic is first used. It uses
`getUserMedia`, an `AnalyserNode` and the browser's own `SpeechRecognition`
service. No audio is uploaded to GAHONSH and no speech API key is stored.

### 1. Quiet speech was invisible to the detector

The first metric pass treated every frame below `0.02` as silence, then
measured "average speech RMS" only over frames at or above that threshold. A
quiet recording could therefore never produce a `too_quiet` result: it became
`no_audio` instead. The thresholds are now separate (`SILENCE_RMS = 0.006`,
`SPEECH_RMS = 0.012`), so a quiet but real voice is measured and flagged.

### 2. Japanese was classified as Chinese

`detectLanguage()` checked Han characters before kana. Japanese text containing
kanji plus hiragana (`サイトが必要です`) was therefore labelled `zh`. Kana is
now checked first; Japanese reports `ja` and the locale is `ja-JP`.

### 3. Cancel could deliver a result after the member stopped

`stop()` waits up to 650 ms for a final speech result. Calling `cancel()` in
that window could still run the pending timeout and show a voice card after the
member had cancelled. A `cancelled` flag now suppresses the late result, and
the test drives `stop()` then `cancel()` to prove it.

### 4. A failed AudioContext setup left the microphone open

If `getUserMedia()` succeeded but the AudioContext or analyser setup threw, the
stream tracks were never stopped. The setup block now cleans up in its catch
path before rethrowing, so the browser microphone indicator turns off.

### 5. The unclear-transcript threshold missed symbol-heavy speech

A transcript such as `h@e#l$l%o` has a 44% symbol ratio but was accepted
because the threshold was 45%. The threshold is now 35%; normal punctuation,
URLs and email addresses remain below it.

### Regression guards

- `npm run test:voice` loads the real detector and runs **190 cases**:
  - 20 good English/Hindi/Hinglish recordings;
  - quiet, clipped and choppy recordings with expected reason codes;
  - empty, one-frame, short, silent and low-confidence recordings;
  - transcript normalisation, symbol ratio, long text and unsupported script;
  - language detection for Hindi, English, Arabic, Chinese, Japanese, Korean
    and Russian, plus Hinglish locale selection;
  - the real `createSession()` with fake Web Audio and SpeechRecognition:
    frames are recorded, the transcript is returned, stopping twice is safe,
    and cancel suppresses a late result.
- The browser harness used a fake `GahonshVoice` so it could exercise the chat
  UI without a microphone:
  - good take → transcript placed in the box, voice card shown, Send adds one
    user message;
  - poor take → transcript shown in the card, input stays empty, no message is
    sent.
- The full suite (`npm test`), lint and build pass. The Privacy Policy now names
  the browser's speech service and states that GAHONSH does not receive or
  store the audio.

### Limit

The detector judges recording quality and transcript confidence, not whether
the sentence is factually right. A clear but wrong budget is still possible;
the text stays editable, and the normal job review/Confirm gate is unchanged.

## Find Work feed — 2026-12-06

A client posted a real project (`Professional Website Development for GAHANS
COACHING CENTER…`, created `2026-12-06T06:53:00Z`) and the freelancer feed
showed **Open Projects (0)**. The row was in the database; the read path threw
it away.

### The feed query embedded a table the visitor could not read

`GET /rest/v1/jobs?select=*&status=eq.open` returned the four open projects
with HTTP 200. The client's actual query added
`client:profiles!jobs_client_id_fkey(...)`. The live project has the
`public_profiles` view, but its `profiles` column grants stopped at the
pre-business-profile set: selecting `company_*`/`availability` returned
`42501 permission denied for table profiles`. PostgREST rejects the whole
embedded query, not only the missing columns, so `getOpenJobs()` threw and
`jobs.html` caught the error and rendered its empty state. The same failure
hit `getJobById()` and `SavedJobs.list()`.

### The fix

- Public job reads no longer embed `profiles` or `public_profiles`. They read
  the `jobs` row, then `attachClientProfiles()` resolves the display fields.
- The helper first tries `public_profiles`; on `42501` it falls back to the
  existing `get_client_record()` RPC, which is granted to `anon` and returns
  only safe fields. A job still renders with a neutral "Client" label
  if the profile is unavailable, so one profile cannot empty the feed.
- `scripts/check-schema.mjs` now fails if a public job read embeds `profiles`
  again.
- `npm run test:jobs` drives the real `getOpenJobs()` / `getJobById()` with a
  fake SDK that returns `42501` for `public_profiles`, and asserts the job and
  the client name still arrive through `get_client_record()`.
- `supabase/migrations/20261211122248_repair_public_directory_grants.sql`
  was applied to production on 11 December 2026 and re-grants the safe directory columns for projects that missed
  `20261216000000_add_portfolio_and_client_business_profile.sql`. It also
  repairs `public_profiles` for the talent directory, which had the same
  `42501` symptom.

### Live evidence

```
GET /rest/v1/jobs?select=*&status=eq.open                 200, 4 rows
GET /rest/v1/jobs?select=*,client:profiles!...            401, 42501
GET /rest/v1/public_profiles?select=id,full_name           401, 42501
POST /rest/v1/rpc/get_client_record                        200, profile
```

The migration is the complete repair; the client fallback keeps Find Work and
job details usable before the owner applies it. `npm run check:live` still
reports the live project's missing `media_library` object until the pending
migrations are applied.

### File-transfer verdict hardening

The same review found a gap in the server-scan path: `authenticated` kept the
default `UPDATE` grant on `file_transfers`, and the insert policy did not bind
`storage_path` to `job_id`. An uploader could therefore insert a row already
marked `clean`, or point a clean row at another project's object. The fix
revokes `UPDATE`, forces every new row to `pending` with empty verdict fields,
requires the path to start with its own `job_id`, and adds the same folder check
to the Storage SELECT policy. `npm run check:sql` now proves a member cannot
insert a clean row, rewrite a verdict, or read another project's clean object.

The earlier service-role cleanup helper was removed before merge: a test
account can share a contract or job with a real member, and cascading deletes
would remove that member's record. `docs/SETUP.md` now says to remove e2e
accounts by hand after checking for shared records.


## 24–25. Assistant panel clipping and voice capture interruption (22 Dec 2026)

| # | Severity | Bug | Root cause | Fix |
|---|---|---|---|---|
| 24 | High | Assistant panel header/content appeared clipped or partly off-screen on laptop/full-screen layouts | The panel was positioned absolutely inside a floating root with a second bottom offset; the log flex child had no `min-height:0`, so long voice cards could force the header outside the panel | Anchor panel to viewport, constrain height with `100dvh`, add safe-area-aware offsets and `min-height:0` to the scrolling log; mobile width/height now stay inside viewport |
| 25 | High | Voice input stopped almost immediately after Chrome speech service returned `network` | `recognition.onend` stopped the whole microphone session even when the Web Audio capture was still running and the recognition service had failed | Keep audio capture alive until silence/15-second limit after a recognition error; display actionable network-service guidance and Windows `Win + H` fallback; bump voice module cache token |

**Verification boundary:** automated voice detector tests exercise the real detector and the session contract, but cannot grant browser microphone permission or guarantee Google's/Microsoft's speech service network. A live Chrome/Edge mic test is still required.


## 26–27. Active Contracts query failures and false empty state (23 Dec 2026)

| # | Severity | Bug | Root cause | Fix |
|---|---|---|---|---|
| 26 | High | Both Client and Freelancer Active Contracts panels could render empty although active rows exist | The nested contract query selected `profiles.full_name`; live privilege checks confirm `authenticated` cannot SELECT that private base column. PostgREST rejects the whole embedded query. Dashboard catch logic then rendered the same empty message. | Remove private-profile embeds. Hydrate freelancer display data from masked `public_profiles` and client display data through relationship-checked `get_client_record(p_client_id)`; surface true query errors separately from an actual empty list. No profile grants widened. |
| 27 | High | Contract list could read a per-browser local demo store after a false-negative Supabase health check | The generic `withFallback()` health preflight can route a configured production contract read to localStorage; a browser-local store cannot contain the shared production contract. | Configured contract reads bypass the health preflight and remain remote-only on network errors. Added static regression assertions. |

**Live evidence:** production SQL reports 10 active contracts and 10 in-progress jobs, with 0 in-progress jobs lacking an active contract. Live privilege checks show `profiles.full_name` is denied to `anon` and `authenticated`, while the masked `public_profiles.full_name` view column is selectable. No contract/job/profile/payment data was modified.

**Post-merge verification — 23 December 2026:** PR #252 merged to `main` as `2aa16f0cdc7cbaafd451b99782a1ee51ebf590b1`; Marketplace CI run #2340 passed; GitHub Pages deployment run #548 completed successfully for that commit. The code fixes are therefore present in the deployed Pages artifact. Client/Freelancer authenticated browser E2E, desktop/mobile visual acceptance, microphone permission/speech-service E2E, and direct live HTTP/SSL checks remain **NOT MEASURED**. The available runner had DNS resolution failure for `gahonsh-blip.github.io`; this is not evidence that the website is down.


---

## File-transfer Queue and pending-file recovery follow-up — 23 December 2026

| Ref | Severity | Area | Confirmed finding | Remediation status |
|---|---|---|---|---|
| FT-01 | High | R2 scan completion | The upload Worker sent scan messages to `gahonsh-r2-scan`, but the live queue had zero consumers. The deployed Worker had no `queue()` handler; no ClamAV endpoint/token secrets were configured. The R2 row therefore could remain pending with no antivirus verdict. | Added the Queue handler, streaming ClamAV processor, HMAC-protected finalizer, bounded retry/DLQ config and PostgreSQL regression. **Source-ready only; production consumer intentionally not registered until an HTTPS scanner host and its two Worker secrets are configured.** |
| FT-02 | Medium | Legacy Supabase Storage recovery | Pending legacy Storage rows had no uploader-facing retry action. A scanner error left the row pending and the owner had no way to ask the authenticated scanner to try again without re-uploading. | Added an uploader-only **Retry scan** action and a call to the existing authenticated `scan-file-transfer` Edge Function. Failure remains quarantined; it never enables download. Live scan completion of the existing 7 pending rows is still unverified. |

### Live state snapshot (read-only)

- Cloudflare primary scan Queue: 1 producer, 0 consumers.
- Cloudflare dead-letter Queue: 0 producers, 0 consumers.
- Primary Queue backlog: 0 at the inspection timestamp; no claim is made that messages were waiting in the Queue.
- Cloudflare Worker secret names: `FILE_SCAN_HMAC_SECRET` only; `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN` were absent.
- Supabase `file_transfers`: 1 R2 + 7 legacy Supabase Storage rows in `pending` status (8 total).

### Verification boundary

The Queue processor unit tests mock R2, ClamAV and the finalizer. They prove the code rejects invalid messages, refuses missing scanner configuration, finalizes only definitive ClamAV verdicts and does not send a service-role key or browser JWT from the Worker. They do **not** prove the live scanner host, Cloudflare consumer registration, EICAR detection, pending-record recovery, or authenticated browser download.

Do not report FT-01 operationally fixed until the scanner host is online, the secrets are configured, the migration and finalizer are deployed, the Queue consumer is registered, and a real quarantined R2 file reaches a signed ClamAV verdict. Do not report FT-02 resolved for the historical seven rows until the uploader retries them and the live rows are verified as clean/infected/suspicious.
