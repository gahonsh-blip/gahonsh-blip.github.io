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
