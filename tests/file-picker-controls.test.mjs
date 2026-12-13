import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync('assets/js/file-transfer.js', 'utf8');
const worker = readFileSync('cloudflare/file-transfer-worker/worker.js', 'utf8');

test('file and folder controls are real buttons wired to their native inputs', () => {
    assert.ok(source.includes("const chooseButton = el('button', 'gft-choose')"));
    assert.ok(source.includes("const folderButton = el('button', 'gft-btn', 'Choose folder')"));
    assert.ok(source.includes("chooseButton.type = 'button'"));
    assert.ok(source.includes("folderButton.type = 'button'"));
    assert.ok(source.includes("chooseButton.addEventListener('click', () => {"));
    assert.ok(source.includes('if (!busy) input.click();'));
    assert.ok(source.includes("folderButton.addEventListener('click', () => {"));
    assert.ok(source.includes('if (!busy) folderInput.click();'));
    assert.ok(source.includes("folderInput.setAttribute('webkitdirectory', '')"));
    assert.ok(source.includes("folderInput.setAttribute('directory', '')"));
    assert.ok(source.includes("input.addEventListener('change'"));
    assert.ok(source.includes("folderInput.addEventListener('change'"));
});

test('mount waits for hydrated identity and ignores stale asynchronous mounts', () => {
    assert.ok(source.includes('async function mount(options)'));
    assert.ok(source.includes('await window.GahonshAuthUI.ensureCurrentUser()'));
    assert.ok(source.includes('host.__gftMountToken !== mountToken'));
    assert.ok(source.includes('if (!currentUser)'));
});

test('configured deployments require a matching verified Supabase session before rendering controls', () => {
    const gate = source.indexOf("const supabaseConfigured = typeof window.isSupabaseConfigured");
    const controls = source.indexOf("if (options.canUpload)");
    assert.ok(gate >= 0, 'configured-deployment gate must exist');
    assert.ok(controls > gate, 'session gate must run before upload controls are created');
    assert.ok(source.includes('const sessionResult = await dbClient.auth.getSession()'));
    assert.ok(source.includes('remoteSession?.user?.id !== currentUser.id'));
    assert.ok(source.includes("data-gft-auth-state', 'remote-session-required'"));
    assert.ok(source.includes('no files have been uploaded'));
});

test('browser and Worker retain the same explicit blocked executable families', () => {
    const browserStart = source.indexOf('const BLOCKED_EXT = new Set([');
    const workerStart = worker.indexOf('const BLOCKED = new Set([');
    assert.ok(browserStart >= 0, 'browser blocked-extension set must exist');
    assert.ok(workerStart >= 0, 'Worker blocked-extension set must exist');
    const browserEnd = source.indexOf(']);', browserStart);
    const workerEnd = worker.indexOf(']);', workerStart);
    assert.ok(browserEnd > browserStart);
    assert.ok(workerEnd > workerStart);
    const browserSet = source.slice(browserStart, browserEnd);
    const workerSet = worker.slice(workerStart, workerEnd);
    for (const ext of ['exe', 'msi', 'bat', 'cmd', 'vbs', 'vbe', 'wsh', 'hta', 'lnk']) {
        assert.ok(browserSet.includes("'" + ext + "'"), 'browser policy must block .' + ext);
        assert.ok(workerSet.includes("'" + ext + "'"), 'Worker policy must block .' + ext);
    }
    assert.ok(!browserSet.includes("'ps1'"), '.ps1 must remain inert downloadable project data');
    assert.ok(!workerSet.includes("'ps1'"), 'Worker must not block .ps1 by extension alone');
});

test('ZIP folder paths are normalized and folder upload remains bounded', () => {
    assert.ok(source.includes("part==='..'"));
    assert.ok(source.includes('entries.length>500'));
    assert.ok(source.includes('expanded>250*1024*1024'));
    assert.ok(worker.includes('fileCount++;'));
    assert.ok(worker.includes('isDirectory'));
});
