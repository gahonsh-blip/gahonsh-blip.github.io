-- Support tickets and the payment record.
--
-- A support thread is private to its member and the owner; the payment tables
-- record a payment that happened outside the platform, with the policy fee
-- computed on the server. Neither moves money.
--
-- Idempotent and safe to re-run.

BEGIN;

-- ----------------------------------------------------------------------------
-- 15. SUPPORT TICKETS AND THE PAYMENT RECORD
-- ----------------------------------------------------------------------------
-- Two record layers, neither of which moves money.
--
-- A support ticket is a private thread between one member and the owner. The
-- member opens it from the portal, the owner answers from the admin page, and
-- the thread closes when the member says so. Writes go through the RPCs below,
-- so a member can never post as staff and never read another member's thread.
--
-- The payment tables record a payment that happened outside the platform: the
-- amount, the method, the reference and the fee the policy says applies. There
-- is no checkout, no card data and no payout here. A provider webhook, once one
-- is connected, writes `payment_events`; the ledger is the record of what the
-- owner has confirmed.

DO $$ BEGIN
    CREATE TYPE support_status AS ENUM ('open', 'answered', 'closed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE payment_status AS ENUM ('recorded', 'refunded', 'failed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS public.support_tickets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    subject TEXT NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 5 AND 140),
    category TEXT NOT NULL DEFAULT 'General'
        CHECK (char_length(btrim(category)) BETWEEN 1 AND 40),
    status support_status NOT NULL DEFAULT 'open',
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE TABLE IF NOT EXISTS public.support_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
    is_staff BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS support_tickets_user_idx
    ON public.support_tickets (user_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx
    ON public.support_messages (ticket_id, created_at);
CREATE INDEX IF NOT EXISTS support_messages_sender_idx
    ON public.support_messages (sender_id);

-- A payment the owner has confirmed, with the policy fee computed on the
-- server. `amount` is what the client paid; `net_amount` is what the
-- freelancer keeps. No column holds card data.
CREATE TABLE IF NOT EXISTS public.payment_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE RESTRICT,
    client_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    recorded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    platform_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
    net_amount NUMERIC(12, 2) NOT NULL CHECK (net_amount >= 0),
    currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
    method TEXT NOT NULL CHECK (method IN ('upi', 'bank_transfer', 'card', 'other')),
    reference TEXT CHECK (reference IS NULL OR char_length(btrim(reference)) <= 120),
    note TEXT CHECK (note IS NULL OR char_length(btrim(note)) <= 500),
    status payment_status NOT NULL DEFAULT 'recorded',
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS payment_transactions_contract_idx
    ON public.payment_transactions (contract_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_transactions_client_idx
    ON public.payment_transactions (client_id);
CREATE INDEX IF NOT EXISTS payment_transactions_freelancer_idx
    ON public.payment_transactions (freelancer_id);
CREATE INDEX IF NOT EXISTS payment_transactions_recorded_by_idx
    ON public.payment_transactions (recorded_by);

-- Raw provider events. One row per provider event id, so a retried webhook is
-- idempotent. Service-role only: no policy and no grant to a browser role.
CREATE TABLE IF NOT EXISTS public.payment_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    provider TEXT NOT NULL CHECK (char_length(btrim(provider)) BETWEEN 1 AND 40),
    event_id TEXT NOT NULL CHECK (char_length(btrim(event_id)) BETWEEN 1 AND 200),
    event_type TEXT NOT NULL CHECK (char_length(btrim(event_type)) BETWEEN 1 AND 80),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    received_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    UNIQUE (provider, event_id)
);

-- The published policy: 2% of the agreed amount, charged to the freelancer.
-- One function so the browser cannot compute a smaller number.
CREATE OR REPLACE FUNCTION public.platform_fee(p_amount NUMERIC)
RETURNS NUMERIC AS $$
    SELECT ROUND(COALESCE(p_amount, 0) * 0.02, 2);
$$ LANGUAGE sql IMMUTABLE;

REVOKE ALL ON FUNCTION public.platform_fee(NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.platform_fee(NUMERIC) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.open_support_ticket(
    p_subject TEXT,
    p_category TEXT,
    p_body TEXT
)
RETURNS UUID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ticket UUID;
    v_subject TEXT := btrim(COALESCE(p_subject, ''));
    v_category TEXT := COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), 'General');
    v_body TEXT := btrim(COALESCE(p_body, ''));
    v_admin RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF char_length(v_subject) < 5 OR char_length(v_subject) > 140 THEN
        RAISE EXCEPTION 'A subject must be 5 to 140 characters.';
    END IF;
    IF char_length(v_category) > 40 THEN
        RAISE EXCEPTION 'A category can be at most 40 characters.';
    END IF;
    IF char_length(v_body) < 10 OR char_length(v_body) > 4000 THEN
        RAISE EXCEPTION 'A message must be 10 to 4000 characters.';
    END IF;

    INSERT INTO public.support_tickets (user_id, subject, category, status)
    VALUES (v_uid, v_subject, v_category, 'open')
    RETURNING id INTO v_ticket;

    INSERT INTO public.support_messages (ticket_id, sender_id, body, is_staff)
    VALUES (v_ticket, v_uid, v_body, public.is_admin());

    -- The owner sees every new thread. A member who is also an admin gets one
    -- notification, not two, because the loop is over admin rows.
    FOR v_admin IN SELECT id FROM public.profiles WHERE role = 'admin' LOOP
        PERFORM public.notify_user(
            v_admin.id,
            'support',
            'New support ticket',
            v_subject,
            'marketplace-dashboard.html#support'
        );
    END LOOP;

    RETURN v_ticket;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.reply_support_ticket(p_ticket_id UUID, p_body TEXT)
