import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const theme = html.match(/<style>([\\s\\S]*?)<\\/style>/i)?.[1] || '';

assert.match(html, /body\\.light-mode \\.home-portfolio-panel/);
assert.match(theme, /body\\.light-mode \\.home-marketplace/);
assert.match(theme, /body\\.light-mode \\.home-final/);
assert.match(theme, /body\\.light-mode \\.home-market-links a/);
assert.match(theme, /body\\.light-mode \\.home-card h3/);

console.log('Homepage light-mode panel contrast checks passed.');
