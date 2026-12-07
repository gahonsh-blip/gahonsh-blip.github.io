# Project Folder Upload & One-Click Download

**Date:** 7 December 2026  
**Scope:** Client and hired freelancer project-file exchange on `job-details.html`.

## User problem and confirmed code findings

The previous component in `assets/js/file-transfer.js` had:
- a standard multi-file picker only; it did not have a folder picker (`webkitdirectory`);
- a hard cap of 10 selected files, silently truncating larger selections;
- one Storage object and one metadata row per selected file, uploaded sequentially;
- one Download button per row and no "download everything" action.

This forced both project participants to repeat upload/download actions.

## New interaction

### Freelancer or client: upload an entire folder once
- A new **Choose folder** control uses the browser's directory picker.
- The browser packages the selected folder into one ZIP locally, preserving its relative subfolder paths and filenames.
- The ZIP is passed through the existing client-side safety scan, uploaded as one private Storage object, then checked by the existing authenticated `scan-file-transfer` Edge Function.
- The other participant sees one project archive and can download it once and extract the complete folder locally.
- Normal multi-file selection remains available. Its selection ceiling is now 500 files instead of 10.

### Client or freelancer: download everything once
- A **Download all files** action appears whenever the project has at least one file.
- For two or more items, each file is retrieved through the existing participant-authorized `Files.getDownload` method, checked again in the browser, and packaged into one ZIP download.
- For exactly one item, the original file is downloaded directly (avoids wrapping a ZIP inside another ZIP).
- Duplicate filenames are disambiguated in the generated ZIP.

## Limits and compatibility

These are deliberate safety and existing-bucket limits, not hidden promises:
- Maximum uploaded object: 25 MiB (existing private `job-attachments` bucket limit).
- Folder: maximum 500 files.
- Each folder entry: maximum 25 MiB.
- Expanded folder total: maximum 100 MiB.
- Folder ZIP is created locally using ZIP Store mode (no compression); therefore the resulting archive must fit within 25 MiB. Large folders should be split into smaller folders or uploaded as separate archives.
- Bulk download ZIP supports up to 500 entries and 100 MiB expanded total.
- Browser directory selection requires a browser with `webkitdirectory` support (Chrome/Edge desktop support this).
- The ZIP builder rejects absolute paths, drive paths and `..` traversal. Existing browser/server safety checks still reject executables, unsafe paths, symlinks, encrypted/malformed ZIPs, nested archives and private `.git/` metadata.

## Upwork comparison — factual distinction

Upwork's public documentation describes attaching files in Messages by drag/drop or paperclip, a Files & Links panel for viewing/searching/downloading attachments, and a 1 GB per-file ceiling. It lists unsupported executable/script-launcher extensions. Its public docs also describe Dropbox integration for sharing larger files. The reviewed public documentation does **not** establish that Upwork has a native one-click whole-folder picker or a one-click ZIP of every attachment. GAHONSH's folder packaging and bulk-download controls are therefore a usability enhancement inspired by the attachment-library workflow, not a claim of exact Upwork parity.

References:
- https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- https://support.upwork.com/hc/en-us/articles/17943213453715--Use-messages
- https://support.upwork.com/hc/en-us/articles/211068368-How-to-submit-work-and-milestones-to-your-client

## Supabase impact

No schema, Storage bucket, RLS, Auth, or Edge Function change is required:
- folder is packaged into a single ordinary `.zip` object;
- existing `file_transfers` metadata row remains the source of truth;
- existing private bucket, 25 MiB cap, MIME allow-list, participant authorization and server scan are reused;
- bulk download calls the existing RLS-protected `getDownload` flow for every object.

No Supabase deployment or migration was run for this UI-only feature. This avoids an unnecessary production configuration change.

## Regression tests

- Browser-generated ZIP containing nested PHP files and `.gitignore` is accepted by the existing scanner.
- Existing test coverage continues to block executable payloads, path traversal, encrypted archives, ZIP bombs, malformed ZIPs and private `.git/` metadata.
- The generated ZIP is parsed by the same scanner used for normal upload validation.
- CI must pass before merge. Manual production acceptance still requires a real client and hired-freelancer account.

## Manual production acceptance

1. As the freelancer, choose a folder containing nested folders and normal project source files; confirm one ZIP object appears.
2. As the client, click **Download all files** once; confirm one ZIP download and correct folder tree after extraction.
3. Upload two or more ordinary files separately; confirm the client receives one ZIP via **Download all files**.
4. Repeat in reverse (client uploads, freelancer downloads).
5. Confirm a nonparticipant cannot list/download files and a signed-out session cannot download.
6. Confirm a ZIP containing an executable, path traversal or `.git/` metadata remains blocked.

CI/static tests do not replace these authenticated two-account production checks.
