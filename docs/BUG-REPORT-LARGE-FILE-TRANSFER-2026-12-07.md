# Find Bug Report — 100 MB File Upload — 2026-12-07

## User impact
A freelancer had a completed deliverable of approximately 100 MB, but the project File Transfer panel rejected it at 25 MB. The client could not receive the deliverable through the existing project workflow.

## Root causes confirmed
| ID | Severity | Finding | Fix |
|---|---|---|---|
| FILE-100 | Blocker | Browser component hard-coded a 25 MiB per-file cap and folder ZIP cap. | Raise supported R2 path to 150 MiB and keep folder/entry expansion limits explicit. |
| FILE-101 | Blocker | Live private Supabase job-attachments bucket has a 25 MiB object limit. The organization is on Supabase Free; official docs cap Free global uploads at 50 MB. | Preserve the legacy private bucket and route new large files through the dedicated private R2 bucket. |
| FILE-102 | Blocker | Supabase Edge Function scanner rejects any object larger than 25 MiB. | New R2 Worker performs bounded range-based structural scanning and signs the scan verdict; legacy Supabase scanner remains unchanged for old objects. |
| FILE-103 | High | Browser scanner read the entire large file into memory, increasing peak memory and browser crash risk. | For files above 16 MiB, browser pre-check reads bounded head/tail/ZIP-directory ranges; server Worker remains the authoritative gate. |
| FILE-104 | High | Metadata and download code assumed every file lived in Supabase Storage. | Add storage_provider; legacy rows default to Supabase, new rows use R2 and authenticated Worker download/delete routes. |
| FILE-105 | High | A simple increase to the Supabase bucket setting would not allow 100 MB on the Free plan. | Avoid paid-plan dependency and use the newly created R2 bucket. |


| FILE-106 | Blocker | Cloudflare Worker CORS preflight allowed GET/POST/OPTIONS but omitted PUT, while browser multipart part uploads use PUT. Browsers would reject the part upload before it reached R2. | Added PUT to Access-Control-Allow-Methods and a regression assertion in check-r2-file-transfer.mjs. |

## Security controls retained
- Supabase Auth and participant RLS remain authoritative for identity and metadata.
- R2 bucket stays private; no public bucket domain is enabled.
- Worker checks caller JWT and relies on RLS for metadata access.
- Scan verdict updates require a private HMAC signature; users cannot directly update scan columns.
- Downloads require a clean scan verdict and a row visible under participant RLS.
- Existing Supabase object paths and old records are not migrated or deleted.

## Verification status
- [x] Root cause confirmed in frontend, server scanner, live bucket settings and Supabase Free organization plan.
- [x] Dedicated R2 Worker source added on feature branch.
- [x] Database migration source added on feature branch.
- [x] Frontend multipart integration added on feature branch.
- [ ] Worker deployment and secret provisioning.
- [ ] Production migration applied.
- [ ] GitHub CI after all changes.
- [ ] Authenticated client/freelancer 100 MiB exchange test.

## Safety limitation
The R2 scanner performs structural checks and common signature detection. It is not a full antivirus product and does not inspect every decompressed byte for behavior.
