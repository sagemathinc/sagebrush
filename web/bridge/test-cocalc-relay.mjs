// ci: web-browser/board-unit.1 order=52
// "Run on my CoCalc project", the window handoff, in headless Chrome (web/notebook/cocalc-bridge.js, web/bridge/cocalc/):
// a notebook page served as the site serves it (web/_headers: cross-origin isolated) opens the relay window (served
// without isolation: _headers' detach), whose Connect opens a CoCalc bridge (here a fake on a second origin that
// follows the spec's handshake and runs "cells" itself); the notebook's cells then go page -> relay -> bridge and
// back.  Checked: the notebook stays isolated and the relay isn't; the relay is severed from the notebook (no opener)
// and keeps its own CoCalc window; a run's output, error and interrupt; the CoCalc window closing ends the session.
//   node web/bridge/test-cocalc-relay.mjs     (CHROME: the browser; default chromium)
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../test-port.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the site: web/_headers' rules (with Cloudflare's `! Header` detach), over the files this test needs
function headerRules() {
  const out = [];
  let cur = null;
  for (const line of readFileSync(join(WEB, "_headers"), "utf8").split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) { cur = { pattern: line.trim(), headers: [] }; out.push(cur); continue; }
    const t = line.trim();
    if (t.startsWith("!")) cur.headers.push([t.slice(1).trim(), null]);
    else if (t.includes(":")) { const i = t.indexOf(":"); cur.headers.push([t.slice(0, i).trim(), t.slice(i + 1).trim()]); }
  }
  return out;
}
const RULES = headerRules();
const NB = `<!doctype html><meta charset="utf-8"><title>notebook</title><script type="module">
import { openRelay, bridgeInterpreter } from "/notebook/cocalc-bridge.js";
window.go = (cocalc) => { window.result = null; openRelay({ kernel: "python3", course: "c1", cocalc }).then((r) => { window.conn = r; window.result = "connected:" + r.project; }, (e) => { window.result = "failed:" + e.message; }); return true; };
window.runCell = (code) => new Promise((resolve) => {
  if (!window.interp) window.interp = bridgeInterpreter(window.conn.link);
  const s = { outs: [], displays: [] };
  window.interp.execute(code, { mode: "python" }, { start() {}, interact() {}, clear() {},
    out(t, e) { s.outs.push([t, !!e]); }, display(d) { s.displays.push(d); },
    done(ms, x) { resolve({ ...s, end: "done", x }); }, stopped(m) { resolve({ ...s, end: "stopped", m }); }, skipped(x) { resolve({ ...s, end: "skipped" }); } });
});
</script>`;
const site = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
  const sent = [];
  for (const r of RULES) {
    if (path === r.pattern || (r.pattern.endsWith("*") && path.startsWith(r.pattern.slice(0, -1)))) {
      for (const [k, v] of r.headers) {
        if (v === null) for (let i = sent.length - 1; i >= 0; i--) { if (sent[i][0].toLowerCase() === k.toLowerCase()) sent.splice(i, 1); }
        else sent.push([k, v]);
      }
    }
  }
  const files = { "/nb.html": [NB, "text/html"] };
  let body, type;
  if (files[path]) [body, type] = files[path];
  else {
    const f = join(WEB, path.endsWith("/") ? path + "index.html" : path);
    if (!f.startsWith(WEB) || !existsSync(f)) { res.writeHead(404); return res.end(); }
    body = readFileSync(f);
    type = f.endsWith(".html") ? "text/html" : "text/javascript";
  }
  for (const [k, v] of sent) res.setHeader(k, v);
  res.setHeader("Content-Type", type);
  res.end(body);
});

// ---- the fake CoCalc bridge (spec §2-§3): ready to its opener, hello checked (nonce, origin, source), connected with
// a port; "cells": `print(x)` prints x, `1/0` errors, `sleep` waits for an interrupt
const BRIDGE = `<!doctype html><meta charset="utf-8"><title>cocalc bridge</title><script>
const frag = new URLSearchParams(location.hash.slice(1));
window.seen = [];
let pending = null;
window.opener && window.opener.postMessage({ type: "cocalc-bridge/ready", v: 1 }, "*");
addEventListener("message", (e) => {
  const m = e.data;
  window.seen.push({ type: m && m.type, origin: e.origin, fromOpener: e.source === window.opener });
  if (!m || m.type !== "cocalc-bridge/hello" || e.source !== window.opener || m.nonce !== frag.get("n")) return;
  window.hello = m;
  const ch = new MessageChannel();
  const sid = "s" + Math.random().toString(36).slice(2);
  const say = (x) => ch.port1.postMessage({ v: 1, session_id: sid, ...x });
  ch.port1.onmessage = (pe) => {
    const q = pe.data;
    if (q.session_id !== sid) return;
    if (q.type === "ping") return say({ type: "pong" });
    if (q.type === "interrupt" && pending) { say({ type: "error", id: pending, ename: "KeyboardInterrupt", evalue: "", traceback: ["KeyboardInterrupt"] }); say({ type: "done", id: pending, status: "error", ename: "KeyboardInterrupt" }); pending = null; return; }
    if (q.type !== "execute") return;
    if (q.code === "sleep") { pending = q.id; return; }
    if (q.code === "1/0") { say({ type: "error", id: q.id, ename: "ZeroDivisionError", evalue: "division by zero", traceback: ["ZeroDivisionError: division by zero"] }); return say({ type: "done", id: q.id, status: "error", ename: "ZeroDivisionError" }); }
    const m2 = /^print\\((.*)\\)$/.exec(q.code);
    say({ type: "stream", id: q.id, name: "stdout", text: (m2 ? m2[1] : q.code) + "\\n" });
    say({ type: "display_data", id: q.id, data: { "text/plain": "shown" } });
    say({ type: "done", id: q.id, status: "ok", execution_count: 1 });
  };
  e.source.postMessage({ type: "cocalc-bridge/connected", v: 1, session_id: sid, project_id: "p1", project_title: "Course project", kernel: { name: "python3", display_name: "Python 3 (ipykernel)", language: "python" } }, e.origin, [ch.port2]);
});
</script>`;
const cocalc = createServer((req, res) => {
  res.setHeader("Content-Type", "text/html");
  res.setHeader("Cross-Origin-Opener-Policy", "unsafe-none");
  res.end(BRIDGE);
});

