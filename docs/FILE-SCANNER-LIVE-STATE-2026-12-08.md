# File scanning — verified live/code state (8 December 2026)

## Executive decision

GAHONSH is not currently operating a verified ClamAV scan path for R2 uploads. The deployed R2 Worker performs structural/archive checks and signs a structural result. It does not call ClamAV. A structural pass is not an antivirus verdict.

Keep R2 private and preserve participant/uploader authorization. Do not apply the asynchronous ClamAV migration or deploy the queued Worker until the scanner host, Queue, bindings, secrets, rollback, existing-file impact and two-account staging acceptance tests are verified and the owner explicitly approves.

## Repository timeline

1. PR #102 merged on 7 December 2026 as commit 62965d7a35adda928e45bce7d45767c720191fc6. It introduced ClamAV gateway source, Queue consumer design, retry/recovery code and migration 20261207010000_add_clamav_async_quarantine.sql. Its PR body explicitly says no migration, Queue, Worker, Edge Function, host or secret was deployed.
2. Main commit 581285b2a8 (8 December 02:10 UTC) removed the asynchronous Queue/ClamAV path from cloudflare/file-transfer-worker/worker.js and restored the provisioned synchronous structural scanner. The live Worker source inspected below matches this structural-only implementation.
3. Commit b44606f35d added a legacy public API-key fallback. Its precedence currently places the hard-coded legacy fallback before SUPABASE_ANON_KEY; PR #118 proposes preferring the configured key. PR #118 is not deployed.
4. PR #103 is closed unmerged and explicitly superseded by PR #111.
5. PR #112 remains open. Marketplace CI run 47962876431 failed in test:zip-mime after lint and build passed. The exact failure is the stale assertion “job page cache-busts file-transfer UI”. Do not merge until the branch is synchronized with current main and CI passes. Its .git path checks are structural metadata hygiene, not malware detection.

## Live read-only checks

### Cloudflare

Read-only account API checks on 8 December 2026:

- R2 bucket gahonsh-freelancing-files exists, Standard class, APAC location.
- Worker gahonsh-freelancing-file-transfer exists.
- Latest deployment: bf49c746-6562-4e57-8d53-7f20b9f29207, 100% traffic, 8 December 2026 01:46:17 UTC. Version ID 884ec9f8-626b-46cc-9647-cdd111d8a2a3.
- Latest deployed Worker source contains gahonsh-r2-structure-v1, EICAR text heuristic and archive/extension checks; it has no CLAMAV_SCANNER_URL, no Queue handler and no ClamAV call.
- Queues: zero. DNS zones: zero.

The live Worker is not the asynchronous ClamAV implementation from PR #102. No deployment was performed in this run.

### Supabase

Read-only checks on 8 December 2026:

- Project evdpmombgymthzqegqwr is ACTIVE_HEALTHY in ap-southeast-2.
- Applied migration history contains gate_file_downloads_on_server_scan (version 20261206071959) and the R2 large-file migrations.
- Applied migration history does not contain 20261207010000_add_clamav_async_quarantine. PR #102 migration remains unapplied.
- Edge Function scan-file-transfer is ACTIVE, version 5. Its deployed source requires CLAMAV_SCANNER_URL and CLAMAV_AUTH_TOKEN; absent configuration returns 503/quarantine. It rejects R2 records because its source expects R2 to be scanned by the Cloudflare Queue. Secret values and endpoint availability were not inspected.
- No Supabase migration, policy, grant, secret or function was changed.

## Current free architecture matrix

