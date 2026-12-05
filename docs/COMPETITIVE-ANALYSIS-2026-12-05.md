# Competitive Analysis and Talent-Growth Features

Date: 2026-12-05
Scope: discovery, matching, reputation and client identity. Payment, escrow,
payout and currency features are deliberately excluded because GAHONSH does not
move money yet.

## Executive summary

GAHONSH already covers the working transaction: signup, job post, proposal,
hire, contract, milestones, file delivery, review and dispute. Its gap against
the large marketplaces is not the transaction record. It is **discovery**:

- a client cannot say "show me the freelancers who fit this job";
- a freelancer's work is a single portfolio URL, not named samples;
- a new freelancer has no way to stand out before the first review;
- a client has no business identity beyond a display name.

This change closes those four gaps with deterministic, explainable features.
It does not copy Upwork's Connects, Fiverr's gig catalogue, Freelancer.com's
contest model or Toptal's recruiter screening. Those are different operating
models, and copying them without their supply, trust and payment machinery
would create empty features.

## Competitor positioning

The table records public positioning, not audited internal metrics. Figures
change; treat them as directional.

| Platform | Core model | Strongest discovery feature | Reputation signal | Client identity | What GAHONSH should learn | What GAHONSH should not copy |
| --- | --- | --- | --- | --- | --- | --- |
| **Upwork** | Open bidding, hourly or fixed contracts | Search, invites, Talent Scout, Project Catalog, AI-assisted matching | Job Success Score, Top Rated, verified payment | Client history and spend | Explainable fit signals, saved talent, invites | Connects economy, paid boosts, opaque ranking |
| **Fiverr** | Productised gigs with fixed packages | Gig search, Seller Levels, Buyer briefs, Fiverr Pro | Seller level, reviews, response time | Usually light | Package clarity, fast first purchase | Race-to-the-bottom pricing, 20% flat fee |
| **Freelancer.com** | Open bidding plus contests | High-volume bidding, contests, skill tests | Ratings, exams, Preferred Freelancer | Basic | Skill tests, contest for creative work | Bid volume as a quality signal, contest spam |
| **Flexing It** | Curated consulting projects, India/SEA focus | Flexscore matching, project alerts, profile review | Vetted profile, experience | Enterprise client | Matching by skills and availability, curated profile quality | Full concierge model without a delivery team |
| **Toptal** | Recruiter-led, heavily vetted network | Concierge matching, trial engagement | Multi-stage screening, "top 3%" | Enterprise | A visible quality bar and a trial step | Claiming a screening depth the platform does not operate |

Sources are listed at the end. Public descriptions differ from audited data;
the comparison is about product shape.

## Where GAHONSH stands

### Already strong

- Real accounts and role separation (`client`, `freelancer`, `admin`).
- RLS on every public table, with owner-scoped writes.
- A complete contract record: proposal, hire, milestones, delivery, review,
  dispute, support ticket.
- Private file transfer with a 25 MB limit and a MIME allow-list.
- A public worker record and a private owner record.
- An offline engine that mirrors the SQL rules, so the flow is testable before
  live credentials exist.
- A 2% fee record and Razorpay test-mode plumbing. This is not a live payout
  system and must not be described as one.

### Gaps this change closes

| Gap | Feature | Why it matters |
| --- | --- | --- |
| No job-aware talent shortlist | **Smart Talent Matching** | A client sees who fits the posted skills, with reasons |
| Work history is only a URL | **Work Passport** | Named samples, skills and links make a profile credible |
| New members are invisible | **New Talent** badge and filter | A first-time freelancer gets a fair discovery surface |
| Clients are anonymous names | **Client Business Profiles** | Freelancers can judge the business behind the post |

### Gaps that remain (not in this change)

| Gap | Why it is still open | Safe next step |
| --- | --- | --- |
| Live escrow / payout | Needs a payment provider, KYC, reconciliation and support runbooks | Finish the Razorpay live-mode checklist; do not advertise protection before it works |
| Identity/KYC verification | Current verification records evidence type only | Keep the admin review; add a provider only with a privacy review |
| Skill tests | Useful, but a test bank and anti-cheat are a product of their own | Start with a small, reviewed test set for three categories |
| Saved-search email alerts | In-app alerts exist; email depends on the outbox | Verify the Resend sender and consent flag in production |
| Multi-currency | The ledger stores one currency code | Add only with a real provider and FX policy |
| Mobile apps | The site is responsive | Measure demand before building |

## The four features

### 1. Smart Talent Matching

