// A disk image split into files (each under a CDN's per-file limit, e.g.
// jsDelivr's 20 MB), described by a small manifest:
//
//   { "size": 28033024, "chunkSize": 16777216, "sha256": "…",
//     "chunks": ["pen-v1.erofs.000", "pen-v1.erofs.001"] }
//
// Chunk names resolve against the manifest's URL. openChunkedImage() returns
// a read-only BlockDevice that unkernel takes as `distro`: reads become Range
// requests on the right chunk file. The size comes from the manifest, so the
// server only has to answer 206 with CORS; it does not have to expose
// Content-Range (here.now, for one, doesn't).

const BLOCK = 256 * 1024;

export async function readManifest(url, { fetch = globalThis.fetch } = {}) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const m = await r.json();
  if (!(m.size > 0 && m.chunkSize > 0 && m.chunkSize % BLOCK === 0 && m.chunks?.length === Math.ceil(m.size / m.chunkSize)))
    throw new Error(`${url}: not an image manifest`);
  return { ...m, urls: m.chunks.map((c) => new URL(c, r.url || url).href) };
}

/**
 * Open a chunked image. `readAhead` blocks of 256 KiB are fetched past every
 * miss (one request, never across a chunk file). `stats` counts requests and bytes.
 */
export async function openChunkedImage(manifestUrl, { fetch = globalThis.fetch, readAhead = 4 } = {}) {
  const m = await readManifest(manifestUrl, { fetch });
  const blocks = new Map(); // block index → Uint8Array, or a Promise of one while in flight
  const perChunk = m.chunkSize / BLOCK;
  const nBlocks = Math.ceil(m.size / BLOCK);
  const stats = { requests: 0, bytes: 0 };

  function fetchRun(b0, b1) {
    // blocks [b0, b1), all in one chunk file
    const chunk = Math.floor(b0 / perChunk);
    const start = (b0 - chunk * perChunk) * BLOCK;
    const end = Math.min(b1 * BLOCK, m.size) - chunk * m.chunkSize - 1;
    const p = fetch(m.urls[chunk], { headers: { range: `bytes=${start}-${end}` } }).then(async (r) => {
      if (r.status !== 206 && !(r.status === 200 && start === 0)) throw new Error(`${m.urls[chunk]}: HTTP ${r.status} for a Range request`);
      const buf = new Uint8Array(await r.arrayBuffer());
      stats.requests++;
      stats.bytes += buf.length;
      for (let b = b0; b < b1; b++) blocks.set(b, buf.subarray((b - b0) * BLOCK, (b - b0 + 1) * BLOCK));
    });
    p.catch(() => { for (let b = b0; b < b1; b++) blocks.delete(b); });
    for (let b = b0; b < b1; b++) blocks.set(b, p);
  }

  return {
    size: m.size,
    readOnly: true,
    manifest: m,
    stats,
    async read(off, views) {
      const len = views.reduce((n, v) => n + v.length, 0);
      const first = Math.floor(off / BLOCK), last = Math.floor((off + len - 1) / BLOCK);
      for (let b = first; b <= last; b++) {
        if (blocks.has(b)) continue;
        let e = b + 1;
        const chunkEnd = Math.min((Math.floor(b / perChunk) + 1) * perChunk, nBlocks);
        while (e < chunkEnd && !blocks.has(e) && (e <= last || e - Math.max(b, last) <= readAhead)) e++;
        fetchRun(b, e);
        b = e - 1;
      }
      for (let b = first; b <= last; b++) if (blocks.get(b) instanceof Promise) await blocks.get(b);
      let pos = off;
      for (const v of views) {
        for (let done = 0; done < v.length; ) {
          const blk = blocks.get(Math.floor(pos / BLOCK)), at = pos % BLOCK;
          const n = Math.min(v.length - done, blk.length - at);
          v.set(blk.subarray(at, at + n), done);
          done += n;
          pos += n;
        }
      }
    },
    write() {
      throw new Error("read-only image");
    },
  };
}
