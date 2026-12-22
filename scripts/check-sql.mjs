#!/usr/bin/env node
/**
 * Runtime check of the marketplace SQL against a real PostgreSQL.
 *
 * The static checks prove the objects exist and that no browser script reaches
 * them. They cannot prove the rules hold: that a member cannot approve their own
 * verification, that hours can only be logged by the freelancer on an hourly
 * contract, that a stranded email claim comes back. Those need a database.
 *
 * The suite runs against a disposable PostgreSQL database so PL/pgSQL,
 * triggers, RLS and migration behavior are tested by the real engine.
 *
 *   npm i --no-save pg
 *   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/gahonsh_test npm run check:sql
 *
 * Without DATABASE_URL the script skips cleanly; CI provisions PostgreSQL 16.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
    console.log('sql check skipped: set DATABASE_URL to a disposable PostgreSQL database');
    process.exit(0);
}

// Load the optional PostgreSQL driver only when a database is configured.
// This keeps the documented no-DATABASE_URL skip path dependency-free.
const pgModule = await import('pg');
const { Client } = pgModule.default ?? pgModule;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pgClient = new Client({ connectionString: DATABASE_URL });
await pgClient.connect();
const db = {
    exec: (sql) => pgClient.query(sql),
    query: (sql, params) => pgClient.query(sql, params),
    close: () => pgClient.end(),
};
await db.exec('CREATE EXTENSION IF NOT EXISTS plpgsql;');
await db.exec('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
await db.exec('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";');

// Supabase provides these; the disposable PostgreSQL database stubs only the
// platform-owned auth/storage objects that the schema touches. auth.uid() reads the claim GUC exactly as Supabase
// does, which is what lets the tests act as different members.
await db.exec(`
  create schema if not exists auth;
  create role anon; create role authenticated; create role service_role bypassrls;
  create table if not exists auth.users (
    id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create or replace function auth.uid() returns uuid language sql stable as $auth$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $auth$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create or replace function public.uuid_generate_v4() returns uuid language sql as $$
    select gen_random_uuid() $$;
  create schema if not exists storage;
  create table if not exists storage.buckets (
    id text primary key, name text, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now());
  create or replace function storage.foldername(text) returns text[] language sql immutable as $$
    select string_to_array($1, '/') $$;
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text,
    owner uuid, created_at timestamptz default now());
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select on storage.objects to anon, authenticated;
`);

// Supabase grants table privileges by default and lets RLS filter the rows. The
// stub roles need the same, otherwise a foreign-key check fails before any
// policy runs. Objects the schema explicitly revokes stay revoked.
await db.exec(`
  alter default privileges in schema public grant all on tables to authenticated;
  alter default privileges in schema public grant select on tables to anon;
  alter default privileges in schema public grant all on sequences to authenticated;
  alter default privileges in schema public grant execute on functions to authenticated;
`);

const SCHEMA_SQL = readFileSync(join(ROOT, 'docs', 'marketplace-schema.sql'), 'utf8')
    .replace(/CREATE EXTENSION[^;]*;/gi, '');


await db.exec(SCHEMA_SQL);

// Replay the additive production migrations in the disposable CI database.
// The canonical schema includes media_library, so drop it first to exercise the
// migration's actual CREATE TABLE/default/grant/policy path.
await db.exec('DROP TABLE IF EXISTS public.media_library CASCADE;');
const MEDIA_LIBRARY_MIGRATION = readFileSync(join(ROOT, 'supabase', 'migrations', '20261215081407_add_media_library.sql'), 'utf8');
await db.exec(MEDIA_LIBRARY_MIGRATION);

const SECURITY_POSTURE_MIGRATION = readFileSync(join(ROOT, 'supabase', 'pending', '20261206090000_add_daily_security_posture_cron.sql'), 'utf8');
await db.exec(SECURITY_POSTURE_MIGRATION);


// Replay the interview-messaging migration against this disposable PostgreSQL
// instance as part of CI. The canonical schema describes the final shape;
// replaying the migration proves its DDL, trigger functions and policy changes
// are also valid against the pre-existing contract-message tables.
const MESSAGING_MIGRATION = readFileSync(join(ROOT, 'supabase', 'migrations', '20261212090000_add_private_interview_conversations.sql'), 'utf8');
await db.exec(MESSAGING_MIGRATION);

// Supabase gives service_role full privileges and BYPASSRLS. The stub roles need
// the same so a test can act as trusted server code.
await db.exec(`
  grant all on all tables in schema public to service_role;
  grant all on all sequences in schema public to service_role;
  grant execute on all functions in schema public to service_role;
`);

let failures = 0;
const check = (name, ok, extra = '') => {
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + extra));
    if (!ok) failures += 1;
};
const one = async (sql, params) => (await db.query(sql, params)).rows[0];

/** Act as a member: role `authenticated` with that member's claim. */
async function as(uid, fn) {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
    await db.exec('set role authenticated');
    try {
        return await fn();
    } finally {
        await db.exec('reset role');
        await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
    }
}

