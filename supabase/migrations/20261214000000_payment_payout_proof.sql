-- Payment production readiness: separate a release decision from a payout.
--
-- Before this migration, `release_escrow()` moved a contract to `released` and
-- the portal said "released to the freelancer". That is a database state, not
-- proof that money reached a bank account. This migration adds an explicit
-- payout record (`pending` -> `paid` / `failed`), a manual owner confirmation
-- with a reference, and an admin reconciliation queue.
--
-- Idempotent: safe to run after docs/marketplace-schema.sql and safe to rerun.

-- A release is a decision; a payout is money that left the platform. They are
-- separate states on purpose: `escrow_state = 'released'` only means the owner
-- approved the release, while `payout_state = 'paid'` requires a provider
-- transfer event or an owner-recorded bank reference. The portal must never
-- read `released` as "the freelancer has been paid".
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_state TEXT NOT NULL DEFAULT 'none';
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_amount NUMERIC(12, 2);
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_fee NUMERIC(12, 2);
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_reference TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_note TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payout_confirmed_at TIMESTAMPTZ;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS refund_reference TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_release_note TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS refund_note TEXT;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_payout_state_valid
        CHECK (payout_state IN ('none', 'pending', 'paid', 'failed'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_payout_amount_positive
        CHECK (payout_amount IS NULL OR payout_amount > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_payout_fee_nonnegative
        CHECK (payout_fee IS NULL OR payout_fee >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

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
        v_order_id := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,payment,entity,order_id}',
            p_payload #>> '{payload,order,entity,id}'
        )), '');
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
               refund_reference = COALESCE(
                   NULLIF(p_payload #>> '{payload,refund,entity,id}', ''),
                   btrim(p_event_id)
               ),
               -- A refund after a confirmed payout is a serious reconciliation
               -- case; keep `paid` visible so the admin issue list reports it.
               payout_state = CASE WHEN payout_state = 'paid' THEN 'paid' ELSE 'none' END,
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
        v_amount := NULL;
        v_amount_text := NULLIF(btrim(COALESCE(
            p_payload #>> '{payload,transfer,entity,amount}',
            p_payload ->> 'amount'
        )), '');
        IF v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_amount := ROUND(v_amount_text::NUMERIC / 100.0, 2);
        END IF;
        UPDATE public.contracts
           SET escrow_state = 'released',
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
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released');
        IF FOUND THEN
            PERFORM public.notify_user(
                v_contract.freelancer_id, 'payment', 'Payout confirmed by the provider',
                'The provider reported the payout for this contract. Check your bank or UPI account for the credit.',
                'marketplace-dashboard.html#contracts'
            );
        END IF;
    ELSIF v_kind = 'payout_failed' THEN
        UPDATE public.contracts
           SET payout_state = 'failed',
               updated_at = TIMEZONE('utc', NOW())
         WHERE id = v_contract_id AND escrow_state IN ('funded', 'released');
        IF FOUND THEN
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

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.release_escrow(
    p_contract_id UUID,
    p_note TEXT
)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_note TEXT := btrim(COALESCE(p_note, ''));
    v_held NUMERIC;
    v_fee NUMERIC;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can release escrow.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.escrow_state IS DISTINCT FROM 'funded' THEN
        RAISE EXCEPTION 'Only a funded escrow can be released.';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.contract_milestones
        WHERE contract_id = p_contract_id AND status = 'accepted'
    ) THEN
        RAISE EXCEPTION 'A milestone must be accepted before escrow is released.';
    END IF;
    IF char_length(v_note) < 10 THEN
        RAISE EXCEPTION 'Write at least 10 characters explaining the release.';
    END IF;

    v_held := COALESCE(v_contract.escrow_amount, v_contract.agreed_amount);
    IF v_held IS NULL OR v_held <= 0 THEN
        RAISE EXCEPTION 'The escrow has no amount to release.';
    END IF;
    v_fee := public.platform_fee(v_held);

    -- This approves the release; it does not prove the payout. `payout_state`
    -- stays `pending` until a provider transfer event or confirm_payout()
    -- records the reference. The portal must not call this "paid".
    UPDATE public.contracts
       SET escrow_state = 'released',
           escrow_released_at = TIMEZONE('utc', NOW()),
           escrow_release_note = v_note,
           payout_state = 'pending',
           payout_amount = ROUND(v_held - v_fee, 2),
           payout_fee = v_fee,
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id AND escrow_state = 'funded';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The escrow changed before the release; reload and try again.';
    END IF;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Release approved — payout pending',
        'The owner approved the release. The payout is not confirmed until the provider or the owner records the transfer reference.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.refund_escrow(
    p_contract_id UUID,
    p_note TEXT
)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_note TEXT := btrim(COALESCE(p_note, ''));
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can refund escrow.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.escrow_state IS DISTINCT FROM 'funded' THEN
        RAISE EXCEPTION 'Only a funded escrow can be refunded.';
    END IF;
    IF char_length(v_note) < 10 THEN
        RAISE EXCEPTION 'Write at least 10 characters explaining the refund.';
    END IF;

    UPDATE public.contracts
       SET escrow_state = 'refunded',
           escrow_released_at = TIMEZONE('utc', NOW()),
           refund_note = v_note,
           -- Keep `paid` visible if a payout was already confirmed; that is a
           -- reconciliation case, not something to hide by resetting the state.
           payout_state = CASE WHEN payout_state = 'paid' THEN 'paid' ELSE 'none' END,
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id AND escrow_state = 'funded';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The escrow changed before the refund; reload and try again.';
    END IF;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Escrow refunded',
        'The owner refunded the escrow for this contract.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: record a payout that happened outside the platform. This is the
