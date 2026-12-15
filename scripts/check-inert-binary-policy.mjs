import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const ui = readFileSync('assets/js/file-transfer.js', 'utf8');
const client = readFileSync('supabase-client.js', 'utf8');
const worker = readFileSync('cloudflare/file-transfer-worker/worker.js', 'utf8');
const migration = readFileSync('supabase/migrations/20261211070909_expand_job_attachment_binary_mime_types_20261211.sql', 'utf8');

const extensions = ['mp3','wav','ogg','m4a','flac','mp4','mov','avi','webm','mkv','psd','ai','eps','tif','tiff','heic','parquet','feather','avro','ndjson','sqlite'];
for (const ext of extensions) {
  assert.ok(ui.includes(ext + ": 'binary'"), 'Browser must classify .' + ext + ' as inert binary');
  assert.match(client, new RegExp('\\b' + ext + ':'));
  assert.ok(worker.includes('"' + ext + '"'), 'Worker must recognize .' + ext);
}
assert.match(ui, /: 'binary'\);/,'unknown extensions use the inert binary validation family');
assert.match(client, /return FILE_MIME_BY_EXT\[ext\] \|\| 'application\/octet-stream'/);
assert.match(worker, /contentType="application\/octet-stream"/);
assert.match(worker, /const BINARY_SIGNATURES =/);
assert.match(worker, /Binary file signature does not match its extension/);
assert.match(worker, /X-Content-Type-Options.*nosniff/);
assert.match(worker, /Content-Disposition.*attachment/);
assert.match(worker, /BLOCKED\.has\(fileExt\(name\)\)/);
assert.match(worker, /BLOCKED = new Set\([^\n]*"class"/, 'compiled Java bytecode remains blocked');
assert.match(migration, /'application\/octet-stream'/);
assert.match(migration, /'audio\/mpeg'/);
assert.match(migration, /'video\/mp4'/);
assert.match(migration, /'application\/vnd\.apache\.parquet'/);
assert.doesNotMatch(migration, /file_size_limit\s*=/i, 'legacy 25 MiB limit is not widened');
console.log('Inert binary format policy checks passed.');
