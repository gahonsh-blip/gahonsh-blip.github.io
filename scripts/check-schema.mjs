#!/usr/bin/env node
/**
 * Schema drift check.
 *
 * The marketplace talks to Supabase through PostgREST, so every
 * `.from('x')` / `.rpc('x')` call and every `/rest/v1/x` URL in the client is
 * a hard dependency on an object in `docs/marketplace-schema.sql`. If one is
 * missing the request 404s at runtime, which is exactly the class of bug that
 * shipped `contact_messages` and `admin_overview` missing from the schema.
 *
 * This check fails when the client references a table, view or function the
 * committed schema does not create.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA_FILE = join(ROOT, 'docs', 'marketplace-schema.sql');

const SKIP_DIRS = new Set(['node_modules', '.git', '.agents', 'docs']);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(html|js|mjs)$/.test(entry) && !entry.startsWith('check-')) out.push(full);
  }
  return out;
}

const schema = readFileSync(SCHEMA_FILE, 'utf8');

const schemaObjects = new Set();
for (const m of schema.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\.([a-z_]+)/gi)) {
  schemaObjects.add(m[1].toLowerCase());
}
for (const m of schema.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:VIEW|FUNCTION)\s+public\.([a-z_]+)/gi)) {
  schemaObjects.add(m[1].toLowerCase());
}

// Include function declarations from applied, pending and blocked migration
// files. The schema reference document is a concise baseline; migrations are
// the authoritative source for later RPC additions and replacements.
for (const folder of ['migrations', 'pending', 'blocked']) {
  const migrationDir = join(ROOT, 'supabase', folder);
  if (!existsSync(migrationDir)) continue;
  for (const name of readdirSync(migrationDir).filter((entry) => entry.endsWith('.sql'))) {
    const migrationSql = readFileSync(join(migrationDir, name), 'utf8');
    for (const m of migrationSql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.([a-z_]+)/gi)) {
      schemaObjects.add(m[1].toLowerCase());
    }
  }
}

const CALL_RE = /\.from\(\s*['"`]([a-z_]+)['"`]\s*\)|\.rpc\(\s*['"`]([a-z_]+)['"`]/g;
const REST_RE = /\/rest\/v1\/(?!rpc(?:\/|$|\?))([a-z_][a-z0-9_]*)/g;

/**
 * `.storage.from('bucket')` names a Storage bucket, not a PostgREST table. The
 * chain is often split across lines (`admin.storage\n  .from("resumes")`).
 */
function isStorageBucket(text, index) {
  return /\.storage\s*$/.test(text.slice(Math.max(0, index - 40), index));
}

// Regression guard: a raw PostgREST RPC URL names a function, not a table.
// It used to be captured as a table called `rpc` and skipped by name.
{
  const fixture = 'fetch(url + "/rest/v1/rpc/finalize_r2_file_scan")';
  if ([...fixture.matchAll(REST_RE)].length) {
    console.error('check:schema FAILED — /rest/v1/rpc/ was parsed as a table reference');
    process.exit(1);
  }
}

// Regression guard: a Storage bucket is not a PostgREST table. Reading
// `admin.storage.from("resumes").list(...)` as a table made `check:live`
// report a phantom `resumes` table as missing on every run.
{
  const fixture = 'const { data } = await admin.storage\n      .from("resumes").list(id);';
  const captured = [...fixture.matchAll(CALL_RE)]
    .filter((m) => m[1] && !isStorageBucket(fixture, m.index))
    .map((m) => m[1]);
  if (captured.length) {
    console.error(`check:schema FAILED — a Storage bucket was parsed as a table (${captured.join(', ')})`);
    process.exit(1);
  }
  const liveSrc = readFileSync(join(ROOT, 'scripts', 'check-live-backend.mjs'), 'utf8');
  if (!liveSrc.includes('isStorageBucket(text, m.index)')) {
    console.error('check:schema FAILED — check-live-backend.mjs no longer skips Storage buckets');
    process.exit(1);
  }
}

