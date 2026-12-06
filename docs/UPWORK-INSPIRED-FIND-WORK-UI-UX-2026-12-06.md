# GAHONSH Find Work — Upwork-Informed UI/UX Audit
Date: 2026-12-06

## Research basis
This is a pattern and information-hierarchy review, not a pixel-for-pixel copy of Upwork. The comparison uses Upwork's current public Help Center guidance and published workflow material:
- Find Work: search, save jobs, saved searches, and result feedback: https://support.upwork.com/hc/en-us/articles/211063078-How-to-search-for-jobs-on-Upwork
- Advanced job search and Boolean search: https://support.upwork.com/hc/en-us/articles/1500007921782-How-to-use-advanced-search-techniques-to-find-jobs
- Job feed matching, filters, and job evaluation: https://support.upwork.com/hc/en-us/articles/34954643219987-Intro-to-Upwork
- Applying to a job: https://support.upwork.com/hc/en-us/articles/211062998-How-to-submit-a-proposal-on-Upwork

Upwork notes that Find Work may vary because it tests different experiences. Therefore, exact pixel dimensions are not treated as universal or guaranteed.

## Upwork patterns observed
1. A prominent search entry point and quick path to more advanced filtering.
2. A feed/search/saved mental model, with saved jobs and saved searches available after the initial scan.
3. Search results expose enough information to decide whether to open a job: title, short description, job type, experience, duration/engagement, skills and proposal competition.
4. Filters narrow by relevant dimensions such as experience, job type, proposals, client history/location and project attributes.
5. The job detail page expands the brief and client context; the feed card remains concise.
6. The application action is distinct from save/shortlist.

## GAHONSH baseline audit
- Existing page already had a search bar, category/job-type/experience filters, sort, budget filter, saved-only checkbox and saved-search controls.
- Existing cards showed title, category, experience, duration, proposal count, budget, description, skills and client identity.
- The visual hierarchy was less scan-friendly: metadata was crowded beneath the title, budget was isolated in the same row, and the card lacked a clear posted-age label.
- A green shield icon appeared beside every client name even though the markup did not check `client.is_verified`. This could imply verification without evidence. The new version only shows a Verified badge when the data explicitly says `is_verified === true`.
- Mobile cards relied on wrap behaviour rather than a deliberate stacked hierarchy.

## Applied design decisions
- Desktop: retain a left filter rail and a single readable results column; widen the content canvas to 1,440px and use a 260px filter rail. Moved the Budget control into that rail so the results column is not pushed into an unintended extra grid row.
- Mobile: collapse filters into a single-column panel; stack title and budget; make Save and View job full-width touch targets.
- Typography: 1.22rem job title on desktop, 1.08rem on small screens; 0.84rem metadata; 0.94rem description with 1.65 line-height; 0.76rem skill chips.
- Card scan order: posted age/category → title/budget → job type/experience/duration/proposals → description → up to six skill tags → client/location/verified state → Save/View job.
- Keep the existing GAHONSH colour tokens and branding; do not reproduce Upwork's logo, exact colours or proprietary layout.
- Keep the existing saved jobs, filters, search, and navigation behaviour; this is a presentation-layer improvement.

## Responsive behaviour
- Desktop: two-column marketplace layout, sticky filters, fluid result cards.
- Tablet: filters become a two-column non-sticky panel above results.
- Mobile (≤600px): one-column filters, stacked card heading, readable body copy, and 44px minimum action controls.

## Verification boundaries
The change is limited to Find Work presentation and card rendering. No Supabase schema, RLS policy, payment, proposal submission or authentication logic is changed. Automated static regression assertions are added. A real signed-in browser screenshot/visual regression on multiple viewport sizes remains a separate final QA step.
