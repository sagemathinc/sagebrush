// ci: web-artifacts-hosts.1 order=97 runner=bun chrome
// Search chats over the chats on the person's hosts (page/host-search.ts, the next UI), in headless Chromium against the
// assembled host (host/src/main.ts) with chats made on its disk beforehand (host/test/synth-chats.mjs): what this browser
// keeps of them is found at once, with the host slow or stopped; the host's own search joins the list without moving
// what's in it; a host that's away or too old says so on its line.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-search.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { chatId, synthChat, turnEvents } from "../../host/test/synth-chats.mjs";
import { titleFrom } from "../workspace/agent-chat/title.ts";
import { hostSearch, KEEP_MAX } from "./page/host-search.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : ""}`);
};

// ---- what's read of the kept chats: at most KEEP_MAX characters, those seen last first, however often the box is opened
{
  const rows = [], big = 6_000_000, add = (i, size = big) => rows.push({ host: "h", chat: `c${i}`, at: i, size });
  let most = 0, asked = 0;
  const S = hostSearch({ list: async () => [...rows], get: async (_h, chat) => { asked++; most = Math.max(most, S.size()); const r = rows.find((x) => x.chat === chat); return { thread: { entries: [{ kind: "user", id: "u", text: `word${r.at} `.padEnd(r.size, "x") }], artifacts: [] } }; } });
  const host = { id: "h", name: "h", get chats() { return rows.map((r) => ({ id: r.chat, title: r.chat, updated: r.at })); }, open: () => undefined, away: () => false };
  const open = async () => { asked = 0; const [p] = S.places(() => [host]); await p.ready(); most = Math.max(most, S.size()); const has = rows.filter((r) => p.here(`word${r.at} `, {}).hits.length).map((r) => r.at); S.closed(); return has.join(); };
  for (let i = 1; i <= 10; i++) add(i);
  const got = [await open()];
  for (const from of [11, 16]) { for (let i = from; i < from + 5; i++) add(i); got.push(await open(), S.size()); }
  ok("HS-room", most <= KEEP_MAX && got.join("|") === `1,2,3,4,5,6,7,8,9,10|6,7,8,9,10,11,12,13,14,15|${KEEP_MAX}|11,12,13,14,15,16,17,18,19,20|${KEEP_MAX}`, "the kept chats read for a search never go over their room; those seen last stay", { most, got });
  const again = await open(), n = asked;
  add(21, KEEP_MAX + 1); add(22, 10);
  const one = await open();
  ok("HS-room-one", again === "11,12,13,14,15,16,17,18,19,20" && n <= 1 && one === "12,13,14,15,16,17,18,19,20,22" && S.size() <= KEEP_MAX, "…opened again with nothing new, they aren't read again; one that is too much alone leaves the others there", { again, n, one, size: S.size() });
  S.places(() => []); S.drop();
}

// ---- a chat's name: found where the person gave it (or nothing here tells), not where it repeats a message
{
  const thread = (title, ...texts) => ({ id: title, title, entries: texts.map((text, i) => ({ kind: "user", id: `u${i}`, text, mode: "sent", time: i })), artifacts: [], applied_seq: 0 });
  const kept = { given: thread("Geometry lab", "count triangles"), made: thread("Geometry notes", "Geometry notes"), later: thread("Geometry later", "hi", "Geometry later") }, open = { shown: thread("Geometry shown", "Geometry shown"), named: thread("Geometry named", "count squares") };
  let chats = Object.entries({ ...kept, ...open, unseen: { title: "Geometry unseen" }, blank: { title: "" } }).map(([id, t], i) => ({ id, title: t.title, updated: i }));
  const all = chats, S = hostSearch({ list: async () => Object.keys(kept).map((chat) => ({ host: "h", chat, at: 1, size: 1 })), get: async (_h, chat) => ({ thread: kept[chat] }) });
  const answers = { index: { result: { hits: [] } }, old: { error: { code: -32601, message: "no method" } } };
  let answer = answers.index;
  const host = () => ({ id: "h", name: "h", chats, open: (id) => open[id], away: () => false, connect: async () => { chats = all; return true; }, call: async () => answer });
  const names = (r) => r.hits?.filter((h) => h.field === "title").map((h) => h.chat).sort().join();
  const [p] = S.places(() => [host()]);
  await p.ready();
  const here = names(p.here("geometry", {})), asked = await p.ask("geometry", {}), index = names(p.names("geometry", {}));
  chats = [];
  const [q] = S.places(() => [host()]), before = names(q.here("geometry", {})), listed = (await q.ask("geometry", {}), names(q.names("geometry", {})));
  answer = answers.old;
  const old = await q.ask("geometry", {}), oldHere = names(p.here("geometry lab", {}));
  ok("HS-names", here === "given,named,unseen" && index === here && !names(asked), "a host's chat is found by the name the person gave it, in what's here and in its host's answer; one named by its own message isn't listed twice", { here, index });
  ok("HS-names-listed", before === "" && listed === "given,named,unseen", "…also where this browser had no list of its chats until the host answered", { before, listed });
  ok("HS-names-old", old.none === "old" && oldHere === "given", "…and by a host too old to be asked, from what's here", { old, oldHere });
  S.places(() => []); S.drop();
}

