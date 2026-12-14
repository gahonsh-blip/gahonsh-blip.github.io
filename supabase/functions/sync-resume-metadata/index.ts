import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const MAX_RESUME_BYTES = 5 * 1024 * 1024;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST required." });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!url || !anonKey || !serviceKey || !token) {
    return json(401, { error: "Authentication or server configuration missing." });
  }

  try {
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false },
    });
    const { data: auth, error: authError } = await userClient.auth.getUser(token);
    if (authError || !auth.user) return json(401, { error: "Sign in required." });

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: profile, error: profileError } = await admin
      .from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile || profile.role !== "freelancer") return json(403, { error: "Only freelancers can manage resume metadata." });

    const { data: objects, error: listError } = await admin.storage
      .from("resumes").list(auth.user.id, { limit: 10 });
    if (listError) throw listError;
    const object = (objects || []).find((entry) => entry.name === "resume.pdf");

    if (!object) {
      const { error } = await admin.from("profiles").update({
        resume_name: null,
        resume_size_bytes: null,
        resume_updated_at: null,
        has_resume: false,
      }).eq("id", auth.user.id);
      if (error) throw error;
      return json(200, { has_resume: false });
    }

    const size = Number(object.metadata?.size);
    const mime = String(object.metadata?.mimetype || object.metadata?.contentType || "").toLowerCase();
    if (!Number.isFinite(size) || size < 1 || size > MAX_RESUME_BYTES) {
      return json(422, { error: "Stored resume size is missing or exceeds the 5 MiB limit." });
    }
    if (mime && mime !== "application/pdf") {
      return json(422, { error: "Stored resume is not a PDF." });
    }

    const body = await req.json().catch(() => ({}));
    const requestedName = String(body?.resumeName || "resume.pdf").replace(/[\\/\x00-\x1f]/g, "_").trim();
    const safeName = requestedName.toLowerCase().endsWith(".pdf") ? requestedName.slice(0, 120) : "resume.pdf";
    const { error: updateError } = await admin.from("profiles").update({
      resume_name: safeName || "resume.pdf",
      resume_size_bytes: size,
      resume_updated_at: new Date().toISOString(),
      has_resume: true,
    }).eq("id", auth.user.id);
    if (updateError) throw updateError;
    return json(200, { has_resume: true, resume_name: safeName || "resume.pdf", resume_size_bytes: size });
  } catch (error) {
    console.error("[sync-resume-metadata]", error);
    return json(503, { error: error instanceof Error ? error.message : "Resume metadata sync failed." });
  }
});
