import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const MAX_FILE_BYTES = 25 * 1024 * 1024; // Supabase Storage bucket remains 25 MiB.
const MAX_FILES = 20_000;
const MAX_ENTRIES = 50_000;
const MAX_CENTRAL_BYTES = 8 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 250 * 1024 * 1024;
const MAX_ENTRY_BYTES = 100 * 1024 * 1024;

function ext(name: string) {
  const leaf = name.split(/[\\/]/).pop() || "";
  const i = leaf.lastIndexOf(".");
  return i < 0 ? "" : leaf.slice(i + 1).toLowerCase();
}

// Project deliverables such as .ps1, .sh and build scripts are stored as inert
// attachments; extension alone is not a malware verdict. ZIP structure remains
// checked before the mandatory ClamAV scan.
function inspectZip(bytes: Uint8Array): string | null {
  if (bytes.length < 22) return "ZIP archive is truncated.";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= start; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0 || eocd + 22 > bytes.length) return "ZIP central directory is missing or malformed.";
  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const diskCount = view.getUint16(eocd + 8, true);
  const count = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (disk || centralDisk || diskCount !== count) return "Multi-disk ZIP archives are not accepted.";
  if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) return "ZIP64 archives are not supported by this scanner.";
  if (count > MAX_ENTRIES || centralSize > MAX_CENTRAL_BYTES || centralOffset + centralSize > eocd) {
    return "Archive has too many entries or an invalid/oversized central directory.";
  }
  const decoder = new TextDecoder();
  let cursor = centralOffset;
  let fileCount = 0;
  let expanded = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > centralOffset + centralSize || view.getUint32(cursor, true) !== 0x02014b50) {
      return "ZIP entry metadata is malformed.";
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressed = view.getUint32(cursor + 20, true);
    const uncompressed = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const external = view.getUint32(cursor + 38, true);
    const nameStart = cursor + 46;
    const next = nameStart + nameLength + extraLength + commentLength;
    if (next > centralOffset + centralSize) return "ZIP entry name is truncated.";
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    const isDirectory = /[\\/]$/.test(name);
    const mode = external >>> 16;
    if (flags & 1) return "Encrypted ZIP entries cannot be inspected safely.";
    if (![0, 8].includes(method)) return "ZIP uses an unsupported compression method.";
    if (compressed === 0xffffffff || uncompressed === 0xffffffff) return "ZIP64 entries are not supported.";
    if ((mode & 0xf000) === 0xa000) return "Symbolic links are not accepted inside project archives.";
    if (/^(?:[a-zA-Z]:|\\\\)/.test(name) || name.split(/[\\/]/).some((part) => part === "..")) {
      return "Archive contains an unsafe path (path traversal).";
    if (name.split(/[\\/]/).some((part) => part.toLowerCase() === '.git')) {
      return "Archive contains private Git repository metadata.";
    }
    }
    if (!isDirectory) {
      fileCount++;
      if (fileCount > MAX_FILES) return "Archive contains more than 20,000 files.";
      if (uncompressed > MAX_ENTRY_BYTES) return "An archive entry exceeds the 100 MiB safety limit.";
      if (compressed === 0 && uncompressed > 0) return "ZIP entry has an invalid zero compressed size.";
      if (compressed > 0 && uncompressed / compressed > 100) return "Archive compression ratio exceeds the ZIP-bomb safety limit.";
      expanded += uncompressed;
      if (expanded > MAX_EXPANDED_BYTES) return "Archive expands beyond the 250 MiB safety limit.";
    }
    cursor = next;
  }
  return null;
}

function inspectArchive(bytes: Uint8Array, fileName: string): string | null {
  const zipSignature = bytes[0] === 0x50 && bytes[1] === 0x4b && [0x03, 0x05].includes(bytes[2]);
  if (ext(fileName) === "zip" && !zipSignature) return "ZIP extension does not match the file content.";
  if (zipSignature) return inspectZip(bytes);
  return null;
}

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
      return json(413, { status: "error", detail: "Supabase Storage scan limit is 25 MiB; larger files must use the R2 transfer path." });
    }

    const { data: blob, error: downloadError } = await admin.storage.from("job-attachments").download(record.storage_path);
    if (downloadError || !blob) throw new Error("Stored file could not be read for scanning.");
    if (blob.size !== Number(record.file_size_bytes)) throw new Error("Stored file size does not match its metadata.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const archiveProblem = inspectArchive(bytes, record.file_name || "file");
    if (archiveProblem) {
      const { error: updateError } = await admin.from("file_transfers").update({
        scan_status: "suspicious",
        scan_engine: "gahonsh-archive-structure-v2",
        scan_detail: archiveProblem,
        scan_report_url: null,
        scanned_at: new Date().toISOString(),
      }).eq("id", fileTransferId).eq("uploaded_by", authData.user.id);
      if (updateError) throw updateError;
      return json(200, { status: "suspicious", engine: "gahonsh-archive-structure-v2", detail: archiveProblem });
    }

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
