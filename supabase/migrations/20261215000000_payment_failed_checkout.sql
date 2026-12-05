-- Free the one-open-order slot when a checkout fails.
--
-- `payment.failed` used to be classified as `other`, so the client could not
-- retry until the 30-minute reservation expired. The function now cancels the
-- open payment_orders row for that order id. It never touches the escrow: a
-- failed payment must leave contracts.escrow_state exactly as it was.
--
-- A late capture of the cancelled order still marks that order paid, not the
-- replacement reservation that may be open by then. A refund after a confirmed
-- payout marks the escrow refunded but keeps payout_state paid for
-- reconciliation, and a transfer after a refund records the payout without
-- overwriting the refund. A refund for a different payment than the one that
-- funded the contract is recorded but leaves the escrow unchanged.
--
-- This migration is idempotent; run it after 20261214000000_payment_payout_proof.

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
    v_order_id TEXT;
    v_payment_id TEXT;
    v_refund_payment_id TEXT;
    v_funding_payment_id TEXT;
    v_payout_was_paid BOOLEAN;
    v_currency TEXT;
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
        WHEN lower(btrim(COALESCE(p_event_type, ''))) = 'payment.failed' THEN 'payment_failed'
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
                     IN ('failed', 'cancelled', 'reversed') THEN 'payout_failed'
                WHEN lower(btrim(p_event_type)) = 'transfer.processed'
                     OR lower(COALESCE(p_payload #>> '{payload,transfer,entity,status}', '')) = 'processed' THEN 'release'
                ELSE 'other'
            END
        ELSE 'other'
    END;
    IF v_kind = 'other' THEN
        RETURN TRUE;
    END IF;

    v_order_id := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,order_id}',
        p_payload #>> '{payload,order,entity,id}'
    )), '');

    -- A failed checkout must free the one-open-order slot immediately. The
    -- client can then retry without waiting for the 30-minute expiry. This
    -- cancels the reservation only; it never touches the escrow or the ledger.
    IF v_kind = 'payment_failed' THEN
        IF v_order_id IS NOT NULL THEN
            UPDATE public.payment_orders
               SET status = 'cancelled',
                   updated_at = TIMEZONE('utc', NOW())
             WHERE provider_order_id = v_order_id
               AND status = 'open';
        END IF;
        RETURN TRUE;
    END IF;

    v_ref := NULLIF(btrim(COALESCE(
        p_payload #>> '{payload,payment,entity,notes,contract_id}',
        p_payload #>> '{payload,order,entity,notes,contract_id}',
        p_payload #>> '{payload,refund,entity,notes,contract_id}',
        p_payload #>> '{payload,transfer,entity,notes,contract_id}',
        p_payload ->> 'contract_id'
    )), '');

    IF v_ref IS NOT NULL AND v_ref ~ '^[0-9a-fA-F-]{36}$' THEN
        v_contract_id := v_ref::UUID;
    ELSE
        -- Razorpay payment webhooks carry the order id but do not always copy
        -- the order notes onto the payment entity. The reservation row is the
        -- server-side link between that order and the contract, so a real
        -- capture still funds the right escrow without trusting the browser.
        IF v_order_id IS NOT NULL THEN
            SELECT o.contract_id INTO v_contract_id
              FROM public.payment_orders o
             WHERE o.provider_order_id = v_order_id
             LIMIT 1;
        END IF;
    END IF;

    -- A refund webhook may carry only `payment_id`, with neither order notes
    -- nor an order id. Resolve it through the captured payment event, which
    -- already names the contract or the order that funded it.
    IF v_contract_id IS NULL THEN
        v_payment_id := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,payment_id}',
            p_payload #>> '{payload,payment,entity,id}'
        )), '');
        IF v_payment_id IS NOT NULL THEN
            SELECT COALESCE(
                       NULLIF(e.payload #>> '{payload,payment,entity,notes,contract_id}', ''),
                       o.contract_id::TEXT
                   )
              INTO v_ref
              FROM public.payment_events e
              LEFT JOIN public.payment_orders o
                ON o.provider_order_id = e.payload #>> '{payload,payment,entity,order_id}'
             WHERE e.provider = btrim(COALESCE(p_provider, ''))
               AND e.payload #>> '{payload,payment,entity,id}' = v_payment_id
               AND e.event_type IN ('payment.captured', 'order.paid')
             ORDER BY e.received_at DESC
             LIMIT 1;
            IF v_ref IS NOT NULL AND v_ref ~ '^[0-9a-fA-F-]{36}$' THEN
                v_contract_id := v_ref::UUID;
            END IF;
        END IF;
    END IF;

    IF v_contract_id IS NULL THEN
        RETURN TRUE;
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = v_contract_id;
    IF NOT FOUND THEN
        RETURN TRUE;
    END IF;

    IF v_kind = 'fund' THEN
        v_currency := upper(btrim(COALESCE(
            p_payload #>> '{payload,payment,entity,currency}',
            p_payload #>> '{payload,order,entity,currency}',
            'INR'
        )));
        IF v_currency <> 'INR' THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Payment currency did not match',
                'A provider payment in a currency other than INR was recorded but did not fund escrow. Contact support.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Payment currency did not match',
                'A provider payment in a currency other than INR was recorded but did not fund escrow. Contact support.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
        END IF;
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
                -- Mark the reservation the capture names, even if a failed
                -- checkout had cancelled it. Updating every open row would
                -- mark a replacement order paid while the captured one stayed
                -- cancelled.
                IF v_order_id IS NOT NULL THEN
                    UPDATE public.payment_orders
                       SET status = 'paid',
                           provider_order_id = COALESCE(provider_order_id, v_order_id),
                           updated_at = TIMEZONE('utc', NOW())
                     WHERE contract_id = v_contract_id
                       AND provider_order_id = v_order_id;
                    -- The order function may have failed to persist the
                    -- provider id. Recover that one unlinked open row, but
                    -- never a replacement row that already has an id.
                    IF NOT FOUND THEN
                        UPDATE public.payment_orders
                           SET status = 'paid',
                               provider_order_id = v_order_id,
                               updated_at = TIMEZONE('utc', NOW())
                         WHERE contract_id = v_contract_id
                           AND status = 'open'
                           AND provider_order_id IS NULL;
                    END IF;
                ELSE
                    UPDATE public.payment_orders
                       SET status = 'paid',
                           updated_at = TIMEZONE('utc', NOW())
                     WHERE contract_id = v_contract_id AND status = 'open';
                END IF;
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
        -- A refund event names the contract, not the payment. If the provider
        -- refunded a duplicate capture, do not mark the original escrow
        -- refunded: compare the refund's payment id with the capture that
        -- actually funded this contract.
        v_refund_payment_id := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,refund,entity,payment_id}',
            p_payload #>> '{payload,payment,entity,id}'
        )), '');
        IF v_contract.escrow_reference IS NOT NULL THEN
            SELECT e.payload #>> '{payload,payment,entity,id}'
              INTO v_funding_payment_id
              FROM public.payment_events e
             WHERE e.provider = btrim(COALESCE(p_provider, ''))
               AND e.event_id = v_contract.escrow_reference
               AND e.event_type IN ('payment.captured', 'order.paid')
             LIMIT 1;
        END IF;
        IF v_refund_payment_id IS NOT NULL AND v_funding_payment_id IS NOT NULL
           AND v_refund_payment_id <> v_funding_payment_id THEN
            PERFORM public.notify_user(
                v_contract.client_id, 'payment', 'Refund for a different payment',
                'A provider refund named a payment that did not fund this contract. The escrow was left unchanged; contact support.',
                'marketplace-dashboard.html#contracts'
            );
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Refund for a different payment',
                'A provider refund named a payment that did not fund this contract. The escrow was left unchanged; contact support.',
                'marketplace-dashboard.html#contracts'
            );
            RETURN TRUE;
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
               refund_reference = COALESCE(
                   NULLIF(p_payload #>> '{payload,refund,entity,id}', ''),
                   btrim(p_event_id)
               ),
               -- A refund after a confirmed payout is a serious reconciliation
               -- case; keep `paid` visible so the admin issue list reports it.
               payout_state = CASE WHEN payout_state = 'paid' THEN 'paid' ELSE 'none' END,
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released');
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Escrow refunded',
                'The provider reported a refund on this contract.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'release' THEN
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,transfer,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        UPDATE public.contracts
           SET escrow_state = CASE WHEN escrow_state = 'refunded' THEN 'refunded' ELSE 'released' END,
               escrow_released_at = COALESCE(escrow_released_at, TIMEZONE('utc', NOW())),
               payout_state = 'paid',
               payout_amount = COALESCE(
                   v_amount,
                   payout_amount,
                   escrow_amount - public.platform_fee(COALESCE(escrow_amount, agreed_amount))
               ),
               payout_fee = COALESCE(
                   payout_fee,
                   public.platform_fee(COALESCE(escrow_amount, agreed_amount))
               ),
               payout_reference = COALESCE(
                   NULLIF(p_payload #>> '{payload,transfer,entity,id}', ''),
                   btrim(p_event_id)
               ),
               payout_confirmed_at = TIMEZONE('utc', NOW()),
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released', 'refunded');
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Payout confirmed by the provider',
                'The provider reported the payout for this contract. Check your bank or UPI account for the credit.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'payout_failed' THEN
        -- v_contract is the row before this update; remember whether the
        -- payout was already confirmed so the notice does not ask for a
        -- second transfer.
        v_payout_was_paid := (v_contract.payout_state = 'paid');
        UPDATE public.contracts
           SET payout_state = CASE WHEN payout_state = 'paid' THEN 'paid' ELSE 'failed' END,
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released');
        IF FOUND THEN
            IF v_payout_was_paid THEN
                PERFORM public.notify_user(
                    v_contract.client_id, 'payment', 'Transfer failed after payout',
                    'A transfer failed after the payout was already confirmed. Do not send a second transfer; reconcile it with the provider.',
                    'marketplace-dashboard.html#contracts'
                );
                PERFORM public.notify_user(
                    v_contract.freelancer_id, 'payment', 'Transfer failed after payout',
                    'A transfer failed after the payout was already confirmed. Do not send a second transfer; reconcile it with the provider.',
                    'marketplace-dashboard.html#contracts'
                );
            ELSE
                PERFORM public.notify_user(
                    v_contract.client_id, 'payment', 'Payout failed',
                    'The provider reported that the payout failed. The owner must retry the transfer.',
                    'marketplace-dashboard.html#contracts'
                );
                PERFORM public.notify_user(
                    v_contract.freelancer_id, 'payment', 'Payout failed',
                    'The provider reported that the payout failed. The owner must retry the transfer.',
                    'marketplace-dashboard.html#contracts'
                );
            END IF;
        END IF;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
