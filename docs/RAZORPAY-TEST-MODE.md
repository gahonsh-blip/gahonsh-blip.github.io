# Razorpay test mode: the runbook

Status on 11 December 2026: **the test-mode integration is deployed and covered by offline suites, but no provider checkout or webhook transaction has been run. The owner still needs to add the test keys, register the webhook and create a Route test linked account.**

Test mode is how the escrow path is proven before a real rupee moves. It uses a
separate `rzp_test_` key pair, a separate webhook secret, and simulated card or
UPI payments. It does not move real money, and it does not prove that a live
payout reaches a bank account.

Read [PAYMENTS-GO-LIVE.md](PAYMENTS-GO-LIVE.md) first. This file is the
test-mode half of that procedure.

## What the code does now

- **Mode guard.** `create-payment-order` reads `RAZORPAY_MODE` (`test` by
  default). A `rzp_test_` key is refused in live mode, a `rzp_live_` key is
  refused in test mode, and an unknown mode is refused. A deployment that
  forgets the variable cannot take a real payment by accident.
- **Automatic capture.** The order body sends `payment: { capture: 'automatic' }`. Without it
  a test payment can stop at `payment.authorized`; the webhook treats an
  authorization as a hold, so the escrow would never fund even though checkout
  showed a success screen.
- **A failed checkout frees the slot.** `payment.failed` cancels the open
  `payment_orders` reservation, so the client can retry immediately instead of
  waiting 30 minutes for the expiry. It never touches the escrow.
- **The page waits for the webhook.** A successful checkout is not treated as
  funded. The portal says "Payment received. Confirming with the provider…",
  polls its own contract for up to 45 seconds, and only then says "Escrow
  funded". A dismissed or failed checkout re-enables the button.
- **The page labels test money.** A test-mode deployment shows a `TEST MODE`
  badge beside **Fund escrow** and the checkout description says test mode.

The offline proof is `npm run test:razorpay` plus `npm run check:sql`; neither
needs a provider account.

## 1. Prerequisites

1. The payout-proof migration is applied, then the failed-checkout migration:
   `supabase/migrations/20261214000000_payment_payout_proof.sql`,
   `supabase/migrations/20261215000000_payment_failed_checkout.sql`
   (or the full idempotent `docs/marketplace-schema.sql`).
2. `npm run check:live` reports no missing payment objects.
3. You can sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com)
   and switch it to **Test Mode**.
4. The Supabase CLI is linked to the project.

## 2. Create test keys

In the Razorpay Dashboard, switch to **Test Mode** → **Account & Settings** →
**API Keys** → **Generate Key**. Copy:

- **Key ID** — starts with `rzp_test_`.
- **Key Secret** — shown once.

Never put either value in this repository, a page, a migration, or a chat.
They belong only in the Edge Function environment. The deployed order function reads
`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_MODE=test`; the webhook
reads `PAYMENT_WEBHOOK_SECRET` and `PAYMENT_PROVIDER_NAME=razorpay`.

## 3. Set the Edge Function secrets

```bash
supabase secrets set \
  RAZORPAY_MODE=test \
  RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx \
  RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxxxxxx \
  PAYMENT_PROVIDER_NAME=razorpay \
  PAYMENT_WEBHOOK_SECRET=choose-a-long-random-string
```

`PAYMENT_WEBHOOK_SECRET` is the secret you will also enter in the Razorpay
webhook form in step 5. It is not the API key secret.

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided
to Edge Functions by Supabase; do not set them by hand.

## 4. Deploy the two functions

```bash
supabase functions deploy create-payment-order
supabase functions deploy payment-webhook --no-verify-jwt
```

`payment-webhook` must skip JWT verification because Razorpay calls it without
a Supabase session; its HMAC signature is the authentication.

Check the order function:

```bash
curl -s "https://<project-ref>.supabase.co/functions/v1/create-payment-order" \
  -H "apikey: <publishable-key>"
# {"enabled":true,"mode":"test"}
```

