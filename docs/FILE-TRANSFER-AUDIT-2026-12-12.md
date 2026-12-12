# File Transfer Audit Checkpoint — 12 December 2026

## Scope and evidence

Read-only inspection of the current default-branch files and Cloudflare's deployed Worker architecture on 12 December 2026. No customer file contents, credentials, or secrets were accessed. No production configuration or database migration was changed.

- Browser implementation: `assets/js/file-transfer.js`, blob SHA `c8a16077d1c58f8c1f55b766f7348d8efbbb00be`.
- Worker implementation: `cloudflare/file-transfer-worker/worker.js`, blob SHA `9e071dbc4dc44c0b685eb6667c64e320eb36ddbf`.
- Picker regression test: `tests/file-picker-controls.test.mjs`, blob SHA `e1d21d81dc95ef70c61a0f2be758226f06101c39`.
- Safety policy: `docs/FILE-TRANSFER-SAFETY.md`, blob SHA `363dacc3e72ed141c773f2fd2535166b0e17c2f6`.
- Cloudflare architecture read at 2026-12-11T18:59:12Z: Worker `gahonsh-freelancing-file-transfer`, deployment `e8dc07e4-a991-42da-abc5-b01f3b8e4d3e`, 100% traffic to version `a4d7021d-767c-4da9-866b-7bd6b1da3c3b`, R2 binding `FILES_BUCKET` to `gahonsh-freelancing-files`.

## Findings

1. The browser source contains explicit click handlers for both controls and sets `webkitdirectory` on the folder input. The existing `tests/file-picker-controls.test.mjs` checks source text with regular expressions; it does **not** instantiate a DOM, dispatch real clicks, or verify that a native file chooser opens. Treat it as a source guard, not browser E2E evidence.
2. The Worker source sets a 150 MiB per-file maximum and 8 MiB multipart parts (10 MiB request part ceiling). This is the R2 path limit, not a universal fallback limit.
3. The Worker `ALLOWED` extension set is used to choose a safe fallback content type (`application/octet-stream`) for unrecognized suffixes; the start endpoint does not reject every suffix outside that set. The separate `BLOCKED` set is the actual extension rejection policy. Do not describe `ALLOWED` as a narrow upload allow-list.
4. `.ps1` and `.psm1` are in the Worker accepted-format metadata set and are not in the blocked set. However, the Worker text-signature validation list does not include PowerShell, so content validation for those extensions is weaker than for the other source-text extensions. They remain inert stored data; the site must never execute them.
5. ZIP checks in both browser and Worker distinguish directory entries from files, reject encrypted entries, unsupported compression, ZIP64, unsafe paths, symlinks, excessive entry counts, large individual entries, high compression ratios, and excessive expanded size. These are structural checks, not antivirus.
6. The safety document states that the ClamAV gateway, queue and migration are not deployed. Do not label the structural scanner as antivirus or apply the pending quarantine migration without its prerequisites.
7. Cloudflare's deployed architecture read confirms an active workers.dev endpoint and the R2 binding. The earlier DNS-resolution failure from an external probe is therefore not proof that the Worker is absent. A separate Cloudflare API read for version/deployment details returned route error 7003; deployment evidence above comes from the architecture read, not that failed request.

## Verification status

| Area | Result |
|---|---|
| Source-level picker handlers | Present |
| Real native picker click / file selection | Not exercised in this run |
| Folder hierarchy logic | Source present; browser acceptance pending |
| Worker deployed / R2 binding | Confirmed by Cloudflare architecture read |
| Authenticated multipart upload | Not exercised |
| Client/freelancer cross-account delivery | Not exercised |
| Unauthorized individual and bulk download | Not exercised |
| ClamAV production scanning | Not deployed per safety policy |
| Supabase live policies / migration history | Not inspected in this run |
| Automated test execution | Not run; source/test files inspected only |

## Required next acceptance work

- Replace/augment regex-only picker checks with DOM/browser tests that dispatch the real buttons and assert the correct input receives the click; verify file and directory selection where the browser runner supports it.
- Test upload start/part/complete/resume and scan status against an isolated test project and synthetic files.
- Verify list, preview, individual download and bulk download using two isolated test accounts, including cross-tenant denial.
- Add a content-type/signature regression for `.ps1`/ `.psm1` that accepts legitimate text source while rejecting binary mismatch; do not execute fixtures.
- Verify the live Supabase RLS and migration state before any schema or policy changes.

## Release decision

No code, schema, secret, Worker binding or production deployment was changed in this checkpoint. Do not declare end-to-end file transfer fixed until the browser/account acceptance cases above pass.


## Follow-up code correction — 12 December 2026

A focused review of the Worker scanner found a content-validation gap: the browser classifies `.ps1` and `.psm1` as text and rejects NUL-containing content, but the Worker text-signature list omitted both extensions. A binary payload renamed to a PowerShell source suffix could therefore pass the Worker's text-specific NUL check (known executable magic signatures were still rejected). The Worker text-validation list now includes both suffixes, and `scripts/check-r2-file-transfer.mjs` asserts this invariant. This does not execute PowerShell; legitimate source remains inert downloadable data. The change is on this PR branch only and is not deployed. Browser/account E2E and live R2 transfer remain unverified.


## Follow-up ZIP directory-entry correction — 12 December 2026

A parity defect was confirmed in the browser's large-ZIP scanner: unlike the primary ZIP parser and Worker, it applied the 100 MiB per-entry and compression-ratio checks to directory records. Directory entries are structural metadata and must not be treated as file payloads. Updated `scanLargeZip()` to apply those two per-file checks only when `!isDirectory`; directory records remain subject to archive-level entry-count, bounds, encryption, compression-method, ZIP64, path and symlink checks. Added a regression assertion in `tests/file-picker-controls.test.mjs`. This is a browser-side ZIP validation consistency fix; it does not relax actual file-entry limits or claim antivirus scanning.

Verification in this run: source change and regression assertion committed to branch `fix/zip-directory-entry-parity-2026-12-12`; CI is requested through the focused PR. No production deployment, Supabase migration, customer-file access, or authenticated browser acceptance was performed. The native file-picker issue and cross-account delivery remain open.
