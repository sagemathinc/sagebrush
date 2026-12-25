// ci: web-browser/remote-preview order=40 runner=bun chrome
// ci: web-artifacts.2 order=10 runner=bun chrome env=AGENTS_LATEX=1
// ci: web-artifacts.3 order=10 runner=bun chrome env=AGENTS_LATEX=0
// Notebook and LaTeX artifacts in the agents chat (web/agents; the artifacts plan r2 + r2.1), end to end in headless
// Chromium: the built page (dist/agents, SAGEBRUSH_AGENTS=1), served cross-origin isolated by web/serve.py on a
// loopback port, paired as a person pairs it (a ?pair= link, Connect, the grant dialog) with a stand-in for
// sagebrush-agent on another loopback port: a WebSocket server that speaks the protocol (design/
// workspace-agent-protocol.md) and writes files with the workspace verbs, as the daemon's tools do. Nothing on the
// page's side is mocked: the real notebook component (sagebrush-notebook.js), its kernel worker
// (sagebrush-worker.js) and the workspace in IndexedDB. "Saved" is read back through Workspace.read (the agent's
// workspace.read) and the store's record; "reopen" is a fresh page load.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-artifacts.mjs
//   (AGENTS_LATEX=1: the build has the LaTeX editor, SAGEBRUSH_LATEX_PREVIEW=test; AGENTS_LATEX=0: it hasn't,
//   SAGEBRUSH_LATEX_PREVIEW=0, and A14's cases run to their end; ONLY=a,b: those sections)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { runA14 } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
// (the build's own answer: the LaTeX editor is on by default (web/build.ts), so whether this web/dist has it, not the
// variable alone, decides which LaTeX checks apply; AGENTS_LATEX=1 then insists that it has it, AGENTS_LATEX=0 that it
// hasn't)
const LATEX = existsSync(join(here, "..", "dist", "sagebrush-latex.js"));
if (process.env.AGENTS_LATEX === "1" && !LATEX) throw new Error("AGENTS_LATEX=1 but this web/dist has no sagebrush-latex.js");
// (the pane frames the editor's own page wherever the build has it (web/agents/page.ts mountTexFrame; no host list
// since #18147), so its layout is the frame's in every build with LaTeX. The frame's sections below drive the editor
// through a "test" build's hooks (__sbTexWs, SAGEBRUSH_LATEX_PREVIEW=test): they run where its page module has them; a
// default build checks the frame itself, in "latex")
const TEXFRAME = LATEX;
const HOOKS = LATEX && readFileSync(join(here, "..", "dist", "sagebrush-latex.js"), "utf8").includes("__sbTexWs");
// (and whether its editor runs a .tex the agent made once by itself, decided Nov 19 2026: its page module asks the
// pairing over the site's channel, web/workspace/agent-made-tex.ts)
const TEXSELF = HOOKS && readFileSync(join(here, "..", "dist", "sagebrush-latex.js"), "utf8").includes("tex-may-run");
if (process.env.AGENTS_LATEX === "0" && LATEX) throw new Error("AGENTS_LATEX=0 but this web/dist has sagebrush-latex.js: build it with SAGEBRUSH_LATEX_PREVIEW=0");
// (A14's cases, in a build without LaTeX: AGENTS_LATEX=0 insists they ran to their end)
let a14Ran = false;
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const want = (s) => !ONLY || ONLY.has(s);
let failures = 0;
const ok = (c, msg, detail) => {
  // (a check's detail: on a failure, or always with DETAIL=1)
  console.log((c ? "ok   " : "FAIL ") + msg + ((!c || process.env.DETAIL) && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""));
  if (!c) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the site, cross-origin isolated as the preview host serves it
let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${sitePort}`;

// ---- the agent: a stand-in for sagebrush-agent (its hello, its calls, its turn events)
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
let sock = null, nextId = 1, picHits = 0;
// (whether the stand-in says it edits notebooks by cell, notebook.edit: the A12 section pairs again with it)
let FEATURES = false;
// (whether the stand-in keeps each conversation's log, chat.resume, as sagebrush-agent 0.7.2 does: its hello names the
//  run, its events and the person's messages are numbered, and each chat.resume is held until the row answers it)
let RESUME = false, logSeq = 0, STEER = false;
const LOG_INSTANCE = "0123456789abcdef";
const agentLog = [], resumes = [];
// (a hello held unanswered while set: the page stays not connected until the row lets it through)
let holdHello = false, heldHello = null;
const pending = new Map(), notes = [];
function message(ws, data) {
  const m = JSON.parse(String(data));
  if (m.method === "hello" && holdHello) { heldHello = () => { holdHello = false; heldHello = null; message(ws, data); }; return; }
  if (m.method === "hello") {
    sock = ws;
    // (it asks for run too: the page's grant must say run false whatever it asks; with RESUME, its session is 43
    //  base64url characters, as the agent's own, since the page's reload record checks the form)
    ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocol: 1, agent: { name: "Claude", client: "claude-agent-sdk", version: "0.3.0" }, wants: { folders: ["/"], write: true, run: true }, features: [...(FEATURES ? ["notebook.edit", "edit.turn"] : []), "run.context", ...(RESUME ? ["chat.resume"] : []), ...(STEER ? ["chat.steer"] : [])], ...(RESUME ? { log: { instance: LOG_INSTANCE }, session: "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc" } : {}) } }));
  } else if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p.no(Object.assign(new Error(m.error.message), { code: m.error.data?.code }));
    else p.ok(m.result);
  } else if (m.method) {
    notes.push(m);
    if (RESUME && m.method === "chat.message") agentLog.push({ seq: ++logSeq, method: "chat.message", params: m.params });
    if (RESUME && m.method === "chat.resume") resumes.push(m.params);
  }
}
const daemon = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req, srv) {
    const u = new URL(req.url);
    if (u.pathname === "/sagebrush" && srv.upgrade(req)) return;
    if (u.pathname === "/pic.png") {
      picHits++;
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
const call = (method, params) =>
  new Promise((ok_, no) => {
    if (!sock) return no(new Error("no page paired"));
    const id = "s" + nextId++;
    pending.set(id, { ok: ok_, no });
    sock.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  });
let conv = null, turnN = 0;
const event = (turn_id, e, conversation = conv) => {
  const params = { conversation, turn_id, event: e };
  if (RESUME) agentLog.push({ seq: ++logSeq, method: "turn.event", params });
  sock.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: RESUME ? { ...params, seq: logSeq } : params }));
};
// (an event the stand-in logs while no page is there to get it: a turn it ended when its page went away)
const logOnly = (turn_id, e, conversation = conv) => agentLog.push({ seq: ++logSeq, method: "turn.event", params: { conversation, turn_id, event: e } });
/** The page's chat.resume, once it is connected again: waited for as long as the rows' other waits (until's budget), and
 *  a failure that says so if it never comes, never a row that goes on answering nothing. */
const untilResume = async (ms = 20000) => {
  for (const t = Date.now(); !resumes.length && Date.now() - t < ms; ) await sleep(50);
  if (!resumes.length) throw new Error(`the page never asked to resume (no chat.resume in ${ms / 1000} s)\n  the page then: ` + JSON.stringify(await pageState()));
};
// (the held chat.resume requests answered from the stand-in's log)
// (`running`: the turn the stand-in still runs in that conversation, as an agent that kept it going does, step 2)
const answerResumes = (running = []) => {
  for (const r of resumes.splice(0)) {
    const events = agentLog.filter((e) => e.params.conversation === r.conversation && e.seq > (r.instance === LOG_INSTANCE ? r.after : 0));
    sock.send(JSON.stringify({ jsonrpc: "2.0", method: "chat.replay", params: { conversation: r.conversation, instance: LOG_INSTANCE, last: logSeq, running, events, done: true } }));
  }
};
// (a run as the agent's server sends it with run.context: the chat and the turn it came from, after the model's args)
const runIn = (path, turn_id, conversation = conv) => call("workspace.run_notebook", { path, timeout_s: 120, conversation, turn_id });
/** A turn of the agent's that shows a file as an artifact (its tool wrote the file first, as the daemon's does). */
async function artifactTurn(path, { finish = true, turn = null } = {}) {
  const t = turn ?? `t${++turnN}`;
  if (!turn) event(t, { type: "turn_started" });
  const nb = /\.ipynb$/.test(path);
  event(t, { type: "artifact", id: path, kind: nb ? "notebook" : "code", lang: nb ? undefined : path.split(".").pop(), title: path.split("/").pop(), path, body: nb ? "notebook" : "" });
  if (finish) event(t, { type: "turn_finished", outcome: "completed" });
  return t;
}
// (each document's cell ids are its own, so its record is found by them: the agent is never told a document's ref)
const tagOf = (s) => "k" + [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16);
const nbDoc = (cells, extra = {}, tag = "c") => ({ json: { mode: "python", ...extra, cells: cells.map((c, i) => ({ id: `${tag}${i}`, type: c.type ?? "code", code: c.code })) } });
const docFor = (path, cells, extra, salt = "") => nbDoc(cells, extra, tagOf(path + salt));
// (as an agent does: on a conflict it reads again and writes again. The page saves an open notebook half a second after
//  its last change, new output included (web/notebook/notebook.js schedule), so on a slow runner that save can land
//  between the read and the write; a conflict that stays is still thrown)
const write = async (path, cells, extra, tries = 5) => {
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
const readCells = async (path) => (await call("workspace.read", { path })).content.json.cells;
// (the hash an edit by cell names a cell by, as the helper computes it: web/workspace/notebook-edit.ts cellHash)
const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v) ?? "null";
// (in the form the notebook keeps a cell: web/workspace/notebook-edit.ts cellForm)
const cellForm = (c) => {
  const type = c?.type ?? "code";
  const out = { id: c?.id, ...(type === "code" ? {} : { type }), code: c?.code ?? "" };
  if (type === "code") { out.outputs = Array.isArray(c?.outputs) ? c.outputs : []; out.n = c?.n == null ? null : String(c.n); if (c?.ms != null) out.ms = c.ms; }
  if (type === "markdown" && c?.attachments) out.attachments = c.attachments;
  if (c?.metadata) out.metadata = c.metadata;
  return out;
};
const cellHash = (c) => createHash("sha256").update(canonical(cellForm(c)), "utf8").digest("hex");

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
const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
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
const requested = []; // (every URL the page or its workers asked for)
const workers = []; // (every worker started: its URL)
const liveWorkers = new Map(); // (the workers running now: session -> URL)
const paused = []; // (requests held by Fetch: their ids)
const logs = []; // (the page's errors and warnings: shown when something fails)
const urls = new Map(); // (request id -> URL, to name a failed request)
const bad = []; // (the failed requests and non-2xx responses: shown when something fails)
let loads = 0; // (the page's load events so far)
// (logging only, A14 r2.8 per the coordinator's ruling: each request's start, status and end, ms after the spawn, printed
// once for the first pairing load, so a slow first load names the request that held it)
const timing = new Map();
let firstLoadLogged = false;
let dialogNote = null; // (the Connect dialog's first line, from the first pairing)
cdp.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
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
const send = (method, params = {}) =>
  new Promise((r) => {
    const id = ++n;
    waiting.set(id, r);
    cdp.send(JSON.stringify({ id, method, params }));
  });
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
  return r.result?.value;
};
const until = async (expr, ms = 20000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await ev(expr).catch(() => false)) return true;
    await sleep(100);
  }
  throw new Error("timeout: " + expr + "\n  the page then: " + JSON.stringify(await pageState()));
};
/** What the page is showing (for a timeout): its address, load state, the Connect control, title and first text. */
const pageState = () => ev(`(() => { const c = document.querySelector('#connect'); return { href: location.href, readyState: document.readyState, connect: c ? c.textContent : null, title: document.title, text: (document.body?.innerText ?? "").slice(0, 200) }; })()`).catch((e) => ({ unreadable: String(e).slice(0, 200) }));
const key = (k, extra = {}) => send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: { Escape: 27, Tab: 9 }[k] ?? 0, ...extra }).then(() => send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: { Escape: 27, Tab: 9 }[k] ?? 0 }));
const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
await send("Network.enable");
await send("Network.setCacheDisabled", { cacheDisabled: true }); // (every module fetched again by a fresh page: hold() sees it)
await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
await send("Page.enable");
await send("Runtime.enable");
await size(1280);

// The page's IndexedDB, read and written beside the page (as another tab of the same site would): the notebooks'
// store and its fence (notebook/stores.js FENCE).
const IDB = `(window.__t ??= (() => {
  const open = () => new Promise((ok, no) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (mode, f) => { const db = await open(); try { return await new Promise((ok, no) => { const t = db.transaction("notebooks", mode), st = t.objectStore("notebooks"); let out; f(st, (v) => (out = v)); t.oncomplete = () => ok(out); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); } finally { db.close(); } };
  return { get: (k) => tx("readonly", (st, set) => { const r = st.get(k); r.onsuccess = () => set(r.result); }), put: (v) => tx("readwrite", (st) => st.put(v)),
    byCell: (id) => tx("readonly", (st, set) => { const r = st.getAll(); r.onsuccess = () => set(r.result.find((x) => x?.cells?.[0]?.id === id)?.id); }) };
})())`;
const FENCE = "__sagebrush-workspace__";
const record = (ref) => ev(`${IDB}.get(${JSON.stringify(ref)})`);
const putRecord = (rec) => ev(`${IDB}.put(${JSON.stringify(rec)})`);
const refOf = (path, salt = "") => ev(`${IDB}.byCell(${JSON.stringify(tagOf(path + salt) + "0")})`);

const PANE = "#artifacts .pane-host:not([hidden])";
// (the pane's head: its tabs, Open, Copy, full screen, Close)
const HEAD = "#artifacts .pane-head";
// (a code or text file opens in View, in colour: ✎ Edit makes it the textarea it is edited in, as the person clicks it,
//  #1618)
async function editHere() {
  await until(`!!document.querySelector('${PANE} .file-path .mode-toggle:not([hidden])')`, 30000);
  await ev(`(() => { const b = document.querySelector('${PANE} .file-path .mode-toggle'); if (b.textContent !== 'View') b.click(); return true; })()`);
  await until(`!!document.querySelector('${PANE} textarea.code-edit')`);
}
const cellJs = (i) => `document.querySelectorAll('${PANE} .nb-root .cell')[${i}]`;
const shown = () => ev(`[...document.querySelectorAll('${PANE} .nb-root .cell textarea')].map((t) => t.value)`);
const outs = () => ev(`[...document.querySelectorAll('#artifacts .nb-root .cell .out')].map((o) => o.textContent).join('|')`);
const savedText = () => ev(`document.querySelector('${PANE} .saved')?.textContent ?? ''`);
const barText = () => ev(`(() => { const b = document.querySelector('#artifacts .pane-bar'); return b && !b.hidden ? b.className + ': ' + b.textContent : ''; })()`);
async function typeInto(i, text) {
  await ev(`(() => { const t = ${cellJs(i)}.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
  await send("Input.insertText", { text });
}
/** Hold the next request for `name` (a module the page imports) until resume(): a mount paused at that await. */
let heldFrom = 0;
async function hold(name) {
  paused.length = 0;
  heldFrom = requested.length;
  await send("Fetch.enable", { patterns: [{ urlPattern: `*/${name}*`, requestStage: "Request" }] });
}
async function untilHeld(ms = 15000) {
  const t = Date.now();
  while (!paused.length && Date.now() - t < ms) await sleep(50);
  if (!paused.length) throw new Error("nothing was held; asked since: " + JSON.stringify(requested.slice(heldFrom).map((u) => new URL(u).pathname)) + " pane: " + JSON.stringify(await ev(`document.querySelector('#artifacts')?.textContent.slice(0, 200)`)));
}
async function resume() {
  for (const id of paused.splice(0)) await send("Fetch.continueRequest", { requestId: id });
  await send("Fetch.disable");
}
/** Another tab's exclusive hold on the workspace (navigator.locks): every save and create waits until window.__release(). */
async function lockWorkspace() {
  await ev(`(() => { window.__release = null; navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => new Promise((r) => (window.__release = r))); return true; })()`);
  await until(`typeof window.__release === "function"`);
}
/** Another tab's long readwrite transaction on the notebooks' store, for `ms`: the pane's reads and writes of
 * notebooks wait for it. */
const holdStore = (ms) => ev(`(() => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const db = r.result, t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), end = Date.now() + ${ms}; const spin = () => { if (Date.now() < end) st.get("__hold__").onsuccess = spin; }; spin(); t.oncomplete = () => db.close(); }; return true; })()`);
/** In a host whose close failed (BAC-8): is its content readable (not inert), selectable, and is Ctrl+C let through,
 * while typing changes nothing? `sel` is its text box. */
async function readableKept(sel) {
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
async function downloadCopy() {
  await ev(`(() => { window.__dl = null; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__dl = { name: this.download, href: this.href }; return; } return click.call(this); }; return true; })()`);
  await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent === 'Download a copy')?.click()`);
  await until(`!!window.__dl`, 5000).catch(() => {}); // (a notebook's is made whole first)
  return ev(`(async () => window.__dl ? { name: window.__dl.name, text: await (await fetch(window.__dl.href)).text() } : null)()`);
}
/** Try to change and run a frozen notebook's first cell, as a person would: typing, its Run button, Shift+Enter. */
async function poke(i, text) {
  await ev(`(() => { const t = ${cellJs(i)}?.querySelector('textarea'); t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); })()`);
  await send("Input.insertText", { text });
  await ev(`${cellJs(i)}?.querySelector('.runb')?.click()`);
  await key("Enter", { modifiers: 8, windowsVirtualKeyCode: 13 });
}
const live = (name) => [...liveWorkers.values()].filter((u) => u.includes(name)).length;
const tabJs = (path) => `document.querySelector('#artifacts .tab[data-tab="${path}"]')`;
const workerCount = () => workers.filter((u) => u.includes("sagebrush-worker.js")).length;
const loaded = (name) => requested.some((u) => new URL(u).pathname.endsWith("/" + name));

/** Open the page with a pairing link, connect, and allow everything (the person's grant dialog); `run: false`: with
 * May run code unticked, so a notebook the agent creates isn't run by itself (workspace/agent-made.ts). */
async function pair({ run = true, remember = null, how = null } = {}) {
  const before = loads;
  stamp("pair: navigate");
  if (!firstLoadLogged) timing.clear();
  await send("Page.navigate", { url: `${site}/agents/?pair=123-456&port=${daemon.port}` });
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
async function failedConnect() {
  const net = await import("node:net");
  const closed = await new Promise((r) => { const sv = net.createServer(); sv.listen(0, "127.0.0.1", () => { const p = sv.address().port; sv.close(() => r(p)); }); });
  const before = loads;
  await send("Page.navigate", { url: `${site}/agents/?pair=123-456&port=${closed}` });
  const t1 = Date.now();
  while (loads === before && Date.now() - t1 < 20000) await sleep(50);
  await until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect' && b.offsetParent)`, 20000);
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect' && b.offsetParent).click()`);
  await until(`/connection failed/.test([...document.querySelectorAll('.sbag-dlg .err')].at(-1)?.textContent ?? "")`, 15000);
  return ev(`[...document.querySelectorAll('.sbag-dlg .err')].at(-1)?.textContent ?? ""`);
}
/** A fresh page with nothing of the notebook loaded: an empty chat is made current first (a reload reopens the
 * current chat's last artifact), then the page is loaded and paired again. */
async function freshPage() {
  await ev(`document.querySelector('#new')?.click()`);
  await sleep(700); // (the chats are saved 300 ms after a change)
  await pair();
  await converse();
}
/** The conversation: the page's current thread, as its first message says it. */
async function converse() {
  notes.length = 0;
  // (a new chat, whose first message is one of the suggestions)
  await ev(`document.querySelector('#new').click()`);
  await until(`!!document.querySelector('[data-try]')?.offsetParent`);
  await ev(`document.querySelector('[data-try]').click()`);
  const t = Date.now();
  while (!notes.some((m) => m.method === "chat.message") && Date.now() - t < 5000) await sleep(50);
  conv = notes.find((m) => m.method === "chat.message")?.params.conversation ?? conv;
  if (!conv) throw new Error("no chat.message from the page");
  // (that message's turn ends: the agent answers nothing more)
  const t2 = `t${++turnN}`;
  event(t2, { type: "turn_started" });
  event(t2, { type: "turn_finished", outcome: "completed" });
}
async function openNotebook(path, o = {}) {
  await artifactTurn(path, o);
  // (this notebook's host, shown: its path heads it)
  await until(`document.querySelector('${PANE} .file-path')?.textContent.startsWith(${JSON.stringify(path + " ")}) && document.querySelectorAll('${PANE} .nb-root .cell').length > 0 && !!document.querySelector('${PANE} .saved')?.textContent`, 30000);
}

try {
  // ======================================================================== a failed Connect names the page's program
  const failText = await failedConnect();
  ok(/^the connection failed \(is sagebrush-agent running,/.test(failText) && /needs your OK for this site to reach apps on this computer: allow it, then Connect again\. Learn more$/.test(failText) && /Learn more$/.test(failText) && !/sagebrush-mcp|agent's sagebrush-agent|undefined/.test(failText), "a failed Connect names sagebrush-agent, in the failure and in Chrome's note (no sagebrush-mcp, no \"your agent's\", no undefined)", failText);
  // ======================================================================== the page, paired; lazy loading
  await pair();
  const grant = notes.find((m) => m.method === "grant.changed")?.params;
  // ("May run code" (chat plan PR 4a, Q5): ticked when the person connects their own agent, and the grant says so; the
  //  agent's own ask doesn't decide it, the person's dialog does)
  ok(grant && grant.run === true && grant.write === true, "the grant says run true: the person left May run code ticked in Connect", grant);
  ok(await ev("crossOriginIsolated"), "the page is cross-origin isolated (COOP/COEP from web/_headers)");
  ok(/^Start sagebrush-agent in a terminal/.test(dialogNote) && !/sagebrush-mcp/.test(dialogNote), "the Connect dialog names the page's own program, sagebrush-agent (not sagebrush-mcp)", dialogNote);
  await call("workspace.mkdir", { path: "/notes" });
  await converse();
  ok(!loaded("sagebrush-notebook.js") && !loaded("sagebrush-worker.js") && workerCount() === 0, "nothing of the notebook is loaded before a notebook opens", requested.filter((u) => /sagebrush-/.test(u)));
  {
    const r = await call("workspace.run", { path: "/notes" }).then(() => "answered", (e) => e.code ?? e.message);
    ok(r !== "answered", "the page has no run verb for the agent", r);
  }

  // ======================================================================== opening runs nothing
  if (want("open")) {
    // (a document asking to autorun: only a reactive notebook would; the pane's isn't)
    await call("workspace.create", { path: "/notes/plot.ipynb", content: docFor("/notes/plot.ipynb", [{ code: "x = 1" }, { code: "print('OLD')" }, { type: "markdown", code: "Some *text*" }], { autorun: "always" }), mode: "python" });
    const rec0 = await record(await refOf("/notes/plot.ipynb"));
    ok(rec0?.autorun === "always", "the document says autorun: always", rec0 && Object.keys(rec0));
    // (A10: a code artifact open first, so the pane's width is measured right before and right after the notebook opens)
    await call("workspace.create", { path: "/notes/w.py", content: { text: "w = 1\n" } });
    await artifactTurn("/notes/w.py");
    await until(`document.querySelector('${PANE} .file-path')?.textContent.startsWith("/notes/w.py ")`, 30000);
    const paneBefore = await ev(`document.querySelector('#artifacts').getBoundingClientRect().width`);
    await openNotebook("/notes/plot.ipynb");
    ok(loaded("sagebrush-notebook.js"), "the notebook component is loaded when the notebook opens");
    await sleep(2500);
    const o = await outs();
    ok(workerCount() === 0 && !/OLD/.test(o), "opening runs nothing: no kernel worker, no output", { workers, o });
    ok((await shown()).join("|") === "x = 1|print('OLD')|Some *text*", "the cells are shown as written", await shown());
    ok(await ev(`!!document.querySelector('${PANE} .nb-notice') && /Runs here when you click Run/.test(document.querySelector('${PANE} .nb-notice').textContent)`), "the run notice is shown beside the notebook");
    const paneAfter = await ev(`document.querySelector('#artifacts').getBoundingClientRect().width`);
    ok(paneBefore > 0 && Math.abs(paneAfter - paneBefore) < 1, "opening a notebook leaves the pane width as it was (A10)", { paneBefore, paneAfter });
    ok(await ev(`document.activeElement?.closest('#artifacts') === null`), "the artifact the agent opened didn't take the focus");

    // ---- written by the agent: the label, and when it goes
    const marks = await ev(`[...document.querySelectorAll('${PANE} .nb-agent-mark')].map((m) => [m.textContent, m.id, document.querySelector('[aria-describedby~="' + m.id + '"]') !== null])`);
    ok(marks.length === 3 && marks.every(([t, , d]) => t === "Written by Claude" && d), "each cell the agent wrote says so (Written by Claude), in its accessible description", marks);
    // (BAC-1) the label above the cell, across its gutter and code: the code keeps the cell's width
    const widths = await ev(`(() => { const c = ${cellJs(1)}; return { label: c.querySelector('.nb-agent-mark').getBoundingClientRect().width, code: c.querySelector('textarea').getBoundingClientRect().width, cell: c.getBoundingClientRect().width }; })()`);
    ok(widths.code > 0.6 * widths.cell && widths.label > 0.8 * widths.cell, "a cell with the written-by label keeps its code at the cell's width (the label spans the cell)", widths);
    await typeInto(0, "  # mine");
    const afterEdit = await ev(`[...${cellJs(0)}.querySelectorAll('.nb-agent-mark')].length`);
    ok(afterEdit === 0, "the label goes when the person edits that cell", afterEdit);

    // ---- the first Run: lazy, and it runs the code the cell had at the click (the agent's write meanwhile doesn't)
    const rev0 = (await call("workspace.read", { path: "/notes/plot.ipynb" })).rev;
    const wBefore = workerCount();
    await ev(`${cellJs(1)}.querySelector('.runb').click()`);
    await call("workspace.write", { path: "/notes/plot.ipynb", content: docFor("/notes/plot.ipynb", [{ code: "x = 1" }, { code: "print('NEW')" }, { type: "markdown", code: "Some *text*" }]), base: rev0 }).catch((e) => e);
    await until(`/OLD|NEW/.test([...document.querySelectorAll('${PANE} .cell .out')].map((o) => o.textContent).join())`, 120000);
    const o1 = await outs();
    ok(/OLD/.test(o1) && !/NEW/.test(o1), "the run executes the cell's code at the click, not the agent's write that landed while the kernel started", o1);
    ok(wBefore === 0 && workerCount() === 1, "the kernel worker starts on the first Run, not before", { wBefore, workers });
    ok((await ev(`[...${cellJs(1)}.querySelectorAll('.nb-agent-mark')].length`)) === 0, "the label goes when the cell runs");
    ok(await ev(`document.querySelector('#stop').textContent === 'Stop Claude'`), "the chat's Stop is named after the agent");

    // ---- an incoming change runs nothing
    await sleep(500);
    await write("/notes/plot.ipynb", [{ code: "x = 1" }, { code: "print('AGENT-RAN', x)" }, { type: "markdown", code: "Some *text*" }], { autorun: "always" });
    await until(`[...document.querySelectorAll('${PANE} .cell textarea')].some((t) => t.value.includes('AGENT-RAN'))`, 10000).catch(() => {});
    await sleep(2500);
    const o2 = await outs();
    ok((await shown()).some((v) => v.includes("AGENT-RAN")) && !/AGENT-RAN/.test(o2), "the agent's change is shown, and runs nothing (no applyEdits, no autorun)", { o2, cells: await shown() });
    // ---- a Run runs that cell only. The person runs x = 1 and the agent's cell (it reads x: AGENT-RAN 1), then changes x and runs
    // that cell alone: the agent's cell isn't rerun with it (the reactive notebook's autorun would rerun it, a stale
    // descendant: notebook.js 843; a cell changed and not yet run is never autorun, so this is the case it would run)
    const nA = await ev(`${cellJs(0)}.querySelector('.n').textContent`);
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`${cellJs(0)}.querySelector('.n').textContent !== ${JSON.stringify(nA)}`, 60000);
    await ev(`${cellJs(1)}.querySelector('.runb').click()`);
    await until(`/AGENT-RAN 1/.test(${cellJs(1)}.querySelector('.out').textContent)`, 60000);
    await ev(`(() => { const t = ${cellJs(0)}.querySelector('textarea'); t.focus(); t.select(); })()`);
    await send("Input.insertText", { text: "x = 2" });
    const n0 = await ev(`${cellJs(0)}.querySelector('.n').textContent`);
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`${cellJs(0)}.querySelector('.n').textContent !== ${JSON.stringify(n0)} && /\\[\\d+\\]/.test(${cellJs(0)}.querySelector('.n').textContent)`, 60000);
    await sleep(2500);
    const o3 = await ev(`${cellJs(1)}.querySelector('.out').textContent`);
    const states = await ev(`[...document.querySelectorAll('${PANE} .cell')].map((c) => c.className + ' ' + c.querySelector('.n')?.textContent + ' ' + (c.querySelector('.time')?.textContent ?? ''))`);
    ok(/AGENT-RAN 1/.test(o3) && !/AGENT-RAN 2/.test(o3), "the person's Run runs that cell only: the agent's cell that reads it isn't rerun with it (no autorun)", { o3, states });
  }

  // ======================================================================== saved, with its base; reopened
  // ======================================================================== a message's code blocks, in colour
  // (each fenced block coloured by its fence's language, or a guess without one; the text exactly as written)
  if (want("codecolor")) {
    const blocks = [
      ["python", "def f(x):\n    # square it\n    return x ** 2  # done\nprint(f(3), 'ok')"],
      ["", "x = var('x')\nprint(factor(2^64 - 1))"],
      ["matlab", "% a sine\nx = linspace(0, 3, 200);\nplot(x, sin(x.^2))"],
      ["js", "const n = 42; // the answer\nconsole.log(`n is ${n}`);"],
      ["text", "plain words, if 1 else 2"],
      ["js", "const s = '<img src=x onerror=\"window.__cc=1\">' + \"</code></pre><b>bold</b> & more\";"],
    ];
    const text = "Here:\n\n" + blocks.map(([l, c]) => "```" + l + "\n" + c + "\n```").join("\n\n") + "\n";
    const t = `t${++turnN}`;
    event(t, { type: "turn_started" });
    event(t, { type: "message_revised", message: "mc", revision: 1 });
    event(t, { type: "text_delta", message: "mc", revision: 1, text });
    event(t, { type: "turn_finished", outcome: "completed" });
    await until(`[...document.querySelectorAll('.msg pre.code')].length >= ${blocks.length}`, 15000);
    const got = await ev(`[...document.querySelectorAll('.msg pre.code code')].slice(-${blocks.length}).map((c) => ({ text: c.textContent, spans: [...c.querySelectorAll('span')].map((s) => [s.className, s.textContent]), color: (() => { const s = c.querySelector('.hk, .hb'); return s ? getComputedStyle(s).color : null; })() }))`);
    const has = (i, cls, txt) => got[i]?.spans.some(([c, x]) => c === cls && x === txt);
    ok(got.length === blocks.length && got.every((g, i) => g.text === blocks[i][1]), "a message's code blocks keep their text exactly, coloured or not", got.map((g) => g.text));
    ok(has(0, "hk", "def") && has(0, "hf", "f") && has(0, "hc", "# square it") && has(0, "hs", "'ok'") && has(0, "hb", "print") && has(0, "hn", "2"),
      "a python block: keywords, the name defined, comments, strings, builtins and numbers in colour", got[0]?.spans);
    ok(has(1, "hb", "factor") && has(1, "hs", "'x'"), "a block without a language is guessed (here Sage: factor is one of its builtins)", got[1]?.spans);
    ok(got[2]?.spans.some(([c, x]) => c === "hc" && x.startsWith("% a sine")) && has(2, "hn", "200"), "a matlab block: its % comment and numbers", got[2]?.spans);
    ok(has(3, "hk", "const") && has(3, "hc", "// the answer") && has(3, "hn", "42"), "a js block: keywords, comments and numbers", got[3]?.spans);
    ok(got[4]?.spans.length === 0, "a text block stays plain", got[4]?.spans);
    const inj = await ev(`(() => { const c = [...document.querySelectorAll('.msg pre.code code')].at(-1); return { tags: [...c.querySelectorAll('*')].map((e) => e.tagName), cc: window.__cc ?? null }; })()`);
    ok(inj.tags.every((t) => t === "SPAN") && inj.cc === null, "markup in a code block stays text: no element but the colour spans, nothing run", inj);
    ok(got[0]?.color && got[0].color !== "rgb(36, 35, 31)", "the colours are the page's own (not the text colour)", got[0]?.color);
  }

  // ======================================================================== the way to the files: Files… and the switch
  if (want("filesbtn")) {
    const BIG = `document.getElementById('files-big').click()`, SWITCH = `document.querySelector('nav.side .sb-mode [data-mode="files"]').click()`;
    // (with the agent connected, Files… and the switch open the files in a new tab: this page, its connection and a
    //  running turn stay (leaving would lose the connection, and a page come back by navigating can't take it up again).
    //  window.open stubbed: what it was asked, and a tab given or refused)
    const besideTab = async (click, give) => {
      await ev(`(() => { window.__opened = []; window.open = (...a) => { window.__opened.push(a); return ${give ? "{ opener: 1 }" : "null"}; }; })()`);
      await ev(`localStorage.setItem("sagebrush-files-sidebar", "0")`);
      const tB = `t${++turnN}`;
      event(tB, { type: "turn_started" });
      event(tB, { type: "message_revised", message: "mb", revision: 1 });
      // (this case's own text: an earlier case's turn, still on the page, can't satisfy the wait (#3548's review))
      event(tB, { type: "text_delta", message: "mb", revision: 1, text: `still at it ${tB}` });
      await until(`[...document.querySelectorAll('.turn')].some((d) => d.textContent.includes(${JSON.stringify(`still at it ${tB}`)}))`);
      // (the preconditions, established rather than assumed (flake #3546): Files opens a new tab only while the agent is
      //  connected AND a turn is running (page.ts toFiles), so this page shows a running turn (Stop) and the agent
      //  connected, and the agent's call answers)
      await until(`document.querySelector('#stop')?.hidden === false`, 30000);
      await until(`document.querySelector('#connect')?.textContent === "Connected"`, 30000);
      // (each call bounded, so a socket that closes mid-call can't hang the wait; and if no call answers within the
      //  budget the case fails here rather than clicking an unpaired page)
      let paired = false;
      for (const t0 = Date.now(); !paired && Date.now() - t0 < 15000; ) {
        paired = await Promise.race([call("workspace.list", { folder: "/" }).then(() => true, () => false), sleep(2000).then(() => false)]);
        if (!paired) await sleep(200);
      }
      if (!paired) throw new Error("the agent's calls never answered within 15 s: this page isn't paired, so Files isn't clicked");
      await ev(click);
      await sleep(1000);
      await until(`document.readyState === "complete"`, 30000).catch(() => {}); // (a page that left: read where it is)
      const st = await ev(`({ path: location.pathname, opened: window.__opened, pref: localStorage.getItem("sagebrush-files-sidebar"), toast: document.getElementById('toast')?.hidden === false ? document.getElementById('toast').textContent : null, stop: document.querySelector('#stop')?.hidden === false, connect: document.querySelector('#connect')?.textContent ?? null })`);
      const r = await call("workspace.list", { folder: "/" }).then(() => "answered", (e) => e.message);
      // (a page that left lost its agent (what these rows guard against): paired again, so the rows after it run)
      if (sock) event(tB, { type: "turn_finished", outcome: "completed" });
      if (st.path !== "/agents/") { await pair(); await converse(); }
      return { ...st, r };
    };
    const tabBig = await besideTab(BIG, true);
    ok(tabBig.path === "/agents/" && JSON.stringify(tabBig.opened) === JSON.stringify([["/", "_blank"]]) && tabBig.pref === "1" && tabBig.stop && tabBig.connect === "Connected" && tabBig.r === "answered" && tabBig.toast === null,
      "with the agent connected, Files… opens the files in a new tab: this page stays, the turn still running, the agent still answered", tabBig);
    const tabSwitch = await besideTab(SWITCH, true);
    ok(tabSwitch.path === "/agents/" && JSON.stringify(tabSwitch.opened) === JSON.stringify([["/", "_blank"]]) && tabSwitch.stop && tabSwitch.r === "answered",
      "with the agent connected, the switch's Files opens a new tab the same way", tabSwitch);
    const blocked = await besideTab(BIG, false);
    ok(blocked.path === "/agents/" && blocked.r === "answered" && /blocked the new tab for Files/.test(blocked.toast ?? ""),
      "a new tab the browser refuses: this page stays, connected, and says how to get to the files", blocked);
    await ev(`delete window.open`);
    // (no agent connected (its connection closed): Files leaves this page, as before)
    const unpair = async () => {
      sock.close();
      await until(`document.querySelector('#connect').textContent !== 'Connected'`, 15000);
    };
    // (a text file's edit typed just now (its 700 ms save still pending), then Files… at once: the page leaves only after
    //  the edit is saved; read back through the agent once paired again)
    const quick = async (path, click, word) => {
      await call("workspace.create", { path, content: { text: "old\n" } });
      await artifactTurn(path);
      await until(`document.querySelector('${PANE} .file-path')?.textContent.startsWith(${JSON.stringify(path + " ")})`, 30000);
      await editHere();
      await ev(`(() => { const t = document.querySelector('${PANE} .file-body textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
      await send("Input.insertText", { text: word });
      await ev(`localStorage.setItem("sagebrush-files-sidebar", "0")`);
      await unpair();
      await ev(click);
      await until(`location.pathname === "/" && document.readyState === "complete"`, 30000);
      const pref = await ev(`localStorage.getItem("sagebrush-files-sidebar")`);
      await pair();
      await converse();
      const r = await call("workspace.read", { path });
      return { pref, text: typeof r.content === "string" ? r.content : r.content?.text ?? JSON.stringify(r.content) };
    };
    const big = await quick("/notes/quick.txt", BIG, "NEW-BIG");
    ok(big.text.includes("NEW-BIG") && big.pref === "1", "an edit typed just before Files… is saved before the page leaves, and the files are set to show", big);
    const small = await quick("/notes/quick2.txt", SWITCH, "NEW-SMALL");
    ok(small.text.includes("NEW-SMALL") && small.pref === "1", "the switch's Files leaves the same way: the edit saved, the files set to show", small);
    // (a cell running: Files… asks first, as closing the pane does; Cancel keeps this page, the cell running, nothing set)
    const path = "/notes/slow-files.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "import time\nfor i in range(600):\n    time.sleep(0.05)" }]), mode: "python" });
    await openNotebook(path);
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`/· running/.test([...document.querySelectorAll('#artifacts .tab')].map((t) => t.textContent).join())`, 120000);
    await ev(`localStorage.setItem("sagebrush-files-sidebar", "0")`);
    await unpair();
    await ev(BIG);
    await until(`document.querySelector('#close-running').open`);
    await ev(`document.querySelector('#close-running').close('')`);
    await sleep(500);
    const stayed = await ev(`({ path: location.pathname, pane: document.body.classList.contains('has-artifact'), cls: ${cellJs(0)}?.className ?? null, pref: localStorage.getItem("sagebrush-files-sidebar") })`);
    ok(stayed.path === "/agents/" && stayed.pane && /running|queued/.test(stayed.cls ?? "") && stayed.pref === "0", "with a cell running, Files… asks first; Cancel stays on this page, the cell running, nothing set", stayed);
    await ev(`document.querySelector('#close').click()`);
    await until(`document.querySelector('#close-running').open`);
    await ev(`document.querySelector('#close-running').close('stop')`);
    await until(`!document.body.classList.contains('has-artifact')`, 10000);
    await pair();
    await converse();
  }

  // ======================================================================== another runtime's notebook: said, never run as Python
  if (want("octave")) for (const [mode, name] of [["octave", "MATLAB (GNU Octave)"], ["gnur", "R (GNU R)"], ["cpython", "Python (CPython)"]]) {
    const path = `/notes/${mode}.ipynb`, n = workerCount();
    await call("workspace.create", { path, content: docFor(path, [{ code: "disp(6 * 7)" }, { code: "disp(8)" }]), mode: "matlab" });
    // (an agent can only ask for Sagebrush's own languages: the notebook page saves this one, as here)
    const made = await record(await refOf(path));
    await putRecord({ ...made, mode, cells: made.cells.map((c, i) => ({ ...c, n: 5 + i, outputs: [{ output_type: "stream", name: "stdout", text: `SAVED-${i}\n` }] })) });
    await openNotebook(path);
    await until(`/SAVED-1/.test(${cellJs(1)}?.querySelector('.out')?.textContent ?? '')`, 30000);
    // (a Run, then a Run all: said once, in the pane; the cells and the saved notebook as they were, byte for byte)
    const saved = async () => JSON.stringify([await record(await refOf(path)), (await call("workspace.read", { path })).content]);
    const before = await saved(), shownOuts = await outs();
    const said = () => ev(`[...document.querySelectorAll('${PANE} .nb-refusal')].filter((e) => !e.hidden && e.getBoundingClientRect().height > 0).map((e) => e.textContent)`);
    const why = name + " can't run here, so nothing was run.";
    for (const [how, js] of [["Run", `${cellJs(0)}.querySelector('.runb').click()`], ["Run all", `(__sbTestPaneRunAll(), 1)`]]) {
      await ev(js);
      await until(`/can't run here/.test(document.querySelector('${PANE}').textContent)`, 30000);
      await sleep(1500); // (past the component's save after a change)
      const s = await said(), o = await outs(), all = await ev(`document.querySelector('${PANE}').textContent.split("can't run here").length - 1`);
      ok(s.length === 1 && s[0].startsWith(why) && all === 1 && workerCount() === n, `${how} on a ${name} notebook: the pane says once that it can't run here, and nothing runs it as Python`, { s, all, o });
      ok(o === shownOuts && /SAVED-0[^]*SAVED-1/.test(o) && (await saved()) === before, `${how} on a ${name} notebook: its outputs and the saved notebook are unchanged`, { o, shownOuts });
    }
  }

  // ======================================================================== Open in Sagebrush: the file's own page
  if (want("openlink")) {
    // (its address is the one the File menu opens the notebook at, /?nb=<its id>, and following it, in this tab or in
    // the installed app, opens that notebook in the notebook editor: an address no page answers (/w/<path>) was a 404)
    const path = "/notes/linked.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "print('LINKED-CELL')" }]), mode: "python" });
    await openNotebook(path);
    await until(`!!document.querySelector('${HEAD} a.open-full:not([hidden])')`);
    const ref = await refOf(path), href = await ev(`document.querySelector('${HEAD} a.open-full').getAttribute('href')`);
    ok(href === "/?nb=" + encodeURIComponent(ref), "Open in Sagebrush names the notebook's own page, /?nb=<its id>", { href, ref });
    const status = await ev(`fetch(${JSON.stringify(href)}).then((r) => r.status)`);
    ok(status === 200, "that address answers 200", status);
    await send("Page.navigate", { url: site + href });
    await until(`[...document.querySelectorAll('.sbnb .cell')].some((c) => c.textContent.includes("LINKED-CELL"))`, 30000);
    ok(await ev(`document.querySelectorAll('.sbnb .cell').length === 1`), "following it opens that notebook, and only its one cell, in the notebook editor");
    await pair();
    await converse();
    // (a code file the agent wrote: its link is its own page, /?code=<fid>, and that page shows the file)
    await call("workspace.create", { path: "/notes/linked.py", content: { text: "print('LINKED-CODE')\n" } });
    await artifactTurn("/notes/linked.py");
    await until(`document.querySelector('${PANE} .file-path')?.textContent.startsWith("/notes/linked.py ") && !!document.querySelector('${HEAD} a.open-full:not([hidden])')`, 30000);
    const codeHref = await ev(`document.querySelector('${HEAD} a.open-full').getAttribute('href')`);
    ok(/^\/\?code=[0-9a-f]+$/.test(codeHref), "a code file's Open in Sagebrush names its own page, /?code=<its id>", codeHref);
    await send("Page.navigate", { url: site + codeHref });
    await until(`document.body.innerText.includes("LINKED-CODE")`, 30000);
    ok(true, "following it opens that file on its page");
    await pair();
    await converse();
  }

  if (want("save")) {
    const path = "/notes/save.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "a = 1" }, { code: "print(41 + 1)" }, { code: "b = 2" }]), mode: "python" });
    await openNotebook(path);
    await ev(`${cellJs(1)}.querySelector('.runb').click()`);
    await until(`/42/.test(${cellJs(1)}.querySelector('.out')?.textContent ?? '')`, 120000);
    await typeInto(0, "  # edited");
    ok(await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000), "the person's edit reports a successful save before it is read back");
    const r = await call("workspace.read", { path });
    const c = r.content.json.cells;
    ok(c[0].code === "a = 1  # edited" && JSON.stringify(c[1].outputs ?? []).includes("42"), "the person's edit and the output are saved (read back through Workspace.read)", c);
    // a change made since the pane's revision, which the pane hasn't seen (written beside the page, told to no one)
    const ref = await refOf(path);
    const rec = await record(ref);
    await putRecord({ ...rec, rev: rec.rev + 1, cells: rec.cells.map((x, i) => (i === 2 ? { ...x, code: "b = 2  # theirs" } : x)) });
    await typeInto(0, " again");
    ok(await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000), "the edit after an outside change reports a successful save before reload");
    const after = await record(ref);
    const codes = after.cells.map((x) => x.code);
    ok(codes[0] === "a = 1  # edited again" && codes[2] === "b = 2  # theirs", "a save never goes over a change made since its base: both are kept (the store's compare and swap)", codes);
    // reopen: a fresh load
    await send("Page.reload", { ignoreCache: true });
    await until(`document.querySelectorAll('${PANE} .nb-root .cell').length === 3`, 30000);
    const again = await shown();
    ok(again[0] === "a = 1  # edited again" && again[2] === "b = 2  # theirs" && /42/.test(await outs()), "a fresh load reopens the notebook as saved, its output too", { again, o: await outs() });
    await pair();
    await converse();
  }

  // ======================================================================== an image pasted into the pane's notebook (#1872)
  // (saved in the mounted notebook's own folder, /Attachments/nb-<its ref>, by its identity: renamed after it was
  //  opened, its images still go to its folder, never looked up by path)
  if (want("nbimages")) {
    const path = "/notes/images.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ type: "markdown", code: "Figure:" }, { code: "1 + 1" }]), mode: "python" });
    await openNotebook(path);
    const ref = await refOf(path);
    const paste = () => ev(`(() => {
      const u = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IScHQQxwFgBBAAYZPEVBlgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
      const dt = new DataTransfer(); dt.items.add(new File([u], "p.png", { type: "image/png" }));
      const e = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      ${cellJs(0)}.dispatchEvent(e);
      return e.defaultPrevented;
    })()`);
    const listOf = (r) => call("workspace.list", { folder: `/Attachments/nb-${r}` }).then((x) => x.entries.map((e) => e.path), () => []);
    const took = await paste();
    await until(`(${cellJs(0)}.cell?.ta?.value ?? '').includes('attachment:')`, 10000).catch(() => {});
    const text = await ev(`${cellJs(0)}.cell?.ta?.value ?? ''`);
    const listed = await listOf(ref);
    await until(`!!${cellJs(0)}.querySelector('.mdout img[src^="blob:"]')`, 10000).catch(() => {});
    // (drawn, and decoded: the real 3x2 PNG pasted, not only an element)
    const drawn = await ev(`(() => { const i = ${cellJs(0)}.querySelector('.mdout img[src^="blob:"]'); return i ? i.decode().then(() => i.naturalWidth === 3 && i.naturalHeight === 2, () => false) : false; })()`);
    ok(took && /!\[image\]\(attachment:[0-9a-f]{24}\.png\)/.test(text) && listed.length === 1 && listed[0].startsWith(`/Attachments/nb-${ref}/`) && drawn, "a pasted image in the pane's notebook: saved in that notebook's own folder (by its ref), referred to and drawn", { took, text, listed, drawn });
    // (H1: a notebook the AGENT writes, naming the first notebook's image file: not shown in the pane; and its own
    //  pasted image, in the same cell, is (the control: images do show there), so exactly one image is drawn)
    {
      const spyPath = "/notes/agent-names-other.ipynb";
      const foreign = listed[0];
      await call("workspace.create", { path: spyPath, content: { json: { mode: "python", cells: [{ id: "h1a", type: "markdown", code: "![s](attachment:s.png)", attachments: { "s.png": { "sagebrush/file": foreign } } }] } }, mode: "python" });
      await openNotebook(spyPath);
      await sleep(1000);
      const before = await ev(`${cellJs(0)}.querySelectorAll('.mdout img').length`);
      await paste();
      await until(`(${cellJs(0)}.cell?.ta?.value ?? '').split('attachment:').length > 2`, 10000).catch(() => {});
      await until(`!!${cellJs(0)}.querySelector('.mdout img[src^="blob:"]')`, 10000).catch(() => {});
      await sleep(800);
      const got = await ev(`(() => { const c = ${cellJs(0)}; return { alts: [...c.querySelectorAll('.mdout img')].map((i) => i.alt), att: c.cell?.attachments ?? {} }; })()`);
      // (the pasted image's own file, by the reference the pane wrote: in this notebook's folder, which isn't the foreign one)
      const ownPath = Object.entries(got.att).find(([k]) => k !== "s.png")?.[1]?.["sagebrush/file"] ?? "";
      const ownFolder = ownPath.split("/").slice(0, 3).join("/"), foreignFolder = foreign.split("/").slice(0, 3).join("/");
      const ownListed = ownFolder ? await call("workspace.list", { folder: ownFolder }).then((x) => x.entries.map((e) => e.path), () => []) : [];
      ok(before === 0 && JSON.stringify(got.alts) === JSON.stringify(["image"]) && ownFolder && ownFolder !== foreignFolder && ownListed.includes(ownPath), "H1: an agent-written notebook naming another notebook's image file: that one isn't shown; the notebook's own pasted image, in the same cell and its own folder, is (exactly one drawn)", { before, got, ownPath, foreign });
      await openNotebook(path);
      await until(`!!${cellJs(0)}.querySelector('.mdout img[src^="blob:"]')`, 10000).catch(() => {});
    }
    const blobSrc = await ev(`${cellJs(0)}.querySelector('.mdout img')?.getAttribute('src') ?? ''`);
    // (renamed away, and another notebook made at its old path: the pane keeps the one it mounted, frozen; a paste
    //  then saves nothing, in neither notebook's folder)
    await call("workspace.rename", { from: path, to: "/notes/images-renamed.ipynb" });
    await call("workspace.create", { path, content: docFor(path, [{ type: "markdown", code: "Other" }], undefined, "b"), mode: "python" });
    const ref2 = await refOf(path, "b");
    await until(`/moved or removed/.test(document.querySelector('#artifacts .pane-bar')?.textContent ?? '')`, 10000).catch(() => {});
    await paste();
    await sleep(1000);
    const mine = await listOf(ref), theirs = await listOf(ref2);
    ok(mine.length === 1 && theirs.length === 0, "renamed away and replaced at its path: a paste in the pane saves nothing, in neither notebook's folder", { mine, theirs });
    // (the pane closed: the images it held are let go, their blob: URLs revoked)
    await ev(`(document.querySelector('#artifacts #close').click(), true)`);
    await sleep(1500);
    // (a frozen notebook that couldn't keep its content as a copy offers Close without keeping: taken)
    await ev(`(() => { const b = [...document.querySelectorAll('#artifacts button')].find((x) => x.textContent === 'Close without keeping'); b?.click(); return !!b; })()`);
    await until(`!document.querySelector('#artifacts .nb-artifact')`, 10000).catch(() => {});
    const fetched = await ev(`fetch(${JSON.stringify("")} + ${JSON.stringify(blobSrc)}).then(() => "fetched", () => "revoked")`);
    ok(/^blob:/.test(blobSrc) && fetched === "revoked", "the pane closed: the image's blob: URL is revoked", { blobSrc: blobSrc.slice(0, 5), fetched });
  }

  // ======================================================================== an agent's new notebook runs once by itself
  // (the notebook page's rule, workspace/agent-made.ts: created by this pairing in the chat's running turn, the grant
  //  with May run code and Everything, as here; opened in the pane and run there, its outputs shown and saved)
  if (want("selfrun")) {
    const path = "/notes/selfrun.ipynb";
    const t = `t${++turnN}`;
    event(t, { type: "turn_started" });
    await sleep(300);
    await call("workspace.create", { path, content: docFor(path, [{ code: "print('SELF', 6 * 7)" }]), mode: "python" });
    const ran = await until(`/SELF 42/.test(document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? '')`, 120000);
    ok(ran, "a notebook the agent creates in its turn opens in the pane and runs once by itself", await outs().catch(() => null));
    await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
    await sleep(1500);
    const r = await call("workspace.read", { path });
    ok(JSON.stringify(r.content.json.cells[0].outputs ?? []).includes("SELF 42"), "its output is saved, as after the person's Run all", r.content.json.cells[0]);
    event(t, { type: "turn_finished", outcome: "completed" });
    // (created as the turn's last step: the turn finished at once after the create, and it still runs once by itself)
    const pathE = "/notes/selfrun-end.ipynb";
    const tE = `t${++turnN}`;
    event(tE, { type: "turn_started" });
    await sleep(300);
    await call("workspace.create", { path: pathE, content: docFor(pathE, [{ code: "print('LAST', 6 * 8)" }]), mode: "python" });
    event(tE, { type: "turn_finished", outcome: "completed" });
    const ranE = await until(`/LAST 48/.test(document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? '')`, 120000).catch(() => false);
    await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
    await sleep(1500);
    const rE = await call("workspace.read", { path: pathE });
    const runsE = (await ev(`document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? ''`)).match(/LAST 48/g)?.length ?? 0;
    ok(ranE && runsE === 1 && JSON.stringify(rE.content.json.cells[0].outputs ?? []).includes("LAST 48"), "a notebook created as the turn's last step (the turn finished at once): it still runs once by itself, and its output is saved", { runsE, cell: rE.content.json.cells[0] });
    // (created with no turn running: no pane opens it, so nothing runs it)
    const path2 = "/notes/selfrun2.ipynb";
    await call("workspace.create", { path: path2, content: docFor(path2, [{ code: "print('NOT', 1)" }]), mode: "python" });
    await sleep(3000);
    const r2 = await call("workspace.read", { path: path2 });
    ok(!JSON.stringify(r2.content.json.cells[0].outputs ?? []).includes("NOT 1"), "a notebook created with no turn running isn't run", r2.content.json.cells[0]);
    // (created while the person is in another artifact: the pane stays there (BA12-1), so it isn't shown, nor run)
    const t3 = `t${++turnN}`;
    event(t3, { type: "turn_started" });
    const draft = "/notes/selfrun-draft.txt";
    await call("workspace.create", { path: draft, content: { text: "mine" } });
    await artifactTurn(draft, { finish: false, turn: t3 });
    await editHere();
    // (the person in it: they type in its text; found and focused in one step, retried, as the pane may render it
    //  again between a look and a focus)
    await until(`(() => { const t = document.querySelector('${PANE} textarea'); t?.focus(); return !!t && document.activeElement === t; })()`);
    await send("Input.insertText", { text: " typed" });
    const path3 = "/notes/selfrun3.ipynb";
    await call("workspace.create", { path: path3, content: docFor(path3, [{ code: "print('AWAY', 3)" }]), mode: "python" });
    await sleep(3000);
    const r3 = await call("workspace.read", { path: path3 });
    const stays = await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`);
    ok(stays === draft && !JSON.stringify(r3.content.json.cells[0].outputs ?? []).includes("AWAY 3"), "a notebook created while the person is in another artifact (they typed in it): the pane stays there, and it isn't run", { stays, cell: r3.content.json.cells[0] });
    event(t3, { type: "turn_finished", outcome: "completed" });
  }

  // ======================================================================== an agent's run_notebook in the pane
  // (run-verbs.ts's inPage here, as on the notebook page: the notebook opened in its chat's pane (or behind the artifact
  //  the person is in), run there cell by cell, its outputs shown and saved with it. PR1 a notebook the agent only reads
  //  and runs: opened, run, saved; PR2 written then run in one turn: the run is of what it wrote; PR3 behind the artifact
  //  the person typed in: the pane stays there, the run is saved, its tab says it changed; PR4 no turn running: today's
  //  run (nothing opened, not saved); PR5 the pane closed while the run waits: the run ends, stopped; PR6-PR9 the call's
  //  chat and turn (run.context): none, an ended turn's, a background chat's, the chat left meanwhile; PR10 the turn ended
  //  meanwhile: never this pane; PR9 a switch while the pane mounts: today's run; PR9b one after it read the notebook,
  //  PR12 the turn ending and PR13 the pane closed while it mounts: stopped)
  if (want("panerun")) {
    await freshPage();
    const P1 = "/notes/pr-given.ipynb";
    await call("workspace.create", { path: P1, content: docFor(P1, [{ code: "print('PR', 6 * 7)" }]), mode: "python" });
    const t1 = `t${++turnN}`;
    event(t1, { type: "turn_started" });
    await sleep(300);
    const r1 = await runIn(P1, t1);
    await sleep(500);
    const shown1 = await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`);
    const pane1 = await until(`/PR 42/.test(document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? '')`, 30000).catch(() => false);
    const f1 = await call("workspace.read", { path: P1 });
    ok(r1?.ended === "done" && r1.saved === "saved" && r1.cells?.[0]?.out === "PR 42\n" && shown1 === P1 && pane1 && JSON.stringify(f1.content.json.cells[0].outputs ?? []).includes("PR 42"),
      "PR1: run_notebook of a notebook the agent only reads: opened in the pane, run there, its output shown and saved with it", { r1, shown1, pane1 });
    // (PR2: a cell the agent writes, then its run in the same turn: the run is of what it wrote)
    await write(P1, [{ code: "print('PR', 6 * 7)" }, { code: "print('NEW', 2 + 3)" }]);
    const r2 = await runIn(P1, t1);
    const f2 = await call("workspace.read", { path: P1 });
    const pane2 = await until(`/NEW 5/.test(document.querySelector('${PANE} .nb-root')?.textContent ?? '')`, 30000).catch(() => false);
    ok(r2?.saved === "saved" && r2.cells?.[1]?.out === "NEW 5\n" && pane2 && JSON.stringify(f2.content.json.cells[1]?.outputs ?? []).includes("NEW 5"),
      "PR2: a cell the agent wrote, then its run in the same turn: the run is of what it wrote, shown and saved", { r2, pane2 });
    // (PR3: the person in another artifact, typing: the run goes on behind it)
    const draft = "/notes/pr-draft.txt";
    await call("workspace.create", { path: draft, content: { text: "mine" } });
    await artifactTurn(draft, { finish: false, turn: t1 });
    const drafted = await until(`document.querySelector('#artifacts .tab.on')?.dataset.tab === ${JSON.stringify(draft)}`, 15000).then(editHere).then(() => true, () => false);
    ok(drafted, "(PR3: the agent's draft shown in the pane)", await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`));
    await ev(`(document.querySelector('${PANE} textarea')?.focus(), true)`);
    await send("Input.insertText", { text: " typed" });
    const P3 = "/notes/pr-behind.ipynb";
    await call("workspace.create", { path: P3, content: docFor(P3, [{ code: "print('BEHIND', 7)" }]), mode: "python" });
    await sleep(500);
    const r3 = await runIn(P3, t1);
    const f3 = await call("workspace.read", { path: P3 });
    const pr3 = { stays: await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`), mark: await ev(`!!document.querySelector('#artifacts .tab[data-tab="${P3}"] .tab-changed')`), typed: await ev(`document.querySelector('${PANE} textarea')?.value ?? null`) };
    ok(r3?.saved === "saved" && r3.cells?.[0]?.out === "BEHIND 7\n" && JSON.stringify(f3.content.json.cells[0].outputs ?? []).includes("BEHIND 7") && pr3.stays === draft && pr3.mark && /typed/.test(pr3.typed ?? ""),
      "PR3: with the person in another artifact, the run goes on behind it: saved, the pane stays where they are, its tab says it changed", { r3, pr3 });
    event(t1, { type: "turn_finished", outcome: "completed" });
    // (PR4: no turn running: today's run, in the sandbox, nothing opened, not saved)
    await freshPage();
    const P4 = "/notes/pr-noturn.ipynb";
    await call("workspace.create", { path: P4, content: docFor(P4, [{ code: "print('NT', 1)" }]), mode: "python" });
    const r4 = await runIn(P4, "t-none");
    const f4 = await call("workspace.read", { path: P4 });
    const tab4 = await ev(`!!document.querySelector('#artifacts .tab[data-tab="${P4}"]')`);
    ok(r4?.ended === "done" && r4.saved === "not saved: main" && r4.cells?.[0]?.out === "NT 1\n" && !tab4 && !JSON.stringify(f4.content.json.cells[0].outputs ?? []).includes("NT 1"),
      "PR4: with no turn running, run_notebook is today's run: its result, nothing opened, nothing saved", { r4, tab4 });
    // (PR5: the run held before its cells run; its tab closed meanwhile: the run ends, stopped, nothing saved)
    // (made before the turn: a notebook the agent creates in its turn runs once by itself, which would save it)
    const P5 = "/notes/pr-closed.ipynb";
    await call("workspace.create", { path: P5, content: docFor(P5, [{ code: "print('CLOSED', 5)" }]), mode: "python" });
    const t5 = `t${++turnN}`;
    event(t5, { type: "turn_started" });
    await sleep(300);
    await ev(`(window.__runHold = (st) => st === "page" ? new Promise((r) => { window.__held = true; window.__rel = r; }) : undefined, true)`);
    const p5 = runIn(P5, t5);
    const held = await until(`window.__held === true`, 30000).catch(() => false);
    await ev(`document.querySelector('#close').click()`);
    const closed5 = await until(`!document.body.classList.contains('has-artifact')`, 10000).catch(() => false);
    await ev(`(window.__rel?.(), window.__runHold = () => undefined, true)`);
    const r5 = await p5;
    const f5 = await call("workspace.read", { path: P5 });
    ok(held && closed5 && r5?.ended === "stopped" && !JSON.stringify(f5.content.json.cells[0].outputs ?? []).includes("CLOSED 5"), "PR5: the pane closed while the run waits: the run ends, stopped, nothing saved", { held, closed5, r5 });
    event(t5, { type: "turn_finished", outcome: "completed" });
    // (PR-SELF: a notebook the agent creates in its turn runs once by itself in the pane; the agent's own run of it,
    //  asked at once while that run still holds the cell, runs it and answers with what it ran: done, its output,
    //  saved; never the cell "skipped" and the run "error", which the agent reads as its run not allowed)
    {
      const PS = "/notes/pr-self.ipynb";
      const tS = `t${++turnN}`;
      event(tS, { type: "turn_started" });
      await sleep(300);
      await call("workspace.create", { path: PS, content: docFor(PS, [{ code: "import time\ntime.sleep(1.5)\nprint('SELF', 7)" }]), mode: "python" });
      const rS = await runIn(PS, tS);
      await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
      const fS = await call("workspace.read", { path: PS });
      ok(rS?.ended === "done" && rS.cells?.[0]?.status === "ok" && rS.cells?.[0]?.out === "SELF 7\n" && JSON.stringify(fS.content.json.cells[0].outputs ?? []).includes("SELF 7"),
        "PR-SELF: the agent's run of a notebook it just created, while its run once by itself still holds the cell: done, its output, saved (not stopped)", { rS });
      event(tS, { type: "turn_finished", outcome: "completed" });
    }
    // (PR-SELF-STOP: the agent's run stopped (run_stop) while it still waits for the run once by itself: its cell never
    //  starts after the call ended, and the run it waited for isn't interrupted: the cell ran exactly once, to its end)
    {
      const PT = "/notes/pr-self-stop.ipynb";
      const tT = `t${++turnN}`;
      event(tT, { type: "turn_started" });
      await sleep(300);
      await call("workspace.create", { path: PT, content: docFor(PT, [{ code: "try:\n    n += 1\nexcept NameError:\n    n = 1\nimport time\ntime.sleep(3)\nprint('RUNS', n)" }]), mode: "python" });
      const pT = runIn(PT, tT);
      const waiting = await until(`/running|queued/.test(document.querySelector('${PANE} .nb-root .cell')?.className ?? '')`, 60000).catch(() => false);
      await sleep(500);
      const st = await call("workspace.run_stop", {});
      const rT = await pT;
      // (until the cell is idle and stays so: a late run would start only as the run it waited for ends)
      for (let quiet = 0, t0 = Date.now(); quiet < 4000 && Date.now() - t0 < 30000; ) { await sleep(250); quiet = /running|queued/.test(await ev(`document.querySelector('${PANE} .nb-root .cell')?.className ?? ''`)) ? 0 : quiet + 250; }
      await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
      const outT = await ev(`document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? ''`);
      const fileT = JSON.stringify((await call("workspace.read", { path: PT })).content.json.cells[0].outputs ?? []);
      ok(waiting && st?.stopped === true && rT?.ended === "stopped" && /RUNS 1/.test(outT) && !/RUNS 2|Interrupt/.test(outT) && /RUNS 1/.test(fileT) && !/RUNS 2/.test(fileT),
        "PR-SELF-STOP: the agent's run stopped while it waits for the run once by itself: it never starts the cell after, and doesn't interrupt that run (the cell ran once, to its end)", { waiting, st, rT, outT, fileT });
      event(tT, { type: "turn_finished", outcome: "completed" });
      // (the same with the call's own deadline (timeout_s 1) ending it while it waits)
      const PU = "/notes/pr-self-timeout.ipynb";
      const tU = `t${++turnN}`;
      event(tU, { type: "turn_started" });
      await sleep(300);
      await call("workspace.create", { path: PU, content: docFor(PU, [{ code: "try:\n    m += 1\nexcept NameError:\n    m = 1\nimport time\ntime.sleep(3)\nprint('TRIES', m)" }]), mode: "python" });
      await until(`/running|queued/.test(document.querySelector('${PANE} .nb-root .cell')?.className ?? '')`, 60000).catch(() => false);
      const rU = await call("workspace.run_notebook", { path: PU, timeout_s: 1, conversation: conv, turn_id: tU }).catch((e) => ({ error: e.message }));
      // (until the cell is idle and stays so: a late run would start only as the run it waited for ends)
      for (let quiet = 0, t0 = Date.now(); quiet < 4000 && Date.now() - t0 < 30000; ) { await sleep(250); quiet = /running|queued/.test(await ev(`document.querySelector('${PANE} .nb-root .cell')?.className ?? ''`)) ? 0 : quiet + 250; }
      await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
      const outU = await ev(`document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? ''`);
      const fileU = JSON.stringify((await call("workspace.read", { path: PU })).content.json.cells[0].outputs ?? []);
      ok(rU?.ended !== "done" && /TRIES 1/.test(outU) && !/TRIES 2|Interrupt/.test(outU) && /TRIES 1/.test(fileU) && !/TRIES 2/.test(fileU),
        "PR-SELF-STOP: the same when the call's deadline ends it while it waits: no late run of the cell, and the run it waited for not interrupted", { rU, outU, fileU });
      event(tU, { type: "turn_finished", outcome: "completed" });
    }
    // (PR-LATE: the cell busy with the person's own Run; the agent's call on it ends while it waits, by its deadline
    //  (timeout_s 1) or by run_stop: it answers at once, and never runs the cell afterwards. The cell counts its runs in
    //  the kernel, so the person's run says 1 and a late one would say 2, shown or saved. The ended call's last stage
    //  (deliver) held 2.5 s: the person's run ends inside it, the moment a wait that only the call's close ended would
    //  start the cell)
    for (const how of ["timeout", "run_stop"]) {
      const PX = `/notes/pr-late-${how}.ipynb`, word = `LATE-AFTER-${how.toUpperCase()}`;
      await call("workspace.create", { path: PX, content: docFor(PX, [{ code: `try:\n    k += 1\nexcept NameError:\n    k = 1\nimport time\ntime.sleep(2)\nprint('${word}', k)` }]), mode: "python" });
      const tx = `t${++turnN}`;
      event(tx, { type: "turn_started" });
      await sleep(200);
      await openNotebook(PX, { turn: tx, finish: false });
      await ev(`document.querySelector('${PANE} .cell .runb').click()`);
      const busy = await until(`!!document.querySelector('${PANE} .cell.running, ${PANE} .cell.queued')`).catch(() => false);
      await ev(`(window.__runHold = (st) => st === "deliver" ? new Promise((r) => setTimeout(r, 2500)) : undefined, true)`);
      const t0 = Date.now();
      const px = call("workspace.run_notebook", { path: PX, timeout_s: how === "timeout" ? 1 : 120, conversation: conv, turn_id: tx });
      if (how === "run_stop") { await sleep(500); await call("workspace.run_stop", {}); }
      const result = await px.catch((e) => ({ error: e.message }));
      const returned = Date.now() - t0;
      await ev(`(window.__runHold = () => undefined, true)`);
      await sleep(5500);
      await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
      const f = await call("workspace.read", { path: PX });
      const saved = JSON.stringify(f.content.json.cells[0].outputs ?? []), shown = await ev(`document.querySelector('${PANE} .cell .out')?.textContent ?? ''`);
      const late = saved.includes(`${word} 2`) || shown.includes(`${word} 2`);
      ok(busy && result?.ended === (how === "timeout" ? "timeout" : "stopped") && returned < 4500 && shown.includes(`${word} 1`) && !late,
        `PR-LATE: an agent's call waiting on the person's busy cell, ended by ${how === "timeout" ? "its deadline" : "run_stop"}: it answers (its last stage held 2.5 s) and never runs or saves the cell afterwards`, { how, busy, result, returned, late, shown, saved: saved.slice(0, 200) });
      event(tx, { type: "turn_finished", outcome: "completed" });
    }
    // (the call's chat and turn (run.context): the pane runs only for the shown chat's running turn that made the call;
    //  anything else is today's run, nothing opened, nothing saved)
    const today = (r, f, out) => r?.ended === "done" && r.saved === "not saved: main" && r.cells?.[0]?.out === out && !JSON.stringify(f.content.json.cells[0].outputs ?? []).includes(out.trim());
    const tabOf = (p) => ev(`!!document.querySelector('#artifacts .tab[data-tab="${p}"]')`);
    // (PR6: a call that doesn't say its chat and turn (an agent without run.context), its chat's turn running)
    const P6 = "/notes/pr-nocontext.ipynb";
    await call("workspace.create", { path: P6, content: docFor(P6, [{ code: "print('NC', 6)" }]), mode: "python" });
    const t6 = `t${++turnN}`;
    event(t6, { type: "turn_started" });
    await sleep(300);
    const r6 = await call("workspace.run_notebook", { path: P6, timeout_s: 120 });
    const f6 = await call("workspace.read", { path: P6 }), tab6 = await tabOf(P6);
    ok(today(r6, f6, "NC 6\n") && !tab6, "PR6: a run that doesn't say its chat and turn is today's run: nothing opened, nothing saved", { r6, tab6 });
    // (PR7: same chat, a call from its turn that has ended, landing after the next turn started)
    event(t6, { type: "turn_finished", outcome: "completed" });
    const t7 = `t${++turnN}`;
    event(t7, { type: "turn_started" });
    await sleep(300);
    const r7 = await runIn(P6, t6);
    const f7 = await call("workspace.read", { path: P6 }), tab7 = await tabOf(P6);
    ok(today(r7, f7, "NC 6\n") && !tab7, "PR7: a call from the chat's earlier turn, after its next turn started: today's run, nothing opened, nothing saved", { r7, tab7 });
    // (PR8: two chats each with a turn running; a call from the one in the background, the other shown)
    const back = conv, tb = t7;
    await converse();
    const front = conv, P8 = "/notes/pr-background.ipynb";
    await call("workspace.create", { path: P8, content: docFor(P8, [{ code: "print('BG', 8)" }]), mode: "python" });
    // (made before the turn, as PR5's: a notebook the agent creates in its turn runs once by itself)
    const P9 = "/notes/pr-switched.ipynb";
    await call("workspace.create", { path: P9, content: docFor(P9, [{ code: "print('SW', 9)" }]), mode: "python" });
    const P9b = "/notes/pr-switched-late.ipynb", P12 = "/notes/pr-turnended-mount.ipynb";
    await call("workspace.create", { path: P9b, content: docFor(P9b, [{ code: "print('SB', 9)" }]), mode: "python" });
    await call("workspace.create", { path: P12, content: docFor(P12, [{ code: "print('TM', 12)" }]), mode: "python" });
    const P14 = "/notes/pr-held-close.ipynb", P15 = "/notes/pr-held-switch.ipynb";
    await call("workspace.create", { path: P14, content: docFor(P14, [{ code: "print('HS', 14)" }]), mode: "python" });
    await call("workspace.create", { path: P15, content: docFor(P15, [{ code: "print('HS', 15)" }]), mode: "python" });
    const P13 = "/notes/pr-closed-mount.ipynb";
    await call("workspace.create", { path: P13, content: docFor(P13, [{ code: "print('CM', 13)" }]), mode: "python" });
    const P10 = "/notes/pr-turnended.ipynb";
    await call("workspace.create", { path: P10, content: docFor(P10, [{ code: "print('TE', 10)" }]), mode: "python" });
    const t8 = `t${++turnN}`;
    event(t8, { type: "turn_started" });
    await sleep(300);
    const r8 = await runIn(P8, tb, back);
    const f8 = await call("workspace.read", { path: P8 }), tab8 = await tabOf(P8);
    const shown8 = await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`);
    ok(back !== front && today(r8, f8, "BG 8\n") && !tab8 && shown8 !== P8,
      "PR8: two chats with turns running, a call from the one in the background: nothing opened, run or saved in the shown chat's pane (today's run)", { r8, tab8, shown8 });
    // (and a call that pairs the background chat with the shown chat's turn: the pair, not either alone)
    const r8b = await runIn(P8, t8, back);
    const f8b = await call("workspace.read", { path: P8 }), tab8b = await tabOf(P8);
    ok(today(r8b, f8b, "BG 8\n") && !tab8b, "PR8: a call that names the background chat with the shown chat's turn: today's run, nothing opened or saved", { r8b, tab8b });
    // (PR10: the run held; its turn ends meanwhile, the chat still shown: the run ends, stopped, nothing saved)
    await ev(`(window.__held = false, window.__runHold = (st) => st === "page" ? new Promise((r) => { window.__held = true; window.__rel = r; }) : undefined, true)`);
    const p10 = runIn(P10, t8);
    const held10 = await until(`window.__held === true`, 30000).catch(() => false);
    event(t8, { type: "turn_finished", outcome: "completed" });
    await sleep(300);
    await ev(`(window.__rel?.(), window.__runHold = () => undefined, true)`);
    const r10 = await p10;
    const f10 = await call("workspace.read", { path: P10 });
    ok(held10 && r10?.ended === "stopped" && !JSON.stringify(f10.content.json.cells[0].outputs ?? []).includes("TE 10"), "PR10: the turn ends while its run waits, the chat still shown: the run ends, stopped, nothing saved", { held10, r10 });
    const t9 = `t${++turnN}`;
    event(t9, { type: "turn_started" });
    await sleep(300);
    // (a hold at `stage`: "mount", before the pane's notebook is read; "page", after it is read, before any cell)
    const holdAt = (stage) => ev(`(window.__held = false, window.__runHold = (st) => st === ${JSON.stringify(stage)} ? new Promise((r) => { window.__held = true; window.__rel = r; }) : undefined, true)`);
    const release = () => ev(`(window.__rel?.(), window.__runHold = () => undefined, true)`);
    const unsaved = (f, out) => !JSON.stringify(f.content.json.cells[0].outputs ?? []).includes(out);
    // (PR12: held while the pane mounts; the turn ends meanwhile, the chat still shown: the run ends, stopped, nothing run)
    await holdAt("mount");
    const p12 = runIn(P12, t9);
    const held12 = await until(`window.__held === true`, 30000).catch(() => false);
    event(t9, { type: "turn_finished", outcome: "completed" });
    await sleep(300);
    await release();
    const r12 = await p12;
    const f12 = await call("workspace.read", { path: P12 });
    ok(held12 && r12?.ended === "stopped" && !r12.cells && unsaved(f12, "TM 12"), "PR12: the turn ends while the pane mounts the notebook: the run ends, stopped, nothing run or saved", { held12, r12 });
    // (PR9: held while the pane mounts; the person switches to another chat meanwhile, the turn still running: today's
    //  run, its result returned, nothing saved)
    const t9b = `t${++turnN}`;
    event(t9b, { type: "turn_started" });
    await sleep(300);
    // (PR13: held while the pane mounts; the person closes the pane, the chat still shown: the run ends, stopped)
    await holdAt("mount");
    const p13 = runIn(P13, t9b);
    const held13 = await until(`window.__held === true`, 30000).catch(() => false);
    await until(`document.body.classList.contains('has-artifact')`, 10000).catch(() => false);
    await ev(`document.querySelector('#close').click()`);
    const closed13 = await until(`!document.body.classList.contains('has-artifact')`, 10000).catch(() => false);
    await release();
    const r13 = await p13;
    const f13 = await call("workspace.read", { path: P13 });
    ok(held13 && closed13 && r13?.ended === "stopped" && unsaved(f13, "CM 13"), "PR13: the pane closed while it mounts the notebook, the chat still shown: the run ends, stopped, nothing run or saved", { held13, closed13, r13 });
    // (PR14, PR15: held while the pane mounts; the person types in it and another tab holds the workspace, so the pane's
    //  save waits; then they close the pane (PR14: stopped) or switch chats (PR15: today's run). Either answers at once,
    //  not when the other tab lets go (4 s after the click here))
    const heldSave = async (P, turn, act) => {
      await holdAt("mount");
      const pr = runIn(P, turn);
      const held = await until(`window.__held === true`, 30000).catch(() => false);
      const shown = await until(`document.querySelector('#artifacts .tab.on')?.dataset.tab === ${JSON.stringify(P)} && !!document.querySelector('${PANE} .nb-root .cell textarea')`, 30000).catch(() => false);
      await until(`(() => { const t = document.querySelector('${PANE} .nb-root .cell textarea'); t?.focus(); return !!t && document.activeElement === t; })()`, 10000).catch(() => false);
      await send("Input.insertText", { text: "  # mine" });
      await lockWorkspace();
      await release();
      // (today's run's stages, timed: when it began (its snapshot), apart from how long it then waits on the hold)
      await ev(`(window.__stages = [], window.__runHold = (st) => void window.__stages.push([st, Date.now()]), 1)`);
      await sleep(800);
      const t0 = Date.now();
      await ev(`(window.__clickAt = Date.now(), 1)`);
      await ev(act);
      await ev(`(setTimeout(() => window.__release?.(), 4000), 1)`);
      const r = await pr;
      const ms = Date.now() - t0;
      const began = await ev(`(() => { const s = window.__stages.find(([st]) => st === "snapshot"); return s ? s[1] - window.__clickAt : null; })()`);
      await ev(`(window.__runHold = () => undefined, 1)`);
      await sleep(4500);
      return { held, shown, r, ms, began };
    };
    const r14 = await heldSave(P14, t9b, `document.querySelector('#close').click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => false);
    ok(r14.held && r14.shown && r14.r?.ended === "stopped" && r14.ms < 3500 && r14.began === null, "PR14: the pane closed while its save waits on another tab's hold, the run still mounting: stopped at once, not when the hold ends", r14);
    await holdAt("mount");
    const p9 = runIn(P9, t9b);
    const held9 = await until(`window.__held === true`, 30000).catch(() => false);
    await ev(`document.querySelector('#new').click()`);
    const left9 = await until(`!!document.querySelector('[data-try]')?.offsetParent`, 15000).catch(() => false);
    await release();
    const r9 = await p9;
    const f9 = await call("workspace.read", { path: P9 });
    ok(held9 && left9 && today(r9, f9, "SW 9\n"), "PR9: the person switches chats while the pane mounts the notebook: today's run, its result, nothing saved (not stopped)", { held9, left9, r9 });
    event(t9b, { type: "turn_finished", outcome: "completed" }, front);
    // (PR9b: held after the pane read the notebook, before any cell; the person switches chats meanwhile: stopped)
    await converse();
    const t9c = `t${++turnN}`;
    event(t9c, { type: "turn_started" });
    await sleep(300);
    await holdAt("page");
    const p9b = runIn(P9b, t9c);
    const held9b = await until(`window.__held === true`, 30000).catch(() => false);
    await ev(`document.querySelector('#new').click()`);
    const left9b = await until(`!!document.querySelector('[data-try]')?.offsetParent`, 15000).catch(() => false);
    await release();
    const r9b = await p9b;
    const f9b = await call("workspace.read", { path: P9b });
    ok(held9b && left9b && r9b?.ended === "stopped" && unsaved(f9b, "SB 9"), "PR9b: the person switches chats after the pane read the notebook, before any cell: the run ends, stopped, nothing saved", { held9b, left9b, r9b });
    const c9 = conv;
    // (PR15: in a chat of its own, with its own turn)
    await converse();
    const t15 = `t${++turnN}`;
    event(t15, { type: "turn_started" });
    await sleep(300);
    const r15 = await heldSave(P15, t15, `document.querySelector('#new').click()`);
    const f15 = await call("workspace.read", { path: P15 });
    ok(r15.held && r15.shown && r15.r?.ended === "done" && r15.r.saved === "not saved: main" && r15.r.cells?.[0]?.out === "HS 15\n" && r15.began !== null && r15.began < 3500 && unsaved(f15, "HS 15"), "PR15: the person switches chats while the pane's save waits on another tab's hold, the run still mounting: today's run begins at once, not when the hold ends", { ...r15, f15: f15.content.json.cells[0] });
    event(t15, { type: "turn_finished", outcome: "completed" }, conv);
    // (PR11: a notebook that asks to autorun (a reactive notebook's setting): the pane's isn't reactive, so the run is
    //  plain, each code cell once, in order, its own result; an error ends it, the cells after it not run, nothing rerun)
    await converse();
    const P11 = "/notes/pr-reactive.ipynb";
    await call("workspace.create", { path: P11, content: docFor(P11, [{ code: "x = 1\nprint('X', x)" }, { code: "raise ValueError('R11')" }, { code: "print('AFTER', x)" }], { autorun: "always" }), mode: "python" });
    const t11 = `t${++turnN}`;
    event(t11, { type: "turn_started" });
    await sleep(300);
    const r11 = await runIn(P11, t11);
    const f11 = await call("workspace.read", { path: P11 });
    const st11 = (r11?.cells ?? []).map((c) => c.status), n11 = f11.content.json.cells.map((c) => c.n ?? null);
    ok(r11?.ended === "error" && st11.join() === "ok,error,skipped" && r11.cells[0].out === "X 1\n" && /R11/.test(r11.cells[1].out ?? "") && !JSON.stringify(f11.content.json.cells[2].outputs ?? []).includes("AFTER") && String(n11[0]) === "1",
      "PR11: a notebook that asks to autorun runs plain in the pane: each cell once, in order, the error ends it, nothing after it run or rerun", { r11, n11 });
    event(t11, { type: "turn_finished", outcome: "completed" });
    event(t9c, { type: "turn_finished", outcome: "completed" }, c9);
    event(tb, { type: "turn_finished", outcome: "completed" }, back);
  }

  // ======================================================================== …and in the next UI, its chat left meanwhile
  // (a notebook whose interpreter runs goes on behind another chat (page/pane.ts goesOn), so an agent's run in it does too)
  if (want("runbehind")) {
    const ask = async (text) => {
      notes.length = 0;
      await ev(`(() => { const e = document.querySelector("#editor textarea"); e.focus(); e.value = ${JSON.stringify(text)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await sleep(100);
      await ev(`document.querySelector("#send").click()`);
      await untilNote("chat.message");
      conv = notes.find((m) => m.method === "chat.message").params.conversation;
    };
    const untilNote = async (m) => { for (const t = Date.now(); !notes.some((x) => x.method === m) && Date.now() - t < 10000; ) await sleep(50); };
    await ev(`(localStorage.setItem("sb-ui", "next"), document.querySelector("#new")?.click(), true)`);
    await sleep(700);
    await pair();
    await ask("run it");
    const t = `t${++turnN}`, path = "/notes/run-behind.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "import time\nprint('on')\ntime.sleep(4)\nprint('BEHIND', 6 * 7)" }]), mode: "python" });
    event(t, { type: "turn_started" });
    await sleep(300);
    const p = runIn(path, t);
    const began = await until(`/^on/.test(document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? '')`, 60000).then(() => true, () => false);
    await ev(`document.querySelector("#new").click()`);
    const left = await until(`!document.body.classList.contains("has-artifact")`, 3000).then(() => true, () => false);
    const r = await p, f = await call("workspace.read", { path });
    ok(began && left && r?.ended === "done" && r.saved === "saved" && /BEHIND 42/.test(r.cells?.[0]?.out ?? "") && JSON.stringify(f.content.json.cells[0].outputs ?? []).includes("BEHIND 42"),
      "the next UI: the person goes to another chat while the agent's run is at a cell: it runs on to its end, its output saved", { began, left, r });
    event(t, { type: "turn_finished", outcome: "completed" });
    await ev(`(localStorage.removeItem("sb-ui"), true)`);
    await freshPage();
  }

  // ======================================================================== a forged `here`: remote pictures wait for a click
  if (want("here")) {
    const path = "/notes/pics.ipynb";
    const pic = `http://127.0.0.1:${daemon.port}/pic.png`;
    await call("workspace.create", { path, content: docFor(path, [{ type: "markdown", code: `![a picture](${pic})` }]), mode: "python" });
    const ref = await refOf(path);
    await putRecord({ ...(await record(ref)), here: true });
    ok((await record(ref)).here === true, "the document claims here: true (forged)");
    picHits = 0;
    await openNotebook(path);
    await sleep(2500);
    ok(picHits === 0 && !requested.includes(pic), "opening it fetches no remote picture: the pane's notebook loads them only on a click", { picHits });
  }

  // ======================================================================== Escape inside the notebook is the notebook's
  if (want("escape")) {
    const path = "/notes/esc.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "1 + 1" }]), mode: "python" });
    // (a turn running, as the person's message started it, that opens the notebook: Escape outside the pane would
    // interrupt it)
    notes.length = 0;
    await ev(`document.querySelector('#new').click()`);
    await until(`!!document.querySelector('[data-try]')?.offsetParent`);
    await ev(`document.querySelector('[data-try]').click()`);
    const t0 = Date.now();
    while (!notes.some((m) => m.method === "chat.message") && Date.now() - t0 < 5000) await sleep(50);
    conv = notes.find((m) => m.method === "chat.message").params.conversation;
    const t = `t${++turnN}`;
    event(t, { type: "turn_started" });
    await openNotebook(path, { finish: false, turn: t });
    await ev(`document.querySelector('#full').click()`);
    await until(`document.querySelector('#stop') && !document.querySelector('#stop').hidden`);
    notes.length = 0;
    await ev(`${cellJs(0)}.querySelector('textarea').focus()`);
    await key("Escape");
    await sleep(400);
    ok((await ev(`document.body.classList.contains('fullscreen')`)) && !notes.some((m) => m.method === "chat.interrupt"), "Escape in a cell neither leaves full screen nor interrupts the agent", notes.map((m) => m.method));
    // (BAC-5) the notebook's shortcuts dialog (h in command mode), on the document body: its Escape is its own
    await ev(`${cellJs(0)}.querySelector('textarea').focus()`);
    await key("Escape");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "h", code: "KeyH", text: "h", windowsVirtualKeyCode: 72 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "h", code: "KeyH", windowsVirtualKeyCode: 72 });
    const keysOpen = await until(`[...document.querySelectorAll('dialog.sbnb-keys')].some((d) => d.open)`, 3000).then(() => true, () => false);
    notes.length = 0;
    await key("Escape");
    await sleep(400);
    const afterKeys = await ev(`({ full: document.body.classList.contains('fullscreen'), open: [...document.querySelectorAll('dialog.sbnb-keys')].some((d) => d.open) })`);
    ok(keysOpen && afterKeys.full && !afterKeys.open && !notes.some((m) => m.method === "chat.interrupt"), "Escape in the notebook's shortcuts dialog closes it, and neither leaves full screen nor interrupts the agent", { keysOpen, afterKeys, notes: notes.map((m) => m.method) });
    await ev(`document.querySelector('#artifacts .tab').focus()`);
    await key("Escape");
    await sleep(300);
    ok(!(await ev(`document.body.classList.contains('fullscreen')`)), "Escape from the pane's own tabs still leaves full screen");
    // (BAC-6) Enter on full screen: the button keeps the focus though the pane's head is redrawn
    await ev(`document.querySelector('#full').focus()`);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", windowsVirtualKeyCode: 13 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await sleep(300);
    const fsFocus = await ev(`({ full: document.body.classList.contains('fullscreen'), focus: document.activeElement?.id || document.activeElement?.tagName })`);
    ok(fsFocus.full && fsFocus.focus === "full", "Enter on the full-screen button: full screen, and the focus stays on that button", fsFocus);
    await ev(`document.querySelector('#full').click()`);
    event(t, { type: "turn_finished", outcome: "completed" });
  }

  // ======================================================================== the popups above the pane
  if (want("popups")) {
    const path = "/notes/pop.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "x = 1" }]), mode: "python" });
    await openNotebook(path);
    // (the completer asks the kernel: a run first)
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`/\\[\\d+\\]/.test(${cellJs(0)}.querySelector('.n').textContent)`, 120000);
    const hit = (cls) => `(() => { const p = [...document.querySelectorAll('.${cls}')].find((x) => !x.hidden); if (!p) return 'not open'; const r = p.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 10)); return p.contains(e) ? 'hit' : 'under ' + (e?.closest('#artifacts') ? '#artifacts' : e?.tagName); })()`;
    for (const [w, full] of [[1280, true], [800, false]]) {
      await size(w);
      const isFull = await ev(`document.body.classList.contains('fullscreen')`);
      if (isFull !== full) await ev(`document.querySelector('#full').click()`);
      await sleep(300);
      await ev(`${cellJs(0)}.querySelector('[data-a="menu"]').click()`);
      await sleep(200);
      const menu = await ev(hit("sbnb-menu"));
      await ev(`${cellJs(0)}.querySelector('[data-a="menu"]').click()`); // (closed again)
      await ev(`(() => { const t = ${cellJs(0)}.querySelector('textarea'); t.focus(); t.value = 'pr'; t.dispatchEvent(new Event('input', { bubbles: true })); t.setSelectionRange(2, 2); })()`);
      await key("Tab");
      await until(`[...document.querySelectorAll('.sbnb-completer')].some((x) => !x.hidden)`, 10000).catch(() => {});
      const comp = await ev(hit("sbnb-completer"));
      await key("Escape");
      ok(menu === "hit" && comp === "hit", `the cell menu and the completer are above the pane (${full ? "full screen, 1280 px" : "the pane, 800 px"})`, { menu, comp });
    }
    await size(1280);
    if (await ev(`document.body.classList.contains('fullscreen')`)) await ev(`document.querySelector('#full').click()`);
  }

  // ======================================================================== the compact layout: by the pane's width, and the page's
  if (want("layout")) {
    const path = "/notes/layout.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "y = 2" }]), mode: "python" });
    await openNotebook(path);
    await size(1600);
    await sleep(300);
    const gutter = () => ev(`[document.querySelector('${PANE} .nb-root').clientWidth, getComputedStyle(document.querySelector('${PANE} .sbnb')).getPropertyValue('--gutter').trim()]`);
    const wide = await gutter();
    ok(wide[0] > 640 && wide[1] !== "44px", "the pane at its width (1600 px window) has the full layout", wide);
    // (BAC-3) the chat beside a notebook keeps at least 420 px; (BAC-2) at 800 px the pane covers the page
    const chatAt = async (w) => (await size(w), await sleep(300), ev(`({ chat: document.querySelector('main').getBoundingClientRect().width, pane: document.querySelector('#artifacts').getBoundingClientRect().width, vw: innerWidth })`));
    const at1280 = await chatAt(1280), at1100 = await chatAt(1100), at800 = await chatAt(800);
    await size(1280);
    ok(at1280.chat >= 420 && at1100.chat >= 420, "beside a notebook the chat keeps at least 420 px (1280 and 1100 px windows)", { at1280, at1100 });
    ok(at800.pane === at800.vw, "at 800 px a notebook's pane covers the page", at800);
    await sleep(300);
    await ev(`document.head.append(Object.assign(document.createElement('style'), { id: 'narrow', textContent: 'body.has-artifact #artifacts { width: 589px !important; }' }))`);
    await sleep(300);
    const narrow = await gutter();
    ok(narrow[0] <= 640 && narrow[1] === "44px", "the pane at 589 px in a 1280 px window gets the compact layout (@container sbnb-pane)", narrow);
    await ev(`document.getElementById('narrow').remove()`);
    // the notebook page itself, at a 600 px viewport: compact by its @media rules (no sbnb-pane there)
    await size(600);
    await send("Page.navigate", { url: `${site}/` });
    await until(`!!document.querySelector('.sbnb .cell')`, 30000);
    const page = await ev(`[getComputedStyle(document.querySelector('.sbnb')).getPropertyValue('--gutter').trim(), !!document.querySelector('.sbnb')?.closest('.nb-root')]`);
    ok(page[0] === "44px" && !page[1], "the notebook page at a 600 px viewport gets the compact layout (@media)", page);
    await size(1280);
    await pair();
    await converse();
  }

  // ======================================================================== let go: moved, Trash, a reset fence, replaced
  if (want("detach")) {
    // Each: an edit in the pane, its save pending (the notebook's 500 ms), then the file moves on; that save must
    // not land anywhere. (If the move took longer than the save's delay, the case is tried again.)
    const cases = {
      moved: async (path) => call("workspace.rename", { from: path, to: path.replace(".ipynb", "-moved.ipynb") }),
      trash: async (path) => call("workspace.remove", { path }),
      fence: async () => {
        const f = await record(FENCE);
        await putRecord({ ...(f ?? { id: FENCE, workspace: "test", phase: "ok", step: 1 }), generation: (f?.generation ?? 0) + 1 });
      },
      replaced: async (path) => {
        await call("workspace.rename", { from: path, to: path.replace(".ipynb", "-old.ipynb") });
        await call("workspace.create", { path, content: docFor(path, [{ code: "z = 'new one'" }], {}, "new"), mode: "python" });
      },
    };
    for (const [name, act] of Object.entries(cases)) {
      let done = false;
      for (let attempt = 1; attempt <= 3 && !done; attempt++) {
        const path = `/notes/let-go-${name}-${attempt}.ipynb`;
        const fence0 = await record(FENCE);
        await call("workspace.create", { path, content: docFor(path, [{ code: "z = 0" }]), mode: "python" });
        const ref = await refOf(path);
        await openNotebook(path);
        await sleep(300);
        const t0 = Date.now();
        await typeInto(0, "  # pending");
        await act(path);
        await until(`/gone|refused/.test(document.querySelector('#artifacts .pane-bar')?.className ?? '') && !document.querySelector('#artifacts .pane-bar').hidden`, 5000).catch(() => {});
        const took = Date.now() - t0;
        // (a reset is seen when the pending save is refused, so after its delay: its timing is no precondition)
        if (took > 350 && name !== "fence" && attempt < 3) {
          console.log(`     (${name}: the change took ${took} ms, past the save's delay: again)`);
          if (name === "fence") await putRecord(fence0);
          continue;
        }
        done = true;
        await sleep(1500);
        const old = await record(ref);
        const bar = await barText();
        const atPath = name === "replaced" ? (await readCells(path))[0].code : null;
        const kept = (await shown())[0];
        ok(
          !JSON.stringify(old?.cells ?? []).includes("# pending") && (atPath === null || atPath === "z = 'new one'") && /gone/.test(bar) && kept === "z = 0  # pending",
          `let go (${name}): the pending save landed nowhere, the pane says so, and the edit is still shown`,
          { old: old?.cells?.map((c) => c.code), atPath, bar, kept, took },
        );
        if (name === "fence") {
          await putRecord(fence0 ?? { id: FENCE });
          if (!fence0) await ev(`(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => ok(r.result); }); await new Promise((ok) => { const t = db.transaction("notebooks", "readwrite"); t.objectStore("notebooks").delete(${JSON.stringify(FENCE)}); t.oncomplete = ok; }); db.close(); })()`);
          // (the page, fresh, binds to the fence as it is again)
          await pair();
          await converse();
        }
      }
    }
  }

  // ======================================================================== a running cell: the tab says so; closing asks
  if (want("running")) {
    const path = "/notes/slow.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "import time\nfor i in range(600):\n    time.sleep(0.05)" }]), mode: "python" });
    await openNotebook(path);
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`/· running/.test([...document.querySelectorAll('#artifacts .tab')].map((t) => t.textContent).join())`, 120000);
    ok(true, "the tab of a notebook with a running cell says · running");
    await ev(`document.querySelector('#close').click()`);
    await until(`document.querySelector('#close-running').open`);
    ok(true, "closing the pane while a cell runs asks first (a dialog)");
    await ev(`document.querySelector('#close-running').close('')`);
    await sleep(300);
    const kept = await ev(`({ open: document.body.classList.contains('has-artifact'), cls: ${cellJs(0)}?.className ?? null, dialog: document.querySelector('#close-running').open, out: ${cellJs(0)}?.querySelector('.out').textContent.slice(0, 200) ?? null })`);
    ok(kept.open && /running|queued/.test(kept.cls ?? ""), "Cancel keeps the pane, the cell still running", kept);
    await ev(`document.querySelector('#close').click()`);
    await until(`document.querySelector('#close-running').open`);
    await ev(`document.querySelector('#close-running').close('stop')`);
    await until(`!document.body.classList.contains('has-artifact')`, 10000);
    ok(true, "Stop and close: the pane closes");
    // a notebook closed while it opens (closed the moment its host appears, before its store is read): nothing of it
    // stays, and its late load and attach let go
    await call("workspace.create", { path: "/notes/late.ipynb", content: docFor("/notes/late.ipynb", [{ code: "late = 1" }]), mode: "python" });
    await ev(`(() => { const o = new MutationObserver(() => { if (document.querySelector('#artifacts .nb-root') && document.querySelector('#close')) { o.disconnect(); window.__closedAt = document.querySelectorAll('#artifacts .sbnb').length; document.querySelector('#close').click(); } }); o.observe(document.body, { subtree: true, childList: true }); })()`);
    await artifactTurn("/notes/late.ipynb");
    await until(`window.__closedAt !== undefined`, 10000);
    await sleep(2500);
    const late = await ev(`({ closedAt: window.__closedAt, roots: document.querySelectorAll('#artifacts .nb-root').length, nbs: document.querySelectorAll('.sbnb').length, open: document.body.classList.contains('has-artifact') })`);
    ok(late.closedAt === 0 && late.roots === 0 && late.nbs === 0 && !late.open, "a notebook closed while it opened leaves nothing behind (its late load and attach let go)", late);
  }

  // ======================================================================== #1792: closing one notebook's tab (its ×)
  // (the tab's own close: the same consent, saving and keeping as the pane's; a run started after the person's Stop
  //  keeps the tab; a second click while it asks or saves changes nothing)
  if (want("tabclose")) {
    const shownId = () => ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`);
    // (a tab shown: the pane open with it; a closed pane keeps its last head, hidden)
    const hasTab = (id) => ev(`document.body.classList.contains('has-artifact') && !!document.querySelector('#artifacts .tab[data-tab=${JSON.stringify(id)}]')`);
    const closedNow = () => ev(`(() => { const s = JSON.parse(localStorage.getItem('sagebrush-agents-preview-v1') ?? 'null'); return s ? s.threads.find((t) => t.id === s.current)?.closed ?? [] : []; })()`);
    const x = (id) => ev(`(document.querySelector('#artifacts [data-close=${JSON.stringify(id)}]').click(), true)`);
    const running = () => ev(`/running|queued/.test(${cellJs(0)}?.className ?? '')`);

    // TC1: a running cell: the × asks; a second click while it asks changes nothing; Cancel keeps the run and the tab
    const S = "/notes/tab-slow.ipynb";
    // (each run prints a token of its own first: a new run is told from the one before by it)
    await call("workspace.create", { path: S, content: docFor(S, [{ code: "import time, random\nprint('run', random.random())\nfor i in range(600):\n    time.sleep(0.05)" }]), mode: "python" });
    await openNotebook(S);
    const sid = await shownId();
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`/· running/.test(document.querySelector('#artifacts .tab.on')?.textContent ?? '')`, 120000);
    const exc = () => logs.filter((l) => l.startsWith("exception:")).length;
    const errs1 = exc();
    await x(sid);
    await until(`document.querySelector('#close-running').open`, 5000);
    await x(sid); // (a second click while it asks)
    await sleep(200);
    const twice = { open: await ev(`document.querySelector('#close-running').open`), errors: exc() - errs1 };
    await ev(`document.querySelector('#close-running').close('')`);
    await sleep(300);
    ok(twice.open && twice.errors === 0 && (await hasTab(sid)) && (await running()) && !(await closedNow()).includes(sid), "TC1: a running notebook's × asks first; a second click while it asks changes nothing; Cancel keeps the tab and the run", twice);

    // TC2: Stop and close: the run stops, the tab closes, kept closed with the chat
    await x(sid);
    await until(`document.querySelector('#close-running').open`, 5000);
    await ev(`document.querySelector('#close-running').close('stop')`);
    await until(`!document.querySelector('#artifacts .tab[data-tab=${JSON.stringify(sid)}]') || !document.body.classList.contains('has-artifact')`, 15000).catch(() => {});
    await sleep(500);
    ok(!(await ev(`document.body.classList.contains('has-artifact') && !!document.querySelector('#artifacts .tab[data-tab=${JSON.stringify(sid)}]')`)) && (await closedNow()).includes(sid), "TC2: Stop and close stops the run and closes the tab, kept closed with the chat", await closedNow());

    // TC3: a run started right after the person's Stop keeps the tab open, said so; nothing of it is cancelled silently
    await openNotebook(S);
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`/· running/.test(document.querySelector('#artifacts .tab.on')?.textContent ?? '')`, 120000);
    // (the run's number: a run admitted after the Stop is a new one, with the next number)
    const runNo = () => ev(`(${cellJs(0)}?.querySelector('.out')?.textContent ?? '').match(/run [0-9.]+/)?.[0] ?? ''`);
    await until(`/run [0-9.]+/.test(${cellJs(0)}?.querySelector('.out')?.textContent ?? '')`, 30000).catch(() => {});
    const n0 = await runNo();
    await x(sid);
    await until(`document.querySelector('#close-running').open`, 5000);
    // (Stop, then at once the cell run again: as an agent's run admitted after the answer)
    // (Run pressed again every 20 ms until a new run's token shows: the first press that lands once the stop has gone
    //  through starts it, within the page's settle; presses while it still stops do nothing)
    await ev(`(() => { document.querySelector('#close-running').close('stop'); const t0 = Date.now(); const id = setInterval(() => { const c = ${cellJs(0)}; const tok = (c?.querySelector('.out')?.textContent ?? '').match(/run [0-9.]+/)?.[0] ?? ''; if (!c || (tok && tok !== ${JSON.stringify(n0)}) || Date.now() - t0 > 8000) return clearInterval(id); if (!/running|queued/.test(c.className)) c.querySelector('.runb')?.click(); }, 20); return true; })()`);
    await until(`/is still running/.test(document.querySelector('#toast')?.textContent ?? '')`, 15000).catch(() => {});
    await until(`((${cellJs(0)}?.querySelector('.out')?.textContent ?? '').match(/run [0-9.]+/)?.[0] ?? '') !== ${JSON.stringify(n0)} && /run [0-9.]+/.test(${cellJs(0)}?.querySelector('.out')?.textContent ?? '')`, 15000).catch(() => {});
    const t3 = { toast: await ev(`document.querySelector('#toast')?.textContent ?? ''`), tab: await hasTab(sid), running: await running(), n0, n1: await runNo() };
    ok(/is still running/.test(t3.toast) && t3.tab && t3.running && !!t3.n0 && !!t3.n1 && t3.n1 !== t3.n0 && !(await closedNow()).includes(sid), "TC3: a run started after the person's Stop keeps the tab open, running, and says so", t3);
    // (then closed for good: Stop and close again, nothing restarting it)
    await x(sid);
    await until(`document.querySelector('#close-running').open`, 5000);
    await ev(`document.querySelector('#close-running').close('stop')`);
    await until(`!document.querySelector('#artifacts .tab[data-tab=${JSON.stringify(sid)}]') || !document.body.classList.contains('has-artifact')`, 15000).catch(() => {});

    // TC4: an edit whose save waits (the workspace held by another tab, released in time): nothing is taken away before
    // the save is made; a second click shares the one close; then the tab closes, its edit saved
    const D = "/notes/tab-held.ipynb";
    await call("workspace.create", { path: D, content: docFor(D, [{ code: "d = 0" }]), mode: "python" });
    const dref = await refOf(D);
    await openNotebook(D);
    const did = await shownId();
    await lockWorkspace();
    await typeInto(0, "  # tab");
    await sleep(500);
    await x(did);
    await sleep(400);
    const mid = { tab: await hasTab(did), closed: (await closedNow()).includes(did), roots: await ev(`document.querySelectorAll('#artifacts .nb-root').length`) };
    await x(did); // (a second click while it saves)
    await sleep(200);
    await ev(`window.__release()`);
    await until(`!document.querySelector('#artifacts .tab[data-tab=${JSON.stringify(did)}]') || !document.body.classList.contains('has-artifact')`, 15000).catch(() => {});
    await sleep(800);
    const rec4 = (await record(dref))?.cells?.[0]?.code ?? null;
    ok(mid.tab && !mid.closed && mid.roots > 0 && rec4 === "d = 0  # tab" && (await closedNow()).includes(did) && !(await hasTab(did)), "TC4: while the edit's save waits, nothing is taken away (tab, notebook, closed state); a second click shares the close; then the tab closes with its edit saved", { mid, rec4 });

    // TC5: a save and a copy both refused (the workspace held throughout): the tab stays, shown, with its rescue actions;
    // Try again, once the workspace is free, keeps the edit as a copy and closes
    const R = "/notes/tab-refused.ipynb";
    await call("workspace.create", { path: R, content: docFor(R, [{ code: "r = 0" }]), mode: "python" });
    await openNotebook(R);
    const rid = await shownId();
    await lockWorkspace();
    await typeInto(0, "  # kept");
    await sleep(800);
    await x(rid);
    await until(`/couldn't be saved or kept/.test(document.querySelector('#artifacts .pane-bar')?.textContent ?? '')`, 15000).catch(() => {});
    const r5 = { shown: await shownId(), bar: await ev(`document.querySelector('#artifacts .pane-bar')?.textContent ?? ''`), acts: await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].map((b) => b.textContent)`), closed: (await closedNow()).includes(rid) };
    ok(r5.shown === rid && /couldn't be saved or kept/.test(r5.bar) && r5.acts.includes("Try again") && r5.acts.includes("Close without keeping") && !r5.closed, "TC5: a tab whose edit can be neither saved nor kept stays, shown, with Try again and Close without keeping", r5);
    await ev(`window.__release()`);
    await sleep(1500);
    await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent === 'Try again')?.click()`);
    await until(`!document.querySelector('#artifacts .tab[data-tab=${JSON.stringify(rid)}]') || !document.body.classList.contains('has-artifact')`, 10000).catch(() => {});
    await sleep(600); // (the chat is kept 300 ms after a change)
    const copy5 = await readCells("/notes/tab-refused (copy).ipynb").then((c) => c[0].code, (e) => "no copy: " + e.message);
    ok(copy5 === "r = 0  # kept" && (await closedNow()).includes(rid), "TC5: Try again, the workspace free, keeps the edit as a copy and closes the tab", copy5);
  }

  // ======================================================================== chat.resume: a reload mid-turn
  // (an agent that keeps each conversation's log: after a reload the running turn is away, not interrupted; the real
  //  composer queues a message typed then (its button says Queue; no Stop, no Send now); the replay finishes the turn
  //  with the agent's own end, and the queued message goes)
  if (want("resume")) {
    RESUME = true;
    // (not remembered, "while this page is open": a reload then reconnects by itself from the page's reload record, A14,
    //  as a person sees it; the earlier sections' remembered access is forgotten first)
    await ev(`(localStorage.removeItem("sagebrush-grants"), true)`);
    await pair({ remember: false, how: "page" });
    await converse();
    const tR = `t${++turnN}`;
    event(tR, { type: "turn_started" });
    event(tR, { type: "message_revised", message: "m1", revision: 1 });
    event(tR, { type: "text_delta", message: "m1", revision: 1, text: "working on it" });
    await until(`/working on it/.test(document.body.innerText)`);
    resumes.length = 0;
    // (a person's reload of the page itself: the ?pair= link it was opened with is gone from the address by then)
    await ev(`(history.replaceState(null, "", location.pathname), true)`);
    // (the agent's answer to the page's re-pair is held: the person types while the page is not connected yet)
    holdHello = true;
    const before = loads;
    await send("Page.reload", {});
    for (const t1 = Date.now(); loads === before && Date.now() - t1 < 20000; ) await sleep(50);
    // (the agent ends a turn whose page went away, and logs that end; no page got it live)
    logOnly(tR, { type: "turn_finished", outcome: "interrupted" });
    await until(`/The connection to the agent was lost while this ran/.test(document.body.innerText)`);
    const st = await ev(`({ connected: document.querySelector('#connect').textContent === 'Connected', send: document.querySelector('#send').textContent, stop: document.querySelector('#stop').hidden, sendNow: document.querySelector('#send-now').hidden, keys: document.querySelector('#keys').textContent, aria: document.querySelector('#send').getAttribute('aria-disabled') })`);
    ok(!st.connected && st.send === "Queue" && st.stop && st.sendNow && st.keys === "queue" && st.aria === null, "resume: after a reload mid-turn, not connected yet: the turn is away; the composer's one button says Queue (no Stop, no Send now) and is enabled", st);
    // (typed into the real composer while not connected, Shift+Enter)
    // (a click into the composer's block brings its textarea; under load the block may not be laid out yet at the first
    //  click, so click again until the textarea is there)
    for (let k = 0; k < 20 && !(await ev(`!!document.querySelector('#editor textarea')`)); k++) {
      const at = await ev(`(() => { const b = document.querySelector('#editor .mb-block'); if (!b) return null; const r = b.getBoundingClientRect(); return r.width && r.height ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
      if (at) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
      await sleep(150);
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text: "while away" });
    const m0 = notes.filter((m) => m.method === "chat.message").length;
    await key("Enter", { modifiers: 8, windowsVirtualKeyCode: 13, text: "\r" });
    await until(`/1 queued/.test(document.querySelector('#queued').textContent)`);
    await sleep(300);
    ok(notes.filter((m) => m.method === "chat.message").length === m0 && !notes.some((m) => m.method === "chat.interrupt"), "resume: the message waits (1 queued): nothing sent, nothing interrupted", notes.slice(-3).map((m) => m.method));
    // (the agent answers the re-pair: connected, the page asks for what it missed)
    for (const t3 = Date.now(); !heldHello && Date.now() - t3 < 20000; ) await sleep(50);
    heldHello?.();
    await until(`document.querySelector('#connect').textContent === 'Connected'`, 20000);
    await untilResume();
    ok(resumes.some((r) => r.conversation === conv && r.instance === LOG_INSTANCE && r.after > 0), "resume: connected again, the page asks for what it missed, from its last number, with the run", resumes);
    answerResumes();
    const t2 = Date.now();
    while (!notes.some((m) => m.method === "chat.message" && m.params.text === "while away") && Date.now() - t2 < 10000) await sleep(50);
    ok(notes.some((m) => m.method === "chat.message" && m.params.text === "while away" && m.params.conversation === conv), "resume: the replay says how the turn went, and the queued message goes", notes.slice(-3));
    const end = await ev(`({ away: /The connection to the agent was lost/.test(document.body.innerText), interrupted: [...document.querySelectorAll('.status')].some((s) => s.textContent === 'Interrupted') })`);
    ok(!end.away && end.interrupted, "resume: the turn shows the agent's own end, no longer away", end);
    const tQ = `t${++turnN}`;
    event(tQ, { type: "turn_started" });
    event(tQ, { type: "turn_finished", outcome: "completed" });
    // (step 2: the grant the page sends names its id, which an agent carries a turn on under)
    const gch = notes.filter((m) => m.method === "grant.changed").at(-1)?.params;
    ok(typeof gch?.id === "string" && /^[0-9a-f]{32}$/.test(gch.id), "resume: the page's grant names its id", gch);
    // (step 2: a turn the agent kept running while the page was away: after the reload and the replay it is running
    //  again, Stop shown, and the agent's later events finish it)
    const tS = `t${++turnN}`;
    event(tS, { type: "turn_started" });
    event(tS, { type: "message_revised", message: "m2", revision: 1 });
    // (its own text: an earlier turn still on the page can't satisfy these waits)
    const mine = `still at it ${tS}`;
    event(tS, { type: "text_delta", message: "m2", revision: 1, text: mine });
    await until(`document.body.innerText.includes(${JSON.stringify(mine)})`);
    resumes.length = 0;
    holdHello = true;
    const before2 = loads;
    await send("Page.reload", {});
    for (const t1 = Date.now(); loads === before2 && Date.now() - t1 < 20000; ) await sleep(50);
    await until(`/The connection to the agent was lost while this ran/.test(document.body.innerText)`);
    for (const t3 = Date.now(); !heldHello && Date.now() - t3 < 20000; ) await sleep(50);
    heldHello?.();
    await until(`document.querySelector('#connect').textContent === 'Connected'`, 20000);
    await untilResume();
    answerResumes([tS]);
    // (that turn's own view: its status line, no longer the lost connection's)
    const turnJs = `[...document.querySelectorAll('.turn')].find((d) => d.textContent.includes(${JSON.stringify(mine)}))`;
    await until(`!!${turnJs} && !/The connection to the agent was lost/.test(${turnJs}.textContent)`);
    const back = await ev(`({ stop: !document.querySelector('#stop').hidden, send: document.querySelector('#send').textContent, working: /Working/.test(${turnJs}.querySelector('.status')?.textContent ?? '') })`);
    // (an agent that doesn't take steers: the primary action during its running turn is Send now, Queue the menu's other
    //  row (William, Dec 15: Send now the default))
    ok(back.stop && back.send === "Send now" && back.working, "resume (step 2): the agent says the turn still runs: it is running again, Stop shown, Send now the primary", back);
    event(tS, { type: "text_delta", message: "m2", revision: 1, text: " and done" });
    event(tS, { type: "turn_finished", outcome: "completed" });
    await until(`document.body.innerText.includes(${JSON.stringify(mine + " and done")}) && document.querySelector('#stop').hidden`);
    ok(true, "resume (step 2): its later live events finish it");
    // (the connection lost with no reload (the agent's socket closes): the running turn shows away at once, no Stop;
    //  the person's Reconnect brings it back, running, from the agent's replay)
    const tL = `t${++turnN}`;
    event(tL, { type: "turn_started" });
    event(tL, { type: "message_revised", message: "m3", revision: 1 });
    event(tL, { type: "text_delta", message: "m3", revision: 1, text: "long haul" });
    const lostJs = `[...document.querySelectorAll('.turn')].find((d) => /long haul/.test(d.textContent))`;
    await until(`!!${lostJs}`);
    resumes.length = 0;
    STEER = true; // (the agent the page reconnects to takes steers: step 3, below)
    sock.close();
    await until(`/The connection to the agent was lost while this ran/.test(${lostJs}?.textContent ?? '') && document.querySelector('#stop').hidden`, 15000);
    ok(true, "resume (step 2): the connection lost without a reload: the turn shows away at once, no Stop");
    await until(`[...document.querySelectorAll('button')].some((b) => b.checkVisibility() && /^Reconnect$/.test(b.textContent))`, 15000);
    await ev(`[...document.querySelectorAll('button')].find((b) => b.checkVisibility() && /^Reconnect$/.test(b.textContent)).click()`);
    await until(`document.querySelector('#connect').textContent === 'Connected'`, 20000);
    await untilResume();
    answerResumes([tL]);
    await until(`!/The connection to the agent was lost/.test(${lostJs}.textContent) && !document.querySelector('#stop').hidden`);
    ok(true, "resume (step 2): Reconnect: the agent says it still runs: running again, Stop shown");
    // (step 3, Steer: with an agent that takes steers, the running turn's composer says Steer, with Queue beside it;
    //  Shift+Enter sends the message into the turn (steer: true), nothing interrupted; the agent's receipts show under it)
    const sc = await ev(`({ send: document.querySelector('#send').textContent, second: document.querySelector('#send-now-t').textContent, keys: document.querySelector('#keys').textContent })`);
    ok(sc.send === "Steer" && sc.second === "Queue" && sc.keys === "steer", "steer (step 3): a running turn of an agent that takes steers: Steer, with Queue beside it", sc);
    await ev(`document.querySelector('#editor textarea')?.focus()`);
    for (let k = 0; k < 20 && !(await ev(`document.activeElement === document.querySelector('#editor textarea')`)); k++) {
      const at = await ev(`(() => { const b = document.querySelector('#editor .mb-block'); if (!b) return null; const r = b.getBoundingClientRect(); return r.width && r.height ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
      if (at) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
      await sleep(150);
      await ev(`document.querySelector('#editor textarea')?.focus()`);
    }
    await send("Input.insertText", { text: "go left instead" });
    await key("Enter", { modifiers: 8, windowsVirtualKeyCode: 13, text: "\r" });
    for (const t4 = Date.now(); !notes.some((m) => m.method === "chat.message" && m.params.text === "go left instead") && Date.now() - t4 < 10000; ) await sleep(50);
    const sm = notes.find((m) => m.method === "chat.message" && m.params.text === "go left instead");
    ok(sm?.params.steer === true && sm.params.conversation === conv && !notes.some((m) => m.method === "chat.interrupt"), "steer (step 3): Shift+Enter sends it into the running turn, steer: true; nothing interrupted", sm?.params);
    const receipt = (state) => {
      const params = { conversation: conv, id: sm.params.id, state, turn_id: tL };
      agentLog.push({ seq: ++logSeq, method: "chat.receipt", params });
      sock.send(JSON.stringify({ jsonrpc: "2.0", method: "chat.receipt", params: { ...params, seq: logSeq } }));
    };
    const smJs = `[...document.querySelectorAll('.user')].find((d) => /go left instead/.test(d.textContent))`;
    receipt("steering");
    await until(`/Steering: the agent reads it at its next step/.test(${smJs}?.textContent ?? '')`);
    receipt("delivered");
    await until(`/Delivered to the running turn/.test(${smJs}?.textContent ?? '')`);
    ok(!(await ev(`document.querySelector('#stop').hidden`)), "steer (step 3): the agent's receipts show under the message (steering, then delivered), the turn still running");
    // (K4: the second button beside Steer is Queue: clicked, the message waits for the turn's end, nothing sent or
    //  interrupted now; it goes once the turn finishes)
    for (let k = 0; k < 20 && !(await ev(`document.activeElement === document.querySelector('#editor textarea')`)); k++) {
      const at = await ev(`(() => { const b = document.querySelector('#editor .mb-block'); if (!b) return null; const r = b.getBoundingClientRect(); return r.width && r.height ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
      if (at) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
      await sleep(150);
      await ev(`document.querySelector('#editor textarea')?.focus()`);
    }
    await send("Input.insertText", { text: "after this turn" });
    const n4 = notes.length;
    await ev(`document.querySelector('#send-now').click()`);
    await until(`/1 queued/.test(document.querySelector('#queued').textContent)`);
    await sleep(300);
    ok(!notes.slice(n4).some((m) => m.method === "chat.message" || m.method === "chat.interrupt"), "steer (step 3): Queue beside Steer: the message waits (1 queued), nothing sent, nothing interrupted", notes.slice(n4).map((m) => m.method));
    event(tL, { type: "turn_finished", outcome: "completed" });
    for (const t5 = Date.now(); !notes.some((m) => m.method === "chat.message" && m.params.text === "after this turn") && Date.now() - t5 < 10000; ) await sleep(50);
    const qm = notes.find((m) => m.method === "chat.message" && m.params.text === "after this turn");
    ok(qm && !qm.params.steer, "steer (step 3): …and the queued message goes once the turn has finished, as a plain message", qm?.params);
    if (qm) { const tQ2 = `t${++turnN}`; event(tQ2, { type: "turn_started" }); event(tQ2, { type: "turn_finished", outcome: "completed" }); }
    await until(`document.querySelector('#stop').hidden`);
    STEER = false;
    // (the sections after this pair with a stand-in without a log, as before: its events unnumbered)
    RESUME = false;
    await pair();
    await converse();
  }

  // ======================================================================== LaTeX: the editor where the build has it
  if (want("latex")) {
    const path = "/notes/paper.tex";
    const source = "\\documentclass{article}\n\\begin{document}\nHello $x^2$.\n\\end{document}\n";
    await call("workspace.create", { path, content: { text: source } });
    const before = requested.length;
    await artifactTurn(path);
    // The previous artifact can still have a file body. Wait for this file and its renderer.
    const frame = `document.querySelector('${PANE} iframe.tex-frame')`;
    const code = `document.querySelector('${PANE} textarea.code-edit, ${PANE} pre.code-view')`;
    const open = `document.querySelector('${HEAD} a.open-full')`;
    await until(`document.querySelector('${PANE} .file-path')?.firstChild?.textContent.trim() === ${JSON.stringify(path)}`);
    await until(LATEX ? `!!${frame}?.contentDocument?.querySelector('.tex-page')` : `!!${code}`);
    // The head's file lookup is separate from the pane's view.
    await until(`${open}?.hidden === false`).catch(() => {});
    const got = await ev(`(() => {
      const f = ${frame}, c = ${code}, a = ${open};
      return { editor: !!document.querySelector('${PANE} .tex-embed') || !!f?.contentDocument?.querySelector('.tex-page'),
        src: f?.getAttribute('src'), text: c?.value ?? c?.textContent, hidden: a?.hidden, href: a?.getAttribute('href') };
    })()`);
    const asked = requested.slice(before).some((u) => u.includes("sagebrush-latex.js"));
    if (LATEX) ok(got.editor && got.text === undefined && asked && got.hidden === false && /^\/\?tex=[^&]+$/.test(got.href) && got.src === got.href + "&latex=1&embed=1",
      "a .tex artifact opens in the framed editor and Open in Sagebrush targets the same file", { got, asked });
    else {
      ok(!got.editor && !got.src && got.text === source && got.hidden === false && /^\/\?code=[^&]+$/.test(got.href) && !asked,
        "without LaTeX a .tex artifact shows its source, Open in Sagebrush goes to its source's own page, and no LaTeX is requested", { got, asked });
      // (that page, in a tab of its own, as the link opens it)
      const { targetId } = await send("Target.createTarget", { url: site + got.href }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const there = () => new Promise((r) => {
        waiting.set(++n, (x) => r(x?.result?.value ?? null));
        cdp.send(JSON.stringify({ id: n, sessionId, method: "Runtime.evaluate", params: { returnByValue: true, expression: `({ name: document.querySelector(".code-name")?.textContent, text: document.querySelector(".code-src")?.textContent })` } }));
      });
      let page = null;
      for (const end = Date.now() + 20000; Date.now() < end && page?.text?.trim() !== source.trim(); await sleep(200)) page = await there();
      await send("Target.closeTarget", { targetId });
      ok(page?.name === "paper.tex" && page.text?.trim() === source.trim(), "…and that page shows the file", page);
      // (nor do the scripts that give an agent files' links, here and on the notebook page, know the editor's address)
      const dead = ["sagebrush-agent.js", join("agents", "agents.js")].filter((f) => readFileSync(join(here, "..", "dist", f), "utf8").includes("/?tex="));
      ok(dead.length === 0, "…and an agent's links in a site without LaTeX never go to the editor", { dead });
    }
  }

  // ======================================================================== LaTeX: the editor's own page, framed (embed)
  // (where this host serves the LaTeX editor's page: a .tex artifact is that page in a frame, /?tex=<fid>&latex=1&embed=1
  //  (web/latex page.ts's embed), Run and the PDF as there. TF1 no frame until the artifact's tab is shown; then the
  //  document alone (the PDF), no bar of its own, no pairing of its own (no agent chunk), the composer keeps its focus;
  //  TF2 a write from outside (the agent's) followed without a reload, and Run then runs the new text: its SageTeX
  //  result in the PDF; TF3 Close asks the frame's leave guard first: a held write holds the close, and once written it
  //  closes, the edit in the file; TF4 closed, the frame and the editor's workers are gone)
  if (want("texframe") && TEXFRAME && HOOKS) {
    // (TF0: another chat chosen while the frame's editor still reads its file (the read held): the pane closes at once,
    //  not after the 30 s an editor that can't hear the question yet would leave it waiting)
    await freshPage();
    {
      const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `if (window !== top) window.__sbTexMountRead = () => new Promise(() => {});` });
      await call("workspace.create", { path: "/notes/opening.tex", content: { text: "\\documentclass{article}\n\\begin{document}\nHi.\n\\end{document}\n" } });
      await artifactTurn("/notes/opening.tex");
      const page = `document.querySelector('${PANE} iframe.tex-frame')?.contentDocument?.querySelector('.tex-page')`;
      await until(`!!${page}?.querySelector('.tex-main')`, 60000);
      await sleep(500);
      const reading = await ev(`${page}.dataset.view === undefined`);
      await ev(`document.querySelector('#new').click()`);
      const left = await until(`!!document.querySelector('[data-try]')?.offsetParent`, 10000).catch(() => false);
      ok(reading && left, "TF0: a new chat while a .tex's editor still opens in the pane: shown at once, the pane closed", { reading, left });
      await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    }
    await freshPage();
    const T = "/notes/framed.tex";
    const FR = `document.querySelector('${PANE} iframe.tex-frame')`;
    const FW = `${FR}.contentWindow`;
    const FD = `${FR}.contentDocument`;
    await call("workspace.create", { path: T, content: { text: "\\documentclass{article}\n\\usepackage{sagetex}\n\\begin{document}\nTwo and two: $\\sage{2 + 2}$.\n\\end{document}\n" } });
    const before = await ev(`document.querySelectorAll('iframe').length`);
    await ev(`(() => { const t = document.querySelector('main textarea'); t?.focus(); window.__fe = document.activeElement; return true; })()`);
    const n0 = requested.length;
    await artifactTurn(T);
    await until(`!!${FD}?.querySelector('.tex-page .tex-preview')?.textContent.includes('Two and two')`, 60000);
    await sleep(1500);
    const tf1 = await ev(`(() => { const f = ${FR}, d = f.contentDocument, pg = d.querySelector('.tex-page'), gone = (c) => { const e = d.querySelector(c); return !e || e.hidden || getComputedStyle(e).display === 'none'; };
      return { src: f.getAttribute('src'), frames: document.querySelectorAll('#artifacts iframe.tex-frame').length, view: pg.dataset.view, back: gone('.tex-back'), home: gone('.tex-home'), file: gone('.tex-filebtn'), agent: gone('.tex-agent'), share: gone('.tex-sharebtn'),
        focusKept: document.activeElement === window.__fe && document.activeElement !== f, box: Math.round(f.getBoundingClientRect().height),
        full: document.querySelector('${HEAD} a.open-full')?.getAttribute('href') ?? null }; })()`);
    const agentChunk = requested.slice(n0).filter((u) => /sagebrush-latex-agent/.test(u));
    ok(before === 0 && /^\/\?tex=[^&]+&latex=1&embed=1$/.test(tf1.src) && tf1.frames === 1 && tf1.view === "pdf" && tf1.back && tf1.home && tf1.file && tf1.agent && tf1.share && tf1.focusKept && tf1.box > 200 && agentChunk.length === 0 && tf1.full === tf1.src.replace("&latex=1&embed=1", ""),
      "TF1: a .tex artifact is the LaTeX editor's page framed (embed=1), made when its tab is shown: the PDF alone, no bar, Agent or pairing of its own (its chunk never fetched), the composer's focus kept; Open in Sagebrush is the editor's own page", { before, tf1, agentChunk });
    // (TF2: the agent's write, followed in the frame without a reload; then Run, on the new text)
    await ev(`(${FR}.contentWindow.__sameDoc = 1, true)`);
    const r = await call("workspace.read", { path: T });
    await call("workspace.write", { path: T, content: { text: r.content.text.replace("Two and two: $\\sage{2 + 2}$", "Three and four: $\\sage{3 + 4}$") }, base: r.rev });
    const followed = await until(`!!${FD}?.querySelector('.tex-preview')?.textContent.includes('Three and four')`, 30000).catch(() => false);
    const same = await ev(`${FW}?.__sameDoc === 1`);
    // (a run under way first, as the editor's own run of a .tex the agent created may be: the button is its Stop till then)
    await until(`${FD}?.querySelector('.tex-run')?.textContent === 'Run'`, 180000).catch(() => {});
    await ev(`(${FD}.querySelector('.tex-status').textContent = '', ${FD}.querySelector('.tex-run').click(), true)`);
    const ran = await until(`/Ran 1 SageTeX item/.test(${FD}?.querySelector('.tex-status')?.textContent ?? '')`, 180000).catch(() => false);
    await sleep(1000);
    const tf2 = await ev(`({ status: ${FD}.querySelector('.tex-status')?.textContent, pdf: ${FD}.querySelector('.tex-preview')?.textContent.replace(/\\s+/g, ' ').slice(0, 200) })`);
    ok(followed && same && ran && /Three and four: ?7/.test(tf2.pdf) && !/\?\?/.test(tf2.pdf), "TF2: the agent's write is followed in the frame without a reload, and Run runs the new text: its SageTeX result (7) in the PDF", { followed, same, ran, tf2 });
    // (TF3: an edit in the frame, its write held; Close waits for the frame's answer, and closes once it is written)
    const lw = live("sagebrush-latex-worker.js");
    await ev(`(() => { const w = ${FW}; w.__hold = new Promise((r) => (w.__rel = r)); w.__sbTexSaveWrite = () => w.__hold; w.document.querySelector('.tex-view [data-view="source"]').click(); const t = w.document.querySelector('.tex-src'); t.setRangeText('% typed in the pane\\n', t.value.length, t.value.length, 'end'); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(1200);
    await ev(`document.querySelector('#close').click()`);
    await sleep(2500);
    const during = await ev(`({ open: document.body.classList.contains('has-artifact'), frame: !!${FR} })`);
    await ev(`(${FR}?.contentWindow.__rel?.(), true)`); // (a frame closed already: nothing to let go)
    const closed = await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => false);
    await sleep(1500);
    const text = (await call("workspace.read", { path: T })).content.text;
    ok(during.open && during.frame && closed && /% typed in the pane\n$/.test(text), "TF3: Close asks the frame first: with its write held the pane stays, and once written it closes, the edit in the file", { during, closed, tail: text.slice(-60) });
    // (TF4: closed, nothing of the frame left)
    const tf4 = { frames: await ev(`document.querySelectorAll('iframe.tex-frame').length`), workersBefore: lw, workersAfter: live("sagebrush-latex-worker.js") };
    ok(tf4.frames === 0 && tf4.workersBefore >= 1 && tf4.workersAfter === 0, "TF4: closed, the frame and the editor's workers are gone", tf4);
    // (TF5: a .tex the agent created runs once by itself in the frame, as a notebook it created does (decided Nov 19
    //  2026), under this grant (Everything, May run code): its result in the PDF, nothing pressed, saved as the
    //  editor's own Run saves it)
    if (TEXSELF) {
      const M = "/notes/made.tex";
      await call("workspace.create", { path: M, content: { text: "\\documentclass{article}\n\\usepackage{sagetex}\n\\begin{document}\nMade: $\\sage{6*7}$.\n\\end{document}\n" } });
      await artifactTurn(M);
      const ranSelf = await until(`/Made: ?42/.test((${FD}?.querySelector('.tex-preview')?.textContent ?? '').replace(/\\s+/g, ' '))`, 120000).catch(() => false);
      const st = await ev(`(${FD}?.querySelector('.tex-status')?.textContent ?? null)`).catch(() => null);
      const res = await call("workspace.read", { path: M + ".results.json" }).then((r) => r.content?.text ?? (r.content?.json ? "json" : "bytes"), () => null);
      ok(ranSelf && /Ran 1 SageTeX item/.test(st ?? "") && res !== null, "TF5: a .tex the agent created runs once by itself in the frame: its result (42) in the PDF, nothing pressed, its results saved", { ranSelf, st, res: typeof res === "string" ? res.slice(0, 60) : res });
      await ev(`document.querySelector('#close').click()`);
      await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => {});
    }
    // (TF7: an edit in the frame, its write held, as the page comes back from the back/forward cache (the two events
    //  dispatched): it isn't loaded afresh over it, and says so; once written it is, by itself, the edit in the file)
    {
      const K = "/notes/cached.tex";
      await freshPage();
      await call("workspace.create", { path: K, content: { text: "\\documentclass{article}\n\\begin{document}\nHi.\n\\end{document}\n" } });
      await artifactTurn(K);
      await until(`!!${FD}?.querySelector('.tex-page[data-view] .tex-preview')?.textContent.includes('Hi.')`, 60000);
      await ev(`(() => { const w = ${FW}; window.__cached = true; w.__hold = new Promise((r) => (w.__rel = r)); w.__sbTexSaveWrite = () => w.__hold; w.document.querySelector('.tex-view [data-view="source"]').click(); const t = w.document.querySelector('.tex-src'); t.setRangeText('% typed last\\n', t.value.length, t.value.length, 'end'); t.dispatchEvent(new Event('input', { bubbles: true })); for (const e of ['pagehide', 'pageshow']) dispatchEvent(new PageTransitionEvent(e, { persisted: true })); return true; })()`);
      await sleep(3000);
      const held = await ev(`({ stays: !!window.__cached, frame: !!${FR}, said: !document.querySelector('#older-copy').hidden })`);
      await ev(`(${FR}?.contentWindow.__rel?.(), true)`);
      const afresh = await until(`!window.__cached && document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 15000).catch(() => false);
      await freshPage();
      const kept = (await call("workspace.read", { path: K })).content.text;
      ok(held.stays && held.frame && held.said && afresh && /% typed last\n$/.test(kept), "TF7: back from the cache with a .tex edit's write held: the page waits for it and says so, then loads afresh, the edit in the file", { held, afresh, tail: kept.slice(-60) });
    }
  }

  // ======================================================================== LaTeX: the framed editor, not the files
  // (TF6, QA on DEV: a .tex artifact showed the workspace's Files sidebar instead of the editor. The framed page is the
  //  notebook page, which shows its files where the person keeps them shown (or has more than one notebook or board),
  //  and in a pane narrower than 641 px they cover the page. Embedded, the frame is the editor alone: with the files
  //  kept shown, the sidebar stays hidden, the point at the frame's middle is the editor's, and the person's own
  //  choice (shown) is kept for the notebook page; TF6b and TF6c: the other ways the page shows them, a file dragged
  //  over it and its early script before the workspace opens, in a full-screen pane)
  if (want("texfiles") && TEXFRAME && HOOKS) {
    const T = "/notes/files-kept.tex";
    const FR = `document.querySelector('${PANE} iframe.tex-frame')`;
    const FD = `${FR}.contentDocument`;
    await ev(`(localStorage.setItem('sagebrush-files-sidebar', '1'), true)`);
    for (const n of ["a", "b"]) await call("workspace.create", { path: `/notes/kept-${n}.ipynb`, content: docFor(`/notes/kept-${n}.ipynb`, [{ code: "x = 1" }]), mode: "python" });
    await call("workspace.create", { path: T, content: { text: "\\documentclass{article}\n\\begin{document}\nKept in view.\n\\end{document}\n" } });
    await artifactTurn(T);
    await until(`!!${FD}?.querySelector('.tex-page .tex-preview')?.textContent.includes('Kept in view')`, 60000).catch(() => {});
    // (the notebook page's files are drawn once its workspace is open: time for them to have come, if they would)
    await sleep(2500);
    const tf6 = await ev(`(() => { const f = ${FR}, d = f?.contentDocument; if (!d) return null; const sb = d.getElementById('wssidebar'), r = f.getBoundingClientRect();
      const at = d.elementFromPoint(r.width / 2, r.height / 2);
      return { width: Math.round(r.width), sidebar: !!sb && !sb.hidden && getComputedStyle(sb).display !== 'none', wsfiles: d.body.classList.contains('wsfiles'), atEditor: !!at?.closest('.tex-page'), at: at ? at.tagName + '.' + at.className : null, pref: localStorage.getItem('sagebrush-files-sidebar') }; })()`);
    ok(tf6 && !tf6.sidebar && !tf6.wsfiles && tf6.atEditor && tf6.pref === "1",
      "TF6: a .tex artifact is the editor, not the workspace's files: with the files kept shown (and more than one notebook), the framed page shows no Files sidebar, the frame's middle is the editor, and the person's choice to show them is kept", tf6);
    // (TF6b: a file dragged over the pane, which on the notebook page shows the files to drop it in: in the frame they
    //  stay hidden, and the person's choice (hidden, this time) isn't written)
    const files = `(() => { const d = ${FD}, sb = d.getElementById('wssidebar'); return { sidebar: !!sb && !sb.hidden && getComputedStyle(sb).display !== 'none', wsfiles: d.body.classList.contains('wsfiles') }; })()`;
    await ev(`(localStorage.setItem('sagebrush-files-sidebar', '0'), true)`);
    await ev(`(() => { const w = ${FR}.contentWindow, dt = new w.DataTransfer(); dt.items.add(new w.File(['x'], 'dropped.txt', { type: 'text/plain' })); w.document.querySelector('.tex-page').dispatchEvent(new w.DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); return true; })()`);
    await sleep(500);
    const tf6b = { ...(await ev(files)), pref: await ev(`localStorage.getItem('sagebrush-files-sidebar')`) };
    ok(!tf6b.sidebar && !tf6b.wsfiles && tf6b.pref === "0", "TF6b: a file dragged over the framed editor shows no Files sidebar there, and the person's choice (hidden) isn't written", tf6b);
    // (TF6c: the pane full screen, wider than 640 px, the files kept shown: the page's early script, which shows them
    //  before the workspace opens, leaves them hidden in the frame too: the frame reloaded and watched from its first
    //  moment (a watcher put in the new document before any of its scripts, which notes every change that shows them),
    //  then once its workspace is open)
    await ev(`(localStorage.setItem('sagebrush-files-sidebar', '1'), document.querySelector('#full').click(), true)`);
    await sleep(800);
    const watch = await send("Page.addScriptToEvaluateOnNewDocument", { source: `if (/[?&]embed=1/.test(location.search)) { window.__tf6c = { watched: false, files: 0 }; new MutationObserver(() => { const b = document.body, sb = document.getElementById('wssidebar'); if (b) window.__tf6c.watched = true; if (b?.classList.contains('wsfiles') || (sb && !sb.hidden)) window.__tf6c.files++; }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] }); }` });
    await ev(`(${FR}.contentWindow.location.reload(), true)`);
    await sleep(500);
    await until(`!!${FD}?.querySelector('.tex-page .tex-preview')?.textContent.includes('Kept in view')`, 60000).catch(() => {});
    await sleep(2500);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: watch.identifier });
    const tf6c = { width: await ev(`Math.round(${FR}.getBoundingClientRect().width)`), early: await ev(`${FR}.contentWindow.__tf6c ?? null`), after: await ev(files), pref: await ev(`localStorage.getItem('sagebrush-files-sidebar')`) };
    ok(tf6c.width > 640 && tf6c.early?.watched && tf6c.early.files === 0 && !tf6c.after.sidebar && !tf6c.after.wsfiles && tf6c.pref === "1",
      "TF6c: the pane full screen (wider than 640 px), the files kept shown: the framed editor shows no Files sidebar before its workspace opens nor after, and the choice is kept", tf6c);
    await ev(`(document.querySelector('#full')?.click(), true)`);
    await ev(`(localStorage.removeItem('sagebrush-files-sidebar'), true)`);
    await ev(`document.querySelector('#close').click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => {});
  }

  // ======================================================================== LaTeX: the editor fills its pane (A4, A8)
  // (William, Oct 31: typing at the bottom moved the source and its cursor out of view; the source couldn't be
  // scrolled to its top. The editor had no height in the pane: it took its content's, and each preview render moved
  // the source.) A long paper, at 1400 and 1000 px: C-a the editor as tall as its box (±1 px); C-b while a character is
  // typed at the end and the preview catches up (40 samples, 100 ms apart) the source's top doesn't move (0 px); C-c
  // the caret stays inside the source's box and the viewport (±1 px; the caret's own place, from a hidden copy of the
  // textarea up to the caret); C-d from the source's bottom (its precondition), wheel notches up over the source until it
  // stops: at scrollTop 0, line 1 in view (±1 px), the highlight in step, in at most ceil(scrollTop/600) + 2 notches;
  // C-e1 the pane's and the chat's widths are what they are without #tex-host-layout (±1 px); C-e2 the chat at least 420 px (1400).
  // C-a..C-d again with the pane forced to 320, 330 and 460 px in a 1400 px window (a test-only style; PR 2's F2: a
  // narrow pane wraps the source to about 37k px, past what a fixed 60 notches reach)
  // (this section and the three `LATEX && !TEXFRAME` ones below are the pane's own editor's (page.ts mountFile's .tex),
  //  which since #18147 no build reaches: every build with LaTeX frames the editor's page. They go with that code, a
  //  follow-up; here they don't run)
  if (want("latex") && LATEX && !TEXFRAME) {
    const path = "/notes/layout.tex";
    const pre = Array.from({ length: 60 }, (_, i) => `\\newcommand{\\cmd${String.fromCharCode(97 + (i % 26))}${i}}{x_{${i}}}`).join("\n");
    const sec = (k) => `\\section{Part ${k}}\n` + Array.from({ length: 30 }, (_, j) => `% a comment line ${k}.${j}`).join("\n") + `\nSome words of part ${k}, with $a_${k}$.\n\n\\begin{align}\n  (a+b)^2 &= a^2 + 2ab + b^2, \\\\\n  \\int_0^1 x^n \\, dx &= \\frac{1}{n+1}.\n\\end{align}\n\n`;
    const TEXT = "\\documentclass{article}\n\\usepackage{amsmath}\n" + pre + "\n\\begin{document}\n" + Array.from({ length: 25 }, (_, k) => sec(k)).join("") + "The last line.\n\\end{document}\n";
    await call("workspace.create", { path, content: { text: TEXT } });
    await artifactTurn(path);
    await until(`!!document.querySelector('${PANE} .tex-embed .tex-src')`, 20000);
    await sleep(3000);
    const ED = `document.querySelector('${PANE} .tex-embed')`;
    const caretJs = `(() => { const ta = ${ED}.querySelector('.tex-src'), tr = ta.getBoundingClientRect(), cs = getComputedStyle(ta), m = document.createElement('div');
      for (const k of ['boxSizing','paddingTop','paddingRight','paddingBottom','paddingLeft','fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','tabSize','overflowWrap','wordBreak']) m.style[k] = cs[k];
      Object.assign(m.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', width: ta.clientWidth + 'px', boxSizing: 'border-box', whiteSpace: ta.wrap === 'off' ? 'pre' : 'pre-wrap' });
      m.textContent = ta.value.slice(0, ta.selectionStart); const mk = document.createElement('span'); mk.textContent = '\\u200b'; m.append(mk); document.body.append(m);
      const y = tr.top + ta.clientTop + mk.offsetTop - ta.scrollTop, h = mk.offsetHeight; m.remove();
      return y >= Math.max(tr.top + ta.clientTop, 0) - 1 && y + h <= Math.min(tr.top + ta.clientTop + ta.clientHeight, innerHeight) + 1; })()`;
    const widths = `(() => ({ pane: Math.round(document.querySelector('#artifacts').getBoundingClientRect().width), chat: Math.round(document.querySelector('main').getBoundingClientRect().width) }))()`;
    // (C-a..C-d: from the top, the editor's box; typing at the end; the wheel back up. `w` names the width)
    const editorCases = async (w) => {
      // (from the top: the source and every box around it scrolled to 0)
      await ev(`(() => { const ta = ${ED}.querySelector('.tex-src'); ta.scrollTop = 0; for (let e = ta.closest('.tex-embed').parentElement; e; e = e.parentElement) e.scrollTop = 0; return true; })()`);
      await sleep(300);
      // (its box, and within the pane's own visible box: without the layout the box grows with the editor too)
      const ca = await ev(`(() => { const e = ${ED}, r = e.getBoundingClientRect(), b = e.closest('.file-body').getBoundingClientRect(), p = e.closest('.pane-body'), pr = p.getBoundingClientRect();
        return { editor: Math.round(r.height), box: Math.round(b.height), bottom: Math.round(r.bottom), paneBottom: Math.round(pr.top + p.clientTop + p.clientHeight) }; })()`);
      ok(Math.abs(ca.editor - ca.box) <= 1 && ca.bottom <= ca.paneBottom + 1, `A4/A8 C-a@${w}: the LaTeX editor as tall as its box and within its pane, not its content's height`, ca);
      await ev(`(() => { const ta = ${ED}.querySelector('.tex-src'); ta.focus(); const e = ta.value.lastIndexOf("The last line."); ta.setSelectionRange(e, e); return true; })()`);
      await send("Input.insertText", { text: "Z" });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ" });
      const tops = [], inside = [];
      for (let k = 0; k < 40; k++) { tops.push(await ev(`Math.round(${ED}.querySelector('.tex-src').getBoundingClientRect().top)`)); inside.push(await ev(caretJs)); await sleep(100); }
      ok(new Set(tops).size === 1, `A4/A8 C-b@${w}: typing at the end, the source stays where it is while the preview catches up`, { tops: [...new Set(tops)] });
      ok(inside.every(Boolean), `A4/A8 C-c@${w}: typing at the end, the caret stays inside the source and in view`, { outside: inside.filter((x) => !x).length });
      const at = await ev(`(() => { const r = ${ED}.querySelector('.tex-src').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(Math.min(Math.max(r.top, 0) + 60, innerHeight - 40)) }; })()`);
      // (C-d: from near the source's bottom, as typing at the end left it (the caret-follow stops up to about 70 px short
      //  of it at a narrow pane: c3); one notch at a time, each settled (a frame + 50 ms),
      //  until scrollTop is 0, or 3 notches in a row change nothing, or 200 notches: the notches logged)
      const scr = `(() => { const ta = ${ED}.querySelector('.tex-src'); return { st: ta.scrollTop, sh: ta.scrollHeight, ch: ta.clientHeight, hlst: ${ED}.querySelector('.tex-hl').scrollTop }; })()`;
      const s0 = await ev(scr);
      ok(s0.st >= s0.sh - s0.ch - s0.ch / 2 && s0.st > 1800, `precondition:C-d@${w}: before the wheel, the source is within half a screen of its bottom and over 1800 px down (so C-d starts away from the top)`, s0);
      let notches = 0, still = 0, last = s0.st, stop = "bound reached";
      while (notches < 200) {
        await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: -600 });
        notches++;
        const st = await ev(`new Promise((r) => requestAnimationFrame(() => setTimeout(() => r(${ED}.querySelector('.tex-src').scrollTop), 50)))`);
        if (st === 0) { stop = "at the top"; break; }
        still = st === last ? still + 1 : 0;
        last = st;
        if (still >= 3) { stop = "3 notches changed nothing"; break; }
      }
      await sleep(600);
      const cd = await ev(`(() => { const e = ${ED}, ta = e.querySelector('.tex-src'), hl = e.querySelector('.tex-hl'), tr = ta.getBoundingClientRect(), r = hl.children[0].getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), from: Math.round(Math.max(tr.top + ta.clientTop, 0)), to: Math.round(Math.min(tr.top + ta.clientTop + ta.clientHeight, innerHeight)), st: ta.scrollTop, hlst: hl.scrollTop }; })()`);
      const rec = { ...cd, st0: s0.st, hlst0: s0.hlst, notches, stop };
      // (its parts: (a) the source at its top, (b) line 1 of the highlight in view, (c) the highlight in step with the
      //  source, at the bottom before the wheel and at the top after it, (d) in at most ceil(st0 / 600) + 2 notches of 600 px; and the 200-notch bound not reached)
      const parts = { a_top: cd.st === 0, b_line1: cd.top >= cd.from - 1 && cd.bottom <= cd.to + 1, c_inStep: s0.st === s0.hlst && cd.st === cd.hlst, d_notches: notches <= Math.ceil(s0.st / 600) + 2, bound: stop !== "bound reached" };
      ok(Object.values(parts).every(Boolean), `A4/A8 C-d@${w}: a wheel up over the source brings its first line into view` + (parts.bound ? "" : " (bound reached)"), { parts, ...rec });
    };
    for (const w of [1400, 1000]) {
      await size(w); await sleep(800);
      // (C-e1: the widths without this layout's rules, then with them)
      const off = await ev(`(() => { document.getElementById('tex-host-layout').disabled = true; return true; })()`).then(() => sleep(300)).then(() => ev(widths));
      await ev(`(document.getElementById('tex-host-layout').disabled = false, true)`); await sleep(300);
      const on = await ev(widths);
      ok(Math.abs(on.pane - off.pane) <= 1 && Math.abs(on.chat - off.chat) <= 1, `A4/A8 C-e1@${w}: the LaTeX layout leaves the pane's and the chat's widths as they are without it`, { on, off });
      if (w === 1400) ok(on.chat >= 420, `A4/A8 C-e2@${w}: the chat at least 420 px wide`, on);
      await editorCases(w);
    }
    // (the narrow panes: the pane's width forced by a test-only style, in a 1400 px window; removed after)
    // (B2-1/O-1: the editor's own box under 520 px stacks source above preview, each its full width; at 760 they're side
    //  by side; the display equations in view need no sideways scroll and their numbers don't sit on the formula)
    const stackJs = `(() => { const e = ${ED}, b = e.getBoundingClientRect(), l = e.querySelector('.tex-left').getBoundingClientRect(), r = e.querySelector('.tex-right').getBoundingClientRect();
      return { box: Math.round(b.width), lw: Math.round(l.width), rw: Math.round(r.width), stacked: r.top >= l.bottom - 1 && l.height > 100 && r.height > 100, side: Math.abs(r.top - l.top) <= 1 && r.left >= l.right - 1 }; })()`;
    const eqJs = `(() => { const right = ${ED}.querySelector('.tex-right'), vr = right.getBoundingClientRect(); right.scrollTop = 0;
      const seen = [];
      for (const d of right.querySelectorAll('.dmath')) {
        const dr = d.getBoundingClientRect();
        if (dr.height === 0 || dr.top < vr.top || dr.bottom > vr.bottom) continue;
        // (the numbers: KaTeX's .katex-tag, an .eqn-num per numbered line (align), or a \\tag's .tag)
        const tags = [...d.querySelectorAll('.katex-tag .eqn-num, .katex-tag, .tag')].map((t) => t.getBoundingClientRect()).filter((t) => t.width > 0);
        // (the formula: every leaf element of the rendering outside the number, with a box)
        const bases = [...d.querySelectorAll('.katex-html *')].filter((x) => x.childElementCount === 0 && !x.closest('.katex-tag, .tag')).map((x) => x.getBoundingClientRect()).filter((x) => x.width > 0 && x.height > 0);
        const over = tags.some((t) => bases.some((x) => x.right > t.left + 0.5 && x.left < t.right - 0.5 && x.bottom > t.top && x.top < t.bottom));
        seen.push({ scroll: d.scrollWidth - d.clientWidth, tags: tags.length, bases: bases.length, over });
      }
      return seen; })()`;
    const stackCases = async (pw) => {
      const st = await ev(stackJs);
      if (st.box < 520) ok(st.stacked && st.lw >= st.box - 2 && st.rw >= st.box - 2, `B2-1@pane${pw}: under 520 px the source is above the preview, each the editor's full width`, st);
      else ok(st.side, `B2-1@pane${pw}: at 520 px or more the source and preview are side by side`, st);
      await sleep(300);
      const eq = await ev(eqJs);
      ok(eq.length > 0 && eq.some((e) => e.tags > 0) && eq.every((e) => e.scroll <= 2 && e.bases > 0 && !e.over), `O-1@pane${pw}: the display equations in view (at least one, with a number) need no sideways scroll (2 px of rounding allowed), and their numbers don't sit on the formula`, eq);
    };
    for (const pw of [320, 330, 460, 760]) {
      await size(1400); await sleep(400);
      await ev(`(() => { const st = document.createElement('style'); st.id = 'sbtest-pane'; st.textContent = 'body.has-artifact:not(.fullscreen) #artifacts { width: ${pw}px !important; }'; document.head.append(st); return true; })()`);
      await sleep(800);
      try {
        const got = await ev(`Math.round(document.querySelector('#artifacts').getBoundingClientRect().width)`);
        ok(got === pw, `A4/A8 pane@${pw}: the pane forced to ${pw} px`, { got });
        await stackCases(pw);
        await editorCases(`pane${pw}`);
      } finally {
        await ev(`(document.getElementById('sbtest-pane')?.remove(), true)`); await sleep(400);
      }
    }
    // (C-f, 1400: a notebook open beside the .tex in the same chat. The pane keeps every artifact's host, the others
    //  [hidden]. In this order: the notebook's tab shown, only its host has a box (C-f3) and its pane is as without
    //  this layout's rules (C-f2); then the .tex's tab back, only its host has a box (C-f1))
    {
      await size(1400); await sleep(500);
      const NB = "/notes/side.ipynb";
      const hosts = `[...document.querySelectorAll('#artifacts .pane-host')].map((h) => { const r = h.getBoundingClientRect(); return { tex: !!h.querySelector('.tex-host'), box: Math.round(r.width) * Math.round(r.height) }; })`;
      await call("workspace.create", { path: NB, content: docFor(NB, [{ code: "x = 1" }]), mode: "python" });
      await openNotebook(NB);
      await ev(`(${tabJs(NB)}.click(), true)`);
      await until(`!!document.querySelector('${PANE} .nb-root')`, 10000); await sleep(500);
      const shownNb = await ev(hosts);
      ok(shownNb.filter((h) => h.box > 0).length === 1 && shownNb.find((h) => h.box > 0)?.tex === false, "A4/A8 C-f3@1400: with the notebook shown, only its host has a box (the .tex's stays hidden)", shownNb);
      const nbBox = `(() => { const h = document.querySelector('${PANE}'), r = h.getBoundingClientRect(), b = h.closest('.pane-body'); return { w: Math.round(r.width), h: Math.round(r.height), range: b.scrollHeight - b.clientHeight }; })()`;
      const nbOn = await ev(nbBox);
      await ev(`(document.getElementById('tex-host-layout').disabled = true, true)`); await sleep(300);
      const nbOff = await ev(nbBox);
      await ev(`(document.getElementById('tex-host-layout').disabled = false, true)`); await sleep(300);
      ok(Math.abs(nbOn.w - nbOff.w) <= 1 && Math.abs(nbOn.h - nbOff.h) <= 1 && Math.abs(nbOn.range - nbOff.range) <= 1, "A4/A8 C-f2@1400: with the notebook shown, its pane is as without the LaTeX layout", { on: nbOn, off: nbOff });
      await ev(`(${tabJs(path)}.click(), true)`);
      await until(`!!document.querySelector('${PANE} .tex-embed')`, 10000); await sleep(500);
      const shown = await ev(hosts);
      ok(shown.filter((h) => h.box > 0).length === 1 && shown.find((h) => h.box > 0)?.tex === true, "A4/A8 C-f1@1400: back on the .tex, only its host has a box", shown);
    }
    await size(1280); await sleep(300);
  }

  // ======================================================================== ART-C2: the mount, held at its module's load
  if (want("mount")) {
    // (a) the file replaced while the mount waits: the pane lets go once it attaches, and nothing is written
    await freshPage();
    const P = "/notes/mount-a.ipynb";
    await call("workspace.create", { path: P, content: docFor(P, [{ code: "m = 0" }]), mode: "python" });
    const refA = await refOf(P);
    await hold("sagebrush-notebook.js");
    await artifactTurn(P);
    await untilHeld();
    await call("workspace.rename", { from: P, to: "/notes/mount-a-old.ipynb" });
    await call("workspace.create", { path: P, content: docFor(P, [{ code: "m = 'new'" }], {}, "new"), mode: "python" });
    await resume();
    await until(`document.querySelectorAll('${PANE} .nb-root .cell').length > 0`, 30000);
    await until(`/gone/.test(document.querySelector('#artifacts .pane-bar')?.className ?? '')`, 5000).catch(() => {});
    await typeInto(0, "  # late");
    await sleep(1500);
    const old = (await record(refA)).cells[0].code, now = (await readCells(P))[0].code, bar = await barText();
    ok(old === "m = 0" && now === "m = 'new'" && /gone/.test(bar), "a file replaced while its notebook was loading: the pane lets go when it attaches, and writes neither the old nor the new document", { old, now, bar });
    // (b) closed while the mount waits: nothing of it is made, and its late load lets go
    await freshPage();
    const Q = "/notes/mount-b.ipynb";
    await call("workspace.create", { path: Q, content: docFor(Q, [{ code: "print('B-RAN')" }]), mode: "python" });
    const w0 = workerCount();
    await hold("sagebrush-notebook.js");
    await artifactTurn(Q);
    await untilHeld();
    await until(`!!document.querySelector('#close')`);
    await ev(`document.querySelector('#close').click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 10000);
    await resume();
    await sleep(2500);
    const left = await ev(`({ roots: document.querySelectorAll('.nb-root').length, nbs: document.querySelectorAll('.sbnb').length, pops: document.querySelectorAll('.sbnb-menu, .sbnb-completer').length })`);
    ok(left.roots === 0 && left.nbs === 0 && left.pops === 0 && workerCount() === w0, "a notebook closed while its module was loading: nothing of it is made once the module arrives", { left, workers: workerCount() - w0 });
  }

  // ======================================================================== ART-C2: a save held at the workspace's lock
  if (want("admission")) {
    // Closing keeps what isn't saved (ART-C2 r3). (a) The workspace held by another tab: the edit's save waits; closing
    // can neither save nor copy in time, so the notebook stays, saying so; once the workspace is free, the waiting save
    // is refused where it would write, and Try again keeps the edit as a copy.
    const P = "/notes/held.ipynb";
    await call("workspace.create", { path: P, content: docFor(P, [{ code: "h = 0" }]), mode: "python" });
    const ref = await refOf(P);
    await openNotebook(P);
    await lockWorkspace();
    await typeInto(0, "  # held");
    await sleep(1000);
    await ev(`document.querySelector('#close').click()`);
    await until(`/couldn't be saved or kept/.test(document.querySelector('#artifacts .pane-bar')?.textContent ?? '')`, 15000).catch(() => {});
    const stayed = await ev(`({ open: document.body.classList.contains('has-artifact'), bar: document.querySelector('#artifacts .pane-bar')?.textContent ?? '', text: ${cellJs(0)}?.querySelector('textarea').value ?? null })`);
    // (BAC-8) kept open after a failed close: readable, selectable, Ctrl+C let through; typing and Run do nothing
    const wKept = workerCount();
    const kept = await readableKept(`${PANE} .nb-root .cell textarea`);
    await ev(`${cellJs(0)}?.querySelector('.runb')?.click()`);
    await sleep(800);
    const dl = await downloadCopy();
    const dlCells = (() => { try { return JSON.parse(dl.text).cells.map((c) => [c.cell_type, [].concat(c.source).join("")]); } catch { return null; } })();
    const shownCells = await ev(`[...document.querySelectorAll('${PANE} .nb-root .cell')].map((c) => c.querySelector('textarea').value)`);
    ok(dl?.name === "held (copy).ipynb" && JSON.stringify(dlCells?.map((c) => c[1])) === JSON.stringify(shownCells), "Download a copy, after a failed close: an .ipynb of exactly the notebook it kept frozen", { name: dl?.name, dlCells, shownCells });
    ok(stayed.open && kept.inert === false && kept.focused && kept.selected > 0 && kept.copy === "let through" && kept.unchanged && workerCount() === wKept && !/\[\d+\]/.test(await ev(`${cellJs(0)}?.querySelector('.n').textContent ?? ''`)), "a notebook kept open after a failed close is readable (not inert), selectable and copyable (Ctrl+C), and typing and Run do nothing", { kept, workers: workerCount() - wKept });
    await ev(`window.__release()`);
    await sleep(1500);
    const rec = (await record(ref)).cells[0].code;
    await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent === 'Try again')?.click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 10000).catch(() => {});
    const copy = await readCells("/notes/held (copy).ipynb").then((c) => c[0].code, (e) => "no copy: " + e.message);
    const closed = !(await ev(`document.body.classList.contains('has-artifact')`));
    ok(stayed.open && /couldn't be saved or kept/.test(stayed.bar) && stayed.text === "h = 0  # held" && rec === "h = 0" && copy === "h = 0  # held" && closed, "closing while the workspace is busy: the notebook stays with its edit, the waiting save is refused where it would write, Try again keeps the edit as a copy", { stayed, rec, copy, closed });

    // (a2, the correctness review's r5 item) a Markdown cell's editor already open when a close fails: Alt+ArrowUp/Down in it change
    // nothing (the order stays), the download has the order shown, and Try again copies that order
    const O2 = "/notes/held-md.ipynb";
    await call("workspace.create", { path: O2, content: docFor(O2, [{ type: "markdown", code: "# first" }, { code: "second = 2" }]), mode: "python" });
    await openNotebook(O2);
    await ev(`(() => { const m = ${cellJs(0)}.querySelector('.mdout'); m.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return true; })()`);
    await until(`${cellJs(0)}.classList.contains('blocks')`, 5000).catch(() => {});
    const opened = await ev(`${cellJs(0)}.classList.contains('blocks')`);
    await lockWorkspace();
    await typeInto(1, "  # edit");
    await sleep(800);
    await ev(`document.querySelector('#close').click()`);
    await until(`/couldn't be saved or kept/.test(document.querySelector('#artifacts .pane-bar')?.textContent ?? '')`, 15000).catch(() => {});
    const order = () => ev(`[...document.querySelectorAll('${PANE} .nb-root .cell')].map((c) => c.classList.contains('markdown') ? 'md' : c.querySelector('textarea').value)`);
    // (kept open? if the close didn't fail (a control changing closing), there is nothing to press keys in: this check
    // fails alone, and the workspace is freed and the pane closed for what follows)
    const keptA2 = await ev(`document.body.classList.contains('has-artifact') && /couldn't be saved or kept/.test(document.querySelector('#artifacts .pane-bar')?.textContent ?? '')`);
    let a2 = { opened, keptA2 };
    if (keptA2) {
      const before = await order();
      // (into the open Markdown editor's block, as a person would: a real click on it, which the kept state lets through)
      const at = await ev(`(() => { const c = ${cellJs(0)}; const blk = c?.querySelector('.body > :first-child:not(.ed)') ?? c?.querySelector('.body'); if (!blk) return null; const r = blk.getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top + Math.min(12, r.height / 2) }; })()`);
      if (at) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
      await sleep(300);
      const inEditor = await ev(`(() => { const a = document.activeElement, c = ${cellJs(0)}; return !!a && !!c && c.contains(a) && !a.closest('.ed'); })()`);
      for (const key of ["ArrowDown", "ArrowUp", "ArrowDown"]) await send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: key === "ArrowUp" ? 38 : 40, modifiers: 1 }).then(() => send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: key === "ArrowUp" ? 38 : 40, modifiers: 1 }));
      await sleep(500);
      const afterKeys = await order();
      const dl2 = await downloadCopy();
      const dlOrder = (() => { try { return JSON.parse(dl2.text).cells.map((c) => c.cell_type === "markdown" ? "md" : [].concat(c.source).join("")); } catch { return null; } })();
      a2 = { ...a2, inEditor, before, afterKeys, dlOrder };
    }
    await ev(`window.__release?.()`);
    await sleep(1500);
    if (keptA2) await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent === 'Try again')?.click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 10000).catch(() => {});
    if (await ev(`document.body.classList.contains('has-artifact')`)) await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent === 'Close without keeping')?.click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 5000).catch(() => {});
    a2.copy2 = await readCells("/notes/held-md (copy).ipynb").then((c) => c.map((x) => x.type === "markdown" ? "md" : x.code), (e) => "no copy: " + e.message);
    const want = JSON.stringify(["md", "second = 2  # edit"]);
    ok(a2.opened && a2.keptA2 && a2.inEditor && JSON.stringify(a2.before) === want && JSON.stringify(a2.afterKeys) === want && JSON.stringify(a2.dlOrder) === want && JSON.stringify(a2.copy2) === want, "after a failed close, Alt+ArrowUp/Down in an open Markdown editor move nothing: the order shown, downloaded and copied on Try again is the same", a2);

    // (b) An edit pending when the file goes to Trash, then closed without Save as a copy: the edit is kept as a copy.
    const T = "/notes/letgo-close.ipynb";
    await call("workspace.create", { path: T, content: docFor(T, [{ code: "t = 0" }]), mode: "python" });
    const refT = await refOf(T);
    await openNotebook(T);
    await typeInto(0, "  # pending");
    await call("workspace.remove", { path: T });
    await until(`/gone/.test(document.querySelector('#artifacts .pane-bar')?.className ?? '')`, 5000).catch(() => {});
    await ev(`document.querySelector('#close').click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {});
    const recT = (await record(refT)).cells[0].code;
    const copyT = await readCells("/notes/letgo-close (copy).ipynb").then((c) => c[0].code, (e) => "no copy: " + e.message);
    ok(recT === "t = 0" && copyT === "t = 0  # pending", "a notebook let go (Trash) with an edit pending, closed without Save as a copy: the edit is kept as a copy, the trashed one unchanged", { recT, copyT });

    // (c) A save refused with a resolved "not saved" (the workspace's fence moved), during close: kept as a copy.
    const F = "/notes/refused-close.ipynb";
    await call("workspace.create", { path: F, content: docFor(F, [{ code: "f = 0" }]), mode: "python" });
    const refF = await refOf(F);
    await openNotebook(F);
    const fence0 = await record(FENCE);
    await typeInto(0, "  # refused");
    await putRecord({ ...(fence0 ?? { id: FENCE, workspace: "test", phase: "ok", step: 1 }), generation: (fence0?.generation ?? 0) + 1 });
    await ev(`document.querySelector('#close').click()`);
    // (the copy may be refused too while the fence is moved: then the notebook stays, and is kept once it is back)
    const outcome = await Promise.race([
      until(`!document.body.classList.contains('has-artifact')`, 15000).then(() => "closed"),
      until(`/couldn't be saved or kept/.test(document.querySelector('#artifacts .pane-bar')?.textContent ?? '')`, 15000).then(() => "stayed"),
    ]).catch(() => "neither");
    if (fence0) await putRecord(fence0);
    if (outcome === "stayed") {
      await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent === 'Try again')?.click()`);
      await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {});
    }
    const recF = (await record(refF)).cells[0].code;
    const copyF = await readCells("/notes/refused-close (copy).ipynb").then((c) => c[0].code, (e) => "no copy: " + e.message);
    ok(outcome !== "neither" && recF === "f = 0" && copyF === "f = 0  # refused", "a save refused during close with a resolved not-saved: the edit is kept as a copy, the original unchanged", { outcome, recF, copyF });
    // (d, ART-C2a r4) only a cell's metadata changed ("Run only by hand"), pending when the file goes to Trash, then
    // closed: the change is content, so it is kept as a copy (tried again if its save beat the Trash)
    let metaDone = false;
    for (let attempt = 1; attempt <= 3 && !metaDone; attempt++) {
      const M = `/notes/meta-only-${attempt}.ipynb`;
      await call("workspace.create", { path: M, content: docFor(M, [{ code: "m = 0" }]), mode: "python" });
      const refM = await refOf(M);
      await openNotebook(M);
      await ev(`${cellJs(0)}.querySelector('[data-a="menu"]').click()`);
      await ev(`[...document.querySelectorAll('.sbnb-menu')].find((x) => !x.hidden).querySelector('[data-m="manual"]').click()`);
      await call("workspace.remove", { path: M });
      await until(`/gone/.test(document.querySelector('#artifacts .pane-bar')?.className ?? '')`, 5000).catch(() => {});
      const saved = (await record(refM)).cells[0].metadata?.sagebrush?.manual === true;
      if (saved && attempt < 3) { console.log(`     (meta-only: its save beat the Trash: again)`); await ev(`document.querySelector('#close').click()`); await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {}); continue; }
      metaDone = true;
      await ev(`document.querySelector('#close').click()`);
      await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {});
      const copy = await call("workspace.read", { path: M.replace(".ipynb", " (copy).ipynb") }).then((r) => r.content.json.cells[0], (e) => "no copy: " + e.message);
      ok(!saved && copy?.metadata?.sagebrush?.manual === true && copy.code === "m = 0", "only a cell's metadata changed, then let go and closed: the change is kept as a copy", { saved, copy });
    }
    // (e, ART-C2a r4) a copy keeps the whole notebook: its metadata (seed, autorun) and a Markdown cell's attachments
    const A = "/notes/meta-copy.ipynb";
    const tagA = tagOf(A);
    await call("workspace.create", { path: A, content: { json: { mode: "python", autorun: "always", seed: "s-42", cells: [{ id: `${tagA}0`, type: "markdown", code: "![x](attachment:x.png)", attachments: { "x.png": { "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" } } }, { id: `${tagA}1`, code: "a = 1" }] } }, mode: "python" });
    const recA = await record(await refOf(A));
    await openNotebook(A);
    await typeInto(1, "  # edit");
    await call("workspace.remove", { path: A });
    await until(`/gone/.test(document.querySelector('#artifacts .pane-bar')?.className ?? '')`, 5000).catch(() => {});
    await ev(`document.querySelector('#close').click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {});
    const copyA = await call("workspace.read", { path: "/notes/meta-copy (copy).ipynb" }).then((r) => r.content.json, (e) => ({ error: e.message }));
    ok(recA?.seed === "s-42" && !!recA?.cells?.[0]?.attachments && copyA.seed === "s-42" && copyA.autorun === "always" && !!copyA.cells?.[0]?.attachments?.["x.png"] && copyA.cells?.[1]?.code === "a = 1  # edit", "a recovery copy keeps the whole notebook: its seed and autorun, a Markdown cell's attachments, and the edit", { before: { seed: recA?.seed, att: !!recA?.cells?.[0]?.attachments }, copy: { seed: copyA.seed, autorun: copyA.autorun, att: Object.keys(copyA.cells?.[0]?.attachments ?? {}), code: copyA.cells?.[1]?.code, error: copyA.error } });

    // (f, ART-C2b r4) while a close waits for its copy (the workspace busy), the notebook is frozen: typing, its Run
    // button and Shift+Enter change and run nothing; once the copy is made it closes, with the content it showed
    const Z = "/notes/frozen.ipynb";
    await call("workspace.create", { path: Z, content: docFor(Z, [{ code: "z = 0" }, { code: "print('Z-RAN')" }]), mode: "python" });
    const refZ = await refOf(Z);
    await openNotebook(Z);
    const w0 = workerCount();
    await lockWorkspace();
    await typeInto(0, "  # before");
    await ev(`document.querySelector('#close').click()`);
    await sleep(1500);
    const during = await ev(`({ inert: !!document.querySelector('${PANE} .nb-root')?.inert, said: document.querySelector('${PANE} .saved')?.textContent })`);
    await poke(0, " # late");
    await poke(1, "");
    const shownZ = await ev(`${cellJs(0)}?.querySelector('textarea').value ?? null`);
    await sleep(3000);
    await ev(`window.__release()`);
    await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {});
    const copyZ = await readCells("/notes/frozen (copy).ipynb").then((c) => c, (e) => "no copy: " + e.message);
    const recZ = (await record(refZ)).cells[0].code;
    ok(during.inert && during.said === "Closing…" && shownZ === "z = 0  # before" && copyZ?.[0]?.code === "z = 0  # before" && !(copyZ?.[1]?.outputs ?? []).length && workerCount() === w0 && recZ === "z = 0", "while a close waits for its copy the notebook is frozen (no typing, no Run, no Shift+Enter); it closes with what it showed, kept as a copy", { during, shownZ, copy: Array.isArray(copyZ) ? copyZ.map((c) => [c.code, (c.outputs ?? []).length]) : copyZ, workers: workerCount() - w0, recZ });

    // (g, ART-C2b r4) the same while the close waits for the store's read: frozen, and its edit saved before it closes
    const Y = "/notes/frozen-read.ipynb";
    await call("workspace.create", { path: Y, content: docFor(Y, [{ code: "y = 0" }]), mode: "python" });
    const refY = await refOf(Y);
    await openNotebook(Y);
    await typeInto(0, "  # before");
    await holdStore(3500);
    await ev(`document.querySelector('#close').click()`);
    await sleep(800);
    const duringY = await ev(`({ inert: !!document.querySelector('${PANE} .nb-root')?.inert, said: document.querySelector('${PANE} .saved')?.textContent })`);
    await poke(0, " # late");
    const shownY = await ev(`${cellJs(0)}?.querySelector('textarea').value ?? null`);
    await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => {});
    await sleep(500);
    const recY = (await record(refY)).cells[0].code;
    const copyY = await readCells("/notes/frozen-read (copy).ipynb").then((c) => c[0].code, () => null);
    ok(duringY.inert && duringY.said === "Closing…" && shownY === "y = 0  # before" && (recY === "y = 0  # before" || copyY === "y = 0  # before") && recY !== "y = 0  # before # late" && copyY !== "y = 0  # before # late", "while a close waits for the store's read the notebook is frozen; what it showed is saved (or kept), nothing typed later", { duringY, shownY, recY, copyY });
    await freshPage();
  }

  // ======================================================================== ART-C3, C4: file artifacts
  if (want("files")) {
    const P = "/notes/f.py";
    await call("workspace.create", { path: P, content: { text: "a = 1\n" } });
    await artifactTurn(P);
    await editHere();
    await until(`!!document.querySelector('${PANE} textarea.code-edit') && document.querySelector('${PANE} .saved').textContent === 'Saved'`);
    await ev(`(() => { const t = document.querySelector('${PANE} textarea.code-edit'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
    await send("Input.insertText", { text: "# mine\n" });
    await sleep(1500);
    const r1 = await call("workspace.read", { path: P });
    ok(r1.content.text === "a = 1\n# mine\n", "a file artifact's edit is saved, with its base", r1.content);
    await call("workspace.write", { path: P, content: { text: "a = 2\n" }, base: r1.rev });
    await send("Input.insertText", { text: "# more\n" });
    await sleep(1500);
    const r2 = await call("workspace.read", { path: P });
    const said = await savedText();
    const kept = await ev(`document.querySelector('${PANE} textarea.code-edit').value`);
    await ev(`document.querySelector('#close').click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 10000);
    await sleep(1500);
    const copy = await call("workspace.read", { path: "/notes/f (copy).py" }).then((r) => r.content.text, (e) => "no copy: " + e.message);
    ok(r2.content.text === "a = 2\n" && /changed or replaced elsewhere/.test(said) && kept === "a = 1\n# mine\n# more\n" && copy === kept, "a change made since is never written over: the person's text stays, and is kept as a copy when the pane closes", { file: r2.content.text, said, kept, copy });
    // (ART-C3 r3) another file put at the path, at the same revision: the old pane's write is refused (the file's identity),
    // and the agent is given another number for it than it had for the first (workspace/given.ts)
    const R = "/notes/r.py";
    await call("workspace.create", { path: R, content: { text: "old\n" } });
    await artifactTurn(R);
    await editHere();
    await until(`!!document.querySelector('${PANE} textarea.code-edit') && document.querySelector('${PANE} .saved').textContent === 'Saved'`);
    const stored = async () => { const [fid, rev] = (await ev(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").versions([${JSON.stringify(R)}]).then((v) => v[0].version)`)).split(":"); return { fid, rev }; };
    const was = await stored(), revOld = (await call("workspace.read", { path: R })).rev;
    await call("workspace.rename", { from: R, to: "/notes/r-old.py" });
    await call("workspace.create", { path: R, content: { text: "new\n" } });
    const now = await stored(), revNew = (await call("workspace.read", { path: R })).rev;
    await ev(`(() => { const t = document.querySelector('${PANE} textarea.code-edit'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
    await send("Input.insertText", { text: "# mine\n" });
    await sleep(1500);
    const atR = (await call("workspace.read", { path: R })).content.text;
    const saidR = await savedText();
    ok(was.rev === now.rev && was.fid !== now.fid && atR === "new\n" && /replaced|changed/.test(saidR), "another file at the path, at the same revision: the old pane's write is refused, the new file unchanged", { was, now, atR, saidR });
    ok(revOld !== revNew, "…and the agent is given another number for it", { revOld, revNew });
    await ev(`document.querySelector('#close').click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {});

    // (ART-C4 r3) writes queued while the workspace is busy, then the pane closed: none of them is written after, and the
    // latest text is kept (the pane stays until it can be: Try again)
    const queued = async (Q, latex) => {
      await call("workspace.create", { path: Q, content: { text: "q = 1\n" } });
      await artifactTurn(Q);
      const box = latex ? `${PANE} .tex-left textarea` : `${PANE} textarea.code-edit`;
      if (!latex) await editHere();
      await until(`!!document.querySelector('${box}') && document.querySelector('${PANE} .saved').textContent === 'Saved'`, 20000);
      await lockWorkspace();
      const type = async (t) => {
        await ev(`(() => { const x = document.querySelector('${box}'); x.focus(); x.setSelectionRange(x.value.length, x.value.length); })()`);
        await send("Input.insertText", { text: t });
      };
      await type("# one\n");
      await sleep(1200);
      await type("# two\n");
      if (!latex) await sleep(1200); // (a second write queued; with LaTeX, closed within the editor's debounce)
      await ev(`document.querySelector('#close').click()`);
      await until(`/couldn't be saved or kept/.test(document.querySelector('#artifacts .pane-bar')?.textContent ?? '')`, 15000).catch(() => {});
      const bar = await barText();
      const kept = latex ? null : await readableKept(`${PANE} textarea.code-edit`);
      const shownText = await ev(`document.querySelector('${latex ? `${PANE} .tex-left textarea` : `${PANE} textarea.code-edit`}')?.value ?? null`);
      const dl = await downloadCopy();
      await ev(`window.__release()`);
      await sleep(2000);
      const file = (await call("workspace.read", { path: Q })).content.text;
      await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent === 'Try again')?.click()`);
      await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {});
      const copy = await call("workspace.read", { path: Q.replace(/(\.[a-z]+)$/, " (copy)$1") }).then((r) => r.content.text, (e) => "no copy: " + e.message);
      return { bar, file, copy, kept, shownText, dl, closed: !(await ev(`document.body.classList.contains('has-artifact')`)) };
    };
    const qa = await queued("/notes/queued.py", false);
    ok(/couldn't be saved or kept/.test(qa.bar) && qa.file === "q = 1\n" && qa.copy === "q = 1\n# one\n# two\n" && qa.closed, "file writes queued behind a busy workspace, then closed: nothing is written after the close, the latest text is kept as a copy", qa);
    ok(qa.dl?.name === "queued (copy).py" && qa.dl.text === qa.shownText && qa.shownText === "q = 1\n# one\n# two\n", "Download a copy of a file, after a failed close: exactly the text it kept frozen", { dl: qa.dl, shown: qa.shownText });
    ok(qa.kept && qa.kept.inert === false && qa.kept.selected > 0 && qa.kept.copy === "let through" && qa.kept.unchanged, "a file kept open after a failed close is readable (not inert), selectable and copyable (Ctrl+C), and typing does nothing", qa.kept);
    // (ART-C2b/C4 r4) while a file's close waits for its copy, its editor is frozen: typing changes nothing; it closes
    // with what it showed, kept as a copy
    const frozenFile = async (Q, latex) => {
      await call("workspace.create", { path: Q, content: { text: "f = 1\n" } });
      await artifactTurn(Q);
      const box = latex ? `${PANE} .tex-left textarea` : `${PANE} textarea.code-edit`;
      if (!latex) await editHere();
      await until(`!!document.querySelector('${box}') && document.querySelector('${PANE} .saved').textContent === 'Saved'`, 20000);
      await lockWorkspace();
      const type = async (t) => {
        await ev(`(() => { const x = document.querySelector('${box}'); x?.focus(); x?.setSelectionRange(x.value.length, x.value.length); })()`);
        await send("Input.insertText", { text: t });
      };
      await type("# before\n");
      if (!latex) await sleep(1200);
      await ev(`document.querySelector('#close').click()`);
      await sleep(1500);
      const during = await ev(`({ inert: !!document.querySelector('${PANE} .file-body')?.inert, said: document.querySelector('${PANE} .saved')?.textContent })`);
      await type("# late\n");
      const shown = await ev(`document.querySelector('${box}')?.value ?? null`);
      await sleep(3000);
      await ev(`window.__release()`);
      await until(`!document.body.classList.contains('has-artifact')`, 12000).catch(() => {});
      const copy = await call("workspace.read", { path: Q.replace(/(\.[a-z]+)$/, " (copy)$1") }).then((r) => r.content.text, (e) => "no copy: " + e.message);
      return { during, shown, copy, file: (await call("workspace.read", { path: Q })).content.text };
    };
    const fz = await frozenFile("/notes/frozen.py", false);
    ok(fz.during.inert && fz.during.said === "Closing…" && fz.shown === "f = 1\n# before\n" && fz.copy === "f = 1\n# before\n" && fz.file === "f = 1\n", "while a file's close waits for its copy its editor is frozen (typing changes nothing); it closes with what it showed, kept as a copy", fz);
    if (LATEX && !TEXFRAME) {
      const fl = await frozenFile("/notes/frozen.tex", true);
      ok(fl.during.inert && fl.shown === "f = 1\n# before\n" && fl.copy === "f = 1\n# before\n" && fl.file === "f = 1\n", "a LaTeX file closed within its debounce while the workspace is busy: frozen, it closes with what it showed, kept as a copy", fl);
    }
    if (LATEX && !TEXFRAME) {
      const ql = await queued("/notes/queued.tex", true);
      ok(/couldn't be saved or kept/.test(ql.bar) && ql.file === "q = 1\n" && ql.copy === "q = 1\n# one\n# two\n" && ql.closed, "a LaTeX file closed within its editor's debounce while the workspace is busy: nothing is written after the close, the latest text is kept as a copy", ql);
    }
    if (LATEX && !TEXFRAME) {
      // (no editor until the file and its revision are read: here the LaTeX module is held)
      await freshPage();
      const T = "/notes/g.tex";
      await call("workspace.create", { path: T, content: { text: "Hello.\n" } });
      await hold("sagebrush-latex.js");
      await artifactTurn(T);
      await untilHeld();
      const before = await ev(`({ ta: document.querySelectorAll('${PANE} textarea').length, ed: !!document.querySelector('${PANE} .tex-embed'), said: document.querySelector('${PANE} .saved')?.textContent })`);
      await resume();
      await until(`!!document.querySelector('${PANE} .tex-embed')`, 20000);
      ok(before.ta === 0 && !before.ed && before.said === "Loading…", "a .tex artifact offers no editing until its file and revision are read", before);
      // (ART-C4) closed during the editor's own debounce, its preview running: the edit is saved, the editor destroyed
      await until(`document.querySelector('${PANE} .saved').textContent === 'Saved'`);
      await sleep(1500);
      const lw = live("sagebrush-latex-worker.js");
      await ev(`(() => { const t = document.querySelector('${PANE} .tex-left textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
      await send("Input.insertText", { text: "Bye.\n" });
      await ev(`document.querySelector('#close').click()`);
      await until(`!document.body.classList.contains('has-artifact')`, 10000);
      await sleep(2000);
      const text = (await call("workspace.read", { path: T })).content.text;
      ok(lw >= 1 && live("sagebrush-latex-worker.js") === 0 && text === "Hello.\nBye.\n", "a LaTeX artifact closed during its editor's debounce: the last edit is saved and the editor and its worker are gone", { workersBefore: lw, workersAfter: live("sagebrush-latex-worker.js"), text });
    }
  }

  // ======================================================================== ART-C5: each notebook's bar is its own
  // ======================================================================== a board the agent made: a card, Open in its own tab
  if (want("board")) {
    const BOARD = { title: "Primes", nodes: [{ id: "c", title: "A product", code: "print(6 * 7)" }], edges: [] };
    await call("workspace.create", { path: "/notes/primes.board.json", content: { json: BOARD } });
    const bt = `t${++turnN}`;
    event(bt, { type: "turn_started" });
    event(bt, { type: "artifact", id: "/notes/primes.board.json", kind: "board", title: "primes.board.json", path: "/notes/primes.board.json", body: "" });
    event(bt, { type: "turn_finished", outcome: "completed" });
    const card = `${PANE} .board-made`;
    ok(await until(`/ made primes\\.board\\.json$/.test(document.querySelector('${card} .who')?.textContent ?? '')`, 15000), "a board the agent wrote shows as a card: \"<agent> made primes.board.json\"", await ev(`document.querySelector('${card}')?.textContent ?? null`));
    ok(await until(`/^\\/board\\/\\?doc=local:[0-9a-f]+$/.test(document.querySelector('${card} .open-board')?.getAttribute('href') ?? '')`, 10000), "…its Open is a link to the board page, by the board's id", await ev(`document.querySelector('${card} .open-board')?.getAttribute('href') ?? null`));
    ok(await ev(`(() => { const a = document.querySelector('${card} .open-board'); return a.tagName === 'A' && a.target === '_blank' && a.rel === 'noopener' && !a.hasAttribute('aria-disabled'); })()`), "…in a tab of its own (a link: the person's click opens it)");
    ok(await ev(`!document.querySelector('${PANE} .nb-root') && !document.querySelector('${PANE} .file-body') && document.querySelector('${PANE} .board-source').hidden`), "…not the board's JSON, which is behind View source");
    // (the pane's Copy, before View source was ever pressed: the board's JSON, not an empty text)
    await ev(`(() => { window.__bclip = []; navigator.clipboard.writeText = (t) => (window.__bclip.push(t), Promise.resolve()); return true; })()`);
    await ev(`document.querySelector('.pane-head #copy').click()`);
    ok(await until(`window.__bclip.length === 1 && /print\\(6 \\* 7\\)/.test(window.__bclip[0])`, 10000), "…its Copy, before View source, copies the board's JSON", await ev(`window.__bclip`));
    await ev(`document.querySelector('${card} .view-source').click()`);
    ok(await until(`!document.querySelector('${PANE} .board-source').hidden && /print\\(6 \\* 7\\)/.test(document.querySelector('${PANE} .board-source').textContent) && document.querySelector('${card} .view-source').textContent === 'Hide source'`, 5000), "View source shows its JSON, as the workspace has it");
    await ev(`document.querySelector('${card} .view-source').click()`);
    ok(await ev(`document.querySelector('${PANE} .board-source').hidden && document.querySelector('${card} .view-source').textContent === 'View source'`), "…and Hide source hides it");
    // (the person's click: the mouse, at Open's centre; a scripted click() isn't a user gesture)
    const at = await ev(`(() => { const r = document.querySelector('${card} .open-board').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    let tab = null;
    for (let i = 0; i < 100 && !tab; i++) { tab = (await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json()).find((x) => x.type === "page" && /\/board\/\?doc=local:/.test(x.url)) ?? null; if (!tab) await sleep(100); }
    ok(!!tab, "Open opens the board page in a tab of its own", tab?.url);
    if (tab) {
      const s2 = new WebSocket(tab.webSocketDebuggerUrl);
      await new Promise((r, j) => { s2.onopen = r; s2.onerror = j; });
      let k = 0; const w2 = new Map();
      s2.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && w2.has(m.id)) { w2.get(m.id)(m.result); w2.delete(m.id); } };
      const ev2 = (expression) => new Promise((r) => { const id = ++k; w2.set(id, r); s2.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); }).then((r) => r?.result?.value);
      let shows = false;
      for (const t = Date.now(); !shows && Date.now() - t < 90000; await sleep(200)) shows = !!(await ev2(`window.sagebrush?.board?.outputs?.().then((os) => os.some((o) => /42/.test(String(o.output)))).catch(() => false) ?? false`));
      ok(shows && (await ev2("window.sagebrush.board.snapshot().doc.title")) === "Primes", "…the agent's board, its code run there", await ev2("window.sagebrush?.board?.snapshot?.()?.doc?.title ?? null"));
      s2.close();
      await send("Target.closeTarget", { targetId: tab.id });
    }
    // (a board removed since the agent wrote it: said, with no Open)
    await call("workspace.create", { path: "/notes/gone.board.json", content: { json: { title: "Gone", nodes: [], edges: [] } } });
    await call("workspace.remove", { path: "/notes/gone.board.json" });
    const gt = `t${++turnN}`;
    event(gt, { type: "turn_started" });
    event(gt, { type: "artifact", id: "/notes/gone.board.json", kind: "board", title: "gone.board.json", path: "/notes/gone.board.json", body: "" });
    event(gt, { type: "turn_finished", outcome: "completed" });
    ok(await until(`/made gone\\.board\\.json/.test(document.querySelector('${card} .who')?.textContent ?? '') && /Couldn't find this board in your files\\./.test(document.querySelector('${card}').textContent) && !document.querySelector('${card} .open-board')`, 15000), "a board removed since: said, with no Open", await ev(`document.querySelector('${card}')?.textContent ?? null`));
  }

  if (want("bars")) {
    const A = "/notes/bar-a.ipynb", B = "/notes/bar-b.ipynb";
    await call("workspace.create", { path: A, content: docFor(A, [{ code: "who = 'A'" }]), mode: "python" });
    await call("workspace.create", { path: B, content: docFor(B, [{ code: "who = 'B'" }]), mode: "python" });
    await openNotebook(A);
    await openNotebook(B);
    await call("workspace.remove", { path: A }); // (A, hidden, goes to Trash)
    await sleep(1000);
    const onB = await barText();
    await ev(`${tabJs(A)}.click()`);
    await sleep(300);
    const onA = await barText();
    await ev(`[...document.querySelectorAll('#artifacts .pane-bar button')].find((b) => b.textContent.startsWith('Save as a copy'))?.click()`);
    // (the copy is made through the workspace: waited for, up to 8 s)
    let copy = "no copy";
    for (let t = Date.now(); Date.now() - t < 8000; await sleep(200)) {
      copy = await readCells("/notes/bar-a (copy).ipynb").then((c) => c[0].code, (e) => "no copy: " + e.message);
      if (!copy.startsWith("no copy")) break;
    }
    await ev(`${tabJs(B)}.click()`);
    await sleep(300);
    const backOnB = await barText();
    const strip = await ev(`(() => { const b = document.querySelector('#artifacts .pane-bar'); return { display: getComputedStyle(b).display, role: b.getAttribute('role'), cls: b.className, h: b.getBoundingClientRect().height }; })()`);
    ok(strip.display === "none" && strip.role === null && strip.cls === "pane-bar" && strip.h === 0, "with no bar to show, the bar takes no room and has no kind or alert role (after another notebook's warning)", strip);
    ok(onB === "" && /gone/.test(onA) && copy === "who = 'A'" && backOnB === "", "a hidden notebook's warning waits for it: shown with its own Save as a copy when it is selected (copying it), and not over the other", { onB, onA, copy, backOnB });
  }

  // ======================================================================== ART-C6: leaving a thread with a running cell asks
  if (want("navigate")) {
    const P = "/notes/nav.ipynb";
    await call("workspace.create", { path: P, content: docFor(P, [{ code: "import time\nfor i in range(1200):\n    time.sleep(0.05)" }]), mode: "python" });
    await openNotebook(P);
    await ev(`${cellJs(0)}.querySelector('.runb').click()`);
    await until(`${cellJs(0)}.classList.contains('running')`, 120000);
    const asks = async (how, answer) => {
      await ev(how);
      const asked = await until(`document.querySelector('#close-running').open`, 3000).then(() => true, () => false);
      if (asked) await ev(`document.querySelector('#close-running').close(${JSON.stringify(answer)})`);
      await sleep(400);
      return asked;
    };
    const newAsks = await asks(`document.querySelector('#new').click()`, "cancel");
    const keptNew = await ev(`!!${cellJs(0)} && ${cellJs(0)}.classList.contains('running')`);
    const otherAsks = await asks(`document.querySelector('#threads .thread:not(.on)').click()`, "cancel");
    const keptOther = await ev(`!!${cellJs(0)} && ${cellJs(0)}.classList.contains('running')`);
    const stopAsks = await asks(`document.querySelector('#new').click()`, "stop");
    await sleep(1500);
    const after = await ev(`({ roots: document.querySelectorAll('.nb-root').length, empty: !!document.querySelector('[data-try]')?.offsetParent })`);
    ok(newAsks && keptNew && otherAsks && keptOther && stopAsks && after.roots === 0 && after.empty, "New chat and another thread ask first while a cell runs: Cancel keeps it running, Stop and close leaves", { newAsks, keptNew, otherAsks, keptOther, stopAsks, after });
    await converse();
  }

  // ======================================================================== A12 step 1: an agent's edit by cell
  // (cases E1-E20 of a review evidence folder + r2.2; whole JSON read from the store)
  if (want("edit")) {
    // E17 (page, an old helper): no notebook.edit in its hello, so notebooks are written whole as before, and the page
    // takes no notebook.edit from it
    {
      const P0 = "/notes/e17.ipynb";
      await call("workspace.create", { path: P0, content: docFor(P0, [{ code: "1" }]), mode: "python" });
      const w = await write(P0, [{ code: "2" }]).then(() => "written", (e) => e.code ?? e.message);
      const r0 = await call("workspace.read", { path: P0 });
      const ed = await call("notebook.edit", { conversation: conv, path: P0, ref: "x", base: r0.rev, set: [{ id: r0.content.json.cells[0].id, source: "3" }], was: {} }).then(() => "answered", (e) => e.message);
      ok(w === "written" && /not a verb/.test(ed) && r0.ref === undefined, "E17: with an old helper (no notebook.edit) a notebook is written whole as today, no ref is read, and no edit is taken", { w, ed });
    }
    FEATURES = true;
    await ev(`document.querySelector('#new')?.click()`);
    await sleep(700);
    // (May run code off: these notebooks are made for their edits, never run by themselves)
    await pair({ run: false });
    ok(notes.some((m) => m.method === "page.features" && m.params?.features?.includes("notebook.edit")), "with a helper that says notebook.edit, the page offers it once granted (page.features)");
    await converse();
    let turn = `t${++turnN}`;
    event(turn, { type: "turn_started" });
    // (a new running turn, after one finished: what the following cases' edits come from)
    const newTurn = () => { turn = `t${++turnN}`; event(turn, { type: "turn_started" }); };
    // a notebook with outputs: c0 and c1 code (each its output), c2 markdown; ids tagged so its record is found
    let made = 0;
    const refs = new Map();
    // (form: the notebook's own form, cellForm, as a document it saved: so a save keeps it byte for byte)
    const mk = async (cells0, { form = false } = {}) => {
      const path = `/notes/edit-${++made}.ipynb`, tag = tagOf(path);
      const cells0f = (cells0 ?? [
        { code: "x = 1", outputs: [{ output_type: "stream", name: "stdout", text: "A\n" }], n: 1 },
        { code: "print(2)", outputs: [{ output_type: "stream", name: "stdout", text: "B\n" }], n: 2 },
        { type: "markdown", code: "# heading" },
      ]).map((c, i) => ({ id: `${tag}${i}`, type: c.type ?? "code", ...c }));
      const cells = form ? cells0f.map(cellForm) : cells0f;
      await call("workspace.create", { path, content: { json: { mode: "python", cells } }, mode: "python" });
      refs.set(path, await refOf(path)); // (found by its first cell now: an insert first changes that)
      return { path, ids: cells.map((c) => c.id) };
    };
    const open = (path) => openNotebook(path, { finish: false, turn });
    // (another tab's long readwrite on a store, holding the page's reads and writes of it for ms: "notebooks" in
    // "sagebrush", or "entries" in "sagebrush-workspace", the index a stat reads)
    const holdDb = (db, store, ms) => ev(`(() => { const r = indexedDB.open(${JSON.stringify(db)}); r.onsuccess = () => { const d = r.result, t = d.transaction(${JSON.stringify(store)}, "readwrite"), st = t.objectStore(${JSON.stringify(store)}), end = Date.now() + ${ms}; const spin = () => { if (Date.now() < end) st.get("__hold__").onsuccess = spin; }; spin(); t.oncomplete = () => d.close(); }; return true; })()`);
    const readOf = async (path) => {
      const r = await call("workspace.read", { path });
      return { ref: r.ref, base: r.rev, cells: r.content.json.cells, was: Object.fromEntries(r.content.json.cells.map((c) => [c.id, cellHash(c)])) };
    };
    // (each answered within 15 s: a control that leaves an edit waiting doesn't hold the run)
    const edit = (path, r, e) => Promise.race([
      // (as the agent's server sends it on a page with edit.turn: the turn it came from, the running one unless a case says)
      call("notebook.edit", { conversation: conv, path, ref: r.ref, base: r.base, was: r.was, turn_id: turn, ...e }).then((x) => ({ ok: true, x }), (err) => ({ ok: false, code: err.code, msg: err.message })),
      sleep(15000).then(() => ({ ok: false, code: "timeout", msg: "no answer in 15 s" })),
    ]);
    // (E-turn, edit.turn: an edit says the turn it came from; a late edit of a turn that has ended, landing after the
    //  chat's next turn began, changes nothing, and the one of the running turn is applied)
    {
      const n = await mk();
      await open(n.path);
      const code0 = (c) => c.code ?? (Array.isArray(c.source) ? c.source.join("") : c.source);
      const a = await edit(n.path, await readOf(n.path), { turn_id: turn, set: [{ id: n.ids[0], source: "x = 7" }] });
      const old = turn;
      event(old, { type: "turn_finished", outcome: "completed" });
      newTurn();
      await sleep(300);
      const b = await edit(n.path, await readOf(n.path), { turn_id: old, set: [{ id: n.ids[0], source: "x = 8" }] });
      const after = code0((await readOf(n.path)).cells[0]);
      ok(a.ok && !b.ok && b.code === "busy" && after === "x = 7", "E-turn: an edit with its running turn is applied; a late edit of the turn that ended, after the next began, changes nothing (busy)", { a, b, after });
    }
    const rec = (path) => record(refs.get(path));
    const same = (a, b) => canonical(a) === canonical(b);
    const byId = (cs) => Object.fromEntries(cs.map((c) => [c.id, c]));
    const untilSaved = () => until(`/^Saved/.test(document.querySelector('${PANE} .saved')?.textContent ?? '')`, 10000);

    // E1, E2, E3, E15: one set: every unnamed cell byte-identical, in order; the set cell's text changed, its output kept
    // and marked as from before; exactly one new version (a document in the notebook's own form: a save keeps it byte
    // for byte; one in another form is re-formed by any save, the person's too: E5)
    {
      const { path, ids } = await mk(null, { form: true });
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(22)" }] });
      const after = await rec(path);
      const b = byId(before.cells), a = byId(after.cells);
      ok(res.ok && same(a[ids[0]], b[ids[0]]) && same(a[ids[2]], b[ids[2]]) && after.cells.map((c) => c.id).join() === before.cells.map((c) => c.id).join() && same(a[ids[1]].outputs, b[ids[1]].outputs), "E1: an edit of one cell keeps every other cell byte-identical (whole JSON), in order, and that cell's outputs", { res, a, b });
      ok(a[ids[1]].code === "print(22)", "E2: the set cell's stored source is the new text (source -> code)", a[ids[1]]);
      ok(await ev(`/Changed by Claude/.test(${cellJs(1)}.querySelector('.nb-edit-mark')?.textContent ?? '')`), "E3: the changed cell is marked: its output is from before the change");
    }
    // E15: one new version for a whole edit, of two cells (so a save per change would make two)
    {
      const { path, ids } = await mk(null, { form: true });
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 3" }, { id: ids[1], source: "print(3)" }] });
      await sleep(800); // (past the component's save debounce: no late second save)
      const after = await rec(path);
      ok(res.ok && after.rev === before.rev + 1 && after.cells[0].code === "x = 3" && after.cells[1].code === "print(3)", "E15: exactly one new version for an edit of two cells", { res, before: before.rev, after: after.rev });
    }
    // E4: insert after an id, insert first, remove by id
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const res = await edit(path, r, { insert: [{ source: "y = 2", after: ids[0] }, { source: "top", type: "markdown", after: null }], remove: [ids[2]] });
      const cs = (await rec(path)).cells;
      ok(res.ok && cs.length === 4 && cs[0].code === "top" && cs[0].type === "markdown" && cs[1].id === ids[0] && cs[2].code === "y = 2" && cs[3].id === ids[1] && !cs.some((c) => c.id === ids[2]), "E4: an insert after an id, an insert first and a remove by id, each as asked", { res, cs: cs.map((c) => [c.id, c.type, c.code]) });
    }
    // E5, E6: three-way: the person changed another cell (applied, the person's change kept), or a named one (refused)
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      await typeInto(0, " # mine");
      await untilSaved();
      const mid = await rec(path);
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(5)" }] });
      const a = byId((await rec(path)).cells), m = byId(mid.cells);
      ok(res.ok && a[ids[1]].code === "print(5)" && same(a[ids[0]], m[ids[0]]) && /# mine/.test(a[ids[0]].code), "E5: the person changed another cell since the read: the edit applies, and the person's change is kept byte-identical", { res, c0: a[ids[0]]?.code });
      const r2 = await readOf(path);
      await typeInto(1, " # theirs");
      await untilSaved();
      const mid2 = await rec(path);
      const res2 = await edit(path, r2, { set: [{ id: ids[1], source: "print(6)" }] });
      ok(!res2.ok && res2.code === "conflict" && /changed since/.test(res2.msg) && same(await rec(path), mid2), "E6: the person changed a named cell since the read: the whole edit is refused, the file byte-identical", res2);
    }
    // E7b, E8, E9, E10, E11, E19, E20: refused whole, the file byte-identical (each its own notebook, so one case's
    // outcome never reaches another's)
    const fresh = async () => {
      const n = await mk();
      await open(n.path);
      const r = await readOf(n.path), before = await rec(n.path);
      return { ...n, r, before, unchanged: async () => same(await rec(n.path), before) };
    };
    {
      const f = await fresh();
      const res = await edit(f.path, { ...f.r, ref: "another" }, { set: [{ id: f.ids[1], source: "z" }] });
      ok(!res.ok && (await f.unchanged()), "E7b: an edit naming another document (ref) is refused, the file byte-identical", res);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { set: [{ id: f.ids[1], source: "z" }, { id: "nosuch", source: "w" }] });
      await sleep(800); // (past the component's save debounce)
      ok(!res.ok && (await f.unchanged()) && (await shown())[1] === "print(2)", "E8: a valid change then an unknown id: refused whole, the file byte-identical, nothing changed here", res);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { remove: ["nosuch"] });
      ok(!res.ok && (await f.unchanged()), "E9: a remove of an unknown id is refused, not ignored", res);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { set: [{ id: f.ids[1], type: "markdown" }] });
      await sleep(800);
      const ok1 = !res.ok && (await f.unchanged());
      const g = await fresh();
      const res2 = await edit(g.path, g.r, { set: [{ id: g.ids[2], type: "code" }] });
      ok(ok1 && res2.ok && ((await rec(g.path)).cells[2].type ?? "code") === "code", "E10: code -> markdown on a cell with outputs is refused (it would drop them); markdown -> code is applied", [res, res2]);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { set: [{ id: f.ids[1], source: "z", outputs: [] }] });
      const res2 = await edit(f.path, f.r, { set: [{ id: f.ids[1], type: "raw" }] });
      await sleep(800);
      ok(!res.ok && !res2.ok && res.code === "invalid" && (await f.unchanged()), "E11: an extra field, or a type outside the grammar, is refused whole by the page", [res, res2]);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { set: [{ id: f.ids[1], source: "a" }, { id: f.ids[1], source: "b" }] });
      const res2 = await edit(f.path, f.r, { set: [{ id: f.ids[1], source: "a" }], remove: [f.ids[1]] });
      await sleep(800);
      ok(!res.ok && !res2.ok && (await f.unchanged()), "E19: an id named twice (set twice, or set and removed) is refused", [res, res2]);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { insert: Array.from({ length: 201 }, (_, i) => ({ source: `${i}`, after: null })) });
      await sleep(800);
      const ok1 = !res.ok && (await f.unchanged());
      const g = await fresh();
      const res2 = await edit(g.path, g.r, { insert: Array.from({ length: 200 }, (_, i) => ({ source: `${i}`, after: null })) });
      ok(ok1 && res2.ok && (await rec(g.path)).cells.length === 203, "E20: 201 changes are refused; 200 in one edit are applied", [res, res2.ok || res2]);
    }
    // E12, E13: no notebook is rewritten whole: create on a taken path, a raw write from this helper
    {
      const { path } = await mk();
      const before = await rec(path);
      const c = await call("workspace.create", { path, content: docFor(path, [{ code: "over" }]), mode: "python" }).then(() => "made", (e) => e.code);
      ok(c === "exists" && same(await rec(path), before), "E12: create on a taken notebook path is refused, the file byte-identical", c);
    }
    {
      // (its own notebook: what E12 does to its one never reaches this case)
      const { path } = await mk();
      const before = await rec(path);
      const r = await call("workspace.read", { path });
      const w = await call("workspace.write", { path, content: docFor(path, [{ code: "over" }]), base: r.rev }).then(() => "written", (e) => e.message);
      ok(/workspace_edit_notebook/.test(w) && same(await rec(path), before), "E13: a whole write of a notebook from a notebook.edit helper is refused", w);
    }
    // E14: a notebook not open, the pane closed: the page opens it, then applies
    {
      const { path, ids } = await mk();
      if (await ev(`!!document.querySelector('#close')`)) { await ev(`document.querySelector('#close').click()`); await until(`!document.body.classList.contains('has-artifact')`, 10000); }
      const r = await readOf(path);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 7" }] });
      ok(res.ok && (await ev(`!!${tabJs(path)}`)) && (await rec(path)).cells[0].code === "x = 7", "E14: a notebook that isn't open is opened (its tab), then edited", res);
    }
    // E18: applyEdits throwing after its first change (a test hook): put back, nothing saved, during or after
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await ev(`(window.__sbTestApplyEdits = (comp, e) => { comp.applyEdits({ set: e.set.slice(0, 1), insert: [], remove: [] }, { run: false }); throw new Error("injected"); }, true)`);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 8" }, { id: ids[1], source: "print(8)" }] });
      await ev(`(delete window.__sbTestApplyEdits, true)`);
      const now = await rec(path);
      await sleep(1500); // (past the component's save debounce: no late save)
      const later = await rec(path);
      ok(!res.ok && /nothing changed/.test(res.msg) && same(now, before) && same(later, before) && (await shown())[0] === "x = 1", "E18: an apply that throws midway is put back: nothing saved, no version, during or after", { res, rev: [before.rev, now.rev, later.rev] });
    }
    // E16b (closing): refused, nothing changed (under sync's journal an edit is applied: the "journal-live" section).
    // (the person's own change, not yet saved (the workspace held), so the close has something to keep and waits for
    //  the workspace: an edit then comes while the pane closes. A close with nothing unsaved goes at once: E16c)
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await lockWorkspace();
      await typeInto(1, "  # mine");
      await ev(`document.querySelector('#close').click()`);
      await sleep(300);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 9" }] });
      await ev(`window.__release()`);
      await sleep(500);
      // (the edit refused and nothing of it saved; the person's own change, saved by the close once the workspace is
      //  free, is theirs)
      const after16 = await rec(path);
      ok(!res.ok && /closing|isn't saved here/.test(res.msg) && after16.cells[0].code === before.cells[0].code && after16.cells[0].code !== "x = 9", "E16b: an edit of a notebook while its pane closes is refused, nothing of it saved", { res, cell0: after16.cells[0].code });
      await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => {});
    }
    // E16c (#1611): a notebook the agent wrote (in its own form: each cell's type, its count as a number), shown and
    // closed with nothing changed: it closes at once, and nothing is kept as a copy beside it
    {
      const { path } = await mk();
      await open(path);
      await sleep(1000);
      const t0 = Date.now();
      await ev(`document.querySelector('#close').click()`);
      const gone = await until(`!document.body.classList.contains('has-artifact')`, 15000).then(() => true, () => false);
      const ms = Date.now() - t0;
      const names = await call("workspace.list", { folder: "/notes" }).then((x) => (x.entries ?? x).map((e) => e.path), (e) => ["list: " + e.message]);
      ok(gone && ms < 3000 && !names.some((p) => p.startsWith(path.replace(/\.ipynb$/, " (copy")) ), "E16c: a notebook the agent wrote, closed with nothing changed: it closes at once, no copy kept beside it", { gone, ms, copies: names.filter((p) => p.includes("(copy")) });
    }
    // E30, E31 (#957 r2, E2 / P3-SEC-3): a notebook in the agent's own branch. The branches' check is taken after the
    // pane's waits and its lock held through the apply (seen held there), then let go for the save; outside /Branches no
    // lock is taken. E31: the branch's owner changed while the pane waits (another tab's write to its record): refused,
    // nothing changed.
    {
      const { path } = await mk(null, { form: true });
      const made = await call("workspace.git_branch", { name: "e22" });
      const bp = "/Branches/e22" + path;
      const probe = `(window.__sbTestApplyEdits = (comp, e) => { const out = comp.applyEdits(e, { run: false }); return navigator.locks.query().then((q) => { window.__heldAtApply = q.held.some((l) => l.name === "sagebrush-workspace"); return out; }); }, true)`;
      await ev(probe);
      await open(bp);
      const r = await readOf(bp);
      const res = await edit(bp, r, { set: [{ id: r.cells[0].id, source: "x = 22" }] });
      const held = await ev(`window.__heldAtApply`);
      const after = await readOf(bp), orig = await readOf(path);
      ok(made?.branch === "agent/e22" && res.ok && held === true && JSON.stringify(after.cells[0]).includes("x = 22") && !JSON.stringify(orig.cells[0]).includes("x = 22"), "E30: an edit in its own branch: applied holding the workspace's lock, saved; main's notebook unchanged", { res, held });
      await open(path);
      const r0 = await readOf(path);
      await ev(`(window.__heldAtApply = null, true)`);
      const res0 = await edit(path, r0, { set: [{ id: r0.cells[0].id, source: "x = 23" }] });
      ok(res0.ok && (await ev(`window.__heldAtApply`)) === false, "E30: an edit outside /Branches takes no lock", { res0 });
      // (E31: the record's owner changed while the pane waits on the notebooks' store)
      const setOwner = (expr) => ev(`new Promise((ok) => { const q = indexedDB.open("sagebrush-workspace"); q.onsuccess = () => { const t = q.result.transaction("meta", "readwrite"), st = t.objectStore("meta"), range = IDBKeyRange.bound("agent-branch:", "agent-branch:\\uffff"); const k = st.getAllKeys(range); k.onsuccess = () => { const v = st.getAll(range); v.onsuccess = () => { v.result.forEach((x, i) => { if (x.name === "e22") { window.__owner0 ??= x.owner; st.put({ ...x, owner: ${expr} }, k.result[i]); } }); }; }; t.oncomplete = () => { q.result.close(); ok(true); }; }; })`);
      await open(bp);
      const r2 = await readOf(bp);
      await holdStore(1500);
      const pending = edit(bp, r2, { set: [{ id: r2.cells[0].id, source: "x = 99" }] });
      await sleep(300);
      await setOwner(`"another-grant"`);
      const res2 = await pending;
      const after2 = await readOf(bp);
      await setOwner(`window.__owner0`);
      await ev(`(delete window.__sbTestApplyEdits, true)`);
      ok(!res2.ok && /another connection/.test(res2.msg) && !JSON.stringify(after2.cells[0]).includes("x = 99"), "E31: the branch's owner changed while the edit waited: refused, nothing changed", res2);
    }
    // E21 (the correctness review's C1): the authority lost while the edit waits, at each of its waits W1-W4 (r2.6), by the turn
    // finishing (a) or the person revoking the grant (b); E21c: another turn started meanwhile. Refused, nothing changed.
    const lose = async (how) => {
      if (how === "a") event(turn, { type: "turn_finished", outcome: "completed" });
      else if (how === "c") { event(turn, { type: "turn_finished", outcome: "completed" }); newTurn(); }
      else await ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Revoke')?.click()`);
    };
    // (after a revoke: paired again, a new chat and turn, as before this section's first case)
    const regain = async (how) => {
      if (how === "b") { await ev(`document.querySelector('#new')?.click()`); await sleep(700); await pair({ run: false }); await converse(); turn = `t${++turnN}`; event(turn, { type: "turn_started" }); }
      else if (how === "a") newTurn();
    };
    for (const w of ["W1", "W2", "W3", "W4"]) for (const how of w === "W3" ? ["a", "b", "c"] : ["a", "b"]) {
      const { path, ids } = await mk();
      if (w !== "W1") await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      if (w === "W1") await holdDb("sagebrush-workspace", "entries", 3000); // (its mount's stat waits)
      if (w === "W2") { await lockWorkspace(); await typeInto(0, " # mine"); } // (its preliminary save waits for the lock)
      if (w === "W3") await holdDb("sagebrush", "notebooks", 3000); // (the record read waits)
      if (w === "W4") await holdDb("sagebrush-workspace", "entries", 3000); // (the document's stat waits; the record read doesn't)
      const pending = edit(path, r, { set: [{ id: ids[1], source: "print('AGENT')" }] });
      await sleep(700);
      await lose(how);
      if (w === "W2") await ev(`window.__release()`);
      const res = await pending;
      if (w === "W2") ok(await untilSaved(), `E21-W2${how}: the person's text saved after the workspace lock was released`);
      const after = await rec(path);
      const agentNone = !after.cells.some((c) => /AGENT/.test(c.code ?? ""));
      const name = how === "c" ? "E21c" : `E21-${w}${how}`;
      const what = how === "a" ? "the turn finished" : how === "b" ? "the grant was revoked" : "another turn started";
      ok(!res.ok && agentNone && (w === "W2" ? /# mine/.test(after.cells[0].code) : same(after, before)), `${name}: ${what} while the edit waited at ${w}: refused, nothing of it written${w === "W2" ? " (the person's own text saved, as theirs)" : ", the file byte-identical"}`, { res, rev: [before.rev, after.rev] });
      await regain(how === "c" ? "none" : how);
    }
    // E22 (C2, final) and E22b (C2, preliminary): a save the store refuses ("not saved: ..."): never answered ok,
    // nothing applied or written; E22c: refused once, then taken: the notebook sends what it has again (a refused save
    // is a failed one, sent again with the next), so the edit is answered ok only once the record has it
    // (refusals counted, so a row that expects one can't pass with none: window.__refused)
    const refuseNext = () => ev(`(() => { let n = 0; window.__refused = 0; window.__sbTestStoreSave = () => (n++ === 0 ? (window.__refused++, "not saved: (test)") : null); return true; })()`);
    const refuseAll = () => ev(`(window.__sbTestStoreSave = () => "not saved: (test)", true)`);
    const refuseNone = () => ev(`(delete window.__sbTestStoreSave, true)`);
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await refuseAll();
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(22)" }] });
      const after = await rec(path);
      await refuseNone();
      ok(!res.ok && /not saved/.test(res.msg) && same(after, before), "E22: the edit's final save refused by the store: answered not ok, the record unchanged", res);
    }
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      await refuseNext();
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(220)" }] });
      const refused = await ev(`window.__refused`);
      await refuseNone();
      const after = await rec(path);
      ok(refused === 1 && res.ok && after.cells.some((c) => c.code === "print(220)"), "E22c: the edit's final save refused once, then taken: sent again, answered ok, and the record has it", { refused, res, cells: after.cells.map((c) => c.code) });
    }
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await typeInto(0, " # p");
      await refuseAll();
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(23)" }] });
      const after = await rec(path), seen = await shown();
      await refuseNone();
      ok(!res.ok && /couldn't be saved first/.test(res.msg) && same(after, before) && /# p/.test(seen[0]) && seen[1] === "print(2)", "E22b: the person's pending change refused by the store: refused before anything is applied, the record unchanged, their text shown", res);
    }
    // E23, E23b (C3): the rollback keeps the revision it was saved at, so the person's next save conflicts with another
    // tab's change and merges it: E23 with that change made after the rollback, E23b with it made during the apply
    const otherTab = (ref, i, text) => ev(`(async () => { const r = await ${IDB}.get(${JSON.stringify(ref)}); r.cells[${i}].code = ${JSON.stringify(text)}; r.rev = (r.rev ?? 0) + 1; await ${IDB}.put(r); return r.rev; })()`);
    for (const during of [false, true]) {
      const { path, ids } = await mk(null, { form: true });
      await open(path);
      const r = await readOf(path);
      const ref = refs.get(path);
      // (during: the hook writes the other tab's change, as that tab would, before it throws)
      const inPage = `const x = await ${IDB}.get(${JSON.stringify(ref)}); x.cells[2].code = "# other tab"; x.rev = (x.rev ?? 0) + 1; await ${IDB}.put(x);`;
      await ev(`(window.__sbTestApplyEdits = (comp, e) => { comp.applyEdits({ set: e.set.slice(0, 1), insert: [], remove: [] }, { run: false }); ${during ? `return (async () => { ${inPage} throw new Error("injected"); })();` : `throw new Error("injected");`} }, true)`);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 8" }, { id: ids[1], source: "print(8)" }] });
      await ev(`(delete window.__sbTestApplyEdits, true)`);
      if (!during) await otherTab(ref, 2, "# other tab");
      await typeInto(1, " # mine");
      await sleep(2500); // (its save, its conflict with the other tab's write, the merge and its save)
      const cs = (await rec(path)).cells;
      ok(!res.ok && cs[2].code === "# other tab" && /# mine/.test(cs[1].code) && cs[0].code === "x = 1", `${during ? "E23b" : "E23"}: after a rollback, another tab's change (made ${during ? "during the apply" : "after it"}) and the person's next edit both survive`, { res, cs: cs.map((c) => c.code) });
    }
    // E25 (the test review's D-1): an edit that changes nothing (each cell set to what it is) is answered ok, the record and its
    // revision unchanged, and nothing saved
    {
      const { path, ids } = await mk(null, { form: true });
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await ev(`(() => { window.__sbSaves = 0; window.__sbTestStoreSave = () => { window.__sbSaves++; return null; }; return true; })()`);
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(2)" }] });
      await sleep(900);
      const saves = await ev(`window.__sbSaves`);
      await refuseNone();
      const after = await rec(path);
      ok(res.ok && same(after, before) && after.rev === before.rev && saves === 0, "E25: an edit that changes nothing is answered ok; the record and its revision unchanged, nothing saved", { res, saves, rev: [before.rev, after.rev] });
    }
    // E24 (board's BA12-1): the person types in another artifact while the agent edits a notebook, first one not open,
    // then one open in a hidden tab: the pane stays, the focus and the caret too, and the notebook's tab says it changed
    {
      // (in a chat of its own, so what an earlier case left open doesn't reach this one)
      await converse();
      newTurn();
      const draft = "/notes/draft.txt";
      await call("workspace.create", { path: draft, content: { text: "abcdef" } }).catch(() => null);
      await artifactTurn(draft, { finish: false, turn });
      await editHere();
      // (A, the draft's textarea, tagged when focused: E28's person moves A's caret in A itself, wherever the pane is)
      const focusDraft = () => ev(`(() => { const t = document.querySelector('${PANE} textarea'); t.dataset.sbA = "1"; t.focus(); t.setSelectionRange(3, 3); return true; })()`);
      const state = () => ev(`(() => { const t = document.activeElement; return { tab: document.querySelector('#artifacts .tab.on')?.dataset.tab, tag: t?.tagName, inDraft: !!t?.closest('${PANE}') && t?.tagName === 'TEXTAREA', caret: t?.selectionStart }; })()`);
      const results = [];
      for (const hidden of [false, true]) {
        const { path, ids } = await mk();
        if (hidden) { await open(path); await ev(`${tabJs(draft)}.click()`); await sleep(300); }
        await focusDraft();
        const r = await readOf(path);
        const res = await edit(path, r, { set: [{ id: ids[1], source: "print(24)" }] });
        await sleep(300);
        const st = await state();
        const changedTab = await ev(`/changed/.test(${tabJs(path)}?.textContent ?? '')`);
        const stored = (await rec(path)).cells[1].code === "print(24)";
        results.push({ hidden, res: res.ok, st, changedTab, stored });
      }
      ok(results.every((x) => x.res && x.st.tab === draft && x.st.inDraft && x.st.caret === 3 && x.changedTab && x.stored), "E24: the agent's edit of a notebook (not open, then in a hidden tab) leaves the shown tab, the focus and the caret as they were; its tab says it changed; the edit is stored", results);
      // E26-E28 (the correctness review's A12-R2-F1, board's ruling): the person's own choice while the edit waits (W1: a notebook not
      // open, its mount; W4: one in a hidden tab, the document's stat) is kept: E26 they move to input B and put its
      // caret at 2, the edit ok; E27 the same, the edit refused (the turn finished); E28 they move A's caret 3 -> 5, ok
      await ev(`(() => { const b = document.createElement('input'); b.id = 'sbtest-b'; b.value = 'bbbbbb'; document.body.append(b); return true; })()`);
      const stateB = () => ev(`(() => { const t = document.activeElement; return { tab: document.querySelector('#artifacts .tab.on')?.dataset.tab, id: t?.id, inDraft: !!t?.closest('${PANE}') && t?.tagName === 'TEXTAREA', caret: t?.selectionStart }; })()`);
      for (const [name, refuse] of [["E26", false], ["E27", true], ["E28", false]]) {
        const got = [];
        for (const w of ["W1", "W4"]) {
          const { path, ids } = await mk();
          // (the draft shown first, at W1 too: what an earlier case left in the pane doesn't decide this one)
          if (w === "W4") await open(path);
          await ev(`${tabJs(draft)}.click()`);
          await sleep(300);
          await focusDraft();
          const r = await readOf(path);
          await holdDb("sagebrush-workspace", "entries", 3000);
          const pending = edit(path, r, { set: [{ id: ids[1], source: `print(${name})` }] });
          await sleep(700);
          if (name === "E28") await ev(`(() => { const t = document.querySelector('textarea[data-sb-a]'); t.focus(); t.setSelectionRange(5, 5); return true; })()`);
          else await ev(`(() => { const b = document.getElementById('sbtest-b'); b.focus(); b.setSelectionRange(2, 2); return true; })()`);
          if (refuse) await lose("a");
          const res = await pending;
          await sleep(300);
          got.push({ w, res: res.ok, st: await stateB() });
          if (refuse) newTurn();
        }
        const want = (x) => x.res === !refuse && x.st.tab === draft && (name === "E28" ? x.st.inDraft && x.st.caret === 5 : x.st.id === "sbtest-b" && x.st.caret === 2);
        ok(got.every(want), `${name}: the person ${name === "E28" ? "moves the caret in the draft (3 to 5)" : "moves to another input"} while the edit waits (at W1, at W4), the edit ${refuse ? "refused" : "ok"}: the focus and caret stay where they put them`, got);
      }
      // E29: the person, in input B (visible, outside the pane: what a wrong restore could put the focus back on),
      // shows the notebook while the edit waits (W4) and clicks into its first cell (caret 1): the focus stays there
      {
        const { path, ids } = await mk();
        await open(path);
        await ev(`${tabJs(draft)}.click()`);
        await sleep(300);
        await ev(`(() => { const b = document.getElementById('sbtest-b'); b.focus(); b.setSelectionRange(2, 2); return true; })()`);
        const r = await readOf(path);
        await holdDb("sagebrush-workspace", "entries", 3000);
        const pending = edit(path, r, { set: [{ id: ids[1], source: "print(29)" }] });
        await sleep(700);
        await ev(`${tabJs(path)}.click()`);
        await sleep(300);
        await ev(`(() => { const t = ${cellJs(0)}.querySelector('textarea'); t.focus(); t.setSelectionRange(1, 1); return true; })()`);
        const res = await pending;
        await sleep(300);
        const st = await ev(`(() => { const t = document.activeElement; return { tab: document.querySelector('#artifacts .tab.on')?.dataset.tab, inCell: !!t?.closest('#artifacts .cell') && t?.tagName === 'TEXTAREA', caret: t?.selectionStart }; })()`);
        ok(res.ok && st.tab === path && st.inCell && st.caret === 1, "E29: the person, in another input, shows the notebook while the edit waits and clicks into a cell: the focus and caret stay there", { res, st });
      }
      await ev(`(document.getElementById('sbtest-b')?.remove(), true)`);
    }
    event(turn, { type: "turn_finished", outcome: "completed" });
  }

  // ======================================================================== the pane under sync's journal, live
  // (notebook sync on in this browser: the workspace's fence in the journal phase. The pane's notebook is the notebook's
  // editor through the journal's store, as the notebook page's is: editable and runnable; an agent's edit is applied,
  // lands in the journal, and a notebook tab of this browser shows it, the person's typing there kept)
  if (want("journal-live")) {
    // (paired as the edit cases pair, May run code off, when run on its own: with it on, a notebook the agent makes
    // runs by itself in the pane at once, which then writes it, and J1-J5's notebooks would start in a pane already;
    // J10 and J11 pair again with it on)
    if (!FEATURES) {
      FEATURES = true;
      await ev(`document.querySelector('#new')?.click()`);
      await sleep(700);
      await pair({ run: false });
    }
    await converse();
    const turn = `t${++turnN}`;
    event(turn, { type: "turn_started" });
    const fence0 = await record(FENCE);
    // (sync's journal switched on as Workspace.activateJournal leaves it: the same fence, in phase "journal", in the
    // notebooks' store and in both histories' (their [FENCE, ""] rows); and back as they were)
    const HIST = ["sagebrush-history", "sagebrush-board-history"];
    const histFence = (name, v) => ev(`indexedDB.databases().then((dbs) => dbs.some((x) => x.name === ${JSON.stringify(name)}) && new Promise((ok, no) => { const r = indexedDB.open(${JSON.stringify(name)}); r.onerror = () => no(String(r.error)); r.onsuccess = () => { const d = r.result; if (!d.objectStoreNames.contains("history")) { d.close(); return ok(null); } const t = d.transaction("history", "readwrite"), st = t.objectStore("history"), k = [${JSON.stringify(FENCE)}, ""]; let was; const g = st.get(k); g.onsuccess = () => { was = g.result; const v = ${v === undefined ? "undefined" : "JSON.parse(" + JSON.stringify(JSON.stringify(v ?? null)) + ")"}; if (v === undefined) return; if (v === null) st.delete(k); else st.put({ ...(was ?? {}), nb: ${JSON.stringify(FENCE)}, time: "", fence: v.fence }); }; t.oncomplete = () => { d.close(); ok(was ?? null); }; t.onerror = () => no(String(t.error)); }; })).then((x) => x || null)`);
    const hist0 = [];
    for (const name of HIST) hist0.push(await histFence(name, undefined));
    const journalOn = async () => {
      const f = { ...(fence0 ?? { id: FENCE, workspace: "test", generation: 1, step: 1 }), phase: "journal", journal: 1 };
      await putRecord(f);
      const { id: _id, ...fence } = f;
      for (const name of HIST) await histFence(name, { fence });
    };
    // (another tab of this browser, with its own DevTools socket: the notebook page)
    const tabs = [];
    const tab = async (url) => {
      const t = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" })).json();
      const s = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r) => (s.onopen = r));
      let k = 0;
      const w = new Map();
      s.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && w.has(m.id)) { w.get(m.id)(m.result ?? m.error); w.delete(m.id); } };
      const tsend = (method, params = {}) => new Promise((r) => { const id = ++k; w.set(id, r); s.send(JSON.stringify({ id, method, params })); });
      const tev = async (expression) => (await tsend("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
      const tuntil = async (expr, ms = 20000) => { const t1 = Date.now(); while (Date.now() - t1 < ms) { if (await tev(expr).catch(() => false)) return true; await sleep(100); } return false; };
      await tsend("Page.enable");
      await tsend("Runtime.enable");
      await tsend("Page.navigate", { url });
      const x = { ev: tev, until: tuntil, send: tsend, close: async () => { try { s.close(); } catch {} await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`).catch(() => {}); } };
      tabs.push(x);
      return x;
    };
    const NB = "window.sagebrush?.notebook";
    const tabCode = (x) => x.ev(`${NB}?.snapshot?.().cells.map((c) => c.code) ?? null`);
    // (the notebook shown through the journal's store: as its writer, loaded, or following the tab that writes it)
    const tabReady = (x) => x.until(`!!(${NB}?.store?.journaled && (${NB}.store.ready || ${NB}.store.readOnly === "other") && document.querySelector("#cells .cell textarea"))`, 30000);
    const codeOf = (c) => c.code ?? (Array.isArray(c.source) ? c.source.join("") : c.source);
    const readOf = async (path) => {
      const r = await call("workspace.read", { path });
      return { ref: r.ref, base: r.rev, cells: r.content.json.cells, was: Object.fromEntries(r.content.json.cells.map((c) => [c.id, cellHash(c)])) };
    };
    const edit = (path, r, e) => Promise.race([
      // (as the agent's server sends it on a page with edit.turn: the turn it came from, the running one unless a case says)
      call("notebook.edit", { conversation: conv, path, ref: r.ref, base: r.base, was: r.was, turn_id: turn, ...e }).then((x) => ({ ok: true, x }), (err) => ({ ok: false, code: err.code, msg: err.message })),
      sleep(15000).then(() => ({ ok: false, code: "timeout", msg: "no answer in 15 s" })),
    ]);
    try {
      // J1-J3: the pane, with no notebook tab open
      {
        const path = "/notes/live-1.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "a = 1" }, { code: "print('J-RAN')" }]), mode: "python" });
        const ref = await refOf(path);
        await journalOn();
        await openNotebook(path, { finish: false, turn });
        await sleep(1000);
        const bar = await barText();
        const ro = await ev(`!!document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly`);
        const runOff = await ev(`[...document.querySelectorAll('${PANE} .runb')].every((b) => b.disabled)`);
        ok(!/readonly|read only/i.test(bar) && !ro && !runOff, "J1: under sync's journal the pane's notebook is editable and runnable (not read only, Run on)", { bar, ro, runOff });
        const r = await readOf(path);
        const res = await edit(path, r, { set: [{ id: r.cells[0].id, source: "a = 2  # agent" }] });
        const rec = await record(ref);
        ok(res.ok, "J2: under sync's journal an agent's edit of the pane's notebook is applied", { res, saved: await ev(`document.querySelector('${PANE} .saved')?.textContent`), rec: rec && { rev: rec.rev, j: rec.j, hash: !!rec.hash, unjournaled: rec.unjournaled, cells: rec.cells?.map((c) => c.code) }, logs: logs.slice(-5) });
        // (the notebook page in another tab, through the journal's store: what the journal has)
        const B = await tab(`${site}/?nb=${ref}`);
        const ready = await tabReady(B);
        const seen = ready && (await B.until(`(${NB}.snapshot().cells[0]?.code ?? "") === "a = 2  # agent"`, 10000));
        ok(ready && seen, "J3: the agent's edit is in the journal: the notebook page, opened in another tab, shows it", { ready, code: await tabCode(B) });
        await B.close();
        await send("Page.bringToFront");
        // J6: the person's Run, in the pane: it runs here (no longer refused under the journal), its output shown
        await ev(`${cellJs(1)}.querySelector('.runb').click()`);
        const ran = await until(`/J-RAN/.test([...document.querySelectorAll('${PANE} .cell .out')].map((o) => o.textContent).join())`, 120000).catch(() => false);
        ok(ran, "J6: under sync's journal the pane's Run runs the cell and shows its output", await outs());
      }
      // J4-J5: the person has the notebook open in a notebook tab and types there; the agent edits it in the pane meanwhile
      {
        const path = "/notes/live-2.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "b = 1" }, { code: "c = 1" }]), mode: "python" });
        const ref = await refOf(path);
        const P = await tab(`${site}/?nb=${ref}`);
        const ready = await tabReady(P);
        // (the person's typing in the tab's second cell, as an input event sets it)
        await P.ev(`(() => { const t = document.querySelectorAll("#cells .cell textarea")[1]; t.focus(); t.value = "c = 1  # person"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        await sleep(1500);
        // (the chat's tab in front again, as the person switching back to it: a new tab took the front)
        await send("Page.bringToFront");
        await openNotebook(path, { finish: false, turn });
        const r = await readOf(path);
        const res = await edit(path, r, { set: [{ id: r.cells[0].id, source: "b = 2  # agent" }] });
        const both = await P.until(`(() => { const c = ${NB}.snapshot().cells.map((x) => x.code); return c[0] === "b = 2  # agent" && c[1] === "c = 1  # person"; })()`, 10000);
        ok(ready && res.ok && both, "J4: with the notebook open in a notebook tab, an agent's edit in the pane is applied and the tab shows it within 10 s, the person's typing kept", { ready, res, tab: await tabCode(P) });
        const r2 = await readOf(path);
        const codes = r2.cells.map(codeOf);
        ok(codes[0] === "b = 2  # agent" && codes[1] === "c = 1  # person", "J5: the workspace's copy has both, the agent's edit and the person's", codes);
        await P.close();
      }
      // J7, J8: the pane the writer when the edit is admitted, then held at one of the edit's waits while the person
      // takes the notebook over in a notebook tab (a real click and key there): the edit, resumed, is refused, nothing
      // changed: applyEdits never ran, and the pane, the tab and the journal keep the person's value. J7: resumed once
      // the tab writes; J8: resumed as soon as the hand-over has begun (the pane read only, its yield under way)
      const typeIn = async (x, text) => {
        await x.send("Emulation.setFocusEmulationEnabled", { enabled: true });
        await x.send("Page.bringToFront");
        const at = await x.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.scrollIntoView({ block: "center" }); const b = t.getBoundingClientRect(); return { x: b.left + b.width - 6, y: b.top + b.height / 2 }; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await x.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
        for (const c of text) {
          await x.send("Input.dispatchKeyEvent", { type: "keyDown", key: c, code: /\d/.test(c) ? "Digit" + c : "", text: c });
          await x.send("Input.dispatchKeyEvent", { type: "keyUp", key: c, code: /\d/.test(c) ? "Digit" + c : "" });
        }
      };
      for (const [name, stage, early] of [["J7", "saved", false], ["J7", "stored", false], ["J7", "read", false], ["J8", "read", true]]) {
        const path = `/notes/race-${stage}${early ? "-early" : ""}.ipynb`;
        await call("workspace.create", { path, content: docFor(path, [{ code: "r = 1" }]), mode: "python" });
        const ref = await refOf(path);
        await send("Page.bringToFront");
        await openNotebook(path, { finish: false, turn });
        const writes = await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`, 10000).catch(() => false);
        const P = await tab(`${site}/?nb=${ref}`);
        const follows = await P.until(`!!(${NB}?.store?.journaled && ${NB}.store.readOnly === "other")`, 20000);
        await send("Page.bringToFront");
        await ev(`(() => { window.__applied = 0; window.__paused = null; window.__sbTestApplyEdits = (c, e) => { window.__applied++; return c.applyEdits(e, { run: false }); }; window.__sbTestEditPause = (s) => s === ${JSON.stringify(stage)} ? new Promise((r) => { window.__paused = s; window.__resume = r; }) : null; })()`);
        const r = await readOf(path);
        const pending = edit(path, r, { set: [{ id: r.cells[0].id, source: "r = 2  # agent" }] });
        const paused = await until(`window.__paused === ${JSON.stringify(stage)}`, 10000).catch(() => false);
        const key = early ? "8" : "9";
        await typeIn(P, key);
        const took = early
          ? await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === true`, 10000).catch(() => false)
          : await P.until(`!!(${NB}.store.writer && ${NB}.store.ready && ${NB}.snapshot().cells[0]?.code.includes(${JSON.stringify(key)}))`, 15000);
        await ev(`window.__resume?.()`);
        const res = await pending;
        // (the person's key, through the tab, in the journal's record and in the pane, which follows that tab now)
        const pcodeOk = await P.until(`${NB}.snapshot().cells[0]?.code.includes(${JSON.stringify(key)})`, 15000);
        const pcode = (await tabCode(P))?.[0];
        const paneOk = await until(`(document.querySelector('${PANE} .nb-root .cell textarea')?.value ?? "") === ${JSON.stringify(pcode ?? "")}`, 10000).catch(() => false);
        let recd = null;
        for (let i = 0; i < 50 && recd !== pcode; i++) { recd = (await record(ref))?.cells?.[0]?.code ?? null; if (recd !== pcode) await sleep(200); }
        const applied = await ev(`window.__applied`);
        await ev(`window.__sbTestEditPause = null; window.__sbTestApplyEdits = null; window.__resume = null;`);
        ok(writes && follows && paused && took && !res.ok && /took this notebook over/.test(res.msg ?? "") && applied === 0 && pcodeOk && paneOk && recd === pcode && !/agent/.test(`${pcode} ${recd}`),
          `${name}: the edit held at its "${stage}" wait while the person takes the notebook over in a tab${early ? " (resumed once the hand-over began)" : ""}: refused, nothing changed: applyEdits never ran, and the pane, the tab and the journal keep the person's value`,
          { writes, follows, paused, took, res, applied, pcode, recd, paneOk });
        await P.close();
        await send("Page.bringToFront");
      }
      // J10: a notebook the agent creates runs by itself only while this pane still writes it (runCreated's ownership,
      // the edit's): under the journal it runs; held at its admission while a hand-over has begun (yieldLock's
      // `yielding`, the lock and the load still this pane's), it is refused, nothing run and nothing in the record
      {
        await pair();
        await converse();
        const selfRun = async (path, code, yielding) => {
          const t10 = `t${++turnN}`;
          event(t10, { type: "turn_started" });
          await ev(`(() => { window.__runHeld = null; window.__agentRunHold = (p) => new Promise((r) => { window.__runHeld = p; window.__runGo = r; }); return true; })()`);
          await call("workspace.create", { path, content: docFor(path, [{ code }]), mode: "python" });
          const held = await until(`window.__runHeld === ${JSON.stringify(path)}`, 20000).catch(() => false);
          const owner = await ev(`(() => { const j = window.__sbTestPaneJournal?.(); return !!j && !!j.writer && !!j.ready && !j.yielding && !j.released; })()`);
          if (yielding) await ev(`(window.__sbTestPaneJournal().yielding = true, true)`);
          await ev(`window.__runGo?.()`);
          await sleep(3000);
          const out = await ev(`[...document.querySelectorAll('${PANE} .nb-root .cell .out')].map((o) => o.textContent).join('|')`);
          if (yielding) await ev(`(window.__sbTestPaneJournal().yielding = false, true)`);
          await ev(`(delete window.__agentRunHold, true)`);
          event(t10, { type: "turn_finished", outcome: "completed" });
          await until(`/^Saved/.test(document.querySelector('${PANE} .saved')?.textContent ?? '')`, 10000).catch(() => {});
          const rec = await record(await refOf(path));
          return { held, owner, out, recOut: JSON.stringify(rec?.cells?.[0]?.outputs ?? []) };
        };
        const yes = await selfRun("/notes/self-journal.ipynb", "print('JRUN', 7)", false);
        ok(yes.held && yes.owner && /JRUN 7/.test(yes.out) && yes.recOut.includes("JRUN"), "J10a: under sync's journal a notebook the agent creates runs once by itself in the pane, its output in the journal's record", yes);
        const no = await selfRun("/notes/self-yield.ipynb", "print('YIELD', 7)", true);
        ok(no.held && no.owner && !/YIELD 7/.test(no.out) && !no.recOut.includes("YIELD"), "J10b: held at its run's admission while a hand-over has begun (the lock and the load still the pane's): not run, nothing in the record", no);
      }
      // J9: a notebook pane under the journal opened and closed again and again leaves no listener behind on the
      // document or the window (its focus takeover let go for good with it)
      {
        const listeners = async () => {
          const out = {};
          for (const k of ["document", "window"]) {
            const o = await send("Runtime.evaluate", { expression: k });
            const r = await send("DOMDebugger.getEventListeners", { objectId: o.result.objectId });
            out[k] = r.listeners?.length ?? -1;
            await send("Runtime.releaseObject", { objectId: o.result.objectId });
          }
          return out;
        };
        const path = "/notes/live-again.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "q = 1" }]), mode: "python" });
        const cycle = async () => {
          await openNotebook(path, { finish: false, turn });
          await ev(`document.querySelector('#close').click()`);
          await until(`!document.body.classList.contains('has-artifact')`, 10000).catch(() => {});
          await sleep(300);
        };
        await cycle();
        const n0 = await listeners();
        for (let i = 0; i < 5; i++) await cycle();
        const n1 = await listeners();
        ok(n0.document >= 0 && n1.document === n0.document && n1.window === n0.window, "J9: a notebook pane under the journal opened and closed 5 more times leaves no listener behind (document, window)", { n0, n1 });
      }
      // J11: the notebook open in a notebook tab, the journal's writer; the agent's run_notebook from the chat: the pane
      // follows the tab, so it can't run it there: today's run, its result returned, not "stopped". (Paired again first,
      // with May run code, the journal already on: an earlier section may have left a grant without it)
      {
        await pair();
        await converse();
        // (made before the turn: a notebook the agent creates in its turn runs once by itself)
        const path = "/notes/live-run.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "print('J11', 11)" }]), mode: "python" });
        const ref = await refOf(path);
        const tj = `t${++turnN}`;
        event(tj, { type: "turn_started" });
        const P = await tab(`${site}/?nb=${ref}`);
        // (the person takes it over in the tab, a real click and a key there: the tab the journal's writer)
        const ready = await tabReady(P);
        await typeIn(P, " ");
        const writer0 = await P.until(`!!(${NB}.store.ready && !${NB}.store.readOnly)`, 20000);
        await send("Page.bringToFront");
        const r = await call("workspace.run_notebook", { path, timeout_s: 120, conversation: conv, turn_id: tj });
        const follows = await until(`document.querySelector('#artifacts .tab.on')?.dataset.tab === ${JSON.stringify(path)} && document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === true`, 10000).catch(() => false);
        const bar = await barText();
        const f = await call("workspace.read", { path });
        ok(ready && writer0 && follows && !/gone/.test(bar) && r?.ended === "done" && r.saved === "not saved: main" && r.cells?.[0]?.out === "J11 11\n" && !JSON.stringify(f.content.json.cells[0].outputs ?? []).includes("J11 11"),
          "J11: with a notebook tab the journal's writer, the pane follows it, and the agent's run from the chat is today's run: its result, not stopped", { ready, follows, bar, r, writer0, pane: await ev(`[document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null, document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly ?? null, document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? null]`), tab: await P.ev(`[${NB}.store.readOnly ?? null, !!${NB}.store.ready, document.querySelector("#cells .cell .out")?.textContent ?? null]`) });
        event(tj, { type: "turn_finished", outcome: "completed" });
        await P.close();
      }
      // J12: a notebook the agent made in its turn (run once by itself, a plot in it), a cell added and run in its next
      // turn, then its chat left: the pane closes with nothing unsaved, so nothing is kept as a copy beside it, though
      // the journal's record carries what the pane's content hasn't (the versions it is: at, from, proof)
      {
        await converse();
        const path = "/notes/live-plots.ipynb";
        const plot = (ys) => `import matplotlib.pyplot as plt\nplt.plot([1, 2, 3], ${ys})\nplt.show()`;
        const t1 = `t${++turnN}`;
        event(t1, { type: "turn_started" });
        await sleep(300);
        await call("workspace.create", { path, content: docFor(path, [{ code: "print('J12', 12)" }, { code: plot("[1, 4, 9]") }]), mode: "python" });
        const ran = await until(`!!document.querySelector('${PANE} .nb-root .cell .out img, ${PANE} .nb-root .cell .out svg')`, 180000).catch(() => false);
        await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
        await sleep(1500);
        event(t1, { type: "turn_finished", outcome: "completed" });
        const t2 = `t${++turnN}`;
        event(t2, { type: "turn_started" });
        const r = await readOf(path);
        const added = await call("notebook.edit", { conversation: conv, path, ref: r.ref, base: r.base, was: r.was, turn_id: t2, insert: [{ source: plot("[9, 4, 1]"), after: r.cells.at(-1).id }] }).then(() => true, (e) => e.code ?? e.message);
        const run2 = await runIn(path, t2).then((x) => x?.ended, (e) => "refused: " + (e.code ?? e.message));
        await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
        await sleep(1500);
        event(t2, { type: "turn_finished", outcome: "completed" });
        const rec = await record(await refOf(path));
        const versions = !!(rec?.at || rec?.from);
        await converse();
        await sleep(2500);
        const names = await call("workspace.list", { folder: "/notes" }).then((x) => (x.entries ?? x).map((e) => e.path), (e) => ["list: " + e.message]);
        ok(ran && added === true && run2 === "done" && versions && names.includes(path) && !names.some((p) => p.startsWith("/notes/live-plots (copy")), "J12: under sync's journal, a notebook the agent made and ran (a plot, then a next turn's cell and run), its chat left: no copy kept beside it", { ran, added, run2, versions, cells: rec?.cells?.length, names: names.filter((p) => p.includes("live-plots")) });
      }
      // J13, J14: a whole write of the notebook the pane writes (Workspace.write: an agent's workspace_write through
      // another page of this browser, here the notebook page's workspace in a tab open on no notebook): the pane is the
      // writer the write asks. J13: saved, the pane shows it and the journal has it. J14: the person typed in the pane
      // after the agent read it: a conflict, the person's text kept in the pane and the journal
      {
        const path = "/notes/whole.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "w = 1" }, { code: "v = 1" }]), mode: "python" });
        const ref = await refOf(path);
        await send("Page.bringToFront");
        await openNotebook(path, { finish: false, turn });
        const writes = await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`, 10000).catch(() => false);
        const rev0 = (await record(ref))?.rev;
        const A = await tab(`${site}/`);
        const aReady = await A.until(`!!window.__sbTestWs`, 30000);
        await send("Page.bringToFront");
        const nbCells = (cells) => cells.map((c) => ({ cell_type: "code", source: c.code, metadata: {}, outputs: [] }));
        const whole = (cells, base) => Promise.race([
          A.ev(`window.__sbTestWs.write(${JSON.stringify(path)}, { cells: ${JSON.stringify(nbCells(cells))} }, { base: ${base} }).then(() => ({ ok: true }), (e) => ({ ok: false, code: e?.code ?? null, msg: String(e?.message ?? e) }))`),
          sleep(30000).then(() => ({ ok: false, code: "timeout", msg: "no answer in 30 s" })),
        ]);
        const r1 = await call("workspace.read", { path });
        const res = await whole([{ code: "w = 2  # whole" }, { code: "v = 1" }], r1.rev);
        const shown = await until(`(document.querySelector('${PANE} .nb-root .cell textarea')?.value ?? "") === "w = 2  # whole"`, 10000).catch(() => false);
        const rec1 = await record(ref);
        const stillWrites = await ev(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`);
        ok(aReady && writes && res.ok && shown && rec1?.cells?.[0]?.code === "w = 2  # whole" && rec1.rev > rev0 && stillWrites,
          "J13: an agent's whole write of the notebook the pane writes: saved, the pane shows it (still the writer) and the journal has it",
          { aReady, writes, res, shown, rev0, rec1: rec1 && { rev: rec1.rev, cells: rec1.cells?.map((c) => c.code) }, stillWrites });
        // J14: read, then the person types in the pane's second cell, then the agent writes from what it read
        const r2 = await call("workspace.read", { path });
        await ev(`(() => { const t = ${cellJs(1)}.querySelector("textarea"); t.focus(); t.value = "v = 1  # person"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        const res2 = await whole([{ code: "w = 3  # whole" }, { code: "v = 1" }], r2.rev);
        const pane2 = await ev(`[...document.querySelectorAll('${PANE} .nb-root .cell textarea')].map((t) => t.value)`);
        let rec2 = null;
        for (let i = 0; i < 50 && rec2?.cells?.[1]?.code !== "v = 1  # person"; i++) { rec2 = await record(ref); if (rec2?.cells?.[1]?.code !== "v = 1  # person") await sleep(200); }
        ok(!res2.ok && res2.code === "conflict" && pane2?.[0] === "w = 2  # whole" && pane2?.[1] === "v = 1  # person" && rec2?.cells?.[0]?.code === "w = 2  # whole" && rec2?.cells?.[1]?.code === "v = 1  # person",
          "J14: the person typed in the pane after the agent read the notebook: the agent's whole write is a conflict, the person's text kept in the pane and the journal",
          { res2, pane2, rec2: rec2 && { rev: rec2.rev, cells: rec2.cells?.map((c) => c.code) } });
        await A.close();
        await send("Page.bringToFront");
      }
      // J15, J16: the pane still holds the notebook's writer lock but can't save it (a close's first step, freeze, alone:
      // __sbTestPaneFreeze), frozen while a whole write is held at the pane's prepare (J15) or after its ready, at the
      // commit (J16). The pane answers "lost" each time: nothing replaced, shown or saved by it, and the write ends not
      // confirmed (no ok). Once the pane is closed and its lock let go, the same write is saved directly.
      for (const [name, stage] of [["J15", "prepare"], ["J16", "commit"]]) {
        const path = `/notes/whole-frozen-${stage}.ipynb`;
        await call("workspace.create", { path, content: docFor(path, [{ code: "f = 1" }]), mode: "python" });
        const ref = await refOf(path);
        await send("Page.bringToFront");
        await openNotebook(path, { finish: false, turn });
        const writes = await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`, 10000).catch(() => false);
        const A = await tab(`${site}/`);
        const aReady = await A.until(`!!window.__sbTestWs`, 30000);
        await send("Page.bringToFront");
        // (the revision the write is made from, read as the agent reads it, once the pane's own first save under the
        // journal is made: the record unchanged for 2 s)
        let last = -1, since = Date.now();
        for (const t0 = Date.now(); Date.now() - t0 < 15000 && Date.now() - since < 2000; await sleep(200)) {
          const r = (await record(ref))?.rev ?? -1;
          if (r !== last) { last = r; since = Date.now(); }
        }
        const rec0 = await record(ref), base = (await call("workspace.read", { path })).rev;
        const doc = JSON.stringify({ cells: [{ cell_type: "code", source: "f = 2  # whole", metadata: {}, outputs: [] }] });
        const start = (base) => A.ev(`(window.__wres = null, window.__sbTestWs.write(${JSON.stringify(path)}, ${doc}, { base: ${base} }).then(() => ({ ok: true }), (e) => ({ ok: false, code: e?.code ?? null, msg: String(e?.message ?? e) })).then((r) => (window.__wres = r)), 1)`);
        const result = async () => (await A.until(`window.__wres !== null`, 60000)) ? await A.ev(`window.__wres`) : { ok: false, code: "timeout" };
        // (the pane's side held once, at `stage`; every stage it reaches recorded)
        await ev(`(() => { window.__wstages = []; window.__wheld = null; window.__sbTestWritePause = (s) => { window.__wstages.push(s); if (s === ${JSON.stringify(stage)} && !window.__wheld) return new Promise((r) => { window.__wheld = s; window.__wresume = r; }); return null; }; return 1; })()`);
        await start(base);
        const held = await until(`window.__wheld === ${JSON.stringify(stage)}`, 15000).catch(() => false);
        await ev(`(window.__sbTestPaneFreeze(), 1)`);
        const frozen = await ev(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === true`);
        await ev(`(window.__wresume?.(), 1)`);
        const res = await result();
        const stages = await ev(`window.__wstages`);
        const pane = await ev(`[...document.querySelectorAll('${PANE} .nb-root .cell textarea')].map((t) => t.value)`);
        const rec1 = await record(ref);
        await ev(`(window.__sbTestWritePause = null, window.__wresume = null, 1)`);
        ok(writes && aReady && held && frozen && !res.ok && res.code === "busy" && /couldn't confirm/.test(res.msg ?? "") && !stages.includes("wrote") && JSON.stringify(pane) === JSON.stringify(["f = 1"]) && rec1?.rev === base && rec1?.cells?.[0]?.code === "f = 1",
          `${name}: the pane frozen (still holding the writer lock) while a whole write was held at its ${stage}: answered lost, nothing replaced, shown or saved by the pane, and the write not confirmed`,
          { writes, aReady, held, frozen, res, stages, pane, base, rec0rev: rec0?.rev, rec: rec1 && { rev: rec1.rev, cells: rec1.cells?.map((c) => c.code) } });
        // (the pane closed: its writer lock let go, so the write goes straight to the record)
        await ev(`document.querySelector('#close')?.click()`);
        const closed = await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => false);
        const free = await until(`navigator.locks.query().then((q) => !q.held.some((l) => l.name.endsWith(${JSON.stringify(ref)})))`, 15000).catch(() => false);
        await start(base);
        const res2 = await result();
        const rec2 = await record(ref);
        ok(closed && free && res2.ok && rec2?.cells?.[0]?.code === "f = 2  # whole" && rec2.rev > base,
          `${name}: …once the pane is closed and its lock let go, the same write is saved`,
          { closed, free, res2, rec: rec2 && { rev: rec2.rev, cells: rec2.cells?.map((c) => c.code) } });
        await A.close();
        await send("Page.bringToFront");
      }
    } finally {
      for (const x of tabs) await x.close().catch(() => {});
      if (fence0) await putRecord(fence0);
      for (const [i, name] of HIST.entries()) await histFence(name, hist0[i]).catch(() => {});
      event(turn, { type: "turn_finished", outcome: "completed" });
    }
  }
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
  // ======================================================================== A14: reconnect after a reload
  // (its own Chromes and stand-ins, one per case, on this site; in the plain build only: nothing of it is LaTeX's)
  if (!LATEX) {
    try {
      await runA14({ site, ok, want });
      // (runA14 returns at once where its section, reconnect, isn't wanted)
      a14Ran = want("reconnect");
    } catch (e) {
      ok(false, "A14: the cases ran to their end: " + (e?.stack ?? e));
    }
  }
  server.kill();
}
console.log("timing: " + stamps.join(", "));
if (process.env.AGENTS_LATEX === "0") ok(a14Ran, "A14: its cases ran to their end in this build without LaTeX (AGENTS_LATEX=0)", { a14Ran, only: process.env.ONLY ?? null });
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
