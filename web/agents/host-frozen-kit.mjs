// ci: none (shared by the suites about a connection that freezes; not shipped)
// The page in headless Chromium, paired with an assembled host, with stand-ins for its agents, through a line that can be
// frozen and let go: what's sent into it meanwhile lies there, as when a laptop sleeps or a network is gone.
import { spawn } from "node:child_process";
import { connect as dialTcp, createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { Beats } from "../../host/src/beat.ts";
import { startHost } from "../../host/test/host-yes.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

// Only the tab with the unanswered send skips time. Between steps the clock runs at
// normal speed, including during reload, reconnect and all the races between tabs.
// Keep native timers, but track when each callback is due so we can run the next
// one and return to the event loop (including its microtasks) before stepping again.
function pageClock() {
  if (window !== top) return;
  const wall = Date.now, steady = performance.now.bind(performance);
  const before = Number(sessionStorage.getItem("__skipped"));
  let skip = 0, n = 1e9;
  Date.now = () => wall() + before + skip;
  performance.now = () => steady() + skip;
  const later = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window), timers = new Map();
  const arm = (t) => { t.handle = later(t.run, Math.max(0, t.at - performance.now())); };
  function timer(repeat, f, ms = 0, ...args) {
    const id = ++n, delay = Math.max(0, Number(ms) || 0);
    const t = { at: performance.now() + delay, run() {
      if (!repeat) timers.delete(id);
      else { t.at = Math.max(t.at + delay, performance.now()); arm(t); }
      f.apply(window, args);
    } };
    timers.set(id, t);
    arm(t);
    return id;
  }
  window.setTimeout = timer.bind(null, false);
  window.setInterval = timer.bind(null, true);
  window.clearInterval = window.clearTimeout = (id) => {
    clear(timers.get(id)?.handle ?? id);
    timers.delete(id);
  };
  window.__step = (limit) => {
    let next;
    for (const t of timers.values()) if (!next || t.at < next.at) next = t;
    if (!next) return null;
    const ms = Math.max(0, Math.ceil(next.at - performance.now()));
    if (ms > limit) return null;
    skip += ms;
    sessionStorage.setItem("__skipped", before + skip);
    for (const t of timers.values()) {
      clear(t.handle);
      if (t !== next) arm(t);
    }
    next.run();
    return ms;
  };
}

