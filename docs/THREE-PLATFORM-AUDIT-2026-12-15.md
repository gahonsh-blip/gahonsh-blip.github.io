# GAHONSH Three-Platform Deep Audit — 15 December 2026

**Repository:** `gahonsh-blip/gahonsh-blip.github.io`  
**Supabase project:** `evdpmombgymthzqegqwr`  
**Cloudflare Worker:** `gahonsh-freelancing-file-transfer`  
**Main baseline before this remediation:** `20a4e708bf8f4da7e6bdc68f1f3804677f16405e`

## Executive summary

The review covered GitHub pull requests and high-signal orphan branches, the live Cloudflare Worker/R2 configuration and deployment history, and the live Supabase migration ledger, grants, RLS policies and privileged functions.

Three previously ready PRs were merged before this remediation:

- **PR #162** — n8n production hosting files (configuration/docs only; no server was deployed).
- **PR #154** — dated audit documentation.
- **PR #145** — live file-scan migration verification documentation.

The audit identified and corrected code/documentation issues in file safety, migration execution, and CI deployment diagnostics. The live Supabase media-library migration was also applied and verified. The current branch intentionally does **not** apply the daily scheduled audit migration or the ClamAV quarantine migration; their operational consequences are described below.

## GitHub: open PRs and unmerged branches

### Open PRs reviewed

The repository had 10 open PRs before the three merges above. The remaining seven PRs were closed as stale or superseded:

| PR | Finding | Disposition |
|---|---|---|
| #201 | Messaging review predates the merged private-conversation implementation and has stale release claims. | Closed as superseded. |
| #200 | 14 Dec readiness snapshot is outdated against current Main and live Supabase state. | Closed; this report replaces it. |
| #182 | Duplicate/current-main messaging integration; the supported implementation is already in Main via #204. | Closed as superseded. |
| #179 | Earlier private interview messaging implementation; superseded by #204. | Close as superseded. |
| #131 | Scanner status report is older than the current R2/legacy-storage split and scanner evidence. | Closed; current safety document replaces it. |
| #121 | The private `.git/` metadata rejection is already in Main. Its useful EICAR wording correction was ported into this remediation. | Close as superseded. |
| #112 | Duplicate earlier `.git/` ZIP rejection; current Main already contains the protection and regression checks. | Close as superseded. |

PRs #162, #154 and #145 are merged. Their changes are not a substitute for deployment of n8n or a live client/freelancer acceptance test.

### High-signal unmerged branches checked

The repository has **210 branches**. The following branches were compared with Main because their names/history indicate security, migration, messaging or file-transfer work:

- `feat/marketplace-production-readiness-2026-12-11`: 91 commits ahead and 36 behind. It is a long-running, divergent integration branch with older copies of core files. Do not merge wholesale; it risks rolling back later Main changes.
- `feat/private-messaging-api-port-2026-12-14`: 61 ahead / 24 behind. The current messaging client, messages page, chat widget and messaging test files at its latest relevant commit match Main. Its message-grant revocation is already reflected in Main and live grants.
- `audit/file-transfer-runtime-2026-12-12`: 6 ahead / 53 behind. Worker source, R2 regression script and audit document match Main; its extra picker assertions are covered by current session-gate and R2 policy tests.
- `fix/profile-metadata-integrity-2026-12-14`: diverged, but its profile migration is already in Main; its client file is older than the current messaging implementation.
- `fix/supabase-migration-version-sync`: old branch; the relevant resume migration file is identical to Main.
- `fix/reconcile-binary-mime-migration-ledger`: its MIME migration and test work are already represented in Main and the live migration ledger.
- `fix/pending-migration-bundle`: 1 ahead / 274 behind; its static timestamp-baseline bundle generator is unsafe and has been replaced by the fail-closed inventory-based generator in this remediation.
- `chore/automate-r2-worker-deployment`: 2 ahead / 122 behind; Main already contains the newer deployment workflow.
- `feat/clamav-async-quarantine`: 5 ahead / 130 behind. Its migration remains blocked because no Cloudflare Queue/consumer is provisioned.
- `fix/security-views-and-definer-grants`: 1 ahead / 281 behind; too stale and broad to merge safely.

No orphan branch in this list was merged wholesale. Where useful fixes were already present in Main, the branch was treated as superseded rather than merged.

## GitHub: code corrections in this remediation

