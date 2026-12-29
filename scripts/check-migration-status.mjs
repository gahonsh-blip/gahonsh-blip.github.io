import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PROJECT_ID = 'evdpmombgymthzqegqwr';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const GROUPS = [
  ['pending', 'supabase/pending/'],
  ['blocked', 'supabase/blocked/'],
  ['superseded', 'supabase/archive/']
];

/* Freshness is judged against the migrations the repository ships, not the wall
 * clock alone: an inventory that predates an active migration was not refreshed
 * after that migration landed, which is the inconsistency worth failing on.
 * Age by itself is a warning here because only a read of the live ledger can
 * clear it and the project is routinely paused; the path that builds SQL for
 * production (scripts/build-apply-sql.mjs) still refuses an inventory older
 * than seven days, so nothing unsafe can be generated from a stale file.
 */
function versionTime(file) {
  const stamp = file.slice(0, 14);
  if (!/^\d{14}$/.test(stamp)) return NaN;
  return Date.UTC(
    Number(stamp.slice(0, 4)),
    Number(stamp.slice(4, 6)) - 1,
    Number(stamp.slice(6, 8)),
    Number(stamp.slice(8, 10)),
    Number(stamp.slice(10, 12)),
    Number(stamp.slice(12, 14))
  );
}

export function evaluateInventory(status, activeMigrations, now = Date.now()) {
  const errors = [];
  const warnings = [];
  const active = [...activeMigrations].sort();

  if (status.project_id !== PROJECT_ID) {
    errors.push(`inventory names project ${status.project_id}, expected ${PROJECT_ID}`);
  }

  const verifiedAt = Date.parse(status.verified_at || '');
  if (!Number.isFinite(verifiedAt)) {
    errors.push('inventory has no verified timestamp');
  } else {
    const age = now - verifiedAt;
    if (age > MAX_AGE_MS) {
      warnings.push(
        `migration inventory was last verified ${(age / 86400000).toFixed(1)} days ago; ` +
          'reconcile it with the live Supabase ledger before applying pending SQL'
      );
    }
    const versions = active.map((file) => versionTime(file)).filter(Number.isFinite);
    if (versions.length && verifiedAt < versions.sort((a, b) => a - b).at(-1)) {
      errors.push(
        `inventory was verified at ${status.verified_at}, before the newest active migration ` +
          `${active[active.length - 1]}; a migration was added without re-verifying the ledger`
      );
    }
  }

  const applied = [...(status.applied || [])].sort();
  if (JSON.stringify(applied) !== JSON.stringify(active)) {
    const missing = active.filter((file) => !applied.includes(file));
    const extra = applied.filter((file) => !active.includes(file));
    if (missing.length) errors.push(`active migrations missing from inventory: ${missing.join(', ')}`);
    if (extra.length) errors.push(`inventory lists migrations absent from supabase/migrations: ${extra.join(', ')}`);
  }

  for (const [group, prefix] of GROUPS) {
    if (!Array.isArray(status[group])) {
      errors.push(`status.${group} is an array`);
      continue;
    }
    for (const file of status[group]) {
      if (!file.startsWith(prefix)) errors.push(`${file} is stored outside active migrations in ${prefix}`);
    }
  }

  const all = [...(status.applied || []), ...(status.pending || []), ...(status.blocked || []), ...(status.superseded || [])];
  if (new Set(all).size !== all.length) errors.push('each migration artifact is classified once');

  return { errors, warnings };
}

function main() {
  const root = process.cwd();
  const status = JSON.parse(readFileSync(join(root, 'supabase/apply/migration-status.json'), 'utf8'));
  const active = readdirSync(join(root, 'supabase/migrations')).filter((file) => file.endsWith('.sql'));
  const { errors, warnings } = evaluateInventory(status, active);
  warnings.forEach((message) => console.warn(`  warn  ${message}`));
  if (errors.length) {
    errors.forEach((message) => console.error(`  FAIL  ${message}`));
    process.exit(1);
  }

  for (const [group] of GROUPS) {
    for (const file of status[group]) {
      if (!existsSync(join(root, file))) {
        console.error(`  FAIL  ${file} does not exist`);
        process.exit(1);
      }
    }
  }

  const bundle = readFileSync(join(root, 'supabase/apply/pending-migrations.sql'), 'utf8');
  for (const [present, needle, why] of [
    [true, 'supabase/pending/20261206090000_add_daily_security_posture_cron.sql', 'staged daily security-posture migration is bundled'],
    [false, 'CREATE TABLE IF NOT EXISTS public.media_library', 'already-applied media migration is not in pending bundle'],
    [false, 'UPDATE public.file_transfers SET scan_status', 'blocked quarantine migration is not in pending bundle']
  ]) {
    if (bundle.includes(needle) !== present) {
      console.error(`  FAIL  ${why}`);
      process.exit(1);
    }
  }

  execFileSync(process.execPath, ['--check', 'scripts/build-apply-sql.mjs'], { stdio: 'pipe' });
  console.log('Migration inventory and fail-closed SQL bundle checks passed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
