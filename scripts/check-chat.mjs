#!/usr/bin/env node
/**
 * Chat assistant checks.
 *
 * The assistant routes free text to an intent, and the audit intents read the
 * signed-in account. Both were broken once: "mera profile" was a keyword of
 * the profile *wizard*, so every "is my profile set up?" question started the
 * six-step form instead of showing the report. These checks run the real
 * keyword table and the real scorer, so the same regression cannot return.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'chat-widget.js');
const src = fs.readFileSync(file, 'utf8');
const voiceSrc = fs.readFileSync(path.join(root, 'assets/js/voice-input.js'), 'utf8');

let failures = 0;
const results = [];
function check(name, ok, detail) {
    results.push({ name, ok, detail });
    if (!ok) failures += 1;
}

/** Slice out a balanced [..] / {..} region, ignoring brackets inside strings. */
function sliceBalanced(text, openIndex) {
    const pairs = { '[': ']', '{': '}', '(': ')' };
    const open = text[openIndex];
    const close = pairs[open];
    if (!close) throw new Error('not a bracket: ' + open);
    let depth = 0;
    let quote = null;
    for (let i = openIndex; i < text.length; i += 1) {
        const ch = text[i];
        const prev = text[i - 1];
        if (quote) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) break; continue; }
        if (ch === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2); if (i < 0) break; i += 1; continue; }
        if (ch === open) depth += 1;
        else if (ch === close) {
            depth -= 1;
            if (depth === 0) return text.slice(openIndex, i + 1);
        }
    }
    throw new Error('unbalanced ' + open);
}

// Top-level functions inside the IIFE close with a four-space indent. Using
// that instead of brace counting keeps regex literals such as /\p{M}/u from
// being mistaken for code blocks.
function extractFunction(name) {
    const at = src.indexOf('function ' + name + '(');
    if (at < 0) throw new Error('function not found: ' + name);
    const end = src.indexOf('\n    }', at);
    if (end < 0) throw new Error('function end not found: ' + name);
    return src.slice(at, end + '\n    }'.length);
}

function extractAsyncFunction(name) {
    const at = src.indexOf('async function ' + name + '(');
    if (at < 0) throw new Error('async function not found: ' + name);
    const end = src.indexOf('\n    }', at);
    if (end < 0) throw new Error('function end not found: ' + name);
    return src.slice(at, end + '\n    }'.length);
}

// ---------------------------------------------------------------- keyword table
const kbAt = src.indexOf('var KB = [');
if (kbAt < 0) throw new Error('KB table not found');
const kbSrc = sliceBalanced(src, src.indexOf('[', kbAt));
const sandbox = {
    a: (href, label) => label,
    t: (en) => en,
    L: new Proxy({}, { get: (_, key) => '#' + String(key) }),
    BASE: '',
    console
};
const KB = vm.runInNewContext('(' + kbSrc + ')', sandbox);
const normSrc = extractFunction('norm');
const scoreSrc = extractFunction('score');
const { norm, score } = vm.runInNewContext(
    normSrc + '\n' + scoreSrc + '\n({ norm: norm, score: score })', {}
);

function best(text) {
    let top = null;
    let topScore = 0;
    KB.forEach((intent) => {
        const s = score(text, intent);
        if (s > topScore) { topScore = s; top = intent; }
    });
    return topScore >= 2 ? top.id : null;
}

