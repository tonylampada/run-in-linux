# unkernel: findings

Short version: **it works, it's fast to boot and it's MIT-usable.** One Linux
runs shell, Python, C and Lua in a browser tab from a single static origin.
**Use it for pens that are *about* Linux** (shell, C, processes, pipes, many
languages in one place). For a Python-only pen, Pyodide is still the better
default. Details below.

## What unkernel is

- Source: [github.com/pithings/unkernel](https://github.com/pithings/unkernel), by Pooya Parsa (pi0,
  of Nitro/UnJS), sponsored by Vercel. Repo created **2026-11-12** (3 weeks
  old), ~5.5k stars, npm `unkernel@0.3.0-261130-3ef745b` (prerelease, daily-ish builds).
- **Not an emulator of a PC.** Linux 7.3 is compiled to wasm (`arch/wasm`,
  grown from Joel Severin's [linux-wasm](https://github.com/joelseverin/linux-wasm), which I take to be
  the LKML port the card mentions; not checked against the list) *with a real MMU* (page tables, fork, mmap, CoW). Only **user space is
  emulated**: kwemu, an aarch64 CPU in Zig linked into the kernel, with a
  JIT from hot aarch64 blocks to wasm. So unmodified Alpine/Debian arm64 packages run.
  Syscalls return straight to wasm kernel code; task switches use JSPI.
- Userspace: a base system inside `unkernel.wasm` (static busybox, root
  shell, no download), plus distro images as erofs: Alpine 3.24 (4 MiB) and
  Debian 13 (74 MiB). Apk/apt work when the guest has a network.
- JS API (zero-dependency SDK, Node and browser): `createKernel({ distro, mounts, net, worker, … })`,
  `vm.exec(file, args, { input, cwd, env, user, signal })` → `{ stdout, stderr, exitCode }`,
  `vm.spawn()` on a pty, host directories / in-memory files mounted over 9p,
  host commands (JS functions the guest runs as programs), snapshots,
  display/sound/GL. Almost everything the card asked for is already in the SDK;
  the lib here is a thin layer on top.
- Requires **JSPI**: Chrome/Edge 137+, Firefox 153+, Safari 27+, Node 24+.
  Node 24.18 here still needed `--experimental-wasm-jspi`.
- unkernel.dev "Couldn't start" from our fetcher because the fetcher runs no
  JS. In real Chromium 156 (Playwright) it boots the Debian desktop in 2.5 s on 4 CPUs.

### License

npm package is `MIT AND GPL-2.0-only`: the SDK and page are MIT; `unkernel.wasm`
holds Linux and busybox (GPL-2.0). A page loading the wasm as a separate file is
ordinary aggregation. Shipping it means offering the source, which is the public
repo (THIRD-PARTY.md lists everything). Images we build carry Alpine packages under their own
licenses (Python PSF, Lua MIT, tcc LGPL-2.1, musl MIT). Nothing here blocks an MIT lib.

## Numbers (measured here, 2026-12-02)

Node 24.18 on this box, Chromium 156 headless via Playwright, served from localhost.

| | Node | Browser |
| --- | --- | --- |
| `createKernel` → ready (Alpine or our image) | 60–75 ms | 100–130 ms after the modules load |
| first `exec` after boot | ~260 ms | ~120 ms (shell sample) |
| shell run (files + `sh`) | 10–30 ms | 20–30 ms |
| `python3 -c pass` | 170 ms | ~400 ms first time (lazy image reads), then ~200 ms |
| tcc compile + run hello | 30 ms | 35 ms |
| lua hello | 7–20 ms | 20 ms |
| Python loop, 3M iterations | 4.5 s (native CPython: 0.16 s, **~28x slower**) | 3.0 s for 1.5M |
| C loop, 3e8 iterations (tcc) | 1.4 s | — |

Payload (browser):

| what | size |
| --- | --- |
| `unkernel.wasm` | 12.1 MiB raw, **4.6 MiB brotli** (jsdelivr serves it with CORS) |
| SDK JS (`web.mjs` + `core.mjs`) | 1.7 MiB raw |
| our image `pen.erofs` (Alpine + python3 + lua5.4 + tcc, zstd) | 26.7 MiB file; **4 MiB read to boot**, +11.7 MiB on the first Python run, +0.5 MiB for C and Lua |
| shell-only single-file page from jsdelivr | **5.1 MiB on the wire, booted 0.74 s after load** |

