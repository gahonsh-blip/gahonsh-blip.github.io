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

## Live production snapshot — 11 December 2026

Read-only aggregate checks against the connected Supabase project found:

| Metric | Live count |
|---|---:|
| Client profiles | 14 |
| Freelancer profiles | 16 |
| Open jobs in the database | 3 |
| Proposals | 11 |
| Contracts | 10 |
| Active Project Catalog packages | 0 |
| Payment orders | 0 |

**Why the public feed looked empty:** the live `jobs_read` and catalog SELECT policies included `is_admin()` for both `anon` and `authenticated`, while EXECUTE on `is_admin()` is intentionally revoked from `anon`. A signed-out read therefore failed with SQLSTATE 42501 instead of returning the public rows. The fix is to split public `anon` read policies from authenticated owner/admin policies. A regression test now exercises both roles.

**Talent directory grant repair:** the security-invoker `public_profiles` view had been created, but the anonymous role lacked SELECT on the explicitly public profile columns. The missing public column grants were applied through the already-reviewed `repair_public_directory_grants` migration. A live `anon`-role query now returns the 30 safe public profile rows; private email and phone columns remain ungranted.

**Catalog supply:** the database has 16 freelancer profiles but no active package listings. The new form makes package scope clearer and gives freelancers a first-package path; no fictitious packages or jobs were inserted. Real listings must be published by the freelancers or approved clients who own the work.

**Payment readiness:** the order and webhook Edge Functions are deployed, and the payment schema is present, but there are no payment orders and no provider transaction evidence. The connected tools cannot read or set Edge Function secrets, so Razorpay test credentials, webhook registration and a Route test linked account still need the owner. No test payment or payout is claimed.

**Interactive E2E:** the saved browser profiles are not signed into client/freelancer accounts, and the browser automation wallet is below zero. Static/CI and database checks can proceed; two-account browser journeys must wait for a funded browser session and test-account sign-in.

## Current feature inventory from repository review

| Capability | Current implementation | Readiness / qualification |
|---|---|---|
| Client and freelancer accounts | Supabase Auth, role-aware profiles | Source implemented; production signup and email delivery must be re-tested before a launch campaign |
| Job marketplace | Job posting, search, category/type/experience filters, job details | Implemented |
| Proposals and hiring | Proposals, shortlist/reject/withdraw, atomic hire-to-contract RPC | Implemented |
| Talent discovery | Public freelancer profiles, skills, rates, availability, verification indicator, saved talent, invitations | Implemented; availability is self-declared and verification is owner review, not automated identity proof |
| Freelancer Project Catalog | Fixed-price packages with Basic/Standard/Premium tiers, explicit deliverables, exclusions, client requirements, price, delivery days and revisions | Implemented in source; the public database currently has 0 active packages, so real freelancer listings still need to be published |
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

- The live `jobs_read` and package SELECT policies invoked `is_admin()` for `anon`, even though anon EXECUTE is revoked. The fix splits public reads from authenticated owner/admin reads and adds SQL regression tests.
- The public profile view lacked anonymous SELECT grants on the safe profile columns. The existing grant migration has now been applied to production and the `anon` query returns the public profile rows.
- Project Catalog packages now require explicit deliverables and support exclusions/client requirements; requests prefill the job brief and invite the package owner. The live package count is still 0 until freelancers publish real offers.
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
- Live Supabase aggregates and role-scoped RLS probes were checked; the public-profile grants were applied and verified under the `anon` role.
- The new public-feed/catalog policy migration and package scope fields are in the release branch pending CI and production application.
- Payment secrets, KYC data and production money movement were not accessed or changed. Razorpay provider testing remains blocked until the owner configures test secrets and Route test account.
- Browser-based client/freelancer E2E remains unverified because the automation wallet is negative and the saved profiles are not authenticated.
