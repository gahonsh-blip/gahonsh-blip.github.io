# Payments: the go-live runbook

Status on 5 December 2026: **the record layer is live and verified; no provider
is connected; escrow is intentionally absent.**

This file is the ordered procedure to turn real money on. It exists because the
last step needs the owner's merchant account and secret keys, which must never
be committed to this repository or pasted into a chat. Everything that can be
done safely without those keys is done and tested.

Read [PAYMENTS-DECISION.md](PAYMENTS-DECISION.md) first: it compares Razorpay
Route, Stripe Connect and record-only, and recommends Razorpay Route first for an
Indian owner-operator.

## What is live today

| Layer | State | Evidence |
| --- | --- | --- |
| `payment_transactions` ledger | Live, RLS on, parties + admin read only | `npm run check:sql` |
| `payment_events` raw provider events | Live, RLS on, no policy, service-role only | `npm run check:sql` |
| `platform_fee()` | Live, 2%, computed on the server | `npm run check:sql` |
| `record_payment()` | Live, owner-only, parties derived from the contract | `npm run check:sql` |
| `record_payment_event()` | Live, service-role only, idempotent on `(provider, event_id)` | `npm run check:sql` |
| `payment-webhook` Edge Function | Written, HMAC-SHA256 verified, refuses without its secret | `npm run test:payments` |
| Checkout / escrow / payout | **Not built** | this document |

No page claims escrow, payment protection or a funded milestone;
`npm run test:content` fails the build if one does.

## Why escrow columns are not added yet

An earlier draft added `escrow_state`, `escrow_amount`, `escrow_funded_at`,
`escrow_released_at`, `payout_due_at` and `fund_escrow` / `release_escrow`
RPCs. They were removed, and the reason is still correct:

> Gahonsh has no payment provider, no page claims to hold funds, and a `funded`
> state that records a transfer nobody made is a false record.

A `funded` flag that a browser or an admin can set is a promise that money
arrived. Until a provider webhook is the **only** thing that can set it, the
column would lie. So it waits for step 2 below.

## The four acceptance tests

Run these before and after any payment change. All four pass today.

1. **Database rules** — `npm run check:sql`
   Expect: `a member cannot record a payment`, `the fee is 2% of the amount`,
   `the parties come from the contract, not the caller`, `a stranger reads no
   payment`, `a signed-out visitor cannot read payments`, `a new provider event
   is recorded once`, `a member cannot execute record_payment_event`,
   `a member cannot read raw provider events`, then `sql check passed.`
2. **Webhook signature and secrets** — `npm run test:payments`
   Expect: a signed body verifies; a tampered body, wrong secret, malformed
   header and empty secret are refused; the handler reads its secret from the
   environment, refuses to run without one, verifies before parsing; no provider
   key is committed.
3. **No false claim** — `npm run test:content`
   Expect: `content check passed: 23 pages verified.`
4. **Live surface** — signed-out probes. Use the real publishable key and read
   the response **body**, not only the status: a missing key would be rejected
   at the API gateway with `401` too, so status alone proves nothing. Expect
   `payment_transactions`, `payment_events`, `record_payment` and
   `record_payment_event` to answer `401` **with a PostgREST permission error**
   (`code` `42501` / `permission denied`). Confirm the objects exist separately
   with `npm run check:live`, which lists every object and column. A gateway
   rejection must not pass this check.

## Go-live checklist

Owner actions are marked **(owner)**; they need the merchant account or a
secret and cannot be done from this repository.

### Step 0 — open the provider account (owner)

1. Choose Razorpay Route (recommended) or Stripe Connect.
2. Complete business KYC (PAN, GST, bank proof for India).
3. Get **test-mode** keys first. Do not use live keys until step 5 passes.

### Step 1 — set the secrets in Supabase (owner)

```bash
supabase secrets set PAYMENT_PROVIDER_NAME=razorpay
supabase secrets set PAYMENT_WEBHOOK_SECRET=<the provider signing secret>
supabase secrets set RAZORPAY_KEY_ID=<test key id>
supabase secrets set RAZORPAY_KEY_SECRET=<test key secret>
```

Never put any of these in `supabase-config.js`, a page, a migration or a commit.
`npm run test:payments` fails the build on a key-shaped string.

### Step 2 — add the escrow schema, webhook-write only

Add a migration that:

- adds `escrow_state` to `contracts` with `DEFAULT 'none'`
  (`none`/`funded`/`released`/`refunded`), plus `escrow_amount`,
  `escrow_funded_at`, `escrow_released_at` and `payout_due_at` as nullable
  columns with **no** default — a literal `'none'` default on a numeric or
  timestamp column fails the migration;
- adds **no** `fund_escrow` / `release_escrow` RPC callable by a member;
- lets only `record_payment_event()` (service-role) move `escrow_state` to
  `funded`, after it has written the verified event;
- indexes every new foreign key and keeps every policy wrapping
  `(select auth.uid())`.

Then `npm run check:sql` must still pass, including a new case that a client and
an admin cannot set `funded` directly.

### Step 3 — provider adapter Edge Function

Add `supabase/functions/create-payment-order` that:

- reads the key id and secret from the environment and answers `503` when either
  is missing;
- requires a signed-in caller and checks the caller is the contract's client;
- computes the amount **from the contract on the server**, never from the
  request body;
- returns only the public key id and the provider order id, never the secret.

### Step 3b — map the inbound Razorpay webhook

The existing `payment-webhook` handler expects a generic event with top-level
`id` and `type`, and reads the signature from `x-payment-signature` or
`stripe-signature`. A **native Razorpay** request is different and would be
rejected today:

| Razorpay sends | Handler expects |
| --- | --- |
| `X-Razorpay-Signature` header | `x-payment-signature` / `stripe-signature` |
| event id in `x-razorpay-event-id` header | top-level `id` |
| event name in the `event` field | top-level `type` |
| payload under `payload` | the whole body |

So before Step 5, add a Razorpay branch to the handler that:

- verifies `X-Razorpay-Signature` as an HMAC over the **raw** body before
  parsing, using `PAYMENT_WEBHOOK_SECRET`;
- takes the event id from `x-razorpay-event-id` and the type from `event`;
- calls `record_payment_event(provider, eventId, eventType, payload)` with the
  mapped values, so the `(provider, event_id)` idempotency still holds;
- keeps the existing `503` when the secret is missing and the `401` on a bad
  signature.

Add a case to `npm run test:payments` for the Razorpay header and body shape, so
a provider change cannot silently break inbound events.

### Step 4 — UI, only after step 2 exists

Add **Pay** on an accepted contract and a **Settled** badge that reads
`escrow_state`. Do not use the word "funded" until a webhook has set it. Update
`terms.html` refund rules before the first real charge.

### Step 5 — test mode end to end (owner + agent)

1. Two real test accounts, one client and one freelancer.
2. Client pays a milestone in test mode.
3. Exactly one `payment_events` row, and the contract moves to `funded` only
   after the verified webhook.
4. Release pays the freelancer minus the 2% fee.
5. Re-run the four acceptance tests above.

Only then switch to live keys.

## Rollback

The ledger is append-only and the escrow columns default to `none`, so turning
the feature off is a UI switch, not a data repair. If a webhook is misconfigured,
it answers `503` and records nothing; if a duplicate arrives, `record_payment_event()`
returns `false` and writes nothing.

## Open questions still owned by the owner

1. Razorpay Route or Stripe Connect?
2. Sole proprietor or private limited company?
3. What is the platform fee? (2% is the current `platform_fee()` default.)
4. Who arbitrates a dispute, and is TDS withheld on payouts?
