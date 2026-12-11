-- Private client/freelancer interview conversations, inbox read receipts and
-- scoped realtime presence. Existing contract messages remain readable.
BEGIN;

CREATE TABLE IF NOT EXISTS public.conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    client_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    freelancer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_message_preview TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT conversations_distinct_parties CHECK (client_id <> freelancer_id),
    CONSTRAINT conversations_job_pair_unique UNIQUE (job_id, client_id, freelancer_id)
);

ALTER TABLE public.messages
    ADD COLUMN IF NOT EXISTS conversation_id UUID
        REFERENCES public.conversations(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.messages'::regclass
          AND conname = 'messages_context_required'
    ) THEN
        ALTER TABLE public.messages
            ADD CONSTRAINT messages_context_required
            CHECK (contract_id IS NOT NULL OR conversation_id IS NOT NULL) NOT VALID;
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS conversations_client_activity_idx
    ON public.conversations (client_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS conversations_freelancer_activity_idx
    ON public.conversations (freelancer_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS messages_conversation_idx
    ON public.messages (conversation_id, created_at);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.conversations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.conversations TO authenticated;
REVOKE ALL ON public.messages FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.messages TO authenticated;

DROP POLICY IF EXISTS conversations_read_participant ON public.conversations;
CREATE POLICY conversations_read_participant ON public.conversations
FOR SELECT TO authenticated
USING (client_id = (select auth.uid()) OR freelancer_id = (select auth.uid()));

DROP POLICY IF EXISTS conversations_start_related_project ON public.conversations;
CREATE POLICY conversations_start_related_project ON public.conversations
FOR INSERT TO authenticated
WITH CHECK (
    (
        client_id = (select auth.uid())
        AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = (select auth.uid()) AND p.role = 'client'
        )
        AND EXISTS (
            SELECT 1 FROM public.jobs j
            WHERE j.id = conversations.job_id
              AND j.client_id = (select auth.uid())
              AND (
                  j.status IN ('open', 'in_progress')
                  OR EXISTS (
                      SELECT 1 FROM public.contracts c
                      WHERE c.job_id = j.id
                        AND c.client_id = (select auth.uid())
                        AND c.freelancer_id = conversations.freelancer_id
                  )
              )
        )
        AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = conversations.freelancer_id AND p.role = 'freelancer'
        )
    )
    OR
    (
        freelancer_id = (select auth.uid())
        AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = (select auth.uid()) AND p.role = 'freelancer'
        )
        AND EXISTS (
            SELECT 1 FROM public.jobs j
            WHERE j.id = conversations.job_id
              AND j.client_id = conversations.client_id
              AND (
                  j.status IN ('open', 'in_progress')
                  OR EXISTS (
                      SELECT 1 FROM public.contracts c
                      WHERE c.job_id = j.id
                        AND c.client_id = conversations.client_id
                        AND c.freelancer_id = (select auth.uid())
                  )
              )
        )
        AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = conversations.client_id AND p.role = 'client'
        )
        AND (
            EXISTS (
                SELECT 1 FROM public.proposals p
                WHERE p.job_id = conversations.job_id
                  AND p.freelancer_id = (select auth.uid())
                  AND p.status IN ('submitted', 'shortlisted', 'accepted')
            )
            OR EXISTS (
                SELECT 1 FROM public.invitations i
                WHERE i.job_id = conversations.job_id
                  AND i.freelancer_id = (select auth.uid())
                  AND i.status IN ('invited', 'accepted')
            )
        )
    )
);

DROP POLICY IF EXISTS "Contract parties can read messages" ON public.messages;
DROP POLICY IF EXISTS "Contract parties can send messages" ON public.messages;
DROP POLICY IF EXISTS messages_read_own ON public.messages;
DROP POLICY IF EXISTS messages_insert_own ON public.messages;
DROP POLICY IF EXISTS messages_send_participant ON public.messages;
DROP POLICY IF EXISTS messages_read_participant ON public.messages;
CREATE POLICY messages_read_participant ON public.messages
FOR SELECT TO authenticated
USING (
    sender_id = (select auth.uid())
    OR recipient_id = (select auth.uid())
);

