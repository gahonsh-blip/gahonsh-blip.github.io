# GAHONSH Private Interview & Project Messaging

## What existed before this change

The repository already had a simple contract-only page at `messages.html`,
a `public.messages` table, and `GahonshDB.Messages.list/send`. That was not a
pre-hire interview inbox. The site-wide `chat-widget.js` is the GAHONSH
website assistant/lead-capture bot, not private client-freelancer messaging.

The live database had five contract messages. The `messages` table had a
recipient `read_at` field, but it was not included in the canonical schema,
and the live table was not in the `supabase_realtime` publication.

## New flow

1. A client opens Find Talent, chooses one of their open projects, writes an
   opening note and starts a private interview conversation.
2. A freelancer can start a conversation from a submitted, shortlisted or
   accepted proposal, or after receiving an invitation. Existing contract parties can also open
the same thread after the job closes or completes.
3. Both users see the thread in `messages.html` and the Messages link in the
   marketplace dashboard.
4. The same job/client/freelancer conversation remains the discussion thread
   after hiring. Contract cards link to that conversation when one exists;
   older contract-only threads remain accessible.
5. Messages show timestamps and recipient read receipts. Unread counts appear
   in the inbox. Creating a conversation sends one generic interview alert;
   later messages send generic private-message alerts without copying message
   text into notifications.
6. Persisted messages use Supabase Postgres Changes. Private Realtime Presence
   and Broadcast provide online and typing state when the project permits
   private channels. The UI degrades gracefully if Presence cannot connect.

## Data and access control

- `conversations`: one row per job/client/freelancer pair; unique constraint
  prevents duplicate threads.
- `messages.conversation_id`: new interview/project messages.
- `messages.contract_id`: preserves old contract messages and links messages
  sent after a contract exists.
- `messages.read_at`: recipient-only first read receipt.
- Conversation SELECT is participant-only.
- Client INSERT requires ownership of an open/in-progress job and a freelancer
  profile. Freelancer INSERT requires a submitted/shortlisted/accepted proposal
  or an invited/accepted invitation for the same job.
- Message INSERT verifies sender and recipient against the actual conversation
  or contract in both RLS and a database trigger.
- Message UPDATE can only set the recipient's first `read_at`; body, sender,
  recipient and context are immutable.
- Conversation creation and subsequent message inserts notify only the
  other participant. Alerts are generic and never copy private message text.
- Persisted message delivery uses the `public.messages` publication and
  participant RLS. Supabase owns `realtime.messages` under a reserved managed
  role, so this project migration cannot install Presence/Broadcast policies.
  Online and typing indicators are deferred; the UI fails closed and reports
  Presence unavailable rather than exposing a public channel.

## Important product boundaries

This delivers private text interviews and project chat, unread counts, read
receipts, and persisted message delivery through RLS-gated Postgres Changes.
Online/typing Presence is deferred because the Supabase-managed Realtime table
owner cannot be modified by the project migration. It does not claim video
calling, voice calling, message editing/deletion, file attachments inside the
chat composer, or end-to-end encryption. Project files continue to
use the existing private project file-transfer workflow.

The offline/local engine mirrors the API for demonstration. localStorage is
not a production privacy boundary; production private messaging must use the
Supabase backend and RLS.

## Verification required before release

- Replay the migration on the SQL test database and run RLS tests for client,
  freelancer, unrelated member and anonymous visitor.
- Verify the existing five contract messages remain readable.
- Start a conversation as a client for their own job; reject attempts for
  another client's job.
- Start a conversation as a freelancer with an eligible proposal/invitation;
  reject a freelancer with no relationship to the job.
- Reject forged sender/recipient pairs and cross-conversation message inserts.
- Verify a stranger cannot read the conversation or message bodies.
- Verify only the recipient can set `read_at`, and neither party can edit a
  stored message.
- Verify one notification is created for the recipient and no notification is
  created for the sender.
- In two authenticated browser sessions, verify message delivery, unread
  counts and read receipts. Confirm Presence remains unavailable until a
  supported managed-Realtime policy path is provided.
- Verify mobile layout, keyboard submission, signed-out state, old contract
  links and the dashboard Messages link.
- Do not apply the migration or release the UI to production until CI passes
  and the two-account live verification is complete.
