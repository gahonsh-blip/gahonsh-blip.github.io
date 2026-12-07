import http from "node:http";
import net from "node:net";
import { timingSafeEqual } from "node:crypto";

const DEFAULT_MAX_BYTES = 150 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

function authorized(header, expected) {
  if (!expected) return false;
  const supplied = Buffer.from(String(header || "").replace(/^Bearer\s+/i, ""), "utf8");
  const secret = Buffer.from(expected, "utf8");
  return supplied.length === secret.length && timingSafeEqual(supplied, secret);
}

function writeSocket(socket, chunk) {
  if (socket.write(chunk)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onError = (error) => { socket.off("drain", onDrain); reject(error); };
    const onDrain = () => { socket.off("error", onError); resolve(); };
    socket.once("error", onError);
    socket.once("drain", onDrain);
  });
}

async function scanRequest(req, { host, port, maxBytes, timeoutMs }) {
  const socket = net.createConnection({ host, port });
  let responseText = "";
  let responseResolve;
  let responseReject;
  const responsePromise = new Promise((resolve, reject) => { responseResolve = resolve; responseReject = reject; });\n  responsePromise.catch(() => {}); // A size-limit abort can happen before the response is awaited.
  socket.setTimeout(timeoutMs, () => socket.destroy(new Error("ClamAV scan timed out.")));
  socket.once("error", responseReject);
  socket.on("data", (data) => {
    responseText += data.toString("utf8");
    if (responseText.includes("\0")) responseResolve(responseText.split("\0")[0]);
  });
  await new Promise((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });

  let bytes = 0;
  try {
    await writeSocket(socket, Buffer.from("zINSTREAM\0"));
    for await (const value of req) {
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
      bytes += chunk.length;
      if (bytes > maxBytes) throw Object.assign(new Error("File exceeds the configured ClamAV scan limit."), { statusCode: 413 });
      const length = Buffer.alloc(4);
      length.writeUInt32BE(chunk.length, 0);
      await writeSocket(socket, length);
      await writeSocket(socket, chunk);
    }
    const expected = Number(req.headers["x-expected-size"]);
    if (Number.isFinite(expected) && expected > 0 && expected !== bytes) throw new Error("Received byte count does not match the declared object size.");
    await writeSocket(socket, Buffer.alloc(4));
    const answer = await responsePromise;
    socket.end();
    if (/\bFOUND\b/i.test(answer)) {
      const signature = answer.replace(/^stream:\s*/i, "").replace(/\s*FOUND\s*$/i, "").slice(0, 240);
      // ClamAV also reports encrypted content and scan-limit heuristics as FOUND.
      // Those are indeterminate, not a malware signature: keep them quarantined.
      if (/Heuristics\.(Encrypted|Limits)/i.test(signature)) {
        return { status: "error", engine: "ClamAV", detail: "ClamAV could not fully inspect this encrypted or limit-exceeding content.", bytes };
      }
      return { status: "infected", engine: "ClamAV", signature, bytes };
    }
    if (/\bOK\b/i.test(answer)) return { status: "clean", engine: "ClamAV", bytes };
    throw new Error("ClamAV returned an indeterminate result: " + answer.slice(0, 240));
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

export function createScannerServer(options = {}) {
  const token = options.token ?? process.env.CLAMAV_AUTH_TOKEN ?? "";
  const clamdHost = options.clamdHost ?? process.env.CLAMD_HOST ?? "clamav";
  const clamdPort = Number(options.clamdPort ?? process.env.CLAMD_PORT ?? 3310);
  const maxBytes = Number(options.maxBytes ?? process.env.MAX_SCAN_BYTES ?? DEFAULT_MAX_BYTES);
  const timeoutMs = Number(options.timeoutMs ?? process.env.CLAMAV_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && req.url === "/health") {
      if (!token) return send(503, { ok: false, error: "Scanner authentication is not configured." });
      try {
        const ping = await new Promise((resolve, reject) => {
          const socket = net.createConnection({ host: clamdHost, port: clamdPort });
          let reply = "";
          socket.setTimeout(3000, () => { socket.destroy(); reject(new Error("ClamAV health check timed out.")); });
          socket.once("error", reject);
          socket.once("connect", () => socket.write("zPING\0"));
          socket.on("data", (data) => { reply += data.toString("utf8"); if (reply.includes("\0")) { socket.end(); resolve(reply.split("\0")[0]); } });
        });
        return send(ping === "PONG" ? 200 : 503, { ok: ping === "PONG", engine: "ClamAV", clamd: ping });
      } catch (error) {
        return send(503, { ok: false, engine: "ClamAV", error: error.message });
      }
    }
    if (req.method !== "POST" || req.url !== "/scan") return send(404, { status: "error", detail: "Not found." });
    if (!authorized(req.headers.authorization, token)) return send(401, { status: "error", detail: "Unauthorized scanner request." });
    try {
      const result = await scanRequest(req, { host: clamdHost, port: clamdPort, maxBytes, timeoutMs });
      return send(200, result);
    } catch (error) {
      return send(Number(error.statusCode) || 503, { status: "error", detail: error.message || "ClamAV could not complete the scan." });
    }
  });
}

if (process.env.PORT) {
  const server = createScannerServer();
  const port = Number(process.env.PORT || 8080);
  server.listen(port, "0.0.0.0", () => process.stdout.write("GAHONSH ClamAV gateway listening on " + port + "\n"));
}