async function asAnon(fn) {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false)`);
    await db.exec('set role anon');
    try {
        return await fn();
    } finally {
        await db.exec('reset role');
    }
}

async function expectError(fn) {
    try {
        await fn();
        return null;
    } catch (err) {
        return err.message;
    }
}

// ---------------------------------------------------------------- fixtures --
const member = async (name, role = 'freelancer', email = null) => {
    const address = email || `${name.toLowerCase().replace(/\s+/g, '.')}@example.test`;
    const row = await one(
        `insert into auth.users (id, email, raw_user_meta_data)
         values (gen_random_uuid(), $1::text, jsonb_build_object('full_name', $2::text, 'role', $3::text))
         returning id`, [address, name, role]);
    if (role === 'admin') {
        // The signup trigger only assigns client or freelancer; the first owner
        // is promoted the way the documented provisioning step does it.
        await db.exec(`set role service_role`);
        await db.query(`update public.profiles set role = 'admin' where id = $1`, [row.id]);
        await db.exec('reset role');
    }
    return row.id;
};

const freelancer = await member('Aditya Kumar', 'freelancer', 'aditya@example.test');
const client = await member('Meera Shah', 'client', 'meera@example.test');
const other = await member('Rahul Verma', 'freelancer');
const admin = await member('Owner Admin', 'admin');

// A job + contract pair for each contract type, inserted directly: this file
// tests the timesheet rules, not the hiring flow.
const makeContract = async (type, amount) => {
    const job = await one(
        `insert into public.jobs (client_id, title, description, category, budget_min, job_type, status)
         values ($1, 'Hourly build', 'A long description of the work to be done.', 'Web Development', $2, $3, 'in_progress')
         returning id`, [client, amount, type]);
    const proposal = await one(
        `insert into public.proposals (job_id, freelancer_id, bid_amount, delivery_time_days, cover_letter, status)
         values ($1, $2, $3, 14, 'I can do this work well and on time.', 'accepted') returning id`,
        [job.id, freelancer, amount]);
    const contract = await one(
        `insert into public.contracts (job_id, proposal_id, client_id, freelancer_id, agreed_amount, status)
         values ($1, $2, $3, $4, $5, 'active') returning id`, [job.id, proposal.id, client, freelancer, amount]);
    return contract.id;
};

const hourlyContract = await makeContract('hourly', 800);

const fixedContract = await makeContract('fixed', 5000);

// ------------------------------------------- private messaging SQL verdicts --
const chatJob = await one(
    `insert into public.jobs (client_id, title, description, category, budget_min, status)
     values ($1, 'Interview chat project', 'A project used to verify private interview messaging.', 'Web Development', 250, 'open')
     returning id`, [client]);
const conversation = await as(client, () => one(
    `insert into public.conversations (job_id, client_id, freelancer_id)
     values ($1, $2, $3) returning id`, [chatJob.id, client, freelancer]));
check('a client can start a private conversation for their own open job', !!conversation.id);
const firstChatMessage = await as(client, () => one(
    `insert into public.messages (conversation_id, sender_id, recipient_id, body)
     values ($1, $2, $3, 'Please share your approach to this project.') returning id`,
    [conversation.id, client, freelancer]));
check('a participant can send a message to the other conversation participant', !!firstChatMessage.id);
const outsiderConversation = await as(other, () => db.query(
    `select id from public.conversations where id = $1`, [conversation.id]));
check('an unrelated member cannot read a private conversation', outsiderConversation.rows.length === 0);
const outsiderMessage = await as(other, () => db.query(
    `select id from public.messages where id = $1`, [firstChatMessage.id]));
check('an unrelated member cannot read private message bodies', outsiderMessage.rows.length === 0);
const anonymousMessageError = await expectError(() => asAnon(() => db.query(
    `select id from public.messages where id = $1`, [firstChatMessage.id])));
check('anonymous visitors cannot read private messages', /permission denied/i.test(anonymousMessageError || ''));
const forgedMessageError = await expectError(() => as(other, () => db.query(
    `insert into public.messages (conversation_id, sender_id, recipient_id, body)
     values ($1, $2, $3, 'forged')`, [conversation.id, other, freelancer])));
check('an unrelated member cannot send into another conversation', /row-level security|participant|authorized|not found/i.test(forgedMessageError || ''));
const forgedRecipientError = await expectError(() => as(client, () => db.query(
    `insert into public.messages (conversation_id, sender_id, recipient_id, body)
     values ($1, $2, $3, 'wrong recipient')`, [conversation.id, client, other])));
check('a participant cannot forge a message recipient', /row-level security|participant|authorized/i.test(forgedRecipientError || ''));
const updatedConversation = await one(
    `select last_message_preview from public.conversations where id = $1`, [conversation.id]);
check('the conversation preview is updated by the message trigger',
    updatedConversation.last_message_preview === 'Please share your approach to this project.');
const markedRead = await as(freelancer, () => db.query(
    `update public.messages set read_at = now() where id = $1 returning id`, [firstChatMessage.id]));
check('only the recipient can record the first read receipt', markedRead.rowCount === 1);
const senderReadAttempt = await as(client, () => db.query(
    `update public.messages set read_at = now() where id = $1 returning id`, [firstChatMessage.id]));
check('the sender cannot change the recipient read receipt', senderReadAttempt.rowCount === 0);
const editReadMessageError = await expectError(() => as(freelancer, () => db.query(
    `update public.messages set body = 'edited message' where id = $1`, [firstChatMessage.id])));
check('a recipient cannot edit a persisted message body', /immutable|read receipt/i.test(editReadMessageError || ''));
const outsiderStartError = await expectError(() => as(other, () => db.query(
    `insert into public.conversations (job_id, client_id, freelancer_id)
     values ($1, $2, $3)`, [chatJob.id, client, other])));
check('a freelancer without a proposal or invitation cannot start an interview', /row-level security/i.test(outsiderStartError || ''));

const proposalChatJob = await one(
    `insert into public.jobs (client_id, title, description, category, budget_min, status)
     values ($1, 'Proposal interview project', 'A project used to verify freelancer-initiated chat.', 'Web Development', 300, 'open')
     returning id`, [client]);
await as(freelancer, () => one(
    `insert into public.proposals (job_id, freelancer_id, bid_amount, delivery_time_days, cover_letter, status)
     values ($1, $2, 300, 7, 'I can deliver this project.', 'submitted') returning id`,
    [proposalChatJob.id, freelancer]));
const proposalConversation = await as(freelancer, () => one(
    `insert into public.conversations (job_id, client_id, freelancer_id)
     values ($1, $2, $3) returning id`, [proposalChatJob.id, client, freelancer]));
check('a freelancer with an eligible proposal can start a private interview', !!proposalConversation.id);

const invitationChatJob = await one(
    `insert into public.jobs (client_id, title, description, category, budget_min, status)
     values ($1, 'Invitation interview project', 'A project used to verify invitation chat.', 'Web Development', 350, 'open')
     returning id`, [client]);
await as(client, () => one(
    `insert into public.invitations (job_id, client_id, freelancer_id, message)
     values ($1, $2, $3, 'Please discuss this project.') returning id`,
    [invitationChatJob.id, client, other]));
const invitationConversation = await as(other, () => one(
    `insert into public.conversations (job_id, client_id, freelancer_id)
     values ($1, $2, $3) returning id`, [invitationChatJob.id, client, other]));
check('an invited freelancer can start a private interview with the client', !!invitationConversation.id);

const legacyContractMessage = await as(client, () => one(
    `insert into public.messages (contract_id, sender_id, recipient_id, body)
     values ($1, $2, $3, 'Legacy contract thread remains available.') returning id`,
    [hourlyContract, client, freelancer]));
check('legacy contract messages remain writable after the migration', !!legacyContractMessage.id);


// ------------------------------------------------- file-transfer verdicts ----
const transferJob = await one(
    `insert into public.jobs (client_id, title, description, category, budget_min, status)
     values ($1, 'File delivery project', 'A project used to test the file transfer rules.', 'Web Development', 100, 'open')
     returning id`, [client]);
const otherJob = await one(
    `insert into public.jobs (client_id, title, description, category, budget_min, status)
     values ($1, 'Another file project', 'A second project used to test path binding.', 'Web Development', 100, 'open')
     returning id`, [other]);
const draftJob = await as(client, () => one(
    `insert into public.jobs (client_id, title, description, category, budget_min, status)
     values ($1, 'Private draft project', 'A private draft used to test anonymous feed visibility.', 'Web Development', 25, 'draft')
     returning id`, [client]));
const publicProfiles = await asAnon(() => db.query(`select id from public.public_profiles`));
check('anonymous visitors can read the safe public profile directory after explicit column grants',
    publicProfiles.rows.length >= 1);
const anonOpenJobs = await asAnon(() => db.query(`select id from public.jobs where status = 'open'`));
check('anonymous visitors can read public open jobs without calling is_admin()', anonOpenJobs.rows.length >= 2);
const anonDraftJobs = await asAnon(() => db.query(`select id from public.jobs where id = $1`, [draftJob.id]));
check('anonymous visitors cannot read private draft jobs', anonDraftJobs.rows.length === 0);
const clientDraftJobs = await as(client, () => db.query(`select id from public.jobs where id = $1`, [draftJob.id]));
check('a client can still read their own private draft job', clientDraftJobs.rows.length === 1);

const resumePrivacy = await one(`select
    has_column_privilege('anon', 'public.profiles', 'resume_name', 'SELECT') as anon_name,
    has_column_privilege('authenticated', 'public.profiles', 'resume_name', 'SELECT') as auth_name,
    exists (select 1 from information_schema.columns where table_schema = 'public'
            and table_name = 'public_profiles' and column_name = 'has_resume') as public_flag,
    exists (select 1 from information_schema.columns where table_schema = 'public'
            and table_name = 'public_profiles'
            and column_name in ('resume_name', 'resume_size_bytes', 'resume_updated_at')) as public_metadata`);
check('resume metadata is not selectable from the public profiles table',
    resumePrivacy.anon_name === false && resumePrivacy.auth_name === false);
check('the public profile exposes only the has_resume boolean',
    resumePrivacy.public_flag === true && resumePrivacy.public_metadata === false);

await as(freelancer, () => db.query(
    `update public.profiles
        set resume_name = 'resume.pdf', resume_size_bytes = 1234,
            resume_updated_at = now(), has_resume = true
      where id = $1`, [freelancer]));
const ownerResumeMetadata = await as(freelancer, () => one(
    'select public.get_resume_metadata($1) as data', [freelancer]));
check('a freelancer can read their own private resume metadata',
    ownerResumeMetadata.data?.resume_name === 'resume.pdf'
        && ownerResumeMetadata.data?.has_resume === true);
const hiringClientResumeMetadata = await as(client, () => one(
    'select public.get_resume_metadata($1) as data', [freelancer]));
check('a client with an accepted proposal can read the resume metadata',
    hiringClientResumeMetadata.data?.resume_name === 'resume.pdf');
const unrelatedResumeError = await expectError(() => as(other, () => db.query(
    'select public.get_resume_metadata($1)', [freelancer])));
check('an unrelated member cannot read another freelancer resume metadata',
    /Not authorized/i.test(unrelatedResumeError || ''), unrelatedResumeError || '');
const anonResumeError = await expectError(() => asAnon(() => db.query(
    'select public.get_resume_metadata($1)', [freelancer])));
check('anonymous visitors cannot execute the private resume metadata RPC',
    /permission denied/i.test(anonResumeError || ''), anonResumeError || '');
const anonResumeColumnError = await expectError(() => asAnon(() => db.query(
    'select resume_name from public.profiles limit 1')));
check('anonymous visitors cannot select a resume filename',
    /permission denied/i.test(anonResumeColumnError || ''), anonResumeColumnError || '');

const activeCatalogPackage = await as(freelancer, () => one(
    `insert into public.service_packages
        (freelancer_id, title, description, deliverables, exclusions, client_requirements,
         category, tier, price, delivery_days, revisions, skills, is_active)
     values ($1, 'QA dashboard package', 'A scoped QA and dashboard delivery package.',
         'A tested dashboard, source workbook and a short handover guide.',
         'Paid third-party licences and new scope after approval.',
         'Provide the source workbook and a list of required metrics.',
         'Data & Analytics', 'standard', 125.50, 7, 2, ARRAY['Excel','QA'], true)
     returning id`, [freelancer]));
const pausedCatalogPackage = await as(freelancer, () => one(
    `insert into public.service_packages
        (freelancer_id, title, description, deliverables, category, tier, price, delivery_days, revisions, is_active)
     values ($1, 'Paused service package', 'A package retained for owner editing and reactivation.',
         'A scoped service deliverable with documented outputs.',
         'Web Engineering', 'basic', 80, 5, 1, false)
     returning id`, [freelancer]));
const anonActivePackages = await asAnon(() => db.query(
    `select id from public.service_packages where is_active = true`));
check('anonymous visitors can read active catalog packages without calling is_admin()',
    anonActivePackages.rows.some((row) => row.id === activeCatalogPackage.id));
const anonPausedPackages = await asAnon(() => db.query(
    `select id from public.service_packages where id = $1`, [pausedCatalogPackage.id]));
check('anonymous visitors cannot read paused packages', anonPausedPackages.rows.length === 0);
const ownerPausedPackages = await as(freelancer, () => db.query(
    `select id from public.service_packages where id = $1`, [pausedCatalogPackage.id]));
check('a freelancer can still read their own paused package', ownerPausedPackages.rows.length === 1);
check('is_admin remains unavailable to anon',
    (await one(`select has_function_privilege('anon', 'public.is_admin()', 'execute') ok`)).ok === false);
const anonPoliciesCallingAdmin = await db.query(`select tablename, policyname
    from pg_policies where schemaname = 'public' and 'anon' = any(roles)
      and (coalesce(qual, '') ilike '%is_admin%' or coalesce(with_check, '') ilike '%is_admin%')`);
check('no anonymous RLS policy invokes the admin-only helper',
    anonPoliciesCallingAdmin.rows.length === 0,
    anonPoliciesCallingAdmin.rows.map((row) => row.tablename + '.' + row.policyname).join(','));

const goodPath = `${transferJob.id}/deliverable.pdf`;
check('a file row cannot be inserted already clean', /row-level security|violates/i.test(await expectError(() => as(client, () => db.query(
    `insert into public.file_transfers (job_id, uploaded_by, file_name, storage_path, scan_status)
     values ($1, $2, 'deliverable.pdf', $3, 'clean')`, [transferJob.id, client, goodPath])))));
check('a file row cannot point outside its job folder', /row-level security|violates/i.test(await expectError(() => as(client, () => db.query(
    `insert into public.file_transfers (job_id, uploaded_by, file_name, storage_path)
     values ($1, $2, 'deliverable.pdf', $3)`, [transferJob.id, client, `${otherJob.id}/deliverable.pdf`])))));
const transfer = await as(client, () => one(
    `insert into public.file_transfers (job_id, uploaded_by, file_name, storage_path)
     values ($1, $2, 'deliverable.pdf', $3) returning *`, [transferJob.id, client, goodPath]));
check('a file row starts pending', transfer?.scan_status === 'pending');
check('a member cannot rewrite a scan verdict', /permission denied|row-level security/i.test(await expectError(() => as(client, () => db.query(
    `update public.file_transfers set scan_status = 'clean' where id = $1`, [transfer.id])))));

await db.query(`insert into storage.objects (bucket_id, name, owner) values ('job-attachments', $1, $2)`, [goodPath, client]);
await db.query(`insert into storage.objects (bucket_id, name, owner) values ('job-attachments', $1, $2)`, [`${otherJob.id}/deliverable.pdf`, other]);
await db.query(`update public.file_transfers set scan_status = 'clean' where id = $1`, [transfer.id]);
const outsiderRead = await as(freelancer, () => db.query(`select id from storage.objects where name = $1`, [goodPath]));
check('an outsider cannot read a clean project file', outsiderRead.rows.length === 0);
const ownerRead = await as(client, () => db.query(`select id from storage.objects where name = $1`, [goodPath]));
check('the project owner can read a clean file', ownerRead.rows.length === 1);
const crossPath = await db.query(
    `insert into public.file_transfers (job_id, uploaded_by, file_name, storage_path, scan_status)
     values ($1, $2, 'other.pdf', $3, 'clean') returning id`,
    [transferJob.id, client, `${otherJob.id}/deliverable.pdf`]);
const crossRead = await as(client, () => db.query(`select id from storage.objects where name = $1`, [`${otherJob.id}/deliverable.pdf`]));
check('a clean row cannot authorize another project file', crossRead.rows.length === 0);
await db.query(`delete from public.file_transfers where id = $1`, [crossPath.id]);

// ---------------------------------------------------- portfolio + company ----
const sample = await as(freelancer, () => one(
    `insert into public.portfolio_items (freelancer_id, title, description, project_url, skills)
     values ($1, 'Sales consolidation workbook', 'A macro workbook that consolidates twelve regional exports into one dashboard.', 'https://example.test/work', array['Excel VBA'])
     returning *`, [freelancer]));
check('a freelancer can add a work sample', !!sample?.id && sample.freelancer_id === freelancer);
check('the public directory counts the work sample',
    (await one('select portfolio_count from public.public_profiles where id = $1', [freelancer]))?.portfolio_count === 1);
check('a signed-out visitor can read a work sample',
    (await asAnon(() => db.query('select id from public.portfolio_items where id = $1', [sample.id]))).rows.length === 1);
check('another member cannot rewrite a work sample', await as(other, async () => {
    await db.query(`update public.portfolio_items set title = 'Stolen' where id = $1`, [sample.id]);
    return (await one('select title from public.portfolio_items where id = $1', [sample.id])).title === 'Sales consolidation workbook';
}));
check('another member cannot delete a work sample', await as(other, async () => {
    await db.query('delete from public.portfolio_items where id = $1', [sample.id]);
    return (await one('select count(*)::int as n from public.portfolio_items where id = $1', [sample.id])).n === 1;
}));
check('a client cannot publish freelance portfolio work',
    /Only a freelancer/i.test(await expectError(() => as(client, () => db.query(
        `insert into public.portfolio_items (freelancer_id, title, description)
         values ($1, 'Client work', 'A client should never own a freelance work sample.')`, [client])))));
check('a portfolio link must be http(s)', /project_url|check constraint/i.test(await expectError(() => as(freelancer, () => db.query(
    `insert into public.portfolio_items (freelancer_id, title, description, project_url)
     values ($1, 'Unsafe link', 'A work sample with a javascript link should be refused.', 'javascript:alert(1)')`, [freelancer])))));
check('a work sample refuses more than 12 skills', /up to 12 skills/i.test(await expectError(() => as(freelancer, () => db.query(
    `insert into public.portfolio_items (freelancer_id, title, description, skills)
     values ($1, 'Too many skills', 'A work sample that lists more skills than the directory allows.',
             array_fill('Skill'::text, array[13]))`, [freelancer])))));
check('a work sample refuses a skill longer than 40 characters', /1 to 40 characters/i.test(await expectError(() => as(freelancer, () => db.query(
    `insert into public.portfolio_items (freelancer_id, title, description, skills)
     values ($1, 'Long skill', 'A work sample with one skill that is far too long to display.',
             array[repeat('x', 41)])`, [freelancer])))));
const workerRecord = (await asAnon(() => one('select public.get_worker_record($1) as record', [freelancer]))).record;
check('the public worker record includes the work sample',
    Array.isArray(workerRecord?.portfolio) && workerRecord.portfolio.length === 1);
check('the public worker record exposes the success fields',
    workerRecord?.summary && 'success_score' in workerRecord.summary && 'completion_rate' in workerRecord.summary);
check('the owner can remove a work sample', await as(freelancer, async () => {
    await db.query('delete from public.portfolio_items where id = $1', [sample.id]);
    return (await one('select count(*)::int as n from public.portfolio_items where id = $1', [sample.id])).n === 0;
}));

await as(client, () => db.query(
    `update public.profiles set company_name = 'Meera Retail', company_industry = 'Retail',
     company_size = '11-50', company_website = 'https://example.test/meera',
     company_description = 'A small retail business buying reporting and catalogue work.' where id = $1`, [client]));
const companyRow = await one('select company_name, company_industry, company_size from public.public_profiles where id = $1', [client]);
check('a client business profile is visible in the public directory',
    companyRow?.company_name === 'Meera Retail' && companyRow?.company_industry === 'Retail' && companyRow?.company_size === '11-50');
check('a signed-out visitor cannot edit a client business profile',
    !!(await expectError(() => asAnon(() => db.query(
        `update public.profiles set company_name = 'Hijacked' where id = $1`, [client])))));
check('an invalid company size is refused', /company_size|check constraint/i.test(await expectError(() => as(client, () => db.query(
    `update public.profiles set company_size = 'huge' where id = $1`, [client])))));

// ------------------------------------------------------------ 1. outbox ----
const queued = await one(
    `insert into public.notifications (user_id, title, body, link)
     values ($1, 'New proposal', 'A client sent a proposal.', '/marketplace-dashboard.html')
     returning id`, [client]);
const email = await one('select * from public.email_outbox where notification_id = $1', [queued.id]);
check('a notification queues exactly one email', !!email);
check('the relative link is made absolute',
    /^https:\/\/gahonsh-blip\.github\.io\/marketplace-dashboard\.html$/.test(email?.link || ''), email?.link);
check('a second row for the same notification is rejected',
    !!(await expectError(() => db.query(
        `insert into public.email_outbox (notification_id, user_id, to_email, subject, body)
         values ($1, $2, 'x@y.z', 's', 'b')`, [queued.id, client]))));

const claim = await one('select * from public.claim_email_batch(10) limit 1');
check('a claim marks the row sending with a time', claim?.status === 'sending' && !!claim?.claimed_at);
await db.query(`update public.email_outbox set claimed_at = now() - interval '11 minutes' where id = $1`, [email.id]);
const reclaimed = await one('select * from public.claim_email_batch(10) limit 1');
check('a stranded claim is reclaimed after ten minutes', reclaimed?.id === email.id && reclaimed?.attempts === 2);
await db.query('select public.settle_email($1, true, $2, null)', [email.id, 'resend_1']);
check('settle marks it sent', (await one('select status from public.email_outbox where id = $1', [email.id])).status === 'sent');
check('authenticated cannot read the outbox', !!(await expectError(() => as(client, () => db.query('select * from public.email_outbox')))));

// ------------------------------------------------------ 2. verification ----
const request = await as(freelancer, () => one(
    `insert into public.verification_requests (user_id, method, reference, note, status)
     values ($1, 'video_call', 'Call booked for Monday', 'Happy to show my work.', 'approved')
     returning *`, [freelancer]));
check('a member can request verification', !!request?.id);
check('the request always starts pending', request?.status === 'pending');

check('a member cannot request verification for someone else',
    !!(await expectError(() => as(other, () => db.query(
        `insert into public.verification_requests (user_id, method) values ($1, 'video_call')`, [freelancer])))));
check('one open request per member',
    !!(await expectError(() => as(freelancer, () => db.query(
        `insert into public.verification_requests (user_id, method) values ($1, 'portfolio_review')`, [freelancer])))));
check('a member cannot read another member\'s request',
    (await as(other, () => db.query('select * from public.verification_requests'))).rows.length === 0);

const selfDecide = await expectError(() => as(freelancer, () => db.query(
    'select public.decide_verification($1, true, null)', [request.id])));
check('a member cannot approve their own request', /Only an admin/i.test(selfDecide || ''), selfDecide);

const noNote = await expectError(() => as(admin, () => db.query(
    'select public.decide_verification($1, false, null)', [request.id])));
check('a rejection must say why', /Say why/i.test(noNote || ''), noNote);

await as(admin, () => db.query('select public.decide_verification($1, true, $2)', [request.id, 'Checked on a call']));
const decided = await one('select * from public.verification_requests where id = $1', [request.id]);
check('an admin can approve', decided?.status === 'approved');
check('the decision records who made it', decided?.decided_by === admin && !!decided?.decided_at);
check('approval flips the verified flag',
    (await one('select is_verified from public.profiles where id = $1', [freelancer])).is_verified === true);
check('the member is told about the decision',
    (await one(`select count(*)::int c from public.notifications where user_id = $1 and type = 'verification'`, [freelancer])).c === 1);
check('a decided request cannot be decided again',
    !!(await expectError(() => as(admin, () => db.query('select public.decide_verification($1, true, null)', [request.id])))));

const second = await as(freelancer, () => one(
    `insert into public.verification_requests (user_id, method) values ($1, 'client_reference') returning *`, [freelancer]));
check('a decided member may ask again', !!second?.id);
await as(freelancer, () => db.query('delete from public.verification_requests where id = $1', [second.id]));
check('a member can withdraw an open request',
    (await one('select count(*)::int c from public.verification_requests where id = $1', [second.id])).c === 0);
check('anon cannot read verification requests',
    !!(await expectError(() => db.exec('set role anon; select * from public.verification_requests'))));
await db.exec('reset role');

// --------------------------------------------------------- 3. timesheets ---
const logHours = (contractId, date, hours, actor = freelancer) => as(actor, () => one(
    `insert into public.contract_timesheets (contract_id, freelancer_id, work_date, hours, note)
     values ($1, $2, $3, $4, 'Built the dashboard') returning *`, [contractId, actor, date, hours]));

const today = new Date().toISOString().slice(0, 10);
const entry = await logHours(hourlyContract, today, 6.5);
check('the freelancer can log hours on an hourly contract', !!entry?.id);
check('a logged day starts submitted', entry?.status === 'submitted');
check('the freelancer id comes from the contract', entry?.freelancer_id === freelancer);

check('hours cannot be logged on a fixed-price contract',
    /only for hourly/i.test(await expectError(() => logHours(fixedContract, today, 3)) || ''));
check('the client cannot log hours',
    /Only the freelancer/i.test(await expectError(() => logHours(hourlyContract, today, 3, client)) || ''));
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
check('a future date is refused',
    /future/i.test(await expectError(() => logHours(hourlyContract, tomorrow, 2)) || ''));
check('a second entry for the same day is refused',
    !!(await expectError(() => logHours(hourlyContract, today, 2))));
check('more than 24 hours is refused',
    !!(await expectError(() => logHours(hourlyContract, '2026-11-01', 25))));

// RLS filters rather than throws: a member the policy does not match simply
// changes no rows. The check is on the state that results, which is what a
// caller actually experiences.
await as(freelancer, () => db.query(
    `update public.contract_timesheets set status = 'approved' where id = $1`, [entry.id]));
check('the freelancer cannot approve their own hours',
    (await one('select status from public.contract_timesheets where id = $1', [entry.id])).status === 'submitted');

await as(client, () => db.query(
    `update public.contract_timesheets set hours = 1 where id = $1`, [entry.id]));
check('the client cannot rewrite the hours',
    Number((await one('select hours from public.contract_timesheets where id = $1', [entry.id])).hours) === 6.5);

const approved = await as(client, () => one(
    `update public.contract_timesheets set status = 'approved' where id = $1 returning *`, [entry.id]));
check('the client can approve a day', approved?.status === 'approved');
check('the approval records who decided', approved?.reviewed_by === client && !!approved?.reviewed_at);
await as(freelancer, () => db.query('delete from public.contract_timesheets where id = $1', [entry.id]));
check('approved hours cannot be deleted by the freelancer',
    (await one('select count(*)::int c from public.contract_timesheets where id = $1', [entry.id])).c === 1);

const pending = await logHours(hourlyContract, '2026-11-02', 4);
await as(freelancer, () => db.query('delete from public.contract_timesheets where id = $1', [pending.id]));
check('a submitted day can be withdrawn',
    (await one('select count(*)::int c from public.contract_timesheets where id = $1', [pending.id])).c === 0);

const summary = await one(
    `select count(*) filter (where status = 'approved')::int days,
            sum(hours) filter (where status = 'approved')::numeric approved_hours
     from public.contract_timesheets where contract_id = $1`, [hourlyContract]);
check('approved hours are what the client signed off', summary.days === 1 && Number(summary.approved_hours) === 6.5);

// ------------------------------------------------------- 4. success score --
await db.query(`update public.contracts set status = 'completed' where id = $1`, [hourlyContract]);
await db.query(`update public.contracts set status = 'cancelled' where id = $1`, [fixedContract]);
await db.query(
    `insert into public.reviews (contract_id, reviewer_id, reviewee_id, rating, comment)
     values ($1, $2, $3, 5, 'Excellent work.')`, [hourlyContract, client, freelancer]);

const score = await one('select * from public.worker_ratings where reviewee_id = $1', [freelancer]);
check('the score view counts finished work', score?.completed_contracts === 1 && score?.cancelled_contracts === 1);
check('the completion rate is finished over finished plus cancelled', score?.completion_rate === 50, String(score?.completion_rate));
check('the score mixes completion and rating', score?.success_score === 70, String(score?.success_score));
check('a member with no history has no score',
    (await one('select success_score from public.worker_ratings where reviewee_id = $1', [other]))?.success_score == null);

// --------------------------------------- 4b. disputes and job reports -----
// A dispute records the reason and flips the contract; only an admin resolves
// it. A job report is a public write that only an admin reads.
const disputeContract = await makeContract('fixed', 900);
const shortReason = await expectError(() => as(freelancer, () => db.query(
    'select public.open_contract_dispute($1, $2)', [disputeContract, 'too short'])));
check('a dispute needs a reason of at least 20 characters',
    /at least 20/i.test(shortReason || ''), shortReason);

const strangerReason = await expectError(() => as(other, () => db.query(
    'select public.open_contract_dispute($1, $2)',
    [disputeContract, 'This is not my contract and I should not be able to open a case.'])));
check('a stranger cannot dispute another contract',
    /Only the client or the freelancer/i.test(strangerReason || ''), strangerReason);

const disputeId = (await as(freelancer, () => one(
    'select public.open_contract_dispute($1, $2) as id',
    [disputeContract, 'The delivered files do not match the agreed scope and one page is missing.']))).id;
check('a party can open a written dispute', !!disputeId);
check('the contract moves to disputed',
    (await one('select status from public.contracts where id = $1', [disputeContract])).status === 'disputed');

// A direct INSERT would create a case without flipping the contract, so the
// admin queue would show a dispute the contract does not know about and
// resolve_dispute() could never close it (it only moves a `disputed` row).
// The RPC is SECURITY DEFINER and needs no member grant.
const directContract = await makeContract('fixed', 500);
const directDispute = await expectError(() => as(client, () => db.query(
    'insert into public.disputes (contract_id, opened_by, reason) values ($1, $2, $3)',
    [directContract, client, 'Inserted directly, skipping the contract transition.'])));
check('a party cannot insert a dispute row directly',
    /permission denied|row-level security/i.test(directDispute || ''), directDispute || 'accepted');
check('one open case per contract',
    !!(await expectError(() => as(freelancer, () => db.query(
        'select public.open_contract_dispute($1, $2)',
        [disputeContract, 'A second complaint about the same contract is not a new case.'])))));
check('a member cannot resolve a dispute',
    /Only an admin/i.test(await expectError(() => as(client, () => db.query(
        'select public.resolve_dispute($1, $2, $3)',
        [disputeId, 'split', 'A reasonable split of the work.']))) || ''));

const noResolutionNote = await expectError(() => as(admin, () => db.query(
    'select public.resolve_dispute($1, $2, null)', [disputeId, 'split'])));
check('a resolution must carry a note', /resolution note/i.test(noResolutionNote || ''), noResolutionNote);

await as(admin, () => db.query(
    'select public.resolve_dispute($1, $2, $3)',
    [disputeId, 'split', 'Both sides supplied evidence; the work stops here.']));
const closed = await one('select * from public.disputes where id = $1', [disputeId]);
check('the admin outcome is stored',
    closed?.status === 'split' && closed?.resolved_by === admin && !!closed?.resolved_at);
check('a resolved dispute ends the contract as cancelled',
    (await one('select status from public.contracts where id = $1', [disputeContract])).status === 'cancelled');
check('a closed dispute cannot be resolved twice',
    !!(await expectError(() => as(admin, () => db.query(
        'select public.resolve_dispute($1, $2, $3)',
        [disputeId, 'split', 'Trying to resolve it again.'])))));
check('both parties are told about the outcome',
    (await one(`select count(*)::int c from public.notifications
                where type = 'dispute' and user_id in ($1, $2)`, [client, freelancer])).c >= 2);

const disputeJob = await one('select job_id from public.contracts where id = $1', [disputeContract]);
const anonReport = await expectError(() => db.exec(
    `set role anon; insert into public.job_reports (job_id, reason)
     values ('${disputeJob.job_id}', 'This project asks for an upfront payment before any work.')`));
check('a signed-out visitor can report a project', anonReport === null, anonReport || '');
await db.exec('reset role');
check('a member cannot read the report queue',
    (await as(freelancer, () => db.query('select * from public.job_reports'))).rows.length === 0);
const adminReports = await as(admin, () => db.query('select * from public.job_reports'));
check('an admin reads the report queue', adminReports.rows.length === 1);
const reportId = adminReports.rows[0].id;
await as(admin, () => db.query(
    `update public.job_reports set status = 'reviewed', reviewed_by = $2, reviewed_at = now() where id = $1`,
    [reportId, admin]));
check('an admin can record a report decision',
    (await one('select status from public.job_reports where id = $1', [reportId])).status === 'reviewed');
check('a member cannot change a report',
    await (async () => {
        await as(freelancer, () => db.query(
            `update public.job_reports set status = 'removed' where id = $1`, [reportId]));
        return (await one('select status from public.job_reports where id = $1', [reportId])).status === 'reviewed';
    })());

// ------------------------------------------- 4c. owner media library -------
// The owner console's media list is admin-only. A member must not be able to
// read it or write to it, and the URL/caption rules belong to the table so a
// direct REST call cannot store a javascript: URL or a giant caption.
const mediaUrl = 'https://example.test/media/owner-card.png';
const mediaId = (await as(admin, () => one(
    `insert into public.media_library (url, caption, created_by)
     values ($1, 'Owner card', $2) returning id`, [mediaUrl, admin]))).id;
check('an admin can add a media row', !!mediaId);
const mediaIdDefault = (await one(`
    select pg_get_expr(d.adbin, d.adrelid) as expression
    from pg_attrdef d
    join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = 'public.media_library'::regclass and a.attname = 'id'
