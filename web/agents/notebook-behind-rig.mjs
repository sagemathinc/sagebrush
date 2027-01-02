// The two suites of notebooks that go on when nobody looks at them (test-agents-notebook-behind.mjs, -behind-more.mjs):
// the site, a host with seven notebooks, headless Chrome on the Agents page's next UI paired with it, and what they press.
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
export const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-nbbehind-profile-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", ...(process.env.SB_TEST_GL ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : ["--disable-gpu"]), "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-nbbehind-"));
mkdirSync(join(home, "proj"));
export const CODE = {
  first: `x = 41\nprint("made x")`,
  after: `print("x is", x)`,
  ticks: `import time as t2\nfor i2 in range(40):\n    print("t%d;" % i2, end="", flush=True)\n    t2.sleep(0.1)`,
  long: `import time as t1\nfor i1 in range(6000):\n    t1.sleep(0.1)`,
};
export const file = join(home, "proj", "run.ipynb"), notebook = JSON.stringify({ cells: Object.entries(CODE).map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3" } }, nbformat: 4, nbformat_minor: 5 });
for (const f of ["run", "n1", "n2", "n3", "n4", "n5", "n6"]) writeFileSync(join(home, "proj", `${f}.ipynb`), notebook);
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
export const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
export let H = startHost({ ...hostOpts, port: 0 });
/** The host stopped, `meanwhile`, and started again where it was. */
export async function hostAgain(meanwhile = () => {}) { const port = H.transport.loopbackPort; H.stop(); await sleep(200); await meanwhile(); H = startHost({ ...hostOpts, port }); }
const LOC = `machine:${H.transport.keys.id}`;

/** The page, paired with the host, and what a suite does with it. `other`: in another browser, with nothing of the first one's;
 *  "tab": in another tab of the first one. */
export async function openPage(other = false, init) {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  let page = targets.find((t) => t.type === "page");
  if (other === "tab") page = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json());
  else if (other) {
    const all = new WebSocket((await fetch(`http://127.0.0.1:${cdpPort}/json/version`).then((r) => r.json())).webSocketDebuggerUrl);
    await new Promise((r) => (all.onopen = r));
    const ask = (method, params) => new Promise((r) => { all.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) r(m.result); }; all.send(JSON.stringify({ id: 1, method, params })); });
    const { browserContextId } = await ask("Target.createBrowserContext", {}), { targetId } = await ask("Target.createTarget", { url: "about:blank", browserContextId, width: 1600, height: 900 });
    page = { webSocketDebuggerUrl: `ws://127.0.0.1:${cdpPort}/devtools/page/${targetId}` };
  }
  const cdp = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), exceptions = [], frames = new Map(), contexts = new Map();
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Target.attachedToTarget") { frames.set(m.params.sessionId, 1); cdp.send(JSON.stringify({ id: ++n, method: "Runtime.enable", sessionId: m.params.sessionId })); }
    else if (m.method === "Target.detachedFromTarget") frames.delete(m.params.sessionId);
    else if (m.method === "Runtime.executionContextCreated" && !m.sessionId && m.params.context.auxData?.isDefault) contexts.set(m.params.context.id, 1);
    else if (m.method === "Runtime.executionContextDestroyed" && !m.sessionId) contexts.delete(m.params.executionContextId);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); if (sessionId) setTimeout(() => { if (waiting.delete(id)) r({}); }, 5000); cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  /** in a frame of the page, whichever process has it: the newest where `is` holds (`frameCalls`: first, once) */
  const frameCalls = () => send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  const inFrame = async (is, expression) => {
    const at = async (x, s, contextId) => { const r = await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) }, s); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    for (const [s, c] of [...[...frames.keys()].reverse().map((s) => [s]), ...[...contexts.keys()].reverse().map((c) => [undefined, c])]) if (await at(`!!(${is})`, s, c).catch(() => false)) return at(expression, s, c);
    throw new Error("no such frame");
  };
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  // (web/workspace/tt-on.ts)
  if (globalThis.sbHistories) await send("Page.addScriptToEvaluateOnNewDocument", { source: "globalThis.sbHistories = true" });
  if (init) await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${init.toString()})()` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  // (the notebooks' interpreters that are there now: made, and not ended; each in a runner's frame, or in a worker of the page)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    window.__interpreters = () => __kernels.size + document.querySelectorAll('iframe[src*="runner/"]').length;
    const W = Worker, there = (window.__kernels = new Set());
    window.Worker = class extends W { constructor(u, o) { super(u, o); if (/sagebrush-worker/.test(u)) there.add(this); } terminate() { there.delete(this); super.terminate(); } };
    // (a notebook's close waits for its save with Promise.race: those begun while __hold is on wait for __free())
    const race = Promise.race.bind(Promise), held = new Promise((r) => { window.__free = () => (r(), true); });
    window.__hold = false;
    Promise.race = (l) => (window.__hold ? held.then(() => race(l)) : race(l));
  })()` });
  const kernels = () => ev(`__interpreters()`), left = (n, ms) => seen(`__interpreters() === ${n}`, ms);
  const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(300); writeFileSync(join(process.env.SHOTS, `nb-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(loaded); await sleep(300); };
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  // (the notebook shown, and its cells by their code)
  const nb = `[...document.querySelectorAll('#artifacts .nb-root')].find((x) => x.offsetParent !== null)`;
  const cell = (k) => `[...${nb}.querySelectorAll('.cell')].find((c) => c.querySelector('textarea')?.value === ${JSON.stringify(CODE[k])})`;
  const out = (k) => `(${cell(k)}?.querySelector('.out')?.innerText ?? "")`;
  const run = (k) => press(`${cell(k)}.querySelector('.runb')`);
  const idle = (k) => `!/running|queued/.test(${cell(k)}?.className ?? "running")`;
  const opened = (first) => until(`!!${nb} && !!${first ? `[...${nb}.querySelectorAll('.cell')].find((c) => c.querySelector('textarea')?.value === ${JSON.stringify(first)})` : cell("first")}`, 20000);
  // (a host's notebook runs there till it's told to run here)
  const where = `(document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-where")?.textContent ?? "")`;
  const hereToo = async () => { if (await ev(`/Runs on /.test(${where})`)) { await press(`[...document.querySelectorAll('[data-nb="runon"]')].at(-1)`); await until(`/Runs in this browser/.test(${where})`, 10000); } };
  const show = async (name = "run.ipynb", first) => { await until(`!!${row("proj")}`, 15000); for (let i = 0; i < 4 && !(await seen(`!!${row(name)}`, i ? 2500 : 500)); i++) await press(row("proj")); await until(`!!${row(name)}`, 10000); await press(row(name)); await opened(first); await hereToo(); };

  // (as a person does in the tree: F2, the new name, Enter)
  const key = async (k, code, vk, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
  const rename = async (sel, to) => {
    await until(`!!${sel}`, 15000);
    await ev(`(${sel}.focus(), true)`);
    await key("F2", "F2", 113);
    const field = `document.querySelector("#side-files-body input.ft-input")`;
    await until(`!!${field}`, 5000);
    await sleep(50);
    await ev(`(${field}.focus(), ${field}.select(), true)`);
    await send("Input.insertText", { text: to });
    await key("Enter", "Enter", 13);
  };
  const TICKS = Array.from({ length: 40 }, (_, i) => `t${i};`).join("");
  const chats = `[...document.querySelectorAll("#threads .thread")].filter((b) => b.dataset.thread)`;
  const current = () => ev(`new URLSearchParams(location.search).get("chat")`);
  const toChat = async (id) => { await press(`${chats}.find((b) => b.dataset.thread === ${JSON.stringify(id)})`); await until(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(id)}`, 5000); };
  // (a chat with something in it, so it stays in the list)
  const newChat = async (text) => {
    const was = await current();
    await press(`document.querySelector("#new")`);
    // (with a host paired it asks where)
    const where = `[...document.querySelectorAll(".new-menu button")].find((b) => /^In this browser/.test(b.innerText))`;
    await until(`!!${where}`, 10000);
    await press(where);
    await until(`new URLSearchParams(location.search).get("chat") !== ${JSON.stringify(was)}`, 5000);
    const id = await current();
    await ev(`(() => { const t = document.querySelector("#editor textarea"); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    return id;
  };
  const asked = `!!document.querySelector("dialog[open]")`;
  const act = async () => { await press(`document.querySelector("#activity-btn")`); await until(`!!document.querySelector(".win")?.offsetParent || !!document.querySelector("dialog.win[open]")`, 10000); };
  const book = `document.querySelector(".act-notebooks .act-run")`, books = `document.querySelectorAll(".act-notebooks .act-run").length`;
  const bookButton = (t) => `[...(${book}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${JSON.stringify(t)})`;
  const shut = () => press(`document.querySelector('.win [data-key="close"]')`);

  /** Another tab of the browser, at `url`. */
  const tab = async (url) => {
    const t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json()), w = new WebSocket(t.webSocketDebuggerUrl), wait = new Map();
    await new Promise((r) => (w.onopen = r));
    let k = 0;
    const send = (method, params = {}) => new Promise((r) => { const id = ++k; wait.set(id, r); w.send(JSON.stringify({ id, method, params })); });
    w.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true }); wait.get(m.id)?.(m.result ?? m.error); wait.delete(m.id); };
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    const seen = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
    await send("Runtime.enable"); await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url }); await seen(loaded);
    return { ev, seen, again: async () => { await send("Page.reload"); await sleep(1000); await seen(loaded); }, press: async (sel) => { await seen(`!!${sel}`); return ev(`(${sel}.click(), true)`); }, close: async () => { await send("Page.navigate", { url: "about:blank" }); await sleep(500); await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`); w.close(); await sleep(300); } };
  };

  const made = { tab, ev, seen, until, send, press, key, rename, go, kernels, left, shot, frameCalls, inFrame, row, nb, cell, out, run, idle, opened, show, TICKS, chats, current, toChat, newChat, asked, act, book, books, bookButton, shut, exceptions, notebook };
  if (other === "tab") { await go(`${origin}/agents/?editor=plain&speed=20`); await until(`!!document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 30000); return made; }
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`${origin}/agents/?editor=plain&speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  // (paired and connected: New asks where from then on)
  await until(`!document.querySelector("dialog[open]") && !!document.querySelector("#threads .thost .conn")?.classList.contains("on") && /lab box/.test(document.querySelector("#threads")?.innerText)`, 30000);
  return made;
}
/** Runs a suite: its checks counted, everything ended after. */
export async function suite(run, init) {
  let code = 1;
  try {
    await run(await openPage(false, init));
    console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
    code = fails ? 1 : 0;
  } catch (e) {
    console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 900));
  } finally {
    try { H.stop(); } catch {}
    chrome.kill("SIGKILL");
    server?.kill("SIGKILL");
    await sleep(200);
    rmSync(profile, { recursive: true, force: true });
    if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
  }
  process.exit(code);
}
