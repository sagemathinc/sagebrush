// ci: web-runner-sync.1 order=53 runner=bun chrome
// A connection to a computer that freezes with a message in it (a laptop asleep, a network gone), in the real page
// (page/host-agents.ts, host-live.ts), in headless Chromium against the assembled host with stand-ins for its agents,
// through a line that can be frozen and let go. The message stays in its chat, in doubt, with Take back; it's never said
// not to be sent; the page finds the connection dead, opens another, and the message runs once; one taken back never
// runs, though the page was loaded again meanwhile and the frozen line delivers it; one on its way as the page is loaded
// again runs once.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-frozen.mjs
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostfrozen-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-hfrozen-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });

// (the line to it: while `frozen`, what's sent into any of its connections lies there, and comes out when it's let go)
let frozen = false;
const held = [];
const thaw = () => { frozen = false; for (const f of held.splice(0)) f(); };
const line = createServer({ allowHalfOpen: true }, (a) => {
  const b = dialTcp({ port: H.transport.loopbackPort, host: "127.0.0.1", allowHalfOpen: true }), on = (f) => (frozen ? held.push(f) : f());
  a.on("data", (d) => on(() => b.write(d))); b.on("data", (d) => on(() => a.destroyed || a.write(d)));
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
  const slow = (ms) => ev(`(window.__slow = ${ms}, true)`);
  const type = async (t) => { await box(); await send("Input.insertText", { text: t }); await sleep(60); };
  const inBox = text("#editor"), chatNow = () => ev(`new URLSearchParams(location.search).get("chat")`);
  const pick = async (id) => { await click(`#threads .thread[data-thread="${id}"]`); await until(`document.querySelector('#threads .thread[data-thread="${id}"]')?.classList.contains("on")`, 5000); await sleep(80); };
  const newThere = async () => { await click("#threads .thost .tnew-host"); await until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 5000); await sleep(80); };
  const shownId = () => ev(`document.querySelector("#threads .thread.on")?.dataset.thread`);
  const said = (id) => (H.chats.get(id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message").map((e) => e.params.text);
  const onPage = `[...document.querySelectorAll("#threads .thread")].map((b) => b.dataset.thread)`;
  const drafts = () => ev(`JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")`);
  const made = async (words) => { await until(`/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 15000); const id = await shownId(); await until(turns(1), 15000); void words; return id; };

  // ---- paired through the line; a first chat there
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  exceptions = [];
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query.replace(/port=\d+/, `port=${line.address().port}`)}`);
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

  // ---- one line frozen, the network itself is there: found out, opened anew, and the message runs once
  frozen = true;
  await say("into the ice");
  ok("HZ-doubt", await seen(inDoubt("into the ice"), 20000), "a message without an answer: in its chat, said to be in doubt, with Take back", await ev(`${row("into the ice")}?.innerText`));
  ok("HZ-box", !/into the ice/.test(await ev(inBox)) && !once("into the ice"), "…not in the box, and the host hasn't had it", await ev(inBox));
  ok("HZ-dot", await seen(`!document.querySelector("#threads .thost .conn.on")`, 15000), "…and the computer isn't shown as connected any more");
  await sleep(1500); // (the frozen line's own time for it is over)
  thaw();
  ok("HZ-goes", await seen(`!!${row("into the ice")} && !/No answer/.test(${row("into the ice")}.innerText) && !!document.querySelector("#threads .thost .conn.on")`, 60000) && await seen(turns(2), 15000), "the line is there again: connected by itself, and the message goes", await ev(log));
  await sleep(500);
  ok("HZ-once", once("into the ice") === 1 && (await ev(`[...document.querySelectorAll("#log .user")].filter((x) => x.innerText.includes("into the ice")).length`)) === 1, "…once, there and here", said(A));

  // ---- taken back while nothing is reached, the page loaded again, then the line delivers everything
  frozen = true;
  await say("never mind this");
  await seen(inDoubt("never mind this"), 20000);
  await press("never mind this", "Take back");
  ok("HZ-back", await seen(`/never mind this/.test(${inBox}) && !${row("never mind this")}`, 9000), "taken back: its words are in the box again, and it's out of the chat", { box: await ev(inBox), log: await ev(log) });
  ok("HZ-never-not-sent", !(await ev(`window.__said`)).length, "nowhere was it ever said that a message wasn't sent", await ev(`window.__said`));
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  ok("HZ-back-kept", await seen(`/never mind this/.test(${inBox})`, 5000), "…also after the page is loaded again", await ev(inBox));
  const kept = await ev(`localStorage.getItem("sb-host-sent-v1") ?? ""`);
  thaw();
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 60000);
  await sleep(1500);
  ok("HZ-back-never", !once("never mind this") && /never mind this/.test(await ev(inBox)), "connected again, and the frozen line's words delivered: it never runs, and stays the person's", { said: said(A), kept });
  await box(); await enter();
  ok("HZ-back-again", await seen(turns(3), 15000) && once("never mind this") === 1, "…sent now, it runs", said(A));

  // ---- on its way as the page is loaded again
  frozen = true;
  await say("over a reload");
  await sleep(400);
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  ok("HZ-reload-doubt", await seen(inDoubt("over a reload"), 8000) && !/over a reload/.test(await ev(inBox)), "on its way as the page is loaded again: in the chat, in doubt", { log: await ev(log), box: await ev(inBox) });
  thaw();
  ok("HZ-reload-once", await seen(turns(4), 60000) && (await sleep(800), once("over a reload") === 1) && (await ev(`[...document.querySelectorAll("#log .user")].filter((x) => x.innerText.includes("over a reload")).length`)) === 1, "…connected again: it ran once, and is there once", said(A));
  ok("HZ-errors", !exceptions.length, "no errors on the page", exceptions);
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
