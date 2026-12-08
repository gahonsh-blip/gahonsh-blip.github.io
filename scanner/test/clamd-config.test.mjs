import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("ClamAV daemon config contains one directive per line", async () => {
  const config = await readFile(new URL("../clamd.conf", import.meta.url), "utf8");
  assert.doesNotMatch(config, /\\\\n/, "literal backslash-n sequences are not valid clamd.conf line breaks");
  const directives = config.split(/\\r?\\n/).filter((line) => line.trim() && !line.trim().startsWith("#"));
  assert.ok(directives.includes("MaxFiles 2000"));
  assert.ok(directives.includes("MaxThreads 2"));
  assert.ok(directives.includes("MaxQueue 16"));
  assert.equal(directives.filter((line) => /MaxFiles|MaxThreads|MaxQueue/.test(line)).length, 3);
});