const problems = [];
let refs = 0;

for (const file of walk(ROOT)) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(ROOT, file);
  const lines = text.split('\n');

  const check = (name, index) => {
    const lower = name.toLowerCase();
    if (lower === 'rpc') return;
    refs += 1;
    if (!schemaObjects.has(lower)) {
      const line = text.slice(0, index).split('\n').length;
      problems.push(`${rel}:${line} references "${name}" which docs/marketplace-schema.sql does not create`);
      void lines;
    }
  };

  for (const m of text.matchAll(CALL_RE)) {
    if (m[1] && isStorageBucket(text, m.index)) continue;
    check(m[1] || m[2], m.index);
  }
  for (const m of text.matchAll(REST_RE)) check(m[1], m.index);
}

// ---------------------------------------------------------------------------
// Ambiguous embedded relations.
//
// PostgREST answers `PGRST201` (HTTP 300) when an embedded relation could mean
// more than one foreign key. `jobs` and `profiles` are linked twice: directly
// through `jobs.client_id`, and again through `saved_jobs`, which the client
// uses as a junction table — so `client:profiles(...)` silently killed the jobs
// feed, the job details page and the saved-jobs list. `invitations` points at
// `profiles` through both `client_id` and `freelancer_id`, which broke the
// invitation tabs. The fix is an explicit hint: `client:profiles!jobs_client_id_fkey(...)`.
// This walk never runs in the test suite unless it is here, because the query
// is a template string no type checker reads.
// ---------------------------------------------------------------------------

