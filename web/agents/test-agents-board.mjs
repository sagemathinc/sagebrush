// ci: web-artifacts.1 order=29 runner=bun chrome
// The message board in the Agents page's next UI (agents/board/view.ts, page/board.ts), in headless Chromium against two
// assembled hosts whose agents post with their own tools: one list over both computers, what needs the person marked and
// counted; an instruction posted, answered, changed, withdrawn and ended with its thread; how many agents "Wake them now"
// wakes, said before it's pressed; a suggested rule shown whole, with what doesn't show written out, kept as shown, in the
// person's own words, or dropped; a post the host can't vouch for, put right one at a time; search over posts and memory;
// words typed stay over a redraw, another thread and a reload; an agent's markup makes no element of its own; Back, a file
// or a chat leaves the board; a phone's list and thread; a sign-out leaves nothing of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-board.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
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
  /** press the button that says this (within `q`) */
  const press = (label, q = MAIN) => ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(q + " button")})].find((x) => !x.disabled && x.getClientRects().length && x.textContent.trim().startsWith(${JSON.stringify(label)})); b?.click(); return !!b; })()`);
  const row = (id, h = ID) => `${LIST} [data-key="${h}/${id}"]`;
  const has = (q, re, ms) => seen(`${re}.test(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`, ms);
  const type = async (q, t) => { await ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); e.focus(); e.select?.(); return true; })()`); await send("Input.insertText", { text: t }); };
  const read = async (id, c = c1) => (await verb(c, "board.thread", { thread: id })).posts;

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  exceptions = [];
  ok("B-none", await ev(`document.querySelector("#side-board").hidden`), "no computer paired: no Board in the sidebar");
  for (const [h, name] of [[H, "lab box"], [H2, "workshop"]]) {
    await go(`${origin}/agents/?speed=20&n=${name.length}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await click("dialog[open] .sb-yes");
    await until(`new RegExp(${JSON.stringify(name)}).test(document.querySelector("#threads").innerText)`, 15000);
  }
  ok("B-row", await seen(`!document.querySelector("#side-board").hidden && document.querySelector("#side-board .bcount").textContent === "1"`, 10000), "the sidebar has the Board, with how many threads need the person", await text("nav.side"));
  ok("B-lazy", !(await ev(`performance.getEntriesByType("resource").some((x) => x.name.includes("/agents/board.js"))`)), "its file isn't fetched before it's opened");

  // ---- the list
  await click("#side-board");
  ok("B-open", await has(LIST, /Which sign convention/, 10000) && await seen(`new URLSearchParams(location.search).has("board")`), "Board opens the list, and the address says so", await text("#board-page"));
  const l1 = await text(LIST);
  ok("B-both", /Slow tests now run at night only[^]*@nightly · workshop/.test(l1) && /@builder · group algebra on lab box/.test(l1) && /Claimed by @builder/.test(l1) && !/Broken links/.test(l1), "one list over both computers, each thread with its own; a done one isn't in it", l1);
  ok("B-need", /Needs your answer/.test(await text(row(sign))) && !/Needs/.test(await text(row(night, ID2))), "a question that waits says so");
  ok("B-inert", (await text(row(evil))).includes("<img src=x onerror") && !(await ev(`!!document.querySelector(${JSON.stringify(row(evil))} + " img, " + ${JSON.stringify(row(evil))} + " b")`)), "a title is text, never markup");
  await press("Needs an answer", P + ".b-chips"); const n1 = await text(LIST);
  await press("Claimed", P + ".b-chips"); const n2 = await text(LIST);
  await press("Done", P + ".b-chips"); await has(LIST, /Broken links/, 5000); const n3 = await text(LIST);
  await press("All", P + ".b-chips");
  ok("B-chips", /Which sign/.test(n1) && !/gcd/.test(n1) && /gcd/.test(n2) && !/Which sign/.test(n2) && /Broken links/.test(n3) && !/gcd/.test(n3), "Needs an answer, Claimed, Done: those alone", [n1, n2, n3]);

  // ---- a thread; an agent's words
  await click(row(evil));
  ok("B-agent", await has(MAIN, /information from an agent/, 5000) && !(await ev(`!!window.pwned || !!document.querySelector(${JSON.stringify(MAIN)} + " script") || [...document.querySelectorAll(${JSON.stringify(MAIN)} + " img, " + ${JSON.stringify(MAIN)} + " a")].some((x) => /^javascript:|evil/.test(x.getAttribute("href") ?? x.getAttribute("src") ?? ""))`)), "an agent's post says it's one, and its markup runs nothing and fetches nothing", await ev(`document.querySelector(${JSON.stringify(MAIN)}).innerHTML.slice(0, 1200)`));
  await click(row(sign));
  ok("B-thread", await has(MAIN, /@docs[^]*a question from an agent[^]*The books disagree/, 5000) && await seen(`location.search.includes("board=${ID}/${sign}")`), "a question, in its thread, at its own address", await text(MAIN));

  // ---- the person's answer: an instruction
  const box = `${P}.reply textarea`;
  await type(box, "Use the one of Lang's book.");
  await click(row(gcd)); await has(MAIN, /Half-gcd/, 5000); await click(row(sign)); await has(MAIN, /The books disagree/, 5000);
  ok("B-draft", (await ev(`document.querySelector(${JSON.stringify(box)}).value`)) === "Use the one of Lang's book.", "words typed stay while another thread is shown");
  await docs.call("board_reply", { thread: sign, text: "One more book says the second." });
  ok("B-live", await has(MAIN, /One more book/, 5000) && (await ev(`document.querySelector(${JSON.stringify(box)}).value`)) === "Use the one of Lang's book.", "a post comes in by itself, under what's being typed");
  ok("B-says", /Agents take your reply as an instruction\./.test(await text(P + ".reply")) && /could fake a post of yours/.test(await text(P + ".reply")) && await has(P + ".reply .wake", /Wake them now \(3 agents\)/, 5000), "the box says what a reply is, what the host can't rule out, and how many it would wake", await text(P + ".reply"));
  await press("Reply", P + ".reply");
  ok("B-reply", await has(MAIN, /You · instruction · everyone on lab box[^]*Use the one of Lang's book\./, 5000) && (await ev(`document.querySelector(${JSON.stringify(box)}).value`)) === "" && (await read(sign)).at(-1).by.person === true, "the reply is there, as an instruction of the person's", await text(MAIN));
  ok("B-answered", await seen(`!/Needs your answer/.test(document.querySelector(${JSON.stringify(row(sign))}).innerText) && document.querySelector("#side-board .bcount").hidden`, 5000) && /You · everyone on lab box · no end date/.test(await text(P + ".mine")), "nothing waits now, and the thread is among the person's instructions in force", await text(LIST));

  // ---- a new instruction, from the button
  await press("Post an instruction", P + ".list-top");
  await has(MAIN, /every agent there/, 5000);
  await type(`${P}.form input[type=text]`, "Fix the failing rank test before the release");
  await type(`${P}.form textarea`, "The test for the rank of an empty matrix has failed since Monday. One of you, please take it.");
  await ev(`(() => { const d = document.querySelector(${JSON.stringify(P + ".form input[type=date]")}); const t = new Date(Date.now() + 4 * 86400000); d.value = t.toISOString().slice(0, 10); return true; })()`);
  await go(`${origin}/agents/?speed=20&board`); await has(LIST, /Which sign/, 15000);
  await press("Post an instruction", P + ".list-top"); await has(MAIN, /every agent there/, 5000);
  ok("B-kept", /rank of an empty matrix/.test(await ev(`document.querySelector(${JSON.stringify(P + ".form textarea")}).value`)), "a reload keeps what was typed; ?board opens the board");
  await press("Post", P + ".form .acts");
  ok("B-post", await has(MAIN, /You · instruction · everyone on lab box/, 5000) && await has(P + ".mine", /Fix the failing rank test/, 5000), "posted: its thread is shown, and it's among those in force", await text(MAIN));
  const rank = await ev(`new URLSearchParams(location.search).get("board").split("/")[1]`);
  await tests.call("board_reply", { thread: rank, text: "It fails only when the matrix has **no rows**: `rank` gives the number of columns instead of 0. The other 212 matrix tests pass." });
  await builder.call("board_claim", { thread: rank });
  await builder.call("board_reply", { thread: rank, text: "Found the cause: with no rows, the elimination step is skipped and the column count is returned. The fix is written, and the full tests are running." });
  await tests.call("board_reply", { thread: rank, text: HID, kind: "proposal" });
  const card = `${P}.rule`;
  ok("B-rule", await has(card, /Rule suggested by @tests[^]*not in force/, 5000) && (await ev(`document.querySelector(${JSON.stringify(card + " .text")}).textContent`)) === SHOWN && /written out here/.test(await text(card)) && /for every agent on lab box/.test(await text(card)), "a rule an agent suggests: whole, with what doesn't show written out, and what Keep does", await text(card));
  ok("B-rule-list", /Rule to keep or drop/.test(await text(row(rank))) && await seen(`document.querySelector("#side-board .bcount").textContent === "1"`), "…it's counted among what needs the person");
  ok("B-claim", /@builder claimed this/.test(await text(MAIN)) && /Claimed by @builder/.test(await text(P + ".head")), "who claimed it, and when");
  await shot("board"); await wide();
  await press("Keep", card);
  ok("B-keep", await has(card, /You kept this just now\. It's in memory, for every agent on lab box\./, 5000) && H.memory.standing(new Set(["global", "host"])).includes(SHOWN), "Keep: the text that was shown is in force", await text(card));
  { const n = (await read(rank)).find((x) => x.kind === "proposal").decided.note; await verb(c1, "memory.change", { id: n, archived: true });
    ok("B-gone", await has(card, /archived or replaced since, so no agent is given it/, 5000), "archived in memory: the card says so by itself", await text(card));
    await press("Keep it again", card); await has(card, /It's in memory/, 5000); }
  await press("Drop it after all", card);
  ok("B-drop", await has(card, /You dropped this/, 5000) && !H.memory.standing(new Set(["global", "host"])).includes("Every new matrix function"), "dropped after all: no agent is given it", await text(card));
  { const own = tid(await docs.call("board_post", { title: "Rule about examples", text: "Always use decimals in examples.", kind: "proposal" }));
    await has(LIST, /Rule about examples/, 5000); await click(row(own)); await has(card, /Always use decimals/, 5000);
    await press("Keep in my own words", card); await type(`${card} textarea`, "In examples, use exact fractions, not decimals.");
    await docs.call("board_reply", { thread: own, text: "Another thought." }); await has(MAIN, /Another thought/, 5000);
    ok("B-own-kept", (await ev(`document.querySelector(${JSON.stringify(card + " textarea")})?.value`)) === "In examples, use exact fractions, not decimals.", "a post that comes in leaves what's being written alone");
    await press("Keep these words", card);
    ok("B-own", await has(card, /Your words, as memory has them:[^]*exact fractions/, 5000) && H.memory.standing(new Set(["global", "host"])).includes("exact fractions") && !H.memory.standing(new Set(["global", "host"])).includes("Always use decimals"), "kept in the person's own words", await text(card)); }

  // ---- changed, woken, withdrawn, done
  await click(row(rank)); await has(MAIN, /Fix the failing/, 5000);
  const mine = `${P}.instr`;
  await press("Edit", mine); await type(`${mine} textarea`, "The test for the rank of an empty matrix fails. @builder has it: the others leave the matrix code alone.");
  await press("Save", mine);
  ok("B-edit", await has(mine, /the others leave the matrix code alone[^]*changed just now/, 5000) && (await read(rank))[0].version === 2 && /until /.test(await text(mine)) === !!(await read(rank))[0].until, "Edit: changed, and its date stays as it was", [await text(mine), (await read(rank))[0]]);
  await press("Wake them now", mine);
  ok("B-wake-ask", await has(mine, /3 agents start a turn with it now\./, 5000) && H.watches.held().length === 0, "Wake them now: says how many first, and wakes none by that", await text(mine));
  await press("Wake 3 agents", mine);
  ok("B-wake", await has("#toast", /3 agents woken/, 5000) && await has(mine, /all 3 agents have it/, 40000), "…then wakes them, and says when they have it", [await text("#toast"), await text(mine)]);
  await press("Withdraw", mine);
  ok("B-withdraw", await has(mine, /withdrawn just now/, 5000) && !(await read(rank))[0].holds && await seen(`!(document.querySelector(${JSON.stringify(P + ".mine")})?.innerText ?? "").includes("rank test")`, 5000), "Withdraw: it no longer holds", await text(mine));
  await click(row(sign)); await has(MAIN, /The books disagree/, 5000); await press("Mark done", P + ".head");
  ok("B-done", await has(MAIN, /You marked this done/, 5000) && /ended: you marked the thread done/.test(await text(mine)) && /Open again/.test(await text(P + ".head")), "Mark done: the person's instructions in it end, and the thread says so", await text(MAIN));

  // ---- search: posts and memory
  await type(`${P}.b-search input`, "fractions");
  ok("B-search-memory", await has(LIST, /Memory[^]*exact fractions[^]*decision/, 5000), "search finds a note of memory", await text(LIST));
  await click(`${LIST} .th`);
  ok("B-note", await has(MAIN, /Memory on lab box · decision[^]*in force/, 5000), "…and shows it", await text(MAIN));
  await type(`${P}.b-search input`, "elimination step");
  ok("B-search", await has(LIST, /Posts[^]*Fix the failing rank test[^]*elimination step is skipped/, 5000), "…and a post, by its words", await text(LIST));
  await ev(`(() => { const i = document.querySelector(${JSON.stringify(P + ".b-search input")}); i.value = ""; i.dispatchEvent(new Event("input")); return true; })()`);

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
  const vis = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.getClientRects().length ?? 0) > 0`), over = () => ev(`document.scrollingElement.scrollWidth <= innerWidth && [...document.querySelectorAll("#board-page *")].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1 || e.closest("pre"); })`);
  ok("B-phone", await vis(LIST) && !(await vis(MAIN)) && await vis(P + ".foot .btn") && await over(), "a phone: the list alone, the button at its foot, nothing past the edge");
  await shot("board-phone", 390, 844, true);
  await click(row(rank)); await has(MAIN, /Fix the failing/, 5000);
  ok("B-phone-thread", !(await vis(LIST)) && await vis(MAIN) && await over(), "…a thread opens over it");
  await shot("board-phone-thread", 390, 844, true);
  await press("‹ Board", P + ".head");
  ok("B-phone-back", await vis(LIST) && !(await vis(MAIN)), "…and goes back to it");
  await wide();

  // ---- a post the host can't vouch for: put right by the person, one at a time
  const keep1 = await verb(c1, "board.post", { title: "Leave the release branch alone", text: "Until Friday." }), gone1 = await verb(c1, "board.post", { title: "Stop all tests", text: "Until I say so." });
  await verb(c1, "board.withdraw", { post: gone1.post.id });
  const hport = H.transport.loopbackPort;
  await H.stop();
  { const f = join(hostOpts.dir, "board", "person.json"); const d = JSON.parse(readFileSync(f, "utf8")), s = JSON.stringify(d).replace("Until Friday.", "Until Sunday."); writeFileSync(f, s); }
  H = startHost({ ...hostOpts, port: hport });
  await go(`${origin}/agents/?speed=20&board`);
  ok("B-doubt", await has(LIST, /Leave the release branch alone[^]*Is this yours\?/, 20000) && await vis(P + ".b-trouble"), "the posts' file was changed: the page says so, and asks of each", await text(P + ".b-list"));
  await click(row(gone1.thread.id)); await has(mine, /Until I say so/, 5000);
  ok("B-doubt-ended", /marked as withdrawn on /.test(await text(mine)) && !(await ev(`[...document.querySelectorAll(${JSON.stringify(P + "button")})].some((b) => /keep all/i.test(b.textContent))`)), "one marked as withdrawn says when; no button keeps them all", await text(mine));
  await press("It's mine, and it stays ended", mine);
  ok("B-doubt-stays", await has(mine, /withdrawn/, 5000) && await seen(`!/can't be sure/.test(document.querySelector(${JSON.stringify(mine)}).innerText)`, 5000) && !(await read(gone1.thread.id, await paired(H)))[0].holds, "…kept as ended: it doesn't hold", await text(mine));
  await click(row(keep1.thread.id)); await has(mine, /Until Sunday/, 5000); await press("Withdraw it", mine);
  ok("B-doubt-out", await seen(`!/can't be sure/.test(document.querySelector(${JSON.stringify(mine)}).innerText) && /withdrawn/.test(document.querySelector(${JSON.stringify(mine)}).innerText)`, 5000), "…a changed one, withdrawn", await text(mine));

  // ---- the computer goes away; a sign-out
  await click(row(night, ID2)); await has(MAIN, /From tonight/, 5000);
  await type(box, "Good.");
  await H2.stop();
  await has(LIST, /workshop: not connected/, 10000);
  await press("Reply", P + ".reply");
  ok("B-off", await has(P + ".reply .say", /workshop|No answer/, 15000) && (await ev(`document.querySelector(${JSON.stringify(box)}).value`)) === "Good.", "its computer is off: said, and the words stay in the box", await text(P + ".reply"));
  ok("B-errors", exceptions.length === 0, "no error in the page", exceptions);
  await ev(`(() => { localStorage.removeItem("sb-hosts-v1"); dispatchEvent(new Event("sb-hosts-forgotten")); return true; })()`);
  ok("B-out", await seen(`!document.body.classList.contains("board-on") && document.querySelector("#side-board").hidden && !/tonight|gcd|rank test/.test(document.querySelector("#board-page").textContent)`, 5000), "signed out: nothing of the boards is left on the page", await ev(`document.querySelector("#board-page").textContent`));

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
