// Build images/pen.erofs: unkernel's stock Alpine plus extra packages, baked in
// so a page can run them offline (no network, no apk at page load).
//
//   node --experimental-wasm-jspi scripts/build-image.mjs [apk-package ...]
//   IMAGE=pen-v2 … writes images/pen-v2.erofs instead of images/pen.erofs
//
// Two guests do the work, both under unkernel itself (no root, no erofs-utils
// on the host): Alpine installs the packages and tars its merged root, then
// Debian packs the tar, because the kernel reads zstd erofs and only Debian's
// mkfs.erofs has zstd (Alpine's has lz4/deflate, which this kernel can't read).
import { mkdirSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createKernel, directBackend, fetchDistro, nodeFs } from "unkernel";

const pkgs = process.argv.slice(2);
if (!pkgs.length) pkgs.push("python3", "lua5.4", "tcc", "tcc-libs-static", "musl-dev");
const out = resolve(import.meta.dirname, "../images");
const name = process.env.IMAGE || "pen";
mkdirSync(out, { recursive: true });

async function inGuest(distro, script) {
  const vm = await createKernel({
    distro: await fetchDistro(distro),
    net: directBackend(),
    memoryMiB: 2048,
    mounts: { "/out": nodeFs(out) },
  });
  const r = await vm.exec("sh", ["-ec", script], { user: "root" });
  process.stdout.write(r.stdout + r.stderr);
  await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
  if (r.exitCode) throw new Error(`${distro} guest failed (exit ${r.exitCode})`);
}

const repo = "https://dl-cdn.alpinelinux.org/alpine/v3.24";
console.log(`[1/2] alpine: apk add ${pkgs.join(" ")}`);
await inGuest("alpine", `
grep -q community /etc/apk/repositories || echo ${repo}/community >> /etc/apk/repositories
apk add --no-cache ${pkgs.join(" ")} tar >/dev/null  # GNU tar: busybox has no --one-file-system
rm -rf /var/cache/apk/*
# the merged root (stock image + packages); other mounts stay out
tar -C / --one-file-system --exclude=./out -cf /out/root.tar .`);

console.log("[2/2] debian: mkfs.erofs (zstd)");
await inGuest("debian", `
command -v mkfs.erofs >/dev/null || { apt-get update -qq; apt-get install -y -qq erofs-utils; } >/dev/null 2>&1
rm -f /out/${name}.erofs
# the base initramfs mounts the image labelled kwroot
mkfs.erofs -L kwroot -zzstd -C131072 -Efragments,dedupe --tar=f /out/${name}.erofs /out/root.tar 2>&1 | tail -1`);

rmSync(resolve(out, "root.tar"));
console.log(`images/${name}.erofs: ${(statSync(resolve(out, `${name}.erofs`)).size / 2 ** 20).toFixed(1)} MiB`);
process.exit(0);
