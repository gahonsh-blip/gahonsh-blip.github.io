import fs from 'node:fs';
import assert from 'node:assert/strict';

const auth = fs.readFileSync(new URL('../auth.js', import.meta.url), 'utf8');
const client = fs.readFileSync(new URL('../supabase-client.js', import.meta.url), 'utf8');
const transfer = fs.readFileSync(new URL('../assets/js/file-transfer.js', import.meta.url), 'utf8');\nconst config = fs.readFileSync(new URL('../supabase-config.js', import.meta.url), 'utf8');

assert.match(client, /client\.auth\.onAuthStateChange\(\(event, session\) =>/);\nassert.match(client, /cdn\.jsdelivr\.net/);\nassert.match(client, /unpkg\.com\/\@supabase\/supabase-js\@2/);\nassert.match(config, /isLocalDevelopment && gahonshValidKey\(lsKey\)/);\nassert.match(config, /if \(isLocalDevelopment && url && gahonshValidUrlForDev\(url\) && gahonshValidKey\(anonKey\)\)/);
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
