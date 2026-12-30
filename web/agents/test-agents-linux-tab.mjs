// ci: web-artifacts.1 order=27 runner=bun chrome
// One Linux in a browser (page/linux-tab.ts): two tabs of the Agents page at its real address, its files from this checkout's
// build, the site's answers and a stand-in for the Linux frame from here (Chrome's Fetch interception; nothing goes out).
// Checked, by what each tab shows and what each frame is given:
//   - a tab whose Linux is in another tab: the page is all there, a message stays in the box, with where Linux is and "Use it
//     here" beside Send, the terminal out of sight; >_ says it too; no frame is made for it;
//   - two agents at work at once in one tab, in two chats, one frame;
//   - "Use it here": the other tab's Linux is asked to write its disk and end, its frame goes, then this tab may; what was in the
//     box is sent as the person sends it; the other tab says where Linux is now, and can have it back;
//   - an agent at work in the other tab: the person is asked first, by its name; Cancel changes nothing;
//   - the other tab doesn't answer, or its disk can't be written: nothing is taken, its agent works on, and that is said;
//   - a tab of another account is never asked, nor answers;
//   - that tab closed: this one has Linux again by itself;
//   - a message sent in both at the same moment: one frame is given it, the other tab says that nothing was sent, with Retry.
//   - a frame from before Linux could be given up (it says nothing of its memory, and refuses "leave"): it keeps no tab from
//     having one of its own, at once, and goes at once; at a computer's window and a phone's, as is the frame of today.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=/usr/bin/chromium bun web/agents/test-agents-linux-tab.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { agentsPagePolicy } from "../csp-policy.mts";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { toBlank } from "../test-deadline.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const PROD = "https://sagebrush.space";
// (asked: what the frames were given, "TAB words"; frame: each its tab's, told by the page's own ?t=)
const site = { asked: [], keeps: false, older: false, late: [] };
// (the stand-in: answers a turn "frame: " and its words, but one that begins with "wait"; asked to leave, says so, or that it can't: "stopped", after
//  its turns were)
const SPEAKS = `<!doctype html><script>
const at = new Map(), heard = (text) => fetch("/said?" + encodeURIComponent(text)).then((r) => r.text()).catch(() => "");
addEventListener("message", (e) => { const p = e.ports[0]; if (!p) return; p.postMessage({ tells: { steers: true } }); if (!OLDER) p.postMessage({ memory: { sizes: [1024], asked: 0, runs: null } }); p.postMessage({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } });
  p.onmessage = async ({ data: { turn: t, leave, terminal, interrupt } }) => {
    if (terminal) return void heard("terminal");
    if (interrupt) return void heard("interrupt");
    if (leave && OLDER) { await heard("leave"); return p.postMessage({ refused: { why: "unknown message" } }); }
    if (leave) {
      const how = await heard("leave");
      if (how === "stopped") for (const [id, say] of at) { at.delete(id); say({ type: "turn_finished", outcome: "interrupted" }); }
      return p.postMessage({ left: { ok: how === "ok" } });
    }
    if (!t) return;
    void heard(t.agent + ": " + t.prompt);
    // (a browser that keeps nothing of Linux's, and a sign-in there)
    if (t.prompt.startsWith("no room")) { p.postMessage({ lasts: { on: false } }); p.postMessage({ status: { text: "Sign in", frac: null, short: "Claude Code: sign in" } }); }
    const say = (draft) => p.postMessage({ event: { turn: t.id, draft } });
    say({ type: "turn_started" });
    if (!t.prompt.startsWith("wait")) { say({ type: "message_revised", message: "m", revision: 1 }); say({ type: "text_delta", message: "m", revision: 1, text: "frame: " + t.prompt }); say({ type: "turn_finished", outcome: "completed" }); }
    else at.set(t.id, say);
  }; });
parent.postMessage({ hello: { v: 1 } }, "*");
</` + `script>`;