| Option | Actual free status / limits | Commercial and privacy assessment | Decision |
|---|---|---|---|
| Cloudflare R2 Standard | 10 GB-month, 1M Class A and 10M Class B operations/month; egress free | Existing private bucket; APAC location. Charges apply above allowances. | Keep as private object store within free quota. |
| Cloudflare Workers Free | 100,000 requests/day, 10 ms CPU, 128 MB memory | Suitable for auth/orchestration, not a native ClamAV daemon host. | Keep as transfer/auth layer; structural checks are not AV. |
| Cloudflare Queues Free | 10,000 operations/day; 24-hour retention; retries consume more operations | Carries IDs/object keys, not scanner compute. | Potential transport only after owner-approved provisioning. |
| Supabase Free | 1 GB Storage, 50 MB max upload, 500k Edge Function invocations; Edge runtime 256 MB, 2s CPU, 150s wall clock | Shared organization quotas; Free over-quota behavior can restrict service. | Metadata/auth and small legacy files only; not a persistent ClamAV host. |
| Google Drive | Consumer storage shared with Gmail/Photos; Drive security help documents a 100 MB scan limit and unsupported file types | No supported Drive API contract for a guaranteed malware verdict or application-level verdict webhook. | Not a malware engine; do not route private marketplace files through it for scanning. |
| Google Cloud Storage | 5 GB-month Always Free, 5k Class A and 50k Class B in US-WEST1/US-CENTRAL1/US-EAST1 only | Beyond quota or outside eligible regions, charges apply. Region is unsuitable for assuming India/APAC residency. | Not selected. |
| ClamAV on an already-owned PC | Engine is open source; hardware, power and connectivity must already be free | Commercial use subject to licence; private network and authenticated HTTPS gateway required. | Best plausible ₹0 AV option if PC prerequisites are proven. |
| Threatless hosted API | Published free quota 5 scans/hour and 10 MB/file | Terms do not clearly establish commercial marketplace embedding; metadata retention and processing need written confirmation. | Not approved; no account, key or file submission. |
| VirusTotal Public API | 4 requests/minute, 500/day | Explicitly prohibits commercial products/services/business workflows; public scanning is inappropriate for private files. | Prohibited. |
| GitHub Actions | CI can run isolated fixtures; hosted runner allowance depends on repo/plan | Not a production upload scanner; never send customer files to CI. | Regression tests only. |

## Official references

- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Queues pricing: https://developers.cloudflare.com/queues/platform/pricing/
- Queues limits: https://developers.cloudflare.com/queues/platform/limits/
- Supabase pricing: https://supabase.com/pricing
- Supabase Edge Function limits: https://supabase.com/docs/guides/functions/limits
- Supabase billing: https://supabase.com/docs/guides/platform/billing-on-supabase
- Google Drive security behavior: https://support.google.com/drive/answer/141702
- Google Drive API upload guide: https://developers.google.com/workspace/drive/api/guides/manage-uploads
- Google Cloud Storage pricing: https://cloud.google.com/storage/pricing
- VirusTotal Public API restrictions: https://docs.virustotal.com/reference/public-vs-premium-api
- ClamAV TCP protocol security: https://docs.clamav.net/manual/Usage/ClamdProtocol.html

## Required gates

1. Resolve PR #112 stale cache-token assertion on a branch based on current main; keep .git path checks structural-only. Re-run full CI.
2. Review PR #117 and PR #118 against the current Worker before merge. PR #118 affects authentication and needs two-account acceptance.
3. Inspect the exact 20261207010000_add_clamav_async_quarantine.sql impact on all existing R2 rows and the already-applied gate_file_downloads_on_server_scan policy. Do not apply it early.
4. Verify Windows host RAM (4 GiB preferred), 5 GiB free disk, Docker/native runtime, uptime, signature updates and a stable private HTTPS route. These facts are not verified.
5. Provisioning a Queue, secrets, scanner endpoint, tunnel/DNS, Worker deployment or Supabase migration requires separate explicit owner approval. Never expose clamd TCP 3310.
6. Test only isolated fixtures: clean, EICAR, infected ZIP, scanner timeout/unavailable, oversized, malformed/encrypted ZIP, path traversal, symlink, authorization, browser-local download and bulk eligibility.

## Cost and evidence boundary

This run used read-only GitHub, Cloudflare and Supabase inspection plus public documentation. No customer file was accessed or sent to any scanner. No migration, secret, binding, Queue, DNS, tunnel, Worker or Edge Function was changed. No paid plan, trial, metered API or credit was used. Incremental cost: ₹0.

