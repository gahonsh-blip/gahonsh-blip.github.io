import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const bytes = readFileSync('sitemap.xml');
const xml = bytes.toString('utf8');
const base = 'https://gahonsh-blip.github.io';

function parseWellFormedXml(source) {
  const tokens = source.match(/<!--[\\s\\S]*?-->|<\\?[\\s\\S]*?\\?>|<\\/?[A-Za-z_][\\w:.-]*(?:\\s+[^<>]*?)?\\s*\\/?>|[^<]+|</g) || [];
  const stack = [];
  let sawRoot = false;
  for (const token of tokens) {
    if (token.startsWith('<?') || token.startsWith('<!--')) continue;
    if (token === '<') throw new Error('Unclosed XML tag opener');
    if (!token.startsWith('<')) {
      if (stack.length === 0 && token.trim()) throw new Error('Text outside XML root');
      continue;
    }
    const closing = token.startsWith('</');
    const selfClosing = token.endsWith('/>');
    const name = token.match(/^<\\/?([A-Za-z_][\\w:.-]*)/)?.[1];
    if (!name) throw new Error('Invalid XML tag: ' + token);
    if (closing) {
      assert.equal(stack.pop(), name, 'XML tags must close in nesting order');
    } else {
      if (!sawRoot) sawRoot = true;
      if (!selfClosing) stack.push(name);
    }
  }
  assert.equal(stack.length, 0, 'All XML tags must be closed');
  assert.equal(sawRoot, true, 'XML root element must exist');
}

test('sitemap is UTF-8 without BOM and is well-formed XML', () => {
  assert.notDeepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'sitemap must not contain a UTF-8 BOM');
  assert.match(xml, /^<\\?xml version="1\\.0" encoding="UTF-8"\\?>/);
  parseWellFormedXml(xml);
  assert.match(xml, /<urlset xmlns="http:\\/\\/www\\.sitemaps\\.org\\/schemas\\/sitemap\\/0\\.9">/);
});

test('each sitemap location is wrapped in exactly one url element', () => {
  const entries = [...xml.matchAll(/<url>([\\s\\S]*?)<\\/url>/g)];
  const locations = [...xml.matchAll(/<loc>([^<]+)<\\/loc>/g)].map(m => m[1]);
  assert.equal(entries.length, locations.length);
  assert.equal(new Set(locations).size, locations.length, 'sitemap locations must be unique');
  assert.equal(locations.length, 24, 'all approved public pages and demos must be listed');
  for (const [, entry] of entries) {
    assert.equal((entry.match(/<loc>/g) || []).length, 1);
  }
  for (const location of locations) {
    assert.ok(location.startsWith(base), 'location must use the canonical HTTPS origin');
    const pathname = new URL(location).pathname;
    const localPath = pathname.endsWith('/') ? join(process.cwd(), pathname, 'index.html') : join(process.cwd(), pathname);
    assert.ok(existsSync(localPath), 'sitemap path must exist in repository: ' + pathname);
  }
  assert.ok(!locations.some(x => /\\/(admin|messages|workspace|super-agent)\\.html$/.test(x)), 'private/admin pages must not be indexed');
});

test('robots.txt is UTF-8 without BOM and points to the canonical sitemap', () => {
  const robots = readFileSync('robots.txt');
  assert.notDeepEqual([...robots.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'robots.txt must not contain a UTF-8 BOM');
  assert.match(robots.toString('utf8'), /Sitemap: https:\\/\\/gahonsh-blip\\.github\\.io\\/sitemap\\.xml/);
});
