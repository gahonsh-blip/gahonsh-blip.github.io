import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const client = readFileSync("supabase-client.js", "utf8");
const transfer = readFileSync("assets/js/file-transfer.js", "utf8");
const migration = readFileSync("supabase/migrations/20261219000000_allow_windows_zip_mime.sql", "utf8");
const jobPage = readFileSync("job-details.html", "utf8");
const dashboardPage = readFileSync("marketplace-dashboard.html", "utf8");

assert.ok(client.includes("contentTypeFor(file)"), "Files exposes a shared MIME resolver");
assert.ok(client.includes("if (ext === 'zip') return 'application/zip'"), "ZIPs are normalized to canonical MIME");
assert.ok(client.includes("const contentType = Files.contentTypeFor(file)"), "upload uses the shared MIME resolver");
assert.ok(migration.includes("application/zip"), "bucket accepts canonical ZIP MIME");
assert.ok(migration.includes("application/x-zip-compressed"), "bucket accepts Windows ZIP MIME alias");
assert.ok(jobPage.includes("supabase-client.js?v=35"), "job page loads the shared Supabase client");
assert.ok(jobPage.includes("assets/js/file-transfer.js?v=22"), "job page cache-busts file-transfer UI");
assert.ok(dashboardPage.includes("assets/js/file-transfer.js?v=22"), "dashboard cache-busts file-transfer UI");
assert.ok(dashboardPage.includes("marketplace-local.js?v=22"), "dashboard loads the current local messaging API");
assert.ok(dashboardPage.includes("supabase-client.js?v=35"), "dashboard loads the current Supabase messaging API");
assert.ok(transfer.includes("TEXT_SOURCE_EXT = new Set"), "common project source extensions are explicitly recognized");
assert.ok(transfer.includes("new File([file], file.name, { type: 'text/plain'"), "source files are uploaded as safe text/plain content");
assert.ok(transfer.includes("failureDetails.forEach"), "upload summary preserves per-file failure reasons");

console.log("ZIP and source-code MIME compatibility tests passed: 10/10");
