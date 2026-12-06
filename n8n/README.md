# n8n — GAHONSH AI CEO

This folder contains the version-controlled n8n control-plane foundation and operating specification.

## Import
1. Open your n8n instance.
2. Import `workflows/CEO-Control-Plane.template.json`.
3. Create an n8n **Header Auth** credential for the webhook. Use a long random secret; do not put it in Git or chat.
4. Select that credential on the Webhook node, save, test using the test URL, then activate only after owner review.
5. Keep the workflow inactive until OpenAI, Gemini, scoped Supabase APIs, CRM, approval channel and alerting have been configured.

## Webhook contract
Send a POST body:
```json
{
  "request_id": "unique-id-from-source",
  "department": "lead|talent|project|payment|support|ceo",
  "task": "describe the requested work",
  "source": "contact-form|scheduled-run|owner-console",
  "action": "read|draft|send|publish|verify|refund|payout|delete|deploy",
  "payload": {}
}
```

The control plane validates required fields, classifies the department, and marks sensitive actions as approval-required. It does **not** perform a business action or call an LLM yet. That is deliberate: integrations and permissions must be wired and tested before autonomous execution.

## Next workflow set
Create/import six independently testable workflows:
- CEO — strategy, routing, daily and weekly reports.
- Lead Agent — validated discovery, deduplication, scoring and CRM draft.
- Talent Agent — sourcing, skills match and verification recommendations.
- Project Agent — job/proposal/contract/milestone monitoring.
- Payment Agent — read-only reconciliation and exception alerts.
- Support Agent — triage, reply drafts and escalation.

Use n8n credentials, not hard-coded keys. Use narrow scoped Edge Functions for Supabase writes; never give an LLM a generic service-role credential. Add explicit human approval nodes for all gated actions.

## Security and operations
- Put n8n behind HTTPS; restrict owner access and enable 2FA.
- Set a persistent `N8N_ENCRYPTION_KEY`, secure database backups and execution retention.
- Keep webhook authentication enabled; rotate credentials if exposed.
- Run the n8n security audit and resolve exposed webhooks, risky nodes, unused credentials and missing security settings.
- Configure error workflows, retries with backoff, idempotency and alerting.
- Keep workflows inactive until test runs pass.

See [CEO-OPERATING-SYSTEM.md](../docs/CEO-OPERATING-SYSTEM.md) for roles, KPIs, permissions and production readiness gates.