/** `suite(K, line)`: the page, paired with a host through a line that it can freeze, one chat (A) begun there. */
export async function frozenHost(suite, { clock = false } = {}) {
  let server;
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const origin = `http://127.0.0.1:${port}`;
  const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostfrozen-"));
  const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

  // (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
  //  home)
  const home = mkdtempSync(join(tmpdir(), "sb-agents-hfrozen-"));
  const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
  process.env.STUB_LOG = join(home, "stub.log");
  process.env.STUB_HOLD = join(home, "hold");
  const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
  // While the line holds the bytes, the host's deadline clock must advance by
  // just as much. Leave the epoch and the actual check for a late call alone.
  let skipped = 0;
  const now = Beats.prototype.now;
  if (clock) Beats.prototype.now = function () { const b = now.call(this); return { ...b, t: b.t + skipped }; };
  const H = startHost({ ...hostOpts, port: 0 });

  // (the line to it: while `frozen`, what's sent into any of its connections lies there, and comes out when it's let go;
  //  `mute`: only what the host says lies there: it gets everything)
  const line = { frozen: false, mute: false }, held = [];
  const thaw = () => { line.frozen = line.mute = false; for (const f of held.splice(0)) f(); };
  const way = createServer({ allowHalfOpen: true }, (a) => {
    const b = dialTcp({ port: H.transport.loopbackPort, host: "127.0.0.1", allowHalfOpen: true }), on = (f) => (line.frozen ? held.push(f) : f()), back = (f) => (line.mute ? held.push(f) : on(f));
    a.on("data", (d) => on(() => b.write(d))); b.on("data", (d) => back(() => a.destroyed || a.write(d)));
    a.on("end", () => on(() => b.end())); b.on("end", () => on(() => a.end())); a.on("close", () => on(() => b.end()));
    a.on("error", () => {}); b.on("error", () => {});
  });
  await new Promise((r) => way.listen(0, "127.0.0.1", r));

  let code = 1;
  try {
    const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
    let targets;
    for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
    const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await new Promise((r) => (cdp.onopen = r));
    let n = 0;
    const waiting = new Map();
    let exceptions = [];
    cdp.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
      else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    };
    const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
    const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
    // Keep the original deadline, counting both elapsed and skipped time.
    const whileFrozen = async (expr, ms, words) => {
      if (!clock || !line.frozen) throw new Error("clock needs a frozen line");
      const end = Date.now() + skipped + ms;
      // Let the page post the message and bytes reach the proxy in real time.
      if (words) {
        await until(`!!${row(words)}`, ms);
        while (!held.length && Date.now() + skipped < end) await sleep(10);
      }
      while (Date.now() + skipped < end) {
        if (await ev(expr)) return;
        const step = await ev(`__step(${end - Date.now() - skipped})`);
        if (step === null) {
          // No timer left within the budget. A paint or other event can still arrive.
          const left = end - Date.now() - skipped;
          if (left > 0) return until(expr, left);
          break;
        }
        skipped += step;
      }
      throw new Error("timeout: " + expr);
    };

    if (clock) await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${pageClock})()` });
    await send("Runtime.enable");
    await send("Page.enable"); await plainBox(send);
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    const go = async (url) => {
      await send("Page.navigate", { url });
      await sleep(300);
      await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
      await sleep(300);
    };

    const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
    const log = text("#log"), who = text("#who");
    const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);
    const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
    // (a click in the box, as a person's: it may be drawn, not being written in, since the page last changed)
    const box = async () => {
      if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
        const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
        await until(`!!document.querySelector("#editor textarea")`, 5000).catch(() => {});
      }
      await ev(`(document.querySelector("#editor textarea")?.focus(), true)`);
    };
    const say = async (t) => { await box(); await send("Input.insertText", { text: t }); await sleep(60); await enter(); };
    const turns = (k) => `document.querySelectorAll("#log .turn").length === ${k} && !/Working|Thinking…/.test(${log})`;

    // (the page's messages to the host held back `__slow` ms, in order: what a slow line does; nothing heard from it while
    //  `__deaf`)
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const s = WebSocket.prototype.send, q = []; let t = 0; window.__slow = +(sessionStorage.getItem('__slow0') ?? 0); const add = WebSocket.prototype.addEventListener, on = Object.getOwnPropertyDescriptor(WebSocket.prototype, "onmessage"), hear = (f) => f && function (e) { if (!window.__deaf) return f.call(this, e); }; WebSocket.prototype.addEventListener = function (k, f, ...r) { return add.call(this, k, k === "message" && typeof f === "function" ? hear(f) : f, ...r); }; Object.defineProperty(WebSocket.prototype, "onmessage", { ...on, set(f) { on.set.call(this, hear(f)); } }); const pump = () => { t = 0; while (q.length && q[0].at <= Date.now()) { const { w, x } = q.shift(); if (w.readyState === 1) s.call(w, x); } if (q.length) t = setTimeout(pump, q[0].at - Date.now()); }; WebSocket.prototype.send = function (x) { q.push({ at: Date.now() + (window.__slow ?? 0), w: this, x }); if (!t) pump(); }; })()` });
    // (and the page's opening held back while the session says so: its files wait for a lock)
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { if (!sessionStorage.getItem("__late")) return; const r = LockManager.prototype.request; window.__opening = true; setTimeout(() => (window.__opening = false), 3000); LockManager.prototype.request = async function (...a) { while (window.__opening) await new Promise((f) => setTimeout(f, 50)); return r.apply(this, a); }; })()` });
    const type = async (t) => { await box(); await send("Input.insertText", { text: t }); await sleep(60); };
    const inBox = text("#editor");
    const shownId = () => ev(`document.querySelector("#threads .thread.on")?.dataset.thread`);
    const said = (id) => (H.chats.get(id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message").map((e) => e.params.text);
    const drafts = () => ev(`JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")`);
    const made = async (words) => { await until(`/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 15000); const id = await shownId(); await until(turns(1), 15000); void words; return id; };

    // ---- paired through the line; a first chat there
    await go(`${origin}/agents/?speed=20&setup=1`);
    await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
    exceptions = [];
    await go(`${origin}/agents/?speed=20#${H.transport.pairing().query.replace(/port=\d+/, `port=${way.address().port}`)}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await click("dialog[open] .sb-yes");
    await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000);
    await say("hello there");
    const A = await made();
    // (whatever the page ever says of a message not sent)
    const watch = () => ev(`(window.__said = [], new MutationObserver(() => { if (/Not sent/.test(document.body.innerText)) window.__said.push(document.body.innerText.match(/.{0,40}Not sent.{0,60}/)[0]); }).observe(document.body, { childList: true, subtree: true, characterData: true }), true)`);
    await watch();
    const row = (words) => `[...document.querySelectorAll("#log .user")].find((x) => x.innerText.includes(${JSON.stringify(words)}))`;
    const press = (words, name) => ev(`([...(${row(words)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${JSON.stringify(name)})?.click(), true)`);
    const inDoubt = (words) => `/No answer from lab box yet: it may have arrived/.test(${row(words)}?.innerText ?? "") && [...${row(words)}.querySelectorAll("button")].some((b) => b.textContent === "Take back")`;
    const once = (words) => said(A).filter((x) => x === words).length;

    const withdrawn = () => H.chats.get(A).after(0, 1e6).filter((e) => e.method === "chat.receipt" && e.params.reason === "withdrawn").length;
    const count = () => H.chats.get(A).after(0, 1e6).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_started").length;
    // (counted only once the host runs nothing and has nothing waiting: a message said behind a running turn has its own yet to come)
    const idle = async () => { for (const t = Date.now(); Date.now() - t < 20000; await sleep(50)) { const c = H.chats.list().find((x) => x.id === A); if (!c.running && !c.queued) return; } throw new Error("timeout: the host still runs something"); };
    const settled = () => idle().then(() => until(turns(count()), 20000)).then(() => sleep(300));
    const connected = () => until(`!!document.querySelector("#threads .thost .conn.on")`, 60000);
    const otherClock = () => `{ const wall = Date.now; Date.now = () => wall() + ${skipped}; }`;
    await suite({ whileFrozen, otherClock, ok, sleep, origin, H, held, thaw, send, ev, until, seen, go, text, log, click, enter, box, say, turns, type, inBox, said, row, press, inDoubt, once, A, watch, withdrawn, count, settled, connected, cdpPort, drafts }, line);
    ok("HZ-errors", !exceptions.length, "no errors on the page", exceptions);
    code = fails ? 1 : 0;
  } catch (e) {
    console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
  } finally {
    if (clock) Beats.prototype.now = now;
    try { H.stop(); } catch {}
    chrome.kill("SIGKILL");
    server?.kill("SIGKILL");
    await sleep(200);
    rmSync(profile, { recursive: true, force: true });
    if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
  }
  process.exit(code);
}