`)).expression;
check('media library uses PostgreSQL core UUID generation',
    /gen_random_uuid\(\)/i.test(mediaIdDefault));
check('security posture snapshot table is created',
    !!(await one("select to_regclass('ops_private.security_audit_snapshots') as table_name")).table_name);
const postureAccess = await one(`
    select has_schema_privilege('anon', 'ops_private', 'USAGE') as anon_access,
           has_schema_privilege('authenticated', 'ops_private', 'USAGE') as member_access
`);
check('security posture schema is private to backend roles',
    !postureAccess.anon_access && !postureAccess.member_access);
check('a member cannot read the media library',
    (await as(freelancer, () => db.query('select * from public.media_library'))).rows.length === 0);
check('a member cannot add a media row',
    !!(await expectError(() => as(freelancer, () => db.query(
        `insert into public.media_library (url, caption, created_by)
         values ('https://example.test/member.png', 'Member image', $1)`, [freelancer])))));
check('an anonymous visitor cannot add a media row',
    !!(await expectError(() => asAnon(() => db.query(
        `insert into public.media_library (url, caption, created_by)
         values ('https://example.test/anon.png', 'Anon image', $1)`, [admin])))));
check('a javascript: media URL is refused',
    !!(await expectError(() => as(admin, () => db.query(
        `insert into public.media_library (url, caption, created_by)
         values ('javascript:alert(1)', 'Bad', $1)`, [admin])))));
check('a caption over 300 characters is refused',
    !!(await expectError(() => as(admin, () => db.query(
        `insert into public.media_library (url, caption, created_by)
         values ('https://example.test/long.png', $1, $2)`, ['x'.repeat(301), admin])))));
await as(freelancer, () => db.query('delete from public.media_library where id = $1', [mediaId]));
check('a member cannot delete a media row',
    (await one('select count(*)::int c from public.media_library where id = $1', [mediaId])).c === 1);
await as(admin, () => db.query('delete from public.media_library where id = $1', [mediaId]));
check('the admin can delete a media row',
    (await one('select count(*)::int c from public.media_library where id = $1', [mediaId])).c === 0);

// A page cached before the written case existed still calls the no-reason RPC.
// It must leave a case behind, or the contract can never be resolved.
const legacyContract = await makeContract('fixed', 700);
const legacyReturn = (await as(client, () => one(
    'select public.raise_contract_dispute($1) as id', [legacyContract]))).id;
check('the legacy no-reason call still disputes the contract',
    legacyReturn === legacyContract &&
    (await one('select status from public.contracts where id = $1', [legacyContract])).status === 'disputed');
check('the legacy call leaves a case an admin can resolve',
    (await one('select count(*)::int c from public.disputes where contract_id = $1', [legacyContract])).c === 1);

// ------------------------------------------- 4c. saved searches -------------
// A saved search is private, and the trigger on `jobs` is the alert. One
// notification per (member, job), never to the client who posted it.
const alertOwner = await member('Sana Iqbal', 'freelancer');
const alertOther = await member('Imran Das', 'freelancer');

const alert = await as(alertOwner, () => one(
    `insert into public.job_alerts (user_id, name, search_text, category, job_type, experience_level)
     values ($1, 'Excel builds', 'Excel', 'Excel Automation', 'fixed', 'intermediate')
     returning *`, [alertOwner]));
check('a member can save a search', !!alert?.id && alert.user_id === alertOwner);
check('a saved search is private to its owner',
    (await as(alertOther, () => db.query('select * from public.job_alerts'))).rows.length === 0);
check('a member cannot create a search for someone else',
    !!(await expectError(() => as(alertOther, () => db.query(
        `insert into public.job_alerts (user_id, name) values ($1, 'Not mine')`, [alertOwner])))));
check('a blank search name is refused',
    !!(await expectError(() => as(alertOwner, () => db.query(
        `insert into public.job_alerts (user_id, name) values ($1, '   ')`, [alertOwner])))));
await as(alertOther, () => db.query(`update public.job_alerts set name = 'stolen' where id = $1`, [alert.id]));
check('a member cannot edit another member\'s search',
    (await one('select name from public.job_alerts where id = $1', [alert.id])).name === 'Excel builds');
await as(alertOther, () => db.query('delete from public.job_alerts where id = $1', [alert.id]));
check('a member cannot delete another member\'s search',
    (await one('select count(*)::int c from public.job_alerts where id = $1', [alert.id])).c === 1);

const matchingJob = await as(client, () => one(
    `insert into public.jobs (client_id, title, description, category, job_type, experience_level, required_skills, status)
     values ($1, 'Excel automation for payroll',
             'Build an Excel workbook that imports payroll data and validates every row.',
             'Excel Automation', 'fixed', 'intermediate', array['Excel', 'VBA'], 'open')
     returning id`, [client]));
const alertsForJob = await db.query(
    `select user_id from public.notifications where type = 'job_alert' and link = $1`,
    ['job-details.html?id=' + matchingJob.id]);
check('a matching job notifies the saved search owner',
    alertsForJob.rows.length === 1 && alertsForJob.rows[0].user_id === alertOwner);
check('the client who posted the job is not notified',
    !alertsForJob.rows.some((row) => row.user_id === client));

// Two alerts for the same member must still produce one notification per job.
await as(alertOwner, () => db.query(
    `insert into public.job_alerts (user_id, name, category) values ($1, 'All Excel work', 'Excel Automation')`,
    [alertOwner]));
const secondMatch = await as(client, () => one(
    `insert into public.jobs (client_id, title, description, category, job_type, experience_level, status)
     values ($1, 'Excel dashboard refresh',
             'Refresh an Excel dashboard that summarises monthly sales by region.',
             'Excel Automation', 'fixed', 'intermediate', 'open')
     returning id`, [client]));
const secondCount = (await one(
    `select count(*)::int c from public.notifications where type = 'job_alert' and link = $1`,
    ['job-details.html?id=' + secondMatch.id])).c;
check('one notification per member per job even with two matching searches',
    secondCount === 1, String(secondCount));

// A paused search and a non-matching job write nothing.
await as(alertOwner, () => db.query(
    `update public.job_alerts set is_active = false where user_id = $1`, [alertOwner]));
const pausedMatch = await as(client, () => one(
    `insert into public.jobs (client_id, title, description, category, job_type, experience_level, status)
     values ($1, 'Excel invoice template', 'A reusable Excel invoice template with formulas.',
             'Excel Automation', 'fixed', 'intermediate', 'open')
     returning id`, [client]));
check('a paused search writes no alert',
    (await one(`select count(*)::int c from public.notifications where type = 'job_alert' and link = $1`,
        ['job-details.html?id=' + pausedMatch.id])).c === 0);

const nonMatching = await as(client, () => one(
    `insert into public.jobs (client_id, title, description, category, job_type, status)
     values ($1, 'Logo redesign', 'A new logo and a small brand sheet for the studio.',
             'PDF & Design', 'hourly', 'open')
     returning id`, [client]));
check('a non-matching job writes no alert',
    (await one(`select count(*)::int c from public.notifications where type = 'job_alert' and link = $1`,
        ['job-details.html?id=' + nonMatching.id])).c === 0);

// ------------------------------------------- 4d. support tickets ------------
// A thread is private to its member and the owner. Writes go through the RPCs,
// so a member cannot post as staff and cannot read someone else's thread.
const ticketOwner = await member('Neha Rao', 'freelancer');
const ticketStranger = await member('Vikram Sen', 'freelancer');

const ticketId = (await as(ticketOwner, () => one(
    `select public.open_support_ticket($1, $2, $3) as id`,
    ['Cannot upload my resume', 'Profile', 'The PDF upload fails with a network error every time.']))).id;
check('a member can open a support ticket', !!ticketId);
const firstMessage = await one(
    'select * from public.support_messages where ticket_id = $1', [ticketId]);
check('the opening message is stored with the ticket',
    firstMessage?.is_staff === false && firstMessage?.sender_id === ticketOwner);
check('a new ticket starts open',
    (await one('select status from public.support_tickets where id = $1', [ticketId])).status === 'open');
check('the owner is told about a new ticket',
    (await one(`select count(*)::int c from public.notifications
                where type = 'support' and user_id = $1`, [admin])).c >= 1);
check('another member cannot read the thread',
    (await as(ticketStranger, () => db.query('select * from public.support_tickets'))).rows.length === 0);
check('another member cannot reply',
    !!(await expectError(() => as(ticketStranger, () => db.query(
        'select public.reply_support_ticket($1, $2)',
        [ticketId, 'I am not part of this thread but I am replying anyway.'])))));
check('another member cannot close it',
    !!(await expectError(() => as(ticketStranger, () => db.query(
        'select public.close_support_ticket($1)', [ticketId])))));
check('a member cannot insert a ticket row directly',
    !!(await expectError(() => as(ticketStranger, () => db.query(
        `insert into public.support_tickets (user_id, subject) values ($1, 'Direct insert')`,
        [ticketStranger])))));
check('a subject shorter than five characters is refused',
    !!(await expectError(() => as(ticketOwner, () => db.query(
        `select public.open_support_ticket('Hi', 'General', 'This body is long enough to pass.')`)))));

const staffReply = (await as(admin, () => one(
    'select public.reply_support_ticket($1, $2) as id',
    [ticketId, 'Please try a smaller PDF; the limit is 25 MB. Tell me if it still fails.']))).id;
check('the owner can reply', !!staffReply);
check('the reply is marked as staff',
    (await one('select is_staff from public.support_messages where id = $1', [staffReply])).is_staff === true);
check('a staff reply moves the ticket to answered',
    (await one('select status from public.support_tickets where id = $1', [ticketId])).status === 'answered');
check('the member is told about the reply',
    (await one(`select count(*)::int c from public.notifications
                where type = 'support' and user_id = $1 and title like 'Support replied%'`, [ticketOwner])).c >= 1);

await as(ticketOwner, () => db.query(
    'select public.reply_support_ticket($1, $2)',
    [ticketId, 'The smaller file worked, thank you. One more question about the size limit.']));
check('a member reply reopens the ticket',
    (await one('select status from public.support_tickets where id = $1', [ticketId])).status === 'open');
check('a member reply is not marked as staff',
    (await one(`select is_staff from public.support_messages
                where ticket_id = $1 order by created_at desc limit 1`, [ticketId])).is_staff === false);

await as(ticketOwner, () => db.query('select public.close_support_ticket($1)', [ticketId]));
check('the member can close their own ticket',
    (await one('select status from public.support_tickets where id = $1', [ticketId])).status === 'closed');
check('a closed ticket refuses another reply',
    /closed/i.test(await expectError(() => as(ticketOwner, () => db.query(
        'select public.reply_support_ticket($1, $2)',
        [ticketId, 'One more thing after closing the thread.']))) || ''));

// ------------------------------------------- 4e. payment record -------------
// Record-only: the owner confirms a payment that happened outside the platform.
const paymentContract = await makeContract('fixed', 1200);
check('a member cannot record a payment',
    /Only the owner/i.test(await expectError(() => as(client, () => db.query(
        'select public.record_payment($1, $2, $3)',
        [paymentContract, 1200, 'upi']))) || ''));
check('the fee is 2% of the amount',
    Number((await one('select public.platform_fee(1000) as fee')).fee) === 20);
check('the fee rounds to paise',
    Number((await one('select public.platform_fee(999.99) as fee')).fee) === 20);

const paymentId = (await as(admin, () => one(
    'select public.record_payment($1, $2, $3, $4) as id',
    [paymentContract, 1000, 'upi', 'UPI-8891']))).id;
const payment = await one('select * from public.payment_transactions where id = $1', [paymentId]);
check('the ledger stores the fee and the net amount',
    Number(payment.platform_fee) === 20 && Number(payment.net_amount) === 980);
check('the parties come from the contract, not the caller',
    payment.client_id === client && payment.freelancer_id === freelancer);
check('the freelancer is told a payment was recorded',
    (await one(`select count(*)::int c from public.notifications
                where type = 'payment' and user_id = $1`, [freelancer])).c >= 1);
check('the client reads their own payment',
    (await as(client, () => db.query('select * from public.payment_transactions'))).rows.length === 1);
check('a stranger reads no payment',
    (await as(ticketStranger, () => db.query('select * from public.payment_transactions'))).rows.length === 0);
await db.exec('reset role');
await db.exec('set role anon');
const anonPayments = await expectError(() => db.query('select count(*) from public.payment_transactions'));
await db.exec('reset role');
check('a signed-out visitor cannot read payments',
    /permission denied/i.test(anonPayments || ''), anonPayments || '');
check('a cancelled contract cannot carry a payment',
    /active or completed/i.test(await expectError(() => as(admin, () => db.query(
        'select public.record_payment($1, $2, $3)',
        [legacyContract, 100, 'upi']))) || ''));
check('a zero amount is refused',
    /between 0 and/i.test(await expectError(() => as(admin, () => db.query(
        'select public.record_payment($1, $2, $3)',
        [paymentContract, 0, 'upi']))) || ''));
check('an unknown method is refused',
    /payment method/i.test(await expectError(() => as(admin, () => db.query(
        'select public.record_payment($1, $2, $3)',
        [paymentContract, 100, 'crypto']))) || ''));

// A webhook event is service-role only and idempotent.
await db.exec('set role service_role');
const eventNew = (await one(
    `select public.record_payment_event('razorpay', 'evt_1', 'payment.captured', '{"amount":1000}'::jsonb) as ok`)).ok;
const eventAgain = (await one(
    `select public.record_payment_event('razorpay', 'evt_1', 'payment.captured', '{"amount":1000}'::jsonb) as ok`)).ok;
await db.exec('reset role');
check('a new provider event is recorded once', eventNew === true && eventAgain === false);
check('a member cannot execute record_payment_event',
    /permission denied/i.test(await expectError(() => as(admin, () => db.query(
        `select public.record_payment_event('razorpay', 'evt_2', 'payment.captured')`))) || ''));
check('a member cannot read raw provider events',
    /permission denied/i.test(await expectError(() => as(admin, () => db.query(
        'select * from public.payment_events'))) || ''));

// ------------------------------------------- 4f. escrow ---------------------
// Escrow is funded only by a captured provider event, released only by the
// owner after a milestone is accepted, and refunded by the owner or a provider
// refund. A member can do none of it.
const escrowContract = await makeContract('fixed', 1500);
const escrowPayload = (contractId, amount, paymentId) => JSON.stringify({
    payload: { payment: { entity: { id: paymentId, amount, notes: { contract_id: contractId } } } }
});

await db.exec('set role service_role');
const escrowNew = (await one(
    `select public.record_payment_event('razorpay', 'evt_escrow_1', 'payment.captured', $1::jsonb) as ok`,
    [escrowPayload(escrowContract, 150000)])).ok;
const escrowAgain = (await one(
    `select public.record_payment_event('razorpay', 'evt_escrow_1', 'payment.captured', $1::jsonb) as ok`,
    [escrowPayload(escrowContract, 999999)])).ok;
await db.exec('reset role');
const funded = await one(
    'select escrow_state, escrow_amount from public.contracts where id = $1', [escrowContract]);
check('a captured payment funds escrow',
    escrowNew === true && funded.escrow_state === 'funded' && Number(funded.escrow_amount) === 1500);
check('a duplicate provider event cannot change the funded amount',
    escrowAgain === false && Number(funded.escrow_amount) === 1500);

const authorizedContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_auth_1', 'payment.authorized', $1::jsonb)`,
    [escrowPayload(authorizedContract, 100000)]);
