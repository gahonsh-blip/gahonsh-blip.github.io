# Gahonsh Freelancing vs Upwork — Feature & Readiness Audit

**Audit date:** 2 December 2026  
**Scope:** Current GitHub default branch, connected Supabase project, existing repository audit notes, and publicly available official Upwork product/help pages.  
**Research method:** Free public sources and direct repository/database inspection. No paid research API was used.  
**Important:** This is a product-capability comparison, not a claim that Gahonsh is equivalent to Upwork in scale, trust operations, liquidity, compliance, or payment protection.

## Executive summary

Gahonsh already has the foundations of a two-sided freelance marketplace: profiles, job posts, job discovery, proposals, invitations, hiring/contract records, milestone checklists, messaging, file transfers, reviews, verification requests, timesheets, notifications, and an admin area.

The largest difference from Upwork is not the basic marketplace workflow. It is **money movement and operational trust**:
- Gahonsh's milestones are checklists, not funded milestones.
- No payment processor, payment ledger, escrow/project-funds flow, freelancer payout, refund/reconciliation system, or payment protection was verified in the current implementation.
- Hourly timesheets exist, but there is no Upwork-style desktop work diary/screenshot/activity tracking or automated weekly billing.
- Identity verification is an admin-reviewed request, not a third-party identity/location verification service.
- Messaging uses polling rather than confirmed realtime delivery.
- Support/dispute handling is materially lighter than Upwork's payment-backed dispute process.

**Prior repository estimate:** `docs/UPWORK-GAP.md` dated 27 Nov 2026 estimated weighted capability completion at about 62%. This was a prior repository estimate, not a new independent percentage measurement. The current audit confirms the broad shape of that estimate but does not assign a new overall percentage because feature presence is not the same as production reliability, scale, or operational readiness.

## 1. What was inspected

### GitHub
- Repository: `gahonsh-blip/gahonsh-blip.github.io`
- Default branch: `main`
- Audited head before this report: `2d710a9e475e47065b75d0a9d47567407a2356be`
- Existing implementation inventory: `docs/UPWORK-GAP.md`, `docs/PAYMENTS-DECISION.md`, `docs/marketplace-schema.sql`, `docs/DATABASE.md`, `AGENTS.md`, frontend/client scripts and existing tests.
- A CI workflow was added in PR #37; GitHub Actions subsequently reported the main-branch CI run as successful. This validates the configured lint/build/test commands at that run, not every live user journey.

### Supabase live project inspection
- Project: `evdpmombgymthzqegqwr`
- 22 public tables were returned by the connected project.
- All 22 returned tables had Row Level Security enabled.
- `profiles` and `profile_private` each showed 1 row; the other 20 marketplace tables returned 0 rows at the time of inspection. This is a point-in-time row count, not proof that features do not work.
- Tables include profiles, jobs, job attachments, proposals, contracts, reviews, messages, file transfers, contract milestones, saved jobs, saved talent, invitations, service packages, notifications, verification requests, contract timesheets, disputes, job reports, email outbox, worker ratings, and contact messages.
- One Edge Function, `send-email`, was listed as ACTIVE (version 1, `verify_jwt=false`). Its existence alone does not prove outbound email is configured or reliably processing the outbox.

### Current Supabase Advisor warnings
The connected project's warning-level checks returned:
- 17 SECURITY DEFINER functions executable by anon.
- 28 SECURITY DEFINER functions executable by authenticated users.
- Leaked-password protection disabled.
- 30 RLS policies flagged for auth-function re-evaluation/performance.
- 5 duplicate-index findings.
- 2 multiple-permissive-policy findings.

These are Advisor findings requiring function-by-function and policy-by-policy review. Do not blindly revoke all SECURITY DEFINER execution: some RPCs are intentionally called by signed-in users and must retain narrowly scoped access. No Critical finding was included in this warning-level result, but this is not a substitute for a full penetration test.

## 2. Feature-by-feature comparison

Status definitions:
- **Built / evidenced:** relevant schema and frontend/service implementation are present in the repository.
- **Partial:** some workflow exists, but a material Upwork capability is missing.
- **Missing / not verified:** no current implementation evidence was found, or the feature is not operationally proven.

