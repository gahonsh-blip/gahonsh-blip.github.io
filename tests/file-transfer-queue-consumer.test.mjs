import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { processR2ScanMessage } from "../cloudflare/file-transfer-worker/queue-scanner.mjs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const fileId = "4b4a2a65-9878-4f58-9b8e-6d50b3f5734e";
const uploaderId = "8f4dbfd8-2cd7-49c3-92a3-bb4c51066b02";
const jobId = "a4abff3e-e1c0-4a8b-82a1-87d491e92caa";
const body = {
  version: 1,
  fileTransferId: fileId,
  storagePath: jobId + "/sample-report.pdf",
  fileName: "sample-report.pdf",
  fileSize: 10,
  uploadedBy: uploaderId
};

function environment(overrides = {}) {
  const calls = [];
  return {
    calls,
    FILES_BUCKET: {
      async get(key) {
        calls.push({ kind: "r2-get", key });
        return { size: 10, body: new Blob(["0123456789"]).stream() };
      }
    },
    CLAMAV_SCANNER_URL: "https://scanner.example.test",
    CLAMAV_AUTH_TOKEN: "a".repeat(48),
    FILE_SCAN_HMAC_SECRET: "b".repeat(48),
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key_0123456789",
    FETCH: async (url, options) => {
      calls.push({ kind: "fetch", url: String(url), options });
      if (String(url).endsWith("/scan")) {
        return new Response(JSON.stringify({ status: "clean", engine: "ClamAV" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, finalized: true }), { status: 200 });
    },
    ...overrides
  };
}

test("valid ClamAV clean verdict is HMAC-signed and finalized", async () => {
  const env = environment();
  const result = await processR2ScanMessage(body, env);
  assert.equal(result.status, "clean");
  assert.equal(result.engine, "ClamAV");

  const scanCall = env.calls.find((item) => item.kind === "fetch" && item.url.endsWith("/scan"));
  assert.equal(scanCall.options.headers.Authorization, "Bearer " + env.CLAMAV_AUTH_TOKEN);
  assert.equal(scanCall.options.headers["X-Expected-Size"], "10");

  const finalizeCall = env.calls.find((item) => item.kind === "fetch" && item.url.endsWith("/finalize-r2-file-scan"));
  assert.ok(finalizeCall);
  assert.equal(finalizeCall.options.headers.Authorization, undefined, "no browser JWT or service-role key is sent by the Worker");
  assert.equal(finalizeCall.options.headers.apikey, env.SUPABASE_PUBLISHABLE_KEY);
  const payload = JSON.parse(finalizeCall.options.body);
  assert.equal(payload.p_status, "clean");
  assert.equal(payload.p_engine, "ClamAV");
  assert.match(payload.p_signature, /^[0-9a-f]{64}$/);
});

test("infected verdict is finalized as infected, never clean", async () => {
  const envCalls = [];
  const env = environment({
    FETCH: async (url, options) => {
      envCalls.push(String(url));
      if (String(url).endsWith("/scan")) {
        return new Response(JSON.stringify({ status: "infected", engine: "ClamAV", signature: "Eicar-Test-Signature" }), { status: 200 });
      }
      const payload = JSON.parse(options.body);
      assert.equal(payload.p_status, "infected");
      assert.equal(payload.p_detail, "Eicar-Test-Signature");
      return new Response(JSON.stringify({ ok: true, finalized: true }), { status: 200 });
    }
  });
  await processR2ScanMessage(body, env);
});

test("uncertain ClamAV response fails closed and does not finalize", async () => {
  const env = environment({
    FETCH: async (url, options) => {
      if (String(url).endsWith("/scan")) {
        return new Response(JSON.stringify({ status: "error", engine: "ClamAV", detail: "Scanner timeout" }), { status: 503 });
      }
      throw new Error("Finalizer must not be called");
    }
  });
  await assert.rejects(processR2ScanMessage(body, env), /Scanner timeout|definitive/i);
});

test("missing scanner configuration fails closed before reading R2 bytes", async () => {
  const env = environment({ CLAMAV_SCANNER_URL: "" });
  await assert.rejects(processR2ScanMessage(body, env), /configuration is missing/i);
  assert.equal(env.calls.length, 0);
});

test("malformed queue paths and message versions are rejected", async () => {
  const env = environment();
  await assert.rejects(processR2ScanMessage({ ...body, storagePath: jobId + "/../escape" }, env), /invalid R2 object key/i);
  await assert.rejects(processR2ScanMessage({ ...body, version: 2 }, env), /invalid shape/i);
});
