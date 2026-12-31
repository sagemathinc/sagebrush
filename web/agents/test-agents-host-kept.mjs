// ci: web-hosts.1 order=61 runner=bun chrome
// The files of a paired host this browser read lately, kept in it (workspace/file-cache.ts), in headless Chromium with the
// assembled host (host/src/main.ts). With no host paired, nothing is made for them. The host stopped and the page
// loaded again: a text, a picture, a board, a notebook and a .tex read here before open all the same, from the tree
// and from a link in a chat, each as it was and read only; one never read here is said to open later. The host back, a
// file changed there meanwhile: what it has now is shown, and can be written in; so too for a notebook, a picture
// and a .tex changed while no page was open. Two tabs share what's kept. This browser removed at the host, as the page
// is open or while none is: what's kept goes, of its chats too, but for the words typed and not sent; not when a relay doesn't admit it for now. The host forgotten, here or in the classic page: nothing of its files is left.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-kept.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { newDevice, pairedClient } from "../../host/test/client.mjs";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostkept-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-hosthome-")), at = (n) => join(home, "proj", n);
mkdirSync(join(home, "proj"), { recursive: true });
writeFileSync(at("words.txt"), "first words");
writeFileSync(at("other.txt"), "other words");
writeFileSync(at("unread.txt"), "never read here");
writeFileSync(at("pic.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC", "base64"));
writeFileSync(at("plan.board.json"), JSON.stringify({ format: "sagebrush-board", version: 1, title: "Plan", nodes: [{ id: "a", text: "A note." }], edges: [] }));
writeFileSync(at("sums.ipynb"), JSON.stringify({ cells: [{ cell_type: "code", id: "c1", metadata: {}, source: "x = 1", outputs: [], execution_count: null }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }));
writeFileSync(at("paper.tex"), "\\documentclass{article}\n\\begin{document}\nHello from the host.\n\\end{document}\n");
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });
const LOC = `machine:${H.transport.keys.id}`, hostPort = H.transport.loopbackPort;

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
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const seen = async (expr, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
  const until = async (expr, ms = 20000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
  const there = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (f()) return true; return false; };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`); await sleep(300); };

  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  const says = (word) => `/${word}/.test([...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === ${JSON.stringify(LOC)})?.textContent ?? "")`;
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const shown = `[...document.querySelectorAll('#artifacts .pane-host')].find((h) => !h.hidden)`;
  const named = (name) => `${shown}?.querySelector('.place-name')?.textContent === ${JSON.stringify(name)}`;
  const saved = `${shown}?.querySelector('.saved')?.textContent ?? ""`;
  const dbs = () => ev(`(async () => (await indexedDB.databases()).map((d) => d.name))()`), DB = "sagebrush-place-files-v1";
  const kept = () => ev(`(async () => { const db = await new Promise((ok, no) => { const q = indexedDB.open(${JSON.stringify(DB)}); q.onsuccess = () => ok(q.result); q.onerror = no; }); const l = await new Promise((ok) => { const q = db.transaction("files").objectStore("files").getAll(); q.onsuccess = () => ok(q.result); }); db.close(); return l.map((r) => r.path + " " + r.bytes.length).sort(); })()`);
  /** each kind of file, and that it's shown with what's in it */
  const VIEWS = [
    ["words.txt", `/first words/.test(${shown}?.textContent ?? "")`],
    ["other.txt", `/other words/.test(${shown}?.textContent ?? "")`],
    ["pic.png", `${shown}?.querySelector('img.host-img')?.naturalWidth === 8`],
    ["plan.board.json", `/Shown live|Saved|Read only|Not connected/.test(${saved})`],
    ["sums.ipynb", `[...${shown}?.querySelectorAll('.nb-root .cell textarea') ?? []].some((t) => t.value === "x = 1")`],
    ["paper.tex", `/Hello from the host/.test(${shown}?.querySelector('iframe.tex-frame')?.contentDocument?.querySelector('.tex-page .tex-src')?.value ?? "")`],
  ];

  // ---- no host yet: nothing is made for files of one
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: "{ const f = IDBFactory.prototype.open; window.__opened = []; IDBFactory.prototype.open = function (...a) { window.__opened.push(a[0]); return f.apply(this, a); }; }" });
  await go(`${origin}/agents/?speed=20&setup=2`);
  await sleep(1000);
  const opened = await ev("window.__opened");
  ok("KF-none", !(await dbs()).includes(DB) && opened.length > 0 && !opened.includes(DB), "with no host paired, the browser gets no database for hosts' files, not for a moment either", { has: await dbs(), opened });
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });

  // ---- paired, and each file read once
  let pairs = 0;
  const pair = async () => {
    await go(`${origin}/agents/?speed=20&again=${++pairs}#${H.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await press(`document.querySelector('dialog[open] .sb-yes')`);
    await until(`!!${row("proj")}`);
    // (paired again: the folder may be open still)
    if (pairs === 1 || !(await seen(`!!${row("words.txt")}`, 2000))) await press(row("proj"));
    await until(`!!${row("words.txt")}`);
  };
  /** other.txt opened after pairing again (a new chat on the host opens just then, in place of a file opened before it) */
  const readOther = async () => {
    for (let i = 0; i < 5; i++) { await press(row("other.txt")); if (await seen(`${named("other.txt")} && /other words/.test(${shown}?.textContent ?? "")`, 4000)) return; }
    throw new Error("other.txt isn't shown");
  };
  await pair();
  let link = "";
  for (const [name, is] of VIEWS) {
    await press(row(name));
    if (!(await seen(`${named(name)} && ${is}`, 40000))) throw new Error(`${name} isn't shown: ${await ev(`${shown}?.textContent.slice(0, 200)`)}`);
    if (name === "other.txt") link = await ev(`${shown}.querySelector('.place-copy').title`);
  }
  // (a chat with the file's address in it: a link)
  await ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`);
  await until(`!!document.querySelector("#editor textarea")`, 5000);
  await ev(`(document.querySelector("#editor textarea").focus(), true)`);
  await send("Input.insertText", { text: `see ${link}` });
  await ev(`(document.querySelector('#editor textarea').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true })), true)`);
  const chip = `document.querySelector('#log .sb-chip')`;
  // (answered, and the chat kept in this browser: it's there while the host is away)
  const chats = `(async () => { if (!(await indexedDB.databases()).some((d) => d.name === "sagebrush-host-chats-v1")) return 0; const db = await new Promise((r) => { const q = indexedDB.open("sagebrush-host-chats-v1"); q.onsuccess = () => r(q.result); }); const n = await new Promise((r) => { const q = db.transaction("chats").objectStore("chats").count(); q.onsuccess = () => r(q.result); }); db.close(); return n; })()`;
  ok("KF-link", await seen(`!!document.querySelector('#log .turn .msg') && !!${chip}`, 20000) && await seen(`${chats}.then((n) => n > 0)`), "a message with the file's address: a link", { link, log: await ev(`document.querySelector("#log")?.textContent.slice(0, 200)`) });
  const all = await kept();
  ok("KF-kept", VIEWS.every(([name]) => all.some((x) => x.startsWith(`/proj/${name} `))) && !all.some((x) => /unread/.test(x)), "each file read here is kept in this browser, one that wasn't read isn't", all);

  // ---- the host stopped, the page loaded again: what was read here opens
  H.stop();
  await until(says("offline"), 10000);
  await send("Page.reload");
  await sleep(300);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  await until(`!!${row("words.txt")} && ${says("offline")}`, 20000);
  for (const [name, is] of VIEWS) {
    await press(row(name));
    ok(`KF-away-${name}`, await seen(`${named(name)} && ${is}`, 20000), `the host away, the page loaded again: ${name} opens as it was read`, await ev(`${shown}?.textContent.slice(0, 200)`));
  }
  const toasts = `[...document.querySelectorAll('body *')].some((e) => !e.children.length && /is offline: its files open when it's back/.test(e.textContent))`;
  await seen(`!${toasts}`, 6000);
  await press(row("unread.txt"));
  ok("KF-away-unread", await seen(toasts, 5000) && await ev(named("paper.tex")), "…one never read here: said, and nothing opened", await ev(`${shown}?.textContent.slice(0, 100)`));
  await until(`!!${chip}`);
  await press(chip);
  ok("KF-away-link", await seen(`${named("other.txt")} && /other words/.test(${shown}?.textContent ?? "")`), "…and a link in a chat opens it too", await ev(`${shown}?.textContent.slice(0, 200)`));

  // ---- read only till the host is back; then what it has now, by itself, and that can be written in
  const toggle = `[...${shown}.querySelectorAll('.mode-toggle')].find((b) => !b.hidden && b.offsetParent !== null && /Edit/.test(b.textContent))`;
  await press(row("words.txt"));
  await until(`${named("words.txt")} && /first words/.test(${shown}?.textContent ?? "")`);
  ok("KF-away-read-only", await seen(`/Read only|Not connected/.test(${saved})`, 5000) && !(await ev(`!!${toggle} || !!${shown}.querySelector("textarea.lf-edit")`)), "a kept text is read only while its host is away, and says so", await ev(saved));
  writeFileSync(at("words.txt"), "theirs");
  H = startHost({ ...hostOpts, port: hostPort });
  ok("KF-back-newer", await seen(`${named("words.txt")} && /theirs/.test(${shown}?.textContent ?? "") && !/first words/.test(${shown}?.textContent ?? "")`, 40000), "the host back, the file changed there meanwhile: what it has now is shown, by itself", await ev(`${shown}?.textContent.slice(0, 200)`));
  await until(`!!${toggle}`, 10000);
  await press(toggle);
  await until(`!!${shown}.querySelector('textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = ${shown}.querySelector('textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " and mine" });
  ok("KF-back-saved", await there(() => readFileSync(at("words.txt"), "utf8") === "theirs and mine"), "…and an edit then is saved over that", readFileSync(at("words.txt"), "utf8"));

  // ---- a kept file changed on the host while no page was open: the newer one is what stays shown
  await send("Page.navigate", { url: "about:blank" });
  writeFileSync(at("sums.ipynb"), readFileSync(at("sums.ipynb"), "utf8").replace("x = 1", "x = 22"));
  writeFileSync(at("paper.tex"), readFileSync(at("paper.tex"), "utf8").replace("Hello from the host", "Hello again"));
  writeFileSync(at("pic.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAIAAAACDbGyAAAAEUlEQVR4nGNQSFiAjBgo5AMAWQwcIZVwlNAAAAAASUVORK5CYII=", "base64"));
  await go(`${origin}/agents/?speed=20`);
  await until(`!!${row("sums.ipynb")} && !(${says("offline")})`, 20000);
  await press(row("sums.ipynb"));
  ok("KF-newer-notebook", await seen(`${named("sums.ipynb")} && [...${shown}.querySelectorAll('.nb-root .cell textarea')].some((t) => t.value === "x = 22")`, 20000), "a notebook changed on the host since it was read here: as it is now");
  await press(row("pic.png"));
  ok("KF-newer-picture", await seen(`${named("pic.png")} && ${shown}?.querySelector('img.host-img')?.naturalWidth === 5`, 20000), "a picture too");
  await press(row("paper.tex"));
  ok("KF-newer-tex", await seen(`${named("paper.tex")} && /Hello again/.test(${shown}?.querySelector('iframe.tex-frame')?.contentDocument?.querySelector('.tex-page .tex-src')?.value ?? "")`, 40000), "a .tex too", await ev(`${shown}?.querySelector('iframe.tex-frame')?.contentDocument?.querySelector('.tex-src')?.value`));

  // ---- two tabs of the browser: a file read anew in one is what the other opens, not the copy it saw first
  const both = "agreed in both tabs";
  await press(row("other.txt")); // (this tab has looked at what's kept: words.txt as it was)
  await until(`${named("other.txt")} && /other words/.test(${shown}?.textContent ?? "")`);
  const opened2 = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${origin}/agents/?speed=20`)}`, { method: "PUT" }).then((r) => r.json());
  const tab2 = new WebSocket(opened2.webSocketDebuggerUrl);
  await new Promise((r) => (tab2.onopen = r));
  let n2 = 0;
  const waiting2 = new Map();
  tab2.onmessage = (e) => { const m = JSON.parse(e.data); waiting2.get(m.id)?.(m.result); waiting2.delete(m.id); };
  const ev2 = async (expression) => (await new Promise((r) => { const id = ++n2; waiting2.set(id, r); tab2.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); }))?.result?.value;
  const until2 = async (expr, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev2(expr).catch(() => false)) return; throw new Error("timeout in the other tab: " + expr); };
  await until2(`!!${row("words.txt")} && !(${says("offline")})`);
  writeFileSync(at("words.txt"), both);
  await ev2(`(${row("words.txt")}.click(), true)`);
  await until2(`${named("words.txt")} && ${shown}.textContent.includes(${JSON.stringify(both)})`);
  const rowOf = async () => (await kept()).find((x) => x.startsWith("/proj/words.txt "));
  for (let i = 0; i < 100 && (await rowOf()) !== `/proj/words.txt ${both.length}`; i++) await sleep(50);
  const before = await rowOf();
  // (this tab in front again: one behind isn't drawn)
  await send("Page.bringToFront");
  H.stop();
  await until(says("offline"), 10000);
  await press(row("words.txt"));
  ok("KF-tabs", before === `/proj/words.txt ${both.length}` && await seen(`${named("words.txt")} && ${shown}.textContent.includes(${JSON.stringify(both)})`, 10000), "a file read anew in another tab, the host away: this tab opens that, not what it was before", { before, shows: await ev(`${shown}?.textContent.slice(0, 200)`) });
  await sleep(500);
  ok("KF-tabs-kept", (await rowOf()) === `/proj/words.txt ${both.length}`, "…and it's what stays kept", await rowOf());
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${opened2.id}`);
  H = startHost({ ...hostOpts, port: hostPort });
  await until(`!(${says("offline")})`, 40000);

  // ---- this browser removed at the host: none of its files is left here; a relay's no is only for now
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const W = window.WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); if (String(a[0]).includes(":${hostPort}/")) window.__ws = this; } }; }` });
  await go(`${origin}/agents/?speed=20&removed=1`);
  await until(`!!${row("other.txt")} && !(${says("offline")})`, 20000);
  // (noted by the page itself as its row says so: the next try may let it in before this test looks)
  await ev(`(window.__no = new MutationObserver(() => { if (${says("offline")}) window.__saidNo = true; }), __no.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true }), window.__ws.onclose({ code: 4403, reason: "not admitted: sign in" }), true)`);
  ok("KF-relay-no", await seen(`window.__saidNo === true && (__no.disconnect(), true)`, 5000) && (await sleep(1000), (await kept()).length > 0), "a relay that doesn't admit this browser now: what's kept stays", await kept());
  const owner = (await pairedClient({ url: `ws://127.0.0.1:${hostPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code })).client;
  const removeOthers = async () => { const l = (await owner.call("device.list", {})).result.devices.filter((d) => !d.current); for (const d of l) await owner.call("device.remove", { key: d.key }); return l.length; };
  // (three chats there, each read here: one with words typed and not sent, one only read, one shown)
  const PLAN = "the plan of the talk", NOTES = "notes about May", SHOWN = "the list of errands";
  const ids = {};
  for (const title of [PLAN, NOTES, SHOWN]) {
    const id = (ids[title] = (await owner.call("chat.create", { agent: "claude", title })).result.conversation.id);
    await owner.call("chat.send", { conversation: id, id: `m-${id}`, text: `hello from ${title}` });
  }
  const chatRow = (title) => `document.querySelector('#threads .thread[data-thread="${ids[title]}"]')`, log = `document.querySelector("#log")?.textContent ?? ""`;
  const readChat = async (title) => {
    await until(`!!${chatRow(title)}`, 10000);
    for (let i = 0; i < 5; i++) { await press(chatRow(title)); if (await seen(`(${log}).includes("hello from ${title}") && document.querySelectorAll("#log .turn .msg").length > 0`, 4000)) return; }
    throw new Error(`${title} isn't shown: ${await ev(log)}`);
  };
  const type = async (t) => { await ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`); await until(`!!document.querySelector("#editor textarea")`, 5000); await ev(`(document.querySelector("#editor textarea").focus(), true)`); await send("Input.insertText", { text: t }); await sleep(500); };
  const box = `(document.querySelector("#editor textarea")?.value ?? "") + (document.querySelector("#editor")?.innerText ?? "")`;
  const chatsLeft = async () => { const l = await ev(`localStorage.getItem("sb-host-chat-lists-v1") ?? ""`); return { rows: await ev(chats), titles: [PLAN, NOTES, SHOWN].filter((t) => l.includes(t)) }; };
  // (what else is kept of the host: its sign-ins and models, and the names of its files, wherever they are)
  const others = () => ev(`(() => { const of = (k) => { try { return JSON.parse(localStorage.getItem(k) ?? "{}")[${JSON.stringify(LOC.slice(8))}] !== undefined; } catch { return true; } }, l = [];
    if (of("sb-host-facts-v1")) l.push("facts"); if (of("sb-host-models-v1")) l.push("models");
    for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (/other\\.txt|words\\.txt|\\/proj/.test(s.getItem(k))) l.push(k);
    return l; })()`);
  const noChats = async () => { for (let i = 0; i < 100; i++) { const l = await chatsLeft(); if (!l.rows && !l.titles.length) return true; await sleep(100); } return false; };
  const none = async () => { for (let i = 0; i < 100; i++) { if (!(await kept()).length) return true; await sleep(100); } return false; };
  await go(`${origin}/agents/?speed=20&removed=2`);
  await until(`!!${row("other.txt")} && !(${says("offline")})`, 20000);
  const WORDS = "words not sent yet";
  await readChat(PLAN);
  await type(WORDS);
  await readChat(NOTES);
  await readChat(SHOWN);
  await until(`${chats}.then((n) => n >= 3)`);
  const had = (await kept()).length, hadChats = await chatsLeft(), hadOthers = await others();
  ok("KF-removed", had > 0 && (await removeOthers()) > 0 && await none(), "this browser removed at the host: its files kept here go", { had, left: await kept() });
  ok("KF-removed-chats", hadChats.titles.length === 3 && await noChats(), "…and its chats, and their names", { hadChats, left: await chatsLeft() });
  ok("KF-removed-list", await seen(`!/see lab/.test(document.querySelector("#threads").innerText) && !!${chatRow(PLAN)} && !!${chatRow(SHOWN)} && (${log}).includes("hello from ${SHOWN}")`, 5000), "…the list has those open in this page, till it's left", await ev(`document.querySelector("#threads")?.innerText.slice(0, 300)`));
  // (left, and the page loaded anew: nothing is kept again as it goes, or after)
  await go(`${origin}/agents/?speed=20&removed=4`);
  await until(`!!${chatRow(PLAN)} && ${says("offline")}`, 20000);
  await sleep(1500);
  ok("KF-removed-again", await noChats() && await ev(`!${chatRow(NOTES)} && !${chatRow(SHOWN)} && !(${chatRow(PLAN)}.textContent).includes("${PLAN}")`), "…none of them after the page is loaded again", { left: await chatsLeft(), list: await ev(`document.querySelector("#threads")?.innerText.slice(0, 300)`) });
  const leftOthers = await others();
  ok("KF-removed-names", ["facts", "models", "sb-files-v1", "sb-files-open-v1", "sb-files-recent-v1", "sb-home-tabs-v1"].every((k) => hadOthers.includes(k)) && !leftOthers.length, "…nor its sign-ins, its models or the names of its files", { hadOthers, leftOthers });
  await press(chatRow(PLAN));
  ok("KF-removed-words", await seen(`(${box}).includes("${WORDS}")`, 5000), "…what was typed there and not sent is in its box", await ev(box));
  await pair();
  await until(`!!${chatRow(NOTES)} && (${chatRow(PLAN)}?.textContent ?? "").includes("${PLAN}")`);
  await readChat(PLAN);
  ok("KF-paired-words", await seen(`(${box}).includes("${WORDS}")`, 5000) && await seen(`${chats}.then((n) => n > 0)`), "paired again: its chats are there, and kept, and the words in their box", await ev(box));
  await readOther();
  for (let i = 0; i < 100 && !(await kept()).length; i++) await sleep(50);
  const anew = (await kept()).length;
  await send("Page.navigate", { url: "about:blank" });
  await removeOthers();
  await go(`${origin}/agents/?speed=20&removed=3`);
  ok("KF-removed-away", anew > 0 && await none(), "paired again, files are kept again; removed while no page was open: gone once the host has said so", { anew, left: await kept() });
  ok("KF-removed-away-chats", await noChats() && await seen(`!${chatRow(NOTES)} && !!${chatRow(PLAN)}`, 5000) && await ev(`localStorage.getItem("sagebrush-agents-drafts-v1")?.includes("${WORDS}")`), "…its chats too, but for the words not sent", { left: await chatsLeft(), list: await ev(`document.querySelector("#threads")?.innerText.slice(0, 300)`) });
  owner.close();
  await pair();
  await readOther();

  // ---- forgotten: none of its files is left here
  ok("KF-still", (await kept()).length > 0, "(files are kept)");
  const forgotten = async () => {
    await press(`document.getElementById("sb-hosts-btn")`);
    await until(`!!document.querySelector('.sb-hosts-list .sb-forget')`, 10000);
    await press(`document.querySelector('.sb-hosts-list .sb-forget')`);
    let left = [DB];
    for (let i = 0; i < 100 && left.includes(DB); i++) { await sleep(100); left = await dbs(); }
    return left;
  };
  let left = await forgotten();
  ok("KF-forgotten", !left.includes(DB), "the host forgotten: its files kept here are gone", left);
  // (…and in the classic page, which shows none of them)
  await pair();
  await readOther();
  const again = (await kept()).length;
  await go(`${origin}/agents/?speed=20&ui=classic`);
  await until(`!!document.getElementById("sb-hosts-btn")`, 10000);
  left = await forgotten();
  ok("KF-forgotten-classic", again > 0 && !left.includes(DB), "forgotten in the classic page: gone too", { again, left });
  ok("KF-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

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
