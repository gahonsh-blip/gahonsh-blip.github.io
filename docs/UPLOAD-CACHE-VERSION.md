# Upload blocks were a stale cache, not the current code

Date: 8 December 2026

## Symptom

After the .git block was removed, the owner still saw:
  Archive contains private Git repository metadata (.git)
  Archive contains a prohibited executable, script launcher or VBA macro: package-delivery.ps1

## Cause

job-details.html and marketplace-dashboard.html load the uploader as
assets/js/file-transfer.js?v=15. The query string is a fixed cache key, so
every browser kept running the old v=15 build even after the file changed.
The old build still had the .git rule and a ps1 entry in its launcher set.

## Fix

Bumped to ?v=16 in both pages. Any future change to file-transfer.js must bump
this number again, otherwise the same silent stale-cache problem returns.
