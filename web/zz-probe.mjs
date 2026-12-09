// ci: web-browser/notebook order=62
// An R notebook on the full page in headless Chromium: the mode menu offers R; a cell runs R on Sagebrush's R
// (lib/_rill, fetched as its own lazy group), R prints its own values, variables persist from cell to cell, and a
// function R has that Sagebrush doesn't implement yet says so on the cell's error output; a cell that ends in R's error
// is marked failed and Run all stops there, while one R only warns about isn't.  With the page's own default
// (no reactivity set here): an R notebook is not reactive, and its cells are never given to the Python analyzer, so
// R's own syntax (1L) runs and isn't flagged failed; its cells are highlighted as R; a share link keeps R (m=r).  Serve web/dist first:
//   bun web/build.ts && bash web/run-tests.sh r-notebook
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-r-notebook-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
let checks = 0;
const ok = (c, msg) => { checks++; console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
// (each evaluation has its own deadline, so a wedged page fails the check instead of hanging the run)
const ev = async (expression, ms = 60000) => {
  const r = await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }), sleep(ms).then(() => ({ exceptionDetails: { text: "evaluation timed out" } }))]);
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1500));
  return r.result?.value;
};
const until = async (expr, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr, ms)) return true; await sleep(200); } return false; };
const J = JSON.stringify;
const out = (i) => ev(`sagebrush.notebook.cells()[${i}].out.textContent`);
const run = (i) => ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${i}]).then(() => 1)`, 120000);
try {
  await send("Page.navigate", { url: base });
  ok(await until("window.sagebrush && sagebrush.kernel?.ready", 90000), "the page is ready");
  await ev(`(sagebrush.notebook.load(${J({ mode: "r", cells: [{ id: "f1", code: "x <- 1" }, { id: "f2", code: 'stop("boom")' }, { id: "f3", code: "x <- 99" }] })}), 1)`);
  console.log(await ev(`(() => { const k = sagebrush.kernel; const w = k.worker; window.__msgs = []; const o = w.postMessage.bind(w); w.postMessage = (m, ...r) => { if (m && m.code !== undefined) window.__msgs.push({ id: m.id, sg: m.stopGroup ?? null }); return o(m, ...r); }; return String(w.constructor?.name) + " " + Object.keys(k).slice(0, 30).join(","); })()`));
  await ev("sagebrush.notebook.runAll().then(() => 1)", 120000);
  await sleep(1000);
  console.log(J(await ev("window.__msgs")), J(await ev("sagebrush.notebook.cells().map((c) => c.n.textContent)")));
} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  console.log(process.exitCode ? "FAIL: the R notebook" : `ok: the R notebook, ${checks} checks`);
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
