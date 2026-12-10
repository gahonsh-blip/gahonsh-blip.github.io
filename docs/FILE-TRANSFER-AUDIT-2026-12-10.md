# File transfer audit — current source baseline (10 December 2026)

This note records a source-level audit and current product benchmark. It is not a claim that the production browser, deployed Worker, live Supabase project, or authenticated transfers have been exercised.

## Current source facts

Reviewed on `main` at the then-current revision recorded in issue #136:

- Browser component: `assets/js/file-transfer.js`.
- Worker: `cloudflare/file-transfer-worker/worker.js`.
- Picker regression source test: `tests/file-picker-controls.test.mjs`.
- Transfer client/fallback implementation: `supabase-client.js`.
- Existing safety notes: `docs/FILE-SAFETY.md`.

### Limits and transport

The browser module declares a 150 MiB per-file ceiling and a 500-item selection ceiling. The Worker also declares a 150 MiB object ceiling and uses 8 MiB multipart chunks (with a 10 MiB maximum part bound). The browser's folder ZIP writer imposes a 100 MiB per-entry and 250 MiB expanded-folder ceiling, and caps the generated archive at 150 MiB. These are source constants, not proof that every live storage path has the same configured limit.

The existing safety document contains older statements (including a 25 MB private Supabase bucket limit and legacy Edge Function scanner description) followed by a later source reconciliation that describes the 150 MiB R2 path. Treat the earlier section as historical until live Supabase bucket settings, SQL constraints, and the deployed Worker are independently reconciled. Do not publish a single global limit until this is done.

### File-family policy discrepancy

The Worker declares an `ALLOWED` extension set, but the current upload scanner path uses the separate `BLOCKED` set and signature checks; no `ALLOWED.has(...)` enforcement was found in the reviewed source. The declaration is therefore not evidence of an enforced allow-list. Conversely, the browser's `EXT_FAMILY`/ `contentTypeProblem()` check rejects extensions that it does not classify. This makes the browser pre-check the limiting point for unknown families even when the Worker itself is not enforcing the declared `ALLOWED` set.

The browser and Worker both maintain deny sets, with source tests asserting parity for their blocked suffixes. Preserve those checks pending a deliberately designed cross-layer matrix. In particular:
- `.ps1` and `.psm1` are not in the reviewed launch-block sets and are intended as inert downloadable project data. Never execute uploaded scripts.
- Launcher/executable types remain blocked.
- ZIP structural validation is not antivirus. No claim of ClamAV or malware scanning should be made unless an actual scanner is deployed and independently verified.
- Unknown types, audio/video, design formats and datasets are not yet proven end-to-end supported simply because the Worker has a declared set or R2 accepts bytes.
- Unknown and mismatched formats must remain attachment-only, with safe download headers and no active HTML/script serving.

### Picker controls

The current source includes separate file and folder controls with explicit handlers that invoke the respective native input's `.click()`. Folder selection retains `multiple` and `webkitdirectory`. The source regression test checks markup/wiring patterns; it does not exercise browser hit-testing, native file-picker activation, keyboard activation, mobile file-provider behavior, or a real nested folder selection.

No root cause for the reported no-response symptom is established by static inspection. Overlay/z-index/pointer-events, stale asset deployment, browser native-picker restrictions and runtime initialization still require browser reproduction.

### ZIP and authorization invariants

Keep the existing archive protections (entry count, directory handling, per-entry and aggregate expansion limits, compression ratio, encrypted entries, symlinks, path traversal, malformed directory checks and nested-archive policy) unchanged unless dedicated safe fixtures demonstrate a justified change. Directory records must not be counted as file payloads.

Single and bulk download paths must continue to use the same eligibility predicate and server authorization. Never expose private R2/Supabase object paths or signed URLs in persistent UI state/logs.

## Official product benchmark (checked 10 December 2026)

| Product | Official behavior observed | GAHONSH application |
| --- | --- | --- |
| Upwork Messages | Attachments up to 1 GB; Dropbox linking; room-level Files & Links list with search, image preview and download. | Provide a conversation file index, search, safe preview and explicit external-cloud-link records. Do not copy its UI. |
| Upwork delivery | Work submission is distinct from ordinary chat sharing; milestone submission starts the client review window. Files up to 1 GB or Dropbox for larger files. | Keep contract/milestone delivery state separate from casual chat attachments; delivery should be versioned and auditable. |
| Fiverr Inbox | Attachments up to 1 GB; Google Drive/cloud link is the documented alternative for larger files; attachments may be archived/deleted under retention rules. | Show a clear configured limit and a permission-checklist for external links; publish a retention policy instead of silently losing files. |
| Fiverr order delivery | Single delivery file up to 1 GB; delivery message describes included work; Dropbox link can be used for oversized delivery. | Require a delivery note and manifest; preserve revision history and client review state. |
| Freelancer.com | Project Files tab and chat/inbox attachments; official localized support page states 256 MB for Inbox/Chat. Portfolio supports distinct media/content categories with separate limits. | Keep project repository separate from message attachments; publish per-path limits, not competitor-wide assumptions. |

### Official references

- Upwork Messages and attachments: https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages
- Upwork sharing options / Dropbox: https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- Upwork work and milestone submission: https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client
- Fiverr Inbox, limits and external cloud links: https://help.fiverr.com/hc/en-us/articles/37030193818257-Using-your-inbox-effectively
- Fiverr order delivery: https://help.fiverr.com/hc/en-us/articles/360010639617-A-freelancer-s-guide-to-the-Fiverr-order-process
- Freelancer.com project delivery and chat attachments: https://www.br.freelancer.com/support/freelancer/Project/how-do-i-deliver-a-project
- Freelancer.com portfolio file types and sizes: https://www.freelancer.com/support/Profile/how-to-add-a-portfolio?w=f

Competitor limits are product- and workflow-specific and may change. They are not capacity targets for GAHONSH.

## Verification status and next acceptance gates

Source inspection only; no customer file contents were accessed.

Not verified in this audit:
1. Native picker activation on desktop or mobile, including keyboard activation and nested folder paths.
2. Production HTML/JS asset version versus current main.
3. Deployed Worker bindings, R2 bucket binding and CORS behavior.
4. Live Supabase bucket MIME limits, SQL constraints, RLS and migration history.
5. Authenticated multipart upload and interrupted-transfer recovery.
6. Client/freelancer delivery and unauthorized single/bulk download denial using two test accounts.
7. Real content scanning. Structural ZIP checks must not be represented as antivirus.

Next safe implementation gate: create a single positive/negative fixture matrix for UI, Worker and any legacy Supabase route; reconcile actual live limits and policies; then broaden supported media/design/data families only with matching signature, quarantine, download-header and authorization tests.

Issue tracker: https://github.com/gahonsh-blip/gahonsh-blip.github.io/issues/136
