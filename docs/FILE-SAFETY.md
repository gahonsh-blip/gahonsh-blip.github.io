# File Safety and Virus Scanning

GAHONSH accepts ordinary project deliverables and website source-code archives while keeping project files private. The upload flow uses a browser pre-check and a **server-side structural scan** before a new file can be downloaded.

## ZIP MIME compatibility

Windows Chrome/Edge commonly report `.zip` uploads as `application/x-zip-compressed`, while the registered/common canonical type is `application/zip`. The private Storage bucket accepts both MIME labels to avoid rejecting older cached browser bundles. Current frontend code explicitly normalizes `.zip` uploads to `application/zip`. The MIME label is not treated as a malware verdict; archive structure checks still run.

## Accepted source-code ZIPs

A ZIP containing normal website source files such as `.html`, `.htm`, `.css`, `.js`, `.mjs`, `.php`, `.py`, `.rb`, `.json`, images, `.gitignore` and documentation is not rejected merely because those files are present. PHP/Python/Ruby source is inert inside a ZIP download; actual executable/launcher types and compiled Java `.class` files remain blocked. `.gitignore` is accepted as a known safe dotfile, while `.git/` repository metadata is blocked to avoid accidentally sharing repository internals. This is required for website development hand-offs.

## Browser pre-check

The browser checks file signatures, EICAR test signature, common executable signatures and active PDF markers. For ZIP/Office archives it validates the central directory and rejects:

- executable and script-launcher extensions (EXE, MSI, BAT, CMD, VBS, PowerShell, etc.);
- VBA macro payloads;
- encrypted, multi-disk and ZIP64 archives (not supported by this scanner);
- malformed central directories, symbolic links and path traversal;
- more than 500 entries, any entry over 25 MB, aggregate expanded size over 100 MB, or compression ratio over 100:1;
- nested archives, which require separate review.

## Server-side gate

After a file is uploaded to the private `job-attachments` bucket and its `file_transfers` row is created with `scan_status = pending`, the client invokes the authenticated `scan-file-transfer` Edge Function. The function:

1. verifies the caller's JWT and confirms the caller uploaded the referenced file;
2. rejects a metadata row whose `storage_path` is outside its own `job_id` folder;
3. downloads the object using the server-only Supabase service key;
4. repeats file-size and ZIP central-directory checks on the stored bytes;
5. writes `clean` or `suspicious`, engine name, detail and timestamp to the metadata row.

Only the service-role scanner may write those verdict columns; `authenticated` has no `UPDATE` on `file_transfers`, and a new row must be `pending` with a path inside its own project folder. The Storage SELECT policy permits download only when a matching `file_transfers.scan_status = 'clean'` row exists, the path's first segment equals its `job_id`, and the requester is an authorized project participant/uploader/admin. A missing scanner response or a suspicious result leaves the object quarantined; the client removes failed uploads on a normal upload flow.

## Security boundary — important

This is a **free structural safety scanner, not a full antivirus engine**. It does not call VirusTotal, ClamAV or a paid scanning API, and it cannot prove that an archive's compressed file contents are malware-free. The current server scanner inspects ZIP structure, names, paths, compression metadata, executable/script-launcher extensions and macro markers; it does not decompress and behaviorally analyze every HTML/JavaScript source file. The browser checks common signatures and known markers as an additional layer.

A 0/63 VirusTotal result is a useful signal but is not a guarantee. Do not label a file "antivirus clean"; the UI should say "Safety scan passed" and explain that the check is heuristic.

## Storage and access

- `job-attachments` remains private.
- Maximum object size remains 25 MB.
- Only the project owner, authorized freelancer/proposer and admins may upload according to existing Storage RLS policies.
- Downloads require a clean server verdict and the existing participant authorization.
- Existing rows that were still `pending` at migration time are retained as `legacy-pending-review` and remain unavailable for download until reviewed/rescanned. They are not silently marked safe.

## Test cases

`npm run test:file-safety` builds small ZIP fixtures in memory and checks:

| Fixture | Expected |
| --- | --- |
| Website ZIP with HTML, CSS, JS, PHP source and `.gitignore` | Clean |
| Standalone `.gitignore` | Clean |
| ZIP containing `.git/config` | Suspicious |
| ZIP containing payload.exe | Suspicious |
| ZIP with a ../ path | Suspicious |
| ZIP with encrypted entry flag | Suspicious |
| ZIP with an excessive compression ratio | Suspicious |
| ZIP with a malformed central directory | Suspicious |

The live end-to-end check still requires two authenticated marketplace accounts and a real project: client uploads, hired freelancer downloads, freelancer uploads, client downloads. A browser-only static test is not a substitute for that authenticated live test.


---

## Repository reconciliation — 8 December 2026

**This section supersedes conflicting limits and extension statements above where they describe the current implementation.** The earlier sections are retained as historical notes; they must not be used as current operational configuration.

