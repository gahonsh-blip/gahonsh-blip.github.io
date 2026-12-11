# Freelance marketplace competitor benchmark — Gahonsh

**Research date:** 11 December 2026  
**Scope:** Public product pages, official help centres, terms and fee pages.  
**Purpose:** Identify proven marketplace patterns that Gahonsh can adopt without copying competitors' branding or building expensive features before they are needed.

## Executive summary

There is no single winning marketplace model. The strongest platforms combine different strengths:

- **Upwork** is strongest as a project marketplace: job briefs, proposals, talent discovery, hourly and fixed-price contracts, work tracking, funded milestones and dispute assistance.
- **Fiverr** is strongest for productized services: searchable service listings, Basic/Standard/Premium packages, extras, custom offers, delivery and revision requests.
- **Freelancer.com** adds competitive bidding, contests, service listings and milestone payment protection.
- **PeoplePerHour** combines fixed-price Offers and custom project proposals with escrow and dispute handling.
- **Contra** emphasizes portfolio-led discovery, proposals, contracts, invoices and project management with commission-free freelancer payments.
- **Toptal** differentiates through rigorous talent screening and matching rather than an open bidding marketplace.
- **Guru** emphasizes SafePay, WorkRooms, flexible billing and long-term client relationships.
- **Truelancer** highlights project matching, candidate comparison, chat/files and Safe Deposit payment protection.

**Recommendation:** Gahonsh should not become a feature-for-feature clone. Keep the low-cost, no-paid-proposal model and combine an Upwork-style job marketplace with a Fiverr-style package catalog, transparent trust controls and an India-first payment path.

## Competitor comparison

