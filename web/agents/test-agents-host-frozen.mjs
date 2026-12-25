// ci: web-hosts.1 order=58 runner=bun chrome
// A connection to a computer that freezes with a message in it (a laptop asleep, a network gone), in the real page
// (page/host-agents.ts, host-live.ts), in headless Chromium against the assembled host with stand-ins for its agents,
// through a line that can be frozen and let go. The message stays in its chat, in doubt, with Take back; it's never said
// not to be sent; the page finds the connection dead, opens another, and the message runs once; one taken back never
// runs, though the page was loaded again meanwhile and the frozen line delivers it; one on its way as the page is loaded
// again runs once, in its order, guidance in the turn it was for; what's taken back in one tab is so in all; and a host from before all this is sent nothing again by
// itself, and says it can't take a message back.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-frozen.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { connect as dialTcp, createServer } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { Beats } from "../../host/src/beat.ts";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { plainBox } from "./plain-box.mjs";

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
process.env.STUB_HOLD = join(home, "hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });

// (the line to it: while `frozen`, what's sent into any of its connections lies there, and comes out when it's let go)
// (`mute`: only what the host says lies there: it gets everything)
let frozen = false, mute = false;
const held = [];
const thaw = () => { frozen = mute = false; for (const f of held.splice(0)) f(); };
const line = createServer({ allowHalfOpen: true }, (a) => {
  const b = dialTcp({ port: H.transport.loopbackPort, host: "127.0.0.1", allowHalfOpen: true }), on = (f) => (frozen ? held.push(f) : f()), back = (f) => (mute ? held.push(f) : on(f));
  a.on("data", (d) => on(() => b.write(d))); b.on("data", (d) => back(() => a.destroyed || a.write(d)));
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
  await send("Page.enable"); await plainBox(send);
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
  // ---- an answer to the agent's question that the host has, its own answer lost
  await watch();
  const asks = `document.querySelector("#ask-drawer .ask")`;
  await H.tools.call(A, "ask_person", { questions: [{ question: "Red or blue?", options: ["Red", "Blue"] }] });
  if (!(await seen(`!!document.querySelector("#host-ask button")`, 10000))) throw new Error(`the question isn't shown: ${await ev(`document.body.innerText`)}`);
  await click("#host-ask button");
  await until(`[...(${asks}?.querySelectorAll(".ask-opt") ?? [])].length === 2`, 8000);
  await ev(`([...${asks}.querySelectorAll(".ask-opt")].find((b) => /Blue/.test(b.innerText)).click(), true)`);
  mute = true;
  await ev(`(${asks}.querySelector(".ask-send").click(), true)`);
  ok("HZ-answer-doubt", await seen(`/No answer from lab box yet: it may have arrived/.test(${asks}?.querySelector(".ask-note")?.innerText ?? "")`, 40000) && once("Blue") === 1 && !(await ev(`window.__said`)).length, "an answer the host has, but nothing heard of it: never said to be not sent", { note: await ev(`${asks}?.innerText`), said: said(A), not: await ev(`window.__said`) });
  thaw();
  ok("HZ-answer-once", await seen(`!${asks} || document.querySelector("#ask-drawer").hidden`, 60000) && (await sleep(500), once("Blue") === 1), "…heard again: the question is answered, once", { said: said(A), asks: await ev(`${asks}?.innerText`) });

  // ---- taken back, and the page loaded again before the host could be told
  const withdrawn = () => H.chats.get(A).after(0, 1e6).filter((e) => e.method === "chat.receipt" && e.params.reason === "withdrawn").length;
  const count = () => H.chats.get(A).after(0, 1e6).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_started").length;
  // (counted only once the host runs nothing and has nothing waiting: a message said behind a running turn has its own yet to come)
  const idle = async () => { for (const t = Date.now(); Date.now() - t < 20000; await sleep(50)) { const c = H.chats.list().find((x) => x.id === A); if (!c.running && !c.queued) return; } throw new Error("timeout: the host still runs something"); };
  const settled = () => idle().then(() => until(turns(count()), 20000)).then(() => sleep(300));
  const connected = () => until(`!!document.querySelector("#threads .thost .conn.on")`, 60000);
  for (const [ms, lost] of [[200, true], [2500, false]]) {
    const words = `taken back, gone after ${ms}`, before = withdrawn(), n = count(), how = `${ms} ms after, the frozen line ${lost ? "losing" : "delivering"} what it had`;
    frozen = true;
    await say(words);
    await until(inDoubt(words), 20000);
    await press(words, "Take back");
    await sleep(ms);
    if (lost) held.splice(0);
    await go(`${origin}/agents/?speed=20&chat=${A}`);
    const kept = await ev(`localStorage.getItem("sb-host-sent-v1") ?? ""`);
    ok("HZ-gone-box", await seen(`${inBox}.includes(${JSON.stringify(words)}) && !${row(words)}`, 5000), `taken back, and the page loaded again ${how}: its words are in the box, and it's not in the chat`, { box: await ev(inBox), kept });
    thaw(); await connected(); await sleep(1500);
    ok("HZ-gone-never", !once(words) && withdrawn() === before + 1 && (await ev(inBox)).includes(words), "…connected again: the host is told, it never runs, and its words stay", { said: said(A), kept, withdrawn: withdrawn() });
    await box(); await enter();
    ok("HZ-gone-again", await seen(turns(n + 1), 15000) && once(words) === 1, "…sent now, it runs", said(A));
  }
  // ---- one without an answer and the next on its way, as the page is loaded again
  frozen = true;
  await say("step one");
  await until(inDoubt("step one"), 20000);
  await say("step two");
  await sleep(300);
  // (the page may have found the line dead by now: then it's in the box, not on its way)
  const went = await ev(`!!${row("step two")}`);
  held.splice(0); // (that line never delivers anything: the second would still be in time)
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  thaw(); await connected();
  { const t0 = Date.now(); while (!(once("step one") && (!went || once("step two"))) && Date.now() - t0 < 20000) await sleep(100); }
  await settled();
  ok("HZ-order", went ? said(A).slice(-2).join() === "step one,step two" : said(A).at(-1) === "step one" && /step two/.test(await ev(inBox)), `one unanswered and the next ${went ? "on its way" : "in the box"} as the page is loaded again: ${went ? "both go, in the order they were sent" : "the first goes, the next stays there"}`, { went, said: said(A), box: await ev(inBox) });
  if (!went) { const n = count(); await box(); await enter(); await until(turns(n + 1), 15000); }
  // ---- guidance for the running turn on its way, as the page is loaded again
  {
    writeFileSync(process.env.STUB_HOLD, "a long one");
    await say("a long one");
    await until(`document.querySelector("#send").textContent === "Steer"`, 10000);
    const n0 = count();
    frozen = true;
    await type("go this way"); await click("#send");
    await sleep(400);
    held.splice(0); // (that line never delivers it)
    await go(`${origin}/agents/?speed=20&chat=${A}`);
    thaw(); await connected();
    const t0 = Date.now(); while (!once("go this way") && Date.now() - t0 < 20000) await sleep(100);
    await sleep(500);
    const ev1 = H.chats.get(A).after(0, 1e6), id = ev1.findLast((e) => e.method === "chat.message" && e.params.text === "go this way")?.params.id;
    ok("HZ-steer", ev1.some((e) => e.method === "chat.receipt" && e.params.id === id && e.params.state === "delivered"), "guidance on its way as the page is loaded again: it goes into the turn it was for", ev1.slice(-6));
    rmSync(process.env.STUB_HOLD);
    await settled();
    ok("HZ-steer-one", count() === n0 && once("go this way") === 1, "…and never runs as a turn of its own", { turns: count(), n0, said: said(A) });
  }
  // ---- …and that turn has ended by then, and the next one runs: the words are the person's again
  for (const how of ["the page loaded again", "the page as it was", "sent while nothing is reached"]) {
    const words = `guidance, ${how}`, first = `sales, ${how}`, second = `expenses, ${how}`, n0 = count();
    writeFileSync(process.env.STUB_HOLD, first);
    await say(first);
    await until(`document.querySelector("#send").textContent === "Steer"`, 10000);
    H.chats.send(A, { id: `m-next-${n0}`, text: second });
    await sleep(200);
    const next = async () => { writeFileSync(process.env.STUB_HOLD, second); for (let i = 0; i < 100 && count() < n0 + 2; i++) await sleep(50); };
    frozen = true;
    if (how === "sent while nothing is reached") { await until(`!document.querySelector("#threads .thost .conn.on")`, 40000); await next(); }
    await type(words); await click("#send");
    // (as it was: until the page has seen that the line is gone)
    if (how === "the page as it was") { await until(inDoubt(words), 20000); await until(`!document.querySelector("#threads .thost .conn.on")`, 40000); } else await sleep(400);
    held.splice(0); // (that line never delivers it)
    if (how !== "sent while nothing is reached") await next();
    if (how === "the page loaded again") await go(`${origin}/agents/?speed=20&chat=${A}`);
    thaw(); await connected();
    const got = await seen(`${inBox}.includes(${JSON.stringify(words)}) && !${row(words)}`, 20000);
    await sleep(1000);
    ok("HZ-steer-next", got && (await ev(inBox)).includes(words) && !once(words) && count() === n0 + 2, `guidance for a turn that ended, the next one running (${how}): it doesn't go into that one, and is in the box again`, { box: await ev(inBox), said: said(A), turns: [n0, count()] });
    rmSync(process.env.STUB_HOLD);
    await settled();
    ok("HZ-steer-kept", !once(words) && count() === n0 + 2 && (await ev(inBox)).includes(words), "…it stays there, and doesn't run after", { box: await ev(inBox), said: said(A) });
    // (sent now, it's a message like any)
    await box(); await enter(); await until(turns(n0 + 3), 15000);
    ok("HZ-steer-then", once(words) === 1, "…until the person sends it", said(A));
  }

  // ---- the same message in several tabs: taken back in one while nothing is reached, the others don't send it
  {
    const B = H.chats.create("claude", "Another").id, others = [];
    const tab = async (id) => {
      const { targetId } = await send("Target.createTarget", { url: `${origin}/agents/?speed=20&chat=${id}` });
      let t; for (let i = 0; i < 200 && !(t = (await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json())).find((x) => x.id === targetId)); i++) await sleep(50);
      const ws = new WebSocket(t.webSocketDebuggerUrl), w = new Map(); let k = 0;
      await new Promise((r) => (ws.onopen = r));
      ws.onmessage = (e) => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result); w.delete(m.id); };
      const run = (expression) => new Promise((r) => { w.set(++k, (x) => r(x?.result?.value)); ws.send(JSON.stringify({ id: k, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); });
      // (`front`: the tab looked at; the others aren't drawn meanwhile)
      return { id: targetId, run, front: () => send("Target.activateTarget", { targetId }), until: async (expr, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await run(`!!(${expr})`)) return true; await sleep(100); } return false; } };
    };
    for (const [n, gone] of [[2, true], [2, false], [10, true]]) {
      const words = `${gone ? "first tab gone" : "first tab kept"}, not in any of ${n} tabs`, n0 = count(), w0 = withdrawn(), how = `taken back in one of ${n} tabs${gone ? ", which goes" : ""}`;
      frozen = true;
      await say(words);
      await until(inDoubt(words), 20000);
      await go(`${origin}/agents/?speed=20&chat=${A}`); // (now it's in the browser's record)
      await until(inDoubt(words), 8000);
      for (let i = 1; i < n; i++) others.push(await tab(i === 1 ? A : B));
      ok("HZ-tabs-there", (await Promise.all(others.map((t) => t.until(`document.querySelector('#editor .mb')`)))).every(Boolean) && (await others[0].front(), await others[0].until(inDoubt(words), 10000)), `(${n - 1} more, one showing it, in doubt)`);
      await press(words, "Take back");
      await others[0].front();
      ok("HZ-tabs-heard", await others[0].until(`!${row(words)}`, 5000) && !String(await others[0].run(inBox)).includes(words) && (await ev(inBox)).includes(words), `${how}, nothing reached: gone from the other's chat too, and its words are in the first's box only`, { other: await others[0].run(log), box: await others[0].run(inBox) });
      if (gone) await send("Page.navigate", { url: `${origin}/robots.txt` });
      held.splice(0); // (that line never delivers it)
      thaw();
      const up = await Promise.all(others.map((t) => t.until(`document.querySelector("#threads .thost .conn.on")`)));
      await sleep(1500);
      ok("HZ-tabs-never", up.every(Boolean) && !once(words) && count() === n0 && withdrawn() > w0, "…the others connected: none sends it, and the host knows it was taken back", { up, said: said(A).slice(-3), withdrawn: withdrawn() - w0 });
      for (const t of others.splice(0)) await send("Target.closeTarget", { targetId: t.id });
      if (gone) await go(`${origin}/agents/?speed=20&chat=${A}`);
      await connected();
      ok("HZ-tabs-kept", await seen(`${inBox}.includes(${JSON.stringify(words)})`, 5000) && !once(words), "…its words are still the person's", { box: await ev(inBox) });
      await box(); await enter(); await until(turns(n0 + 1), 15000);
    }
    // (one too old to go by itself, every tab connected at once)
    const words = "given back to one", n0 = count();
    frozen = true;
    await say(words);
    await until(inDoubt(words), 20000);
    // (from a page that isn't this one, which would write what it knows as it goes)
    await send("Page.navigate", { url: `${origin}/robots.txt` }); await until(`location.pathname === "/robots.txt" && document.readyState === "complete"`);
    await ev(`(() => { const k = "sb-host-sent-v1"; localStorage.setItem(k, JSON.stringify(JSON.parse(localStorage.getItem(k)).map((x) => (x.doubt ? { ...x, doubt: x.doubt - 600000 } : x)))); })()`);
    await send("Page.navigate", { url: `${origin}/robots.txt` });
    for (let i = 0; i < 6; i++) others.push(await tab(A));
    const each = async (expr) => { const l = []; for (const t of others) { await t.front(); l.push(await t.until(expr)); } return l; };
    const doubts = await each(inDoubt(words));
    held.splice(0); thaw();
    // (a page that never reached its host tries again when it's looked at: its first try is over by then)
    await Promise.all(others.map((t) => t.until(`document.querySelector("#threads .thost .conn.on, #threads .thost .conn.off")`)));
    const gone = await each(`document.querySelector("#threads .thost .conn.on") && !${row(words)}`);
    await sleep(1500);
    const boxes = await Promise.all(others.map((t) => t.run(inBox)));
    ok("HZ-tabs-one-box", doubts.every(Boolean) && gone.every(Boolean) && boxes.filter((x) => String(x).includes(words)).length === 1 && !once(words) && count() === n0, "one given back, six tabs connected at once: its words are in one box", { doubts, gone, boxes, said: said(A).slice(-2) });
    for (const t of others.splice(0)) await send("Target.closeTarget", { targetId: t.id });
    await go(`${origin}/agents/?speed=20&chat=${A}`); await connected();
    await until(`${inBox}.includes(${JSON.stringify(words)})`, 5000);
    await box(); await enter(); await until(turns(n0 + 1), 15000);
  }

  // ---- a host from before calls had a time and could be taken back
  {
    const now = Beats.prototype.now, late = Beats.prototype.late, call = VerbTable.prototype.call;
    Beats.prototype.now = () => undefined; Beats.prototype.late = () => false;
    VerbTable.prototype.call = function (name, ...a) { return call.call(this, name === "chat.cancel" ? "chat.no-such" : name, ...a); };
    await ev(`(window.__told = [], new MutationObserver(() => { for (const m of document.body.innerText.matchAll(/[^\\n]*(older host program|already started on)[^\\n]*/g)) if (!window.__told.includes(m[0])) window.__told.push(m[0]); }).observe(document.body, { childList: true, subtree: true, characterData: true }), true)`);
    frozen = true;
    await say("to an older one");
    await until(inDoubt("to an older one"), 20000);
    await until(`!document.querySelector("#threads .thost .conn.on")`, 15000);
    held.splice(0); // (that line never delivers anything)
    thaw(); await connected(); await sleep(2500);
    ok("HZ-old-stays", !once("to an older one") && await ev(inDoubt("to an older one")), "an older host, connected again: nothing is sent again by itself, and the message stays in doubt", { said: said(A), row: await ev(`${row("to an older one")}?.innerText`) });
    await press("to an older one", "Send again");
    const t0 = Date.now(); while (!once("to an older one") && Date.now() - t0 < 10000) await sleep(100);
    await settled();
    ok("HZ-old-again", once("to an older one") === 1 && !(await ev(inDoubt("to an older one"))), "…it goes when the person says so, once", said(A));
    frozen = true;
    await say("back from an older one");
    await until(inDoubt("back from an older one"), 20000);
    await press("back from an older one", "Take back");
    await until(`!document.querySelector("#threads .thost .conn.on")`, 15000);
    held.splice(0);
    thaw(); await connected();
    ok("HZ-old-told", await seen(`window.__told.some((x) => /lab box runs an older host program.*may still run/.test(x))`, 8000) && /back from an older one/.test(await ev(inBox)), "taken back while an older host was away: once it's there, the person is told that it may still run", await ev(`window.__told`));
    // (and it comes)
    const mid = JSON.parse(await ev(`(dispatchEvent(new Event("pagehide")), localStorage.getItem("sb-host-sent-v1") ?? "[]")`)).find((x) => x.text === "back from an older one")?.id;
    H.chats.send(A, { id: mid, text: "back from an older one" });
    ok("HZ-old-ran", await seen(`window.__told.some((x) => /already started on the message you took back/.test(x)) && !!${row("back from an older one")} && !/back from an older one/.test(${inBox})`, 8000), "…and when it does run, they're told that too: it's in the chat, and no longer in the box", { told: await ev(`window.__told`), box: await ev(inBox), mid });
    await settled();
    Object.assign(Beats.prototype, { now, late }); VerbTable.prototype.call = call;
  }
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