CREATE POLICY messages_send_participant ON public.messages
FOR INSERT TO authenticated
WITH CHECK (
    sender_id = (select auth.uid())
    AND (
        (
            conversation_id IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.conversations c
                WHERE c.id = messages.conversation_id
                  AND (
                      (c.client_id = (select auth.uid()) AND c.freelancer_id = messages.recipient_id)
                      OR (c.freelancer_id = (select auth.uid()) AND c.client_id = messages.recipient_id)
                  )
            )
        )
        OR
        (
            conversation_id IS NULL
            AND contract_id IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.contracts c
                WHERE c.id = messages.contract_id
                  AND (
                      (c.client_id = (select auth.uid()) AND c.freelancer_id = messages.recipient_id)
                      OR (c.freelancer_id = (select auth.uid()) AND c.client_id = messages.recipient_id)
                  )
            )
        )
    )
);

DROP POLICY IF EXISTS messages_mark_read ON public.messages;
CREATE POLICY messages_mark_read ON public.messages
FOR UPDATE TO authenticated
USING (recipient_id = (select auth.uid()))
WITH CHECK (recipient_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.validate_marketplace_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_client_id UUID;
    v_freelancer_id UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF auth.uid() IS NULL OR auth.uid() <> OLD.recipient_id THEN
            RAISE EXCEPTION 'Only the recipient can mark a message as read.' USING ERRCODE = '42501';
        END IF;
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.contract_id IS DISTINCT FROM OLD.contract_id
           OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
           OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
           OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
           OR NEW.body IS DISTINCT FROM OLD.body
           OR NEW.created_at IS DISTINCT FROM OLD.created_at
           OR OLD.read_at IS NOT NULL
           OR NEW.read_at IS NULL THEN
            RAISE EXCEPTION 'Messages are immutable; only the first read receipt may be recorded.' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    IF auth.uid() IS NULL OR NEW.sender_id <> auth.uid() THEN
        RAISE EXCEPTION 'The signed-in member must be the message sender.' USING ERRCODE = '42501';
    END IF;
    IF NEW.sender_id = NEW.recipient_id OR char_length(btrim(NEW.body)) NOT BETWEEN 1 AND 2000 THEN
        RAISE EXCEPTION 'Message recipient or body is invalid.' USING ERRCODE = '23514';
    END IF;

    IF NEW.conversation_id IS NOT NULL THEN
        SELECT client_id, freelancer_id
          INTO v_client_id, v_freelancer_id
          FROM public.conversations
         WHERE id = NEW.conversation_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = '23503';
        END IF;
        IF NOT (
            (NEW.sender_id = v_client_id AND NEW.recipient_id = v_freelancer_id)
            OR (NEW.sender_id = v_freelancer_id AND NEW.recipient_id = v_client_id)
        ) THEN
            RAISE EXCEPTION 'Only the two conversation participants can message each other.' USING ERRCODE = '42501';
        END IF;
        IF NEW.contract_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.contracts c
            JOIN public.conversations cv ON cv.id = NEW.conversation_id
            WHERE c.id = NEW.contract_id
              AND c.job_id = cv.job_id
              AND c.client_id = cv.client_id
              AND c.freelancer_id = cv.freelancer_id
        ) THEN
            RAISE EXCEPTION 'The contract does not belong to this conversation.' USING ERRCODE = '42501';
        END IF;
    ELSIF NEW.contract_id IS NOT NULL THEN
        SELECT client_id, freelancer_id
          INTO v_client_id, v_freelancer_id
          FROM public.contracts
         WHERE id = NEW.contract_id;
        IF NOT FOUND OR NOT (
            (NEW.sender_id = v_client_id AND NEW.recipient_id = v_freelancer_id)
            OR (NEW.sender_id = v_freelancer_id AND NEW.recipient_id = v_client_id)
        ) THEN
            RAISE EXCEPTION 'Only the two contract parties can message each other.' USING ERRCODE = '42501';
        END IF;
    ELSE
        RAISE EXCEPTION 'A message must belong to a conversation or contract.' USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_marketplace_message ON public.messages;
