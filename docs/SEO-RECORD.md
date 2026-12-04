# SEO record — all live GAHONSH sites (4 December 2026)

Audited every live URL with an automated check: HTTP status, title, meta description
length, canonical, H1 count, Open Graph tags, JSON-LD structured data, viewport and
robots directive. Only live sites are listed; repos without a deployed site are out of
scope by the owner's instruction.

## What the audit found

```
url                                              code title                                    desc canon h1 og ld vp robots
https://gahonsh-blip.github.io/                  200  Gahonsh Freelancing | Freelance Mark...   159  yes   1  6  1  yes index, follow
https://gahonsh-blip.github.io/services.html     200  Excel Automation, PDF Design & Web D...   153  yes   1  4  1  yes index, follow
https://gahonsh-blip.github.io/jobs.html         200  Find Work & Freelance Jobs | Gahonsh...   152  yes   1  1  0  yes index, follow
https://gahonsh-blip.github.io/post-job.html     200  Post a Job & Hire Top Talent | Gahon...   123  yes   1  1  0  yes index, follow
https://gahonsh-blip.github.io/fees.html         200  Fees, Payouts & Payment Rules | Gah...   135  yes   1  1  0  yes FIXED
https://arunalaya-marriage-hall-bundu1.pages.dev 200  Arunalaya Marriage Hall - Wedding V...    31  yes   1  7  1  yes missing
https://jarvis-super-agent.vercel.app/           200  Mobile-Controlled HERMES JARVIS           243  no    0  2  0  yes missing
https://gahonsh-platform.vercel.app/             200  Gahonsh Platform Dashboard                35  no    1  0  0  yes missing
https://painter-plus-website.vercel.app/         200  Painter Plus | Premium Painting Ser...    139  yes   1 10  1  yes missing
https://gahonsh-blip.github.io/secure-system/    200  Secure System Solution | IT Infrastr...    40  no    1  4  1  yes missing
```

## Fixed in this pass (main site, pushed and live)

1. `fees.html` — explicit `robots: index, follow` added (it was the only page relying on the default).
2. `services.html` — new **Monthly SEO and maintenance** section with three recurring plans, plus `Service` + `Offer` JSON-LD so search engines can read the prices (Rs 1,499 / 2,999 / 5,999 per month).
3. Verified after the change: lint 34 JS + 24 HTML clean, content check 23 pages, a11y 23 pages.

## Still open, per site (each needs its own repo push)

| Site | Problem | Fix |
|---|---|---|
| arunalaya-marriage-hall-bundu1.pages.dev | meta description only 31 chars; no robots directive | 150-160 char description with venue, city, capacity; add robots |
| jarvis-super-agent.vercel.app | no canonical, **zero H1**, no JSON-LD, no robots | add one H1 per page, canonical, SoftwareApplication schema |
| gahonsh-platform.vercel.app | description 35 chars, no canonical, no JSON-LD | describe the product, add canonical + WebApplication schema |
| painter-plus-website.vercel.app | no robots directive | add robots, keep existing strong OG/JSON-LD |
| gahonsh-blip.github.io/secure-system/ | description 40 chars, no canonical | longer description, canonical, LocalBusiness schema |

## Recurring model (what is now on the site)

The offer is monthly, not one-time:

| Plan | Price | Scope |
|---|---|---|
| SEO Care | Rs 1,499 / month | 25 keywords, on-page, Google Business Profile, monthly report |
| SEO Growth | Rs 2,999 / month | + competitor gap analysis, 2 posts, technical SEO |
| SEO Authority | Rs 5,999 / month | + 4-page content cluster, 5 backlinks, conversion tracking, monthly call |

No lock-in, cancel any month. This is the recurring-income counterpart to the one-time
build prices on pricing.html, and it matches the five SEO skills the owner listed:
keyword research, competitor analysis, on-page, technical and local SEO.
