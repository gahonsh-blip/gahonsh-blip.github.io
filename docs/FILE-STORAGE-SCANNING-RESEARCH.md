# GAHONSH File Storage and Malware Scanning Research Matrix

Research snapshot: 2026-12-09 (Asia/Kolkata). Cost constraint: ₹0 only; no trials, paid quotas, billable overages, credits, or customer-file submission to public scanners.

## Decision

Keep existing private storage and participant authorization. Browser/Edge/Worker ZIP checks are structural safety validation, not antivirus. A self-hosted ClamAV service is the only plausible genuinely free engine found, conditional on an already-owned always-on host and secure authenticated HTTPS access. The owner PC is not yet assessed or operational. No qualifying hosted free malware API was established with explicit commercial permission, private-file protections, deletion/retention terms, reliable production API and predictable zero cost.

## Options matrix

| Option | Free allowance / commercial status | API and technical limits | Privacy / residency | Billing and decision |
|---|---|---|---|---|
| Cloudflare R2 Standard | 10 GB-month, 1M Class A and 10M Class B operations/month; commercial use subject to Cloudflare terms | S3-compatible API; object limits and multipart behavior separate from monthly allowance | Keep bucket private; Cloudflare distributed infrastructure; confirm location commitments separately | Over-quota storage/operations priced; egress free. Continue only with usage monitoring and account billing safeguards. |
| Cloudflare Workers Free | 100,000 requests/day; 10 ms CPU/invocation; 128 MB memory; 64 MiB script | Lightweight authorization/routing; unsuitable for CPU-heavy archive scanning | Do not log file bytes, credentials or signed URLs | Free quota finite; never switch to Paid. |
| Cloudflare Queues Free | 10,000 operations/day | Operations count per 64 KB message chunk and for writes, reads and deletes; current design relies on short retention and recovery | Send IDs/object keys only, never file content | Do not enable until staging, recovery, quotas and billing safeguards are proven. |
| Supabase Free | Pricing currently lists 1 GB Storage, 50 MB max upload, 5 GB cached + 5 GB uncached egress | Storage/Auth/Edge Function APIs; function invocation/runtime quotas also apply | Private bucket + RLS; project region fixed at creation; free projects can pause after inactivity | Finite quotas; free egress may be restricted rather than billed on Free. Verify current usage. |
| Google Drive scanning | User-facing Drive security feature, not a documented application malware-verdict API | Google Help states 100 MB scanning limit and unsupported file types; Drive upload API does not return a guaranteed antivirus verdict | Customer files move to Google; files private unless shared, but this is another processor | Reject as scanner. Warning/interstitial or failed scan is not an app-verifiable clean verdict. |
| Google Cloud Storage Always Free | 5 GB-month, 5,000 Class A, 50,000 Class B, 100 GB outbound only in specified US regions and subject to eligibility | Object storage API; no malware scanner | US-only Always Free regions do not meet an India-locality assumption | Beyond allowance/region is billed; billing account required. Not selected. |
| GitHub Actions | Public repo runner allowance may be free; private repo minutes/artifact quotas depend on plan | Suitable for CI fixture tests, not an always-on upload gateway | Never transfer customer uploads into CI artifacts/logs | Finite runner/artifact quota. Use only for code and synthetic fixtures. |
| Self-hosted ClamAV | Open-source engine; no per-scan API fee. Host/electricity/network must already be owned and paid | clamd INSTREAM; capacity depends on RAM/CPU/disk/signature DB and concurrency | File bytes can stay on owner-controlled host; signature metadata fetched from update infrastructure | Any new VPS, paid tunnel, domain, hardware or metered service violates ₹0. Conditional preferred engine after host readiness and staging. |
| Third-party free scanning APIs | No qualifying provider verified across commercial terms, privacy, retention, API reliability and ongoing zero price | Common limits include personal-use terms, hash-only checks, size/rate limits or sample sharing | Risk of confidential customer source/docs being retained or shared | Reject unless a provider passes a fresh legal/privacy/cost review and owner approval. |
| VirusTotal Public API | Officially restricted to non-commercial/academic use; commercial private API is paid | Public API rate limited | Public multi-engine sample submission is inappropriate for private marketplace files | Prohibited. Never upload customer files. |

## Official primary sources

