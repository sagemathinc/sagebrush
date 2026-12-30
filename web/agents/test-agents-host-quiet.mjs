// ci: web-runner-sync.1 order=56 runner=bun chrome
// A connection that freezes without closing (the network gone, a host asleep) is shown so within seconds, in the real page
// (page/host-live.ts), in headless Chromium against the assembled host, through a line that can be frozen: "not
// answering…" at the chat, at its host and in Files, though nobody sends anything; back to connected by itself, on the
// same connection, once it answers; closed and opened again when it goes on; and what couldn't be read meanwhile is read then. Asked with a few bytes, and nothing at all
// in the background.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-quiet.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { connect as dialTcp, createServer } from "node:net";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostquiet-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-hquiet-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
const H = startHost({ ...hostOpts, port: 0 });

// (the line to it: while `frozen`, what's sent into any of its connections lies there, and comes out when it's let go;
//  its connections and the page's bytes counted)
let frozen = false, dials = 0, bytes = 0;
const held = [];
const thaw = () => { frozen = false; for (const f of held.splice(0)) f(); };
const line = createServer({ allowHalfOpen: true }, (a) => {
  dials++;
  const b = dialTcp({ port: H.transport.loopbackPort, host: "127.0.0.1", allowHalfOpen: true }), on = (f) => (frozen ? held.push(f) : f());
  a.on("data", (d) => { bytes += d.length; on(() => b.write(d)); }); b.on("data", (d) => on(() => a.destroyed || a.write(d)));
  a.on("end", () => on(() => b.end())); b.on("end", () => on(() => a.end())); a.on("close", () => on(() => b.end()));
  a.on("error", () => {}); b.on("error", () => {});
});
await new Promise((r) => line.listen(0, "127.0.0.1", r));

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
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const side = text("#threads"), log = text("#log"), who = text("#who");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);
  // (the page can be put in the background)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { window.__hidden = false; Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => (window.__hidden ? "hidden" : "visible") }); Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => window.__hidden }); })()` });
  const look = (on) => ev(`(window.__hidden = ${!on}, document.dispatchEvent(new Event("visibilitychange")), true)`);
  const ON = `!!document.querySelector("#threads .thost .conn.on")`, OFF = `!!document.querySelector("#threads .thost .conn") && !document.querySelector("#threads .thost .conn.on")`;
  const pairing = () => `${origin}/agents/#${H.transport.pairing().query.replace(/port=\d+/, `port=${line.address().port}`)}`;
  const FILES = `[...document.querySelectorAll("#side-files .ft-dot")].map((d) => d.className + " " + (d.title || d.parentElement.textContent)).find((x) => /connect|answer|offline/.test(x))`;
  const SAID = `/on lab box: not answering…/.test(${who}) && !!document.querySelector("#who .conn.wait") && !!document.querySelector("#threads .thost .conn.wait") && /wait .*not answering…/.test(${FILES} ?? "")`;
  const FINE = `/on lab box/.test(${who}) && !/on lab box:/.test(${who}) && ${ON} && /ft-dot on/.test(${FILES} ?? "")`;
  const now = () => ev(`[${who}, document.querySelector("#threads .thost .conn")?.className, ${FILES}]`);

  // (a chat there that this browser hasn't opened)
  const OTHER = H.chats.create("claude", "Another chat").id;
  H.chats.send(OTHER, { id: "m-before", text: "said there before" });
  await go(`${origin}/agents/?setup=1`);
  await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  exceptions = [];
  await go(pairing());
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await click("dialog[open] .sb-yes");
  await until(FINE, 15000);
  await sleep(1500);

  // ---- a quiet page on a line that works: asked with a few bytes, never said not to answer
  await ev(`(window.__said = 0, setInterval(() => { if (/not answering/.test(document.body.innerText)) window.__said++; }, 50), true)`);
  bytes = 0;
  await sleep(15000);
  ok("QT-small", bytes > 0 && bytes < 1500, "asked now and then whether it's there, with a few bytes", bytes);
  ok("QT-fine", (await ev(`window.__said`)) === 0 && await ev(FINE), "…and shown as connected all along", await now());
  await look(false);
  await sleep(1000);
  bytes = 0;
  await ev(`(window.dispatchEvent(new Event("online")), true)`);
  await sleep(9000);
  ok("QT-behind", bytes === 0, "in the background nothing is asked, also when the network comes back", bytes);
  await look(true);
  await sleep(1000);

  // ---- frozen for a moment: said, and back by itself
  const had = dials;
  frozen = true;
  let t0 = Date.now();
  ok("QT-said", await seen(SAID, 12000), "frozen, with nothing sent: said within seconds, at the chat, its host and in Files", await now());
  console.log(`     (${Date.now() - t0} ms)`);
  thaw();
  ok("QT-back", await seen(FINE, 3000) && dials === had, "it answers again: connected, on the same connection", { now: await now(), dials: dials - had });

  // ---- what an agent asks, while the answers are slow: still for the person to answer, and what they send gets there
  {
    const ASKS = H.chats.create("claude", "One that asks").id;
    H.chats.send(ASKS, { id: "m-asks", text: "ask me" });
    await until(`!!document.querySelector('#threads .thread[data-thread="${ASKS}"]')`);
    for (let i = 0; i < 200 && H.chats.isRunning(ASKS); i++) await sleep(50);
    await H.tools.call(ASKS, "ask_person", { questions: [{ title: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "next" }] }] });
    await until(`!!document.querySelector("#threads .asks-row")`);
    await click("#threads .asks-row");
    await until(`!!document.querySelector(".ask-opt")`);
    const MARKS = `JSON.stringify({ menu: document.body.classList.contains("asks-wait"), off: document.querySelectorAll("#threads .asks-h.off, #threads .asks-row.off, #threads .twait.off").length, tips: [...document.querySelectorAll("#threads .asks-row, #threads .twait")].map((e) => e.title).filter((t) => / is back/.test(t)) })`;
    const up = await ev(MARKS), open = () => H.chats.list().find((c) => c.id === ASKS).questions?.length ?? 0;
    await click(".ask-opt"); await sleep(500);
    frozen = true;
    const slow = await seen(SAID, 12000), marks = await ev(MARKS);
    ok("QT-asks", slow && marks === up && marks === '{"menu":true,"off":0,"tips":[]}', "not answering for a moment: what waits for the person isn't grey, nor said to wait for the host", { up, marks });
    // (it goes as the host is known to take it: at once, or, with the host's time not heard for long, as it answers again)
    const before = open(), answers = () => H.chats.get(ASKS).after(0, 1e6).filter((e) => e.method === "chat.message" && e.params.text === "main").length;
    await click(".ask-send"); await sleep(1000);
    thaw();
    for (let i = 0; i < 200 && open(); i++) await sleep(25);
    ok("QT-asks-sent", before === 1 && open() === 0 && await seen(`!document.querySelector(".ask-send") && ${FINE}`, 5000) && answers() === 1 && dials === had, "…and the answer sent then gets there by itself, once, on the same connection", { open: [before, open()], answers: answers(), dials: dials - had, says: await ev(`document.querySelector(".ask")?.innerText`) });
  }

  // ---- a chat opened while the line is frozen: read once the host answers again, on the same connection
  // (in the background, so that nothing but the call without an answer has the host asked)
  frozen = true;
  await ev(`(document.querySelector('#threads .thread[data-thread="${OTHER}"]').click(), true)`);
  await look(false);
  const unread = await seen(`/Not all of this chat could be read/.test(document.body.innerText)`, 20000);
  thaw();
  ok("QT-read", unread && await seen(`/stub reply to: said there before/.test(${log}) && !/Not all of this chat could be read/.test(document.body.innerText)`, 5000) && dials === had, "a chat it couldn't read for want of an answer: read once there is one", { unread, dials: dials - had, log: await ev(log) });
  await look(true);
  await until(FINE, 5000);

  // ---- frozen for good: that connection is let go, and another opened once one can be
  frozen = true;
  await until(SAID, 12000);
  ok("QT-gone", await seen(`!/not answering/.test(${who}) && !(${ON})`, 15000), "it still doesn't answer: no longer connected", await now());
  thaw();
  ok("QT-again", await seen(FINE, 30000) && dials > had, "…and connected again by itself", { now: await now(), dials: dials - had });
  ok("QT-errors", !exceptions.length, "no errors on the page", exceptions);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
