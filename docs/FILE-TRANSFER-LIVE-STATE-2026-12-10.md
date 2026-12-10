# File-transfer live-state checkpoint — 10 December 2026

**Checked:** 10 December 2026, approximately 12:37 IST  
**Scope:** Read-only repository, CI, Supabase migration-ledger and policy verification. No customer file objects were read.

## Repository and release state

- Default branch HEAD observed: `ecf97976d94b5c6b627372d5c032e25217ec5e4c` (media-only commit).
- The file-picker incident fix is already on main. The current implementation creates explicit `type="button"` controls and invokes the corresponding native input's `click()` from each user click handler; folder input retains `multiple` and `webkitdirectory`.
- Regression source: `tests/file-picker-controls.test.mjs` checks both handlers, button types, folder attributes, and parity between browser and Worker blocked-extension sets.
- Latest main push CI: [Marketplace CI run 48461433230](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48461433230) — all listed steps (install, lint, build, test suite) completed successfully.
- Latest main Pages workflow: [Publish GitHub Pages run 48461433334](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48461433334) — artifact upload and deployment steps completed successfully.
- These are CI/deployment workflow results, not a live-browser confirmation. Direct production retrieval was unavailable in this environment (DNS resolution failure); no current production asset/cache version is asserted.

## Folder picker incident and remaining proof

The documented source-level cause for the folder control was `.gft-folder-input { display:none }` while activation relied on an associated label. Browsers do not reliably activate a `display:none` file input through its label. The fix changed it to a clipped, visually-hidden input and added a visible keyboard-focus treatment. The later picker implementation uses explicit buttons calling `input.click()` / `folderInput.click()`, with regression assertions.

**Still not reproduced end-to-end:** native chooser activation, pointer overlay hit-testing, real file selection, cancellation, keyboard activation, iOS/Android folder-picker fallback, and authenticated freelancer-to-client transfer. Keep the incident's acceptance status open until those tests run in real browsers with controlled test accounts.

## Fresh live Supabase verification

Project `evdpmombgymthzqegqwr` reports `ACTIVE_HEALTHY`. Live bucket inspection shows `job-attachments` is private with a 25 MiB object cap and a MIME allow-list (PNG/JPEG/GIF/WebP, PDF, CSV/TSV, text/Markdown, JSON/XML, ZIP and Office Open XML formats). The separate R2 Worker path is configured for 150 MiB multipart objects. This confirms two distinct transfer paths and means broad media/design/dataset support is not yet consistent across both. The live migration ledger includes both recent file-safety migrations that older scanner notes had described as unapplied:

- `20261209040855` — `20261208223000_neutral_file_scan_engine_default`
- `20261209040958` — `20261209094000_harden_file_transfer_scan_insert`

The first sets `file_transfers.scan_engine` default to `not_scanned`; the second requires authenticated inserts to be owned by the caller, scoped to a permitted job path, and explicitly pending with scanner verdict fields unset. It also revokes authenticated UPDATE on `file_transfers`.

Live `pg_policies` readback confirmed:
- `file_transfers` has authenticated SELECT/INSERT/DELETE policies.
- INSERT checks uploader identity, `can_upload_job_files(job_id)`, pending scan status, null scanner metadata, and a job-prefixed storage path.
- Storage SELECT on `job-attachments` requires a matching `file_transfers` row with `scan_status='clean'` and uploader/participant/admin eligibility. The bucket remains private; no public read access was observed.
- Storage INSERT requires authenticated project upload eligibility; DELETE is uploader/admin scoped.

No migration was applied and no policy was modified in this checkpoint.

## Important remaining architecture gaps

1. **Format coverage remains narrower than the requested product scope.** Current Worker source has a positive `ALLOWED` extension set plus a blocked set. Common audio/video/design/dataset formats are not yet consistently supported across browser, Worker, private Supabase bucket MIME restrictions and database constraints. Do not widen only one layer; reconcile all gates with signature/content validation and fixtures.
2. **Scanner truth:** the deployed R2 path is the legacy `gahonsh-r2-structure-v1` structural ZIP/file checks. Live scanner research recorded no Queue or ClamAV Worker binding. Structural archive validation is not antivirus. A real malware verdict must remain unavailable/quarantined until a scanner, queue consumer, retries/recovery, production bindings and failure tests are actually deployed.
3. **Limits:** current Worker config is 150 MiB per file, 8 MiB multipart parts, 10 MiB maximum part, 50,000 ZIP directory entries, 8 MiB central directory, 20,000 non-directory files, 100 MiB per expanded entry and 250 MiB aggregate expansion. The browser folder selection ceiling is 500. Do not increase these without testing storage/quota/timeout/recovery and aligning UI + Worker.
4. **Authorization:** live policy readback supports metadata and Supabase Storage gates. R2 end-to-end list, single-download and bulk-download equivalence still needs authenticated two-party and unauthorized-user testing; SQL policy inspection alone does not prove the Worker path.

## Official marketplace benchmark (rechecked 10 December 2026)

- Upwork Messages: attachment up to 1 GB; Files & Links panel supports search, image preview and file history; download is performed from the original message menu, not the panel. Dropbox linking is documented: https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages and https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- Upwork fixed-price work submission is distinct from sending a chat attachment; formal Submit work starts the client review period: https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client
- Fiverr Inbox supports 1 GB attachments and cloud links for larger files; its current help page documents archiving after two years and deletion after three years: https://help.fiverr.com/hc/en-us/articles/12792535052561-Using-your-inbox-effectively
- Fiverr order delivery uses a separate Upload Work flow, with a 1 GB single-file limit and cloud-link alternative: https://help.fiverr.com/hc/en-us/articles/360010639617-A-freelancer-s-guide-to-the-Fiverr-order-process
- Freelancer.com documents project Files-tab delivery and Inbox/Chat attachments; its support article states a 256 MB Inbox/Chat limit: https://www.freelancer.com/support/freelancer/Project/how-do-i-deliver-a-project and https://www.freelancer.com/faq/topic.php?id=43

GAHONSH should retain its own measured 150 MiB limit rather than copying competitor limits; keep chat attachments distinct from contract delivery, preserve project-scoped file history, provide recipient-scoped cloud-link guidance, and retain audit receipts for formal delivery.

## Result

- **CI:** PASS (Marketplace CI and Pages workflow on current main HEAD).
- **Live Supabase state:** READ-ONLY VERIFIED (project active, both migrations in ledger, policies read back).
- **Production HTML/assets:** NOT VERIFIED in this run (network DNS unavailable).
- **Real browser / authenticated transfer:** NOT RUN.
- **Code or production changes:** none; this checkpoint corrects the operational record and narrows the remaining acceptance work.
