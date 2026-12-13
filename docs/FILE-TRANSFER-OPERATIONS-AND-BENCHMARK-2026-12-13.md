# GAHONSH Project File Transfer — Operations & Benchmark

**Reviewed:** 13 December 2026 17:28 IST  
**Main merge:** `e52355b505d6713a3e63608ebf891628f6d8f6cc`  
**Production:** `https://gahonsh-blip.github.io/`

## Current GAHONSH behavior and configured limits

| Area | Current configured behavior |
|---|---|
| R2 individual file | 150 MiB maximum |
| R2 multipart | 8 MiB parts; authenticated Worker flow |
| File selection | Up to 500 selected files |
| Folder upload | Browser packages regular files into a ZIP and preserves relative paths where `webkitRelativePath` is available |
| Generated folder ZIP | 150 MiB upload ceiling; 250 MiB expanded content ceiling; 100 MiB per generated entry |
| ZIP inspection | Up to 50,000 central-directory entries, 8 MiB central directory, 20,000 non-directory files, 100 MiB per entry, 250 MiB expanded total, maximum 100:1 compression ratio |
| ZIP rejection cases | Encrypted entries, symlinks, path traversal, private `.git` metadata, malformed/unsupported structures; ZIP64 and multi-disk archives are unsupported |
| Legacy Supabase Storage | Private `job-attachments` bucket; 25 MiB bucket limit. This is not the R2 limit. |
| Unknown MIME | Stored as `application/octet-stream` and delivered as authenticated attachment data; known executable signatures and blocked extensions remain rejected |
| PowerShell source | `.ps1` and `.psm1` are inert downloadable project data; the platform never executes uploaded files |
| Scan claim | Browser and Worker structural checks only. They are not antivirus. No verified ClamAV scanner is claimed active. |

The limits above are implementation/configuration values, not a promise of unlimited storage or guaranteed throughput. Browser support for directory selection varies; the folder input uses `webkitdirectory` with relative paths where available.

## Security and delivery model

