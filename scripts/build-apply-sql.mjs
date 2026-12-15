#!/usr/bin/env node
/* Build a paste-ready migration bundle only from an explicit, recently
 * verified live migration inventory. Never infer applied state from timestamps.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const STATUS_PATH = join(ROOT, 'supabase', 'apply', 'migration-status.json');
const OUTPUT_PATH = join(ROOT, 'supabase', 'apply', 'pending-migrations.sql');
const PROJECT_ID = 'evdpmombgymthzqegqwr';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

let status;
try {
  status = JSON.parse(readFileSync(STATUS_PATH, 'utf8'));
} catch (error) {
  console.error('Refusing to build SQL: missing/invalid supabase/apply/migration-status.json.');
  console.error(error.message);
  process.exit(1);
}
if (status.project_id !== PROJECT_ID) {
  console.error(`Refusing to build SQL for unexpected project: ${status.project_id}`);
  process.exit(1);
}
const verifiedAt = Date.parse(status.verified_at || '');
if (!Number.isFinite(verifiedAt) || verifiedAt > Date.now() + 60 * 60 * 1000 || Date.now() - verifiedAt > MAX_AGE_MS) {
  console.error('Refusing to build SQL: migration inventory is missing, future-dated, or older than 7 days. Reconcile it with the live Supabase ledger first.');
  process.exit(1);
}

for (const group of ['applied', 'pending', 'blocked', 'superseded']) {
  if (!Array.isArray(status[group])) {
    console.error(`Refusing to build SQL: status.${group} must be an array.`);
    process.exit(1);
  }
}
const seen = new Set();
for (const group of ['applied', 'pending', 'blocked', 'superseded']) {
  for (const file of status[group]) {
    if (seen.has(file)) {
      console.error(`Refusing to build SQL: migration is classified more than once: ${file}`);
      process.exit(1);
    }
    seen.add(file);
  }
}

const migrationsDir = join(ROOT, 'supabase', 'migrations');
const activeMigrations = readdirSync(migrationsDir).filter((file) => file.endsWith('.sql')).sort();
const applied = [...status.applied].sort();
if (JSON.stringify(activeMigrations) !== JSON.stringify(applied)) {
  console.error('Refusing to build SQL: supabase/migrations must contain only the exact live-applied migration files.');
  console.error('Active folder: ' + activeMigrations.join(', '));
  console.error('Applied inventory: ' + applied.join(', '));
  process.exit(1);
}

for (const [group, prefix] of [
  ['pending', 'supabase/pending/'],
  ['blocked', 'supabase/blocked/'],
  ['superseded', 'supabase/archive/']
]) {
  for (const file of status[group]) {
    if (!file.startsWith(prefix) || !existsSync(join(ROOT, file))) {
      console.error(`Refusing to build SQL: ${group} file must exist under ${prefix}: ${file}`);
      process.exit(1);
    }
  }
}

let output = `-- GAHONSH marketplace: verified pending migrations
-- Generated ${new Date().toISOString()} from migration-status.json
-- Project: ${PROJECT_ID}
-- Inventory verified at: ${status.verified_at}
--
-- Re-check the live migration ledger immediately before applying this file.
-- Only files under supabase/pending/ are eligible for this bundle.
-- Blocked (never auto-apply):
${status.blocked.map((file) => `--   BLOCKED: ${file}`).join('\n')}
-- Superseded/archive (never auto-apply):
${status.superseded.map((file) => `--   ARCHIVED: ${file}`).join('\n')}
--
`;

if (!status.pending.length) {
  output += "SELECT 'No verified pending migrations in the current inventory.' AS status;\n";
} else {
  for (const file of status.pending) {
    output += `\n-- ==========================================================================
-- ${file}
-- ==========================================================================
${readFileSync(join(ROOT, file), 'utf8')}\n`;
  }
}
mkdirSync(join(ROOT, 'supabase', 'apply'), { recursive: true });
writeFileSync(OUTPUT_PATH, output);
console.log(`wrote ${OUTPUT_PATH} (${status.pending.length} verified pending, ${status.blocked.length} blocked)`);
