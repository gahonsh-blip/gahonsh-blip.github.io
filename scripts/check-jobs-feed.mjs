#!/usr/bin/env node
/**
 * Regression guard for the public jobs feed.
 *
 * The live project once answered `public_profiles` with
 * `42501 permission denied for table profiles` because a migration added the
 * view columns before the matching column grants. The old `getOpenJobs()`
 * embedded that view, so PostgREST rejected the whole query and the feed
 * showed zero projects even though `/rest/v1/jobs` returned them. This test
 * drives the real client against a fake SDK in that exact state and asserts
 * that the feed still renders and the client name comes from the record RPC.
 */
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { Blob } from 'node:buffer';
import vm from 'node:vm';

const source = readFileSync('supabase-client.js', 'utf8');
let checks = 0;
let failures = 0;
function ok(name, condition, detail = '') {
    checks += 1;
    if (condition) console.log(`ok   ${name}`);
    else {
        failures += 1;
        console.error(`FAIL ${name}${detail ? ' — ' + detail : ''}`);
    }
}

const jobs = [
    {
        id: 'job-1',
        client_id: 'client-1',
        title: 'Professional Website Development',
        description: 'Build a small business website with a contact form.',
        category: 'Web Engineering',
        status: 'open',
        proposals_count: 0,
        created_at: '2026-12-06T06:53:00Z'
    }
];

const state = { viewError: true, emptyClientView: false, rpcError: false, offline: false, gap: false, userId: 'client-1' };

function chain(result) {
    const query = {};
    for (const method of ['eq', 'or', 'gte', 'lte', 'contains', 'order', 'limit', 'in', 'maybeSingle', 'single']) {
        query[method] = () => query;
    }
    query.select = () => query;
    query.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
    return query;
}

const fake = {
    auth: { getUser: async () => ({ data: { user: state.userId ? { id: state.userId } : null } }) },
    from(table) {
        if (state.offline) throw new TypeError('Failed to fetch');
        if (state.gap) return chain({ data: null, error: { code: '42P01', message: 'relation "public.jobs" does not exist' } });
        if (table === 'jobs') {
            const q = chain({ data: jobs, error: null });
            q.select = (columns) => (state.viewError && /profiles!/.test(String(columns)))
                ? chain({ data: null, error: { code: '42501', message: 'permission denied for table profiles' } })
                : q;
            q.single = () => chain({ data: jobs[0], error: null });
            return q;
        }
        if (table === 'job_attachments') return chain({ data: [], error: null });
        if (table === 'public_profiles') {
            return chain(state.viewError
                ? { data: null, error: { code: '42501', message: 'permission denied for table profiles' } }
                : state.emptyClientView
                    ? { data: [], error: null }
                    : { data: [{ id: 'client-1', full_name: 'View Client', is_verified: true }], error: null });
        }
        return chain({ data: [], error: null });
    },
    async rpc(name) {
        if (name !== 'get_client_record' || state.rpcError) {
            return { data: null, error: { message: 'RPC unavailable' } };
        }
        return {
            data: {
                profile: {
                    id: 'client-1',
                    full_name: 'RPC Client',
                    avatar_url: null,
                    member_since: '2026-12-01T00:00:00Z',
                    company_name: 'GAHANS COACHING CENTER'
                }
            },
            error: null
        };
    }
};

const window = {
    isSupabaseConfigured: () => true,
    GAHONSH_CONFIG: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'sb_publishable_test' },
    supabase: { createClient: () => fake }
};
const memory = new Map();
const context = {
    window,
    console,
    document: {},
    setTimeout,
    clearTimeout,
    URL,
    TextEncoder,
    TextDecoder,
    AbortController,
    fetch: async () => ({ ok: true }),
    crypto: webcrypto,
    Blob,
    localStorage: {
        getItem: (k) => (memory.has(k) ? memory.get(k) : null),
        setItem: (k, v) => memory.set(k, String(v)),
        removeItem: (k) => memory.delete(k)
    }
};
vm.createContext(context);
// The local engine is the fallback the feed must reach when the project is
// unreachable, so it is loaded first, exactly as the pages load it.
vm.runInContext(readFileSync('marketplace-local.js', 'utf8'), context, { filename: 'marketplace-local.js' });
vm.runInContext(source, context);

const openJobs = await window.GahonshDB.Jobs.getOpenJobs({});
ok('the feed keeps the open job when public_profiles is denied', openJobs.length === 1);
ok('the client name comes from get_client_record', openJobs[0]?.client?.full_name === 'RPC Client');
ok('the company comes from the record RPC', openJobs[0]?.client?.company_name === 'GAHANS COACHING CENTER');
ok('the member-since date is mapped to created_at', openJobs[0]?.client?.created_at === '2026-12-01T00:00:00Z');

