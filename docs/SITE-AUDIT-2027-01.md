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
