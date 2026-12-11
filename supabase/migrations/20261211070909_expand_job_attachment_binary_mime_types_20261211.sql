-- Allow legitimate media, design and dataset deliverables in the private
-- project attachment bucket. Unknown extensions use application/octet-stream
-- and are served only through the authenticated attachment download endpoint.
-- Keep the existing 25 MiB legacy Supabase transport limit unchanged.
UPDATE storage.buckets AS bucket
SET allowed_mime_types = ARRAY(
        SELECT DISTINCT mime
        FROM unnest(
            COALESCE(bucket.allowed_mime_types, ARRAY[]::text[]) || ARRAY[
                'application/octet-stream',
                'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/flac',
                'video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/webm', 'video/x-matroska',
                'image/tiff', 'image/heic',
                'application/vnd.apache.parquet', 'application/vnd.apache.arrow.file',
                'application/avro', 'application/x-ndjson', 'application/vnd.sqlite3'
            ]::text[]
        ) AS entries(mime)
        ORDER BY mime
    )
WHERE bucket.id = 'job-attachments';
