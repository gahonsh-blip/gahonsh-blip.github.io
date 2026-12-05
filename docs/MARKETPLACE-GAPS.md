# Gahonsh vs Upwork: what is missing, measured 4 December 2026

## The end-to-end test could not run, and that is the finding

`scripts/e2e-marketplace.py` walks the whole flow: client signs up, posts a job,
worker signs up, proposes, client accepts (contract RPC), worker uploads the
deliverable, client downloads it.

Step 1 fails today:

```
POST /auth/v1/signup -> 429
{"error_code":"over_email_send_rate_limit","msg":"email rate limit exceeded"}
```

The project still uses Supabase's built-in mailer. That mailer allows only a
small number of auth emails per hour, so **a new client or worker cannot
register at all** once the hourly budget is gone. Nothing else in the flow can
be exercised until this is fixed, and a launch that invites 100 workers would
hit it within minutes.

### The fix (owner, 2 minutes, dashboard only)

1. Supabase -> Authentication -> Emails -> SMTP settings: add a real SMTP
   provider (Brevo, Resend, Gmail SMTP all have free tiers).
2. Or, if you want instant signup without confirmation mail:
   Authentication -> Providers -> Email -> turn off "Confirm email".
3. Re-run `python3 scripts/e2e-marketplace.py` and expect 9/9 PASS.

## What the site already has

- jobs, proposals, contracts, contract milestones, messages, notifications
- storage bucket `job-attachments` with signed downloads
- file_transfers rows, VirusTotal scanning rule, magic-byte and size checks
- ratings, success score, verification requests, timesheets (SQL pending apply)
- fees page with calculator, dispute policy, job reporting
- admin dashboard for the owner

## What Upwork has that Gahonsh still does not

| Capability | Why it matters | State |
| --- | --- | --- |
| Working signup at volume | Without it nothing else is reachable | **Broken (429)** |
| Funded escrow + milestone release | The trust core of every paid contract | Built 5 Dec: webhook-only funding, owner release/refund, accepted-milestone gate; not live (no provider keys) |
| Payment gateway (UPI/card) | Money cannot move today | Built 5 Dec: `create-payment-order` + gated **Fund escrow** button; needs owner keys/KYC |
| Automatic payout to worker | Worker waits on a manual transfer | Partial: `payout_accounts` + `release_escrow` record; transfer API not connected |
| Hourly timesheet approval | Needed for hourly contracts | SQL written, not applied |
| Skill tests / verified badges | Client confidence | Partial (verification requests only) |
| Saved searches + job alerts | Worker retention | Missing |
| Proposal templates, availability calendar | Reduces friction | Missing |
| Connects/limits (deliberately skipped) | Upwork charges to apply; Gahonsh chose not to | By design |
| Talent matching / invites | Faster hire | Partial (invitations table exists) |
| Dispute review console | Owner decides with evidence | Built (admin **Disputes** tab) |

## Order that actually unblocks a launch

1. Fix signup (SMTP or confirmations off) and re-run the e2e test to 9/9.
2. Apply `supabase/migrations/20261211000000_add_escrow_and_payouts.sql`,
   `supabase/migrations/20261212000000_harden_payment_event_statuses.sql` and
   `supabase/migrations/20261213000000_add_payment_order_reservations.sql` and the
   earlier verification/timesheet migrations.
3. Set the Razorpay test keys and deploy `create-payment-order` +
   `payment-webhook`; then run the test-mode escrow flow in
   `docs/PAYMENTS-GO-LIVE.md` Step 4.
4. Only then invite workers and agencies: an invite to a site whose signup
   returns 429 costs the relationship.

## Verified 4 December 2026 — 9/9 end to end

Real accounts on the live project, real bytes in storage:

1. client signup - PASS
2. worker signup - PASS
3. client posts a job - PASS
4. worker sends a proposal - PASS
5. client accepts, contract created with status active - PASS
6. worker uploads the deliverable to job-attachments - PASS
7. file_transfers row written - PASS
8. client creates a signed download link - PASS
9. client downloads the file, 22 bytes, byte-for-byte match - PASS

Run it again with: python3 scripts/e2e-marketplace.py

## Re-verified 5 December 2026 — 9/9 again

The same `python3 scripts/e2e-marketplace.py` run against the live project
passed 9/9 again (job `7e5abadd-525e-4057-8f4d-373dae6810a6`, contract
`01a7d98d-1a21-4378-8a40-5d359c1c1769`, 22-byte download byte-for-byte).
`npm run check:live` found all 41 objects and 197 columns, and
`npm run audit:live` found 0 structural problems on 16 pages. Full evidence in
[TEST-REPORT-2026-12-05.md](TEST-REPORT-2026-12-05.md).
