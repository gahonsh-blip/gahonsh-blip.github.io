# Development status and audit, 2 December 2026

This pass looked for defects with the repository's own checks rather than a
reading of the pages. Every claim below is backed by a command in
`Testing` at the end of this file.

## What changed in this pass

| # | Defect found | Fix |
| --- | --- | --- |
| 1 | A contract could be marked `disputed` with no written case, and nothing could close it. `raise_contract_dispute()` only flipped the status; `resolve_dispute()` needs a `disputes` row. | Added `public.disputes`, `open_contract_dispute(contract_id, reason)` and admin-only `resolve_dispute(case, outcome, note)`. The legacy no-reason RPC now delegates to `open_contract_dispute()` so every disputed contract has a resolvable case. |
| 2 | `raise_contract_dispute()` had the same NULL guard as the old `complete_contract()`: `client_id <> auth.uid()` is NULL for an anonymous caller, so the check never fired. | Explicit `auth.uid() IS NULL` refusal plus `IS DISTINCT FROM` on both party columns, in the schema and the migration. |
| 3 | The portal's "Raise a dispute" sent no reason and showed no case, so a member could not say what was wrong and an admin had nothing to read. | The button now asks for a reason (20+ characters), and a disputed contract card lists the case, its status and the admin outcome. |
| 4 | `admin.html` had no dispute or report queue, so the owner could not act on either record. | Added **Disputes** and **Reports** tabs, with KPI tiles, a required resolution note, and report status actions. |
| 5 | "Report this project" wrote straight to `job_reports`, a table the live project does not have yet, and only then fell back to a contact message. | It now writes through `GahonshDB.Reports.create()` (Supabase or the offline engine) and keeps the contact-message fallback for an unmigrated project. |
| 6 | `fees.html`, `index.html`, `jobs.html` and `pricing.html` advertised "milestone funding" and a "payout timeline" that the code does not provide. | Copy rewritten to describe what exists: a written milestone sign-off and direct payment. The content check now fails on `milestone funding`, `funded milestone`, `payout queue`, `money sits in` and `client has funded it`. |
| 7 | The offline engine had no dispute case or report queue, so the portal and admin page failed on the fallback path. | `GahonshDB.Disputes` and `GahonshDB.Reports` exist in both engines, with the same rules, and the new tables are in `_reset()`. |

## Master checklist

Status values: **Built** (code and rules exist), **Partial** (some paths
missing), **Missing**, **Migration pending** (SQL committed, not applied to the
live project), **Test pending** (no end-to-end run against the deployment).

| Area | Status | Notes |
| --- | --- | --- |
| Marketing site, 23 pages, SEO metadata | Built | `npm run test:content`, `npm run test:a11y`, `npm run audit:live` |
| Client / freelancer sign-up and sign-in | Built | Supabase Auth plus the offline engine |
| Freelancer profile, resume upload | Built | Private `resumes` bucket, metadata on `profiles` |
| Job posting, search, filters, saved jobs | Built | `post-job.html`, `jobs.html` |
| Proposals, shortlist, decline, withdraw | Built | `set_proposal_status()`; hiring only through `accept_proposal_and_create_contract()` |
| Contracts, milestones, reviews | Built | Milestones need an accepted milestone before completion |
| Contract messages | Built | Party-and-admin RLS in both engines |
| Notifications and the bell | Built | In-app row plus email outbox |
| Email outbox and Edge Function | Built | Needs `RESEND_API_KEY` and the cron deploy (`docs/SETUP.md` Step 4) |
| Disputes (written case, admin outcome) | Built / Migration pending | This pass. Apply `20261203000000_add_disputes_and_job_reports.sql` |
| Job reports (public write, admin queue) | Built / Migration pending | This pass. Same migration |
| Identity verification | Built / Migration pending | `20261202000000_add_verification_and_timesheets.sql` |
| Hourly timesheets | Built / Migration pending | Same migration |
| Admin panel: people, projects, proposals, contracts, enquiries, verification, disputes, reports | Partial | No 2FA, no audit log, no suspension, no payment view |
| Admin audit log | Missing | Every admin action is a direct `UPDATE`, with no `admin_actions` table |
| Account suspension and appeals | Missing | No column or policy for a suspended account |
| Payments, commission, payout | Missing | Record-only recommendation in `docs/PAYMENTS-DECISION.md`; no provider connected |
| Refunds and reconciliation | Missing | Depends on a provider |
| Real-time chat, read receipts, typing indicator | Missing | Messages are stored; the thread is not live |
| Email delivery tracking in the admin panel | Partial | `email_outbox` records status; no admin view |
| Fraud / scam detection | Partial | Reports are manual; no automated signal |
| AI matching, subscriptions, referrals, coupons | Missing | Deliberately later |
| Multi-currency, PWA, analytics | Missing | Not started |
| Live end-to-end run with two real accounts | Test pending | Requires the owner's Supabase project and the migrations above |

