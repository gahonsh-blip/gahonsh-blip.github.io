// Dependency-free accessibility regression checks for the static pages.
// Run with: npm run test:a11y
//
// These guard the fixes for the PageSpeed Insights / Lighthouse findings:
// icon-only links and buttons need accessible names, every page needs one
// <main> landmark, iframes need a title, and the JS-injected theme toggle's
// accessible name must contain its visible text (WCAG 2.5.3).
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const fail = (file, msg) => failures.push(`${file}: ${msg}`);

// Pages that intentionally have no <main> landmark: redirect stubs and the
// Google Search Console verification file (which must stay byte-exact).
const NO_MAIN = new Set(['home.html', 'dasbord.html', 'googleb9deb43124fcee02.html']);

const pages = readdirSync(root).filter((f) => f.endsWith('.html')).sort();

// An element is named if it has aria-label, a non-empty title, or visible
// text. Icon-only controls with a title are announced by their title.
const hasName = (attrs, inner) => {
    if (/aria-label\s*=\s*"\s*[^"]/.test(attrs)) return true;
    if (/\btitle\s*=\s*"\s*[^"]/.test(attrs)) return true;
    const text = inner.replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, '').trim();
    return text.length > 0;
};

const ICON_ONLY = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
const ICON_BUTTON = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
const FA_ICON = /<i\b[^>]*class="[^"]*fa-[\w-]+/;

for (const page of pages) {
    const html = readFileSync(join(root, page), 'utf8');

    // 1. Links and buttons whose only content is an icon need an accessible
    //    name (aria-label or title).
    for (const m of html.matchAll(ICON_ONLY)) {
        if (FA_ICON.test(m[2]) && !hasName(m[1], m[2])) {
            fail(page, `icon-only link without a name: ${m[0].slice(0, 80)}`);
        }
    }
    for (const m of html.matchAll(ICON_BUTTON)) {
        if (FA_ICON.test(m[2]) && !hasName(m[1], m[2])) {
            fail(page, `icon-only button without a name: ${m[0].slice(0, 80)}`);
        }
    }

    // 2. Every <iframe> needs a title for screen readers.
    for (const m of html.matchAll(/<iframe\b([^>]*)>/gi)) {
        if (!/\btitle\s*=/.test(m[1])) {
            fail(page, 'iframe without a title attribute');
        }
    }

    // 3. One <main> landmark per page (Lighthouse landmark-one-main).
    if (!NO_MAIN.has(page)) {
        const count = (html.match(/<main\b/g) || []).length;
        if (count !== 1) {
            fail(page, `expected exactly one <main> landmark, found ${count}`);
        }
    }

    // 4. Every <select> needs an aria-label or an associated <label for>.
    for (const m of html.matchAll(/<select\b([^>]*)>/gi)) {
        const id = (m[1].match(/\bid\s*=\s*"([^"]+)"/) || [])[1];
        const labelled = id && new RegExp(`<label[^>]*\\bfor\\s*=\\s*"${id}"`).test(html);
        if (!/aria-label\s*=\s*"\s*[^"]/.test(m[1]) && !labelled) {
            fail(page, `select without aria-label or <label for>: ${m[0].slice(0, 80)}`);
        }
    }

    // 5. Text fields need a name too. A placeholder disappears as soon as the
    //    user types, so it is not a label (WCAG 2.1 SC 1.3.1 / 4.1.2).
    for (const m of html.matchAll(/<(input|textarea)\b([^>]*)>/gi)) {
        const tag = m[1].toLowerCase();
        const attrs = m[2];
        if (tag === 'input') {
            const type = (attrs.match(/\btype\s*=\s*"([^"]+)"/i) || [])[1] || 'text';
            if (!['text', 'email', 'search', 'password', 'url', 'tel', 'number'].includes(type.toLowerCase())) continue;
        }
        const named = /aria-label\s*=\s*"\s*[^"]/.test(attrs)
            || /aria-labelledby\s*=\s*"\s*[^"]/.test(attrs)
            || /\btitle\s*=\s*"\s*[^"]/.test(attrs);
        const id = (attrs.match(/\bid\s*=\s*"([^"]+)"/) || [])[1];
        const labelled = id && new RegExp(`<label[^>]*\\bfor\\s*=\\s*"${id}"`).test(html);
        if (!named && !labelled) {
            fail(page, `field without a label, aria-label or title: ${m[0].slice(0, 80)}`);
        }
    }
}