await new Promise((r) => site.listen(0, "127.0.0.1", r));
await new Promise((r) => cocalc.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}`;
const COCALC = `http://127.0.0.1:${cocalc.address().port}`;

const profile = mkdtempSync(join(tmpdir(), "sb-cocalc-relay-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--disable-popup-blocking=false", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const port = await devtoolsPort(profile);
const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();

// (one CDP session per page target)
async function session(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression, gesture = false) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: gesture });
    if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r?.result?.value;
  };
  return { send, ev, close: () => ws.close() };
}
async function until(f, ms = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await f().catch(() => null); if (v) return v; await sleep(100); }
  return null;
}

try {
  const first = (await targets()).find((t) => t.type === "page");
  const nb = await session(first);
  await nb.send("Page.navigate", { url: `${SITE}/nb.html` });
  check(await until(() => nb.ev("typeof window.go === 'function'")), "the notebook page loads");
  check((await nb.ev("crossOriginIsolated")) === true, "the notebook page is cross-origin isolated (as the site serves it)");

  await nb.ev(`go(${JSON.stringify(COCALC)})`, true);
  const relayT = await until(async () => (await targets()).find((t) => t.type === "page" && t.url.startsWith(`${SITE}/bridge/cocalc/`)));
  check(!!relayT, "the relay window opens");
  const relay = await session(relayT);
  check(await until(() => relay.ev("!document.querySelector('#connect').disabled")), "the relay hears the notebook (its hello) and offers Connect");
  check((await relay.ev("crossOriginIsolated")) === false, "the relay is not isolated (its route's headers detached)");
  check((await relay.ev("window.opener === null")) === true, "the relay is severed from the isolated notebook (so the notebook can't hold the CoCalc window itself)");

  await relay.ev("document.querySelector('#connect').click()", true);
  const bridgeT = await until(async () => (await targets()).find((t) => t.type === "page" && t.url.startsWith(COCALC)));
  check(!!bridgeT, "Connect opens the CoCalc window, from the relay");
  const result = await until(() => nb.ev("window.result"), 10000);
  check(result === "connected:Course project", "the notebook is told it's connected, with the project: " + result);
  const bridge = await session(bridgeT);
  const hello = await bridge.ev("window.hello");
  check(hello?.kernel === "python3" && hello?.stdin === false && hello?.app?.course === "c1", "the hello names the kernel, stdin off, the course: " + JSON.stringify(hello));
  const seen = await bridge.ev("window.seen");
  check(seen.every((s) => s.origin === SITE && s.fromOpener), "every message the CoCalc window got came from its opener, the relay, on the site's origin: " + JSON.stringify(seen));

  const r1 = await nb.ev("runCell('print(41)')");
  check(r1.end === "done" && !r1.x.error && JSON.stringify(r1.outs) === JSON.stringify([["41\n", false]]) && r1.displays[0]?.["text/plain"] === "shown", "a cell runs in CoCalc, its output and display back: " + JSON.stringify(r1));
  const r2 = await nb.ev("runCell('1/0')");
  check(r2.end === "done" && r2.x.error === true && /ZeroDivisionError/.test(r2.outs[0]?.[0] ?? ""), "an error comes back as the cell's: " + JSON.stringify(r2));
  const r3p = nb.ev("(async () => { const p = runCell('sleep'); await new Promise((r) => setTimeout(r, 300)); window.interp.interrupt(); return p; })()");
  const r3 = await r3p;
  check(r3.end === "done" && r3.x.interrupted === true, "Stop interrupts the CoCalc run: " + JSON.stringify(r3));

  // (the CoCalc window closed: the relay ends the session, the notebook is told, and a later run isn't sent)
  await bridge.send("Page.close");
  check(await until(() => relay.ev("/Disconnected/.test(document.querySelector('#status').textContent)"), 8000), "the relay sees the CoCalc window close and says so");
  const r4 = await nb.ev("runCell('print(1)')");
  check(r4.end === "stopped" && /CoCalc connection closed/.test(r4.m), "a run after the close is stopped, said: " + JSON.stringify(r4));
  relay.close();
  nb.close();
} catch (e) {
  fails.push(String(e?.stack ?? e));
} finally {
  chrome.kill("SIGKILL");
  site.close();
  cocalc.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(`${checks - fails.length}/${checks} checks passed`);
for (const f of fails) console.log("FAIL " + f);
process.exit(fails.length ? 1 : 0);
