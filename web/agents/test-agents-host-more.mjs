// ci: web-hosts.1 order=57 runner=bun chrome
// The person's hosts under Agents (page/host-agents.ts), what a second look at them found, in headless Chromium against
// the assembled host (host/src/main.ts) with stand-ins for its agents: a model the host refuses; the settings opened
// before the host has said what it offers; the host's own page kept current; the sections' order; a new chat pinned, or
// named; where a new chat runs asked with the list folded or on a phone; a link to a chat this browser hadn't heard of;
// a chat removed from elsewhere with words in its box; a file with text not saved as its host is forgotten; the same
// host paired again in the same page; Forget in the classic UI.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-more.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { plainBox } from "./plain-box.mjs";
import { unheard } from "../../host/test/told.mjs";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostmore-"));
// (on UTC, wherever this runs: a message from another zone tells its agent the time, and what a stand-in is given is compared)
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { env: { ...process.env, TZ: "UTC" }, stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-htmore-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (the host's calls: `at` one of them: held, or refused, before the host sees it; `there`: one made as another browser's)
const at = {};
let line = null;
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { line = { table: this, ctx }; const r = await at[name]?.(raw); return r ?? call0.call(this, name, raw, ctx); };
const there = async (name, p) => { const r = await call0.call(line.table, name, p, line.ctx); if (r.error) throw new Error(`${name}: ${r.error.message}`); return r.result; };
let H = startHost({ ...hostOpts, port: 0 });

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch (e) { return notYet(e); } };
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
      await until(`!!document.querySelector("#editor textarea")`, 5000).catch(notYet);
    }
    await ev(`(document.querySelector("#editor textarea")?.focus(), true)`);
  };
  const say = async (t) => { await box(); await send("Input.insertText", { text: t }); await sleep(60); await enter(); };
  const turns = (k) => `document.querySelectorAll("#log .turn").length === ${k} && !/Working|Thinking…/.test(${log})`;

  // (the page's messages to the host held back `__slow` ms, in order: what a slow line does; nothing heard from it while
  //  `__deaf`; `__line`: the line it wrote to last)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const s = WebSocket.prototype.send, q = []; let t = 0; window.__slow = +(sessionStorage.getItem('__slow0') ?? 0); const add = WebSocket.prototype.addEventListener, on = Object.getOwnPropertyDescriptor(WebSocket.prototype, "onmessage"), hear = (f) => f && function (e) { if (!window.__deaf) return f.call(this, e); }; WebSocket.prototype.addEventListener = function (k, f, ...r) { return add.call(this, k, k === "message" && typeof f === "function" ? hear(f) : f, ...r); }; Object.defineProperty(WebSocket.prototype, "onmessage", { ...on, set(f) { on.set.call(this, hear(f)); } }); const pump = () => { t = 0; while (q.length && q[0].at <= Date.now()) { const { w, x } = q.shift(); if (w.readyState === 1) s.call(w, x); } if (q.length) t = setTimeout(pump, q[0].at - Date.now()); }; WebSocket.prototype.send = function (x) { window.__line = this; q.push({ at: Date.now() + (window.__slow ?? 0), w: this, x }); if (!t) pump(); }; })()` });
  // (and the page's opening held back while the session says so: its files wait for a lock)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { if (!sessionStorage.getItem("__late")) return; const r = LockManager.prototype.request; window.__opening = true; setTimeout(() => (window.__opening = false), 3000); LockManager.prototype.request = async function (...a) { while (window.__opening) await new Promise((f) => setTimeout(f, 50)); return r.apply(this, a); }; })()` });
  const slow = (ms) => ev(`(window.__slow = ${ms}, true)`);
  const type = async (t) => { await box(); await send("Input.insertText", { text: t }); await sleep(60); };
  // (paragraph by paragraph, from the last: what came back is above the one being written)
  const empty = async () => { await box(); do { await ev(`(document.querySelector("#editor textarea").select(), true)`); for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); await sleep(100); } while (await ev(`!!${inBox}.trim()`)); };
  const inBox = text("#editor"), chatNow = () => ev(`new URLSearchParams(location.search).get("chat")`);
  // (its row waited for: a host just paired again says it's connected before its chats are listed, and click() on a row
  //  that isn't there does nothing)
  const pick = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`, 10000); await click(`#threads .thread[data-thread="${id}"]`); await until(`document.querySelector('#threads .thread[data-thread="${id}"]')?.classList.contains("on")`, 5000); await sleep(80); };
  const newThere = async () => { await click(`#threads .thost[data-key="host:${ID}"] .tnew-host`); await until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 5000); await sleep(80); };
  const shownId = () => ev(`document.querySelector("#threads .thread.on")?.dataset.thread`);
  const said = (id) => (H.chats.get(id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message").map((e) => e.params.text);
  const onPage = `[...document.querySelectorAll("#threads .thread")].map((b) => b.dataset.thread)`;
  const drafts = () => ev(`JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")`);
  const made = async (words) => { await until(`/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 15000); const id = await shownId(); await until(turns(1), 15000); void words; return id; };

  // ---- paired; a chat there
  const gone = async () => { await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); }))`); };
  const pairUp = async () => { await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await click("dialog[open] .sb-yes"); await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000); };
  const sections = `[...document.querySelectorAll("#threads .thost")].map((h) => h.dataset.key)`;
  const menu = async (id, label) => { await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').closest(".trow").querySelector(".thread-more").click(), true)`); await until(`!!document.querySelector(".tmenu")`, 3000); await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === ${JSON.stringify(label)}).click(), true)`); };
  const pinned = (id) => ev(`!!document.querySelector('#threads .thread[data-thread="${id}"]')?.closest(".trow").querySelector(".tpin")`);
  const dlg = `document.querySelector("dialog.host-chat-dlg[open]")`, select = (label) => `[...(${dlg}?.querySelectorAll("label.hcs-row") ?? [])].find((l) => l.firstChild.textContent === ${JSON.stringify(label)})?.querySelector("select")`;
  const done = () => ev(`([...${dlg}.querySelectorAll("button")].find((b) => b.textContent === "Save").click(), true)`);
  await go(`${origin}/agents/?speed=20&setup=1`);
  await gone();
  exceptions = [];
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await pairUp();
  await say("the first chat");
  const A = await made();

  // ---- Name and project…: what agents there write to it by, and its tags; and, in the host's window, what holds for all of
  //  them there
  {
    const box = (label) => `[...(${dlg}?.querySelectorAll("label.hcs-row") ?? [])].find((l) => l.firstChild.textContent === ${JSON.stringify(label)})?.querySelector("input")`, tick = (i) => `document.querySelectorAll("dialog[open] .hp-agents input")[${i}]`;
    const open = async () => { await menu(A, "Name and project…"); return seen(`!!${dlg}?.querySelector(".primary:not(:disabled)")`, 8000); };
    const fill = (label, v) => ev(`(() => { const i = ${box(label)}; i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`), save = () => ev(`(${dlg}.querySelector(".primary").click(), true)`), closed = () => seen(`!${dlg}`, 8000);
    const mine = () => H.messages.directory().find((x) => x.conversation === A), B = H.chats.create("codex", "Other one").id, was = mine()?.handle;
    H.messages.setAgent(B, { handle: "builder", tags: ["paper"] });
    ok("HM-names-open", await open() && (await ev(`${box("Name for messages")}.value`)) === "the-first-chat" && was === "the-first-chat" && (await ev(`${box("Tags")}.value`)) === "", "a chat's menu: Name and project…: the name its host made from its title, and no tags", [was, await ev(`${dlg}?.innerText`)]);
    ok("HM-names-whose", await ev(`/^Name and project .+ on .+$/.test(${dlg}.querySelector("h3").textContent)`), "…it says whose", await ev(`${dlg}.querySelector("h3").textContent`));
    // (the link to the host's window, with something typed: it's there when this one is opened again; Cancel lets it go)
    const typed = () => ev(`[${box("Name for messages")}.value, ${box("Tags")}.value].join("|")`), hosts = async () => { await ev(`(${dlg}.querySelector(".pj-all button").click(), true)`); await seen(`!!document.querySelector("dialog.host-page-dlg[open]")`); await ev(`(document.querySelector("dialog.host-page-dlg[open]").close(), true)`); };
    await fill("Name for messages", "drafter"); await fill("Tags", "ideas"); await hosts(); await open();
    ok("HM-names-typed", (await typed()) === "drafter|ideas" && await ev(`/isn't saved yet/.test(${dlg}.innerText) && ${dlg}.querySelector("details").open`) && mine()?.handle === "the-first-chat" && !mine().tags.length, "typed, then the link to the host's own window: there when it's opened again, and said not to be saved", await typed());
    await ev(`([...${dlg}.querySelectorAll("button")].find((b) => b.textContent === "Cancel").click(), true)`); await open();
    ok("HM-names-let-go", (await typed()) === "the-first-chat|" && !(await ev(`/isn't saved yet/.test(${dlg}.innerText)`)), "…Cancel lets it go", await typed());
    await fill("Name for messages", "builder"); await fill("Tags", "Paper, #data data"); await save();
    ok("HM-names-taken", await seen(`/another agent is @builder already there/.test(${dlg}?.innerText ?? "")`, 8000) && mine()?.handle === "the-first-chat" && !mine().tags.length && (await ev(`${box("Tags")}.value`)) === "Paper, #data data", "a name another chat there has: said, what was typed stays", await ev(`${dlg}?.innerText`));
    await fill("Name for messages", "@writer"); await save();
    ok("HM-names-saved", await closed() && mine()?.handle === "writer" && mine().tags.join() === "paper,data", "saved on the host, the tags as they're meant", mine());
    ok("HM-names-write", !(await H.tools.call(A, "send_message", { to: "builder", text: "hello builder" })).isError, "…and its agent can write to the one with a tag in common");
    ok("HM-names-list", await seen(`document.querySelector('#threads .thread[data-thread="${A}"] .tas')?.textContent === "@writer"`), "where its name isn't its title, the list says it beside that");
    await open();
    ok("HM-names-kept", await ev(`${box("Name for messages")}.value === "writer" && !${box("Name for messages")}.disabled && ${box("Tags")}.value === "paper, data" && ${dlg}.querySelector("details").open`), "opened again: the name and the tags are there, and both can change");
    await fill("Name for messages", "Editor"); await save();
    ok("HM-names-renamed", await closed() && mine()?.handle === "editor" && mine().tags.join() === "paper,data", "another name: saved, the tags as they were", mine());
    await open(); await fill("Name for messages", ""); await save();
    ok("HM-names-made", await closed() && mine()?.handle === "the-first-chat", "its name taken away: the one its host makes from its title", mine());
    // (a host from before names could change: it doesn't say that one can. The page hears that as it asks for the list, which
    //  it does as the window opens: so opened twice, and once more after, for what comes next)
    { const call = VerbTable.prototype.call, cancel = () => ev(`([...${dlg}.querySelectorAll("button")].find((b) => b.textContent === "Cancel").click(), true)`);
      let asked = 0;
      VerbTable.prototype.call = async function (name, ...a) { const r = await call.call(this, name, ...a); if (name === "chat.list" && r.result) { delete r.result.can; asked++; } return r; };
      await open(); for (let i = 0; i < 100 && !asked; i++) await sleep(50); await sleep(200); await cancel();
      await open(); const locked = await ev(`${box("Name for messages")}.disabled && ${box("Name for messages")}.value === "the-first-chat" && getComputedStyle(${box("Name for messages")}).opacity < 0.7 && !${box("Tags")}.disabled`); await fill("Tags", "paper"); await save();
      ok("HM-names-older", locked && await closed() && mine()?.handle === "the-first-chat" && mine().tags.join() === "paper", "on a host whose names don't change: the name can't be typed over, and looks it; the tags can", [locked, mine()]);
      VerbTable.prototype.call = call; await sleep(200); await open(); await sleep(200); await cancel(); }
    await open();
    await fill("Tags", ""); await save();
    ok("HM-names-none", await closed() && !mine().tags.length && mine().handle === "the-first-chat", "no tag any more, and the name stays", mine());
    // (another browser adds one, which this page hasn't heard of)
    await open(); await fill("Tags", "initial"); await save(); await closed();
    const elsewhere = (tags) => unheard(H.transport, () => H.messages.setAgent(A, { tags }));
    await elsewhere(["initial", "external"]);
    await open(); await ev(`(() => { const i = ${box("Tags")}; i.value += ", local"; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`); await save();
    ok("HM-names-both", await closed() && mine().tags.join() === "initial,external,local", "a tag another browser added meanwhile stays, with the one added here", mine());
    await elsewhere(["initial", "external", "later"]);
    await open();
    ok("HM-names-fresh", await seen(`${box("Tags")}.value === "initial, external, later"`), "…and the window shows what its host has now", await typed());
    await fill("Tags", ""); await save(); await closed();
    await open(); await ev(`(${dlg}.querySelector("details").open = true, ${dlg}.querySelector(".pj-all button").click(), true)`);
    ok("HM-all-open", await seen(`!!document.querySelector("dialog.host-page-dlg[open] .hp-details[open]") && ${tick(0)}?.disabled === false && ${tick(0)}.checked && !${tick(1)}.checked`, 8000), "from there to the host's window: its agents may read each other's chats, and their messages go", await ev(`document.querySelector("dialog[open]")?.innerText`));
    await ev(`(${tick(0)}.click(), true)`); await seen(`!${tick(1)}.disabled && !${tick(0)}.checked`); await ev(`(${tick(1)}.click(), true)`);
    ok("HM-all-saved", await seen(`!${tick(1)}.disabled && ${tick(1)}.checked`) && H.messages.isPaused() && !H.xchat.settings().agents, "no reading of each other's chats, their messages held: each saved as it's pressed", [H.messages.isPaused(), H.xchat.settings()]);
    await ev(`(${tick(0)}.click(), true)`); await seen(`!${tick(1)}.disabled && ${tick(0)}.checked`); await ev(`(${tick(1)}.click(), true)`);
    ok("HM-all-back", await seen(`!${tick(1)}.disabled && !${tick(1)}.checked`) && !H.messages.isPaused() && H.xchat.settings().agents, "…and back");
    const lim = `document.querySelector("dialog[open] .hp-agents select")`, was1 = await ev(`${lim}?.value`);
    await ev(`(() => { const s = ${lim}; s.value = "50000"; s.dispatchEvent(new Event("change")); return true; })()`);
    ok("HM-all-limit", was1 === "-1" && await seen(`!${lim}.disabled && ${lim}.value === "50000"`) && H.messages.hostDay() === 50_000, "how many messages a day it takes from each other computer: any number, and what the person picks", [was1, H.messages.hostDay()]);
    // (a host from before 0.1.35, as 0.1.22 and 0.1.34 answer: no number, and no verb for it)
    {
      const call = VerbTable.prototype.call; let asked = 0;
      VerbTable.prototype.call = async function (name, ...a) { const r = await call.call(this, name, ...a); if (name !== "messages.list") return r; asked++; const cut = (x) => { if (!x || typeof x !== "object") return x; const { day, taken, ...rest } = x; return "result" in rest ? { ...rest, result: cut(rest.result) } : rest; }; return cut(r); };
      const again = () => ev(`(() => { const s = document.querySelector("dialog[open] .hp-details summary"); s.click(); setTimeout(() => s.click(), 100); return true; })()`), row = `document.querySelector("dialog[open] .hp-agents")`;
      await again(); const none = await seen(`!${lim}`, 8000), rest = await ev(`!${tick(0)}.disabled && !${tick(1)}.disabled && !${row}.querySelector(".ha-note").textContent && !/Messages a day/.test(${row}.innerText)`);
      VerbTable.prototype.call = call; const was = asked; await again();
      ok("HM-all-limit-old", was > 0 && none && rest && await seen(`!!${lim} && !${lim}.disabled`, 8000), "a host that doesn't know the number: nothing of it is shown, and no error; the other two are as before", [was, none, rest, await ev(`${row}.innerText`)]);
    }
    // (read again, and changed before that reading has come: what it says is from before)
    for (const to of [false, true]) {
      const call = VerbTable.prototype.call; let go, asked = 0, read = 0;
      const wait = new Promise((f) => (go = f));
      VerbTable.prototype.call = async function (name, ...a) { const r = await call.call(this, name, ...a); if (name === "xchat.get") read++; if (name === "messages.list" && !asked++) await wait; return r; };
      await ev(`(() => { const s = document.querySelector("dialog[open] .hp-details summary"); s.click(); setTimeout(() => s.click(), 100); return true; })()`);
      for (let i = 0; i < 100 && !(asked && read); i++) await sleep(50);
      await sleep(200); await ev(`(${tick(0)}.click(), true)`);
      const saved = await seen(`!${tick(0)}.disabled && ${tick(0)}.checked === ${to}`) && H.xchat.settings().agents === to;
      go(); await sleep(700); VerbTable.prototype.call = call;
      ok(to ? "HM-all-late-on" : "HM-all-late", asked > 0 && saved && await ev(`${tick(0)}.checked === ${to} && !${tick(0)}.disabled`), `a reading from before a change, come after it: the box stays as it was pressed (${to ? "on" : "off"})`, { asked, saved, shown: await ev(`${tick(0)}.checked`) });
    }
    await ev(`(document.querySelector("dialog[open]").close(), true)`);
    H.chats.remove(B); await sleep(300);
  }

  // ---- each window its ⋯ opens says whose it is: a long title is cut, never the computer's name, and is whole in the tooltip
  {
    const was = H.chats.get(A).title, long = "The chat about the long and winding proof of the theorem that has no name yet, with all of its lemmas and their proofs";
    H.chats.set(A, { title: long }); await seen(`document.querySelector('#threads .thread[data-thread="${A}"]')?.textContent.includes("winding")`);
    const got = {};
    for (const [label, what] of [["Agent and model…", "Agent and model"], ["Clear context…", "Clear context"], ["Clone…", "Clone"], ["Name and project…", "Name and project"]]) {
      await menu(A, label); await seen(`!!document.querySelector("dialog[open] h3.dh, .cl-dlg h2.dh")`, 8000);
      got[label] = await ev(`(() => { const h = document.querySelector("dialog[open] h3.dh, .cl-dlg h2.dh"), t = h?.querySelector(".dh-title"), p = h?.querySelector(".dh-place"), d = h?.closest("dialog, .cl-box"); if (!h) return null; const r = (e) => e.getBoundingClientRect(); return { what: h.querySelector(".dh-what").textContent === ${JSON.stringify(what)}, whole: h.title.startsWith(${JSON.stringify(long)}), cut: t.scrollWidth > t.clientWidth && t.clientWidth > 60, place: p.textContent, seen: p.scrollWidth <= p.clientWidth + 1 && r(p).right <= r(d).right }; })()`);
      await ev(`(document.querySelector("dialog[open]")?.close(), document.querySelector(".cl-foot button")?.click(), true)`); await seen(`!document.querySelector("dialog[open], .cl-dlg")`);
    }
    ok("HM-whose", Object.values(got).every((x) => x && x.what && x.whole && x.cut && x.seen && x.place === `on ${H.name ?? "lab box"}`), "every window its menu opens says what it's for, which chat's and on which computer", got);
    // (the longest name a computer may have, by a short title and a long one)
    const name = "w".repeat(30), fits = {};
    for (const width of [1400, 375]) for (const title of ["Short", long]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
      if (!(await ev(`!!document.querySelector("dialog[open] h3.dh")`))) { await ev(`(document.querySelector('#threads .thread[data-thread="${A}"]').closest(".trow").querySelector(".thread-more").click(), true)`); await seen(`!!document.querySelector(".tmenu")`, 3000); await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Name and project…").click(), true)`); await seen(`!!document.querySelector("dialog[open] h3.dh")`); }
      fits[`${width} ${title.slice(0, 5)}`] = await ev(`(() => { const h = document.querySelector("dialog[open] h3.dh"), t = h.querySelector(".dh-title"), p = h.querySelector(".dh-place"), r = (e) => e.getBoundingClientRect(); t.textContent = ${JSON.stringify(title)}; p.textContent = ${JSON.stringify(`on ${name}`)}; return { place: p.scrollWidth <= p.clientWidth + 1 && r(p).left >= r(h).left - 1 && r(p).right <= r(h).right + 1, title: t.clientWidth >= (t.scrollWidth > t.clientWidth + 1 ? 100 : 30), over: r(t).bottom <= r(p).top + 1 || r(t).right <= r(p).left }; })()`);
    }
    await ev(`(document.querySelector("dialog[open]")?.close(), true)`); await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    ok("HM-whose-long", Object.values(fits).every((x) => x.place && x.title && x.over), "a computer's name of 30 characters is whole, on a phone too", fits);
    await ev(`(window.__confirm = window.confirm, window.confirm = (m) => (window.__asked = m, false), true)`); await menu(A, "Delete");
    ok("HM-whose-delete", await seen(`(window.__asked ?? "").startsWith(${JSON.stringify(`Delete the chat ${long}`)}) && / on lab box\\?/.test(window.__asked)`) && !!H.chats.get(A), "…and so does the question before it's deleted", await ev(`window.__asked`));
    await ev(`(window.confirm = window.__confirm, true)`); H.chats.set(A, { title: was }); await sleep(300);
  }

  // ---- a chat there has no notes: none is offered; a message too long to be sent: said, and a file of it instead
  await click("#send-mode");
  ok("HM-no-note", await ev(`document.querySelector("#send-primary").checkVisibility() && !document.querySelector("#note").checkVisibility()`), "the send menu offers no note in a chat there", await ev(text("#send-menu")));
  await click("#send-mode");
  const long = `start ${"word ".repeat(14_000)}end`, toastSays = text("#toast");
  await say(long);
  ok("HM-too-long", await seen(`/This message has 70,009 characters; at most 64,000 can be sent\\./.test(${toastSays})`, 5000) && said(A).length === 1 && /start/.test(await ev(`document.querySelector("#editor textarea")?.value ?? ${inBox}`)), "a message too long: how long it is and may be is said, and it stays in its box", { toast: await ev(toastSays), said: said(A).length });
  await ev(`(document.querySelector("#toast .toast-act").focus(), true)`);
  await click("#toast .toast-act");
  ok("HM-too-long-file", await seen(`/^File: [^\\n]*message\\.md\`?$/.test(${inBox}.trim())`, 10000) && readFileSync(join(home, "Attachments", "message.md"), "utf8") === long, "…and attached as a file by one press, its line in the box instead", (await ev(inBox)).slice(0, 200));
  await seen(`!!document.activeElement?.closest("#editor")`, 3000);
  await send("Input.insertText", { text: " and this" });
  ok("HM-too-long-go-on", await seen(`/message\\.md\\S* and this$/.test(${inBox}.trim())`, 3000), "…the keyboard in the box after it: what's typed goes on from there", (await ev(inBox)).slice(0, 200));
  await empty();
  // (blanks at its end: the same)
  const blanks = "word ".repeat(12_801), fileLine = /^File: [^\n]*message[^\n]*\.md`?$/;
  await say(blanks); await seen(`/64,004 characters/.test(${toastSays})`, 5000); await click("#toast .toast-act");
  ok("HM-too-long-blanks", await seen(`${fileLine}.test(${inBox}.trim())`, 10000) && readFileSync(join(home, "Attachments", "message (2).md"), "utf8") === blanks, "…also one that ends in blanks, all of it", (await ev(inBox)).slice(0, 200));
  await empty();
  // (its chat still being made as it's said, and made by the press)
  {
    await newThere();
    let made1 = () => {}; const held = new Promise((r) => { made1 = r; });
    at["chat.create"] = async () => { await held; };
    await say("a short first one"); await sleep(200);
    await say("word ".repeat(12_800) + "x"); await seen(`/64,001 characters/.test(${toastSays})`, 5000);
    made1(); delete at["chat.create"];
    await until(`/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 15000);
    await click("#toast .toast-act");
    ok("HM-too-long-made", await seen(`${fileLine}.test(${inBox}.trim())`, 10000), "a new chat made on its host before the press: the file is attached to it", { box: (await ev(inBox)).slice(0, 200), toast: await ev(toastSays) });
    await empty();
  }
  // (a new chat with nothing else in it, left while the file is written: it stays, with the file's line)
  {
    await newThere();
    const L = await shownId();
    await say("word ".repeat(12_800) + "y"); await seen(`/64,001 characters/.test(${toastSays})`, 5000);
    await slow(1500); await click("#toast .toast-act"); await sleep(100); await empty(); await pick(A); await slow(0);
    ok("HM-too-long-left", await seen(`/message/.test(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${JSON.stringify(L)}] ?? "")`, 12000) && (await ev(onPage)).includes(L), "a new chat left while its message becomes a file: it's still in the list, the file's line in its box", { on: await ev(onPage), d: (await drafts())[L] });
    if ((await ev(onPage)).includes(L)) { await pick(L); await empty(); }
    await pick(A);
  }

  // ---- a long message sent from the chat's end: the end stays in view, with its reply
  {
    const below = `(() => { const l = document.querySelector("#log"); return Math.round(l.scrollHeight - l.scrollTop - l.clientHeight); })()`, long = (n) => `${n}\n\n${"A long paragraph of many words. ".repeat(60)}`;
    for (const n of ["first", "second"]) { const k = await ev(`document.querySelectorAll("#log .turn").length`); await say(long(n)); await until(turns(k + 1), 15000); await sleep(300); }
    ok("HM-long-seen", (await ev(below)) < 5 && (await ev(`document.querySelector("#log").scrollHeight > document.querySelector("#log").clientHeight + 200`)), "a long message sent: the end of the chat is in view, with the reply", { below: await ev(below) });
  }

  // ---- a model the host refuses: the message never runs with another
  await newThere();
  const N = await shownId();
  await click("#who");
  await until(`(${select("Model")}?.options.length ?? 0) > 1`, 8000);
  const model = await ev(`(() => { const s = ${select("Model")}; s.value = s.options[1].value; s.dispatchEvent(new Event("change")); return s.value; })()`);
  await done();
  at["chat.set"] = () => ({ error: { code: -32000, message: "not that model now" } });
  const n0 = H.chats.list().length, had0 = new Set(H.chats.list().map((c) => c.id));
  await say("only with that model");
  ok("HM-refused-back", await seen(`/only with that model/.test(${inBox}) && !/only with that model/.test(${log})`, 8000), "a model the host refuses for a new chat: the message is back in its box", { box: await ev(inBox), log: await ev(log) });
  await sleep(300);
  const madeThere = H.chats.list().filter((c) => !had0.has(c.id)).map((c) => c.id);
  ok("HM-refused-not-run", madeThere.every((c) => !said(c).length) && (await shownId()) === N && !(await ev(onPage)).some((c) => madeThere.includes(c)), "…it didn't run, and the chat is still the one new chat in the list", { said: madeThere.map(said), list: await ev(onPage) });
  delete at["chat.set"];
  await box(); await enter();
  const M = await made();
  ok("HM-refused-again", H.chats.list().length === n0 + 1 && said(M).join() === "only with that model" && H.chats.get(M).meta.model === model, "…sent again: that chat, that model, once", { n: H.chats.list().length - n0, said: said(M), model: H.chats.get(M).meta.model, want: model });

  // ---- a choice whose answer was lost, then the default: the default it is
  const pickIn = (label, at) => ev(`(() => { const s = ${select(label)}; s.selectedIndex = ${at}; s.dispatchEvent(new Event("change")); return s.value; })()`);
  const pickTo = (label, v) => ev(`(() => { const s = ${select(label)}; s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event("change")); return s.value; })()`);
  const refuse = (first) => { at["chat.set"] = async (raw) => { if (first) await call0.call(line.table, "chat.set", raw, line.ctx); return { error: { code: -32000, message: "not now" } }; }; };
  const settle = async (words) => { await say(words); await until(`${inBox}.includes(${JSON.stringify(words)}) && !${log}.includes(${JSON.stringify(words)})`, 8000); await sleep(300); delete at["chat.set"]; };
  const newest = () => H.chats.list().reduce((a, b) => (b.created > a.created ? b : a)).id;
  await newThere();
  await click("#who"); await until(`(${select("Thinking")}?.options.length ?? 0) > 1`, 8000);
  await pickTo("Thinking", "high"); await done();
  refuse(true); await settle("think as usual");
  const T0 = newest(), took = H.chats.get(T0).meta.effort;
  await click("#who"); await until(`(${select("Thinking")}?.options.length ?? 0) > 1`, 8000);
  await pickTo("Thinking", ""); await done();
  await box(); await enter();
  const T = await made();
  ok("HM-lost-default", T === T0 && !!took && !H.chats.get(T).meta.effort && said(T).join() === "think as usual", "a choice the host took without saying so, then the default: the message runs with the default", { T, T0, took, effort: H.chats.get(T).meta.effort });

  // ---- a new chat made there and refused, then left: an empty chat of the list, never removed from here unasked (the line
  //      slow, and another client writing in it just then)
  const refused = async (words) => { await newThere(); await click("#who"); await until(`(${select("Thinking")}?.options.length ?? 0) > 1`, 8000); await pickIn("Thinking", 1); await done(); refuse(false); await settle(words); return newest(); };
  const E1 = await refused("never mind this one"), D1 = await shownId();
  await empty();
  await until(`!/never mind/.test(${inBox})`, 3000).catch(notYet);
  let lists = 0, removals = 0;
  at["chat.list"] = (raw) => { lists++; return call0.call(line.table, "chat.list", raw, line.ctx); };
  at["chat.remove"] = (raw) => { removals++; return call0.call(line.table, "chat.remove", raw, line.ctx); };
  await slow(650);
  await pick(A);
  ok("HM-left-empty", await seen(`!${onPage}.includes("${E1}") && !${onPage}.includes("${D1}")`, 5000) && !!H.chats.get(E1), "a new chat refused and then left without a word in it: not listed, and still there on the host", await ev(onPage));
  let t0 = Date.now(); while (!lists && Date.now() - t0 < 1500) await sleep(20);
  await there("chat.send", { conversation: E1, id: "phone0", text: "written just then" });
  await sleep(2500);
  ok("HM-left-kept", !removals && said(E1).join() === "written just then" && (await ev(onPage)).includes(E1), "…written in from elsewhere just then: it's there, with that message", { removals, there: !!H.chats.get(E1), list: await ev(onPage) });
  await slow(0);
  delete at["chat.list"]; delete at["chat.remove"];

  // ---- …or written in from elsewhere: it's a chat of its own, and deleting the new one leaves it
  const E2 = await refused("to be sent later"), D2 = await shownId();
  await there("chat.send", { conversation: E2, id: "phone1", text: "from the phone" });
  ok("HM-used-listed", await seen(`${onPage}.includes("${E2}") && ${onPage}.includes("${D2}")`, 5000), "one refused and then written in from elsewhere: listed, beside the new one", await ev(onPage));
  await menu(D2, "Delete");
  await until(`!${onPage}.includes("${D2}")`, 5000); await sleep(800);
  ok("HM-used-stays", !!H.chats.get(E2) && said(E2).join() === "from the phone" && (await ev(onPage)).includes(E2), "…and it's still there when the new one is deleted", { there: !!H.chats.get(E2), list: await ev(onPage) });

  // ---- one list that lacks a chat (it was older than the chat): its words and its pin stay
  await pick(A); await type("words that stay"); await pick(E2); await menu(A, "Pin"); await sleep(500);
  const list0 = H.chats.list;
  let short = 0;
  H.chats.list = function () { const l = list0.call(this); return short++ ? l : l.filter((c) => c.id !== A); };
  await there("chat.set", { conversation: E2, title: "Named there" });
  await until(`/Named there/.test(${side})`, 5000); await sleep(1000);
  delete H.chats.list;
  ok("HM-short-list", short > 1 && (await drafts())[A] === "words that stay" && (await pinned(A)) && (await ev(onPage)).includes(A), "a list from before a chat was made: nothing typed in it is lost, nor its pin", { short, drafts: await drafts(), pins: await ev(`localStorage.getItem("sb-host-chat-pins-v1")`) });
  await menu(A, "Unpin"); await pick(A);
  await empty(); await sleep(500);

  // ---- ⋯ opened while the chat is being made, used once it is
  await newThere(); await type("pinned as it's made");
  let go1; const wait1 = new Promise((r) => (go1 = r));
  at["chat.create"] = async () => { await wait1; };
  const W0 = await shownId();
  await box(); await enter(); await sleep(300);
  await ev(`(document.querySelector('#threads .thread[data-thread="${W0}"]').closest(".trow").querySelector(".thread-more").click(), true)`);
  await until(`!!document.querySelector(".tmenu")`, 3000);
  await ev(`(window.__pin = [...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Pin"), true)`);
  go1(); delete at["chat.create"];
  const W = await made();
  await ev(`(window.__pin.click(), true)`); await sleep(200);
  ok("HM-pin-late", await pinned(W), "Pin clicked in a menu opened before the chat was made: the chat is pinned", await ev(`localStorage.getItem("sb-host-chat-pins-v1")`));
  await menu(W, "Unpin");

  // ---- the settings opened before the host has said what it offers: Done changes nothing that wasn't changed
  await there("chat.set", { conversation: A, effort: "high" });
  let open;
  const held = new Promise((r) => (open = r));
  at["chat.models"] = async () => { await held; };
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  await sleep(300);
  await click("#who");
  await until(`!!${dlg}`, 5000);
  const early = await ev(`${select("Thinking")}?.value ?? null`);
  if ((await ev(`${select("Model")}?.options.length ?? 0`)) > 1) await pickIn("Model", 1);
  const other = await ev(`${select("Thinking")}?.value ?? null`);
  open(); delete at["chat.models"];
  await until(`(${select("Thinking")}?.options.length ?? 0) > 2`, 8000);
  const late = await ev(`${select("Thinking")}.value`);
  await done(); await sleep(400);
  ok("HM-effort", early === "high" && other === "high" && late === "high" && H.chats.get(A).meta.effort === "high", "the settings opened before the host's choices came: the thinking level set is shown and stays, another model chosen too", { early, other, late, there: H.chats.get(A).meta.effort });

  // ---- the host's own page: who is paired with it, and its chats as they work
  at["host.facts"] = async (raw) => { const r = await call0.call(line.table, "host.facts", raw, line.ctx); r.result.devices.push({ name: "Firefox on Linux", lastUsed: Date.UTC(2026, 10, 3, 12) }); return r; };
  await click(`#threads .thost[data-key="host:${ID}"] .thost-name`);
  await ev(`(document.querySelector("dialog.host-page-dlg[open] details.hp-details").open = true)`);
  const page = text("dialog.host-page-dlg[open]");
  ok("HM-paired-with", await seen(`/\\(this browser\\)/.test(${page}) && /Firefox on Linux, last used/.test(${page})`, 5000), "the host's page names the browsers paired with it", await ev(page));
  delete at["host.facts"];
  ok("HM-idle", !/working now/.test(await ev(page)), "(nothing runs)");
  await ev(`(window.__forget = [...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => /^Forget/.test(b.textContent)), window.__forget.focus(), true)`);
  await there("chat.send", { conversation: A, id: "fromelsewhere", text: "slow and long" });
  ok("HM-working", await seen(`/1 working now/.test(${page})`, 5000), "…a turn started while it's open: counted", await ev(page));
  ok("HM-worked", await seen(`!/working now/.test(${page})`, 20000), "…and no more once it has ended", await ev(page));
  ok("HM-buttons", await ev(`window.__forget.isConnected && document.activeElement === window.__forget`), "…its buttons the same ones all the while, the keyboard where it was");
  await ev(`(document.querySelector("dialog.host-page-dlg").close(), true)`);

  // ---- a section dragged
  const was = await ev(sections);
  const after = await ev(`(() => { const [a, b] = document.querySelectorAll("#threads .thost"), dt = new DataTransfer(); a.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true })); b.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true })); return ${sections}; })()`);
  ok("HM-order", was.length === 2 && after.join() === [...was].reverse().join(), "a section dropped below another: shown there at once", { was, after });

  // ---- a new chat pinned before its first message
  await newThere(); await type("pinned words");
  const P = await shownId();
  await menu(P, "Pin");
  ok("HM-pin-new", await pinned(P), "a new chat with words in it, pinned: the pin is shown");
  await box(); await enter();
  const Q = await made();
  ok("HM-pin-made", (await pinned(Q)) && Object.keys(await ev(`JSON.parse(localStorage.getItem("sb-host-chat-pins-v1") ?? "{}")`)).join() === Q, "…and it's the chat's once it's made", await ev(`localStorage.getItem("sb-host-chat-pins-v1")`));

  // ---- a new chat named: + starts another
  await newThere();
  const R = await shownId();
  await menu(R, "Rename");
  await until(`!!document.querySelector("input.trename")`, 3000);
  await ev(`(() => { const i = document.querySelector("input.trename"); i.focus(); i.select(); return true; })()`);
  await send("Input.insertText", { text: "Kept for later" });
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await until(`/Kept for later/.test(${side})`, 3000);
  await pick(A); await newThere();
  ok("HM-named", (await shownId()) !== R && (await ev(onPage)).includes(R) && /Kept for later/.test(await ev(side)), "a new chat the person named: + starts another, and the named one stays", { shown: await shownId(), R, side: await ev(side) });

  // ---- the keyboard alone, from a chat's ⋯: its settings closed, though the list was drawn anew meanwhile, and Delete
  {
    const press = async (key, vk = { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38 }[key]) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: vk, ...(type === "keyDown" && key === "Enter" ? { text: "\r" } : {}) }); await sleep(120); };
    // (where the keyboard is: a chat's row, else the element's id, label or name)
    const on = () => ev(`(() => { const e = document.activeElement; return e.closest("#threads .trow")?.querySelector(".thread")?.dataset.thread ?? (e.id || e.getAttribute("aria-label") || e.tagName); })()`);
    // (a chat's ⋯ opened with Enter, gone down to `label`, Enter)
    const keyed = async (id, label) => {
      await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').closest(".trow").querySelector(".thread-more").focus(), true)`);
      await press("Enter");
      for (let i = 0; i < 12 && (await ev(`document.activeElement.textContent`)) !== label; i++) await press("ArrowDown");
      await press("Enter");
    };
    await keyed(W, "Agent and model…");
    await until(`!!${dlg}`, 5000);
    await there("chat.set", { conversation: W, title: "Named meanwhile" });
    await until(`/Named meanwhile/.test(${side})`, 5000);
    await press("Escape");
    ok("HM-key-settings", !(await ev(`!!${dlg}`)) && (await on()) === W, "a chat's settings closed with Escape: the focus on its row again", { W, on: await on() });
    // (closed, and the message box pressed in the same moment: the browser says that a dialog closed only after it did)
    await keyed(W, "Agent and model…");
    await until(`!!${dlg}`, 5000);
    await ev(`(() => { ${dlg}.close(); const box = document.querySelector("#editor textarea, #editor .mb-block"); if (box.matches("textarea")) box.focus(); else for (const t of ["mousedown", "mouseup", "click"]) box.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, detail: 1 })); return true; })()`);
    const inBox = () => ev(`!!document.activeElement?.closest("#editor")`), pressed = await inBox(); await sleep(300);
    ok("HM-key-closed", pressed && (await inBox()), "…and stays in the message box pressed just as they closed", [pressed, await on()]);
    const l = await ev(onPage), next = l[l.indexOf(T) + 1] ?? l[l.indexOf(T) - 1];
    await keyed(T, "Delete");
    await until(`!${onPage}.includes("${T}")`, 8000); await sleep(200);
    ok("HM-key-delete", (await on()) === next, "…deleted: on the next chat's row", { T, next, on: await on(), l });
  }

  // ---- where a new chat runs, asked though its button isn't on the screen
  const where = `document.querySelector("dialog.new-where[open]")`, shownWhole = `(() => { const r = ${where}?.getBoundingClientRect(); return !!r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.width > 100; })()`;
  await pick(A);
  const count = (await ev(onPage)).length;
  await ev(`(document.querySelector("#new").closest(".side-sec").querySelector(".sec-h").click(), true)`);
  await until(`!document.querySelector("#new").getClientRects().length`, 3000);
  await click("#new");
  ok("HM-where-folded", (await seen(shownWhole, 3000)) && /On lab box[^]*In this browser/.test(await ev(text("dialog.new-where"))), "New agent with the list folded: asked where it runs", await ev(text("dialog.new-where")));
  await ev(`([...${where}?.querySelectorAll("button") ?? []].find((b) => b.textContent === "Cancel")?.click(), true)`);
  await ev(`(document.querySelector("#new").closest(".side-sec").querySelector(".sec-h").click(), true)`);
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  await sleep(400);
  await click("#new");
  ok("HM-where-phone", await seen(shownWhole, 3000), "…and on a phone with the list closed: in view", await ev(`JSON.stringify([...document.querySelectorAll(".new-menu")].map((m) => m.getBoundingClientRect()))`));
  await ev(`([...${where}?.querySelectorAll("button") ?? []].find((b) => /^On lab box/.test(b.textContent))?.click(), true)`);
  ok("HM-where-there", await seen(`/on lab box/.test(${who}) && !${where}`, 5000), "…and the new chat is made where it was chosen", await ev(who));
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  void count;

  // ---- a chat made from elsewhere, opened by its address before this browser has heard of it
  await go(`${origin}/agents/?speed=20&setup=2`);
  await send("Page.navigate", { url: `${origin}/nothing-here` }); await sleep(500);
  const { conversation: E } = await there("chat.create", { agent: "claude", title: "From elsewhere" });
  await there("chat.send", { conversation: E.id, id: "elsewhere1", text: "said elsewhere" });
  await sleep(500);
  // (its host's list comes after the page is up, as from a machine far away)
  at["chat.list"] = async () => { await sleep(2500); };
  await go(`${origin}/agents/?speed=20&chat=${E.id}`);
  ok("HM-wanted", await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === "${E.id}" && /said elsewhere/.test(${log}) && new URLSearchParams(location.search).get("chat") === "${E.id}"`, 10000), "a link to a chat this browser hadn't heard of: shown once its host has listed it", { shown: await shownId(), url: await ev("location.search") });
  delete at["chat.list"];

  // (…and not once the person has gone about something else in the page)
  const { conversation: F } = await there("chat.create", { agent: "claude", title: "Heard of late" });
  await send("Page.navigate", { url: `${origin}/nothing-here` }); await sleep(300);
  await ev(`(() => { const k = "sb-host-chat-lists-v1", l = JSON.parse(localStorage.getItem(k)); for (const h in l) l[h] = l[h].filter((c) => c.id !== "${F.id}"); localStorage.setItem(k, JSON.stringify(l)); return true; })()`);
  let heard = false;
  at["chat.list"] = async () => { await sleep(2500); heard = true; };
  await go(`${origin}/agents/?speed=20&chat=${F.id}`);
  const early1 = !heard;
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: 800, y: 300, button: "left", clickCount: 1 });
  await until(`${onPage}.includes("${F.id}")`, 8000); await sleep(600);
  ok("HM-wanted-not", early1 && (await shownId()) !== F.id, "…but not once the person has done something in the page", { early1, shown: await shownId() });
  delete at["chat.list"];
  await pick(E.id);

  // ---- a chat from elsewhere with a file of its agent's, pressed for the first time: its files come with the host's answer
  const { conversation: { id: withFile } } = await there("chat.create", { agent: "claude", title: "It made a file" });
  H.chats.send(withFile, { id: "m-file", text: "tool from-afar.md" });
  for (let i = 0; i < 200 && !(H.chats.get(withFile)?.last > 0 && !H.chats.isRunning(withFile)); i++) await sleep(50);
  await pick(withFile);
  ok("HM-first-files", await seen(`document.body.classList.contains("has-artifact") && /from-afar/.test(${text("#artifacts")})`, 5000), "a chat from elsewhere, shown here for the first time: its file is beside it", await ev(`[document.body.className, ${text("#arts-top")}]`));
  await pick(E.id); await there("chat.remove", { conversation: withFile });

  // ---- a chat removed from elsewhere, with words in its box here
  await type("words of a removed chat"); await sleep(500);
  const there0 = /words of a removed chat/.test(JSON.stringify(await drafts()));
  await pick(A);
  // (typed there before the page knew who is signed in, in a page closed since; and another account's)
  await ev(`(localStorage.setItem("sb-host-early-v1", JSON.stringify(["", "somebody-else"].map((of, i) => ({ chat: ${JSON.stringify(E.id)}, page: "closed" + i, of, at: Date.now(), text: "early words " + i })))), true)`);
  await there("chat.remove", { conversation: E.id });
  ok("HM-removed-early", await seen(`!/early words 0/.test(localStorage.getItem("sb-host-early-v1") ?? "") && !/early words/.test(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "")`, 5000) && /early words 1/.test(await ev(`localStorage.getItem("sb-host-early-v1") ?? ""`)), "a chat removed from elsewhere: nor are the words typed there early; another account's are left to it", await ev(`localStorage.getItem("sb-host-early-v1")`));
  await ev(`(localStorage.removeItem("sb-host-early-v1"), true)`);
  ok("HM-removed-words", there0 && await seen(`!localStorage.getItem("sagebrush-agents-drafts-v1")?.includes("words of a removed chat") && !(${onPage}).includes("${E.id}")`, 5000), "a chat removed from elsewhere: its words aren't left in this browser", { there0, drafts: await drafts() });

  // ---- a file of this browser beside a chat there: this browser's, also after another message, another chat, a reload
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  await until(`!!document.querySelector("#threads .thost .conn.on") && !!document.querySelector("#side-files-body .ft-row.ft-place[data-place=browser]")`, 15000);
  await ev(`(() => { const d = new DataTransfer(); d.items.add(new File(["LOCAL CONTENT"], "example.txt")); if (!document.querySelector("#side-files.open")) document.querySelector("#side-files .sec-h").click(); document.querySelector("#side-files-body .ft-row.ft-place[data-place=browser]").dispatchEvent(new DragEvent("drop", { dataTransfer: d, bubbles: true })); return true; })()`);
  const mine = `document.querySelector('#side-files-body .ft-row[data-place="browser"][data-path="/example.txt"]')`, pane = text("#artifacts");
  await until(`!!${mine}`, 15000); await ev(`(${mine}.click(), true)`);
  const local = `/LOCAL CONTENT/.test(${pane}) && !/outside the files/.test(${pane})`;
  const opened = await seen(local, 8000);
  await say("one more"); await until(`/one more/.test(${log})`, 8000); await sleep(1500);
  const said2 = await ev(local);
  await pick(E2); await pick(A);
  const back = await seen(local, 5000);
  await ev(`(${mine}.click(), true)`); await sleep(300);
  const clicked = await ev(local);
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000); await sleep(1500);
  ok("HM-own-file", opened && said2 && back && clicked && await seen(local, 5000), "a file of this browser beside a host's chat: it's shown, after another message, another chat and a reload too", { opened, said: said2, back, clicked, pane: await ev(pane) });

  // ---- a chat's first history comes after a choice here, or over a new connection
  for (const step of ["board", "close", "reconnect"]) {
    const { conversation: { id } } = await there("chat.create", { agent: "claude", title: "Late files " + step });
    H.chats.send(id, { id: "m-" + step, text: "tool from-afar.md" });
    for (let i = 0; i < 200 && !(H.chats.get(id)?.last > 0 && !H.chats.isRunning(id)); i++) await sleep(50);
    let release, calls = 0;
    const held = new Promise((r) => { release = r; });
    at["chat.events"] = async (p) => { if (p.conversation === id) { calls++; await held; } };
    const panel = 'document.body.classList.contains("has-artifact")', board = 'document.body.classList.contains("board-on") && new URLSearchParams(location.search).has("board")';
    try {
      await pick(id);
      for (let i = 0; i < 200 && !calls; i++) await sleep(50);
      if (!calls) throw new Error("the chat wasn't asked for");
      if (step === "board") {
        await click("#side-board"); await until(board);
      } else if (step === "close") {
        await until(`!!${mine}`); await ev(`(${mine}.click(), true)`); await until(local);
        await click("#artifacts #close"); await until(`!${panel}`);
      } else {
        await ev("(window.__line.close(), true)");
        for (let i = 0; i < 400 && calls < 2; i++) await sleep(50);
        if (calls < 2) throw new Error("the chat wasn't asked for again");
      }
    } finally { delete at["chat.events"]; release(); }
    await until('/from-afar/.test(document.querySelector("#log").textContent)');
    const detail = () => ev(`[document.body.className, location.search, ${text("#arts-top")}]`);
    if (step === "board") ok("HM-files-board", await ev(`(${board}) && !${panel}`), "the files arrive after Board was opened: still on Board", await detail());
    if (step === "close") ok("HM-files-closed", await ev(`!${panel}`), "the panel was opened and closed while waiting: still closed", await detail());
    if (step === "reconnect") ok("HM-files-back", await seen(`${panel} && /from-afar/.test(${pane})`, 5000), "the connection broke before the files came: the panel opens when they arrive", await detail());
    await pick(A); await there("chat.remove", { conversation: id });
  }

  // ---- a file the agent there made, of the same name as this browser's, the page loaded before the host has said which
  //      folder its agents work in: never this browser's file
  await newThere();
  await say("tool example.txt");
  const theirs = `/written by the stub: example\\.txt/.test(${pane})`;
  await until(theirs, 15000); await sleep(1500);
  const F1 = await shownId();
  // (its list, which names that folder, is refused till then, not held: a page that gets no answer reads the chat all the
  //  same, but only once it has waited 15 s for one)
  let asked = 0;
  at["chat.list"] = async () => { asked++; return { error: { code: -32000, message: "not yet" } }; };
  // (nor does this browser have the chat kept, with its files where they are: only that it's in the host's list)
  await ev(`new Promise((done) => { const q = indexedDB.open("sagebrush-host-chats-v1"); q.onsuccess = () => { const names = [...q.result.objectStoreNames], t = q.result.transaction(names, "readwrite"); for (const n of names) t.objectStore(n).clear(); t.oncomplete = () => { q.result.close(); done(true); }; }; })`);
  await go(`${origin}/agents/?speed=20&chat=${F1}`);
  await until(`/tool example\\.txt/.test(${log})`, 15000);
  await until(`!!document.querySelector("#log [data-artifact]")`, 8000); await click("#log [data-artifact]");
  let wrong = false; const look = async () => { wrong ||= await ev(`/LOCAL CONTENT/.test(${pane})`); };
  for (let i = 0; i < 20; i++) { await look(); await sleep(100); }
  const early2 = await ev(pane), unlisted = asked;
  // (the file is another by now: what the page has of it so far came with the chat, and only the host's own file has these
  //  words)
  const file = join(hostOpts.work, "example.txt"), had = readFileSync(file, "utf8"), theirsNow = `/changed on that computer since/.test(${pane})`;
  writeFileSync(file, "changed on that computer since\n");
  // (then the line drops, and joined again the page asks for the list again, and gets it)
  delete at["chat.list"]; await ev(`(window.__line.close(), true)`);
  let read = false; for (const t = Date.now(); !read && Date.now() - t < 10000; await sleep(50)) { await look(); read = await ev(theirsNow); }
  await sleep(300); await look();
  ok("HM-same-name", unlisted > 0 && /written by the stub/.test(had) && /written by the stub/.test(early2) && read && !wrong, "a file the agent on the host made, of a name this browser has too, before the host has said its folder: never this browser's, and the host's own once it has", { unlisted, wrong, read, had, early: early2, pane: await ev(pane) });

  // ---- a file beside a chat there, typed in while the host is away, and the host forgotten
  writeFileSync(join(home, "notes.txt"), "first line\n");
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  const row = `[...document.querySelectorAll('#side-files-body .ft-row[data-place="machine:${ID}"]')].find((r) => r.dataset.path.endsWith("/notes.txt"))`;
  await until(`!!${row}`, 15000); await ev(`(${row}.click(), true)`);
  await until(`/first line/.test(${text("#artifacts")})`, 8000);
  await ev(`([...document.querySelectorAll("#artifacts .mode-toggle")].find((b) => b.getClientRects().length).click(), true)`);
  await until(`!!document.querySelector("#artifacts textarea.lf-edit")`, 5000);
  const hostPort = H.transport.loopbackPort;
  H.stop();
  await until(`!document.querySelector("#threads .thost .conn.on")`, 10000);
  await ev(`(() => { const t = document.querySelector("#artifacts textarea.lf-edit"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await send("Input.insertText", { text: "typed while away" });
  await sleep(800);
  await click(`#threads .thost[data-key="host:${ID}"] .thost-name`);
  await until(`!!document.querySelector("dialog.host-page-dlg[open]")`, 5000);
  await ev(`([...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => /^Forget/.test(b.textContent)).click(), true)`);
  ok("HM-unsaved-tab", await seen(`!document.querySelector("#threads .thost") && document.body.classList.contains("file-main") && /notes\\.txt/.test(${text("#artifacts")}) && /aren.t saved/.test(${text("#artifacts")})`, 20000), "a file with text not saved, its host forgotten: its tab is there, in Home", { home: await ev(`document.body.className`), pane: await ev(text("#artifacts")) });
  ok("HM-unsaved-text", /typed while away/.test(await ev(`JSON.stringify({ ...sessionStorage })`)), "…with the text", await ev(`Object.keys(sessionStorage)`));
  await go(`${origin}/agents/?speed=20&home=1`);
  ok("HM-unsaved-reload", await seen(`/notes\\.txt/.test(${text("#artifacts")}) && /aren.t saved/.test(${text("#artifacts")})`, 8000), "…also after a reload", await ev(text("#artifacts")));

  // (the host is forgotten for good: the text itself is there, to copy or download, under the host's name)
  const barButton = (label) => `[...document.querySelectorAll("#artifacts .pane-bar button")].find((b) => b.textContent === ${JSON.stringify(label)})`;
  const copied = `(async () => { let got = ""; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { got = t; } } }); ${barButton("Copy")}?.click(); await new Promise((r) => setTimeout(r, 200)); return got; })()`;
  const saved = `(async () => { let got = ""; const f = URL.createObjectURL; URL.createObjectURL = (b) => { got = b; return f.call(URL, b); }; ${barButton("Download a copy")}?.click(); URL.createObjectURL = f; return got ? await got.text() : ""; })()`;
  const shownText = async () => ({ pane: await ev(text("#artifacts")), copy: await ev(copied), file: await ev(saved) });
  const s1 = await shownText();
  ok("HM-unsaved-shown", /typed while away/.test(s1.pane) && /lab box was forgotten/.test(s1.pane) && !/machine:/.test(s1.pane) && s1.copy === "first line\ntyped while away" && s1.file === s1.copy, "…the text itself shown, the host by its name, with Copy and Download", s1);

  // ---- the same where this tab's storage is full: the text is only in the file's tab, which goes to Home as it is
  const again = async () => { H = startHost({ ...hostOpts, port: hostPort }); await gone(); await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`); await pairUp(); };
  const openAway = async (words) => {
    await until(`!!${row}`, 15000); await ev(`(${row}.click(), true)`);
    await until(`/first line/.test(${text("#artifacts")})`, 8000);
    await ev(`([...document.querySelectorAll("#artifacts .mode-toggle")].find((b) => b.getClientRects().length).click(), true)`);
    await until(`!!document.querySelector("#artifacts textarea.lf-edit")`, 5000);
    H.stop();
    await until(`!document.querySelector("#threads .thost .conn.on")`, 10000);
    await ev(`(() => { const t = document.querySelector("#artifacts textarea.lf-edit"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
    await send("Input.insertText", { text: words });
    await sleep(800);
  };
  await again();
  await pick(A);
  await ev(`(() => { const f = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith("sb-location-unsaved:")) throw new DOMException("full", "QuotaExceededError"); return f.call(this, k, v); }; return true; })()`);
  await openAway("typed with no room");
  await click(`#threads .thost[data-key="host:${ID}"] .thost-name`);
  await until(`!!document.querySelector("dialog.host-page-dlg[open]")`, 5000);
  await ev(`([...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => /^Forget/.test(b.textContent)).click(), true)`);
  await until(`!document.querySelector("#threads .thost")`, 10000);
  const copyName = `(async () => { let got = ""; const f = URL.createObjectURL; URL.createObjectURL = (b) => { got = b; return f.call(URL, b); }; [...document.querySelectorAll("#artifacts .pane-bar button")].find((b) => /Download/.test(b.textContent))?.click(); URL.createObjectURL = f; return got ? await got.text() : ""; })()`;
  ok("HM-unsaved-full", await seen(`document.body.classList.contains("file-main") && /notes\.txt/.test(${text("#artifacts")}) && [...document.querySelectorAll("#artifacts .pane-bar button")].some((b) => /Download/.test(b.textContent))`, 8000) && /typed with no room/.test(await ev(copyName)), "text not saved that this tab's storage had no room for, its host forgotten: in Home, to download", { pane: await ev(text("#artifacts")), home: await ev("document.body.className") });

  // ---- a file open in Home with text not saved, the host forgotten in another tab
  await go(`${origin}/nothing-here`).catch(notYet);
  await again();
  await ev(`(document.querySelector("#brand")?.click(), true)`);
  await openAway("typed as another tab forgets");
  const question = await ev(`(async () => { const k = "sb-host-file-kept:" + JSON.stringify(["machine:${ID}", "/c.py", "closed"]); localStorage.setItem(k, JSON.stringify({ text: "x", base: null, at: Date.now() })); const f = window.confirm; let q = ""; window.confirm = (t) => { q = t; return false; }; document.querySelector('#threads .thost[data-key="host:${ID}"] .thost-name').click(); await new Promise((r) => setTimeout(r, 300)); [...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => /^Forget/.test(b.textContent)).click(); await new Promise((r) => setTimeout(r, 100)); window.confirm = f; document.querySelector("dialog.host-page-dlg")?.close(); localStorage.removeItem(k); return q; })()`);
  ok("HM-forget-says", /What you typed in c\.py isn't saved there yet/.test(question), "Forget: its question names the files whose unsaved text goes too", question);
  {
    const t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${origin}/nothing-here`)}`, { method: "PUT" }).then((r) => r.json()), w = new WebSocket(t.webSocketDebuggerUrl);
    await socketOpen(w);
    // (once that tab is on the site: before, it has no storage of the site's to take them out of)
    let there = false;
    for (const end = Date.now() + 10000; !there && Date.now() < end; await sleep(50)) {
      const params = { expression: `location.origin === ${JSON.stringify(origin)} && (localStorage.removeItem("sb-hosts-v1"), true)`, returnByValue: true };
      there = await browserCall("Runtime.evaluate", params, (r) => { w.onmessage = (e) => r(JSON.parse(e.data).result?.result?.value === true); w.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params })); });
    }
    if (!there) throw new Error("timeout: the other tab isn't on the site");
    w.close(); await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`);
  }
  await until(`!document.querySelector("#threads .thost")`, 10000); await sleep(300);
  const s2 = await shownText();
  ok("HM-unsaved-elsewhere", /typed as another tab forgets/.test(s2.pane) && /lab box was forgotten/.test(s2.pane) && !/machine:/.test(s2.pane) && /typed as another tab forgets/.test(s2.copy) && s2.file === s2.copy, "a host forgotten in another tab: the text of its file open here is shown, to copy or download", s2);

  // ---- a file there beside a chat of this browser's, typed in while the host is away, and a sign-out in another tab
  await go(`${origin}/nothing-here`).catch(notYet);
  await again();
  await click(`#new`); await until(`!!document.querySelector(".new-menu")`, 3000);
  await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent)).click(), true)`);
  await until(`!/on lab box/.test(${who})`, 5000);
  await openAway("typed beside my own chat");
  const beside = /notes\.txt/.test(await ev(text("#artifacts")));
  await ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`);
  await until(`!document.querySelector("#threads .thost")`, 5000);
  await sleep(400);
  const pane1 = await ev(`(() => { const p = document.querySelector("#artifacts"); return p?.getClientRects().length ? p.innerText : ""; })()`);
  await click(".side-sec #new, #new"); await sleep(1500);
  // (but for its past versions, as a notebook's: they are nowhere else, and only that account sees them: test-agents-text-timetravel.mjs)
  const left1 = await ev(`(async () => { const all = [JSON.stringify({ ...sessionStorage }), JSON.stringify({ ...localStorage })]; for (const d of await indexedDB.databases()) { if (d.name === "sagebrush-history") continue; const db = await new Promise((r) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); if (!db) continue; for (const n of db.objectStoreNames) all.push(JSON.stringify(await new Promise((r) => { const q = db.transaction(n).objectStore(n).getAll(); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }))); db.close(); } return { words: all.some((x) => x?.includes("typed beside my own chat")), file: all.some((x) => x?.includes("machine:")) }; })()`);
  ok("HM-out-beside", beside && !/notes\.txt|typed beside/.test(pane1) && !left1.words && !left1.file, "a sign-out in another tab: a host's file beside this browser's own chat goes, with what was typed in it", { beside, pane1, left1 });

  // ---- signed out in another tab, and the same host paired again in this page: its chats are read afresh
  await again();
  await pick(A);
  await until(`/the first chat/.test(${log})`, 10000);
  const orphan = "abcdefghij234567";
  await ev(`(() => { const k = "sagebrush-agents-drafts-v1", d = JSON.parse(localStorage.getItem(k) ?? "{}"); d["${orphan}"] = "words of a chat in no list"; localStorage.setItem(k, JSON.stringify(d)); localStorage.removeItem("sb-hosts-v1"); new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"); return true; })()`);
  await until(`!document.querySelector("#threads .thost")`, 5000);
  await sleep(1300);
  ok("HM-out-orphan", !(orphan in (await drafts())), "a sign-out: the words of a host's chat that's in no list any more go too", await drafts());
  await ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); })`);
  await ev(`(location.hash = ${JSON.stringify("#" + H.transport.pairing().query)}, true)`);
  await pairUp();
  await pick(A);
  ok("HM-again", await seen(`/the first chat/.test(${log}) && document.querySelectorAll("#log .turn").length > 0`, 8000), "the same host paired again in the same page: its chat has its history", await ev(log));

  // ---- Forget in the classic UI: what the next UI kept goes too
  await type("words kept here"); await sleep(1500);
  const kept = `(async () => JSON.stringify({ lists: localStorage.getItem("sb-host-chat-lists-v1"), drafts: localStorage.getItem("sagebrush-agents-drafts-v1"), dbs: (await indexedDB.databases()).map((d) => d.name) }))()`;
  const k0 = JSON.parse(await ev(kept));
  await ev(`(localStorage.setItem("sb-ui", "classic"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`${origin}/agents/?speed=20&ui=classic`);
  await until(`!!document.querySelector("#sb-hosts-btn")`, 8000);
  await click("#sb-hosts-btn");
  await until(`!!document.querySelector("dialog.sb-hosts-dlg .sb-forget")`, 5000);
  // (text of two files typed in tabs closed since: asked here too, each file told apart, and nothing gone on Cancel)
  const asks = await ev(`(async () => { const ks = ["/a/report.txt", "/b/report.txt"].map((p) => "sb-host-file-kept:" + JSON.stringify([JSON.parse(localStorage.getItem("sb-hosts-v1"))[0].id, p, "closed"].map((x, i) => (i ? x : "machine:" + x)))); for (const k of ks) localStorage.setItem(k, JSON.stringify({ text: "x", base: null, at: Date.now() })); const f = window.confirm; let q = ""; window.confirm = (t) => { q = t; return false; }; document.querySelector("dialog.sb-hosts-dlg .sb-forget").click(); await new Promise((r) => setTimeout(r, 500)); window.confirm = f; const left = ks.filter((k) => localStorage.getItem(k)).length, hosts = JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length; for (const k of ks) localStorage.removeItem(k); return { q, left, hosts }; })()`);
  ok("HM-forget-list", /\/a\/report\.txt, \/b\/report\.txt isn't saved there yet/.test(asks.q) && asks.left === 2 && asks.hosts === 1, "Forget in the hosts' list: asked where text would go with it, and Cancel keeps both", asks);
  await click("dialog.sb-hosts-dlg .sb-forget");
  await until(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length === 0`, 15000);
  await sleep(800);
  const k1 = JSON.parse(await ev(kept));
  ok("HM-classic", k0.dbs.includes("sagebrush-host-chats-v1") && k0.lists?.includes(A) && k0.drafts?.includes("words kept here") && !k1.dbs.includes("sagebrush-host-chats-v1") && !k1.lists?.includes(A) && !k1.drafts?.includes("words kept here"), "Forget in the classic UI: the list, the words and the copies the next UI kept go", { k0: { ...k0, lists: k0.lists?.length }, k1 });
  // (copies still there when the next UI opens, their host forgotten: they go as it starts)
  const COPY = `new Promise((ok) => { const o = indexedDB.open("sagebrush-host-chats-v1", 1); o.onupgradeneeded = () => { for (const s of ["chats", "seen"]) o.result.createObjectStore(s, { keyPath: ["host", "chat"] }); }; o.onsuccess = () => { const t = o.result.transaction(["chats", "seen"], "readwrite"); t.objectStore("chats").put({ host: "gone", chat: "c", at: 1, last: 1, turnSeq: 0, json: "{}" }); t.objectStore("seen").put({ host: "gone", chat: "c", at: 1 }); t.oncomplete = () => { o.result.close(); ok(true); }; }; })`;
  await ev(COPY); const copyThere = JSON.parse(await ev(kept)).dbs.includes("sagebrush-host-chats-v1");
  await go(`${origin}/agents/?speed=20&ui=next`);
  let copyLeft = true; for (let i = 0; copyLeft && i < 50; i++) { await sleep(100); copyLeft = JSON.parse(await ev(kept)).dbs.includes("sagebrush-host-chats-v1"); }
  ok("HM-next-start", copyThere && !copyLeft, "copies of a forgotten host's chats still there as the next UI opens: gone", { copyThere, copyLeft });
  ok("HM-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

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
