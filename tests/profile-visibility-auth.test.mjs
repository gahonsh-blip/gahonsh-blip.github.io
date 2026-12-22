import fs from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const client = fs.readFileSync(new URL('../supabase-client.js', import.meta.url), 'utf8');
const authUi = fs.readFileSync(new URL('../auth.js', import.meta.url), 'utf8');
// This migration is intentionally staged in supabase/pending until reviewed
// and explicitly applied to production; tests must follow that release state.
const migration = fs.readFileSync(new URL('../supabase/migrations/20261222120000_add_profile_visibility_controls.sql', import.meta.url), 'utf8');

test('authentication hydrates private account profile through owner RPC only', () => {
    const block = client.slice(client.indexOf('async getCurrentUser()'), client.indexOf('async signUp('));
    assert.match(block, /client\.rpc\('get_my_profile'\)/);
    assert.doesNotMatch(block, /from\('profiles'\)/);
    assert.match(block, /profileError/);
});

test('profile reads and updates do not request revoked full-name column from base table', () => {
    const read = client.slice(client.indexOf('async getMyProfile()'), client.indexOf('async updateMyProfile('));
    const update = client.slice(client.indexOf('async updateMyProfile('), client.indexOf('async setProfileVisibility('));
    assert.match(read, /client\.rpc\('get_my_profile'\)/);
    assert.doesNotMatch(read, /from\('profiles'\)/);
    assert.match(update, /\.update\(safeUpdates\)[\s\S]*?\.eq\('id', user\.id\);/);
    assert.doesNotMatch(update, /\.select\([^)]*full_name/);
});

test('visibility RPC validates values and only changes the signed-in freelancer own profile', () => {
    assert.match(client, /async setProfileVisibility\(visibility\)/);
    assert.match(client, /client\.rpc\('set_my_profile_visibility', \{ p_visibility: value \}\)/);
    assert.match(migration, /profile_visibility IN \('public', 'members_only', 'private'\)/);
    assert.match(migration, /v_role IS DISTINCT FROM 'freelancer'/);
    assert.match(migration, /WHERE id = v_uid/);
    assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.set_my_profile_visibility\(TEXT\) TO authenticated/i);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.set_my_profile_visibility\(TEXT\) FROM PUBLIC, anon, authenticated/i);
});

test('database visibility matrix hides private profiles and limits public view', () => {
    assert.match(migration, /TO anon[\s\S]*?role = 'freelancer' AND profile_visibility = 'public'/i);
    assert.match(migration, /role = 'freelancer' AND profile_visibility IN \('public', 'members_only'\)/i);
    assert.match(migration, /p\.profile_visibility = 'public'[\s\S]*?p\.profile_visibility = 'members_only'[\s\S]*?p\.id = auth\.uid\(\)/i);
    assert.match(migration, /ALTER VIEW public\.public_profiles SET \(security_invoker = on\)/i);
});

test('profile editor exposes visibility controls to freelancers and persists changes', () => {
    assert.match(authUi, /id="profileVisibilityGroup"/);
    assert.match(authUi, /value="public"/);
    assert.match(authUi, /value="members_only"/);
    assert.match(authUi, /value="private"/);
    assert.match(authUi, /visibilityGroup\.style\.display = profile\.role === 'freelancer' \? 'block' : 'none'/);
    assert.match(authUi, /setProfileVisibility\(visibilitySelect\.value\)/);
});
