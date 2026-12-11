#!/usr/bin/env node
/* Real lint. The audit found `npm run lint` only printed "Lint OK", which
 * proves nothing. This actually parses every JavaScript file, checks the HTML
 * pages for duplicate ids and unbalanced structural tags, and fails on a broken
 * internal link. Exit code 1 means the build must not ship.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import vm from 'node:vm';

const SKIP = new Set(['node_modules', '.git', 'dist', 'social', 'images', 'finance', '.github']);
const errors = [];
const warnings = [];
let jsFiles = 0;
let htmlFiles = 0;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (extname(p) === '.js' || extname(p) === '.mjs') checkJs(p);
    else if (extname(p) === '.html') checkHtml(p);
  }
}

function checkJs(p) {
  jsFiles++;
  const src = readFileSync(p, 'utf8');
  const isEsm = /\.mjs$/.test(p) || /^\s*(import|export)\s/m.test(src);
  try {
    if (isEsm && typeof vm.SourceTextModule === 'function') {
      // Parses ESM syntax without executing it. Requires --experimental-vm-modules.
      new vm.SourceTextModule(src, { identifier: p });
    } else {
      new vm.Script(src, { filename: p });
    }
  } catch (e) {
    errors.push(`${p}: ${e.message}`);
  }
}

function checkHtml(p) {
  htmlFiles++;
  const src = readFileSync(p, 'utf8');
  const ids = [...src.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) errors.push(`${p}: duplicate id "${id}"`);
    seen.add(id);
  }
  for (const tag of ['div', 'section', 'article', 'main']) {
    const open = (src.match(new RegExp(`<${tag}\\b`, 'g')) || []).length;
    const close = (src.match(new RegExp(`</${tag}>`, 'g')) || []).length;
    if (open !== close) errors.push(`${p}: <${tag}> ${open} open vs ${close} close`);
  }
  // Inline scripts are page code too: an unterminated string there throws at
  // parse time and the whole block never runs, leaving a dead section on a page
  // that every other check still passes.
  const inline = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (const m of src.matchAll(inline)) {
    const attrs = m[1];
    if (/\bsrc\s*=/.test(attrs)) continue;
    if (/type\s*=\s*["'](?!text\/javascript|module)/i.test(attrs)) continue;
    try {
      new vm.Script(m[2]);
    } catch (e) {
      const line = src.slice(0, m.index).split('\n').length;
      errors.push(`${p}: inline script at line ${line} does not parse: ${e.message}`);
    }
  }
  const local = [...src.matchAll(/href="([^"#:]+\.html)(?:\?[^"]*)?"/g)].map((m) => m[1]);
  for (const link of new Set(local)) {
    // A nested page resolves its links against its own folder, not the repo root.
    if (!existsSync(join(dirname(p), link))) errors.push(`${p}: missing link target ${link}`);
  }
  if (!/<title>[^<]{5,}<\/title>/.test(src)) warnings.push(`${p}: short or missing <title>`);
  if (!/name="viewport"/.test(src)) warnings.push(`${p}: no viewport meta (mobile layout)`);
}

walk('.');

console.log(`checked ${jsFiles} js files and ${htmlFiles} html pages`);
for (const w of warnings.slice(0, 12)) console.log(`  warn  ${w}`);
if (warnings.length > 12) console.log(`  ... ${warnings.length - 12} more warnings`);
if (errors.length) {
  for (const e of errors.slice(0, 40)) console.error(`  ERROR ${e}`);
  if (errors.length > 40) console.error(`  ... ${errors.length - 40} more errors`);
  console.error(`\nlint failed: ${errors.length} error(s)`);
  process.exit(1);
}
console.log('lint passed with 0 errors');
