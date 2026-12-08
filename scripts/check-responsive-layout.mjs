import fs from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('..', import.meta.url);
const css = fs.readFileSync(new URL('../theme.css', import.meta.url), 'utf8');

const tabletRule = (source) => {
  const mediaStart = source.indexOf('@media (max-width: 1000px)');
  if (mediaStart < 0) return null;
  const media = source.slice(mediaStart);
  const match = media.match(/\.details-container\s*\{([^}]*)\}/);
  return match ? match[1] : null;
};
const hasSingleColumnTabletDetails = (source) => {
  const rule = tabletRule(source);
  return Boolean(rule && /(?:^|;)\s*grid-template-columns\s*:\s*minmax\(0,\s*1fr\)\s*;?\s*(?:$|\/\*)/.test(rule.trim()));
};

assert.match(css, /--gs-page-max:\s*1560px/);
assert.match(css, /\.marketplace-container\s*\{[^}]*grid-template-columns:\s*minmax\(220px,\s*280px\) minmax\(0,\s*1fr\)/s);
assert.match(css, /\.dashboard-container\s*\{[^}]*padding-left:\s*0/s);
assert.match(css, /@media\s*\(max-width:\s*768px\)/);
assert.match(css, /@media\s*\(max-width:\s*480px\)/);
assert.match(css, /\.details-container,\s*\.dashboard-container,\s*\.marketplace-container,\s*\.talent-container,\s*\.form-container,\s*\.page-info,\s*\.container\s*\{\s*box-sizing:\s*border-box/s);
assert.equal(hasSingleColumnTabletDetails(css), true, 'tablet details layout must be exactly one column');

const twoColumnMutation = css.replace(
  /(@media\s*\(max-width:\s*1000px\)[\s\S]*?\.details-container\s*\{[^}]*grid-template-columns:\s*)minmax\(0,\s*1fr\)(\s*;)/,
  '$1minmax(0, 1fr) minmax(280px, 340px)$2'
);
assert.notEqual(twoColumnMutation, css, 'two-column mutation fixture must change the CSS');
assert.equal(hasSingleColumnTabletDetails(twoColumnMutation), false, 'two-column tablet regression must fail');

const missingRuleMutation = css.replace(
  /(@media\s*\(max-width:\s*1000px\)[\s\S]*?)\.details-container\s*\{[^}]*\}/,
  '$1'
);
assert.notEqual(missingRuleMutation, css, 'missing-rule mutation fixture must change the CSS');
assert.equal(hasSingleColumnTabletDetails(missingRuleMutation), false, 'missing tablet details rule must fail');

const pages = ['about.html','catalog.html','contact.html','dispute-policy.html','fees.html','find-talent.html','index.html','job-details.html','jobs.html','marketplace-dashboard.html','portfolio.html','post-job.html','pricing.html','privacy-policy.html','services.html','terms.html','thank-you.html','workspace.html'];
for (const page of pages) {
  const html = fs.readFileSync(new URL(page, root), 'utf8');
  assert.match(html, /theme\.css\?v=11(?:["'])/, `${page} must use the refreshed theme cache token v=11`);
}
console.log('Responsive layout regression checks passed (including negative mutation cases).');
