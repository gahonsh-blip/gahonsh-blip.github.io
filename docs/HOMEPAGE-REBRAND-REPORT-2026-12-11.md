# Gahonsh Freelancing — Homepage Rebrand & Bug-Fix Report

**Date:** 11 December 2026 (IST)  
**Repository:** `gahonsh-blip/gahonsh-blip.github.io`  
**Production URL:** https://gahonsh-blip.github.io/  
**Working branch:** `feat/homepage-studio-rebrand-2026-12-11`  
**Scope:** Homepage content, navigation, responsive presentation, accessibility and regression coverage.

## Executive summary

The homepage is being repositioned as a **Fixed-Price Digital Studio** for Excel automation, PDF engineering, modern web architecture and practical AI workflows. The freelance marketplace remains available as a separate collaboration path, rather than competing with the studio as the primary message.

The implementation was merged through PR #170. Marketplace CI passed on the final PR head and again on the merge commit. GitHub Pages' built-in build-and-deploy workflow completed successfully. Screenshot-based visual acceptance remains unverified because the available browser and network inspection could not render the production URL.

## Phase 1 — Research & audit

### Verified current-source issues

1. **Positioning conflict:** the previous hero described a global-scale freelance marketplace while also presenting direct fixed-price studio services. Visitors could not quickly distinguish a studio engagement from hiring an independent marketplace freelancer.
2. **Overloaded navigation:** the desktop header exposed Home, Find Work, Find Talent, Post a Job, Portal, About, Services, Portfolio, Pricing, Fees and Contact as peers. This diluted the primary conversion path.
3. **Unsupported impact statement:** the previous featured deployment copy stated “Saved 80% manual latency” without an identified case study or measurement methodology.
4. **Unqualified support/price statements:** the homepage displayed fixed-price and seven-day support claims without a visible explanation of scope boundaries.
5. **Mobile menu semantics:** the prior menu open/close controls were icon elements rather than native buttons and did not expose an expanded state to assistive technology.
6. **Newsletter mismatch:** the old footer described a newsletter subscription, but its button opened a WhatsApp message rather than subscribing the address to a newsletter service.
7. **Content density:** the homepage contained long promotional paragraphs, repeated marketplace destinations and six footer columns, making the next action harder to scan.

### Evidence checked

- Current `index.html`, `contact.html`, `services.html`, `portfolio.html`, `theme.css`, `assets/css/ui-v2.css`, `script.js` and `package.json` were inspected from the repository.
- The contact page contains the real project form ID `project-contact-form`.
- Existing site contact details and social destinations were read from current source: WhatsApp/phone +91 8825183628; email gahonsh@gmail.com; LinkedIn, Instagram, YouTube, Facebook and X.
- The current production URL could not be rendered through the available browser inspection in this run. This is an inspection limitation, not evidence of downtime.

### Competitor research

Public Upwork guidance reinforces clear project scope, written deliverables, milestones and review expectations:
- https://www.upwork.com/resources/how-to-create-milestones-on-upwork/
- https://support.upwork.com/hc/en-us/articles/44564821903763-Understanding-milestones-on-fixed-price-contracts
- https://www.upwork.com/resources/how-to-estimate-fixed-price-projects

Public Fiverr order guidance reinforces clear delivery, revision and completion states:
- https://help.fiverr.com/hc/en-us/articles/360010639617-A-freelancer-s-guide-to-the-Fiverr-order-process

Reusable principles: state the deliverable, price basis, timeline and revision boundary clearly; make the next action obvious; distinguish a direct studio service from marketplace collaboration. No competitor branding, assets or exact layouts are copied.

## Phase 2 — implementation

### Homepage changes in `index.html`

- Replaced the previous multi-positioning hero with “Smart Digital Solutions Built for Speed & Clarity”.
- Standardized the brand display as GAHONSH / FREELANCING and the page title as “Gahonsh Freelancing”.
- Reduced primary navigation to four anchor links: Services, Portfolio, How It Works and Contact. Secondary marketplace/company routes remain available in a separate Marketplace disclosure and the mobile navigation.
- Added the dark palette `#030712` and `#070C19`, cyan/blue accent gradient and radial hero glow.
- Added four concise service cards: Excel Automation & Dashboards; PDF Engineering & Catalogs; Modern Web Architecture; AI Workflows & Business Support.
- Added a three-step process: Share Your Requirement; Fixed Quote & Timeline; Build, Review & Handover.
- Kept marketplace collaboration in its own section with Post a Project, Find Talent, Find Work and Portal links.
- Added WhatsApp and project-form CTAs. The project-form link points to the verified `contact.html#project-contact-form` target.
- Simplified the footer to brand/location, service navigation, direct contact and verified social destinations.
- Removed the unverified “Saved 80% manual latency” claim and the fake newsletter UI that actually routed users to WhatsApp.
- Clarified the seven-day free bug-fix commitment: no-charge corrections apply to defects within the approved scope; new features and scope changes are not included. The quote step states that extra scope is not started or billed until its revised quote is approved.
- Added a native, keyboard-operable mobile menu button with `aria-expanded`, Escape-to-close and focus handling. After a fresh live DOM fetch, a further integration check found that `auth.js` injects sign-in/sign-out controls into `#mobile-menu-container`; the new menu initially used a different ID. Restored the expected ID and added a regression assertion so mobile account access remains available.
- Added `prefers-reduced-motion` handling and visible keyboard focus styles.
- Retained existing shared marketplace scripts, Supabase/auth integration, chat widget, notification bell and theme stylesheet references.

