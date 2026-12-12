import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const source = readFileSync('assets/js/file-transfer.js', 'utf8');
// The panel must wait for Supabase session hydration before treating a user
// as a guest; a null synchronous cache is not proof of an anonymous session.
assert.match(source, /async function mount\(options\)/);
assert.match(source, /await window\.GahonshAuthUI\.ensureCurrentUser\(\)/);
assert.match(source, /host\.__gftMountToken !== mountToken/);
assert.match(source, /if \(!currentUser\) \{[\s\S]*?host\.hidden = true/);
assert.match(source, /const chooseButton = el\('button', 'gft-choose'\)/);
assert.match(source, /const folderButton = el\('button', 'gft-btn', 'Choose folder'\)/);
assert.match(source, /chooseButton\.type = 'button'/);
assert.match(source, /folderButton\.type = 'button'/);
assert.match(source, /chooseButton\.addEventListener\('click', \(\) => \{\s*if \(!busy\) input\.click\(\);/);
assert.match(source, /folderButton\.addEventListener\('click', \(\) => \{\s*if \(!busy\) folderInput\.click\(\);/);
assert.match(source, /folderInput\.setAttribute\('webkitdirectory', ''\)/);
assert.match(source, /input\.addEventListener\('change'/);
assert.match(source, /folderInput\.addEventListener\('change'/);
const worker = readFileSync('cloudflare/file-transfer-worker/worker.js', 'utf8');
const browserBlocked = source.match(/const BLOCKED_EXT = new Set\(\[([\s\S]*?)\]\);/);
const workerBlocked = worker.match(/const BLOCKED = new Set\(\[([\s\S]*?)\]\);/);
assert.ok(browserBlocked, 'browser blocked-extension policy must be explicit');
assert.ok(workerBlocked, 'Worker blocked-extension policy must be explicit');
const parseExtensions = (body) => new Set(Array.from(body.matchAll(/['"]([a-z0-9]+)['"]/gi), (m) => m[1].toLowerCase()));
assert.deepEqual([...parseExtensions(browserBlocked[1])].sort(), [...parseExtensions(workerBlocked[1])].sort(), 'browser and Worker must reject exactly the same blocked extensions');
assert.match(source, /ps1:\s*'text'/, '.ps1 remains classified as inert text data');
assert.doesNotMatch(browserBlocked[1], /['"]ps1['"]/, '.ps1 must not be blocked by extension alone');
// Server-side content checks must match the browser's inert-text treatment.
assert.match(worker, /"lock","ps1","psm1"\]\.includes\(ext\).*head\.subarray\(0,512\)\.includes\(0\)/, 'Worker must reject NUL-containing .ps1/.psm1 payloads');
// Explicit ZIP directory records count toward structural entry limits, not file totals.
assert.match(worker, /if\(!isDirectory\)\s*\{\s*fileCount\+\+;/, 'ZIP directory entries must not increment the file count');
// The browser's large-ZIP scanner must also exclude directory records from per-file size and ratio checks.
assert.match(source, /const isDirectory = entry\.endsWith\('\/'\)[\s\S]*?if \(!isDirectory && uncompressed > 100 \* 1024 \* 1024\)[\s\S]*?if \(!isDirectory && compressed > 0 && uncompressed \/ compressed > 100\)/, 'ZIP directory entries must not be evaluated as file payloads');
console.log('File picker activation and browser/Worker blocked-extension parity checks passed.');
