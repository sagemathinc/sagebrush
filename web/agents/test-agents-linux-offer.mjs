// ci: web-artifacts.1 order=24 runner=bun chrome
// Who the Agents page offers Claude and Codex in the browser to (workspace/linux-may.ts, page/state.ts): the page at its
// real addresses, https://sagebrush.space and https://dev.sagebrush.space, its files from this checkout's build and the
// site's answers from here (Chrome's Fetch interception; nothing goes out, no name resolves), under its real policy.
// Checked, by what the page shows (>_ beside the header's status, the status's chooser, the new chat's menu) and asks for:
//   - an account that may: offered once the site says so, from the first moment of the next load; the frame is its own
//     deployment's Linux origin, which the page's policy lets through;
//   - one that may not, one signed out, a site without the route: not a word of it; the open models are there;
//   - a yes taken back: gone at the next load as soon as the site says no, and from its first moment after that;
//   - a yes given to another account in this browser counts for nothing; an error of the site's changes nothing;
//   - a chat Claude in the browser was in never goes to the scripted demo once the account may not: nothing is sent, what
//     waits stays, and it goes on with a yes, for the same account; Try again asks anew, also who is signed in;
//   - what was written to the demo stays the demo's when a yes comes later; an open chooser goes with a no;
//   - a message that waited as the page was loaded again is said to be not sent, with Send and Remove, none goes ahead of it;
//   - another account signed in, or nobody, as this page or its frame hears of it: nothing goes on, and nothing waiting goes;
//   - the classic page neither asks nor offers.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=/usr/bin/chromium bun web/agents/test-agents-linux-offer.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { agentsPagePolicy } from "../csp-policy.mts";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const PROD = "https://sagebrush.space", DEV = "https://dev.sagebrush.space";
// (the site: who is signed in, what the token route answers (a function: a body, or a status), and what was asked)
const site = { me: null, may: () => 404, asked: [], hold: null, frame: "<!doctype html><p>stand-in frame</p>" };
// (a frame that answers, web/workspace/agent-frame-host.ts: each message with "frame: " and its words, but one that begins
//  with "wait"; and "say off WHY" as the real one says that it can't be used)
const SPEAKS = `<!doctype html><script>
addEventListener("message", (e) => { const p = e.ports[0]; if (!p) return; p.postMessage({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } });
  p.onmessage = ({ data: { turn: t } }) => { if (!t) return; fetch("/said?" + encodeURIComponent(t.prompt)).catch(() => {});
    const say = (draft) => p.postMessage({ event: { turn: t.id, draft } });
    say({ type: "turn_started" });
    const off = /^say off (\\w+)/.exec(t.prompt);
    if (off) p.postMessage({ off: { why: off[1], text: "Said by the frame: " + off[1] } });
    else if (!t.prompt.startsWith("wait")) { say({ type: "message_revised", message: "m", revision: 1 }); say({ type: "text_delta", message: "m", revision: 1, text: "frame: " + t.prompt }); say({ type: "turn_finished", outcome: "completed" }); }
  }; });
parent.postMessage({ hello: { v: 1 } }, "*");
</` + `script>`;
const signIn = (id) => { site.me = id && { account_id: id, name: `Person ${id}`, email: `${id}@example.com` }; };

