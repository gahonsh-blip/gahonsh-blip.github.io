import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const workerPath = "cloudflare/file-transfer-worker/worker.js";
const worker = readFileSync(workerPath, "utf8");
execFileSync(process.execPath, ["--check", workerPath], { stdio: "pipe" });
assert.match(worker, /MAX_FILE_BYTES = 150/);
assert.match(worker, /MAX_ENTRIES = 50000/);
assert.match(worker, /MAX_CENTRAL_BYTES = 8 \* 1024 \* 1024/);
assert.match(worker, /fileCount>20000/);
assert.match(worker, /isDirectory/);
assert.match(worker, /const BLOCKED = new Set\(\)/, "script source extensions are not blocked by suffix alone");
assert.doesNotMatch(worker, /finalize_r2_file_scan/, "legacy synchronous structure-only verdict signing is removed");
assert.match(worker, /createMultipartUpload/);
assert.match(worker, /SCAN_QUEUE\.send/);
assert.match(worker, /CLAMAV_SCANNER_URL/);
assert.match(worker, /SUPABASE_SERVICE_ROLE_KEY/);
assert.match(worker, /async queue/);
assert.match(worker, /async scheduled/);
assert.match(worker, /scan_status:"queued"/);
assert.match(worker, /msg\.retry/);
assert.match(worker, /scanObject/ , "server-side structural checks remain available on the free deployment");
assert.match(worker, /path traversal/);
assert.match(worker, /MAX_CENTRAL_BYTES/);

const client = readFileSync("supabase-client.js", "utf8");
assert.match(client, /uploadToR2/);
assert.ok(client.includes("gahonsh:r2-upload:"), "upload part progress is persisted for resume");
assert.ok(client.includes("select the same file again to resume."), "resume guidance is shown after interruption");
assert.ok(client.includes("['queued', 'scanning', 'clean']"), "an accepted asynchronous scan is returned without waiting for the verdict");
assert.match(client, /R2_FILE_TRANSFER_URL/);
assert.match(client, /ps1: 'text\/plain'/, "PowerShell scripts receive a text MIME type");

const ui = readFileSync("assets/js/file-transfer.js", "utf8");
assert.match(ui, /150 \* 1024 \* 1024/);
assert.match(ui, /scanLargeZip/);
assert.match(ui, /Structural safety checks passed \(not antivirus\)/, "legacy free scanner is not misrepresented as antivirus");
assert.match(ui, /function canDownloadRecord\(record\)/, "download gating uses an explicit scanner allowlist");
assert.match(ui, /gahonsh-r2-structure-v1/, "the currently deployed legacy R2 engine remains supported");
assert.match(ui, /gahonsh-transfer-guard-v2/, "the prior transfer guard engine remains supported");
assert.match(ui, /Server ClamAV verdict passed; browser structural re-check passed/, "a true ClamAV verdict is identified separately when configured");
assert.match(ui, /ps1: 'text'/, "script extensions are treated as text, not malware");

const wrangler = readFileSync("cloudflare/file-transfer-worker/wrangler.toml", "utf8");
assert.match(wrangler, /queue = "gahonsh-file-scan"/);
assert.match(wrangler, /crons = \["\*\/5 \* \* \* \*"\]/);
console.log("R2 asynchronous ClamAV transfer checks passed.");

assert.match(ui, /const eligibleRecords = currentRecords\.filter\(canDownloadRecord\)/, "bulk download requests only records allowed by the individual download gate");
assert.match(ui, /const cached = scanCache\.get\(scanCacheKey\(record\.id\)\)/, "browser-local records may use their upload-time cached structural result");

assert.doesNotMatch(ui, /Antivirus scanning continues in the background/, "upload UI must not claim live antivirus scanning when only structural checks are configured");
assert.match(ui, /Structural checks passed \(not antivirus\)/, "upload UI accurately labels structural-only checks");

assert.match(client, /scanStatus: record\.scan_status, scanEngine: record\.scan_engine/, "download returns the exact server verdict fetched and checked before streaming");
assert.match(ui, /result\.scanStatus === 'clean'/, "ClamAV success message requires the fetched server record to be clean");
assert.match(ui, /result\.scanEngine/, "download verdict does not depend on a refreshable UI record list");