// ------------------------------------------------------------ intent routing
const routing = [
    ['mera profile kitna set hai', 'profileAudit'],
    ['Pahle ap mera profile dekhen or rwport batayen to', 'profileAudit'],
    ['Dekhiye to mera profile set huwa hai ya nahi to batayen?', 'profileAudit'],
    ['मेरा प्रोफाइल कितना सेटअप हुआ है', 'profileAudit'],
    ['मेरा प्रोफाइल कैसा है', 'profileAudit'],
    ['mera profile report do', 'profileAudit'],
    ['check my profile', 'profileAudit'],
    ['mera profile banao', 'buildProfileBot'],
    ['profile update karna hai', 'buildProfileBot'],
    ['mere project me kya kami hai', 'jobAudit'],
    ['project posting me kya kami hai', 'jobAudit'],
    ['job post check karo', 'jobAudit'],
    ['प्रोजेक्ट में क्या कमी है', 'jobAudit'],
    ['resume upload karna hai', 'uploadResumeBot'],
    ['post a job', 'postJobBot'],
    ['file kaise upload karun', 'fileUpload'],
    ['फाइल कैसे भेजूं', 'fileUpload'],
    ['escrow kab release hoga', 'marketplacePayment'],
    ['payout kab milega', 'marketplacePayment'],
    ['payment kaise hota hai', 'payment'],
    ['how do i start as a client', 'nextSteps'],
    ['नया हूँ कैसे शुरू करूँ', 'nextSteps'],
    // A service plus a price or timeline question answers the modifier first
    // and appends one line about the service, so either intent is correct.
    ['excel dashboard price', 'excel|pricing'],
    ['pdf design kitne ka hai', 'pdf|pricing'],
    ['how long for a website', 'web|timeline']
];
routing.forEach(([text, want]) => {
    const got = best(text);
    const allowed = want.split('|');
    check('routes "' + text + '" to ' + want, allowed.indexOf(got) > -1, 'got ' + got);
});

// The wizard must not claim the bare "mera profile" / "my profile" phrases
// again; that is what hijacked the status questions.
const buildIntent = KB.find((i) => i.id === 'buildProfileBot');
const buildKw = (buildIntent.kw || []).map((k) => k.toLowerCase().trim());
check('buildProfileBot no longer owns "mera profile"', !buildKw.includes('mera profile'));
check('buildProfileBot no longer owns "my profile"', !buildKw.includes('my profile'));

// ------------------------------------------------------- smart job brief parser
// A pasted job brief used to be answered with the website price card because
// "Full-Stack Web Development" matched the web intent. These checks run the
// real parser and prove it extracts only what the text says, then asks for the
// rest instead of inventing a budget.
function extractArray(name) {
    const at = src.indexOf('var ' + name + ' = [');
    if (at < 0) throw new Error('array not found: ' + name);
    const start = src.indexOf('[', at);
    return src.slice(at, start + sliceBalanced(src, start).length);
}
const briefFns = [
    'briefClean', 'briefNormalize', 'briefField', 'briefCategory', 'briefJobType',
    'briefBudget', 'briefDuration', 'briefExperience', 'briefSkills', 'briefTitle',
    'parseJobBrief', 'looksLikeJobBrief', 'hasTaskValue', 'taskValueIsValid',
    'missingJobFields', 'smartBriefLines', 'choiceList', 'parseChoice', 'parseNumber',
    'parseSkillList', 'displayTaskValue', 'jobSteps'
];
const briefCode = [
    extractArray('JOB_CATEGORIES'), extractArray('JOB_DURATIONS'),
    extractArray('JOB_LEVELS'), extractArray('JOB_TYPES'), extractArray('KNOWN_SKILLS')
].join('\n') + '\n' + briefFns.map(extractFunction).join('\n');
const briefCtx = {
    console,
    lang: 'en',
    task: null,
    t: (en) => en,
    escapeHtml: (value) => String(value)
};
const briefApi = vm.runInNewContext(
    briefCode + '\n({ parseJobBrief, looksLikeJobBrief, missingJobFields, smartBriefLines })',
    briefCtx
);

const pastedBrief = `# 1. Project Title Complete, Audit, Fix & Launch GAHONSH Freelancing Marketplace - Full-Stack Development Project
# 2. Category Full-Stack Web Development
# 3. Pricing Model Fixed Price
# 4. Total Budget Enter the actual amount you are prepared to pay for the complete work. Important: The current GAHONSH job-posting form requires a minimum fixed budget of USD $20. Do not enter a false budget.
# 5. Estimated Duration 1 to 3 months
# 6. Detailed Scope & Requirements
We are looking for an experienced Full-Stack Developer to complete, audit and launch our marketplace.
PROJECT REQUIREMENTS:
1. Complete Website Development
2. Client Features
3. Freelancer Features
Preferred technologies: HTML, CSS and JavaScript, React / TypeScript, Supabase PostgreSQL, GitHub, Cloudflare Pages.
`;
check('a pasted job brief is detected as a job post', briefApi.looksLikeJobBrief(pastedBrief) === true);
check('a short service question is not a job brief',
    briefApi.looksLikeJobBrief('excel dashboard price') === false);
