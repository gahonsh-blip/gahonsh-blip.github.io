#!/usr/bin/env node
/* Build a paste-ready migration bundle only from an explicit, recently
 * verified live migration inventory. A timestamp baseline is unsafe when
 * migrations have been applied through MCP with server-generated versions.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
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

const groups = ['applied', 'pending', 'blocked', 'superseded'];
const classified = new Map();
for (const group of groups) {
  if (!Array.isArray(status[group])) {
    console.error(`Refusing to build SQL: status.${group} must be an array.`);
    process.exit(1);
  }
  for (const file of status[group]) {
    if (classified.has(file)) {
      console.error(`Refusing to build SQL: migration is classified more than once: ${file}`);
      process.exit(1);
    }
    classified.set(file, group);
  }
}

const dir = join(ROOT, 'supabase', 'migrations');
const all = readdirSync(dir).filter((file) => file.endsWith('.sql')).sort();
const missing = [...classified.keys()].filter((file) => !all.includes(file));
const unclassified = all.filter((file) => !classified.has(file));
if (missing.length || unclassified.length) {
  console.error('Refusing to build SQL: migration inventory does not exactly cover the repository.');
  if (missing.length) console.error('Missing files: ' + missing.join(', '));
  if (unclassified.length) console.error('Unclassified files: ' + unclassified.join(', '));
  process.exit(1);
}

const pending = status.pending;
if (pending.some((file) => classified.get(file) !== 'pending')) {
  console.error('Refusing to build SQL: blocked or superseded migration entered pending list.');
  process.exit(1);
}

let output = `-- GAHONSH marketplace: verified pending migrations
-- Generated ${new Date().toISOString()} from migration-status.json
-- Project: ${PROJECT_ID}
-- Inventory verified at: ${status.verified_at}
--
-- Re-check the live migration ledger immediately before applying this file.
-- Do not apply this bundle if any listed migration has since been applied.
-- Blocked migrations are deliberately excluded:
${status.blocked.map((file) => `--   BLOCKED: ${file}`).join('\n')}
--
`;

if (!pending.length) {
  output += "SELECT 'No verified pending migrations in the current inventory.' AS status;\n";
} else {
  for (const file of pending) {
    output += `\n-- ==========================================================================
-- ${file}
-- ==========================================================================
${readFileSync(join(dir, file), 'utf8')}\n`;
  }
}

mkdirSync(join(ROOT, 'supabase', 'apply'), { recursive: true });
writeFileSync(OUTPUT_PATH, output);
console.log(`wrote ${OUTPUT_PATH} (${pending.length} verified pending, ${status.blocked.length} blocked)`);