RETURNS UUID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ticket RECORD;
    v_staff BOOLEAN;
    v_body TEXT := btrim(COALESCE(p_body, ''));
    v_message UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Support ticket not found.';
    END IF;

    v_staff := public.is_admin();
    IF v_ticket.user_id IS DISTINCT FROM v_uid AND NOT v_staff THEN
        RAISE EXCEPTION 'Only the member or an admin can reply to this ticket.' USING ERRCODE = '42501';
    END IF;
    IF v_ticket.status = 'closed' THEN
        RAISE EXCEPTION 'This ticket is closed. Open a new one instead.';
    END IF;
    IF char_length(v_body) < 1 OR char_length(v_body) > 4000 THEN
        RAISE EXCEPTION 'A message must be 1 to 4000 characters.';
    END IF;

    INSERT INTO public.support_messages (ticket_id, sender_id, body, is_staff)
    VALUES (p_ticket_id, v_uid, v_body, v_staff)
    RETURNING id INTO v_message;

    UPDATE public.support_tickets
    SET status = CASE WHEN v_staff THEN 'answered'::support_status ELSE 'open'::support_status END,
        last_message_at = TIMEZONE('utc', NOW()),
        updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_ticket_id;

    IF v_staff THEN
        PERFORM public.notify_user(
            v_ticket.user_id,
            'support',
            'Support replied to your ticket',
            v_ticket.subject,
            'marketplace-dashboard.html#support'
        );
    END IF;

    RETURN v_message;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.close_support_ticket(p_ticket_id UUID)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_owner UUID;
    v_status support_status;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;

    SELECT user_id, status INTO v_owner, v_status
    FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Support ticket not found.';
    END IF;
    IF v_owner IS DISTINCT FROM v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the member or an admin can close this ticket.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.support_tickets
    SET status = 'closed', updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_ticket_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Admin-only: record a payment that happened outside the platform. The parties
