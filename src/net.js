// Package bridge: the guest's plain-HTTP requests to a few package hosts are
// answered with the page's (or Node's) fetch() over HTTPS. Nothing else gets
// out, so this is never an open proxy:
//
//   - only GET and HEAD, only port 80, only the hosts in ALLOWED;
//   - any other host name resolves to a dead address: HTTP to it gets a 403
//     that names the allowlist, any other port (443 included) is refused,
//     and onBlocked() is told; IP literals are refused too.
//
// TLS ends on the page side: the guest speaks plain HTTP to pypi.org:80, the
// page fetches https://pypi.org. Index pages and metadata name their files
// with https:// URLs, so text answers get those rewritten to http:// for the
// allowed hosts. Hashes (pip's sha256, npm's integrity) cover the files, not
// the URLs, so they still check. In a browser this needs each host to send
// CORS headers (ACAO: *), which all four do.
import { fetchRoutes } from "unkernel";

export const ALLOWED = ["pypi.org", "files.pythonhosted.org", "registry.npmjs.org", "cdn.jsdelivr.net"];

const TEXT = /json|html|text|xml/;
const HTTPS_ALLOWED = new RegExp(`https://(${ALLOWED.map((h) => h.replace(/\./g, "\\.")).join("|")})(?=[/"'?#\\s]|$)`, "g");
// Accept is all we forward: browsers send it without a CORS preflight when it
// holds no unsafe bytes, and pip and npm pick their compact formats by it.
const SAFE_ACCEPT = /^[^"():<>?@[\\\]{}\x00-\x08\x0a-\x1f\x7f]{0,128}$/;

function route(host, { fetch = globalThis.fetch } = {}) {
  return async (req) => {
    const url = new URL(req.url);
    const headers = {};
    const accept = req.headers.get("accept");
    if (accept && SAFE_ACCEPT.test(accept)) headers.accept = accept;
    const range = req.headers.get("range");
    if (range && /^bytes=\d+-\d*$/.test(range)) headers.range = range;
    const res = await fetch(`https://${host}${url.pathname}${url.search}`, { method: req.method, headers });
    const type = res.headers.get("content-type") ?? "application/octet-stream";
    // A browser decodes gzip/br bodies but hides Content-Encoding from a
    // cross-origin page, so Content-Length (the encoded size) can't be
    // trusted: answer without it (chunked) and keep only what pip/npm use.
    const out = { "content-type": type };
    const cr = res.headers.get("content-range");
    if (cr) out["content-range"] = cr;
    const body = req.method === "HEAD" ? null
      : TEXT.test(type) ? (await res.text()).replace(HTTPS_ALLOWED, "http://$1")
      : res.body;
    return new Response(body, { status: res.status, headers: out });
  };
}

/** A NetBackend for unkernel's createKernel({ net }) that reaches only ALLOWED hosts. */
export function packageNet({ fetch, onBlocked = () => {}, log } = {}) {
  // other names resolve to dead addresses in 203.0.113.0/24 (TEST-NET-3), one
  // per name, so a refusal can say which host it was
  const names = new Map(), ips = new Map();
  const deny = {
    async lookup(name) {
      if (!names.has(name)) {
        const ip = `203.0.113.${(names.size % 254) + 1}`;
        names.set(name, ip);
        ips.set(ip, name);
      }
      return [names.get(name)];
    },
    connect(addr, ev) {
      const host = ips.get(addr.host) ?? addr.host;
      onBlocked({ host, port: addr.port });
      const why = `${host}:${addr.port} is not reachable: network is limited to ${ALLOWED.join(", ")} (plain http, port 80)`;
      let dead = false;
      const close = () => { if (!dead) { dead = true; ev.onEnd(); ev.onClose(); } };
      queueMicrotask(() => {
        if (dead) return;
        if (addr.port !== 80) {
          dead = true;
          return ev.onClose(Object.assign(new Error(why), { code: "ECONNREFUSED" }));
        }
        ev.onConnect();
      });
      return {
        write() {
          if (dead) return;
          const body = `run-in-linux: ${why}\n`;
          ev.onData(new TextEncoder().encode(
            `HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`));
          close();
        },
        end: close,
        destroy() { dead = true; },
        pause() {},
        resume() {},
        buffered: 0,
      };
    },
  };
  const routes = Object.fromEntries(ALLOWED.map((h) => [h, route(h, { fetch })]));
  return fetchRoutes(deny, routes, { log });
}

/** Guest-side setup, run once as root after boot: pip and npm use the bridge. */
export const GUEST_SETUP = `
cat > /etc/pip.conf <<'EOF'
[global]
index-url = http://pypi.org/simple
trusted-host = pypi.org files.pythonhosted.org
break-system-packages = true
disable-pip-version-check = true
no-cache-dir = true
EOF
cat > /etc/npmrc <<'EOF'
registry=http://registry.npmjs.org/
audit=false
fund=false
update-notifier=false
EOF
mkdir -p /usr/etc && cp /etc/npmrc /usr/etc/npmrc
`;
