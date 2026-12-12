import fs from 'node:fs';
import assert from 'node:assert/strict';

const client = fs.readFileSync(new URL('../supabase-client.js', import.meta.url), 'utf8');
const home = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const dashboard = fs.readFileSync(new URL('../marketplace-dashboard.html', import.meta.url), 'utf8');

assert.match(client, /function withAuthRouting\(remoteService, localService\)/);
assert.match(client, /if \(await getClient\(\)\) \{[\s\S]*?return await remoteService\[name\]\.apply\(remoteService, args\);/,
    'Auth must only call the remote service when the SDK produced a client');
assert.match(client, /if \(!localMethod \|\| !isNetworkError\(err\)\) throw err;/,
    'Auth must fall back locally only on a network failure');
assert.match(client, /if \(localMethod\) \{\s*return localMethod\.apply\(localService, args\);\s*\}/,
    'a missing SDK or an unreachable project must route Auth to the local engine');
assert.match(client, /const AuthProxy = withAuthRouting\(Auth, _local && _local\.Auth\)/,
    'Auth must use the dedicated routing wrapper');
assert.doesNotMatch(client, /const AuthProxy = withFallback\(Auth,/,
    'Auth must not be routed through generic fallback');
assert.match(home, /supabase-client\.js\?v=32/);
assert.match(dashboard, /supabase-client\.js\?v=32/);

console.log('Production Auth routing checks passed.');
