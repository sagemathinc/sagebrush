// ci: none (imported by two suites, not one itself: web/agents/test-agents-artifacts.mjs, web/agents/test-agents-artifacts-agent.mjs)
// What the two suites of artifacts in the agents chat share, end to end in headless Chromium: the built page (dist/agents,
// SAGEBRUSH_AGENTS=1), served cross-origin isolated by web/serve.py on a loopback port, paired as a person pairs it (a
// ?pair= link, Connect, the grant dialog) with a stand-in for sagebrush-agent on another loopback port: a WebSocket server
// that speaks the protocol (design/workspace-agent-protocol.md) and writes files with the workspace verbs, as the
// daemon's tools do. Nothing on the page's side is mocked: the real notebook component (sagebrush-notebook.js), its kernel
// worker (sagebrush-worker.js) and the workspace in IndexedDB. "Saved" is read back through Workspace.read (the agent's
// workspace.read) and the store's record; "reopen" is a fresh page load.
//   (AGENTS_LATEX=1: the build has the LaTeX editor, SAGEBRUSH_LATEX_PREVIEW=test; AGENTS_LATEX=0: it hasn't,
//   SAGEBRUSH_LATEX_PREVIEW=0; ONLY=a,b: those sections; DETAIL=1: each check's detail)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort, startServe } from "../test-port.mjs";

export const here = new URL(".", import.meta.url).pathname;
// (the build's own answer: the LaTeX editor is on by default (web/build.ts), so whether this web/dist has it, not the
// variable alone, decides which LaTeX checks apply; AGENTS_LATEX=1 then insists that it has it, AGENTS_LATEX=0 that it
// hasn't)
export const LATEX = existsSync(join(here, "..", "dist", "sagebrush-latex.js"));
if (process.env.AGENTS_LATEX === "1" && !LATEX) throw new Error("AGENTS_LATEX=1 but this web/dist has no sagebrush-latex.js");
// (the pane frames the editor's own page wherever the build has it (web/agents/page/place-views.ts mountPlaceTexFrame; no host list
// since #18147), so its layout is the frame's in every build with LaTeX. The frame's sections below drive the editor
// through a "test" build's hooks (__sbTexWs, SAGEBRUSH_LATEX_PREVIEW=test): they run where its page module has them; a
// default build checks the frame itself, in "latex")
export const TEXFRAME = LATEX;
export const HOOKS = LATEX && readFileSync(join(here, "..", "dist", "sagebrush-latex.js"), "utf8").includes("__sbTexWs");
// (and whether its editor runs a .tex the agent made once by itself, decided Nov 19 2026: its page module asks the
// pairing over the site's channel, web/workspace/agent-made-tex.ts)
export const TEXSELF = HOOKS && readFileSync(join(here, "..", "dist", "sagebrush-latex.js"), "utf8").includes("tex-may-run");
if (process.env.AGENTS_LATEX === "0" && LATEX) throw new Error("AGENTS_LATEX=0 but this web/dist has sagebrush-latex.js: build it with SAGEBRUSH_LATEX_PREVIEW=0");
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
export const want = (s) => !ONLY || ONLY.has(s);
let failures = 0;
export const ok = (c, msg, detail) => {
  // (a check's detail: on a failure, or always with DETAIL=1)
  console.log((c ? "ok   " : "FAIL ") + msg + ((!c || process.env.DETAIL) && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""));
  if (!c) failures++;
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the site, cross-origin isolated as the preview host serves it
let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
export const site = `http://127.0.0.1:${sitePort}`;

// ---- the agent: a stand-in for sagebrush-agent (its hello, its calls, its turn events)
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
export let sock = null, nextId = 1;
/** What the sections change:
 *  - FEATURES: the stand-in says it edits notebooks by cell, notebook.edit (the A12 section pairs again with it);
 *  - RESUME: it keeps each conversation's log, chat.resume, as sagebrush-agent 0.7.2 does: its hello names the run, its
 *    events and the person's messages are numbered (logSeq), and each chat.resume is held until the row answers it;
 *  - STEER: it takes steers;
 *  - holdHello: a hello is held unanswered: the page stays not connected until the row lets it through (heldHello);
 *  - conv, turnN: the page's current conversation, and the last turn's number; picHits: how often its picture was fetched. */
export const S = { FEATURES: false, RESUME: false, STEER: false, holdHello: false, logSeq: 0, conv: null, turnN: 0, picHits: 0 };
export const LOG_INSTANCE = "0123456789abcdef";
export const agentLog = [], resumes = [];
export let heldHello = null;
export const pending = new Map(), notes = [];
function message(ws, data) {
  const m = JSON.parse(String(data));
  if (m.method === "hello" && S.holdHello) { heldHello = () => { S.holdHello = false; heldHello = null; message(ws, data); }; return; }
  if (m.method === "hello") {
    sock = ws;
    // (it asks for run too: the page's grant must say run false whatever it asks; with RESUME, its session is 43
    //  base64url characters, as the agent's own, since the page's reload record checks the form)
    ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocol: 1, agent: { name: "Claude", client: "claude-agent-sdk", version: "0.3.0" }, wants: { folders: ["/"], write: true, run: true }, features: [...(S.FEATURES ? ["notebook.edit", "edit.turn"] : []), "run.context", ...(S.RESUME ? ["chat.resume"] : []), ...(S.STEER ? ["chat.steer"] : [])], ...(S.RESUME ? { log: { instance: LOG_INSTANCE }, session: "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc" } : {}) } }));
  } else if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p.no(Object.assign(new Error(m.error.message), { code: m.error.data?.code }));
    else p.ok(m.result);
  } else if (m.method) {
    notes.push(m);
    if (S.RESUME && m.method === "chat.message") agentLog.push({ seq: ++S.logSeq, method: "chat.message", params: m.params });
    if (S.RESUME && m.method === "chat.resume") resumes.push(m.params);
  }
}
export const daemon = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req, srv) {
    const u = new URL(req.url);
    if (u.pathname === "/sagebrush" && srv.upgrade(req)) return;
    if (u.pathname === "/pic.png") {
      S.picHits++;
      return new Response(PNG, { headers: { "content-type": "image/png", "cross-origin-resource-policy": "cross-origin" } });
    }
    return new Response("not here", { status: 404 });
  },
  websocket: {
    message,
    close(ws) {
      if (sock === ws) sock = null;
    },
  },
});
export const call = (method, params) =>
  new Promise((ok_, no) => {
    if (!sock) return no(new Error("no page paired"));
    const id = "s" + nextId++;
    pending.set(id, { ok: ok_, no });
    sock.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  });
