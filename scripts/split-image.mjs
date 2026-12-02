// Split a disk image into chunk files + a manifest (see src/chunked.js), for
// hosts with a per-file size limit (jsDelivr: 20 MB).
//   node scripts/split-image.mjs images/pen.erofs images/pen-v1 [chunkMiB=16]
// → images/pen-v1/pen-v1.json, images/pen-v1/pen-v1.erofs.000, .001, …
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";

const [src, outDir, mib = "16"] = process.argv.slice(2);
if (!src || !outDir) throw new Error("usage: split-image.mjs <image> <outDir> [chunkMiB]");
const img = readFileSync(src);
const chunkSize = Number(mib) * 1024 * 1024;
const name = basename(outDir);
mkdirSync(outDir, { recursive: true });
const chunks = [];
for (let i = 0, off = 0; off < img.length; i++, off += chunkSize) {
  const file = `${name}${extname(src)}.${String(i).padStart(3, "0")}`;
  writeFileSync(join(outDir, file), img.subarray(off, off + chunkSize));
  chunks.push(file);
}
const manifest = { size: img.length, chunkSize, sha256: createHash("sha256").update(img).digest("hex"), chunks };
writeFileSync(join(outDir, `${name}.json`), JSON.stringify(manifest, null, 2) + "\n");
console.log(join(outDir, `${name}.json`), manifest);
