# Hosted scanner candidate review — 7 December 2026

## Decision: Threatless is NOT approved for production integration

Threatless advertises a hosted ClamAV-backed Scan API. Its public Free plan is $0/month, five scans per clock hour, maximum 10 MB per upload, file and URL scanning, API keys, and scan history. The public docs say the file bytes are scanned in memory and not stored as a product feature; scan metadata (including filename, verdict, size and duration) is retained.

Primary sources checked on 7 December 2026:
- Pricing: https://trythreatless.com/pricing
- Terms (last updated 6 September 2026): https://trythreatless.com/terms
- Quickstart: https://trythreatless.com/docs/getting-started/quickstart
- Billing and quota: https://trythreatless.com/docs/core-features/billing
- Privacy: https://trythreatless.com/privacy
- DPA: https://trythreatless.com/dpa

### Findings

| Criterion | Finding | GAHONSH decision |
|---|---|---|
| Price | Public Free plan $0; 5 scans/hour. Paid plans are $15/month and above. | No payment permitted; never upgrade. |
| Payload | 10 MB maximum for file upload and URL scan. | Too small for many marketplace deliverables; larger files cannot be scanned by this plan. |
| Engine | Vendor says hosted ClamAV; clean means no known signature match at scan time, not a safety warranty. | Technically relevant, not equivalent to full protection. |
| Authentication | API key; keys share one account-wide hourly quota. | Secret management and abuse controls required. |
| Quota | 429 when hourly quota is exhausted; reset at next clock hour. | Not reliable enough for marketplace-wide upload throughput. |
| Retention | Terms say file bytes are scanned in memory and not stored as a product feature; metadata/history is retained. | Metadata privacy and deletion/retention details still need review. |
| Commercial use | Terms prohibit reselling the service without written agreement. Public terms do not clearly confirm embedding the API as an internal marketplace upload-security dependency. | Written vendor confirmation required; do not integrate before it. |
| Data processing | DPA is published; lawful basis, notice, controller/processor roles and exact subprocessor/region commitments need review. | No customer file submission without owner approval and legal/privacy review. |
| Reliability | Public plan has no stated production SLA in the reviewed materials. | Cannot be treated as guaranteed availability. |
| Billing risk | Public free tier has explicit paid upgrades via Stripe; terms describe upgrade flow. | Do not add billing details, checkout or upgrade path. |

### Required written vendor confirmations before reconsideration

1. Written confirmation that using the free API internally to scan files uploaded to a commercial freelancer marketplace is permitted and is not prohibited resale/redistribution.
2. Written confirmation of file-content retention, transient logs, metadata retention/deletion, subprocessors, processing region, security controls and incident notification.
3. Confirmation that the $0 Free plan can be used without a payment method, automatic conversion, paid overages or any charge.
4. Confirmation of acceptable file types, archive recursion/limits, maximum scan time and quota behavior.

Until all four are satisfied and the owner separately approves third-party processing, do not create an account, configure an API key, upload EICAR or customer files, or integrate the endpoint.

## Google Drive is not a supported malware-verdict API

Google Drive API documents file upload/download and permissions, not an endpoint that returns a guaranteed antivirus verdict for arbitrary GAHONSH uploads. Drive's user-facing malware/phishing warnings and scanning behavior are product UI behavior, not a supported scanning API contract. Google documents that some Drive items may be scanned before download, with size/type limitations; this does not provide a dependable application-level verdict or webhook.

References:
- Drive API upload: https://developers.google.com/workspace/drive/api/guides/manage-uploads
- Drive API download: https://developers.google.com/workspace/drive/api/guides/manage-downloads
- Drive security help: https://support.google.com/drive/answer/141702

Decision: Drive may be evaluated for user-controlled backup only; do not use it as the marketplace malware engine or move private R2 objects into personal Drive storage.

## Current free architecture decision

1. Keep private Cloudflare R2 as the marketplace object store.
2. Keep the existing deployed Worker and Supabase authorization boundary unchanged.
3. Treat the deployed legacy result as structural validation only; never claim antivirus cleanliness.
4. Keep ClamAV gateway/queue source inactive until a verified persistent host, private clamd socket, authenticated HTTPS gateway, queue consumer, staged acceptance tests and owner-approved migration/deployment plan exist.
5. Do not use VirusTotal Public API or public multi-engine upload services for private marketplace files.

Cloudflare Workers Free (10 ms CPU, 128 MB memory) and Supabase Edge Functions Free (2 seconds CPU, 256 MB memory) are orchestration runtimes, not suitable persistent native ClamAV hosts. Cloudflare Queues can carry object references but do not provide scanner compute. Official limits:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/queues/platform/limits/
- https://developers.cloudflare.com/r2/pricing/
- https://supabase.com/docs/guides/functions/limits
- https://docs.clamav.net/

## Live status and limitations

Read-only account inspection on 7 December 2026 found:
- Cloudflare DNS zones: 0.
- Cloudflare Queues: 0.
- Existing Worker script: `gahonsh-freelancing-file-transfer`.
- Supabase migration `20261207010000_add_clamav_async_quarantine`: absent from applied migration list.
- Supabase `scan-file-transfer`: active version 4.
- No verified live ClamAV gateway or real signature scan.

The owner has said the Windows PC can remain online, but actual RAM, CPU, free disk, Docker/native ClamAV readiness and a stable Cloudflare-zone domain remain unverified. Do not assume these prerequisites.

No customer files were submitted to Threatless or any public scanner. No service was activated and no production setting was changed. Cost incurred: ₹0.
