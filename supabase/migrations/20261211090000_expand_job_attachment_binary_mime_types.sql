-- Allow legitimate media, design and dataset deliverables in the private
-- project attachment bucket. Unknown extensions use application/octet-stream
-- and are served only through the authenticated attachment download endpoint.
-- Keep the existing 25 MiB legacy Supabase transport limit unchanged.
UPDATE storage.buckets
SET allowed_mime_types = (
    SELECT ARRAY(
        SELECT DISTINCT mime
        FROM unnest(
            COALESCE(allowed_mime_types, ARRAY[]::text[]) || ARRAY[
                'application/octet-stream',
                'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/flac',
                'video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/webm', 'video/x-matroska',
                'image/tiff', 'image/heic',
                'application/vnd.apache.parquet', 'application/vnd.apache.arrow.file',
                'application/avro', 'application/x-ndjson', 'application/vnd.sqlite3'
            ]::text[]
        ) AS mime
        ORDER BY mime
    )
)
WHERE id = 'job-attachments';

COMMENT ON COLUMN storage.buckets.allowed_mime_types IS
'Private job attachments accept common document/image/text types plus inert binary media/design/dataset MIME types. Unknown extensions use application/octet-stream; file_size_limit remains 25 MiB on the legacy Supabase path.';
