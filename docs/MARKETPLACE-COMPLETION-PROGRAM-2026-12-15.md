# GAHONSH Marketplace Completion Program — 15 December 2026

## Execution contract

This program consolidates the outstanding marketplace work into one tracked delivery effort. It does not authorize unsafe bulk deployment. Each feature must pass source review, focused regression tests, full Marketplace CI, PR review, merge, and live verification before being called complete. Production schema, permissions, payment settings, Cloudflare resources, and DNS are not changed by this tracking document.

**Baseline:** main at `902d71e9e097f47fe71bc12eea777f7df74e241c` (15 Dec 2026).  
**Production:** GitHub Pages.  
**Supabase project:** `evdpmombgymthzqegqwr`.  
**Fee policy to preserve:** 0% client fee / 2% freelancer fee.

## First-pass live evidence

- Latest main Marketplace CI run #1879 succeeded for baseline SHA `902d71e`.
- Supabase tables include profiles (35), jobs (15), proposals (11), contracts (10), messages (5), file_transfers (7), portfolio_items (3), reviews (2). Key feature tables with zero live rows include conversations, timesheets, verification requests, disputes, support tickets, payment orders/events/transactions, payout accounts, and service packages.
- Edge Functions active: `sync-resume-metadata`, `send-email`, `scan-file-transfer`, `create-payment-order`, `payment-webhook`.
- Supabase Security Advisor currently reports two anon-executable SECURITY DEFINER profile RPCs, 27 authenticated-executable SECURITY DEFINER RPCs, and leaked-password protection disabled. These are findings to review individually, not instructions to blanket-revoke grants.
- RLS is enabled on the inspected public tables. Zero-policy tables `email_outbox`, `payment_events`, and `payment_orders` are intended service-only candidates; their grants must be preserved unless an explicit access review proves otherwise.
- Payment provider acceptance, two-account browser acceptance, and production antivirus runtime acceptance remain unverified. No real payment or payout is claimed.

## Delivery batches

| Batch | Workstream | Current baseline / gate |
|---|---|---|
| A | Security hardening and function-by-function SECURITY DEFINER review | Two public profile RPCs and 27 authenticated RPCs require caller, authorization, grants, and data-exposure review. Do not revoke blindly. |
| B | Payments, escrow, refunds, payouts | Core ledger, state machine, and Edge Functions exist. Requires Razorpay test credentials in Supabase secrets, webhook setup, and a Route test linked account. |
| C | Email delivery | Outbox and send-email function exist. Verify provider configuration, delivery, retries, bounces, and idempotency. |
| D | Antivirus/file transfer | Scanner source, tests, async quarantine, scan function, and download scan gate exist. Production scanner/Queue/binding and end-to-end clean/infected/indeterminate behavior require runtime verification. |
| E | Messaging | Messaging is merged. Two-account send/receive/read-receipt and unrelated-account denial remain browser acceptance gates; attachments/presence are enhancements. |
| F | Catalog, portfolio, matching, timesheets | Core structures exist; catalog has no live packages, portfolio has three rows, timesheets have no live entries. Improve workflows and test both client/freelancer roles. |
| G | Verification, disputes, support | Workflow tables/RPCs exist; no live requests/cases/tickets. Test authorization and state transitions. |
| H | Work diary, skills, levels, client verification, admin activity, suspension/appeal | Product gaps to scope against current UI/schema before implementation. |
| I | PWA, multi-currency, subscriptions, referrals, coupons, contests, analytics, agencies, invoices/tax | New product scope; design and data/security impact review required before coding. |

## Acceptance checklist per workstream

1. Inspect current Main source, schema, migrations, and UI entry points.
2. Write the expected behavior and authorization matrix.
3. Implement on a feature branch; preserve local fallback and 0%/2% fee policy.
4. Add focused regression tests, including negative/unauthorized cases.
5. Run lint, build, full npm test chain, and SQL checks in disposable PostgreSQL CI.
6. Open PR; wait for green CI and review all diffs.
7. Apply production migrations/deploy only when the change is safe and required external setup is complete.
8. Verify exact deployed SHA, migration/function versions, and live behavior.
9. Record evidence, residual risks, and owner actions in the final report.

## Owner-provided prerequisites

- Razorpay test key ID/secret, webhook signing secret, webhook registration, and a test Route linked account. Put secrets only in Supabase Edge Function Secrets; never send them in chat or commit them.
- Authenticated client and freelancer test sessions for two-account browser acceptance. Use secure browser sign-in; do not share passwords in chat.
- Confirm production scanner hosting, private endpoint, authentication token, and Cloudflare Queue/consumer/bindings before claiming antivirus production-ready.
- If a third-party identity/KYC provider is selected, its account, API configuration, legal basis, retention policy, and manual fallback must be approved.

## Status rule

A source implementation is not production acceptance. Every row in the final report will be labelled **Completed**, **Partially completed**, **Blocked**, or **Not started**, with evidence and a named dependency. No 100% readiness claim without all required gates passing.
