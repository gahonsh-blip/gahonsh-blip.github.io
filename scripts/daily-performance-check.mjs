#!/usr/bin/env node
/**
 * Gentle public-page response-time sampler.
 * Measures fetch-to-body completion from the GitHub Actions runner.
 * This is NOT Lighthouse, browser load time, or Core Web Vitals.
 */
const BASE = 'https://gahonsh-blip.github.io';
const timeoutMs = 15000;
const started = performance.now();

const sitemapResponse = await fetch(`${BASE}/sitemap.xml`, { signal: AbortSignal.timeout(timeoutMs) });
if (!sitemapResponse.ok) throw new Error(`sitemap returned HTTP ${sitemapResponse.status}`);
const sitemap = await sitemapResponse.text();
const paths = [...new Set([...sitemap.matchAll(/<loc>([^<]+)<[/]loc>/g)].map(m => m[1]))];
if (!paths.length) throw new Error('No URLs found in sitemap.xml');

const rows = [];
for (const path of paths) {
  const begin = performance.now();
  try {
    const response = await fetch(path, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    const body = await response.arrayBuffer();
    rows.push({ url: path, status: response.status, response_ms: Math.round(performance.now() - begin), bytes: body.byteLength });
  } catch (error) {
    rows.push({ url: path, status: 'ERROR', response_ms: Math.round(performance.now() - begin), error: String(error.message).slice(0, 120) });
  }
}
const sorted = rows.map(r => r.response_ms).sort((a,b) => a-b);
const percentile = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : null;
console.log('GAHONSH public-page response sample (runner-side fetch; not browser CWV)');
console.log(JSON.stringify({
  pages: rows.length,
  failures: rows.filter(r => r.status !== 200).length,
  p50_response_ms: percentile(0.50),
  p75_response_ms: percentile(0.75),
  p95_response_ms: percentile(0.95),
  total_elapsed_ms: Math.round(performance.now() - started),
  note: 'Network response completion only; excludes browser rendering, interaction, and Core Web Vitals.',
  results: rows
}, null, 2));
if (rows.some(r => r.status !== 200)) process.exitCode = 1;
