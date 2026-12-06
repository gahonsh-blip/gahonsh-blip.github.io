import fs from 'node:fs';
import assert from 'node:assert/strict';

const client = fs.readFileSync(new URL('../supabase-client.js', import.meta.url), 'utf8');
const jobsPage = fs.readFileSync(new URL('../jobs.html', import.meta.url), 'utf8');

const start = client.indexOf('async getOpenJobs(filters = {})');
const end = client.indexOf('async getJobById(jobId)', start);
assert.ok(start >= 0 && end > start, 'Jobs.getOpenJobs must exist');
const getOpenJobs = client.slice(start, end);
assert.doesNotMatch(getOpenJobs, /client:(?:public_)?profiles!jobs_client_id_fkey/);
assert.match(getOpenJobs, /attachClientProfiles\(client, data \|\| \[\]\)/);
assert.match(getOpenJobs, /\.eq\('status', 'open'\)/);

assert.match(jobsPage, /let jobsLoadSequence = 0/);
assert.match(jobsPage, /const savedIdsPromise = marketplaceReady/);
assert.match(jobsPage, /const requestId = \+\+jobsLoadSequence/);
assert.match(jobsPage, /if \(requestId !== jobsLoadSequence\) return/);

console.log('Public job feed join and parallel loading checks passed.');
