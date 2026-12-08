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
assert.match(payload, /storage_provider:\s*'supabase'/);
assert.match(payload, /scan_engine:\s*'not_scanned'/,
  "new Supabase uploads must not inherit the legacy virustotal database default");
assert.doesNotMatch(payload, /scan_engine:\s*'virustotal'/i);
console.log("Supabase upload neutral scan-engine metadata checks passed.");
