# run-in-linux

Run a command over a set of files in a real Linux, in Node or a browser tab, and
get `{ stdout, stderr, code }` back. Built on [unkernel](https://github.com/pithings/unkernel)
(the Linux kernel compiled to WebAssembly, running unmodified aarch64 Alpine binaries).

```js
import { createLinux } from "./src/index.js";

const linux = await createLinux({ image: "images/pen.erofs" }); // boots in ~0.1 s
await linux.run({ files: { "main.py": "print(6*7)" }, cmd: "python3 main.py" });
// → { stdout: "42\n", stderr: "", code: 0, ms: 180 }
await linux.run({ files: { "main.c": "…" }, cmd: "tcc -o main main.c && ./main" });
await linux.close();
```

Or straight from a CDN, in a page (pen: https://lemon-ponder-j6b8.here.now/):

```html
<script type="importmap">
{ "imports": { "unkernel": "https://cdn.jsdelivr.net/npm/unkernel@0.3.0-261130-3ef745b/dist/web.mjs" } }
</script>
<script type="module">
const CDN = "https://cdn.jsdelivr.net/gh/tonylampada/run-in-linux@v0.1.0";
const { createLinux } = await import(`${CDN}/src/index.js`);
const linux = await createLinux({ image: `${CDN}/images/pen-v1/pen-v1.json` });
console.log((await linux.run({ files: { "m.py": "print(6*7)" }, cmd: "python3 m.py" })).stdout);
</script>
```

### Packages: pip and npm (v0.2.0)

```js
const CDN = "https://cdn.jsdelivr.net/gh/tonylampada/run-in-linux@v0.2.0";
const linux = await createLinux({ image: `${CDN}/images/pen-v2/pen-v2.json`, net: true });
await linux.run({ cmd: "pip install rich && python3 -c 'import rich; rich.print(\"[bold]hi\")'" });
await linux.run({ files: { "m.js": "console.log(require('left-pad')('7', 3, '0'))" }, cmd: "npm install left-pad && node m.js" });
await linux.run({ cmd: "curl https://example.com" });
// → code 7, stderr ends with "run-in-linux: blocked example.com:443 (network is limited to package hosts: …)"
```

`net: true` gives the guest a network that reaches only `pypi.org`,
`files.pythonhosted.org`, `registry.npmjs.org` and `cdn.jsdelivr.net`, over
plain HTTP, port 80, GET/HEAD. Each request is answered by the page's own
`fetch()` over HTTPS (TLS ends in the page; no relay or server anywhere), and
those hosts all send `Access-Control-Allow-Origin: *`. pip and npm are pointed
at `http://pypi.org/simple` and `http://registry.npmjs.org/` at boot. Index
pages get their `https://` links to the allowed hosts rewritten to `http://`;
pip's sha256 and npm's integrity hashes still check every file. Any other host
or port is refused, and `run()` adds a `run-in-linux: blocked host:port` line
to stderr. Without `net` (the default) there is no network at all. Live pen:
https://earthy-violet-nv43.here.now/ (`demo/pen-v2/index.html`).

Installs are slow because the CPU is emulated: `pip install requests` takes
about 15 s in Node and 19–29 s in Chromium; `npm install left-pad` 9 s and
16–23 s (FINDINGS.md has the bytes). Installed packages live until the page is closed.

`image` is a file path (Node), a URL of a whole image (the server must answer
Range requests and, cross-origin, expose `Content-Range`), or the URL of a
chunked image's `.json` manifest (any host with CORS + Range; see
[Hosting an image](#hosting-an-image)).

`run({ files, cmd, stdin?, env?, timeoutMs? })`: each run gets a fresh directory
with `files` in it, `cmd` runs there under `sh -c`. A timeout kills the program
and returns code 124. `runInLinux(req, bootOpts)` does the same on a shared,
lazily-booted machine. `linux.vm` is unkernel's own handle for everything else.

Read [FINDINGS.md](FINDINGS.md) for what unkernel is, numbers, limits and
whether it's worth it.

## Try it

```sh
npm install
npm run join:image    # images/pen.erofs (v1: Alpine + python3, lua5.4, tcc, 27 MiB) and images/pen-v2.erofs (+ node, npm, pip, curl, 63 MiB)
npm test              # Node: shell, stdin, timeout, python, lua, C; pip/npm installs over the bridge (needs internet)
npm run serve         # http://localhost:8080/demo/  (shell, Python, C, Lua in the tab)
```

- Node 24 needs `--experimental-wasm-jspi` (the npm scripts pass it).
- Browsers need JSPI: Chrome/Edge 137+, Firefox 153+, Safari 27+.
- `build:image` takes other Alpine packages: `npm run build:image -- python3 ruby`.
  It runs inside unkernel itself (no root, no host tools), so it needs network.
- `npm run build:site` assembles `site/` (page, lib, image) for any static host
  with Range support. Live copy: https://meadow-wreath-8vaa.here.now/ (here.now
  slug `meadow-wreath-8vaa`; update with `publish.sh site --slug meadow-wreath-8vaa`).
- `demo/single-file.html`: shell-only, one file, kernel from jsdelivr, nothing else to host.

![demo](docs/demo.png)

## Hosting an image

Live demos:
- Pen on its own site, everything from jsDelivr: https://lemon-ponder-j6b8.here.now/
- Full demo, image beside the page: https://meadow-wreath-8vaa.here.now/

An image is split into chunk files under 20 MB (jsDelivr's per-file limit)
plus a manifest:

```sh
npm run build:image:v2 && npm run split:image   # images/pen-v2/pen-v2.json + pen-v2.erofs.000 … .003
npm run join:image                              # chunks → images/pen.erofs, images/pen-v2.erofs (tests use them)
```

| image | contents | size | chunks |
| --- | --- | --- | --- |
| `pen-v1` | Alpine 3.24 aarch64 + python3, lua5.4, tcc | 26.7 MiB | 2 |
| `pen-v2` | pen-v1 + nodejs 24, npm 11, py3-pip 26, curl | 62.6 MiB | 4 |

The host must answer `Range: bytes=a-b` with `206` and send
`Access-Control-Allow-Origin: *`. jsDelivr does both, with immutable caching:

- `https://cdn.jsdelivr.net/gh/tonylampada/run-in-linux@v0.1.0/images/pen-v1/pen-v1.json` (GitHub tag)
- `https://cdn.jsdelivr.net/gh/tonylampada/run-in-linux@v0.2.0/images/pen-v2/pen-v2.json` (GitHub tag)
- `https://cdn.jsdelivr.net/npm/run-in-linux-images@1.0.0/pen-v1/pen-v1.json` (npm, once published)

Never change a published image: publish `pen-v2` instead. FINDINGS.md has
the numbers and the here.now cross-origin details.

## Releasing

`.github/workflows/release.yml` publishes through npm trusted publishing (no
token): tag `vX.Y.Z` publishes `run-in-linux` from the root, tag
`images-vX.Y.Z` publishes `run-in-linux-images` from `images/`. The tag must
match that package.json's version.

## Layout

| path | what |
| --- | --- |
| `src/index.js` | the lib (~90 lines) |
| `src/chunked.js` | chunked image reader (manifest + Range on chunk files) |
| `src/net.js` | package bridge: allowlisted plain HTTP from the guest → `fetch()` |
| `images/` | `run-in-linux-images` package: `pen-v1`, `pen-v2` chunks + manifests |
| `demo/pen/index.html` | the pen: one file, everything from jsDelivr |
| `demo/pen-v2/index.html` | pen with pip + npm (`net: true`), everything from jsDelivr |
| `scripts/split-image.mjs` | image → chunks + manifest |
| `test/` | Node tests |
| `demo/index.html` | browser demo, 4 languages |
| `demo/live/index.html` | public demo page: kernel from jsdelivr, image beside it |
| `demo/single-file.html` | shell pen with zero hosting |
| `scripts/build-image.mjs` | bakes Alpine packages into an erofs image |
| `scripts/serve.mjs` | static server with Range (the image is read lazily) |
| `adapters/static-codepen.md` | sketch of a `runtime: "linux"` for static-codepen |

## License

MIT. It depends on `unkernel` (npm, `MIT AND GPL-2.0-only`: SDK MIT, the kernel
`unkernel.wasm` and its busybox GPL-2.0), loaded as a separate file, not
linked into this code. Images built by `build:image` hold Alpine packages under
their own licenses (Python PSF-2.0, Lua MIT, tcc LGPL-2.1, musl MIT, busybox GPL-2.0;
pen-v2 adds Node.js MIT, npm Artistic-2.0, pip MIT, curl's curl license, ICU).
