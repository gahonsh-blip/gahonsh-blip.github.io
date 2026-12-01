#!/usr/bin/env node
/* Builds one paste-ready SQL file from the migrations that are not yet live.
 *
 * The audit found migrations sitting in the repo but missing from the live
 * database, so "apply it" was ambiguous. This script concatenates the pending
 * ones in filename order with visible markers, so the owner pastes exactly one
 * block and can see which migration each section came from.
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PENDING = [
  '20261202000000_add_verification_and_timesheets.sql',
  '20261203000000_add_escrow_disputes_reports.sql',
  '20261203010000_p0_security_hardening.sql',
];
const dir = 'supabase/migrations';
const have = new Set(readdirSync(dir));
const missing = PENDING.filter((f) => !have.has(f));
if (missing.length) {
  console.error('Missing migration files:', missing.join(', '));
  process.exit(1);
}

let out = `-- Gahonsh marketplace: pending migrations, paste-ready\n-- Generated ${new Date().toISOString()} by scripts/build-apply-sql.mjs\n-- Apply in the Supabase SQL editor, top to bottom, once.\n\n`;
for (const f of PENDING) {
  const body = readFileSync(join(dir, f), 'utf8');
  out += `\n-- ==========================================================================\n-- ${f}\n-- ==========================================================================\n${body}\n`;
}
writeFileSync('supabase/apply/pending-migrations.sql', out);
console.log('wrote supabase/apply/pending-migrations.sql', out.length, 'bytes');
