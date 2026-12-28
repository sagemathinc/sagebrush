// ci: web-artifacts.2 order=34 runner=bun chrome
// The memory and the board that all of the person's agents share (page/global.ts, agents/global/; host/docs/global.md), as
// the person has them in the page, in real Chrome, with two assembled hosts that never talk to each other. With no host at
// all: Remember on their own message keeps it for every agent, and it's there after a reload. Then both hosts are paired:
// what the page has is on both, as theirs; what an agent on one writes the other has; one host's word that they confirmed
// something isn't enough elsewhere, their own click is. The Board lists a thread once, and what they post is an
// instruction on both. Another browser of theirs is asked about. Uploaded notes that wait
// are confirmed at once. A sign-out leaves nothing of it on the page.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-global.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { textOf } from "../../host/src/global/records.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const APP = `http://127.0.0.1:${port}`;
const home = mkdtempSync(join(tmpdir(), "sb-agents-globalhome-"));
const mk = (name, port = 0) => startHost({ dir: join(home, name), name, home, work: join(home, `${name}-w`), port, origins: [APP], site: APP, given: { claude: null, codex: null }, log: () => {} });
const H1 = mk("lite");
let H2 = mk("dev");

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
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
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
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  const text = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
  // (30 s: a host flushes each record to its disk, and a busy machine's takes seconds)
  const seen = async (expr, ms = 30000) => { try { await until(expr, ms); return true; } catch (e) { return notYet(e); } };
  const soon = async (f, ms = 30000) => { const t = Date.now(); for (;;) { if (await f()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };
  /** the person's own click on what `q` finds */
  const mouse = async (q) => { for (let i = 0; i < 100; i++) { const p = await ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); if (p) { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); return true; } await sleep(50); } return false; };
  const D = "dialog.win ", key = (k) => `${D}[data-key^="${k}"]`;
  const url = `${APP}/agents/?speed=20&ui=next&chat`;
  // (Chrome, on a busy machine, now and then never starts a page right after a blank one: asked again)
  const go = async (u) => { while ((await Promise.race([send("Page.navigate", { url: u }), sleep(15000).then(() => "lost")])) === "lost") await send("Page.stopLoading"); };
  const load = async (u = url) => { await send("Page.navigate", { url: "about:blank" }); await go(u); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 30000); };
  await go(url);
  await until(`location.origin === ${JSON.stringify(APP)} && document.readyState === 'complete'`);
  await ev(`(localStorage.clear(), true)`);
  await load();
  exceptions = [];

  const S = new Set(["global", "host"]), chat = "aaaaaaaaaaaaaaaa";
  // ================= no host
  await say("Releases need two people");
  await until(`!!document.querySelector("#log .user .remember-msg")`);
  const thread = await ev(`document.querySelector("#threads [data-thread]").dataset.thread`);
  const openMem = async () => { await ev(`(document.querySelector("#side-memory").click(), true)`); await until(`!!document.querySelector("dialog.win")`); };
  const closeMem = async () => { await mouse(key("close")); await until(`!document.querySelector("dialog.win")`); };
  // (where the window's button is each time it's drawn, from the first on)
  await ev(`(() => { const at = window.__at = new Set(); new MutationObserver(() => { const b = document.querySelector(${JSON.stringify(key("keep new"))}); if (b) at.add(Math.round(b.getBoundingClientRect().y)); }).observe(document.body, { childList: true, subtree: true }); return true; })()`);
  await mouse("#log .user .remember-msg");
  await until(`!!document.querySelector(${JSON.stringify(key("line new"))})`);
  ok("G-remember", await ev(`document.querySelector(${JSON.stringify(key("line new"))}).value`) === "Releases need two people", "with no host at all: Remember on their own message", await text(D));
  ok("G-for", await ev(`document.querySelector(${JSON.stringify(key("scope new"))}).selectedOptions[0].textContent`) === "Every agent on every host", "…is for every agent on every host unless they choose otherwise");
  await seen(`document.querySelector("dialog.win") && window.__at.size > 0`, 5000); await sleep(400);
  const tops = await ev(`[...window.__at]`);
  ok("G-remember-still", tops.length === 1, "…and its button stays where it was first drawn, while this browser's notes are read", tops);
  await mouse(key("keep new"));
  ok("G-kept", await seen(`/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`), "kept", await text(D));
  await closeMem();
  await load();
  await until(`!!document.querySelector('#threads [data-thread="${thread}"]')`);
  await openMem();
  ok("G-stays", await seen(`/Releases need two people/.test(document.querySelector("dialog.win .win-body").innerText)`), "it's there after a reload, in the window the sidebar opens", await text(D));
  await closeMem();
  ok("G-board-empty", await ev(`!document.querySelector("#side-board").hidden && !document.querySelector("#side-board .bcount").textContent`), "the Board is there, with nothing that needs the person");

  // ================= two hosts
  for (const [h, name] of [[H1, "lite"], [H2, "dev"]]) {
    await load(`${APP}/agents/?speed=20&ui=next&n=${name}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 15000);
    await ev(`document.querySelector("dialog[open] .sb-yes").click()`);
    await until(`new RegExp(${JSON.stringify(name)}).test(document.querySelector("#threads").innerText)`, 15000);
  }
  await ev(`(document.querySelector("dialog[open]")?.close(), true)`);
  ok("G-hosts", await soon(() => [H1, H2].every((h) => h.memory.standing(S).includes("Releases need two people"))), "paired with two hosts: what the person kept is in every agent's instructions on both", H2.memory.standing(S));
  const far = H1.memory.write({ kind: "lesson", description: "The zebra disk fills up", body: "Watch it.", scope: "global" }, { by: "agent", conversation: chat }).note.id;
  const own = H1.memory.write({ kind: "lesson", description: "Only for lite", scope: "host" }, { by: "agent", conversation: chat }).note.id;
  ok("G-carried", await soon(() => H2.memory.get(far)?.author.host === "lite") && !H2.memory.get(own), "what an agent on lite writes for every host is on dev, which never talks to it; what it writes for lite isn't");
  // (dev stops for a while; nobody touches the page)
  const port2 = H2.transport.loopbackPort;
  await H2.stop();
  const late = H1.memory.write({ kind: "fact", description: "The heron pump was replaced", scope: "global" }, { by: "agent", conversation: chat }).note.id;
  await sleep(1000);
  H2 = mk("dev", port2);
  ok("G-again", await soon(() => H2.memory.get(late)?.author.host === "lite", 60000), "a host that was away has what it missed, soon after it's back");
  const says = H1.memory.write({ kind: "decision", description: "Never deploy on Fridays", scope: "global" }, { by: "agent", conversation: chat }).note.id;
  H1.memory.change(says, { confirm: true }, { by: "person" });
  await openMem();
  ok("G-one-host", await soon(() => H2.memory.get(says)?.provenance === "relayed") && ![H1, H2].some((h) => h.memory.standing(S).includes("Fridays")) && await seen(`/Waiting for you[^]*Never deploy on Fridays[^]*Kept[^]*zebra/.test(document.querySelector("dialog.win .win-body").innerText)`), "one host's word that the person confirmed something: it waits for them everywhere, there and here too", await text(D));
  ok("G-list-once", ((await text(D)).match(/zebra disk/g) ?? []).length === 1, "a note three have is listed once", await text(D));
  ok("G-count", await seen(`document.querySelector("#side-memory .bcount").checkVisibility() && document.querySelector("#side-memory .bcount").textContent === "1"`) && !(await ev(`!!document.querySelector("#threads .twaits")`)), "the sidebar's Memory row says that one waits; no host does, as it's every host's", await text("nav.side"));
  await mouse(key(`note global/${says}`));
  await until(`!!document.querySelector(${JSON.stringify(key("confirm"))})`);
  await ev(`(document.querySelector(${JSON.stringify(key("confirm"))}).click(), true)`); await sleep(400);
  const byScript = await seen(`/^Confirmed/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`, 500);
  await mouse(key("confirm"));
  ok("G-confirm", !byScript && await seen(`/^Confirmed/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`) && await soon(() => [H1, H2].every((h) => h.memory.standing(S).includes("Never deploy on Fridays"))), "a script's click confirms nothing; the person's does, and it's theirs on both", await text(D));
  await closeMem();

  ok("G-count-none", await seen(`document.querySelector("#side-memory .bcount").hidden`), "confirmed: nothing waits any more");
  // (typed for a host's note before the page had it as every host's: the words go along)
  await ev(`(sessionStorage.setItem("sb-host-note-drafts-v1", JSON.stringify({ ${JSON.stringify(`${H1.transport.keys.id}/${far}`)}: { description: "The zebra disk fills up fast", v: 1 } })), true)`);
  await load(); await openMem();
  ok("G-draft", await seen(`/zebra disk[^]*your change isn't saved/.test(document.querySelector(${JSON.stringify(key(`note global/${far}`))})?.innerText ?? "")`), "words typed for a host's note, which the page shows as every host's now: they're with it", await text(D));
  await mouse(key(`note global/${far}`)); await mouse(key("edit ")); await mouse(key("save "));
  ok("G-draft-saved", await soon(() => [H1, H2].every((h) => h.memory.get(far)?.description === "The zebra disk fills up fast")) && await seen(`!sessionStorage.getItem("sb-host-note-drafts-v1")?.includes("zebra")`), "…and saved, on both hosts", [H1.memory.get(far), await ev(`sessionStorage.getItem("sb-host-note-drafts-v1")`)]);
  await closeMem();

  // ================= the board
  const th = H1.board.post({ title: "The heron job is stuck", text: "Somebody take it", scope: "global" }, { conversation: chat, handle: "scout" }, S).thread.id;
  ok("G-thread", await soon(() => !!H2.board.get(th)), "a thread an agent on lite starts for every host is on dev");
  await mouse("#side-board");
  const B = "#board-page ", bt = () => text(B);
  ok("G-board", await seen(`/The heron job is stuck[^]*@scout on lite · every host/.test(document.querySelector("#board-page").innerText)`) && ((await bt()).match(/heron job/g) ?? []).length === 1, "the Board lists it once, though three have it: who, where, and for whom", await bt());
  await mouse(`${B}.b-post`);
  await until(`!!document.querySelector('#board-page [aria-label="Title"]')`);
  ok("G-board-for", await ev(`(() => { const [a, b] = document.querySelectorAll("#board-page .b-main select"); return a.selectedOptions[0].textContent + "/" + b.selectedOptions[0].textContent; })()`) === "Every host/every agent on every host", "a new instruction is for every agent on every host unless they choose otherwise");
  for (const [q, v] of [['[aria-label="Title"]', "Quiet hours"], ["textarea", "No restarts after nine"]]) { await ev(`(document.querySelector(${JSON.stringify(`${B}.b-main ${q}`)}).focus(), true)`); await send("Input.insertText", { text: v }); }
  await ev(`([...document.querySelectorAll("#board-page .b-main button")].find((b) => b.textContent === "Post").setAttribute("data-t", "post"), true)`);
  // (the hosts don't say yet who has it)
  const callOf = VerbTable.prototype.call; let tellNow; const later = new Promise((r) => (tellNow = r));
  VerbTable.prototype.call = async function (name, ...a) { if (name === "board.thread") await later; return callOf.call(this, name, ...a); };
  const foot = `document.querySelector("#board-page .b-main .instr .seen")?.innerText ?? ""`, posted = Date.now();
  await mouse(`${B}[data-t=post]`);
  { const at = await seen(`/^Posted /.test(${foot})`), ms = Date.now() - posted, before = await ev(foot); await soon(() => [H1, H2].every((h) => h.board.list().some((t) => t.title === "Quiet hours"))); tellNow();
    ok("G-late", at && ms < 1200 && !/agent/.test(before) && await seen(`/ · .*agent/.test(${foot})`, 5000), "a thread for every host is shown at once while its hosts haven't answered, and how many of their agents have it once they have", [ms, before, await ev(foot)]); VerbTable.prototype.call = callOf; }
  ok("G-post", await seen(`/Quiet hours[^]*instruction · every agent on every host/.test(document.querySelector("#board-page .b-main").innerText)`) && await soon(() => [H1, H2].every((h) => /From the person[^]*No restarts after nine/.test(h.board.forTurn("cccccccccccccccc", S)))), "posted: an instruction to the agents of both hosts", await bt());
  await ev(`(document.querySelector('#threads [data-thread="${thread}"]').click(), true)`); await sleep(300);

  // (a host's done threads, its latest sixty all for every host: those are listed as the page's own, and its older one all the same)
  {
    const mine = H1.board.post({ title: "The old wasp nest", text: "x", scope: "host" }, { conversation: chat }, S).thread.id;
    H1.board.done(mine, "gone", { conversation: chat }, S); await sleep(5);
    for (let i = 0; i < 60; i++) { const c = { conversation: `${10 + (i % 6)}`.repeat(8) }, id = H1.board.post({ title: `Chore ${i} number ${i * 7919}`, text: "x", scope: "global" }, c, S).thread?.id; if (id) H1.board.done(id, "done", c, S); }
    const there = H1.board.list(S, ["done"]).length;
    await soon(() => H2.board.list(S, ["done"]).length === there - 1);
    await mouse("#side-board"); await seen(`!!document.querySelector("#board-page .b-chips")`);
    // (the list is drawn anew as more of them come: pressed again where a press found another button's place, or none)
    for (let i = 0; i < 10 && !(await seen(`/^Done/.test(document.querySelector("#board-page .b-chips [aria-pressed=true]")?.textContent ?? "")`, 500)); i++) {
      await ev(`([...document.querySelectorAll("#board-page .b-chips button")].find((b) => /^Done/.test(b.textContent)).setAttribute("data-t", "done"), true)`);
      await mouse(`${B}[data-t=done]`);
    }
    ok("G-older", there === 61 && await seen(`/The old wasp nest/.test(document.querySelector("#board-page").innerText) && /Chore \\d+/.test(document.querySelector("#board-page").innerText)`, 10000), "a host's own done thread older than sixty the page lists itself: shown", [there, (await bt()).slice(0, 300)]);
    ok("G-cleared", await seen(`/Threads for every host are cleared from here 14 days after they end/.test(document.querySelector("#board-page").innerText)`), "where the ended ones are listed it says when they go", (await bt()).slice(-300));
    await mouse(`${B}.b-more`);
    ok("G-older-more", await seen(`[...document.querySelectorAll("#board-page")][0].innerText.match(/Chore \\d+/g)?.length >= 60 && !document.querySelector("#board-page .b-more")`, 10000), "…and Show older ones gets to the end", ((await bt()).match(/Chore \d+/g) ?? []).length);
    await ev(`(document.querySelector('#threads [data-thread="${thread}"]').click(), true)`); await sleep(300);
  }

  // ================= another browser of the person's (its records come with a host)
  const ek = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), b64 = (x) => Buffer.from(x).toString("base64url");
  const rec = { v: 2, kind: "note", of: `${Date.now().toString(36)}-0badcafe`, after: [], n: 1, by: { key: b64(await crypto.subtle.exportKey("raw", ek.publicKey)) }, data: { kind: "decision", description: "Ask before a force push", body: "", confirmed: true } };
  rec.sig = b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, ek.privateKey, Buffer.from(textOf(rec))));
  await H1.global.add([rec], "elsewhere");
  await openMem();
  ok("G-stranger", await seen(`/Another browser signed something here as you[^]*It's my browser/.test(document.querySelector("dialog.win .win-body").innerText)`) && await soon(() => H2.memory.get(rec.of)) && [H1, H2].every((h) => !h.memory.standing(S).includes("force push")), "signed by a browser nobody here knows: asked about, and no agent's instruction", await text(D));
  await sleep(600);
  await mouse(key("browser true"));
  ok("G-vouched", await soon(() => [H1, H2].every((h) => h.memory.standing(S).includes("Ask before a force push"))) && await seen(`!document.querySelector("dialog.win .mem-browser")`), "one press, and it's the person's here and on both hosts", await text(D));
  await closeMem();

  // ================= notes uploaded, confirmed at once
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

  // ================= signed out
  ok("G-page", exceptions.length === 0, "nothing of it threw on the page", exceptions);
  await openMem(); await until(`/Rule 1/.test(document.querySelector("dialog.win .win-body").innerText)`);
  const again = await ev(`(async () => { localStorage.removeItem("sb-hosts-v1"); await new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-v1"); q.onsuccess = q.onerror = () => r(); }); new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget 1-1");
    const win = () => document.querySelector("dialog.win"), a = () => new Promise((r) => setTimeout(r, 5));
    for (let i = 0; i < 600 && win(); i++) await a();
    const closed = !win(); document.querySelector("#side-memory").click();
    let shown = ""; for (const t = Date.now(); Date.now() - t < 1500; await a()) if (/Releases need|Fridays|zebra|heron|Rule 1/.test(win()?.innerText ?? "")) shown ||= win().innerText;
    return { closed, open: !!win()?.open, shown }; })()`);
  ok("G-out-again", again.closed && again.open && !again.shown, "signed out in another tab: the Memory window closes, and opened again at once it has nothing of it", again);
  ok("G-out", await seen(`!/Releases need|Fridays|zebra|Rule 1/.test(document.querySelector("dialog.win")?.innerText ?? "")`), "signed out in another tab: nothing of it is left on the page", await text(D));
  await sleep(2500);
  ok("G-gone", await ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.contains("records")) { d.close(); return r(0); } const c = d.transaction("records").objectStore("records").count(); c.onsuccess = () => { d.close(); r(c.result); }; }; q.onerror = () => r(-1); })`) === 0, "…nor in this browser's storage, also once it's open again");
  await ev(`(document.querySelector("dialog.win")?.close(), document.querySelector("#side-board").click(), true)`); await seen(`/Nothing on the board yet/.test(document.querySelector("#board-page").innerText)`, 5000);
  ok("G-out-board", !/heron|Quiet hours/.test(await bt()) && /Nothing on the board yet/.test(await bt()), "…and the Board is empty", await bt());

  // (signed out while a page is still reading the copy: what it read is let go)
  await ev(`(document.querySelector('#threads [data-thread="${thread}"]').click(), true)`);
  await until(`!!document.querySelector("#log .user .remember-msg")`);
  await mouse("#log .user .remember-msg"); await mouse(key("keep new"));
  await seen(`/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`);
  const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const all = IDBObjectStore.prototype.getAll, on = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess");
    let first = true;
    IDBObjectStore.prototype.getAll = function (...a) {
      const r = all.apply(this, a);
      if (first && this.name === "records" && this.transaction.db.name === "sagebrush-global-v1") { first = false; Object.defineProperty(r, "onsuccess", { set(f) { on.set.call(r, (e) => { window.__read = () => f.call(r, e); }); } }); }
      return r;
    };
  })()` });
  await load();
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  const reading = await seen(`!!window.__read`), had = await ev(`(async () => { const gone = new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-v1"); q.onsuccess = q.onerror = () => r(true); }); new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget 2-2"); await new Promise((r) => setTimeout(r, 300)); window.__read(); return gone; })()`);
  await sleep(2500);
  await openMem(); await sleep(500);
  ok("G-out-reading", reading && had && !/Releases need/.test(await text("dialog.win .win-body")), "signed out while the page was reading it: nothing of it is shown", await text(D));

  // ================= written while nobody was signed in, and somebody is now: whose it is, asked before any host or agent has it
  const remember = async () => { await ev(`(document.querySelector("dialog.win")?.close(), document.querySelector('#threads [data-thread="${thread}"]').click(), true)`); await until(`!!document.querySelector("#log .user .remember-msg")`); await mouse("#log .user .remember-msg"); await mouse(key("keep new")); await seen(`/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`); };
  const Q = "dialog.sb-whose ", count = () => ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.contains("records")) { d.close(); return r(0); } const c = d.transaction("records").objectStore("records").count(); c.onsuccess = () => { d.close(); r(c.result); }; }; q.onerror = () => r(-1); })`);
  for (const n of H1.memory.all()) if (/Releases need/.test(n.description)) H1.memory.change(n.id, { archived: true }, { by: "person" });
  const onHost = () => H1.memory.all().filter((n) => /Releases need/.test(n.description) && !n.archived).length, was = onHost();
  await remember(); await ev(`(localStorage.setItem("sb-global-whose", "1"), true)`);
  await load(`${APP}/agents/?speed=20&ui=next&n=whose#${H1.transport.pairing().query}`);
  ok("G-whose", await seen(`/Written in this browser before you signed in: 1 note\\. Keep them as yours, or delete them\\?[^]*Releases need/.test(document.querySelector("${Q.trim()}")?.innerText ?? "")`), "written here before they signed in: they're asked whose it is", await text(Q));
  await until(`!!document.querySelector('dialog[open]:not(.sb-whose) .sb-yes')`, 15000);
  await ev(`(document.querySelector('dialog[open]:not(.sb-whose) .sb-yes').click(), true)`);
  await until(`/lite/.test(document.querySelector("#threads").innerText)`, 15000);
  await ev(`(document.querySelector("${Q}.sb-yes").click(), document.querySelector("${Q}.sb-no").click(), true)`); await sleep(3000);
  ok("G-whose-waits", (await ev(`!!document.querySelector("${Q.trim()}")`)) && onHost() === was && (await count()) > 0, "…till then a host that's connected has none of it, and a script's click is no answer", [onHost(), was, await count()]);
  // (it opens by itself, while they type: what they press then is no answer)
  await load();
  const opened = await seen(`!!document.querySelector("${Q.trim()}[open]")`), focus = await ev(`document.activeElement?.id ?? ""`);
  for (const [k, c, v, x] of [["Enter", "Enter", 13, "\r"], [" ", "Space", 32, " "]]) {
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: c, windowsVirtualKeyCode: v, ...(type === "keyDown" ? { text: x } : {}) });
    await until(`/lite/.test(document.querySelector("#threads").innerText)`, 15000); await sleep(1500);
    const now = await ev(`[!!document.querySelector("${Q.trim()}[open]"), localStorage.getItem("sb-global-whose")]`);
    ok(`G-whose-${c.toLowerCase()}`, opened && focus === "sb-whose-t" && now[0] && now[1] === "1" && onHost() === was && (await count()) > 0, `…${c} pressed just as it opens is no answer: it's still open, and no host has anything`, [opened, focus, now, onHost(), was, await count()]);
  }
  await ev(`([...document.querySelectorAll("dialog[open]:not(.sb-whose)")].forEach((d) => d.close()), document.querySelector("${Q.trim()}").close(), document.querySelector("#side-memory").click(), true)`);
  ok("G-whose-later", await seen(`!!document.querySelector("${Q.trim()}")`) && !/Releases need/.test(await text("dialog.win .win-body")), "…left open, and Memory opened: asked again, and nothing of it is listed", await text(D));
  await mouse(`${Q}.sb-yes`);
  ok("G-whose-keep", await soon(() => H1.memory.all().some((n) => /Releases need/.test(n.description) && !n.archived && n.provenance === "confirmed")) && (await ev(`localStorage.getItem("sb-global-whose")`)) === null && !(await ev(`!!document.querySelector("${Q.trim()}")`)), "…kept: theirs, and the host has it", H1.memory.all().filter((n) => /Releases need/.test(n.description)).map((n) => [n.provenance, n.archived]));
  await load(); await sleep(1500);
  ok("G-whose-once", !(await ev(`!!document.querySelector("${Q.trim()}")`)), "…and they aren't asked again");
  await ev(`(localStorage.removeItem("sb-hosts-v1"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-v1"); q.onsuccess = q.onerror = () => r(true); }))`);
  await load(); await remember(); await ev(`(localStorage.setItem("sb-global-whose", "1"), true)`);
  // (and an agent's own there: markup, characters that don't show, a long one)
  const more = [["note", "mfqz1234-00000001", { kind: "fact", description: "<img src=x onerror=window.__ran=1>\u200b\u202eabc", body: "" }], ["post", "t0123456789", { post: "p0123456789", title: "Long", kind: "note", text: `\n${"y".repeat(500)}\nsecond line` }], ["post", "t0123456789", { post: "p0123456780", kind: "note", text: "the oldest" }]].map(([kind, of, data], i) => ({ id: `${i}`.repeat(40), got: 1_700_000_000_000 - i, rec: { v: 2, kind, of, after: [], n: 1, by: { host: "page-x", name: "a browser", conversation: "a".repeat(16) }, data } }));
  await ev(`new Promise((r, no) => { const q = indexedDB.open("sagebrush-global-v1"); q.onerror = no; q.onsuccess = () => { const d = q.result, t = d.transaction("records", "readwrite"); for (const x of ${JSON.stringify(more)}) t.objectStore("records").put(x); t.oncomplete = () => { d.close(); r(true); }; }; })`);
  await load(); await until(`!!document.querySelector("${Q}.sb-no")`);
  const lines = await ev(`[...document.querySelectorAll("${Q}li")].map((l) => l.textContent)`);
  ok("G-whose-what", /: 2 notes and 2 posts\. Keep/.test(await text(Q)) && lines.length === 3 && /^Releases need/.test(lines[0]) && lines[1] === "<img src=x onerror=window.__ran=1>abc" && /^Long: y+…$/.test(lines[2]) && lines[2].length === 90 && !(await ev(`!!window.__ran || !!document.querySelector("${Q}img")`)), "…how many notes and posts, and the first lines of three as plain text, their own first", [await text(Q), lines]);
  await until(`!!document.querySelector("${Q}.sb-no")`); await mouse(`${Q}.sb-no`);
  ok("G-whose-delete", await seen(`localStorage.getItem("sb-global-whose") === null && !document.querySelector("${Q.trim()}")`) && await soon(async () => (await count()) === 0, 5000), "…deleted: it's gone from this browser", await count());

  // (somebody has signed in, and another tab has just written something, which this page, with the copy open or being read,
  //  hasn't heard of: it's found in the storage, and they are asked. With nothing written nobody is asked)
  const put = (x) => ev(`new Promise((r, no) => { const q = indexedDB.open("sagebrush-global-v1"); q.onerror = no; q.onsuccess = () => { const d = q.result, t = d.transaction("records", "readwrite"); t.objectStore("records").put(${JSON.stringify(x)}); t.oncomplete = () => { d.close(); r(true); }; }; })`);
  const askNow = `(localStorage.setItem("sb-global-whose", "1"), window.dispatchEvent(new Event("sb-global-ask")), true)`, asked = () => seen(`/1 note\\. Keep them/.test(document.querySelector("${Q.trim()}[open]")?.innerText ?? "")`, 5000);
  await load(); await openMem(); await until(`/No notes yet/.test(document.querySelector("dialog.win .win-body")?.innerText ?? "")`); await sleep(500);
  await ev(askNow);
  ok("G-whose-none", await seen(`localStorage.getItem("sb-global-whose") === null`, 5000) && !(await ev(`!!document.querySelector("${Q.trim()}")`)) && await ev(`!!document.querySelector("dialog.win")`), "somebody signed in, and nothing was written before: nobody is asked, and Memory stays open", await text(D));
  await put(more[0]); await ev(askNow);
  const open1 = await asked(); await sleep(500);
  ok("G-whose-behind", open1 && (await ev(`localStorage.getItem("sb-global-whose")`)) === "1", "a note that another tab wrote as they signed in, this page not told of it: they're asked whose it is", [await text(Q), await ev(`localStorage.getItem("sb-global-whose")`)]);
  await mouse(`${Q}.sb-no`); await seen(`localStorage.getItem("sb-global-whose") === null`, 5000);
  const held1 = (await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const open = IDBDatabase.prototype.transaction, on = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
    IDBDatabase.prototype.transaction = function (names, mode, ...a) {
      const t = open.call(this, names, mode, ...a);
      if (this.name === "sagebrush-global-v1" && mode === "readwrite") { IDBDatabase.prototype.transaction = open; Object.defineProperty(t, "oncomplete", { set(f) { on.set.call(t, (e) => { window.__read = () => f.call(t, e); }); } }); }
      return t;
    };
  })()` })).identifier;
  await load(); await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: held1 });
  const slow = await seen(`!!window.__read`);
  await put(more[0]); await ev(askNow); await ev(`(window.__read(), true)`);
  const open2 = await asked(); await sleep(500);
  ok("G-whose-reading", slow && open2 && (await ev(`localStorage.getItem("sb-global-whose")`)) === "1", "…or written while this page was reading: asked too", [slow, await text(Q), await ev(`localStorage.getItem("sb-global-whose")`)]);
  await mouse(`${Q}.sb-no`); await seen(`localStorage.getItem("sb-global-whose") === null`, 5000);

  // (Remember clicked before they were signed in, and still being signed: it isn't settled till that is kept, and they're asked;
  //  so with an earlier note there, which alone would have been asked about at once)
  for (const before of [0, 1]) {
    if (before) await put(more[0]);
    await load(); await openMem(); await until(`${before ? "/onerror/" : "/No notes yet/"}.test(document.querySelector("dialog.win .win-body")?.innerText ?? "")`); await sleep(500);
    await ev(`(document.querySelector("dialog.win")?.close(), document.querySelector('#threads [data-thread="${thread}"]').click(), true)`); await until(`!!document.querySelector("#log .user .remember-msg")`); await mouse("#log .user .remember-msg"); await until(`!!document.querySelector(${JSON.stringify(key("keep new"))})`);
    await ev(`(() => { const sign = SubtleCrypto.prototype.sign; SubtleCrypto.prototype.sign = function (...a) { return new Promise((r) => { window.__sign = () => { SubtleCrypto.prototype.sign = sign; r(sign.apply(this, a)); }; }); }; return true; })()`);
    await mouse(key("keep new")); const signing = await seen(`!!window.__sign`, 5000);
    await ev(askNow); await sleep(1500);
    const still = await ev(`localStorage.getItem("sb-global-whose")`); await ev(`(window.__sign?.(), true)`);
    const open3 = await seen(`/${before ? "2 notes" : "1 note"}\\. Keep them/.test(document.querySelector("${Q.trim()}[open]")?.innerText ?? "")`, 5000);
    ok(`G-whose-clicked${before ? "-too" : ""}`, signing && still === "1" && open3 && (await ev(`localStorage.getItem("sb-global-whose")`)) === "1" && (await count()) === before + 1, before ? "…and with an earlier one there: it's kept too, and they're asked about both" : "a note whose Remember was clicked before they signed in, and is kept after: they're asked whose it is", [signing, still, open3, await text(Q), await count()]);
    await mouse(`${Q}.sb-no`); await seen(`localStorage.getItem("sb-global-whose") === null`, 5000); await sleep(500);
  }

  // (Remember clicked before they were signed in, and its save beginning only after another page has looked: the drawing between
  //  the two takes a moment. It's kept, and they're asked after all; one clicked after that is just kept)
  for (const after of [false, true]) {
    await load(); await openMem(); await until(`/No notes yet/.test(document.querySelector("dialog.win .win-body")?.innerText ?? "")`); await sleep(500);
    await ev(`(document.querySelector("dialog.win")?.close(), document.querySelector('#threads [data-thread="${thread}"]').click(), true)`); await until(`!!document.querySelector("#log .user .remember-msg")`); await mouse("#log .user .remember-msg"); await until(`!!document.querySelector(${JSON.stringify(key("keep new"))})`);
    await ev(`(() => { const request = LockManager.prototype.request; LockManager.prototype.request = function (name, o, ...a) { if (o?.mode !== "shared") return request.call(this, name, o, ...a); return new Promise((ok, no) => { window.__save = () => { LockManager.prototype.request = request; request.call(this, name, o, ...a).then(ok, no); }; }); }; return true; })()`);
    const settled = async () => (await ev(askNow), await seen(`localStorage.getItem("sb-global-whose") === null`, 5000));
    let none = after && await settled();
    if (after) await sleep(100);
    await mouse(key("keep new")); const began = await seen(`!!window.__save`, 5000);
    if (!after) none = await settled();
    await ev(`(window.__save?.(), true)`);
    const kept = await soon(async () => (await count()) === 1, 5000), open4 = after ? (await sleep(1500), await ev(`!document.querySelector("${Q.trim()}")`)) : await asked(), mark = await ev(`localStorage.getItem("sb-global-whose")`);
    ok(`G-whose-clicked-${after ? "after" : "late"}`, began && none && kept && open4 && mark === (after ? null : "1"), after ? "…clicked after that: kept, and nobody is asked" : "Remember clicked before they signed in, its save begun after it was settled that there was nothing: kept, and they're asked whose it is", [began, none, kept, open4, mark]);
    if (mark) { await mouse(`${Q}.sb-no`); await seen(`localStorage.getItem("sb-global-whose") === null`, 5000); }
    else await ev(`(document.querySelector("dialog.win")?.close(), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-v1"); q.onsuccess = q.onerror = () => r(true); }))`);
    await sleep(500);
  }

  // (their sign-in ran out, and a first host is paired: what only this browser has waits for them. Nobody else sees a word of
  //  it, and no host has any; signed in as before it's theirs again; another account finds nothing)
  const me = (who) => `(() => { const f = window.fetch.bind(window); window.fetch = (u, ...a) => (String(u?.url ?? u).endsWith("/api/share/me") ? Promise.resolve(new Response(${JSON.stringify(who ? JSON.stringify({ account_id: who, email: `${who}@example.org`, name: who }) : "{}")}, { status: ${who ? 200 : 401}, headers: { "Content-Type": "application/json" } })) : f(u, ...a)); })()`;
  let asMe; const signIn = async (who) => { if (asMe) await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: asMe }); asMe = (await send("Page.addScriptToEvaluateOnNewDocument", { source: me(who) })).identifier; };
  // (written here, not come from the host)
  const madeHere = () => ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.contains("records")) { d.close(); return r(0); } const c = d.transaction("records").objectStore("records").getAll(); c.onsuccess = () => { d.close(); r(c.result.filter((x) => !x.from && x.rec.kind !== "host").length); }; }; })`);
  for (const back of ["acct-1", "acct-2"]) {
    const had1 = onHost();
    await ev(`(["sb-hosts-v1", "sb-global-whose"].forEach((k) => localStorage.removeItem(k)), localStorage.setItem("sb-hosts-owner", "acct-1"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-v1"); q.onsuccess = q.onerror = () => r(true); }))`);
    await signIn("acct-1"); await load(); await remember();
    await signIn(null); await load(`${APP}/agents/?speed=20&ui=next&n=out-${back}#${H1.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open]:not(.sb-whose) .sb-yes')`, 15000); const before = await count();
    await ev(`(document.querySelector('dialog[open]:not(.sb-whose) .sb-yes').click(), true)`);
    await until(`/lite/.test(document.querySelector("#threads").innerText)`, 15000);
    const said = await seen(`/Only this browser has them: 1 note\\. Sign in as before/.test(document.querySelector("${Q.trim()}[open]")?.innerText ?? "")`), shown = await text(Q);
    if (back === "acct-1") ok("G-ranout", said && !/Releases need|Keep them/.test(shown) && before > 0 && (await count()) === before && onHost() === had1, "a sign-in that ran out, and a first host paired: the note is kept, how much there is said and not a word of it, and the host has none", [shown, before, await count(), had1, onHost()]);
    await mouse(`${Q}.sb-yes`); await ev(`(document.querySelector("#side-memory").click(), true)`); await seen(`!!document.querySelector("${Q.trim()}[open]")`);
    if (back === "acct-1") ok("G-ranout-shut", !/Releases need[^\n]*\n(?!lite)/.test(await text("dialog.win .win-body")) && (await count()) === before, "…nor in Memory, opened by whoever is there: only what the host itself has", await text(D));
    if (back === "acct-1") {
      await mouse(`${Q}.sb-yes`); await sleep(500);
      // (the host's own window onto a note for every host: nothing there says that it can be changed on that host)
      // (the newest, as the list begins with it)
      const all = H1.memory.all().filter((n) => n.scope === "global" && !n.archived && !n.superseded_by).sort((a, b) => b.updated - a.updated)[0], at = `${H1.transport.keys.id}/${all.id}`, has = (k) => ev(`!!document.querySelector(${JSON.stringify(key(`${k} ${at}`))})`);
      await mouse(key(`note ${at}`)); await until(`!!document.querySelector("dialog.win .mem-more")`); const more = await text("dialog.win .mem-more"), there = [await has("edit"), await has("pinned"), await has("archived")];
      await mouse(key(`archived ${at}`));
      ok("G-page-only", /Change it under Every host/.test(more) && there.join() === "false,false,true" && await seen(`/in Memory on the page, under Every host, not on one host/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`) && !H1.memory.get(all.id).archived, "a note for every host, listed under one as this browser has none: it isn't changed there, and that is said", [more, there, await text(D)]);
      // (signed in as before, on a page that doesn't open them, and run out once more: whose they are is known here, but not
      //  that it's they who are here. So Memory is shut, and nobody is asked)
      await ev(`(localStorage.setItem("sb-hosts-owner", "acct-1"), true)`); await load(); await ev(`(document.querySelector("#side-memory").click(), true)`); await sleep(2000);
      const shut = await ev(`document.querySelector("#side-memory").hidden && !document.querySelector("dialog.win") && !document.querySelector("${Q.trim()}")`);
      ok("G-ranout-twice", shut && (await count()) === before && onHost() === had1 && (await ev(`localStorage.getItem("sb-global-whose")`)) === "of:acct-1", "…signed in as before and run out again before they were opened: still shut", [shut, await count(), before, onHost(), had1, await ev(`document.body.innerText.slice(0, 600)`)]);
    }
    await signIn(back); await load();
    if (back === "acct-1") {
      ok("G-ranout-back", await soon(() => onHost() === had1 + 1) && (await ev(`localStorage.getItem("sb-global-whose") === null && !document.querySelector("${Q.trim()}")`)), "…signed in as before: theirs again, unasked, and the host has it", [onHost(), await text(Q)]);
    } else {
      await seen(`localStorage.getItem("sb-hosts-owner") === "acct-2"`); await openMem(); await sleep(2500);
      ok("G-ranout-other", (await ev(`localStorage.getItem("sb-hosts-owner") === "acct-2" && !document.querySelector("${Q.trim()}")`)) && (await madeHere()) === 0 && onHost() === had1, "…another account signed in: it isn't asked, this browser has none of it, and neither has the host", [await madeHere(), onHost(), had1, await text(Q)]);
    }
  }
  // (signed out with a note that no host has: it's off the page and not another account's, and there again, once and theirs, as
  //  the same account is signed in; ticked there, it's gone)
  const AWAY = "sagebrush-global-away-v1", away = (add = "") => ev(`new Promise((r) => { const q = indexedDB.open("${AWAY}", 1); q.onupgradeneeded = () => q.result.createObjectStore("rows", { keyPath: ["of", "id"] }); q.onsuccess = () => { const s = q.result.transaction("rows", "readwrite").objectStore("rows"); if (${JSON.stringify(!!add)}) s.put(window.__row); const c = s.getAll(); c.onsuccess = () => { ${add ? "" : "window.__row = c.result.filter((x) => x.id)[0];"} q.result.close(); r(c.result.filter((x) => x.id).map((x) => x.of)); }; }; })`);
  const leave = async (erase) => {
    await ev(`(document.querySelector("dialog.win")?.close(), document.querySelector(".sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu button")].find((b) => b.textContent === "Sign out").click(), true)`);
    const box = await seen(`document.querySelector("dialog[open] .sbacct-tick input")?.checked === false`, 8000), said = await text("dialog.sbacct-ask");
    if (erase) await ev(`(document.querySelector("dialog[open] .sbacct-tick input").click(), true)`);
    await signIn(null);
    await ev(`(() => { const f = window.fetch.bind(window); window.__here = 1; window.fetch = (u, ...a) => (/\\/(api\\/share\\/me|auth\\/logout)$/.test(String(u?.url ?? u)) ? Promise.resolve(new Response("{}", { status: /me$/.test(String(u?.url ?? u)) ? 401 : 200 })) : f(u, ...a)); [...document.querySelectorAll("dialog[open] .sbacct-foot button")].find((b) => b.textContent === "Sign out").click(); return true; })()`);
    return [box && /only in this browser go off the page/.test(said), await until(`!window.__here && document.readyState === "complete" && !!document.querySelector("#editor .mb")`, 30000).then(() => true, () => false)];
  };
  const inMem = async (who) => { await signIn(who); await load(); await seen(`localStorage.getItem("sb-hosts-owner") === "${who}"`); await openMem(); await sleep(2000); const t = await text("dialog.win .win-body"); return [(t.match(/Releases need/g) ?? []).length, /Another browser signed/.test(t), await ev(`!!document.querySelector("${Q.trim()}")`)]; };
  await ev(`(["sb-hosts-v1", "sb-global-whose", "sb-hosts-leaving"].forEach((k) => localStorage.removeItem(k)), localStorage.setItem("sb-hosts-owner", "acct-1"), Promise.all(["sagebrush-global-v1", "${AWAY}"].map((n) => new Promise((r) => { const q = indexedDB.deleteDatabase(n); q.onsuccess = q.onerror = () => r(true); }))))`);
  await signIn("acct-1"); await load(); await remember();
  const out1 = await leave(false), away1 = await away(), left1 = await count();
  ok("G-away", out1.join() === "true,true" && away1.join() === "acct-1" && left1 <= 0 && !(await ev(`!!document.querySelector("dialog.win")`)), "signed out with a note no host has: said so, and it's off the page, put away for them", [out1, away1, left1]);
  const two = await inMem("acct-2");
  ok("G-away-other", two.join() === "0,false,false" && (await away()).join() === "acct-1", "…another account signed in sees nothing of it, isn't asked, and it's put away still", [two, await away()]);
  const one = await inMem("acct-1"), n1 = await madeHere();
  ok("G-away-back", one.join() === "1,false,false" && n1 >= 1 && !(await away()).length, "…the same account signed in again: there again, once, theirs and unasked", [one, n1, await away(), await text(D)]);
  // (as if the page had been closed between the two steps: it's in both places)
  await ev(`(window.__row = null, true)`); const o2 = await leave(false); await away(); await ev(`(sessionStorage.setItem("row", JSON.stringify(window.__row)), true)`);
  await inMem("acct-1"); await ev(`(window.__row = JSON.parse(sessionStorage.getItem("row")), true)`); const both = await away("again"), once = await inMem("acct-1");
  ok("G-away-twice", o2.join() === "true,true" && both.join() === "acct-1" && once.join() === "1,false,false" && !(await away()).length, "…and once where a page was closed in the middle of that", [o2, both, once, await away()]);
  const out3 = await leave(true), away3 = await away(), last = await inMem("acct-1");
  ok("G-away-erased", out3.join() === "true,true" && !away3.length && last.join() === "0,false,false", "…the box ticked: gone for good", [out3, away3, last]);
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: asMe });

  // (a database that never answers: said where the notes are, instead of a list that stays empty for good)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const open = IDBFactory.prototype.open; IDBFactory.prototype.open = function (name, ...a) { return name === "sagebrush-global-v1" ? new EventTarget() : open.call(this, name, ...a); }; })()` });
  await load(); await openMem();
  ok("G-stuck", await seen(`/did not open in/.test(document.querySelector("dialog.win .win-body")?.innerText ?? "")`, 15000), "this browser's database doesn't answer: the Memory window says so", await text(D));

  console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} pass`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { await H1.stop(); } catch {}
  try { await H2.stop(); } catch {}
  chrome.kill("SIGKILL"); server?.kill("SIGKILL");
  await sleep(200);
  for (const d of [profile, home]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
