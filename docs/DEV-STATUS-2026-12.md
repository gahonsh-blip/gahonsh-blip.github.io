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
npm run check:sql        # needs: npm i --no-save @electric-sql/pglite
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
