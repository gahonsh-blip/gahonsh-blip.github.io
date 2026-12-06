# GAHONSH Project File Exchange — Security Benchmark & Incident Report

**Date:** 6 December 2026  
**Scope:** Client ↔ freelancer Project Files upload/download  
**Evidence:** User's production screenshot, frontend validator/scanner, Supabase Edge Function, live Storage bucket configuration, GitHub Actions CI and GitHub Pages deployment.

## Release status — 6 December 2026

- PR #85 merged into main; merge commit: 817cfea8daddfb16e4b3e14d3783049e2e00fdcc.
- GitHub Pages deployment workflow: completed successfully.
- Marketplace CI: lint, build and complete test suite passed.
- File safety regression suite: 12/12 passed; ZIP MIME/source compatibility suite: 10/10 passed.
- Supabase scan-file-transfer Edge Function deployed as version 4 with verify_jwt enabled.
- Live Supabase project remains ACTIVE_HEALTHY. No database migration was required; private bucket and RLS configuration were left unchanged.
- Remaining acceptance item: user must repeat the real .gitignore and gahonsh-play-school-theme.zip uploads in the signed-in browser, then verify client/freelancer visibility and nonparticipant denial. No authenticated two-account browser E2E was performed by this run.

## Executive finding

The screenshot shows two distinct rejections:

1. .gitignore — the UI says the marketplace does not accept its file type.
2. gahonsh-play-school-theme.zip — the browser safety scan rejects it because the archive contains functions.php, header.php and footer.php.

These are browser pre-upload validation failures, not Supabase quota, network, RLS or MIME-policy failures.

### Confirmed root causes

- The extension resolver treats a leading-dot file such as .gitignore as extension "gitignore". That extension was missing from the accepted text-file map.
- The browser ZIP scanner had a second, stricter deny-list that included PHP, Python, Ruby, Perl, CGI, JSP and ASPX. These are source-code formats, not OS executable launchers. The server Edge Function did not have this extra source-code deny-list, so browser and server policy had drifted.
- Existing regression tests only used HTML/CSS/JS archive entries. They did not model a real PHP website theme, so the false positive escaped CI.
- The screenshot's per-file diagnostics now identify the exact dotfile allow-list failure and archive members causing rejection.

## Policy applied by this fix

### Allow as inert source/documentation
- Common web/application source: HTML, CSS, JS, TypeScript, PHP, Python, Ruby, Go, Rust, Java source, C/C++, C#, SQL.
- Project text/config files: TXT, Markdown, JSON, XML, YAML, TOML, INI, .gitignore and common lock/config files.
- PHP/Python/Ruby/Perl/CGI/JSP/ASPX source files inside ZIPs are accepted as source deliverables. A ZIP is downloaded as an attachment; the marketplace does not execute its contents.

### Continue to block
- OS executables and launchers: EXE, MSI, COM, SCR, PIF, CPL, DLL, SYS, BAT, CMD, VBS/VBE, JSE, WSF/WSH, HTA, LNK, REG, MSC, PowerShell and shell launchers.
- Compiled Java .class files and VBA macro payloads.
- Executable file signatures, EICAR test signature and active PDF markers.
- Malformed, encrypted, multi-disk and ZIP64 archives (the current free scanner does not parse ZIP64).
- Nested archives pending a separate scan.
- Path traversal, symbolic links, excessive entry count, oversized entries, aggregate expansion beyond 100 MB and compression ratios above 100:1.
- A .git/ folder inside a ZIP, to prevent accidental exposure of private repository metadata. A plain .gitignore file remains allowed.
- Unknown extensions remain rejected by default. Sensitive dotfiles such as .env are not added to the allow-list.

## Upwork benchmark (publicly documented)

Official references:
- File sharing, supported/unsupported file types and 1 GB attachment cap: https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- Upwork Security & Privacy: HTTPS/HSTS, MFA, machine-learning protection and virus/malware scanning of messages and attachments before download: https://www.upwork.com/trust-and-safety/security/
- Upwork attachment safety guidance: treat attachments other than TXT as potentially malicious; do not enable macros; use antivirus scanning: https://support.upwork.com/hc/en-us/articles/211067668-How-to-stay-safe-on-Upwork

| Capability | Upwork public statement | GAHONSH verified design |
|---|---|---|
| Attachment size | Up to 1 GB in Messages | 25 MiB per file |
| File type policy | Most types; explicit executable/launcher deny-list | Explicit frontend allow-list + private bucket MIME allow-list |
| Malware protection | Messages and attachments scanned before download; ML protection for malicious behavior | Browser heuristic scan + server-side structural scan; no full AV engine |
| Private access | Platform security controls described publicly | Private Supabase bucket + participant/uploader/admin checks in Storage RLS |
| Transport | HTTPS and HSTS | HTTPS for hosted site/API; confirm deployment headers separately |
| Account security | MFA and enterprise SSO documented | Supabase auth/JWT and app-level authorization; MFA enforcement not verified in this audit |
| User safety guidance | Warns users about attachments/macros and recommends antivirus | UI safety notice and per-file scan result; strengthen warning that heuristic scan is not AV |

