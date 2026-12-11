# Gahonsh Freelancing marketplace benchmark and current gaps

**Audit date:** 11 December 2026  
**Repository:** [gahonsh-blip/gahonsh-blip.github.io](https://github.com/gahonsh-blip/gahonsh-blip.github.io)  
**Production site:** https://gahonsh-blip.github.io/  
**Benchmark detail:** [COMPETITOR-BENCHMARK-2026-12-11.md](COMPETITOR-BENCHMARK-2026-12-11.md)

> This replaces the 4 December snapshot. Earlier notes about job alerts, catalog packages, timesheets and the payment state machine were stale or incomplete by this audit date.

## Executive assessment

Gahonsh already has a substantial two-sided marketplace foundation. It is not starting from zero and does not need a ground-up rewrite. The next step is to close the gaps between a feature being present in source code and a feature being proven in production with real users, provider credentials and end-to-end browser tests.

The strongest product direction is a lightweight, low-fee marketplace combining:
- Upwork-style job posts, proposals, talent search and longer contracts.
- Fiverr-style fixed-price packages through the Project Catalog.
- Contra-style freelancer portfolios, proposals, contracts and project workspace.
- India-first UPI/INR operations, with international support added only where payment and compliance rails are available.

## Current feature inventory from repository review

| Capability | Current implementation | Readiness / qualification |
|---|---|---|
| Client and freelancer accounts | Supabase Auth, role-aware profiles | Source implemented; production signup and email delivery must be re-tested before a launch campaign |
| Job marketplace | Job posting, search, category/type/experience filters, job details | Implemented |
| Proposals and hiring | Proposals, shortlist/reject/withdraw, atomic hire-to-contract RPC | Implemented |
| Talent discovery | Public freelancer profiles, skills, rates, availability, verification indicator, saved talent, invitations | Implemented; availability is self-declared and verification is owner review, not automated identity proof |
| Freelancer Project Catalog | Fixed-price packages with Basic/Standard/Premium tiers, price, delivery days, revisions and skills | Implemented; requesting a package opens a project brief rather than an instant paid order |
| Saved jobs and job alerts | Saved jobs, saved searches and alert notifications | Implemented; no paid-connects system |
| Contract workspace | Contracts, milestones, private messages, file transfers and status actions | Implemented; milestone rows are work-approval records and must not be confused with funds held |
| Hourly work | Daily timesheet submission and client approval | Implemented as a record of hours; not a screenshot-based desktop work diary or automatic billing |
| Reviews and trust | Contract-linked reviews, ratings, reports, verification requests and disputes | Implemented; manual review capacity is required |
| Support | Private support tickets and owner replies | Implemented |
| Admin operations | Owner dashboard, dispute review and payment reconciliation surfaces | Implemented in source; test with a real owner session before launch |
| Payment checkout | Razorpay order Edge Function, server-derived contract amount, test/live key-mode guard | Code implemented; provider account, keys and live checkout are not verified in this audit |
| Escrow state | Signature-verified webhook, idempotent provider events, amount/currency checks, processed-refund and processed-transfer handling | Database logic and offline PGlite regression checks exist; a real provider transaction is still required |
| Payout proof | Separate pending/paid/failed state; provider transfer event or owner-recorded bank reference | State and reconciliation logic exist; automatic Route transfer must not be claimed until connected and tested |
| Realtime messaging | Private contract messaging page | Do not advertise realtime delivery until a live multi-session test proves it |

## Competitor-derived gaps to prioritize

1. **Production payment proof:** run Razorpay test checkout, capture, refund, milestone release and payout confirmation against the connected merchant test account. Then complete KYC and a controlled live test before advertising protected payments.
2. **Fee-policy reconciliation:** current Fees and Terms pages publish 0% client fee and 2% freelancer fee. The database `platform_fee()` and payout calculations also implement a 2% freelancer-side fee; there is no client-side platform fee in the current policy. Keep this 0%/2% rule consistent across checkout, escrow, payout, calculator, Terms, catalog and invoices unless the owner explicitly approves a future change.
3. **Package ordering:** keep the current scope-first request flow, but improve it with a clear package summary, included deliverables, exclusions, revision limits, client requirements and a transparent fee preview before the client submits the brief.
4. **Trust and verification:** distinguish owner-reviewed documents from verified identity, validate portfolio claims, and make profile completeness and completed-contract history visible without exposing private data.
5. **Collaboration:** prove message delivery and notification reliability in two browser sessions; add realtime subscriptions only if they materially improve the current polling design and remain secure.
6. **Hourly work diary:** consider richer time logs and approval history after fixed-price payment protection is proven. Screenshot capture should require explicit, transparent consent and a clear privacy policy.
7. **Liquidity and growth:** seed real, permissioned job listings and freelancer portfolios. The live public job-feed scrape on 11 December showed zero listed opportunities at capture time; this is a marketplace supply/demand issue, not a reason to invent sample jobs.
8. **Operational readiness:** support tickets, dispute evidence, refund records, payout references, admin audit trails and support response targets need real operational ownership.

## Important discrepancies found

- `catalog.html` claimed “no commission” although package requests enter the normal job/contract flow and the Fees/Terms pages publish a freelancer marketplace fee. The catalog copy has been corrected in this change.
- This file was still a 4 December snapshot and incorrectly listed job alerts as missing, timesheets as unapplied and signup 429 as the current blocker. The inventory above reflects newer repository implementation; the last documented live end-to-end file-transfer run was 9/9 on 5 December, so it must be repeated before launch.
- Current public fee copy and backend calculation are aligned at 0% client + 2% freelancer. A future change to the fee policy would require coordinated UI, legal-copy and database updates; no fee change is made in this audit.
- A milestone marked accepted is not proof that money has been paid. `escrow_state` and `payout_state` are separate for this reason.
- The payment state machine has later hardening migrations after the initial escrow migration. Do not evaluate the initial migration in isolation; the consolidated schema and `npm run check:sql` exercise the hardened final state.

## Recommended delivery sequence

### P0 — before taking real payments
- Keep the current 0% client / 2% freelancer policy consistent and add regression coverage if the policy changes.
- Run the full Razorpay test-mode flow with the owner's test credentials and verify provider webhooks.
- Test refund, partial refund, failed transfer, retry and payout-reference paths.
- Re-run live schema/RLS probes and a real client-to-freelancer browser journey.
- Keep all payment claims gated until the provider reports the relevant state.

### P1 — marketplace conversion and trust
- Improve package detail/request flow and the package fee preview.
- Add clear portfolio case studies and structured deliverable examples.
- Add profile completeness, verification status explanations and better search facets.
- Validate messaging, notifications and dispute evidence UX across client and freelancer sessions.

### P2 — scale only after real usage
- Skill assessments, stronger matching, agency/team accounts, richer hourly work diary, invoices/tax exports, PWA and additional currencies.
- Add AI matching only with explainable relevance signals and user control; do not present an untested score as verified quality.

## Validation completed for this audit

- Repository tree and current `main` source reviewed.
- Competitor official product/help pages researched; source links and comparison matrix are in the benchmark report.
- Live public routes `catalog.html`, `jobs.html`, `find-talent.html`, `marketplace-dashboard.html` and `fees.html` returned readable page content during a fresh scrape.
- Public page retrieval is not a substitute for authenticated browser E2E. The marketplace feed showed 0 opportunities in the retrieved page at capture time; the private dashboard correctly requires sign-in.
- Payment secrets, live payment credentials, KYC data and production money movement were not accessed or changed in this audit.
