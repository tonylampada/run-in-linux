// Static server for the demo: serves the repo root with Range support (the
// distro image is read lazily with Range requests). No dependencies.
//   node scripts/serve.mjs [port]   → http://localhost:8080/demo/
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const port = Number(process.argv[2] ?? 8080);
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".css": "text/css" };

createServer((req, res) => {
  let path = join(root, normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
  if (!path.startsWith(root)) return res.writeHead(403).end();
  let st;
  try {
    st = statSync(path);
    if (st.isDirectory()) st = statSync((path = join(path, "index.html")));
  } catch {
    return res.writeHead(404).end("not found");
  }
  const headers = { "content-type": types[extname(path)] ?? "application/octet-stream", "accept-ranges": "bytes", "cache-control": "no-cache" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (m) {
    const start = m[1] ? Number(m[1]) : st.size - Number(m[2]);
    const end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${st.size}`, "content-length": end - start + 1 });
    return req.method === "HEAD" ? res.end() : createReadStream(path, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, "content-length": st.size });
  req.method === "HEAD" ? res.end() : createReadStream(path).pipe(res);
}).listen(port, () => console.log(`http://localhost:${port}/demo/`));
