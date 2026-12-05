-- Make the single-checkout guard atomic.
--
-- The first version checked payment_events and then created the order, so two
-- concurrent requests could both pass the check and create two Razorpay orders;
-- the second payment would be captured and never recorded. A partial unique
-- index on (contract_id) WHERE status = 'open' makes the reservation atomic:
-- one INSERT wins, the other gets NULL. An open row older than 30 minutes is
-- expired before the insert, so an abandoned checkout can be retried.
--
-- Idempotent and safe to rerun.

-- One open checkout per contract. The partial unique index is the atomic guard:
-- two concurrent order requests cannot both insert an `open` row, so a client
-- cannot pay two orders while the first webhook is still in flight.
CREATE TABLE IF NOT EXISTS public.payment_orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'razorpay'
        CHECK (char_length(btrim(provider)) BETWEEN 1 AND 40),
    provider_order_id TEXT UNIQUE,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL DEFAULT 'INR'
        CHECK (char_length(btrim(currency)) = 3),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'paid', 'expired', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS payment_orders_contract_idx
    ON public.payment_orders (contract_id);
CREATE UNIQUE INDEX IF NOT EXISTS payment_orders_one_open_per_contract
    ON public.payment_orders (contract_id)
    WHERE status = 'open';

-- Service-role only: reserve the single open checkout slot for a contract.
-- Returns the reservation id, or NULL when a checkout is already open. The
-- partial unique index makes the check atomic; a concurrent request loses the
-- insert and gets NULL instead of creating a second order.
CREATE OR REPLACE FUNCTION public.reserve_payment_order(
    p_contract_id UUID,
    p_amount NUMERIC,
    p_currency TEXT DEFAULT 'INR'
)
RETURNS UUID AS $$
DECLARE
    v_id UUID;
BEGIN
    UPDATE public.payment_orders
       SET status = 'expired',
           updated_at = TIMEZONE('utc', NOW())
     WHERE contract_id = p_contract_id
       AND status = 'open'
       AND created_at < TIMEZONE('utc', NOW()) - INTERVAL '30 minutes';

    INSERT INTO public.payment_orders (contract_id, amount, currency)
    VALUES (p_contract_id, p_amount, upper(btrim(COALESCE(p_currency, 'INR'))))
    RETURNING id INTO v_id;
    RETURN v_id;
EXCEPTION
    WHEN unique_violation THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.record_payment_event(
    p_provider TEXT,
    p_event_id TEXT,
    p_event_type TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN AS $$
DECLARE
    v_inserted INT;
    v_kind TEXT;
    v_ref TEXT;
    v_amount_text TEXT;
    v_contract_id UUID;
    v_amount NUMERIC;
    v_contract RECORD;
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
    IF v_inserted = 0 THEN
        RETURN FALSE;
    END IF;

    v_kind := CASE
        WHEN lower(btrim(COALESCE(p_event_type, ''))) IN ('payment.captured', 'order.paid') THEN 'fund'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'refund.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'failed' THEN 'other'
                WHEN lower(btrim(p_event_type)) = 'refund.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,refund,entity,status}', '')) = 'processed' THEN 'refund'
                ELSE 'other'
            END
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'transfer.%' THEN
            CASE
                WHEN lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', ''))
                     IN ('failed', 'cancelled', 'reversed') THEN 'other'
                WHEN lower(btrim(p_event_type)) = 'transfer.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', '')) = 'processed' THEN 'release'
                ELSE 'other'
            END
        ELSE 'other'
    END;
    IF v_kind = 'other' THEN
        RETURN TRUE;
    END IF;

    v_ref := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,notes,contract_id}',
        p_payload #>> '{payload,order,entity,notes,contract_id}',
        p_payload #>> '{payload,refund,entity,notes,contract_id}',
        p_payload #>> '{payload,transfer,entity,notes,contract_id}',
        p_payload ->> 'contract_id'
    )), '');
    IF v_ref IS NULL OR v_ref !~ '^[0-9a-fA-F-]{36}$' THEN
        RETURN TRUE;
    END IF;
    v_contract_id := v_ref::UUID;

    SELECT * INTO v_contract FROM public.contracts WHERE id = v_contract_id;
    IF NOT FOUND THEN
        RETURN TRUE;
    END IF;

    IF v_kind = 'fund' THEN
        IF v_contract.escrow_state = 'none' THEN
            v_amount_text := NULLIF(btrim(COALESCE(
                p_payload #>> '{payload,payment,entity,amount}',
                p_payload ->> 'amount'
            )), '');
            IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
                v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
            END IF;
            IF v_amount IS NOT NULL AND v_amount > 0 THEN
                -- A captured amount that differs from the agreed amount is not
                -- this contract's escrow. Record the event, fund nothing, and
                -- tell both parties so the owner can reconcile it by hand.
                IF v_contract.agreed_amount IS NOT NULL
                   AND ABS(v_amount - v_contract.agreed_amount) > 0.01 THEN
                    PERFORM public.notify_user(
                        v_contract.client_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Payment amount did not match',
                        'A provider payment did not match the agreed contract amount, so escrow was not funded. Contact support.',
                        'marketplace-dashboard.html#contracts'
                    );
                    RETURN TRUE;
                END IF;
                UPDATE public.contracts
                   SET escrow_state = 'funded',
                       escrow_amount = v_amount,
                       escrow_funded_at = TIMEZONE('utc', NOW()),
                       escrow_reference = btrim(p_event_id),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE id = v_contract_id AND escrow_state = 'none';
                IF FOUND THEN
                    PERFORM public.notify_user(
                        v_contract.freelancer_id, 'payment', 'Escrow funded',
                        'The client''s payment is held for this contract. It is released when a milestone is accepted.',
                        'marketplace-dashboard.html#contracts'
                    );
                END IF;
                UPDATE public.payment_orders
                   SET status = 'paid',
                       provider_order_id = COALESCE(
                           provider_order_id,
                           NULLIF(p_payload #>> '{payload,payment,entity,order_id}', '')
                       ),
                       updated_at = TIMEZONE('utc', NOW())
                 WHERE contract_id = v_contract_id AND status = 'open';
            END IF;
        END IF;
    ELSIF v_kind = 'refund' THEN
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        -- A partial refund leaves part of the escrow held. Marking the whole
        -- contract refunded would overstate it, so record and notify instead.
        IF v_amount IS NOT NULL AND v_contract.escrow_amount IS NOT NULL
           AND v_amount + 0.01 < v_contract.escrow_amount THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Partial refund recorded',
                'The provider refunded less than the escrow amount. The contract stays funded until the balance is settled.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
        UPDATE public.contracts
           SET escrow_state = 'refunded',
               escrow_released_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow refunded',
                'The provider reported a refund on this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'release' THEN
        UPDATE public.contracts
           SET escrow_state = 'released',
               escrow_released_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state = 'funded';
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow released',
                'The provider reported the payout for this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.payment_orders FROM PUBLIC;
REVOKE ALL ON public.payment_orders FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_payment_order(UUID, NUMERIC, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_event(TEXT, TEXT, TEXT, JSONB) TO service_role;
