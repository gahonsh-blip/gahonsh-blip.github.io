// Pure helpers for the Razorpay order call. No key, no network: the handler
// does the I/O and this module is what the tests pin.
//
// Razorpay takes the amount in the smallest currency unit, so ₹1,200 is 120000
// paise. A float rupee value must be rounded once, not truncated, or ₹99.99
// becomes 9998 paise and the client is short by a paisa.

export const MIN_PAISE = 100;          // ₹1
export const MAX_PAISE = 1000000000;   // ₹1,00,00,000, the ledger cap
export const PAYMENT_MODES = ['test', 'live'];

// A test key must never be used as if it were live, and a live key must never
// be used for a test run. The key id carries the mode, so it is checked on the
// server before an order is created. `test` is the safe default: a deployment
// that forgets RAZORPAY_MODE cannot take a real payment by accident.
export function resolvePaymentMode(keyId, mode = 'test') {
    const wanted = String(mode || 'test').trim().toLowerCase();
    if (!PAYMENT_MODES.includes(wanted)) {
        return { ok: false, error: 'RAZORPAY_MODE must be test or live.' };
    }
    const key = String(keyId || '').trim();
    const prefix = wanted === 'test' ? 'rzp_test_' : 'rzp_live_';
    if (!key.startsWith(prefix)) {
        return {
            ok: false,
            error: `RAZORPAY_KEY_ID must be a ${wanted} key (${prefix}...).`
        };
    }
    return { ok: true, mode: wanted };
}

export function toPaise(amount) {
    const value = Number(amount);
    if (!Number.isFinite(value)) return null;
    return Math.round(value * 100);
}

export function validateOrderAmount(amount) {
    const paise = toPaise(amount);
    if (paise === null || paise < MIN_PAISE || paise > MAX_PAISE) {
        return { ok: false, error: 'The contract amount must be between ₹1 and ₹1,00,00,000.' };
    }
    return { ok: true, paise };
}

export function buildOrderBody({ amount, contractId, currency = 'INR' } = {}) {
    const checked = validateOrderAmount(amount);
    if (!checked.ok) throw new Error(checked.error);
    const id = String(contractId || '').trim();
    if (!id) throw new Error('contract_id is required.');
    return {
        amount: checked.paise,
        currency,
        // The current Orders API capture object. Without automatic capture the
        // provider can leave the payment authorized instead of captured, and
        // the webhook would treat it as a hold, so escrow would never fund.
        payment: {
            capture: 'automatic',
            capture_options: {
                automatic_expiry_period: 12,
                refund_speed: 'normal'
            }
        },
        // A receipt must be unique per order. A retry after a failed checkout
        // is a new order, so the contract id alone is not enough.
        receipt: `contract_${id.slice(0, 8)}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        notes: { contract_id: id }
    };
}

// What the browser may see. The key secret never leaves the function.
export function publicOrder(order, keyId, mode = 'test') {
    return {
        order_id: order?.id || null,
        amount: order?.amount ?? null,
        currency: order?.currency || 'INR',
        key_id: keyId,
        mode: PAYMENT_MODES.includes(mode) ? mode : 'test'
    };
}