| Capability | Upwork public product capability | Gahonsh current state | Gap / next work |
|---|---|---|---|
| Freelancer profiles | Profiles, portfolios, work history, ratings and identity signals | **Built / partial** — profile, skills, rates, location, availability, resume, rating/success score | Add per-freelancer portfolio/project gallery, richer work history and verified evidence |
| Client profiles | Client credibility and hiring context | **Partial** — client profiles and admin/member records | Public client history, verified billing identity and trust signals |
| Job posting | Custom job posts, categories, budget and requirements | **Built** — post job with budget, duration, skills, experience, fixed/hourly type | Improve templates, duplicate/repost, screening questions and moderation |
| Job discovery | Search, filters, recommendations, job alerts | **Built / partial** — job feed, filters, saved jobs | Saved searches, alert preferences, scheduled email/push alerts and ranking |
| Talent discovery | Search/filter talent, invitations, curated shortlists | **Built / partial** — directory, filters, saved talent, direct invitations | Portfolio gallery, match ranking, shortlists and verified talent filters |
| Proposals | Bid, cover letter, proposal lifecycle and hiring | **Built** — submit/withdraw/shortlist/decline/hire | Interview scheduling, proposal insights, connects/limits if desired |
| Contracts | Hourly and fixed-price contracts with clear terms | **Partial** — contract records and fixed/hourly type | Stronger contract terms, amendments, acceptance audit trail and version history |
| Milestones | Fund milestone, submit work, review and release money | **Partial** — milestone checklist only; no funding or release | Payment provider, funded balance, submission/review timer, release/refund/reconciliation |
| Hourly work | Desktop tracker, work diary, screenshots, weekly billing | **Partial** — freelancer timesheet entries and client approve/reject | Weekly caps, work diary, activity evidence, invoicing and provider-backed billing |
| Payments | Client charge, protected funds, freelancer payout, receipts | **Missing** — no processor or payment ledger verified | Provider onboarding, payment schema, order creation, webhook verification, payouts, refunds, receipts and reconciliation |
| Payment protection | Funded project funds, hourly protection, payment dispute assistance | **Missing** | Cannot claim protection until money is actually collected/held under approved provider and compliant terms |
| Reviews | Contract-bound ratings and feedback | **Built / partial** — one review per side for completed contract, average rating and success score | Private feedback, moderation/appeal process, anti-manipulation controls |
| Identity verification | Identity and location verification, trust badges | **Partial** — verification request and admin decision | Integrate a KYC/identity provider; document review, audit, expiry and appeal workflow |
| Messaging | Workspace messaging, files, realtime communication | **Built / partial** — messages page, notifications and file transfer; polling | Realtime subscriptions, read receipts, attachments scanning and retention policy |
| Disputes | Payment-linked dispute evidence, refund/release decision | **Partial** — dispute record and admin resolution workflow; no money freeze/refund | Case timeline, evidence uploads, response deadlines, independent review and payment actions |
| Support | Account, billing, contract support and ticket tracking | **Partial** — contact messages and admin handling | Ticket IDs, categories, assignment, SLA, status history, email updates and user portal |
| Admin / operations | Billing, reporting, fraud, identity and support operations | **Partial** — KPIs, leads, members, verification, dispute/job report surfaces | Payment reconciliation, audit logs, fraud queues, tax/invoice reports, role separation |
| Notifications / email | In-app and email notifications | **Partial** — notifications and email_outbox schema; send-email function exists | Verify secrets/provider, queue draining, retries, bounce handling and delivery monitoring |
| Mobile / PWA | Native apps and mobile workflows | **Partial** — responsive layout and accessibility checks | Installable PWA, offline shell, push notifications and device QA |
| Reporting / taxes | Earnings, transaction history, tax documents | **Missing / partial** | Earnings ledger, invoices, fee statements, TDS/GST treatment and exports |
| Agency / team workflows | Agencies, teams, team permissions | **Not verified** | Decide whether this is in product scope; otherwise explicitly defer |
| AI hiring tools | Job/talent recommendations and assisted workflows | **Not verified as production marketplace feature** | Optional future differentiator; not a blocker for first launch |

## 3. The most important difference: payments and protection

Upwork's public documentation describes two distinct protected payment paths:
1. **Fixed-price:** client funds milestones before work; freelancer submits deliverables; client reviews; payment is released after approval or after the documented review window.
2. **Hourly:** time is logged through Upwork's desktop tracker/work diary, with eligibility conditions for hourly protection.

Gahonsh currently has milestone checklist records and timesheets, but the current repository documentation explicitly says the milestone list is not escrow and the dispute process does not freeze or reverse money. That means:
- Do not use labels such as **Escrow**, **Funded**, **Protected**, **Guaranteed payment**, or **Payout pending** for Gahonsh until the real provider flow is implemented and tested.
- A payment button without verified collection, webhook processing, ledger reconciliation and payout is not a payment system.
- A local "paid" toggle alone cannot provide payment protection.

### Payment work required before public launch
1. Confirm provider eligibility and business KYC for the platform owner.
2. Confirm which countries/currencies and freelancer payout destinations are supported.
3. Approve the legal fee model, refunds, cancellation, disputes, chargebacks, tax invoices and TDS/GST treatment.
4. Build payment/order/transfer/refund/fee tables with strict RLS.
5. Create provider orders only on trusted server-side Edge Functions.
6. Verify signed webhooks and make handlers idempotent.
7. Reconcile payment and transfer states with contract/milestone records.
8. Add client payment UI, freelancer payout status, receipts and admin reconciliation.
9. Test in provider sandbox with two separate test accounts and refund/dispute cases.
10. Only then enable production keys and publish payment-protection claims.

