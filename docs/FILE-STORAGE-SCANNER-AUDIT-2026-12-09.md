# File storage and malware-scanning audit — 9 December 2026

## Scope and evidence

Read-only checks were performed against GitHub `main` at `4b222fae6aac02671dce3136fbc104f3db3edcfa`, Cloudflare account resources, and Supabase project `evdpmombgymthzqegqwr`. No customer object contents were downloaded. No secrets were read. No production resource was modified.

## Current verified state

### GitHub
- Repository is public; default branch is `main`.
- PR #102 is merged. Its asynchronous ClamAV/Queue implementation and migration are code, not proof of activation.
- PR #103 is closed unmerged and superseded by PR #111.
- PR #111 is merged and restores legacy R2 structural-marker download compatibility, browser-local cache handling, shared individual/bulk eligibility and accurate structural-only wording.
- PR #143 is now merged (commit `b694a84bc7149dc2274d4dbb505a270acc6ca13e`). Its corrected summary explicitly says `.git` metadata is blocked and structural checks are not antivirus.
- Current main includes `supabase/migrations/20261208223000_neutral_file_scan_engine_default.sql`; the production migration ledger does not include it.
- Current main includes scanner source under `scanner/`, Cloudflare Worker source under `cloudflare/file-transfer-worker/`, the deployed Supabase function under `supabase/functions/scan-file-transfer/`, and file-safety scripts/tests.

### Cloudflare (read-only API)
- R2 bucket `gahonsh-freelancing-files` exists, Standard class, APAC location.
- Worker `gahonsh-freelancing-file-transfer` exists. Latest observed deployment is 100% traffic, deployment `598deaf5-2066-45d2-99d4-7651fa494557`, created 8 Dec 2026 13:20:50 UTC.
- Its current binding list contains the private R2 binding, HMAC secret binding, Supabase URL and publishable key. No Queue binding or ClamAV URL/token binding is present. Secret values were not inspected.
- Queue list is empty (0).
- Account DNS zone list is empty (0).

### Supabase (read-only API and SQL)
- Project is `ACTIVE_HEALTHY`, region `ap-southeast-2`.
- Applied migration history does not contain `20261207010000_add_clamav_async_quarantine` or `20261208223000_neutral_file_scan_engine_default`.
- Edge Function `scan-file-transfer` is ACTIVE, version 5, JWT verification enabled.
- Live `file_transfers.scan_engine` default remains `'virustotal'::text`.
- Live `file_transfers_insert` policy enforces uploader identity and job/participant/admin checks, but its WITH CHECK expression does not include `scan_engine IS NULL`. Read and delete policies were inspected; no policy was changed.
- Aggregate rows returned by the read-only query: 13 R2 `clean` rows with engine `gahonsh-r2-structure-v1`; 1 Supabase `clean` row with engine `gahonsh-archive-structure-v1`; 7 Supabase `pending` rows with engine `legacy-pending-review`. These are metadata counts only. Structural `clean` is not an antivirus verdict.

## Severity-ranked findings

1. **High — production schema drift remains.** The neutral-default migration exists in main but is unapplied; live inserts that omit `scan_engine` can still acquire the misleading legacy `virustotal` label. The current observed client upload paths explicitly provide null or a structural engine, but all future insert paths must be audited before migration.
2. **High — no production antivirus path for R2.** There is no Queue and no ClamAV binding on the deployed Worker. R2 `clean` rows are structural-only and must not be described as virus-free.
3. **High — Supabase legacy scanner is not proven operational.** The deployed Edge Function exists, but the repository's live-state documentation says it requires `CLAMAV_SCANNER_URL` and `CLAMAV_AUTH_TOKEN`; no endpoint health or live ClamAV verdict was established in this audit.
4. **Medium — fallback scanner host is not ready evidence-wise.** The repository scanner guide calls for a host with at least 4 GiB RAM, Docker, signature updates and a private daemon network behind an authenticated HTTPS gateway. PC hardware, secure tunnel readiness, DNS and host uptime are not established.
5. **Medium — current download compatibility depends on explicit engine/status semantics.** PR #111 improves this path, but browser acceptance tests and real two-account staging verification remain release gates.

