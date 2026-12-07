import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const MAX_FILE_BYTES = 25 * 1024 * 1024;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { status: "error", detail: "POST required." });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const scannerUrl = Deno.env.get("CLAMAV_SCANNER_URL")?.replace(/\/+$/, "");
  const scannerToken = Deno.env.get("CLAMAV_AUTH_TOKEN");
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!url || !anonKey || !serviceKey || !token) {
    return json(401, { status: "error", detail: "Authentication or server configuration missing." });
  }
  if (!scannerUrl || !scannerToken) {
    return json(503, { status: "error", detail: "ClamAV is not configured. The file remains quarantined." });
  }

  try {
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json(401, { status: "error", detail: "Sign in before scanning a file." });

    const body = await req.json();
    const fileTransferId = String(body?.fileTransferId || "");
    if (!/^[0-9a-f-]{36}$/i.test(fileTransferId)) return json(400, { status: "error", detail: "Invalid file reference." });

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: record, error: rowError } = await admin
      .from("file_transfers")
      .select("id,job_id,uploaded_by,file_name,storage_path,file_type,file_size_bytes,storage_provider,scan_status")
      .eq("id", fileTransferId)
      .maybeSingle();
    if (rowError || !record) return json(404, { status: "error", detail: "File record not found." });
    if (record.uploaded_by !== authData.user.id) return json(403, { status: "error", detail: "Only the uploader may request this scan." });
    if (record.storage_provider === "r2") return json(409, { status: "error", detail: "R2 files are scanned asynchronously by the Cloudflare Queue." });
    if (String(record.storage_path || "").split("/")[0] !== String(record.job_id)) {
      return json(400, { status: "error", detail: "File path does not belong to this project." });
    }
    if (Number(record.file_size_bytes) < 1 || Number(record.file_size_bytes) > MAX_FILE_BYTES) {
      return json(413, { status: "error", detail: "Supabase Storage scan limit is 25 MiB." });
    }

    const { data: blob, error: downloadError } = await admin.storage.from("job-attachments").download(record.storage_path);
    if (downloadError || !blob) throw new Error("Stored file could not be read for scanning.");
    if (blob.size !== Number(record.file_size_bytes)) throw new Error("Stored file size does not match its metadata.");

    const scanResponse = await fetch(scannerUrl + "/scan", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + scannerToken,
        "Content-Type": record.file_type || "application/octet-stream",
        "X-Expected-Size": String(blob.size),
        "X-File-Name": encodeURIComponent(record.file_name || "file"),
      },
      body: blob,
    });
    const verdict = await scanResponse.json().catch(() => null);
    if (!scanResponse.ok || !verdict || !["clean", "infected"].includes(verdict.status)) {
      return json(503, { status: "error", detail: verdict?.detail || "ClamAV did not return a definitive verdict. The file remains quarantined." });
    }

    const { error: updateError } = await admin.from("file_transfers").update({
      scan_status: verdict.status,
      scan_engine: String(verdict.engine || "ClamAV").slice(0, 120),
      scan_detail: verdict.status === "infected" ? String(verdict.signature || "Malware detected.").slice(0, 1000) : null,
      scan_report_url: null,
      scanned_at: new Date().toISOString(),
    }).eq("id", fileTransferId).eq("uploaded_by", authData.user.id);
    if (updateError) throw updateError;

    return json(200, {
      status: verdict.status,
      engine: verdict.engine || "ClamAV",
      detail: verdict.status === "infected" ? verdict.signature || "Malware detected." : null,
    });
  } catch (error) {
    console.error("[scan-file-transfer]", error);
    return json(503, { status: "error", detail: error instanceof Error ? error.message : "ClamAV scan failed. The file remains quarantined." });
  }
});
