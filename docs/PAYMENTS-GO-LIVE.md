# Payments: the go-live runbook

Status on 11 December 2026: **the escrow state machine and Razorpay Edge Functions are deployed, and offline tests cover their state transitions. A merchant test transaction, webhook delivery and Route payout have not yet been verified because the owner test secrets and linked test account are not available to this workspace. No money movement is claimed.**

A release is not a payout. `escrow_state = 'released'` means the owner approved
the release; `payout_state = 'paid'` means the provider reported a transfer or
the owner recorded a bank reference. The portal reads both. See
[PAYMENT-READINESS-AUDIT-2026-12-05.md](PAYMENT-READINESS-AUDIT-2026-12-05.md)
for the full lifecycle audit, and
[RAZORPAY-TEST-MODE.md](RAZORPAY-TEST-MODE.md) for the test-mode setup,
test cards, webhook events and troubleshooting.

This file is the ordered procedure to turn real money on. It exists because the
last step needs the owner's merchant account and secret keys, which must never
be committed to this repository or pasted into a chat. Everything that can be
done safely without those keys is done and tested.

Read [PAYMENTS-DECISION.md](PAYMENTS-DECISION.md) first: it compares Razorpay
Route, Stripe Connect and record-only, and recommends Razorpay Route first for an
Indian owner-operator.

## Owner action required before provider testing

The deployed order function requires `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_MODE=test`. The webhook function requires `PAYMENT_WEBHOOK_SECRET` and `PAYMENT_PROVIDER_NAME=razorpay`. Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions.

Set these in Supabase Dashboard → Edge Functions → Secrets (or with the Supabase CLI). Use only `rzp_test_` credentials first. Never paste key values into ChatGPT or commit them. Then register the webhook URL for `payment-webhook` in the Razorpay Test Mode dashboard and use the same webhook signing secret. A test Route linked account is required to exercise transfers. Test keys do not prove a live bank payout; live mode requires the appropriate KYC and provider activation.

## What is built today

| Layer | State | Evidence |
| --- | --- | --- |
| `payment_transactions` ledger | Live, RLS on, parties + admin read only | `npm run check:sql` |
| `payment_events` raw provider events | Live, RLS on, no policy, service-role only | `npm run check:sql` |
| `platform_fee()` | Live, 2%, computed on the server | `npm run check:sql` |
| `record_payment()` | Live, owner-only, parties derived from the contract | `npm run check:sql` |
| `record_payment_event()` | Live, service-role only, idempotent; funds only a matching captured amount; refunds/releases only on processed events | `npm run check:sql` |
| `payment_orders` + `reserve_payment_order()` | Built, service-role only, one open checkout per contract (atomic partial unique index) | `npm run check:sql` |
| `contracts.escrow_state` + amount/time columns | Built, `DEFAULT 'none'`, only the webhook or the owner moves it | `npm run check:sql` |
| `release_escrow()` / `refund_escrow()` | Built, owner-only, funded-only, written note, release needs an accepted milestone; a release records `payout_state = 'pending'` and the 2% fee | `npm run check:sql` |
| `payout_state` + payout proof columns | Built, `DEFAULT 'none'`; only a provider transfer event or `confirm_payout()` moves it to `paid` | `npm run check:sql` |
| `confirm_payout()` | Built, owner-only, released-only, reference + note; records a payout made outside the platform | `npm run check:sql` |
| `admin_payment_issues()` | Built, owner-only reconciliation queue: pending/failed payouts, refunds after a payout, held escrow on completed work, stale checkouts | `npm run check:sql` |
| `payout_accounts` + `set_payout_account()` | Built, owner-only write, freelancer reads own row | `npm run check:sql` |
| `payment-webhook` Edge Function | Built, HMAC-SHA256, native Razorpay headers and body mapped; `payment.failed` frees the reservation | `npm run test:payments`, `npm run check:sql` |
| `create-payment-order` Edge Function | Built, keys from the environment, amount from the contract, caller must be the client, test/live mode guard, automatic capture | `npm run test:payments`, `npm run test:razorpay` |
| Portal **Fund escrow** button | Built, shown only when the order function answers `enabled: true`; test mode is labelled and the page waits for the webhook | browser, `npm run test:razorpay` |
| Checkout / payout provider connected | **Not yet provider-verified** — deployed Edge Functions still need the owner's Razorpay test keys, webhook secret and Route test linked account. Live money additionally requires completed merchant/freelancer KYC and live keys. | [RAZORPAY-TEST-MODE.md](RAZORPAY-TEST-MODE.md) |

No page claims escrow protection, payment protection or a funded milestone.
The word "escrow" is allowed only because the schema implements it; a strong
protection claim still fails `npm run test:content`.

## Why the escrow columns are safe now

An earlier draft was removed because a `funded` flag a browser could set is a
promise that money arrived. That objection is still right, and the current
design answers it:

