// ci: web-browser/notebook order=90
// X1 (design r3) on the full page in headless Chromium: the language's
// environment loads at the user's own actions (pointing at a code cell,
// typing in it, moving onto it with the keyboard, choosing the language in
// the menu), once per language and interpreter, and never from opening, a
// programmatic setMode, or a real element.focus() (which makes trusted focus
// events); Tab before any run completes in Sage; the trigger path's main-
// thread work stays under the 50 ms long-task rule.  Serve web/dist first:
//   bun web/build.ts && bash web/run-tests.sh warm
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-warm-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
// (with `hold`, the page's requests for the files read ahead wait in `held`)
let hold = false; const held = [];
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.method === "Fetch.requestPaused") { if (hold) held.push(m.params.requestId); else send("Fetch.continueRequest", { requestId: m.params.requestId }); } if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
const ready = "window.sagebrush && document.querySelectorAll('#cells .cell').length > 0 && sagebrush.kernel?.ready";
// (the warm-ups the page sent its workers, counted from the document's start: every
// Worker's postMessage wrapped before any page script runs; a new document restarts it)
// (and every MessagePort's: a brokered worker is spoken to through one)
const COUNTER = `(() => { window.__warms = []; const count = (m) => { if (m && m.warm) window.__warms.push(m.sage ? "sage" : m.magma ? "magma" : m.matlab ? "matlab" : "python"); }; for (const C of [Worker, MessagePort]) { const pm = C.prototype.postMessage; C.prototype.postMessage = function (m, ...a) { count(m); return pm.call(this, m, ...a); }; } })();`;
const warms = () => ev("window.__warms.length");
const warmsList = () => ev("window.__warms");
// (long tasks on the page's main thread, from now)
const LONG = `(() => { window.__long = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: false }); return true; })()`;
const rect = (sel) => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const click = async ([x, y]) => {
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
};
const key = async (k, code = k, vk = 0) => {
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
};
const fileNew = async () => {
  const k = await ev("sagebrush.kernel.uid");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await until(`sagebrush.kernel.uid !== ${k} && sagebrush.kernel.ready`, 15000);
  await sleep(300);
};
const toSage = () => ev("sagebrush.notebook.setMode('sage'); true"); // (programmatic, as an agent or a document would)

