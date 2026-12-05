# Payment production readiness audit — 5 December 2026

Status: **code and database rules are ready for a Razorpay test-mode run; no
provider is connected, so no money moves and no page claims otherwise.**

This audit answers one question: if the owner switched on test-mode keys today,
would the full lifecycle — checkout, escrow funding, refund, release and
freelancer payout — behave correctly, and would the site tell the truth at each
step?

The short answer is **not yet, in one place**. A release was treated as a
payout. That is fixed in this pass: a release now records `payout_state =
'pending'`, and only a provider `transfer.processed` event or an owner-recorded
bank reference moves it to `paid`. The remaining gaps are owner actions (keys,
KYC, live migration) and a provider transfer call, which cannot be built without
the merchant account.

## 1. Method and limits

- Read every payment path: `create-payment-order`, `payment-webhook`,
  `record_payment_event()`, `release_escrow()`, `refund_escrow()`,
  `set_payout_account()`, `platform_fee()`, the portal contract card and the
  admin Payments tab.
- Drove the state machine against a real PostgreSQL (PGlite) with the committed
  schema and every migration: `npm run check:sql`.
- Ran the static and unit suites: `npm test`, `npm run lint`, `npm run build`.
- **No provider key was available, and none was requested.** A real Razorpay
  checkout, a real refund and a real Route transfer were not executed. They
  cannot be executed from this environment without the owner's test keys and a
  linked account. The procedure for that run is in section 6.
- No real money was moved, and no live database row was changed.

## 2. Lifecycle, step by step

| Step | Code path | What the database records | Evidence | State |
| --- | --- | --- | --- | --- |
| Client starts checkout | `create-payment-order` → `reserve_payment_order()` | One `payment_orders` row, `open`; amount from `contracts.agreed_amount`; browser sends only `contract_id` | `npm run test:payments`; `check:sql` reservation cases | Ready |
| Provider captures payment | `payment.captured` / `order.paid` → `record_payment_event()` | `payment_events` row once; `contracts.escrow_state = 'funded'`, `escrow_amount`, `escrow_funded_at`, `escrow_reference` | `check:sql`: captured funds, duplicate ignored, authorization does not fund, amount mismatch does not fund, non-INR does not fund | Ready |
| Payment webhook arrives without order notes | `record_payment_event()` order fallback | Resolves the contract from `payment_orders.provider_order_id` when the provider payload omits `notes.contract_id` | `check:sql`: "a capture without notes funds through the order reservation" | Fixed in this pass |
| Client accepts a milestone | `validate_milestone_mutation()` | `contract_milestones.status = 'accepted'` | `check:sql` milestone cases | Ready |
| Owner releases escrow | `release_escrow()` | `escrow_state = 'released'`, `payout_state = 'pending'`, `payout_amount` (net), `payout_fee` (2%), release note | `check:sql`: "a release records a pending payout, not a paid one" | Fixed in this pass |
| Provider pays the freelancer | `transfer.processed` → `record_payment_event()` | `payout_state = 'paid'`, `payout_amount`, `payout_reference`, `payout_confirmed_at` | `check:sql`: "a processed transfer records the payout reference" | Ready |
| Provider transfer fails | `transfer.failed` / `cancelled` / `reversed` | `payout_state = 'failed'`; the release record is kept | `check:sql`: "a failed transfer marks the payout failed without hiding the release" | Fixed in this pass |
| Owner pays outside the provider | `confirm_payout(contract, reference, note)` | `payout_state = 'paid'`, reference, note, confirmed time; no money moves | `check:sql`: member refused, owner records, reference stored | New in this pass |
| Refund | `refund.processed` or `refund_escrow()` | `escrow_state = 'refunded'`, `refund_reference` or `refund_note`; `payout_state` stays `paid` if a payout was already confirmed | `check:sql`: pending/failed refund does nothing, partial refund stays funded, processed refund moves, refund-after-payout is reported | Ready |
| Reconciliation | `admin_payment_issues()` + admin **Payments** tab | A queue of releases without a payout, failed payouts, refunds after a payout, completed work with escrow still held, amount mismatches, stale checkouts, paid orders with no escrow | `check:sql`: member refused; failed payout and pending payout reported | New in this pass |