## Zero-cost option matrix (commercial/private-use gate)

| Option | Free vs quota | Commercial/private-file assessment | API/limits/region | Decision |
|---|---|---|---|---|
| Existing Cloudflare R2 Standard | 10 GB-month, 1M Class A and 10M Class B operations/month; egress free; overages billed | Existing private bucket; APAC placement confirmed. Must enforce a hard usage budget and alert before free quota is exceeded. | S3-compatible and Worker bindings; object/operation quotas are metered. | Keep only within verified free allowance. |
| Cloudflare Workers Free | 100k requests/day and 10ms CPU per invocation under current free-plan docs | Suitable for auth/orchestration, not a persistent signature-based scanner daemon. | Worker API and R2 binding; CPU/memory/runtime constraints. | Keep transfer/auth role. |
| Cloudflare Queues Free | Free allowance currently documented as 10k operations/day and 24-hour retention; retries count toward operations | Queue transports IDs/keys; it does not supply malware-scanning compute. | Queue API and Worker consumer; consumer/retry configuration required. | Potential transport only after staged validation and owner approval. |
| Supabase Free | 1 GB Storage, 50 MB max upload, 500k Edge Function invocations; quotas shared at organization level | Existing private project in Sydney. Over-quota restrictions/billing need monitoring; Edge Functions are not durable daemon hosts. | JWT-protected function; runtime/CPU/memory limits apply. | Keep metadata/auth and existing small-file route; not a ClamAV host. |
| Google Drive | User-facing malware warnings/scanning have size/type restrictions (Help page documents a 100 MB limit for download scanning) | No documented Drive API endpoint that returns a guaranteed malware verdict suitable for marketplace release decisions. Uploading private customer files also creates third-party data-processing exposure. | Drive API upload/download endpoints are file APIs, not a verdict API. Google Workspace/consumer storage quotas are account quotas, not a scanner SLA. | Reject as malware API. |
| Google Cloud Storage | Always Free allowance is restricted to selected US regions and limited storage/operations; overages are billed | Storage is not malware scanning. US-only eligible region conflicts with the existing APAC/Sydney data placement and requires privacy/transfer review. | Cloud Storage APIs and IAM; no native guaranteed antivirus verdict. | Not selected. |
| GitHub Actions | Public repository standard runners are free; private repositories have included minutes/storage then billing | Appropriate for synthetic CI fixtures only. Never send customer uploads to Actions artifacts/logs. | Workflow runtime limits and artifact retention; usage beyond allowance may bill. | CI only. |
| ClamAV self-hosted | ClamAV software is open source; compute, RAM, disk, bandwidth and uptime are not automatically free | Can keep file bytes within owner-controlled infrastructure. No vendor file sharing if properly self-hosted; operator assumes patching/signature/availability responsibility. | clamd local socket or private network; TCP protocol has no authentication/encryption and must never be Internet-exposed. | Best technical engine candidate, but not yet a proven ₹0 production service until owner hardware/ISP/tunnel are verified. |
| Free public malware APIs | No provider found in this run with sufficiently clear commercial-production permission, private-file handling/retention guarantees, limits and sustainable free quota | Public multi-engine upload can disclose confidential customer files; ambiguous terms are not acceptable. | Quotas, file limits, residency and SLA often unclear or commercial tier required. | Reject unless a vendor contract/docs explicitly pass all gates. |
| VirusTotal Public API | 500 requests/day and 4/minute | Official docs explicitly prohibit use in commercial products/services. | Public API is non-commercial; Private API is paid/custom. | Prohibited; do not integrate or upload customer files. |

## Architecture decision

Retain private R2 as object storage and the existing authenticated Worker as transfer/authorization and structural-validation layer. Keep Supabase as metadata/auth system. Do not label structural checks as antivirus. Any file whose verdict is pending, unknown, unavailable, error, suspicious or infected must remain non-downloadable unless the existing product's explicit legacy structural-download compatibility is retained and the UI clearly identifies it as structural-only—not ClamAV-clean.