### Regression coverage

Added `scripts/check-homepage-rebrand.mjs` and the `test:homepage-rebrand` package script. The check asserts:
- the updated title and hero copy;
- four service cards and three process steps;
- the four homepage section anchors;
- qualified seven-day free bug-fix support wording;
- the real project form and WhatsApp targets;
- email and five social destinations;
- reduced-motion and mobile-menu accessibility hooks;
- at least 500 words of static `.page-info` content for the existing content audit;
- removal of the unsupported 80% claim and old global-scale positioning.

The first Marketplace CI run installed dependencies, passed lint and build, then failed in the existing accessibility guard because it still expected the retired `.cta-group` selector. The homepage now uses `.home-cta-row`; the guard was updated to assert the new component's flex wrapping. The next test run then caught an HTML title escaping mismatch in the new homepage test (literal ampersand versus `&amp;`); the title was corrected to valid escaped HTML. A fresh CI run on the latest head is required before merge.

## Change log (date-wise and code-wise)

| Date (IST) | File | Change |
|---|---|---|
| 11 Dec 2026 | `index.html` | Homepage rebrand, new hierarchy, service cards, process, marketplace split, CTAs, footer, accessible mobile menu, qualified free support and escaped page title |
| 11 Dec 2026 | `scripts/check-homepage-rebrand.mjs` | New homepage regression assertions |
| 11 Dec 2026 | `package.json` | Added the new check to the full `npm test` sequence |
| 11 Dec 2026 | `scripts/check-a11y.mjs` | Updated the mobile CTA wrap assertion to follow the renamed homepage CTA component |
| 11 Dec 2026 | `index.html` | Restored the `mobile-menu-container` integration ID so `auth.js` can inject mobile Sign In / Sign Out controls |
| 11 Dec 2026 | `scripts/check-homepage-rebrand.mjs` | Added a regression assertion for the auth/mobile-menu integration ID |
| 11 Dec 2026 | `.github/workflows/pages-school.yml` | Removed the redundant automatic Pages deploy trigger; retained manual dispatch to prevent race/failing duplicate deploys |
| 11 Dec 2026 | `docs/HOMEPAGE-REBRAND-REPORT-2026-12-11.md` | Implementation, evidence, limitations and release record |

## Safety and scope

- No Supabase schema, RLS, authentication rules, payment logic, storage, Cloudflare Worker, secrets or production data were changed.
- Follow-up CI correction: the legacy `.github/workflows/pages-school.yml` was found to duplicate the built-in GitHub Pages deploy on every main push. Its duplicate `push` trigger was removed; manual `workflow_dispatch` remains available and the built-in Pages deployment remains automatic.
- Existing project form handling remains on `contact.html`; the homepage only links to it.
- No external paid APIs, browser credits or paid scanners were used.
- The seven-day support statement is presented with an explicit approved-scope limitation. Confirm that this matches the current business support policy before release.

## Verification and release gates

| Check | Status |
|---|---|
| Source review of homepage and linked contact target | Completed |
| Homepage regression test added | Committed to feature branch |
| `npm run lint` | Passed on PR CI and main CI #1291 |
| `npm run build` | Passed on PR CI and main CI #1291 |
| `npm test` | Passed on PR CI #1290 and main CI #1291 after fixing the two caught regressions |
| Desktop/tablet/mobile screenshots | Not run; no browser screenshot evidence available |
| Production visual verification | Not run |
| Merge | PR #170 merged; merge commit `c556e4ac7c61d1e86f1ed769b465e56c96ef9a83` |
| GitHub Pages build/deploy | Built-in Pages run #450 passed |
| Custom Publish GitHub Pages workflow #121 | Failed at deploy step: artifact metadata returned zero artifacts after upload succeeded; built-in Pages deployment independently passed |
| Production visual/screenshot verification | Not completed; live URL fetch unavailable in this environment |