CREATE TRIGGER validate_marketplace_message
BEFORE INSERT OR UPDATE ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.validate_marketplace_message();

CREATE OR REPLACE FUNCTION public.touch_conversation_after_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.uid() IS NULL OR NEW.sender_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Message notification requires the authenticated sender.' USING ERRCODE = '42501';
    END IF;

    IF NEW.conversation_id IS NOT NULL THEN
        UPDATE public.conversations
           SET last_message_at = NEW.created_at,
               last_message_preview = left(regexp_replace(NEW.body, '[[:space:]]+', ' ', 'g'), 180),
               updated_at = NEW.created_at
         WHERE id = NEW.conversation_id;
    END IF;

    -- The conversation-creation trigger already notified the recipient about
    -- the first message/thread. Later messages get their own generic alert.
    IF NEW.conversation_id IS NULL OR (
        SELECT count(*) FROM public.messages WHERE conversation_id = NEW.conversation_id
    ) > 1 THEN
        INSERT INTO public.notifications (user_id, type, title, body, link)
        VALUES (
            NEW.recipient_id,
            'message',
            'New private message',
            'You have a new private message.',
            CASE WHEN NEW.conversation_id IS NOT NULL
                 THEN 'messages.html?conversation=' || NEW.conversation_id::text
                 ELSE 'messages.html?contract=' || NEW.contract_id::text
            END
        );
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.touch_conversation_after_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS touch_conversation_after_message ON public.messages;
CREATE TRIGGER touch_conversation_after_message
AFTER INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.touch_conversation_after_message();

-- Starting a conversation notifies the other participant even when the
-- initiator has not sent the first message yet.
CREATE OR REPLACE FUNCTION public.notify_new_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_recipient UUID;
BEGIN
    IF auth.uid() = NEW.client_id THEN
        v_recipient := NEW.freelancer_id;
    ELSIF auth.uid() = NEW.freelancer_id THEN
        v_recipient := NEW.client_id;
    ELSE
        RAISE EXCEPTION 'Only a conversation participant can create the conversation.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.notifications (user_id, type, title, body, link)
    VALUES (
        v_recipient,
        'message',
        'New interview conversation',
        'A project participant has started a private conversation.',
        'messages.html?conversation=' || NEW.id::text
    );
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_new_conversation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_new_conversation ON public.conversations;
CREATE TRIGGER notify_new_conversation
AFTER INSERT ON public.conversations
FOR EACH ROW EXECUTE FUNCTION public.notify_new_conversation();

ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA realtime TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON realtime.messages TO authenticated;

DROP POLICY IF EXISTS conversation_participants_private_presence ON realtime.messages;
CREATE POLICY conversation_participants_private_presence ON realtime.messages
FOR ALL TO authenticated
USING (
    extension IN ('broadcast', 'presence')
    AND EXISTS (
        SELECT 1 FROM public.conversations c
        WHERE (select realtime.topic()) = 'conversation-presence:' || c.id::text
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
)
WITH CHECK (
    extension IN ('broadcast', 'presence')
    AND EXISTS (
        SELECT 1 FROM public.conversations c
        WHERE (select realtime.topic()) = 'conversation-presence:' || c.id::text
          AND (c.client_id = (select auth.uid()) OR c.freelancer_id = (select auth.uid()))
    )
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
        ) THEN
            EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.messages';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'conversations'
        ) THEN
            EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations';
        END IF;
    END IF;
EXCEPTION WHEN undefined_table OR feature_not_supported THEN
    NULL;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
