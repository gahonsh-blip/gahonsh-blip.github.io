# Project File Transfer Safety — Free-tier operating mode

Last reviewed: 7 December 2026

## Current decision

GAHONSH is operating on existing free plans only (₹0). The ClamAV integration code from PR #102 is in GitHub `main`, but the live ClamAV gateway is **not deployed**. The Supabase migration is not applied, the Cloudflare scan queue is not provisioned, and the deployed Cloudflare Worker was previously verified to lack the new queue consumer and scanner bindings.

Therefore, do not describe production files as ClamAV-scanned or antivirus-clean.

## What the existing free scanner actually does

The previous R2 Worker scanner (`gahonsh-r2-structure-v1`) and browser checks are lightweight safety/structure checks, not a full antivirus engine. They can reject:
- malformed, encrypted, ZIP64/unsupported or suspiciously compressed ZIP packages;
- path traversal, symbolic links and private `.git` metadata;
- configured filename, content-format and archive-policy checks; these are not malware signatures;
- files that exceed configured size/entry limits.

These checks do **not** inspect every byte with an antivirus signature database, do not provide behavioral analysis, and cannot prove a file is malware-free. A clean result from the legacy engine means only that the configured structural checks passed. The browser-only structural test suite does not exercise an antivirus signature engine. Its results must not be interpreted as EICAR detection, executable detection, or any other malware verdict. Only a separately deployed, authenticated ClamAV server with a real signature database can provide that verdict.

## UI behavior

- A clean result from an engine whose name starts with `ClamAV` is labelled as a ClamAV antivirus verdict.
- A clean result from the legacy GAHONSH/browser/structural scanner is labelled **Structural safety checks passed (not antivirus)**.
- Legacy clean records remain downloadable for compatibility with the existing deployed free Worker. The browser format/archive checks are run again before a download is handed to the user. They do not detect EICAR or provide antivirus protection.
- Pending, queued, scanning, infected, suspicious and error records remain blocked.
- The server-side Worker remains the authorization boundary. UI labels are not security enforcement.

## Status meanings

| Status | Meaning | Download |
|---|---|---|
| pending / queued / scanning | No completed safety verdict yet | Blocked |
| clean + ClamAV engine marker | ClamAV returned OK | Allowed |
| clean + legacy engine marker | Structural checks passed only; not antivirus | Allowed with browser re-check |
| infected | A real configured scanner returned an infection verdict | Blocked |
| suspicious | Structure or policy check rejected the file | Blocked |
| error | Scanner/check failed or returned an indeterminate result | Blocked |

## Zero-cost research conclusion

- ClamAV is free/open-source software, but production use still needs an always-on host with enough memory/storage for signatures and scan workloads. The GAHONSH account has no such free persistent compute host confirmed.
- Cloudflare Workers Free has 10 ms CPU per invocation and 128 MB memory; it is not a suitable place to run native `clamd`.
- Cloudflare Queues are available on Workers Free (10,000 standard operations/day, 24-hour message retention), and R2 has a free tier (10 GB-month storage, 1 million Class A and 10 million Class B operations/month). These provide queue/storage, not an antivirus compute host.
- Supabase Edge Functions Free includes 500,000 invocations, but each worker has 256 MB memory, 2 seconds CPU and 150 seconds wall-clock duration. This is not a supported native ClamAV daemon host.
- VirusTotal Public API is not an option for this commercial marketplace: its official policy limits it to 4 requests/minute and 500/day and expressly prohibits commercial products/services and business workflows. It must not be used to upload clients' or freelancers' private project files.

## ClamAV reactivation prerequisites (not available in current ₹0 setup)

A genuine ClamAV deployment can be reconsidered only if an already-owned, always-on free host is available and its resource limits are validated. The service must:
1. run ClamAV with regularly updated signatures;
2. keep the clamd TCP socket private and expose only an authenticated HTTPS gateway;
3. be health-checked and load-tested with isolated test samples;
4. have a documented availability/retention and failure policy;
5. pass isolated EICAR, clean-file, infected archive, timeout and authorization acceptance tests.

Do not apply `20261207010000_add_clamav_async_quarantine.sql`, create a queue, deploy the new Worker, or change live secrets until all prerequisites are present. Applying the migration prematurely can reset legacy R2 clean rows to pending and lock existing downloads.

## Safe operations

- Keep R2 objects private.
- Keep authorization checks in the Worker and Supabase policies.
- Do not expose raw storage object URLs.
- Do not treat extensions or a browser scan as antivirus.
- Do not send private project files to third-party scanning services without a documented lawful basis and explicit owner approval.
- Never paste service-role keys or scanner tokens into GitHub or chat.
- Preserve the currently deployed Worker until the replacement path has been validated end-to-end.

## References

- ClamAV scanning and clamd: https://docs.clamav.net/manual/Usage/Scanning.html
- ClamAV daemon protocol: https://docs.clamav.net/manual/Usage/ClamdProtocol.html
- VirusTotal Public vs Premium API: https://docs.virustotal.com/reference/public-vs-premium-api
- VirusTotal API overview and restrictions: https://docs.virustotal.com/docs/api-overview
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Queues free plan: https://developers.cloudflare.com/changelog/post/2026-02-04-queues-free-plan/
- Cloudflare Queues limits: https://developers.cloudflare.com/queues/platform/limits/
- Cloudflare R2 pricing/free tier: https://developers.cloudflare.com/r2/pricing/
- Supabase Edge Function limits: https://supabase.com/docs/guides/functions/limits
- Supabase Edge Function free quota: https://supabase.com/docs/guides/functions/pricing
- Supabase free plan pricing: https://supabase.com/pricing


## Release verification — 8 December 2026

The current deployed Cloudflare R2 Worker is still on the legacy structural-safety engine. The UI therefore accepts only the explicit legacy engine markers or a verified ClamAV marker, blocks unknown and non-clean states, and labels structural checks as not antivirus. The browser re-check is retained before download. The downloaded record's server scan status and engine are returned with the download result so the success message reflects the verdict actually checked, not a refreshed UI row. This does not activate ClamAV; a live queue consumer and private scanner endpoint are still absent.
