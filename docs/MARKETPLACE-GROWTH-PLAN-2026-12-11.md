# Gahonsh Freelancing — 30-day real marketplace growth playbook

**Prepared:** 11 December 2026  
**Principle:** real people, real projects, permissioned listings only. Never seed fake jobs, fake freelancer profiles, invented reviews or copied competitor listings.

## Live baseline

Read-only aggregate checks on the production Supabase project found:

| Metric | Baseline |
|---|---:|
| Client profiles | 14 |
| Freelancer profiles | 16 |
| Open jobs | 3 |
| Proposals | 11 |
| Contracts | 10 |
| Active catalog packages | 0 |

The public job-feed RLS defect and public profile grants are being corrected. Once the public-read migration is applied and verified, the three open jobs should be discoverable to signed-out visitors. There are currently no active freelancer packages to browse.

## 30-day activation plan

### Days 1–3: restore discovery and trust

- Confirm signed-out visitors can read the three open jobs and safe public freelancer profiles.
- Run client and freelancer account checks after the owner supplies test accounts.
- Ensure every live job has a clear budget, category, scope, required skills and response owner.
- Do not mark a job as open unless the client confirms it is still available.

**Exit:** anonymous discovery reads pass; each of the three open jobs is confirmed by its client.

### Days 4–10: activate the existing freelancer cohort

- Invite the 16 existing freelancer profiles to complete their public profile and publish at least one real package.
- Ask each freelancer to provide a genuine sample/portfolio link, clear deliverables, exclusions, required client inputs, delivery days and revision count.
- Publish Basic/Standard/Premium tiers only when the freelancer genuinely offers different scopes.
- Explain the current fee policy: 0% client platform fee and 2% freelancer platform fee; no paid proposals.
- Verify each package owner and scope before promotion. Do not write packages on behalf of freelancers without their approval.

**Suggested first activation target:** 8 real packages from 8 willing freelancers. This is a goal, not a current count.

### Days 11–17: activate existing clients

- Contact the 14 existing client profiles through approved channels and ask whether they have a real project ready to post.
- Use the project brief template below to make postings actionable.
- For each job, confirm the client owns the requirement, budget and timeline.
- Use the existing invitation feature to invite suitable freelancers; keep the job public so other freelancers can also submit proposals.
- Follow up on the 3 open jobs and 11 existing proposals. Do not change proposal or job status without the account owner's decision.

**Suggested target:** 5 additional real jobs from clients who explicitly approve posting.

### Days 18–24: referral and local business outreach

- Share the live catalog and talent-directory links with existing business contacts, startup communities, local colleges and professional groups.
- Ask active freelancers to refer one genuine client and active clients to refer one specialist.
- Use WhatsApp Business, LinkedIn posts and direct introductions; no paid ads are required for this first test.
- Never bulk-message scraped addresses or add people to groups without consent.

### Days 25–30: measure conversion and improve

Track weekly:
- New verified client and freelancer signups.
- Profiles completed and packages published.
- Confirmed open jobs and proposals per job.
- Median time to first proposal.
- Invitations accepted.
- Contracts started and completed.
- Repeat clients, cancellations and disputes.
- Payment test status separately from live payment status.

Do not optimize for signups alone. A marketplace becomes useful when a real client gets a relevant proposal and a real freelancer completes paid work.

## Project brief checklist for clients

A good posting includes:
1. What outcome is needed and why.
2. Exact deliverables and file formats.
3. What the client will provide (source files, access, content or approvals).
4. Explicit exclusions and out-of-scope work.
5. Fixed budget or hourly range, currency and payment arrangement.
6. Required skills and experience.
7. Target delivery date and review/acceptance process.

## Freelancer package checklist

Every package should contain:
- A 5–120 character title and a concise summary.
- Included deliverables (at least 20 characters).
- Exclusions (what is not included).
- Client requirements (what the buyer must supply).
- Price, delivery days and revision count.
- Skills and at least one real portfolio sample where available.

A package request creates a job brief and invites its publisher. It is not a paid order and must not be advertised as funded escrow until the payment provider has been configured and tested.

## Ready-to-send invitation copy

### Freelancer invitation

> Gahonsh Freelancing is opening its Project Catalog for real fixed-price services. Please review your profile and publish one service you genuinely deliver. Include exact deliverables, exclusions, client inputs, delivery time, revisions and a real portfolio sample. Publishing is free. The current platform fee is 2% on the freelancer side; proposals are free. Please publish only services you can accept and deliver.

### Client invitation

> Gahonsh Freelancing is onboarding real business projects. If you have a current requirement, post the scope, deliverables, budget, timeline and required skills. You can review proposals and invite specialists directly. Client platform fee is currently 0%, and proposals are free. Please post only an active project you are authorized to hire for.

## Launch decision gates

- Do not announce protected escrow until Razorpay test checkout, signature-verified webhook, refund and Route transfer tests pass.
- Do not announce automatic payouts until a test transfer is confirmed by the provider.
- Do not claim a freelancer is verified unless the owner has reviewed the relevant evidence.
- Do not create sample profiles, sample jobs or reviews in production to make the marketplace look busy.
- Keep the current 0% client / 2% freelancer policy consistent across checkout, terms, invoices and payout calculations.
