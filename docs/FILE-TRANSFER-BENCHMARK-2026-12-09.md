# File-transfer marketplace benchmark addendum

**Research checked:** 9 December 2026  
**Scope:** Official product help pages for attachments, project delivery, file history, previews, downloads and external-link fallbacks. Product limits are feature-specific and may change; do not treat them as GAHONSH capacity targets.

## Current official observations

| Product area | Officially documented behavior | GAHONSH design implication |
|---|---|---|
| Upwork Messages | Attachments up to 1 GB; Dropbox link flow; conversation-level Files & Links panel supports search, image preview, download and message deletion within a one-hour window. | Keep a project/contract-scoped file history, search and safe image preview. Treat cloud links as references with explicit recipient-permission warnings. |
| Upwork work submission | Fixed-price milestone delivery is a separate Submit work action; sharing a file in Messages alone does not start the milestone review window. Files up to 1 GB are supported. | Separate ordinary collaboration attachments from formal contract/milestone delivery and retain a delivery audit record. |
| Fiverr Inbox | Attachments up to 1 GB; larger files can be shared by cloud link with recipient-only access. Attachments may be archived after two years and deleted after three years. | Give clear link-sharing guidance for files above the configured limit; document retention before introducing automatic archival/deletion. |
| Fiverr order delivery | Upload Work attaches delivery files; each file is limited to 1 GB; Dropbox is listed as an alternative for oversized delivery. | Keep delivery attached to the order/contract and record the delivery note plus exact file set. |
| Freelancer.com project delivery | Project Files tab supports upload; Inbox/Chat supports attachments and drag/drop; official localized support page states 256 MB for Inbox/Chat. Portfolio upload limits vary by media type (image 10 MB, code/article 20 MB, video 100 MB, audio 20 MB). | Prefer the project/contract file area as canonical delivery; do not generalize portfolio limits to project transfers. |

## Source register

All pages below were checked on **9 December 2026**:

1. Upwork Messages — https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages
2. Upwork safe file sharing — https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
3. Upwork milestone submission — https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client
4. Fiverr Inbox — https://help.fiverr.com/hc/en-us/articles/12792535052561-Using-your-inbox-effectively
5. Fiverr order process/delivery — https://help.fiverr.com/hc/en-us/articles/360010639617-A-freelancer-s-guide-to-the-Fiverr-order-process
6. Freelancer.com project delivery — https://www.tr.freelancer.com/support/freelancer/Project/how-do-i-deliver-a-project
7. Freelancer.com portfolio upload limits — https://www.freelancer.com/support/Profile/how-to-add-a-portfolio?w=f

## GAHONSH capacity and safety decisions

- The Worker source currently configures a **150 MiB per-file limit**, 8 MiB multipart chunks, 500 selection ceiling in the browser, and bounded ZIP inspection. These are GAHONSH limits, not competitor limits.
- Do not raise limits merely to match the 1 GB competitor figure. Validate storage, transfer, CPU, timeout, quota and recovery behavior first.
- Folder upload currently packages regular files into a ZIP in-browser and keeps archive deliverables as separate upload candidates. The browser folder picker uses `webkitdirectory`; this is browser-dependent and needs real desktop/mobile browser tests.
- Treat uploaded HTML, scripts, binaries and unknown formats as inert private objects. Download as attachment with `X-Content-Type-Options: nosniff`; never execute or render uploaded active content from the project origin.
- Structural ZIP checks (path traversal, symlinks, encrypted entries, entry count, per-entry expansion, total expansion and compression ratio) are not antivirus. No ClamAV verdict should be claimed until a real scanner, Queue consumer, retry/recovery path and production binding are deployed and verified.
- Unknown extensions should not silently become trusted. Keep them private/quarantined pending an explicit safe handling decision; avoid a narrow extension allow-list as the only definition of legitimate project data.
- Individual and bulk download paths must use the same server-side eligibility and participant authorization rules. Do not expose R2 keys or reusable signed URLs.

## Audit note

Static picker tests only prove source patterns are present; they do not prove a native chooser opens or that an overlay does not intercept pointer events. Browser-based tests must exercise the real Upload files and Upload folder buttons, actual file selection, nested relative paths, cancellation, keyboard focus and mobile behavior. No such real-account browser test is claimed by this addendum.
