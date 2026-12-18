// The /linux/ "Claude in browser" prototype's server: http://localhost:41959, for William through a port-forward.
//   SITE=<built web/dist> [RELAY_PROTO_KEY_FILE=<0600 key file>] node server.mjs
// Serves the built site (cross-origin isolated, COOP/COEP), the prototype's own client and its parts under
// /linux-proto/ (client.mjs; the unkernel SDK as published, unmodified; xterm; the Debian image, by Range), and
// POST /api/linux-proto/token: a relay token for account "proto", 10 minutes, minted here with the key in
// RELAY_PROTO_KEY_FILE (read once into memory; never printed, logged or sent). Without that file, the page uses
// unkernel's default proxy and says so.
// Gates (the SEC lane): 127.0.0.1 only; every request must name Host localhost:41959 or 127.0.0.1:41959 (DNS rebinding); the
// mint also needs Origin exactly http://localhost:41959, sets no CORS header, is no-store and allows 6 a minute.
import { createServer } from "node:http";
import { createReadStream, readFileSync, statSync, existsSync } from "node:fs";
import { createHmac } from "node:crypto";
import { extname, join, normalize, resolve, sep } from "node:path";
import { homedir } from "node:os";

const PORT = Number(process.env.PORT ?? 41959), HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]), ORIGIN = `http://localhost:${PORT}`;
const here = new URL(".", import.meta.url).pathname;
const SITE = resolve(process.env.SITE ?? new URL("../../../dist", import.meta.url).pathname);
const UK_VERSION = JSON.parse(readFileSync(join(here, "node_modules/unkernel/package.json"), "utf8")).version;
const ROOTS = {
  "/linux-proto/unkernel/": join(here, "node_modules/unkernel/dist"),
  "/linux-proto/xterm/": join(here, "node_modules/@xterm/xterm"),
  "/linux-proto/xterm-web-links/": join(here, "node_modules/@xterm/addon-web-links"),
  "/linux-proto/distro/": join(homedir(), ".cache/unkernel", `v${UK_VERSION}`),
  "/linux-proto/": join(here, "public"),
};
const RELAY = "wss://relay-dev.sagebrush.cloud/";
let KEY = null;
// (William's run: REQUIRE_RELAY=1, so a missing key is an error at start, never a quiet fall back to the public proxy)
if (process.env.REQUIRE_RELAY === "1" && !process.env.RELAY_PROTO_KEY_FILE) throw new Error("REQUIRE_RELAY=1 but no RELAY_PROTO_KEY_FILE");
// (the key is re-read when its file changes (size, mtime or inode), so a weekly rotation (the SEC lane's condition, Dec 15) needs
//  no restart; the same checks every time: 0600, 32 bytes or more. A bad new file keeps no key (mints fail), never the
//  old one quietly. Nothing about the key is ever printed.)
let keyStamp = "";
function loadKey() {
  const f = process.env.RELAY_PROTO_KEY_FILE;
  if (!f) return;
  const st = statSync(f);
  const stamp = `${st.ino}/${st.size}/${st.mtimeMs}`;
  if (stamp === keyStamp) return;
  keyStamp = stamp;
  KEY = null;
  if ((st.mode & 0o077) !== 0) throw new Error("the relay key file must be mode 0600");
  const k = Buffer.from(readFileSync(f, "utf8").trim(), "base64");
  if (k.length < 32) throw new Error("the relay key must be 32 bytes or more (base64)");
  KEY = k;
}
loadKey();
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".erofs": "application/octet-stream", ".map": "application/json", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2" };
const ISO = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "same-origin" };

