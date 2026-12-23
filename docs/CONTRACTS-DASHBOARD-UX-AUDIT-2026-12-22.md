# GAHONSH Marketplace — Contract Visibility and UX Audit

**Date:** 22 December 2026  
**Repository:** gahonsh-blip/gahonsh-blip.github.io  
**Production database:** Supabase project evdpmombgymthzqegqwr  
**Scope:** Active Contracts for client and freelancer, portal error states, responsive contract cards, competitor workflow research.

## Confirmed production data

A read-only production SQL aggregate found:

| Contract status | Records |
|---|---:|
| Active | 10 |
| Completed | 1 |
| Disputed | 0 |
| Cancelled | 0 |

All 10 active contract rows join to an existing job whose status is `in_progress`. Every active contract's client profile role is `client` and freelancer profile role is `freelancer`. The completed row also has valid party roles. No contract or job data was modified during this audit.

The contracts SELECT RLS policy is present for authenticated users and allows a party when `client_id = auth.uid()` OR `freelancer_id = auth.uid()`, plus admins. The live database therefore contains active work and the policy is structurally scoped to the two parties.

## Root causes found in frontend routing and database grants

Two separate defects could lead to the same misleading empty state. First, the service proxy `withFallback()` normally runs a Supabase health preflight before reading remote records. If the health endpoint gives a false negative, it can route a read to `marketplace-local.js`, a per-browser localStorage demo store. A local browser store cannot contain a contract created in production by the other party. Code review showed contract reads lacked the same remote-only exception already used for the public jobs feed; the current fix makes configured contract reads remote-only.

Second, a live role-privilege check confirmed that `authenticated` can SELECT `profiles.id`, `avatar_url` and `title` but cannot SELECT `profiles.full_name`. The old contract query embedded both `client:profiles!… (full_name, …)` and `freelancer:profiles!… (full_name, …)`. This violates the deployed column grants and can make the whole PostgREST query fail. The dashboard had been swallowing that request error and rendering the same “No active contracts found” message as a genuine empty result. That prevented the real permission error from being visible.

The fix keeps private `profiles.full_name` grants closed. It loads freelancer display data from the masked `public_profiles` view and client display data through the authenticated, relationship-checked `get_client_record(p_client_id)` RPC.

## Fixes in this branch

1. For configured production Supabase, `Contracts.getMyContracts()` and `Contracts.getContractForJob()` now query the live service directly instead of relying on the health preflight.
2. A network failure during those live reads is surfaced; it is not silently replaced with a per-browser local empty list.
3. The dashboard now renders a clear retryable error state when the contract query fails, and a separate “No contracts yet” state only when a successful query genuinely returns no rows.
4. Contract cards have a responsive summary/action layout, readable title/status/amount hierarchy, full-width action buttons on narrow screens, and reduced-motion support.
5. Added a regression test for direct live contract routing, error/empty-state separation and responsive contract-card markup.

## Competitor workflow research

Research was limited to public product/help materials, not private authenticated teardown. The aim is to adopt workflow patterns, not copy a competitor's proprietary UI.

| Product | Publicly documented pattern | GAHONSH implication |
|---|---|---|
| Upwork | Active / paused / on-hold / completed contract states; a contract workroom groups overview, messages, files, milestones, timesheets and contract details. Client dashboard surfaces active job posts, progress, freelancers, contracts and payments. | One source-of-truth contract list for both parties, status clarity, project-specific workroom, visible next action and milestone timeline. |
| Fiverr | Manage Orders separates Active, Missing details, Delivered, Completed, Cancelled and All. | Use status-specific tabs/filters; distinguish action-needed from ordinary active work; avoid one ambiguous empty state. |
| Freelancer.com | Current Work lists ongoing projects; project pages expose milestones; Financial Dashboard separates milestone requests/payments and project quick stats. | Surface ongoing project count, milestone status and payment state without conflating project progress with money movement. |
| Contra | Projects page consolidates active projects; a project contains scope, timeline, collaboration, milestones, approvals and invoices. | A compact project workspace with scope, timeline, files, conversation, deliverables and payment status. |

### Practical UI tokens adopted for this dashboard section

These are GAHONSH implementation targets, not claimed competitor measurements:

- Body copy: 14–16px; helper/metadata: 12–14px; card title: 17–20px; section title: 22–28px.
- Reading line-height: 1.5–1.65; headings: 1.25–1.4.
- Main content max width: 1200–1440px; responsive page gutters: 16px mobile, 24px tablet, 32px desktop.
- Spacing scale: 4, 8, 12, 16, 24, 32px; cards: 16px radius; controls: minimum 40px high.
- Keep status text explicit (Active, Paused, On hold, Completed, Cancelled, Disputed); never communicate state by colour alone.
- Keep one primary next action per card; secondary actions remain visually quieter and wrap on mobile.
- Respect reduced motion and preserve visible keyboard focus.

## Public sources

