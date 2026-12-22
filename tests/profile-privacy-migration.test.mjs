import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const migration = readFileSync(
    'supabase/migrations/20261222100011_align_marketplace_profile_privacy.sql',
    'utf8'
);

test('public directory is limited to freelancer rows and uses masked display names', () => {
    assert.match(migration, /public_display_name\s+AS full_name/i);
    assert.match(migration, /WHERE p\.role = 'freelancer'/i);
    assert.match(migration, /security_invoker\s*=\s*on/i);
    assert.ok(migration.includes('REVOKE SELECT (full_name) ON public.profiles FROM anon, authenticated'));
    assert.ok(migration.includes('DROP POLICY IF EXISTS "Public can view basic profiles" ON public.profiles'));
    assert.match(migration, /profiles_public_read[\s\S]*?TO anon[\s\S]*?role = 'freelancer'/i);
    assert.match(migration, /NULL::text AS company_name[\s\S]*?NULL::text AS company_description/i);
});

test('anonymous client-record RPC access is revoked and requires an authenticated caller', () => {
    assert.match(migration, /IF v_uid IS NULL THEN[\s\S]*?Authentication required/i);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.get_client_record\(UUID\) FROM PUBLIC, anon/i);
    assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.get_client_record\(UUID\) TO authenticated/i);
});

test('client RPC returns no company identity and requires a current relationship', () => {
    const clientStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.get_client_record');
    const clientEnd = migration.indexOf('REVOKE ALL ON FUNCTION public.get_client_record', clientStart);
    const clientFn = migration.slice(clientStart, clientEnd);
    assert.ok(clientFn, 'get_client_record definition must exist');
    for (const privateField of ['company_name', 'company_industry', 'company_size', 'company_website', 'company_description', 'email', 'phone_number']) {
        assert.ok(!clientFn.includes(privateField), 'client RPC must not expose ' + privateField);
    }
    assert.match(clientFn, /'full_name', split_part\(btrim\(p\.full_name\), ' ', 1\)/);
    assert.match(clientFn, /SET search_path = ''/i);
    assert.match(clientFn, /p_client_id IS DISTINCT FROM v_uid/i);
    assert.match(clientFn, /public\.proposals[\s\S]*?pr\.freelancer_id = v_uid/i);
    assert.match(clientFn, /pr\.status IN \('submitted', 'shortlisted', 'accepted'\)/i);
    assert.match(clientFn, /public\.contracts[\s\S]*?c\.freelancer_id = v_uid/i);
    assert.match(clientFn, /THEN\s+RETURN NULL/i);
});

test('owner profile RPC is authenticated and self-only after direct full-name access is revoked', () => {
    const ownProfileStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.get_my_profile()');
    const ownProfileEnd = migration.indexOf('REVOKE ALL ON FUNCTION public.get_my_profile()', ownProfileStart);
    const ownProfile = migration.slice(ownProfileStart, ownProfileEnd);
    assert.ok(ownProfileStart >= 0 && ownProfileEnd > ownProfileStart, 'get_my_profile definition must exist');
    assert.match(ownProfile, /SECURITY DEFINER/i);
    assert.match(ownProfile, /SET search_path = ''/i);
    assert.match(ownProfile, /IF v_uid IS NULL THEN/i);
    assert.match(ownProfile, /WHERE p\.id = v_uid/i);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.get_my_profile\(\) FROM PUBLIC, anon, authenticated/i);
    assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.get_my_profile\(\) TO authenticated/i);
});

test('private own-record RPC stays authenticated and returns hired freelancer identity only to the owner', () => {
    const ownRecordStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.get_my_record()');
    const ownRecordEnd = migration.indexOf('REVOKE ALL ON FUNCTION public.get_my_record()', ownRecordStart);
    const ownRecord = migration.slice(ownRecordStart, ownRecordEnd);
    assert.ok(ownRecord, 'get_my_record definition must exist');
    assert.match(ownRecord, /SET search_path = ''/i);
    assert.match(ownRecord, /LEFT JOIN public\.profiles f ON f\.id = c\.freelancer_id/i);
    assert.match(ownRecord, /c\.client_id = v_uid/i);
    assert.match(migration, /ALTER FUNCTION public\.get_worker_record\(UUID\) SET search_path = ''/i);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.get_my_record\(\) FROM PUBLIC, anon/i);
    assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.get_my_record\(\) TO authenticated/i);
});
