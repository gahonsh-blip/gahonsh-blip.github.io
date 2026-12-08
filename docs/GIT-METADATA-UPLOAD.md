# Why project ZIPs with .git were rejected

Date: 8 December 2026

## What the owner hit

1. gahonsh-play-school-project-files.zip - "Archive contains private Git repository metadata (.git)"
2. same file and GAHONSH-PRESCHOOL-COMPLETE-PROJECT.zip - "Archive contains a prohibited executable, script launcher or VBA macro: package-delivery.ps1"

## Finding 1: the .git rule was ours and it was wrong

.git inside an archive is repository metadata, not an executable. The uploader never runs an uploaded file, so the rule protected nothing while blocking ordinary project archives. Removed from assets/js/file-transfer.js (both scanners) and cloudflare/file-transfer-worker/worker.js.

Every real guard stays: encrypted entries, symlinks, path traversal, ZIP bombs (100:1, 250 MiB), 100 MiB per entry, 20,000 files, damaged central directories.

## Finding 2: the .ps1 message does not exist in this repository

Searched the repo and the live site for "prohibited executable, script launcher or VBA macro": 0 matches. DANGEROUS_EXT and ZIP_DANGEROUS_EXT are empty sets and ps1 is on the worker allow-list. The page that showed it is running a build that is not this repo.
