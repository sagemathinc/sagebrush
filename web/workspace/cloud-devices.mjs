// ci: none (the cloud drive's two-device fault controls, used by web/cloud/sync/test-cloud-two-tabs.mjs; not shipped)
// A device is one headless Chromium with its own profile (web/agents/a14-cases.mjs's browser(): its own IndexedDB,
// OPFS and cookies), so two devices drive one volume at once. On top of a14's tabs (B.tab(): P.send, P.ev, P.until,
// P.navigate) this adds only the fault controls the cloud drive's rows need, each waiting on its own CDP event:
//   offline(P, on)  the tab's network off (requests fail at once, sockets drop) or back on;
//   crash(P)        the renderer dies now: no unload handler runs, nothing pending is flushed (a tab killed mid-push);
//   signInTab(P, origin, cookie)   the device's session cookie set for the page's origin before it loads.
import { browser } from "../agents/a14-cases.mjs";
import { WAIT_MS } from "../test-deadline.mjs";

export const device = browser;

/** The tab's network off (on = true) or on again: Network.emulateNetworkConditions, applied when the call returns. */
export async function offline(P, on = true) {
  await P.send("Network.enable", {});
  await P.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
}

/** The tab's renderer killed at once; resolves when CDP reports the target crashed (or fails after `ms`). */
export function crash(P, ms = WAIT_MS) {
  const B = P.B;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { B.handlers.delete(h); reject(new Error(`crash: no Inspector.targetCrashed within ${ms} ms`)); }, ms);
    const h = (m) => {
      if (m.sessionId !== P.sessionId || m.method !== "Inspector.targetCrashed") return;
      clearTimeout(timer);
      B.handlers.delete(h);
      resolve();
    };
    B.handlers.add(h);
    P.send("Inspector.enable", {})
      .then(() => { P.send("Page.crash", {}).catch(() => {}); }) // (no reply comes: the renderer is gone)
      .catch((e) => { clearTimeout(timer); B.handlers.delete(h); reject(e); });
  });
}

/** The device's session (a `name=value` cookie from the harness's signIn) set for `origin`, before the page loads. */
export async function signInTab(P, origin, cookie) {
  const eq = cookie.indexOf("=");
  const name = cookie.slice(0, eq), value = cookie.slice(eq + 1).split(";")[0];
  await P.send("Network.enable", {});
  const r = await P.send("Network.setCookie", { name, value, url: origin, path: "/", httpOnly: true, sameSite: "Strict", ...(name.startsWith("__Host-") ? { secure: origin.startsWith("https:") } : {}) });
  if (!r?.success) throw new Error(`signInTab: the cookie ${name} wasn't set for ${origin}`);
}

/** Navigates the tab to `url` and waits until `ready` (an expression) is true in the new page (a14's navigate waits
 *  for the app's editor, which a test page has none of). */
export async function open(P, url, ready = "window.ready === true", ms = WAIT_MS) {
  await P.send("Page.enable", {});
  await P.send("Page.navigate", { url });
  await P.until(`location.href === ${JSON.stringify(url)} && document.readyState === "complete" && (${ready})`, ms);
}

/**
 * A device's own origin: a local server that serves the test's pages (`pages`: path -> {type, body}) and forwards every
 * other request, WebSocket upgrades included, to the sync Worker at `target` (startCloud's url) AS THIS DEVICE: with the
 * device's session cookie (a `name=value` from signIn) and the Worker's own Origin, which it checks. A browser can't
 * hold a `__Host-` cookie on plain http, and two devices must not share one, so each device gets its own origin; its
 * tabs share its session, as on a real device. Resolves to { origin, rewrite(fn), session(cookie), close() }.
 */
/** …and sockets(how): "open" as they come (at first), "cut" (those open dropped, new ones refused) or "silent" (those open
 *  kept, nothing carried on them any more, as when a laptop slept through a change of network; new ones as they come);
 *  upgrades(): how many were asked for so far. */
/** `files`: a directory (a built site, web/dist) whose files are served too, for a GET of a path that is one of them
 *  (a folder's index.html for a path ending in "/"); everything else goes to the Worker as before.
 *  `isolated`: those files with the site's cross-origin isolation headers (web/_headers: memory shared with workers). */
