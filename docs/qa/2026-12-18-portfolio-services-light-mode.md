# Portfolio and Services Light-Mode QA — 18 December 2026

## User-reported evidence
Two screenshots show the Portfolio page with dark project thumbnails in Light mode and the Services page with a large dark service-category section.

## Root causes
1. Portfolio cards use the page-local `.project-thumb` selector with a hard-coded dark background. The shared stylesheet had a light override for the older `.port-mockup` selector, which does not match the actual portfolio thumbnail markup.
2. Services page adds a page-local style block after the shared stylesheet. It hard-codes `.marketplace-services`, `.mkt-card`, headings, and copy in dark colors. The shared theme did not include these page-specific selectors, so the section remained dark in Light mode.

## Fix
Extended `theme.css` with explicit light-mode overrides for portfolio cards, thumbnails, project text and tags; the Services marketplace section, cards, headings, body copy and links; and the custom solution banner and comparison table headers.

## Regression test
Added `scripts/check-portfolio-services-light-mode.mjs` and wired it into `npm test`. The test verifies the selectors and that both pages load the shared theme stylesheet.

## Release gate
Changes are isolated on `fix/portfolio-services-light-theme-2026-12-18`. CI, PR review, merge and live visual verification are pending. No production deployment has been claimed.
