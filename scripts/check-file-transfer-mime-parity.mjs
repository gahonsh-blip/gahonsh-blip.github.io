import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const client = readFileSync('supabase-client.js', 'utf8');
const migration = readFileSync(
    'supabase/migrations/20261213110000_expand_file_transfer_metadata_mime_types.sql',
    'utf8'
);

const start = client.indexOf('const FILE_MIME_BY_EXT = {');
assert.ok(start >= 0, 'FILE_MIME_BY_EXT must exist');
const end = client.indexOf('\n    };', start);
assert.ok(end > start, 'FILE_MIME_BY_EXT must be closed');
const map = client.slice(start, end);
const mappedTypes = [...map.matchAll(/:\s*'([^']+)'/g)].map(match => match[1]);
const uniqueTypes = [...new Set(mappedTypes)];
const missing = uniqueTypes.filter(type => !migration.includes("'" + type + "'"));

assert.deepEqual(
    missing,
    [],
    'file_transfers_type_allowed must accept every MIME emitted by FILE_MIME_BY_EXT'
);
for (const type of [
    'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/flac',
    'video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/webm', 'video/x-matroska',
    'image/tiff', 'image/heic', 'application/vnd.apache.parquet',
    'application/vnd.apache.arrow.file', 'application/avro',
    'application/x-ndjson', 'application/vnd.sqlite3'
]) {
    assert.ok(migration.includes("'" + type + "'"), 'migration must permit ' + type);
}
console.log('file transfer MIME parity passed: ' + uniqueTypes.length + ' mapped MIME types are accepted by the metadata constraint.');
