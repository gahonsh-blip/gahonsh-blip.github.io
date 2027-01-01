// Dependency-free content and trust checks for the static pages.
// Run with: npm run test:content
//
// These guard the fixes from the November 2026 site audit (docs/SITE-AUDIT-2026-11.md):
//   1. A stat counter must print its real figure in the markup. The count-up
//      animation starts from zero, so a `0` in the HTML means a crawler or a
//      no-JS visitor reads "0 Live Projects" while the page claims 4 elsewhere.
//   2. Every target="_blank" link needs rel="noopener noreferrer".
//   3. The legal pages must keep the marketplace clauses the audit added.
//   4. No page may claim payment protection or escrow that the platform does
//      not provide. Payments move directly between client and freelancer.
//   5. The portal's loading placeholder needs a live region and a noscript
//      fallback, so a failed script cannot leave it on screen forever.
//   6. Private pages must stay noindex and out of the sitemap.
//   7. Links a script writes into the DOM need rel="noreferrer" as well.
//   8. Heading outline: one h1 per page, no skipped levels.
//   9. No page may zero its stat counters at load. Writing "0" before the
//      count-up starts is what printed "0 Live Projects" in the audit.
//  10. The portal load must time out instead of sitting on its placeholder.
//  11. Every indexable page needs 500+ words of crawlable copy in `.page-info`.
//      `npm run audit:live` measures the deployed copy the same way.
//  12. An in-page link (`href="#id"`) must resolve to an element on the page.
//  13. A page with the shared main menu must carry every menu item, and its
//      active link must say aria-current="page". The legal shell carries the
//      compact set instead.
//  14. A noindex page must not canonicalise to a different URL.
//  15. The contract-message page must not offer a composer without a thread.
//  16. Every URL in the sitemap must be crawlable, including subdirectory pages
//      such as `demos/`: self canonical, one h1 and 500+ words of `.page-info`.
//  19. Every `marketplace-dashboard.html#slug` a notification writes must be a
//      tab the portal maps (or an alias of one).
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const fail = (file, msg) => failures.push(`${file}: ${msg}`);
const read = (file) => readFileSync(join(root, file), 'utf8');

const pages = readdirSync(root).filter((f) => f.endsWith('.html')).sort();

for (const page of pages) {
    const html = read(page);

    // A page that calls GahonshDB without loading the client is a dead page:
    // the global is undefined and every action falls through to a silent empty
    // state. workspace.html shipped exactly that way.
    if (/\bGahonshDB\b/.test(html) && !/supabase-client\.js/.test(html)) {
        fail(page, 'uses GahonshDB but does not load supabase-client.js');
    }

    // 1. Static figure must match data-target.
    for (const m of html.matchAll(
        /<(\w+)[^>]*class="[^"]*\bcounter-num\b[^"]*"[^>]*data-target="(\d+)"[^>]*>([^<]*)<\/\1>/g
    )) {
        const shown = m[3].trim();
        if (shown !== m[2]) {
            fail(page, `counter shows "${shown}" in markup but animates to ${m[2]}`);
        }
    }

    // 2. External links opened in a new tab.
    for (const m of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
        if (!/\brel="[^"]*\bnoreferrer\b/.test(m[0])) {
            fail(page, `target="_blank" without rel="noopener noreferrer": ${m[0].slice(0, 90)}`);
        }
    }

    // 4. Payment claims the platform cannot back up. A denial is not a claim:
    // "we do not operate an escrow account" is the sentence this rule exists to
    // encourage, so match the feature name only when it is not negated.
    //
    // Escrow is a real feature now: a signature-verified provider event funds
    // a contract (`record_payment_event`), so the word is allowed while the
    // schema implements it. A strong protection claim is still refused, because
    // no provider is live until the owner deploys the keys and KYC.
    const schema = read('docs/marketplace-schema.sql');
    const escrowBuilt = /escrow_state/.test(schema) && /payment\.captured/.test(schema);
    for (const claim of [
        /payment[- ]verified/i,
        ...(escrowBuilt ? [] : [/escrow/i]),
        /escrow protection/i, /escrow guarantee/i, /escrow account/i,
        /money sits in escrow/i, /we hold (your )?(money|funds)/i,
        /funds are safe/i, /guaranteed payment/i,
        /payment protection/i, /money[- ]back guarantee/i,
        /milestone funding/i, /funded milestone/i, /payout queue/i, /money sits in/i,
        /client has funded it/i,
    ]) {
        for (const m of html.matchAll(new RegExp(claim.source, 'gi'))) {
            const context = html.slice(Math.max(0, m.index - 60), m.index + m[0].length);
            if (/\b(no|not|cannot|can't|never|without|does not|do not|isn't|is not)\b[^.]{0,40}$/i.test(context)) continue;
            fail(page, `claims an unbuilt payment feature: ${claim}`);
            break;
        }
    }

    // 9. Counters must not be zeroed before the count-up runs.
    if (/counters\.forEach\([^;]*\btextContent = '0'/.test(html)) {
        fail(page, 'zeroes its stat counters at load, so the page reads "0 Live Projects" until the animation starts');
    }
}

