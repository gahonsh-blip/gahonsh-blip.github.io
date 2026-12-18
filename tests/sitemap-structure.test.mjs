import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const xml = readFileSync('sitemap.xml', 'utf8').replace(/^\uFEFF/, '');

test('sitemap uses the protocol namespace and a single urlset root', () => {
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /<\/urlset>\s*$/);
});

test('every sitemap URL is wrapped in its own url element', () => {
  const entries = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)];
  assert.ok(entries.length >= 1, 'sitemap must contain URL entries');
  assert.equal((xml.match(/<loc>/g) || []).length, entries.length);
  for (const [, entry] of entries) {
    assert.equal((entry.match(/<loc>/g) || []).length, 1);
    assert.match(entry, /<loc>https:\/\/gahonsh-blip\.github\.io\//);
  }
});

test('optional sitemap metadata uses valid values', () => {
  for (const [, value] of xml.matchAll(/<changefreq>(.*?)<\/changefreq>/g)) {
    assert.ok(['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'].includes(value));
  }
  for (const [, value] of xml.matchAll(/<priority>(.*?)<\/priority>/g)) {
    assert.match(value, /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/);
  }
  for (const [, value] of xml.matchAll(/<lastmod>(.*?)<\/lastmod>/g)) {
    assert.match(value, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(!Number.isNaN(Date.parse(value)), 'lastmod must be a real calendar date');
  }
});
