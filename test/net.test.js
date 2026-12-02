// Package bridge: pip and npm over the host's fetch(), nothing else.
// Needs images/pen-v2.erofs (npm run join:image:v2) and the internet.
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createLinux } from "../src/index.js";

const image = new URL("../images/pen-v2.erofs", import.meta.url).pathname;
const skip = !existsSync(image) && "no images/pen-v2.erofs";
let linux;
before(async () => { if (!skip) linux = await createLinux({ image, net: true }); });
after(() => linux?.close());

test("node and npm are in the image", { skip }, async () => {
  const r = await linux.run({ cmd: "node -e 'console.log(6*7)' && npm --version" });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^42\n\d+\.\d+/);
});

test("pip install requests, then import it", { skip, timeout: 600_000 }, async () => {
  const r = await linux.run({ cmd: "pip install -q requests && python3 -c 'import requests; print(requests.__version__)'", timeoutMs: 600_000 });
  console.log(`pip install requests: ${r.ms} ms`);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^\d+\.\d+/);
});

test("npm install left-pad, then require it", { skip, timeout: 600_000 }, async () => {
  const r = await linux.run({
    files: { "main.js": "console.log(require('left-pad')('7', 3, '0'))" },
    cmd: "npm install --silent left-pad && node main.js",
    timeoutMs: 600_000,
  });
  console.log(`npm install left-pad: ${r.ms} ms`);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim().split("\n").at(-1), "007");
});

test("anything else is refused, with a clear error", { skip }, async () => {
  const r = await linux.run({ cmd: "curl -sS https://example.com" });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /run-in-linux: blocked example\.com:443 \(network is limited to package hosts/);
  const h = await linux.run({ cmd: "curl -sS http://example.com" });
  assert.match(h.stdout, /run-in-linux: example\.com:80 is not reachable/);
});

test("offline is still the default", { skip }, async () => {
  const off = await createLinux({ image });
  try {
    const r = await off.run({ cmd: "curl -sS --max-time 5 http://pypi.org/simple/" });
    assert.notEqual(r.code, 0);
  } finally {
    await off.close();
  }
});