- R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Workers pricing/limits: https://developers.cloudflare.com/workers/platform/pricing/ and https://developers.cloudflare.com/workers/platform/limits/
- Queues pricing: https://developers.cloudflare.com/queues/platform/pricing/
- Supabase pricing: https://supabase.com/pricing
- Supabase storage pricing: https://supabase.com/docs/guides/storage/pricing
- Supabase egress: https://supabase.com/docs/guides/storage/serving/bandwidth
- Supabase billing: https://supabase.com/docs/guides/platform/billing-on-supabase
- Google Drive scanning behavior and 100 MB limit: https://support.google.com/drive/answer/141702
- Drive API uploads: https://developers.google.com/workspace/drive/api/guides/manage-uploads
- Drive API quotas: https://developers.google.com/workspace/drive/api/guides/quotas
- GCS Always Free: https://cloud.google.com/storage/pricing
- ClamAV scanning: https://docs.clamav.net/manual/Usage/Scanning.html
- ClamD protocol warning: https://docs.clamav.net/manual/Usage/ClamdProtocol.html
- VirusTotal API restrictions: https://docs.virustotal.com/reference/public-vs-premium-api

## Security and privacy rules

- Never send customer files to VirusTotal Public API or public multi-engine upload sites.
- Never log upload bytes, bearer tokens, service-role keys, signed URLs or scanner secrets.
- clamd TCP/3310 must remain inside the Docker network. Compose must not publish it to the host or Internet. The HTTP gateway requires a strong bearer token and authenticated HTTPS access.
- Extension/MIME allowlists, ZIP central-directory inspection, browser EICAR-string checks, path checks and executable heuristics are not antivirus verdicts.
- Only an authenticated genuine ClamAV OK response can become antivirus-clean. FOUND is infected. Timeout, malformed response, scanner unavailable, encrypted/limit heuristics and unknown states remain quarantined/error and not downloadable.
- Never silently reclassify existing files. Any re-quarantine migration requires inventory, rollback, impact estimate and explicit owner approval.

## Repository/live status verified 2026-12-09

- PR #102 is merged in source history, but its description says migration, Queue creation, secrets, Worker deployment, Edge Function deployment and scanner-host deployment were not performed.
- PR #111 is merged; it restores legacy R2 download compatibility and labels structural markers accurately. Its description says the deployed Worker has no Queue/ClamAV binding.
- PR #138 is merged; Supabase upload payload uses scan_engine null to satisfy the insert policy and leave verdict ownership to the scanner.
- PR #139 is merged. The main branch clamd.conf now has actual separate MaxFiles, MaxThreads and MaxQueue directives. Marketplace CI run 1122 passed lint, build and the full test suite on PR head commit 1b9654e5668bbdcdc4e8a3c6c9a700057da2b16b. This is source/test evidence, not a live daemon test.
- PR #121 remains open/draft and diverged from current main (14 ahead / 18 behind at last compare); rebuild/reconcile and retest instead of merging the stale branch.
- scanner/docker-compose.yml uses expose for port 3310 (Docker-network only, no host ports mapping) and binds gateway port 8080 to 127.0.0.1. clamd.conf listens on 0.0.0.0 inside its container; this is safe only while Docker network isolation and the absence of a published host port are maintained.
- docs/FILE-SAFETY.md describes the current Supabase scanner as structural validation and says it does not call ClamAV. Preserve that distinction until a genuine deployed scanner is proven.
- Live Cloudflare DNS zones, Queues, Worker bindings/secrets and live Supabase configuration were not queried or changed in this documentation work. Do not infer live state from repository source.

## Staged implementation gates

1. Owner confirms existing Windows PC RAM, CPU, free disk, Windows version, Docker readiness, always-on power/network, ISP upload speed, CGNAT/public reachability and acceptable data location.
2. Approve an HTTPS-only tunnel/reverse proxy accessible only to the Worker. No public 3310. No paid domain/plan/tunnel and no DNS change without approval.
3. Test isolated synthetic fixtures: clean text, EICAR test fixture, infected ZIP fixture where appropriate, oversized stream, timeout, scanner down, malformed/encrypted archive and stale/unavailable signatures. Unknown must never become clean.
4. Validate staging queue/Worker/Supabase only if it remains ₹0 and is isolated from production data. Test authorization, retries, idempotency, recovery, expiry, browser-local and bulk download gates.
5. Verify account billing and usage; do not activate products or paid plans. Stop before free limits can be exceeded if no enforceable hard cap exists.
6. Obtain explicit owner approval for every production migration, Worker deployment/binding, secret, queue, Edge Function, RLS/storage policy, DNS or tunnel change.
7. Rollback must preserve private objects and authorization. Never bulk-mark files clean; keep unknown/pending files quarantined.

