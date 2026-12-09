# Zero-cost malware scanning options — research decision

Research date: 7 December 2026  
Decision constraint: GAHONSH must remain at ₹0 on existing free plans. No paid tier, trial conversion, metered credits or external file-sharing service.

## Executive decision

**Do not integrate VirusTotal Public API. Do not attempt to run native ClamAV inside Cloudflare Workers or Supabase Edge Functions.** Keep the existing R2 structural-safety checks as the temporary free-tier fallback, label them honestly as non-antivirus, and preserve the currently deployed Worker until a real scanner can be hosted and tested.

ClamAV itself is free/open-source. The missing component is not a licence; it is a persistent, adequately resourced, secure host for the daemon and signature database. No already-owned always-on free host is confirmed in the GAHONSH account.

## Option comparison

| Option | Free status | Commercial use | Fit for GAHONSH |
|---|---|---|---|
| Existing R2 structural scanner | Uses existing Cloudflare free allowances | No third-party scanning terms | Temporary compatibility/safety layer only; not antivirus |
| ClamAV on an existing always-on self-managed host | Software is free; host must also already be free | Open-source software can be used commercially subject to its licence | Best genuine AV candidate if a safe persistent host exists |
| ClamAV on Cloudflare Workers Free | Workers Free exists, but CPU/memory limits are too small for native daemon | N/A | Not suitable |
| ClamAV in Supabase Edge Functions Free | Free invocations exist, but Edge runtime limits and unsupported native daemon model prevent reliable clamd hosting | N/A | Not suitable as the daemon host |
| VirusTotal Public API | Free key with tight quotas | Explicitly prohibited for commercial products/services and business workflows | Must not integrate |
| Cloudflare Queues + R2 | Free allowances exist | Existing Cloudflare service terms | Useful transport/storage only; not scanner compute |

## Verified free-tier constraints

### Cloudflare Workers Free
Official Workers limits list:
- 100,000 requests/day;
- 10 ms CPU per HTTP request or cron invocation;
- 128 MB memory per isolate;
- 15-minute wall-clock ceiling for queue consumers, but CPU time remains constrained.

A native ClamAV daemon with signature databases and full file scanning is not a suitable Worker workload. A Worker can orchestrate network requests, but it cannot replace a real scanning host merely by calling its code “scanner”.

Source: https://developers.cloudflare.com/workers/platform/limits/

### Cloudflare Queues Free
Cloudflare's official free-plan announcement states 10,000 standard operations/day and 24-hour maximum message retention on Free. The queue can safely carry file IDs/object keys, but it does not execute ClamAV itself.

Sources:
- https://developers.cloudflare.com/changelog/post/2026-02-04-queues-free-plan/
- https://developers.cloudflare.com/queues/platform/limits/
- https://developers.cloudflare.com/queues/platform/pricing/

### Cloudflare R2 Free
Official R2 pricing lists 10 GB-month storage, 1 million Class A requests/month, and 10 million Class B requests/month in the free tier; standard storage egress is free. This supports private object storage but not antivirus compute.

Source: https://developers.cloudflare.com/r2/pricing/

### Supabase Edge Functions Free
Official limits list 256 MB memory, 2 seconds CPU time, and 150 seconds wall-clock duration on Free. The free invocation quota is 500,000. Edge Functions are useful for authentication and orchestration, not for hosting a persistent native ClamAV daemon.

Sources:
- https://supabase.com/docs/guides/functions/limits
- https://supabase.com/docs/guides/functions/pricing
- https://supabase.com/pricing

### VirusTotal Public API
Official VirusTotal documentation states:
- 4 requests/minute;
- 500 requests/day;
- Public API must not be used in commercial products or services;
- it must not be used in business workflows that do not contribute new files;
- the Public API is not a substitute for antivirus products.

This is a decisive terms-of-use blocker for a commercial freelancer marketplace. It would also disclose private uploaded documents to a third party. Do not send GAHONSH client/freelancer files to it.

Sources:
- https://docs.virustotal.com/reference/public-vs-premium-api
- https://docs.virustotal.com/docs/api-overview
- https://docs.virustotal.com/reference/intro/getting-started

### ClamAV
ClamAV provides `clamd`, a multi-threaded daemon that uses libclamav and requires current signatures (normally maintained with `freshclam`). The official docs explicitly warn that clamd TCP does not authenticate connections; keep it on a private network and put authentication at a separate HTTPS gateway.

