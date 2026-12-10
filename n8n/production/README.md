# Gahonsh n8n production deployment

This production profile is separate from the localhost-only developer compose file in `../docker-compose.yml`.

## Architecture

- n8n Community Edition, pinned to `n8nio/n8n:2.23.4`.
- PostgreSQL 16 with a named persistent data volume.
- n8n data/configuration on a separate named volume.
- Caddy reverse proxy provides automatic HTTPS certificates.
- Only ports 80/443 are public; n8n's 5678 port is internal to Docker networks.
- Execution history pruning is enabled (14 days).
- Timezone is Asia/Kolkata.

## Host prerequisites

Use a continuously running Linux VM with Docker Engine and Docker Compose v2, a public static IPv4 address, and a DNS hostname you control. Size the host for at least 4 GB RAM and 2 vCPUs, following the current n8n Docker Compose deployment guide; actual needs depend on workflows and execution volume. A free-tier VM can be reclaimed, region capacity may be unavailable, and free resources are not a production SLA.

## Deploy

1. Create a Linux VM and restrict SSH to your own IP. Permit inbound TCP 80 and 443. Do not expose 5678 or PostgreSQL 5432.
2. Create an A record for your chosen hostname (for example, `automation.your-domain`) pointing to the VM's public IP. Wait for DNS propagation.
3. Copy this folder to the VM and copy `.env.production.example` to `.env`.
4. Set `N8N_DOMAIN`, generate a unique `N8N_ENCRYPTION_KEY` and a separate strong `POSTGRES_PASSWORD`. Keep `.env` readable only by the deployment operator (for example, `chmod 600 .env`).
5. Validate configuration: `docker compose --env-file .env -f docker-compose.yml config`.
6. Start: `docker compose --env-file .env -f docker-compose.yml up -d`.
7. Inspect: `docker compose --env-file .env -f docker-compose.yml ps` and `docker compose --env-file .env -f docker-compose.yml logs --tail=100 n8n caddy postgres`.
8. Open `https://<N8N_DOMAIN>`, create the owner account, enable MFA if supported by the deployed version, and verify a test webhook over HTTPS.

Caddy can obtain certificates only after DNS resolves to this VM and inbound 80/443 reach it. Do not switch on public workflows until HTTPS and owner login have been verified.

## Backups and recovery

Back up both `n8n_postgres_data` and `n8n_data`, plus the encrypted environment file, to private off-host storage. Test restore before production use. The encryption key is essential to decrypt stored credentials. Never commit `.env`, backup archives, database dumps, credentials, or workflow secrets.

## Operations

- Status: `docker compose --env-file .env -f docker-compose.yml ps`
- Logs: `docker compose --env-file .env -f docker-compose.yml logs -f n8n`
- Stop without deleting data: `docker compose --env-file .env -f docker-compose.yml down`
- Start again: `docker compose --env-file .env -f docker-compose.yml up -d`

Do not use `docker compose down -v`; it deletes named volumes. Pin and review upgrades rather than blindly using `latest`.

## CI validation

The GitHub Actions workflow validates Compose interpolation, checks the rendered production configuration, and asserts that only Caddy publishes ports 80/443. It does not start a cloud VM or create live credentials.

## Current limitation

This repository configuration does not create a cloud account, VM, DNS record, firewall rule, or secret values. Those must be provisioned in the selected hosting account. This template is not a claim that n8n is already running publicly.
