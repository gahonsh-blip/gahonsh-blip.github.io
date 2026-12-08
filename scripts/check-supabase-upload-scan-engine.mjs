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

const tableStart = schema.indexOf("CREATE TABLE IF NOT EXISTS public.file_transfers");
const table = schema.slice(tableStart, schema.indexOf(");", tableStart));
assert.match(table, /^\s*scan_engine TEXT,\s*$/m,
  "scan_engine must carry no column default the insert policy would reject");

console.log("Supabase upload neutral scan-engine metadata checks passed.");
