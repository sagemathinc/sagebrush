// ci: inline (ci.yml)
// The DEV try-it flow for notebook sync, end to end on the real notebook page: two browsers (two Chrome processes,
// each its own profile: two devices of one account) open the built site as https://dev.sagebrush.space (the only
// origin notebooks' contents sync on, web/workspace/doc-sync-switch.ts), which Chrome maps to a front here with a
// self-signed certificate; the front serves web/dist with its _headers and passes the sync API, the account socket and
// /__files to core's reference server (web/sync-protocol/reference-server.ts), in this process.  Each browser signs in
// (the reference server's /auth/dev sets the real __Host- session cookie) and then does what a person does:
//   2. Files sidebar, Storage…, "Turn on sync…": the first browser makes the account's keys and saves its recovery code,
//      the second is set up from it, its digits typed there (ref-chain.mjs); then a reload: the sidebar says "Synced";
//   3. the Files sidebar's New makes a notebook with the journal on (it was refused); a notebook made with File, New
//      and typed in one browser is listed in the other, which, clicking it in Files before any of its history has
//      arrived (the front holds that browser's `changed`), says "Downloading SyncTest…", writes nothing and asks for
//      its pull; with nothing more from the first browser, it opens by itself, with its cell, once its history is
//      there (no second click: William's B3); an edit there comes back;
//   4. different cells edited in both at once: both kept, the two the same; the same cell in both: the two the same;
//   5. a data file made, renamed and moved to Trash in one appears, follows and goes in the other;
//   6. one browser offline (its network emulated off, and cut at the front): it says "Offline: …"; an edit made
//      there reaches the other once it is back online, and it says "Synced" again;
//   7, 8. second tabs (regression guards of today's behaviour): a second tab of the other browser opens a notebook
//      still arriving once its history is here; a notebook made in a second tab of the first reaches the other;
//   9. the LaTeX page: an edit typed, and a notebook clicked in Files at once (within the editor's save delay): the
//      edit is in the file on the first browser after the switch, and reaches the other.
//  10. a notebook duplicated in one, never opened or typed in there, opens in the other with its cell; a burst of
//      notebooks made at once: the walks after them are given only those, and one opens in the other; one made while
//      a data file is written every 300 ms, and one renamed at once, each opens in the other.
// Before the reload (step 2a), a notebook made and typed in one browser reaches the other: each page's notebook sync
// turns on by itself once sync is on and its client runs.  Every wait is bounded; a watchdog ends an overrunning run.
//   bun web/build.ts, then CHROME=chromium bun web/workspace/test-dev-sync-tryit.mjs
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { ReferenceServer, SESSION_COOKIE } from "../sync-protocol/reference-server.ts";
import { chainRoutes, turnOn } from "./ref-chain.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DIST = process.env.SITE ?? join(here, "..", "dist");
const ORIGIN = "https://dev.sagebrush.space";
const ACCOUNT = "7e57d5d5-0000-4ccc-8ccc-7e57d5d5d5d5";
const RUN_S = Number(process.env.TRYIT_RUN_S ?? 570);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (x) => JSON.stringify(x);
const fails = [];
let checks = 0, last = "(none yet)";
const check = (ok, what) => { checks++; last = what; console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); return ok; };
const obs = (what, x) => console.log(`OBS  ${what}: ${typeof x === "string" ? x : J(x)}`);

if (!existsSync(join(DIST, "index.html"))) { console.log(`FAIL no built site at ${DIST} (bun web/build.ts first)`); process.exit(1); }
const tmp = mkdtempSync(join(tmpdir(), "sb-tryit-"));
const browsers = [];
let closing = false;
async function cleanup(code) {
  if (closing) return;
  closing = true;
  clearTimeout(watchdog);
  for (const b of browsers) await b.stop();
  try { front?.stop(true); } catch {}
  rmSync(tmp, { recursive: true, force: true });
  process.exit(code);
}
const watchdog = setTimeout(() => { console.log(`FAIL the run didn't end within ${RUN_S} s; the last check was ${J(last)}`); cleanup(1); }, RUN_S * 1000);
process.on("SIGTERM", () => cleanup(1));

// ---- the certificate: dev.sagebrush.space, self-signed, for this run only
const key = join(tmp, "key.pem"), cert = join(tmp, "cert.pem");
const ssl = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=dev.sagebrush.space", "-addext", "subjectAltName=DNS:dev.sagebrush.space"], { encoding: "utf8" });
if (ssl.status !== 0) { console.log("FAIL openssl: " + ssl.stderr.slice(0, 300)); await cleanup(1); }

// ---- the site's headers (web/dist/_headers: a path pattern, then its headers indented)
const rules = [];
for (const line of readFileSync(join(DIST, "_headers"), "utf8").split("\n")) {
  if (!line.trim() || line.trim().startsWith("#")) continue;
  if (!/^\s/.test(line)) rules.push({ pat: line.trim(), h: [] });
  else { const i = line.indexOf(":"); rules.at(-1)?.h.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]); }
}
const headersFor = (p) => rules.filter((r) => (r.pat.endsWith("*") ? p.startsWith(r.pat.slice(0, -1)) : p === r.pat)).flatMap((r) => r.h);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".txt": "text/plain", ".md": "text/plain", ".woff2": "font/woff2", ".ttf": "font/ttf" };

