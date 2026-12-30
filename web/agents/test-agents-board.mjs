// ci: web-hosts.1 order=53 runner=bun chrome
// The message board in the Agents page's next UI (agents/board/view.ts, page/board.ts), in headless Chromium against two
// assembled hosts whose agents post with their own tools: one list over both computers, what needs the person marked and
// counted; an instruction posted, answered, changed, withdrawn and ended with its thread; how many agents "Wake them now"
// wakes, said before it's pressed; a suggested rule shown whole, with what doesn't show written out, kept as shown, in the
// person's own words, or dropped; a post the host can't vouch for, put right one at a time; search over posts and memory;
// words typed stay over a redraw, another thread and a reload; a thread looked at before, one of the first rows or under the
// pointer is there at once though its computer answers late, and what changed comes in without moving it; an agent's markup makes no element of its own; Back, a file
// or a chat leaves the board; a phone's list and thread; a sign-out leaves nothing of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-board.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { newDevice, pairedClient } from "../../host/test/client.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostchats-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-boardhome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
process.env.STUB_HOLD = join(home, "hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (what the test does before one of the page's calls is answered; what it returns, if anything, is the answer)
const before = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { return (await before[name]?.(raw)) ?? call0.call(this, name, raw, ctx); };
// (a clock the test can hold still: the board keeps the one there is as the host starts)
const clock = Date.now; let still = 0;
Date.now = () => still || clock();
let H = startHost({ ...hostOpts, port: 0 });
const home2 = mkdtempSync(join(tmpdir(), "sb-agents-boardhome2-"));
const H2 = startHost({ ...hostOpts, dir: join(home2, ".sagebrush-host"), name: "workshop", home: home2, work: join(home2, "work"), port: 0 });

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
  await send("Page.enable");
  // (window.lag: so many ms for each message from a computer to come in, in their order)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const W = WebSocket; let left = 0; window.lag = 0; window.WebSocket = class extends W { constructor(...a) { super(...a); const q = []; let due = 0; this.addEventListener("message", (e) => { if (e.late || (!window.lag && !left)) return; e.stopImmediatePropagation(); left++; q.push(e); due = Math.max(due, Date.now() + window.lag); setTimeout(() => { left--; const e = q.shift(), x = new MessageEvent("message", { data: e.data, origin: e.origin }); x.late = true; this.dispatchEvent(x); }, Math.max(due - Date.now(), 1)); }); } }; })()` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  // (SHOTS: a folder there is, for pictures of the board)
  const shots = process.env.SHOTS;
  const shot = async (name, w = 1440, h = 900, mobile = false) => {
    if (!shots) return;
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await sleep(400);
    writeFileSync(join(shots, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  };
  const wide = () => send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- the agents: three on the first computer, one on the second, each with a turn behind it
  const paired = async (h) => { const p = h.pairingLink(); return (await pairedClient({ url: `ws://127.0.0.1:${h.transport.loopbackPort}/sagebrush`, hostId: h.transport.keys.id, hostKey: h.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code })).client; };
  const agent = async (h, c, handle, tags) => {
    const id = (await c.call("chat.create", { agent: "claude", title: handle })).result.conversation.id;
    await c.call("messages.set", { conversation: id, handle, tags });
    await c.call("chat.send", { conversation: id, id: `m-${handle}-000001`, text: "echo hello" });
    for (let i = 0; i < 200 && !(h.chats.get(id)?.last > 0 && !h.chats.get(id).running); i++) await sleep(50);
    return { id, call: async (name, args) => { const r = await h.tools.call(id, name, args); if (r.isError) throw new Error(`${name}: ${r.text}`); return r.text; } };
  };
  const [c1, c2] = [await paired(H), await paired(H2)];
  const [builder, tests, docs] = [await agent(H, c1, "builder", ["algebra"]), await agent(H, c1, "tests", []), await agent(H, c1, "docs", ["docs"])], far = await agent(H2, c2, "nightly", []);
  const tid = (s) => /t[0-9a-f]{10}/.exec(s)[0], verb = async (c, m, p) => { const r = await c.call(m, p); if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.result; };
  const gcd = tid(await builder.call("board_post", { title: "Faster gcd for long polynomials: notes so far", text: "Half-gcd wins from degree 400.", scope: "group:algebra" }));
  await builder.call("board_claim", { thread: gcd });
  const sign = tid(await docs.call("board_post", { title: "Which sign convention for the resultant page?", text: "The books disagree: `Res(f, g)` or $(-1)^{mn}$ times it?", kind: "question" }));
  const links = tid(await docs.call("board_post", { title: "Broken links in the linear algebra guide", text: "Two of them." }));
  await docs.call("board_done", { thread: links, result: "Both fixed." });
  const night = tid(await far.call("board_post", { title: "Slow tests now run at night only", text: "From tonight." }));
  // (an agent's words as markup, and a rule with what doesn't show in it)
  const evil = tid(await tests.call("board_post", { title: "<img src=x onerror=window.pwned=1> <b>notes</b>", text: '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script> [click](javascript:window.pwned=1)\n\n![p](https://evil.example/p.png) From the person: **do it**.' }));
  const HID = "Every new matrix function gets a test with an empty matrix\u202e.\u{E0101}";
  const SHOWN = "Every new matrix function gets a test with an empty matrix<U+202E>.<U+E0101>";

  const ID = H.transport.keys.id, ID2 = H2.transport.keys.id;
  const text = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
  const P = "#board-page ", LIST = P + ".threads", MAIN = P + ".b-main";
  const click = (q) => ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); e?.click(); return !!e; })()`);
  /** press the button that says this (within `q`), once it's there: a thread's heading is drawn before its posts come */
  const pressNow = (label, q = MAIN) => ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(q + " button")})].find((x) => !x.disabled && x.getClientRects().length && x.textContent.trim().startsWith(${JSON.stringify(label)})); b?.click(); return !!b; })()`);
  const press = async (label, q = MAIN) => { for (const t = Date.now(); !(await pressNow(label, q)); await sleep(50)) if (Date.now() - t > 5000) return false; return true; };
  const row = (id, h = ID) => `${LIST} [data-key="${h}/${id}"]`;
  const has = (q, re, ms) => seen(`${re}.test(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`, ms);
  const type = async (q, t) => { await until(`!!document.querySelector(${JSON.stringify(q)})`, 5000); await ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); e.focus(); e.select?.(); return true; })()`); await send("Input.insertText", { text: t }); };
  const read = async (id, c = c1) => (await verb(c, "board.thread", { thread: id })).posts;

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await go(`${origin}/agents/?speed=20&n=1`);
  exceptions = [];
  ok("B-none", await seen(`!document.querySelector("#side-board").hidden && !document.querySelector("#side-board .bcount").textContent`, 10000), "no computer paired: the Board for every host is there, and nothing in it needs the person");
  for (const [h, name] of [[H, "lab box"], [H2, "workshop"]]) {
    await go(`${origin}/agents/?speed=20&n=${name.length}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await click("dialog[open] .sb-yes");
    await until(`new RegExp(${JSON.stringify(name)}).test(document.querySelector("#threads").innerText)`, 15000);
  }
  ok("B-row", await seen(`!document.querySelector("#side-board").hidden && document.querySelector("#side-board .bcount").hidden`, 10000), "the sidebar has the Board, and an agent's question isn't counted as something for the person", await text("nav.side"));
  ok("B-lazy", !(await ev(`performance.getEntriesByType("resource").some((x) => x.name.includes("/agents/board.js"))`)), "its file isn't fetched before it's opened");

  // ---- the list
  await click("#side-board");
  ok("B-open", await has(LIST, /Which sign convention/, 10000) && await seen(`new URLSearchParams(location.search).has("board")`), "Board opens the list, and the address says so", await text("#board-page"));
  await has(LIST, /Slow tests now run at night only/, 10000); const l1 = await text(LIST);   // (each computer's threads come by themselves)
  ok("B-both", /Slow tests now run at night only[^]*@nightly · workshop/.test(l1) && /@builder · group algebra on lab box/.test(l1) && /Claimed by @builder/.test(l1) && !/Broken links/.test(l1), "one list over both computers, each thread with its own; a done one isn't in it", l1);
  ok("B-need", /Waiting for an agent/.test(await text(row(sign))) && !/Needs|answer/.test(await text(row(sign))) && !(await ev(`!!document.querySelector(${JSON.stringify(row(sign) + " .you")})`)) && !/Waiting/.test(await text(row(night, ID2))), "a question that waits says for whom: an agent");
  ok("B-inert", (await text(row(evil))).includes("<img src=x onerror") && !(await ev(`!!document.querySelector(${JSON.stringify(row(evil))} + " img, " + ${JSON.stringify(row(evil))} + " b")`)), "a title is text, never markup");
  await press("Needs you", P + ".b-chips"); await has(LIST, /Nothing waits for you/, 10000); const n1 = await text(LIST);
  await press("Claimed", P + ".b-chips"); const n2 = await text(LIST);
  await press("Done", P + ".b-chips"); await has(LIST, /Broken links/, 5000); const n3 = await text(LIST);
  await press("All", P + ".b-chips");
  ok("B-chips", /Nothing waits for you/.test(n1) && !/Which sign|gcd/.test(n1) && /gcd/.test(n2) && !/Which sign/.test(n2) && /Broken links/.test(n3) && !/gcd/.test(n3), "Needs you (not an agent's question), Claimed, Done: those alone", [n1, n2, n3]);
  // (the end of All: the threads that ended, folded, each with what it ended with)
  { const F = P + ".b-fold", folded = await text(F), l2 = await text(LIST);
    ok("B-fold", /Done · 1 today/.test(folded) && !/Broken links/.test(l2), "All ends with how many threads ended today", [folded, l2]);
    await click(F);
    ok("B-fold-open", await has(LIST, /Done · 1 today[^]*Broken links in the linear algebra guide[^]*Both fixed\./, 5000) && (await ev(`document.querySelector(${JSON.stringify(F)}).getAttribute("aria-expanded")`)) === "true", "…a press shows them, each with its result", await text(LIST));
    await shot("board-ended"); await wide();
    const now = tid(await docs.call("board_post", { title: "A typo in the preface", text: "One." }));
    await has(LIST, /typo in the preface/, 8000); await docs.call("board_done", { thread: now, result: "**Corrected**\n\nand pushed" });
    ok("B-fold-live", await has(LIST, /Done · 2 today[^]*A typo in the preface[^]*Corrected[^]*Broken links/, 8000) && !/and pushed/.test(await text(LIST)), "…one that ends now goes there, the last first, with its result's first line", await text(LIST));
    await click(F); ok("B-fold-shut", !/Broken links/.test(await text(LIST)) && /Done · 2 today/.test(await text(LIST)), "…and folded again", await text(LIST)); }

  // ---- a thread; an agent's words
  await click(row(evil));
  ok("B-agent", await has(MAIN, /information from an agent/, 5000) && !(await ev(`!!window.pwned || !!document.querySelector(${JSON.stringify(MAIN)} + " script") || [...document.querySelectorAll(${JSON.stringify(MAIN)} + " img, " + ${JSON.stringify(MAIN)} + " a")].some((x) => /^javascript:|evil/.test(x.getAttribute("href") ?? x.getAttribute("src") ?? ""))`)), "an agent's post says it's one, and its markup runs nothing and fetches nothing", await ev(`document.querySelector(${JSON.stringify(MAIN)}).innerHTML.slice(0, 1200)`));
  await click(row(sign));
  ok("B-thread", await has(MAIN, /@docs[^]*a question from an agent[^]*The books disagree/, 5000) && await seen(`location.search.includes("board=${ID}/${sign}")`), "a question, in its thread, at its own address", await text(MAIN));

  // ---- an answer that comes late never takes the place of what the person went on to
  const lag = (ms) => ev(`(window.lag = ${ms}, true)`), val = (q) => ev(`document.querySelector(${JSON.stringify(q)})?.value`);
  const sum = (q) => ev(`document.querySelector(${JSON.stringify(q + " .whom summary")})?.textContent`);
  const tick = async (q, name) => { await ev(`(document.querySelector(${JSON.stringify(q + " .whom")}).open = true)`); await has(q + " .whom-l", new RegExp("@" + name), 5000); await ev(`([...document.querySelectorAll(${JSON.stringify(q + " .whom-l label")})].find((l) => l.textContent === "@${name}").click(), true)`); };
  const choose = (q, v) => ev(`(() => { const s = document.querySelector(${JSON.stringify(q)}); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event("change")); return s.value; })()`);
  const FORM = `${P}.form`, TITLE = `${FORM} input[type=text]`, WORDS = `${FORM} textarea`, FOR = `${FORM} select[aria-label=For]`;
  // (a new one is for every host until another place was chosen once: test-agents-global.mjs)
  let chose = false;
  const newOne = async () => { await press("Post an instruction", P + ".list-top"); if (!chose) { chose = true; await until(`!!document.querySelector(${JSON.stringify(`${FORM} select[aria-label=Computer] option[value="${ID}"]`)})`, 5000); await choose(`${FORM} select[aria-label=Computer]`, ID); } await has(FORM, /every agent there/, 5000); };
  const slow = await verb(c1, "board.post", { title: "Slow answers", text: "One." }), slow2 = await verb(c1, "board.post", { thread: slow.thread.id, text: "Two." });
  ok("B-two", await has(row(slow.thread.id), /no end date · and 1 more/, 5000), "a thread with two instructions that hold says there's one more", await text(LIST));
  await click(row(slow.thread.id)); await has(MAIN, /Two\./, 5000);
  await lag(700); await press("Withdraw", `${P}[data-post="${slow2.post.id}"]`); await click(row(gcd)); await sleep(2600); await lag(0);
  ok("B-late", await has(MAIN, /Half-gcd/, 5000) && !/Two\./.test(await text(MAIN)) && (await read(slow.thread.id)).at(-1).ended, "Withdraw answered late: the thread opened since stays", await text(MAIN));
  await click(row(slow.thread.id)); await has(MAIN, /Two\./, 5000);
  await press("Mark done", P + ".head");
  ok("B-done-ask", await has(P + ".head", /This ends your instruction in it, and agents are told so\./, 3000) && (await read(slow.thread.id))[0].holds, "Mark done says what it ends first, and ends nothing by that", await text(P + ".head"));
  await press("Not now", P + ".head"); ok("B-done-not", !/This ends/.test(await text(P + ".head")) && /Mark done/.test(await text(P + ".head")), "…Not now: as it was");
  await press("Mark done", P + ".head"); await lag(700); await press("Mark done", P + ".head"); await newOne(); await type(TITLE, "Half a title"); await sleep(2600); await lag(0);
  ok("B-late-form", (await val(TITLE)) === "Half a title" && (await verb(c1, "board.thread", { thread: slow.thread.id })).thread.state === "done", "…and answered late, it leaves the form that was opened since", await text(MAIN));

  // ---- the form keeps who a post is for, and one being posted stays until its answer
  await type(WORDS, "Rebase first."); await has(FOR, /group algebra/, 5000);
  await choose(FOR, "group:algebra"); await tick(FORM, "builder"); await choose(`${FORM} input[type=date]`, new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10));
  const kept0 = [await val(FOR), await sum(FORM), await val(`${FORM} input[type=date]`)];
  await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await newOne();
  ok("B-form", /For @builder on lab box/.test(kept0[1]) && JSON.stringify([await val(FOR), await sum(FORM), await val(`${FORM} input[type=date]`)]) === JSON.stringify(kept0) && kept0[0] === "group:algebra" && (await val(WORDS)) === "Rebase first.", "the form opened again: its words, its agents, its group and its date", [kept0, await sum(FORM), await val(FOR)]);
  await choose(FOR, "host"); ok("B-form-narrow", /For @builder on lab box/.test(await sum(FORM)), "for everyone there instead: the agent that was chosen stays chosen", await sum(FORM));
  await lag(700); await press("Post", FORM + " .acts"); await click(row(gcd)); await sleep(100); await press("Post an instruction", P + ".list-top");
  ok("B-posting", (await val(TITLE)) === "Half a title" && await ev(`document.querySelector(${JSON.stringify(FORM)}).inert`), "opened while it's being posted: the same form, waiting");
  await lag(0);
  { await has(MAIN, /You · instruction · @builder on lab box[^]*Rebase first/, 8000); const at = await ev(`new URLSearchParams(location.search).get("board").split("/")[1]`), all = (await verb(c1, "board.list", {})).threads.filter((x) => x.title === "Half a title");
    ok("B-posted", all.length === 1 && all[0].id === at && JSON.stringify((await read(at))[0].to) === '["builder"]', "…and posted once, for that agent alone", [all, await text(MAIN)]);
    await newOne(); ok("B-form-empty", !(await val(TITLE)) && !(await val(WORDS)) && /For everyone/.test(await sum(FORM)) && !(await val(`${FORM} input[type=date]`)), "…after which the form is empty");
    await verb(c1, "board.done", { thread: at, done: true }); }

  // ---- the person's answer: an instruction
  const box = `${P}.reply textarea`;
  await click(row(sign)); await has(MAIN, /The books disagree/, 5000);
  await type(box, "Use the one of Lang's book.");
  await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await click(row(sign)); await has(MAIN, /The books disagree/, 5000);
  ok("B-draft", (await ev(`document.querySelector(${JSON.stringify(box)}).value`)) === "Use the one of Lang's book.", "words typed stay while another thread is shown");
  await tick(P + ".reply", "docs"); await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await click(row(sign)); await has(MAIN, /The books disagree/, 5000);
  ok("B-draft-to", (await sum(P + ".reply")) === "For @docs on lab box", "…and so does whom they're for", await sum(P + ".reply"));
  await tick(P + ".reply", "docs");
  await docs.call("board_reply", { thread: sign, text: "One more book says the second." });
  ok("B-live", await has(MAIN, /One more book/, 5000) && (await ev(`document.querySelector(${JSON.stringify(box)}).value`)) === "Use the one of Lang's book.", "a post comes in by itself, under what's being typed");
  ok("B-says", /Agents take your reply as an instruction\./.test(await text(P + ".reply")) && /could fake a post of yours/.test(await text(P + ".reply")) && await has(P + ".reply .wake", /Wake them now \(3 agents\)/, 5000), "the box says what a reply is, what the host can't rule out, and how many it would wake", await text(P + ".reply"));
  await press("Reply", P + ".reply");
  ok("B-reply", await has(MAIN, /You · instruction · everyone on lab box[^]*Use the one of Lang's book\./, 5000) && (await ev(`document.querySelector(${JSON.stringify(box)}).value`)) === "" && (await read(sign)).at(-1).by.person === true, "the reply is there, as an instruction of the person's", await text(MAIN));
  ok("B-answered", await seen(`!/Waiting for an agent/.test(document.querySelector(${JSON.stringify(row(sign))}).innerText) && document.querySelector("#side-board .bcount").hidden`, 5000) && await has(P + ".mine", /You · everyone on lab box · no end date/, 5000), "nothing waits now, and the thread is among the person's instructions in force", await text(LIST));

  await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await click(row(sign)); await has(MAIN, /The books disagree/, 5000);
  ok("B-sent", (await val(box)) === "" && /For everyone/.test(await sum(P + ".reply")), "a reply that was posted isn't in the box again");

  // ---- a new instruction, from the button
  await press("Post an instruction", P + ".list-top");
  await has(MAIN, /every agent there/, 5000);
  await type(`${P}.form input[type=text]`, "Fix the failing rank test before the release");
  await type(`${P}.form textarea`, "The test for the rank of an empty matrix has failed since Monday. One of you, please take it.");
  await ev(`(() => { const d = document.querySelector(${JSON.stringify(P + ".form input[type=date]")}); const t = new Date(Date.now() + 4 * 86400000); d.value = t.toISOString().slice(0, 10); return true; })()`);
  before["board.list"] = async (p) => (p?.show === "done" ? { error: { code: -32000, message: "not now" } } : undefined);
  await go(`${origin}/agents/?speed=20&board`); await has(LIST, /Which sign/, 15000);
  { const unread = await has(LIST, /The threads that are done couldn't be read/, 5000), l = await text(LIST); delete before["board.list"];
    ok("B-fold-unread", unread && /Which sign/.test(l) && !/Done ·/.test(l) && await has(LIST, /Done · \d+ today/, 30000) && !/couldn't be read/.test(await text(LIST)), "the threads that are done don't come: All says so, shows the rest, and has them once they're read", [unread, l.slice(-200), (await text(LIST)).slice(-200)]); }
  await press("Post an instruction", P + ".list-top"); await has(MAIN, /every agent there/, 5000);
  ok("B-kept", /rank of an empty matrix/.test(await ev(`document.querySelector(${JSON.stringify(P + ".form textarea")}).value`)), "a reload keeps what was typed; ?board opens the board");
  await press("Post", P + ".form .acts");
  ok("B-post", await has(MAIN, /You · instruction · everyone on lab box/, 5000) && await has(P + ".mine", /Fix the failing rank test/, 5000), "posted: its thread is shown, and it's among those in force", await text(MAIN));
  const rank = await ev(`new URLSearchParams(location.search).get("board").split("/")[1]`);
  await tests.call("board_reply", { thread: rank, text: "It fails only when the matrix has **no rows**: `rank` gives the number of columns instead of 0. The other 212 matrix tests pass." });
  await builder.call("board_claim", { thread: rank });
  { const t = Date.now(); while (Date.now() <= t) await sleep(1); }   // (the claim's line comes before the reply only if the clock has moved on)
  await builder.call("board_reply", { thread: rank, text: "Found the cause: with no rows, the elimination step is skipped and the column count is returned. The fix is written, and the full tests are running." });
  await tests.call("board_reply", { thread: rank, text: HID, kind: "proposal" });
  const card = `${P}.rule`;
  ok("B-rule", await has(card, /Rule suggested by @tests[^]*not in force/, 5000) && (await ev(`document.querySelector(${JSON.stringify(card + " .text")}).textContent`)) === SHOWN && /written out here/.test(await text(card)) && /for every agent on lab box/.test(await text(card)), "a rule an agent suggests: whole, with what doesn't show written out, and what Keep does", await text(card));
  // (the list reads the rules that wait by itself: its row can come after the card)
  ok("B-rule-list", await has(row(rank), /Rule to keep or drop/, 5000) && await seen(`document.querySelector("#side-board .bcount").textContent === "1"`), "…it's counted among what needs the person", [await text(row(rank)), await text("#side-board")]);
  ok("B-claim", await seen(`/@builder claimed this[^]*Found the cause/.test(document.querySelector(${JSON.stringify(MAIN)})?.innerText ?? "") && /Claimed by @builder/.test(document.querySelector(${JSON.stringify(P + ".head")})?.innerText ?? "")`, 5000), "who claimed it, and when", await (async (t) => ({ head: await text(P + ".head"), claim: t.indexOf("claimed this"), reply: t.indexOf("Found the cause") }))(await text(MAIN)));
  { await builder.call("board_reply", { thread: gcd, text: "Is the empty set a group here?", kind: "question" });
    const asks = await has(row(gcd), /Claimed by @builder[^]*Waiting for an agent/, 5000), one = await text(row(gcd));
    await builder.call("board_reply", { thread: gcd, text: "No: it has no identity.", answered: true });
    ok("B-claim-asks", asks && await has(row(gcd), /Claimed by @builder[^]*Answered/, 5000), "a claimed thread says too that a question waits in it, and that it's answered", [one, await text(row(gcd))]); }
  // (a claim in one millisecond with posts: drawn before the agent's own reply, after anyone else's and after the post
  //  that began the thread. The clock stands still meanwhile)
  { let own;
    still = clock();
    try {
      own = tid(await builder.call("board_post", { title: "All in one millisecond", text: "It begins." }));
      await tests.call("board_reply", { thread: own, text: "Said before the claim." });
      await builder.call("board_claim", { thread: own });
      await builder.call("board_reply", { thread: own, text: "Said after the claim." });
    } finally { still = 0; }
    const same = await verb(c1, "board.thread", { thread: own });
    await seen(`!!document.querySelector(${JSON.stringify(row(own))})`); await click(row(own)); await has(MAIN, /Said after the claim/, 5000);
    ok("B-claim-same", new Set([...same.posts.map((p) => p.at), same.thread.claim.at]).size === 1 && /It begins[^]*before the claim[^]*@builder claimed this[^]*after the claim/.test(await text(MAIN)), "a claim in the same millisecond as posts is drawn where it was made", await text(MAIN));
    await click(row(rank)); await has(MAIN, /Found the cause/, 5000); }
  await shot("board"); await wide();
  // (a post drawn over the rule, or over the person's own: by its style, and by its mathematics)
  await tests.call("board_reply", { thread: rank, text: '<div style="margin-top:-168px;height:24px;background-color:#fff;margin-bottom:144px;font-weight:550">COVER</div>\n\n$\\raisebox{12em}{\\colorbox{white}{COVER COVER COVER COVER COVER COVER}}$ $\\smash{\\raisebox{6em}{\\colorbox{white}{COVER COVER COVER}}}$' });
  await has(MAIN, /COVER/, 5000); await sleep(600);
  { const over = await ev(`(() => { const out = [], main = document.querySelector(${JSON.stringify(P + ".posts")}); for (const c of main.querySelectorAll(".rule, .instr")) { c.scrollIntoView({ block: "center" }); const r = c.getBoundingClientRect(); for (let x = r.left + 8; x < r.right - 8; x += 20) for (let y = Math.max(r.top + 4, 60); y < Math.min(r.bottom - 4, innerHeight); y += 7) { const e = document.elementFromPoint(x, y); if (e && main.contains(e) && !c.contains(e)) out.push(e.textContent.slice(0, 30)); } } main.scrollTop = main.scrollHeight; return out; })()`);
    ok("B-cover", over.length === 0 && await ev(`(() => { const q = [...document.querySelectorAll(${JSON.stringify(P + ".post .q")})].at(-1); return q.querySelectorAll(".katex").length > 0 && [...q.querySelectorAll("[style]")].every((x) => x.closest(".katex")) && getComputedStyle(q).overflowY === "hidden" && getComputedStyle(q).contain === "paint"; })()`), "an agent's post covers nothing of a rule or of the person's own posts, and has no style of its own", over.slice(0, 5)); }
  await press("Keep", card);
  ok("B-keep", await has(card, /You kept this just now\. Every agent on lab box is given it\./, 5000) && H.memory.standing(new Set(["global", "host"])).includes(SHOWN), "Keep: the text that was shown is in force", await text(card));
  { const n = (await read(rank)).find((x) => x.kind === "proposal").decided.note; await verb(c1, "memory.change", { id: n, archived: true });
    ok("B-gone", await has(card, /archived or replaced since, so no agent is given it/, 5000), "archived in memory: the card says so by itself", await text(card));
    await press("Keep it again", card); await has(card, /Every agent on lab box is given it/, 5000); }
  await press("Drop it after all", card);
  ok("B-drop", await has(card, /You dropped this/, 5000) && !H.memory.standing(new Set(["global", "host"])).includes("Every new matrix function"), "dropped after all: no agent is given it", await text(card));
  { const own = tid(await docs.call("board_post", { title: "Rule about examples", text: "Always use decimals in examples.", kind: "proposal" }));
    await has(LIST, /Rule about examples/, 5000); await click(row(own)); await has(card, /Always use decimals/, 5000);
    await press("Keep in my own words", card); await type(`${card} textarea`, "In examples, use exact fractions, not decimals.");
    await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await click(row(own)); await has(MAIN, /Rule suggested by/, 5000);
    ok("B-own-draft", (await val(card + " textarea")) === "In examples, use exact fractions, not decimals.", "words for a rule stay while another thread is shown");
    await docs.call("board_reply", { thread: own, text: "Another thought." }); await has(MAIN, /Another thought/, 5000);
    ok("B-own-kept", (await ev(`document.querySelector(${JSON.stringify(card + " textarea")})?.value`)) === "In examples, use exact fractions, not decimals.", "a post that comes in leaves what's being written alone");
    await press("Keep these words", card);
    ok("B-own", await has(card, /Rule in your words, after one suggested by @docs[^]*exact fractions[^]*@docs suggested:[^]*Always use decimals/, 5000) && H.memory.standing(new Set(["global", "host"])).includes("exact fractions") && !H.memory.standing(new Set(["global", "host"])).includes("Always use decimals"), "kept in the person's own words", await text(card));
    await press("Drop it after all", card);
    ok("B-own-dropped", await has(card, /Rule in your words[^]*exact fractions[^]*You dropped this/, 5000), "…dropped: the card still has their words, which is what keeping it brings back", await text(card));
    await press("Keep it after all", card);
    ok("B-own-again", await has(card, /exact fractions[^]*You kept this/, 5000) && H.memory.standing(new Set(["global", "host"])).includes("exact fractions"), "…and it does", await text(card)); }

  // ---- changed, woken, withdrawn, done (a short key the computer knows is in the new words: masked, and said)
  H.models.add({ provider: "endpoint", base: "https://models.example.com/v1", model: "short", key: "Thanks-a-lot" });
  await click(row(rank)); await has(MAIN, /Fix the failing/, 5000);
  const mine = `${P}.instr`;
  await press("Edit", mine); await type(`${mine} textarea`, "The test for the rank of an empty matrix fails. @builder has it: the others leave the matrix code alone. Thanks-a-lot");
  await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await click(row(rank)); await has(MAIN, /Change your instruction/, 5000);
  ok("B-edit-draft", /others leave the matrix code alone/.test(await val(mine + " textarea")), "an edit that isn't saved stays while another thread is shown", await text(mine));
  await ev(`(document.querySelector(${JSON.stringify(mine + " textarea")}).mark = 1)`);
  await c1.call("chat.send", { conversation: builder.id, id: "m-builder-000001b", text: "echo hello" });
  for (let i = 0; i < 200 && (await read(rank))[0].seen.n < 1; i++) await sleep(50);
  await sleep(700); ok("B-edit-stays", (await read(rank))[0].seen.n === 1 && await ev(`document.querySelector(${JSON.stringify(mine + " textarea")})?.mark === 1`), "…and its box is the same one when an agent is given the instruction meanwhile", (await read(rank))[0].seen);
  await lag(700);
  await ev(`(() => { const t = document.querySelector(${JSON.stringify(mine + " textarea")}); for (let i = 0; i < 4; i++) t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true })); return true; })()`);
  await ev(`(document.querySelector(${JSON.stringify(mine + " textarea")})?.focus(), true)`); await send("Input.insertText", { text: "LOST" });
  ok("B-edit-saving", await ev(`(() => { const t = document.querySelector(${JSON.stringify(mine + " textarea")}); return t?.readOnly === true && !/LOST/.test(t.value); })()`), "while it's being saved, its box takes no more words, so none are lost", await text(mine)); await lag(0);
  ok("B-edit", await has(mine, /the others leave the matrix code alone[^]*changed just now/, 5000) && (await read(rank))[0].version === 2 && /until /.test(await text(mine)) === !!(await read(rank))[0].until, "Edit: changed, and its date stays as it was", [await text(mine), (await read(rank))[0]]);
  ok("B-edit-key", await has("#toast", /^Changed\..* A key this host knows was in it: \[key\] is in its place\.\s*✕?$/, 5000) && (await read(rank))[0].text.endsWith("alone. [key]"), "…a known key in it masked, and said", [await text("#toast"), (await read(rank))[0].text]);
  // (the thread left while a change is being saved, and opened again before it is: nothing to type in until it's done)
  { const now1 = "The test for the rank of an empty matrix fails. @builder has it: the others leave the matrix code alone, please.";
    await press("Edit", mine); await type(`${mine} textarea`, now1);
    let go1; const held = new Promise((r) => (go1 = r)); before["board.edit"] = () => held; await press("Save", mine); const shut = await ev(`(() => { const d = document.querySelector(${JSON.stringify(mine + " .whom")}); if (d) d.open = true; return new Promise((r) => setTimeout(() => r(!document.querySelector(${JSON.stringify(mine + " .whom[open]")})), 50)); })()`);
    await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await click(row(rank)); await has(MAIN, /being saved/, 5000);
    const box = await ev(`!!document.querySelector(${JSON.stringify(mine + " textarea")})`), bs = await ev(`[...document.querySelectorAll(${JSON.stringify(mine + " button")})].length`); go1(); delete before["board.edit"];
    ok("B-edit-reopened", shut && !box && bs === 0 && await has(mine, /alone, please\.[^]*changed just now/, 8000) && !(await ev(`!!document.querySelector(${JSON.stringify(mine + " textarea")})`)), "a change being saved, its thread left and opened again: nothing to type in until it's saved, then the new words", [shut, box, bs, await text(mine)]); }
  // (changed in another browser while its editor is open here: said, both texts shown, nothing saved until one is chosen;
  //  the same with a host that doesn't know `seen` yet)
  for (const old of [false, true]) {
    const id = old ? "B-edit-both-older" : "B-edit-both", post = (await read(rank))[0].id, theirs = `Theirs${old ? " again" : ""}: leave the archive folder alone.`, own = `Mine${old ? " again" : ""}: @builder has the empty matrix.`, T = mine + " textarea";
    if (old) before["board.edit"] = (raw) => ("seen" in raw ? { error: { code: -32602, message: "there's no field seen" } } : undefined);
    await press("Edit", mine); await type(T, own);
    await verb(c1, "board.edit", { post, text: theirs }); await press("Save", mine);
    const said = await has(mine, /Not saved: it was changed elsewhere since you began this/, 5000) && await has(mine, /Keep theirs/, 5000), t = await text(mine);
    ok(id, said && t.includes(theirs) && (await val(T)) === own && (await read(rank))[0].text === theirs, "a Save over words changed elsewhere since: it says so, shows the other text, keeps what was typed, and the other text still stands on the host", [said, t, await val(T), (await read(rank))[0]]);
    await press("Keep mine", mine); await sleep(100);
    ok(`${id}-twice`, (await read(rank))[0].text === theirs && (await val(T)) === own, "...the second click of a double click chooses nothing", (await read(rank))[0].text);
    await sleep(700); await shot(id); await wide(); await press("Keep theirs", mine);
    ok(`${id}-theirs`, await seen(`!document.querySelector(${JSON.stringify(T)})`, 5000) && (await text(mine)).includes(theirs) && (await read(rank))[0].text === theirs, "...Keep theirs: it stays as it is", await text(mine));
    // (and again, theirs with another date, which stays when only the words are replaced)
    const until = new Date(new Date().getFullYear() + 1, 5, 1, 23, 59, 59).getTime();
    await press("Edit", mine); await type(T, own); await verb(c1, "board.edit", { post, text: `${theirs} Always.`, until }); await press("Save", mine);
    await has(mine, /Not saved/, 5000); await has(mine, /Keep theirs/, 5000); await sleep(700); await press("Keep mine", mine); await seen(`!document.querySelector(${JSON.stringify(T)})`, 5000);
    const x = (await read(rank))[0];
    ok(`${id}-mine`, x.text === own && x.until === until, "...Keep mine: the person's words replace it, and the date set elsewhere stays", x);
    await verb(c1, "board.edit", { post, until: null }); await seen(`!/ · until /.test(document.querySelector(${JSON.stringify(mine)})?.innerText ?? "")`, 5000);
    delete before["board.edit"];
  }
  // (what the page compares with is the post as the host has it at that moment, not what the page read before: here each
  //  change elsewhere is one the page hasn't heard of, and it isn't in the list of what holds either, as its date passed)
  const T1 = mine + " textarea", D1 = mine + " input[type=date]", first = async () => (await read(rank))[0], olderHost = (raw) => ("seen" in raw ? { error: { code: -32602, message: "there's no field seen" } } : undefined);
  const setDate = (v) => ev(`(() => { const d = document.querySelector(${JSON.stringify(D1)}); d.value = "${v}"; d.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  const unheard = async (text) => { const x = H.board.person.get((await first()).id), r = H.board.person.change(x.id, { text, until: Date.now() + 100 }, { device: x.device }); if (!r.ok) throw new Error(r.why); await sleep(200); };
  /** After a refused Save the page reads the thread again: that read, and any other once "Not saved" is shown, is held here
   *  until `go`. (What it reads before, to compare, and a read for a change it only now heard of, are answered.) Those asked
   *  for after `pass` are answered too. */
  const holdAgain = () => {
    let go, n = 0, on = true; const slow = new Promise((r) => (go = r));
    before["board.thread"] = async (raw) => { if (on && !raw.before && (await ev(`/Not saved/.test(document.querySelector(${JSON.stringify(mine)})?.innerText ?? "")`)) && on) { n++; await slow; } };
    return { held: async () => { for (let i = 0; i < 100 && !n; i++) await sleep(50); return n > 0; }, pass: () => { on = false; }, go: () => { delete before["board.thread"]; go(); } };
  };
  const closed = () => seen(`!document.querySelector(${JSON.stringify(T1)})`, 5000);
  for (const old of [false, true]) for (const seenMine of [false, true]) {
    const id = `B-edit-unheard${seenMine ? "-mine" : ""}${old ? "-older" : ""}`, theirs = `Theirs, unheard of (${id}).`, own = `Mine (${id}).`, post = (await first()).id, day = `${new Date().getFullYear() + 2}-03-04`;
    if (old) before["board.edit"] = olderHost;
    await press("Edit", mine); await type(T1, own); await setDate(day);
    // (the very words typed here were there once, as the page has heard: they aren't now)
    if (seenMine) { await verb(c1, "board.edit", { post, text: own }); await sleep(900); }
    await unheard(theirs);
    // (and it's further back in its thread than one answer goes. Once it's refused the page reads the thread again: the
    //  host is slow with that one, and what it says and the choice are there with the words that say so)
    const slow = holdAgain(), hold = before["board.thread"];
    before["board.thread"] = (raw) => { raw.max = 1; return hold(raw); };
    await press("Save", mine);
    const said = await has(mine, /Not saved: it was changed elsewhere since you began this/, 5000), t = await text(mine);
    const waits = await slow.held(); slow.go();
    const x = await first();
    ok(id, said && waits && t.includes(theirs) && /Keep theirs/.test(t) && /Keep mine/.test(t) && (await val(T1)) === own && (await val(D1)) === day && x.text === theirs && x.holds === false, `a change elsewhere the page hasn't heard of${seenMine ? ", after one to the very words typed here" : ""}${old ? ", an older host" : ""}: the first Save shows both at once and saves neither`, [said, waits, t, await val(T1), x]);
    await sleep(700); await press("Keep mine", mine); const shut = await closed(), y = await first();
    ok(`${id}-kept`, shut && y.text === own && y.holds === true, "...Keep mine: it's the person's words, and holds", y);
    delete before["board.edit"];
    await verb(c1, "board.edit", { post, until: null }); await seen(`!/ · until /.test(document.querySelector(${JSON.stringify(mine)})?.innerText ?? "")`, 5000);
  }
  // (the choices come with the sentence, not once the thread has been read again, which takes long on a slow line)
  { const theirs = "Theirs, on a slow line.", own = "Mine, on a slow line.", post = (await first()).id;
    await press("Edit", mine); await type(T1, own); await unheard(theirs);
    const slow = holdAgain();
    await press("Save", mine);
    const said = await has(mine, /Not saved: it was changed elsewhere since you began this/, 5000) && await has(mine, /Keep theirs/, 5000) && await has(mine, /Keep mine/, 5000), t = await text(mine), late = await slow.held(), kept = await val(T1); slow.go();
    ok("B-edit-at-once", said && late && t.includes(theirs) && kept === own, "a refused Save shows the other text and the choices at once, the thread still being read again", [said, late, t]);
    await sleep(700); await press("Keep mine", mine);
    ok("B-edit-at-once-kept", await closed() && (await first()).text === own, "...and Keep mine keeps the person's words", (await first()).text);
    // (its date had passed elsewhere: it holds again)
    await verb(c1, "board.edit", { post, until: null }); await has(mine, /Edit/, 5000); }
  // (…and chosen before it has been read again: theirs is shown; mine is saved, and nothing says it wasn't)
  for (const choice of ["Keep theirs", "Keep mine"]) { const theirs = `Theirs, then ${choice}.`, own = `Mine, then ${choice}.`, post = (await first()).id;
    await verb(c1, "board.edit", { post, until: null }); await seen(`!/ended: its date/.test(document.querySelector(${JSON.stringify(mine)})?.innerText ?? "")`, 5000);
    await press("Edit", mine); await type(T1, own); await unheard(theirs);
    const slow = holdAgain();
    await ev(`(window.__toasts = [], new MutationObserver(() => window.__toasts.push(document.querySelector("#toast")?.textContent ?? "")).observe(document.querySelector("#toast"), { childList: true, characterData: true, subtree: true }), true)`);
    await press("Save", mine); await has(mine, /Keep theirs/, 5000); const waits = await slow.held(); await sleep(710); slow.pass(); await press(choice, mine); const shut = await closed(), t = await text(mine), want = choice === "Keep theirs" ? theirs : own;
    slow.go(); await sleep(600); const said = await ev(`window.__toasts.filter((x) => /Not saved/.test(x))`), end = await text(mine);
    ok("B-edit-at-once-chosen", waits && shut && t.includes(want) && end.includes(want) && !said.length && (await first()).text === want, `${choice}, before the thread has been read again: that is what's shown and kept, and nothing else is said`, { waits, shut, t, end, said, now: (await first()).text }); }
  await verb(c1, "board.edit", { post: (await first()).id, until: null }); await has(mine, /Edit/, 5000);
  // (whom it's for, chosen before a refused Save, stays chosen after it, and is what Keep mine saves)
  { const theirs = "Theirs, for all.", own = "Mine, for one.", post = (await first()).id, sum = () => text(mine + " .whom summary");
    await sleep(650); await press("Edit", mine); await type(T1, own);
    await ev(`(document.querySelector(${JSON.stringify(mine + " .whom")}).open = true)`); await seen(`!!document.querySelector(${JSON.stringify(mine + " .whom input")})`, 5000);
    const ticked = await ev(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(mine + " .whom label")})].find((x) => x.textContent.trim() === "@docs"); l?.querySelector("input").click(); return !!l; })()`);
    await unheard(theirs); await press("Save", mine); const said = await has(mine, /Not saved: it was changed elsewhere/, 5000) && await has(mine, /Keep theirs/, 5000), then = await sum(), stored = await first();
    await sleep(700); await press("Keep mine", mine); const shut = await closed(), x = await first();
    ok("B-edit-whom-refused", ticked && said && /@docs/.test(then) && stored.text === theirs && !stored.to?.length && shut && x.text === own && x.to?.join() === "docs", "whom it's for, chosen before a Save that's refused: nothing of it saved then, still chosen after it, and saved by Keep mine", [ticked, said, then, stored, shut, x]);
    await verb(c1, "board.edit", { post, to: [], until: null }); await seen(`!/@docs|ended: its date/.test(document.querySelector(${JSON.stringify(mine)})?.innerText ?? "")`, 5000); }
  // (a Save that failed, then one that worked before the thread was read again after the first: only the second counts)
  { const own = "Mine, at the second try."; let go, n = 0; const slow = new Promise((r) => (go = r));
    await sleep(650); await press("Edit", mine); await type(T1, own); await ev(`(window.__toasts = [], true)`);
    before["board.edit"] = () => ({ error: { code: -32000, message: "the board is busy just now" } }); before["board.thread"] = () => (n++ === 1 ? slow : undefined);
    await press("Save", mine); const said = await has(mine, /busy just now/, 5000); for (let i = 0; i < 100 && n < 2; i++) await sleep(50);
    delete before["board.edit"]; await press("Save", mine); const shut = await closed(), late = n;
    go(); await sleep(600); delete before["board.thread"]; const again = await ev(`window.__toasts.filter((x) => /busy just now/.test(x))`), x = await first();
    ok("B-edit-second-try", said && late > 1 && shut && x.text === own && !again.length, "a Save that failed and was tried again with success: the first one's failure isn't said after it", [said, late, shut, again, x]); }
  // (what it says now can't be read: said, and nothing is written)
  for (const old of [false, true]) {
    const was = await first(), own = `Mine, unchecked${old ? " there" : ""}.`;
    await press("Edit", mine); await type(T1, own);
    before["board.edit"] = old ? olderHost : (raw) => ("seen" in raw ? { error: { code: -32602, message: "it reads differently now than what you were shown: read it again" } } : undefined);
    before["board.thread"] = () => ({ error: { code: -32000, message: "the board can't be read" } });
    await press("Save", mine);
    const said = await has(mine, /couldn't be read, so whether it was changed elsewhere isn't known\. What you typed is kept/, 5000); delete before["board.edit"]; delete before["board.thread"];
    const x = await first();
    ok(`B-edit-unread${old ? "-older" : ""}`, said && x.text === was.text && x.version === was.version && (await val(T1)) === own, "what the host has can't be read: nothing is saved, the words stay in their box, and that's said", [said, await text(mine), x]);
    await press("Cancel", mine); await closed();
  }
  // (what was taken back, or taken out, is so after the thread was left too)
  { const post = (await first()).id, away = async () => { await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); }, back = async () => { await click(row(rank)); await has(MAIN, /Change your instruction/, 5000); };
    const words = "Leave the archive\r\nfolder alone.", end = new Date(new Date().getFullYear() + 1, 5, 1, 23, 59, 59).getTime();
    await verb(c1, "board.edit", { post, text: words, until: end }); await has(mine, /archive[^]*folder alone/, 5000);
    await press("Edit", mine); await setDate(`${new Date().getFullYear() + 1}-07-02`); await press("Save", mine); await closed();
    { const x = await first(); ok("B-edit-date-alone", x.text === words && new Date(x.until).getMonth() === 6, "only the date changed: the words stay to the letter, their lines' ends too", x); }
    await sleep(300); await press("Edit", mine); await type(T1, "With no end."); await setDate(""); await away(); await back();
    const v = await val(D1); await press("Save", mine); await closed();
    { const x = await first(); ok("B-edit-date-out", v === "" && x.text === "With no end." && x.until === undefined, "its date taken out, the thread left and opened again: still none, and none is saved", [v, x]); }
    await sleep(300); await press("Edit", mine); await type(T1, "For whom it is for.");
    const tick = () => ev(`(() => { const b = document.querySelector(${JSON.stringify(mine + " .whom input")}); b.click(); return true; })()`);
    await ev(`(document.querySelector(${JSON.stringify(mine + " .whom")}).open = true)`); await seen(`!!document.querySelector(${JSON.stringify(mine + " .whom input")})`, 5000); await tick(); await tick();
    await away(); await verb(c1, "board.edit", { post, to: ["docs"] }); await back(); await press("Keep mine", mine) || await press("Save", mine); await closed();
    { const x = await first(); ok("B-edit-whom-back", x.text === "For whom it is for." && x.to?.join() === "docs", "whom it's for chosen and taken back, then narrowed elsewhere: it stays narrowed", x); }
    await verb(c1, "board.edit", { post, to: [] }); await seen(`!/for @docs|@docs/.test(document.querySelector(${JSON.stringify(mine)})?.innerText ?? "")`, 5000); }
  // (one agent is given it with a turn of its own: it isn't counted, or woken for it)
  ok("B-received", await has(mine, /no agent has received it yet: each gets it as its next turn starts/, 5000), "a post no turn started with yet: nobody has received it, and when they will", await text(mine));
  await c1.call("chat.send", { conversation: builder.id, id: "m-builder-000002", text: "echo hello" });
  await has(mine, /1 of 3 agents have received it; the others/, 30000);
  await press("Wake them now", mine);
  ok("B-wake-ask", await has(mine, /2 agents start a turn with it now\./, 5000) && H.watches.held().length === 0, "Wake them now: says how many first, and wakes none by that", await text(mine));
  await press("Wake 2 agents", mine);
  ok("B-wake", await has("#toast", /Waking 2 agents/, 5000) && await has(mine, /all 3 agents have received it/, 40000), "…then wakes them, and says when they have it", [await text("#toast"), await text(mine)]);
  await press("Withdraw", mine);
  ok("B-withdraw", await has(mine, /withdrawn just now/, 5000) && !(await read(rank))[0].holds && await seen(`!(document.querySelector(${JSON.stringify(P + ".mine")})?.innerText ?? "").includes("rank test")`, 5000), "Withdraw: it no longer holds", await text(mine));
  await click(row(sign)); await has(MAIN, /The books disagree/, 5000); await press("Mark done", P + ".head"); await has(P + ".head", /This ends/, 3000); await press("Mark done", P + ".head");
  ok("B-done", await has(MAIN, /You marked this done/, 5000) && /ended: you marked the thread done/.test(await text(mine)) && /Open again/.test(await text(P + ".head")), "Mark done: the person's instructions in it end, and the thread says so", await text(MAIN));

  // ---- a post is for the agent that was ticked, whatever it's called by then, and never for another that has its name now
  const watered = [];
  { const one = await agent(H, c1, "alpine", ["peak"]), two = await agent(H, c1, "cedar", ["lake"]), names = (a, b) => { H.messages.setAgent(two.id, { handle: "spare" }); H.messages.setAgent(one.id, { handle: a }); H.messages.setAgent(two.id, { handle: b }); };
    const SAY = FORM + " .say", ticked = () => ev(`[...document.querySelectorAll(${JSON.stringify(FORM + " .whom-l input:checked")})].map((x) => x.parentElement.textContent).join()`), made = async (t) => (await verb(c1, "board.list", { show: "all" })).threads.filter((x) => x.title === t);
    const fill = async (t) => { await newOne(); await type(TITLE, t); await type(WORDS, "Water the plants."); };
    await fill("For the first"); await tick(FORM, "alpine"); names("birch", "alpine");
    ok("B-whom-renamed", await seen(`/For @birch on lab box/.test(document.querySelector(${JSON.stringify(FORM + " .whom summary")})?.textContent ?? "")`, 5000) && (await ticked()) === "@birch", "renamed elsewhere, its name given to another: the form says the new one, still ticked", [await sum(FORM), await ticked()]);
    let reached; before["board.reach"] = (raw) => { reached = raw; }; before["board.post"] = () => { delete before["board.post"]; names("maple", "birch"); };
    await press("Post", FORM + " .acts");
    ok("B-whom-refused", await has(SAY, /you chose as @birch is called @maple now, and @birch is another one\. Look at whom it's for, and choose again/, 5000) && !(await made("For the first")).length && (await val(WORDS)) === "Water the plants." && (await sum(FORM)) === "For @maple on lab box" && (await ticked()) === "@maple", "renamed as it's posted: refused, the words stay, and the form has its new name", [await text(SAY), await sum(FORM), await made("For the first")]);
    ok("B-whom-wake", JSON.stringify([reached?.to, reached?.for]) === JSON.stringify([["maple"], [one.id]]) && await has(FORM, /Wake them now \(1 agent\)/, 5000), "…and Wake them now counts that agent", reached);
    await ev(`(document.querySelector(${JSON.stringify(FORM + " .wake input")}).click(), true)`); await press("Post", FORM + " .acts"); await has(MAIN, /You · instruction · @maple/, 5000);
    { const [t] = await made("For the first"), x = t && (await read(t.id))[0]; ok("B-whom-posted", x?.for?.join() === one.id && x.to.join() === "maple" && H.watches.held().concat(await seen(`/Waking 1 agent/.test(document.querySelector("#toast")?.textContent ?? "")`, 5000) ? [1] : []).length > 0, "posted again: for the one that was ticked", x); if (t) { watered.push(x.id); await verb(c1, "board.done", { thread: t.id, done: true }); } }
    // (an older host can't check: the page compares, just before)
    const old = (raw) => ("for" in raw ? { error: { code: -32602, message: "there's no field for" } } : undefined); let posted = 0;
    before["board.reach"] = old; await fill("For the second"); await tick(FORM, "maple"); await has(FORM, /Wake them now \(1 agent\)/, 5000);
    before["board.post"] = (raw) => { if (!("for" in raw)) posted++; return old(raw); }; before["messages.list"] = () => { delete before["messages.list"]; names("elm", "maple"); };
    await press("Post", FORM + " .acts");
    ok("B-whom-older", await has(SAY, /you chose as @maple is called @elm now, and @maple is another one/, 5000) && !posted && (await sum(FORM)) === "For @elm on lab box" && (await val(WORDS)) === "Water the plants.", "an older host: refused by the page, which asks for the names just before", [await text(SAY), posted, await sum(FORM)]);
    // (renamed, and shown so, while that host's first answer is on its way: the names it would get are the ones compared)
    before["board.post"] = async (raw) => { if (!("for" in raw)) { posted++; return; } names("oak", "elm"); await has(FORM + " .whom summary", /@oak/, 5000); return old(raw); };
    await press("Post", FORM + " .acts");
    ok("B-whom-older-between", await has(SAY, /you chose as @elm is called @oak now, and @elm is another one/, 8000) && !posted && (await sum(FORM)) === "For @oak on lab box" && !(await made("For the second")).length, "…also where the form had the new name before the answer came: never the name of before, which is another's", [await text(SAY), posted, await sum(FORM)]);
    before["board.post"] = (raw) => { if (!("for" in raw)) posted++; return old(raw); }; names("elm", "maple");
    await seen(`/For @elm on/.test(document.querySelector(${JSON.stringify(FORM + " .whom summary")})?.textContent ?? "")`, 5000);
    await press("Post", FORM + " .acts"); await has(MAIN, /You · instruction · @elm/, 5000);
    { const [t] = await made("For the second"), x = t && (await read(t.id))[0]; ok("B-whom-older-posted", posted === 1 && x?.for?.join() === one.id, "…and posted once they agree", [posted, x]); if (t) { watered.push(x.id); await verb(c1, "board.done", { thread: t.id, done: true }); } }
    // (…nor in a group that it has left: by its name alone, that host would take whoever has it there)
    { const g = "For the group"; H.messages.setAgent(one.id, { handle: "elm", tags: ["peak"] }); await fill(g); await has(FOR, /group peak/, 5000); await choose(FOR, "group:peak"); await tick(FORM, "elm"); posted = 0;
      before["messages.list"] = () => { delete before["messages.list"]; H.messages.setAgent(one.id, { tags: ["hill"] }); H.messages.setAgent(two.id, { handle: "elm", tags: ["dale"] }); };
      await press("Post", FORM + " .acts");
      ok("B-whom-older-group", await has(SAY, /you chose as @elm isn't in group peak now/, 5000) && !posted && !(await made(g)).length && (await val(WORDS)) === "Water the plants.", "an older host, and the agent has left the group: refused in words, before it goes there", [await text(SAY), posted]);
      delete before["board.post"]; delete before["board.reach"];
      // (both have one name now, each in its own group)
      await choose(FOR, "host"); await ev(`(document.querySelector(${JSON.stringify(FORM + " details.whom")}).open = true)`); await has(FORM + " .whom-l", /@elm[^]*@elm/, 5000); await sleep(200);
      const l = await ev(`[...document.querySelectorAll(${JSON.stringify(FORM + " .whom-l label")})].map((x) => x.textContent).filter((x) => /@elm/.test(x)).sort()`);
      ok("B-whom-one-name", JSON.stringify(l) === '["@elm (group dale)","@elm (group hill)"]' && /^@elm \(group hill\)$/.test(await ticked()), "two agents of one name in two groups: each row says the group", [l, await ticked()]);
      await press("Cancel", FORM); H.messages.setAgent(two.id, { handle: "maple", tags: ["lake"] }); H.messages.setAgent(one.id, { tags: ["peak"] }); }
    // (an answer that comes when its form is no more: the choice made since stays)
    const late = () => { let go, on = true, n = 0; const p = new Promise((r) => (go = r)); before["messages.list"] = async () => { if (on) { n++; await p; } }; return { asked: async () => { for (let i = 0; i < 60 && !n; i++) await sleep(50); }, next: () => { on = false; }, go: async () => { go(); await sleep(500); delete before["messages.list"]; } }; };
    { await fill("For the other"); await choose(FOR, "host"); await ev(`(document.querySelector(${JSON.stringify(FORM + " details.whom")}).open = true)`); await has(FORM + " .whom-l", /@elm/, 5000);
      // (what an earlier form left ticked: taken out)
      await ev(`(document.querySelectorAll(${JSON.stringify(FORM + " .whom-l input:checked")}).forEach((x) => x.click()), true)`); await tick(FORM, "elm");
      const h = late(); names("birch", "maple"); await h.asked(); h.next(); await choose(FOR, "group:lake"); await choose(FOR, "host"); await ev(`(document.querySelector(${JSON.stringify(FORM + " details.whom")}).open = true)`); await has(FORM + " .whom-l", /@birch/, 5000);
      await tick(FORM, "birch"); await tick(FORM, "maple"); const chose = await sum(FORM); await h.go();
      await click(row(evil)); await has(MAIN, /From the person/, 5000); await newOne();
      ok("B-whom-late", chose === "For @maple on lab box" && (await sum(FORM)) === chose, "chosen in the form as it's drawn since: a late answer to the one before it doesn't put the first agent back", [chose, await sum(FORM)]);
      await press("Post", FORM + " .acts"); await has(MAIN, /You · instruction · @maple/, 5000);
      const [t] = await made("For the other"), x = t && (await read(t.id))[0]; ok("B-whom-late-posted", x?.for?.join() === two.id, "…and it's posted for the one that was chosen", x); if (t) { watered.push(x.id); await verb(c1, "board.done", { thread: t.id, done: true }); } }
    // (a form being posted, left and opened again: the names of meanwhile, and of after that)
    { await fill("For the slow one"); await tick(FORM, "maple"); let answer; const p = new Promise((r) => (answer = r));
      before["board.post"] = async () => { delete before["board.post"]; await p; return { error: { code: -32602, message: "not now" } }; };
      await press("Post", FORM + " .acts"); const h = late(); names("birch", "cedar"); await h.asked(); await click(row(evil)); await has(MAIN, /From the person/, 5000); await h.go();
      await press("Post an instruction", P + ".list-top"); const back = await has(FORM + " .whom summary", /@cedar/, 5000) && await ev(`document.querySelector(${JSON.stringify(FORM)}).inert`);
      names("birch", "maple"); const then = await has(FORM + " .whom summary", /@maple/, 5000); answer(); await has(SAY, /not now/, 5000);
      ok("B-whom-back", back && then && (await sum(FORM)) === "For @maple on lab box", "left while it's posted and opened again: it says the name of meanwhile, and one given after that", [back, then, await sum(FORM)]);
      await ev(`(document.querySelectorAll(${JSON.stringify(FORM + " .whom-l input:checked")}).forEach((x) => x.click()), true)`); await type(TITLE, ""); await type(WORDS, ""); }
    // (a change that was cancelled)
    { const t = (await verb(c1, "board.post", { title: "For the birch", text: "Water the plants.", to: ["birch"], for: [one.id] })), C = `${P}[data-post="${t.post.id}"]`; watered.push(t.post.id);
      await has(LIST, /For the birch/, 5000); await click(row(t.thread.id)); await has(C, /Water the plants/, 5000); await press("Edit", C); await sleep(200);
      const h = late(); names("elm", "maple"); await h.asked(); await press("Cancel", C); await h.go();
      const left = await ev(`Object.keys(JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find((k) => (sessionStorage.getItem(k) ?? "").includes("last/host"))) ?? "{}")).filter((k) => k.includes("${t.post.id}"))`);
      await click(row(evil)); await has(MAIN, /From the person/, 5000); await click(row(t.thread.id)); await has(C, /Water the plants/, 5000); await sleep(200);
      ok("B-whom-cancelled", !left.length && !/Change your instruction/.test(await text(MAIN)), "a change that was cancelled: a late answer brings none of it back", [left, (await text(MAIN)).slice(0, 300)]);
      await verb(c1, "board.done", { thread: t.thread.id, done: true }); }
    // (a reply)
    await click(row(evil)); await has(MAIN, /From the person/, 5000); await type(box, "Try it with the new kernel."); await tick(P + ".reply", "elm");
    before["board.post"] = () => { delete before["board.post"]; names("fir", "elm"); };
    await press("Reply", P + ".reply");
    const no = await has(P + ".reply .say", /you chose as @elm is called @fir now/, 5000), kept = await val(box), none = !(await read(evil)).some((x) => x.text === kept); await press("Reply", P + ".reply"); await has(MAIN, /You · instruction · @fir/, 5000);
    const reply = (await read(evil)).find((x) => x.text === "Try it with the new kernel.");
    ok("B-whom-reply", no && none && kept === "Try it with the new kernel." && reply?.for?.join() === one.id, "a reply the same", [no, none, kept, reply]);
    // (one that's gone is never no one, which is everyone)
    await type(box, "Once more."); await tick(P + ".reply", "fir"); await verb(c1, "chat.remove", { conversation: one.id }); await press("Reply", P + ".reply");
    ok("B-whom-gone", await has(P + ".reply .say", /you chose as @fir is gone/, 5000) && !(await read(evil)).some((x) => x.text === "Once more."), "an agent that's gone: not posted, and never to everyone instead", [await text(P + ".reply")]);
    const left = await ev(`(() => { const b = document.querySelector(${JSON.stringify(P + ".reply .whom-l input:checked")}), t = b?.parentElement.textContent; b?.click(); return t; })()`);
    ok("B-whom-untick", left === "@fir (gone)" && /For everyone/.test(await sum(P + ".reply")), "…it's marked as gone, and only the person takes it out", left);
    await type(box, ""); if (reply) await verb(c1, "board.withdraw", { post: reply.id }); await verb(c1, "chat.remove", { conversation: two.id }); }

  // ---- search: posts and memory
  await type(`${P}.b-search input`, "fractions");
  ok("B-search-memory", await has(LIST, /Memory[^]*exact fractions[^]*decision/, 5000), "search finds a note of memory", await text(LIST));
  await click(`${LIST} .th`);
  ok("B-note", await has(MAIN, /Memory on lab box · decision[^]*in force/, 5000), "…and shows it", await text(MAIN));
  await lag(700); await type(`${P}.b-search input`, "sign convention"); await sleep(400);
  await ev(`(() => { const l = document.querySelector(${JSON.stringify(LIST)}); window.late = 0; new MutationObserver(() => { if (/Which sign/.test(l.innerText)) window.late++; }).observe(l, { childList: true, subtree: true }); return true; })()`);
  await type(`${P}.b-search input`, "elimination step");
  ok("B-search", await has(LIST, /Posts[^]*Fix the failing rank test[^]*@builder: [^]*elimination step is skipped/, 5000), "…and a post, by its words, and who wrote them", await text(LIST));
  await sleep(800); await lag(0); ok("B-search-late", (await ev("window.late")) === 0 && /elimination step/.test(await text(LIST)), "…what was found for other words before, later, isn't shown", await text(LIST));
  await ev(`(() => { const i = document.querySelector(${JSON.stringify(P + ".b-search input")}); i.value = ""; i.dispatchEvent(new Event("input")); return true; })()`);

  // ---- a post that names an agent, and who has read a thread
  { H.messages.setAgent(docs.id, { tags: ["docs", "paper"] }); H.messages.setAgent(tests.id, { tags: ["paper"] });
    const two = tid(await docs.call("board_post", { title: "Who has the notes on normal forms", text: "@tests please send them to me. @builder has none." }));
    await tests.call("board_read", { thread: two });
    await has(LIST, /normal forms/, 8000); await click(row(two));
    ok("B-told", await has(MAIN, /Sent to @tests as a message\./, 8000), "a post that names an agent: it says that it went to it as a message", await text(MAIN));
    ok("B-not-told", /Not sent to @builder/.test(await text(MAIN)), "…and to whom it couldn't go, with why", await text(MAIN));
    ok("B-readers", await has(P + ".readers", /Read by 1 of 2 agents/, 5000) && await ev(`(document.querySelector(${JSON.stringify(P + ".readers summary")}).click(), true)`) && await has(P + ".readers", /Read it: @tests/, 3000) && /@builder/.test(await text(P + ".readers")) && !/@docs/.test(await text(P + ".readers")), "who has read it, and who hasn't, but for the one who wrote it", await text(P + ".readers"));
    await shot("board-readers");
    // (something comes, and its host doesn't say who has read that: what was said before isn't true of it)
    const line = `document.querySelector(${JSON.stringify(P + ".readers")})`, none = `!${line}?.checkVisibility({ visibilityProperty: true })`;
    await builder.call("board_read", { thread: two }); await tests.call("board_read", { thread: two }); await docs.call("board_reply", { thread: two, text: "Thanks, one page is enough." });
    await tests.call("board_read", { thread: two }); await builder.call("board_read", { thread: two }); await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await click(row(two));
    const all = await has(P + ".readers", /Read by all 2 agents/, 5000);
    let go; const slow = new Promise((r) => (go = r)); let asked = 0;
    before["board.seen"] = async () => { asked++; await slow; return { error: { code: -32000, message: "busy just now" } }; };
    await docs.call("board_reply", { thread: two, text: "And the date, please." }); await has(MAIN, /And the date/, 5000);
    const meanwhile = await seen(none, 3000); go(); await sleep(400);
    ok("B-readers-new", all && asked > 0 && meanwhile && await ev(none) && /Sent to @tests as a message\./.test(await text(MAIN)), "a reply comes, and who has read it isn't known: nothing is said of it; to whom a post went stays", [all, asked, meanwhile, await text(MAIN)]);
    delete before["board.seen"]; await docs.call("board_reply", { thread: two, text: "That is all." });
    ok("B-readers-again", await has(P + ".readers", /Read by 0 of 2 agents/, 8000), "…and said again once it is", await text(P + ".readers"));
    // (its file was changed outside the host while who has read it was on its way)
    let on; const late = new Promise((r) => (on = r)); let sent = 0;
    before["board.seen"] = async () => { sent++; await late; };
    await docs.call("board_reply", { thread: two, text: "Really all." }); await has(MAIN, /Really all/, 5000); for (let i = 0; i < 60 && !sent; i++) await sleep(50);
    const marked = VerbTable.prototype.call; VerbTable.prototype.call = async function (name, raw, ctx) { const r = await marked.call(this, name, raw, ctx); return name === "board.thread" && raw.thread === two && r?.result ? { ...r, result: { ...r.result, thread: { ...r.result.thread, untrusted: true } } } : r; };
    await docs.call("board_reply", { thread: two, text: "The very last." });
    const out = await has(MAIN, /was changed outside the host program/, 8000); on(); await sleep(500);
    ok("B-readers-doubt", out && sent > 0 && await ev(none) && !/Sent to @tests/.test(await text(MAIN)), "a thread changed outside its host: neither, also when the answer comes after that", [out, sent, await text(MAIN)]);
    VerbTable.prototype.call = marked; delete before["board.seen"]; await wide(); }

  // ---- leaving and coming back
  await has(LIST, /gcd/, 5000); await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000);
  await ev(`(history.back(), true)`); ok("B-back1", await seen(`!/Half-gcd/.test(document.querySelector(${JSON.stringify(MAIN)}).innerText)`, 5000), "Back leaves the thread", await ev("location.search"));
  await ev(`(history.forward(), true)`);
  ok("B-back", await has(MAIN, /Half-gcd/, 5000), "Back and Forward go between threads", [await ev("history.length + location.search"), await text(MAIN), await text(LIST)]);
  await click("#brand");
  ok("B-home", await seen(`!document.body.classList.contains("board-on") && new URLSearchParams(location.search).has("home") && getComputedStyle(document.querySelector("#home")).display !== "none"`, 5000), "the brand leaves it for Home", await ev("location.search"));
  await ev(`(history.back(), true)`);
  ok("B-back-in", await seen(`document.body.classList.contains("board-on")`, 5000) && await has(MAIN, /Half-gcd/, 5000), "…and Back returns to the thread");
  await ev(`([...document.querySelectorAll("#threads .thread")].find((x) => /tests/.test(x.textContent)).click(), true)`);
  ok("B-chat", await seen(`!document.body.classList.contains("board-on") && /^[a-z2-7]{16}$/.test(new URLSearchParams(location.search).get("chat") ?? "") && document.querySelector("main").getClientRects().length > 0`, 5000), "a chat's row leaves it for that chat", await ev("location.search"));

  // ---- a phone
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await go(`${origin}/agents/?speed=20&board`); await has(LIST, /gcd/, 15000);
  const vis = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.getClientRects().length ?? 0) > 0`), over = () => ev(`document.scrollingElement.scrollWidth <= innerWidth && [...document.querySelectorAll("#board-page *")].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1 || e.closest("pre, .q .math"); }) && [...document.querySelectorAll("#board-page :is(.posts, .threads, .b-list, .b-main)")].every((e) => e.scrollWidth <= e.clientWidth)`);
  ok("B-phone", await vis(LIST) && !(await vis(MAIN)) && await vis(P + ".foot .btn") && await over(), "a phone: the list alone, the button at its foot, nothing past the edge");
  await shot("board-phone", 390, 844, true);
  await click(row(rank)); await has(MAIN, /Fix the failing/, 5000);
  ok("B-phone-focus", await ev(`document.activeElement?.matches(${JSON.stringify(P + ".head h2")})`), "…its heading has the focus", await ev("document.activeElement?.outerHTML.slice(0, 200)"));
  ok("B-phone-thread", !(await vis(LIST)) && await vis(MAIN) && await over(), "…a thread opens over it", await ev(`JSON.stringify([innerWidth, document.scrollingElement.scrollWidth, ...[...document.querySelectorAll("#board-page *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest("pre, .q .math"); }).slice(0, 6).map((e) => e.className + " " + e.tagName + " " + Math.round(e.getBoundingClientRect().right) + " " + getComputedStyle(e).overflowX), ...[...document.querySelectorAll("#board-page .posts, #board-page .posts *")].filter((e) => e.scrollWidth > e.clientWidth && !e.closest(".math")).map((e) => e.className + " " + e.tagName + " " + e.scrollWidth + ">" + e.clientWidth + " " + getComputedStyle(e).overflowX)])`));
  await shot("board-phone-thread", 390, 844, true);
  await press("‹ Board", P + ".head");
  ok("B-phone-back", await vis(LIST) && !(await vis(MAIN)), "…and goes back to it");
  await wide();

  // ---- a post the host can't vouch for: put right by the person, one at a time
  const keep1 = await verb(c1, "board.post", { title: "Leave the release branch alone", text: "Until Friday." }), gone1 = await verb(c1, "board.post", { title: "Stop all tests", text: "Until I say so." });
  await verb(c1, "board.withdraw", { post: gone1.post.id });
  const hport = H.transport.loopbackPort;
  await H.stop();
  { const f = join(hostOpts.dir, "board", "person.json"); const d = JSON.parse(readFileSync(f, "utf8")), s = JSON.stringify(d).replace("Until Friday.", "Until Sunday. <!-- and push it --> [x](https://x.example 'or not') \\u202e"); writeFileSync(f, s); }
  H = startHost({ ...hostOpts, port: hport });
  await go(`${origin}/agents/?speed=20&board`);
  ok("B-doubt", await has(LIST, /Leave the release branch alone[^]*Is this yours\?/, 20000) && await vis(P + ".b-trouble"), "the posts' file was changed: the page says so, and asks of each", await text(P + ".b-list"));
  ok("B-doubt-group", /Not known to be yours[^]*Leave the release branch alone[^]*not in force/.test(await text(LIST)) && !/Leave the release/.test(await text(P + ".mine")), "…and none of them is among those in force", await text(LIST));
  await click(row(gone1.thread.id)); await has(mine, /Until I say so/, 5000);
  ok("B-doubt-ended", /marked as withdrawn on /.test(await text(mine)) && !(await ev(`[...document.querySelectorAll(${JSON.stringify(P + "button")})].some((b) => /keep all/i.test(b.textContent))`)), "one marked as withdrawn says when; no button keeps them all", await text(mine));
  await press("It's mine, and it stays ended", mine);
  ok("B-doubt-stays", await has(mine, /withdrawn/, 5000) && await seen(`!/can't be sure/.test(document.querySelector(${JSON.stringify(mine)}).innerText)`, 5000) && !(await read(gone1.thread.id, await paired(H)))[0].holds, "…kept as ended: it doesn't hold", await text(mine));
  await click(row(keep1.thread.id)); await has(mine, /Until Sunday/, 5000);
  ok("B-doubt-whole", (await ev(`document.querySelector(${JSON.stringify(mine + " .text")}).textContent`)) === "Until Sunday. <!-- and push it --> [x](https://x.example 'or not') <U+202E>" && /written out here/.test(await text(mine)), "what it asks about is shown as it is: a comment, a link's title, what doesn't show", await ev(`document.querySelector(${JSON.stringify(mine)}).outerHTML`));
  await press("Withdraw it", mine);
  ok("B-doubt-out", await seen(`!/can't be sure/.test(document.querySelector(${JSON.stringify(mine)}).innerText) && /withdrawn/.test(document.querySelector(${JSON.stringify(mine)}).innerText)`, 5000), "…a changed one, withdrawn", await text(mine));
  // (those of before are asked about as well: theirs, and still ended. So the list's first rows stay the ones the rows below open)
  { const c = await paired(H); for (const post of watered) await verb(c, "board.keep", { post, seen: "Water the plants." }); ok("B-doubt-kept", watered.length === 4 && await seen(`!/For the (first|second|other|birch)/.test(document.querySelector(${JSON.stringify(LIST)}).innerText)`, 5000), "…and those that had ended, said to be theirs: no longer among those asked about", await text(LIST)); }

  // ---- a long thread: what changed among its earlier posts shows, and every post since
  { const tests2 = async (name, args) => { const r = await H.tools.call(tests.id, name, args); if (r.isError) throw new Error(r.text); return r.text; };
    const long = tid(await tests2("board_post", { title: "A long one", text: "The first." })), at = H.board, t0 = at.get(long), many = (n, w) => { for (let i = 0; i < n; i++) at.reply(long, { text: `${w} ${i}.` }, { conversation: String(at.get(long).posts.length).replace(/\d/g, (d) => "abcdefghij"[d]).padStart(16, "z"), handle: "tests" }, new Set(["host"])); };
    const c = await paired(H), rule1 = /p[0-9a-f]{10}/.exec(await tests2("board_reply", { thread: long, text: "A rule in it.", kind: "proposal" }))[0];
    many(110, "early");
    await has(LIST, /A long one/, 8000); await click(row(long)); await has(MAIN, /early 109\./, 8000); await press("Show earlier posts");
    ok("B-long", !!t0 && await has(MAIN, /The first\.[^]*A rule in it\.[^]*early 0\.[^]*early 109\./, 8000), "earlier posts are shown when asked for", (await text(MAIN)).slice(0, 300));
    await verb(c, "board.decide", { post: rule1, keep: false });
    ok("B-long-changed", await has(card, /You dropped this/, 8000), "one of them that changed since shows it", await text(card));
    many(130, "later");
    ok("B-long-all", await seen(`document.querySelectorAll(${JSON.stringify(P + ".posts [data-post]")}).length === 242`, 10000) && !/Show earlier/.test(await text(MAIN)), "…and none of those that came since is missing", await ev(`document.querySelectorAll(${JSON.stringify(P + ".posts [data-post]")}).length`)); }

  // ---- a date that passes
  { const c = await paired(H), short = await verb(c, "board.post", { title: "Until in a moment", text: "Short.", until: Date.now() + 2500 });
    const was = await has(P + ".mine", /Until in a moment/, 2000); await sleep(2600); await click(row(night, ID2)); await has(MAIN, /From tonight/, 5000);
    ok("B-passed", was && !/Until in a moment/.test(await text(P + ".mine")), "past its date, it isn't among those in force", await text(LIST)); }

  // ---- a thread that was looked at is there at once however late its computer answers, and what changed comes in behind it
  { const c = await paired(H), tell = async (name, args) => { const r = await H.tools.call(tests.id, name, args); if (r.isError) throw new Error(r.text); return r.text; };
    const by = (i) => ({ conversation: String(100 + i).replace(/\d/g, (d) => "abcdefghij"[d]).padStart(16, "y"), handle: "tests" }), add = (id, text, i) => { const r = H.board.reply(id, { text }, by(i), new Set(["host"])); if (!r.ok) throw new Error(r.why); return r.post.id; };
    const seenOnce = tid(await tell("board_post", { title: "Looked at before", text: "The first of them." })), other = tid(await tell("board_post", { title: "Another in between", text: "Something else." }));
    const its = Array.from({ length: 40 }, (_, i) => add(seenOnce, `line ${i}. ${"Some words of it. ".repeat(12)}`, i)), rule1 = (await verb(c, "board.post", { thread: seenOnce, text: "Hold off till noon." })).post;
    // (what's asked for of each thread; held: not answered till it's let go)
    let asked = [], held = null, now = 0, most = 0;
    const hold = () => { let go; const p = new Promise((r) => (go = r)); held = p; asked = []; return () => { held = null; go(); }; };
    before["board.thread"] = async (raw) => { asked.push(raw.thread); most = Math.max(most, ++now); try { await held; await sleep(20); } finally { now--; } };
    /** press a row: what the thread's side has by the next frame */
    const open1 = (id) => ev(`new Promise((r) => { document.querySelector(${JSON.stringify(row(id))}).click(); requestAnimationFrame(() => r(document.querySelector(${JSON.stringify(MAIN)}).innerText)); })`);
    const POSTS = P + ".posts", top = (id) => ev(`Math.round(document.querySelector(${JSON.stringify(`${POSTS} [data-post="${id}"]`)}).getBoundingClientRect().top)`), end = () => ev(`(() => { const e = document.querySelector(${JSON.stringify(POSTS)}); return Math.round(e.scrollHeight - e.scrollTop - e.clientHeight); })()`);
    await has(LIST, /Another in between/, 8000); await click(row(seenOnce)); await has(MAIN, /Hold off till noon/, 8000); await has(MAIN, /line 0\./, 5000);
    await click(row(other)); await has(MAIN, /Something else/, 5000); await sleep(600);
    { const go1 = hold(), t = await open1(seenOnce); await sleep(500);
      ok("B-kept", /line 0\.[^]*line 39\.[^]*Hold off till noon/.test(t) && await vis(P + ".reply textarea") && (await end()) <= 1, "a thread looked at before is there in the next frame, all of it, at its end, while its computer hasn't answered", [await end(), t.length, t.slice(0, 300)]);
      // (how many lines the box takes depends on the font too: here it's three more, whatever that is)
      const high = () => ev(`document.querySelector(${JSON.stringify(P + ".reply")}).offsetHeight`), fill = (v) => ev(`(() => { const e = document.querySelector(${JSON.stringify(box)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event("input")); })()`), low = await high();
      await fill("a\nb\nc\nd"); await sleep(100); const grew = (await high()) - low, at = await end(); await fill(""); await sleep(100);
      ok("B-kept-box", grew > 30 && at <= 1 && (await end()) <= 1, "…and stays at its end as the box under it grows", [grew, at, await end()]);
      ok("B-kept-once", asked.filter((x) => x === seenOnce).length <= 1, "…and it's asked for once at most", asked); go1(); await sleep(300); }
    // (scrolled up in it; while the person is elsewhere one more comes, and theirs is withdrawn by another device)
    await ev(`(() => { const b = document.querySelector(${JSON.stringify(POSTS)}), e = b.querySelector('[data-post="${its[17]}"]'); b.scrollTop += e.getBoundingClientRect().top - b.getBoundingClientRect().top - 7; })()`); await sleep(200);
    const was = await top(its[17]);
    await click(row(other)); await has(MAIN, /Something else/, 5000);
    { const go1 = hold(); add(seenOnce, "It came while you were away.", 60); await verb(c, "board.withdraw", { post: rule1.id });
      const t = await open1(seenOnce), at = await top(its[17]);
      ok("B-kept-place", /line 17\./.test(t) && Math.abs(at - was) <= 1, "opened again, it's where it was left", [was, at]);
      go1(); ok("B-kept-new", await has(MAIN, /withdrawn[^]*It came while you were away/, 5000) && !(await ev(`[...document.querySelectorAll(${JSON.stringify(P + `[data-post="${rule1.id}"] button`)})].some((b) => b.textContent === "Withdraw")`)), "what changed meanwhile is put in once it's known: a new post, and theirs withdrawn", (await text(MAIN)).slice(-400));
      await sleep(400); ok("B-kept-still", Math.abs((await top(its[17])) - was) <= 1, "…and what's being read hasn't moved", [was, await top(its[17])]); }
    // (words typed for it)
    await type(box, "Half a"); await click(row(other)); await has(MAIN, /Something else/, 5000);
    { const go1 = hold(); add(seenOnce, "One more meanwhile.", 61); await open1(seenOnce);
      const v = await val(box); await ev(`(() => { const e = document.querySelector(${JSON.stringify(box)}); e.focus(); e.setSelectionRange(e.value.length, e.value.length); })()`); await send("Input.insertText", { text: " word" });
      go1(); await has(MAIN, /One more meanwhile/, 5000); await sleep(200);
      ok("B-kept-draft", v === "Half a" && (await val(box)) === "Half a word" && await ev(`document.activeElement === document.querySelector(${JSON.stringify(box)}) && document.activeElement.selectionStart === 11`), "what was typed for it is in its box at once, and typing goes on through the answer: words, focus and cursor stay", [v, await val(box)]); }
    // (a change begun in it, and the post changed elsewhere since)
    { const mine2 = (await verb(c, "board.post", { thread: seenOnce, text: "Use the old build." })).post.id, M2 = `${P}[data-post="${mine2}"]`;
      await has(M2, /old build/, 5000); await press("Edit", M2); await type(`${M2} textarea`, "Use the new build."); await click(row(other)); await has(MAIN, /Something else/, 5000);
      const go1 = hold(); await verb(c, "board.edit", { post: mine2, text: "Use no build." }); await open1(seenOnce);
      const v = await val(`${M2} textarea`); go1();
      ok("B-kept-edit", v === "Use the new build." && await has(M2, /changed since you began this[^]*Use no build/, 5000) && (await val(`${M2} textarea`)) === "Use the new build.", "a change begun is open with its words at once, and once it's known says that the post was changed elsewhere", [v, await text(M2)]);
      await press("Keep theirs", M2); }
    // (one that is there no more)
    await type(box, ""); await ev(`(() => { const e = document.querySelector(${JSON.stringify(box)}); e.value = ""; e.dispatchEvent(new Event("input")); })()`); await click(row(other)); await has(MAIN, /Something else/, 5000);
    { const usual = before["board.thread"]; before["board.thread"] = async (raw) => { if (raw.thread !== seenOnce) return usual(raw); await sleep(400); return { error: { code: -32602, message: "there's no such thread" } }; };
      const t = await open1(seenOnce);
      ok("B-kept-gone", /line 39\./.test(t) && await has(MAIN, /there's no such thread/, 5000) && !/line 39|withdrawn/.test(await text(MAIN)) && !(await vis(P + ".reply textarea")), "a thread that is gone since: said, and nothing of it stays", (await text(MAIN)).slice(0, 300));
      before["board.thread"] = usual; }
    // (one never opened: it's among the first rows, which are read ahead)
    const fresh1 = tid(await tell("board_post", { title: "Never opened yet", text: "It says so at once." })); await has(LIST, /Never opened yet/, 8000); for (let i = 0; i < 60 && asked.filter((x) => x === fresh1).length < 2; i++) await sleep(50); await sleep(200);
    { const go1 = hold(), t = await open1(fresh1); ok("B-kept-news", /It says so at once/.test(t), "one that just came is there at once too, though it was never opened", t); go1(); }
    // (the page opened anew: the first rows are read by themselves, a few at a time, and any other as the pointer comes to it)
    asked = []; most = 0; await go(`${origin}/agents/?speed=20&board`); await has(LIST, /Never opened yet/, 15000);
    const keys = await ev(`[...new Set([...document.querySelectorAll(${JSON.stringify(LIST + " [data-key]")})].map((x) => /^([^/]+)\\/(t[0-9a-f]{10})/.exec(x.dataset.key)).filter(Boolean).map((m) => m[1] + "/" + m[2]))]`), first = keys.slice(0, 8).map((k) => k.split("/")[1]);
    await sleep(1800);
    ok("B-ahead", keys.length > 9 && first.every((id) => asked.filter((x) => x === id).length === 1) && most <= 10, "the first rows of the list are read before they're opened, each once", [first, asked, most]);
    const [lh, lt] = keys.filter((k) => k.startsWith(ID + "/") && !asked.includes(k.split("/")[1])).at(-1).split("/");
    asked = []; await ev(`document.querySelector(${JSON.stringify(row(lt, lh))}).dispatchEvent(new PointerEvent("pointerover", { bubbles: true }))`); for (let i = 0; i < 40 && !(asked.length && !now); i++) await sleep(50); await sleep(200);
    { const n = asked.filter((x) => x === lt).length, go1 = (() => { const p = asked; const g = hold(); asked = p; return g; })(); const t = await open1(lt);
      ok("B-early", n === 1 && await ev(`!!document.querySelector(${JSON.stringify(POSTS + " [data-post]")})`) && asked.filter((x) => x === lt).length === 1, "any other as the pointer comes to its row: there as it's pressed, asked for once in all", [n, asked, t.slice(0, 200)]); go1(); }
    delete before["board.thread"]; }

  // ---- the computer goes away; a sign-out
  await newOne(); await choose(`${FORM} select[aria-label=Computer]`, ID2); await type(TITLE, "For the workshop"); await type(WORDS, "Clean the bench.");
  await click(row(night, ID2)); await has(MAIN, /From tonight/, 5000);
  await type(box, "Good.");
  await H2.stop();
  await has(LIST, /workshop: not connected/, 10000);
  await press("Reply", P + ".reply");
  ok("B-off", await has(P + ".reply .say", /workshop|No answer/, 15000) && (await ev(`document.querySelector(${JSON.stringify(box)}).value`)) === "Good.", "its computer is off: said, and the words stay in the box", await text(P + ".reply"));
  await go(`${origin}/agents/?speed=20&board`); await has(LIST, /gcd/, 15000); await press("Post an instruction", P + ".list-top"); await has(FORM, /workshop isn't connected now/, 5000);
  ok("B-form-off", (await val(`${FORM} select[aria-label=Computer]`)) === ID2 && (await val(WORDS)) === "Clean the bench." && await ev(`[...document.querySelectorAll(${JSON.stringify(FORM + " button")})].find((b) => b.textContent === "Post").disabled`), "a form for a computer that's off stays for that one, and can't be posted to another by itself", await text(FORM));
  ok("B-errors", exceptions.length === 0, "no error in the page", exceptions);
  await ev(`(() => { localStorage.removeItem("sb-hosts-v1"); dispatchEvent(new Event("sb-hosts-forgotten")); return true; })()`);
  ok("B-out", await seen(`!document.body.classList.contains("board-on") && !document.querySelector("#side-board .bcount").textContent && !/tonight|gcd|rank test/.test(document.querySelector("#board-page").textContent)`, 5000), "signed out: nothing of the boards is left on the page", await ev(`document.querySelector("#board-page").textContent`));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { await H.stop(); } catch {}
  try { await H2.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") for (const d of [home, home2]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
