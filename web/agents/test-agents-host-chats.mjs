// ci: web-hosts.1 order=56 runner=bun chrome
// A person's hosts under Agents, in the Agents page's next UI (page/host-agents.ts), in headless Chromium against the
// assembled host (host/src/main.ts) with stand-ins for its agents: no section with no host; paired from the host's link,
// without any switch, a section for it with a new chat open; that chat's first message shown at once and answered, the
// chat named by it in the list and in the address, and not among this browser's own chats; the caret kept in the box; a
// file attached saved on the host; the host's page; the chat's agent and model; ＋ New chat asks where; a chat in this
// browser and back; a reload shows the chat before the host answers; Stop; a chat renamed, pinned and deleted there; the
// host dead in the middle of a reply: the reply says so, and Retry sends the message again; the
// host stopped: its chats still shown, a message then said not to have gone and kept in the box; started again; forgotten:
// its section gone. In the classic UI: none of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-chats.mjs
import "../own-home.mjs";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { plainBox } from "./plain-box.mjs";
import { AccountError } from "../../host/src/agents/accounts.ts";
import { placeOf } from "../../host/src/address.ts";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostchats-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-hcthome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_HOLD = join(home, "stub-hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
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
  let leaveAsked = 0, sees = null, answerMe = {}, holdJs = false;
  const heldJs = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Fetch.requestPaused" && /\/agents(-[0-9a-f]+)?\.js/.test(m.params.request.url)) { if (holdJs) heldJs.push(m.params.requestId); else cdp.send(JSON.stringify({ id: ++n, method: "Fetch.continueRequest", params: { requestId: m.params.requestId } })); }
    else if (m.method === "Fetch.requestPaused") cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "cache-control", value: "no-store" }], body: Buffer.from(JSON.stringify(answerMe)).toString("base64") } }));
    // (the page's "leave this page?" on a reload: counted, and accepted)
    else if (m.method === "Page.javascriptDialogOpening") { if (m.params.type === "beforeunload") leaveAsked++; cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
    else if (sees && !m.id) sees(m);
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
  // (what a screen reader is told)
  const told = `(document.querySelector("#said[role=log]")?.lastChild?.textContent ?? "")`;
  // (…each line as it comes, from here on)
  const listen = () => ev(`(window.__told = [], window.__ear?.disconnect(), window.__ear = new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (m.target.id === "said") window.__told.push(n.textContent); }), window.__ear.observe(document.body, { subtree: true, childList: true }), true)`);
  const heard = () => ev(`JSON.stringify(window.__told)`);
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

  // ---- no host: nothing of it
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "0"), true)`);
  exceptions = [];
  await go(`${origin}/agents/?speed=20&home`);
  ok("HC-none", !(await ev(`!!document.querySelector("#threads .thost, #sb-hosts-btn")`)), "no host paired: no section in the list, no way in");

  // ---- paired from the host's link, with no switch set
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await click("dialog[open] .sb-yes");
  ok("HC-section", await seen(`/On lab box/.test(${side}) && !!document.querySelector("#threads .thost .conn.on")`, 15000), "paired: a section for the host, connected", await ev(side));
  ok("HC-here", await ev(`/In this browser/.test(${side})`), "…and one for this browser's own chats", await ev(side));
  ok("HC-new", await seen(`/^New chat\\s+on lab box$/.test(${who}) && /^Message Claude Code on lab box…/.test(document.querySelector("#editor [data-placeholder]")?.dataset.placeholder ?? document.querySelector("#editor textarea")?.placeholder ?? "")`), "…and on to a new chat there", await ev(who));
  ok("HC-plus", await seen(`document.getElementById("sb-hosts-btn")?.textContent === "Connect a computer"`), "…and Connect a computer by the Files heading");

  // ---- its first message
  await say("hello host");
  ok("HC-at-once", await seen(`/hello host/.test(${log})`, 600), "the first message is shown at once", await ev(log));
  ok("HC-caret", await ev(`!!document.activeElement?.closest("#editor")`), "the caret stays in the box");
  ok("HC-answer", await seen(`${turns(1)} && document.querySelector("#log .turn").innerText.replace(/\\s+/g, " ").includes("hello host")`, 20000), "the agent on the host answers", await ev(log));
  ok("HC-told", await seen(`${told} === "Claude Code answered."`, 3000), "…and a screen reader is told so", await ev(told));
  ok("HC-place", await ev(`/on lab box/.test(document.querySelector("#log .turn").innerText)`), "the turn says where it ran", await ev(log));
  const id = new URLSearchParams(await ev("location.search")).get("chat");
  ok("HC-address", /^[a-z2-7]{16}$/.test(id ?? ""), "the address names it by the host's id", await ev("location.href"));
  ok("HC-title", await seen(`/On lab box[^]*hello host[^]*In this browser/.test(${side})`), "the list has it under its host, by its first message", await ev(side));
  ok("HC-title-host", H.chats.get(id).meta.title === "" && H.chats.titleOf(id) === "hello host", "…which its host calls it by: no title was given", [H.chats.get(id).meta.title, H.chats.titleOf(id)]);
  await ev(`window.__sbChatStore?.flush()`);
  ok("HC-not-here", (await ev(`(async () => (await window.__sbChatStore.read()).threads.every((t) => t.id !== ${JSON.stringify(id)}))()`)) === true, "it isn't among this browser's own chats");

  // ---- a file attached: saved on the host
  await ev(`(() => { const d = new DataTransfer(); d.items.add(new File(["a,b\\n1,2\\n"], "data.csv", { type: "text/csv" })); document.querySelector(".composer").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: d })); return true; })()`);
  ok("HC-attach", (await seen(`/Attachments\\/data.csv/.test(${text("#editor")})`, 8000)) && [home, join(home, "work")].some((d) => existsSync(join(d, "Attachments", "data.csv")) && readFileSync(join(d, "Attachments", "data.csv"), "utf8") === "a,b\n1,2\n"), "a file attached is saved on the host, its path in the message", await ev(text("#editor")));
  await box(); await enter();
  ok("HC-second", await seen(turns(2), 15000), "…and sent", await ev(log));
  const chip = `[...document.querySelectorAll("#log .user .sb-chip")].at(-1)`;
  ok("HC-attached", await seen(`/^lab-box:~?\\/(.*\\/)?Attachments\\/data\\.csv$/.test(${chip}?.dataset.addr ?? "")`), "the attached file is a chip in the message, by its host's address", await ev(`[...document.querySelectorAll("#log .user")].at(-1)?.innerHTML`));
  await ev(`(${chip}.click(), true)`);
  ok("HC-attached-opens", await seen(`/lab box/.test(document.querySelector("#artifacts .file-path")?.textContent ?? "") && /data\\.csv/.test(document.querySelector("#artifacts")?.textContent ?? "")`, 10000), "…and a click opens it beside the chat", await ev(text("body")));

  // ---- the host's page; the chat's agent and model
  await click("#threads .thost .thost-name");
  ok("HC-page", await seen(`/connected/.test(${text("dialog.host-page-dlg[open]")}) && document.querySelector("dialog.host-page-dlg[open] dl").textContent.includes(${JSON.stringify(ID)})`), "the host's name opens its page: its state and id", await ev(text("dialog.host-page-dlg")));
  await ev(`(document.querySelector("dialog.host-page-dlg").close(), true)`);
  await click("#who");
  ok("HC-choice", await seen(`document.querySelectorAll("dialog.host-chat-dlg[open] select").length >= 2`), "the header opens the chat's agent and model", await ev(text("dialog.host-chat-dlg")));
  await ev(`(() => { const s = document.querySelectorAll("dialog.host-chat-dlg select")[1]; s.selectedIndex = s.options.length - 1; window.__picked = s.options[s.selectedIndex].text; s.dispatchEvent(new Event("change")); return true; })()`);
  await click("dialog.host-chat-dlg .primary");
  ok("HC-model", await seen(`!document.querySelector("dialog.host-chat-dlg") && (document.querySelector("#agent-opts")?.innerText ?? "").includes(window.__picked) && !${who}.includes(window.__picked)`), "…a model chosen is the chat's, said in the message box and not in the header", { who: await ev(who), line: await ev(text("#agent-opts")), picked: await ev("window.__picked") });

  // ---- ＋ New chat asks where; a chat in this browser, and back
  await click("#new");
  ok("HC-menu", await seen(`/On lab box[^]*In this browser[^]*Add a computer/.test(${text(".new-menu")})`), "＋ New chat asks where", await ev(text(".new-menu")));
  await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent)).click(), true)`);
  ok("HC-browser", await seen(`!/lab box/.test(${who}) && !/hello host/.test(${log})`), "a chat in this browser is its own", await ev(who));
  const whoHost = `[...document.querySelectorAll("#who-info .who-host")].map((b) => b.textContent).join()`;
  await click("#who");
  ok("HC-choose", await ev(`${whoHost} === "New chat on lab box,Add a computer…" && !/Add a computer to use/.test(document.querySelector("#who-info").innerText)`), "…whose header offers a new chat on the host there is, before another host", await ev(text("#who-info")));
  await ev(`(document.querySelector("#who-info .who-host").click(), true)`);
  ok("HC-choose-new", await seen(`/lab box/.test(${who}) && document.querySelector("#who-info").hidden`), "…and it's made there", await ev(who));
  await click(`#threads .thread[data-thread="${id}"]`);
  ok("HC-back", await seen(`/hello host/.test(${log}) && /on lab box/.test(${who})`, 3000), "back to the host's chat, as it was", await ev(log));

  // ---- a new chat's first message refused by the host: it names nothing; the one taken does
  {
    const tab = `document.title`, fresh = async () => { await click("#new"); await until(`!!document.querySelector(".new-menu")`, 3000); await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /lab box/.test(b.textContent)).click(), true)`); await until(`${tab} === "New chat · Sagebrush"`, 5000); };
    await fresh();
    let refused = 0; H.chats.start = () => { refused++; throw new AccountError("its account is being signed out"); };
    await say("Rejected words");
    ok("HC-refused-title", await seen(`/Rejected words/.test(${log}) && ${tab} === "New chat · Sagebrush" && !/Rejected words/.test(${side})`, 8000) && refused === 1 && !H.chats.list().some((c) => /Rejected/.test(c.title)), "refused: shown as not sent, and the chat isn't called by it, here or on the host", [refused, await ev(tab), await ev(side), H.chats.list().map((c) => c.title)]);
    delete H.chats.start; await say("Accepted words");
    ok("HC-taken-title", await seen(`${tab} === "Accepted words · Sagebrush" && /Accepted words/.test(${side})`, 8000) && H.chats.list().some((c) => c.title === "Accepted words"), "…it's called by the first one taken", [await ev(tab), await ev(side), H.chats.list().map((c) => c.title)]);
    // (a host from before they named them, which told the whole list at once at each change: the page gives it the title once
    //  the message is taken)
    const list0 = H.chats.list; H.chats.list = function () { return list0.call(this).map((c) => ({ ...c, title: this.get(c.id).meta.title })); };
    const tell0 = H.chats.o.onList; H.chats.o.onList = () => H.transport.notify("chat.list", { chats: H.chats.list() });
    await fresh(); await say("Words for an older host");
    const given = async () => { for (let i = 0; i < 50 && !H.chats.list().some((c) => c.title === "Words for an older host"); i++) await sleep(100); return H.chats.list().map((c) => c.title); };
    ok("HC-older-title", (await given()).includes("Words for an older host") && await seen(`/Words for an older host/.test(${side})`, 3000), "an older host is given the title by the page", [await given(), await ev(side)]);
    H.chats.list = list0; H.chats.o.onList = tell0;
    await click(`#threads .thread[data-thread="${id}"]`); await until(`/hello host/.test(${log})`, 5000);
    for (const c of H.chats.list()) if (c.id !== id) H.chats.remove(c.id);
    await until(`!/Accepted words|older host/.test(${side})`, 5000);
  }

  // ---- a reload: shown from this browser's copy, then live
  await sleep(1500);
  await go(`${origin}/agents/?speed=20&chat=${id}`);
  ok("HC-reload", await seen(`/hello host/.test(${log}) && /on lab box/.test(${who})`, 5000), "a reload on it: the chat is there", { log: await ev(log), who: await ev(who) });
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  // (this browser's files take long to open: they are held till the row lets them)
  const SLOW = `{ const open = IDBFactory.prototype.open; window.__files = { held: 0, go: null }; IDBFactory.prototype.open = function (name, ...a) { const r = open.call(this, name, ...a); if (name === "sagebrush-workspace" && !window.__files.done) r.addEventListener("success", (e) => { if (window.__files.done) return; e.stopImmediatePropagation(); window.__files.held++; const was = window.__files.go; window.__files.go = () => { window.__files.done = true; was?.(); r.dispatchEvent(new Event("success")); }; }); return r; }; }`;
  // ---- the header's name pressed once, with the mouse, as the page starts: its settings come
  {
    const DLG = `!!document.querySelector("dialog.host-chat-dlg[open]")`, shut = () => ev(`(document.querySelector("dialog.host-chat-dlg")?.close(), true)`);
    const press = async (q) => { const [x, y] = await ev(`(() => { const r = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return [r.x + Math.min(40, r.width / 2), r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
    const slow = await send("Page.addScriptToEvaluateOnNewDocument", { source: SLOW });
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&n=early&chat=${id}` });
    const drawn = await seen(`window.__files?.held > 0 && /on lab box/.test(${who}) && !!document.querySelector('#threads .thread.on[data-thread="${id}"]')`, 15000);
    await press("#who");
    const came = await seen(DLG, 3000), held = await ev(`!window.__files.done`);
    ok("HC-early", drawn && held && came, "pressed while this browser's files are still being opened: its settings come", [drawn, held, came, await ev(who)]);
    await shut();
    await ev(`(window.__files.go?.(), true)`);
    await until(`!document.body.classList.contains("first")`, 15000);
    await sleep(500);
    ok("HC-early-once", !(await ev(DLG)), "...once: not again when the page has started");
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: slow.identifier });
    // (before the page's script is there at all: kept, and done then)
    // (nor given by the service worker, which keeps that script)
    await send("Network.enable"); await send("Network.setBypassServiceWorker", { bypass: true }); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }] });
    holdJs = true;
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&n=earlier&chat=${id}` });
    const bare = await seen(`!!window.__sbFirst && !window.__sbFirst.over && document.querySelector("#who")?.getBoundingClientRect().width > 0`, 15000);
    await press("#who");
    const none = !(await ev(DLG));
    holdJs = false;
    for (const requestId of heldJs.splice(0)) await send("Fetch.continueRequest", { requestId });
    ok("HC-earlier", bare && none && await seen(DLG, 15000), "pressed before the page's script is there: its settings come with it", [bare, none, await ev(who)]);
    await shut();
    await send("Fetch.disable");
    await send("Network.setCacheDisabled", { cacheDisabled: false }); await send("Network.setBypassServiceWorker", { bypass: false }); await send("Network.disable");
    await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  }
  // (while a turn runs, Enter steers it where its agent takes that: into that turn, not after it)
  const before0 = await ev(`document.querySelectorAll("#log .turn").length`);
  await say("slow to be steered");
  const steers = await seen(`document.querySelector("#send").textContent === "Steer"`, 5000);
  await say("this way");
  await seen(`${turns(before0 + 1)} && /this way/.test(${log})`, 15000);
  const steered = (H.chats.get(id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message" && e.params.text === "this way").map((e) => e.params);
  ok("HC-steer", steers && steered.length === 1 && steered[0].steer === true && await ev(turns(before0 + 1)), "sent while a turn runs: steered into that turn, as Send says, no turn of its own", { steers, steered, log: await ev(log) });
  await say("slow one");
  ok("HC-running", await seen(`!document.querySelector("#stop").hidden && !!document.querySelector('#threads .thread[data-thread="${id}"] .dot')`, 5000), "a turn runs: Stop is there, the list marks it", await ev(side));
  await click("#stop");
  ok("HC-stopped", await seen(`/You stopped this turn/.test(${log}) && !/Don't go on/.test(${log}) && document.querySelector("#stop").hidden`, 10000), "…Stop stops it, and the turn says that the person did", await ev(log));
  ok("HC-told-stopped", await seen(`${told} === "Claude Code stopped."`, 3000), "…and a screen reader is told so", await ev(told));

  // ---- renamed, pinned, deleted, there
  const more = async (label) => { await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').closest(".trow").querySelector(".thread-more").click(), true)`); await until(`!!document.querySelector(".tmenu")`, 3000); await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click(), true)`); };
  await more("Rename");
  await ev(`(() => { const i = document.querySelector("input.trename"); i.value = "Renamed there"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
  const onHost = () => H.chats.list().find((c) => c.id === id);
  ok("HC-renamed", (await seen(`/Renamed there/.test(${side})`)) && (await (async () => { for (let i = 0; i < 40 && onHost()?.title !== "Renamed there"; i++) await sleep(100); return onHost()?.title === "Renamed there"; })()), "renamed on the host too", onHost());
  ok("HC-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  const hint = `(document.querySelector("#editor [data-placeholder]")?.dataset.placeholder ?? document.querySelector("#editor textarea")?.placeholder ?? "")`;
  ok("HC-box-host", await seen(`${hint} === "Message @hello-host on lab box… Shift+Enter to send"`, 3000) && /on lab box$/.test(await ev(`document.querySelector("#who").title`)), "the box says which host its words go to", await ev(hint));

  // ---- where it was being read, after a reload: also when this browser kept nothing of the chat, and the host sends it
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 360, deviceScaleFactor: 1, mobile: false });
  await sleep(400); // (as long as the chat was at its end, it goes there as the window changes)
  await ev(`(document.querySelector("#log").dispatchEvent(new WheelEvent("wheel")), document.querySelector("#log").scrollTop = 200, true)`); await sleep(400); // (as the person's wheel moves it)
  const readAt = () => ev(`(() => { const l = document.querySelector("#log"), top = l.getBoundingClientRect().top, all = [...l.querySelectorAll(".user, .turn")], i = all.findIndex((e) => e.getBoundingClientRect().bottom > top); return [i, Math.round(all[i]?.getBoundingClientRect().top - top), l.scrollHeight - l.clientHeight - l.scrollTop > 80]; })()`), readWas = await readAt();
  const backAt = async () => { let r; for (let i = 0; i < 160; i++) { r = await readAt(); if (r[0] === readWas[0] && Math.abs(r[1] - readWas[1]) <= 3) { await sleep(700); r = await readAt(); return r[0] === readWas[0] && Math.abs(r[1] - readWas[1]) <= 3; } await sleep(50); } return r; };
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await go(await ev("location.href"));
  const first = await backAt();
  ok("HC-box-touch", await seen(`${hint} === "Message @hello-host on lab box…"`, 3000), "a touch screen omits the keyboard shortcut", await ev(hint));
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  ok("HC-read-place", readWas[2] && first === true, "loaded again: the chat is where it was being read", [readWas, first]);
  await ev(`(async () => { for (const d of await indexedDB.databases()) if (/host-chats/.test(d.name)) indexedDB.deleteDatabase(d.name); return true; })()`);
  await go(await ev("location.href"));
  const late = await backAt();
  ok("HC-read-place-late", late === true, "…also when its messages come from the host", [readWas, late]);
  const toEnd = `(() => { const l = document.querySelector("#log"); return Math.round(l.scrollHeight - l.clientHeight - l.scrollTop); })()`, entries = await ev(`document.querySelectorAll("#log .user, #log .turn").length`);
  await ev(`(document.querySelector("#log").scrollTop = 1e6, true)`); await sleep(400);
  await ev(`(async () => { for (const d of await indexedDB.databases()) if (/host-chats/.test(d.name)) indexedDB.deleteDatabase(d.name); return true; })()`);
  await go(await ev("location.href"));
  await until(`document.querySelectorAll("#log .user, #log .turn").length === ${entries}`); await sleep(700);
  ok("HC-read-end-late", (await ev(toEnd)) < 5 && (await ev(`document.querySelector("#log").scrollTop`)) > 200, "…and one left at its end is at its end", await ev(toEnd));
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- the host stopped, and started again
  const hostPort = H.transport.loopbackPort;
  // (the box, empty and written in, in a narrow chat: as tall as what it says, whatever changes that)
  const clipped = `(() => { const t = document.querySelector("#editor textarea"); return !t || t.scrollHeight > t.clientHeight + 1; })()`, wideBox = (w) => ev(`(document.querySelector("#editor").style.width = "${w}", true)`);
  await box(); await wideBox("240px"); await sleep(300);
  const cut = [await ev(clipped)];
  // (what the header's tooltip and the box say of the host, each moment it's looked at)
  await ev(`(() => { const said = window.__said = new Set(); window.__saying = setInterval(() => { const who = document.querySelector("#who"), w = who.querySelector(".conn.wait") ? "connecting" : /not connected/.test(who.textContent) ? "not connected" : "on", h = ${hint}; if (!h) return; said.add([w, /: connecting…$/.test(who.title) ? "connecting" : /: not connected$/.test(who.title) ? "not connected" : "on", h.includes("(connecting)") ? "connecting" : h.includes("(not connected)") ? "not connected" : "on"].join("|")); }, 10); return true; })()`);
  H.stop();
  ok("HC-off", await seen(`!document.querySelector("#threads .thost .conn.on") && /Renamed there/.test(${side}) && /hello host/.test(${log}) && /not connected/.test(${who})`, 15000), "the host stopped: its section and this chat stay, said as not connected", { side: await ev(side), who: await ev(who) });
  ok("HC-told-off", await seen(`${told}.endsWith("lab box: not connected.")`, 3000), "…and a screen reader is told so", await ev(told));
  ok("HC-box-off", await seen(`${hint} === "Message @hello-host on lab box (not connected)…"`, 5000), "…and that it isn't connected", await ev(hint));
  await sleep(100); cut.push(await ev(clipped));
  await wideBox("150px"); await sleep(300); cut.push(await ev(clipped));
  await wideBox("");
  ok("HC-box-fits", cut.every((x) => !x), "…all of it seen in a narrow chat, also when it changes or the chat gets narrower", cut);
  // (a try at a stopped host on this machine is refused in a millisecond, too soon for anyone to see "connecting…": here
  //  something takes the connection, and drops it a moment later)
  const mute = createServer((c) => { c.on("error", () => {}); setTimeout(() => c.destroy(), 700); });
  await new Promise((r, no) => mute.once("error", no).listen(hostPort, "127.0.0.1", r));
  await say("while away");
  ok("HC-kept", await seen(`/while away/.test(${text("#editor")}) && !/while away/.test(${log})`, 15000), "a message then: not shown as sent, its text kept in the box", { box: await ev(text("#editor")), log: await ev(log) });
  ok("HC-tried", await seen(`/not connected/.test(${who}) && !/connecting/.test(${who})`), "…the try over: not connected again, never left at connecting", await ev(who));
  const said = await ev(`(clearInterval(window.__saying), [...window.__said])`);
  ok("HC-box-says", said.some((x) => x.startsWith("connecting|")) && said.every((x) => new Set(x.split("|")).size === 1), "the header, its tooltip and the box say the same of the host, also while it's being reached", said);
  await new Promise((r) => mute.close(r));
  H = startHost({ ...hostOpts, port: hostPort });
  await box(); await enter();
  ok("HC-again", await seen(`${turns(5)} && /while away/.test(${log})`, 25000), "started again: the same text goes, once", await ev(log));
  ok("HC-once", (H.chats.get(id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message" && e.params.text === "while away").length === 1, "…and the host has it once");
  ok("HC-told-back", await seen(`/Claude Code answered\\.$/.test(${told})`, 3000), "…and a screen reader is told of the answer", await ev(told));
  await say("fail now");
  ok("HC-told-failed", await seen(`/stub failure/.test(${log}) && /Error: stub failure\\.$/.test(${told})`, 15000), "a turn that failed: the error, to a screen reader too", { told: await ev(told), log: await ev(log) });
  // (each turn, also one with another right behind it, and one that is over at once with the same words)
  {
  const idle = `document.querySelector("#stop").hidden && !/Working|Thinking…/.test(${log})`;
  const already = await ev(`document.querySelectorAll("#log .turn").length`);
  await listen();
  await say("slow fail");
  await until(`!document.querySelector("#stop").hidden`, 5000);
  await box(); await send("Input.insertText", { text: "slow next" }); await sleep(60);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 1 });
  await seen(turns(already + 2), 20000); await until(idle);
  ok("HC-told-both", (await heard()) === '["Error: stub failure.","Claude Code answered."]', "one that failed with a message waiting behind it: the error, then the next one's answer", { heard: await heard(), log: await ev(log) });
  await listen();
  // (drawn only once it's all in: no frame between)
  await ev(`(window.__raf = window.requestAnimationFrame, window.__held = [], window.requestAnimationFrame = (f) => { window.__held.push(f); return 1; }, true)`);
  await say("quick one"); await sleep(1500);
  await ev(`(window.requestAnimationFrame = window.__raf, window.__held.splice(0).forEach((f) => requestAnimationFrame(f)), true)`);
  await seen(turns(already + 3), 15000); await sleep(300);
  await say("quick two"); await seen(turns(already + 4), 15000); await sleep(300);
  ok("HC-told-each", (await heard()) === '["Claude Code answered.","Claude Code answered."]', "answered twice: said twice, also one that is over before it's drawn", await heard());
  // (nothing of it while Home is shown, or of what was meanwhile once the chat is back)
  await listen();
  await say("slow fail"); await until(`!document.querySelector("#stop").hidden`, 5000);
  await click("#brand"); await until(`document.body.classList.contains("file-main")`, 5000);
  await sleep(4000);
  await click(`#threads .thread[data-thread="${id}"]`);
  ok("HC-told-home", (await seen(turns(already + 5), 15000)) && (await sleep(500), await heard()) === "[]", "one that failed while Home is shown isn't said there, nor once its chat is back", { heard: await heard(), log: await ev(log) });
  // (its host gone while another chat is shown: said by the header as it's opened, not to a screen reader as news)
  await click("#new"); await until(`!!document.querySelector(".new-menu")`, 5000);
  await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent)).click(), true)`);
  await until(`!/lab box/.test(${who})`, 5000);
  await listen();
  H.stop();
  await until(`!document.querySelector("#threads .thost .conn.on")`, 15000);
  await click(`#threads .thread[data-thread="${id}"]`);
  await until(`/not connected/.test(${who})`, 10000); await sleep(500);
  const silent = await heard();
  H = startHost({ ...hostOpts, port: hostPort });
  ok("HC-told-opened", silent === "[]" && (await seen(`${told} === "lab box: connected again."`, 40000)), "its host went while another chat was shown: opening it says nothing; that it's back is said", { silent, now: await heard(), who: await ev(who) });

  // ---- an answer that comes while another chat is shown: its row is marked, also after a reload, till it's opened
  const other = async () => { await click("#new"); await until(`!!document.querySelector(".new-menu")`, 5000); await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent)).click(), true)`); await until(`!/lab box/.test(${who})`, 5000); }, mark = `document.querySelector('#threads .thread[data-thread="${id}"] .tnew')`, dot = `!!document.querySelector('#threads .thread[data-thread="${id}"] .dot')`;
  const shownTurns = await ev(`document.querySelectorAll("#log .turn").length`);
  await say("quick words"); await until(turns(shownTurns + 1), 15000); await sleep(300); await other(); await sleep(300);
  ok("HC-answer-seen", !(await ev(`!!${mark}`)), "an answer that was seen leaves no mark");
  await click(`#threads .thread[data-thread="${id}"]`); await until(turns(shownTurns + 1), 5000);
  await say("slow words"); await until(dot, 5000); await other();
  ok("HC-answer-new", await seen(`!!${mark}`, 15000) && !(await ev(dot)) && await ev(`getComputedStyle(${mark}.closest(".thread").querySelector(".tname")).fontWeight >= 600`), "answered while another chat was shown: marked", await ev(side));
  await go(`${origin}/agents/?speed=20&n=new1`); await other();
  ok("HC-answer-kept", await seen(`!!${mark}`, 15000), "a reload keeps the mark", await ev(side));
  await click(`#threads .thread[data-thread="${id}"]`);
  ok("HC-answer-opened", await seen(`!${mark} && ${turns(shownTurns + 2)}`, 8000), "opened: gone", await ev(side));
  // (the page gone while it works: the answer is news as the page is back)
  await say("slow words again"); await until(dot, 5000); await send("Page.navigate", { url: "about:blank" }); await sleep(5000);
  await go(`${origin}/agents/?speed=20&home&n=new2`);
  ok("HC-answer-away", await seen(`!!${mark}`, 15000), "answered while the page was closed: marked as it's back", [await ev(side), await ev(`localStorage.getItem("sb-host-answered-v1")`)]);
  await click(`#threads .thread[data-thread="${id}"]`); await until(turns(shownTurns + 3), 8000);
  ok("HC-answer-gone", await seen(`!${mark}`, 3000), "…and gone once it's opened");
  // (behind the board, or as another row is being renamed, it isn't seen either; one the person stopped has no news)
  const there = `#threads .thread[data-thread="${id}"]`, ran = async () => { for (let i = 0; i < 100 && !onHost()?.running; i++) await sleep(50); for (let i = 0; i < 200 && onHost()?.running; i++) await sleep(50); await sleep(400); };
  await other(); await say("one here"); await sleep(300); const here = await ev(`document.querySelector("#threads .thread.on").dataset.thread`); await click(there); await until(turns(shownTurns + 3), 8000);
  await say("slow behind the board"); await until(dot, 5000); await click("#side-board"); await until(`document.body.classList.contains("board-on")`, 5000); await ran();
  const behind = await seen(`!!${mark}`, 3000); await click(`#threads .thread[data-thread="${here}"]`); await until(`!document.body.classList.contains("board-on")`, 5000); await sleep(400);
  ok("HC-answer-board", behind && await ev(`!!${mark}`), "answered behind the board, then another chat opened: still marked", [behind, await ev(side)]);
  await click(there); await until(`!${mark}`, 5000);
  await say("slow behind the board again"); await until(dot, 5000); await click("#side-board"); await until(`document.body.classList.contains("board-on")`, 5000); await ran(); await until(`!!${mark}`, 3000); await click(there);
  ok("HC-answer-board-gone", await seen(`!document.body.classList.contains("board-on") && !${mark}`, 5000), "…and gone once the chat is in front again");
  await say("slow as one is renamed"); await until(dot, 5000); await other();
  await ev(`(document.querySelector('#threads .thread.on').closest(".trow").querySelector(".thread-more").click(), true)`); await until(`!!document.querySelector(".tmenu")`, 3000); await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === "Rename").click(), true)`); await until(`!!document.querySelector("input.trename")`, 3000);
  await ran(); await ev(`(document.querySelector("input.trename").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);
  ok("HC-answer-rename", await seen(`!document.querySelector("input.trename") && !!${mark}`, 5000), "answered while another row was being renamed: marked", await ev(side));
  // (one never opened in this browser, too)
  const never = H.chats.create("claude", "Never opened").id, its = (s) => `document.querySelector('#threads .thread[data-thread="${never}"]${s}')`;
  H.chats.send(never, { id: "n1", text: "slow words" }); await until(`!!${its(" .dot")}`, 5000); await until(`!!${its(" .tnew")}`, 15000);
  H.stop(); await until(`!document.querySelector("#threads .thost .conn.on")`, 15000); const off = await ev(`!!${mark}`); await go(`${origin}/agents/?speed=20&n=new3`);
  ok("HC-answer-offline", off && await seen(`!!${mark}`, 8000), "its host offline, and after a reload too: still marked", [off, await ev(side)]);
  await click(`#threads .thread[data-thread="${never}"]`); await until(`${its(".on")}`, 5000); await sleep(400); const blank = await ev(`!document.querySelector("#log .turn")`); await other(); await sleep(300);
  ok("HC-answer-blank", blank && await ev(`!!${its(" .tnew")}`), "opened with its host offline, and none of its messages here: still marked", [blank, await ev(side)]);
  H = startHost({ ...hostOpts, port: hostPort }); await until(`!!document.querySelector("#threads .thost .conn.on")`, 40000); await sleep(300);
  await click(`#threads .thread[data-thread="${never}"]`); ok("HC-answer-blank-gone", await seen(`!${its(" .tnew")} && ${turns(1)}`, 8000), "…and gone once it's shown");
  await click(there); H.chats.remove(never); await until(`!${its("")}`, 5000); await until(`!${mark} && ${turns(shownTurns + 6)}`, 8000);
  await say("slower and stopped"); await until(dot, 5000); await other(); H.chats.interrupt(id); await ran();
  ok("HC-answer-stopped", !(await ev(`!!${mark}`)) && !(await ev(dot)), "stopped by the person: no answer to see", await ev(side));
  await click(there); await say("slow fail words"); await until(dot, 5000); await other(); await ran();
  ok("HC-answer-failed", !(await ev(`!!${mark}`)) && (await ev(`(localStorage.getItem("sb-host-answered-v1") ?? "").includes(${JSON.stringify(id)})`)) === false, "failed: no answer either, nor kept as one for when its host is offline", [await ev(side), await ev(`localStorage.getItem("sb-host-answered-v1")`)]);
  }

  // ---- Claude and Codex offered in this tab too, Codex chosen last there: its version and menus stand under this
  //  browser's own chats, never under the host's, whose agent and model the header says; nor once its frame has started
  {
  const FRAME = `<!doctype html><script>addEventListener("message", (e) => { if (e.source === parent && e.data?.connect) { window.p = e.ports[0]; p.postMessage({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } }); p.postMessage({ catalog: { codex: [{ slug: "gpt-x", name: "GPT-X", efforts: ["low"], isDefault: true, defaultEffort: "low" }] } }); } }); parent.postMessage({ hello: { v: 1 } }, "*");</script>`;
  const linux = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(FRAME, { headers: { "content-type": "text/html", "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" } }) });
  try {
  const row = `(() => { const b = document.querySelector("#agent-opts"); return b.hidden ? "" : b.textContent; })()`, own = `(() => { const b = document.querySelector("#agent-opts"); return !b.hidden && !b.querySelector("select") && !!b.querySelector(".om-line"); })()`;
  await send("Page.setBypassCSP", { enabled: true });
  await ev(`(localStorage.setItem("lp-linux-origin", "http://localhost:${linux.port}"), localStorage.setItem("lp-agent", "codex"), true)`);
  await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
  await until(`/Claude Code[^]*on lab box$/.test(document.querySelector("#who").title) && !!document.querySelector("#lp-term-btn")`, 15000);
  ok("HC-menus-none", (await ev(own)) && !/Codex 0/.test(await ev(row)), "a host's chat: its own line, no menus of the agent last chosen in this tab", await ev(row));
  await click("#new"); await until(`!!document.querySelector(".new-menu")`, 5000);
  await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent)).click(), true)`);
  ok("HC-menus-here", await seen(`/^Codex 0\\.177\\.4/.test(${row})`, 5000), "…under one in this browser they are there", await ev(row));
  await click(`#threads .thread[data-thread="${id}"]`);
  await until(`/on lab box/.test(${who})`, 5000);
  const back = await ev(own);
  await ev(`(localStorage.removeItem("lp-codex-models"), document.querySelector("#lp-term-btn").click(), true)`);
  await until(`/GPT-X/.test(localStorage.getItem("lp-codex-models") ?? "")`, 15000);
  ok("HC-menus-back", back && (await ev(own)) && !/Codex 0/.test(await ev(row)), "back to the host's: gone, also once the tab's agent has started and said its models", { back, now: await ev(row) });
  } finally { await ev(`(localStorage.removeItem("lp-linux-origin"), localStorage.removeItem("lp-agent"), true)`).catch(notYet); await send("Page.setBypassCSP", { enabled: false }); linux.stop(true); }
  }

  // ---- the host dead in the middle of a reply (its log as it was then, as kill -9 or a power cut leaves it), and back
  const last = `[...document.querySelectorAll("#log .turn")].at(-1)`, retry = `${last}?.querySelector("button[data-retry]")`, CUT = "Sagebrush stopped while this ran, so the reply was cut off.";
  // (first, the page loaded again while a turn runs that says nothing: it's at work still. Seen from the page's first moment on)
  { const words = "do:gate-quiet quiet work", told = () => existsSync(join(home, "stub.log.told")) && readFileSync(join(home, "stub.log.told"), "utf8").includes(words);
    await say(words); await until(`!document.querySelector("#stop").hidden && /Working/.test(${last}.innerText)`); for (let i = 0; i < 400 && !told(); i++) await sleep(50); await sleep(1500);
    const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__cut = 0; new MutationObserver(() => { if (document.querySelector("#log")?.innerText.includes(${JSON.stringify(CUT)})) window.__cut++; }).observe(document, { childList: true, subtree: true, characterData: true });` });
    await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`); await until(`!!document.querySelector("#threads .thost .conn.on") && !!${last}`, 25000);
    const works = await seen(`!document.querySelector("#stop").hidden && /Working/.test(${last}.innerText)`, 5000); await sleep(500);
    ok("HC-quiet", works && await ev("window.__cut === 0"), "the page loaded again while a quiet turn runs: it's at work, and never said to be cut off", [await ev("window.__cut"), await ev(`${last}.innerText`)]);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); writeFileSync(join(home, "gate-quiet"), "");
    ok("HC-quiet-ends", await seen(`document.querySelector("#stop").hidden && /quiet work/.test(${last}.innerText)`, 15000), "…and its answer comes", await ev(`${last}.innerText`)); }
  const upTo = await ev(`document.querySelectorAll("#log .turn").length`);
  // (held before its first word, till the host has stopped, however slow the machine; and stopped once the agent has the message)
  const words = "do:gate-cut cut off", got = () => existsSync(join(home, "stub.log.told")) && readFileSync(join(home, "stub.log.told"), "utf8").includes(words);
  await say(words);
  await until(`!document.querySelector("#stop").hidden && /Working/.test(${last}.innerText)`);
  for (let i = 0; i < 400 && !got(); i++) await sleep(50);
  await sleep(200);
  const folder = H.chats.get(id).dir, then = join(home, "as-it-was");
  cpSync(folder, then, { recursive: true });
  H.stop(); writeFileSync(join(home, "gate-cut"), "");
  rmSync(folder, { recursive: true }); cpSync(then, folder, { recursive: true });
  await until(`!document.querySelector("#threads .thost .conn.on")`);
  H = startHost({ ...hostOpts, port: hostPort });
  await click("#threads .thost .thost-name"); // (reached at once, not when it's next tried)
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 25000);
  await ev(`(document.querySelector("dialog.host-page-dlg")?.close(), true)`);
  ok("HC-cut", await seen(`${last}.innerText.includes(${JSON.stringify(CUT)}) && !/Error|Working|Interrupted/.test(${last}.innerText) && ${retry}?.textContent === "Retry" && !!${last}.querySelector("[data-dont]") && ${turns(upTo + 1)}`), "the host died in the middle of a reply: the reply says it was cut off, never at work, with Retry and Don't go on", await ev(`${last}.innerText`));
  await box(); await send("Input.insertText", { text: "still typing" });
  const [x, y] = await ev(`(() => { const b = ${retry}; b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount });
  ok("HC-retry", await seen(`${turns(upTo + 2)} && /gate-cut cut off/.test(${last}.innerText) && !document.querySelector("#log button[data-retry]")`, 15000) && (H.chats.get(id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message" && e.params.text === words).length === 2, "Retry sends that message again, once for a double press, and it's answered", await ev(log));
  ok("HC-retry-box", await ev(`/still typing/.test(${text("#editor")})`), "…what's being written stays in the box", await ev(text("#editor")));
  await box(); await send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 }); await send("Input.insertText", { text: "" });

  // ---- it stops in the middle of a reply
  const ending = `([...document.querySelectorAll("#log .turn")].at(-1)?.innerText ?? "")`;
  await say("slow stopped");
  const ran = await until(`!document.querySelector("#stop").hidden && /Working/.test(${ending})`);
  H.stop();
  ok("HC-stopped-said", ran && await seen(`/lab box stopped while this ran\\./.test(${ending}) && !/Working/.test(${ending}) && document.querySelector("#stop").hidden`, 5000), "the host stopped in the middle of a reply: said there, and nothing left to stop", [ran, await ev(ending), await ev(`document.querySelector("#stop").hidden`), await ev(log)]);
  H = startHost({ ...hostOpts, port: hostPort });
  await click("#threads .thost .thost-name"); // (reached at once, not when it's next tried)
  ok("HC-stopped-back", await seen(`!!document.querySelector("#threads .thost .conn.on") && !/lab box stopped while this ran/.test(${ending})`, 25000), "…started again: that's no longer said", await ev(ending));
  await ev(`(document.querySelector("dialog.host-page-dlg")?.close(), true)`);

  // ---- the classic UI: none of it, with the host still paired
  await go(`${origin}/agents/?speed=20&ui=classic`);
  await sleep(500);
  ok("HC-classic", (await ev(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length`)) === 1 && !(await ev(`!!document.querySelector("#threads .thost") || /Renamed there/.test(${side})`)), "the classic UI: no host section or chats", await ev(side));

  // ---- deleted there; then the host forgotten: its section gone
  await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  // (a link to a chat this browser hasn't heard of, the host connected but slow to send its list: waited for, and no word
  //  that the host isn't connected; it's held here for 11 s from the moment it's connected)
  await ev(`(["sb-host-chat-lists-v1"].forEach((k) => localStorage.removeItem(k)), true)`);
  const slow = (await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const W = WebSocket; let from = 0; const held = []; window.WebSocket = class extends W { constructor(...a) { super(...a); this.addEventListener("message", (e) => {
    if (e.late) return; if (!from && document.querySelector("#threads .thost .conn.on")) { from = Date.now(); setTimeout(() => { for (const [w, x] of held.splice(0)) w.dispatchEvent(x); }, 11000); }
    if (!from || Date.now() - from >= 11000) return; e.stopImmediatePropagation(); held.push([this, Object.assign(new MessageEvent("message", { data: e.data }), { late: true })]); }); } }; })()` })).identifier;
  await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
  const toasted = `(document.querySelector("#toast").hidden ? "" : document.querySelector("#toast").textContent)`, toasts = [];
  for (let i = 0; i < 60 && !(await ev(`/hello host/.test(${log})`)); i++) { toasts.push(await ev(toasted)); await sleep(250); }
  ok("HC-link-slow", toasts.length > 30 && !toasts.some((x) => /isn't/.test(x)) && await seen(`/hello host/.test(${log}) && !/isn't here/.test(${toasted})`, 8000), "a link to a chat of a host that is slow to say what it has: waited for, and shown", { n: toasts.length, toasts: [...new Set(toasts)], log: await ev(log) });
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: slow });
  await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  // (another chat there, deleted while it's shown: on to the one beside it; then the last: a new one there)
  const place = `document.querySelector("#threads .thread.on")?.dataset.thread`, sure = `([...document.querySelectorAll("dialog[open] button")].find((b) => /^Delete/.test(b.textContent.trim()))?.click(), true)`;
  await click("#threads .thost .tnew-host");
  await until(`${place} !== ${JSON.stringify(id)}`);
  await say("a second chat");
  await until(turns(1), 20000);
  // (a chat is deleted once its agent is done. Its host says that in two: the turn's end in the chat, then the list, whose
  //  row shows it at work till then, and which is what Delete goes by)
  const atRest = async (c) => { for (let i = 0; i < 400 && H.chats.isRunning(c); i++) await sleep(50); await until(`((r) => !!r && !r.querySelector(".dot"))(document.querySelector('#threads .thread[data-thread="${c}"]'))`); };
  // (what the page says, for a row that's red: the notices since here, each gone again after some seconds; the chats in the list)
  await ev(`(() => { const t = document.querySelector("#toast"), said = window.__notices = []; new MutationObserver(() => { if (!t.hidden && t.textContent && said.at(-1) !== t.textContent) said.push(t.textContent); }).observe(t, { attributes: true, childList: true, characterData: true, subtree: true }); return true; })()`);
  const saidNow = async () => ({ place: await ev(place), who: await ev(who), notices: await ev("window.__notices"), asked: await ev(`[...document.querySelectorAll("dialog[open]")].map((d) => d.innerText.replace(/\\s+/g, " "))`), list: await ev(`[...document.querySelectorAll("#threads .thread[data-thread]")].map((x) => x.dataset.thread + ": " + x.innerText.replace(/\\s+/g, " ") + (x.querySelector(".dot") ? " (works)" : ""))`), there: H.chats.list().map((c) => `${c.id}: ${c.title}${H.chats.isRunning(c.id) ? " (works)" : ""}`) });
  const second = await ev(place), rowOf = `document.querySelector('#threads .thread[data-thread="${second}"]')`;
  await atRest(second);
  await ev(`(${rowOf}.closest(".trow").querySelector(".thread-more").click(), true)`);
  await until(`!!document.querySelector(".tmenu")`);
  await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`);
  await sleep(300); await ev(sure);
  ok("HC-deleted-next", (await seen(`!${rowOf} && ${place} === ${JSON.stringify(id)} && /hello host/.test(${log}) && /on lab box/.test(${who})`, 8000)), "a chat deleted while it's shown: the host's chat beside it is shown, not one of another place", { deleted: second, ...await saidNow() });
  // (from Home: Home stays; the list changed elsewhere while it's being deleted: on to one that is there still; and
  //  another one deleted meanwhile changes nothing of that)
  const add = async (t) => { await click("#threads .thost .tnew-host"); await until(`!document.querySelector("#log .turn")`); await say(t); await until(turns(1), 20000); await sleep(300); return ev(place); };
  const drop = async (c) => { await atRest(c); await ev(`(document.querySelector('#threads .thread[data-thread="${c}"]').closest(".trow").querySelector(".thread-more").click(), true)`); await until(`!!document.querySelector(".tmenu")`); await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`); };
  const inList = (c) => `!!document.querySelector('#threads .thread[data-thread="${c}"]')`;
  const third = await add("a third chat");
  await click("#brand"); await until(`document.body.classList.contains("file-main")`);
  await drop(third);
  ok("HC-deleted-home", await seen(`!${inList(third)}`, 8000) && await ev(`document.body.classList.contains("file-main")`), "deleted while Home is shown: Home stays", { deleted: third, ...await saidNow() });
  await click(`#threads .thread[data-thread="${id}"]`); await until(`${place} === ${JSON.stringify(id)}`);
  const fourth = await add("a fourth chat"), fifth = await add("a fifth chat"), real = H.chats.remove;
  await ev(`(document.querySelector('#threads .thread[data-thread="${fifth}"]').click(), true)`); await until(`${place} === ${JSON.stringify(fifth)}`);
  // (as the host begins to delete the fifth, another client deletes the fourth, the one beside it)
  H.chats.remove = function (c) { H.chats.remove = real; real.call(this, fourth); return real.call(this, c); };
  await drop(fifth);
  ok("HC-deleted-beside-gone", await seen(`!${inList(fifth)} && !${inList(fourth)} && ${place} === ${JSON.stringify(id)}`, 8000), "the one beside it deleted elsewhere meanwhile: on to the next that is there", { deleted: [fourth, fifth], next: id, ...await saidNow() });
  const steps = await ev("history.length");
  await more("Delete");
  await sleep(300);
  await ev(sure);
  ok("HC-deleted-last", await seen(`/on lab box/.test(${who}) && ${place} !== ${JSON.stringify(id)} && !document.querySelector("#log .turn")`, 8000), "…the last one: a new chat on the same host", { deleted: id, ...await saidNow() });
  await sleep(500);
  ok("HC-deleted-step", (await ev("history.length")) <= steps + 1, "…one step for Back, with no other chat between", [steps, await ev("history.length")]);
  ok("HC-deleted", (await seen(`!/Renamed there/.test(${side})`, 8000)) && !onHost(), "deleted: gone from the list and from the host", { side: await ev(side), there: onHost() });
  // (a link to a chat that isn't here is never let go of without a word)
  await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
  ok("HC-link-gone", await seen(`/isn't on any computer this browser is paired with/.test(${toasted})`, 9000), "a link to the deleted chat: said that it isn't there", await ev(toasted));
  // (one this browser still lists, deleted from elsewhere while the page was away)
  await click("#threads .thost .tnew-host"); await say("short lived"); await until(turns(1), 20000); await sleep(500);
  const gone = await ev(`document.querySelector("#threads .thread.on").dataset.thread`), goneId = new URLSearchParams(await ev("location.search")).get("chat");
  await send("Page.navigate", { url: "about:blank" }); await sleep(300); H.chats.remove(goneId);
  await go(`${origin}/agents/?speed=20&ui=next&chat=${goneId}`);
  ok("HC-link-gone-there", await seen(`/isn't on its computer any more: it was deleted there/.test(${toasted})`, 9000), "a link to a chat deleted from elsewhere: said that it was", [gone, goneId, await ev(toasted)]);
  await go(`${origin}/agents/?speed=20&ui=next&chat=nosuch99`);
  ok("HC-link-none", await seen(`/isn't in this browser/.test(${toasted})`, 5000), "a link to a chat of another browser: said too", await ev(toasted));
  await click("#threads .thost .thost-name");
  await until(`!!document.querySelector("dialog.host-page-dlg[open]")`, 5000);
  await ev(`([...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => /^Forget/.test(b.textContent)).click(), true)`);
  await sleep(300);
  await ev(`([...document.querySelectorAll("dialog[open] button")].find((b) => /^Forget/.test(b.textContent.trim()))?.click(), true)`);
  ok("HC-forgotten", await seen(`!document.querySelector("#threads .thost") && JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length === 0`, 15000), "forgotten: its section is gone", await ev(side));
  await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
  ok("HC-link-unpaired", await seen(`/computer this browser isn't paired with/.test(${toasted})`, 9000), "a link to a chat on a host that isn't paired: said, with what to do", await ev(toasted));

  // ---- reached by the site's own relay (a self-hosted site's): only once the site says it serves it
  const own = `${origin.replace("http:", "ws:")}/relay`, dials = [];
  sees = (m) => { if (m.method === "Network.webSocketCreated") dials.push(m.params.url); };
  await send("Network.enable");
  await ev(`localStorage.setItem("sb-hosts-v1", JSON.stringify([{ id: ${JSON.stringify(ID)}, name: "by relay", key: ${JSON.stringify(new URLSearchParams(H.transport.pairing().query).get("key"))}, relay: ${JSON.stringify(own)}, paired: 1 }]))`);
  await go(`${origin}/agents/?speed=20&ui=next`);
  await sleep(1000);
  const before = dials.filter((u) => u.startsWith(own)).length;
  await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
  ok("HC-link-away", await seen(`/may be on a computer that isn't connected now: by relay/.test(${toasted})`, 14000), "…and with its host not connected: which one that is", await ev(toasted));
  // (…also when this browser's own files are slow to open, so the page is up only later)
  const lock = (await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const L = navigator.locks, was = L.request.bind(L), until = Date.now() + 12000; L.request = async (...a) => { const left = until - Date.now(); if (left > 0) await new Promise((r) => setTimeout(r, left)); return was(...a); }; })()` })).identifier;
  await go(`${origin}/agents/?speed=20&ui=next&chat=${id}`);
  ok("HC-link-late", await seen(`/may be on a computer that isn't connected now: by relay/.test(${toasted})`, 25000), "…said too when the page took longer to come up", await ev(toasted));
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: lock });
  answerMe = { relay: "self" };
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
  await go(`${origin}/agents/?speed=20&ui=next`);
  await (async () => { for (let i = 0; i < 100 && !dials.some((u) => u.startsWith(own)); i++) await sleep(100); })();
  ok("HC-own-relay", before === 0 && dials.some((u) => u.startsWith(`${own}/v1/connect?host=${ID}`)), "a host by the site's own relay: dialed there once the site says it serves it, not before", { before, dials });
  await send("Fetch.disable"); await send("Network.disable");

  // ---- a host whose agents work outside the folder it shares: a file they write there is never this browser's own file of
  //      that name; what came with it is shown, or where it is
  const away = mkdtempSync(join(tmpdir(), "sb-agents-hcaway-"));
  const H2 = startHost({ ...hostOpts, dir: join(home, ".second-host"), name: "far box", work: away, port: 0 });
  try {
    await ev(`(async () => { localStorage.removeItem("sb-hosts-v1"); await new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = r; }); return true; })()`);
    await go(`${origin}/agents/?speed=20&ui=next#${H2.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await click("dialog[open] .sb-yes");
    await until(`!!document.querySelector("#threads .thost .conn.on") && /on far box/.test(${who})`, 15000);
    const shown = `(document.querySelector("#artifacts")?.innerText ?? "")`;
    for (const [name, want, what] of [["note.txt", /written by the stub: note\.txt/, "a text file: what its host sent of it"], ["book.ipynb", /on far box, outside the files it shares/, "a notebook: where it is"]]) {
      await say(`tool ${name}`);
      await until(`[...document.querySelectorAll("#log .artifact-card")].some((c) => c.innerText.includes(${JSON.stringify(name)}))`, 15000);
      await ev(`([...document.querySelectorAll("#log .artifact-card")].findLast((c) => c.innerText.includes(${JSON.stringify(name)})).click(), true)`);
      ok(`HC-outside-${name.split(".")[1]}`, await seen(`${want}.test(${shown})`, 5000) && !(await ev(`!!document.querySelector("#artifacts .file-path")`)), `a file outside the host's shared folder: never opened as this browser's own, ${what}`, await ev(shown));
    }
  } finally { H2.stop(); rmSync(away, { recursive: true, force: true }); }

  // ---- a sign-out in another tab: the hosts' section, their chats shown, and this browser's copies of them go
  await ev(`(async () => { localStorage.removeItem("sb-hosts-v1"); await new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = r; }); return true; })()`);
  await go(`${origin}/agents/?speed=20&ui=next#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await click("dialog[open] .sb-yes");
  await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000);
  await say("private words");
  await until(turns(1), 20000);
  // (a file the agent wrote, open beside the chat, in a folder the Files list hasn't shown: written again, its new text)
  {
    const pane = `(document.querySelector("#artifacts")?.innerText ?? "")`, at = join(home, "work", "deep", "report.md");
    await say("tool deep/report.md");
    const first = await seen(`/written by the stub: deep.report\\.md/.test(${pane})`, 15000);
    writeFileSync(at, "Revised report 42\n");
    ok("HC-file-again", first && await seen(`/Revised report 42/.test(${pane})`, 6000), "a file the agent wrote, open beside its chat, written again with other text: the pane shows the new text, without a reload", { first, pane: await ev(pane) });
    await until(turns(2), 20000);
    // (on a phone: what the chat runs on is longer than its row; it's cut before the button's arrow. By the places and styles of
    //  the two, all read in one go: a header drawn anew meanwhile, or its look under the pointer, doesn't count)
    await ev(`(document.querySelector("#artifacts #close").click(), true)`);
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await until(`document.querySelector("#who")?.getClientRects().length && innerWidth === 390`, 5000);
    const arrow = await ev(`(() => {
      const w = document.querySelector("#who"), css = getComputedStyle, px = parseFloat, right = (e) => e.getBoundingClientRect().right, a = css(w, "::after");
      const at = document.createTreeWalker(w, NodeFilter.SHOW_TEXT); let t; while ((t = at.nextNode()) && !t.data.trim());
      const was = t.data; t.data = "A name longer than any phone's row is, however narrow its letters ";
      // (the arrow is a square turned by 45 degrees; the name is cut by the nearest box around it that cuts)
      const size = px(a.width) + (a.boxSizing === "border-box" ? 0 : px(a.borderRightWidth)), from = right(w) - px(css(w).borderRightWidth) - px(a.right) - size / 2 - size * Math.SQRT1_2;
      let e = t.parentElement; while (e !== w && css(e).overflowX === "visible") e = e.parentElement;
      const c = css(e), to = e === w ? right(w) - px(c.borderRightWidth) - px(c.paddingRight) : Math.max(...[...w.children].map(right));
      const got = { from, to, shown: a.content !== "none" && a.display !== "none", cut: e.scrollWidth > e.clientWidth && c.overflowX !== "visible" && c.textOverflow === "ellipsis" && c.whiteSpace === "nowrap" };
      t.data = was;
      return got;
    })()`);
    ok("HC-phone-arrow", arrow.shown && arrow.cut && arrow.to <= arrow.from, "on a phone, a long name in the header ends before the arrow, not under it", arrow);
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    // (a word longer than the bubble)
    await say("long".repeat(80));
    await until(turns(3), 20000);
    const wide = await ev(`(() => { const b = [...document.querySelectorAll("#log .user .bubble")].at(-1); return [b.scrollWidth, b.clientWidth]; })()`);
    ok("HC-long-word", wide[0] <= wide[1], "a word longer than the person's bubble breaks in it", wide);
    // (one file, one tab: opened from Files and then written by the agent, or the other way round; a whiteboard is one,
    //  whoever made it)
    const tabs = () => ev(`[...document.querySelectorAll("#artifacts .pane-head [data-tab]")].map((t) => t.textContent.trim() + (t.classList.contains("preview") ? " (preview)" : ""))`);
    const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === ${JSON.stringify(name)})`;
    writeFileSync(join(home, "work", "both.board.json"), "{}\n");
    for (const n of ["work"]) { await until(`!!${row(n)}`, 10000); if (!(await ev(`!!${row("both.board.json")}`))) await ev(`(${row(n)}.click(), true)`); }
    await until(`!!${row("both.board.json")}`, 10000);
    await ev(`(${row("both.board.json")}.click(), true)`);
    const opened = await seen(`[...document.querySelectorAll("#artifacts .pane-head [data-tab]")].some((t) => /both\\.board/.test(t.textContent) && t.classList.contains("preview"))`, 10000);
    await say("tool both.board.json");
    await until(turns(4), 20000);
    const one = async (name) => (await tabs()).filter((t) => t.includes(name)).length === 1;
    ok("HC-one-tab", opened && await seen(`[...document.querySelectorAll("#artifacts .pane-head [data-tab]")].some((t) => /both\\.board/.test(t.textContent) && !t.classList.contains("preview"))`, 5000) && await one("both.board.json"), "a whiteboard open from Files, then written by the agent: one tab, kept", { opened, tabs: await tabs() });
    ok("HC-one-tab-board", await seen(`!![...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)?.querySelector("iframe.board-frame")`, 5000), "…and a whiteboard still, not its text");
    await say("tool later.board.json");
    await until(turns(5), 20000);
    await until(`!!${row("later.board.json")}`, 10000);
    ok("HC-agents-board", await seen(`!![...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)?.querySelector("iframe.board-frame")`, 5000), "a whiteboard the agent made: shown as one", await tabs());
    await ev(`(${row("later.board.json")}.click(), true)`);
    await sleep(500);
    ok("HC-one-tab-agents-first", await one("later.board.json"), "…and its file opened from Files: the same tab", await tabs());
    // (what is open beside the chat is said to its agent with the message, by the path the agent reads it by; the
    //  stand-in's reply quotes all it was given)
    const real = realpathSync(home), last = `(document.querySelector("#log .turn:last-of-type") ?? [...document.querySelectorAll("#log .turn")].at(-1)).innerText`;
    await say("what is this file about");
    ok("HC-beside", await seen(`(${last}).includes(${JSON.stringify(`shown beside this chat: "${real}/work/later.board.json" (whiteboard); also open: `)}) && (${last}).includes(${JSON.stringify(`"${real}/work/both.board.json"`)})`, 20000), "its agent is told which file is shown beside the chat, and what else is open", await ev(last));
    ok("HC-beside-words", (await ev(`[...document.querySelectorAll("#log .user .bubble")].at(-1).innerText.trim()`)) === "what is this file about", "…and the person's message is as they wrote it");
    // (its agent opens a file for the person: shown, one that has a tab already too, and one whose tab was closed)
    const c = new URLSearchParams(await ev("location.search")).get("chat"), opens = (p) => H.tools.call(c, "open", { path: `${placeOf("lab box")}:~/${p}` }).then((r) => r.text);
    const on = (name) => `document.querySelector("#artifacts .pane-head .tab.on")?.textContent.includes(${JSON.stringify(name)}) === true`, closed = `!document.querySelector('#artifacts [data-close$="report.md"]')`;
    writeFileSync(join(home, "aside.txt"), "from the home folder\n");
    writeFileSync(process.env.STUB_HOLD, "stay with this");
    await say("stay with this");
    await until(`/Working|Thinking…/.test(${log})`, 15000);
    const before = await ev(on("later.board.json")), t1 = await opens("work/deep/report.md");
    ok("HC-open", before && await seen(`${on("report.md")} && /Revised report 42/.test(${pane})`, 10000), "its agent opens a file that has a tab behind another: it's shown", { before, t1, tabs: await tabs() });
    await opens("aside.txt");
    ok("HC-open-new", await seen(`${on("aside.txt")} && /from the home folder/.test(${pane})`, 10000), "…and one that wasn't there, of the host's home folder", await tabs());
    await ev(`(document.querySelector('#artifacts [data-close$="report.md"]').click(), true)`);
    await until(closed, 5000);
    await opens("work/deep/report.md");
    ok("HC-open-closed", await seen(`${on("report.md")} && /Revised report 42/.test(${pane})`, 10000), "…and one whose tab the person had closed", await tabs());
    await ev(`([...document.querySelectorAll("#artifacts .pane-head [data-tab]")].find((t) => t.textContent.includes("aside.txt")).click(), true)`);
    await until(on("aside.txt"), 5000);
    rmSync(process.env.STUB_HOLD);
    await until(`!/Working|Thinking…/.test(${log})`, 20000);
    ok("HC-open-stays", await ev(on("aside.txt")), "…and then what the person looks at stays", await tabs());
  }
  // ---- Clear context: asked first; then the agent starts afresh, what was said stays above a line
  {
    const c = new URLSearchParams(await ev("location.search")).get("chat"), session = () => H.chats.get(c).meta.session, was = session();
    const lines = `[...document.querySelectorAll("#log .marker")].filter((x) => /Context cleared/.test(x.innerText)).length`, asks = text(".cl-dlg");
    await say("/clear");
    ok("HC-clear-asks", await seen(`/Start this agent fresh/.test(${asks})`) && session() === was && !(await ev(`/\\/clear/.test(${log})`)), "/clear asks first, and isn't sent", await ev(asks));
    await click(".cl-dlg .cl-foot button:not(.primary)");
    ok("HC-clear-cancel", await seen(`!document.querySelector(".cl-dlg")`) && session() === was, "…Cancel: nothing changes");
    await ev(`(document.querySelector('#threads .thread[data-thread="${c}"]').closest(".trow").querySelector(".thread-more").click(), true)`);
    await until(`!!document.querySelector(".tmenu")`, 5000);
    await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Clear context…")?.click(), true)`);
    await until(`!!document.querySelector(".cl-dlg")`, 5000);
    await click(".cl-dlg .cl-clear-go");
    ok("HC-clear", await seen(`${lines} === 1 && /private words/.test(${log})`) && session() !== was, "the chat's menu, Clear context…: a line across the chat, what was said still above it, and a new session there", await ev(log));
    const k = await ev(`document.querySelectorAll("#log .turn").length`);
    await say("fresh question");
    ok("HC-clear-on", await seen(turns(k + 1), 15000) && H.chats.get(c).meta.started, "…and on with it");
    await go(await ev("location.href"));
    ok("HC-clear-kept", await seen(`${lines} === 1 && /private words/.test(${log})`, 15000), "…the line is there after a reload", await ev(log));
    await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  }
  // ---- the header's name pressed once as the page opens on a new chat: what it opens comes once, for the new chat
  {
    const c = new URLSearchParams(await ev("location.search")).get("chat");
    // (each thing the name can open, as it opens: a chat's settings, the choice of an agent, or the lines under the name)
    const OPENED = `document.addEventListener("DOMContentLoaded", () => { window.__opened = []; new MutationObserver((l) => { for (const m of l) { if (m.type === "attributes") { if (m.target.id === "who-info" && !m.target.hidden && m.oldValue !== null) window.__opened.push("lines"); } else for (const n of m.addedNodes) if (n.nodeType === 1 && (n.localName === "dialog" || n.matches(".lp-dlg"))) window.__opened.push(n.className); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"], attributeOldValue: true }); });`;
    const slow = await send("Page.addScriptToEvaluateOnNewDocument", { source: SLOW + OPENED });
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&new` });
    const drawn = await seen(`window.__files?.held > 0 && !window.__sbFirst.over && document.querySelector("#who").getBoundingClientRect().width > 0`, 15000);
    const [x, y] = await ev(`(() => { const r = document.querySelector("#who").getBoundingClientRect(); return [r.x + Math.min(20, r.width / 2), r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    const pressed = await ev(`window.__sbFirst.who`);
    await ev(`(window.__files.go?.(), true)`);
    await until(`!document.body.classList.contains("first")`, 15000);
    await seen(`window.__opened.length > 0`, 5000);
    await sleep(500);
    const got = await ev(`({ opened: window.__opened, there: !!document.querySelector("dialog[open], .lp-dlg") || !document.querySelector("#who-info").hidden, on: document.querySelector("#threads .thread.on")?.dataset.thread ?? null })`);
    ok("HC-early-new", drawn && pressed && got.opened.length === 1 && !/host-chat-dlg/.test(got.opened[0]) && got.there && !!got.on && got.on !== c, "pressed as the page opens on a new chat: it opens once, for the new chat", [drawn, pressed, got]);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: slow.identifier });
    await go(`${origin}/agents/?speed=20&chat=${c}`);
    await until(`/private words/.test(${log}) && !!document.querySelector("#threads .thost .conn.on")`, 15000);
  }
  const copies = `(async () => { const names = (await indexedDB.databases()).map((d) => d.name); if (!names.includes("sagebrush-host-chats-v1")) return 0; const db = await new Promise((r) => { const q = indexedDB.open("sagebrush-host-chats-v1"); q.onsuccess = () => r(q.result); }); const n = await new Promise((r) => { const q = db.transaction("chats").objectStore("chats").count(); q.onsuccess = () => r(q.result); }); db.close(); return n; })()`;
  await (async () => { for (let i = 0; i < 50 && !(await ev(copies)); i++) await sleep(100); })();
  const had = await ev(copies);
  // (the host's page open over it: it names the host)
  await ev(`(document.querySelector("#threads .thost .thost-name").click(), true)`);
  ok("HC-page-open", await seen(`!!document.querySelector("dialog.host-page-dlg[open]")`, 3000), "(the host's page, opened)", await ev(`document.querySelector("#threads .thost")?.outerHTML.slice(0, 400)`));
  // (…and ＋ New chat's menu, which names it too)
  await ev(`(document.querySelector("#new").click(), true)`);
  const menuHad = await seen(`/On lab box/.test(${text(".new-menu")})`, 3000);
  await ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`);
  ok("HC-signed-out", had > 0 && await seen(`!document.querySelector("#threads .thost") && !/private words/.test(${log}) && !/private words/.test(${side})`, 5000), "a sign-out in another tab: the host's section and its chat shown here go", { had, log: await ev(log), side: await ev(side) });
  ok("HC-menu-gone", menuHad && await seen(`!/lab box/.test(${text(".new-menu")}) && /In this browser/.test(${text(".new-menu")})`, 2000), "…its line in ＋ New chat's menu, open then; the others stay", await ev(text(".new-menu")));
  ok("HC-page-gone", await seen(`!document.querySelector("dialog.host-page-dlg")`, 2000), "…and the host's page, open then");
  await sleep(1500);
  ok("HC-copies-gone", (await ev(copies)) === 0 && (await ev(`localStorage.getItem("sb-host-chat-lists-v1") ?? "{}"`)) === "{}", "…and so do this browser's copies of its chats", { n: await ev(copies), lists: await ev(`localStorage.getItem("sb-host-chat-lists-v1")`) });
  ok("HC-errors-end", exceptions.length === 0, "no page exceptions to the end", exceptions.slice(0, 3));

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