This report does not claim that any production upload has received a ClamAV verdict.


## Revalidation — 8 December 2026, 17:03 IST

A second read-only pass used the connected Cloudflare and Supabase APIs and current GitHub main/PR heads.

### Cloudflare account and deployed Worker

- Account inventory: 4 Workers scripts, 4 R2 buckets, **0 Queues**, **0 DNS zones**.
- \`gahonsh-freelancing-files\` is present as R2 Standard in **APAC** with default jurisdiction. This does not establish an India-only residency guarantee.
- \`gahonsh-freelancing-file-transfer\` is deployed with tag \`a45ecd00516e4a23aa3cd4d78531c9da\`; modified 8 December 2026 01:46:17 UTC.
- Read-only Worker settings expose only binding names in this report: \`FILES_BUCKET\`, \`FILE_SCAN_HMAC_SECRET\`, \`SUPABASE_ANON_KEY\`, \`SUPABASE_URL\`. No Queue binding or ClamAV URL binding is present. Secret values were not read.
- Downloaded deployed source uses \`gahonsh-r2-structure-v1\`, contains a literal EICAR-string comparison and executable-magic-byte heuristic, and has no ClamAV or Queue consumer. These checks are not an antivirus engine.
- Current GitHub main's Worker source no longer contains the EICAR literal check but still has executable-magic rejection. This is a live/source drift; do not claim the source change is live.

### Supabase state and download boundary

- Project is \`ACTIVE_HEALTHY\`, region \`ap-southeast-2\`.
- \`scan-file-transfer\` is ACTIVE version 5. Its source returns 503 when ClamAV URL/token are absent and returns 409 for R2 records because it expects Queue processing for R2.
- Migration \`20261207010000_add_clamav_async_quarantine\` is absent from applied migration history.
- Both \`job-attachments\` and \`resumes\` buckets are private. The live \`job-attachments\` object limit is 26,214,400 bytes (25 MiB).
- Storage SELECT for \`job-attachments\` requires a matching \`file_transfers.scan_status = 'clean'\` row plus uploader/project-participant/admin authorization. RLS is enabled on \`file_transfers\`.
- Aggregate metadata only (no filenames or file contents): 1 row is \`clean\` with engine \`gahonsh-archive-structure-v1\`; 7 rows remain \`pending\` with \`legacy-pending-review\`. No customer objects were downloaded.
- **Schema hygiene finding:** the live column default for \`file_transfers.scan_engine\` is still \`'virustotal'\`, although the aggregate rows currently use structural or legacy markers. This stale default can mislabel future rows if an insert omits \`scan_engine\`. Do not change production schema without an owner-approved migration and staged validation; a dedicated corrective migration should set a neutral structural/pending marker, never imply VirusTotal was used.

### PR and CI state

- PR #102 is merged, but its async ClamAV migration remains unapplied.
- PR #103 is closed unmerged (not a live release).
- PR #112 is open and contains the first browser-only \`.git\` rejection. Its CI run failed in the test suite after lint/build passed; do not merge.
- PR #121 now includes reachable \`.git\` guards in the browser normal/large ZIP paths and Supabase structural parser, corrected the fixture, removed the stale EICAR assertion, and clarified live Queue status. Its latest Marketplace CI run #1012 is pending at this revalidation; GitHub currently reports the PR not mergeable. Do not merge until CI passes and mergeability is restored.
- PR #120 carries this documentation update.

### Additional free-service decision

Google Drive's user-facing malware/phishing handling is documented as a Drive product behavior with a 100 MB limit and unsupported file types; the Drive API exposes file create/download/metadata methods but no supported upload-scan verdict resource. It is not a dependable malware-scanning API.

Cloudflare R2/Queues and Supabase quotas are transport/storage/function allowances, not ClamAV compute. Cloudflare Workers Free has 100,000 requests/day but only 10 ms CPU and 128 MB memory; Queues Free includes 10,000 operations/day and 24-hour retention. Supabase Free includes 1 GB storage and 500,000 Edge Function invocations, with Free projects subject to inactivity pausing. These quotas are shared/conditional and can restrict service when exceeded; they are not a promise of unbounded production capacity.

No third-party hosted malware API was approved: a service must explicitly permit commercial production embedding, document retention/deletion and data handling for private files, expose a stable API, and guarantee a genuinely $0 ongoing plan without a trial or billing trap. The candidates found did not establish all those terms. VirusTotal Public API remains explicitly prohibited for commercial products/services and is not to receive private marketplace uploads.


### Hosted scanning API eligibility — terms recheck

- **Threatless hosted ClamAV API:** public Free plan is 5 scans/hour, 10 MB maximum, HTTPS API-key endpoint, and states file bytes are streamed in memory and discarded while scan metadata (including filename/verdict/timestamp) is retained. However its Terms prohibit reselling the service without a written agreement; its Privacy Policy/DPA governs personal data submitted on behalf of users. A commercial marketplace integration is not approved without a written permission/contract and DPA review. It also cannot scan GAHONSH's 150 MiB R2 maximum; therefore it is not selected even before the legal gate.
- **OPSWAT MetaDefender Cloud:** its official public API documentation limits the free community account to prototyping/demo and personal use; commercial production requires a commercial license. Standard public submissions may share results and executable samples with security partners. Its private scanning/private processing protections are paid commercial features. Rejected.
- **VirusTotal Public API:** explicitly not permitted in commercial products/services/business workflows. Rejected; do not submit private user files.
- **Google Drive:** user-facing scan behavior is documented with a 100 MB cap and unscannable file types. Drive API has file CRUD/download methods but no supported malware-verdict method or guarantee. Rejected as a scanner.
- **Google Cloud Storage:** Always Free applies only to eligible US regions and small monthly quotas; overages/other regions are billable. The separate trial credit is prohibited by GAHONSH's ₹0 rule. Not selected.
- **ClamAV:** GPL v2 open-source engine. Commercial use is possible subject to GPL obligations; this does not provide free compute, hosting, signature operations, uptime or support. A self-hosted gateway on the already-owned Windows PC remains the only plausible ₹0 engine option, conditional on hardware, disk, power, OS/runtime, update and private HTTPS tunnel readiness. Never expose clamd TCP 3310.
- **GitHub Actions:** public-repository standard hosted runners can run CI without a per-minute bill, but this is not a production file-scanning endpoint. Only synthetic fixtures belong in CI; customer files must never be uploaded to Actions artifacts or logs.

Primary references for these decisions:
- Threatless Terms: https://trythreatless.com/terms
- Threatless pricing: https://trythreatless.com/pricing
- Threatless privacy: https://trythreatless.com/docs/core-features/privacy
- Threatless DPA/privacy policy: https://trythreatless.com/privacy
- OPSWAT public API restrictions: https://opswat.developerhub.io/docs/mdcloud/integrations/public-apis
- OPSWAT private scanning: https://opswat.developerhub.io/docs/mdcloud/operation/private-scanning-with-metadefender-cloud-apis
- ClamAV license/platform docs: https://docs.clamav.net/
- GitHub Actions billing: https://docs.github.com/en/actions/concepts/billing-and-usage
- Google Drive API resource methods: https://developers.google.com/workspace/drive/api/reference/rest/v3
- Google Drive security behavior: https://support.google.com/drive/answer/141702


## Live revalidation — 8 December 2026, 21:04 IST

This section supersedes earlier timestamps, deployed-source EICAR statements and inventory counts above. It is based on a fresh read-only Cloudflare and Supabase API pass, current GitHub `main`, and GitHub Actions run inspection.

### Cloudflare production state (read-only)

- The existing R2 bucket `gahonsh-freelancing-files` exists as Standard storage in the APAC location (default jurisdiction). This is not an India-only residency guarantee.
- The deployed Worker `gahonsh-freelancing-file-transfer` exists. Its latest deployment was created at 2026-12-08 13:20:50 UTC (100% traffic); deployed Worker settings expose the bindings `FILES_BUCKET`, `FILE_SCAN_HMAC_SECRET`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_URL`. Secret values were not read.
- Cloudflare inventory currently returns **0 Queues** and **0 DNS zones**. No ClamAV Queue consumer is provisioned.
- The deployed Worker source uses `gahonsh-r2-structure-v1`; the inspected live source has no EICAR literal, no ClamAV endpoint reference and no Queue handler. It performs structural checks only. Do not call this antivirus.
- The live Worker has no binding for a scanner URL, Queue or service-role key. No production configuration was changed.