## 3. Findings

### F1 — A release was displayed as a payout (critical, fixed)

`release_escrow()` set `escrow_state = 'released'`, and the portal rendered
**"Escrow released to the freelancer"**. Nothing in the row proved that a
transfer happened. An owner could click Release, the freelancer could read
"released", and the money could still be sitting in the platform account. This
is the exact failure the owner warned about.

Fix: a separate `payout_state` (`none` / `pending` / `paid` / `failed`) plus
`payout_amount`, `payout_fee`, `payout_reference`, `payout_note` and
`payout_confirmed_at`. A release sets `pending`; `transfer.processed` or
`confirm_payout()` sets `paid`. The portal now says **"Release approved — payout
not yet confirmed"** until then, and **"Payout recorded (ref …)"** after. A
contract that was already `released` before the migration has
`payout_state = 'none'`; `confirm_payout()` accepts that value for a released
contract, so the owner can still record its proof.

### F2 — A capture without notes could fund nothing (critical, fixed)

`record_payment_event()` looked for `notes.contract_id` in the payment, order,
refund or transfer entity. Razorpay does not always copy the order notes onto
the payment entity. A real capture could therefore be stored in
`payment_events` while the contract stayed `none` — money in, no escrow record.

Fix: when the notes are absent, the function resolves the contract from
`payment_orders.provider_order_id`, the row the order function wrote before the
checkout. A refund with only `payment_id` resolves through the earlier
`payment.captured` event. The tests create a reservation, send a capture with
only `order_id`, and send a refund with only `payment_id`; both reach the right
contract.

### F3 — A non-INR capture could fund an INR contract (high, fixed)

The amount was compared, the currency was not. A payment in another currency
with the same numeric amount could fund the escrow.

Fix: the function reads `payment.entity.currency` (falling back to the order
entity and then `INR`), and refuses to fund anything that is not `INR`. Both
parties are notified so the owner can reconcile it.

### F4 — A failed transfer left no failure state (high, fixed)

`transfer.failed`, `transfer.cancelled` and `transfer.reversed` were classified
as `other`: the event was stored, the contract stayed `released`, and the portal
still read as if the payout had happened.

Fix: a `payout_failed` transition sets `payout_state = 'failed'` and notifies
both parties. The release record is kept, so the history is not rewritten.

### F5 — The 2% fee was computed but never attached to a payout (medium, partly fixed)

`platform_fee()` existed and `payment_transactions` stored a fee, but the
escrow release had no fee or net amount. A payout could send the full held
amount and leave the platform fee uncollected with no record of the intent.

Fix: a release now stores `payout_fee` and `payout_amount = held − fee`. This
records the intended split; **collecting it still depends on the provider
split or a manual transfer.** Razorpay Route can transfer the net amount to the
freelancer and keep the fee in the platform account; the transfer call is not
built (F6).

### F6 — There is no payout initiation function (blocker for automation, open)

`release_escrow()` and `confirm_payout()` are records. Neither calls a provider
transfer API. A production payout is therefore a manual Razorpay dashboard
transfer followed by `confirm_payout()`, or a future
`create-payout` Edge Function that calls Route with the freelancer's
`payout_accounts.provider_account_id` and the contract's `payout_amount`.

This is safe today because the portal no longer says "paid" on release. It is
not fully automated. Build `create-payout` only after the owner's Route account
and a linked test account exist.

### F7 — Refund initiation is not in the app (open, acceptable for now)

The owner refunds from the Razorpay dashboard; the verified webhook records it.
The app does not call the refund API. The runbook must keep this manual step,
and the portal must not offer a Refund button that implies an instant refund.
The admin button records the owner's decision; it does not call Razorpay.

### F8 — No reconciliation view (high, fixed)

Nothing compared the contract state, provider orders, events and payout proof.
A release without a payout, a paid order with no escrow, or a refund after a
payout could sit unnoticed.

