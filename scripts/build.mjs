#!/usr/bin/env node
/* Real build. This is a static site, so "build" means: lint must pass, the
 * required pages must exist, the sitemap must list every public page, and the
 * SQL that ships must parse as SQL (balanced $$ blocks). Anything else printed
 * "Build complete" without checking anything.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const REQUIRED = [
  'index.html', 'jobs.html', 'post-job.html', 'find-talent.html', 'job-details.html',
  'marketplace-dashboard.html', 'fees.html', 'pricing.html', 'terms.html',
  'dispute-policy.html', 'admin.html', 'contact.html',
];

let failed = false;
const fail = (m) => { console.error('  ERROR ' + m); failed = true; };

console.log('build: lint');
try {
  execFileSync(process.execPath, ['--experimental-vm-modules', 'scripts/lint.mjs'], { stdio: 'inherit' });
} catch {
  fail('lint did not pass');
}

console.log('build: required pages');
for (const f of REQUIRED) if (!existsSync(f)) fail(`missing page ${f}`);

console.log('build: sitemap coverage');
if (existsSync('sitemap.xml')) {
  const sitemap = readFileSync('sitemap.xml', 'utf8');
  for (const f of REQUIRED) {
    if (f === 'admin.html') continue; // never in the sitemap
    const root = f === 'index.html';
    const listed = root ? /<loc>https:\/\/gahonsh-blip\.github\.io\/<\/loc>/.test(sitemap) : sitemap.includes(f);
    if (!listed) fail(`sitemap.xml does not list ${f}`);
  }
} else fail('sitemap.xml missing');

console.log('build: shipped sql parses');
const sqlDirs = ['supabase/migrations', 'supabase/apply', 'sql'];
for (const dir of sqlDirs) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql'))) {
    const body = readFileSync(`${dir}/${f}`, 'utf8');
    const dollars = (body.match(/\$\$/g) || []).length;
    if (dollars % 2 !== 0) fail(`${dir}/${f}: unbalanced $$ block`);
    if (!/;\s*$/m.test(body)) fail(`${dir}/${f}: no statement terminator`);
  }
}

if (failed) { console.error('\nbuild failed'); process.exit(1); }
console.log('\nbuild complete: lint, pages, sitemap and sql verified');