// (the mint: `proto.expiry.base64url(HMAC-SHA256(key, "proto.expiry"))`, as web/cloud/site/src/relay-token.ts mints)
const TTL_S = 600, MINTS_PER_MIN = 6;
let mints = [];
function mint() {
  const expires = Math.floor(Date.now() / 1000) + TTL_S;
  const sig = createHmac("sha256", KEY).update(`proto.${expires}`).digest("base64url");
  return { token: `proto.${expires}.${sig}`, expires, relay: RELAY };
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...ISO, "cache-control": "no-store", "content-type": "text/plain; charset=utf-8", ...headers });
  res.end(body);
}
function file(req, res, path) {
  let st;
  try { st = statSync(path); } catch { return send(res, 404, "not found"); }
  if (st.isDirectory()) return file(req, res, join(path, "index.html"));
  const type = TYPES[extname(path)] ?? "application/octet-stream";
  // (revalidated, never re-sent unchanged: an ETag from the file's identity, so a reload gets a 304 for unkernel.wasm
  //  and the Debian image instead of downloading them again)
  const etag = `"${st.ino.toString(36)}-${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const h = { ...ISO, "content-type": type, "accept-ranges": "bytes", "cache-control": "no-cache", etag };
  if ((req.headers["if-none-match"] ?? "").split(/\s*,\s*/).includes(etag)) { res.writeHead(304, h); return res.end(); }
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
  if (range) {
    const start = Number(range[1]), end = range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) return send(res, 416, "", { "content-range": `bytes */${st.size}` });
    res.writeHead(206, { ...h, "content-range": `bytes ${start}-${end}/${st.size}`, "content-length": end - start + 1 });
    return createReadStream(path, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...h, "content-length": st.size });
  if (req.method === "HEAD") return res.end();
  createReadStream(path).pipe(res);
}
// (a path under `root`, or null: decoded, normalized, never outside it)
function under(root, rest) {
  let p;
  try { p = decodeURIComponent(rest); } catch { return null; }
  const full = normalize(join(root, p));
  return full === root || full.startsWith(root + sep) ? full : null;
}

const server = createServer((req, res) => {
  if (!HOSTS.has(req.headers.host ?? "")) return send(res, 421, "wrong host");
  const url = new URL(req.url, ORIGIN);
  if (url.pathname === "/api/linux-proto/token") {
    if (req.method !== "POST") return send(res, 405, "POST only");
    if (req.headers.origin !== ORIGIN) return send(res, 403, "wrong origin");
    // (the key file as it is now: a rotated key is picked up here; a broken file is a 503 and its reason in the log, no key)
    try { loadKey(); } catch (e) { KEY = null; console.error(`relay key file: ${e.message}`); }
    // (with REQUIRE_RELAY=1 the page fails closed on this; without a configured key file the page never asks)
    if (!KEY) return send(res, 503, JSON.stringify({ error: "no usable relay key on this server (see its log); Linux in the tab has no network until it is fixed" }), { "content-type": "application/json" });
    const now = Date.now();
    mints = mints.filter((t) => now - t < 60_000);
    if (mints.length >= MINTS_PER_MIN) return send(res, 429, "too many");
    mints.push(now);
    return send(res, 200, JSON.stringify(mint()), { "content-type": "application/json" });
  }
  if (url.pathname === "/api/linux-proto/config") return send(res, 200, JSON.stringify({ relay: KEY ? RELAY : null, unkernel: UK_VERSION }), { "content-type": "application/json" });
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "GET only");
  for (const [prefix, root] of Object.entries(ROOTS)) {
    if (url.pathname.startsWith(prefix)) {
      const p = under(root, url.pathname.slice(prefix.length));
      return p ? file(req, res, p) : send(res, 404, "not found");
    }
  }
  const p = under(SITE, url.pathname);
  if (!p) return send(res, 404, "not found");
  // (the site's own pages: a path without an extension is its folder's index.html)
  if (!extname(p) && !existsSync(p) && existsSync(p + ".html")) return file(req, res, p + ".html");
  file(req, res, p);
});
server.listen(PORT, "127.0.0.1", () => console.log(`listening on http://localhost:${PORT} (unkernel ${UK_VERSION}; relay: ${KEY ? "relay-dev, proto key loaded" : "unkernel's default proxy"})`));