await db.exec('reset role');
check('an authorization alone does not fund escrow',
    (await one('select escrow_state from public.contracts where id = $1', [authorizedContract])).escrow_state === 'none');

check('a member cannot release escrow',
    /Only the owner/i.test(await expectError(() => as(client, () => db.query(
        'select public.release_escrow($1, $2)',
        [escrowContract, 'Release the held funds now.']))) || ''));
check('escrow release needs an accepted milestone',
    /milestone/i.test(await expectError(() => as(admin, () => db.query(
        'select public.release_escrow($1, $2)',
        [escrowContract, 'Release the held funds now.']))) || ''));

// The client signs off a delivered milestone; only then may the owner release.
const escrowMilestone = await as(freelancer, () => one(
    `insert into public.contract_milestones (contract_id, title, amount, created_by)
     values ($1, 'Final delivery', 1500, $2) returning id`, [escrowContract, freelancer]));
await as(freelancer, () => db.query(
    `update public.contract_milestones set status = 'delivered' where id = $1`, [escrowMilestone.id]));
await as(client, () => db.query(
    `update public.contract_milestones set status = 'accepted' where id = $1`, [escrowMilestone.id]));
check('escrow release needs a written reason',
    /10 characters/i.test(await expectError(() => as(admin, () => db.query(
        'select public.release_escrow($1, $2)',
        [escrowContract, 'done']))) || ''));
