// run-in-linux: run a command over a set of files in a real Linux (unkernel),
// in Node or the browser, and get back { stdout, stderr, code }.
//
//   const linux = await createLinux({ image: "/images/pen.erofs" });
//   await linux.run({ files: { "main.py": "print(6*7)" }, cmd: "python3 main.py" });
//   // → { stdout: "42\n", stderr: "", code: 0, ms: 180 }
//
// One kernel is booted once and reused. Each run gets a fresh directory in the
// guest's /tmp, so runs don't see each other's files (they do share the rest of
// the machine: anything written outside the run directory stays).
import { createKernel } from "unkernel";
import { openChunkedImage } from "./chunked.js";
import { ALLOWED, GUEST_SETUP, packageNet } from "./net.js";

export { openChunkedImage } from "./chunked.js";
export { ALLOWED, packageNet } from "./net.js";

/**
 * Boot a Linux. `image` is a distro image: a path (Node), a URL (browser, read
 * lazily with Range requests), the URL of a chunked image's manifest (`.json`,
 * see chunked.js), or omitted for unkernel's base system (busybox shell only,
 * nothing to download besides the kernel). `net: true` lets pip and npm
 * fetch packages through the page's fetch() (see net.js; the default is no
 * network at all); any other `net` is unkernel's. Other options go to
 * unkernel's createKernel() as they are.
 */
export async function createLinux({ image, net, ...opts } = {}) {
  if (typeof image === "string" && image.endsWith(".json")) image = await openChunkedImage(image);
  let blocked = [];
  const bridge = net === true;
  if (bridge) net = packageNet({ onBlocked: (b) => blocked.push(b) });
  const vm = await createKernel({ distro: image, net, ...opts });
  if (bridge) {
    const r = await vm.exec("sh", ["-c", GUEST_SETUP], { user: "root" });
    if (r.exitCode) throw new Error(`network setup: ${r.stderr}`);
  }
  let runs = 0;

  async function run({ files = {}, cmd, stdin, env, timeoutMs = 10_000 }) {
    const started = performance.now();
    const cwd = `/tmp/run-${++runs}`;
    await vm.exec("mkdir", ["-p", cwd]);
    try {
      for (const [path, content] of Object.entries(files)) {
        // one exec per file; content goes over stdin, so any bytes are fine
        const w = await vm.exec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", path], {
          cwd,
          input: content,
        });
        if (w.exitCode) throw new Error(`writing ${path}: ${w.stderr}`);
      }
      blocked = [];
      const r = await vm.exec("sh", ["-c", cmd], { cwd, env, input: stdin, signal: AbortSignal.timeout(timeoutMs) });
      // say plainly why a connection failed (the guest only sees "refused" or a 403)
      const notes = [...new Set(blocked.map((b) => `${b.host}:${b.port}`))]
        .map((h) => `run-in-linux: blocked ${h} (network is limited to package hosts: ${ALLOWED.join(", ")})\n`);
      return {
        stdout: r.stdout,
        stderr: r.stderr + notes.join(""),
        code: r.exitCode ?? 128 + r.signal,
        ms: Math.round(performance.now() - started),
      };
    } catch (e) {
      if (e?.code !== "ABORTED") throw e;
      return { stdout: "", stderr: `timed out after ${timeoutMs} ms\n`, code: 124, ms: timeoutMs };
    } finally {
      vm.exec("rm", ["-rf", cwd]).catch(() => {});
    }
  }

  return {
    run,
    /** the chunked image's { requests, bytes } so far, when `image` was a manifest */
    imageStats: image?.stats,
    /** unkernel's KernelHandle, for anything this wrapper doesn't cover */
    vm,
    async close() {
      await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
      await Promise.race([vm.exited, new Promise((r) => setTimeout(r, 2000))]);
      vm.stop?.();
      net?.close?.();
    },
  };
}

let shared;
/**
 * One-shot convenience: boots a shared Linux on first call (with `bootOpts`,
 * which later calls ignore) and runs `req` on it.
 */
export async function runInLinux(req, bootOpts) {
  shared ??= createLinux(bootOpts);
  return (await shared).run(req);
}
