// ci: web-artifacts.1 order=98 runner=bun chrome
// Links to messages on the Agents page (page/message-links.ts, the next UI), in headless Chromium, over this browser's
// chats and those of the assembled host (host/src/main.ts), made on its disk beforehand: one goes to its message however
// far back, in its own chat, another's, and a host's never opened here; Back returns to the place left; one that's gone is
// said to be; what it names shows beside it as plain text; an address that isn't one draws as its words; Copy link makes
// a web address that opens at the message, that a composer sends as it is and the agent's find_message reads.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-message-links.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { browserCall, notYet } from "../test-deadline.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { chatId, synthChat } from "../../host/test/synth-chats.mjs";
import { partKey } from "../workspace/message-link.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-msglinks-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const home = mkdtempSync(join(tmpdir(), "sb-agents-mlinks-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };

// ---- the host's chats: a long one with links in its last message; one this browser never opens before it's linked to
const LONG = chatId(1), FAR = chatId(2), PLAIN = chatId(3), SLOW = chatId(4), LATE = chatId(5), OLD = chatId(6), UNREAD = chatId(7), chatsDir = join(hostOpts.dir, "chats"), day = 86_400_000, N = 1500;
const links = [`[near](message:${LONG}/p${N - 2})`, `[ten](message:${LONG}/p10)`, `[answer](message:${LONG}/t20/${partKey("m20")})`, `[bare](message:p12)`, `[gone](message:${LONG}/p99999)`, `[far](message:${FAR}/p7)`, `[nochat](message:${chatId(9)}/p1)`,
  `[<img src=x onerror=window.__bad=1>**bold**](message:${LONG}/p11)`, `[quote](message:${LONG}/p1"onmouseover="window.__bad=1)`, `[dots](message:../../p1)`, "[js](javascript:window.__bad=1)", `<message:${LONG}/p13>`];
synthChat(chatsDir, { id: LONG, title: "Fleet plan", turns: N, at: Date.now() - day, say: (i) => (i === N ? { agent: links.join("\n\n") } : i === 10 ? { person: "run the <b>tell</b> script <img src=x onerror=window.__bad=1> at ten" } : { calls: 0, agent: `Answer ${i}, short` }) });
synthChat(chatsDir, { id: FAR, title: "Another one", turns: 300, at: Date.now() - 3 * day, say: (i) => (i === 7 ? { person: "the numbat plan" } : i === 8 ? { calls: 0, agent: "see [first](message:mine/u1)" } : i === 300 ? { agent: `see [this](message:${LONG}/p30)` } : { calls: 0 }) });
synthChat(chatsDir, { id: PLAIN, title: "Plain", turns: 2, at: Date.now() - 5 * day });
synthChat(chatsDir, { id: SLOW, title: "Slow one", turns: 60, at: Date.now() - 6 * day });
synthChat(chatsDir, { id: OLD, title: "Old host", turns: 300, at: Date.now() - 8 * day });
synthChat(chatsDir, { id: UNREAD, title: "Unread one", turns: 300, at: Date.now() - 8 * day });
synthChat(chatsDir, { id: LATE, title: "Late one", turns: 60, at: Date.now() - 7 * day });

// ---- this browser's
const T0 = new Date(2026, 0, 31, 10, 0).getTime();
const user = (id, text, extra = {}) => ({ kind: "user", id, text, mode: "sent", time: T0, ...extra });
const said = (id, text) => ({ kind: "message", id, revision: 1, text, truncated: false });
const turn = (turn_id, parts, extra = {}) => ({ kind: "turn", turn_id, state: "completed", outcome: "completed", parts, tools: {}, attention: {}, started: T0 + 60_000, finished: T0 + 90_000, ...extra });
const chat = (id, entries, extra = {}) => ({ id, title: id, entries, artifacts: [], applied_seq: 0, ...extra });
const CHATS = [
  chat("mine", [
    user("u1", "the first one"), turn("t1", [said("a", "early words\n\n" + "x\n\n".repeat(60)), said("b", "the second of its messages"), { kind: "steer", id: "s1" }, said("c", "last of it")]), user("s1", "steered in", { mode: "steer", receipt: "delivered" }),
    ...Array.from({ length: 40 }, (_, i) => user(`f${i}`, `filler ${i}`)),
    turn("t2", [said("d", [`[part](message:mine/t1/${partKey("b")})`, "[steer](message:mine/s1)", "[turn](message:mine/t1)", `[host](message:${FAR}/p7)`, `[slow](message:${SLOW}/p5)`, `[late](message:${LATE}/p5)`, `[old](message:${OLD}/p9)`, `[oldgone](message:${OLD}/p99999)`, `[unread](message:${UNREAD}/p99999)`, "[lost](message:turns/zzz)", "[inturns](message:turns/k2)"].join("\n\n"))]),
  ], { artifacts: [{ id: "note", title: "note.txt", kind: "document", body: "a note" }], closed: ["note"] }),
  chat("other", [user("o1", "elsewhere"), turn("to1", [said("oa", "it began [there](message:mine/u1)")])]),
  chat("turns", [user("k1", "one"), turn("tk1", [said("ka", "a1")]), user("k2", "two"), turn("tk2", [said("kb", "a2")]), user("k3", "three"), turn("tk3", [said("kc", "see [two](message:turns/k2)")])], { reader: { v: "turns", w: T0 * 2 } }),
];

// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const r = await at[name]?.(raw); return r ?? call0.call(this, name, raw, ctx); };
let H = startHost({ ...hostOpts, port: 0 });
const hostPort = H.transport.loopbackPort;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const seen = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(40); } return false; };
  const until = async (expr, ms = 30000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); return true; };
  const size = (width, height = 900, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  await send("Runtime.enable");
  await send("Page.enable");
  await size(1500);
  const J = JSON.stringify;
  const ready = `document.readyState === 'complete' && !!document.querySelector('#editor .mb, #editor .me') && !!window.__sbFind`;
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(ready); await sleep(300); };
  const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const click = (q) => ev(`(document.querySelector(${J(q)})?.click(), true)`);
  const pick = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await click(`#threads .thread[data-thread="${id}"]`); await until(`document.querySelector('#threads .thread[data-thread="${id}"]')?.classList.contains("on")`); await sleep(150); };
  const key = async (key, code, vk, modifiers = 0, text) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, modifiers }); };
  const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }) });
  /** The link in the chat with these words: scrolled into view, and where it is. */
  const link = (words) => `[...document.querySelectorAll("#log .msg-link")].find((x) => x.textContent === ${J(words)})`;
  const place = (words) => ev(`(() => { const l = ${link(words)}; if (!l) return null; const b = l.getBoundingClientRect(), L = document.querySelector("#log").getBoundingClientRect(); if (b.top < L.top || b.bottom > L.bottom) l.scrollIntoView({ block: "center" }); const r = l.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const press = async (words) => { await until(`!!${link(words)}`); await place(words); await sleep(120); const p = await place(words); await mouse("mouseMoved", p.x, p.y); await mouse("mousePressed", p.x, p.y); await mouse("mouseReleased", p.x, p.y); };
  const look = () => ev(`(() => { const L = document.querySelector("#log"), b = L.getBoundingClientRect(), m = document.querySelector(".msg-here"), r = m?.getBoundingClientRect(), t = document.querySelector("#toast");
    return { top: Math.round(L.scrollTop), room: L.scrollHeight - L.clientHeight, chat: new URLSearchParams(location.search).get("chat"), mark: m ? m.innerText.slice(0, 60) : null, inView: !!r && r.height > 0 && r.top >= b.top - 1 && r.top < b.bottom - 10, toast: t.hidden ? "" : t.textContent, entries: history.length, focus: document.activeElement === m }; })()`);
  /** The message with these words marked, in the chat's box. */
  const marked = async (words, ms = 15000) => { const t = Date.now(); let l; do { l = await look(); if (l.mark?.includes(words) && l.inView) return l; await sleep(40); } while (Date.now() - t < ms); return { ...l, never: true }; };
  const inView = (words) => `(() => { const L = document.querySelector("#log").getBoundingClientRect(); return [...document.querySelectorAll("#log .user, #log .msg")].some((e) => { const r = e.getBoundingClientRect(); return e.innerText.includes(${J(words)}) && r.top >= L.top - 1 && r.top < L.bottom - 10; }); })()`;
  const still = async (f = look) => { let a = JSON.stringify(await f()); for (let i = 0; i < 60; i++) { await sleep(120); const b = JSON.stringify(await f()); if (a === b) break; a = b; } return JSON.parse(a); };
  const topOf = () => ev(`Math.round(document.querySelector("#log").scrollTop)`);

  // ---- this browser's chats put in its store, and the host paired
  await send("Page.navigate", { url: `${origin}/agents/connect/` });
  await until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`);
  await ev(`(async () => {
    localStorage.clear(); sessionStorage.clear(); localStorage.setItem("sb-ui", "next");
    sessionStorage.setItem("sagebrush-agents-current-v1", "mine");
    for (const d of ["sagebrush-agents-chats", "sagebrush-host-device-v1"]) await new Promise((r) => { const q = indexedDB.deleteDatabase(d); q.onsuccess = q.onerror = q.onblocked = () => r(); });
    const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-agents-chats", 1); q.onupgradeneeded = () => { q.result.createObjectStore("threads", { keyPath: "id" }); q.result.createObjectStore("meta", { keyPath: "key" }); }; q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
    await new Promise((r, no) => { const tx = db.transaction("threads", "readwrite"); for (const t of ${J(CHATS)}) tx.objectStore("threads").put({ id: t.id, rev: 1, at: 1, json: JSON.stringify(t) }); tx.oncomplete = r; tx.onerror = () => no(tx.error); });
    db.close();
  })()`);
  await go(`${origin}/agents/?speed=20&chat#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`);
  await click("dialog[open] .sb-yes");
  await until(`!!document.querySelector("#threads .thost .conn.on") && !!document.querySelector('#threads .thread[data-thread="${LONG}"]')`);
  await pick(LONG);
  await until(`!!${link("ten")}`, 60000);
  await still();

  // ---- how one is drawn
  const drawn = await ev(`[...document.querySelectorAll("#log .msg-link")].map((a) => [a.textContent, a.dataset.message, a.hasAttribute("href"), a.childElementCount, [...a.attributes].map((x) => x.name).sort().join()])`);
  ok("ML-draws", drawn.length === 9 && drawn.every((d) => !d[2] && !d[3] && d[4] === "class,data-message,role,tabindex") && drawn.at(-1)[0] === "message" && drawn.at(-1)[1] === `message:${LONG}/p13`, "a link to a message: its words alone, no address of the web's, nothing else on it", drawn);
  const last = await ev(`document.querySelector('#log .turn:last-of-type')?.innerText ?? ""`);
  ok("ML-untrusted", ["quote", "dots", "js"].every((w) => last.includes(w)) && (await ev(`!window.__bad && ![...document.querySelectorAll("#log .turn:last-of-type a")].some((a) => /quote|dots|js/.test(a.textContent)) && !document.querySelector('#log .turn:last-of-type img')`)), "an address that isn't one: the words, and no link", last);

  // ---- near, and Back
  // (all of the chat drawn, what's far up in it too: where the person was is read off the log's scroll)
  // (all of it here: it opens at its end, and the rest comes as one goes up)
  await until(`(/Question 1:/.test(document.querySelector("#log > .user")?.textContent ?? "") && !document.querySelector("#log .status.above")) || (document.querySelector("#log").scrollTop = 0, false)`, 60000);
  await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`);
  await place("near"); await sleep(150);
  const t0 = await topOf(), e0 = (await look()).entries;
  await press("near");
  const near = await marked(`Question ${N - 2}`);
  ok("ML-near", !near.never && near.focus && near.chat === LONG, "a click: the message in view, marked and with the focus", near);
  ok("ML-mark-goes", await seen(`!document.querySelector(".msg-here")`, 5000), "…its mark goes by itself");
  ok("ML-entry", (await look()).entries === e0 + 1, "…as one new entry of the tab's history");
  await ev(`(history.back(), true)`);
  ok("ML-back", await seen(`Math.abs(document.querySelector("#log").scrollTop - ${t0}) <= 2`, 3000), "Back: where the person was", [t0, await topOf()]);
  await sleep(1700);

  // ---- far back, from a place in the middle of what's shown
  await ev(`(document.querySelector("#log").scrollTop -= 90, true)`);
  await sleep(150);
  const t1 = await topOf();
  await press("ten");
  const ten = await marked("script");
  ok("ML-far", !ten.never && ten.top < ten.room / 20, `a message ${2 * (N - 10)} messages back`, ten);
  await sleep(2000);
  ok("ML-far-stays", await ev(inView("script <img")), "…and it stays in view", await look());
  await ev(`(history.back(), true)`);
  ok("ML-far-back", await seen(`Math.abs(document.querySelector("#log").scrollTop - ${t1}) <= 2`, 5000), "Back: the same place, to the pixel or two", [t1, await topOf()]);
  await sleep(1700);
  await ev(`(history.forward(), true)`);
  ok("ML-forward", !(await marked("script")).never, "Forward: the message again");
  await ev(`(history.back(), true)`);
  await sleep(1700);
  await press("answer");
  ok("ML-answer", !(await marked("Answer 20, short")).never, "one of an agent's messages");
  await ev(`(history.back(), true)`); await sleep(1700);
  await press("bare");
  ok("ML-bare", !(await marked("Question 12")).never, "an address with no chat: in the chat it's written in");
  await ev(`(history.back(), true)`); await sleep(1700);

  // (a picture or math above it, drawn a moment later, in a browser that doesn't hold the place itself)
  await ev(`(document.querySelector("#log").style.overflowAnchor = "none", true)`);
  await press("bare");
  await marked("Question 12");
  const y = `Math.round(document.querySelector(".msg-here")?.getBoundingClientRect().top ?? -1)`, y0 = await ev(`(() => { const y = ${y}, d = document.createElement("div"), m = document.querySelector(".msg-here"); d.id = "late-one"; d.style.height = "300px"; m.before(d); return y; })()`);
  await sleep(300);
  const y1 = await ev(y);
  ok("ML-holds", y0 > 0 && Math.abs(y1 - y0) <= 2, "what's above it drawn a moment later: it stays in its place", [y0, y1]);
  await ev(`(document.querySelector("#late-one")?.remove(), document.querySelector("#log").style.overflowAnchor = "", history.back(), true)`); await sleep(1700);

  // ---- gone, and a chat that isn't here
  const g0 = await still();
  await press("gone");
  ok("ML-gone", await seen(`!document.querySelector("#toast").hidden && /isn't in its chat any more/.test(document.querySelector("#toast").textContent)`, 3000), "a message that isn't there: it says so", await look());
  await press("nochat");
  ok("ML-no-chat", await seen(`/a chat this browser doesn't have/.test(document.querySelector("#toast").textContent)`, 3000), "…and one in a chat that isn't here");
  const g1 = await look();
  ok("ML-gone-stays", g1.top === g0.top && g1.entries === g0.entries && g1.chat === g0.chat && !g1.mark, "…and nothing moved", { g0, g1 });

  // ---- what it names, beside it
  const peek = `(() => { const p = document.querySelector("#msg-peek"); return p && !p.hidden ? { text: p.innerText, kids: p.querySelectorAll("img, a, script, i").length, h: p.offsetHeight, top: Math.round(p.getBoundingClientRect().top), room: document.querySelector("#log").scrollHeight } : null; })()`;
  const h0 = await ev(`document.querySelector("#log").scrollHeight`);
  let p = await place("ten");
  await mouse("mouseMoved", 5, 5); await mouse("mouseMoved", p.x, p.y);
  await until(`!!${peek}`, 5000);
  const k1 = await ev(peek);
  await shot("peek");
  ok("ML-peek", /^You /.test(k1.text) && /\d{1,2}:\d\d/.test(k1.text) && k1.text.includes("run the <b>tell</b> script <img src=x") && k1.kids === 0 && k1.room === h0 && !(await ev("window.__bad")), "pointed at: who, when and its first words, as text, and the chat doesn't move", k1);
  p = await place("far");
  await mouse("mouseMoved", p.x, p.y);
  await until(`/Another one/.test(${peek}?.text)`, 5000);
  const k2 = await ev(peek);
  ok("ML-peek-other", k2.h === k1.h && !/numbat/.test(k2.text), "of a chat not read here yet: the chat's name, in the same room, its host not asked", k2);
  await mouse("mouseMoved", 5, 5);
  ok("ML-peek-goes", await seen(`!${peek}`, 2000), "…and it goes with the pointer");

  // ---- the keyboard
  await ev(`(${link("near")}.focus(), true)`);
  await key("Tab", "Tab", 9);
  ok("ML-key-peek", (await ev(`document.activeElement.textContent`)) === "ten" && (await seen(`/run the/.test(${peek}?.text) && document.activeElement.getAttribute("aria-describedby") === "msg-peek"`, 3000)), "Tab goes to one, and what it names shows", await ev(peek));
  await key("Enter", "Enter", 13, 0, "\r");
  const kt = await marked("script");
  ok("ML-key", !kt.never && kt.focus && !(await ev(peek)), "Enter: there, with the focus", kt);
  await ev(`(history.back(), true)`); await sleep(1700);

  // ---- another chat, on a host, never opened here and far back; and Back after a reload
  await pick("mine");
  await still();
  await ev(`(document.querySelector("#log").scrollTop -= 60, true)`); await sleep(100);
  const t2 = await topOf();
  await press("host");
  const far = await marked("the numbat plan", 20000);
  ok("ML-other", !far.never && far.chat === FAR, "one in a host's chat never opened here: its chat shown, at the message", far);
  const part = await ev(`window.__sbFind.past()`);
  ok("ML-other-part", part?.shown && part.chat === FAR && part.to < part.last - 500, "…with only what's around it read, as a result of Search chats opens", part);
  await sleep(1700);
  ok("ML-other-stays", await ev(inView("the numbat plan")), "…it stays there as more is read above and below it", await look());
  const from = () => ev(`(() => { const l = ${link("first")}; return l ? Math.round(l.getBoundingClientRect().top) : null; })()`);
  await place("first"); await sleep(300);
  const f0 = await from();
  await press("first");
  ok("ML-from-part", !(await marked("the first one")).never, "from there, a link to another chat");
  await ev(`(history.back(), true)`);
  ok("ML-part-back", await seen(`new URLSearchParams(location.search).get("chat") === "${FAR}" && Math.abs((${link("first")})?.getBoundingClientRect().top - ${f0}) <= 3`, 10000), "…and Back to that place far back", { f0, now: await from(), l: await look(), past: await ev(`window.__sbFind.past()`), state: await ev(`history.state`) });
  await sleep(1700);
  // (the page reloaded there: nothing of that chat's far back is loaded any more, and its host is slow with the whole of
  //  it, read 500 events at a time)
  await place("first"); await sleep(300);
  const f1 = await from();
  await press("first");
  await marked("the first one");
  await send("Page.reload"); await sleep(400); await until(ready);
  await until(`new URLSearchParams(location.search).get("chat") === "mine"`);
  let whole; const slowly = new Promise((r) => (whole = r));
  at["chat.events"] = (raw) => (raw?.conversation === FAR && raw.max >= 500 ? slowly.then(() => undefined) : undefined);
  await ev(`(history.back(), true)`);
  ok("ML-part-back-reload", await seen(`new URLSearchParams(location.search).get("chat") === "${FAR}" && Math.abs((${link("first")})?.getBoundingClientRect().top - ${f1}) <= 3`, 10000), "…also after a reload in between, the chat not read whole for it", { f1, now: await from(), l: await look(), past: await ev(`window.__sbFind.past()`) });
  delete at["chat.events"];
  whole();
  await sleep(1700);
  await ev(`(history.back(), true)`);
  ok("ML-other-back", await seen(`new URLSearchParams(location.search).get("chat") === "mine" && Math.abs(document.querySelector("#log").scrollTop - ${t2}) <= 2`, 5000), "Back: the chat it was clicked in, at its place", [t2, await look()]);
  await sleep(1700);
  await press("host");
  await marked("the numbat plan");
  await send("Page.reload"); await sleep(400); await until(ready);
  await until(`new URLSearchParams(location.search).get("chat") === "${FAR}" && !!${link("this")}`);
  await still();
  await press("this");
  ok("ML-reload", !(await marked("Question 30", 40000)).never, "after a reload: a link still goes to its message");
  await ev(`(history.go(-2), true)`);
  ok("ML-reload-back", await seen(`new URLSearchParams(location.search).get("chat") === "mine" && Math.abs(document.querySelector("#log").scrollTop - ${t2}) <= 2`, 8000), "…and Back to the place left before it", [t2, await look()]);
  await sleep(1700);

  // ---- a chat still being read: waited for, unless the person goes on
  let free, held = new Promise((r) => (free = r));
  at["chat.events"] = (raw) => (raw?.conversation === SLOW ? held.then(() => undefined) : undefined);
  await press("slow");
  ok("ML-looking", await seen(`/Looking for that message/.test(document.querySelector("#toast").textContent) && !document.querySelector("#toast").hidden`, 5000), "a slow host: it says it's looking");
  free();
  const slow = await marked("Question 5:");
  ok("ML-found-late", !slow.never && !slow.toast, "…and goes there once it's read", slow);
  await ev(`(history.back(), true)`); await sleep(1700);

  held = new Promise((r) => (free = r));
  at["chat.events"] = (raw) => (raw?.conversation === LATE ? held.then(() => undefined) : undefined);
  await press("late");
  await until(`/Looking for that message/.test(document.querySelector("#toast").textContent) && !document.querySelector("#toast").hidden`, 5000);
  await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 800, y: 400, deltaX: 0, deltaY: 30 });
  await seen(`document.querySelector("#toast").hidden`, 2000);
  free();
  await sleep(500);
  const l0 = await marked("Question 5:", 1500);
  ok("ML-cancel", l0.never && l0.chat === "mine" && !(await ev(inView("Question 5:"))), "the person does something else meanwhile: they aren't taken there after all", l0);
  ok("ML-cancel-quiet", !l0.toast, "…and nothing is said of it", l0.toast);

  // (slow to say where it is: the chat shown stays)
  held = new Promise((r) => (free = r));
  at["chat.place"] = () => held.then(() => undefined);
  await press("old");
  await until(`/Looking for that message/.test(document.querySelector("#toast").textContent) && !document.querySelector("#toast").hidden`, 5000);
  await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 800, y: 400, deltaX: 0, deltaY: 30 });
  await until(`document.querySelector("#toast").hidden`, 2000);
  free();
  await sleep(1500);
  const l1 = await look();
  ok("ML-cancel-place", l1.chat === "mine" && !l1.toast, "…nor to its chat, where its host was slow to say where it is", l1);

  // ---- gone from a host's chat not read here before: said once that's read
  await until(`document.querySelector("#toast").hidden`);
  await press("unread");
  ok("ML-unread-gone", await seen(`!document.querySelector("#toast").hidden && /isn't in its chat any more/.test(document.querySelector("#toast").textContent)`, 8000), "a message gone from a host's chat not read here before: said, once it's read", await look());
  await ev(`(history.back(), true)`); await sleep(1700);
  await until(`!!${link("old")}`);

  // ---- a host too old to say where a message is
  at["chat.place"] = () => ({ error: { code: -32601, message: "no method" } });
  await press("old");
  const old = await marked("Question 9:", 25000);
  ok("ML-old-host", !old.never && old.chat === OLD, "a host too old to say where a message is: its chat is read whole, and it goes there", old);
  await ev(`(history.back(), true)`); await sleep(1700);
  await until(`document.querySelector("#toast").hidden`);
  await press("oldgone");
  ok("ML-host-gone", await seen(`!document.querySelector("#toast").hidden && /isn't in its chat any more/.test(document.querySelector("#toast").textContent)`, 5000), "…and one that isn't in it: said");
  delete at["chat.place"];
  await pick("mine");

  // ---- within a turn, a message said while it ran, and in the Turns view
  await press("part");
  ok("ML-part", !(await marked("the second of its messages")).never, "one of the several messages of a turn");
  await ev(`(history.back(), true)`); await sleep(1700);
  await press("steer");
  ok("ML-steer", !(await marked("steered in")).never, "one the person said while a turn ran");
  await ev(`(history.back(), true)`); await sleep(1700);
  await press("inturns");
  const it = await marked("two");
  ok("ML-turns", !it.never && it.chat === "turns" && (await ev(`window.__sbFind.openTurn()`)) === "u:k2", "a chat shown by turns: the turn that holds it opened", it);
  await pick("mine");
  await until(`document.querySelector("#toast").hidden`);
  await press("lost");
  ok("ML-lost", await seen(`/isn't in its chat any more/.test(document.querySelector("#toast").textContent)`, 3000) && (await look()).chat === "mine", "one gone from another chat of this browser's: said, and that chat isn't opened", await look());

  // ---- Copy link
  await ev(`(navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }, true)`);
  const copied = async (sel) => { await ev(`(window.__copied = null, document.querySelector(${J(sel)}).click(), true)`); await until(`!!window.__copied`, 3000); return ev(`window.__copied`); };
  const c1 = await copied("#log .user > .link-msg"), c2 = await copied("#log .turn > .link-msg"), c3 = await copied("#log .inline-steer > .link-msg");
  const web = (at, chat = "mine") => `${origin}/agents/?chat=${chat}&msg=${at}`;
  ok("ML-copy", c1 === web("u1"), "Copy link, on the person's message: its web address", c1);
  ok("ML-copy-turn", c2 === web("t1") && c3 === web("s1"), "…on an agent's, and on one said while it ran", [c2, c3]);
  await ev(`(() => { const m = document.querySelector('#log .turn [data-part="1"]'), r = document.createRange(); r.selectNodeContents(m); getSelection().removeAllRanges(); getSelection().addRange(r); return true; })()`);
  const c4 = await copied("#log .turn > .link-msg");
  ok("ML-copy-part", c4 === web(`t1/${partKey("b")}`), "…with words of one of a turn's messages selected: that one", c4);

  // ---- opened from the address bar
  const bar = async (url) => { await go(`${origin}/agents/connect/`).catch(notYet); const n = await ev("history.length"); await go(url); return n; };
  {
    const n = await bar(c4), at = await marked("the second of its messages");
    ok("ML-bar", !at.never && at.chat === "mine" && at.entries === n + 1 && !(await ev("location.search")).includes("msg="), "the copied address in the address bar: the page opens at that message, one entry of the history", { at, n, search: await ev("location.search") });
    await bar(web("p7", FAR));
    const far = await marked("the numbat plan");
    ok("ML-bar-host", !far.never && far.chat === FAR, "…in a host's chat, far back", far);
    await bar(web("nosuch"));
    ok("ML-bar-gone", await seen(`/isn't in its chat any more/.test(document.querySelector("#toast").textContent)`, 5000) && (await look()).chat === "mine", "…one that's gone: its chat, and it's said", await look());
    await bar(web("p1", chatId(99)));
    ok("ML-bar-no-chat", await seen(`/^The chat this link names isn't on any computer/.test(document.querySelector("#toast").textContent)`, 5000), "…a chat none of its hosts has: said once they have answered", await look());
    await bar(web("u1", "nochathere"));
    ok("ML-bar-no-chat-here", await seen(`/^The chat this link names isn't in this browser/.test(document.querySelector("#toast").textContent)`, 1000), "…one that is no host's: at once", await look());
    await go(`${origin}/agents/?speed=20&chat=mine`);
    await ev(`(navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }, true)`);
  }

  // ---- given to an agent: pasted in the box, sent as it is, and read by it
  await pick(PLAIN);
  await until(`/Question 1/.test(document.querySelector("#log").innerText)`);
  const c5 = await copied("#log .user > .link-msg");
  const paste = (sel) => ev(`(() => { const x = document.querySelector(${J(sel)}); x.focus(); const dt = new DataTransfer(); dt.setData("text/plain", ${J(c5)}); if (x.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })) && "value" in x) document.execCommand("insertText", false, ${J(c5)}); return true; })()`);
  const sentLast = () => (H.chats.get(PLAIN).after(0, 1e6).filter((e) => e.method === "chat.message").at(-1)?.params.text);
  await ev(`(document.querySelector("#editor .mb-block")?.click(), true)`);
  await until(`!!document.querySelector("#editor textarea")`);
  await paste("#editor textarea");
  await key("Enter", "Enter", 13, 8, "\r");
  await seen(`[...document.querySelectorAll("#log .user .msg-link")].length === 1`);
  ok("ML-paste", sentLast()?.trim() === c5 && (await ev(`document.querySelector("#log .user .msg-link")?.dataset.message`)) === `message:${PLAIN}/p1`, "pasted into the message box: sent as it was copied, and drawn as a link in the chat", [c5, sentLast()]);
  const read = await H.tools.call(PLAIN, "find_message", { link: sentLast() });
  ok("ML-agent-reads", !read.isError && /> Question 1: /.test(read.text), "…and the agent's find_message reads the message it names", read);
  await until(`!document.querySelector("#log .turn .status:not(.done) .spinner")`, 15000);
  await seen(`/stub reply/.test([...document.querySelectorAll("#log .turn")].at(-1)?.innerText)`);
  const agents = await H.tools.call(PLAIN, "find_message", { words: "stub reply" });
  const its = /message:\S+?(?=,)/.exec(agents.text)?.[0], drawnIt = await ev(`(async () => { const b = [...document.querySelectorAll("#log .turn")].at(-1); return b?.innerText ?? ""; })()`);
  ok("ML-agent-link", its?.startsWith(`message:${PLAIN}/t`) && /stub reply/.test(drawnIt), "the link an agent is given for its own message", [agents.text, drawnIt]);
  const w = H.chats.send(PLAIN, { id: "mgiven", text: `look at [your words](${its})` });
  await until(`!!${link("your words")}`);
  await until(`[...document.querySelectorAll("#log .turn")].at(-1).querySelector(".status.done")`, 15000);
  await still();
  await press("your words");
  ok("ML-agent-link-goes", !(await marked("stub reply")).never, "…goes to it in the page", [w, await look()]);

  const start = async () => { H = startHost({ ...hostOpts, port: hostPort }); await go(`${origin}/agents/?speed=20&chat=mine`); await until(`!!document.querySelector("#threads .thost .conn.on")`, 60000); };

  // ---- a new title, and the host stopped
  H.chats.set(FAR, { title: "Renamed" });
  await pick("mine");
  await still();
  await press("host");
  ok("ML-renamed", !(await marked("the numbat plan")).never, "its chat has another title now: the same message");
  // (all of it here: only its end is, when a chat is just opened)
  await ev(`(navigator.clipboard.write = async (l) => { window.__copied = await (await l[0].getType("text/plain")).text(); }, window.__copied = null, document.querySelector("#copychat").click(), true)`);
  await until(`/the numbat plan/.test(window.__copied ?? "")`, 15000);
  await sleep(1500); // (its copy kept)
  H.stop();
  await pick("mine");
  await until(`!document.querySelector("#threads .thost .conn.on")`);
  await press("host");
  ok("ML-offline", !(await marked("the numbat plan")).never, "its host stopped: a chat that's all here still goes to it");

  await send("Page.navigate", { url: `${origin}/agents/?chat=${chatId(99)}&msg=p1` });
  const away = await seen(`/It may be on a computer that isn't connected now: lab box\\.$/.test(document.querySelector("#toast")?.textContent)`, 20000);
  ok("ML-bar-offline", away, "the address of a chat this browser never had, its host stopped: that it may be there", await look());
  await until(ready);

  await go(`${origin}/agents/?speed=20&chat=mine`);
  await press("host");
  const kept = await marked("the numbat plan", 4000);
  ok("ML-offline-kept", !kept.never && kept.chat === FAR, "…also after a reload, from the copy this browser keeps", kept);
  await start();
  await pick(PLAIN);
  await until(`!!${link("your words")}`);
  const over = await ev(`(() => { const l = ${link("your words")}; l.scrollIntoView({ block: "center" }); const u = l.closest(".user"), t = l.getBoundingClientRect(); return [...u.querySelectorAll(".copy-msg")].map((b) => { const r = b.getBoundingClientRect(); return r.bottom <= t.top + 3 || r.top >= t.bottom - 3 || r.left >= t.right || r.right <= t.left; }); })()`);
  ok("ML-clear", over.length === 4 && over.every(Boolean), "a message's buttons don't lie over a link in it", over);
  await shot("buttons");
  H.stop();

  // ---- on a phone
  await size(390, 800, true);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await go(`${origin}/agents/?speed=20&chat=mine`);
  await until(`!!${link("part")}`);
  await shot("phone");
  const wide = await ev(`document.documentElement.scrollWidth <= innerWidth && document.querySelector("#log").scrollWidth <= document.querySelector("#log").clientWidth`);
  ok("ML-phone", wide, "on a phone: nothing wider than the screen");
  await place("part"); await sleep(120);
  const under = await place("part"), top = await ev(`(() => { const l = ${link("part")}, e = document.elementFromPoint(${under.x}, ${under.y}); return e === l || l.contains(e) ? "" : e?.className || e?.tagName; })()`);
  await press("part");
  const went = await marked("the second of its messages");
  ok("ML-phone-goes", !top && !went.never, "…nothing lies over the link, and a tap goes there", { over: top, went });
  await shot("phone-there");
  // (a file lies over the whole chat there: going to a message puts it away, from a result of Search chats and from a link
  //  in another chat; it stays among the chat's files)
  const over1 = `!!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("#artifacts")`, notCovered = async (words) => { const m = await marked(words, 6000); return { ...m, over: await ev(over1) }; };
  for (const [w, h] of [[390, 800], [360, 740]]) {
    await size(w, h, true); await pick("mine");
    const file = async () => { await click("#arts-top"); await until(`!!document.querySelector(".arts-item")`); await click(".arts-item"); await until(over1); };
    const hit = async () => {
      await ev(`(window.__sbFind.search().open || document.querySelector(".sb-cs-btn").click(), true)`); await until(`!!document.querySelector('.sb-cs input[type=search]')`);
      await ev(`(() => { const i = document.querySelector('.sb-cs input[type=search]'); i.value = "filler 17"; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
      await until(`!!document.querySelector('.sb-cs-group[data-chat="mine"] .sb-cs-hit')`); await ev(`(document.querySelector('.sb-cs-group[data-chat="mine"] .sb-cs-hit').click(), true)`);
      const there = await seen(`${inView("filler 17")} && !(${over1}) && !document.body.classList.contains("nav-open")`, 6000); return { there, over: await ev(over1) };
    };
    await file(); const same = await hit();
    await file(); await pick("other"); const other = await hit();
    ok(`ML-phone-file-search-${w}`, same.there && other.there, `${w} px, a file over the chat: a search result shows its message, in this chat and from another`, { same, other });
    await file(); await pick("other"); await press("there"); const l = await notCovered("the first one");
    ok(`ML-phone-file-link-${w}`, !l.never && !l.over, `${w} px: so does a link from another chat`, l);
    await file(); ok(`ML-phone-file-kept-${w}`, await ev(`/a note/.test(document.querySelector("#artifacts").innerText)`), `${w} px: the file is still there to open`);
    await click("#close"); await until(`!(${over1})`);
  }
  await shot("phone-file");
  await size(1500);

  // ---- the classic page has none of it
  await ev(`(localStorage.removeItem("sb-ui"), true)`);
  // (it keeps its chats in a place of its own)
  await send("Page.navigate", { url: `${origin}/agents/connect/` });
  await until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`);
  await ev(`(localStorage.setItem("sagebrush-agents-preview-v1", ${J(JSON.stringify({ threads: CHATS, current: "mine" }))}), true)`);
  await send("Page.navigate", { url: `${origin}/agents/?ui=classic&speed=20` });
  await until(`/inturns/.test(document.querySelector("#log")?.innerText)`);
  ok("ML-classic", await ev(`/inturns/.test(document.querySelector("#log").innerText) && !document.querySelector(".msg-link, .link-msg")`), "the classic page: neither the links nor Copy link");

  ok("ML-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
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
