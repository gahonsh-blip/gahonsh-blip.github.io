import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import { createScannerServer } from "../scanner/server.mjs";

const TOKEN = "test-token-with-more-than-32-bytes-123456";
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

function fakeClamd() {
  return net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    let commandDone = false;
    let chunks = [];
    socket.on("data", (data) => {
      buffer = Buffer.concat([buffer, data]);
      if (!commandDone) {
        const end = buffer.indexOf(0);
        if (end < 0) return;
        assert.equal(buffer.subarray(0, end).toString(), "zINSTREAM");
        buffer = buffer.subarray(end + 1);
        commandDone = true;
      }
      while (buffer.length >= 4) {
        const size = buffer.readUInt32BE(0);
        if (buffer.length < 4 + size) return;
        buffer = buffer.subarray(4);
        if (size === 0) {
          const content = Buffer.concat(chunks).toString("utf8");
          const reply = content.includes(EICAR) ? "stream: Eicar-Test-Signature FOUND\0"
            : content.includes("LIMIT_HEURISTIC") ? "stream: Heuristics.Limits.Exceeded FOUND\0"
            : "stream: OK\0";
          socket.end(reply);
          return;
        }
        chunks.push(buffer.subarray(0, size));
        buffer = buffer.subarray(size);
      }
    });
  });
}

async function withServers(run) {
  const clamd = fakeClamd();
  clamd.listen(0, "127.0.0.1");
  await once(clamd, "listening");
  const clamdPort = clamd.address().port;
  const gateway = createScannerServer({ token: TOKEN, clamdHost: "127.0.0.1", clamdPort, maxBytes: 1024 * 1024, timeoutMs: 3000 });
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  try { await run("http://127.0.0.1:" + gateway.address().port); }
  finally { await new Promise(resolve => gateway.close(resolve)); await new Promise(resolve => clamd.close(resolve)); }
}

test("scanner reports a clean stream only after ClamAV returns OK", async () => {
  await withServers(async (base) => {
    const res = await fetch(base + "/scan", { method: "POST", headers: { Authorization: "Bearer " + TOKEN, "X-Expected-Size": "12" }, body: "hello world!" });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, "clean");
  });
});

test("scanner reports an infected stream when ClamAV returns FOUND", async () => {
  await withServers(async (base) => {
    const res = await fetch(base + "/scan", { method: "POST", headers: { Authorization: "Bearer " + TOKEN }, body: EICAR });
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.equal(result.status, "infected");
    assert.match(result.signature, /Eicar-Test-Signature/);
  });
});

test("scanner keeps ClamAV limit heuristics quarantined instead of mislabelling them as malware", async () => {
  await withServers(async (base) => {
    const res = await fetch(base + "/scan", { method: "POST", headers: { Authorization: "Bearer " + TOKEN }, body: "LIMIT_HEURISTIC" });
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.equal(result.status, "error");
    assert.match(result.detail, /could not fully inspect/i);
  });
});

test("scanner rejects requests without the private bearer token", async () => {
  await withServers(async (base) => {
    const res = await fetch(base + "/scan", { method: "POST", body: "hello" });
    assert.equal(res.status, 401);
  });
});

test("scanner refuses streams over its configured byte limit", async () => {
  await withServers(async (base) => {
    const res = await fetch(base + "/scan", { method: "POST", headers: { Authorization: "Bearer " + TOKEN }, body: Buffer.alloc(1024 * 1024 + 1) });
    assert.equal(res.status, 413);
  });
});
