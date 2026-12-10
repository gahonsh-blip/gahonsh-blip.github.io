# Hosting options researched on 10 December 2026

## Strict ₹0 policy

No cloud host is selected or provisioned by this repository. Do not create an account, add a payment card, start a trial, or enable a billable resource to deploy this stack. A cloud provider advertising an Always Free tier is not sufficient proof of a guaranteed ₹0 deployment: eligibility, capacity, account verification, card requirements, reclaim policies, and quota overages can change.

## Persistent runtime constraint

n8n Community Edition software can be self-hosted without a software subscription, but a continuously running instance still needs a continuously running computer, electricity, network connectivity, storage, backups, and a hostname/domain for public HTTPS. These are not automatically free.

For a hard ₹0 incremental-cost target, the only safe deployment candidate is existing hardware and connectivity that the user already pays for, or an existing free resource whose terms and limits have been checked and whose use cannot trigger charges. If neither exists, do not claim persistent n8n is deployed; run only bounded GitHub Actions jobs that fit the repository's included quota, and clearly label them as scheduled/ephemeral automation rather than n8n hosting.

## Options evaluated

### Oracle Cloud Always Free — not approved for this ₹0 deployment

Oracle documents Always Free compute and storage, but account verification, regional capacity, reclaim conditions, and billing safeguards still need user-specific verification. This repository does not create an Oracle account or VM. Because the user requires absolutely no rupee spend, do not provision Oracle or add a card unless the user independently verifies that the account can remain at ₹0 and explicitly approves that exact setup. No such approval is implied here.

Official references:
- https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- https://www.oracle.com/cloud/free/

### Render Free — unsuitable for persistent n8n

Render's official docs state that free web services spin down after inactivity, use ephemeral filesystems, and do not support persistent disks. Free Render Postgres expires after 30 days. Do not use it for this persistent workflow database.

Official references:
- https://render.com/docs/free
- https://render.com/docs/disks

## n8n deployment requirements

The production profile uses Docker Compose, PostgreSQL, named volumes, and Caddy HTTPS. n8n's official Docker Compose guide covers DNS setup, environment configuration, persistent database storage, and server operations:
- https://docs.n8n.io/hosting/installation/server-setups/docker-compose/

The configuration is a deployment template only. No host, domain, DNS record, firewall rule, account, secret, or live service has been provisioned.
