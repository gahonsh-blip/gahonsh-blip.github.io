import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../supabase-client.js', import.meta.url), 'utf8');

test('configured file transfers always attempt Supabase even when reachability probe is false', () => {
    assert.match(source, /const liveFileTransfer = label === 'Files' && supabaseConfigured;/);
    // `liveFileTransfer` leads the OR, so a configured file transfer still calls
    // the project even when the probe says unreachable — and even when the SDK
    // CDN is blocked and there is no client. The client gate applies to the
    // health-probe branch only. The condition may be guarded by the
    // contract-read session check, which never covers `Files`.
    assert.match(source, /if \((?:!contractsNeedSession && \()?liveJobsFeed \|\| liveFileTransfer \|\| liveContractsRead \|\| \(hasClient && await remoteReachable\(\)\)\)/);
});

test('configured file-transfer network errors are surfaced instead of written to browser-local storage', () => {
    assert.match(source, /if \(!isNetworkError\(err\) \|\| liveFileTransfer \|\| liveContractsRead\) throw err;/);
    // The source comment is line-commented across a wrapped line; allow the
    // comment marker between "intentionally" and "unconfigured/demo".
    assert.match(source, /local mode only for intentionally\s*(?:\/\/\s*)?unconfigured\/demo deployments/);
});
