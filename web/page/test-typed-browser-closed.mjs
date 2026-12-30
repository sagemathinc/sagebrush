// ci: web-runner order=497 chrome
// Typed in a notebook of this browser's with its save pending; the page loaded again while the files can't be opened, where it's
// back; nothing more typed, and the whole browser closed: with the browser started again, it's in its notebook, once.
// Serve web/dist first (python3 web/serve.py 8765), then
//   CHROME=google-chrome node web/page/test-typed-browser-closed.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { descendants, devtoolsPort } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/", profile = mkdtempSync(join(tmpdir(), "sb-typed-closed-")), J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REFUSED = `(() => { const O = IDBFactory.prototype.open; IDBFactory.prototype.open = function (name, ...a) { if (name === "sagebrush-workspace") throw new DOMException("the test's refusal", "UnknownError"); return O.call(this, name, ...a); }; })()`;
const NB = "window.sagebrush?.notebook", CELL = `document.querySelector("#cells .cell textarea")?.readOnly === false`, HERE = `${NB}.snapshot().cells.some((c) => c.code.includes("typed_here"))`;
let chrome, failed = 0;
const ok = (c, what, detail) => { if (!c) failed++; console.log(`${c ? "ok  " : "FAIL"} ${what}${c ? "" : " " + J(detail)}`); };
/** Chrome on that profile, with one tab; `end`: closed as its person closes it. */
async function start() {
  rmSync(join(profile, "DevToolsActivePort"), { force: true });
  chrome = spawn(process.env.CHROME ?? "chromium", [`--user-data-dir=${profile}`, "--headless", "--no-sandbox", "--password-store=basic", "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
  const over = new Promise((r) => chrome.once("exit", r)), port = await devtoolsPort(profile);
  const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r) => (ws.onopen = r));
  let n = 0, sessionId;
  const send = (method, params = {}, s = sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params, ...(s ? { sessionId: s } : {}) })); });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId); };
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  sessionId = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
  const until = async (x, ms = 40_000) => { for (const s = Date.now(); Date.now() - s < ms; await sleep(50)) if (await ev(x).catch(() => false)) return true; return false; };
  const go = async (x) => { await ev("void (window.__before = 1)"); await send("Page.navigate", { url: base }); return until(`!window.__before && ${x}`); };
  return { send, ev, until, go, end: async () => { void send("Browser.close", {}, ""); await Promise.race([over, sleep(15_000)]); ws.close(); return chrome.exitCode !== null; } };
}
const STORED = `(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => ok(r.result); }), l = await new Promise((ok) => { const r = db.transaction("notebooks").objectStore("notebooks").getAll(); r.onsuccess = () => ok(r.result); }); db.close(); return l.filter((d) => d.cells?.some((c) => c.code.includes("typed_here"))).map((d) => d.name); })()`;
try {
  const A = await start();
  const up = await A.go(`!!window.sagebrush?.workspace && ${CELL}`);
  await sleep(1500);
  await A.ev(`(() => { const s = ${NB}.store; s.save = () => new Promise(() => {}); return 1; })()`);
  await A.ev(`(() => { const t = [...document.querySelectorAll("#cells .cell textarea")].find((t) => (t.focus(), document.activeElement === t)); t.setSelectionRange(t.value.length, t.value.length); return 1; })()`);
  await A.send("Input.insertText", { text: "\ntyped_here = 1" });
  await A.until(HERE, 5000);
  await A.send("Page.addScriptToEvaluateOnNewDocument", { source: REFUSED });
  const back = await A.go(`${CELL} && ${HERE}`), before = await A.ev(STORED), closed = await A.end();
  ok(up && back && !before.length && closed, "typed with its save pending, and back in a page that can't open the files; the browser closed", { up, back, before, closed });
  const Z = await start();
  await Z.go(`!!window.sagebrush?.workspace && ${CELL}`);
  const there = await Z.until(`${STORED}.then((l) => l.length > 0)`, 15_000);
  await sleep(2000);
  const l = await Z.ev(STORED), left = await Z.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:")).length`);
  ok(there && l.length === 1 && l[0] === "Welcome" && (await Z.ev(HERE)) && left === 0, "…and started again: it's in its notebook, once, and kept nowhere else", { l, left });
  await Z.end();
} finally {
  const tree = chrome?.pid && chrome.exitCode === null ? [chrome.pid, ...descendants(chrome.pid)] : [];
  for (const p of tree) try { process.kill(p, "SIGKILL"); } catch {}
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
console.log(failed ? `typed-browser-closed: ${failed} of 2 FAILED` : "typed-browser-closed: all 2 passed");
process.exit(failed ? 1 : 0);