try {
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: COUNTER });
  await send("Page.navigate", { url: base });
  await until(ready);
  await fileNew();

  // 1. no warm-up without a user's action: opening a new notebook, a programmatic setMode, a real element.focus();
  // then a saved Sage notebook hydrated and restored by a reload (the hardening review's row as frozen)
  const w0 = await warms();
  await toSage();
  await ev("sagebrush.notebook.setInput(sagebrush.notebook.cells()[0], 'factor(12)'); sagebrush.notebook.cells()[0].ta.focus(); true");
  await sleep(300);
  await ev("document.activeElement.blur(); sagebrush.notebook.cells()[0].el.focus(); true");
  await sleep(1500); // (and the document saved)
  ok((await warms()) === w0, `opening, setMode('sage') and element.focus() on a code cell send no warm-up (${await warms() - w0})`);
  await send("Page.reload", {});
  await until(ready);
  await sleep(2500);
  ok((await ev("sagebrush.notebook.mode")) === "sage" && (await ev("sagebrush.notebook.cells()[0].ta.value")) === "factor(12)", "the Sage notebook is restored after the reload");
  ok((await warms()) === 0, `hydrating and restoring a saved Sage notebook sends no warm-up (${await warms()})`);

  // 2. the storm (the hardening review): 20 code cells, 50 trusted actions (clicks and keys) across them while the first warm-up is
  // pending: one warm-up message; the trigger path under the 50 ms long-task rule; then ready
  await ev("(() => { const nb = sagebrush.notebook; while (nb.cells().length < 20) nb.addCell('', null, false); return nb.cells().length; })()");
  await ev(LONG);
  const t0 = await ev("performance.now()");
  const tas = await ev("sagebrush.notebook.cells().map((c, i) => i)"); // (20)
  for (let i = 0; i < 50; i++) {
    const j = i % tas.length;
    if (i % 2 === 0) await click(await ev(`(() => { const ta = sagebrush.notebook.cells()[${j}].ta; ta.scrollIntoView({ block: "center" }); const r = ta.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    else await key("a", "KeyA", 65);
  }
  const pendingAtEnd = await ev("sagebrush.kernel.modeState.get('sage')?.state");
  ok((await warms()) === 1 && JSON.stringify(await warmsList()) === '["sage"]', `50 trusted actions across 20 code cells: one Sage warm-up message (${await warms()}; the entry ${pendingAtEnd} after the last)`);
  await sleep(200);
  const long = await ev(`window.__long.filter(([s]) => s >= ${t0} && s <= ${t0} + 5000)`);
  ok(long.every(([, d]) => d <= 50), `the trigger path: no long task over 50 ms on the main thread (${JSON.stringify(long)})`);
  await until("sagebrush.kernel.modeState.get('sage')?.state === 'ready'", 60000);
  ok((await warms()) === 1, "the warm-up's answer made Sage ready, and nothing more was sent");

  // 3. Tab before any run completes in Sage
  await fileNew(); await toSage();
  await click(await rect("#cells .cell .ed textarea"));
  await ev("(() => { const ta = sagebrush.notebook.cells()[0].ta; ta.focus(); ta.value = ''; return true; })()");
  await send("Input.insertText", { text: "graphs.Pet" });
  await key("Tab", "Tab", 9);
  await until("sagebrush.notebook.cells()[0].ta.value.startsWith('graphs.Petersen')", 60000);
  ok(true, `Tab before any run completes in Sage: ${await ev("sagebrush.notebook.cells()[0].ta.value")}`);

  // 4. a real tap (touch, not a mouse): one warm-up
  await fileNew(); await toSage();
  const before4 = await warms();
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const [tx, ty] = await rect("#cells .cell .ed textarea");
  await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: tx, y: ty }] });
  await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(300);
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  ok((await warms()) === before4 + 1, `a real tap on a code cell sends one warm-up (${await warms() - before4})`);

  // 5. the keyboard: command mode, an arrow onto a code cell: one warm-up
  await fileNew(); await toSage();
  const before5 = await warms();
  await ev("sagebrush.notebook.addCell('', null, false); sagebrush.notebook.cells()[0].el.focus(); true");
  await key("ArrowDown", "ArrowDown", 40);
  await sleep(300);
  ok((await warms()) === before5 + 1, `moving onto a code cell with the keyboard sends one warm-up (${await warms() - before5})`);

  // 6. the language menu, used with the keyboard (trusted): one warm-up for the chosen language
  await fileNew();
  await ev("document.querySelector('#mode').focus(); true");
  const before6 = await warms();
  await key("ArrowDown", "ArrowDown", 40); // (python -> the next option: a trusted change)
  await sleep(500);
  const chosen = await ev("sagebrush.notebook.mode");
  ok(chosen !== "python" && (await warms()) === before6 + 1 && (await ev("window.__warms.at(-1)")) === chosen, `choosing ${chosen} in the menu sends one warm-up for it (${await warms() - before6})`);

  // 7. reading ahead: a Magma cell run, then the page left alone: the later modules are fetched and imported, then no
  // more is asked; an elliptic curve then works
  await fileNew();
  await ev("sagebrush.notebook.setMode('magma'); true");
  const before7 = await warms();
  await sleep(2500);
  ok((await warms()) === before7, `Magma chosen and nothing run: nothing read ahead (${await warms() - before7})`);
  const magma = async (code) => {
    await ev(`(async () => { const nb = sagebrush.notebook, c = nb.cells()[0]; nb.setInput(c, ${JSON.stringify(code)}); await nb.run(c); return true; })()`);
    return ev("sagebrush.notebook.cells()[0].out.textContent");
  };
  await magma("1+1;");
  const idle = await ev("(navigator.deviceMemory ?? 8) >= 4");
  if (idle) await until("sagebrush.kernel.aheadOver === sagebrush.kernel.generation", 60000);
  else await sleep(4000);
  const n7 = (await warms()) - before7;
  ok(idle ? n7 >= 4 : n7 === 0, `idle after a Magma run: ${n7} requests read ahead${idle ? "" : " (little memory here: none)"}`);
  await sleep(2500);
  ok((await warms()) - before7 === n7, "then no more");
  ok(/37/.test(await magma("Conductor(EllipticCurve([0,0,1,-1,0]));")), "an elliptic curve after it");

  // 8. a step's download that takes long: a cell run meanwhile doesn't wait for it, and a Stop keeps the variables
  if (idle) {
    await send("Network.enable");
    await send("Network.setBypassServiceWorker", { bypass: true });
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await fileNew();
    // (asked of the interpreter itself: the notebook forgets a cell's names when the cell is run with other code)
    const run = (code, mode, stop = 0) => ev(`new Promise((said) => {
      let s = ""; const over = (m) => said(s + (m ?? ""));
      sagebrush.kernel.execute(${JSON.stringify(code)}, { mode: "${mode}" }, { start() {}, out(t) { s += t; }, display() {}, interact() {}, clear() {}, done: () => over(), stopped: over, skipped: () => over("skipped") });
      if (${stop}) setTimeout(() => sagebrush.kernel.interrupt(), ${stop});
    })`);
    await run("x := 42; 1+1;", "magma");
    hold = true;
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/lib/mod-sage-*" }] });
    for (let i = 0; i < 100 && !held.length; i++) await sleep(100);
    ok(held.length > 0, `a step's files are on their way (${held.length} requests held)`);
    const t = Date.now(), said = await run("x;", "magma");
    ok(/42/.test(said) && Date.now() - t < 1500 && held.length > 0, `a cell run meanwhile answers at once (${Date.now() - t} ms)`);
    ok(/KeyboardInterrupt/.test(await run("import time; time.sleep(10)", "python", 300)), "a Stop meanwhile stops the cell");
    await sleep(2500);
    ok(/42/.test(await run("x;", "magma")), "and the interpreter and its variables are kept");
    hold = false;
    for (const requestId of held.splice(0)) send("Fetch.continueRequest", { requestId });
    await until("sagebrush.kernel.aheadOver === sagebrush.kernel.generation", 60000);
    ok(/37/.test(await run("Conductor(EllipticCurve([0,0,1,-1,0]));", "magma")), "then the rest is read ahead");
    await send("Fetch.disable");
  }
} catch (e) {
  ok(false, String(e?.message ?? e).slice(0, 300));
} finally {
  ws.close();
  // (Chromium writes into its profile until it exits: wait for it, then remove it)
  const exited = new Promise((r) => chrome.once("exit", r));
  chrome.kill();
  await Promise.race([exited, sleep(5000)]);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
