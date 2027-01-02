// ci: web-artifacts.1 order=25 runner=bun chrome solo
// The Agents page's shell (the next UI) at its edges. The chats read as the page's HTML is parsed (chats-early.js): one
// deleted in another tab before the page's bundle arrived stays deleted, and a database another page holds shut doesn't
// keep the page from starting. The page's messages (page/dom.ts toast): inside a phone's window beside its open side
// panel, above the chat's box however tall that is, and said to a screen reader. The messages' column stays in line with
// the box as its scrollbar comes; a dialog's main button is of one colour in all of them. The account's place is no box where the site has no accounts; a newer build's
// Reload fits a side panel at its narrowest, and its tooltip is on a side-panel toggle drawn later.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-shell.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, pageError, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-shell-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  /** A tab of the browser: its commands, and `paused`, the requests its Fetch patterns stopped. */
  const newTab = async () => {
    let t;
    for (let i = 0; i < 100 && !t; i++) t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json(), () => sleep(100).then(() => undefined));
    const cdp = new WebSocket(t.webSocketDebuggerUrl);
    await socketOpen(cdp);
    let n = 0;
    const waiting = new Map(), T = { paused: [], exceptions: [] };
    cdp.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
      else if (m.method === "Fetch.requestPaused") T.paused.push(m.params.requestId);
      else if (m.method === "Page.javascriptDialogOpening") void T.send("Page.handleJavaScriptDialog", { accept: true });
      else if (m.method === "Runtime.exceptionThrown") T.exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    };
    T.send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
    T.ev = async (expression) => { const r = await T.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw pageError(r.exceptionDetails, expression); return r.result?.value; };
    T.until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await T.ev(expr).catch(notYet)) return true; await sleep(50); } return false; };
    // (done once the page has that width: until then what a narrow window hides takes no focus)
    T.size = async (width, height = 900) => { await T.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }); await T.until(`innerWidth === ${width}`, 5000); };
    T.go = async (path, ready) => { await T.send("Page.navigate", { url: origin + path }); if (ready && !(await T.until(`location.pathname === ${JSON.stringify(path.split("?")[0])} && document.readyState === 'complete' && (${ready})`))) throw new Error("the page didn't load: " + path); };
    T.close = () => fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`).then(() => cdp.close());
    await T.send("Runtime.enable");
    await T.send("Page.enable");
    await T.size(1400);
    return T;
  };
  // (ready: the composer there, and the chats' list drawn, which comes with the page's next frame: a page whose tab is
  //  hidden by a new one before it has no frame, and its list stays empty until it is shown)
  const AGENTS = "/agents/?speed=20&ui=next&chat", READY = `!!document.querySelector('#editor .mb') && !!document.querySelector('#threads [data-thread]')`, BLANK = "/agents/connect/";
  const DB = "sagebrush-agents-chats";
  /** A chat put in the store by a page of the site that opens no database of its own, everything else cleared. */
  const seed = async (T, ids) => {
    await T.go(BLANK, "true");
    await clearDatabases(T.send, origin);
    await T.ev(`(async () => {
      localStorage.clear(); sessionStorage.clear();
      const db = await new Promise((r, no) => { const q = indexedDB.open("${DB}", 1); q.onupgradeneeded = () => { q.result.createObjectStore("threads", { keyPath: "id" }); q.result.createObjectStore("meta", { keyPath: "key" }); }; q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
      await new Promise((r) => { const tx = db.transaction("threads", "readwrite"); for (const id of ${JSON.stringify(ids)}) tx.objectStore("threads").put({ id, rev: 1, at: 1, json: JSON.stringify({ id, title: id, entries: [{ kind: "user", id: id + "1", text: "hello " + id, mode: "note", time: 1 }], artifacts: [], applied_seq: 0 }) }); tx.oncomplete = r; });
      db.close();
    })()`);
  };
  const chats = (T) => T.ev(`[...document.querySelectorAll('#threads [data-thread]')].map((b) => b.dataset.thread)`);

  const A = await newTab();
  {
    const said = await A.ev(`(() => {\n  const none = null;\n  return none.closest('.x');\n})()`).then(() => "", (e) => e.message);
    ok("SH-page-error", said.includes("TypeError: Cannot read properties of null (reading 'closest')") && said.includes("at line 3, column 15") && said.includes(">>> closest('.x')"), "an expression that throws in the page: its message, and where", said);
  }

  // ---- a chat deleted in another tab, between this page's early read and its bundle
  {
    await seed(A, ["keep", "gone"]);
    await A.go(AGENTS, READY);
    const B = await newTab();
    await B.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }] });
    await B.go(AGENTS);
    const read = await B.until(`window.__sbChatsEarlyValue?.some((r) => r.id === 'gone' && r.json)`, 10000);
    await A.ev(`(document.querySelector('#threads [data-thread="gone"]').closest('.trow').querySelector('.thread-more').click(), true)`);
    await A.ev(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Delete').click(), true)`).catch(notYet);
    const deleted = await A.until(`window.__sbChatStore.read().then((r) => r.deleted.includes('gone'))`, 5000);
    for (const requestId of B.paused) await B.send("Fetch.continueRequest", { requestId });
    await B.send("Fetch.disable");
    await B.until(`document.readyState === 'complete' && ${READY}`);
    await sleep(1000);
    const there = await chats(B);
    ok("SH-early-deleted", read && deleted && there.includes("keep") && !there.includes("gone"), "a chat deleted in another tab while this page was loading: not in its list", { read, deleted, there });
    await B.ev(`(() => { const r = [...document.querySelectorAll('#threads .trow')][0]; r.querySelector('.thread-more').click(); [...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Pin').click(); return true; })()`);
    await sleep(800);
    const kept = await B.ev(`window.__sbChatStore.read().then((r) => ({ live: r.threads.map((t) => t.id), deleted: r.deleted }))`);
    ok("SH-early-deleted-kept", kept.deleted.includes("gone") && !kept.live.includes("gone") && !(await chats(A)).includes("gone"), "…and what's changed here next doesn't bring it back, here or there", kept);
    await B.close();
  }

  // ---- the database held shut: another page's connection stays open with a deletion waiting for it
  {
    await A.go(BLANK, "true");
    await A.ev(`new Promise((r) => { const q = indexedDB.open("${DB}", 1); q.onsuccess = () => { window.held = q.result; const d = indexedDB.deleteDatabase("${DB}"); d.onblocked = () => r(true); setTimeout(() => r(true), 1000); }; })`);
    const B = await newTab(), t0 = Date.now();
    await B.go(AGENTS);
    const started = await B.until(READY, 9000);
    ok("SH-blocked-db", started && Date.now() - t0 < 8000, "the chats' database held shut by another page: the page starts all the same, on its fallback", { started, ms: Date.now() - t0, kind: await B.ev(`window.__sbChatStore?.kind()`).catch(notYet) });
    await A.ev(`(window.held.close(), true)`);
    await B.close();
  }

  // ---- the page's messages
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const place = `document.querySelector('#side-files-body .ft-row.ft-place[data-place="browser"]')`;
  const pick = (label) => A.ev(`([...document.querySelectorAll('.ft-menu button')].find((x) => x.firstElementChild.textContent === ${JSON.stringify(label)}).click(), true)`);
  {
    await seed(A, ["one"]);
    await A.size(320, 660);
    await A.go(AGENTS, READY);
    await A.ev(`(document.body.classList.add('nav-open'), true)`);
    await A.until(`!!${place}`);
    await sleep(400);
    const up = join(profile, "uploaded.txt");
    writeFileSync(up, "eighteen bytes ok\n");
    await A.ev(`(document.querySelector('#side-files-body input[type=file]').click = () => {}, ${place}.querySelector('.ft-plus').click(), true)`);
    await pick("Upload…");
    const doc = await A.send("DOM.getDocument", { depth: -1 }), q = await A.send("DOM.querySelectorAll", { nodeId: doc.root.nodeId, selector: "#side-files-body input[type=file]" });
    await A.send("DOM.setFileInputFiles", { files: [up], nodeId: q.nodeIds[0] });
    await A.ev(`(document.querySelector('#side-files-body input[type=file]').dispatchEvent(new Event('change')), true)`);
    await A.until(`/Uploaded 1 file/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? '')`, 10000);
    const m = await A.ev(`(() => { const t = document.getElementById('toast'), r = t.getBoundingClientRect(), x = t.querySelector('.toast-x'), b = x?.getBoundingClientRect(); return { text: t.textContent, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), x: !!b && b.width > 0 && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === x }; })()`);
    ok("SH-toast-phone", /Uploaded 1 file/.test(m.text) && m.left >= 0 && m.right <= 320 && m.top >= 0 && m.bottom <= 660 && m.x, "an upload's message on a phone, the side panel open: all of it in the window, its ✕ under the finger", m);
  }
  {
    await A.size(1400);
    await A.go(AGENTS, READY);
    await A.until(`!!${place}`);
    await A.ev(`${REG}.create('/notes.md', new TextEncoder().encode('# Notes')).then(() => true)`);
    const row = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.path === '/notes.md')`;
    await A.until(`!!${row}`, 10000);
    await A.ev(`(() => { const r = ${row}, b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
    await A.until(`!!document.querySelector('.ft-menu button')`, 5000);
    await A.ev(`([...document.querySelectorAll('.ft-menu button')].find((x) => /^Delete/.test(x.firstElementChild.textContent)).click(), true)`);
    await A.until(`/Trash/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? '')`, 10000);
    const o = await A.send("Runtime.evaluate", { expression: "document.getElementById('toast')" });
    const ax = (await A.send("Accessibility.getPartialAXTree", { objectId: o.result.objectId, fetchRelatives: false })).nodes?.[0];
    ok("SH-toast-said", ax?.role?.value === "status" && ax.properties?.some((p) => p.name === "live" && p.value.value === "polite"), "a deleted file's message: a status a screen reader says", { role: ax?.role?.value, live: ax?.properties?.find((p) => p.name === "live")?.value });
  }

  // ---- the chat's column, its box and what lies over them
  {
    const over = `(() => { const t = document.getElementById('toast'), r = t.getBoundingClientRect(), b = document.querySelector('.composer-wrap .composer').getBoundingClientRect(); return { text: t.hidden ? '' : t.textContent, toast: [r.left, r.top, r.right, r.bottom].map(Math.round), box: [b.left, b.top, b.right, b.bottom].map(Math.round), clear: !t.hidden && (r.bottom <= b.top || r.right <= b.left || r.left >= b.right) }; })()`;
    const m = await A.ev(over);
    ok("SH-toast-box", /Trash/.test(m.text) && m.clear, "a message of the page isn't over the chat's box", m);
    await A.ev(`(document.querySelector('.composer-wrap .composer').style.minHeight = '260px', true)`);
    await sleep(200);
    const tall = await A.ev(over);
    ok("SH-toast-box-tall", tall.clear && tall.box[1] < m.box[1], "…nor as the box grows under it", tall);
    await A.ev(`(document.querySelector('.composer-wrap .composer').style.minHeight = '', true)`);
    const column = `(() => { const l = document.getElementById('log'), x = l.querySelector('.probe').getBoundingClientRect(), b = document.querySelector('.composer-wrap .composer').getBoundingClientRect(); return { off: Math.round(x.left + x.right - b.left - b.right), left: Math.round(x.left), bar: l.offsetWidth - l.clientWidth, scrolls: l.scrollHeight > l.clientHeight }; })()`;
    await A.ev(`(document.getElementById('log').append(Object.assign(document.createElement('div'), { className: 'probe', textContent: 'x' })), true)`);
    const short = await A.ev(column);
    await A.ev(`(document.querySelector('#log .probe').style.height = '3000px', true)`);
    const long = await A.ev(column);
    ok("SH-column", !short.scrolls && long.scrolls && long.bar > 0 && short.left === long.left && !short.off && !long.off, "the messages' column is in line with the box, and doesn't move as its scrollbar comes", { short, long });
    await A.ev(`(document.querySelector('#log .probe').remove(), true)`);
    const colours = await A.ev(`["host-page-dlg", "host-chat-dlg", "sb-hosts-dlg", "sb-drive-dlg", "nb-ask", "delegate-dlg", "arts-dlg", "use-dlg"].map((c) => { const d = document.createElement('dialog'); d.className = c; d.innerHTML = '<div class="row proposal-actions"><button class="primary">OK</button></div>'; document.body.append(d); const s = getComputedStyle(d.querySelector('button')), r = s.backgroundColor + ' ' + s.color; d.remove(); return [c, r]; })`);
    ok("SH-dialog-colour", new Set(colours.map((x) => x[1])).size === 1, "a dialog's main button: one colour in all of them", colours);
  }

  // ---- a phone: what a finger presses, and what lies over the page
  {
    const title = "Compare the two zebra puzzles in a table, and say which clue is redundant";
    await A.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
    await A.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await seed(A, ["one", title]);
    await A.go(AGENTS, READY);
    const small = (q, least) => A.ev(`[...document.querySelectorAll(${JSON.stringify(q)})].map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.width && Math.min(r.width, r.height) < ${least}).map(([e, r]) => (e.id || e.className) + " " + Math.round(r.width) + "x" + Math.round(r.height))`);
    const tap = async (x, y) => { await A.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await sleep(40); await A.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(400); };
    // (an empty box on a phone has no caret till it's tapped)
    await tap(...(await A.ev(`(() => { const r = document.querySelector("#editor").getBoundingClientRect(); return [r.x + 40, r.y + r.height / 2]; })()`))); await A.until(`!!document.querySelector('#editor textarea, #editor [contenteditable]')`);
    const box = await A.ev(`(() => { const e = document.querySelector('#editor textarea, #editor [contenteditable]'); return { size: parseFloat(getComputedStyle(e).fontSize), plain: e.tagName }; })()`);
    ok("SH-phone-box", box.plain === "TEXTAREA" && box.size >= 16, "a phone: the plain message box, its words large enough that the page isn't enlarged for them", box);
    const top = await A.ev(`(() => { const r = (q) => Math.round(document.querySelector(q).getBoundingClientRect().right); return { last: Math.max(...[...document.querySelectorAll('.top button')].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().right))), box: r('.composer-wrap .composer'), wide: document.scrollingElement.scrollWidth }; })()`);
    ok("SH-phone-head", Math.abs(top.last - top.box) <= 2 && top.wide <= 390 && !(await small(".top button:not([hidden], #menu)", 30)).length, "…its header's buttons at the right, each large enough", [top, await small(".top button:not([hidden], #menu)", 30)]);
    // (by a finger: opened with the keyboard, closing it takes that back to the message box)
    await tap(...await A.ev(`(() => { const r = document.querySelector('#menu').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    // (the files are read after the page is there)
    await A.until(`!!document.querySelector('#side-files-body .ft-more')`, 20000);
    const list = await small("#threads .thread, #threads .thread-more, #threads .tnew-host, #side-files-body .ft-row:not(.ft-note), #side-files-body .ft-more, nav.side .sec-hrow > button:not(.sec-h)", 34);
    ok("SH-phone-list", !list.length, "the chats and files: every row and its button large enough", list);
    const cut = await A.ev(`(() => { const e = [...document.querySelectorAll('#threads .thread')].find((x) => /zebra/.test(x.textContent)).querySelector('.tname'), whole = () => e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth, was = e.textContent, two = e.clientHeight; e.textContent = (was + ' ').repeat(4); const s = getComputedStyle(e), long = [!whole(), e.clientHeight, s.overflow, s.webkitLineClamp]; e.textContent = was; return { two, long }; })()`);
    ok("SH-title-cut", cut.two > 30 && cut.two <= 40 && cut.long[0] && cut.long[1] <= 40 && cut.long[2] === "hidden" && cut.long[3] === "2", "a chat's name has two lines, and a longer one ends in …", cut);
    await A.size(390, 420);
    await A.ev(`(document.querySelector('#side-files-body .ft-more').click(), true)`); await sleep(200);
    const menu = await A.ev(`(() => { const m = document.querySelector('.ft-menu'), r = m.getBoundingClientRect(); m.scrollTop = 9999; const b = [...m.querySelectorAll('button')].at(-1).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, last: b.bottom, keys: [...m.querySelectorAll('kbd')].filter((k) => k.offsetWidth).length }; })()`);
    ok("SH-phone-menu", menu.top >= 0 && menu.bottom <= 420 && menu.last <= 420 && !menu.keys, "a file's menu taller than the window scrolls, to its last line, and names no keys", menu);
    await A.ev(`(document.querySelector('.ft-menu').remove(), true)`);
    await A.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true }); await sleep(300);
    await tap(384, 700);
    const after = await A.ev(`({ open: document.body.classList.contains('nav-open'), typing: !!document.activeElement.closest('#editor') })`);
    ok("SH-phone-beside", !after.open && !after.typing, "the list over the page, a press beside it: it closes, and nothing under it is pressed", after);
    await A.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await A.size(1400);
  }

  // ---- the account's place, on a site without accounts
  {
    const s = await A.ev(`(() => { const s = document.getElementById('acctslot'); return { hidden: s.hidden, display: getComputedStyle(s).display, h: s.getBoundingClientRect().height, side: s.classList.contains('sbacct-side') }; })()`);
    ok("SH-account-none", s.side && s.hidden && s.display === "none" && s.h === 0, "no accounts here: the account's place is no box, no line", s);
  }

  // ---- a newer build: Reload in the side panel at its narrowest, and a toggle drawn since
  {
    await A.until(`typeof window.__sbCheckPageBuild === 'function'`, 5000);
    // (once the page has its width again: just after a phone's the list is still as narrow as can be)
    await A.until(`Number(document.querySelector('#sep-side').getAttribute('aria-valuenow')) > 200`, 5000);
    await A.ev(`(document.querySelector('#sep-side').focus(), true)`);
    for (let i = 0; i < 40 && (await A.ev(`Number(document.querySelector('#sep-side').getAttribute('aria-valuenow'))`)) > 200; i++) for (const type of ["keyDown", "keyUp"]) await A.send("Input.dispatchKeyEvent", { type, key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
    await sleep(200);
    await A.ev(`(() => { const f = window.fetch; window.fetch = (u, o) => /build\\.json/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify({ build: "0123456789abcdef" }))) : f(u, o); return window.__sbCheckPageBuild().then(() => { window.fetch = f; return true; }); })()`);
    const r = await A.ev(`(() => { const nav = document.querySelector('nav.side').getBoundingClientRect(), e = document.getElementById('page-reload'), b = e.getBoundingClientRect(), n = document.getElementById('brand').getBoundingClientRect(); const at = (x) => document.elementFromPoint(x, b.y + b.height / 2) === e; return { nav: nav.width, left: b.left, right: b.right, whole: at(b.left + 4) && at(b.x + b.width / 2) && at(b.right - 4), brand: n.right, brandW: n.width, wide: e.scrollWidth <= e.clientWidth + 1 }; })()`);
    ok("SH-reload-narrow", r.nav === 200 && r.right <= 200 && r.whole && r.brand <= r.left && r.brandW > 40 && r.wide, "a newer build, the side panel at its narrowest: Reload beside the brand, inside the panel, all of it a button", r);
    // (Home, a notebook made there, the side panel hidden: the toggle its head draws then)
    await A.ev(`(document.getElementById('brand').click(), true)`);
    await A.until(`document.body.classList.contains('file-main')`, 5000);
    await A.ev(`(document.querySelector('#home [data-home=notebook]').click(), true)`);
    await A.until(`!!document.getElementById('pane-side')`, 15000);
    await A.ev(`(document.getElementById('sidetoggle').click(), true)`);
    await sleep(300);
    const t = await A.ev(`(() => { const b = document.getElementById('pane-side'), s = document.getElementById('sidetoggle'); return { shown: b.getBoundingClientRect().width > 0, title: b.title, other: s.title }; })()`);
    ok("SH-stale-toggle", t.shown && /^Show the sidebar\n.*newer version/.test(t.title) && /newer version/.test(t.other), "…and a side-panel toggle drawn since says so too, as the others do", t);
  }
  ok("SH-exceptions", A.exceptions.length === 0, "no exception on the page", A.exceptions);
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
