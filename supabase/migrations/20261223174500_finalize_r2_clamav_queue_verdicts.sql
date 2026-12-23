-- Allow the private Cloudflare Queue consumer to finalize genuine ClamAV verdicts.
-- The consumer never receives a browser JWT or the service-role key. It signs
-- the verdict with the existing private Worker HMAC secret; this RPC validates
-- that signature before changing a pending R2 row.
BEGIN;

CREATE OR REPLACE FUNCTION public.finalize_r2_file_scan(
  p_file_transfer_id uuid,
  p_status text,
  p_engine text,
  p_detail text,
  p_scanned_at timestamptz,
  p_signature text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_record public.file_transfers%ROWTYPE;
  v_secret text;
  v_message text;
  v_expected text;
  v_role text;
  v_uid uuid;
BEGIN
  v_role := current_setting('request.jwt.claim.role', true);
  v_uid := auth.uid();

  IF coalesce(v_role, '') <> 'service_role' AND v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_status NOT IN ('clean', 'infected', 'suspicious') OR p_engine IS NULL THEN
    RAISE EXCEPTION 'Invalid scan verdict.';
  END IF;

  IF p_status IN ('clean', 'infected') AND p_engine !~* '^ClamAV([-/].*)?$' THEN
    RAISE EXCEPTION 'A clean or infected verdict must come from ClamAV.';
  END IF;
  IF p_status = 'suspicious' AND p_engine <> 'gahonsh-r2-structure-v1' THEN
    RAISE EXCEPTION 'A structural rejection must use the structural scanner marker.';
  END IF;

  IF p_scanned_at IS NULL OR p_scanned_at < now() - interval '5 minutes'
     OR p_scanned_at > now() + interval '1 minute' THEN
    RAISE EXCEPTION 'Scan signature has expired.';
  END IF;

  SELECT secret_value INTO v_secret
  FROM private.file_transfer_worker_secrets
  WHERE secret_name = 'r2-file-transfer';
  IF v_secret IS NULL OR length(v_secret) < 32 THEN
    RAISE EXCEPTION 'R2 scan signer is not configured.';
  END IF;

  v_message := concat_ws(E'\\n',
    p_file_transfer_id::text,
    p_status,
    p_engine,
    coalesce(p_detail, ''),
    to_char(p_scanned_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
  v_expected := encode(
    extensions.hmac(convert_to(v_message, 'UTF8'), convert_to(v_secret, 'UTF8'), 'sha256'),
    'hex'
  );
  IF p_signature IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'Invalid scan signature.';
  END IF;

  SELECT * INTO v_record
  FROM public.file_transfers
  WHERE id = p_file_transfer_id
  FOR UPDATE;

  IF NOT FOUND OR v_record.storage_provider <> 'r2' THEN
    RAISE EXCEPTION 'R2 file record not found.';
  END IF;

  -- Queue redelivery after a successful finalization is safe and idempotent.
  IF v_record.scan_status IN ('clean', 'infected')
     AND v_record.scan_status = p_status
     AND v_record.scan_engine = p_engine THEN
    RETURN true;
  END IF;

  IF v_record.scan_status <> 'pending'
     OR (coalesce(v_role, '') <> 'service_role' AND v_record.uploaded_by <> v_uid) THEN
    RAISE EXCEPTION 'File is not eligible for this scan update.';
  END IF;

  UPDATE public.file_transfers
  SET scan_status = p_status,
      scan_engine = p_engine,
      scan_detail = p_detail,
      scan_report_url = NULL,
      scanned_at = p_scanned_at
  WHERE id = p_file_transfer_id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.finalize_r2_file_scan(uuid, text, text, text, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_r2_file_scan(uuid, text, text, text, timestamptz, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
