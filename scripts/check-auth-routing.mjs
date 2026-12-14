import fs from 'node:fs';
import assert from 'node:assert/strict';

const client = fs.readFileSync(new URL('../supabase-client.js', import.meta.url), 'utf8');
const home = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const dashboard = fs.readFileSync(new URL('../marketplace-dashboard.html', import.meta.url), 'utf8');

assert.match(client, /function withAuthRouting\(remoteService, localService\)/);
assert.match(client, /if \(await getClient\(\)\) \{[\s\S]*?const answer = await remoteService\[name\]\.apply\(remoteService, args\);/,
    'Auth must only call the remote service when the SDK produced a client');
assert.match(client, /if \(answer \|\| \(name !== 'getSession' && name !== 'getCurrentUser'\) \|\| !localMethod\) \{\s*return answer;\s*\}[\s\S]*?if \(await remoteReachable\(\)\) return answer;[\s\S]*?return localAnswer \|\| answer;/,
    'an empty remote answer on an unreachable project must fall through to the local session');
assert.match(client, /if \(!localMethod \|\| !isNetworkError\(err\)\) throw err;/,
    'Auth must fall back locally only on a network failure');
assert.match(client, /if \(localMethod\) \{\s*return localMethod\.apply\(localService, args\);\s*\}/,
    'a missing SDK or an unreachable project must route Auth to the local engine');
assert.match(client, /const AuthProxy = withAuthRouting\(Auth, _local && _local\.Auth\)/,
    'Auth must use the dedicated routing wrapper');
assert.doesNotMatch(client, /const AuthProxy = withFallback\(Auth,/,
    'Auth must not be routed through generic fallback');
assert.match(home, /supabase-client\\.js\\?v=38/);
assert.match(dashboard, /supabase-client\\.js\\?v=38/);

console.log('Production Auth routing checks passed.');

// ---------------------------------------------------------------------------
// A paused project answers getSession() with "no session" instead of throwing.
// The wrapper treated that as a real answer, so a member who signed up on the
// local engine was a guest again after every page load while their account sat
// in this browser. Drive the real client against a fake SDK that loads but
// holds no session, with the project unreachable, and assert the local session
// survives — and that signing out clears it.
// ---------------------------------------------------------------------------
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const fakeClient = {
    auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
        getUser: async () => ({ data: { user: null }, error: null }),
        signUp: async () => { throw new TypeError('Failed to fetch'); },
        signInWithPassword: async () => { throw new TypeError('Failed to fetch'); },
        signOut: async () => ({ error: null })
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) })
};

const store = new Map();
const sandbox = {
    console: { log: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    setTimeout, clearTimeout, URL, crypto: webcrypto,
    localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
    }
};
sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.isSupabaseConfigured = () => true;
sandbox.GAHONSH_CONFIG = { SUPABASE_URL: 'https://project.invalid', SUPABASE_ANON_KEY: 'publishable' };
sandbox.document = { createElement: () => ({}), head: { appendChild: () => {} } };
sandbox.supabase = { createClient: () => fakeClient };
sandbox.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('../marketplace-local.js', import.meta.url), 'utf8'), sandbox, { filename: 'marketplace-local.js' });
vm.runInContext(client, sandbox, { filename: 'supabase-client.js' });

const signedUp = await sandbox.GahonshDB.Auth.signUp('offline-member@example.com', 'secret1', 'Offline Member', 'freelancer');
assert.ok(signedUp && signedUp.id, 'sign-up must succeed on the local engine when the project is unreachable');
assert.equal(sandbox.localStorage.getItem('gahonsh_mkt_v1_session') !== null, true, 'sign-up must store the local session');

const session = await sandbox.GahonshDB.Auth.getSession();
assert.ok(session && session.user && session.user.id, 'a stored local session must survive a reload while the project answers "no session"');
const currentUser = await sandbox.GahonshDB.Auth.getCurrentUser();
assert.ok(currentUser && currentUser.id, 'getCurrentUser must answer the local member too');

await sandbox.GahonshDB.Auth.signOut();
assert.equal(sandbox.localStorage.getItem('gahonsh_mkt_v1_session'), null,
    'signing out must clear the local session so it cannot return on the next load');

console.log('Offline session continuity checks passed.');