check('a profile question is not a job brief',
    briefApi.looksLikeJobBrief('mera profile kitna set hai') === false);

const draft = briefApi.parseJobBrief(pastedBrief);
check('the brief title is extracted', /GAHONSH Freelancing Marketplace/.test(draft.title), draft.title);
check('the brief category is mapped to a real job category',
    draft.category === 'Web Engineering', draft.category);
check('the brief pricing model is fixed', draft.job_type === 'fixed', draft.job_type);
check('the brief duration is mapped', draft.estimated_duration === '1 to 3 months', draft.estimated_duration);
check('the brief experience level is inferred', draft.experience_level === 'expert', draft.experience_level);
check('the brief skills are extracted',
    draft.required_skills.includes('HTML') && draft.required_skills.includes('Supabase'),
    JSON.stringify(draft.required_skills));
check('the brief scope keeps its sub-headings',
    draft.description.includes('Complete Website Development'), draft.description.slice(0, 80));
check('a platform minimum is not turned into the client budget',
    draft.budget_min === undefined, String(draft.budget_min));
const missing = briefApi.missingJobFields(draft).map((step) => step.key);
check('only the missing field is asked', missing.length === 1 && missing[0] === 'budget',
    JSON.stringify(missing));

const simpleDraft = briefApi.parseJobBrief(
    'Need an Excel dashboard. Budget: $500. Duration: 2 weeks. Skills: Excel, VBA.'
);
check('an explicit budget is read', simpleDraft.budget_min === 500, String(simpleDraft.budget_min));
check('a two-week duration maps to the short band',
    simpleDraft.estimated_duration === 'Less than 1 month', simpleDraft.estimated_duration);
check('the simple brief category is Excel', simpleDraft.category === 'Excel Automation', simpleDraft.category);
check('the simple brief keeps its skills',
    simpleDraft.required_skills.includes('Excel') && simpleDraft.required_skills.includes('VBA'),
    JSON.stringify(simpleDraft.required_skills));

check('the smart brief path runs before keyword routing',
    src.indexOf('if (looksLikeJobBrief(clean))') > -1 &&
    src.indexOf('if (looksLikeJobBrief(clean))') < src.indexOf('var ranked = KB.map('));