// ---- an agent's name for messages: found with its @ and without, however much else has the word
{
  const chats = Array.from({ length: 400 }, (_, i) => ({ id: `c${i}`, title: `about claude-7, part ${i}`, updated: 1000 - i, ...(i > 390 ? { handle: `claude-${i - 391}` } : {}) }));
  const S = hostSearch({ list: async () => [], get: async () => null }), [p] = S.places(() => [{ id: "h", name: "h", chats, open: () => undefined, away: () => false }]);
  await p.ready();
  const its = (r) => r.hits.filter((h) => h.field === "name").map((h) => `${h.chat} ${h.snippet.text}`).join();
  const got = [p.here("claude-7", {}), p.names("claude-7", {}), p.here("@claude-7", {}), p.here("CLAUDE-7", { matchCase: true })].map(its);
  ok("HS-called", got[0] === "c398 @claude-7" && got[1] === got[0] && got[2] === got[0] && got[3] === "" && p.called().get("c398") === "@claude-7" && p.called().size === 9, "an agent is found by its name for messages, also below 300 chats that have the word", got);
  S.places(() => []); S.drop();
}

// ---- the nearest name first, however many there are; also one that is just its chat's title, and not one that nobody uses
{
  const chats = [...Array.from({ length: 400 }, (_, i) => ({ id: `t${i}`, title: `other ${i}`, updated: 1000 - i, handle: `fox-test-${i}`, tags: ["t"] })), { id: "fox", title: "fox", updated: 1, handle: "fox", tags: ["t"] }, { id: "own", title: "Red fox", updated: 2, handle: "red-fox" }];
  const S = hostSearch({ list: async () => [], get: async () => null }), [p] = S.places(() => [{ id: "h", name: "h", chats, open: () => undefined, away: () => false }]);
  await p.ready();
  const got = ["fox", "@fox"].flatMap((q) => [p.here(q, {}), p.names(q, {})]).map((r) => [r.hits.length, r.more, ...r.hits.slice(0, 3).map((h) => h.snippet.text)].join());
  ok("HS-called-first", got.every((x) => x === "300,true,@fox,@fox-test-0,@fox-test-1"), "of 401 names, the one called just that is found first, also where its title is the same", got);
  const one = new Set(["fox", "own", "t399"]), its = p.names("fox", {}, one);
  ok("HS-called-once", its.hits.map((h) => `${h.chat} ${h.field}`).join() === "fox name,t399 name,own title" && !p.called().has("fox"), "a name that is its title is listed once, and one nobody has used isn't searched", its.hits.map((h) => `${h.chat} ${h.field}`));
  S.places(() => []); S.drop();
}

