# Client received-proposals visibility incident — 6 December 2026

## Reported behaviour
A freelancer submitted a proposal to a client-owned project, but the client still saw a zero proposal count and no received proposal in the Manage Proposals flow after the first dashboard-only patch.

## Production evidence
Read-only checks against the live `freelancing` Supabase project confirmed:
- Project: Professional Website Development for GAHANS COACHING CENTER – Child Play School
- Project row has one related proposal.
- The proposal is readable under an authenticated SQL session representing the owning client.
- The live `proposals_read` RLS policy permits SELECT for the freelancer, the owning client of the related job, or an admin.
- The live `trg_sync_job_proposals_count` trigger exists and runs after proposal INSERT or DELETE.
- Despite the proposal row existing, `jobs.proposals_count` was zero.

## Root cause confirmed in the live database
The proposal-count trigger calls `UPDATE public.jobs SET proposals_count = ...`. That update fires `validate_job_mutation()`, whose BEFORE UPDATE body unconditionally assigned `NEW.proposals_count := OLD.proposals_count`. The validation trigger therefore discarded the value written by the count trigger. The count remained zero even though the proposal row existed.

The earlier PR #80 fixed the dashboard's use of the wrong query field, but it could not fix this independent database trigger conflict. The job-details page also reads `jobs.proposals_count` for its proposal badge, so it continued to display zero.

## Corrective change
- Remove the counter overwrite from `validate_job_mutation()`.
- Revoke direct UPDATE privilege on `jobs.proposals_count` from `PUBLIC`, `anon` and `authenticated`. The SECURITY DEFINER count trigger retains its trusted write path; browser users cannot forge the counter.
- Backfill every job's counter from the actual number of related proposal rows.
- Add a schema regression check to prevent the validation trigger from overwriting the derived counter again.

## Production migration applied and verified
- Supabase migration `20261206111546_fix_job_proposal_counter_trigger_20261206` applied successfully.
- The affected job now has `proposals_count = 1`, matching the actual proposal row count of 1.
- A rollback-only INSERT/DELETE regression probe passed: the counter moved 0 → 1 → 0 as expected.
- Privilege checks confirmed authenticated users cannot UPDATE the jobs table or its proposal counter, while the allowed job title column remains editable.

## Verification gates
- Live evidence confirmed one proposal row and a zero stored counter before the correction.
- Live authenticated-role read confirmed the owning client can read the proposal and freelancer's public display fields.
- The live trigger and conflicting validation function were inspected.
- After the migration, verify the affected job reports `proposals_count = 1`, then verify the Client Dashboard count and Manage Proposals card in the real browser session.
- Do not call the end-to-end UI test complete until the user confirms the proposal is visible in their Client account.