// 6. Theme toggle: the accessible name must contain the visible text.
const script = readFileSync(join(root, 'script.js'), 'utf8');
if (!/aria-label",\s*"Switch to "\s*\+/.test(script)) {
    fail('script.js', 'theme toggle aria-label no longer tracks the visible Light/Dark text');
}
if (!/aria-hidden="true"><\/i>\s*(Dark|Light)/.test(script.replace(/\\'/g, "'"))) {
    fail('script.js', 'theme toggle icon should be aria-hidden so it is not read as text');
}

// 7. Light-theme text contrast. The old light accent (#0284c7) only reached
//    4.1:1 on white and 3.6:1 on the tinted pills, so light mode had text that
//    was hard to read. Keep the accent and the theme button at WCAG AA 4.5:1.
const hexToRgb = (hex) => {
    const h = hex.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const luminance = (rgb) => {
    const f = (v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
};
const contrast = (a, b) => {
    const l1 = luminance(a);
    const l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};
const checkContrast = (file, label, fg, bg) => {
    const ratio = contrast(hexToRgb(fg), hexToRgb(bg));
    if (ratio < 4.5) {
        fail(file, `${label} ${fg} on ${bg} is ${ratio.toFixed(2)}:1, needs 4.5:1`);
    }
};

const themeCss = readFileSync(join(root, 'theme.css'), 'utf8');
const accent = (themeCss.match(/body\.light-mode\s*\{[^}]*--accent-cyan:\s*(#[0-9a-f]{6})/i) || [])[1];
if (!accent) {
    fail('theme.css', 'light-mode --accent-cyan is missing');
} else {
    checkContrast('theme.css', 'light-mode accent', accent, '#ffffff');
    checkContrast('theme.css', 'light-mode accent', accent, '#f8fafc');
}

const lightBtn = (script.match(/isCurrentLight \? "(#[0-9a-f]{6})" :/) || [])[1];
if (!lightBtn) {
    fail('script.js', 'light theme toggle background not found');
} else {
    checkContrast('script.js', 'light theme toggle', lightBtn, '#ffffff');
}

const contact = readFileSync(join(root, 'contact.html'), 'utf8');
const whatsapp = (contact.match(/\.btn-whatsapp-direct\s*\{[^}]*background:\s*(#[0-9a-f]{6})/i) || [])[1];
if (!whatsapp) {
    fail('contact.html', 'WhatsApp button background not found');
} else {
    checkContrast('contact.html', 'WhatsApp button text', whatsapp, '#ffffff');
}

// 9. Mobile layout guards. The home hero CTA row and the jobs/talent search
//    rows must wrap or shrink instead of forcing a horizontal scroll at 390 px
//    or 320 px.
const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
const ctaGroup = indexHtml.match(/\.home-cta-row\s*\{([^}]*)\}/);
if (!ctaGroup || !/flex-wrap\s*:\s*wrap/.test(ctaGroup[1])) {
    fail('index.html', 'homepage .home-cta-row must wrap on narrow screens');
}

const jobsHtml = readFileSync(join(root, 'jobs.html'), 'utf8');
const searchInput = jobsHtml.match(/\.search-bar-wrapper input\s*\{([^}]*)\}/);
if (!searchInput || !/min-width\s*:\s*0/.test(searchInput[1])) {
    fail('jobs.html', 'search input must be allowed to shrink on narrow screens');
}
const searchButton = jobsHtml.match(/\.btn-search\s*\{([^}]*)\}/);
if (!searchButton || !/flex-shrink\s*:\s*0/.test(searchButton[1])) {
    fail('jobs.html', 'search button must not shrink out of the bar');
}

const talentHtml = readFileSync(join(root, 'find-talent.html'), 'utf8');
const talentInput = talentHtml.match(/\.search-talent-box input\s*\{([^}]*)\}/);
if (!talentInput || !/min-width\s*:\s*0/.test(talentInput[1])) {
    fail('find-talent.html', 'search input must be allowed to shrink on narrow screens');
}
const talentButton = talentHtml.match(/\.btn-search\s*\{([^}]*)\}/);
if (!talentButton || !/flex-shrink\s*:\s*0/.test(talentButton[1])) {
    fail('find-talent.html', 'search button must not shrink out of the bar');
}

// A nowrap badge next to a long title inside a padded card used to widen the
// whole grid column past a 320 px phone.
if (!/\.marketplace-container\s*>\s*\*\s*\{[^}]*min-width\s*:\s*0/.test(jobsHtml)) {
    fail('jobs.html', 'marketplace grid children must allow min-width: 0');
}
const jobCardMobile = jobsHtml.match(/@media\s*\(max-width:\s*600px\)\s*\{([\s\S]*?)\n        \}/);
if (!jobCardMobile || !/\.job-card-header\s*\{[^}]*flex-wrap\s*:\s*wrap/.test(jobCardMobile[1])) {
    fail('jobs.html', 'job card header must wrap on narrow screens');
}

// ---------------------------------------------------------------------------
// 5. Light mode contrast for bright accent text.
//
// theme.css lightens every surface, so a colour chosen against an ink card
// (a status pill, a bid error, an availability badge) keeps its hue but loses
// its contrast. Measured on the live pages: #34d399 on a white card is 1.9:1,
// #fbbf24 is 1.7:1, #a7f3d0 is 1.2:1 — a success message nobody can read.
// Any of these accents used as `color:` needs a `body.light-mode` override,
// either in theme.css or in the page's own style block.
// ---------------------------------------------------------------------------
const ACCENT_COLORS = ['34d399', '4ade80', '22c55e', '10b981', 'a7f3d0', '6ee7b7',
    'fbbf24', 'facc15', 'fca5a5', 'f87171', '38bdf8', '7dd3fc'];
const NO_LIGHT_MODE = new Set(['dashboard.html', 'admin.html', 'home.html', 'dasbord.html',
    'thank-you.html', 'googleb9deb43124fcee02.html']);

const lightSelectors = (css) => [...css.matchAll(/(body\.light-mode[^{}]*)\{/g)]
    .flatMap((m) => m[1].split(',').map((part) => part.trim().replace(/\s+/g, ' ')))
    .filter(Boolean);

const globalLight = lightSelectors(themeCss);

for (const page of pages) {
    if (NO_LIGHT_MODE.has(page)) continue;
    const html = readFileSync(join(root, page), 'utf8');
    const ownCss = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
    const light = [...globalLight, ...lightSelectors(ownCss)];

    for (const style of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
        for (const rule of style[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            const selector = rule[1].trim().replace(/\s+/g, ' ');
            const colors = [...rule[2].matchAll(/(?:^|;)\s*color\s*:\s*#([0-9a-f]{6})\b/gi)].map((m) => m[1].toLowerCase());
            if (!colors.some((c) => ACCENT_COLORS.includes(c))) continue;
            const parts = selector.split(',').map((part) => part.trim());
            const covered = parts.every((part) => light.some((l) => l.includes(part)));
            if (!covered) {
                fail(page, `bright accent text needs a light-mode override: ${selector}`);
            }
        }
    }
}

// A page that paints its own dark surfaces must answer light mode. The
// homepage declares its own palette (--bg/--card/--text), which theme.css never
// remaps: turning light mode on whitened the body while every card stayed
// #070c19 and its inherited text turned #0f172a — 1.09:1, invisible. Any dark
// custom property a page declares in :root must therefore be remapped by the
// theme.css light-mode block or by the page's own `body.light-mode` rules.
const themeCssSource = readFileSync(join(root, 'theme.css'), 'utf8');
const themeLightVars = new Set(
    [...themeCssSource.matchAll(/body\.light-mode\s*\{([^}]*)\}/g)]
        .flatMap((m) => [...m[1].matchAll(/(--[\w-]+)\s*:/g)].map((v) => v[1]))
);
const relativeLuminance = (hex) => {
    const h = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const channel = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
for (const page of pages) {
    const html = readFileSync(join(root, page), 'utf8');
    if (!/theme\.css/.test(html)) continue;
    const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
    const ownLight = [...css.matchAll(/body\.light-mode[^{]*\{[^}]*\}/g)].map((m) => m[0]).join('\n');
    const darkVars = [...css.matchAll(/:root\s*\{([^}]*)\}/g)]
        .flatMap((m) => [...m[1].matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6})\b/gi)])
        .filter((m) => relativeLuminance(m[2]) < 0.05)
        .map((m) => m[1]);
    for (const name of darkVars) {
        if (!themeLightVars.has(name) && !ownLight.includes(name)) {
            fail(page, `dark ${name} needs a body.light-mode remap, or light-mode text disappears on it`);
        }
    }
}

const dashboardHtml = readFileSync(join(root, 'marketplace-dashboard.html'), 'utf8');
const portalTabs = dashboardHtml.match(/\.portal-tabs\s*\{([^}]*)\}/);
if (!portalTabs || !/flex-wrap\s*:\s*wrap/.test(portalTabs[1])) {
    fail('marketplace-dashboard.html', 'portal tab strip must wrap on narrow screens');
}

// The fees page carries a three-column payout table (Stage / What happens /
// Who acts). "Client and freelancer" set a cell min-content of 92 px, so at
// 320 px the table was 307 px wide inside a 246 px card and pushed the whole
// page to scrollWidth 344. Only `overflow-wrap: anywhere` shrinks a cell's
// min-content width — `break-word` does not — so the rule is required here.
const feesHtml = readFileSync(join(root, 'fees.html'), 'utf8');
const feesCells = feesHtml.match(/th\s*,\s*td\s*\{([^}]*)\}/);
if (!feesCells || !/overflow-wrap\s*:\s*anywhere/.test(feesCells[1])) {
    fail('fees.html', 'table cells must break long words so the payout table fits a 320 px screen');
}

if (failures.length) {
    console.error(`a11y check failed (${failures.length}):`);
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
}
console.log(`a11y check passed: ${pages.length} pages verified.`);
