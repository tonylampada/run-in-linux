# run-in-linux-images

Read-only erofs disk images for [run-in-linux](https://github.com/tonylampada/run-in-linux),
split into chunk files with a manifest (`<name>.json`: size, chunk size,
sha256 of the whole image, chunk file names).

| image | size | contents |
| --- | --- | --- |
| `pen-v1/pen-v1.json` | 27 MiB in 2 chunks | Alpine aarch64 base + python3, lua5.4, tcc |
| `pen-v2/pen-v2.json` | 63 MiB in 4 chunks | pen-v1 + nodejs (24), npm (11), py3-pip (26), curl |

An image never changes once published; a new one gets a new name (`pen-v2`).

```js
await createLinux({ image: "https://cdn.jsdelivr.net/npm/run-in-linux-images@1.0.0/pen-v1/pen-v1.json" });
```

Rebuild pen-v2: `npm run build:image:v2 && npm run split:image`
in the repo root (the build runs inside unkernel and needs network).

## Licenses

The images are collections of Alpine Linux packages, each under its own
license. pen-v1 holds GPL-2.0 (busybox, apk-tools, alpine-baselayout),
GPL-3.0 (readline, gdbm, tar), LGPL-2.1 (tcc), MIT (musl, lua5.4),
PSF-2.0 (python3), Apache-2.0 (OpenSSL) and a few other permissive licenses.
pen-v2 adds MIT (Node.js, pip), Artistic-2.0 (npm), the curl license and ICU.
The full list, per package, is in `/lib/apk/db/installed` inside the image
(lines `P:` name, `L:` license).
Sources of these exact packages: [Alpine aports](https://gitlab.alpinelinux.org/alpine/aports)
and the Alpine source mirrors for the package versions listed in the image.
