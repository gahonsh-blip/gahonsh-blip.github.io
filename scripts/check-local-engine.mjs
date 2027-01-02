#!/usr/bin/env node
/**
 * Local marketplace engine authorization check.
 *
 * `marketplace-local.js` is the offline fallback the whole site runs on when no
 * Supabase project is reachable, so it has to enforce the same access rules as
 * the RLS policies and RPCs in `docs/marketplace-schema.sql`. It is not a trust
 * boundary, but a divergence is a real bug: the UI can only be tested against
 * it, and a rule that holds in SQL but not here is a rule that silently breaks
 * the moment the backend goes offline.
 *
 * Each case below reproduces a divergence that shipped: hiring a withdrawn
 * proposal, withdrawing another user's proposal, reading a competitor's bids,
 * reading a stranger's contract, changing a job you do not own, and moving a
 * job through an illegal status transition.
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { Blob } from 'node:buffer';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = join(ROOT, 'marketplace-local.js');
const CLIENT = join(ROOT, 'supabase-client.js');
const PREFIX = 'gahonsh_mkt_v1_';

// Minimal in-memory IndexedDB covering the open/transaction/put/get/delete
// calls the engine makes. Resume bytes are stored there, so the resume tests
// need the same store the browser provides.
function makeIdbMock() {
  const databases = new Map();
  return {
    open(name) {
      const request = {};
      setTimeout(() => {
        if (!databases.has(name)) databases.set(name, new Map());
        const stores = databases.get(name);
        const db = {
          objectStoreNames: { contains: (store) => stores.has(store) },
          createObjectStore: (store) => {
            if (!stores.has(store)) stores.set(store, new Map());
            return {};
          },
          transaction: (storeName) => {
            if (!stores.has(storeName)) stores.set(storeName, new Map());
            const map = stores.get(storeName);
            const tx = { oncomplete: null, onerror: null, onabort: null };
            const store = {
              put: (value, key) => {
                map.set(key, value);
                const req = {};
                setTimeout(() => { req.result = key; if (tx.oncomplete) tx.oncomplete(); }, 0);
                return req;
              },
              get: (key) => {
                const req = {};
                setTimeout(() => { req.result = map.get(key); if (tx.oncomplete) tx.oncomplete(); }, 0);
                return req;
              },
              delete: (key) => {
                map.delete(key);
                const req = {};
                setTimeout(() => { req.result = undefined; if (tx.oncomplete) tx.oncomplete(); }, 0);
                return req;
              }
            };
            tx.objectStore = () => store;
            return tx;
          },
          close: () => {}
        };
        request.result = db;
        if (request.onupgradeneeded) request.onupgradeneeded();
        if (request.onsuccess) request.onsuccess();
      }, 0);
      return request;
    }
  };
}

function makeContext() {
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  const sandbox = {
    localStorage,
    crypto: webcrypto,
    console,
    setTimeout,
    clearTimeout,
    Blob,
    URL,
    indexedDB: makeIdbMock()
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(ENGINE, 'utf8'), sandbox, { filename: ENGINE });
  return sandbox;
}

/**
 * Loads supabase-client.js with the SDK deliberately absent, so `getClient()`
 * takes the same path a browser does when the CDN is blocked. The script tag it
 * appends fires `onerror`, which is what a 404 or a firewall produces.
 */
function makeClientContext(warnings) {
  const sandbox = {
    console: {
      log: () => {},
      info: () => {},
      warn: (...args) => warnings.push(args.map(String).join(' ')),
      error: (...args) => warnings.push('error ' + args.map(String).join(' '))
    },
    setTimeout,
    clearTimeout,
    URL,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.isSupabaseConfigured = () => true;
  sandbox.GAHONSH_CONFIG = { SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'test-key' };
  sandbox.document = {
    createElement: () => ({ set src(value) { this._src = value; }, get src() { return this._src; } }),
    head: {
      appendChild: (node) => {
        setTimeout(() => { if (node.onerror) node.onerror(new Error('blocked')); }, 0);
      }
    }
  };
  sandbox.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(CLIENT, 'utf8'), sandbox, { filename: CLIENT });
  return sandbox;
}

/**
 * A page loads `marketplace-local.js` first and `supabase-client.js` second, so
 * with the CDN blocked the proxy sits in front of a seeded local engine. This
 * builds that order: the contract reads are forced live when Supabase is
 * configured, but a missing client has to degrade instead of answering `[]`.
 */
function makeDegradedPageContext(warnings) {
  const sandbox = makeContext();
  sandbox.console = {
    log: () => {},
    info: () => {},
    warn: (...args) => warnings.push(args.map(String).join(' ')),
    error: (...args) => warnings.push('error ' + args.map(String).join(' '))
  };
  sandbox.isSupabaseConfigured = () => true;
  sandbox.GAHONSH_CONFIG = { SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'test-key' };
  sandbox.document = {
    createElement: () => ({}),
    head: { appendChild: (node) => setTimeout(() => { if (node.onerror) node.onerror(new Error('blocked')); }, 0) }
  };
  sandbox.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
  vm.runInContext(readFileSync(CLIENT, 'utf8'), sandbox, { filename: CLIENT });
  return sandbox;
}

/**
 * Loads `marketplace-local.js` and `supabase-client.js` in the page's own order
 * with the Supabase SDK *present*, so `getClient()` answers a client, and
 * configures whether the project holds a session. A paused project loads the
 * SDK and then answers "no session" — the state that made a forced live
 * contract read return `[]` over the contract the local engine held.
 */
function makeSdkPageContext(session) {
  const sandbox = makeContext();
  sandbox.console = {
    log: () => {},
    info: () => {},
    warn: () => {},
    error: () => {}
  };
  sandbox.isSupabaseConfigured = () => true;
  sandbox.GAHONSH_CONFIG = { SUPABASE_URL: 'https://paused.example', SUPABASE_ANON_KEY: 'test-key' };
  sandbox.document = { createElement: () => ({}), head: { appendChild: () => {} } };
  sandbox.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
  sandbox.supabase = {
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session: session || null }, error: null }),
        getUser: async () => ({
          data: { user: session ? { id: session.user.id } : null },
          error: session ? null : new Error('Auth session missing!')
        }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        signOut: async () => ({ error: null })
      },
      // An unreachable project fails at the network layer; a session is not a
      // guarantee that the project answers.
      from: () => { throw new TypeError('Failed to fetch'); }
    })
  };
  vm.runInContext(readFileSync(CLIENT, 'utf8'), sandbox, { filename: CLIENT });
  return sandbox;
}

const failures = [];
let checks = 0;
function check(name, condition, detail) {
  checks++;
  if (condition) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); failures.push(name); }
}

const read = (ctx, table) => JSON.parse(ctx.localStorage.getItem(PREFIX + table) || '[]');
const write = (ctx, table, rows) => ctx.localStorage.setItem(PREFIX + table, JSON.stringify(rows));

async function refuse(fn) {
  try { await fn(); return null; } catch (e) { return e.message || 'error'; }
}