| Platform | Discovery and hiring | Work / delivery model | Trust and payments | Pattern worth adapting |
|---|---|---|---|---|
| [Upwork](https://www.upwork.com/i/how-it-works/client/) | Job posts, custom proposals, talent search, invitations, profile reviews and AI-assisted matching | Hourly and fixed-price contracts; messages, files, work diary and milestones | Funded milestones, hourly payment protection and dispute assistance | Better structured project brief, compare proposals, milestone funding and transparent work approval |
| [Fiverr](https://help.fiverr.com/hc/en-us/articles/360010558038-How-Fiverr-works-for-clients) | Searchable Gigs, filters for budget/delivery/availability, seller profiles and agency listings | Basic/Standard/Premium packages, extras, custom offers, order delivery and revision requests | Checkout fees shown before payment; order completes after acceptance or the stated review window | Clear packages, deliverable lists, revision limits, extras and simple request-to-order flow |
| [Freelancer.com](https://www.freelancer.com/feesandcharges) | Project bidding, freelancer directory, services and design contests | Fixed-price/hourly projects, milestone workflows and contests | Milestone Payment System; published employer fees include 3% or $3 minimum on fixed-price projects and 3% on hourly payments | Optional contest format for suitable creative work; clear milestone and fee disclosure |
| [PeoplePerHour](https://support.peopleperhour.com/hc/en-us/articles/17826134619921-What-is-Escrow-and-how-is-it-used) | Fixed-price Offers and custom project proposals | Buyer/freelancer workstream, invoices and deliverables | Funds held in escrow and released on buyer approval, defined overdue conditions or dispute outcome | Make funding, acceptance, refund and dispute states visible in one project timeline |
| [Contra](https://contra.com/how-it-works/independents) | Portfolio-led discovery, opportunity feed, recommendations and proposals | Built-in contracts, invoices and project workspace | Commission-free freelancer payments are a key positioning point; payment rails and client fees vary by product/region | Strong portfolio pages and a unified client/freelancer project workspace |
| [Toptal](https://www.toptal.com/top-3-percent) | Curated network, screened applicants and matching | Managed engagements for specialist work | Screening and matching are the core trust signal | Introduce transparent skill verification and evidence-based profile quality; do not claim “top X%” without a real assessment |
| [Guru](https://www.guru.com/) | Search and hire experts with feedback scores | WorkRooms for communication, files, tracking and flexible billing | SafePay payment protection | Keep communication, milestones, files and payment history connected to a contract |
| [Truelancer](https://www.truelancer.com/) | Project posts, freelancer matching and candidate comparison | Chat, file sharing, fixed-price and hourly contracts | Safe Deposit / escrow-protected payments are emphasized | Simple compare-and-hire journey and explicit payment-protection states |

### Fee observations (not a recommendation to copy)

- Upwork publishes a 5% client service fee on its Basic client plan and a freelancer service fee that can range from 0% to 15%, depending on contract and plan.
- Fiverr's official buyer help page describes a 5.5% service fee plus an additional small-order charge for orders under the published threshold. Fiverr's own comparison guide describes its flat 20% seller commission.
- Freelancer.com publishes a fixed-price employer fee of 3% or US$3 (whichever is greater) and a 3% fee on hourly payments.
- Contra markets commission-free freelancer payments, but this should not be read as “no cost for every client action” or as a promise that every payout rail is free.
- PeoplePerHour, Guru and Toptal use different pricing and account models; compare their official fee pages before quoting a number in public copy.

Fees, thresholds and product availability can change by country, plan, currency and account type. Gahonsh should show its own exact fee before a client submits a project request or accepts a contract.

## What Gahonsh already has

The current repository already contains many of the patterns above:

1. **Upwork-style discovery:** client job posting, search/filter feed, proposal submission, shortlist/reject/withdraw, hiring and contract creation.
2. **Talent directory:** public freelancer profiles, skills, rates, availability, portfolio links, resumes, saved talent and invitations.
3. **Fiverr-style catalog:** fixed-price service packages with Basic/Standard/Premium tiers, delivery days, revisions, skills, package search and a seller management panel.
4. **Work management:** contracts, milestone checklists, private messages, file transfers, timesheets, reviews and dispute records.
5. **Retention and support:** saved jobs, saved searches/job alerts, notifications and support tickets.
6. **Admin controls:** verification decisions, dispute review, payment reconciliation and owner-only payout records.
7. **Payment foundation:** Razorpay order creation, server-side amount lookup, HMAC-verified webhooks, escrow state, payout state and regression tests.

These are code-level capabilities. They do not by themselves prove that every production integration is configured or that real money has moved.

## Gahonsh-specific gaps and recommended improvements

### 1. Payment and payout readiness — highest priority

The payment code is substantially more developed than the public payment setup. The order function is designed to use server-side contract amounts, and the webhook state machine distinguishes captured payments, processed refunds and transfers from pending/failed events. A separate payout state prevents an owner-approved release from being falsely shown as a completed bank payout.

Still required before marketing payment protection:
- Connect the merchant's Razorpay test account and run the complete checkout/webhook path.
- Test refund, partial refund, failed transfer, retry, payout reference and reconciliation.
- Complete KYC and confirm Razorpay Route eligibility for the business and intended payout countries.
- Run a controlled live transaction only after the test-mode evidence is complete.
- Do not promise cross-border payouts until the provider confirms supported countries and rails.

Official references: [Upwork payment protection](https://support.upwork.com/hc/en-us/articles/211062568-How-Upwork-protects-your-payments), [PeoplePerHour escrow](https://support.peopleperhour.com/hc/en-us/articles/17826134619921-What-is-Escrow-and-how-is-it-used).

### 2. Fee policy needs one source of truth

Current live Terms and Fees copy states **0% client platform fee and 2% freelancer fee**. The previously discussed Gahonsh business direction was **2% client fee + 2% freelancer fee**. The current database `platform_fee()`, escrow payout calculations and fee calculator are not yet a complete implementation of a two-sided 2% policy.

Before the next payment release, reconcile the approved policy across:
- Client checkout total and client fee.
- Freelancer gross amount, fee and net payout.
- `platform_fee()`, payment ledger and payout records.
- Fees calculator, Terms, Project Catalog, invoices and notifications.
- Refunds, partial refunds and payout reconciliation.

This is a business-rule/database migration, not a copy-only edit. The current live policy must not be changed in one page while backend calculations still use another policy.

### 3. Productized services

Gahonsh already supports packages, but the current “Request this package” action opens a normal project brief rather than charging immediately. This is a sensible safety choice for a young marketplace because the client and freelancer can confirm requirements before a contract exists.

Improve the package detail/request journey with:
- Included deliverables and explicit exclusions.
- Required client inputs and supported file formats.
- Revision count, delivery days and optional rush/extra scope.
- Freelancer portfolio samples and completed-work feedback.
- A fee preview and final agreed scope before contract acceptance.

### 4. Quality and trust

Adopt Toptal's emphasis on credible screening without making unsubstantiated “top 3%” claims:
- Distinguish identity-checked, portfolio-reviewed and skill-assessed labels.
- Show what evidence each badge represents and when it was reviewed.
- Add profile completeness and completed-contract history.
- Keep client and freelancer reviews tied to completed contracts.
- Add a clear report/dispute evidence timeline and response expectations.

### 5. Collaboration and work tracking

Upwork and Guru keep messages, files, milestones and work status close to the contract. Gahonsh has these pieces; the next task is to prove they work together under two real accounts:
- Test message send/read and notification delivery in separate client/freelancer sessions.
- Make milestone status and deliverable file history easy to understand.
- Improve hourly timesheet approval history before considering desktop screenshot tracking.
- Any future monitoring must be opt-in, transparent and privacy-reviewed.

### 6. Marketplace growth

The fresh public page retrieval showed zero job opportunities in the visible feed at capture time. A marketplace with no active jobs or real profiles cannot compete on feature count alone. Seed only real, permissioned listings; onboard the first cohort of clients and freelancers; measure time-to-first-proposal, time-to-hire, completed contracts, repeat clients and dispute rate.

## Recommended build sequence

| Priority | Workstream | Exit condition |
|---|---|---|
| P0 | Fee-policy reconciliation | One approved fee rule matches UI, terms, database, checkout, ledger and payout tests |
| P0 | Razorpay test mode and payout proof | Test checkout, webhook, refund and payout evidence pass against the provider test account |
| P0 | Production trust verification | Live RLS/schema probes and client-to-freelancer E2E pass; payment claims remain gated until configured |
| P1 | Catalog conversion | Package request captures requirements, exclusions, revisions, timeline and fee preview |
| P1 | Talent quality | Verification badges are evidence-based and profile information is complete |
| P1 | Collaboration QA | Two-account messaging, files, milestones and notifications pass browser E2E |
| P2 | Advanced marketplace | Explainable matching, optional contests, richer hourly work diary, invoices/tax exports and PWA, based on actual demand |

## Sources

Official product/help/fee pages reviewed on 11 December 2026:

- [Upwork — How it works for clients](https://www.upwork.com/i/how-it-works/client/)
- [Upwork — Payment protection](https://support.upwork.com/hc/en-us/articles/211062568-How-Upwork-protects-your-payments)
- [Upwork — Client pricing](https://www.upwork.com/pricing/client)
- [Upwork — Freelancer service fee](https://support.upwork.com/hc/en-us/articles/211062538-Learn-about-the-Freelancer-Service-Fee)
- [Fiverr — How it works for clients](https://help.fiverr.com/hc/en-us/articles/360010558038-How-Fiverr-works-for-clients)
- [Fiverr — Buyer service fees](https://help.fiverr.com/hc/en-us/articles/360050216133-Paying-for-orders-extras-or-custom-offers)
- [Fiverr — Terms of Service](https://www.fiverr.com/legal-portal/legal-terms/terms-of-service)
- [Fiverr — Fiverr vs Freelancer](https://www.fiverr.com/resources/guides/business/fiverr-vs-freelancer)
- [Freelancer.com — Fees and charges](https://www.freelancer.com/feesandcharges)
- [PeoplePerHour — Escrow](https://support.peopleperhour.com/hc/en-us/articles/17826134619921-What-is-Escrow-and-how-is-it-used)
- [Contra — How it works for independents](https://contra.com/how-it-works/independents)
- [Toptal — Top 3% screening](https://www.toptal.com/top-3-percent)
- [Guru — Official marketplace](https://www.guru.com/)
- [Truelancer — Official marketplace](https://www.truelancer.com/)

This benchmark describes public product information, not private competitor systems or guarantees. Recheck each provider's current terms before using fee values in a public comparison.
