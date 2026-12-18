import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../jobs.html', import.meta.url), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const panelStart = html.indexOf('<details class="mobile-filter-panel" open>');
const summaryStart = html.indexOf('<summary class="mobile-filter-summary">', panelStart);
const sidebarStart = html.indexOf('<aside class="filters-sidebar">', summaryStart);
const sidebarEnd = html.indexOf('</aside>', sidebarStart);
const panelEnd = html.indexOf('</details>', sidebarEnd);

assert.ok(panelStart >= 0 && summaryStart > panelStart, 'mobile filter disclosure must wrap the sidebar');
assert.ok(sidebarStart > summaryStart && sidebarEnd > sidebarStart && panelEnd > sidebarEnd, 'complete filter sidebar must be inside the disclosure');
assert.ok(html.indexOf('<section class="jobs-feed">', panelEnd) > panelEnd, 'live jobs feed must follow the filter disclosure');
assert.match(html, /@media \(max-width: 600px\)[\s\S]*?\.mobile-filter-panel \{ display: block;/, 'mobile disclosure must become a normal block');
assert.match(html, /\.mobile-filter-panel:not\(\[open\]\) \.filters-sidebar \{ display: none; \}/, 'collapsed filters must not occupy feed space');
assert.match(html, /window\.matchMedia\('\(max-width: 600px\)'\)/, 'filter state must follow viewport width');
assert.match(html, /mobileFilterPanel\.open = !event\.matches/, 'desktop/tablet remains expanded and phones collapse');
assert.match(html, /\.jobs-feed \{ min-width: 0; \}/, 'feed must be allowed to shrink without horizontal overflow');
assert.equal(packageJson.scripts['test:mobile-find-work'], 'node scripts/check-mobile-find-work.mjs');
assert.match(packageJson.scripts.test, /test:mobile-find-work/, 'mobile regression test must run in npm test');
console.log('Mobile Find Work filter/feed layout regression checks passed.');
