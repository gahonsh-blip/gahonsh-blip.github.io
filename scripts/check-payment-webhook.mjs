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
import {
    signatureFromHeaders, normalizeEvent, classifyPaymentEvent, readContractRef,
    RAZORPAY_SIGNATURE_HEADER, RAZORPAY_EVENT_ID_HEADER
} from '../supabase/functions/payment-webhook/razorpay.mjs';
import {
    buildOrderBody, validateOrderAmount, publicOrder, toPaise, resolvePaymentMode
} from '../supabase/functions/create-payment-order/order.mjs';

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

// --- Razorpay native headers and event mapping -----------------------------
// The provider sends its own header names and puts the event type in `event`,
// not `type`. The mapping is exercised with a real signature over a
// Razorpay-shaped body, so "documented" cannot drift from "implemented".
const razorpayBody = JSON.stringify({
    event: 'payment.captured',
    payload: {
        payment: {
            entity: {
                id: 'pay_123',
                amount: 150000,
                currency: 'INR',
                notes: { contract_id: '7b562419-0000-0000-0000-000000000000' }
            }
        }
    }
});
const razorpaySignature = await signBody(secret, razorpayBody);
const razorpayHeaders = {
    [RAZORPAY_SIGNATURE_HEADER]: razorpaySignature,
    [RAZORPAY_EVENT_ID_HEADER]: 'evt_razorpay_1'
};

check('the Razorpay signature header is read',
    signatureFromHeaders(razorpayHeaders, 'razorpay') === razorpaySignature);
check('a real Razorpay body verifies through the extracted header',
    await verifySignature(secret, razorpayBody, signatureFromHeaders(razorpayHeaders, 'razorpay')));
check('the Razorpay event id comes from X-Razorpay-Event-Id',
    normalizeEvent(JSON.parse(razorpayBody), razorpayHeaders, 'razorpay').eventId === 'evt_razorpay_1');
check('the Razorpay event type comes from the body event field',
    normalizeEvent(JSON.parse(razorpayBody), razorpayHeaders, 'razorpay').eventType === 'payment.captured');
check('a Razorpay body is detected even with the default provider name',
    normalizeEvent(JSON.parse(razorpayBody), razorpayHeaders).provider === 'razorpay');
check('a generic body still maps id/type',
    (() => {
        const e = normalizeEvent({ id: 'evt_2', type: 'payment' }, {}, 'provider');
        return e.eventId === 'evt_2' && e.eventType === 'payment' && e.provider === 'provider';
    })());
check('a Razorpay body without an event id or type is rejected',
    (() => {
        const e = normalizeEvent({ event: '' }, {}, 'razorpay');
        return !e.eventId || !e.eventType;
    })());

check('payment.captured funds escrow',
    classifyPaymentEvent('payment.captured') === 'fund'
    && classifyPaymentEvent('order.paid') === 'fund');
check('an authorization is not a capture',
    classifyPaymentEvent('payment.authorized') === 'other');
check('a processed refund moves escrow',
    classifyPaymentEvent('refund.processed') === 'refund'
    && classifyPaymentEvent('refund.created', { payload: { refund: { entity: { status: 'processed' } } } }) === 'refund');
check('a pending refund does not move escrow',
    classifyPaymentEvent('refund.created', { payload: { refund: { entity: { status: 'pending' } } } }) === 'other'
    && classifyPaymentEvent('refund.created') === 'other');
check('a failed refund never moves escrow',
    classifyPaymentEvent('refund.failed', { payload: { refund: { entity: { status: 'failed' } } } }) === 'other');
check('a processed transfer releases escrow',
    classifyPaymentEvent('transfer.processed') === 'release'
    && classifyPaymentEvent('transfer.created', { payload: { transfer: { entity: { status: 'processed' } } } }) === 'release');
check('a failed or reversed transfer does not release',
    classifyPaymentEvent('transfer.failed', { payload: { transfer: { entity: { status: 'failed' } } } }) === 'payout_failed'
    && classifyPaymentEvent('transfer.reversed', { payload: { transfer: { entity: { status: 'reversed' } } } }) === 'payout_failed'
    && classifyPaymentEvent('transfer.created') === 'other');
check('a failed checkout is not a money event but frees the order',
    classifyPaymentEvent('payment.failed') === 'payment_failed');

const ref = readContractRef(JSON.parse(razorpayBody));
check('the contract id is read from the payment notes',
    ref.contractId === '7b562419-0000-0000-0000-000000000000');
check('the amount is read in the smallest currency unit',
    ref.amountMinor === 150000);
check('a refund amount is read from the refund entity',
    readContractRef({ event: 'refund.processed', payload: { refund: { entity: { amount: 40000, notes: { contract_id: 'c-1' } } } } }).amountMinor === 40000);
check('a body with no contract reference yields null',
    readContractRef({ event: 'payment.captured' }).contractId === null);

