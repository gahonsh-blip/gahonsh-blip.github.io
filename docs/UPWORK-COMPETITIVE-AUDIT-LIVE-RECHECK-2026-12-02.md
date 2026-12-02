# Gahonsh Freelancing vs Upwork — Live Recheck Addendum

**Recheck date:** 2 December 2026  
**Repository:** gahonsh-blip/gahonsh-blip.github.io  
**Supabase project:** freelancing (`evdpmombgymthzqegqwr`)

This addendum refreshes the live backend checks for the main competitive audit `docs/UPWORK-COMPETITIVE-AUDIT-2026-12-02.md`.

## Live status rechecked
- Supabase project status: **ACTIVE_HEALTHY**; PostgreSQL 17.6.
- Public marketplace schema remains present; the previous inventory identified 22 public tables with RLS enabled.
- Active Edge Function: `send-email` (version 1; `verify_jwt=false`). Function existence does not prove email delivery, queue processing, retries, or secrets are configured.
- Supabase Advisor still reports warning-level findings:
  - 17 SECURITY DEFINER functions callable by `anon`.
  - 28 SECURITY DEFINER functions callable by `authenticated`.
  - leaked-password protection disabled.
  - 30 RLS init-plan performance findings.
  - 5 duplicate-index findings.
  - 2 multiple-permissive-policy findings.
- These require function-by-function authorization review and policy/index cleanup. Do not revoke all function grants blindly; some signed-in RPCs may be intentionally exposed but must enforce role and ownership checks.

## Product gap — priority order
1. **P0 Security and launch verification:** inspect all flagged SECURITY DEFINER functions and grants; enable leaked-password protection; review RLS policies; verify email delivery; execute real browser E2E tests for client, freelancer and admin roles.
2. **P1 Money and trust:** implement provider-approved payment collection, a transaction ledger, funded milestones, payouts, refunds, webhook signature verification, idempotency, reconciliation, receipts, chargeback/dispute operations. Current milestone records are checklists, not escrow; payment protection is not live.
3. **P1 Work management:** hourly weekly billing and work diary/evidence; saved searches and alerts; realtime messaging; robust file controls; support ticket lifecycle; richer portfolios and client/freelancer trust signals.
4. **P2 Growth:** installable PWA/offline shell/push; improved talent/job matching; AI-assisted job briefs and shortlists; agency/team accounts if required; tax/invoice/earnings reporting.

## Fee positioning
The repository's published policy states 0% client platform fee and 2% freelancer fee. This is a pricing policy, not proof that fees are being collected. Upwork's public fee pages currently describe variable client marketplace fees and freelancer fees of 0%–15%; the exact client fee depends on location/payment method/plan. Recheck official terms before marketing comparisons.

## Upwork capability baseline (official public sources)
- Fixed-price funded milestones, review period and release flow: https://support.upwork.com/hc/en-us/articles/211062568-How-Upwork-protects-your-payments
- Hourly work diary and payment protection: https://support.upwork.com/hc/en-us/articles/18926255847443--How-hourly-contracts-work
- Client pricing and hiring tools: https://www.upwork.com/pricing/client
- Freelancer pricing, Connects and job alerts: https://www.upwork.com/pricing/freelancer
- Marketplace overview: https://www.upwork.com/resources/freelance-marketplace

## Conclusion
Gahonsh has the main two-sided marketplace workflow foundations, but the largest parity gap remains provider-backed payments and payment protection. Security warnings and real multi-role production testing also need to be cleared before positioning the site as a fully trusted Upwork alternative. No overall completion percentage is assigned in this recheck.
