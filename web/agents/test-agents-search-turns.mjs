// ci: web-artifacts.1 order=24 runner=bun chrome
// The Agents page's find in this chat, Search chats and the Turns view (the next UI: page/search-turns.ts) where they
// meet each other and the rest of the page, over chats put in its store: a turn marked unread stays so with the find bar
// open; a hit far down a long turn is scrolled to from the list; a search still to come stops with the bar; the same words
// searched again as the bar opens again; one made before the chat is drawn is gone to once it is; a result of Search chats opens at its own place (a message a steer split; past
// the 10,000 matches kept), its caps said; Search chats opens where its section is folded or its sidebar away; j then o
// (or Enter) from the Turns button; a sign-in error in the page's words. (What's found and what's read, apart from any page:
// agent-chat/test-search.mjs, test-reader.mjs.)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-search-turns.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

// ---- the chats
const user = (id, text, extra = {}) => ({ kind: "user", id, text, mode: "sent", time: 1000, ...extra });
const said = (id, text) => ({ kind: "message", id, revision: 1, text, truncated: false });
const turn = (turn_id, parts, extra = {}) => ({ kind: "turn", turn_id, state: "completed", outcome: "completed", parts, tools: {}, attention: {}, started: 2000, finished: 2005, ...extra });
const chat = (id, entries, extra = {}) => ({ id, title: id, entries, artifacts: [], applied_seq: 0, ...extra });
const READ = { v: "turns", w: 5000 };
const CHATS = [
  chat("geometry", [], { title: "Geometry lab", named: true }),
  chat("turns", [
    user("u1", "a long answer please"), turn("t1", [said("m1", "long line here\n\n".repeat(100) + "the goalpost")]),
    user("u2", "fruit?"), turn("t2", [said("m2", "one kiwi")]),
    user("u3", "and then?"), turn("t3", [], { state: "error", outcome: "error", error: { code: "claude_login_expired", message: "RAW ERROR SAMPLE" } }),
  ], { reader: READ }),
  chat("far", Array.from({ length: 100 }, (_, i) => [user(`f${i}`, `number ${i}`), turn(`tf${i}`, [said(`mf${i}`, "ok")], i === 50 ? { meta: { priority: "high" } } : {})]).flat(), { reader: { ...READ, u: ["u:f33"] } }),
  chat("diff", [user("c1", "change it"), turn("tc", [{ kind: "tool", call: "k1" }, { kind: "tool", call: "k2" }], { tools: {
    k1: { call: "k1", tool: "edit", name: "Edit", summary: "a.py", status: "ok", output: "", diff: { path: "a.py", before: "x = 0\ngauge = 1\ny = 0", after: "x = 0\ngauge = 2\ny = 0" } },
    k2: { call: "k2", tool: "edit", name: "Edit", summary: "b.py", status: "ok", output: "", diff: { path: "gauge.py", before: "a = 1", after: "a = 1\nold gauge = 3" } } } })]),
  chat("more", [user("w1", "where?"), turn("tw", [said("mw", "at the goalpost")], { started: 6000, finished: 6005 }), user("w2", "thanks"), turn("tx", [said("mx", "ok")])], { reader: { ...READ, w: 5500 } }),
  chat("split", [user("s1", "go"), turn("ts", [said("ms", "first kiwi"), { kind: "steer", id: "s2" }, said("ms", "second kiwi")]), user("s2", "keep going", { mode: "steer", receipt: "delivered" })]),
  chat("beeps", [user("b1", "beep ".repeat(10_005)), turn("tb", [said("mb", "last beep")])]),
  chat("macros", [user("d1", "name it"), turn("td", [said("md", "$\\newcommand{\\Later}{\\mathbf{L}}$ named")]), user("d2", "and $x\\Later$ again")]),
  chat("rows", [...Array.from({ length: 17 }, (_, i) => user("r" + i, i === 2 ? "```text\n" + "row\n".repeat(50) + "medlar\n" + "last\n".repeat(10) + "```" : `row note ${i}\n\nand more\n\nof it`, { mode: "note" })), turn("tr", [said("mr", "that's all")])]),
  chat("orchard", [...Array.from({ length: 17 }, (_, i) => user("o" + i, `note ${i}${i === 2 ? " with a quince" : ""}\n\nand more\n\nof it`, { mode: "note" })), turn("to", [said("mo", "that's all")])]),
  chat("retried", [user("r1", "assemble it"), turn("tr1", [], { state: "error", outcome: "error", error: { code: "install", message: "First failed" }, retried: true, meta: { subject: "Assembling it" } }), turn("tr2", [], { state: "error", outcome: "error", error: { code: "install", message: "Retry failed" }, answers: "r1", started: 3000, finished: 3005 }), user("r2", "one", { mode: "note" }), user("r3", "two", { mode: "note" })], { reader: READ }),
  chat("notes", Array.from({ length: 51 }, (_, i) => user("n" + i, "a mango", { mode: "note" }))),
];

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-search-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } return false; };
  const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Runtime.enable");
  // (a person whose window is in front)
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.enable");

  /** The page opened on the chat `current`, its store holding CHATS as they are above, nothing else kept. */
  const open = async (current, width = 1400, early = false) => {
    await size(width);
    // (a page of the site that opens no database of its own, to write the chats from)
    await send("Page.navigate", { url: `${origin}/agents/connect/` });
    await until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`);
    await clearDatabases(send, origin);
    await ev(`(async () => {
      localStorage.clear(); sessionStorage.clear();
      sessionStorage.setItem("sagebrush-agents-current-v1", ${JSON.stringify(current)});
      const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-agents-chats", 1); q.onupgradeneeded = () => { q.result.createObjectStore("threads", { keyPath: "id" }); q.result.createObjectStore("meta", { keyPath: "key" }); }; q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
      await new Promise((r, no) => { const tx = db.transaction("threads", "readwrite"); for (const t of ${JSON.stringify(CHATS)}) tx.objectStore("threads").put({ id: t.id, rev: 1, at: 1, json: JSON.stringify(t) }); tx.oncomplete = r; tx.onerror = () => no(tx.error); });
      db.close();
    })()`);
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next&chat` });
    if (!(await until(`location.pathname === '/agents/' && document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!window.__sbFind`))) throw new Error("the page didn't load");
    // (…and the chat drawn: its Turns list, or its log)
    if (!early && !(await until(`document.body.classList.contains('reader-list') ? document.querySelectorAll('#reader-list .rl-row').length >= 3 : !!document.querySelector('#log .turn')`))) throw new Error("the chat wasn't drawn");
    await sleep(300);
  };
  const key = async (key, code, vk, modifiers = 0, text) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers, ...(text && type === "keyDown" ? { text } : {}) }); };
  const click = (sel) => ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`);
  const type = (sel, text) => ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input')); return true; })()`);
  const FIND = ".sb-find input", SEARCH = ".sb-cs input[type=search]";
  /** What the find bar and the Turns view show, and whether the match shown is inside the log's box. */
  const look = () => ev(`(() => {
    const s = window.__sbFind.state(), r = [...(CSS.highlights?.get('sb-find-cur') ?? [])][0]?.getBoundingClientRect(), b = document.getElementById('log').getBoundingClientRect();
    return { open: s.open, count: s.count, entry: s.current?.entry, part: s.current?.part, label: document.querySelector('.sb-find-count').textContent, marks: (CSS.highlights?.get('sb-find-cur')?.size ?? 0) + (CSS.highlights?.get('sb-find')?.size ?? 0),
      inView: !!r && r.height > 0 && r.top >= b.top && r.bottom <= b.bottom, list: document.body.classList.contains('reader-list'), turn: window.__sbFind.openTurn(), unread: document.querySelectorAll('#reader-list .rl-row.unread').length };
  })()`);
  /** What `get` gives, once it is as `good` says and stays so for 300 ms; as it is after 10 seconds, if it never does. */
  const steady = async (get, good) => {
    let x, since = 0;
    for (const t = Date.now(); Date.now() - t < 10_000; await sleep(50)) {
      x = await get();
      if (!good(x)) since = 0;
      else if (Date.now() - (since ||= Date.now()) >= 300) break;
    }
    return x;
  };
  const when = (done) => steady(look, done);
  const searched = (words) => until(`window.__sbFind.state().query === ${JSON.stringify(words)}`);
  /** The words searched, and their first match shown (or none said to be there). */
  const find = async (words) => { await click(".sb-find-btn"); await type(FIND, words); await searched(words); return when((l) => (l.count ? l.inView : l.label === "No results")); };

  // ---- the page just loaded, a long turn opened from the Turns list: at its top; found in it: at the match, and it stays
  await open("turns");
  {
    await click('#reader-list .rl-row[data-id="u:u1"]');
    await when((l) => l.turn === "u:u1");
    await sleep(300);
    const top = await ev(`[document.getElementById('log').scrollTop, document.getElementById('log').scrollHeight]`);
    ok("ST-open-top", top[0] === 0 && top[1] > 2000, "a long turn opened as the first: at its top", top);
  }
  await open("turns");
  {
    const q = await find("a long answer");
    await sleep(400);
    const later = await look();
    ok("ST-find-start", q.turn === "u:u1" && q.inView && later.inView, "the question a long turn starts with, found as the first: in view, and it stays", { q, later });
  }

  // ---- a chat left further down, the page loaded again on Home: a result of Search chats is where it is, not where it was read
  await open("orchard", 1400, false);
  {
    await size(1400, 500);
    await ev(`(() => { const l = document.getElementById('log'); l.dispatchEvent(new WheelEvent('wheel')); l.scrollTop = 900; return true; })()`);
    await sleep(400);
    const read = await ev(`document.getElementById('log').scrollTop`);
    await click("#brand");
    await until(`document.body.classList.contains('file-main')`);
    await sleep(300);
    await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next&home` });
    await until(`document.readyState === 'complete' && !!window.__sbFind && document.body.classList.contains('file-main') && !!document.querySelector('#threads .thread')`);
    await sleep(500);
    await key("F", "KeyF", 70, 2 | 8);
    await type(SEARCH, "quince");
    await until(`window.__sbFind.search().query === "quince" && !!document.querySelector('.sb-cs-group[data-chat="orchard"] .sb-cs-hit')`);
    await click('.sb-cs-group[data-chat="orchard"] .sb-cs-hit');
    const found = await when((l) => l.inView);
    await sleep(400);
    const later = await look();
    ok("ST-search-home-read", read > 600 && found.entry === "o2" && found.inView && later.inView, "a result in a chat left further down, opened after a reload on Home: at the result, and it stays", { read, found, later });
  }

  // ---- a chat read further down, the page loaded again, a result of Search chats further up in it, and loaded again with
  // the results still shown: at the result, not where it was read before; and the chat list is there at once, as it was
  await open("orchard");
  {
    await size(1400, 500);
    // (another chat and back: the page has then kept its list of chats, without which it draws none before it has started)
    for (const id of ["more", "orchard"]) { await click(`#threads .thread[data-thread="${id}"]`); await until(`document.querySelector('#threads .thread.on')?.dataset.thread === ${JSON.stringify(id)}`); await sleep(300); }
    const again = async () => {
      await send("Page.reload");
      await sleep(300);
      await until(`document.readyState === 'complete' && !!window.__sbFind && !document.body.classList.contains('first') && !!document.querySelector('#log .turn')`);
      await sleep(500);
    };
    const top = () => ev(`document.getElementById('log').scrollTop`);
    const rec = () => ev(`(() => { const r = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.includes('first-paint'))) ?? 'null'); return r && { chat: r.chat, list: JSON.stringify(r.list), rows: r.list.length, at: r.log?.at?.i }; })()`);
    await ev(`(() => { const l = document.getElementById('log'); l.dispatchEvent(new WheelEvent('wheel')); l.scrollTop = 900; return true; })()`);
    await sleep(1500); // (the record is kept a moment after a change)
    const read = await top();
    await again();
    const kept = await top(), before = await rec();
    await key("F", "KeyF", 70, 2 | 8);
    await type(SEARCH, "quince");
    await until(`window.__sbFind.search().query === "quince" && !!document.querySelector('.sb-cs-group[data-chat="orchard"] .sb-cs-hit')`);
    await click('.sb-cs-group[data-chat="orchard"] .sb-cs-hit');
    const found = await when((l) => l.inView);
    await sleep(400);
    // Open Search chats again before the reload, with the result still in sight.
    await key("F", "KeyF", 70, 2 | 8);
    const at = await top(), hidden = await ev(`document.getElementById('threads').hidden`);
    await again();
    const now = await top(), after = await rec(), first = before?.at;
    const inView = await ev(`(() => { const n = [...document.querySelectorAll('#log .user')].find((e) => e.textContent.includes('quince'))?.getBoundingClientRect(), b = document.getElementById('log').getBoundingClientRect(); return !!n && n.bottom > b.top && n.top < b.bottom; })()`);
    ok("ST-search-reload", read > 600 && Math.abs(kept - read) < 4 && found.inView && at < read - 300 && hidden && Math.abs(now - at) < 4 && inView && !!after?.at && after.at !== first, "loaded again with a result's chat and the results shown: at the result", { read, kept, at, hidden, now, inView, first, after: after?.at });
    ok("ST-search-reload-list", before?.rows > 3 && after?.chat === "orchard" && after.rows === before.rows, "…and the chat list is kept as it was", { before: before?.rows, after: after?.rows });
    // (…and a result in a long code block, which shows its first lines till it's opened: still open, the line in sight)
    await open("rows");
    await size(1400, 500);
    await key("F", "KeyF", 70, 2 | 8);
    await type(SEARCH, "medlar");
    await until(`window.__sbFind.search().query === "medlar" && !!document.querySelector('.sb-cs-group[data-chat="rows"] .sb-cs-hit')`);
    await click('.sb-cs-group[data-chat="rows"] .sb-cs-hit');
    const line = () => ev(`(() => { const p = [...document.querySelectorAll('#log .user pre')].find((e) => e.textContent.includes('medlar')); if (!p) return null; const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.data.includes('medlar')); const r = document.createRange(), i = n.data.indexOf('medlar'); r.setStart(n, i); r.setEnd(n, i + 6); const b = r.getBoundingClientRect(), l = document.getElementById('log').getBoundingClientRect(), q = p.getBoundingClientRect(); return { folded: p.classList.contains('code-fold'), seen: b.top >= l.top && b.bottom <= l.bottom && b.bottom <= q.bottom + 1, y: Math.round(b.top - l.top) }; })()`);
    await until(`document.querySelector('#log .user pre:not(.code-fold)')?.textContent.includes('medlar')`).catch(notYet);
    await sleep(500);
    const line0 = await line();
    await again();
    const line1 = await line(), kept1 = await ev(`sessionStorage.getItem('sb-read-places-v1')`);
    ok("ST-search-reload-code", line0?.seen && !line0.folded && line1?.seen && !line1.folded && Math.abs(line1.y - line0.y) < 4, "loaded again at a result in a long code block: it's still open, and the line in sight", { line0, line1 });
    ok("ST-search-reload-code-kept", /"open":\[/.test(kept1) && !/row|medlar/.test(kept1.replaceAll('"rows"', "")), "…and what the tab keeps of it has none of its text", { kept1 });
  }

  // ---- find, from the Turns list
  await open("turns");
  {
    const l0 = await look();
    const row = await ev(`document.querySelector('#reader-list .rl-row[data-id="u:u3"]')?.textContent ?? ""`);
    ok("ST-sign-in", l0.list && /sign-in expired/.test(row) && !/RAW ERROR/.test(row), "a turn that ended with a sign-in error: its row says it in the page's words, as the chat does", row);
    const g = await find("goalpost");
    ok("ST-find-scrolls", g.turn === "u:u1" && g.label === "1 of 1" && g.inView, "found at the end of a long turn, from the list: the turn opened, and the match in view", g);
    await type(FIND, "kiwi");
    await searched("kiwi");
    const k = await when((l) => l.turn === "u:u2" && l.inView);
    await click("#reader-bar .rb-mark");
    await when((l) => l.list && l.unread === 1);
    // (and it stays so: the open find bar searches the chat again as it's drawn)
    await sleep(700);
    const u = await look();
    ok("ST-mark-unread", k.turn === "u:u2" && u.open && u.list && !u.turn && u.unread === 1, "Mark unread with the find bar open: the list, that turn still unread", { k, u });
    await ev(`document.querySelector('${FIND}').focus()`);
    await key("Enter", "Enter", 13);
    const again = await when((l) => l.turn === "u:u2" && l.inView);
    ok("ST-find-again", again.turn === "u:u2" && again.inView, "…Enter in the find bar goes to it again", again);
    // (back to the list and the bar closed at once, before the chat drawn again was searched again)
    await ev(`(document.querySelector('#reader-bar .rb-back').click(), document.querySelector('.sb-find button[aria-label="Close find"]').click(), true)`);
    await when((l) => l.list && !l.open);
    await sleep(500);
    const c1 = await look();
    // (typed, and closed before the search began)
    await click(".sb-find-btn");
    const before = await when((l) => l.open);
    await ev(`(document.querySelector('#reader-bar:not([hidden]) .rb-back')?.click(), true)`);
    await ev(`(() => { const i = document.querySelector('${FIND}'); i.value = 'goalpost'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true; })()`);
    await sleep(500);
    const c2 = await look();
    ok("ST-find-closed", !c1.open && c1.list && !c1.marks && before.open && !c2.open && c2.list && !c2.turn && !c2.marks, "the bar closed with a search still to come: nothing highlighted, no turn opened", { c1, c2 });
  }
  await open("retried");
  {
    await until(`!!document.querySelector("#reader-list .rl-row")`);
    const row = await ev(`document.querySelector('#reader-list .rl-row[data-id="u:r1"]')?.innerText ?? ""`);
    ok("ST-retry-error", /Assembling it/.test(row) && /Error: Retry failed/.test(row) && !/First failed/.test(row), "a turn with a subject, tried again and failed: its row says the last try's error", row);
  }

  // ---- find as the page starts, before the chat is drawn (as on a slow machine: the search at once when the bar is there)
  // (the page's first drawing, page/first-paint.ts, comes before the bar: left out here, so the chat's drawn at the end of the start)
  const early = async (then = "") => {
    const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__then = () => {${then}}; if (location.pathname === '/agents/') { let v, first; Object.defineProperty(window, '__sbFirst', { configurable: true, get: () => first, set: (x) => { first = Object.assign(x, { next: false, draw() {} }); } }); Object.defineProperty(window, '__sbFind', { configurable: true, get: () => v, set: (x) => { v = x; queueMicrotask(() => {
      document.querySelector('.sb-find-btn').click();
      const i = document.querySelector('${FIND}'); i.value = 'goalpost'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      window.__then?.();
      window.__early = { count: x.state().count, drawn: document.querySelectorAll('#reader-list .rl-row, #log .turn').length };
    }); } }); }` });
    await open("turns", 1400, true);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    return ev("window.__early");
  };
  {
    const first = await early(), l = await when((l) => l.turn === "u:u1" && l.inView);
    ok("ST-find-early", !first.drawn && l.turn === "u:u1" && l.label === "1 of 1" && l.inView, "searched before the chat is drawn: its turn opened once it is, and the match in view", { first, l });
    // (gone to once: back at the list, it stays there as the chat is drawn again)
    await click("#reader-bar .rb-back");
    await when((l) => l.list);
    await sleep(700);
    const back = await look();
    ok("ST-find-early-back", back.list && !back.turn && back.open, "…then back to the list: it stays", back);
  }
  {
    // (…and what the person does meanwhile wins: another chat shown, or another turn opened, as the list comes. Each act is
    //  done in the very step that draws the list, before any timer of the page: `__acted`, what was shown right then, says
    //  that the jump was still to come)
    const act = (when, what) => `const mo = new MutationObserver(() => { if (${when}) { mo.disconnect(); window.__acted = { list: document.body.classList.contains('reader-list'), turn: window.__sbFind.openTurn() ?? null }; ${what}; } }); mo.observe(document, { childList: true, subtree: true, attributes: true });`;
    const rows = "document.querySelectorAll('#reader-list .rl-row').length === 3";
    const at = (id) => `document.querySelector('#reader-list .rl-row[data-id="u:${id}"]').click()`;
    const pending = async (first) => { await until("window.__acted"); const at = await ev("window.__acted ?? null"); return !first.drawn && !!at?.list && !at.turn; };
    const one = await early(act(rows, at("u2"))), p1 = await pending(one);
    await sleep(700);
    const other = await look();
    ok("ST-find-early-other", p1 && other.turn === "u:u2", "searched before the chat is drawn, then another turn opened: that one stays", { one, p1, other });
    // (the match's own turn opened, and marked unread at once)
    const two = await early(act(rows, `${at("u1")}; document.querySelector('#reader-bar .rb-mark').click()`)), p2 = await pending(two);
    await sleep(700);
    const unread = await look();
    ok("ST-find-early-unread", p2 && unread.list && !unread.turn && unread.unread === 1, "…or the match's turn opened and marked unread: the list, that turn still unread", { two, p2, unread });
    // (another chat of the list, its own match not read, then drawn again)
    const three = await early(act(rows, `document.querySelector('#threads .thread[data-thread="more"]').click()`)), p3 = await pending(three);
    const shown = await until(`window.__sbFind.state().thread === 'more' && document.querySelectorAll('#reader-list .rl-row').length === 2`);
    await sleep(300);
    await ev(`(document.querySelector('#reader-list .rl-row[data-id="u:w2"] .rl-star').click(), true)`);
    await sleep(700);
    const more = await look();
    ok("ST-find-early-chat", p3 && shown && more.list && !more.turn && more.unread === 1, "…or another chat shown: nothing opened there, its match still unread", { three, p3, shown, more });
    // (the words changed: the match of the ones before isn't gone to, from the very moment they are)
    const words = (w) => `{ const i = document.querySelector('${FIND}'); i.value = '${w}'; i.dispatchEvent(new Event('input')); }`;
    const none = {};
    for (const [w, how] of [["", "cleared"], ["goalposts", "edited"]]) {
      const f = await early(act(rows, words(w))), p = await pending(f);
      await sleep(700);
      none[how] = { p, ...(await look()) };
      const g = await early(words(w));
      await until(rows);
      await sleep(700);
      none[how + " before"] = { p: !g.drawn, ...(await look()) };
    }
    ok("ST-find-early-words", Object.values(none).every((l) => l.p && l.list && !l.turn && !l.count), "…or the words cleared or changed, before the list comes or as it does: the list stays", none);
    // (…nor a match that comes later for the words after them, here in a note from another tab)
    const four = await early(`${words("newword")} document.querySelector('${FIND}').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));`);
    await until(rows);
    await ev(`(async () => {
      const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-agents-chats"); q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
      await new Promise((r, no) => { const tx = db.transaction("threads", "readwrite"), s = tx.objectStore("threads"), q = s.get("turns");
        q.onsuccess = () => { const x = q.result, t = JSON.parse(x.json); t.entries.push({ kind: "user", id: "u9", text: "a newword", mode: "note", time: 9000 }); s.put({ ...x, rev: x.rev + 1, at: Date.now(), json: JSON.stringify(t) }); };
        tx.oncomplete = r; tx.onerror = () => no(tx.error); });
      db.close();
      const c = new BroadcastChannel("sagebrush-agents-chats-v1"); c.postMessage({ chats: ["turns"], from: "another tab" }); c.close();
    })()`);
    const note = await when((l) => l.count === 1);
    await sleep(400);
    const noted = await look();
    ok("ST-find-early-later", !four.drawn && note.label === "1 of 1" && noted.list && !noted.turn && noted.unread === 1, "…nor a match that comes later for the words typed instead: counted, not opened, unread", { four, note, noted });
  }

  // ---- a macro's definition revised (by another tab here) in a turn not shown: the open turn's formulas drawn again
  await open("macros");
  {
    await ev(`(document.querySelector('.rd-toggle [data-view=turns]').click(), true)`);
    await until(`!!document.querySelector('#reader-list .rl-row[data-id="u:d2"]')`, 5000);
    await click('#reader-list .rl-row[data-id="u:d2"]');
    const drawn = (c) => until(`window.__sbFind.openTurn() === "u:d2" && document.querySelector('#log .katex .${c}')?.textContent === "L"`, 5000);
    const first = await drawn("mathbf");
    const next = JSON.parse(JSON.stringify(CHATS.find((c) => c.id === "macros")));
    next.entries[1].parts = [{ ...said("md", "$\\newcommand{\\Later}{\\mathsf{L}}$ named"), revision: 2 }];
    await ev(`(async () => {
      const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-agents-chats"); q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
      await new Promise((r, no) => { const tx = db.transaction("threads", "readwrite"); tx.objectStore("threads").put({ id: "macros", rev: 9, at: Date.now(), json: ${JSON.stringify(JSON.stringify(next))} }); tx.oncomplete = r; tx.onerror = () => no(tx.error); });
      db.close();
      new BroadcastChannel("sagebrush-agents-chats-v1").postMessage({ from: "another tab", chats: ["macros"] });
    })()`);
    const then = await drawn("mathsf");
    ok("ST-macros-revised", first && then, "a definition revised in a turn not shown: the open turn's formula drawn again with it", { first, then, look: await look(), html: await ev(`document.querySelector('#log .katex')?.outerHTML.slice(-300) ?? document.querySelector('#log').innerText.slice(0, 200)`) });
  }

  // ---- the Turns button's keys: j, then o; j, then Enter
  await open("turns");
  {
    const press = async (k, code, vk, turn) => {
      await ev(`(document.querySelector('#reader-bar:not([hidden]) .rb-back')?.click(), document.querySelector('.rd-toggle [data-view=turns]').focus(), true)`);
      await key("j", "KeyJ", 74);
      await key(k, code, vk);
      return when((l) => l.turn === turn && !l.list);
    };
    const o = await press("o", "KeyO", 79, "u:u1"), e = await press("Enter", "Enter", 13, "u:u2");
    ok("ST-keys", o.turn === "u:u1" && !o.list && e.turn === "u:u2" && !e.list, "the focus on the Turns button: j selects, o (or Enter) opens", { o, e });
  }

  // ---- the same words again, the chat gone on meanwhile
  await open("split");
  {
    const none = await find("plum");
    await click(".sb-find button[aria-label='Close find']");
    await ev(`(document.querySelector('#editor textarea')?.focus(), true)`);
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const t of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type: t, x, y, button: "left", clickCount: 1 });
      await until(`!!document.querySelector('#editor textarea')`);
    }
    await send("Input.insertText", { text: "plum" });
    await key("Enter", "Enter", 13, 8);
    await until(`document.querySelectorAll('#log .turn').length >= 2 && document.querySelector('#stop').hidden`);
    await click(".sb-find-btn");
    const some = await when((l) => l.open && l.count >= 1);
    ok("ST-find-reopened", none.label === "No results" && some.open && some.count >= 1 && /^\d+ of \d+$/.test(some.label), "the bar opened again on the same words: what was said since is found", { none, some });
  }

  // ---- Search chats: a result opens at its own place
  await open("turns");
  const search = async (words) => { await key("F", "KeyF", 70, 2 | 8); await type(SEARCH, words); await until(`window.__sbFind.search().query === ${JSON.stringify(words)}`); await sleep(100); };
  const hit = async (chatId, k) => { await ev(`(document.querySelectorAll('.sb-cs-group[data-chat="${chatId}"] .sb-cs-hit')[${k}].click(), true)`); await until(`window.__sbFind.state().thread === ${JSON.stringify(chatId)}`); return when((l) => l.inView); };
  {
    await search("kiwi");
    const two = await hit("split", 1);
    ok("ST-search-part", two.entry === "ts" && two.part === 2 && two.label === "2 of 2" && two.inView, "a message a steer split, its second part's result: that part", two);
    const listed = () => ev(`!window.__sbFind.search().open && !!document.querySelector("#threads .thread.on")?.getClientRects().length`);
    ok("ST-search-list", await listed(), "opening a message brings the chat list back");
    await search("beep");
    const meta = await ev(`[...document.querySelectorAll('.sb-cs-group[data-chat="beeps"] .sb-cs-meta')].map((x) => x.textContent)`);
    const last = await hit("beeps", 1);
    ok("ST-search-past-cap", /1000\+ matches/.test(meta[0]) && last.entry === "tb" && last.label === "10006 of 10006+" && last.inView, "a reply after 10,005 matches: opened at the reply; the counts say they are capped", { meta, last });
    await search("mango");
    const m = await ev(`({ status: document.querySelector('.sb-cs-status').textContent, head: document.querySelector('.sb-cs-group[data-chat="notes"] .sb-cs-ghead').textContent, n: document.querySelectorAll('.sb-cs-hit').length })`);
    ok("ST-search-capped", m.n === 50 && m.status === "This browser: 50+ results" && /the first 50$/.test(m.head), "51 notes: the first 50, and says so", m);
    await search("geometry lab");
    const row = '.sb-cs-group[data-chat="geometry"] .sb-cs-hit';
    const title = await ev(`document.querySelector('${row} mark')?.textContent`);
    const opened = await click(row) && await until(`new URL(location.href).searchParams.get('chat') === 'geometry'`);
    ok("ST-search-title", title === "Geometry lab" && opened && !(await look()).open, "a chat named before its first message is found by title and opens without a find bar", { title, opened });
    ok("ST-title-list", await listed(), "opening a title brings the chat list back too");
    // (the board over the chat: a result leaves it, whichever kind, also one of the chat behind it)
    const board = async (words, chat) => {
      await ev(`(document.querySelector("#side-board").hidden = false, true)`);
      await click("#side-board");
      const over = await until(`document.body.classList.contains('board-on') && new URL(location.href).searchParams.has('board')`);
      await search(words);
      await click(`.sb-cs-group[data-chat="${chat}"] .sb-cs-hit`);
      await until(`!document.body.classList.contains('board-on') && new URL(location.href).searchParams.get('chat') === '${chat}'`, 5000);
      return ev(`[${over}, document.body.classList.contains('board-on'), location.search.includes('board'), new URL(location.href).searchParams.get('chat'), !!document.querySelector('main').getClientRects().length, window.__sbFind.state().open].join()`);
    };
    const left = { message: await board("one kiwi", "turns"), title: await board("geometry lab", "geometry"), behind: await board("geometry lab", "geometry") };
    ok("ST-search-board", left.message === "true,false,false,turns,true,true" && left.title === "true,false,false,geometry,true,false" && left.behind === left.title, "a result opened while the board is shown, a message or a title: the board goes, the chat is seen and the address is its own", left);
  }

  // ---- on a laptop's screen: room for the results, and the arrows and Enter go to one
  {
    await size(1440, 800);
    await open("split");
    const at = () => ev(`(() => { const d = document.activeElement, all = [...document.querySelectorAll('.sb-cs-hit')]; return { input: d.matches('${SEARCH}'), hit: all.indexOf(d) }; })()`);
    const side = () => ev(`[...document.querySelectorAll('nav.side #new, #side-files, #side-split')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [e.id, r.top, r.height]; })`);
    const before = await side();
    await search("mango");
    const room = await ev(`(() => { const r = document.querySelector('.sb-cs-results').getBoundingClientRect(); return { tall: r.height, whole: [...document.querySelectorAll('.sb-cs-hit')].filter((h) => { const x = h.getBoundingClientRect(); return x.top >= r.top && x.bottom <= Math.min(r.bottom, innerHeight); }).length }; })()`);
    ok("ST-search-room", before.length >= 3 && room.tall > 450 && room.whole >= 5, "a window 800 px high: at least five results are seen whole", { room, before });
    const steps = [];
    for (const k of [["ArrowDown", 40], ["ArrowDown", 40], ["ArrowUp", 38], ["ArrowUp", 38], ["ArrowDown", 40], ["ArrowDown", 40]]) { await key(k[0], k[0], k[1]); steps.push(await at()); }
    ok("ST-search-arrows", JSON.stringify(steps.map((s) => (s.input ? "input" : s.hit))) === JSON.stringify([0, 1, 0, "input", 0, 1]), "Down goes from the words to the results, Up back", steps);
    const want = await ev(`document.activeElement.dataset.entry`);
    await key("Enter", "Enter", 13, 0, "\r");
    await until(`window.__sbFind.state().thread === "notes"`);
    const got = await when((l) => l.inView && l.entry === want);
    ok("ST-search-enter", !!want && got.entry === want && got.inView, "…and Enter opens the one it's on", { want, got });
    // (typed and Down at once, before the search has run)
    await key("F", "KeyF", 70, 2 | 8);
    await type(SEARCH, "kiwi"); await key("ArrowDown", "ArrowDown", 40);
    const quick = await ev(`({ on: document.activeElement.className, chat: document.activeElement.closest('.sb-cs-group')?.dataset.chat, words: window.__sbFind.search().query })`);
    ok("ST-search-quick", quick.on === "sb-cs-hit" && quick.chat === "split" && quick.words === "kiwi", "typed, then Down at once: the first result of those words", quick);
    await key("Escape", "Escape", 27);
    const after = await side();
    ok("ST-search-closed", !(await ev(`window.__sbFind.search().open`)) && JSON.stringify(after) === JSON.stringify(before), "Escape from a result closes the search, the sidebar as it was", { before, after });
    await size(1600);
  }

  // ---- Search chats from Home: a result in the chat shown before Home, and one in another chat, each show their chat
  {
    const place = () => ev(`({ home: document.body.classList.contains('file-main'), chat: new URL(location.href).searchParams.get('chat'), thread: window.__sbFind.state().thread })`);
    const from = async (words, chatId) => { await ev(`(document.getElementById('brand').click(), true)`); await until(`document.body.classList.contains('file-main')`); await search(words); const l = await hit(chatId, 0); await until(`new URL(location.href).searchParams.get('chat') === "${chatId}"`).catch(notYet); return { ...(await place()), count: l.count, inView: l.inView }; };
    await open("split");
    const same = await from("kiwi", "split"), other = await from("mango", "notes");
    ok("ST-search-home", !same.home && same.chat === "split" && same.inView && !other.home && other.chat === "notes" && other.inView, "Search chats from Home: the result's chat is shown, at its place, the chat of before Home too", { same, other });
  }

  // ---- Search chats: a result in a changed file is the line the change left, never the one it took away
  {
    await open("split");
    const lit = () => ev(`(() => { const r = [...(CSS.highlights?.get('sb-find-cur') ?? [])][0], e = r?.startContainer.parentElement; return { words: r?.toString() ?? null, line: e?.className, text: e?.textContent }; })()`);
    await search("gauge");
    const n = await ev(`document.querySelectorAll('.sb-cs-group[data-chat="diff"] .sb-cs-hit').length`);
    await hit("diff", 0);
    const first = await lit(), marks = (await look()).marks;
    await search("old gauge");
    await hit("diff", 0);
    const second = await lit();
    ok("ST-search-diff", first.words === "gauge" && first.line === "dl add" && first.text === "+gauge = 2" && marks === 2 && second.words === "old gauge" && second.text === "+old gauge = 3", "a word in a changed file, found: the added line's, the removed one not marked", { n, first, marks, second });
    // (the file's name has it too: that match isn't a line's)
    await click(".sb-find button[aria-label='Close find']");
    await find("gauge");
    const all = [];
    for (let k = 0; k < 3; k++) { all.push((await lit()).text ?? null); await key("Enter", "Enter", 13); await sleep(150); }
    ok("ST-find-diff", JSON.stringify([...all].map(String).sort()) === JSON.stringify(["+gauge = 2", "+old gauge = 3", "null"]), "…each match its own line, one in the file's name none", all);
  }

  // ---- a long list: its unread turn gone to is below the list's head; with High only, there's none to go to
  {
    const at = () => ev(`(() => { const r = document.querySelector('#reader-list .rl-row.sel')?.getBoundingClientRect(), h = document.querySelector('#reader-list .rl-head').getBoundingClientRect(), l = document.getElementById('reader-list').getBoundingClientRect(); return r ? { id: document.querySelector('#reader-list .rl-row.sel').dataset.id, under: Math.max(0, h.bottom - r.top), past: Math.max(0, r.bottom - l.bottom) } : null; })()`);
    const seen = [];
    for (const width of [1400, 700]) {
      await open("far", width);
      await click("#reader-list .rl-unread");
      seen.push(await steady(at, (x) => x?.id === "u:f33" && !x.under && !x.past));
    }
    ok("ST-unread-seen", seen.every((x) => x?.id === "u:f33" && x.under === 0 && x.past === 0), "an unread turn far up the list, gone to: all of its row is in view", seen);
    await open("far");
    await click("#reader-list .rl-hi");
    const button = await ev(`(() => { const b = document.querySelector('#reader-list .rl-unread'); return { off: b.disabled, words: b.textContent }; })()`);
    await click('#reader-list .rl-row[data-id="u:f50"]');
    await when((l) => l.turn === "u:f50");
    const bar = await ev(`document.querySelector('#reader-bar .rb-unreadn').hidden`);
    ok("ST-high-unread", button.off && button.words === "No unread" && bar, "High only, the one unread turn not high: no unread to go to is offered", { button, bar });
  }

  // ---- Home, or the board, over an open turn: what comes, or is marked, meanwhile stays unread till it's seen
  {
    /** The chat "turns" as another tab changes it. */
    const elsewhere = (change) => ev(`(async () => {
      const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-agents-chats"); q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
      await new Promise((r, no) => { const tx = db.transaction("threads", "readwrite"), s = tx.objectStore("threads"), q = s.get("turns");
        q.onsuccess = () => { const x = q.result, t = JSON.parse(x.json); ${change}; s.put({ ...x, rev: x.rev + 1, at: Date.now(), times: undefined, json: JSON.stringify(t) }); };
        tx.oncomplete = r; tx.onerror = () => no(tx.error); });
      db.close();
      const c = new BroadcastChannel("sagebrush-agents-chats-v1"); c.postMessage({ chats: ["turns"], from: "another tab" }); c.close();
    })()`);
    const badge = `(document.querySelector('.rd-n').hidden ? "0" : document.querySelector('.rd-n').textContent)`;
    const got = {};
    for (const [over, press, there] of [["home", "#brand", "file-main"], ["board", "#side-board", "board-on"]]) for (const [how, change] of [["marked", `t.reader = { ...t.reader, u: ["u:u2"] }`], ["a reply", `const e = t.entries.find((e) => e.turn_id === "t2"); t.entries.splice(t.entries.indexOf(e) + 1, 0, { ...e, turn_id: "t2b", answers: "u2", started: 9000, finished: 9005 }); e.answers = "u2"`]]) {
      await open("turns");
      await click('#reader-list .rl-row[data-id="u:u2"]');
      await when((l) => l.turn === "u:u2");
      // (kept as read here, before the other tab goes on from it)
      await ev(`window.__sbChatStore.flush()`);
      await ev(`(document.querySelector("#side-board").hidden = false, true)`);
      await click(press);
      await until(`document.body.classList.contains('${there}')`);
      await elsewhere(change);
      const n = await steady(() => ev(badge), (x) => x === "1");
      await ev(`window.__sbChatStore.flush()`);
      const kept = await steady(() => ev(badge), (x) => x === "1");
      await click('#threads .thread[data-thread="turns"]');
      got[`${over}, ${how}`] = [n, kept, await steady(() => ev(badge), (x) => x === "0")];
    }
    ok("ST-home-unread", Object.values(got).every((x) => x.join() === "1,1,0"), "a turn open behind Home or the board, marked unread elsewhere or with a new reply: unread till the chat is shown again", got);
    // (back at a turn that was read all along, then marked unread in another tab: the mark stays, as the person's own word)
    await open("turns"); await click('#reader-list .rl-row[data-id="u:u2"]'); await when((l) => l.turn === "u:u2"); await ev(`window.__sbChatStore.flush()`);
    await click("#brand"); await until(`document.body.classList.contains('file-main')`);
    await click('#threads .thread[data-thread="turns"]'); await when((l) => l.turn === "u:u2"); await sleep(400);
    await elsewhere(`t.reader = { ...t.reader, u: ["u:u2"] }`);
    const after = await steady(() => ev(badge), (x) => x === "1");
    await ev(`(window.dispatchEvent(new Event("focus")), true)`); await sleep(500);
    ok("ST-home-back", after === "1" && (await ev(badge)) === "1", "back from Home at a read turn, then marked unread in another tab: it stays so", [after, await ev(badge)]);
  }

  // ---- Search chats where its place is folded or away
  const where = () => ev(`(() => { const i = document.querySelector('${SEARCH}'), r = i.getBoundingClientRect(); return { open: window.__sbFind.search().open, w: r.width, focus: document.activeElement === i, inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, hit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === i }; })()`);
  const seen = (w) => w.open && w.w > 60 && w.focus && w.inside && w.hit;
  // (the sidebar or the section opened to its end first: what the end of it takes away is seen)
  const box = async () => {
    if (!(await until(`document.querySelector('${SEARCH}').getBoundingClientRect().width > 0`, 10_000))) return where();
    await ev(`(async () => { for (let e = document.querySelector('${SEARCH}'); e; e = e.parentElement) await Promise.all(e.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))); return true; })()`);
    return steady(where, seen);
  };
  {
    await open("split");
    await click("#side-agents .sec-h");
    await key("F", "KeyF", 70, 2 | 8);
    const folded = await box();
    await open("split");
    await click("#sidetoggle");
    await key("F", "KeyF", 70, 2 | 8);
    const away = await box();
    await open("split", 700);
    await key("F", "KeyF", 70, 2 | 8);
    const narrow = await box();
    ok("ST-search-shown", seen(folded) && seen(away) && seen(narrow), "Ctrl+Shift+F with the section folded, the sidebar hidden, or in a narrow window: the search box shown, with the focus", { folded, away, narrow });
  }
  // ---- on a phone, opening a result puts the list back behind the chat
  {
    await open("turns", 390);
    await search("kiwi");
    const match = await hit("split", 1);
    await click("#menu");
    const back = await ev(`({ search: window.__sbFind.search().open, list: !!document.querySelector('#threads .thread.on')?.getClientRects().length, menu: document.body.classList.contains("nav-open") })`);
    ok("ST-search-phone", match.inView && match.entry === "ts" && match.part === 2 && back.menu && back.list && !back.search, "opening the message on a phone: the match in sight, the chat list there when reopened", { match, back });
  }
  ok("ST-exceptions", exceptions.length === 0, "no exception on the page", exceptions);
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.error("FAIL", e);
} finally {
  chrome.kill();
  server.kill();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
process.exit(code);
