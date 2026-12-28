// ci: web-runner-sync.1 order=10 runner=bun chrome env=DOC_SYNC_PART=1
// ci: web-runner-sync.1 order=11 runner=bun chrome env=DOC_SYNC_PART=2
// Sync 2c-3 (notebooks' contents on the wire) in headless Chromium: two devices of one account, each its own browser
// context (its own IndexedDB and Web Locks), against core's reference server (web/sync-protocol/reference-server.ts)
// behind a small front here.  The front serves the page, carries each device's account socket to the server with
// that device's session (the session cookie is __Host-, which a page on http://127.0.0.1 can't hold), and can rewrite
// what the server sends one device (a chain, an owner, a snapshot), as a broken server would.  The cases are below:
// each drives the two devices (test-doc-sync.page.js) and checks the server and both devices.
//   CHROME=chromium bun web/workspace/test-doc-sync.mjs      (every case; DOC_SYNC_PART=1 or 2 for one half)
// SERVER=cloud runs the same cases against cloud's server (what DEV answers), started by the cloud checkout's own
// entry for this test (beside its harness, run under cloud's with-core.sh), which gives this module startCloud
// before loading it: core imports no server code.  The server-side figures only the
// reference server keeps (a document's claimed clients) are then not checked.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ReferenceServer, SESSION_COOKIE } from "../sync-protocol/reference-server.ts";
import { accountHash } from "../sync-protocol/protocol.ts";
import { batchHash, chainNext, chainSeed, hex as hexOf } from "../sync-protocol/doc-protocol.ts";
import { devtoolsPort } from "../test-port.mjs";
import { emit, guardConsole, pairCheck } from "./doc-sync-diag.mjs";
// (before anything that can print: every in-process console call from here on is scrubbed (doc-sync-diag.mjs
// prints through its own printers, saved when it loaded, so this never loops back))
guardConsole();

const here = dirname(fileURLToPath(import.meta.url));
const J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (ok, what) => results.push([!!ok, what]);
let code = 1;

