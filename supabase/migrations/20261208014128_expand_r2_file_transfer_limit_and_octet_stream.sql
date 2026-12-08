-- R2 transfer metadata supports the Worker’s 150 MiB maximum.
-- Keep a finite ceiling; do not remove the constraint.
ALTER TABLE public.file_transfers
  DROP CONSTRAINT IF EXISTS file_transfers_size_cap;
ALTER TABLE public.file_transfers
  ADD CONSTRAINT file_transfers_size_cap
  CHECK (file_size_bytes IS NULL OR file_size_bytes <= 157286400);

-- R2 uploads can have an unknown browser MIME. Downloads remain attachments
-- with nosniff, and scan verdicts remain required before download.
ALTER TABLE public.file_transfers
  DROP CONSTRAINT IF EXISTS file_transfers_type_allowed;
ALTER TABLE public.file_transfers
  ADD CONSTRAINT file_transfers_type_allowed
  CHECK (
    file_type IS NULL OR file_type = ANY (ARRAY[
      'application/octet-stream',
      'application/pdf',
      'image/png','image/jpeg','image/webp','image/gif',
      'application/zip','application/x-zip-compressed',
      'text/plain','text/csv','text/markdown','text/tab-separated-values',
      'application/json','application/xml','text/xml','text/yaml','application/x-yaml',
      'application/msword','application/vnd.ms-excel','application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.oasis.opendocument.text',
      'application/vnd.oasis.opendocument.spreadsheet',
      'application/vnd.oasis.opendocument.presentation'
    ]::text[])
  );