export const event = (turn_id, e, conversation = S.conv) => {
  const params = { conversation, turn_id, event: e };
  if (S.RESUME) agentLog.push({ seq: ++S.logSeq, method: "turn.event", params });
  sock.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: S.RESUME ? { ...params, seq: S.logSeq } : params }));
};
// (an event the stand-in logs while no page is there to get it: a turn it ended when its page went away)
export const logOnly = (turn_id, e, conversation = S.conv) => agentLog.push({ seq: ++S.logSeq, method: "turn.event", params: { conversation, turn_id, event: e } });
/** The page's chat.resume, once it is connected again: waited for as long as the rows' other waits (until's budget), and
 *  a failure that says so if it never comes, never a row that goes on answering nothing. */
export const untilResume = async (ms = 20000) => {
  for (const t = Date.now(); !resumes.length && Date.now() - t < ms; ) await sleep(50);
  if (!resumes.length) throw new Error(`the page never asked to resume (no chat.resume in ${ms / 1000} s)\n  the page then: ` + JSON.stringify(await pageState()));
};
// (the held chat.resume requests answered from the stand-in's log)
// (`running`: the turn the stand-in still runs in that conversation, as an agent that kept it going does, step 2)
export const answerResumes = (running = []) => {
  for (const r of resumes.splice(0)) {
    const events = agentLog.filter((e) => e.params.conversation === r.conversation && e.seq > (r.instance === LOG_INSTANCE ? r.after : 0));
    sock.send(JSON.stringify({ jsonrpc: "2.0", method: "chat.replay", params: { conversation: r.conversation, instance: LOG_INSTANCE, last: S.logSeq, running, events, done: true } }));
  }
};
// (a run as the agent's server sends it with run.context: the chat and the turn it came from, after the model's args)
export const runIn = (path, turn_id, conversation = S.conv) => call("workspace.run_notebook", { path, timeout_s: 120, conversation, turn_id });
/** A turn of the agent's that shows a file as an artifact (its tool wrote the file first, as the daemon's does). */
/** The agent's file shown: a panel the person closed isn't opened by the agent, so they press the file's card. */
export async function shownOf(path) {
  const card = JSON.stringify(`#log [data-artifact=${JSON.stringify(path)}]`);
  for (const t0 = Date.now(); Date.now() - t0 < 3000; await sleep(20)) if (await ev(`(() => { if (document.body.classList.contains('has-artifact')) return true; const l = document.querySelectorAll(${card}); l[l.length - 1]?.click(); return document.body.classList.contains('has-artifact'); })()`)) break;
}
export async function artifactTurn(path, { finish = true, turn = null } = {}) {
  const t = turn ?? `t${++S.turnN}`;
  if (!turn) event(t, { type: "turn_started" });
  const nb = /\.ipynb$/.test(path);
  event(t, { type: "artifact", id: path, kind: nb ? "notebook" : "code", lang: nb ? undefined : path.split(".").pop(), title: path.split("/").pop(), path, body: nb ? "notebook" : "" });
  await shownOf(path);
  if (finish) event(t, { type: "turn_finished", outcome: "completed" });
  return t;
}
// (each document's cell ids are its own, so its record is found by them: the agent is never told a document's ref)
export const tagOf = (s) => "k" + [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16);
const nbDoc = (cells, extra = {}, tag = "c") => ({ json: { mode: "python", ...extra, cells: cells.map((c, i) => ({ id: `${tag}${i}`, type: c.type ?? "code", code: c.code })) } });
export const docFor = (path, cells, extra, salt = "") => nbDoc(cells, extra, tagOf(path + salt));
// (as an agent does: on a conflict it reads again and writes again. The page saves an open notebook half a second after
//  its last change, new output included (web/notebook/notebook.js schedule), so on a slow runner that save can land
//  between the read and the write; a conflict that stays is still thrown)
export const write = async (path, cells, extra, tries = 5) => {
  for (let i = 1; ; i++) {
    const r = await call("workspace.read", { path });
    try {
      return await call("workspace.write", { path, content: docFor(path, cells, extra), base: r.rev });
    } catch (e) {
      if (e.code !== "conflict" || i >= tries) throw e;
      await sleep(300);
    }
  }
};
export const readCells = async (path) => (await call("workspace.read", { path })).content.json.cells;
// (the hash an edit by cell names a cell by, as the helper computes it: web/workspace/notebook-edit.ts cellHash)
export const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v) ?? "null";
// (in the form the notebook keeps a cell: web/workspace/notebook-edit.ts cellForm)
export const cellForm = (c) => {
  const type = c?.type ?? "code";
  const out = { id: c?.id, ...(type === "code" ? {} : { type }), code: c?.code ?? "" };
  if (type === "code") { out.outputs = Array.isArray(c?.outputs) ? c.outputs : []; out.n = c?.n == null ? null : String(c.n); if (c?.ms != null) out.ms = c.ms; }
  if (type === "markdown" && c?.attachments) out.attachments = c.attachments;
  if (c?.metadata) out.metadata = c.metadata;
  return out;
};
export const cellHash = (c) => createHash("sha256").update(canonical(cellForm(c)), "utf8").digest("hex");