-- manual counterpart to a provider `transfer.processed` event. It stores the
-- reference the owner can show a bank statement against; it moves no money.
CREATE OR REPLACE FUNCTION public.confirm_payout(
    p_contract_id UUID,
    p_reference TEXT,
    p_note TEXT
)
RETURNS VOID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contract RECORD;
    v_ref TEXT := btrim(COALESCE(p_reference, ''));
    v_note TEXT := btrim(COALESCE(p_note, ''));
    v_held NUMERIC;
    v_fee NUMERIC;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can record a payout.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contract not found.';
    END IF;
    IF v_contract.escrow_state IS DISTINCT FROM 'released' THEN
        RAISE EXCEPTION 'Only a released escrow can record a payout.';
    END IF;
    -- `none` covers a contract released before this migration existed; it is
    -- still a valid release that needs its payout proof recorded.
    IF v_contract.payout_state NOT IN ('none', 'pending', 'failed') THEN
        RAISE EXCEPTION 'This payout is already recorded.';
    END IF;
    IF char_length(v_ref) < 3 OR char_length(v_ref) > 120 THEN
        RAISE EXCEPTION 'Enter the provider or bank reference (3 to 120 characters).';
    END IF;
    IF char_length(v_note) < 10 THEN
        RAISE EXCEPTION 'Write at least 10 characters describing the payout.';
    END IF;

    v_held := COALESCE(v_contract.escrow_amount, v_contract.agreed_amount);
    v_fee := COALESCE(v_contract.payout_fee, public.platform_fee(COALESCE(v_held, 0)));

    UPDATE public.contracts
       SET payout_state = 'paid',
           payout_amount = COALESCE(payout_amount, ROUND(COALESCE(v_held, 0) - v_fee, 2)),
           payout_fee = v_fee,
           payout_reference = v_ref,
           payout_note = v_note,
           payout_confirmed_at = TIMEZONE('utc', NOW()),
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id AND payout_state IN ('none', 'pending', 'failed');
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The payout changed before it was recorded; reload and try again.';
    END IF;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Payout recorded',
        'The owner recorded a payout for this contract. The reference is on the contract card.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: the reconciliation queue. It reports mismatches between the
-- contract state, the provider orders and the payout proof; it never changes
-- money or state. A released contract with a pending or missing payout is the
-- case that used to look finished in the portal.
CREATE OR REPLACE FUNCTION public.admin_payment_issues()
RETURNS TABLE (
    contract_id UUID,
    job_title TEXT,
    client_name TEXT,
    freelancer_name TEXT,
    contract_status TEXT,
    escrow_state TEXT,
    escrow_amount NUMERIC,
    payout_state TEXT,
    payout_amount NUMERIC,
    payout_reference TEXT,
    issue TEXT,
    severity TEXT
) AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can read payment issues.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH order_state AS (
        SELECT o.contract_id,
               count(*) FILTER (
                   WHERE o.status = 'open'
                     AND o.created_at < TIMEZONE('utc', NOW()) - INTERVAL '30 minutes'
               ) AS stale_open,
               count(*) FILTER (WHERE o.status = 'paid') AS paid_orders
          FROM public.payment_orders o
         GROUP BY o.contract_id
    )
    SELECT c.id,
           COALESCE(j.title, 'Contract')::TEXT,
           COALESCE(cp.full_name, 'Client')::TEXT,
           COALESCE(fp.full_name, 'Freelancer')::TEXT,
           c.status::TEXT,
           c.escrow_state,
           c.escrow_amount,
           c.payout_state,
           c.payout_amount,
           c.payout_reference,
           i.issue,
           i.severity
      FROM public.contracts c
      JOIN public.profiles cp ON cp.id = c.client_id
      JOIN public.profiles fp ON fp.id = c.freelancer_id
      LEFT JOIN public.jobs j ON j.id = c.job_id
      LEFT JOIN order_state o ON o.contract_id = c.id
      CROSS JOIN LATERAL (
          SELECT 'Release approved but payout not confirmed'::TEXT AS issue,
                 'high'::TEXT AS severity
           WHERE c.escrow_state = 'released'
             AND c.payout_state IN ('none', 'pending')
          UNION ALL
          SELECT 'Provider reported a failed payout', 'critical'
           WHERE c.payout_state = 'failed'
          UNION ALL
          SELECT 'Payout confirmed while escrow is not released', 'critical'
           WHERE c.payout_state = 'paid'
             AND c.escrow_state NOT IN ('released', 'refunded')
          UNION ALL
          SELECT 'Work completed while escrow is still held', 'high'
           WHERE c.status = 'completed' AND c.escrow_state = 'funded'
          UNION ALL
          SELECT 'Held amount differs from the agreed amount', 'high'
           WHERE c.escrow_state = 'funded'
             AND c.escrow_amount IS NOT NULL
             AND c.agreed_amount IS NOT NULL
             AND ABS(c.escrow_amount - c.agreed_amount) > 0.01
          UNION ALL
          SELECT 'Refunded after a payout was confirmed', 'critical'
           WHERE c.escrow_state = 'refunded' AND c.payout_state = 'paid'
          UNION ALL
          SELECT 'Provider order paid but escrow not funded', 'critical'
           WHERE COALESCE(o.paid_orders, 0) > 0 AND c.escrow_state = 'none'
          UNION ALL
          SELECT 'Checkout reservation is stale', 'low'
           WHERE COALESCE(o.stale_open, 0) > 0
      ) AS i
     ORDER BY CASE i.severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 ELSE 3 END,
              c.updated_at DESC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Browser roles must not reach the internal event writer, but the owner needs
-- the two authenticated RPCs. `admin_payment_issues()` gates on is_admin().
REVOKE ALL ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.confirm_payout(UUID, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_payment_issues() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_payment_issues() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_payment_issues() TO authenticated;