- **Only the webhook funds.** `record_payment_event()` is `service_role` only.
  A member and an admin cannot execute it, and there is no `fund_escrow` RPC.
  `payment.captured` / `order.paid` move `none` -> `funded`; `payment.authorized`
  records the event but does **not** fund, because an authorization is a hold,
  not a capture.
- **Only a processed event refunds or releases.** `refund.processed` (or a
  refund whose entity status is `processed`) moves `funded` -> `refunded`.
  `refund.created` while pending and `refund.failed` record the event and change
  nothing. `transfer.processed` moves `funded` -> `released`; `transfer.failed`,
  `transfer.cancelled` and `transfer.reversed` change nothing. A partial refund
  (less than the escrow amount) also records and notifies without marking the
  whole contract refunded.
- **The amount must match the contract.** A captured amount that differs from
  `contracts.agreed_amount` by more than a paisa records the event, funds
  nothing, and notifies both parties. The order is created from that same
  column, so a mismatch means a different order or a tampered request.
- **One open checkout per contract, enforced atomically.** `create-payment-order`
  calls `reserve_payment_order()`, which inserts an `open` row in
  `payment_orders`. A partial unique index on `(contract_id) WHERE status =
  'open'` makes the insert itself the lock: a concurrent request gets `NULL` and
  a `409`, so two orders cannot exist at once. The webhook marks the row `paid`
  when escrow funds; a provider failure marks it `cancelled`; a row older than
  30 minutes is expired before the next insert, so an abandoned checkout can be
  retried.
- **The owner's own release is gated.** `release_escrow()` requires an accepted
  milestone and a 10-character note; `refund_escrow()` requires the same note.
  Both refuse a contract that is not `funded`, so a second call cannot
  double-release.
- **A release is not a payout.** `release_escrow()` sets `payout_state =
  'pending'` and records the net amount and the 2% fee. Only
  `transfer.processed` or `confirm_payout()` sets `payout_state = 'paid'` with a
  reference. A failed transfer sets `failed` and notifies both parties. The
  portal must never render "paid" from `escrow_state` alone.
- **The amount is not invented.** Only `escrow_state` has a `DEFAULT`. The
  amount, funded time and reference are written by the event; a migration leaves
  them `NULL`.
- **The browser never sends an amount.** `create-payment-order` reads
  `contracts.agreed_amount`, converts to paise once, and returns only the public
  key id and order id. The key secret never leaves the function.

## The four acceptance tests

Run these before and after any payment change. All four pass today.

1. **Database rules** — `npm run check:sql`
   Expect the existing payment cases plus: `a captured payment funds escrow`,
   `a duplicate provider event cannot change the funded amount`,
   `an authorization alone does not fund escrow`, `a member cannot release
   escrow`, `escrow release needs an accepted milestone`, `escrow release needs
   a written reason`, `the owner releases a funded escrow after a milestone is
   accepted`, `a released escrow cannot be released again`, `a member cannot
   refund escrow`, `the owner refunds a funded escrow`, `a pending or failed refund does not
   move escrow`, `a processed provider refund moves a funded escrow to
   refunded`, `a partial refund leaves the escrow funded`, `a captured amount
   that differs from the agreed amount does not fund`, `a failed transfer does
   not release escrow`, `a processed transfer releases escrow`, `a release
   records a pending payout, not a paid one`, `a processed transfer records the
   payout reference`, `a failed transfer marks the payout failed without hiding
   the release`, `a member cannot confirm a payout`, `the owner records a manual
   payout with a reference`, `a contract released before the migration can
   record its payout`, `a capture without notes funds through the order
   reservation`, `a non-INR capture does not fund escrow`, `a refund without notes resolves the
   contract from the captured payment`, `a member cannot read
   the payment issue queue`, `the payment issue queue reports a failed payout`,
   `the payment issue queue reports a release without payout proof`, `a member
   cannot set a payout account`, `a payout account belongs to a freelancer`, `the
   freelancer reads their own payout account`, `a stranger reads no payout
   account`, `a signed-out visitor cannot read payout accounts`, then `sql check
   passed.`
2. **Webhook and order function** — `npm run test:payments`
   Expect: a signed body verifies; a tampered body, wrong secret, malformed
   header and empty secret are refused; the Razorpay header/body shape maps to
   the same `(provider, event_id)` record; the order function reads its keys
   from the environment, refuses without them, verifies the caller, reads the
   amount from the contract, requires the contract client and returns no secret;
   no provider key is committed.
3. **No false claim** — `npm run test:content`
   Expect: `content check passed: 23 pages verified.`
4. **Live surface** — signed-out probes. Use the real publishable key and read
   the response **body**, not only the status: a missing key would be rejected
   at the API gateway with `401` too, so status alone proves nothing. Expect
   `payment_transactions`, `payment_events`, `payout_accounts`, `record_payment`,
   `record_payment_event`, `release_escrow`, `refund_escrow` and
   `set_payout_account` to answer `401` **with a PostgREST permission error**
   (`code` `42501` / `permission denied`). Confirm the objects exist separately
   with `npm run check:live`, which lists every object and column. A gateway
   rejection must not pass this check.