Fix: `admin_payment_issues()` returns those cases, and the admin **Payments**
tab renders a **Payment health** table plus a **Release approved — payout not
confirmed** list with a **Record payout** action.

### F9 — The live project is not migrated (owner action)

`npm run check:live` on 5 December 2026 reports **11 missing objects** on
`https://evdpmombgymthzqegqwr.supabase.co`:

```
MISSING rpc   admin_payment_issues               PGRST202
MISSING rpc   confirm_payout                     PGRST202
MISSING col   contracts.escrow_release_note      42703
MISSING col   contracts.payout_amount            42703
MISSING col   contracts.payout_confirmed_at      42703
MISSING col   contracts.payout_fee               42703
MISSING col   contracts.payout_note              42703
MISSING col   contracts.payout_reference         42703
MISSING col   contracts.payout_state             42703
MISSING col   contracts.refund_note              42703
MISSING col   contracts.refund_reference         42703
```

The new columns and RPCs are in
`supabase/migrations/20261214000000_payment_payout_proof.sql`. Until it is
applied, the portal falls back to the old label and the admin health table says
the reconciliation is not installed. This is a deployment step, not a code
defect.

### F10 — No provider keys are set (owner action)

`create-payment-order` answers `503` and the portal hides **Fund escrow**. That
is the intended safe state. Test-mode keys and the webhook secret are owner
secrets and must never be committed or pasted into a chat.

## 4. What the site may claim today

- Escrow is **implemented and tested at the database level**.
- A release is an **approval**; a payout is **recorded** only with a provider
  event or an owner reference.
- The platform **does not hold card data** in the browser.
- The platform **does not claim payment protection or a money-back guarantee**;
  `npm run test:content` still fails those phrases.

It must not claim that a payout is automatic, instant or guaranteed. The
current wording in the portal and the chat assistant follows this rule.

## 4b. Razorpay test-mode integration (5 December 2026)

The test-mode pass and its review found fourteen defects that the earlier lifecycle audit could
not see, because they sit between the order function, the checkout page and the
webhook.

### F11 — No test/live mode guard (critical, fixed)

`create-payment-order` accepted any key. A test key on a live deployment (or a
live key on a test run) would create an order in the wrong mode, and the only
signal was the key prefix. `resolvePaymentMode()` now requires
`RAZORPAY_MODE=test` with a `rzp_test_` key, or `RAZORPAY_MODE=live` with a
`rzp_live_` key. The default is `test`, so a forgotten variable cannot take a
real payment.

### F12 — The order could authorize without capturing (critical, fixed)

The order body did not request automatic capture. A provider can leave the
payment at `payment.authorized`; the webhook correctly treats that as a hold, so
the client saw a success screen and the escrow stayed `none`. The order body now
asks for automatic capture, and `npm run test:razorpay` pins it.

### F13 — A failed checkout held the slot for 30 minutes (high, fixed)

`payment.failed` was classified as `other`. The open `payment_orders` row stayed
`open`, so the client could not retry until the 30-minute expiry. The webhook
now cancels the open row for that order id. It does not touch the escrow. The
retry case is in `npm run check:sql`.

### F14 — Dismiss or failure left the Fund button disabled (medium, fixed)

`startCheckout()` resolved after `checkout.open()`, so a dismissed or failed
checkout never reached the page. The button stayed disabled until a reload.
`startCheckout()` now resolves with `{ paid }`, `{ failed }` or `{ dismissed }`,
and the portal re-enables the button with an honest message. A successful
checkout is not called funded: the page polls `waitForEscrow()` for up to 45
seconds and says "confirming" until the signed event lands.

### F15 — The JS event classifier drifted from the database (low, fixed)

`classifyPaymentEvent()` returned `payout` for a transfer where the database
uses `release`, and `other` for a failed transfer where the database uses
`payout_failed`. It is a pure helper, but its comment promises it mirrors the
database. Both now use the database's names, and `payment.failed` maps to
`payment_failed`.

### F16 — A network throw leaked the reservation (high, fixed)