const profile = mkdtempSync(join(tmpdir(), "sb-agents-linux-offer-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  let n = 0;
  const exceptions = [];
  async function answer({ requestId, request }, send) {
    const u = new URL(request.url);
    const give = (status, type, body, headers = {}) => send("Fetch.fulfillRequest", { requestId, responseCode: status, responseHeaders: Object.entries({ "content-type": type, ...headers }).map(([name, value]) => ({ name, value })), body: Buffer.from(body).toString("base64") });
    const json = (status, v) => give(status, "application/json", JSON.stringify(v), { "cache-control": "no-store" });
    if (u.origin === "https://linux.sagebrush.space") {
      const said = u.pathname === "/said" ? decodeURIComponent(u.search.slice(1)) : u.pathname;
      site.asked.push(said);
      if (said === "/linux/frame") await sleep(site.late.shift() ?? 0);
      return give(200, u.pathname === "/said" ? "text/plain" : "text/html", u.pathname === "/said" ? (said === "leave" && site.keeps || "ok") : SPEAKS.replaceAll("OLDER", String(site.older)), { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" });
    }
    if (u.origin !== PROD) return send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    if (u.pathname === "/api/share/me") return json(200, { account_id: "a", name: "Person a", email: "a@example.com" });
    if (u.pathname === "/api/relay/token") return json(200, { may: true });
    if (u.pathname.startsWith("/api/") || u.pathname.startsWith("/auth/")) return json(404, null);
    const r = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), type = r.headers.get("content-type") ?? "application/octet-stream";
    const policy = u.pathname === "/agents/" ? { "content-security-policy": agentsPagePolicy().replace("script-src ", "script-src 'unsafe-inline' ") } : {};
    return give(r.status, type, new Uint8Array(await r.arrayBuffer()), { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", ...policy });
  }
  /** A tab of this browser: its page's DevTools, the site answered from here. */
  async function tab(target) {
    const cdp = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
    await new Promise((r) => (cdp.onopen = r));
    let n = 0;
    const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
    cdp.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
      if (m.method === "Fetch.requestPaused") void answer(m.params, send).catch((err) => console.log("  (request failed:", m.params.request.url, String(err), ")"));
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
    return { send, ev, until };
  }
  const READY = `document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.querySelector('#acctslot')`;

  const list = () => fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json());
  /** The page in a tab, with what the test does there. */
  const page = async (target) => {
    const t = await tab(target), { send, ev, until } = t;
    // (every tab of a headless browser counts as looked at: none is held back)
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    Object.assign(t, {
      load: async () => { const q = `t=${++n}`; await send("Page.navigate", { url: `${PROD}/agents/?speed=20&ui=next&chat&${q}` }); if (!(await until(`location.search.endsWith('${q}') && ${READY} && !!document.getElementById('lp-term-btn')`, 30000))) throw new Error("the page wasn't drawn"); await sleep(1200); },
      chat: async () => { await ev(`(document.getElementById('new').click(), true)`); await sleep(300); if (await ev(`!!document.querySelector(".new-menu")`)) await ev(`([...document.querySelectorAll(".new-menu button")].find((b) => /In this browser/.test(b.textContent)).click(), true)`); await sleep(200); },
      type: async (text) => {
        if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
          const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
          for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
          await until(`!!document.querySelector("#editor textarea")`, 5000);
        }
        await ev(`(document.querySelector("#editor textarea").focus(), true)`);
        await send("Input.insertText", { text }); await sleep(80);
      },
      press: (id) => ev(`(document.getElementById(${JSON.stringify(id)}).click(), true)`),
      say: async (text) => { await t.type(text); await t.press("send"); await sleep(400); },
      at: () => ev(`(() => { const h = document.getElementById('send-hint'), d = document.getElementById('lp-tab'); return { who: document.getElementById('who').textContent.trim(), log: document.getElementById('log').innerText, box: document.getElementById('editor').innerText.trim(), hint: h.hidden ? "" : document.getElementById('send-hint-text').textContent, act: h.hidden || !h.checkVisibility() ? "" : document.getElementById('send-hint-act').textContent, asks: d?.open ? d.querySelector('p').textContent : "", frame: !!document.querySelector('.lp-panel iframe'), panel: !!document.querySelector('#host-term')?.checkVisibility(), body: document.body.innerText }; })()`),
      answer: (yes) => ev(`([...document.querySelectorAll('#lp-tab button')].at(${yes ? -1 : 0}).click(), true)`),
    });
    return t;
  };
  const A = await page(targets.find((t) => t.type === "page"));
  await A.load();
  await A.ev(`(localStorage.setItem("lp-agent", "claude"), true)`);
  await A.load();
  const another = async () => { const { targetId } = await A.send("Target.createTarget", { url: "about:blank" }); const t = await page((await list()).find((x) => x.id === targetId)); t.id = targetId; return t; };
  const HINT = "Linux is open in another tab of this browser.", USE = "Use it here";
  const given = (words, ms = 6000) => (async () => { for (let t = Date.now(); Date.now() - t < ms; await sleep(50)) if (site.asked.includes(words)) return true; return false; })();
  const hint = (t, on = true) => t.until(`document.getElementById('send-hint').hidden === ${!on}`, 6000);
  const brief = (x) => ({ ...x, log: x.log.slice(-200), body: x.body.slice(-300) });
  const frames = () => site.asked.filter((x) => x === "/linux/frame").length;

  // ---- one tab has it; the other is all there but for that
  const B = await another();
  await B.load(); await B.chat();
  ok("LT-free", !(await B.at()).hint, "Linux in no tab yet: a second tab offers Claude as ever", brief(await B.at()));
  await A.chat(); await A.say("hello from A");
  ok("LT-first", await given("claude: hello from A") && await A.until(`document.getElementById('log').innerText.includes("frame: hello from A")`, 5000), "the first tab that sends has Linux, and answers");
  await hint(B);
  let b = await B.at();
  ok("LT-elsewhere", b.hint === HINT && b.act === USE && /in another tab/.test(b.who) && !b.frame && !b.panel, "the other says so beside Send, with Use it here, before anything is sent there and with no terminal open", brief(b));
  await B.say("for Claude, from B");
  b = await B.at();
  ok("LT-box", b.box === "for Claude, from B" && !b.log.includes("from B") && b.hint === HINT && !b.frame && frames() === 1, "a message there stays in the box, and no frame is made", brief(b));
  await B.press("lp-term-btn");
  await B.until(`!!document.getElementById('lp-tab')?.open`, 3000); b = await B.at();
  await B.answer(false); await sleep(200);
  ok("LT-terminal", b.asks === HINT && (await B.at()).hint === HINT && !site.asked.includes("leave"), "its >_ says the same and asks; Cancel: nothing changes", brief(b));

  // ---- two agents at once in one tab
  await A.chat(); await A.say("wait for Claude");
  await A.ev(`(localStorage.setItem("lp-agent", "codex"), true)`); await A.chat(); await A.say("wait for Codex");
  await A.chat(); await A.say("a third chat");
  ok("LT-two", await given("claude: wait for Claude") && await given("codex: wait for Codex") && await given("codex: a third chat") && frames() === 1 && !site.asked.includes("interrupt"), "two agents at work at once in one tab, in two chats, and a third answers: one Linux", site.asked);

  // ---- an agent at work there: asked first
  await B.press("send-hint-act");
  await B.until(`!!document.getElementById('lp-tab')?.open`, 6000); b = await B.at();
  ok("LT-working", /^(Claude and Codex|Codex and Claude) are at work in the other tab\. Using Linux here stops them/.test(b.asks) && !site.asked.includes("leave"), "agents at work in the other tab: said first, by their names, and nothing is stopped yet", b.asks);
  await B.answer(false); await sleep(500);
  ok("LT-cancel", (await B.at()).hint === HINT && !site.asked.includes("leave") && (await A.at()).frame, "...Cancel: they work on");

  // ---- its disk can't be written; it doesn't answer: nothing taken
  await B.press("send-hint-act"); await B.until(`!!document.getElementById('lp-tab')?.open`, 6000);
  await A.chat(); await A.say("wait, begun since"); await given("codex: wait, begun since");
  await B.ev(`(document.getElementById("lp-tab").dataset.first = "1", true)`); await B.answer(true);
  ok("LT-since", await B.until(`!!document.getElementById('lp-tab')?.open && !document.getElementById('lp-tab').dataset.first`, 6000) && !site.asked.includes("leave"), "another began while the question stood: the yes was for the others, so it's asked again, and nothing is stopped", brief(await B.at()));
  await B.answer(false); await sleep(300);
  site.keeps = "keep";
  await B.press("send-hint-act"); await B.until(`!!document.getElementById('lp-tab')?.open`, 6000); await B.answer(true);
  ok("LT-kept", await given("leave") && await B.until(`document.body.innerText.includes("The other tab couldn't save Linux's disk, so Linux stays there.") && !/stopped there/.test(document.body.innerText)`, 6000) && (await B.at()).hint === HINT && !(await B.at()).frame && (await A.at()).frame && !(await A.at()).hint, "its disk can't be written: Linux stays there, and that is said", [brief(await B.at()), brief(await A.at())]);
  await A.chat(); await A.say("on it goes");
  ok("LT-kept-on", await given("codex: on it goes"), "  ...and that tab goes on as before");
  site.keeps = "stopped"; site.asked.length = 0;
  await B.press("send-hint-act"); await B.until(`!!document.getElementById('lp-tab')?.open`, 6000); await B.answer(true);
  ok("LT-kept-stopped", await given("leave") && await B.until(`/couldn't save Linux's disk, so Linux stays there\\. (Claude and Codex|Codex and Claude) were stopped there: press Retry in that tab\\./.test(document.body.innerText)`, 6000) && (await A.at()).frame && !(await B.at()).frame, "saved once, but not after the agents were stopped: Linux stays there, and that they were stopped is said", [brief(await B.at()), brief(await A.at())]);
  await A.chat(); await A.say("wait again"); await given("codex: wait again");
  site.keeps = false; site.asked.length = 0;
  await A.ev(`(window.__post = BroadcastChannel.prototype.postMessage, BroadcastChannel.prototype.postMessage = function (m) { if (this.name !== "sagebrush-linux-tab") return window.__post.call(this, m); }, true)`);
  await B.press("send-hint-act");
  ok("LT-silent", await B.until(`document.body.innerText.includes("The other tab doesn't answer. Close it, or go to it, then press Use it here again.")`, 9000) && (await B.at()).hint === HINT && !(await B.at()).frame && (await A.at()).frame && !site.asked.includes("leave"), "it doesn't answer: nothing is taken from it, ever, and that is said", brief(await B.at()));
  await A.ev(`(BroadcastChannel.prototype.postMessage = window.__post, true)`);

  // ---- a tab of another account
  const other = await A.ev(`new Promise((r) => { const c = new BroadcastChannel("sagebrush-linux-tab"), got = []; c.onmessage = (e) => got.push(e.data); c.postMessage({ ask: "x1", of: "b", what: "stop" }); setTimeout(() => { c.close(); r(got.filter((m) => m.to === "x1").length); }, 800); })`);
  ok("LT-account", other === 0 && !site.asked.includes("leave") && (await A.at()).frame, "asked by a tab of another account: no answer, and nothing ended", other);

  // ---- Use it here
  await B.press("send-hint-act"); await B.until(`!!document.getElementById('lp-tab')?.open`, 6000); await B.answer(true);
  ok("LT-use", await given("leave") && await hint(B, false) && await hint(A), "Stop and use it here: this tab may, and the other says where Linux is now", [brief(await B.at()), brief(await A.at())]);
  const a = await A.at();
  ok("LT-gave", !a.frame && a.hint === HINT && a.act === USE && /Linux is open in another tab now\./.test(a.body), "  ...its frame is gone, and it can have it back", brief(a));
  ok("LT-box-kept", (await B.at()).box === "for Claude, from B" && !site.asked.some((x) => x.endsWith("from B")), "  ...what was in the box is there still, not sent by itself", brief(await B.at()));
  await B.press("send");
  ok("LT-box-sent", await given("claude: for Claude, from B") && await B.until(`document.getElementById('log').innerText.includes("frame: for Claude, from B")`, 5000), "  ...sent, it's answered here", site.asked);
  site.asked.length = 0;
  await A.press("lp-term-btn"); await A.until(`!!document.getElementById('lp-tab')?.open`, 3000); await A.answer(true);
  ok("LT-back", await given("terminal", 9000) && site.asked.includes("leave") && (await A.at()).panel && await hint(B), "and back, from >_: no agent at work, so it isn't asked twice, and the terminal is shown", [site.asked, brief(await A.at())]);

  // ---- a tab that only waits is put to sleep, as a phone does, and the one that has it is loaded again
  await B.ev(`(window.__ticks = 0, setInterval(() => window.__ticks++, 50), true)`);
  await B.send("Emulation.setFocusEmulationEnabled", { enabled: false }); await A.send("Page.bringToFront"); await sleep(300);
  await B.send("Page.setWebLifecycleState", { state: "frozen" }); await sleep(300);
  const t0 = await B.ev("window.__ticks"); await sleep(600); const asleep = t0 === await B.ev("window.__ticks");
  await A.load(); await A.chat(); site.asked.length = 0; await A.say("after the reload");
  ok("LT-asleep", asleep && await given("codex: after the reload") && !(await A.at()).hint, "a tab asleep that waited for Linux doesn't hold it: loaded again, the one that had it has it at once", [asleep, site.asked, brief(await A.at())]);
  await B.send("Page.setWebLifecycleState", { state: "active" }); await B.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  ok("LT-awake", await hint(B), "  ...awake again, that one says where Linux is", brief(await B.at()));

  // ---- the tab that has it goes; then both at the same moment
  await A.send("Page.navigate", { url: "about:blank" });
  ok("LT-closed", await hint(B, false), "the tab that has it is closed: this one may, by itself", brief(await B.at()));
  await A.load(); await A.chat(); await B.chat();
  site.asked.length = 0;
  await A.type("both, from A"); await B.type("both, from B");
  await Promise.all([A.press("send"), B.press("send")]);
  await sleep(3500);
  const both = [await A.at(), await B.at()], got = site.asked.filter((x) => /: both, from [AB]$/.test(x)), lost = both.find((x) => /so nothing was sent/.test(x.log)), won = both.find((x) => /frame: both, from/.test(x.log));
  ok("LT-both", got.length === 1 && !!lost && !!won && lost !== won && lost.hint === HINT && !lost.frame && /Retry/.test(lost.log), "a message in both at the same moment: exactly one goes, the other tab says that nothing was sent, with Retry", [got, both.map(brief)]);

  // ---- each frame at each size: one from before Linux could be given up, and today's
  const blank = async () => { for (const t of [A, B]) await toBlank(t.send); site.asked.length = 0; };
  const sized = async (t, phone) => { await t.send("Emulation.setDeviceMetricsOverride", phone ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false }); await t.send("Emulation.setTouchEmulationEnabled", { enabled: phone, maxTouchPoints: 5 }); };
  const answers = (t, words) => t.until(`document.getElementById('log').innerText.includes("frame: ${words}")`, 6000), mark = (t) => t.ev(`sessionStorage.getItem("lp-sign-in-open")`);
  for (const phone of [false, true]) {
    const at = phone ? "-phone" : "", on = phone ? "a phone" : "a computer";
    await blank(); for (const t of [A, B]) await sized(t, phone);
    site.older = true;
    await A.load(); await A.chat(); await B.load(); await B.chat();
    await A.say("old, A"); const first = await answers(A, "old, A");
    await sleep(300); const free = await B.at(), from = Date.now();
    await B.say("old, B"); const second = await answers(B, "old, B"), ms = Date.now() - from;
    await A.say("on, A"); const goes = await answers(A, "on, A");
    ok("LT-older" + at, first && !free.hint && second && ms < 5000 && goes && frames() === 2 && !site.asked.includes("leave") && !/couldn't save/.test((await B.at()).body), `a frame that can't give Linux up, on ${on}: another tab has one of its own at once, the first goes on, and nobody is told that a disk couldn't be saved`, [first, free.hint, second, ms, goes, site.asked, brief(await B.at())]);
    await B.press("lp-term-btn"); await sleep(300); b = await B.at();
    ok("LT-older-terminal" + at, !b.asks && b.panel && await given("terminal"), "  ...its terminal too, without a question", brief(b));
    await A.say("no room"); await answers(A, "no room");
    ok("LT-older-mark" + at, (await mark(A)) === null, "  ...its sign-in open: no mark that opens an empty terminal after a reload", await mark(A));
    await A.ev(`(dispatchEvent(new CustomEvent("sb-hosts-forgotten", { detail: "out" })), true)`);
    const gone = await A.until(`!document.querySelector("iframe[src*='/linux/frame']")`, 2000);
    ok("LT-older-out" + at, gone && !site.asked.includes("leave") && !/closed before it could say/.test((await A.at()).body), "  ...signed out: it goes at once, with no word of what may be missing", [gone, site.asked, brief(await A.at())]);
    // (the browser frees A's lock 400 ms after A lets go of it, and B doesn't look by itself: it has to hear of it)
    await blank(); await B.load(); await B.chat(); await B.ev(`(window.__every = window.setInterval, window.setInterval = (f, ms, ...r) => (ms === 2000 ? 0 : window.__every(f, ms, ...r)), true)`);
    await A.load(); await A.chat();
    await A.ev(`(() => { const p = LockManager.prototype, ask = p.request; p.request = function (n, o, f) { return ask.call(this, n, o, async (l) => { const r = await f(l); if (l) await new Promise((z) => setTimeout(z, 400)); return r; }); }; return true; })()`);
    const [told] = await Promise.all([hint(B), A.say("old, slow lock")]); await answers(A, "old, slow lock");
    const soon = await B.until(`document.getElementById('send-hint').hidden`, 1200); await B.say("old, B again");
    ok("LT-older-freed" + at, told && soon && await answers(B, "old, B again"), "  ...the browser takes a moment to free what the first let go of: the other hears of it then, not at its next look", [told, soon, brief(await B.at())]);
    // (A's frame loads slowly, B's is there first, and B has Linux only once A's is ready: B keeps nobody from it either)
    await blank(); await A.load(); await A.chat(); await B.load(); await B.chat(); site.late = [700, 0];
    // (at the same moment: before A's word that it has Linux is heard in B)
    await A.ev(`(window.__post = BroadcastChannel.prototype.postMessage, BroadcastChannel.prototype.postMessage = () => {}, true)`);
    await A.press("lp-term-btn"); await sleep(200); await B.press("lp-term-btn");
    await A.ev(`(BroadcastChannel.prototype.postMessage = window.__post, true)`); await sleep(2500);
    const both = [await A.at(), await B.at()].map((x) => x.frame); await A.load(); await A.chat(); await sleep(500);
    const again = await A.at(); await A.say("old, once more");
    ok("LT-older-both" + at, both.every(Boolean) && !again.hint && await answers(A, "old, once more"), "  ...opened in two tabs at the same moment, neither keeps the other from it after", [both, again.hint, site.asked, brief(await A.at())]);
    site.older = false; await blank();
    await A.load(); await A.chat(); await A.say("new, A"); await answers(A, "new, A"); await B.load(); await B.chat();
    const says = await hint(B);
    site.keeps = "keep"; await B.press("send-hint-act");
    const stays = await B.until(`document.body.innerText.includes("The other tab couldn't save Linux's disk, so Linux stays there.")`, 6000) && (await A.at()).frame && !(await B.at()).frame;
    site.keeps = false; await B.press("send-hint-act");
    const moved = await hint(B, false) && await hint(A) && !(await A.at()).frame;
    ok("LT-newer" + at, says && stays && moved && site.asked.filter((x) => x === "leave").length === 2, `today's frame, on ${on}: one tab at a time; a disk that can't be saved stays where it is, and that is said; saved, Linux goes over`, [says, stays, moved, site.asked]);
    await B.say("no room"); await answers(B, "no room");
    ok("LT-newer-mark" + at, (await mark(B)) === (phone ? "1" : null), `  ...its sign-in open: ${phone ? "a reload opens it again" : "nothing to open again"}`, await mark(B));
  }
  await blank(); for (const t of [A, B]) await sized(t, false);

  // ---- a browser that keeps nothing of Linux's: said in sight, once in each chat, and at the sign-in; and no other tab takes it away
  await B.send("Page.navigate", { url: "about:blank" }); await A.load(); await A.chat();
  const LINE = "This browser gives Linux no room to keep its files", lines = async () => (await A.at()).log.split(LINE).length - 1, answered = (words) => A.until(`document.getElementById('log').innerText.includes("frame: ${words}")`, 6000);
  await A.say("no room"); const one = await answered("no room") && await lines();
  await A.say("the same chat"); const two = await answered("the same chat") && await lines();
  await A.chat(); await A.say("another chat"); const three = await answered("another chat") && await lines();
  ok("LT-not-kept", one === 1 && two === 1 && three === 1, "this browser keeps nothing of Linux's: each chat says so in sight, once", [one, two, three, brief(await A.at())]);
  const trust = await A.ev(`document.querySelector(".lp-trust").textContent`);
  ok("LT-not-kept-sign-in", trust.includes("so your Claude sign-in lasts only until this page is closed or loaded again.") && !/is kept/.test(trust), "  ...and the words at the sign-in don't say that it's kept", trust);
  await B.load(); await B.chat(); await hint(B); site.asked.length = 0;
  await B.press("send-hint-act");
  const refused = await B.until(`document.body.innerText.includes("The other tab couldn't save Linux's disk, so Linux stays there.")`, 6000);
  await A.say("still here");
  ok("LT-not-kept-stays", refused && !site.asked.includes("leave") && (await B.at()).hint === HINT && !(await B.at()).frame && await answered("still here"), "  ...Use it here in another tab: refused in words, nothing ended, and the first goes on", [refused, site.asked, brief(await B.at()), brief(await A.at())]);

  // ---- a browser without Web Locks (a page over plain http): no other tab can be known, and Linux starts all the same
  const C = await another();
  await C.send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(Navigator.prototype, "locks", { configurable: true, get: () => undefined })` });
  await C.load(); await C.chat(); await C.ev(`(document.dispatchEvent(new Event("visibilitychange")), dispatchEvent(new Event("focus")), true)`); await sleep(300);
  const c = await C.at(); site.asked.length = 0;
  await C.say("no locks here");
  const went = await C.until(`document.getElementById('log').innerText.includes("frame: no locks here")`, 6000);
  // (longer than what a tab looks at every 2 seconds, and what goes on after 3)
  await sleep(3500);
  await C.say("and once more");
  const again = await C.until(`document.getElementById('log').innerText.includes("frame: and once more")`, 6000), said = site.asked.filter((x) => /: (no locks here|and once more)$/.test(x));
  ok("LT-no-locks", await C.ev("navigator.locks === undefined") && !c.hint && went && again && said.length === 2 && frames() === 1 && !(await C.at()).hint && exceptions.length === 0, "no Web Locks: no other tab is told of, Linux starts here, and each message goes once", [c.hint, went, again, site.asked, exceptions.slice(0, 2), brief(await C.at())]);
  ok("LT-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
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
