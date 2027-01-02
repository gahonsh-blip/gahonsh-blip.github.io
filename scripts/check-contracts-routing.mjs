import fs from 'node:fs';
import assert from 'node:assert/strict';
const client = fs.readFileSync(new URL('../supabase-client.js', import.meta.url), 'utf8');
const dashboard = fs.readFileSync(new URL('../marketplace-dashboard.html', import.meta.url), 'utf8');
assert.match(client, /async function hydrateContractParties/);
assert.match(client, /\.from\('public_profiles'\)/);
assert.match(client, /client\.rpc\('get_client_record'/);
assert.doesNotMatch(client, /client:profiles!contracts_client_id_fkey \(id, full_name/);
assert.doesNotMatch(client, /freelancer:profiles!contracts_freelancer_id_fkey \(id, full_name/);
assert.match(client, /const liveContractsRead = label === 'Contracts'[\s\S]*?\['getMyContracts', 'getContractForJob'\][\s\S]*?supabaseConfigured/);
// A client alone is not enough: a paused project loads the SDK and answers
// "no session", so the forced live read returned `[]` over the member's local
// contract. The read is forced only when the project knows the member.
assert.match(client, /async function remoteHasSession\(\)[\s\S]{0,240}client\.auth\.getSession\(\)/);
assert.match(client, /&& supabaseConfigured && hasClient && await remoteHasSession\(\)/);
assert.match(client, /const contractsNeedSession = label === 'Contracts'[\s\S]{0,200}!liveContractsRead/);
assert.match(client, /!contractsNeedSession && \(liveJobsFeed \|\| liveFileTransfer \|\| liveContractsRead \|\| \(hasClient && await remoteReachable\(\)\)\)/);
assert.match(client, /liveJobsFeed \|\| liveFileTransfer \|\| liveContractsRead \|\| \(hasClient && await remoteReachable\(\)\)/);
assert.match(client, /!isNetworkError\(err\) \|\| liveFileTransfer \|\| liveContractsRead/);
assert.match(client, /return hydrateContractParties\(client, data \|\| \[\], user\)/);
assert.match(dashboard, /let contractLoadError = null/);
assert.match(dashboard, /Contracts could not be loaded/);
assert.match(dashboard, /No contracts yet/);
assert.match(dashboard, /retryContractsLoad/);
assert.match(dashboard, /contract-card__actions/);
console.log('Contract dashboard routing, honest error states and responsive card checks passed.');
