// ci: web-hosts.1 order=60 runner=bun chrome
// An agent of a host as a file, the page's side (page/host-agent-file.ts), in headless Chromium against the assembled host:
// Export… in a chat's menu, for oneself and for someone else, and the file as it lands in Downloads; Import an agent… from
// ＋ New chat and a host's page: what's in the file first, nothing taken in before the person says whose it is, someone
// else's unless they say otherwise, that person's messages marked; one that's here already is said; what's refused is said.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-file.mjs
//   (SHOTS=DIR: pictures of its dialogs there)
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { open } from "../zip/read.ts";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostfile-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder, removed at the end unless KEEP=1; its own folder inside that home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-htfile-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {};
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const r = await at[name]?.(raw, this, ctx); return r ?? call0.call(this, name, raw, ctx); };
const H = startHost({ ...hostOpts, port: 0 });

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
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const who = text("#who");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);


  const gone = async () => { await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); }))`); };
  const pairUp = async () => { await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await click("dialog[open] .sb-yes"); await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000); };
  await go(`${origin}/agents/?speed=20&setup=1`);
  await gone();
  exceptions = [];

  // ---- a chat to export: with a picture, an answer and something the chat doesn't show
  const down = join(home, "downloads"), att = join(home, "Attachments");
  mkdirSync(down); mkdirSync(att);
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: down });
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  writeFileSync(join(att, "map.png"), PNG);
  const A = H.chats.create("claude", "Numbat support").id, O = H.chats.create("open", "An open one").id;
  H.messages.setAgent(A, { handle: "support", tags: [] });
  let k = 0;
  const say = async (chat, t) => { H.chats.send(chat, { id: `m${++k}`, text: t }); for (let i = 0; i < 400 && H.chats.isRunning(chat); i++) await sleep(25); };
  await say(A, `Where do numbats live? ![map](${att}/map.png)`); await say(A, "tool made.txt"); await say(A, "Answer the people who write to us.");
  const s = (id, parent, type, content, more = {}) => ({ parentUuid: parent, isSidechain: false, type, message: { role: type, content }, uuid: `aaaaaaaa-0000-4000-8000-00000000000${id}`, timestamp: "2026-11-01T10:00:00.000Z", version: "2.1.354", ...more });
  const kept = join(home, ".sagebrush-host", "chats", A, "agent"); mkdirSync(kept, { recursive: true });
  writeFileSync(join(kept, "claude-transcript.jsonl"), [s(1, null, "user", "Numbats live in Dryandra", { isCompactSummary: true }), s(2, "aaaaaaaa-0000-4000-8000-000000000001", "assistant", [{ type: "text", text: "ONLY IN ITS CONTEXT" }])].map((x) => JSON.stringify(x)).join("\n") + "\n");

  const dlg = "dialog.host-chat-dlg[open]", D = text(dlg), titled = (t) => H.chats.list().filter((c) => c.title === t);
  const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(400); writeFileSync(join(process.env.SHOTS, `export-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const press = (words, root = dlg) => ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(root)} + " button")].find((x) => x.textContent.trim().startsWith(${JSON.stringify(words)}) && !x.disabled); b?.click(); return !!b; })()`);
  const tickOf = (words) => `[...document.querySelectorAll('${dlg} .clq-tick')].find((x) => x.textContent.startsWith(${JSON.stringify(words)}))?.querySelector("input")`, tick = (words) => ev(`(${tickOf(words)}.click(), true)`), on = (words) => ev(`${tickOf(words)} ? [${tickOf(words)}.checked, ${tickOf(words)}.disabled] : null`);
  const menuOf = async (id) => { await ev(`(document.querySelector(".tmenu")?.remove(), document.querySelector('#threads .thread[data-thread="${id}"]').parentElement.querySelector(".thread-more").click(), true)`); return ev(`[...document.querySelectorAll(".tmenu button")].map((b) => b.textContent)`); };
  const showChat = async (id) => { await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await until(`document.querySelector('#threads .thread.on')?.dataset.thread === "${id}"`, 8000); };
  const give = async (path) => { const { root } = await send("DOM.getDocument", { depth: 0 }), { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: `${dlg} input[type=file]` }); await send("DOM.setFileInputFiles", { files: [path], nodeId }); };
  const landed = async () => { for (let i = 0; i < 200; i++) { const f = readdirSync(down).filter((x) => x.endsWith(".sbagent.zip")); if (f.length) return join(down, f[0]); await sleep(50); } return null; };
  const unzip = async (f) => { const z = open(new Uint8Array(readFileSync(f)), { accept: () => true, caps: { entries: 100, perEntry: () => 1e7, total: 1e8 } }), o = {}; for (const e of z.entries) o[e.name] = Buffer.from(await z.read(e.name)); return o; };
  const incoming = () => { const d = join(home, ".sagebrush-host", "incoming"); return existsSync(d) ? readdirSync(d).filter((f) => /^(up|out)-/.test(f)) : []; };
  const nothingLeft = async () => { for (let i = 0; i < 100 && incoming().length; i++) await sleep(50); return incoming().length === 0; };

  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await pairUp();
  await until(`!!document.querySelector('#threads .thread[data-thread="${A}"]')`, 10000);

  // ---- Export…
  ok("AF-menu", (await menuOf(A)).includes("Export…") && !(await menuOf(O)).includes("Export…"), "a chat on a host has Export… in its menu, an open model's hasn't", [await menuOf(A), await menuOf(O)]);
  const loaded = () => ev(`performance.getEntriesByType("resource").some((x) => new URL(x.name).pathname.endsWith("/agent-file.js"))`);
  const beforeOpen = await loaded();
  await menuOf(A); await press("Export…", ".tmenu"); await until(`!!document.querySelector("${dlg} .clq-tick")`);
  ok("AF-lazy", !beforeOpen && await loaded(), "the dialog script arrives only on opening Export");
  ok("AF-export-asks", JSON.stringify([await on("For me"), await on("For someone else"), await on("Also what the agent knows")]) === "[[true,false],[false,false],[false,true]]", "for oneself unless it's said otherwise", await ev(D));
  await shot("1-dialog");
  await press("Export"); await until(`/Downloaded /.test(${D})`);
  const mine = await landed(), z = mine && await unzip(mine);
  ok("AF-export-me", mine?.endsWith("Numbat-support.sbagent.zip") && /ONLY IN ITS CONTEXT/.test(z["context/claude.jsonl"]) && /made\.txt/.test(z["log.jsonl"]) && z["files/map.png"]?.equals(PNG), "for oneself: a file named after the chat lands in Downloads, with all of it", [mine, z && Object.keys(z)]);
  ok("AF-export-said", /3 messages, 1 file\./.test(await ev(D)) && /Whoever has the file can read all of it/.test(await ev(D)) && /What's not in it/.test(await ev(D)) && await nothingLeft(), "what's in it is said, and the host keeps none of it", [await ev(D), incoming()]);
  await shot("2-done");
  await press("Close"); rmSync(join(home, "mine.sbagent.zip"), { force: true }); writeFileSync(join(home, "mine.sbagent.zip"), readFileSync(mine)); rmSync(mine);
  await menuOf(A); await press("Export…", ".tmenu"); await until(`!!document.querySelector("${dlg} .clq-tick")`); await tick("For someone else");
  ok("AF-export-knows", JSON.stringify(await on("Also what the agent knows")) === "[false,false]", "for someone else, what the agent knows only if it's ticked");
  ok("AF-export-notes", /Notes from your memory and shared pages that Sagebrush sent it are taken out, but ones it read itself or repeated can still be there/.test(await ev(D)), "the box names the person's notes", await ev(D));
  await shot("2b-knows");
  await press("Export"); await until(`/Downloaded /.test(${D})`);
  const their = await landed(), z2 = their && await unzip(their);
  ok("AF-export-other", z2 && !z2["context/claude.jsonl"] && !/tool_call/.test(z2["log.jsonl"]) && /Where do numbats live/.test(z2["log.jsonl"]) && /Read it through before you give it away/.test(await ev(D)), "for someone else: only what the two wrote, and it says to read it through", z2 && Object.keys(z2));
  await press("Close"); rmSync(their);
  at["agentfile.export"] = () => ({ error: { code: -32602, message: "it's working just now" } });
  await menuOf(A); await press("Export…", ".tmenu"); await until(`!!document.querySelector("${dlg} .primary")`); await press("Export");
  ok("AF-export-no", await seen(`/Not exported: it's working just now\\./.test(${D})`) && await ev(`!document.querySelector("${dlg} .primary").disabled`), "refused: why, and it can be tried again", await ev(D));
  at["agentfile.export"] = () => ({ error: { code: -32601, message: "no" } }); await press("Export");
  ok("AF-old", await seen(`/Not exported: update Sagebrush on lab box first\\./.test(${D})`), "a host from before it: said to update it", await ev(D));
  delete at["agentfile.export"]; await press("Cancel");

  // ---- someone else's file, from ＋ New chat
  const file = join(home, "theirs.sbagent"), before = H.chats.list().length;
  const plot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  writeFileSync(join(att, "unrelated.png"), PNG);
  { const { AgentFile } = await import("../../host/src/agentfile/write.ts"), f = new AgentFile(file), m = JSON.parse(z["manifest.json"]);
    const log = String(z["log.jsonl"]).trim().split("\n").map((l) => JSON.parse(l));
    const answer = log.findLast((e) => e.params.event?.type === "text_delta").params.event;
    answer.attached = [join(att, "unrelated.png")]; // A path supplied by the ZIP itself must be ignored.
    answer.text = `The answer. ![plot](agentfile:files/plot.png) ![unrelated](${att}/unrelated.png)`;
    f.add("log.jsonl", log.map((e) => JSON.stringify(e)).join("\n") + "\n");
    f.add("files/plot.png", plot);
    for (const n of ["context/claude.jsonl", "files/map.png"]) f.add(n, z[n]);
    f.finish({ ...m, agent: { ...m.agent, title: "CoCalc support", name: "helpdesk" }, from: { kind: "cocalc", name: "a project", id: "ab".repeat(32) } }); }
  const newMenu = async () => { await ev(`(document.querySelector(".new-menu")?.remove(), [...document.querySelectorAll("button")].find((b) => b.id === "new-thread" || /^(＋|\\+) ?New chat/.test(b.textContent))?.click(), true)`); return seen(`!!document.querySelector(".new-menu")`, 5000); };
  ok("AF-new-menu", await newMenu() && /Import an agent…/.test(await ev(text(".new-menu"))), "＋ New chat has Import an agent…", await ev(text(".new-menu")));
  await shot("3-new-chat");
  await press("Import an agent…", ".new-menu"); await until(`!!document.querySelector("${dlg} input[type=file]")`);
  writeFileSync(join(home, "not.sbagent"), "hello"); await give(join(home, "not.sbagent"));
  ok("AF-not-one", await seen(`/Not imported: it can't be read as an agent's file/.test(${D})`) && await nothingLeft(), "a file that isn't one: said, and nothing of it stays there", [await ev(D), incoming()]);
  await give(file); await until(`/Someone else made it/.test(${D})`);
  const facts = await ev(D);
  ok("AF-facts", /CoCalc support/.test(facts) && /@helpdesk/.test(facts) && /CoCalc, a project/.test(facts) && /3 messages, 2 files/.test(facts) && /Where do numbats live\?/.test(facts) && /The answer/.test(facts) && H.chats.list().length === before, "what's in the file is shown first: which agent, from where, its first and last message; nothing is taken in yet", facts);
  ok("AF-theirs-first", JSON.stringify([await on("Someone else made it"), await on("Go on as if it were mine"), await on("I made it"), await on("The old agent is stopped")]) === "[[true,false],[false,false],[false,false],[false,true]]", "someone else's, unless the person says otherwise, and not as if it were theirs");
  await shot("4-what-is-in-it");
  await press("Import"); await until(`!document.querySelector("${dlg}")`);
  const S = titled("CoCalc support")[0], meta = S && H.chats.get(S.id).meta;
  ok("AF-theirs", meta?.mode === "default" && !meta.started && H.messages.handleOf(S.id) === "helpdesk-2" && await nothingLeft(), "imported: it asks, doesn't go on in what the other knew, and the file is gone from the host", meta);
  ok("AF-shown", await seen(`document.querySelector('#threads .thread.on')?.dataset.thread === "${S.id}" && document.querySelectorAll("#log .user").length === 3`), "its chat is shown", await ev(who));
  ok("AF-marked", (await ev(`[...document.querySelectorAll("#log .user")].filter((x) => x.querySelector(".tag")?.textContent === "Someone else").length`)) === 3 && await seen(`!!document.querySelector("#log .user img")?.naturalWidth`), "each message there says that someone else wrote it, and its picture shows", await ev(text("#log")));
  ok("AF-reply-picture", await seen(`!!document.querySelector('#log .msg img[alt="plot"]')?.naturalWidth`, 3500) && !await ev(`!!document.querySelector('#log .msg img[alt="unrelated"]')?.naturalWidth`), "the answer shows its own picture, only from the file", await ev(text("#log")));
  await menuOf(S.id); await press("Export…", ".tmenu"); await until(`!!document.querySelector("${dlg} .clq-tick")`); await press("Export"); await until(`/Downloaded /.test(${D})`);
  const copy = await landed(), again = await unzip(copy), files = Object.keys(again).filter((n) => n.startsWith("files/"));
  ok("AF-reply-copy", files.length === 2 && files.some((n) => again[n].equals(PNG)) && again["files/plot.png"]?.equals(plot) && again["log.jsonl"].includes("![plot](agentfile:files/plot.png)"), "For me keeps both pictures and their places, leaving an unrelated file alone", files);
  await press("Close"); rmSync(copy);
  await shot("5-imported");
  await say(S.id, "What do you know of numbats?");
  ok("AF-mine-now", await seen(`[...document.querySelectorAll("#log .user")].length === 4 && !/Someone else/.test([...document.querySelectorAll("#log .user")].at(-1).innerText)`), "what the person writes then is theirs");

  // ---- the same again, from the host's page: said; the person's own, in the old one's place
  const hostPage = async () => { await ev(`(document.querySelector("#threads .thost-name").click(), true)`); await until(`!!document.querySelector("dialog.host-page-dlg[open]")`); await ev(`(document.querySelector("dialog.host-page-dlg .hp-details").open = true)`); await press("Import an agent…", "dialog.host-page-dlg"); await until(`!!document.querySelector("${dlg} input[type=file]")`); };
  await hostPage(); await give(file); await until(`/Someone else made it/.test(${D})`);
  ok("AF-again", /It's here already: @helpdesk-2, since .*This makes one more/.test(await ev(D)), "one that's here already: said before anything", await ev(D));
  await shot("6-again");
  await press("Cancel"); ok("AF-cancel", await nothingLeft() && titled("CoCalc support").length === 1, "cancelled: nothing is taken in, nothing stays", incoming());
  await hostPage(); await give(join(home, "mine.sbagent.zip")); await until(`/I made it/.test(${D})`); await tick("Go on as if it were mine"); await tick("I made it");
  ok("AF-mine-ticks", JSON.stringify([await on("Go on as if it were mine"), await on("The old agent is stopped")]) === "[[false,true],[false,false]]", "the person's own: the other's choices are off");
  await press("Import"); await until(`!document.querySelector("${dlg}")`);
  const M = titled("Numbat support").find((c) => c.id !== A), mm = M && H.chats.get(M.id).meta;
  ok("AF-mine", mm && mm.mode === undefined && mm.started && H.messages.handleOf(M.id) === "support-2" && await seen(`document.querySelector('#threads .thread.on')?.dataset.thread === "${M.id}" && !/Someone else/.test(${text("#log")})`), "the person's own: it goes on in what it knew, does what a new chat here does, and its messages are the person's", mm);

  // ---- the window is closed while the file is on its way
  await hostPage();
  let sent = 0;
  at["agentfile.put"] = () => { sent++; };
  await ev(`(() => {
    const slice = File.prototype.slice;
    File.prototype.slice = function (...args) {
      delete File.prototype.slice;
      const piece = slice.apply(this, args);
      piece.arrayBuffer = () => new Promise((resolve) => {
        window.finishReading = async () => resolve(await Blob.prototype.arrayBuffer.call(piece));
      });
      return piece;
    };
  })()`);
  await give(file); await until("!!window.finishReading"); await press("Cancel");
  await ev("window.finishReading()"); await sleep(300); delete at["agentfile.put"];
  ok("AF-close-before-upload", sent === 0 && await nothingLeft(), "cancel while reading the first part sends nothing to the host", sent);
  let put = 0, letGo; at["agentfile.look"] = () => new Promise((r) => { put++; letGo = r; });
  await hostPage(); await give(file); for (let i = 0; i < 200 && !put; i++) await sleep(25);
  await press("Cancel"); delete at["agentfile.look"]; letGo(null);
  ok("AF-gone", put === 1 && await nothingLeft() && !(await ev(`!!document.querySelector("${dlg}")`)) && titled("CoCalc support").length === 1, "closed while it's read: nothing is taken in, and nothing stays", [put, incoming()]);

  // …and while a part of it is: what the host made of that part goes too, or four such would stand in the way of the next file
  const large = join(home, "large.sbagent.zip");
  { const { AgentFile } = await import("../../host/src/agentfile/write.ts"), g = new AgentFile(large), { files, ...m } = JSON.parse(z["manifest.json"]); for (const n of ["log.jsonl", "context/claude.jsonl", "files/map.png"]) g.add(n, z[n]); g.add("files/report.pdf", Buffer.alloc(240_000, 65)); g.finish(m); }
  let part; at["agentfile.put"] = () => new Promise((r) => { part = r; });
  await hostPage(); await give(large); for (let i = 0; i < 200 && !part; i++) await sleep(25);
  await press("Cancel"); delete at["agentfile.put"]; part(null); for (let i = 0; i < 40 && !incoming().length; i++) await sleep(25);
  ok("AF-gone-part", !!part && await nothingLeft(), "closed while its first part is sent: nothing of it stays on the host", incoming());

  // ---- closed once it's being imported: it can't be taken back, so there's no Cancel, and what it says is what happens
  let into; at["agentfile.import"] = () => new Promise((r) => { into = r; });
  await hostPage(); await give(file); await until(`/Someone else made it/.test(${D})`); await press("Import"); for (let i = 0; i < 200 && !into; i++) await sleep(25);
  const says = await ev(D), none = !(await press("Cancel")), shown = await ev(`document.querySelector("#threads .thread.on")?.dataset.thread`);
  ok("AF-close-late", none && /lab box goes on with it if you close this/.test(says) && await press("Close"), "while it's imported: Close, not Cancel, and that the host goes on with it", says);
  delete at["agentfile.import"]; into(null);
  ok("AF-late-there", await seen(`/Imported/.test(document.body.innerText)`) && await nothingLeft() && titled("CoCalc support").length === 2 && (await sleep(500), await ev(`document.querySelector("#threads .thread.on")?.dataset.thread`)) === shown, "…it's there then, said, and the person stays where they are", titled("CoCalc support").length);

  // ---- on a phone, and in the dark
  if (process.env.SHOTS) {
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await hostPage(); await give(file); await until(`/Someone else made it/.test(${D})`); await shot("7-dark");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await shot("8-phone");
    ok("AF-phone", await ev(`(() => { const r = document.querySelector("${dlg}").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && document.querySelector("${dlg}").scrollWidth <= document.querySelector("${dlg}").clientWidth + 1; })()`), "it fits a phone");
    await press("Cancel");
  }
  // A sign-out removes the window without a close event. Observe the dialog's own cancellation signal.
  await ev(`(() => {
    const listen = window.addEventListener;
    window.addEventListener = function (type, listener, options) {
      if (type === "sb-hosts-forgotten" && options?.signal) { window.fileSignal = options.signal; window.addEventListener = listen; }
      return listen.call(this, type, listener, options);
    };
  })()`);
  await hostPage(); await give(file); await until(`/Someone else made it/.test(${D})`);
  into = null; at["agentfile.import"] = () => new Promise((r) => { into = r; });
  await press("Import"); for (let i = 0; i < 200 && !into; i++) await sleep(25);
  await ev(`(() => {
    window.late = [];
    new MutationObserver((rows) => { for (const r of rows) for (const n of r.addedNodes) window.late.push(n.textContent); }).observe(document.querySelector("#toast"), { childList: true });
    localStorage.removeItem("sb-hosts-v1");
    new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget");
  })()`);
  ok("AF-forget", !!into && await seen(`!document.querySelector("${dlg}") && window.fileSignal?.aborted`, 2500), "signing out in another tab closes the window and cancels the page's work");
  delete at["agentfile.import"]; into(null); await sleep(500);
  const late = await ev("window.late");
  ok("AF-forget-late", !late.some((s) => /imported/i.test(s)), "no notice from the old import after signing out", late);
  ok("AF-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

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
