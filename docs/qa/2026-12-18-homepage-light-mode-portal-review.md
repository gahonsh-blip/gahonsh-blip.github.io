# Homepage light-mode and portal access review — 18 December 2026

## Scope
Reviewed the homepage theme implementation, the shared theme stylesheet/script, the portfolio page, and the marketplace portal entry flow in the GitHub Pages repository.

## Finding: homepage light-mode contrast
The homepage defines several panel backgrounds directly in its page-local CSS rather than using the shared theme tokens. The existing light-mode overrides changed the page palette and some cards, but did not replace all of those hard-coded dark panel surfaces. This caused dark panels and low-contrast text to remain after switching to Light mode.

### Fix
Added page-scoped light-mode overrides for the portfolio panel, direct-services panel, final CTA panel, process cards, service cards, trust cards, headings, body copy, icons, and panel links. Dark mode is unchanged.

### Regression coverage
Added `scripts/check-homepage-light-mode.mjs` and wired it into `npm test`. It checks that the homepage has explicit light-mode overrides for the affected surfaces.

## Finding: Portal navigation while signed out
The Portal link is intentionally public as a navigation entry point. The portal page itself checks the current user before rendering private dashboard content. When no user is authenticated, it renders a sign-in/join prompt instead of the user's projects, proposals, or contracts.

### Recommendation
Keep the Portal entry visible to signed-out visitors. Hiding the entry would make the marketplace harder to discover and is not an access-control boundary. Continue enforcing authentication in the portal page and backend RLS policies; navigation visibility must never be treated as authorization.

## Validation status
- Source review: completed for the affected homepage styles and portal sign-in branch.
- Regression test: added; execution/CI result pending.
- Browser visual QA: pending deployment; do not claim the live site is fixed until the branch passes CI, is merged under the release policy, and the deployed pages are rechecked.
- Production deployment: not performed by this change.

## Change control
Changes are isolated on branch `fix/homepage-light-theme-portal-ux-2026-12-18`. Merge is gated on successful CI and review.
