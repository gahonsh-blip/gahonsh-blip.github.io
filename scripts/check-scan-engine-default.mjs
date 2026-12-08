import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migration = readFileSync(
  "supabase/migrations/20261208223000_neutral_file_scan_engine_default.sql",
  "utf8"
);
assert.match(migration, /ALTER COLUMN scan_engine SET DEFAULT 'not_scanned'/);
assert.match(migration, /not_scanned means no engine has recorded a verdict/i);
assert.doesNotMatch(migration, /UPDATE\s+public\.file_transfers/i, "historical verdict metadata must not be rewritten");
assert.doesNotMatch(migration, /DROP\s+POLICY|CREATE\s+POLICY|GRANT\s|REVOKE\s/i, "this metadata-default correction must not alter authorization");
console.log("file scan-engine default regression checks passed");
