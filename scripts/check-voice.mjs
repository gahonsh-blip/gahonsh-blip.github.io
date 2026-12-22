#!/usr/bin/env node
/* Voice detector contract: at least 108 cases for quiet, clipped, choppy,
 * short, empty, low-confidence and multilingual speech. The module is loaded
 * in a sandbox so the real detector runs, not a mock.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../assets/js/voice-input.js', import.meta.url), 'utf8');
const ctx = {
    window: {},
    navigator: { mediaDevices: { getUserMedia() {} } },
    document: {},
    console,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Promise,
    RegExp,
    isFinite,
    Float32Array
};
vm.createContext(ctx);
vm.runInContext(source, ctx, { filename: 'voice-input.js' });
const V = ctx.window.GahonshVoice;

let checks = 0;
const failures = [];

function ok(name, condition, detail) {
    checks += 1;
    if (!condition) failures.push(name + (detail ? ' — ' + detail : ''));
}

function frames(value, count) {
    return Array(count == null ? 30 : count).fill(value);
}

function assess(f, text, confidence, lang) {
    return V.assessVoice({ frames: f, frameMs: 100, transcript: text, confidence: confidence == null ? 0.9 : confidence, lang: lang || 'en-IN' });
}

function hasReason(result, reason) {
    return result.reasons.indexOf(reason) > -1;
}

/* ---------------------------------------------------------- normalization */
ok('empty transcript', V.normalizeTranscript('') === '');
ok('whitespace only', V.normalizeTranscript('   \n\t ') === '');
ok('collapse spaces', V.normalizeTranscript('hello    world') === 'hello world');
ok('collapse newlines', V.normalizeTranscript('hello\n\nworld') === 'hello world');
ok('Devanagari danda', V.normalizeTranscript('मुझे वेबसाइट चाहिए।') === 'मुझे वेबसाइट चाहिए.');
ok('repeated punctuation', V.normalizeTranscript('hello!!!') === 'hello!');
ok('leading filler', V.normalizeTranscript('um hello there') === 'hello there');
ok('trailing filler', V.normalizeTranscript('hello there uh') === 'hello there');
ok('filler only', V.normalizeTranscript('um uh') === '');
ok('Hindi preserved', V.normalizeTranscript('मुझे वेबसाइट चाहिए') === 'मुझे वेबसाइट चाहिए');
ok('Hinglish preserved', V.normalizeTranscript('Mujhe website chahiye') === 'Mujhe website chahiye');
ok('punctuation spacing', V.normalizeTranscript('hello , world') === 'hello, world');
ok('zero-width removed', V.normalizeTranscript('he\u200Bllo') === 'hello');
ok('no accidental change', V.normalizeTranscript('Build an Excel dashboard') === 'Build an Excel dashboard');

/* ---------------------------------------------------------- frame metrics */
const m1 = V.analyzeFrames(frames(0.08, 30), 100);
ok('frame count', m1.frameCount === 30);
ok('duration', m1.durationSec === 3);
ok('speech duration', m1.speechDurationSec === 3);
ok('average RMS', m1.avgRms === 0.08);
ok('peak RMS', m1.peakRms === 0.08);
ok('no silence', m1.silenceRatio === 0);
ok('no clipping', m1.clippingRatio === 0);
ok('no cuts', m1.cutCount === 0 && m1.maxGapSec === 0);
ok('speech ratio', m1.speechRatio === 1);
ok('no leading silence', m1.leadingSilenceSec === 0);
ok('no trailing silence', m1.trailingSilenceSec === 0);

const m2 = V.analyzeFrames([0, 0, 0.08, 0.08, 0, 0, 0, 0.08, 0.08, 0], 100);
ok('silence ratio with gaps', m2.silenceRatio === 0.6);
ok('speech ratio with gaps', m2.speechRatio === 0.4);
ok('internal cut count', m2.cutCount === 1);
ok('internal max gap', m2.maxGapSec === 0.3);
ok('leading silence', m2.leadingSilenceSec === 0.2);
ok('trailing silence', m2.trailingSilenceSec === 0.1);
ok('empty frames', V.analyzeFrames([], 100).frameCount === 0);
ok('all silence', V.analyzeFrames(frames(0.001, 10), 100).speechDurationSec === 0);
ok('all clipping', V.analyzeFrames(frames(1, 10), 100).clippingRatio === 1);
ok('single frame', V.analyzeFrames([0.08], 100).speechDurationSec === 0.1);
ok('ten seconds', V.analyzeFrames(frames(0.08, 100), 100).durationSec === 10);
ok('sixty one seconds', V.analyzeFrames(frames(0.08, 610), 100).durationSec === 61);
ok('threshold speech', V.analyzeFrames(frames(0.012, 10), 100).speechDurationSec === 1);
ok('below threshold', V.analyzeFrames(frames(0.011, 10), 100).speechDurationSec === 0);

