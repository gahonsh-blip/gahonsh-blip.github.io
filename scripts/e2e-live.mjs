#!/usr/bin/env node
/**
 * End-to-end run against the deployed project: two real accounts, the whole
 * record flow, and the negative cases that matter.
 *
 *   E2E_SIGNUP=1 node scripts/e2e-live.mjs      # creates two disposable accounts
 *   E2E_CLIENT_EMAIL=… E2E_CLIENT_PASSWORD=… \
 *   E2E_FREELANCER_EMAIL=… E2E_FREELANCER_PASSWORD=… node scripts/e2e-live.mjs
 *
 * It writes to the live database, so it is not part of `npm test`. The accounts
 * are disposable; delete them from the dashboard when the run is done.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const CONFIG = readFileSync('supabase-config.js', 'utf8');
const URL = (CONFIG.match(/GAHONSH_PRODUCTION_URL = "([^"]+)"/) || [])[1];
const KEY = (CONFIG.match(/GAHONSH_PUBLISHABLE_KEY = "([^"]+)"/) || [])[1];
if (!URL || !KEY) { console.error('project URL or key not found in supabase-config.js'); process.exit(1); }

let failures = 0;
let passes = 0;
const step = (name, ok, detail = '') => {
    if (ok) passes += 1; else failures += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

async function req(method, path, body, token, extra = {}) {
    const res = await fetch(`${URL}${path}`, {
        method,
        headers: {
            apikey: KEY,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'Content-Type': 'application/json',
            ...extra,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, json };
}

const rest = (method, path, body, token, extra) => req(method, `/rest/v1/${path}`, body, token, extra);
const rpc = (name, args, token) => rest('POST', `rpc/${name}`, args, token);

async function signUp(email, password, fullName, role) {
    return req('POST', '/auth/v1/signup', {
        email, password, data: { full_name: fullName, role },
    });
}

async function signIn(email, password) {
    const r = await req('POST', '/auth/v1/token?grant_type=password', { email, password });
    return r.json?.access_token || null;
}

const stamp = Date.now().toString(36);
let catalogPackageId = null;
let catalogRequestJobId = null;
let catalogInvitationId = null;
const password = 'E2e-' + stamp + '-pass!';
let clientEmail = process.env.E2E_CLIENT_EMAIL;
let clientPass = process.env.E2E_CLIENT_PASSWORD;
let freeEmail = process.env.E2E_FREELANCER_EMAIL;
let freePass = process.env.E2E_FREELANCER_PASSWORD;

if (process.env.E2E_SIGNUP === '1') {
    clientEmail = `e2e.client.${stamp}@example.com`;
    freeEmail = `e2e.freelancer.${stamp}@example.com`;
    clientPass = password;
    freePass = password;

    const c = await signUp(clientEmail, clientPass, 'E2E Client', 'client');
    step('client signup', [200, 201].includes(c.status), `HTTP ${c.status} ${c.json?.msg || c.json?.message || ''}`);
    const f = await signUp(freeEmail, freePass, 'E2E Freelancer', 'freelancer');
    step('freelancer signup', [200, 201].includes(f.status), `HTTP ${f.status} ${f.json?.msg || f.json?.message || ''}`);

    writeFileSync('.e2e-credentials.json', JSON.stringify({
        client: { email: clientEmail, password: clientPass },
        freelancer: { email: freeEmail, password: freePass },
    }, null, 2));

    if (!c.json?.access_token && !f.json?.access_token) {
        console.log('\nSignup returned no session: email confirmation is enabled on the project.');
        console.log('Disable it (Authentication -> Providers -> Email -> Confirm email) or confirm both');
        console.log('addresses, then run with E2E_CLIENT_EMAIL / E2E_FREELANCER_EMAIL and passwords.');
        process.exit(2);
    }
}

const clientToken = await signIn(clientEmail, clientPass);
const freeToken = await signIn(freeEmail, freePass);
step('client sign in', !!clientToken);
step('freelancer sign in', !!freeToken);
if (!clientToken || !freeToken) process.exit(2);

const me = async (token) => (await req('GET', '/auth/v1/user', undefined, token)).json;
const clientUser = await me(clientToken);
const freeUser = await me(freeToken);
step('the two accounts are distinct', clientUser.id !== freeUser.id);

const cProfile = (await rest('GET', `profiles?id=eq.${clientUser.id}&select=id,role,is_verified`, null, clientToken)).json?.[0];
const fProfile = (await rest('GET', `profiles?id=eq.${freeUser.id}&select=id,role,is_verified`, null, freeToken)).json?.[0];
step('signup metadata set the client role', cProfile?.role === 'client', `role=${cProfile?.role}`);
step('signup metadata set the freelancer role', fProfile?.role === 'freelancer', `role=${fProfile?.role}`);
step('a new account is not auto-verified', cProfile?.is_verified === false && fProfile?.is_verified === false);

// --- Project Catalog request ---------------------------------------------
const catalogPackage = {
    freelancer_id: freeUser.id,
    title: `E2E Catalog package ${stamp}`,
    description: 'A temporary scoped package used to test the catalog request journey.',
    deliverables: 'A tested deliverable, editable source file and concise handover notes.',
    exclusions: 'Paid third-party licences and any new features outside this agreed scope.',
    client_requirements: 'Provide the source material and the required business rules before work starts.',
    category: 'E2E Catalog Test',
    tier: 'standard',
    price: 19.99,
    delivery_days: 5,
    revisions: 2,
    skills: ['E2E', 'QA'],
    is_active: true,
};
const createdPackage = await rest('POST', 'service_packages', catalogPackage, freeToken, { Prefer: 'return=representation' });
catalogPackageId = createdPackage.json?.[0]?.id || null;
step('freelancer publishes a scoped package with cents precision',
    createdPackage.status === 201 && !!catalogPackageId, `HTTP ${createdPackage.status}`);

const publicPackage = await rest('GET',
    `service_packages?id=eq.${catalogPackageId}&select=id,title,deliverables,exclusions,client_requirements,price`,
    null, null);
step('signed-out visitor can read the active package and its scope',
    publicPackage.status === 200 && publicPackage.json?.[0]?.deliverables === catalogPackage.deliverables
        && Number(publicPackage.json?.[0]?.price) === 19.99,
    `HTTP ${publicPackage.status}`);

const packageRequestJob = {
    client_id: clientUser.id,
    title: catalogPackage.title,
    description: [
        catalogPackage.description,
        'Included deliverables: ' + catalogPackage.deliverables,
        'Not included: ' + catalogPackage.exclusions,
        'Client requirements: ' + catalogPackage.client_requirements,
    ].join('\n\n'),
    category: catalogPackage.category,
    required_skills: catalogPackage.skills,
    job_type: 'fixed',
    budget_min: catalogPackage.price,
    status: 'open',
};
const packageJobResult = await rest('POST', 'jobs', packageRequestJob, clientToken, { Prefer: 'return=representation' });
catalogRequestJobId = packageJobResult.json?.[0]?.id || null;
step('client can request a package at its exact sub-$20 price',
    packageJobResult.status === 201 && !!catalogRequestJobId
        && Number(packageJobResult.json?.[0]?.budget_min) === 19.99,
    `HTTP ${packageJobResult.status}`);

const packageInvitation = await rest('POST', 'invitations', {
    job_id: catalogRequestJobId,
    client_id: clientUser.id,
    freelancer_id: freeUser.id,
    message: 'Temporary E2E request for your published package. Please review the scoped brief.',
}, clientToken, { Prefer: 'return=representation' });
catalogInvitationId = packageInvitation.json?.[0]?.id || null;
step('client sends the package request to its publishing freelancer',
    packageInvitation.status === 201 && !!catalogInvitationId,
    `HTTP ${packageInvitation.status}`);

const receivedPackageInvitation = await rest('GET',
    `invitations?id=eq.${catalogInvitationId}&select=id,status,job_id,client_id,message`,
    null, freeToken);
step('the package owner receives the invitation and project brief',
    receivedPackageInvitation.status === 200
        && receivedPackageInvitation.json?.[0]?.job_id === catalogRequestJobId,
    `HTTP ${receivedPackageInvitation.status}`);

const packageRequestVisible = await rest('GET',
    `jobs?id=eq.${catalogRequestJobId}&select=id,status,budget_min`, null, null);
step('a signed-out visitor can discover the package request job',
    packageRequestVisible.status === 200 && packageRequestVisible.json?.length === 1,
    `HTTP ${packageRequestVisible.status}`);

// --- job ------------------------------------------------------------------
const job = {
    client_id: clientUser.id,
    title: `E2E wiring test ${stamp}`,
    description: 'A temporary job written by scripts/e2e-live.mjs to exercise the full flow.',
    category: 'Web Development',
    required_skills: ['HTML', 'CSS'],
    job_type: 'fixed',
    budget_min: 1000,
    budget_max: 2000,
    experience_level: 'intermediate',
    estimated_duration: 'Less than 1 month',
    status: 'open',
};
const createdJob = await rest('POST', 'jobs', job, clientToken, { Prefer: 'return=representation' });
const jobId = createdJob.json?.[0]?.id;
step('client posts a job', createdJob.status === 201 && !!jobId, `HTTP ${createdJob.status}`);

const foreignJob = await rest('POST', 'jobs', { ...job, client_id: freeUser.id }, freeToken);
step('a freelancer cannot post a job in a client name', foreignJob.status >= 400, `HTTP ${foreignJob.status}`);

const openJobs = await rest('GET', `jobs?id=eq.${jobId}&select=id,title,status`, null, freeToken);
step('the freelancer can find the open job', openJobs.json?.[0]?.id === jobId);
const anonJobs = await rest('GET', `jobs?id=eq.${jobId}&select=id`, null, null);
step('a signed-out visitor can read an open job', anonJobs.status === 200 && anonJobs.json?.length === 1);

// --- proposal -------------------------------------------------------------
const proposal = {
    job_id: jobId,
    freelancer_id: freeUser.id,
    bid_amount: 1500,
    delivery_time_days: 7,
    cover_letter: 'I can do this. Temporary proposal from the E2E run.',
    status: 'submitted',
};
const createdProposal = await rest('POST', 'proposals', proposal, freeToken, { Prefer: 'return=representation' });
const proposalId = createdProposal.json?.[0]?.id;
step('the freelancer submits a proposal', createdProposal.status === 201 && !!proposalId, `HTTP ${createdProposal.status}`);

const selfProposal = await rest('POST', 'proposals', { ...proposal, freelancer_id: clientUser.id }, clientToken);
step('a client cannot bid on their own job', selfProposal.status >= 400, `HTTP ${selfProposal.status}`);

const clientSeesProposal = await rest('GET', `proposals?id=eq.${proposalId}&select=id,status,bid_amount`, null, clientToken);
step('the client sees the proposal on their job', clientSeesProposal.json?.[0]?.id === proposalId);

const clientNotes = await rest('GET', 'notifications?select=id,type,title&order=created_at.desc&limit=5', null, clientToken);
step('the proposal wrote a notification for the client',
    (clientNotes.json || []).some((n) => n.type === 'proposal'));

// --- hire -----------------------------------------------------------------
const hired = await rpc('accept_proposal_and_create_contract', { target_proposal_id: proposalId }, clientToken);
const contractId = typeof hired.json === 'string' ? hired.json : hired.json;
step('the client hires the freelancer', hired.status === 200 && !!contractId, `HTTP ${hired.status}`);

const contractAsFree = await rest('GET', `contracts?id=eq.${contractId}&select=id,status,agreed_amount,client_id,freelancer_id`, null, freeToken);
step('the freelancer can read their contract', contractAsFree.json?.[0]?.id === contractId);
const contractAsAnon = await rest('GET', `contracts?id=eq.${contractId}&select=id`, null, null);
step('a signed-out visitor cannot read a contract',
    contractAsAnon.status !== 200 || (contractAsAnon.json || []).length === 0, `HTTP ${contractAsAnon.status}`);

const secondHire = await rpc('accept_proposal_and_create_contract', { target_proposal_id: proposalId }, freeToken);
step('a freelancer cannot accept their own proposal', secondHire.status >= 400, `HTTP ${secondHire.status}`);

// --- milestones -----------------------------------------------------------
const milestone = await rest('POST', 'contract_milestones', {
    contract_id: contractId,
    title: 'First draft',
    amount: 750,
    position: 0,
    created_by: freeUser.id,
}, freeToken, { Prefer: 'return=representation' });
const milestoneId = milestone.json?.[0]?.id;
step('the freelancer adds a milestone', milestone.status === 201 && !!milestoneId, `HTTP ${milestone.status}`);

const deliver = await rest('PATCH', `contract_milestones?id=eq.${milestoneId}`, { status: 'delivered' }, freeToken);
step('the freelancer marks it delivered', deliver.status === 204 || deliver.status === 200, `HTTP ${deliver.status}`);

const acceptByFree = await rest('PATCH', `contract_milestones?id=eq.${milestoneId}`, { status: 'accepted' }, freeToken);
step('the freelancer cannot accept their own work', acceptByFree.status >= 400, `HTTP ${acceptByFree.status}`);

const accept = await rest('PATCH', `contract_milestones?id=eq.${milestoneId}`, { status: 'accepted' }, clientToken);
step('the client accepts the milestone', accept.status === 204 || accept.status === 200, `HTTP ${accept.status}`);

const reopen = await rest('PATCH', `contract_milestones?id=eq.${milestoneId}`, { status: 'pending' }, clientToken);
step('an accepted milestone is final', reopen.status >= 400, `HTTP ${reopen.status}`);

// --- complete + review ----------------------------------------------------
const complete = await rpc('complete_contract', { p_contract_id: contractId }, clientToken);
step('the client completes the contract', complete.status === 200, `HTTP ${complete.status}`);

const completeByFree = await rpc('complete_contract', { p_contract_id: contractId }, freeToken);
step('only the client can complete the contract', completeByFree.status >= 400, `HTTP ${completeByFree.status}`);

const reviewByClient = await rest('POST', 'reviews', {
    contract_id: contractId,
    job_id: jobId,
    reviewer_id: clientUser.id,
    reviewee_id: freeUser.id,
    rating: 5,
    comment: 'Clear communication. Temporary review from the E2E run.',
}, clientToken, { Prefer: 'return=representation' });
step('the client reviews the freelancer', reviewByClient.status === 201, `HTTP ${reviewByClient.status}`);

const reviewAgain = await rest('POST', 'reviews', {
    contract_id: contractId,
    job_id: jobId,
    reviewer_id: clientUser.id,
    reviewee_id: freeUser.id,
    rating: 1,
    comment: 'Second review should be refused.',
}, clientToken);
step('a second review on the same contract is refused', reviewAgain.status >= 400, `HTTP ${reviewAgain.status}`);

const reviewByFree = await rest('POST', 'reviews', {
    contract_id: contractId,
    job_id: jobId,
    reviewer_id: freeUser.id,
    reviewee_id: clientUser.id,
    rating: 4,
    comment: 'Straightforward brief. Temporary review from the E2E run.',
}, freeToken, { Prefer: 'return=representation' });
step('the freelancer reviews the client', reviewByFree.status === 201, `HTTP ${reviewByFree.status}`);

const rating = await rest('GET', `worker_ratings?reviewee_id=eq.${freeUser.id}&select=avg_rating,review_count,completed_contracts,success_score`, null, null);
const ratingRow = rating.json?.[0];
step('the public rating aggregate was refreshed by the trigger', ratingRow?.review_count >= 1, JSON.stringify(ratingRow));
step('a signed-out visitor can read the rating aggregate', rating.status === 200 && !!ratingRow, `HTTP ${rating.status}`);

// --- dispute --------------------------------------------------------------
const job2 = await rest('POST', 'jobs', { ...job, title: `E2E dispute test ${stamp}` }, clientToken, { Prefer: 'return=representation' });
const job2Id = job2.json?.[0]?.id;
const proposal2 = await rest('POST', 'proposals', { ...proposal, job_id: job2Id }, freeToken, { Prefer: 'return=representation' });
const hired2 = await rpc('accept_proposal_and_create_contract', { target_proposal_id: proposal2.json?.[0]?.id }, clientToken);
const contract2 = typeof hired2.json === 'string' ? hired2.json : hired2.json;

const dispute = await rpc('open_contract_dispute', {
    p_contract_id: contract2,
    p_reason: 'The delivered files did not match the agreed scope. Temporary E2E dispute.',
}, clientToken);
step('a party can open a dispute on an active contract', dispute.status === 200, `HTTP ${dispute.status}`);

const disputes = await rest('GET', `disputes?contract_id=eq.${contract2}&select=id,status,reason`, null, clientToken);
step('the dispute is visible to the party that raised it', (disputes.json || []).length === 1, `rows=${disputes.json?.length}`);
const disputeAsAnon = await rest('GET', `disputes?contract_id=eq.${contract2}&select=id`, null, null);
step('a signed-out visitor cannot read a dispute',
    disputeAsAnon.status !== 200 || (disputeAsAnon.json || []).length === 0, `HTTP ${disputeAsAnon.status}`);

const strangerDispute = await rest('GET', `disputes?select=id&contract_id=eq.${contract2}`, null, freeToken);
step('the other party can read the dispute', (strangerDispute.json || []).length === 1);

// --- support --------------------------------------------------------------
const ticket = await rpc('open_support_ticket', {
    p_subject: `E2E support ${stamp}`,
    p_category: 'Payments',
    p_body: 'A temporary support thread created by the E2E run.',
}, freeToken);
const ticketId = typeof ticket.json === 'string' ? ticket.json : ticket.json?.id || ticket.json;
step('a member can open a support ticket', ticket.status === 200 && !!ticketId, `HTTP ${ticket.status}`);

const clientThread = await rest('GET', `support_tickets?id=eq.${ticketId}&select=id`, null, clientToken);
step('another member cannot read the thread', (clientThread.json || []).length === 0, `rows=${clientThread.json?.length}`);
const clientMessages = await rest('GET', `support_messages?ticket_id=eq.${ticketId}&select=id`, null, clientToken);
step('another member cannot read its messages', (clientMessages.json || []).length === 0);

const reply = await rpc('reply_support_ticket', {
    p_ticket_id: ticketId,
    p_body: 'Adding the reference number the owner asked for.',
}, freeToken);
step('the member can reply', reply.status === 200, `HTTP ${reply.status}`);
const close = await rpc('close_support_ticket', { p_ticket_id: ticketId }, freeToken);
step('the member can close their ticket', close.status === 200, `HTTP ${close.status}`);
const afterClose = await rpc('reply_support_ticket', { p_ticket_id: ticketId, p_body: 'One more thing.' }, freeToken);
step('a closed ticket refuses a reply', afterClose.status >= 400, `HTTP ${afterClose.status}`);

// Remove the temporary catalog records created above; the dedicated test
// accounts retain only their ordinary account/session state.
if (catalogInvitationId) {
    const removed = await rest('DELETE', `invitations?id=eq.${catalogInvitationId}`, undefined, clientToken);
    step('temporary catalog invitation cleaned up', removed.status === 204 || removed.status === 200, `HTTP ${removed.status}`);
}
if (catalogRequestJobId) {
    const removed = await rest('DELETE', `jobs?id=eq.${catalogRequestJobId}`, undefined, clientToken);
    step('temporary catalog request job cleaned up', removed.status === 204 || removed.status === 200, `HTTP ${removed.status}`);
}
if (catalogPackageId) {
    const removed = await rest('DELETE', `service_packages?id=eq.${catalogPackageId}`, undefined, freeToken);
    step('temporary catalog package cleaned up', removed.status === 204 || removed.status === 200, `HTTP ${removed.status}`);
}

// --- cleanup --------------------------------------------------------------
const closeJob = await rest('PATCH', `jobs?id=eq.${jobId}`, { status: 'closed' }, clientToken);
const closeJob2 = await rest('PATCH', `jobs?id=eq.${job2Id}`, { status: 'closed' }, clientToken);
step('the client can close their own jobs',
    (closeJob.status === 204 || closeJob.status === 200) && (closeJob2.status === 204 || closeJob2.status === 200));

console.log(`\n${passes} passed, ${failures} failed`);
console.log(`client=${clientEmail}`);
console.log(`freelancer=${freeEmail}`);
process.exit(failures ? 1 : 0);