Current main-branch source inspection found:

- The browser transfer module declares a 150 MiB per-file ceiling (assets/js/file-transfer.js).
- The current Cloudflare Worker declares the same 150 MiB ceiling and accepts a configured extension set that includes .ps1 and .psm1 as inert project-file data. The Worker rejects a separate set of actual launcher/executable formats and checks file signatures where implemented.
- ZIP entries named with .ps1 are not in the Worker BLOCKED set. ZIP structural checks still reject configured dangerous launchers, VBA payloads, nested archives, unsafe paths, symlinks and configured archive-limit violations.
- The browser and Worker perform safety/structure checks; neither is a verified ClamAV deployment or a full antivirus verdict.
- The current source-level limit does not prove the live Supabase bucket, database constraint, R2 binding or deployed Worker is configured identically. Verify those independently before publishing a capacity promise.
- The Worker currently has an explicit ALLOWED extension set. It includes many development formats and PowerShell source files, but it is not yet the broad content-neutral policy requested for all audio, video, design and dataset formats. Do not describe every file type as supported.
- Storage downloads must remain attachment-only with X-Content-Type-Options: nosniff; untrusted HTML and scripts must never be served as active website content.

### Acceptance gap

A follow-up implementation is still required to reconcile the Worker extension policy, browser content-family checks, Supabase bucket MIME constraints and SQL constraints for legitimate audio/video/design/dataset formats. It must add positive and negative fixtures for each new family, retain path/ZIP protections, and prove the same authorization gate for individual and bulk downloads. Do not widen the server allow-list without matching validation and tests.

Last source review: 8 December 2026. This is a repository-source reconciliation, not a live account, bucket or deployed-Worker verification.

---

## Production file-transfer authentication gate — 13 December 2026

The marketplace Auth service can intentionally fall back to a browser-local demo session when Supabase cannot be reached. A local/demo identity is **not** a Supabase JWT and must never be treated as permission to use the private R2 Worker or private Supabase Storage.

The file-transfer panel now checks, before rendering upload controls or listing project files, that:

1. Supabase is configured for this deployment;
2. the Supabase SDK client is available;
3. auth.getSession() returns an access token; and
4. the verified remote session user ID matches the user hydrated by the marketplace UI.

If any check fails in a configured deployment, the panel shows an accessible status explaining that secure project files require a verified online session. It does not render upload controls and does not claim that a file was uploaded. Intentionally unconfigured/demo deployments retain their local-only behavior.

This prevents a local sign-in success from being mistaken for a remote project identity. The Worker continues to independently verify the Supabase JWT and project/contract authorization; the browser check is a UX guard, not an authorization boundary.

Regression coverage: tests/file-picker-controls.test.mjs verifies that the remote-session gate runs before upload controls are created and that the visible offline/demo message is present. This static regression test does not replace a real authenticated browser upload.

**Remaining acceptance requirement:** use two real Supabase accounts on the deployed site to test file picker activation, R2 upload, client delivery and third-party denial. Do not use local/demo sessions for this test.


---

## Marketplace file-sharing benchmark — 13 December 2026

Official help pages checked on 13 December 2026. Limits below are the limits stated by those pages at access time; they are competitor-specific and are not GAHONSH capacity promises.

| Product | Official documentation and observed behavior | GAHONSH application |
| --- | --- | --- |
| Upwork | [How to submit work and milestones](https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client) states that deliverables and files sent through Messages may be 1 GB or less. [Share documents, files and more](https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork) describes message attachments and Dropbox sharing. | Keep contract/project-scoped delivery and private access. Offer external cloud links only as an explicit alternative; never silently publish a private storage URL. |
| Fiverr | [Using your inbox effectively](https://help.fiverr.com/hc/en-us/articles/37552118241809-Using-your-inbox-effectively) states that Inbox attachments can be up to 1 GB and recommends a cloud service such as Google Drive for larger files. | Keep in-site attachments for normal deliverables; for files exceeding configured GAHONSH limits, offer a clearly labelled external-link workflow with user-controlled permissions. |
| Freelancer.com | A targeted search of Freelancer.com official support/help pages did not return an authoritative current attachment-size or folder-upload specification. Public project pages are not reliable evidence of platform limits. | Do not copy or assume a limit. Verify official support documentation before publishing a benchmark figure. |

The current GAHONSH source limit remains 150 MiB per file for the R2 Worker route (subject to independent verification of deployed Worker, bucket and database configuration). It must not be described as equivalent to the 1 GB limits stated by Upwork or Fiverr.

The benchmark is about workflow patterns, not competitor UI: project-scoped access, message/order attachments, resumable or external alternatives for oversized files, visible transfer status, and permission-aware delivery. GAHONSH must preserve its own UI and security model.

Sources accessed: 13 December 2026. This benchmark records official help-page statements found in search excerpts; it does not establish any undocumented behavior such as folder upload, version history, or preview support.
