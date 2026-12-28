// A14 (plan r3.1 + r3.2, CODE-CONDITIONS): reconnect after a reload; a lost connection is never silent; a chat Claude
// was in never falls back to the scripted demo. The page cases, run by test-agents-artifacts.mjs (its plain build).
// Each case has its own Chrome (a fresh profile), its own stand-in for sagebrush-agent and its own try, so one case's
// throw doesn't end the others. Every wait is bounded (10-20 s) and a timeout says the page's state (its address,
// load state, the bar's text, whether the record is there, the Connect control); the record's secret is never printed.
// The expiry cases run on a fixed clock: the page's Date.now reads localStorage "__sbclock", and timers over 60 s fire
// only when the test advances it (window.__sbAdvance), so no case depends on the wall clock.
import { randomBytes } from "node:crypto";
import { devtoolsPort, launchChrome } from "../test-port.mjs";
import { deadline, waitFor, WAIT_MS } from "../test-deadline.mjs";
import { plainBox } from "./plain-box.mjs";

const KEY = "sb-agent-reload-v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Every comparison resumes one grant, including the remembered grant moved between tabs.
// Its id owns the branches even when all the permissions match.
const canon = (g) => JSON.stringify({ id: g?.id, folders: g?.folders, write: g?.write, run: g?.run, expires: g?.expires });

// The copies (page.ts CONN; board's FINAL merged copy, c388b836), compared by full-string equality.
export const COPY = {
  lost: "Claude disconnected. Your chats are kept; Claude keeps their context while sagebrush-agent runs.",
  restoring: "Reconnecting to Claude…",
  merged: "Couldn't connect to sagebrush-agent on this computer. It may have stopped, this browser may need permission to reach it, or another page may be connected to it.",
  refused: "sagebrush-agent didn't accept this page's last connection, so it needs a new code. If sagebrush-agent was restarted, Claude's earlier context for these chats is gone; your chats are still here.",
  expired: "Claude's access expired.",
  discarded: "Claude's earlier connection was for another page or workspace, so it needs a new code.",
  unusable: "This page's earlier connection to Claude couldn't be used, so it needs a new code.",
  kept: "Claude was connected to this page earlier.",
  elsewhere: "Claude is connected to another page. Use that page, or close it and Reconnect here.",
  otherTab: "Claude is connected in another tab of this browser. Use that tab, or close it and Connect here with the new link sagebrush-agent prints.",
  released: "This tab let go of Claude because another tab of this browser asked for it. Your chats here are kept.",
  notHere: "Claude couldn't be connected here with your remembered access. Your chats and draft are kept; try again, or Connect with a new link.",
  hint: "Not connected: Connect Claude to send",
};

// ---- the stand-in for sagebrush-agent (0.3.0, lib/server.mjs at cc11a8a): one paired page at a time (a second upgrade
// gets 409 before the upgrade while a page is paired, :136); the session secret from a code hello, a session hello
// checked against it; a refused hello answered, then the socket closed (:192-193); chats by conversation. Unlike it,
// the code here stays valid (it's single use there, :188): the cases that pair again use the same one.
export function fakeAgent({ name = "Claude", client = "claude-agent-sdk", features, log } = {}) {
  const A = { secret: randomBytes(32).toString("base64url"), live: new Set(), rejected: 0, upgrades: 0, hellos: 0, notes: [], resume: new Map(), silent: false, port: 0, server: null, pending: new Map(), n: 0, page: null, delay: 0, busyHello: false, busied: 0, hold: false };
  const start = (port) => {
    A.server = Bun.serve({
      port,
      hostname: "127.0.0.1",
      fetch(req, srv) {
        if (new URL(req.url).pathname !== "/sagebrush") return new Response("not here", { status: 404 });
        // (as sagebrush-agent 0.3.0's verifyClient, lib/server.mjs:136 at cc11a8a: 409 while a page is PAIRED; with
        //  A.busyHello, as 0.8.12: let in, and refused at its hello as busy)
        if (A.page && !A.busyHello) { A.rejected++; return new Response("already paired", { status: 409 }); }
        return srv.upgrade(req) ? undefined : new Response("no", { status: 400 });
      },
      websocket: {
        open(ws) { A.upgrades++; A.live.add(ws); },
        message(ws, data) {
          const m = JSON.parse(String(data));
          if (m.method === "hello") {
            A.hellos++;
            if (A.silent) return; // (the 10 s bound: an agent that never answers)
            const p = m.params ?? {};
            if (A.busyHello && A.page && A.page !== ws) {
              A.busied++;
              ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "refused", data: { code: "refused", reason: "busy", message: "another page is paired with this agent" } } }));
              return void ws.close(1008, "refused");
            }
            const good = typeof p.code === "string" ? p.code === "123456" : p.session === A.secret;
            if (!good) {
              // (and the socket closed, as sagebrush-agent does after a refused hello: a new code can then connect)
              ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32001, message: "refused", data: { code: "refused", message: "unknown session: a new code is needed" } } }));
              return void ws.close(1008, "refused");
            }
            A.page = ws;
            const answer = () => ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocol: 1, agent: { name, client, version: "0.3.0" }, wants: { folders: ["/"], write: true, run: false }, ...(features ? { features } : {}), ...(log ? { log: { instance: log } } : {}), ...(typeof p.code === "string" ? { session: A.secret } : {}) } }));
            // (an answer held for A.delay ms: the attempt lasts past a rendering update, so focus effects are seen)
            if (A.delay > 0) setTimeout(answer, A.delay); else answer();
          } else if (m.id && A.pending.has(m.id)) {
            A.pending.get(m.id)(m);
            A.pending.delete(m.id);
          } else if (m.method) {
            A.notes.push(m);
            // (A.script: a test answers the chats' messages itself)
            if (A.script && m.method.startsWith("chat.")) return void A.script(m, (method, params) => ws.send(JSON.stringify({ jsonrpc: "2.0", method, params })));
            // (`log`: the run its log is of, in which it has nothing yet)
            if (m.method === "chat.resume" && log) ws.send(JSON.stringify({ jsonrpc: "2.0", method: "chat.replay", params: { conversation: m.params.conversation, instance: log, last: 0, running: [], reset: true, events: [], done: true } }));
            if (m.method === "chat.message") {
              const c = m.params.conversation;
              if (!A.resume.has(c)) A.resume.set(c, "resume-" + randomBytes(4).toString("hex"));
              const turn_id = "t-" + randomBytes(4).toString("hex");
              // (A.hold: the turn starts and stays running, as a long one does)
              for (const event of A.hold ? [{ type: "turn_started" }] : [{ type: "turn_started" }, { type: "text", text: "ok" }, { type: "turn_finished", outcome: "completed" }]) ws.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: { conversation: c, turn_id, event } }));
            }
          }
        },
        close(ws) { A.live.delete(ws); if (A.page === ws) A.page = null; },
      },
    });
    A.port = A.server.port;
  };
  start(0);
  A.grants = () => A.notes.filter((m) => m.method === "grant.changed" && Object.keys(m.params ?? {}).length > 0).map((m) => m.params);
  /** The grant after the n-th, once the stand-in has it (bounded): the page shows "Connected" when its allow() is done,
   * which can be before the stand-in has read that allow()'s grant.changed; null if none came. */
  A.newGrant = async (n, ms = 10000) => {
    const t = Date.now(), at0 = A.grants().length;
    while (A.grants().length <= n && Date.now() - t < ms) await sleep(25);
    console.log(`wait ${curCase} new-grant ${Date.now() - t} (had ${at0 - n} new at Connected)`);
    return A.grants().length > n ? A.grants().at(-1) : null;
  };
  A.messages = () => A.notes.filter((m) => m.method === "chat.message").map((m) => m.params);
  /** A round trip on the paired page's socket (a verb the page answers). */
  A.call = (method, params, ms = 5000) => new Promise((resolve) => {
    if (!A.page) return resolve({ none: true });
    const id = "s" + ++A.n;
    A.pending.set(id, resolve);
    A.page.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    setTimeout(() => { if (A.pending.has(id)) { A.pending.delete(id); resolve({ timeout: true }); } }, ms);
  });
  A.stop = () => { A.server.stop(true); A.live.clear(); A.page = null; };
  /** Started again on the same port, the same session (the agent back, as after its machine woke). */
  A.restart = () => start(A.port);
  /** sagebrush-agent forgot this page's session (as after a restart): a new secret, the chats' context gone. */
  A.forget = () => { A.secret = randomBytes(32).toString("base64url"); A.resume.clear(); };
  /** The page's socket closed by the agent's side (an involuntary loss for the page). */
  A.kick = async () => { for (const ws of [...A.live]) ws.close(1011, "gone"); for (let t = Date.now(); A.live.size && Date.now() - t < 5000; ) await sleep(20); };
  /** Is anything listening on the port? (a closed port, confirmed before an attempt) */
  A.listening = () => fetch(`http://127.0.0.1:${A.port}/`).then(() => true, () => false);
  A.quiet = async (ms = 3000) => { const h = A.hellos, u = A.upgrades, r = A.rejected; await sleep(ms); return A.hellos === h && A.upgrades === u && A.rejected === r; };
  return A;
}

// ---- the page's fixed clock and the witness of what the record was at the page's start (facts only, never the secret)
const CLOCK = `(() => {
  const K = "__sbclock", N = "__sbclockNext";
  try { const nx = localStorage.getItem(N); if (nx !== null) { localStorage.setItem(K, nx); localStorage.removeItem(N); } } catch {}
  const real = Date.now.bind(Date);
  Date.now = () => { const v = localStorage.getItem(K); return v === null ? real() : Number(v); };
  const st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window), long = new Map();
  let next = 1e9;
  window.setTimeout = (f, ms, ...a) => { if (typeof ms === "number" && ms > 60000) { const id = next++; long.set(id, { due: Date.now() + ms, f, a }); return id; } return st(f, ms, ...a); };
  window.clearTimeout = (id) => { if (long.has(id)) long.delete(id); else ct(id); };
  window.__sbAdvance = (t) => { localStorage.setItem(K, String(t)); for (const [id, x] of [...long]) if (x.due <= t) { long.delete(id); try { if (typeof x.f === "function") x.f(...x.a); } catch (e) { console.error(e); } } return long.size; };
})()`;
const WITNESS = `(() => {
  let raw = null;
  try { raw = sessionStorage.getItem(${JSON.stringify(KEY)}); } catch {}
  let r = null;
  try { r = raw === null ? null : JSON.parse(raw); } catch {}
  const keys = r && typeof r === "object" ? Object.keys(r).sort().join() : null;
  window.__a14seen = { present: raw !== null, keys, leftAt: r?.leftAt ?? null, expires: r?.grant?.expires, workspace: r?.workspace ?? null, page: r?.page ?? null, now: Date.now() };
})()`;
// (the case running now, for the timing lines below)
let curCase = "";
/** A dialog wait's time, printed on every call (not a check: "wait <case> <what> <ms>"), so its bound is measured. */
const timed = async (what, p) => { const ms = await p; console.log(`wait ${curCase} ${what} ${ms}`); return ms; };
// (test-only: the browser calls Workspace.open goes through, logged with their times since the page's start, so a
// timeout says which stage the open reached: a Web Lock requested and granted, an IndexedDB open and its outcome, the
// OPFS directory; read by P.state. No product code involved)
const STAGES = `(() => {
  const log = (window.__a14stages = []), t = () => Math.round(performance.now()), add = (s) => { if (log.length < 200) log.push(t() + " " + s); };
  const L = navigator.locks;
  if (L && L.request) {
    const req = L.request.bind(L);
    L.request = (name, ...a) => {
      const cb = a.length > 1 ? a[1] : a[0], opts = a.length > 1 ? a[0] : {};
      add("lock requested " + name + (opts && opts.ifAvailable ? " (ifAvailable)" : ""));
      const wrapped = async (lock) => { add("lock " + (lock ? "granted " : "unavailable ") + name); try { return await cb(lock); } finally { add("lock released " + name); } };
      return a.length > 1 ? req(name, opts, wrapped) : req(name, wrapped);
    };
  }
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = (name, ...a) => {
    const r = open(name, ...a);
    if (!String(name).startsWith("__a14probe")) {
      add("idb open " + name);
      r.addEventListener("success", () => add("idb success " + name));
      r.addEventListener("error", () => add("idb error " + name + " " + (r.error && r.error.name)));
      r.addEventListener("blocked", () => add("idb blocked " + name));
      r.addEventListener("upgradeneeded", () => add("idb upgradeneeded " + name));
    }
    return r;
  };
  const st = navigator.storage;
  if (st && st.getDirectory) { const gd = st.getDirectory.bind(st); st.getDirectory = () => { add("opfs getDirectory"); return gd().then((d) => (add("opfs directory"), d), (e) => { add("opfs error " + (e && e.name)); throw e; }); }; }
})()`;
// (test-only: the page's FIRST `n` opens of the workspace store each answered `ms` later: the real open is made then
// and its events passed on; the forced form of a slow first open, A14-22..24. window.__slowWs counts the delayed opens
// made, answered (success or error) and settled (an error, or its database closed), so a test waits for a late open
// to be over instead of assuming it is: the test review's 0bc37cc7, K14-e's A14-24 on a loaded host)
const SLOW_WS_OPEN = (ms, n = 1, db = "sagebrush-workspace") => `(() => {
  const open = indexedDB.open.bind(indexedDB);
  const st = (window.__slowWs = { made: 0, answered: 0, settled: 0 });
  let left = ${n};
  indexedDB.open = (name, ...a) => {
    if (left <= 0 || name !== "${db}") return open(name, ...a);
    left--;
    st.made++;
    const fake = new EventTarget(), EV = ["success", "error", "upgradeneeded", "blocked"];
    let real = null;
    for (const k of ["result", "transaction", "error", "readyState", "source"]) Object.defineProperty(fake, k, { get: () => (real ? real[k] : undefined) });
    for (const ev of EV) { let h = null; Object.defineProperty(fake, "on" + ev, { get: () => h, set: (f) => { h = f; } }); }
    setTimeout(() => {
      real = open(name, ...a);
      real.addEventListener("error", () => { st.answered++; st.settled++; });
      real.addEventListener("success", () => {
        st.answered++;
        const db = real.result, close = db.close.bind(db);
        db.close = () => { st.settled++; db.close = close; close(); };
      });
      for (const ev of EV) real.addEventListener(ev, (e) => { const h = fake["on" + ev]; if (h) h.call(fake, e); });
    }, ${ms});
    return fake;
  };
})()`;
const RECORD_KEYS = "agent,grant,leftAt,page,pairingId,port,session,v,workspace";

