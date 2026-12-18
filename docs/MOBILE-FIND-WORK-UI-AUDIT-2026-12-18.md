# Mobile Find Work UI Audit & Fix — 2026-12-18

## Confirmed issue

On phone-width screens, `jobs.html` rendered the full, long filter sidebar before the jobs feed. The category list alone contains many options, so the first screen was dominated by filters and the live job cards were pushed far below the fold. The mobile layout had no compact disclosure control to hide that panel. This made the feed difficult to discover and contributed to the reported impression that the job cards were scrolling/overlapping the filter area.

## Changes

- Wrapped the existing filter sidebar in a semantic `details/summary` disclosure; all current filter controls remain intact.
- At widths of 600px and below, the filter panel now starts collapsed and can be opened with a 52px-tall, touch-friendly **Filters** control.
- The feed remains directly after the compact filter control, so job listings are visible without scrolling past the full filter list.
- At tablet and desktop widths, the filter panel remains expanded; the desktop two-column/sticky layout and tablet layout are retained.
- Added viewport-change handling so resizing between phone and larger widths restores the appropriate expanded/collapsed state.
- Kept the existing filter input IDs, radio names, selects, event bindings, saved jobs, search, sorting and live feed data flow unchanged.
- Added `scripts/check-mobile-find-work.mjs` and wired it into `npm test`.

## Regression coverage

The new test checks:
- the disclosure semantically wraps the complete existing sidebar;
- the jobs feed follows the disclosure;
- the mobile collapsed state hides the long sidebar without removing it;
- the viewport breakpoint handler preserves desktop/tablet behavior;
- the feed can shrink within the mobile grid; and
- the test is included in the repository's full test command.

The existing responsive-layout, accessibility, jobs-feed, build and full repository test suites remain required CI checks.

## Scope and verification limits

This patch changes only the Find Work page layout and its static regression coverage. It does not change Supabase, authentication, proposal submission, payments, RLS, or production data.

Automated source-level checks do not replace real-device visual QA. After GitHub Pages publishes the merged commit, the live `jobs.html` page must still be checked at phone widths (320px, 360px, 390px and 430px), tablet and desktop, including opening/closing filters, scrolling, search and filter selection. Any additional site-wide visual defect must be recorded separately with a reproducible page/viewport before claiming it is fixed.