Sources:
- https://docs.clamav.net/manual/Usage/Scanning.html
- https://docs.clamav.net/manual/Usage/ClamdProtocol.html

## What the old scanner really did

The pre-PR-102 R2 Worker labelled results with `gahonsh-r2-structure-v1`. It inspected archive structure, entry paths, extensions, selected executable magic bytes, EICAR literal text, ZIP encryption and expansion limits. The browser-side code also performed limited static checks.

Those are useful defense-in-depth controls, but they are not an antivirus signature engine. They do not provide comprehensive malware detection or behavioral analysis. A legacy `clean` status must therefore be described as “structural safety checks passed”, not “malware-free”.

## Possible zero-cost host using an existing Windows PC

A genuinely free route may exist if GAHONSH can dedicate an already-owned Windows PC as the scanner host:
- Official ClamAV documentation recommends at least 3 GiB RAM (4 GiB preferred) and about 5 GiB free disk for the application/database; Docker deployments can need additional headroom.
- ClamAV can run in Docker or via Windows builds, and its signature database must be kept current.
- Cloudflare Tunnel supports Windows services and can publish a local HTTP scanner gateway without opening inbound firewall ports.
- A stable published-application hostname requires a domain configured in the Cloudflare zone. The connected GAHONSH Cloudflare account was checked during this run and currently returns **zero DNS zones**, so no Cloudflare-managed domain is presently available in that account. A temporary Quick Tunnel is for development, not a stable production endpoint.
- No prior conversation supplied the PC's RAM/CPU/free-disk details, Docker availability, or whether it can stay powered on and online 24/7. These must not be assumed.

This is the only plausible ₹0 path found for genuine ClamAV: use existing owned hardware, not a paid cloud host. It is operationally fragile if the PC sleeps, shuts down, loses internet, or reboots. Before activating, verify at least 3 GiB RAM available for ClamAV (4 GiB preferred), 5 GiB free disk, Docker/native ClamAV usability, continuous uptime, domain/DNS availability, tunnel authentication and backup/recovery. Never expose the unauthenticated clamd TCP socket to the internet.

Sources:
- ClamAV Docker memory requirements: https://docs.clamav.net/manual/Installing/Docker.html
- ClamAV recommended system requirements: https://docs.clamav.net/
- Cloudflare Tunnel Windows service: https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/as-a-service/windows/
- Cloudflare Tunnel setup and domain prerequisite: https://developers.cloudflare.com/tunnel/get-started/
- Cloudflare published applications and Access-plan note: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/

## Recommended implementation sequence

1. Keep the legacy free scanner running and correct the UI label/download compatibility.
2. Keep R2 private and preserve the server-side authorization boundary.
3. Keep new ClamAV source code inactive until a persistent free host is actually proven.
4. Do not apply the PR #102 migration early: it re-quarantines old structural-only R2 clean records and could block existing downloads.
5. If a host becomes available, deploy ClamAV privately, configure freshclam, test isolated EICAR/clean/infected-archive/timeout cases, then provision Queue/Worker bindings and migrate in a controlled release.
6. Never use VirusTotal Public API for this commercial workflow.

## Evidence and limitations

This report verifies public official product limits and terms. It does not claim that the current production file set was scanned. No live malware sample was uploaded, no scanner endpoint was provisioned, no customer data was inspected, and no paid service was used.

The live account configuration was previously inspected: the R2 bucket and Worker existed, but the Queue and ClamAV bindings/secrets were absent; the Supabase migration was unapplied. Re-check live configuration before any future activation.


## Additional hosted-service and storage matrix — 7 December 2026

