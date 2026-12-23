import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const workerPath = "cloudflare/file-transfer-worker/worker.js";
const worker = readFileSync(workerPath, "utf8");
assert.ok(worker.includes("/health/supabase"), "Supabase publishable-key health probe exists");
execFileSync(process.execPath, ["--check", workerPath], { stdio: "pipe" });

assert.match(worker, /MAX_FILE_BYTES = 150/);
assert.match(worker, /MAX_ENTRIES = 50000/);
assert.match(worker, /MAX_CENTRAL_BYTES = 8 \* 1024 \* 1024/);
assert.match(worker, /fileCount>20000/);
assert.match(worker, /isDirectory/);
assert.match(worker, /EXTENSIONLESS_TEXT_FILES/);
assert.match(worker, /LICENSE/);
assert.ok(worker.includes("const apiKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY"));
assert.match(worker, /if \(!apiKey\) throw new Error\("Supabase public API key is not configured/);
assert.match(worker, /headers\.set\("apikey", apiKey\)/);
assert.doesNotMatch(worker, /SUPABASE_PUBLIC_API_KEY_FALLBACK|SUPABASE_LEGACY_ANON_KEY/);
assert.match(worker, /finalize_r2_file_scan/);
assert.match(worker, /HMAC/);
assert.match(worker, /createMultipartUpload/);
assert.match(worker, /scanObject/);
assert.match(worker, /status:\"pending\",detail:\"Structural checks passed; awaiting an authenticated ClamAV verdict/);
assert.doesNotMatch(worker, /status\s*:\s*["']clean["']\s*,\s*detail\s*:\s*null/, "structural-only checks must never issue a clean antivirus verdict");
assert.doesNotMatch(worker, /EICAR|antivirus test signature/i, "structural scanner must not claim antivirus signature detection");
assert.match(worker, /Executable file signature detected/);
assert.match(worker, /path traversal/);
assert.match(worker, /Cache-Control.*private, no-store/);
assert.match(worker, /X-Content-Type-Options.*nosniff/);
assert.match(worker, /SCAN_QUEUE\.send/);
assert.match(worker, /retry-scan/);
assert.match(worker, /async queue\(batch, env\)/, "Worker exports a Queue consumer handler");
assert.match(worker, /processR2ScanMessage/);
const queueScanner = readFileSync("cloudflare/file-transfer-worker/queue-scanner.mjs", "utf8");
assert.match(queueScanner, /CLAMAV_SCANNER_URL/);
assert.match(queueScanner, /CLAMAV_AUTH_TOKEN/);
assert.match(queueScanner, /finalize-r2-file-scan/);
assert.match(queueScanner, /HMAC/);
assert.match(queueScanner, /!\["clean", "infected"\]\.includes/);
const finalizer = readFileSync("supabase/functions/finalize-r2-file-scan/index.ts", "utf8");
assert.match(finalizer, /SUPABASE_SERVICE_ROLE_KEY/);
assert.match(finalizer, /finalize_r2_file_scan/);
const queueMigration = readFileSync("supabase/blocked/20261223174500_finalize_r2_clamav_queue_verdicts.sql", "utf8");
assert.match(queueMigration, /p_status NOT IN \('clean', 'infected', 'suspicious'\)/);
assert.match(queueMigration, /p_engine !~\* '\^ClamAV/);
assert.match(queueMigration, /GRANT EXECUTE[\s\S]*TO authenticated, service_role/i);


const stagedMigration = readFileSync("supabase/blocked/20261216090000_keep_r2_files_quarantined_until_antivirus.sql", "utf8");
assert.ok(stagedMigration.includes("concat_ws(E'\\n',"),
    "staged scan RPC must canonicalize HMAC fields with the same newline delimiter as Worker.join");

const client = readFileSync("supabase-client.js", "utf8");
assert.match(client, /uploadToR2/);
assert.ok(client.includes("gahonsh:r2-upload:"), "upload part progress is persisted for resume");
assert.ok(client.includes("select the same file again to resume."), "resume guidance is shown after interruption");
assert.match(client, /!\['clean', 'pending'\]\.includes\(verdict\.status\)/, "pending quarantine is a successful upload state, not a clean verdict");
assert.match(client, /R2_FILE_TRANSFER_URL/);
assert.match(client, /ps1: 'text\/plain'/, "PowerShell scripts receive a text MIME type");

const ui = readFileSync("assets/js/file-transfer.js", "utf8");
assert.match(ui, /150 \* 1024 \* 1024/);
assert.match(ui, /scanLargeZip/);
assert.match(ui, /awaiting server antivirus verification/);
assert.match(ui, /function canDownloadRecord\(record\)/);
assert.match(ui, /gahonsh-r2-structure-v1/);
assert.match(ui, /gahonsh-transfer-guard-v2/);
assert.doesNotMatch(ui, /Antivirus scanning continues in the background/);
assert.match(ui, /awaiting server antivirus verification/);
assert.match(ui, /const eligibleRecords = currentRecords\.filter\(canDownloadRecord\)/);
assert.match(ui, /downloadAllButton\.hidden = !records\.some\(canDownloadRecord\)/, "bulk download visibility uses the same eligibility predicate as individual downloads");
assert.match(ui, /const cached = scanCache\.get\(scanCacheKey\(record\.id\)\)/);
assert.match(ui, /result\.scanStatus === 'clean'/);
assert.match(ui, /result\.scanEngine/);

const wrangler = readFileSync("cloudflare/file-transfer-worker/wrangler.toml", "utf8");
assert.match(wrangler, /binding = "FILES_BUCKET"/);
assert.match(wrangler, /bucket_name = "gahonsh-freelancing-files"/);
assert.match(wrangler, /SUPABASE_PUBLISHABLE_KEY = "sb_publishable_[A-Za-z0-9_-]{20,}"/, "Worker uses a configured Supabase publishable key");
assert.doesNotMatch(wrangler, /SUPABASE_LEGACY_ANON_KEY/);
assert.match(wrangler, /binding = "SCAN_QUEUE"/);
assert.match(wrangler, /queue = "gahonsh-r2-scan"/);
assert.match(wrangler, /\[\[queues\.consumers\]\]/);
assert.match(wrangler, /dead_letter_queue = "gahonsh-r2-scan-dlq"/);
assert.match(wrangler, /max_retries = 5/);


function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

assert.equal(escapeRegExp("A.B[0]"), "A\\.B\\[0\\]", "declaration names are escaped as regex literals");

function readStringSet(source, declaration, label) {
    const escaped = escapeRegExp(declaration);
    const match = source.match(new RegExp("const\\s+" + escaped + "\\s*=\\s*new Set\\(\\[([\\s\\S]*?)\\]\\)"));
    assert.ok(match, label + " set declaration exists");
    return new Set([...match[1].matchAll(/["']([^"']+)["']/g)].map((entry) => entry[1]));
}

// The browser must reject exactly the same launcher extensions as the
// authoritative Worker. A mismatch otherwise creates a confusing late
// rejection after the user has selected a file and started an upload.
const uiBlocked = readStringSet(ui, "BLOCKED_EXT", "Browser blocked-extension");
const workerBlocked = readStringSet(worker, "BLOCKED", "Worker blocked-extension");
assert.deepEqual([...uiBlocked].sort(), [...workerBlocked].sort(),
    "Browser and Worker blocked-extension policies must remain identical");

const workerAllowed = readStringSet(worker, "ALLOWED", "Worker allowed-extension");
for (const ext of workerBlocked) {
    assert.ok(!workerAllowed.has(ext), "Worker must not both allow and block ." + ext);
}
assert.ok(workerAllowed.has("ps1") && workerAllowed.has("psm1"),
    "PowerShell source files remain inert downloadable project data");
assert.match(worker, /"properties","lock","ps1","psm1"\]\.includes\(ext\).*head\.subarray\(0,512\)\.includes\(0\)/,
    "Worker rejects binary/null-byte content masquerading as PowerShell text");
assert.ok(workerBlocked.has("class"), "compiled Java bytecode is blocked by both browser and Worker policies");
assert.ok(workerBlocked.has("sh") && workerBlocked.has("bat") && workerBlocked.has("cmd"),
    "Shell and command launchers remain blocked consistently");

console.log("R2 synchronous structural-safety transfer checks passed.");