/* ---------------------------------------------------------- good speech */
const goodTexts = [
    'Need a website for my business',
    'Build an Excel dashboard for 500 products',
    'मुझे वेबसाइट चाहिए',
    'Mujhe website chahiye',
    'Need a mobile app for Android and iOS',
    'Create a PDF brochure for our company',
    'Fix a Python automation bug',
    'Design a logo and brand kit',
    'Build a React dashboard',
    'Need a data analytics report',
    'I need a full stack web application',
    'Create an Excel VBA macro',
    'Build a Flutter app',
    'Write a proposal for a client',
    'Need a five page website',
    'Create a Supabase backend',
    'Design a catalog PDF',
    'Automate a report with Python',
    'Build a marketplace platform',
    'Need a Shopify product page'
];
goodTexts.forEach(function (text, i) {
    const result = assess(frames(0.04 + (i % 6) * 0.01, 20 + i), text, 0.7 + (i % 3) * 0.1, i === 2 ? 'hi-IN' : 'en-IN');
    ok('good speech ' + (i + 1) + ' is usable', result.ok && result.level !== 'poor', JSON.stringify(result.reasons));
    ok('good speech ' + (i + 1) + ' keeps text', result.text === V.normalizeTranscript(text));
    ok('good speech ' + (i + 1) + ' has no volume alarm', !hasReason(result, 'too_quiet') && !hasReason(result, 'clipped') && !hasReason(result, 'choppy'));
});

/* ---------------------------------------------------------- quiet speech */
[
    [0.005, 'no_audio'],
    [0.008, 'no_audio'],
    [0.01, 'no_audio'],
    [0.013, 'too_quiet'],
    [0.014, 'too_quiet'],
    [0.015, 'too_quiet'],
    [0.017, 'too_quiet'],
    [0.019, 'too_quiet'],
    [0.022, 'quiet'],
    [0.025, 'quiet'],
    [0.03, 'quiet'],
    [0.034, 'quiet']
].forEach(function (pair, i) {
    const result = assess(frames(pair[0], 30), 'Need a website for my business', 0.9);
    ok('quiet case ' + (i + 1) + ' is detected', hasReason(result, pair[1]), JSON.stringify(result.reasons));
});

/* ---------------------------------------------------------- clipped speech */
[
    frames(1, 30),
    frames(0.999, 30),
    frames(0.98, 30),
    frames(0.99, 30),
    frames(0.08, 15).concat(frames(1, 15)),
    frames(0.08, 29).concat([1]),
    frames(0.5, 10).concat(frames(1, 20)),
    frames(0.08, 10).concat(frames(1, 10), frames(0.08, 10)),
    frames(0.995, 30),
    frames(0.97, 30),
    frames(0.08, 30).concat(frames(1, 5)),
    frames(1, 5).concat(frames(0.08, 25))
].forEach(function (f, i) {
    const result = assess(f, 'Need a website for my business', 0.9);
    const expectClipped = i !== 9;
    ok('clipping case ' + (i + 1) + (expectClipped ? ' is detected' : ' is not falsely flagged'),
        expectClipped ? hasReason(result, 'clipped') : !hasReason(result, 'clipped'), JSON.stringify(result.reasons));
});

/* ---------------------------------------------------------- choppy speech */
const gap = function (n) { return frames(0, n); };
const speech = function (n) { return frames(0.08, n); };
[
    [speech(10).concat(gap(4), speech(10), gap(4), speech(10), gap(4), speech(10), gap(4), speech(10)), 'choppy'],
    [speech(10).concat(gap(4), speech(10), gap(4), speech(10), gap(4), speech(10)), 'gaps'],
    [speech(10).concat(gap(4), speech(10), gap(4), speech(10)), 'gaps'],
    [speech(10).concat(gap(4), speech(10)), 'none'],
    [speech(10).concat(gap(13), speech(10)), 'choppy'],
    [speech(10).concat(gap(9), speech(10)), 'gaps'],
    [speech(10).concat(gap(3), speech(10), gap(3), speech(10), gap(3), speech(10), gap(3), speech(10)), 'choppy'],
    [speech(10).concat(gap(2), speech(10), gap(2), speech(10), gap(2), speech(10), gap(2), speech(10)), 'none'],
    [speech(10).concat(gap(3), speech(10)), 'none'],
    [speech(10).concat(gap(12), speech(10), gap(12), speech(10)), 'choppy'],
    [speech(10).concat(gap(10), speech(10), gap(10), speech(10)), 'gaps'],
    [speech(10).concat(gap(1), speech(10), gap(1), speech(10), gap(1), speech(10), gap(1), speech(10)), 'none']
].forEach(function (pair, i) {
    const result = assess(pair[0], 'Need a website for my business', 0.9);
    if (pair[1] === 'none') {
        ok('choppy case ' + (i + 1) + ' is not falsely flagged', !hasReason(result, 'choppy') && !hasReason(result, 'gaps'), JSON.stringify(result.reasons));
    } else {
        ok('choppy case ' + (i + 1) + ' is detected as ' + pair[1], hasReason(result, pair[1]), JSON.stringify(result.reasons));
    }
});