The existing `docs/PAYMENTS-DECISION.md` recommends Razorpay Route first for India-first collection/payouts and considers a later cross-border provider. This remains a proposal and must be reconfirmed against current provider eligibility before implementation. No live provider integration was verified in this audit.

## 4. Recommended build order

### P0 — launch safety and trust
1. Review the 17 anon-executable SECURITY DEFINER findings and revoke public execution where not required; retain only deliberately exposed, identity-checked RPCs.
2. Review 28 authenticated SECURITY DEFINER findings individually for admin/party authorization and safe search_path.
3. Enable leaked-password protection in Supabase Auth.
4. Resolve RLS init-plan warnings by using scalar subselects where appropriate; consolidate duplicate indexes and permissive policies after query-plan review.
5. Test email delivery end-to-end; confirm secrets, queue worker/scheduler, retries and delivery logs.
6. Create real E2E scenarios for client, freelancer and admin with separate test users.

### P1 — core Upwork parity
1. Payments, payouts, fees, receipts, refunds and reconciliation (provider-approved).
2. Funded milestone lifecycle and payment-linked disputes.
3. Hourly weekly limits, work diary and billing.
4. Saved searches and job alerts.
5. Realtime messaging and robust file-sharing controls.
6. Support ticket lifecycle and admin audit trail.
7. Freelancer portfolio gallery and richer client/freelancer trust pages.

### P2 — growth and differentiation
1. PWA install/offline shell and push notifications.
2. Better talent/job matching and curated shortlists.
3. Proposal insights and optional connects/anti-spam limits.
4. Multi-currency display and country-specific payout support after provider/legal review.
5. Agency/team accounts if demanded by customers.
6. AI-assisted job briefs, proposal drafting and shortlist suggestions, with user review.

## 5. Suggested launch scope

Do not wait to clone every Upwork feature. Launch a trustworthy first version with:
- client/freelancer profiles and job posting;
- proposals, hiring and contracts;
- milestone checklist with explicit **not funded** wording until payments exist;
- secure messaging and file transfer;
- reviews, verification workflow and support tickets;
- clear platform fee disclosure;
- a manual, documented off-platform payment confirmation process only if both parties understand the platform does not protect those funds.

Then introduce payment protection only after the provider has approved the platform and the full test-mode collection-to-payout cycle passes.

## 6. Fee policy comparison and Gahonsh's current policy

The repository's current `fees.html` states Gahonsh's launch policy as 0% client platform fee and 2% freelancer fee, but the payment decision document says the fee is not yet being charged because there is no payment processor. Therefore the website must distinguish **published pricing policy** from **fees actually collected**.

Upwork's official pages currently describe client marketplace fees that vary by plan/location/payment method and freelancer service fees ranging from 0% to 15% per contract. These rates can change and should be rechecked before using them in marketing.

Gahonsh's lower published fee may be a competitive positioning point, but it should not be advertised as "cheaper than Upwork overall" without including payment processing, payout, FX, taxes and any third-party costs.

## 7. Verification limitations

- Repository feature presence does not prove all workflows pass in a real browser.
- Supabase table presence and RLS enabled do not prove each policy is correct.
- Row counts are a point-in-time snapshot; a zero-row table can still be fully implemented.
- A deployed Edge Function does not prove its provider credentials, scheduler or delivery path is configured.
- The prior ~62% score is not a current production-readiness score.
- This audit did not run a paid penetration test, provider KYC, payment sandbox transaction, or full multi-user browser E2E suite.
- Upwork's internal implementation is not public; comparison is based on official public product/help descriptions.

## 8. Public references (official Upwork)

- Client marketplace fee: https://support.upwork.com/hc/en-us/articles/4660220468499-What-is-the-Client-Marketplace-Fee
- Freelancer service fee: https://support.upwork.com/hc/en-us/articles/211062538-Learn-about-the-Freelancer-Service-Fee
- Client pricing and features: https://www.upwork.com/pricing/client
- Freelancer pricing and features: https://www.upwork.com/pricing/freelancer
- Payment protection: https://support.upwork.com/hc/en-us/articles/211062568-How-Upwork-protects-your-payments
- Fixed-price milestone review: https://support.upwork.com/hc/en-us/articles/17974824831507--Review-and-pay-for-fixed-price-contracts-and-milestones
- Hourly and fixed-price contract differences: https://support.upwork.com/hc/en-us/articles/211063418-How-hourly-and-fixed-price-contracts-are-different-on-Upwork
- Marketplace feature overview: https://www.upwork.com/resources/freelance-marketplace

---
**Bottom line:** Gahonsh has a meaningful marketplace foundation. It is not yet an Upwork-equivalent protected-payment marketplace. The biggest blockers are payment/payout operations, identity and trust depth, hourly work protection, support/dispute operations, and verified production E2E coverage.
