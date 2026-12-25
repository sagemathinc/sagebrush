// ci: web-browser/remote-preview order=35
// "Runs on <machine>" (?host=<id>, the Dec 11 path) in the notebook page, in headless Chromium: where code runs changes
// only by the person's choice. The machine's module (/agents/fleet/host.js) is a stand-in served through CDP, whose
// channel never connects, as on Dec 9 when the host refused the site's channel:
//   1. the page opens with the machine chosen (the button names it), and a kernel that can't connect stays the choice:
//      the status says so and offers Retry; a Run is told it isn't connected and never runs in This browser;
//   2. another document shown in the page (File > New, as a sync's reopen or a first save shows the notebook again):
//      the machine stays chosen and the new notebook connects to it, each kernel stream opened to that machine's id; the page never falls back to This browser by
//      itself (the Dec 9 bug: both pickers switched to Browser the moment the person typed);
//   3. the machine's module failing (its fleet can't be read): the machine stays chosen, "not connected" with Retry,
//      a Run sent nowhere;
//   4. the machine's module answering 503 once: Retry asks the server again and reaches the machine (Codex r1, 1);
//   5. after such a failure, This browser chosen: Retry and the other actions go with the machine (Codex r1, 4);
//   6. another document shown while the fleet is slow to answer: the status says the machine is connecting, never
//      This browser's "ready" (Codex r1, 2).
//   7. the machine's files (the Files button): another machine chosen directly closes them, Files then shows that
//      machine's own, and the first one's are as they were left, unsaved edits too, when it is chosen again (#7611).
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
  if (globalThis.__hostInfoDelay) await new Promise((r) => setTimeout(r, globalThis.__hostInfoDelay));
  if (globalThis.__hostInfoFails) throw Object.assign(new Error("couldn't read your fleet"), { code: "no_fleet" });
  return { id: ref, name: ref === "HOST_C" ? "planc" : "planb", fleet: "f".repeat(26), allowed: true };
}
export async function openHostKernelSocket(id) { globalThis.__opens = (globalThis.__opens ?? 0) + 1; (globalThis.__openIds ??= []).push(id); throw Object.assign(new Error("the host refused the channel"), { code: "unreachable" }); }
export function mountFilesFor(el, ref, machine) { const t = document.createElement("textarea"); const retitle = () => { el.firstChild.textContent = machine(); }; el.append(document.createElement("b"), t, ref); retitle(); return { dirty: () => !!t.value, retitle, close() {} }; }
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
  // (the stand-in module's requests, and how many of the next ones answer 503)
  let moduleRequests = 0, fail503 = 0;
  const waiting = new Map();
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    else if (m.method === "Fetch.requestPaused") {
      moduleRequests++;
      if (fail503 > 0) { fail503--; send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 503, responseHeaders: [{ name: "Content-Type", value: "text/plain" }], body: Buffer.from("busy").toString("base64") }); return; }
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
    // (until this page, not the one before it, has taken the machine chosen in its address: it draws the notebook first,
    // and takes the machine when the interpreter starts, a moment later; a check in between met "loading…" and This
    // browser, not yet a choice: CI, Dec 24 2026.  A page that never takes it fails here, by time)
    await ev("window.__pageBefore = true");
    await send("Page.navigate", { url: `${base}?reactive&host=${HOST}` });
    await until(`!window.__pageBefore && !!(window.sagebrush && window.sagebrush.notebook && window.sagebrush.kernel) && document.querySelector('#kernelpick').value === 'host:${HOST}'`, 60000);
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
  // (every kernel stream is opened to the chosen machine by its id: the first connection's and the new notebook's)
  const ids = await ev("globalThis.__openIds ?? []");
  ok(ids.length >= 2 && ids.every((x) => x === HOST), "2: each kernel stream (the first and the new notebook's) is opened to planb by its id (Codex r1, 3)", ids);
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

  const hasRetry = () => ev("[...document.querySelectorAll('button')].some((b) => b.textContent === 'Retry')");
  // ---- 4. the machine's module answers 503 once: Retry fetches it again and reaches the machine
  fail503 = 1;
  await open(false);
  await until(`/not connected/.test(document.querySelector('#status').textContent)`, 30000);
  const req4 = moduleRequests, opens4 = await ev("globalThis.__opens ?? 0");
  ok((await pick()) === `host:${HOST}` && (await hasRetry()), "4: the module answered 503: the machine stays chosen, 'not connected', with Retry", { pick: await pick(), status: await status() });
  await ev("[...document.querySelectorAll('button')].find((b) => b.textContent === 'Retry').click(), true");
  await until(`(globalThis.__opens ?? 0) > ${opens4}`, 30000).catch(() => {});
  ok(moduleRequests > req4 && (await ev("globalThis.__opens ?? 0")) > opens4, "4: Retry asks the server for the module again and the page tries the machine's channel", { requests: moduleRequests - req4, status: await status() });

  // ---- 5. after a failure, This browser chosen: the machine's Retry goes with it
  fail503 = 1;
  await open(false);
  await until(`/not connected/.test(document.querySelector('#status').textContent)`, 30000);
  ok(await hasRetry(), "5: (set-up) the module failed and Retry is offered");
  await ev("(() => { const p = document.querySelector('#kernelpick'); p.value = 'local'; p.dispatchEvent(new Event('change')); return true; })()");
  await until("document.querySelector('#kernelpick').value === 'local'", 10000);
  await sleep(300);
  ok(!(await hasRetry()), "5: This browser chosen: Retry is gone", { status: await status() });
  await ev("(() => { const nb = sagebrush.notebook; nb.setInput(nb.cells()[0], '8*7'); return nb.run(nb.cells()[0]).then(() => true, () => true); })()");
  await until("/56/.test(sagebrush.notebook.cells()[0].out.textContent)", 60000).catch(() => {});
  ok(/56/.test(await ev("sagebrush.notebook.cells()[0].out.textContent")), "5: and code runs in This browser, as chosen");

  // ---- 6. another document shown while the fleet is slow: the status says the machine is connecting
  await open(false);
  await until(`(globalThis.__opens ?? 0) >= 1 && /not connected|couldn't connect|refused/.test(document.querySelector('#status').textContent)`, 30000);
  const opens6 = await ev("globalThis.__opens ?? 0");
  await ev("globalThis.__hostInfoDelay = 4000; true");
  await ev(`document.querySelector('#filebtn').click(); document.querySelector('[data-f="new"]').click(); true`);
  await until(`/connecting/.test(document.querySelector('#status').textContent)`, 10000).catch(() => {});
  const st6 = await status(), opensNow = await ev("globalThis.__opens ?? 0");
  ok(opensNow === opens6 && (await pick()) === `host:${HOST}` && /planb: connecting/.test(st6) && !/ready/.test(st6), "6: shown again while the fleet answers slowly: 'planb: connecting…', not This browser's 'ready'", { status: st6, pick: await pick(), opens: opensNow - opens6 });
  await ev("globalThis.__hostInfoDelay = 0; true");

  // ---- 7. each machine's own files
  await open(false);
  await until(`(globalThis.__opens ?? 0) >= 1 && !!document.querySelector('#wsfilesbtn')?.getClientRects().length`, 30000);
  const files = () => ev(`(() => { const p = document.querySelector('#hostfiles'); if (!p || p.hidden) return null; const d = [...p.children].filter((x) => !x.hidden); return [p.getAttribute('aria-label'), ...d.map((x) => x.textContent), ...d.map((x) => x.querySelector('textarea').value)]; })()`);
  const choose = async (v) => { await ev(`(() => { const p = document.querySelector('#kernelpick'); if (![...p.options].some((o) => o.value === ${JSON.stringify(v)})) { const o = new Option("planc", ${JSON.stringify(v)}); o.dataset.name = "planc"; p.append(o); } p.value = ${JSON.stringify(v)}; p.dispatchEvent(new Event('change')); return true; })()`); await sleep(400); };
  const press = async () => { await ev("(document.querySelector('#wsfilesbtn').click(), true)"); await sleep(300); };
  await press();
  await ev("(document.querySelector('#hostfiles textarea').value = 'typed', true)");
  const b1 = await files();
  await choose("host:HOST_C");
  const left = await files();
  await press();
  const c1 = await files();
  await choose(`host:${HOST}`);
  const left2 = await files();
  await press();
  const b2 = await files();
  const wantB = ["Files on planb", "planb" + HOST, "typed"];
  ok(JSON.stringify([b1, left, c1, left2, b2]) === JSON.stringify([wantB, null, ["Files on planc", "plancHOST_C", ""], null, wantB]), "7: another machine chosen: the files of the one left close, and Files shows each machine its own, kept as left", [b1, left, c1, left2, b2]);
  // (nothing left to ask about when the browser closes)
  await ev("(document.querySelectorAll('#hostfiles textarea').forEach((t) => (t.value = '')), true)");
} catch (e) {
  ok(false, `the test itself failed: ${e?.message ?? e}`);
} finally {
  try { ws?.close(); } catch {}
  chrome?.kill("SIGKILL");
  server?.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
console.log(process.exitCode ? "FAILED" : "all passed");
