# Security & Privacy Model

This page describes who may read or change a marketplace profile, and where
private data is allowed to travel. It covers the Supabase backend and the
browser-local fallback.

## Principles

1. **Own-row writes.** A signed-in user can update only their own profile. The
   SQL policy is `auth.uid() = id OR public.is_admin()`, and the client
   `updateMyProfile()` always scopes the update to the signed-in user.
2. **Public data through a view.** The directory reads `public_profiles`, which
   exposes freelancer rows only, uses a masked display name, and runs as the
   caller (`security_invoker`). Client rows and company fields are not public.
   Anonymous access to the base table is restricted by RLS and column grants.
3. **Private fields stay private.** `email` and `phone_number` are never
   granted to the public roles. The owner reads email through the
   `admin_profiles` view, which returns rows only when `public.is_admin()` is
   true.
4. **No password material.** Supabase Auth stores passwords outside
   `public.profiles`. The offline engine stores a per-user salt and a SHA-256
   hash only; the public profile allow-list removes both.
5. **Allow-list, not black-list.** Profile updates copy a fixed list of fields.
   A new column or an alias such as `_email` cannot become writable by
   accident.

## Data classification

| Field | Visibility |
| :--- | :--- |
| `id`, `public_display_name`, `avatar_url`, `role`, `location`, `bio`, `title`, `hourly_rate`, `skills`, `is_verified`, `created_at` | Public freelancer directory only; name is first name + last initial |
| `has_resume` | Public directory boolean only. Filename, size and update timestamp are private; `get_resume_metadata()` allows the owner, an admin, or a client with a submitted, shortlisted or accepted proposal. The PDF stays in the private `resumes` bucket and needs an authorized signed URL. |
| `email` | Admin only, through `admin_profiles`; the signed-in user also sees their own email from Supabase Auth. |
| `phone_number` | Not granted to public roles. |
| `profiles.full_name` | No direct SELECT for anon or authenticated roles. The owner reads their own full name through `get_my_profile()`; the admin uses `admin_profiles()`; a client sees a hired freelancer's full name only in their own `get_my_record()`. |
| Client company fields | Not returned to anonymous users or the public directory. |
| Password salt/hash | Supabase Auth internal; offline engine internal, never returned. |
| `role`, `is_verified` | Admin only. The `protect_profile_immutable_fields` trigger blocks self-service changes. |

## Access matrix

| Actor | Own profile | Another profile | Email / phone | Password material |
| :--- | :--- | :--- | :--- | :--- |
| Anonymous | — | Public freelancer directory only; no client rows or legal full names | — | — |
| Signed-in user | Read/write allow-listed fields | Public freelancer directory; limited client summary via authenticated RPC | Own email from Auth; phone not returned | — |
| Admin | Read/write | Read safe fields + email via `admin_profiles` | Email yes; phone no | — |

`profiles` has no `INSERT` or `DELETE` policy. Rows are created by the
`handle_new_user` trigger, and deleting an auth user cascades to the profile.

## Write path

```text
profile editor / chat assistant
        │
        ▼
Profiles.updateMyProfile(data)
        │  allow-list: full_name, avatar_url, location, bio, title,
        │             hourly_rate, skills, phone_number
        │  ignored: id, email, role, is_verified, _salt, _hash, _email
        ▼
UPDATE profiles ... WHERE id = auth.uid()      -- RLS: own row or admin
        │
        ▼
protect_profile_immutable_fields trigger       -- blocks role/email/is_verified
```

## Deploy the migration

Existing Supabase projects need
`supabase/migrations/20261124000000_harden_profiles_read_access.sql`. It is
idempotent and does four things:

1. Revokes table-level `SELECT` on `profiles` from `anon` / `authenticated`.
2. Grants only the safe directory columns (plus resume metadata).
3. Creates `admin_profiles` gated by `public.is_admin()`.
4. Re-grants `public_profiles`.

After applying it, reload the PostgREST schema cache if the new view is not
visible immediately:

```sql
NOTIFY pgrst, 'reload schema';
```

### New profile-privacy alignment (staged, not yet deployed)

The follow-up migration `supabase/blocked/20261222080000_align_marketplace_profile_privacy.sql`
is intentionally blocked pending owner review and staging verification. It
removes direct full-name/company grants, drops legacy permissive profile-read
policies, masks public freelancer names, and relationship-gates client summaries.
Do not apply it to production until the staged rollout is approved.

### Verify

```sql
-- Both should be false.
select has_column_privilege('anon', 'public.profiles', 'email', 'select');
select has_column_privilege('authenticated', 'public.profiles', 'email', 'select');

-- Returns rows only when the caller is an admin.
select * from public.admin_profiles;
```