// ---- a browser: one Chrome, its CDP over the browser socket, pages attached in flat sessions
// (Chrome ended on every way out, a signal included: launchChrome, web/test-port.mjs)
/** `plain`: the message box is the plain one (plain-box.mjs). */
export async function browser({ args = [], plain = false } = {}) {
  const { chrome, profile, close } = launchChrome("sb-a14-", ["--headless", "--no-sandbox", "--disable-gpu", "--password-store=basic", "--remote-debugging-port=0", "--window-size=1280,900", ...args, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let ws;
  try {
    const port = await devtoolsPort(profile, undefined, { child: chrome });
    const ver = await waitFor("A14.browser", "DevTools version", (_, signal) => fetch(`http://127.0.0.1:${port}/json/version`, { signal }).then((r) => r.json()));
    ws = new WebSocket(ver.webSocketDebuggerUrl);
    await deadline("A14.browser", "DevTools WebSocket open", () => new Promise((r, reject) => { ws.onopen = r; ws.onerror = () => reject(new Error("DevTools WebSocket failed")); }));
    let n = 0;
    const waiting = new Map(), handlers = new Set();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
      else for (const h of handlers) h(m);
    };
    const B = { inputs: 0, handlers, plain };
    B.send = (method, params = {}, sessionId, ms = WAIT_MS) => {
      const id = ++n;
      return deadline("A14.send", `${method} ${params.expression ?? params.url?.split("#")[0] ?? ""}`, () => new Promise((r) => {
        waiting.set(id, r); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      }), ms).finally(() => waiting.delete(id));
    };
    B.attach = (targetId, o) => attach(B, targetId, o);
    /** A new tab (about:blank), attached, with its scripts, ready to navigate. */
    B.tab = async (o = {}) => B.attach((await B.send("Target.createTarget", { url: "about:blank" })).targetId, o);
    B.close = async () => { try { ws.close(); } catch {} await close(); };
    return B;
  } catch (error) {
    try { ws?.close(); } catch {}
    await close();
    throw error;
  }
}

async function attach(B, targetId, { clock = false, retry = false } = {}) {
  const { sessionId } = await B.send("Target.attachToTarget", { targetId, flatten: true });
  const P = { B, targetId, sessionId, loads: 0, leaves: null, came: new Map(), console: [], errors: [] };
  B.handlers.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Page.loadEventFired") { P.loads++; P.leaves = null; }
    // (the page itself asked for another load, not here yet: `P.open` may be called after Chrome told of it)
    else if (m.method === "Page.frameRequestedNavigation" && m.params.frameId === targetId) P.leaves = P.loads;
    // (each document as it comes, by Chrome's id of its load: how many load events there had been)
    else if (m.method === "Page.frameNavigated" && m.params.frame.id === targetId) P.came.set(m.params.frame.loaderId, P.loads);
    else if (m.method === "Runtime.consoleAPICalled") P.console.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    else if (m.method === "Runtime.exceptionThrown") P.errors.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
  });
  P.send = (method, params = {}, ms) => { if (/^Input\./.test(method)) B.inputs++; return B.send(method, params, sessionId, ms); };
  await P.send("Page.enable");
  if (B.plain) await plainBox(P.send);
  await P.send("Runtime.enable");
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  if (clock) await P.send("Page.addScriptToEvaluateOnNewDocument", { source: CLOCK });
  // (#1620: a loss is tried again by itself; the cases that follow it by hand, [Reconnect], turn that off, loopback only)
  if (!retry) await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("__sbnoretry", "1"); } catch {}` });
  else await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.removeItem("__sbnoretry"); } catch {}` });
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: WITNESS });
  // (the stage log only on request (A14_STAGES=1): it wraps the very calls it watches, so the default runs are unwrapped)
  if (process.env.A14_STAGES === "1") await P.send("Page.addScriptToEvaluateOnNewDocument", { source: STAGES });
  P.ev = async (expression, o = {}, ms = WAIT_MS) => {
    const r = await P.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...o }, ms);
    if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r?.result?.value;
  };
  P.state = () => P.ev(`(async () => ({ href: location.href.split("#")[0], readyState: document.readyState, bar: [document.querySelector('#conn-alert')?.textContent, document.querySelector('#conn-status')?.textContent, document.querySelector('#conn-act')?.hidden ? '' : document.querySelector('#conn-act')?.textContent].join(' | '), record: (() => { try { return sessionStorage.getItem(${JSON.stringify(KEY)}) !== null; } catch { return 'unreadable'; } })(), connect: document.querySelector('#connect')?.textContent ?? null, connectHidden: document.querySelector('#connect')?.hidden ?? null, wsError: document.querySelector('#ws-error')?.hidden === false ? document.querySelector('#ws-error-text')?.textContent : null, dialogs: [...document.querySelectorAll('.sbag-dlg h2')].map((h) => h.textContent), sinceLoad: Math.round(performance.now()), locks: await navigator.locks?.query?.().then((q) => ({ held: (q.held ?? []).map((l) => l.name + ':' + l.mode), pending: (q.pending ?? []).map((l) => l.name + ':' + l.mode) })).catch((e) => String(e)), dbs: await indexedDB.databases?.().then((d) => d.map((x) => x.name)).catch((e) => String(e)), stages: (window.__a14stages || []).slice(-40), idbProbe: await Promise.race([new Promise((res) => { try { const r = indexedDB.open('__a14probe_' + Date.now()); r.onsuccess = () => { r.result.close(); res('ok'); }; r.onerror = () => res('error: ' + (r.error?.name ?? '') + ' ' + (r.error?.message ?? '')); r.onblocked = () => res('blocked'); } catch (e) { res('threw: ' + e); } }), new Promise((res) => setTimeout(() => res('no answer in 5 s'), 5000))]), errors: undefined }))()`).then((s) => ({ ...s, errors: P.errors.slice(-3) }), (e) => ({ unreadable: String(e).slice(0, 200) }));
  P.until = async (expr, ms = WAIT_MS) => {
    const t = Date.now();
    await waitFor("A14.until", expr, (remaining) => P.ev(expr, {}, remaining), ms);
    // (how long it took, never 0: what is there at once isn't taken for what never came, where only that it came is asked)
    return Math.max(1, Date.now() - t);
  };
  P.load = async (go) => {
    const before = P.loads;
    // (`P.open` says how many load events there were as its page came: one of the page before isn't the one waited for)
    const at = await go(), from = typeof at === "number" ? at : before;
    await waitFor("A14.load", "page load event", () => P.loads !== from);
    await P.until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 20000);
  };
  // (Chrome answered a navigation: how many load events there were as its document came; null: a load of the page's own took
  //  its place; undefined: no document comes of it, such as a download)
  const there = async ({ loaderId, errorText }, leaves, ms) => {
    if (!loaderId || errorText) return leaves && errorText === "net::ERR_ABORTED" ? null : undefined;
    const loads = P.loads, end = Date.now() + ms; let other = null;
    // (the load event of the page before may still come between the answer and the document)
    while (!P.came.has(loaderId) && Date.now() < end && !(other !== null && Date.now() - other > 1000)) { if (P.loads !== loads) other ??= Date.now(); await sleep(5); }
    return P.came.get(loaderId) ?? null;
  };
  /** To `url`. A page may load itself again in the moment this is sent (who is signed in changed): its own load then takes
   *  this one's place, and Chrome never answers this call, or answers that it was aborted. Then it is sent again, once that
   *  load is there, for a minute in all. Done once the document asked for is there: how many load events there were by then.
   *  (No text here has the address: a pairing link has its code in it.) */
  P.open = async (url) => {
    let leaves = false; // (for all of it: Chrome may abort the next call too, after one that it never answered)
    for (const end = Date.now() + 60_000, left = () => Math.min(WAIT_MS, end - Date.now()); ; ) {
      if (left() <= 0) throw new Error(`A14.open: the page went on loading itself for a minute, and never went where it was sent`);
      let hear = () => {}, answered = null;
      const own = new Promise((r) => { const on = (n) => { leaves = true; r(n); }; if (P.leaves !== null) on(P.leaves); hear = (m) => { if (m.sessionId === sessionId && m.method === "Page.frameRequestedNavigation") on(P.loads); }; B.handlers.add(hear); });
      const asked = P.send("Page.navigate", { url }, left()).then((a) => { answered = a ?? {}; });
      try {
        const loads = await Promise.race([asked, own]);
        if (answered) { const at = await there(answered, leaves, left()); if (at !== null) return at; continue; }
        asked.catch(() => {});
        await waitFor("A14.open", "the page's own load", () => answered || P.loads !== loads, left());
        await Promise.race([asked, new Promise((r) => setTimeout(r, 1000))]);
        if (answered) { const at = await there(answered, leaves, left()); if (at !== null) return at; }
      } finally { B.handlers.delete(hear); }
    }
  };
  P.navigate = (url) => P.load(() => P.send("Page.navigate", { url }));
  P.reload = () => P.load(() => P.send("Page.reload", {}));
  P.key = async (key, extra = {}) => {
    const vk = { Enter: 13, Escape: 27, Tab: 9 }[key] ?? 0;
    await P.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: vk, ...(key === "Enter" ? { text: "\r" } : {}), ...extra });
    await P.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk, ...extra });
  };
  /** Text in the composer, typed at its end (the plain box's textarea comes on a click into its block; the Markdown
   *  editor, where the page has it, takes the box over). */
  P.draft = async (text) => {
    const box = `(document.querySelector('#editor textarea') ?? document.querySelector('#editor [contenteditable="true"]'))`;
    // (found in one step: the page may give the composer its textarea by itself between a look and a click (its boot
    //  focuses the composer, so the block it would click is gone); then there is nothing to click)
    for (const end = Date.now() + WAIT_MS; Date.now() < end; ) {
      const at = await P.ev(`(() => { if (${box}) return "typing"; const b = document.querySelector('#editor .mb-block'); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      if (at === "typing") break;
      if (at) for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
      await P.until(`!!${box}`, 2000).catch(() => {});
    }
    // (never there: what the page shows instead, and what a click in its place meets)
    if (!(await P.ev(`!!${box}`))) throw new Error("the message box didn't open for a click in it: " + JSON.stringify(await P.ev(`(() => { const e = document.querySelector('#editor'), r = e?.querySelector('.mb-block')?.getBoundingClientRect(), name = (x) => x && x.tagName + '#' + x.id + '.' + x.className, at = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { box: e?.outerHTML.slice(0, 900), rect: r && [r.x, r.y, r.width, r.height], page: [innerWidth, innerHeight], hit: [name(at), name(at?.parentElement)], open: [...document.querySelectorAll('dialog[open], :popover-open')].map((d) => name(d) + ': ' + d.textContent.slice(0, 200)), body: document.body.className, active: name(document.activeElement), visible: document.visibilityState, focused: document.hasFocus() }; })()`)));
    await P.ev(`(() => { const b = ${box}; b.focus(); if (b.isContentEditable) { const s = getSelection(); s.selectAllChildren(b); s.collapseToEnd(); } })()`);
    await P.send("Input.insertText", { text });
  };
  P.composer = () => P.ev(`(document.querySelector('#editor textarea')?.value ?? document.querySelector('#editor').textContent).trim()`);
  /** The fixed clock set to t before the page's first load: on a plain document of the site (not the app), so the app
   * loads once, on that clock. */
  P.clock = async (site, t) => {
    const before = P.loads;
    await P.send("Page.navigate", { url: `${site}/__a14-clock` });
    for (const t0 = Date.now(); P.loads === before && Date.now() - t0 < 10000; ) await sleep(50);
    await P.ev(`(localStorage.setItem('__sbclock', ${JSON.stringify(String(t))}), true)`);
  };
  P.sendState = () => P.ev(`(() => { const s = document.querySelector('#send'), h = document.querySelector('#send-hint'); return { ariaDisabled: s.getAttribute('aria-disabled'), disabled: s.disabled, describedby: s.getAttribute('aria-describedby'), hint: h.hidden ? null : document.querySelector('#send-hint-text').textContent, hintAct: h.hidden ? null : document.querySelector('#send-hint-act').textContent, active: document.activeElement === s ? 'send' : document.activeElement === document.body ? 'body' : document.activeElement?.closest('#editor') ? 'editor' : document.activeElement?.closest('#conn-bar') ? document.activeElement.id : (document.activeElement?.tagName ?? null) }; })()`);
  P.bar = () => P.ev(`(() => { const b = document.querySelector('#conn-bar'), a = document.querySelector('#conn-act'); return { on: b.classList.contains('on'), alert: document.querySelector('#conn-alert').textContent, status: document.querySelector('#conn-status').textContent, act: a.hidden ? null : a.textContent, actDisabled: a.disabled, actAriaDisabled: a.getAttribute('aria-disabled'), actBusy: a.getAttribute('aria-busy'), x: !document.querySelector('#conn-x').hidden }; })()`);
  P.users = () => P.ev(`document.querySelectorAll('.user').length`);
  P.turns = () => P.ev(`document.querySelectorAll('.turn').length`);
  P.seen = () => P.ev(`window.__a14seen`);
  P.nav = () => P.ev(`performance.getEntriesByType('navigation')[0]?.type ?? null`);
  P.connected = () => P.ev(`document.querySelector('#connect').textContent === 'Connected'`);
  return P;
}

/** Open the page with a pairing link, connect, and allow everything for `how` (chosen explicitly, never by default:
 * "page", "3600000" or "86400000"); `remember` ticks "Remember this agent"; `write` false grants read only. */
export async function pair(P, A, site, how = "page", remember = false, write = true) {
  await P.navigate(`${site}/agents/?pair=123-456&port=${A.port}`);
  // (30 s: under a full counted run's load the page's first load and its dialog can take longer than 15 s)
  await timed("pair-dialog", P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect')`, 30000));
  if (process.env.A14_STAGES === "1") {
    // (the first workspace-store open, requested to success, from the stage log: the margin under its 15 s deadline)
    const d = await P.ev(`(() => { const L = window.__a14stages || [], at = (s) => { const x = L.find((l) => l.endsWith(s)); return x ? Number(x.split(" ")[0]) : null; }; const a = at("idb open sagebrush-workspace"), b = at("idb success sagebrush-workspace"); return a === null || b === null ? null : b - a; })()`);
    console.log(`wait ${curCase} ws-open ${d}`);
  }
  await P.ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect').click()`);
  return allowDialog(P, how, remember, write);
}
/** Connect from the header's Connect Claude (the person's own dialog: the code and the port typed in one field), then allow. */
async function connectDialog(P, A, how = "page", remember = false, write = true) {
  await P.ev(`document.querySelector('#connect').click()`);
  await timed("connect-dialog", P.until(`[...document.querySelectorAll('.sbag-dlg h2')].some((h) => h.textContent === 'Connect an agent')`, 30000));
  await P.ev(`(() => { const d = [...document.querySelectorAll('.sbag-dlg')].at(-1), [c] = d.querySelectorAll('input'); c.value = '123-456 ${A.port}'; [...d.querySelectorAll('button')].find((b) => b.textContent === 'Connect').click(); return true; })()`);
  return allowDialog(P, how, remember, write);
}
async function allowDialog(P, how, remember, write) {
  await timed("allow-dialog", P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`, 30000));
  const set = await P.ev(`(() => {
    const d = [...document.querySelectorAll('.sbag-dlg')].at(-1);
    const all = [...d.querySelectorAll('label')].find((l) => l.textContent.startsWith('Everything')).querySelector('input');
    all.checked = true; all.dispatchEvent(new Event('change'));
    const sel = d.querySelector('select'); sel.value = ${JSON.stringify(how)}; sel.dispatchEvent(new Event('change'));
    const rem = [...d.querySelectorAll('label')].find((l) => l.textContent.startsWith('Remember')).querySelector('input');
    if (${remember}) { rem.checked = true; rem.dispatchEvent(new Event('change')); }
    const w = [...d.querySelectorAll('label')].find((l) => l.textContent.startsWith('may change files')).querySelector('input');
    w.checked = ${write};
    const label = sel.selectedOptions[0].textContent;
    [...d.querySelectorAll('button')].find((b) => b.textContent === 'Allow').click();
    return label;
  })()`);
  await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
  return set;
}
/** A chat with a real agent turn in it (the no-demo marker set): a new chat, its first message, the agent's turn. */
async function chat(P, A) {
  const m0 = A.messages().length;
  await P.ev(`document.querySelector('#new').click()`);
  await P.until(`!!document.querySelector('[data-try]')?.offsetParent`);
  await P.ev(`document.querySelector('[data-try]').click()`);
  const t = Date.now();
  while (A.messages().length === m0 && Date.now() - t < 10000) await sleep(50);
  const conv = A.messages().at(-1)?.conversation;
  if (A.messages().length === m0 || !conv) throw new Error("no chat.message reached the agent\n  the page then: " + JSON.stringify(await P.state()));
  await P.until(`document.querySelectorAll('.turn').length > 0 && document.querySelector('#stop').hidden`);
  await sleep(500); // (the chats are saved 300 ms after a change)
  return conv;
}
/** The record, as this page holds it now: its facts (never the secret). */
const recordFacts = (P) => P.ev(`(() => { const raw = sessionStorage.getItem(${JSON.stringify(KEY)}); if (raw === null) return null; const r = JSON.parse(raw); return { keys: Object.keys(r).sort().join(), leftAt: r.leftAt ?? null, expires: r.grant?.expires, folders: r.grant?.folders, write: r.grant?.write, workspace: r.workspace, page: r.page, agent: r.agent }; })()`);

export async function runA14({ site, ok, want = () => true }) {
  const only = process.env.A14 ? new Set(process.env.A14.split(",")) : null;
  const run = async (id, body) => {
    if (only && !only.has(id)) return;
    curCase = id;
    let B = null, A = null;
    try {
      A = fakeAgent();
      B = await browser({ plain: true });
      await body(B, A);
    } catch (e) {
      ok(false, `${id}: the case ran to its end: ${String(e?.stack ?? e).slice(0, 900)}`);
    } finally {
      try { A?.stop(); } catch {}
      await B?.close().catch(() => {});
    }
  };
  if (!want("reconnect")) return;

  // A14-1 (+ A14-10): a reload reconnects silently with the same grant and the same conversation; no secret leaks
  await run("A14-1", async (B, A) => {
    const P = await B.tab();
    // (read only, though the agent asks to write: a restore that widened the grant would show, K14-e)
    const label = await pair(P, A, site, "page", false, false);
    const conv = await chat(P, A);
    const g1 = A.grants().at(-1);
    const { id, ...permissions } = g1;
    const other = (id?.startsWith("0") ? "1" : "0").repeat(32);
    ok(/^[0-9a-f]{32}$/.test(id) && canon(g1) !== canon(permissions) && canon(g1) !== canon({ ...permissions, id: other }), "A14-1: neither a missing nor a different branch owner is the same grant");
    const pre = await recordFacts(P);
    ok(label === "while this page is open (a reload, or coming back within 10 minutes, keeps it)" && g1?.write === false && pre && pre.write === false && pre.keys === RECORD_KEYS.replace("leftAt,", "") && pre.leftAt === null, "A14-1 precondition: the grant chosen explicitly ('while this page is open (a reload, or coming back within 10 minutes, keeps it)'); the record is written, exactly its keys, no leftAt while the page lives", { label, pre });
    const inputs = B.inputs, grants = A.grants().length, resume = A.resume.get(conv);
    const seen = { demo: false, other: [], status: new Set() };
    const t0 = Date.now();
    await P.send("Page.reload", {});
    let connectedAt = null;
    while (Date.now() - t0 < 10000) {
      const s = await P.ev(`(() => ({ who: document.querySelector('#who')?.textContent ?? '', info: document.querySelector('#who-info')?.textContent ?? '', alert: document.querySelector('#conn-alert')?.textContent ?? '', status: document.querySelector('#conn-status')?.textContent ?? '', connected: document.querySelector('#connect')?.textContent === 'Connected', ready: document.readyState === 'complete' && !!window.__a14seen }))()`).catch(() => null);
      if (s?.ready) {
        if (/scripted/.test(s.who + s.info)) seen.demo = true;
        if (s.alert) seen.other.push(s.alert);
        if (s.status) seen.status.add(s.status);
        if (s.connected && A.grants().length > grants) { connectedAt = Date.now() - t0; break; }
      }
      await sleep(25);
    }
    const nav = await P.nav();
    ok(connectedAt !== null && nav === "reload" && B.inputs === inputs, "A14-1: after the reload, 'Connected' within 10 s with no input event sent between the reload and it", { connectedAt, nav, inputs: B.inputs - inputs });
    ok(!seen.demo && seen.other.length === 0 && [...seen.status].every((t) => t === COPY.restoring), "A14-1: no bar ever shown (only the 'Reconnecting to Claude…' line, if any), and the scripted demo never shown", { demo: seen.demo, alerts: seen.other, status: [...seen.status] });
    const g2 = A.grants().at(-1);
    ok(g1 && g2 && canon(g1) === canon(g2) && A.grants().length === grants + 1, "A14-1: the full grant (id, folders, write, run, expires) is equal before and after", { g1, g2 });
    // the same chat's next message: Send, focused, Enter (the composer's own path), reaches the same conversation
    await P.draft("after the reload");
    await P.ev(`document.querySelector('#send').focus()`);
    const m0 = A.messages().length;
    await P.key("Enter");
    const t1 = Date.now();
    while (A.messages().length === m0 && Date.now() - t1 < 10000) await sleep(50);
    const m = A.messages().at(-1);
    ok(A.messages().length === m0 + 1 && m.conversation === conv && m.text === "after the reload" && A.resume.get(conv) === resume && A.resume.size === 1, "A14-1: a message in the same chat reaches the same conversation (the stand-in's resume id unchanged)", { conv: m?.conversation === conv, text: m?.text, sameResume: A.resume.get(conv) === resume });
    // A14-10: the secret is nowhere but the one record
    await P.until(`document.querySelectorAll('.turn').length >= 2 && document.querySelector('#stop').hidden`);
    await sleep(500);
    const sec = JSON.stringify(A.secret);
    const where = await P.ev(`(() => {
      const s = ${sec}, has = (t) => typeof t === 'string' && t.includes(s);
      const ls = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls.push(k + '=' + localStorage.getItem(k)); }
      const ss = []; for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (has(sessionStorage.getItem(k))) ss.push(k); }
      return { dom: has(document.documentElement.outerHTML), url: has(location.href) || performance.getEntriesByType('navigation').some((e) => has(e.name)) || has(JSON.stringify(history.state)), localStorage: has(ls.join('\\n')), sessionKeys: ss };
    })()`);
    const consoleHas = P.console.some((t) => t.includes(A.secret)) || P.errors.some((t) => t.includes(A.secret));
    // (an export of the chat: the page has none today; the chats' only form outside the page is localStorage, checked)
    ok(!where.dom && !where.url && !where.localStorage && !consoleHas && where.sessionKeys.length === 1 && where.sessionKeys[0] === KEY, "A14-10: the session secret is in none of the serialized DOM (attributes too), the console and the page's exceptions, the URL and history, localStorage (the chats); only in the one sessionStorage record", { ...where, console: consoleHas });
  });

  // A14-2: the daemon stops: the disconnected bar (alert); the draft and the focus stay; Send inert, described by the bar
  await run("A14-2", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    await P.draft("a draft kept");
    A.stop();
    await P.until(`document.querySelector('#conn-alert').textContent !== ''`);
    const bar = await P.bar(), st = await P.sendState(), draft = await P.composer();
    ok(bar.on && bar.alert === COPY.lost && bar.act === "Reconnect", "A14-2: the disconnected bar, role=alert, says the loss and offers [Reconnect]", bar);
    ok(draft === "a draft kept" && st.active === "editor", "A14-2: the draft is unchanged and the focus is still in the composer (the bar took none)", { draft, active: st.active });
    ok(st.ariaDisabled === "true" && st.disabled === false && st.describedby === "conn-alert", "A14-2: Send is aria-disabled (never disabled) and described by the bar", st);
  });

  // A14-3: the same browser: (a) a new tab has no record; (b) a copied window makes no silent attempt; (c) the copy's
  // record proves no reload of its own tab, so it isn't kept: it offers Connect (a new Allow), never a Reconnect with
  // the first tab's grant (decided Nov 19 2026: fail closed), and the first tab stays connected
  await run("A14-3a", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    await B.send("Target.closeTarget", { targetId: P.targetId });
    await A.quiet(500);
    const Q = await B.tab();
    const h0 = A.hellos;
    await Q.navigate(`${site}/agents/`);
    const quiet = await A.quiet(3000), seen = await Q.seen(), bar = await Q.bar();
    ok(!seen.present && quiet && A.hellos === h0 && !(await Q.connected()) && !bar.on, "A14-3a: a closed tab, then a NEW tab: no record, nothing reconnects, no bar", { seen, quiet, bar });
  });
  await run("A14-3bc", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    const pre = await recordFacts(P);
    const before = new Set((await B.send("Target.getTargets")).targetInfos.map((t) => t.targetId));
    const h0 = A.hellos, u0 = A.upgrades;
    // (a user gesture, as a person's click: headless Chrome blocks a popup without one)
    await P.ev(`(window.open(location.href), true)`, { userGesture: true });
    let info = null;
    for (let t = Date.now(); !info && Date.now() - t < 10000; await sleep(100)) info = (await B.send("Target.getTargets")).targetInfos.find((t) => t.type === "page" && !before.has(t.targetId)) ?? null;
    if (!info) throw new Error("the copied window never appeared");
    const Q = await B.attach(info.targetId);
    await Q.until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 20000);
    // (precondition: the opener held an exact record with no leftAt when it was copied; the copy's navigation)
    const nav = await Q.nav();
    await Q.until(`document.querySelector('#conn-status').textContent === ${JSON.stringify(COPY.otherTab)}`);
    const quiet = await A.quiet(3000), bar = await Q.bar();
    ok(pre && pre.keys === RECORD_KEYS.replace("leftAt,", "") && pre.leftAt === null && nav === "navigate", "A14-3b precondition: the opener's record is exact with no leftAt, and the copy's navigation is 'navigate'", { pre: !!pre, leftAt: pre?.leftAt, nav });
    ok(quiet && A.hellos === h0 && A.upgrades === u0 && bar.status === COPY.otherTab && bar.act === "Connect" && (await P.connected()), "A14-3b: the copy makes no silent attempt (no upgrade, no hello); it says the first tab has Claude and offers Connect, not Reconnect; the first tab stays connected (#1550)", { quiet, hellos: A.hellos - h0, bar });
    const r0 = A.rejected, h1 = A.hellos;
    await Q.ev(`document.querySelector('#conn-act').click()`);
    await Q.until(`[...document.querySelectorAll('.sbag-dlg h2')].some((h) => h.textContent === 'Connect an agent')`);
    await sleep(500);
    const rt = await A.call("workspace.list", { folder: "/" });
    const note = await Q.ev(`document.querySelector('.sbag-dlg .other-tab')?.textContent ?? null`);
    ok(A.rejected === r0 && A.hellos === h1 && A.live.size === 1 && !!rt.result && (await P.connected()) && note === COPY.otherTab, "A14-3c: the copy's Connect opens the Connect dialog (a new code and Allow), saying first that the other tab has Claude: no attempt with the first tab's grant, which stays connected", { rejected: A.rejected - r0, hellos: A.hellos - h1, live: A.live.size, rt: rt.result ? "answered" : rt });
  });

  // A14-3d (#1550): a NEW tab while the first has the agent: no record, no attempt; it says the other tab has Claude, and
  // its Connect says so too, instead of only asking for a link the agent hasn't printed; once the first tab is closed,
  // the new one stops saying so by itself
  await run("A14-3d", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    const Q = await B.tab();
    const h0 = A.hellos, u0 = A.upgrades;
    await Q.navigate(`${site}/agents/`);
    const said = await Q.until(`document.querySelector('#conn-status').textContent === ${JSON.stringify(COPY.otherTab)}`, 10000).then(() => true, () => false);
    const quiet = await A.quiet(1000), bar = await Q.bar();
    ok(said && quiet && A.hellos === h0 && A.upgrades === u0 && bar.status === COPY.otherTab && bar.act === "Connect" && !(await Q.connected()) && (await P.connected()), "A14-3d: a new tab while the first is connected says the other tab has Claude (no attempt, no hello); the first stays connected", { said, quiet, bar });
    // (#1688: meanwhile this tab isn't the scripted demo: its header says where Claude is, no preview banner, Send inert)
    // (the page has had no banner since #1953: none at all is "no preview banner", read as empty)
    const look = () => Q.ev(`({ who: document.querySelector('#who')?.textContent ?? null, banner: document.querySelector('#banner')?.textContent ?? '' })`);
    // (in a new chat of its own: one the demo could otherwise answer)
    const n0 = await Q.ev(`document.querySelectorAll('#threads .thread').length`);
    await Q.ev(`(document.querySelector('#new').click(), true)`);
    await Q.until(`document.querySelectorAll('#threads .thread').length === ${n0} + 1`);
    const l1 = await look(), st1 = await Q.sendState();
    ok(l1.who === "Claude in another tab" && !/scripted/.test(l1.who + l1.banner) && st1.ariaDisabled === "true" && st1.disabled === false, "A14-3d: meanwhile not the scripted demo: the header says 'in another tab', no preview banner, Send aria-disabled (#1688)", { ...l1, st1 });
    await Q.ev(`(document.querySelector('#connect').click(), true)`);
    await Q.until(`[...document.querySelectorAll('.sbag-dlg h2')].some((h) => h.textContent === 'Connect an agent')`);
    const note = await Q.ev(`document.querySelector('.sbag-dlg .other-tab')?.textContent ?? null`);
    ok(note === COPY.otherTab, "A14-3d: its Connect dialog says the same first", note);
    await Q.ev(`([...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Cancel').click(), true)`);
    await B.send("Target.closeTarget", { targetId: P.targetId });
    const gone = await Q.until(`document.querySelector('#conn-status').textContent === '' && !document.querySelector('#conn-bar').classList.contains('on')`, 10000).then(() => true, () => false);
    await Q.ev(`(document.querySelector('#connect').click(), true)`);
    await Q.until(`[...document.querySelectorAll('.sbag-dlg h2')].some((h) => h.textContent === 'Connect an agent')`);
    const after = await Q.ev(`document.querySelector('.sbag-dlg .other-tab')?.textContent ?? null`);
    ok(gone && after === null, "A14-3d: with the first tab closed, the new tab stops saying so by itself, and its Connect asks only for the link", { gone, after });
    const l2 = await look();
    ok(/scripted demo/.test(l2.who), "A14-3d: and then, in that new chat, it is the scripted demo again, as before the other tab (#1688)", l2);
  });

  // A14-3e ("Use Claude here", #1550; SEC move-connection r1 option A): a second tab takes over a connection that is
  // local and remembered, on the person's click only; the first lets go (never Revoke: the remembered grant stays) and
  // never takes it back by itself. A third document of the site records every message on the tabs' channel: only the
  // five exact strings, none with anything of the pairing. Every tab with the page's own retry on (it is one switch in
  // the shared localStorage): a let-go tab must not take Claude back even so.
  const CHANNEL = ["live?", "live", "remembered?", "remembered", "release"];
  const recorder = async (B) => {
    const R = await B.tab({ retry: true });
    // (a plain document of the site, not the app)
    const before = R.loads;
    await R.send("Page.navigate", { url: `${site}/__a14-clock` });
    for (const t0 = Date.now(); R.loads === before && Date.now() - t0 < 10000; ) await sleep(50);
    await R.ev(`(window.__msgs = [], window.__ch = new BroadcastChannel('sb-agents-live'), window.__ch.onmessage = (e) => __msgs.push(typeof e.data === 'string' ? e.data : JSON.stringify(e.data)), true)`);
    return { msgs: () => R.ev(`__msgs`), release: () => R.ev(`(window.__ch.postMessage('release'), true)`) };
  };
  await run("A14-3e", async (B, A) => {
    const R = await recorder(B);
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "3600000", true);
    const conv = await chat(P, A);
    const g1 = A.grants().at(-1);
    const Q = await B.tab({ retry: true });
    await Q.navigate(`${site}/agents/`);
    const offered = await Q.until(`document.querySelector('#conn-act').textContent === 'Use Claude here' && !document.querySelector('#conn-act').hidden`, 15000).then(() => true, () => false);
    const bar0 = await Q.bar();
    ok(offered && bar0.status === COPY.otherTab && (await P.connected()) && !(await Q.connected()), "A14-3e: a remembered local connection in the first tab: the second offers 'Use Claude here' (and nothing connects before the click)", { offered, bar0 });
    const h0 = A.hellos, n0 = A.grants().length;
    await Q.ev(`(document.querySelector('#conn-act').click(), true)`);
    const moved = await Q.until(`document.querySelector('#connect').textContent === 'Connected'`, 15000).then(() => true, () => false);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`, 10000).catch(() => {});
    const pb = await P.bar(), who = await Q.ev(`document.querySelector('#who-status').textContent`);
    const g2 = await A.newGrant(n0);
    ok(moved && !(await P.connected()) && pb.status === COPY.released && A.live.size === 1 && g2 && canon(g1) === canon(g2) && who.startsWith("connected with remembered access: "), "A14-3e: after the click the second tab is connected with exactly the remembered grant; the first let go and says it was asked (not that another tab connected)", { moved, pb, live: A.live.size, g1, g2, who });
    // (no reclaim: the first never connects again by itself, nor the agent sees another hello from it)
    await sleep(6000);
    ok(!(await P.connected()) && (await Q.connected()) && A.live.size === 1 && A.hellos === h0 + 1, "A14-3e: the first tab never takes Claude back by itself (6 s: no retry, no restore, no other hello)", { p: await P.connected(), hellos: A.hellos - h0 });
    // (the same chat goes on from the second tab: chat.resume's conversation)
    await Q.until(`[...document.querySelectorAll('#threads .thread')].length > 0`);
    await Q.ev(`(document.querySelectorAll('#threads .thread')[0].click(), true)`);
    await Q.draft("from the second tab");
    const m0 = A.messages().length;
    await Q.ev(`document.querySelector('#send').click()`);
    for (const t = Date.now(); A.messages().length === m0 && Date.now() - t < 10000; ) await sleep(50);
    ok(A.messages().at(-1)?.conversation === conv && A.messages().at(-1)?.text === "from the second tab", "A14-3e: a message from the second tab goes on in the same conversation", { conv: A.messages().at(-1)?.conversation === conv });
    // (the remembered grant is still there: never revoked by the release)
    const kept = await Q.ev(`new Promise((r) => { const q = indexedDB.open('sagebrush-workspace'); q.onsuccess = () => { try { const db = q.result, names = [...db.objectStoreNames]; r(names); } catch (e) { r(String(e)); } }; q.onerror = () => r('no db'); })`);
    const msgs = await R.msgs();
    ok(msgs.length > 0 && msgs.every((m) => CHANNEL.includes(m)) && msgs.includes("release") && !msgs.some((m) => m.includes(A.secret)), "A14-3e: every message on the channel is one of the five exact strings (nothing of the pairing)", { msgs: [...new Set(msgs)], kept });
  });
  await run("A14-3e-unremembered", async (B, A) => {
    const R = await recorder(B);
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    const Q = await B.tab({ retry: true });
    await Q.navigate(`${site}/agents/`);
    await Q.until(`document.querySelector('#conn-status').textContent === ${JSON.stringify(COPY.otherTab)}`, 15000);
    await sleep(3500);
    const bar = await Q.bar();
    await R.release();
    await R.release();
    await sleep(2000);
    ok(bar.act === "Connect" && (await P.connected()) && A.live.size === 1, "A14-3e: an unremembered connection: no 'Use Claude here' (Connect, as before), and a release on the channel leaves it connected", { bar, p: await P.connected() });
    ok((await R.msgs()).every((m) => CHANNEL.includes(m)), "A14-3e: (unremembered) only the exact strings on the channel", await R.msgs());
  });
  await run("A14-3e-forged", async (B, A) => {
    const R = await recorder(B);
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "3600000", true);
    await chat(P, A);
    const h0 = A.hellos;
    await R.release();
    await R.release();
    await P.until(`document.querySelector('#conn-status').textContent === ${JSON.stringify(COPY.released)}`, 10000).catch(() => {});
    const bar = await P.bar();
    await sleep(6000);
    const rem = await P.ev(`!document.querySelector('#conn-bar .remembered').hidden`);
    ok(bar.status === COPY.released && !(await P.connected()) && A.live.size === 0 && A.hellos === h0 && rem, "A14-3e: a forged (and repeated) release only disconnects: nothing connects anywhere, no retry loop; the remembered access is still offered", { bar, live: A.live.size, hellos: A.hellos - h0, rem });
    await P.ev(`(document.querySelector('#conn-remembered').click(), true)`);
    const back = await P.until(`document.querySelector('#connect').textContent === 'Connected'`, 15000).then(() => true, () => false);
    ok(back, "A14-3e: the person's own 'Use remembered access' connects that tab again (the grant was never revoked)");
  });
  await run("A14-3e-failed", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "3600000", true);
    await chat(P, A);
    const Q = await B.tab({ retry: true });
    await Q.navigate(`${site}/agents/`);
    await Q.until(`document.querySelector('#conn-act').textContent === 'Use Claude here'`, 15000);
    await Q.draft("a draft kept");
    // (this tab can't reach the agent: its socket refused, as a blocked local connection is)
    await Q.ev(`(window.WebSocket = class { constructor() { throw new Error('blocked here'); } }, true)`);
    const t0 = Date.now();
    await Q.ev(`(document.querySelector('#conn-act').click(), true)`);
    const said = await Q.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.notHere)}`, 15000).then(() => true, () => false);
    const took = Date.now() - t0, draft = await Q.composer();
    ok(said && took < 15000 && !(await Q.connected()) && draft === "a draft kept", "A14-3e: a takeover that can't connect ends within its bounded wait, says so, and keeps the draft (nothing said connected)", { said, took, draft });
  });
  await run("A14-3e-stale", async (B, A) => {
    // (#1706, the tests review's case: a retry queued from an older loss never takes back a newer connection that was
    //  let go. The older loss's first retry timer (RETRY_FIRST_MS, 1000 ms) is held; the person connects a newer
    //  remembered pairing from the Connect dialog; a release lets it go; then the held timer fires)
    const R = await recorder(B);
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "3600000", true);
    await chat(P, A);
    await P.ev(`(() => { window.__nativeTimeout = window.setTimeout; window.__wakes = []; window.setTimeout = (f, ms, ...args) => { if (ms === 1000) { __wakes.push(() => f(...args)); return __nativeTimeout(() => {}, 60000); } return __nativeTimeout(f, ms, ...args); }; return true; })()`);
    A.stop();
    await P.until(`window.__wakes.length > 0 && document.querySelector('#connect').textContent !== 'Connected'`, 10000);
    A.restart();
    await connectDialog(P, A, "3600000", true);
    ok(await P.connected(), "A14-3e precondition: a newer remembered pairing is connected while the older loss's retry is still queued");
    await R.release();
    await P.until(`document.querySelector('#conn-status').textContent === ${JSON.stringify(COPY.released)}`, 10000);
    const h = A.hellos;
    await P.ev(`(window.setTimeout = window.__nativeTimeout, window.__wakes.splice(0).forEach((f) => f()), true)`);
    await sleep(4000);
    ok(!(await P.connected()) && A.live.size === 0 && A.hellos === h, "A14-3e: a retry queued from an older loss doesn't take back a newer connection that was let go (#1706)", { connected: await P.connected(), live: A.live.size, extraHellos: A.hellos - h, bar: await P.bar() });
  });
  await run("A14-3e-turn", async (B, A) => {
    // (released while a turn runs: the first tab keeps its chat, ends nothing of the person's, throws nothing late, and
    //  doesn't take Claude back; the second is connected)
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "3600000", true);
    A.hold = true;
    await P.ev(`document.querySelector('#new').click()`);
    await P.until(`!!document.querySelector('[data-try]')?.offsetParent`);
    await P.ev(`document.querySelector('[data-try]').click()`);
    await P.until(`!document.querySelector('#stop').hidden`, 10000);
    const users = await P.users();
    const Q = await B.tab({ retry: true });
    await Q.navigate(`${site}/agents/`);
    await Q.until(`document.querySelector('#conn-act').textContent === 'Use Claude here'`, 15000);
    await Q.ev(`(document.querySelector('#conn-act').click(), true)`);
    const moved = await Q.until(`document.querySelector('#connect').textContent === 'Connected'`, 15000).then(() => true, () => false);
    await sleep(4000);
    ok(moved && !(await P.connected()) && (await P.users()) === users && users >= 1 && P.errors.length === 0 && A.live.size === 1, "A14-3e: released during a running turn: the first tab keeps its chat and throws nothing late, and stays let go; the second is connected", { moved, users, now: await P.users(), errors: P.errors.slice(0, 3), live: A.live.size });
    A.hold = false;
  });
  await run("A14-unsent", async (B, plain) => {
    // (a message that waited as the page closed, and an agent whose log no longer says whether it went: it stays, marked,
    //  and goes when the person presses its Send, once)
    const A = fakeAgent({ features: ["chat.resume"], log: "bbbbbbbbbbbbbbbb" });
    try {
      const P = await B.tab({ retry: true });
      const kept = { threads: [{ id: "c1", title: "Kept", entries: [{ kind: "user", id: "u1", text: "first", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T1", state: "completed", outcome: "completed", parts: [], tools: {}, attention: {}, started: 1, agent: "Claude" }, { kind: "user", id: "u2", text: "the waiting one", mode: "queued", time: 2 }], artifacts: [], applied_seq: 3, agent: true, agent_instance: "aaaaaaaaaaaaaaaa", agent_seq: 9, queue: ["u2"] }], current: "c1" };
      // (written as the next load begins, after this page's own save)
      await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!sessionStorage.__kept) { sessionStorage.__kept = "1"; localStorage.setItem("sagebrush-agents-preview-v1", ${JSON.stringify(JSON.stringify(kept))}); }` });
      await pair(P, A, site, "3600000", true);
      const row = `[...document.querySelectorAll('.user')].find((e) => /the waiting one/.test(e.textContent))`;
      await P.until(`/Not sent/.test(${row}?.textContent ?? '')`, 10000);
      await sleep(500);
      ok(A.messages().length === 0 && !(await P.ev(`/Queued/.test(${row}.textContent)`)), "A14-unsent: a message the agent can't say it has stays, marked not sent, and isn't sent by itself", A.messages());
      await P.ev(`[...${row}.querySelectorAll('button')].find((b) => b.textContent === 'Send').click()`);
      await sleep(1000);
      ok(A.messages().length === 1 && A.messages()[0].id === "u2" && !(await P.ev(`/Not sent|Queued/.test(${row}.textContent) || [...${row}.querySelectorAll('button')].some((b) => b.textContent === 'Send')`)), "A14-unsent: its Send sends it, once", { sent: A.messages(), row: await P.ev(`${row}.textContent`) });
    } finally { A.stop(); }
  });
  await run("A14-stop-touch", async (B, A) => {
    // (after a phone's stray Stop ended a turn: on a touch screen, Stop asks first; Keep going, or a tap elsewhere, stops
    //  nothing; Stop in the question stops the turn it was asked about, and no other)
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "3600000", true);
    await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    ok(await P.ev(`matchMedia("(pointer: coarse)").matches`), "A14-stop-touch: a touch screen (coarse pointer)");
    A.hold = true;
    const start = async () => {
      await P.ev(`document.querySelector('#new').click()`);
      await P.until(`!!document.querySelector('[data-try]')?.offsetParent`);
      await P.ev(`document.querySelector('[data-try]').click()`);
      await P.until(`!document.querySelector('#stop').hidden && document.querySelectorAll('.turn').length === 1`, 10000);
    };
    await start();
    const stops = () => A.notes.filter((m) => m.method === "chat.interrupt").length;
    const open = () => P.ev(`!!document.querySelector('.stop-confirm')`), running = () => P.ev(`!document.querySelector('#stop').hidden`);
    const ask = async () => { await P.ev(`document.querySelector('#stop').click()`); await P.until(`!!document.querySelector('.stop-confirm')`, 5000); };
    const press = (text) => P.ev(`[...document.querySelectorAll('.stop-confirm button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
    const focus = () => P.ev(`document.activeElement?.id || document.activeElement?.tagName`);
    const n0 = stops();
    await ask();
    const asked = await P.ev(`(() => { const b = document.querySelector('.stop-confirm'); return { text: b.textContent, buttons: [...b.querySelectorAll('button')].map((x) => x.textContent) }; })()`);
    await sleep(300);
    ok(/Stop this turn\?/.test(asked.text) && JSON.stringify(asked.buttons) === JSON.stringify(["Keep going", "Stop"]) && stops() === n0 && (await running()), "A14-stop-touch: Stop asks \"Stop this turn?\" (Keep going / Stop), and nothing is stopped yet", asked);
    // (Enter on the focused Keep going)
    await P.key("Enter");
    await sleep(300);
    const back = await focus();
    ok(!(await open()) && stops() === n0 && (await running()) && back === "stop", "A14-stop-touch: Keep going, by the keyboard: the question goes, nothing is sent, and the focus is on Stop again", { back, stops: stops() - n0 });
    await ask();
    await P.ev(`document.querySelector('#who')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
    await sleep(300);
    ok(!(await open()) && stops() === n0, "A14-stop-touch: a tap elsewhere: the question goes, nothing sent");
    // (Escape held until it repeats: the first press closes the question, the repeats stop nothing)
    await ask();
    for (const autoRepeat of [false, true, true]) await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, autoRepeat });
    await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(300);
    ok(!(await open()) && stops() === n0 && (await focus()) === "stop", "A14-stop-touch: Escape held down closes the question and stops nothing", { stops: stops() - n0, focus: await focus() });
    // (the window turned, then as narrow as a phone, with the question open: all of it stays in the window)
    const size = (width, height) => P.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await size(1024, 768);
    await ask();
    const seen = [];
    for (const [w, h] of [[1024, 768], [768, 1024], [390, 844], [320, 568]]) {
      await size(w, h);
      await sleep(200);
      seen.push(await P.ev(`(() => { const b = document.querySelector('.stop-confirm'); if (!b) return "gone"; const off = [b, ...b.children].filter((x) => { const r = x.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !r.width || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || !b.contains(top); }); return innerWidth + "x" + innerHeight + (off.length ? " out: " + off.map((x) => x.textContent).join("|") : " ok"); })()`));
    }
    ok(JSON.stringify(seen) === JSON.stringify(["1024x768 ok", "768x1024 ok", "390x844 ok", "320x568 ok"]), "A14-stop-touch: the window turned or narrowed with the question open: the question and both choices stay in it", seen);
    await press("Keep going");
    await size(1280, 900);
    // (another message queued; the turn ends with the question open, and the queued one's turn starts at once: the
    //  question was about the first turn, so it goes)
    const turnEvent = (conversation, turn_id, event) => A.page.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: { conversation, turn_id, event } }));
    const first = A.messages().at(-1).conversation;
    A.turns = await P.ev(`JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => { try { return Array.isArray(JSON.parse(localStorage.getItem(k)).threads); } catch { return false; } }))).threads.find((t) => t.id === ${JSON.stringify(first)}).entries.filter((e) => e.kind === "turn").map((e) => e.turn_id)`);
    await P.draft("and then this");
    await P.key("Enter", { modifiers: 1 });
    await P.until(`document.querySelector('#queued').textContent === '1 queued'`, 5000);
    await ask();
    const sent0 = A.messages().length;
    turnEvent(first, A.turns.at(-1), { type: "turn_finished", outcome: "completed" });
    await P.until(`document.querySelectorAll('.turn').length === 2`, 5000);
    await sleep(300);
    ok(A.messages().length === sent0 + 1 && (await running()) && !(await open()) && stops() === n0, "A14-stop-touch: the turn ends and a queued message's starts: the question about the first goes, and the second runs on", { sent: A.messages().length - sent0, open: await open(), stops: stops() - n0 });
    // (two chats running: the question asked in one goes when the other is shown, by the keyboard, no tap)
    await start();
    const second = A.messages().at(-1).conversation;
    await ask();
    await P.ev(`(document.querySelector('#threads .thread:not(.on)').focus(), document.activeElement.click(), true)`);
    await P.until(`document.querySelectorAll('.turn').length === 2`, 5000);
    ok(second !== first && (await running()) && !(await open()) && stops() === n0, "A14-stop-touch: another chat shown: the question about the first chat's turn goes", { open: await open(), stops: stops() - n0 });
    await ask();
    await sleep(500);
    await press("Stop");
    for (const end = Date.now() + 5000; Date.now() < end && stops() === n0;) await sleep(50);
    await sleep(200);
    const sent = A.notes.filter((m) => m.method === "chat.interrupt").slice(n0).map((m) => m.params.conversation);
    ok(JSON.stringify(sent) === JSON.stringify([first]) && !(await open()), "A14-stop-touch: Stop in the question: the turn it asked about is stopped (one chat.interrupt, for its chat)", sent);
    await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    A.hold = false;
  });
  await run("A14-stop-double", async (B, plain) => {
    // (a phone, where the row of buttons takes one line or two: the question never opens under the finger that tapped
    //  Stop, and a double tap there stops nothing)
    const steerable = fakeAgent({ features: ["chat.steer"] });
    try {
      for (const [who, A] of [["an agent that can't be steered", plain], ["one that can", steerable]]) {
        const P = await B.tab({ retry: true });
        const size = (width, height) => P.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
        await pair(P, A, site, "3600000", true);
        await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
        A.hold = true;
        await P.ev(`document.querySelector('#new').click()`);
        await P.until(`!!document.querySelector('[data-try]')?.offsetParent`);
        await P.ev(`document.querySelector('[data-try]').click()`);
        await P.until(`!document.querySelector('#stop').hidden && document.querySelectorAll('.turn').length === 1`, 10000);
        // (the clicks the taps make, so a tap that made none doesn't pass for one that did nothing)
        await P.ev(`(window.__clicks = [], addEventListener('click', (e) => __clicks.push(e.target.closest('.stop-confirm') ? 'question' : e.target.id), true), true)`);
        const stops = () => A.notes.filter((m) => m.method === "chat.interrupt").length;
        const center = (sel) => P.ev(`(() => { const r = ${sel}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
        const tap = async (at) => { await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] }); await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
        const red = `[...document.querySelectorAll('.stop-confirm button')].find((b) => b.textContent === 'Stop')`;
        for (const queued of [0, 1]) {
          if (queued) {
            await P.draft("and then this");
            await P.key("Enter", { modifiers: 1 });
            await P.until(`document.querySelector('#queued').textContent === '1 queued'`, 5000);
          }
          for (const [w, h] of [[390, 844], [360, 740], [320, 568]]) {
            await size(w, h);
            await sleep(200);
            const n0 = stops(), at = await center(`document.querySelector('#stop')`);
            await P.ev(`(__clicks.length = 0, true)`);
            await tap(at);
            const open = await P.until(`!!document.querySelector('.stop-confirm')`, 3000).then(() => true, () => false);
            const box = open && (await P.ev(`(() => { const b = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }; const s = b(document.querySelector('#stop')), y = b(${red}), q = b(document.querySelector('.stop-confirm')); const meet = (a, c) => a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b; return { apart: !meet(s, y) && !meet(s, q), inside: q.l >= 0 && q.t >= 0 && q.r <= innerWidth && q.b <= innerHeight, stop: s, red: y }; })()`));
            const what = `A14-stop-double: ${w}x${h}, ${who}, ${queued} queued`;
            ok(open && box.apart && box.inside, `${what}: the question opens clear of the Stop that opened it, in the window`, box);
            await P.ev(`document.querySelector('.stop-confirm button')?.click()`);
            await sleep(500);
            await P.ev(`(__clicks.length = 0, true)`);
            await tap(at);
            await sleep(60);
            await tap(at);
            await sleep(500);
            const clicks = await P.ev(`__clicks`);
            ok(stops() === n0 && clicks.length === 2, `${what}: a double tap on Stop stops nothing`, { stops: stops() - n0, clicks });
            await P.ev(`document.querySelector('.stop-confirm button')?.click()`);
          }
        }
        // (its Stop, pressed as soon as it is there: nothing yet; a moment later, by a tap: one stop. Its Enter key held
        //  down says nothing either)
        const n1 = stops();
        await P.ev(`(document.querySelector('#stop').click(), ${red}.click(), true)`);
        await sleep(500);
        const early = stops() - n1;
        await P.ev(`${red}?.focus()`);
        await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", autoRepeat: true });
        await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
        await sleep(200);
        const held = stops() - n1, still = await P.ev(`!!${red}`);
        ok(early === 0 && held === 0 && still, `A14-stop-double: ${who}: the question's Stop takes no press as it opens, nor a key held down`, { early, held, still });
        if (still) await tap(await center(red));
        await sleep(500);
        ok(stops() - n1 === 1, `A14-stop-double: ${who}: a tap on it a moment later stops the turn, once`, { stops: stops() - n1 });
        // (an artifact shown over the whole page while the question is open: the question is under it)
        await P.ev(`document.querySelector('#stop').click()`);
        await P.until(`!!document.querySelector('.stop-confirm')`, 3000);
        const q = await center(`document.querySelector('.stop-confirm')`), m = A.messages().at(-1);
        const turn_id = await P.ev(`(() => { for (const k of Object.keys(localStorage)) { try { const t = JSON.parse(localStorage.getItem(k)).threads.find((t) => t.id === ${JSON.stringify(m.conversation)}); return t.entries.filter((e) => e.kind === "turn").at(-1).turn_id; } catch {} } })()`);
        A.page.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: { conversation: m.conversation, turn_id, event: { type: "artifact", id: "a1", kind: "markdown", title: "Notes", body: "# Notes" } } }));
        await P.until(`document.body.classList.contains('has-artifact')`, 5000);
        await sleep(200);
        const over = await P.ev(`(() => { const e = document.elementFromPoint(${q.x}, ${q.y}); return e?.closest('#artifacts') ? "pane" : e?.closest('.stop-confirm') ? "question" : e?.tagName; })()`);
        ok(over === "pane", `A14-stop-double: ${who}: an artifact that covers the page covers the question too`, over);
        await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        A.hold = false;
        A.stop();
      }
    } finally { try { steerable.stop(); } catch {} }
  });
  await run("A14-3e-two", async (B, A) => {
    // (two remembered agents in this browser: the second tab says which one it connected; the first only that it let go)
    const A2 = fakeAgent({ name: "Codex", client: "codex-app-server" });
    try {
      const P0 = await B.tab({ retry: true });
      await pair(P0, A2, site, "3600000", true);
      await B.send("Target.closeTarget", { targetId: P0.targetId });
      await A2.quiet(500);
      const P = await B.tab({ retry: true });
      await pair(P, A, site, "3600000", true);
      // (Codex not running while the second tab loads, so its own remembered reconnect at load connects nothing; running
      //  again before the click: either remembered agent may answer it)
      A2.stop();
      const Q = await B.tab({ retry: true });
      await Q.navigate(`${site}/agents/`);
      await Q.until(`document.querySelector('#conn-act').textContent === 'Use Claude here'`, 15000);
      A2.restart();
      await Q.ev(`(document.querySelector('#conn-act').click(), true)`);
      await Q.until(`document.querySelector('#connect').textContent === 'Connected'`, 15000);
      await sleep(500);
      const who = await Q.ev(`document.querySelector('#who').textContent`), pb = await P.bar();
      const which = A.live.size === 1 ? "Claude" : A2.live.size === 1 ? "Codex" : null;
      ok(which !== null && who.startsWith(which) && pb.status === COPY.released && !pb.status.includes("connected in"), "A14-3e: with two remembered agents, the second tab names the one it connected; the first says only that it let go", { who, which, pb: pb.status });
    } finally { A2.stop(); }
  });

  // A14-4: Revoke, then reload: no bar, nothing reconnects, no record
  await run("A14-4", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    await P.ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Revoke').click()`);
    await P.until(`document.querySelector('#connect').textContent !== 'Connected'`);
    const after = await recordFacts(P);
    await P.reload();
    const quiet = await A.quiet(3000), seen = await P.seen(), bar = await P.bar(), st = await P.sendState();
    ok(after === null && !seen.present && quiet && !bar.on && !(await P.connected()), "A14-4: after Revoke and a reload: no record, nothing reconnects, no bar", { after: !!after, seen: seen.present, quiet, bar });
    ok(st.ariaDisabled === "true" && st.hint === COPY.hint && st.describedby === "send-hint-text", "A14-4: the chat Claude was in doesn't go to the demo: Send inert with the hint", st);
  });

  // A14-5: a remembered timed grant still reconnects after a tab close (unchanged path), announced once in the header
  await run("A14-5", async (B, A) => {
    const T = 1_900_000_000_000;
    const P = await B.tab({ clock: true });
    await P.clock(site, T);
    await pair(P, A, site, "3600000", true);
    await B.send("Target.closeTarget", { targetId: P.targetId });
    await A.quiet(500);
    const Q = await B.tab({ clock: true });
    await Q.navigate(`${site}/agents/`);
    await Q.until(`document.querySelector('#connect').textContent === 'Connected'`);
    const text = await Q.ev(`document.querySelector('#who-status').textContent`);
    await Q.ev(`document.querySelector('#new').click()`);
    await sleep(300);
    const again = await Q.ev(`[document.querySelectorAll('#who-status').length, document.querySelector('#who-status').getAttribute('role'), document.querySelector('#who-status').textContent]`);
    ok(text.startsWith("connected with remembered access: read and write everywhere, until ") && again[0] === 1 && again[1] === "status" && again[2] === text, "A14-5: the remembered grant reconnects after a tab close; the header says it once (one role=status, unchanged by a re-render)", { text, again });
  });

  // A14-6: sagebrush-agent forgot the session while the page was away (a restart), then a reload: B-refused; the
  // record gone; no demo; a second reload makes no attempt (R1-c)
  await run("A14-6", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.forget();
    await P.reload();
    // (the outcome, not the attempt: "Reconnecting to Claude…" is shown first while the restore runs)
    await P.until(`!['', ${JSON.stringify(COPY.restoring)}].includes(document.querySelector('#conn-status').textContent)`);
    const seen = await P.seen(), bar = await P.bar(), rec = await recordFacts(P), st = await P.sendState(), who = await P.ev(`document.querySelector('#who').textContent`);
    ok(seen.present && seen.keys === RECORD_KEYS && bar.status === COPY.refused && bar.alert === "" && bar.act === "Connect", "A14-6: the B-refused copy, role=status, offering [Connect]", { seen: seen.keys, bar });
    ok(rec === null && !/scripted/.test(who) && st.ariaDisabled === "true", "A14-6: the record is gone; no demo (the header doesn't say it; Send is inert)", { rec: !!rec, who, st });
    const h0 = A.hellos;
    await P.reload();
    const quiet = await A.quiet(3000), seen2 = await P.seen();
    ok(!seen2.present && quiet && A.hellos === h0, "A14-6 (R1-c): a second reload has no record and makes no attempt", { seen2: seen2.present, quiet });
  });

  // A14-7: the copies, each from its own cause, proven from the stand-in's side; one attempt; Reconnecting… aria-busy
  const lostThenReconnect = async (P) => {
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    await P.ev(`document.querySelector('#conn-act').click()`);
  };
  await run("A14-7.closed", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.stop();
    const listening = await A.listening();
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    // (the button's state read in the same evaluation as the click, so it is the attempt's, whatever its length)
    const during = await P.ev(`(() => { const a = document.querySelector('#conn-act'); a.click(); return { act: a.textContent, actDisabled: a.disabled, actAriaDisabled: a.getAttribute('aria-disabled'), actBusy: a.getAttribute('aria-busy') }; })()`);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const bar = await P.bar();
    ok(!listening && during.act === "Reconnecting…" && during.actAriaDisabled === "true" && during.actBusy === "true" && during.actDisabled === false, "A14-7.closed: nothing listens (confirmed before the attempt); during it the button reads 'Reconnecting…', aria-disabled and aria-busy, never disabled", { listening, during });
    ok(bar.status === COPY.merged && bar.alert === "" && bar.act === "Reconnect", "A14-7.closed: the merged copy, by full-string equality, with [Reconnect]", bar);
  });
  await run("A14-7.409", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    await A.kick();
    // (another page takes sagebrush-agent: an open socket that stays)
    const other = new WebSocket(`ws://127.0.0.1:${A.port}/sagebrush`);
    await new Promise((r, j) => { other.onopen = r; other.onerror = j; });
    other.send(JSON.stringify({ jsonrpc: "2.0", id: "p1", method: "hello", params: { protocol: 1, code: "123456", page: { origin: "http://127.0.0.1", path: "/other/" } } }));
    for (const t = Date.now(); !A.page && Date.now() - t < 5000; ) await sleep(20);
    const r0 = A.rejected;
    await lostThenReconnect(P);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const bar = await P.bar();
    ok(A.rejected === r0 + 1 && other.readyState === 1 && A.live.size === 1 && A.page !== null, "A14-7.409: the stand-in counts exactly one rejected upgrade (409), and the other page, paired, still has its socket open", { rejected: A.rejected - r0, other: other.readyState });
    ok(bar.status === COPY.merged && bar.alert === "", "A14-7.409: the merged copy, by full-string equality", bar);
    other.close();
  });
  await run("A14-7.refused", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.forget();
    const h0 = A.hellos;
    await A.kick();
    await lostThenReconnect(P);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const bar = await P.bar();
    const text = await P.ev(`document.body.innerText`);
    ok(A.hellos === h0 + 1 && bar.status === COPY.refused && bar.act === "Connect" && !text.includes("Couldn't connect to sagebrush-agent"), "A14-7.refused (B-refused, G-e): the socket opens and the hello is refused: the B-refused copy, one hello, and the merged copy absent", { hellos: A.hellos - h0, bar });
  });
  await run("A14-7.timeout", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.silent = true;
    await A.kick();
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    const t = Date.now();
    await P.ev(`document.querySelector('#conn-act').click()`);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`, 20000);
    const ms = Date.now() - t, bar = await P.bar();
    ok(bar.status === COPY.merged && ms >= 9500 && ms < 15000 && A.hellos >= 2, "A14-7.timeout: an agent that never answers the hello: after the 10 s bound, the merged copy", { ms, bar });
  });

  // A5 item 4: a connection lost, then "Connect Claude" (the header's button): the dialog offers Reconnect, with no
  // code, first; it reconnects
  await run("A5.connect-reconnect", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.silent = true; // (the page's own retry gets no answer: the connection stays lost)
    await A.kick();
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    A.silent = false;
    await P.ev(`(document.querySelector('#connect').click(), true)`);
    await P.until(`!!document.querySelector('.sbag-box .earlier:not([hidden]) button')`);
    const d = await P.ev(`(() => { const e = document.querySelector('.sbag-box .earlier'); return { text: e.querySelector('span')?.textContent, btn: e.querySelector('button')?.textContent, first: document.querySelector('.sbag-box').children[1] === e }; })()`);
    ok(d.text === "Claude was connected to this page earlier." && d.btn === "Reconnect" && d.first, "A5.connect-reconnect: the Connect dialog, after a lost connection, offers Reconnect first, with no code", d);
    const h0 = A.hellos;
    await P.ev(`(document.querySelector('.sbag-box .earlier button').click(), true)`);
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
    ok(A.hellos > h0 && (await P.ev(`document.querySelectorAll('.sbag-dlg').length`)) === 0, "A5.connect-reconnect: Reconnect from the dialog reconnects, with no new Allow", { hellos: A.hellos - h0 });
  });

  // A14-8: focus after a successful Reconnect goes to the composer; a Connect dialog closed without connecting gives
  // it back to the bar's button
  await run("A14-8", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    await A.kick();
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    await P.ev(`document.querySelector('#conn-act').focus()`);
    A.delay = 600; // (the attempt lasts past a rendering update: a focus lost meanwhile would show)
    await P.key("Enter");
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
    A.delay = 0;
    await sleep(200);
    const st = await P.sendState();
    ok(st.active === "editor", "A14-8: after a successful Reconnect from the bar, focus is in the composer (never body)", st);
    A.forget();
    await A.kick();
    await lostThenReconnect(P);
    await P.until(`document.querySelector('#conn-act').textContent === 'Connect'`);
    await P.ev(`document.querySelector('#conn-act').focus()`);
    await P.key("Enter");
    await P.until(`document.activeElement?.closest('.sbag-dlg') !== null && document.activeElement?.tagName === 'INPUT'`);
    await P.key("Escape");
    await sleep(200);
    const back = await P.ev(`[document.querySelectorAll('.sbag-dlg').length, document.activeElement?.id]`);
    ok(back[0] === 0 && back[1] === "conn-act", "A14-8: the Connect dialog, closed without connecting, returns focus to the bar's button", back);
    // (board's B-A14-1/-2, by keyboard: [Connect] from the bar, a new code, Connect, then Allow: the grant dialog takes
    //  focus when it opens, and on success focus goes to the composer)
    await P.key("Enter");
    await P.until(`document.activeElement?.closest('.sbag-dlg') !== null && document.activeElement?.tagName === 'INPUT'`);
    await P.send("Input.insertText", { text: `123-456 ${A.port}` });
    await P.ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect').focus()`);
    await P.key("Enter");
    await P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`);
    await sleep(200);
    const inGrant = await P.ev(`(() => { const a = document.activeElement; return { inDialog: !!a?.closest('.sbag-dlg') && !!a.closest('.sbag-dlg').querySelector('h2')?.textContent.startsWith('Allow'), tag: a?.tagName ?? null }; })()`);
    ok(inGrant.inDialog, "A14-8.allow-focus: the grant dialog (Allow this agent?) has focus when it opens", inGrant);
    // (the focused first control, "Everything", ticked when the dialog opens (the grant's default since the chat plan's
    //  PR 3): the stand-in asks for "/", which Everything grants as it is; a Space here would untick it)
    const everything = await P.ev(`(() => { const a = document.activeElement; return { focused: a?.type === "checkbox" && !!a.closest("label")?.textContent.startsWith("Everything"), checked: !!a?.checked }; })()`);
    ok(everything.focused && everything.checked, "A14-8.everything: the grant dialog's first control, Everything, has focus and is ticked when it opens", everything);
    await P.ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Allow').focus()`);
    await P.key("Enter");
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
    await sleep(200);
    const st3 = await P.sendState();
    ok(st3.active === "editor", "A14-8.connect-focus: after [Connect] from the bar succeeds (a new code, Allow), focus is in the composer (never body)", st3);
  });

  // A14-9: the record's leftAt more than RETURN_MS (10 min, A5 item 2) old (fixed clock), then a reload: no silent
  // attempt; [Reconnect]
  await run("A14-9", async (B, A) => {
    const T = 1_900_000_000_000;
    const P = await B.tab({ clock: true });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    await chat(P, A);
    await P.ev(`(localStorage.setItem('__sbclockNext', '${T + 600001}'), true)`);
    const h0 = A.hellos;
    await P.reload();
    const seen = await P.seen(), nav = await P.nav();
    ok(seen.present && seen.keys === RECORD_KEYS && seen.leftAt === T && seen.now - seen.leftAt === 600001 && nav === "reload" && seen.workspace?.startsWith("sagebrush-workspace/") && seen.page === new URL(site).origin + "/agents/", "A14-9 precondition: the record present and exact, a reload, the same scope, and leftAt deliberately 600 001 ms (10 min and 1 ms) old", { keys: seen.keys, age: seen.now - seen.leftAt, nav, page: seen.page });
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const quiet = await A.quiet(3000), bar = await P.bar();
    ok(quiet && A.hellos === h0 && bar.status === COPY.kept && bar.act === "Reconnect", "A14-9: no silent attempt; the not-restored bar offers [Reconnect]", { quiet, bar });
  });

  // The stand-in rejects a second connection with 409 while the old socket is still paired. Loading the
  // destination (including the board's pairing UI) and receiving that close are independent.
  const leaveFor = async (P, A, path) => {
    await P.send("Page.navigate", { url: site + path });
    const ready = `location.pathname === ${JSON.stringify(path)} && document.readyState === 'complete'` +
      (path === "/board/" ? ` && document.querySelector('#board [data-sbb="agent"]')?.hidden === false` : "");
    try {
      await waitFor(curCase, `arrived at ${path} and the old socket closed`, (ms) => !A.page && P.ev(ready, {}, ms));
    } catch (e) {
      const page = await P.ev(`({ path: location.pathname, state: document.readyState, ready: ${ready} })`, {}, 2000).catch(() => null);
      throw new Error(`${e.message}, paired=${!!A.page}, page=${JSON.stringify(page)}`);
    }
  };

  // A14-11 (A5 item 2, design r3, SEC-cleared Nov 20 2026): leaving the page by a navigation (Files) and coming back to
  // it in this tab within RETURN_MS reconnects by itself, with the same grant: no new Allow, no code
  await run("A14-11", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    const g1 = A.grants().at(-1), n0 = A.grants().length;
    // (out through the Files page itself, "/", which loads its own pairing code (index.html's reloadRecorded) and must
    //  leave this page's record alone, then back)
    await leaveFor(P, A, "/");
    const kept = await P.ev(`sessionStorage.getItem('sb-agent-reload-v1') !== null`);
    ok(kept, "A14-11: the Files page (/) leaves the Agents page's record where it is");
    const h0 = A.hellos;
    await P.navigate(`${site}/agents/`);
    const seen = await P.seen(), nav = await P.nav();
    ok(seen.present && seen.keys === RECORD_KEYS && seen.now - seen.leftAt >= 0 && seen.now - seen.leftAt <= 600000 && nav === "navigate" && seen.page === new URL(site).origin + "/agents/", "A14-11 precondition: the record present, exact, fresh (within 10 min), the same scope; the navigation is 'navigate'", { keys: seen.keys, age: seen.now - seen.leftAt, nav });
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
    const g2 = await A.newGrant(n0);
    ok(A.hellos > h0 && canon(g2) === canon(g1) && A.grants().length === n0 + 1 && (await P.ev(`document.querySelectorAll('.sbag-dlg').length`)) === 0, "A14-11: a navigation back within 10 min reconnects by itself, with the same grant (given again exactly, never widened), and no dialog", { hellos: A.hellos - h0, g1: canon(g1), g2: canon(g2) });
  });

  // ---- a page in the back/forward cache (A14-11d, A14-11f..p). The document left is marked (window.__a14doc), so the
  // one loaded after a cached return is told from it; a persisted pageshow leaves a note in sessionStorage. Whether
  // Chrome caches a page it leaves is its own choice (the Files page's messages to the other tabs can end a cached
  // one), so the cases with a real Back take either way back, and the rest drive the two events themselves on a
  // document that isn't frozen: its timers go on meanwhile, so what must stop is seen to.
  const markDoc = (P) => P.ev(`(window.__a14doc = true, addEventListener("pageshow", (e) => { if (e.persisted) sessionStorage.setItem("__a14cached", "1"); }), true)`);
  const freshDoc = (P) => P.until(`!window.__a14doc && location.pathname === "/agents/" && document.readyState === "complete" && !!document.querySelector("#editor .mb")`);
  const goBack = async (P, n = 1) => {
    const h = await P.send("Page.getNavigationHistory");
    await P.ev(`sessionStorage.removeItem("__a14cached")`);
    await P.send("Page.navigateToHistoryEntry", { entryId: h.entries[h.currentIndex - n].id });
    await freshDoc(P);
    return { cached: await P.ev(`sessionStorage.getItem("__a14cached") === "1"`), nav: await P.nav() };
  };
  const HIDE = `dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`;
  /** Into the cache: `also` runs right after, in the same step. */
  const cacheIt = async (P, A, also = "") => {
    await markDoc(P);
    await P.ev(`(${HIDE}, ${also || "0"}, true)`);
    await waitFor(curCase, "the cached page's socket closed", () => A.live.size === 0 && !A.page, 10000);
  };
  /** Back from it, the clock at `at` if given: the page loads afresh. */
  const uncache = async (P, at = null) => {
    await P.ev(`(${at === null ? "" : `window.__sbAdvance(${at}), `}dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), true)`);
    await freshDoc(P);
  };
  const connectedNow = (P) => P.until(`document.querySelector('#connect').textContent === 'Connected'`);
  /** A chat's ⋯ menu's item, chosen (its confirm answered yes). */
  const threadMenu = (P, id, item) => P.ev(`(() => { window.confirm = () => true; document.querySelector('#threads .thread[data-thread=${JSON.stringify(id)}]').parentElement.querySelector('.thread-more').click(); [...document.querySelectorAll('button')].filter((b) => b.textContent === ${JSON.stringify(item)} && !b.closest('#threads')).at(-1).click(); return true; })()`);
  const threadsIn = (P) => P.ev(`JSON.parse(localStorage.getItem("sagebrush-agents-preview-v1") ?? '{"threads":[]}').threads.map((t) => t.id)`);

  // A14-11d: out to the Files page, or a board, and back with the browser's Back: the agent free meanwhile; reconnected
  // by itself, the same grant, once
  for (const [id, path] of [["A14-11d", "/"], ["A14-11d.board", "/board/"]]) await run(id, async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    const g1 = A.grants().at(-1), n0 = A.grants().length;
    await markDoc(P);
    await leaveFor(P, A, path); // (waits for the agent's page to be gone)
    const h0 = A.hellos, r0 = A.rejected;
    const how = await goBack(P);
    await connectedNow(P);
    const g2 = await A.newGrant(n0);
    await sleep(1500);
    console.log(`${id}: ${how.cached ? "from the cache" : "loaded"}, ${how.nav}`);
    ok(how.nav === (how.cached ? "reload" : "back_forward") && A.hellos === h0 + 1 && A.rejected === r0 && canon(g2) === canon(g1) && A.grants().length === n0 + 1, `${id}: Back from ${path} loads the page afresh and reconnects by itself, the same grant, once`, { ...how, hellos: A.hellos - h0 });
  });

  // A14-11f: a cached return of a document that was itself a reload, at 10 min exactly, then 1 ms past it (fixed clock):
  // the same grant once; then nothing tried, Connect (never the Reconnect of a reload), and the time it left kept
  // through the reload
  await run("A14-11f", async (B, A) => {
    const T = 1_900_000_000_000, MIN10 = 600000;
    const P = await B.tab({ clock: true, retry: true });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    await chat(P, A);
    const n0 = A.grants().length;
    await P.reload();
    await connectedNow(P);
    const g1 = await A.newGrant(n0), n = A.grants().length, h = A.hellos;
    await cacheIt(P, A);
    const free = (await fetch(`http://127.0.0.1:${A.port}/sagebrush`)).status, bar0 = await P.bar();
    ok(free !== 409 && (await recordFacts(P))?.leftAt === T && !bar0.on, "A14-11f: cached, the agent is free for another page (no 409), the record says when it left, and no loss is said", { free, bar0 });
    await uncache(P, T + MIN10);
    const seen = await P.seen();
    await connectedNow(P);
    const g2 = await A.newGrant(n);
    await sleep(1500);
    ok(seen.leftAt === T && A.hellos === h + 1 && A.grants().length === n + 1 && canon(g1) === canon(g2) && (await recordFacts(P))?.leftAt === null, "A14-11f: a cached return at 10 min restores the same grant, exactly once", { left: seen.leftAt - T, hellos: A.hellos - h });
    await cacheIt(P, A);
    await uncache(P, T + 2 * MIN10 + 1);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const quiet = await A.quiet(3000), bar = await P.bar();
    ok(quiet && A.hellos === h + 1 && !(await P.connected()) && !(await recordFacts(P)) && bar.status === COPY.kept && bar.act === "Connect", "A14-11f: at 10 min and 1 ms: no hello, the record gone, the bar offers Connect", { quiet, bar });
  });

  /** Requests for the page itself, each let go by `how(n)`: ms to wait, "never", "fail", or an answer's status in words
   *  ("401"). */
  const pageAnswers = async (B, P, how) => {
    const A = { n: 0, how };
    B.handlers.add((m) => {
      if (m.sessionId !== P.sessionId || m.method !== "Fetch.requestPaused") return;
      const { requestId, request } = m.params, h = new URL(request.url).pathname === "/agents/" ? (A.n++, A.how(A.n)) : 0;
      if (h === "never") return;
      if (h === "fail") return void P.send("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" }).catch(() => {});
      if (typeof h === "string") return void P.send("Fetch.fulfillRequest", { requestId, responseCode: +h, responseHeaders: [{ name: "content-type", value: "text/html" }], body: Buffer.from(`<!doctype html><title>answer ${h}</title><p>answer ${h}</p>`).toString("base64") }).catch(() => {});
      setTimeout(() => void P.send("Fetch.continueRequest", { requestId }).catch(() => {}), h);
    });
    await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/*" }] });
    return A;
  };

  // A14-11fa: shown again just within the 10 min, the new page starting just past them: the age
  // counts when the new page starts
  await run("A14-11fa", async (B, A) => {
    const T = 1_900_000_000_000, P = await B.tab({ clock: true, retry: true });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    await chat(P, A);
    await cacheIt(P, A);
    const h = A.hellos;
    // (the clock moved on before anything of the new page's own runs)
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (window === top) window.__sbAdvance(${T + 600001});` });
    await uncache(P, T + 599900);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const quiet = await A.quiet(2000), bar = await P.bar(), seen = await P.seen();
    ok(seen.leftAt === T && quiet && A.hellos === h && !(await recordFacts(P)) && bar.act === "Connect", "A14-11fa: shown at 9 min 59.9 s, started at 10 min and 1 ms: no hello, the record gone, Connect offered (never Reconnect)", { left: seen.leftAt - T, hellos: A.hellos - h, bar });
  });

  // A14-11g: the overdue return with another agent remembered here: that one is not tried in its place (S1)
  await run("A14-11g", async (B, A) => {
    const T = 1_900_000_000_000;
    const P = await B.tab({ clock: true, retry: true });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    const record = await P.ev(`sessionStorage.getItem(${JSON.stringify(KEY)})`);
    await pair(P, A, site, "3600000", true);
    // (the record of an unremembered grant put beside it, as one left by a page connected with a code)
    await P.ev(`(sessionStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(record)}), true)`);
    await cacheIt(P, A);
    const h = A.hellos;
    await uncache(P, T + 600001);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const quiet = await A.quiet(3000);
    ok(quiet && A.hellos === h && !(await P.connected()), "A14-11g: an overdue record is discarded as one, and a remembered grant only offered, never tried in its place", { hellos: A.hellos - h });
  });

  // A14-11h: Agents page A, a board, Agents page B, all in this tab: B is let in, makes a chat and deletes A's; Back to A
  // shows B's chats
  await run("A14-11h", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    const gone = await chat(P, A), g1 = A.grants().at(-1);
    await markDoc(P);
    await leaveFor(P, A, "/board/");
    const r0 = A.rejected;
    await P.navigate(`${site}/agents/`);
    await connectedNow(P);
    ok(A.rejected === r0 && canon(A.grants().at(-1)) === canon(g1), "A14-11h: a fresh page in the tab is let in while the first is cached, the same grant", { rejected: A.rejected - r0 });
    const made = await chat(P, A);
    await threadMenu(P, gone, "Delete");
    await waitFor(curCase, "the deletion saved", async () => !(await threadsIn(P)).includes(gone));
    const inB = await threadsIn(P);
    await markDoc(P);
    const how = await goBack(P, 2);
    await connectedNow(P);
    await sleep(1000);
    const after = await threadsIn(P);
    console.log(`A14-11h: ${how.cached ? "from the cache" : "loaded"}, ${how.nav}`);
    ok(!inB.includes(gone) && inB.includes(made) && JSON.stringify(after) === JSON.stringify(inB), "A14-11h: Back to the first page keeps the chat made since and the one deleted since deleted", { how, inB: inB.length, after: after.length });
  });

  // A14-11i: the same with a turn running and a save waiting as the page goes: what it had to save is saved then, and
  // nothing after, neither the save's timer, nor a draft typed in it later, writes its older chats
  await run("A14-11i", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    A.hold = true;
    await P.ev(`document.querySelector('#new').click()`);
    await P.until(`!!document.querySelector('[data-try]')?.offsetParent`);
    await P.ev(`document.querySelector('[data-try]').click()`);
    await P.until(`!document.querySelector('#stop').hidden`);
    const gone = A.messages().at(-1).conversation;
    await sleep(500);
    const K = `"sagebrush-agents-preview-v1"`;
    await threadMenu(P, gone, "Rename");
    await markDoc(P);
    // (one step: the running chat's new name entered, its save waiting; the page into the cache; then a newer page's
    //  record: that chat deleted, another made)
    const r = await P.ev(`(() => {
      const name = (s) => s.threads.find((t) => t.id === ${JSON.stringify(gone)}), read = () => JSON.parse(localStorage.getItem(${K}));
      const input = document.querySelector('#threads input.trename');
      input.value = "Renamed last";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      const waiting = name(read()).title !== "Renamed last";
      ${HIDE};
      const s = read(), t = name(s), flushed = t.title === "Renamed last", running = t.entries.some((e) => e.kind === "turn" && !e.outcome);
      s.threads = s.threads.filter((x) => x !== t);
      s.threads.push({ ...structuredClone(t), id: "made-in-b", title: "Made in B", entries: [] });
      s.current = "made-in-b";
      window.__b = JSON.stringify(s);
      localStorage.setItem(${K}, window.__b);
      return { waiting, flushed, running };
    })()`);
    ok(r.waiting && r.flushed && r.running, "A14-11i: with a turn running, a save waiting as the page goes into the cache is made then", r);
    await sleep(1000);
    ok(await P.ev(`localStorage.getItem(${K}) === window.__b`), "A14-11i: after it nothing of the old page is written over the newer page's chats: not by the save's timer, nor the running turn's end");
    A.hold = false;
    // (typing in it brings it back too: A14-11r; the draft, in one step with it, is waiting as the page loads afresh)
    const typed = await P.ev(`(() => { document.querySelector('#editor .mb-block')?.click(); const t = document.querySelector('#editor textarea'); t.value = "typed too late"; t.dispatchEvent(new Event("input", { bubbles: true })); return !!window.__a14doc; })()`);
    await freshDoc(P);
    await connectedNow(P);
    await sleep(1000);
    const after = await threadsIn(P);
    ok(typed && !after.includes(gone) && after.includes("made-in-b"), "A14-11i: its return keeps the chat made since, and the one deleted since stays deleted", { after });
  });

  // A14-11j: a remembered grant that another tab took while the page was cached: "connected in another tab", with Use
  // Claude here; the other tab keeps its connection
  await run("A14-11j", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "3600000", true);
    await chat(P, A);
    const g1 = A.grants().at(-1), n0 = A.grants().length;
    await cacheIt(P, A);
    const Q = await B.tab({ retry: true });
    await Q.navigate(`${site}/agents/`);
    await connectedNow(Q);
    ok(canon(await A.newGrant(n0)) === canon(g1), "A14-11j: another tab connects with the remembered grant while the first is cached");
    const page = A.page;
    await uncache(P);
    const offered = await P.until(`document.querySelector('#conn-act').textContent === 'Use Claude here' && !document.querySelector('#conn-act').hidden`, 15000).then(() => true, () => false);
    const bar = await P.bar();
    ok(offered && bar.status === COPY.otherTab && !(await P.connected()) && (await Q.connected()) && A.page === page, "A14-11j: the first's return says Claude is connected in another tab and offers Use Claude here; the other tab keeps it", { offered, bar });
  });

  // A14-11k: a lost connection being retried as the page goes: cached, nothing is tried; back past 10 min nothing is
  // either, and it needs a new code, as after any reload of a page whose connection was lost
  await run("A14-11k", async (B, A) => {
    const T = 1_900_000_000_000;
    const P = await B.tab({ clock: true, retry: true });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    await chat(P, A);
    A.stop();
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    const h = A.hellos;
    await cacheIt(P, A);
    A.restart();
    const still = await A.quiet(5000);
    await uncache(P, T + 600001);
    const quiet = await A.quiet(4000), st = await P.sendState();
    ok(still && quiet && A.hellos === h && !(await P.connected()) && (await P.ev(`document.querySelector('#connect').textContent`)) === "Connect Claude" && st.hintAct === "Connect", "A14-11k: a lost connection being retried: no attempt while cached, none on the return, Connect", { still, quiet, hellos: A.hellos - h, st });
  });

  // A14-11l: the Allow dialog open, a hello not answered, or a restore waiting for a busy agent, as the page goes: the
  // socket let go, no grant given, no attempt after
  await run("A14-11l", async (B, A) => {
    const P = await B.tab({ retry: true });
    const dialogWith = (t) => P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === ${JSON.stringify(t)})`);
    const press = (t) => P.ev(`([...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === ${JSON.stringify(t)})?.click(), true)`);
    const start = async () => { await P.navigate(`${site}/agents/?pair=123-456&port=${A.port}`); await dialogWith("Connect"); await press("Connect"); };
    await start();
    await dialogWith("Allow");
    const paired = !!A.page;
    await cacheIt(P, A);
    await press("Allow");
    await sleep(500);
    const h1 = A.hellos;
    await uncache(P);
    const q1 = await A.quiet(2000);
    ok(paired && q1 && A.hellos === h1 && A.grants().length === 0 && !(await P.connected()) && (await P.ev(`document.querySelectorAll('.sbag-dlg').length`)) === 0, "A14-11l: with the Allow dialog open: the agent let go, its Allow pressed late gives nothing, and the return is not connected, with no dialog", { paired, q1, grants: A.grants().length });
    A.silent = true;
    await start();
    await waitFor(curCase, "a hello unanswered", () => A.live.size === 1 && A.hellos === h1 + 1, 10000);
    await cacheIt(P, A);
    A.silent = false;
    await uncache(P);
    ok((await A.quiet(2000)) && A.hellos === h1 + 1 && !(await P.connected()), "A14-11l: with the hello not answered yet: the socket let go, nothing tried after");
    // (another page has the agent, from before this one's reload: its restore is refused, and waits to ask again, as the
    //  page goes; then that page lets the agent go)
    await pair(P, A, site, "page");
    A.busyHello = true;
    A.page = { another: "page" };
    const b0 = A.busied;
    await P.send("Page.reload", {});
    await waitFor(curCase, "a busy refusal", () => A.busied > b0, 15000);
    await P.ev(`(${HIDE}, true)`);
    await sleep(100);
    const h2 = A.hellos, b1 = A.busied;
    A.page = null;
    ok(b1 > b0 && (await A.quiet(3000)) && A.hellos === h2 && !(await P.connected()), "A14-11l: with a restore waiting to ask a busy agent again: it never does", { hellos: A.hellos - h2 });
  });

  // A14-11m: an edit in the pane's notebook not saved yet as the page is shown again: it reaches the workspace, and the
  // browser doesn't ask whether to leave
  await run("A14-11m", async (B, A) => {
    const P = await B.tab({ retry: true });
    let asked = 0;
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asked++; void P.send("Page.handleJavaScriptDialog", { accept: false }); } });
    await pair(P, A, site, "page");
    const conversation = await chat(P, A);
    await A.call("workspace.create", { path: "/kept.ipynb", content: { json: { cells: [{ id: "c1", type: "code", code: "1 + 1" }] } } });
    for (const event of [{ type: "turn_started" }, { type: "artifact", id: "a1", kind: "notebook", title: "kept", path: "/kept.ipynb" }, { type: "turn_finished", outcome: "completed" }]) A.page.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: { conversation, turn_id: "t-nb", event } }));
    await P.until(`!!document.querySelector('#artifacts .file-body textarea')`);
    await sleep(1000);
    // (typed as a person does, so the browser would ask; then into the cache and back at once, before its 500 ms save)
    const type = async (text) => {
      const [x, y] = await P.ev(`(() => { const r = document.querySelector('#artifacts .file-body textarea').getBoundingClientRect(); return [r.x + 20, r.y + 8]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await markDoc(P);
      await P.ev(`(document.querySelector('#artifacts .file-body').addEventListener("input", () => setTimeout(() => { ${HIDE}; dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); }, 50), { once: true }), true)`);
      await P.send("Input.insertText", { text });
    };
    await type("# typed last\n");
    await freshDoc(P);
    await connectedNow(P);
    const r = JSON.stringify(await A.call("workspace.read", { path: "/kept.ipynb" }));
    ok(asked === 0 && r.includes("typed last"), "A14-11m: a notebook edit still to be saved is saved before the reload, with no leave prompt", { asked, r: r.slice(0, 300) });
    // (and one that can't be saved, the store refusing every write: the page stays with the edit in it, unasked, and says
    //  that it is an older copy; reloaded by the person, the browser asks first)
    await P.until(`!!document.querySelector('#artifacts .file-body textarea')`);
    await sleep(1000);
    await P.ev(`(IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); }, true)`);
    await type("# never saved\n");
    const said = await P.until(`document.body.innerText.includes("This is an older copy of the page")`, 15000).then(() => true, () => false);
    const kept = await P.ev(`!!window.__a14doc && document.querySelector('#artifacts .file-body textarea').value.includes("never saved")`);
    await sleep(1500);
    const before = asked;
    void P.send("Page.reload", {}).catch(() => {});
    await waitFor(curCase, "the browser's question", () => asked > before, 10000);
    ok(before === 0 && said && kept && (await P.ev(`!!window.__a14doc`)), "A14-11m: a notebook edit that can't be saved: the page stays with it and says it is an older copy; a reload by hand is asked about first", { before, said, kept });
  });

  // What the cases below type in: a file made in the workspace and opened in the pane, a person's edit in it (typed, so
  // the browser counts it), and what the pane then holds.
  const showFile = async (P, A, conversation, path, text) => {
    await does(A, "workspace.create", { path, content: { text } });
    const kind = path.endsWith(".md") ? "markdown" : "code";
    for (const event of [{ type: "turn_started" }, { type: "artifact", id: "a" + path, kind, title: path.slice(1), path }, { type: "turn_finished", outcome: "completed" }]) A.page.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: { conversation, turn_id: "t" + path, event } }));
    await P.until(`document.querySelector('#artifacts .file-path')?.textContent.includes(${JSON.stringify(path)}) && document.querySelector('#artifacts .saved')?.textContent === "Saved"`);
  };
  const click = async (P, sel) => {
    const [x, y] = await P.ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + Math.min(20, r.width / 2), r.y + Math.min(8, r.height / 2)]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const FILE_TA = "#artifacts .file-body textarea";
  /** The file's text in the pane replaced by `text`, as one edit. */
  const typeFile = async (P, path, text) => {
    if (!(await P.ev(`!!document.querySelector('${FILE_TA}')`))) await click(P, path.endsWith(".md") ? "#artifacts .file-body .mb-block" : "#artifacts .mode-toggle");
    await P.until(`!!document.querySelector('${FILE_TA}')`);
    await click(P, FILE_TA);
    await P.ev(`(document.querySelector('${FILE_TA}').select(), true)`);
    await P.send("Input.insertText", { text });
  };
  /** The file's text as the pane has it: what its Copy button gives. */
  const paneText = (P) => P.ev(`(() => { let t = null; navigator.clipboard.writeText = async (x) => { t = x; }; document.querySelector('#copy').click(); return t; })()`);
  const paneSays = (P) => P.ev(`document.querySelector('#artifacts .saved')?.textContent ?? null`);
  const olderCopy = (P) => P.ev(`(() => { const m = document.querySelector('#older-copy'), r = m.getBoundingClientRect(); return !m.hidden && r.height > 0 && /older copy of the page.*isn't saved/.test(m.textContent); })()`);
  /** A call of the agent's that must work: its result. */
  const does = async (A, method, params) => { const r = await A.call(method, params); if (!r.result) throw new Error(`${method}: ${JSON.stringify(r).slice(0, 300)}`); return r.result; };
  const fileText = async (A, path) => (await does(A, "workspace.read", { path })).content.text;
  const SHOW = `dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))`;
  const until2 = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await f().catch(() => false)) return true; return false; };
  /** The workspace's lock held by the page, so a save waits, until window.__letGo(). */
  const HOLD_WS = `new Promise((held) => void navigator.locks.request("sagebrush-workspace", () => (held(true), new Promise((r) => (window.__letGo = r)))))`;

  const saysTop = (P) => P.ev(`(() => { const m = document.querySelector("#older-copy"); return m.hidden ? "" : m.textContent; })()`);

  // A14-11p: a text or Markdown edit in the pane that isn't saved and can't be (changed elsewhere since; the store
  // refusing the write), its only copy in the cached document: that document stays, the text in it byte for byte, and
  // says so for as long as it does; a reload by hand is asked about first, and past 10 min gives no grant back
  for (const [id, path, how] of [["A14-11p", "/kept.py", "conflict"], ["A14-11p.md", "/kept.md", "conflict"], ["A14-11p.full", "/full.py", "refused"]]) await run(id, async (B, A) => {
    const T = 1_900_000_000_000, TEXT = "typed = 'é 漢 \\t'  \n\n\n# the only copy\t \n"; // (a Markdown block left drops its last newline: the pane puts the file's own back)
    const P = await B.tab({ clock: true, retry: true });
    let asked = 0, accept = false;
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asked++; void P.send("Page.handleJavaScriptDialog", { accept }); } });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    await showFile(P, A, await chat(P, A), path, "first = 1\n");
    if (how === "conflict") {
      await typeFile(P, path, TEXT);
      const r = await does(A, "workspace.read", { path });
      await does(A, "workspace.write", { path, content: { text: "theirs = 2\n" }, base: r.rev });
    } else {
      await P.ev(`(IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); }, true)`);
      await typeFile(P, path, TEXT);
    }
    await P.until(`/^Not saved/.test(document.querySelector('#artifacts .saved').textContent)`);
    const typed = await paneText(P), was = await paneSays(P);
    await cacheIt(P, A);
    await P.ev(`(${SHOW}, true)`);
    await sleep(4500);
    const st = { doc: await P.ev(`!!window.__a14doc`), said: await olderCopy(P).catch(() => false), same: (await paneText(P)) === typed, says: await paneSays(P), asked };
    ok(typed === TEXT && st.doc && st.said && st.same && st.says === was && asked === 0, `${id}: ${how}: back from the cache the page stays, the unsaved text byte for byte in it, and says it is an older copy`, { ...st, typed });
    // (still said much later; and the browser asks before a reload by hand)
    await P.ev(`(window.__sbAdvance(${T + 600001}), true)`);
    void P.send("Page.reload", {}).catch(() => {});
    await waitFor(curCase, "the browser's question", () => asked === 1, 10000);
    await sleep(500);
    const after = { doc: await P.ev(`!!window.__a14doc`), said: await olderCopy(P).catch(() => false), text: await paneText(P) };
    ok(after.doc && after.said && after.text === typed, `${id}: a reload by hand is asked about first; called off, the text and the message are still there`, after);
    // (typed back to what the file had, nothing in it is unsaved: it doesn't go by itself then either)
    await typeFile(P, path, "first = 1\n");
    await sleep(1500);
    const stays = await P.ev(`!!window.__a14doc`), h = A.hellos;
    accept = true;
    void P.send("Page.reload", {}).catch(() => {});
    await freshDoc(P);
    const quiet = await A.quiet(2000), bar = await P.bar();
    ok(stays && quiet && A.hellos === h && !(await recordFacts(P)) && !(await P.connected()) && bar.act === "Connect", `${id}: it stays until reloaded by hand; past 10 min since it left: no hello, the record gone, Connect offered`, { stays, hellos: A.hellos - h, bar });
  });

  // A14-11s: a board open in the pane, in its frame: an edit not saved yet is saved before the page loads afresh; with one
  // the store refuses the page stays, the edit in the board, and a reload by hand is asked about first
  await run("A14-11s", async (B, A) => {
    const P = await B.tab({ retry: true });
    let asked = 0;
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asked++; void P.send("Page.handleJavaScriptDialog", { accept: false }); } });
    await pair(P, A, site, "page");
    await chat(P, A);
    const path = "/kept.board.json", F = "document.querySelector('#artifacts .board-frame')";
    await does(A, "workspace.create", { path, content: { json: { title: "Kept", nodes: [{ id: "n", x: 40, y: 40, text: "first" }], edges: [] } } });
    const row = `#side-files-body .frow[data-path="${path}"]`;
    const shown = async () => {
      if (!(await P.ev(`!!${F}`))) { await P.until(`!!document.querySelector('${row}')`); await click(P, row); }
      await P.until(`!!${F}?.contentDocument?.documentElement?.dataset.asks && /"n"/.test(JSON.stringify(${F}.contentWindow.sagebrush?.board?.snapshot?.()?.doc ?? null))`, 30000); // (read, so it can be edited)
    };
    const edit = (text) => `${F}.contentWindow.sagebrush.board.edit((d) => { (d.pages ? d.pages[0].nodes : d.nodes).find((x) => x.id === "n").text = ${JSON.stringify(text)}; })`;
    const saved = async () => JSON.stringify((await does(A, "workspace.read", { path })).content);
    await shown();
    await markDoc(P);
    // (with math in it, so it is drawn only once KaTeX is there, and kept after that)
    await P.ev(`(${edit("typed last $x^2$")}, ${HIDE}, ${SHOW}, true)`);
    await freshDoc(P);
    await connectedNow(P);
    ok(asked === 0 && (await saved()).includes("typed last"), "A14-11s: a board's edit still to be saved is saved before the page loads afresh, with no leave prompt", { asked, saved: await saved() });
    await shown();
    await markDoc(P);
    await P.ev(`(${F}.contentWindow.IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); }, true)`);
    await P.ev(`(${edit("never saved")}, ${HIDE}, ${SHOW}, true)`);
    const said = await until2(() => olderCopy(P), 15000);
    await sleep(1500);
    const st = { doc: await P.ev(`!!window.__a14doc`), has: await P.ev(`JSON.stringify(${F}.contentWindow.sagebrush.board.snapshot().doc).includes("never saved")`), inert: await P.ev(`document.body.inert`), asked };
    await click(P, "#editor"); // (a person's press: the browser asks only of a page that was used)
    void P.send("Page.reload", {}).catch(() => {});
    await waitFor(curCase, "the browser's question", () => asked === 1, 10000);
    ok(said && st.doc && st.has && !st.inert && st.asked === 0 && (await P.ev(`!!window.__a14doc`)), "A14-11s: a board's edit that can't be saved: the page stays with it and says it is an older copy; a reload by hand is asked about first", { said, ...st });
  });

  // A14-11s.close: that board's tab closed with an edit still to be saved: saved first; with one refused the tab stays
  await run("A14-11s.close", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    const [path, other] = ["/closed.board.json", "/refused.board.json"], F = "document.querySelector('#artifacts .board-frame')";
    for (const p of [path, other]) await does(A, "workspace.create", { path: p, content: { json: { title: "Closed", nodes: [{ id: "n", x: 40, y: 40, text: "first" }], edges: [] } } });
    const shown = async (p) => {
      const row = `#side-files-body .frow[data-path="${p}"]`;
      await P.until(`!!document.querySelector('${row}')`); await click(P, row);
      await P.until(`!!${F}?.contentDocument?.documentElement?.dataset.asks && /"n"/.test(JSON.stringify(${F}.contentWindow.sagebrush?.board?.snapshot?.()?.doc ?? null))`, 30000);
    };
    const edit = (text) => `${F}.contentWindow.sagebrush.board.edit((d) => { (d.pages ? d.pages[0].nodes : d.nodes).find((x) => x.id === "n").text = ${JSON.stringify(text)}; })`;
    const close = `document.querySelector('#artifacts [data-close]').click()`;
    await shown(path);
    await P.ev(`(${edit("typed last")}, ${close}, true)`);
    await P.until(`!${F}`, 30000);
    const saved = JSON.stringify((await does(A, "workspace.read", { path })).content);
    await shown(other);
    await P.ev(`(${F}.contentWindow.IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); }, ${edit("never saved")}, ${close}, true)`);
    const said = await until2(() => P.ev(`/board's last changes aren't saved/.test(document.querySelector(".pane-bar:not([hidden])")?.textContent ?? "")`), 35000);
    const has = await P.ev(`!!${F} && JSON.stringify(${F}.contentWindow.sagebrush.board.snapshot().doc).includes("never saved")`);
    ok(saved.includes("typed last") && said && has, "A14-11s.close: a board's tab closed with an edit still to be saved: saved first; one that can't be saved keeps the tab open, with it, and says so", { saved, said, has });
  });

  // A14-11q: a save slower than the second it is given: not reloaded over, said meanwhile, and once it is written the
  // page loads afresh by itself, the text in the file. The grant's 10 min are counted when it loads: left 9:59.5 ago as
  // it is shown, and over 10 min once the save ends, nothing is tried.
  for (const [id, late] of [["A14-11q", false], ["A14-11q.late", true]]) await run(id, async (B, A) => {
    const T = 1_900_000_000_000, path = "/slow.py", TEXT = "slow = 'typed last'\n";
    const P = await B.tab({ clock: true, retry: true });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    await showFile(P, A, await chat(P, A), path, "first = 1\n");
    const n0 = A.grants().length, h = A.hellos;
    await P.ev(HOLD_WS);
    await typeFile(P, path, TEXT);
    await cacheIt(P, A);
    await P.ev(`(${late ? `window.__sbAdvance(${T + 599500}), ` : ""}${SHOW}, true)`);
    await sleep(400);
    const early = await olderCopy(P);
    await sleep(2600);
    const st = { early, doc: await P.ev(`!!window.__a14doc`), said: await olderCopy(P).catch(() => false), same: (await paneText(P)) === TEXT };
    await P.ev(`(${late ? `window.__sbAdvance(${T + 600001}), ` : ""}window.__letGo(), true)`);
    await freshDoc(P);
    if (late) {
      ok(st.doc && (await A.quiet(3000)) && A.hellos === h && !(await recordFacts(P)) && (await P.bar()).act === "Connect", "A14-11q.late: shown 9 min 59.5 s after it left, its save ended past 10 min: no hello, the record gone, Connect offered", { ...st, hellos: A.hellos - h });
      return;
    }
    await connectedNow(P);
    await A.newGrant(n0);
    const text = await fileText(A, path);
    ok(!st.early && st.doc && st.said && st.same && text === TEXT, "A14-11q: a save slower than a second: the page waits for it and says so, then loads afresh by itself, the text in the file", { ...st, text });
  });

  // A14-11ta: a file only opened, whose editor shows it a little differently (a Markdown file's blank first lines, a code
  // file's CRLF line ends): neither Back nor a close writes it, or keeps a copy
  await run("A14-11ta", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    const c = await chat(P, A);
    for (const [path, text] of [["/blank.md", "\n# Hello\n\n"], ["/crlf.py", "a = 1\r\nb = 2\r\n"]]) {
      await showFile(P, A, c, path, text);
      if (path.endsWith(".py")) { await click(P, "#artifacts .mode-toggle"); await P.until(`!!document.querySelector('${FILE_TA}')`); }
      const rev = (await does(A, "workspace.read", { path })).rev;
      await markDoc(P);
      await P.ev(`(${HIDE}, ${SHOW}, true)`).catch(() => {});
      await freshDoc(P);
      await connectedNow(P);
      const r = await does(A, "workspace.read", { path });
      ok(r.content.text === text && r.rev === rev, `A14-11ta: ${path}, opened and not edited: back from the cache its bytes are as they were`, { text: r.content.text, rev, now: r.rev });
      await P.until(`document.querySelector('#artifacts .file-path')?.textContent.includes(${JSON.stringify(path)}) && document.querySelector('#artifacts .saved')?.textContent === "Saved"`);
      if (path.endsWith(".py") && !(await P.ev(`!!document.querySelector('${FILE_TA}')`))) await click(P, "#artifacts .mode-toggle");
      await sleep(300);
      await P.ev(`(document.querySelector('#artifacts [data-close="a${path}"]').click(), true)`);
      await sleep(1200);
      const l = await does(A, "workspace.list", { folder: "/" });
      ok((await fileText(A, path)) === text && !/\(copy\)/.test(JSON.stringify(l)), `A14-11ta: ${path}: nor does closing it write it, or keep a copy`, { text: await fileText(A, path), l: JSON.stringify(l).slice(0, 300) });
    }
  });

  // A14-11tb: typed back to what the file had while the save of what was typed before is still under way: Back waits for
  // it, and the file ends as the editor has it
  await run("A14-11tb", async (B, A) => {
    const P = await B.tab({ retry: true }), path = "/undo.py", FIRST = "original = 1\n";
    await pair(P, A, site, "page");
    await showFile(P, A, await chat(P, A), path, FIRST);
    // (each write of the store acknowledged 2.5 s after it is made)
    await P.ev(`(() => {
      const T = IDBTransaction.prototype, d = Object.getOwnPropertyDescriptor(T, "oncomplete"), add = T.addEventListener;
      window.__acks = 0;
      const late = (t, f) => t.mode !== "readwrite" || !f || !/workspace/.test(t.db.name) ? f : (e) => { window.__acks++; setTimeout(() => (f.handleEvent ?? f).call(t, e), 2500); };
      Object.defineProperty(T, "oncomplete", { ...d, set(f) { d.set.call(this, late(this, f)); } });
      T.addEventListener = function (k, f, ...r) { return add.call(this, k, k === "complete" ? late(this, f) : f, ...r); };
      return true;
    })()`);
    await typeFile(P, path, "intermediate = 2\n");
    await P.until(`window.__acks > 0`);
    await typeFile(P, path, FIRST);
    const mid = await P.ev(`document.querySelector('#artifacts .saved').textContent`);
    await markDoc(P);
    await P.ev(`(${HIDE}, ${SHOW}, true)`).catch(() => {});
    await freshDoc(P);
    await connectedNow(P);
    ok(mid === "Saving…" && (await fileText(A, path)) === FIRST, "A14-11tb: an edit taken back while its save is under way: back from the cache the file is as the editor had it", { mid, text: await fileText(A, path) });
  });

  // A14-11tc: a notebook moved elsewhere with a change in it not saved: what is shown is in this page alone, and it stays
  await run("A14-11tc", async (B, A) => {
    const P = await B.tab({ retry: true });
    let asked = 0;
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asked++; void P.send("Page.handleJavaScriptDialog", { accept: false }); } });
    await pair(P, A, site, "page");
    const conversation = await chat(P, A), T = "#artifacts .file-body textarea";
    await does(A, "workspace.create", { path: "/moved.ipynb", content: { json: { cells: [{ id: "c1", type: "code", code: "1 + 1" }] } } });
    for (const event of [{ type: "turn_started" }, { type: "artifact", id: "a1", kind: "notebook", title: "moved", path: "/moved.ipynb" }, { type: "turn_finished", outcome: "completed" }]) A.page.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: { conversation, turn_id: "t-nb", event } }));
    await P.until(`!!document.querySelector('${T}')`);
    await sleep(1000);
    await click(P, T);
    await P.send("Input.insertText", { text: "# in this page alone\n" });
    await does(A, "workspace.rename", { from: "/moved.ipynb", to: "/there.ipynb" });
    const let_go = await until2(() => P.ev(`/moved or removed/.test(document.querySelector('#artifacts').innerText)`), 5000);
    const stored = JSON.stringify(await does(A, "workspace.read", { path: "/there.ipynb" })).includes("in this page alone");
    await markDoc(P);
    await P.ev(`(${HIDE}, ${SHOW}, true)`).catch(() => {});
    await until2(() => olderCopy(P), 8000);
    await sleep(1000);
    const st = { let_go, stored, doc: await P.ev(`!!window.__a14doc`), said: await olderCopy(P).catch(() => false), has: await P.ev(`!!document.querySelector('${T}')?.value.includes("in this page alone")`) };
    void P.send("Page.reload", {}).catch(() => {});
    await until2(async () => asked === 1, 8000);
    ok(let_go && !stored && st.doc && st.said && st.has && asked === 1, "A14-11tc: a notebook let go with a change not saved: back from the cache the page stays with it, says so, and a reload by hand is asked about", { ...st, asked });
  });

  // A14-11td: a board's change still being drawn as the page is shown again (KaTeX on its way, which its math needs): the
  // page waits for it, whichever way it ends
  const board = async (P, A, name) => {
    const path = `/${name}.board.json`, F = "document.querySelector('#artifacts .board-frame')", row = `#side-files-body .frow[data-path="${path}"]`;
    await does(A, "workspace.create", { path, content: { json: { title: name, nodes: [{ id: "n", x: 40, y: 40, text: "first" }], edges: [] } } });
    await P.until(`!!document.querySelector('${row}')`);
    await click(P, row);
    await P.until(`!!${F}?.contentDocument?.documentElement?.dataset.asks && /"n"/.test(JSON.stringify(${F}.contentWindow.sagebrush?.board?.snapshot?.()?.doc ?? null))`, 30000);
    return {
      F,
      edit: (text, more = "") => `${F}.contentWindow.sagebrush.board.edit((d) => { const x = (d.pages ? d.pages[0].nodes : d.nodes).find((x) => x.id === "n"); x.text = ${JSON.stringify(text)}; ${more} }).catch?.(() => {})`,
      saved: async () => JSON.stringify((await does(A, "workspace.read", { path })).content),
    };
  };
  /** The page's math held until `go(how)`: "load" or "fail". */
  const holdMath = async (B, P) => {
    const M = { n: 0, how: null, waiting: [] };
    const end = (id) => void P.send(...(M.how === "fail" ? ["Fetch.failRequest", { requestId: id, errorReason: "ConnectionFailed" }] : ["Fetch.continueRequest", { requestId: id }])).catch(() => {});
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Fetch.requestPaused") { M.n++; if (M.how) end(m.params.requestId); else M.waiting.push(m.params.requestId); } });
    M.go = (how) => { M.how = how; for (const id of M.waiting.splice(0)) end(id); };
    await P.send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-math*" }] });
    return M;
  };
  for (const [id, what] of [["A14-11td", "a reload by hand meanwhile"], ["A14-11td.second", "a second edit meanwhile"], ["A14-11td.other", "an edit made once the board had answered, a file beside it still being saved"], ["A14-11td.fail", "its math can't be loaded"], ["A14-11td.draw", "it can't be drawn"]]) await run(id, async (B, A) => {
    const P = await B.tab({ retry: true }), LAST = "important $y^2$", way = id.slice(8);
    let asked = 0;
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asked++; void P.send("Page.handleJavaScriptDialog", { accept: false }); } });
    await pair(P, A, site, "page");
    const c = await chat(P, A);
    if (way === ".other") await showFile(P, A, c, "/beside.py", "first = 1\n");
    const b = await board(P, A, "math"), M = await holdMath(B, P);
    await click(P, "#editor"); // (a person's press: the browser asks only of a page that was used)
    await markDoc(P);
    if (way === ".second" || way === ".other") {
      if (way === ".other") { await P.ev(`(document.querySelector('#artifacts [data-tab="a/beside.py"]').click(), true)`); await P.until(`!document.querySelector('#artifacts .mode-toggle').hidden && document.querySelector('#artifacts .mode-toggle').offsetParent`); }
      await P.ev(HOLD_WS);
      if (way === ".other") await typeFile(P, "/beside.py", "last = 2\n"); else await P.ev(`(${b.edit("first edit")}, true)`);
      await sleep(300);
      await P.ev(`(${HIDE}, ${SHOW}, true)`);
      await sleep(1500); // (the frame takes input again: its page may ask)
      await P.ev(`(${b.edit(LAST)}, true)`);
      await until2(async () => M.n > 0, 5000);
      await P.ev(`(window.__letGo(), true)`);
      await sleep(2000);
      const here = await P.ev(`!!window.__a14doc`);
      M.go("load");
      await freshDoc(P);
      await connectedNow(P);
      ok(here && (await b.saved()).includes(LAST) && asked === 0, `${id}: ${what}${way === ".second" ? ", the first still being saved" : ""}: the page waits for both`, { here, saved: (await b.saved()).slice(0, 200), asked });
      return;
    }
    // (.draw: the drawing fails after its math came, however often it is tried)
    if (way === ".draw") await P.ev(`(${b.F}.contentDocument.createElement = () => { throw new Error("can't draw"); }, true)`);
    await P.ev(`(${b.edit(LAST)}, ${HIDE}, ${SHOW}, true)`);
    if (way !== ".draw") await until2(async () => M.n > 0, 5000);
    await sleep(1800);
    const says = await saysTop(P), here = await P.ev(`!!window.__a14doc`);
    if (way === "") {
      void P.send("Page.reload", {}).catch(() => {});
      await until2(async () => asked === 1, 5000);
      const stays = asked === 1 && (await P.ev(`!!window.__a14doc`));
      M.go("load");
      await freshDoc(P);
      await connectedNow(P);
      ok(here && /being|Checking/.test(says) && stays && (await b.saved()).includes(LAST), `${id}: ${what}: the browser asks first; then it loads afresh by itself, the change in the file`, { says, here, asked, saved: (await b.saved()).slice(0, 200) });
      return;
    }
    M.go(way === ".draw" ? "load" : "fail");
    if (way === ".fail") {
      await freshDoc(P);
      await connectedNow(P);
      return ok(here && (await b.saved()).includes(LAST), `${id}: ${what}: the change is kept all the same, and the page loads afresh`, { here, says, saved: (await b.saved()).slice(0, 200) });
    }
    const said = await until2(() => olderCopy(P), 8000);
    await sleep(1500);
    const still = await P.ev(`!!window.__a14doc`);
    void P.send("Page.reload", {}).catch(() => {});
    await until2(async () => asked === 1, 5000);
    ok(said && still && asked === 1, `${id}: ${what}, so it isn't saved: the page stays, says so, and a reload by hand is asked about`, { said, still, asked });
  });

  // A14-11r: a persisted pagehide with no pageshow after it, the document going on: at its first use (typed in, focused, pressed,
  // or visible again) it loads afresh as if shown from the cache, once, and saves chats again
  for (const [id, use] of [["A14-11r", `document.querySelector('#editor').dispatchEvent(new Event("input", { bubbles: true }))`], ["A14-11r.focus", `dispatchEvent(new Event("focus"))`], ["A14-11r.press", `document.querySelector('#editor').dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`], ["A14-11r.key", `document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }))`], ["A14-11r.visible", `document.dispatchEvent(new Event("visibilitychange"))`]]) await run(id, async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    const n0 = A.grants().length, h = A.hellos;
    await cacheIt(P, A);
    await sleep(1500);
    const waits = await P.ev(`!!window.__a14doc`), l0 = P.loads;
    await P.ev(`(${use}, ${use}, true)`);
    await freshDoc(P);
    await connectedNow(P);
    await A.newGrant(n0);
    await sleep(2000);
    const once = P.loads === l0 + 1 && A.hellos === h + 1;
    const conversation = await chat(P, A);
    ok(waits && once && (await threadsIn(P)).includes(conversation), `${id}: a page that left for the cache and goes on without being shown from it: used, it loads afresh, once, reconnects, and saves its chats`, { waits, loads: P.loads - l0, hellos: A.hellos - h });
  });

  // A14-11o: into the cache while the page still opens its storage, its record of the grant not taken yet: it isn't
  // taken by that document when the storage opens after, so the return restores the grant
  await run("A14-11o", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    const g1 = A.grants().at(-1), n0 = A.grants().length, h = A.hellos;
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: SLOW_WS_OPEN(3000) });
    await P.reload();
    await cacheIt(P, A);
    const early = await P.ev(`window.__slowWs.answered === 0`);
    await P.until(`window.__slowWs.answered > 0`);
    // (the opened page's own focus is no use of it: it stays)
    const quiet = await A.quiet(2000), rec = await recordFacts(P), stays = await P.ev(`(document.querySelector("#editor .mb").focus(), !!window.__a14doc)`);
    await sleep(500);
    const still = await P.ev(`!!window.__a14doc`);
    await uncache(P);
    await connectedNow(P);
    ok(early && quiet && stays && still && rec && A.hellos === h + 1 && canon(await A.newGrant(n0)) === canon(g1), "A14-11o: cached before the page's storage opened: the record is left for the return, which restores the same grant", { early, quiet, stays, still, rec: !!rec, hellos: A.hellos - h });
  });

  // ---- the next UI (?ui=next), whose chats are kept in a store that writes by itself and merges the tabs' copies
  // (agent-chat/thread-store.ts): A14-11t..y
  const NC = (id, title, text) => ({ id, title, entries: [{ kind: "user", id: "u-" + id, text, mode: "note", time: 1 }], artifacts: [], applied_seq: 0 });
  /** The store holding `chats` alone, nothing else kept in the browser. */
  const seedNext = async (P, chats, also = "") => {
    await P.send("Page.navigate", { url: `${site}/agents/connect/` });
    await P.until(`location.pathname === "/agents/connect/" && document.readyState === "complete"`);
    await P.ev(`(async () => {
      localStorage.clear(); sessionStorage.clear(); localStorage.setItem("sb-ui", "next"); ${also}
      await new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-agents-chats"); q.onsuccess = q.onerror = q.onblocked = () => r(); });
      const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-agents-chats", 1); q.onupgradeneeded = () => { q.result.createObjectStore("threads", { keyPath: "id" }); q.result.createObjectStore("meta", { keyPath: "key" }); }; q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
      await new Promise((r, no) => { const tx = db.transaction("threads", "readwrite"); for (const t of ${JSON.stringify(chats)}) tx.objectStore("threads").put({ id: t.id, rev: 1, at: 1, json: JSON.stringify(t) }); tx.oncomplete = r; tx.onerror = () => no(tx.error); });
      db.close();
      return true;
    })()`);
  };
  const THREE = [NC("one", "One", "first words"), NC("two", "Two", "second words"), NC("three", "Three", "third words")];
  const openNext = async (P, q) => { await P.navigate(`${site}/agents/?${q}`); await P.until(`!!window.__sbChatStore && document.querySelectorAll("#threads .thread").length > 0`); await sleep(500); };
  const storedNext = (P) => P.ev(`window.__sbChatStore.read().then((s) => s.threads.map((t) => ({ id: t.id, title: t.title, texts: t.entries.filter((e) => e.kind === "user").map((e) => e.text) })))`);
  const byId = (list, id) => list.find((t) => t.id === id);
  const journalsIn = (P) => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-agents-pending-v1:")).length`);
  const placeOf = (P) => P.ev(`({ q: location.search, home: document.body.classList.contains("file-main"), chat: document.querySelector("#threads .thread.on, #threads .on .thread, #threads [aria-current] .thread, #threads .thread[aria-current]")?.dataset.thread ?? null, file: document.querySelector("#artifacts .tab.on")?.dataset.tab ?? null })`);
  /** A chat's new name typed in its row, not entered yet; then entered in the step the page goes into the cache. */
  const naming = async (P, id) => { await threadMenu(P, id, "Rename"); await P.until(`!!document.querySelector("#threads input.trename")`); };
  const NAME = (title) => `((i) => { i.value = ${JSON.stringify(title)}; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); })(document.querySelector("#threads input.trename"))`;
  /** From here on, what the document writes: records put in any database, localStorage and sessionStorage set or removed. */
  const WATCH_WRITES = `(() => { const W = (window.__writes = []); for (const m of ["put", "add", "delete"]) { const f = IDBObjectStore.prototype[m]; IDBObjectStore.prototype[m] = function (...a) { W.push(this.transaction.db.name + ":" + this.name); return f.apply(this, a); }; } for (const m of ["setItem", "removeItem"]) { const f = Storage.prototype[m]; Storage.prototype[m] = function (k, ...a) { W.push(m + ":" + k); return f.call(this, k, ...a); }; } })()`;
  const FULL = `IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); }`;

  // A14-11t: a save waiting as the page goes into the cache, its write not made (as when the browser freezes the page
  // first); another tab goes on in the same chat, renames one, deletes one and makes one; Back: everything of both, at
  // the same place, a chat or Home
  for (const [id, q] of [["A14-11t", "ui=next&chat=one"], ["A14-11t.home", "ui=next&home"]]) await run(id, async (B) => {
    const P = await B.tab({ retry: true });
    await seedNext(P, THREE);
    await openNext(P, q);
    const Q = await B.tab({ retry: true });
    await openNext(Q, "ui=next&chat=one&speed=20");
    await P.send("Page.bringToFront");
    const was = await placeOf(P);
    await naming(P, "one");
    await markDoc(P);
    const left = await P.ev(`(async () => { ${FULL}; ${NAME("Named as it left")}; ${HIDE}; await new Promise((r) => setTimeout(r, 300)); return true; })()`);
    const kept = { journals: await journalsIn(P), title: byId(await storedNext(Q), "one").title };
    ok(left && kept.journals === 1 && kept.title === "One", `${id}: a save waiting as the page goes into the cache is in its journal, its write not made`, kept);
    await Q.send("Page.bringToFront");
    await Q.draft("from the other tab");
    await Q.ev(`document.querySelector("#send").click()`);
    await Q.until(`document.querySelectorAll(".turn").length > 0 && document.querySelector("#stop").hidden`);
    await naming(Q, "two");
    await Q.ev(`(${NAME("Named since")}, true)`);
    await threadMenu(Q, "three", "Delete");
    await Q.ev(`(document.querySelector("#new").click(), true)`);
    await Q.draft("a chat made since");
    await Q.ev(`document.querySelector("#send").click()`);
    await Q.until(`document.querySelectorAll(".turn").length > 0 && document.querySelector("#stop").hidden`);
    await sleep(1500);
    await P.send("Page.bringToFront");
    await P.ev(`(${SHOW}, true)`).catch(() => {});
    await freshDoc(P);
    await P.until(`!!window.__sbChatStore`);
    await sleep(2500);
    const s = await storedNext(P), now = await placeOf(P), one = byId(s, "one");
    ok(one?.title === "Named as it left" && one.texts.join() === "first words,from the other tab" && byId(s, "two")?.title === "Named since" && !byId(s, "three") && s.some((t) => t.texts.includes("a chat made since")) && (await journalsIn(P)) === 0, `${id}: Back: the name given as it left and what the other tab wrote, renamed, deleted and made since are all there`, s);
    ok(JSON.stringify(now) === JSON.stringify(was) && now.home === (id !== "A14-11t"), `${id}: at the same place, the address too`, { was, now });
    await Q.send("Page.bringToFront"); // (a tab in the background draws nothing)
    ok(await until2(() => Q.ev(`/Named as it left/.test(document.querySelector('#threads .thread[data-thread="one"]').textContent)`), 10000), `${id}: and the other tab shows the name too`);
  });

  // A14-11u: cached with an open model's turn running in the page (its reply streaming) and a save waiting, the document
  // not frozen: the save is made, the model stopped, and then the document writes nothing, though another tab changes
  // the same chat; its return keeps that tab's changes
  for (const [id, q] of [["A14-11u", "ui=next&chat=one"], ["A14-11u.home", "ui=next&home"]]) await run(id, async (B) => {
    let asked = 0, streaming = 0;
    const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    const model = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch(req) {
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (!req.url.endsWith("/chat/completions")) return Response.json({ data: req.url.endsWith("/key") ? { limit: null, usage: 0 } : [] }, { headers: CORS });
      asked++; streaming++;
      let t = 0;
      const part = (delta) => new TextEncoder().encode(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
      return new Response(new ReadableStream({ start(c) { c.enqueue(part({ role: "assistant", content: "word " })); t = setInterval(() => { try { c.enqueue(part({ content: "word " })); } catch {} }, 100); }, cancel() { clearInterval(t); streaming--; } }), { headers: { ...CORS, "content-type": "text/event-stream" } });
    } });
    try {
      const P = await B.tab({ retry: true });
      const chats = structuredClone(THREE);
      chats[0].openModel = { provider: "openrouter", model: "tiny/agent-1b", name: "Agent 1B", tools: false };
      await seedNext(P, chats, `localStorage.setItem("sb-open-model-openrouter", "http://127.0.0.1:${model.port}/api/v1"); localStorage.setItem("sb-open-model-keys-v2", JSON.stringify({ '': { openrouter: "sk-or-v1-${"0123456789abcdef".repeat(4)}" } }));`);
      const Q = await B.tab({ retry: true });
      await openNext(Q, "ui=next&chat=two");
      await openNext(P, "ui=next&chat=one");
      await P.send("Page.bringToFront");
      await P.draft("go on");
      await P.ev(`document.querySelector("#send").click()`);
      await P.until(`/word word/.test(document.querySelector("#log").textContent)`);
      // (and one waiting behind the turn, which its end must not send)
      await P.draft("and then this");
      await P.ev(`(document.querySelector("#queue") ?? document.querySelector("#send")).click()`);
      if (q.includes("home")) { await P.ev(`(document.querySelector("#brand").click(), true)`); await P.until(`document.body.classList.contains("file-main")`); }
      const n = asked, was = await placeOf(P);
      await naming(P, "one");
      await markDoc(P);
      await P.ev(`(${NAME("Named as it left")}, ${HIDE}, setTimeout(() => ${WATCH_WRITES}, 500), true)`);
      await sleep(700);
      const saved = byId(await storedNext(Q), "one");
      ok(n > 0 && saved.title === "Named as it left" && saved.texts.includes("go on"), `${id}: what waited is stored as the page goes into the cache`, { n, saved });
      await naming(Q, "one");
      await Q.ev(`(${NAME("Named by the other tab")}, true)`);
      await Q.ev(`(document.querySelector('#threads .thread[data-thread="one"]').click(), true)`);
      await sleep(3000);
      const writes = await P.ev(`window.__writes`), still = await P.ev(`!!window.__a14doc`);
      ok(still && writes.length === 0 && streaming === 0 && asked === n, `${id}: then it writes nothing, the model stopped and the message waiting behind it not sent, while another tab changes the same chat`, { still, writes: [...new Set(writes)], streaming, asked: asked - n });
      await P.ev(`(${SHOW}, true)`).catch(() => {});
      await freshDoc(P);
      await P.until(`!!window.__sbChatStore`);
      await sleep(1500);
      const one = byId(await storedNext(P), "one"), now = await placeOf(P);
      const running = await P.ev(`window.__sbChatStore.read().then((s) => s.threads.find((t) => t.id === "one").entries.filter((e) => e.kind === "turn" && !e.outcome).length)`);
      ok(one.title === "Named by the other tab" && one.texts.includes("go on") && one.texts.includes("and then this") && running === 0 && now.q === was.q && now.home === was.home, `${id}: Back: the other tab's name kept, the messages too, the turn ended, the same place`, { one, running, was, now });
    } finally { model.stop(true); }
  });

  // A14-11u.load: the same with the open models' code still on its way: a message sent and one waiting behind it are
  // kept, and neither goes to the model, though the code comes while the page is cached
  await run("A14-11u.load", async (B) => {
    let asked = 0, held = [];
    const model = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req) { if (req.url.endsWith("/chat/completions") && req.method === "POST") asked++; return Response.json({ data: [] }, { headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } }); } });
    try {
      const P = await B.tab({ retry: true }), chats = structuredClone(THREE);
      chats[0].openModel = { provider: "openrouter", model: "tiny/agent-1b", name: "Agent 1B", tools: false };
      await seedNext(P, chats, `localStorage.setItem("sb-open-model-openrouter", "http://127.0.0.1:${model.port}/api/v1"); localStorage.setItem("sb-open-model-keys-v2", JSON.stringify({ '': { openrouter: "sk-or-v1-${"0123456789abcdef".repeat(4)}" } }));`);
      const Q = await B.tab({ retry: true });
      await openNext(Q, "ui=next&chat=two");
      B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Fetch.requestPaused") held.push(m.params.requestId); });
      await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/open-models.js*" }] });
      await openNext(P, "ui=next&chat=one");
      await P.send("Page.bringToFront");
      await P.draft("go on");
      await P.ev(`(document.querySelector("#send").click(), true)`);
      await until2(async () => held.length > 0, 5000);
      await P.draft("and then this");
      await P.ev(`((document.querySelector("#queue") ?? document.querySelector("#send")).click(), true)`);
      await markDoc(P);
      const n = held.length;
      await P.ev(`(${HIDE}, setTimeout(() => ${WATCH_WRITES}, 500), true)`);
      await sleep(700);
      await P.send("Fetch.disable"); // (what was held goes on)
      await sleep(3000);
      const writes = await P.ev(`window.__writes`), one = byId(await storedNext(Q), "one");
      ok(n > 0 && asked === 0 && writes.length === 0 && one.texts.includes("go on") && one.texts.includes("and then this"), "A14-11u.load: cached while the models' code loads: both messages stored, none sent when the code comes, nothing written", { n, asked, writes: [...new Set(writes)], one });
      await P.ev(`(${SHOW}, true)`).catch(() => {});
      await freshDoc(P);
      await P.until(`!!window.__sbChatStore`);
      await sleep(1500);
      const now = byId(await storedNext(P), "one"), running = await P.ev(`window.__sbChatStore.read().then((s) => s.threads.find((t) => t.id === "one").entries.filter((e) => e.kind === "turn" && !e.outcome).length)`);
      ok(now.texts.filter((x) => x === "go on").length === 1 && now.texts.filter((x) => x === "and then this").length === 1 && running === 0 && asked === 0, "A14-11u.load: Back: both messages once, no turn running, nothing sent by itself", { now, running, asked });
    } finally { model.stop(true); }
  });

  // A14-11v: storage full as the page goes: the change is neither stored nor in the journal, so the page stays when it's
  // shown again and says so, a reload by hand is asked about, and once there is room it is kept
  await run("A14-11v", async (B) => {
    const P = await B.tab({ retry: true });
    let asks = 0;
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asks++; void P.send("Page.handleJavaScriptDialog", { accept: false }); } });
    await seedNext(P, THREE);
    await openNext(P, "ui=next&chat=one");
    await naming(P, "one");
    await markDoc(P);
    await P.ev(`(() => { const put = IDBObjectStore.prototype.put, set = Storage.prototype.setItem; window.__room = () => { IDBObjectStore.prototype.put = put; Storage.prototype.setItem = set; }; ${FULL}; Storage.prototype.setItem = function (k) { throw new DOMException("full", "QuotaExceededError"); }; ${NAME("Only in this page")}; ${HIDE}; ${SHOW}; return true; })()`);
    const said = await until2(() => olderCopy(P), 10000);
    await sleep(1500);
    const st = { doc: await P.ev(`!!window.__a14doc`), text: await P.ev(`document.querySelector("#older-copy").textContent`), asks };
    await click(P, "#editor");
    void P.send("Page.reload", {}).catch(() => {});
    await waitFor(curCase, "the browser's question", () => asks === 1, 10000);
    const stays = await P.ev(`!!window.__a14doc`);
    ok(said && st.doc && st.asks === 0 && /a change in a chat isn't saved/.test(st.text) && stays, "A14-11v: storage full: back from the cache the page stays, says a chat's change isn't saved, and a reload by hand is asked about first", { said, ...st, stays });
    await P.ev(`(window.__room(), true)`);
    void P.send("Page.reload", {}).catch(() => {});
    await freshDoc(P);
    await P.until(`!!window.__sbChatStore`);
    await sleep(1000);
    ok(asks === 1 && byId(await storedNext(P), "one").title === "Only in this page", "A14-11v: once there is room, the reload isn't asked about and the change is kept", { asks });
  });

  // (the classic page, whose chats and drafts are in localStorage: a chat's name, then a draft, refused there)
  for (const [id, what] of [["A14-11v.classic", "name"], ["A14-11v.draft", "draft"]]) await run(id, async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    const c = await chat(P, A);
    if (what === "name") await naming(P, c);
    await markDoc(P);
    await P.ev(`(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, ...a) { if (/^sagebrush-agents-(preview|drafts)/.test(k)) throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, ...a); }; return true; })()`);
    if (what === "name") await P.ev(`(${NAME("Only in this page")}, true)`); else await P.draft("only in this page");
    await P.ev(`(${HIDE}, ${SHOW}, true)`);
    const said = await until2(() => olderCopy(P), 10000);
    await sleep(3500);
    ok(said && (await P.ev(`!!window.__a14doc && /a change in a chat isn't saved/.test(document.querySelector("#older-copy").textContent)`)), `${id}: storage full: a chat's ${what} it refused keeps the classic page too, which says so`, { said });
  });

  // (a first visit to the classic page with a hundred characters of localStorage left: the draft fits, its chat doesn't,
  //  and a draft of no chat comes back nowhere; and a draft longer than one kept)
  for (const [id, room, text] of [["A14-11v.nearly", 100, "my new draft for later"], ["A14-11v.long", null, "long ".repeat(15_000)]]) await run(id, async (B) => {
    const P = await B.tab({ retry: true });
    await P.send("Page.navigate", { url: `${site}/agents/connect/` });
    await P.until(`location.pathname === "/agents/connect/" && document.readyState === "complete"`);
    await P.ev(`(localStorage.clear(), sessionStorage.clear(), true)`);
    await P.navigate(`${site}/agents/?ui=classic`);
    await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && document.querySelectorAll("#threads .thread").length > 0`);
    await markDoc(P);
    if (room) await P.ev(`(() => { let s = ""; const put = (n) => { try { localStorage.setItem("fill", "x".repeat(n)); return true; } catch { return false; } }; let lo = 0, hi = 6_000_000; while (lo < hi) { const m = Math.ceil((lo + hi) / 2); if (put(m)) lo = m; else hi = m - 1; } return put(lo - ${room}); })()`);
    await P.draft(text);
    await P.ev(`(${HIDE}, ${SHOW}, true)`);
    const said = await until2(() => olderCopy(P), 10000);
    const st = await P.ev(`({ doc: !!window.__a14doc, text: document.querySelector("#editor").textContent, value: [...document.querySelectorAll("#editor textarea")].map((t) => t.value).join(), why: document.querySelector("#older-copy").textContent })`);
    ok(said && st.doc && (st.text + st.value).replace(/\s/g, "").includes(text.replace(/\s/g, "")) && /a change in a chat isn't saved/.test(st.why), `${id}: a draft ${room ? "whose chat finds no room in storage" : "longer than one kept"}: back from the cache the page stays with it, and says so`, { said, doc: st.doc, text: st.text.slice(0, 80), value: st.value.length, why: st.why });
  });

  // (no IndexedDB and no localStorage: the chats are in this page alone, whatever the store says it wrote)
  await run("A14-11v.none", async (B) => {
    const P = await B.tab({ retry: true });
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined }); Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });` });
    await openNext(P, "ui=next");
    const id = await P.ev(`document.querySelector("#threads .thread").dataset.thread`);
    await naming(P, id);
    await markDoc(P);
    await P.ev(`(${NAME("New name")}, true)`);
    await until2(async () => (await storedNext(P))[0]?.title === "New name", 5000); // (what the store takes for stored)
    const kind = await P.ev(`window.__sbChatStore.kind()`);
    await P.ev(`(${HIDE}, ${SHOW}, true)`);
    const said = await until2(() => olderCopy(P), 10000);
    const st = await P.ev(`({ doc: !!window.__a14doc, row: document.querySelector("#threads .thread").textContent, why: document.querySelector("#older-copy").textContent })`);
    ok(kind === "memory" && said && st.doc && /New name/.test(st.row) && /a change in a chat isn't saved/.test(st.why), "A14-11v.none: no storage for the chats: back from the cache the page stays with them, and says so", { kind, said, ...st });
  });

  // A14-11v.undo: a chat's name changed, and back while that is being stored (stored, the page yet to hear so); then away
  // and Back: the page finishes its save, and only then loads afresh
  await run("A14-11v.undo", async (B) => {
    const P = await B.tab({ retry: true });
    await seedNext(P, THREE);
    await openNext(P, "ui=next&chat=one");
    await markDoc(P);
    await P.ev(`(() => { const d = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete"); window.__late = 0; Object.defineProperty(IDBTransaction.prototype, "oncomplete", { ...d, set(f) { const slow = this.mode === "readwrite" && this.db.name === "sagebrush-agents-chats" && !window.__late; if (slow) window.__late = 1; d.set.call(this, slow ? (e) => { window.__late = 2; setTimeout(() => { sessionStorage.setItem("__heard", "1"); f(e); }, 3000); } : f); } }); return true; })()`);
    await naming(P, "one");
    await P.ev(`(${NAME("Intermediate")}, true)`);
    await P.until(`window.__late === 2`); // (stored)
    await naming(P, "one");
    await P.ev(`(${NAME("One")}, sessionStorage.removeItem("__heard"), ${HIDE}, ${SHOW}, true)`);
    await freshDoc(P);
    const waits = (await P.ev(`sessionStorage.getItem("__heard")`)) === "1";
    await P.until(`!!window.__sbChatStore`);
    await until2(async () => (await journalsIn(P)) === 0, 5000);
    const one = byId(await storedNext(P), "one"), row = await P.ev(`document.querySelector('#threads .thread[data-thread="one"]').textContent`);
    ok(waits && one.title === "One" && /One/.test(row) && !/Intermediate/.test(row) && (await journalsIn(P)) === 0, "A14-11v.undo: a name changed and back while the change was being stored: back from the cache it is the old one, loaded once that is stored", { waits, one, row });
  });

  // A14-11v.stalled: the chats' database never answers: the page takes nothing typed for half a minute at most, then stays
  await run("A14-11v.stalled", async (B) => {
    const P = await B.tab({ retry: true });
    await seedNext(P, THREE);
    await openNext(P, "ui=next&chat=one");
    await markDoc(P);
    await naming(P, "one");
    await P.ev(`(IDBObjectStore.prototype.put = function () { (window.__open = this.transaction); const again = () => { try { this.get("x").onsuccess = again; } catch {} }; again(); }, ${NAME("Named as it left")}, ${HIDE}, ${SHOW}, true)`);
    const checking = await until2(() => P.ev(`/Checking that/.test(document.querySelector("#older-copy").textContent)`), 5000), t0 = Date.now();
    const said = await until2(() => olderCopy(P), 45000), ms = Date.now() - t0;
    await click(P, "#editor");
    await P.send("Input.insertText", { text: "typed after" });
    const st = await P.ev(`({ doc: !!window.__a14doc, text: document.querySelector("#editor").textContent + [...document.querySelectorAll("#editor textarea")].map((t) => t.value).join(), why: document.querySelector("#older-copy").textContent })`);
    ok(checking && said && ms > 20000 && st.doc && /typed after/.test(st.text) && /a change in a chat isn't saved/.test(st.why), "A14-11v.stalled: the chats' database not answering: after half a minute the page stays, says so, and takes typing again", { checking, said, ms, ...st });
    await P.ev(`(window.__open.abort(), true)`);
  });

  // A14-11w: into the cache while the page still waits for its chats: shown again it loads afresh, before they came or
  // after, writing nothing, with what another tab changed meanwhile
  for (const [id, late] of [["A14-11w", true], ["A14-11w.early", false]]) await run(id, async (B) => {
    const P = await B.tab({ retry: true });
    await seedNext(P, THREE);
    const Q = await B.tab({ retry: true });
    await openNext(Q, "ui=next&chat=one");
    // (both opens: the early read's, in the page's head, and the store's own, by when the page listens)
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!sessionStorage.getItem("__slowOnce")) { sessionStorage.setItem("__slowOnce", "1"); ${SLOW_WS_OPEN(3000, 2, "sagebrush-agents-chats")}; ${WATCH_WRITES}; }` });
    void P.send("Page.navigate", { url: `${site}/agents/?ui=next&chat=two` }).catch(() => {});
    await P.until(`window.__slowWs?.made > 1 && location.pathname === "/agents/"`);
    await markDoc(P);
    const early = await P.ev(`(${HIDE}, window.__writes.length = 0, window.__slowWs.answered === 0 && !window.__sbChatStore)`);
    await naming(Q, "two");
    await Q.ev(`(${NAME("Named since")}, true)`);
    await sleep(700);
    let writes = [];
    if (late) { await P.until(`!!window.__sbChatStore`); await sleep(1500); writes = (await P.ev(`window.__writes`)).filter((w) => /sagebrush-agents-(chats|thread|index|pending|current|live|drafts|preview)|sb-home/.test(w)); }
    await P.ev(`(${SHOW}, true)`).catch(() => {});
    await freshDoc(P);
    await P.until(`!!window.__sbChatStore`);
    await sleep(1000);
    const s = await storedNext(P), at = await placeOf(P);
    ok(early && writes.length === 0 && s.length === 3 && byId(s, "two").title === "Named since" && /chat=two/.test(at.q) && !at.home, `${id}: cached before its chats were read, ${late ? "shown after" : "shown before they were"}: loaded afresh on the same chat, nothing of its own written`, { early, writes, s, at });
  });

  // A14-11x: a real Back to a chat, to Home, and to Home with a file open: the same place, the same file, the draft too,
  // and the name given in the step it left
  await run("A14-11x", async (B) => {
    const P = await B.tab({ retry: true });
    await seedNext(P, THREE);
    for (const q of ["ui=next&chat=two", "ui=next&home", "file"]) {
      if (q !== "file") await openNext(P, q);
      else { await P.ev(`(document.querySelector('#home [data-home="board"]').click(), true)`); await P.until(`!!document.querySelector("#artifacts .board-frame") && /file=/.test(location.search)`, 30000); await sleep(2000); }
      if (q.includes("chat")) await P.draft("a draft for two");
      const was = await placeOf(P), name = `Named for ${q}`;
      await naming(P, "one");
      await markDoc(P);
      await P.ev(`(${NAME(name)}, location.assign("/board/"), true)`).catch(() => {});
      await P.until(`location.pathname === "/board/" && document.readyState === "complete"`);
      await sleep(500);
      const how = await goBack(P);
      await P.until(`!!window.__sbChatStore`);
      await sleep(1500);
      const now = await placeOf(P), draft = q.includes("chat") ? await P.composer() : null;
      console.log(`A14-11x ${q}: ${how.cached ? "from the cache" : "loaded"}, ${how.nav}`);
      ok(JSON.stringify(now) === JSON.stringify(was) && byId(await storedNext(P), "one").title === name && (draft === null || draft === "a draft for two"), `A14-11x: Back to ${q === "file" ? "Home with a file open" : q.includes("home") ? "Home" : "a chat"}: the same place, by a fresh load`, { was, now, draft, how });
    }
  });

  // A14-11z: left for a board with a save waiting and a draft just typed, another tab going on in the same chat, and the
  // browser's own Back: whichever way Chrome takes (a cached page may be frozen before its write), all of it is there
  await run("A14-11z", async (B) => {
    const P = await B.tab({ retry: true });
    await seedNext(P, THREE);
    const Q = await B.tab({ retry: true });
    await openNext(Q, "ui=next&chat=one&speed=20");
    await openNext(P, "ui=next&chat=one");
    await P.send("Page.bringToFront");
    for (const n of [1, 2, 3]) {
      const was = await placeOf(P);
      await naming(P, "one");
      await markDoc(P);
      await P.ev(`(${NAME(`Named ${n}`)}, location.assign("/board/"), true)`).catch(() => {});
      await P.until(`location.pathname === "/board/" && document.readyState === "complete"`);
      await Q.send("Page.bringToFront");
      await Q.draft(`from the other tab ${n}`);
      await Q.ev(`document.querySelector("#send").click()`);
      await Q.until(`document.querySelectorAll(".turn").length >= ${n} && document.querySelector("#stop").hidden`);
      await sleep(1500);
      await P.send("Page.bringToFront");
      const how = await goBack(P);
      await P.until(`!!window.__sbChatStore`);
      await sleep(1500);
      const one = byId(await storedNext(P), "one"), now = await placeOf(P);
      console.log(`A14-11z ${n}: ${how.cached ? "from the cache" : "loaded"}, ${how.nav}`);
      ok(one.title === `Named ${n}` && one.texts.length === 1 + n && one.texts.includes(`from the other tab ${n}`) && (await journalsIn(P)) === 0 && JSON.stringify(now) === JSON.stringify(was), `A14-11z: a real Back (${n} of 3): the name given as it left and the other tab's message are both there, at the same place`, { one, was, now, how });
    }
  });

  // A14-11y: text typed in another place's file (a machine's), refused there: the page stays with it, unasked
  await run("A14-11y", async (B) => {
    const P = await B.tab({ retry: true });
    let asks = 0;
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asks++; void P.send("Page.handleJavaScriptDialog", { accept: false }); } });
    await seedNext(P, THREE);
    await openNext(P, "ui=next&chat=one");
    await P.ev(`(() => {
      const enc = new TextEncoder(), dec = new TextDecoder(), F = (window.__far = { t: "first", v: 1, fail: false }), subs = new Set();
      const sha = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t))), (x) => x.toString(16).padStart(2, "0")).join("");
      const loc = { id: "machine:test", label: "Test machine", kind: "machine", caps: {}, writable: () => true, status: () => "online", onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
        list: async (dir) => (dir === "/" ? [{ path: "/notes.txt", kind: "file", size: F.t.length, mtime_ms: 0, version: String(F.v) }] : []),
        read: async () => ({ bytes: enc.encode(F.t), version: String(F.v), sha256: await sha(F.t) }),
        versions: async (ps) => ps.map((p) => ({ path: p, version: String(F.v) })),
        async writeIfUnchanged(p, bytes, base) { if (F.fail) throw new Error("offline"); if ((await sha(F.t)) !== base) return { conflict: true, current: { version: String(F.v), sha256: await sha(F.t) } }; F.t = dec.decode(bytes); F.v++; return { ok: true, version: String(F.v), sha256: await sha(F.t) }; },
        create: async () => { throw new Error("offline"); }, rename: async () => { throw new Error("no"); }, trash: async () => { throw new Error("no"); }, mkdir: async () => { throw new Error("no"); }, unlink: async () => {} };
      const R = globalThis[Symbol.for("sagebrush.file-locations.v1")];
      R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f();
      return true;
    })()`);
    const row = `[...document.querySelectorAll('#side-files-body .ft-row[data-place="machine:test"]')].find((r) => r.querySelector('.ft-name')?.textContent === "notes.txt")`;
    await P.until(`!!${row}`);
    await P.ev(`(${row}.click(), true)`);
    const toggle = `[...document.querySelectorAll('#artifacts .mode-toggle')].find((b) => !b.hidden && b.offsetParent !== null && /Edit/.test(b.textContent))`;
    await P.until(`!!${toggle}`);
    await P.ev(`(${toggle}.click(), true)`);
    await P.until(`!!document.querySelector('#artifacts textarea.lf-edit')`);
    await click(P, "#artifacts textarea.lf-edit");
    await P.ev(`(window.__far.fail = true)`);
    await P.send("Input.insertText", { text: "typed last " });
    await markDoc(P);
    await P.ev(`(${HIDE}, ${SHOW}, true)`);
    const said = await until2(() => olderCopy(P), 15000);
    await sleep(3500);
    const st = { doc: await P.ev(`!!window.__a14doc`), text: await P.ev(`document.querySelector('#artifacts textarea.lf-edit')?.value ?? null`), asks };
    ok(said && st.doc && /typed last/.test(st.text) && st.asks === 0, "A14-11y: text another place refuses: back from the cache the page stays with it and says so, unasked", { said, ...st });
  });

  // A14-11na: Back while the site answers slowly, never, or can't be reached: the page says which, never that something
  // isn't saved; it can be read and copied from, takes nothing that would be lost, and does nothing of its own; it loads
  // afresh when the site answers
  /** What a person tries on the page: typing, pasting, sending, another chat, a rename; and reading: scroll, select. */
  const tryOut = async (P) => {
    const was = await P.ev(`JSON.stringify([document.querySelector("#editor").textContent, document.querySelector("#editor textarea")?.value, location.search, document.querySelectorAll("#log .turn").length, document.querySelector("#log").textContent.length])`);
    await click(P, "#editor");
    await P.send("Input.insertText", { text: "typed while it waits" });
    for (const [key, code] of [["x", 88], ["Enter", 13]]) for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, windowsVirtualKeyCode: code, ...(type === "keyDown" && key === "x" ? { text: "x" } : {}) });
    await click(P, "#send");
    await click(P, `#threads .thread[data-thread="three"]`);
    const now = await P.ev(`JSON.stringify([document.querySelector("#editor").textContent, document.querySelector("#editor textarea")?.value, location.search, document.querySelectorAll("#log .turn").length, document.querySelector("#log").textContent.length])`);
    const at = await P.ev(`(() => { const u = [...document.querySelectorAll("#log *")].find((e) => !e.children.length && e.textContent.trim() === "first words"), r = document.createRange(); r.selectNodeContents(u); const b = r.getBoundingClientRect(); return [b.left + 1, b.right - 1, b.top + b.height / 2]; })()`);
    await P.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at[0], y: at[2], button: "left", clickCount: 1 });
    await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[1], y: at[2], button: "left", buttons: 1 });
    await P.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at[1], y: at[2], button: "left", clickCount: 1 });
    return { took: was !== now, was, now, selected: await P.ev(`String(getSelection())`) };
  };
  for (const [id, how] of [["A14-11na.slow", "slow"], ["A14-11na.never", "never"], ["A14-11na.offline", "offline"], ["A14-11na.long", "offline"]]) await run(id, async (B, A) => {
    const T = 1_900_000_000_000, long = id.endsWith("long");
    const P = await B.tab({ retry: true, clock: long });
    if (long) await P.clock(site, T);
    await seedNext(P, THREE);
    if (long) { await pair(P, A, site, "page"); await sleep(500); }
    await openNext(P, "ui=next&chat=one");
    if (long) await connectedNow(P);
    await P.draft("a draft kept");
    const Q = await B.tab({ retry: true });
    await openNext(Q, "ui=next&chat=two");
    await P.send("Page.bringToFront");
    await naming(P, "one");
    await markDoc(P);
    const R = await pageAnswers(B, P, () => (how === "slow" ? 7000 : how === "never" ? "never" : "fail")), hellos = A.hellos;
    if (how === "offline") { await P.send("Network.enable"); await P.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
    await P.ev(`(${NAME("Named as it left")}, ${HIDE}, setTimeout(() => ${WATCH_WRITES}, 700), true)`);
    await sleep(1000);
    await P.ev(`(${SHOW}, true)`);
    const seen = new Set();
    const watch = async (ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) seen.add(await saysTop(P).catch(() => "")); };
    await watch(1500);
    const tried = await tryOut(P);
    await watch(3000);
    const mid = await saysTop(P);
    if (how !== "slow") await watch(8000);
    const st = { doc: await P.ev(`!!window.__a14doc`), writes: (await P.ev(`window.__writes`)).filter((w) => !w.endsWith("__a14cached")), hellos: A.hellos - hellos, asked: R.n, late: await saysTop(P), said: [...seen] };
    const right = how === "offline" ? /can't be loaded: there's no network/.test(mid) : /^Loading the current version of this page/.test(mid) && (how !== "never" || /slow to answer/.test(st.late));
    ok(st.doc && right && !st.said.some((x) => /saved|older copy/.test(x)), `${id}: Back while ${how === "slow" ? "the site takes 7 s" : how === "never" ? "the site never answers" : "there's no network"}: the page stays and says so, never that something isn't saved`, { mid, ...st });
    ok(!tried.took && tried.selected.length > 1 && st.writes.length === 0 && st.hellos === 0, `${id}: meanwhile it takes no typing, press or shortcut, its text can be selected, and it writes nothing and calls no agent`, { tried, writes: st.writes, hellos: st.hellos });
    // (the site answers from here on)
    if (long) await P.ev(`(window.__sbAdvance(${T + 600001}), true)`);
    R.how = () => 0;
    if (how === "never") await P.ev(`(dispatchEvent(new Event("online")), true)`);
    if (how === "offline") await P.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await freshDoc(P);
    await P.until(`!!window.__sbChatStore`);
    await sleep(1500);
    const one = byId(await storedNext(P), "one"), top = await saysTop(P), draft = await P.composer();
    ok(one.title === "Named as it left" && top === "" && draft === "a draft kept" && /chat=one/.test(await P.ev(`location.search`)), `${id}: once the site answers it loads afresh by itself: the same chat, its name and its draft`, { one, top, draft });
    if (long) ok(A.hellos === hellos && (await P.bar()).act === "Connect", `${id}: over 10 min by then since it left: no hello, Connect offered`, { hellos: A.hellos - hellos, bar: await P.bar() });
  });

  // A14-11te: one return asks the site for the page once, though the page is seen before its pageshow; left and shown
  // again while it waits, once more
  await run("A14-11te", async (B) => {
    const P = await B.tab({ retry: true });
    await seedNext(P, THREE);
    await openNext(P, "ui=next&chat=one");
    await markDoc(P);
    let slow = true;
    const R = await pageAnswers(B, P, () => (slow ? "never" : 0)), SEEN = `document.dispatchEvent(new Event("visibilitychange"))`;
    await P.ev(`(${HIDE}, ${SEEN}, setTimeout(() => { ${SHOW}; }, 20), true)`);
    await sleep(2000);
    const once = R.n;
    slow = false;
    await P.ev(`(${HIDE}, ${SHOW}, true)`).catch(() => {});
    await freshDoc(P);
    ok(once === 1 && R.n === 3, "A14-11te: a return asks for the page once, and once more when it was left meanwhile", { once, all: R.n });
  });

  // A14-11nb: something in the page asks as it reloads, and the person stays; or the load is stopped (the browser's Stop):
  // it says it's an older copy, and can be used again (`.old`: a browser that doesn't say a navigation was called off)
  for (const [id, stop] of [["A14-11nb", false], ["A14-11nb.old", false], ["A14-11nb.stop", true]]) await run(id, async (B) => {
    const P = await B.tab({ retry: true });
    let asks = 0;
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asks++; setTimeout(() => void P.send("Page.handleJavaScriptDialog", { accept: false }), 4000); } });
    await seedNext(P, THREE);
    await openNext(P, "ui=next&chat=one");
    await click(P, "#editor");
    await markDoc(P);
    if (id.endsWith("old")) await P.ev(`(Object.defineProperty(window, "navigation", { value: undefined }), window.navigation === undefined)`);
    if (!stop) await P.ev(`(addEventListener("beforeunload", (e) => { e.preventDefault(); }), true)`);
    if (stop) await P.ev(`(() => { const W = (window.__said = []), m = document.querySelector("#older-copy"), t = setInterval(() => { if (!m.hidden && !W.includes(m.textContent)) W.push(m.textContent); }, 100); setTimeout(() => clearInterval(t), 3700); return true; })()`);
    const R = await pageAnswers(B, P, (n) => (stop && n > 1 ? "never" : 0));
    await P.ev(`(${HIDE}, ${SHOW}, true)`).catch(() => {});
    if (stop) {
      // (what it said, kept by the page: nothing can be asked of it while its reload is under way)
      await until2(async () => R.n > 1, 5000);
      await sleep(4000);
      await P.send("Page.stopLoading");
      const w = await P.ev(`window.__said`);
      ok(w.length > 0 && w.every((x) => /^Loading/.test(x)), `${id}: the reload itself slow: still said to be loading, over 3 s on`, w);
    }
    const said = await until2(async () => /older copy of the page/.test(await saysTop(P)), 12000), text = await saysTop(P);
    await P.draft("typed after");
    ok(said && (stop ? /was stopped/.test(text) && !/isn't saved/.test(text) && asks === 0 : /older copy of the page.*isn't saved/.test(text) && asks === 1) && (await P.ev(`!!window.__a14doc`)) && (await P.composer()) === "typed after", `${id}: ${stop ? "the load stopped" : "asked as it reloads, the person stays"}: said to be an older copy, and usable`, { said, text, asks });
  });

  // A14-11ne: the site answers, but not with the page: a sign-in page sent as 401 or 403 is shown, as a reload would; an
  // error is said to be one, and asked past
  for (const status of ["401", "403", "404", "500"]) await run(`A14-11ne.${status}`, async (B) => {
    const id = `A14-11ne.${status}`, P = await B.tab({ retry: true }), signIn = status < "404";
    await seedNext(P, THREE);
    await openNext(P, "ui=next&chat=one");
    await markDoc(P);
    const R = await pageAnswers(B, P, () => status);
    await P.ev(`(${HIDE}, ${SHOW}, true)`).catch(() => {});
    if (signIn) return ok(await until2(() => P.ev(`document.title === "answer ${status}"`), 8000), `${id}: the site's own sign-in page is shown`, await P.ev(`document.title`));
    const said = await until2(async () => /the site answered with an error/.test(await saysTop(P)), 8000), text = await saysTop(P);
    await until2(async () => R.n > 1, 8000);
    const n = R.n, here = await P.ev(`!!window.__a14doc`);
    R.how = () => 0;
    await freshDoc(P);
    ok(said && here && n > 1 && !/no network/.test(text) && /reload the page by hand/.test(text), `${id}: said to be an error of the site's, with reloading by hand as a way out; asked again, and loaded once the page is there`, { said, text, n });
  });

  // A14-11nf: left again while its reload is under way (which that ends), and shown from the cache once more: loaded
  // afresh, not kept as an older copy. `.off`: the browser says the reload has ended before the page is hidden; `.under`:
  // it hasn't by the time the page is shown; `.real`: the browser's own Back, Back and Forward
  for (const how of ["off", "under", "real"]) await run(`A14-11nf.${how}`, async (B) => {
    const id = `A14-11nf.${how}`, P = await B.tab({ retry: true });
    await seedNext(P, THREE);
    const board = async () => { await P.ev(`(location.assign("/board/"), true)`).catch(() => {}); await P.until(`location.pathname === "/board/" && document.readyState === "complete"`); };
    const go = async (d) => { const h = await P.send("Page.getNavigationHistory"); await P.send("Page.navigateToHistoryEntry", { entryId: h.entries[h.currentIndex + d].id }); };
    if (how === "real") await board();
    await openNext(P, "ui=next&chat=one");
    if (how === "real") { await board(); await sleep(500); }
    await markDoc(P).catch(() => {});
    let hold = true, held = 0;
    const R = await pageAnswers(B, P, (n) => (hold && n > 1 ? (held++, how === "under" ? 6000 : "never") : 0));
    // (from the page itself: nothing can be asked of it while its reload is under way)
    if (how === "under") await P.ev(`(navigation.addEventListener("navigate", () => setTimeout(() => { ${HIDE}; ${SHOW}; }, 2500), { once: true }), true)`);
    if (how === "real") void go(-1); else await P.ev(`(${HIDE}, ${SHOW}, true)`).catch(() => {});
    await until2(async () => held > 0, 8000);
    const n = held;
    hold = false;
    if (how === "real") {
      await go(-1);
      await P.until(`location.pathname === "/board/" && document.readyState === "complete"`);
      await sleep(500);
      void go(1);
    } else if (how === "off") {
      await P.send("Page.stopLoading");
      await P.until(`/was stopped/.test(document.querySelector("#older-copy").textContent)`);
      void P.ev(`(${HIDE}, ${SHOW}, true)`).catch(() => {});
    }
    if (how === "under") { await until2(async () => R.n > 2, 8000); await sleep(6500); } // (asked, reloaded, asked again; the first reload's hold over)
    const fresh = await until2(() => P.ev(`!window.__a14doc && location.pathname === "/agents/" && !!window.__sbChatStore`), 12000);
    await sleep(1500);
    ok((how === "real" || n > 0) && (how !== "under" || R.n > 2) && fresh && (await saysTop(P)) === "", `${id}: left again during its reload and shown once more: loaded afresh`, { held: n, asked: R.n, fresh, says: await saysTop(P) });
  });

  // A14-11nc: the classic page: a save its storage refused, then one made as it left, which was kept: nothing is only in
  // it, and it loads afresh
  await run("A14-11nc", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    const c = await chat(P, A);
    await P.ev(`(() => { const set = Storage.prototype.setItem; window.__full = true; Storage.prototype.setItem = function (k, ...a) { if (window.__full && k === "sagebrush-agents-preview-v1") throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, ...a); }; return true; })()`);
    await naming(P, c);
    await P.ev(`(${NAME("refused")}, true)`);
    await sleep(800);
    await P.ev(`(window.__full = false, true)`);
    await naming(P, c);
    await markDoc(P);
    await P.ev(`(${NAME("kept as it left")}, ${HIDE}, ${SHOW}, true)`).catch(() => {});
    const fresh = await freshDoc(P).then(() => true, () => false);
    const title = await P.ev(`JSON.parse(localStorage.getItem("sagebrush-agents-preview-v1")).threads.find((t) => t.id === ${JSON.stringify(c)}).title`);
    ok(fresh && title === "kept as it left" && (await saysTop(P)) === "", "A14-11nc: a save refused, then one kept as it left: back, the page loads afresh, the change in it", { fresh, title, says: await saysTop(P) });
  });

  // A14-11nd: into the cache while it still waits for its chats: a grant with no end, shown after 11 min and after one
  for (const [id, ms] of [["A14-11nd", 660_000], ["A14-11nd.in", 60_000]]) await run(id, async (B, A) => {
    const T = 1_900_000_000_000, P = await B.tab({ clock: true, retry: true });
    await P.clock(site, T);
    await P.ev(`(localStorage.setItem("sb-ui", "next"), true)`);
    await pair(P, A, site, "page");
    await sleep(500);
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!sessionStorage.getItem("__slowOnce")) { sessionStorage.setItem("__slowOnce", "1"); ${SLOW_WS_OPEN(3000, 2, "sagebrush-agents-chats")}; }` });
    void P.send("Page.reload", {}).catch(() => {});
    await P.until(`window.__slowWs?.made > 1`);
    await markDoc(P);
    await P.ev(`(${HIDE}, true)`);
    await sleep(100);
    const h = A.hellos, early = await P.ev(`!window.__sbChatStore`);
    await P.ev(`(window.__sbAdvance(${T + ms}), ${SHOW}, true)`).catch(() => {});
    await freshDoc(P);
    await P.until(`!!window.__sbChatStore`);
    await sleep(3000);
    const bar = await P.bar();
    if (ms > 600_000) ok(early && A.hellos === h && bar.act === "Connect" && !(await recordFacts(P)), `${id}: cached before its chats were read, shown 11 min after it left: no hello, the record gone, Connect offered`, { early, hellos: A.hellos - h, bar });
    else ok(early && A.hellos > h && (await P.connected()), `${id}: the same shown a minute after: connected by itself`, { early, hellos: A.hellos - h, bar });
  });

  // A14-11n: the pages that share the pairing's code (a board, the Files page) keep their documents, as before
  await run("A14-11n", async (B) => {
    const P = await B.tab();
    for (const path of ["/board/", "/"]) {
      const before = P.loads;
      await P.send("Page.navigate", { url: site + path });
      await waitFor(curCase, "load", () => P.loads !== before);
      await P.until(`document.readyState === "complete"`);
      await sleep(1500);
      const l0 = P.loads;
      await P.ev(`(window.__a14doc = true, ${HIDE}, dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), true)`);
      await sleep(2000);
      ok(P.loads === l0 && (await P.ev(`window.__a14doc === true`)), `A14-11n: ${path} is not loaded afresh on a cached return`);
    }
  });

  // A14-11c: out through a board page, which takes only its own record (takeReloadRecord's scope), then back: the
  // record is still there, and the return reconnects by itself
  await run("A14-11c", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    const g1 = A.grants().at(-1), n0 = A.grants().length;
    await leaveFor(P, A, "/board/");
    const kept = await P.ev(`sessionStorage.getItem('sb-agent-reload-v1') !== null`);
    ok(kept, "A14-11c: a board page leaves the Agents page's record where it is");
    const h0 = A.hellos;
    await P.navigate(`${site}/agents/`);
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
    const g2 = await A.newGrant(n0);
    ok(A.hellos > h0 && canon(g2) === canon(g1) && A.grants().length === n0 + 1, "A14-11c: back from the board, it reconnects by itself, the same grant", { hellos: A.hellos - h0 });
  });

  // A14-11e (A5, SEC): out through a board page, staying there past RETURN_MS (fixed clock), then back: the board's
  // pagehide never renews the Agents page's record, so the return is 10 min and 1 ms after the Agents page left and is
  // discarded: no attempt, nothing kept, Connect
  await run("A14-11e", async (B, A) => {
    const T = 1_900_000_000_000;
    const P = await B.tab({ clock: true });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    await chat(P, A);
    await leaveFor(P, A, "/board/");
    const onBoard = await P.ev(`(() => { const r = JSON.parse(sessionStorage.getItem(${JSON.stringify(KEY)}) ?? "null"); return r && { leftAt: r.leftAt, page: r.page }; })()`);
    ok(onBoard?.leftAt === T && onBoard.page === new URL(site).origin + "/agents/", "A14-11e precondition: on the board, the Agents page's record, left at T", { onBoard });
    await P.ev(`(localStorage.setItem('__sbclock', '${T + 600001}'), true)`);
    const h0 = A.hellos;
    await P.navigate(`${site}/agents/`);
    const seen = await P.seen(), nav = await P.nav();
    ok(seen.present && seen.keys === RECORD_KEYS && seen.leftAt === T && seen.now - seen.leftAt === 600001 && nav === "navigate", "A14-11e: leaving the board left the record's leftAt as it was (T, not renewed): 10 min and 1 ms old on return", { leftAt: seen.leftAt === null ? null : seen.leftAt - T, age: seen.now - seen.leftAt, nav });
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const quiet = await A.quiet(3000), bar = await P.bar();
    const rec = await P.ev(`sessionStorage.getItem(${JSON.stringify(KEY)})`);
    ok(quiet && A.hellos === h0 && rec === null && bar.act === "Connect" && !(await P.connected()), "A14-11e: through the board past 10 min: discarded: no attempt, the record gone, the bar offers Connect", { quiet, bar, rec: !!rec });
  });

  // A14-11b: a navigation back older than RETURN_MS (fixed clock): the record is discarded: no attempt, and the bar
  // offers Connect (a new Allow), never a Reconnect with the old grant
  await run("A14-11b", async (B, A) => {
    const T = 1_900_000_000_000;
    const P = await B.tab({ clock: true });
    await P.clock(site, T);
    await pair(P, A, site, "page");
    await chat(P, A);
    await P.ev(`(localStorage.setItem('__sbclockNext', '${T + 600001}'), true)`);
    await P.send("Page.navigate", { url: "about:blank" });
    await sleep(500);
    const h0 = A.hellos;
    await P.navigate(`${site}/agents/`);
    const seen = await P.seen(), nav = await P.nav();
    ok(seen.present && seen.keys === RECORD_KEYS && seen.now - seen.leftAt === 600001 && nav === "navigate", "A14-11b precondition: the record present, 10 min and 1 ms old; the navigation is 'navigate'", { keys: seen.keys, age: seen.now - seen.leftAt, nav });
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const quiet = await A.quiet(3000), bar = await P.bar();
    ok(quiet && A.hellos === h0 && bar.status === COPY.kept && bar.act === "Connect", "A14-11b: no silent attempt; the not-restored bar offers Connect, not Reconnect", { quiet, bar });
    const n11 = A.grants().length;
    await P.ev(`document.querySelector('#conn-act').click()`);
    await P.until(`[...document.querySelectorAll('.sbag-dlg h2')].some((h) => h.textContent === 'Connect an agent')`);
    await sleep(500);
    ok(A.hellos === h0 && A.grants().length === n11 && !(await P.connected()), "A14-11b: its Connect opens the Connect dialog: no hello and no grant from the old record", { hellos: A.hellos - h0, grants: A.grants().length - n11 });
  });

  // A14-12: the no-demo marker: a failed restore, then a second reload: Send inert with the hint; nothing reaches the demo
  await run("A14-12", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.forget();
    await P.reload();
    await P.until(`document.querySelector('#conn-status').textContent === ${JSON.stringify(COPY.refused)}`);
    await P.reload();
    await sleep(1000);
    const st = await P.sendState(), u0 = await P.users(), t0 = await P.turns();
    await P.draft("to the demo?");
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    await sleep(1500);
    const u1 = await P.users(), t1 = await P.turns(), draft = await P.composer();
    ok(st.ariaDisabled === "true" && st.hint === COPY.hint && st.describedby === "send-hint-text", "A14-12: in a chat Claude was in, after a failed restore and a second reload: Send aria-disabled, with the hint", st);
    ok(u1 === u0 && t1 === t0 && draft === "to the demo?", "A14-12: Shift+Enter there sends nothing: no message, no demo turn, the draft kept", { u0, u1, t0, t1, draft });
  });

  // A14-13 (board C1): Send focused, then the daemon stops: focus stays on Send, aria-disabled, and Enter does nothing
  await run("A14-13", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    await P.draft("kept here");
    await P.ev(`document.querySelector('#send').focus()`);
    A.stop();
    await P.until(`document.querySelector('#conn-alert').textContent !== ''`);
    const st = await P.sendState(), u0 = await P.users();
    await P.key("Enter");
    await sleep(800);
    const st2 = await P.sendState(), u1 = await P.users(), draft = await P.composer();
    ok(st.active === "send" && st.ariaDisabled === "true" && st.disabled === false, "A14-13: activeElement stays Send, aria-disabled (never disabled)", st);
    ok(st2.active === "send" && u1 === u0 && draft === "kept here", "A14-13: Enter on it does nothing (no message; the draft kept; focus still on Send)", { st2, u0, u1, draft });
  });

  // A14-14 (board C2): after ×, the hint is by Send and is its description; focus to the composer
  await run("A14-14", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.stop();
    await P.until(`document.querySelector('#conn-alert').textContent !== ''`);
    await P.ev(`document.querySelector('#conn-x').focus()`);
    await P.key("Enter");
    await sleep(200);
    const bar = await P.bar(), st = await P.sendState();
    const shown = await P.ev(`(() => { const h = document.querySelector('#send-hint'); const r = h.getBoundingClientRect(); return !h.hidden && r.width > 0 && r.height > 0; })()`);
    ok(!bar.on && bar.alert === "" && shown && st.hint === COPY.hint && st.describedby === "send-hint-text" && st.active === "editor", "A14-14: after ×, the bar is gone, the hint is visible by Send and is Send's description; focus in the composer", { bar, st, shown });
    // (board's B-A14-3: the hint carries the bar's action as a real button, with the same handler and C3 states)
    const during = await P.ev(`(() => { const a = document.querySelector('#send-hint-act'), t0 = a.textContent, v = a.checkVisibility(); a.focus(); a.click(); return { visible: v, before: t0, act: a.textContent, disabled: a.disabled, busy: a.getAttribute('aria-busy'), ariaDisabled: a.getAttribute('aria-disabled') }; })()`);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    await sleep(200);
    const after = await P.bar(), active = await P.ev(`document.activeElement === document.body ? 'body' : document.activeElement?.id`);
    ok(during.visible && during.before === "Reconnect" && during.act === "Reconnecting…" && during.busy === "true" && during.ariaDisabled === "true" && !during.disabled && after.status === COPY.merged && active === "conn-act", "A14-14.hint-act: after ×, the hint's own [Reconnect] runs the bar's action (Reconnecting…, aria-busy, never disabled); its outcome brings the bar back with focus on the bar's button", { during, after, active });
  });

  // A14-15 (R1-d): a valid, fresh, reload-type record for another workspace of this page: no attempt, gone, [Connect].
  // (Another page's record: A14-15.page below, left alone for that page, A5)
  for (const [id, field, value] of [["A14-15.workspace", "workspace", "sagebrush-workspace/ffffffffffffffff"]]) {
    await run(id, async (B, A) => {
      const P = await B.tab();
      await pair(P, A, site, "page");
      await chat(P, A);
      // (leftAt set here, fresh: this page's pagehide marks only its own scope's record, so it no longer stamps one of
      //  another workspace; only the workspace differs)
      await P.ev(`(() => { const r = JSON.parse(sessionStorage.getItem(${JSON.stringify(KEY)})); r.${field} = ${JSON.stringify(value)}; r.leftAt = Date.now(); sessionStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify(r)); return true; })()`);
      const h0 = A.hellos;
      await P.reload();
      const seen = await P.seen(), nav = await P.nav();
      ok(seen.present && seen.keys === RECORD_KEYS && seen.now - seen.leftAt >= 0 && seen.now - seen.leftAt <= 30000 && nav === "reload" && seen[field] === value, `${id} precondition: the record present, exact, fresh, a reload; only its ${field} differs (only R1-d stands)`, { keys: seen.keys, age: seen.now - seen.leftAt, nav });
      await P.until(`document.querySelector('#conn-status').textContent !== ''`);
      const quiet = await A.quiet(3000), bar = await P.bar(), rec = await recordFacts(P);
      await P.ev(`document.querySelector('#conn-act').click()`);
      await sleep(300);
      const dialog = await P.ev(`[...document.querySelectorAll('.sbag-dlg h2')].map((h) => h.textContent).join()`);
      const quiet2 = await A.quiet(1000);
      ok(quiet && A.hellos === h0 && rec === null && bar.status === COPY.discarded && bar.act === "Connect" && dialog === "Connect an agent" && quiet2, `${id}: no attempt; the record gone; nothing kept for a click: the bar offers [Connect], which opens the Connect dialog and tries nothing`, { quiet, bar, rec: !!rec, dialog });
    });
  }

  // A14-15.page (A5): a valid, fresh record of another page of this site, in this tab's storage: not this page's. No
  // attempt, and it is left where it is, untouched, for that page to take when the person goes back to it; this page
  // shows nothing of it and offers Connect
  await run("A14-15.page", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    const other = new URL(site).origin + "/other/";
    await P.ev(`(() => { const r = JSON.parse(sessionStorage.getItem(${JSON.stringify(KEY)})); r.page = ${JSON.stringify(other)}; sessionStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify(r)); return true; })()`);
    const before = await P.ev(`sessionStorage.getItem(${JSON.stringify(KEY)})`);
    const h0 = A.hellos;
    await P.reload();
    await sleep(1500);
    const quiet = await A.quiet(3000);
    const after = await P.ev(`sessionStorage.getItem(${JSON.stringify(KEY)})`);
    const bar = await P.bar();
    ok(quiet && A.hellos === h0 && after === before && JSON.parse(after ?? "{}").page === other && bar.status !== COPY.discarded && !(await P.connected()), "A14-15.page: another page's record: no attempt, left byte for byte through this page's pagehide and load (leftAt not renewed), nothing said of it here", { quiet, hellos: A.hellos - h0, bar, kept: !!after });
    await P.ev(`(document.querySelector('#connect').click(), true)`);
    await P.until(`[...document.querySelectorAll('.sbag-dlg h2')].some((h) => h.textContent === 'Connect an agent')`);
    const offered = await P.ev(`!!document.querySelector('.sbag-box .earlier:not([hidden]) button')`);
    ok(!offered && A.hellos === h0, "A14-15.page: Connect asks for a code: another page's record is never offered as a Reconnect here", { offered });
  });

  // A14-16 (r3.2): a timed restore on the fixed clock; the original expiry stands and its timer fires at it
  await run("A14-16", async (B, A) => {
    const T = 1_900_000_000_000, E = T + 3_600_000;
    const P = await B.tab({ clock: true });
    await P.clock(site, T);
    const label = await pair(P, A, site, "3600000");
    await chat(P, A);
    const g1 = A.grants().at(-1), grants = A.grants().length;
    // (the clock 1 s on before the reload, set without advancing it: a restore that recomputed the expiry from now
    // would differ from the original, K14-s; the record stays fresh)
    await P.ev(`(localStorage.setItem('__sbclock', '${T + 1000}'), true)`);
    await P.reload();
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`, 10000);
    const g2 = await A.newGrant(grants);
    ok(label === "for 1 hour" && g1.expires === E && g2 !== null && A.grants().length === grants + 1 && canon(g1) === canon(g2), "A14-16: 'for 1 hour' chosen explicitly; after the reload, 'Connected' with no click and the full grant equal, expires to the ms", { label, g1, g2 });
    await P.ev(`window.__sbAdvance(${E - 1})`);
    await sleep(300);
    const still = await P.connected();
    await P.ev(`window.__sbAdvance(${E})`);
    await P.until(`document.querySelector('#conn-alert').textContent !== ''`, 10000);
    const bar = await P.bar();
    ok(still && bar.alert === COPY.expired && bar.act === "Connect", "A14-16: still connected at expires - 1; at expires the expiry row: \"Claude's access expired. [Connect]\" (role=alert)", { still, bar });
  });

  // A14-17 (r3.2, R1-e): a timed record, then a reload at now = expires (and expires + 1): no attempt; [Connect]
  for (const [id, d] of [["A14-17.at", 0], ["A14-17.after", 1]]) {
    await run(id, async (B, A) => {
      const T = 1_900_000_000_000, E = T + 3_600_000;
      const P = await B.tab({ clock: true });
      await P.clock(site, T);
      await pair(P, A, site, "3600000");
      await chat(P, A);
      // (the clock set without advancing it, so the page's own expiry timer doesn't fire first: the record stays)
      await P.ev(`(localStorage.setItem('__sbclock', '${E + d}'), true)`);
      const h0 = A.hellos, u0 = A.upgrades;
      await P.reload();
      const seen = await P.seen(), nav = await P.nav();
      ok(seen.present && seen.keys === RECORD_KEYS && seen.expires === E && seen.now - seen.leftAt === 0 && nav === "reload" && seen.page === new URL(site).origin + "/agents/", `${id} precondition: the record present, exact, fresh (leftAt now), a reload, the same scope; now = expires${d ? " + 1" : ""}`, { keys: seen.keys, expires: seen.expires === E, age: seen.now - seen.leftAt, nav });
      await P.until(`document.querySelector('#conn-status').textContent !== ''`);
      const quiet = await A.quiet(3000), bar = await P.bar(), rec = await recordFacts(P);
      ok(quiet && A.hellos === h0 && A.upgrades === u0 && rec === null && bar.status === COPY.expired && bar.act === "Connect", `${id}: no attempt (no WebSocket opened); the record gone; nothing kept for a click: "Claude's access expired. [Connect]"`, { quiet, rec: !!rec, bar });
    });
  }

  // A14-19 (the correctness review S1): a record the page may not use (malformed; or exact but not removable) beside a remembered grant:
  // no silent attempt with either; "unusable", [Connect], and the remembered grant only offered, used on its click
  for (const [id, kind] of [["A14-19.malformed", "malformed"], ["A14-19.remove", "remove"]]) {
    await run(id, async (B, A) => {
      const P = await B.tab();
      let facts = null;
      if (kind === "remove") {
        // (an exact record's scope, from a page grant; then Revoke, and a remembered grant from the Connect dialog)
        await pair(P, A, site, "page");
        facts = await recordFacts(P);
        await P.ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Revoke').click()`);
        await P.until(`document.querySelector('#connect').textContent !== 'Connected'`);
        await connectDialog(P, A, "3600000", true);
      } else {
        await pair(P, A, site, "3600000", true);
      }
      await chat(P, A);
      if (kind === "malformed") await P.ev(`(sessionStorage.setItem(${JSON.stringify(KEY)}, '{bad'), true)`);
      else {
        // (exact, with the live session: if it were used despite its failed removal, it would reconnect silently)
        const rec = { v: 1, pairingId: "0123456789abcdef01234567", session: A.secret, port: A.port, agent: { name: "Claude", client: "claude-agent-sdk" }, grant: { folders: ["/"], write: true, expires: null }, workspace: facts.workspace, page: facts.page };
        await P.ev(`(sessionStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(rec))}), true)`);
        await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const rm = Storage.prototype.removeItem; Storage.prototype.removeItem = function (k) { if (k === ${JSON.stringify(KEY)}) throw new Error("denied"); return rm.call(this, k); }; })()` });
      }
      const h0 = A.hellos;
      await P.reload();
      const seen = await P.seen(), nav = await P.nav();
      ok(seen.present && (kind === "malformed" ? seen.keys === null : seen.keys === RECORD_KEYS && seen.now - seen.leftAt >= 0 && seen.now - seen.leftAt <= 30000 && seen.page === facts.page) && nav === "reload", `${id} precondition: a remembered grant is kept, and the record is there at load (${kind === "malformed" ? "not JSON" : "exact, fresh, the same scope, a reload; its removal throws"})`, { present: seen.present, keys: seen.keys, nav });
      await P.until(`document.querySelector('#conn-status').textContent !== ''`);
      await P.until(`!document.querySelector('#conn-bar .remembered').hidden`, 10000).catch(() => {});
      const quiet = await A.quiet(3000), bar = await P.bar();
      const rem = await P.ev(`(() => { const r = document.querySelector('#conn-bar .remembered'); return { shown: !r.hidden, scope: document.querySelector('#conn-scope').textContent }; })()`);
      ok(quiet && A.hellos === h0 && !(await P.connected()) && bar.status === COPY.unusable && bar.act === "Connect" && rem.shown && /^read and write everywhere, until /.test(rem.scope), `${id}: no attempt with the record or the remembered grant; "unusable" with [Connect], and "Use remembered access" offered with its scope`, { quiet, bar, rem });
      await P.ev(`document.querySelector('#conn-remembered').click()`);
      await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
      ok(A.hellos === h0 + 1, `${id}: the remembered grant is used on its own click, once`, { hellos: A.hellos - h0 });
    });
  }

  // A14-20 (the correctness review S2): A lost (its record kept for [Reconnect]), then B connected with a remembered grant, then B lost:
  // the bar offers [Connect], never A's [Reconnect]; A is never contacted again
  await run("A14-20", async (B, A) => {
    const A2 = fakeAgent();
    try {
      const P = await B.tab();
      await pair(P, A, site, "page");
      await chat(P, A);
      await A.kick();
      await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
      const before = await P.bar();
      await connectDialog(P, A2, "3600000", true);
      const hA = A.hellos;
      await A2.kick();
      await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
      const bar = await P.bar();
      await P.ev(`document.querySelector('#conn-act').click()`);
      await sleep(300);
      const dialog = await P.ev(`[...document.querySelectorAll('.sbag-dlg h2')].map((h) => h.textContent).join()`);
      const quiet = await A.quiet(2000);
      ok(before.act === "Reconnect" && bar.act === "Connect" && dialog === "Connect an agent" && quiet && A.hellos === hA, "A14-20: after B (remembered) replaced A and was lost, the bar offers [Connect], which opens the dialog; A's session is never tried", { before: before.act, after: bar.act, dialog, aHellos: A.hellos - hA });
    } finally {
      A2.stop();
    }
  });

  // A14-21 (the correctness review S2, revoke): A lost; B connected (this page only), then B revoked: no bar, no [Reconnect]; A untouched
  await run("A14-21", async (B, A) => {
    const A2 = fakeAgent();
    try {
      const P = await B.tab();
      await pair(P, A, site, "page");
      await chat(P, A);
      await A.kick();
      await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
      await connectDialog(P, A2, "page");
      const hA = A.hellos;
      await P.ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Revoke').click()`);
      await P.until(`document.querySelector('#connect').textContent !== 'Connected'`);
      await sleep(500);
      const bar = await P.bar(), st = await P.sendState(), quiet = await A.quiet(2000);
      ok(!bar.on && bar.act === null && st.hint === COPY.hint && quiet && A.hellos === hA, "A14-21: after B's Revoke, no bar and no [Reconnect] (the hint by Send); A's session is never tried", { bar, hint: st.hint, aHellos: A.hellos - hA });
    } finally {
      A2.stop();
    }
  });

  // A14-22 (the hang's cause, forced): the page's first workspace-store open answers after 4 s (over the old 3 s
  // deadline, well under the store's 15 s): the pairing link's dialog comes, and no storage message is shown
  await run("A14-22", async (B, A) => {
    const P = await B.tab();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: SLOW_WS_OPEN(4000) });
    const t = Date.now();
    await pair(P, A, site, "page");
    const st = await P.ev(`({ err: !document.querySelector('#ws-error').hidden, connectHidden: document.querySelector('#connect').hidden })`);
    ok(Date.now() - t >= 4000 && !st.err && !st.connectHidden, "A14-22: a first workspace open slower than 3 s (4 s, forced) still opens: the pairing dialog comes, no storage message", { ms: Date.now() - t, ...st });
  });

  // A14-23 (the coordinator's ruling; board's r2.2 R-2, R-3): a workspace that can't be opened is said in words, with
  // [Retry], never a silent demo. The first three opens answer after 16 s (past the 15 s deadline): the message; a
  // [Retry] by keyboard that fails again says so anew (the prefix: the text changes, so role=alert re-announces; focus
  // stays on [Retry]); a second failed [Retry] (the same prefixed text: cleared, then set again) re-announces too; a
  // third [Retry] opens it, the pairing link's dialog comes and has focus (over the move to Connect Claude)
  const WS_MSG = "This browser's storage couldn't be opened, so Claude can't connect on this page. If Sagebrush is open in another tab, close it, then try again.";
  const wsShown = `(() => { const e = document.querySelector('#ws-error'), r = document.querySelector('#ws-retry'); return { role: e.getAttribute('role'), text: document.querySelector('#ws-error-text').textContent, why: document.querySelector('#ws-error-why').textContent, retry: r.textContent, busy: r.getAttribute('aria-busy'), retryVisible: r.checkVisibility(), active: document.activeElement?.id || document.activeElement?.tagName, connectHidden: document.querySelector('#connect').hidden, dialogs: document.querySelectorAll('.sbag-dlg').length, changes: window.__a14wsChanges ?? null }; })()`;
  await run("A14-23", async (B, A) => {
    const P = await B.tab();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: SLOW_WS_OPEN(16000, 3) });
    await P.navigate(`${site}/agents/?pair=123-456&port=${A.port}`);
    await P.until(`!document.querySelector('#ws-error').hidden`, 30000);
    const shown = await P.ev(wsShown);
    ok(shown.role === "alert" && shown.text === WS_MSG && shown.why === "(IndexedDB sagebrush-workspace did not open in 15 s)" && shown.retry === "Retry" && shown.retryVisible && shown.connectHidden && shown.dialogs === 0, "A14-23: past the 15 s deadline the page says so in words (role=alert; board's copy, the error's own words in the details) with [Retry]; no pairing, no silent demo", shown);
    await P.until(`((s) => !!s && s.made > 0 && s.settled === s.made)(window.__slowWs)`, 30000); // (waited for, not assumed: the late first open is answered and closed)
    await P.ev(`(() => { window.__a14wsChanges = 0; new MutationObserver((m) => { window.__a14wsChanges += m.length; }).observe(document.querySelector('#ws-error-text'), { childList: true, characterData: true, subtree: true }); document.querySelector('#ws-retry').focus(); return true; })()`);
    await P.key("Enter");
    await P.until(`document.querySelector('#ws-retry').getAttribute('aria-busy') === null && document.querySelector('#ws-retry').textContent === 'Retry'`, 30000);
    const again = await P.ev(wsShown);
    ok(again.text === "Still couldn't open the storage. " + WS_MSG && again.changes > 0 && again.why === shown.why && again.active === "ws-retry" && again.retryVisible && again.connectHidden && again.dialogs === 0, "A14-23.again: a [Retry] that fails again says so anew (the text changes, so the alert re-announces); focus stays on [Retry]", again);
    await P.until(`((s) => !!s && s.made > 0 && s.settled === s.made)(window.__slowWs)`, 30000); // (waited for, not assumed: the second late open is answered and closed)
    await P.ev(`(() => { window.__a14wsChanges = 0; return true; })()`);
    await P.key("Enter");
    await P.until(`document.querySelector('#ws-retry').getAttribute('aria-busy') === null && document.querySelector('#ws-retry').textContent === 'Retry'`, 30000);
    const again2 = await P.ev(wsShown);
    ok(again2.text === "Still couldn't open the storage. " + WS_MSG && again2.changes > 0 && again2.why === shown.why && again2.active === "ws-retry" && again2.retryVisible && again2.connectHidden && again2.dialogs === 0, "A14-23.again2: a second failed [Retry] (the same prefixed text) re-announces too: the text is cleared, then set again; focus stays on [Retry]", again2);
    await P.until(`((s) => !!s && s.made > 0 && s.settled === s.made)(window.__slowWs)`, 30000); // (waited for, not assumed: the third late open is answered and closed)
    await P.key("Enter");
    await P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect')`, 20000);
    // (the dialog takes its focus when it opens: up to 3 s for it, then the check)
    await P.until(`!!document.activeElement?.closest('.sbag-dlg')`, 3000).catch(() => null);
    const after = await P.ev(`({ err: !document.querySelector('#ws-error').hidden, connectHidden: document.querySelector('#connect').hidden, active: document.activeElement?.id || document.activeElement?.tagName, inDialog: !!document.activeElement?.closest('.sbag-dlg') })`);
    ok(!after.err && !after.connectHidden && after.inDialog, "A14-23.retry: [Retry] opens the workspace and the pairing link's dialog comes and has focus (over the move to Connect Claude); the message goes", after);
  });

  // A14-24 (board's r2.2 R-1): the same on a page WITHOUT a pairing link: a [Retry] by keyboard that opens the
  // workspace hides the message it was in, and focus goes to Connect Claude (the next step), never to the body
  await run("A14-24", async (B, A) => {
    const P = await B.tab();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: SLOW_WS_OPEN(16000) });
    await P.navigate(`${site}/agents/`);
    await P.until(`!document.querySelector('#ws-error').hidden`, 30000);
    await P.until(`((s) => !!s && s.made > 0 && s.settled === s.made)(window.__slowWs)`, 30000); // (waited for, not assumed: the late first open is answered and closed)
    await P.ev(`(() => { document.querySelector('#ws-retry').focus(); return true; })()`);
    await P.key("Enter");
    await P.until(`document.querySelector('#ws-error').hidden`, 20000);
    const st = await P.ev(`({ active: document.activeElement?.id || document.activeElement?.tagName, connect: document.querySelector('#connect').textContent, connectVisible: document.querySelector('#connect').checkVisibility(), dialogs: document.querySelectorAll('.sbag-dlg').length })`);
    ok(st.active === "connect" && st.connectVisible && st.dialogs === 0, "A14-24: on a page without a pairing link, a [Retry] that opens the workspace moves focus to Connect Claude, never to the body", st);
  });

  // A14-24.body: the same, with the [Retry] clicked without taking focus (as Safari's mouse click leaves it: focus on
  // the body throughout): focus still goes to Connect Claude
  await run("A14-24.body", async (B, A) => {
    const P = await B.tab();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: SLOW_WS_OPEN(16000) });
    await P.navigate(`${site}/agents/`);
    await P.until(`!document.querySelector('#ws-error').hidden`, 30000);
    await P.until(`((s) => !!s && s.made > 0 && s.settled === s.made)(window.__slowWs)`, 30000); // (waited for, not assumed: the late first open is answered and closed)
    const before = await P.ev(`(() => { document.activeElement?.blur?.(); document.querySelector('#ws-retry').click(); return document.activeElement?.id || document.activeElement?.tagName; })()`);
    await P.until(`document.querySelector('#ws-error').hidden`, 20000);
    const st = await P.ev(`({ active: document.activeElement?.id || document.activeElement?.tagName, connectVisible: document.querySelector('#connect').checkVisibility(), dialogs: document.querySelectorAll('.sbag-dlg').length })`);
    ok(before === "BODY" && st.active === "connect" && st.connectVisible && st.dialogs === 0, "A14-24.body: a [Retry] clicked without taking focus (focus on the body): focus still goes to Connect Claude", { before, ...st });
  });

  // A14-18 (board C3): Enter on [Reconnect] with the daemon down: activeElement is never body; it stays on the button.
  // Two rows: the daemon stopped (a closed port), and one that never answers (the attempt's full 10 s)
  for (const [id, down] of [["A14-18", "stopped"], ["A14-18.slow", "silent"]]) {
    await run(id, async (B, A) => {
      const P = await B.tab();
      await pair(P, A, site, "page");
      await chat(P, A);
      if (down === "stopped") A.stop();
      else { A.silent = true; await A.kick(); }
      await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
      await P.ev(`document.querySelector('#conn-act').focus()`);
      await P.key("Enter");
      const seen = new Set();
      for (let t = Date.now(); Date.now() - t < 15000; await sleep(30)) {
        const a = await P.ev(`document.activeElement === document.body ? 'body' : document.activeElement?.id || document.activeElement?.tagName`);
        seen.add(a);
        if (await P.ev(`document.querySelector('#conn-status').textContent !== ''`)) break;
      }
      await sleep(300);
      const end = await P.ev(`document.activeElement?.id`), bar = await P.bar();
      ok(!seen.has("body") && [...seen].every((a) => a === "conn-act") && end === "conn-act" && bar.status === COPY.merged, `${id}: from Enter on [Reconnect] through its failure (${down === "stopped" ? "a closed port" : "an agent that never answers, 10 s"}), focus never falls to body; it stays on the button`, { seen: [...seen], end, bar });
    });
  }

  // ======================================================================== #1620: coming back never needs the terminal
  // R1: a loss while the page stays (the agent's side closed the socket): reconnected by itself, no click, the same grant
  await run("A14-R1", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    const g1 = A.grants().at(-1), n0 = A.grants().length, h0 = A.hellos;
    await A.kick();
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    const t = Date.now();
    await P.until(`document.querySelector('#connect').textContent === 'Connected' && !document.querySelector('#conn-bar').classList.contains('on')`, 15000);
    const g2 = await A.newGrant(n0);
    ok(A.hellos === h0 + 1 && canon(g2) === canon(g1) && Date.now() - t < 5000 && (await P.ev(`document.querySelectorAll('.sbag-dlg').length`)) === 0, "A14-R1: a connection lost while the page stays is taken up again by itself: one hello, no click, no dialog, the same grant", { hellos: A.hellos - h0, ms: Date.now() - t, g1: canon(g1), g2: canon(g2) });
  });
  // R2: the agent restarted meanwhile (its session forgotten): one attempt, refused, said as such; then no more tries
  await run("A14-R2", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    A.forget();
    const h0 = A.hellos;
    await A.kick();
    await P.until(`document.querySelector('#conn-status').textContent === ${JSON.stringify(COPY.refused)}`, 15000);
    const quiet = await A.quiet(5000), bar = await P.bar();
    ok(A.hellos === h0 + 1 && quiet && bar.act === "Connect" && !(await P.connected()), "A14-R2: a session the agent no longer holds: one automatic attempt, the refused copy with [Connect], and no attempt after it", { hellos: A.hellos - h0, quiet, bar });
  });
  // R3: the agent gone a while (nothing listens), then back on its port: tried again with backoff, unseen, and
  // reconnected by itself once it is back; until then the loss stays said, [Reconnect] there
  await run("A14-R3", async (B, A) => {
    const P = await B.tab({ retry: true });
    await pair(P, A, site, "page");
    await chat(P, A);
    const n0 = A.grants().length;
    A.stop();
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    await sleep(4000);
    const during = await P.bar();
    A.restart();
    const h0 = A.hellos;
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`, 40000);
    ok(during.alert === COPY.lost && during.act === "Reconnect" && A.hellos >= h0 + 1 && A.grants().length > n0, "A14-R3: the agent stopped, then back on its port: the loss stays said with [Reconnect] while it is away, and the page reconnects by itself once it is back", { during, hellos: A.hellos - h0 });
  });
  // R4 (ruled Nov 22 2026, SEC's bound): a grant for an hour, the page left for 20 minutes (fixed clock), then back:
  // silent, as the grant still lasts; past its own end: discarded, never extended
  await run("A14-R4", async (B, A) => {
    const T = 1_900_000_000_000;
    const P = await B.tab({ clock: true });
    await P.clock(site, T);
    await pair(P, A, site, "3600000");
    await chat(P, A);
    const g1 = A.grants().at(-1), n0 = A.grants().length;
    await P.ev(`(localStorage.setItem('__sbclockNext', '${T + 20 * 60000}'), true)`);
    await P.send("Page.navigate", { url: "about:blank" });
    await sleep(500);
    const h0 = A.hellos;
    await P.navigate(`${site}/agents/`);
    const seen = await P.seen();
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`, 20000);
    const g2 = await A.newGrant(n0);
    ok(seen.present && seen.now - seen.leftAt === 20 * 60000 && A.hellos === h0 + 1 && canon(g2) === canon(g1) && g2?.expires === g1?.expires, "A14-R4: an hour's grant, back after 20 minutes: reconnected by itself, the same grant, its end unchanged", { age: seen.now - seen.leftAt, hellos: A.hellos - h0, g1: canon(g1), g2: canon(g2) });
    await P.ev(`(localStorage.setItem('__sbclockNext', '${g1.expires}'), true)`);
    await P.send("Page.navigate", { url: "about:blank" });
    await sleep(500);
    const h1 = A.hellos;
    await P.navigate(`${site}/agents/`);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const quiet = await A.quiet(3000);
    ok(quiet && A.hellos === h1 && !(await P.connected()), "A14-R4: back as that grant ends: no attempt, nothing reconnects (never extended)", { quiet, bar: await P.bar() });
  });
  // R5 (0.8.12's busy): another page has the agent when this one tries again: "connected to another page", with
  // [Reconnect], never a request for a code
  await run("A14-R5", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.busyHello = true;
    await A.kick();
    const other = new WebSocket(`ws://127.0.0.1:${A.port}/sagebrush`);
    await new Promise((r, j) => { other.onopen = r; other.onerror = j; });
    other.send(JSON.stringify({ jsonrpc: "2.0", id: "p1", method: "hello", params: { protocol: 1, code: "123456", page: { origin: "http://127.0.0.1", path: "/other/" } } }));
    for (const t = Date.now(); !A.page && Date.now() - t < 5000; ) await sleep(20);
    await P.until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(COPY.lost)}`);
    await P.ev(`document.querySelector('#conn-act').click()`);
    await P.until(`document.querySelector('#conn-status').textContent !== ''`);
    const bar = await P.bar(), text = await P.ev(`document.body.innerText`);
    ok(A.busied >= 1 && bar.status === COPY.elsewhere && bar.act === "Reconnect" && !/new code/.test(text) && other.readyState === 1, "A14-R5: refused as busy (another page paired): the page says Claude is connected to another page, offers [Reconnect], and asks for no code; the other page keeps the agent", { busied: A.busied, bar });
    other.close();
  });
  // R6: Files with no turn running opens in this tab, and coming back reconnects by itself
  await run("A14-R6", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    const targets0 = (await B.send("Target.getTargets")).targetInfos.filter((t) => t.type === "page").length;
    await P.ev(`(document.querySelector('#files-big').click(), true)`, { userGesture: true });
    await P.until(`location.pathname === '/' && document.readyState === 'complete'`, 30000);
    await sleep(1500);
    const here = await P.ev(`location.pathname`), targets1 = (await B.send("Target.getTargets")).targetInfos.filter((t) => t.type === "page").length;
    const h0 = A.hellos;
    await P.navigate(`${site}/agents/`);
    await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
    ok(here === "/" && targets1 === targets0 && A.hellos === h0 + 1, "A14-R6: Files with no turn running opens in this tab, and the way back reconnects by itself", { here, targets0, targets1, hellos: A.hellos - h0 });
  });
  // R7: Files while a turn runs opens a tab of its own; Agents there goes back to this tab (that tab closes), never a
  // second Agents page beside it; this page stays connected throughout
  await run("A14-R7", async (B, A) => {
    const P = await B.tab();
    await pair(P, A, site, "page");
    await chat(P, A);
    A.hold = true;
    await P.ev(`document.querySelector('#new').click()`);
    await P.until(`!!document.querySelector('[data-try]')?.offsetParent`);
    await P.ev(`document.querySelector('[data-try]').click()`);
    await P.until(`!document.querySelector('#stop').hidden`);
    const before = new Set((await B.send("Target.getTargets")).targetInfos.map((t) => t.targetId));
    const h0 = A.hellos, u0 = A.upgrades;
    await P.ev(`(document.querySelector('#files-big').click(), true)`, { userGesture: true });
    let info = null;
    for (let t = Date.now(); !info && Date.now() - t < 10000; await sleep(100)) info = (await B.send("Target.getTargets")).targetInfos.find((t) => t.type === "page" && !before.has(t.targetId)) ?? null;
    if (!info) throw new Error("no Files tab opened");
    const Q = await B.attach(info.targetId);
    await Q.until(`location.pathname === '/' && document.readyState === 'complete'`, 30000);
    await Q.until(`!!document.querySelector('.sb-mode [data-mode="agents"]')`, 90000).catch(async (e) => { throw new Error(e.message + " the Files tab: " + JSON.stringify(await Q.ev(`(async () => ({ href: location.href.split('#')[0], side: document.getElementById('wssidebar')?.hidden, pref: localStorage.getItem('sagebrush-files-sidebar'), modes: document.querySelectorAll('.sb-mode').length, status: document.getElementById('status')?.textContent?.slice(0, 200), ws: !!window.sagebrush?.workspace, body: document.body.innerText.slice(0, 300), locks: await navigator.locks.query().then((q) => JSON.stringify(q).slice(0, 400)) }))()`))); });
    const name = await Q.ev(`window.name`);
    await Q.ev(`(document.querySelector('.sb-mode [data-mode="agents"]').click(), true)`, { userGesture: true }).catch(() => null);
    let gone = false;
    for (let t = Date.now(); !gone && Date.now() - t < 10000; await sleep(100)) gone = !(await B.send("Target.getTargets")).targetInfos.some((t) => t.targetId === info.targetId);
    ok(name === "sb-files-from-agents" && gone && A.hellos === h0 && A.upgrades === u0 && (await P.connected()) && (await P.ev(`location.pathname`)) === "/agents/", "A14-R7: Files while a turn runs opens its own tab; Agents there closes that tab, back to this one, with no second Agents page (no new connection), this page connected throughout", { name, gone, hellos: A.hellos - h0, upgrades: A.upgrades - u0 });
  });
}
