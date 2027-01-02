// ci: web-artifacts-hosts.1 order=99 runner=bun chrome
// A chat on a host opened far back (page/host-past.ts, the next UI), in headless Chromium against the assembled host
// (host/src/main.ts) with chats of thousands of messages made on its disk beforehand (host/test/synth-chats.mjs): a
// result two thousand messages back opens with only what's around it loaded, the match marked; scrolling on loads more,
// up and down, and what's on the screen stays where it is; messages, a running turn and a question arrive meanwhile;
// Jump to latest and a message sent lead back to the live chat; find in this chat steps through the whole of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-past.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { chatId, filler, synthChat, turnEvents } from "../../host/test/synth-chats.mjs";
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostpast-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const home = mkdtempSync(join(tmpdir(), "sb-agents-hpast-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };

// ---- the chats on it: three long ones, and a short one
const LONG = chatId(1), SEND = chatId(2), OFF = chatId(4), PLAIN = chatId(3), OTHER = chatId(5), chatsDir = join(hostOpts.dir, "chats"), day = 86_400_000, TURNS = 2400;
const words = { 700: { agent: `${filler(7, 18000)} narwhal ${filler(8, 3000)}` }, 400: { agent: "the quokka sleeps here" }, 2395: { agent: "Answer 2395: an ocelot near the end" }, 2: { person: "a wombat first" }, 402: { agent: "one wombat and another wombat" }, 1000: { tool: "grep -rn walrus src", output: "nothing" }, 1500: { output: "a wombat in a tool's output" }, 2390: { person: "the last wombat" }, 1300: { agent: "Answer 1300: a numbat, then", steer: ["look again", " another numbat"] } };
synthChat(chatsDir, { id: LONG, title: "Long one", turns: TURNS, at: Date.now() - 2 * day, say: (i) => words[i] ?? {} });
synthChat(chatsDir, { id: SEND, title: "Second long one", turns: TURNS, at: Date.now() - 3 * day, say: (i) => (i === 300 ? { agent: "an axolotl was here" } : {}) });
synthChat(chatsDir, { id: OFF, title: "Third long one", turns: 1200, at: Date.now() - 4 * day, say: (i) => (i === 300 ? { agent: "a pangolin was here" } : i === 900 ? { agent: "another pangolin was here" } : {}) });
// (one whose hundredth answer came a few letters at a time, in thousands of pieces; and two the person steered into, a
//  word on one side of it)
const FAR = chatId(6), sides = { 120: { agent: "a kakapo came by", steer: ["go on", " and went away"] }, 140: { agent: "nobody came by", steer: ["go on", " but an okapi did"] }, 180: { agent: "", steer: ["and then?", " then a tapir did"] } };
// (the last one's first side came in two hundred pieces: a result on the other begins far from the message's own start)
const split = () => { const all = turnEvents(180, sides[180]), k = all.findIndex(([m, p]) => m === "chat.message" && p.steer); return [...all.slice(0, k), ...Array.from({ length: 200 }, (_, j) => ["turn.event", { turn_id: "t180", agent: "claude", event: { type: "text_delta", message: "m180", revision: 1, text: ` so${j}` } }]), ...all.slice(k)]; };
const drops = () => { const all = turnEvents(100, { agent: "" }), one = (text) => ["turn.event", { turn_id: "t100", agent: "claude", event: { type: "text_delta", message: "m100", revision: 1, text } }]; return [...all.slice(0, -1), ...Array.from({ length: 4600 }, (_, k) => one(k === 4500 ? " apricot" : k % 60 ? " so" : ".\n\nThen")), all.at(-1)]; };
synthChat(chatsDir, { id: FAR, title: "Fourth long one", turns: 300, at: Date.now() - 5 * day, events: (i) => (i === 100 ? drops() : i === 180 ? split() : turnEvents(i, sides[i])) });
// (one read here and there)
const READ = chatId(7);
synthChat(chatsDir, { id: READ, title: "Fifth long one", turns: 300, at: Date.now() - 6 * day, say: (i) => (i === 120 ? { agent: "a caracal came by" } : {}) });
synthChat(chatsDir, { id: PLAIN, title: "Plain", turns: 2, at: Date.now() - day });
synthChat(chatsDir, { id: OTHER, title: "Another", turns: 2, at: Date.now() - day });

// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {}, calls = [];
let lastCall = null;
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { calls.push([name, raw]); lastCall = { table: this, ctx }; const r = await at[name]?.(raw); return r ?? call0.call(this, name, raw, ctx); };
let H = startHost({ ...hostOpts, port: 0 });
/** the events of a chat asked for since `from` */
const asked = (chat, from = 0) => calls.slice(from).filter(([n, p]) => n === "chat.events" && p.conversation === chat).map(([, p]) => p);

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
  const past = () => ev(`window.__sbFind.past()`), find = () => ev(`({ ...window.__sbFind.state(), label: document.querySelector(".sb-find-count")?.textContent, marked: [...(CSS.highlights?.get("sb-find-cur") ?? [])].map((r) => r.toString()), y: (() => { const r = [...(CSS.highlights?.get("sb-find-cur") ?? [])][0]?.getBoundingClientRect(), l = document.querySelector("#log").getBoundingClientRect(); return r && r.top >= l.top && r.bottom <= l.bottom; })() })`);
  /** Search chats for words and press one result. */
  const openHit = async (q, k = 0, words = "") => {
    await key("F", "KeyF", 70, 2 | 8);
    await ev(`(() => { const i = document.querySelector(".sb-cs input[type=search]"); i.focus(); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
    await until(`window.__sbFind.search().query === ${JSON.stringify(q)} && document.querySelectorAll(".sb-cs-hit").length > ${k}`, 10000);
    await ev(`((${JSON.stringify(words)} ? [...document.querySelectorAll(".sb-cs-hit")].find((h) => h.textContent.includes(${JSON.stringify(words)})) : document.querySelectorAll(".sb-cs-hit")[${k}]).click(), true)`);
  };
  /** The answers drawn (their numbers), in order. */
  const answers = () => ev(`[...document.querySelectorAll("#log .msg")].map((m) => Number(/^Answer (\\d+):/.exec(m.textContent)?.[1])).filter(Boolean)`);
  const gapless = (l) => l.every((n, i) => !i || n === l[i - 1] + 1 || [400, 402].some((x) => l[i - 1] < x && x < n && n - l[i - 1] <= 2));
  /** What's in view: some answers and where each is. */
  const places = () => ev(`(() => { const l = document.querySelector("#log").getBoundingClientRect(); return [...document.querySelectorAll("#log .msg")].map((m) => [m.textContent.slice(0, 40), m.getBoundingClientRect()]).filter(([, r]) => r.bottom > l.top && r.top < l.bottom).map(([t, r]) => [t, Math.round(r.top)]); })()`);
  const stayed = (a, b) => { const m = new Map(b); return a.length > 0 && a.every(([t, y]) => Math.abs((m.get(t) ?? 1e9) - y) <= 1); };
  const atEnd = `(() => { const l = document.querySelector("#log"); return l.scrollHeight - l.scrollTop - l.clientHeight < 5; })()`;

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); }))`);
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await click("dialog[open] .sb-yes");
  await until(`!!document.querySelector("#threads .thost .conn.on") && !!document.querySelector('#threads .thread[data-thread="${LONG}"]')`, 15000);
  await pick(PLAIN);

  // ---- gone to another chat while a result's place is still being read: that result opens nothing any more
  {
    let go1; const held = new Promise((r) => (go1 = r)), on = () => ev(`document.querySelector("#threads .thread.on")?.dataset.thread ?? ""`);
    at["chat.events"] = (p) => (p.conversation === LONG ? held.then(() => undefined) : undefined);
    await openHit("quokka");
    for (let t = Date.now(); !asked(LONG).length && Date.now() - t < 5000; ) await sleep(30);
    const waited = asked(LONG).length === 1;
    await key("Escape", "Escape", 27);
    await pick(OTHER);
    delete at["chat.events"]; go1(); await sleep(800);
    ok("HP-elsewhere", waited && (await on()) === OTHER && (await past()) === null, "a result still opening as the person goes to another chat: they stay there", { waited, now: await on() });
    calls.length = 0;
    await pick(PLAIN);
  }

  // ---- the words changed and back, as a result is about to be pressed: it stays
  await key("F", "KeyF", 70, 2 | 8);
  const words = (q) => ev(`(() => { const i = document.querySelector(".sb-cs input[type=search]"); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event("input")); return true; })()`);
  await words("quokka");
  await until(`window.__sbFind.search().query === "quokka" && document.querySelectorAll(".sb-cs-hit").length > 0`, 10000);
  await sleep(400);
  await ev(`(window.__hit = document.querySelector(".sb-cs-hit"), true)`);
  await words("quokk"); await words("quokka"); await sleep(400);
  ok("HP-same-words", await ev(`window.__hit?.isConnected === true`), "the words changed and back at once: the results found stay as they are");

  // ---- a result two thousand messages back, still opening when another search begins
  let release;
  const delayed = new Promise((r) => (release = r));
  at["chat.events"] = (p) => (p.conversation === LONG ? delayed.then(() => undefined) : undefined);
  await openHit("quokka");
  const newer = `(() => {
    const s = window.__sbFind.search(), hits = document.querySelectorAll(".sb-cs-hit"), mark = hits[0]?.querySelector("mark");
    return s.open && s.query === "axolotl" && hits.length === 1 && mark?.getClientRects().length && mark.textContent === "axolotl";
  })()`;
  try {
    for (let t = Date.now(); !asked(LONG).length && Date.now() - t < 5000; ) await sleep(30);
    if (!asked(LONG).length) throw new Error("The earlier result never asked for its history");
    await click(".sb-cs [aria-label='Close search']");
    await until("!window.__sbFind.search().open");
    await key("F", "KeyF", 70, 2 | 8);
    await words("axolotl");
    await until(newer);
  } finally { delete at["chat.events"]; release(); }
  const opened = await seen(`window.__sbFind.state().current?.entry === "t400"`), f1 = await find(), p1 = await past();
  ok("HP-opens", opened && f1.thread === LONG && f1.marked.join() === "quokka" && f1.y, "a result 2,000 turns back opens in its chat, the match marked and in view", f1);
  ok("HP-new-search", opened && f1.marked.join() === "quokka" && await ev(newer), "the earlier match opens and the search begun while it loaded stays in view", await ev("window.__sbFind.search()"));
  await click(".sb-cs [aria-label='Close search']");
  await sleep(500);
  const got = asked(LONG);
  ok("HP-part", p1?.shown && p1.from > 3000 && got.every((p) => p.after > 2000) && got.reduce((n, p) => n + (p.max ?? 500), 0) <= 1600, "…with only what's around it loaded", { p1, got });
  ok("HP-button", await ev(`document.querySelector("#past-jump button")?.getClientRects().length === 1 && !document.querySelector("#log-tools").getClientRects().length`), "Jump to latest is offered, and nothing over the log speaks of the whole chat");
  await key("Escape", "Escape", 27);

  // ---- a long answer, its match far from its beginning: loaded to its end
  await openHit("narwhal");
  ok("HP-long", (await seen(`window.__sbFind.state().current?.entry === "t700"`, 5000)) && (await seen(`[...(CSS.highlights?.get("sb-find-cur") ?? [])].map((r) => r.toString()).join() === "narwhal"`, 3000)) && (await past()).from > 5000, "a match far into a long answer: the answer is there to its end", { f: await find(), p: await past() });
  await openHit("quokka");
  await until(`window.__sbFind.state().current?.entry === "t400"`, 5000);
  await key("Escape", "Escape", 27);

  // ---- scrolling on, up and down
  // (with the browser's own scroll anchoring off, as Safari has none)
  await ev(`(document.head.append(Object.assign(document.createElement("style"), { textContent: "#log { overflow-anchor: none }" })), true)`);
  let still = true, moved = null;
  const p2 = await past();
  for (let i = 0; i < 6; i++) {
    const b = await past();
    await ev(`(document.querySelector("#log").scrollTop = 500, true)`);
    const x = await places();
    await seen(`window.__sbFind.past().from < ${b.from}`, 5000);
    await sleep(120);
    const y = await places();
    if (!stayed(x, y)) { still = false; moved ??= { x, y }; }
  }
  const p3 = await past(), l3 = await answers();
  ok("HP-up", p3.from <= p2.from - 2000 && gapless(l3) && l3[0] < 200, "scrolling up loads what's before it, without a gap", { p2, p3, first: l3[0] });
  ok("HP-up-still", still, "…and what's on the screen stays where it is", moved);
  still = true; moved = null;
  for (let i = 0; i < 6; i++) {
    const b = await past();
    await ev(`(() => { const l = document.querySelector("#log"); l.scrollTop = l.scrollHeight - l.clientHeight - 500; return true; })()`);
    const x = await places();
    await seen(`window.__sbFind.past().to > ${b.to}`, 5000);
    await sleep(120);
    const y = await places();
    if (!stayed(x, y)) { still = false; moved ??= { x, y }; }
  }
  const p4 = await past(), l4 = await answers();
  ok("HP-down", p4.to >= p3.to + 2000 && gapless(l4), "scrolling down loads what's after it, without a gap", { p3, p4 });
  ok("HP-down-still", still, "…and what's on the screen stays where it is", moved);
  const said = await ev(`[...document.querySelectorAll("#said > *")].map((x) => x.textContent)`);
  ok("HP-quiet", !said.length, "…and nothing of what is loaded is said to a screen reader as if it had just happened", said);
  ok("HP-one-way", await ev(`(() => { const r = (q) => document.querySelector(q)?.getClientRects().length ?? 0; return r("#past-jump button") === 1 && r("#to-end") === 0; })()`), "one button to the latest message, not two on top of each other");

  // ---- the live chat goes on meanwhile
  await ev(`(document.querySelector("#log").scrollTop = 3000, true)`);
  await sleep(400);
  const x5 = await places(), n5 = calls.length;
  H.chats.send(LONG, { id: "live1", text: "slow hello from elsewhere" });
  const runs = await seen(`document.querySelector('#threads .thread[data-thread="${LONG}"]')?.classList.contains("running") || document.querySelector("#stop")?.getClientRects().length === 1`, 1400);
  for (let t = Date.now(); H.chats.isRunning(LONG) && Date.now() - t < 10_000; ) await sleep(30);
  await sleep(300);
  const p5 = await past(), y5 = await places();
  ok("HP-live-still", stayed(x5, y5) && p5.to === p4.to && p5.last > p4.last && !asked(LONG, n5).length, "a message arriving meanwhile moves nothing, and nothing is loaded for it", { p4, p5, x5, y5 });
  ok("HP-live-runs", runs, "…that its agent works is shown, and that it can be stopped");
  await H.tools.call(LONG, "ask_person", { question: "Which colour?" });
  // (the card takes room from under the chat: an answer that began below where the chat ends now is out of view)
  const askedFor = await seen(`/Which colour\\?/.test(document.querySelector("main").innerText)`, 5000), y6 = await places(), low = await ev(`document.querySelector("#log").getBoundingClientRect().bottom`);
  ok("HP-question", askedFor && stayed(x5.filter(([, y]) => y < low), y6), "a question asked meanwhile is shown, and what is read stays where it is", { x5, y6, low });

  // ---- Jump to latest: the end at once, also while the rest is still read
  let free, holding = new Promise((r) => (free = r));
  at["chat.events"] = (p) => (p.conversation === LONG && p.after < 5000 ? holding.then(() => undefined) : undefined);
  await click("#past-jump button");
  const tail = await seen(`/hello from elsewhere/.test(${log}) && ${atEnd}`, 5000), p6 = await past();
  ok("HP-latest", tail && p6?.latest === true && p6.to === p6.last, "Jump to latest shows the chat's end at once, while the rest of it is still read", p6);
  H.chats.send(LONG, { id: "live2", text: "and once more" });
  ok("HP-latest-live", await seen(`/stub reply to: and once more/.test(${log}) && ${atEnd}`, 8000), "…what's said now comes there");
  await sleep(300);
  await ev(`(document.querySelector("#log").scrollTop -= 150, true)`);
  await sleep(100);
  const x7 = await places();
  free(); delete at["chat.events"];
  const whole = await seen(`window.__sbFind.past() === null`, 60000);
  await sleep(300);
  const l7 = await answers();
  ok("HP-live-again", whole && l7.length > 5 && gapless(l7) && l7.at(-1) === TURNS && !(await ev(atEnd)) && stayed(x7, await places()), "then the live chat in its place: nothing moves, a little above its end too", { n: l7.length, x7, y7: await places() });
  ok("HP-once", await ev(`[...document.querySelectorAll("#log .user .bubble")].filter((b) => /and once more/.test(b.textContent)).length`) === 1, "…each message in it once");

  // ---- a result in what's here of a chat opens in the live one
  await openHit("ocelot");
  ok("HP-here", (await seen(`window.__sbFind.state().current?.entry === "t2395"`)) && (await past()) === null && (await find()).y, "a result in a chat that's here is gone to in it");
  // (the person goes up in it, until what's looked for below has come: find doesn't load a large chat)
  for (let i = 0; i < 300 && !((await answers())[0] < 1290); i++) { await ev(`((l) => (l.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 })), l.scrollTop = 0, true))(document.querySelector("#log"))`); await sleep(150); }

  // ---- two tool calls of one turn with the same words: each result is its own; one that isn't shown
  const keys = [];
  for (const k of [0, 1]) { await openHit("walrus", k); await until(`!!window.__sbFind.state().current && window.__sbFind.state().query === "walrus"`, 8000); await sleep(300); keys.push((await find()).current.key); }
  ok("HP-two-tools", [...keys].sort().join() === "c1000_0,c1000_1", "two tool calls of a turn with the same words: each result opens its own", keys);
  // ---- far back in a chat, a result found in what this browser keeps of it (its host hasn't answered yet)
  let answer; const slow = new Promise((r) => (answer = r)); at["chat.search"] = (p) => (p.conversation ? undefined : slow);
  // (till the live chat has come that far, behind what's shown)
  await key("F", "KeyF", 70, 2 | 8);
  for (let i = 0; i < 100; i++) if (await ev(`(() => { const i = document.querySelector(".sb-cs input[type=search]"); i.value = "numbat"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return document.querySelectorAll(".sb-cs-hit").length > 1; })()`)) break; else await sleep(200);
  const from = await past();
  await openHit("numbat", 1, "Answer 1300: a numbat");
  ok("HP-kept-hit", from?.shown && (await seen(`window.__sbFind.state().query === "numbat" && window.__sbFind.state().current?.entry === "t1300"`, 5000)), "far back in a chat, a result that this browser had itself is gone to", { from, now: await find(), past: await past() });
  answer(); delete at["chat.search"];
  const parts = [];
  // (each by its own words: what this browser keeps and what the host finds come in another order)
  // (find loads what the chat's tools gave meanwhile: the turn is drawn anew then, its mark is gone and back within a second.
  //  So what's waited for and what's judged is one reading)
  for (const words of ["Answer 1300: a numbat", "another numbat"]) {
    await openHit("numbat", 1, words);
    let f; const t = Date.now();
    do { await sleep(50); f = await find(); } while (!(f.current?.entry === "t1300" && f.query === "numbat" && f.label === `${parts.length + 1} of 2` && f.marked.join() === "numbat") && Date.now() - t < 15000);
    parts.push([f.current?.part, f.label, f.marked.join()]);
  }
  ok("HP-steered", parts[0][0] < parts[1][0] && parts[0][1] === "1 of 2" && parts[1][1] === "2 of 2" && parts.every((p) => p[2] === "numbat"), "a message the person steered into, with the word on both sides: each result opens its own side", parts);
  at["chat.search"] = async (raw) => { delete at["chat.search"]; const c = lastCall, r = await call0.call(c.table, "chat.search", raw, c.ctx); return { result: { ...r.result, hits: r.result.hits.filter((h) => h.entry === "t300").map((h) => ({ ...h, key: "gone" })) } }; };
  await openHit("pangolin", 0);
  ok("HP-missing", (await seen(`/That match isn't shown in this chat/.test(document.body.innerText)`, 8000)) && (await ev(`window.__sbFind.state().thread === "${OFF}" && window.__sbFind.state().current === null && !CSS.highlights?.get("sb-find-cur")`)), "a result that isn't in the chat as it's shown: said, and nothing else is marked for it", await find());
  delete at["chat.search"];

  // ---- a message sent while far back
  const c6 = calls.length;
  await openHit("axolotl");
  await until(`window.__sbFind.past()?.chat === "${SEND}" && window.__sbFind.state().current?.entry === "t300"`, 10000);
  await sleep(300);
  ok("HP-left-part", !asked(OFF, c6).length, "a chat only looked at far back, left for another: nothing more of it is loaded", asked(OFF, c6));
  // (a click in the box, as a person's)
  if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
    const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`!!document.querySelector("#editor textarea")`, 5000);
  }
  await ev(`(document.querySelector("#editor textarea").focus(), true)`);
  holding = new Promise((r) => (free = r));
  at["chat.events"] = (p) => (p.conversation === SEND && p.after < 5000 ? holding.then(() => undefined) : undefined);
  let sendOn;
  const sending = new Promise((r) => (sendOn = r));
  at["chat.send"] = () => sending.then(() => undefined);
  await send("Input.insertText", { text: "sent from far back" });
  await sleep(80);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  ok("HP-send-shown", await seen(`[...document.querySelectorAll("#log .user .bubble")].some((b) => /sent from far back/.test(b.textContent)) && ${atEnd}`, 3000), "a message on its way from far back is shown at the chat's end before the host has answered", await past());
  sendOn(); delete at["chat.send"];
  const sent = await seen(`/stub reply to: sent from far back/.test(${log}) && ${atEnd}`, 10000);
  ok("HP-send", sent, "a message sent from far back: the chat's end, with it and its answer", await past());
  free(); delete at["chat.events"];
  await until(`window.__sbFind.past() === null`, 60000);
  await sleep(200);
  const mine = await ev(`({ n: [...document.querySelectorAll("#log .user .bubble")].filter((b) => /sent from far back/.test(b.textContent)).length, box: document.querySelector("#editor").innerText.trim(), end: ${atEnd} })`);
  ok("HP-send-once", mine.n === 1 && mine.end, "…once, in the live chat, at its end (the words searched for before pull nothing back)", mine);

  // ---- find in this chat goes through the whole of it
  await go(`${origin}/agents/?speed=20&chat=${PLAIN}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  await openHit("pangolin");
  await until(`window.__sbFind.past()?.chat === "${OFF}" && window.__sbFind.state().current?.entry`, 10000);
  await until(`/^\\d of 2$/.test(document.querySelector(".sb-find-count").textContent)`, 5000).catch(notYet);
  const f8 = await find();
  ok("HP-find-count", /^[12] of 2$/.test(f8.label) && f8.count === 1, "find in a chat only partly loaded counts the whole chat's matches", f8);
  await click(`.sb-find button[aria-label="Next match"]`);
  const other = f8.current.entry === "t300" ? "t900" : "t300";
  const stepped = await seen(`window.__sbFind.state().current?.entry === "${other}"`, 5000), f9 = await find(), p9 = await past();
  ok("HP-find-step", stepped && f9.marked.join() === "pangolin" && f9.y && f9.label === (other === "t900" ? "2 of 2" : "1 of 2") && p9.shown, "…and a step past what's loaded goes to the next one, wherever it is", { f8, f9, p9 });
  await click(`.sb-find button[aria-label="Previous match"]`);
  ok("HP-find-back", await seen(`window.__sbFind.state().current?.entry === "${f8.current.entry}"`, 5000), "…and back", await find());
  await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = "Answer 1100:"; i.dispatchEvent(new Event("input")); return true; })()`);
  ok("HP-find-far", (await seen(`window.__sbFind.state().current?.entry === "t1100"`, 5000)) && (await find()).label === "1 of 1", "words that aren't in what's loaded: gone to where they are", await find());
  await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = "zebra crossing"; i.dispatchEvent(new Event("input")); return true; })()`);
  ok("HP-find-none", await seen(`document.querySelector(".sb-find-count").textContent === "No results"`, 5000), "…nowhere: it says so", await find());
  // (its host ended the search early, or is still reading the chats in: that it's nowhere isn't known)
  const looks = (w) => ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = ${JSON.stringify(w)}; i.dispatchEvent(new Event("input")); return true; })()`), counts = (w) => seen(`document.querySelector(".sb-find-count").textContent === ${JSON.stringify(w)}`, 5000);
  at["chat.search"] = () => ({ result: { hits: [], more: true, cut: [] } }); await looks("zebra crossings");
  ok("HP-find-cut", await counts("None so far"), "…none found, and not all was searched: not said to be nowhere", await find());
  at["chat.search"] = () => ({ result: { hits: [], more: true, cut: [], reading: { done: 1, total: 2 } } }); await looks("Answer 800:"); const early = await counts("Loading…"); delete at["chat.search"];
  ok("HP-find-reading", early && (await seen(`window.__sbFind.state().current?.entry === "t800"`, 8000)) && (await counts("1 of 1")), "…its host still reads the chat in: asked again by itself, and gone to once it's found", [early, await find()]);

  // ---- its host stopped while far back
  await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = "Answer 600:"; i.dispatchEvent(new Event("input")); return true; })()`);
  await until(`window.__sbFind.state().current?.entry === "t600"`, 5000);
  await key("Escape", "Escape", 27);
  await sleep(300);
  const hostPort = H.transport.loopbackPort;
  H.stop();
  await seen(`!document.querySelector("#threads .thost .conn.on")`, 5000);
  for (let i = 0; i < 4; i++) { await ev(`(document.querySelector("#log").scrollTop = 0, true)`); await sleep(400); }
  const l10 = await answers();
  ok("HP-off", (await seen(`/^Couldn't load earlier messages/.test(document.querySelector("#past-above").textContent) && document.querySelector("#past-above span").getClientRects().length === 1`, 15000)) && l10.length > 10, "its host stopped: what's loaded stays, and that no more comes is said", await ev(`document.querySelector("#past-above")?.textContent`));
  const from10 = (await past()).from;
  H = startHost({ ...hostOpts, port: hostPort });
  ok("HP-off-on", await seen(`window.__sbFind.past()?.from < ${from10}`, 40000), "…and once it's back, more does", await past());

  // ---- another chat, and this one again: its live end
  await pick(PLAIN);
  await pick(OFF);
  ok("HP-leave", (await past()) === null && (await seen(`/Answer 1200:/.test(${log})`, 20000)), "another chat shown, then this one: it opens at its end, as ever");

  // ---- read somewhere in the live chat, then far back in it: each has its own place
  {
    // (the first answer in view, and how far down it is)
    const first = () => ev(`(() => { const l = document.querySelector("#log").getBoundingClientRect(); for (const m of document.querySelectorAll("#log .msg")) { const r = m.getBoundingClientRect(), n = /^Answer (\\d+):/.exec(m.textContent)?.[1]; if (n && r.bottom > l.top + 1) return [Number(n), Math.round(r.top - l.top)]; } return null; })()`);
    const near = (a, b) => !!a && !!b && a[0] === b[0] && Math.abs(a[1] - b[1]) <= 2, wheel = async (dy) => { const [x, y] = await ev(`(() => { const r = document.querySelector("#log").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: dy }); await sleep(500); };
    await openHit("caracal");
    await until(`window.__sbFind.past()?.chat === "${READ}" && window.__sbFind.state().current?.entry`, 10000);
    await key("Escape", "Escape", 27); await sleep(500); await wheel(-300);
    const a1 = await first(), n1 = await past();
    await click("#brand"); await until(`!document.querySelector("#log").getClientRects().length`, 5000);
    await sleep(300); await pick(READ); await sleep(600);
    ok("HP-place-home", n1?.shown && !!(await past())?.shown && near(a1, await first()), "Home, and back to a part far back: it's shown where it was read", { a1, now: await first(), p: await past() });
    await pick(PLAIN); await pick(READ);
    ok("HP-place-end", (await past()) === null && (await seen(`/Answer 300:/.test(${log}) && ${atEnd}`, 20000)), "…which isn't taken for the chat's own place: another chat, and this one again: its live end", await first());
    await wheel(-4000);
    const b1 = await first();
    await pick(PLAIN); await pick(READ); await sleep(600);
    ok("HP-place-live", b1 && b1[0] < 299 && near(b1, await first()), "…and read further up there: that place, when it's shown again", { b1, now: await first() });
  }

  // ---- a long answer that came in thousands of pieces, its match near the end
  await openHit("apricot");
  ok("HP-many-pieces", (await seen(`window.__sbFind.state().current?.entry === "t100"`, 20000)) && (await seen(`[...(CSS.highlights?.get("sb-find-cur") ?? [])].map((r) => r.toString()).join() === "apricot"`, 3000)) && (await past())?.chat === FAR, "a match in the 4,501st piece of an answer: gone to and marked", { f: await find(), p: await past() });

  // ---- find closed before the whole chat's answer is there, and opened again with the same words
  {
    let go6; const held = new Promise((r) => (go6 = r)), n = calls.length, searched = () => calls.slice(n).filter(([m, p]) => m === "chat.search" && p.conversation === FAR && p.query === "Answer 5:").length;
    at["chat.search"] = (p) => (p.conversation === FAR ? held.then(() => undefined) : undefined);
    await ev(`(() => { const i = document.querySelector(".sb-find input"); i.focus(); i.value = "Answer 5:"; i.dispatchEvent(new Event("input")); return true; })()`);
    for (let t = Date.now(); !searched() && Date.now() - t < 5000; ) await sleep(30);
    const f0 = await find(), waits = searched() === 1 && f0.label === "…" && f0.count === 0;
    await key("Escape", "Escape", 27);
    delete at["chat.search"]; go6(); await sleep(500);
    const closed = !(await find()).open;
    await click(".sb-find-btn");
    ok("HP-find-reopened", waits && closed && (await seen(`window.__sbFind.state().current?.entry === "t5"`, 6000)) && (await seen(`document.querySelector(".sb-find-count").textContent === "1 of 1"`, 6000)), "find closed before the whole chat was searched, and opened again on the same words: gone to where they are", { waits, closed, f: await find() });
  }

  // ---- a message a steer split, its word on one side of it
  {
    const gone = `/That match isn't shown in this chat/.test(document.body.innerText)`, none = `window.__sbFind.state().thread === "${FAR}" && window.__sbFind.state().current === null && !CSS.highlights?.get("sb-find-cur")`;
    await openHit("okapi");
    ok("HP-side", await seen(`window.__sbFind.state().query === "okapi" && window.__sbFind.state().current?.entry === "t140" && [...(CSS.highlights?.get("sb-find-cur") ?? [])].map((r) => r.toString()).join() === "okapi"`, 8000), "a word after the person's steer, far back: gone to", await find());
    await openHit("tapir");
    ok("HP-side-far", await seen(`window.__sbFind.state().query === "tapir" && window.__sbFind.state().current?.entry === "t180" && [...(CSS.highlights?.get("sb-find-cur") ?? [])].map((r) => r.toString()).join() === "tapir"`, 8000) && !(await ev(gone)), "…and one after a first side that came in hundreds of pieces: gone to at once", [await find(), await ev(`({ at: window.__sbFind.state(), t: document.querySelector("#log .turn")?.innerText.slice(0, 300), said: ${gone} })`)]);
    // (as the host had it before the chat went on: the word on the other side)
    const other = (piece) => { at["chat.search"] = async (raw) => { if (raw.conversation) return undefined; const c = lastCall, r = await call0.call(c.table, "chat.search", raw, c.ctx); return { result: { ...r.result, hits: r.result.hits.map(({ piece: _p, ...h }) => ({ ...h, ...(piece ? { piece } : {}) })) } }; }; };
    const sides = {};
    for (const [word, words, piece] of [["kakapo", "kakapo came", 1], ["okapi", "okapi did", 0]]) {
      await until(`!(${gone})`, 10000);
      other(piece);
      await openHit(words);
      sides[word] = (await seen(gone, 8000)) && (await ev(none));
      delete at["chat.search"];
    }
    ok("HP-side-gone", sides.kakapo && sides.okapi, "a result on one side of a steer, the word only on the other by now: said, and the other isn't taken for it", { sides, f: await find() });
    // (Copy, of a chat only looked at far back: all of it)
    await until(`!(${gone})`, 10000);
    await openHit("okapi");
    await until(`window.__sbFind.past()?.chat === "${FAR}"`, 8000);
    await ev(`(() => { window.copied = null; navigator.clipboard.write = async (l) => { window.copied = await (await l[0].getType("text/plain")).text(); }; navigator.clipboard.writeText = async (t) => { window.copied = t; }; document.querySelector("#copychat").click(); return true; })()`);
    ok("HP-copy", await seen(`/^Answer 1:/m.test(window.copied ?? "") && /^Answer 300:/m.test(window.copied)`, 20000), "Copy the chat, of one only looked at far back: all of it is copied", await ev(`({ n: window.copied?.length, said: document.body.innerText.match(/Not copied.*/)?.[0] })`));
    await key("Escape", "Escape", 27);
  }

  // ---- a long chat that's all here (the person went up to its beginning): shown again, its end first, the rest while the page is idle (here, when it's let)
  await pick(PLAIN);
  await pick(OFF);
  await until(`/^Answer 1:/.test(document.querySelector("#log .msg")?.textContent ?? "") || (document.querySelector("#log").scrollTop = 0, false)`, 60000);
  await ev(`(document.querySelector("#log").scrollTop = 1e9, window.IDLE = [], window.requestIdleCallback = (f) => IDLE.push(f), true)`);
  /** The chat shown anew, with only its end drawn so far. */
  const anew = async () => { await pick(PLAIN); await ev(`(() => { while (IDLE.length) IDLE.shift()({ timeRemaining: () => 0 }); return true; })()`); await sleep(600); await pick(OFF); await until(`/Answer 1200:/.test(${log})`, 5000); await sleep(200); };
  /** The page is idle, `n` times or till all is drawn: how far the message watched moved at most, and how often it was. */
  const idle = (n = 3000) => ev(`(async () => { const l = document.querySelector("#log"), top = l.getBoundingClientRect().top, m = [...l.querySelectorAll(".msg")].find((x) => x.getBoundingClientRect().bottom > top + 5), y = m.getBoundingClientRect().top; let by = 0, k = 0; while (IDLE.length && k < ${n}) { IDLE.shift()({ timeRemaining: () => 20 }); k++; if (k % 5 === 0) await new Promise(requestAnimationFrame); by = Math.max(by, Math.abs(m.getBoundingClientRect().top - y)); } return { by, k }; })()`);
  await anew();
  const l11 = await answers();
  ok("HP-end-first", l11.length >= 15 && l11.length < 200 && l11.at(-1) === 1200 && gapless(l11) && (await ev(atEnd)) && (await ev(`document.querySelector("#log").scrollHeight >= 3 * document.querySelector("#log").clientHeight`)), "a long chat opens with its end alone, some screens of it", { n: l11.length, last: l11.at(-1) });
  await ev(`(document.querySelector("#log").scrollTop -= 500, true)`);
  await sleep(300);
  const x11 = await places(), i11 = await idle(), l12 = await answers();
  ok("HP-end-rest", i11.k > 3 && l12.length === 1198 && l12.every((n, i) => !i || n > l12[i - 1]), "…the rest of it as the page is idle, in order", { ...i11, n: l12.length });
  ok("HP-end-still", i11.by < 1 && stayed(x11, await places()), "…and what's being read stays where it is", { ...i11, x11, now: await places() });
  await anew();
  const n12 = (await answers()).length;
  // (a person's scroll begins with their wheel or finger: from then on the page doesn't bring the chat back to where it was left)
  await ev(`(() => { const l = document.querySelector("#log"); l.dispatchEvent(new WheelEvent("wheel", { bubbles: true })); l.scrollTop = 900; return true; })()`);
  const x12 = await places();
  await sleep(200);
  const n13 = (await answers()).length;
  ok("HP-end-up", n13 > n12 && n13 < 1100 && stayed(x12, await places()), "scrolled up near what isn't drawn: more is, in time, and nothing moves", { n12, n13, x12, now: await places() });
  await anew();
  await key("f", "KeyF", 70, 2);
  await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = "pangolin"; i.dispatchEvent(new Event("input")); return true; })()`);
  await until(`window.__sbFind.state().count === 2 && window.__sbFind.state().query === "pangolin"`, 5000).catch(notYet);
  const f12 = await find();
  ok("HP-end-find", (await seen(`(CSS.highlights?.get("sb-find-cur")?.size ?? 0) === 1`, 3000)) && f12.current?.entry === "t900" && (await find()).y, "find in it: the last match, though it isn't drawn yet, is gone to and marked", f12);
  await key("Escape", "Escape", 27);
  await anew();
  void ev(`(() => { const a = document.createElement("span"); a.innerHTML = '<a class="msg-link" role="link" tabindex="0" data-message="message:${OFF}/t200">x</a>'; document.querySelector("#log .msg:last-child, #log .msg").append(a); a.firstChild.click(); return true; })()`);
  ok("HP-end-link", await seen(`(() => { const l = document.querySelector("#log").getBoundingClientRect(), m = [...document.querySelectorAll("#log .msg")].find((x) => /^Answer 200:/.test(x.textContent))?.getBoundingClientRect(); return !!m && m.top > l.top && m.top < l.bottom; })()`, 5000), "a link to a message far up in it goes there", (await places()).slice(0, 2));
  await anew();
  const at0 = await ev(`(() => { const r = document.querySelector("#log").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at0[0], y: at0[1], button: "left", clickCount: 1 });
  await key("Home", "Home", 36);
  // (left far up, and shown again there: what's near it is drawn, not everything from there to the end in one go, which
  //  stopped the page for a second)
  for (let k = 0; k < 300 && (await ev(`IDLE.length`)); k++) await idle(50);
  const wheel = `document.querySelector("#log").dispatchEvent(new WheelEvent("wheel"))`;
  const frames = `await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);`;
  const seeing = () => ev(`(() => { const r = document.querySelector("#log").getBoundingClientRect(); return [...document.querySelectorAll("#log > *")].filter((x) => { const b = x.getBoundingClientRect(); return b.height && b.bottom > r.top && b.top < r.bottom; }).map((x) => x.className); })()`);
  await until(`(async () => { ${wheel}; const l = document.querySelector("#log"), m = [...l.querySelectorAll(".msg")].find((x) => /^Answer 310:/.test(x.textContent)), d = m.getBoundingClientRect().top - l.getBoundingClientRect().top - 40; l.scrollTop += d; ${frames} return Math.abs(d) < 2; })()`, 5000);
  await sleep(400);
  const x14 = await places();
  await anew();
  const l14 = await answers(), y14 = await places();
  ok("HP-far-few", l14.length < 300 && l14.includes(310) && l14.at(-1) === 1200, "left far up and shown again: what's near is drawn at first, and its end", l14.length);
  ok("HP-far-place", x14.some(([t]) => /^Answer 310:/.test(t)) && stayed(x14, y14), "…where it was read", { x14, y14 });
  const jump = await ev(`(async () => { ${wheel}; const l = document.querySelector("#log"); l.scrollTop = l.scrollHeight * .6;
    const r = l.getBoundingClientRect(), at = () => { const all = [...l.children], k = all.findIndex((x) => x.getBoundingClientRect().bottom > r.top); return { k, y: all[k].getBoundingClientRect().top - r.top, empty: all[k].className === "not-yet" }; }, was = at(); ${frames}
    return { ...was, now: l.children[was.k].getBoundingClientRect().top - r.top }; })()`), v14 = await seeing(), n14 = await answers();
  ok("HP-far-jump", v14.length > 0 && !v14.includes("not-yet") && n14.length < 400, "moved to what isn't drawn yet: it is, by the next frame", { jump, v14, n: n14.length });
  ok("HP-far-lands", jump.empty && Math.abs(jump.now - jump.y) < 2, "…and it stays at the entry it landed on, however high those below turn out", jump);
  // (a computer so slow that looking for the nearest takes all the time there is)
  const slowly = await ev(`(async () => { const p = performance, real = p.now.bind(p), count = () => document.querySelectorAll("#log .not-yet").length, was = count(); let t = real(); p.now = () => (t += 1000); try { for (const f of IDLE.splice(0)) f({ didTimeout: true, timeRemaining: () => 0 }); } finally { delete p.now; } return { was, now: count(), waits: IDLE.length }; })()`);
  ok("HP-far-slow", slowly.now === slowly.was - 1 && slowly.waits > 0, "each time the page is idle at least one more is drawn", slowly);
  const w14 = await places(), i14 = await idle(), l15 = await answers();
  ok("HP-far-rest", l15.length === 1198 && l15.every((n, i) => !i || n > l15[i - 1]) && !(await ev(`!!document.querySelector("#log .not-yet")`)), "…the rest of it as the page is idle, in order", { ...i14, n: l15.length });
  ok("HP-far-still", i14.by < 1 && stayed(w14, await places()), "…and what's being read stays where it is", { ...i14, w14, now: await places() });
  await ev(`(document.querySelector("#log").scrollTop = document.querySelector("#log").scrollHeight, true)`); await sleep(400);
  await anew();
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at0[0], y: at0[1], button: "left", clickCount: 1 });
  await key("Home", "Home", 36);
  ok("HP-end-home", await seen(`document.querySelector("#log").scrollTop === 0 && /^Answer 1:/.test(document.querySelector("#log .msg").textContent)`, 5000), "Home goes to its very start", await ev(`document.querySelector("#log").scrollTop`));

  ok("HP-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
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
