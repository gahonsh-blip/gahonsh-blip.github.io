import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const workerPath = "cloudflare/file-transfer-worker/worker.js";
const worker = readFileSync(workerPath, "utf8");
execFileSync(process.execPath, ["--check", workerPath], { stdio: "pipe" });
assert.match(worker, /MAX_FILE_BYTES = 150/);
assert.match(worker, /createMultipartUpload/);\nassert.match(worker, /v1\\/uploads\\/resume/);
assert.match(worker, /resumeMultipartUpload/);
assert.match(worker, /finalize_r2_file_scan/);
assert.match(worker, /storage_provider/);
assert.match(worker, /scan_status\\s*!==\\s*"clean"/);
assert.match(worker, /path traversal/);
assert.match(worker, /MAX_CENTRAL_BYTES/);
assert.doesNotMatch(worker, /service_role|sb_secret_/i);

const client = readFileSync("supabase-client.js", "utf8");
assert.match(client, /uploadToR2/);\nassert.match(client, /gahonsh:r2-upload:/);\nassert.match(client, /select the same file again to resume/);
assert.match(client, /storage_provider === 'r2'/);
assert.match(client, /R2_FILE_TRANSFER_URL/);

const ui = readFileSync("assets/js/file-transfer.js", "utf8");
assert.match(ui, /150 \* 1024 \* 1024/);
assert.match(ui, /scanLargeZip/);
assert.match(ui, /250 \* 1024 \* 1024/);
console.log("R2 large-file transfer checks passed.");