### Supabase production state (read-only)

- Project is `ACTIVE_HEALTHY`, region `ap-southeast-2`.
- `scan-file-transfer` is ACTIVE version 5 with `verify_jwt=true`. Its code requires ClamAV endpoint/token configuration for a genuine AV verdict and rejects R2 records because it expects Queue processing for them. No endpoint availability or secret values were inspected.
- Applied migration history still does **not** contain `20261207010000_add_clamav_async_quarantine`; the PR #102 migration remains unapplied.
- `job-attachments` and `resumes` remain private. The live `job-attachments` limit is 26,214,400 bytes (25 MiB).
- Current aggregate metadata: 13 rows marked clean by structural engines (1 `gahonsh-archive-structure-v1`, 12 `gahonsh-r2-structure-v1`) and 7 pending with `legacy-pending-review`. No filenames, file contents or customer objects were accessed.
- **Confirmed schema hygiene blocker:** `file_transfers.scan_status` defaults to `pending`, but nullable `scan_engine` still defaults to the literal `virustotal`. No current aggregate row uses that engine marker. This is a misleading default, not evidence VirusTotal scanned anything. Do not change it directly; a dedicated owner-approved, staged migration should replace it with a neutral marker and tests should prove no path can label a structural pass as VirusTotal/ClamAV.
- Live Storage SELECT policy requires a matching `file_transfers` row with `scan_status='clean'` and uploader/project participant/admin authorization. The existing private authorization boundary remains in place.

