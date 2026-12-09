import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const source = readFileSync('assets/js/file-transfer.js', 'utf8');
assert.match(source, /const chooseButton = el\('button', 'gft-choose'\)/);
assert.match(source, /const folderButton = el\('button', 'gft-btn', 'Choose folder'\)/);
assert.match(source, /chooseButton\.type = 'button'/);
assert.match(source, /folderButton\.type = 'button'/);
assert.match(source, /chooseButton\.addEventListener\('click', \(\) => \{\s*if \(!busy\) input\.click\(\);/);
assert.match(source, /folderButton\.addEventListener\('click', \(\) => \{\s*if \(!busy\) folderInput\.click\(\);/);
assert.match(source, /folderInput\.setAttribute\('webkitdirectory', ''\)/);
assert.match(source, /input\.addEventListener\('change'/);
assert.match(source, /folderInput\.addEventListener\('change'/);
console.log('File and folder picker activation regression checks passed.');
