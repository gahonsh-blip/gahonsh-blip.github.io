// Provider-native webhook mapping, kept pure so it is tested without Deno, a
// network, or a merchant account.
//
// Razorpay signs the raw body with HMAC-SHA256 and sends the digest in
// `X-Razorpay-Signature`. It sends a unique delivery id in
// `X-Razorpay-Event-Id`, which is the dedupe key: the same event can be
// retried, and the body itself carries no top-level id.
//
// The event *type* is the body's `event` field (`payment.captured`, …). The
// escrow decision is made by the database from that name; this module only
// reads it and never decides that money moved.

export const RAZORPAY_SIGNATURE_HEADER = 'x-razorpay-signature';
export const RAZORPAY_EVENT_ID_HEADER = 'x-razorpay-event-id';

const GENERIC_SIGNATURE_HEADERS = ['x-payment-signature', 'stripe-signature'];

export function headerValue(headers, name) {
    if (!headers || !name) return null;
    if (typeof headers.get === 'function') return headers.get(name);
    const wanted = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === wanted) return headers[key];
    }
    return null;
}

export function signatureFromHeaders(headers, provider = 'provider') {
    const names = provider === 'razorpay'
        ? [RAZORPAY_SIGNATURE_HEADER, ...GENERIC_SIGNATURE_HEADERS]
        : [...GENERIC_SIGNATURE_HEADERS, RAZORPAY_SIGNATURE_HEADER];
    for (const name of names) {
        const value = headerValue(headers, name);
        if (value) return value;
    }
    return null;
}

export function isRazorpayEvent(body, provider = 'provider') {
    if (provider === 'razorpay') return true;
    return !!body && typeof body === 'object'
        && typeof body.event === 'string' && !!body.payload;
}

export function normalizeEvent(body, headers, provider = 'provider') {
    if (isRazorpayEvent(body, provider)) {
        const eventType = typeof body?.event === 'string' ? body.event.trim() : '';
        const headerId = headerValue(headers, RAZORPAY_EVENT_ID_HEADER);
        const eventId = (typeof headerId === 'string' ? headerId.trim() : '')
            || (typeof body?.id === 'string' ? body.id.trim() : '');
        return { provider: 'razorpay', eventId, eventType, payload: body };
    }

    return {
        provider,
        eventId: typeof body?.id === 'string' ? body.id.trim() : '',
        eventType: typeof body?.type === 'string' ? body.type.trim() : '',
        payload: body
    };
}

// Which escrow transition, if any, an event name can cause. The database
// applies the same rules; this copy is what the JS tests pin.
//
// Razorpay event names alone are not enough: `refund.created` can still be
// `pending`, and `refund.failed` is a failure. Only a processed refund or a
// processed transfer moves escrow. An authorization is a hold, not a capture,
// so it does not fund.
export function classifyPaymentEvent(eventType, payload = null) {
    const type = String(eventType || '').trim().toLowerCase();
    if (type === 'payment.captured' || type === 'order.paid') return 'fund';
    if (type === 'payment.failed') return 'payment_failed';

    if (type.startsWith('refund.')) {
        const status = String(payload?.payload?.refund?.entity?.status || '').trim().toLowerCase();
        if (status === 'failed') return 'other';
        if (type === 'refund.processed' || status === 'processed') return 'refund';
        return 'other';
    }

    if (type.startsWith('transfer.')) {
        const status = String(payload?.payload?.transfer?.entity?.status || '').trim().toLowerCase();
        if (status === 'failed' || status === 'cancelled' || status === 'reversed') return 'payout_failed';
        if (type === 'transfer.processed' || status === 'processed') return 'release';
        return 'other';
    }

    return 'other';
}

// The contract a provider event refers to. Razorpay carries it in the order or
// payment `notes`, which is where the create-order call puts it. Amounts are
// in the smallest currency unit (paise for INR).
export function readContractRef(body) {
    const source = body && typeof body === 'object' ? body : {};
    const payment = source?.payload?.payment?.entity || {};
    const order = source?.payload?.order?.entity || {};
    const refund = source?.payload?.refund?.entity || {};
    const transfer = source?.payload?.transfer?.entity || {};
    const notes = payment?.notes || order?.notes || refund?.notes || transfer?.notes || {};
    const rawId = notes?.contract_id ?? source?.contract_id ?? null;
    const contractId = typeof rawId === 'string' && rawId.trim() ? rawId.trim() : null;
    const rawAmount = payment?.amount ?? refund?.amount ?? transfer?.amount ?? source?.amount ?? null;
    const amount = Number(rawAmount);
    const amountMinor = Number.isFinite(amount) && amount > 0 ? Math.round(amount) : null;
    return { contractId, amountMinor };
}