await as(admin, () => db.query(
    'select public.release_escrow($1, $2)',
    [escrowContract, 'Client accepted the final milestone; releasing the held funds.']));
check('the owner releases a funded escrow after a milestone is accepted',
    (await one('select escrow_state from public.contracts where id = $1', [escrowContract])).escrow_state === 'released');
check('a released escrow cannot be released again',
    /Only a funded escrow/i.test(await expectError(() => as(admin, () => db.query(
        'select public.release_escrow($1, $2)',
        [escrowContract, 'Trying to release the same escrow a second time.']))) || ''));

const refundContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_refund_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(refundContract, 100000)]);
await db.exec('reset role');
check('a member cannot refund escrow',
    /Only the owner/i.test(await expectError(() => as(client, () => db.query(
        'select public.refund_escrow($1, $2)',
        [refundContract, 'Give the client the money back.']))) || ''));
check('escrow refund needs a written reason',
    /10 characters/i.test(await expectError(() => as(admin, () => db.query(
        'select public.refund_escrow($1, $2)', [refundContract, 'no']))) || ''));
await as(admin, () => db.query(
    'select public.refund_escrow($1, $2)',
    [refundContract, 'Client asked for a refund in writing before work started.']));
check('the owner refunds a funded escrow',
    (await one('select escrow_state from public.contracts where id = $1', [refundContract])).escrow_state === 'refunded');

const providerRefundContract = await makeContract('fixed', 1000);
const refundPayload = (contractId, amount, status, paymentId) => JSON.stringify({
    payload: { refund: { entity: {
        amount, status, payment_id: paymentId, notes: { contract_id: contractId }
    } } }
});
const transferPayload = (contractId, amount, status) => JSON.stringify({
    payload: { transfer: { entity: { amount, status, notes: { contract_id: contractId } } } }
});
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_pr_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(providerRefundContract, 100000)]);
await one(
    `select public.record_payment_event('razorpay', 'evt_pr_created', 'refund.created', $1::jsonb)`,
    [refundPayload(providerRefundContract, 100000, 'pending')]);
await one(
    `select public.record_payment_event('razorpay', 'evt_pr_failed', 'refund.failed', $1::jsonb)`,
    [refundPayload(providerRefundContract, 100000, 'failed')]);
await db.exec('reset role');
check('a pending or failed refund does not move escrow',
    (await one('select escrow_state from public.contracts where id = $1', [providerRefundContract])).escrow_state === 'funded');
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_pr_processed', 'refund.processed', $1::jsonb)`,
    [refundPayload(providerRefundContract, 100000, 'processed')]);
await db.exec('reset role');
check('a processed provider refund moves a funded escrow to refunded',
    (await one('select escrow_state from public.contracts where id = $1', [providerRefundContract])).escrow_state === 'refunded');

// A duplicate capture refunded by the provider must not mark the original
// escrow refunded.
const duplicateRefundContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_dup_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(duplicateRefundContract, 100000, 'pay_original_1')]);
await one(
    `select public.record_payment_event('razorpay', 'evt_dup_refund', 'refund.processed', $1::jsonb)`,
    [refundPayload(duplicateRefundContract, 100000, 'processed', 'pay_duplicate_1')]);
await db.exec('reset role');
check('a refund for a duplicate payment leaves the original escrow funded',
    (await one('select escrow_state from public.contracts where id = $1', [duplicateRefundContract])).escrow_state === 'funded');
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_dup_refund_original', 'refund.processed', $1::jsonb)`,
    [refundPayload(duplicateRefundContract, 100000, 'processed', 'pay_original_1')]);
await db.exec('reset role');
check('a refund for the funding payment still refunds the escrow',
    (await one('select escrow_state from public.contracts where id = $1', [duplicateRefundContract])).escrow_state === 'refunded');

const partialRefundContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_partial_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(partialRefundContract, 100000)]);
await one(
    `select public.record_payment_event('razorpay', 'evt_partial_refund', 'refund.processed', $1::jsonb)`,
    [refundPayload(partialRefundContract, 40000, 'processed')]);
await db.exec('reset role');
check('a partial refund leaves the escrow funded',
    (await one('select escrow_state from public.contracts where id = $1', [partialRefundContract])).escrow_state === 'funded');

const mismatchContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_mismatch', 'payment.captured', $1::jsonb)`,
    [escrowPayload(mismatchContract, 90000)]);
await db.exec('reset role');
check('a captured amount that differs from the agreed amount does not fund',
    (await one('select escrow_state from public.contracts where id = $1', [mismatchContract])).escrow_state === 'none');

const transferContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_tr_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(transferContract, 100000)]);
await one(
    `select public.record_payment_event('razorpay', 'evt_tr_failed', 'transfer.failed', $1::jsonb)`,
    [transferPayload(transferContract, 98000, 'failed')]);
await db.exec('reset role');
check('a failed transfer does not release escrow',
    (await one('select escrow_state from public.contracts where id = $1', [transferContract])).escrow_state === 'funded');
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_tr_processed', 'transfer.processed', $1::jsonb)`,
    [transferPayload(transferContract, 98000, 'processed')]);
await db.exec('reset role');
check('a processed transfer releases escrow',
    (await one('select escrow_state from public.contracts where id = $1', [transferContract])).escrow_state === 'released');

// A release is an approval, not a payout. The portal used to read `released`
// as "paid"; these cases pin the separate payout proof and the reconciliation
// queue that reports a release with no confirmed transfer.
async function acceptMilestone(contractId, title, amount) {
    const milestone = await as(freelancer, () => one(
        `insert into public.contract_milestones (contract_id, title, amount, created_by)
         values ($1, $2, $3, $4) returning id`, [contractId, title, amount, freelancer]));
    await as(freelancer, () => db.query(
        `update public.contract_milestones set status = 'delivered' where id = $1`, [milestone.id]));
    await as(client, () => db.query(
        `update public.contract_milestones set status = 'accepted' where id = $1`, [milestone.id]));
}

const payoutContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_pp_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(payoutContract, 100000)]);
await db.exec('reset role');
await acceptMilestone(payoutContract, 'Final delivery', 1000);
await as(admin, () => db.query(
    'select public.release_escrow($1, $2)',
    [payoutContract, 'Client accepted delivery; release the held amount.']));
const releasedPayout = await one(
    'select escrow_state, payout_state, payout_amount, payout_fee from public.contracts where id = $1',
    [payoutContract]);
check('a release records a pending payout, not a paid one',
    releasedPayout.escrow_state === 'released'
    && releasedPayout.payout_state === 'pending'
    && Number(releasedPayout.payout_amount) === 980
    && Number(releasedPayout.payout_fee) === 20);

await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_pp_paid', 'transfer.processed', $1::jsonb)`,
    [transferPayload(payoutContract, 98000, 'processed')]);
await db.exec('reset role');
const paidPayout = await one(
    'select payout_state, payout_reference, payout_confirmed_at from public.contracts where id = $1',
    [payoutContract]);
check('a processed transfer records the payout reference',
    paidPayout.payout_state === 'paid'
    && !!paidPayout.payout_reference
    && !!paidPayout.payout_confirmed_at);

await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_pp_refund', 'refund.processed', $1::jsonb)`,
    [refundPayload(payoutContract, 100000, 'processed')]);
await db.exec('reset role');
const refundedPayout = await one(
    'select escrow_state, payout_state from public.contracts where id = $1',
    [payoutContract]);
check('a refund after a confirmed payout marks refunded and keeps paid visible',
    refundedPayout.escrow_state === 'refunded'
    && refundedPayout.payout_state === 'paid');

// A transfer that lands after a refund must be recorded, not overwrite the
// refund back to released.
const refundThenPayoutContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_rp_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(refundThenPayoutContract, 100000)]);
await one(
    `select public.record_payment_event('razorpay', 'evt_rp_refund', 'refund.processed', $1::jsonb)`,
    [refundPayload(refundThenPayoutContract, 100000, 'processed')]);
await one(
    `select public.record_payment_event('razorpay', 'evt_rp_transfer', 'transfer.processed', $1::jsonb)`,
    [transferPayload(refundThenPayoutContract, 98000, 'processed')]);
await db.exec('reset role');
const refundThenPayout = await one(
    'select escrow_state, payout_state from public.contracts where id = $1',
    [refundThenPayoutContract]);
check('a transfer after a refund records the payout and keeps refunded',
    refundThenPayout.escrow_state === 'refunded'
    && refundThenPayout.payout_state === 'paid');

