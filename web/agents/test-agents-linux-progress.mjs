// ci: web-artifacts.1 order=24 runner=bun chrome
// A chat that waits for Linux in this tab says what goes on (page/linux-progress.ts, the card of agent-chat/view.ts), with a
// stand-in for /linux/frame as in test-agents-linux-frame.mjs: its start, the installation with how far it is, the sign-in it
// waits for, the agent's own start; the seconds go on; when nothing has moved for 20 seconds it says so, with the terminal and
// Try again, which starts Linux anew and sends the message once more; then one quiet line, and no card at the chat's next
// turn. At a phone's width too, where the terminal panel's own words are readable; the terminal as light as the page.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=/usr/bin/chromium bun web/agents/test-agents-linux-progress.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { plainBox } from "./plain-box.mjs";
import { linuxProgress } from "./page/linux-progress.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };

// ---- what the turns are told, by itself: no page
{
  const said = [], P = linuxProgress(), turn = (chat, agent, to = said) => P.turn(chat, agent, (d) => to.push(d)), last = () => said.at(-1);
  P.status({ text: "Starting Linux…", frac: 0.08, short: "starting Linux" });
  const a = turn("a", "claude"), claudeIs = (f) => P.status({ text: "Installing Claude Code 2.1.354… 4 of 100 MB", frac: f, short: "installing Claude Code" });
  await sleep(700); claudeIs(0.124); await sleep(600); const n = said.length; claudeIs(0.1265); await sleep(600);
  ok("LP-small-steps", said.length === n + 1 && last().frac === 0.1265, "a download that moves on within one MB is said to move", said.slice(-2));
  P.status({ text: "x", frac: 0.7, short: "installing Claude Code" }); P.status({ text: "x", frac: null, short: "Claude Code 2.1.354 · signed in" }); await sleep(600);
  P.status({ text: "x", frac: null, short: "Codex: sign in" }); await sleep(600); const there = last().text;
  P.status({ text: "x", frac: null, short: "Codex 0.177.4 · signed in" }); await sleep(600);
  ok("LP-other-signed-in", there === "Waiting for you to sign in to Codex, in the terminal" && last().text === "Starting Claude Code" && !last().waits, "the other program's sign-in, for another chat, is done: this one says again what it was at", [there, last()]);
  ok("LP-ready-after", a({ type: "text_delta", text: "x" }) && /^Claude Code was ready after \d+ s\.$/.test(last().text), "it answers: ready, after so many seconds", last());
  const now = Date.now, T = now(); Date.now = () => T; const b = turn("b", "claude"); Date.now = now; await sleep(700);
  Date.now = () => T + 119_800; b({ type: "text_delta", text: "x" }); Date.now = now;
  ok("LP-took", last().text === "Claude Code was ready after 2 min 0 s.", "how long it took: minutes and seconds of the same whole number of seconds", last());
  const c = turn("c", "claude"); await sleep(100);
  const shown = c({ type: "thinking_delta", text: "Waiting for another chat's turn to end (at most 2 Claude Code processes run in this tab)…" }); await sleep(700);
  const waits = last(); P.status({ text: "x", frac: null, short: "Claude Code 2.1.354 · signed in" }); await sleep(600);
  ok("LP-place", !shown && waits.state === "load" && waits.turns === true && last() === waits, "no place for one more program in this tab: it waits for another chat's turn, and isn't said to be ready", [shown, waits, last()]);
  P.had("a"); const same = last() === waits; P.had("c"); ok("LP-place-had", same && /^Claude Code began after \d s, once another chat's turn had ended\.$/.test(last().text) && last().state === "ready", "…and says so once the program has the message, not only when it answers", last());
  const had = said.length; c({ type: "text_delta", text: "x" }); ok("LP-place-once", said.length === had, "…once", said.slice(had));
}

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const APP = `http://127.0.0.1:${port}`;
// (the stand-in frame: its handshake as the real one does it, and a handle for this test to act as the frame)
const FRAME_JS = (app) => `window.__f = { seen: [], connects: 0 };
addEventListener("message", (e) => {
  if (e.source !== parent || e.origin !== ${JSON.stringify(app)} || !e.data?.connect || e.ports.length !== 1) return;
  __f.connects++;
  __f.port = e.ports[0];
  __f.port.onmessage = (m) => __f.seen.push(m.data);
  __f.port.postMessage({ tells: { steers: true } });
  __f.port.postMessage({ memory: { sizes: [1024], asked: 0, runs: null } });
  __f.port.postMessage({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } });
});
__f.send = (m) => __f.port.postMessage(m);
parent.postMessage({ hello: { v: 1 } }, ${JSON.stringify(app)});`;
const ISO = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" };
const linux = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/linux/frame") return new Response(`<!doctype html><html><body><p>stand-in frame</p><script src="/linux/frame.js"></script></body></html>`, { headers: { "content-type": "text/html", ...ISO } });
  if (u.pathname === "/linux/frame.js") return new Response(FRAME_JS(APP), { headers: { "content-type": "text/javascript", ...ISO } });
  if (u.pathname === "/evil") return new Response(`<!doctype html><script>parent.postMessage({ hello: { v: 1 } }, "*"); addEventListener("message", (e) => { window.__got = (window.__got ?? 0) + 1; });</script>`, { headers: { "content-type": "text/html", ...ISO } });
  return new Response("not found", { status: 404 });
} });
const LINUX = `http://localhost:${linux.port}`;
// (another window at the Linux origin itself: the right origin, but not the frame the page made)
const EVIL = LINUX;