The admin page falls back to the safe columns plus `session.user.email` if the
view is missing, so it keeps working while the migration is pending, but email
will be blank until the view exists.

### Who runs the migration, and where the credentials go

The owner runs migrations in the Supabase dashboard, signed in directly at
`supabase.com`. Nobody else needs the login: the repository has everything
required (`docs/marketplace-schema.sql` and `supabase/migrations/`), so a
migration is a copy-paste, not a service to delegate.

- **Never enter the Supabase password, a session cookie, or the service-role key
  on a page you reached from a chat message, an email or any other third-party
  link** — including "profile setup", "browser handoff" and "connect your
  account" pages. Those pages are indistinguishable from a credential-phishing
  form, and the Supabase login grants full control of the database.
- The service-role key bypasses RLS. It belongs in the Edge Function environment
  only, never in a browser, a chat, a screenshot or a commit.
- A check that needs a signed-in member (`npm run check:live-security`) takes a
  **disposable test account** through `AUDIT_EMAIL` / `AUDIT_PASSWORD`. Use that
  instead of the owner's account.

## Security Advisor: what is fixed, and what is accepted

Supabase's Advisor reports three shapes on this schema. Two are now closed at
the source; one is a deliberate design with a test.

| Advisor finding | Answer |
|---|---|
| View `public_profiles` is `SECURITY DEFINER` | **Fixed.** It sets `security_invoker = on`, so it runs with the caller's privileges and the row policy on `profiles` applies. It only selects columns `anon` already holds grants for, so the directory still works for visitors |
| Views `admin_profiles` or `worker_ratings` are `SECURITY DEFINER` | **Closed at the source.** Neither is a view any more. `admin_profiles()` is a `SECURITY DEFINER` function with an `IF NOT public.is_admin() THEN RETURN;` gate, granted to `authenticated` only. `worker_ratings` is a table maintained by triggers on `contracts` and `reviews`, so a visitor reads the aggregate without any grant on the base rows. `npm run check:sql` asserts that no public view lacks `security_invoker` and that a non-admin gets zero rows from `admin_profiles()` |
| A `SECURITY DEFINER` function is executable by `authenticated` | **Granted by name only.** `provision_admin_user()` promotes any id to admin and is service-role only. A hardening build once granted `authenticated` to every definer function, which let any signed-in member make themselves an owner. Section 13 of the schema and both hardening migrations now revoke `PUBLIC`, `anon` and `authenticated`, then grant the member RPCs by name. `npm run check:sql` fails if `provision_admin_user`, `notify_user`, `claim_email_batch` or `settle_email` is executable by a member |
| `SECURITY DEFINER` function has a mutable `search_path` | **Partially fixed in source; live exception remains.** PR #240-touched functions pin `search_path = ''` and schema-qualify references. The live `get_client_record()` and `get_worker_record()` still show `search_path = public, pg_temp` until the blocked privacy migration is approved and applied. Review each privileged RPC against its deployed definition; do not assume a repository change updates production. |
| `anon` can execute `SECURITY DEFINER` functions | **Partially fixed in source; live exception remains.** The source grant model revokes the blanket grant and re-grants named public/member RPCs. The live Advisor still reports `get_client_record()` and `get_worker_record()` as anonymous-executable. The blocked profile-privacy migration is required to close the client RPC exposure; `get_worker_record()` remains intentionally public only if its output is a strictly public, non-sensitive summary. Re-check live ACLs after rollout. |
| Leaked password protection is disabled | **Owner action, and plan-gated.** It is an Auth setting, not SQL: Authentication → Providers → Email → "Prevent use of leaked passwords". Supabase documents it as Pro-plan-and-above, so a Free project keeps the warning; `docs/SETUP.md` Step 2e lists the free controls that partly compensate |

Adding a function means adding its grant in section 13. A function without a
grant is not callable from the browser, which is the intended default; the check
suite lists the ten RPCs a page calls and fails if one loses its grant.

## Offline fallback

`marketplace-local.js` mirrors the same rules in the browser. `publicProfile()`
is an allow-list that matches `public_profiles`; `updateMyProfile()` ignores
identity and privilege fields and validates the editable values. The local
store is per-browser and is not a trust boundary: a user with developer tools
can change their own browser's data, but cannot reach another person's browser.
Supabase RLS is the boundary that protects real accounts.

### The immutability trigger is the escalation guard

`trg_protect_profile_fields` (function `protect_profile_immutable_fields`) is
what stops a member writing `role`, `email` or `is_verified` on their own row.
RLS alone does not stop it: the UPDATE policy allows a member to update their
own profile, so the column rules have to live in the trigger.

