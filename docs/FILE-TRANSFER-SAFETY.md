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


## Marketplace benchmark — 8 December 2026

Official help pages reviewed on 8 December 2026 (limits can vary by product area and account):

| Product | Verified official behavior | GAHONSH application |
|---|---|---|
| Upwork Messages | Attach files up to 1 GB; Dropbox sharing; room-level Files & Links panel supports search, image preview and download. | Keep project-scoped file history and search; add external cloud links only with explicit access-warning text. Do not promise 1 GB until infrastructure supports it. |
| Upwork work submission | Fixed-price work is submitted through the contract Submit work flow; previously shared files need not be uploaded again to start review. Direct files/messages remain limited to 1 GB. | Keep contract milestone delivery separate from ordinary file sharing; preserve delivery audit trail and review state. |
| Fiverr Inbox | Up to 1 GB; larger files can be shared by cloud link with recipient-only permissions. Attachments may be archived after two years and deleted after three years. | Offer private cloud-link guidance only for oversized files; disclose link permissions and retention. Do not silently expire GAHONSH project files. |
| Freelancer.com | Project delivery supports uploads through project Files and Inbox/chat attachments; official support states 256 MB for Inbox/Chat. Portfolio upload limits vary by media type (images 10 MB, code/articles 20 MB, video 100 MB, audio 20 MB). | Prefer contract/project file area as canonical delivery; keep chat attachments linked to the same project record and show per-type limits only where verified. |

Sources:
- Upwork Messages: https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages
- Upwork file sharing: https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- Upwork milestone submission: https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client
- Fiverr Inbox: https://help.fiverr.com/hc/en-us/articles/12792535052561-Using-your-inbox-effectively
- Freelancer project delivery: https://www.tr.freelancer.com/support/freelancer/Project/how-do-i-deliver-a-project
- Freelancer portfolio limits: https://www.freelancer.com/support/Profile/how-to-add-a-portfolio?w=f

Benchmark conclusion: competitor 1 GB limits are product-specific, not a safe default for GAHONSH's current 150 MiB R2 configuration. Preserve the configured limit, resumable multipart transfer, private project authorization, and documented cloud-link fallback until a higher-capacity path is provisioned and load-tested.

## Worker API-key configuration regression — 8 December 2026

The Worker previously preferred a hard-coded legacy JWT fallback ahead of the configured SUPABASE_ANON_KEY. If the legacy key was rotated or revoked, this could cause Invalid API key even while the current publishable key was correctly configured. The Worker now prefers the configured public key, accepts the legacy key only as an explicit compatibility fallback, and fails with a clear configuration error when neither exists. No secret is embedded in source. Regression assertions enforce this precedence. This source change requires the guarded Cloudflare Worker deployment workflow before it affects production.