/* ---------------------------------------------------------- short / empty */
ok('empty recording is rejected', !assess([], 'Need a website').ok && hasReason(assess([], 'Need a website'), 'no_audio'));
ok('one frame is short', hasReason(assess(frames(0.08, 1), 'Need a website'), 'too_short'));
ok('five frames are short', hasReason(assess(frames(0.08, 5), 'Need a website'), 'too_short'));
ok('seven frames are short', hasReason(assess(frames(0.08, 7), 'Need a website'), 'too_short'));
ok('nine frames are long enough', !hasReason(assess(frames(0.08, 9), 'Need a website'), 'too_short'));
ok('silent recording is rejected', hasReason(assess(frames(0.001, 20), 'Need a website'), 'no_audio'));
ok('low level is too quiet', hasReason(assess(frames(0.014, 20), 'Need a website'), 'too_quiet'));
ok('one clipped frame is short', hasReason(assess(frames(1, 1), 'Need a website'), 'too_short'));
ok('two frames are short', hasReason(assess(frames(0.08, 2), 'Need a website'), 'too_short'));
ok('no frames and text is rejected', !assess([], 'hello there').ok);

/* ---------------------------------------------------------- transcript */
ok('empty transcript is rejected', hasReason(assess(frames(0.08, 30), '', 0.9), 'no_speech'));
ok('filler transcript is rejected', hasReason(assess(frames(0.08, 30), 'um uh', 0.9), 'no_speech'));
ok('one short word is rejected', hasReason(assess(frames(0.08, 30), 'hi', 0.9), 'too_short_text'));
ok('punctuation only is rejected', !assess(frames(0.08, 30), '...', 0.9).ok);
ok('very low confidence is flagged', hasReason(assess(frames(0.08, 30), 'Need a website', 0.2), 'low_confidence'));
ok('medium confidence is flagged', hasReason(assess(frames(0.08, 30), 'Need a website', 0.5), 'uncertain'));
ok('good confidence is not flagged', !hasReason(assess(frames(0.08, 30), 'Need a website', 0.7), 'uncertain'));
ok('zero confidence is not punished', !hasReason(assess(frames(0.08, 30), 'Need a website', 0), 'uncertain'));
ok('very long transcript is flagged', hasReason(assess(frames(0.08, 30), Array(81).fill('word').join(' '), 0.9), 'too_long_text'));
ok('Hindi transcript is detected', assess(frames(0.08, 30), 'मुझे वेबसाइट चाहिए', 0.9).lang === 'hi');
ok('Arabic transcript is detected', assess(frames(0.08, 30), 'أريد موقع ويب', 0.9).lang === 'ar');
ok('Chinese transcript is detected', assess(frames(0.08, 30), '我需要一个网站', 0.9).lang === 'zh');
ok('unsupported script is flagged', hasReason(assess(frames(0.08, 30), '@@@ ### $$$', 0.9), 'unsupported_script'));
ok('unclear punctuation is flagged', hasReason(assess(frames(0.08, 30), 'h@e#l$l%o', 0.9), 'unclear_speech'));
ok('Hinglish uses en-IN', assess(frames(0.08, 30), 'Mujhe website chahiye', 0.9).locale === 'en-IN');
ok('punctuation is normalized in result', assess(frames(0.08, 30), '  Need   a website!!!  ', 0.9).text === 'Need a website!');

