# Phase 1 — Marketplace Reliability & Payment Verification

Audit baseline: 2026-12-11  
Repository: `gahonsh-blip/gahonsh-blip.github.io`  
Production URL: `https://gahonsh-blip.github.io/`  
Supabase project ref: `evdpmombgymthzqegqwr`

## Release policy

Do not merge/release this work until the branch CI passes, the required database migrations are applied and verified, and the authenticated client/freelancer plus payment test flows pass. A source file or deployed Edge Function is not proof of a successful production transaction.

## Production baseline (read-only)

| Area | Live count / status |
|---|---:|
| Client profiles | 14 |
| Freelancer profiles | 16 |
| Open jobs | 3 |
| Proposals | 11 |
| Contracts | 10 |
| Active service packages | 0 |
| Messages | 5 |
| File transfers | 7 |
| Payment orders | 0 |
| Payment events | 0 |
| Payment transactions | 0 |
| Payout accounts | 0 |

The marketplace has real profile, job, proposal, contract, message and file-transfer records. No live payment or payout record was present during this audit.

## Payment components found in production

- `create-payment-order`: ACTIVE, version 4, JWT verification enabled.
- `payment-webhook`: ACTIVE, version 2, JWT verification disabled as required for provider callbacks.
- The order function derives the amount from the contract on the server, checks that the caller is the client, requires an active contract with no existing escrow, reserves one checkout slot, and enforces test/live key-prefix matching.
- The webhook verifies the raw-body HMAC signature, normalizes provider events, and sends them to the service-role-only, idempotent `record_payment_event()` RPC.
- A duplicate provider event is deduplicated by provider/event ID.
- Escrow release is owner-controlled and requires an accepted milestone. Release sets payout to pending; it does not itself prove a transfer.
- Refund and payout confirmation RPCs are owner-only ledger operations. Automatic provider refund and automatic Razorpay Route payout are not proven by the deployed code inspected here.

The existence and ACTIVE status of the Edge Functions does not establish that Razorpay test credentials or the webhook secret are configured. Secret values were not read or copied.

## Security findings and changes in this branch

1. Public profile metadata exposed resume filename, file size and update time. The safe directory now exposes only `has_resume`; a new authorized RPC returns the private metadata to the owner, admin, or a client with a submitted, shortlisted or accepted proposal.
2. The canonical SQL schema revoked `anon` access to `is_admin()` but later granted it again. The later grant has been narrowed to authenticated users.
3. A forward migration recreates the security-invoker public profile view without resume metadata and removes existing anonymous/authenticated column grants.
4. Frontend resume display and download flows now use the boolean flag and authorized metadata RPC.
5. SQL regression coverage now checks anonymous denial, owner access, related-client access, unrelated-member denial, and final post-migration grants.
6. The local SQL harness excludes the Supabase-managed `pg_cron` scheduler migration because pg_cron is not installed in the disposable CI database; it still asserts the expected schedule declaration.

## Required test gates

### CI
- Lint and production build.
- Full `npm test` suite.
- SQL/RLS migration replay and post-migration invariants.
- File transfer, scan, upload and download regression checks.
- Payment amount conversion, mode guard, webhook signature and event mapping tests.

### Supabase production migration
Apply only after CI passes:
- `20261211123000_harden_public_feed_and_catalog_scope.sql`
- `20261219010000_restrict_public_resume_metadata.sql`

Then verify with role-scoped SQL:
- `anon` and `authenticated` cannot select resume filename, size or timestamp from `profiles`.
- `public_profiles` contains `has_resume` but no resume metadata columns.
- `anon` cannot execute `get_resume_metadata()` or `is_admin()`.
- The owner can read their own resume metadata.
- A client with an eligible proposal can read that freelancer's metadata.
- An unrelated member cannot read it.
- The public directory still loads for anonymous visitors.

The currently recorded live migration ledger already contains version `20261211122248` (`repair_public_directory_grants`). Do not reapply it; the new forward migration is what removes the already-granted resume metadata.

### Razorpay test-mode end-to-end
Configure secrets in Supabase Secrets (never paste secret values into chat or commit them):
- `RAZORPAY_KEY_ID` using a test key (`rzp_test_...`)
- `RAZORPAY_KEY_SECRET` using the matching test secret
- `RAZORPAY_MODE=test`
- `PAYMENT_WEBHOOK_SECRET` matching the Razorpay test webhook signing secret
- `PAYMENT_PROVIDER_NAME=razorpay`

Then test with two authenticated accounts and a disposable contract:
1. Client-only order creation; amount and currency must match the server contract (INR).
2. Successful captured payment; verify the signed webhook updates the correct contract and ledger.
3. Duplicate webhook delivery; verify no duplicate funding or transaction.
4. Invalid signature, wrong amount, wrong currency and unrelated contract ID; all must be rejected.
5. Failed checkout; verify the reservation is released or expires safely.
6. Refund event; verify escrow and transaction state reconcile.
7. Accepted milestone; verify release approval leaves payout pending.
8. Transfer confirmation or manual payout proof; verify the final payout amount, fee and reference reconcile.

Do not use live keys for these tests. Do not report escrow as funded or payout as paid based only on a browser success message.

## Remaining blockers

- No real payment order, event, transaction or payout account exists in production yet.
- Razorpay test credentials and webhook-secret configuration have not been independently verified.
- No successful two-account Razorpay test checkout/webhook/refund/payout evidence exists.
- The live resume metadata grants remain until the new forward migration is applied and verified.
- Supabase Auth leaked-password protection is disabled; enable it in Auth security settings after checking the signup/password policy impact.
- Security Advisor still reports two anonymous SECURITY DEFINER public-record helpers; their source returns public aggregate/profile data only, but they remain an explicit documented exception. Authenticated SECURITY DEFINER warnings require ongoing guard review.

## Release decision

**HOLD** until CI is green, the two pending migrations are applied and role-scoped probes pass, and a test-mode payment lifecycle is recorded end to end.