## Conclusion

No qualifying hosted free malware-scanning API was established. The defensible ₹0 route is private storage plus ClamAV on existing owner-owned hardware, if the host and secure network path are suitable. Until prerequisites and staging acceptance pass, describe checks as structural safety validation and do not claim full antivirus protection.


## Live account and Supabase verification — 2026-12-09 05:00 IST

This section supersedes the earlier statement that Cloudflare resources and live Supabase configuration were not queried.

### Cloudflare account (read-only API)

- Authenticated Cloudflare profile matches the connected GAHONSH account.
- Account zone listing returned **0 DNS zones**. No zone or DNS change was made.
- Queue listing returned **0 Queues**. The proposed asynchronous ClamAV Queue is not provisioned.
- R2 bucket listing confirms `gahonsh-freelancing-files` exists (created 2026-12-07). Bucket privacy and object-level access were not changed.
- Worker listing confirms `gahonsh-freelancing-file-transfer` exists. Its live settings show the R2 binding `FILES_BUCKET`, Supabase URL/public key, and a secret binding named `FILE_SCAN_HMAC_SECRET`; no ClamAV scanner URL/token or Queue producer/consumer binding is present. Secret values were not retrieved.
- The latest observed Worker deployment is 2026-12-08 13:20:50 UTC, 100% on its deployed version. Read-only source inspection shows it uses `gahonsh-r2-structure-v1` and does not call ClamAV. This is live deployed source evidence, not an end-to-end download test.
- Worker settings and deployment metadata were read only. No Worker, binding, secret, Queue, tunnel or DNS change was made.

### Supabase production project (read-only API)

- Project is `ACTIVE_HEALTHY`, region `ap-southeast-2` (Sydney). Do not describe it as India-resident.
- The private `job-attachments` bucket has a 25 MiB object limit; `resumes` is also private. No bucket settings changed.
- The deployed `scan-file-transfer` Edge Function is ACTIVE, version 5, with JWT verification enabled. Its source requires `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN`; absent configuration returns 503 and says the file remains quarantined. The secret values/configuration were not read.
- Production migration history contains `gate_file_downloads_on_server_scan`, but no migration matching the proposed asynchronous ClamAV quarantine migration. Do not apply it without staged impact/rollback verification and explicit owner approval.
- Live file metadata aggregate (counts only; no names or object contents): R2 has 12 rows with `scan_status=clean` and engine `gahonsh-r2-structure-v1`; Supabase has 1 row with `clean` and `gahonsh-archive-structure-v1`; Supabase has 7 rows `pending` with engine `legacy-pending-review`. These are structural status labels, not antivirus verdicts. The download policy gates on `scan_status='clean'`, so these 13 files are eligible subject to participant authorization, but they must be described as structurally safety-checked, not ClamAV-clean. Pending rows remain blocked.
- Live RLS policies inspected: file metadata is participant/uploader/admin scoped; Storage SELECT for job attachments requires matching `clean` row plus uploader/job participant/admin authorization. No policy changed.

### Current production conclusion

The proposed Queue + ClamAV path is **not deployed**: Cloudflare has zero Queues and zero zones, and the live Worker has no Queue/ClamAV binding. The current R2 upload pipeline uses structural validation only. Supabase's active Edge Function has ClamAV integration code, but live scanning is not proven; scanner endpoint/token readiness was not verified and must not be inferred from function ACTIVE status. No real customer files were submitted to a scanner and no malware verdict was produced by this audit.

All checks above were read-only. No production migrations, Worker deployments, Edge Function deployments, RLS/storage policy edits, DNS/tunnel changes, secrets, or customer file contents were touched.


### Additional schema-drift finding — scan_engine default/policy

- Live `public.file_transfers.scan_engine` column metadata reports a legacy default of `'virustotal'`.
- Live `pg_policies` output for `file_transfers_insert` does not include a `scan_engine IS NULL` predicate, despite current repository comments and the schema checker describing that condition. The current browser Supabase upload explicitly sends `scan_engine: null`, and the R2 Worker explicitly labels its structural check, so observed current paths avoid relying on the legacy default.
- This is production-vs-repository schema drift. Do not alter it directly in this audit. Before any future insert path is added, it must explicitly set a neutral engine state. A reviewed migration should remove the legacy `virustotal` default and reconcile the actual insert policy with the intended schema, but this requires owner approval and regression/rollback planning.
