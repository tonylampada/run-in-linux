// node --experimental-wasm-jspi --test test/
// Needs images/pen.erofs (npm run build:image) for the python/lua/C cases.
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createLinux } from "../src/index.js";

const image = new URL("../images/pen.erofs", import.meta.url).pathname;
const hasImage = existsSync(image);
let linux;
before(async () => (linux = await createLinux({ image: hasImage ? image : undefined })));
after(() => linux.close());

test("shell: files, cwd, stdout, stderr, exit code", async () => {
  const r = await linux.run({
    files: { "in.txt": "b\na\nc\n", "sub/x.sh": "echo sub" },
    cmd: "sort in.txt; sh sub/x.sh; echo oops >&2; exit 3",
  });
  assert.deepEqual([r.stdout, r.stderr, r.code], ["a\nb\nc\nsub\n", "oops\n", 3]);
});

test("runs are isolated from each other", async () => {
  await linux.run({ files: { "secret": "1" }, cmd: "true" });
  const r = await linux.run({ cmd: "ls" });
  assert.equal(r.stdout, "");
});

test("stdin", async () => {
  const r = await linux.run({ cmd: "tr a-z A-Z", stdin: "hello" });
  assert.equal(r.stdout, "HELLO");
});

test("timeout kills the program", async () => {
  const r = await linux.run({ cmd: "sleep 5", timeoutMs: 300 });
  assert.equal(r.code, 124);
});

test("python", { skip: !hasImage }, async () => {
  const r = await linux.run({ files: { "main.py": "import sys\nprint(sum(range(10)), sys.version_info[0])" }, cmd: "python3 main.py" });
  assert.deepEqual([r.stdout, r.code], ["45 3\n", 0]);
});

test("lua", { skip: !hasImage }, async () => {
  const r = await linux.run({ files: { "main.lua": "print(('x'):rep(3))" }, cmd: "lua5.4 main.lua" });
  assert.equal(r.stdout, "xxx\n");
});

test("C via tcc: compile then run", async (t) => {
  if (!hasImage) return t.skip();
  const r = await linux.run({
    files: { "main.c": '#include <stdio.h>\nint main(){ printf("%d\\n", 6*7); return 0; }\n' },
    cmd: "tcc -o main main.c && ./main",
  });
  assert.deepEqual([r.stdout, r.stderr, r.code], ["42\n", "", 0]);
});
