-- Accept the common Windows/Chrome/Edge ZIP MIME alias during cache transitions.
-- New frontend builds normalize ZIP uploads to application/zip; this alias also
-- lets older cached clients complete uploads while their JS bundle refreshes.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'job-attachments') THEN
    RAISE EXCEPTION 'job-attachments bucket is missing; apply the base file-transfer migration first';
  END IF;
END $$;

UPDATE storage.buckets
SET allowed_mime_types = ARRAY(
  SELECT DISTINCT mime
  FROM unnest(
    COALESCE(allowed_mime_types, ARRAY[]::text[])
    || ARRAY['application/zip', 'application/x-zip-compressed']::text[]
  ) AS mime
),
public = FALSE,
file_size_limit = 26214400
WHERE id = 'job-attachments';
