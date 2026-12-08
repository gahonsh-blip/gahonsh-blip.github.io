# ZIP safety scan: why a normal archive was rejected

Date: 8 December 2026

## The report

`gahonsh-play-school (2).zip` was blocked with:
"Safety scan blocked this file — Archive has too many entries or an
invalid/oversized central directory."

## The cause

`assets/js/file-transfer.js` capped a ZIP at **500 entries** and a **2 MiB**
central directory. Both numbers are far below a real project archive: a school
project with `node_modules`, images and build output easily holds thousands of
entries. The same check also counted **folder entries** as files, so 800 folders
plus 120 files tripped a limit meant for files.

The error message was also wrong: one sentence covered three different problems
(too many entries, oversized directory, damaged offsets), so it read like the
file was corrupt when it was simply big.

## The fix

- Entry ceiling raised to **50,000** entries, and the real limit is now on
  **files**: 20,000 per archive.
- Folder entries no longer count toward the file ceiling or the expansion budget.
- Central directory ceiling raised from 2 MiB to **8 MiB**.
- Three separate, actionable messages: too many entries, oversized directory,
  damaged central directory.
- Every existing guard is untouched: 100 MiB per entry, 100:1 compression ratio,
  250 MiB total expansion, encrypted entries, symlinks, path traversal, `.git`
  metadata, unsafe paths.

## Tests

`tests/zip-scan.test.mjs` builds real ZIPs in memory and scans them:

| archive | entries | expected |
|---|---|---|
| normal | 2 files | clean |
| many-files | 3,000 files | clean |
| many-folders | 900 folders + 120 files | clean |
| bomb | 21,000 files | blocked, "20,000 files" |

Result: 4 passed, 0 failed.

## Still blocked on purpose

- Archives containing `.git` (private repository metadata)
- Encrypted entries and symlinks
- Any single entry over 100 MiB
- Archives expanding beyond 250 MiB, or a compression ratio above 100:1
