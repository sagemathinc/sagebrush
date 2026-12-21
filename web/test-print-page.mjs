// ci: web-browser/notebook order=33
// File > Print or save to PDF prints the notebook, not the app around it: the workspace's file browser, the side
// panel, their buttons and the early-alpha notice are hidden in print, and no room is kept for them. Serve web/dist:
//   bun web/build.ts && (cd web/dist && python3 ../serve.py 8765) &
//   node web/test-print-page.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-widgets-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };

try {
  await send("Page.navigate", { url: base });
  await until("window.sagebrush && document.querySelector('#status').textContent.startsWith('ready')");
  // (the app around the notebook as a person with files sees it: the file browser open, its button, the side panel,
  //  the early-alpha notice)
  await ev(`(() => { for (const id of ["wssidebar", "wsfilesbtn", "sbside", "sidebtn"]) { const e = document.getElementById(id); if (e) e.hidden = false; } document.body.classList.add("wsfiles"); return !!document.getElementById("sb-alpha-banner"); })()`);
  const screen = await ev(`(() => { const shown = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== "none"; }; return { side: shown("wssidebar"), banner: shown("sb-alpha-banner"), pad: getComputedStyle(document.body).paddingLeft }; })()`);
  ok(screen.side && screen.banner && screen.pad === "272px", "on screen: the file browser, its room on the left, and the notice: " + JSON.stringify(screen));
  await send("Emulation.setEmulatedMedia", { media: "print" });
  const print = await ev(`(() => { const shown = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== "none"; }; return { side: shown("wssidebar"), hostfiles: shown("hostfiles"), sbside: shown("sbside"), filesbtn: shown("wsfilesbtn"), sidebtn: shown("sidebtn"), banner: shown("sb-alpha-banner"), pad: getComputedStyle(document.body).paddingLeft, room: getComputedStyle(document.documentElement).getPropertyValue("--sb-alpha-banner").trim(), notebook: !!document.querySelector(".sbnb") && getComputedStyle(document.querySelector(".sbnb")).display !== "none" }; })()`);
  ok(!print.side && !print.hostfiles && !print.sbside && !print.filesbtn && !print.sidebtn && print.pad === "0px", "printed: no file browser, side panel or their buttons, and no room kept for them: " + JSON.stringify(print));
  ok(!print.banner && (print.room === "" || print.room === "0px"), "printed: no early-alpha notice, and no room kept for it: " + JSON.stringify(print));
  ok(print.notebook, "printed: the notebook itself");
  const pdf = await send("Page.printToPDF", {});
  ok(Buffer.from(pdf.data ?? "", "base64").subarray(0, 5).toString() === "%PDF-", "prints to a PDF");
} finally {
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