The order function only cancelled the reservation when the provider answered a
non-2xx response. A fetch throw (DNS, timeout, TLS) skipped that branch and left
the 30-minute slot open. The provider call is now inside a `try/catch` that
cancels the slot and answers `502`.

### F17 — No test-mode runbook (medium, fixed)

Added `docs/RAZORPAY-TEST-MODE.md`: test keys, the exact secrets, function
deployment, webhook URL and event list, documented test cards/UPI ids,
failure/refund/transfer checks, troubleshooting, what test mode cannot prove,
and the live switch. Added `npm run test:razorpay` for the order → checkout →
signed webhook handshake and the page states.

### F18 — Keys alone enabled checkout on an un-migrated project (high, fixed)

The order function's health check returned `enabled: true` as soon as the keys
existed, even when `payment_orders` and `contracts.escrow_state` were missing.
The portal showed **Fund escrow**, the client opened checkout, and the order
failed after the payment window had already appeared. The GET now probes the
payment table and the escrow column with the service role and answers
`enabled: false` with a setup message, so the button stays hidden until the
migration is applied.

### F19 — A hanging function or CDN left the portal on "Loading" (medium, fixed)

The portal awaited the checkout health check before it rendered, and neither the
fetch nor the Razorpay script load had a deadline. A missing function or a
blocked CDN left the dashboard on its placeholder. Checkout fetches are now
bounded (5 s health, 20 s order), the script load is bounded (15 s), and the
response body is parsed inside the same deadline.

### F20 — A retry inside the same checkout was ignored (medium, fixed)

`payment.failed` settled the checkout promise immediately. Razorpay allows a
retry in the same modal, so a later successful `handler` was ignored and the
page reported a failure. The failure is now recorded; the promise settles on
success or on dismiss, and a dismiss after a failure reports the failure.

### F21 — A refunded escrow was reported as funded (high, fixed)

`waitForEscrow()` returned `true` for any state other than `none`, including
`refunded`, and the page showed "Escrow funded". It now returns the observed
state and the page handles `funded`, `released` and `refunded` separately.

### F22 — A late capture marked the wrong reservation paid (high, fixed)

Funding marked every open `payment_orders` row for the contract, so a capture of
a cancelled order could mark the replacement retry paid while the captured row
stayed cancelled. The update now matches the provider order id from the event;
`npm run check:sql` pins the late-capture case. A capture with an order id
still recovers the one open reservation whose provider id was never persisted.

### F23 — Retries reused the receipt and the legacy capture field (medium, fixed)

The order receipt was `contract_<id>` for every attempt, and the body used the
legacy `payment_capture` field. A retry is a new order and needs a unique
receipt. The body now sends the documented `payment.capture = 'automatic'`
object with a 12-minute expiry and a per-attempt receipt.

### F24 — Refund-after-payout and late transfer failure were invisible (medium, fixed)

A refund only matched `escrow_state = 'funded'`, so a refund after a confirmed
payout changed nothing even though the payout was still `paid`. A failed
transfer could also downgrade a confirmed `paid` payout. The refund now matches
`funded` or `released` and keeps `paid` visible for reconciliation; a failed
transfer keeps `paid` when it was already confirmed, and a transfer that lands
after a refund records the payout without overwriting `refunded`. A refund whose
payment id differs from the payment that funded the contract leaves the escrow
unchanged, so refunding a duplicate capture cannot mark the original refunded.
All four cases are in `npm run check:sql`.

## 5. Verification run in this pass

| Command | Result |
| --- | --- |
| `npm run check:sql` | Passed, including the new payout-proof cases and the migration replay |
| `npm run test:razorpay` | Razorpay test-mode handshake, badge, dismiss/failure handling |
| `npm test` | All suites passed: a11y 23 pages, security 134 files, schema 131 references / 78 objects, local engine 258 cases, content 23 pages, chat 73 cases, email 27 cases, leads, payments, Razorpay test mode, social |
| `npm run lint` | 0 errors (the two expected warnings on the Google verification file) |
| `npm run build` | lint, pages, sitemap and SQL verified |
| `npm run check:live` | **11 missing** on the live project: the two new RPCs and the nine payout/refund columns (expected until the owner applies the migration) |
| Browser | Portal guest state, worker five-step card, chat escrow answer, admin sign-in gate |

