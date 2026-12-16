# R2 file-transfer quarantine: 2026-12-16

## Finding

The Cloudflare Worker performed file-signature and archive-structure checks and returned `clean` for structurally valid non-archive files and ZIP-family files. The Worker then signed that verdict with the `gahonsh-r2-structure-v1` engine. The download route accepted `scan_status = clean`. This was a structural-safety verdict, not an antivirus verdict.

## Change in this branch

- Structurally valid R2 files now remain `pending` with an explicit "awaiting an authenticated ClamAV verdict" detail.
- The signed Supabase RPC accepts the `pending` state and leaves `scanned_at` NULL for pending files.
- The browser upload flow treats pending as a completed upload/quarantine state, not as a clean verdict.
- The file-transfer UI tells users that downloads remain blocked until the server-side antivirus check clears the file.
- Regression assertions reject a structural-only `clean` verdict.

## Safety and rollout

This is a fail-closed interim mitigation. It does **not** implement ClamAV, a Cloudflare Queue consumer, retries, dead-letter handling, or a scanner health check. R2 files remain unavailable for download until a trusted scanner integration updates the status to `clean` through a separately reviewed and authenticated path.

Apply the migration before deploying the Worker. Do not deploy the Worker alone: the current live RPC rejects `pending` verdicts. Validate the migration on a Supabase preview database, run the full CI suite, and perform two-account upload/quarantine/download E2E tests before production rollout.

## Not changed

- No live Supabase migration or permission change.
- No Cloudflare Worker deployment or secret/binding change.
- No production data rewrite.

## Migration inventory correction

The SQL migration is staged under `supabase/blocked/`, not `supabase/migrations/`, and is classified as blocked in `supabase/apply/migration-status.json`. This preserves the repository rule that the active migrations directory contains only migrations confirmed applied to Live Supabase. Do not move it into the active directory or apply it until Preview validation and the coordinated scanner rollout are approved.


## Independent code-review findings — PR #212

### Finding 1 — Queue producer exists, but no scanner consumer is configured

The branch adds only a `[[queues.producers]]` binding for `gahonsh-r2-scan`. The Worker configuration has no `[[queues.consumers]]` binding, and this PR adds no queue-consumer implementation. A successful `SCAN_QUEUE.send()` therefore proves only that a message was accepted by the queue; it does not prove that ClamAV ever receives or processes it. Without a separately deployed consumer, files remain quarantined indefinitely and downloads stay blocked.

### Finding 2 — Worker and SQL HMAC message canonicalization (fixed in branch)

The review found that the Worker signs fields joined with an actual newline while the staged SQL used a PostgreSQL escape string that produced a literal backslash followed by `n`. That made the HMAC inputs differ. The SQL delimiter was corrected in commit `850ae38c1216965abae7ce6d5c7de45b6e41ebfb`, and a regression assertion was added in `scripts/check-r2-file-transfer.mjs` in commit `608c917a21c3679cdc216a9e24884f3587cbae24`. This is a source-level fix only: the migration remains blocked and still requires PostgreSQL Preview validation before use.

### Finding 3 — The staged RPC cannot authenticate a separate ClamAV service

The SQL function hard-codes `p_engine = 'gahonsh-r2-structure-v1'` and requires `auth.uid() = uploaded_by`. A real ClamAV consumer should identify itself as a trusted service and report a ClamAV engine/verdict; it should not impersonate the uploading user or label its result as a structural-only scan. A separate service-to-service identity, narrow authorization, replay protection and explicit allowed scanner engine/status contract are required.

### Finding 4 — Current CI assertions are not end-to-end scanner acceptance

The changed regression script primarily checks source patterns and JavaScript syntax. The passing Marketplace CI run does not demonstrate queue consumption, HMAC agreement between JavaScript and PostgreSQL, a real scanner verdict, or two-account upload/quarantine/download behavior.

## Review disposition

**Do not merge or deploy PR #212 as a completed scanner integration.** The fail-closed source change is directionally safer than treating structural checks as antivirus, but it intentionally leaves R2 downloads unavailable until the above scanner path is implemented and verified. Keep the migration in `supabase/blocked/`; do not apply it to Live Supabase. Re-run CI and the Preview plus two-account E2E acceptance after the authentication and HMAC defects are corrected.
