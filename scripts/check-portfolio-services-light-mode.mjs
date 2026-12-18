import fs from 'node:fs';
import assert from 'node:assert/strict';

const css = fs.readFileSync(new URL('../theme.css', import.meta.url), 'utf8');
const portfolio = fs.readFileSync(new URL('../portfolio.html', import.meta.url), 'utf8');
const services = fs.readFileSync(new URL('../services.html', import.meta.url), 'utf8');

for (const selector of [
  'body.light-mode .project-card',
  'body.light-mode .project-thumb',
  'body.light-mode .marketplace-services',
  'body.light-mode .marketplace-services .mkt-card',
  'body.light-mode .custom-solution-banner',
  'body.light-mode .comp-table th'
]) assert.ok(css.includes(selector), `Missing shared light-mode selector: ${selector}`);

assert.ok(portfolio.includes('theme.css?v=11'), 'Portfolio must load the shared theme stylesheet');
assert.ok(services.includes('theme.css?v=11'), 'Services must load the shared theme stylesheet');
assert.ok(services.includes('class="marketplace-services"'), 'Services marketplace section should exist');

console.log('Portfolio and services light-mode regression checks passed.');
