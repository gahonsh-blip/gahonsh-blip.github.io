# GAHONSH file-transfer benchmark and acceptance policy

**Reviewed:** 11 December 2026 (IST)  
**Repository baseline:** `main` at `16d756b32c6d168d3931694a9944434e854e98e9`  
**Purpose:** Record official competitor workflows and translate them into a safe, architecture-compatible GAHONSH policy. This is a benchmark, not a claim that GAHONSH currently matches competitor capacity.

## Official product references

All sources below were accessed on 11 December 2026. Limits are product-specific and may change; recheck before publishing user-facing capacity promises.

| Product | Official source | Observed workflow / published limit | GAHONSH decision |
|---|---|---|---|
| Upwork Messages | https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages | Attach, search, preview and download files in a message room; supports files up to 1 GB and Dropbox links. File management is in a room-level Files and links panel. | Keep project files searchable/listable independently of chat; offer authenticated cloud-link metadata only when access can be verified. Do not copy the UI. |
| Upwork work submission | https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client | Deliver through contract/milestone submission; up to 1 GB. Sharing in chat elsewhere does not replace the formal Submit work action for fixed-price milestone review. | Keep file upload distinct from formal project/milestone delivery state. A file upload must not silently mark a contract delivered. |
| Upwork Messages help | https://support.upwork.com/hc/en-us/articles/211067768-How-to-use-Upwork-Messages | Paperclip attachments and Dropbox links; file search, image preview and download; deletion rules are time-limited. | Preserve uploader, timestamp, message/project scope and auditable removal semantics. |
| Fiverr Inbox | https://help.fiverr.com/hc/en-us/articles/12792535052561-Using-your-inbox-effectively | Attachments up to 1 GB; larger files may be shared by cloud link. Older attachments can be archived after two years and deleted after three years. | Document retention and availability; do not promise indefinite file retention without a configured policy. |
| Fiverr Inbox (current article) | https://help.fiverr.com/hc/en-us/articles/37030193818257-Using-your-inbox-effectively | Reiterates 1 GB attachment limit and cloud-link alternative for larger files; archived content may require restoration. | Cloud links must be explicitly shared and permission checked; do not expose private storage URLs. |
| Freelancer.com Inbox / Chat / Project Files | https://www.dk.freelancer.com/support/Project/how-do-i-deliver-a-project | Inbox and Chat support attachments and drag/drop; published attachment ceiling is 256 MB. Project page has a separate Files tab with Upload File/Browse workflow. | Separate message attachments from project deliverables while allowing a shared project file library and clear scope. |
| Freelancer.com FAQ | https://www.freelancer.com/faq/view.php | Project files may be submitted via the project Files tab or chat/messages; delivery is tied to the project workflow. | Keep delivery status and file storage as separate but linked records. |

## Current GAHONSH source constraints (not a live configuration guarantee)

- Current browser and Worker source declare a 150 MiB per-file ceiling.
- Folder upload packages regular files into a ZIP, preserving `webkitRelativePath`; current UI text documents 500 files and a 250 MiB expanded-folder ceiling. The generated archive still must fit the per-file 150 MiB ceiling.
- Worker multipart upload uses 8 MiB parts and retries individual part transfers; browser state is persisted to resume a matching file transfer. This does not prove every interrupted-upload scenario passes in production.
- R2 object safety checks are structural/signature checks, not antivirus. Never label them ClamAV or antivirus unless a real scanner endpoint is configured, deployed and health-checked.
- The legacy Supabase Storage fallback has separate bucket and metadata constraints. Verify live bucket size/MIME settings and migration history before describing the R2 ceiling as a universal platform limit.
- Unknown extensions should be inert downloadable data only when the browser, Worker, storage and metadata layers agree. Block executable launchers and verify signatures for known binary formats. `.ps1`/`.psm1` are data only and must never be executed.
- ZIP safeguards remain mandatory: directory entries are not files; preserve entry-count, per-entry, total expansion, compression-ratio, encrypted-entry, symlink and traversal checks.

## GAHONSH acceptance policy

1. **Project library vs chat:** project deliverables belong to a project/contract scope; chat attachments may reference the same authorized object but must not bypass project membership.
2. **Role-aware UI:** owner/admin and eligible proposal/contract participants may upload. Read-only participants may see only authorized clean files. A hidden upload button is not a substitute for a clear permission state.
3. **Safe delivery:** upload does not itself complete a milestone or mark a project delivered. Formal delivery must record a message/manifest and contract/milestone state separately.
4. **Private downloads:** single and bulk downloads must call the same server authorization and clean-verdict checks. Never send storage keys or long-lived signed URLs to unauthorized users.
5. **Content handling:** store untrusted files as inert objects; attachment disposition and `X-Content-Type-Options: nosniff` are required. Do not render uploaded HTML/scripts as active pages.
6. **Progress and recovery:** show per-file progress, pending scan/quarantine, clear errors and resumable state. Prevent duplicate submissions and clean up abandoned multipart sessions.
7. **Transparency:** show file name, byte size, detected type, uploader, timestamp and truthful safety state. Structural checks must be labelled as such, not antivirus.
8. **Capacity:** retain the configured GAHONSH 150 MiB source ceiling until live R2, Supabase bucket, Worker and SQL constraints are verified together. Larger files should use a vetted external link with user-controlled access, not an invented capacity promise.

## Verification status at review time

- Main source inspection confirms both picker controls and their synchronous click handlers are present; static source assertions are not a native browser picker test.
- `job-details-flow.js` mounts the project panel only when the marketplace is ready and a valid project ID exists. Upload permission is role/proposal/contract-state gated.
- The previously used public test ID `demo-job-1` is not a valid production project fixture; it rendered “Project unavailable” and did not mount the panel. This cannot establish a picker failure.
- Production deployment of the asset was previously observed with `file-transfer.js?v=20`; this does not prove authenticated uploads or two-account delivery.
- Outstanding acceptance: valid client + freelancer test accounts and a real authorized project are required for native picker, R2 multipart transfer, scan/quarantine, list, single download, bulk download and both-direction delivery. Do not access customer file contents; use synthetic fixtures only.
- No source code, migration, bucket policy, Worker binding or production customer data was changed by this benchmark document.

## Required test matrix

| Area | Required fixtures / assertions |
|---|---|
| Picker | Actual browser click activation for file and folder buttons; keyboard activation; file input change; cancellation; mobile browser |
| Folder | Nested directories, empty directories, ZIP subfolders, folder entry counting, path normalization |
| Types | PDF, image, audio, video, archive, design, dataset, text, source code, unknown binary, inert `.ps1` |
| Negative | Known executable signatures, mismatched extension/signature, path traversal, symlink, encrypted ZIP, ZIP bomb ratios, oversized file |
| Transfer | Progress, duplicate selection, interrupted multipart retry/resume, abort cleanup, quota and rate limits |
| Access | Owner, eligible freelancer, rejected bidder, unrelated user, signed-out user; same checks for single and bulk download |
| Delivery | Client → freelancer and freelancer → client; delivery record remains distinct from upload |
| UX | Loading, empty, error, quarantine and success states; accessible labels/status announcements; responsive desktop/mobile |

## Release gate

Do not merge a code fix or claim the upload system complete until:
- focused tests and full repository CI pass;
- the production asset and Worker version are read back;
- live Supabase migration history, bucket constraints and RLS are verified;
- actual browser tests use valid authorized test accounts and a real test project;
- unauthorized access is denied for both individual and bulk downloads;
- no antivirus claim is made without a verified deployed scanner.

