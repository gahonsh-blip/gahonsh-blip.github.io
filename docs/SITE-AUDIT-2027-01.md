# Site Audit — January 2027

Date: 2027-01-01
Scope: every page served from `https://gahonsh-blip.github.io/`, the shared
scripts they load, and the marketplace flows a signed-in member meets.
Method: `npm test`, `npm run lint`, `npm run build`, `npm run audit:live` and
`npm run check:live` (both read-only), then a jsdom pass over the real pages
served by `server.js` with the Supabase project unreachable — the same condition
a visitor on a blocked network hits. The production database was **not**
touched: the deployment is deliberately paused, so this pass changes code and
tests only.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | `messages.html` painted the composer with no conversation loaded. The page sets `form.hidden = true` when the inbox is empty, when the visitor is signed out and when a thread fails to load — but `#sendForm{…display:flex}` is an **id selector**, so it outranks the user agent's `[hidden]{display:none}`. The attribute was set and the textarea and **Send** button stayed on screen anyway. | The page is the private thread for one contract. A signed-out visitor, or a member whose thread failed to load, was offered an enabled Send button that could only fail — the exact state `AGENTS.md` (Security Notes, "A page that cannot load a conversation must not show its composer") says must never render. `test:content` rule 15 only checked the JS condition, so a static suite passed while the browser showed the form. | `#sendForm[hidden]{display:none}` after the composer rule in `messages.html`. |

## 2. New regression guard

`npm run test:content` rule 15 grew a second half. It now reads the page's own
CSS and fails when a `display:` rule on `#sendForm` has no `#sendForm[hidden]`
companion:

```
messages.html: a display rule on #sendForm outranks [hidden];
add #sendForm[hidden]{display:none} or the composer shows with no conversation
```

Negative case, run before committing: with the CSS fix removed the rule fails
(`content check failed (1)`); with the fix restored it passes
(`content check passed: 27 pages verified`). The guard therefore fails on the
bug and passes on the fix.

## 3. Verified, not assumed

- Reproduction, before the fix — jsdom on `http://127.0.0.1:3000/messages.html`
  (no `?contract=`): `hidden attr = true`, `computed display = flex`,
  `textarea visible? block`, `sendBtn true`. After the fix: `hidden attr = true
  | computed display = none`, and `messages.html?contract=nope` (a thread that
  cannot load) reports `hidden = true | display = none`.
- `npm test` — exit 0 on the branch.
- `npm run lint` — 0 errors.
- `npm run build` — exit 0 (lint, required pages, sitemap coverage, shipped SQL).
- `npm run audit:live` — 24 pages, 0 structural problems (read-only).
- `npm run check:live` — 62 objects and 275 columns present on the deployed
  project (read-only). No SQL was run against production.
- No `.css` or `.js` asset changed, so no `?v=` token needed a bump. The only
  edit inside `messages.html` is its inline `<style>` block.

## 4. Provenance

One commit reached `main` today with no pull request:

| SHA | Time (UTC) | Files | Verdict |
| --- | --- | --- | --- |
| `002aca5` | 03:02 | `social/daily.json` (+6/−11) | The Shorts pipeline owns this file; **not reverted**, reported to the owner. |

The other 2027-01-01 commits are the merged head of PR #286 (`15e6b35`) or
GitHub web-editor commits (`GitHub <noreply@github.com>`) inside `social/` and
`.github/workflows/`.

## 5. Still open