## Order of work

1. Apply the three pending migrations to the live project, then run
   `npm run check:live` and `npm run check:live-security`.
2. Run one real job end to end with a client and a freelancer: post, bid,
   hire, deliver a milestone, accept, review, and open a dispute on a test
   contract. Record what breaks.
3. Admin 2FA, an `admin_actions` audit table and account suspension.
4. A payment provider decision, then checkout, webhooks, commission and payout.
   Do not describe any of it as live before the provider is connected.
5. Refunds, reconciliation and tax records.
6. Growth features last.

## Testing

```bash
npm test                 # a11y, security, schema, local engine, content, chat, email, leads
npm run check:sql        # needs DATABASE_URL and npm i --no-save pg; CI provisions PostgreSQL 16
npm run build            # lint, pages, sitemap, SQL parse
```

`npm run check:sql` now drives the dispute and report rules against PostgreSQL:
a short reason is refused, a stranger cannot open or resolve a case, one open
case per contract, an admin note is required, a resolved case cancels the
contract, a report queue is admin-only, and the legacy no-reason call leaves a
case behind.

## Limits of this report

This is a repository and database-schema audit. It does not prove the live
Supabase project has the new tables, and it does not test a payment, because no
payment provider is connected. Live deployment status must be confirmed with
`npm run check:live` after the migrations are applied.

---

# Cycle 2 — live-security findings, fixed at the source

The first cycle shipped the dispute record. A review of the deployed Advisor
findings found that two of the three "Critical" items were still real, and that
the hardening migration itself introduced a privilege escalation. All of it is
fixed in the repository; none of it is applied to the live database yet.

## What was wrong

| # | Finding | Why it mattered |
|---|---|---|
| 1 | `worker_ratings` was a `SECURITY DEFINER` view | A view runs as its owner, so it bypassed RLS on `contracts` and `reviews`. Supabase reports this as a Critical "Security Definer View" |
| 2 | `public_profiles` had no `security_invoker` on a live project | The pending migration never touched it, so applying only the two pending files left the finding open. The fix lived in a third file |
| 3 | `P0` granted `authenticated` to **every** `SECURITY DEFINER` function | `provision_admin_user(id)` promotes any id to admin and has no caller check. The blanket grant let any signed-in member make themselves the owner |
| 4 | `P0` revoked `anon` from the public helpers | `get_worker_record`, `get_client_record`, `is_admin` and the file-access helpers became uncallable, so the public directory and storage policies would fail |
| 5 | Four RPCs compared a column with `auth.uid()` using `<>` | `client_id <> NULL` is NULL, so the party check passed for an anonymous caller. `complete_contract` in the schema file still had the old body |
| 6 | `admin_profiles` was a `SECURITY DEFINER` view | Third Critical finding on a fresh install; it reads `email`, so it cannot run as the caller |
| 7 | The migration chain did not apply on a schema-built project | `20261118` indexed `messages.read_at`, a column the schema never created; `20261123` tried to shrink `public_profiles` with `CREATE OR REPLACE`, which PostgreSQL refuses. A deployment following the docs stopped at the first file |

## What changed

- **`worker_ratings` is a table.** Triggers on `contracts` and `reviews` call
  `refresh_worker_rating()`. The aggregate is public; the base rows stay
  party-only. `anon` holds `SELECT` on the aggregate and nothing else.
- **`admin_profiles` is a gated function.** `admin_profiles()` returns rows only
  when `is_admin()` is true, is granted to `authenticated` only, and the admin
  page calls `.rpc('admin_profiles')`. No public view is owner-privileged.
- **Grants are by name.** Section 13 and both hardening migrations revoke
  `PUBLIC`, `anon` and `authenticated` from every definer function, then grant
  the five public helpers, the ten member RPCs, and the four service-role
  functions explicitly.
- **Every contract RPC refuses an anonymous caller** and uses
  `IS DISTINCT FROM`. The milestone and timesheet triggers refuse a NULL
  `auth.uid()` before any branch.
