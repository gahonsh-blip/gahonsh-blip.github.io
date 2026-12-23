import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const client = readFileSync("supabase-client.js", "utf8");
const ui = readFileSync("assets/js/file-transfer.js", "utf8");

assert.match(client, /async retryScan\(id\)/, "Files exposes a manual retry method");
assert.match(client, /storage_provider !== 'supabase'/, "manual retry cannot send R2 rows to the legacy Storage scanner");
assert.match(client, /functions\.invoke\([\s\S]{0,160}scan-file-transfer/, "retry calls the authenticated scanner Edge Function");
assert.match(client, /uploaded_by !== user\.id/, "only the uploader can request a retry");
assert.match(ui, /Retry scan/, "pending file rows expose a Retry scan action");
assert.match(ui, /record\.storage_provider !== 'r2' \|\| r2QueueReady/, "R2 retry remains hidden until its live Queue consumer is activated");
assert.match(ui, /record\.uploaded_by === currentUser\.id/, "the retry action is only shown to the uploader");
assert.match(ui, /doRetryScan\(record\.id/, "retry action is wired to a visible click handler");

console.log("file-transfer pending retry checks passed");
