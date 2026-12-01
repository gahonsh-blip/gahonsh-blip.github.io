# Trust layer: fees, escrow, payouts, disputes

Built from the December 2026 marketplace research. The finding that mattered:
clients and freelancers do not want the same thing, so a marketplace wins by
fixing the shared pain — unclear fees, unfunded work, and a dispute path nobody
trusts.

## 1. Published fee policy (no surprises)

| Side | Fee | Notes |
| --- | --- | --- |
| Client | 0% on the first project, 0% under the launch policy | No contract initiation fee |
| Freelancer | 2% of the project amount | No minimum, no charge for proposals |

There are no connects, credits or paid bids. A freelancer is never charged for
the chance to be considered, which is the main complaint about the incumbent
platforms in the research.

Live calculator: `fees.html` — client total, freelancer fee, net payout, and an
INR conversion at an explicit rate.

## 2. Funded escrow

`supabase/migrations/20261203000000_add_escrow_disputes_reports.sql` adds:

- `contracts.escrow_state` — `unfunded` → `funded` → `released` / `refunded` / `disputed`
- `contracts.escrow_amount`, `escrow_funded_at`, `escrow_released_at`, `payout_due_at`
- `fund_escrow(contract_id, amount)` — client only, sets a 3-day payout window
- `release_escrow(contract_id)` — client only, only from `funded`
- `open_dispute(contract_id, reason)` — either party, freezes the escrow

Work does not start against an unfunded contract, so "client disappears" and
"freelancer disappears" both stop being cheap.

## 3. Payout timeline (published, not implied)

Day 0 acceptance → 3-day review window → payout queued → bank/UPI credit in
1–3 days, international transfer 2–5 days. If a payout passes `payout_due_at`
without arriving, it is a support case with the contract attached.

## 4. Disputes

`public.disputes` holds one row per case: contract, opener, reason (20+ chars),
status (`open`, `under_review`, `resolved_client`, `resolved_freelancer`,
`split`, `withdrawn`), resolution note and timestamp. RLS lets only the two
parties of the contract read or open one.

## 5. Fake job control

`public.job_reports` records a report against a job with an optional reporter
email, readable by admins only. The button lives on `job-details.html`
("Report this project") and writes through `assets/js/report-issue.js`.

The script writes `job_reports` when the migration is applied and falls back to
`contact_messages` (source `job-report`) on the current schema, so a report is
never silently lost while the migration is pending.

## 6. India: INR, GST and TDS

Explained on `fees.html`: INR payouts by bank or UPI, GSTIN on the profile,
Form 16A for TDS under 194J, and the USD→INR rate shown on the contract rather
than applied silently.

## Migration status

The SQL file is committed but **not yet applied** to the live database: this
environment has no working service-role credential for the production project
(the stored values are a publishable key, not a service key). Apply it once in
the Supabase SQL editor for project `evdpmombgymthzqegqwr`:

1. Open the project → SQL Editor → New query
2. Paste the contents of `supabase/migrations/20261203000000_add_escrow_disputes_reports.sql`
3. Run, then check `select escrow_state, count(*) from contracts group by 1;`

Until it runs, the fee calculator, payout timeline, dispute policy and job
reporting all work; the escrow RPCs do not exist yet.
