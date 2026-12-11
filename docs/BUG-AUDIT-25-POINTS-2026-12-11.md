# GAHONSH Marketplace — 25-point bug and release-risk audit

**Audit date:** 11 December 2026 (IST)  
**Repository:** https://github.com/gahonsh-blip/gahonsh-blip.github.io  
**Audited base:** `main` at `806a0662180021bf78a3cb0b7bf77d439b8f4b8d`  
**Method:** Read-only review of current repository source, open GitHub issues/PRs, CI run metadata and dated technical audits.  
**Important:** This is a source and release-readiness audit. Items explicitly marked live/owner action come from dated live checks; they have not all been re-probed on 11 Dec. No production Supabase migration, RLS policy, Worker binding, secret, payment, customer file or customer record was changed.

## Executive summary

The repository is active and its latest recorded Main Marketplace CI and GitHub Pages build/deployment completed successfully on 11 Dec. This does **not** establish authenticated two-account acceptance, real payment settlement, malware scanning, or all live Supabase permissions.

The review records 25 distinct findings and release gates. They are deliberately separated into implementation/security risks, file-transfer acceptance gaps, payments, messaging and production verification. A documented gap is not automatically a confirmed exploitable vulnerability.

## P0 / P1 — security and data access

1. **Resume bucket read policy is too broad — P0, owner-approved migration required.** The 7 Dec live catalog review recorded an authenticated SELECT policy on the private `resumes` bucket whose predicate only checked `bucket_id = 'resumes'`, not owner, job/application relationship or admin. Any signed-in user with a known/discovered path could potentially read another member's resume. Recheck live policy before action; implement owner + eligible recruiter/application + admin access with two-account negative tests. Source: `docs/SECURITY-ADVISOR-2026-12.md`.
2. **Anonymous-callable SECURITY DEFINER RPC surface — P1, function-by-function review.** The 7 Dec live check recorded three public SECURITY DEFINER functions executable by anon: `get_client_record(uuid)`, `get_worker_record(uuid)`, `is_admin()`. These were described as public-summary helpers, not confirmed private-data leaks. Verify returned columns, auth/null handling, rate limits and explicit grants. Source: issue #87 and `docs/SECURITY-ADVISOR-2026-12.md`.
3. **Authenticated SECURITY DEFINER inventory — P1, review required.** The 7 Dec live check recorded 25 authenticated-executable SECURITY DEFINER functions. Authenticated EXECUTE is not by itself a vulnerability; each admin, payment, dispute, contract and file helper must prove role/ownership checks and pinned search_path. Do not blanket-revoke functions used by the application. Source: issue #87.
4. **Leaked-password protection disabled — P1, owner action.** Supabase Auth was recorded with leaked-password protection disabled. The historical audit notes this feature requires a paid Supabase plan; confirm current plan/availability, then enable it and test signup/password reset. Source: issue #87 and `docs/SECURITY-ADVISOR-2026-12.md`.
5. **Service-only tables have no direct RLS policies — P1, verify intended grants.** The 7 Dec live check recorded `email_outbox`, `payment_events` and `payment_orders` as RLS-enabled with no policies. This is default-deny for client roles, but service-role/Edge Function access and grants must be tested to avoid both accidental exposure and broken workflows. Source: issue #87.
6. **Main branch protection was disabled in the 6 Dec snapshot — P1, owner action.** The audit recorded no branch protection, allowing direct pushes to the deployed branch to bypass PR review and required checks. Verify current rulesets and require PR + CI on `main`; the GitHub App installation may not have admin permission to change this. Source: issue #87 and `docs/FULL-SITE-AUDIT-2026-12-06.md`.

## P1 / P2 — file transfer, upload and scanner

7. **R2 verdict is structural inspection, not antivirus — P1 product-truth/security boundary.** The current Worker uses `gahonsh-r2-structure-v1` and signature/ZIP checks. A `clean` result must not be described as ClamAV- or malware-clean. Keep the UI and help copy explicit. Source: issue #151 and `docs/FILE-TRANSFER-RUNTIME-AUDIT-2026-12-11.md`.
8. **ClamAV Queue consumer/recovery is absent from the current Worker — P1, not implemented.** Issue #151 records that the Worker exports only `fetch`, has no Queue or scheduled consumer, and the account had no Queue binding/ClamAV gateway in the inspected snapshot. The scanner README describes intended architecture, not deployed behavior. Build and verify a real consumer, retry/recovery, unknown/infected handling and fail-closed downloads before making antivirus claims.
9. **Worker allow-list declaration is not the enforced upload policy — P1/P2.** The 10 Dec source audit records an `ALLOWED` extension set but the upload scan path relies on a separate `BLOCKED` set and signature checks; do not assume the declared allow-list is enforced. Consolidate the policy and test the actual route. Source: `docs/FILE-TRANSFER-AUDIT-2026-12-10.md`.
10. **Browser and Worker blocked-extension rules can disagree — P1/P2.** Issue #136 records launcher suffixes classified as text by the browser while the Worker blocks them. Align browser pre-check, Worker validation, MIME/signature policy and test fixtures so the UI does not promise an upload the server rejects.
11. **Unknown file families are rejected in the browser before the Worker can accept them — P2 product gap.** The browser's `EXT_FAMILY/contentTypeProblem()` rejects unclassified extensions. Audio, video, design and dataset formats are not proven end-to-end supported. Do not add labels alone; validate signature, storage MIME, safe headers, quarantine and download behavior. Source: issue #136.
12. **Two different file-size ceilings exist — P1/P2 user-facing consistency.** The legacy Supabase bucket migration records 25 MiB while the R2 route declares 150 MiB. These are different paths; 150 MiB is not a universal platform limit until live bucket settings, route selection, Worker and database constraints are reconciled. Source: `docs/FILE-TRANSFER-RUNTIME-AUDIT-2026-12-11.md`.
13. **Native file/folder picker has no real-browser proof — P2 acceptance gap.** Static tests confirm click handlers and `webkitdirectory` wiring, but do not prove native picker activation, keyboard activation, mobile provider behavior or nested folder selection. Run browser acceptance with a real authorized project. Source: `docs/FILE-TRANSFER-RUNTIME-AUDIT-2026-12-11.md` and issue #136.
14. **Two-account file exchange is unverified — P1 release gate.** No current evidence proves a client and freelancer can upload, list, download individually and bulk-download each other's authorized project files while an unrelated account is denied. Use disposable accounts and synthetic fixtures only.
15. **Interrupted multipart recovery is not proven in production — P2 acceptance gap.** Source constants and browser resume state do not prove interrupted R2 multipart sessions recover or clean up abandoned uploads. Test network interruption, retry, duplicate completion, expiry and cleanup.
16. **Live Worker bindings/CORS/runtime behavior need fresh verification — P1 release gate.** The dated runtime audit did not exercise deployed R2 binding, CORS preflight, multipart behavior or runtime logs. Recheck the deployed Worker version and synthetic upload path before asserting production readiness.
17. **Archive security needs a complete shared fixture matrix — P1 security gate.** Preserve and test path traversal, symlinks, encrypted entries, malformed ZIPs, directory-vs-file counting, entry-count, expansion size and compression-ratio boundaries across browser and Worker. Existing static checks are not a substitute for malicious fixture execution.

