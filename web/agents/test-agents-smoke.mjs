// ci: web-artifacts-files.1 order=21 runner=bun chrome
// The Agents page's smoke test, run for each UI: the new page (the default, page/ui-flag.ts; "next" here) and the old one
// (?ui=old; "classic" here). Open the page; chat with the in-tab scripted agent, which opens a file in a tab beside the chat; start a
// second chat; switch back to the first; reload, and nothing is lost. Each page-landing slice keeps this passing both ways.
// S2 (the chat view): a tool row the person opened stays open as the chat is drawn again (the next UI; the classic page
// draws it closed, as before), and math with a macro defined in the chat renders (the next UI; the classic page as before).
// N1 (Home and the places): the next UI opens on Home; the address follows the place, with Back and Forward; Home's
// files at full width with their own tabs; the chat's ✕ and "☰ Artifacts (n)"; the agent chooser's Open model card.
// N5 (the next UI): find in this chat (Ctrl+F: its count, ↑↓, Aa, whole words, highlights), Search chats (Ctrl+Shift+F:
// a result opens its chat at the hit), and the Turns view (a turn seen in the chat read there too, Mark all read, Mark unread, High only, its
// state kept over a reload); the classic page has none of them.
// N1b (the next UI's shell as the prototype's): ☰ Artifacts (n) follows a file opened from the Files tree; a chat's ⋯ on
// hover and focus (every row on a touch screen); the place menu's "3D view"; Stop says "Stop"; a newer build said by the
// side panel's toggle with Reload; the chats read as the page loads (chats-early.js). The classic page as it was.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-smoke.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sb-agents-layout-v1";
const STORE = "sagebrush-agents-preview-v1";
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-smoke-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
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
  let fetchAnswer = null, fetchAsked = 0, fetchRoute = null;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    // (the account's endpoint, answered by the test while a case sets fetchAnswer: {responseCode, body}; null: 404)
    else if (m.method === "Fetch.requestPaused") {
      fetchAsked++;
      // (a route a case answers itself, while it sets fetchRoute; none does now)
      const a = fetchRoute?.(m.params.request.url) ?? fetchAnswer ?? { responseCode: 404, body: "" };
      cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: a.responseCode, responseHeaders: [{ name: "content-type", value: a.type ?? "application/json" }], body: Buffer.from(a.body).toString("base64") } }));
    }
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);

  /** A fresh page at `width`: chats and the stored layout cleared, then `stored` (a raw string) put back if given. */
  // (speed: the scripted preview's pace; 20 by default, so its replies are over at once; a case that needs a turn still
  //  running when it looks gives a slower one)
  const fresh = async (width, { stored = null, query = "", speed = 20 } = {}) => {
    await size(width);
    const url = `${origin}/agents/?speed=${speed}${query}`;
    // (cleared from a page of the site that has no database open)
    await send("Page.navigate", { url: `${origin}/agents/connect/` });
    await until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`);
    await clearDatabases(send, origin);
    await ev(`(async () => { localStorage.clear(); sessionStorage.clear(); ${stored == null ? "" : `localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(stored)});`} })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    // (the page loaded with its editor, as before, AND either the layout mounted (its separators wired and valued: apply()
    // writes aria-valuenow only after mountLayout wires them) OR a page exception since this navigate (a mount that throws
    // never values the separators; the case's own checks must then fail it, not this wait); 20 s)
    const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
    const mounted = `document.getElementById('sep-side').hasAttribute('aria-valuenow')`;
    for (const t = Date.now(); ; await sleep(50)) {
      if ((await ev(loaded).catch(notYet)) && (exceptions.length > 0 || (await ev(mounted).catch(notYet)))) break;
      if (Date.now() - t > 20000) throw new Error("timeout: the page's load with the layout's mount (or a page exception) at " + url);
    }
    await sleep(300);
  };
  /** Words in the box of a first visit's own chat: in use then, so that New chat makes a second. */
  const use = async () => {
    await until(`!!document.querySelector("#editor .mb-block, #editor textarea")`, 5000);
    await ev(`(document.querySelector("#editor .mb-block")?.click(), true)`);
    await until(`!!document.querySelector("#editor textarea")`, 5000);
    await ev(`(document.querySelector("#editor textarea").focus(), true)`);
    await send("Input.insertText", { text: "kept words" });
    await sleep(200);
  };
  /** Words typed in the composer (the editor focused), not sent. */
  const typed = async (text) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
  };
  /** A message sent through the composer (Shift+Enter), and its turn waited out. */
  const say = async (text, wait) => {
    await typed(text);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    await until(wait, 30000);
    await sleep(500); // (the chats' save, 300 ms after the last change)
  };
  /** The chats as this browser keeps them (the page's store). */
  // (the next UI keeps them in IndexedDB, a record per chat (S3: agent-chat/thread-store.ts), read through the page's
  //  test hook after its write under way; the classic page in its one localStorage key)
  const shapeOf = `(s) => s && { current: s.current, threads: s.threads.map((t) => ({ id: t.id, entries: t.entries.length, turns: t.entries.filter((e) => e.kind === 'turn').length, artifacts: t.artifacts.length })) }`;
  const stored = () => ev(`(async () => { const shape = ${shapeOf}; if (window.__sbChatStore) { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return shape({ current: r.current, threads: r.threads }); } return shape(JSON.parse(localStorage.getItem(${JSON.stringify(STORE)}) ?? 'null')); })()`);

  const key = async (key, code, vk, modifiers = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers }); };
  const click = (sel) => ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`);
  const findState = () => ev(`(() => { const s = window.__sbFind.state(); return { ...s, label: document.querySelector('.sb-find-count')?.textContent ?? '', shown: !document.querySelector('.sb-find').hidden, cur: !!CSS.highlights?.get('sb-find-cur')?.size, marks: CSS.highlights?.get('sb-find')?.size ?? 0 }; })()`);
  /** The next UI's find in this chat, Search chats and the Turns view, in the chat `first` (its Fourier exchange and its
   *  macros message) and the page's second chat. */
  const n5 = async (first) => {
    // (find in this chat: Ctrl+F from the composer, typed, its count; the next match; case and whole words; Esc)
    await ev(`document.querySelector('#editor textarea')?.focus() ?? true`);
    await key("f", "KeyF", 70, 2);
    await until(`!document.querySelector('.sb-find').hidden && document.activeElement === document.querySelector('.sb-find input')`, 5000);
    await send("Input.insertText", { text: "Fourier" });
    await until(`window.__sbFind.state().count >= 1`, 5000).catch(notYet);
    // (the chat's other messages may still be drawn, each with more matches: counted once the number has held for half a second)
    for (let n = -1, held = 0, i = 0; held < 5 && i < 100; i++) { const c = await ev(`window.__sbFind.state().count`); held = c === n ? held + 1 : 0; n = c; await sleep(100); }
    const f1 = await findState();
    ok("SM-next-find", f1.shown && f1.count >= 1 && f1.label === `${f1.index + 1} of ${f1.count}` && f1.cur && f1.thread === first, "Ctrl+F: the find bar, its count (\"i of n\"), the current match highlighted", f1);
    if (f1.count >= 2) { await key("Enter", "Enter", 13); await sleep(50); }
    const f2 = await findState();
    ok("SM-next-find-next", f1.count < 2 || f2.index === (f1.index + 1) % f1.count, "…Enter: the next match", { f1: f1.index, f2: f2.index, n: f1.count });
    await click(".sb-find button[title='Match case']");
    await ev(`(() => { const i = document.querySelector('.sb-find input'); i.value = 'FOURIER'; i.dispatchEvent(new Event('input')); return true; })()`);
    await sleep(250);
    const fc = await findState();
    await click(".sb-find button[title='Match case']");
    await sleep(100);
    const fc2 = await findState();
    ok("SM-next-find-case", fc.count === 0 && fc.label === "No results" && fc2.count === f1.count, "…Aa: FOURIER matches nothing, then off again every Fourier", { on: fc, off: fc2.count });
    await ev(`(() => { const i = document.querySelector('.sb-find input'); i.value = 'Fourie'; i.dispatchEvent(new Event('input')); return true; })()`);
    await sleep(250);
    const fw0 = await findState();
    await click(".sb-find button[title='Whole words only']");
    await sleep(100);
    const fw = await findState();
    await click(".sb-find button[title='Whole words only']");
    ok("SM-next-find-words", fw0.count >= 1 && fw.count === 0, "…ab: a part of a word matches only without whole words", { part: fw0.count, words: fw.count });
    await ev(`document.querySelector('.sb-find input').focus()`);
    await key("Escape", "Escape", 27);
    await sleep(100);
    const fx = await findState();
    ok("SM-next-find-close", !fx.shown && !fx.cur && fx.marks === 0, "…Esc: closed, the highlights gone", fx);

    // (Search chats: Ctrl+Shift+F, its results by chat; a result opens its chat, found at the hit)
    const second = await ev(`[...document.querySelectorAll('#threads [data-thread]')].map((b) => b.dataset.thread).find((id) => id !== ${JSON.stringify(first)})`);
    await key("F", "KeyF", 70, 2 | 8);
    await until(`!document.querySelector('.sb-cs').hidden && document.activeElement === document.querySelector('.sb-cs input')`, 5000);
    await send("Input.insertText", { text: "can you do" });
    await until(`window.__sbFind.search().groups.length > 0`, 5000).catch(notYet);
    const cs = await ev(`({ ...window.__sbFind.search(), listHidden: document.getElementById('threads').hidden, mark: document.querySelector('.sb-cs-hit mark')?.textContent })`);
    ok("SM-next-search", cs.open && cs.groups.some((g) => g.chat === second && g.source === "browser") && !cs.groups.some((g) => g.chat === first) && cs.listHidden && /^can you do$/i.test(cs.mark ?? "") && cs.sources[0]?.name === "This browser", "Ctrl+Shift+F: Search chats in the Agents section, the chat with the words (and not the other), the match marked, the list hidden", cs);
    await click(`.sb-cs-group[data-chat="${second}"] .sb-cs-hit`);
    await until(`!!document.querySelector('#threads [data-thread="${second}"].on') && window.__sbFind.state().thread === ${JSON.stringify(second)}`, 5000).catch(notYet);
    await sleep(200);
    const fo = await findState();
    ok("SM-next-search-open", fo.shown && fo.thread === second && fo.query === "can you do" && fo.count >= 1 && fo.current?.kind === "user" && fo.cur, "…a result opens its chat, the find bar at the hit", fo);
    await ev(`document.querySelector('.sb-find input').focus()`);
    await key("Escape", "Escape", 27);
    ok("SM-next-search-closed", await ev(`document.querySelector('.sb-cs').hidden && !document.getElementById('threads').hidden && document.querySelector('.sb-find').hidden`), "…closed: the chat list back");

    // (the Turns view: a chat read in Turns for the first time starts read; a turn after that is unread until its end was
    //  seen, in the chat or here: test-agents-turns-read.mjs)
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const rd = () => ev(`(() => { const L = document.getElementById('reader-list'); return { list: document.body.classList.contains('reader-list'), item: document.body.classList.contains('reader-item'), rows: L.querySelectorAll('.rl-row').length, unread: L.querySelectorAll('.rl-row.unread').length, count: L.querySelector('.rl-count').textContent, un: L.querySelector('.rl-unread').textContent, allDisabled: L.querySelector('.rl-allread').disabled, badge: document.querySelector('.rd-toggle .rd-n').hidden ? '' : document.querySelector('.rd-toggle .rd-n').textContent, logShown: getComputedStyle(document.getElementById('log')).display !== 'none', pressed: document.querySelector('.rd-toggle [data-view=turns]').getAttribute('aria-pressed') }; })()`);
    await click(".rd-toggle [data-view=turns]");
    await sleep(150);
    const r1 = await rd();
    ok("SM-next-turns", r1.list && r1.rows === 1 && r1.count === "1 turn" && r1.unread === 0 && r1.un === "No unread" && r1.allDisabled && !r1.logShown && r1.pressed === "true", "Turns: one row per turn, the log hidden; a chat first shown in Turns starts read", r1);
    await click(".rd-toggle [data-view=log]");
    await say("What can you do?", `document.querySelector('#stop').hidden && document.querySelectorAll('#log .turn').length >= 2`);
    await until(`document.querySelector('.rd-toggle .rd-n').hidden`, 3000).catch(notYet);
    const r2 = await rd();
    ok("SM-next-turns-badge", r2.badge === "" && !r2.list && r2.logShown, "back in the chat, a new turn seen to its end there: the Turns button counts none unread", r2);
    await click(".rd-toggle [data-view=turns]");
    await sleep(150);
    const r3a = await rd();
    ok("SM-next-turns-seen", r3a.rows === 2 && r3a.unread === 0 && r3a.un === "No unread", "…nor does Turns", r3a);
    await click("#reader-list .rl-row[data-k='1']");
    await sleep(150);
    await click("#reader-bar .rb-mark");
    await sleep(150);
    const r3 = await rd();
    ok("SM-next-turns-unread", r3.rows === 2 && r3.unread === 1 && r3.un === "1 unread" && r3.badge === "1" && !r3.allDisabled, "…marked unread: bold, and counted", r3);
    await click("#reader-list .rl-allread");
    await sleep(100);
    const r4 = await rd();
    ok("SM-next-turns-all-read", r4.unread === 0 && r4.un === "No unread" && r4.badge === "" && r4.allDisabled, "Mark all read: none unread, the count gone", r4);
    // (a row opened: that turn alone in the log, its bar; Mark unread: back to the list, unread)
    await click("#reader-list .rl-row[data-k='1']");
    await sleep(150);
    const o1 = await ev(`({ item: document.body.classList.contains('reader-item'), pos: document.querySelector('#reader-bar .rb-pos').textContent, turns: [...document.querySelectorAll('#log .turn')].filter((n) => n.offsetParent).length, open: window.__sbFind.openTurn() })`);
    ok("SM-next-turns-open", o1.item && o1.pos === "Turn 2 of 2" && o1.turns === 1 && !!o1.open, "a row opened: its turn alone in the log, with its bar", o1);
    await click("#reader-bar .rb-mark");
    await sleep(150);
    const r5 = await rd();
    ok("SM-next-turns-mark-unread", r5.list && r5.unread === 1 && r5.un === "1 unread", "Mark unread: back to the list, that turn unread again", r5);
    await ev(`(document.querySelector('#reader-list .rl-hi').click(), true)`);
    await sleep(100);
    const hi = await ev(`({ rows: document.querySelectorAll('#reader-list .rl-row').length, none: !document.querySelector('#reader-list .rl-none').hidden })`);
    await ev(`(document.querySelector('#reader-list .rl-hi').click(), true)`);
    await sleep(100);
    ok("SM-next-turns-high", hi.rows === 0 && hi.none && (await rd()).rows === 2, "High only: no high-priority turns here, then all again", hi);
    // (kept with the chat: a reload shows it in Turns, the same turn unread)
    await sleep(1200);
    await ev(`window.__sbChatStore.flush()`);
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&chat` });
    await sleep(500);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.getElementById('reader-list')`);
    await sleep(500);
    const r6 = await rd();
    ok("SM-next-turns-kept", r6.list && r6.rows === 2 && r6.unread === 1, "after a reload: the chat in Turns, the turn marked unread still unread", r6);
    await click(".rd-toggle [data-view=log]");
    await sleep(100);
  };

  // A hidden pane can still contain the previous chat's tab nodes.
  const visibleFile = () => ev(`(() => {
    const pane = document.getElementById('artifacts');
    const tab = pane.querySelector('.tab.on[data-tab]');
    return pane.getBoundingClientRect().width >= 320 && tab?.checkVisibility({ visibilityProperty: true }) &&
      tab.offsetWidth && tab.offsetHeight ? tab.dataset.tab : null;
  })()`);
  // One pass per UI: the next (the default) and the classic (?ui=old). In each: a chat with the in-tab scripted agent
  // that opens a file in a tab beside it; a second chat; back to the first, its file still there; a reload, nothing lost.
  // (the next UI opens on Home (N1, page/home.ts): ?chat, the current chat, is where these cases chat)
  for (const [ui, query] of [["next", "&chat"], ["classic", "&ui=old"]]) {
    await fresh(1600, { query });
    ok(`SM-${ui}-mode`, (await ev(`document.body.classList.contains('ui-next')`)) === (ui === "next"), `the ${ui} UI is the one shown`);
    // (a chat that opens a file in a tab: the scripted agent's code artifact)
    await say("plot a Fourier series", `!!document.querySelector('#artifacts [data-tab]') && document.querySelector('#stop').hidden`);
    const a = await stored();
    const first = a?.threads.find((t) => t.id === a.current);
    const file = await visibleFile();
    ok(`SM-${ui}-file-tab`, !!file && !!first && first.turns >= 1 && first.artifacts >= 1 && (await ev(`document.querySelectorAll('#artifacts [data-tab]').length`)) >= 1, "a chat with the in-tab agent opens its file in a tab beside the chat", { first });
    // (S2: the person opens the turn's first tool row)
    const rows = await ev(`document.querySelectorAll('#log details.tool').length`);
    ok(`SM-${ui}-tool-rows`, rows >= 1, "the turn has its tool rows", rows);
    await ev(`(document.querySelector('#log details.tool:not([open]) summary')?.click(), true)`);
    await sleep(100);
    ok(`SM-${ui}-row-opened`, await ev(`!!document.querySelector('#log details.tool')?.open`), "the person opens a tool row");
    // (a second chat)
    await ev(`(document.getElementById('new').click(), true)`);
    await until(`!document.querySelector('#artifacts [data-tab]') || !document.body.classList.contains('has-artifact')`, 5000);
    await say("What can you do?", `document.querySelector('#stop').hidden && document.querySelectorAll('#threads [data-thread]').length >= 2 && document.querySelectorAll('#log .turn').length >= 1`);
    const b = await stored();
    ok(`SM-${ui}-second-chat`, b.threads.length === 2 && b.current !== first.id, "a second chat, with its own reply", b);
    // (back to the first: its messages and its file are there)
    await ev(`(document.querySelector('#threads [data-thread="${first.id}"]').click(), true)`);
    await until(`!!document.querySelector('#artifacts [data-tab]') && !!document.querySelector('#threads [data-thread="${first.id}"].on')`, 5000);
    await sleep(500); // (the chats' save)
    const back = await stored();
    ok(`SM-${ui}-switch-back`, !!file && await visibleFile() === file && back.current === first.id && back.threads.find((t) => t.id === first.id).entries === first.entries, "back to the first chat: its messages and its file tab are there", back);
    // (S2: the chat drawn again from scratch: the row the person opened is as they left it in the next UI; as before, its
    //  default (closed), in the classic page)
    const reopened = await ev(`!!document.querySelector('#log details.tool')?.open`);
    ok(`SM-${ui}-row-kept`, reopened === (ui === "next"), ui === "next" ? "back in the chat, the tool row the person opened is still open" : "classic: the chat drawn again draws the row closed, as before", reopened);
    // (a reload: the chats, their replies and files, and the UI chosen, all kept; the next UI without its query, remembered)
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&chat` });
    await sleep(500);
    // Workspace opening can finish after the editor appears. The layout mounts just before renderAll().
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.getElementById('sep-side').hasAttribute('aria-valuenow')`);
    const r = await stored();
    const same = JSON.stringify(r.threads.map((t) => [t.id, t.entries, t.turns, t.artifacts]).sort()) === JSON.stringify(back.threads.map((t) => [t.id, t.entries, t.turns, t.artifacts]).sort());
    ok(`SM-${ui}-reload`, same && !!file && await visibleFile() === file && (await ev(`document.querySelectorAll('#threads [data-thread]').length`)) === 2 && (await ev(`document.body.classList.contains('ui-next')`)) === (ui === "next"), "after a reload: both chats, their replies and files, and the UI chosen", { before: back, after: r });
    // (S2: a macro defined in the chat, and a built-in one: rendered in the next UI; the classic page as before, unknown:
    //  KaTeX draws an unknown command in its error colour)
    await say("Notation: $\\newcommand{\\LL}{\\mathcal{L}}$ so $\\LL_p(E)$ over $\\QQ$.", `document.querySelector('#stop').hidden && /plot a Fourier series/.test([...document.querySelectorAll('#log .turn')].pop()?.textContent)`); // (its reply said to its end: what's found below is counted)
    await until(`document.querySelectorAll('#log .user .math .katex, #log .user .math .katex-error').length >= 2`, 15000).catch(notYet);
    const m = await ev(`(() => { const u = [...document.querySelectorAll('#log .user')].pop(); return { math: u?.querySelectorAll('.math').length ?? 0, katex: u?.querySelectorAll('.math .katex').length ?? 0, errs: u?.querySelectorAll('.katex-error, .katex [style*="cc0000"], .katex [style*="204, 0, 0"]').length ?? 0, html: u?.innerHTML.slice(0, 300) }; })()`);
    ok(`SM-${ui}-macros`, ui === "next" ? m.katex >= 2 && m.errs === 0 : m.errs > 0, ui === "next" ? "a macro defined in the chat, and \\QQ, render without errors" : "classic: as before, the macros are unknown to the chat's math", m);
    if (ui === "next") await n5(first.id);
    else ok("SM-classic-n5-absent", await ev(`!document.querySelector('.sb-find, .sb-find-btn, .rd-toggle, .sb-cs-btn, #reader-list, #reader-bar') && window.__sbFind === undefined`), "classic: no find bar, Search chats or Turns view");
    ok(`SM-${ui}-no-errors`, exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }
  // (S3: a draft in the next UI's chat; the classic page then, a chat of its own and a draft in it; the next UI again:
  //  both drafts kept, the next UI's in its composer. The classic page never knew the next UI's chat (it's in the next
  //  UI's store, not the old key) and took its draft for one of a deleted chat)
  {
    const go = async (q) => {
      await send("Page.navigate", { url: `${origin}/agents/?speed=20${q}` });
      await sleep(500);
      await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.getElementById('sep-side').hasAttribute('aria-valuenow')`);
      await sleep(300);
    };
    const type = async (text) => {
      if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
        const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      }
      await until(`!!document.querySelector('#editor textarea')`);
      await ev(`document.querySelector('#editor textarea').focus()`);
      await send("Input.insertText", { text });
      await sleep(1200); // (the draft's write, 300 ms after the last key; the chat's, a moment after)
    };
    const drafts = () => ev(`Object.values(JSON.parse(localStorage.getItem('sagebrush-agents-drafts-v1') ?? '{}')).sort()`);
    await fresh(1600, { query: "&ui=next&chat" });
    await type("next draft");
    await go("&ui=classic");
    await ev(`(document.getElementById('new').click(), true)`);
    await sleep(400);
    await type("classic draft");
    const mid = await drafts();
    await go("&ui=next&chat");
    const end = await drafts();
    const shown = await ev(`(document.querySelector('#editor textarea')?.value ?? document.querySelector('#editor').innerText).trim()`);
    ok("SM-drafts-across-uis", JSON.stringify(end) === JSON.stringify(["classic draft", "next draft"]) && shown === "next draft", "a next UI draft, then a classic chat and draft, then the next UI: both drafts kept, the first in its composer", { mid, end, shown });
  }
  // (S3, the next UI: a second tab of the page opened while the first runs a turn: the turn runs on to its end in the
  //  first, its words all there; the second tab never ends it as interrupted)
  {
    await fresh(1600, { query: "&ui=next&chat", speed: 0.1 });
    await say("plot a Fourier series", `!document.querySelector('#stop').hidden`);
    // (N1b: the next UI's Stop says just "Stop"; the agent is in its tooltip)
    const stopB = await ev(`({ text: document.getElementById('stop').textContent, title: document.getElementById('stop').title })`);
    ok("N1b-stop-label", stopB.text === "Stop" && /^Stop \S/.test(stopB.title), "a turn running: Stop says \"Stop\", the agent named in its tooltip", stopB);
    await until(`window.__sbChatStore.read().then((r) => r.threads.some((t) => t.entries.some((e) => e.kind === 'turn')))`, 30000);
    let t2;
    for (let i = 0; i < 100 && !t2; i++) t2 = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json(), () => sleep(100).then(() => undefined));
    const b = new WebSocket(t2.webSocketDebuggerUrl);
    await socketOpen(b);
    let bn = 0; const bw = new Map();
    b.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && bw.has(m.id)) (bw.get(m.id)(m.result ?? m.error), bw.delete(m.id)); };
    const bsend = (method, params = {}) => browserCall(method, params, (r) => { const id = ++bn; bw.set(id, r); b.send(JSON.stringify({ id, method, params })); return () => bw.delete(id); });
    await bsend("Page.enable"); await plainBox(bsend);
    await bsend("Page.navigate", { url: `${origin}/agents/?speed=0.1&ui=next&chat` });
    await send("Page.bringToFront");
    // (watched as it runs: the turn is never seen ended as interrupted, stored or drawn, while the first tab runs it)
    let seenInterrupted = null;
    for (const t0 = Date.now(); Date.now() - t0 < 90000; await sleep(250)) {
      const v = await ev(`(async () => { const r = await window.__sbChatStore.read(); const t = r.threads.find((x) => x.id === r.current); const tu = t?.entries.filter((e) => e.kind === 'turn').at(-1); return { outcome: tu?.outcome ?? null, drawn: !!document.querySelector('#log .turn')?.innerText.includes('Interrupted'), stop: document.querySelector('#stop').hidden }; })()`);
      if ((v.outcome === "interrupted" || v.drawn) && !seenInterrupted) seenInterrupted = v;
      if (v.stop) break;
    }
    await sleep(1500);
    const end = await ev(`(async () => { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); const t = r.threads.find((x) => x.id === r.current); const tu = t.entries.filter((e) => e.kind === 'turn').at(-1); return { outcome: tu?.outcome, text: tu?.parts.filter((p) => p.kind === 'message').map((p) => p.text).join(' ').slice(0, 40), shown: document.querySelector('#log .turn')?.innerText.includes('Interrupted') }; })()`);
    ok("SM-two-tabs", !seenInterrupted && end.outcome === "completed" && /^Here's a script/.test(end.text) && !end.shown, "a second tab opened mid-turn: the turn completes in the first, its reply whole, never ended as interrupted", { seenInterrupted, end });
    b.close();
    await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t2.id}`).catch(() => {});
  }
  // ---- N1, the next UI's Home and places (page/home.ts, the prototype's one mode): the page opens on Home (brand,
  //  New buttons, files at full width with tabs of their own); the address says the place (?home[&file=], ?chat=), Back
  //  and Forward go between places; the chat's ✕ goes Home; "☰ Artifacts (n)" is in the header; the header has no
  //  classic Connect/Use your own Claude, wordmark, Files|Agents switch or Tasks. The classic page has none of it.
  {
    const vis = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; })()`;
    const place = () => ev(`({ home: document.body.classList.contains('file-main'), empty: document.body.classList.contains('home-empty'), search: location.search, current: window.__sbChatStore ? null : null })`);
    const click = async (sel) => {
      const p = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      if (!p) return false;
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 });
      return true;
    };
    await fresh(1600, { query: "&ui=next" });
    const h = await ev(`(() => { const d = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).display : null; }; return { home: document.body.classList.contains('file-main') && document.body.classList.contains('home-empty'), shown: ${vis("#home")}, main: document.querySelector('main').getBoundingClientRect().width, search: location.search, brand: ${vis("#brand")} && document.getElementById('brand').textContent, agents: ${vis("nav.side .brand > span.brand-name")}, sw: !!document.querySelector('nav.side .sb-mode'), wordmark: d('.top .wordmark'), tasks: d('#tasks'), buttons: [...document.querySelectorAll('#home [data-home]')].filter((b) => !b.hidden).map((b) => b.textContent) }; })()`);
    ok("N1-home-start", h.home && h.shown && h.main === 0 && /^\?home(&|$)/.test(h.search) && h.brand === "Sagebrush" && !h.agents && !h.sw, "the next UI opens on Home: where to start at full width, the chat hidden, the address ?home, the brand Sagebrush (no Agents title, no Files|Agents switch)", h);
    ok("N1-home-buttons", ["New notebook", "New LaTeX document", "New whiteboard", "New agent", "Examples…"].every((t) => h.buttons.includes(t)), "Home's New buttons: notebook, LaTeX, whiteboard, agent, Examples", h.buttons);
    // (New agent: the chat, its address; the header without the classic page's buttons)
    await click("#home [data-home=chat]");
    await until(`!document.body.classList.contains('file-main') && /[?&]chat=/.test(location.search)`, 5000);
    const c = await ev(`(() => { const d = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).display : null; }; return { search: location.search, main: document.querySelector('main').getBoundingClientRect().width, x: ${vis("#chat-close")}, howto: ${vis("#howto")}, connect: ${vis("#connect")}, wordmark: d('.top .wordmark'), tasks: d('#tasks'), on: !!document.querySelector('#threads .thread.on') }; })()`);
    ok("N1-new-agent", c.main > 600 && !c.x && c.on, "Home's New agent: a chat shown, no ✕ in its header, its row marked in the list", c);
    ok("N1-header-clean", !c.howto && !c.connect && c.wordmark === "none" && c.tasks === "none", "the next UI's header: no Use your own Claude, no Connect Claude, no wordmark; no Tasks heading", c);
    const chatUrl = c.search;
    // (the brand: Home, a new history entry; Back: the chat; Forward: Home)
    await click("#brand");
    await until(`document.body.classList.contains('file-main') && /^\\?home/.test(location.search)`, 5000);
    ok("N1-close", true, "from a chat the brand goes Home, the address ?home");
    await ev(`(history.back(), true)`);
    await until(`!document.body.classList.contains('file-main') && location.search === ${JSON.stringify(chatUrl)}`, 5000).catch(notYet);
    const back = await place();
    ok("N1-back", !back.home && back.search === chatUrl, "Back: the chat again, its address", back);
    await ev(`(history.forward(), true)`);
    await until(`document.body.classList.contains('file-main')`, 5000).catch(notYet);
    const fwd = await place();
    ok("N1-forward", fwd.home && /^\?home/.test(fwd.search), "Forward: Home again", fwd);
    // (Home's New notebook: made in this browser's files, opened in Home at full width, its tab Home's; the address
    //  names it; a reload shows it again)
    await click("#home [data-home=notebook]");
    await until(`!!document.querySelector('#artifacts [data-tab]') && document.body.classList.contains('has-artifact') && document.body.classList.contains('file-main')`, 20000);
    const f = await ev(`(() => { const a = document.getElementById('artifacts').getBoundingClientRect(), n = document.querySelector('nav.side').getBoundingClientRect(); return { pane: a.width, room: innerWidth - n.width, tabs: [...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab), search: location.search, full: !!document.querySelector('#artifacts #full'), side: !!document.querySelector('#artifacts #pane-side'), main: document.querySelector('main').getBoundingClientRect().width }; })()`);
    ok("N1-home-file", Math.abs(f.pane - f.room) < 30 && f.main === 0 && f.tabs.length === 1 && /^\/Untitled.*\.ipynb$/.test(f.tabs[0]) && f.search.includes("file=" + encodeURIComponent(f.tabs[0])) && !f.full && f.side, "Home's New notebook: open in Home at full width, its tab Home's, the address naming it; no full screen there", f);
    await send("Page.reload");
    await sleep(500);
    await until(`document.readyState === 'complete' && document.body.classList.contains('file-main') && !!document.querySelector('#artifacts [data-tab]')`, 20000).catch(notYet);
    const kept = await ev(`({ tabs: [...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab), home: document.body.classList.contains('file-main'), stored: JSON.parse(localStorage.getItem('sb-home-tabs-v1') ?? 'null') })`);
    ok("N1-home-tabs-kept", kept.home && JSON.stringify(kept.tabs) === JSON.stringify(f.tabs) && kept.stored?.open === f.tabs[0], "after a reload: Home, with its tab, kept in this browser", kept);
    // (the sidebar hidden in Home: Home's own corner button in the pane's head shows it again)
    await ev(`(document.getElementById('sidetoggle').click(), true)`);
    await sleep(200);
    const ps = await ev(`({ hidden: document.body.classList.contains('side-hidden'), btn: ${vis("#pane-side")} })`);
    await click("#pane-side");
    await sleep(200);
    const ps2 = await ev(`document.body.classList.contains('side-hidden')`);
    ok("N1-pane-side", ps.hidden && ps.btn && !ps2, "Home with a file, the sidebar hidden: the pane's own corner button, which shows it again", { ps, after: ps2 });
    // (a chat from the list while Home is shown: the chat; then a file clicked in the sidebar opens beside it, not in Home)
    await click("#threads .thread");
    await until(`!document.body.classList.contains('file-main') && !!document.querySelector('#threads .thread.on')`, 5000);
    await sleep(500);
    // (the next UI's Files tree (N3, web/workspace/files-tree.ts): the file's row in This browser's place, once the tree
    //  has listed it after the reload (about 1.5 s: a click before it would land on "Loading…"))
    const rowSel = `#side-files-body .ft-row[data-place="browser"][data-path=${JSON.stringify(f.tabs[0])}]`;
    await until(`!!document.querySelector(${JSON.stringify(rowSel)})`, 10000).catch(notYet);
    await click(rowSel);
    await until(`document.body.classList.contains('has-artifact') && !!document.querySelector('#artifacts [data-tab]')`, 10000).catch(notYet);
    const bc = await ev(`({ home: document.body.classList.contains('file-main'), main: document.querySelector('main').getBoundingClientRect().width, pane: document.getElementById('artifacts').getBoundingClientRect().width, search: location.search, toHome: !!document.querySelector('#artifacts #to-home'), x: ${vis("#chat-close")} })`);
    ok("N1-file-beside-chat", !bc.home && bc.main > 400 && bc.pane > 300 && /[?&]chat=/.test(bc.search) && bc.toHome && !bc.x, "from the chat, a file in the sidebar opens beside the chat (with ⇱ to Home), the only ✕ the pane's", bc);
    // (N1b: "☰ Artifacts (n)" follows the file just opened from the tree, without the chat being drawn again)
    const at = await ev(`(() => { const b = document.getElementById('arts-top'); return { shown: !b.hidden && b.getBoundingClientRect().width > 0, text: b.textContent, tabs: document.querySelectorAll('#artifacts [data-tab]').length }; })()`);
    ok("N1b-arts-top-tree", at.shown && at.text === `☰ Artifacts (${at.tabs})` && at.tabs >= 1, "a file opened from the Files tree beside a chat: ☰ Artifacts (n) shows it at once", at);
    const as = await ev(`({ shown: ${vis("#arts-top")}, text: document.getElementById('arts-top').textContent, dialog: (document.getElementById('arts-top').click(), document.querySelectorAll('dialog.arts-dlg[open] .arts-item').length) })`);
    await ev(`(document.querySelector('dialog.arts-dlg[open]')?.close(), true)`);
    ok("N1-arts-side", as.shown && as.text === "☰ Artifacts (1)" && as.dialog === 1, "a file opened from the sidebar beside an empty chat is counted in ☰ Artifacts (n) at once, and listed there", as);
    // (Home's tab closed: Home's start again; the sidebar hidden there: Home's own corner button)
    await click("#brand");
    await until(`document.body.classList.contains('file-main') && !!document.querySelector('#artifacts #close')`, 5000);
    await click("#artifacts #close");
    await until(`document.body.classList.contains('home-empty')`, 10000).catch(notYet);
    await ev(`(document.getElementById('sidetoggle').click(), true)`);
    await sleep(200);
    const hs = await ev(`({ empty: document.body.classList.contains('home-empty'), btn: ${vis("#home-side")}, search: location.search })`);
    await click("#home-side");
    await sleep(200);
    ok("N1-home-side", hs.empty && hs.btn && /^\?home(&|$)/.test(hs.search) && !(await ev(`document.body.classList.contains('side-hidden')`)), "Home's file closed: Home's start, the address ?home; the sidebar hidden there, Home's corner button shows it", hs);
    // (Home left with no file open: Back to it, and a reload, show it so, its closed file not opened again)
    await click("#home [data-home=chat]");
    await until(`!document.body.classList.contains('file-main') && /[?&]chat=/.test(location.search)`, 5000);
    await ev(`(history.back(), true)`);
    await until(`document.body.classList.contains('file-main')`, 5000).catch(notYet);
    await sleep(500);
    const eb = await place();
    ok("N1-empty-back", eb.home && eb.empty && /^\?home(&|$)/.test(eb.search) && !eb.search.includes("file="), "Back to Home left with its pane closed: no file open, the address ?home", eb);
    const row = `#side-files-body [data-path=${JSON.stringify(f.tabs[0])}]`;
    await send("Page.reload");
    await sleep(500);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.querySelector(${JSON.stringify(row)})`, 20000);
    await sleep(500);
    const er = await place();
    ok("N1-empty-reload", er.home && er.empty && !er.search.includes("file="), "and after a reload: still no file open", er);
    // (a narrow window: the chat list asked for from a file's head opens over the file)
    await click(row);
    await until(`!!document.querySelector('#artifacts #pane-side')`, 10000);
    await size(700);
    await sleep(400);
    await click("#pane-side");
    await sleep(500);
    const nw = await ev(`(() => { const e = document.getElementById('new'), r = e.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { open: document.body.classList.contains('nav-open'), hit: !!at && e.contains(at), at: at?.id || at?.className }; })()`);
    ok("N1-narrow-side", nw.open && nw.hit, "at 700 px, Home with a file: its corner button shows the chat list over the file, where New chat can be clicked", nw);
    await ev(`(document.body.classList.remove('nav-open'), true)`);
    await size(1600);
    await sleep(300);
    // (two chats, then Home. The first deleted: Back to its entry, the address says the place shown, never that chat. The
    //  second, the chat last shown, deleted from Home: Home stays, with its file)
    const newChat = async () => {
      const was = await ev(`location.search`);
      await click("#new");
      await until(`!document.body.classList.contains('file-main') && /[?&]chat=/.test(location.search) && location.search !== ${JSON.stringify(was)}`, 5000);
      // (words in its box: an empty chat is listed only while it's shown)
      await typed("words");
      return ev(`new URLSearchParams(location.search).get('chat')`);
    };
    const older = await newChat(), gone = await newChat();
    await click("#brand");
    await until(`document.body.classList.contains('file-main') && !!document.querySelector('#artifacts [data-tab]')`, 5000);
    const home = () => ev(`({ home: document.body.classList.contains('file-main'), pane: document.body.classList.contains('has-artifact'), file: new URLSearchParams(location.search).get('file'), chat: new URLSearchParams(location.search).get('chat'), chats: [...document.querySelectorAll('#threads .thread')].map((b) => b.dataset.thread) })`);
    const del = `(window.confirm = () => true, document.querySelector('#threads .trow:has([data-thread="ID"]) .thread-more').click(), [...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Delete').click(), true)`;
    await ev(del.replace("ID", older));
    await until(`!document.querySelector('#threads [data-thread="${older}"]')`, 5000);
    await ev(`(history.go(-2), true)`);
    await sleep(1000);
    const bd = await home();
    ok("N1-back-deleted", bd.home && bd.pane && bd.chat === null && bd.file === f.tabs[0], "Back to a chat deleted since: the place shown stays, and the address says that one", bd);
    await ev(del.replace("ID", gone));
    await until(`!document.querySelector('#threads [data-thread="${gone}"]')`, 5000);
    await sleep(500);
    const dh = await home();
    ok("N1-delete-home", dh.home && dh.pane && dh.file === f.tabs[0] && dh.chats.length > 0, "a chat deleted from Home: Home still shown, with its file and its address", dh);
    // (and one deleted in another tab, the chat this tab last showed)
    const other = await newChat();
    await click("#brand");
    await until(`document.body.classList.contains('file-main') && !!document.querySelector('#artifacts [data-tab]')`, 5000);
    await ev(`window.__sbChatStore.flush().then(() => true)`);
    {
      const t2 = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json());
      const b = new WebSocket(t2.webSocketDebuggerUrl);
      await socketOpen(b);
      let bn = 0; const bw = new Map();
      b.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && bw.has(m.id)) (bw.get(m.id)(m.result ?? m.error), bw.delete(m.id)); };
      const bsend = (method, params = {}) => browserCall(method, params, (r) => { const id = ++bn; bw.set(id, r); b.send(JSON.stringify({ id, method, params })); return () => bw.delete(id); });
      const bev = async (expression) => (await bsend("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
      await bsend("Page.enable"); await plainBox(bsend);
      await bsend("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next&home` });
      for (let i = 0; i < 200 && !(await bev(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.querySelector('#threads [data-thread="${other}"]')`)); i++) await sleep(100);
      await sleep(300);
      await bev(del.replace("ID", other));
      await sleep(300);
      await bev(`window.__sbChatStore.flush().then(() => true)`);
      await send("Page.bringToFront");
      await until(`!document.querySelector('#threads [data-thread="${other}"]')`, 10000).catch(notYet);
      await sleep(500);
      b.close();
      await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t2.id}`).catch(() => {});
    }
    const od = await home();
    ok("N1-delete-other-tab", !od.chats.includes(other) && od.home && od.pane && od.file === f.tabs[0], "a chat deleted in another tab while Home is shown here: Home still shown, with its file and its address", od);
    // (?new, from Home, with a chat that has something in it: one step of the history, so Back is Home again)
    await click("#threads .thread");
    await until(`!document.body.classList.contains('file-main')`, 5000);
    await say("What can you do?", `document.querySelector('#stop').hidden && document.querySelectorAll('#log .turn').length >= 1`);
    const said = await ev(`new URLSearchParams(location.search).get('chat')`);
    await click("#brand");
    await until(`document.body.classList.contains('file-main')`, 5000);
    await ev(`window.__sbChatStore.flush().then(() => true)`);
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next&new` });
    await sleep(500);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && /[?&]chat=/.test(location.search)`, 20000).catch(notYet);
    await sleep(500);
    const nn = await home();
    ok("N1-new-fresh", !nn.home && nn.chat && nn.chat !== said && (await ev(`!document.querySelector('#log .turn')`)), "?new: a new, empty chat, the address its own", nn);
    await ev(`(history.back(), true)`);
    await sleep(500);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.body.classList.contains('file-main')`, 8000).catch(notYet);
    const nb = await home();
    ok("N1-new-back", nb.home && nb.chat === null, "Back from ?new: Home, where the person came from, not the chat before", nb);
    ok("N1-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }
  // ---- N1: "☰ Artifacts (n)" in the chat's header (in place of the chat's ☰ row and the pane's ☰), folding with the
  //  header beside an open pane, never drawn past the chat
  {
    await fresh(1600, { query: "&ui=next&chat" });
    await say("plot a Fourier series", `!!document.querySelector('#artifacts [data-tab]') && document.querySelector('#stop').hidden`);
    const a = await ev(`(() => { const b = document.getElementById('arts-top'); return { shown: !b.hidden && b.getBoundingClientRect().width > 0, text: b.textContent, n: document.querySelectorAll('#artifacts [data-tab]').length, row: !document.getElementById('all-arts-chat').hidden, paneAll: !!document.querySelector('#artifacts #all-arts') }; })()`);
    ok("N1-arts-top", a.shown && a.text === `☰ Artifacts (${a.n})` && !a.row && !a.paneAll, "☰ Artifacts (n) in the header, the count the chat's; no ☰ row in the chat, none in the pane's head", a);
    await ev(`(document.getElementById('arts-top').click(), true)`);
    await until(`!!document.querySelector('dialog.arts-dlg[open]')`, 5000).catch(notYet);
    ok("N1-arts-top-opens", await ev(`!!document.querySelector('dialog.arts-dlg[open] .arts-item')`), "☰ Artifacts (n) opens everything the chat has made");
    await ev(`(document.querySelector('dialog.arts-dlg[open]')?.close(), true)`);
    for (const width of [1600, 1100, 960]) {
      await size(width);
      await sleep(400);
      const g = await ev(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), t = r('.top'), b = r('#arts-top'), m = r('main'), w = r('#who'); return { top: t.height, rows: Math.round(t.height / Math.max(1, w.height)), artsRight: b.right, artsTop: b.top, mainRight: m.right, headTop: t.top, headBottom: t.bottom, artsW: b.width }; })()`);
      ok(`N1-header-fold-${width}`, g.artsW > 0 && g.artsRight <= g.mainRight + 1 && g.artsTop >= g.headTop && g.artsTop < g.headBottom, `at ${width} px beside the pane, ☰ Artifacts stays in the chat's header (folding onto a row of its own as needed), never past the chat`, g);
    }
    await size(1600);
  }
  // ---- N1b: the shell's details as in the prototype: ⋯ on any chat row on hover and focus (on every row on a touch
  //  screen); the place menu's "3D view"; a newer build said by the side panel's toggles; the chats read early
  {
    await fresh(1600, { query: "&ui=next&chat" });
    await use();
    await ev(`(document.getElementById('new').click(), true)`);
    await until(`document.querySelectorAll('#threads .trow').length >= 2`, 5000);
    await sleep(300);
    // (headless Chromium is a touch screen to CSS (hover: none), and CDP can't say otherwise: the touch screen's rule is
    //  checked as it is, then turned off here, so the page is as on a computer with a mouse)
    const other = `[...document.querySelectorAll('#threads .trow')].find((r) => !r.querySelector('.thread.on'))`;
    const touch = await ev(`[...document.querySelectorAll('#threads .trow .thread-more')].map((b) => getComputedStyle(b).visibility)`);
    const mouseOnly = (on) => ev(`(() => { let n = 0; for (const ss of document.styleSheets) { let rules; try { rules = ss.cssRules; } catch { continue; } for (const r of rules) if (r instanceof CSSMediaRule && /#threads .trow .thread-more/.test(r.cssText) && /hover: none/.test(r.conditionText ?? r.media.mediaText)) { r.media.mediaText = ${on} ? 'not all' : '(hover: none), (pointer: coarse)'; n++; } } return n; })()`);
    const turnedOff = await mouseOnly(true);
    // (a row not selected: its ⋯ hidden, then shown under the pointer and with the focus in its row)
    const moreVis = () => ev(`getComputedStyle(${other}.querySelector('.thread-more')).visibility`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 500 });
    await sleep(100);
    const idle = await moreVis();
    const [hx, hy] = await ev(`(() => { const r = ${other}.getBoundingClientRect(); return [r.x + 40, r.y + r.height / 2]; })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: hx, y: hy });
    await sleep(100);
    const hover = await moreVis();
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 500 });
    await sleep(100);
    await ev(`(${other}.querySelector('.thread').focus(), true)`);
    await sleep(100);
    const focus = await moreVis();
    await ev(`(document.activeElement.blur(), true)`);
    await mouseOnly(false);
    ok("N1b-thread-more", turnedOff === 1 && idle === "hidden" && hover === "visible" && focus === "visible" && touch.length >= 2 && touch.every((v) => v === "visible"), "a chat's ⋯: on hover and with the focus in its row, on any chat; on a touch screen on every chat", { turnedOff, idle, hover, focus, touch });
    // (the place's ⋯: "3D view" first, which opens This browser's files in the 3D view)
    await ev(`(document.querySelector('#side-files-body .ft-row.ft-place[data-place="browser"] [aria-label^="More for"]').click(), true)`);
    await until(`!!document.querySelector('.ft-menu button')`, 5000);
    const items = await ev(`[...document.querySelectorAll('.ft-menu button')].map((b) => b.firstElementChild?.textContent ?? b.textContent)`);
    await ev(`([...document.querySelectorAll('.ft-menu button')].find((b) => (b.firstElementChild?.textContent ?? b.textContent) === '3D view')?.click(), true)`);
    const opened = await until(`!!document.querySelector('[role=dialog][aria-label="All files in the 3D view"]')`, 15000).then(() => true, notYet);
    ok("N1b-place-3d", items[0] === "3D view" && items.includes("New notebook") && opened, "the place menu starts with \"3D view\", which opens the place's files in the 3D view (as Explore in 3D)", { items: items.slice(0, 3), opened });
    await ev(`([...document.querySelectorAll('[role=dialog][aria-label$="in the 3D view"] button')].find((b) => /Close/.test(b.textContent))?.click(), true)`);
    await until(`!document.querySelector('[role=dialog][aria-label$="in the 3D view"]')`, 5000).catch(notYet);
    // (a newer build: this page's id is build.json's; build.json saying another: the toggles' dot, their tooltip, Reload)
    const own = await ev(`fetch('/agents/build.json', { cache: 'no-store' }).then((r) => r.json()).then((j) => ({ page: window.__sbPageBuild, file: j.build }))`);
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/build.json*" }] });
    fetchRoute = () => ({ responseCode: 200, body: JSON.stringify({ build: "0123456789abcdef" }) });
    await ev(`window.__sbCheckPageBuild()`);
    fetchRoute = null;
    await send("Fetch.disable");
    const stale = await ev(`({ stale: document.body.classList.contains('page-stale'), reload: !document.getElementById('page-reload').hidden && document.getElementById('page-reload').getBoundingClientRect().width > 0, title: document.getElementById('sidetoggle').title, dot: getComputedStyle(document.getElementById('sidetoggle'), '::after').content })`);
    ok("N1b-page-version", /^[0-9a-f]{16}$/.test(own.page ?? "") && own.page === own.file && stale.stale && stale.reload && /newer version/.test(stale.title) && stale.dot !== "none", "this page's build is build.json's; a newer one there: a dot on the side panel's toggle, its tooltip says so, and Reload", { own, stale });
    // (the chats, read as the page loads (chats-early.js): the next UI only)
    ok("N1b-chats-early", await ev(`window.__sbChatsEarly instanceof Promise && performance.getEntriesByName('sb-chats-early').length === 1`), "the next UI reads its chats as the page loads (chats-early.js)");
  }
  // ---- the keyboard alone: after a chat is renamed, pinned or deleted from its ⋯, and the search closed, it goes on from
  //  there, not from the page's start; the send menu opens with it; and the two headings show it
  {
    await fresh(1600, { query: "&ui=next&chat" });
    const press = async (key, vk = { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38 }[key]) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: vk, ...(type === "keyDown" && key === "Enter" ? { text: "\r" } : {}) }); await sleep(120); };
    // (where the keyboard is: a chat's row, else the element's id, label or name)
    const on = () => ev(`(() => { const e = document.activeElement; return e.closest("#threads .trow")?.querySelector(".thread")?.dataset.thread ?? (e.id || e.getAttribute("aria-label") || e.tagName); })()`);
    // (a chat's ⋯ opened with Enter, gone down to `label`, Enter)
    const keyed = async (id, label) => {
      await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').closest(".trow").querySelector(".thread-more").focus(), true)`);
      await press("Enter");
      for (let i = 0; i < 12 && (await ev(`document.activeElement.textContent`)) !== label; i++) await press("ArrowDown");
      await press("Enter");
    };
    const rows = () => ev(`[...document.querySelectorAll("#threads .thread")].map((b) => b.dataset.thread)`);
    await use();
    for (let k = 2; k <= 4; k++) { await click("#new"); await until(`document.querySelectorAll("#threads .thread").length >= ${k}`, 5000); await use(); } // (an empty chat is listed only while it's shown)
    const [a, b, c] = await rows();
    await keyed(b, "Rename");
    await send("Input.insertText", { text: "Named by key" });
    await press("Enter");
    const named = await on(), title = await ev(`document.querySelector('#threads .thread[data-thread="${b}"]').textContent`);
    await keyed(b, "Rename"); await press("Escape");
    const left = await on();
    ok("SM-key-rename", named === b && left === b && title === "Named by key", "a chat renamed with the keyboard, or the renaming left: the focus on its row", { b, named, left, title });
    await keyed(b, "Pin");
    ok("SM-key-pin", (await on()) === b && (await ev(`!!document.querySelector("#threads .tpin")`)), "…pinned: on its row, where it is now", { b, on: await on() });
    await ev(`(window.confirm = () => true, true)`);
    await keyed(a, "Delete");
    await sleep(300);
    ok("SM-key-delete", (await on()) === c && !(await rows()).includes(a), "…deleted: on the next chat's row", { a, c, on: await on(), rows: await rows() });
    await ev(`(document.querySelector("#side-agents .sb-cs-btn").focus(), true)`);
    await press("Enter");
    await send("Input.insertText", { text: "stream" });
    const inSearch = await ev(`document.activeElement.matches(".sb-cs input")`);
    await press("Escape");
    ok("SM-key-search", inSearch && (await ev(`document.activeElement.matches(".sb-cs-btn") && document.querySelector(".sb-cs").hidden`)), "the chat search closed with Escape: the focus on Search chats", { inSearch, on: await on() });
    await ev(`(document.querySelector("#send-mode").focus(), true)`);
    await press("Enter");
    const m1 = await on(); await press("ArrowDown"); const m2 = await on(); await press("ArrowDown"); const m3 = await on(); await press("ArrowUp"); const m4 = await on();
    await press("Escape");
    ok("SM-key-send-menu", [m1, m2, m3, m4].join() === "send-primary,note,send-primary,note" && (await on()) === "send-mode" && (await ev(`document.querySelector("#send-menu").hidden`)), "the send menu opened with a key: its first entry has the focus, the arrows go round, Escape goes back to its button", { m1, m2, m3, m4, on: await on() });
    // (a key held down: what it repeats does nothing more)
    const hold = async (key = "Enter", vk = 13) => { for (const type of ["keyDown", "keyDown", "keyDown", "keyUp"]) { await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: vk, autoRepeat: type === "keyDown" && holds++ > 0, ...(type === "keyDown" ? { text: "\r" } : {}) }); } holds = 0; await sleep(120); };
    let holds = 0;
    const cur = () => ev(`document.querySelector("#threads .trow.on .thread, #threads .thread.on, #threads .thread[aria-current]")?.dataset.thread ?? location.search`), was = await cur(), other = (await rows()).find((x) => x !== was && !was.includes(x));
    const down = async (id, label) => { await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').closest(".trow").querySelector(".thread-more").focus(), true)`); await press("Enter"); for (let i = 0; i < 12 && (await ev(`document.activeElement.textContent`)) !== label; i++) await press("ArrowDown"); };
    const pin0 = await ev(`[...document.querySelectorAll("#threads .thread")].find((x) => x.dataset.thread === ${JSON.stringify(other)}).closest(".trow").querySelector(".tpin") ? "Unpin" : "Pin"`);
    await down(other, pin0); await hold();
    const h1 = [await cur(), await on()]; await down(other, "Rename"); await press("Enter"); await send("Input.insertText", { text: "Held" }); await hold();
    ok("SM-key-held", h1[0] === was && h1[1] === other && (await cur()) === was && (await on()) === other, "Enter held down on Pin, or at a renaming's end: the chat isn't opened by it", { was, other, h1, now: [await cur(), await on()] });
    await down(other, "Rename"); await press("Enter"); await send("Input.insertText", { text: "By Tab" }); await press("Tab");
    ok("SM-key-rename-tab", (await on()) === other && (await ev(`document.activeElement.matches(".thread-more")`)) && (await ev(`document.querySelector('#threads .thread[data-thread="${other}"]').textContent`)) === "By Tab", "Tab ends a renaming too, and goes on to the row's own ⋯", await on());
    await ev(`(document.querySelector("#side-agents .sb-cs-btn").focus(), true)`); await press("Enter");
    await ev(`([...document.querySelectorAll(".sb-cs button")].find((x) => /Close search/.test(x.title + x.getAttribute("aria-label"))).focus(), true)`); await hold();
    const shut = await ev(`document.activeElement.matches(".sb-cs-btn") && document.querySelector(".sb-cs").hidden`);
    await press("Enter"); await press("Tab"); await press("Escape");
    ok("SM-key-search-held", shut && (await ev(`document.activeElement.matches(".sb-cs-btn") && document.querySelector(".sb-cs").hidden`)), "Enter held down on Close search: it stays closed; Escape closes it from its other controls too", { shut, on: await on() });
    // (the entry the keyboard is on goes, as when the turn ends)
    await ev(`(document.querySelector("#send-mode").focus(), true)`); await press("Enter");
    const gone = await ev(`(() => { const e = document.activeElement; e.hidden = true; void e.offsetTop; return e.id; })()`); await sleep(150);
    const m5 = await on(); await ev(`(document.getElementById(${JSON.stringify(gone)}).hidden = false, true)`); await press("Escape");
    ok("SM-key-send-gone", gone === "send-primary" && m5 === "note" && (await on()) === "send-mode", "the send menu's entry that has the focus goes: the next has it, and Escape still goes back to the button", { gone, m5, on: await on() });
    // (a long list, each with words typed in it: the chat pinned is moved to its top, and is in sight there, and when it's unpinned)
    for (let k = 0; k < 24; k++) { await ev(`(document.querySelector("#new").click(), true)`); await sleep(60); await use(); }
    await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 650, deviceScaleFactor: 1, mobile: false }); await sleep(200);
    const seenRow = () => ev(`(() => { const r = document.activeElement.getBoundingClientRect(), l = document.querySelector("#threads").getBoundingClientRect(); return [r.top >= l.top - 1 && r.bottom <= l.bottom + 1, Math.round(r.top), Math.round(l.top), Math.round(l.bottom)]; })()`);
    const last = (await rows()).at(-1), n24 = (await rows()).length;
    await keyed(last, "Pin"); const p1 = [await on(), ...(await seenRow())]; await keyed(last, "Unpin"); const p2 = [await on(), ...(await seenRow())];
    ok("SM-key-pin-long", n24 > 15 && p1[0] === last && p1[1] && p2[0] === last && p2[1], "pinned and unpinned in a long list: its row, with the focus, is in sight", { n24, last, p1, p2 });
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    const rings = [];
    for (const id of ["side-agents", "side-files"]) { await ev(`(document.querySelector("#${id} .sec-h").focus(), true)`); rings.push(await ev(`(() => { const e = document.activeElement, s = getComputedStyle(e); return e.matches(".sec-h:focus-visible") && s.outlineStyle === "solid" && parseFloat(s.outlineWidth) >= 2; })()`)); }
    ok("SM-key-headings", rings.every(Boolean), "the Agents and Files headings show the keyboard's focus", rings);
    ok("SM-key-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }
  // ---- N1: the agent chooser's Open model card (Claude and Codex in the tab offered): open models are reachable
  //  (they weren't: the header's status opened only Claude and Codex); and where the chooser can't load, the status
  //  opens its popover (it never opened in that mode)
  {
    // (the in-browser agents' chooser is the page's own (page/linux-frame.ts); this loopback page is given a loopback Linux
    //  origin (workspace/linux-origin.ts), never loaded here: no turn is sent)
    await fresh(1600, { query: "&ui=next&chat" });
    await ev(`(localStorage.setItem('lp-linux-origin', 'http://localhost:1'), true)`);
    await send("Page.reload");
    await sleep(500);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(800);
    await ev(`(document.getElementById('who').click(), true)`);
    await until(`!!document.querySelector('.lp-dlg .om-open-opt')`, 10000).catch(notYet);
    const card = await ev(`(() => { const b = document.querySelector('.lp-dlg .om-open-opt'); return b && { text: b.textContent, pi: !!b.querySelector('svg.pi-mark'), cards: document.querySelectorAll('.lp-dlg .lp-two .lp-agent').length, note: document.querySelector('.lp-dlg .om-where-note')?.textContent ?? null }; })()`);
    ok("N1-chooser-card", !!card && /Open model/.test(card.text) && /WebLLM/.test(card.text) && card.pi && card.cards === 3 && /run in this browser/.test(card.note ?? ""), "the agent chooser: Claude, Codex and an Open model card with Pi's mark, and the line about where they run", card);
    await ev(`(document.querySelector('.lp-dlg .om-open-opt').click(), true)`);
    const picker = `[...document.querySelectorAll('h2')].find((h) => h.textContent === 'Use an open model')`;
    await until(`!!${picker}`, 20000).catch(notYet);
    const pk = await ev(`({ picker: !!${picker}, chooser: !!document.querySelector('.lp-dlg') })`);
    ok("N1-chooser-picker", pk.picker && !pk.chooser, "the Open model card: the chooser closes, the open models' picker opens", pk);
    await ev(`(() => { const h = ${picker}; [...(h?.parentElement?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Cancel')?.click(); return true; })()`);
    await sleep(300);
    ok("N1-chooser-noframe", await ev(`!document.querySelector('.lp-panel') && !document.querySelector('iframe[src*="/linux/frame"]')`), "choosing never makes the Linux frame: it waits for a turn or >_");
    // (they aren't offered (no Linux origin for this page; or, on the site, an account that may not): the status's popover)
    await fresh(1600, { query: "&ui=next&chat" });
    await sleep(500);
    await ev(`(document.getElementById('who').click(), true)`);
    await until(`!document.getElementById('who-info').hidden`, 10000).catch(notYet);
    const pop = await ev(`({ shown: !document.getElementById('who-info').hidden, om: !!document.querySelector('#who-info .om-who-use'), expanded: document.getElementById('who').getAttribute('aria-expanded') })`);
    ok("N1-who-fallback", pop.shown && pop.om && pop.expanded === "true", "Claude and Codex not offered in this browser: the status opens its popover, with the open models' entry", pop);
  }
  // ---- N1: the classic page as it was: no Home, the address left alone, the Agents title and its switch, the wordmark
  {
    await fresh(1600, { query: "&ui=old" });
    const k = await ev(`(() => { const d = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).display : null; }; return { next: document.body.classList.contains('ui-next'), home: document.body.classList.contains('file-main'), search: location.search, brand: d('#brand'), agents: d('nav.side .brand > span.brand-name'), sw: !!document.querySelector('nav.side .sb-mode'), wordmark: d('.top .wordmark'), homeSec: d('#home'), x: d('#chat-close'), arts: document.getElementById('arts-top').hidden, main: document.querySelector('main').getBoundingClientRect().width }; })()`);
    ok("N1b-classic", await ev(`window.__sbChatsEarly === undefined && window.__sbPageBuild === undefined && document.getElementById('page-reload').hidden && document.getElementById('stop').textContent.startsWith('Stop ') && document.getElementById('stop').textContent !== 'Stop '`), "the classic page: no early chats' read, no build check, its Stop named after the agent, as before");
    ok("N1-classic", !k.next && !k.home && k.search === "?speed=20&ui=old" && k.brand === "none" && k.agents !== "none" && k.sw && k.wordmark !== "none" && k.homeSec === "none" && k.x === "none" && k.arts && k.main > 600, "the classic page: no Home, its address left alone, Agents and its switch, the wordmark; none of the next UI's header", k);
  }
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