- **The migration chain runs on top of the schema.** `20261118` adds
  `messages.read_at` idempotently and skips the old `worker_ratings` view when a
  relation exists; `20261123` rebuilds `public_profiles` instead of shrinking it.
- **New migration** `20261204000000_harden_views_and_definer_guards.sql` is the
  repair path for a project that already ran an earlier build. It is idempotent.

## New checks

`npm run check:sql` now fails on each of these, on the schema **and** after the
whole migration chain is applied:

- any public view without `security_invoker`;
- any definer function whose body compares with `<> auth.uid()`;
- any definer function anon can execute beyond the five public helpers;
- `provision_admin_user`, `notify_user`, `claim_email_batch` or `settle_email`
  executable by `authenticated`;
- a migration that does not apply on top of the committed schema;
- `admin_profiles()` or the `worker_ratings` table disappearing after the
  migrations.

## Deployment order (after a backup)

1. `20261202000000_add_verification_and_timesheets.sql`
2. `20261203000000_add_disputes_and_job_reports.sql`
3. `20261203010000_p0_security_hardening.sql`
4. `20261204000000_harden_views_and_definer_guards.sql` ← run last
5. `npm run check:live` and `npm run check:live-security`
6. Dashboard → Authentication → Providers → Email → enable **Prevent use of
   leaked passwords** (not fixable by SQL)

Then re-read the Advisor: the definer-view findings should be gone. Any
remaining definer-function warning should name only a function in the
allowlist, which is a public read surface with its own test.

## Still not built

Payments, escrow, payout, refunds, Admin 2FA, the admin audit log and account
suspension remain missing. The fee policy is a display rule, not an enforced
charge. Nothing in this cycle changes that.

---

# Cycle 3 — saved searches, and the Advisor cleanup the schema owed

The competitive audit lists "Job Alerts and Saved Searches" as a P1 gap and the
live Advisor still reports duplicate indexes and duplicate permissive policies.
Both are now built and tested in the repository. Payments are **not** in this
cycle: they need a provider account and a legal decision, not more code.

## What was built

**Saved searches with real alerts** (`job_alerts`, `JobAlerts`).

- A member saves the filters the jobs page already applies: keyword, category,
  type and experience level. The row is private to its owner (`user_id =
  (select auth.uid())`).
- `jobs.html` gained a `Save this search` row and a panel that lists saved
  searches with **Apply**, **Pause / Resume** and **Delete**. Saving while
  signed out opens the normal auth modal.
- The alert is written by `notify_job_alerts()`, an `AFTER INSERT` trigger on
  `jobs`. It runs in the database, so it arrives with the browser closed. It
  never notifies the client who posted the job, and it writes one notification
  per member per job.
- `marketplace-local.js` mirrors the service and the matching, so the feature
  works on the offline engine too.

**Advisor cleanup** (`20261205000000_dedupe_indexes_and_policies.sql`).

The first capacity migration created its own index and policy names for objects
the schema later owned. On a project that ran both, that left:

- two indexes on `jobs(client_id)`, `proposals(freelancer_id)` and
  `contracts(job_id)`;
- two permissive policies for `reviews` SELECT and INSERT, and for `messages`
  SELECT and INSERT, one of each using a bare `auth.uid()`.

The repair drops the older object only when the current one exists, so a
project that ran migrations only keeps its access.

## Bugs found while building (and fixed)

1. **The alert de-duplication did not work.** The trigger used
   `NOT EXISTS (SELECT 1 FROM notifications ...)` to avoid a second alert for
   the same job. Rows inserted earlier in the same statement are not visible to
   a later query in that statement, so two matching searches wrote two
   notifications. The fix keeps a `UUID[]` of members already notified for the
   duration of the loop. `npm run check:sql` and `npm run test:local` both pin
   it.
2. **The duplicate-index check produced false positives.** It grouped by
   `(table, columns)` only, so a partial unique index such as
   `idx_single_accepted_proposal_per_job` looked like a duplicate of the plain
   `job_id` index. The check now groups by the full definition, including the
   predicate and uniqueness, which is what the Advisor means.
3. **The new migration enabled RLS before creating the table.** Caught by the
   migration-order test (`every migration applies on top of the committed
   schema`) before it reached a branch.

## Verification

