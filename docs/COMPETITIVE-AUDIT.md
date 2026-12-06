# Gahonsh Freelancing — competitive audit, 6 December 2026

Benchmarked against Upwork, Fiverr, Freelancer.com, Contra and Toptal on the
things that actually decide whether a marketplace is usable: trust, price
clarity, filtering and how fast a visitor can find the right work.

## What Gahonsh already has (no change needed)

Verified in the code, not assumed:

- **Escrow and milestones** — present on the job and contract flow.
- **Ratings, reviews, completion rate, response time** — rendered on profiles
  and talent cards.
- **Verified badges** — `is_verified` drives a badge on client and freelancer
  cards.
- **Dispute path** — a public `dispute-policy.html` plus an in-app report flow
  (`assets/js/report-issue.js`).
- **Filters on talent search** — availability, sort, verified-only, saved, new.
- **Filters on the job feed** — keyword search, 20 categories, project type,
  experience level, sort, saved-only, plus job alerts.
- **Fee calculator** with INR, GST and TDS handling.

That is most of the standard trust layer. The gaps were narrower than expected.

## Gaps found and fixed

1. **Fixed-price jobs showed only the minimum budget.** A brief with a
   $500–$2,000 range rendered as "Fixed Budget: $500", which reads like a $500
   job and understates the work. It now shows the full range.
2. **No budget filter on the job feed.** Every competitor lets a freelancer cut
   by budget; this feed let you filter by category, type and experience but not
   by money. Added a four-band budget filter (under $500, $500–2,000,
   $2,000–5,000, $5,000+) that runs on the fetched list, so it works on the
   Supabase engine and the local fallback alike. Hourly roles are compared at
   roughly one month of work (rate x 160) so both project types can share one
   control.
3. **No price comparison anywhere.** The fee page explained our 2% but never
   said what the big platforms charge, which is the question every freelancer
   actually asks. Added a sourced comparison table: Gahonsh 2% with free
   proposals, Upwork 0–15% plus paid Connects, Fiverr 20%, Freelancer.com
   around 10% plus paid bids, Contra 0%.
4. **No structured data on the marketplace pages.** Added `WebSite` +
   `SearchAction` on the job feed and a `FAQPage` on the fee page, so search
   results can show the fee answers directly.

## Still open (needs a product decision, not code)

- **Hourly time tracking.** Upwork's differentiator is a desktop tracker with
  payment protection. Nothing like it exists here.
- **Milestone escrow UI on the client side.** The data model supports
  milestones; the client dashboard has no release-approve flow.
- **ID verification.** `is_verified` is a flag an admin sets. No document
  upload or KYC path exists.

## Built: the three gaps (6 December, evening)

The audit listed three features that exist on Upwork but were missing here. All
three now exist as `workspace.html`, linked from both dashboards.

### 1. Milestone release flow
The engine already enforced `pending -> delivered -> accepted`, and
`Payments.record` already refused anything but the owner. What was missing was
any way for a human to drive it. The workspace lets the freelancer mark a
milestone delivered and the client accept it; an accepted milestone cannot be
reopened, which is the engine's own rule, so the UI cannot invent a shortcut.

### 2. Billable hours
A start/stop timer for hourly contracts with a weekly total and the last 20
entries, filtered per contract. Entries under a minute are refused rather than
saved as noise. This is time recording, not Upwork's payment-protected desktop
tracker: no screenshots, no keystroke data, and nothing is billed automatically.

### 3. Identity verification
A document upload with an explicit consent checkbox, 5 MB cap, and a status that
starts at `pending`. The verified badge still comes only from approval, never
from uploading. Privacy choice worth stating: only the file name, size and
submission time are kept in the browser. The document itself is not stored in
localStorage, so a shared device cannot leak it later.

### Honest limits
- Hours and verification submissions are stored per browser. Without a connected
  backend they do not sync across devices, and an admin cannot review them from
  another machine yet.
- The payment release itself still needs a payment provider. The flow records an
  approval and a payment record; it does not move money.