check('a seeded task skips fields the brief already answered',
    /task\.skipFilled/.test(src) && /function taskValueIsValid\(/.test(src));
check('the file picker is part of the chat',
    /id="gc-file"/.test(src) && /id="gc-file-btn"/.test(src));
check('the selected file is attached through the Files service',
    /Files\.upload\(\{ jobId: jobId, scope: 'job', file: file \}\)/.test(src));
check('a chat attachment runs the shared safety scan before it is held',
    /async function scanBriefFile\(/.test(src) &&
    src.indexOf('var scan = await scanBriefFile(file);') < src.indexOf('pendingJobFile = file;', src.indexOf('var scan = await scanBriefFile(file);')));
const dashboardSrc = fs.readFileSync(path.join(root, 'marketplace-dashboard.html'), 'utf8');
const dashboardTransferVersion = dashboardSrc.match(/assets\/js\/file-transfer\.js\?v=(\d+)/);
const chatTransferVersion = src.match(/assets\/js\/file-transfer\.js\?v=(\d+)/);
check('chat lazy-loads the same file-transfer cache version as the marketplace panel',
    Boolean(dashboardTransferVersion && chatTransferVersion &&
        dashboardTransferVersion[1] === chatTransferVersion[1]));
const transferSrc = fs.readFileSync(path.join(root, 'assets/js/file-transfer.js'), 'utf8');
check('the shared scanner is exported at IIFE scope, not inside mount()',
    /async function scanFile\(/.test(transferSrc) &&
    transferSrc.indexOf('async function scanFile(') < transferSrc.indexOf('function mount(options)') &&
    /window\.GahonshFileTransfer\s*=\s*\{[^}]*scanFile/.test(transferSrc));
check('cancelling a job clears the pending file',
    /function cancelTask\(\)[\s\S]{0,260}?pendingJobFile = null/.test(src));

// The file picker is the other half of "paste a brief". Run the real handler
// with fake File objects: a TXT brief starts the smart flow, a binary file is
// held for upload, and a script/oversized file is refused before any write.
const fileFns = ['briefFileExt', 'briefFileIsText', 'readBriefFile', 'looksLikeJobBrief'];
const blockedAt = src.indexOf('var BLOCKED_BRIEF_EXT = ');
const blockedEnd = src.indexOf('\n', blockedAt);
const blockedLine = src.slice(blockedAt, blockedEnd);
const fileState = { smart: null, task: null, messages: [], scan: { status: 'clean', detail: '' } };
const fileCtx = {
    pendingJobFile: null,
    startSmartJobBrief: (raw, file) => { fileState.smart = { raw, file }; fileCtx.pendingJobFile = file; },
    startTask: (type, opts) => { fileState.task = { type, opts }; },
    addMsg: (kind, message) => { fileState.messages.push(message); },
    scanBriefFile: async () => fileState.scan,
    t: (en) => en,
    escapeHtml: (value) => String(value),
    console
};
const fileApi = vm.runInNewContext(
    blockedLine + '\n' + fileFns.map(extractFunction).join('\n') + '\n' +
    extractAsyncFunction('handleBriefFile') + '\n({ handleBriefFile })',
    fileCtx
);
const textFile = {
    name: 'brief.txt', size: 1200, type: 'text/plain',
    text: async () => pastedBrief
};
await fileApi.handleBriefFile(textFile);
check('a TXT brief file starts the smart job flow',
    !!fileState.smart && fileState.smart.file === textFile && fileCtx.pendingJobFile === textFile);

fileState.smart = null;
fileState.task = null;
fileCtx.pendingJobFile = null;
fileState.messages = [];
fileState.scan = { status: 'suspicious', detail: 'PDF contains active content.' };
await fileApi.handleBriefFile(textFile);
check('a file blocked by the safety scan never starts a task',
    !fileState.smart && !fileState.task && fileCtx.pendingJobFile === null &&
    /blocked by the safety scan/i.test(fileState.messages.join(' ')));

fileState.smart = null;
fileState.task = null;
fileCtx.pendingJobFile = null;
fileState.messages = [];
fileState.scan = { status: 'clean', detail: '' };
const pdfFile = { name: 'brief.pdf', size: 1200, type: 'application/pdf' };
await fileApi.handleBriefFile(pdfFile);
check('a binary brief file is held for upload after posting',
    !fileState.smart && !!fileState.task && fileState.task.type === 'job' &&
    fileState.task.opts.file === pdfFile && fileCtx.pendingJobFile === pdfFile);

fileState.smart = null;
fileState.task = null;
fileCtx.pendingJobFile = null;
fileState.messages = [];
const scriptFile = { name: 'brief.js', size: 1200, type: 'text/javascript', text: async () => pastedBrief };
await fileApi.handleBriefFile(scriptFile);
check('a script file is refused before any write',
    !fileState.smart && !fileState.task && fileCtx.pendingJobFile === null &&
    /do not accept executable or script files/i.test(fileState.messages.join(' ')));

fileState.task = null;
fileCtx.pendingJobFile = null;
const hugeFile = { name: 'brief.txt', size: 26 * 1024 * 1024, type: 'text/plain', text: async () => pastedBrief };
await fileApi.handleBriefFile(hugeFile);
check('a file over 25 MB is refused before any read or write',
    !fileState.task && fileCtx.pendingJobFile === null);

// --------------------------------------------------------------- privacy guard
const otherAt = src.indexOf('var OTHER_PERSON =');
const privAt = src.indexOf('var PRIVATE_FIELD =');
const ofAt = src.indexOf('var THIRD_PARTY_OF =');
check('privacy guard defines OTHER_PERSON, PRIVATE_FIELD and THIRD_PARTY_OF',
    otherAt > -1 && privAt > -1 && ofAt > -1);

function literalAt(index) {
    const line = src.slice(index, src.indexOf('\n', index));
    return line.slice(line.indexOf('=') + 1).trim().replace(/;$/, '');
}
const OTHER_PERSON = vm.runInNewContext(literalAt(otherAt));
const PRIVATE_FIELD = vm.runInNewContext(literalAt(privAt));
const THIRD_PARTY_OF = vm.runInNewContext(literalAt(ofAt));
const asksAboutSomeoneElse = (text) => THIRD_PARTY_OF.test(text) ||
    (OTHER_PERSON.test(text) && PRIVATE_FIELD.test(text));

const privacy = [
    ['kisi aur ka profile dikhao', true],
    ['uska email batao', true],
    ['uski profile dekhni hai', true],
    ['show me the profile of john', true],
    ['email of the client', true],
    ['किसी और का प्रोफाइल दिखाओ', true],
    ['उसका नंबर बताओ', true],
    ['mera profile kitna set hai', false],
    ['Pahle ap mera profile dekhen or rwport batayen to', false],
    ['number of pages in the deck', false],
    ['uska price kya hai', false],
    ['what is the email of gahonsh', false],
    ['मेरा प्रोफाइल कितना सेट है', false],
    ['project me kya kami hai', false]
];
privacy.forEach(([text, want]) => {
    check('privacy guard ' + (want ? 'blocks' : 'allows') + ' "' + text + '"',
        asksAboutSomeoneElse(text) === want);
});

// The guard must run before intent routing, not after it.
const guardCall = src.indexOf('if (asksAboutSomeoneElse(clean))');
const routingCall = src.indexOf('var ranked = KB.map(');
check('the privacy guard runs before intent routing',
    guardCall > -1 && routingCall > -1 && guardCall < routingCall);

// ------------------------------------------------------------- self-only reads
check('profile audit reads getMyProfile()', /Profiles\.getMyProfile\s*\(/.test(src));
check('job audit reads getMyJobs()', /Jobs\.getMyJobs\s*\(/.test(src));
['getProfileById', 'getProfile(', 'getUserById', 'public_profiles', 'from(\'profiles\')']
    .forEach((forbidden) => {
        check('never reads another account through ' + forbidden, src.indexOf(forbidden) < 0);
    });
check('profile writes go through updateMyProfile()', /Profiles\.updateMyProfile\s*\(/.test(src));

// ------------------------------------------------------------------- step chips
const stepChips = src.match(/setChips\(step\.optional \|\| hasCurrent[\s\S]{0,120}?\);/);
check('every step offers Continue, Skip and Cancel',
    !!stepChips && /continueTask/.test(stepChips[0]) && /skipTask/.test(stepChips[0]) &&
    /cancelTask/.test(stepChips[0]));
check('the Continue chip has a step handler', /function continueTaskStep\(/.test(src));
check('the Continue chip keeps its sign-in behaviour when no task runs',
    /continueTask: function \(\) \{[\s\S]{0,120}?if \(task\) \{ continueTaskStep\(\); return; \}[\s\S]{0,80}?handleContinue\(\);/.test(src));
check('the step hint mentions Continue', /tap Continue to keep it/.test(src));

// ------------------------------------------------------------- greeting detail
check('the greeting lists every gap, not the first two',
    /var gaps = audit\.items\.filter/.test(src) && !/\.slice\(0, 2\)/.test(src));

// ------------------------------------------------------------ resume handoff
// The file picker only exists in the profile editor, so the bot opens it and
// then watches the profile. Both halves are easy to drop by accident.
check('the resume step accepts a force flag for Replace',
    /async function startResumeUpload\(force\)/.test(src) &&
    /startResumeUpload\(true\)/.test(src));
check('the resume step reports a file that is already on file',
    /hasResumeOnFile\(profile\)/.test(src) && /already on file/.test(src));
check('the resume step watches for the upload and re-audits',
    /function watchResumeUpload\(/.test(src) &&
    /resume_updated_at/.test(src) &&
    /showProfileAudit\(profile\)/.test(src));
check('the resume can be opened from the chat',
    /async function openMyResume\(/.test(src) && /Profiles\.getResume\(user\.id\)/.test(src));
check('opening the resume happens after a user gesture',
    /var popup = window\.open\('', '_blank'\);/.test(src));

// ------------------------------------------------------------ draft job check
// A job post is scored before it is published, with the same rubric as a saved
// post, so a thin brief is visible before the client commits to it.
check('the summary scores the draft job',
    /function draftJobFromTask\(/.test(src) && /auditJob\(draftJobFromTask\(\)\)/.test(src));
check('the draft check is part of the review message',
    /renderDraftCheck\(\)/.test(src));
check('a thin draft still allows publishing',
    /You can publish now, or tap Edit/.test(src));

// ---------------------------------------------------------------- bell wiring
const bell = fs.readFileSync(path.join(root, 'notification-bell.js'), 'utf8');
check('the bell bails out of the studio preview',
    /__GAHONSH_STUDIO_PREVIEW__/.test(bell));
check('the bell only shows unread items',
    /unreadCount\(\)/.test(bell) && /data-visible/.test(bell));
check('the bell links to the notifications tab',
    /marketplace-dashboard\.html#notifications/.test(bell));
check('the bell never writes an unescaped value',
    !/innerHTML\s*=\s*[^'"]/.test(bell) || !/innerHTML\s*=\s*[a-zA-Z]/.test(bell));
check('the proposal alert is fire and forget',
    /catch\(function \(\) \{ return false; \}\)/.test(bell));

const pages = fs.readdirSync(root).filter((name) => name.endsWith('.html'));
const withChat = pages.filter((name) => fs.readFileSync(path.join(root, name), 'utf8').includes('chat-widget.js?v='));
const missingBell = withChat.filter((name) => !fs.readFileSync(path.join(root, name), 'utf8').includes('notification-bell.js'));
check('every page with the chat also loads the bell', withChat.length > 0 && missingBell.length === 0,
    missingBell.join(', '));
const duplicateBellPages = pages.filter((name) => {
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    return text.split('notification-bell.js').length > 2;
});
check('no page loads the bell twice', duplicateBellPages.length === 0,
    duplicateBellPages.join(', '));

// Both proposal submit paths must raise the alert: the page form and the chat.
const flow = fs.readFileSync(path.join(root, 'assets/js/job-details-flow.js'), 'utf8');
check('the page form raises the proposal alert', /GahonshAlerts\.proposalSubmitted\(/.test(flow));
check('the chat raises the proposal alert', /GahonshAlerts\.proposalSubmitted\(/.test(src));



// ---------------------------------------------------- file-transfer help accuracy
const fileUploadHelp = KB.find((intent) => intent.id === 'fileUpload');
check('file upload help states the configured R2 per-file ceiling',
    !!fileUploadHelp && /150 MiB per file/.test(fileUploadHelp.en) && /150 MiB/.test(fileUploadHelp.hi));
check('file upload help explains folder packaging and its safety ceilings',
    /Choose folder/.test(fileUploadHelp.en) && /500 files/.test(fileUploadHelp.en) && /250 MiB expanded/.test(fileUploadHelp.en));
check('file upload help no longer advertises stale 25 MB / 10-file limits',
    !/25 MB|10 files per selection/.test(fileUploadHelp.en) && !/25 MB|10 file/.test(fileUploadHelp.hi));
check('file upload help distinguishes structural checks from antivirus',
    /not antivirus or ClamAV/.test(fileUploadHelp.en) && /antivirus या ClamAV नहीं हैं/.test(fileUploadHelp.hi));
check('file upload help describes PowerShell as inert data, not executable content',
    /\.ps1\/.psm1 are inert downloadable project data/.test(fileUploadHelp.en) && /\.ps1\/.psm1 केवल inert downloadable project data/.test(fileUploadHelp.hi));


// --------------------------------------------------------- live voice typing
check('voice interim transcript is typed into the assistant composer',
    /onInterim: function \(info\)[\s\S]{0,700}input\.value = liveText/.test(src));
check('voice interim text dispatches an input event for accessibility and UI listeners',
    /input\.dispatchEvent\(new Event\('input', \{ bubbles: true \}\)\)/.test(src));
check('voice network failures explain that audio may be captured without transcription',
    /microphone recorded audio, but the browser speech-to-text service could not connect/.test(voiceSrc));
check('empty voice results restore the text that was in the composer before recording',
    /input\.value = voiceOriginalInput/.test(src));

// ---------------------------------------------------------------------- report
results.forEach((r) => {
    console.log((r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.ok || !r.detail ? '' : ' (' + r.detail + ')'));
});
if (failures) {
    console.error('\nchat check failed: ' + failures + ' case(s)');
    process.exit(1);
}
console.log('\nchat check passed: ' + results.length + ' case(s) verified.');
