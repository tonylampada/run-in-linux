// The chunked image reader against a local server, then a boot from it.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createLinux, openChunkedImage } from "../src/index.js";

const dir = new URL("../images/pen-v1/", import.meta.url);
const whole = readFileSync(new URL("../images/pen.erofs", import.meta.url));
let server, base, served = [];

before(async () => {
  // Range-only server, no Content-Range exposed: what the reader must cope with
  server = createServer((req, res) => {
    const body = readFileSync(new URL(req.url.slice(1), dir));
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
    served.push(req.headers.range ?? "full");
    if (!m) return res.writeHead(200).end(body);
    res.writeHead(206).end(body.subarray(Number(m[1]), Number(m[2]) + 1));
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server.close());

test("reads match the whole image, across chunk and block edges", async () => {
  const img = await openChunkedImage(base + "pen-v1.json");
  assert.equal(img.size, whole.length);
  const edge = img.manifest.chunkSize;
  for (const [off, lens] of [[0, [512]], [edge - 700, [300, 1000]], [whole.length - 4096, [4096]], [262144 - 10, [20]]]) {
    const views = lens.map((n) => new Uint8Array(n));
    await img.read(off, views);
    assert.deepEqual(Buffer.concat(views), whole.subarray(off, off + lens.reduce((a, b) => a + b)));
  }
  assert.ok(served.every((r) => r === "full" || /^bytes=\d+-\d+$/.test(r)));
});

test("boots from a chunked image and runs python", async () => {
  const linux = await createLinux({ image: base + "pen-v1.json" });
  try {
    const r = await linux.run({ files: { "m.py": "print(6*7)" }, cmd: "python3 m.py" });
    assert.deepEqual([r.stdout, r.code], ["42\n", 0]);
    assert.ok(linux.imageStats.bytes < whole.length, `read ${linux.imageStats.bytes} bytes`);
  } finally {
    await linux.close();
  }
});
