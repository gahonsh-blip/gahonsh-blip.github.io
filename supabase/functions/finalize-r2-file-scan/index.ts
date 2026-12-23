import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json(405, { ok: false, error: "POST required." });
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRoleKey) return json(503, { ok: false, error: "Server finalizer is not configured." });

  try {
    const body = await request.json();
    const id = String(body?.p_file_transfer_id || "");
    const status = String(body?.p_status || "");
    const engine = String(body?.p_engine || "");
    const scannedAt = String(body?.p_scanned_at || "");
    const signature = String(body?.p_signature || "");
    const detail = body?.p_detail == null ? null : String(body.p_detail).slice(0, 1000);

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
        !["clean", "infected"].includes(status) ||
        !/^ClamAV(?:$|[-/])/i.test(engine) ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(scannedAt) ||
        !/^[0-9a-f]{64}$/i.test(signature)) {
      return json(400, { ok: false, error: "Invalid signed scan verdict shape." });
    }

    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data, error } = await admin.rpc("finalize_r2_file_scan", {
      p_file_transfer_id: id,
      p_status: status,
      p_engine: engine,
      p_detail: detail,
      p_scanned_at: scannedAt,
      p_signature: signature
    });
    if (error) {
      console.error("[finalize-r2-file-scan] rejected signed verdict:", error.message);
      return json(403, { ok: false, error: "The signed scan verdict was rejected." });
    }
    return json(200, { ok: true, finalized: data === true });
  } catch (error) {
    console.error("[finalize-r2-file-scan]", error);
    return json(400, { ok: false, error: error instanceof Error ? error.message : "Invalid finalization request." });
  }
});
