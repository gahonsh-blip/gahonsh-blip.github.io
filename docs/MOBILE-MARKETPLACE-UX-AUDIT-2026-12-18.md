# Mobile Marketplace UX Audit — 18 December 2026

## Scope
This change is limited to `jobs.html` (Find Work) and `post-job.html` (Post a Job). No unrelated pages, Supabase schema, authentication policy, payments, or production data were changed.

## Research basis
- Upwork's official mobile guidance confirms that job search, saved jobs/searches, filters, and proposal submission are central mobile workflows.
- Upwork's Find Work guidance describes a search-led feed with filters used to narrow results and saved jobs/searches for return visits.
- Freelancer's official mobile product pages describe browsing projects, bidding, and posting projects on mobile; its app history describes a simplified browse page and a step-by-step Post Project flow.

## Findings and changes
### Find Work
- The search hero previously consumed substantial vertical space on phones, and the long filter panel preceded the jobs feed in document order.
- On phones, the feed now appears before the filter panel; filters remain accessible below the feed.
- The mobile hero is shorter, the explanatory paragraph and secondary save-search row are hidden at narrow widths, and job cards use tighter spacing while retaining title, budget, metadata, description, skills, save, and view actions.
- Desktop/tablet layout is unchanged by the mobile-only overrides.

### Post Project
- The existing form was a single long visual sequence.
- Added clear section markers for Project basics, Budget and timeline, and Scope, skills and publish.
- Improved mobile spacing, touch target sizing, input font sizing, and submit-button visibility.
- Existing field IDs, client/admin role gate, pricing model switching, catalog prefill, skills selection, validation and Supabase job creation logic are retained.

## Regression coverage
Added `test:marketplace-mobile-ux` and included it in `npm test`. It asserts feed-first mobile ordering, compact hero behavior, section markers, and preservation of the existing form submission path.

## Verification limits
Automated source assertions are not a substitute for browser-based visual QA. Verify at 320px, 360px, 390px, 430px widths and desktop; test signed-out, freelancer, and client account states; test fixed/hourly budgets and catalog-prefilled project requests. No production deployment or live backend mutation is part of this change.
