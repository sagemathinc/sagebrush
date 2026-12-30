// ci: web-hosts.1 order=60 runner=bun chrome
// Archiving an agent on a host, the page's side (page/host-agents.ts, page/sidebar.ts, chat-archive.ts), in headless
// Chromium against the assembled host: the one question, what stops, "Archived" at the end of the list, back out with what
// was typed, a new name where the old one was given away, another browser that does it, a restart of the host, and a host
// from before it. (host/test/test-archive.mjs tests what the host does.)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-archive.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostarch-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder, removed at the end unless KEEP=1; its own folder inside that home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-htarch-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {};
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const r = await at[name]?.(raw, this, ctx); return r ?? call0.call(this, name, raw, ctx); };
let H = startHost({ ...hostOpts, port: 0 });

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

  const post = (key) => ev(`(() => { const r = document.querySelector(${JSON.stringify(key)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  /** The person's own press (a trusted event), once the cards have stood still. */
  const press = async (q, clickCount = 1) => {
    await ev(`(document.querySelector(${JSON.stringify(q)}).scrollIntoView({ block: "nearest" }), true)`); await sleep(500);
    const at = await post(q);
    for (let i = 1; i <= clickCount; i++) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: i });
    await sleep(100);
  };

  // ---- the chats
  const make = (title, handle, tags = ["work"]) => { const { id } = H.chats.create("claude", title), r = H.messages.setAgent(id, { handle, tags }); if (!r.ok) throw new Error(r.why); return id; };
  const A = make("Walnut work", "walnut"), B = make("Other work", "other"), C = make("Third work", "third");
  let k = 0;
  const say = async (id, t) => { H.chats.send(id, { id: `m${++k}`, text: t }); for (let i = 0; i < 200 && H.chats.isRunning(id); i++) await sleep(50); };
  await Promise.all([say(A, "remember the walnut"), say(B, "hello"), say(C, "hello")]);
  const row = (id) => `#threads .thread[data-thread="${id}"]`, listedIt = (id) => ev(`!!document.querySelector(${JSON.stringify(row(id))})`);
  const showChat = async (id) => { await click(row(id)); await until(`document.querySelector('#threads .thread.on')?.dataset.thread === "${id}"`, 8000); };
  const menuOf = async (id) => { await ev(`(document.querySelector(${JSON.stringify(row(id))}).parentElement.querySelector(".thread-more").click(), true)`); return ev(`[...document.querySelectorAll(".tmenu button")].map((b) => b.textContent)`); };
  const pick = (label) => ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === ${JSON.stringify(label)}).click(), true)`);
  const dlg = "dialog.cl-dlg[open]", head = ".tarch-h", out = (id) => `.tarch-out[data-archived="${id}"]`;
  const wait = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(50); } return false; };
  const type = async (words) => { await press("#editor"); await until(`document.querySelector("#editor").contains(document.activeElement)`, 5000); await send("Input.insertText", { text: words }); await sleep(700); };
  const box = text("#editor");
  const newTo = async () => { await go(`${origin}/agents/?speed=20&n=${++k}#${H.transport.pairing().query}`); };
  await newTo(); await pairUp();
  await until(`!!document.querySelector(${JSON.stringify(row(A))})`, 10000);
  ok("HA-none", await ev(`!document.querySelector("${head}")`), "nothing is archived: no such line in the list");

  // ---- the question
  await H.tools.call(A, "watch", { kind: "time", every_minutes: 60, note: "look at the oven" });
  await H.tools.call(A, "watch", { kind: "time", every_minutes: 90, note: "look at the roof" });
  await H.tools.call(A, "job", { command: "sleep 300", title: "A long walk" });
  await showChat(A); await type("words I haven't sent");
  const menu = await menuOf(A);
  ok("HA-menu", menu.includes("Archive…") && menu.indexOf("Archive…") === menu.indexOf("Delete") - 1, "its menu has Archive…", menu);
  await pick("Archive…");
  ok("HA-ask", await seen(`/This stops 2 watches and 1 job\\. Back out, they're listed, not started again\\./.test(${text(dlg)}) && /Walnut work/.test(${text(dlg)})`), "one question: which chat, and what stops", await ev(text(dlg)));
  await ev(`([...document.querySelectorAll('${dlg} button')].find((b) => b.textContent === "Cancel").click(), true)`); await sleep(300);
  ok("HA-cancel", !!H.chats.get(A) && await listedIt(A) && H.watches.list(A).every((w) => w.state === "armed"), "Cancel: nothing happened");
  H.chats.send(A, { id: "run", text: "do:gate-never" }); await wait(() => H.chats.isRunning(A));
  await menuOf(A); await pick("Archive…");
  ok("HA-turn", await seen(`/This stops its turn, 2 watches and 1 job\\./.test(${text(dlg)})`), "with a turn running it says so too", await ev(text(dlg)));
  // ---- another browser's message comes as it's asked
  H.chats.send(A, { id: "late", text: "a late word of mine" });
  await click(`${dlg} .ca-go`);
  ok("HA-again", await seen(`/something new came for it meanwhile/.test(${text(dlg)}) && /A message of yours that waits for it isn't given to it/.test(${text(dlg)})`) && !!H.chats.get(A) && H.chats.isRunning(A), "a message that came as it was asked: nothing is done, and it's asked again, with that message", await ev(text(dlg)));
  if (process.env.SHOT) { const { data } = await send("Page.captureScreenshot", { format: "png" }); const { writeFileSync } = await import("node:fs"); writeFileSync(process.env.SHOT.replace(".png", "-ask.png"), Buffer.from(data, "base64")); }
  await click(`${dlg} .ca-go`);
  ok("HA-off", await wait(() => H.chats.archivedAt(A) !== undefined) && await seen(`!document.querySelector(${JSON.stringify(row(A))})`) && !H.chats.isRunning(A), "archived: out of the list, its turn over");
  ok("HA-next", await seen(`["${B}","${C}"].includes(document.querySelector("#threads .thread.on")?.dataset.thread) && !document.querySelector("dialog[open]")`), "the page goes on with another chat, and asks nothing more", await ev(text("dialog[open]")));
  ok("HA-words-apart", !/haven't sent/.test(await ev(box)), "…whose box hasn't the words of the other", await ev(box));
  // (its words are kept as something is typed in another chat, which writes them all anew)
  const words = () => ev(`(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "").includes("words I haven't sent")`), typed = (t) => seen(`(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "").includes(${JSON.stringify(t)})`);
  await type("typed in another");
  ok("HA-words-kept", await typed("typed in another") && await words(), "…and they're still kept once something is typed there", await ev(`localStorage.getItem("sagebrush-agents-drafts-v1")`));

  // ---- under Archived
  ok("HA-closed", await seen(`document.querySelector("${head}")?.getAttribute("aria-expanded") === "false" && !document.querySelector(".tarch") && document.querySelector("#threads").lastElementChild === document.querySelector("${head}")`) && /Archived\s*1/.test(await ev(text(head))), "Archived, at the end of the list, closed, with how many", await ev(text("#threads")));
  await click(head);
  ok("HA-row", await seen(`/Walnut work/.test(${text(".tarch")}) && /since \\w+ \\d+/.test(${text(".tarch")})`) && await ev(`document.querySelectorAll(".tarch button").length === 1 && document.activeElement === document.querySelector("${head}")`), "opened: its name, since when, and one thing to do", await ev(text(".tarch")));
  if (process.env.SHOT) { const { data } = await send("Page.captureScreenshot", { format: "png" }); const { writeFileSync } = await import("node:fs"); writeFileSync(process.env.SHOT, Buffer.from(data, "base64")); }

  // ---- a restart of the host, and the page anew
  { const port = H.transport.loopbackPort; H.stop(); await sleep(300);
    // (the page loaded anew while the host is away)
    await go(`${origin}/agents/?speed=20&n=${++k}`);
    ok("HA-away", await seen(`!!document.querySelector(${JSON.stringify(out(A))}) && !document.querySelector(${JSON.stringify(row(A))}) && !!document.querySelector(${JSON.stringify(row(B))}) && !document.querySelector("#threads .conn.on")`), "its host away, and the page loaded anew: it's under Archived, not among the others", await ev(text("#threads")));
    await showChat(C); await type("typed as it was away");
    ok("HA-away-words", await typed("typed as it was away") && await words(), "…and its words are still kept once something is typed in another", await ev(`localStorage.getItem("sagebrush-agents-drafts-v1")`));
    H = startHost({ ...hostOpts, port }); }
  await go(`${origin}/agents/?speed=20&n=${++k}`);
  ok("HA-restart", await seen(`!!document.querySelector(${JSON.stringify(out(A))}) && !document.querySelector(${JSON.stringify(row(A))}) && !!document.querySelector(${JSON.stringify(row(B))})`, 20000), "after a restart of the host, and the page loaded anew, it's there still, and open as it was left", await ev(text("#threads")));

  // ---- back out
  await click(out(A));
  ok("HA-back", await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === "${A}" && !document.querySelector("${head}")`, 15000) && !!H.chats.get(A) && H.messages.handleOf(A) === "walnut", "taken out: it's shown, with its name, and Archived is gone", await ev(text("#threads")));
  ok("HA-said", await seen(`/look at the oven/.test(document.body.innerText) && /A long walk/.test(document.body.innerText) && /remember the walnut/.test(document.body.innerText)`), "what was said is there, and what had been stopped is listed");
  ok("HA-words", await seen(`/words I haven't sent/.test(${box})`), "…and what was typed and not sent is in its box again", await ev(box));

  ok("HA-stopped", await seen(`/a late word of mine[^]*Stopped before the agent received it/.test(document.querySelector("#log").innerText)`), "the message that wasn't given to it says so", await ev(`document.querySelector("#log").innerText.slice(-600)`));

  // ---- an answer typed a moment before another browser archives the chat
  await H.tools.call(A, "ask_person", { questions: [{ question: "Which colour?" }] });
  const openAsk = async () => { await until(`!!document.querySelector("#host-ask button, #ask-drawer .ask")`, 8000); if (!(await ev(`!!document.querySelector("#ask-drawer .ask")`))) await click("#host-ask button"); await until(`!!document.querySelector("#ask-drawer .ask .ask-ed")`, 8000); };
  await openAsk(); await press("#ask-drawer .ask .ask-ed"); await until(`document.querySelector("#ask-drawer .ask").contains(document.activeElement)`, 5000);
  await send("Input.insertText", { text: "green, I think" });
  const quick = await ev(`!(localStorage.getItem("sb-host-answers-v1") ?? "").includes("green, I think")`);
  await H.chats.archive(A);
  await until(`!!document.querySelector(${JSON.stringify(out(A))})`); await sleep(500);
  const answer = await ev(`JSON.stringify(Object.entries(localStorage).filter(([, v]) => v.includes("green, I think")).map(([k]) => k))`);
  await click(out(A)); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${A}"`, 15000);
  await openAsk().catch(() => {});
  ok("HA-answer", quick && await seen(`/green, I think/.test(${text("#ask-drawer")})`, 5000), "an answer typed a moment before another browser archived the chat is in its box again, back out", [quick, answer, await ev(text("#ask-drawer"))]);
  // (another tab of this browser hears of it first, and has written it into the list they share: this is what it writes)
  await press("#ask-drawer .ask .ask-ed"); await until(`document.querySelector("#ask-drawer .ask").contains(document.activeElement)`, 5000);
  await ev(`(() => { const k = "sb-host-chat-lists-v1", l = JSON.parse(localStorage.getItem(k)); for (const c of l[${JSON.stringify(ID)}]) if (c.id === "${A}") c.archived = Date.now(); localStorage.setItem(k, JSON.stringify(l)); })()`);
  await send("Input.insertText", { text: "teal" });
  const quick2 = await ev(`!(localStorage.getItem("sb-host-answers-v1") ?? "").includes("teal")`);
  await H.chats.archive(A);
  await until(`!!document.querySelector(${JSON.stringify(out(A))})`); await sleep(500);
  const answer2 = await ev(`localStorage.getItem("sb-host-answers-v1")`);
  await click(out(A)); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${A}"`, 15000);
  await openAsk().catch(() => {});
  ok("HA-answer-tabs", quick2 && await seen(`/teal/.test(${text("#ask-drawer")})`, 5000), "…also where another tab of this browser heard of it first", [quick2, answer2, await ev(text("#ask-drawer"))]);

  // ---- another browser archives the chat that's shown
  await H.chats.archive(A);
  ok("HA-other", await seen(`/archived from another browser/.test(document.body.innerText) && !document.querySelector(${JSON.stringify(row(A))}) && !document.querySelector("dialog[open]")`), "archived from another browser as it's shown: said, and nothing is lost", await ev(text("dialog[open]")));
  // ---- its name was given away
  H.messages.setAgent(B, { handle: "walnut" });
  await until(`!!document.querySelector(${JSON.stringify(out(A))})`); await click(out(A));
  ok("HA-name", await seen(`/Another agent was given the name @walnut meanwhile/.test(${text(dlg)}) && document.activeElement === document.querySelector("${dlg} .ca-name")`), "its name is another's now: a new one is asked for", await ev(text(dlg)));
  await click(`${dlg} .ca-go`);
  ok("HA-name-again", await wait(async () => (await ev(`document.querySelectorAll("${dlg}").length === 1`))) && H.chats.archivedAt(A) !== undefined, "…not that one again");
  await sleep(300);
  await ev(`(document.querySelector("${dlg} .ca-name").value = "walnut-two", document.querySelector("${dlg} form, ${dlg} .cl-box").requestSubmit(), true)`);
  ok("HA-named", await wait(() => H.messages.handleOf(A) === "walnut-two" && !!H.chats.get(A)) && await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === "${A}" && /words I haven't sent/.test(${box})`), "with a new one it's back, its words with it", [H.messages.handleOf(A), await ev(box)]);

  // ---- this browser is let go of as one is archived, and paired again
  await H.chats.archive(A);
  await until(`!!document.querySelector(${JSON.stringify(out(A))})`); await sleep(500);
  for (const d of H.transport.sessions.list().devices) H.transport.sessions.removeHere(d.key);
  ok("HA-let-go", await seen(`!/Walnut work/.test(localStorage.getItem("sb-host-chat-lists-v1") ?? "")`), "this browser removed at the host: the archived one's name isn't kept", await ev(`localStorage.getItem("sb-host-chat-lists-v1")`));
  await go(`${origin}/agents/?speed=20&n=${++k}`); await until(`!!document.querySelector(${JSON.stringify(out(A))})`);
  await showChat(await ev(`[...document.querySelectorAll("#threads .thread[data-thread]")].at(-1).dataset.thread`));
  await type("typed since");
  ok("HA-let-go-words", await typed("typed since") && await words(), "…its words are, also once something is typed elsewhere", await ev(`localStorage.getItem("sagebrush-agents-drafts-v1")`));
  await newTo(); await pairUp(); await until(`!!document.querySelector(${JSON.stringify(out(A))}) && /Walnut work/.test(${text("#threads")})`); await click(out(A));
  ok("HA-paired", await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === "${A}" && /words I haven't sent/.test(${box})`, 15000), "paired again and taken out: they're in its box", await ev(box));

  // ---- a new chat, not made there yet
  await click("#new"); await until(`!!document.querySelector(".new-menu")`, 3000);
  await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /lab box/.test(b.textContent)).click(), true)`);
  await until(`!document.querySelector(${JSON.stringify(row(A) + ".on")})`, 5000); await type("not sent yet");
  { const fresh = await ev(`document.querySelector("#threads .thread.on")?.dataset.thread`), its = await menuOf(fresh);
    ok("HA-new", !H.chats.get(fresh) && its.includes("Delete") && !its.includes("Archive…"), "a new chat that isn't made there yet: nothing to archive", [fresh, its]);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); }

  // ---- a host from before
  at["chat.list"] = async (raw, table, ctx) => { const r = await call0.call(table, "chat.list", raw, ctx); const { archived: _, ...x } = r.result; return { ...r, result: { ...x, can: x.can.filter((y) => y !== "archive") } }; };
  await go(`${origin}/agents/?speed=20&n=${++k}`); await until(`!!document.querySelector(${JSON.stringify(row(A))}) && !!document.querySelector("#threads .conn.on")`, 20000); await sleep(500);
  const old = await menuOf(A);
  ok("HA-older", old.includes("Delete") && !old.includes("Archive…") && await ev(`!document.querySelector("${head}")`), "a host from before it: no such line in the menu", old);
  // ---- that host lists none of those it has archived: what was typed for one is still here once it's a newer one again
  at["chat.list"] = undefined;
  await go(`${origin}/agents/?speed=20&n=${++k}`); await until(`!!document.querySelector(${JSON.stringify(row(A))}) && !!document.querySelector("#threads .conn.on")`, 20000); await sleep(500);
  await H.chats.archive(A); await until(`!!document.querySelector(${JSON.stringify(out(A))})`); await sleep(500);
  const had = await words();
  at["chat.list"] = async (raw, table, ctx) => { const r = await call0.call(table, "chat.list", raw, ctx); const { archived: _, ...x } = r.result; return { ...r, result: { ...x, chats: x.chats.filter((c) => c.archived === undefined), can: x.can.filter((y) => y !== "archive") } }; };
  await go(`${origin}/agents/?speed=20&n=${++k}`); await until(`!!document.querySelector(${JSON.stringify(row(B))}) && !!document.querySelector("#threads .conn.on")`, 20000); await sleep(1500);
  await showChat(B); await type("typed on the older one");
  const kept = await typed("typed on the older one") && await words(), shown = await ev(`!!document.querySelector(${JSON.stringify(row(A))}) || !!document.querySelector("${head}")`);
  at["chat.list"] = undefined;
  await go(`${origin}/agents/?speed=20&n=${++k}`); await until(`!!document.querySelector(${JSON.stringify(out(A))})`, 20000); await click(out(A));
  ok("HA-rollback", had && kept && !shown && await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === "${A}" && /words I haven't sent/.test(${box})`, 15000), "archived, an older host put back for a while: its words are in its box again, once it's taken out", [had, kept, shown, await ev(box)]);
  ok("HA-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  for (const h of [H]) try { h?.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
