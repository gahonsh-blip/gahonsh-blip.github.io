# GAHONSH Freelancing Marketplace — Full System Audit

**Audit date:** 12 December 2026 (IST)  
**Repository:** https://github.com/gahonsh-blip/gahonsh-blip.github.io  
**Production URL:** https://gahonsh-blip.github.io/  
**Audited branch:** `main`  
**Audited Main SHA:** `d96aaf0108acf3a936540222d48d67b30581c59a`  
**Supabase project:** `evdpmombgymthzqegqwr`  
**Scope:** Marketplace product, authentication, jobs, proposals, talent discovery, catalog, contracts, messaging, payments, admin/support, database security, CI/release and repository structure. **File upload, folder upload, R2/Supabase file transfer and scanner implementation are intentionally excluded at the owner's request; this report makes no new completion claim about them.**

## Executive decision

**The marketplace is not yet 100% production-ready.** A substantial implementation exists and Main CI / Pages deployment pass, but several important capabilities are only source-complete, have no live usage evidence, depend on owner/provider setup, or are not merged. No confirmed P0 customer-data exposure was established by this read-only pass. There are, however, P1 release-governance, migration-reconciliation, security-setting, messaging and payments gaps.

This is a source + live Supabase catalog/aggregate + GitHub Actions/PR audit. It is **not** an authenticated browser penetration test, real payment test, mobile visual audit, or Core Web Vitals measurement.

## 1. Evidence and release snapshot

- Main SHA: `d96aaf0108acf3a936540222d48d67b30581c59a`.
- Marketplace CI: [run 48902909706](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48902909706) — success.
- GitHub Pages deployment: [run 48902907477](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48902907477) — success.
- Worker deployment: [run 48902909663](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48902909663) — success (file-transfer implementation is out of scope for this audit).
- Repository inventory: 461 tracked files, 83 HTML pages, 85 JS/MJS files, 7 CSS files and 48 SQL migration files. There are 27 root-level product pages, plus 52 `finance/` pages, 4 school microsite pages and a lead-automation subsystem.
- The GitHub API reports `main.protected = false`; branch protection / required status checks are disabled. A successful CI run therefore does not prevent a direct push from bypassing review.
- Direct public-site rendering was not independently inspected in a real browser in this run. A successful Pages workflow proves the deployment job completed, not that every route and interaction works for a signed-in user.

## 2. Live marketplace data snapshot

Read-only aggregate SQL against the live Supabase project returned:

| Entity | Live count |
|---|---:|
| Profiles | 30 (14 clients, 16 freelancers) |
| Jobs | 13 total: 3 open, 9 in progress, 1 completed |
| Proposals | 11 |
| Contracts | 10: 9 active, 1 completed |
| Active Project Catalog packages | 0 |
| Portfolio items | 3 |
| Reviews / worker ratings | 2 / 2 |
| Contract messages | 5 |
| Invitations / saved job alerts | 1 / 1 |
| Saved jobs / saved talent | 0 / 0 |
| Support tickets / disputes / timesheets | 0 / 0 / 0 |
| Payment orders / payment events / payment transactions / payout accounts | 0 / 0 / 0 / 0 |

**Product implication:** core marketplace records exist, but supply is thin (only three open jobs) and the Project Catalog currently has no active packages. The catalog UI being present does not mean clients can currently buy a published package. There is no live payment or payout transaction evidence. Zero support/dispute/timesheet rows mean these workflows have not been proven through real operational use.

## 3. Feature readiness