// 8. Heading outline: one h1 per page, no skipped levels. Card titles that a
//    script injects are excluded, since they are content of the edited page.
const NO_OUTLINE = new Set(['dasbord.html', 'googleb9deb43124fcee02.html', 'home.html', 'demo.html']);
for (const page of pages) {
    if (NO_OUTLINE.has(page)) continue;
    const body = read(page).split('<body')[1] || '';
    const stripped = body
        .replace(/<script\b[\s\S]*?<\/script>/gi, '')
        .replace(/<style\b[\s\S]*?<\/style>/gi, '');
    const levels = [...stripped.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
    if (levels.length === 0) continue;
    const h1s = levels.filter((l) => l === 1).length;
    if (h1s !== 1) fail(page, `expected exactly one <h1>, found ${h1s}`);
    if (levels[0] !== 1) fail(page, `first heading is h${levels[0]}, not h1`);
    for (let i = 1; i < levels.length; i += 1) {
        if (levels[i] > levels[i - 1] + 1) {
            fail(page, `heading level jumps h${levels[i - 1]} -> h${levels[i]}`);
            break;
        }
    }
}

// 6. Private pages are reachable but must never be indexed. Contract messages
//    and the owner studio hold another member's or the owner's data.
const PRIVATE_PAGES = [
    'admin.html', 'dasbord.html', 'dashboard.html', 'home.html',
    'messages.html', 'thank-you.html', 'super-agent.html', 'workspace.html', 'ai-operations.html',
];
for (const page of PRIVATE_PAGES) {
    const html = read(page);
    if (!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) {
        fail(page, 'private page is missing <meta name="robots" content="noindex">');
    }
}
const sitemap = read('sitemap.xml');
for (const page of PRIVATE_PAGES) {
    if (sitemap.includes(`/${page}<`)) fail('sitemap.xml', `private page is listed: ${page}`);
}

// 11. Static copy floor. A JS-rendered listing is invisible to a crawler, so
//     the `.page-info` block is what a search engine actually reads. The live
//     audit flagged Home, Pricing and Services as thin when this was unchecked.
const MIN_INFO_WORDS = 500;
for (const page of pages) {
    if (PRIVATE_PAGES.includes(page) || page === 'googleb9deb43124fcee02.html' || page === 'demo.html') continue;
    const block = (read(page).match(/class="page-info"[\s\S]*?<\/section>/i) || [''])[0];
    if (!block) {
        fail(page, 'has no .page-info static copy section');
        continue;
    }
    const count = block.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    if (count < MIN_INFO_WORDS) {
        fail(page, `.page-info carries ${count} words, under the ${MIN_INFO_WORDS}-word floor`);
    }
}

// 7. The same link rule applies to markup a script writes into the page.
for (const file of ['auth.js', 'chat-widget.js', 'marketplace-trust.js', 'records.js', 'supabase-client.js']) {
    const js = read(file);
    for (const m of js.matchAll(/<a\b[^>]*target=\\?"_blank[^>]*>/g)) {
        if (!/noreferrer/.test(m[0])) {
            fail(file, `script writes target="_blank" without noreferrer: ${m[0].slice(0, 90)}`);
        }
    }
}

// 3. Legal pages must carry the marketplace clauses.
const terms = read('terms.html');
for (const heading of [
    'Client responsibilities',
    'Freelancer responsibilities',
    'Fees, commission and payments',
    'Revisions, refunds and cancellation',
    'Disputes between clients and freelancers',
    'Verification, fraud and suspension',
    'Intellectual property',
]) {
    if (!terms.includes(heading)) fail('terms.html', `missing clause: ${heading}`);
}

const privacy = read('privacy-policy.html');
for (const [label, pattern] of [
    ['Supabase as a processor', /<strong>Supabase<\/strong>/],
    ['Formspree as a processor', /<strong>Formspree<\/strong>/],
    ['GitHub Pages hosting', /GitHub Pages/],
    ['account deletion', /Deleting your account/],
    ['retention period', /How long we keep it/],
    ['cookies and browser storage', /Cookies and browser storage/],
]) {
    if (!pattern.test(privacy)) fail('privacy-policy.html', `missing disclosure: ${label}`);
}

// 5. Portal loading state.
const portal = read('marketplace-dashboard.html');
const container = portal.match(/<div id="tabListingsContainer"[^>]*>/);
if (!container) {
    fail('marketplace-dashboard.html', 'tabListingsContainer is missing');
} else if (!/aria-live="/.test(container[0])) {
    fail('marketplace-dashboard.html', 'tabListingsContainer needs an aria-live region');
}
if (!/<noscript>[\s\S]*tabListingsContainer|<\/div>\s*<noscript>/.test(portal)) {
    fail('marketplace-dashboard.html', 'portal needs a <noscript> fallback');
}
if (!/function renderPortalError/.test(portal)) {
    fail('marketplace-dashboard.html', 'portal has no error state for a failed load');
}
if (!/PORTAL_LOAD_TIMEOUT_MS|PORTAL_LOAD_TIMEOUT/.test(portal) && !/withPortalTimeout/.test(portal)) {
    fail('marketplace-dashboard.html', 'portal load has no timeout guard, so a stalled request hangs on the placeholder');
}

// 5b. A release is an approval, not proof of payment. The portal once said
//     "Escrow released to the freelancer" for a row that only proved the owner
//     clicked Release. Keep the separate payout state and the payout-proof
//     action on the owner page.
if (/Escrow released to the freelancer/i.test(portal)) {
    fail('marketplace-dashboard.html', 'a release is rendered as a payout; read payout_state instead');
}
if (!/payout_state/.test(portal) || !/Release approved/.test(portal)) {
    fail('marketplace-dashboard.html', 'portal must distinguish a release from a recorded payout');
}
const adminPage = read('admin.html');
if (!/paymentIssues|admin_payment_issues/.test(adminPage) || !/confirm-payout/.test(adminPage)) {
    fail('admin.html', 'the owner page needs the payment issue queue and a payout-proof action');
}

// 11. Enquiry delivery needs a second path. The live project was missing
//     contact_messages, so every contact-form and chat enquiry was lost.
const contact = read('contact.html');
if (!/contact_messages/.test(contact) || !/formspree\.io\/f\//.test(contact)) {
    fail('contact.html', 'contact form needs the dashboard write plus a Formspree fallback');
}
const superAgent = read('assets/js/super-agent.js');
if (/Support\.create\b/.test(superAgent)) {
    fail('assets/js/super-agent.js', 'escalation calls Support.create, but the service method is Support.open');
}
if (!/Support\.open\b/.test(superAgent)) {
    fail('assets/js/super-agent.js', 'escalation no longer opens a support ticket');
}
if (/Auth\.getMyProfile\b/.test(superAgent) || /Auth\.getMyProfile\b/.test(read('super-agent.html'))) {
    fail('super-agent', 'the owner gate reads Auth.getMyProfile, but the profile lives on Profiles.getMyProfile');
}
if (!/Profiles\.getMyProfile\b/.test(superAgent)) {
    fail('assets/js/super-agent.js', 'the owner gate no longer reads the current profile');
}
if (!/href="super-agent\.html"/.test(adminPage)) {
    fail('admin.html', 'the owner page no longer links to the Super Agent console');
}
if (!/role: signed out/.test(read('super-agent.html'))) {
    fail('super-agent.html', 'the console gate no longer names a signed-out state');
}

const chat = read('chat-widget.js');
if (!/saveLeadToSupabase/.test(chat) || !/saveLeadToFormspree/.test(chat)) {
    fail('chat-widget.js', 'chat lead capture needs the dashboard write plus a Formspree fallback');
}

// 12. A completed contract must not leave a milestone open forever, and must
//     not close with nothing signed off. The portal once completed a contract
//     that had no milestones at all, which contradicted the documented rule
//     that "completed" always means the client accepted something.
if (!/milestone' \+ \(open\.length|still open/.test(portal)) {
    fail('marketplace-dashboard.html', 'completion must be blocked while a milestone is open');
}
if (!/accepted\.length/.test(portal) || !/no accepted milestone yet/.test(portal)) {
    fail('marketplace-dashboard.html', 'completion must require at least one accepted milestone');
}

// 13. GitHub Pages serves assets with cache-control: max-age=600 and the
// `?v=` token is the only thing that invalidates that cache. A page that pins
// an older token than its siblings keeps running stale JS after a deploy, and
// the fix that shipped stays invisible for the length of the cache.
const VERSIONED = [/theme\.css\?v=(\d+)/g, /(?:assets\/js\/)?([a-z-]+\.js)\?v=(\d+)/g];
const versions = new Map();
for (const page of pages) {
    const html = read(page);
    for (const re of VERSIONED) {
        for (const m of html.matchAll(re)) {
            const name = re.source.includes('theme') ? 'theme.css' : m[1];
            const version = Number(m[re.source.includes('theme') ? 1 : 2]);
            const seen = versions.get(name);
            if (!seen) versions.set(name, { version, page });
            else if (seen.version !== version) {
                fail(page, `${name}?v=${version} but ${seen.page} loads v=${seen.version}`);
            }
        }
    }
}

// 12. An in-page link must land somewhere. `href="#chat"` on the marketing
//     pages pointed at an id no element carried, so the click jumped to the top
//     of the page and left a fragment in the URL that resolved to nothing.
//     A bare `href="#"` is a JS hook and is ignored here.
const CHAT_WIDGET = read('chat-widget.js');
if (!/id="chat"/.test(CHAT_WIDGET)) {
    fail('chat-widget.js', 'the #chat anchor target is gone; index.html and contact.html link to it');
}
const RUNTIME_IDS = new Set(['chat']); // injected by chat-widget.js
for (const page of pages) {
    const html = read(page);
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    const seen = new Set();
    for (const m of html.matchAll(/href="#([^"]+)"/g)) {
        const target = m[1];
        if (seen.has(target)) continue;
        seen.add(target);
        if (!ids.has(target) && !RUNTIME_IDS.has(target)) {
            fail(page, `in-page link #${target} has no element with that id`);
        }
    }
}

// 13. The shared main menu is duplicated per page, so a page that drops an item
//     is a dead end nobody notices. The legal pages and fees.html shipped with a
//     five-item menu while every other page carried ten.
const MENU_TARGETS = [
    'index.html', 'jobs.html', 'find-talent.html', 'post-job.html',
    'marketplace-dashboard.html', 'about.html', 'services.html',
    'portfolio.html', 'pricing.html', 'contact.html',
];
// The legal shell (.legal-topbar) is deliberately compact, but it still has to
// reach the marketplace and the policy pages.
const LEGAL_TARGETS = ['index.html', 'jobs.html', 'find-talent.html', 'post-job.html', 'pricing.html', 'fees.html', 'contact.html'];
for (const page of pages) {
    const html = read(page);
    const header = (html.match(/<header[\s\S]*?<\/header>/i) || [''])[0];
    if (!/<nav[\s>]/i.test(header) || page === 'demo.html') continue; // standalone client demo uses its own conversion-focused shell
    const targets = /legal-topbar/.test(header) ? LEGAL_TARGETS : MENU_TARGETS;
    for (const target of targets) {
        if (!header.includes(`href="${target}"`)) {
            fail(page, `main menu is missing ${target}`);
        }
    }
    const active = [...html.matchAll(/<a\b[^>]*class="[^"]*\bactive\b[^"]*"[^>]*>/g)];
    for (const m of active) {
        if (!/aria-current=/.test(m[0])) {
            fail(page, `active nav link needs aria-current="page": ${m[0].slice(0, 80)}`);
        }
    }
}

// 14. A noindex page that also names a canonical for a *different* URL sends
//     two contradictory instructions, and the canonical is ignored.
for (const page of pages) {
    const html = read(page);
    if (!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) continue;
    const canonical = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
    if (!canonical) continue;
    const slug = canonical.split('/').pop() || 'index.html';
    if (slug !== page) {
        fail(page, `noindex page canonicalises to ${canonical}; point it at itself or drop the canonical`);
    }
}

// 15. A page that has no conversation must not show the composer. The old
//     condition also displayed it whenever a "go to the portal" link was
//     passed, so a signed-out visitor got an enabled Send button that could
//     only fail.
const messagesPage = read('messages.html');
if (/form\.style\.display\s*=\s*link\s*\|\|/.test(messagesPage)) {
    fail('messages.html', 'composer is shown without a conversation; show it only for a loaded, empty thread');
}

//     The JS sets `form.hidden`, but a `display:` rule on the `#sendForm` id
//     outranks the user agent's `[hidden]{display:none}`, so the composer
//     stayed on screen with no thread to send to. The rule needs a `[hidden]`
//     companion.
const composerDisplayRule = messagesPage.match(/#sendForm\s*\{[^}]*\}/);
if (composerDisplayRule && /display\s*:/.test(composerDisplayRule[0])
    && !/#sendForm\[hidden\]\s*\{[^}]*display\s*:\s*none/.test(messagesPage)) {
    fail('messages.html', 'a display rule on #sendForm outranks [hidden]; add #sendForm[hidden]{display:none} or the composer shows with no conversation');
}

// 15b. /job-details.html is indexable and listed in the sitemap, so it is
//      reached with no ?id= at all. The flow must then leave the static page
//      alone: it used to print "Project unavailable / this project could not
//      be found" about a listing nobody asked for, and left "Budget: Loading…"
//      placeholders that could never resolve.
const jobFlow = read('assets/js/job-details-flow.js');
const noIdGuard = jobFlow.indexOf('!currentJob && !jobId');
const notFoundCopy = jobFlow.indexOf("'Project unavailable'");
if (noIdGuard < 0 || notFoundCopy < 0 || noIdGuard > notFoundCopy) {
    fail('assets/js/job-details-flow.js', 'a visit with no ?id= must return before the not-found card');
}

// 16. A job-scoped talent search must sort by the match score only when the
//     control says Best match. Treating `newest` as match too meant choosing
//     Newest left the list in match order.
const talentPage = read('find-talent.html');
if (!/if \(sortVal === 'match'\)/.test(talentPage)) {
    fail('find-talent.html', 'the match sort must run only for the Best match option');
}
if (/sortVal === 'newest' \|\| sortVal === 'match'/.test(talentPage)) {
    fail('find-talent.html', 'Newest must not fall through to the match sort');
}
if (!/sortEl\.value = 'match'/.test(talentPage)) {
    fail('find-talent.html', 'a job-scoped search should default the sort control to Best match');
}

// 17. A catalog package prefills the job brief, so the two pages must share one
//     category vocabulary. A package category the job form does not list left
//     the select on its first option, and the brief was published under
//     "Excel Automation" whatever the package was — the category the feed
//     filter and the saved-search alert match on. The catalog filter may only
//     offer categories the package form can actually produce.
const catalogPage = read('catalog.html');
const postJobPage = read('post-job.html');
function selectValues(html, id) {
    const block = (html.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`)) || [])[1] || '';
    return [...block.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
}
const jobCategories = selectValues(postJobPage, 'jobCategory');
// Catalog copy must not promise commission-free work when requested packages
// become ordinary marketplace jobs and the published fee policy applies.
if (/no commission|takes no commission|no platform commission/i.test(catalogPage)) {
    fail('catalog.html', 'do not promise commission-free work; link to the published fee policy');
}
if (!/href="fees\.html"/.test(catalogPage) || !/published fee policy|Review marketplace fees/i.test(catalogPage)) {
    fail('catalog.html', 'package buyers must be able to review the fee policy before requesting a package');
}
const packageCategories = selectValues(catalogPage, 'packageCategory');
for (const value of packageCategories) {
    if (!jobCategories.includes(value)) {
        fail('catalog.html', `package category "${value}" is not a job category, so Request this package cannot prefill it`);
    }
}
for (const value of selectValues(catalogPage, 'catalogCategory').filter((v) => v !== 'all')) {
    if (!packageCategories.includes(value)) {
        fail('catalog.html', `the catalog filter offers "${value}", which the package form cannot produce`);
    }
}
if (!/categorySelect\.value = '';/.test(postJobPage)) {
    fail('post-job.html', 'an unlisted package category must clear the category select, not keep the first option');
}

// Project Catalog scope, fee transparency and package-to-invitation flow.
const packageClient = read('supabase-client.js');
const packagePricing = read('catalog-pricing.js');
if (!/id="packageDeliverables"[^>]*required/.test(catalogPage)) {
    fail('catalog.html', 'freelancers must specify included deliverables before publishing a package');
}
if (!/id="packageExclusions"/.test(catalogPage) || !/id="packageRequirements"/.test(catalogPage)) {
    fail('catalog.html', 'packages must support exclusions and client-provided requirements');
}
if (!/package-fee-preview/.test(catalogPage) || !/calculateFeePreview/.test(catalogPage)) {
    fail('catalog.html', 'package cards must show the current fee split before a client requests a package');
}
if (!packagePricing.includes('freelancerFeeRate: 2') || !packagePricing.includes('clientFeeRate: 0')) {
    fail('catalog-pricing.js', 'fee preview must use the published 0% client / 2% freelancer rates');
}
if (!packageClient.includes('deliverables: deliverables') || !packageClient.includes('client_requirements: clientRequirements')) {
    fail('supabase-client.js', 'package create/update must persist the complete scope fields');
}
if (!postJobPage.includes('Invitations.send') || !postJobPage.includes('catalogFreelancerId')) {
    fail('post-job.html', 'a package request must invite the freelancer who published the package');
}
if (!postJobPage.includes('budgetMinInput.value = Number(pkg.price).toFixed(2)')) {
    fail('post-job.html', 'package price must preserve cents when prefilled into the project brief');
}
if (!postJobPage.includes('minimumBudget = isCatalogRequest ? 0.01 : 20')) {
    fail('post-job.html', 'catalog requests must preserve package prices below the standard $20 job minimum');
}
if (!/id="packagePrice" min="0\.01" step="0\.01"/.test(catalogPage)) {
    fail('catalog.html', 'package prices must accept cents, not whole dollars only');
}

// 18. A failed directory read is not an empty directory. `getPublicFreelancers`
//     answered 42501 on the deployed project (the view runs as the caller and
//     `anon` has no SELECT on `profiles`), and the catch only logged a warning,
//     so every visitor was told "Our specialist bench is opening up" — a claim
//     about supply made on a refused query. The failure must be recorded and
//     rendered as its own error card, before the empty-bench copy.
if (!/let directoryError = null;/.test(talentPage)) {
    fail('find-talent.html', 'a failed talent directory read must be recorded, not only logged');
}
if (!/directoryError = e;/.test(talentPage)) {
    fail('find-talent.html', 'the getPublicFreelancers catch must set directoryError');
}
const errorBranch = talentPage.indexOf('if (directoryError) {');
const emptyBenchCopy = talentPage.indexOf('Our specialist bench is opening up');
if (errorBranch === -1 || emptyBenchCopy === -1 || errorBranch > emptyBenchCopy) {
    fail('find-talent.html', 'the directory error card must be rendered instead of the empty-bench copy');
}
if (!/id="talentRetry"/.test(talentPage)) {
    fail('find-talent.html', 'the directory error card needs a Try again control');
}

// 16. Every URL the sitemap lists must be crawlable, including pages in a
//     subdirectory. The loop above reads the repository root only, so the eight
//     demo pages under `demos/` shipped in the sitemap with no canonical and no
//     `.page-info` copy, and `npm run audit:live` (a CI step) failed on the
//     deployment with "8 structural problem(s)".
const sitemapPaths = [...read('sitemap.xml').matchAll(
    /<loc>https:\/\/gahonsh-blip\.github\.io(\/[^<]*)<\/loc>/g
)].map((m) => m[1]);
for (const path of sitemapPaths) {
    const file = path.endsWith('/') ? `${path.slice(1)}index.html` : path.slice(1);
    let html;
    try {
        html = read(file);
    } catch {
        fail('sitemap.xml', `${path} is listed but ${file} does not exist`);
        continue;
    }
    if (/<meta[^>]+name="robots"[^>]+noindex/i.test(html)) {
        fail(file, 'is in the sitemap but carries noindex');
    }
    const canonical = (html.match(/rel="canonical" href="([^"]*)"/i) || [])[1] || '';
    if (canonical !== `https://gahonsh-blip.github.io${path}`) {
        fail(file, `sitemap page canonical is "${canonical || 'missing'}", expected https://gahonsh-blip.github.io${path}`);
    }
    if ((html.match(/<h1[\s>]/gi) || []).length !== 1) {
        fail(file, 'sitemap page must have exactly one h1');
    }
    const info = html.match(/class="page-info"[\s\S]*?<\/section>/i);
    const infoWords = info ? info[0].replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length : 0;
    if (infoWords < 500) {
        fail(file, `sitemap page has ${infoWords} words in .page-info, expected 500+`);
    }
}

// 19. Every portal deep link a notification writes must resolve to a tab.
//     `set_payout_account()` links to `marketplace-dashboard.html#record` while
//     the portal maps `records`, so the "Payout account updated" link opened
//     My Projects and the member never saw the record it announced. A producer
//     and a consumer that disagree cannot be caught by either side alone.
const portalPage = read('marketplace-dashboard.html');
const portalSlugs = new Set(
    [...portalPage.matchAll(/^\s*tab\w+:\s*'([\w-]+)'/gm)].map((m) => m[1])
);
const portalAliases = new Set(
    [...(portalPage.match(/PORTAL_TAB_SLUG_ALIASES\s*=\s*\{([^}]*)\}/) || [, ''])[1]
        .matchAll(/([\w-]+)\s*:/g)].map((m) => m[1])
);
const schemaSql = read('docs/marketplace-schema.sql');
for (const m of schemaSql.matchAll(/marketplace-dashboard\.html#([\w-]+)/g)) {
    if (!portalSlugs.has(m[1]) && !portalAliases.has(m[1])) {
        fail('docs/marketplace-schema.sql', `links to #${m[1]} but the portal maps no such tab`);
    }
}

// 20. A cross-page link must land somewhere too. The footer's "System FAQ"
//     pointed at `index.html#faq` on five pages while index.html carried no such
//     id and the only FAQ copy lived on services.html, so the click loaded the
//     home page at the top with a fragment that resolved to nothing.
const pageIds = new Map(
    pages.map((page) => [
        page,
        new Set([...read(page).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])),
    ])
);
const DYNAMIC_HREF = /\$\{|<|>/; // markup a script builds at runtime is not a static link
for (const page of pages) {
    const html = read(page);
    const seen = new Set();
    for (const m of html.matchAll(/href="([^"#]+\.html)#([^"]+)"/g)) {
        const [, target, fragment] = m;
        if (DYNAMIC_HREF.test(m[0])) continue;
        if (!pageIds.has(target)) continue; // external or a page this suite does not read
        if (seen.has(target + '#' + fragment)) continue;
        seen.add(target + '#' + fragment);
        if (!pageIds.get(target).has(fragment)) {
            fail(page, `link to ${target}#${fragment} — ${target} has no element with that id`);
        }
    }
}

if (failures.length) {
    console.error(`content check failed (${failures.length}):`);
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
}
console.log(`content check passed: ${pages.length} pages verified.`);
