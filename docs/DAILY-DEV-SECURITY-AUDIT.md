# GAHONSH Daily Development & Security Audit

## Schedules (Asia/Kolkata)

- 08:00 and 20:00 — GitHub Actions catalog/code/SEO audit.
- GitHub cron: `30 2,14 * * *` UTC.
- Supabase pg_cron snapshot: **PENDING — not active in Production as of 2026-12-22**. Do not count it as an active schedule until the migration is approved, applied, and verified.

## GitHub Actions

Workflow: `.github/workflows/daily-dev-security-audit.yml`.

It runs locked dependency installation, production dependency advisory scan, lint, build, the existing regression suite, live sitemap/SEO structure audit, and gentle public-page response sampling. Evidence is retained as a GitHub Actions artifact for 14 days.

The page response sample measures runner-side HTTP fetch completion only. It is not a browser measurement, Lighthouse score, or Core Web Vitals report.

### Latest verification — 2026-12-22 15:01 IST

- Daily Dev & Security Audit run #24 completed successfully on `main` (commit `2fecd609773a101b5fe6bad9d68447d74b487261`).
- Dependency audit, lint, build, regression tests, live sitemap/SEO audit, response-time sampling, summary publication, and artifact upload all reported success.
- This verifies the GitHub Actions schedule only; it does not prove that the Supabase database-side cron job is active.

## Supabase Cron — Pending / Not Active

The proposed catalog-only snapshot SQL is stored at:

`supabase/pending/20261206090000_add_daily_security_posture_cron.sql`

Production verification on 2026-12-22 found:

- The file is under `supabase/pending/`, not the applied `supabase/migrations/` directory.
- The remote Supabase migration ledger does not contain version `20261206090000`.
- The `pg_cron` extension is available but has no installed version in the Production project.
- Read-only query of `cron.job` returned relation-not-found.

Therefore the database-side twice-daily snapshot is **not verified as installed or scheduled**. The documentation must not imply that it is active.

Activation requires a reviewed migration PR, explicit owner approval, controlled application to Production, and post-application verification of the cron job and snapshot records. No migration was applied during this audit.

If activated later, the intended snapshot stores counts in the unexposed `ops_private.security_audit_snapshots` schema. It must remain catalog-only: no application/customer row reads, no marketplace table writes, no network calls, and no paid services. It is a lightweight database posture trend, not a replacement for the full Supabase Security Advisor.

## Explicit limitations

- No Supabase service-role key is placed in GitHub Actions.
- No Gmail OAuth token is placed in GitHub or Supabase.
- Email delivery remains unavailable until Gmail identity and send permissions can be verified.
- Browser Core Web Vitals, authenticated two-account E2E, file scanning E2E, and payment-provider Test Mode E2E need separate safe credentials/browser execution.
- This schedule does not auto-merge code or apply future schema/security changes. Those remain in PRs for owner review.
- No paid APIs, wallet credits, subscriptions, upgrades, or external services are used.
