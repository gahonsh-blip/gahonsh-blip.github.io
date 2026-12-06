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
const MAX_ENTRIES = 500;
const MAX_EXPANDED_BYTES = 100 * 1024 * 1024;
const BLOCKED_ENTRY_EXT = new Set([
  "exe", "msi", "com", "scr", "pif", "cpl", "dll", "sys",
  "vbs", "vbe", "jse", "wsf", "wsh", "hta", "lnk", "reg",
  "msc", "bat", "cmd", "ps1", "psm1", "sh", "bash", "zsh",
  "jar", "apk", "dmg", "deb", "rpm", "iso", "img",
]);

function ext(name: string) {
  const leaf = name.split(/[\\/]/).pop() || "";
  const i = leaf.lastIndexOf(".");
  return i < 0 ? "" : leaf.slice(i + 1).toLowerCase();
}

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
  const size = view.getUint32(eocd + 12, true);
  const offset = view.getUint32(eocd + 16, true);
  if (disk || centralDisk || diskCount !== count) return "Multi-disk ZIP archives are not accepted.";
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) return "ZIP64 archives are not supported by this free safety scanner.";
  if (count > MAX_ENTRIES || offset + size > eocd || offset + size > bytes.length) return "Archive has too many entries or an invalid central directory.";

  let cursor = offset;
  let expanded = 0;
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > offset + size || view.getUint32(cursor, true) !== 0x02014b50) return "ZIP entry metadata is malformed.";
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
    if (next > offset + size || next > bytes.length) return "ZIP entry name is truncated.";
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    const mode = external >>> 16;
    if ((flags & 1) !== 0) return "Encrypted ZIP entries are not accepted.";
    if (![0, 8].includes(method)) return "ZIP uses an unsupported compression method.";
    if (compressed === 0xffffffff || uncompressed === 0xffffffff) return "ZIP64 entries are not supported.";
    if (uncompressed > MAX_FILE_BYTES) return "An archive entry exceeds the 25 MB file limit.";
    if (compressed > 0 && uncompressed / compressed > 100) return "Archive compression ratio is too high (possible ZIP bomb).";
    expanded += uncompressed;
    if (expanded > MAX_EXPANDED_BYTES) return "Archive expands beyond the 100 MB safety limit.";
    if ((mode & 0xf000) === 0xa000) return "Symbolic links are not accepted inside project archives.";
    if (/^(?:[a-zA-Z]:|\\\\)/.test(name) || name.split(/[\\/]/).some((part) => part === "..")) return "Archive contains an unsafe path (path traversal).";
    if (name.split(/[\\/]/).some((part) => part.toLowerCase() === ".git")) return "Archive contains private Git repository metadata (.git).";
    const leaf = name.split(/[\\/]/).pop() || name;
    if (BLOCKED_ENTRY_EXT.has(ext(leaf)) || /^vbaProject\.bin$/i.test(leaf)) {
      return "Archive contains a prohibited executable, script launcher or VBA macro: " + leaf;
    }
    if (["zip", "rar", "7z", "gz", "tar"].includes(ext(leaf))) return "Nested archives must be reviewed separately before sharing.";
    cursor = next;
  }
  return null;
}

function inspectBytes(bytes: Uint8Array, fileName: string): string | null {
  if (bytes.length > MAX_FILE_BYTES) return "File exceeds the 25 MB limit.";
  const nameParts = fileName.toLowerCase().split(".");
  if (nameParts.some((part) => BLOCKED_ENTRY_EXT.has(part))) return "File name contains a prohibited executable or script-launcher extension.";
  if (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) return "Mach-O executable signature detected.";
  if (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe) return "Universal executable signature detected.";
  const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 2 * 1024 * 1024)));
  if (text.includes("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")) return "EICAR antivirus test signature found.";
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return "Executable file signature detected.";
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return "ELF executable signature detected.";
  if (fileName.toLowerCase().endsWith(".zip") ||
      (bytes[0] === 0x50 && bytes[1] === 0x4b && [0x03, 0x05].includes(bytes[2]))) {
    return inspectZip(bytes);
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { status: "error", detail: "POST required." });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!url || !anonKey || !serviceKey || !token) return json(401, { status: "error", detail: "Authentication or server configuration missing." });

  try {
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json(401, { status: "error", detail: "Sign in before scanning a file." });

    const body = await req.json();
    const fileTransferId = String(body?.fileTransferId || "");
    if (!/^[0-9a-f-]{36}$/i.test(fileTransferId)) return json(400, { status: "error", detail: "Invalid file reference." });

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: record, error: rowError } = await admin.from("file_transfers").select("*").eq("id", fileTransferId).maybeSingle();
    if (rowError || !record) return json(404, { status: "error", detail: "File record not found." });
    if (record.uploaded_by !== authData.user.id) return json(403, { status: "error", detail: "Only the uploader can request the initial safety scan." });
    if (String(record.storage_path || "").split("/")[0] !== String(record.job_id)) {
      return json(400, { status: "error", detail: "File path does not belong to this project." });
    }

    const { data: blob, error: downloadError } = await admin.storage.from("job-attachments").download(record.storage_path);
    if (downloadError || !blob) throw new Error("Stored file could not be read for scanning.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const detail = inspectBytes(bytes, record.file_name || "");
    const status = detail ? "suspicious" : "clean";
    const engine = "gahonsh-archive-structure-v1";
    const { error: updateError } = await admin.from("file_transfers").update({
      scan_status: status,
      scan_engine: engine,
      scan_detail: detail,
      scan_report_url: null,
      scanned_at: new Date().toISOString()
    }).eq("id", fileTransferId);
    if (updateError) throw updateError;

    return json(200, { status, engine, detail });
  } catch (error) {
    console.error("[scan-file-transfer]", error);
    return json(500, { status: "error", detail: error instanceof Error ? error.message : "Safety scan failed." });
  }
});