| Item | Why it is open |
| --- | --- |
| Direct pushes to `main` | Only a branch ruleset stops them (Settings → Rules → *Require a pull request before merging*, *Include administrators*). The automation token has no administration scope, so this needs the owner. |
| Seven unmerged `social/short-*` PRs (#241–#277) | The Shorts workflow opens one PR per day and nothing merges it. Deliberately not touched by this run. |
| `supabase/apply/migration-status.json` re-verification | Needs a live ledger read; the project is paused by design. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused and no page claims otherwise. |

---

# Site Audit — 2027-01-02

Date: 2027-01-02
Scope: the deployed pages, the shared scripts they load, and the portal a
signed-in member meets when the Supabase project is paused — which is the
project's current state, so it is the state every visitor is in.
Method: `npm test`, `npm run lint`, `npm run build`, `npm run audit:live` and
`npm run check:live` (both read-only), then a jsdom pass over the real pages
served by `server.js` with the SDK present and the project answering "no
session". The production database was **not** touched.

## 1. What was broken

| # | Finding | Why it mattered | Fix |
| --- | --- | --- | --- |
| 1 | A member's own contract disappeared from the portal whenever the Supabase project had no session. `withFallback()` forces the contract read live (`liveContractsRead`) whenever a Supabase client exists, and a client exists as soon as the SDK loads from the CDN — even when the project is paused and knows no session. The remote read then answers `[]` **without throwing** (`client.auth.getUser()` → `Auth session missing!`), so the portal painted **"No contracts yet"** over the contract the local engine held. | The portal is where a member manages a live engagement: milestones, messages, dispute, completion. An empty state that reads "No contracts yet" is not a degraded page, it is a false statement — there is no error card and no **Retry**, so the member has nothing to act on. It is the same failure `AGENTS.md` recorded for a blocked CDN (`hasClient`), one step further in: the SDK is present, the *session* is not. It is reachable on the deployed site today, because the production project is paused. | The forced live contract read now also requires `remoteHasSession()`; without a remote session the local engine owns the member's identity and its contract renders. |

## 2. Reproduction (before the fix)

```
local contract id      : contract-c77cc22e-3986-4242-8252-5c69b16295bb
getMyContracts()       : []
getContractForJob()    : null
portal would render    : "No contracts yet"
```

The probe loads `marketplace-local.js` then `supabase-client.js` in the page's
own order with the SDK present, `auth.getSession()` answering
`{ session: null }`, and `fetch` rejecting as an unreachable project does. A
freelancer proposes on `demo-job-1`, the client hires, and the portal read is
made as the client. The contract row exists in the local engine and the read
still answers `[]`.

In the browser the same state is visible as the portal's **Active Contracts**
tab showing the "No contracts yet" card while `localStorage` holds
`gahonsh_mkt_v1_contracts`.

## 3. New regression guard

`npm run test:local` gained a context helper (`makeSdkPageContext(session)`)
and four cases, and `npm run test:contracts-routing` now asserts the session
gate in the source:

- a project with no session still lists the member's local contract;
- a project with no session still resolves a contract for a job;
- a signed-in member's contract read still goes live and surfaces the failure
  (the local rows are **not** handed to a member the project knows);
- the contract read is skipped only when the project has no session.

Negative case, run before committing: with the fix reverted, `npm run
test:local` fails both paused-project cases (`getMyContracts()` → `[]`,
`getContractForJob()` → `null`); with the fix restored it passes
`317 authorization case(s)`. The guard therefore fails on the bug and passes on
the fix.

## 4. Verified, not assumed

- `npm test` — exit 0 on the branch (all suites).
- `npm run lint` — 0 errors, 80 JS files and 40 pages (two pre-existing
  warnings on the Google verification file).
- `npm run build` — exit 0.
- `npm run audit:live` — 24 pages, 0 structural problems (read-only).
- `npm run check:live` — read-only probe of the deployed project.
- Every page that loads `supabase-client.js` was bumped to `?v=43` (22 pages),
  so a returning visitor receives the fix.
- `marketplace-local.js` needed no change: the rule lives in the proxy that
  chooses between the two engines, and the local engine already answers the
  read correctly.
- No SQL was run against production; the project stays paused.

## 5. Provenance

One commit reached `main` today with no pull request:

| SHA | Time (UTC) | Files | Verdict |
| --- | --- | --- | --- |
| `bc7e9c6` | 03:03 | `social/daily.json` (+6/−6) | The Shorts pipeline owns this file; **not reverted**, reported to the owner. |

## 6. Still open

| Item | Why it is open |
| --- | --- |
| Direct pushes to `main` | Only a branch ruleset stops them (Settings → Rules → *Require a pull request before merging*, *Include administrators*). The automation token has no administration scope, so this needs the owner. |
| Eight unmerged `social/short-*` PRs (#241–#288) | The Shorts workflow opens one PR per day and nothing merges it. Deliberately not touched by this run. |
| Other services that read through the proxy with no remote session | The job feed (`getOpenJobs`) already skips its preflight by design and degrades on a network failure, and `Files` is remote-only on purpose. The same "no session → `[]`" question was not audited for `Jobs.getMyJobs`, `Proposals`, `Notifications` or `Support`; each deserves its own probe rather than a guess. |
| `supabase/apply/migration-status.json` re-verification | Needs a live ledger read; the project is paused by design. |
| Live migrations, payments, escrow, payouts | Unchanged: the project is paused and no page claims otherwise. |

