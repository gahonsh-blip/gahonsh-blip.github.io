# Project file uploader — audit and fixes

Date: 8 December 2026
File audited: `assets/js/file-transfer.js` (984 lines), plus `GahonshDB.Files` in
`marketplace-local.js`.

## Why "all files were not uploading"

The uploader is a sequential loop: validate → safety scan → upload, one file at
a time. Three things in that path could stop a batch part-way and leave the
control dead:

1. **Stuck busy flag (real bug, fixed).** `busy = true` was set before the loop
   and `busy = false` after it, with no `try/finally`. Any exception thrown
   outside the per-file `try` (for example in `validate` or `scanFile`) skipped
   the reset, so `if (busy) return;` ignored every later selection for the rest
   of the page's life. The page looked like it had simply stopped uploading.
2. **Duplicate re-sends (real bug, fixed).** A retry after a partial failure
   re-sent the files that had already gone up, so the list grew and the storage
   quota was spent twice for the same bytes.
3. **Silent limits.** 150 MiB per file and 500 files per selection, plus the
   bucket's 15-type MIME allowlist. Files over a limit are skipped one by one;
   if several are over, the batch looks like it "did not upload" when it was
   actually refusing those specific files.

## What changed

- `try/finally` around the upload loop: the busy flag always clears.
- **Duplicate guard**, on by default, with a checkbox to turn it off. A file is
  skipped when the same name and size is already on the project, or when the
  same file was picked twice in one selection. Skipped files are listed in
  amber under the status line with the reason, so nothing vanishes silently.
- **Remove all files** button next to Download all. It only appears when there
  are two or more removable files, and it asks for the typed phrase `REMOVE ALL`
  before deleting anything. Per-file **Remove** stays as it was, so a single
  file is still one click.
- `dedupePicks()` exported as a pure helper and covered by
  `tests/upload-dedupe.test.mjs` (7 cases: already uploaded, same name
  different size, toggle off, picked twice, case-insensitive name, distinct
  files).

## Deliberately not changed

- The 150 MiB / 500 file / MIME allowlist limits stay. They are a security
  boundary (storage bucket rules mirror them), not a bug.
- Uploads stay sequential. Parallel uploads would be faster but would also
  multiply the browser-side safety scan work that currently runs per file.

## Known limits after this change

- Bulk remove is a loop of single deletes; it reports how many failed and keeps
  going, but it cannot roll back the ones already deleted.
- Duplicate detection is name + size, not a content hash. Two genuinely
  different files with the same name and size would be treated as duplicates
  while the toggle is on; turn it off for that case.