const profile = mkdtempSync(join(tmpdir(), "sb-agents-linux-offer-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), exceptions = [];
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  async function answer({ requestId, request }) {
    const u = new URL(request.url);
    const give = (status, type, body, headers = {}) => send("Fetch.fulfillRequest", { requestId, responseCode: status, responseHeaders: Object.entries({ "content-type": type, ...headers }).map(([name, value]) => ({ name, value })), body: Buffer.from(body).toString("base64") });
    const json = (status, v) => give(status, "application/json", JSON.stringify(v), { "cache-control": "no-store" });
    if (u.origin === "https://linux.sagebrush.space" || u.origin === "https://linux-dev.sagebrush.space") {
      site.asked.push(u.href);
      return give(200, "text/html", site.frame, { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" });
    }
    if (u.origin !== PROD && u.origin !== DEV) return send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    if (u.pathname === "/api/share/me") return site.down ? json(500, null) : site.me ? json(200, site.me) : json(401, null);
    if (u.pathname === "/api/relay/token") {
      site.asked.push(`${request.method} ${u.pathname}`);
      if (site.hold) await site.hold;
      const a = site.may();
      return typeof a === "number" ? json(a, null) : json(200, a);
    }
    if (u.pathname.startsWith("/api/") || u.pathname.startsWith("/auth/")) return json(404, null);
    const r = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), type = r.headers.get("content-type") ?? "application/octet-stream";
    // (the page's own policy, as the site sends it with it; its inline scripts' hashes are in the page's other tests)
    const policy = u.pathname === "/agents/" ? { "content-security-policy": agentsPagePolicy().replace("script-src ", "script-src 'unsafe-inline' ") } : {};
    return give(r.status, type, new Uint8Array(await r.arrayBuffer()), { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", ...policy });
  }
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Fetch.requestPaused") void answer(m.params).catch((err) => console.log("  (request failed:", m.params.request.url, String(err), ")"));
    // (a turn at work in this tab: the page asks before it is left)
    else if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true });
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  const until = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });

  const READY = `document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.querySelector('#acctslot')`;
  /** The page loaded anew at `origin`, once it is drawn (and, unless `held`, once the site has answered everything). */
  async function open(origin, { ui = "next", held = false } = {}) {
    site.asked.length = 0;
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=${ui}&chat&t=${++n}` });
    if (!(await until(`location.origin === ${JSON.stringify(origin)} && location.search.includes('t=${n}') || (location.origin === ${JSON.stringify(origin)} && ${READY})`))) throw new Error("the page didn't load: " + await ev("location.href + document.body?.innerText.slice(0, 200)"));
    if (!(await until(READY, 30000))) throw new Error("the page wasn't drawn");
    await sleep(held ? 1200 : 1500);
  }
  const BUTTON = `!!document.getElementById('lp-term-btn')`;
  /** What the page offers: its button, the header's words, and what the status opens. */
  const offers = async () => {
    const at = await ev(`({ button: ${BUTTON}, who: document.getElementById('who').textContent.trim() })`);
    await ev(`(document.getElementById('who').click(), true)`);
    await until(`!!document.querySelector('.lp-dlg .lp-agent') || !document.getElementById('who-info').hidden`, 3000);
    const o = await ev(`({ cards: [...document.querySelectorAll('.lp-dlg .lp-agent b')].map((b) => b.textContent), popover: !document.getElementById('who-info').hidden, open: !!document.querySelector('#who-info .om-who-use, .lp-dlg .om-open-opt') })`);
    await ev(`(() => { const c = [...document.querySelectorAll('.lp-dlg button')].find((b) => b.textContent === 'Cancel'); if (c) c.click(); else document.getElementById('who').click(); return true; })()`);
    return { ...at, ...o };
  };
  const all = (o) => o.button && /Choose an agent/.test(o.who) && JSON.stringify(o.cards.slice(0, 2)) === JSON.stringify(["Claude", "Codex"]) && o.open;
  const nothing = (o) => !o.button && !/Choose an agent|in your browser/.test(o.who) && o.cards.length === 0 && o.popover && o.open;
  const tokenAsks = () => site.asked.filter((a) => / \/api\/relay\/token$/.test(a));

  // ---- one that may not: not a word of it, on either site
  for (const [origin, what, may] of [[PROD, "production, an account that may not", () => ({ may: false })], [PROD, "a site without the route", () => 404], [DEV, "DEV, an account that may not", () => ({ may: false })], [PROD, "an answer that isn't a plain yes", () => ({ may: "true" })]]) {
    signIn("a"); site.may = may;
    await open(origin);
    const o = await offers();
    ok("LO-not", nothing(o), `${what}: no Claude or Codex in the browser anywhere, and the open models offered`, o);
    ok("LO-not-asked", JSON.stringify(tokenAsks()) === JSON.stringify(["GET /api/relay/token"]), "  ...asked once, and never for a token", site.asked);
  }
  // ---- one that may: offered as the site says so, then from the start
  site.may = () => ({ may: true });
  let release; site.hold = new Promise((r) => (release = r));
  await open(PROD, { held: true });
  ok("LO-first-wait", !(await ev(BUTTON)), "production, an account that may, the first time here: nothing before the site has said so");
  release(); site.hold = null;
  ok("LO-first", await until(BUTTON, 5000) && all(await offers()), "  ...then Claude and Codex offered, with no reload", await offers());
  ok("LO-first-asked", JSON.stringify(site.asked) === JSON.stringify(["GET /api/relay/token"]), "  ...asked once; no token, and no frame before it is needed", site.asked);
  site.hold = new Promise((r) => (release = r));
  await open(PROD, { held: true });
  ok("LO-again", all(await offers()), "the next load: offered from the start, while the site hasn't answered", await offers());
  release(); site.hold = null; await sleep(300);
  await ev(`(document.getElementById('lp-term-btn').click(), true)`);
  ok("LO-frame", await until(`document.querySelector('.lp-panel iframe')?.src === 'https://linux.sagebrush.space/linux/frame'`, 5000) && await (async () => { for (let i = 0; i < 60 && !site.asked.includes("https://linux.sagebrush.space/linux/frame"); i++) await sleep(50); return site.asked.includes("https://linux.sagebrush.space/linux/frame"); })(), "production's frame: https://linux.sagebrush.space/linux/frame, let through by the page's policy", site.asked);
  // ---- an error of the site's: as it was
  for (const [what, may] of [["500", () => 500], ["429", () => 429]]) {
    site.may = may;
    await open(PROD);
    ok("LO-error", all(await offers()), `the site answers ${what}: offered as before`, await offers());
  }
  site.down = true;
  await open(PROD);
  ok("LO-down", all(await offers()) && tokenAsks().length === 0, "the site can't say who is signed in: offered as before", await offers());
  site.down = false;
  // ---- somebody else signed in here: the yes was not theirs
  signIn("b"); site.hold = new Promise((r) => (release = r)); site.may = () => ({ may: false });
  await open(PROD, { held: true });
  await ev(`(localStorage.setItem('sb-linux-may', 'a'), true)`);
  await open(PROD, { held: true });
  ok("LO-other", !(await ev(BUTTON)) && await ev(`localStorage.getItem('sb-hosts-owner') === 'b'`), "another account in this browser: the first one's yes counts for nothing", await ev(`localStorage.getItem('sb-hosts-owner')`));
  release(); site.hold = null; await sleep(300);
  ok("LO-other-no", nothing(await offers()), "  ...nor after its own no", await offers());
  // (somebody else signs in here, in another tab, while the site is asked)
  signIn("a"); site.may = () => ({ may: true }); site.hold = new Promise((r) => (release = r));
  await open(PROD, { held: true });
  await ev(`(localStorage.setItem('sb-hosts-owner', 'c'), true)`);
  release(); site.hold = null; await sleep(500);
  ok("LO-race", !(await ev(BUTTON)) && await ev(`localStorage.getItem('sb-linux-may') === null`), "a yes that comes when the browser is somebody else's by now: not theirs, not kept", await ev(`localStorage.getItem('sb-linux-may')`));
  // ---- a yes taken back
  signIn("a"); site.may = () => ({ may: true });
  await open(PROD);
  ok("LO-back-yes", all(await offers()), "the first account again: offered");
  site.may = () => ({ may: false }); site.hold = new Promise((r) => (release = r));
  await open(PROD, { held: true });
  await ev(`(document.getElementById('lp-term-btn').click(), true)`);
  await until(`!!document.querySelector('.lp-panel iframe')`, 5000);
  release(); site.hold = null;
  ok("LO-back", await until(`!${BUTTON} && !document.querySelector('.lp-panel') && document.getElementById('agent-opts').hidden`, 5000) && nothing(await offers()), "the account turned off: gone as the site says so, its frame too", await offers());
  site.hold = new Promise((r) => (release = r));
  await open(PROD, { held: true });
  ok("LO-back-stays", !(await ev(BUTTON)), "  ...and at the next load from the start");
  release(); site.hold = null;
  // ---- a chat such an agent was in, once the account may not: nothing goes to the scripted demo, what waits stays, and it
  //      goes on with a yes. (The stand-in frame never answers, so a turn there runs until its frame goes)
  const say = async (text, button = "send") => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await until(`!!document.querySelector("#editor textarea")`, 5000);
    }
    await ev(`(document.querySelector("#editor textarea").focus(), true)`);
    await send("Input.insertText", { text });
    await sleep(80);
    await ev(`(document.getElementById(${JSON.stringify(button)}).click(), true)`);
    await sleep(400);
  };
  const chat = () => ev(`({ who: document.getElementById('who').textContent.trim(), log: document.getElementById('log').innerText, demo: /scripted|canned/i.test(document.getElementById('log').innerText + document.getElementById('who').textContent), box: document.getElementById('editor').innerText.trim(), send: document.getElementById('send').getAttribute('aria-disabled'), hint: document.getElementById('send-hint').hidden ? '' : document.getElementById('send-hint-text').textContent, again: !document.getElementById('send-hint').hidden && !document.getElementById('send-hint-act').hidden ? document.getElementById('send-hint-act').textContent : '', turns: document.querySelectorAll('#log .turn').length, busy: !document.getElementById('stop').hidden })`);
  let loads = 0;
  const load = async (query) => { const t = `t=chat${++loads}`; await send("Page.navigate", { url: `${PROD}/agents/?speed=20&${query}&${t}` }); if (!(await until(`location.search.endsWith('${t}') && ${READY}`, 30000))) throw new Error("the page wasn't drawn: " + query); await sleep(1500); };
  const reopen = (id) => load(`ui=next&chat=${id}`);
  const NOW = "Claude can't be used here now, so nothing is sent.";
  site.may = () => ({ may: true });
  await open(PROD); await until(BUTTON, 5000);
  await ev(`(localStorage.setItem("lp-agent", "claude"), true)`);
  site.may = () => ({ may: false }); site.hold = new Promise((r) => (release = r));
  await ev(`(localStorage.setItem("sb-linux-may", "a"), true)`);
  await open(PROD, { held: true });
  await say("first words"); await say("second words");
  const one = await ev(`document.querySelector("#threads .thread.on")?.dataset.thread`), at0 = await chat();
  ok("LO-chat", /in your browser/.test(at0.who) && /second words\s+Queued: sent when the current turn ends/.test(at0.log), "a chat with Claude in the browser: one message at work, one waiting", at0);
  release(); site.hold = null;
  await until(`/can't be used/.test(document.getElementById('who').textContent)`, 5000); await sleep(3000);
  const at1 = await chat();
  ok("LO-chat-no", !at1.demo && /Claude can't be used here now/.test(at1.who) && at1.log.includes("Queued: Claude can't be used here now") && at1.hint === NOW && at1.again === "Try again", "the account may not any more: said, the message still waits, and no scripted answer comes", at1);
  await say("third words");
  const at2 = await chat();
  ok("LO-chat-kept", !at2.demo && at2.send === "true" && at2.box === "third words" && !at2.log.includes("third words") && at2.turns === at1.turns, "  ...what's typed then isn't sent: it stays in the box", at2);
  site.may = () => 500;
  await ev(`(document.getElementById('send-hint-act').click(), true)`); await sleep(1000);
  const at3 = await chat();
  ok("LO-chat-again-no", !at3.demo && at3.hint === NOW && at3.box === "third words", "  ...asked again, with an error of the site's: as it was", at3);
  site.may = () => ({ may: true });
  await ev(`(document.getElementById('send-hint-act').click(), true)`);
  await until(BUTTON, 5000); await sleep(1500);
  const at4 = await chat();
  ok("LO-chat-yes", !at4.demo && /in your browser/.test(at4.who) && !/Queued/.test(at4.log) && at4.box === "third words" && !at1.busy && at4.busy && at4.hint === "" && await ev(`!!document.querySelector('.lp-panel iframe')`), "  ...and with a yes the one that waited goes to Claude, with no reload", at4);
  await ev(`__sbChatStore.flush()`);
  for (const [what, may] of [["a no", () => ({ may: false })], ["401", () => 401], ["no such route", () => 404]]) {
    site.may = () => ({ may: true }); await reopen(one);
    site.may = may; await reopen(one);
    const o = await chat();
    await say(`words after ${what}`);
    const q = await chat();
    ok("LO-chat-load", !o.demo && /Claude can't be used here now/.test(o.who) && o.hint === NOW && !q.demo && q.box.includes(`words after ${what}`) && q.turns === o.turns, `the chat opened again, the site's answer ${what}: the same, and nothing is sent`, { o, q });
  }
  site.may = () => 500; await ev(`(localStorage.setItem("sb-linux-may", "a"), true)`); await reopen(one);
  const er = await chat();
  ok("LO-chat-error", !er.demo && /in your browser/.test(er.who) && er.send !== "true", "...but an error of the site's is no answer: Claude is there as before", er);
  // (its agent's record gone from this browser, as in a copy made while it couldn't be used: its messages say whose it is)
  site.may = () => ({ may: false }); await reopen(one);
  await ev(`(localStorage.removeItem("lp-chat-${one}"), true)`); await reopen(one);
  await say("words with no record");
  const nr = await chat();
  ok("LO-chat-record", nr.turns > 0 && !nr.demo && nr.hint === NOW && nr.box.includes("words with no record") && await ev(`localStorage.getItem("lp-chat-${one}") === null`) && nr.turns === er.turns, "the account may not, and no record of the chat's agent is left: as its messages say, Claude can't be used, and no scripted answer comes", nr);
  // ---- Try again asks who is signed in too: the site couldn't say as the page was loaded, or nobody was
  for (const [what, before, after] of [["the site couldn't say who is signed in", () => { site.down = true; }, () => { site.down = false; }], ["nobody was signed in", () => signIn(null), () => signIn("a")]]) {
    site.may = () => ({ may: true });
    await ev(`(localStorage.removeItem("sb-linux-may"), true)`);
    before(); await reopen(one);
    const no = await chat(); site.asked.length = 0;
    after();
    await ev(`(document.getElementById('send-hint-act').click(), true)`);
    ok("LO-again-who", no.hint === NOW && no.again === "Try again" && await until(BUTTON, 5000) && tokenAsks().length === 1 && /in your browser/.test((await chat()).who), `${what} as the page was loaded: Try again asks again, and it's there with no reload`, { no, asked: site.asked, now: await chat() });
  }
  // ---- a message that waited as the page was loaded again (the frame still starting, or its turn running)
  const said = () => site.asked.flatMap((a) => (a.includes("/said?") ? [decodeURIComponent(a.split("?")[1])] : []));
  const newChat = async () => {
    await ev(`(document.getElementById('new').click(), true)`); await sleep(300);
    if (await ev(`!!document.querySelector(".new-menu")`)) await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent)).click(), true)`);
    await sleep(200);
  };
  const fresh = async () => { await open(PROD); await until(BUTTON, 5000); await newChat(); };
  const shown = () => ev(`document.querySelector("#threads .thread.on")?.dataset.thread`);
  const act = (words, label) => `[...document.querySelectorAll("#log .user")].find((u) => u.innerText.includes(${JSON.stringify(words)}))?.querySelectorAll(".att-actions button") ?? []].find((b) => b.textContent.startsWith(${JSON.stringify(label)}))`;
  const mine = (words) => ev(`[...document.querySelectorAll("#log .user")].find((u) => u.innerText.includes(${JSON.stringify(words)}))?.innerText ?? ""`);
  for (const [what, frame] of [["the frame still starting", site.frame], ["its turn running", SPEAKS]]) {
    site.frame = frame;
    await fresh();
    await say("wait for this"); await say("then this"); await say("and that");
    const id = await shown(), before = await chat();
    await ev(`__sbChatStore.flush()`);
    await reopen(id);
    const back = await chat(), its = await mine("then this");
    ok("LO-left", /then this\s+Queued/.test(before.log) && /Interrupted/i.test(back.log) && !back.busy && /Not sent/.test(its) && /Send/.test(its) && /Remove/.test(its) && !/Queued/.test(back.log), `loaded again with ${what}, and two messages waiting: the turn says it was interrupted, the messages that they weren't sent, with Send and Remove`, { before, back, its });
    await ev(`(([...${act("and that", "Remove")})?.click(), true)`);
    await say("a third");
    await sleep(500);
    const third = await chat();
    ok("LO-left-third", /Not sent/.test(await mine("then this")) && !third.log.includes("and that") && /a third/.test(third.log), "...one removed is gone, and with one more sent the other is as it was, not waiting without a word", third);
    if (frame !== SPEAKS) continue;
    ok("LO-left-went", await until(`document.getElementById("log").innerText.includes("frame: a third")`, 5000) && !said().includes("then this"), "...nor did it go by itself", said());
    await ev(`(([...${act("then this", "Send")})?.click(), true)`);
    ok("LO-left-send", await until(`document.getElementById("log").innerText.includes("frame: then this")`, 5000) && said().filter((x) => x === "then this").length === 1, "...Send: it goes, once", { said: said(), log: (await chat()).log });
  }
  // ---- another account, or nobody, as the frame hears of it, and as this page does from another tab
  const RELOAD = "Another account is signed in here now. Reload the page.";
  await fresh();
  await say("wait a while"); await say("waits behind it");
  const mineId = await shown();
  signIn("b");
  await ev(`(localStorage.setItem("sb-hosts-owner", "b"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("other " + Date.now().toString(36) + " b"), true)`);
  await until(`document.getElementById('send-hint-text').textContent === ${JSON.stringify(RELOAD)}`, 6000); await sleep(1000);
  const o1 = await chat();
  await say("typed after it"); await sleep(300);
  const o2 = await chat();
  ok("LO-account", o1.hint === RELOAD && o1.again === "Reload" && !o1.busy && !o1.demo && /waits behind it\s+Queued: Claude can't be used here now/.test(o1.log) && !(await ev(`!!document.querySelector('.lp-panel')`)) && !(await ev(BUTTON)) && o2.box === "typed after it" && !said().some((x) => /behind|typed/.test(x)), "another account signed in, in another tab: the running turn ends, Linux in this tab is gone, nothing goes anywhere, and it says to load the page again", { o1, o2, said: said() });
  await newChat();
  await say("in a new chat"); await sleep(300);
  const o3 = await chat();
  ok("LO-account-new", o3.hint === RELOAD && !o3.demo && !o3.log.includes("in a new chat") && !said().includes("in a new chat"), "...nor does a new chat begin", o3);
  await ev(`__sbChatStore.flush()`);
  await reopen(mineId);
  const o4 = await chat();
  ok("LO-account-reload", await until(BUTTON, 5000) && /Not sent/.test(await mine("waits behind it")) && !said().includes("waits behind it"), "...loaded again, that account has it, and what waited isn't sent to its Claude", { o4, said: said() });
  signIn("a");
  for (const why of ["other", "off", "out"]) {
    await fresh();
    await say(`wait ${why}`);
    // (said to the frame's next turn, in another chat: the first one's goes too)
    const id = await shown();
    await say("later words");
    await newChat();
    await say(`say off ${why}`); await sleep(600);
    const there = await chat();
    await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await sleep(500);
    const f = await chat();
    ok("LO-frame-off", there.log.includes(`Said by the frame: ${why}`) && f.log.includes(`Said by the frame: ${why}`) && /later words\s+Queued: Claude can't be used here now/.test(f.log) && f.again === (why === "other" ? "Reload" : "Try again") && !said().includes("later words"), `the frame hears it from the site (${why}): its turns end with its words, and what waits stays`, { there, f, said: said() });
    if (why === "other") continue;
    if (why === "out") signIn("b");
    await ev(`(document.getElementById('send-hint-act').click(), true)`);
    await until(why === "off" ? BUTTON : `document.getElementById('send-hint-act').textContent === "Reload"`, 5000); await sleep(1500);
    const g = await chat();
    if (why === "off") ok("LO-frame-back", said().includes("later words") && g.log.includes("frame: later words"), "...Try again, and the site says yes: it goes on", { g, said: said() });
    else ok("LO-frame-back-other", !said().includes("later words") && g.hint === RELOAD && !(await ev(BUTTON)), "...Try again with another account signed in, who may too: what the first one wrote isn't sent to that one's Claude, and the page is to be loaded again", { g, said: said() });
  }
  signIn("a");
  // ---- a yes that comes late: what was written to the demo is answered by it, also what waits there
  await ev(`(localStorage.setItem("lp-agent", "claude"), true)`);
  for (const how of ["as it ends", "stopped"]) {
    await ev(`(localStorage.removeItem("sb-linux-may"), true)`);
    site.hold = new Promise((r) => (release = r));
    const t = `t=late${++loads}`; site.asked.length = 0;
    await send("Page.navigate", { url: `${PROD}/agents/?speed=1&ui=next&chat&${t}` });
    if (!(await until(`location.search.endsWith('${t}') && ${READY}`, 30000))) throw new Error("the page wasn't drawn: a late yes");
    await sleep(1200); await newChat();
    await say("show me the demo"); await say("queued for demo", "send-now");
    const d0 = await chat();
    release(); site.hold = null;
    await until(BUTTON, 5000); await sleep(300);
    const d1 = await chat();
    if (how === "stopped") await ev(`(document.getElementById("stop").click(), true)`);
    ok("LO-late", d0.demo && d0.busy && /queued for demo\s+Queued/.test(d0.log) && /scripted demo/.test(d1.who), `a yes while the demo answers, another message waiting for it (${how}): the chat is still the demo's`, { d1, d0 });
    const quiet = await until(`!/Queued/.test(document.getElementById("log").innerText) && document.getElementById("stop").hidden`, 60000);
    ok("LO-late-went", quiet && !said().length && !site.asked.some((a) => a.includes("/linux/frame")), "...it answers what waits there too, and nothing goes to Claude", { said: said(), frames: site.asked.filter((a) => a.includes("/linux/frame")), end: await chat() });
    const d2 = await chat();
    ok("LO-late-after", (d2.log.match(/scripted|canned/gi) ?? []).length >= 1 && await until(`/in your browser/.test(document.getElementById('who').textContent)`, 3000), "...then the chat says who answers next", d2);
  }
  await ev(`(localStorage.removeItem("lp-agent"), true)`);
  // ---- an agent chosen, and nothing sent yet, as the no comes
  site.may = () => ({ may: true }); site.hold = new Promise((r) => (release = r));
  await open(PROD, { held: true }); await newChat();
  await ev(`(document.getElementById('who').click(), true)`);
  await until(`!!document.querySelector('.lp-dlg .lp-agent')`, 3000);
  await ev(`([...document.querySelectorAll('.lp-dlg .lp-agent')].find((b) => b.querySelector('b')?.textContent === 'Codex')?.click(), true)`); await sleep(200);
  await ev(`([...document.querySelectorAll('.lp-dlg .lp-opt')].find((b) => /in your browser/.test(b.textContent))?.click(), true)`); await sleep(300);
  const c0 = await chat();
  site.may = () => ({ may: false }); release(); site.hold = null;
  await until(`!${BUTTON}`, 5000); await sleep(300);
  await say("words for Codex");
  const c1 = await chat();
  ok("LO-chosen", /Codex in your browser/.test(c0.who) && c1.hint === "Codex can't be used here now, so nothing is sent." && !c1.demo && !c1.busy && c1.turns === 0 && c1.box === "words for Codex", "Codex chosen in a new chat, nothing sent yet, as the site says no: Codex can't be used there, and no scripted answer comes", { c0, c1 });
  await ev(`(localStorage.removeItem("lp-agent"), true)`);
  // ---- the chooser open as the no comes; and one before anything was chosen: Send leads to it
  site.may = () => ({ may: true });
  await fresh();
  const p0 = await chat();
  await say("who answers this");
  ok("LO-pick", p0.send !== "true" && p0.hint === "" && await until(`document.querySelectorAll('.lp-dlg .lp-agent').length === 3`, 3000), "no agent chosen yet: nothing says to connect one, and Send opens the chooser", p0);
  site.hold = new Promise((r) => (release = r)); site.may = () => ({ may: false });
  await open(PROD, { held: true }); await newChat();
  await ev(`(document.getElementById('who').click(), true)`);
  const kept = `Object.keys(localStorage).filter((k) => k.startsWith("lp-chat-")).length`, had = await ev(kept);
  const cards = await until(`document.querySelectorAll('.lp-dlg .lp-agent').length === 3`, 3000);
  await ev(`(window.card = document.querySelector('.lp-dlg .lp-agent'), true)`);
  release(); site.hold = null;
  await until(`!${BUTTON}`, 5000); await sleep(200);
  await ev(`(card.click(), [...document.querySelectorAll('.lp-dlg .lp-opt')].find((b) => /in your browser/.test(b.textContent))?.click(), true)`);
  ok("LO-chooser", cards && await ev(`!document.querySelector('.lp-dlg') && localStorage.getItem('lp-agent') === null && ${kept} === ${had}`) && nothing(await offers()), "the chooser open as the site says no: it goes, and nothing can be chosen in it", await ev(`document.querySelector('.lp-dlg')?.innerText ?? localStorage.getItem('lp-agent')`));
  site.frame = "<!doctype html><p>stand-in frame</p>";
  // ---- signed out
  site.may = () => ({ may: true });
  await open(PROD); await until(BUTTON, 5000);
  signIn(null);
  await open(PROD);
  ok("LO-out", nothing(await offers()) && tokenAsks().length === 0 && await ev(`localStorage.getItem('sb-linux-may') === null`), "signed out: not offered, not asked, and the yes forgotten", { o: await offers(), asked: site.asked });
  // ---- DEV: its own Linux origin
  signIn("a");
  await open(DEV); await until(BUTTON, 5000);
  await ev(`(document.getElementById('lp-term-btn').click(), true)`);
  for (let i = 0; i < 60 && !site.asked.includes("https://linux-dev.sagebrush.space/linux/frame"); i++) await sleep(50);
  ok("LO-dev", site.asked.includes("https://linux-dev.sagebrush.space/linux/frame") && !site.asked.some((a) => a.includes("//linux.sagebrush.space")), "DEV: its own Linux origin, never production's", site.asked);
  // ---- the classic page
  await open(PROD); await until(BUTTON, 5000);
  await open(PROD, { ui: "classic" });
  ok("LO-classic", !(await ev(BUTTON)) && tokenAsks().length === 0, "the classic page: neither asks nor offers", site.asked);
  ok("LO-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL " + (e?.stack ?? e));
  fails++;
} finally {
  chrome.kill("SIGKILL"); server?.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} passed`);
process.exit(fails ? 1 : code);