```
npm test           all eight suites pass
                   a11y 23 pages, security 126 files, schema 114 refs / 60 objects,
                   local engine 229 cases (+9), content 23, chat 65, email 27, leads
npm run check:sql  passed — schema and every migration, including:
                   a saved search is private to its owner
                   a matching job notifies the saved search owner
                   the client who posted the job is not notified
                   one notification per member per job even with two matching searches
                   a paused search writes no alert
                   a non-matching job writes no alert
                   the migrations leave no duplicate index
                   the migrations leave no two permissive policies for one command
npm run build      passed — lint, pages, sitemap, SQL parse
```

## What the live Advisor numbers mean now

The live project still shows 17 `anon`-executable and 28
`authenticated`-executable definer functions, 30 RLS init-plan findings, 5
duplicate indexes and 2 multiple-permissive policies. None of that is a code
gap any more: it is the state of a database that has not had the migrations
applied. Applying `20261204`, `20261205` and `20261206` is what changes those
numbers. Until then the site keeps running on the older rules.

## What is still missing, and why it cannot be "just built"

| Gap | Blocker |
|---|---|
| Payment collection, funded milestones, payout, refunds, reconciliation | A provider account (Razorpay Route / Cashfree Easy Split), KYC, webhook secrets, and a decision on who holds the money. A fake checkout would be a claim without a feature, which `npm run test:content` refuses |
| Payment-linked disputes | Follows the ledger above; the record layer already exists |
| Hourly work diary with screenshots | Product decision plus storage cost; the timesheet record exists |
| Realtime messaging | Needs the Supabase Realtime publication enabled on `messages`; the table and RLS are ready |
| Support ticket lifecycle | `contact_messages` is a one-way inbox; a thread model is a separate cycle |
| PWA / push | Needs a service worker and VAPID keys; the site is responsive today |
| AI matching | Deliberately not built: the assistant is a deterministic knowledge base, no LLM key in the repo |

The next cycle that can actually move the money gap needs three inputs from the
owner: a provider account, the webhook secret, and the fee/refund rules signed
off. Everything before that point is preparation.

---

# Cycle 4 — support threads and the payment record

Two gaps from the competitive audit were closed without pretending a provider
exists: a member had no way to ask for help inside the product, and the platform
had no record of a payment even when one happened.

## Support tickets

- `support_tickets` + `support_messages`. A thread is readable by its member and
  the owner, and by nobody else.
- Every write is an RPC: `open_support_ticket()`, `reply_support_ticket()`,
  `close_support_ticket()`. There is no INSERT policy, so a crafted request
  cannot skip the rules.
- `is_staff` is derived from `public.is_admin()` on the server. A member cannot
  post as support by sending `is_staff: true`.
- A staff reply sets the ticket to `answered` and notifies the member; a member
  reply reopens it; a closed ticket refuses new messages.
- The portal's **Support** tab opens and reads threads. `admin.html` → **Support**
  shows the queue, the full thread, a reply box and a close button.

## The payment record

- `payment_transactions` stores a payment the owner confirmed outside the
  platform: amount, method, reference, the 2% fee and the freelancer's net.
- The parties come from the contract. The fee comes from `platform_fee()`, a SQL
  function, so a browser cannot record a smaller fee than the published policy.
- `payment_events` stores raw provider webhooks, unique on
  `(provider, event_id)`, readable only by `service_role`.
- `supabase/functions/payment-webhook` verifies HMAC-SHA256 against
  `PAYMENT_WEBHOOK_SECRET` before parsing the body, answers 401 on a bad
  signature and 503 when no secret is configured.
- `admin.html` → **Payments** records a payment and lists the ledger with the
  fee and the net amount. The page states that no money moves.

**What this is not.** There is no checkout, no card field, no escrow and no
payout. The site still makes no payment-protection claim, and `test:content`
still enforces that.

## Bugs found while building (and fixed)

1. **The first version of the payment tests expected an empty list, not an
   error.** `payment_transactions` and `payment_events` are revoked from `anon`,
   so a signed-out read is a permission error, not zero rows. The test now
   asserts the refusal, which is the stronger guarantee.
2. **The admin payment form had four unlabelled fields.** `npm run test:a11y`
   caught it before the branch was pushed; each label now has a `for`/`id` pair.

## Verification

