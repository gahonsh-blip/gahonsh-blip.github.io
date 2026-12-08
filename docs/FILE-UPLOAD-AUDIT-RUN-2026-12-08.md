# File-transfer audit — 8 December 2026 (run 11)

## Scope and evidence

Inspected the current `main` commit `9e34620c362017e8a2231bcdcf30cb3c9251e420`, the file-transfer UI, Supabase client routing, local fallback implementation, R2 Worker source, project-file documentation, open file-related PRs, and latest GitHub Actions runs.

The repository's latest Marketplace CI run `48070868124` passed. GitHub Pages publish run `48070868031` and Pages build/deployment run `48070864879` passed for the same main commit. This establishes that GitHub Pages deployment completed; it does not independently prove that every production asset was fetched or that an authenticated upload succeeded.

## Findings

### Fixed in this branch: silent browser-local file transfer fallback

Before this change, `withFallback()` in `supabase-client.js` treated Files like ordinary marketplace services. If the shared reachability probe returned false, or a configured Supabase request failed with a network error, it called `marketplace-local.js` instead. That local Files implementation stores metadata in localStorage and bytes in that browser's IndexedDB.

That behavior is unsafe for a collaboration workflow: the uploader can receive a local success while the other contract participant, using another browser/device, cannot see or download the file. It also masks the production network failure that needs to be diagnosed. This is a concrete root cause for cross-user file exchange failures, though it does not by itself explain a picker that never opens.

The branch now treats Files as remote-only whenever Supabase is configured. It attempts the remote Files API even if the generic health probe says unreachable, and it surfaces network errors rather than silently storing project files locally. The local engine remains available for intentionally unconfigured/demo deployments. A regression test is included and wired into `npm test`.

### Upload picker controls

`assets/js/file-transfer.js` creates real hidden file inputs and associated labels for both “Choose files” and “Choose folder”. The folder input has `multiple`, `webkitdirectory`, and `directory`; change handlers package ordinary folder contents into a ZIP while preserving `webkitRelativePath`. Uploads flow through `GahonshDB.Files.upload`, then refresh the listing. Downloads call `GahonshDB.Files.getDownload` per item; bulk download calls the same method per eligible record before ZIP packaging.

Static source inspection did not reproduce a click failure. No supported authenticated browser session was available in this run, so overlay hit-testing, actual file chooser activation, mobile picker behavior, and account-level upload/download remain unverified. The hidden-input/label approach is present in source, not proof of runtime clickability.

### Storage and security boundaries

- Browser UI currently declares a 150 MiB per-object limit and up to 500 selected files.
- Worker source declares a 150 MiB file ceiling, multipart chunking, R2 private storage, caller JWT validation and participant-scoped metadata access.
- The Worker blocks executable-like extensions and inspects ZIP structure. Its structural scanner is not ClamAV/antivirus.
- The old project-folder guide still describes a 25 MiB limit and an earlier ZIP policy. Treat that guide's limits as stale until reconciled with current Worker, bucket and UI configuration.
- The local engine is browser-local only and is not a valid cross-device delivery mechanism; this branch prevents that silent fallback for configured production transfers.

No customer file contents, secrets, production storage objects, Supabase policies, migrations, or Cloudflare settings were accessed or changed in this run.

## Product benchmark (official sources checked 8 December 2026)

| Product | Officially documented behavior | GAHONSH recommendation |
|---|---|---|
| Upwork Messages | Paperclip/drag-drop; up to 1 GB; Files & Links panel supports search, image preview and download; Dropbox links supported. | Keep a persistent project file list, safe preview, download and a clearly permissioned external-link option. Do not adopt Upwork's unsupported-extension policy as the only file policy. |
| Upwork work submission | Contract workroom submission starts the milestone review period; attachments up to 1 GB, larger files can use external sharing. | Keep delivery submission separate from merely uploading a file so contract review/payment state is unambiguous. |
| Fiverr Inbox | Up to 1 GB; larger files via cloud links; older attachments are archived after two years and deleted after three years according to its current help article. | Consider explicit retention/expiry metadata and user-visible lifecycle notices; do not silently delete deliverables. |
| Fiverr order delivery | Delivery uses Upload Work; one file is limited to 1 GB. | Preserve a formal delivery action, message/context, and receipt/history separate from draft attachments. |
| Freelancer.com | FAQ says project files tab or chat can be used for delivery and multiple attachments can be sent; portfolio uploads have type-specific size ceilings. | Support both project workspace and conversation attachments, but apply per-purpose limits and shared authorization. |

### Official benchmark URLs

- Upwork Messages: https://support.upwork.com/hc/en-us/articles/211067768-How-to-use-Upwork-Messages
- Upwork file sharing and file types: https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- Upwork milestone/work submission: https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client
- Fiverr Inbox and file lifecycle: https://help.fiverr.com/hc/en-us/articles/12792535052561-Using-your-inbox-effectively
- Fiverr order delivery: https://help.fiverr.com/hc/en-us/articles/360010639617-A-freelancer-s-guide-to-the-Fiverr-order-process
- Freelancer.com FAQ: https://www.freelancer.com/faq/view.php
- Freelancer.com portfolio upload guidance: https://www.freelancer.com/support/Profile/how-to-add-a-portfolio?w=f

Access date for all benchmark sources: 8 December 2026. Limits and retention are product-specific and should not be copied as GAHONSH capacity promises.

## Branch changes

- `supabase-client.js`: configured production Files calls no longer fall back silently to browser-local IndexedDB/localStorage.
- `tests/file-transfer-fallback.test.mjs`: regression assertions for remote-only configured Files routing and surfaced network failures.
- `package.json`: adds the regression test to the standard test suite.

## Validation and release status

- Repository inspection and static tracing: completed.
- Regression test: added; execution is pending CI for this branch.
- Existing main Marketplace CI: passed (run `48070868124`).
- Existing main GitHub Pages deployment: passed (run `48070868031`).
- Live authenticated two-account tests, real browser picker tests, mobile browser tests, Worker-to-R2 multipart test, and cross-participant download authorization: not performed.
- No PR merge or new production deployment is claimed by this audit note.

The remaining highest-priority work is browser reproduction of both chooser controls and authenticated two-account validation against the provisioned Worker/R2 path. If a configured Files request fails, the UI should now expose that failure instead of reporting a misleading local-only success.