// ---- the browser
// (when each step of the start and of each pairing happened, ms after the browser's spawn: printed with any failure
// and at the end, for a slow or stalled first load; c1's F1)
const t0 = Date.now();
const stamps = [];
const stamp = (what) => stamps.push(`${what} +${Date.now() - t0}ms`);
const profile = mkdtempSync(join(tmpdir(), "sb-agents-art-"));
// (--password-store=basic: no OS keyring, whose absence can stall Chrome's first load; c1's F1, the test review's hypothesis)
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--password-store=basic", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1280,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
stamp("spawned");
export const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
stamp("devtools port");
let targets;
for (let i = 0; i < 300; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
    break;
  } catch {
    await sleep(100);
  }
}
stamp("first target");
const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (cdp.onopen = r));
stamp("connected");
let n = 0;
const waiting = new Map();
export const requested = []; // (every URL the page or its workers asked for)
export const workers = []; // (every worker started: its URL)
const liveWorkers = new Map(); // (the workers running now: session -> URL)
const paused = []; // (requests held by Fetch: their ids)
export const logs = []; // (the page's errors and warnings: shown when something fails)
const urls = new Map(); // (request id -> URL, to name a failed request)
const bad = []; // (the failed requests and non-2xx responses: shown when something fails)
export let loads = 0; // (the page's load events so far)
// (logging only, A14 r2.8 per the coordinator's ruling: each request's start, status and end, ms after the spawn, printed
// once for the first pairing load, so a slow first load names the request that held it)
const timing = new Map();
let firstLoadLogged = false;
export let dialogNote = null; // (the Connect dialog's first line, from the first pairing)
let leaving = null; // (the browser's questions, as `pair` leaves the page: each one's kind)
cdp.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (leaving && m.method === "Page.javascriptDialogOpening") { leaving.push(m.params.type); void send("Page.handleJavaScriptDialog", { accept: true }); }
  try { // (recorded for the first pairing load only; never throws)
    if (firstLoadLogged) {}
    else if (m.method === "Network.requestWillBeSent") timing.set(m.params.requestId, { url: m.params.request.url, start: Date.now() - t0 });
    else if (m.method === "Network.responseReceived" && timing.has(m.params.requestId)) timing.get(m.params.requestId).status = m.params.response.status;
    else if ((m.method === "Network.loadingFinished" || m.method === "Network.loadingFailed") && timing.has(m.params.requestId)) timing.get(m.params.requestId).end = Date.now() - t0;
  } catch {}
  if (m.id && waiting.has(m.id)) {
    waiting.get(m.id)(m.result ?? m.error);
    waiting.delete(m.id);
  } else if (m.method === "Network.requestWillBeSent") {
    requested.push(m.params.request.url);
    urls.set(m.params.requestId, m.params.request.url);
  }
  else if (m.method === "Network.responseReceived" && !(m.params.response.status >= 200 && m.params.response.status < 300)) bad.push(`${m.params.response.status} ${m.params.response.url}`.slice(0, 300));
  else if (m.method === "Network.loadingFailed") bad.push(`failed (${m.params.errorText}${m.params.canceled ? ", canceled" : ""}) ${urls.get(m.params.requestId) ?? m.params.requestId}`.slice(0, 300));
  else if (m.method === "Page.loadEventFired") { loads++; stamp(`load event ${loads}`); }
  else if (m.method === "Target.detachedFromTarget") liveWorkers.delete(m.params.sessionId);
  else if (m.method === "Fetch.requestPaused") paused.push(m.params.requestId);
  else if (m.method === "Target.attachedToTarget" && m.params.targetInfo.type === "worker") {
    workers.push(m.params.targetInfo.url);
    liveWorkers.set(m.params.sessionId, m.params.targetInfo.url);
    cdp.send(JSON.stringify({ id: ++n, sessionId: m.params.sessionId, method: "Runtime.enable" }));
  }
  else if (m.method === "Runtime.exceptionThrown") logs.push("exception: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
  else if (m.method === "Runtime.consoleAPICalled" && /error|warn/.test(m.params.type)) logs.push(m.params.type + ": " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
};
/** (within: a session of another target, the page itself without) */
export const send = (method, params = {}, within) =>
  new Promise((r) => {
    const id = ++n;
    waiting.set(id, r);
    cdp.send(JSON.stringify({ id, method, params, ...(within ? { sessionId: within } : {}) }));
  });
export const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
  return r.result?.value;
};
export const until = async (expr, ms = 20000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await ev(expr).catch(() => false)) return true;
    await sleep(100);
  }
  throw new Error("timeout: " + expr + "\n  the page then: " + JSON.stringify(await pageState()));
};
/** What the page is showing (for a timeout): its address, load state, the Connect control, title and first text. */
const pageState = () => ev(`(() => { const c = document.querySelector('#connect'); return { href: location.href, readyState: document.readyState, connect: c ? c.textContent : null, title: document.title, text: (document.body?.innerText ?? "").slice(0, 200) }; })()`).catch((e) => ({ unreadable: String(e).slice(0, 200) }));
export const key = (k, extra = {}) => send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: { Escape: 27, Tab: 9 }[k] ?? 0, ...extra }).then(() => send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: { Escape: 27, Tab: 9 }[k] ?? 0 }));
export const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
await send("Network.enable");
await send("Network.setCacheDisabled", { cacheDisabled: true }); // (every module fetched again by a fresh page: hold() sees it)
// (nor through the site's service worker, which a notebook page opened here starts: what it fetches for the page isn't the
//  page's own request, and hold() wouldn't see it)
await send("Network.setBypassServiceWorker", { bypass: true });
await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
await send("Page.enable");
await send("Runtime.enable");
await size(1280);