While a CPU-heavy program runs, the page stays usable: a 10 ms timer saw at most
39 ms of lag, but fired ~28 times/s instead of 100. The kernel runs on the
page's thread by default; `worker: true` (marked experimental) would move it off.

## What I built

- `src/index.js`, ~60 lines: `createLinux({ image })` → `run({ files, cmd, stdin, env, timeoutMs })`
  → `{ stdout, stderr, code, ms }`, each run in a fresh `/tmp/run-N`; `runInLinux()` on a shared VM.
  Files go in through `exec` stdin (`cat > path`), which works the same in Node and browsers.
- `scripts/build-image.mjs`: bakes any Alpine packages into an erofs distro image,
  entirely inside unkernel (no root, no host tools), in ~45 s.
- `demo/index.html` (shell, Python, C, Lua in the tab, pinned to our image) and
  `demo/single-file.html` (shell only, one file, nothing to host).
- `test/run.test.js`: 7 Node tests (files, stderr, exit code, stdin, timeout,
  isolation, python, lua, C). All pass. The browser demo was driven with Playwright: all 4 languages run.
- `adapters/static-codepen.md`: the `runtime: "linux"` sketch (~25 lines in the template).

## Where it falls short

- **No general network in a pen.** Browsers need a Wisp proxy for guest TCP;
  unkernel.dev's accepts only known origins. So no `apk add` or arbitrary
  sockets at page time: languages must be **baked into an image you host**
  (CORS + Range; GitHub Pages works, GitHub release assets don't send CORS).
  `pip install` and `npm install` do work since v0.2.0, through the page's
  `fetch()` (see "pip and npm" below).
- **Image building has traps** (all handled in the script, found the hard way):
  the kernel reads only **zstd** erofs (lz4 → `Bus error`, deflate → silently
  not mounted); Alpine's `mkfs.erofs` has no zstd, so the script packs in a
  Debian guest; the label must be `kwroot`. A bad image **falls back to the
  base shell silently** (as root, no distro), so check `vm.distro` or the user.
- **CPU-bound code is ~25–30x slower than native** (user space is emulated
  aarch64). Fine for teaching snippets, wrong for benchmarks or heavy numerics.
- **Young and moving fast**: 3 weeks old, prerelease versions, ABI-versioned
  distro images. Pin the version; expect breakage on upgrades.
- Interactive stdin needs `spawn()` + a terminal widget; the lib only does batch runs.
- Headless test quirk: Playwright's rAF-based waits (`click`, default
  `waitForFunction`) hung against the page while the kernel ran; polling waits
  were fine. In round 4 `page.screenshot` timed out too (60 s) on the pen-v2
  page after the kernel had run, so that run has no screenshot. Not chased further.

## Live demo on here.now

https://meadow-wreath-8vaa.here.now/ : page + lib (11 KiB + 3 KiB) + the 27 MiB
image on here.now, kernel from jsdelivr. here.now answers Range requests
(`206`, `content-range`, `accept-ranges: bytes`), so the image is read lazily
as it is locally; no workaround needed. Checked in Chromium 156 (Playwright)
against the live URL, cold cache: page load to ready **7–9 s**, Shell 27 ms,
**first Python run 10.5–11 s** (pulls ~12 MiB in 256 KiB ranges), then ~0.4 s;
C 0.3 s, Lua 0.3 s. All four examples print the expected output.

## Image on a CDN, pen anywhere

Goal: the image lives once at a fixed, versioned URL; a pen is one small HTML
file on any other site.

**What a host must send** for a cross-origin page to read the image:
`Access-Control-Allow-Origin: *` and `206` answers to `Range: bytes=a-b`
(a single range is a CORS-safelisted header, so there is no preflight).
unkernel's own HTTP disk also reads the total size from `Content-Range`,
which a cross-origin page sees only with `Access-Control-Expose-Headers:
Content-Range` (or `*`).