/* ---------------------------------------------------------- language */
ok('language Hindi', V.detectLanguage('मुझे वेबसाइट चाहिए') === 'hi');
ok('language English', V.detectLanguage('Need a website') === 'en');
ok('language Arabic', V.detectLanguage('أريد موقع') === 'ar');
ok('language Chinese', V.detectLanguage('我需要网站') === 'zh');
ok('language Japanese', V.detectLanguage('サイトが必要です') === 'ja');
ok('language Korean', V.detectLanguage('웹사이트가 필요합니다') === 'ko');
ok('language Russian', V.detectLanguage('Мне нужен сайт') === 'ru');
ok('language other', V.detectLanguage('12345') === 'other');
ok('Bengali is not flagged unsupported', assess(frames(0.08, 30), 'আমার একটি ওয়েবসাইট দরকার', 0.9).level === 'good');
ok('locale Hindi', V.chooseLocale('मुझे वेबसाइट चाहिए', 'en-IN') === 'hi-IN');
ok('locale Hinglish', V.chooseLocale('Mujhe website chahiye', 'hi-IN') === 'en-IN');
ok('locale Urdu keeps the selected language', V.chooseLocale('مجھے ویب سائٹ چاہیے', 'ur-PK') === 'ur-PK');
ok('locale Traditional Chinese keeps zh-TW', V.chooseLocale('我需要網站', 'zh-TW') === 'zh-TW');
ok('locale preferred fallback', V.chooseLocale('Need a website', 'fr-FR') === 'fr-FR');

/* ---------------------------------------------------------- contract */
const poor = assess([], '');
ok('poor result is not usable', poor.ok === false && poor.level === 'poor');
const good = assess(frames(0.08, 30), 'Need a website for my business', 0.9);
ok('good result is usable', good.ok === true && good.level === 'good');
const fair = assess(frames(0.014, 30), 'Need a website for my business', 0.9);
ok('fair result is usable but flagged', fair.ok === true && fair.level === 'fair' && hasReason(fair, 'too_quiet'));
ok('reasons are unique', good.reasons.filter(function (r, i, all) { return all.indexOf(r) === i; }).length === good.reasons.length);
ok('metrics are returned', good.metrics && good.metrics.frameCount === 30 && good.metrics.durationSec === 3);
ok('text is normalized', good.text === 'Need a website for my business');
ok('locale is returned', good.locale === 'en-IN');
ok('language list is broad', Array.isArray(V.LANGUAGES) && V.LANGUAGES.length >= 15);
ok('recording limit is 15 seconds', V.MAX_RECORD_MS === 15000);
ok('speech service network failures do not immediately end microphone capture', source.includes('!recognitionError) stop();'));
ok('unsupported microphone is reported', V.isSupported() === false);

/* ---------------------------------------------------------- session contract */
function FakeAudioContext() {
    this.state = 'running';
    this.fftSize = 1024;
    this.createMediaStreamSource = function () { return { connect() {}, disconnect() {} }; };
    this.createAnalyser = function () {
        return {
            fftSize: 1024,
            getFloatTimeDomainData(array) { array.fill(0.08); },
            disconnect() {}
        };
    };
    this.resume = function () { return Promise.resolve(); };
    this.close = function () {};
}
function FakeRecognition() {
    this.lang = '';
    this.interimResults = false;
    this.continuous = false;
    this.maxAlternatives = 1;
}
FakeRecognition.prototype.start = function () {
    const self = this;
    setTimeout(function () {
        if (self.onresult) {
            self.onresult({
                resultIndex: 0,
                results: [Object.assign([{ transcript: 'Need a website for my business', confidence: 0.9 }], { isFinal: true })]
            });
        }
    }, 10);
};
FakeRecognition.prototype.stop = function () { if (this.onend) this.onend(); };
FakeRecognition.prototype.abort = function () {};

ctx.window.AudioContext = FakeAudioContext;
ctx.window.SpeechRecognition = FakeRecognition;
ctx.navigator.mediaDevices.getUserMedia = async function () {
    return { getTracks() { return [{ stop() {} }]; } };
};

const session = V.createSession({ lang: 'en-IN' });
await session.start();
await new Promise(function (resolve) { setTimeout(resolve, 150); });
const sessionResult = await session.stop();
ok('session records audio frames', sessionResult && sessionResult.frames.length > 0);
ok('session returns the speech transcript', sessionResult && sessionResult.transcript.indexOf('Need a website') > -1);
ok('session returns a clean error field', sessionResult && sessionResult.error === '');
ok('stopping an inactive session is a no-op', (await session.stop()) === null);

const cancelledSession = V.createSession({ lang: 'en-IN' });
await cancelledSession.start();
const pending = cancelledSession.stop();
cancelledSession.cancel();
ok('cancelling suppresses a late result', (await pending) === null);

if (failures.length) {
    console.error('voice check failed: ' + failures.length + ' of ' + checks + ' case(s)');
    failures.slice(0, 40).forEach(function (failure) { console.error('  FAIL ' + failure); });
    process.exit(1);
}
console.log('voice check passed: ' + checks + ' case(s) verified.');
