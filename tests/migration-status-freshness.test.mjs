import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateInventory } from '../scripts/check-migration-status.mjs';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-23T09:00:00.000Z');
const active = [
  '20261222100011_align_marketplace_profile_privacy.sql',
  '20261222143936_grant_profile_visibility_rls_column_20261222.sql'
];

function inventory(overrides = {}) {
  return {
    project_id: 'evdpmombgymthzqegqwr',
    verified_at: '2026-12-22T14:45:00.000Z',
    applied: [...active],
    pending: ['supabase/pending/20261206090000_add_daily_security_posture_cron.sql'],
    blocked: ['supabase/blocked/20261207010000_add_clamav_async_quarantine.sql'],
    superseded: ['supabase/archive/superseded/20261124000000_harden_profiles_read_access.sql'],
    ...overrides
  };
}

test('an aged but consistent inventory warns instead of failing the suite', () => {
  const { errors, warnings } = evaluateInventory(inventory(), active, NOW + 30 * DAY);
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /3[01]\.\d days ago/);
});

test('a fresh, consistent inventory is silent', () => {
  const { errors, warnings } = evaluateInventory(inventory(), active, NOW);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test('an inventory verified before the newest active migration fails', () => {
  const { errors } = evaluateInventory(inventory({ verified_at: '2026-12-22T10:00:00.000Z' }), active, NOW);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /before the newest active migration/);
});

test('an active migration missing from the inventory fails', () => {
  const { errors } = evaluateInventory(inventory({ applied: [active[0]] }), active, NOW);
  assert.match(errors.join(' '), /missing from inventory/);
});

test('a migration classified twice fails', () => {
  const { errors } = evaluateInventory(inventory({ applied: [...active, active[0]] }), active, NOW);
  assert.match(errors.join(' '), /classified once/);
});

test('the repository inventory is internally consistent', () => {
  const status = JSON.parse(readFileSync('supabase/apply/migration-status.json', 'utf8'));
  const shipped = readdirSync('supabase/migrations').filter((file) => file.endsWith('.sql'));
  assert.deepEqual(evaluateInventory(status, shipped, NOW).errors, []);
});
