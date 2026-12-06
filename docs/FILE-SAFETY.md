# File Safety and Virus Scanning

GAHONSH accepts ordinary project deliverables and website source-code archives while keeping project files private. The upload flow uses a browser pre-check and a **server-side structural scan** before a new file can be downloaded.

## ZIP MIME compatibility

Windows Chrome/Edge commonly report `.zip` uploads as `application/x-zip-compressed`, while the registered/common canonical type is `application/zip`. The private Storage bucket accepts both MIME labels to avoid rejecting older cached browser bundles. Current frontend code explicitly normalizes `.zip` uploads to `application/zip`. The MIME label is not treated as a malware verdict; archive structure checks still run.

## Accepted source-code ZIPs

A ZIP containing normal website source files such as `.html`, `.htm`, `.css`, `.js`, `.mjs`, `.php`, `.py`, `.rb`, `.json`, images, `.gitignore` and documentation is not rejected merely because those files are present. PHP/Python/Ruby source is inert inside a ZIP download; actual executable/launcher types and compiled Java `.class` files remain blocked. `.gitignore` is accepted as a known safe dotfile, while `.git/` repository metadata is blocked to avoid accidentally sharing repository internals. This is required for website development hand-offs.

## Browser pre-check

The browser checks file signatures, EICAR test signature, common executable signatures and active PDF markers. For ZIP/Office archives it validates the central directory and rejects:

- executable and script-launcher extensions (EXE, MSI, BAT, CMD, VBS, PowerShell, etc.);
- VBA macro payloads;
- encrypted, multi-disk and ZIP64 archives (not supported by this scanner);
- malformed central directories, symbolic links and path traversal;
- more than 500 entries, any entry over 25 MB, aggregate expanded size over 100 MB, or compression ratio over 100:1;
- nested archives, which require separate review.

## Server-side gate

After a file is uploaded to the private `job-attachments` bucket and its `file_transfers` row is created with `scan_status = pending`, the client invokes the authenticated `scan-file-transfer` Edge Function. The function:

1. verifies the caller's JWT and confirms the caller uploaded the referenced file;
2. rejects a metadata row whose `storage_path` is outside its own `job_id` folder;
3. downloads the object using the server-only Supabase service key;
4. repeats file-size and ZIP central-directory checks on the stored bytes;
5. writes `clean` or `suspicious`, engine name, detail and timestamp to the metadata row.

Only the service-role scanner may write those verdict columns; `authenticated` has no `UPDATE` on `file_transfers`, and a new row must be `pending` with a path inside its own project folder. The Storage SELECT policy permits download only when a matching `file_transfers.scan_status = 'clean'` row exists, the path's first segment equals its `job_id`, and the requester is an authorized project participant/uploader/admin. A missing scanner response or a suspicious result leaves the object quarantined; the client removes failed uploads on a normal upload flow.

## Security boundary — important

This is a **free structural safety scanner, not a full antivirus engine**. It does not call VirusTotal, ClamAV or a paid scanning API, and it cannot prove that an archive's compressed file contents are malware-free. The current server scanner inspects ZIP structure, names, paths, compression metadata, executable/script-launcher extensions and macro markers; it does not decompress and behaviorally analyze every HTML/JavaScript source file. The browser checks common signatures and known markers as an additional layer.

A 0/63 VirusTotal result is a useful signal but is not a guarantee. Do not label a file "antivirus clean"; the UI should say "Safety scan passed" and explain that the check is heuristic.

## Storage and access

- `job-attachments` remains private.
- Maximum object size remains 25 MB.
- Only the project owner, authorized freelancer/proposer and admins may upload according to existing Storage RLS policies.
- Downloads require a clean server verdict and the existing participant authorization.
- Existing rows that were still `pending` at migration time are retained as `legacy-pending-review` and remain unavailable for download until reviewed/rescanned. They are not silently marked safe.

## Test cases

`npm run test:file-safety` builds small ZIP fixtures in memory and checks:

| Fixture | Expected |
| --- | --- |
| Website ZIP with HTML, CSS, JS, PHP source and `.gitignore` | Clean |
| Standalone `.gitignore` | Clean |
| ZIP containing `.git/config` | Suspicious |
| ZIP containing payload.exe | Suspicious |
| ZIP with a ../ path | Suspicious |
| ZIP with encrypted entry flag | Suspicious |
| ZIP with an excessive compression ratio | Suspicious |
| ZIP with a malformed central directory | Suspicious |

The live end-to-end check still requires two authenticated marketplace accounts and a real project: client uploads, hired freelancer downloads, freelancer uploads, client downloads. A browser-only static test is not a substitute for that authenticated live test.