// Column FKs need their table: walk the CREATE TABLE blocks in order.
const tableBlocks = [...schema.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\.([a-z_]+)\s*\(([\s\S]*?)\n\);/gi)];
const fkEdges = [];
for (const block of tableBlocks) {
  const table = block[1].toLowerCase();
  for (const line of block[2].split('\n')) {
    const fk = /^\s*([a-z_]+)\s+UUID[^,]*REFERENCES\s+public\.([a-z_]+)\s*\(/i.exec(line);
    if (fk) fkEdges.push({ from: table, to: fk[2].toLowerCase(), column: fk[1].toLowerCase() });
  }
}
for (const m of schema.matchAll(/ALTER\s+TABLE\s+public\.([a-z_]+)[\s\S]{0,200}?FOREIGN\s+KEY\s*\(([a-z_]+)\)\s*REFERENCES\s+public\.([a-z_]+)/gi)) {
  fkEdges.push({ from: m[1].toLowerCase(), to: m[3].toLowerCase(), column: m[2].toLowerCase() });
}

const countFks = (from, to) => fkEdges.filter(e => e.from === from && e.to === to).length;
const junctions = (a, b) => {
  const names = new Set(fkEdges.map(e => e.from));
  return [...names].some(t => t !== a && t !== b &&
    fkEdges.some(e => e.from === t && e.to === a) && fkEdges.some(e => e.from === t && e.to === b));
};
const isAmbiguous = (parent, child) =>
  countFks(parent, child) > 1 || countFks(child, parent) > 1 ||
  junctions(parent, child) || junctions(child, parent);

const EMBED_RE = /(?:([a-z_]+)\s*:\s*)?([a-z_]+)\s*(?:!([a-z_]+))?\s*\(/g;
const FROM_RE = /\.from\(\s*['"`]([a-z_]+)['"`]\s*\)/g;

for (const file of walk(ROOT)) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(ROOT, file);

  // Ranges of every embed body, so a nested embed can find its parent.
  const embedRanges = [];
  for (const m of text.matchAll(EMBED_RE)) {
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let end = -1;
    for (let i = open; i < text.length && i < open + 4000; i++) {
      if (text[i] === '(') depth += 1;
      else if (text[i] === ')') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end > open) {
      embedRanges.push({ start: open, end, alias: m[1], table: m[2].toLowerCase(), hint: m[3], index: m.index });
    }
  }

  for (const embed of embedRanges) {
    if (!fkEdges.some(e => e.to === embed.table)) continue; // no FK target: not an embed we can judge
    const parentEmbed = embedRanges
      .filter(o => o !== embed && o.start < embed.start && o.end > embed.end)
      .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
    let parent = parentEmbed ? parentEmbed.table : null;
    if (!parent) {
      for (const m of text.matchAll(FROM_RE)) {
        if (m.index < embed.index) parent = m[1].toLowerCase();
        else break;
      }
    }
    if (!parent || parent === embed.table) continue;
    if (!isAmbiguous(parent, embed.table)) continue;
    if (embed.hint && embed.hint !== 'inner' && embed.hint !== 'left') continue;
    const line = text.slice(0, embed.index).split('\n').length;
    problems.push(`${rel}:${line} embeds "${embed.table}" from "${parent}" without an FK hint — ` +
      `PostgREST returns PGRST201 when more than one relationship links them ` +
      `(use ${embed.alias || embed.table}:${embed.table}!<constraint>_fkey(...))`);
  }
}

// A private table embedded in a public read poisons the whole response: anon
// gets 42501, not an empty list, so every signed-out visitor saw "Project
// unavailable" on a live job. Attachments are fetched separately in
// getJobById; the embed must not come back.
const clientSource = readFileSync(join(ROOT, 'supabase-client.js'), 'utf8');
if (/attachments\s*:\s*job_attachments/.test(clientSource)) {
  problems.push('supabase-client.js embeds private job_attachments in the public job read — ' +
    'anon receives 42501 and the job page reports "Project unavailable"; fetch attachments separately');
}
// A live project can have public_profiles without the matching column grants
// after a partial migration. Embedding profiles (or the view) makes PostgREST
// reject the whole jobs query with 42501, so every client post disappears from
// Find Work. Read the client record separately instead.
if (/client:\s*(?:public_)?profiles!jobs_client_id_fkey/.test(clientSource)) {
  problems.push('supabase-client.js embeds profiles in a public job read — a project missing the ' +
    'directory column grants returns 42501 and the whole jobs feed disappears; use attachClientProfiles()');
}

// The proposal counter is maintained by a SECURITY DEFINER trigger. The job
// mutation guard must not overwrite that trigger's value, and browser roles
// must not be able to write the derived column directly.
const jobMutation = schema.match(/CREATE OR REPLACE FUNCTION public\.validate_job_mutation\(\)[\s\S]*?\$\$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;/i);
if (!jobMutation) {
  problems.push('validate_job_mutation() is missing from the marketplace schema');
} else if (/NEW\.proposals_count\s*:=\s*OLD\.proposals_count/i.test(jobMutation[0])) {
  problems.push('validate_job_mutation() overwrites the proposal counter trigger; do not reset proposals_count in the row guard');
}
if (!/REVOKE UPDATE ON public\.jobs FROM PUBLIC, anon, authenticated;/i.test(schema)) {
  problems.push('jobs still grants table-level UPDATE to browser roles');
}
if (!/REVOKE UPDATE\s*\(id, client_id, proposals_count, created_at, updated_at\)\s*ON public\.jobs FROM PUBLIC, anon, authenticated;/i.test(schema)) {
  problems.push('immutable job columns are not explicitly protected from browser UPDATE');
}
const jobUpdateGrant = schema.match(/GRANT UPDATE\s*\(([^)]*)\)\s*ON public\.jobs TO authenticated;/i);
if (!jobUpdateGrant) {
  problems.push('safe job UPDATE column allow-list is missing');
} else if (/\b(id|client_id|proposals_count|created_at|updated_at)\b/i.test(jobUpdateGrant[1])) {
  problems.push('safe job UPDATE grant includes an immutable or derived column');
}

if (problems.length) {
  console.error(`schema check FAILED: ${problems.length} unresolved reference(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`schema check passed: ${refs} client reference(s) resolved against ${schemaObjects.size} schema object(s).`);