| Area | Source / live evidence | Assessment |
|---|---|---|
| Client/freelancer authentication | Supabase Auth, role-aware profile creation and route/UI guards exist; production config points to the correct project and has a public publishable key | Implemented; signup, email confirmation, password reset and sign-out/re-login still need two-account browser acceptance |
| Public profiles / talent directory | Live `public_profiles` exposes public fields only; email and phone are absent | Good privacy boundary; identity verification is manual owner review, not automated KYC |
| Jobs / search / filters | 13 live jobs, 3 open; job feed and job-detail flows exist | Implemented; current live inventory is low |
| Proposals / shortlist / hire | 11 proposals and atomic hire-to-contract RPC path | Implemented; full client/freelancer acceptance journey not freshly browser-tested |
| Project Catalog | UI and package schema exist | Not commercially ready: 0 active packages |
| Portfolio | 3 live portfolio rows | Partially populated; ownership and public visibility are policy-controlled |
| Contracts / milestones | 10 contracts and one milestone row | Implemented; milestone acceptance is a work-approval record, not proof of escrow funds |
| Messaging | Main has a contract-only `messages.html` and five existing message rows | Pre-hire interview inbox is **not on Main**. PR #182 is draft and CI fails; PR #179 is also draft and unmergeable. See §6 |
| Reviews / trust | Two reviews and two worker-rating rows | Implemented, but low sample size; verification is manual |
| Hourly timesheets | Schema and UI paths exist | Implemented as hour records, not an automatic desktop time tracker or screenshot diary; no live rows |
| Disputes / support | RPCs, ticket and dispute surfaces exist | Source implemented; no live ticket/dispute records or operational acceptance evidence |
| Admin / owner console | Admin views and owner RPCs exist | Source implemented; no fresh authenticated owner-session walkthrough |
| Email notifications | Live `send-email` Edge Function v1 | Function requires `EMAIL_DRAIN_SECRET` and Resend configuration; actual end-to-end delivery and bounce/retry behavior not verified |
| Payments / escrow | `create-payment-order` v4 and `payment-webhook` v2 are active | Code and database state machine exist, but provider checkout/refund/payout have not been proven; see §5 |

## 4. Supabase security and health

Live project status is `ACTIVE_HEALTHY`, PostgreSQL 17.6, region `ap-southeast-2` (Sydney), organization plan `Free`.

- All 29 listed public tables have RLS enabled.
- `public_profiles` exposes public directory columns only; it does not expose `email` or `phone_number`.
- `payment_orders`, `payment_events` and `email_outbox` have RLS enabled and no direct policies. Live privilege checks show anon/authenticated cannot SELECT them; service_role can. This is consistent with service-only/default-deny handling.
- Current Supabase Security issues: **2 anon-executable SECURITY DEFINER functions**, **27 authenticated-executable SECURITY DEFINER functions**, and **Leaked Password Protection Disabled**. The two public functions are `get_client_record` and `get_worker_record`; inspected definitions pin `search_path` and read from the public profile view plus public marketplace aggregates/portfolio. They do not select private email/phone fields. Their public exposure is intentional-looking, but should remain explicitly documented and rate/abuse reviewed.
- The 27 authenticated-callable SECURITY DEFINER warnings are not, by themselves, proof of an exploit. Each privileged RPC still needs an owner/role/contract authorization review; do not blanket-revoke functions used by the app.
- Supabase returned no current performance or health warnings at warning severity in this check.
- Leaked-password protection remains disabled. The organization is on the Free plan; confirm current plan availability before treating this as a code defect.
- Payment Edge Function `payment-webhook` has platform JWT verification off, but its source requires a raw-body HMAC signature and event ID before recording an event. `send-email` also has JWT verification off but requires a non-empty shared drain secret and Resend key. These are valid service-endpoint patterns only while those secrets remain configured and are rotated; secrets were not read.
- `create-payment-order` v5 requires JWT, checks that the caller is the contract client, derives amount from the contract and reserves one open checkout. Its CORS allow-origin is now restricted to `https://gahonsh-blip.github.io` with `Vary: Origin`; PR #188 was merged and Edge Function v5 was deployed. A real browser preflight/checkout test from production remains outstanding.

## 5. Payments and commercial readiness

- Current fee rule in the audited product docs/code: **0% client platform fee and 2% freelancer-side fee**. Keep checkout, terms, fee page, payout math and invoices aligned.
- `create-payment-order` is active v4 with JWT verification; `payment-webhook` is active v2 and verifies provider HMAC before the idempotent database event RPC.
- No live payment orders, events, transactions or payout accounts exist in the current database snapshot.
- Escrow release and payout are deliberately separate states. Releasing escrow records a pending payout; it does not mean a bank transfer happened.
- There is no provider payout-initiation function in the current documented payment design. Payout is manual through the provider dashboard plus owner confirmation. Refund initiation is also manual/provider-dashboard-led. Therefore **do not advertise automatic escrow payouts or automated refunds**.
- Real Razorpay test checkout, signed webhook delivery, duplicate event, refund, Route transfer and payout reconciliation still require owner/provider setup and controlled test accounts.

