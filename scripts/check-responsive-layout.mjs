import fs from 'node:fs';
import assert from 'node:assert/strict';

const css = fs.readFileSync(new URL('../theme.css', import.meta.url), 'utf8');
const required = [
  /RESPONSIVE HORIZONTAL LAYOUT SYSTEM/,
  /--gs-page-max:\s*1560px/,
  /\.details-container[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\) minmax\(280px,\s*340px\)/,
  /\.marketplace-container[\s\S]*?grid-template-columns:\s*minmax\(220px,\s*280px\) minmax\(0,\s*1fr\)/,
  /\.dashboard-container[\s\S]*?padding-left:\s*0/,
  /@media\s*\(max-width:\s*1000px\)[\s\S]*?\.details-container[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/,
  /@media\s*\(max-width:\s*768px\)/,
  /@media\s*\(max-width:\s*480px\)/,
  /min-width:\s*0/
];
for (const pattern of required) assert.match(css, pattern, `Missing responsive layout rule: ${pattern}`);

const root = new URL('..', import.meta.url);
const pages = ['job-details.html','marketplace-dashboard.html','jobs.html','find-talent.html','post-job.html','portfolio.html'];
for (const page of pages) {
  const html = fs.readFileSync(new URL(page, root), 'utf8');
  assert.match(html, /theme\.css\?v=\d+/, `${page} must load the shared responsive theme stylesheet with a cache token`);
}
console.log('Responsive horizontal layout checks passed.');
