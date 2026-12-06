# n8n — GAHONSH AI CEO

This folder contains the AI CEO operating specification, an importable control-plane foundation and a local n8n setup for Windows/Docker Desktop.

## 1. Start n8n locally (Windows)
1. Install Docker Desktop and start it.
2. Copy `.env.example` to `.env` in this folder.
3. In PowerShell, generate a secret:
   ```powershell
   [Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }))
   ```
4. Put that value after `N8N_ENCRYPTION_KEY=` in `.env`. Keep `.env` private; never commit or send it.
5. From this folder run:
   ```powershell
   docker compose up -d
   docker compose logs -f n8n
   ```
6. Open `http://localhost:5678` and create the n8n owner account. Use a unique strong password.
7. Confirm the version shown by the instance is **2.23.4**.

This compose file binds only to 127.0.0.1 (your own computer). It is for local setup/testing, not public production hosting. Do not expose this HTTP endpoint to the internet. For remote access, configure a domain, HTTPS reverse proxy, backups and access controls first.

## 2. Use Samautomation's test fixture
Import `workflows/Samautomation-Three-Event-Fixture.json` using n8n's workflow import. Open it, click **Execute Workflow**, and inspect the output of **Validate and deduplicate batch**. Expected order:
1. `ceo-evt-001`: accepted_for_dry_run.
2. `ceo-evt-001`: duplicate.
3. Missing request ID: rejected.

This fixture has no network requests or credentials. The duplicate check is only within this single execution; it is not durable across separate executions.

## 3. Import the CEO control-plane template
Import `workflows/CEO-Control-Plane.template.json`. It is deliberately inactive. Create a Header Auth credential inside n8n and bind it to the Webhook node. Never put the secret in workflow JSON or Git. The current workflow validates/routes and returns a dry-run result; it does not call an LLM or perform external company actions.

## 4. Webhook contract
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

## 5. Production integrations are still required
Connect OpenAI, Gemini, narrowly scoped Supabase Edge Functions, CRM, owner approvals, monitoring and error notifications using n8n's credential store. Never use a generic service-role key as an agent credential. All sends, publishing, verification decisions, payouts, refunds, escrow releases, destructive actions and production deployments require owner approval.

## 6. Local commands
- Status: `docker compose ps`
- Logs: `docker compose logs -f n8n`
- Stop: `docker compose down` (persistent named volume remains)
- Update: review release notes and backup first; do not blindly pull latest in production.

See [CEO-OPERATING-SYSTEM.md](../docs/CEO-OPERATING-SYSTEM.md) for responsibilities, KPIs, permissions and readiness gates.
