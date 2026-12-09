# File-transfer product benchmark and GAHONSH acceptance notes

**Reviewed:** 9 December 2026  
**Sources accessed:** 9 December 2026 (official help/support pages linked below)  
**Scope:** Messaging attachments, project/order delivery, file history, collaboration, size limits and external-link workflows. This is a product benchmark, not a claim that GAHONSH currently supports the same capacities.

## Official product comparison

| Product / workflow | Officially documented behavior | Implication for GAHONSH |
| --- | --- | --- |
| Upwork Messages | Attach files up to 1 GB or connect Dropbox; the Files & Links panel supports search and image preview. The cited help article is internally inconsistent about whether files can be downloaded/deleted from that panel versus only from the original message, so those actions are not treated as confirmed panel capabilities. | Keep conversation attachments discoverable from a per-project file index. Provide clear, tested access and deletion controls rather than copying an ambiguous workflow. |
| Upwork work delivery | Submit work through the active contract's Deliver work flow to start the milestone review period; files may be shared in Messages or Dropbox, but message sharing alone does not submit milestone work. Direct files are up to 1 GB. | Separate casual project sharing from formal deliverable submission and delivery status. |
| Fiverr Inbox | Attachments up to 1 GB; larger files can be shared by a cloud-service link, with the sender responsible for ensuring access is restricted to the intended recipient. Old attachments may be archived after two years and deleted after three years. | External links should be opt-in, clearly marked, and accompanied by an access-permission warning. Publish retention and restore behavior. |
| Fiverr order delivery | Upload Work flow supports a single file up to 1 GB. Delivery message should summarize included work and important notes. | Show a delivery manifest and a human-readable handoff note; enforce per-file limits rather than implying unlimited aggregate capacity. |
| Fiverr order collaboration | Active-order collaboration supports image, audio and video comments, including timestamps; its help article documents uploads up to 5 GB for this collaboration flow and invited third-party reviewers. | Treat review comments/annotations as a distinct collaboration feature, not as an authorization bypass. Third-party access must be explicit and scoped. |
| Freelancer.com Inbox / Chat | Official support article documents a 256 MB maximum attachment in Inbox and Chat, with attach and drag/drop workflows. | Keep channel-specific size limits explicit; don't assume one global marketplace limit. |
| Freelancer.com project Files tab | Project page offers Upload File / Browse and accepts selected files; the FAQ says work may be submitted through project Files or chat/messages. | A project-level shared-file area is a useful primary record, alongside chat attachments. |
| Freelancer.com portfolio | Official portfolio guidance documents format-specific limits: images 10 MB, articles/code 20 MB, video 100 MB, audio 20 MB. | Different contexts can legitimately have different limits; GAHONSH should publish limits by workflow and storage route. |

## Source register

1. Upwork, **Use messages**: https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages
2. Upwork, **How to share documents, files, and more**: https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
3. Upwork, **How to submit work and milestones to your client**: https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client
4. Fiverr, **Using your inbox effectively**: https://help.fiverr.com/hc/en-us/articles/12792535052561-Using-your-inbox-effectively
5. Fiverr, **A freelancer's guide to the order process**: https://help.fiverr.com/hc/en-us/articles/360010639617-A-freelancer-s-guide-to-the-Fiverr-order-process
6. Fiverr, **Collaboration tool: Communicating on an active order**: https://help.fiverr.com/hc/en-us/articles/12793168876177-Collaboration-tool-Communicating-on-an-active-order
7. Freelancer.com, **How do I deliver a project?**: https://www.br.freelancer.com/support/freelancer/Project/how-do-i-deliver-a-project
8. Freelancer.com, **Adding a portfolio**: https://www.freelancer.com/support/freelancer/profile/how-to-add-a-portfolio
9. Freelancer.com, **Frequently Asked Questions**: https://www.freelancer.com/faq/view.php

Limits and workflows above are those stated by the cited official pages at the access date. Product policies can vary by context, device, account and region; re-check before using these figures in customer-facing comparisons.

## GAHONSH implementation recommendations

- Keep chat attachments, project shared files and formal contract delivery as separate actions with clear status and ownership.
- Retain an auditable file list with uploader, timestamp, original name, size, detected media type, project/contract scope and scan state.
- Offer multiple-file and folder selection where the browser supports it; preserve relative paths in a generated archive and make the archive step visible.
- Current repository Worker source declares a 150 MiB R2 object ceiling, an 8 MiB client `partBytes` value, a 10 MiB maximum accepted part request, 500 selected files for folder packaging, a 100 MiB per-entry folder-packaging limit and a 250 MiB expanded-folder ceiling. Clients should split using the returned 8 MiB `partBytes` value (for example, a 25 MiB file uses four parts); the 10 MiB value is only the server-side per-request ceiling. The legacy Supabase fallback rejects files over 25 MiB. These are source-level observations, not live configuration guarantees.
- Do not advertise the competitors' 1 GB or 5 GB limits for GAHONSH. If the configured transfer path cannot accept a file, show the exact configured limit and provide an optional external-link workflow with least-privilege sharing guidance.
- Keep all objects private and serve untrusted content as attachments with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`; never render uploaded HTML, scripts or binaries as active site content.
- Use the same server-side eligibility and participant authorization predicate for individual and bulk downloads. Do not expose storage paths or durable public URLs.
- A structural ZIP inspection is not antivirus. Unknown, pending or scanner-error objects must remain quarantined and unavailable for download.
- Add browser tests for the real file and folder picker controls, nested directory preservation, keyboard activation, mobile layout, upload progress/failure, and cross-account client/freelancer delivery.

## Current GAHONSH gaps confirmed by source review

- The browser's `EXT_FAMILY` is a positive format-family allow-list; unknown extensions fail before transfer. It currently includes several launcher-like source labels (`.sh`, `.bat`, `.cmd`, `.vbs`, etc.) as text, while the Worker has a separate blocked-extension list. This creates UI/Worker policy drift.
- The Worker also has an `ALLOWED` set, so common audio/video/design/dataset extensions are not yet broadly supported. Its `BLOCKED` set includes executable/launcher and installer/container formats. The browser and Worker must be reconciled before widening either policy.
- `.ps1` and `.psm1` are accepted as inert text by the Worker and are not executed by the service. The Worker rejects configured launcher types; keep the policy distinction explicit.
- The legacy Supabase Storage path has a 25 MiB guard and MIME map that does not enumerate the requested broad media/design/data families. R2 is the 150 MiB path.
- Existing ZIP protections must remain: central-directory/entry ceilings, per-entry and aggregate expansion limits, compression-ratio checks, encrypted-entry rejection, symlink rejection, path-traversal rejection, nested archive handling and macro checks.
- The folder picker is wired to a visually-hidden input via a label. Source inspection alone does not prove a real browser click works; browser/account reproduction remains required.
- The current browser and Worker download flows must be exercised together for single and bulk download. A source assertion is not proof of a two-account authorization test.

## Validation status at review

- Source review: completed for `assets/js/file-transfer.js`, `cloudflare/file-transfer-worker/worker.js`, `supabase-client.js`, `docs/FILE-SAFETY.md` and `scripts/check-r2-file-transfer.mjs`.
- Official benchmark research: completed using the source register above.
- Real browser file-picker E2E: not run in this environment.
- Authenticated two-account upload/delivery and unauthorized-download tests: not run.
- Live R2 bucket, deployed Worker and Supabase bucket configuration: not changed or claimed verified.
- No production migration, policy, secret or customer file was accessed or modified for this documentation update.
