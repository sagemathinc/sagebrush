// ci: web-sync.2 order=91 runner=bun chrome
// A first visit's notebook (Welcome, or Sage) that nobody changed isn't uploaded when a browser turns sync on, and one a
// person did anything to is (#22823; web/workspace/sync-kept.ts), on the built site against core's reference server in
// this process.  Each case has an account of its own and new browsers (Chrome processes, each its own profile), which
// sign in and turn sync on in Files as a person does (the first makes the account's keys, the others are set up from it:
// ref-chain.mjs); what the account holds is sealed, so it is read from the list of one of its browsers, at the server's
// newest entry.  Every
// case runs twice: on the origin where notebooks' contents sync, and on one where only the list of them does.
// What each condition does alone is test-sync-kept.mjs's.
// And, there where contents sync, a notebook that an earlier build synced in the clear (its page here is this build's parts
// put together without keys, /__earlier/): the built page sends it again encrypted, as a new document
// (doc-sync.ts docOf; every other case of that is test-notebook-new-doc.mjs's).
//   bun web/build.ts, then CHROME=chromium bun web/workspace/test-sync-first-visit.mjs [ONLY="untouched|run"]
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { ReferenceServer, SESSION_COOKIE } from "../sync-protocol/reference-server.ts";
import { chainRoutes, turnOn } from "./ref-chain.mjs";
import { docOf } from "./doc-sync.ts";

const here = dirname(fileURLToPath(import.meta.url));
const DIST = process.env.SITE ?? join(here, "..", "dist");
// (notebooks' contents sync on the first of these only: web/workspace/doc-sync-switch.ts)
const CONTENTS = "dev.sagebrush.space", FILES = "files-sync.example.test";
const RUN_S = Number(process.env.FIRST_VISIT_RUN_S ?? 540);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (x) => JSON.stringify(x);
const fails = [];
let checks = 0, last = "(none yet)";
const check = (ok, what) => { checks++; last = what; console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); return ok; };

if (!existsSync(join(DIST, "index.html"))) { console.log(`FAIL no built site at ${DIST} (bun web/build.ts first)`); process.exit(1); }
const tmp = mkdtempSync(join(tmpdir(), "sb-firstvisit-"));
const browsers = [];
let closing = false, front;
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

const key = join(tmp, "key.pem"), cert = join(tmp, "cert.pem");
const ssl = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=" + CONTENTS, "-addext", `subjectAltName=DNS:${CONTENTS},DNS:${FILES}`], { encoding: "utf8" });
if (ssl.status !== 0) { console.log("FAIL openssl: " + ssl.stderr.slice(0, 300)); await cleanup(1); }
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".ttf": "font/ttf" };

// ---- an earlier build's page, over the same data: its sync client and its notebooks' have no keys
const src = join(tmp, "earlier"), from = (f) => J(join(here, f));
mkdirSync(src);
writeFileSync(join(src, "earlier.js"), `import * as W from ${from("index.ts")}; import { DocSync } from ${from("doc-sync.ts")}; import * as N from ${from("../notebook/journal.js")}; import * as H from ${from("../notebook/history.js")};
W.SYNC_E2E_HOOK.client = (w, opts) => new W.SyncClient(w, { onIndex: W.confirmedIndex(w), ...opts });
const E = (window.earlier = {}), stores = new Map();
E.on = async () => {
  const w = (E.w = await W.Workspace.open());
  (E.o = W.SyncOwner.of(w)).start();
  W.syncSection(w, document.body, { say() {}, fail() {}, usage: () => w.usage(), confirm: () => true, prompt: () => null });
  return true;
};
// (sync is on: notebook ref's contents too)
E.open = async (ref) => {
  const w = E.w;
  for (const k of ["notebooks", "boards"]) W.registerJournalWriter(k);
  await w.activateJournal();
  N.DOC_SYNC.on = true;
  const { JournalStore } = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const st = new JournalStore(w.main, await W.openHistoryDb(), ref, null, H);
  await st.load();
  stores.set(ref, st);
  E.ds = new DocSync({ retryMs: 200 });
  E.o.setDocs(E.ds);
  E.ds.kick(ref);
  return true;
};
E.edit = async (ref, code) => {
  const rec = await new Promise((ok) => { const r = E.w.main.transaction("notebooks").objectStore("notebooks").get(ref); r.onsuccess = () => ok(r.result); });
  const out = await stores.get(ref).save({ name: rec.name, mode: rec.mode, id: ref, cells: [{ id: rec.cells[0].id, code }], baseRev: rec.rev });
  E.ds.kick(ref);
  await E.ds.idle();
  return typeof out === "string" ? out : !!out?.saved;
};
// (this build's marker taken back to the one that build wrote)
E.leave = () => new Promise((ok) => { const tx = E.w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put(W.PROTO_UNSEALED, W.PROTO_KEY); tx.oncomplete = () => ok(true); });`);
const built = await Bun.build({ entrypoints: [join(src, "earlier.js")], outdir: join(src, "out"), target: "browser", format: "esm" });
if (!built.success) { console.log("FAIL the earlier page's bundle: " + built.logs.join("\n").slice(0, 500)); await cleanup(1); }

