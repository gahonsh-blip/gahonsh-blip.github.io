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

const state = { viewError: true, rpcError: false };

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
    auth: { getUser: async () => ({ data: { user: { id: 'client-1' } } }) },
    from(table) {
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
    fetch: async () => ({ ok: true })
};
vm.createContext(context);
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

state.viewError = true;
state.rpcError = true;
const noProfile = await window.GahonshDB.Jobs.getOpenJobs({});
ok('a missing profile does not empty the feed', noProfile.length === 1 && noProfile[0].client === null);

if (failures) {
    console.error(`jobs feed check failed: ${failures} of ${checks} case(s)`);
    process.exit(1);
}
console.log(`jobs feed check passed: ${checks} case(s) verified.`);
