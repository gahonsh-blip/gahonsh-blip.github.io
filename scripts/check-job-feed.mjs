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
assert.match(getOpenJobs, /live Supabase client could not be initialized/i);

const fallbackStart = client.indexOf('function withFallback(');
const fallbackEnd = client.indexOf('// Support tickets and the payment record', fallbackStart);
assert.ok(fallbackStart >= 0 && fallbackEnd > fallbackStart, 'withFallback must exist');
const fallback = client.slice(fallbackStart, fallbackEnd);
assert.match(fallback, /label === 'Jobs' && name === 'getOpenJobs'/);
// Files deliberately bypass the generic reachability preflight when Supabase
// is configured and must stay remote-only: a browser-local "success" is a file
// the other party never receives. Jobs also skip the preflight, but only when a
// client exists to call; a failed request is proof of an outage, so the feed
// degrades to the local engine.
assert.match(fallback, /liveJobsFeed \|\| liveFileTransfer \|\| liveContractsRead \|\| \(hasClient && await remoteReachable\(\)\)/);
assert.match(fallback, /const hasClient = supabaseConfigured \? !!\(await getClient\(\)\) : false;/);
assert.match(fallback, /!isNetworkError\(err\) \|\| liveFileTransfer/);

assert.match(jobsPage, /let jobsLoadSequence = 0/);
assert.match(jobsPage, /const savedIdsPromise = marketplaceReady/);
assert.match(jobsPage, /const requestId = \+\+jobsLoadSequence/);
assert.match(jobsPage, /if \(requestId !== jobsLoadSequence\) return/);
assert.match(jobsPage, /let feedError = null/);
assert.match(jobsPage, /We couldn't load live projects/);
assert.match(jobsPage, /This is a loading error, not proof that there are no jobs/);
assert.match(jobsPage, /onclick="loadJobs\(\)"/);
assert.match(jobsPage, /supabase-client\.js\?v=\d+/);
assert.match(jobsPage, /formatPostedAge\(job\.created_at\)/);
assert.match(jobsPage, /job-card-topline/);
assert.match(jobsPage, /Latest opportunities/);
assert.match(jobsPage, /client-verified-badge/);
assert.match(jobsPage, /job\.client\?\.is_verified/);
assert.match(jobsPage, /slice\(0, 6\)/);
assert.match(jobsPage, /@media \(max-width: 600px\)/);
const filterSidebarStart = jobsPage.indexOf('<aside class="filters-sidebar">');
const filterSidebarEnd = jobsPage.indexOf('</aside>', filterSidebarStart);
const budgetFilterIndex = jobsPage.indexOf('id="jobBudgetFilter"');
const feedSectionIndex = jobsPage.indexOf('<section class="jobs-feed">');
assert.ok(filterSidebarStart >= 0 && filterSidebarEnd > filterSidebarStart, 'filter sidebar must exist');
assert.ok(budgetFilterIndex > filterSidebarStart && budgetFilterIndex < filterSidebarEnd, 'budget filter must live inside the filter sidebar');
assert.ok(feedSectionIndex > filterSidebarEnd, 'job feed must follow the complete filter sidebar');
assert.doesNotMatch(jobsPage, /fa-shield-check.*clientName/);

console.log('Public job feed join and parallel loading checks passed.');
