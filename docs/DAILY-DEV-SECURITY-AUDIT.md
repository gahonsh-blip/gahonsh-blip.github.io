# GAHONSH Daily Development & Security Audit

## Schedules (Asia/Kolkata)

- 08:00 — GitHub Actions and Supabase catalog snapshot.
- 20:00 — GitHub Actions and Supabase catalog snapshot.
- GitHub cron: `30 2,14 * * *` UTC.
- Supabase pg_cron: `30 2,14 * * *` UTC.

## GitHub Actions

Workflow: `.github/workflows/daily-dev-security-audit.yml`.

It runs locked dependency installation, production dependency advisory scan, lint, build, the existing regression suite, live sitemap/SEO structure audit, and gentle public-page response sampling. Evidence is retained as a GitHub Actions artifact for 14 days.

The page response sample measures runner-side HTTP fetch completion only. It is not a browser measurement, Lighthouse score, or Core Web Vitals report.

## Supabase Cron

Migration `20261206090000_add_daily_security_posture_cron.sql` enables pg_cron and schedules a catalog-only snapshot twice daily. It stores counts in the unexposed `ops_private.security_audit_snapshots` schema. It does not query application/customer rows, write to marketplace tables, call network endpoints, or use paid services.

The snapshot counts SECURITY DEFINER functions and EXECUTE grants to anon/authenticated, public tables without RLS, and RLS-enabled public tables without policies. This is a lightweight database posture trend, not a replacement for the full Supabase Security Advisor.

## Explicit limitations

- No Supabase service-role key is placed in GitHub Actions.
- No Gmail OAuth token is placed in GitHub or Supabase.
- Email delivery remains unavailable until Gmail identity and send permissions can be verified.
- Browser Core Web Vitals, authenticated two-account E2E, file scanning E2E, and payment-provider Test Mode E2E need separate safe credentials/browser execution.
- This schedule does not auto-merge code or apply future schema/security changes. Those remain in PRs for owner review.
- No paid APIs, wallet credits, subscriptions, upgrades, or external services are used.
