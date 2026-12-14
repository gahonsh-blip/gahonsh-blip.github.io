# Private interview messaging integration review — 14 December 2026

## Decision

PR #182 is the preferred integration base over the older overlapping PR #179, but it is not safe to merge directly: it is a draft, marked non-mergeable, and its own release notes defer several UI entry points. This review records the concrete integration risks and the production acceptance boundary.

## Main/live baseline

- Current Main SHA: `c29926dde862a1889848e7c1370f2bfcf1e813eb`.
- Live Supabase has `public.messages` (legacy contract messages), but no `public.conversations` relation.
- Current live row counts include 5 legacy message rows.
- The live migration ledger does not contain the PR conversation migration `20261211153000_add_private_interview_conversations`.
- Therefore the chat inbox/conversation APIs in PR #182 are not live in production and must not be presented as an available pre-hire feature.

## PR #182 source review findings

1. **Migration is not production-applied.** The PR includes a 375-line migration creating conversations, adding conversation linkage and related policies/realtime wiring. It needs an independent SQL/RLS review against the current live schema. Do not apply until the candidate merge has passed CI and has explicit release approval.
2. **Existing contract messages must remain readable.** The migration and message backfill must preserve old rows and ensure each historical contract thread maps to the intended job/client/freelancer conversation. Verify no orphan or cross-party reassignment.
3. **One conversation per job/client/freelancer.** The unique key `(job_id, client_id, freelancer_id)` is a reasonable idempotency invariant, but the server must derive/validate the client and freelancer from job ownership and eligible proposal/invitation/contract state; never trust caller-supplied parties alone.
4. **Local engine is not production authorization.** Keep local parity for UI and regression tests, but database RLS must independently enforce eligible participants for SELECT/INSERT/UPDATE and realtime delivery.
5. **Entry-point coverage is deferred.** PR #182 explicitly leaves conflicting dashboard/job-details/Find Talent entry points for a careful follow-up. After conflict resolution, add an explicit navigation/link/button inventory to prevent a hidden inbox or missing interview initiation control.
6. **Cache busting must be complete.** The PR updates many pages to `marketplace-local.js?v=20` and `supabase-client.js?v=31`; check every page that loads the new conversation API, including dashboard, job details, Find Talent, proposal detail and messages.
7. **Read receipt and notification semantics need role tests.** Verify unread count, read timestamp, preview, generic recipient notification and realtime subscription for both parties. A conversation preview must not expose message bodies to anyone outside the conversation.
8. **Post-hire continuation needs legacy regression.** A completed/closed job must not break valid contract participants' ability to continue their existing thread, while unrelated users remain denied.
9. **Admin is not implicitly a participant.** Admin observability should be a separately authorized audit action, not a blanket bypass inside participant message APIs.

## Required CI and acceptance matrix

Run Marketplace CI on the final rebased candidate. Required test groups:
- `npm run lint`
- `npm run build`
- `npm run test:chat`
- `npm run test:local`
- `npm run test:schema`
- `npm run check:sql` with PGlite installed and mandatory in CI
- Full `npm test`

Then, with disposable test accounts only:
- Client starts an interview from an owned job to an eligible freelancer.
- Freelancer can reply only to the matching job conversation.
- A non-proposal/non-invited stranger cannot start, read or post.
- Duplicate start returns the same conversation.
- Both participants see correct unread count, read receipt and latest message.
- Realtime delivery survives page refresh/reconnect.
- Legacy contract messages remain visible and are mapped without data loss.
- Closed/completed job participants can continue the existing contractual thread where policy allows.
- An unrelated authenticated account and anonymous visitor are denied.
- Mobile/tablet and keyboard navigation are usable.

## Release status

**Not production-ready yet.** This document is a source-level review and release gate. A follow-up inspection of the deployed `scan-file-transfer` Edge Function also found that R2 records return HTTP 409 with the text indicating they are expected to be handled by a Cloudflare Queue, while the connected Cloudflare account has zero Queues and the deployed file-transfer Worker has no Queue consumer. This is a concrete deployment gap, not just a missing UI status. No production migration, function, RLS grant, customer message or live data was changed by this review.