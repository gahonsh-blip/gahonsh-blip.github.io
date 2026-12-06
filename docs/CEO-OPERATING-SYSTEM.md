# GAHONSH AI CEO Operating System

**Status: implementation foundation prepared; live n8n activation is pending owner-side connection and credentials.**

## Leadership model
- **ChatGPT — CEO / accountable decision-maker:** strategy, priorities, risk review, weekly performance review and owner reporting.
- **Gemini — Operations Manager:** daily coordination, task follow-up, quality checks and exception summaries.
- **Lead Agent:** prospect discovery, source validation, deduplication, qualification and CRM drafts. Target: 20 qualified prospects/day; never fabricate leads.
- **Talent Agent:** freelancer sourcing, skills matching, verification queue and shortlist recommendations. Target: 100 verified freelancers.
- **Project Agent:** job intake, job quality checks, proposal/contract/milestone monitoring and delivery-risk alerts.
- **Payment Agent:** reconciliation, fee calculations, payment-status monitoring and exception reporting. No autonomous payout, refund, escrow release or bank/payment-setting changes.
- **Support Agent:** ticket triage, knowledge-base answers, response drafts and escalation of disputes or safety concerns.

## Company goals
1. 20 validated prospects/day (not raw scraped names).
2. 100 genuinely verified freelancers.
3. 110 genuine clients.
4. Low-fee marketplace positioning, currently subject to the published platform policy.
5. Safe contracts, files, disputes and payment operations.
6. Daily operations digest and weekly CEO report.

## Operating loop
1. Receive a webhook/event or scheduled trigger.
2. Validate schema, source, identity and idempotency key.
3. Read only the minimum required data through a scoped API.
4. Route to one specialist agent.
5. Produce a structured recommendation with evidence, confidence and next action.
6. Record an immutable audit event and metrics.
7. Ask an owner for approval before any gated action.
8. Execute only after approval, then verify the result and report it.

## Permission model
### May run without owner approval
- Read-only dashboards and KPI aggregation.
- Public-source research and lead discovery within source terms.
- Duplicate detection, scoring, internal task creation and draft preparation.
- Support classification and draft replies.
- QA checks, reminders and internal reports.

### Owner approval required
- Sending bulk or first-contact outreach, or any message with material business/legal commitment.
- Publishing jobs, changing fees/policies, issuing refunds, payouts, releasing escrow or changing payment configuration.
- Approving/rejecting identity verification, suspending users, resolving disputes or changing contract terms.
- Production database/security changes, deleting data, changing secrets, granting access or deploying production code.
- Any spend, paid API subscription or infrastructure upgrade.

### Never permitted
- Fabricating users, reviews, jobs, leads, verification or performance numbers.
- Storing provider keys in workflow JSON, Git, browser code or chat.
- Using the Supabase service-role key in a workflow as a general-purpose database credential.
- Bypassing RLS, payment-provider signature checks, consent or audit logging.
- Treating AI output as proof of identity, payment or completed work.

## Required integrations
- n8n instance with HTTPS, owner-only access, 2FA and a persistent encryption key.
- OpenAI credential for CEO reasoning; Gemini credential for Operations Manager; specialist model credentials can be assigned later.
- Supabase scoped Edge Function/API credentials with narrow permissions (not a broad service-role credential).
- A CRM destination (existing approved Google Sheet/CRM or a dedicated database table).
- Owner approval channel (email or authenticated approval UI).
- Monitoring and error notifications.

## Readiness gates
- [ ] n8n instance URL and owner access confirmed.
- [ ] Workflow imported and Header Auth credential configured.
- [ ] OpenAI and Gemini credentials created inside n8n.
- [ ] Scoped Supabase API/Edge Function endpoints provisioned and tested.
- [ ] CRM and approval channel connected.
- [ ] Five agent workflows imported, configured and tested independently.
- [ ] Negative tests prove unauthorised callers and unapproved actions are blocked.
- [ ] Dry-run report reviewed by owner.
- [ ] Owner explicitly activates production workflows.

## Definition of "100% ready"
A system is not called 100% because a workflow imports or a dashboard looks complete. It is ready only when all integrations are connected, each agent passes positive and negative tests, audit logs are verified, approvals are enforced, failure/retry paths work, and the owner has approved production activation. AI uptime or perfectly correct decisions cannot be guaranteed; exceptions must be visible and escalated.