// ---- the server, and the front
const ref = new ReferenceServer(), chain = chainRoutes(ref);
// (a browser's network cut at the front: its session's requests refused and its socket closed, as offline)
const cut = new Set(), holdChanged = new Set();
// (…and what the server answers a browser that pulls a notebook: held back here while asked, and given to it after, in order)
const holdPulled = new Map();
const letPulled = (session) => { const held = holdPulled.get(session) ?? []; holdPulled.delete(session); for (const give of held) give(); };
const sockets = new Set();
const sessionOf = (req) => (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(SESSION_COOKIE + "="))?.slice(SESSION_COOKIE.length + 1) ?? null;
const front = Bun.serve({
  port: 0, hostname: "127.0.0.1", tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(req, server) {
    const u = new URL(req.url), p = u.pathname, s = sessionOf(req);
    if (s && cut.has(s) && (p.startsWith("/api/") || p.startsWith("/__files/"))) return new Response("offline", { status: 503 });
    if (p === "/api/sync/v1/account") return server.upgrade(req, { data: { cookie: req.headers.get("cookie"), session: s } }) ? undefined : new Response("no", { status: 400 });
    if (p === "/api/share/me") return s ? Response.json({ account_id: ACCOUNT }) : Response.json({ error: "sign in first" }, { status: 401 });
    if (p.startsWith("/api/sync/v1/e2e/")) return chain(req, s ? ACCOUNT : null);
    if (p === "/auth/dev" || p.startsWith("/api/sync/") || p.startsWith("/__files/")) {
      const h = new Headers();
      // (content-length too: the reference server checks a blob's PUT against it, as the site's server does; a Request
      // made from an ArrayBuffer carries none, sync-docs' finding on run 3)
      for (const k of ["cookie", "content-type", "content-length", "x-sync-account", "x-sync-generation", "x-sb-ct-sha256"]) { const v = req.headers.get(k); if (v) h.set(k, v); }
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
      const r = await ref.fetch(new Request(ORIGIN + p + u.search, { method: req.method, headers: h, body }));
      const out = new Headers();
      for (const k of ["content-type", "cache-control", "retry-after", "location", "set-cookie", "content-length"]) { const v = r.headers.get(k); if (v !== null) out.set(k, v); }
      for (const [k, v] of r.headers) if (/^x-sync-/.test(k)) out.set(k, v);
      return new Response([204, 205, 304].includes(r.status) || req.method === "HEAD" ? null : await r.arrayBuffer(), { status: r.status, headers: out });
    }
    if (p.startsWith("/api/") || p.startsWith("/auth/")) return Response.json({ error: "not here" }, { status: 404 });
    let f = normalize(join(DIST, decodeURIComponent(p)));
    if (!f.startsWith(DIST)) return new Response("no", { status: 403 });
    if (p.endsWith("/")) f = join(f, "index.html");
    if (!existsSync(f)) return new Response("not found", { status: 404 });
    const h = new Headers({ "content-type": TYPES[extname(f)] ?? "application/octet-stream" });
    for (const [k, v] of headersFor(p)) h.set(k, v);
    // (the service worker is not this test's: a page that registers it gets a 404, as a page whose registration fails)
    if (p === "/sw.js") return new Response("not here", { status: 404 });
    return new Response(Bun.file(f), { headers: h });
  },
  websocket: {
    async open(ws) {
      if (ws.data.session && cut.has(ws.data.session)) return ws.close(1001, "offline");
      const s = await ref.connect(ws.data.cookie);
      if (!s.send) return ws.close(4401, "no session");
      ws.data.s = s;
      sockets.add(ws);
      // (a browser's `changed` held back here while asked: it lists another device's notebook, but has none of its history)
      s.onmessage = (text) => { if (holdChanged.has(ws.data.session) && /^\{"t":"changed"/.test(text)) return; const held = holdPulled.get(ws.data.session); if (held && JSON.parse(text).t === "batches") return void held.push(() => { try { ws.send(text); } catch {} }); try { ws.send(text); } catch {} };
      s.onclose = (code) => { try { ws.close(code === 1005 ? 1000 : code); } catch {} };
      for (const m of ws.data.early ?? []) s.send(m);
    },
    message(ws, m) { if (ws.data.s) ws.data.s.send(String(m)); else (ws.data.early ??= []).push(String(m)); },
    close(ws) { sockets.delete(ws); try { ws.data.s?.close(); } catch {} },
  },
});

// ---- a browser: its own Chrome and profile, dev.sagebrush.space mapped to the front
class Browser {
  constructor(name) { this.name = name; this.errors = []; this.dialogs = []; browsers.push(this); }
  async start() {
    this.profile = mkdtempSync(join(tmp, `chrome-${this.name}-`));
    this.proc = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,900", `--user-data-dir=${this.profile}`,
      `--host-resolver-rules=MAP dev.sagebrush.space 127.0.0.1:${front.port}`, "--ignore-certificate-errors", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
    const port = await new Promise((ok, no) => {
      let buf = "";
      const t = setTimeout(() => no(new Error("no DevTools port")), 30_000);
      this.proc.stderr.on("data", (d) => { buf += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(buf); if (m) { clearTimeout(t); ok(Number(m[1])); } });
    });
    this.port = port;
    let targets;
    for (let i = 0; i < 300 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await sleep(100); } }
    await this.attach(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  }
  /** Another tab of this browser (its profile, its storage): a page target of its own, driven as this one is. */
  async newTab(name) {
    let target;
    for (let i = 0; i < 100 && !target; i++) { try { target = await (await fetch(`http://127.0.0.1:${this.port}/json/new?about:blank`, { method: "PUT" })).json(); } catch { await sleep(100); } }
    const t = new Browser(name);
    t.tabOf = this; t.port = this.port; t.targetId = target.id;
    await t.attach(target.webSocketDebuggerUrl);
    return t;
  }
  async attach(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    await new Promise((r) => (this.ws.onopen = r));
    this.n = 0; this.waiting = new Map();
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.waiting.has(m.id)) { this.waiting.get(m.id)(m.result ?? m.error); this.waiting.delete(m.id); }
      if (m.method === "Runtime.exceptionThrown") this.errors.push(m.params.exceptionDetails?.exception?.description?.slice(0, 300) ?? "exception");
      if (m.method === "Page.javascriptDialogOpening") { this.dialogs.push(m.params.message.slice(0, 200)); this.send("Page.handleJavaScriptDialog", { accept: true, promptText: "" }); }
    };
    for (const m of ["Page.enable", "Runtime.enable", "Network.enable"]) await this.send(m);
  }
  async stop() {
    try { this.ws?.close(); } catch {}
    if (this.tabOf) { try { await fetch(`http://127.0.0.1:${this.port}/json/close/${this.targetId}`); } catch {} return; }
    if (this.proc && this.proc.exitCode === null) {
      this.proc.kill("SIGTERM");
      await Promise.race([new Promise((r) => this.proc.once("exit", r)), sleep(5000)]);
      if (this.proc.exitCode === null) this.proc.kill("SIGKILL");
    }
  }
  send(method, params = {}) { return new Promise((r) => { const id = ++this.n; this.waiting.set(id, r); this.ws.send(J({ id, method, params })); setTimeout(() => { if (this.waiting.has(id)) { this.waiting.delete(id); r({ error: "timeout " + method }); } }, 30_000); }); }
  async ev(expression) { const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails || r?.error) throw new Error(J(r.exceptionDetails?.exception?.description ?? r.exceptionDetails ?? r.error).slice(0, 300)); return r.result?.value; }
  async until(expr, ms = 15_000) { const t = Date.now(); while (Date.now() - t < ms) { if (await this.ev(expr).catch(() => false)) return true; await sleep(150); } return false; }
  async go(url = ORIGIN + "/") {
    const nav = await this.send("Page.navigate", { url });
    await sleep(300);
    const ok = await this.until("!!window.sagebrush?.workspace && document.querySelectorAll('#cells .cell').length > 0", 45_000);
    // (a load that doesn't come up: what the page was, said, so a slow or stuck load can be told apart)
    if (!ok) obs(`${this.name}: the load that didn't come up`, { nav, page: await this.ev(`({ href: location.href, ready: document.readyState, ws: !!window.sagebrush?.workspace, cells: document.querySelectorAll("#cells .cell").length, status: document.querySelector("#status")?.textContent ?? null, title: document.title })`).catch((e) => String(e).slice(0, 200)), errors: this.errors.slice(0, 3) });
    return ok;
  }
  syncLine() { return this.ev(`document.querySelector("#wssidebar .fsync")?.textContent ?? null`); }
  codes() { return this.ev(`[...document.querySelectorAll("#cells .cell textarea")].map((t) => t.value)`); }
  has(code) { return `[...document.querySelectorAll("#cells .cell textarea")].some((t) => t.value === ${J(code)})`; }
  async type(i, code) {
    return this.ev(`(() => { while (document.querySelectorAll("#cells .cell").length <= ${i}) document.querySelector("#add").click(); const ta = document.querySelectorAll("#cells .cell textarea")[${i}]; if (ta.readOnly || ta.disabled) return "read-only"; window.__typedOver = ta.value; ta.focus(); ta.value = ${J(code)}; ta.dispatchEvent(new Event("input", { bubbles: true })); return "typed"; })()`);
  }
  click(text, sel = "button") { return this.ev(`(() => { const b = [...document.querySelectorAll(${J(sel)})].find((x) => x.textContent.trim() === ${J(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`); }
  async offline(on) {
    await this.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const s = await this.ev(`fetch("/api/share/me").then((r) => r.ok).catch(() => "unreachable")`).catch(() => null);
    return s;
  }
}
const W = "window.sagebrush.workspace";
const row = (p) => `[...document.querySelectorAll("#wssidebar .frow")].some((r) => r.dataset.path === ${J(p)})`;

