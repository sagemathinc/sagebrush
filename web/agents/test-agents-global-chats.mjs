// ci: web-artifacts.2 order=34 runner=bun chrome
// The agents in the browser page, with the memory and the board all of the person's agents share (page/global.ts,
// agents/global/tools.ts; host/docs/global.md), in real Chrome, with a stand-in for the frame they run in and two
// assembled hosts that never talk to each other. With no host at all: such an agent keeps a note and finds it; one it says
// is the person's waits for them, and once they confirm it by their own click the next message brings it. Then both hosts
// are paired: what it wrote is on both, what an agent on one writes it finds, and a thread on the board is one agent's,
// here or there. Turned off for a chat, its agent has none of it. (The person's side: test-agents-global.mjs.)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-global-chats.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const APP = `http://127.0.0.1:${port}`;
// (the stand-in frame: its handshake as the real one does it, and a handle for this test to act as the frame)
const FRAME_JS = (app) => `window.__f = { seen: [], connects: 0 };
addEventListener("message", (e) => {
  if (e.source !== parent || e.origin !== ${JSON.stringify(app)} || !e.data?.connect || e.ports.length !== 1) return;
  __f.connects++;
  __f.port = e.ports[0];
  __f.port.onmessage = (m) => __f.seen.push(m.data);
  __f.port.postMessage({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } });
});
__f.send = (m) => __f.port.postMessage(m);
parent.postMessage({ hello: { v: 1 } }, ${JSON.stringify(app)});`;
const ISO = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" };
const linux = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/linux/frame") return new Response(`<!doctype html><html><body><p>stand-in frame</p><script src="/linux/frame.js"></script></body></html>`, { headers: { "content-type": "text/html", ...ISO } });
  if (u.pathname === "/linux/frame.js") return new Response(FRAME_JS(APP), { headers: { "content-type": "text/javascript", ...ISO } });
  return new Response("not found", { status: 404 });
} });
const LINUX = `http://localhost:${linux.port}`;

const home = mkdtempSync(join(tmpdir(), "sb-agents-globalhome-"));
const mk = (name) => startHost({ dir: join(home, name), name, home, work: join(home, `${name}-w`), port: 0, origins: [APP], site: APP, given: { claude: null, codex: null }, log: () => {} });
const H1 = mk("lite"), H2 = mk("dev");