```
npm test           nine suites pass
                   a11y 23 pages · security 128 files · schema 121 refs / 70 objects
                   local engine 252 cases (+23) · content 23 · chat 65 · email 27
                   leads · payment webhook (16 signature/handler cases)
npm run check:sql  passed, including:
                   a member can open a support ticket
                   another member cannot read, reply to or close it
                   a member cannot insert a ticket row directly
                   a staff reply is marked staff, sets answered, notifies the member
                   a member reply reopens the ticket
                   a closed ticket refuses another reply
                   a member cannot record a payment
                   the fee is 2% and rounds to paise
                   the parties come from the contract
                   a stranger and a signed-out visitor read no payment
                   a cancelled contract cannot carry a payment
                   a provider event is recorded once and only by service_role
npm run build      passed
```

## Still blocked on the owner

| Item | Needs |
|---|---|
| Real collection | A provider account (Razorpay Route / Cashfree Easy Split), KYC, the webhook secret, and the fee/refund rule signed off |
| Provider-specific webhook mapping | The provider's event schema; the current handler stores the raw event only |
| Payout and reconciliation | The provider's payout API and a bank account; not buildable before that |

---

# Cycle 5 — the remaining advisor warnings, checked against the catalog

The owner applied the migrations: `check:live` now passes with **41 objects and
197 columns** on the deployed project. The remaining Supabase advisor warnings
were re-checked against a real PostgreSQL catalog rather than by eye, because a
warning list is a symptom and the catalog is the fact.

## What the catalog said

| Advisor class | Result |
|---|---|
| `auth_rls_initplan` (bare `auth.uid()` in a policy) | 0 — every policy uses `(select auth.uid())`, which Postgres rewrites to `( SELECT auth.uid() AS uid)` |
| Bare `is_admin()` in a policy | 0 — all wrapped |
| Duplicate index definitions | 0 |
| Foreign key without a leading index | 0 |
| View marked `security_definer` | 0 (both views are invoker) |
| `anon` can execute an admin/ledger RPC | 0 |
| `SECURITY DEFINER` function without a fixed `search_path` | 0 |
| Write policy that is always `true` | 0 |
| Public bucket | 0 (both `job-attachments` and `resumes` are private) |
| **Table without RLS** | **1 — `worker_ratings`** |

## The bug: `worker_ratings` was a public write endpoint

`worker_ratings` is the public aggregate behind the stars and the success
score. It is a table (not a view) because contracts and reviews are readable
only by their two parties. The schema granted `SELECT` and stopped there.

Supabase grants `INSERT`/`UPDATE`/`DELETE` on every new table in `public` to
`anon` and `authenticated` by default. With no RLS, that meant **anyone holding
the public anon key could rewrite any worker's rating**:

```
PATCH /rest/v1/worker_ratings?reviewee_id=eq.<any>   {"avg_rating": 5}
DELETE /rest/v1/worker_ratings?reviewee_id=eq.<any>
```

The trigger that maintains the table is `SECURITY DEFINER`, so it never needed
a member write grant. The repair is three lines, applied by
`20261208000000_lock_worker_ratings.sql` and in the committed schema:

```sql
ALTER TABLE public.worker_ratings ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.worker_ratings FROM anon, authenticated;
CREATE POLICY worker_ratings_public_read ON public.worker_ratings
    FOR SELECT TO anon, authenticated USING (true);
```

## Guards added

- `npm run check:sql` — a member can read the aggregate but cannot update it, a
  signed-out visitor holds no write privilege, and **every public table has RLS**.
  The last one is generic: it catches the next table that forgets.
- `npm run check:live-security` — two live probes: a signed-in member cannot
  insert a rating row, and a `PATCH` changes zero rows.

## Warnings that are not code

| Warning | Why it stays | Action |
|---|---|---|
| `email_outbox`, `payment_events` — RLS on, no policy | Intentional: `service_role` only | none |
| Unused indexes | There is no traffic yet | review after the beta |
| Leaked password protection | An Auth setting, not SQL | owner: Dashboard → Authentication → Passwords → enable |
| `uuid-ossp` in `public` | Already provided by Supabase | leave |

## Still to do

Apply `20261208000000_lock_worker_ratings.sql`, then
`npm run check:live-security` with a disposable account. Until that runs, the
live table still accepts writes.

---

# Cycle 6 — the live E2E run, and what stopped it at step one

The owner allowed two disposable production accounts, so the flow could be
exercised against the deployed project instead of only in a local SQL emulator.

## The run

`scripts/e2e-live.mjs` (`npm run e2e:live`) signs in two accounts and drives:

