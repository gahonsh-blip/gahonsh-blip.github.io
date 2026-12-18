import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

for (const selector of [
    'body.light-mode .home-portfolio-panel',
    'body.light-mode .home-marketplace',
    'body.light-mode .home-final',
    'body.light-mode .home-market-links a',
    'body.light-mode .home-card h3'
]) {
    assert.ok(html.includes(selector), `Missing homepage light-mode override: ${selector}`);
}

console.log('Homepage light-mode panel contrast checks passed.');
