#!/usr/bin/env node
/**
 * Static contract for the private interview/project messaging flow.
 * Runtime database permissions are covered by check-sql.mjs and local parity
 * by check-local-engine.mjs.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const files = {
  inbox: read('messages.html'),
  remote: read('supabase-client.js'),
  local: read('marketplace-local.js'),
  schema: read('docs/marketplace-schema.sql'),
  migration: read('supabase/migrations/20261212090000_add_private_interview_conversations.sql'),
  talent: read('find-talent.html'),
  jobFlow: read('assets/js/job-details-flow.js'),
  dashboard: read('marketplace-dashboard.html'),
  docs: read('docs/CHAT-MESSAGING.md')
};
const checks = [];
const check = (name, ok) => {
  checks.push({ name, ok: !!ok });
  console.log((ok ? 'ok   ' : 'FAIL ') + name);
};

check('the inbox is a private, no-index messaging page', /Messages & Interviews/.test(files.inbox) && /noindex, nofollow/.test(files.inbox));
check('the inbox renders a conversation list and message composer', /id="conversationList"/.test(files.inbox) && /id="sendForm"/.test(files.inbox));
check('the inbox handles both conversation and legacy contract URLs', /requestedConversation/.test(files.inbox) && /requestedContract/.test(files.inbox));
check('the inbox renders read receipts and unread counters', /read_at/.test(files.inbox) && /unread_count/.test(files.inbox));
check('the inbox subscribes to persisted Realtime messages', /Messages\.subscribe/.test(files.inbox));
check('the inbox displays online and typing state without exposing message payloads', /presenceStatus/.test(files.inbox) && /typingStatus/.test(files.inbox));
check('the remote service can start and reuse a private conversation', /async startConversation\(/.test(files.remote) && /23505/.test(files.remote));
check('the remote service lists new and legacy contract threads', /async listConversations\(/.test(files.remote) && /is_legacy/.test(files.remote));
check('the remote service sends only to the conversation participant', /async sendToConversation\(/.test(files.remote) && /recipientId/.test(files.remote));
check('the remote service supports read receipts and persisted realtime updates while Presence fails closed', /async markConversationRead\(/.test(files.remote) && /PRESENCE_ERROR/.test(files.remote) && /subscribeInbox/.test(files.remote));
check('the local engine mirrors interview conversations and inbox behavior', /async startConversation\(/.test(files.local) && /async listConversations\(/.test(files.local) && /async sendToConversation\(/.test(files.local));
check('the talent directory offers a private interview entry point', /data-message-talent/.test(files.talent) && /Messages\.startConversation/.test(files.talent));
check('a client can start an interview from a received proposal card', files.jobFlow.includes('data-start-interview-chat') && files.jobFlow.includes('Messages.startConversation'));
check('a freelancer with an eligible proposal can message the client', /data-start-client-chat/.test(files.jobFlow) && /Messages\.startConversation/.test(files.jobFlow));
check('an invited freelancer can message the client from their invitation', files.dashboard.includes('data-invitation-message') && files.dashboard.includes('Messages.startConversation'));
check('the marketplace dashboard links to the inbox', /href="messages\.html"/.test(files.dashboard));
check('the canonical schema defines unique conversations per project pair', /conversations_job_pair_unique/.test(files.schema));
check('the canonical schema restricts conversation creation to job relationships', /conversations_start_related_project/.test(files.schema));
check('the canonical schema validates message sender and recipient', /validate_marketplace_message/.test(files.schema) && /two conversation participants/.test(files.schema));
check('message content is immutable after insert; recipient can set read_at', /Messages are immutable/.test(files.schema) && /messages_mark_read/.test(files.schema));
check('the migration does not attempt to mutate Supabase-managed realtime.messages', !/ALTER TABLE realtime\.messages|CREATE POLICY conversation_participants_private_presence ON realtime\.messages/.test(files.migration) && /Online and typing\s+Presence\/Broadcast are deferred/.test(files.docs));
check('the migration preserves old contract messages and publishes inbox updates', files.migration.includes('ADD COLUMN IF NOT EXISTS conversation_id') && files.migration.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.messages') && files.migration.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations'));
check('the documentation distinguishes the website assistant from private marketplace chat', /site-wide/.test(files.docs) && /not a/.test(files.docs));

const failures = checks.filter((item) => !item.ok);
if (failures.length) {
  console.error('\nMessaging checks failed: ' + failures.length + '/' + checks.length);
  process.exit(1);
}
console.log('\nMessaging checks passed: ' + checks.length + ' cases.');