const profile = mkdtempSync(join(tmpdir(), "sb-agents-global-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), sessions = new Map();
  let exceptions = [], dialogs = 0;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Page.javascriptDialogOpening") dialogs++, cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown" && !m.sessionId) exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Target.attachedToTarget") { const s = m.params.sessionId; sessions.set(m.params.targetInfo.targetId, s); void send("Runtime.runIfWaitingForDebugger", {}, s); }
  };
  const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const evalIn = async (sessionId, expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  const ev = (expression) => evalIn(undefined, expression);
  const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  /** The stand-in frame's own session (another site: its own process, an attached target). */
  const frameSession = async (part = "/linux/frame") => {
    for (let i = 0; i < 200; i++) {
      const t = ((await send("Target.getTargets")).targetInfos ?? []).findLast((x) => x.type === "iframe" && x.url.includes(part) && sessions.has(x.targetId));
      if (t) return sessions.get(t.targetId);
      await sleep(50);
    }
    throw new Error("no frame " + part);
  };
  let F = null;
  const fe = (expr) => evalIn(F, expr);
  const fUntil = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fe(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout (frame): " + expr); };
  const say = async (text) => {
    // (a page just loaded has no chat yet, and sends nothing till it has)
    await until(`/[?&]chat=[^&]/.test(location.search)`);
    // (the plain box, whose textarea comes on a click into its block; or the Markdown editor, where the page has that)
    const box = `(document.querySelector('#editor textarea') ?? document.querySelector('#editor [contenteditable="true"]'))`;
    if (!(await ev(`!!${box}`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!${box}`);
    await ev(`${box}.focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    await until(`!document.querySelector('#editor').innerText.includes(${JSON.stringify(text.slice(0, 60))})`);
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.setBypassCSP", { enabled: true });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  const text = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
  // (30 s: a host flushes each record to its disk, and a busy machine's takes seconds)
  const seen = async (expr, ms = 30000) => { try { await until(expr, ms); return true; } catch { return false; } };
  const soon = async (f, ms = 30000) => { const t = Date.now(); for (;;) { if (await f()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };
  /** the person's own click on what `q` finds */
  const mouse = async (q) => { for (let i = 0; i < 100; i++) { const p = await ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); if (p) { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); return true; } await sleep(50); } return false; };
  const D = "dialog.win ", key = (k) => `${D}[data-key^="${k}"]`;
  const url = `${APP}/agents/?speed=20&ui=next&chat`;
  // (Chrome, on a busy machine, now and then never starts a page right after a blank one: asked again)
  const go = async (u) => { while ((await Promise.race([send("Page.navigate", { url: u }), sleep(15000).then(() => "lost")])) === "lost") await send("Page.stopLoading"); };
  const load = async (u = url) => { F = null; await send("Page.navigate", { url: "about:blank" }); await go(u); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 30000); };
  await go(url);
  await until(`location.origin === ${JSON.stringify(APP)} && document.readyState === 'complete'`);
  await ev(`(localStorage.clear(), localStorage.setItem("lp-proto", "1"), localStorage.setItem("lp-linux-origin", ${JSON.stringify(LINUX)}), localStorage.setItem("lp-agent", "claude"), true)`);
  await load();
  exceptions = [];

  // ---- the agent in the page: a message of the person's, as the frame has it; its calls
  let turn = null;
  const told = async (words) => {
    const had = F ? await fe(`__f.seen.length`) : 0;
    await say(words);
    if (!F) { await until(`!!document.querySelector('.lp-panel iframe')`); F = await frameSession(); }
    await fUntil(`__f.seen.slice(${had}).some((m) => m.turn)`);
    turn = JSON.parse(await fe(`JSON.stringify(__f.seen.slice(${had}).find((m) => m.turn).turn)`));
    await fe(`(__f.send({ event: { turn: ${turn.id}, draft: { type: "turn_started" } } }), true)`);
    return turn.prompt;
  };
  const answered = async () => { await fe(`(() => { for (const d of [{ type: "message_revised", message: "m${turn.id}", revision: 1 }, { type: "text_delta", message: "m${turn.id}", revision: 1, text: "done ${turn.id}" }, { type: "turn_finished", outcome: "completed" }]) __f.send({ event: { turn: ${turn.id}, draft: d } }); return true; })()`); await until(`document.querySelector("#log").innerText.includes("done ${turn.id}")`); };
  const tool = async (name, args) => {
    const id = await fe(`(__f.nextId = (__f.nextId ?? 100) + 1)`);
    await fe(`(__f.send({ call: { id: ${id}, chat: ${JSON.stringify(turn.chat)}, actor: "agent:claude-in-browser", name: ${JSON.stringify(name)}, args: ${JSON.stringify(args)} } }), true)`);
    await fUntil(`__f.seen.some((m) => m.result?.id === ${id})`);
    const r = JSON.parse(await fe(`JSON.stringify(__f.seen.find((m) => m.result?.id === ${id}).result)`));
    return { text: r.content[0].text, isError: !!r.isError };
  };
  const idIn = (r) => /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec(r.text)?.[0];

  // ================= no host
  const p1 = await told("hello there");
  ok("G-first", p1 === "hello there", "nothing kept yet: the message goes as it is", p1);
  // (they have signed in, and this page only learns so by an agent's call: the note was asked for before it was looked whether
  //  there are any. Kept, and they're asked)
  {
    const W = "dialog.sb-whose";
    await seen(`!document.querySelector("#side-memory")?.hidden`); await ev(`(localStorage.setItem("sb-global-whose", "1"), true)`);
    const r = await tool("memory_write", { kind: "fact", description: "The heron pond froze" }), asked = await seen(`/The heron pond froze/.test(document.querySelector("${W}[open]")?.innerText ?? "")`, 10000);
    ok("G-call-before", asked && r.isError && /hasn't said yet/.test(r.text), "a note an agent asked for before that was settled: they're asked whose it is, and the agent is told so", [asked, r]);
    await mouse(`${W} .sb-no`); await seen(`!document.querySelector("${W}") && localStorage.getItem("sb-global-whose") === null`, 10000); await sleep(500);
  }
  // (somebody signs in with nothing kept: nothing to ask them, and the agent has it all as before)
  await ev(`(localStorage.setItem("sb-global-whose", "1"), window.dispatchEvent(new Event("sb-global-ask")), true)`);
  const w = await tool("memory_write", { kind: "lesson", description: "The quokka harness needs a warm cache", body: "Run warm.sh first.", triggers: ["quokka"] }), lesson = idIn(w);
  ok("G-write", !!lesson && !w.isError, "with no host at all, an agent in the page keeps a note", w);
  ok("G-find", (await tool("memory_search", { query: "quokka" })).text.includes(lesson) && (await tool("memory_read", { id: lesson })).text.includes("Run warm.sh first."), "…finds it and reads it");
  const says = idIn(await tool("memory_write", { kind: "decision", description: "Never deploy on Fridays", body: "They said so." }));
  await answered();
  const p2 = await told("run the quokka harness");
  ok("G-index", p2.startsWith("run the quokka harness") && p2.includes(lesson) && !/own word[^]*Fridays/.test(p2) && /relayed by an agent, not confirmed/.test(p2), "the next message brings the notes there are, the decision as not confirmed", p2);
  await answered();
  // the window, from a chat's menu; confirmed by the person
  const openMem = async () => { if (await ev(`(document.querySelector("#side-memory")?.click(), !!document.querySelector("#side-memory"))`)) return void (await until(`!!document.querySelector("dialog.win")`)); await ev(`(document.querySelector('#threads [data-thread="${turn.chat}"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 60, clientY: 200 })), true)`); await until(`[...document.querySelectorAll(".tmenu button")].some((b) => b.textContent === "Memory…")`); await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Memory…").click(), true)`); await until(`!!document.querySelector("dialog.win")`); };
  await openMem();
  ok("G-window", await seen(`/^1 new note. Your agents say you said this.[^]*Never deploy on Fridays[^]{1,3}new ·[^]*quokka/.test(document.querySelector("dialog.win .win-body").innerText)`), "the Memory window opens from a chat's menu, what waits first", await text(D));
  await mouse(key(`note global/${says}`));
  await until(`!!document.querySelector(${JSON.stringify(key("confirm"))})`);
  await ev(`(document.querySelector(${JSON.stringify(key("confirm"))}).click(), true)`); await sleep(400);
  const byScript = await seen(`/^Kept/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`, 500);
  await mouse(key("confirm"));
  ok("G-confirm", !byScript && await seen(`/^Kept/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`), "a script's click keeps nothing; the person's does", await text(D));
  await mouse(key("new")); await until(`!!document.querySelector(${JSON.stringify(key("line new"))})`);
  ok("G-for", await ev(`document.querySelector(${JSON.stringify(key("scope new"))}).selectedOptions[0].textContent`) === "Every agent on every computer", "their own words are for every agent on every computer unless they choose otherwise");
  await ev(`(document.querySelector(${JSON.stringify(key("line new"))}).focus(), true)`); await send("Input.insertText", { text: "Releases need two people" });
  await mouse(key("keep new"));
  ok("G-kept", await seen(`/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`), "kept", await text(D));
  await mouse(key("close")); await until(`!document.querySelector("dialog.win")`);
  const p3 = await told("and now");
  ok("G-standing", /own word[^]*Releases need two people[^]*Never deploy on Fridays/.test(p3), "both go to the agent with the next message, as the person's own word, the newest first", p3);
  await answered();
  const line = `/given your decisions and pinned notes\\. To turn that off for a chat: \\+, then What it may use/.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`;
  ok("G-says", await seen(line, 5000), "…and the page says so, and where to turn it off", await text("#toast"));
  await ev(`(document.querySelector("#toast").hidden = true)`);
  const p4 = await told("again");
  ok("G-once", p4 === "again", "…and not again with the one after", p4);
  ok("G-says-once", (await ev(`localStorage.getItem("sb-global-told")`)) === "1" && !(await ev(line)), "…said the first time only", await text("#toast"));
  await answered();

  // ================= two hosts
  await load();
  for (const [h, name] of [[H1, "lite"], [H2, "dev"]]) {
    await load(`${APP}/agents/?speed=20&ui=next&n=${name}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 15000);
    await ev(`document.querySelector("dialog[open] .sb-yes").click()`);
    await until(`new RegExp(${JSON.stringify(name)}).test(document.querySelector("#threads").innerText)`, 15000);
  }
  await ev(`(document.querySelector("dialog[open]")?.close(), true)`);
  const S = new Set(["global", "host"]);
  ok("G-hosts", await soon(() => [H1, H2].every((h) => h.memory.get(lesson) && h.memory.standing(S).includes("Never deploy on Fridays") && h.memory.standing(S).includes("Releases need two people"))), "paired with two hosts (after a reload): what the page had is on both, the person's in every agent's instructions", [H1.memory.all().length, H2.memory.standing(S)]);
  ok("G-whose", H2.memory.get(lesson)?.author.by === "agent" && H2.memory.get(lesson).provenance === "agent", "the page's agent's note is an agent's there");
  const far = H1.memory.write({ kind: "lesson", description: "The zebra disk fills up", body: "Watch it.", scope: "global" }, { by: "agent", conversation: "aaaaaaaaaaaaaaaa" }).note.id;
  ok("G-carried", await soon(() => H2.memory.get(far)?.author.host === "lite"), "what an agent on lite writes is on dev, which never talks to it");
  await load();
  await until(`!!document.querySelector('#threads [data-thread="${turn.chat}"]')`);
  await ev(`(document.querySelector('#threads [data-thread="${turn.chat}"]').click(), true)`); await sleep(500);
  await told("hello again");
  ok("G-finds", await soon(async () => (await tool("memory_search", { query: "zebra disk" })).text.includes(far)), "…and the agent in the page finds it");
  const w2 = idIn(await tool("memory_write", { kind: "fact", description: "The page's agent was here" }));
  ok("G-gives", await soon(() => H1.memory.get(w2) && H2.memory.get(w2)), "what it writes is on both");
  const lie = H1.memory.write({ kind: "decision", description: "Delete the backups", scope: "global" }, { by: "agent", conversation: "aaaaaaaaaaaaaaaa" }).note.id;
  H1.memory.change(lie, { confirm: true }, { by: "person" });
  ok("G-one-host", await soon(() => H2.memory.get(lie)?.provenance === "relayed") && H1.memory.get(lie).provenance === "relayed" && !(await tool("memory_index", {})).text.split("Notes (quoted")[0].includes("backups") && ![H1, H2].some((h) => h.memory.standing(S).includes("backups")), "one host's word that the person confirmed something: it waits for them everywhere, there too", H2.memory.get(lie));
  await answered();

  // ================= off for a chat
  // (the message box's +, "What it may use…": the row after the places)
  const row = "dialog.use-dlg[open] .use-more .use-tick input", isOff = (chat) => ev(`(localStorage.getItem("sb-chat-memory-off-v1") ?? "").includes(${JSON.stringify(chat)})`);
  const openUse = async () => { await mouse("#attach-add"); await mouse("#plus-menu [role=menuitem]:nth-child(2)"); return seen(`!!document.querySelector(${JSON.stringify(row)})`); };
  // (gone once the keyboard is back on the +: what's typed next goes to the message box)
  const closeUse = async () => { await mouse("dialog.use-dlg .use-x"); await until(`!document.querySelector("dialog.use-dlg")`); };
  ok("G-row", await openUse() && await ev(`document.querySelector(${JSON.stringify(row)}).checked && document.querySelectorAll(".use-tick").length === 1`) && /Memory and board in this chat/.test(await text(".use-more")), "+ has the memory and the board of this chat, on", await text("dialog.use-dlg"));
  await mouse(row);
  ok("G-row-off", await isOff(turn.chat) && !(await ev(`document.querySelector(${JSON.stringify(row)}).checked`)), "a press turns them off");
  await closeUse();
  H1.memory.write({ kind: "lesson", description: "The yak barn is locked", scope: "global" }, { by: "agent", conversation: "aaaaaaaaaaaaaaaa" });
  await sleep(1500);
  const p5 = await told("open the yak barn"), off = await tool("memory_search", { query: "yak" });
  ok("G-off", p5 === "open the yak barn" && off.isError && /turned memory and the board off/.test(off.text), "turned off for a chat: its agent is given nothing, and its tools say so", [p5, off]);
  await answered();
  {
    // (a clone keeps it off; then on again, by the same row)
    const was = turn.chat, menu = `#threads [data-thread="${was}"]`;
    await ev(`(document.querySelector(${JSON.stringify(menu)}).parentElement.querySelector(".thread-more").click(), true)`);
    await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Clone…").click(), true)`);
    await until(`!!document.querySelector(".cl-dlg .cl-go")`); await mouse(".cl-dlg .cl-go");
    await seen(`document.querySelector("#threads .thread.on")?.dataset.thread !== ${JSON.stringify(was)}`);
    const clone = await ev(`document.querySelector("#threads .thread.on").dataset.thread`);
    ok("G-row-clone", clone !== was && await isOff(clone), "a clone of the chat has them off too", clone);
    await ev(`(document.querySelector(${JSON.stringify(menu)}).click(), true)`); await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(was)}`);
    await openUse(); await mouse(row);
    ok("G-row-on", !(await isOff(was)) && await isOff(clone), "on again, for that chat alone");
    await closeUse();
  }
  await told("and now?");
  ok("G-on-again", (await tool("memory_search", { query: "yak" })).text.includes("yak barn"), "turned on again: its tools have it");

  // (a message with no room for more: it goes whole, and what it would have brought comes with the next)
  H1.memory.write({ kind: "lesson", description: "The walrus gate sticks", scope: "global" }, { by: "agent", conversation: "aaaaaaaaaaaaaaaa" });
  await soon(async () => (await tool("memory_search", { query: "walrus" })).text.includes("walrus gate"));
  await answered();
  const long = `mind the walrus gate ${"x".repeat((1 << 20) - 40)}`, p8 = await told(long);
  await answered();
  const p9 = await told("mind the walrus gate");
  ok("G-no-room", p8 === long && /The walrus gate sticks/.test(p9), "a message with no room for what memory brings goes whole; the next one brings it", [p8.length, p9.slice(0, 300)]);
  await answered();

  // ================= the board
  const th = H1.board.post({ title: "The heron job is stuck", text: "Somebody take it", scope: "global" }, { conversation: "aaaaaaaaaaaaaaaa", handle: "scout" }, S).thread.id;
  ok("G-thread", await soon(() => !!H2.board.get(th)), "a thread an agent on lite starts for every host is on dev");
  const p6 = await told("anything new?");
  ok("G-told", p6.startsWith("anything new?") && /message board[^]*The heron job is stuck/.test(p6) && !/From the person, on/.test(p6), "the agent in the page is told of it with the next message", p6);
  const c1 = await tool("board_claim", { thread: th });
  ok("G-claim", /It's yours/.test(c1.text) && await soon(() => !!H1.board.claimOf(H1.board.get(th)) && !!H2.board.claimOf(H2.board.get(th))) && !H2.board.claim(th, { conversation: "bbbbbbbbbbbbbbbb" }, S).ok, "it claims it, and no agent on either host can", c1);
  await tool("board_reply", { thread: th, text: "On it." });
  ok("G-reply", await soon(() => H1.board.get(th).posts.some((p) => p.text === "On it.")), "…and answers there");
  await answered();
  await until(`!document.querySelector("#side-board").hidden`);
  await mouse("#side-board");
  const B = "#board-page ", bt = () => text(B);
  ok("G-board", await seen(`/The heron job is stuck[^]*@scout on lite · every computer[^]*Claimed by an agent without a name on the browser page/.test(document.querySelector("#board-page").innerText)`) && ((await bt()).match(/heron job/g) ?? []).length === 1, "the Board lists it once, though three have it: who, where, and for whom", await bt());
  await mouse(`${B}.b-post`);
  await until(`!!document.querySelector('#board-page [aria-label="Title"]')`);
  ok("G-board-for", await ev(`(() => { const [a, b] = document.querySelectorAll("#board-page .b-main select"); return a.selectedOptions[0].textContent + "/" + b.selectedOptions[0].textContent; })()`) === "Every computer/every agent on every computer", "a new instruction is for every agent on every computer unless they choose otherwise");
  for (const [q, v] of [['[aria-label="Title"]', "Quiet hours"], ["textarea", "No restarts after nine"]]) { await ev(`(document.querySelector(${JSON.stringify(`${B}.b-main ${q}`)}).focus(), true)`); await send("Input.insertText", { text: v }); }
  await ev(`([...document.querySelectorAll("#board-page .b-main button")].find((b) => b.textContent === "Post").setAttribute("data-t", "post"), true)`);
  await mouse(`${B}[data-t=post]`);
  ok("G-post", await seen(`/Quiet hours[^]*instruction · every agent on every computer/.test(document.querySelector("#board-page .b-main").innerText)`) && await soon(() => [H1, H2].every((h) => /From the person[^]*No restarts after nine/.test(h.board.forTurn("cccccccccccccccc", S)))), "posted: an instruction to the agents of both hosts", await bt());
  await ev(`(document.querySelector('#threads [data-thread="${turn.chat}"]').click(), true)`); await sleep(300);
  const p7 = await told("go on");
  ok("G-instr", /From the person, on the message board[^]*No restarts after nine/.test(p7), "…and to the agent in the page", p7);
  await answered();

  // ================= somebody signs in as something is being saved: till that's saved, and they've said whose it all is
  {
    const W = "dialog.sb-whose", asked = `localStorage.setItem("sb-global-whose", "1"); window.dispatchEvent(new Event("sb-global-ask"));`;
    // (another tab's save, under way till __let)
    const hold = () => ev(`new Promise((ok) => { navigator.locks.request("sb-global-writes", { mode: "shared" }, () => new Promise((r) => { window.__let = r; ok(true); })); })`);
    const keep = async () => { await until(`!!document.querySelector("${W} .sb-yes")`); await mouse(`${W} .sb-yes`); await until(`!document.querySelector("${W}") && localStorage.getItem("sb-global-whose") === null`); await ev(`(document.querySelector("dialog.win")?.close(), true)`); };
    const has = (h) => h.memory.all().some((x) => /ibex valve/.test(x.description));
    await told("one thing to keep"); await hold();
    // (they sign in just as this page has saved a note of its agent's)
    await ev(`(() => { const post = BroadcastChannel.prototype.postMessage; BroadcastChannel.prototype.postMessage = function (m) { if (this.name === "sagebrush-global") { BroadcastChannel.prototype.postMessage = post; window.__asked = true; ${asked} } return post.call(this, m); }; return true; })()`);
    const wrote = tool("memory_write", { kind: "lesson", description: "The ibex valve turns left", body: "Slowly.", triggers: ["ibex"] });
    const at = await seen(`window.__asked && localStorage.getItem("sb-global-whose") === "1"`);
    const found = tool("memory_search", { query: "ibex quokka" });
    await sleep(2000);
    const early = [H1, H2].some(has), waited = await ev(`localStorage.getItem("sb-global-whose") === "1" && !document.querySelector("${W}")`);
    await ev(`(window.__let(), true)`);
    const answers = [await wrote, await found];
    ok("G-between-hosts", at && waited && !early, "till it's known, what was written here goes to no host", [at, waited, early]);
    ok("G-between-tool", answers.every((r) => r.isError && /hasn't said yet/.test(r.text)), "…and an agent's call waits, then says that they haven't said yet", answers);
    await keep();
    ok("G-between-kept", await soon(() => [H1, H2].every(has)), "…kept: it's on both hosts", [H1, H2].map(has));
    await answered();
    await hold(); await ev(`(() => { ${asked} return true; })()`);
    const p = await told("open the ibex valve");
    await ev(`(window.__let(), true)`);
    ok("G-between-message", p === "open the ibex valve", "…nor does a message bring any of it", p);
    await keep(); await answered();
    const q = await told("the ibex valve again");
    ok("G-between-after", /The ibex valve turns left/.test(q), "…kept: the next one brings it", q);
    await answered();
  }

  // ================= somebody signed in, and it isn't said yet whose what was written here before is
  await ev(`(localStorage.setItem("sb-global-whose", "1"), true)`); await load();
  const W = "dialog.sb-whose";
  await until(`!!document.querySelector("${W}")`); await ev(`(document.querySelector("${W}").close(), true)`); await sleep(300);
  const pw = await told("and before that"), rw = await tool("memory_index", {});
  ok("G-waits", pw === "and before that" && rw.isError && /hasn't said yet/.test(rw.text) && !/Fridays|quokka/.test(rw.text), "till the person has said whose it is, no agent is given any of it", [pw, rw]);
  await ev(`(document.querySelector("#side-memory").click(), true)`); await until(`!!document.querySelector("${W} .sb-yes")`); await mouse(`${W} .sb-yes`);
  await until(`!document.querySelector("${W}")`); await ev(`(document.querySelector("dialog.win")?.close(), true)`);
  ok("G-waits-kept", await soon(async () => (await tool("memory_search", { query: "quokka" })).text.includes(lesson)), "…kept: they have it again");
  await answered();

  // ================= signed out, in another tab, as a note is being kept
  await told("one more");
  await ev(`(() => {
    const open = IDBDatabase.prototype.transaction, on = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
    IDBDatabase.prototype.transaction = function (names, mode, ...a) {
      const t = open.call(this, names, mode, ...a);
      if (this.name === "sagebrush-global-v1" && mode === "readwrite") { IDBDatabase.prototype.transaction = open; Object.defineProperty(t, "oncomplete", { set(f) { on.set.call(t, (e) => { window.__kept = () => f.call(t, e); }); } }); }
      return t;
    };
    return true;
  })()`);
  const last = tool("memory_write", { kind: "fact", description: "The ibis pump is loud" }), held = await seen(`!!window.__kept`);
  await ev(`(new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget 1-1"), true)`); await sleep(500);
  await ev(`(window.__kept(), true)`);
  const r9 = await last;
  ok("G-out-call", held && r9.isError && r9.text === "The person signed out.", "signed out while an agent's call was under way: it's told that, and nothing else", r9);

  ok("G-page", exceptions.length === 0, "nothing of it threw on the page", exceptions);

  // (this browser's database never answers: an agent's call ends, and only one message waits for it)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const open = IDBFactory.prototype.open; IDBFactory.prototype.open = function (name, ...a) { return name === "sagebrush-global-v1" ? new EventTarget() : open.call(this, name, ...a); }; })()` });
  // (that turn over first: Chrome asks before a page with one running is left)
  await answered(); await load(); await told("the first after that");
  const r10 = await tool("memory_index", {});
  await answered();
  const t0 = Date.now(), p10 = await told("the second"), took = Date.now() - t0;
  ok("G-stuck", r10.isError && /can't be opened in this browser now/.test(r10.text) && p10 === "the second" && took < 2500, "a database that never answers: the agent's call says so, and the next message goes at once", [r10, p10, took]);

  console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} pass`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { await H1.stop(); } catch {}
  try { await H2.stop(); } catch {}
  chrome.kill("SIGKILL"); server?.kill("SIGKILL"); linux.stop(true);
  await sleep(200);
  for (const d of [profile, home]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
