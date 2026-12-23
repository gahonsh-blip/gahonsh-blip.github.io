const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeQueueObjectKey(value) {
  const key = String(value || "");
  const parts = key.split("/");
  if (!key || key.startsWith("/") || key.includes("\\") ||
      parts.length < 2 || parts.some((part) => !part || part === "." || part === "..") ||
      !UUID.test(parts[0])) {
    throw new Error("Queue message contains an invalid R2 object key.");
  }
  return key;
}

function safeFileName(value) {
  return String(value || "file").split(/[\\\\/]/).pop()
    .replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\\.{2,}/g, ".").slice(0, 120) || "file";
}

async function signVerdict(env, id, status, engine, detail, scannedAt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.FILE_SCAN_HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const message = [id, status, engine, detail || "", scannedAt].join("\\n");
  const signature = Array.from(new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message))
  )).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return signature;
}

/**
 * Processes one authenticated Cloudflare Queue message. Any missing scanner
 * configuration, uncertain verdict, size mismatch or database failure throws;
 * the queue handler must retry it and never acknowledge it as clean.
 */
export async function processR2ScanMessage(body, env) {
  if (!body || body.version !== 1 || !UUID.test(String(body.fileTransferId || "")) ||
      !UUID.test(String(body.uploadedBy || ""))) {
    throw new Error("Queue message has an unsupported or invalid shape.");
  }

  const id = String(body.fileTransferId);
  const storagePath = safeQueueObjectKey(body.storagePath);
  const fileName = safeFileName(body.fileName);
  const expectedSize = Number(body.fileSize);
  if (!Number.isSafeInteger(expectedSize) || expectedSize < 1 || expectedSize > 150 * 1024 * 1024) {
    throw new Error("Queue message file size is outside the 150 MiB limit.");
  }

  const scannerUrl = String(env.CLAMAV_SCANNER_URL || "").trim();
  const scannerToken = String(env.CLAMAV_AUTH_TOKEN || "");
  const hmacSecret = String(env.FILE_SCAN_HMAC_SECRET || "");
  const supabaseUrl = String(env.SUPABASE_URL || "").replace(/\\/+$/, "");
  const apiKey = String(env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || "");
  if (!scannerUrl || !scannerToken || scannerToken.length < 32 || hmacSecret.length < 32 || !supabaseUrl || !apiKey) {
    throw new Error("ClamAV scanner endpoint, scanner token, HMAC signer or Supabase public configuration is missing.");
  }
  const parsedScannerUrl = new URL(scannerUrl);
  if (parsedScannerUrl.protocol !== "https:") {
    throw new Error("ClamAV scanner endpoint must use HTTPS.");
  }

  const object = await env.FILES_BUCKET.get(storagePath);
  if (!object || !object.body || Number(object.size) !== expectedSize) {
    throw new Error("Quarantined R2 object is missing or its size does not match the queued metadata.");
  }

  const requestFetch = env.FETCH || fetch;
  const scanUrl = scannerUrl.replace(/\\/+$/, "") + "/scan";
  const scanResponse = await requestFetch(scanUrl, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + scannerToken,
      "Content-Type": "application/octet-stream",
      "X-Expected-Size": String(expectedSize),
      "X-File-Name": encodeURIComponent(fileName)
    },
    body: object.body
  });
  const verdict = await scanResponse.json().catch(() => null);
  if (!scanResponse.ok || !verdict ||
      !["clean", "infected"].includes(String(verdict.status || "")) ||
      !/^ClamAV(?:$|[-/])/i.test(String(verdict.engine || ""))) {
    throw new Error((verdict && verdict.detail) || "ClamAV did not return a definitive authenticated verdict.");
  }

  const engine = String(verdict.engine || "ClamAV").slice(0, 120);
  const detail = verdict.status === "infected"
    ? String(verdict.signature || "Malware detected.").slice(0, 1000)
    : null;
  const scannedAt = new Date().toISOString();
  const signature = await signVerdict(env, id, verdict.status, engine, detail, scannedAt);

  // The Edge Function uses its server-side service-role client. The database
  // RPC independently verifies this HMAC against the private signer secret;
  // no browser JWT or service-role key is placed in the Queue message/Worker.
  const finalizeResponse = await requestFetch(supabaseUrl + "/functions/v1/finalize-r2-file-scan", {
    method: "POST",
    headers: {
      apikey: apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      p_file_transfer_id: id,
      p_status: verdict.status,
      p_engine: engine,
      p_detail: detail,
      p_scanned_at: scannedAt,
      p_signature: signature
    })
  });
  const finalized = await finalizeResponse.json().catch(() => null);
  if (!finalizeResponse.ok || !finalized || finalized.ok !== true) {
    throw new Error((finalized && (finalized.error || finalized.detail)) || "The signed ClamAV verdict could not be saved.");
  }

  return { fileTransferId: id, status: verdict.status, engine, scannedAt };
}
