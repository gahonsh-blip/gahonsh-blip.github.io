# Worker and Client Records

Records give a freelancer a public-facing work summary and give a signed-in member
a private earnings or spend history. Client identity is deliberately limited
and never shown to anonymous visitors.

## What is shown

| Viewer | Worker record (Work Passport) | Client record |
| --- | --- | --- |
| Anonymous visitor | Freelancer display name (first name + last initial), skills, title, public profile fields, ratings and published portfolio/work summary | No client profile or company identity; public job cards use a neutral client label |
| Signed-in marketplace member | Same public freelancer summary | Client first name and limited activity counts only when viewing their own account or when a proposal/contract relationship exists; no company identity, email, phone, spend or contract amounts |
| Signed-in owner | Public freelancer summary plus private earnings and per-project amounts in own Records tab | Own full profile, private spend and contract amounts in own Records tab |

Public freelancer profiles use a display name rather than the account's full
legal name. Client company details are not exposed through public directory
records. `get_client_record(uuid)` requires authentication and a current relationship: the caller must own the client account or have a submitted, shortlisted or accepted proposal / contract with that client. Withdrawn and rejected proposals no longer qualify. It returns only a first-name label plus aggregate activity counts; unrelated signed-in users receive no record. Email, phone, budgets, spend,
contract amounts and counterpart identities remain private. The success score
is 60% completion rate plus 40% rating and stays `NULL` for a member with no
finished work and no reviews.

Work samples come from `portfolio_items`. Only the owning freelancer may add or
remove one; published samples remain publicly readable. `public_profiles` is
restricted to freelancer rows and runs as `security_invoker`. Client records
are member-only.

## Database setup

The record functions are part of `docs/marketplace-schema.sql`. If the live
project was created before the record feature, apply the standalone migration
once in the Supabase SQL Editor:

```text
supabase/migrations/20261125000000_worker_client_records.sql
```

The migration creates or replaces:

- `public.get_worker_record(uuid)`
- `public.get_client_record(uuid)`
- `public.get_my_record()`
- `public.complete_contract(uuid)`

It assumes the base marketplace schema (including `worker_ratings`) is already
applied. The portfolio and client-business additions ship in
`supabase/migrations/20261216000000_add_portfolio_and_client_business_profile.sql`.
The proposed privacy migration is staged at
`supabase/blocked/20261222080000_align_marketplace_profile_privacy.sql`, not in
the active migrations folder. It is intentionally blocked because its client
record RPC needs relationship-scoped authorization and CI/staging checks. Do
not apply it to any database until those issues are resolved and the owner
explicitly approves. After deployment, verify the anonymous and authenticated
access matrix below.

## Local export

Both the public record modal and the portal Records tab can download the
record as JSON or CSV. The file is built in the browser with a `Blob` and saved
with a download link. Nothing is sent to the website, Supabase Storage, or a
third party.

## Verification

```bash
npm run test:schema
npm run test:local
npm test
```

The local engine tests complete a contract and assert that the public worker
summary is updated while the owner sees earnings and spend.

Owner profile reads use the authenticated `get_my_profile()` RPC after the privacy migration. The touched SECURITY DEFINER functions use an empty search path and schema-qualified objects; direct reads of `profiles.full_name` are revoked for both anonymous and authenticated members. A client viewing their own completed work retains the hired freelancer's full name inside `get_my_record()`, while public directory cards remain masked.

## Privacy migration verification

The privacy alignment migration is covered by
`npm run test:profile-privacy-migration`. After the reviewed migration is
applied to a staging database, verify that anonymous users can read only the
freelancer directory, cannot select `profiles.full_name` or client company
columns, and cannot execute `get_client_record(uuid)`. Verify that a signed-in
member can read the limited client summary and that `get_my_record()` still
returns only the caller's private record.
