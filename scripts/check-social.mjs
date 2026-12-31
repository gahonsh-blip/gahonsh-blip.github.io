// Guards the daily social pipeline and the preview server's documented config.
// Run with: npm run test:social
//
// Two defects this pins down:
//   1. server.js bound 3000 and ignored PORT, although .env.example documents
//      PORT as configurable. `PORT=8123 npm run dev` silently served on 3000.
//   2. social/render.py rewrote social/daily.json without the title,
//      description and tags the Apps Script uses for the caption. Running the
//      Daily Short workflow and merging its PR therefore left the post with no
//      caption. The renderer must carry those fields over.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(root, file), 'utf8');
const failures = [];
let checks = 0;

function ok(name, condition, detail = '') {
    checks += 1;
    if (condition) {
        console.log('ok   ' + name);
    } else {
        failures.push(name + (detail ? ': ' + detail : ''));
        console.log('FAIL ' + name + (detail ? '  -> ' + detail : ''));
    }
}

// --- 1. The preview server honours PORT -------------------------------------
const server = read('server.js');
ok('server.js reads PORT from the environment', /process\.env\.PORT/.test(server));
ok('server.js still defaults to 3000',
    /process\.env\.PORT[\s\S]{0,80}\|\|\s*3000/.test(server));
const envExample = read('.env.example');
ok('.env.example documents PORT', /^#?\s*PORT\b/m.test(envExample));

// --- 2. The renderer keeps the caption the Apps Script owns -----------------
const renderer = read('social/render.py');
ok('render.py reads the manifest already on disk', /previous\s*=\s*json\.loads/.test(renderer));
ok('render.py carries title over', /for key in \("title", "description", "tags"\)/.test(renderer));
ok('render.py writes bytes and a source', /"bytes":\s*size/.test(renderer) && /"source":/.test(renderer));
ok('render.py refuses a tiny render', /size < 20000/.test(renderer));

// --- 3. The committed manifest is well formed --------------------------------
const manifestPath = join(root, 'social', 'daily.json');
ok('social/daily.json exists', existsSync(manifestPath));

if (existsSync(manifestPath)) {
    let manifest = null;
    try {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch (err) {
        ok('social/daily.json is valid JSON', false, err.message);
    }
    if (manifest) {
        ok('social/daily.json is valid JSON', true);
        ok('the manifest has a date', /^\d{4}-\d{2}-\d{2}$/.test(String(manifest.date || '')),
            'date=' + manifest.date);
        ok('the video URL is an https page on the site',
            /^https:\/\/gahonsh-blip\.github\.io\//.test(String(manifest.video_url || '')),
            String(manifest.video_url));
        ok('the manifest has a positive duration',
            Number(manifest.duration_seconds) > 0, 'duration_seconds=' + manifest.duration_seconds);
        ok('the manifest carries a caption the post can use',
            Boolean(manifest.title || manifest.description),
            'title and description are both empty');
    }
}

// --- 4. The workflow publishes the Short through a pull request -------------
// A 2026-12-31 web edit rewrote the workflow to `git push origin HEAD:main` and
// rewrote tests/daily-short-idempotency.test.mjs to bless it, so `main` — the
// deployed site — moved with no suite and no audit entry. Pin the publish path
// itself: the branch push must be the feature branch, and the Short reaches
// main only through `gh pr create`.
const workflowPath = join(root, '.github', 'workflows', 'daily-video.yml');
if (!existsSync(workflowPath)) {
    ok('the Daily Short workflow exists', false, '.github/workflows/daily-video.yml is missing');
} else {
    const workflow = readFileSync(workflowPath, 'utf8');
    ok('the Daily Short opens a pull request instead of pushing to main',
        /gh pr create --base main --head "\$BRANCH"/.test(workflow));
    ok('the Daily Short pushes only its own date branch',
        /git push -u origin "\$BRANCH"/.test(workflow));
    ok('the Daily Short never pushes to main',
        !/git\s+push\b[^\n]*(?:HEAD:main|:\s*main\b|origin\s+main\b)/.test(workflow));
}

if (failures.length) {
    console.error('\nsocial check FAILED: ' + failures.length + ' problem(s)');
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
}
console.log('\nsocial check passed: ' + checks + ' case(s) verified.');