Entry point: `find-talent.html?job=<job id>`, linked from the job-details
sidebar as **Find matching talent**.

Score (0–100):

| Signal | Points |
| --- | --- |
| Required-skill overlap | 50 × matched / required |
| Verified profile | 10 |
| Available now | 10 (busy 4) |
| Rating | up to 20 |
| Completed contracts | up to 10 |

The card prints the label and the reasons. The default sort becomes **Best
match** when the page is opened from a job. No machine-learning model, no API
key and no paid placement.

Design choice: a transparent score is more useful than a black box at this
stage. A client can disagree with a reason and still open the profile.

### 2. Work Passport

The public record modal now carries:

- a level: Starter, Rising Talent, Skilled Professional, Expert, Elite
  Professional;
- the success score from `worker_ratings` (60% completion, 40% rating);
- structured work samples from `portfolio_items`;
- recent completed project titles and dates.

The level is computed, not granted. It cannot be bought or self-assigned.

### 3. New Talent

A member with no completed contract and no review gets a **New Talent** badge
and can be isolated with **New talent only**. This is honest: it says "new",
not "top rated".

### 4. Client Business Profiles

A client can add company name, industry, size, website and a short description.
The fields appear on the client record, the job-details client card and the job
card snippet. They are public; email and phone remain private.

This helps a freelancer answer "who is hiring me?" without exposing personal
contact data.

## Data and security model

- `portfolio_items` has RLS on. Public read; owner-only insert, update and
  delete; a definer trigger refuses a non-freelancer owner.
- `public_profiles` runs with `security_invoker = on` and exposes
  `portfolio_count` plus the client company fields. It never exposes email,
  phone or storage paths.
- The five company columns have length, enum and URL `CHECK` constraints.
- The client and the offline engine apply the same rules before the write, so
  the same action does not succeed in one browser and fail in another.
- The profile update is allow-listed; `role`, `is_verified`, `email` and `id`
  are not accepted.

## Verification evidence

Run on 2026-12-05:

- `npm test` — all static and runtime suites passed.
- `npm run check:sql` — schema plus every migration applied; portfolio RLS,
  anonymous read, stranger write refusal, client-owner refusal, URL checks,
  company-field checks and the public record payload passed.
- `npm run test:local` — 272 authorization cases, including the new portfolio
  and company-profile cases.
- `npm run test:security` — 134 files; no secret, unsafe sink or missing view.

The live project still needs the new migration applied by the owner. Until
then, the UI shows a setup message for the portfolio block rather than silently
dropping writes. The matching and company display degrade to what the existing
view provides.

## Roadmap after this change

1. Apply
   `supabase/migrations/20261216000000_add_portfolio_and_client_business_profile.sql`
   to the production project.
2. Run `npm run check:live` and `npm run check:live-security`.
3. Invite a small cohort of workers and clients; measure profile completion,
   work-sample count and invite-to-proposal conversion.
4. Add skill tests only after the cohort shows demand.
5. Revisit escrow and payout with the existing payment readiness audit; do not
   claim protection before a provider is live.

## Success measures

| Measure | Target after 30 days |
| --- | --- |
| Freelancer profiles with at least one work sample | 30% of active freelancers |
| Jobs opened through **Find matching talent** | 20% of job-details views |
| Invites sent from a matched shortlist | 10% of matched sessions |
| Client profiles with a company name | 40% of active clients |
| Proposal-to-hire rate for matched invites | Measured, not promised |

These are product measures, not revenue claims.

## Sources

- Upwork / Fiverr / Freelancer.com / Toptal comparison, 2026:
  <https://www.bestjobsearchapps.com/articles/en/fiverr-vs-upwork-vs-freelancercom-vs-toptal-2026-comparison-for-freelancers-and-employers>
- Fiverr's comparison of Upwork alternatives, 2026:
  <https://www.fiverr.com/resources/guides/business/upwork-alternatives>
- Flexing It, "How Flexing It works for Independent Talent":
  <https://www.flexingit.com/blog/how-flexing-it-works>
- Flexing It company overview (consultant and client numbers):
  <https://www.crunchbase.com/organization/flexing-it>
- Platform fee comparison, 2026:
  <https://damongo.com/best-freelance-platforms-in-mid-2026-upwork-vs-fiverr-vs-contra-vs-toptal-vs-freelancer-comparison-2>

Fee figures are included only to explain competitor positioning. GAHONSH's own
2% fee is a recorded platform fee, not a live checkout or escrow charge.