- **here.now, cross-origin:** `ACAO: *`, `206`, CORP `cross-origin`, but no
  `Access-Control-Expose-Headers`. Checked with curl and in Chromium from
  another origin: the fetch succeeds, `content-range` reads `null`, so
  `createKernel({ distro: url })` fails with "server does not support Range
  requests". With run-in-linux's chunked reader (below) it works, because the
  size comes from the manifest: a one-chunk manifest pointing at
  `https://meadow-wreath-8vaa.here.now/pen.erofs` booted a pen on another
  origin and ran shell + Python.
- **jsDelivr from GitHub** (chosen): files over 20 MB are refused, so the image
  is split into 16 MiB chunks plus a manifest (`images/pen-v1/pen-v1.json`:
  size, chunk size, sha256, chunk names; `npm run split:image`).
  `https://cdn.jsdelivr.net/gh/tonylampada/run-in-linux@v0.1.0/images/pen-v1/pen-v1.json`
  answers `206`, `ACAO: *`, `Access-Control-Expose-Headers: *`,
  `Cache-Control: public, max-age=31536000, immutable`. A tag never changes,
  so the URL is immutable; a new image gets a new name (`pen-v2`).
- **npm** (`run-in-linux-images`, prepared, not published): the same files at
  `https://cdn.jsdelivr.net/npm/run-in-linux-images@1.0.0/pen-v1/pen-v1.json`.

`createLinux({ image: "<manifest>.json" })` opens the chunks as a read-only
block device (`src/chunked.js`, ~80 lines): 256 KiB blocks, one Range request
per miss plus 1 MiB of read-ahead, never across a chunk file.

**Pen:** https://lemon-ponder-j6b8.here.now/ (`demo/pen/index.html`, 3 KiB):
kernel, lib and image all from jsDelivr, nothing else hosted. Chromium via
Playwright on the live URL, cold browser cache, bytes on the wire:

| step | jsDelivr pen | same-site demo (meadow-wreath) |
| --- | --- | --- |
| load + boot | 7.85 MiB: kernel wasm 4.6, image 2.7, JS 0.5 · ready 1.4–3.0 s | 9.1 MiB: kernel 4.6, image 4.0, JS 0.5 · ready ~6 s |
| first shell run | +5.0 MiB image · 0.6–0.7 s | 0 (the page's boot check already ran `sh`) · 17 ms |
| first Python run | +5.25 MiB image · ~1.1 s | +6.3 MiB image · 4.2 s |
| total | **18.1 MiB** | **15.4 MiB** |

Both read about half of the 27 MiB image. The chunked reader reads ~2.7 MiB
more (its fixed 1 MiB read-ahead) but jsDelivr's latency makes it faster than
the same-site demo here. Later runs fetch nothing. Numbers are from one box
and one home connection, two runs each.

## pip and npm (v0.2.0)

**Image `pen-v2`**: pen-v1 plus Alpine's `nodejs` (24.22), `npm` (11.12),
`py3-pip` (26.1) and `curl`. **62.6 MiB** (pen-v1: 26.7), 4 chunks of 16 MiB,
built in 80 s (`npm run build:image:v2`). Alpine, not Debian: same base as v1,
and the packages exist there.

**Bridge** (`src/net.js`, ~110 lines): `createLinux({ image, net: true })`.
No proxy runs in the guest. unkernel's SDK already has `fetchRoutes()`: a
network backend that answers the guest's plain-HTTP requests to named hosts
with a JS function. The lib routes the four allowed hosts (pypi.org,
files.pythonhosted.org, registry.npmjs.org, cdn.jsdelivr.net) to a handler
that calls `fetch("https://" + host + path)`, so TLS ends in the page. At
boot, `/etc/pip.conf` and `/etc/npmrc` point pip and npm at
`http://pypi.org/simple` and `http://registry.npmjs.org/`.
- **Not an open proxy:** GET/HEAD only, port 80 only, those four names only.
  Any other name resolves to a dead TEST-NET address: HTTP to it gets a 403
  that names the allowlist, and every other port (443 included) is refused.
  IP literals are refused. `run()` appends `run-in-linux: blocked
  example.com:443 (network is limited to package hosts: …)` to stderr. The
  default (`net` left out) has no network at all: `curl` says "Could not
  resolve host".
- **Links:** PyPI index pages and npm metadata name files with `https://`
  URLs, which the guest can't reach. The handler rewrites `https://<allowed
  host>` to `http://` in JSON/HTML answers. pip checks each wheel's sha256
  from the index and npm checks each tarball's `integrity`, so the
  rewritten URLs don't weaken integrity checks (the index itself comes from
  the page's HTTPS fetch).
- **Only `Accept` and a simple `Range` are forwarded**, so the browser makes
  no CORS preflight (pip's and npm's Accept values are CORS-safelisted).
- **A trap found in the browser, not in Node:** the browser decodes
  gzip/br bodies but hides `Content-Encoding` from a cross-origin page while
  `Content-Length` (the encoded size) stays visible. Passed through, that
  length truncated a wheel ("Expected sha256 … Got …"). The bridge now
  answers without Content-Length (chunked).
- pip installs into `~/.local` (runs are not root); both work for imports
  and `require` from any run directory. Installed packages last until the
  page closes.

**Measured** (Node 24.18 on this box; Chromium 1248 headless via Playwright on
the live pen https://earthy-violet-nv43.here.now/, kernel + lib + image from
jsDelivr at a commit URL, home connection, two runs):

| | Node | Browser |
| --- | --- | --- |
| boot, offline (`?net=0`) | — | ready 2.1 s, 6.5 MiB on the wire |
| boot with `net: true` (+ pip/npm config exec) | ~3 s | ready 3.0 s, 15.5 MiB (23–25 s on a cold jsDelivr cache, the first fetch of a new commit) |
| `pip install requests` + import | 14–16 s | 19–29 s, +25.3 MiB (24.3 image, 1.0 from PyPI) |
| `pip install rich` + import | 24 s | — |
| `npm install left-pad` + require | 9 s | 16–23 s, +24.8 MiB (mostly image: node + npm) |
| `npm install chalk@5` + import | 10 s | — |
| `curl https://example.com` | refused, exit 7 | refused, exit 7, 60 ms |
| `node -e` hello | — | 0.9 s first time |
| whole session (boot, pip, npm, curl, node) | — | **65.5 MiB** on the wire, 64.5 of it from jsDelivr |

Most of an install's time and bytes is the image: pip and npm are big
programs read lazily from the CDN and run on an emulated CPU. The packages
themselves were ~1 MiB.

## Compared

| | how | languages | boot / size | license | fit for pens |
| --- | --- | --- | --- | --- | --- |
| **unkernel** | Linux compiled to wasm, aarch64 user space emulated + JIT | anything Alpine/Debian ships | ~0.1 s boot; 4.6 MiB br kernel + image pieces | MIT SDK, GPL kernel | good: one runtime, real Linux semantics, static hosting |
| WebVM / CheerpX | x86 JIT emulating Linux user space with its own syscall layer | anything x86 Debian | seconds; large streamed disk (not measured here) | WebVM Apache-2.0, **CheerpX engine proprietary** | license is the blocker |
| v86 | whole x86 PC emulator + JIT | whatever the guest image has | several seconds to boot a kernel | BSD-2 | works, but slow and 32-bit |
| tombl/linux, linux-wasm | Linux in wasm without MMU; programs must be rebuilt for wasm | only what you recompile | fast | GPL | not usable for "run python" today |
| Pyodide | CPython compiled to wasm | Python (+ wheels) | ~1–3 s, ~10 MB (from memory, not measured here) | MPL-2.0 | best for Python-only: near-native wasm speed, micropip |
| godbolt / server runners | server executes | everything | network round trip | — | not static; needs a backend |

## Recommendation

Worth keeping as **the "polyglot / it's-really-Linux" runtime** for static-codepen:
shell pens cost ~5 MiB and no hosting at all, and one baked image (27 MiB, read lazily)
covers Python, C and Lua with real processes, files and pipes. Keep Pyodide
(or plain JS) as the default for Python-only lessons where speed and package
installs matter. Before publishing, pin `unkernel`, decide where the image is
hosted, and re-measure on a cold connection (numbers above were from localhost
and this machine's network).
