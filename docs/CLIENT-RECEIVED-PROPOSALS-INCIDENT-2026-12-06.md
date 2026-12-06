# Client received-proposals visibility incident — 6 December 2026

## Reported behaviour
A freelancer submitted a proposal to a client-owned project, but the client did not see the application on the client side.

## Production evidence
Read-only query against the live `freelancing` Supabase project found a matching live record:
- Project: Professional Website Development for GAHANS COACHING CENTER – Child Play School
- Proposal status: `submitted`
- Proposal created: 2026-12-06 10:56:00 UTC
- Proposal row joins to the expected job and its client owner.

The live `proposals_read` RLS policy permits SELECT when the authenticated user is the freelancer, the owning client of the related job, or an admin. The policy therefore includes the intended client access path. No database permission change was made.

## Root cause found in Client Dashboard
`GahonshDB.Jobs.getMyJobs()` selects each owned job with an embedded relation:
`proposals:proposals (id, status, bid_amount)`.
The Client Dashboard rendered its Manage Proposals button using `j.proposals_count`, a field that this query does not return. Consequently, the dashboard could show a misleading zero even when proposals existed.

## Change
The dashboard now counts `j.proposals.length` when the embedded relation is present, and falls back to `j.proposals_count` for compatibility. The existing Manage Proposals link continues to open `job-details.html?id=<job-id>`, whose owner view loads the full received proposal list.

## Verification and remaining work
- Confirmed live submitted proposal exists for the reported GAHANS COACHING CENTER project.
- Confirmed RLS policy includes owning-client SELECT access.
- Updated Client Dashboard proposal count expression.
- A full authenticated browser test using the user's real client account is still required to confirm the rendered proposal card and client actions. Do not treat the production UI as verified until deployment and that browser test pass.