1. Added compiled Java `.class` to the explicit blocked-extension set in both the browser upload policy and Cloudflare Worker. The browser/Worker policy-parity test now asserts it.
2. Removed an unused EICAR signature constant from the browser scanner. The browser pre-check never performed antivirus detection; test wording and `docs/FILE-SAFETY.md` now state that clearly.
3. Updated the R2 Worker deploy workflow's Supabase Auth health probe to retry three times and print HTTP status plus the safe response body. The health gate remains strict; it was not removed or weakened.
4. Added CI replay tests for the media-library and security-posture migrations.
5. Added `test:migration-status` to the test chain so the repository migration inventory is fully classified and the pending bundle cannot silently include blocked/applied migrations.

## Cloudflare: live Worker and R2 findings

- Before remediation, production Worker version was `9768bf28-a78f-4cb8-b48d-8cf6a8f53518` (12 Dec 2026). After PR #206 merged, the reviewed Main source was deployed successfully as version `ddbaea9c-a921-4b27-a9c1-87a7da1e2d9f` on **15 Dec 2026** with 100% traffic. Audit-branch pushes did not create a production deployment; the main-only workflow guard prevented deployment.
- The Worker is bound to the private R2 bucket `gahonsh-freelancing-files`, Supabase URL/publishable key and the scan-finalization HMAC secret. No service-role key is bound to the Worker.
- Current configured limits: **150 MiB per file**, **8 MiB multipart parts**. The legacy Supabase Storage bucket is a separate **25 MiB** path.
- The Worker enforces JWT/project access, file extension/signature rules, ZIP structure, traversal/symlink/`.git`/nested-archive protections and HMAC-protected scan finalization.
- **No Cloudflare Queue or antivirus consumer is configured.** A Worker `scan_status = 'clean'` is a structural-safety result, not an antivirus verdict.
- Worker observability logs/traces are not enabled in the inspected deployment settings.
- The previous GitHub Worker deploy run on 8 Dec failed its post-deploy Supabase Auth health probe with HTTP 503. The workflow now retries and reports the safe upstream response. The post-merge deployment on 15 Dec passed preflight, deployment, binding verification and public Worker health checks (run #49497309721).

## Supabase: live project findings

The live project was healthy when inspected. The migration ledger contained 52 applied entries before the media-library migration and now contains **53**, including `20261215081407 add_media_library`.

### Migration reconciliation

The active `supabase/migrations/` folder now contains only the 48 local migrations confirmed applied in the live ledger. Non-applied SQL was moved out of that folder so a routine `supabase db push` cannot apply it accidentally. The inventory in `supabase/apply/migration-status.json` records:

- 48 applied migrations under `supabase/migrations/`;
- 1 pending migration under `supabase/pending/20261206090000_add_daily_security_posture_cron.sql`;
- 1 blocked migration under `supabase/blocked/20261207010000_add_clamav_async_quarantine.sql`;
- 1 superseded migration archived under `supabase/archive/superseded/20261124000000_harden_profiles_read_access.sql`.

Five already-applied remote migration entries have no matching SQL source file in Main:

- `repair_admin_overview_rpc`
- `repair_admin_profiles_rpc_prerequisite`
- `add_contact_messages_admin_only`
- `restore_profiles_column_privacy`
- `enable_worker_ratings_rls_public_read`

This is a history/reproducibility gap, not evidence that those live changes are absent. Their source should be recovered from repository history or documented snapshots before future schema rebuilds.

### Migration bundle safety

The previous `build-apply-sql.mjs` used a fixed timestamp baseline from 1 Dec. That was unsafe because the live project had already applied many migrations after that date through MCP-generated ledger versions. Re-running the old bundle could replay already-applied DDL.

The generator now requires a fresh, exact status inventory, checks that every repository migration is classified once, refuses inventories older than seven days, and excludes blocked/superseded migrations. The pending SQL bundle now contains only the staged daily security-posture migration. The blocked ClamAV and superseded profile migrations are outside `supabase/migrations/` and are never included. Always re-check the live ledger immediately before applying the pending SQL.

### Media library: fixed and applied

The owner media API references `public.media_library`, but the table was absent in the live database. The migration used an unqualified `uuid_generate_v4()` default; it has been changed to PostgreSQL's built-in `gen_random_uuid()`.

The corrected migration was applied as live version **`20261215081407`** and the migration file was renamed to match that ledger version. Post-apply verification confirmed:

- table exists and RLS is enabled;
- three policies exist;
- anon has no SELECT;
- authenticated table privileges are SELECT/INSERT/DELETE only (no UPDATE);
- primary-key default is `gen_random_uuid()`;
- a rollback-only non-admin probe saw zero rows and its INSERT was denied.

**Owner-access blocker:** the live `profiles` table currently contains only `client` and `freelancer` roles; there is no `admin` profile. `public.is_admin()` grants admin behavior only when the authenticated profile has `role = 'admin'`. `public.provision_admin_user(uuid)` is restricted to `postgres/service_role`. No account was promoted because the owner account to provision was not identified. Until an owner/admin profile is provisioned, admin-only media-library access and other admin-only workflows cannot pass a positive live test.

### Security review

- 58 public SECURITY DEFINER functions were inspected; all have a pinned `search_path`.
- Two anon-executable SECURITY DEFINER RPCs remain: `get_worker_record` and `get_client_record`. Their outputs are limited to public profile fields, public work summaries, ratings and portfolio data; they do not return email or phone fields.
- 27 SECURITY DEFINER functions are callable by authenticated users. The inventory confirmed their pinned search paths and recorded auth.uid()/admin-guard usage for triage, but this pass did not complete a manual line-by-line authorization review of all 27. Do not blanket-revoke them; several are required by the app. A dedicated per-function review remains a follow-up.
- `email_outbox`, `payment_events` and `payment_orders` have RLS enabled with no user-facing policies and no anon/authenticated table grants; they are service-role-only by design.
- The live `messages` ACL is limited to authenticated SELECT/INSERT/UPDATE; authenticated DELETE/TRUNCATE/REFERENCES/TRIGGER and anon SELECT are false. Conversation, message and file-transfer tables have RLS policies.

## Supabase migrations deliberately not applied

- **Daily security posture cron:** `supabase/pending/20261206090000_add_daily_security_posture_cron.sql` had invalid single-dollar `DO # GAHONSH Three-Platform Deep Audit — 15 December 2026

**Repository:** `gahonsh-blip/gahonsh-blip.github.io`  
**Supabase project:** `evdpmombgymthzqegqwr`  
**Cloudflare Worker:** `gahonsh-freelancing-file-transfer`  
**Main baseline before this remediation:** `20a4e708bf8f4da7e6bdc68f1f3804677f16405e`

## Executive summary

The review covered GitHub pull requests and high-signal orphan branches, the live Cloudflare Worker/R2 configuration and deployment history, and the live Supabase migration ledger, grants, RLS policies and privileged functions.

Three previously ready PRs were merged before this remediation:

- **PR #162** — n8n production hosting files (configuration/docs only; no server was deployed).
- **PR #154** — dated audit documentation.
- **PR #145** — live file-scan migration verification documentation.

The audit identified and corrected code/documentation issues in file safety, migration execution, and CI deployment diagnostics. The live Supabase media-library migration was also applied and verified. The current branch intentionally does **not** apply the daily scheduled audit migration or the ClamAV quarantine migration; their operational consequences are described below.

## GitHub: open PRs and unmerged branches

### Open PRs reviewed

The repository had 10 open PRs before the three merges above. The remaining PRs are stale or superseded:

| PR | Finding | Disposition |
|---|---|---|
| #201 | Messaging review predates the merged private-conversation implementation and has stale release claims. | Close as superseded. |
| #200 | 14 Dec readiness snapshot is outdated against current Main and live Supabase state. | Close; this report replaces it. |
| #182 | Duplicate/current-main messaging integration; the supported implementation is already in Main via #204. | Close as superseded. |
| #179 | Earlier private interview messaging implementation; superseded by #204. | Close as superseded. |
| #131 | Scanner status report is older than the current R2/legacy-storage split and scanner evidence. | Close; current safety document replaces it. |
| #121 | The private `.git/` metadata rejection is already in Main. Its useful EICAR wording correction was ported into this remediation. | Close as superseded. |
| #112 | Duplicate earlier `.git/` ZIP rejection; current Main already contains the protection and regression checks. | Close as superseded. |

PRs #162, #154 and #145 are merged. Their changes are not a substitute for deployment of n8n or a live client/freelancer acceptance test.

### High-signal unmerged branches checked

The repository has **210 branches**. The following branches were compared with Main because their names/history indicate security, migration, messaging or file-transfer work:

- `feat/marketplace-production-readiness-2026-12-11`: 91 commits ahead and 36 behind. It is a long-running, divergent integration branch with older copies of core files. Do not merge wholesale; it risks rolling back later Main changes.
- `feat/private-messaging-api-port-2026-12-14`: 61 ahead / 24 behind. The current messaging client, messages page, chat widget and messaging test files at its latest relevant commit match Main. Its message-grant revocation is already reflected in Main and live grants.
- `audit/file-transfer-runtime-2026-12-12`: 6 ahead / 53 behind. Worker source, R2 regression script and audit document match Main; its extra picker assertions are covered by current session-gate and R2 policy tests.
- `fix/profile-metadata-integrity-2026-12-14`: diverged, but its profile migration is already in Main; its client file is older than the current messaging implementation.
- `fix/supabase-migration-version-sync`: old branch; the relevant resume migration file is identical to Main.
- `fix/reconcile-binary-mime-migration-ledger`: its MIME migration and test work are already represented in Main and the live migration ledger.
- `fix/pending-migration-bundle`: 1 ahead / 274 behind; its static timestamp-baseline bundle generator is unsafe and has been replaced by the fail-closed inventory-based generator in this remediation.
- `chore/automate-r2-worker-deployment`: 2 ahead / 122 behind; Main already contains the newer deployment workflow.
- `feat/clamav-async-quarantine`: 5 ahead / 130 behind. Its migration remains blocked because no Cloudflare Queue/consumer is provisioned.
- `fix/security-views-and-definer-grants`: 1 ahead / 281 behind; too stale and broad to merge safely.

No orphan branch in this list was merged wholesale. Where useful fixes were already present in Main, the branch was treated as superseded rather than merged.

## GitHub: code corrections in this remediation

1. Added compiled Java `.class` to the explicit blocked-extension set in both the browser upload policy and Cloudflare Worker. The browser/Worker policy-parity test now asserts it.
2. Removed an unused EICAR signature constant from the browser scanner. The browser pre-check never performed antivirus detection; test wording and `docs/FILE-SAFETY.md` now state that clearly.
3. Updated the R2 Worker deploy workflow's Supabase Auth health probe to retry three times and print HTTP status plus the safe response body. The health gate remains strict; it was not removed or weakened.
4. Added CI replay tests for the media-library and security-posture migrations.
5. Added `test:migration-status` to the test chain so the repository migration inventory is fully classified and the pending bundle cannot silently include blocked/applied migrations.

## Cloudflare: live Worker and R2 findings

- Current production Worker deployment remains version `9768bf28-a78f-4cb8-b48d-8cf6a8f53518`, deployed by Wrangler on **12 Dec 2026**. The audit-branch pushes did not create a Cloudflare deployment; the main-only workflow guard prevented deployment.
- The Worker is bound to the private R2 bucket `gahonsh-freelancing-files`, Supabase URL/publishable key and the scan-finalization HMAC secret. No service-role key is bound to the Worker.
- Current configured limits: **150 MiB per file**, **8 MiB multipart parts**. The legacy Supabase Storage bucket is a separate **25 MiB** path.
- The Worker enforces JWT/project access, file extension/signature rules, ZIP structure, traversal/symlink/`.git`/nested-archive protections and HMAC-protected scan finalization.
- **No Cloudflare Queue or antivirus consumer is configured.** A Worker `scan_status = 'clean'` is a structural-safety result, not an antivirus verdict.
- Worker observability logs/traces are not enabled in the inspected deployment settings.
- The previous GitHub Worker deploy run on 8 Dec deployed but failed its post-deploy Supabase Auth health probe with HTTP 503. Supabase documents `GET /auth/v1/health` as the valid Auth health endpoint. The workflow now retries and reports the upstream response; the next Main deployment must pass this postflight check.

## Supabase: live project findings

The live project was healthy when inspected. The migration ledger contained 52 applied entries before the media-library migration and now contains **53**, including `20261215081407 add_media_library`.

### Migration reconciliation

The active `supabase/migrations/` folder now contains only the 48 local migrations confirmed applied in the live ledger. Non-applied SQL was moved out of that folder so a routine `supabase db push` cannot apply it accidentally. The inventory in `supabase/apply/migration-status.json` records:

- 48 applied migrations under `supabase/migrations/`;
- 1 pending migration under `supabase/pending/20261206090000_add_daily_security_posture_cron.sql`;
- 1 blocked migration under `supabase/blocked/20261207010000_add_clamav_async_quarantine.sql`;
- 1 superseded migration archived under `supabase/archive/superseded/20261124000000_harden_profiles_read_access.sql`.

Five already-applied remote migration entries have no matching SQL source file in Main:

- `repair_admin_overview_rpc`
- `repair_admin_profiles_rpc_prerequisite`
- `add_contact_messages_admin_only`
- `restore_profiles_column_privacy`
- `enable_worker_ratings_rls_public_read`

This is a history/reproducibility gap, not evidence that those live changes are absent. Their source should be recovered from repository history or documented snapshots before future schema rebuilds.

### Migration bundle safety

The previous `build-apply-sql.mjs` used a fixed timestamp baseline from 1 Dec. That was unsafe because the live project had already applied many migrations after that date through MCP-generated ledger versions. Re-running the old bundle could replay already-applied DDL.

The generator now requires a fresh, exact status inventory, checks that every repository migration is classified once, refuses inventories older than seven days, and excludes blocked/superseded migrations. The pending SQL bundle now contains only the staged daily security-posture migration. The blocked ClamAV and superseded profile migrations are outside `supabase/migrations/` and are never included. Always re-check the live ledger immediately before applying the pending SQL.

### Media library: fixed and applied

The owner media API references `public.media_library`, but the table was absent in the live database. The migration used an unqualified `uuid_generate_v4()` default; it has been changed to PostgreSQL's built-in `gen_random_uuid()`.

The corrected migration was applied as live version **`20261215081407`** and the migration file was renamed to match that ledger version. Post-apply verification confirmed:

- table exists and RLS is enabled;
- three policies exist;
- anon has no SELECT;
- authenticated table privileges are SELECT/INSERT/DELETE only (no UPDATE);
- primary-key default is `gen_random_uuid()`;
- a rollback-only non-admin probe saw zero rows and its INSERT was denied.

**Owner-access blocker:** the live `profiles` table currently contains only `client` and `freelancer` roles; there is no `admin` profile. `public.is_admin()` grants admin behavior only when the authenticated profile has `role = 'admin'`. `public.provision_admin_user(uuid)` is restricted to `postgres/service_role`. No account was promoted because the owner account to provision was not identified. Until an owner/admin profile is provisioned, admin-only media-library access and other admin-only workflows cannot pass a positive live test.

### Security review

- 58 public SECURITY DEFINER functions were inspected; all have a pinned `search_path`.
- Two anon-executable SECURITY DEFINER RPCs remain: `get_worker_record` and `get_client_record`. Their outputs are limited to public profile fields, public work summaries, ratings and portfolio data; they do not return email or phone fields.
- 27 SECURITY DEFINER functions are callable by authenticated users. The inventory confirmed their pinned search paths and recorded auth.uid()/admin-guard usage for triage, but this pass did not complete a manual line-by-line authorization review of all 27. Do not blanket-revoke them; several are required by the app. A dedicated per-function review remains a follow-up.
- `email_outbox`, `payment_events` and `payment_orders` have RLS enabled with no user-facing policies and no anon/authenticated table grants; they are service-role-only by design.
- The live `messages` ACL is limited to authenticated SELECT/INSERT/UPDATE; authenticated DELETE/TRUNCATE/REFERENCES/TRIGGER and anon SELECT are false. Conversation, message and file-transfer tables have RLS policies.

## Supabase migrations deliberately not applied

 delimiters. These are corrected to `DO $` and CI now replays the staged migration. It installs `pg_cron` and schedules twice-daily snapshots. It remains pending because enabling a recurring database job is an operational change; owner approval is required before applying it.
- **ClamAV async quarantine:** `supabase/blocked/20261207010000_add_clamav_async_quarantine.sql` is deliberately blocked. It sets existing clean R2 file records back to `pending`, but there is no Cloudflare Queue/consumer to rescan them. Applying it now could make existing project downloads unavailable without a recovery path.

## Acceptance still pending

This work does not claim full marketplace acceptance. The next separate test should use the real existing Client and Freelancer accounts for browser-level messaging, upload/download, refresh, read receipts and unauthorized third-account access. That two-account browser E2E was not run as part of this infrastructure audit.


## Final merge and deployment verification

The remediation was merged in **PR #206** at **15 Dec 2026 08:26 UTC**.

- **Main commit:** `0dd8e12ead3f74b4f19e18a8f5e9770cfd305d19`
- **Marketplace CI:** run #49497309744 — success.
- **GitHub Pages deployment:** run #49497307094 — success.
- **Cloudflare R2 Worker deployment:** run #49497309721 — success; production version `ddbaea9c-a921-4b27-a9c1-87a7da1e2d9f`, 100% traffic, health checks passed.
- The seven stale PRs listed above are closed. There are no open PRs after the merge.
- The live media-library RLS probe was rolled back; the table remains empty. No admin profile exists, so a positive admin-access test remains pending owner-account provisioning.
- Real Client/Freelancer browser E2E remains the next separate acceptance test; it was not run during this infrastructure remediation.
