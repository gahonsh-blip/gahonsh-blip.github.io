# Folder picker activation defect — 2026-12-08

## Finding

In `assets/js/file-transfer.js`, the ordinary file picker is visually hidden with the clipped one-pixel `.gft-input` technique, but the folder picker had a separate rule `.gft-folder-input { display:none; }`. Its visible control is a `label[for]` associated with that hidden input. Browsers do not activate a file input through its associated label when the input is `display:none`; this leaves **Choose folder** inert even though the change handler and folder packaging code exist.

The fix uses the same visually-hidden-but-present pattern as the working file input, and adds a visible focus outline to the adjacent label for keyboard users. The project-details, dashboard and chat scanner loader cache keys are bumped so an old cached bundle does not preserve the defect.

## Scope and limits

This establishes a concrete source-level cause for the folder picker. It does **not** establish that both controls were failing in every production browser. The ordinary file picker uses the clipped input pattern and its associated label, which is the expected working pattern. A live browser reproduction of the user's report was not possible in this run; no authenticated customer account was used.

## Regression coverage

`scripts/check-file-transfer-safety.mjs` now asserts that the folder input is visually hidden without `display:none` and that keyboard focus is visibly indicated on the label. `scripts/check-zip-mime-compat.mjs` asserts the updated job and dashboard cache versions.

## Security

No storage, Worker, RLS, migration, MIME allow-list, archive scanner, or secrets were changed. Folder upload continues to use the existing archive preparation and safety checks. The client-side archive generation and Worker limits remain as configured.

## Product workflow benchmark (accessed 2026-12-08)

- Upwork Messages supports attachments up to 1 GB, file search/preview/download, and Dropbox links: https://support.upwork.com/hc/en-us/articles/211067768-How-to-use-Upwork-Messages
- Upwork work submission distinguishes sending a message attachment from formally submitting milestone work: https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client
- Fiverr Inbox supports up to 1 GB and recommends permission-limited cloud links for larger files; it documents attachment archiving/deletion lifecycle: https://help.fiverr.com/hc/en-us/articles/12792535052561-Using-your-inbox-effectively
- Freelancer.com documents Inbox/chat attachments (256 MB) and project Files-tab upload/delivery: https://www.freelancer.com/support/freelancer/Project/how-do-i-deliver-a-project and https://www.freelancer.com/faq/view.php

Appropriate GAHONSH practices: keep project-scoped file history and explicit client delivery separate from chat attachments; provide per-file metadata and eligibility-gated downloads; use private external links only as a controlled fallback with least-privilege permissions and clear expiry/ownership guidance. Competitor size limits are not adopted as GAHONSH limits.
