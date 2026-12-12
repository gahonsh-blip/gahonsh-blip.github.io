#!/usr/bin/env node
/**
 * Razorpay test-mode integration contract.
 *
 * This does not call Razorpay: a test run needs the owner's test keys and a
 * linked Route test account. What it does is drive the same pure modules the
 * order function and the webhook run, in the same order, with a test-mode key
 * and a signed Razorpay-shaped event. That catches the integration bugs a
 * unit test of either half alone misses: mode mismatch, an order that is only
 * authorized, a checkout result that never reaches the page, and an event that
 * maps to the wrong escrow transition.
 *
 * The live test-mode runbook is docs/RAZORPAY-TEST-MODE.md.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signBody, verifySignature } from '../supabase/functions/payment-webhook/signature.mjs';
import {
    normalizeEvent, classifyPaymentEvent, readContractRef,
    RAZORPAY_SIGNATURE_HEADER, RAZORPAY_EVENT_ID_HEADER
} from '../supabase/functions/payment-webhook/razorpay.mjs';
import {
    buildOrderBody, publicOrder, resolvePaymentMode, toPaise
} from '../supabase/functions/create-payment-order/order.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORDER_HANDLER = readFileSync(join(ROOT, 'supabase', 'functions', 'create-payment-order', 'index.ts'), 'utf8');
const CLIENT = readFileSync(join(ROOT, 'supabase-client.js'), 'utf8');
const PORTAL = readFileSync(join(ROOT, 'marketplace-dashboard.html'), 'utf8');

let failures = 0;
const check = (name, ok, extra = '') => {
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + extra));
    if (!ok) failures += 1;
};

const TEST_KEY = 'rzp_test_' + 'IntegrationKey123';
const TEST_SECRET = 'test-order-secret';
const WEBHOOK_SECRET = 'test-webhook-secret';
const CONTRACT_ID = '7b562419-0000-0000-0000-000000000000';

// --- 1. The deployment says which mode it is in -----------------------------
check('a test key with RAZORPAY_MODE=test is enabled',
    resolvePaymentMode(TEST_KEY, 'test').ok === true
    && resolvePaymentMode(TEST_KEY, 'test').mode === 'test');
check('the default mode is test, never live',
    resolvePaymentMode(TEST_KEY).ok === true
    && resolvePaymentMode('rzp_live_' + 'IntegrationKey123').ok === false);
check('a live key in test mode is refused',
    resolvePaymentMode('rzp_live_' + 'IntegrationKey123', 'test').ok === false);
check('a test key in live mode is refused',
    resolvePaymentMode(TEST_KEY, 'live').ok === false);
check('the order handler answers the mode on GET',
    /enabled: true, mode: modeCheck\.mode/.test(ORDER_HANDLER));
check('the order handler refuses a mode mismatch with 503',
    /if \(!modeCheck\.ok\)/.test(ORDER_HANDLER) && /503/.test(ORDER_HANDLER));
check('the payment endpoint restricts CORS to the production origin',
    ORDER_HANDLER.includes("'Access-Control-Allow-Origin': 'https://gahonsh-blip.github.io'")
    && !ORDER_HANDLER.includes("'Access-Control-Allow-Origin': '*'")
    && ORDER_HANDLER.includes("'Vary': 'Origin'"));
check('the order function reports a reservation it could not release',
    /reservation could not be released/.test(ORDER_HANDLER)
    && /cancelError/.test(ORDER_HANDLER));
check('the health check refuses an un-migrated project',
    /payment_orders/.test(ORDER_HANDLER)
    && /escrow_state/.test(ORDER_HANDLER)
    && /Payment tables are not migrated/.test(ORDER_HANDLER));

// --- 2. The order is captured, not only authorized --------------------------
const amountRupees = 1250.5;
const orderBody = buildOrderBody({ amount: amountRupees, contractId: CONTRACT_ID });
check('rupees are sent as paise with one rounding',
    orderBody.amount === 125050 && toPaise(amountRupees) === 125050);
check('the order requests automatic capture',
    orderBody.payment?.capture === 'automatic'
    && orderBody.payment?.capture_options?.automatic_expiry_period >= 12
    && orderBody.payment?.capture_options?.refund_speed === 'normal');
check('the order carries the contract id in notes',
    orderBody.notes.contract_id === CONTRACT_ID);
check('the order receipt is short enough for the provider',
    orderBody.receipt.length <= 40);
check('a retry gets a different receipt',
    buildOrderBody({ amount: amountRupees, contractId: CONTRACT_ID }).receipt !== orderBody.receipt);

const providerOrder = {
    id: 'order_test_Integration1',
    amount: orderBody.amount,
    currency: 'INR',
    status: 'created'
};
const browserOrder = publicOrder(providerOrder, TEST_KEY, 'test');
check('the browser gets the provider order, amount and key id',
    browserOrder.order_id === providerOrder.id
    && browserOrder.amount === 125050
    && browserOrder.key_id === TEST_KEY);
check('the browser order says it is test mode',
    browserOrder.mode === 'test');
check('the browser order never contains the key secret',
    !('key_secret' in browserOrder) && !('secret' in browserOrder)
    && JSON.stringify(browserOrder).indexOf(TEST_SECRET) === -1);
check('the browser sends only a contract id, never an amount',
    /body: JSON\.stringify\(\{ contract_id: contractId \}\)/.test(CLIENT)
    && !/body: JSON\.stringify\(\{[^}]*amount/.test(CLIENT));

// --- 3. A signed capture reaches the right escrow ---------------------------
const captureBody = JSON.stringify({
    event: 'payment.captured',
    payload: {
        payment: {
            entity: {
                id: 'pay_test_Integration1',
                order_id: providerOrder.id,
                amount: browserOrder.amount,
                currency: 'INR',
                status: 'captured',
                notes: { contract_id: CONTRACT_ID }
            }
        }
    }
});
const captureSignature = await signBody(WEBHOOK_SECRET, captureBody);
const captureHeaders = {
    [RAZORPAY_SIGNATURE_HEADER]: captureSignature,
    [RAZORPAY_EVENT_ID_HEADER]: 'evt_test_Integration1'
};
check('the test webhook signature verifies',
    await verifySignature(WEBHOOK_SECRET, captureBody, captureSignature));
check('a tampered test webhook is refused',
    !(await verifySignature(WEBHOOK_SECRET, captureBody + ' ', captureSignature)));
check('the test webhook keeps its provider event id',
    normalizeEvent(JSON.parse(captureBody), captureHeaders, 'razorpay').eventId === 'evt_test_Integration1');
check('the test webhook keeps its event type',
    normalizeEvent(JSON.parse(captureBody), captureHeaders, 'razorpay').eventType === 'payment.captured');
check('a captured test payment funds escrow',
    classifyPaymentEvent('payment.captured') === 'fund');
check('the capture names the contract from the order notes',
    readContractRef(JSON.parse(captureBody)).contractId === CONTRACT_ID);
check('the capture amount is read in paise',
    readContractRef(JSON.parse(captureBody)).amountMinor === 125050);

// --- 4. The other test-mode outcomes map to the right transition ------------
const failedBody = JSON.stringify({
    event: 'payment.failed',
    payload: {
        payment: {
            entity: {
                id: 'pay_test_Failed1',
                order_id: providerOrder.id,
                amount: browserOrder.amount,
                currency: 'INR',
                status: 'failed',
                error_description: 'Payment failed'
            }
        }
    }
});
check('a failed checkout maps to payment_failed, not fund',
    classifyPaymentEvent('payment.failed') === 'payment_failed');
check('the failed checkout names its order for reservation cleanup',
    readContractRef(JSON.parse(failedBody)).contractId === null
    && JSON.parse(failedBody).payload.payment.entity.order_id === providerOrder.id);
check('an authorization is a hold, not a capture',
    classifyPaymentEvent('payment.authorized') === 'other');
check('a processed transfer is a release, not a payout',
    classifyPaymentEvent('transfer.processed') === 'release');
check('a failed transfer is a payout failure',
    classifyPaymentEvent('transfer.failed', { payload: { transfer: { entity: { status: 'failed' } } } }) === 'payout_failed');
check('a processed refund is a refund',
    classifyPaymentEvent('refund.processed') === 'refund');

// --- 5. The page tells the truth while the webhook catches up ---------------
check('the page reads the payment mode, not only availability',
    /checkoutStatus\(\)/.test(CLIENT) && /escrowPaymentMode/.test(PORTAL));
check('the page labels a test checkout',
    /TEST MODE/.test(PORTAL) && /Test mode/.test(CLIENT));
check('the page waits for the webhook before claiming success',
    /waitForEscrow/.test(CLIENT) && /Confirmation is still pending/.test(PORTAL));
check('the page handles a dismissed checkout',
    /ondismiss/.test(CLIENT) && /Checkout closed\. No payment was taken\./.test(PORTAL));
check('the page handles a failed checkout',
    /payment\.failed/.test(CLIENT) && /Payment failed:/.test(PORTAL));
check('the page re-enables the button after a failed or closed checkout',
    (PORTAL.match(/fundBtn\.disabled = false;/g) || []).length >= 3);
check('a malformed health answer does not enable checkout',
    /body\.enabled === true/.test(CLIENT));
check('the page bounds a hanging checkout request',
    /AbortController/.test(CLIENT) && /fetchJsonWithTimeout/.test(CLIENT)
    && /}, 5000\)/.test(CLIENT) && /}, 20000\)/.test(CLIENT)
    && /const body = await response\.json\(\)/.test(CLIENT));
check('a failed attempt does not settle a checkout that can still be retried',
    /let lastFailure = null;/.test(CLIENT)
    && /checkout\.on\('payment\.failed'/.test(CLIENT)
    && /ondismiss: \(\) => finish\(lastFailure/.test(CLIENT));
check('the page handles funded, released and refunded escrow separately',
    /state === 'funded'/.test(PORTAL)
    && /state === 'released'/.test(PORTAL)
    && /state === 'refunded'/.test(PORTAL));
check('the escrow poll is bounded by an abort signal',
    /abortSignal/.test(CLIENT) && /controller\.abort\(\)/.test(CLIENT));

// --- 6. No live credential is committed ------------------------------------
check('no Razorpay key or secret is committed in these files',
    !/rzp_(live|test)_[A-Za-z0-9]{8,}|sk_live_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9]{8,}/.test(
        ORDER_HANDLER + CLIENT + PORTAL));

if (failures) {
    console.error('\nRazorpay test-mode check failed: ' + failures + ' case(s).');
    process.exit(1);
}
console.log('\nRazorpay test-mode check passed.');