const detail = await window.GahonshDB.Jobs.getJobById('job-1');
ok('job details keep the job when public_profiles is denied', detail && detail.id === 'job-1');
ok('job details resolve the client through the RPC', detail?.client?.full_name === 'RPC Client');

state.viewError = false;
const viewJobs = await window.GahonshDB.Jobs.getOpenJobs({});
ok('the feed uses public_profiles when it is readable', viewJobs[0]?.client?.full_name === 'View Client');

state.emptyClientView = true;
const relationshipJobs = await window.GahonshDB.Jobs.getOpenJobs({});
ok('an empty freelancer-only directory falls back to the gated client RPC for signed-in members', relationshipJobs[0]?.client?.full_name === 'RPC Client');
state.userId = null;
const anonymousJobs = await window.GahonshDB.Jobs.getOpenJobs({});
ok('anonymous visitors keep a neutral client label without calling the private RPC', anonymousJobs[0]?.client === null);
state.userId = 'client-1';
state.emptyClientView = false;

state.viewError = true;
state.rpcError = true;
const noProfile = await window.GahonshDB.Jobs.getOpenJobs({});
ok('a missing profile does not empty the feed', noProfile.length === 1 && noProfile[0].client === null);

// --- unreachable project (production is paused / CDN blocked) --------------
// The feed used to rethrow the network error because `getOpenJobs` was forced
// onto the live path, so every visitor saw "We couldn't load live projects"
// while the local engine held a seeded feed. A failed request is proof the
// project is unreachable, so the feed must degrade instead of failing.
state.offline = true;
let offlineError = null;
let offlineJobs = [];
try { offlineJobs = await window.GahonshDB.Jobs.getOpenJobs({}); } catch (err) { offlineError = err; }
ok('an unreachable project does not throw from the feed', offlineError === null, offlineError && offlineError.message);
ok('an unreachable project serves the local engine feed', offlineJobs.length > 0, `got ${offlineJobs.length}`);

// A project that answers but is not migrated is a deployment gap, not an
// outage: it must still surface, or a member's data silently moves engines.
state.offline = false;
state.gap = true;
let gapError = null;
try { await window.GahonshDB.Jobs.getOpenJobs({}); } catch (err) { gapError = err; }
ok('a missing table still surfaces as a deployment gap', gapError !== null && /does not exist/.test(gapError.message || ''));
state.gap = false;

// --- blocked CDN: no client at all -----------------------------------------
// A firewall or ad blocker that refuses the SDK script leaves `getClient()`
// answering null. The forced live path called `getOpenJobs()` anyway, which
// threw "could not be initialized", so the feed rendered "We couldn't load live
// projects" over a seeded local board. No client means no remote call: the feed
// must take the same local route every other service takes.
const sdkContext = {
    window: {
        isSupabaseConfigured: () => true,
        GAHONSH_CONFIG: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'sb_publishable_test' }
    },
    console: { log: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    document: {
        createElement: () => ({ set src(_) {}, get src() { return ''; } }),
        head: { appendChild: (node) => setTimeout(() => { if (node.onerror) node.onerror(new Error('blocked')); }, 0) }
    },
    setTimeout,
    clearTimeout,
    URL,
    TextEncoder,
    TextDecoder,
    AbortController,
    crypto: webcrypto,
    Blob,
    fetch: async () => { throw new TypeError('Failed to fetch'); },
    localStorage: (() => {
        const store = new Map();
        return {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k)
        };
    })()
};
sdkContext.window.window = sdkContext.window;
vm.createContext(sdkContext);
vm.runInContext(readFileSync('marketplace-local.js', 'utf8'), sdkContext, { filename: 'marketplace-local.js' });
vm.runInContext(source, sdkContext);

let sdkError = null;
let sdkJobs = [];
try {
    sdkJobs = await sdkContext.window.GahonshDB.Jobs.getOpenJobs({});
} catch (err) {
    sdkError = err;
}
ok('a blocked SDK does not throw out of the feed', sdkError === null, sdkError && sdkError.message);
ok('a blocked SDK serves the local engine feed', sdkJobs.length > 0, `got ${sdkJobs.length}`);

if (failures) {
    console.error(`jobs feed check failed: ${failures} of ${checks} case(s)`);
    process.exit(1);
}
console.log(`jobs feed check passed: ${checks} case(s) verified.`);