const profile = mkdtempSync(join(tmpdir(), "sb-agents-linux-progress-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map(), sessions = new Map();
  let exceptions = [], dialogs = 0, crashed = () => {};
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Page.javascriptDialogOpening") dialogs++, cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Inspector.targetCrashed" && !m.sessionId) crashed();
    else if (m.method === "Runtime.exceptionThrown" && !m.sessionId) exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Target.attachedToTarget") { const s = m.params.sessionId; sessions.set(m.params.targetInfo.targetId, s); void send("Runtime.runIfWaitingForDebugger", {}, s); }
  };
  const send = (method, params = {}, sessionId) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); return () => waiting.delete(id); });
  const evalIn = async (sessionId, expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  const ev = (expression) => evalIn(undefined, expression);
  const until = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  /** The stand-in frame's own session (another site: its own process, an attached target). */
  const frameSession = async (part = "/linux/frame") => {
    for (let i = 0; i < 200; i++) {
      const t = ((await send("Target.getTargets")).targetInfos ?? []).findLast((x) => x.type === "iframe" && x.url.includes(part) && sessions.has(x.targetId));
      if (t) return sessions.get(t.targetId);
      await sleep(50);
    }
    throw new Error("no frame " + part);
  };
  let F = null;
  const fe = (expr) => evalIn(F, expr);
  const fUntil = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fe(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout (frame): " + expr); };
  const say = async (text) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
  };
  await send("Page.enable"); await plainBox(send);
  await send("Runtime.enable");
  await send("Page.setBypassCSP", { enabled: true });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  const url = `${APP}/agents/?speed=20&ui=next&chat`;
  // (the frame's address set from an address of this site that has no page: nothing is wiped under a page that runs)
  await send("Page.navigate", { url: `${APP}/agents/manifest.none` });
  await until(`location.origin === ${JSON.stringify(APP)} && document.readyState === 'complete'`);
  await ev(`localStorage.setItem("lp-agent", "claude")`);
  await ev(`localStorage.setItem("lp-linux-origin", ${JSON.stringify(LINUX)})`);
  await send("Page.navigate", { url });
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 30000);
  const shot = async (name) => { if (process.env.SHOTS) { const { data } = await send("Page.captureScreenshot", { format: "png" }); await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from(data, "base64")); } };
  const card = () => ev(`(() => { const c = [...document.querySelectorAll('#log .model-prep')].at(-1); if (!c) return null; const p = c.querySelector('progress'), shown = (q) => { const e = c.querySelector(q); return !!e && e.getClientRects().length > 0; }; return { kind: c.dataset.prep, text: (c.querySelector('.prep-text') ?? c).textContent, time: c.querySelector('.prep-far')?.textContent, bar: p ? (p.hasAttribute('value') ? p.value : 'on') : null, note: shown('.prep-note'), quiet: shown('.prep-quiet') && c.querySelector('.prep-quiet span').textContent, buttons: [...c.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => b.textContent), working: !!document.querySelector('#log .status.working'), wide: c.scrollWidth <= c.clientWidth && c.getBoundingClientRect().right <= innerWidth }; })()`);
  const says = (text, frac, short) => fe(`(__f.send({ status: ${JSON.stringify({ text, frac, short })} }), true)`);
  const shows = async (re, ms = 8000) => { const t = Date.now(); let c; while (Date.now() - t < ms) { c = await card(); if (c && re.test(c.text)) return c; await sleep(50); } throw new Error(`no card ${re}: ${JSON.stringify(c)}`); };
  const press = async (words) => { const [x, y] = await ev(`(() => { const b = [...document.querySelectorAll('#log .model-prep button')].findLast((b) => b.textContent === ${JSON.stringify(words)}); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
  const draft = (turn, d) => fe(`(__f.send({ event: { turn: ${turn}, draft: ${JSON.stringify(d)} } }), true)`);
  const turnIn = async () => { await fUntil(`__f.seen.some((m) => m.turn)`); return JSON.parse(await fe(`JSON.stringify(__f.seen.findLast((m) => m.turn).turn)`)); };
  // (time in the page, put forward: what waits 20 seconds needn't here)
  await ev(`{ const now = Date.now.bind(Date); window.__late = 0; Date.now = () => now() + window.__late; } true`);

  await say("how many primes");
  let c = await shows(/^Loading Linux$/);
  ok("LP-loading", c.kind === "linux" && !c.working && c.bar === "on" && /^0:0\d$/.test(c.time) && !c.quiet && c.wide, "before the frame has said a word: a card in the place of the answer, not a bare spinner", c);
  await until(`!!document.querySelector('.lp-panel iframe')`); F = await frameSession();
  const T1 = await turnIn();
  await says("Starting Linux…", 0.08, "starting Linux");
  c = await shows(/^Starting Linux$/); ok("LP-start", c.bar === 0.08 && !c.note, "Linux starts: said, with how far it is", c);
  await draft(T1.id, { type: "turn_info", model: "claude-opus-5-6" }); await draft(T1.id, { type: "thinking_delta", text: "Starting Claude Code in this tab…" });
  await says("Installing Claude Code 2.1.354…", 0.2, "installing Claude Code");
  for (let mb = 1; mb <= 41; mb++) await says(`Installing Claude Code 2.1.354… ${mb} of 166 MB`, 0.1 + 0.6 * mb / 166, "installing Claude Code");
  c = await shows(/^Installing Claude Code: 41 of 166 MB$/);
  ok("LP-install", c.bar > 0.2 && c.bar < 0.3 && c.note && !c.quiet && c.wide && !(await ev(`/Thinking/.test(document.getElementById('log').innerText)`)), "the installation: how many MB of how many, and that it's only the first time; the frame's own line for it isn't shown beside", c);
  await shot("install");
  const t0 = c.time; await sleep(1300); c = await card();
  ok("LP-time", c.time !== t0, "the seconds go on while nothing else changes", [t0, c.time]);
  // nothing moves
  await ev(`(window.__late = 24000, true)`); await sleep(1300); c = await card();
  ok("LP-quiet", /^Nothing has moved for 20 seconds\.$/.test(c.quiet) && JSON.stringify(c.buttons) === '["Show the terminal","Try again"]' && c.wide, "nothing new for 20 seconds: said in words, with the terminal and Try again", c);
  await shot("quiet");
  await says("Installing Claude Code 2.1.354… 42 of 166 MB", 0.25, "installing Claude Code");
  c = await shows(/42 of 166/); ok("LP-moves", !c.quiet && !c.buttons.length, "it moves again: the words and buttons go", c);
  await ev(`(window.__late = 60000, true)`); await sleep(1300);
  await press("Show the terminal"); await until(`!!document.querySelector('#host-term:not([hidden]) .lp-panel')`);
  await says("Installing Claude Code 2.1.354… 43 of 166 MB", 0.26, "installing Claude Code");
  await fe(`(__f.send({ dressed: {} }), true)`); await says("Installing Claude Code 2.1.354… 44 of 166 MB", 0.27, "installing Claude Code");
  await until(`/44 of 166 MB/.test(document.querySelector('#host-term .ht-say').textContent)`);
  const say1 = await ev(`(() => { const s = document.querySelector('#host-term .ht-say'), r = s.getBoundingClientRect(), p = document.querySelector('#host-term').getBoundingClientRect(); return { cut: s.scrollWidth > s.clientWidth, wide: r.width, panel: p.width, inside: r.right <= p.right + 1, light: document.querySelector('#host-term').classList.contains('light') }; })()`);
  ok("LP-panel", !say1.cut && say1.wide > say1.panel - 40 && say1.inside, "the terminal at a phone's width: what the frame says has a line of its own, all of it", say1);
  ok("LP-light", say1.light && JSON.parse(await fe(`JSON.stringify(__f.seen.find((m) => m.look).look)`)).light === true, "nobody chose its look: it's light, as the page is", say1);
  await shot("panel");
  await ev(`(document.querySelector('#host-term .ht-hide').click(), true)`);
  // again, from the start
  await shows(/44 of 166 MB$/);
  await ev(`(window.__late = 120000, true)`); await sleep(1300);
  await ev(`(window.__old = document.querySelector('.lp-panel iframe'), true)`);
  // (a message written behind it meanwhile goes on waiting)
  await say("do the next step"); await until(`document.querySelectorAll('#log .user').length === 2`);
  await press("Try again");
  // (the old Linux writes its disk and says so before the next one may have it)
  await fUntil(`__f.seen.some((m) => m.leave)`); await sleep(1500);
  const F0 = F, others = async () => { let turns = 0; for (const t of (await send("Target.getTargets")).targetInfos ?? []) if (t.type === "iframe" && t.url.includes("/linux/frame") && sessions.has(t.targetId) && sessions.get(t.targetId) !== F0) turns += await evalIn(sessions.get(t.targetId), `window.__f?.seen.filter((m) => m.turn).length ?? 0`).catch(notYet) || 0; return turns; };
  const early = await others(), kept = await ev(`window.__old.isConnected`);
  ok("LP-again-waits", kept && early === 0, "Try again: the Linux before is asked to write its disk, and no other is given anything till it says it has", { kept, early });
  // (its own word takes that frame away: said a moment later, so that this call is answered)
  await fe(`(setTimeout(() => __f.send({ left: { ok: true } }), 100), true)`);
  await until(`!!document.querySelector('.lp-panel iframe') && document.querySelector('.lp-panel iframe') !== window.__old && !window.__old.isConnected`);
  for (let i = 0; i < 100; i++) { await sleep(100); const s = await frameSession().catch(notYet); if (s && s !== F && await evalIn(s, `!!window.__f?.seen.some((m) => m.turn)`).catch(notYet)) { F = s; break; } }
  const T2 = await turnIn(); c = await card();
  ok("LP-again", T2.prompt === T1.prompt && T2.chat === T1.chat && await ev(`[...document.querySelectorAll('#log .user')].length`) === 2, "Try again: Linux starts anew, and the same message goes to it, once in the chat, not the one that waits behind it", { T1, T2, c });
  await says("Starting Claude Code 2.1.354…", 0.2, "starting claude code 2.1.354"); await shows(/^Starting Claude Code$/);
  await says("Sign in to Claude: choose a theme, then your account, open the link, and paste the code here.", null, "Claude Code: sign in");
  c = await shows(/^Waiting for you to sign in to Claude Code, in the terminal$/);
  await ev(`(window.__late = 300000, true)`); await sleep(1300); c = await card();
  ok("LP-sign-in", c.bar === null && !c.quiet && JSON.stringify(c.buttons) === '["Show the terminal"]', "the sign-in: that it waits for the person, for as long as they take, and where", c);
  await shot("signin");
  await says("Codex is installing", 0.3, "installing Codex"); await sleep(700);
  ok("LP-other", /sign in to Claude Code/.test((await card()).text), "what the frame says of the other agent, for another chat, isn't said here");
  await says("Claude Code 2.1.354 is signed in and running", null, "Claude Code 2.1.354 · signed in");
  c = await shows(/^Starting Claude Code$/); await ev(`(window.__late += 30000, true)`); await sleep(1300);
  ok("LP-slow", !(await card()).quiet, "its own start says nothing for half a minute: that's no sign of trouble", await card());
  await draft(T2.id, { type: "message_revised", message: "m", revision: 1 }); await draft(T2.id, { type: "text_delta", message: "m", revision: 1, text: "Infinitely many." });
  c = await shows(/^Claude Code was ready after \d+ min \d+ s\.$/);
  ok("LP-ready", c.kind === "ready" && c.working, "the agent answers: one quiet line instead of the card", c);
  await draft(T2.id, { type: "turn_finished", outcome: "completed" });
  await fUntil(`__f.seen.filter((m) => m.turn).length > 1`); const T3 = await turnIn(); await sleep(1500);
  ok("LP-behind", T3.prompt === "do the next step", "the message that waited behind it goes next, by itself", T3);
  await draft(T3.id, { type: "message_revised", message: "m", revision: 1 }); await draft(T3.id, { type: "text_delta", message: "m", revision: 1, text: "Then twins." });
  await draft(T3.id, { type: "turn_finished", outcome: "completed" }); await until(`document.querySelector('#stop').hidden`);
  // (both answers stand under the later message: each says which one it's of)
  const under = () => ev(`[...document.querySelectorAll('#log .turn')].map((t) => [t.querySelector('.tag.answers')?.textContent ?? '', /Infinitely many|Then twins/.exec(t.textContent)?.[0] ?? ''])`), which = await under(), asked = await ev(`[...document.querySelectorAll('#log .user')].map((u) => u.textContent.trim())`);
  ok("LP-which", which.length === 3 && which[0][0] === "" && which[1][0].startsWith("Answers: ") && asked[0].includes(which[1][0].slice(9)) && which[1][1] === "Infinitely many" && which[2][0] === "Answers: do the next step" && which[2][1] === "Then twins", "an answer that doesn't stand under its own question says which it is", [which, asked]);
  const cards = await ev(`document.querySelectorAll('#log .model-prep').length`);
  await say("and twins?"); await fUntil(`__f.seen.filter((m) => m.turn).length > 2`); await sleep(1500);
  ok("LP-next", await ev(`document.querySelectorAll('#log .model-prep').length`) === cards && (await under()).at(-1)[0] === "" && await ev(`!!document.querySelector('#log .status.working')`), "the chat's next turn: the Working line, no card");
  await shot("after");
  // ---- the page ends while a turn runs in it
  const status = () => ev(`[...document.querySelectorAll('#log .status')].at(-1)?.textContent ?? ''`), retry = () => ev(`!!document.querySelector('#log [data-retry="same"]')`);
  await until(`Object.keys(localStorage).some((k) => k.startsWith('sagebrush-agents-live-v1:') && JSON.parse(localStorage.getItem(k)).lock)`);
  const { targetId: second } = await send("Target.createTarget", { url }), S = (await send("Target.attachToTarget", { targetId: second, flatten: true })).sessionId;
  for (let i = 0; i < 300 && !(await evalIn(S, `!!document.querySelector('#log .status')`).catch(notYet)); i++) await sleep(100);
  await sleep(6000);
  const there = await evalIn(S, `[...document.querySelectorAll('#log .status')].at(-1)?.textContent ?? ''`);
  ok("LP-other-tab", !/loaded again|Interrupted/.test(there) && !!there, "the chat opened in another tab: the turn goes on there, not ended by this one", there);
  await send("Target.closeTarget", { targetId: second });
  /** The browser ends the page itself, and loads it again. */
  const cut = async () => {
    await ev(`(window.__sbChatStore.flush(), true)`); await sleep(300);
    // (gone before it's asked for again: a page asked while it dies may never answer)
    const down = new Promise((r) => (crashed = r)); void send("Page.crash"); await Promise.race([down, sleep(15000)]); await sleep(300);
    await send("Page.navigate", { url }); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 30000);
  };
  let since = Date.now(); await cut();
  await until(`/loaded again/.test([...document.querySelectorAll('#log .status')].at(-1)?.textContent ?? '') && !!document.querySelector('#log [data-retry="same"]')`, 10000).catch(notYet);
  ok("LP-reload", (await status()) === "This page was loaded again while Claude was at work." && await retry() && Date.now() - since < 20000, "the browser ended the page: once it's back, the turn says so at once, with Retry", await status());
  const anew = async () => {
    await ev(`[...document.querySelectorAll('#log [data-retry="same"]')].at(-1).scrollIntoView({ block: 'center' })`); await sleep(200);
    const [x, y] = await ev(`(() => { const r = [...document.querySelectorAll('#log [data-retry="same"]')].at(-1).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`!!document.querySelector('.lp-panel iframe')`);
    for (let i = 0; i < 100; i++) { await sleep(100); const s = await frameSession().catch(notYet); if (s && s !== F && await evalIn(s, `!!window.__f?.seen.some((m) => m.turn)`).catch(notYet)) { F = s; break; } }
    await says("Installing Claude Code 2.1.354… 10 of 166 MB", 0.13, "installing Claude Code"); await shows(/10 of 166 MB$/);
  };
  await anew();
  // (the same chat in another tab, the installation standing still there or not: nothing to press, and no word that it's stuck)
  await ev(`(window.__sbChatStore.flush(), true)`); await sleep(500);
  {
    const { targetId } = await send("Target.createTarget", { url }), S = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId, look = () => evalIn(S, `(() => { const c = [...document.querySelectorAll('#log .model-prep')].at(-1); return c ? [c.dataset.prep, c.querySelector('.prep-note:last-child')?.textContent, c.querySelectorAll('button').length, !!c.querySelector('.prep-quiet')] : null; })()`).catch(notYet);
    let c; for (let i = 0; i < 300 && (c = await look())?.[0] !== "linux"; i++) await sleep(100);
    await sleep(1000); c = await look();
    ok("LP-other-tab-card", JSON.stringify(c) === '["linux","In another tab of this browser.",0,false]', "a turn another tab runs: its card says so, without Try again", c);
    await send("Target.closeTarget", { targetId });
  }
  await cut();
  await until(`/twice/.test([...document.querySelectorAll('#log .status')].at(-1)?.textContent ?? '') && !!document.querySelector('#log [data-retry="same"]')`, 10000).catch(notYet);
  ok("LP-twice", (await status()) === "This page was loaded again while Claude was being installed. That is twice in a row. This browser may not have enough memory for Linux and Claude. Closing other tabs may help." && await retry(), "a second time in a row: what may be the matter too", await status());
  await shot("twice");
  await anew(); await sleep(400); await send("Page.reload"); await sleep(500);
  await until(`document.readyState === 'complete' && /loaded again/.test([...document.querySelectorAll('#log .status')].at(-1)?.textContent ?? '')`, 20000).catch(notYet);
  ok("LP-by-hand", (await status()) === "This page was loaded again while Claude was being installed.", "loaded again by the person: that, and nothing about memory", await status());
  exceptions = exceptions.filter((x) => !/crash/i.test(x));
  ok("LP-no-exceptions", exceptions.length === 0, "no page exceptions", exceptions);
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL " + (e?.stack ?? e));
  code = 1;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  linux.stop(true);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
process.exit(code);
