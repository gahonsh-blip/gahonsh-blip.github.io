import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = process.cwd();
const status = JSON.parse(readFileSync(join(root, 'supabase/apply/migration-status.json'), 'utf8'));
assert.equal(status.project_id, 'evdpmombgymthzqegqwr');
assert.ok(Number.isFinite(Date.parse(status.verified_at)), 'migration inventory has a verified timestamp');
assert.ok(Date.now() - Date.parse(status.verified_at) <= 7 * 24 * 60 * 60 * 1000, 'migration inventory is refreshed within seven days');

const groups = ['applied', 'pending', 'blocked', 'superseded'];
const classified = new Map();
for (const group of groups) {
  assert.ok(Array.isArray(status[group]), `status.${group} is an array`);
  for (const file of status[group]) {
    assert.ok(!classified.has(file), `${file} is classified once`);
    classified.set(file, group);
  }
}
const local = readdirSync(join(root, 'supabase/migrations')).filter((file) => file.endsWith('.sql')).sort();
assert.deepEqual([...classified.keys()].sort(), local, 'every repository migration has exactly one live status');
assert.ok(status.blocked.includes('20261207010000_add_clamav_async_quarantine.sql'));
assert.ok(!status.pending.includes('20261207010000_add_clamav_async_quarantine.sql'));
assert.ok(status.pending.every((file) => classified.get(file) === 'pending'));

const bundle = readFileSync(join(root, 'supabase/apply/pending-migrations.sql'), 'utf8');
assert.ok(bundle.includes('20261206090000_add_daily_security_posture_cron.sql'));
assert.ok(!bundle.includes('CREATE TABLE IF NOT EXISTS public.media_library'), 'already-applied media migration is not in pending bundle');
assert.ok(!bundle.includes('UPDATE public.file_transfers SET scan_status'), 'blocked quarantine migration is not in pending bundle');
execFileSync(process.execPath, ['--check', 'scripts/build-apply-sql.mjs'], { stdio: 'pipe' });
console.log('Migration inventory and fail-closed SQL bundle checks passed.');