-- come from the contract, never from the caller, and the fee is computed here.
CREATE OR REPLACE FUNCTION public.record_payment(
    p_contract_id UUID,
    p_amount NUMERIC,
    p_method TEXT,
    p_reference TEXT DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_amount NUMERIC := ROUND(COALESCE(p_amount, 0), 2);
    v_fee NUMERIC;
    v_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can record a payment.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.status NOT IN ('active', 'completed') THEN
        RAISE EXCEPTION 'Only an active or completed contract can carry a payment record.';
    END IF;
    IF v_amount <= 0 OR v_amount > 10000000 THEN
        RAISE EXCEPTION 'A payment amount must be between 0 and 10,000,000.';
    END IF;
    IF p_method IS NULL OR p_method NOT IN ('upi', 'bank_transfer', 'card', 'other') THEN
        RAISE EXCEPTION 'Choose a payment method: upi, bank_transfer, card or other.';
    END IF;

    v_fee := public.platform_fee(v_amount);

    INSERT INTO public.payment_transactions (
        contract_id, client_id, freelancer_id, recorded_by,
        amount, platform_fee, net_amount, method, reference, note
    ) VALUES (
        p_contract_id, v_contract.client_id, v_contract.freelancer_id, v_uid,
        v_amount, v_fee, v_amount - v_fee, p_method,
        NULLIF(btrim(COALESCE(p_reference, '')), ''),
        NULLIF(btrim(COALESCE(p_note, '')), '')
    ) RETURNING id INTO v_id;

    PERFORM public.notify_user(
        v_contract.freelancer_id,
        'payment',
        'A payment was recorded on your contract',
        'The owner recorded a payment. This is a record, not a payout.',
        'marketplace-dashboard.html#contracts'
    );

    RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Service-role only: a provider webhook stores its raw event once. The return
-- value says whether this event was new, so a retry can answer 200 without
-- writing twice.
CREATE OR REPLACE FUNCTION public.record_payment_event(
    p_provider TEXT,
    p_event_id TEXT,
    p_event_type TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN AS $$
DECLARE
    v_inserted INT;
BEGIN
    INSERT INTO public.payment_events (provider, event_id, event_type, payload)
    VALUES (
        btrim(COALESCE(p_provider, '')),
        btrim(COALESCE(p_event_id, '')),
        btrim(COALESCE(p_event_type, '')),
        COALESCE(p_payload, '{}'::jsonb)
    )
    ON CONFLICT (provider, event_id) DO NOTHING;

    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    RETURN v_inserted > 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;

-- A thread is readable by its member and by the owner. Writes go through the
-- RPCs, so there is no INSERT or UPDATE policy for a browser role.
DROP POLICY IF EXISTS support_tickets_read ON public.support_tickets;
CREATE POLICY support_tickets_read ON public.support_tickets FOR SELECT
TO authenticated
USING (user_id = (select auth.uid()) OR (select public.is_admin()));

DROP POLICY IF EXISTS support_messages_read ON public.support_messages;
CREATE POLICY support_messages_read ON public.support_messages FOR SELECT
TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.support_tickets t
    WHERE t.id = support_messages.ticket_id
      AND (t.user_id = (select auth.uid()) OR (select public.is_admin()))
));

-- The two parties read their own payments; the owner reads all.
DROP POLICY IF EXISTS payment_transactions_read ON public.payment_transactions;
CREATE POLICY payment_transactions_read ON public.payment_transactions FOR SELECT
TO authenticated
USING (
    client_id = (select auth.uid())
    OR freelancer_id = (select auth.uid())
    OR (select public.is_admin())
);

-- payment_events has RLS on and no policy: only service_role (which bypasses
-- RLS) can read the raw provider payloads.

REVOKE ALL ON public.support_tickets FROM anon, authenticated;
REVOKE ALL ON public.support_messages FROM anon, authenticated;
REVOKE ALL ON public.payment_transactions FROM anon, authenticated;
REVOKE ALL ON public.payment_events FROM anon, authenticated;
GRANT SELECT ON public.support_tickets TO authenticated;
GRANT SELECT ON public.support_messages TO authenticated;
GRANT SELECT ON public.payment_transactions TO authenticated;

REVOKE ALL ON FUNCTION public.open_support_ticket(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.open_support_ticket(TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.open_support_ticket(TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.reply_support_ticket(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reply_support_ticket(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.reply_support_ticket(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.close_support_ticket(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_support_ticket(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.close_support_ticket(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.record_payment(UUID, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment(UUID, NUMERIC, TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_payment(UUID, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) TO service_role;

COMMIT;
