// ci: web-sync.2 order=91 runner=bun chrome
// A first visit's notebook (Welcome, or Sage) that nobody changed isn't uploaded when a browser turns sync on, and one a
// person did anything to is (#22823; web/workspace/sync-kept.ts), on the built site against core's reference server in
// this process.  Each case has an account of its own and new browsers (Chrome processes, each its own profile), which
// sign in and turn sync on in Files as a person does; what the account holds is read from the server's own log.  Every
// case runs twice: on the origin where notebooks' contents sync, and on one where only the list of them does.
//   bun web/build.ts, then CHROME=chromium bun web/workspace/test-sync-first-visit.mjs [ONLY="untouched|run"]
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { ReferenceServer, SESSION_COOKIE } from "../sync-protocol/reference-server.ts";
import { reduceAll } from "./sync-reduce.ts";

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

// ---- the server, and the front (a session's account socket refused while it is in `refused`)
const ref = new ReferenceServer();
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
    let f = normalize(join(DIST, decodeURIComponent(p)));
    if (!f.startsWith(DIST)) return new Response("no", { status: 403 });
    if (p.endsWith("/")) f = join(f, "index.html");
    if (!existsSync(f)) return new Response("not found", { status: 404 });
    return new Response(Bun.file(f), { headers: { "content-type": TYPES[extname(f)] ?? "application/octet-stream" } });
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
    try { this.ws?.close(); } catch {}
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
const paths = async (b) => (await listed(b)).map(([p]) => p).sort();
/** What the account holds: its notebooks by path (the server's log reduced), and how many notebooks' contents. */
const held = (account) => {
  const s = ref.accounts.get(account);
  const ix = reduceAll(s?.ops ?? []);
  return { notebooks: [...ix.byId.values()].filter((e) => e.kind === "notebook").map((e) => e.path).sort(), docs: s?.docs.size ?? 0 };
};
const until = async (f, ms = 20_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(150)) if (await f()) return true; return false; };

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
    async press(b) {
      await b.until(`!!document.querySelector("#wssidebar .fh button[aria-label=More]")`);
      await b.ev(`document.querySelector("#wssidebar .fh button[aria-label=More]").click()`);
      await b.until(click(".sbfmenu button", "Storage…"));
      return b.until(click("button", "Turn on sync…"), 20_000);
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
      const now = () => { const h = held(account); return J(h.notebooks) === J(want) && (!contents || h.docs === docs); };
      const ok = await until(now);
      await sleep(want.length ? 500 : 2500);
      return say(ok && now(), `${what} (${J(held(account))})`);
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
    // (edited after: it syncs with no reload, and the others keep theirs, apart)
    await type(A, 0, "a_edit = 1");
    await k.holds([WELCOME], "A edits it: it syncs, with no reload");
    for (const b of [B, C]) k.say((await b.until(`${row(WELCOME)} && ${row(SECOND)}`)) && J(await paths(b)) === J([SECOND, WELCOME]), `another browser: A's listed at its name, its own beside it (${J(await listed(b))})`);
    await sleep(1500);
    k.say((await listed(B)).every(([, m]) => m !== "missing") && !(await B.ev(cell("a_edit = 1"))) && (await B.ev(`document.querySelectorAll("#cells .cell").length`)) === 5, `B's own is still the one shown, no row missing (${J(await listed(B))})`);
    await k.settled(B); await B.go();
    k.say((await k.settled(B)) && J(await paths(B)) === J([SECOND, WELCOME]), `B reloaded: the same two (${J(await listed(B))})`);
    await k.holds([WELCOME], "the account still has A's alone");
    await type(B, 0, "b_edit = 2");
    await k.holds([SECOND, WELCOME], "B edits its own too: both survive");
    k.say((await C.until(row("/Welcome (3).ipynb"))) && J(await paths(C)) === J([SECOND, "/Welcome (3).ipynb", WELCOME]), `C lists both, its own unchanged one beside them (${J(await listed(C))})`);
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
  "edited during": async (k) => {
    // (typed as sync is turned on: not saved yet when the first sync looks)
    const A = await k.browser("A");
    const pressed = await k.press(A);
    await type(A, 0, "during = 1");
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
    const change = (b, js) => b.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const tx = r.result.transaction("notebooks", "readwrite"), st = tx.objectStore("notebooks"), g = st.getAll(); g.onsuccess = () => { const x = g.result.find((n) => n.cells); ${js}; st.put(x); }; tx.oncomplete = () => { r.result.close(); ok(true); }; }; })`);
    const A = await k.browser("A"), B = await k.browser("B");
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
    k.say(held(other).notebooks.length === 0 && held(k.account).notebooks.length === 0, `still untouched, another account signed in: in neither (${J([held(k.account), held(other)])})`);
    await type(A, 0, "other = 1");
    k.say(await until(() => J(held(other).notebooks) === J([WELCOME])), `edited: in the account signed in (${J(held(other))})`);
    await A.send("Network.clearBrowserCookies");
    await k.signIn(A); await A.go();
    await k.press(A);
    // (in its list: a notebook's contents don't always follow into a second account, this one's or any other's)
    k.say(await until(() => J(held(k.account).notebooks) === J([WELCOME])), `and, back in the first one, there too, as any notebook made meanwhile (${J(held(k.account))})`);
  },
  "renamed, removed": async (k) => {
    const A = await k.browser("A"), B = await k.browser("B");
    await k.on(A); await k.on(B);
    await A.ev(`window.sagebrush.workspace.rename("/Welcome.ipynb", "/Mine.ipynb").then(() => 1)`);
    await k.holds(["/Mine.ipynb"], "renamed: it syncs under its new name");
    await B.ev(`window.sagebrush.workspace.remove("/Welcome.ipynb").then(() => 1)`);
    await k.holds(["/Mine.ipynb", "/Trash/Welcome.ipynb"], "put in Trash: the account has it in Trash, as any other");
  },
};
const jobs = [];
for (const contents of [true, false]) for (const [name, run] of Object.entries(CASES)) if (!process.env.ONLY || process.env.ONLY.split("|").includes(name)) jobs.push(() => scenario(name, contents, run));
// (a few at a time: each has its own account and browsers)
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => { for (let j; (j = jobs.shift()); ) await j(); }));
if (!checks) check(false, "a case ran");
console.log(fails.length ? `FAIL ${fails.length} of ${checks} checks:\n  ${fails.join("\n  ")}` : `ok: a first visit's notebook and sync, ${checks} checks`);
await cleanup(fails.length ? 1 : 0);
