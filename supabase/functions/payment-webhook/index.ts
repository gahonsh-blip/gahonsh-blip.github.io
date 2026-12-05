// Receives a payment provider webhook and stores the raw event once.
//
// This function does not move money and does not mark a contract paid. It
// verifies the signature, then calls record_payment_event(), which is
// service-role only and idempotent on (provider, event_id). A provider adapter
// (Razorpay Route, Cashfree Easy Split, …) is what maps its own payload shape
// onto this contract; see docs/PAYMENTS-DECISION.md and docs/PAYMENTS-GO-LIVE.md.
//
// Deploy:  supabase functions deploy payment-webhook --no-verify-jwt
// Secrets: supabase secrets set PAYMENT_WEBHOOK_SECRET=<provider signing secret>
//
// The provider secret never leaves this function's environment. Without it the
// function refuses every request, so an unconfigured deployment cannot be used
// to write events.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';
import { verifySignature } from './signature.mjs';
import { signatureFromHeaders, normalizeEvent } from './razorpay.mjs';

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

Deno.serve(async (request: Request) => {
    if (request.method !== 'POST') {
        return json({ error: 'Method not allowed.' }, 405);
    }

    const secret = Deno.env.get('PAYMENT_WEBHOOK_SECRET') || '';
    if (!secret) {
        return json({ error: 'Webhook is not configured.' }, 503);
    }

    const provider = Deno.env.get('PAYMENT_PROVIDER_NAME') || 'provider';

    const raw = await request.text();
    const header = signatureFromHeaders(request.headers, provider);
    if (!(await verifySignature(secret, raw, header))) {
        return json({ error: 'Invalid signature.' }, 401);
    }

    let body: Record<string, unknown>;
    try {
        body = JSON.parse(raw);
    } catch {
        return json({ error: 'Body is not JSON.' }, 400);
    }

    // Razorpay carries the event type in the body's `event` field and the
    // dedupe id in `X-Razorpay-Event-Id`; other providers use `id`/`type`.
    const event = normalizeEvent(body, request.headers, provider);
    if (!event.eventId || !event.eventType) {
        return json({ error: 'Event id and type are required.' }, 400);
    }

    const url = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!url || !serviceKey) {
        return json({ error: 'Webhook is not configured.' }, 503);
    }

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data, error } = await admin.rpc('record_payment_event', {
        p_provider: event.provider,
        p_event_id: event.eventId,
        p_event_type: event.eventType,
        p_payload: event.payload
    });

    if (error) {
        // 500 tells the provider to retry; the event id keeps the retry safe.
        return json({ error: 'Could not record the event.' }, 500);
    }

    return json({ received: true, duplicate: data === false });
});
