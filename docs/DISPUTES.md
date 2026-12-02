# Cancellation, disputes and project reports

How an engagement ends early, what happens when the two sides disagree, and
where a reported project is recorded. The customer-facing rules are on
`dispute-policy.html`; this page is the implementation map for whoever touches
the code next.

## States

`contract_status` has four values and every one of them is reachable:

| From | To | Who | Function |
| --- | --- | --- | --- |
| `active` | `completed` | client (or admin) | `complete_contract` |
| `active` | `cancelled` | client, freelancer (or admin) | `cancel_contract` |
| `active` | `disputed` | client, freelancer (or admin) | `open_contract_dispute(contract_id, reason)` |
| `disputed` | `active` | admin, when the case is withdrawn | `resolve_dispute(case, 'withdrawn', null)` |
| `disputed` | `cancelled` | admin | `resolve_dispute(case, outcome, note)` |

A cancelled or completed contract is final: it cannot be completed, cancelled or
disputed again. A disputed contract leaves `disputed` only through
`resolve_dispute()`, which is admin-only, because a case is closed by a person
reading the evidence, not by a button.

Cancelling also moves the job to `cancelled`. A dispute leaves the job
`in_progress` on purpose: the work has not stopped, it is under review.

## The written case

`public.disputes` is the record behind a disputed contract:

- `reason` is the opener's account, at least 20 characters. The portal asks for
  it before it calls the RPC, so a case never opens with an empty box.
- One open case per contract, enforced by a partial unique index. A resolved
  case stays as history; a new problem needs a new case.
- Only the two parties and an admin can read it. The opener is derived from
  `auth.uid()`, never taken from the caller.
- `resolution_note` is required for every outcome except `withdrawn`, because a
  member who is told "split" without a reason has not been told anything.
- The insert trigger notifies the other party; the resolve RPC notifies both.

## Layers

| Layer | File | Notes |
| --- | --- | --- |
| Schema | `docs/marketplace-schema.sql` §7h, §11b, §13 | `disputes`, `job_reports`, `open_contract_dispute`, `resolve_dispute`; `SECURITY DEFINER`, `search_path` pinned, explicit grants |
| Migration | `supabase/migrations/20261203000000_add_disputes_and_job_reports.sql` | For projects created before §7h existed |
| Supabase client | `supabase-client.js` → `Disputes.open/listForContract/listOpen/resolve`, `Reports.create/list/setStatus` | Calls the RPCs and surfaces their error text |
| Offline engine | `marketplace-local.js` → same modules | Same rules and wording; rows live in `disputes` / `job_reports` |
| Portal UI | `marketplace-dashboard.html` contract cards | `Raise a dispute` prompts for the reason; a disputed card lists the case and the outcome |
| Admin UI | `admin.html` → Disputes and Reports tabs | Resolve a case with a note; mark a report reviewed, removed or dismissed |
| Tests | `scripts/check-local-engine.mjs`, `scripts/check-sql.mjs` | Strangers, short reasons, duplicate cases, admin-only resolution, report queue |

Both engines must keep the same rules. `npm run test:local` fails if they drift,
`npm run check:sql` fails if the policies do not hold in PostgreSQL, and
`npm run test:schema` fails if the client calls an RPC the schema lacks.

## Project reports

`public.job_reports` is the "Report this project" button:

- Anyone, including a signed-out visitor, may write one row with a job id and a
  reason of at least 10 characters. The report is a signal, not an action.
- No one except an admin can read the queue, and only an admin may change its
  status (`open`, `reviewed`, `removed`, `dismissed`).
- Reporting does not close or hide a job. An admin reviews the project and uses
  the Projects tab (`close-job`) when it should come down, so the report and the
  moderation action stay separate records.
- `assets/js/report-issue.js` writes through `GahonshDB.Reports.create()` first
  and keeps the contact-message fallback for a project that has not run the
  migration.

## What the platform cannot do

Payments move directly between the client and the freelancer, so there is no
escrow balance to release, reverse or hold. A dispute records a state, a written
case and a recommendation; a refund is a transfer the freelancer makes. Do not
add UI that implies the platform can move money — `npm run test:content` fails on
`escrow`, `payment protection`, `payment-verified`, `money-back guarantee`,
`milestone funding`, `funded milestone`, `payout queue` and `money sits in`
unless the sentence negates them.

## Resolving a dispute (admin)

1. Read the contract, its milestones, its message thread and the files.
2. Open **Disputes** in `admin.html`. The case shows the opener and the reason.
3. Press **Resolve**, choose `resolved_client`, `resolved_freelancer`, `split`
   or `withdrawn`, and write a note of at least 10 characters. Both parties see
   the note.
4. `withdrawn` returns the contract to `active`; every other outcome cancels it.
5. If an account ignored the outcome, restrict it in `profiles` and note why.

The timeline lives in `dispute-policy.html` (2 business days to acknowledge,
10 business days for a written view, 7 days to appeal). Keep the two pages in
step when the policy changes.