job → proposal → hire → milestone → deliver → accept → complete → review →
dispute → support ticket, plus the negative cases that matter (a freelancer
cannot post in a client's name, accept their own proposal, accept their own
milestone or complete a contract; a client cannot bid on their own job; a
stranger cannot read a contract, a dispute or a support thread; an accepted
milestone is final; a second review is refused; a closed ticket refuses a
reply).

## It stopped at signup, and that is the finding

```
POST /auth/v1/signup  → 429  email rate limit exceeded
GET  /auth/v1/settings → mailer_autoconfirm: false
```

Two facts, together:

1. **Email confirmation is required.** `mailer_autoconfirm = false`, so a new
   account cannot sign in until it opens a link from an email.
2. **The sender is Supabase's built-in one**, capped at a few messages an hour.
   Two signups in one hour already fail with 429.

So the first real user is fine and the second one in the same hour is not. On a
marketplace whose whole funnel starts with "create an account", that is a
launch blocker, not a test inconvenience. It also means an account can be
created and then be permanently unusable — the user never gets the link, and
until this cycle there was no way to ask for another.

## What changed in the code

`auth.js` now:

- maps the provider wording to plain sentences (`Email not confirmed`,
  `email rate limit exceeded`, `user already registered`,
  `invalid login credentials`, short password);
- **resends the confirmation email** when a sign-in fails because the address is
  unconfirmed, and says a new link is on its way.

That turns a dead end into a recoverable state. It does not remove the rate
limit — only SMTP configuration can (see `docs/SETUP.md`, "Step 0").

## What is needed to finish the run

One of:

- turn **Confirm email** off for the beta, or
- configure the Resend SMTP credentials and raise the hourly email limit,

then `npm run e2e:live` (it creates its own two accounts). The script is
committed, so the run is one command from that point.

## Status of the flow

| Step | Result |
|---|---|
| signup | **blocked** — 429, built-in sender |
| job → proposal → hire → milestone → complete → review → dispute → support | written and ready, not yet executed live |
| the same rules offline | pass (252 cases in `npm run test:local`) |
| the same rules in SQL | pass (`npm run check:sql`) |

---

# Cycle 7 — the dispute table had a second door

With the mailer still blocking a live run, the next useful thing was to attack
the record flow in SQL: load the committed schema into a real PostgreSQL and try
to reach each state by a path the app does not use.

## What was probed

Support tickets (cross-member read, reply to a stranger, reply after close),
the payment ledger (insert, read another member's rows), timesheets (duplicate
day, future date, fixed-price contract), verification (self-approval), and the
dispute lifecycle.

One door was open.

## The bug: `disputes` accepted a direct INSERT

`authenticated` held `GRANT SELECT, INSERT ON public.disputes`, and
`disputes_party_open` allowed a party to insert `status = 'open'` on an
`active` contract.

`open_contract_dispute()` does two things in one transaction: it writes the case
**and** moves the contract to `disputed`. A direct insert did only the first:

```
contract.status  → 'active'      (should be 'disputed')
disputes         → 1 open case
notifications    → both parties told a case was opened
```

`resolve_dispute()` closes a case by moving the contract from `disputed` to
`cancelled` (or back to `active` for a withdrawal) — with the contract still
`active`, that `UPDATE` matches nothing. The case could never be closed, and
the admin queue would show a dispute the contract knew nothing about.

Fixed by closing the second door:

```sql
REVOKE INSERT ON public.disputes FROM anon, authenticated;
GRANT SELECT ON public.disputes TO authenticated;
DROP POLICY IF EXISTS disputes_party_open ON public.disputes;
```

The RPC is `SECURITY DEFINER`, so it never needed the grant.

## Guard

`npm run check:sql` now asserts that a party cannot insert a dispute row
directly, on a contract that has no case yet (the earlier attempt was masked by
the one-open-case index, which is why the test builds its own contract).

## What else came back clean

| Probe | Result |
|---|---|
| a member replying to another member's support thread | refused |
| a member reading another member's thread or messages | 0 rows |
| a member inserting into `payment_transactions` | no grant |
| a member reading another member's payments | 0 rows |
| duplicate timesheet day, future date, fixed-price contract | refused |
| a member approving their own verification | trigger forces `pending` |
| a second dispute on the same contract | unique index refuses it |

## Still pending

The live E2E stays blocked on the mailer (`docs/SETUP.md`, "Step 0"). Everything
in this cycle is verified in PostgreSQL and covered by `npm run check:sql`.
