// Duplicate rule for the project file uploader.
// A file already on the project (same name and size) must not be stored again,
// and the same file picked twice in one go must be sent once.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

globalThis.window = {};
globalThis.document = {};
require('../assets/js/file-transfer.js');
const { dedupePicks } = globalThis.window.GahonshFileTransfer;

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass += 1; } else { fail += 1; console.log('FAIL:', name); }
}

const existing = [{ file_name: 'invoice.pdf', file_size_bytes: 1000 }];

let r = dedupePicks([{ name: 'invoice.pdf', size: 1000 }], existing, true);
ok(r.keep.length === 0, 'already uploaded is skipped');
ok(r.skipped[0].reason === 'already-uploaded', 'skip reason is already-uploaded');

r = dedupePicks([{ name: 'invoice.pdf', size: 999 }], existing, true);
ok(r.keep.length === 1, 'same name but different size uploads');

r = dedupePicks([{ name: 'invoice.pdf', size: 1000 }], existing, false);
ok(r.keep.length === 1, 'toggle off allows a duplicate');

r = dedupePicks([{ name: 'a.png', size: 5 }, { name: 'a.png', size: 5 }], [], true);
ok(r.keep.length === 1 && r.skipped[0].reason === 'picked-twice', 'same pick twice sends once');

r = dedupePicks([{ name: 'A.PNG', size: 5 }], [{ file_name: 'a.png', file_size_bytes: 5 }], true);
ok(r.keep.length === 0, 'name match ignores case');

r = dedupePicks([{ name: 'x.zip', size: 1 }, { name: 'y.zip', size: 2 }], [], true);
ok(r.keep.length === 2 && r.skipped.length === 0, 'distinct files all upload');

console.log(`dedupe: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