export async function deviceOrigin({ target, cookie, pages = {}, files = null, isolated = false }) {
  const ISOLATED = isolated ? { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" } : {};
  // (a fault hook: rewrite(fn) answers an upstream (path, status) with fn's status instead, e.g. a volume's 404 as 410)
  let rewrite = null, refuse = null;
  const { createServer, request } = await import("node:http");
  const { connect } = await import("node:net");
  const t = new URL(target);
  const headersFor = (req) => {
    const h = { ...req.headers, host: t.host, origin: t.origin, cookie, "x-device-origin": `http://${req.headers.host}` };
    if (!cookie) delete h.cookie;
    delete h["proxy-connection"];
    return h;
  };
  const { existsSync, statSync, readFileSync } = await import("node:fs");
  const { join: pjoin, normalize, extname } = await import("node:path");
  const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".md": "text/markdown", ".webmanifest": "application/manifest+json" };
  const fileOf = (pathname) => {
    if (!files) return null;
    let rel;
    try { rel = decodeURIComponent(pathname); } catch { return null; }
    if (rel.endsWith("/")) rel += "index.html";
    const at = normalize(pjoin(files, rel));
    if (!at.startsWith(normalize(files) + "/") || !existsSync(at) || !statSync(at).isFile()) return null;
    return at;
  };
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, "http://x").pathname;
    const page = pages[pathname];
    if (page) return res.writeHead(200, { "content-type": page.type, "cache-control": "no-store", ...ISOLATED }).end(page.body);
    const file = req.method === "GET" || req.method === "HEAD" ? fileOf(pathname) : null;
    if (file) return res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store", ...ISOLATED }).end(req.method === "HEAD" ? undefined : readFileSync(file));
    // (one that never reaches the Worker)
    if (refuse?.(req.method, req.url)) { req.resume(); return res.writeHead(503, { "content-type": "application/json" }).end("{}"); }
    const up = request({ host: t.hostname, port: t.port, method: req.method, path: req.url, headers: headersFor(req) }, (r) => {
      const h = { ...r.headers };
      delete h["set-cookie"]; // (the device's session is the proxy's, never the page's)
      res.writeHead((rewrite && rewrite(req.url, r.statusCode)) || (r.statusCode ?? 502), h);
      r.pipe(res);
    });
    up.on("error", (e) => { if (!res.headersSent) res.writeHead(502); res.end(String(e)); });
    // (where the volumes' keys can't be stored, none come with an entry either)
    if (req.method === "POST" && pathname === "/api/sync/v1/e2e/chain" && refuse?.("PUT", "/api/sync/v1/e2e/volume-key/")) {
      const chunks = [];
      req.on("data", (c) => chunks.push(c)).on("end", () => { const x = JSON.parse(Buffer.concat(chunks)); if (x.volume_keys) x.volume_keys = []; const body = Buffer.from(JSON.stringify(x)); up.setHeader("content-length", body.length); up.removeHeader("transfer-encoding"); up.end(body); });
      return;
    }
    req.pipe(up);
  });
  let cut = false, upgrades = 0;
  const live = new Set(), all = new Set();
  server.on("upgrade", (req, socket, head) => {
    upgrades++;
    if (cut) return socket.destroy();
    const up = connect(Number(t.port), t.hostname, () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(headersFor(req)).map(([k, v]) => `${k}: ${v}`), "", ""];
      up.write(lines.join("\r\n"));
      if (head?.length) up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    });
    const end = () => { live.delete(pair); all.delete(pair); socket.destroy(); up.destroy(); };
    const pair = { end, silent: () => { live.delete(pair); up.unpipe(socket); socket.unpipe(up); up.pause(); socket.pause(); } };
    live.add(pair);
    all.add(pair);
    socket.on("close", end);
    up.on("error", end);
    socket.on("error", end);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    rewrite: (fn) => { rewrite = fn; },
    refuse: (fn) => { refuse = fn; },
    // (someone else signed in on this device, or nobody (""), from the next request on)
    session: (c) => { cookie = c; },
    sockets: (how) => { cut = how === "cut"; if (how !== "open") for (const p of [...live]) how === "cut" ? p.end() : p.silent(); },
    upgrades: () => upgrades,
    close: () => new Promise((r) => { for (const p of [...all]) p.end(); server.closeAllConnections?.(); server.close(() => r()); }),
  };
}