## 6. Messaging gap and open PRs

- Main `messages.html` is explicitly titled “Contract messages” and loads messages by contract ID. It is not the full pre-hire interview inbox.
- PR #182 ([integrated private messaging](https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/182)) remains draft. The stale `marketplace-local.js?v=19` references were corrected across the marketplace pages; the migration was sequenced as `20261212090000_add_private_interview_conversations.sql`; and the disposable-Postgres suite replays the migration and tests participant-only access, outsider denial, forged-recipient denial, recipient-only read receipts, immutable message bodies, conversation preview updates, legacy contract-message continuity, freelancer-started conversations from eligible proposals, and invitation-started conversations. The latest CI run [48952798510](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48952798510) **passed**: lint/build, 299 local authorization cases, 101 chat cases, 23 messaging checks, the SQL/RLS/migration suite (including the new messaging cases), and 26 content checks. The UI now exposes private-interview entry points from Find Talent, client proposal cards, freelancer proposal status and received invitations. Supabase Preview remains skipped because the PR is not associated with a Supabase Branch. Do not merge/deploy until migration history is reconciled, the production migration is reviewed/applied, and two-account browser acceptance passes.
- PR #179 ([original private messaging](https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/179)) remains draft and GitHub reports it is not mergeable. Avoid merging both overlapping chat PRs.
- Until a reviewed chat PR is merged, the marketplace has contract messages but not the promised full client/freelancer pre-hire interview workflow. Two-account message, unread/read receipt, post-hire continuity and stranger-denial tests remain release gates.

## 7. Migration reconciliation — do not push blindly

The live migration ledger contains payment/portfolio/file operations under versions such as `20261205080449`, `20261205094112`, `20261205125253`, `20261206003902`, `20261206071959` and `20261206073718`. Main contains similarly named migration files with later filename prefixes (`20261213000000`, `20261214000000`, `20261215000000`, `20261216000000`, `20261218000000`, `20261219000000`). This is a **local-file vs remote-ledger version mismatch** that must be reconciled before running `supabase db push` or another bulk migration command; otherwise the CLI may report already-applied schema changes as pending or attempt idempotent replays.
- The messaging migration is now named `20261212090000_add_private_interview_conversations.sql`, which is later than the latest observed live-ledger version `20261211162120`. This avoids adding a new out-of-order version, but does not resolve the older local-file vs remote-ledger mismatches above. Do not apply it until full history reconciliation and review are complete.
- Main also contains `20261217000000_add_media_library.sql`, but the live migration ledger and live public table list do not contain `media_library`. The migration should be applied only if the associated admin/Super Agent feature is actually ready and its policies are reviewed; otherwise mark it planned/deferred.
- Do not run migrations until the local/remote history is reconciled and the intended migration order is reviewed.

## 8. Repository / deployment governance

- Main is currently unprotected (`protected=false`, required status checks disabled). Enable branch protection/rulesets with PR review and required Marketplace CI before accepting further direct pushes.
- The repository is a multi-product Pages root: besides 27 root marketplace pages it contains a 52-page `finance/` portal, a school microsite and lead automation. This may be intentional, but it increases route, release and security-review scope. Keep the finance app and school microsite explicitly separated in navigation, access rules, tests and release ownership; they were not fully audited as products in this marketplace review.
- Supabase is in Sydney while the target audience is primarily India. This is a potential latency concern, not a measured performance defect; capture India-region browser timings before considering any migration.
- No live mobile browser walkthrough, two-account E2E, Lighthouse, Core Web Vitals or real email/payment provider transaction was performed in this pass.

## 9. Prioritized remediation list