New database cases:

- a release records a pending payout, not a paid one
- a processed transfer records the payout reference
- a failed transfer marks the payout failed without hiding the release
- a member cannot confirm a payout
- the owner records a manual payout with a reference
- a contract released before the migration can record its payout
- a capture without notes funds through the order reservation
- a refund without notes resolves the contract from the captured payment
- a non-INR capture does not fund escrow
- a member cannot read the payment issue queue
- the payment issue queue reports a failed payout
- the payment issue queue reports a release without payout proof

## 6. Test-mode runbook (owner + agent, after keys exist)

This is the run that this audit could not perform. Do it in Razorpay **test
mode** before any live key.

1. Apply the migrations, deploy the two functions, set the secrets. Follow
   `docs/PAYMENTS-GO-LIVE.md` steps 1–3, including the new
   `20261214000000_payment_payout_proof.sql`.
2. Create a client and a freelancer test account. Post a fixed-price job,
   submit a proposal, hire. The contract is `active` with `escrow_state =
   'none'`.
3. As the client, click **Fund escrow** and pay with a Razorpay test card.
   Expected: one `payment_events` row; `escrow_state = 'funded'`;
   `payment_orders.status = 'paid'`; the freelancer gets an **Escrow funded**
   notification.
4. Replay the same webhook. Expected: `duplicate: true`, no second event, no
   change to `escrow_amount`.
5. As the freelancer, add a milestone and mark it delivered. As the client,
   accept it.
6. As the owner, **Release** with a note. Expected: `escrow_state =
   'released'`, `payout_state = 'pending'`, `payout_fee = 2%`,
   `payout_amount = held − fee`. The portal must say **"Release approved —
   payout not yet confirmed"**, not "paid".
7. In the Razorpay test dashboard, transfer `payout_amount` to the freelancer's
   linked test account with `notes.contract_id`. Expected: `transfer.processed`
   sets `payout_state = 'paid'`, a reference and a confirmed time. If the
   transfer fails, `payout_state = 'failed'` and both parties are notified.
8. If the transfer is made by bank instead, use **Record payout** in the admin
   Payments tab with the bank reference and a note. Expected: the same `paid`
   state, with the reference visible on the contract card.
9. Refund the next test payment from the Razorpay dashboard. Expected:
   `refund.processed` moves a funded contract to `refunded`; a partial refund
   leaves it funded; a refund after a payout is listed as critical in **Payment
   health**.
10. Run `npm run check:live` and `npm run check:live-security`. Then re-run
    `npm run check:sql`, `npm run test:payments` and `npm test`.

## 7. Production acceptance criteria

Do not switch to live keys until all of these are true:

- [ ] The payout proof migration is applied and `check:live` lists the new
      columns and both RPCs.
- [ ] A test-mode payment funds escrow through the verified webhook, and a
      duplicate does nothing.
- [ ] A release shows `pending`, never `paid`, until a transfer event or an
      owner reference exists.
- [ ] A failed transfer shows `failed` and notifies both parties.
- [ ] A full refund moves `funded → refunded`; a partial refund does not.
- [ ] The **Payment health** table is empty for the test contracts, except for
      cases the owner deliberately created.
- [ ] `create-payout` (or a documented manual transfer) is agreed, and the
      freelancer's `payout_accounts` row is `active`.
- [ ] The 2% fee is either transferred net or recorded as retained; the owner
      has confirmed the split.
- [ ] No page or chat answer claims automatic or guaranteed payout.
- [ ] `npm test`, `npm run lint`, `npm run build` and `npm run check:sql` pass.

## 8. Owner decisions still open

1. Razorpay Route or Stripe Connect?
2. Is the payout per accepted milestone or once at completion?
3. Who initiates the transfer: the owner from the dashboard, or a
   `create-payout` function?
4. Is the 2% fee deducted from the freelancer's payout (current
   `platform_fee()` default), and is TDS withheld?
5. Who arbitrates a dispute, and what is the refund window?
