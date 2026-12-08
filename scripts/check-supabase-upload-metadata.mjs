import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const client = readFileSync("supabase-client.js", "utf8");
const migration = readFileSync(
  "supabase/migrations/20261208223000_neutral_file_scan_engine_default.sql",
  "utf8"
);
const payloadStart = client.indexOf("const payload = {", client.indexOf("storage_provider: 'supabase'") - 1200);
assert.notEqual(payloadStart, -1, "Supabase upload payload must exist");
const payloadEnd = client.indexOf("\n            };", payloadStart);
assert.notEqual(payloadEnd, -1, "Supabase upload payload must close");
const payload = client.slice(payloadStart, payloadEnd);
assert.match(payload, /storage_provider:\s*'supabase'/);
assert.match(payload, /scan_engine:\s*null/, "legacy Supabase uploads must explicitly satisfy the INSERT policy after the neutral DB default is applied");
assert.match(migration, /ALTER COLUMN scan_engine SET DEFAULT 'not_scanned'/);
console.log("Supabase upload metadata compatibility checks passed");