| Option | Free allowance / type | API and limits | Commercial/privacy assessment | Decision |
|---|---|---|---|---|
| Google Drive user-facing malware checks | Included product behavior; not a separate scanner plan | Google documents a 100 MB scanning limit and file types that cannot be scanned; a scan may fail. Drive API exposes upload/download/metadata methods, not a guaranteed application malware-verdict endpoint or scan webhook. | Google account storage is user-owned and private unless shared, but would move marketplace files out of the existing R2 access model. No dependable API contract for verdict, scan completion or error states. | Not a GAHONSH scanner. Do not migrate customer objects to personal Drive. |
| Google Drive API | API access, subject to OAuth/scopes and quota policies; storage quota is tied to account/Workspace | Upload and download endpoints exist; resumable uploads support larger files. No documented malware-verdict method. | Requires user/Workspace ownership, OAuth consent and careful data governance; API availability does not grant antivirus verdicts. | Optional user-controlled backup research only. |
| Google Cloud Storage | Always Free storage/operations only in eligible US regions; overage can be billed | Object API supports storage, not malware verdicts. | Data location is region-dependent; quota eligibility and billing account must be checked. Any over-quota use can incur charges. | Not selected; no antivirus compute and region/billing mismatch. |
| Threatless hosted ClamAV API | Advertised $0 Free plan, 5 scans/hour, 10 MB maximum per file | REST upload API, API key, JSON verdict; hourly quota and 429 response. | Vendor says bytes are scanned in memory and discarded but scan metadata is retained. Terms prohibit resale and do not clearly settle internal marketplace embedding. No public production SLA found. | Not approved; written commercial-use, privacy and no-billing confirmation plus owner approval required. |
| ClamAV on owner-owned Windows PC | Software is free/open source; host has no incremental hosting bill only if already owned and always on | Native Windows build or Docker; recommended 3 GiB+ RAM (4 GiB preferred), about 5 GiB free disk, regular FreshClam updates. | Files stay under owner control. PC uptime, power/internet, physical security, patching, backup and stable DNS/tunnel are operational risks. | Preferred genuine AV candidate only after hardware and secure endpoint prerequisites are verified. |
| GitHub Actions public runner | Standard hosted runners free/unlimited for public repositories | CI workloads can run tests and isolated sample scans; ephemeral runner, not persistent service. | Do not upload customer files or retain artifacts; workflow logs/artifacts may persist. | CI testing only, not production scanning host. |

### Additional primary sources checked

- Google Drive malware/phishing behavior and 100 MB limit: https://support.google.com/drive/answer/141702
- Drive API method catalog: https://developers.google.com/workspace/drive/api/reference/rest/v3
- Drive upload guide: https://developers.google.com/workspace/drive/api/guides/manage-uploads
- Drive download guide: https://developers.google.com/workspace/drive/api/guides/manage-downloads
- Cloudflare R2 free tier and billing examples: https://developers.cloudflare.com/r2/pricing/
- Cloudflare Workers Free limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Queues limits and Free retention: https://developers.cloudflare.com/queues/platform/limits/
- Supabase Edge Function runtime limits: https://supabase.com/docs/guides/functions/limits
- Supabase Storage quota and overage model: https://supabase.com/docs/guides/storage/pricing
- Supabase billing and overage behavior: https://supabase.com/docs/guides/platform/billing-on-supabase
- GitHub Actions public runner billing: https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job
- ClamAV official Windows downloads: https://www.clamav.net/downloads
- ClamAV official resource guidance: https://docs.clamav.net/

No customer content was submitted to any scanner. The Threatless candidate remains unapproved and no API key/account was created. Google Drive remains unsuitable as an application-level malware-verdict API. The chosen current architecture remains private R2 + authenticated authorization boundary + clearly labelled structural checks, pending a verified private ClamAV host.


## Live Supabase scanner re-verification — 8 December 2026

A read-only inspection of the connected Supabase project confirmed that Edge Function `scan-file-transfer` is ACTIVE at version 4 with JWT verification enabled. Its deployed source was inspected directly. This is an additional live structural-safety path and must be included in the live architecture inventory; it is not ClamAV or a full antivirus engine.

Verified behavior in the deployed function:
- Requires a valid authenticated Supabase user and a valid `fileTransferId`.
- Reads the corresponding `file_transfers` row using the service-role client, then checks that the authenticated user is the uploader and that the storage path begins with the record's job ID.
- Downloads the object from the private `job-attachments` Supabase Storage bucket for inspection.
- Enforces a 25 MiB file-size ceiling, at most 500 ZIP entries and at most 100 MiB aggregate expanded size.
- Rejects malformed, encrypted, ZIP64/unsupported, path-traversing, symlink, nested-archive and configured executable/script/macro entries.
- Checks selected executable magic bytes and an EICAR literal string, then records `clean` or `suspicious` with engine marker `gahonsh-archive-structure-v1`.

