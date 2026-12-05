# Talent Growth: Matching, Work Passport and Client Business Profiles

This layer makes the marketplace easier to hire from without adding a payment
feature. Every signal is a record the member controls; nothing here holds or
moves money.

## 1. Smart Talent Matching

`find-talent.html?job=<job id>` turns the talent directory into a shortlist for
one posted project. The job-details sidebar links to it with **Find matching
talent**.

The score is deterministic and explainable:

| Signal | Weight |
| --- | --- |
| Required-skill overlap | 50 points, scaled by how many required skills the freelancer lists |
| Verified profile | 10 |
| Available now | 10 (busy adds 4) |
| Rating | up to 20, scaled from the 5-star average |
| Completed contracts | up to 10, one point each |

The card prints the score, the label (`Best match` / `Good match` / `Possible
match`) and the reasons. There is no model, no API key and no hidden ranking.
`Best match` sorts first when the page is opened from a job and the sort stays
on the default or **Best match**.

The score is a discovery aid, not a promise. A client still reads the profile,
the passport and the proposal.

## 2. Work Passport

The public record modal is now a **Work Passport**:

- **Level** — Starter, Rising Talent, Skilled Professional, Expert, Elite
  Professional. The level is computed from completed contracts, review count
  and success score. It is a label, not a badge an admin grants.
- **Success score** — the same `worker_ratings.success_score` the directory
  shows: 60% completion rate plus 40% rating. It stays `NULL`, never `0`, for a
  member with no finished work and no reviews.
- **Work samples** — named projects from `portfolio_items`, with a description,
  skills and an optional project link.
- **Recent completed work** — the existing list of completed project titles and
  dates.

Public records still never expose earnings, budgets, client identities or the
other party's name.

### Portfolio rules

| Rule | Where it is enforced |
| --- | --- |
| Only a freelancer profile owns a work sample | `validate_portfolio_item()` trigger, plus the local engine |
| Anyone may read a sample | RLS `portfolio_items_public_read` |
| Only the owner may add, edit or remove | RLS owner policies on `freelancer_id = auth.uid()` |
| A project or image link must be http/https | `CHECK` constraints, the client sanitizer and the local engine |
| Title 3–120 characters, description 20–1000 characters | `CHECK` constraints, client and local validators |
| At most 12 skills per sample, each 1–40 characters | `validate_portfolio_item()` trigger, client and local validators |
| At most 12 samples are shown on a passport | public read helpers |

The profile editor shows the portfolio manager only for a freelancer. A client
sees the business-profile block instead.

## 3. New Talent

`public_profiles.portfolio_count` and `worker_ratings` let the directory mark a
member with no completed contract and no review as **New Talent**. The filter
**New talent only** narrows the list. This gives a new freelancer a visible
place without inventing a review or a completed job.

## 4. Client Business Profiles

A client may add:

- `company_name`
- `company_industry`
- `company_size` (`1-10`, `11-50`, `51-200`, `201-500`, `500+`)
- `company_website` (http/https only)
- `company_description` (20–1000 characters)

The fields appear on the client record modal, the job-details **About the
Client** card and the job card's client snippet. They are public through
`public_profiles`; `email` and `phone_number` stay private. The profile save is
role-aware: a client sends company fields, a freelancer sends the freelance
fields, and neither can send `role`, `is_verified` or an `id`.

## Data and migration

Fresh installs get everything from `docs/marketplace-schema.sql`. An existing
project needs:

```text
supabase/migrations/20261216000000_add_portfolio_and_client_business_profile.sql
```

It adds the five profile columns and constraints, the `portfolio_items` table,
its RLS policies and trigger, the extended `public_profiles` view, and the
replacement `get_worker_record()` / `get_client_record()` functions.

## Verification

```bash
npm run test:local
npm run check:sql
npm run test:schema
npm test
```

`test:local` covers adding, listing, validating and removing a work sample,
the client-can-not-own-a-sample rule, the public count, the rating map and the
company fields. `check:sql` covers the same rules against a real PostgreSQL,
including anonymous read, stranger write refusal and the definer trigger.