try {
  const A = new Browser("A"), B = new Browser("B");
  await A.start(); await B.start();
  // ---- 1. each signs in (the session cookie on the page's own origin), the Files sidebar shown
  for (const b of [A, B]) {
    check(await b.go(), `${b.name}: the notebook page opens as ${ORIGIN}`);
    const signed = await b.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account_id: ${J(ACCOUNT)} }) }).then((r) => r.status)`);
    await b.ev(`localStorage.setItem("sagebrush-files-sidebar", "1")`);
    check(signed === 204 && (await b.go()), `${b.name}: signed in (${signed}), reloaded`);
    b.session = (await b.send("Network.getCookies", { urls: [ORIGIN + "/"] })).cookies?.find((c) => c.name === SESSION_COOKIE)?.value ?? null;
    check(!!b.session, `${b.name}: holds the __Host- session cookie`);
  }
  // (sync-docs, #1 (a): two notebooks made in A BEFORE sync, never opened there afterwards; with sync on, their synced
  // histories are started by A's own walk (notebook/start-all.js), and B opens each with A's cells.  Their names are A's
  // own and unique, so this asserts nothing of how same-path collisions are named)
  const PRE = [["/PreSyncA1.ipynb", "pre_a1 = 11"], ["/PreSyncA2.ipynb", "pre_a2 = 22"]];
  for (const b of [A, B]) obs(`${b.name} makes /Both.ipynb before sync`, await b.ev(`${W}.create("/Both.ipynb", { content: { mode: "python", cells: [{ id: "c1", code: ${J("both = " + J(b.name))} }] } }).then((e) => e.path, (e) => "refused: " + (e?.message ?? e))`));
  for (const [p, code] of PRE) obs(`A makes ${p} before sync`, await A.ev(`${W}.create(${J(p)}, { content: { mode: "python", cells: [{ id: "c1", code: ${J(code)} }] } }).then((e) => e.path, (e) => "refused: " + (e?.message ?? e))`));
  // ---- 2. sync turned on in each: Storage…, Turn on sync…, its steps done; more than 20 s after the pages loaded
  // (a page's notebook sync, decided at its load, would wait only that long for its sync client to start; turned on
  // later, it still turns on, step 2a)
  await sleep(22_000);
  for (const b of [A, B]) {
    const how = await turnOn(b, A);
    obs(`${b.name}'s dialogs`, b.dialogs.splice(0));
    check(how === (b === A ? "first" : "added"), `${b.name}: sync is on ("Turn off sync here" offered), ${b === A ? "the recovery code saved" : "set up from A"} (${how})`);
    obs(`${b.name}'s sync line after turning on`, await b.syncLine());
  }
  // ---- 2a. before any reload: each page's notebook sync turns on by itself once sync is on and its client runs (it
  // isn't decided only at the page's load), so a notebook made and typed in A reaches B
  const nbsA = () => A.ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => e.kind === "notebook").map((e) => ({ path: e.path, ref: e.ref })))`);
  // (the notebook File, New just made: a new one named Untitled, as File, New names it, not just the first new one:
  // the other browser's own notebooks may reach this list through sync during the wait)
  const madeNew = (l, before) => l.find((x) => /^\/Untitled( \(\d+\))?\.ipynb$/.test(x.path) && !before.some((y) => y.ref === x.ref))?.ref ?? null;
  const nbPre = await nbsA();
  await A.ev(`document.querySelector('[data-f="new"]').click()`);
  let refPre = null;
  for (let i = 0; i < 60 && !refPre; i++) { const l = await nbsA(); refPre = madeNew(l, nbPre); if (!refPre) await sleep(250); }
  const typedPre = refPre ? await A.type(0, "before_reload = 1") : "no notebook";
  await sleep(1500);
  const pathPre = refPre ? (await nbsA()).find((x) => x.ref === refPre)?.path : null;
  let reachedPre = false;
  if (pathPre && (await B.until(row(pathPre), 20_000))) for (let i = 0; i < 20 && !reachedPre; i++) { await B.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === ${J(pathPre)})?.click()`); reachedPre = await B.until(B.has("before_reload = 1"), 2000); }
  check(typedPre === "typed" && !!pathPre && reachedPre, `before any reload: a notebook made and typed in A opens in B with its cell (within 40 s; ${J({ typedPre, pathPre, reachedPre, B: await B.codes() })})`);
  // ---- the reload the try-it script asks for
  for (const b of [A, B]) {
    check(await b.go(), `${b.name}: reloaded after turning sync on`);
    check(await b.until(`/^Synced/.test(document.querySelector("#wssidebar .fsync")?.textContent ?? "")`, 30_000), `${b.name}: the sidebar says Synced (${J(await b.syncLine())})`);
  }
  // ---- 2b (P0 #1): each had a /Both.ipynb of its own before sync, and A turned sync on first: B's own is placed at
  // "Both (2).ipynb" by the server's index (its shared reducer gives the later one the next free name, on every
  // device), and says "(renamed)"; A's, at the name, has no content in B yet: "on another device", never "missing"
  // (and B's in A the same).  Each also had its first visit's Welcome, which nobody changed: neither is uploaded
  // (#22823; test-sync-first-visit.mjs), so each lists its own alone
  const metaAt = (b, p) => b.ev(`[...document.querySelectorAll("#wssidebar .frow")].filter((r) => r.dataset.path === ${J(p)}).map((r) => r.querySelector(".m")?.textContent ?? "")`);
  const rowSays = (p, t) => `[...document.querySelectorAll("#wssidebar .frow")].some((r) => r.dataset.path === ${J(p)} && r.querySelector(".m")?.textContent === ${J(t)})`;
  check(await B.until(rowSays("/Both (2).ipynb", "(renamed)"), 30_000), `B: its own Both, placed at "Both (2).ipynb" by the server's index, says "(renamed)" (${J(await metaAt(B, "/Both (2).ipynb"))})`);
  // (A's Both is listed in B; its content may reach B before this looks (notebook sync is on), so its row says "on
  // another device" until then and nothing after: it is never "missing", as for B's in A below)
  const rowOf = (p) => `[...document.querySelectorAll("#wssidebar .frow")].some((r) => r.dataset.path === ${J(p)})`;
  check(await B.until(rowOf("/Both.ipynb"), 30_000), `B: A's Both is listed (${J(await metaAt(B, "/Both.ipynb"))})`);
  await sleep(2000);
  // (the folder's own row (data-sel), not a copy of it elsewhere in the sidebar: exactly one, there at this last look)
  const folderMeta = (b, p) => b.ev(`(() => { const r = [...document.querySelectorAll("#wssidebar .frow[data-sel]")].filter((x) => x.dataset.path === ${J(p)}); return r.length === 1 ? { m: r[0].querySelector(".m")?.textContent ?? null } : { rows: r.length }; })()`);
  const bBoth = await folderMeta(B, "/Both.ipynb");
  check(typeof bBoth?.m === "string" && (bBoth.m === "on another device" || bBoth.m === ""), `B: A's Both is never "missing": its row says "on another device" while its content isn't here, nothing once it is (${J(bBoth)}; all its rows: ${J(await metaAt(B, "/Both.ipynb"))})`);
  // (B's walk of its notebooks starts its own Both's synced history, so it reaches A: whether A's row says
  // "on another device" depends on that timing; it is never "missing")
  await sleep(2000);
  check(!(await metaAt(A, "/Both (2).ipynb")).includes("missing"), `A: B's Both is never "missing" (${J(await metaAt(A, "/Both (2).ipynb"))})`);
  for (const b of [A, B]) check(J(await b.ev(`${W}.list("/").then((l) => l.map((e) => e.path).filter((p) => p.startsWith("/Welcome")))`)) === J(["/Welcome.ipynb"]), `${b.name}: one Welcome, its own: the other browser's, unchanged, wasn't uploaded`);
  // (#1 (a): A's pre-sync notebooks, never opened since sync was turned on, arrive in B with their cells)
  {
    obs("A's walk of its notebooks", await A.until(`!!window.sagebrush?.startAll`, 30_000).then(() => A.ev(`window.sagebrush.startAll`)));
    for (const [p, code] of PRE) {
      const click = () => B.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === ${J(p)})?.click()`);
      check(await B.until(row(p), 20_000), `B lists A's pre-sync ${p}`);
      let got = false;
      for (let i = 0; i < 15 && !got; i++) { await click(); got = await B.until(B.has(code), 2000); }
      check(got, `B opens A's pre-sync ${p}, never opened in A since sync was on, with its cell (${J(await B.codes())})`);
    }
  }
  // ---- 3. a notebook made and typed in A appears, with its cell, in B; B's edit comes back
  // (the Files sidebar's New, Notebook, with the journal on: a notebook made, listed (it was refused before the fix))
  const notebooks = () => A.ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => e.kind === "notebook").map((e) => ({ path: e.path, ref: e.ref })))`);
  const nb0 = await notebooks();
  await A.ev(`document.querySelector("#wssidebar .fh button[aria-label=New]").click()`);
  await A.until(`[...document.querySelectorAll(".sbfmenu button")].some((x) => x.textContent === "Notebook")`, 5000);
  await A.ev(`[...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === "Notebook")?.click()`);
  let nb1 = nb0;
  for (let i = 0; i < 40 && nb1.length === nb0.length; i++) { await sleep(250); nb1 = await notebooks(); }
  check(nb1.length === nb0.length + 1, `A: the Files sidebar's New, Notebook makes one with sync on (${J({ made: nb1.filter((x) => !nb0.some((y) => y.ref === x.ref)).map((x) => x.path), toast: await A.ev(`document.querySelector("#wssidebar .ftoast")?.textContent ?? null`) })})`);
  // (its name left as it is: since #704 a new notebook from the sidebar opens once its name is settled, as a click on
  //  its row does; File, New only once it is the one shown, as a person sees it before reaching the menu (~60 ms here).
  //  Clicked at once, File, New raced that open and lost: the name and typing went to the sidebar's notebook)
  const made = nb1.find((x) => !nb0.some((y) => y.ref === x.ref))?.ref;
  await A.ev(`document.activeElement?.blur?.()`);
  check(!!made && (await A.until(`window.sagebrush.permissions()?.doc === ${J(made)}`, 10_000)), "A: the sidebar's new notebook opens once its name is settled");
  // (what B is told while its `changed` are held is dropped, never sent later, so nothing A types may still be on its way
  // when B asks: B's one pull would get the notebook without it, and nothing would say there's more)
  // (what it holds is sealed: so, sent is a document whose patches have stopped coming)
  const onServer = async (doc, ms = 20_000) => {
    const count = () => ref.accounts?.get(ACCOUNT)?.docs?.get(doc)?.head ?? 0;
    for (let end = Date.now() + ms, was = 0, since = Date.now(); Date.now() < end; await sleep(50)) {
      const n = count();
      if (n !== was) { was = n; since = Date.now(); }
      if (n > 0 && Date.now() - since > 2000) return true;
    }
    return false;
  };
  // (B's `changed` held from here: it will list A's next notebook with none of its history, as one still arriving)
  holdChanged.add(B.session);
  // (the notebook page's File, New: a new notebook, opened here, typed into, then named SyncTest)
  await A.ev(`document.querySelector('[data-f="new"]').click()`);
  let ref3 = null;
  for (let i = 0; i < 60 && !ref3; i++) { const l = await notebooks(); ref3 = madeNew(l, nb1); if (!ref3) await sleep(250); }
  check(!!ref3, `A: File, New makes a notebook with sync on (${J(await A.ev(`document.querySelector("#saved")?.textContent ?? ""`))})`);
  if (!ref3) throw new Error("no notebook to sync: File, New made none");
  check((await A.type(0, "x = 1")) === "typed", "A types x = 1");
  const named = await A.ev(`(() => { const n = document.querySelector("#nbname"); n.value = "SyncTest"; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); n.blur(); return n.value; })()`);
  await sleep(1500);
  const path3 = (await notebooks()).find((x) => x.ref === ref3)?.path;
  obs("A's new notebook", { named, path: path3 });
  check(await B.until(row(path3), 20_000), `B's Files list ${path3} within 20 s`);
  check(await onServer(ref3), "A's x = 1 is on the server before B asks for the notebook (within 20 s)");
  // (B opens it as a person does: its row in Files, clicked.  First with none of its history: "Downloading…", said,
  // nothing written, B's own notebook left as it was)
  const hasRecord = (b) => b.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { try { const g = r.result.transaction("notebooks").objectStore("notebooks").get(${J(ref3)}); g.onsuccess = () => { ok(g.result ? { cells: (g.result.cells ?? []).length, j: g.result.j ?? null } : null); r.result.close(); }; g.onerror = () => ok("error"); } catch (e) { ok(String(e)); } }; r.onerror = () => ok("no db"); })`);
  const clickRow = (b) => b.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === ${J(path3)})?.click()`);
  const nameB = await B.ev(`document.querySelector("#nbname")?.value`);
  holdPulled.set(B.session, []); // (its history is here only once it's let through below)
  await clickRow(B);
  const name3 = path3.slice(path3.lastIndexOf("/") + 1).replace(/\.ipynb$/, "");
  const said = await B.until(`(document.querySelector("#wssidebar .ftoast")?.textContent ?? "").includes(${J(`Downloading ${name3}…`)})`, 10_000);
  check(said && (await B.ev(`document.querySelector("#nbname")?.value`)) === nameB && (await hasRecord(B)) === null, `B, with none of its history yet: "Downloading ${name3}…" said, nothing opened or written (${J({ toast: await B.ev(`document.querySelector("#wssidebar .ftoast")?.textContent ?? null`), record: await hasRecord(B) })})`);
  check((await B.ev(`window.sagebrush.open(crypto.randomUUID())`)) === false, "B: a notebook not listed: open() false, as before");
  // (its `changed` let through, but none sent again: A doesn't edit, as when B was closed while A made it.  B's click
  // asked for the pull itself (DOC_SYNC.pull), and asks again while it waits; B opens it once its history is here,
  // with no second click: William's B3)
  holdChanged.delete(B.session);
  letPulled(B.session);
  const opened = await B.until(`document.querySelector("#nbname")?.value === "SyncTest"`, 30_000);
  // (where the notebook's history is: the server's documents, and each browser's history rows that name it)
  const histKeys = (b) => b.ev(`(async () => { const out = {}; for (const { name } of await indexedDB.databases()) { const db = await new Promise((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); if (!db) continue; for (const s of db.objectStoreNames) { if (!/history/.test(s)) continue; const keys = await new Promise((ok) => { const g = db.transaction(s).objectStore(s).getAllKeys(); g.onsuccess = () => ok(g.result); g.onerror = () => ok([]); }); const mine = keys.filter((k) => JSON.stringify(k).includes(${J(ref3)})); if (mine.length) out[name + "/" + s] = { n: mine.length, first: mine.slice(0, 3).map((k) => JSON.stringify(k).slice(0, 80)) }; } db.close(); } return out; })()`);
  obs("the server's documents", [...(ref.accounts?.get(ACCOUNT)?.docs ?? new Map()).entries()].map(([k, d]) => ({ doc: String(k).slice(0, 60), head: d.head, batches: d.batches?.length })));
  obs("A's history rows naming SyncTest", await histKeys(A).catch((e) => String(e)));
  obs("B's history rows naming SyncTest", await histKeys(B).catch((e) => String(e)));
  obs("B after clicking SyncTest in Files", { opened, name: await B.ev(`document.querySelector("#nbname")?.value`), saved: await B.ev(`document.querySelector("#saved")?.textContent`), toast: await B.ev(`document.querySelector("#wssidebar .ftoast")?.textContent ?? null`), record: await hasRecord(B), syncA: await A.syncLine(), syncB: await B.syncLine() });
  check(opened && (await B.until(`(document.querySelector("#wssidebar .ftoast")?.textContent ?? "").includes(${J(`${name3} downloaded`)})`, 5000)), "B opens SyncTest by itself once its history is here, from the one click (within 30 s), and says it downloaded");
  if (!opened) throw new Error("B couldn't open the notebook A made: the rest of the flow needs it");
  check(await B.until(B.has("x = 1"), 20_000), `B shows A's cell within 20 s (${J(await B.codes())})`);
  check((await B.type(1, "y = 2")) === "typed", "B types y = 2 in a second cell");
  check(await A.until(A.has("y = 2"), 20_000), `…and A shows it within 20 s (${J(await A.codes())})`);
  // ---- 4. at once: different cells (both kept), then the same cell (the two the same)
  await Promise.all([A.type(0, "x = 10"), B.type(1, "y = 20")]);
  const both = await A.until(`${A.has("x = 10")} && ${A.has("y = 20")}`, 25_000) && await B.until(`${B.has("x = 10")} && ${B.has("y = 20")}`, 25_000);
  check(both, `different cells edited at once: both kept on both (A ${J(await A.codes())}, B ${J(await B.codes())})`);
  await A.type(0, "x = 100"); await sleep(300); await B.type(0, "x = 200");
  // (what B typed over, read in the same page task as its edit (type() keeps it), so nothing arrives in between: still
  // x = 10, the two edits concurrent, which exact merges (#388) keep both of, x = 2000 on both; or A's x = 100 already
  // there, B's edit made on it, x = 200 on both; anything else is no expectation, and fails)
  const over = await B.ev("window.__typedOver");
  const want = over === "x = 10" ? ["x = 2000", "y = 20"] : over === "x = 100" ? ["x = 200", "y = 20"] : null;
  let same = false;
  for (let i = 0; i < 100 && !same; i++) { const [a, b] = [await A.codes(), await B.codes()]; same = !!want && J(a) === J(b) && J(a) === J(want); if (!same) await sleep(250); }
  const [a4, b4] = [await A.codes(), await B.codes()];
  check(same, `the same cell edited in both: the two converge (B typed over ${J(over)}, so ${J(want)}; A ${J(a4)}, B ${J(b4)})`);
  // (what the merge kept, said whole)
  obs("the same cell edited in both: the cells both have", a4);
  // ---- 5. a data file made, renamed and moved to Trash in A; followed in B
  await A.ev(`${W}.create("/data.csv", { content: "1,2,3\\n" })`);
  check(await B.until(row("/data.csv"), 20_000), "a file made in A appears in B's Files within 20 s");
  check(await B.until(`${W}.read("/data.csv").then((r) => new TextDecoder().decode(r.content) === "1,2,3\\n").catch(() => false)`, 20_000), "…with its bytes");
  await A.ev(`${W}.rename("/data.csv", "/numbers.csv")`);
  check(await B.until(`${row("/numbers.csv")} && !${row("/data.csv")}`, 20_000), "renamed in A: renamed in B");
  await A.ev(`${W}.remove("/numbers.csv")`);
  check(await B.until(`!${row("/numbers.csv")}`, 20_000), "moved to Trash in A: gone from B's Files");
  // ---- 5b. cells without ids.  (a) A notebook made through the workspace API with a cell that has no id (as an agent
  // or an upload may make one) is stored with an id; A types in it at /?nb=, and the text is kept, one cell, and
  // reaches B.  (b) A notebook stored without cell ids (as an older version left one), opened in two tabs of A at once:
  // both show the same ids as stored, exactly one tab is editable (the writer), the other read-only; one cell per stored
  // cell, no duplicate; typed in, kept, and B opens it with the text.  (Before: each load gave such a cell a random id, which
  // the history matches cells by, so a typed edit became a second cell and the shown one stayed empty.)
  const nbAt = (b, ref) => b.send("Page.navigate", { url: ORIGIN + "/?nb=" + encodeURIComponent(ref) }).then(() => sleep(300)).then(() => b.until("!!window.sagebrush?.workspace && document.querySelectorAll('#cells .cell').length > 0", 45_000));
  const recordOf = (b, ref) => b.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").get(${J(ref)}); g.onsuccess = () => { ok(g.result ? { rev: g.result.rev ?? null, cells: (g.result.cells ?? []).map((c) => ({ id: c.id ?? null, code: c.code ?? "" })) } : null); r.result.close(); }; g.onerror = () => ok(null); }; r.onerror = () => ok(null); })`);
  const shownCells = (b) => b.ev(`[...document.querySelectorAll("#cells .cell")].map((el) => ({ id: el.cell?.id ?? null, code: el.querySelector("textarea")?.value ?? "" }))`);
  const opensWith = async (b, p, text) => {
    for (let i = 0; i < 12; i++) {
      await b.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === ${J(p)})?.click()`);
      if (await b.until(`document.querySelector("#nbname")?.value === ${J(p.slice(1, -6))} && [...document.querySelectorAll("#cells textarea")].map((t) => t.value).join("|") === ${J(text)}`, 2500)) return true;
    }
    return false;
  };
  {
    const p = "/IdlessApi.ipynb", text = "made_by_api = 1";
    const ref = await A.ev(`${W}.create(${J(p)}, { mode: "python", content: { cells: [{ code: "" }] } }).then((e) => e.ref)`);
    const stored = await recordOf(A, ref);
    check(stored?.cells.length === 1 && /^[0-9a-f]{12}$/.test(stored.cells[0].id ?? ""), `5b(a). a notebook made through the API with a cell without an id is stored with one (${J(stored)})`);
    check(await nbAt(A, ref), "5b(a). A opens it at /?nb=");
    await sleep(3000);
    check((await A.type(0, text)) === "typed", "5b(a). A types in its cell");
    await sleep(3000);
    const after = await recordOf(A, ref);
    check(J(await shownCells(A)) === J([{ id: stored.cells[0].id, code: text }]) && J(after?.cells) === J([{ id: stored.cells[0].id, code: text }]), `5b(a). …kept 3 s later: one cell, its id, shown and stored (shown ${J(await shownCells(A))}, stored ${J(after?.cells)})`);
    check(await opensWith(B, p, text), `5b(a). B opens it from Files with A's text (${J(await B.codes())})`);
  }
  {
    const p = "/IdlessStored.ipynb", text = "stored_without_ids = 2";
    const ref = await A.ev(`${W}.create(${J(p)}, { mode: "python", content: { cells: [{ id: "x", code: "first = 1" }, { id: "y", code: "" }] } }).then((e) => e.ref)`);
    // (as an older version stored one: its cells' ids taken out of the record, before it was ever opened)
    const stripped = await A.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const st = r.result.transaction("notebooks", "readwrite").objectStore("notebooks"); const g = st.get(${J(ref)}); g.onsuccess = () => { const rec = g.result; rec.cells = rec.cells.map(({ id: _id, ...c }) => c); const put = st.put(rec); put.onsuccess = () => { ok(rec.cells.every((c) => !("id" in c))); r.result.close(); }; put.onerror = () => ok(false); }; }; r.onerror = () => ok(false); })`);
    check(stripped, "5b(b). a notebook stored without cell ids (as an older version left one)");
    const A3 = await A.newTab("A3");
    // (both tabs open it at once: one is its writer, the other shows it read-only)
    const [o1, o2] = await Promise.all([nbAt(A, ref), nbAt(A3, ref)]);
    check(o1 && o2, "5b(b). two tabs of A open it at once");
    await sleep(4000);
    const [s1, s3, rec] = [await shownCells(A), await shownCells(A3), await recordOf(A, ref)];
    const ids = rec?.cells.map((c) => c.id) ?? [];
    check(rec?.cells.length === 2 && ids.every((id) => /^[0-9a-f]{12}$/.test(id ?? "")) && new Set(ids).size === 2 && J(rec.cells.map((c) => c.code)) === J(["first = 1", ""]), `5b(b). the writer stored ids: one cell per stored cell, no duplicate (${J(rec)})`);
    check(J(s1) === J(rec?.cells) && J(s3) === J(rec?.cells), `5b(b). both tabs show the same cells with the same ids as stored (A ${J(s1)}, A3 ${J(s3)})`);
    const editable = (b) => b.ev(`[...document.querySelectorAll("#cells textarea")].some((t) => !t.readOnly)`);
    const [e1, e3] = [await editable(A), await editable(A3)];
    check(e1 !== e3, `5b(b). exactly one tab is editable (the notebook's writer); the other shows it read-only (A editable ${e1}, A3 editable ${e3})`);
    // (typed in the writer: kept, one cell each, and B opens it with the text)
    const writer = (await A.ev(`!!document.querySelector("#cells textarea") && !document.querySelector("#cells textarea").readOnly`)) ? A : A3;
    check((await writer.ev(`(() => { const t = document.querySelectorAll("#cells textarea")[1]; if (!t || t.readOnly) return "read-only"; t.focus(); t.value = ${J(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return "typed"; })()`)) === "typed", `5b(b). its writer (${writer.name}) types in the second cell`);
    await sleep(3000);
    const rec2 = await recordOf(A, ref);
    check(J(rec2?.cells) === J([{ id: ids[0], code: "first = 1" }, { id: ids[1], code: text }]), `5b(b). …kept: the same two cells and ids, the text in the second (${J(rec2?.cells)})`);
    check(await opensWith(B, p, "first = 1|" + text), `5b(b). B opens it from Files with both cells (${J(await B.codes())})`);
    await A3.stop();
  }
  // ---- 6. B offline, an edit there, B back: it reaches A, and B says Synced
  cut.add(B.session);
  for (const ws of sockets) if (ws.data.session === B.session) ws.close(1001, "offline");
  await B.offline(true);
  check(await B.until(`/^Offline/.test(document.querySelector("#wssidebar .fsync")?.textContent ?? "")`, 30_000), `B offline: its sidebar says Offline (${J(await B.syncLine())})`);
  check((await B.type(0, "x = offline")) === "typed", "B types while offline");
  await sleep(2000);
  check(!(await A.ev(A.has("x = offline"))), "…which A doesn't have yet");
  obs("B's sync line while offline, after typing", await B.syncLine());
  // (offline long enough for the connection's backoff to grow (1, 2, 4, 8, 16 s: the next try ~32 s on), as William's
  // wifi off did: back online, it reconnects at once (P0 #3), not when that wait ends)
  await sleep(35_000);
  obs("B's sync line after 35 s offline", await B.syncLine());
  cut.delete(B.session);
  await B.offline(false);
  const back = Date.now();
  const reached = await A.until(A.has("x = offline"), 45_000);
  const took = Date.now() - back;
  obs("B back online: its edit reached A after (ms)", took);
  check(reached && took < 10_000, `B back online after 35 s offline: its edit reaches A within 10 s (${reached ? took + " ms" : "not within 45 s"})`);
  check(await B.until(`/^Synced/.test(document.querySelector("#wssidebar .fsync")?.textContent ?? "")`, 45_000), `…and B says Synced again (${J(await B.syncLine())})`);
  // ---- 6b. both offline, B's page loaded while it couldn't reach the server (the front refuses its requests, as in an
  // outage; then its network off too), an edit on each, both back: the page that couldn't ask whose session it has
  // asks again by itself (no tab switch, no reload), and both end with both edits.  Before, it never synced until a
  // tab switch or a reload, and the two differed for good.
  for (const b of [A, B]) { cut.add(b.session); for (const ws of sockets) if (ws.data.session === b.session) ws.close(1001, "offline"); }
  await A.offline(true);
  check(await A.until(`/^Offline/.test(document.querySelector("#wssidebar .fsync")?.textContent ?? "")`, 30_000), `6b. A offline (${J(await A.syncLine())})`);
  check(await B.go(), "6b. B reloaded while it can't reach the server");
  await B.offline(true);
  check(await B.until(B.has("x = offline"), 20_000), `6b. …B shows the notebook it had (${J(await B.codes())})`);
  check((await A.type(0, "x = 6b_a")) === "typed" && (await B.type(1, "y = 6b_b")) === "typed", "6b. each types in a different cell while offline");
  await sleep(3000);
  for (const b of [A, B]) { cut.delete(b.session); await b.offline(false); }
  const back6b = Date.now();
  const met = await A.until(`${A.has("x = 6b_a")} && ${A.has("y = 6b_b")}`, 45_000) && await B.until(`${B.has("x = 6b_a")} && ${B.has("y = 6b_b")}`, 45_000);
  const took6b = Date.now() - back6b;
  obs("6b. both back: both had both edits after (ms)", took6b);
  check(met && took6b < 10_000, `6b. both back online: both show both edits within 10 s, with no tab switch (${met ? took6b + " ms" : "not within 45 s"}; A ${J(await A.codes())}, B ${J(await B.codes())})`);
  check(await B.until(`/^Synced/.test(document.querySelector("#wssidebar .fsync")?.textContent ?? "")`, 30_000), `6b. …and B says Synced (${J(await B.syncLine())})`);
  // ---- 7. a second tab of B (B's first tab holds the account connection) clicking a notebook still arriving: said,
  // then, with nothing more from A, opened once its history is here (a regression guard of today's behaviour:
  // sync-docs' N-2C3-2 asked whether a second tab gets its pull; it does)
  const B2 = await B.newTab("B2");
  check(await B2.go(), "B2: a second tab of B opens the notebook page");
  await sleep(22_000); // (its switch decided: it waits up to 20 s for a client of its own)
  holdChanged.add(B.session);
  const nb7 = await notebooks();
  await A.ev(`document.querySelector('[data-f="new"]').click()`);
  let ref7 = null;
  for (let i = 0; i < 60 && !ref7; i++) { const l = await notebooks(); ref7 = madeNew(l, nb7); if (!ref7) await sleep(250); }
  check(!!ref7 && (await A.type(0, "w = 7")) === "typed", "A: another notebook, made with File, New and typed into");
  await sleep(1500);
  const path7 = (await notebooks()).find((x) => x.ref === ref7)?.path;
  check(await B2.until(row(path7), 20_000), `B2's Files list ${path7}`);
  check(await onServer(ref7), "A's w = 7 is on the server before B2 asks for the notebook (within 20 s)");
  const click7 = () => B2.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === ${J(path7)})?.click()`);
  // (its history is here only once it's let through below: the page looks for it twice a second)
  holdPulled.set(B.session, []);
  await click7();
  check(await B2.until(`/Downloading .*…/.test(document.querySelector("#wssidebar .ftoast")?.textContent ?? "")`, 10_000), "B2, with none of its history: \"Downloading…\" said (and clicked again while it waits, below: one wait)");
  // (the correctness review's B3-ARRIVAL-1, refused attach: an open of another notebook that fails to attach doesn't end the wait)
  const other = await B2.ev(`(async () => { const keys = await new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").getAllKeys(); g.onsuccess = () => { ok(g.result); r.result.close(); }; g.onerror = () => ok([]); }; r.onerror = () => ok([]); }); const l = await window.sagebrush.workspace.list("/", { recursive: true }); const cur = localStorage.getItem("sagebrush-current"); return l.find((e) => e.kind === "notebook" && e.ref !== ${J(ref7)} && e.ref !== cur && keys.includes(e.ref))?.ref ?? null; })()`);
  await B2.ev(`(() => { let once = true; window.sagebrush.shareTest.beforeAttach = async () => { if (once) { once = false; throw new Error("refused (a test)"); } }; return 1; })()`);
  const failed = other ? await B2.ev(`window.sagebrush.open(${J(other)}).then(() => "attached", (e) => "refused: " + e.message)`) : "no other notebook";
  check(/^refused: refused \(a test\)/.test(failed), `B2: another notebook's open, refused at its attach (a test): ${failed}`);
  // (the correctness review's B3-ARRIVAL-1, held read: the automatic open, held after its read, while the person opens another; once let
  // go it attaches nothing, and the other stays)
  await B2.ev(`(() => { window.__heldRead = null; window.sagebrush.shareTest.afterRead = (id) => (id === ${J(ref7)} && !window.__heldRead ? new Promise((r) => { window.__heldRead = r; }) : undefined); return 1; })()`);
  holdChanged.delete(B.session);
  letPulled(B.session);
  check(await B2.until(`!!window.__heldRead`, 30_000), "B2: …the wait outlived it: its automatic open reached its read once the history arrived (held there)");
  const okOther = other ? await B2.ev(`window.sagebrush.open(${J(other)}).then((x) => x === true, () => false)`) : false;
  const otherName = await B2.ev(`document.querySelector("#nbname")?.value`);
  await B2.ev(`(() => { window.__heldRead(); return 1; })()`);
  await sleep(3000);
  const after = { current: await B2.ev(`localStorage.getItem("sagebrush-current")`), name: await B2.ev(`document.querySelector("#nbname")?.value`), w7: await B2.ev(B2.has("w = 7")) };
  check(okOther && after.current === other && after.name === otherName && !after.w7, `B2: the notebook opened meanwhile stays, and the held automatic open attached nothing (${J({ okOther, otherName, ...after })})`);
  await B2.ev(`(() => { delete window.sagebrush.shareTest.afterRead; delete window.sagebrush.shareTest.beforeAttach; return 1; })()`);
  let opened7 = false;
  for (let i = 0; i < 15 && !opened7; i++) { await click7(); opened7 = await B2.until(B2.has("w = 7"), 2000); }
  check(opened7, `B2 opens it with A's cell, nothing more from A (within 30 s; ${J(await B2.codes())})`);
  // ---- 8. a notebook made and typed in a second tab of A reaches B (a regression guard of today's behaviour)
  const A2 = await A.newTab("A2");
  await A2.go();
  await sleep(22_000);
  const nb8 = await notebooks();
  await A2.ev(`document.querySelector('[data-f="new"]').click()`);
  let ref8 = null;
  for (let i = 0; i < 60 && !ref8; i++) { const l = await notebooks(); ref8 = madeNew(l, nb8); if (!ref8) await sleep(250); }
  const typed8 = ref8 ? await A2.type(0, "v = 8") : "no notebook";
  await sleep(1500);
  const path8 = ref8 ? (await notebooks()).find((x) => x.ref === ref8)?.path : null;
  let reached8 = false;
  if (path8) for (let i = 0; i < 15 && !reached8; i++) { await B.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === ${J(path8)})?.click()`); reached8 = await B.until(B.has("v = 8"), 2000); }
  check(typed8 === "typed" && !!path8 && reached8, `a notebook made and typed in A's second tab opens in B with its cell (within 30 s; ${J({ typed8, path8, reached8, server: [...(ref.accounts?.get(ACCOUNT)?.docs?.keys() ?? [])].includes(ref8) })})`);
  // ---- 9. the LaTeX page: an edit typed, then at once (within its 800 ms save delay) a notebook clicked in Files, which
  // leaves the page: the edit is written before it goes (the agents-ui audit: without that, it was in neither the file
  // nor the other browser)
  {
    const TEX = "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n";
    const fid9 = await A.ev(`${W}.create("/Flush.tex", { content: ${J(TEX)} }).then((e) => e.fid ?? null, () => null)`);
    check(!!fid9 && (await B.until(`${W}.read("/Flush.tex").then((r) => new TextDecoder().decode(r.content) === ${J(TEX)}).catch(() => false)`, 20_000)), `A makes /Flush.tex; B has its bytes (fid ${J(fid9)})`);
    await A.send("Page.navigate", { url: ORIGIN + "/?tex=" + fid9 });
    const up = await A.until(`(() => { const t = document.querySelector(".tex-page .tex-src"); return !!t && !t.readOnly && t.value.includes("Hello."); })()`, 45_000);
    check(up && (await A.until(row(path3), 15_000)), `A: the LaTeX page opens /Flush.tex, editable, with the Files sidebar beside it`);
    await A.ev(`(() => { const t = document.querySelector(".tex-page .tex-src"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return 1; })()`);
    await A.send("Input.insertText", { text: "% A9tex" });
    const clicked = await A.ev(`(() => { const r = [...document.querySelectorAll("#wssidebar .frow")].find((x) => x.dataset.path === ${J(path3)}); r?.click(); return !!r; })()`);
    const left = clicked && (await A.until(`!document.querySelector(".tex-page") && document.querySelectorAll("#cells .cell").length > 0`, 30_000));
    const onA = await A.ev(`${W}.read("/Flush.tex").then((r) => new TextDecoder().decode(r.content), (e) => "ERR " + (e?.message ?? e))`).catch((e) => "ERR " + e);
    check(left && onA.includes("% A9tex"), `A: typed on the LaTeX page, a notebook clicked in Files at once: the notebook page is shown, and the edit is in the file (${J({ left, file: onA.slice(-40), dialogs: A.dialogs.splice(0) })})`);
    check(await B.until(`${W}.read("/Flush.tex").then((r) => new TextDecoder().decode(r.content).includes("% A9tex")).catch(() => false)`, 20_000), "…and B has it within 20 s");
  }
  // ---- 10. a notebook made in A without being opened or typed in (Duplicate, as an upload or an agent's create makes
  // one): A's page starts its synced history a moment after it is made, so B opens it with its cell
  // (B's own walk, from here, by identity: the notebooks it hears of from the server aren't its to walk, step 10e)
  await B.ev(`(window.__walkB10 = window.sagebrush?.startAll ?? null, 1)`);
  const dup9 = await A.ev(`${W}.duplicate(${J(path7)}, "/dup9.ipynb").then((e) => e.path)`);
  check(dup9 === "/dup9.ipynb", `A duplicates ${path7} without opening it (${J(dup9)})`);
  check(await B.until(row("/dup9.ipynb"), 20_000), "B lists A's duplicate");
  let reached9 = false;
  for (let i = 0; i < 15 && !reached9; i++) { await B.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === "/dup9.ipynb")?.click()`); reached9 = await B.until(B.has("w = 7"), 2000); }
  check(reached9, `a notebook duplicated in A, never opened there, opens in B with its cell (within 30 s; ${J(await B.codes())})`);
  // ---- 10b. a burst of notebooks made in A at once (an agent's creates), never opened there: each walk after them is
  // given only notebooks just made (at most the five), never every notebook of A's again, and B opens one of them with its cell
  const lib = await A.ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => e.kind === "notebook").length)`);
  // (both of A's tabs hear the creates (A2 from step 8): the walks of either are sampled)
  const tabs9b = [A, A2];
  // (both of A's tabs quiet first: no walk of theirs ended for 3 s, so a walk still running from before (A2's load walk,
  // step 10's duplicate) isn't taken for one after the burst)
  for (let still = 0, last = null, t = Date.now(); still < 3 && Date.now() - t < 60_000; await sleep(1000)) {
    const now = JSON.stringify(await Promise.all(tabs9b.map((t) => t.ev(`JSON.stringify(window.sagebrush?.startAll ?? null)`))));
    still = now === last ? still + 1 : 0;
    last = now;
  }
  const before9b = await Promise.all(tabs9b.map((t) => t.ev(`JSON.stringify(window.sagebrush?.startAll ?? null)`)));
  const burst = await A.ev(`(async () => { const out = []; for (let i = 1; i <= 5; i++) out.push((await ${W}.create("/burst" + i + ".ipynb", { content: { mode: "python", cells: [{ id: "c1", code: "burst = " + i }] } })).path); return out; })()`);
  check(Array.isArray(burst) && burst.length === 5, `A makes five notebooks at once (${J(burst)})`);
  const walks = new Set();
  for (let t = Date.now(); Date.now() - t < 10_000; ) { for (let i = 0; i < tabs9b.length; i++) { const r = await tabs9b[i].ev(`JSON.stringify(window.sagebrush?.startAll ?? null)`); if (r !== before9b[i] && r !== "null") walks.add(i + ":" + r); } await sleep(200); }
  // (listed: the candidate notebooks a walk was given, which the walk after a create is bounded by)
  const listed = [...walks].map((x) => JSON.parse(x.slice(x.indexOf(":") + 1)).listed);
  check(lib >= 10 && listed.length > 0 && listed.every((n) => n >= 1 && n < lib), `each walk after the burst was given only notebooks just made, never the whole library (listed ${J(listed)}; A has ${lib + 5} notebooks)`);
  check(await B.until(row("/burst3.ipynb"), 20_000), "B lists A's burst");
  let reachedB = false;
  for (let i = 0; i < 15 && !reachedB; i++) { await B.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === "/burst3.ipynb")?.click()`); reachedB = await B.until(B.has("burst = 3"), 2000); }
  check(reachedB, `one of the burst opens in B with its cell (within 30 s; ${J(await B.codes())})`);
  // ---- 10c. a notebook made in A while A keeps writing a data file every 300 ms (other changes): its walk isn't put off
  // by them (the timer runs from the last create), and B opens it with its cell
  const beforeQ = await Promise.all(tabs9b.map((t) => t.ev(`JSON.stringify(window.sagebrush?.startAll ?? null)`)));
  await A.ev(`${W}.create("/noise.txt", { content: "0" }).then(() => 1, () => 1)`);
  await A.ev(`${W}.create("/quiet.ipynb", { content: { mode: "python", cells: [{ id: "c1", code: "quiet = 1" }] } }).then((e) => e.path)`);
  let walkedQ = false;
  for (let i = 0; i < 20; i++) {
    await A.ev(`${W}.write("/noise.txt", ${J("")} + Date.now()).then(() => 1, () => 1)`);
    for (let k = 0; k < tabs9b.length && !walkedQ; k++) walkedQ = (await tabs9b[k].ev(`JSON.stringify(window.sagebrush?.startAll ?? null)`)) !== beforeQ[k];
    await sleep(300);
  }
  check(walkedQ, "A writes a data file every 300 ms for 6 s after making a notebook: the notebook is walked meanwhile, not put off by the writes");
  check(await B.until(row("/quiet.ipynb"), 20_000), "B lists /quiet.ipynb");
  let reachedQ = false;
  for (let i = 0; i < 15 && !reachedQ; i++) { await B.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === "/quiet.ipynb")?.click()`); reachedQ = await B.until(B.has("quiet = 1"), 2000); }
  check(reachedQ, `…and opens /quiet.ipynb with its cell (within 30 s; ${J(await B.codes())})`);
  // ---- 10d. a notebook made in A and renamed at once (before the walk): followed by its id, it reaches B under its new
  // name with its cell
  const ren = await A.ev(`(async () => { const e = await ${W}.create("/ren.ipynb", { content: { mode: "python", cells: [{ id: "c1", code: "renamed = 1" }] } }); await ${W}.rename("/ren.ipynb", "/ren2.ipynb"); return (await ${W}.stat("/ren2.ipynb"))?.path ?? null; })()`);
  check(ren === "/ren2.ipynb", `A makes /ren.ipynb and renames it to /ren2.ipynb at once (${J(ren)})`);
  check(await B.until(row("/ren2.ipynb"), 20_000), "B lists /ren2.ipynb");
  let reachedR = false;
  for (let i = 0; i < 15 && !reachedR; i++) { await B.ev(`[...document.querySelectorAll("#wssidebar .frow")].find((r) => r.dataset.path === "/ren2.ipynb")?.click()`); reachedR = await B.until(B.has("renamed = 1"), 2000); }
  check(reachedR, `…and opens /ren2.ipynb, renamed before its walk, with its cell (within 30 s; ${J(await B.codes())})`);
  // ---- 10e. B heard of all of those notebooks from the server (creates applied from it, each with its ref): B walks
  // none of them (no walk at all since step 10: its result is the same object), so a device's first pull of a large
  // library doesn't send its every notebook through a walk
  await sleep(2500);
  check(await B.ev(`window.sagebrush?.startAll === window.__walkB10`), "B, which only heard of A's new notebooks from the server, walks none of them");
  for (const b of browsers) for (const e of b.errors) fails.push(`${b.name}: page error: ${e}`);
} catch (e) {
  fails.push("threw: " + String(e?.stack ?? e).slice(0, 600));
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: the DEV try-it flow, ${checks} checks`);
await cleanup(fails.length ? 1 : 0);
