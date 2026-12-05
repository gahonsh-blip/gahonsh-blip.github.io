// Pure helpers for the Razorpay order call. No key, no network: the handler
// does the I/O and this module is what the tests pin.
//
// Razorpay takes the amount in the smallest currency unit, so ₹1,200 is 120000
// paise. A float rupee value must be rounded once, not truncated, or ₹99.99
// becomes 9998 paise and the client is short by a paisa.

export const MIN_PAISE = 100;          // ₹1
export const MAX_PAISE = 1000000000;   // ₹1,00,00,000, the ledger cap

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
        receipt: `contract_${id.slice(0, 24)}`,
        notes: { contract_id: id }
    };
}

// What the browser may see. The key secret never leaves the function.
export function publicOrder(order, keyId) {
    return {
        order_id: order?.id || null,
        amount: order?.amount ?? null,
        currency: order?.currency || 'INR',
        key_id: keyId
    };
}
