import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const client = readFileSync("supabase-client.js", "utf8");
const transfer = readFileSync("assets/js/file-transfer.js", "utf8");
const migration = readFileSync("supabase/migrations/20261219000000_allow_windows_zip_mime.sql", "utf8");
const jobPage = readFileSync("job-details.html", "utf8");

assert.match(client, /contentTypeFor\(file\)/, "Files exposes a shared MIME resolver");
assert.match(client, /if \(ext === 'zip'\) return 'application\/zip'/, "ZIPs are normalized to canonical MIME");
assert.match(client, /const contentType = Files\.contentTypeFor\(file\)/, "upload uses the shared MIME resolver");
assert.match(migration, /application\/zip/, "bucket accepts canonical ZIP MIME");
assert.match(migration, /application\/x-zip-compressed/, "bucket accepts Windows ZIP MIME alias");
assert.match(jobPage, /supabase-client\.js\?v=\d+/, "job page cache-busts Supabase client");
assert.match(jobPage, /assets\/js\/file-transfer\.js\?v=11/, "job page cache-busts file-transfer UI");

assert.match(client, /html: 'text\/plain'/, "HTML source uploads use the existing safe text/plain bucket MIME");
assert.match(client, /css: 'text\/plain'/, "CSS source uploads use the existing safe text/plain bucket MIME");
assert.match(client, /js: 'text\/plain'/, "JavaScript source uploads use the existing safe text/plain bucket MIME");
assert.match(jobPage, /supabase-client\.js\?v=27/, "job page cache-busts the MIME resolver");
console.log("ZIP and source-code MIME compatibility tests passed: 11/11");
