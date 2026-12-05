# Test report — 5 December 2026

Full pass over the site, the marketplace and the daily social pipeline, run
against commit `412947c` on `main`. Every figure below comes from a command run
in this pass; nothing is copied from an earlier report.

Environment: Node `v24.22.3`, npm `12.2.2`, Python `3.13.15`.

## 1. Static suites — all pass

`npm test` (ten suites), `npm run lint` and `npm run build`:

| Suite | Command | Result |
| --- | --- | --- |
| Accessibility | `test:a11y` | 23 pages verified |
| Security | `test:security` | 130 files verified |
| Schema/client parity | `test:schema` | 121 client references resolved against 70 schema objects |
| Offline engine | `test:local` | 255 authorization cases verified |
| Content & trust | `test:content` | 23 pages verified |
| Chat assistant | `test:chat` | 65 cases verified |
| Email outbox | `test:email` | 27 cases verified |
| Leads | `test:leads` | passed |
| Payment webhook | `test:payments` | passed |
| Social pipeline | `test:social` | 13 cases verified (new in this pass) |
| Lint | `lint` | 34 JS files, 24 pages, 0 errors |
| Build | `build` | lint, pages, sitemap and SQL verified |

The two lint warnings are on `googleb9deb43124fcee02.html`, the Google
verification file. That file is intentionally a bare token, not a page, so the
warnings are expected.

## 2. Database rules — pass

`npm run check:sql` loads `docs/marketplace-schema.sql` into a real PostgreSQL
(PGlite) and drives the policies, triggers and RPCs. It passed, including:
anonymous callers cannot execute internal definer functions, every foreign key
has a leading-column index, no two indexes share a definition, every row policy
wraps `auth.uid()` / `is_admin()` in a subquery, no public view runs with the
owner's privileges, and every migration applies on top of the committed schema
without leaving a duplicate index or a widened grant.

## 3. Live deployment — healthy

- `npm run check:live`: **41 objects and 197 columns present** on
  `https://evdpmombgymthzqegqwr.supabase.co`. Every table, view and RPC the
  client reaches exists, including the ones that were missing in earlier
  passes (`contract_milestones`, `disputes`, `verification_requests`,
  `contract_timesheets`, `job_alerts`, `support_tickets`).
- `npm run audit:live`: **16 pages, 0 structural problems** — every page returns
  `200`, has one `h1`, a unique description, a canonical link and 500+ words of
  crawlable copy.
- `npm run check:auth-email` (read-only settings probe): `mailer_autoconfirm`
  is `true`, so signup returns a session immediately. The 429 "email rate limit"
  from the earlier pass is gone.

## 4. Live end-to-end — 9/9

`python3 scripts/e2e-marketplace.py` against the live project, real accounts and
real bytes in storage:

| # | Step | Result |
| --- | --- | --- |
| 1 | Client signup | PASS 200 |
| 2 | Worker signup | PASS 200 |
| 3 | Client posts a job | PASS `7e5abadd-525e-4057-8f4d-373dae6810a6` |
| 4 | Worker sends a proposal | PASS `fc0f91a9-bbea-4bc0-a4b5-52dd62aac507` |
| 5 | Client accepts, contract `active` | PASS `01a7d98d-1a21-4378-8a40-5d359c1c1769` |
| 6 | Worker uploads the deliverable | PASS 200 |
| 7 | `file_transfers` row written | PASS |
| 8 | Client creates a signed download link | PASS |
| 9 | Client downloads, byte-for-byte | PASS 200, 22 bytes |

The upload is a single request that carries the bytes, so the "0-byte file"
regression from the previous pass did not return.

## 5. Browser smoke test

Loaded against the local preview server (`node server.js`):

- `index.html` renders; hero, nav, stat counters and footer are correct.
- "Ask the Assistant" opens the chat panel with the guided-task buttons.
- `jobs.html` reads live data: the open project from the e2e run is listed with
  its client, category, budget and proposal count.
- A static crawl of all 23 pages found **0 missing local assets**. The only two
  `href="#chat"` targets (`index.html`, `contact.html`) resolve to the span the
  chat widget injects at runtime; `test:content` already guards that.

Note: in this container the Hindi text in the chat header renders as boxes
because the image ships no Devanagari font (`fc-list` finds 0). Browsers fall
back per glyph to a system Devanagari font on any normal device, so this is a
container limitation, not a site defect.

## 6. Defects found and fixed

### 6.1 `server.js` ignored the documented `PORT`

`.env.example` documents `PORT` as configurable ("Optional. Static server port
(default 3000)"), but `server.js` had `const PORT = 3000;`. Reproduced:
`PORT=8123 node server.js` printed "running on http://0.0.0.0:3000", `:8123`
refused the connection and `:3000` answered 200.

Fix: `const PORT = Number.parseInt(process.env.PORT, 10) || 3000;`.

### 6.2 `social/render.py` dropped the post caption

`social/daily.json` is the manifest the Google Apps Script reads to publish the
08:30 post. It carries `title`, `description` and `tags`. `render.py` rewrote the
whole object with only `date`, `video_url`, `duration_seconds`, `bytes`,
`source` and `updated`, so running the Daily Short workflow and merging its pull
request would silently remove the caption from the next post.

Fix: `render.py` now reads the manifest already on disk and carries `title`,
`description` and `tags` over before writing.

### 6.3 Guards

`npm run test:social` (`scripts/check-social.mjs`, wired into `npm test`) pins
both fixes down. Each was verified to fail with the bug reintroduced:

- reverting the `PORT` line -> `FAIL server.js reads PORT from the environment`;
- dropping the caption carry-over -> `FAIL render.py carries title over`.

The suite also checks the committed manifest is valid, dated, points at an https
page on the site and carries a caption.

## 7. Social posting — what this repository can and cannot do

The 08:30 Facebook / Instagram / LinkedIn post is sent by a **Google Apps Script**
that lives in Google's cloud (script.google.com) and reads `social/daily.json`
from this site. The video it posts is served from the `gahonsh-social-api`
repository (`https://gahonsh-blip.github.io/gahonsh-social-api/media/...`), which
answered `200` (1,336,124 bytes) in this pass.

Therefore:

- `setupLinkedIn_` **cannot be run from this repository** — it is a function in
  that Apps Script project, not a file here (`grep` finds no such function in
  the tree). It has to be run from the Apps Script editor.
- The **Facebook Page token** is a secret held in the Apps Script / Meta
  dashboard. It must not be pasted into this repository, a page or a commit.
  Replacing it is a dashboard step for the owner, not a code change here.
- What this repository controls — the manifest and the renderer — is now
  consistent and guarded (section 6).

## 8. Security notice in the request

The pasted Google message says someone requested sign-in help for the Google
account and offers a cancellation link. Treat that text as untrusted. If the
request was not made on purpose, open `myaccount.google.com/security` by typing
the address yourself, review the recent activity, and cancel any pending
sign-in request from there. Do not follow links in the message, and do not paste
account credentials into this repository or chat. No Google account credential
is available to this environment, so the cancellation must be done by the owner.

## 9. Known gaps that remain (not defects)

From `docs/MARKETPLACE-GAPS.md` and `docs/DEV-STATUS-2026-12.md`, unchanged:

- No escrow and no payment provider; money moves directly between the parties.
- Hourly timesheets and verification are provisioned on the live project but
  have no end-to-end UI run recorded yet.
- Dispute review console is admin-only in `admin.html`; no member-facing case
  timeline.
- Saved searches / job alerts exist; no email digest.