- The project panel waits for an authenticated GAHONSH identity and, on configured deployments, a matching live Supabase session before rendering private controls.
- The R2 Worker validates the caller JWT, creates metadata through the user's Supabase identity, stores bytes in private R2, and requires a clean server structural verdict before download.
- `public.file_transfers` RLS restricts metadata to the uploader, job client, proposal participant, contract parties and admin according to the policy predicates.
- Supabase Storage object access is separately protected by RLS. The legacy storage fallback has a proposal-participant read-policy parity question tracked in [issue #136](https://github.com/gahonsh-blip/gahonsh-blip.github.io/issues/136); do not assume R2 and legacy object authorization paths are identical.
- Individual and bulk download UI paths both check file eligibility and request each file through the authenticated storage/Worker API. Bulk ZIP packaging does not bypass per-file download calls.
- Download responses are attachments with safe response headers; do not expose R2 object keys or long-lived public URLs.
- File names are sanitized, folder paths normalized, uploaded HTML/scripts/binaries are inert data, and ZIP structural protections must not be weakened without regression evidence.

## Confirmed defect and production database remediation

The live `file_transfers_type_allowed` CHECK constraint was narrower than MIME values emitted by `supabase-client.js`. Audio, video, TIFF/HEIC and dataset uploads could pass browser validation and Worker format handling but fail when the Worker inserted `file_transfers` metadata, before multipart bytes were transferred.

- [PR #198](https://github.com/gahonsh-blip/gahonsh-blip.github.io/pull/198) was merged after its Marketplace CI run #1764 completed successfully.
- Merge commit: `e52355b505d6713a3e63608ebf891628f6d8f6cc`.
- Added migration: `20261213110000_expand_file_transfer_metadata_mime_types.sql`.
- Added `scripts/check-file-transfer-mime-parity.mjs` to the full `npm test` chain.
- The live Supabase migration was applied as `expand_file_transfer_metadata_mime_types_20261213`; Supabase returned success and the migration ledger recorded version `20261213115903`.
- A read-only query after application confirmed `file_transfers_type_allowed` contains the audio, video, TIFF/HEIC and dataset MIME values in the migration.
- This fixes the database metadata rejection path. It does **not** prove native picker click behavior or a complete user-to-user transfer.

## Product benchmark (official help pages; accessed 13 Dec 2026)

### Upwork

- [How to share documents, files, and more on Upwork](https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork): Messages supports direct attachments under 1 GB and Dropbox sharing; most file types are accepted, with an explicit blocked launcher list.
- [Use messages](https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages): conversation Files & Links panel supports file search, image previews and deletion within a limited window; download is performed from the originating message.
- [Submit work and milestones](https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client): casual message sharing and formal milestone submission are separate; formal submission starts the review window.

**Appropriate for GAHONSH:** searchable project file history and safe image preview are useful, but final delivery must remain a separate auditable action from ordinary chat attachments.

### Fiverr

- [Using your inbox effectively](https://help.fiverr.com/hc/en-us/articles/37030193818257-Using-your-inbox-effectively): inbox attachments up to 1 GB; cloud storage links are suggested for larger files; the help page describes attachment retention.
- [Freelancer order process](https://help.fiverr.com/hc/en-us/articles/360010639617-A-freelancer-s-guide-to-the-fiverr-order-process): formal order delivery includes uploaded work plus a written delivery description; single-file limit 1 GB and Dropbox alternative for oversized deliverables.

**Appropriate for GAHONSH:** delivery records should include a summary, selected final files and timestamp; external links must be permission-checked and should not replace private platform storage by default.

### Freelancer.com

- [Attaching and sending files](https://www.freelancer.com/support/project/how-do-i-deliver-a-project): Inbox/Chat supports attachments up to 256 MB, drag-and-drop, and a separate project Files tab for uploads.
- [Freelancer FAQ](https://www.freelancer.com/faq/view.php): multiple message attachments and image thumbnails in conversations are described.

**Appropriate for GAHONSH:** separate conversation attachments from project files, preserve a project-level file area, and support multiple attachments with clear per-file status.

Do not copy competitor branding or assume competitor limits apply to GAHONSH.

## Product gaps and acceptance gates

- Private interview messaging in PR #182 does not include message file attachments. The shared project-file panel is a separate feature.
- Current project file panel offers selection, folder upload, listing, metadata, individual download, bulk download and removal. Do not claim revision history, rich review/commenting or external-link integration unless separately implemented and tested.
- A real unauthenticated browser inspection of the public homepage on 13 Dec 2026 found no file-transfer script or project file picker controls on that public route. It exposed only a resume-upload control with a zero-sized bounding rectangle. This does not exercise the authenticated project/dashboard route and cannot diagnose the reported project picker.
- Native “Choose files” / “Choose folder” activation remains unverified in an authenticated browser. Static source tests are not browser E2E evidence.
- No two-account client/freelancer production upload and download acceptance has been completed.
- The legacy Supabase Storage proposal-file read policy may not match the broader `file_transfers_read` metadata policy; see issue #136. Validate before modifying it.
- No verified ClamAV scanner is active based on available evidence.

## Verification and release notes

- PR #198 Marketplace CI run #1764 completed successfully: [workflow run](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/49102523148).
- Main merge commit: `e52355b505d6713a3e63608ebf891628f6d8f6cc`.
- Supabase project `evdpmombgymthzqegqwr` reported `ACTIVE_HEALTHY` before migration application.
- Migration ledger now includes version `20261213115903`, name `expand_file_transfer_metadata_mime_types_20261213`.
- Post-migration SQL verification returned the updated `file_transfers_type_allowed` CHECK definition with the newly supported MIME values.
- The merge commit's Pages deployment and the production dashboard's deployed asset version have not yet been independently verified in this run.
- No customer file contents, passwords, OTPs or secrets were accessed. No Worker bindings or R2 credentials were changed.
