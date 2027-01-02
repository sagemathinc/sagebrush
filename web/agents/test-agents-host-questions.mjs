// ci: web-hosts.1 order=51 runner=bun chrome
// An agent's questions beside its chat, in the Agents page's next UI (page/questions.ts), in headless Chromium against
// the assembled host with stand-ins for its agents: asked while another chat is shown, the list says who waits and
// nothing opens by itself; a click there shows the chat with a box for each question beside the log, which is never
// covered and scrolls; one answered (a choice and words) goes to the agent and leaves the other open, as does an ordinary
// message; words typed stay over another chat, hiding and a reload; a file dropped on an answer; one that didn't go is kept
// and goes once; one closed elsewhere keeps its words; Dismiss starts no turn; narrow, the drawer is between the log and
// the message box; a sign-out leaves nothing of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-questions.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { plainBox } from "./plain-box.mjs";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostchats-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-hcthome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
process.env.STUB_HOLD = join(home, "hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });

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
  let confirmed = "", leaveAsked = 0, sees = null, answerMe = {};
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Fetch.requestPaused") cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "cache-control", value: "no-store" }], body: Buffer.from(JSON.stringify(answerMe)).toString("base64") } }));
    // (the page's "leave this page?" on a reload: counted, and accepted)
    else if (m.method === "Page.javascriptDialogOpening") { if (m.params.type === "beforeunload") leaveAsked++; else confirmed = m.params.message; cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
    else if (sees && !m.id) sees(m);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const side = text("#threads"), log = text("#log"), who = text("#who");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  // (a click in the box, as a person's: it may be drawn, not being written in, since the page last changed)
  const box = async () => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await until(`!!document.querySelector("#editor textarea")`, 5000).catch(() => {});
    }
    await ev(`(document.querySelector("#editor textarea")?.focus(), true)`);
  };
  const say = async (t) => { await box(); await send("Input.insertText", { text: t }); await sleep(60); await enter(); };
  const turns = (k) => `document.querySelectorAll("#log .turn").length === ${k} && !/Working|Thinking…/.test(${log})`;

  const row = (i = 0) => `document.querySelectorAll("#threads .asks-row")[${i}]`, drawer = `(() => { const d = document.querySelector("#ask-drawer"); return !!d && !d.hidden && d.getClientRects().length > 0; })()`;
  const ask = (q) => `#ask-drawer .ask[data-q="${q}"]`;
  // (what each reply quotes is what the stand-in agent was given)
  const client = async (c) => H.chats.get(c).after(0, 2000, 1e7);
  const given = () => readFileSync(process.env.STUB_REQUESTS, "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
  /** (what's sent is with the agent a moment after the page let it go) */
  const gave = async (re, ms = 15000) => { for (const t = Date.now(); !re.test(given().at(-1)) && Date.now() - t < ms;) await sleep(50); return re.test(given().at(-1)); };
  const into = async (q, t) => {
    await ev(`(document.querySelector(${JSON.stringify(ask(q))}).scrollIntoView({ block: "nearest" }), true)`);
    const [x, y] = await ev(`(() => { const r = (document.querySelector(${JSON.stringify(ask(q) + " .ask-ed .mb-block, " + ask(q) + " .ask-ed textarea")}) ?? document.querySelector(${JSON.stringify(ask(q) + " .ask-ed")})).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`!!document.activeElement?.closest(${JSON.stringify(ask(q))})`, 3000);
    await send("Input.insertText", { text: t });
    await sleep(60);
  };
  const reload = async (url) => { await go(url); await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000); };
  const apart = `(() => { const a = document.querySelector("#log").getBoundingClientRect(), b = document.querySelector("#ask-drawer").getBoundingClientRect(), c = document.querySelector(".composer").getBoundingClientRect();
    const hit = (p, q) => p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1; return { log: hit(a, b), box: hit(b, c), side: b.left >= a.right - 1, below: b.top >= a.bottom - 1, w: a.width, h: a.height }; })()`;

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  exceptions = [];
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await click("dialog[open] .sb-yes");
  await until(`/on lab box/.test(${who})`, 15000);
  await say("alpha chat " + "with a long first message. ".repeat(60));
  await until(turns(1), 20000);
  // (the address names a chat once its host has made it)
  const named = async (not) => { await until(`(() => { const c = new URLSearchParams(location.search).get("chat") ?? ""; return /^[a-z2-7]{16}$/.test(c) && c !== ${JSON.stringify(not)}; })()`); return new URLSearchParams(await ev("location.search")).get("chat"); };
  const A = await named("");
  await click("#threads .thost .tnew-host");
  await until(`!/alpha chat/.test(${log})`);
  await say("beta chat");
  await until(turns(1), 20000);
  const B = await named(A);
  ok("HQ-two", A !== B && /^[a-z2-7]{16}$/.test(A) && /^[a-z2-7]{16}$/.test(B), "(two chats on the host, the second shown)", { A, B });

  // ---- asked in the first while the second is shown
  // (the mouse going over the list, about to press a chat: it doesn't move down under it; it shows who waits once the mouse is gone)
  const place = `document.querySelector('#threads .thread[data-thread="${B}"]').getBoundingClientRect()`, [lx, ly] = await ev(`(() => { const r = ${place}; return [r.x + 40, r.y + r.height / 2]; })()`), y0 = await ev(`${place}.top`);
  const over = async (n) => { for (let i = 0; i < n; i++) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: lx + (i % 2), y: ly }); await sleep(150); } };
  await over(2);
  const asked = await H.tools.call(A, "ask_person", { questions: [{ title: "Branch", question: "Which branch should this go to?\n\nThe release is on **Friday**.", options: [{ label: "main", description: "goes out on Friday" }, "next"] }, { question: "What should the new page be called?" }] });
  ok("HQ-asked", /q1/.test(asked.text) && /q2/.test(asked.text), "(asked: two questions)", asked);
  for (let i = 0; i < 50 && !(await ev(`!!document.querySelector('#threads .thread[data-thread="${A}"] .twait')`)); i++) await over(1);
  await over(4);
  ok("HQ-still", (await ev(`${place}.top`)) === y0 && await ev(`!!document.querySelector('#threads .thread[data-thread="${A}"] .twait') && !document.querySelector("#threads .asks-row")`), "the mouse over the list: no row moves under it, nor to the top as its agent works; the chat that waits is marked", { y0, y: await ev(`${place}.top`) });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 300 });
  ok("HQ-inbox", await seen(`document.querySelectorAll("#threads .asks-row").length === 1 && document.querySelector("#threads .asks-n").textContent === "2"`, 8000), "the list says who waits, and for how many answers", await ev(side));
  const r0 = await ev(`${row()}?.innerText ?? ""`);
  ok("HQ-inbox-row", /Branch: Which branch should this go to\?/.test(r0) && /alpha chat/.test(r0) && /lab box/.test(r0) && /just now/.test(r0) && /1 more/.test(r0), "…each with its question, chat, computer and how long ago", r0);
  ok("HQ-mark", await ev(`!!document.querySelector('#threads .thread[data-thread="${A}"] .twait') && !document.querySelector('#threads .thread[data-thread="${B}"] .twait')`), "…its chat is marked, the other isn't");
  await sleep(300);
  ok("HQ-quiet", !(await ev(drawer)) && /beta chat/.test(await ev(log)), "nothing opens by itself");

  // ---- opened from there
  await ev(`(${row()}.click(), true)`);
  ok("HQ-open", await seen(`${drawer} && /alpha chat/.test(${log}) && document.querySelectorAll("#ask-drawer .ask").length === 2`, 5000), "a click shows its chat with a box for each question", await ev(text("#ask-drawer")));
  ok("HQ-whole", await seen(`/The release is on Friday/.test(${text(ask("q1"))}) && !!document.querySelector(${JSON.stringify(ask("q1") + " strong")})`, 5000), "each question whole, its Markdown shown", await ev(text(ask("q1"))));
  ok("HQ-caret", await seen(`!!document.activeElement?.closest(${JSON.stringify(ask("q1"))})`, 2000), "the caret is in the first one's editor");
  const g = await ev(apart);
  ok("HQ-beside", !g.log && !g.box && g.side && g.w > 350, "the drawer is beside the log and the message box, over neither", g);
  ok("HQ-scroll", await ev(`(() => { const l = document.querySelector("#log"); l.scrollTop = 0; const a = l.scrollTop; l.scrollTop = 200; return a === 0 && l.scrollTop > 0; })()`), "the log scrolls with it open");
  ok("HQ-nobar", !(await ev(`!!document.querySelector("#host-ask")`)), "no bar over the message box while it's open");

  // ---- one answered: a choice, and words
  const send1 = `document.querySelector(${JSON.stringify(ask("q1") + " .ask-send")})`;
  ok("HQ-empty", await ev(`${send1}.disabled`), "nothing chosen or written: nothing to send");
  await ev(`(document.querySelectorAll(${JSON.stringify(ask("q1") + " .ask-opt")})[1].click(), true)`);
  await ev(`(document.querySelectorAll(${JSON.stringify(ask("q1") + " .ask-opt")})[0].click(), true)`);
  ok("HQ-choice", (await ev(`[...document.querySelectorAll(${JSON.stringify(ask("q1") + " .ask-opt")})].map((b) => b.getAttribute("aria-pressed")).join()`)) === "true,false" && !(await ev(`${send1}.disabled`)), "one choice at a time, the last one pressed");
  await into("q2", "Agents");
  await into("q1", "but wait for the tests");
  await enter();
  ok("HQ-sent", await seen(`document.querySelectorAll("#ask-drawer .ask").length === 1 && !!document.querySelector(${JSON.stringify(ask("q2"))})`, 8000), "sent with Shift+Enter: that box goes, the other stays", await ev(text("#ask-drawer")));
  ok("HQ-next", await ev(`!!document.activeElement?.closest(${JSON.stringify(ask("q2"))})`), "…and the caret goes to the other");
  ok("HQ-other", await ev(`/Agents/.test(${text(ask("q2"))}) || document.querySelector(${JSON.stringify(ask("q2") + " textarea")})?.value === "Agents"`), "…whose words are as they were");
  ok("HQ-given", await until(turns(2), 15000) && given().some((t) => /main\s+but wait for the tests/.test(t) && /q1/.test(t)), "the agent gets the choice and the words, and which question they answer", given().at(-1));
  ok("HQ-tag", await seen(`[...document.querySelectorAll("#log .tag.answers")].some((e) => /Answers: Branch: Which branch should this go to\\?/.test(e.textContent))`, 3000), "in the log the answer says what it answers", await ev(log));
  ok("HQ-count", await seen(`document.querySelector("#threads .asks-n")?.textContent === "1"`, 3000), "the list counts one fewer");

  // ---- what's typed stays: an ordinary message, another chat, hidden, a reload
  await say("just saying");
  await until(turns(3), 15000);
  ok("HQ-ordinary", await ev(`!!document.querySelector(${JSON.stringify(ask("q2"))})`), "an ordinary message closes no question");
  await click(`#threads .thread[data-thread="${B}"]`);
  ok("HQ-elsewhere", await seen(`/beta chat/.test(${log}) && !${drawer}`, 5000), "another chat: its own, without them");
  await click(`#threads .thread[data-thread="${A}"]`);
  ok("HQ-return", await seen(`${drawer}`, 5000), "back in the first: they're beside it again");
  // (what a screen reader is told: a new question, also with the others open beside the chat; none it has as it's opened)
  const told = `[...document.querySelectorAll("#said[role=log] > *")].map((x) => x.textContent).join("|")`;
  await sleep(500);
  const quiet = await ev(told);
  await H.tools.call(A, "ask_person", { questions: [{ question: "Use green?" }] });
  ok("HQ-told", quiet === "" && await seen(`/^[^|]* asks: Use green\\?$/.test(${told})`, 8000), "a screen reader is told of a new question, and of none that was there as the chat was opened", { quiet, now: await ev(told) });
  await until(`document.querySelectorAll("#ask-drawer .ask").length === 2`, 5000);
  const green = await ev(`[...document.querySelectorAll("#ask-drawer .ask")].find((a) => /Use green/.test(a.textContent)).dataset.q`);
  await ev(`([...document.querySelectorAll(${JSON.stringify(ask(green) + " button")})].find((b) => /Dismiss/.test(b.textContent + b.title)).click(), true)`);
  await until(`document.querySelectorAll("#ask-drawer .ask").length === 1`, 8000);
  await click("#ask-drawer .ask-x");
  ok("HQ-hide", (await seen(`!${drawer}`, 2000)) && /asks: What should the new page be called\?/.test(await ev(text("#host-ask"))), "hidden: a bar over the message box says it asks", await ev(text("#host-ask")));
  await sleep(500);
  await reload(`${origin}/agents/?speed=20&chat=${A}`);
  await until(`/alpha chat/.test(${log}) && !!document.querySelector("#host-ask button")`, 10000);
  ok("HQ-reload-quiet", !(await ev(drawer)), "a reload opens nothing by itself");
  await click("#host-ask button");
  ok("HQ-draft", await seen(`${drawer} && (document.querySelector(${JSON.stringify(ask("q2") + " textarea")})?.value ?? ${text(ask("q2") + " .ask-ed")}).includes("Agents")`, 5000), "what was typed is still there after a reload", await ev(text("#ask-drawer")));
  await ev(`(document.querySelector("#ask-drawer .ask-where")?.click(), true)`);
  ok("HQ-escape", await (async () => { await into("q2", " page"); for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); return seen(`!${drawer}`, 2000); })(), "Escape hides it");
  await click("#host-ask button");
  await until(drawer);

  // ---- a file dropped on an answer
  await ev(`(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" })); document.querySelector(${JSON.stringify(ask("q2") + " .ask-ed")}).dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: d })); return true; })()`);
  ok("HQ-file", (await seen(`/Attachments\\/shot.png/.test(document.querySelector(${JSON.stringify(ask("q2") + " textarea")})?.value ?? ${text(ask("q2") + " .ask-ed")})`, 8000)) && !(await ev(`/shot.png/.test(${text("#editor")})`)), "a file dropped on an answer is saved on the host, its path in that answer", await ev(text(ask("q2"))));

  // ---- the host away: kept, and sent once when it's back
  const port0 = H.transport.loopbackPort;
  H.stop();
  await until(`!document.querySelector("#threads .thost .conn.on")`, 15000);
  ok("HQ-away-list", await ev(`/What should the new page be called[^]*lab box \\((not connected|connecting…)\\)/.test(${row()}?.innerText ?? "")`), "the host away: the list still says who waits, and that it isn't connected", await ev(side));
  await click(ask("q2") + " .ask-send");
  ok("HQ-unsent", await seen(`/Not sent/.test(${text(ask("q2") + " .ask-note")}) && !document.querySelector(${JSON.stringify(ask("q2") + " .ask-send")}).disabled`, 40000), "an answer that can't go says so, and stays", await ev(text(ask("q2"))));
  const tried = await ev(`JSON.parse(localStorage.getItem("sb-host-answers-v1"))[${JSON.stringify(`${A}/q2`)}]?.sent?.id`);
  H = startHost({ ...hostOpts, port: port0 });
  const reached = () => until(`(document.querySelector("#threads .thost .conn.on") || (document.querySelector("#threads .thost .thost-name").click(), [...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => b.textContent === "Reconnect now")?.click(), document.querySelector("dialog.host-page-dlg")?.close(), false)) ? true : false`, 30000);
  await reached();
  await until(`!!document.querySelector(${JSON.stringify(ask("q2") + " .ask-send")})`, 5000);
  await click(ask("q2") + " .ask-send");
  ok("HQ-again", await seen(`!${drawer}`, 10000), "sent again: it goes, and with nothing left to answer the drawer closes", await ev(text("#ask-drawer")));
  await until(turns(4), 15000);
  ok("HQ-once", given().filter((t) => /shot\.png/.test(t)).length === 1, "…once", given().slice(-3));
  const got = (await client(A)).filter((e) => e.method === "chat.message" && e.params.answers === "q2").map((e) => e.params.id);
  ok("HQ-same", !!tried && got.join() === tried, "…under the id it was first tried with, so one that had arrived isn't taken twice", { tried, got });
  ok("HQ-inbox-gone", await seen(`!document.querySelector("#threads .asks-h")`, 5000), "nobody waits: nothing of it in the list");
  ok("HQ-kept-none", await seen(`localStorage.getItem("sb-host-answers-v1") === null`, 12000), "…and nothing kept, once the agent has it", await ev(`localStorage.getItem("sb-host-answers-v1")`));

  // ---- closed elsewhere while words for it are here; and dismissed
  await H.tools.call(A, "ask_person", { questions: [{ question: "Colour?", options: ["red", "green", "blue"], multiple: true }, { question: "Size?" }] });
  await until(`!!document.querySelector("#host-ask button")`, 8000);
  await click("#host-ask button");
  await until(`document.querySelectorAll("#ask-drawer .ask").length === 2 && document.querySelectorAll(${JSON.stringify(ask("q4") + " .ask-opt")}).length === 3`, 5000);
  await ev(`(document.querySelectorAll(${JSON.stringify(ask("q4") + " .ask-opt")}).forEach((b, i) => { if (i !== 1) b.click(); }), true)`);
  await into("q4", "not too bright");
  const n0 = given().length;
  H.chats.dismiss(A, "q4");
  ok("HQ-closed", await seen(`/answered or dismissed elsewhere, or the agent took it back/.test(${text(ask("q4"))}) && !document.querySelector(${JSON.stringify(ask("q4") + " .ask-send")})`, 5000), "closed elsewhere: it says so, and the words stay", await ev(text("#ask-drawer")));
  await click(ask("q4") + " .ask-move");
  ok("HQ-move", await seen(`(document.querySelector("#editor textarea")?.value ?? ${text("#editor")}).includes("not too bright") && !document.querySelector(${JSON.stringify(ask("q4"))})`, 3000), "…and go to the message box", await ev(text("#editor")));
  await click(ask("q5") + " .ask-dismiss");
  ok("HQ-dismiss", await seen(`!${drawer} && !document.querySelector("#threads .asks-h")`, 5000), "Dismiss closes a question");
  await sleep(700);
  ok("HQ-no-turn", given().length === n0 && H.chats.openQuestions(A).length === 0, "…starting no turn", given().slice(n0));

  // ---- asked while a turn runs: where it asked, and an answer into that turn
  await box(); await enter();
  ok("HQ-moved", await seen(turns(5), 15000) && /not too bright/.test(given().at(-1)), "(the words moved to the message box go as a message)", given().at(-1));
  // (its reply is held till the file goes)
  writeFileSync(process.env.STUB_HOLD, "turn that asks");
  await say("a turn that asks");
  await until(`/Working|Thinking…/.test(${log}) || document.querySelectorAll("#log .turn").length === 6`, 8000);
  await H.tools.call(A, "ask_person", { question: "Now or later?" });
  await until(`!!document.querySelector("#host-ask button")`, 8000);
  await click("#host-ask button");
  await until(`${drawer} && !!document.querySelector("#ask-drawer .ask-where")`, 5000);
  await ev(`(document.querySelector("#log").scrollTop = 0, true)`);
  await ev(`(() => { let t0 = 0; new MutationObserver((l, o) => { for (const m of l) for (const n of m.addedNodes) if (n.classList?.contains("turn") && !n.nextElementSibling && t0) { window.__anew = { ms: Math.round(performance.now() - t0), marked: n.classList.contains("ask-here") }; o.disconnect(); return; } }).observe(document.querySelector("#log"), { childList: true }); document.addEventListener("click", (e) => { if (e.target.closest?.(".ask-where")) t0 ||= performance.now(); }, true); return true; })()`);
  await click("#ask-drawer .ask-where");
  const marked = `(() => { const t = document.querySelector("#log .turn.ask-here"), l = document.querySelector("#log").getBoundingClientRect(); if (!t) return false; const r = t.getBoundingClientRect(); return t === [...document.querySelectorAll("#log .turn")].at(-1) && r.bottom <= l.bottom + 2 && r.bottom > l.top; })()`;
  const looks = () => ev(`JSON.stringify([[...document.querySelectorAll("#log .turn")].map((t) => [t.className, Math.round(t.getBoundingClientRect().bottom)]), Math.round(document.querySelector("#log").getBoundingClientRect().bottom)])`);
  ok("HQ-where", await seen(marked, 3000), "\"Show where it asked\" brings the log to that turn", await looks());
  // (a turn that runs is drawn anew as more of it comes, and only then: the reply's first piece may have been drawn before
  //  the click, so one more comes now. The first time counts, unless that was after the two seconds a mark lasts)
  writeFileSync(`${process.env.STUB_HOLD}.more`, "and a little more ");
  ok("HQ-where-stays", await seen(`!!window.__anew`, 8000) && await ev(`window.__anew.ms >= 2000 || window.__anew.marked`), "\u2026and it stays marked as that turn is drawn anew", await ev(`window.__anew`));
  // (what an earlier mark had left of its two seconds doesn't shorten the next one)
  const left = await ev(`(() => { const t = document.querySelector("#log .turn.ask-here") ?? [...document.querySelectorAll("#log .turn")].at(-1); t.style.animationDelay = "-1500ms"; document.querySelector("#ask-drawer .ask-where").click(); return document.querySelector("#log .turn.ask-here")?.getAnimations().map((a) => a.effect.getTiming().delay); })()`);
  ok("HQ-where-again", left?.length === 1 && left[0] === 0, "…and asked again, it's marked for the full two seconds", left);
  // (the same in the Turns view)
  const viewed = (name) => ev(`(document.querySelector('.top [data-view="${name}"]').click(), true)`);
  await sleep(1700);
  await viewed("turns");
  await until(`![...document.querySelectorAll("#log .turn")].some((t) => t.getClientRects().length)`, 5000);
  await click("#ask-drawer .ask-where");
  ok("HQ-where-turns", await seen(`(() => { const t = document.querySelector("#log .turn.ask-here"), l = document.querySelector("#log").getBoundingClientRect(); if (!t?.getClientRects().length) return false; const r = t.getBoundingClientRect(); return /turn that asks/.test(document.querySelector("#log").innerText) && r.bottom > l.top && r.top < l.bottom; })()`, 3000), "…and in the Turns view opens that turn", await ev(log));
  await viewed("log");
  await until(`document.querySelectorAll("#log .turn").length === 6`, 5000);
  await into("q6", "now");
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(`!${drawer}`, 3000);
  await sleep(400);
  ok("HQ-escape-turn", await ev(`document.querySelector("#stop") && !document.querySelector("#stop").hidden`) && H.chats.list().find((c) => c.id === A)?.running === true, "Escape there hides them and stops no turn");
  await click("#host-ask button");
  await until(`${drawer} && !!document.activeElement?.closest(${JSON.stringify(ask("q6"))})`, 3000);
  await enter();
  ok("HQ-steered", await seen(`[...document.querySelectorAll("#log .turn .inline-steer .tag.answers, #log .user .tag.answers")].some((e) => /Answers: Now or later\\?/.test(e.textContent))`, 8000) && given().filter((t) => /q6/.test(t)).length <= 1, "an answer while the turn runs goes to the agent, marked with its question", await ev(log));
  for (const f of ["", ".more"]) rmSync(process.env.STUB_HOLD + f);
  await until(`!/Working|Thinking…/.test(${log})`, 15000);

  // ---- what's written is never lost, and the caret stays where the person put it
  const KEY = "sb-host-answers-v1";
  const words = (q) => ev(`(() => { const e = document.querySelector(${JSON.stringify(ask(q) + " .ask-ed")}); return e ? e.querySelector("textarea")?.value ?? e.innerText : null; })()`);
  const inBox = (q) => `!!document.activeElement?.closest(${JSON.stringify(ask(q))})`;
  const mouse = async (sel) => { const [x, y] = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
  const put = (k, v) => ev(`(() => { const all = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) ?? "{}"); all[${JSON.stringify(k)}] = ${JSON.stringify(v)}; localStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify(all)); return true; })()`);
  // (asks, and the drawer opened on them)
  const askThem = async (...questions) => {
    const r = await H.tools.call(A, "ask_person", { questions }), ids = r.text.match(/q\d+/g).slice(0, questions.length);
    await until(`${ids.map((q) => `!!document.querySelector(${JSON.stringify(ask(q))})`).join(" && ")} && ${drawer} || !!document.querySelector("#host-ask button")`, 8000);
    if (!(await ev(drawer))) await click("#host-ask button");
    await until(ids.map((q) => `!!document.querySelector(${JSON.stringify(ask(q))})`).join(" && "), 5000);
    return ids;
  };
  const clear = async () => { for (const q of H.chats.openQuestions(A)) H.chats.dismiss(A, q.id); await until(`!document.querySelector("#threads .asks-h")`, 5000); await ev(`(document.querySelectorAll("#ask-drawer .ask-away").forEach((b) => b.click()), true)`); await until(`!${drawer}`, 3000); };

  let [a, b] = await askThem({ question: "One?" }, { question: "Two?" });
  await into(a, "first");
  await ev(`(document.querySelector(${JSON.stringify(ask(a) + " .ask-send")}).click(), document.querySelector("#editor .mb-block")?.click(), true)`);
  await until(`!document.querySelector(${JSON.stringify(ask(a))})`, 8000);
  ok("HQ-caret-kept", await ev(`!!document.activeElement?.closest("#editor")`), "the caret put in the message box while an answer goes stays there");
  await until(`!/Working|Thinking…/.test(${log})`, 15000);

  // (a file attached while its words are being written)
  await into(b, "before");
  await ev(`(() => { const d = new DataTransfer(); d.items.add(new File(["x"], "mid.txt", { type: "text/plain" })); document.querySelector(${JSON.stringify(ask(b) + " .ask-ed")}).dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: d })); return true; })()`);
  await until(`/mid\\.txt/.test(document.querySelector(${JSON.stringify(ask(b) + " textarea")})?.value ?? "")`, 8000);
  await send("Input.insertText", { text: " and after" });
  ok("HQ-file-caret", /^before and after\n\nFile: `[^`]*mid\.txt`$/.test(await words(b)), "a file attached while writing: the caret stays in its words", await words(b));
  await clear();

  // (words that don't say whose they are, from before this browser was paired with the host as it is: not shown, and kept)
  {
    const [q] = await askThem({ question: "And now?" }), old = { text: "written before the pairing", picks: [], asked: "And now?", at: 1000 };
    await put(`${A}/${q}`, old); await put(`${A}/q999`, old); await sleep(300);
    await into(q, "written now");
    const kept = async () => Object.values(JSON.parse((await ev(`localStorage.getItem(${JSON.stringify(KEY)})`)) ?? "{}")).map((x) => x.text).sort().join();
    for (let i = 0; i < 60 && !/written now/.test(await kept()); i++) await sleep(50);
    ok("HQ-kept-old", (await words(q)) === "written now" && /written before the pairing,written before the pairing,written now/.test(await kept()), "words from before the pairing that don't say whose they are: not in the box, and still kept once others are written", [await words(q), await kept()]);
    await clear(); await ev(`(() => { const v = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) ?? "{}"); localStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify(Object.fromEntries(Object.entries(v).filter(([, x]) => x.at !== 1000)))); return true; })()`);
  }

  // (characters that turn text around, or show as nothing, are written out; an emoji's own stay)
  [a] = await askThem({ title: "A\u200bB", question: "Which \u202eeno\u202c \u2764\ufe0f?", options: [{ label: "Beta \u202eabc\u202c", description: "as\u2066is" }] });
  await until(`document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")}).length === 1`, 5000);
  const reads = await ev(text(ask(a)));
  const raw = await ev(`["#ask-drawer", "#threads"].filter((q) => /[\\u202a-\\u202e\\u2066]/.test(document.querySelector(q).innerText))`);
  ok("HQ-written-out", /AU\+200BB/.test(reads) && /Which U\+202EenoU\+202C \u2764\ufe0f\?/.test(reads) && /Beta U\+202EabcU\+202C/.test(reads) && /asU\+2066is/.test(reads) && raw.length === 0, "a question's characters that would show it otherwise than it is are written out", { reads, raw });
  await clear();
  const flag = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}", family = "\u{1F468}\u200d\u{1F469}\u200d\u{1F467}", hebrew = "\u05d0\u200f!";
  [a] = await askThem({ title: `Of ${flag}`, question: `Use [this](#a\u200bb) &#x202E;eno&#x202C; or a&ZeroWidthSpace;b, c\u00add\u034fe ${flag} ${family} ${hebrew}?`, options: [{ label: "a\u200bb" }, { label: "aU+200Bb" }] });
  await until(`document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")}).length === 2`, 5000);
  const all = await ev(text(ask(a))), link = await ev(`document.querySelector(${JSON.stringify(ask(a) + " a")}).getAttribute("href")`), marks = await ev(`[...document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")})].map((x) => x.querySelectorAll("mark").length).join()`);
  ok("HQ-written-kept", all.includes(`Of ${flag}`) && all.includes(`${flag} ${family} ${hebrew}?`) && link === "#a%E2%80%8Bb", "flags, joined emoji and right-to-left writing stay as they are, and a link leads where it did", { all, link });
  ok("HQ-written-all", /U\+202EenoU\+202C or aU\+200Bb, cU\+00ADdU\+034Fe/.test(all), "written as HTML's names for them too, and every one that shows as nothing", all);
  ok("HQ-written-marks", marks === "1,0", "a choice with such a character doesn't look like one with its name typed", marks);
  await clear();

  // (a press on Send right after a block that's drawn at another height)
  [a] = await askThem({ question: "Show me the code?" });
  await into(a, `[here](https://example.com/${"a-long-way/".repeat(40)})`);
  await mouse(ask(a) + " .ask-send");
  ok("HQ-press", await seen(`!document.querySelector(${JSON.stringify(ask(a))})`, 8000), "a press on Send sends, whatever the words look like once drawn", await words(a));
  await until(`!/Working|Thinking…/.test(${log})`, 15000);

  // (closed elsewhere while another is being answered)
  [a, b] = await askThem({ question: "Left?" }, { question: "Right?" });
  await into(a, "left words");
  await into(b, "right");
  H.chats.dismiss(A, a);
  await until(`/answered or dismissed elsewhere/.test(${text(ask(a))})`, 5000);
  await send("Input.insertText", { text: " words" });
  ok("HQ-caret-other", (await ev(inBox(b))) && (await words(b)) === "right words", "one closed elsewhere takes no caret from the one being written", await words(b));
  await clear();

  // (Tab)
  [a] = await askThem({ question: "Which?", options: ["this", "that"] });
  await until(`document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")}).length === 2`, 5000);
  await ev(`(document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")})[1].focus(), true)`);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await send("Input.insertText", { text: "by key" });
  ok("HQ-tab", (await words(a)) === "by key", "Tab goes from the choices into the words", await words(a));
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
  ok("HQ-tab-back", await ev(`document.activeElement?.classList.contains("ask-opt")`), "…and Shift+Tab back out", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));

  // (another tab writes for it; then it's closed)
  await clear();
  [a] = await askThem({ question: "Two tabs?" });
  await ev(`(document.activeElement?.blur(), true)`);
  await put(`${A}/${a}`, { text: "from the other tab", picks: [], asked: "Two tabs?", at: Date.now() });
  await ev(`(window.dispatchEvent(new StorageEvent("storage", { key: ${JSON.stringify(KEY)} })), true)`);
  ok("HQ-tabs", await seen(`/from the other tab/.test(document.querySelector(${JSON.stringify(ask(a) + " .ask-ed")})?.innerText ?? "")`, 3000), "what another tab writes for a question shows here", await words(a));
  await clear();
  [a] = await askThem({ question: "Taken out there?" });
  await into(a, "first draft");
  await until(`/first draft/.test(localStorage.getItem(${JSON.stringify(KEY)}) ?? "")`, 3000);
  await ev(`(localStorage.removeItem(${JSON.stringify(KEY)}), window.dispatchEvent(new StorageEvent("storage", { key: ${JSON.stringify(KEY)} })), true)`);
  ok("HQ-tabs-cleared", await seen(`document.querySelector(${JSON.stringify(ask(a) + " .ask-send")}).disabled`, 3000) && !(await words(a)).includes("first"), "words taken out in another tab are gone here too: nothing to send", await words(a));

  // (closed elsewhere, all its words then taken out, and hidden at once)
  await into(a, "old words");
  await until(`/old words/.test(localStorage.getItem(${JSON.stringify(KEY)}) ?? "")`, 3000);
  H.chats.dismiss(A, a);
  await until(`/answered or dismissed elsewhere/.test(${text(ask(a))})`, 5000);
  // (looked at as it's hidden: the bar isn't drawn again until something happens in the chats)
  const bar = await ev(`(() => { const t = document.querySelector(${JSON.stringify(ask(a) + " textarea")}); t.value = ""; t.dispatchEvent(new Event("input")); document.querySelector("#ask-drawer .ask-x").click(); return document.querySelector("#host-ask")?.innerText ?? null; })()`);
  ok("HQ-erased-bar", bar === null, "a closed question's words taken out and hidden at once: no bar says that they weren't sent", bar);
  await sleep(600);
  ok("HQ-erased", await seen(`!(${drawer}) && !document.querySelector("#host-ask")`, 5000) && !/old words/.test((await ev(`localStorage.getItem(${JSON.stringify(KEY)})`)) ?? ""), "a closed question's words all taken out: they don't come back", await ev(`localStorage.getItem(${JSON.stringify(KEY)})`));
  await clear();

  // (a choice made, then the page loaded again with the host away: the choice is there to see, and to take back)
  [a] = await askThem({ question: "Publish it?", options: ["Publish", "Wait"] });
  await until(`document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")}).length === 2`, 5000);
  await ev(`(document.querySelector(${JSON.stringify(ask(a) + " .ask-opt")}).click(), true)`);
  await sleep(500);
  const port1 = H.transport.loopbackPort;
  H.stop();
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  await until(`!!document.querySelector("#host-ask button")`, 10000);
  await click("#host-ask button");
  await until(`!!document.querySelector(${JSON.stringify(ask(a))})`, 3000);
  const chosen = () => ev(`[...document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")})].filter((b) => b.getClientRects().length).map((b) => b.innerText + ":" + b.getAttribute("aria-pressed")).join()`);
  const c1 = await chosen();
  await click(ask(a) + " .ask-opt");
  const c2 = await chosen();
  ok("HQ-choice-away", c1 === "Publish:true" && c2 === "Publish:false", "a choice kept over a reload shows with the host away, and can be taken back", { c1, c2 });
  await into(a, "do not publish");
  H = startHost({ ...hostOpts, port: port1 });
  await reached();
  ok("HQ-choice-back", await seen(`document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")}).length === 2`, 10000), "…the others once it's reached", await chosen());
  await click(ask(a) + " .ask-send");
  await until(`!document.querySelector(${JSON.stringify(ask(a))})`, 10000);
  ok("HQ-choice-sent", await gave(/do not publish/) && await seen(`!/Working|Thinking…/.test(${log})`, 15000) && !/^Publish$/m.test(given().at(-1)), "what's sent is what was shown", given().at(-1));

  [a] = await askThem({ question: "Two tabs again?" });
  await put(`${A}/${a}`, { text: "still being typed there", picks: [], asked: "Two tabs again?", at: Date.now() });
  H.chats.dismiss(A, a);
  await until(`!document.querySelector("#threads .asks-h")`, 5000);
  await sleep(300);
  ok("HQ-tabs-closed", /still being typed there/.test((await ev(`localStorage.getItem(${JSON.stringify(KEY)})`)) ?? ""), "a question closed with nothing written here: what another tab wrote for it stays", await ev(`localStorage.getItem(${JSON.stringify(KEY)})`));
  await clear();

  // (an answer that had arrived, changed since it was sent)
  await put(`${A}/q1`, { text: "yes, but not on Friday", picks: [], asked: "Changed?", at: Date.now(), sent: { id: tried, text: "yes" } });
  await put(`${A}/q2`, { text: "yes", picks: [], asked: "Same?", at: Date.now(), sent: { id: tried, text: "yes" } });
  await reload(`${origin}/agents/?speed=20&chat=${A}`);
  await until(`/wasn't sent/.test(${text("#host-ask")})`, 10000);
  await click("#host-ask button");
  await until(drawer, 3000);
  ok("HQ-changed", (await ev(`document.querySelectorAll("#ask-drawer .ask").length`)) === 1 && /not on Friday/.test(await words("q1")) && /went as it was before/.test(await ev(text(ask("q1")))), "an answer changed after it had gone is shown, and said so; one that went as it is, isn't", await ev(text("#ask-drawer")));
  await clear();

  // (storage full)
  [a] = await askThem({ question: "Full?" });
  await ev(`(window.__set = Storage.prototype.setItem, Storage.prototype.setItem = function (k, v) { if (k === ${JSON.stringify(KEY)}) throw new Error("full"); return window.__set.call(this, k, v); }, true)`);
  await into(a, "no room");
  ok("HQ-full", await seen(`/isn't kept if you reload/.test(${text(ask(a))})`, 3000), "words that can't be kept say so", await ev(text(ask(a))));
  const only = () => ev(`window.__sbAccountHooks.words().answers`), full = await only();
  await ev(`(Storage.prototype.setItem = window.__set, true)`);
  await send("Input.insertText", { text: " but now" });
  ok("HQ-full-over", await seen(`!/isn't kept if you reload/.test(${text(ask(a))})`, 3000), "…and no longer once they are");
  ok("HQ-full-named", full === 1 && (await only()) === 0, "a sign-out is told of an answer that only the page has, and not once it's kept", [full, await only()]);
  await clear();

  // (a question open again: its answer never reached the agent)
  writeFileSync(process.env.STUB_HOLD, "turn to stop");
  await say("a turn to stop");
  await until(`!!document.querySelector("#stop") && !document.querySelector("#stop").hidden`, 8000);
  [a] = await askThem({ question: "Again?", options: ["one", "two"] });
  await until(`document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")}).length === 2`, 5000);
  await ev(`(document.querySelector(${JSON.stringify(ask(a) + " .ask-opt")}).click(), true)`);
  await into(a, "lost");
  await enter();
  await until(`!document.querySelector(${JSON.stringify(ask(a))})`, 8000);
  H.chats.interrupt(A);
  rmSync(process.env.STUB_HOLD);
  const again = await seen(`!!document.querySelector("#host-ask button")`, 15000);
  if (again) await click("#host-ask button");
  ok("HQ-reopened", again && await seen(`document.querySelectorAll(${JSON.stringify(ask(a) + " .ask-opt")}).length === 2`, 8000), "a question whose answer never reached the agent is open again, whole", { open: H.chats.openQuestions(A), page: await ev(text("#ask-drawer")) });
  ok("HQ-reopened-words", (await words(a)) === "lost" && (await chosen()) === "one:true,two:false" && await seen(`/didn't reach the agent/.test(${text(ask(a) + " .ask-note")})`, 8000), "…with the answer as it was, and why", { words: await words(a), chosen: await chosen(), note: await ev(text(ask(a) + " .ask-note")) });
  const turnsWere = await ev(`document.querySelectorAll("#log .turn").length`);
  await click(ask(a) + " .ask-send");
  await until(`!document.querySelector(${JSON.stringify(ask(a))})`, 8000);
  await until(`document.querySelectorAll("#log .turn").length > ${turnsWere} && !/Working|Thinking…/.test(${log})`, 15000);
  const its = (await client(A)).filter((e) => e.method === "chat.message" && e.params.answers === a).map((e) => e.params.id);
  ok("HQ-reopened-again", its.length === 2 && its[0] === its[1] && /one\s+lost/.test(given().at(-1)), "…sent again under its id, and the agent has it", { its, given: given().at(-1) });
  ok("HQ-reopened-log", await ev(`(() => { const t = [...document.querySelectorAll("#log .tag.answers")].filter((e) => /Answers: Again\?/.test(e.textContent)); return t.length === 1; })()`), "…once in the log", await ev(log));
  ok("HQ-reopened-kept", await seen(`localStorage.getItem(${JSON.stringify(KEY)}) === null`, 12000), "…and no longer kept", await ev(`localStorage.getItem(${JSON.stringify(KEY)})`));

  // (sent, and its chat left at once: settled all the same, with nobody back in it)
  const leaveFor = async (id) => { await click(`#threads .thread[data-thread="${id}"]`); await until(`new URLSearchParams(location.search).get("chat") === "${id}"`, 5000); await sleep(100); };
  const keptNow = () => ev(`localStorage.getItem(${JSON.stringify(KEY)})`);
  [a] = await askThem({ question: "And away?" });
  await into(a, "sent and left");
  await enter();
  await until(`!document.querySelector(${JSON.stringify(ask(a))})`, 8000);
  await leaveFor(B);
  ok("HQ-away-had", await seen(`localStorage.getItem(${JSON.stringify(KEY)}) === null`, 20000) && !H.chats.openQuestions(A).length, "an answer the agent has is no longer kept, also while another chat is shown", await keptNow());
  await leaveFor(A);
  // (stopped while another chat is shown, and then its question taken back: the words are still said not to have gone)
  const cutOff = async (chat, words, to) => {
    writeFileSync(process.env.STUB_HOLD, "turn to stop");
    await say("another turn to stop");
    await until(`!!document.querySelector("#stop") && !document.querySelector("#stop").hidden`, 8000);
    await H.tools.call(chat, "ask_person", { question: "Still wanted?" });
    await until(`!!document.querySelector("#host-ask button")`, 8000);
    await click("#host-ask button");
    const q = H.chats.openQuestions(chat)[0].id;
    await until(`!!document.querySelector(${JSON.stringify(ask(q) + " .ask-send")})`, 3000);
    await into(q, words);
    await enter();
    await until(`!document.querySelector(${JSON.stringify(ask(q))})`, 8000);
    await leaveFor(to);
    H.chats.interrupt(chat);
    rmSync(process.env.STUB_HOLD);
    return seen(`/"lost":true/.test(localStorage.getItem(${JSON.stringify(KEY)}) ?? "")`, 15000);
  };
  const cut = await cutOff(A, "lost while away", B);
  for (const q of H.chats.openQuestions(A)) H.chats.dismiss(A, q.id);
  await until(`!document.querySelector("#threads .asks-h")`, 5000);
  await leaveFor(A);
  const said = await seen(`/wasn't sent/.test(${text("#host-ask")})`, 8000);
  if (said) await click("#host-ask button");
  ok("HQ-away-lost", cut && said && await seen(`/lost while away/.test(${text("#ask-drawer")})`, 5000), "an answer cut off while another chat was shown, its question then taken back: the words are there, said not to have gone", { cut, kept: await keptNow(), bar: await ev(text("#host-ask")) });
  await click("#ask-drawer .ask-away");
  await clear();

  // (open here, then all closed while another chat is shown; asked anew)
  await click(`#threads .thread[data-thread="${B}"]`);
  await until(`/beta chat/.test(${log})`, 5000);
  for (const q of H.chats.openQuestions(A)) H.chats.dismiss(A, q.id);
  await until(`!document.querySelector("#threads .asks-h")`, 5000);
  await H.tools.call(A, "ask_person", { question: "Something new?" });
  await until(`!!document.querySelector("#threads .asks-h")`, 5000);
  await click(`#threads .thread[data-thread="${A}"]`);
  await until(`/Something new/.test(${text("#host-ask")})`, 5000);
  ok("HQ-not-by-itself", !(await ev(drawer)), "back in a chat whose questions were all closed since: a new one doesn't open by itself");
  await clear();

  // (another tab's answer, its event here before the list that has its question closed: never said to be lost)
  [a] = await askThem({ question: "Which first?" });
  await until(`!!document.querySelector(${JSON.stringify(ask(a) + " .ask-send")})`, 3000);
  await ev(`(window.__notes = [], new MutationObserver(() => { const n = document.querySelector(${JSON.stringify(ask(a) + " .ask-note")})?.textContent; if (n) window.__notes.push(n); }).observe(document.querySelector("#ask-drawer"), { subtree: true, childList: true, characterData: true }), true)`);
  await put(`${A}/${a}`, { text: "mine first", picks: [], asked: "Which first?", at: Date.now(), sent: { id: "aothertab1", text: "mine first", went: true } });
  H.chats.answer(A, a, { id: "aothertab1", text: "mine first" });
  await ev(`(window.dispatchEvent(new StorageEvent("storage", { key: ${JSON.stringify(KEY)} })), true)`);
  ok("HQ-other-sent", await seen(`!document.querySelector(${JSON.stringify(ask(a))}) && localStorage.getItem(${JSON.stringify(KEY)}) === null`, 15000) && (await ev("window.__notes.length")) === 0, "answered in another tab: its box goes, with nothing said to be lost or unsent", await ev("window.__notes"));

  // (its chat deleted elsewhere: what was written for it is shown, also from before a reload)
  await H.tools.call(B, "ask_person", { question: "Before it goes?" });
  await until(`!!document.querySelector("#threads .asks-row")`, 5000);
  await ev(`(${row()}.click(), true)`);
  await until(`${drawer} && /beta chat/.test(${log})`, 5000);
  const last = H.chats.openQuestions(B)[0].id;
  await into(last, "do not lose this");
  await sleep(500);
  await reload(`${origin}/agents/?speed=20&chat=${B}`);
  await until(`!!document.querySelector("#host-ask button")`, 10000);
  await H.chats.remove(B);
  ok("HQ-gone", await seen(`/do not lose this/.test(document.querySelector("dialog.host-gone-dlg[open] textarea")?.value ?? "")`, 10000), "its chat deleted elsewhere: what was written is shown, to copy", await ev(`document.querySelector("dialog[open]")?.innerText ?? null`));
  await ev(`(document.querySelector("dialog.host-gone-dlg")?.close(), true)`);
  await click(`#threads .thread[data-thread="${A}"]`);
  await until(`/alpha chat/.test(${log})`, 5000);

  // (deleted here, with words for its question: the question before says so)
  await click("#threads .thost .tnew-host");
  await until(`!/alpha chat/.test(${log})`, 5000);
  await say("gamma chat");
  await until(turns(1), 20000);
  const G = await named(A);
  await H.tools.call(G, "ask_person", { question: "Keep it?" });
  await until(`!!document.querySelector("#host-ask button")`, 8000);
  await click("#host-ask button");
  await until(drawer, 3000);
  await into(H.chats.openQuestions(G)[0].id, "copy before losing");
  await ev(`([...document.querySelectorAll("#threads .trow")].find((r) => r.querySelector('.thread[data-thread="${G}"]')).querySelector(".thread-more").click(), true)`);
  await until(`!!document.querySelector(".tmenu")`, 3000);
  await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => /^Delete/.test(b.textContent)).click(), true)`);
  ok("HQ-delete", await seen(`!document.querySelector('#threads .thread[data-thread="${G}"]')`, 8000) && /An answer you wrote there and didn't send goes too\./.test(confirmed), "deleting a chat asks first, and says an unsent answer goes too", confirmed);
  await click(`#threads .thread[data-thread="${A}"]`);
  await until(`/alpha chat/.test(${log})`, 5000);
  // (…and one its agent never had, cut off while another chat was shown)
  await click("#threads .thost .tnew-host");
  await until(`!/alpha chat/.test(${log})`, 5000);
  await say("delta chat");
  await until(turns(1), 20000);
  const D = await named(A), off = await cutOff(D, "cut off", A);
  confirmed = "";
  await ev(`([...document.querySelectorAll("#threads .trow")].find((r) => r.querySelector('.thread[data-thread="${D}"]')).querySelector(".thread-more").click(), true)`);
  await until(`!!document.querySelector(".tmenu")`, 3000);
  await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => /^Delete/.test(b.textContent)).click(), true)`);
  ok("HQ-delete-away", off && await seen(`!document.querySelector('#threads .thread[data-thread="${D}"]')`, 8000) && /An answer you wrote there and didn't send goes too\./.test(confirmed), "…and of one cut off while another chat was shown", { off, confirmed });

  // ---- who asks, by its chat's title and its agent's name; and links to files
  H.messages.setAgent(A, { handle: "tides", tags: [] });
  const TITLE = H.chats.list().find((c) => c.id === A).title, WHO = "(@tides)";
  mkdirSync(join(home, "papers"), { recursive: true }); writeFileSync(join(home, "papers", "look here.md"), "# The look\n"); writeFileSync(join(home, "papers", "look.md"), "# The other look\n");
  const box1 = await ev(`[...globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.values()].find((l) => l.place?.name && l.id.startsWith("machine:")).place.name`);
  [a, b] = await askThem({ question: [`See [look.md](${home}/papers/look.md), [the plan](~/papers/look%20here.md), [at](${box1}:~/papers/look.md) and ${box1}:~/papers/look.md.`, "", "Not [there](nowhere/x.md), nor [this one](other-box:~/x.md); [the web](https://example.com/a) and [js](javascript:window.__bad=1)."].join("\n") }, { question: "Second?" });
  await until(`document.querySelectorAll(${JSON.stringify(ask(a) + " .sb-chip")}).length >= 4`, 8000).catch(() => {});
  await seen(`${text("#ask-drawer .ask-head")}.includes("(@tides)")`, 5000);
  const head = await ev(text("#ask-drawer .ask-head")), chips = await ev(`[...document.querySelectorAll(${JSON.stringify(ask(a) + " .sb-chip")})].map((c) => [c.querySelector(".chip-name").textContent, c.dataset.addr])`), hrefs = await ev(`[...document.querySelectorAll(${JSON.stringify(ask(a) + " .board-text a[href]")})].map((x) => x.getAttribute("href")).join()`);
  ok("HQ-who", head.includes(`${WHO} asks 2 questions`) && head.includes(TITLE.slice(0, 20)) && !/Claude Code/.test(head), "over the questions: the chat and the agent that ask, not which kind of agent", { head, TITLE });
  ok("HQ-who-list", await ev(`(() => { const r = document.querySelector("#threads .asks-row"), w = r.querySelector(".asks-who"); return w.textContent.endsWith("(@tides)") && w.getBoundingClientRect().right <= r.getBoundingClientRect().right && r.firstChild.textContent.startsWith("See look.md, the plan, at and "); })()`), "…in the list of what waits too, in sight, and the question there without its links' addresses", await ev(side));
  const at = `${box1}:~/papers/look.md`;
  ok("HQ-links", JSON.stringify(chips) === JSON.stringify([["look.md", at], ["the plan", `${box1}:~/papers/look here.md`], ["at", at], ["look.md", at]]), "a link to a file, by its whole path, from ~ or as an address, is the file's, with its words", chips);
  ok("HQ-links-none", hrefs === "https://example.com/a" && await ev(`/Not there, nor this one; the web and js/.test(${text(ask(a))}) && window.__bad === undefined`), "a path that names no file here is words, never a link to the site; the web's stay links", { hrefs, t: await ev(text(ask(a))) });
  await ev(`(document.querySelectorAll(${JSON.stringify(ask(a) + " .sb-chip")})[1].click(), true)`);
  ok("HQ-links-open", await seen(`/The look/.test(${text("#artifacts")})`, 8000) && (await ev("location.pathname")).startsWith("/agents") , "pressed: the file opens beside the chat", await ev(text("#artifacts")));
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "question.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  await ev(`(document.querySelector("#artifacts .art-tabs .x, #artifacts [aria-label^=Close]")?.click(), true)`);
  ok("HQ-links-shut", await seen(`!document.body.classList.contains("has-artifact")`, 3000), "(the file closed again)");
  await click("#ask-drawer .ask-x");
  ok("HQ-who-bar", await seen(`${text("#host-ask")}.includes("(@tides) asks 2 questions: ")`, 3000), "…and in the bar over the message box", await ev(text("#host-ask")));
  await clear();

  // ---- a narrow page
  await H.tools.call(A, "ask_person", { question: "Shall I go on?" });
  await until(`!!document.querySelector("#host-ask button")`, 8000);
  await send("Emulation.setDeviceMetricsOverride", { width: 420, height: 800, deviceScaleFactor: 1, mobile: false });
  await click("#host-ask button");
  await until(drawer, 3000);
  await sleep(200);
  const nar = await ev(apart);
  ok("HQ-narrow", !nar.log && !nar.box && nar.below && nar.h > 100, "narrow: between the log and the message box, over neither", nar);
  await into(H.chats.openQuestions(A)[0].id, "secret words");
  await sleep(500);
  ok("HQ-kept", /secret words/.test((await ev(`localStorage.getItem("sb-host-answers-v1")`)) ?? ""), "(its words kept)");

  // ---- two asked at once, the first there is to say since the page was loaded: told in their order
  const two2 = H.chats.create("claude", "Two questions").id;
  await reload(`${origin}/agents/?speed=20&chat=${two2}`);
  await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${two2}"`, 15000); await sleep(1000);
  const none = await ev(`!document.querySelector("#said")`);
  await H.tools.call(two2, "ask_person", { questions: [{ question: "First of two?" }, { question: "Second of two?" }] });
  const two = await seen(`/^[^|]*First of two\\?\\|[^|]*Second of two\\?$/.test(${told})`, 8000);
  ok("HQ-told-order", none && two, "two questions at once, the first said since the page was loaded: told in their order", { none, now: await ev(told) });
  await reload(`${origin}/agents/?speed=20&chat=${A}`);
  await until(`/alpha chat/.test(${log}) && !!document.querySelector("#host-ask button")`, 10000);
  await click("#host-ask button");
  await until(drawer, 3000);

  // ---- a sign-out in another tab (words for a chat that isn't shown go too)
  await ev(`(() => { const k = "sb-host-answers-v1", v = JSON.parse(localStorage.getItem(k)); v[${JSON.stringify(`${B}/q1`)}] = { ...Object.values(v)[0], text: "secret words of another chat" }; localStorage.setItem(k, JSON.stringify(v)); return true; })()`);
  await ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`);
  ok("HQ-signed-out", await seen(`!${drawer} && !document.querySelector("#threads .asks-h") && !/secret words/.test(document.body.innerText)`, 5000), "a sign-out: the questions go, and what was typed isn't shown", await ev(text("#ask-drawer")));
  await sleep(600);
  ok("HQ-signed-out-kept", !/secret words/.test((await ev(`JSON.stringify({ ...localStorage })`)) ?? ""), "…nor kept");
  ok("HQ-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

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