// The page's IndexedDB, read and written beside the page (as another tab of the same site would): the notebooks'
// store and its fence (notebook/stores.js FENCE).
export const IDB = `(window.__t ??= (() => {
  const open = () => new Promise((ok, no) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (mode, f) => { const db = await open(); try { return await new Promise((ok, no) => { const t = db.transaction("notebooks", mode), st = t.objectStore("notebooks"); let out; f(st, (v) => (out = v)); t.oncomplete = () => ok(out); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); } finally { db.close(); } };
  return { get: (k) => tx("readonly", (st, set) => { const r = st.get(k); r.onsuccess = () => set(r.result); }), put: (v) => tx("readwrite", (st) => st.put(v)),
    byCell: (id) => tx("readonly", (st, set) => { const r = st.getAll(); r.onsuccess = () => set(r.result.find((x) => x?.cells?.[0]?.id === id)?.id); }) };
})())`;
export const FENCE = "__sagebrush-workspace__";
export const record = (ref) => ev(`${IDB}.get(${JSON.stringify(ref)})`);
export const putRecord = (rec) => ev(`${IDB}.put(${JSON.stringify(rec)})`);
export const refOf = (path, salt = "") => ev(`${IDB}.byCell(${JSON.stringify(tagOf(path + salt) + "0")})`);