## P1 / P2 — payments and money movement

18. **No provider-connected payment lifecycle is verified — P1.** The payment readiness audit says no provider key was available and no live provider checkout/refund/Route transfer was run. Database tables and RPCs do not prove a provider is connected. Source: `docs/PAYMENT-READINESS-AUDIT-2026-12-05.md`.
19. **Razorpay Test Mode checkout remains an owner-credential test — P1.** Run checkout with owner-approved test credentials, signed webhook delivery, duplicate event, wrong amount and wrong currency cases. Do not use live money for acceptance.
20. **Provider refund lifecycle is not externally verified — P1.** SQL/state-machine tests cover refund transitions, but no real provider refund event was exercised in the audit. Verify signature, idempotency, partial/full refund and refund-after-payout reconciliation.
21. **Freelancer payout transfer is not proven automatic — P1.** The audit distinguishes an approved release from a paid transfer; an owner-recorded bank reference is manual evidence, not an API transfer. Verify a real test-mode transfer/provider event before using “automatic payout” language.

## P1 / P2 — messaging and release integration

22. **Private interview/project chat is not yet in Main — P1 feature gate.** PR #182 is a draft integration PR; PR #179 is the older draft. Keep one reviewed path and avoid merging both implementations. The current Main CI success does not include the unmerged chat implementation.
23. **Chat production migration has not been applied — P1 release gate.** PR #182 explicitly states the conversation/message migration has not been applied to production. Review the SQL/RLS migration against the live schema and obtain owner approval before applying.
24. **Chat two-account authorization and delivery acceptance is outstanding — P1.** Verify client start, eligible freelancer reply, unread count, read receipt, existing contract-thread continuity, stranger denial and mobile/keyboard behavior with two authenticated sessions. CI SQL tests alone do not prove the live realtime configuration.

## P2 — public-site and production verification

25. **Production visual and browser acceptance is incomplete — P2.** The homepage rebrand report records CI and Pages deployment evidence but screenshot-based desktop/tablet/mobile visual acceptance was not completed in that audit. Recheck the live URL, navigation, account controls, forms, accessibility and responsive breakpoints in a real browser. Do not interpret a successful build as a complete browser QA pass.

## Corrective work completed in this audit cycle

- Reproduced the latest PR #182 CI failure from run `48826841096`: lint and build passed; `test:security` failed because its regex expected the old profile fallback order and rejected the valid `resumeSelect` tier between `companyNoFlagSelect` and `portfolioSelect`.
- Updated the regression guard to accept both the legacy fallback list and the current list containing `resumeSelect`. This changes the test's expectation, not profile authorization or runtime behavior.
- The correction is on a dedicated audit branch and must pass a fresh Marketplace CI run before merge.
- PR #182 remains a separate draft feature and is not merged by this audit. No production SQL or live settings were changed.

## Priority execution order

1. Confirm and repair the live resume-bucket policy with owner-approved least-privilege migration and two-account denial tests.
2. Reconcile scanner truth: either deploy the actual ClamAV Queue/recovery architecture or keep structural-only labels and remove unsupported antivirus claims.
3. Align file-type and size policies across browser, Worker, Supabase Storage and database constraints; add shared positive/negative fixtures.
4. Run authenticated file-transfer browser acceptance using disposable client/freelancer accounts.
5. Complete provider Test Mode checkout/refund/transfer verification before claiming payment automation.
6. Review and stage the private chat migration; complete two-account acceptance before release.
7. Enable required PR/CI protection on Main and complete visual browser QA.

## References

- Open security review: https://github.com/gahonsh-blip/gahonsh-blip.github.io/issues/87
- Scanner implementation mismatch: https://github.com/gahonsh-blip/gahonsh-blip.github.io/issues/151
- File-type policy: https://github.com/gahonsh-blip/gahonsh-blip.github.io/issues/136
- Chat integration PR: https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/182
- File-transfer runtime audit: `docs/FILE-TRANSFER-RUNTIME-AUDIT-2026-12-11.md`
- Payment readiness audit: `docs/PAYMENT-READINESS-AUDIT-2026-12-05.md`
- Security Advisor audit: `docs/SECURITY-ADVISOR-2026-12.md`

