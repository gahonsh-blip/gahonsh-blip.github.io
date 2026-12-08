// Regression test: the ZIP safety scanner must accept real project archives
// (thousands of files, many folders) and still refuse a genuine bomb.
import { readFileSync } from 'node:fs';

global.window = {};
global.document = {};
await import('../assets/js/file-transfer.js');
const FT = window.GahonshFileTransfer;

const T = new Uint32Array(256);
for (let n = 0; n < 256; n++) { let v = n; for (let k = 0; k < 8; k++) v = (v & 1) ? (0xedb88320 ^ (v >>> 1)) : (v >>> 1); T[n] = v >>> 0; }
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(entries) {
  const parts = [], centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.from(e.data || '');
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    parts.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, eocd]);
}

let pass = 0, fail = 0;
async function check(name, buf, wantStatus, wantText) {
  const file = new File([buf], name, { type: 'application/zip' });
  const r = await FT.scanFile(file, name);
  const okStatus = r.status === wantStatus;
  const okText = !wantText || String(r.detail || '').includes(wantText);
  if (okStatus && okText) { pass++; console.log('ok   ', name, '->', r.status); }
  else { fail++; console.log('FAIL ', name, '->', r.status, '|', (r.detail || '').slice(0, 100)); }
}

await check('normal.zip', zip([
  { name: 'index.html', data: '<h1>hello</h1>' },
  { name: 'img/logo.png', data: '\u0089PNG\r\n\u001a\n' + '0'.repeat(200) },
]), 'clean');

await check('many-files.zip', zip(
  Array.from({ length: 3000 }, (_, i) => ({ name: 'src/f' + i + '.txt', data: 'hello ' + i })),
), 'clean');

await check('many-folders.zip', zip([
  ...Array.from({ length: 900 }, (_, i) => ({ name: 'folder' + i + '/', data: '' })),
  ...Array.from({ length: 120 }, (_, i) => ({ name: 'folder1/a' + i + '.txt', data: 'x'.repeat(40) })),
]), 'clean');

await check('bomb.zip', zip(
  Array.from({ length: 21000 }, (_, i) => ({ name: 'f' + i + '.txt', data: '' })),
), 'suspicious', '20,000 files');

console.log('\npass=' + pass + ' fail=' + fail);
if (fail) process.exit(1);