export const PANE = "#artifacts .pane-host:not([hidden])";
// (the pane's head: its tabs, Open, Copy, full screen, Close)
export const HEAD = "#artifacts .pane-head";
// (a code or text file opens in View, in colour: ✎ Edit makes it the textarea it is edited in, as the person clicks it,
//  #1618)
export async function editHere() {
  await until(`!!document.querySelector('${PANE} .file-path .mode-toggle:not([hidden])')`, 30000);
  await ev(`(() => { const b = document.querySelector('${PANE} .file-path .mode-toggle'); if (b.textContent !== 'View') b.click(); return true; })()`);
  await until(`!!document.querySelector('${PANE} textarea.code-edit')`);
}
export const cellJs = (i) => `document.querySelectorAll('${PANE} .nb-root .cell')[${i}]`;
export const shown = () => ev(`[...document.querySelectorAll('${PANE} .nb-root .cell textarea')].map((t) => t.value)`);
export const outs = () => ev(`[...document.querySelectorAll('#artifacts .nb-root .cell .out')].map((o) => o.textContent).join('|')`);
export const savedText = () => ev(`document.querySelector('${PANE} .saved')?.textContent ?? ''`);
export const barText = () => ev(`(() => { const b = document.querySelector('#artifacts .pane-bar'); return b && !b.hidden ? b.className + ': ' + b.textContent : ''; })()`);
export async function typeInto(i, text) {
  await ev(`(() => { const t = ${cellJs(i)}.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
  await send("Input.insertText", { text });
}
/** Hold the next request for `name` (a module the page imports) until resume(): a mount paused at that await. */
let heldFrom = 0;
export async function hold(name) {
  paused.length = 0;
  heldFrom = requested.length;
  await send("Fetch.enable", { patterns: [{ urlPattern: `*/${name}*`, requestStage: "Request" }] });
}
export async function untilHeld(ms = 15000) {
  const t = Date.now();
  while (!paused.length && Date.now() - t < ms) await sleep(50);
  if (!paused.length) throw new Error("nothing was held; asked since: " + JSON.stringify(requested.slice(heldFrom).map((u) => new URL(u).pathname)) + " pane: " + JSON.stringify(await ev(`document.querySelector('#artifacts')?.textContent.slice(0, 200)`)));
}
export async function resume() {
  for (const id of paused.splice(0)) await send("Fetch.continueRequest", { requestId: id });
  await send("Fetch.disable");
}
/** Another tab's exclusive hold on the workspace (navigator.locks): every save and create waits until window.__release(). */
export async function lockWorkspace() {
  await ev(`(() => { window.__release = null; navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => new Promise((r) => (window.__release = r))); return true; })()`);
  await until(`typeof window.__release === "function"`);
}
/** Another tab's long readwrite transaction on the notebooks' store, for `ms`: the pane's reads and writes of
 * notebooks wait for it. */
export const holdStore = (ms) => ev(`(() => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const db = r.result, t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), end = Date.now() + ${ms}; const spin = () => { if (Date.now() < end) st.get("__hold__").onsuccess = spin; }; spin(); t.oncomplete = () => db.close(); }; return true; })()`);
/** In a host whose close failed (BAC-8): is its content readable (not inert), selectable, and is Ctrl+C let through,
 * while typing changes nothing? `sel` is its text box. */
export async function readableKept(sel) {
  await ev(`(() => { window.__copy = "never"; document.addEventListener("keydown", (e) => { if (e.ctrlKey && e.key === "c") window.__copy = e.defaultPrevented ? "prevented" : "let through"; }); return true; })()`);
  const before = await ev(`document.querySelector(${JSON.stringify(sel)})?.value ?? null`);
  const r = await ev(`(() => { const t = document.querySelector(${JSON.stringify(sel)}); if (!t) return null; let el = t, inert = false; while (el) { if (el.inert) inert = true; el = el.parentElement; } t.focus(); t.select(); return { inert, focused: document.activeElement === t, selected: t.selectionEnd - t.selectionStart }; })()`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: 2 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: 2 });
  await ev(`(() => { const t = document.querySelector(${JSON.stringify(sel)}); t?.setSelectionRange(t.value.length, t.value.length); })()`);
  await send("Input.insertText", { text: " # typed" });
  const after = await ev(`document.querySelector(${JSON.stringify(sel)})?.value ?? null`);
  return { ...r, copy: await ev(`window.__copy`), unchanged: before === after };
}
/** Press the bar's "Download a copy" and return the file it downloads ({name, text}), its <a download> caught. */
export async function downloadCopy() {
  await ev(`(() => { window.__dl = null; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__dl = { name: this.download, href: this.href }; return; } return click.call(this); }; return true; })()`);
  await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent === 'Download a copy')?.click()`);
  await until(`!!window.__dl`, 5000).catch(() => {}); // (a notebook's is made whole first)
  return ev(`(async () => window.__dl ? { name: window.__dl.name, text: await (await fetch(window.__dl.href)).text() } : null)()`);
}
/** Try to change and run a frozen notebook's first cell, as a person would: typing, its Run button, Shift+Enter. */
export async function poke(i, text) {
  await ev(`(() => { const t = ${cellJs(i)}?.querySelector('textarea'); t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); })()`);
  await send("Input.insertText", { text });
  await ev(`${cellJs(i)}?.querySelector('.runb')?.click()`);
  await key("Enter", { modifiers: 8, windowsVirtualKeyCode: 13 });
}
export const live = (name) => [...liveWorkers.values()].filter((u) => u.includes(name)).length;
export const tabJs = (path) => `document.querySelector('#artifacts .tab[data-tab="${path}"]')`;
/** The interpreters started: each in a runner's frame of its own (its page asked for once), or in a worker of the page. */
export const workerCount = () => workers.filter((u) => u.includes("sagebrush-worker.js")).length + requested.filter((u) => /\/runner\/(index\.html)?([?#]|$)/.test(u)).length;
export const loaded = (name) => requested.some((u) => new URL(u).pathname.endsWith("/" + name));

/** Open the page with a pairing link, connect, and allow everything (the person's grant dialog); `run: false`: with
 * May run code unticked, so a notebook the agent creates isn't run by itself (workspace/agent-made.ts). `ui`: the page's
 * look, always in its address: an address with ?ui= decides over what the browser keeps (web/agents/page/ui-flag.ts), so
 * a section that only stored "next" would be in the classic one wherever another part of the suite asks for that. */
/** (`asks`: the page there has something typed that is in no file, so leaving it asks first, once; else it doesn't ask) */
export async function pair({ ui = "classic", run = true, remember = null, how = null, asks = false } = {}) {
  const before = loads;
  stamp("pair: navigate");
  if (!firstLoadLogged) timing.clear();
  leaving = [];
  await send("Page.navigate", { url: `${site}/agents/?ui=${ui}&pair=123-456&port=${daemon.port}` });
  const asked = leaving.join();
  leaving = null;
  if (asked !== (asks ? "beforeunload" : "")) throw new Error(`leaving the page asked ${JSON.stringify(asked)}, and was to ask ${asks ? "once" : "nothing"}`);
  // (the page loaded before its Connect is looked for: a load that never comes fails here, with the page's state)
  const t1 = Date.now();
  while (loads === before && Date.now() - t1 < 20000) await sleep(50);
  if (!firstLoadLogged) {
    // (to its own file beside the row's tmp files, never stdout: the logs the verdict reads are unchanged; a logging
    // failure only writes "timing-unavailable" and never changes the result)
    firstLoadLogged = true;
    const file = join(process.env.TMPDIR || tmpdir(), "first-load-requests.txt");
    try {
      const lines = [...timing.values()].sort((a, b) => a.start - b.start).map((r) => {
        let path = r.url;
        try { const u = new URL(r.url); path = u.origin === site ? u.pathname : r.url; } catch {}
        return `+${r.start}ms ${r.status ?? "-"} ${r.end == null ? "pending" : `+${r.end}ms`} ${path.slice(0, 160)}`;
      });
      appendFileSync(file, `== ${process.argv.slice(1).join(" ").slice(0, 120)} (navigate ${stamps.find((s) => s.startsWith("pair: navigate"))})\n${lines.join("\n")}\n`);
    } catch (err) {
      try { appendFileSync(file, `timing-unavailable: ${String(err).slice(0, 200)}\n`); } catch {}
    }
  }
  if (loads === before) throw new Error("timeout: the page's load event after the pairing navigate\n  the page then: " + JSON.stringify(await pageState()));
  // (the Connect dialog's own button: the page's hint by Send (A14) can carry a "Connect" too)
  await until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect' && b.offsetParent)`, 20000 - (Date.now() - t1)); // (one 20 s for the load and Connect together)
  dialogNote ??= await ev(`[...document.querySelectorAll('.sbag-dlg')].at(-1)?.querySelector('.note')?.textContent ?? ''`);
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect' && b.offsetParent).click()`);
  await until(`[...document.querySelectorAll('button')].some((b) => b.textContent === 'Allow' && b.offsetParent)`);
  await ev(`(() => { const all = [...document.querySelectorAll('label')].find((l) => l.textContent.startsWith('Everything')).querySelector('input'); all.checked = true; all.dispatchEvent(new Event('change')); ${run ? "" : "const mr = [...document.querySelectorAll('label')].find((l) => l.textContent.includes('May run code'))?.querySelector('input'); if (mr?.checked) mr.click(); "}${how ? `const sel = [...document.querySelectorAll('.sbag-dlg')].at(-1).querySelector('select'); sel.value = ${JSON.stringify(how)}; sel.dispatchEvent(new Event('change')); ` : ""}${remember === false ? "const rm = [...document.querySelectorAll('label')].find((l) => l.textContent.startsWith('Remember'))?.querySelector('input'); if (rm?.checked) rm.click(); " : ""}[...document.querySelectorAll('button')].find((b) => b.textContent === 'Allow').click(); })()`);
  const t = Date.now();
  while (!notes.some((m) => m.method === "grant.changed") && Date.now() - t < 10000) await sleep(50);
  await until(`document.querySelector('#connect').textContent === 'Connected'`);
}
/** A Connect to a port nothing listens on, from a ?pair= link: the dialog's failure text, as the person reads it. */
export async function failedConnect() {
  const net = await import("node:net");
  const closed = await new Promise((r) => { const sv = net.createServer(); sv.listen(0, "127.0.0.1", () => { const p = sv.address().port; sv.close(() => r(p)); }); });
  const before = loads;
  await send("Page.navigate", { url: `${site}/agents/?ui=classic&pair=123-456&port=${closed}` });
  const t1 = Date.now();
  while (loads === before && Date.now() - t1 < 20000) await sleep(50);
  await until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect' && b.offsetParent)`, 20000);
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect' && b.offsetParent).click()`);
  await until(`/connection failed/.test([...document.querySelectorAll('.sbag-dlg .err')].at(-1)?.textContent ?? "")`, 15000);
  return ev(`[...document.querySelectorAll('.sbag-dlg .err')].at(-1)?.textContent ?? ""`);
}
/** A fresh page with nothing of the notebook loaded: an empty chat is made current first (a reload reopens the
 * current chat's last artifact), then the page is loaded and paired again. */
export async function freshPage() {
  await ev(`document.querySelector('#new')?.click()`);
  await sleep(700); // (the chats are saved 300 ms after a change)
  await pair();
  await converse();
}
/** The conversation: the page's current thread, as its first message says it. */
export async function converse() {
  notes.length = 0;
  // (a new chat, whose first message is one of the suggestions)
  await ev(`document.querySelector('#new').click()`);
  await until(`!!document.querySelector('[data-try]')?.offsetParent`);
  await ev(`document.querySelector('[data-try]').click()`);
  const t = Date.now();
  while (!notes.some((m) => m.method === "chat.message") && Date.now() - t < 5000) await sleep(50);
  S.conv = notes.find((m) => m.method === "chat.message")?.params.conversation ?? S.conv;
  if (!S.conv) throw new Error("no chat.message from the page");
  // (that message's turn ends: the agent answers nothing more)
  const t2 = `t${++S.turnN}`;
  event(t2, { type: "turn_started" });
  event(t2, { type: "turn_finished", outcome: "completed" });
}
export async function openNotebook(path, o = {}) {
  await artifactTurn(path, o);
  // (this notebook's host, shown: its path heads it)
  await until(`document.querySelector('${PANE} .file-path')?.textContent.startsWith(${JSON.stringify(path + " ")}) && document.querySelectorAll('${PANE} .nb-root .cell').length > 0 && !!document.querySelector('${PANE} .saved')?.textContent`, 30000);
}

/** The suite: its sections, then its end: what the page said if one threw, and everything closed. last: more of it, once
 *  its browser is gone and the site is still there. */
export async function suite(sections, last) {
  try {
    await sections();
  } catch (e) {
    ok(false, "the test ran to its end: " + (e?.stack ?? e));
    console.log("the page said:\n  " + logs.slice(-20).join("\n  "));
    console.log("cells: " + JSON.stringify(await ev(`[...document.querySelectorAll('#artifacts .cell')].map((c) => [c.className, c.querySelector('.n')?.textContent, c.querySelector('.time')?.textContent, c.querySelector('.out')?.textContent.slice(0, 200)])`).catch((x) => String(x))));
    console.log("workers: " + JSON.stringify(workers));
    console.log("failed or non-2xx: " + JSON.stringify(bad.slice(-20)));
  } finally {
    cdp.close();
    chrome.kill("SIGKILL");
    daemon.stop(true);
    await sleep(200);
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    await last?.();
    server.kill();
  }
  console.log("timing: " + stamps.join(", "));
  console.log(failures ? `${failures} FAILED` : "all passed");
  process.exit(failures ? 1 : 0);
}
