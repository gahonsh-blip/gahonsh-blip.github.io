#!/usr/bin/env node
/**
 * Remove the disposable accounts that `npm run e2e:live` creates.
 *
 * The e2e run writes real rows, then leaves the two auth users behind. They
 * are safe to remove, but deleting an auth user directly fails while a job or
 * contract still references the profile. This script removes the test user's
 * dependent rows first, then the auth user.
 *
 *   SUPABASE_SERVICE_ROLE_KEY=… node scripts/cleanup-test-accounts.mjs
 *   SUPABASE_SERVICE_ROLE_KEY=… node scripts/cleanup-test-accounts.mjs --apply
 *
 * The default is a dry run: it lists exactly which accounts match. Only
 * `e2e.client.*` / `e2e.freelancer.*` addresses at example.com/example.test are
 * selected, so a real member is never touched. The service-role key is read
 * from the environment and is never written to the repository.
 */
import { readFileSync } from 'node:fs';

const CONFIG = readFileSync('supabase-config.js', 'utf8');
const URL = (process.env.SUPABASE_URL
    || (CONFIG.match(/GAHONSH_PRODUCTION_URL\s*=\s*["']([^"']+)["']/) || [])[1] || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const APPLY = process.argv.includes('--apply');
const TEST_EMAIL = /^e2e[._-](client|freelancer)[._-][^@\s]+@example\.(com|test)$/i;

if (!URL) { console.error('No Supabase URL found in supabase-config.js or SUPABASE_URL.'); process.exit(2); }
if (!KEY) {
    console.error('Set SUPABASE_SERVICE_ROLE_KEY in the environment. Do not commit it.');
    process.exit(2);
}

async function api(path, init = {}) {
    const res = await fetch(URL + path, {
        ...init,
        headers: {
            apikey: KEY,
            Authorization: `Bearer ${KEY}`,
            'Content-Type': 'application/json',
            ...(init.headers || {}),
        },
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    if (!res.ok && res.status !== 404) {
        throw new Error(`${init.method || 'GET'} ${path} → HTTP ${res.status} ${typeof body === 'string' ? body : JSON.stringify(body)}`);
    }
    return { status: res.status, body };
}

async function listUsers() {
    const users = [];
    for (let page = 1; page < 100; page += 1) {
        const { body } = await api(`/auth/v1/admin/users?page=${page}&per_page=1000`);
        const rows = Array.isArray(body) ? body : (body?.users || []);
        users.push(...rows);
        if (rows.length < 1000) break;
    }
    return users;
}

async function deleteRows(table, query) {
    await api(`/rest/v1/${table}?${query}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
}

async function removeStorage(id) {
    const { body } = await api(`/rest/v1/file_transfers?select=storage_path&uploaded_by=eq.${id}`);
    const paths = (body || []).map((row) => row.storage_path).filter(Boolean);
    if (paths.length) {
        await api('/storage/v1/object/job-attachments', {
            method: 'DELETE',
            body: JSON.stringify({ prefixes: paths }),
        });
    }
    await api('/storage/v1/object/resumes', {
        method: 'DELETE',
        body: JSON.stringify({ prefixes: [`${id}/resume.pdf`] }),
    });
}

const users = await listUsers();
const targets = users.filter((user) => TEST_EMAIL.test(String(user.email || '')));

if (!targets.length) {
    console.log('No disposable e2e accounts found.');
    process.exit(0);
}

console.log(`${APPLY ? 'Deleting' : 'Dry run — would delete'} ${targets.length} disposable account(s):`);
for (const user of targets) console.log(`  ${user.id}  ${user.email}`);

if (!APPLY) {
    console.log('\nRe-run with --apply to delete these accounts and their test rows.');
    process.exit(0);
}

let failed = 0;
for (const user of targets) {
    const id = user.id;
    try {
        await removeStorage(id).catch(() => {});
        await deleteRows('payment_transactions', `or=(client_id.eq.${id},freelancer_id.eq.${id},recorded_by.eq.${id})`);
        await deleteRows('contracts', `or=(client_id.eq.${id},freelancer_id.eq.${id})`);
        await deleteRows('jobs', `client_id=eq.${id}`);
        await deleteRows('proposals', `freelancer_id=eq.${id}`);
        await api(`/auth/v1/admin/users/${id}`, { method: 'DELETE' });
        console.log(`deleted ${user.email}`);
    } catch (error) {
        failed += 1;
        console.error(`FAILED ${user.email}: ${error.message}`);
    }
}

if (failed) {
    console.error(`\n${failed} account(s) could not be removed.`);
    process.exit(1);
}
console.log(`\nRemoved ${targets.length} disposable account(s).`);
