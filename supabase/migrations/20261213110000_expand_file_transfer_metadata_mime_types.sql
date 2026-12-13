-- Keep the file_transfers metadata MIME constraint in sync with the
-- authoritative FILE_MIME_BY_EXT map used by supabase-client.js.
-- The bucket allow-list was expanded separately, but R2 upload-start inserts
-- the mapped MIME into public.file_transfers before multipart transfer begins.
-- Without these values, legitimate media/design/dataset files fail at metadata
-- insertion even though the private bucket and Worker support them.
ALTER TABLE public.file_transfers
    DROP CONSTRAINT IF EXISTS file_transfers_type_allowed;

ALTER TABLE public.file_transfers
    ADD CONSTRAINT file_transfers_type_allowed
    CHECK (
        file_type IS NULL OR file_type = ANY (ARRAY[
            'application/octet-stream',
            'application/pdf',
            'image/png', 'image/jpeg', 'image/webp', 'image/gif',
            'application/zip', 'application/x-zip-compressed',
            'text/plain', 'text/csv', 'text/markdown', 'text/tab-separated-values',
            'application/json', 'application/xml', 'text/xml', 'text/yaml', 'application/x-yaml',
            'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'application/vnd.oasis.opendocument.text',
            'application/vnd.oasis.opendocument.spreadsheet',
            'application/vnd.oasis.opendocument.presentation',
            'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/flac',
            'video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/webm', 'video/x-matroska',
            'image/tiff', 'image/heic',
            'application/vnd.apache.parquet', 'application/vnd.apache.arrow.file',
            'application/avro', 'application/x-ndjson', 'application/vnd.sqlite3'
        ]::text[])
    );