// ---- the server, and the front (a session's account socket refused while it is in `refused`)
const ref = new ReferenceServer(), chain = chainRoutes(ref);
const refused = new Set(), sockets = new Set(), accountOf = new Map();
const sessionOf = (req) => (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(SESSION_COOKIE + "="))?.slice(SESSION_COOKIE.length + 1) ?? null;
front = Bun.serve({
  port: 0, hostname: "127.0.0.1", tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(req, server) {
    const u = new URL(req.url), p = u.pathname, s = sessionOf(req);
    if (p === "/api/sync/v1/account") {
      if (s && refused.has(s)) return new Response("refused (a test)", { status: 503 });
      return server.upgrade(req, { data: { cookie: req.headers.get("cookie"), session: s } }) ? undefined : new Response("no", { status: 400 });
    }
    if (p === "/api/share/me") return s && accountOf.has(s) ? Response.json({ account_id: accountOf.get(s) }) : Response.json({ error: "sign in first" }, { status: 401 });
    if (p.startsWith("/api/sync/v1/e2e/")) return chain(req, s && accountOf.get(s));
    if (p === "/auth/dev" || p.startsWith("/api/sync/") || p.startsWith("/__files/")) {
      const h = new Headers();
      for (const k of ["cookie", "content-type", "content-length", "x-sync-account", "x-sync-generation", "x-sb-ct-sha256"]) { const v = req.headers.get(k); if (v) h.set(k, v); }
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
      const r = await ref.fetch(new Request(u.origin + p + u.search, { method: req.method, headers: h, body }));
      const out = new Headers();
      for (const k of ["content-type", "cache-control", "retry-after", "location", "set-cookie", "content-length"]) { const v = r.headers.get(k); if (v !== null) out.set(k, v); }
      for (const [k, v] of r.headers) if (/^x-sync-/.test(k)) out.set(k, v);
      return new Response([204, 205, 304].includes(r.status) || req.method === "HEAD" ? null : await r.arrayBuffer(), { status: r.status, headers: out });
    }
    if (p.startsWith("/api/") || p.startsWith("/auth/")) return Response.json({ error: "not here" }, { status: 404 });
    if (p === "/sw.js") return new Response("not here", { status: 404 });
    if (p === "/__earlier/") return new Response(`<!doctype html><meta charset="utf-8"><body><script type="module" src="/__earlier/earlier.js"></script>`, { headers: { "content-type": "text/html" } });
    if (p === "/__earlier/earlier.js") return new Response(Bun.file(join(src, "out", "earlier.js")), { headers: { "content-type": "text/javascript" } });
    let f = normalize(join(DIST, decodeURIComponent(p)));
    if (!f.startsWith(DIST)) return new Response("no", { status: 403 });
    if (p.endsWith("/")) f = join(f, "index.html");
    if (!existsSync(f)) return new Response("not found", { status: 404 });
    return new Response(Bun.file(f), { headers: { "content-type": TYPES[extname(f)] ?? "application/octet-stream", "cache-control": "no-store" } });
  },
  websocket: {
    async open(ws) {
      const s = await ref.connect(ws.data.cookie);
      if (!s.send) return ws.close(4401, "no session");
      ws.data.s = s;
      sockets.add(ws);
      s.onmessage = (text) => { try { ws.send(text); } catch {} };
      s.onclose = (code) => { try { ws.close(code === 1005 ? 1000 : code); } catch {} };
      for (const m of ws.data.early ?? []) s.send(m);
    },
    message(ws, m) { if (ws.data.s) ws.data.s.send(String(m)); else (ws.data.early ??= []).push(String(m)); },
    close(ws) { sockets.delete(ws); try { ws.data.s?.close(); } catch {} },
  },
});

