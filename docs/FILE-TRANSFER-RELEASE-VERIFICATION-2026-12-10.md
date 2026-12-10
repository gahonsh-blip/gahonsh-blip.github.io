# File-transfer release verification — 10 December 2026

## Release evidence

- Repository: `gahonsh-blip/gahonsh-blip.github.io`
- Change: PR #156, browser/Worker blocked-extension policy parity.
- Merge commit: `d66fc46d1a7a66bb6747453f452441e001dcafa8`
- Post-merge Marketplace CI: run [48445634088](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48445634088), job **Lint, build and test**, completed successfully.
- Post-merge GitHub Pages workflow: run [48445634242](https://github.com/gahonsh-blip/gahonsh-blip.github.io/actions/runs/48445634242), job **deploy**, completed successfully.
- The two workflows are associated with the merge commit and both report conclusion `success`.

## What this proves — and does not prove

The source change is merged and the repository CI and Pages deployment workflows completed successfully. The repository's file-picker regression test checks source-level event-handler wiring, `button.type = 'button'`, `input.click()`, folder input attributes, and browser/Worker blocked-extension parity.

That test does **not** instantiate a browser DOM, dispatch real pointer/keyboard events, open a native file chooser, or select files. Therefore it is not an end-to-end reproduction of the original "Upload files" / "Upload folder" incident. No authenticated client/freelancer session or controlled R2 transfer was exercised in this verification.

A direct live-site retrieval was not available in the verification environment. A successful Pages workflow is deployment evidence, not proof that the live page loaded the expected asset version in a user's browser.

## Current transfer constraints and scanner truth

The current Worker source configures:
- Maximum individual file: 150 MiB.
- Multipart part size: 8 MiB; maximum part size: 10 MiB.
- ZIP central-directory entries: 50,000 maximum.
- ZIP central-directory bytes: 8 MiB maximum.
- Expanded archive size: 250 MiB maximum.
- A blocked-extension set and a separate supported-extension set; unknown extensions are not currently an unrestricted pass-through.

The UI folder picker hint currently states a 150 MiB archive limit, 500 files and 250 MiB expanded. The Worker has an additional archive entry ceiling, so keep client-side folder count and archive limits aligned and explicitly tested before raising any limit.

The existing production scanner is the legacy structural-safety engine. It is **not antivirus**. ClamAV gateway/queue deployment and its required migration are not confirmed; do not call files virus-free or apply the quarantine migration until the documented prerequisites are met. See [FILE-TRANSFER-SAFETY.md](./FILE-TRANSFER-SAFETY.md).

## Remaining acceptance tests

1. Desktop Chromium: click both controls; verify native file/folder chooser opens; select a single file, multiple files, and nested folder.
2. Keyboard: Tab to each control, activate with Enter/Space, verify visible focus and chooser activation.
3. Mobile Safari/Chrome: verify folder-selection fallback behavior where directory chooser support differs.
4. Folder packaging: preserve relative paths, skip directory entries as files, and test empty folders, duplicate names, Unicode names, and the 500-file boundary.
5. Upload: authenticated freelancer uploads safe synthetic fixtures; verify progress, interruption/resume, duplicate prevention, 150 MiB boundary, and clear failure state.
6. Delivery/download: correct contract client can list/download; unrelated user cannot. Individual and bulk downloads must enforce identical authorization and scan eligibility.
7. ZIP safety: traversal, symlink, encrypted, malformed, high-ratio, excessive-entry and expanded-size fixtures remain blocked. Structural ZIP checks must not be reported as antivirus.
8. Verify deployed Worker version/bindings and Supabase policies without exposing credentials or reading customer file contents.

## Decision

**Repository release checks: PASS. Browser and authenticated transfer acceptance: NOT RUN.** Keep the original file-transfer incident open until the above real-browser and two-account tests have evidence. Do not change R2, Supabase migrations, Worker secrets, or production bindings based only on source-level checks.

## GitHub Pages deployment reference

GitHub documents that a Pages workflow builds and deploys the published site, and that publication can take several minutes: [Creating a GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site).