It is attached in `docs/marketplace-schema.sql` and repaired by
`supabase/migrations/20261129000000_restore_profile_pii_columns.sql`. The
function reads the row through `to_jsonb(OLD/NEW)` rather than `NEW.email`, so
it keeps working on a project that has not restored the `email` column yet —
`NEW.email` would raise "record NEW has no field email" and break every
profile update instead of protecting it.

Check it against the deployed project, not just the file:

```bash
AUDIT_EMAIL=audit@yourdomain.com AUDIT_PASSWORD='…' npm run check:live-security
```

`FAIL a client cannot promote themselves to admin` means the trigger is not
attached in that project, whatever the committed SQL says.

## Regression tests

- `npm run check:live-security` — signs in to the deployed project as a
  disposable test account and asserts the rules above. It is opt-in because it
  needs a confirmed account.
- `npm run test:local` — 28 cases, including cross-profile update attempts,
  privilege escalation, private-field leaks, and invalid profile values.
- `npm run test:security` — asserts the schema revokes table-level `SELECT`,
  the safe grant excludes `email`/`phone_number`, `public_profiles` excludes
  them, and `admin_profiles` exists and is gated by `is_admin()`.
- `npm run test:schema` — every client table/view/RPC reference resolves to an
  object in `docs/marketplace-schema.sql`.

## Support threads and payment records

- **A support thread is private.** `support_tickets` and `support_messages` have
  no INSERT or UPDATE policy for a browser role. The only writers are
  `open_support_ticket()`, `reply_support_ticket()` and
  `close_support_ticket()`, which check the caller is the member or an admin.
  `is_staff` is set from `public.is_admin()` on the server, so a crafted request
  cannot post as support.
- **A payment row carries no card data.** `payment_transactions` stores the
  amount, the method name, an optional reference string and the computed fee.
  There is no PAN, CVV, expiry or bank credential column, and the browser never
  sends one.
- **The fee is server-side.** `platform_fee()` computes the 2% in SQL; the
  browser cannot record a smaller fee than the published policy.
- **Provider payloads are service-role only.** `payment_events` has RLS on and
  no policy, and no grant to `anon` or `authenticated`. The webhook verifies an
  HMAC-SHA256 signature before it parses the body, and refuses to run without
  `PAYMENT_WEBHOOK_SECRET`.

## Server-maintained tables are read-only to browsers

Supabase grants `INSERT`, `UPDATE` and `DELETE` on every new table in `public`
to `anon` and `authenticated`. A table is therefore private only if it enables
RLS and has no write policy. `worker_ratings` is the case to remember: it is a
trigger-maintained aggregate that is public to read, so it carries RLS, a
SELECT-only policy and `REVOKE INSERT, UPDATE, DELETE`. Without those three, any
visitor holding the public anon key could set their own `avg_rating` to 5 or
delete a competitor's row. `npm run check:sql` asserts the rule for every public
table; `npm run check:live-security` asserts it against the deployed project.

## Voice input

The chat microphone is browser-only. `getUserMedia()` audio is measured in
memory with an `AnalyserNode`; GAHONSH never receives or stores the recording.
The browser's own `SpeechRecognition` service (Google on Chrome, Apple on
Safari, Microsoft on Edge) performs the transcription. Only the text the member
reviews and sends reaches the site, and there is no speech API key in the
repository. The detector's output is advisory: a clear but factually wrong
sentence is still possible, so the message box stays editable and the job
review/Confirm gate is unchanged.

## Marketplace profile privacy alignment (22 December 2026)

The privacy migration `20261222100011_align_marketplace_profile_privacy` is
applied to the production Supabase project. Public freelancer discovery remains
available with first-name + last-initial display names. Anonymous visitors do
not receive client profile rows, legal full names or company identity fields.
The public `get_worker_record()` RPC remains available for public freelancer
summaries and reads through the masked, freelancer-only `public_profiles`
view. `get_client_record(uuid)` is authenticated-only and requires the account
owner or a qualifying proposal/contract relationship; rejected and withdrawn
proposal-only relationships do not qualify.

Post-migration live checks confirmed that anonymous callers see freelancer
rows only, cannot SELECT `profiles.full_name` or company fields, and cannot
execute `get_client_record(uuid)`. The view is `security_invoker=on`, and
the affected record RPCs pin an empty search path.

The role-based PostgreSQL 16 regression suite passed in PR #240, and the
documentation PR #243 passed Marketplace CI run #2203 and was merged. A
separate Supabase staging project was not available. Two-account browser E2E
remains deferred; it is still required before marking the full user journey
QA-closed. See
`docs/PRODUCTION-PRIVACY-ROLLOUT-2026-12-22.md` for the production evidence
and remaining checks.