The only technically credible no-subscription antivirus route currently identified is owner-operated ClamAV on hardware that is genuinely already available at no incremental cost, reached only through an authenticated HTTPS gateway/tunnel. This is **not yet an approved or verified production architecture**: hardware specifications, 4 GiB+ memory headroom, disk, ISP reliability, domain/DNS, tunnel controls, backup and owner authorization are missing. If those prerequisites cannot be met without cost, the honest answer is that no qualifying hosted commercial private-file scanner has been established at ₹0.

## Google Drive conclusion

Google Drive's normal malware warning/scan behavior is a user-facing safety feature, not a documented Drive API verdict endpoint. The Drive API's upload/download methods do not provide a guaranteed scan status contract or release webhook. A UI warning, a blocked download, or the absence of a warning cannot be converted into a reliable clean/infected verdict for GAHONSH. Do not use Drive as the marketplace scanner.

## Tests and release evidence

- Read-only Cloudflare inventory: **PASS** (bucket/Worker found; zero Queues and zero DNS zones).
- Supabase project/migration/function inventory: **PASS**.
- Supabase schema and aggregate metadata query: **PASS**.
- Repository code review: **PARTIAL** (current Worker, browser file-transfer code, scanner README, live-state report and relevant migrations reviewed).
- Full test suite in this run: **NOT RUN** (connector provides no local checkout/runtime here).
- Live ClamAV clean/infected/EICAR tests: **NOT RUN** (no proven scanner endpoint).
- Browser/two-account acceptance: **NOT RUN**.
- Production website browser verification: **NOT RUN**.
- No migration, RLS/grant change, Worker deployment, Queue creation, secret change, DNS change or customer-file scan was performed.

## Required staging sequence and rollback

1. Confirm owner-operated host prerequisites and written owner approval; verify private networking and HTTPS identity.
2. Provision a disposable staging Queue and non-production scanner endpoint; never expose clamd TCP.
3. Apply the migration only to staging; inspect its effects on existing test rows and rollback script.
4. Deploy a staging-only Worker version and function config; test clean text, EICAR fixture, infected archive, timeout, oversized, encrypted/malformed ZIP, traversal, symlink, retry exhaustion and unauthorized participant cases using synthetic fixtures.
5. Verify only a real ClamAV `OK` can create the ClamAV-clean state; every unavailable/unknown/error state remains blocked.
6. Perform two-account browser acceptance, then review all existing production rows and exact re-quarantine impact.
7. Obtain explicit owner approval before production migration, Worker/function changes, secrets, Queue, or any DNS/tunnel change.
8. Rollback must restore prior Worker version and metadata behavior without making pending/error files downloadable. Do not mass-relabel historical structural results as antivirus-clean.

## Official references

- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Cloudflare Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/)
- [Cloudflare usage-based billing](https://developers.cloudflare.com/billing/understand/usage-based-billing/)
- [Supabase pricing](https://supabase.com/pricing)
- [Supabase Storage pricing](https://supabase.com/docs/guides/storage/pricing)
- [Supabase Edge Function pricing](https://supabase.com/docs/guides/functions/pricing)
- [Google Drive API upload guide](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Google Drive malware/virus warning and file-size limits](https://support.google.com/drive/answer/141702)
- [Google Cloud Storage pricing and Always Free locations](https://cloud.google.com/storage/pricing)
- [GitHub Actions billing and free usage](https://docs.github.com/en/actions/concepts/billing-and-usage)
- [ClamAV scanning and clamd network warning](https://docs.clamav.net/manual/Usage/Scanning.html)
- [VirusTotal Public API restrictions](https://docs.virustotal.com/reference/public-vs-premium-api)
- [VirusTotal API overview](https://docs.virustotal.com/docs/api-overview)

## Cost confirmation

No paid service, trial, upgrade, paid API, metered scanner credit, Queue, migration, deployment or DNS change was activated in this audit. **This run incurred ₹0 in new infrastructure spend.** Existing usage can still incur provider overage if free quotas are exceeded; current account consumption/billing balance was not queried here.
