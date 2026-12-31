// ci: web-hosts.1 order=52 runner=bun chrome
// What a person typed for a chat on one of their hosts is never lost, nor sent to another chat (page/host-agents.ts), in
// headless Chromium against the assembled host (host/src/main.ts) with stand-ins for its agents: a message that fails
// while another chat is shown; words typed while a new chat is being made, and a file being attached to it then; a new
// chat with words in its box, another chat opened, the page loaded again; the page left while a message is on its way;
// an answer lost on the way; the host forgotten in another tab with words in the box; this browser's last chat deleted
// while a host's is shown. Also: the agents' folder is not the home folder (an attachment's and an agent's file's place);
// a rename the host doesn't take; the keyboard's place in the list as it's drawn anew; what a Forget and a sign-out leave.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-typed.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hosttyped-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-httyped-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });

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

  // ---- paired; a first chat there, and one of this browser's own
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  // (a note in it: an empty chat isn't listed but as the one shown)
  await go(`${origin}/agents/?speed=20`);
  await click("#threads .thread"); // (the page starts in Home)
  await until(`!document.body.classList.contains("file-main")`, 5000);
  await box(); await send("Input.insertText", { text: "a note of this browser's own" });
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
  await sleep(600);
  exceptions = [];
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await click("dialog[open] .sb-yes");
  await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000);
  await say("tool made/by-agent.txt");
  const A = await made();
  const mine = await ev(`${onPage}.find((x) => !/^host-|^[a-z2-7]{16}$/.test(x))`);

  // ---- the agents' folder (work) isn't the home folder: where an agent's file and an attachment are
  ok("HT-agent-file", await seen(`/written by the stub: made\\/by-agent\\.txt/.test(${text("#artifacts")})`, 8000) && existsSync(join(home, "work", "made", "by-agent.txt")), "a file the agent made in its own folder opens from there", await ev(text("#artifacts")));
  const drop = (name) => ev(`(() => { const d = new DataTransfer(); d.items.add(new File(["a,b\\n1,2\\n"], ${JSON.stringify(name)}, { type: "text/csv" })); document.querySelector(".composer").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: d })); return true; })()`);
  await drop("data.csv");
  await seen(`/data.csv/.test(${inBox})`, 8000);
  const line = await ev(inBox), named = /File: `?([^`\n]+data\.csv)/.exec(line)?.[1] ?? "";
  ok("HT-attach-path", named === join(realpathSync(home), "Attachments", "data.csv") && existsSync(named), "a file attached: named by the path the agent finds it at", { line, named });
  await box(); await enter();
  await until(turns(2), 15000);

  // ---- a chat begun with a greeting: called by what's said in it after, here and on the host; a name given it stays
  await newThere(); await say("hi"); const G0 = await made();
  const called = (id) => H.chats.list().find((c) => c.id === id)?.title, calls = async (id, t, ms = 5000) => { for (const x = Date.now(); Date.now() - x < ms; await sleep(50)) if (called(id) === t) return true; return false; };
  const wasHi = called(G0);
  await say("Factor 91"); await until(turns(2), 15000);
  ok("HT-greeting", wasHi === "hi" && await calls(G0, "Factor 91") && await seen(`/Factor 91/.test(document.querySelector('#threads .thread[data-thread="${G0}"]').textContent)`, 5000), "a chat begun with \"hi\" is called by the next message that says more, on the host too", [wasHi, called(G0)]);
  H.chats.set(G0, { title: "Mine" }); H.transport.notify("chat.list", { chats: H.chats.list() });
  await say("and 93"); await until(turns(3), 15000); await sleep(300);
  ok("HT-greeting-named", called(G0) === "Mine", "…and once it's named, that stays", called(G0));

  // ---- an empty chat there, never named: listed while it's shown, and after if a file is open beside it
  {
    writeFileSync(join(home, "beside.txt"), "beside\n");
    const [E1, E2] = [0, 1].map(() => H.chats.create("claude", "").id), row = (id) => `!!document.querySelector('#threads .thread[data-thread="${id}"]')`;
    H.transport.notify("chat.list", { chats: H.chats.list() });
    for (const [id, file] of [[E1, false], [E2, true]]) {
      await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
      await until(`!!document.querySelector("#threads .thost .conn.on") && ${row(id)}`, 15000);
      if (file) {
        const at = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.textContent.includes("beside.txt"))`;
        if (!(await seen(`!!${at}`, 3000))) await ev(`([...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => /lab box/.test(r.textContent))?.click(), true)`);
        await until(`!!${at}`, 8000); await ev(`(${at}.click(), true)`);
        await until(`/beside/.test(${text("#artifacts")})`, 8000);
      }
      await pick(A);
      ok(file ? "HT-empty-file" : "HT-empty", (await ev(row(id))) === file, file ? "…with a file open beside it: still listed as another chat is shown" : "an empty chat of the host's, another chat shown: not listed", await ev(onPage));
    }
    for (const id of [E1, E2]) H.chats.remove(id);
    H.transport.notify("chat.list", { chats: H.chats.list() });
  }

  // ---- a message that fails while another chat is shown
  const realSend = H.chats.send.bind(H.chats);
  let refuse = 1;
  H.chats.send = (...a) => { if (refuse > 0) { refuse--; throw new Error("the disk is full"); } return realSend(...a); };
  await slow(500);
  await say("words that fail");
  await pick(mine);
  await slow(0);
  await seen(`/Not sent/.test(document.body.innerText)`, 5000);
  await sleep(300);
  ok("HT-failed-not-here", !/words that fail/.test(await ev(inBox)), "a message that fails while another chat is shown isn't put in that chat's box", await ev(inBox));
  await pick(A);
  ok("HT-failed-back", /words that fail/.test(await ev(inBox)) && !said(A).includes("words that fail"), "…it's in its own chat's box", await ev(inBox));
  // (words typed since: both kept)
  refuse = 1;
  await slow(600);
  await box(); await enter(); await sleep(100); await type("typed since");
  await seen(`/words that fail[^]*typed since/.test(${inBox})`, 5000);
  ok("HT-failed-both", /words that fail[^]*typed since/.test(await ev(inBox)), "…with the words typed since after it", await ev(inBox));
  await slow(0);
  await box(); await enter();
  await until(turns(3), 15000);

  // ---- the page left while a message is on its way
  await slow(4000);
  await say("sent as the page goes");
  await sleep(200);
  // (this browser signed out and paired anew since, and this tab hasn't heard: what it had on its way isn't kept)
  const anew = await ev(`(() => { const k = "sb-hosts-v1", was = localStorage.getItem(k); localStorage.setItem(k, JSON.stringify(JSON.parse(was).map((h) => ({ ...h, paired: h.paired + 1 })))); localStorage.removeItem("sb-host-sent-v1"); dispatchEvent(new PageTransitionEvent("pagehide")); const v = localStorage.getItem("sb-host-sent-v1"); localStorage.setItem(k, was); return v ?? ""; })()`);
  ok("HT-left-anew", !/sent as the page goes/.test(anew), "the page left after this browser was paired anew: a message on its way before isn't kept", anew);
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  ok("HT-left", await seen(`/sent as the page goes/.test(${inBox}) || /sent as the page goes/.test(${log})`, 8000) && (said(A).includes("sent as the page goes") || /sent as the page goes/.test(await ev(inBox))), "the page left while a message is on its way: in the chat, or in its box", { box: await ev(inBox), said: said(A) });
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  await ev(`(() => { const t = document.querySelector("#editor textarea"); return true; })()`);
  await box(); await enter(); await sleep(300);
  await until(turns(4), 15000);

  // ---- words typed, and a file attached, while a new chat is being made
  await newThere();
  await slow(500);
  await say("first of the second");
  await sleep(50);
  await type("the next words");
  await drop("late.csv");
  const B = await made();
  await slow(0);
  ok("HT-typed-meanwhile", await seen(`/the next words/.test(${inBox})`, 3000), "words typed while a new chat is made stay in its box", await ev(inBox));
  ok("HT-attached-meanwhile", await seen(`/late\\.csv/.test(${inBox})`, 8000), "…and a file attached then is added to them", await ev(inBox));
  ok("HT-first-once", said(B).join("|") === "first of the second", "…its first message sent once", said(B));

  // ---- its creation's answer lost: the same chat, once
  const chatsThere = () => H.chats.list().length;
  await newThere();
  const n0 = chatsThere(), realCreate = H.chats.create.bind(H.chats);
  H.chats.create = (...a) => { H.chats.create = realCreate; realCreate(...a); throw new Error("no answer"); };
  await say("made once");
  await seen(`/Not sent/.test(document.body.innerText) && /made once/.test(${inBox})`, 8000);
  ok("HT-create-back", /made once/.test(await ev(inBox)), "a new chat that computer didn't answer for: its words back in the box", await ev(inBox));
  const firstId = await ev(`[...Object.values(sessionStorage)].flatMap((v) => { try { const x = JSON.parse(v); return Array.isArray(x) ? x : []; } catch { return []; } }).find((x) => x?.sent?.text === "made once")?.sent.id`);
  await box(); await enter();
  const C = await made();
  ok("HT-create-once", chatsThere() === n0 + 1 && said(C).join("|") === "made once", "…sent again: the one chat, its message once", { n0, now: chatsThere(), said: said(C) });
  const sentC = (H.chats.get(C)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message").map((e) => e.params);
  ok("HT-create-id", !!firstId && sentC[0]?.id === firstId, "…as the message it was the first time, by its id: a host that had it then would know it", { firstId, sent: sentC });

  // ---- a new chat with words in its box: kept as another is opened, and over a reload
  await newThere();
  await type("not sent yet");
  const D = await shownId();
  await pick(mine);
  ok("HT-new-kept", (await ev(onPage)).includes(D), "a new chat with words in its box stays in the list as another chat is opened", await ev(onPage));
  await go(`${origin}/agents/?speed=20&chat=${mine}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  ok("HT-new-reload", (await ev(onPage)).includes(D), "…and over a reload", await ev(onPage));
  if ((await ev(onPage)).includes(D)) await pick(D);
  ok("HT-new-words", /not sent yet/.test(await ev(inBox)), "…its words in its box", await ev(inBox));

  // ---- new chats half written in two more tabs, open beside this one; both tabs then die (no page of theirs says goodbye)
  {
    const another = async (chat) => {
      const t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json()), w = new WebSocket(t.webSocketDebuggerUrl), wait = new Map();
      await new Promise((r) => (w.onopen = r));
      let k = 0;
      w.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result); if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
      const send = (method, params = {}) => new Promise((r) => { wait.set(++k, r); w.send(JSON.stringify({ id: k, method, params })); });
      const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
      const until = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr)) return true; throw new Error("timeout in another tab: " + expr); };
      await send("Runtime.enable");
      await send("Page.navigate", { url: `${origin}/agents/?speed=20&chat=${chat ?? mine}` });
      await until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && !!document.querySelector("#threads .thost .conn.on")`);
      await sleep(500);
      return { send, ev, until, die: async () => { void send("Page.crash"); await sleep(300); await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`); w.close(); await sleep(300); } };
    };
    const half = async (words, agent) => {
      const T = await another();
      const list = await T.ev(onPage);
      await T.ev(`(document.querySelector("#threads .thost .tnew-host").click(), true)`);
      await T.until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`);
      const id = await T.ev(`document.querySelector("#threads .thread.on").dataset.thread`);
      if (agent) {
        await T.ev(`(document.querySelector("#who").click(), true)`);
        await T.until(`!!document.querySelector("dialog.host-chat-dlg[open] select")`);
        await T.ev(`(() => { const s = document.querySelector("dialog.host-chat-dlg select"); s.value = ${JSON.stringify(agent)}; s.dispatchEvent(new Event("change")); [...document.querySelectorAll("dialog.host-chat-dlg button")].find((b) => b.textContent === "Save").click(); return true; })()`);
      }
      await T.ev(`(() => { const e = document.querySelector("#editor"); (e.querySelector("textarea") ?? (e.querySelector(".mb-block").click(), e.querySelector("textarea"))).focus(); return true; })()`);
      await T.send("Input.insertText", { text: words });
      await sleep(700);
      return { ...T, id, list };
    };
    const T1 = await half("half written in one tab", "codex"), T2 = await half("half written in another");
    ok("HT-tabs-own", !T1.list.includes(D) && !T2.list.includes(D) && !T2.list.includes(T1.id), "a new chat open in one tab isn't in another's list", { D, one: T1.list, two: T2.list, id: T1.id });
    // (this one loaded again while they're open: it takes neither, and keeps its own)
    await go(`${origin}/agents/?speed=20&chat=${mine}`);
    await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000); await sleep(500);
    const open = await ev(onPage);
    ok("HT-tabs-open", open.includes(D) && !open.includes(T1.id) && !open.includes(T2.id) && (await T1.ev(onPage)).includes(T1.id), "…nor taken from it by another that is loaded meanwhile", { open, D, ids: [T1.id, T2.id] });
    // (as it came up it looks for closed tabs' chats three times in 5 s, and would take these over itself: past that)
    await sleep(5500);
    await T1.die(); await T2.die();
    // (and one of a tab closed long ago)
    const old = `host-${(Date.now() - 9 * 86_400_000).toString(36)}-oldnewx`;
    await ev(`(() => { const k = "sb-host-new-v1", l = JSON.parse(localStorage.getItem(k) ?? "[]"), d = "sagebrush-agents-drafts-v1"; l.push({ id: ${JSON.stringify(old)}, host: ${JSON.stringify(ID)}, page: "gone", at: Date.now() - 8 * 86400000, key: "k", choice: { agent: "claude" }, artifacts: [] }); localStorage.setItem(k, JSON.stringify(l)); localStorage.setItem(d, JSON.stringify({ ...JSON.parse(localStorage.getItem(d)), ${JSON.stringify(old)}: "words of long ago" })); return true; })()`);
    const T3 = await another();
    const back = await T3.until(`[${JSON.stringify(T1.id)}, ${JSON.stringify(T2.id)}].every((x) => ${onPage}.filter((y) => y === x).length === 1)`, 8000).catch(() => false), l3 = await T3.ev(onPage);
    ok("HT-tabs-back", back && !l3.includes(D) && l3.includes(old), "both tabs gone, the page opened in a new one: each half-written new chat is in the list again, once, one of long ago too; one open elsewhere isn't", { l3, ids: [T1.id, T2.id], D });
    const shown = async (T, id) => { await T.ev(`(document.querySelector('#threads .thread[data-thread="${id}"]')?.click(), true)`); await sleep(500); return T.ev(`[document.querySelector("#who")?.innerText, [...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join(" ")].join(" | ")`); };
    const one = await shown(T3, T1.id), two = await shown(T3, T2.id);
    ok("HT-tabs-words", /Codex/.test(one) && /half written in one tab/.test(one) && /half written in another/.test(two), "…with its words, and the agent chosen for it", { one, two });
    const older = l3.includes(old) && await shown(T3, old);
    ok("HT-tabs-older", /words of long ago/.test(older), "the older draft opens with its original words", older);
    // (that tab closed too, with what it took over and nothing new: they come back once more, here)
    await T3.die();
    await go(`${origin}/agents/?speed=20&chat=${mine}`);
    ok("HT-tabs-again", await seen(`[${JSON.stringify(D)}, ${JSON.stringify(T1.id)}, ${JSON.stringify(T2.id)}].every((x) => ${onPage}.filter((y) => y === x).length === 1)`, 8000), "…and again after that one is closed, beside this tab's own", await ev(onPage));
    // (one of them deleted here: gone for good)
    await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000); await sleep(500);
    await ev(`(document.querySelector('#threads .thread[data-thread="${T2.id}"]')?.closest(".trow").querySelector(".thread-more").click(), true)`);
    await seen(`!!document.querySelector(".tmenu")`, 3000);
    await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === "Delete")?.click(), true)`);
    await sleep(300);
    const k = (await ev(`JSON.parse(localStorage.getItem("sb-host-new-v1") ?? "[]")`)).map((x) => x.id), d2 = Object.keys(await drafts());
    ok("HT-tabs-deleted", !k.includes(T2.id) && k.includes(T1.id) && k.includes(old) && !d2.includes(T2.id), "…one deleted is kept no more", { k, d2, ids: [T1.id, T2.id, old] });
  }

  // ---- a new chat asked for while the list is drawn anew before it's shown: it's the one shown
  await pick(mine);
  await ev(`(document.querySelector('#threads .thread[data-thread="${A}"]').closest(".trow").querySelector(".thread-more").click(), true)`);
  await until(`!!document.querySelector(".tmenu")`, 3000);
  await ev(`(() => { const pin = [...document.querySelectorAll(".tmenu button")].find((b) => /^(Pin|Unpin)$/.test(b.textContent.trim())); document.querySelector("#threads .thost .tnew-host").click(); pin.click(); return true; })()`);
  ok("HT-new-redrawn", await seen(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "") && new URLSearchParams(location.search).get("chat") === document.querySelector("#threads .thread.on").dataset.thread`, 4000), "a new chat asked for, the list drawn anew before it's shown: shown, and in the list", await ev(onPage));

  // ---- a file being attached to a new chat with nothing in its box, another chat opened meanwhile
  const E = await shownId();
  await slow(1200);
  await drop("alone.csv");
  await sleep(100);
  await pick(mine);
  await slow(0);
  await seen(`Object.values(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")).some((t) => /alone\\.csv/.test(t))`, 12000);
  ok("HT-attach-alone", (await ev(onPage)).includes(E) && /alone\.csv/.test((await drafts())[E] ?? ""), "a file being attached to a new chat as another is opened: the chat stays, its file's line in its box", { on: await ev(onPage), d: (await drafts())[E] });
  if ((await ev(onPage)).includes(E)) await pick(E);
  ok("HT-attach-alone-box", /alone\.csv/.test(await ev(inBox)), "…there when it's opened again", await ev(inBox));

  // ---- a message longer than a draft kept in storage: still there after another chat (in that new chat, deleted after)
  await box(); await send("Input.insertText", { text: `long start ${"word ".repeat(15000)}long end` }); await sleep(500);
  await pick(mine); await pick(E);
  ok("HT-long", await ev(`(() => { const t = document.querySelector("#editor").innerText + (document.querySelector("#editor textarea")?.value ?? ""); return /long start/.test(t) && /long end/.test(t); })()`), "a very long text in the box, another chat opened and back: all there", await ev(`document.querySelector("#editor").innerText.length`));
  const longIn = () => ev(`(() => { const t = document.querySelector("#editor").innerText + (document.querySelector("#editor textarea")?.value ?? ""); return /long start/.test(t) && /long end/.test(t); })()`);
  const unkept = () => ev(`(() => { const n = document.querySelector("#draft-unkept"); return n?.checkVisibility() ? n.textContent : ""; })()`);
  const quiet = await unkept();
  await go(`${origin}/agents/?speed=20&chat=${mine}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  await pick(E);
  ok("HT-long-reload", quiet === "" && await longIn(), "…and over a reload", { quiet, n: await ev(`document.querySelector("#editor").innerText.length`) });
  // (one too long even so: said at the box, there only, and not once it's short again)
  const all = (t) => ev(`(() => { const b = document.querySelector("#editor textarea") ?? (document.querySelector("#editor .mb-block").click(), document.querySelector("#editor textarea")); b.focus(); b.value = ${t}; b.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await all(`"long start " + "word ".repeat(110000) + "long end"`); await sleep(1500);
  const tells = await unkept();
  await pick(mine);
  const there = await unkept();
  await pick(E);
  const again = await unkept();
  await all(`"short"`); await sleep(600);
  ok("HT-too-long-said", /too long to be kept/.test(tells) && there === "" && again === tells && (await unkept()) === "", "one too long to be kept: said at the box as it's typed, in its chat, until it's shorter", { tells, there, again, now: await unkept() });
  await ev(`(document.querySelector('#threads .thread[data-thread="${E}"]').closest(".trow").querySelector(".thread-more").click(), true)`);
  await until(`!!document.querySelector(".tmenu")`, 3000);
  await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === "Delete").click(), true)`);
  await until(`!${onPage}.includes(${JSON.stringify(E)})`, 5000);
  await pick(A);

  // ---- two messages on their way that both fail: back in the order they were sent
  refuse = 2;
  await slow(700);
  await say("alpha words"); await sleep(80); await say("beta words");
  await seen(`/alpha words[^]*beta words/.test(${inBox}) || /beta words[^]*alpha words/.test(${inBox})`, 8000);
  ok("HT-failed-order", /alpha words[^]*beta words/.test(await ev(inBox)), "two messages that fail: back in the order they were sent", await ev(inBox));
  await slow(0);
  await box(); await enter();
  await until(turns(5), 15000);

  // ---- the host took a message, but the page left before it heard: known when the page is back, run once
  {
    const n1 = said(A).filter((x) => x === "taken unheard").length;
    await ev(`(window.__deaf = true)`);
    await say("taken unheard");
    for (let i = 0; i < 50 && said(A).filter((x) => x === "taken unheard").length === n1; i++) await sleep(100);
    await go(`${origin}/agents/?speed=20&chat=${A}`);
    await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
    await until(turns(6), 15000);
    ok("HT-taken", await seen(`!/taken unheard/.test(${inBox})`, 5000) && said(A).filter((x) => x === "taken unheard").length === 1, "a message the host took as the page went, unheard: in the chat, not in the box to be sent again", { box: await ev(inBox), said: said(A) });
  }

  // ---- the same, with words typed before the page has read what the host has: only those go
  {
    await ev(`(window.__deaf = true)`);
    await say("unheard again");
    for (let i = 0; i < 50 && !said(A).includes("unheard again"); i++) await sleep(100);
    // (the page's asking held up from its start, so Enter comes before it's answered)
    await ev(`(sessionStorage.setItem("__slow0", "1200"), true)`);
    await go(`${origin}/agents/?speed=20&chat=${A}`);
    await ev(`(sessionStorage.removeItem("__slow0"), true)`);
    ok("HT-taken-setup", await seen(`/unheard again/.test(${log}) && /it may have arrived/.test(${log})`, 3000) && !/unheard again/.test(await ev(inBox)), "in its chat, in doubt, while the page asks; not in the box", { log: (await ev(log)).slice(-200), box: await ev(inBox) });
    await box(); await ev(`(() => { const t = document.querySelector("#editor textarea"); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
    await send("Input.insertText", { text: " and more" });
    await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
    await enter();
    await sleep(300); await slow(0); await sleep(4000);
    ok("HT-taken-joined", said(A).filter((x) => /unheard again/.test(x)).join() === "unheard again" && (/and more/.test(await ev(inBox)) || said(A).at(-1) === "and more"), "Enter before the page has read what the host has: a message the host took isn't sent again; what's typed since is a message of its own", { said: said(A).slice(-3), box: await ev(inBox) });
    if (/and more/.test(await ev(inBox))) { await box(); await enter(); }
    await until(turns(8), 15000);
  }

  // ---- the page loaded again on a host's chat: what's typed while it still opens is that chat's
  await ev(`(sessionStorage.setItem("__late", "1"), true)`);
  await send("Page.navigate", { url: `${origin}/agents/?speed=20&chat=${A}` });
  await sleep(200);
  await until(`!!document.querySelector('#editor .mb')`);
  await type("typed early");
  ok("HT-early-setup", await ev(`window.__opening === true`), "(the page still opening as it's typed)");
  await ev(`(sessionStorage.removeItem("__late"), true)`);
  await until(`!window.__opening && /on lab box/.test(${who})`, 15000);
  await sleep(500);
  const early = await drafts();
  ok("HT-early", /typed early/.test(await ev(inBox)) && /typed early/.test(early[A] ?? "") && !Object.entries(early).some(([k, t]) => k !== A && /typed early/.test(t)), "words typed while the page opens on a host's chat: in that chat's box, no other's", early);
  await box(); await enter();
  await until(turns(9), 15000);

  // ---- a message on its way as its chat is deleted on the host, another chat shown: its words are shown
  await newThere(); await say("short lived"); const G = await made();
  await slow(1500);
  await say("words on their way");
  await pick(mine);
  H.chats.remove(G); H.transport.notify("chat.list", { chats: H.chats.list() });
  ok("HT-gone-in-flight", await seen(`/words on their way/.test(document.querySelector("dialog.host-gone-dlg textarea")?.value ?? "")`, 8000), "a message on its way as its chat goes, another chat shown: its words are shown, to copy", await ev(`document.body.innerText.slice(-300)`));
  await slow(0);
  await ev(`(document.querySelector("dialog.host-gone-dlg")?.close(), true)`);
  ok("HT-gone-not-here", !/words on their way/.test(await ev(inBox)), "…and not in the box of the chat shown", await ev(inBox));

  // ---- drafts of chats this tab doesn't have, another tab's: written by it, never dropped by this one's next write
  const other = `host-${Date.now().toString(36)}-otherx`, old = `host-${(Date.now() - 9 * 86_400_000).toString(36)}-oldonex`;
  await ev(`(() => { const k = "sagebrush-agents-drafts-v1", d = JSON.parse(localStorage.getItem(k) ?? "{}"); Object.assign(d, { ${JSON.stringify(other)}: "another tab's", ${JSON.stringify(old)}: "long gone", ${JSON.stringify(B)}: "for B", nosuchchat: "x" }); localStorage.setItem(k, JSON.stringify(d)); return true; })()`);
  await pick(mine); await type("w"); await sleep(600);
  const kept = await drafts();
  ok("HT-others-drafts", kept[other] === "another tab's" && kept[B] === "for B" && !(old in kept) && !("nosuchchat" in kept), "drafts of hosts' chats, and of another tab's new ones, stay; of ones long gone, not", Object.keys(kept));
  // (as the classic page writes them too)
  await go(`${origin}/agents/?speed=20&ui=classic`);
  await type("c"); await sleep(600);
  ok("HT-classic-drafts", (await drafts())[B] === "for B" && (await drafts())[other] === "another tab's", "…the classic page's writes leave them too", Object.keys(await drafts()));
  await go(`${origin}/agents/?speed=20&ui=next&chat=${A}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);

  // ---- a button of the list gone to with the keyboard before the page has started: the keyboard stays there
  {
    const src = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const t = setInterval(() => { const b = document.querySelector("#threads .thread-more"); if (b) { window.wentTo = true; b.focus(); clearInterval(t); } }, 1); })()` });
    await go(`${origin}/agents/?speed=20&ui=next&chat=${A}`);
    await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000); await sleep(1000);
    ok("HT-focus-early", await ev(`window.wentTo && !!document.activeElement?.matches("#threads button")`), "a button of the list gone to while the page starts: the keyboard is still in the list", await ev(`[window.wentTo, document.activeElement?.outerHTML.slice(0, 200)]`));
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: src.identifier });
  }

  // ---- the keyboard's place in the list, as it's drawn anew
  await ev(`(document.querySelector('#threads .thread[data-thread="${A}"]').closest(".trow").querySelector(".thread-more").focus(), true)`);
  H.chats.set(B, { title: "named on the host" }); H.transport.notify("chat.list", { chats: H.chats.list() });
  await until(`/named on the host/.test(${side})`, 5000);
  ok("HT-focus", await ev(`document.activeElement?.matches(".thread-more") && document.activeElement.closest(".trow").querySelector(".thread").dataset.thread === ${JSON.stringify(A)}`), "the list drawn anew: the keyboard stays on the button it was on", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));

  // ---- a rename the host doesn't take
  const title = () => ev(`document.querySelector('#threads .thread[data-thread="${A}"]').textContent`);
  const wasTitle = await title(), realSet = H.chats.set.bind(H.chats);
  H.chats.set = () => { H.chats.set = realSet; throw new Error("not now"); };
  await ev(`(document.querySelector('#threads .thread[data-thread="${A}"]').closest(".trow").querySelector(".thread-more").click(), true)`);
  await until(`!!document.querySelector(".tmenu")`, 3000);
  await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === "Rename").click(), true)`);
  await ev(`(() => { const i = document.querySelector("input.trename"); i.value = "never taken"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
  ok("HT-rename-refused", await seen(`/Not renamed/.test(document.body.innerText)`, 5000) && await seen(`!/never taken/.test(${side})`, 3000) && (await title()) === wasTitle, "a rename the host refuses: said, the name as it was", await title());

  // ---- this browser's last chat deleted while a host's is shown
  await pick(A);
  for (;;) {
    const own = (await ev(onPage)).filter((x) => !/^host-|^[a-z2-7]{16}$/.test(x));
    if (!own.length || (own.length === 1 && own[0] !== mine && !(await ev(onPage)).includes(mine))) break;
    await ev(`(document.querySelector('#threads .thread[data-thread="${own[0]}"]').closest(".trow").querySelector(".thread-more").click(), true)`);
    await until(`!!document.querySelector(".tmenu")`, 3000);
    await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === "Delete").click(), true)`);
    await sleep(300);
  }
  ok("HT-stays", (await shownId()) === A && /on lab box/.test(await ev(who)), "this browser's last chat deleted: the host's chat shown stays shown", { shown: await shownId(), A });

  // ---- a sign-out leaves nothing of the hosts in this tab's or this browser's records
  await newThere(); await type("words of a new one"); const F = await shownId(); await pick(A); await sleep(400);
  await ev(`(localStorage.setItem("sb-side-order", JSON.stringify(["host:${ID}", "browser"])), localStorage.setItem("sb-side-folded", JSON.stringify({ browser: true, "host:${ID}": true })), localStorage.setItem("sb-home-tabs-v1", JSON.stringify({ tabs: [{ id: "h", kind: "code", title: "s", path: "/secret.txt", location: "machine:${ID}" }, { id: "m", kind: "code", title: "m", path: "/mine.txt" }], open: null })), true)`);
  await type("words for the host");
  await sleep(500);
  await ev(`(sessionStorage.setItem('sb-location-unsaved:["machine:${ID}","/x.txt"]', JSON.stringify({ text: "unsaved", base: null })), true)`);

  // ---- first, the host's record gone in another tab (Forget there), with words in the box: never another chat's
  // (and as the other tab's own forgetting leaves it: no lists, no choices)
  await box();
  await ev(`(localStorage.setItem("x-hosts", localStorage.getItem("sb-hosts-v1")), localStorage.removeItem("sb-hosts-v1"), localStorage.removeItem("sb-host-chat-lists-v1"), localStorage.removeItem("sb-host-chat-choice-v1"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("HT-forgotten-shown", await seen(`!document.querySelector("#threads .thost") && !/lab box/.test(${who})`, 5000), "the host forgotten in another tab: its chat isn't shown any more", await ev(who));
  ok("HT-forgotten-words", !/words for the host/.test(await ev(inBox)), "…nor its words in the box of the chat shown now", await ev(inBox));
  await send("Input.insertText", { text: "typed after" }); await enter(); await sleep(200);
  ok("HT-forgotten-typing", !/typed after/.test(await ev(inBox)) && !/typed after/.test(await ev(log)), "…what the person goes on typing goes to no other chat", { box: await ev(inBox) });
  ok("HT-forgotten-shown-words", await ev(`/words for the host/.test(document.querySelector("dialog.host-gone-dlg textarea")?.value ?? "")`), "…the words they had typed are shown, to copy", await ev(`document.querySelector("dialog[open]")?.innerText`));
  await ev(`(document.querySelector("dialog.host-gone-dlg")?.close(), true)`);
  await sleep(500);
  const after = await drafts();
  ok("HT-forgotten-new", !(F in after) && !(A in after), "…no draft of its chats is kept, a new one's neither", Object.keys(after));
  await sleep(300);
  await ev(`(new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`);
  await sleep(600);
  await ev(`window.__sbChatStore?.flush()`);
  const left = await ev(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }])`);
  const store = JSON.parse(left);
  delete store[0]["x-hosts"]; for (const k of Object.keys(store[0])) if (/chat-?s?(tore)?|index/i.test(k) && !/host/.test(k)) delete store[0][k];
  const traces = JSON.stringify(store);
  ok("HT-signed-out", !traces.includes(ID) && ![A, B, C, D, "not sent yet", "words for the host", "for B", "another tab's", "unsaved", "half written"].some((x) => traces.includes(x)) && traces.includes("mine.txt"), "a sign-out: nothing of the host's chats, words or files in this browser's records", { has: [ID, A, B, C, D, "not sent yet", "words for the host", "for B", "another tab's", "unsaved", "half written"].filter((x) => traces.includes(x)), keys: Object.keys(store[0]).filter((k) => [ID, A, B, C, D].some((x) => store[0][k].includes(x))), session: Object.keys(store[1]) });
  ok("HT-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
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
