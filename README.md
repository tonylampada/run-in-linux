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

`run({ files, cmd, stdin?, env?, timeoutMs? })`: each run gets a fresh directory
with `files` in it, `cmd` runs there under `sh -c`. A timeout kills the program
and returns code 124. `runInLinux(req, bootOpts)` does the same on a shared,
lazily-booted machine. `linux.vm` is unkernel's own handle for everything else.

Read [FINDINGS.md](FINDINGS.md) for what unkernel is, numbers, limits and
whether it's worth it.

## Try it

```sh
npm install
npm run build:image   # ~1 min: images/pen.erofs, Alpine + python3, lua5.4, tcc (27 MiB)
npm test              # Node: shell, stdin, timeout, python, lua, C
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

## Layout

| path | what |
| --- | --- |
| `src/index.js` | the lib (~60 lines) |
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
their own licenses (Python PSF-2.0, Lua MIT, tcc LGPL-2.1, musl MIT, busybox GPL-2.0).