// ---- a browser: its own Chrome and profile, both hosts mapped to the front
class Browser {
  constructor(name, host) { this.name = name; this.origin = "https://" + host; this.errors = []; browsers.push(this); }
  async start() {
    this.profile = mkdtempSync(join(tmp, `chrome-${this.name}-`));
    this.proc = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,900", `--user-data-dir=${this.profile}`,
      `--host-resolver-rules=MAP ${CONTENTS} 127.0.0.1:${front.port}, MAP ${FILES} 127.0.0.1:${front.port}`, "--ignore-certificate-errors", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
    const port = await new Promise((ok, no) => {
      let buf = "";
      const t = setTimeout(() => no(new Error("no DevTools port")), 30_000);
      this.proc.stderr.on("data", (d) => { buf += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(buf); if (m) { clearTimeout(t); ok(Number(m[1])); } });
    });
    let targets;
    for (let i = 0; i < 300 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await sleep(100); } }
    this.port = port;
    await this.attach(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  }
  /** Another tab of this browser: its profile, its storage. */
  async newTab() {
    const target = await (await fetch(`http://127.0.0.1:${this.port}/json/new?about:blank`, { method: "PUT" })).json();
    const t = new Browser(this.name + "'s other tab", this.origin.slice(8));
    await t.attach(target.webSocketDebuggerUrl);
    t.accounts = this.accounts;
    return t;
  }
  async attach(url) {
    this.ws = new WebSocket(url);
    await new Promise((r) => (this.ws.onopen = r));
    this.n = 0; this.waiting = new Map();
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.waiting.has(m.id)) { this.waiting.get(m.id)(m.result ?? m.error); this.waiting.delete(m.id); }
      if (m.method === "Runtime.exceptionThrown") this.errors.push(m.params.exceptionDetails?.exception?.description?.slice(0, 300) ?? "exception");
      if (m.method === "Page.javascriptDialogOpening") this.send("Page.handleJavaScriptDialog", { accept: true, promptText: "" });
    };
    for (const m of ["Page.enable", "Runtime.enable", "Network.enable"]) await this.send(m);
  }
  async stop() {
    this.gone = true;
    try { this.ws?.close(); } catch {}
    // (what was still asked of it gets no answer now: said at once, not after send()'s 30 s)
    for (const answer of this.waiting?.values() ?? []) answer({ error: "the browser is closed" });
    this.waiting?.clear();
    if (this.proc && this.proc.exitCode === null) {
      this.proc.kill("SIGTERM");
      await Promise.race([new Promise((r) => this.proc.once("exit", r)), sleep(5000)]);
      if (this.proc.exitCode === null) this.proc.kill("SIGKILL");
    }
  }
  send(method, params = {}) { return new Promise((r) => { const id = ++this.n; this.waiting.set(id, r); this.ws.send(J({ id, method, params })); setTimeout(() => { if (this.waiting.has(id)) { this.waiting.delete(id); r({ error: "timeout " + method }); } }, 30_000); }); }
  async ev(expression) { const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails || r?.error) throw new Error(J(r.exceptionDetails?.exception?.description ?? r.exceptionDetails ?? r.error).slice(0, 300)); return r.result?.value; }
  async until(expr, ms = 15_000) { const t = Date.now(); while (Date.now() - t < ms) { if (await this.ev(expr).catch(() => false)) return true; await sleep(150); } return false; }
  async go(path = "/") {
    await this.send("Page.navigate", { url: this.origin + path });
    await sleep(300);
    return this.until("!!window.sagebrush?.workspace && document.querySelectorAll('#cells .cell').length > 0", 45_000);
  }
  syncLine() { return this.ev(`document.querySelector("#wssidebar .fsync")?.textContent ?? null`); }
}
const row = (p) => `[...document.querySelectorAll("#wssidebar .frow[data-sel]")].some((r) => r.dataset.path === ${J(p)})`;
const synced = `/^Synced/.test(document.querySelector("#wssidebar .fsync")?.textContent ?? "")`;
const click = (sel, text) => `(() => { const b = [...document.querySelectorAll(${J(sel)})].find((x) => x.textContent.trim() === ${J(text)} && !x.disabled); b?.click(); return !!b; })()`;
const cell = (text) => `[...document.querySelectorAll("#cells .cell textarea")].some((t) => t.value === ${J(text)})`;
/** Types `text` into code cell `i` of the notebook shown, as the editor sees typing. */
const type = (b, i, text) => b.ev(`(() => { const ta = document.querySelectorAll("#cells .cell:not(.markdown) textarea")[${i}]; if (ta.readOnly || ta.disabled) return false; ta.focus(); ta.value = ${J(text)}; ta.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
/** This browser's own list, and what its rows say: [path, row's note]. */
const listed = (b) => b.ev(`Promise.resolve([...document.querySelectorAll("#wssidebar .frow[data-sel]")].map((r) => [r.dataset.path, r.querySelector(".m")?.textContent ?? ""]).filter(([p]) => p.endsWith(".ipynb")))`);
/** What this browser's Files lists, by path: which notebook it is, and the title it holds. */
const which = (b) => b.ev(`window.sagebrush.workspace.list("/").then(async (l) => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onupgradeneeded = () => r.transaction.abort(); r.onsuccess = () => ok(r.result); }); const out = {}; for (const e of l) if (e.kind === "notebook") out[e.path] = [e.ref, await new Promise((ok) => { const g = db.transaction("notebooks").objectStore("notebooks").get(e.ref); g.onsuccess = () => ok(g.result ? g.result.name : null); })]; db.close(); return out; })`);
const is = async (b, want) => { let now; const ok = await until(async () => { now = await which(b); return J(Object.keys(now).sort()) === J(Object.keys(want).sort()) && Object.entries(want).every(([p, [r, title]]) => now[p][0] === r && (title === undefined || now[p][1] === title)); }, 8000); return [ok, J(now)]; };
const paths = async (b) => (await listed(b)).map(([p]) => p).sort();
/** What the account holds: its notebooks by path (the confirmed list of a browser that has read all of the server's log,
 * null with none), and how many notebooks' contents. */
// (never making the database, in a browser whose first visit is only now making it)
const LIST = `new Promise((ok, no) => { const r = indexedDB.open("sagebrush-workspace"); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => no(r.error); r.onsuccess = () => { const db = r.result, tx = db.transaction(["meta", "syncIndex"]), meta = tx.objectStore("meta"); let cur, at, rows; meta.get("sync:current").onsuccess = (e) => { cur = e.target.result; if (!cur || cur.off) return; meta.get("sync:" + cur.ns + ":cursor").onsuccess = (e) => { at = e.target.result ?? 0; }; meta.get("sync:" + cur.ns + ":indexGen").onsuccess = (e) => { const ns = cur.ns + "#" + (e.target.result ?? 0); tx.objectStore("syncIndex").getAll().onsuccess = (e) => { rows = e.target.result.filter((x) => x.ns === ns && !x.gone && x.kind === "notebook").map((x) => x.path).sort(); }; }; }; tx.oncomplete = () => { db.close(); ok(rows ? { account: cur.ns.split(":")[0], at, rows } : null); }; }; })`;
const held = async (account) => {
  const s = ref.accounts.get(account), head = () => s?.ops.at(-1)?.seq ?? 0, docs = () => s?.docs.size ?? 0, silent = new Set();
  // (asked of the browsers signed in to this account, all at once; one that says nothing for 5 s is named, not waited for)
  const ask = async (b) => {
    let said = false;
    const l = await Promise.race([b.ev(LIST).catch(() => null).finally(() => { said = true; }), sleep(5000).then(() => { if (!said) silent.add(b.name); return null; })]);
    if (l?.account !== s.hash || l.at !== head()) throw new Error("not this one");
    return l.rows;
  };
  // (a change may have come this moment, which no browser has read yet: asked again, for 10 s; null only after that)
  for (const t = Date.now(); head() && Date.now() - t < 10_000; await sleep(100)) {
    const rows = await Promise.any(browsers.filter((b) => !b.gone && b.accounts?.has(account)).map(ask)).catch(() => null);
    if (rows) return { notebooks: rows, docs: docs() };
  }
  return head() ? { notebooks: null, docs: docs(), silent: [...silent] } : { notebooks: [], docs: docs() };
};
const until = async (f, ms = 20_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(150)) if (await f()) return true; console.log(`     (a wait of ${ms / 1000} s ended without it)`); return false; };

let seq = 0;
/** One case, on an account of its own; `k.browser()`: a new browser, signed in, its first visit made; `k.on(b)`: sync
 * turned on there as a person does. */
async function scenario(name, contents, run) {
  const account = `7e57d5d5-0000-4ccc-8ccc-${String(++seq).padStart(12, "0")}`, mine = [];
  const say = (ok, what) => check(ok, `[${contents ? "contents" : "files only"}] ${name}: ${what}`);
  const k = {
    account, say,
    async signIn(b, to = account) {
      const r = await b.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account_id: ${J(to)} }) }).then((r) => r.status)`);
      b.session = (await b.send("Network.getCookies", { urls: [b.origin + "/"] })).cookies?.find((c) => c.name === SESSION_COOKIE)?.value;
      accountOf.set(b.session, to);
      (b.accounts ??= new Set()).add(to);
      return r === 204 && !!b.session;
    },
    async browser(id, mode = "python") {
      const b = new Browser(`${name}, ${id}`, contents ? CONTENTS : FILES);
      mine.push(b);
      await b.start();
      // (the language a first visit opens in: this browser's, as a Sage link leaves it)
      await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.protocol === "https:") localStorage.setItem("sagebrush-mode", ${J(mode)})` });
      const came = await b.go();
      await b.ev(`localStorage.setItem("sagebrush-files-sidebar", "1")`);
      const ok = came && (await until(async () => (await b.ev(`window.sagebrush.workspace.list("/")`)).some((e) => e.kind === "notebook"))) && (await k.signIn(b)) && (await b.go());
      if (!ok) say(false, `${id}: its first visit, signed in`);
      return b;
    },
    async press(b, last) {
      return !!(await turnOn(b, mine.find((x) => x !== b && x.keys && !x.gone) ?? null, last)) && (b.keys = true);
    },
    async on(b) {
      const ok = (await k.press(b)) && (await k.settled(b));
      if (!ok) say(false, `sync on, and Synced (${J(await b.syncLine())})`);
      // (with contents: this page's switch on, its own open notebook reopened through the journal)
      if (contents) await b.until(`!!window.sagebrush.startAll`, 40_000);
    },
    settled: (b) => b.until(synced, 30_000),
    /** the account's notebooks are exactly these, now and 2 s on (and the contents held: `docs`, with contents) */
    async holds(want, what, docs = want.length) {
      const now = async () => { const h = await held(account); return J(h.notebooks) === J(want) && (!contents || h.docs === docs); };
      const ok = await until(now);
      await sleep(want.length ? 500 : 2500);
      return say(ok && (await now()), `${what} (${J(await held(account))})`);
    },
  };
  try { await run(k, contents); } catch (e) { say(false, "it threw: " + (e?.stack ?? e)); }
  for (const b of mine) { for (const e of b.errors) say(false, `${b.name}: a page error: ${e}`); await b.stop(); }
}
const WELCOME = "/Welcome.ipynb", SECOND = "/Welcome (2).ipynb";

const CASES = {
  "untouched": async (k, contents) => {
    const A = await k.browser("A"); await k.on(A);
    const B = await k.browser("B"); await k.on(B);
    const C = await k.browser("C"); await k.on(C);
    await k.holds([], "three browsers turn sync on: the account gets no welcome notebook");
    for (const b of [A, B, C]) await b.go();
    for (const b of [A, B, C]) k.say((await k.settled(b)) && J(await listed(b)) === J([[WELCOME, ""]]), `reloaded: Synced, its own one Welcome (${J(await listed(b))}, ${J(await b.syncLine())})`);
    await k.holds([], "and still none after the reloads");
    // (retitled so, as any notebook renamed by sync; one whose contents sync keeps its title until it is next named)
    const title = (n) => (contents ? undefined : `Welcome (${n})`);
    // (each one's own, by its identity: which notebook has which name is checked, not only the names)
    const [a, bb, c] = await Promise.all([A, B, C].map(async (b) => (await which(b))[WELCOME][0]));
    // (edited after: it syncs with no reload, and the others keep theirs, apart)
    await type(A, 0, "a_edit = 1");
    await k.holds([WELCOME], "A edits it: it syncs, with no reload");
    for (const b of [B, C]) k.say((await b.until(`${row(WELCOME)} && ${row(SECOND)}`)) && J(await paths(b)) === J([SECOND, WELCOME]), `another browser: A's listed at its name, its own beside it (${J(await listed(b))})`);
    for (const [b, own] of [[B, bb], [C, c]]) { const [ok, now] = await is(b, { [WELCOME]: [a], [SECOND]: [own, title(2)] }); k.say(ok, `A's has the name, its own is at "Welcome (2)" (${now})`); }
    await sleep(1500);
    k.say((await listed(B)).every(([, m]) => m !== "missing") && !(await B.ev(cell("a_edit = 1"))) && (await B.ev(`document.querySelectorAll("#cells .cell").length`)) === 5, `B's own is still the one shown, no row missing (${J(await listed(B))})`);
    await k.settled(B); await B.go();
    k.say((await k.settled(B)) && J(await paths(B)) === J([SECOND, WELCOME]), `B reloaded: the same two (${J(await listed(B))})`);
    await k.holds([WELCOME], "the account still has A's alone");
    await type(B, 0, "b_edit = 2");
    await k.holds([SECOND, WELCOME], "B edits its own too: both survive");
    k.say((await C.until(row("/Welcome (3).ipynb"))) && J(await paths(C)) === J([SECOND, "/Welcome (3).ipynb", WELCOME]), `C lists both, its own unchanged one beside them (${J(await listed(C))})`);
    { const [ok, now] = await is(C, { [WELCOME]: [a], [SECOND]: [bb], "/Welcome (3).ipynb": [c, title(3)] }); k.say(ok && (await listed(C)).some(([p, m]) => p === "/Welcome (3).ipynb" && m === "(renamed)"), `C: A's, B's and its own, each at its name, its own said to be renamed (${now}, ${J(await listed(C))})`); }
    { const [ok, now] = await is(A, { [WELCOME]: [a], [SECOND]: [bb] }); k.say(ok, `A: its own and B's, each at its name (${now})`); }
    await C.go(); await k.settled(C);
    await k.holds([SECOND, WELCOME], "C reloaded: its own is still not uploaded");
    if (contents) for (const [b, p, text] of [[A, SECOND, "b_edit = 2"], [B, WELCOME, "a_edit = 1"]]) {
      await b.until(row(p));
      await b.ev(`[...document.querySelectorAll("#wssidebar .frow[data-sel]")].find((r) => r.dataset.path === ${J(p)})?.click()`);
      k.say(await b.until(cell(text), 30_000), `${p} opens in the other browser with its edit`);
    }
    k.say(J(await paths(A)) === J([SECOND, WELCOME]), `A lists both (${J(await listed(A))})`);
  },
  "edited before": async (k) => {
    const A = await k.browser("A"), B = await k.browser("B");
    await type(A, 0, "a = 1"); await type(B, 0, "b = 2");
    await sleep(1500);
    await k.on(A);
    await k.holds([WELCOME], "A's edited Welcome is uploaded");
    await k.on(B);
    await k.holds([SECOND, WELCOME], "two changed notebooks of one name both survive");
  },
  "edit taken back": async (k) => {
    const A = await k.browser("A");
    const was = await A.ev(`document.querySelectorAll("#cells .cell:not(.markdown) textarea")[0].value`);
    await type(A, 0, "a = 1"); await sleep(2500);
    await type(A, 0, was); await sleep(2500);
    await k.on(A);
    await k.holds([WELCOME], "its text as it was, but its history holds the edit: uploaded");
  },
  "typed in throughout": async (k, contents) => {
    // (real keys, one every 40 ms, from sync's button until notebooks' contents are switched on here, and some more: the
    //  cell takes them or, while the switch holds the notebook, doesn't; what it took stays)
    const A = await k.browser("A"), at = `(() => { const t = document.querySelectorAll("#cells .cell:not(.markdown) textarea")[0]; return { text: t.value, focus: document.activeElement === t, caret: t.selectionStart, ro: t.readOnly }; })()`;
    await A.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await type(A, 0, "# "); await sleep(1500);
    const pressed = await k.press(A), early = !(await A.ev("!!window.sagebrush.startAll"));
    await A.ev(`(() => { const t = document.querySelectorAll("#cells .cell:not(.markdown) textarea")[0]; t.focus(); t.setSelectionRange(2, 2); window.__took = ""; t.addEventListener("input", (e) => { if (e.isTrusted && e.data) window.__took += e.data; }); return 1; })()`);
    let typed = "", more = 25;
    for (const t = Date.now(); more && Date.now() - t < 40_000; await sleep(40)) {
      const c = "qwertyuiopasdfghjklzxcvbnm"[typed.length % 26], o = { key: c, code: "Key" + c.toUpperCase(), windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) };
      await A.send("Input.dispatchKeyEvent", { type: "keyDown", text: c, ...o }); await A.send("Input.dispatchKeyEvent", { type: "keyUp", ...o });
      typed += c;
      if (more < 25 || (await A.ev(contents ? "!!window.sagebrush.startAll" : synced))) more--;
    }
    const now = await A.ev(at), took = await A.ev("window.__took"), text = "# " + took;
    k.say(pressed && !more && took.length >= 25 && now.text === text && now.focus && now.caret === text.length && !now.ro, `every letter the cell took as sync is turned on, in order, the cursor where it was (${took.length} of ${typed.length} letters${early ? "" : ", it was on before the first"}; ${J(now)})`);
    await k.holds([WELCOME], "...and the notebook uploaded");
    await A.go();
    k.say(await A.until(cell(text)), "...and there when the page is loaded again");
  },
  "edited during": async (k) => {
    // (typed as sync is turned on: not saved yet when the first sync looks)
    const A = await k.browser("A");
    const pressed = await k.press(A, () => type(A, 0, "during = 1"));
    k.say(pressed && (await k.settled(A)), "sync on");
    await k.holds([WELCOME], "an edit typed as sync is turned on: uploaded");
    // (typed while the connection can't be made: the first sync looked before)
    const B = await k.browser("B");
    refused.add(B.session);
    await k.press(B);
    await sleep(2500);
    await type(B, 0, "during = 2");
    await sleep(2500);
    refused.delete(B.session);
    await k.holds([SECOND, WELCOME], "an edit made before the account is reached: uploaded");
  },
  "run": async (k) => {
    const A = await k.browser("A");
    await A.until(`document.querySelector("#runall") && !document.querySelector("#runall").disabled`);
    await A.ev(`document.querySelector("#runall").click()`);
    k.say(await A.until(`document.querySelector("#cells")?.textContent.includes("1606938044258990275541962092341162602522202993782792835301376")`, 60_000), "it ran");
    await sleep(2000);
    await k.on(A);
    await k.holds([WELCOME], "run, not edited: uploaded, as it has outputs");
  },
  "not as made": async (k) => {
    // (as an older Sagebrush made one, and one with a field a first visit never writes: nobody typed, but it can't be told)
    // (each changed with no page of it open, once the page's own first save is made and its version kept: the page
    // would write over the change, or keep its own copy)
    const first = `new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onupgradeneeded = () => r.transaction.abort(); r.onsuccess = () => { const tx = r.result.transaction(["notebooks", "pendingHistory"]); let a, b; tx.objectStore("notebooks").getAll().onsuccess = (e) => { a = e.target.result.some((n) => n.cells && n.rev >= 2); }; tx.objectStore("pendingHistory").count().onsuccess = (e) => { b = e.target.result === 0; }; tx.oncomplete = () => { r.result.close(); ok(a && b); }; }; })`;
    const leave = async (b) => { const saved = await b.until(first, 30_000); await b.send("Page.navigate", { url: b.origin + "/version.json" }); await b.until(`location.pathname === "/version.json" && document.readyState === "complete"`); return saved; };
    const change = (b, js) => b.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onupgradeneeded = () => r.transaction.abort(); r.onsuccess = () => { const tx = r.result.transaction("notebooks", "readwrite"), st = tx.objectStore("notebooks"), g = st.getAll(); g.onsuccess = () => { const x = g.result.find((n) => n.cells); ${js}; st.put(x); }; tx.oncomplete = () => { r.result.close(); ok(true); }; }; })`);
    const A = await k.browser("A"), B = await k.browser("B");
    k.say((await leave(A)) && (await leave(B)), "each page's own first save made, and its page left");
    await change(A, `x.cells[1].code = x.cells[1].code.replace("Big", "Large")`);
    await change(B, `x.metadata = { title: "mine" }`);
    await A.go(); await B.go();
    await k.on(A);
    await k.holds([WELCOME], "another welcome text: uploaded");
    await k.on(B);
    await k.holds([SECOND, WELCOME], "a field that isn't Sagebrush's: uploaded");
  },
  "Sage": async (k) => {
    const A = await k.browser("A", "sage");
    k.say(J(await paths(A)) === J(["/Sage.ipynb"]), `the first visit made Sage (${J(await listed(A))})`);
    await k.on(A);
    const B = await k.browser("B", "sage"); await k.on(B);
    await k.holds([], "two untouched Sage notebooks: neither is uploaded");
    await type(B, 0, "x = 7");
    await k.holds(["/Sage.ipynb"], "B edits it: it syncs");
  },
  "two tabs": async (k) => {
    const A = await k.browser("A");
    await k.on(A);
    await k.holds([], "kept back");
    const A2 = await A.newTab();
    await A2.go();
    // (with contents one tab writes a notebook at a time: the other tab, closed, hands it over)
    if (await A2.ev(`document.querySelector("#cells textarea").readOnly`)) { await A.send("Page.navigate", { url: "about:blank" }); await A2.until(`!document.querySelector("#cells textarea").readOnly`, 30_000); }
    k.say(await type(A2, 0, "tab = 2"), "typed in the other tab");
    await k.holds([WELCOME], "an edit in another tab: it syncs");
    await A2.stop();
  },
  "signed out": async (k, contents) => {
    const A = await k.browser("A");
    await k.on(A);
    await k.holds([], "kept back");
    await A.send("Network.clearBrowserCookies");
    await A.go();
    await type(A, 0, "out = 1");
    await sleep(2500);
    await k.holds([], "signed out, an edit stays here");
    await k.signIn(A); await A.go();
    await k.holds([WELCOME], "signed in again: the edit made meanwhile is found, and it syncs");
  },
  "another account": async (k) => {
    const A = await k.browser("A");
    await k.on(A);
    const other = k.account.replace(/^7e57/, "7e58");
    await A.send("Network.clearBrowserCookies");
    await k.signIn(A, other); await A.go();
    await k.press(A);
    await A.until(synced, 30_000);
    await sleep(2000);
    const two = [ref.accounts.get(k.account).ops.length, ref.accounts.get(other).ops.length];
    k.say(J(two) === "[0,0]", `still untouched, another account signed in: in neither (${J(two)})`);
    await type(A, 0, "other = 1");
    k.say(await until(async () => J((await held(other)).notebooks) === J([WELCOME])), `edited: in the account signed in (${J(await held(other))})`);
    await A.send("Network.clearBrowserCookies");
    await k.signIn(A); await A.go();
    await k.press(A);
    // (in its list: a notebook's contents don't always follow into a second account, this one's or any other's)
    k.say(await until(async () => J((await held(k.account)).notebooks) === J([WELCOME])), `and, back in the first one, there too, as any notebook made meanwhile (${J(await held(k.account))})`);
  },
  "imported beside, written over": async (k) => {
    const A = await k.browser("A");
    await k.on(A);
    const own = (await which(A))[WELCOME][0];
    // (File, Import of a file of its name: a notebook of its own, as ever)
    await A.ev(`(() => { const t = new DataTransfer(); t.items.add(new File([JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", language: "python" } }, cells: [{ id: "i1", cell_type: "code", source: "imported = 1", metadata: {}, outputs: [], execution_count: null }] })], "Welcome.ipynb")); const i = document.querySelector("#importinput"); i.files = t.files; i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    // (the list that was seen is kept: read once more, there may be none, while the browser reads one more change)
    let there;
    k.say(await until(async () => (there = (await held(k.account)).notebooks)?.length === 1), `a Welcome.ipynb imported: it is in the account, alone (${J(there)})`);
    const now = await which(A), theirs = there?.[0];
    k.say(Object.values(now).some(([r]) => r === own) && now[theirs] && now[theirs][0] !== own && Object.keys(now).length === 2, `the unchanged one still here, and not the one uploaded (${J(now)}, ${theirs})`);
    // (written over through the workspace, as an agent or a script does)
    const at = Object.keys(now).find((p) => now[p][0] === own);
    await A.ev(`window.sagebrush.workspace.write(${J(at)}, { mode: "python", name: "Welcome", cells: [{ id: "w1", code: "written = 1" }] }).then(() => 1)`);
    await k.holds([theirs, at].sort(), "the unchanged one written over: uploaded too");
  },
  "a version restored": async (k) => {
    const back = async (b) => {
      await b.ev(`(document.querySelector("#ttbtn").click(), 1)`);
      await b.until(`!document.querySelector("#timetravel").hidden && Number(document.querySelector("#ttslider").max) > 0`);
      await b.ev(`(() => { const s = document.querySelector("#ttslider"); s.value = "0"; s.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      return b.until(`(() => { const r = document.querySelector("#ttrevert"); if (r.disabled) return false; r.click(); return true; })()`);
    };
    const shows = (b, text) => b.until(`[...document.querySelectorAll("#cells .cell:not(.markdown) textarea")][0]?.value === ${J(text)}`);
    // (edited, then its first version restored, before sync: as made again, with a history)
    const A = await k.browser("A"), was = await A.ev(`document.querySelectorAll("#cells .cell:not(.markdown) textarea")[0].value`);
    await type(A, 0, "a = 1"); await sleep(2500);
    k.say((await back(A)) && (await shows(A, was)), "its first version restored, before sync");
    await sleep(2500);
    await k.on(A);
    await k.holds([WELCOME], "restored before sync: uploaded, as it was changed");
    // (and after)
    const B = await k.browser("B");
    await k.on(B);
    const own = Object.entries(await which(B)).find(([p]) => p === SECOND)?.[1][0];
    await type(B, 0, "b = 1");
    await k.holds([SECOND, WELCOME], "another, kept back, then edited: uploaded");
    await sleep(2500);
    k.say((await back(B)) && (await shows(B, was)), "its first version restored");
    await sleep(2500);
    await k.holds([SECOND, WELCOME], "restored after sync: both still in the account");
    k.say((await which(B))[SECOND]?.[0] === own, "and it is the same notebook here");
  },
  "synced in the clear before": async (k, contents) => {
    if (!contents) return;
    const OLD = "/Old.ipynb", A = await k.browser("A");
    await A.ev(`window.sagebrush.workspace.create(${J(OLD)}, { content: { mode: "python", cells: [{ id: "c1", code: "one = 1" }] } }).then(() => 1)`);
    const X = (await which(A))[OLD][0], docs = () => ref.accounts.get(k.account)?.docs, head = (id) => docs()?.get(id)?.head ?? 0, W = docOf(X);
    // (the page left first, its last save made)
    await sleep(1500);
    await A.send("Page.navigate", { url: A.origin + "/__earlier/" });
    k.say(await A.until(`!!window.earlier && earlier.on()`, 20_000), "(an earlier build's page)");
    await A.until(click("button", "Turn on sync…"), 20_000);
    const on = await A.until(`earlier.o.view().s.state === "synced"`, 30_000);
    await A.ev(`earlier.open(${J(X)})`);
    await until(() => head(X) >= 1);
    const saved = [await A.ev(`earlier.edit(${J(X)}, "two = 2")`), await A.ev(`earlier.edit(${J(X)}, "three = 3")`)];
    const clear = await until(() => head(X) >= 3);
    const text = JSON.stringify((docs()?.get(X)?.batches ?? []).map((b) => new TextDecoder().decode(b.body)));
    k.say(on && clear && J(saved) === "[true,true]" && text.includes("one = 1") && !docs().has(W), `(it synced the notebook in the clear: ${J({ on, saved, head: head(X) })})`);
    const h = head(X);
    await A.ev(`earlier.leave()`);
    await A.go();
    await k.on(A);
    const went = await until(() => head(W) > 0, 30_000);
    const line = `(document.querySelector("#wssidebar .fsync")?.textContent ?? "")`;
    k.say(went && (await A.until(synced, 30_000)) && !/can't sync/.test(await A.ev(line)) && head(X) === h && J([...docs().keys()].sort()) === J([X, W].sort()), `turned on in this build's page: it went as a new document, the old one as it was, and it says Synced (${J({ line: await A.ev(line), W: head(W), docs: [...(docs()?.keys() ?? [])] })})`);
    k.say(!JSON.stringify((docs()?.get(W)?.batches ?? []).map((b) => new TextDecoder().decode(b.body))).includes("one = 1"), "encrypted");
    const open = async (b, text) => { await b.until(row(OLD), 20_000); await b.ev(`[...document.querySelectorAll("#wssidebar .frow[data-sel]")].find((r) => r.dataset.path === ${J(OLD)})?.click()`); return b.until(cell(text), 30_000); };
    k.say(await open(A, "three = 3"), "it opens there with its text");
    const B = await k.browser("B");
    await k.on(B);
    k.say(await open(B, "three = 3"), `and in another browser (${J(await listed(B))})`);
    k.say((await type(B, 0, "four = 4")) && (await A.until(cell("four = 4"), 30_000)), "whose edit comes back to the first");
    // (deleted for good, which an encrypted account's server isn't told, while the other browser is away with an edit of its own)
    refused.add(B.session);
    for (const ws of sockets) if (ws.data.session === B.session) ws.close(1001, "away (a test)");
    await type(B, 0, "away = 5");
    await sleep(2500);
    for (const b of [A, B]) { await b.ev(`[...document.querySelectorAll("#wssidebar .frow[data-sel]")].find((r) => r.dataset.path === ${J(WELCOME)})?.click()`); await b.until(`!${cell("four = 4")} && !${cell("away = 5")}`, 20_000); }
    const ops = () => ref.accounts.get(k.account).ops.length, was = ops();
    await A.ev(`window.sagebrush.workspace.remove(${J(OLD)}).then(() => 1)`);
    await A.ev(`document.querySelector("#wssidebar .fh button[aria-label=More]").click()`);
    await A.until(click(".sbfmenu button", "Trash"), 5000);
    k.say(await A.until(click("button", "Empty Trash…"), 10_000), "(Trash emptied)");
    k.say((await until(() => ops() >= was + 2)) && (await k.settled(A)), "deleted for good in the first");
    refused.delete(B.session);
    await A.go(); await B.go();
    await B.until(`!${row(OLD)}`, 30_000);
    await sleep(4000);
    const kept = (b) => b.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-history"); r.onsuccess = () => { const db = r.result, g = db.transaction("history").objectStore("history").count(IDBKeyRange.bound([${J(X)}, ""], [${J(X + ":s\uffff")}, ""])); g.onsuccess = () => { db.close(); ok(g.result); }; }; })`);
    const at = async (b) => ({ listed: await paths(b), versions: await kept(b), line: await b.ev(line) });
    const [a, bb] = [await at(A), await at(B)];
    k.say([a, bb].every((x) => J(x.listed) === J([WELCOME]) && x.versions === 0 && /^Synced/.test(x.line) && !/can't sync/.test(x.line)), `and back, the other browser doesn't bring it back, in either (${J([a, bb])})`);
  },
};
const jobs = [];
for (const contents of [true, false]) for (const [name, run] of Object.entries(CASES)) if (!process.env.ONLY || process.env.ONLY.split("|").includes(name)) jobs.push(() => scenario(name, contents, run));
// (a few at a time: each has its own account and browsers)
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => { for (let j; (j = jobs.shift()); ) await j(); }));
if (!checks) check(false, "a case ran");
console.log(fails.length ? `FAIL ${fails.length} of ${checks} checks:\n  ${fails.join("\n  ")}` : `ok: a first visit's notebook and sync, ${checks} checks`);
await cleanup(fails.length ? 1 : 0);