// ---- the chats never opened here, whose names only their host's messages can tell of
{
  const id = (c) => c.repeat(16), said = { [id("a")]: "Cobalt notebook", [id("b")]: "hello\nCobalt *notebook* of the long winter, with every page of it numbered by hand", [id("c")]: "is this the Cobalt notebook?", [id("d")]: "Cobalt notebook" };
  const chats = [{ id: id("a"), title: "Cobalt notebook", updated: 4 }, { id: id("b"), title: titleFrom(said[id("b")]).title, updated: 3 }, { id: id("c"), title: "Cobalt", updated: 2 }, { id: id("d"), title: "Cobalt notebook", updated: 1 }];
  const reads = [], hit = (c, i) => ({ conversation: c, entry: `m${i}`, seq: 7, t: i, kind: "user", field: "text", n: 1, snippet: { text: said[c].slice(0, 60), start: 0, end: 6 } });
  const S = hostSearch({ list: async () => [], get: async () => null });
  const call = async (m, q) => { if (m === "chat.search") return { result: { hits: Object.keys(said).map(hit) } }; reads.push([q.conversation[0], q.after, q.max].join()); return q.conversation === id("d") ? { timeout: true } : { result: { events: [{ seq: 7, method: "chat.message", params: { text: said[q.conversation] } }] } }; };
  const [p] = S.places(() => [{ id: "h", name: "h", chats, open: () => undefined, away: () => false, connect: async () => true, call }]), names = () => p.names("cobalt", {}).hits.map((h) => h.chat[0]).sort().join();
  await p.ready();
  const before = names(), r = await p.ask("cobalt", {}), after = names(), n = reads.length;
  await p.ask("cobalt", {});
  ok("HS-names-told", before === "a,b,c,d" && after === "c,d" && r.hits.length === 4, "a chat never opened here whose name was made of its message: the message alone once its host found it; one the person named stays, and one whose host didn't say", { before, after });
  ok("HS-names-told-once", n === 4 && reads.length === 5 && reads.slice(0, 4).sort().join(" ") === "a,6,1 b,6,1 c,6,1 d,6,1", "…that message read by itself, and only once", reads);
  S.places(() => []); S.drop();
}

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostsearch-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const home = mkdtempSync(join(tmpdir(), "sb-agents-hsearch-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };

// ---- the chats on it: a short one, which this browser opens; one it never opens
const SHORT = chatId(1), OTHER = chatId(2), PLAIN = chatId(3), MADE = chatId(4), chatsDir = join(hostOpts.dir, "chats"), day = 86_400_000;
synthChat(chatsDir, { id: SHORT, title: "Fleet plan", turns: 6, at: Date.now() - day, say: (i) => (i === 3 ? { person: "where is the <b>goalpost</b> now?", agent: "The goalpost moved to src/goal_post.ts" } : i === 5 ? { calls: 2, output: `${"x ".repeat(2600)}goalpost` } : {}) });
synthChat(chatsDir, { id: OTHER, title: "Another one", turns: 5, at: Date.now() - 3 * day, say: (i) => (i === 2 ? { agent: "nobody has moved the goalpost here" } : {}) });
synthChat(chatsDir, { id: MADE, title: "Cobalt notebook", turns: 2, at: Date.now() - 6 * day, say: (i) => (i === 1 ? { person: "Cobalt notebook" } : {}) });
synthChat(chatsDir, { id: PLAIN, title: "Plain", turns: 2, at: Date.now() - 5 * day });

// (short chats this browser hasn't read: one reply continues across a wake, another is then revised as a whole)
const wakes = [[chatId(5), "afterneedle", 1], [chatId(6), "finalneedle", 2], [chatId(7), "olderneedle", 1, true]];
for (const [id, word, revision] of wakes) synthChat(chatsDir, { id, title: "Watching", turns: 1, at: Date.now() - 8 * day, events(i) {
  const lines = turnEvents(i, { agent: "before", calls: 0 }), end = lines.pop();
  const say = (event) => lines.push(["turn.event", { turn_id: "t1", agent: "claude", event }]);
  lines.push(["chat.message", { id: "h1", author: "host", text: "a wake", steer: true }], ["chat.receipt", { id: "h1", state: "delivered", turn_id: "t1" }]);
  if (revision === 2) say({ type: "message_revised", message: "m1", revision });
  say({ type: "text_delta", message: "m1", revision, text: revision === 1 ? " " + word : "before " + word });
  return [...lines, end];
} });

// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {}, calls = [];
let line0 = null;
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { calls.push([name, raw]); line0 = { table: this, ctx }; const r = await at[name]?.(raw); return r ?? call0.call(this, name, raw, ctx); };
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
  await send("Page.enable");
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
  /** The search as it is: its places' lines, and its groups as listed, each with its chat's rows and what its heading says. */
  const search = () => ev(`({ ...window.__sbFind.search(), heads: [...document.querySelectorAll(".sb-cs-ghead")].map((h) => h.innerText.replace(/\\s+/g, " ")), rows: [...document.querySelectorAll(".sb-cs-results .sb-cs-hit")].map((h) => h.innerText.replace(/\\s+/g, " ")), now: performance.now() })`);
  const typed = async (words) => { await ev(`(() => { const i = document.querySelector(".sb-cs input[type=search]"); i.focus(); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event("input")); return true; })()`); };
  const line = (s, id = ID) => s.sources.find((x) => x.id === id)?.status ?? "";
  const found = (words, more = "true") => seen(`(() => { const s = window.__sbFind.search(); return s.query === ${JSON.stringify(words)} && s.sources.length > 0 && (${more}); })()`);

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); }))`);
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await click("dialog[open] .sb-yes");
  await until(`!!document.querySelector("#threads .thost .conn.on") && !!document.querySelector('#threads .thread[data-thread="${SHORT}"]')`, 15000);
  await pick(SHORT);
  await until(`/goal_post/.test(${log})`, 10000);
  await sleep(1600); // (its copy kept)
  // (and another shown, the page opened again: of the first there's only its copy, a tool's output cut in it)
  await pick(PLAIN);
  await go(`${origin}/agents/?speed=20`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);

  // ---- the host asked: what's kept here first, its own results after, and nothing moves
  const boxes = () => ev(`[...document.querySelectorAll(".sb-cs-ghead, .sb-cs-hit, .sb-cs-status div")].map((e) => { const r = e.getBoundingClientRect(); return [e.className || "line", Math.round(r.top), Math.round(r.height)].join(); })`);
  let free, holding = new Promise((r) => (free = r));
  at["chat.search"] = () => holding.then(() => undefined);
  await key("F", "KeyF", 70, 2 | 8);
  await typed("goalpost");
  await until(`window.__sbFind.search().groups.length > 0`, 5000);
  const s1 = await search(), b1 = await boxes();
  ok("HS-first", s1.groups.length === 1 && s1.groups[0].hits === 2 && /, searching…$/.test(line(s1)), "while the host is slow: what's kept here is listed, its line says more may come", s1);
  await until(`true`); await sleep(400);
  free();
  await found("goalpost", `s.groups.length === 2`);
  const s2 = await search(), b2 = await boxes();
  ok("HS-joins", s2.groups[1].chat === OTHER && s2.groups[0].hits === 2 && line(s2) === "5 results", "then the host's: a chat this browser never opened, below", s2);
  ok("HS-still", b1.every((b, i) => b2[i] === b || i >= b1.length) && b2.length > b1.length, "…and nothing that was there moved", { b1, b2 });
  ok("HS-more", s2.groups[0].later === 2 && /2 more/.test(s2.heads[0]), "…a chat already listed says how many more on its own line", s2);
  delete at["chat.search"];
  await click(".sb-cs-ghead button");
  const s3 = await search();
  ok("HS-more-open", s3.groups[0].hits === 4 && s3.groups[0].later === 0, "…and a press shows them", s3);
  // (by name: one kept here and one never opened, before its host answers and after)
  let go2; const hold2 = new Promise((r) => (go2 = r));
  at["chat.search"] = () => hold2.then(() => undefined);
  await typed("Another ONE");
  await found("Another ONE", `s.groups.length === 1`);
  const n1 = await search();
  go2(); delete at["chat.search"];
  await found("Another ONE", `s.sources.find((x) => x.id === ${JSON.stringify(ID)})?.status === "1 result"`);
  const n2 = await search();
  ok("HS-name", [n1, n2].every((s) => s.groups.length === 1 && s.groups[0].chat === OTHER && s.groups[0].hits === 1 && /title$/.test(s.rows[0])), "a host's chat never opened here, found by its name with the host slow and once it answered: one result", { n1, n2 });
  await typed("zebra crossing");
  ok("HS-none", await found("zebra crossing", `s.sources.find((x) => x.id === ${JSON.stringify(ID)})?.status === "0 results"`), "nothing anywhere: it says so", await search());
  at["chat.search"] = () => ({ error: { code: -32601, message: "no method" } });
  await typed("goalpost ");
  ok("HS-old", await found("goalpost ", `/^older version without search, 1 result kept here$/.test(s.sources[1].status)`), "a host too old to be asked: said on its line, what's kept here is listed", await search());
  at["chat.search"] = async (raw) => { delete at["chat.search"]; const r = await call0.call(line0.table, "chat.search", raw, line0.ctx); return { result: { ...r.result, hits: [], reading: { done: 1, total: 4 } } }; };
  await typed("moved");
  ok("HS-reading", (await found("moved", `/still reading its chats \\(25%\\)/.test(s.sources[1].status)`)) && (await found("moved", `s.sources[1].status === "2 results"`)), "a host still reading its chats: said, and asked again till it has", await search());
  at["chat.search"] = async (raw) => { delete at["chat.search"]; const r = await call0.call(line0.table, "chat.search", raw, line0.ctx); return { result: { ...r.result, unread: [ID] } }; };
  await typed("moved ");
  ok("HS-unread", await found("moved ", `/^\\d results?, 1 chat couldn't be read$/.test(s.sources[1].status)`), "a chat its host can't read: said, with what was found in the others", await search());
  await click(".sb-cs [aria-label='Close search']");

  // ---- the host stopped: what this browser keeps is found at once, and opens at its place
  const hostPort = H.transport.loopbackPort;
  H.stop();
  await go(`${origin}/agents/?speed=20&chat`);
  await key("F", "KeyF", 70, 2 | 8);
  await typed("goalpost");
  const off = (await found("goalpost", `s.sources.some((x) => x.id === ${JSON.stringify(ID)} && x.hits)`), await search());
  ok("HS-kept", off.groups.length === 1 && off.groups[0].chat === SHORT && off.groups[0].source === ID && off.groups[0].hits === 2 && (await found("goalpost", `s.sources[1].status === "offline, 2 results kept here"`)), "the host stopped: a chat of its that this browser has seen is found", off);
  ok("HS-says-host", /Fleet plan/.test(off.heads[0]) && /lab box/.test(off.heads[0]), "…its result says its host", off.heads);
  ok("HS-text", off.rows.some((r) => r.includes("<b>goalpost</b>")) && (await ev(`!document.querySelector(".sb-cs-results .sb-cs-hit b")`)), "…a snippet is text, never markup", off.rows);
  await ev(`(document.querySelectorAll(".sb-cs-results .sb-cs-hit")[1].click(), true)`);
  ok("HS-opens-kept", await seen(`!window.__sbFind.search().open && window.__sbFind.state().thread === "${SHORT}" && window.__sbFind.state().current?.entry === "t3" && [...(CSS.highlights?.get("sb-find-cur") ?? [])].length === 1`), "…and opens in its chat, the match marked and the sidebar search closed", await ev(`window.__sbFind.state()`));
  // Search again while offline: what's kept here. The two tool outputs are only on the host, as their rows weren't opened.
  await key("F", "KeyF", 70, 2 | 8);
  const offline = await found("goalpost", `s.open && s.sources[1]?.status === "offline, 2 results kept here"`);
  const keptRows = (await search()).rows;
  const scopes = await ev(`[...document.querySelector(".sb-cs select").options].map((x) => x.text)`);
  ok("HS-scopes", scopes.join() === "All chats,In this browser,On lab box", "the host is a place to search by itself", scopes);
  const before = calls.length;
  H = startHost({ ...hostOpts, port: hostPort });
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 30000);
  const back = await found("goalpost", `s.groups.length === 2 && s.sources[1].hits === 5 && !s.sources[1].status.includes("offline")`);
  const joined = await search();
  const asked = calls.slice(before).some(([name, raw]) => name === "chat.search" && raw.query === "goalpost");
  ok("HS-back", offline && asked && back && joined.open && joined.groups[0].chat === SHORT && joined.groups[0].hits === 2 && joined.groups[0].later === 2 && joined.groups[1].chat === OTHER
    && keptRows.length === 2 && keptRows.every((row, i) => joined.rows[i] === row), "the host returns: asked for the open search, its other chat joins below the results already shown, and what it finds in tool outputs is '2 more' of theirs", { offline, asked, keptRows, joined });

  // ---- a chat of its found by name, opened: the chat itself, with no words to find in it
  await key("F", "KeyF", 70, 2 | 8);
  await typed("another one");
  await found("another one", `s.groups.length === 1 && s.groups[0].chat === "${OTHER}"`);
  await click(`.sb-cs-group[data-chat="${OTHER}"] .sb-cs-hit`);
  ok("HS-name-opens", await seen(`new URLSearchParams(location.search).get("chat") === "${OTHER}" && /nobody has moved/.test(${log}) && !window.__sbFind.state().open`), "a result that is a chat's name opens that chat, at its messages", await ev(`[location.search, window.__sbFind.state()]`));

  // (an older host reading the same log reports a single piece across a wake)
  for (const [id, word, revision, older] of wakes) {
    if (older) at["chat.search"] = async (raw) => {
      const { table, ctx } = line0, r = await call0.call(table, "chat.search", raw, ctx);
      delete r.result.wakePieces;
      for (const h of r.result.hits) delete h.piece;
      return r;
    };
    await key("F", "KeyF", 70, 2 | 8);
    await typed(word);
    const remote = await found(word, `s.groups.length === 1 && s.groups[0].chat === "${id}" && s.sources[1].status === "1 result"`);
    await click(`.sb-cs-group[data-chat="${id}"] .sb-cs-hit`);
    const marked = await seen(`window.__sbFind.state().thread === "${id}" && [...(CSS.highlights?.get("sb-find-cur") ?? [])].some(r => r.toString() === "${word}")`, 5000);
    delete at["chat.search"];
    ok(`HS-wake-${older ? "old" : revision}`, remote && marked, "a host result after a wake in the same message opens at the matching words", await ev("window.__sbFind.state()"));
  }

  // ---- a chat never opened here, whose name its host made of its first message: the message alone, not its name too
  await key("F", "KeyF", 70, 2 | 8);
  await typed("Cobalt notebook");
  const told = await found("Cobalt notebook", `s.sources[1].status === "1 result"`), sTold = await search();
  ok("HS-name-made", told && sTold.groups.length === 1 && sTold.groups[0].chat === MADE && sTold.groups[0].hits === 1 && sTold.groups[0].later === 0 && /message/.test(sTold.rows[0]), "a chat named by its own first message, never opened here: one result, the message", sTold);
  await click(".sb-cs [aria-label='Close search']");

  // ---- a new chat on the host, named and sent nothing, another shown since: only this browser has it
  const on = `document.querySelector("#threads .thread.on")?.dataset.thread`, was = await ev(on);
  await click("#threads .tnew-host"); await until(`(${on} ?? "").startsWith("host-") && ${on} !== ${JSON.stringify(was)}`, 5000);
  const fresh = await ev(on);
  await ev(`(document.querySelector('#threads .thread[data-thread="${fresh}"]').closest(".trow").querySelector(".thread-more").click(), true)`); await until(`!!document.querySelector(".tmenu")`, 3000);
  await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === "Rename").click(), true)`); await until(`!!document.querySelector("input.trename")`, 3000);
  await ev(`(() => { const i = document.querySelector("input.trename"); i.value = "Coral atlas"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
  await pick(PLAIN);
  const scope = (v) => ev(`(() => { const x = document.querySelector(".sb-cs select"); x.value = "${v}"; x.onchange(); return true; })()`);
  await key("F", "KeyF", 70, 2 | 8);
  await typed("coral ATLAS");
  const all = await found("coral ATLAS", `s.groups.length === 1 && s.sources[1].status === "1 result"`), sAll = await search();
  await scope(ID);
  const one = await found("coral ATLAS", `s.scope === "${ID}" && s.groups.length === 1 && s.sources[0].status === "1 result"`), sOne = await search();
  await scope("all");
  ok("HS-name-new", all && one && sAll.groups[0].chat === fresh, "a new chat on a host, named and not written in: found by its name, in all chats and in that host's", { fresh, sAll, sOne });
  await click(`.sb-cs-group[data-chat="${fresh}"] .sb-cs-hit`);
  ok("HS-name-new-opens", await seen(`${on} === "${fresh}" && !window.__sbFind.state().open`, 5000), "…and it opens", await ev(`[location.search, ${on}]`));
  await pick(PLAIN);

  // ---- names that change elsewhere while the host is still searching, and one that comes with an answer that it can't search
  let go3; const hold3 = new Promise((r) => (go3 = r));
  at["chat.search"] = () => hold3.then(() => ({ error: { code: -32601, message: "no method" } }));
  await key("F", "KeyF", 70, 2 | 8);
  await typed("plain");
  const p1 = await found("plain", `s.groups.length === 1 && s.groups[0].chat === "${PLAIN}"`);
  H.chats.set(PLAIN, { title: "Geometry lab" });
  // (its agent is still called @plain, and is found by that)
  const p2 = await found("plain", `s.groups.length === 1 && /searching/.test(s.sources[1].status) && [...document.querySelectorAll(".sb-cs-results .sb-cs-hit")].map((h) => h.innerText.replace(/\\s+/g, " ")).join() === "@plain name" && document.querySelector(".sb-cs-ghead").innerText.replace(/\\s+/g, " ").startsWith("@plain Geometry lab")`), sGone = await search();
  await typed("geometry shed"); await found("geometry shed");
  H.chats.set(PLAIN, { title: "Geometry shed" });
  const p3 = await found("geometry shed", `s.groups.length === 1 && s.groups[0].chat === "${PLAIN}"`);
  go3();
  const p4 = await found("geometry shed", `s.groups.length === 1 && s.sources[1].status === "older version without search, 1 result kept here"`), sNew = await search();
  delete at["chat.search"];
  ok("HS-name-changed", p1 && p2, "a chat renamed elsewhere while its host is searching: its old title goes, its agent's @name stays", sGone);
  ok("HS-name-came", p3 && p4, "…and a name that comes meanwhile is listed, on a host too old to search as well", sNew);

  // ---- a name given here that the host then refuses: the chat is listed by it, and not once it's refused
  let go4; const hold4 = new Promise((r) => (go4 = r));
  at["chat.set"] = () => hold4.then(() => ({ error: { code: -32000, message: "its disk is full" } }));
  await key("Escape", "Escape", 27);
  await click(`.trow:has([data-thread="${PLAIN}"]) .thread-more`);
  await ev(`([...document.querySelectorAll(".thread-menu button, [role=menu] button, .menu button")].find((b) => b.textContent === "Rename")?.click(), true)`);
  const box4 = await seen(`!!document.querySelector("input.trename")`);
  await ev(`(() => { const i = document.querySelector("input.trename"); i.value = "Geometry barn"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
  await key("F", "KeyF", 70, 2 | 8);
  await typed("geometry barn");
  const p5 = await found("geometry barn", `s.groups.length === 1 && s.groups[0].chat === "${PLAIN}" && s.sources[1].status === "1 result"`);
  go4();
  const p6 = await found("geometry barn", `s.groups.length === 0`);
  delete at["chat.set"];
  ok("HS-name-refused", box4 && p5 && p6, "a name given here that the host refuses goes from the results too", { box4, p5, p6, now: await search() });

  // ---- a chat listed by its messages: called by its name now, and gone from the list once it's deleted
  await typed("goalpost");
  const both = await found("goalpost", `s.groups.length === 2 && /result/.test(s.sources[1].status) && !/searching/.test(s.sources[1].status)`), head = `[...document.querySelectorAll('.sb-cs-group[data-chat="${SHORT}"] .sb-cs-ghead')].map((h) => h.querySelector(":scope > span").textContent).join()`;
  const titleWas = await ev(head), nWas = (await search()).sources[1].hits;
  H.chats.set(SHORT, { title: "Goalpost final" }); const h1 = await seen(`${head} === "Goalpost final"`, 5000);
  H.chats.set(SHORT, { title: "Review file" }); const h2 = await seen(`${head} === "Review file"`, 5000);
  ok("HS-name-heading", both && titleWas === "Fleet plan" && h1 && h2 && (await search()).sources[1].hits === nWas, "a chat found by its messages, renamed elsewhere twice: listed under the name it has now, its results as they were", { titleWas, now: await search() });
  await H.chats.remove(OTHER);
  ok("HS-chat-deleted", await found("goalpost", `s.groups.length === 1 && s.groups[0].chat === "${SHORT}" && s.sources[1].hits < ${nWas}`), "…and one deleted elsewhere goes, with its results", await search());
  let go5, answered = false; const hold5 = new Promise((r) => (go5 = r));
  at["chat.search"] = async (raw) => { const { table, ctx } = line0, r = await call0.call(table, "chat.search", raw, ctx); answered = JSON.stringify(r).includes(MADE); await hold5; return r; };
  await typed("cobalt notebook"); await found("cobalt notebook", `s.groups.length === 1`);
  for (let i = 0; i < 100 && !answered; i++) await sleep(50);
  await H.chats.remove(MADE);
  const p7 = await found("cobalt notebook", `s.groups.length === 0`);
  go5();
  ok("HS-deleted-late", answered && p7 && await found("cobalt notebook", `s.sources[1].status === "0 results"`) && (await search()).groups.length === 0, "…also when the host's answer, made before that, still has it", await search());
  delete at["chat.search"];
  await typed("geometry"); await found("geometry", `s.groups.length > 0`);

  // ---- agents named anew while more is found than can be listed
  {
    const make = (title, handle) => { const id = H.chats.create("claude", title).id; if (handle) H.messages.setAgent(id, { handle, tags: ["wood"] }); return id; };
    for (let i = 0; i < 301; i++) make(`Fox den ${i}`);
    const lone = make("Main work", "fox"), both = make("Fox work", "fox-alpha");
    const rows = (id) => ev(`[...document.querySelectorAll('.sb-cs-group[data-chat="${id}"] :is(b, .sb-cs-hit)')].map((e) => e.innerText.replace(/\\s+/g, " ")).join()`), are = async (id, want) => { for (let i = 0; i < 200 && (await rows(id)) !== want; i++) await sleep(50); return rows(id); };
    let go6; const hold6 = new Promise((r) => (go6 = r)); at["chat.search"] = () => hold6.then(() => ({ error: { code: -32601, message: "no method" } }));
    await until(`document.querySelectorAll("#threads .thread").length > 300`); await typed("fox"); const first = await found("fox", `s.groups.length > 200 && s.groups[0].chat === "${lone}" && s.groups[1].chat === "${both}"`), order = (await search()).groups.slice(0, 3).map((g) => g.chat);
    const was = [await are(lone, "@fox,@fox name"), await rows(both)];
    H.messages.setAgent(lone, { handle: "bee" }); H.messages.setAgent(both, { handle: "fox-beta" });
    const now = [await are(lone, ""), await are(both, "@fox-beta,Fox work title")], more = await ev(`document.querySelector('.sb-cs-group[data-chat="${both}"] .sb-cs-ghead button')?.textContent ?? ""`);
    go6(); delete at["chat.search"];
    ok("HS-called-anew", first && was[0] === "@fox,@fox name" && was[1].includes("@fox-alpha name") && now[0] === "" && now[1].startsWith("@fox-beta,") && !now[1].includes("alpha"), "agents named anew while more is found than is listed: the agent of just that name first, then the one whose name begins so, and no old name stays", { first, order, lone, both, was, now, more });
  }

  // ---- forgotten: nothing of it is left in the results
  await key("F", "KeyF", 70, 2 | 8);
  await until(`document.querySelectorAll(".sb-cs-group").length > 0`, 5000);
  const kept = await seen(`window.__sbFind.kept() > 0`, 5000);
  const listedAgents = `[...document.querySelectorAll(".sb-cs-agents [data-agent]")].map((b) => b.textContent)`;
  const hadAgents = await ev(listedAgents);
  await ev(`(localStorage.setItem("sb-hosts-v1", "[]"), dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("HS-forgotten", await seen(`document.querySelectorAll(".sb-cs-group").length === 0 && document.querySelector(".sb-cs select").options.length === 2`, 5000), "its host forgotten: its results go from the list at once", await search());
  ok("HS-forgotten-agents", hadAgents.some((s) => s.includes("lab box")) && await ev(`!${listedAgents}.some((s) => s.includes("lab box"))`), "the open search drops that computer's agents without another keystroke", [hadAgents, await ev(listedAgents)]);
  ok("HS-forgotten-kept", kept && await ev(`window.__sbFind.kept()`) === 0, "…and its chats' words, read for searching, from memory", { kept, now: await ev(`window.__sbFind.kept()`) });

  ok("HS-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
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
