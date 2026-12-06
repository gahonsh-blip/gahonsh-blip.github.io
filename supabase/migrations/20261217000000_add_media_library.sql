-- The owner console's media library was browser-local: rows disappeared on a
-- different device and the public site could not use them. This table keeps
-- the same small record (URL + caption) on the server. It is admin-only for
-- both reads and writes; the URL is a reference, so no Storage bucket or file
-- bytes are involved.
CREATE TABLE IF NOT EXISTS public.media_library (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    url TEXT NOT NULL CHECK (url ~* '^https?://[^[:space:]"<>]+$' AND char_length(url) <= 2048),
    caption TEXT CHECK (caption IS NULL OR char_length(btrim(caption)) BETWEEN 1 AND 300),
    created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS media_library_created_by_idx
    ON public.media_library (created_by);
CREATE INDEX IF NOT EXISTS media_library_created_idx
    ON public.media_library (created_at DESC);

REVOKE ALL ON public.media_library FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.media_library TO authenticated;

ALTER TABLE public.media_library ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_library_admin_read ON public.media_library;
CREATE POLICY media_library_admin_read ON public.media_library FOR SELECT
TO authenticated
USING ((select public.is_admin()));

DROP POLICY IF EXISTS media_library_admin_insert ON public.media_library;
CREATE POLICY media_library_admin_insert ON public.media_library FOR INSERT
TO authenticated
WITH CHECK ((select public.is_admin()) AND created_by = (select auth.uid()));

DROP POLICY IF EXISTS media_library_admin_delete ON public.media_library;
CREATE POLICY media_library_admin_delete ON public.media_library FOR DELETE
TO authenticated
USING ((select public.is_admin()));