Interpretation:
- The EICAR literal check is a narrow string match, not a signature-engine scan. It can detect that exact test string in inspected bytes but does not establish comprehensive malware detection.
- A `clean` result from this function means only that its configured structural/pattern checks did not reject the file. It is not an antivirus-clean verdict.
- The 25 MiB Supabase function limit is distinct from the Cloudflare R2 Worker’s 150 MiB large-file transfer limit. Do not imply that the Supabase function scans all 150 MiB R2 uploads.
- The function’s uploader-only initial-scan authorization is part of its current behavior; do not weaken it. Any change to the scan/download authorization model requires a separate security review.

Live verification evidence:
- Supabase project status: `ACTIVE_HEALTHY`.
- Function: `scan-file-transfer`, status `ACTIVE`, version `4`, `verify_jwt=true`.
- The connected production migration list does not contain `20261207010000_add_clamav_async_quarantine`.
- Cloudflare account read-only inspection returned zero DNS zones and zero Queues. The existing `gahonsh-freelancing-file-transfer` Worker is present and its deployed source still uses the legacy `gahonsh-r2-structure-v1` structural engine; no queue-based ClamAV consumer was found in the live account.

This inspection did not read or disclose secrets, change production configuration, download customer files, or execute a scan against customer content.


## Live release re-verification — 9 December 2026, 11:04 IST

This addendum supersedes earlier statements in this document about the metadata-policy repair and Worker compatibility. It records read-only checks after PR #146 merged.

### Repository and CI evidence
- PR #146 merged into main: https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/146
- Merge commit: `0c771abef14ea29db042094e08afc2e3284a5eed`.
- Marketplace CI run `48232897625`: completed successfully; lint, build and test-suite steps all succeeded.
- GitHub Pages run `48232897483`: completed successfully; artifact upload and Pages deployment steps succeeded.
- R2 Worker deploy run `48232897586`: completed successfully; syntax/regression preflight, production-binding preflight, deploy, post-deploy binding verification and public Worker health steps succeeded.
- PR #103 is closed unmerged and explicitly superseded by PR #111. PR #111 is merged; it preserves legacy structural-result compatibility, browser-local results and the shared individual/bulk download eligibility gate. This is not antivirus.

### Live Cloudflare evidence
- Read-only GET of the deployed Worker module confirms the upload-start metadata payload now writes `scan_status: "pending"` and `scan_engine: null`, matching the live Supabase INSERT policy.
- Worker settings show the existing R2 bucket binding and HMAC secret binding; no Queue consumer or ClamAV scanner binding is configured.
- Queue list for the account returned zero queues.
- R2 bucket list includes `gahonsh-freelancing-files`.
- Zone list returned zero DNS zones.
- No secret values were read or exposed.

### Current live-vs-code conclusion
The PR #146 RLS/metadata compatibility issue is resolved in main and the Worker deployment workflow reports success. The live Worker source and settings were independently read after deployment. This establishes compatibility of the metadata field shape, not an end-to-end customer upload test. Do not claim an R2 upload, browser workflow, or malware verdict was exercised.

The active production architecture remains private R2 + authenticated Worker + Supabase authorization/verdict boundary + structural archive/content checks. The Worker structural status must not be described as antivirus. Queue-based ClamAV is not deployed. No qualifying third-party hosted malware scanner has been approved. The Windows-PC ClamAV option remains blocked on verified hardware, Docker/ClamAV readiness, stable domain/tunnel prerequisites and owner-authorized setup.

### Cost and safety
No paid service, trial, metered credits, customer file, or public scanning API was used. No production migration, RLS/grant, Worker binding, Queue, secret, DNS, or customer object was changed during this verification run. The automatic Worker deployment above was the repository's existing release workflow following the merged reviewed PR; it was not manually triggered here.


## Hosted API re-check — 9 December 2026, 11:55 IST

A fresh review of Threatless' own current legal and pricing pages changes its classification from “terms/privacy unclear” to **conditional candidate, not approved for production**. This is a vendor-hosted ClamAV service, not a GAHONSH-controlled scanner.

### Threatless hosted API — verified public claims