**Important:** Upwork does not publish its exact scanning engine, signature set, archive decompression pipeline or internal incident-response playbooks on the cited public pages. This comparison does not claim knowledge of those internals.

## Comparative control maturity score

This is an internal, evidence-based scorecard, not an official vendor rating, independent penetration test or certification. Scores reward publicly documented/verified controls and penalize unknown or missing controls.

| Control area | Weight | Upwork public evidence | GAHONSH verified |
|---|---:|---:|---:|
| Access isolation & authorization | 20 | 17 | 18 |
| File type/MIME validation | 15 | 14 | 13 |
| Malware scanning | 20 | 18 | 7 |
| Archive/path/zip-bomb hardening | 15 | 8 (internal details not public) | 14 |
| Transport protection | 10 | 10 | 9 |
| Account authentication controls | 10 | 10 | 7 |
| User diagnostics & safety transparency | 10 | 8 | 8 |
| **Total** | **100** | **85/100** | **76/100** |

### Score interpretation
- **Upwork 85/100:** strong publicly documented attachment protection and account/transport controls. Archive-scanning details are not public, so this score is based on disclosed controls rather than presumed internals.
- **GAHONSH 76/100:** good private access and archive-structure protections, but a material gap remains: no full antivirus/malware engine or content-aware decompression analysis. Authenticated two-account live E2E and MFA enforcement are not yet verified.

### GAHONSH priority roadmap
1. **P0 — Fix false positives:** accept .gitignore and PHP-based website source archives while retaining executable, macro, path-traversal and ZIP-bomb blocks. (This PR.)
2. **P1 — Add real malware scanning:** evaluate a self-hosted ClamAV worker only if it can run within a sustainable free hosting/compute budget. Do not claim this is active until deployed and tested. No paid API/credits without approval.
3. **P1 — Scan archive contents:** safe decompression in an isolated worker, enforce limits before extraction, scan each extracted member, never execute content.
4. **P1 — Download hardening:** ensure private files are always downloaded as attachments with safe content disposition and X-Content-Type-Options: nosniff; verify actual HTTP responses.
5. **P2 — Admin quarantine/review:** show scan engine, verdict, timestamp, reason, retry/review and audit trail; do not allow clients to override a server verdict.
6. **P2 — Auth assurance:** verify MFA policy and session revocation for accounts with project-file access.
7. **P2 — Live E2E:** test client upload → freelancer download → freelancer upload → client download, plus nonparticipant denial and post-signout denial.

## Supabase configuration verified

Live query result for storage.buckets:
- Bucket: job-attachments
- Public: false
- Object size limit: 26,214,400 bytes (25 MiB)
- Allowed MIME types include text/plain, application/zip and application/x-zip-compressed.

No database migration or bucket policy relaxation is required for the two reported false positives. The follow-up also adds a .git/ path rejection in the Edge Function for parity. Deploying that Edge Function is a code deployment, not a schema migration. The private bucket, RLS policies, size limit and MIME allow-list remain unchanged.

## Test plan and acceptance evidence

Regression suite additions:
- Website ZIP containing PHP files and .gitignore → clean.
- Standalone .gitignore → clean.
- ZIP containing .git/config → suspicious.
- Existing executable, traversal, encrypted archive, ZIP bomb and malformed ZIP cases → still blocked.

Required manual production checks after deployment:
1. Upload .gitignore alone.
2. Upload the exact gahonsh-play-school-theme.zip from the screenshot.
3. Confirm uploaded items are visible to both authorized project participants.
4. Confirm an unrelated signed-in account cannot list or download those files.
5. Sign out and confirm file download is denied.
6. Download the ZIP and inspect the bytes; do not execute the files on the production server.
7. Confirm a ZIP containing payload.exe or .git/config is still rejected.

A passing static test or successful deployment does not replace these authenticated live tests.

## Supabase / Upwork references

- Upwork file sharing: https://support.upwork.com/hc/en-us/articles/360049608113-How-to-share-documents-files-and-more-on-Upwork
- Upwork Security & Privacy: https://www.upwork.com/trust-and-safety/security/
- Upwork attachment safety: https://support.upwork.com/hc/en-us/articles/211067668-How-to-stay-safe-on-Upwork
- Supabase Storage access control: https://supabase.com/docs/guides/storage/security/access-control
- Supabase private/public bucket model: https://supabase.com/docs/guides/storage/buckets/fundamentals
- Supabase upload limits: https://supabase.com/docs/guides/storage/uploads/file-limits
