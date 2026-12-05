// Creates a Razorpay order for a contract's escrow.
//
// The browser sends only a contract id. The amount comes from the contract row
// on the server, the caller must be that contract's client, and the key secret
// never leaves this function. Without RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET the
// function answers 503, and the portal does not show a Fund button, so an
// unconfigured deployment cannot present a checkout that always fails.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';
import { buildOrderBody, publicOrder } from './order.mjs';

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS, 'Content-Type': 'application/json' }
    });
}

Deno.serve(async (request: Request) => {
    if (request.method === 'OPTIONS') {
        return new Response('ok', { headers: CORS });
    }

    const keyId = Deno.env.get('RAZORPAY_KEY_ID') || '';
    const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET') || '';
    const url = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    if (!keyId || !keySecret || !url || !anonKey || !serviceKey) {
        return json({ enabled: false, error: 'Payments are not configured on this deployment.' }, 503);
    }
    if (request.method === 'GET') {
        return json({ enabled: true });
    }
    if (request.method !== 'POST') {
        return json({ error: 'Method not allowed.' }, 405);
    }

    const jwt = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
        return json({ error: 'Sign in to fund escrow.' }, 401);
    }
    const auth = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data: userData, error: userError } = await auth.auth.getUser(jwt);
    if (userError || !userData?.user) {
        return json({ error: 'Sign in to fund escrow.' }, 401);
    }

    let body: { contract_id?: unknown };
    try {
        body = await request.json();
    } catch {
        return json({ error: 'Body is not JSON.' }, 400);
    }
    const contractId = typeof body?.contract_id === 'string' ? body.contract_id.trim() : '';
    if (!contractId) {
        return json({ error: 'contract_id is required.' }, 400);
    }

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: contract, error: contractError } = await admin
        .from('contracts')
        .select('id, client_id, agreed_amount, status, escrow_state')
        .eq('id', contractId)
        .maybeSingle();
    if (contractError) {
        return json({ error: 'The contract could not be read.' }, 500);
    }
    if (!contract) {
        return json({ error: 'Contract not found.' }, 404);
    }
    if (contract.client_id !== userData.user.id) {
        return json({ error: 'Only the client can fund this contract.' }, 403);
    }
    if (contract.status !== 'active') {
        return json({ error: 'Only an active contract can be funded.' }, 409);
    }
    if (contract.escrow_state !== 'none') {
        return json({ error: 'This contract already has an escrow record.' }, 409);
    }

    // A second order while the first checkout is still open lets the client pay
    // twice: the webhook funds from the first capture and ignores the second.
    // Order rows are recorded in payment_events, which only this function and
    // the webhook write, so the guard needs no extra table.
    const since = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { data: inFlight, error: inFlightError } = await admin
        .from('payment_events')
        .select('event_id')
        .eq('provider', 'razorpay-order')
        .eq('event_type', 'order.created')
        .gte('received_at', since)
        .filter('payload->>contract_id', 'eq', contractId)
        .limit(1)
        .maybeSingle();
    if (inFlightError) {
        return json({ error: 'The payment state could not be read.' }, 500);
    }
    if (inFlight) {
        return json({ error: 'A payment for this contract is already in progress. Finish it or wait 30 minutes.' }, 409);
    }

    let orderBody;
    try {
        orderBody = buildOrderBody({ amount: contract.agreed_amount, contractId });
    } catch (err) {
        return json({ error: (err as Error).message }, 400);
    }

    const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
            Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(orderBody)
    });
    const order = await response.json().catch(() => null);
    if (!response.ok || !order?.id) {
        // 502 tells the page the provider failed; the raw provider error stays
        // out of the browser because it can name the key or the account.
        return json({ error: 'The payment provider refused the order.' }, 502);
    }

    // Best effort: the order exists at the provider, so a failed insert must not
    // turn a usable checkout into an error. It only weakens the double-pay guard.
    const { error: recordError } = await admin.from('payment_events').insert({
        provider: 'razorpay-order',
        event_id: order.id,
        event_type: 'order.created',
        payload: {
            contract_id: contractId,
            order_id: order.id,
            amount: order.amount,
            currency: order.currency
        }
    });
    if (recordError) {
        console.error('Could not record the payment order', recordError.message);
    }

    return json(publicOrder(order, keyId));
});