- Upwork contract status: https://support.upwork.com/hc/en-us/articles/23902598152595--Understand-contract-status
- Upwork freelancer workroom: https://support.upwork.com/hc/en-us/articles/6033145650963-How-to-use-your-contract-workroom-as-a-freelancer
- Upwork client workroom: https://support.upwork.com/hc/en-us/articles/115003673927-How-to-use-your-contract-workroom-as-a-client
- Upwork jobs dashboard: https://support.upwork.com/hc/en-us/articles/360010153833-What-is-my-jobs-dashboard-on-Upwork
- Fiverr order statuses: https://help.fiverr.com/hc/en-us/articles/37552517993105-The-complete-guide-to-your-Fiverr-order-Statuses-and-process
- Freelancer current work FAQ: https://www.freelancer.com/faq/view.php
- Freelancer milestone statuses: https://www.freelancer.com/support/payments/milestone-payment-status
- Freelancer financial dashboard: https://www.freelancer.com/support/Payments/financial-dashboard
- Contra projects management: https://contra.com/features/manage-freelance-projects
- Contra dashboard: https://help.contra.com/en/articles/9322677-home-your-dashboard-a-comprehensive-guide

## Verification limits

- The live database aggregates prove 10 active records exist, but the user's currently logged-in account UUIDs were not available to this tool session. No account identity or credentials were inferred.
- Browser login sessions for the user's two accounts were not controlled in this run; role-specific visual E2E remains pending.
- No screenshot-capable browser automation was available in this chat. Therefore no claim is made that all viewport sizes, text wrapping, contrast, keyboard navigation, or visual polish have been accepted in a real browser.
- Automated regression and CI still need to pass before merge. This branch does not modify production contracts, jobs, payment rows or user accounts.


## Additional confirmed root cause — restricted profile column in embedded joins

A separate live permission check found:

| Role | `profiles.id` | `profiles.full_name` | `profiles.avatar_url` | `profiles.title` |
|---|---:|---:|---:|---:|
| anon | SELECT | denied | SELECT | SELECT |
| authenticated | SELECT | denied | SELECT | SELECT |

The production dashboard query embedded `profiles!contracts_client_id_fkey` and `profiles!contracts_freelancer_id_fkey` while selecting `full_name`. That column is intentionally not granted to browser roles. This makes the nested PostgREST contract query fail even when the account is a valid contract party. The dashboard previously swallowed that failure and rendered the same text as an empty result.

**Corrective change in this PR:** contract rows now load without joining private profile columns. A party's freelancer display information is hydrated from the masked `public_profiles` view; a freelancer's client display information is hydrated using the authenticated, relationship-checked `get_client_record(p_client_id)` RPC. This keeps private `profiles.full_name` grants closed and avoids a production permission change.

## Live data consistency check (23 December 2026)

- Contracts: 10 active, 1 completed.
- All 10 active contracts join to jobs in `in_progress`.
- There are 10 `in_progress` jobs and 0 without an active contract.
- No contract, job, user, or payment rows were modified during these checks.

## Merge and deployment evidence — 23 December 2026

- PR #252 was merged into `main` at commit `2aa16f0cdc7cbaafd451b99782a1ee51ebf590b1`.
- Main Marketplace CI run #2340 completed successfully.
- GitHub Pages deployment run #548 completed successfully for the same commit; the `build` and `deploy` jobs both succeeded.
- The later documentation-only correction PR #253 merged as `91f139f9a4c18ce7aca44e7751ab3db1679c6774`; its own Pages/CI runs are tracked separately.

## Browser and deployment gate

The code release is deployed to the GitHub Pages artifact. However, direct HTTP/SSL requests from this execution environment failed DNS resolution, and the web fetcher could not access the GitHub Pages host. This is an environment limitation, not proof that the site is down. Authenticated Client/Freelancer E2E, visual screenshots, desktop/mobile acceptance, live microphone permission/speech-service testing, and independently verified HTTP/SSL remain **NOT MEASURED**. Do not label these complete based on static tests.


## Navigation and reload audit

Static inspection of the shared mobile-menu handlers found that opening and closing the drawer only toggles the `.active` class on the overlay and menu; there is no menu-click call to `location.reload()`. Navigation links point to separate static HTML routes, so following a route naturally loads another document (the site is a multi-page static site, not an SPA). Explicit reload calls found elsewhere are tied to state-changing actions such as completing sign-in, completing a hire, or saving local Studio configuration. No independent menu-triggered reload bug was confirmed from source. Whether the user's repeated reload is an unexpected browser behavior remains NOT MEASURED without a real browser reproduction.

## Additional read-only security checks (23 December 2026)

- `profiles.full_name` SELECT is denied to both `anon` and `authenticated`; the `public_profiles.full_name` view column is selectable and contains `public_display_name`, not the private base column.
- `get_client_record(uuid)` is executable by `authenticated`, not `anon`, and checks `auth.uid()` plus a real proposal/contract relationship before returning a minimal first-name client summary.
- `get_worker_record(uuid)` is intentionally public for public freelancer summaries; its definition uses the masked `public_profiles` view. It is pinned to an empty `search_path`.
- The three RLS-enabled tables with no policies (`email_outbox`, `payment_events`, `payment_orders`) remain default-deny to browser roles; no policy was added.
- Leaked-password protection is disabled in Supabase Auth. The current project plan gates this setting; no paid upgrade was made.
