import fs from 'node:fs';
import assert from 'node:assert/strict';

const auth = fs.readFileSync(new URL('../auth.js', import.meta.url), 'utf8');
const client = fs.readFileSync(new URL('../supabase-client.js', import.meta.url), 'utf8');
const transfer = fs.readFileSync(new URL('../assets/js/file-transfer.js', import.meta.url), 'utf8');
const config = fs.readFileSync(new URL('../supabase-config.js', import.meta.url), 'utf8');

assert.match(client, /client\.auth\.onAuthStateChange\(\(event, session\) =>/);
assert.match(client, /function withAuthRouting\(remoteService, localService\)/,
    'production auth must have a dedicated routing path');
assert.match(client, /if \(await getClient\(\)\) \{[\s\S]*?const answer = await remoteService\[name\]\.apply\(remoteService, args\);[\s\S]*?if \(await remoteReachable\(\)\) return answer;/,
    'configured production auth must reach Supabase first; the health probe may only confirm an empty answer');
assert.match(client, /if \(!localMethod \|\| !isNetworkError\(err\)\) throw err;/,
    'only a network failure may send Auth to the local engine');
assert.match(client, /const AuthProxy = withAuthRouting\(Auth, _local && _local\.Auth\)/,
    'local authentication must only be used when production is not configured');

assert.match(client, /cdn\.jsdelivr\.net/);
assert.match(client, /unpkg\.com\/\@supabase\/supabase-js\@2/);
assert.match(config, /isLocalDevelopment && gahonshValidKey\(lsKey\)/);
assert.match(config, /if \(isLocalDevelopment && url && gahonshValidUrlForDev\(url\) && gahonshValidKey\(anonKey\)\)/);
assert.doesNotMatch(client, /client\.auth\.onAuthStateChange\(async\s*\(/);
assert.match(client, /event === 'SIGNED_OUT' \|\| !session\?\.user/);
assert.match(client, /callback\(event, session, null\)/);
assert.match(client, /setTimeout\(\(\) =>/);
assert.match(auth, /gahonsh:auth-state-changed/);
assert.match(auth, /_currentUser = user \|\| null/);
assert.match(auth, /esc\(user\.profile\?\.full_name \|\| 'Member'\)/);
assert.match(transfer, /if \(!window\.GahonshAuthUI\?\.getCurrentUser\?\.\(\)\)/);
assert.match(transfer, /host\.hidden = true/);
assert.match(transfer, /gahonsh:auth-state-changed/);
assert.match(transfer, /if \(!window\.GahonshAuthUI\?\.getCurrentUser\?\.\(\)\) \{/);

console.log('Auth state / sign-out UI checks passed.');

// A newer account's render must win over delayed client/freelancer queries.
const portal = fs.readFileSync(new URL('../marketplace-dashboard.html', import.meta.url), 'utf8');
assert.match(portal, /let dashboardInitSequence = 0/);
assert.match(portal, /const initSequence = \+\+dashboardInitSequence/);
assert.match(portal, /if \(!isLatestInit\(\)\) return;/);
assert.match(portal, /loadUserActivity\(role, initSequence\)/);

assert.match(client, /if \(profileError\) throw profileError/);
assert.match(client, /if \(!profile \|\| !\['client', 'freelancer', 'admin'\]\.includes\(profile\.role\)\)/,
    'the database profile, not editable auth metadata, must determine the account role');
assert.doesNotMatch(client, /authUser\.user_metadata\?\.role/,
    'auth state must not publish an unverified role before profile hydration');
assert.match(auth, /gahonsh-login-success/);
assert.match(auth, /Welcome back, /);
assert.match(auth, /button\.textContent = 'Continue'/);