### P1 — release blockers / owner decisions
1. Protect `main`: require PR review and successful Marketplace CI; disable unchecked direct pushes.
2. Reconcile local migration filenames/versions with the live Supabase migration ledger before any further schema push. Decide whether `media_library` is an active feature or deferred.
3. Finish one private interview messaging PR only: rebase PR #182 on current Main, fix the 19 cache-version mismatches, rerun the complete suite, review SQL/RLS and apply its migration only after approval; then run two-account browser acceptance.
4. Complete Razorpay test-mode checkout, signed webhook, refund and payout workflow with owner-controlled test credentials. Build/verify provider payout initiation before advertising automatic payouts.
5. Review all 27 authenticated SECURITY DEFINER functions by authorization invariant and keep the two public summary RPCs restricted to public-view data.
6. Confirm leaked-password protection availability on the current Supabase plan and enable it if available.

### P2 — product readiness
7. Publish real, owner-authorized Project Catalog packages; current active count is zero.
8. Run client/freelancer/stranger tests for job posting, proposals, hiring, contract lifecycle, milestones, reviews, invitations, saved jobs, notifications, support and disputes.
9. Verify email outbox delivery, retries and bounce handling using a controlled recipient; do not infer delivery from an active Edge Function.
10. Payment Edge Function CORS hardening is merged and deployed (Edge Function v5); still perform a production-origin browser preflight and checkout smoke test.
11. Capture mobile/desktop accessibility, Lighthouse and India-region latency measurements.
12. Document route ownership and release boundaries for the additional finance and school sub-apps.

### Explicitly out of scope for this audit
File upload, folder upload, file listing, R2/Supabase transfer, file scanner, and file-transfer-specific fixes/tests were not re-audited or modified, per the owner's instruction.

## 10. Final assessment

**Implementation status: substantial, but not complete.** The strongest areas are the job/proposal/contract data model, role-aware RLS foundation, public-profile privacy boundary, payment event validation design and passing Main CI. The most important unfinished areas are branch governance, migration history reconciliation, pre-hire messaging, real provider-connected money movement, owner security settings and real authenticated browser acceptance.

The original audit pass was read-only. Follow-up remediation subsequently merged the audit documentation (PR #187) and payment CORS source/test change (PR #188), and deployed only `create-payment-order` Edge Function v5. No production database migration, secret, DNS record or customer record was changed. Live DB reads remained aggregate/catalog/security metadata only.


## 11. Follow-up remediation — 12 December 2026

- PR #187 merged the original audit report into Main.
- PR #188 merged the payment checkout CORS allowlist and regression assertion. The production `create-payment-order` Edge Function is now **ACTIVE v5**, `verify_jwt=true`; deployed source was re-read and confirms the production-origin allowlist, `Vary: Origin`, and no wildcard origin.
- PR #182 remains draft. Its cache-token mismatch, migration filename order, canonical schema grants/policies and messaging SQL regression coverage have been worked on. It is not production-released: CI is pending, Supabase Preview is skipped, and no live database migration or two-account browser acceptance has been performed.
- During the PR #182 SQL review, the canonical schema's merged version had also broadened anonymous access to `is_admin()` and combined public jobs/packages policies with admin checks. Those policies/grants were restored to the safer split: public readers see only public rows; authenticated members use the admin-gated policy. The file-transfer insert policy was restored to its pre-existing name and logic; file-transfer behavior was not changed.
- Main at the end of the follow-up documentation update: `c97a48e122aade4ebfc75459d637d2f0e9437156`. Marketplace CI [48952093688](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48952093688) succeeded after the documentation follow-up. The earlier payment-source change also passed Marketplace CI and Pages deployment after PR #188.


## 12. Messaging verification update — 12 December 2026

- PR #182 CI [48952563533](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48952563533) passed after the SQL harness was extended to apply the messaging migration. The new cases verify private reads, outsider denial, forged recipients, read receipts, message immutability, preview trigger updates and legacy contract-message continuity.
- The previously missing UI entry points were connected to the shared conversation API: talent directory, client-side proposal cards, freelancer-side proposal status, and received invitations.
- The successful disposable-Postgres CI run does not replace a Supabase Preview/live migration test or a real two-account browser test. Read-only production SQL also confirms `anon` cannot execute `public.is_admin()` while `authenticated` can, and the live jobs/catalog policies keep public reads separate from admin-gated reads. PR #182 remains draft and no production database migration has been applied.
