# Large ZIP directory-entry parity — 12 December 2026

## Finding

The browser's range-based large-ZIP scanner (scanLargeZip) applied the 100 MiB per-entry size and 100:1 compression-ratio checks to directory records. The standard browser ZIP parser and Cloudflare Worker already distinguish directory records from file entries. This inconsistency could reject an otherwise valid archive when a directory record carried non-zero size metadata.

## Change

- Apply per-file size and compression-ratio checks only when the entry is not a directory.
- Keep directory records subject to archive-level structural checks: central-directory bounds, entry count, encryption, supported compression method, ZIP64, safe paths and symlink checks.
- Keep expanded-size accounting and file counts limited to actual files.
- Add a regression assertion for the range-based large-ZIP scanner.

This is a structural ZIP validation correction, not antivirus scanning. No upload content is executed. No storage policy, RLS, migration, Worker binding, secret, or production setting is changed.

## Verification and release gate

The focused change is submitted in PR for Marketplace CI. A successful CI run does not prove native browser picker behavior or authenticated end-to-end file exchange. Desktop/mobile native picker selection, real R2 multipart transfer, two-account client delivery, and unauthorized download denial remain separate acceptance gates.

## Product benchmark

The maintained benchmark is [FILE-TRANSFER-BENCHMARK-2026-12-11.md](./FILE-TRANSFER-BENCHMARK-2026-12-11.md). Competitor limits are workflow-specific and are not adopted as GAHONSH capacity commitments.
