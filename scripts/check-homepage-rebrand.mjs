import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const text = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
const pageInfo = (html.match(/<section class="page-info"[\s\S]*?<\/section>/i) || [''])[0];
const words = pageInfo.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;

assert.match(html, /<title>Gahonsh Freelancing \| Fixed-Price Digital Studio &amp; Freelance Marketplace<\/title>/);
assert.match(html, /<h1>Find the Right Talent\.<br>Make Great Work <span class="home-gradient">Happen\.<\/span><\/h1>/);
assert.match(html, /FREELANCE MARKETPLACE/);
assert.match(html, /id="services"/);
assert.match(html, /id="portfolio"/);
assert.match(html, /id="how-it-works"/);
assert.match(html, /id="contact"/);
assert.equal((html.match(/class="home-card"/g) || []).length, 8, 'homepage must show four service cards and four marketplace action cards');
assert.equal((html.match(/class="home-step"/g) || []).length, 3, 'homepage must show three process steps');
assert.equal((html.match(/class="home-trust-item"/g) || []).length, 3, 'homepage must show three marketplace pathways');
assert.match(html, /7-day post-handover bug-fix window/i);
assert.match(html, /defects where the delivered work does not match the approved scope/);
assert.match(html, /No extra scope is started or billed until its revised quote is approved/);
const primaryNav = (html.match(/<nav class="home-nav"[\s\S]*?<\/nav>/i) || [''])[0];
const primaryLinks = (primaryNav.split('<details class="home-more">')[0].match(/<a href=/g) || []);
assert.equal(primaryLinks.length, 4, 'desktop header must keep exactly four primary navigation links');
assert.match(html, /contact\.html#project-contact-form/);
assert.match(html, /https:\/\/wa\.me\/918825183628/);
assert.match(html, /mailto:gahonsh@gmail\.com/);
for (const network of ['linkedin.com/in/gahonsh-company-b05528311', 'instagram.com/gahonsh', 'youtube.com/@GAHONSH', 'facebook.com/gopinath.patar.73', 'x.com/GahonshC93491']) {
  assert.ok(html.includes(network), `missing verified social destination: ${network}`);
}
assert.match(html, /prefers-reduced-motion:\s*reduce/);
assert.match(html, /aria-expanded="false"/);
const mobileNav = (html.match(/<nav class="home-mobile-nav"[\\s\\S]*?<\\/nav>/i) || [''])[0];
assert.ok(mobileNav.indexOf('href="jobs.html"') < mobileNav.indexOf('href="#services"'), 'mobile navigation must prioritize marketplace routes');
assert.ok(mobileNav.includes('href="post-job.html">Post a Project'), 'mobile navigation must expose project posting');
assert.match(html, /aria-controls="mobile-menu-container"/, 'mobile menu control must reference the actual navigation element');
assert.match(html, /getElementById\('mobile-menu-container'\)/, 'mobile menu script must select the rendered navigation element');
assert.doesNotMatch(html, /getElementById\('home-mobile-nav'\)/, 'stale mobile menu selector must not return null');
assert.match(html, /href="post-job\.html">Post a Project/, 'homepage must expose the marketplace posting route');
assert.match(html, /href="find-talent\.html">Find Talent/, 'homepage must expose talent discovery');
assert.match(html, /href="jobs\.html">Find Work/, 'homepage must expose job discovery');
assert.match(html, /id="home-marketplace-start-title"/, 'marketplace action choices must appear near the top of the homepage');
assert.equal((html.match(/class="home-marketplace-entry-grid"/g) || []).length, 1, 'homepage must contain one marketplace action grid');
assert.equal((html.match(/<article class="home-card">/g) || []).length, 8, 'homepage must show four service cards and four marketplace action cards');
assert.match(html, /id="mobile-menu-container"/, 'mobile navigation must retain the ID used by auth.js for mobile sign-in/sign-out');
assert.match(html, /addEventListener\('keydown'/);
assert.ok(words >= 500, `homepage .page-info has ${words} words; expected at least 500 crawlable words`);
assert.doesNotMatch(text, /Saved 80% manual latency|Smart Digital Solutions Tailored for Global Scale/i);
console.log(`Homepage rebrand checks passed (${words} static .page-info words, 4 services, 3 steps).`);