// A late failed transfer must not downgrade a confirmed payout.
const lateFailedPayoutContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_lf_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(lateFailedPayoutContract, 100000)]);
await one(
    `select public.record_payment_event('razorpay', 'evt_lf_paid', 'transfer.processed', $1::jsonb)`,
    [transferPayload(lateFailedPayoutContract, 98000, 'processed')]);
await one(
    `select public.record_payment_event('razorpay', 'evt_lf_failed', 'transfer.failed', $1::jsonb)`,
    [transferPayload(lateFailedPayoutContract, 98000, 'failed')]);
await db.exec('reset role');
check('a late failed transfer keeps a confirmed payout paid',
    (await one('select payout_state from public.contracts where id = $1', [lateFailedPayoutContract])).payout_state === 'paid');

const failedPayoutContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_pf_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(failedPayoutContract, 100000)]);
await db.exec('reset role');
await acceptMilestone(failedPayoutContract, 'Final delivery', 1000);
await as(admin, () => db.query(
    'select public.release_escrow($1, $2)',
    [failedPayoutContract, 'Client accepted delivery; release the held amount.']));
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_pf_failed', 'transfer.failed', $1::jsonb)`,
    [transferPayload(failedPayoutContract, 98000, 'failed')]);
await db.exec('reset role');
const failedPayout = await one(
    'select escrow_state, payout_state from public.contracts where id = $1', [failedPayoutContract]);
check('a failed transfer marks the payout failed without hiding the release',
    failedPayout.escrow_state === 'released' && failedPayout.payout_state === 'failed');

const manualPayoutContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_mp_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(manualPayoutContract, 100000)]);
await db.exec('reset role');
await acceptMilestone(manualPayoutContract, 'Final delivery', 1000);
await as(admin, () => db.query(
    'select public.release_escrow($1, $2)',
    [manualPayoutContract, 'Client accepted delivery; release the held amount.']));
check('a member cannot confirm a payout',
    /Only the owner/i.test(await expectError(() => as(freelancer, () => db.query(
        'select public.confirm_payout($1, $2, $3)',
        [manualPayoutContract, 'NEFT-1', 'I paid this to myself.']))) || ''));
await as(admin, () => db.query(
    'select public.confirm_payout($1, $2, $3)',
    [manualPayoutContract, 'NEFT-7788', 'Paid by NEFT on 5 December 2026; bank reference NEFT-7788.']));
const manualPayout = await one(
    'select payout_state, payout_reference from public.contracts where id = $1', [manualPayoutContract]);
check('the owner records a manual payout with a reference',
    manualPayout.payout_state === 'paid' && manualPayout.payout_reference === 'NEFT-7788');

const legacyPayoutContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_lp_fund', 'payment.captured', $1::jsonb)`,
    [escrowPayload(legacyPayoutContract, 100000)]);
await db.exec('reset role');
await acceptMilestone(legacyPayoutContract, 'Final delivery', 1000);
await as(admin, () => db.query(
    'select public.release_escrow($1, $2)',
    [legacyPayoutContract, 'Client accepted delivery; release the held amount.']));
await db.exec('set role service_role');
await db.query(
    `update public.contracts set payout_state = 'none' where id = $1`,
    [legacyPayoutContract]);
await db.exec('reset role');
await as(admin, () => db.query(
    'select public.confirm_payout($1, $2, $3)',
    [legacyPayoutContract, 'NEFT-LEGACY', 'Payout for a contract released before the payout proof migration.']));
check('a contract released before the migration can record its payout',
    (await one('select payout_state, payout_reference from public.contracts where id = $1',
        [legacyPayoutContract])).payout_state === 'paid');

const fallbackContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
const fallbackReservation = (await one(
    'select public.reserve_payment_order($1, $2, $3) as id', [fallbackContract, 1000, 'INR'])).id;
await db.query(
    `update public.payment_orders set provider_order_id = 'order_fallback_1' where id = $1`,
    [fallbackReservation]);
await one(
    `select public.record_payment_event('razorpay', 'evt_fallback', 'payment.captured', $1::jsonb)`,
    [JSON.stringify({ payload: { payment: { entity: { amount: 100000, order_id: 'order_fallback_1', currency: 'INR' } } } })]);
await db.exec('reset role');
check('a capture without notes funds through the order reservation',
    (await one('select escrow_state from public.contracts where id = $1', [fallbackContract])).escrow_state === 'funded');

const refundNoNotesContract = await makeContract('fixed', 1000);
const refundPaymentId = 'pay_refund_no_notes_1';
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_rn_fund', 'payment.captured', $1::jsonb)`,
    [JSON.stringify({ payload: { payment: { entity: {
        id: refundPaymentId, amount: 100000, currency: 'INR',
        notes: { contract_id: refundNoNotesContract }
    } } } })]);
await one(
    `select public.record_payment_event('razorpay', 'evt_rn_refund', 'refund.processed', $1::jsonb)`,
    [JSON.stringify({ payload: { refund: { entity: {
        payment_id: refundPaymentId, amount: 100000, status: 'processed'
    } } } })]);
await db.exec('reset role');
check('a refund without notes resolves the contract from the captured payment',
    (await one('select escrow_state from public.contracts where id = $1',
        [refundNoNotesContract])).escrow_state === 'refunded');

const currencyContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_currency', 'payment.captured', $1::jsonb)`,
    [JSON.stringify({ payload: { payment: { entity: { amount: 100000, currency: 'USD', notes: { contract_id: currencyContract } } } } })]);
await db.exec('reset role');
check('a non-INR capture does not fund escrow',
    (await one('select escrow_state from public.contracts where id = $1', [currencyContract])).escrow_state === 'none');

check('a member cannot read the payment issue queue',
    /Only the owner/i.test(await expectError(() => as(freelancer, () => db.query(
        'select * from public.admin_payment_issues()'))) || ''));
const issues = await as(admin, () => db.query('select * from public.admin_payment_issues()'));
check('the payment issue queue reports a failed payout',
    issues.rows.some((r) => r.contract_id === failedPayoutContract && /failed payout/i.test(r.issue)));
check('the payment issue queue reports a release without payout proof',
    issues.rows.some((r) => r.contract_id === failedPayoutContract
        && (r.payout_state === 'failed' || r.payout_state === 'pending')));

// ------------------------------- 4f-2. checkout reservations ----------------
// The order function must be able to reserve exactly one open checkout per
// contract. The partial unique index makes it atomic, so two concurrent calls
// cannot both create an order and let the client pay twice.
check('a browser role cannot reserve a payment order',
    (await one(`select has_function_privilege('anon',
        'public.reserve_payment_order(uuid, numeric, text)', 'execute') ok`)).ok === false
    && (await one(`select has_function_privilege('authenticated',
        'public.reserve_payment_order(uuid, numeric, text)', 'execute') ok`)).ok === false);
check('a browser role cannot read payment orders',
    (await one(`select has_table_privilege('anon', 'public.payment_orders', 'select') ok`)).ok === false
    && (await one(`select has_table_privilege('authenticated', 'public.payment_orders', 'select') ok`)).ok === false);

const orderContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
const firstReservation = (await one(
    'select public.reserve_payment_order($1, $2, $3) as id',
    [orderContract, 1000, 'INR'])).id;
const secondReservation = (await one(
    'select public.reserve_payment_order($1, $2, $3) as id',
    [orderContract, 1000, 'INR'])).id;
await db.exec('reset role');
check('the first checkout reservation succeeds', !!firstReservation);
check('a concurrent second reservation is refused atomically', secondReservation === null);

await db.exec('set role service_role');
await db.query(
    `update public.payment_orders
        set created_at = timezone('utc', now()) - interval '31 minutes'
      where id = $1`, [firstReservation]);
const retryReservation = (await one(
    'select public.reserve_payment_order($1, $2, $3) as id',
    [orderContract, 1000, 'INR'])).id;
await db.exec('reset role');
check('an abandoned reservation expires after 30 minutes',
    !!retryReservation && retryReservation !== firstReservation
    && (await one('select status from public.payment_orders where id = $1', [firstReservation])).status === 'expired');

await db.exec('set role service_role');
await one(
    `select public.record_payment_event('razorpay', 'evt_order_paid', 'payment.captured', $1::jsonb)`,
    [escrowPayload(orderContract, 100000)]);
await db.exec('reset role');
check('a captured payment closes the checkout reservation',
    (await one('select status from public.payment_orders where id = $1', [retryReservation])).status === 'paid');

const failedCheckoutContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
const failedReservation = (await one(
    'select public.reserve_payment_order($1, $2, $3) as id',
    [failedCheckoutContract, 1000, 'INR'])).id;
await db.query(
    `update public.payment_orders set provider_order_id = 'order_failed_1' where id = $1`,
    [failedReservation]);
await one(
    `select public.record_payment_event('razorpay', 'evt_failed_checkout', 'payment.failed', $1::jsonb)`,
    [JSON.stringify({ payload: { payment: { entity: {
        id: 'pay_failed_1', order_id: 'order_failed_1', amount: 100000, currency: 'INR'
    } } } })]);
const retryAfterFailure = (await one(
    'select public.reserve_payment_order($1, $2, $3) as id',
    [failedCheckoutContract, 1000, 'INR'])).id;
await db.exec('reset role');
check('a failed checkout frees the reservation for an immediate retry',
    (await one('select status from public.payment_orders where id = $1', [failedReservation])).status === 'cancelled'
    && !!retryAfterFailure && retryAfterFailure !== failedReservation);
check('a failed checkout does not fund escrow',
    (await one('select escrow_state from public.contracts where id = $1', [failedCheckoutContract])).escrow_state === 'none');

// A late capture of the cancelled order must mark that order paid, not the
// replacement reservation that is open by then.
await db.exec('set role service_role');
await db.query(
    `update public.payment_orders set provider_order_id = 'order_retry_1' where id = $1`,
    [retryAfterFailure]);
await one(
    `select public.record_payment_event('razorpay', 'evt_late_capture', 'payment.captured', $1::jsonb)`,
    [JSON.stringify({ payload: { payment: { entity: {
        id: 'pay_late_1', order_id: 'order_failed_1', amount: 100000, currency: 'INR'
    } } } })]);
await db.exec('reset role');
check('a late capture marks the captured order, not the open retry',
    (await one('select status from public.payment_orders where id = $1', [failedReservation])).status === 'paid'
    && (await one('select status from public.payment_orders where id = $1', [retryAfterFailure])).status === 'open'
    && (await one('select escrow_state from public.contracts where id = $1', [failedCheckoutContract])).escrow_state === 'funded');

// If the order function could not persist the provider id, a capture with the
// order id still recovers that one unlinked open reservation.
const unlinkedContract = await makeContract('fixed', 1000);
await db.exec('set role service_role');
const unlinkedReservation = (await one(
    'select public.reserve_payment_order($1, $2, $3) as id',
    [unlinkedContract, 1000, 'INR'])).id;
await one(
    `select public.record_payment_event('razorpay', 'evt_unlinked_capture', 'payment.captured', $1::jsonb)`,
    [JSON.stringify({ payload: { payment: { entity: {
        id: 'pay_unlinked_1', order_id: 'order_unlinked_1', amount: 100000, currency: 'INR',
        notes: { contract_id: unlinkedContract }
    } } } })]);
await db.exec('reset role');
check('a capture recovers the one unlinked open reservation',
    (await one('select status from public.payment_orders where id = $1', [unlinkedReservation])).status === 'paid'
    && (await one('select escrow_state from public.contracts where id = $1', [unlinkedContract])).escrow_state === 'funded');

// ------------------------------------------- 4g. payout accounts ------------
check('a member cannot set a payout account',
    /Only the owner/i.test(await expectError(() => as(freelancer, () => db.query(
        'select public.set_payout_account($1, $2, $3, $4)',
        [freelancer, 'razorpay', 'acc_self', 'active']))) || ''));
check('a payout account belongs to a freelancer',
    /belongs to a freelancer/i.test(await expectError(() => as(admin, () => db.query(
        'select public.set_payout_account($1, $2, $3, $4)',
        [client, 'razorpay', 'acc_client', 'active']))) || ''));
const payoutId = (await as(admin, () => one(
    'select public.set_payout_account($1, $2, $3, $4) as id',
    [freelancer, 'razorpay', 'acc_test_123', 'pending']))).id;
check('the owner links a payout account',
    !!payoutId && (await one('select status from public.payout_accounts where id = $1', [payoutId])).status === 'pending');
check('the freelancer reads their own payout account',
    (await as(freelancer, () => db.query('select * from public.payout_accounts'))).rows.length === 1);
check('a stranger reads no payout account',
    (await as(ticketStranger, () => db.query('select * from public.payout_accounts'))).rows.length === 0);
await as(admin, () => db.query(
    'select public.set_payout_account($1, $2, $3, $4)',
    [freelancer, 'razorpay', 'acc_test_123', 'active']));
check('re-linking the same account updates its status',
    (await one('select status from public.payout_accounts where freelancer_id = $1', [freelancer])).status === 'active');
