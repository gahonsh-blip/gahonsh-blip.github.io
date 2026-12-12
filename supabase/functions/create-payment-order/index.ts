// Creates a Razorpay order for a contract's escrow.
//
// The browser sends only a contract id. The amount comes from the contract row
// on the server, the caller must be that contract's client, and the key secret
// never leaves this function. Without RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET the
// function answers 503, and the portal does not show a Fund button, so an
// unconfigured deployment cannot present a checkout that always fails.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';
import { buildOrderBody, publicOrder, resolvePaymentMode } from './order.mjs';

const CORS = {
    'Access-Control-Allow-Origin': 'https://gahonsh-blip.github.io',
    'Vary': 'Origin',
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
    const modeCheck = resolvePaymentMode(keyId, Deno.env.get('RAZORPAY_MODE') || 'test');
    if (!modeCheck.ok) {
        return json({ enabled: false, error: modeCheck.error }, 503);
    }

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

    // Keys are not enough: an un-migrated project has no payment_orders table
    // and no contracts.escrow_state, so the order would fail after the client
    // had already opened checkout. Answer disabled instead, and the portal
    // hides the button with the setup message it already knows how to show.
    if (request.method === 'GET') {
        const { error: orderTableError } = await admin
            .from('payment_orders')
            .select('id', { head: true })
            .limit(1);
        const { error: escrowColumnError } = await admin
            .from('contracts')
            .select('escrow_state', { head: true })
            .limit(1);
        if (orderTableError || escrowColumnError) {
            return json({
                enabled: false,
                error: 'Payment tables are not migrated on this deployment. Apply docs/marketplace-schema.sql.'
            }, 503);
        }
        return json({ enabled: true, mode: modeCheck.mode });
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

    let orderBody;
    try {
        orderBody = buildOrderBody({ amount: contract.agreed_amount, contractId });
    } catch (err) {
        return json({ error: (err as Error).message }, 400);
    }

    // One open checkout per contract. The partial unique index behind this RPC
    // makes the reservation atomic: a concurrent request gets NULL instead of
    // creating a second order, so the client cannot pay twice while the first
    // webhook is still in flight.
    const { data: reservationId, error: reserveError } = await admin.rpc('reserve_payment_order', {
        p_contract_id: contractId,
        p_amount: contract.agreed_amount,
        p_currency: 'INR'
    });
    if (reserveError) {
        return json({ error: 'The payment state could not be read.' }, 500);
    }
    if (!reservationId) {
        return json({ error: 'A payment for this contract is already in progress. Finish it or wait 30 minutes.' }, 409);
    }

    let order: any = null;
    try {
        const response = await fetch('https://api.razorpay.com/v1/orders', {
            method: 'POST',
            headers: {
                Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(orderBody)
        });
        order = await response.json().catch(() => null);
        if (!response.ok || !order?.id) throw new Error('provider refused');
    } catch {
        // Release the slot so the client can retry immediately; 502 tells the
        // page the provider failed. A network throw must not leave the 30-minute
        // reservation behind. The raw provider error stays out of the browser
        // because it can name the key or the account.
        const { error: cancelError } = await admin.from('payment_orders')
            .update({ status: 'cancelled', updated_at: new Date().toISOString() })
            .eq('id', reservationId);
        if (cancelError) {
            console.error('Could not release the payment reservation', cancelError.message);
            return json({
                error: 'The payment provider failed and the reservation could not be released. Wait 30 minutes and try again.'
            }, 503);
        }
        return json({ error: 'The payment provider refused the order.' }, 502);
    }

    // Best effort: the order exists at the provider, so a failed update must not
    // turn a usable checkout into an error. The reservation expires in 30
    // minutes anyway.
    const { error: recordError } = await admin.from('payment_orders')
        .update({ provider_order_id: order.id, updated_at: new Date().toISOString() })
        .eq('id', reservationId);
    if (recordError) {
        console.error('Could not record the payment order', recordError.message);
    }

    return json(publicOrder(order, keyId, modeCheck.mode));
});
