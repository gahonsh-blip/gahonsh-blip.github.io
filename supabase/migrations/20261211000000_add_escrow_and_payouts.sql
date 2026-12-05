-- Adds provider-verified escrow and freelancer payout accounts.
--
-- Escrow is funded only by a signature-verified provider event through
-- record_payment_event() (service_role). The owner can record a release or a
-- refund; a member can do neither. Only escrow_state has a DEFAULT, so no
-- migration invents an amount.
--
-- Apply after the payment ledger migration. Every statement is idempotent, so
-- re-running this file is safe.

ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_state TEXT NOT NULL DEFAULT 'none';
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_amount NUMERIC(12, 2);
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_funded_at TIMESTAMPTZ;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_released_at TIMESTAMPTZ;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS escrow_reference TEXT;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_escrow_state_valid
        CHECK (escrow_state IN ('none', 'funded', 'released', 'refunded'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.contracts ADD CONSTRAINT contracts_escrow_amount_positive
        CHECK (escrow_amount IS NULL OR escrow_amount > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.payout_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    freelancer_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'razorpay'
        CHECK (char_length(btrim(provider)) BETWEEN 1 AND 40),
    provider_account_id TEXT NOT NULL UNIQUE
        CHECK (char_length(btrim(provider_account_id)) BETWEEN 1 AND 120),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'disabled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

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
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'refund.%' THEN 'refund'
        WHEN lower(btrim(COALESCE(p_event_type, ''))) LIKE 'transfer.%' THEN 'release'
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
            END IF;
        END IF;
    ELSIF v_kind = 'refund' THEN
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

-- Owner-only: record that the escrow for a funded contract was released. This
-- is a record of a payout the owner made; it moves no money itself. A milestone
-- must be accepted first, so "released" always means the client signed off on
-- something.
CREATE OR REPLACE FUNCTION public.release_escrow(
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

    UPDATE public.contracts
       SET escrow_state = 'released',
           escrow_released_at = TIMEZONE('utc', NOW()),
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Escrow released',
        'The owner released the escrow for this contract.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: record a refund of a funded escrow. The provider webhook can also
-- do this when it reports `refund.*`; this path covers a refund made by hand.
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
           updated_at = TIMEZONE('utc', NOW())
     WHERE id = p_contract_id;

    PERFORM public.notify_user(
        v_contract.freelancer_id, 'payment', 'Escrow refunded',
        'The owner refunded the escrow for this contract.',
        'marketplace-dashboard.html#contracts'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Owner-only: link a provider payout account to a freelancer. A member cannot
-- write this table, because the account id decides where a payout lands.
CREATE OR REPLACE FUNCTION public.set_payout_account(
    p_freelancer_id UUID,
    p_provider TEXT,
    p_account_id TEXT,
    p_status TEXT DEFAULT 'pending'
)
RETURNS UUID AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role user_role;
    v_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated.' USING ERRCODE = '28000';
    END IF;
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the owner can set a payout account.' USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_role FROM public.profiles WHERE id = p_freelancer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Freelancer not found.';
    END IF;
    IF v_role <> 'freelancer' THEN
        RAISE EXCEPTION 'A payout account belongs to a freelancer.';
    END IF;
    IF btrim(COALESCE(p_provider, '')) = '' OR btrim(COALESCE(p_account_id, '')) = '' THEN
        RAISE EXCEPTION 'Provider and account id are required.';
    END IF;
    IF p_status NOT IN ('pending', 'active', 'disabled') THEN
        RAISE EXCEPTION 'Status must be pending, active or disabled.';
    END IF;

    INSERT INTO public.payout_accounts (freelancer_id, provider, provider_account_id, status)
    VALUES (p_freelancer_id, btrim(p_provider), btrim(p_account_id), p_status)
    ON CONFLICT (freelancer_id) DO UPDATE
       SET provider = EXCLUDED.provider,
           provider_account_id = EXCLUDED.provider_account_id,
           status = EXCLUDED.status,
           updated_at = TIMEZONE('utc', NOW())
    RETURNING id INTO v_id;

    PERFORM public.notify_user(
        p_freelancer_id, 'payment', 'Payout account updated',
        'The owner linked a payout account to your profile.',
        'marketplace-dashboard.html#record'
    );
    RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;


ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payout_accounts_read ON public.payout_accounts;
CREATE POLICY payout_accounts_read ON public.payout_accounts FOR SELECT
TO authenticated
USING (
    freelancer_id = (select auth.uid())
    OR (select public.is_admin())
);

REVOKE ALL ON public.payout_accounts FROM anon, authenticated;
GRANT SELECT ON public.payout_accounts TO authenticated;

REVOKE ALL ON FUNCTION public.release_escrow(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_escrow(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.release_escrow(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.refund_escrow(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refund_escrow(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.refund_escrow(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_payout_account(UUID, TEXT, TEXT, TEXT) TO authenticated;