(async () => {
  const ctx = makeContext();
  const DB = ctx.GahonshLocal;
  await DB.ready();

  const client = read(ctx, 'profiles').find((p) => p.id === 'client-apex');
  const freelancers = read(ctx, 'profiles').filter((p) => p.role === 'freelancer');
  const password = DB._demoPassword;

  // --- sign-up validation mirrors Supabase Auth ---------------------------
  // The accepted sign-up writes a profile and a session, so the table is
  // restored afterwards to keep the seeded fixtures below intact.
  const profilesBeforeSignUp = read(ctx, 'profiles');
  check('refuses a sign-up with a short password',
    await refuse(() => DB.Auth.signUp('short.pass@example.com', '123', 'Short Pass')) !== null);
  check('refuses a sign-up with a malformed email',
    await refuse(() => DB.Auth.signUp('not-an-email', 'demo1234', 'No At Sign')) !== null);
  check('accepts a sign-up with a valid email and password',
    await refuse(() => DB.Auth.signUp('valid.new@example.com', 'demo1234', 'Valid New')) === null);
  write(ctx, 'profiles', profilesBeforeSignUp);
  await DB.Auth.signOut();

  // --- hiring a withdrawn proposal (SQL RPC refuses it) -------------------
  await DB.Auth.signIn(freelancers[0]._email, password);
  const withdrawn = await DB.Proposals.submitProposal(
    'demo-job-1', 'A short proposal that will be withdrawn before hiring.', 300, 5);
  await DB.Proposals.withdrawProposal(withdrawn.id);
  await DB.Auth.signIn(client._email, password);
  check('refuses to hire a withdrawn proposal',
    await refuse(() => DB.Contracts.acceptProposalAndHire(withdrawn.id)) !== null);

  // --- withdrawing someone else's proposal (UPDATE policy) ---------------
  await DB.Auth.signIn(freelancers[0]._email, password);
  const mine = await DB.Proposals.submitProposal(
    'demo-job-1', 'A proposal owned by the first freelancer, for the policy test.', 320, 6);
  await DB.Auth.signIn(freelancers[1]._email, password);
  check("refuses to withdraw another user's proposal",
    await refuse(() => DB.Proposals.withdrawProposal(mine.id)) !== null);

  // --- reading a competitor's proposal (SELECT policy) -------------------
  await DB.Auth.signIn(freelancers[0]._email, password);
  const visible = await DB.Proposals.getProposalsForJob('demo-job-1');
  check('a bidder sees only their own proposals',
    visible.length > 0 && visible.every((p) => p.freelancer_id === freelancers[0].id));
  await DB.Auth.signIn(freelancers[1]._email, password);
  check('a bidder with no proposal on the job sees none',
    (await DB.Proposals.getProposalsForJob('demo-job-1')).length === 0);

  // --- reading a contract you are not party to (SELECT policy) -----------
  write(ctx, 'contracts', [{
    id: 'contract-probe', job_id: 'demo-job-1', proposal_id: 'probe',
    client_id: client.id, freelancer_id: freelancers[0].id,
    agreed_amount: 9999, status: 'active', created_at: new Date().toISOString()
  }]);
  await DB.Auth.signIn(freelancers[2]._email, password);
  check('hides a contract from a non-party',
    (await DB.Contracts.getContractForJob('demo-job-1')) === null);
  await DB.Auth.signIn(client._email, password);
  check('still shows the contract to its client',
    (await DB.Contracts.getContractForJob('demo-job-1')) !== null);

  // --- changing a job you do not own (UPDATE policy) ---------------------
  await DB.Auth.signIn(freelancers[0]._email, password);
  check('refuses a status change by a non-owner',
    await refuse(() => DB.Jobs.updateJobStatus('demo-job-1', 'cancelled')) !== null);

  // --- illegal status transition (validate_job_mutation trigger) ---------
  await DB.Auth.signIn(client._email, password);
  check('refuses an illegal status transition (open -> completed)',
    await refuse(() => DB.Jobs.updateJobStatus('demo-job-1', 'completed')) !== null);
  check('allows a legal status transition (open -> in_progress)',
    (await DB.Jobs.updateJobStatus('demo-job-1', 'in_progress')).status === 'in_progress');

  // --- editing a job (owner-only UPDATE policy) --------------------------
  const edited = await DB.Jobs.updateJob('demo-job-1', {
    title: 'Updated demo project title',
    required_skills: ['Excel VBA', 'SQL', 'Power BI'],
    budget_min: 750
  });
  check('owner can edit an open or active job',
    edited.title === 'Updated demo project title' &&
    edited.required_skills.length === 3 &&
    Number(edited.budget_min) === 750);

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('refuses a job edit by a non-owner',
    await refuse(() => DB.Jobs.updateJob('demo-job-1', { title: 'Hijacked title' })) !== null);

  await DB.Auth.signIn(client._email, password);
  const protectedEdit = await DB.Jobs.updateJob('demo-job-1', {
    title: 'Second edit title',
    client_id: 'someone-else',
    proposals_count: 999
  });
  check('keeps immutable job fields on edit',
    protectedEdit.client_id === client.id && protectedEdit.proposals_count !== 999);

  // A closed job is read-only, mirroring the trigger/policy guard.
  const jobs = read(ctx, 'jobs');
  const closed = jobs.find((j) => j.id === 'demo-job-1');
  closed.status = 'cancelled';
  write(ctx, 'jobs', jobs);
  check('refuses to edit a closed job',
    await refuse(() => DB.Jobs.updateJob('demo-job-1', { title: 'Closed job edit' })) !== null);

  // --- resumes (PDF) -----------------------------------------------------
  // Mirrors the private `resumes` bucket: only signed-in users may read a
  // resume, and only freelancers may upload one.
  const resumePdf = new Blob([Buffer.from('%PDF-1.4\nresume test\n')], { type: 'application/pdf' });
  resumePdf.name = 'resume.pdf';

  await DB.Auth.signOut();
  check('anonymous visitors cannot view a resume',
    await refuse(() => DB.Profiles.getResume(freelancers[0].id)) !== null);

  await DB.Auth.signIn(client._email, password);
  check('clients cannot upload a resume',
    await refuse(() => DB.Profiles.uploadResume(resumePdf)) !== null);

  await DB.Auth.signIn(freelancers[0]._email, password);
  const notPdf = new Blob([Buffer.from('not a pdf')], { type: 'text/plain' });
  notPdf.name = 'notes.txt';
  check('freelancers cannot upload a non-PDF file',
    await refuse(() => DB.Profiles.uploadResume(notPdf)) !== null);

  const uploadedResume = await DB.Profiles.uploadResume(resumePdf);
  check('freelancer can upload a PDF resume',
    !!(uploadedResume && uploadedResume.resume_name === 'resume.pdf' && uploadedResume.has_resume === true));

  const talentRow = (await DB.Profiles.getPublicFreelancers({}))
    .find((p) => p.id === freelancers[0].id);
  check('talent listing exposes has_resume and the display name',
    !!(talentRow && talentRow.has_resume === true && talentRow.resume_name === 'resume.pdf'));

  await DB.Auth.signIn(client._email, password);
  const viewedResume = await DB.Profiles.getResume(freelancers[0].id);
  check('a signed-in client can view the resume',
    !!(viewedResume && viewedResume.url && viewedResume.name === 'resume.pdf'));
  if (viewedResume && viewedResume.revoke) viewedResume.revoke();

  await DB.Auth.signIn(freelancers[0]._email, password);
  const removedResume = await DB.Profiles.removeResume();
  check('owner can remove the resume',
    !!(removedResume && !removedResume.resume_name && removedResume.has_resume === false));
  check('a removed resume is no longer viewable',
    (await DB.Profiles.getResume(freelancers[0].id)) === null);

  // --- profile privacy (public_profiles view + column grants) -------------
  // Mirrors the SQL grants: email, phone_number and the password salt/hash are
  // never part of a public profile, and a crafted update cannot touch another
  // row or a privilege column.
  await DB.Auth.signOut();
  check('anonymous visitors cannot update a profile',
    await refuse(() => DB.Profiles.updateMyProfile({ full_name: 'Anon' })) !== null);

  const privateKeys = ['email', 'phone_number', '_email', '_hash', '_salt'];
  const publicRow = await DB.Profiles.getPublicProfile(freelancers[0].id);
  const publicRows = await DB.Profiles.getPublicFreelancers({});
  check('public profile never exposes email, phone or password material',
    !!publicRow &&
    privateKeys.every((k) => !(k in publicRow)) &&
    publicRows.every((p) => privateKeys.every((k) => !(k in p))));

  await DB.Auth.signIn(freelancers[0]._email, password);
  const myProfile = await DB.Profiles.getMyProfile();
  check('own profile also hides the password hash and private contact fields',
    !!myProfile && privateKeys.every((k) => !(k in myProfile)));

  const beforeMe = read(ctx, 'profiles').find((p) => p.id === freelancers[0].id);
  const beforeOther = read(ctx, 'profiles').find((p) => p.id === freelancers[1].id);
  await DB.Profiles.updateMyProfile({
    id: freelancers[1].id,
    email: 'attacker@example.com',
    role: 'admin',
    is_verified: true,
    _email: 'attacker@example.com',
    _hash: 'forged',
    _salt: 'forged',
    full_name: 'Privacy Probe',
    title: 'Privacy Tester'
  });
  const afterMe = read(ctx, 'profiles').find((p) => p.id === freelancers[0].id);
  const afterOther = read(ctx, 'profiles').find((p) => p.id === freelancers[1].id);
  check('a crafted update cannot edit another profile',
    afterOther.full_name === beforeOther.full_name &&
    afterOther.role === beforeOther.role &&
    afterOther.is_verified === beforeOther.is_verified);
  check('a crafted update cannot change role, email, verification or password material',
    afterMe.role === beforeMe.role &&
    afterMe.email === beforeMe.email &&
    afterMe.is_verified === beforeMe.is_verified &&
    afterMe._email === beforeMe._email &&
    afterMe._hash === beforeMe._hash &&
    afterMe._salt === beforeMe._salt);
  check('a crafted update applies only the allow-listed fields',
    afterMe.full_name === 'Privacy Probe' && afterMe.title === 'Privacy Tester');

  const fresh = await DB.Auth.signUp('privacy-' + Date.now() + '@example.com', 'password123', 'Privacy New', 'freelancer');
  const beforeFresh = read(ctx, 'profiles').find((p) => p.id === fresh.id);
  await DB.Profiles.updateMyProfile({ is_verified: true, role: 'admin', full_name: 'Privacy New' });
  const afterFresh = read(ctx, 'profiles').find((p) => p.id === fresh.id);
  check('a new user cannot self-verify or self-promote',
    beforeFresh.is_verified === false && afterFresh.is_verified === false && afterFresh.role === 'freelancer');

  check('rejects a too-short full name',
    await refuse(() => DB.Profiles.updateMyProfile({ full_name: 'A' })) !== null);
  check('rejects a negative hourly rate',
    await refuse(() => DB.Profiles.updateMyProfile({ hourly_rate: -5 })) !== null);
  check('rejects a non-list skills value',
    await refuse(() => DB.Profiles.updateMyProfile({ skills: 'Excel' })) !== null);
  check('rejects an unsafe avatar URL',
    await refuse(() => DB.Profiles.updateMyProfile({ avatar_url: 'javascript:alert(1)' })) !== null);
  check('rejects an unsafe portfolio link',
    await refuse(() => DB.Profiles.updateMyProfile({ portfolio_url: 'javascript:alert(1)' })) !== null);
  // The sign-up above switched the current user, so sign back in before
  // writing a field we then read from this freelancer's public profile.
  await DB.Auth.signIn(freelancers[0]._email, password);
  await DB.Profiles.updateMyProfile({ portfolio_url: 'https://portfolio.example.com/me' });
  const withPortfolio = await DB.Profiles.getPublicProfile(freelancers[0].id);
  check('a saved portfolio link is visible on the public profile',
    !!withPortfolio && withPortfolio.portfolio_url === 'https://portfolio.example.com/me');
  await DB.Profiles.updateMyProfile({ portfolio_url: '' });
  const clearedPortfolio = await DB.Profiles.getPublicProfile(freelancers[0].id);
  check('an empty portfolio link clears the field',
    !!clearedPortfolio && !clearedPortfolio.portfolio_url);

  // --- profile visibility (set_my_profile_visibility) ---------------------
  // auth.js saves the profile and then calls setProfileVisibility(), so the
  // offline engine must implement the same RPC. It was missing, so every
  // visibility change on the offline engine ended in "Marketplace service is
  // unavailable." after the rest of the profile had already saved, and the
  // choice was lost.
  check('the offline engine exposes setProfileVisibility',
    typeof DB.Profiles.setProfileVisibility === 'function');
  await DB.Auth.signOut();
  check('a signed-out visitor cannot set a profile visibility',
    await refuse(() => DB.Profiles.setProfileVisibility('private')) !== null);
  await DB.Auth.signIn(freelancers[0]._email, password);
  check('refuses an unknown visibility value',
    await refuse(() => DB.Profiles.setProfileVisibility('secret')) !== null);
  check('a profile save does not set visibility as a side effect',
    (await DB.Profiles.updateMyProfile({ profile_visibility: 'private' })).profile_visibility === 'public');
  check('the owner can set Private',
    (await DB.Profiles.setProfileVisibility('private')) === 'private' &&
    (await DB.Profiles.getMyProfile()).profile_visibility === 'private');
  check('the owner still sees their own Private profile in the directory',
    (await DB.Profiles.getPublicFreelancers({})).some((p) => p.id === freelancers[0].id));
  await DB.Auth.signOut();
  check('a signed-out visitor does not see a Private profile',
    !(await DB.Profiles.getPublicFreelancers({})).some((p) => p.id === freelancers[0].id));
  await DB.Auth.signIn(freelancers[0]._email, password);
  await DB.Profiles.setProfileVisibility('members_only');
  await DB.Auth.signOut();
  check('a signed-out visitor does not see a Members-only profile',
    !(await DB.Profiles.getPublicFreelancers({})).some((p) => p.id === freelancers[0].id));
  await DB.Auth.signIn(freelancers[1]._email, password);
  check('a signed-in member sees a Members-only profile',
    (await DB.Profiles.getPublicFreelancers({})).some((p) => p.id === freelancers[0].id));
  await DB.Auth.signIn(client._email, password);
  check('a client account has no visibility setting',
    await refuse(() => DB.Profiles.setProfileVisibility('private')) !== null);
  await DB.Auth.signIn(freelancers[0]._email, password);
  await DB.Profiles.setProfileVisibility('public');
  check('Public is the documented default and lists the profile again',
    (await DB.Profiles.getPublicFreelancers({})).some((p) => p.id === freelancers[0].id));

  // --- structured portfolio items ----------------------------------------
  // One row per named project. Public read, owner-only write, and a client
  // profile can never own freelance work.
  const seededSamples = await DB.Portfolio.listPublic(freelancers[0].id);
  check('a seeded work sample is public', seededSamples.length >= 1);
  const addedSample = await DB.Portfolio.add({
    title: 'Monthly board pack',
    description: 'A repeatable board pack that turns three exports into one reviewed PDF.',
    project_url: 'https://portfolio.example.com/board-pack',
    skills: ['Excel', 'PDF']
  });
  check('a freelancer can add a work sample', !!addedSample && addedSample.freelancer_id === freelancers[0].id);
  const mineSamples = await DB.Portfolio.listMine();
  check('the owner sees the new work sample', mineSamples.some((item) => item.id === addedSample.id));
  const publicWithSample = await DB.Profiles.getPublicProfile(freelancers[0].id);
  check('the public profile counts the work samples', Number(publicWithSample.portfolio_count) >= 2);
  check('rejects a work sample with a short description',
    await refuse(() => DB.Portfolio.add({ title: 'Too short', description: 'nope' })) !== null);
  check('rejects an unsafe work sample link',
    await refuse(() => DB.Portfolio.add({
      title: 'Unsafe link',
      description: 'A work sample with a javascript link should be refused by the engine.',
      project_url: 'javascript:alert(1)'
    })) !== null);
  check('rejects more than 12 skills on a work sample',
    await refuse(() => DB.Portfolio.add({
      title: 'Too many skills',
      description: 'A work sample that lists more skills than the directory allows.',
      skills: Array.from({ length: 13 }, (_, i) => `Skill ${i + 1}`)
    })) !== null);
  check('rejects a skill longer than 40 characters',
    await refuse(() => DB.Portfolio.add({
      title: 'Long skill',
      description: 'A work sample with one skill that is far too long to display.',
      skills: ['x'.repeat(41)]
    })) !== null);
  check('rejects a work sample link over 500 characters',
    await refuse(() => DB.Portfolio.add({
      title: 'Long link',
      description: 'A work sample with a link longer than the public field allows.',
      project_url: 'https://example.com/' + 'x'.repeat(500)
    })) !== null);

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('another freelancer cannot remove the work sample',
    await refuse(() => DB.Portfolio.remove(addedSample.id)) !== null);
  await DB.Auth.signIn('apex@client.demo', password);
  check('a client cannot add freelance portfolio work',
    await refuse(() => DB.Portfolio.add({
      title: 'Client sample',
      description: 'A client should never own a freelance work sample.'
    })) !== null);
  await DB.Auth.signIn(freelancers[0]._email, password);
  check('the owner can remove the work sample',
    (await DB.Portfolio.remove(addedSample.id)) === true &&
    !(await DB.Portfolio.listMine()).some((item) => item.id === addedSample.id));

  const ratings = await DB.Profiles.getRatings(freelancers.map((p) => p.id));
  check('the rating map carries a public success score for matching',
    !!ratings[freelancers[0].id] && 'success_score' in ratings[freelancers[0].id]);

  // --- client business profile -------------------------------------------
  await DB.Auth.signIn('apex@client.demo', password);
  await DB.Profiles.updateMyProfile({
    company_name: 'Apex Global Logistics',
    company_industry: 'Logistics',
    company_size: '201-500',
    company_website: 'https://example.com/apex',
    company_description: 'A cross-border logistics operator modernising its regional reporting workflows.'
  });
  const clientProfile = await DB.Profiles.getPublicProfile('client-apex');
  check('a client business profile is public',
    clientProfile.company_name === 'Apex Global Logistics' &&
    clientProfile.company_industry === 'Logistics' &&
    clientProfile.company_size === '201-500');
  check('rejects an unsafe company website',
    await refuse(() => DB.Profiles.updateMyProfile({ company_website: 'javascript:alert(1)' })) !== null);
  check('rejects an unknown company size',
    await refuse(() => DB.Profiles.updateMyProfile({ company_size: 'huge' })) !== null);
  check('rejects a too-short company description',
    await refuse(() => DB.Profiles.updateMyProfile({ company_description: 'short' })) !== null);

  // --- worker and client records -----------------------------------------
  // A completed contract must move both public summaries and the private
  // dashboard record; earnings, spend and the other party stay private.
  await DB.Auth.signIn(freelancers[0]._email, password);
  const recordProposal = await DB.Proposals.submitProposal('demo-job-2', 'A detailed record test proposal for the client.', 640, 7);
  const recordClient = read(ctx, 'profiles').find((p) => p.id === 'client-strata');
  await DB.Auth.signIn(recordClient._email, password);
  const recordContractId = await DB.Contracts.acceptProposalAndHire(recordProposal.id);

  const workerBefore = await DB.Records.getWorkerRecord(freelancers[0].id);
  check('a public worker record shows the active contract before sign-off',
    !!workerBefore && workerBefore.summary.completed_jobs === 0 && workerBefore.summary.active_jobs === 1);
  check('a public worker record never exposes earnings, email or client identity',
    !!workerBefore && !('earnings' in workerBefore) &&
    !('email' in workerBefore.profile) && !('phone_number' in workerBefore.profile) &&
    workerBefore.recent.every((item) => !('amount' in item) && !('client_id' in item)));

  const clientBefore = await DB.Records.getClientRecord(recordClient.id);
  check('a public client record counts posted projects and hires',
    !!clientBefore && clientBefore.summary.jobs_posted >= 1 && clientBefore.summary.hires >= 1);
  check('a public client record never exposes spend or the private job list',
    !!clientBefore && !('total_spent' in clientBefore.summary) && !('recent_jobs' in clientBefore));

  await DB.Auth.signOut();
  check('anonymous visitors cannot read the private own record',
    await refuse(() => DB.Records.getMyRecord()) !== null);

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('a freelancer cannot complete the client contract',
    await refuse(() => DB.Contracts.completeContract(recordContractId)) !== null);

  await DB.Auth.signIn(recordClient._email, password);
  const completedContract = await DB.Contracts.completeContract(recordContractId);
  check('the client can complete an active contract',
    !!completedContract && completedContract.status === 'completed');
  check('completing the contract also closes the job',
    read(ctx, 'jobs').find((j) => j.id === 'demo-job-2').status === 'completed');
  check('a completed contract cannot be completed twice',
    await refuse(() => DB.Contracts.completeContract(recordContractId)) !== null);

  const workerAfter = await DB.Records.getWorkerRecord(freelancers[0].id);
  check('the public worker record moves the contract into completed work',
    !!workerAfter && workerAfter.summary.completed_jobs === 1 &&
    workerAfter.summary.active_jobs === 0 && workerAfter.recent.length === 1 &&
    workerAfter.recent[0].job_id === 'demo-job-2');
  check('the public worker record still hides the amount after completion',
    !!workerAfter && !('amount' in workerAfter.recent[0]));

  const clientAfter = await DB.Records.getClientRecord(recordClient.id);
  check('the public client record counts the completed project',
    !!clientAfter && clientAfter.summary.completed_jobs >= 1);

  const myClientRecord = await DB.Records.getMyRecord();
  check('the client private record includes spend and the hired freelancer',
    !!myClientRecord && myClientRecord.client.summary.total_spent === 640 &&
    myClientRecord.client.recent_jobs.some((job) => job.job_id === 'demo-job-2' &&
      job.hired_freelancer && job.hired_freelancer.id === freelancers[0].id));

  await DB.Auth.signIn(freelancers[0]._email, password);
  const myWorkerRecord = await DB.Records.getMyRecord();
  check('the worker private record includes earnings and the completed amount',
    !!myWorkerRecord && myWorkerRecord.worker.earnings === 640 &&
    myWorkerRecord.worker.recent.some((item) => item.job_id === 'demo-job-2' && item.amount === 640));

  check('a missing worker id has no public record',
    (await DB.Records.getWorkerRecord('missing-user')) === null);

  // --- in-site file transfer ---------------------------------------------
  // The client uploads a brief, the hired freelancer downloads it and replies,
  // the client downloads the reply, and completed work stays readable without
  // allowing new uploads.
  const namedText = (text, name) => {
    const blob = new Blob([text], { type: 'text/plain' });
    Object.defineProperty(blob, 'name', { value: name });
    return blob;
  };

  await DB.Auth.signIn(recordClient._email, password);
  const fileJob = await DB.Jobs.createJob({
    title: 'File transfer end-to-end check',
    description: 'A project used to verify upload, download and reply permissions.',
    category: 'Web Engineering',
    job_type: 'fixed',
    budget_min: 100,
    required_skills: ['Testing']
  });
  await DB.Auth.signIn(freelancers[0]._email, password);
  const fileProposal = await DB.Proposals.submitProposal(fileJob.id, 'I can test the file transfer flow for this project.', 100, 3);
  await DB.Auth.signIn(recordClient._email, password);
  const fileContractId = await DB.Contracts.acceptProposalAndHire(fileProposal.id);

  const clientFile = await DB.Files.upload({
    jobId: fileJob.id,
    file: namedText('Client brief contents\n', 'client-brief.txt')
  });
  check('client can upload a project brief', !!clientFile && clientFile.file_name === 'client-brief.txt');
  // The shared file panel only enables Download for a row whose scan verdict is
  // clean, and it prints the engine that produced it. An offline row without a
  // verdict stayed locked behind a ClamAV scan that never runs, so a reloaded
  // page could never download a file the member had just uploaded.
  check('an offline upload records the browser scan verdict',
    clientFile.scan_status === 'clean' && clientFile.scan_engine === 'Browser scan' &&
    clientFile.storage_provider === 'local');

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('a freelancer who was not hired cannot list the client file',
    (await DB.Files.listForJob(fileJob.id)).length === 0);
  check('a freelancer who was not hired cannot download the client file',
    await refuse(() => DB.Files.getDownload(clientFile.id)) !== null);

  await DB.Auth.signIn(freelancers[0]._email, password);
  const workerFiles = await DB.Files.listForJob(fileJob.id);
  const listedClientFile = workerFiles.find((row) => row.id === clientFile.id);
  check('the hired freelancer can list the client file', !!listedClientFile);
  check('the listed row keeps the scan verdict the file panel reads',
    !!listedClientFile && listedClientFile.scan_status === 'clean' &&
    listedClientFile.scan_engine === 'Browser scan');
  const workerDownload = await DB.Files.getDownload(clientFile.id);
  check('the hired freelancer can download the client file',
    workerDownload.fileName === 'client-brief.txt' &&
    (await workerDownload.blob.text()) === 'Client brief contents\n');

  const workerReply = await DB.Files.upload({
    jobId: fileJob.id,
    file: namedText('Worker reply contents\n', 'worker-reply.txt')
  });
  check('the hired freelancer can send a reply file', !!workerReply && workerReply.file_name === 'worker-reply.txt');

  await DB.Auth.signIn(recordClient._email, password);
  const clientFiles = await DB.Files.listForJob(fileJob.id);
  check('the client can see the worker reply',
    clientFiles.some((row) => row.id === workerReply.id));
  const clientDownload = await DB.Files.getDownload(workerReply.id);
  check('the client can download the worker reply',
    clientDownload.fileName === 'worker-reply.txt' &&
    (await clientDownload.blob.text()) === 'Worker reply contents\n');

  await DB.Contracts.completeContract(fileContractId);
  await DB.Auth.signIn(freelancers[0]._email, password);
  check('a completed contract keeps the project files readable',
    (await DB.Files.listForJob(fileJob.id)).length === 2);
  check('a completed contract cannot be used to upload new files',
    await refuse(() => DB.Files.upload({
      jobId: fileJob.id,
      file: namedText('Late file\n', 'late.txt')
    })) !== null);

  // --- proposal tracking (set_proposal_status RPC) ------------------------
  // The client reviews a live bid: shortlist it, decline it, restore it. The
  // freelancer who owns the bid must not be able to do any of that, and the
  // hire-only path stays acceptProposalAndHire().
  await DB.Auth.signIn(recordClient._email, password);
  const reviewJob = await DB.Jobs.createJob({
    title: 'Proposal tracking end-to-end check',
    description: 'A project used to verify shortlist, decline and restore of a bid.',
    category: 'Web Engineering',
    job_type: 'fixed',
    budget_min: 500,
    required_skills: ['Testing']
  });
  await DB.Auth.signIn(freelancers[1]._email, password);
  const trackedProposal = await DB.Proposals.submitProposal(
    reviewJob.id, 'A proposal used to verify the shortlist and decline flow.', 500, 5);

  check('the bidder cannot shortlist their own proposal',
    await refuse(() => DB.Proposals.setStatus(trackedProposal.id, 'shortlisted')) !== null);

  await DB.Auth.signIn(recordClient._email, password);
  const shortlisted = await DB.Proposals.setStatus(trackedProposal.id, 'shortlisted');
  check('the client can shortlist a submitted proposal', shortlisted.status === 'shortlisted');

  const declined = await DB.Proposals.setStatus(trackedProposal.id, 'rejected');
  check('the client can decline a shortlisted proposal', declined.status === 'rejected');

  const restored = await DB.Proposals.setStatus(trackedProposal.id, 'submitted');
  check('the client can restore a declined proposal', restored.status === 'submitted');

  check('setStatus cannot hire (accept) a proposal',
    await refuse(() => DB.Proposals.setStatus(trackedProposal.id, 'accepted')) !== null);

  const trackingContractId = await DB.Contracts.acceptProposalAndHire(trackedProposal.id);
  check('a restored proposal can still be hired', !!trackingContractId);
  check('a proposal cannot be re-declined once accepted',
    await refuse(() => DB.Proposals.setStatus(trackedProposal.id, 'rejected')) !== null);
  check('a proposal cannot be reviewed once the job left open',
    await refuse(() => DB.Proposals.setStatus(trackedProposal.id, 'shortlisted')) !== null);

  // --- contract milestones (manual checklist) ----------------------------
  // Neither party may write to a contract they are not on; only the
  // freelancer may mark work delivered and only the client may accept it.
  const firstMilestone = await DB.Milestones.add({
    contractId: trackingContractId,
    title: 'Discovery notes and data audit',
    amount: 150
  });
  check('a contract party can add a milestone',
    !!firstMilestone && firstMilestone.status === 'pending' &&
    firstMilestone.amount === 150 && firstMilestone.created_by === recordClient.id);

  check('a milestone rejects a negative amount',
    await refuse(() => DB.Milestones.add({
      contractId: trackingContractId, title: 'Bad amount', amount: -10
    })) !== null);
  check('a milestone rejects a too-short title',
    await refuse(() => DB.Milestones.add({ contractId: trackingContractId, title: 'ab' })) !== null);

  // --- the CHECK constraints the offline engine used to skip --------------
  // public.jobs and public.proposals both carry CHECKs. A value the database
  // rejects must be rejected here too, otherwise the same action succeeds
  // offline and fails online with a raw Postgres error.
  const validationJob = await DB.Jobs.createJob({
    title: 'A job created to prove the CHECK constraints hold',
    description: 'A description that is comfortably longer than twenty characters.',
    category: 'Excel Automation',
    budget_min: 100,
    budget_max: 400
  });
  check('a job accepts a well-formed brief', !!validationJob.id);

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('a proposal rejects a cover letter under 20 characters',
    await refuse(() => DB.Proposals.submitProposal(validationJob.id, 'too short', 200, 5)) !== null);
  check('a proposal rejects a zero bid',
    await refuse(() => DB.Proposals.submitProposal(
      validationJob.id, 'A perfectly reasonable cover letter for this job.', 0, 5)) !== null);
  check('a proposal rejects a negative bid',
    await refuse(() => DB.Proposals.submitProposal(
      validationJob.id, 'A perfectly reasonable cover letter for this job.', -50, 5)) !== null);
  check('a proposal rejects a non-numeric bid',
    await refuse(() => DB.Proposals.submitProposal(
      validationJob.id, 'A perfectly reasonable cover letter for this job.', 'about 300', 5)) !== null);
  check('a proposal rejects a zero-day delivery',
    await refuse(() => DB.Proposals.submitProposal(
      validationJob.id, 'A perfectly reasonable cover letter for this job.', 200, 0)) !== null);
  check('a proposal rejects a fractional delivery time',
    await refuse(() => DB.Proposals.submitProposal(
      validationJob.id, 'A perfectly reasonable cover letter for this job.', 200, 2.5)) !== null);
  check('a proposal accepts a well-formed bid',
    (await DB.Proposals.submitProposal(
      validationJob.id, 'A perfectly reasonable cover letter for this job.', 200, 5)).bid_amount === 200);

  await DB.Auth.signIn(client._email, password);
  check('a job rejects a title under 5 characters',
    await refuse(() => DB.Jobs.createJob({
      title: 'Fix', description: 'A description that is comfortably long enough.',
      category: 'Excel Automation', budget_min: 100
    })) !== null);
  check('a job rejects a description under 20 characters',
    await refuse(() => DB.Jobs.createJob({
      title: 'A perfectly fine job title', description: 'too short',
      category: 'Excel Automation', budget_min: 100
    })) !== null);
  check('a job rejects a non-numeric budget',
    await refuse(() => DB.Jobs.createJob({
      title: 'A perfectly fine job title',
      description: 'A description that is comfortably long enough.',
      category: 'Excel Automation', budget_min: 'about 500'
    })) !== null);
  check('a job rejects a maximum budget below the minimum',
    await refuse(() => DB.Jobs.createJob({
      title: 'A perfectly fine job title',
      description: 'A description that is comfortably long enough.',
      category: 'Excel Automation', budget_min: 500, budget_max: 200
    })) !== null);
  check('a job edit rejects a non-numeric budget',
    await refuse(() => DB.Jobs.updateJob(validationJob.id, { budget_min: 'plenty' })) !== null);
  check('a job edit rejects a missing minimum budget',
    await refuse(() => DB.Jobs.updateJob(validationJob.id, { budget_min: null })) !== null);

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('the hired freelancer can see the milestone',
    (await DB.Milestones.list(trackingContractId)).length === 1);
  check('the freelancer cannot accept their own delivery',
    await refuse(() => DB.Milestones.setStatus(firstMilestone.id, 'accepted')) !== null);
  const delivered = await DB.Milestones.setStatus(firstMilestone.id, 'delivered');
  check('the freelancer can mark a milestone delivered',
    delivered.status === 'delivered' && !!delivered.delivered_at);
  check('a delivered milestone can be reopened by the freelancer',
    (await DB.Milestones.setStatus(firstMilestone.id, 'pending')).status === 'pending');
  await DB.Milestones.setStatus(firstMilestone.id, 'delivered');

  await DB.Auth.signIn(freelancers[2]._email, password);
  check('a freelancer outside the contract sees no milestones',
    (await DB.Milestones.list(trackingContractId)).length === 0);
  check('a freelancer outside the contract cannot add a milestone',
    await refuse(() => DB.Milestones.add({
      contractId: trackingContractId, title: 'Outside the contract'
    })) !== null);
  check('a freelancer outside the contract cannot change a milestone',
    await refuse(() => DB.Milestones.setStatus(firstMilestone.id, 'accepted')) !== null);

  await DB.Auth.signIn(recordClient._email, password);
  // The client may send a delivered milestone back for rework, but only the
  // freelancer may claim delivery in the first place.
  const reworkMilestone = await DB.Milestones.add({
    contractId: trackingContractId, title: 'Rework round after client review'
  });
  check('the client cannot mark work delivered',
    await refuse(() => DB.Milestones.setStatus(reworkMilestone.id, 'delivered')) !== null);
  check('the client can send a delivered milestone back for rework',
    (await DB.Milestones.setStatus(firstMilestone.id, 'pending')).status === 'pending');
  check('the client can remove their own pending milestone',
    (await DB.Milestones.remove(reworkMilestone.id)) === true);

  await DB.Auth.signIn(freelancers[1]._email, password);
  await DB.Milestones.setStatus(firstMilestone.id, 'delivered');
  await DB.Auth.signIn(recordClient._email, password);
  const accepted = await DB.Milestones.setStatus(firstMilestone.id, 'accepted');
  check('the client can accept a delivered milestone',
    accepted.status === 'accepted' && !!accepted.accepted_at);
  check('an accepted milestone cannot be reopened',
    await refuse(() => DB.Milestones.setStatus(firstMilestone.id, 'pending')) !== null);

  const secondMilestone = await DB.Milestones.add({
    contractId: trackingContractId, title: 'Dashboard build and handover', amount: 350
  });
  const ordered = await DB.Milestones.list(trackingContractId);
  check('milestones keep their insertion order',
    ordered.length === 2 && ordered[0].id === firstMilestone.id && ordered[1].id === secondMilestone.id);

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('the freelancer cannot remove an accepted milestone',
    await refuse(() => DB.Milestones.remove(firstMilestone.id)) !== null);
  check('the freelancer can remove a milestone that is not accepted',
    (await DB.Milestones.remove(secondMilestone.id)) === true);

  await DB.Auth.signIn(recordClient._email, password);
  check('the client can complete a contract with an accepted milestone',
    (await DB.Contracts.completeContract(trackingContractId)).status === 'completed');
  check('a completed contract makes its milestones read-only',
    await refuse(() => DB.Milestones.add({
      contractId: trackingContractId, title: 'Added after completion'
    })) !== null);
  check('a completed contract keeps its milestones readable',
    (await DB.Milestones.list(trackingContractId)).length === 1);

  // --- reviews (one per party, after completion) -------------------------
  await DB.Auth.signIn(freelancers[1]._email, password);
  const clientReview = await DB.Reviews.create({
    contractId: trackingContractId, rating: 5, comment: 'Clear brief, paid on time.'
  });
  check('the freelancer can review the client after completion',
    clientReview.rating === 5 && clientReview.reviewer_id === freelancers[1].id &&
    clientReview.reviewee_id === recordClient.id);
  check('a second review of the same contract is refused',
    await refuse(() => DB.Reviews.create({ contractId: trackingContractId, rating: 4 })) !== null);
  check('a rating outside 1-5 is refused',
    await refuse(() => DB.Reviews.create({ contractId: trackingContractId, rating: 6 })) !== null);

  await DB.Auth.signIn(recordClient._email, password);
  const workerReview = await DB.Reviews.create({
    contractId: trackingContractId, rating: 4, comment: 'Good work, minor delay.'
  });
  check('the client can review the freelancer on the same contract',
    workerReview.reviewer_id === recordClient.id &&
    workerReview.reviewee_id === freelancers[1].id);

  const reviewedWorker = await DB.Records.getWorkerRecord(freelancers[1].id);
  check('a review moves the public worker rating',
    !!reviewedWorker && reviewedWorker.summary.review_count === 1 &&
    reviewedWorker.summary.avg_rating === 4);

  const contractReviews = await DB.Reviews.getForContract(trackingContractId);
  check('a contract exposes both reviews',
    contractReviews.length === 2 &&
    contractReviews.some((r) => r.reviewer_id === recordClient.id) &&
    contractReviews.some((r) => r.reviewer_id === freelancers[1].id));

  check('a review needs a completed contract',
    await refuse(() => DB.Reviews.create({ contractId: 'missing-contract', rating: 5 })) !== null);

  await DB.Auth.signIn(freelancers[2]._email, password);
  check('a freelancer outside the contract cannot review it',
    await refuse(() => DB.Reviews.create({ contractId: trackingContractId, rating: 1 })) !== null);

  // --- shortlist: saved jobs and saved talent ----------------------------
  // Each shortlist is private to its owner, mirroring the per-user RLS
  // policies on `saved_jobs` and `saved_talent`.
  await DB.Auth.signIn(client._email, password);
  const inviteJob = await DB.Jobs.createJob({
    title: 'Catalog and invitation fixture project',
    description: 'A project used to verify invitations and the catalog flow end to end.',
    category: 'Excel Automation',
    job_type: 'fixed',
    budget_min: 400,
    budget_max: 600,
    estimated_duration: 'Less than 1 month',
    required_skills: ['Excel VBA']
  });

  await DB.Auth.signOut();
  check('a signed-out visitor cannot save a job',
    await refuse(() => DB.SavedJobs.toggle('demo-job-2')) !== null);

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('saving a job reports the saved state',
    (await DB.SavedJobs.toggle('demo-job-2')) === true);
  check('the saved job appears in the shortlist',
    (await DB.SavedJobs.list()).some((job) => job.id === 'demo-job-2'));

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('another freelancer sees an empty job shortlist',
    (await DB.SavedJobs.ids()).length === 0);

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('saving the same job twice removes it',
    (await DB.SavedJobs.toggle('demo-job-2')) === false);

  await DB.Auth.signIn(client._email, password);
  check('a client cannot save their own profile as talent',
    await refuse(() => DB.SavedTalent.save(client.id)) !== null);
  check('saving a freelancer reports the saved state',
    (await DB.SavedTalent.toggle(freelancers[2].id)) === true);
  const savedTalent = await DB.SavedTalent.list();
  check('the saved freelancer appears with a public profile',
    savedTalent.length === 1 && savedTalent[0].id === freelancers[2].id &&
    typeof savedTalent[0].full_name === 'string');

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('another user sees an empty talent shortlist',
    (await DB.SavedTalent.ids()).length === 0);

  // --- invitations (client -> freelancer, one per job) -------------------
  await DB.Auth.signIn(client._email, password);
  const invitation = await DB.Invitations.send(inviteJob.id, freelancers[2].id, 'You look like a strong fit.');
  check('a client can invite a freelancer to an open project',
    invitation.status === 'invited' && invitation.freelancer_id === freelancers[2].id);
  check('the same freelancer cannot be invited twice',
    await refuse(() => DB.Invitations.send(inviteJob.id, freelancers[2].id, 'Again')) !== null);
  check('a client cannot invite a client',
    await refuse(() => DB.Invitations.send(inviteJob.id, client.id, 'Self')) !== null);

  await DB.Auth.signIn(freelancers[2]._email, password);
  const received = await DB.Invitations.listReceived();
  check('the invited freelancer sees the invitation',
    received.length === 1 && received[0].id === invitation.id &&
    received[0].job && received[0].job.id === inviteJob.id);
  check('the invited freelancer cannot invite anyone',
    await refuse(() => DB.Invitations.send(inviteJob.id, freelancers[1].id, 'Nope')) !== null);

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('a freelancer who was not invited sees nothing',
    (await DB.Invitations.listReceived()).length === 0);
  check('a freelancer cannot answer another freelancer\'s invitation',
    await refuse(() => DB.Invitations.respond(invitation.id, 'accepted')) !== null);

  await DB.Auth.signIn(freelancers[2]._email, password);
  check('the invited freelancer can accept',
    (await DB.Invitations.respond(invitation.id, 'accepted')).status === 'accepted');
  check('an answered invitation cannot be answered again',
    await refuse(() => DB.Invitations.respond(invitation.id, 'declined')) !== null);
  check('an invitation can only be accepted or declined',
    await refuse(() => DB.Invitations.respond(invitation.id, 'hired')) !== null);

  await DB.Auth.signIn(client._email, password);
  const sentInvitations = await DB.Invitations.listSent();
  check('the client sees the invitation they sent with its answer',
    sentInvitations.length === 1 && sentInvitations[0].status === 'accepted' &&
    sentInvitations[0].freelancer && sentInvitations[0].freelancer.id === freelancers[2].id);

  // --- project catalog (freelancer-owned fixed-price packages) -----------
  check('a client cannot publish a catalog package',
    await refuse(() => DB.Catalog.create({
      title: 'Client package attempt', description: 'Clients cannot sell on the marketplace.',
      category: 'Excel Automation', tier: 'basic', price: 100, delivery_days: 5
    })) !== null);

  await DB.Auth.signIn(freelancers[2]._email, password);
  check('a package needs a real price',
    await refuse(() => DB.Catalog.create({
      title: 'Free dashboard', description: 'A package with no price at all.',
      category: 'Excel Automation', tier: 'basic', price: 0, delivery_days: 5
    })) !== null);
  check('a package needs a description of some substance',
    await refuse(() => DB.Catalog.create({
      title: 'Tiny description', description: 'Too short',
      category: 'Excel Automation', tier: 'basic', price: 100, delivery_days: 5
    })) !== null);
  check('a package tier must be basic, standard or premium',
    await refuse(() => DB.Catalog.create({
      title: 'Platinum package', description: 'A package with an unsupported tier value.',
      category: 'Excel Automation', tier: 'platinum', price: 100, delivery_days: 5
    })) !== null);

  const packageRow = await DB.Catalog.create({
    title: 'Excel KPI dashboard with monthly refresh',
    description: 'A single-file workbook with KPI cards, monthly refresh and a printable summary sheet.',
    category: 'Excel Automation',
    tier: 'standard',
    price: 320,
    delivery_days: 7,
    revisions: 2,
    skills: ['Excel VBA', 'Power Query']
  });
  check('a freelancer can publish a catalog package',
    packageRow.is_active === true && Number(packageRow.price) === 320 && packageRow.tier === 'standard');

  await DB.Auth.signOut();
  const publicCatalog = await DB.Catalog.list({ tier: 'standard' });
  check('the catalog lists an active package with its owner',
    publicCatalog.some((pkg) => pkg.id === packageRow.id && pkg.freelancer &&
      pkg.freelancer.id === freelancers[2].id));
  check('the catalog filters by tier',
    (await DB.Catalog.list({ tier: 'premium' })).every((pkg) => pkg.tier === 'premium'));

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('another freelancer cannot edit a package they do not own',
    await refuse(() => DB.Catalog.update(packageRow.id, { price: 1 })) !== null);
  check('another freelancer cannot remove a package they do not own',
    await refuse(() => DB.Catalog.remove(packageRow.id)) !== null);

  await DB.Auth.signIn(freelancers[2]._email, password);
  await DB.Catalog.update(packageRow.id, { is_active: false });
  check('a paused package leaves the public catalog',
    (await DB.Catalog.list({})).every((pkg) => pkg.id !== packageRow.id));
  check('a paused package stays in the owner list',
    (await DB.Catalog.listMine()).some((pkg) => pkg.id === packageRow.id && pkg.is_active === false));

  // --- in-app notifications ---------------------------------------------
  // Rows are written by the engine on the other party's behalf; a member may
  // only read and change their own.
  await DB.Auth.signIn(freelancers[0]._email, password);
  await DB.Proposals.submitProposal(inviteJob.id, 'Proposal that should notify the client.', 450, 6);

  await DB.Auth.signIn(client._email, password);
  const clientNotifications = await DB.Notifications.list(50);
  const proposalNote = clientNotifications.find((note) => note.type === 'proposal');
  check('a new proposal notifies the client',
    !!proposalNote && proposalNote.is_read === false && /proposal/i.test(proposalNote.title));
  check('the unread badge counts the new notification',
    (await DB.Notifications.unreadCount()) >= 1);
  check('the client can mark their own notification read',
    (await DB.Notifications.markRead(proposalNote.id)) === true);

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('a stranger cannot read another member\'s notifications',
    (await DB.Notifications.list(50)).every((note) => note.user_id === freelancers[1].id));
  check('a stranger cannot mark another member\'s notification read',
    await refuse(() => DB.Notifications.markRead(proposalNote.id)) !== null);
  check('a stranger cannot dismiss another member\'s notification',
    await refuse(() => DB.Notifications.remove(proposalNote.id)) !== null);

  await DB.Auth.signIn(client._email, password);
  await DB.Notifications.markAllRead();
  check('mark all read clears the unread count',
    (await DB.Notifications.unreadCount()) === 0);
  await DB.Notifications.remove(proposalNote.id);
  check('a dismissed notification is gone',
    (await DB.Notifications.list(50)).every((note) => note.id !== proposalNote.id));

  // --- contract messages -------------------------------------------------
  // Mirrors the public.messages RLS policies: only the two contract parties
  // may read or post, and the recipient is taken from the contract.
  await DB.Auth.signIn(freelancers[1]._email, password);
  await DB.Messages.send(trackingContractId, 'Here is the first draft of the workbook.');
  const partyMessages = await DB.Messages.list(trackingContractId);
  check('a contract party can post and read a message',
    partyMessages.length === 1 && partyMessages[0].sender_id === freelancers[1].id);
  check('the recipient is the other contract party',
    partyMessages[0].recipient_id === recordClient.id);
  check('an empty message is rejected',
    await refuse(() => DB.Messages.send(trackingContractId, '   ')) !== null);

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('a stranger sees no messages on a contract they are not on',
    (await DB.Messages.list(trackingContractId)).length === 0);
  check('a stranger cannot post to another contract',
    await refuse(() => DB.Messages.send(trackingContractId, 'I should not be here.')) !== null);

  await DB.Auth.signIn(recordClient._email, password);
  await DB.Messages.send(trackingContractId, 'Thanks, reviewing it now.');
  const clientView = await DB.Messages.list(trackingContractId);
  check('both parties see the full thread',
    clientView.length === 2 && clientView[1].sender_id === recordClient.id);

  // --- pre-hire interview inbox and post-hire continuity -----------------
  const interviewConversation = await DB.Messages.startConversation(
    reviewJob.id, freelancers[1].id, 'Could you walk me through your approach?'
  );
  check('a client can start a private interview for their own project',
    !!interviewConversation.id && interviewConversation.client_id === recordClient.id &&
    interviewConversation.freelancer_id === freelancers[1].id);
  const duplicateInterview = await DB.Messages.startConversation(
    reviewJob.id, freelancers[1].id
  );
  check('starting the same project interview twice reuses one conversation',
    duplicateInterview.id === interviewConversation.id);

  const clientInbox = await DB.Messages.listConversations();
  check('the client inbox lists the new interview thread',
    clientInbox.some((row) => row.id === interviewConversation.id &&
      row.other_user.id === freelancers[1].id && row.job.title === 'Proposal tracking end-to-end check'));

  await DB.Auth.signIn(freelancers[1]._email, password);
  const freelancerInbox = await DB.Messages.listConversations();
  check('the freelancer inbox shows the client opening message as unread',
    freelancerInbox.some((row) => row.id === interviewConversation.id && row.unread_count >= 1));
  const interviewView = await DB.Messages.listForConversation(interviewConversation.id);
  const openingMessage = interviewView.find((row) => row.body === 'Could you walk me through your approach?');
  check('the invited freelancer can read the private interview message',
    !!openingMessage && openingMessage.sender_id === recordClient.id);
  check('opening the thread records a read receipt',
    !!openingMessage?.read_at);
  await DB.Messages.sendToConversation(interviewConversation.id, 'I would structure the work in three milestones.');
  const freelancerReply = await DB.Messages.listForConversation(interviewConversation.id);
  const sentReply = freelancerReply.find((row) => row.body === 'I would structure the work in three milestones.');
  check('the freelancer can reply in the same interview thread',
    !!sentReply && sentReply.sender_id === freelancers[1].id);

  await DB.Auth.signIn(recordClient._email, password);
  const clientReplyView = await DB.Messages.listForConversation(interviewConversation.id);
  const receivedReply = clientReplyView.find((row) => row.body === 'I would structure the work in three milestones.');
  check('the client receives the freelancer reply and its read receipt',
    !!receivedReply && receivedReply.recipient_id === recordClient.id && !!receivedReply.read_at);
  const mergedContractThread = await DB.Messages.list(trackingContractId);
  check('the pre-hire interview remains part of the same post-hire contract thread',
    mergedContractThread.length === 4 &&
    mergedContractThread.some((row) => row.conversation_id === interviewConversation.id));

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('a freelancer with no proposal or invitation cannot start an interview',
    await refuse(() => DB.Messages.startConversation(reviewJob.id, recordClient.id)) !== null);
  check('a stranger cannot read a private interview thread',
    (await DB.Messages.listForConversation(interviewConversation.id)).length === 0);
  check('a stranger cannot send to a private interview thread',
    await refuse(() => DB.Messages.sendToConversation(interviewConversation.id, 'Private intrusion.')) !== null);

  // --- contract cancellation and disputes --------------------------------
  // cancel_contract() and raise_contract_dispute() are the only way an
  // engagement can leave 'active' without being completed. The rules mirror
  // the RPCs: the two parties (or an admin) only, active contracts only.
  await DB.Auth.signIn(recordClient._email, password);
  const disputeJob = await DB.Jobs.createJob({
    title: 'Dispute path check',
    description: 'A project used to verify that a contract can be put under review.',
    category: 'Web Engineering',
    job_type: 'fixed',
    budget_min: 120,
    required_skills: ['Testing']
  });
  await DB.Auth.signIn(freelancers[1]._email, password);
  const disputeProposal = await DB.Proposals.submitProposal(disputeJob.id, 'I can deliver this scope within a week.', 120, 7);
  await DB.Auth.signIn(recordClient._email, password);
  const disputeContractId = await DB.Contracts.acceptProposalAndHire(disputeProposal.id);

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('a stranger cannot cancel a contract they are not on',
    await refuse(() => DB.Contracts.cancelContract(disputeContractId)) !== null);
  check('a stranger cannot dispute a contract they are not on',
    await refuse(() => DB.Contracts.raiseDispute(disputeContractId)) !== null);

  await DB.Auth.signIn(freelancers[1]._email, password);
  const disputed = await DB.Contracts.raiseDispute(disputeContractId);
  check('the freelancer can put an active contract under review',
    !!disputed && disputed.status === 'disputed');
  check('a disputed contract keeps the job in progress',
    read(ctx, 'jobs').find((j) => j.id === disputeJob.id).status === 'in_progress');
  check('a disputed contract cannot be disputed twice',
    await refuse(() => DB.Contracts.raiseDispute(disputeContractId)) !== null);
  check('a disputed contract cannot be cancelled',
    await refuse(() => DB.Contracts.cancelContract(disputeContractId)) !== null);

  await DB.Auth.signIn(recordClient._email, password);
  const cancelJobRecord = await DB.Jobs.createJob({
    title: 'Cancellation path check',
    description: 'A project used to verify that either party can stop an engagement.',
    category: 'Web Engineering',
    job_type: 'fixed',
    budget_min: 90,
    required_skills: ['Testing']
  });
  await DB.Auth.signIn(freelancers[0]._email, password);
  const cancelProposal = await DB.Proposals.submitProposal(cancelJobRecord.id, 'I can deliver this small scope quickly.', 90, 5);
  await DB.Auth.signIn(recordClient._email, password);
  const cancelContractId = await DB.Contracts.acceptProposalAndHire(cancelProposal.id);

  const cancelled = await DB.Contracts.cancelContract(cancelContractId);
  check('the client can cancel an active contract',
    !!cancelled && cancelled.status === 'cancelled');
  check('cancelling the contract also closes the job',
    read(ctx, 'jobs').find((j) => j.id === cancelJobRecord.id).status === 'cancelled');
  check('a cancelled contract cannot be cancelled twice',
    await refuse(() => DB.Contracts.cancelContract(cancelContractId)) !== null);
  check('a cancelled contract cannot be completed',
    await refuse(() => DB.Contracts.completeContract(cancelContractId)) !== null);
  check('a cancelled contract cannot be disputed',
    await refuse(() => DB.Contracts.raiseDispute(cancelContractId)) !== null);

  // --- dispute records and job reports -----------------------------------
  // open_contract_dispute() carries the reason; resolve_dispute() is admin-only
  // and is the only path out of 'disputed'. A report is a public write that
  // only an admin reads. Neither moves money.
  await DB.Auth.signIn(recordClient._email, password);
  const caseJob = await DB.Jobs.createJob({
    title: 'Dispute record check',
    description: 'A project used to verify the written dispute record and its outcome.',
    category: 'Web Engineering',
    job_type: 'fixed',
    budget_min: 150,
    required_skills: ['Testing']
  });
  await DB.Auth.signIn(freelancers[0]._email, password);
  const caseProposal = await DB.Proposals.submitProposal(caseJob.id, 'I can deliver this scope within a week.', 150, 6);
  await DB.Auth.signIn(recordClient._email, password);
  const caseContractId = await DB.Contracts.acceptProposalAndHire(caseProposal.id);

  check('a dispute with a short reason is refused',
    await refuse(() => DB.Disputes.open(caseContractId, 'too short')) !== null);

  await DB.Auth.signIn(freelancers[0]._email, password);
  const caseId = await DB.Disputes.open(
    caseContractId,
    'The delivered files do not match the agreed scope and one page is missing.'
  );
  check('a party can open a dispute with a written reason',
    typeof caseId === 'string' && caseId.startsWith('dispute-'));
  check('the contract moves to disputed',
    read(ctx, 'contracts').find((c) => c.id === caseContractId).status === 'disputed');
  check('the job stays in progress',
    read(ctx, 'jobs').find((j) => j.id === caseJob.id).status === 'in_progress');

  const caseRows = await DB.Disputes.listForContract(caseContractId);
  check('both parties can read the written case',
    caseRows.length === 1 && /do not match/.test(caseRows[0].reason));
  check('the other party is notified about the case',
    read(ctx, 'notifications').some((n) => n.user_id === recordClient.id && n.type === 'dispute'));

  await DB.Auth.signIn(freelancers[2]._email, password);
  check('a stranger cannot read another contract dispute',
    (await DB.Disputes.listForContract(caseContractId)).length === 0);

  await DB.Auth.signIn(recordClient._email, password);
  check('a second open case is refused',
    await refuse(() => DB.Disputes.open(
      caseContractId,
      'A second complaint about the same contract is not a new case.'
    )) !== null);
  check('a non-admin cannot resolve a dispute',
    await refuse(() => DB.Disputes.resolve(caseId, 'split', 'A reasonable split of the work.')) !== null);

  // Promote a member the way the provisioning step does, then act as them.
  write(ctx, 'profiles', read(ctx, 'profiles').map((p) =>
    p.id === freelancers[2].id ? Object.assign({}, p, { role: 'admin' }) : p));
  await DB.Auth.signIn(freelancers[2]._email, password);
  const openCases = await DB.Disputes.listOpen();
  check('the admin sees the open case', openCases.some((c) => c.id === caseId));
  check('an admin cannot resolve without a note',
    await refuse(() => DB.Disputes.resolve(caseId, 'split', '')) !== null);

  const resolvedCase = await DB.Disputes.resolve(caseId, 'split', 'Both sides supplied evidence; the work stops here.');
  check('an admin can resolve a dispute', resolvedCase === caseId);
  check('a resolved dispute ends the contract as cancelled',
    read(ctx, 'contracts').find((c) => c.id === caseContractId).status === 'cancelled');
  check('a closed dispute cannot be resolved twice',
    await refuse(() => DB.Disputes.resolve(caseId, 'split', 'Trying to resolve it again.')) !== null);

  // A page cached before the written case existed still calls the no-reason
  // entry point; it must leave a case behind or the contract cannot be closed.
  await DB.Auth.signIn(recordClient._email, password);
  const legacyJob = await DB.Jobs.createJob({
    title: 'Legacy dispute path',
    description: 'A project used to verify the no-reason dispute entry point.',
    category: 'Web Engineering',
    job_type: 'fixed',
    budget_min: 120,
    required_skills: ['Testing']
  });
  await DB.Auth.signIn(freelancers[0]._email, password);
  const legacyProposal = await DB.Proposals.submitProposal(legacyJob.id, 'I can deliver this small scope.', 120, 5);
  await DB.Auth.signIn(recordClient._email, password);
  const legacyContractId = await DB.Contracts.acceptProposalAndHire(legacyProposal.id);
  await DB.Auth.signIn(freelancers[0]._email, password);
  await DB.Contracts.raiseDispute(legacyContractId);
  const legacyCases = await DB.Disputes.listForContract(legacyContractId);
  check('the legacy no-reason call leaves a resolvable case',
    legacyCases.length === 1 && legacyCases[0].reason.length >= 20);

  // Job reports: anyone may write one; only an admin reads the queue.
  await DB.Auth.signOut();
  check('a report needs a reason of at least 10 characters',
    await refuse(() => DB.Reports.create({ jobId: caseJob.id, reason: 'short' })) !== null);
  check('a report needs a real project',
    await refuse(() => DB.Reports.create({
      jobId: 'job-does-not-exist',
      reason: 'This project asks for money upfront.'
    })) !== null);
  check('a signed-out visitor can report a project',
    (await DB.Reports.create({
      jobId: caseJob.id,
      reason: 'This project asks for an upfront payment before any work.'
    })) === true);

  await DB.Auth.signIn(recordClient._email, password);
  check('a non-admin gets an empty report queue', (await DB.Reports.list()).length === 0);

  await DB.Auth.signIn(freelancers[2]._email, password);
  const reportQueue = await DB.Reports.list();
  check('the admin sees the report queue', reportQueue.length === 1);
  check('an admin can mark a report reviewed',
    (await DB.Reports.setStatus(reportQueue[0].id, 'reviewed')) === true);
  check('the reviewed status is stored',
    read(ctx, 'job_reports')[0].status === 'reviewed');
  check('an unknown report status is refused',
    await refuse(() => DB.Reports.setStatus(reportQueue[0].id, 'ignored')) !== null);

  // ---- Email preference (profile consent flag) ---------------------------
  // The flag decides whether a notification is also emailed. If the offline
  // engine loses it, a member who opted out keeps getting mail on the fallback
  // path, and the editor shows the wrong state on reopen.
  const optOutUser = await DB.Auth.signUp(
    `optout-${Date.now()}@gahonsh.test`, 'Passw0rd!', 'Opt Out Tester', 'freelancer'
  );
  check('a new profile starts with email notifications on',
    optOutUser.profile.email_notifications === true);

  const afterOptOut = await DB.Profiles.updateMyProfile({ email_notifications: false });
  check('opting out is saved on the profile', afterOptOut.email_notifications === false);
  check('opting out survives a re-read',
    (await DB.Profiles.getMyProfile()).email_notifications === false);

  const afterOptIn = await DB.Profiles.updateMyProfile({ email_notifications: true });
  check('opting back in is saved', afterOptIn.email_notifications === true);

  const coerced = await DB.Profiles.updateMyProfile({ email_notifications: 'yes' });
  check('a non-boolean opt-in value is coerced, never stored as a string',
    coerced.email_notifications === false);

  const optedOutPublicRow = (await DB.Profiles.getPublicFreelancers({}))
    .find((p) => p.id === optOutUser.profile.id);
  check('the public directory does not expose the preference',
    !!optedOutPublicRow && !('email_notifications' in optedOutPublicRow));

  // --- verification requests ---------------------------------------------
  // The admin queue and the self-approval rule have to match the SQL trigger,
  // or the offline build lets a member hand themselves a verified badge.
  await DB.Auth.signOut();
  check('anonymous visitors cannot request verification',
    await refuse(() => DB.Verification.request({ method: 'video_call' })) !== null);

  await DB.Auth.signIn(freelancers[0]._email, password);
  const verificationRequest = await DB.Verification.request({ method: 'video_call', reference: 'Call booked' });
  check('a member can request verification', !!verificationRequest && verificationRequest.status === 'pending');
  check('a second open request is refused',
    await refuse(() => DB.Verification.request({ method: 'portfolio_review' })) !== null);
  check('a member cannot decide their own request',
    await refuse(() => DB.Verification.decide(verificationRequest.id, true)) !== null);
  check('a non-admin gets an empty review queue',
    (await DB.Verification.listPending()).length === 0);
  check('a member sees only their own requests',
    (await DB.Verification.mine()).length === 1);

  // Promote a member the way the provisioning step does, then act as them.
  const adminId = freelancers[2].id;
  write(ctx, 'profiles', read(ctx, 'profiles').map((p) =>
    p.id === adminId ? Object.assign({}, p, { role: 'admin' }) : p));
  await DB.Auth.signIn(freelancers[2]._email, password);
  check('the admin sees the queue', (await DB.Verification.listPending()).length === 1);
  check('an admin cannot reject without a reason',
    await refuse(() => DB.Verification.decide(verificationRequest.id, false, '')) !== null);

  const approved = await DB.Verification.decide(verificationRequest.id, true);
  check('an admin can approve a request', approved.status === 'approved');
  check('approval flips the verified flag',
    read(ctx, 'profiles').find((p) => p.id === freelancers[0].id).is_verified === true);
  check('a decided request cannot be decided twice',
    await refuse(() => DB.Verification.decide(verificationRequest.id, true)) !== null);

  // --- hourly timesheets --------------------------------------------------
  await DB.Auth.signIn(client._email, password);
  const hourlyJob = await DB.Jobs.createJob({
    title: 'Hourly data clean-up',
    description: 'Clean a year of sales exports and keep the workbook tidy each week.',
    category: 'Data Entry',
    job_type: 'hourly',
    budget_min: 0,
    hourly_rate_min: 400,
    hourly_rate_max: 700
  });
  check('an hourly project keeps its type', hourlyJob.job_type === 'hourly');

  await DB.Auth.signIn(freelancers[0]._email, password);
  const hourlyProposal = await DB.Proposals.submitProposal(hourlyJob.id, 'I can clean this workbook every week.', 500, 30);
  await DB.Auth.signIn(client._email, password);
  const hourlyContractId = await DB.Contracts.acceptProposalAndHire(hourlyProposal.id);

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  check('the client cannot log hours',
    await refuse(() => DB.Timesheets.log({ contractId: hourlyContractId, workDate: today, hours: 4 })) !== null);

  await DB.Auth.signIn(freelancers[0]._email, password);
  const entry = await DB.Timesheets.log({ contractId: hourlyContractId, workDate: today, hours: 6.5 });
  check('the freelancer can log a day of hours', !!entry && entry.status === 'submitted');
  check('a second entry for the same day is refused',
    await refuse(() => DB.Timesheets.log({ contractId: hourlyContractId, workDate: today, hours: 2 })) !== null);
  check('a future day is refused',
    await refuse(() => DB.Timesheets.log({ contractId: hourlyContractId, workDate: tomorrow, hours: 2 })) !== null);
  check('more than a day of hours is refused',
    await refuse(() => DB.Timesheets.log({ contractId: hourlyContractId, workDate: '2026-01-05', hours: 30 })) !== null);
  check('hours cannot be logged on a fixed-price contract',
    await refuse(() => DB.Timesheets.log({ contractId: recordContractId, workDate: today, hours: 2 })) !== null);
  check('the freelancer cannot approve their own hours',
    await refuse(() => DB.Timesheets.decide(entry.id, true)) !== null);

  await DB.Auth.signIn(client._email, password);
  const approvedEntry = await DB.Timesheets.decide(entry.id, true);
  check('the client can approve the day', approvedEntry.status === 'approved');
  check('the approval records who decided', approvedEntry.reviewed_by === client.id);

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('approved hours cannot be withdrawn',
    await refuse(() => DB.Timesheets.remove(entry.id)) !== null);
  check('the contract keeps the approved day',
    (await DB.Timesheets.list(hourlyContractId)).filter((t) => t.status === 'approved').length === 1);

  // --- saved searches (job alerts) ---------------------------------------
  await DB.Auth.signIn(freelancers[0]._email, password);
  const alert = await DB.JobAlerts.create({
    name: 'Excel alerts', search_text: 'Excel', category: 'Excel Automation',
    job_type: 'fixed', experience_level: 'intermediate'
  });
  check('a member can save a search', !!alert.id);
  check('a blank search name is refused',
    await refuse(() => DB.JobAlerts.create({ name: '   ' })) !== null);

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('a saved search is private to its owner',
    (await DB.JobAlerts.list()).every((row) => row.user_id !== freelancers[0].id));
  await DB.JobAlerts.remove(alert.id);
  await DB.Auth.signIn(freelancers[0]._email, password);
  check("a member cannot delete another member's search",
    (await DB.JobAlerts.list()).some((row) => row.id === alert.id));

  await DB.Auth.signIn(client._email, password);
  const alertJob = await DB.Jobs.createJob({
    title: 'Excel automation for payroll',
    description: 'Build an Excel workbook that imports payroll data and validates every row.',
    category: 'Excel Automation', job_type: 'fixed', experience_level: 'intermediate',
    budget_min: 500, budget_max: 900, required_skills: ['Excel', 'VBA']
  });
  await DB.Auth.signIn(freelancers[0]._email, password);
  const alertNotes = (await DB.Notifications.list())
    .filter((n) => n.type === 'job_alert' && n.link === 'job-details.html?id=' + alertJob.id);
  check('a matching job alerts the saved search owner', alertNotes.length === 1);
  check('the alert links to the job', alertNotes[0].link.startsWith('job-details.html?id='));

  // A second matching search must not double the alert.
  await DB.JobAlerts.create({ name: 'All Excel work', category: 'Excel Automation' });
  await DB.Auth.signIn(client._email, password);
  const alertJob2 = await DB.Jobs.createJob({
    title: 'Excel dashboard refresh',
    description: 'Refresh an Excel dashboard that summarises monthly sales by region.',
    category: 'Excel Automation', job_type: 'fixed', experience_level: 'intermediate',
    budget_min: 400, budget_max: 700, required_skills: ['Excel']
  });
  await DB.Auth.signIn(freelancers[0]._email, password);
  check('one alert per member per job even with two matching searches',
    (await DB.Notifications.list())
      .filter((n) => n.type === 'job_alert' && n.link === 'job-details.html?id=' + alertJob2.id).length === 1);

  // Paused searches write nothing.
  for (const row of await DB.JobAlerts.list()) {
    await DB.JobAlerts.setActive(row.id, false);
  }
  await DB.Auth.signIn(client._email, password);
  const pausedJob = await DB.Jobs.createJob({
    title: 'Excel invoice template',
    description: 'A reusable Excel invoice template with formulas and a print layout.',
    category: 'Excel Automation', job_type: 'fixed', experience_level: 'intermediate',
    budget_min: 200, budget_max: 400, required_skills: ['Excel']
  });
  await DB.Auth.signIn(freelancers[0]._email, password);
  check('a paused search writes no alert',
    (await DB.Notifications.list())
      .filter((n) => n.type === 'job_alert' && n.link === 'job-details.html?id=' + pausedJob.id).length === 0);

  // The client's own search never alerts them about their own post.
  await DB.Auth.signIn(client._email, password);
  await DB.JobAlerts.create({ name: 'My own posts', category: 'Excel Automation' });
  const ownJob = await DB.Jobs.createJob({
    title: 'Excel model for budgeting',
    description: 'Build a budgeting model in Excel with three scenarios and a summary tab.',
    category: 'Excel Automation', job_type: 'fixed', experience_level: 'intermediate',
    budget_min: 600, budget_max: 1200, required_skills: ['Excel']
  });
  check('a client is not alerted about their own job',
    (await DB.Notifications.list())
      .filter((n) => n.type === 'job_alert' && n.link === 'job-details.html?id=' + ownJob.id).length === 0);

  // --- support tickets ----------------------------------------------------
  await DB.Auth.signIn(freelancers[0]._email, password);
  const ticket = await DB.Support.open({
    subject: 'Cannot upload my resume',
    category: 'Profile',
    body: 'The PDF upload fails with a network error every time I try it.'
  });
  check('a member can open a support ticket', !!ticket.id && ticket.status === 'open');
  check('a subject shorter than five characters is refused',
    await refuse(() => DB.Support.open({ subject: 'Hi', body: 'This body is long enough to pass.' })) !== null);
  check('a short message is refused',
    await refuse(() => DB.Support.open({ subject: 'A real subject', body: 'short' })) !== null);
  const firstThread = await DB.Support.messages(ticket.id);
  check('the opening message is stored with the ticket',
    firstThread.length === 1 && firstThread[0].is_staff === false);

  await DB.Auth.signIn(freelancers[1]._email, password);
  check('another member cannot read the thread',
    (await DB.Support.list()).every((row) => row.id !== ticket.id));
  check('another member cannot read its messages',
    (await DB.Support.messages(ticket.id)).length === 0);
  check('another member cannot reply',
    await refuse(() => DB.Support.reply(ticket.id, 'I am not part of this thread.')) !== null);
  check('another member cannot close it',
    await refuse(() => DB.Support.close(ticket.id)) !== null);

  // The owner account is created here because the demo set has no admin.
  await DB.Auth.signUp('owner.audit@example.com', password, 'Owner Audit');
  const auditProfiles = read(ctx, 'profiles');
  auditProfiles.find((row) => row._email === 'owner.audit@example.com').role = 'admin';
  write(ctx, 'profiles', auditProfiles);
  const staffReply = await DB.Support.reply(ticket.id, 'Please try a smaller PDF; the limit is 25 MB.');
  check('the owner can reply', !!staffReply.id && staffReply.is_staff === true);
  check('a staff reply moves the ticket to answered',
    (await DB.Support.list()).find((row) => row.id === ticket.id).status === 'answered');

  await DB.Auth.signIn(freelancers[0]._email, password);
  check('the member is told about the reply',
    (await DB.Notifications.list()).some((n) => n.type === 'support' && /replied/.test(n.title)));
  const memberReply = await DB.Support.reply(ticket.id, 'The smaller file worked, thank you.');
  check('a member reply reopens the ticket and is not staff',
    memberReply.is_staff === false &&
    (await DB.Support.list()).find((row) => row.id === ticket.id).status === 'open');
  await DB.Support.close(ticket.id);
  check('the member can close their own ticket',
    (await DB.Support.list()).find((row) => row.id === ticket.id).status === 'closed');
  check('a closed ticket refuses another reply',
    await refuse(() => DB.Support.reply(ticket.id, 'One more thing after closing.')) !== null);

  // --- payment ledger (record only) ---------------------------------------
  check('a member cannot record a payment',
    await refuse(() => DB.Payments.record({ contractId: hourlyContractId, amount: 1000, method: 'upi' })) !== null);

  await DB.Auth.signIn('owner.audit@example.com', password);
  const payment = await DB.Payments.record({
    contractId: hourlyContractId, amount: 1000, method: 'upi', reference: 'UPI-8891'
  });
  check('the owner can record a payment', !!payment.id && payment.status === 'recorded');
  check('the ledger stores the 2% fee and the net amount',
    payment.platform_fee === 20 && payment.net_amount === 980);
  check('the parties come from the contract',
    payment.client_id === client.id && payment.freelancer_id === freelancers[0].id);
  check('a zero amount is refused',
    await refuse(() => DB.Payments.record({ contractId: hourlyContractId, amount: 0, method: 'upi' })) !== null);
  check('an unknown method is refused',
    await refuse(() => DB.Payments.record({ contractId: hourlyContractId, amount: 100, method: 'crypto' })) !== null);

  await DB.Auth.signIn(client._email, password);
  check('the client reads their own payment',
    (await DB.Payments.list()).some((row) => row.id === payment.id));
  await DB.Auth.signIn(freelancers[1]._email, password);
  check('a stranger reads no payment',
    (await DB.Payments.list()).every((row) => row.id !== payment.id));
  await DB.Auth.signIn(freelancers[0]._email, password);
  check('the freelancer is told a payment was recorded',
    (await DB.Notifications.list()).some((n) => n.type === 'payment'));

  // --- owner media library -----------------------------------------------
  // The table is admin-only in SQL. The offline engine has to return the same
  // empty list to a member and refuse every write, not just hide the buttons.
  await DB.Auth.signIn(client._email, password);
  check('a member sees no media library rows', (await DB.Media.list()).length === 0);
  check('a member cannot add a media row',
    await refuse(() => DB.Media.add({ url: 'https://example.com/client.png', caption: 'Client image' })) !== null);
  check('a member cannot remove a media row',
    await refuse(() => DB.Media.remove('media-does-not-exist')) !== null);

  await DB.Auth.signIn('owner.audit@example.com', password);
  const mediaRow = await DB.Media.add({ url: 'https://example.com/owner.png', caption: 'Owner image' });
  check('the owner can add a media row', !!mediaRow.id && mediaRow.url === 'https://example.com/owner.png');
  check('the media row records the owner', mediaRow.created_by === (await DB.Auth.getCurrentUser()).id);
  check('a non-http media URL is refused',
    await refuse(() => DB.Media.add({ url: 'javascript:alert(1)', caption: 'Bad' })) !== null);
  check('a caption over 300 characters is refused',
    await refuse(() => DB.Media.add({ url: 'https://example.com/long.png', caption: 'x'.repeat(301) })) !== null);
  check('the owner sees the row in the library', (await DB.Media.list()).length === 1);
  await DB.Media.remove(mediaRow.id);
  check('the owner can remove a media row', (await DB.Media.list()).length === 0);
  check('removing a missing media row is refused',
    await refuse(() => DB.Media.remove(mediaRow.id)) !== null);

  await DB.Auth.signOut();
  check('a signed-out visitor sees no hours',
    (await DB.Timesheets.list(hourlyContractId)).length === 0);

  // --- supabase-client.js must survive a blocked SDK -----------------------
  // The CDN load used to reject `_initPromise`, so every later call threw
  // "Cannot read properties of undefined (reading 'createClient')" and the page
  // never reached the local engine. `getClient()` has to answer null instead.
  const warnings = [];
  const sdk = makeClientContext(warnings);
  let threw = null;
  let firstClient;
  let secondClient;
  try {
    firstClient = await sdk.GahonshDB.getClient();
    secondClient = await sdk.GahonshDB.getClient();
  } catch (e) { threw = e.message || String(e); }
  check('a blocked SDK does not throw out of getClient()', threw === null, threw || '');
  check('a blocked SDK resolves to the local engine (null client)',
    firstClient === null && secondClient === null);
  check('a blocked SDK reports the final CDN failure once',
    warnings.filter((w) => /could not be loaded from either CDN/.test(w)).length === 1,
    warnings.join(' | '));

  // --- a blocked SDK must not hide an active contract ---------------------
  // Live contract reads skip the reachability probe so a paused project cannot
  // show per-browser demo contracts. That gate also ignored a missing client,
  // and the remote read answers `[]` without throwing — so the portal told a
  // signed-in member "no contracts" while the local engine held their contract.
  const degraded = makeDegradedPageContext([]);
  const degradedDB = degraded.GahonshDB;
  const degradedLocal = degraded.GahonshLocal;
  const degradedPassword = degradedLocal._demoPassword;
  await degradedLocal.Auth.signIn('aditya@freelancer.demo', degradedPassword);
  const degradedProposal = await degradedLocal.Proposals.submitProposal(
    'demo-job-1', 'A proposal that becomes the contract the portal must still list.', 480, 7);
  await degradedLocal.Auth.signIn('apex@client.demo', degradedPassword);
  const degradedContractId = await degradedLocal.Contracts.acceptProposalAndHire(degradedProposal.id);
  const degradedContracts = await degradedDB.Contracts.getMyContracts();
  const degradedByJob = await degradedDB.Contracts.getContractForJob('demo-job-1');
  check('a blocked SDK still lists the member\'s local contract',
    degradedContracts.length === 1 && degradedContracts[0].id === degradedContractId,
    JSON.stringify(degradedContracts.map((c) => c.id)));
  check('a blocked SDK still resolves a contract for a job',
    Boolean(degradedByJob) && degradedByJob.id === degradedContractId,
    degradedByJob ? degradedByJob.id : 'null');
  check('the forced live contract read still requires a client',
    /liveContractsRead\s*=[\s\S]{0,220}hasClient/.test(readFileSync(CLIENT, 'utf8')));

  // --- a paused project must not hide an active contract ------------------
  // The forced live contract read also ran when the SDK was present but the
  // project held no session. `getUser()` then answers "Auth session missing!"
  // without throwing, so `getMyContracts()` returned `[]` and the portal
  // painted "No contracts yet" over the contract the local engine held — the
  // production project is paused, so that was the state of every visit.
  const noSession = makeSdkPageContext(null);
  const noSessionLocal = noSession.GahonshLocal;
  const noSessionPassword = noSessionLocal._demoPassword;
  await noSessionLocal.Auth.signIn('aditya@freelancer.demo', noSessionPassword);
  const noSessionProposal = await noSessionLocal.Proposals.submitProposal(
    'demo-job-1', 'A proposal that becomes the contract the paused-project portal must still list.', 480, 7);
  await noSessionLocal.Auth.signIn('apex@client.demo', noSessionPassword);
  const noSessionContractId = await noSessionLocal.Contracts.acceptProposalAndHire(noSessionProposal.id);
  const noSessionContracts = await noSession.GahonshDB.Contracts.getMyContracts();
  const noSessionByJob = await noSession.GahonshDB.Contracts.getContractForJob('demo-job-1');
  check('a project with no session still lists the member\'s local contract',
    noSessionContracts.length === 1 && noSessionContracts[0].id === noSessionContractId,
    JSON.stringify(noSessionContracts.map((c) => c.id)));
  check('a project with no session still resolves a contract for a job',
    Boolean(noSessionByJob) && noSessionByJob.id === noSessionContractId,
    noSessionByJob ? noSessionByJob.id : 'null');

  // The other direction: a member the project *does* know must not be handed
  // this browser's local rows when the live read fails. The read has to surface
  // so the portal can show its error card and offer Retry.
  const withSession = makeSdkPageContext({ user: { id: 'remote-user-1' } });
  const withSessionLocal = withSession.GahonshLocal;
  const withSessionPassword = withSessionLocal._demoPassword;
  await withSessionLocal.Auth.signIn('aditya@freelancer.demo', withSessionPassword);
  const withSessionProposal = await withSessionLocal.Proposals.submitProposal(
    'demo-job-1', 'A proposal that becomes the contract a signed-in member must read live.', 480, 7);
  await withSessionLocal.Auth.signIn('apex@client.demo', withSessionPassword);
  await withSessionLocal.Contracts.acceptProposalAndHire(withSessionProposal.id);
  check('a signed-in member\'s contract read still goes live and surfaces the failure',
    await refuse(() => withSession.GahonshDB.Contracts.getMyContracts()) !== null);
  check('the contract read is skipped only when the project has no session',
    /contractsNeedSession[\s\S]{0,220}!liveContractsRead/.test(readFileSync(CLIENT, 'utf8')));

  if (failures.length) {
    console.error('\nlocal engine check failed: ' + failures.length + ' case(s).');
    process.exit(1);
  }
  console.log('\nlocal engine check passed: ' + checks + ' authorization case(s) verified.');
})();
