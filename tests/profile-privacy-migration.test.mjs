import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const migration = readFileSync(
    'supabase/blocked/20261222080000_align_marketplace_profile_privacy.sql',
    'utf8'
);

test('public directory is limited to freelancer rows and uses masked display names', () => {
    assert.match(migration, /public_display_name\s+AS full_name/i);
    assert.match(migration, /WHERE p\.role = 'freelancer'/i);
    assert.match(migration, /security_invoker\s*=\s*on/i);
    assert.match(migration, /REVOKE SELECT \(full_name, company_name/i);
    assert.match(migration, /profiles_public_read[\s\S]*?TO anon[\s\S]*?role = 'freelancer'/i);
});

test('anonymous client-record RPC access is revoked and requires an authenticated caller', () => {
    assert.match(migration, /IF v_uid IS NULL THEN[\s\S]*?Authentication required/i);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.get_client_record\(UUID\) FROM PUBLIC, anon/i);
    assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.get_client_record\(UUID\) TO authenticated/i);
});

test('client RPC no longer returns company identity fields', () => {
    const clientFn = migration.match(/CREATE OR REPLACE FUNCTION public\.get_client_record[\s\S]*?\$\$;/i)?.[0] ?? '';
    assert.ok(clientFn, 'get_client_record definition must exist');
    for (const privateField of ['company_name', 'company_industry', 'company_size', 'company_website', 'company_description', 'email', 'phone_number']) {
        assert.ok(!clientFn.includes(privateField), 'client RPC must not expose ' + privateField);
    }
    assert.match(clientFn, /'full_name', split_part\(btrim\(p\.full_name\), ' ', 1\)/);
    assert.match(clientFn, /SET search_path = ''/i);
    assert.match(clientFn, /p_client_id IS DISTINCT FROM v_uid/i);
    assert.match(clientFn, /public\.proposals[\s\S]*?pr\.freelancer_id = v_uid/i);
    assert.match(clientFn, /public\.contracts[\s\S]*?c\.freelancer_id = v_uid/i);
    assert.match(clientFn, /THEN\s+RETURN NULL/i);
});

test('private own-record RPC still requires authentication and is not anonymous', () => {
    assert.match(migration, /CREATE OR REPLACE FUNCTION public\.get_my_record\(\)[\s\S]*?IF v_uid IS NULL THEN/i);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.get_my_record\(\) FROM PUBLIC, anon/i);
    assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.get_my_record\(\) TO authenticated/i);
});

test('signed-in users cannot bypass the masked directory name, while owners retain a private profile RPC', () => {
    assert.match(migration, /REVOKE SELECT \\(full_name\\) ON public\\.profiles FROM anon, authenticated/i);
    const ownProfile = migration.match(/CREATE OR REPLACE FUNCTION public\\.get_my_profile\\(\\)[\\s\\S]*?\\$\\$;/i)?.[0] ?? '';
    assert.ok(ownProfile, 'get_my_profile definition must exist');
    assert.match(ownProfile, /IF v_uid IS NULL THEN/i);
    assert.match(ownProfile, /SET search_path = ''/i);
    assert.match(ownProfile, /WHERE p\\.id = v_uid/i);
    assert.match(migration, /GRANT EXECUTE ON FUNCTION public\\.get_my_profile\\(\\) TO authenticated/i);
});

test('client record access expires for withdrawn or rejected proposals', () => {
    const clientFn = migration.match(/CREATE OR REPLACE FUNCTION public\\.get_client_record[\\s\\S]*?\\$\\$;/i)?.[0] ?? '';
    assert.match(clientFn, /pr\\.status IN \\('submitted', 'shortlisted', 'accepted'\\)/i);
});

test('client-owned records reveal the hired freelancer name only through the owner record RPC', () => {
    const ownRecord = migration.match(/CREATE OR REPLACE FUNCTION public\\.get_my_record\\(\\)[\\s\\S]*?\\$\\$;/i)?.[0] ?? '';
    assert.match(ownRecord, /SET search_path = ''/i);
    assert.match(ownRecord, /LEFT JOIN public\\.profiles f ON f\\.id = c\\.freelancer_id/i);
    assert.match(migration, /ALTER FUNCTION public\\.get_worker_record\\(UUID\\) SET search_path = ''/i);
    assert.match(ownRecord, /c\\.client_id = v_uid/i);
});