## Go-live checklist

Owner actions are marked **(owner)**; they need the merchant account or a
secret and cannot be done from this repository.

### Step 0 — open the provider account (owner)

1. Choose Razorpay Route (recommended) or Stripe Connect.
2. Complete business KYC (PAN, GST, bank proof for India).
3. Get **test-mode** keys first. Do not use live keys until step 4 passes.

### Step 1 — set the secrets in Supabase (owner)

```bash
supabase secrets set PAYMENT_PROVIDER_NAME=razorpay
supabase secrets set PAYMENT_WEBHOOK_SECRET=<the provider signing secret>
supabase secrets set RAZORPAY_KEY_ID=<test key id>
supabase secrets set RAZORPAY_KEY_SECRET=<test key secret>
```

Never put any of these in `supabase-config.js`, a page, a migration or a commit.
`npm run test:payments` fails the build on a key-shaped string.

### Step 2 — apply the migrations

```bash
psql "$SUPABASE_DB_URL" -f supabase/migrations/20261210000000_add_portfolio_link.sql
psql "$SUPABASE_DB_URL" -f supabase/migrations/20261211000000_add_escrow_and_payouts.sql
psql "$SUPABASE_DB_URL" -f supabase/migrations/20261212000000_harden_payment_event_statuses.sql
psql "$SUPABASE_DB_URL" -f supabase/migrations/20261213000000_add_payment_order_reservations.sql
psql "$SUPABASE_DB_URL" -f supabase/migrations/20261214000000_payment_payout_proof.sql
psql "$SUPABASE_DB_URL" -f supabase/migrations/20261215000000_payment_failed_checkout.sql
```

Or paste `docs/marketplace-schema.sql` into the Supabase SQL editor; it is
idempotent. Then run `npm run check:live` and `npm run check:live-security`.
The admin page shows a setup gap instead of an empty escrow block when the
columns are missing.

### Step 3 — deploy the two functions

```bash
supabase functions deploy payment-webhook --no-verify-jwt
supabase functions deploy create-payment-order
```

`payment-webhook` is called by the provider, so it must not require a Supabase
JWT; it verifies the provider signature itself. `create-payment-order` **must**
require the caller's JWT and does.

Point the Razorpay dashboard webhook at
`https://<project>.supabase.co/functions/v1/payment-webhook` and subscribe to
`payment.captured`, `payment.authorized`, `payment.failed`, `refund.created`
and `transfer.processed`. The signing secret is `PAYMENT_WEBHOOK_SECRET`.

### Step 4 — test mode end to end (owner + agent)

1. Two real test accounts, one client and one freelancer.
2. Client opens **Fund escrow** on an active contract and pays in test mode.
3. Exactly one `payment_events` row, and the contract moves to `funded` only
   after the verified webhook. A replayed event returns `false` and writes
   nothing.
4. The client accepts a milestone; the owner releases escrow from **Admin ->
   Payments**. The contract moves to `released`, but `payout_state` is
   `pending`, not `paid`. The portal must say **"Release approved — payout not
   yet confirmed"**.
5. Transfer the net amount in the Razorpay test dashboard with
   `notes.contract_id`, or record a bank transfer with **Record payout** in
   **Admin -> Payments**. Expected: `payout_state = 'paid'` with a reference.
   A failed transfer must show `failed` and notify both parties.
6. Refund the next test payment from the Razorpay dashboard; the contract moves
   to `refunded`. A refund after a payout must appear as a critical issue in
   **Payment health**.
7. Re-run the four acceptance tests above.

Only then switch to live keys. First stop new checkouts and wait for every
open test order and webhook delivery to settle. Use a separate test project, or
reconcile every test-funded contract before the switch: a test-funded contract
must never be released or transferred against live money. Set
`RAZORPAY_MODE=live`, rotate to `rzp_live_` keys and the live webhook secret,
and disable the test webhook.

## Rollback

The ledger is append-only and the escrow columns default to `none`, so turning
the feature off is a UI switch, not a data repair. If a webhook is misconfigured,
it answers `503` and records nothing; if a duplicate arrives,
`record_payment_event()` returns `false` and writes nothing. The portal hides
**Fund escrow** unless `create-payment-order` answers `enabled: true`, so an
unconfigured deployment never offers a checkout that cannot succeed.

## Open questions still owned by the owner

1. Razorpay Route or Stripe Connect?
2. Sole proprietor or private limited company?
3. What is the platform fee? (2% is the current `platform_fee()` default.)
4. Who arbitrates a dispute, and is TDS withheld on payouts?
5. Is the freelancer paid on each accepted milestone, or once at completion?
