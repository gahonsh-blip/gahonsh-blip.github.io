-- A neutral default prevents new file rows from claiming VirusTotal was used
-- when no explicit scanner engine was recorded. Existing historical verdicts are
-- intentionally untouched; only the default for future inserts is changed.
ALTER TABLE public.file_transfers
  ALTER COLUMN scan_engine SET DEFAULT 'not_scanned';

COMMENT ON COLUMN public.file_transfers.scan_engine IS
  'Scanner or structural-check engine explicitly recorded for this file; not_scanned means no engine has recorded a verdict.';
