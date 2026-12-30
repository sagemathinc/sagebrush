// ci: web-artifacts.1 order=24 runner=bun chrome
// Who the Agents page offers Claude and Codex in the browser to (workspace/linux-may.ts, page/state.ts): the page at its
// real addresses, https://sagebrush.space and https://dev.sagebrush.space, its files from this checkout's build and the
// site's answers from here (Chrome's Fetch interception; nothing goes out, no name resolves), under its real policy.
// Checked, by what the page shows (>_ beside the header's status, the status's chooser, the new chat's menu) and asks for:
//   - an account that may: offered once the site says so, from the first moment of the next load; the frame is its own
//     deployment's Linux origin, which the page's policy lets through;
//   - one that may not, one signed out, a site without the route: not a word of it; the open models are there;
//   - one the site says isn't invited: told so where they'd use it, as whom they're signed in, and whom to ask; never one
//     that may, nor while the answer is on its way or for want of one; and gone from all of the page (an empty chat, Send,
//     the status's words) as soon as it knows that nobody is signed in any more, or somebody else, or can't tell;
//   - a yes taken back: gone at the next load as soon as the site says no, and from its first moment after that;
//   - a yes given to another account in this browser counts for nothing; an error of the site's changes nothing;
//   - a chat Claude in the browser was in never goes to the scripted demo once the account may not: nothing is sent, what
//     waits stays, and it goes on with a yes, for the same account; Try again asks anew, also who is signed in;
//   - what was written before a yes comes is answered by nobody: it stays in the box till the person sends it; an open
//     chooser goes with a no;
//   - a message that waited as the page was loaded again is said to be not sent, with Send and Remove, none goes ahead of it;
//   - another account signed in, or nobody, as this page or its frame hears of it: nothing goes on, and nothing waiting goes;
//   - from a click on Sign out on, in this tab or another, nothing begins and nothing is sent till the site has said who is
//     here after it, however long it takes, also where it fails; nor by an error of the site's once a yes was taken back;
//   - a word to a running turn is said to be delivered once its agent has it, and not sent where it hasn't, also after a reload;
//   - while Claude Code or Codex asks for its sign-in: what the person trusts with it, above the terminal, all of it in
//     sight, on a phone's width too, in a terminal once made as small as it may be (it grows for the while), whatever is
//     said of the other one meanwhile; gone once signed in;
//   - the classic page neither asks nor offers.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=/usr/bin/chromium bun web/agents/test-agents-linux-offer.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
// (out: how it signs out: after how long, or once `held` is over, and whether it does)
const site = { others: [], me: null, may: () => 404, asked: [], hold: null, out: { ms: 0, ok: true, held: null }, frame: "<!doctype html><p>stand-in frame</p>" };
// (a frame that answers, web/workspace/agent-frame-host.ts: each message with "frame: " and its words, but one that begins
//  with "wait" ("wait 3000": it ends then); and "say off WHY" as the real one says that it can't be used. A turn that
//  begins with "wait steer" takes words: each said to be given to the agent, but "no answer" and "say off WHY")
const SPEAKS = `<!doctype html><meta charset="utf-8"><script>
addEventListener("message", (e) => { const p = e.ports[0]; if (!p) return; p.postMessage({ tells: { steers: true } }); p.postMessage({ memory: { sizes: [1024], asked: 0, runs: null } }); p.postMessage({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } });
  const says = (text, short, on) => { p.postMessage({ show: { on } }); p.postMessage({ status: { text, frac: null, short } }); };
  p.onmessage = ({ data: { turn: t, steer: s, leave, terminal } }) => {
    // (its terminal asked for: a sign-in that was open as the page was loaded again is open there again, if the test says so)
    if (terminal) return void fetch("/reopen").then((r) => r.json()).then((to) => { if (to === "none") { return void p.postMessage({ show: { on: false } }); } if (to === "again") { says("Sign in to Claude Code", "Claude Code: sign in", true); p.postMessage({ show: { on: false } }); return void setTimeout(() => says("Sign in to Claude Code", "Claude Code: sign in", true), 300); } if (to) { const [whose, then = whose] = [].concat(to), done = () => says(then + " is signed in", then + " 1.0 · signed in", false); if (!whose) return done(); says("Sign in to " + whose, whose + ": sign in", true); fetch("/signed").then(done); } });
    // (asked to leave: once the test lets it, with the test's answer)
    if (leave) return void fetch("/leave").then((r) => r.json()).then((ok) => p.postMessage({ left: { ok } }), () => {});
    // (what it was given is told to this test first: the page takes the frame away as it hears "off", its requests too)
    const heard = (text) => fetch("/said?" + encodeURIComponent(text)).catch(() => {});
    const offs = (text, told) => { const off = /say off (\\w+)/.exec(text); if (off) void told.then(() => p.postMessage({ off: { why: off[1], text: "Said by the frame: " + off[1] } })); return !!off; };
    if (s) { const told = heard(s.text); if (!offs(s.text, told) && !s.text.startsWith("no answer")) setTimeout(() => p.postMessage({ steered: { turn: s.turn, n: s.n, ok: true } }), 300); return; }
    if (!t) return; const told = heard(t.prompt);
    // ("sign in Codex": as the real frame asks for it, until the test lets it be done)
    const asks = /^sign in (.+)/.exec(t.prompt)?.[1];
    if (asks) {
      says("Sign in to " + asks, asks + ": sign in", true);
      fetch("/others").then((r) => r.json()).then((all) => all.forEach((short) => p.postMessage({ status: { text: short, frac: null, short } })));
      fetch("/signed").then(() => { says(asks + " is signed in", asks + " 1.0 · signed in", false); p.postMessage({ event: { turn: t.id, draft: { type: "turn_finished", outcome: "completed" } } }); });
      return p.postMessage({ event: { turn: t.id, draft: { type: "turn_started" } } });
    }
    const say = (draft) => p.postMessage({ event: { turn: t.id, draft } });
    say({ type: "turn_started" });
    if (t.prompt.startsWith("wait steer")) p.postMessage({ steerable: { turn: t.id, on: true } });
    const ms = /^wait (\\d+)/.exec(t.prompt);
    if (ms) setTimeout(() => say({ type: "turn_finished", outcome: "completed" }), +ms[1]);
    if (!offs(t.prompt, told) && !t.prompt.startsWith("wait")) { say({ type: "message_revised", message: "m", revision: 1 }); say({ type: "text_delta", message: "m", revision: 1, text: "frame: " + t.prompt }); say({ type: "turn_finished", outcome: "completed" }); }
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
  let n = 0;
  const exceptions = [];
  async function answer({ requestId, request }, send) {
    const u = new URL(request.url);
    const give = (status, type, body, headers = {}) => send("Fetch.fulfillRequest", { requestId, responseCode: status, responseHeaders: Object.entries({ "content-type": type, ...headers }).map(([name, value]) => ({ name, value })), body: Buffer.from(body).toString("base64") });
    const json = (status, v) => give(status, "application/json", JSON.stringify(v), { "cache-control": "no-store" });
    if (u.origin === "https://linux.sagebrush.space" || u.origin === "https://linux-dev.sagebrush.space") {
      site.asked.push(u.href);
      if (u.pathname === "/linux/frame") await site.loading;
      if (u.pathname === "/reopen") return give(200, "application/json", JSON.stringify(site.reopen ?? null), { "cross-origin-resource-policy": "cross-origin" });
      if (u.pathname === "/signed") await site.signed;
      if (u.pathname === "/leave") { await site.leaving; return give(200, "application/json", JSON.stringify(site.left ?? true), { "cross-origin-resource-policy": "cross-origin" }); }
      if (u.pathname === "/others") return give(200, "application/json", JSON.stringify(await new Promise((r) => site.others.push(r))), { "cross-origin-resource-policy": "cross-origin" });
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
    if (u.pathname === "/auth/logout" || u.pathname === "/auth/logout-everywhere") {
      site.asked.push(`${request.method} ${u.pathname}`);
      const { ms, ok: done, held } = site.out;
      await sleep(ms);
      if (held) await held;
      if (done) signIn(null);
      site.asked.push(`answered ${u.pathname}`);
      return json(done ? 200 : 503, {});
    }
    if (u.pathname.startsWith("/api/") || u.pathname.startsWith("/auth/")) return json(404, null);
    const r = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), type = r.headers.get("content-type") ?? "application/octet-stream";
    // (the page's own policy, as the site sends it with it; its inline scripts' hashes are in the page's other tests)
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
  const { send, ev, until } = await tab(targets.find((t) => t.type === "page"));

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
  const nothing = (o) => !o.button && !/Claude|Codex|in your browser/.test(o.who) && o.cards.length === 0 && o.popover && o.open;
  const tokenAsks = () => site.asked.filter((a) => / \/api\/relay\/token$/.test(a));

  // ---- one that may not: not a word of it, on either site
  for (const [origin, what, may] of [[PROD, "production, an account that may not", () => ({ may: false })], [PROD, "a site without the route", () => 404], [DEV, "DEV, an account that may not", () => ({ may: false })], [PROD, "an answer that isn't a plain yes", () => ({ may: "true" })]]) {
    signIn("a"); site.may = may;
    await open(origin);
    const o = await offers();
    ok("LO-not", nothing(o), `${what}: no Claude or Codex in the browser anywhere, and the open models offered`, o);
    ok("LO-not-asked", JSON.stringify(tokenAsks()) === JSON.stringify(["GET /api/relay/token"]), "  ...asked once, and never for a token", site.asked);
  }
  // ---- one that isn't invited: told, once the site has said so and not before; nobody else is
  const INVITED = "You're signed in as a@example.com. Claude and Codex in the browser are by invitation for now, and this account isn't invited. To be invited, ask the person who told you about Sagebrush.";
  const START = `document.getElementById("empty-start").innerText.replace(/\\s+/g, " ")`, invites = () => ev(`/invit/i.test(document.body.innerText)`);
  // (SHOTS=FOLDER: pictures of it, to look at, on a phone too)
  const shots = async (name) => {
    if (!process.env.SHOTS) return;
    for (const [w, h, on] of [[1280, 800, "desktop"], [393, 852, "phone"]]) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: w < 500 });
      await sleep(400);
      writeFileSync(join(process.env.SHOTS, `${name}-${on}.png`), Buffer.from((await send("Page.captureScreenshot", {})).data, "base64"));
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  };
  const SAID = `["empty-start", "send-hint", "who-info"].map((id) => document.getElementById(id)?.textContent ?? "").join("\\n")`, NAMED = `/invit|@example/i.test(${SAID})`, again = `(document.getElementById('send-hint-act').click(), true)`;
  const popover = async () => { if (await ev(`document.getElementById("who-info").hidden`)) await ev(`(document.getElementById("who").click(), true)`); await sleep(200); return ev(`document.getElementById("who-info").hidden ? null : document.getElementById("who-info").textContent`); };
  const bySend = () => ev(`document.getElementById("send-hint").textContent`), told = (t) => String(t).includes(INVITED);
  // (who is signed in changes while it is said, `where`: `go` loads that page, and `at` is where its words are)
  const changes = async (where, at, go) => {
    const { targetId: id2 } = await send("Target.createTarget", { url: "about:blank" });
    const second = await tab((await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json())).find((t) => t.id === id2));
    const SIDE = `document.getElementById("acctslot").textContent`, lookedAt = async () => { await sleep(5200); await send("Page.bringToFront"); await ev(`(window.dispatchEvent(new Event("focus")), true)`); };
    // (a yes, then a no at the next load: the words are drawn as what was offered is taken back)
    const start = async () => { signIn("a"); site.down = false; site.may = () => ({ may: true }); await go(); await until(BUTTON, 5000); site.may = () => ({ may: false, invitation: true }); await go(); return until(`document.getElementById(${JSON.stringify(at)}).textContent.includes(${JSON.stringify(INVITED)})`, 6000); };
    const gone = async () => { const quick = await until(`!${NAMED}`, 3000); await sleep(1500); return quick && !(await ev(NAMED)) && !/invit|@example/i.test(await popover()); };
    const s0 = await start(); signIn(null); await lookedAt();
    ok("LO-invite-ended", s0 && await until(`${SIDE} === "Sign in"`, 9000) && await gone(), `${where}: the session ends, and the page is looked at again: nobody is named any more, and nothing said of invitations`, { s0, said: await ev(SAID), side: await ev(SIDE) });
    const s1 = await start();
    await second.send("Page.navigate", { url: `${PROD}/agents/?speed=20&ui=next&chat&t=second${where.length}` });
    await second.until(`location.search.endsWith("t=second${where.length}") && ${READY} && !!document.querySelector('#acctslot .sbacct-btn')`, 30000); await sleep(1000);
    await second.ev(`(document.querySelector('#acctslot .sbacct-btn').click(), [...document.querySelectorAll('#acctslot [role=menuitem]')].find((b) => b.textContent === "Sign out").click(), document.querySelector("dialog.sbacct-ask .sbacct-foot button:last-child")?.click(), true)`);
    const out = await gone(); await lookedAt();
    ok("LO-invite-out-tab", s1 && out && await until(`${SIDE} === "Sign in"`, 9000) && await gone(), `${where}, what was offered taken back at this load: Sign out in another tab takes it away here too, and it stays away as this tab is looked at again`, { s1, out, said: await ev(SAID), side: await ev(SIDE) });
    const s2 = await start(); signIn("b"); await lookedAt();
    ok("LO-invite-other", s2 && await until(`/Person b/.test(${SIDE})`, 15000) && await until(`!/a@example/.test(${SAID})`, 3000), `${where}: somebody else signed in: the one before isn't named any more`, { s2, said: await ev(SAID), side: await ev(SIDE) });
    const s3 = await start(); site.down = true; await lookedAt();
    const none = await gone(); site.down = false;
    ok("LO-invite-unsure", s3 && none && await until(`${SAID}.includes(${JSON.stringify(INVITED)})`, 15000), `${where}: the site can't say who is signed in: nobody is named, till it says so again`, { s3, none, said: await ev(SAID) });
    await send("Target.closeTarget", { targetId: id2 });
    signIn("a"); await send("Page.bringToFront");
  };
  {
    let answered; signIn("a"); site.may = () => ({ may: false, invitation: true }); site.hold = new Promise((r) => (answered = r));
    await open(PROD, { held: true });
    const before = await invites();
    answered(); site.hold = null;
    ok("LO-invite", !before && await until(`${START}.includes(${JSON.stringify(INVITED)})`, 5000) && nothing(await offers()), "an account that isn't invited: nothing of it while the site is asked, then as whom they're signed in, that it's by invitation, and whom to ask", { before, start: await ev(START) });
    await shots("start");
    await send("Emulation.setDeviceMetricsOverride", { width: 393, height: 852, deviceScaleFactor: 1, mobile: true }); await sleep(300);
    ok("LO-invite-phone", await ev(`(() => { const r = document.querySelector("#empty-start > span")?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth && r.height > 0 && document.documentElement.scrollWidth <= innerWidth; })()`), "  ...in sight on a phone");
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    // (another tab of this browser signs out: the address goes with it)
    await ev(`(localStorage.removeItem("sb-hosts-owner"), window.dispatchEvent(new CustomEvent("sb-hosts-forgotten", { detail: "out" })), true)`);
    ok("LO-invite-out", await until(`!/invit|a@example/i.test(${START})`, 3000), "  ...gone as somebody signs out in another tab", await ev(START));
    for (const [what, may, down] of [["500", () => 500], ["429", () => 429], ["a plain no", () => ({ may: false })], ["no such route", () => 404], ["no word of who is signed in", () => ({ may: false, invitation: true }), true]]) {
      site.may = may; site.down = !!down;
      await open(PROD);
      ok("LO-invite-not", !(await invites()), `the site's answer ${what}: nothing of invitations`, await ev(START));
    }
    site.down = false; signIn(null); site.may = () => ({ may: false, invitation: true });
    await open(PROD);
    ok("LO-invite-signed-out", !(await invites()), "signed out: nothing of invitations");
    await shots("signed-out");
    signIn("a");
  }
  await changes("an empty chat", "empty-start", () => open(PROD));
  // ---- one that may: offered as the site says so, then from the start
  site.may = () => ({ may: true });
  let release; site.hold = new Promise((r) => (release = r));
  await open(PROD, { held: true });
  ok("LO-first-wait", !(await ev(BUTTON)), "production, an account that may, the first time here: nothing before the site has said so");
  release(); site.hold = null;
  ok("LO-first", !(await invites()) && await until(BUTTON, 5000) && !(await invites()) && all(await offers()), "  ...then Claude and Codex offered, with no reload", await offers());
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
  site.may = () => ({ may: false, invitation: true }); await reopen(one);
  const inv = await chat();
  ok("LO-chat-invite", !inv.demo && inv.hint === `${NOW} ${INVITED}` && inv.again === "Try again" && await ev(`document.getElementById("who-info").textContent.includes(${JSON.stringify(INVITED)})`), "...an account that isn't invited (any more): that, and whom to ask, by Send", inv);
  await shots("chat");
  // (asked again: nothing from before by Send or in the status's words, opened meanwhile, nor after an error; said again by the site, it is there again)
  {
    let over; site.hold = new Promise((r) => (over = r)); site.may = () => 500;
    const had = [told(await popover()), told(await bySend())];
    await ev(again); await sleep(400);
    const wait = [await popover(), await bySend()];
    over(); site.hold = null; await until(`!/Checking/.test(document.getElementById("send-hint").textContent)`, 5000); await sleep(300);
    const after = [await popover(), await bySend()];
    ok("LO-invite-again", had.every(Boolean) && /Checking whether Claude/.test(wait[1]) && wait.every((t) => t !== null && !/invit|@example/i.test(t)), "...Try again: while the site is asked, nothing of invitations in the status's words nor by Send", { had, wait });
    ok("LO-invite-again-500", after[1].includes(NOW) && after.every((t) => t !== null && !/invit|@example/i.test(t)), "...nor once its answer is an error", after);
    site.may = () => ({ may: false, invitation: true }); await ev(again);
    ok("LO-invite-again-no", await until(`document.getElementById("send-hint").textContent.includes(${JSON.stringify(INVITED)})`, 5000) && told(await popover()), "...and there again in both once the site says so again", { status: await popover(), send: await bySend() });
  }
  await changes("a chat with messages", "send-hint", () => reopen(one));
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
    ok("LO-left", /then this\s+Queued/.test(before.log) && /This page was loaded again while /.test(back.log) && !back.busy && /Not sent/.test(its) && /Send/.test(its) && /Remove/.test(its) && !/Queued/.test(back.log), `loaded again with ${what}, and two messages waiting: the turn says so, the messages that they weren't sent, with Send and Remove`, { before, back, its });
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
  // (another tab's word that doesn't say who it is: the turn goes on, and nothing more goes before the site has said who)
  signIn("a");
  await fresh();
  await say("wait 2500 or so"); await say("behind that one");
  site.hold = new Promise((r) => (release = r));
  await ev(`(new BroadcastChannel("sagebrush-hosts-forget").postMessage("other " + Date.now().toString(36) + " "), true)`);
  await sleep(300);
  const o5 = await chat();
  await until(`document.getElementById("stop").hidden`, 6000); await sleep(1200);
  const o6 = await chat(), s6 = said().includes("behind that one");
  release(); site.hold = null;
  ok("LO-account-asked", o5.busy && !s6 && /behind that one\s+Queued/.test(o6.log) && await until(`document.getElementById("log").innerText.includes("frame: behind that one")`, 6000), "another tab's word that somebody signed in, not who: what waits doesn't go as the turn before it ends, and goes once the site has said that it's the same person, who may", { o5, o6, said: said() });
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
  // ---- it can't be used now: its Linux writes its disk and ends first, out of sight, and only then the page takes the frame away
  const framesNow = () => ev(`JSON.stringify([...document.querySelectorAll(".lp-panel iframe")].map((f) => { const b = f.closest(".lp-panel"); return [getComputedStyle(f).visibility, b.closest("[inert]") !== null]; }))`).then(JSON.parse);
  for (const [what, ms, left] of [["100 ms", 100, true], ["3 s", 3000, true], ["too long", 60_000, true], ["3 s, and it couldn't write it", 3000, false]]) {
    await fresh();
    await say("wait"); const id = await shown();
    await say("words after it");
    await newChat();
    let go; site.leaving = new Promise((r) => (go = r)); site.left = left;
    const t0 = Date.now(), timer = setTimeout(go, ms + 600);
    await say("say off off"); await until(`document.getElementById("log").innerText.includes("Said by the frame: off")`, 3000);
    const kept = await framesNow();
    await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await sleep(100);
    await until(`document.getElementById('send-hint-act').textContent === "Try again"`, 3000);
    await ev(`(document.getElementById('send-hint-act').click(), true)`); await until(BUTTON, 5000);
    // (offered again: the message that waits makes a new frame, which is given nothing before the old one is gone)
    let early = false, both = 0;
    while (Date.now() - t0 < Math.min(ms, 9000)) { early ||= said().includes("words after it"); both = Math.max(both, (await framesNow()).filter(([v]) => v === "visible").length); await sleep(50); }
    const on = await until(`document.getElementById("log").innerText.includes("frame: words after it")`, 9000), took = Date.now() - t0, now = await framesNow();
    const words = await ev(`document.body.innerText.includes("closed before it could say that everything was saved")`);
    clearTimeout(timer); go(); site.leaving = null; site.left = true;
    ok("LO-end", kept.length === 1 && kept[0][0] === "hidden" && kept[0][1] && !early && both <= 1 && on && now.length === 1 && (ms > 10_000 ? took > 9500 && took < 16_000 : true) && words === (!left || ms > 10_000), `its Linux takes ${what}: the frame stays till then, out of sight, what waits goes to a new one only after that${!left || ms > 10_000 ? ", and the person is told that the last moments can be missing" : ""}`, { kept, early, both, on, took, now, words });
  }
  // ---- Linux's page never comes: the message isn't left without a word (its clock's step, a second, made short)
  await fresh();
  await ev(`(() => { const real = window.setInterval; window.setInterval = (f, ms, ...a) => real(f, ms === 1000 ? 40 : ms, ...a); return true; })()`);
  let loadIt; site.loading = new Promise((r) => (loadIt = r));
  await say("are you there");
  const unloaded = await until(`document.getElementById("log").innerText.includes("Linux's page didn't load within 45 seconds.")`, 6000), noFrame = await ev(`!document.querySelector(".lp-panel iframe")`);
  loadIt(); site.loading = null;
  await say("and now");
  ok("LO-load", unloaded && noFrame && await until(`document.getElementById("log").innerText.includes("frame: and now")`, 6000), "Linux's page doesn't load: the turn ends and says so, and the next message has a new one", { unloaded, noFrame, log: (await chat()).log, said: said() });
  // ---- a word to the running turn: the frame asks the site before its agent is given it
  const tag = (words) => ev(`[...document.querySelectorAll("#log .user")].find((u) => u.innerText.includes(${JSON.stringify(words)}))?.querySelector(".tag")?.innerText ?? ""`);
  const NOT_HAD = "Not sent: the turn ended before the agent had it";
  await fresh();
  await say("wait steer"); await sleep(300);
  await say("use metric units"); const way = [await tag("use metric units")];
  await sleep(800); way.push(await tag("use metric units"));
  await say("no answer to this"); await sleep(800); way.push(await tag("no answer to this"));
  const wid = await shown();
  await ev(`__sbChatStore.flush()`); await reopen(wid);
  way.push(await tag("use metric units"), await tag("no answer to this"));
  ok("LO-steer", said().includes("use metric units") && way[1] === "Delivered to the running turn" && /^Steering/.test(way[2]) && way[3] === way[1] && /^Not sent: the agent can't say whether/.test(way[4]), "a word to the running turn: delivered once the frame says that its agent has it, not before; and one it hadn't said anything of as the page was loaded again isn't said to be delivered", way);
  for (const [why, what] of [["out", "401"], ["off", "403"]]) {
    await fresh();
    await say("wait steer"); await sleep(300);
    const w = `use metric units, say off ${why}`, id = await shown();
    await say(w); await sleep(600);
    const now = await tag(w), c = await chat();
    await ev(`__sbChatStore.flush()`); await reopen(id);
    const after = await tag(w);
    ok("LO-steer-not", now === NOT_HAD && c.log.includes(`Said by the frame: ${why}`) && !/Delivered/.test(c.log) && after === NOT_HAD, `...the site answers the frame's question ${what}: the turn ends, and the word is said not to be sent, also after a reload`, { now, after, log: c.log });
    if (why === "out") continue;
    site.asked.length = 0;
    await until(`${BUTTON} && !!([...${act(w, "Send")})`);
    await ev(`(([...${act(w, "Send")})?.click(), true)`);
    ok("LO-steer-send", await until(`document.getElementById("log").innerText.split("Said by the frame: off").length === 3 && !document.getElementById("log").innerText.includes(${JSON.stringify(NOT_HAD)})`) && said().join() === w, "...Send: it goes", { said: said(), tag: await tag(w), now: await chat(), asked: site.asked });
  }
  // ---- a yes taken back stays so: no error of the site's brings it again, in whatever way it is asked
  await fresh();
  await say("wait for it"); await say("behind it");
  const tid = await shown();
  await newChat(); await say("say off off"); await sleep(600);
  await ev(`(document.querySelector('#threads .thread[data-thread="${tid}"]').click(), true)`); await sleep(300);
  site.may = () => 503;
  await ev(`(() => { const now = Date.now; Date.now = () => now() + 31000; dispatchEvent(new Event("online")); return true; })()`); await sleep(2500);
  const e1 = await chat(), asks1 = tokenAsks().filter((x) => x.startsWith("GET")).length;
  await ev(`(document.getElementById('send-hint-act').click(), true)`); await sleep(2500);
  const e2 = await chat(), asks2 = tokenAsks().filter((x) => x.startsWith("GET")).length;
  ok("LO-taken", asks2 > asks1 && [e1, e2].every((c) => c.hint === NOW && /behind it\s+Queued: Claude can't be used here now/.test(c.log)) && !(await ev(BUTTON)) && !said().includes("behind it"), "the frame was told no, then the site answers 503, as the network is back and at Try again: Claude stays gone, and what waits stays", { e1, e2, asks1, asks2, said: said() });
  await ev(`__sbChatStore.flush()`); await reopen(tid);
  const e3 = await chat();
  ok("LO-taken-load", e3.hint === NOW && !(await ev(BUTTON)) && /behind it\s+Queued: Claude can't be used here now/.test(e3.log) && (await ev(`!([...${act("behind it", "Send")}) && !!([...${act("behind it", "Remove")})`)) && !said().includes("behind it"), "...nor at the next load, where what waited is said to wait for Claude", e3);
  site.may = () => ({ may: true });
  await ev(`(document.getElementById('send-hint-act').click(), true)`); await until(BUTTON, 5000); await sleep(3500);
  ok("LO-taken-yes", /^Not sent: the page was closed/.test(await tag("behind it")) && !said().includes("behind it"), "...and with a yes it is the person's to send", { tag: await tag("behind it"), said: said() });
  // ---- Sign out, with a message waiting: from the click on nothing goes, whatever the site still says
  // (Sign out asks first: its question is answered at once)
  const signOut = (t = { ev }, label = "Sign out") => t.ev(`(document.querySelector('#acctslot .sbacct-btn').click(), [...document.querySelectorAll('#acctslot [role=menuitem]')].find((b) => b.textContent === ${JSON.stringify(label)}).click(), document.querySelector("dialog.sbacct-ask .sbacct-foot button:last-child")?.click(), true)`);
  const frames = () => site.asked.filter((x) => x.endsWith("/linux/frame")).length;
  const SUMMARY = "send me a summary";
  const pageGone = async () => { await until(`!window.__here`, 9000); await until(READY, 30000); await sleep(1500); };
  for (const ms of [500, 2500]) {
    signIn("a"); site.out = { ms, ok: true, held: null };
    await fresh();
    await say("wait a while"); await say(SUMMARY);
    const id = await shown();
    await ev(`(window.__here = true)`);
    const was = frames();
    await signOut();
    await sleep(Math.min(ms, 1500) - 200);
    const during = await chat().catch(() => null);
    await pageGone();
    ok("LO-sign-out", site.asked.includes("answered /auth/logout") && !said().includes(SUMMARY) && frames() === was && (ms < 1000 || (during && !during.busy && during.log.includes("Queued: Claude can't be used here now"))) && !(await ev(BUTTON)), `Sign out, answered after ${ms} ms, a message waiting: the turn ends, no frame is made again and the message isn't sent`, { during, said: said(), frames: frames() - was });
    signIn("a"); await reopen(id);
    ok("LO-sign-out-in", await until(BUTTON, 5000) && /^Not sent/.test(await tag(SUMMARY)) && !said().includes(SUMMARY), "...signed in again: it is there, not sent, for the person to send", { tag: await tag(SUMMARY), said: said() });
  }
  // (one that fails: the site still has them, and says so after it; what it said before counts for nothing)
  for (const may of [503, 200]) {
    signIn("a"); site.may = () => ({ may: true }); site.out = { ms: 800, ok: false, held: null };
    await fresh();
    await say("wait a while"); await say(SUMMARY);
    const id = await shown();
    await ev(`(window.__here = true)`);
    await signOut();
    await sleep(500);
    if (may !== 200) site.may = () => may;
    await pageGone(); await reopen(id);
    const c = await chat(), there = await ev(BUTTON), t = await tag(SUMMARY);
    ok("LO-sign-out-failed", site.me !== null && !said().includes(SUMMARY) && (may === 200 ? there && /^Not sent/.test(t) : !there && c.hint === NOW && /can't be used here now/.test(t)), may === 200 ? "a sign-out that fails: nothing went meanwhile, and once the site says yes again it's there, the message not sent" : "...while the site can't say whether they may: not offered, though it was before", { c, there, t, said: said() });
  }
  // (one the page itself stops: a file beside the chat can't be saved, so the page isn't left and the site isn't asked)
  {
    signIn("a"); site.may = () => ({ may: true }); site.out = { ms: 0, ok: true, held: null };
    await fresh();
    await say("wait 4000 or so"); await say(SUMMARY);
    const FILES = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser")`, ROW = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.path === "/kept.txt")`, EDIT = `[...document.querySelectorAll("#artifacts textarea")].find((t) => t.getClientRects().length)`;
    await until(`!!${FILES}`);
    await ev(`${FILES}.createByPerson("/kept.txt", new TextEncoder().encode("a first line\\n")).then(() => true)`);
    await until(`!!${ROW}`);
    await ev(`(${ROW}.click(), true)`);
    const PEN = `[...document.querySelectorAll("#artifacts .mode-toggle")].find((b) => b.textContent === "✎ Edit" && b.getClientRects().length)`;
    await until(`!!${PEN}`);
    await ev(`(${PEN}.click(), true)`);
    await until(`!!${EDIT}`);
    // (this browser's files take nothing more, so neither the file nor a copy of it)
    await ev(`(() => { window.__here = true; const full = () => { throw new DOMException("full", "QuotaExceededError"); }; const db = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (s, mode, o) { if (mode === "readwrite" && this.name !== "sagebrush-agents-chats") full(); return db.call(this, s, mode, o); }; const t = ${EDIT}; t.focus(); t.setSelectionRange(0, 0); return true; })()`);
    await send("Input.insertText", { text: "typed with no room " });
    await sleep(300); site.asked.length = 0;
    // (the site's answer held back: what waits goes on its new yes alone, not on the one from before the sign-out)
    let yes; site.hold = new Promise((r) => (yes = r));
    await signOut();
    const stopped = await until(`[...document.querySelectorAll("#artifacts .pane-bar button")].some((b) => b.textContent === "Close without keeping")`, 8000), p0 = await chat();
    await until(`document.getElementById("stop").hidden`, 9000); await sleep(600);
    const over = await chat(), early = said().includes(SUMMARY), asks = tokenAsks().length;
    site.hold = null; yes();
    ok("LO-sign-out-stopped-asked", !over.busy && !early && asks >= 1 && /Queued/.test(over.log), "  ...its turn ends while the site is asked anew, unanswered: nothing goes", { over, early, asks });
    ok("LO-sign-out-stopped", stopped && /Queued/.test(p0.log) && await until(`document.getElementById("log").innerText.includes("frame: ${SUMMARY}")`, 9000) && !site.asked.some((x) => /logout/.test(x)) && await ev(`window.__here === true`) && await ev(BUTTON), "Sign out, stopped by the page as a file beside the chat can't be saved: the page stays, the site isn't asked to sign out, and what waits goes once it has said yes", { stopped, p0, now: await chat(), bar: await ev(`document.querySelector("#artifacts .pane-bar")?.innerText`), said: said(), asked: site.asked });
  }
  // (Sign out everywhere…, refused: the page stays. The turn ends meanwhile, and what waits isn't sent before the site's yes)
  for (const may of [200, 503]) {
    signIn("a"); site.me.sign_out_everywhere = true; site.may = () => ({ may: true });
    let refuse; site.out = { ms: 0, ok: false, held: new Promise((r) => (refuse = r)) };
    await fresh();
    await say("wait 5000 or so"); await say(SUMMARY);
    await signOut(undefined, "Sign out everywhere…");
    const MAIN = `[...document.querySelectorAll('dialog.sbacct-dlg[open] button')].find((b) => b.textContent === 'Sign out everywhere' && !b.disabled)`;
    await until(`!!${MAIN}`, 8000);
    await ev(`(${MAIN}.click(), true)`);
    await until(`document.getElementById("stop").hidden`, 9000);
    // (the network back meanwhile: asked, the site still says yes)
    await ev(`(() => { const now = Date.now; Date.now = () => now() + 31000; dispatchEvent(new Event("online")); return true; })()`); await sleep(1200);
    const w0 = await chat(), s0 = said().includes(SUMMARY);
    if (may !== 200) site.may = () => may;
    refuse();
    const went = () => until(`document.getElementById("log").innerText.includes("frame: ${SUMMARY}")`, 8000);
    if (may !== 200) {
      await sleep(3000);
      const w1 = await chat(), s1 = said().includes(SUMMARY);
      await ev(`([...document.querySelectorAll('dialog.sbacct-dlg[open] button')].find((b) => b.textContent === 'Cancel').click(), true)`);
      site.may = () => ({ may: true });
      await ev(`(document.getElementById('send-hint-act').click(), true)`);
      ok("LO-everywhere-error", !s1 && w1.hint === NOW && /Queued: Claude can't be used here now/.test(w1.log) && await went(), "...refused, and the site can't say whether they may: what waits stays, till Try again gets a yes", { w1, s1, said: said() });
    } else ok("LO-everywhere", site.asked.includes("POST /auth/logout-everywhere") && !s0 && !w0.busy && /Queued/.test(w0.log) && await went(), "Sign out everywhere, under way and then refused: what waits doesn't go as the turn ends, and goes once the site has said yes after it", { w0, s0, said: said(), asked: site.asked.slice(-8) });
    delete site.me.sign_out_everywhere;
  }
  // (in another tab, with this one at work: told by it, and asked for itself once that is over)
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const other = await tab((await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json())).find((t) => t.id === targetId));
  for (const done of [true, false]) {
    signIn("a"); site.out = { ms: 2500, ok: done, held: null };
    await fresh();
    await say("wait a while"); await say(SUMMARY);
    const asked = site.asked.length;
    await other.send("Page.navigate", { url: `${PROD}/agents/?speed=20&ui=next&chat&t=other${done}` });
    await other.until(`location.search.endsWith("t=other${done}") && ${READY} && !!document.querySelector('#acctslot .sbacct-btn')`, 30000); await sleep(1000);
    await signOut(other);
    await sleep(1800);
    const c = await chat(), was = said().includes(SUMMARY);
    for (let i = 0; i < 200 && !site.asked.slice(asked).includes("answered /auth/logout"); i++) await sleep(50);
    const went = done ? (await sleep(4500), said().includes(SUMMARY)) : await until(`document.getElementById("log").innerText.includes("frame: ${SUMMARY}")`, 9000), after = await chat();
    ok("LO-sign-out-tab", !was && !c.busy && /Queued/.test(c.log) && went === !done && (done ? after.hint === NOW : true), done ? "Sign out in another tab: this one's turn ends at once, and what waits isn't sent, before the answer or after" : "...one that fails there: nothing goes till it is over, then it goes on here with the site's yes", { was, c, went, after, asked: site.asked.slice(asked) });
  }
  // (…one whose tab is closed before the site's answer: nobody says how it ended. Asked by itself once a sign-out begun
  //  that long ago counts for none, a good minute later: that timer is kept here, and run with the clock moved on by its time)
  {
    let over; signIn("a"); site.out = { ms: 0, ok: false, held: new Promise((r) => (over = r)) };
    await fresh();
    await ev(`(() => { const set = window.setTimeout; window.__later = []; window.setTimeout = (f, ms, ...a) => (ms > 50000 && ms < 90000 ? (__later.push({ f, ms }), 0) : set(f, ms, ...a)); return true; })()`);
    await say("wait a while"); await say(SUMMARY);
    await other.send("Page.navigate", { url: `${PROD}/agents/?speed=20&ui=next&chat&t=closed` });
    await other.until(`location.search.endsWith("t=closed") && ${READY} && !!document.querySelector('#acctslot .sbacct-btn')`, 30000); await sleep(1000);
    await signOut(other);
    for (let i = 0; i < 100 && !site.asked.includes("POST /auth/logout"); i++) await sleep(50);
    await send("Target.closeTarget", { targetId });
    await sleep(1000);
    over(); await sleep(1500);
    const w = await chat(), s0 = said().includes(SUMMARY), kept = await ev(`({ timers: __later.length, begun: localStorage.getItem("sb-hosts-leaving") !== null })`);
    await ev(`(() => { const last = __later.at(-1), now = Date.now; if (last) { Date.now = () => now() + last.ms; last.f(); } return true; })()`);
    ok("LO-sign-out-closed", kept.begun && kept.timers > 0 && !s0 && !w.busy && /Queued/.test(w.log) && await until(`document.getElementById("log").innerText.includes("frame: ${SUMMARY}")`, 9000), "Sign out in another tab that is closed before the site's answer: what waits here stays, and goes a good minute later, once the site has been asked again and has said yes", { kept, s0, w, now: await chat(), said: said(), asked: site.asked });
    site.out = { ms: 0, ok: true, held: null };
  }
  // (another tab's, begun this moment: its word isn't here yet, but the browser has it)
  signIn("a"); site.out = { ms: 0, ok: true, held: null };
  await fresh();
  await say("hello there"); await until(`document.getElementById("log").innerText.includes("frame: hello there")`, 5000);
  await ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "a" })), true)`);
  await say("typed as it began"); await sleep(500);
  const g0 = await chat();
  ok("LO-sign-out-begun", !said().includes("typed as it began") && g0.box === "typed as it began", "a sign-out that has just begun in another tab, before its word is here: nothing is sent", { g0, said: said() });
  await ev(`(localStorage.removeItem("sb-hosts-leaving"), true)`);
  // (…>_ meanwhile: it opens no Linux, which would be of whoever is signed in after it; and does once that is over)
  await fresh(); site.asked.length = 0;
  await ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "a" })), document.getElementById("lp-term-btn").click(), true)`); await sleep(800);
  const held = { button: await ev(BUTTON), panel: await ev(`!!document.querySelector(".lp-panel")`), frames: frames() };
  await ev(`(localStorage.removeItem("sb-hosts-leaving"), document.getElementById("lp-term-btn").click(), true)`);
  ok("LO-sign-out-terminal", held.button && !held.panel && held.frames === 0 && await until(`!!document.querySelector(".lp-panel iframe")`, 5000), ">_ pressed while a sign-out is under way: no Linux begins; pressed again once it's over, it does", { held, now: await ev(`!!document.querySelector(".lp-panel iframe")`), asked: site.asked });
  // (the site's yes to what was asked before the click)
  await ev(`(localStorage.removeItem("sb-linux-may"), true)`);
  site.hold = new Promise((r) => (release = r));
  await open(PROD, { held: true });
  await ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "a" })), true)`);
  release(); site.hold = null; await sleep(800);
  ok("LO-sign-out-asked", !(await ev(BUTTON)) && await ev(`localStorage.getItem("sb-linux-may") === null`), "a yes to what was asked before a sign-out began: it counts for nothing, and isn't kept", await ev(`localStorage.getItem("sb-linux-may")`));
  await ev(`(localStorage.removeItem("sb-hosts-leaving"), true)`);
  signIn("a"); site.out = { ms: 0, ok: true, held: null };
  // ---- a yes that comes late: what was written before it was answered by nobody, and is the person's to send
  for (const last of ["claude", null]) {
    await ev(`(localStorage.removeItem("sb-linux-may"), ${last ? `localStorage.setItem("lp-agent", "${last}")` : `localStorage.removeItem("lp-agent")`}, true)`);
    site.hold = new Promise((r) => (release = r));
    const t = `t=late${++loads}`; site.asked.length = 0;
    await send("Page.navigate", { url: `${PROD}/agents/?speed=1&ui=next&chat&${t}` });
    if (!(await until(`location.search.endsWith('${t}') && ${READY}`, 30000))) throw new Error("the page wasn't drawn: a late yes");
    await sleep(1200); await newChat();
    await say("before the yes");
    const d0 = await chat(), how = last ? "Claude the last one used here" : "none used here yet";
    ok("LO-late", !d0.demo && d0.turns === 0 && !d0.busy && d0.box === "before the yes" && /Choose an agent/.test(d0.who), `sent before the site has said yes (${how}): nobody answers, and it stays in the box`, d0);
    release(); site.hold = null;
    await until(BUTTON, 5000); await sleep(1500);
    const d1 = await chat();
    ok("LO-late-kept", d1.box === "before the yes" && d1.turns === 0 && !said().length && !site.asked.some((a) => a.includes("/linux/frame")), "...it is there still as the yes comes, and nothing goes by itself", { d1, said: said() });
    await ev(`(document.getElementById("send").click(), true)`);
    if (last) ok("LO-late-sent", await until(`document.getElementById("log").innerText.includes("frame: before the yes")`, 5000) && said().join() === "before the yes", "...Send: it goes to Claude, once", { said: said(), now: await chat() });
    else {
      ok("LO-late-asks", await until(`document.querySelectorAll('.lp-dlg .lp-agent').length === 3`, 3000) && !said().length, "...Send asks which agent", await chat());
      await ev(`([...document.querySelectorAll('.lp-dlg button')].find((b) => b.textContent === 'Cancel')?.click(), true)`);
    }
  }
  // ---- a sign-in: what the person trusts with it stands above the terminal, whole, on a wide page and on a phone
  //      (the words the frame announces it with are the real one's: web/cloud/site/test-linux-sign-in.mjs)
  for (const [agent, product, account, to] of [["claude", "Claude Code", "Claude", "Anthropic"], ["codex", "Codex", "ChatGPT", "OpenAI"]]) {
    site.may = () => ({ may: true }); let signed; site.signed = new Promise((r) => (signed = r)); site.others = [];
    await fresh(); await ev(`(localStorage.setItem("lp-agent", "${agent}"), true)`); await newChat();
    // (first in a terminal kept at its least size, at the window's bottom)
    const SMALL = JSON.stringify({ x: 900, y: 740, w: 320, h: 160 }), kept = () => ev(`localStorage.getItem("sb-host-term-place")`), high = () => ev(`document.getElementById("host-term").offsetHeight`);
    await ev(`(localStorage.setItem("sb-host-term-place", ${JSON.stringify(SMALL)}), true)`);
    await say(`sign in ${product}`);
    const WORDS = `The agent can't see your computer or your other tabs, only your Sagebrush files, unless you allow more in a chat. Your ${account} sign-in is kept in this browser, apart from the rest of the site, and this page sends it only to ${to}. You're trusting this page and the agent with it.`;
    const seen = () => ev(`(() => { const p = document.querySelector(".lp-trust"), f = document.querySelector(".lp-panel iframe"); if (!p || !f) return null; const r = p.getBoundingClientRect(), i = f.getBoundingClientRect(), at = (x, y) => document.elementFromPoint(x, y) === p;
      return { words: p.innerText, all: r.height > 10 && r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && p.scrollWidth <= p.clientWidth && p.scrollHeight <= p.clientHeight + 1 && at(r.left + 14, r.top + 12) && at(r.left + 14, r.bottom - 12), above: i.top >= r.bottom - 1, room: Math.round(i.height), high: Math.round(r.height) }; })()`);
    const shown = (o) => o?.words === WORDS && o.all && o.above && o.room >= 120;
    await until(`!!document.querySelector(".lp-trust:not([hidden])")`, 5000); await sleep(300);
    const small = await seen(), tall = await high();
    ok("LO-trust-small", shown(small) && await ev(`(() => { const r = document.getElementById("host-term").getBoundingClientRect(); return r.width === 320 && r.bottom <= innerHeight; })()`) && await kept() === SMALL, `${product} asks for its sign-in in a terminal once made as small as it may be: it grows for the words and the sign-in, and its size is kept`, { small, tall, kept: await kept() });
    if (process.env.SHOTS) { const { writeFileSync } = await import("node:fs"); writeFileSync(`${process.env.SHOTS}/${agent}-small.png`, Buffer.from((await send("Page.captureScreenshot")).data, "base64")); }
    await ev(`(localStorage.removeItem("sb-host-term-place"), dispatchEvent(new Event("resize")), true)`); await sleep(300);
    const wide = await seen();
    ok("LO-trust", shown(wide), `${product} asks for its sign-in: what the person trusts with it stands above the terminal, all of it in sight`, wide);
    await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 667, deviceScaleFactor: 2, mobile: true }); await sleep(600);
    const phone = await seen();
    if (process.env.SHOTS) { const { writeFileSync } = await import("node:fs"); writeFileSync(`${process.env.SHOTS}/${agent}-phone.png`, Buffer.from((await send("Page.captureScreenshot")).data, "base64")); }
    ok("LO-trust-phone", shown(phone), "  ...on a phone's width too, with room for the terminal under it", phone);
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    if (process.env.SHOTS) { const { writeFileSync } = await import("node:fs"); writeFileSync(`${process.env.SHOTS}/${agent}-wide.png`, Buffer.from((await send("Page.captureScreenshot")).data, "base64")); }
    // (a window lower than both need, a phone's with its keyboard say: the words scroll, the sign-in keeps its room)
    await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 230, deviceScaleFactor: 2, mobile: true }); await sleep(400);
    const low = await seen(), scrolls = await ev(`(() => { const p = document.querySelector(".lp-trust"), i = document.querySelector(".lp-panel iframe").getBoundingClientRect(); return p.clientHeight >= 20 && p.scrollHeight > p.clientHeight && getComputedStyle(p).overflowY === "auto" && i.bottom <= innerHeight; })()`);
    ok("LO-trust-low", low?.words === WORDS && low.above && low.room >= 120 && scrolls, "  ...in a window too low for both the words scroll, and the sign-in keeps its room", { low, scrolls });
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    // (a message to the other one meanwhile, in another chat: what the frame says of it takes nothing away)
    const other = agent === "claude" ? "Codex" : "Claude Code";
    await ev(`(window.__trust = [], new MutationObserver(() => window.__trust.push(document.querySelector(".lp-trust").innerText)).observe(document.querySelector(".lp-trust"), { attributes: true, childList: true }), true)`);
    site.others.forEach((f) => f([`installing ${other}`, `${other} 1.0 · signed in`, `${other}: not signed in`, "couldn't start"]));
    await until(`/couldn't start/.test(document.getElementById("lp-term-btn").title)`, 5000);
    ok("LO-trust-other", shown(await seen()) && await ev(`__trust.every((w) => w === ${JSON.stringify(WORDS)})`), `  ...it stays through whatever is said of ${other} meanwhile`, { now: await seen(), was: await ev("__trust") });
    signed();
    ok("LO-trust-gone", await until(`document.querySelector(".lp-trust").hidden && document.querySelector(".lp-trust").textContent === ""`, 5000), "  ...and it goes once they are signed in");
    await ev(`(localStorage.setItem("sb-host-term-place", ${JSON.stringify(SMALL)}), document.getElementById("lp-term-btn").click(), true)`); await sleep(300);
    ok("LO-trust-size", await high() === 160 && !(await ev(`document.getElementById("host-term").hidden`)), "  ...then the terminal is as small as it was made", await high());
    await ev(`(localStorage.removeItem("sb-host-term-place"), document.getElementById("lp-term-btn").click(), true)`);
  }
  // ---- a sign-in on a phone, and the page dropped while claude.ai is in front: it opens again by itself, once
  {
    let signed; const reopens = () => site.asked.filter((a) => a.includes("/reopen")).length;
    site.signed = new Promise((r) => (signed = r)); site.others = []; site.reopen = "Claude Code";
    await ev(`(localStorage.setItem("lp-agent", "claude"), true)`);
    await send("Emulation.setDeviceMetricsOverride", { width: 402, height: 700, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await fresh(); await say("sign in Claude Code");
    const seen = () => ev(`(() => { const p = document.querySelector(".lp-trust:not([hidden])"), f = document.querySelector(".lp-panel iframe"); if (!p || !f) return null; const i = f.getBoundingClientRect(); return { words: p.innerText, all: p.scrollHeight <= p.clientHeight + 1, high: Math.round(p.offsetHeight), room: Math.round(i.height), end: i.bottom <= innerHeight }; })()`);
    const right = (o) => o?.words === "The agent can't see your phone or your other tabs, only your Sagebrush files, unless you allow more. Your Claude sign-in is kept in this browser and sent only to Anthropic. You're trusting this page and the agent with it." && o.all && o.end && o.room >= 230 && o.high <= 130;
    await until(`!!document.querySelector(".lp-trust:not([hidden])")`, 5000); await sleep(400);
    const at = await seen();
    ok("LO-phone-sign-in", right(at), "a sign-in on a phone: what the person trusts with it in fewer words, and room for its link and its code's field under them", at);
    if (process.env.SHOTS) { const { writeFileSync } = await import("node:fs"); writeFileSync(`${process.env.SHOTS}/phone-sign-in.png`, Buffer.from((await send("Page.captureScreenshot")).data, "base64")); }
    site.asked.length = 0;
    await open(PROD);
    ok("LO-phone-again", await until(`!!document.querySelector(".lp-trust:not([hidden])") && !document.getElementById("host-term").hidden`, 8000) && reopens() === 1, "...the page loaded again: the sign-in is there again, with nothing pressed", { asked: site.asked, seen: await seen() });
    signed();
    ok("LO-phone-signed", await until(`/Signed in to Claude Code\\. Press Retry/.test(document.body.innerText)`, 5000) && await until(`document.getElementById("host-term").hidden`, 5000), "...signed in: said, with how the message goes on, and the terminal goes", await ev(`[document.getElementById("toast")?.innerText, document.getElementById("toast")?.hidden, document.getElementById("host-term").hidden, document.querySelector(".lp-trust")?.hidden, document.getElementById("lp-term-btn").title]`));
    site.asked.length = 0;
    await open(PROD); await until(BUTTON, 5000); await sleep(1500);
    ok("LO-phone-once", reopens() === 0 && !(await ev(`!!document.querySelector(".lp-panel")`)), "...and the page loaded again after that opens nothing by itself", site.asked);
    // (signed in already as the page comes back; and another agent's sign-in in its place)
    const mark = () => ev(`sessionStorage.getItem("lp-sign-in-open")`), back = async (reopen) => { site.reopen = reopen; await ev(`(sessionStorage.setItem("lp-sign-in-open", "1"), true)`); await open(PROD); };
    await back(["", "Claude Code"]);
    ok("LO-phone-already", await until(`/Signed in to Claude Code\\. Press Retry/.test(document.body.innerText)`, 8000) && await mark() === null, "the page loaded again with the sign-in done already: said once, and nothing is left that opens it another time", await mark());
    let let1; site.signed = new Promise((r) => (let1 = r));
    await back("again"); await until(`!!document.querySelector(".lp-trust:not([hidden])")`, 8000); await sleep(700);
    ok("LO-phone-retry", await mark() === "1" && await ev(`!!document.querySelector(".lp-trust:not([hidden])")`), "a sign-in the frame put away and shows again (Retry): it opens again after a reload as the first did", await mark());
    await back("none");
    ok("LO-phone-none", await until(`sessionStorage.getItem("lp-sign-in-open") === null && document.getElementById("host-term").hidden`, 8000), "...no sign-in there to go on with: nothing is left that opens it another time, and the terminal goes", await mark());
    await newChat(); await say("sign in Claude Code"); await until(`!!document.querySelector(".lp-trust:not([hidden])")`, 5000);
    let1(); await until(`/Claude Code 1\\.0/.test(document.getElementById("lp-term-btn").title)`, 5000); await sleep(200);
    ok("LO-phone-new", !(await ev(`/Press Retry under your message/.test(document.body.innerText)`)), "...and a new sign-in after that, whose turn goes on by itself, asks for no Retry");
    await back(["Claude Code", "Codex"]);
    await until(`/Codex 1\\.0/.test(document.getElementById("lp-term-btn")?.title ?? "")`, 8000); await sleep(300);
    ok("LO-phone-other", await ev(`/Codex 1\\.0/.test(document.getElementById("lp-term-btn").title) && !/Signed in to Claude Code/.test(document.body.innerText)`), "...Codex signed in instead: Claude Code isn't said to be", await ev(`document.getElementById("lp-term-btn").title`));
    site.reopen = null;
    await send("Emulation.setTouchEmulationEnabled", { enabled: false }); await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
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
  // ---- looked at again, or a sign-out in another tab, while the page's modules still load: nothing is called that isn't there yet
  {
    // (the page waits for the chats there when they weren't read before it: as it goes to read them, the events come)
    const early = (events) => `(() => { window.__early = 0; const go = () => { window.__early++; ${events} };
      Object.defineProperty(window, "__sbChatsEarlyValue", { get: () => undefined, set() {} });
      Object.defineProperty(window, "__sbChatsEarly", { get() { queueMicrotask(go); return undefined; }, set() {} }); })()`;
    const before = async (source) => (await send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier, not = (identifier) => send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    const LOOKED = `document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("online"));`, OVER = `window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-leaving", newValue: null }));`;
    site.may = () => ({ may: true });
    let from = exceptions.length, id = await before(early(LOOKED + OVER));
    const told = () => { const l = exceptions.splice(from); return { errors: l.length, first: l[0] }; };
    await open(PROD); await not(id);
    const a = told();
    ok("LO-early", (await ev(`window.__early`)) === 1 && !a.errors && (await until(BUTTON, 5000)), "events while the page's modules still load: no error, and offered as ever", a);
    // (signed out there, and in again: the yes from before counts no more, and the site is asked)
    for (const detail of ["out", "other"]) {
      site.may = () => ({ may: true }); await ev(`(localStorage.setItem("sb-linux-may", "a"), true)`);
      id = await before(early(`window.dispatchEvent(new CustomEvent("sb-hosts-forgotten", { detail: "${detail}" })); ${OVER}`));
      site.hold = new Promise((r) => (release = r)); from = exceptions.length;
      await load(`ui=next&chat=${one}`); await not(id);
      await say("not yet"); const w = await chat(), n = await ev(`window.__early`);
      release(); site.hold = null;
      const back = await until(BUTTON, 5000) && await until(`document.getElementById("send-hint").hidden`, 5000), b = told();
      ok("LO-early-out", n === 1 && !b.errors && w.box.includes("not yet") && !w.demo && back, `a sign-out in another tab in that moment ("${detail}"): no error, nothing is sent till the site has said yes again, and then it's offered`, { n, b, w, back });
    }
    // (the network back once the chats are there, the browser's files still held by another tab: who is signed in is asked again)
    site.down = true; await ev(`(localStorage.removeItem("sb-linux-may"), true)`);
    id = await before(`(() => { const r = LockManager.prototype.request, held = new Promise((done) => { window.__let = done; }); window.__waits = 0;
      LockManager.prototype.request = function (name, ...a) { if (name !== "sagebrush-workspace") return r.call(this, name, ...a); window.__waits++; return held.then(() => r.call(this, name, ...a)); }; })()`);
    from = exceptions.length; await load(`ui=next&chat=${one}`); await not(id);
    const waits = await ev(`window.__waits`), no = await chat();
    site.down = false; await ev(`(window.dispatchEvent(new Event("online")), true)`); await sleep(500); await ev(`(window.__let(), true)`);
    const there = await until(BUTTON, 6000) && await until(`document.getElementById("send-hint").hidden`, 5000), c = told();
    ok("LO-early-online", waits > 0 && !c.errors && there, "the network back while the page still opens its files: offered, with no Try again", { waits, c, no, now: await chat() });
  }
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
