import fs from 'node:fs';
import assert from 'node:assert/strict';

const client = fs.readFileSync(new URL('../supabase-client.js', import.meta.url), 'utf8');
const home = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const dashboard = fs.readFileSync(new URL('../marketplace-dashboard.html', import.meta.url), 'utf8');

assert.match(client, /function withAuthRouting\(remoteService, localService\)/);
assert.match(client, /if \(window\.isSupabaseConfigured && window\.isSupabaseConfigured\(\)\) \{\s*return remoteService\[name\]\.apply\(remoteService, args\);/s,
    'configured production Auth must bypass the shared health probe');
assert.match(client, /const AuthProxy = withAuthRouting\(Auth, _local && _local\.Auth\)/,
    'Auth must use the dedicated routing wrapper');
assert.doesNotMatch(client, /const AuthProxy = withFallback\(Auth,/,
    'Auth must not be routed through generic fallback');
assert.match(home, /supabase-client\.js\?v=31/);
assert.match(dashboard, /supabase-client\.js\?v=31/);

console.log('Production Auth routing checks passed.');
