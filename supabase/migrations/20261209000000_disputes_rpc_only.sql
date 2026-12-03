-- A dispute must be opened by open_contract_dispute(), which inserts the case
-- and flips the contract to `disputed` in one transaction. `authenticated`
-- also held INSERT on the table, so a member could write a dispute row
-- directly: the case existed, the contract stayed `active`, and
-- resolve_dispute() (which only moves a `disputed` contract) could never close
-- it. The RPC is SECURITY DEFINER and needs no member grant.
--
-- Idempotent and safe to re-run.

REVOKE INSERT ON public.disputes FROM anon, authenticated;
GRANT SELECT ON public.disputes TO authenticated;

DROP POLICY IF EXISTS disputes_party_open ON public.disputes;