await db.exec('set role anon');
const anonPayouts = await expectError(() => db.query('select count(*) from public.payout_accounts'));
await db.exec('reset role');
check('a signed-out visitor cannot read payout accounts',
    /permission denied/i.test(anonPayouts || ''), anonPayouts || '');

// ------------------------------------------- 5. drift repair (live project) --
// The live project (evdpmombgymthzqegqwr) had lost `profiles.email` and
// `profiles.phone_number`, so the admin RPCs and profile immutability trigger
// could not be created. Recreate the missing columns, admin RPCs and trigger
// from the committed schema, then assert their guards and grants.
await db.exec('reset role');
await db.exec(`
  drop trigger if exists trg_protect_profile_fields on public.profiles;
  drop function if exists public.protect_profile_immutable_fields() cascade;
  drop function if exists public.admin_profiles();
  drop function if exists public.admin_overview();
  alter table public.profiles drop column if exists email;
  alter table public.profiles drop column if exists phone_number;
  alter table public.disputes drop column if exists resolved_by;
  alter table public.disputes drop column if exists updated_at;
  alter table public.job_reports drop column if exists reviewed_by;
  alter table public.job_reports drop column if exists reviewed_at;
  alter table public.job_reports drop column if exists updated_at;
`);
const drifted = await one(`select count(*)::int n from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name in ('email', 'phone_number')`);
check('the fixture really dropped the private columns', drifted.n === 0, String(drifted.n));

const replayError = await expectError(() => db.exec(SCHEMA_SQL));
check('the committed schema re-runs on a drifted project without error',
    replayError === null, replayError || '');
check('admin_profiles() is recreated after the profile columns return',
    (await one(`select to_regprocedure('public.admin_profiles()') is not null ok`)).ok === true);
check('admin_overview() is recreated after the profile columns return',
    (await one(`select to_regprocedure('public.admin_overview()') is not null ok`)).ok === true);
for (const functionName of ['admin_profiles', 'admin_overview']) {
    const definition = SCHEMA_SQL.slice(
        SCHEMA_SQL.indexOf(`CREATE OR REPLACE FUNCTION public.${functionName}()`),
        SCHEMA_SQL.indexOf(`REVOKE ALL ON FUNCTION public.${functionName}()`)
    );
    check(`canonical ${functionName} function is explicitly admin-gated`,
        definition.includes('public.is_admin()') && definition.includes('SET search_path = public, pg_temp'));
}

const restored = await one(`select count(*)::int n from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name in ('email', 'phone_number')`);
check('the schema restores profiles.email and phone_number', restored.n === 2, String(restored.n));

const restoredDispute = await one(`select count(*)::int n from information_schema.columns
    where table_schema = 'public' and table_name = 'disputes'
      and column_name in ('resolved_by', 'updated_at')`);
check('the schema restores the dispute repair columns', restoredDispute.n === 2, String(restoredDispute.n));
const restoredReports = await one(`select count(*)::int n from information_schema.columns
    where table_schema = 'public' and table_name = 'job_reports'
      and column_name in ('reviewed_by', 'reviewed_at', 'updated_at')`);
check('the schema restores the report repair columns', restoredReports.n === 3, String(restoredReports.n));
const immutability = await one(`select count(*)::int n from pg_trigger
    where tgrelid = 'public.profiles'::regclass and tgname = 'trg_protect_profile_fields'`);
check('the profile immutability trigger is attached again', immutability.n === 1, String(immutability.n));

// --------------------------------------- 6. security advisor hygiene -------
// Supabase's Advisor flags three shapes this schema has on purpose: views that
// run with the owner's privileges, SECURITY DEFINER functions, and functions
// callable by anon. Each answer below is a check rather than a comment, so a
// future edit cannot quietly widen the surface.
const unpinned = await db.query(`select p.proname from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c
                      where c like 'search_path=%')`);
check('every SECURITY DEFINER function pins search_path',
    unpinned.rows.length === 0, unpinned.rows.map((r) => r.proname).join(','));

const invoker = await one(`select coalesce(array_to_string(c.reloptions, ','), '') opts
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'public_profiles'`);
check('public_profiles runs as the caller so RLS applies',
    /security_invoker=(on|true)/.test(invoker.opts), invoker.opts);

check('public_profiles exposes the portfolio link',
    (await one(`select count(*)::int c from information_schema.columns
                where table_schema = 'public' and table_name = 'public_profiles'
                  and column_name = 'portfolio_url'`)).c === 1);
const badPortfolio = await expectError(() => db.query(
    `update public.profiles set portfolio_url = 'javascript:alert(1)' where id = $1`, [client]));
check('a javascript: portfolio link is refused by the database',
    /portfolio_url_safe|violates check constraint/i.test(badPortfolio || ''), badPortfolio || '');

for (const functionName of ['admin_profiles', 'admin_overview']) {
    const definition = await one(
        `select pg_get_functiondef(${`'public.${functionName}()'`}::regprocedure) def`
    );
    check(`${functionName}() is admin-gated and pins search_path`,
        definition.def.includes('public.is_admin()')
            && /SET search_path/i.test(definition.def));
    const anonCan = await one(
        `select has_function_privilege('anon', ${`'public.${functionName}()'`}, 'execute') ok`
    );
    const authCan = await one(
        `select has_function_privilege('authenticated', ${`'public.${functionName}()'`}, 'execute') ok`
    );
    check(`anon cannot execute ${functionName}()`, anonCan.ok === false);
    check(`authenticated can execute ${functionName}()`, authCan.ok === true);
}

for (const fn of [
    'public.provision_admin_user(uuid)',
    'public.notify_user(uuid, text, text, text, text)',
    'public.handle_new_user()',
    'public.decide_verification(uuid, boolean, text)',
    'public.complete_contract(uuid)',
    'public.set_proposal_status(uuid, public.proposal_status)',
    'public.open_contract_dispute(uuid, text)',
    'public.resolve_dispute(uuid, text, text)',
    'public.raise_contract_dispute(uuid)',
]) {
    const can = await one(`select has_function_privilege('anon', $1, 'execute') ok`, [fn]);
    check(`anon cannot execute ${fn}`, can.ok === false);
}

// A definer function that promotes a user to admin must never be reachable
// from a signed-in browser. The P0 migration once granted every definer
// function to `authenticated`, which made this a self-service escalation.
for (const fn of [
    'public.provision_admin_user(uuid)',
    'public.notify_user(uuid, text, text, text, text)',
    'public.claim_email_batch(integer)',
    'public.settle_email(uuid, boolean, text, text)',
]) {
    const can = await one(`select has_function_privilege('authenticated', $1, 'execute') ok`, [fn]);
    check(`a signed-in member cannot execute ${fn}`, can.ok === false);
}

for (const fn of [
    'public.get_worker_record(uuid)',
    'public.get_client_record(uuid)',
    'public.can_access_job_files(text)',
]) {
    const can = await one(`select has_function_privilege('anon', $1, 'execute') ok`, [fn]);
    check(`anon can execute ${fn}`, can.ok === true);
}
const anonAdminHelper = await one(`select has_function_privilege('anon', 'public.is_admin()', 'execute') ok`);
check('anon cannot execute the admin-only is_admin helper', anonAdminHelper.ok === false);

// The list is what the client calls through `.rpc(...)`; a grant that goes
// missing here is a button that fails in the browser with a 404.
for (const fn of [
    'public.accept_proposal_and_create_contract(uuid)',
    'public.cancel_contract(uuid)',
    'public.complete_contract(uuid)',
    'public.decide_verification(uuid, boolean, text)',
    'public.get_client_record(uuid)',
    'public.get_my_record()',
    'public.get_worker_record(uuid)',
    'public.admin_profiles()',
    'public.admin_overview()',
    'public.raise_contract_dispute(uuid)',
    'public.open_contract_dispute(uuid, text)',
    'public.resolve_dispute(uuid, text, text)',
    'public.set_proposal_status(uuid, public.proposal_status)',
]) {
    const can = await one(`select has_function_privilege('authenticated', $1, 'execute') ok`, [fn]);
    check(`a signed-in member can execute ${fn}`, can.ok === true);
}

const viewer = await member('Viewer Rao');
const boss = await member('Boss Rao', 'admin');
await as(viewer, async () => {
    const adminRows = await db.query('select * from public.admin_profiles()');
    check('a non-admin sees no rows in admin_profiles()', adminRows.rows.length === 0, String(adminRows.rows.length));
    const deniedOverview = await expectError(() => db.query('select public.admin_overview()'));
    check('a non-admin cannot read the admin overview', /owner-only|Only an admin/i.test(deniedOverview || ''), deniedOverview || '');
    const rows = await db.query('select full_name from public.public_profiles');
    check('a signed-in member still reads the public directory through the view', rows.rows.length > 0);
    const denied = await expectError(() => db.query('select email from public.profiles limit 1'));
    check('a signed-in member cannot read another email from the table', denied !== null);
});
await as(boss, async () => {
    const adminRows = await db.query('select * from public.admin_profiles()');
    check('an admin can read the directory including email',
        adminRows.rows.length > 0 && adminRows.rows.every((row) => typeof row.email === 'string'),
        String(adminRows.rows.length));
    const overview = await db.query('select public.admin_overview() as data');
    check('an admin can read the overview', !!overview.rows[0]?.data);
});
await db.exec('reset role');

// ------------------------------------------ 7. performance advisor --------
// The same Advisor run reports unindexed foreign keys, duplicate indexes and
// row policies that re-evaluate auth.uid() for every row. Each is a one-line
// rule here so the next migration cannot reintroduce it.
const unindexed = await db.query(`select c.conrelid::regclass::text tbl, a.attname col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and not exists (select 1 from pg_index i
                      where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
    order by 1, 2`);
check('every foreign key has a leading-column index', unindexed.rows.length === 0,
    unindexed.rows.map((r) => `${r.tbl}.${r.col}`).join(','));

const dupIndexes = await db.query(`select indrelid::regclass::text tbl,
        array_to_string(array_agg(indexrelid::regclass::text), ' | ') idxs
    from pg_index
    where indrelid in (select oid from pg_class
                       where relnamespace = 'public'::regnamespace and relkind = 'r')
    group by indrelid, indkey, indpred, indexprs, indisunique
    having count(*) > 1`);
check('no two indexes have the same definition', dupIndexes.rows.length === 0,
    dupIndexes.rows.map((r) => `${r.tbl}: ${r.idxs}`).join(' ; '));

// `(select auth.uid())` is evaluated once per statement; a bare `auth.uid()`
// in a policy runs once per row. PostgreSQL renders the wrapped form as
// `( SELECT auth.uid() AS uid)`, so strip that first and look for what is left.
const unwrapped = await db.query(`select tablename, policyname
    from (
        select tablename, policyname,
               regexp_replace(regexp_replace(regexp_replace(
                   coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                   'select auth\\.uid\\(\\) as uid', '', 'gi'),
                   'select (public\\.)?is_admin\\(\\) as is_admin', '', 'gi'),
                   '\\(select (auth\\.uid|public\\.is_admin)\\(\\)\\)', '', 'gi') rest
        from pg_policies where schemaname = 'public'
    ) p
    where rest ~ 'auth\\.uid\\(\\)' or rest ~ 'is_admin\\(\\)'`);
check('every row policy wraps auth.uid()/is_admin() in a subquery',
    unwrapped.rows.length === 0,
    unwrapped.rows.map((r) => `${r.tablename}.${r.policyname}`).join(','));

// `worker_ratings` is a trigger-maintained table, not a view. A visitor holds
// no grant on contracts or reviews, so an invoker view would return nothing;
// a definer view would be the Advisor's Critical finding. The table carries the
// aggregate and the base rows stay private.
await db.exec('reset role');
await db.exec('set role anon');
const visitorContracts = await one('select count(*)::int n from public.contracts');
const publicScore = await one(
    'select completed_contracts, success_score from public.worker_ratings where reviewee_id = $1',
    [freelancer]);
await db.exec('reset role');
check('a visitor sees no contract rows through RLS', visitorContracts.n === 0, String(visitorContracts.n));
check('a visitor still reads the public aggregate',
    Number(publicScore?.completed_contracts) === 1, String(publicScore?.completed_contracts));
check('worker_ratings is a table, not a view',
    (await one(`select relkind from pg_class where oid = 'public.worker_ratings'::regclass`)).relkind === 'r');

const definerViews = await db.query(`select c.relname, coalesce(array_to_string(c.reloptions, ','), '') opts
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'`);
check('no public view runs with the owner\'s privileges',
    definerViews.rows.every((r) => /security_invoker=(on|true)/.test(r.opts)),
    definerViews.rows.filter((r) => !/security_invoker=(on|true)/.test(r.opts)).map((r) => r.relname).join(','));

const unsafeGuards = await db.query(`select p.proname from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and (p.prosrc ~ '(<>|!=)\\s*auth\\.uid\\(\\)' or p.prosrc ~ 'auth\\.uid\\(\\)\\s*(<>|!=)')`);
check('no definer function compares a column with auth.uid() using <>',
    unsafeGuards.rows.length === 0, unsafeGuards.rows.map((r) => r.proname).join(','));