- Public Free plan: 5 scans per clock hour, $0/month, no credit card advertised; 10 MB maximum payload for every plan. The quota is account-wide across API keys and dashboard use; over-quota returns HTTP 429 and the pricing page encourages an upgrade. Do not upgrade.
- API authentication: `X-API-KEY` on the scan endpoint.
- Terms (last updated 6 September 2026) say authorized file scanning is expected use; prohibit reselling the service without a written agreement; do not provide an uptime/SLA guarantee; service is “as is”.
- Terms say file bytes are scanned in memory and not stored as a product feature. The privacy policy says file bytes are discarded after scan completion/failure, while scan metadata (filename, verdict/signature, size, duration, status and timestamps) remains while the account exists.
- Privacy policy and DPA identify Threatless as processor for submitted file bytes, state no unrelated model training or advertising use, and say ClamAV runs in its API environment rather than sending file bytes to a separate consumer antivirus cloud. It does use infrastructure/email subprocessors; the current subprocessor list is available only on request.
- Service may be hosted/accessed from multiple countries; international safeguards are described, but India-specific data residency is not guaranteed.
- Operator legal entity registration details were not completed in the privacy policy at review time. The service offers no uptime commitment and may change limits/terms.

Sources:
- Terms: https://trythreatless.com/terms
- Privacy: https://trythreatless.com/privacy
- DPA: https://trythreatless.com/dpa
- Pricing: https://trythreatless.com/pricing

### Decision

**Do not integrate yet.** The published terms do not clearly state whether embedding the free hosted API inside a commercial freelance marketplace is considered permitted use versus prohibited resale/redistribution. Five scans/hour and 10 MB are also far below GAHONSH's 150 MiB R2 transfer ceiling. The no-SLA commitment, cross-border hosting, subprocessor list on request, and incomplete operator legal details are additional concerns.

Before considering even a limited pilot, require written vendor confirmation that (1) GAHONSH may submit authorized marketplace client/freelancer files as part of a commercial product without reselling the scanner, (2) the free plan may be used in commercial production (not only evaluation), (3) all data locations and subprocessors are disclosed, (4) retention/deletion and breach-notification commitments apply to this use, and (5) no automatic paid conversion or overage charge occurs. Owner approval and lawful basis/appropriate user notice are separately required. Do not create an account, API key, or upload any customer/test file to the hosted service during this research.

| Hosted candidate | Commercial production terms | File limit / free quota | Privacy / residency | Outcome |
|---|---|---|---|---|
| Threatless | Authorized scans expected; “resell” restriction leaves product-embedding ambiguity | 10 MB; 5 scans/hour | Bytes discarded after scan; metadata retained; subprocessors and multi-country hosting | Conditional only; written clarification required |
| VirusTotal Public | Explicitly prohibited in commercial products/services | 4/min, 500/day | Community sharing model is unsuitable for private uploads | Rejected |
| OPSWAT MetaDefender community API | Demo/personal use only; commercial requires licence | Limited daily calls | Community reports/usage restrictions | Rejected |
| Cloudmersive free API | Evaluation tier, not production | 3.5 MB / 600 monthly calls reported by vendor comparison; re-verify before any future use | Stateless claim does not override evaluation-only terms | Rejected |
| MalwareBazaar | Hash intelligence/sample contribution, not a private file-scanning service | Fair-use API; commercial use may require agreement | Submitted samples are shared | Rejected |

### Fresh production schema/function observation

Read-only Supabase inspection after PR #147:
- Project is ACTIVE_HEALTHY; `scan-file-transfer` Edge Function is ACTIVE version 5 with JWT verification.
- The deployed function source requires `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN`; if either is absent it returns 503, and it explicitly returns 409 for R2 records because those are expected to be scanned by a Cloudflare Queue. Secret values were not inspected, so actual endpoint configuration is unknown.
- Production migration history still does not include `20261207010000_add_clamav_async_quarantine`. Cloudflare account has zero Queues and zero DNS zones.
- Live insert policy requires pending/null scanner metadata; current Worker explicitly sends `scan_engine: null`. Live column default remains `'not_scanned'`, so omitting `scan_engine` on an authenticated insert is unsafe even though the current Worker payload is explicit.
- Aggregate records: 13 R2 structural-clean, 1 Supabase structural-clean, 7 Supabase pending/legacy-pending-review. These are aggregate counts only; no file contents were read.
- Authenticated table grants remain SELECT/INSERT/DELETE only; service_role retains UPDATE.

No production changes, migration, secrets access, queue creation, customer-file access, or hosted scanner account creation occurred. The PR #102 migration remains blocked until a real scanner endpoint and queue consumer are deployed and tested in staging, rollback and existing-file impact are reviewed, and the owner explicitly approves the production migration.
