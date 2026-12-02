#!/usr/bin/env node
/**
 * The payment webhook is the one place a provider can write into the ledger, so
 * its signature check is tested for real, not only reviewed.
 *
 * signature.mjs uses Web Crypto, which Node 18+ provides, so the same code the
 * Edge Function runs is exercised here without Deno. The handler itself is
 * checked statically: the secret must come from the environment, a bad
 * signature must be refused before the body is parsed, and no key may be
 * committed.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signBody, verifySignature, parseSignatureHeader } from '../supabase/functions/payment-webhook/signature.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HANDLER = readFileSync(join(ROOT, 'supabase', 'functions', 'payment-webhook', 'index.ts'), 'utf8');

let failures = 0;
const check = (name, ok, extra = '') => {
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + extra));
    if (!ok) failures += 1;
};

const secret = 'test-signing-secret';
const body = JSON.stringify({ id: 'evt_1', type: 'payment.captured', amount: 1000 });
const signature = await signBody(secret, body);

check('a correctly signed body verifies', await verifySignature(secret, body, signature));
check('the sha256= prefix is accepted', await verifySignature(secret, body, 'sha256=' + signature));
check('an upper-case hex signature is accepted', await verifySignature(secret, body, signature.toUpperCase()));
check('a different secret is refused', !(await verifySignature('other-secret', body, signature)));
check('a tampered body is refused', !(await verifySignature(secret, body + ' ', signature)));
check('a malformed header is refused', !(await verifySignature(secret, body, 'not-a-signature')));
check('an empty secret is refused', !(await verifySignature('', body, signature)));
check('a missing header is refused', !(await verifySignature(secret, body, null)));
check('the parser rejects a short hex string', parseSignatureHeader('abc123') === null);
check('the parser accepts a 64-character hex string', parseSignatureHeader(signature) === signature);

check('the handler reads the secret from the environment',
    /Deno\.env\.get\('PAYMENT_WEBHOOK_SECRET'\)/.test(HANDLER));
check('the handler refuses to run without a secret', /if \(!secret\)/.test(HANDLER));
check('the handler verifies the signature before parsing the body',
    HANDLER.indexOf('verifySignature(') < HANDLER.indexOf('JSON.parse('));
check('a bad signature answers 401', /Invalid signature\.' \}, 401\)/.test(HANDLER));
check('the handler writes through the service-role client',
    /SUPABASE_SERVICE_ROLE_KEY/.test(HANDLER) && /record_payment_event/.test(HANDLER));
check('the provider name comes from the environment',
    /Deno\.env\.get\('PAYMENT_PROVIDER_NAME'\)/.test(HANDLER));
check('the handler does not read a member session',
    !/auth\.getSession|ANON_KEY/.test(HANDLER));

const committed = readFileSync(join(ROOT, 'supabase', 'functions', 'payment-webhook', 'signature.mjs'), 'utf8') + HANDLER;
check('no provider key is committed',
    !/rzp_(live|test)_[A-Za-z0-9]{8,}|sk_live_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9]{8,}/.test(committed));

if (failures) {
    console.error('\npayment webhook check failed: ' + failures + ' case(s).');
    process.exit(1);
}
console.log('\npayment webhook check passed.');
