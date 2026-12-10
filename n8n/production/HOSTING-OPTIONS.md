# Hosting options researched on 10 December 2026

## Preferred zero-cost candidate: Oracle Cloud Always Free

Oracle's official Always Free resources include Ampere A1 compute up to a combined 1,500 OCPU-hours and 9,000 GB-hours monthly (equivalent to 2 OCPUs and 12 GB RAM), plus 200 GB total block-volume storage including boot volumes. Instances must be created in the tenancy's home region. Oracle may reclaim idle Always Free instances if CPU, network, and (for A1) memory utilization all remain below its documented thresholds over seven days. Capacity can be unavailable in some regions.

Official references:
- https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- https://www.oracle.com/cloud/free/

This makes Oracle the strongest zero-cost persistent-VM candidate found, but it is not an uptime SLA. The VM, region capacity, account verification, static IP, and DNS still need provisioning.

## Not suitable as a zero-cost production host: Render Free

Render's official docs state that free web services spin down after 15 minutes without inbound traffic, use ephemeral filesystems, and do not support persistent disks. Free Render Postgres expires after 30 days. Persistent disks are for paid services.

Official references:
- https://render.com/docs/free
- https://render.com/docs/disks

## n8n deployment requirements

The production profile in this folder uses Docker Compose, PostgreSQL, named volumes, and Caddy HTTPS. n8n's own Docker Compose documentation describes DNS setup, environment configuration, persistent database storage, and server operations:
- https://docs.n8n.io/hosting/installation/server-setups/docker-compose/

No host account, VM, domain, DNS record, or real secret is provisioned by this repository change.
