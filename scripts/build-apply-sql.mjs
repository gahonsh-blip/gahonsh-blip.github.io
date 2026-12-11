#!/usr/bin/env node
/* Builds one paste-ready SQL file from the migrations that are not yet live.
 *
 * The audit found migrations sitting in the repo but missing from the live
 * database, so "apply it" was ambiguous. This script concatenates the pending
 * ones in filename order with visible markers, so the owner pastes exactly one
 * block and can see which migration each section came from.
 *
 * The pending set is derived from a baseline, not a hand-kept list: everything
 * with a later timestamp than LIVE_THROUGH is pending. A new migration is
 * therefore included automatically, and a stale list cannot silently leave one
 * out. Move the baseline forward only after `npm run check:live` passes against
 * the deployed project.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// The last migration confirmed applied on evdpmombgymthzqegqwr.
const LIVE_THROUGH = '20261201000000_add_email_outbox.sql';

const dir = 'supabase/migrations';
const all = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
if (!all.includes(LIVE_THROUGH)) {
    console.error(`Baseline migration not found: ${LIVE_THROUGH}`);
    process.exit(1);
}
const pending = all.filter((f) => f > LIVE_THROUGH);

let out = `-- Gahonsh marketplace: pending migrations, paste-ready
-- Generated ${new Date().toISOString()} by scripts/build-apply-sql.mjs
--
-- Apply in the Supabase SQL editor, top to bottom, once. The editor runs the
-- whole script as one transaction, so a failing statement rolls everything back.
-- Take a database backup first (Dashboard -> Database -> Backups).
--
-- Pending after ${LIVE_THROUGH}:
${pending.map((f) => `--   ${f}`).join('\n')}
`;

for (const f of pending) {
    const body = readFileSync(join(dir, f), 'utf8');
    out += `\n-- ==========================================================================\n-- ${f}\n-- ==========================================================================\n${body}\n`;
}

out += `
-- ==========================================================================
-- Verification: run after the script, before reloading the site.
-- ==========================================================================
select 'support_tickets' as object, to_regclass('public.support_tickets') is not null as ok
union all select 'payment_transactions', to_regclass('public.payment_transactions') is not null
union all select 'payment_events', to_regclass('public.payment_events') is not null
union all select 'job_alerts', to_regclass('public.job_alerts') is not null
union all select 'verification_requests', to_regclass('public.verification_requests') is not null
union all select 'contract_timesheets', to_regclass('public.contract_timesheets') is not null
union all select 'portfolio_items', to_regclass('public.portfolio_items') is not null
union all select 'media_library', to_regclass('public.media_library') is not null
union all select 'conversations', to_regclass('public.conversations') is not null
union all select 'messages.conversation_id', exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'conversation_id'
)
union all select 'messages in supabase_realtime', exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
)
union all select 'conversations in supabase_realtime', exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
)
union all select 'admin_profiles()', to_regprocedure('public.admin_profiles()') is not null
union all select 'record_payment_event()', to_regprocedure('public.record_payment_event(text,text,text,jsonb)') is not null;
`;

mkdirSync('supabase/apply', { recursive: true });
writeFileSync('supabase/apply/pending-migrations.sql', out);
console.log(`wrote supabase/apply/pending-migrations.sql (${pending.length} migrations, ${out.length} bytes)`);
