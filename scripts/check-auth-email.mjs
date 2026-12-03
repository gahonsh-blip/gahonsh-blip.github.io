#!/usr/bin/env node
/**
 * Is the auth mailer ready for real signups?
 *
 *   npm run check:auth-email
 *
 * Reads the project's public auth settings and sends one signup probe, so the
 * answer is measured instead of assumed:
 *
 *   PASS  a signup was accepted, so the mailer is sending
 *   WARN  the mailer answered 429 — the built-in sender's cap, or a custom SMTP
 *         limit that was never raised (Authentication -> Rate Limits)
 *
 * The probe creates one unconfirmed account with a random address. It can never
 * sign in (no mailbox), so delete it in Authentication -> Users when convenient.
 */
import { readFileSync } from 'node:fs';

const CONFIG = readFileSync('supabase-config.js', 'utf8');
const URL = (CONFIG.match(/GAHONSH_PRODUCTION_URL = "([^"]+)"/) || [])[1];
const KEY = (CONFIG.match(/GAHONSH_PUBLISHABLE_KEY = "([^"]+)"/) || [])[1];
if (!URL || !KEY) {
    console.error('project URL or key not found in supabase-config.js');
    process.exit(1);
}

const call = async (path, body) => {
    const res = await fetch(`${URL}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { apikey: KEY, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, json };
};

let failures = 0;
const say = (ok, name, detail = '') => {
    if (!ok) failures += 1;
    console.log(`${ok ? 'ok  ' : 'WARN'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const settings = await call('/auth/v1/settings');
if (settings.status !== 200) {
    console.error(`could not read auth settings: HTTP ${settings.status}`);
    process.exit(1);
}

const confirmRequired = settings.json.mailer_autoconfirm === false;
const signupOpen = settings.json.disable_signup === false;

say(signupOpen, 'signup is open', `disable_signup=${settings.json.disable_signup}`);
say(true, 'email confirmation is ' + (confirmRequired ? 'required' : 'off'),
    confirmRequired ? 'every new account needs the link before it can sign in' : 'accounts sign in immediately');

const probeEmail = `probe.${Date.now().toString(36)}@example.com`;
const probe = await call('/auth/v1/signup', {
    email: probeEmail,
    password: 'Probe-' + Date.now().toString(36) + '-pass!',
    data: { full_name: 'Auth mailer probe', role: 'freelancer' },
});

if (probe.status === 200 || probe.status === 201) {
    say(true, 'the mailer accepted a signup', `HTTP ${probe.status}`);
    if (probe.json && probe.json.session) {
        console.log('      the project auto-confirms, so no email is sent at all');
    } else {
        console.log('      a confirmation email was queued — check the inbox and the Resend log');
    }
} else if (probe.status === 429) {
    say(false, 'the mailer accepted a signup',
        'HTTP 429 — the hourly email cap is reached. Custom SMTP is off, or its limit was never raised.');
} else {
    say(false, 'the mailer accepted a signup',
        `HTTP ${probe.status} ${probe.json?.msg || probe.json?.message || ''}`);
}

console.log('');
if (failures) {
    console.log('Not ready for real signups. Runbook: docs/SETUP.md, "Step 0".');
    console.log('After the SMTP change, run this again; it should print ok.');
    process.exit(1);
}
console.log('The auth mailer is ready: a signup is accepted, not rate limited.');
console.log('Next: npm run e2e:live');
