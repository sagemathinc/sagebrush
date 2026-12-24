// ci: web-artifacts.2 order=34 runner=bun chrome
// The memory and the board that all of the person's agents share (page/global.ts, agents/global/; host/docs/global.md), in
// real Chrome, with a stand-in for the frame the page's agents run in and two assembled hosts that never talk to each
// other. With no host at all: an agent in the page keeps a note, finds it, and the person confirms one by their own click;
// the next message brings it to the agent; it's there after a reload. Then both hosts are paired: what the page has is on
// both, the person's as theirs, and what an agent on one writes, the agent in the page finds and the other host has. Turned
// off for a chat, its agent has none of it. The board likewise: a thread from lite is on dev and in the page, whose agent
// claims it; the person's post is an instruction on both hosts and here. A sign-out leaves nothing of it on the page.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-global.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { textOf } from "../../host/src/global/records.ts";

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
  const until = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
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
  const fUntil = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fe(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout (frame): " + expr); };
  const say = async (text) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.setBypassCSP", { enabled: true });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  const text = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  const soon = async (f, ms = 10000) => { const t = Date.now(); for (;;) { if (await f()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };
  /** the person's own click on what `q` finds */
  const mouse = async (q) => { for (let i = 0; i < 100; i++) { const p = await ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); if (p) { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); return true; } await sleep(50); } return false; };
  const D = "dialog.win ", key = (k) => `${D}[data-key^="${k}"]`;
  const url = `${APP}/agents/?speed=20&ui=next&chat`;
  const load = async (u = url) => { F = null; await send("Page.navigate", { url: "about:blank" }); await send("Page.navigate", { url: u }); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 30000); };
  await send("Page.navigate", { url });
  await until(`location.origin === ${JSON.stringify(APP)} && document.readyState === 'complete'`);
  await ev(`(localStorage.clear(), localStorage.setItem("lp-proto", "1"), localStorage.setItem("lp-linux-origin", ${JSON.stringify(LINUX)}), localStorage.setItem("lp-agent", "claude"), true)`);
  await load();
  exceptions = [];

  // ---- the agent in the page: a message of the person's, as the frame has it; its calls
  let turn = null;
  const told = async (words) => {
    const had = F ? await fe(`__f.seen.length`) : 0;
    await say(words);
    if (!F) { await until(`!!document.querySelector('.lp-panel iframe')`, 20000); F = await frameSession(); }
    await fUntil(`__f.seen.slice(${had}).some((m) => m.turn)`, 20000);
    turn = JSON.parse(await fe(`JSON.stringify(__f.seen.slice(${had}).find((m) => m.turn).turn)`));
    await fe(`(__f.send({ event: { turn: ${turn.id}, draft: { type: "turn_started" } } }), true)`);
    return turn.prompt;
  };
  const answered = async () => { await fe(`(() => { for (const d of [{ type: "message_revised", message: "m${turn.id}", revision: 1 }, { type: "text_delta", message: "m${turn.id}", revision: 1, text: "done ${turn.id}" }, { type: "turn_finished", outcome: "completed" }]) __f.send({ event: { turn: ${turn.id}, draft: d } }); return true; })()`); await until(`document.querySelector("#log").innerText.includes("done ${turn.id}")`); };
  const tool = async (name, args) => {
    const id = await fe(`(__f.nextId = (__f.nextId ?? 100) + 1)`);
    await fe(`(__f.send({ call: { id: ${id}, chat: ${JSON.stringify(turn.chat)}, actor: "agent:claude-in-browser", name: ${JSON.stringify(name)}, args: ${JSON.stringify(args)} } }), true)`);
    await fUntil(`__f.seen.some((m) => m.result?.id === ${id})`, 20000);
    const r = JSON.parse(await fe(`JSON.stringify(__f.seen.find((m) => m.result?.id === ${id}).result)`));
    return { text: r.content[0].text, isError: !!r.isError };
  };
  /** what stands as the person's own word for the agent in the page */
  const told2 = async () => (await tool("memory_index", {})).text.split("Notes (quoted")[0];
  const idIn = (r) => /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec(r.text)?.[0];

  // ================= no host
  const p1 = await told("hello there");
  ok("G-first", p1 === "hello there", "nothing kept yet: the message goes as it is", p1);
  const w = await tool("memory_write", { kind: "lesson", description: "The quokka harness needs a warm cache", body: "Run warm.sh first.", triggers: ["quokka"] }), lesson = idIn(w);
  ok("G-write", !!lesson && !w.isError, "with no host at all, an agent in the page keeps a note", w);
  ok("G-find", (await tool("memory_search", { query: "quokka" })).text.includes(lesson) && (await tool("memory_read", { id: lesson })).text.includes("Run warm.sh first."), "…finds it and reads it");
  const says = idIn(await tool("memory_write", { kind: "decision", description: "Never deploy on Fridays", body: "They said so." }));
  await answered();
  const p2 = await told("run the quokka harness");
  ok("G-index", p2.startsWith("run the quokka harness") && p2.includes(lesson) && !/own word[^]*Fridays/.test(p2) && /relayed by an agent, not confirmed/.test(p2), "the next message brings the notes there are, the decision as not confirmed", p2);
  await answered();
  // the window, from a chat's menu; confirmed by the person
  const openMem = async () => { await ev(`(document.querySelector('#threads [data-thread="${turn.chat}"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 60, clientY: 200 })), true)`); await until(`[...document.querySelectorAll(".tmenu button")].some((b) => b.textContent === "Memory…")`); await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Memory…").click(), true)`); await until(`!!document.querySelector("dialog.win")`); };
  await openMem();
  ok("G-window", await seen(`/Waiting for you[^]*Never deploy on Fridays[^]*Kept[^]*quokka/.test(document.querySelector("dialog.win .win-body").innerText)`), "the Memory window opens from a chat's menu, what waits first", await text(D));
  await mouse(key(`note global/${says}`));
  await until(`!!document.querySelector(${JSON.stringify(key("confirm"))})`);
  await ev(`(document.querySelector(${JSON.stringify(key("confirm"))}).click(), true)`); await sleep(400);
  const byScript = await seen(`/^Confirmed/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`, 500);
  await mouse(key("confirm"));
  ok("G-confirm", !byScript && await seen(`/^Confirmed/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`), "a script's click confirms nothing; the person's does", await text(D));
  await mouse(key("new")); await until(`!!document.querySelector(${JSON.stringify(key("line new"))})`);
  ok("G-for", await ev(`document.querySelector(${JSON.stringify(key("scope new"))}).selectedOptions[0].textContent`) === "Every agent on every host", "their own words are for every agent on every host unless they choose otherwise");
  await ev(`(document.querySelector(${JSON.stringify(key("line new"))}).focus(), true)`); await send("Input.insertText", { text: "Releases need two people" });
  await mouse(key("keep new"));
  ok("G-kept", await seen(`/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`), "kept", await text(D));
  await mouse(key("close")); await until(`!document.querySelector("dialog.win")`);
  const p3 = await told("and now");
  ok("G-standing", /own word[^]*Never deploy on Fridays[^]*Releases need two people/.test(p3), "both go to the agent with the next message, as the person's own word", p3);
  await answered();
  const p4 = await told("again");
  ok("G-once", p4 === "again", "…and not again with the one after", p4);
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
  ok("G-one-host", await soon(() => H2.memory.get(lie)?.provenance === "relayed") && H1.memory.get(lie).provenance === "confirmed" && !(await tool("memory_index", {})).text.split("Notes (quoted")[0].includes("backups") && !H2.memory.standing(S).includes("backups"), "one host's word that the person confirmed something: it waits for them everywhere else", H2.memory.get(lie));
  await answered();

  // ================= off for a chat
  await ev(`(localStorage.setItem("sb-chat-memory-off-v1", JSON.stringify([${JSON.stringify(turn.chat)}])), true)`);
  H1.memory.write({ kind: "lesson", description: "The yak barn is locked", scope: "global" }, { by: "agent", conversation: "aaaaaaaaaaaaaaaa" });
  await sleep(1500);
  const p5 = await told("open the yak barn"), off = await tool("memory_search", { query: "yak" });
  ok("G-off", p5 === "open the yak barn" && off.isError && /turned memory and the board off/.test(off.text), "turned off for a chat: its agent is given nothing, and its tools say so", [p5, off]);
  await answered();
  await ev(`(localStorage.removeItem("sb-chat-memory-off-v1"), true)`);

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
  ok("G-board", await seen(`/The heron job is stuck[^]*@scout on lite · every host[^]*Claimed by an agent without a name on the browser page/.test(document.querySelector("#board-page").innerText)`) && ((await bt()).match(/heron job/g) ?? []).length === 1, "the Board lists it once, though three have it: who, where, and for whom", await bt());
  await mouse(`${B}.b-post`);
  await until(`!!document.querySelector('#board-page [aria-label="Title"]')`);
  ok("G-board-for", await ev(`(() => { const [a, b] = document.querySelectorAll("#board-page .b-main select"); return a.selectedOptions[0].textContent + "/" + b.selectedOptions[0].textContent; })()`) === "Every host/every agent on every host", "a new instruction is for every agent on every host unless they choose otherwise");
  for (const [q, v] of [['[aria-label="Title"]', "Quiet hours"], ["textarea", "No restarts after nine"]]) { await ev(`(document.querySelector(${JSON.stringify(`${B}.b-main ${q}`)}).focus(), true)`); await send("Input.insertText", { text: v }); }
  await ev(`([...document.querySelectorAll("#board-page .b-main button")].find((b) => b.textContent === "Post").setAttribute("data-t", "post"), true)`);
  await mouse(`${B}[data-t=post]`);
  ok("G-post", await seen(`/Quiet hours[^]*instruction · every agent on every host/.test(document.querySelector("#board-page .b-main").innerText)`) && await soon(() => [H1, H2].every((h) => /From the person[^]*No restarts after nine/.test(h.board.forTurn("cccccccccccccccc", S)))), "posted: an instruction to the agents of both hosts", await bt());
  await ev(`(document.querySelector('#threads [data-thread="${turn.chat}"]').click(), true)`); await sleep(300);
  const p7 = await told("go on");
  ok("G-instr", /From the person, on the message board[^]*No restarts after nine/.test(p7), "…and to the agent in the page", p7);
  await answered();

  // ================= another browser of the person's (its records come with a host)
  const ek = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), b64 = (x) => Buffer.from(x).toString("base64url"), at = Date.now();
  const rec = { v: 1, kind: "note", of: `${at.toString(36)}-0badcafe`, n: 1, at, by: { key: b64(await crypto.subtle.exportKey("raw", ek.publicKey)) }, data: { kind: "decision", description: "Ask before a force push", body: "", created: at, confirmed: true } };
  rec.sig = b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, ek.privateKey, Buffer.from(textOf(rec))));
  await told("one more thing");
  await H1.global.add([rec], "elsewhere");
  await openMem();
  ok("G-stranger", await seen(`/Another browser signed something here as you[^]*It's my browser/.test(document.querySelector("dialog.win .win-body").innerText)`) && !(await told2()).includes("force push"), "signed by a browser nobody here knows: asked about, and no agent's instruction", await text(D));
  await sleep(600);
  await mouse(key("browser true"));
  ok("G-vouched", await soon(async () => (await told2()).includes("Ask before a force push")) && await soon(() => [H1, H2].every((h) => h.memory.standing(S).includes("Ask before a force push"))) && await seen(`!document.querySelector("dialog.win .mem-browser")`), "one press, and it's the person's here and on both hosts", await text(D));
  await mouse(key("close")); await until(`!document.querySelector("dialog.win")`);
  await answered();

  // ================= notes uploaded, confirmed at once
  await told("an upload");
  await H1.memory.importNotes(Array.from({ length: 230 }, (_, i) => ({ kind: "decision", description: `Rule ${i}`, provenance: "confirmed" })));
  const held = () => H1.memory.all().filter((n) => /^Rule \d/.test(n.description) && n.provenance === "confirmed").length;
  await openMem();
  ok("G-uploads", await seen(`/200 uploaded notes wait for you to confirm/.test(document.querySelector("dialog.win .win-body").innerText)`) && held() === 0, "uploaded notes that wait: one line for all of them", (await text(D)).slice(0, 600));
  await sleep(300); await mouse(key("uploads ask"));
  ok("G-uploads-ask", await seen(`/Agents will take all 200 as your word/.test(document.querySelector("dialog.win .win-body").innerText)`) && held() === 0, "…what it means is said first");
  await ev(`(document.querySelector(${JSON.stringify(key("uploads yes"))}).click(), true)`); await sleep(500);
  ok("G-uploads-script", held() === 0, "…a script's click confirms none");
  await mouse(key("uploads yes"));
  ok("G-uploads-yes", await soon(() => held() === 200) && await seen(`!document.querySelector("dialog.win .mem-uploads")`), "…the person's confirms them all", [held(), (await text(D)).slice(0, 400)]);
  await mouse(key("close")); await until(`!document.querySelector("dialog.win")`);
  await answered();

  // ================= signed out
  ok("G-page", exceptions.length === 0, "nothing of it threw on the page", exceptions);
  await openMem(); await until(`/Rule 1/.test(document.querySelector("dialog.win .win-body").innerText)`);
  await ev(`(async () => { localStorage.removeItem("sb-hosts-v1"); await new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-v1"); q.onsuccess = q.onerror = () => r(); }); new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget 1-1"); return true; })()`);
  ok("G-out", await seen(`!/quokka|Fridays|zebra|Rule 1/.test(document.querySelector("dialog.win")?.innerText ?? "")`), "signed out in another tab: nothing of it is left on the page", await text(D));
  await sleep(2500);
  ok("G-gone", await ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.contains("records")) { d.close(); return r(0); } const c = d.transaction("records").objectStore("records").count(); c.onsuccess = () => { d.close(); r(c.result); }; }; q.onerror = () => r(-1); })`) === 0, "…nor in this browser's storage, also once it's open again");
  await ev(`(document.querySelector("dialog.win")?.close(), document.querySelector("#side-board").click(), true)`); await seen(`/Nothing on the board yet/.test(document.querySelector("#board-page").innerText)`, 5000);
  ok("G-out-board", !/heron|Quiet hours/.test(await bt()) && /Nothing on the board yet/.test(await bt()), "…and the Board is empty", await bt());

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
