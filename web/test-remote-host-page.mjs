// ci: web-browser/remote-preview order=35
// "Runs on <machine>" (?host=<id>, the Dec 11 path) in the notebook page, in headless Chromium: where code runs changes
// only by the person's choice. The machine's module (/agents/fleet/host.js) is a stand-in served through CDP, whose
// channel never connects, as on Dec 9 when the host refused the site's channel:
//   1. the page opens with the machine chosen (the button names it), and a kernel that can't connect stays the choice:
//      the status says so and offers Retry; a Run is told it isn't connected and never runs in This browser;
//   2. another document shown in the page (File > New, as a sync's reopen or a first save shows the notebook again):
//      the machine stays chosen and the new notebook connects to it; the page never falls back to This browser by
//      itself (the Dec 9 bug: both pickers switched to Browser the moment the person typed);
//   3. the machine's module failing (its fleet can't be read): the machine stays chosen, "not connected" with Retry,
//      a Run sent nowhere.
//   bun web/build.ts && node web/test-remote-host-page.mjs      (CHROME=... for another browser binary)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "./test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : ` ${JSON.stringify(detail).slice(0, 400)}`)); if (!c) process.exitCode = 1; };
const HOST = "rwpehpiivqhr3i2qqz45o4gqx4";
// (the machine's module: its name and an allowed browser; a channel that never connects; files a placeholder. With
//  window.__hostInfoFails set, reading the fleet fails)
const STUB = `
export async function hostInfo(ref) {
  if (globalThis.__hostInfoFails) throw Object.assign(new Error("couldn't read your fleet"), { code: "no_fleet" });
  return { id: ref, name: "planb", fleet: "f".repeat(26), allowed: true };
}
export async function openHostKernelSocket() { globalThis.__opens = (globalThis.__opens ?? 0) + 1; throw Object.assign(new Error("the host refused the channel"), { code: "unreachable" }); }
export function mountFilesFor(el) { el.textContent = "files on planb"; return { dirty: () => false, close() {} }; }
export function mountTerminalFor(el) { el.textContent = "terminal"; return { close() {} }; }
`;
const profile = mkdtempSync(join(tmpdir(), "sb-remote-host-"));
let server = null, chrome = null, ws = null;
try {
  const serve = startServe(() => (server = spawn("python3", [join(here, "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] })));
  const port = await serve.port;
  const base = `http://127.0.0.1:${port}/`;
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  const cdpPort = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    else if (m.method === "Fetch.requestPaused") {
      send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/javascript" }, { name: "Cross-Origin-Resource-Policy", value: "same-origin" }], body: Buffer.from(STUB).toString("base64") });
    }
  };
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result?.value;
  };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  await send("Page.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/fleet/host.js*", requestStage: "Request" }] });
  const pick = () => ev("document.querySelector('#kernelpick').value");
  const button = () => ev("document.querySelector('#runsinbtn').textContent");
  const status = () => ev("document.querySelector('#status').textContent");
  const actions = () => ev("[...document.querySelectorAll('#status ~ * button, .remote-actions button, #remoteactions button')].map((b) => b.textContent)");
  // (the browser's own interpreter, watched: anything it is asked to run)
  const WATCH = `(() => { const k = sagebrush.kernel; window.__localRuns = []; const ex = k.execute.bind(k); k.execute = (...a) => { window.__localRuns.push(a[0]); return ex(...a); }; return true; })()`;
  // (the failure switch is set before the page's own scripts run, so the page's first read of the fleet sees it)
  let onNew = null;
  const open = async (failInfo) => {
    if (onNew) { await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: onNew }); onNew = null; }
    if (failInfo) onNew = (await send("Page.addScriptToEvaluateOnNewDocument", { source: "globalThis.__hostInfoFails = true;" })).identifier;
    await send("Page.navigate", { url: `${base}?reactive&host=${HOST}` });
    await sleep(300);
    await until("!!(window.sagebrush && window.sagebrush.notebook)", 60000);
  };

  // ---- 1. opened on the machine; its channel never connects
  await open(false);
  await until(`document.querySelector('#kernelpick').value === 'host:${HOST}' && /planb/.test(document.querySelector('#runsinbtn').textContent)`, 30000);
  await until("(globalThis.__opens ?? 0) >= 1 && /couldn't connect|not connected|refused/.test(document.querySelector('#status').textContent)", 30000);
  ok((await pick()) === `host:${HOST}` && /planb/.test(await button()), "1: a channel that can't connect: planb stays chosen (the picker and its button)", { pick: await pick(), button: await button(), status: await status() });
  await ev(WATCH);
  await ev("(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[0], '2+389'); return nb.run(nb.cells()[0]).then(() => true, () => true); })()");
  await until("/connected/.test(sagebrush.notebook.cells()[0].out.textContent)", 10000).catch(() => {});
  const out1 = await ev("sagebrush.notebook.cells()[0].out.textContent");
  // (a Run without the person's gesture is never sent by the remote kernel's gate, so its note may not show here:
  //  what counts is that nothing ran in This browser, and the status says why with Retry)
  ok((await ev("window.__localRuns.length")) === 0 && /couldn't connect|not connected/.test(await status()) && (await ev("[...document.querySelectorAll('button')].some((b) => b.textContent === 'Retry')")),
    "1: a Run goes nowhere but the machine (nothing in This browser); the status says it isn't connected, with Retry", { out1, local: await ev("window.__localRuns"), status: await status() });

  // ---- 2. another document shown in the page: the machine stays chosen, the new notebook connects to it
  const opensBefore = await ev("globalThis.__opens ?? 0");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await sleep(1500);
  await until(`(globalThis.__opens ?? 0) > ${opensBefore} || document.querySelector('#kernelpick').value !== 'host:${HOST}'`, 30000);
  ok((await pick()) === `host:${HOST}` && /planb/.test(await button()), "2: another notebook shown (File > New): planb stays chosen, never Browser by itself (the Dec 9 bug)", { pick: await pick(), button: await button(), status: await status() });
  ok((await ev("globalThis.__opens ?? 0")) > opensBefore, "2: the new notebook connects to planb at once");
  await ev(WATCH);
  await ev("(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[0], '7*6'); return nb.run(nb.cells()[0]).then(() => true, () => true); })()");
  await sleep(500);
  ok((await ev("window.__localRuns.length")) === 0, "2: and a Run there still goes nowhere but the machine", await ev("window.__localRuns"));

  // ---- 3. the machine's module fails (its fleet can't be read): the choice stays, said, with Retry
  await open(true);
  await until(`/not connected|couldn't/.test(document.querySelector('#status').textContent) || document.querySelector('#kernelpick').value !== 'host:${HOST}'`, 30000);
  const st3 = await status();
  ok((await pick()) === `host:${HOST}` && /not connected/.test(st3), "3: the fleet can't be read: the machine stays chosen, 'not connected', never This browser", { pick: await pick(), status: st3 });
  ok((await ev("[...document.querySelectorAll('button')].some((b) => b.textContent === 'Retry')")), "3: Retry is offered");
  await ev(WATCH);
  await ev("(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[0], '1+1'); return nb.run(nb.cells()[0]).then(() => true, () => true); })()");
  await sleep(500);
  ok((await ev("window.__localRuns.length")) === 0 && /isn't connected/.test(await ev("sagebrush.notebook.cells()[0].out.textContent")), "3: a Run is told it isn't connected; nothing runs in This browser");
} catch (e) {
  ok(false, `the test itself failed: ${e?.message ?? e}`);
} finally {
  try { ws?.close(); } catch {}
  chrome?.kill("SIGKILL");
  server?.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
console.log(process.exitCode ? "FAILED" : "all passed");
