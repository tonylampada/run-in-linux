# Sketch: `runtime: "linux"` for static-codepen

A sketch, not a patch. It is how [static-codepen](https://github.com/tonylampada/claudegoodies/tree/main/skills/static-codepen)
could run a pen's files in Linux instead of rendering `index.html` in the iframe.

## Pen data

`#pen-data` gets one optional field. Without it, nothing changes.

```json
{
  "title": "Sorting in C",
  "runtime": {
    "kind": "linux",
    "cmd": "tcc -o main main.c && ./main",
    "image": "https://cdn.jsdelivr.net/gh/tonylampada/run-in-linux@v0.2.0/images/pen-v2/pen-v2.json",
    "net": false
  },
  "files": { "LESSON.md": "…", "main.c": "…" }
}
```

- `cmd` runs in a fresh directory holding the pen's files (the `.md` files left out).
- `net: true` (optional) lets the pen's `cmd` run `pip install` / `npm install`:
  requests go out through the page's `fetch()` to pypi.org,
  files.pythonhosted.org, registry.npmjs.org and cdn.jsdelivr.net only. It
  needs an image with pip and npm (`pen-v2`). Leave it off for offline pens.
- `image` is optional. Leave it out for shell-only pens: unkernel's base system
  (busybox) is inside `unkernel.wasm`, so the page needs nothing hosted but itself.
  To get Python, C, Lua and so on, point it at an image built with
  `npm run build:image` and hosted with CORS and Range (GitHub Pages does both;
  GitHub release assets don't send CORS headers).

## Template changes

1. In `run()`, branch before `buildPreview()`:

```js
if (pen.runtime?.kind === "linux") return runLinux();
```

2. Add (about 25 lines, no new files):

```js
let linux; // booted on the first Run only, so lesson-only visits cost nothing
async function runLinux() {
  $("preview-status").textContent = linux ? "running" : "booting Linux…";
  clearLog();
  try {
    // run-in-linux isn't published: inline src/index.js (~60 lines) into the
    // template, with its `import "unkernel"` mapped to
    // https://cdn.jsdelivr.net/npm/unkernel@0.3.0-261130-3ef745b/dist/web.mjs
    linux ??= await createLinux({ image: pen.runtime.image, net: !!pen.runtime.net });
    const runFiles = Object.fromEntries(Object.entries(files).filter(([p]) => !/\.md$/i.test(p)));
    const r = await linux.run({ files: runFiles, cmd: pen.runtime.cmd, timeoutMs: pen.runtime.net ? 300_000 : 20_000 });
    for (const line of r.stdout.split("\n").filter(Boolean)) appendLog("log", [line]);
    for (const line of r.stderr.split("\n").filter(Boolean)) appendLog("error", [line]);
    $("preview-status").textContent = `exit ${r.code} · ${r.ms} ms`;
  } catch (e) {
    $("preview-status").textContent = "error";
    appendLog("error", [String(e?.message ?? e)]);
  }
}
```

3. UI: hide the preview iframe (or show stdout there in a `<pre>`), and turn off
   the debounced auto-run on typing for linux pens: a Python run costs ~200 ms
   on top of boot, and recompiling C on every keystroke is noise.

## What the reader pays

Measured in Chromium 156 (see FINDINGS.md):

| pen | first visit download | boot | each run |
| --- | --- | --- | --- |
| shell only (no image) | ~5 MiB (brotli, jsdelivr) | ~0.7 s incl. download | 10–30 ms |
| Python | + ~12 MiB of the image, read lazily | same | ~170 ms startup + 25-30x native CPU |
| C (tcc) / Lua | + ~1 MiB | same | 10–40 ms |
| Node / pip / npm (`pen-v2`, `net: true`) | see FINDINGS.md, "pip and npm" | same | an install takes 10–30 s; raise `timeoutMs` |

## Not covered

- Snapshotting or sharing a reader's guest state: runs start from the image each page load.
- Interactive programs (stdin is given up front, no terminal). unkernel has
  `vm.spawn()` on a pty if a pen ever wants a real terminal (e.g. with xterm.js).
- Browsers without JSPI (Chrome/Edge 137+, Firefox 153+, Safari 27+ have it):
  call unkernel's `checkSupport()` and fall back to a message.
