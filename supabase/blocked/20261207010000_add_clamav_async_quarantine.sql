-- Asynchronous ClamAV scanning for private R2 project files.
BEGIN;
ALTER TABLE public.file_transfers
  ADD COLUMN IF NOT EXISTS scan_queued_at timestamptz,
  ADD COLUMN IF NOT EXISTS scan_started_at timestamptz;

-- A structural-only verdict is not an antivirus verdict. Re-quarantine old R2
-- objects so the new queue can rescan them before they are downloadable.
UPDATE public.file_transfers
SET scan_status='pending', scan_engine=NULL,
    scan_detail='Awaiting a real ClamAV scan. This file remains private.'
WHERE storage_provider='r2' AND scan_status='clean'
  AND coalesce(scan_engine,'') NOT ILIKE 'ClamAV%';

UPDATE public.file_transfers
SET scan_status='pending', scan_engine=NULL,
    scan_detail=coalesce(scan_detail,'Awaiting a supported antivirus scan.')
WHERE scan_status NOT IN ('pending','queued','scanning','clean','infected','suspicious','error');

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid='public.file_transfers'::regclass AND contype='c'
      AND pg_get_constraintdef(oid) ILIKE '%scan_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.file_transfers DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;

ALTER TABLE public.file_transfers
  ADD CONSTRAINT file_transfers_scan_status_check
  CHECK (scan_status IN ('pending','queued','scanning','clean','infected','suspicious','error'));

CREATE INDEX IF NOT EXISTS file_transfers_r2_scan_queue_idx
  ON public.file_transfers(created_at)
  WHERE storage_provider='r2' AND scan_status='pending';

REVOKE UPDATE ON public.file_transfers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.file_transfers TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
