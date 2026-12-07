import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const workerPath = "cloudflare/file-transfer-worker/worker.js";
const worker = readFileSync(workerPath, "utf8");
execFileSync(process.execPath, ["--check", workerPath], { stdio: "pipe" });
assert.match(worker, /MAX_FILE_BYTES = 150/);
assert.match(worker, /createMultipartUpload/);
assert.match(worker, /Access-Control-Allow-Methods.*GET, POST, PUT, OPTIONS/, "browser multipart uploads require PUT in CORS preflight");
assert.ok(worker.includes('path==="/v1/uploads/resume"'), "worker exposes the authenticated resume route");
assert.match(worker, /resumeMultipartUpload/);
assert.match(worker, /finalize_r2_file_scan/);
assert.match(worker, /storage_provider/);
assert.ok(worker.includes('record.scan_status!=="clean"'), "downloads require a clean server scan");
assert.match(worker, /path traversal/);
assert.match(worker, /MAX_CENTRAL_BYTES/);
assert.doesNotMatch(worker, /service_role|sb_secret_/i);

const client = readFileSync("supabase-client.js", "utf8");
assert.match(client, /uploadToR2/);
assert.ok(client.includes("gahonsh:r2-upload:"), "upload part progress is persisted for resume");
assert.ok(client.includes("select the same file again to resume."), "resume guidance is shown after interruption");
assert.match(client, /storage_provider === 'r2'/);
assert.match(client, /R2_FILE_TRANSFER_URL/);

const ui = readFileSync("assets/js/file-transfer.js", "utf8");
assert.match(ui, /150 \* 1024 \* 1024/);
assert.match(ui, /scanLargeZip/);
assert.match(ui, /250 \* 1024 \* 1024/);
console.log("R2 large-file transfer checks passed.");