A `503` means a key is missing, `RAZORPAY_MODE` does not match the key prefix,
or the payment tables are not migrated. The function also probes
`payment_orders` and `contracts.escrow_state`; an un-migrated project answers
`{"enabled":false,"error":"Payment tables are not migrated..."}` and the
**Fund escrow** button stays hidden.

## 5. Register the webhook

In Razorpay Dashboard → **Test Mode** → **Account & Settings** → **Webhooks** →
**Add New Webhook**:

- **URL:** `https://<project-ref>.supabase.co/functions/v1/payment-webhook`
- **Secret:** the same `PAYMENT_WEBHOOK_SECRET`
- **Active events:**
  - `payment.captured`
  - `payment.failed`
  - `refund.processed`
  - `refund.failed`
  - `transfer.processed`
  - `transfer.failed`
  - `transfer.reversed`

The function reads `X-Razorpay-Signature` and `X-Razorpay-Event-Id`. It verifies
the signature over the raw body before parsing, stores the event once, and
calls `record_payment_event()`. A wrong secret returns `401`; a missing secret
returns `503`.

## 6. Run one test payment

1. Sign in as the **client** on the deployed site.
2. Open **Portal → Contracts** and find an `active` contract with no escrow.
3. The **Fund escrow** button carries a `TEST MODE` badge. Click it.
4. In Razorpay Checkout, use a documented test method:
   - **Card:** `4111 1111 1111 1111`, any future expiry, any CVV.
   - **Mastercard:** `5241 8100 0000 0000`, any future expiry, any CVV.
   - **UPI success:** `success@razorpay`.
   - **UPI failure:** `failure@razorpay`.
   The current list is at
   [Razorpay test cards and UPI](https://razorpay.com/docs/payments/payments/test-card-details/).
5. On success the page says **Payment received. Confirming with the provider…**
   and then **Escrow funded** once the webhook lands.

Confirm in the database:

```sql
select id, escrow_state, escrow_amount, escrow_funded_at
from public.contracts
where id = '<contract-id>';

select provider_order_id, status, amount, created_at
from public.payment_orders
where contract_id = '<contract-id>';
```

Expect `escrow_state = 'funded'`, the agreed amount, and the order
`status = 'paid'`.

Use a **fresh active contract for each scenario**. A funded contract cannot be
funded again, a refunded contract cannot be released, and a paid payout cannot
be replayed; reusing one contract makes the later checks look broken.

### Test the failure path

Use `failure@razorpay`, or a card test that fails, on a fresh contract. Expect:

- checkout shows a failure,
- the page says **Payment failed** and re-enables the button,
- `payment_orders.status = 'cancelled'`,
- `contracts.escrow_state` stays `none`,
- a retry can start immediately.

### Test the refund path

Refund the test payment from the Razorpay Dashboard (Test Mode → Payments →
Refund). Expect `refund.processed` to move the contract to
`escrow_state = 'refunded'` and a notification to both parties. A pending or
failed refund must leave it `funded`.

### Test the payout path

A test-mode **transfer** needs a Route test linked account:

1. Create a test linked account in Razorpay Route (Test Mode).
2. Put its `acc_...` id on the freelancer's `payout_accounts` row through the
   owner tooling.
3. Release the escrow from the portal/admin page (this sets
   `payout_state = 'pending'`).
4. Make a test transfer from the Razorpay Dashboard. Put
   `contract_id: <contract-id>` in the transfer notes, because the webhook
   resolves the contract from that note.
5. Expect `transfer.processed` to set `payout_state = 'paid'` and store the
   transfer reference. A failed/reversed transfer sets `failed` and notifies
   both parties; a failure after a confirmed payout keeps `paid` visible for
   reconciliation.

If the dashboard does not expose a test transfer for the account, use the
owner-only **Record payout** action with the test reference. That records the
proof; it does not move money.

## 7. What test mode cannot prove

- **A real bank credit.** A test transfer is simulated. Only a small live payout
  proves the linked account, KYC and settlement path.
- **UPI cancellation.** Razorpay documents that a cancelled UPI payment in test
  mode can be recorded as successful. Test cancellation on a card or in live
  mode, not with test UPI.
- **Live webhook delivery under load.** Test mode is low volume. Watch the first
  live payment's webhook delivery in the Supabase function logs.
- **Provider fees and settlement timing.** The 2% platform fee is ours; the
  provider's own fee and settlement schedule are separate.
- **Cancelling the provider order after a failure.** A failed checkout frees
  the local reservation so the client can retry, but the platform does not call
  the provider to cancel the old order. A late capture can still arrive. The
  webhook marks the captured order paid, not the retry, but the reservation
  table is not a full ledger of both captures: use the provider dashboard's
  payment ids to identify them. Do **not** refund the duplicate from the
  contract-level dashboard. A refund event names the contract, not the payment,
  so it can mark the original escrow refunded; the webhook refuses that only
  when the refund carries the other payment id. Use the Razorpay dashboard or
  provider support, then record the outcome by hand. `npm run check:sql` pins
  the record-keeping half.

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `503` from `create-payment-order` | Key missing, or key prefix does not match `RAZORPAY_MODE` | Set a `rzp_test_` key with `RAZORPAY_MODE=test`; redeploy |
| `Fund escrow` hidden | The GET answers `enabled:false` or the function is unreachable | Check the function URL and secrets |
| `503` "Payment tables are not migrated" | The project has keys but not the escrow/payout migration | Apply `20261214000000_payment_payout_proof.sql` and `20261215000000_payment_failed_checkout.sql` |
| Checkout opens, escrow stays `none` | Webhook not registered, wrong secret, or the event is only `payment.authorized` | Check the webhook delivery log; confirm `payment.capture` is `automatic` in the order |
| `401` in the webhook log | `PAYMENT_WEBHOOK_SECRET` differs from the dashboard secret | Set the same value, redeploy if needed |
| `409` "payment already in progress" | An open reservation is younger than 30 minutes | Send `payment.failed` from a failed checkout, or wait for expiry |
| Payment succeeded but page still says pending | The webhook has not arrived yet | Wait for the 45-second poll, then refresh; inspect the function log |
| `Payment failed` but money left the account | The provider captured then failed the response | Check the Razorpay payment state; do not retry until reconciled |

## 9. Switching to live

Only after the test-mode checklist passes:

```bash
supabase secrets set \
  RAZORPAY_MODE=live \
  RAZORPAY_KEY_ID=rzp_live_xxxxxxxxxxxx \
  RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxxxxxx \
  PAYMENT_WEBHOOK_SECRET=<new-live-webhook-secret>
```

Then:

1. Create a **live** webhook with the live secret and the same event list.
2. Redeploy both functions (secrets are read at invocation, but a redeploy makes
   the change unambiguous).
3. Run one small live payment and one small live refund.
4. Run `npm run check:live` and `npm run check:live-security`.
5. Do not invite workers until the live payout path has been proven with a
   small transfer.

Keep `RAZORPAY_MODE` explicit in every environment. The default is `test`, so a
missing variable can never turn a test key into a live charge.

## 10. Automated coverage

| Check | What it proves |
| --- | --- |
| `npm run test:payments` | Signature verification, Razorpay headers, event mapping, order body, mode guard |
| `npm run test:razorpay` | The order → checkout → signed webhook handshake, mode badge, dismiss/failure handling, no committed key |
| `npm run check:sql` | `payment.captured` funds, `payment.failed` frees the reservation, refunds and transfers move the right state, duplicate events are idempotent |
| `npm run check:live` | The deployed project has every column and RPC the client calls |
| `npm run check:live-security` | A signed-in member cannot escalate, forge a notification, or write another member's row |

None of these replace the one real test-mode checkout. They make sure the
checkout cannot fail for a reason the repository can prevent.
