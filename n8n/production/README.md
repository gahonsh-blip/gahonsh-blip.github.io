# Gahonsh n8n production deployment

This production profile is separate from the localhost-only developer compose file in `../docker-compose.yml`.

## Architecture

- n8n Community Edition, pinned to `n8nio/n8n:2.23.4`.
- PostgreSQL 16 with a named persistent data volume.
- n8n data/configuration on a separate named volume.
- Caddy reverse proxy provides automatic HTTPS certificates.
- Only ports 80/443 are public; n8n's 5678 port is internal to Docker networks.
- First owner is pre-provisioned from environment variables before the public proxy starts.
- Execution history pruning is enabled (14 days); timezone is Asia/Kolkata.

## Zero-spend requirement — read before deployment

This repository change does not create a host, domain, DNS record, account, or paid service. Do not enter a payment method, enable a paid trial, create billable resources, or accept an upgrade to deploy this stack. A persistent n8n service needs an always-on computer. Use only hardware and internet already paid for, or a free resource whose current terms explicitly guarantee ₹0 for the intended usage. If no such resource is already available, stop here: do not deploy to a paid VM. GitHub Actions CI validates configuration; it is not a persistent n8n server.

## Host prerequisites

Use an existing continuously running Linux computer/VM with Docker Engine and Docker Compose v2, a hostname you control, and a network path for HTTPS. Do not assume any cloud free tier is permanently free or available. Confirm there is no charge, trial conversion, card requirement with billing exposure, quota overage, or automatic upgrade before using any external host.

## Prepare secrets and owner locally

1. Copy `.env.production.example` to `.env`. Never commit or share the real file.
2. Set `N8N_DOMAIN`, a unique `N8N_INSTANCE_OWNER_EMAIL`, first and last name, a strong owner password hash, a unique `N8N_ENCRYPTION_KEY`, and a separate strong `POSTGRES_PASSWORD`.
3. Generate the owner password hash locally using a trusted bcrypt implementation. The value for `N8N_INSTANCE_OWNER_PASSWORD_HASH` must be a bcrypt hash, never a plaintext password. Keep the plaintext password in your own password manager; do not send it in chat or commit it.
4. Keep `.env` readable only by the deployment operator (for example, `chmod 600 .env`). Keep the encryption key safe; losing it can make saved credentials unusable.
5. Validate configuration: `docker compose --env-file .env -f docker-compose.yml config --quiet`.

n8n 2.23.4 supports owner management through environment variables. With `N8N_INSTANCE_OWNER_MANAGED_BY_ENV=true`, n8n provisions and manages the owner on startup before Caddy is exposed. The email must be unique. These environment-managed owner fields are reapplied on each startup and the matching UI controls are locked.

## Deploy

1. Confirm the host meets the zero-spend requirement above. If not, do not proceed.
2. Confirm DNS resolves to the existing host and inbound TCP 80/443 are intentionally permitted. Do not expose 5678 or PostgreSQL 5432.
3. Start n8n and PostgreSQL first, without the public proxy: `docker compose --env-file .env -f docker-compose.yml up -d postgres n8n`.
4. Verify n8n is healthy and the owner configuration is present in the local environment. Confirm the owner can authenticate through a private/local route before exposing ingress. Do not publish a public endpoint during first-owner setup.
5. Only after those checks, start Caddy: `docker compose --env-file .env -f docker-compose.yml up -d caddy`.
6. Inspect: `docker compose --env-file .env -f docker-compose.yml ps` and `docker compose --env-file .env -f docker-compose.yml logs --tail=100 n8n caddy postgres`.
7. Open `https://<N8N_DOMAIN>` and verify owner login and a test webhook. Keep workflows disabled until the security checks pass.

Caddy can obtain certificates only after DNS resolves to the host and inbound 80/443 reach it. The owner must already be configured before Caddy is started.

## Consistent backup and recovery

A backup must capture PostgreSQL, the n8n data volume, and the exact environment file (including the original encryption key) as one set. Do not copy live database files while containers are writing.

1. Create a private backup directory on storage you already own and have available; do not subscribe to paid off-host storage.
2. Stop the stack cleanly: `docker compose --env-file .env -f docker-compose.yml down`. This preserves named volumes.
3. Archive both named volumes and the environment file together. Example (run from this directory; replace the destination with a private directory on existing storage):

```sh
umask 077
BACKUP_DIR="$HOME/gahonsh-n8n-backups"
mkdir -p "$BACKUP_DIR"
docker run --rm \
  -v "$(basename "$PWD")_n8n_postgres_data:/pg:ro" \
  -v "$(basename "$PWD")_n8n_data:/n8n:ro" \
  -v "$BACKUP_DIR:/backup" \
  -v "$PWD/.env:/secrets/.env:ro" \
  alpine:3 sh -c 'tar czf /backup/n8n-backup-$(date -u +%Y%m%dT%H%M%SZ).tar.gz -C / pg -C / n8n -C /secrets .env'
```

Check the actual volume names with `docker volume ls` first; Compose may prefix them with the project name. Store the archive offline and restrict access. Never commit it or upload it to an unverified free storage provider.

For recovery, keep the stack stopped, restore the archive into the matching named volumes, restore the exact `.env` beside the Compose file with mode 600, and start PostgreSQL and n8n before Caddy. Verify owner login and that a known saved credential can be used by a controlled test workflow before reopening public ingress. If any part of the backup set is missing or credentials cannot be decrypted, do not expose the instance.

## Operations

- Status: `docker compose --env-file .env -f docker-compose.yml ps`
- Logs: `docker compose --env-file .env -f docker-compose.yml logs -f n8n`
- Stop without deleting data: `docker compose --env-file .env -f docker-compose.yml down`
- Start again: `docker compose --env-file .env -f docker-compose.yml up -d`

Do not use `docker compose down -v`; it deletes named volumes. Pin and review upgrades rather than blindly using `latest`.

## CI validation and limits

The GitHub Actions workflow validates Compose interpolation, required owner configuration, rendered ports, and selected security settings. It does not create a VM, domain, DNS record, credentials, or a running n8n service. A passing CI run is not a live deployment or proof of a tested restore.
