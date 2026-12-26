// ci: web-browser/notebook order=64
// A tab opens its own notebook again when it is reloaded, not the one opened last in any tab (index.html tabNotebook),
// on the full page in headless Chromium.  Serve web/dist first:
//   bun web/build.ts && bash web/run-tests.sh tab-notebook
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const profile = mkdtempSync(join(tmpdir(), "sb-tab-notebook-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const port = await devtoolsPort(profile);
const list = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const errors = [];
async function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown") errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 400));
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
  const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
  await send("Runtime.enable");
  const p = { id: target.id, send, ev, until };
  // (the notebook shown, by the first line of its first cell; the page up, its interpreter ready)
  p.up = () => until("!window.beforeLoad && window.sagebrush && sagebrush.kernel?.ready && sagebrush.history !== null && document.querySelectorAll('#cells .cell').length > 0");
  p.shown = () => ev("sagebrush.notebook.cells()[0].ta.value");
  p.load = async (go) => { await ev("sagebrush.notebook.saved().then(() => (window.beforeLoad = true))"); await go(); await p.up(); return p.shown(); };
  p.reload = () => p.load(() => send("Page.reload"));
  p.go = (query) => p.load(() => send("Page.navigate", { url: new URL(query, base).href }));
  // (File > New, its first cell this text; its id)
  p.make = async (text) => {
    const k = await ev("sagebrush.kernel.uid");
    await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
    await until(`sagebrush.kernel.uid !== ${k} && sagebrush.kernel.ready`, 15000);
    await ev(`(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[0], ${JSON.stringify(text)}); return nb.saved().then(() => true); })()`);
    return last(p);
  };
  p.close = () => fetch(`http://127.0.0.1:${port}/json/close/` + target.id);
  return p;
}
const last = (p) => p.ev("localStorage.getItem('sagebrush-current')");
const newTab = async (query = "") => { const p = await attach(await (await fetch(`http://127.0.0.1:${port}/json/new?` + encodeURIComponent(new URL(query, base).href), { method: "PUT" })).json()); await p.up(); return p; };
const pathOf = (p, id) => p.ev(`Promise.all(["/", "/Trash"].map((at) => sagebrush.workspace.list(at, { recursive: true }))).then((l) => l.flat().find((e) => e.kind === "notebook" && e.ref === ${JSON.stringify(id)})?.path ?? null)`);
// (what `run` made the page say went wrong, if anything)
const said = (p) => p.ev("document.querySelector('#status').textContent");

try {
  // two tabs, each with a notebook of its own; the second's opened last
  const a = await newTab(), idA = await a.make("# A");
  const b = await newTab(), idB = await b.make("# B");
  ok(idA !== idB && (await last(a)) === idB, "two notebooks, B opened last");
  ok((await a.reload()) === "# A", "tab 1 reloaded: its own notebook, A");
  ok((await b.reload()) === "# B", "tab 2 reloaded: B");
  const c = await newTab();
  ok((await c.shown()) === "# B", "a new tab: the notebook opened last, B");
  await c.close();
  ok((await a.go("?reactive=0")) === "# A", "tab 1 with ?reactive=0: A");
  await a.go("?reactive=1");

  // a duplicated tab has a copy of the tab's storage, as one a page opens does: the same notebook in both
  await b.reload();
  const before = new Set((await list()).map((t) => t.id));
  await a.ev("window.open(location.href), true");
  let dup;
  for (let i = 0; i < 100 && !dup; i++) { dup = (await list()).find((t) => t.type === "page" && !before.has(t.id)); if (!dup) await sleep(100); }
  const d = await attach(dup);
  await d.up();
  ok((await d.shown()) === "# A", "a copy of tab 1: A, though B was opened last");
  await d.close();

  // a page inside the tab's page shares its storage: it doesn't change what the tab opens
  await b.reload();
  await a.ev("(() => { const f = document.createElement('iframe'); f.id = 'inside'; f.src = '/'; document.body.append(f); return true; })()");
  await a.until("document.querySelector('#inside').contentWindow.sagebrush?.notebook.cells()[0]?.ta.value === '# B'");
  ok((await a.reload()) === "# A", "a page inside tab 1 showed B: tab 1 reloaded is A");

  // the address's own notebook first, and the tab's from then on
  ok((await a.go("?nb=" + idB)) === "# B" && (await a.reload()) === "# B", "tab 1 with ?nb=B: B, and B again when reloaded");
  ok((await a.go("?nb=" + idA)) === "# A", "...and back to A");

  // ?resume=: the copy it makes is that tab's
  const at = await a.ev("sagebrush.history.head()");
  const r = await newTab(`?resume=${encodeURIComponent(idA)}&at=${encodeURIComponent(at)}`), idR = await last(r);
  const nameR = await r.ev("document.querySelector('#nbname').value");
  ok(idR !== idA && /\(at version \d+\)$/.test(nameR), "a version resumed in a new tab: " + nameR);
  await b.reload();
  await r.reload();
  ok((await last(r)) === idR, "that tab reloaded: the copy, not made again");
  await a.reload();
  ok((await last(a)) === idA, "tab 1 reloaded: A still");

  // another tab holds the workspace's lock for long: tab 1 still opens its notebook, without waiting for it
  await b.reload();
  await a.ev("sagebrush.notebook.saved().then(() => (window.beforeLoad = true))");
  await b.ev("new Promise((held) => void __sbTestWs.locked(() => new Promise((r) => { window.release = r; held(true); })))");
  const from = Date.now();
  await a.send("Page.reload");
  const opened = await a.until("!window.beforeLoad && window.sagebrush?.kernel?.ready && document.querySelectorAll('#cells .cell').length > 0", 40000).catch(() => false);
  const took = ((Date.now() - from) / 1000).toFixed(1), held = await a.ev("typeof __sbTestWs === 'undefined'");
  ok(opened && (await a.shown()) === "# A", `tab 1 reloaded while tab 2 holds the lock: ${opened ? "A" : "nothing opened"} (${took} s)`);
  ok(held, "...the lock held all the while");
  await b.ev("release(), true");
  await a.up();
  ok((await a.shown()) === "# A", "the lock let go: A still");

  // a tab's notebook gone meanwhile: the one opened last, and no error.  In Trash, then deleted for good
  await b.reload();
  const pathA = await pathOf(b, idA), pathR = await pathOf(b, idR);
  await b.ev(`sagebrush.workspace.remove(${JSON.stringify(pathA)}).then(() => true)`);
  ok(/^\/Trash\//.test(await pathOf(b, idA)), `tab 2 moved A to Trash: ${pathA}`);
  ok((await a.reload()) === "# B" && !/could not|error/i.test(await said(a)), "tab 1 reloaded: B, no error said: " + (await said(a)));
  await b.ev(`sagebrush.workspace.remove(${JSON.stringify(pathR)}).then(() => __sbTestWs.emptyTrash()).then(() => true)`);
  ok(!(await pathOf(b, idR)), "tab 2 deleted the copy for good");
  ok((await r.reload()) === "# B" && !/could not|error/i.test(await said(r)), "its tab reloaded: B, no error said: " + (await said(r)));
  ok(errors.length === 0, "no error thrown in any tab" + (errors.length ? ": " + errors.join("\n") : ""));
} catch (e) {
  ok(false, String(e.stack ?? e));
} finally {
  chrome.kill();
  await sleep(200);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