// A SECURITY DEFINER function without a pinned search_path can be redirected
// through a caller-controlled schema. Supabase's advisor reports this as
// "Mutable Search Path"; the committed schema must never contain one.
const mutablePath = await db.query(`select p.proname from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (
          select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c
          where c like 'search_path=%'
      )`);
check('every definer function pins its search_path',
    mutablePath.rows.length === 0, mutablePath.rows.map((r) => r.proname).join(','));

const anonDefiners = await db.query(`select p.proname from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.prorettype <> 'trigger'::regtype
      and has_function_privilege('anon', p.oid, 'execute')
      and p.proname not in ('is_admin', 'can_access_job_files', 'can_upload_job_files',
                            'get_worker_record', 'get_client_record')`);
check('anon can execute only the public read helpers',
    anonDefiners.rows.length === 0, anonDefiners.rows.map((r) => r.proname).join(','));

// --------------------------------- 7. the migrations land in the same shape --
// The schema file is the repair path, but a deployment applies migrations. They
// must run in order on top of the schema without error, and leave the same
// security invariants in place. This is what catches a hardening migration that
// is silently undone by a later one.
await db.exec('reset role');
const migrationDir = join(ROOT, 'supabase', 'migrations');
const migrationFiles = readdirSync(migrationDir).filter((f) => f.endsWith('.sql')).sort();
let failedMigration = '';
let migrationError = null;
for (const file of migrationFiles) {
    const sql = readFileSync(join(migrationDir, file), 'utf8');
    // pg_cron is Supabase-managed and unavailable in the disposable PostgreSQL
    // test container. Keep its schedule contract checked, but do not execute it here.
    if (file === '20261206090000_add_daily_security_posture_cron.sql') {
        check('the pg_cron scheduler migration is recognized as Supabase-only',
            sql.includes('cron.schedule') && sql.includes('30 2,14 * * *'));
        continue;
    }
    const err = await expectError(() => db.exec(sql));
    if (err) {
        failedMigration = file;
        migrationError = err;
        break;
    }
}
check('every migration applies on top of the committed schema',
    migrationError === null, `${failedMigration}: ${migrationError}`);

const finalResumePrivacy = await one(`select
    has_column_privilege('anon', 'public.profiles', 'resume_name', 'SELECT') as anon_name,
    has_column_privilege('authenticated', 'public.profiles', 'resume_name', 'SELECT') as auth_name,
    exists (select 1 from information_schema.columns where table_schema = 'public'
            and table_name = 'public_profiles' and column_name = 'has_resume') as public_flag,
    exists (select 1 from information_schema.columns where table_schema = 'public'
            and table_name = 'public_profiles'
            and column_name in ('resume_name', 'resume_size_bytes', 'resume_updated_at')) as public_metadata,
    has_function_privilege('anon', 'public.get_resume_metadata(uuid)', 'execute') as anon_rpc,
    has_function_privilege('authenticated', 'public.get_resume_metadata(uuid)', 'execute') as auth_rpc`);
check('the final migration state keeps resume metadata private',
    finalResumePrivacy.anon_name === false
    && finalResumePrivacy.auth_name === false
    && finalResumePrivacy.public_flag === true
    && finalResumePrivacy.public_metadata === false
    && finalResumePrivacy.anon_rpc === false
    && finalResumePrivacy.auth_rpc === true);
check('worker_ratings is still a table after the migrations',
    (await one(`select relkind from pg_class where oid = 'public.worker_ratings'::regclass`)).relkind === 'r');
const postViews = await db.query(`select c.relname, coalesce(array_to_string(c.reloptions, ','), '') opts
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'`);
check('no view is owner-privileged after the migrations',
    postViews.rows.every((r) => /security_invoker=(on|true)/.test(r.opts)),
    postViews.rows.filter((r) => !/security_invoker=(on|true)/.test(r.opts)).map((r) => r.relname).join(','));
const postAnon = await db.query(`select p.proname from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.prorettype <> 'trigger'::regtype
      and has_function_privilege('anon', p.oid, 'execute')
      and p.proname not in ('is_admin', 'can_access_job_files', 'can_upload_job_files',
                            'get_worker_record', 'get_client_record')`);
check('anon still reaches only the public read helpers after the migrations',
    postAnon.rows.length === 0, postAnon.rows.map((r) => r.proname).join(','));
const postInternal = await db.query(`select p.proname from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.proname in ('provision_admin_user','notify_user','claim_email_batch','settle_email')
      and has_function_privilege('authenticated', p.oid, 'execute')`);
check('the migrations do not grant internal definer functions to members',
    postInternal.rows.length === 0, postInternal.rows.map((r) => r.proname).join(','));
const postDupIndexes = await db.query(`select indrelid::regclass::text tbl,
           array_agg(indexrelid::regclass::text) names
    from pg_index
    where indrelid in (select oid from pg_class
                       where relnamespace = 'public'::regnamespace and relkind = 'r')
    group by indrelid, indkey, indpred, indexprs, indisunique
    having count(*) > 1`);
check('the migrations leave no duplicate index',
    postDupIndexes.rows.length === 0,
    postDupIndexes.rows.map((r) => `${r.tbl}: ${r.names.join(' / ')}`).join(', '));
const postMultiPolicies = await db.query(`select tablename, cmd, count(*)::int n
    from pg_policies where schemaname = 'public' and permissive = 'PERMISSIVE'
    group by tablename, cmd, roles having count(*) > 1`);
check('the migrations leave no two permissive policies for one command',
    postMultiPolicies.rows.length === 0,
    postMultiPolicies.rows.map((r) => `${r.tablename}.${r.cmd}`).join(','));
check('admin_profiles() survives the migration sequence',
    (await one(`select to_regprocedure('public.admin_profiles()') is not null ok`)).ok === true);
check('authenticated retains admin_profiles() execution after migrations',
    (await one(`select has_function_privilege('authenticated', 'public.admin_profiles()', 'execute') ok`)).ok === true);
check('a member still manages their own saved searches after the migrations',
    (await one(`select has_table_privilege('authenticated', 'public.job_alerts', 'select') ok`)).ok === true);


// --- the ratings aggregate is public to read, server-written ---------------
// Supabase grants INSERT/UPDATE/DELETE on every new table in `public` to anon
// and authenticated, so a table without RLS is a public write endpoint. That
// was worker_ratings until 20261208: a member could set their own avg_rating
// to 5 or delete a competitor's row.
await db.exec('set role authenticated');
const ratingRead = await db.query('select count(*)::int c from public.worker_ratings');
const ratingWrite = await expectError(() => db.query(
    'update public.worker_ratings set avg_rating = 5'));
await db.exec('reset role');
check('a member can read the rating aggregate', ratingRead.rows[0].c >= 0);
check('a member cannot rewrite a rating',
    /permission denied|row-level security/i.test(ratingWrite || ''), ratingWrite || '');
check('a signed-out visitor cannot write a rating',
    (await one(`select has_table_privilege('anon', 'public.worker_ratings', 'update') ok`)).ok === false);

const noRls = await db.query(`select c.relname from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
check('every public table has row level security enabled',
    noRls.rows.length === 0, noRls.rows.map((r) => r.relname).join(','));

// ------------------------------ staged profile-privacy migration -----------
// This migration deliberately remains under supabase/blocked/ and is never
// applied to production by this test. CI applies it only to the disposable
// PostgreSQL instance so SQL compilation, grants, RLS and two-member behavior
// are exercised by PostgreSQL rather than by regex assertions alone.
const PROFILE_PRIVACY_MIGRATION = readFileSync(
    join(ROOT, 'supabase', 'blocked', '20261222080000_align_marketplace_profile_privacy.sql'),
    'utf8'
);
const privacyMigrationError = await expectError(() => db.exec(PROFILE_PRIVACY_MIGRATION));
check('the staged profile-privacy migration applies cleanly to disposable PostgreSQL',
    privacyMigrationError === null, privacyMigrationError || '');
if (!privacyMigrationError) {
    const anonProfileRead = await expectError(() => asAnon(() =>
        db.query('select full_name from public.profiles limit 1')));
    check('anon cannot read profiles.full_name directly', /permission denied/i.test(anonProfileRead || ''));

    const anonCompanyRead = await expectError(() => asAnon(() =>
        db.query('select company_name, company_industry, company_size, company_website, company_description from public.profiles limit 1')));
    check('anon cannot read client company identity columns directly', /permission denied/i.test(anonCompanyRead || ''));

    const anonBaseRows = await asAnon(() => one(
        'select count(*)::int total, count(*) filter (where id = $1)::int client_rows, count(*) filter (where id = $2)::int admin_rows from public.profiles',
        [client, admin]));
    check('the base profile row policy exposes freelancer rows only to anon',
        anonBaseRows.total >= 2 && anonBaseRows.client_rows === 0 && anonBaseRows.admin_rows === 0,
        JSON.stringify(anonBaseRows));

    const memberProfileRead = await expectError(() => as(freelancer, () =>
        db.query('select full_name from public.profiles where id = $1', [freelancer])));
    check('authenticated members cannot bypass the masked name through profiles', /permission denied/i.test(memberProfileRead || ''));

    const ownerProfile = await as(freelancer, () => one('select public.get_my_profile() as profile'));
    check('a signed-in owner can read their own full name through get_my_profile()', ownerProfile.profile?.full_name === 'Aditya Kumar');

    const otherOwnerProfile = await as(other, () => one('select public.get_my_profile() as profile'));
    check('get_my_profile() resolves the caller, not a caller-supplied profile id', otherOwnerProfile.profile?.full_name === 'Rahul Verma');

    const anonView = await asAnon(() => db.query(
        'select id, full_name, company_name, company_industry, company_size, company_website, company_description from public.public_profiles'));
    check('anonymous directory contains freelancer rows only and no client company identity',
        anonView.rows.length >= 2
            && anonView.rows.every((row) => row.id !== client && row.company_name === null
                && row.company_industry === null && row.company_size === null
                && row.company_website === null && row.company_description === null)
            && anonView.rows.some((row) => row.full_name === 'Aditya K.'));

    const anonClientRpc = await one("select has_function_privilege('anon', 'public.get_client_record(uuid)', 'execute') ok");
    const authClientRpc = await one("select has_function_privilege('authenticated', 'public.get_client_record(uuid)', 'execute') ok");
    const anonOwnProfileRpc = await one("select has_function_privilege('anon', 'public.get_my_profile()', 'execute') ok");
    check('anon cannot execute get_client_record()', anonClientRpc.ok === false);
    check('authenticated can execute the relationship-gated client RPC', authClientRpc.ok === true);
    check('anon cannot execute the owner-only profile RPC', anonOwnProfileRpc.ok === false);

    const relatedClient = await as(freelancer, () =>
        one('select public.get_client_record($1) as record', [client]));
    check('a freelancer with a submitted proposal can see the limited client summary',
        relatedClient.record?.profile?.full_name === 'Meera'
            && !('company_name' in relatedClient.record.profile));

    const unrelatedClient = await as(other, () =>
        one('select public.get_client_record($1) as record', [client]));
    check('an unrelated signed-in member cannot enumerate a client summary', unrelatedClient.record === null);

    const rejectedJob = await one(
        `insert into public.jobs (client_id, title, description, category, budget_min, status)
         values ($1, 'Rejected proposal privacy test', 'A sufficiently long description for a rejected proposal.', 'Web Development', 100, 'open')
         returning id`, [client]);
    await one(
        `insert into public.proposals (job_id, freelancer_id, bid_amount, delivery_time_days, cover_letter, status)
         values ($1, $2, 100, 5, 'I would like to complete this project.', 'rejected') returning id`,
        [rejectedJob.id, other]);
    const rejectedClient = await as(other, () =>
        one('select public.get_client_record($1) as record', [client]));
    check('a rejected applicant no longer qualifies for the client-summary RPC', rejectedClient.record === null);

    const ownerRecord = await as(client, () => one('select public.get_my_record() as record'));
    const hiredNames = ownerRecord.record?.client?.recent_jobs
        ?.map((job) => job.hired_freelancer?.full_name)
        .filter(Boolean) || [];
    check('the client sees the hired freelancer full name only in their private record',
        hiredNames.includes('Aditya Kumar'));

    const workerPublic = await asAnon(() =>
        one('select public.get_worker_record($1) as record', [freelancer]));
    check('the intentionally public worker record returns only the masked name',
        workerPublic.record?.profile?.full_name === 'Aditya K.');

    const unpinnedAfterPrivacy = await db.query(`select p.proname from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef
          and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c
                          where c like 'search_path=%')`);
    check('the privacy migration leaves every SECURITY DEFINER function search_path-pinned',
        unpinnedAfterPrivacy.rows.length === 0,
        unpinnedAfterPrivacy.rows.map((row) => row.proname).join(','));
}

console.log(failures
    ? `\nsql check failed: ${failures} case(s)`
    : '\nsql check passed.');
process.exit(failures ? 1 : 0);
