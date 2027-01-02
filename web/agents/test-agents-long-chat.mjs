// ci: web-artifacts.1 order=101 runner=bun chrome
// A long chat on a host, opened (page/host-past.ts, the next UI), in headless Chromium against the assembled host: what the
// page asks the host for, counted. By itself it reads the chat's end and one piece before it, however long the chat is:
// in the Chat view, in the list of turns, and with one turn open, which is short. What's before comes as the person goes
// up: with the wheel, a finger, the keys, the button over its start; and a turn that began before what's here is read to
// its beginning.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-long-chat.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { chatId, synthChat, workTurn } from "../../host/test/synth-chats.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-longchat-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const home = mkdtempSync(join(tmpdir(), "sb-agents-lchat-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };

const LONG = chatId(1), BIG = chatId(2), MID = chatId(3), FRESH = chatId(4), chatsDir = join(hostOpts.dir, "chats"), TURNS = 900, STEP = 12_000;
synthChat(chatsDir, { id: LONG, title: "Long one", turns: TURNS, step: STEP, at: Date.now() - TURNS * STEP, events: (i) => workTurn(i, { calls: 20, body: 1500 }) });
// (a little more than what's loaded for a find)
synthChat(chatsDir, { id: MID, title: "Middle one", turns: 320, step: STEP, at: Date.now() - 2 * 86_400_000, events: (i) => workTurn(i, { calls: 20, body: 1500 }) });
// (as many events, its tools' output short; opened by the last row alone: of a chat that was gone up in, this browser keeps
//  that much, and the little that's left is loaded for a find, without asking its host)
synthChat(chatsDir, { id: FRESH, title: "Fresh one", turns: 320, step: STEP, at: Date.now() - 3 * 86_400_000, events: (i) => workTurn(i, { calls: 20, body: 100 }) });
// (its last turn is longer than what's read of a chat's end, all of it in a few closed rows)
synthChat(chatsDir, { id: BIG, title: "Big turn", turns: 40, step: STEP, at: Date.now() - 86_400_000, events: (i) => workTurn(i, { calls: i === 40 ? 1500 : 20, body: 300 }).filter(([, p]) => !/_/.test(p.event?.message ?? "")) });
// (the host's calls; `noSearch`: it answers that it can't search one chat now)
const log2 = [];
let noSearch = false, refused = 0;
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { if (noSearch && name === "chat.search" && raw.conversation) { refused++; return { error: { code: -32001, message: "not now" } }; } const t0 = performance.now(), r = await call0.call(this, name, raw, ctx); if (name === "chat.events" && r.result) log2.push({ chat: raw.conversation, n: r.result.events.length, bytes: JSON.stringify(r.result).length, first: r.result.events[0]?.seq, last: r.result.last, ms: Math.round(performance.now() - t0) }); return r; };
let H = startHost({ ...hostOpts, port: 0 });

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map(), exceptions = [];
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
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && (!!window.__sbFind || /setup/.test(location.search))`);
    await sleep(300);
  };
  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const log = text("#log");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);
  const pick = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`, 10000); await click(`#threads .thread[data-thread="${id}"]`); await until(`document.querySelector('#threads .thread[data-thread="${id}"]')?.classList.contains("on")`, 5000); await sleep(80); };
  const key = async (key, code, vk, modifiers = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers }); };

  /** What was asked of a chat since `from`, once nothing more is (1.5 s). */
  const quiet = async (chat, from) => { for (let n = -1, since = Date.now(), t0 = since; Date.now() - since < 1500 && Date.now() - t0 < 30_000; await sleep(50)) if (log2.length !== n) { n = log2.length; since = Date.now(); } const l = log2.slice(from).filter((x) => x.chat === chat && x.n); return { asks: l.length, kB: Math.round(l.reduce((a, x) => a + x.bytes, 0) / 1000) }; };
  const few = (x) => x.asks <= 2 && x.kB < 700, part = () => ev(`window.__sbFind.part()?.from ?? 0`);
  const view = (name) => ev(`([...document.querySelectorAll(".rd-toggle button")].find((b) => b.textContent.includes(${JSON.stringify(name)})).click(), true)`);
  const openLast = () => ev(`([...document.querySelectorAll(".rl-row")].at(-1).click(), true)`);
  const at = (y) => ev(`(document.querySelector("#log").scrollTop = ${y}, true)`), middle = () => ev(`(() => { const r = document.querySelector("#log").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  const wheel = async (dy) => { const [x, y] = await middle(); await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: dy }); };
  await go(`${origin}/agents/?setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`${origin}/agents/#${H.transport.pairing().query}`);
  await until(`!!document.querySelector("dialog[open] .sb-yes")`); await click("dialog[open] .sb-yes");
  let f = log2.length, r;
  await pick(LONG); r = await quiet(LONG, f);
  ok("LC-open", r.asks >= 1 && r.asks <= 3 && r.kB < 700, "a long, busy chat opened: its end, and one piece", r);
  f = log2.length; await go(`${origin}/agents/?chat=${LONG}`); r = await quiet(LONG, f);
  ok("LC-again", few(r), "the page loaded again: no more than that", r);
  await view("Turns"); await until(`document.querySelectorAll(".rl-row").length > 0`);
  f = log2.length; await openLast(); r = await quiet(LONG, f);
  ok("LC-turn", few(r) && (await part()) > 0, "one turn opened in the Turns view, shorter than the window: nothing is read back for it", { ...r, from: await part() });
  f = log2.length; await go(`${origin}/agents/?chat=${LONG}`); await until(`document.querySelectorAll(".rl-row").length > 0`); await openLast(); r = await quiet(LONG, f);
  ok("LC-turn-again", few(r) && (await part()) > 0, "the page loaded again there, and a turn opened: as little", { ...r, from: await part() });
  await wheel(-300); r = await quiet(LONG, f);
  ok("LC-turn-wheel", few(r), "the wheel in it reads nothing either: the turn is all there", r);
  const typed = Date.now(); await ev(`(document.querySelector("#editor textarea, #editor [contenteditable], #editor .mb")?.focus(), true)`); await send("Input.insertText", { text: "quokka" });
  ok("LC-type", await seen(`/quokka/.test(document.querySelector("#editor").innerText + (document.querySelector("#editor textarea")?.value ?? ""))`, 3000), "and what one types is in the box at once", Date.now() - typed);

  // ---- and by every way up, what's before comes
  await view("Chat"); await sleep(400);
  for (const [name, up] of [
    ["wheel", async () => { await at(0); await wheel(-300); }],
    ["finger", async () => { await send("Emulation.setTouchEmulationEnabled", { enabled: true }); await at(0); const [x, y] = await middle(); await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); for (let k = 1; k < 6; k++) await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 30 * k }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await send("Emulation.setTouchEmulationEnabled", { enabled: false }); }],
    ["key", async () => { await ev(`(document.activeElement?.blur(), true)`); await at(0); await key("PageUp", "PageUp", 33); }],
    ["scrollbar", async () => { await at(4000); await sleep(200); await at(0); }],
  ]) {
    const from = await part(), tops = []; f = log2.length;
    // (what's here and not drawn yet is drawn first, above what's in view: then there's further to go up)
    do { await up(); r = await quiet(LONG, f); tops.push(await ev(`document.querySelector("#log").scrollTop`)); } while ((await part()) === from && tops.at(-1) > 1000 && tops.length < 6);
    ok(`LC-up-${name}`, (await part()) < from && r.asks <= 10, `going up (${name}): what's before comes, and it ends`, { ...r, from, now: await part(), tops });
  }

  // ---- a chat whose end is one long turn in a few closed rows
  f = log2.length; await pick(BIG); r = await quiet(BIG, f);
  const some = await part(), says = `(document.querySelector("#past-above:not([hidden]) button")?.textContent ?? "")`;
  ok("LC-big", r.asks <= 3 && some > 0, "one long turn, shorter than the window as it's drawn: its end, and one piece", { ...r, from: some });
  ok("LC-button", await ev(says) === "Load earlier messages" && await ev(`document.querySelector("#past-above button").getAttribute("aria-disabled") === "false"`), "…and a button over it says that there's more", await ev(says));
  await click("#past-above button"); await quiet(BIG, f);
  ok("LC-button-press", (await part()) < some, "…which brings it", { from: some, now: await part() });
  for (let k = 0; k < 12 && (await ev(says)) === "Load earlier messages"; k++) { await click("#past-above button"); await quiet(BIG, f); }
  ok("LC-start", (await part()) === 0 || (await ev(`document.querySelector("#log").scrollHeight > document.querySelector("#log").clientHeight`)), "…until there's enough to scroll", await part());
  // ---- a turn far back, opened by a link to it from one turn open in the Turns view: only what's around it
  await pick(LONG); await view("Turns"); await until(`document.querySelectorAll(".rl-row").length > 0`); await openLast(); await until(`document.body.classList.contains("reader-item")`);
  f = log2.length;
  void ev(`(() => { const a = document.createElement("span"); a.innerHTML = '<a class="msg-link" role="link" tabindex="0" data-message="message:${LONG}/t200">x</a>'; [...document.querySelectorAll("#log .msg")].find((m) => m.getClientRects().length).append(a); a.firstChild.click(); return true; })()`);
  const there = await seen(`[...document.querySelectorAll("#log .msg")].some((m) => m.getClientRects().length && /^Answer 200:/.test(m.textContent))`); r = await quiet(LONG, f);
  ok("LC-link", there && r.asks <= 6 && r.kB < 1500, "a turn far back opened by a link, from a turn open in the Turns view: it, and not the chat on both sides of it", { there, ...r });
  // ---- find in it: its host looks, and only what's around the match comes
  await go(`${origin}/agents/?chat=${LONG}`); await until(`!!document.querySelector(".rd-toggle [data-view=log]")?.getClientRects().length`); await view("Chat"); await until(`/Answer ${TURNS}:/.test(document.querySelector("#log").textContent)`); await quiet(LONG, log2.length);
  f = log2.length;
  await ev(`(document.activeElement?.blur(), true)`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "f", code: "KeyF", windowsVirtualKeyCode: 70, modifiers: 2 });
  await until(`!!document.querySelector(".sb-find input")?.getClientRects().length`, 5000);
  await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = "Answer 150:"; i.dispatchEvent(new Event("input")); return true; })()`);
  // (its host may still be reading the chat into its index: it's asked again till it has)
  const met = await seen(`window.__sbFind.state().current?.entry === "t150" && [...document.querySelectorAll("#log .msg")].some((m) => m.getClientRects().length && /^Answer 150:/.test(m.textContent))`, 60_000); r = await quiet(LONG, f);
  ok("LC-find", met && r.asks <= 6 && r.kB < 1500, "find in it, words far back: its host finds them, and the chat isn't loaded for it", { met, ...r, count: await ev(`document.querySelector(".sb-find-count").textContent`) });
  // ---- a find that stays open while the person goes up in the chat: what it found far back is still gone to
  const finds = async (chat, last, words) => {
    await go(`${origin}/agents/?chat=${chat}`); await until(`!!document.querySelector(".rd-toggle [data-view=log]")?.getClientRects().length`); await view("Chat"); await until(`/Answer ${last}:/.test(document.querySelector("#log").textContent)`); await quiet(chat, log2.length);
    await ev(`(document.activeElement?.blur(), true)`); await send("Input.dispatchKeyEvent", { type: "keyDown", key: "f", code: "KeyF", windowsVirtualKeyCode: 70, modifiers: 2 }); await until(`!!document.querySelector(".sb-find input")?.getClientRects().length`, 5000);
    await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event("input")); return true; })()`);
  };
  const firstHere = () => ev(`Number(/Answer (\\d+):/.exec(document.querySelector("#log").textContent)?.[1])`), counted = () => ev(`document.querySelector(".sb-find-count").textContent`);
  await finds(MID, 320, "Answer 31"); const all = await seen(`/11/.test(document.querySelector(".sb-find-count").textContent)`, 30_000), from0 = await firstHere();
  for (let i = 0; i < 300 && (await firstHere()) > 150; i++) { await ev(`((l) => (l.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 })), l.scrollTop = 0, true))(document.querySelector("#log"))`); await sleep(100); }
  const from1 = await firstHere(); let to = "";
  for (let i = 0; i < 14 && to !== "t31"; i++) { await ev(`(document.querySelector(".sb-find input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })), true)`); await sleep(400); to = await ev(`window.__sbFind.state().current?.entry ?? ""`); }
  ok("LC-find-open", all && from0 > 260 && from1 > 31 && from1 <= 150 && to === "t31", "find stays open while the person goes up: Next still goes to a match that isn't here", { all, from0, from1, to, count: await counted() });
  // ---- a host that answers that it can't search: the chat is loaded and searched here
  noSearch = true; await finds(FRESH, 320, "Answer 31");
  const here2 = await seen(`/11/.test(document.querySelector(".sb-find-count").textContent)`, 30_000); ok("LC-find-refused", here2 && refused > 0, "a host that can't search its chats now: the chat is loaded and searched in the browser", { here2, refused, count: await counted() }); noSearch = false;
  ok("LC-errors", !exceptions.length, "no error on the page", exceptions.slice(0, 3));
  code = fails ? 1 : 0;
} catch (e) { console.log("FAIL", e.stack); }
console.log(fails || code ? `agents-long-chat: ${fails} of ${checks} FAILED` : `agents-long-chat: all ${checks} passed`);
H.stop(); chrome.kill("SIGKILL"); server.kill("SIGKILL"); await sleep(300); try { rmSync(profile, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); } catch {}
process.exit(code);