### Rollback

If a regression is found after merge, revert the homepage-rebrand merge commit. The change is scoped to homepage markup/styles, one regression script, the package test command and this report; it does not require a database or backend rollback.

## Next actions

1. Perform a real-browser screenshot and interaction pass at desktop, tablet and narrow mobile widths when a browser session is available.
2. Re-fetch the production homepage to independently confirm the rendered copy and assets; the Pages deployment job passed, but this environment could not fetch the live URL.
3. Investigate the separate custom Publish GitHub Pages workflow #121 artifact-metadata failure; do not retry its deploy job blindly because the built-in Pages deployment already passed.
4. Confirm the business support policy still matches the stated seven-day in-scope free bug-fix window.


## Final release record

- **PR #170:** merged — https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/170
- **Merge commit:** `c556e4ac7c61d1e86f1ed769b465e56c96ef9a83`
- **Final-head PR CI:** Marketplace CI #1290 passed.
- **Main-branch CI:** Marketplace CI #1291 passed (lint, build and full test suite).
- **GitHub Pages:** built-in Pages build/deploy run #451 passed, and custom Publish GitHub Pages run #122 passed on the original homepage release. Later legacy custom runs #123 and #125 failed to retrieve their uploaded artifact metadata; this was traced to a duplicate automatic publisher running alongside the built-in deployment. Its automatic push trigger has now been removed; manual dispatch remains.
- **Live production fetch:** Firecrawl fetched the production homepage with HTTP 200 and extracted the updated title, hero, four services, three process steps, marketplace links, CTAs, footer contacts and current DOM. This is content/DOM verification, not a screenshot-based visual acceptance test.
- **Mobile account integration:** fresh production HTML (HTTP 200) confirms `#mobile-menu-container`, `#home-menu-toggle` and the injected `Sign In / Join` control are present after the ID fix. This verifies the live DOM integration, though not a real tap/open/Escape interaction walkthrough.
- **Visual verification:** Firecrawl generated a full-page desktop screenshot, but the screenshot image could not be retrieved into the review environment for visual inspection. A live browser-interaction attempt was unavailable because Playwright was not installed and the alternative browser session timed out. No pixel-level visual acceptance or mobile tap/Escape behavior is claimed.
- **PR #169:** closed as superseded by PR #170; no code changes were discarded.


## Post-deployment integration correction

A fresh production DOM scrape returned HTTP 200 and confirmed the new homepage copy and sections. The injected desktop Sign In / Join control was present, but inspection of `auth.js` showed its mobile account controls are appended only to `#mobile-menu-container`. The new responsive menu initially had a different ID. On 11 December, `index.html` was corrected to restore the expected ID and `scripts/check-homepage-rebrand.mjs` now guards that integration. This is a small follow-up commit on main; confirm its new CI and Pages workflow before calling the mobile sign-in correction deployed.


## Duplicate Pages publisher correction

The repo was running two automatic GitHub Pages publishers on every main push: GitHub's built-in `pages-build-deployment` and the legacy `Publish GitHub Pages` workflow. The latter successfully uploaded its artifact but its `deploy-pages@v4` step reported zero discoverable artifacts. This duplicated deploy path can race the built-in publisher. On 11 December, `.github/workflows/pages-school.yml` was changed to manual-only (`workflow_dispatch`); the repository's built-in GitHub Pages workflow remains automatic. Verify the next built-in Pages run after this workflow-only correction.


## Final follow-up verification — 11 Dec 2026

- **Latest Marketplace CI #1298:** success. The job completed dependency installation, lint, build and the full test suite successfully on commit `daa809cb8ac7e3890feeab9db8b9ca6c334f2c0b`.
- **Latest built-in GitHub Pages deployment #456:** success. Build, artifact upload and deploy jobs all completed successfully on the same commit.
- **Live homepage fetch:** HTTP 200. The production HTML includes the new title/hero, four service cards, three process steps, marketplace section, project and WhatsApp CTAs, footer contact details, `#mobile-menu-container`, `#home-menu-toggle` and the auth-injected Sign In / Join control.
- **Visual/interactions limitation:** a full-page screenshot was generated but not available for visual inspection in this environment. A browser automation attempt could not run because Playwright was not installed; the alternative browser session timed out. Therefore actual mobile tap, Escape-close, viewport overflow and pixel-level layout checks remain outstanding.
- **Duplicate Pages publisher:** legacy workflow automatic push trigger removed. The built-in Pages workflow remains the automatic publisher. Its latest Pages #456 run succeeded.
