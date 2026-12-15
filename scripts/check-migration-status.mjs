import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = process.cwd();
const status = JSON.parse(readFileSync(join(root, 'supabase/apply/migration-status.json'), 'utf8'));
assert.equal(status.project_id, 'evdpmombgymthzqegqwr');
assert.ok(Number.isFinite(Date.parse(status.verified_at)), 'migration inventory has a verified timestamp');
assert.ok(Date.now() - Date.parse(status.verified_at) <= 7 * 24 * 60 * 60 * 1000, 'migration inventory is refreshed within seven days');

const active = readdirSync(join(root, 'supabase/migrations')).filter((file) => file.endsWith('.sql')).sort();
assert.deepEqual([...status.applied].sort(), active, 'active migrations folder contains only files confirmed applied in live Supabase');

for (const [group, prefix] of [
  ['pending', 'supabase/pending/'],
  ['blocked', 'supabase/blocked/'],
  ['superseded', 'supabase/archive/']
]) {
  assert.ok(Array.isArray(status[group]), `status.${group} is an array`);
  for (const file of status[group]) {
    assert.ok(file.startsWith(prefix), `${file} is stored outside active migrations in ${prefix}`);
    assert.ok(existsSync(join(root, file)), `${file} exists`);
  }
}
const all = [...status.applied, ...status.pending, ...status.blocked, ...status.superseded];
assert.equal(new Set(all).size, all.length, 'each migration artifact is classified once');

const bundle = readFileSync(join(root, 'supabase/apply/pending-migrations.sql'), 'utf8');
assert.ok(bundle.includes('supabase/pending/20261206090000_add_daily_security_posture_cron.sql'));
assert.ok(!bundle.includes('CREATE TABLE IF NOT EXISTS public.media_library'), 'already-applied media migration is not in pending bundle');
assert.ok(!bundle.includes('UPDATE public.file_transfers SET scan_status'), 'blocked quarantine migration is not in pending bundle');
execFileSync(process.execPath, ['--check', 'scripts/build-apply-sql.mjs'], { stdio: 'pipe' });
console.log('Migration inventory and fail-closed SQL bundle checks passed.');