### GitHub source and CI/deployment state

- Current `main` is `143383817f93e95e4841299753d778cca7018db3` (PR #132 merged). Main Worker source has no EICAR literal and no ClamAV/Queue path; it still uses the structural engine and executable-format rejection. The current live Worker also has no EICAR literal, so the earlier note claiming a live EICAR literal is superseded.
- PR #103 remains closed unmerged; PR #111 merged and carries its compatibility corrections. PR #132 merged and prevents silent browser-local fallback when Supabase is configured.
- Main's Lint/build/test job for commit `1433838` passed. The separate GitHub Pages deployment job failed after artifact upload succeeded: `actions/deploy-pages` reported that it found zero `github-pages` artifacts. This looks like an Actions artifact-visibility/deployment failure, not a test failure. **Production Pages deployment is not confirmed**; the live site could not be independently fetched in this inspection.
- PR #133's Marketplace CI run `48088172415` passed for its docs-only change; PR #133 remains open and unmerged at this revalidation.

### Current blockers and safe next steps

1. Resolve the stale `scan_engine='virustotal'` database default through a separately reviewed and owner-approved migration; do not touch production schema in this run.
2. Verify Windows host hardware/runtime, disk, continuous uptime and secure network prerequisites. Cloudflare has no DNS zone in the connected account, so a stable owner-controlled hostname/tunnel path is not ready.
3. Keep PR #102's migration unapplied until a genuine private HTTPS ClamAV gateway, Queue consumer, staged end-to-end tests, rollback and existing-file impact are all verified and separately approved.
4. Recheck the GitHub Pages deployment after the artifact metadata failure; do not assume the failed run published the current commit.

No customer data was scanned or downloaded. No migration, RLS/policy, secret, Worker, Queue, DNS, tunnel or deployment was changed. No paid plan, trial, paid API, credit or metered scanner was used. Incremental cost: **₹0**.