check('the handler uses the Razorpay-aware mapping',
    /normalizeEvent\(/.test(HANDLER) && /signatureFromHeaders\(/.test(HANDLER));

// --- Razorpay order creation ------------------------------------------------
const ORDER = readFileSync(join(ROOT, 'supabase', 'functions', 'create-payment-order', 'index.ts'), 'utf8');
const ORDER_MODULE = readFileSync(join(ROOT, 'supabase', 'functions', 'create-payment-order', 'order.mjs'), 'utf8');

check('rupees become paise with one rounding', toPaise(1200) === 120000 && toPaise(99.99) === 9999);
check('a contract amount of ₹1,200 is accepted', validateOrderAmount(1200).ok === true
    && validateOrderAmount(1200).paise === 120000);
check('a zero or negative amount is refused', validateOrderAmount(0).ok === false
    && validateOrderAmount(-5).ok === false);
check('a non-numeric amount is refused', validateOrderAmount('abc').ok === false);
check('an amount above the ledger cap is refused', validateOrderAmount(10000001).ok === false);
check('the order body carries the contract id in notes',
    (() => {
        const body = buildOrderBody({ amount: 1200.5, contractId: '7b562419-0000-0000-0000-000000000000' });
        return body.amount === 120050
            && body.currency === 'INR'
            && body.notes.contract_id === '7b562419-0000-0000-0000-000000000000'
            && body.receipt.startsWith('contract_');
    })());
check('the order asks the provider to capture, not only authorize',
    buildOrderBody({ amount: 1200, contractId: 'c-1' }).payment?.capture === 'automatic');
check('an order without a contract id is refused',
    (() => { try { buildOrderBody({ amount: 1200 }); return false; } catch { return true; } })());
check('the public order carries the key id, never the secret',
    (() => {
        const pub = publicOrder({ id: 'order_1', amount: 120000, currency: 'INR' }, 'rzp_test_public');
        return pub.order_id === 'order_1' && pub.key_id === 'rzp_test_public' && !('secret' in pub);
    })());
check('the public order says which mode the key belongs to',
    publicOrder({ id: 'order_1' }, 'rzp_test_public', 'test').mode === 'test'
    && publicOrder({ id: 'order_2' }, 'rzp_live_public', 'live').mode === 'live');
check('a test key is accepted only in test mode',
    resolvePaymentMode('rzp_test_abc123', 'test').ok === true
    && resolvePaymentMode('rzp_test_abc123', 'live').ok === false);
check('a live key is accepted only in live mode',
    resolvePaymentMode('rzp_live_abc123', 'live').ok === true
    && resolvePaymentMode('rzp_live_abc123', 'test').ok === false);
check('an unknown mode is refused',
    resolvePaymentMode('rzp_test_abc123', 'staging').ok === false);
check('a missing key is refused',
    resolvePaymentMode('', 'test').ok === false);
check('the order function reads its keys from the environment',
    /Deno\.env\.get\('RAZORPAY_KEY_ID'\)/.test(ORDER) && /Deno\.env\.get\('RAZORPAY_KEY_SECRET'\)/.test(ORDER));
check('the order function reads the mode and refuses a mismatch',
    /RAZORPAY_MODE/.test(ORDER) && /resolvePaymentMode\(/.test(ORDER) && /modeCheck\.ok/.test(ORDER));
check('the order function refuses to run without keys', /503/.test(ORDER) && /enabled: false/.test(ORDER));
check('the order function verifies the caller', /auth\.getUser\(jwt\)/.test(ORDER));
check('the order function reads the amount from the contract', /agreed_amount/.test(ORDER));
check('the order function requires the contract client', /client_id !== userData\.user\.id/.test(ORDER));
check('the order function refuses an already-funded contract', /escrow_state !== 'none'/.test(ORDER));
check('the order function refuses a second order while one is in flight',
    /reserve_payment_order/.test(ORDER) && /already in progress/.test(ORDER));
check('the order function records the order before returning it',
    /payment_orders/.test(ORDER) && /provider_order_id/.test(ORDER));
check('the order function releases the slot when the provider fails',
    /status: 'cancelled'/.test(ORDER) && /catch \{/.test(ORDER));
check('the order function calls the Razorpay orders API',
    /api\.razorpay\.com\/v1\/orders/.test(ORDER));
check('the order module holds no key', !/rzp_(live|test)_[A-Za-z0-9]{8,}/.test(ORDER_MODULE));

const committed = readFileSync(join(ROOT, 'supabase', 'functions', 'payment-webhook', 'signature.mjs'), 'utf8')
    + HANDLER + ORDER + ORDER_MODULE;
check('no provider key is committed',
    !/rzp_(live|test)_[A-Za-z0-9]{8,}|sk_live_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9]{8,}/.test(committed));

if (failures) {
    console.error('\npayment webhook check failed: ' + failures + ' case(s).');
    process.exit(1);
}
console.log('\npayment webhook check passed.');
