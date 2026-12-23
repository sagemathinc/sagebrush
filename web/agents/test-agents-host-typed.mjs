// ci: web-artifacts.1 order=27 runner=bun chrome
// What a person typed for a chat on one of their hosts is never lost, nor sent to another chat (page/host-agents.ts), in
// headless Chromium against the assembled host (host/src/main.ts) with stand-ins for its agents: a message that fails
// while another chat is shown; words typed while a new chat is being made, and a file being attached to it then; a new
// chat with words in its box, another chat opened, the page loaded again; the page left while a message is on its way;
// an answer lost on the way; the host forgotten in another tab with words in the box; this browser's last chat deleted
// while a host's is shown. Also: the agents' folder is not the home folder (an attachment's and an agent's file's place);
// a rename the host doesn't take; the keyboard's place in the list as it's drawn anew; what a Forget and a sign-out leave.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-typed.mjs
import { spawn } from "node:child_process";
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

  // (the page's messages to the host held back `__slow` ms, in order: what a slow line does)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const s = WebSocket.prototype.send; let last = 0; WebSocket.prototype.send = function (x) { const at = Math.max(last, Date.now() + (window.__slow ?? 0)); last = at; const ms = at - Date.now(); if (ms <= 0) s.call(this, x); else setTimeout(() => { if (this.readyState === 1) s.call(this, x); }, ms); }; })()` });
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
  ok("HT-create-back", /made once/.test(await ev(inBox)), "a new chat the host didn't answer for: its words back in the box", await ev(inBox));
  await box(); await enter();
  const C = await made();
  ok("HT-create-once", chatsThere() === n0 + 1 && said(C).join("|") === "made once", "…sent again: the one chat, its message once", { n0, now: chatsThere(), said: said(C) });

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
  await ev(`(localStorage.setItem("sb-side-order", JSON.stringify(["host:${ID}", "browser"])), localStorage.setItem("sb-side-folded", JSON.stringify({ browser: true, "host:${ID}": true })), localStorage.setItem("sb-home-tabs-v1", JSON.stringify({ tabs: [{ id: "h", kind: "code", title: "s", path: "/secret.txt", location: "machine:${ID}" }, { id: "m", kind: "code", title: "m", path: "/mine.txt" }], open: null })), true)`);
  await type("words for the host");
  await sleep(500);
  await ev(`(sessionStorage.setItem('sb-location-unsaved:["machine:${ID}","/x.txt"]', JSON.stringify({ text: "unsaved", base: null })), true)`);

  // ---- first, the host's record gone in another tab (Forget there), with words in the box: never another chat's
  await ev(`(localStorage.setItem("x-hosts", localStorage.getItem("sb-hosts-v1")), localStorage.removeItem("sb-hosts-v1"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("HT-forgotten-shown", await seen(`!document.querySelector("#threads .thost") && !/lab box/.test(${who})`, 5000), "the host forgotten in another tab: its chat isn't shown any more", await ev(who));
  ok("HT-forgotten-words", !/words for the host/.test(await ev(inBox)), "…nor its words in the box of the chat shown now", await ev(inBox));
  await sleep(300);
  await ev(`(new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`);
  await sleep(600);
  await ev(`window.__sbChatStore?.flush()`);
  const left = await ev(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }])`);
  const store = JSON.parse(left);
  delete store[0]["x-hosts"]; for (const k of Object.keys(store[0])) if (/chat-?s?(tore)?|index/i.test(k) && !/host/.test(k)) delete store[0][k];
  const traces = JSON.stringify(store);
  ok("HT-signed-out", !traces.includes(ID) && ![A, B, C, D, "not sent yet", "words for the host", "for B", "another tab's", "unsaved"].some((x) => traces.includes(x)) && traces.includes("mine.txt"), "a sign-out: nothing of the host's chats, words or files in this browser's records", { has: [ID, A, B, C, D, "not sent yet", "words for the host", "for B", "another tab's", "unsaved"].filter((x) => traces.includes(x)), keys: Object.keys(store[0]).filter((k) => [ID, A, B, C, D].some((x) => store[0][k].includes(x))), session: Object.keys(store[1]) });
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
