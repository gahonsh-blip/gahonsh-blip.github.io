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
