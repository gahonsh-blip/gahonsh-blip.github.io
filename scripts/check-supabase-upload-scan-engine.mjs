import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const source = readFileSync("supabase-client.js", "utf8");
const marker = source.indexOf("storage_provider: 'supabase'");
assert.notEqual(marker, -1, "Supabase upload metadata payload must exist");
const start = source.lastIndexOf("const payload = {", marker);
assert.notEqual(start, -1, "Supabase upload payload declaration must exist");
const end = source.indexOf("};", marker);
assert.notEqual(end, -1, "Supabase upload metadata payload must close");
const payload = source.slice(start, end + 2);

// No antivirus verdict exists at insert time. A literal engine label claims a
// scan that never ran, and the insert policy refuses the row outright.
assert.match(payload, /scan_engine:\s*null\b/,
  "new Supabase uploads must send scan_engine: null");
assert.doesNotMatch(payload, /scan_engine:\s*['"`]/,
  "new Supabase uploads must not name a scan engine before the scan runs");

const schema = readFileSync("docs/marketplace-schema.sql", "utf8");
const policyStart = schema.indexOf('CREATE POLICY "Participants can upload project files"');
assert.notEqual(policyStart, -1, "the file_transfers insert policy must exist");
const policy = schema.slice(policyStart, schema.indexOf(");", policyStart));
assert.match(policy, /scan_engine IS NULL/,
  "the insert policy must keep requiring scan_engine IS NULL");
assert.match(policy, /scan_status = 'pending'/,
  "the insert policy must only allow pending metadata");
assert.match(policy, /scan_detail IS NULL/);
assert.match(policy, /scan_report_url IS NULL/);
assert.match(policy, /scanned_at IS NULL/);

const tableStart = schema.indexOf("CREATE TABLE IF NOT EXISTS public.file_transfers");
const table = schema.slice(tableStart, schema.indexOf(");", tableStart));
assert.match(table, /^\s*scan_engine TEXT,\s*$/m,
  "scan_engine must carry no column default the insert policy would reject");

// The production repair is intentionally additive and idempotent. This guards
// against reintroducing the old permissive insert policy in a later migration.
const migration = readFileSync("supabase/migrations/20261209094000_harden_file_transfer_scan_insert.sql", "utf8");
for (const rule of [
  /DROP POLICY IF EXISTS file_transfers_insert/,
  /scan_status = 'pending'/,
  /scan_engine IS NULL/,
  /scan_detail IS NULL/,
  /scan_report_url IS NULL/,
  /scanned_at IS NULL/,
  /storage_path LIKE job_id::TEXT \|\| '\/%'/,
  /REVOKE UPDATE ON public\.file_transfers FROM authenticated/
]) assert.match(migration, rule, `migration must enforce ${rule}`);

console.log("Supabase upload scan-engine and metadata RLS checks passed.");