// ---- the page: one bundle (the workspace, the journal, the history, doc-sync, the protocol), the device module
const site = mkdtempSync(join(tmpdir(), "sb-ds-site-")), src = mkdtempSync(join(tmpdir(), "sb-ds-src-"));
writeFileSync(join(src, "entry.js"), [
  `export * as W from ${J(join(here, "index.ts"))};`,
  `export * as N from ${J(join(here, "../notebook/journal.js"))};`,
  `export * as H from ${J(join(here, "../notebook/history.js"))};`,
  `export * as DS from ${J(join(here, "doc-sync.ts"))};`,
  `export * as P from ${J(join(here, "../sync-protocol/protocol.ts"))};`,
  `export * as NB from ${J(join(here, "../notebook/notebook.js"))};`,
  `export * as ST from ${J(join(here, "../notebook/stores.js"))};`,
  `export * as E from ${J(join(here, "e2e/index.ts"))};`,
  `export * as DK from ${J(join(here, "doc-keys.ts"))};`,
  `export * as MO from ${J(join(here, "my-files-other.ts"))};`,
].join("\n"));
const b = await Bun.build({ entrypoints: [join(src, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
rmSync(src, { recursive: true, force: true });
if (!b.success) { emit.buildFail(b.logs); process.exit(1); }
copyFileSync(join(here, "test-doc-sync.page.js"), join(site, "device.js"));
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>doc sync test</title><script type="module" src="./device.js"></script>`);

// ---- the server, and the front
const CLOUD = process.env.SERVER === "cloud";
// (DOC_SYNC_PART=1 runs cases R and 1 to 12h, DOC_SYNC_PART=2 cases 13, X, 14, E, K and C, each part with its own
// server, front, Chrome and devices, so CI runs the two at once; unset, every case runs, in order)
const PART_RAW = process.env.DOC_SYNC_PART ?? "";
if (!["", "1", "2"].includes(PART_RAW)) throw new Error(`DOC_SYNC_PART is 1 or 2 (or unset), not ${JSON.stringify(PART_RAW)}`);
const PART = Number(PART_RAW);
// (everything this run prints is emitted by ./doc-sync-diag.mjs: structured lines from allow-listed fields,
// any dynamic text only through its scrub(); this file has no console call of its own, no stream of this process is
// wrapped, and any in-process console call (the reference server's, the cloud harness's) is scrubbed (guardConsole,
// above); the runner pipes this process's stdout and stderr through doc-sync-diag.mjs --filter as well)
// (the front's sync requests and sockets: numbered; the open ones, for a stopped case)
let proxyN = 0, sockN = 0;
const proxyOpen = new Map(), sockOpen = new Set();
// (user-service cause pinning: with FUDBUS_AT, the VM runner's census script, run here at the
// browser's seams and at every case, its lines in this run's output; a failure is its own line, which the judge fails)
const SUITE = CLOUD ? "cloud" : "ref";
const censusAt = (name) => {
  if (!process.env.FUDBUS_AT) return;
  const r = Bun.spawnSync(["bash", process.env.FUDBUS_AT, `${SUITE}:${name}`], { stdout: "inherit", stderr: "inherit" });
  if (r.exitCode !== 0) emit.census(`${SUITE}:${name}`, r.exitCode);
};
const ACCOUNT = "d5d5d5d5-0000-4d5d-8d5d-d5d5d5d5d5d5";
let ref = null, cloud = null;
if (CLOUD) {
  // (the cloud checkout's entry gives startCloud as globalThis.__docSyncCloud before it loads this module; without
  // it (this module run directly) the run stops, as without the harness)
  const startCloud = globalThis.__docSyncCloud?.startCloud;
  if (typeof startCloud !== "function") {
    emit.harnessFail(new Error("no startCloud given: run SERVER=cloud through the cloud checkout's entry"));
    process.exit(1);
  }
  cloud = await startCloud({ accounts: [ACCOUNT] });
} else ref = new ReferenceServer();
// (each device's session, as its Cookie header's name=value)
const signIn = async () => (CLOUD ? await cloud.signIn(ACCOUNT) : `${SESSION_COOKIE}=${ref.signIn(ACCOUNT)}`);
const sessions = { A: await signIn(), B: await signIn(), C: await signIn(), D: await signIn(), E: await signIn(), F: await signIn(), G: await signIn(), H: await signIn(), I: await signIn(), J: await signIn(), L: await signIn(), N: await signIn(), P: await signIn(), R2: await signIn(), Q: await signIn(), S: await signIn() };
// (sync on for the account, as its first device's enable does: off, the server refuses every hello `readonly`)
const enabled = await (CLOUD ? cloud.enable(sessions.A) : ref.fetch(new Request("http://ref/api/sync/v1/enable", { method: "POST", headers: { cookie: sessions.A } }))).then((r) => r.json());
if (enabled.state !== "active") { emit.enableFail(enabled); process.exit(1); }
// (what the front does to the next `batches` sent to a device: rewrite its chain, its owner, or add a snapshot)
const tamper = { A: null, B: null };
// (case K's declaration store: the sealed index's document key declarations as one fixture every device shares, in
// the order declared; a declaration for a document and epoch that already has one answers that one, as the index
// settles a race)
const decls = [];
const declAnswer = (q) => {
  if (q.op === "current") return decls.findLast((d) => d.document === q.doc) ?? null;
  if (q.op === "exact") return decls.find((d) => d.document === q.doc && d.cekId === q.cekId && d.keyEpoch === q.keyEpoch) ?? null;
  if (q.op === "declare") return decls.find((d) => d.document === q.d.document && d.keyEpoch === q.d.keyEpoch) ?? (decls.push(q.d), q.d);
  return null;
};
// (the next request of a kind answered with a refusal instead: the request still goes to the server, which does what
// it does with it, and only its answer is replaced, as a lost answer and a refusal would look; on either server)
const fakes = { batch: [] };
const fake = (t, f) => fakes[t].push(f);
// (case 14 under cloud: the front's relays.  relayVerbatim is the relay as it was before the rebuild, the
// upstream Response returned as is (its transport headers too); it is kept ONLY behind /relay-old/, for the relay
// control (case R).  Every other answer is rebuilt from its bytes with allow-listed headers, on either server; HEAD
// and the bodyless statuses get no body.  WebSocket upgrades never reach here (/api/sync/v1/account is upgraded above))
const relayVerbatim = (r) => r;
const RELAY_HEADERS = ["content-type", "cache-control", "retry-after"];
const NOBODY = new Set([204, 205, 304]);
async function relayRebuilt(r, method) {
  const bytes = method === "HEAD" || NOBODY.has(r.status) ? null : new Uint8Array(await r.arrayBuffer());
  const h = new Headers();
  for (const k of RELAY_HEADERS) { const v = r.headers.get(k); if (v !== null) h.set(k, v); }
  for (const [k, v] of r.headers) if (/^x-sync-/.test(k)) h.set(k, v);
  return { res: new Response(bytes, { status: r.status, statusText: r.statusText, headers: h }), bytes };
}
// (an answer's transport headers, as doc-sync-diag.mjs prints them)
const transport = (h) => ({ te: h.get("transfer-encoding"), ce: h.get("content-encoding"), mfce: h.get("mf-content-encoding"), cl: h.get("content-length") });
const sha256hex = async (b) => Buffer.from(await crypto.subtle.digest("SHA-256", b)).toString("hex");
// (what case R checks, by traced call: the front's records (up: every upstream status and headers of the call, with its
// route, as a list (a duplicate is seen, not overwritten);
// relay: its byte receipt) and the browser's (net: the response's headers, its completion, its failure and code))
const rec = { up: new Map(), relay: new Map(), net: new Map() };
const netOf = (call) => { if (!rec.net.has(call)) rec.net.set(call, {}); return rec.net.get(call); };
// (the old route's byte receipt: from a clone, read in the background and bounded at 10 s, so the Response returned
// verbatim is neither consumed nor delayed)
function receiptOf(call, route, c) {
  let timer;
  const read = c.arrayBuffer();
  read.catch(() => {});
  const late = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error("timeout"), { name: "TimeoutError" })), 10_000); });
  Promise.race([read, late]).then(async (b) => {
    const r = { n: b.byteLength, sha: await sha256hex(b) };
    rec.relay.set(call, r);
    emit.relay(call, route, r.n, r.sha);
  }, (e) => { rec.relay.set(call, { failed: String(e?.name) }); emit.relayFail(call, route, e?.name); }).finally(() => clearTimeout(timer));
}
// (a socket to cloud's server, as the reference server's connect gives one: send, close, onmessage, onclose)
const cloudSocket = (cookie) => new Promise((ok) => {
  const w = new WebSocket(cloud.url.replace(/^http/, "ws") + "/api/sync/v1/account", { headers: { cookie, origin: cloud.url } });
  const s = { send: (m) => w.send(m), close: () => w.close(), onmessage: null, onclose: null };
  w.onmessage = (e) => s.onmessage?.(String(e.data));
  w.onclose = (e) => s.onclose?.(e.code);
  w.onopen = () => ok(s);
  w.onerror = () => ok({});
});
const front = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(req, server) {
    const u = new URL(req.url);
    // (a socket without `dev` is device D's: case 14's pages, whose real SyncClients open it as a page does)
    if (u.pathname === "/api/sync/v1/account") return server.upgrade(req, { data: { dev: u.searchParams.get("dev") ?? "D" } }) ? undefined : new Response("no", { status: 400 });
    // (case 14's real owners and Sync panel: the session's account, and the sync API with device D's session, as the
    // site serves them on its own origin)
    if (u.pathname === "/api/share/me") return Response.json({ account_id: ACCOUNT });
    if (u.pathname === "/test/decl" && req.method === "POST") return Response.json(declAnswer(await req.json()));
    // (the relay control's two routes to the real server's status, differing only in the relay (case R))
    const relayRoute = /^\/relay-(old|new)(\/api\/sync\/v1\/status)$/.exec(u.pathname);
    if (u.pathname.startsWith("/api/sync/") || relayRoute) {
      const route = relayRoute ? relayRoute[1] : "plain", path = relayRoute ? relayRoute[2] : u.pathname;
      // (a traced call's id (the page's tracing fetch sends it); it is never passed on to the server)
      const call = req.headers.get("x-test-call");
      // (logged as it starts, and as its answer's status arrives or it throws, with the time taken: the method, the
      // path's safe characters, the status or the error's name; a start without an end is a request still waiting)
      const k = ++proxyN, t = Date.now();
      proxyOpen.set(k, { method: req.method, path, t });
      emit.syncStart(k, req.method, path);
      try {
        const h = new Headers({ cookie: sessions.D, ...(CLOUD ? { origin: cloud.url } : {}) });
        for (const k of ["content-type", "x-sync-account", "x-sync-generation", "x-sb-ct-sha256"]) { const v = req.headers.get(k); if (v) h.set(k, v); }
        const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
        const r = await (CLOUD ? fetch(cloud.url + path + u.search, { method: req.method, headers: h, body }) : ref.fetch(new Request("http://ref" + path + u.search, { method: req.method, headers: h, body })));
        emit.syncEnd(k, req.method, path, r.status, Date.now() - t);
        // (a traced call's upstream status and transport headers, before any relay; then its relay and receipt)
        if (call) { if (!rec.up.has(call)) rec.up.set(call, []); rec.up.get(call).push({ route, status: r.status, h: transport(r.headers) }); emit.upHdrs(call, route, r.status, transport(r.headers)); }
        if (route === "old") {
          if (call) receiptOf(call, route, r.clone());
          return relayVerbatim(r);
        }
        const { res, bytes } = await relayRebuilt(r, req.method);
        if (call && bytes) { const rr = { n: bytes.byteLength, sha: await sha256hex(bytes) }; rec.relay.set(call, rr); emit.relay(call, route, rr.n, rr.sha); }
        return res;
      } catch (e) {
        emit.syncError(k, req.method, path, e?.name, Date.now() - t);
        throw e;
      } finally {
        proxyOpen.delete(k);
      }
    }
    const f = { "/": "index.html", "/all.js": "all.js", "/device.js": "device.js" }[u.pathname];
    if (!f) return new Response("not found", { status: 404 });
    return new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".js") ? "text/javascript" : "text/html" } });
  },
  websocket: {
    async open(ws) {
      const k = (ws.data.k = ++sockN), t = Date.now();
      sockOpen.add(k);
      emit.sockOpen(k, ws.data.dev);
      const s = CLOUD ? await cloudSocket(sessions[ws.data.dev]) : await ref.connect(sessions[ws.data.dev]);
      if (!s.send) { emit.sockNoUp(k, Date.now() - t); return ws.close(4401, "no session"); }
      emit.sockUp(k, Date.now() - t);
      ws.data.s = s;
      s.onmessage = (text) => {
        const t = tamper[ws.data.dev];
        const m = JSON.parse(text), f = Number.isSafeInteger(m.req) ? ws.data.faked?.[m.req] : undefined;
        if (f) {
          delete ws.data.faked[m.req];
          text = J({ t: "error", req: m.req, code: f.error.code, detail: { message: "faked", ...f.error.detail } });
        } else if (t) {
          if (m.t === "batches" && m.items?.length) {
            tamper[ws.data.dev] = null;
            if (t === "chain") m.items[0].chain = "0".repeat(64);
            if (t === "owner") m.owner = "f".repeat(64);
            if (t === "snapshot") m.snapshot = { at_seq: 1, sha256: "0".repeat(64) };
            // (case C: the page served without its first batch, its chain values as stored)
            if (t === "drop-first") m.items.shift();
            // (case E: a sealed page edited: a byte of the LAST batch's body flipped (in its tag), or the FIRST slice's key
            // generation id changed from k-1 to k-2 (its third byte), another generation the device lists)
            if (t === "slice-last" || t === "prefix-gen") {
              const it = t === "slice-last" ? m.items[m.items.length - 1] : m.items[0];
              const body = Buffer.from(it.body, "base64");
              if (t === "slice-last") body[body.length - 3] ^= 1; else body[1 + 4 + 2] = 0x32;
              it.body = body.toString("base64");
              // (and the page's chain made again from the edited batch on, as a server that edits what it sends would:
              // so the edit is caught by the slice not opening, not by the chain; the reference server's stored chain
              // gives the link before the page)
              for (let i = m.items.indexOf(it); i < m.items.length; i++) {
                const b = m.items[i], before = i > 0 ? null : ref.controls.doc(ACCOUNT, m.doc)?.batches.find((x) => x.seq === b.seq - 1);
                const prev = i > 0 ? Buffer.from(m.items[i - 1].chain, "hex") : before ? Buffer.from(before.chain, "hex") : chainSeed(m.owner, m.doc, 1);
                b.chain = hexOf(chainNext(prev, { seq: b.seq, recv: b.recv, epoch: 1, author: String(b.author), writer: String(b.writer), hb: batchHash(J(b.patches), Buffer.from(b.body, "base64")) }));
              }
            }
            text = J(m);
          }
        }
        try { ws.send(text); } catch {}
      };
      s.onclose = (c) => { emit.sockServerClosed(k, c); try { ws.close(c); } catch {} };
      for (const m of ws.data.queue ?? []) s.send(m);
    },
    message(ws, m) {
      const text = String(m);
      try {
        const x = JSON.parse(text);
        if (fakes[x.t]?.length && Number.isSafeInteger(x.req)) (ws.data.faked ??= {})[x.req] = fakes[x.t].shift();
      } catch {}
      if (ws.data.s) ws.data.s.send(text); else (ws.data.queue ??= []).push(text);
    },
    close(ws, code) { if (sockOpen.delete(ws.data.k)) emit.sockClosed(ws.data.k, code); ws.data.s?.close(); },
  },
});

// (a document's head on cloud's server, read as another device would: a socket of A's session over the real port
// (Bun's own WebSocket: the harness's Node-side socket needs ws's 'upgrade' event, which Bun doesn't have), hello,
// then a pull; null after 10 s)
async function cloudHead(id) {
  const owner = await accountHash(ACCOUNT);
  return new Promise((ok) => {
    const w = new WebSocket(cloud.url.replace(/^http/, "ws") + "/api/sync/v1/account", { headers: { cookie: sessions.A, origin: cloud.url } });
    const done = (v) => { clearTimeout(t); try { w.close(); } catch {} ok(v); };
    const t = setTimeout(() => done(null), 10_000);
    w.onopen = () => w.send(J({ t: "hello", v: 3, device: "probe-node-0000", name: "probe", index_after: 0 }));
    w.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.t === "welcome") w.send(J({ t: "pull", req: 1, owner, doc: id, epoch: 1, after: 0, limit: 1 }));
      else if (m.req === 1) done(m.t === "batches" ? { head: m.head?.seq } : null);
    };
    w.onerror = () => done(null);
  });
}

// ---- Chromium: one browser, a context per device
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-ds-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
const errors = [];
// (the pages' own console warnings and errors and the browser's log entries for them, by the page's label, kept
// here (the last 200) and printed only through emit.text)
const labels = new Map(), pageConsole = [];
// (the traced requests in flight, by "<sessionId>:<requestId>": their page, call and route)
const netReq = new Map();
const noteConsole = (s) => { pageConsole.push(String(s).slice(0, 2000)); if (pageConsole.length > 200) pageConsole.shift(); };
// (its own deadline: a hang anywhere ends the run here, the browser killed, saying where it was.  Sized from CI's
// timings: the cases before 14 take about 395 s and case 14 about 38 s; so the cases before it with a quarter more,
// case 14's own budget and the margin, rounded up)
const DEADLINE_MS = Number(process.env.DEADLINE_MS) || 660_000;
/** Case 14's own budget: a fixed one (about three times what it takes), not what the cases before it left over. */
const CASE14_MS = 120_000;
let step = "start";
const t0 = Date.now();
const progress = (what) => { step = what; emit.step((Date.now() - t0) / 1000, what); if (/^case \d+$/.test(what)) censusAt(what.replace(" ", "-")); };
const deadline = setTimeout(() => {
  emit.deadline(step, errors);
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); rmSync(site, { recursive: true, force: true }); } catch {}
  process.exit(2);
}, DEADLINE_MS);
try {
  if (!port) port = await devtoolsPort(profile);
  let version;
  for (let i = 0; i < 300; i++) { try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(100); } }
  censusAt("browser-up");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.error ? { error: m.error } : m.result); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? J(m.params.exceptionDetails));
    if (m.method === "Runtime.consoleAPICalled" && labels.has(m.sessionId) && (m.params.type === "warning" || m.params.type === "error"))
      noteConsole(`${labels.get(m.sessionId)} console.${m.params.type}: ` + (m.params.args ?? []).map((a) => a.value ?? a.description ?? a.type).join(" "));
    if (m.method === "Log.entryAdded" && labels.has(m.sessionId) && (m.params.entry?.level === "warning" || m.params.entry?.level === "error"))
      noteConsole(`${labels.get(m.sessionId)} log.${m.params.entry.level}: ${m.params.entry.text}${m.params.entry.url ? " (" + m.params.entry.url + ")" : ""}`);
    // (a traced request's network events (Network.enable on the pages made by pageIn), by session and requestId:
    // requestWillBeSent maps it to its page, its call (its x-test-call header) and its route (plain, old, new); its
    // response's headers, its completion or its failure (loadingFailed has no URL: hence the map) are then printed
    // and recorded by call; the entry is retired when it finishes or fails)
    if (m.method === "Network.requestWillBeSent" && labels.has(m.sessionId)) {
      let p = "";
      try { p = new URL(m.params.request?.url).pathname; } catch {}
      const rm = /^\/(?:relay-(old|new)\/)?api\/(?:sync\/|share\/me$)/.exec(p);
      const hh = Object.fromEntries(Object.entries(m.params.request?.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      if (rm && hh["x-test-call"]) netReq.set(`${m.sessionId}:${m.params.requestId}`, { page: labels.get(m.sessionId), call: hh["x-test-call"], route: rm[1] ?? "plain" });
    }
    const nk = `${m.sessionId}:${m.params?.requestId}`, ne = netReq.get(nk);
    if (ne && m.method === "Network.responseReceived") {
      const hh = Object.fromEntries(Object.entries(m.params.response?.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      const h = { te: hh["transfer-encoding"], ce: hh["content-encoding"], mfce: hh["mf-content-encoding"], cl: hh["content-length"] };
      netOf(ne.call).resp = { status: m.params.response?.status, h };
      emit.netResp(ne.page, ne.call, ne.route, m.params.response?.status, h);
    }
    if (ne && m.method === "Network.loadingFinished") { netOf(ne.call).done = true; emit.netDone(ne.page, ne.call, ne.route); netReq.delete(nk); }
    if (ne && m.method === "Network.loadingFailed") { netOf(ne.call).fail = String(m.params.errorText ?? ""); emit.netFail(ne.page, ne.call, ne.route, m.params.errorText); netReq.delete(nk); }
  };
  const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  // (a device: a browser context of its own, a page in it, its session for evaluating there)
  async function device(dev) {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Runtime.enable", {}, sessionId);
    await send("Page.navigate", { url: `http://127.0.0.1:${front.port}/` }, sessionId);
    const ev = async (expression) => {
      const r = await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId), sleep(45_000).then(() => ({ error: `timed out: ${expression.slice(0, 80)}` }))]);
      if (r?.exceptionDetails || r?.error) throw new Error(`${dev}: ` + J(r.exceptionDetails ?? r.error).slice(0, 600));
      return r.result?.value;
    };
    for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
    await ev(`T.init(${J(dev)})`);
    // (`input`: text typed as a person types it, into the focused element: real input, CDP Input.insertText)
    return { dev, ev, input: (text) => send("Input.insertText", { text }, sessionId), call: (f, ...args) => { progress(`${dev}.${f}`); return ev(`T.${f}(${args.map((a) => J(a)).join(", ")})`); } };
  }
  progress("devices");
  const A = await device("A"), B = await device("B");
  const both = async (f, ...args) => Promise.all([A.call(f, ...args), B.call(f, ...args)]);
  const settle = async () => { for (let i = 0; i < 3; i++) await both("idle"); };
  await A.call("connect", "A", ACCOUNT);
  await B.call("connect", "B", ACCOUNT);

  // (a page of its own in a browser context, for case R (its own context) and case 13 (cctx): declared before both
  // parts, as each calls it)
  const { browserContextId: cctx } = await send("Target.createBrowserContext");
  async function pageIn(label, ctx = cctx) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId: ctx });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    labels.set(sessionId, label);
    await send("Runtime.enable", {}, sessionId);
    await send("Log.enable", {}, sessionId);
    // (the page's network events, for its traced requests (the CDP handler above))
    await send("Network.enable", {}, sessionId);
    await send("Page.navigate", { url: `http://127.0.0.1:${front.port}/` }, sessionId);
    const ev = async (expression) => {
      const r = await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId), sleep(45_000).then(() => ({ error: `timed out: ${expression.slice(0, 80)}` }))]);
      if (r?.exceptionDetails || r?.error) throw new Error(`${label}: ` + J(r.exceptionDetails ?? r.error).slice(0, 600));
      return r.result?.value;
    };
    for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
    // (the page's label, for its tracing fetch's call ids)
    await ev(`T.pageLabel = ${J(label)}`);
    return { targetId, ev, call: (f, ...args) => { progress(`${label}.${f}`); return ev(`T.${f}(${args.map((a) => J(a)).join(", ")})`); } };
  }
  if (PART !== 2) { // (part 1: cases R and 1 to 12h; not re-indented, so the cases keep their lines)
  progress("case R");
  // R. (case 14 under cloud) The relay control: the real server's status, through this front's two relays,
  // fetched by a real page in a context of its own with its tracing fetch, in three old/new pairs: /relay-old/
  // (the relay as it was before the rebuild: the upstream Response as is), then /relay-new/ (the rebuilt relay every other
  // answer now gets), three times.  Under cloud the old relay must fail as case 14 did before the rebuild (the upstream's 200 at the front, then a named
  // net:: failure in the browser, at the fetch or the body read: the stage is recorded) and the new one load the bytes
  // the front relayed; under the reference server (no transport headers) both load.  Exactly 4 checks on either
  // server (the judge compares the servers' counts); a mechanism that doesn't reproduce fails R1
  {
    const before = results.length;
    const named = (c) => /^net::ERR_[A-Z0-9_]{2,200}$/.test(String(c ?? ""));
    try {
      const { browserContextId: rctx } = await send("Target.createBrowserContext");
      // (pageIn, declared above both parts; its default context, case 13's, isn't used here)
      const Rp = await pageIn("R", rctx);
      // (the pairs, k = 1..3, each the k-th old call then the k-th new one, one after the other)
      const oldCalls = [], newCalls = [];
      for (let k = 0; k < 3; k++) {
        oldCalls.push(...(await Rp.call("relayProbe", "/relay-old/api/sync/v1/status", 1)));
        newCalls.push(...(await Rp.call("relayProbe", "/relay-new/api/sync/v1/status", 1)));
      }
      const calls = [...oldCalls, ...newCalls];
      // (the old route's background receipts and the last network events: at most 12 s, their 10 s bound and a margin)
      for (const end = Date.now() + 12_000; Date.now() < end && !calls.every((c) => rec.relay.has(c) && (rec.net.get(c)?.done || rec.net.get(c)?.fail !== undefined)); ) await sleep(100);
      const tr = (await Rp.ev("T.traceDump()")) ?? [];
      for (const x of tr) if (x.kind) emit.stage(x.call, x.kind, x.detail); else emit.pageBytes(x.call, x.bytes, x.sha);
      const stages = (c) => tr.filter((x) => x.call === c && x.kind).map((x) => x.kind);
      const pageRec = (c) => tr.find((x) => x.call === c && x.sha);
      // (a call's one upstream receipt, of its route; none if it has none, more than one or another route's)
      const one = (c, route) => { const a = rec.up.get(c) ?? []; return a.length === 1 && a[0].route === route ? a[0] : undefined; };
      const up = (c) => one(c, "old");
      const said = (cs) => J(cs.map((c) => ({ c, up: (rec.up.get(c) ?? []).map((x) => x.status), fail: rec.net.get(c)?.fail ?? null, done: !!rec.net.get(c)?.done, stages: stages(c) }))).slice(0, 900);
      if (CLOUD) check(oldCalls.length === 3 && oldCalls.every((c) => up(c)?.status === 200 && rec.relay.get(c)?.sha && named(rec.net.get(c)?.fail) && !rec.net.get(c)?.done && (stages(c).includes("fetch-rejected") || stages(c).includes("body-read-failed"))),
        "R1: cloud, the old relay (the upstream Response as is): each call's upstream 200 at the front and the front's receipt, then a named net:: failure in the browser, at the fetch or the body read: " + said(oldCalls));
      else check(oldCalls.length === 3 && oldCalls.every((c) => up(c)?.status === 200 && rec.net.get(c)?.done && stages(c).includes("parsed")),
        "R1: reference, the old relay loads (the reference server sends no transport headers): " + said(oldCalls));
      check(newCalls.length === 3 && newCalls.every((c) => rec.net.get(c)?.done && stages(c).includes("parsed") && tr.some((x) => x.call === c && x.kind === "fetched" && x.detail === 200)),
        "R2: the new relay (rebuilt, allow-listed headers): each call loads, 200, parsed: " + said(newCalls));
      check(newCalls.every((c) => { const p = pageRec(c), f = rec.relay.get(c); return !!p && !!f && p.bytes === f.n && p.sha === f.sha; }),
        "R3: the new relay: each call's bytes in the page (length and sha256) are the bytes the front relayed: " + J(newCalls.map((c) => ({ c, page: pageRec(c)?.bytes ?? null, front: rec.relay.get(c)?.n ?? null, same: pageRec(c)?.sha === rec.relay.get(c)?.sha }))));
      // (R4 is the matched-pairs rule (doc-sync-diag.mjs's pairCheck, its controls in the diag step): each
      // k-th old and new call, exactly one upstream receipt each, of its route, 200, the same transport tuple without an
      // unknown variant, the same bytes; under cloud that tuple carries a transport header, under the reference none)
      const member = (c) => ({ ups: rec.up.get(c) ?? [], relay: rec.relay.get(c) });
      const pairs = oldCalls.map((c, k) => ({ old: member(c), new: member(newCalls[k]) }));
      const R4 = pairCheck(oldCalls.length === newCalls.length ? pairs : [], CLOUD, 3);
      check(R4.ok, `R4: ${CLOUD ? "cloud" : "reference"}, each old/new pair's upstream answers matched (one receipt each, 200, the same transport tuple and bytes; ${CLOUD ? "carrying" : "without"} a transport header): ` + R4.words.join("; "));
    } catch (e) {
      check(false, "R: the case stopped: " + String(e?.message ?? e).slice(0, 300));
    }
    // (exactly 4 checks on either server, whatever happened)
    while (results.length < before + 4) check(false, "R: not reached");
  }

  progress("case 1");
  // 1. A new notebook on A reaches B: claimed first, its root sent with kind and owner, pulled by B (changed), and B's
  // record made from the history's head
  const N1 = "11111111-2222-4333-8444-555555555555";
  await A.call("open", N1, [["a", "A1"], ["b", "B1"]]);
  await A.call("kick", N1);
  await settle();
  const sd = CLOUD ? await cloudHead(N1) : ref.controls.doc(ACCOUNT, N1), clients = CLOUD ? null : ref.controls.clients(ACCOUNT, N1), aj = await A.call("journal", N1);
  check(sd && sd.head >= 1 && (CLOUD || (clients && Object.keys(clients).length === 1)) && aj.lrows === 0 && aj.slot?.claimed?.client === aj.slot?.client, "1: A's new notebook: its client claimed before its batch, the batch acked, its l rows released: " + J({ head: sd?.head, clients: clients && Object.keys(clients).length, lrows: aj.lrows }));
  const bj = await B.call("journal", N1);
  const bo = await B.call("open", N1);
  check(bj.start && bj.cursor?.after === sd.head && bo.row === "from-server" && bo.codes === J([["a", "A1"], ["b", "B1"]]), "1: …B, told `changed`, pulls it (the chain checked), and its record is the history's head: " + J({ row: bo.row, codes: bo.codes, cursor: bj.cursor?.after }));

  progress("case 2");
  // 2. B edits; A (its notebook open, the writer) merges it into its record
  const a2listed = await A.call("list", N1), a2pages = (await A.call("pagesOf", N1)).length;
  await sleep(20);
  check(await B.call("edit", N1, [["a", "A1"], ["b", "B2"]]) === true, "2: B's edit saved");
  await settle();
  // (A's Files entry: its last-modified time moved up to the pulled batch's time (DocSync's onPage, Workspace.touch),
  // never back)
  const a2p = (await A.call("pagesOf", N1)).slice(a2pages), a2up = await A.call("updatedOf", N1);
  check(a2p.length >= 1 && a2p.every((p) => p.applied > 0) && a2up === Math.max(a2listed, ...a2p.map((p) => p.at)) && a2up > a2listed, "2: …A's Files entry for it: last modified moved up to the pulled batch's time: " + J({ listed: a2listed, pages: a2p, updated: a2up }));
  check((await A.call("touch", N1, 1)) === a2up, "2: …and an older time never moves it back");
  const ar2 = await A.call("record", N1);
  check(ar2.codes === J([["a", "A1"], ["b", "B2"]]) && ar2.mark === null, "2: …it reaches A, whose record becomes the merge, unmarked: " + ar2.codes);

  progress("case 3");
  // 3. Offline on both, separate cells: both kept, both devices the same
  await B.call("disconnect");
  await A.call("edit", N1, [["a", "A3"], ["b", "B2"]]);
  await B.call("edit", N1, [["a", "A1"], ["b", "B3"]]);
  await settle();
  await B.call("connect", "B", ACCOUNT);
  await settle();
  await settle();
  const [ar3, br3] = [await A.call("record", N1), await B.call("record", N1)];
  check(ar3.codes === J([["a", "A3"], ["b", "B3"]]) && br3.codes === ar3.codes, "3: edits of separate cells made apart: both kept, the two devices the same: " + J({ A: ar3.codes, B: br3.codes }));

  progress("case P");
  // P. A notebook made and saved on A before sync was on (journaled, never synced), then sync on (the page loaded
  // again): its content reaches B, a later edit on A reaches B, and B's edit reaches A.  (A pre-existing notebook
  // with the same name on two devices is two documents, sync-client-cases' sameNameRenamed; this is the other device
  // opening A's.)  Each step waits for what it checks, polled, not for the whole run to settle: the run's deadline
  // is shared with the cases after it.
  const NP = "77777777-2222-4333-8444-555555555555";
  const waitFor = async (f, ms = 15_000) => { const t = Date.now(); for (;;) { if (await f()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };
  await A.call("docSync", false);
  await A.call("open", NP, [["s", "S1"]]);
  const pe = [await A.call("edit", NP, [["s", "S2"], ["t", "T1"]]), await A.call("edit", NP, [["s", "S3"], ["t", "T1"]])];
  const pj0 = await A.call("journal", NP);
  await A.call("close", NP);
  await A.call("docSync", true);
  const pa = await A.call("open", NP);
  await A.call("kick", NP, true);
  // (B, told `changed`, has pulled it: its synced history started, its cursor past the root)
  const pulled = await waitFor(async () => { const j = await B.call("journal", NP); return !!j.start && (j.cursor?.after ?? 0) >= 1; });
  const pjA = await A.call("journal", NP);
  const pb = await B.call("open", NP);
  check(pulled && J(pe) === J([true, true]) && pa.codes === J([["s", "S3"], ["t", "T1"]]) && !pj0.start && pjA.start && pb.codes === J([["s", "S3"], ["t", "T1"]]), "P: a notebook saved before sync was on: its synced history started once on, and B gets its content: " + J({ saved: pe, A: pa.codes, before: pj0.start, after: !!pjA.start, B: pb.codes, row: pb.row, pulled }));
  check(await A.call("edit", NP, [["s", "S4"], ["t", "T1"]]) === true, "P: A's edit after sync on saved");
  const toB = await waitFor(async () => (await B.call("record", NP))?.codes === J([["s", "S4"], ["t", "T1"]]));
  check(toB, "P: …A's next edit reaches B: " + (await B.call("record", NP))?.codes);
  check(await B.call("edit", NP, [["s", "S4"], ["t", "T2"]]) === true, "P: B's edit saved");
  const toA = await waitFor(async () => (await A.call("record", NP))?.codes === J([["s", "S4"], ["t", "T2"]]));
  check(toA, "P: …and B's reaches A: " + (await A.call("record", NP))?.codes);
  // (both devices idle again before the next case, as a settle leaves them)
  await both("idle");

  progress("case 4");
  // 4. The same cell changed apart: both edits kept, merged as CoCalc's Jupyter merges them (plan-exact-only r1), the
  // same on both devices
  await B.call("disconnect");
  await A.call("edit", N1, [["a", "X"], ["b", "B3"]]);
  await sleep(20);
  await B.call("edit", N1, [["a", "Y"], ["b", "B3"]]);
  await settle();
  await B.call("connect", "B", ACCOUNT);
  await settle();
  await settle();
  const [ar4, br4] = [await A.call("record", N1), await B.call("record", N1)];
  const a4 = JSON.parse(ar4.codes).find(([id]) => id === "a")?.[1] ?? "";
  check(a4.includes("X") && a4.includes("Y") && br4.codes === ar4.codes && JSON.parse(ar4.codes).length === 2, "4: the same cell changed apart: both edits kept, the same on both devices: " + J({ A: ar4.codes, B: br4.codes }));

  progress("case 5");
  // 5. order with next_cseq: the rows below it acknowledged, the rest sent again; then unknown_client: claimed again
  const aj5 = await A.call("journal", N1);
  fake("batch", { error: { code: "order", detail: { client: aj5.slot.client, next_cseq: aj5.slot.cseq } } });
  await A.call("edit", N1, [["a", "Y5"], ["b", "B3"]]);
  await settle();
  fake("batch", { error: { code: "unknown_client", detail: {} } });
  await A.call("edit", N1, [["a", "Y6"], ["b", "B3"]]);
  await settle();
  const [aj6, br6] = [await A.call("journal", N1), await B.call("record", N1)];
  check(aj6.lrows === 0 && br6.codes === J([["a", "Y6"], ["b", "B3"]]) && !Object.keys(await A.call("stopped")).length, "5: `order` (next_cseq) and `unknown_client` answered: nothing left unsent, B has the last edit: " + J({ lrows: aj6.lrows, B: br6.codes }));

  progress("case 6");
  // 6. a transient refusal waits and sends again; a final one stops the notebook, its rows kept
  fake("batch", { error: { code: "rate", detail: { retry_after: 1 } } });
  await A.call("edit", N1, [["a", "Y7"], ["b", "B3"]]);
  await settle();
  await sleep(400);
  await settle();
  const [br7, aj7] = [await B.call("record", N1), await A.call("journal", N1)];
  check(br7.codes === J([["a", "Y7"], ["b", "B3"]]) && aj7.lrows === 0, "6: a transient refusal (rate): sent again after its wait and acknowledged (A's rows released), B has it: " + J({ B: br7.codes, lrows: aj7.lrows }));
  // (readonly: no resend on a timer (cloud's server says it unasked when a plan lapses), the rows kept unacknowledged,
  // sent again at the next connection.  The reference server's fake replaces the answer only, the batch stored: so
  // this is told by A's rows and events, not by B)
  await A.call("events");
  fake("batch", { error: { code: "readonly", detail: {} } });
  await A.call("edit", N1, [["a", "Y7r"], ["b", "B3"]]);
  await settle();
  await sleep(400);
  await A.call("kick", N1);
  await settle();
  const [ajR, evR] = [await A.call("journal", N1), await A.call("events")];
  await A.call("disconnect");
  await A.call("connect", "A", ACCOUNT);
  await settle();
  await settle();
  const [ajR2, evR2, stR, brR] = [await A.call("journal", N1), await A.call("events"), await A.call("stopped"), await B.call("record", N1)];
  const refusedR = evR.filter((e) => e.t === "refused" && e.code === "readonly").length, ackedR = evR.filter((e) => e.t === "ack").length;
  check(ajR.lrows >= 1 && refusedR === 1 && ackedR === 0 && ajR2.lrows === 0 && evR2.some((e) => e.t === "ack") && !stR[N1] && brR.codes === J([["a", "Y7r"], ["b", "B3"]]), "6: `readonly`: refused once, nothing resent on a timer or a kick, the rows kept; sent at the next connection and acknowledged; not stopped: " + J({ lrows: ajR.lrows, refused: refusedR, acked: ackedR, after: ajR2.lrows, stopped: stR[N1]?.code ?? null }));
  const N2 = "22222222-3333-4444-8555-666666666666";
  fake("batch", { error: { code: "forbidden", detail: {} } });
  await A.call("open", N2, [["a", "Z"]]);
  await A.call("kick", N2);
  await settle();
  const [stopped2, aj8] = [await A.call("stopped"), await A.call("journal", N2)];
  check(stopped2[N2]?.code === "forbidden" && aj8.lrows === 1, "6: a final refusal (forbidden): the notebook stops here, its rows kept: " + J({ stop: stopped2[N2]?.code, lrows: aj8.lrows }));

  progress("case 7");
  // 7. what the server sends, checked: a chain that differs, another owner, a snapshot: B stops, its cursor unchanged
  for (const [t, codeWant] of [["chain", "chain"], ["owner", "invalid"], ["snapshot", "snapshot"]]) {
    const id = `33333333-4444-4555-8666-77777777777${"cos".indexOf(t[0])}`;
    await B.call("disconnect");
    await A.call("open", id, [["a", t]]);
    await A.call("kick", id);
    await settle();
    tamper.B = t;
    await B.call("connect", "B", ACCOUNT);
    // (B missed the `changed` while away: it pulls the notebook, starting it here)
    await B.call("kick", id, true);
    await settle();
    const [st, bj7] = [await B.call("stopped"), await B.call("journal", id)];
    check(st[id]?.code === codeWant && !bj7.cursor, `7: a page with ${t === "chain" ? "a chain that differs" : t === "owner" ? "another owner" : "a snapshot"}: never applied, the notebook stops on B, no cursor: ` + J({ stop: st[id]?.code, cursor: bj7.cursor }));
    tamper.B = null;
  }

  progress("case 8");
  // 8. B's notebook closed while A edits: B's pull stores the page and no record is written then; B's next open
  // merges it (recovery), never reverting it
  await B.call("close", N1);
  await A.call("edit", N1, [["a", "Y8"], ["b", "B3"]]);
  await settle();
  const before8 = await B.call("record", N1);
  const bo8 = await B.call("open", N1);
  const after8 = await B.call("record", N1);
  check(before8.codes === J([["a", "Y7r"], ["b", "B3"]]) && bo8.row === "merged" && after8.codes === J([["a", "Y8"], ["b", "B3"]]), "8: a page stored with B's notebook closed (no T2): B's next load merges it, never reverting it: " + J({ before: before8.codes, row: bo8.row, after: after8.codes }));

  const owner = await accountHash(ACCOUNT);

  progress("case 9");
  // 9. A flight sends nothing after a pull that waits or stops, nor on a connection that's gone.  A
  // notebook claimed and sent, then edited offline (one row unsent); a DocSync of its own over a deferred link answers
  // its pull, and nothing may follow it: no claim, no batch, the row kept, the notebook held or stopped as the answer says
  const N9 = "99999999-1111-4222-8333-444444444444";
  await A.call("open", N9, [["a", "n9"]]);
  await A.call("kick", N9);
  await settle();
  const aj9 = await A.call("journal", N9);
  check(aj9.slot?.claimed?.client === aj9.slot?.client && aj9.lrows === 0, "9: N9 claimed and sent: " + J({ claimed: aj9.slot?.claimed, lrows: aj9.lrows }));
  await A.call("disconnect");
  await A.call("edit", N9, [["a", "n9b"]]);
  const after9 = (await A.call("journal", N9)).cursor?.after ?? 0, head9 = { epoch: 1, seq: after9, chain: null };
  const pulls9 = [
    ["readonly", { t: "error", code: "readonly", detail: { message: "m" } }, null],
    ["rate", { t: "error", code: "rate", detail: { message: "m", retry_after: 60_000 } }, null],
    ["a snapshot", { t: "batches", owner, doc: N9, epoch: 1, head: head9, items: [], more: false, snapshot: { at_seq: 1 } }, "snapshot"],
    ["a chain that differs", { t: "batches", owner, doc: N9, epoch: 1, head: head9, items: [{ seq: after9 + 1, recv: 1, author: "person", writer: "session:x", device: "x", chain: "0".repeat(64), patches: [], body: "" }], more: false }, "chain"],
    ["another owner", { t: "batches", owner: "f".repeat(64), doc: N9, epoch: 1, head: head9, items: [], more: false }, "invalid"],
    ["a final refusal", { t: "error", code: "forbidden", detail: { message: "m" } }, "forbidden"],
  ];
  for (const [what, frame, stopCode] of pulls9) {
    await A.call("fakeStart", ACCOUNT, N9);
    await A.call("fakeConnect");
    const p = await A.call("fakeWait", "pull");
    await A.call("fakeAnswer", "pull", frame, 300);
    // (and a kick after it: still nothing asked, held or stopped as it is)
    await A.call("fakeKick");
    await sleep(300);
    const [st, j] = [await A.call("fakeState"), await A.call("journal", N9)];
    const state = stopCode ? st.stopped === stopCode : st.held && st.stopped === null;
    check(!!p && J(st.sent) === J(["pull"]) && j.lrows === 1 && state, `9: a pull answered with ${what}: no claim or batch after it, the row kept, ${stopCode ? "stopped " + stopCode : "held"}: ` + J({ sent: st.sent, lrows: j.lrows, stopped: st.stopped, held: st.held }));
  }
  // (the connection dropped while the pull waits: its answer busy, the link gone: a wait, never an invalid stop)
  await A.call("fakeStart", ACCOUNT, N9);
  await A.call("fakeConnect");
  await A.call("fakeWait", "pull");
  await A.call("fakeDisconnect");
  const [sd9, jd9] = [await A.call("fakeState"), await A.call("journal", N9)];
  check(sd9.stopped === null && !sd9.held && J(sd9.sent) === J(["pull"]) && jd9.lrows === 1, "9: the connection dropped while a pull waits: nothing sent after it, neither stopped nor held (the next connection asks again): " + J({ sent: sd9.sent, stopped: sd9.stopped, held: sd9.held, lrows: jd9.lrows }));
  // (answers that go on to another request (order with next_cseq; unknown_client, a claim again), the connection
  // dropped as they arrive: that next request waits for a new connection)
  for (const [what, frame, next] of [["order", { t: "error", code: "order", detail: { message: "m", client: aj9.slot.client, next_cseq: aj9.slot.cseq } }, "batch"], ["unknown_client", { t: "error", code: "unknown_client", detail: { message: "m" } }, "doc_claim"]]) {
    await A.call("fakeStart", ACCOUNT, N9);
    await A.call("fakeConnect");
    await A.call("fakeWait", "pull");
    await A.call("fakeAnswer", "pull", { t: "batches", owner, doc: N9, epoch: 1, head: head9, items: [], more: false }, 50);
    await A.call("fakeWait", "batch");
    await A.call("fakeAnswerDrop", "batch", frame);
    const sx = await A.call("fakeState");
    check(J(sx.sent) === J(["pull", "batch"]) && sx.stopped === null, `9: ${what} answered as the connection drops: no ${next} on the connection that's gone: ` + J({ sent: sx.sent, stopped: sx.stopped }));
  }
  // (a flight of an older connection: its pull waits, the link connects again, then its answer comes: nothing more
  // asked by that flight; the new connection's own flight pulls again)
  await A.call("fakeStart", ACCOUNT, N9);
  await A.call("fakeConnect");
  await A.call("fakeWait", "pull");
  await A.call("fakeConnect");
  await A.call("fakeAnswer", "pull", { t: "batches", owner, doc: N9, epoch: 1, head: head9, items: [], more: false }, 300);
  const sr9 = await A.call("fakeState");
  check(J(sr9.sent) === J(["pull", "pull"]) && J(sr9.waiting) === J(["pull"]), "9: a flight of an older connection asks nothing after its answer; the newer connection pulls again: " + J({ sent: sr9.sent, waiting: sr9.waiting }));
  // (a kick while the batch waits, then the batch refused (rate): held, no second lap)
  await A.call("fakeStart", ACCOUNT, N9);
  await A.call("fakeConnect");
  await A.call("fakeWait", "pull");
  await A.call("fakeAnswer", "pull", { t: "batches", owner, doc: N9, epoch: 1, head: head9, items: [], more: false }, 50);
  // (the unknown_client case above forgot N9's claim: claimed again first, then the batch)
  const c9 = await A.call("fakeWait", "doc_claim", 500);
  if (c9) await A.call("fakeAnswer", "doc_claim", { t: "ack", claim: { client: c9.client, fgen: 0, next_cseq: aj9.slot.cseq } }, 50);
  const b9 = await A.call("fakeWait", "batch");
  await A.call("fakeKick");
  await A.call("fakeAnswer", "batch", { t: "error", code: "rate", detail: { message: "m", retry_after: 60_000 } }, 300);
  const sk9 = await A.call("fakeState");
  check(!!b9 && J(sk9.sent.filter((t) => t !== "doc_claim")) === J(["pull", "batch"]) && sk9.held && sk9.waiting.length === 0, "9 (d): a kick during the flight, then the batch refused for a while: held, no second lap: " + J({ sent: sk9.sent, held: sk9.held, waiting: sk9.waiting }));
  // (an older hold's timer never lifts a newer one: rate, a new connection, readonly, and then the first one's timer)
  await A.call("fakeStart", ACCOUNT, N9);
  await A.call("fakeHolds", 50_000);
  await A.call("fakeConnect");
  await A.call("fakeWait", "pull");
  await A.call("fakeAnswer", "pull", { t: "error", code: "rate", detail: { message: "m", retry_after: 50_000 } }, 50);
  const first9 = await A.call("fakeHeld");
  await A.call("fakeConnect");
  await A.call("fakeWait", "pull");
  await A.call("fakeAnswer", "pull", { t: "error", code: "readonly", detail: { message: "m" } }, 50);
  const then9 = await A.call("fakeHeld"), timers9 = await A.call("fakeHoldsEnd");
  const so9 = await A.call("fakeState");
  check(first9 && then9 && timers9 === 1 && J(so9.sent) === J(["pull", "pull"]) && so9.held && so9.waiting.length === 0, "9: the rate hold's old timer doesn't lift the readonly hold after it: " + J({ first: first9, then: then9, timers: timers9, sent: so9.sent, held: so9.held }));
  // (nothing an older connection's flight learns or fails at may act on the
  // newer one.  (a) markSent's write held while the connection is replaced, then committed: no batch from the old flight)
  const empty9 = { t: "batches", owner, doc: N9, epoch: 1, head: head9, items: [], more: false };
  await A.call("fakeStart", ACCOUNT, N9);
  await A.call("fakeGateTx");
  await A.call("fakeConnect");
  await A.call("fakeWait", "pull");
  await A.call("fakeAnswer", "pull", empty9, 50);
  const g9 = await A.call("fakeWaitGated");
  await A.call("fakeConnect");
  await A.call("fakeReleaseTx", false);
  const sa9 = await A.call("fakeState");
  check(g9 && J(sa9.sent.filter((t) => t !== "doc_claim")) === J(["pull", "pull"]) && J(sa9.waiting) === J(["pull"]) && sa9.stopped === null, "9 (a): a batch's write held while the connection is replaced: the old flight sends no batch after it; the new one pulls: " + J({ gated: g9, sent: sa9.sent, waiting: sa9.waiting, stopped: sa9.stopped }));
  // ((b) an older connection's pull answered after the reconnect with what would stop the notebook: not stopped, and
  // the new connection pulls)
  for (const [what, frame] of [["a snapshot", { ...empty9, snapshot: { at_seq: 1 } }], ["another owner", { ...empty9, owner: "f".repeat(64) }]]) {
    await A.call("fakeStart", ACCOUNT, N9);
    await A.call("fakeConnect");
    await A.call("fakeWait", "pull");
    await A.call("fakeConnect");
    await A.call("fakeAnswer", "pull", frame, 300);
    const sb = await A.call("fakeState");
    check(sb.stopped === null && J(sb.sent) === J(["pull", "pull"]) && J(sb.waiting) === J(["pull"]), `9 (b): an older connection's pull answered with ${what} after a reconnect: no stop; the new connection pulls: ` + J({ sent: sb.sent, waiting: sb.waiting, stopped: sb.stopped }));
  }
  // ((b) an older connection's history write failing after the reconnect: no stop; the new connection pulls)
  await A.call("fakeStart", ACCOUNT, N9);
  await A.call("fakeGateTx");
  await A.call("fakeConnect");
  await A.call("fakeWait", "pull");
  await A.call("fakeAnswer", "pull", empty9, 50);
  const g9b = await A.call("fakeWaitGated");
  await A.call("fakeConnect");
  await A.call("fakeReleaseTx", true);
  const sc9 = await A.call("fakeState");
  check(g9b && sc9.stopped === null && J(sc9.sent.filter((t) => t !== "doc_claim")) === J(["pull", "pull"]) && J(sc9.waiting) === J(["pull"]), "9 (c): an older connection's history write failing after a reconnect: no stop; the new connection pulls: " + J({ sent: sc9.sent, waiting: sc9.waiting, stopped: sc9.stopped }));
  await A.call("connect", "A", ACCOUNT);
  await settle();

  progress("case 10");
  // 10. A marked value (saved with no room for its version, so in no version) is never replaced by
  // a later remote change: B's edit marked, A's later change to the same cell arrives: B's record keeps B's edits, merged
  // with A's (plan-exact-only r1: both kept), its unrelated cell its own, still marked; and so after a reload
  const N10 = "aaaaaaaa-1111-4222-8333-444444444444";
  await A.call("open", N10, [["a", "a0"], ["u", "u0"]]);
  await A.call("kick", N10);
  await settle();
  await B.call("kick", N10, true);
  await settle();
  await B.call("open", N10);
  await B.call("setDebt", "docCount", 0);
  await B.call("edit", N10, [["a", "B"], ["u", "Bu"]]);
  const bm10 = await B.call("record", N10);
  await sleep(20);
  await A.call("edit", N10, [["a", "C"], ["u", "u0"]]);
  await settle();
  await settle();
  const b10 = await B.call("record", N10);
  await B.call("close", N10);
  await B.call("open", N10);
  const b10r = await B.call("record", N10);
  // (and a second reload, still with no room: the value and its base's proof as the first reload wrote them, never
  // set aside as legacy (recovery's T2 keeps the proof))
  await B.call("close", N10);
  await B.call("open", N10);
  const b10r2 = await B.call("record", N10);
  await B.call("resetDebt");
  const a10 = JSON.parse(b10.codes).find(([id]) => id === "a")?.[1] ?? "", u10 = JSON.parse(b10.codes).find(([id]) => id === "u")?.[1];
  check(bm10.mark === true && a10.includes("B") && a10.includes("C") && u10 === "Bu" && b10.mark === true && b10r.codes === b10.codes && b10r2.codes === b10.codes && b10r2.mark === true && b10r.from > 0 && b10r2.from > 0 && b10r2.proof === "exact-1" && !b10r.legacy && !b10r2.legacy, "10: a marked value meets a later remote change of the same cell: both edits kept, its other cell its own, still marked, and after a reload and a second one, its base's proof kept, never set aside: " + J({ marked: bm10.mark, after: b10.codes, mark: b10.mark, reloaded: b10r.codes, reloaded2: b10r2.codes, mark2: b10r2.mark, proof: [b10r.from, b10r2.from, b10r2.proof], legacy: [b10r.legacy, b10r2.legacy] }));

  progress("case 11");
  // 11. An ack over the wire resumes a writer's history paused for want of room: the next save is a
  // version again (unmarked, sent), with no reload; by a plain ack, and by `order` with next_cseq
  for (const [k, how] of [["bbbbbbbb", "ack"], ["dddddddd", "order"]]) {
    const id = `${k}-1111-4222-8333-444444444444`;
    await A.call("open", id, [["a", "x0"]]);
    await A.call("kick", id);
    await settle();
    await A.call("disconnect");
    await A.call("edit", id, [["a", "x1"]]);
    const d = (await A.call("journal", id)).slot.debt.count;
    await A.call("setDebt", "docCount", d);
    await A.call("edit", id, [["a", "x2"]]);
    const m = await A.call("record", id);
    await A.call("resetDebt");
    if (how === "order") fake("batch", { error: { code: "order", detail: { client: (await A.call("journal", id)).slot.client, next_cseq: (await A.call("journal", id)).slot.cseq } } });
    await A.call("connect", "A", ACCOUNT);
    await settle();
    await A.call("edit", id, [["a", "x3"]]);
    await settle();
    const [r, j] = [await A.call("record", id), await A.call("journal", id)];
    check(m.mark === true && r.mark === null && r.codes === J([["a", "x3"]]) && j.lrows === 0, `11: the writer paused for want of room, then an ${how} over the wire: its next save a version again, sent, unmarked: ` + J({ paused: m.mark, mark: r.mark, codes: r.codes, lrows: j.lrows }));
  }

  progress("case 12");
  // 12. The notebook page itself (notebook.js) on B: A's change reaches it with nothing typed here:
  // shown, and saved (the record, its j and hash agree with what's shown); then a change from A while B types another
  // cell: both kept, saved
  const N12 = "cccccccc-1111-4222-8333-444444444444";
  await A.call("open", N12, [["a", "p0"], ["b", "q0"]]);
  await A.call("kick", N12);
  await settle();
  await B.call("kick", N12, true);
  await settle();
  const shown12 = await B.call("mount", N12);
  await A.call("edit", N12, [["a", "p1"], ["b", "q0"]]);
  await settle();
  await sleep(900);
  await settle();
  const [bs12, br12] = [await B.call("shown"), await B.call("record", N12)];
  check(shown12 === J([["a", "p0"], ["b", "q0"]]) && bs12 === J([["a", "p1"], ["b", "q0"]]) && br12.codes === bs12 && br12.hashOk && br12.mark === null, "12: the page shows a remote change and saves it (record, j and hash agree): " + J({ shown: bs12, record: br12.codes, hashOk: br12.hashOk, mark: br12.mark }));
  await A.call("edit", N12, [["a", "p2"], ["b", "q0"]]);
  await B.call("type", "b", "q-typed");
  await settle();
  await sleep(900);
  await settle();
  const [bs12b, br12b] = [await B.call("shown"), await B.call("record", N12)];
  check(bs12b === J([["a", "p2"], ["b", "q-typed"]]) && br12b.codes === bs12b && br12b.hashOk, "12: a remote change while this page types another cell: both kept, saved: " + J({ shown: bs12b, record: br12b.codes, hashOk: br12b.hashOk }));

  progress("case 12b");
  // 12b. A lagging page never records what it didn't type (William's reverted edit, Nov 13): A's change is in B's
  // history while B's page doesn't show it yet (the store's merge after its arrival held open: the held state checked,
  // the head A's, the page not), and B saves with nothing typed: a cell's output changed (as a run's), cleared, or the
  // notebook's own fields.  Then the merge runs.  Every device and both records end with A's text, and B made no
  // version at all.  Until the base, each of these saves recorded B's page over the head: A's edit undone
  for (const how of ["output", "clear", "meta"]) {
    const want = J([["a", "A = [9 2; 3 4]"], ["b", "eig(A)"]]);
    const N = `cccccccc-2222-4222-8333-${{ output: "000000000001", clear: "000000000002", meta: "000000000003" }[how]}`;
    await A.call("open", N, [["a", "A = [8 -2; 1 1]"], ["b", "eig(A)"]]);
    await A.call("kick", N);
    await settle();
    await B.call("kick", N, true);
    await settle();
    await B.call("mount", N);
    // (an output to clear: the cell's, given before the lag, and saved)
    if (how === "clear") { await B.call("untypedSaved", "output", "a"); await settle(); }
    const before = await B.call("byClient", N);
    await B.call("holdRemote", N);
    await A.call("edit", N, [["a", "A = [9 2; 3 4]"], ["b", "eig(A)"]]);
    await settle();
    const held = { head: await B.call("head", N), shown: await B.call("shown") };
    const isHeld = held.head === J([["a", "A = [9 2; 3 4]"], ["b", "eig(A)"]]) && held.shown === J([["a", "A = [8 -2; 1 1]"], ["b", "eig(A)"]]);
    check(isHeld, `12b (${how}): held: A's change in B's history, not yet on B's page: ` + J(held));
    // (the save waited for, not a fixed sleep: it resolves with what it kept, A's text merged in, and the page shows
    // that at once, before the held merge runs; the page is then read until it does, within 5 s)
    await B.call("untypedSaved", how, "a");
    let midShown = await B.call("shown");
    for (const t = Date.now(); midShown !== want && Date.now() - t < 5000; midShown = await B.call("shown")) await sleep(50);
    const mid = await B.call("byClient", N);
    await B.call("releaseRemote");
    await settle();
    await sleep(900);
    await settle();
    const after = await B.call("byClient", N);
    const [bs, br, ar, bh, ah] = [await B.call("shown"), await B.call("record", N), await A.call("record", N), await B.call("head", N), await A.call("head", N)];
    const mine = (x) => (x.mine ? x.out[x.mine] ?? 0 : 0);
    check(isHeld && bs === want && br.codes === want && ar.codes === want && bh === J([["a", "A = [9 2; 3 4]"], ["b", "eig(A)"]]) && ah === bh && mine(mid) === mine(before) && mine(after) === mine(before) && midShown === want, `12b (${how}): a save with nothing typed, made while B lagged, records nothing, and B shows what it kept at once; A's text everywhere: ` + J({ midShown, shown: bs, recordB: br.codes, recordA: ar.codes, headB: bh, headA: ah, bPatches: [mine(before), mine(mid), mine(after)] }));
  }

  progress("case 12c");
  // 12c. An orphan version already sent (a stale save: its T1 kept and sent, its T2 refused: never the document), in a
  // history only B has written: B's reload stamps its record over it (the record is the document), and sends that; A,
  // which received the orphan, ends with it gone, no union and nothing brought back.  B never shows it
  {
    const N = "cccccccc-3333-4222-8333-000000000001";
    await B.call("open", N, [["a", "A0"], ["b", "b0"]]);
    await B.call("kick", N);
    await settle();
    await A.call("kick", N, true);
    await settle();
    await A.call("open", N);
    const busy = await B.call("editStale", N, [["a", "C orphan"], ["b", "b0"]]);
    await settle();
    await sleep(900);
    await settle();
    const aSaw = await A.call("head", N);
    await B.call("close", N);
    const reopened = await B.call("open", N);
    await B.call("kick", N);
    await settle();
    await sleep(900);
    await settle();
    const [ar, br, ah, bh] = [await A.call("record", N), await B.call("record", N), await A.call("head", N), await B.call("head", N)];
    const want = J([["a", "A0"], ["b", "b0"]]);
    check(busy === "conflict" && aSaw === J([["a", "C orphan"], ["b", "b0"]]) && reopened.codes === want && br.codes === want && ar.codes === want && ah === bh && bh === want, "12c: an orphan version already sent, in a history only one device wrote: that device's reload stamps its record over it; the other, which had received it, ends without it, no union: " + J({ busy, aSaw, reopened: reopened.codes, recordB: br.codes, recordA: ar.codes, headA: ah, headB: bh }));
  }

  progress("case 12d");
  // 12d. Concurrent changes of a field that isn't text (the notebook's mode), on both devices: every device names the
  // same side the later (store.js mergeRemote, by the two sides' last versions), so both records end the same as both
  // heads.  Named by theirs against the merge's base, each device took the other's as the later: the records differed
  {
    const N = "cccccccc-4444-4222-8333-000000000001";
    await A.call("open", N, [["a", "x = 1"]]);
    await A.call("kick", N);
    await settle();
    await B.call("kick", N, true);
    await settle();
    await B.call("open", N);
    await B.call("disconnect");
    await A.call("editMode", N, "sage");
    await B.call("editMode", N, "magma");
    await settle();
    await B.call("connect", "B", ACCOUNT);
    await B.call("kick", N);
    await settle();
    await sleep(900);
    await settle();
    await A.call("kick", N);
    await settle();
    await sleep(900);
    await settle();
    const [am, bm] = [await A.call("modes", N), await B.call("modes", N)];
    check(am.record === bm.record && am.head === bm.head && am.record && (am.record === "sage" || am.record === "magma") && ({ sage: "sagemath", magma: "magma" })[am.record] === am.head, "12d: concurrent changes of the mode on two devices: both records the same, and the heads': " + J({ A: am, B: bm }));
  }

  progress("case 12e");
  // 12e. The base held exact across the page's own timing: (save) a save with nothing typed whose document and base
  // were taken, held, while A's change arrives and is shown, then let go; (gap) the page's merge held after the
  // store's merge and before it is shown, and a save with nothing typed made in that gap.  Either way A's text
  // everywhere and B makes no version
  for (const what of ["save", "gap"]) {
    const N = `cccccccc-5555-4222-8333-${what === "save" ? "000000000001" : "000000000002"}`, want = J([["a", "A = [9 2; 3 4]"], ["b", "eig(A)"]]);
    await A.call("open", N, [["a", "A = [8 -2; 1 1]"], ["b", "eig(A)"]]);
    await A.call("kick", N);
    await settle();
    await B.call("kick", N, true);
    await settle();
    await B.call("mount", N);
    const before = await B.call("byClient", N);
    await B.call("hold", N, what);
    if (what === "save") { await B.call("untyped", "output", "a"); await sleep(200); }
    await A.call("edit", N, [["a", "A = [9 2; 3 4]"], ["b", "eig(A)"]]);
    await settle();
    await sleep(600);
    if (what === "gap") { await B.call("untyped", "output", "a"); await sleep(400); }
    await B.call("release");
    await settle();
    await sleep(900);
    await settle();
    const after = await B.call("byClient", N), mine = (x) => (x.mine ? x.out[x.mine] ?? 0 : 0);
    const [bs, br, ar, bh, ah] = [await B.call("shown"), await B.call("record", N), await A.call("record", N), await B.call("head", N), await A.call("head", N)];
    check(bs === want && br.codes === want && ar.codes === want && ah === bh && bh === want && mine(after) === mine(before), `12e (${what}): a save with nothing typed, held across A's change (${what === "save" ? "its base taken before" : "in the page's merge's gap"}), records nothing; A's text everywhere: ` + J({ shown: bs, recordB: br.codes, recordA: ar.codes, headB: bh, headA: ah, bPatches: [mine(before), mine(after)] }));
  }

  progress("case 12f");
  // 12f. A change from elsewhere landing between a save's T1 and its T2 (an unmarked record's j covering a change it
  // never showed, the case mergeRemote's j-based base would meet): the record is written marked (its value isn't the
  // head), never unmarked without that change; then A's text and B's typing both kept, everywhere
  {
    const N = "cccccccc-6666-4222-8333-000000000001";
    await A.call("open", N, [["a", "A = [8 -2; 1 1]"], ["b", "eig(A)"]]);
    await A.call("kick", N);
    await settle();
    await B.call("kick", N, true);
    await settle();
    await B.call("mount", N);
    await B.call("hold", N, "t2");
    await B.call("type", "b", "eig(A)'");
    await sleep(900);
    await A.call("edit", N, [["a", "A = [9 2; 3 4]"], ["b", "eig(A)"]]);
    await settle();
    await sleep(400);
    await B.call("release");
    await sleep(300);
    const mid = await B.call("record", N);
    await settle();
    await sleep(900);
    await settle();
    const want = J([["a", "A = [9 2; 3 4]"], ["b", "eig(A)'"]]);
    const [bs, br, ar, bh, ah] = [await B.call("shown"), await B.call("record", N), await A.call("record", N), await B.call("head", N), await A.call("head", N)];
    const midOk = mid.mark === true || JSON.parse(mid.codes).find(([c]) => c === "a")?.[1] === "A = [9 2; 3 4]";
    check(midOk && bs === want && br.codes === want && ar.codes === want && bh === ah && bh === J([["a", "A = [9 2; 3 4]"], ["b", "eig(A)'"]]), "12f: a change landing between a save's T1 and its T2: the record never unmarked without it; A's text and B's typing everywhere: " + J({ mid, shown: bs, recordB: br.codes, recordA: ar.codes, headB: bh, headA: ah }));
  }

  progress("case 12g");
  // 12g. A page's saves run one after another (notebook.js saveChain): a second save asked for while the first is held
  // isn't started until the first is done, so no two saves of one page ever take their bases at once; then both kept
  {
    const N = "cccccccc-7777-4222-8333-000000000001";
    await A.call("open", N, [["a", "a0"], ["b", "b0"]]);
    await A.call("kick", N);
    await settle();
    await B.call("kick", N, true);
    await settle();
    await B.call("mount", N);
    await B.call("countSaves", N);
    await B.call("hold", N, "save");
    await B.call("type", "a", "a1");
    await sleep(900);
    const first = await B.call("savesStarted");
    await B.call("type", "b", "b1");
    await sleep(900);
    const whileHeld = await B.call("savesStarted");
    await B.call("release");
    await sleep(600);
    await B.call("kick", N);
    await settle();
    await sleep(900);
    await settle();
    const after = await B.call("savesStarted"), [br, ar] = [await B.call("record", N), await A.call("record", N)];
    const want = J([["a", "a1"], ["b", "b1"]]);
    check(first === 1 && whileHeld === 1 && after >= 2 && br.codes === want && ar.codes === want, "12g: a page's second save waits for its first (held): one save started while held, then both kept everywhere: " + J({ first, whileHeld, after, recordB: br.codes, recordA: ar.codes }));
  }

  progress("case 12h");
  // 12h. A pulled page about to be written as My files takes this sync's place in the browser (my-files-other.ts bindHere):
  // a notebook's contents are in another database than what ends the sync, so that page is written whole after it; the
  // notebook goes into My files, can be read, and has no less than it had
  {
    const N = "cccccccc-8888-4222-8333-000000000001";
    await A.call("open", N, [["a", "a0"], ["b", "b0"]]);
    await A.call("kick", N);
    await settle();
    const Sd = await device("S");
    await Sd.call("connect", "S", ACCOUNT);
    await Sd.call("kick", N, true);
    await Sd.call("idle");
    await Sd.call("open", N);
    await Sd.call("list", N);
    const had = await Sd.call("record", N);
    await Sd.call("holdTx");
    await A.call("edit", N, [["a", "a1"], ["b", "b0"]]);
    await A.call("idle");
    await Sd.call("kick", N);
    const under = await Sd.call("txHeld");
    const bound = await Sd.call("myFiles", ACCOUNT, N);
    const during = await Sd.call("record", N);
    await Sd.call("txOn");
    await Sd.call("idle");
    const last = await Sd.call("record", N);
    const was = J([["a", "a0"], ["b", "b0"]]), now = J([["a", "a1"], ["b", "b0"]]);
    check(had?.codes === was && under && bound.bound && !bound.held && bound.off && bound.why === "myfiles" && during?.codes === was && last.codes === now && last.hashOk, "12h: a page pulled for a notebook, held as My files takes this sync's place, written after: the notebook is the account's, not held, and whole: " + J({ had: had?.codes, under, bound, during: during?.codes, last: last.codes, hashOk: last.hashOk }));
  }

  } // (part 1 ends)
  if (PART !== 1) { // (part 2: cases 13, X, 14, E, K and C; not re-indented, so the cases keep their lines)
  progress("case 13");
  // 13. One device, two pages of one browser context (one IndexedDB, one set of Web Locks and
  // channels): a board page whose DocSync (followDocSync) is on this harness's minimal socket, and the notebook page,
  // a follower, that turns the switch on.  The board's page carries the notebook: what the notebook page saves reaches
  // B (no kick of its own: the switch's DOC_SYNC.saved, on the channel), B's edit reaches the notebook page, the board
  // never closed; then the board page closes and the harness connects the notebook page's DocSync.  The transport
  // only: the real owners, their sender lock and the automatic takeover are case 14
  // (a failed check ends the case right after it is recorded (the rest depends on it), and a throw is recorded as this
  // case's failed check: the run goes on and prints every verdict (a run in which case 13's
  // C1.connect threw after its failed check ended with no verdict)
  const STOP13 = Symbol("stop");
  const need13 = (ok, what) => { check(ok, what); if (!ok) throw STOP13; };
  const case13 = async () => {
    const C1 = await pageIn("C1"), C2 = await pageIn("C2");
    const act13 = await C1.call("openWs", "C"), f13 = await C1.call("follow");
    need13(act13 === false && f13 === 0, "13: a board page on a device whose journal isn't active yet: no DocSync of its own: " + J({ act13, f13 }));
    await C2.call("openWs", "C");
    const N13 = "13131313-2222-4333-8444-555555555555";
    const en13 = await C2.call("enable", N13, [["a", "c0"], ["b", "d0"]]);
    need13(en13.out === "on" && en13.on === true && en13.saved === "function" && en13.synced && en13.writer && J(en13.ro) === J([true, false]), "13: the notebook page's switch: on, DOC_SYNC on with its save hook, the notebook reopened as its synced writer, read-only only meanwhile: " + J(en13));
    let joined13 = 0;
    for (let i = 0; i < 100 && !(joined13 = await C1.call("followedCount")); i++) await sleep(50);
    need13(joined13 === 1, "13: the board page, told the switch is on, hands one DocSync to its own connection: " + joined13);
    await C1.call("connect", "C", ACCOUNT);
    const settle13 = async () => { for (let i = 0; i < 3; i++) await Promise.all([C1.call("idle"), C2.call("idle"), B.call("idle")]); };
    await settle13();
    await B.call("kick", N13, true);
    await settle13();
    const bo13 = await B.call("open", N13);
    need13(bo13.codes === J([["a", "c0"], ["b", "d0"]]), "13: the notebook made in the notebook page reaches B through the board page's connection: " + J(bo13));
    need13((await C2.call("editOnly", N13, [["a", "c1"], ["b", "d0"]])) === true, "13: the notebook page (a follower) saves an edit");
    await settle13();
    const br13 = await B.call("record", N13);
    need13(br13.codes === J([["a", "c1"], ["b", "d0"]]), "13: …it reaches B, the board page still open and holding: " + br13.codes);
    await B.call("edit", N13, [["a", "c1"], ["b", "d2"]]);
    await settle13();
    await sleep(300);
    await settle13();
    const cr13 = await C2.call("record", N13);
    need13(cr13.codes === J([["a", "c1"], ["b", "d2"]]) && cr13.mark === null, "13: B's edit arrives in the notebook page through the board page's connection: " + J(cr13));
    const w13 = [...(await C1.call("warnings")), ...(await C2.call("warnings"))];
    need13(w13.length === 0, "13: no warnings on either page: " + J(w13).slice(0, 300));
    await send("Target.closeTarget", { targetId: C1.targetId });
    await sleep(300);
    need13((await C2.call("editOnly", N13, [["a", "c3"], ["b", "d2"]])) === true, "13: the board page closed: the notebook page saves with no page holding the connection");
    await C2.call("connect", "C", ACCOUNT);
    for (let i = 0; i < 3; i++) await Promise.all([C2.call("idle"), B.call("idle")]);
    const br13b = await B.call("record", N13);
    need13(br13b.codes === J([["a", "c3"], ["b", "d2"]]), "13: …then its own connection (the holder now) sends what was saved meanwhile: " + br13b.codes);
  };
  // (the outcome tagged, never tested for truthiness: a throw of false, 0 or "" is recorded too;
  // STOP13, already recorded as its failed check, is not counted again)
  const r13 = await case13().then(() => ({ ok: true }), (e) => ({ ok: false, e }));
  if (!r13.ok && r13.e !== STOP13) check(false, "13: the case stopped: " + String(r13.e?.message ?? r13.e).slice(0, 300));

  progress("case X");
  // X. Exact-only merges (plan-exact-only r1, P2c's merges): the store's merge (S1) and the editor's (S2) are CoCalc's,
  // on the notebook page itself (notebook.js on each device's journal store).  X1: William's case, one cell typed on both devices before either syncs: both pages
  // show the same text, with both edits, no copy cell, no notice, and equal histories.  X2: an unsaved edit (typed, its
  // save not yet due) meets the other device's change to the same cell: merged in the textarea, the caret moved with
  // the text before it, no copy, then saved and on both.  X3: a marked value (saved with no room for its version) meets
  // a later change of the same cell: both kept, still marked, and after a reload.  X4-X9: the editor alone (applyRemote
  // on a memory store with the journal store's merge, or, as a page's local store before the journal or the embed's,
  // without one: the older rule kept there, no sync)
  {
    const XCHECKS = 14;
    {
      const before = results.length;
      const ed = (d) => d.call("editor");
      const notice = (e) => e.said.some(([k, m]) => k === "conflict" || /changed the same cells/.test(m));
      // (a notebook made on A and synced, then opened on both devices' notebook pages)
      const mountBoth = async (id, cells) => {
        await A.call("open", id, cells);
        await A.call("kick", id);
        await settle();
        await A.call("close", id);
        await A.call("mount", id);
        await A.call("mountWatch");
        await B.call("kick", id, true);
        await settle();
        await B.call("mount", id);
        await B.call("mountWatch");
      };
      try {
        // X1
        const NX = "33333333-2222-4333-8444-5555555555f1";
        await mountBoth(NX, [["xa", "x = 1\n"], ["xb", "keep"]]);
        await A.call("disconnect");
        await B.call("disconnect");
        await A.call("type", "xa", "x = 1\nprint('here')\n");
        await B.call("type", "xa", "x = 1\nprint('there')\n");
        await sleep(900);
        await A.call("connect", "A", ACCOUNT);
        await B.call("connect", "B", ACCOUNT);
        await A.call("kick", NX);
        await B.call("kick", NX);
        for (let i = 0; i < 3; i++) await settle();
        const [ea, eb] = [await ed(A), await ed(B)];
        const [ha, hb] = [await A.call("head", NX), await B.call("head", NX)];
        const ta = ea.texts.find(([id]) => id === "xa")?.[1] ?? "";
        const x1 = { A: ea.texts, B: eb.texts, copies: [ea.copies, eb.copies], said: [ea.said, eb.said], heads: [ha, hb] };
        check(J(ea.texts) === J(eb.texts) && ta.includes("print('here')") && ta.includes("print('there')") && ea.texts.length === 2 && eb.texts.length === 2 && ea.copies === 0 && eb.copies === 0 && !notice(ea) && !notice(eb) && ha !== null && ha === hb && ha.includes("here") && ha.includes("there"),
          "X1: one cell typed on both devices before either syncs: the same text on both pages, with both edits, no copy cell, no notice, equal histories: " + J(x1));
        // X2
        await A.call("disconnect");
        await B.call("type", "xb", "B0\nkeep");
        await sleep(900);
        await B.call("kick", NX);
        await settle();
        await A.call("typeUnsaved", "xb", "keep!", 5, 5);
        await A.call("connect", "A", ACCOUNT);
        await A.call("kick", NX);
        await settle();
        const ea2 = await ed(A);
        const tb = ea2.texts.find(([id]) => id === "xb")?.[1];
        // (the merged text saved by the page's own save (its 500 ms), then sent: a kick, as T.edit's)
        await sleep(900);
        await A.call("kick", NX);
        for (let i = 0; i < 4; i++) await settle();
        const [ea3, eb3, ra3] = [await ed(A), await ed(B), await A.call("record", NX)];
        const want2 = "B0\nkeep!";
        check(tb === want2 && ea2.copies === 0 && !notice(ea2) && ea2.sel?.id === "xb" && ea2.sel.start === 8 && ea2.sel.end === 8 && JSON.parse(ra3.codes).find(([id]) => id === "xb")?.[1] === want2 && J(eb3.texts) === J(ea3.texts),
          "X2: an unsaved edit meets the other device's change to the same cell: merged in the textarea, the caret moved with the text before it, no copy, no notice; then saved and on both: " + J({ shown: tb, sel: ea2.sel, copies: ea2.copies, said: ea2.said, record: ra3.codes, B: eb3.texts }));
        // X3 (case 10's, with the exact merge: store-level, B's value marked)
        const N3 = "33333333-2222-4333-8444-5555555555f3";
        await A.call("open", N3, [["a", "a0"], ["u", "u0"]]);
        await A.call("kick", N3);
        await settle();
        await B.call("kick", N3, true);
        await settle();
        await B.call("open", N3);
        await B.call("setDebt", "docCount", 0);
        await B.call("edit", N3, [["a", "B"], ["u", "Bu"]]);
        const bm3 = await B.call("record", N3);
        await sleep(20);
        await A.call("edit", N3, [["a", "C"], ["u", "u0"]]);
        await settle();
        await settle();
        const b3 = await B.call("record", N3);
        await B.call("close", N3);
        await B.call("open", N3);
        const b3r = await B.call("record", N3);
        await B.call("resetDebt");
        const a3 = JSON.parse(b3.codes).find(([id]) => id === "a")?.[1] ?? "", u3 = JSON.parse(b3.codes).find(([id]) => id === "u")?.[1];
        check(bm3.mark === true && a3.includes("B") && a3.includes("C") && u3 === "Bu" && b3.mark === true && b3r.codes === b3.codes,
          "X3: a marked value meets a later change of the same cell: both edits kept, its other cell its own, still marked, and after a reload: " + J({ marked: bm3.mark, after: b3.codes, mark: b3.mark, reloaded: b3r.codes }));
        // X4-X9: the editor alone
        const fake = async (exact, cells) => A.call("edFake", exact, cells);
        const st = () => A.call("edState");
        // X4: deleted here, only its outputs changed there: stays deleted; its input changed there: back
        await fake(true, [["p", "1"], ["q", "2"], ["r", "3"]]);
        await A.call("edDelete", "q");
        await A.call("edDelete", "r");
        await A.call("edPush", [["p", "1"], ["q", "2", [{ output_type: "stream", name: "stdout", text: "out" }]], ["r", "3!"]]);
        const s5 = await st();
        check(J(s5.texts) === J([["p", "1"], ["r", "3!"]]), "X4: the editor: a cell deleted here whose only change there is its outputs stays deleted; one whose input changed there comes back: " + J(s5));
        // X5: a store without the merge (no sync): a cell deleted here whose outputs changed there comes back, as today
        await fake(false, [["p", "1"], ["q", "2"]]);
        await A.call("edDelete", "q");
        await A.call("edPush", [["p", "1"], ["q", "2", [{ output_type: "stream", name: "stdout", text: "out" }]]]);
        const s6 = await st();
        check(J(s6.texts) === J([["p", "1"], ["q", "2"]]), "X5: the editor on a store without the merge (no sync): a cell deleted here whose outputs changed there comes back, as today: " + J(s6));
        // X6: a store without the merge (no sync): the same cell changed on both sides: theirs, and a copy tagged conflict, as today
        await fake(false, [["p", "a\nb\n"]]);
        await A.call("edType", "p", "a!\nb\n", 2, 2);
        await A.call("edPush", [["p", "a\nb!\n"]]);
        const s7 = await st();
        check(s7.copies === 1 && s7.texts[0][1] === "a\nb!\n" && s7.texts[1][1] === "a!\nb\n" && s7.said.length === 1, "X6: the editor on a store without the merge (no sync): the same cell changed on both sides: theirs, and this one in a copy tagged conflict, as today: " + J(s7));
        // X7: merged in before the caret (it moves with its text) and after it (unmoved), no copy
        await fake(true, [["p", "abc\ndef\n"]]);
        await A.call("edType", "p", "abc\ndefX\n", 8, 8);
        await A.call("edPush", [["p", "QQ\nabc\ndef\n"]]);
        const s8a = await st();
        await fake(true, [["p", "abc\ndef\n"]]);
        await A.call("edType", "p", "abcX\ndef\n", 4, 4);
        await A.call("edPush", [["p", "abc\ndef\nZZ\n"]]);
        const s8b = await st();
        check(s8a.texts[0][1] === "QQ\nabc\ndefX\n" && s8a.sel?.start === 11 && s8a.sel.end === 11 && s8a.copies === 0 && s8b.texts[0][1] === "abcX\ndef\nZZ\n" && s8b.sel?.start === 4 && s8b.copies === 0 && !s8a.said.length && !s8b.said.length,
          "X7: the editor: text merged in before the caret moves it with its text, after it leaves it; no copy, nothing said: " + J({ before: s8a, after: s8b }));
        // X8: a backward selection across merged-in text keeps its ends on its text and its direction; non-ASCII
        await fake(true, [["p", "aa\nbb\ncc\n"]]);
        await A.call("edType", "p", "aa\nbb\ncc!\n", 3, 9, "backward");
        await A.call("edPush", [["p", "🙂Z\naa\nBB\ncc\n"]]);
        const s9 = await st();
        check(s9.texts[0][1] === "🙂Z\naa\nBB\ncc!\n" && s9.sel?.start === 7 && s9.sel.end === 13 && s9.sel.dir === "backward", "X8: the editor: a backward selection, text merged in before it (an emoji: two UTF-16 units) and inside it: its ends on its text, its direction kept: " + J(s9));
        // X9: a revert replaces the text, never merged (keepLocal false)
        await fake(true, [["p", "a\nb\n"]]);
        await A.call("edType", "p", "a!\nb\n", 1, 1);
        const s10 = await A.ev(`(() => { T.edNb.replace({ ...structuredClone(T.edStore.doc), cells: [{ id: "p", code: "OLD" }] }); return T.edState(); })()`);
        check(s10.texts[0][1] === "OLD" && s10.copies === 0, "X9: the editor: a revert (TimeTravel) replaces the text, never merged with the unsaved edit: " + J(s10));
        // X13: a change made there only (nothing unsaved here) moves the caret with its text, as X7 does for a merge
        // (William's DEV try, Nov 1: "my" typed before "Big" elsewhere left this caret 2 before the "!" it followed):
        // inserted before it, it moves by the insert's length; after it, unmoved; exactly at it, the caret stays before
        // the inserted text (X7's affinity); a selection keeps its ends on its text; without the merge (no sync), the
        // offset is kept, as today.  (The expected carets are from those rules, not from mergeTextAt: W is 30 units;
        // "my" (2) inserted at 2, before a caret at 30: 32; "!" inserted at the end, after a caret at 2: 2; "." inserted
        // at the caret, 30: it stays 30; "Big" selected [2, 5], "my" inserted at its start: outside it, [4, 7])
        // (no "?" in these texts: doc-sync-diag's printer drops a line's rest from one, as a URL's query)
        const W = "# Big integers are sooo exact!";
        const there = async (exact, start, end, remote) => {
          await fake(exact, [["p", W]]);
          await A.call("edType", "p", W, start, end);
          await A.call("edPush", [["p", remote]]);
          const s = await st();
          return [s.texts[0][1], s.sel?.start, s.sel?.end, s.copies];
        };
        const x13 = {
          before: await there(true, 30, 30, "# myBig integers are sooo exact!"),
          after: await there(true, 2, 2, "# Big integers are sooo exact!!"),
          at: await there(true, 30, 30, "# Big integers are sooo exact!."),
          sel: await there(true, 2, 5, "# myBig integers are sooo exact!"),
          noMerge: await there(false, 30, 30, "# myBig integers are sooo exact!"),
        };
        check(J(x13) === J({ before: ["# myBig integers are sooo exact!", 32, 32, 0], after: ["# Big integers are sooo exact!!", 2, 2, 0], at: ["# Big integers are sooo exact!.", 30, 30, 0],
          sel: ["# myBig integers are sooo exact!", 4, 7, 0], noMerge: ["# myBig integers are sooo exact!", 30, 30, 0] }),
          "X13: the editor: a change made there only moves the caret with the text before it (William's case), not after it or at it; a selection's ends stay on their text; no merge: the offset kept: " + J(x13));
        // X14: a save's answer moves the editor's base to what it saved, so its own edit coming back inside a change
        // from elsewhere is not merged in again (the cutover's residual (a): mergeTextAt from a base older than this
        // device's acked save would double it).  "m" typed and saved (answered), "y" typed after it and not yet saved,
        // then the store's next revision: the saved "m" and a "!" from elsewhere.  By the rules: base "# mBig…",
        // here "# myBig…" (caret 4, after "y"), there "# mBig…!": one "m", one "y", the "!", the caret still 4
        const T0 = "# Big integers are sooo exact";
        await fake(true, [["p", T0]]);
        const acked = await A.ev(`(async () => { const c = T.edNb.cells()[0]; T.edNb.setInput(c, "# mBig integers are sooo exact"); T.edNb.flush(); await T.edNb.saved(); return T.edStore.doc.cells[0].code; })()`);
        await A.call("edType", "p", "# myBig integers are sooo exact", 4, 4);
        await A.call("edPush", [["p", "# mBig integers are sooo exact!"]]);
        const s14 = await st();
        const x14 = { acked, text: s14.texts[0][1], sel: [s14.sel?.start, s14.sel?.end], copies: s14.copies, said: s14.said.length };
        check(J(x14) === J({ acked: "# mBig integers are sooo exact", text: "# myBig integers are sooo exact!", sel: [4, 4], copies: 0, said: 0 }),
          "X14: the editor: a save's answer moves its base, so its own saved edit coming back with a change from elsewhere is not doubled: " + J(x14));
        // X10: a merge whose base this device can't give completely (a version its journal records that its live history
        // doesn't hold) waits: the real store's mergeRemote reaches mergeBaseOf's refusal and says so ("a change from
        // elsewhere waits"); nothing written, nothing sent; once the version is here, the next arrival merges (BASE-1;
        // the test review's R-XO-1: a phantom journal row stopped B's history before the merge, so this hides a held version
        // from the graph for B's merges instead)
        const ND = "33333333-2222-4333-8444-5555555555fa";
        await A.call("open", ND, [["da", "D0"], ["db", "E0"]]);
        await A.call("kick", ND);
        await settle();
        await B.call("kick", ND, true);
        await settle();
        await B.call("open", ND);
        await B.call("hideVersion", ND, true);
        const [brD0, bjD0] = [await B.call("record", ND), await B.call("journal", ND)];
        const [bw0, bh0] = [await B.call("warnCount"), await B.call("hiddenCount")];
        await A.call("edit", ND, [["da", "D1"], ["db", "E0"]]);
        await settle();
        const headD = CLOUD ? null : ref.controls.doc(ACCOUNT, ND)?.head;
        await settle();
        const [brD1, bjD1] = [await B.call("record", ND), await B.call("journal", ND)];
        const headD1 = CLOUD ? null : ref.controls.doc(ACCOUNT, ND)?.head;
        const [bwD, bhD] = [await B.call("warnsFrom", bw0), (await B.call("hiddenCount")) - bh0];
        const waited = bwD.filter((w) => w.includes("sync: a change from elsewhere waits:")).length;
        await B.call("hideVersion", ND, false);
        await A.call("edit", ND, [["da", "D2"], ["db", "E0"]]);
        await settle();
        await settle();
        const brD2 = await B.call("record", ND);
        check(bhD >= 1 && waited >= 1 && bwD.every((w) => !w.includes("not merged") || w.includes("a change from elsewhere waits:")) && brD1.codes === brD0.codes && brD1.j === brD0.j && bjD1.lrows === bjD0.lrows && headD1 === headD && brD2.codes === J([["da", "D2"], ["db", "E0"]]), "X10: a merge whose base isn't all here waits: B's merge refused by mergeBaseOf, saying so, B's record and journal unchanged, nothing sent; once it is, the next arrival merges: " + J({ hidden: bhD, waited, warns: bwD, before: brD0.codes, waiting: brD1.codes, lrows: [bjD0.lrows, bjD1.lrows], head: [headD, headD1], after: brD2.codes }));
        // X11: the notebook open in A's page when its synced history starts, an unsaved edit in that page, the other device's
        // change to another cell: both kept, once each, on both.  (Starting on an open page stamps the record at the synced
        // root (its j the root's), so this isn't fix (a)'s shape: that shape, a record whose j predates the root, comes from a
        // store started with no page and no save since, and is case 2, which fails without the root as the base)
        const NR = "33333333-2222-4333-8444-5555555555fb";
        await A.call("open", NR, [["ra", "r0"], ["rb", "s0"]]);
        await A.call("close", NR);
        await A.call("mount", NR);
        await A.call("mountWatch");
        await A.call("typeUnsaved", "ra", "r0!", 3, 3);
        await A.call("kick", NR);
        await settle();
        const rj = await A.call("journal", NR), rr = await A.call("record", NR);
        await B.call("kick", NR, true);
        await settle();
        await B.call("open", NR);
        await B.call("edit", NR, [["ra", "r0"], ["rb", "s1"]]);
        for (let i = 0; i < 3; i++) await settle();
        const er = await ed(A);
        await sleep(900);
        await A.call("kick", NR);
        for (let i = 0; i < 4; i++) await settle();
        const brR = await B.call("record", NR);
        check(rj.start && J(er.texts) === J([["ra", "r0!"], ["rb", "s1"]]) && er.copies === 0 && brR.codes === J([["ra", "r0!"], ["rb", "s1"]]), "X11: a notebook open in A's page when its sync starts, an unsaved edit there and B's change to another cell: both kept, once each, on both: " + J({ recordJ: rr.j, from_j: rj.start?.from_j, A: er.texts, B: brR.codes }));
        // X12: every journal store open on both devices has the editor's merge, so the conflict-copy fallback is never
        // taken while a notebook syncs
        const [ma, mb2] = [await A.call("everyJournalStoreMerges"), await B.call("everyJournalStoreMerges")];
        check(ma.all && mb2.all, "X12: every journal store has the editor's merge (no conflict copy while syncing): " + J({ A: ma, B: mb2 }));
      } catch (e) {
        check(false, "X: the case stopped: " + String(e?.message ?? e).slice(0, 300));
      }
      while (results.length < before + XCHECKS) check(false, "X: not reached");
    }
  }

  // X13. Typed on A and A's page asked to go away at once (a simulated beforeunload, as a reload within the save's half
  // second sends it): the page asks to confirm leaving; declined, it stays, and the edit is saved on A and reaches B
  {
    const NK = "33333333-2222-4333-8444-5555555555e9";
    try {
      await A.call("open", NK, [["ka", "k0"], ["kb", "kb0"]]);
      await A.call("kick", NK);
      await settle();
      await A.call("close", NK);
      await A.call("mount", NK);
      await B.call("kick", NK, true);
      await settle();
      await B.call("mount", NK);
      // (typed as a person types: the notebook asks only after the person's own input)
      if (!(await A.call("focus", "ka"))) throw new Error("no cell ka on A to type in");
      await A.input("k1 typed, then a reload asked");
      const asked = await A.call("leaveAsked");
      await sleep(900);
      await A.call("kick", NK);
      for (let i = 0; i < 3; i++) await settle();
      const [ra, eb, ha, hb, again] = [await A.call("record", NK), await B.call("editor"), await A.call("head", NK), await B.call("head", NK), await A.call("leaveAsked")];
      const want = [["ka", "k1 typed, then a reload asked"], ["kb", "kb0"]];
      check(asked === true && again === false && ra.codes === J(want) && J(eb.texts) === J(want) && ha !== null && ha === hb,
        "X13: typed and a reload asked at once (simulated): the page asks to stay; declined, the edit saved on A and on B, and then nothing to ask: " + J({ asked, again, A: ra.codes, B: eb.texts, heads: [ha, hb] }));
    } catch (e) {
      check(false, "X13: the case stopped: " + String(e?.message ?? e).slice(0, 300));
    }
  }

  progress("case 14");
  // (the whole case within a budget that ends before the run's deadline: past it, or on a throw, this case records
  // a failed check and the run goes on to print every verdict)
  const budget14 = Math.min(CASE14_MS, DEADLINE_MS - (Date.now() - t0) - 30_000);
  const LATECASE = Symbol("late");
  // (a failed check ends the case there (recorded first): the rest depends on it, and a mutant's run stays short)
  const STOP14 = Symbol("stop");
  const need14 = (ok, what) => { check(ok, what); if (!ok) throw STOP14; };
  let D14 = null;
  const case14 = async () => {
    // 14. The real owners: one device (D), two pages of one browser context, each with its own
    // SyncOwner and SyncClient on the namespace's sender lock, against this reference server (device D's session, through
    // the front).  The board page's owner already holds (sync turned on with the Sync panel's button, the journal active
    // from an earlier load) and carries notebooks (followDocSync); the notebook page's owner waits while the switch turns
    // on there (enableDocSync).  B (the minimal socket) gets the notebook and its edits, and B's edits reach the notebook
    // page, all through the board's connection; then the board page closes (its owner suspended, as pagehide does) and the
    // notebook page's owner takes the lock by itself: both directions again, nothing connected by hand
    const { browserContextId: dctx } = await send("Target.createBrowserContext");
    const D1 = await pageIn("D1", dctx), D2 = await pageIn("D2", dctx);
    D14 = { D1, D2 };
    // (every await of this case bounded: a hung page call ends as this case's failed check, its
    // verdict printed, never as the run's deadline)
    const LATE14 = Symbol("late");
    const bound14 = (p, ms) => {
    p.catch(() => {});
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r(LATE14), Math.max(1, ms)); });
    return Promise.race([p, late]).finally(() => clearTimeout(timer));
  };
    const read14 = async (p, what = "no answer in 10 s") => { const v = await bound14(p, 10_000).catch((e) => ({ error: String(e?.message ?? e).slice(0, 200) })); return v === LATE14 ? { codes: `(${what})` } : v; };
    const ownerOf = async (P) => { const v = await bound14(P.ev("T.ownerState()"), 10_000); return v === LATE14 ? { late: true } : v; };
    const waitOwner = async (P, ok, ms = 20_000) => { let st; for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok((st = await ownerOf(P)))) return st; return st; };
    const N14 = "14141414-2222-4333-8444-555555555555";
    need14((await D1.call("ownerOpen", "D", true)) === true, "14: device D's journal active (an earlier load of the notebook page); the board page's owner started");
    const on14 = await D1.call("turnOn");
    need14(on14.holder === true && on14.state === "synced", "14: sync turned on with the Sync panel's button: the board page's owner holds the sender lock and syncs: " + J(on14));
    await D1.call("boardFollow");
    const b14 = await waitOwner(D1, (st) => st.holder && st.state === "synced" && st.connected >= 1);
    need14(b14.holder && b14.connected >= 1, "14: the board page (followDocSync): its owner's client made again with a DocSync, connected, the holder still: " + J(b14));
    need14((await D2.call("ownerOpen", "D", false)) === true && (await D2.call("clientRunning", 15_000)) === true, "14: the notebook page's owner runs a client");
    const w14 = await ownerOf(D2);
    need14(w14.holder === false && (await ownerOf(D1)).holder === true, "14: …that waits for the lock the board page holds: " + J(w14));
    const en14 = await D2.call("nbEnable", N14, [["a", "d0"]]);
    await sleep(1000);
    const [d1a, d2a] = [await ownerOf(D1), await ownerOf(D2)];
    need14(en14.out === "on" && en14.on && en14.synced && en14.writer && d1a.holder && !d2a.holder && d2a.connected === 0, "14: the notebook page's switch on, its notebook the synced writer; the board still holds, the notebook page's owner still waits, its DocSync never connected: " + J({ en14, d1a, d2a }));
    // (each wait bounded at 45 s, so a failing case prints its own checks well before the run's deadline; the product
    // assertion is unchanged: B's pull is kicked too, but only a notebook the board's DocSync sent can arrive)
    const settle14 = async () => { await Promise.all([D1.call("idle"), D2.call("idle"), B.call("idle")]); };
    const until14 = async (f, ms = 45_000) => {
      for (const end = Date.now() + ms; Date.now() < end; ) {
        // (one settle and one read, raced against what is left of the 45 s: a call that hangs ends the wait)
        const v = await bound14((async () => { await settle14(); return f(); })(), end - Date.now()).catch(() => null);
        if (v === LATE14) return null;
        if (v) return v;
      }
      return null;
    };
    // (case 14 once failed here: the board's DocSync connected before this notebook's synced history started (in the
    // switch's reopen, before any save was told), so nothing kicked it until an edit; now the notebook page's `on` makes
    // the board's DocSync kick every notebook started.  Asserted before any edit and with no reconnect)
    const got14 = await until14(async () => { await B.call("kick", N14, true); const j = await B.call("journal", N14); return j?.start ? j : null; });
    need14(!!got14?.start, "14: the notebook made in the notebook page reaches B before any edit and with no reconnect, sent on the board page's connection (the notebook page's owner waiting)");
    const bo14 = await read14(B.call("open", N14));
    need14(bo14.codes === J([["a", "d0"]]), "14: …B's record is it: " + J(bo14));
    need14((await D2.call("editOnly", N14, [["a", "d1"]])) === true, "14: the notebook page (its owner waiting) saves an edit");
    const br14 = await until14(async () => { const r = await B.call("record", N14); return r?.codes === J([["a", "d1"]]) ? r : null; }) ?? (await read14(B.call("record", N14)));
    need14(br14?.codes === J([["a", "d1"]]) && (await ownerOf(D1)).holder && !(await ownerOf(D2)).holder, "14: …it reaches B through the board page's connection, the board still holding: " + br14?.codes);
    await B.call("edit", N14, [["a", "d1"], ["b", "e1"]]);
    const dr14 = await until14(async () => { const r = await D2.call("record", N14); return r?.codes === J([["a", "d1"], ["b", "e1"]]) ? r : null; }) ?? (await read14(D2.call("record", N14)));
    need14(dr14?.codes === J([["a", "d1"], ["b", "e1"]]) && dr14.mark === null, "14: B's edit arrives in the notebook page through the board page's connection: " + J(dr14));
    // (another `on` (a notebook page reloaded): the holder kicks every started notebook again: nothing changes, nothing
    // is stopped or sent twice over (a kick runs one flight per notebook, and an acked notebook has nothing unsent))
    need14((await D2.call("postOn")) === true, "14: a second notebook page's `on`");
    await settle14();
    await sleep(500);
    await settle14();
    const [rb14, rd14, st14] = [await read14(B.call("record", N14)), await read14(D2.call("record", N14)), await read14(D1.call("stopped"))];
    need14(rb14.codes === J([["a", "d1"], ["b", "e1"]]) && rd14.codes === rb14.codes && J(st14) === "{}", "14: …is safe: both records unchanged, nothing stopped on the board's DocSync: " + J({ B: rb14.codes, D2: rd14.codes, stopped: st14 }));
    // (the board page closes: its owner suspended for good, its client and lock let go)
    await D1.call("closeOwner");
    const t14 = await waitOwner(D2, (st) => st.holder && st.state === "synced" && st.connected >= 1);
    need14(t14.holder && t14.connected >= 1 && t14.state === "synced", "14: the board page closed: the notebook page's owner takes the lock by itself, and its DocSync is connected: " + J(t14));
    need14((await D2.call("editOnly", N14, [["a", "d3"], ["b", "e1"]])) === true, "14: the notebook page saves an edit");
    const br14b = await until14(async () => { const r = await B.call("record", N14); return r?.codes === J([["a", "d3"], ["b", "e1"]]) ? r : null; }) ?? (await read14(B.call("record", N14)));
    need14(br14b?.codes === J([["a", "d3"], ["b", "e1"]]), "14: …it reaches B on the notebook page's own connection: " + br14b?.codes);
    await B.call("edit", N14, [["a", "d3"], ["b", "e4"]]);
    const dr14b = await until14(async () => { const r = await D2.call("record", N14); return r?.codes === J([["a", "d3"], ["b", "e4"]]) ? r : null; }) ?? (await read14(D2.call("record", N14)));
    need14(dr14b?.codes === J([["a", "d3"], ["b", "e4"]]), "14: …and B's next edit arrives in it: " + dr14b?.codes);
    const w14b = [...(await D1.call("warnings")), ...(await D2.call("warnings"))];
    need14(w14b.length === 0, "14: no warnings on either page: " + J(w14b).slice(0, 300));

  };
  const run14 = case14();
  run14.catch(() => {});
  let timer14;
  // (tagged as case 13's: a throw of any value is recorded, the budget's expiry too, STOP14 not counted again)
  const r14 = await Promise.race([run14.then(() => ({ ok: true }), (e) => ({ ok: false, e })), new Promise((r) => { timer14 = setTimeout(() => r(LATECASE), Math.max(1, budget14)); })]).finally(() => clearTimeout(timer14));
  if (r14 === LATECASE) check(false, `14: the case didn't finish within its ${Math.round(budget14 / 1000)} s budget, at step: ${step}`);
  else if (!r14.ok && r14.e !== STOP14) check(false, "14: the case stopped: " + String(r14.e?.message ?? r14.e).slice(0, 300));
  // (case 14 not finished (a failed check, a throw or its budget): what it needs to be diagnosed, every page question
  // bounded at 10 s, every line through doc-sync-diag.mjs: each page's turn-on phases (the last one completed), owner
  // state, panel text, what the panel said, and warnings; the pages' console; the sync requests still waiting, the
  // sockets open, and the front's last 60 lines)
  if (r14 === LATECASE || !r14.ok) {
    const NO = Symbol("no answer");
    const ask = async (P, expr) => Promise.race([P.ev(expr).catch((e) => ({ [NO]: String(e?.message ?? e) })), sleep(10_000).then(() => ({ [NO]: "no answer in 10 s" }))]);
    if (!D14) emit.text("diag14: ", "the pages weren't made");
    else for (const [n, P] of Object.entries(D14)) {
      const info = await ask(P, "T.turnInfo ? T.turnInfo() : null");
      if (info?.[NO]) emit.text(`diag14: ${n} turnOn: `, info[NO]);
      else {
        emit.phases(`diag14: ${n} turnOn phases: `, info?.phases);
        emit.text(`diag14: ${n} panel: `, info?.panel ?? "(none)");
        emit.text(`diag14: ${n} said: `, J(info?.said ?? []), 600);
      }
      const st = await ask(P, "T.owner ? T.ownerState() : null");
      if (st?.[NO]) emit.text(`diag14: ${n} owner: `, st[NO]); else emit.owner(`diag14: ${n} owner: `, st);
      const w = await ask(P, "T.warnings()");
      emit.text(`diag14: ${n} warnings: `, w?.[NO] ?? J(w), 600);
    }
    emit.text("diag14: ", `the pages' console warnings and errors: ${pageConsole.length}${pageConsole.length > 40 ? " (the last 40)" : ""}`);
    for (const l of pageConsole.slice(-40)) emit.text("diag14:   ", l);
    emit.waiting("diag14: ", [...proxyOpen].map(([k, { method, path, t }]) => ({ k, method, path, ms: Date.now() - t })));
    emit.counts("diag14: ", [...sockOpen], sockN, proxyN);
    emit.recent("diag14: ", 60);
  }
  // (case 14's traced calls (the Sync panel's status reads on its pages), whatever the outcome: each call's stages
  // and byte receipt, every page question bounded at 10 s)
  if (D14) for (const P of Object.values(D14)) {
    const tr = await Promise.race([P.ev("T.traceDump ? T.traceDump() : []").catch(() => []), sleep(10_000).then(() => [])]);
    for (const x of tr ?? []) if (x.kind) emit.stage(x.call, x.kind, x.detail); else emit.pageBytes(x.call, x.bytes, x.sha);
  }
  progress("case E");
  // E. End-to-end encryption on the wire (doc-seal.ts; opt-in, with a fixture key provider, as no page has one yet):
  // devices E and F of the account, each given the document key generations k-1 and k-2 (k-1 seals), and G given
  // only k-2; A and B away.  Each check below that refuses a page says the whole page was left unapplied.
  await A.call("disconnect");
  await B.call("disconnect");
  const E2E_ACCT = "e2e-acct-1", GENS = [{ cekId: "k-1", keyEpoch: 5, fill: 0x11 }, { cekId: "k-2", keyEpoch: 5, fill: 0x22 }];
  const Ed = await device("E"), Fd = await device("F"), Gd = await device("G");
  await Ed.call("useKeys", E2E_ACCT, GENS, 0);
  await Fd.call("useKeys", E2E_ACCT, GENS, 0);
  await Gd.call("useKeys", E2E_ACCT, GENS.slice(1), 0);
  await Ed.call("connect", "E", ACCOUNT);
  await Fd.call("connect", "F", ACCOUNT);
  const efIdle = async () => { for (let i = 0; i < 3; i++) await Promise.all([Ed.call("idle"), Fd.call("idle")]); };
  // E-1: E's new notebook reaches F, and F's edit reaches E; what the server stores is ciphertext
  const NE = "e2e00000-0000-4000-8000-000000000001";
  await Ed.call("open", NE, [["a", "SECRET-E1"]]);
  await Ed.call("kick", NE);
  await efIdle();
  if (!CLOUD) {
    const bodies = (ref.controls.doc(ACCOUNT, NE)?.batches ?? []).map((b) => Buffer.from(b.body));
    check(bodies.length >= 1 && bodies.every((b) => b[0] === 1 && !b.includes("SECRET")), "E-1: what the server stores of a sealed notebook is its slices (format 0x01), with none of its text: " + J({ batches: bodies.length, first: bodies.map((b) => b[0]) }));
  }
  const fo = await Fd.call("open", NE);
  check(fo.codes === J([["a", "SECRET-E1"]]), "E-1: …F, given its key generation, pulls and opens it: " + fo.codes);
  check(await Fd.call("edit", NE, [["a", "SECRET-E1"], ["b", "SECRET-F1"]]) === true, "E-1: F's edit saved");
  await efIdle();
  const er = await Ed.call("record", NE);
  check(er.codes === J([["a", "SECRET-E1"], ["b", "SECRET-F1"]]), "E-1: …and F's sealed edit reaches E: " + er.codes);
  // E-2: a page of two sealed batches whose LAST slice is damaged (its chain made again, as a server that edits its
  // pages would; on the reference server, whose stored chain the front reads): F stops "e2e" and applies neither
  if (!CLOUD) {
  await Fd.call("disconnect");
  for (const code of ["SECRET-E2", "SECRET-E3"]) { await Ed.call("edit", NE, [["a", code], ["b", "SECRET-F1"]]); await Ed.call("idle"); }
  const fj2 = await Fd.call("journal", NE), fr2 = await Fd.call("record", NE);
  tamper.F = "slice-last";
  await Fd.call("connect", "F", ACCOUNT);
  await Fd.call("kick", NE);
  await Fd.call("idle");
  tamper.F = null;
  const [fs2, fj2b, fr2b] = [await Fd.call("stopped"), await Fd.call("journal", NE), await Fd.call("record", NE)];
  check(fs2[NE]?.code === "e2e" && J(fj2b.cursor) === J(fj2.cursor) && fr2b.codes === fr2.codes, "E-2: a pulled page whose last sealed slice fails to open stops the notebook (e2e) before any of the page is applied: its cursor and record unchanged: " + J({ stop: fs2[NE], before: fj2.cursor?.after, after: fj2b.cursor?.after }));
  // E-3: a slice whose prefix names another generation F lists (k-2 for k-1): refused, nothing applied
  const NE3 = "e2e00000-0000-4000-8000-000000000003";
  await Fd.call("disconnect");
  await Ed.call("open", NE3, [["a", "SECRET-E3"]]);
  await Ed.call("kick", NE3);
  await Ed.call("idle");
  tamper.F = "prefix-gen";
  await Fd.call("connect", "F", ACCOUNT);
  await Fd.call("kick", NE3, true);
  await Fd.call("idle");
  tamper.F = null;
  const [fs3, fj3] = [await Fd.call("stopped"), await Fd.call("journal", NE3)];
  check(fs3[NE3]?.code === "e2e" && !fj3.cursor, "E-3: a slice whose prefix is edited to another generation the device lists is refused (e2e): never applied, no cursor: " + J({ stop: fs3[NE3], cursor: fj3.cursor }));
  }
  // E-4: G lists only k-2, and the notebook is sealed under k-1: refused, never another generation tried
  const NE4 = "e2e00000-0000-4000-8000-000000000004";
  await Ed.call("open", NE4, [["a", "SECRET-E4"]]);
  await Ed.call("kick", NE4);
  await Ed.call("idle");
  await Gd.call("connect", "G", ACCOUNT);
  await Gd.call("kick", NE4, true);
  await Gd.call("idle");
  const [gs4, gj4] = [await Gd.call("stopped"), await Gd.call("journal", NE4)];
  check(gs4[NE4]?.code === "e2e" && /declare/.test(gs4[NE4]?.detail ?? "") && !gj4.cursor, "E-4: a device that doesn't list the generation a slice names refuses it (e2e: a generation the document doesn't declare), nothing applied: " + J(gs4[NE4]));
  // E-5: a patch sent unsealed (A, which has no keys) reaches F, which has: refused, nothing applied
  const NE5 = "e2e00000-0000-4000-8000-000000000005";
  await A.call("connect", "A", ACCOUNT);
  await A.call("open", NE5, [["a", "plain"]]);
  await A.call("kick", NE5);
  await A.call("idle");
  await A.call("disconnect");
  await Fd.call("kick", NE5, true);
  await Fd.call("idle");
  const [fs5, fj5] = [await Fd.call("stopped"), await Fd.call("journal", NE5)];
  check(fs5[NE5]?.code === "e2e" && !fj5.cursor, "E-5: an unsealed patch reaching a device with keys is refused (e2e), never applied: " + J(fs5[NE5]));
  for (const d of [Ed, Fd, Gd]) await d.call("disconnect");

  progress("case K");
  // K. The same with each device's own key provider (doc-keys.ts, as a page gives one): fixture epochs, and one
  // declaration store the devices share (the front's, standing for the sealed index). H and I hold epochs 1 and 2;
  // J holds only epoch 1. No device is given a generation: each comes from the store.
  const KFILLS = { 1: 0x51, 2: 0x52, 3: 0x53 };
  const Hd = await device("H"), Id = await device("I"), Jd = await device("J");
  await Hd.call("useDocKeys", E2E_ACCT, KFILLS);
  await Id.call("useDocKeys", E2E_ACCT, KFILLS);
  await Jd.call("useDocKeys", E2E_ACCT, { 1: KFILLS[1] });
  await Hd.call("connect", "H", ACCOUNT);
  await Id.call("connect", "I", ACCOUNT);
  const hiIdle = async () => { for (let i = 0; i < 3; i++) await Promise.all([Hd.call("idle"), Id.call("idle")]); };
  // (a stored slice's generation: its format byte, then the cekId field and the key epoch)
  const genOf = (b) => { const n = b.readUInt32BE(1); return { format: b[0], cekId: b.subarray(5, 5 + n).toString(), keyEpoch: Number(b.readBigUInt64BE(5 + n)) }; };
  // K-1: H's new notebook declares one generation, which I finds in the store and opens; I's edit adds none
  const NK = "e2e00000-0000-4000-8000-0000000000a1";
  await Hd.call("open", NK, [["a", "SECRET-K1"]]);
  await Hd.call("kick", NK);
  await hiIdle();
  const d1 = decls.filter((d) => d.document === NK);
  check(d1.length === 1 && d1[0].keyEpoch === 1 && d1[0].head === "h1" && Buffer.from(d1[0].wrappedCek, "base64").length === 60 && !J(d1[0]).includes("SECRET"), "K-1: H's first sealing declares one generation of epoch 1 at the chain's head, its key only wrapped (60 bytes): " + J(d1.map((d) => [d.keyEpoch, d.head])));
  if (!CLOUD) {
    const gens = (ref.controls.doc(ACCOUNT, NK)?.batches ?? []).map((b) => Buffer.from(b.body)).map((b) => ({ ...genOf(b), plain: b.includes("SECRET") }));
    check(gens.length >= 1 && gens.every((g) => g.format === 1 && g.cekId === d1[0]?.cekId && g.keyEpoch === 1 && !g.plain), "K-1: the server stores only slices sealed under that generation, none of the text: " + J(gens));
  }
  const ko = await Id.call("open", NK);
  check(ko.codes === J([["a", "SECRET-K1"]]), "K-1: …I, given no generation, finds it in the declarations and opens the notebook: " + ko.codes);
  check(await Id.call("edit", NK, [["a", "SECRET-K1"], ["b", "SECRET-I1"]]) === true, "K-1: I's edit saved");
  await hiIdle();
  const hr = await Hd.call("record", NK);
  check(hr.codes === J([["a", "SECRET-K1"], ["b", "SECRET-I1"]]) && decls.filter((d) => d.document === NK).length === 1, "K-1: …and I's sealed edit reaches H under the same generation, no second declared: " + hr.codes);
  // K-2: the chain moves to epoch 2 (as a device's removal moves it): the next edit declares a generation of epoch 2,
  // which I opens beside the old one
  await Hd.call("setChain", "h2", 2);
  await Id.call("setChain", "h2", 2);
  check(await Hd.call("edit", NK, [["a", "SECRET-K2"], ["b", "SECRET-I1"]]) === true, "K-2: H's edit after the new epoch saved");
  await hiIdle();
  const d2 = decls.filter((d) => d.document === NK);
  check(d2.length === 2 && d2[1].keyEpoch === 2 && d2[1].head === "h2" && d2[1].cekId !== d2[0].cekId, "K-2: the first sealing at the new epoch declares a new generation of epoch 2 at the new head: " + J(d2.map((d) => [d.keyEpoch, d.head])));
  if (!CLOUD) {
    const last = (ref.controls.doc(ACCOUNT, NK)?.batches ?? []).map((b) => genOf(Buffer.from(b.body))).at(-1);
    check(last?.keyEpoch === 2 && last.cekId === d2[1]?.cekId, "K-2: the server's newest slice names that generation: " + J(last));
  }
  const ir = await Id.call("record", NK);
  check(ir.codes === J([["a", "SECRET-K2"], ["b", "SECRET-I1"]]), "K-2: …and I opens it beside the old generation's patches: " + ir.codes);
  // K-3: J holds only epoch 1: the notebook's epoch-2 slice is refused (e2e), never applied with a guessed key
  await Jd.call("setChain", "h2", 2);
  await Jd.call("connect", "J", ACCOUNT);
  await Jd.call("kick", NK, true);
  await Jd.call("idle");
  check(!(await Jd.call("stopped"))[NK], "K-3: …not stopped at the first try: the keys may only not be had yet");
  // (asked again a few times, then stopped)
  for (let i = 0; i < 100 && !(await Jd.call("stopped"))[NK]; i++) await sleep(100);
  const [js3, jr3] = [await Jd.call("stopped"), await Jd.call("record", NK)];
  check(js3[NK]?.code === "e2e" && /epoch 2's keys/.test(js3[NK]?.detail ?? "") && !(jr3?.codes ?? "").includes("SECRET-K2"), "K-3: a device without epoch 2's keys refuses the notebook's epoch-2 slice (e2e), and never shows that edit: " + J(js3[NK]));
  // K-4: keys that can't be read for a moment (no answer): the notebook isn't stopped, neither sending nor receiving, and
  // goes on by itself
  const Ld = await device("L");
  await Ld.call("useDocKeys", E2E_ACCT, KFILLS);
  await Ld.call("setChain", "h2", 2);
  await Ld.call("connect", "L", ACCOUNT);
  await Ld.call("unreadNext", 4);
  await Ld.call("kick", NK, true);
  const now4 = async (d) => (await d.call("record", NK).catch(() => null))?.codes ?? "";
  // (all that is on the server read, then the notebook opened: its record is made from that)
  for (let i = 0; i < 100 && ((await Ld.call("unreadLeft")) || !(await Ld.call("journal", NK)).cursor); i++) await sleep(100);
  await Ld.call("idle");
  await Ld.call("open", NK);
  const [ls4, lr4, left4] = [await Ld.call("stopped"), await now4(Ld), await Ld.call("unreadLeft")];
  check(!ls4[NK] && lr4 === J([["a", "SECRET-K2"], ["b", "SECRET-I1"]]) && left4 === 0, "K-4: keys not read for a moment: the notebook is asked for again, and comes: " + J([ls4[NK], lr4, left4]));
  // (a new epoch, whose keys the next sealing asks for)
  for (const d of [Hd, Ld]) await d.call("setChain", "h3", 3);
  await Ld.call("unreadNext", 3);
  check(await Ld.call("edit", NK, [["a", "SECRET-K2"], ["b", "SECRET-L4"]]) === true, "K-4: L's edit saved");
  for (let i = 0; i < 100 && !(await now4(Hd)).includes("SECRET-L4"); i++) await sleep(100);
  check((await now4(Hd)).includes("SECRET-L4") && !(await Ld.call("stopped"))[NK] && (await Ld.call("unreadLeft")) === 0, "K-4: …and one that couldn't be sealed at once goes: " + J([await now4(Hd), (await Ld.call("stopped"))[NK], await Ld.call("unreadLeft")]));
  // K-5: a sealing whose keys never come: asked for a few times, then the notebook stops and says so, its edit kept
  await Ld.call("setChain", "h4", 4);
  check(await Ld.call("edit", NK, [["a", "SECRET-K2"], ["b", "SECRET-L5"]]) === true, "K-5: L's edit saved");
  for (let i = 0; i < 100 && !(await Ld.call("stopped"))[NK]; i++) await sleep(100);
  const ls5 = (await Ld.call("stopped"))[NK];
  check(ls5?.code === "e2e" && /epoch 4's keys/.test(ls5.detail ?? "") && (await now4(Ld)).includes("SECRET-L5") && !(await now4(Hd)).includes("SECRET-L5"), "K-5: stopped, said, the edit here: " + J([ls5, await now4(Ld)]));
  for (const d of [Hd, Id, Jd, Ld]) await d.call("disconnect");

  progress("case C");
  // C. A cleared notebook, opened on a device that has never synced it: the server's seq keeps counting across a
  // clear, so the new epoch begins at its root's seq; a device with no cursor asks for epoch 1, is told the epoch the
  // notebook is in, and reads that epoch from its root, chained from the epoch's seed at that seq. A device with a
  // cursor in the old epoch still stops ("epoch"), as before (a clear's handling there is 2c-4's)
  if (!CLOUD) {
    const NC = "c1ea0000-0000-4000-8000-000000000001";
    await A.call("connect", "A", ACCOUNT);
    await A.call("open", NC, [["a", "CLEAR-1"]]);
    await A.call("kick", NC);
    await A.call("idle");
    await A.call("edit", NC, [["a", "CLEAR-2"]]);
    await A.call("idle");
    const d0 = ref.controls.doc(ACCOUNT, NC);
    // (the clear: its root is the notebook's first patch again, as its client's next, after a gap in seq)
    const b1 = d0.batches[0], env1 = JSON.parse(b1.envs)[0], client = env1.id.slice(12);
    const c0 = ref.controls.clients(ACCOUNT, NC)[client];
    const t = (parseInt(c0.last_id.slice(0, 11), 36) + 1000).toString(36).padStart(11, "0");
    const root = { ...env1, id: `${t}_${client}`, cseq: c0.next_cseq, parents: [] };
    const cleared = await A.call("raw", { t: "clear", owner: await accountHash(ACCOUNT), doc: NC, expect_head: { epoch: d0.epoch, seq: d0.head },
      root: { patches: [root], body: Buffer.from(b1.body).subarray(0, env1.size).toString("base64") }, fgen: { [client]: c0.fgen } });
    const d1 = ref.controls.doc(ACCOUNT, NC);
    check(cleared?.t === "ack" && d1.epoch === d0.epoch + 1 && d1.batches.length === 1 && d1.batches[0].seq > 1, "C-1: the notebook cleared on the server: a new epoch whose root's seq continues the old count: " + J({ ack: cleared?.t, code: cleared?.code, epoch: d1?.epoch, seqs: d1?.batches.map((b) => b.seq) }));
    const Nd = await device("N");
    await Nd.call("connect", "N", ACCOUNT);
    await Nd.call("kick", NC, true);
    await Nd.call("idle");
    const [ns, nj, nr] = [await Nd.call("stopped"), await Nd.call("journal", NC), await Nd.call("open", NC)];
    check(!ns[NC] && nj.cursor?.epoch === d1.epoch && nj.cursor?.after === d1.batches[0].seq && nr?.codes === J([["a", "CLEAR-1"]]), "C-2: a device that never synced it opens the cleared notebook: told its epoch, read from the root's seq, chained from the epoch's seed: " + J({ stop: ns[NC], cursor: nj.cursor && { epoch: nj.cursor.epoch, after: nj.cursor.after }, codes: nr?.codes }));
    await A.call("kick", NC);
    await A.call("idle");
    const as = await A.call("stopped");
    check(as[NC]?.code === "epoch", "C-3: the device with a cursor in the old epoch stops (epoch), as before: " + J(as[NC]));
    // C-4: the argument C-2 rests on: only the epoch's first batch chains from the seed, so a page served without it
    // (the root dropped, the rest as stored) fails the check on a device with no cursor, nothing applied
    check(await Nd.call("edit", NC, [["a", "CLEAR-3"]]) === true, "C-4: N's edit in the new epoch saved");
    await Nd.call("idle");
    check((ref.controls.doc(ACCOUNT, NC)?.batches.length ?? 0) === 2, "C-4: …stored after the root, in the new epoch");
    const Qd = await device("Q");
    await Qd.call("connect", "Q", ACCOUNT);
    tamper.Q = "drop-first";
    await Qd.call("kick", NC, true);
    await Qd.call("idle");
    tamper.Q = null;
    const [qs, qj] = [await Qd.call("stopped"), await Qd.call("journal", NC)];
    check(qs[NC]?.code === "chain" && !qj.cursor, "C-4: a page of the cleared epoch without its root fails the chain on a device with no cursor (chain), nothing applied: " + J({ stop: qs[NC], cursor: qj.cursor }));
    // C-5: a device whose cursor was dropped (its synced history kept) is a device with no cursor: A, stopped at the
    // clear (C-3), reads the cleared epoch from its root and on to N's edit
    check(await A.call("dropCursor", NC) === true, "C-5: A's cursor dropped, its synced history kept");
    await A.call("kick", NC);
    await A.call("idle");
    const [as5, aj5] = [await A.call("stopped"), await A.call("journal", NC)];
    const d5 = ref.controls.doc(ACCOUNT, NC);
    check(!as5[NC] && aj5.cursor?.epoch === d5.epoch && aj5.cursor?.after === d5.head, "C-5: …reads the cleared epoch from its root to its head, not stopped: " + J({ stop: as5[NC], cursor: aj5.cursor && { epoch: aj5.cursor.epoch, after: aj5.cursor.after }, head: d5.head }));
    // C-6: a clear across a digit boundary: the old epoch's last seq 99,999, the root's 100,000 (the reference server's
    // own counter set ahead, as a document with that many batches would have it); seqs are numbers, never text
    const NC6 = "c1ea0000-0000-4000-8000-000000000006";
    // (Q away while NC6 is made and cleared: a device that has never synced it)
    await Qd.call("disconnect");
    await Nd.call("open", NC6, [["a", "DIGITS-1"]]);
    await Nd.call("kick", NC6);
    await Nd.call("idle");
    const e0 = ref.controls.doc(ACCOUNT, NC6), eb = e0.batches[0], eenv = JSON.parse(eb.envs)[0], ecl = eenv.id.slice(12);
    ref.accounts.get(ACCOUNT).docs.get(NC6).seq = 99_999;
    const ec = ref.controls.clients(ACCOUNT, NC6)[ecl];
    const et = (parseInt(ec.last_id.slice(0, 11), 36) + 1000).toString(36).padStart(11, "0");
    const ecleared = await Nd.call("raw", { t: "clear", owner: await accountHash(ACCOUNT), doc: NC6, expect_head: { epoch: e0.epoch, seq: e0.head },
      root: { patches: [{ ...eenv, id: `${et}_${ecl}`, cseq: ec.next_cseq, parents: [] }], body: Buffer.from(eb.body).subarray(0, eenv.size).toString("base64") }, fgen: { [ecl]: ec.fgen } });
    const e1 = ref.controls.doc(ACCOUNT, NC6);
    await Qd.call("connect", "Q", ACCOUNT);
    await Qd.call("kick", NC6, true);
    await Qd.call("idle");
    const [qs6, qj6, qo6] = [await Qd.call("stopped"), await Qd.call("journal", NC6), await Qd.call("open", NC6)];
    check(ecleared?.t === "ack" && e1.batches[0]?.seq === 100_000 && !qs6[NC6] && qj6.cursor?.after === 100_000 && qo6?.codes === J([["a", "DIGITS-1"]]), "C-6: a clear across a digit boundary (root at seq 100,000): a device with no cursor reads it, chained from the seed at 100,000: " + J({ ack: ecleared?.t, code: ecleared?.code, root: e1.batches[0]?.seq, stop: qs6[NC6], after: qj6.cursor?.after, codes: qo6?.codes }));
    for (const d of [A, Nd, Qd]) await d.call("disconnect");
  }

  // V. A notebook synced in the clear before the account's key chain started: the server refuses its id for good
  // (`plain_doc`). It is kept here in full, its unsent edit too, said as one that can't sync, and asked for once a
  // connection, never in a loop; a device that has only its Files entry is told the same. A document the server just
  // doesn't have (no reason given) is no such notebook: it goes up as ever
  progress("case V");
  if (!CLOUD) {
    const NP = "91a10000-0000-4000-8000-000000000001", NEW = "91a10000-0000-4000-8000-000000000002";
    const Pd = await device("P"), Rd = await device("R2");
    await Pd.call("connect", "P", ACCOUNT);
    await Pd.call("open", NP, [["a", "PLAIN-1"]]);
    await Pd.call("kick", NP);
    await Pd.call("idle");
    await Pd.call("edit", NP, [["a", "PLAIN-2"]]);
    await Pd.call("idle");
    await Pd.call("disconnect");
    await Pd.call("edit", NP, [["a", "PLAIN-3"]]);
    const [j0, r0] = [await Pd.call("journal", NP), await Pd.call("record", NP)];
    check(j0.lrows === 1 && ref.controls.doc(ACCOUNT, NP).batches.length === 2, "V-1: two versions on the server in the clear, a third not sent: " + J({ unsent: j0.lrows, batches: ref.controls.doc(ACCOUNT, NP).batches.length }));
    // (the chain's start marks what is there as plain; the chain itself isn't this case's, whose DocSync has no keys)
    ref.controls.setChain(ACCOUNT, { account: "c".repeat(64), head: "a".repeat(64), generation: 1, signers: new Map() });
    ref.controls.setChain(ACCOUNT, null);
    await Pd.call("askedOf", NP);
    await Pd.call("connect", "P", ACCOUNT);
    for (let i = 0; i < 4; i++) { await Pd.call("kick", NP); await Pd.call("idle"); }
    const got = await Pd.call("askedOf", NP);
    const [s1, j1, r1, e1] = [await Pd.call("stopped"), await Pd.call("journal", NP), await Pd.call("record", NP), await Pd.call("events")];
    check(s1[NP]?.code === "plain_doc", "V-2: the server's plain_doc stops the notebook under that name: " + J(s1[NP]));
    check(got.length === 1 && got[0] === "pull", "V-2: …asked for once, though kicked four times more: no loop: " + J(got));
    check(J(j1) === J(j0) && J(r1) === J(r0) && r1.codes === J([["a", "PLAIN-3"]]), "V-2: …its text, its unsent edit, its versions and its cursor all as they were: " + J({ codes: r1.codes, unsent: j1.lrows }));
    check(!e1.some((e) => e.doc === NP && e.t === "ack" && e.patch === j0.slot.last), "V-2: …its unsent edit never acknowledged");
    check(await Pd.call("edit", NP, [["a", "PLAIN-4"]]) === true && (await Pd.call("record", NP)).codes === J([["a", "PLAIN-4"]]), "V-3: it is edited and saved here as before");
    await Pd.call("open", NEW, [["a", "NEW-1"]]);
    await Pd.call("kick", NEW);
    await Pd.call("idle");
    check(!(await Pd.call("stopped"))[NEW] && ref.controls.doc(ACCOUNT, NEW)?.batches.length === 1, "V-4: a new notebook, which the server doesn't have either, goes up");
    await Rd.call("connect", "R2", ACCOUNT);
    await Rd.call("kick", NP, true);
    await Rd.call("idle");
    const [s2, j2] = [await Rd.call("stopped"), await Rd.call("journal", NP)];
    check(s2[NP]?.code === "plain_doc" && !j2.start, "V-5: a device with only its Files entry is told the same, nothing started there: " + J(s2[NP]));
    for (const d of [Pd, Rd]) await d.call("disconnect");
  }

  } // (part 2 ends)
  censusAt("cases-done");
  if (!emit.failures(results, errors)) {
    emit.ok(results.length);
    if (process.env.SHOW) emit.show(results);
    code = 0;
  }
  // (Chrome closed through its own protocol: it ends its own processes, so none is left for a subreaper to adopt)
  await Promise.race([send("Browser.close"), sleep(5000)]);
  ws.close();
} catch (e) {
  emit.crash(e);
} finally {
  // (Chrome's exit waited for, at most 15 s; only if it is still running is its process group killed, and said)
  const exited = chrome.exitCode !== null || chrome.signalCode !== null
    || (await Promise.race([new Promise((ok) => chrome.once("exit", () => ok(true))), sleep(15_000).then(() => false)]));
  emit.text("browser: ", exited ? "exited by itself" : "still running after 15 s: its process group killed");
  if (!exited) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  front.stop(true);
  try { await cloud?.stop(); } catch {}
  await sleep(200);
  censusAt("browser-killed");
  for (const d of [profile, site]) rmSync(d, { recursive: true, force: true });
}
clearTimeout(deadline);
process.exit(code);
