// ci: web-runner order=486 chrome
// Focus takeover (web/page/handover.ts, web/journal/store.js's yieldLock, enqueue and passOn): a notebook open in
// several tabs of one browser, saved through sync's journal (its fence switched to the journal for this test).  The tab
// in use writes; the others follow, quietly, showing every change; what is typed before a
// tab writes changes nothing and isn't kept: its cells look so, and say so, until they can be edited; no word already there is
// ever changed.  In headless
// Chromium, every tab given the focus (Emulation.setFocusEmulationEnabled), and every use a real one (CDP Input):
//  1. a second tab follows: read-only, nothing said about another tab; the first's typing shown in it;
//  2. the follower used (a click, then a key at once): it writes within moments, and the first follows; what the first typed up
//     to then is whole; typing goes on after a click;
//  3. a page's own focus, or events a script makes (not a use), take nothing;
//  4. back: the first used again writes again;
//  5. a third tab, idle, queued first: the lock goes to the tab in use, not to it;
//  5b. a want overtaken by another tab's use: the tab used last keeps writing while typed in; the first writes when
//      used again;
//  6. a hand-over asked during a save that is still running: the save completes first, then the hand-over;
//  7. a follower saves nothing while it follows;
//  8. the writer hidden and frozen (Page.setWebLifecycleState), the follower used meanwhile: nothing lost on either
//     side, nothing said, and the follower writes (here, a frozen page still takes the channel's message, so it hands
//     over while frozen: said as OBS);
//  6b. a want never asked again (its tab gone without a word): after 2.5 s it moves the lock no more;
//  6c. the writer used while it is letting go: it keeps the lock;
//  8c. keys typed in several cells while the writer can't answer: no cell changed;
//  8b. the writer unable to answer at all (paused in the debugger): the follower used meanwhile stays quiet, read-only,
//     its cells look not editable; the writer going on hands over, nothing lost on either side;
//  8b'. a word selected and typed over in the follower while the writer's newer words hadn't come: the text whole, and the next
//     key goes nowhere before a click;
//  8d-8k. no text changed by what is typed meanwhile: the cell still read-only (8d), another notebook opened first (8e), many
//     keys (8j), the takeover failed (8i, with a control), no field in use (8k); its cell deleted then (8g);
//  8e'. wants sent before their tab opened another notebook are void: the writer, going on, keeps the lock;
//  8e''. two wants queued before the writer asked again, and no answer: it keeps the lock; 8e''': a want answering its
//     question (the id echoed) gets it; 8e'''': that answer gone (a bye) while the writer saves first: it keeps it;
//  8e''''''. the tab that answered keeps wanting (no id) while the writer saves: it still gets the lock;
//  8e'''''. the lock granted to a tab whose passOn fails: it takes the lock, never left read-only for good;
//  9. a reload: no "another tab" text at any moment, and the reloaded page writes;
//  9b. the tab in use while the other is reloading: it writes;
//  9b2. a tab used while it is granted the lock and still taking over (its recovery held): no text changed;
//  9c. a writer held in its first load (the lock free when it opened), a tab opened and used meanwhile: its want is
//      answered once that load is done (or asked again);
// 10. a phone: the toolbar stays while a read-only cell, or a field the page focused itself, has the focus; it steps
//     aside only while the keyboard is up (the visible viewport shrunk).
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/page/test-focus-takeover.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const profile = mkdtempSync(join(tmpdir(), "sb-takeover-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,860", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const port = await devtoolsPort(profile);
const fails = [];
let checks = 0;
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : " " + J(detail).slice(0, 500))); if (!ok) fails.push(what); return ok; };

// (the browser's own socket: its windows)
const bws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
await new Promise((r) => (bws.onopen = r));
let bn = 0;
const bwait = new Map();
bws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && bwait.has(m.id)) { bwait.get(m.id)(m.result ?? m.error); bwait.delete(m.id); } };
const bsend = (method, params = {}) => new Promise((r) => { const id = ++bn; bwait.set(id, r); bws.send(J({ id, method, params })); });
/** A tab: its own DevTools socket, evaluate, real input, and its exceptions. */
async function tab(url) {
  let t;
  // (in the browser's one window, so only the tab in front is visible, as in a person's browser)
  const made = await bsend("Target.createTarget", { url });
  for (let i = 0; i < 100 && !t; i++) { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.id === made.targetId); if (!t) await sleep(50); }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map(), errors = [], logs = [], seen = { paused: 0 };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? J(m.params.exceptionDetails));
    if (m.method === "Debugger.paused") seen.paused++;
    if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "warning" || m.params.type === "error")) logs.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  const until = async (expr, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const key = async (k) => {
    const text = k.length === 1 ? k : k === "Enter" ? "\r" : undefined;
    const code = k.length === 1 ? (/[a-z]/i.test(k) ? "Key" + k.toUpperCase() : /\d/.test(k) ? "Digit" + k : "") : k;
    const vk = k.length === 1 ? k.toUpperCase().charCodeAt(0) : { Enter: 13, Backspace: 8, ArrowLeft: 37, ArrowRight: 39, Tab: 9, Escape: 27 }[k] ?? 0;
    await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: k, code, text, windowsVirtualKeyCode: vk });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
  };
  const type = async (s) => { for (const c of s) await key(c); };
  // (a click on cell `i`'s editor, at its end or its start: the tab brought to the front first, as a person's would be;
  // the window's other tabs are hidden then)
  const clickAt = async (i, where) => {
    await send("Page.bringToFront");
    const r = await ev(`(() => { const t = document.querySelectorAll("#cells .cell textarea")[${i}]; t.scrollIntoView({ block: "center" }); const b = t.getBoundingClientRect(); return ${J(where)} === "start" ? { x: b.left + 2, y: b.top + 6 } : { x: b.left + b.width - 6, y: b.top + b.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
  };
  const clickCell = async () => {
    await send("Page.bringToFront");
    const r = await ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.scrollIntoView({ block: "center" }); const b = t.getBoundingClientRect(); return { x: b.left + b.width - 6, y: b.top + b.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
  };
  return { t, ws, send, ev, until, key, type, clickCell, clickAt, errors, logs, seen, close: async () => { try { ws.close(); } catch {} await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {}); } };
}
const S = "window.sagebrush?.notebook", N = "window.sagebrush.notebook";
// (`was` whole in `now`, in its order, and nothing else there but letters of `added`, each at most once: what is typed while a
// notebook changes tabs isn't kept, but never changes what stood there)
const whole = (now, was, added) => { if (typeof now !== "string") return false; let i = 0; const more = []; for (const c of now) if (c === was[i]) i++; else more.push(c); const left = [...added]; return i === was.length && more.every((c) => { const k = left.indexOf(c); if (k >= 0) left.splice(k, 1); return k >= 0; }); };
// (and every letter of `added` there: typed in a tab that writes)
const keptAll = (now, was, added) => whole(now, was, added) && now.length === was.length + added.length;
// (the tab clicked, writing, and clicked again, as the focus is gone once it has taken over)
const own = async (x, i = 0) => { await x.clickAt(i, "end"); const ok = await x.until(writes(x), 10000); await sleep(150); await x.clickAt(i, "end"); return ok; };
const marked = (x) => x.ev(`document.querySelector("#cells").classList.contains("taking-over") && /^Changing tabs: this notebook can't be edited/.test(document.querySelector(".taking-over-note")?.textContent ?? "")`);
// (the cells don't look closed any more, and no line says they are.  `refused`, a key was: the line may be there that says so, in
// exactly these words, and goes by itself)
const SAID = "Changing tabs: what you typed just now wasn't kept.";
const unmarked = (refused) => `(!document.querySelector(".taking-over") && [...document.querySelectorAll(".taking-over-note")].every((e) => ${!!refused} && e.textContent === ${J(SAID)}))`;
const lineGone = (x) => x.until(`!document.querySelector(".taking-over-note")`, 4000);
const st = (x) => x.ev(`(() => { const s = ${S}?.store; return s ? { journaled: !!s.journaled, writer: !!s.writer, ready: !!s.ready, readOnly: s.readOnly ?? null, code: ${S}.snapshot().cells[0]?.code ?? null } : null; })()`);
const writes = (x) => `!!(${S}?.store?.journaled && ${S}.store.writer && ${S}.store.ready && !document.querySelector("#cells .cell textarea").readOnly && !document.querySelector("#cells.taking-over"))`;
const follows = `!!(${S}?.store?.journaled && ${S}.store.readOnly === "other" && document.querySelector("#cells .cell textarea")?.readOnly)`;
const code = (x) => x.ev(`${S}.snapshot().cells[0].code`);
const codes = (x) => x.ev(`${S}.snapshot().cells.map((c) => c.code)`);
// (nothing on the page says another tab has it: the bar hidden, no "open for editing" anywhere)
const quiet = (x) => x.ev(`(() => { const b = document.querySelector("#writerbar"); return (!b || b.hidden || !b.textContent) && !/open for editing in another tab|other tab let go/i.test(document.body.innerText); })()`);

const tabs = [];
try {
  // ---- a notebook, saved through the journal
  const A = await tab(base);
  tabs.push(A);
  check(await A.until(`!!window.sagebrush?.workspace`, 60000), "the notebook page, its workspace open");
  const FENCE = "__sagebrush-workspace__";
  const fence = await A.ev(`new Promise((ok, no) => { const r = indexedDB.open("sagebrush"); r.onerror = () => no(String(r.error)); r.onsuccess = () => { const db = r.result; const tx = db.transaction("notebooks", "readwrite"), s = tx.objectStore("notebooks"); const g = s.get(${J(FENCE)}); g.onsuccess = () => { if (g.result) s.put({ ...g.result, phase: "journal", journal: 1 }); }; tx.oncomplete = () => { db.close(); ok(!!g.result); }; }; })`);
  check(fence, "the notebooks' fence, switched to the journal");
  const ref = await A.ev(`window.sagebrush.workspace.create("/Handover.ipynb", { content: { name: "Handover", mode: "python", cells: [{ id: "c1", code: "start" }, { id: "c2", code: "two" }] } }).then((e) => e.ref)`);
  const url = base + "?nb=" + encodeURIComponent(ref);
  await A.send("Page.navigate", { url });
  check(await A.until(writes(A), 30000), "A opens it and writes it", await st(A).catch(() => null));

  // ---- 1. B follows, quietly, and shows A's typing
  const B = await tab(url);
  tabs.push(B);
  check(await B.until(follows, 30000), "1. B, opened second, follows (read-only)", await st(B).catch(() => null));
  check(await quiet(B), "1. …and says nothing about another tab");
  await A.clickCell();
  await A.type("x");
  check(await B.until(`${S}.snapshot().cells[0].code === "startx"`, 8000), "1. A's typing shown in B", await code(B));

  // ---- 2. B used: a click, then a key at once; A's typing up to then kept
  await A.type("yz");
  let doc = "startxyz";
  const t0 = Date.now();
  await B.clickCell();
  await B.key("Q");
  const took = await B.until(writes(B), 5000), ms = Date.now() - t0;
  check(took && ms < 2000, `2. B, used, writes (in ${ms} ms)`, await st(B));
  await sleep(300);
  const now2 = await code(B);
  check(whole(now2, "startxyz", "Q"), "2. …A's typing whole there", now2);
  console.log("OBS  2. the key typed at once is there: " + now2.includes("Q"));
  check(await A.until(follows, 5000), "2. A follows", await st(A));
  await B.clickCell();
  await B.type("rs");
  doc = await code(B);
  check(keptAll(doc, now2, "rs"), "2. …what is typed once it writes, after a click, is typed in", { doc, now2 });
  check(await A.until(`${S}.snapshot().cells[0].code === ${J(doc)}`, 8000) && await quiet(A) && await quiet(B), "2. B's typing shown in A; neither says anything about another tab", { a: await code(A), b: await code(B) });

  // ---- 3. a page's own focus takes nothing
  await A.ev(`(document.querySelector("#cells .cell textarea").focus(), 1)`);
  await sleep(600);
  check(await A.ev(follows) && await B.ev(writes(B)), "3. A's page focusing its cell itself: still B writes");
  // (events a script makes, not a person: not a use)
  await A.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); t.dispatchEvent(new KeyboardEvent("keydown", { key: "z", bubbles: true, cancelable: true })); return 1; })()`);
  await sleep(600);
  check(await A.ev(follows) && await B.ev(writes(B)), "3. …nor events a script made there (not a person's): still B writes");

  // ---- 4. back to A
  await A.clickCell();
  await A.type("!");
  check(await A.until(writes(A), 5000) && whole(await (sleep(300), code(A)), doc, "!") && await B.until(follows, 5000), "4. A used again: A writes, the text whole; B follows", { a: await st(A), b: await st(B) });
  doc = await code(A);

  // ---- 5. a third tab, idle and first in the lock's queue: the lock goes to the tab in use
  const C = await tab(url);
  tabs.push(C);
  check(await C.until(follows, 30000), "5. C opened third, follows");
  // (C first in the lock's queue: B reloaded, so its request is made again behind C's; then B used: A hands over, C is
  // granted first and passes it on to B)
  await B.send("Page.reload", {});
  await sleep(500);
  await B.until(follows, 30000);
  const queue = await A.ev(`navigator.locks.query().then((q) => q.pending.length)`);
  // (C's takeovers counted: passing the lock on runs none, no reload in the idle tab)
  await C.ev(`(() => { const s = ${N}.store, f = s.ontakeover; window.__took = 0; s.ontakeover = () => { window.__took++; return f?.(); }; return 1; })()`);
  await B.clickCell();
  await B.key("b");
  const tookB5 = await B.until(writes(B), 5000);
  await sleep(500);
  const tookC = await C.ev(`window.__took`);
  check(queue === 2 && tookB5 && tookC === 0 && await C.ev(follows) && await A.until(follows, 5000), "5. C first in the queue, B second; B, used, writes; C, idle, passed it on without taking over, and still follows", { queue, tookC, a: await st(A), b: await st(B), c: await st(C) });
  await sleep(300);
  check(whole(await code(B), doc, "b"), "5. …the text whole", await code(B));
  doc = await code(B);
  // ---- 5b. a want overtaken: B clicked, then C used at once and typed in for 5 s: C writes and keeps writing (the
  // last tab used wins), every key of C's kept; then B used again: B writes
  {
    await C.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await A.clickCell();
    await A.until(writes(A), 5000);
    await A.ev(`${N}.saved().then(() => 1)`);
    // (A still letting go when both wants arrive: its last save held between T1 and T2, so B's want and C's, used just
    // after, are both heard before anyone is granted; the lock goes to C, used last, and B's want is overtaken)
    await A.ev(`(() => { window.__hold5 = new Promise((r) => { window.__release5 = r; }); ${N}.store.t2Hold = window.__hold5; return 1; })()`);
    await own(A);
    await A.key("h");
    await A.ev(`(${N}.flush(), 1)`);
    await sleep(100);
    const was = (await code(A));
    await B.clickCell();
    await B.key("v");
    await sleep(100);
    await C.clickCell();
    let typed = "", after = -1, lost = 0, released = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 5000) {
      if (after < 0 && (await C.ev(writes(C)))) { await C.clickCell(); after = typed.length; }
      await C.key("c");
      typed += "c";
      await sleep(200);
      if (!released && Date.now() - t0 > 400) { released = true; await A.ev(`(window.__release5(), ${N}.store.t2Hold = undefined, 1)`); }
      if (Date.now() - t0 > 1800 && !(await C.ev(writes(C)))) lost++;
    }
    const bWanting = !(await B.ev(writes(B)));
    await sleep(800);
    const cNow = await code(C), cWrites = await C.ev(writes(C));
    check(cWrites && lost === 0 && bWanting && after >= 0 && whole(cNow, was, typed) && cNow.length >= was.length + typed.length - after, "5b. B clicked, then C used and typed in for 5 s while A let go: C writes throughout (never handed to B, whose want was overtaken), all its keys since then typed in", { after, typed: typed.length, lost, cWrites, bWanting, c: cNow, b: await st(B) });
    await B.clickCell();
    await B.key("w");
    const tookB = await B.until(writes(B), 5000);
    await sleep(300);
    check(tookB && whole(await code(B), cNow, "vw"), "5b. …B used again: B writes; C's text whole", await code(B));
    doc = await code(B);
  }
  await C.close();
  tabs.pop();

  // ---- 6. a hand-over asked while a save is running: the save first
  await B.ev(`(() => { window.__hold = new Promise((r) => { window.__release = r; }); ${N}.store.t2Hold = window.__hold; return 1; })()`);
  await own(B);
  await B.type("6");
  await B.ev(`(${N}.flush(), 1)`);
  await sleep(150);
  await A.clickCell();
  await A.key("a");
  await sleep(500);
  const heldB = await st(B);
  await B.ev(`(window.__release(), ${N}.store.t2Hold = undefined, 1)`);
  const tookA = await A.until(writes(A), 5000);
  await sleep(300);
  const after6 = await code(A);
  check(heldB.writer && tookA && whole(after6, doc, "6a") && after6.includes("6"), "6. a want during B's running save: B kept the lock until it was done; then A writes, B's 6 kept", { heldB, a: after6 });
  doc = after6;

  // ---- 6b. a want never asked again (its tab gone without a word): after 2.5 s it moves the lock no more
  {
    const lockName = await A.ev(`${N}.store.kind.lockPrefix + ${N}.store.id`);
    await A.until(writes(A), 5000);
    await B.ev(`(new BroadcastChannel(${J(lockName)}).postMessage({ t: "want", tab: "gone", at: Date.now() }), 1)`);
    await sleep(3500);
    const who = [];
    for (let i = 0; i < 20; i++) { who.push((await A.ev(writes(A))) ? "A" : (await B.ev(writes(B))) ? "B" : "-"); await sleep(100); }
    const steady = who.every((w) => w === who[0]) && who[0] !== "-";
    check(steady, "6b. a want never asked again (no bye): after 2.5 s the lock stays where it is", who.join(""));
    const W = who[0] === "A" ? A : B;
    await W.clickCell();
    await W.until(writes(W), 5000);
    doc = await code(W);
  }

  // ---- 6c. the writer used while it is letting go (its last save held): it keeps the lock
  {
    const W = (await A.ev(writes(A))) ? A : B, F = W === A ? B : A;
    // (F's takeovers counted: the writer keeps the lock outright, never by way of a hand-over and back)
    // (a takeover reloads the document: the store's loads counted, in each tab)
    for (const x of [F, W]) await x.ev(`(() => { const s = ${N}.store, l = s.load; window.__took6 = 0; s.load = function (...a) { window.__took6++; return l.apply(this, a); }; return 1; })()`);
    await W.ev(`(() => { window.__hold6 = new Promise((r) => { window.__release6 = r; }); ${N}.store.t2Hold = window.__hold6; return 1; })()`);
    await own(W);
    await W.key("h");
    await W.ev(`(${N}.flush(), 1)`);
    await sleep(100);
    const was = await code(W);
    await F.clickCell();
    await F.key("f");
    await sleep(300);
    await W.clickCell();
    await W.key("k");
    await sleep(200);
    await W.ev(`(window.__release6(), ${N}.store.t2Hold = undefined, 1)`);
    await sleep(1500);
    const wNow = await code(W), wWrites = await W.ev(writes(W)), fFollows = await F.ev(follows), fTook = await F.ev(`window.__took6`), wTook = await W.ev(`window.__took6`);
    check(wWrites && fFollows && fTook === 0 && wTook === 0 && whole(wNow, was, "k"), "6c. the writer, used while letting go (later than the other's want): keeps the lock outright (it never lets go, the other never takes over), and the text is whole", { wWrites, fFollows, fTook, wTook, w: wNow });
    await F.clickCell();
    await F.key("g");
    const tookF = await F.until(writes(F), 5000);
    await sleep(300);
    check(tookF && whole(await code(F), wNow, "fg"), "6c. …the other, used again: it writes, the text whole", await code(F));
    doc = await code(F);
  }

  // ---- 7. a follower saves nothing
  await A.clickCell();
  await A.until(writes(A), 5000);
  await B.until(follows, 5000);
  await B.ev(`(() => { window.__saves = 0; const s = ${S}.store, f = s.save.bind(s); s.save = (...a) => { window.__saves++; return f(...a); }; return 1; })()`);
  await own(A);
  await A.type("77");
  doc = await code(A);
  await B.until(`${S}.snapshot().cells[0].code === ${J(doc)}`, 8000);
  await sleep(1200);
  check((await B.ev(`window.__saves`)) === 0, "7. B, following, shows A's typing and saves nothing", await B.ev(`window.__saves`));

  // ---- 8a. the writer hidden (another tab of its window in front), alive: it answers a want as any writer does
  // (its focus emulation off meanwhile: an emulated focus keeps a tab shown)
  await A.send("Emulation.setFocusEmulationEnabled", { enabled: false });
  await B.send("Page.bringToFront");
  const hidden = await A.until(`document.visibilityState === "hidden"`, 5000);
  await B.clickCell();
  await B.key("h");
  const tookB = await B.until(writes(B), 5000);
  await sleep(300);
  check(hidden && tookB && whole(await code(B), doc, "h"), "8a. A hidden (minimized), alive: B, used, writes, the text whole", { hidden, b: await st(B) });
  doc = await code(B);
  await A.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await A.clickCell();
  await A.key("k");
  const tookA2 = await A.until(writes(A), 5000);
  await sleep(300);
  check(tookA2 && whole(await code(A), doc, "k"), "8a. …and A, shown and used again, writes, the text whole", await code(A));
  doc = await code(A);

  // ---- 8. the writer frozen: the follower used meanwhile keeps what is typed; the writer resumed hands over
  await own(A);
  await A.type("8");
  await A.ev(`${N}.saved().then(() => 1)`);
  doc = await code(A);
  // (A hidden first: only a hidden page can be frozen)
  await A.send("Emulation.setFocusEmulationEnabled", { enabled: false });
  await B.send("Page.bringToFront");
  const hid = await A.until(`document.visibilityState === "hidden"`, 5000);
  const froze = await A.send("Page.setWebLifecycleState", { state: "frozen" });
  await B.clickCell();
  await B.type("fz");
  await sleep(800);
  const frozenB = await st(B), quietB = await quiet(B);
  await A.send("Page.setWebLifecycleState", { state: "active" });
  await A.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  console.log(`OBS  8. B writing while A was frozen: ${frozenB.writer} (a frozen page here still takes the channel's message)`);
  const tookB2 = await B.until(writes(B), 8000);
  await sleep(300);
  check(hid && !froze?.code && quietB && tookB2 && whole(await code(B), doc, "fz"), "8. A hidden and frozen, B used: nothing said; B writes; A's typing before the freeze whole", { hid, froze, frozenB, b: await code(B) });
  doc = await code(B);

  // ---- 8b. the writer unable to answer at all (paused in the debugger)
  await A.clickCell();
  await A.key("p");
  await A.until(writes(A), 5000);
  await A.ev(`${N}.saved().then(() => 1)`);
  doc = await code(A);
  await A.send("Debugger.enable");
  await A.send("Debugger.pause");
  await B.clickCell();
  await B.type("dq");
  await sleep(1000);
  const look = await marked(B), pausedB = await st(B), quietP = await quiet(B), roP = await B.ev(`document.querySelector("#cells .cell textarea").readOnly`);
  await A.send("Debugger.resume");
  await A.send("Debugger.disable");
  check(!pausedB.writer && pausedB.readOnly === "other" && roP && quietP && pausedB.code === doc && look, "8b. A unable to answer (paused): B, used, still follows, read-only, its text as it was, its cells looking not editable, and saying so", { pausedB, look });
  const tookB3 = await B.until(writes(B), 8000);
  await sleep(300);
  check(tookB3 && (await code(B)) === doc && (await B.ev(unmarked(true))) && (await lineGone(B)), "8b. A going on: B writes, A's text whole, nothing of what was typed meanwhile in it, the mark gone", await code(B));

  // ---- 8b'. a word selected and typed over in the follower, which doesn't show the writer's last words yet: those words
  // whole, nothing selected once it writes, and the next key, before a click, nowhere
  {
    const W = (await A.ev(writes(A))) ? A : B, F = W === A ? B : A, was = await code(W), c2 = (await codes(W))[1];
    await W.ev(`${N}.saved().then(() => 1)`);
    await F.until(`${S}.snapshot().cells[0].code === ${J(was)} && ${S}.snapshot().cells[1]?.code === ${J(c2)}`, 5000);
    await W.ev(`(() => { const t = document.querySelectorAll("#cells .cell textarea")[1]; t.focus(); t.setSelectionRange(0, 0); })()`);
    await W.type("NEWER ");
    await W.send("Debugger.enable");
    await W.send("Debugger.pause");
    await F.clickAt(1, "start");
    const sel = await F.ev(`(() => { const t = document.querySelectorAll("#cells .cell textarea")[1]; t.setSelectionRange(t.value.length - ${c2.length}, t.value.length); return t.value; })()`);
    await F.key("X");
    await sleep(500);
    await W.send("Debugger.resume");
    await W.send("Debugger.disable");
    const tookF = await F.until(writes(F), 8000);
    await sleep(400);
    const got = (await codes(F))[1];
    check(tookF && got === "NEWER " + c2, "8b'. a word selected and typed over in the follower while the writer's newer words hadn't come: the cell's text whole", { shown: sel, got });
    await F.key("Y");
    await sleep(200);
    const then = (await codes(F))[1];
    check(then === "NEWER " + c2 && (await F.ev(`!document.activeElement?.closest("#cells")`)), "8b'. …and once it writes, no cell has the focus, and the next key changes nothing", then);
    await F.clickAt(1, "end");
    await F.key("Z");
    await sleep(200);
    check((await codes(F))[1] === "NEWER " + c2 + "Z", "8b'. …a click, and it is typed in", (await codes(F))[1]);
    // (as it was, for what follows)
    await F.ev(`(() => { const t = document.querySelectorAll("#cells .cell textarea")[1]; t.focus(); t.select(); document.execCommand("insertText", false, ${J(c2)}); })()`);
    await F.ev(`${N}.saved().then(() => 1)`);
    doc = await code(F);
    await W.until(`${S}.snapshot().cells[1]?.code === ${J(c2)}`, 5000);
  }

  // ---- 8c. keys typed in several cells while the writer can't answer (paused): no cell changed
  {
    const W = (await A.ev(writes(A))) ? A : B, F = W === A ? B : A;
    await W.ev(`${N}.saved().then(() => 1)`);
    const [c1, c2] = await codes(W);
    await F.until(`${S}.snapshot().cells[1]?.code === ${J(c2)} && ${S}.snapshot().cells[0].code === ${J(c1)}`, 5000);
    await W.send("Debugger.enable");
    await W.send("Debugger.pause");
    await F.clickAt(0, "end");
    await F.key("x");
    await F.clickAt(1, "end");
    await F.key("y");
    await F.key("ArrowLeft");
    await F.key("z");
    await F.clickAt(0, "start");
    await F.key("w");
    await sleep(500);
    await W.send("Debugger.resume");
    await W.send("Debugger.disable");
    const tookF = await F.until(writes(F), 8000);
    await sleep(400);
    const got = await codes(F);
    check(tookF && J(got) === J([c1, c2]), "8c. typed in two cells while the writer couldn't answer: neither changed", { got, want: [c1, c2] });
    doc = got[0];
  }

  // ---- 8d. the cell still read-only when the takeover is done (the page's change to editable 2 s late): what is
  // typed meanwhile changes nothing, the cells look so, and typing goes on once they can take it
  {
    const W = (await A.ev(writes(A))) ? A : B, F = W === A ? B : A;
    await W.ev(`${N}.saved().then(() => 1)`);
    const was = await code(W);
    await F.until(`${S}.snapshot().cells[0].code === ${J(was)}`, 5000);
    await F.ev(`(() => { const n = ${N}; window.__realRO = n.setReadOnly; n.setReadOnly = (ro) => { if (ro) return window.__realRO.call(n, ro); setTimeout(() => window.__realRO.call(n, false), 2000); }; return 1; })()`);
    await F.clickCell();
    await F.key("q");
    // (and a key typed once it writes, its cell still read-only)
    const wrote = await F.until(`!!(${S}?.store?.writer && ${S}.store.ready)`, 10000);
    const roAtR = await F.ev(`document.querySelector("#cells .cell textarea").readOnly`);
    const look = await marked(F);
    await F.key("r");
    const tookF = await F.until(writes(F), 10000);
    await sleep(400);
    const quietRO = (await code(F)) === was;
    await F.clickCell();
    await F.key("s");
    await sleep(200);
    const got = await code(F);
    await F.ev(`(${N}.setReadOnly = window.__realRO, 1)`);
    check(wrote && roAtR && tookF && look && quietRO && keptAll(got, was, "s"), "8d. the cell still read-only when its takeover is done (made editable 2 s late): it still looks so, and nothing is typed in; then, clicked, it is", { look, quietRO, wrote, roAtR, tookF, got, was });
    doc = got;
  }

  // ---- 8e. keys typed, then another notebook shown in that tab (the writer paused): it is in neither, and the mark is gone
  let w8e = null;
  // (the writer's hand-overs, counted where they happen (its store's yieldLock let go), not sampled: a lock let go and
  // taken back between two samples is still one)
  const countYields = `(() => { const st = ${N}.store; if (!st.__counted) { const y = st.yieldLock.bind(st); st.yieldLock = async (...a) => { const r = await y(...a); if (r) window.__yields = (window.__yields ?? 0) + 1; return r; }; st.__counted = true; } window.__yields = 0; return 1; })()`;
  {
    const W = (await A.ev(writes(A))) ? A : B, F = W === A ? B : A;
    w8e = W;
    const other = await F.ev(`window.sagebrush.workspace.create("/Other.ipynb", { content: { name: "Other", mode: "python", cells: [{ id: "o1", code: "other" }] } }).then((e) => e.ref)`);
    await W.ev(`${N}.saved().then(() => 1)`);
    await W.ev(countYields);
    await W.send("Debugger.enable");
    await W.send("Debugger.pause");
    await F.clickCell();
    await F.type("lo");
    // (past one re-ask interval (1 s): two or more of its wants queued in the paused writer before it leaves)
    await sleep(1500);
    await F.ev(`window.sagebrush.open(${J(other)}).then(() => 1)`);
    const other8e = await F.ev(`({ codes: ${S}.snapshot().cells.map((c) => c.code), mark: !${unmarked(true)} })`);
    await W.send("Debugger.resume");
    await W.send("Debugger.disable");
    check(J(other8e) === J({ codes: ["other"], mark: false }) && (await lineGone(F)), "8e. two keys typed, then another notebook opened in that tab before it wrote: that one as it was, no mark", other8e);
    await F.ev(`window.sagebrush.open(${J(ref)}).then(() => 1)`);
    await F.until(follows, 15000);
    check((await code(F)) === (await code(W)), "8e. …and the notebook opened again there: as the writer has it", await code(F));
  }
  // ---- 8e'. the want that tab sent while the writer was paused, before it opened another notebook, is void: once the
  // writer goes on, the lock stays with it (the tab came back, only following, and isn't used again)
  {
    const who = [];
    for (const t0 = Date.now(); Date.now() - t0 < 4000; await sleep(100)) who.push((await A.ev(writes(A))) ? "A" : (await B.ev(writes(B))) ? "B" : "-");
    const W0 = w8e === A ? "A" : "B", yields = await w8e.ev("window.__yields ?? 0");
    check(yields === 0 && !who.some((x) => x !== "-" && x !== W0) && who.at(-1) === W0, "8e'. wants sent before their tab opened another notebook (the writer paused past one re-ask meanwhile) are void: the writer never lets the lock go, and keeps it, every 100 ms for 4 s", { writer: W0, yields, who: who.join("") });
  }
  // (who writes, every 100 ms for `ms`)
  const writers = async (ms) => { const who = []; for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) who.push((await A.ev(writes(A))) ? "A" : (await B.ev(writes(B))) ? "B" : "-"); return who.join(""); };
  // (the document's channel from the follower's page, as another tab would post on it: web/page/handover.ts)
  const lockName = `${N}.store.kind.lockPrefix + ${N}.store.id`;
  // ---- 8e''. two wants queued in the writer while it was busy, sent before it could ask again, and no answer to its
  // question (no tab is there to answer, and no bye): when it goes on, the first starts its question, the second
  // arrives after it and answers nothing, and the lock stays.  (busy, not paused in the debugger: a page paused there
  // was seen to take only the first of a sender's queued messages; a page busy running takes them all, in order)
  {
    const W = w8e, F = W === A ? B : A, W0 = W === A ? "A" : "B";
    await W.ev(countYields);
    const busy = W.send("Runtime.evaluate", { expression: "(() => { const t = Date.now(); while (Date.now() - t < 2000); return 1; })()", returnByValue: true });
    await sleep(300);
    await F.ev(`(() => { const c = new BroadcastChannel(${lockName}); const at = Date.now() + 60000; c.postMessage({ t: "want", tab: "gone", at }); c.postMessage({ t: "want", tab: "gone", at }); setTimeout(() => c.close(), 10000); return 1; })()`);
    await busy;
    const who = await writers(3000), yields = await W.ev("window.__yields ?? 0");
    check(yields === 0 && /^[^-]/.test(who) && [...who].every((x) => x === W0), "8e''. two wants queued before the writer asked again, and no answer to its question: the writer never lets the lock go, and keeps it, every 100 ms for 3 s", { writer: W0, yields, who });
  }
  // ---- 8e'''. a want that answers the writer's question (who-wants, its id echoed): the lock is let go for it
  {
    const W = w8e, F = W === A ? B : A, W0 = W === A ? "A" : "B", F0 = W0 === "A" ? "B" : "A";
    await F.ev(`(() => { const c = new BroadcastChannel(${lockName}); let once = false; c.onmessage = (ev) => { if (!once && ev.data?.t === "who-wants" && typeof ev.data.q === "string") { once = true; c.postMessage({ t: "want", tab: "answers", at: Date.now() + 60000, q: ev.data.q }); } }; c.postMessage({ t: "want", tab: "answers", at: Date.now() + 60000 }); window.__answering = c; return 1; })()`);
    const who = await writers(3000);
    await F.ev(`(window.__answering?.close(), delete window.__answering, 1)`);
    // (answered once: the lock let go, and the tab next in the lock's queue, the follower, takes it)
    check(who.at(-1) === F0, "8e'''. a want that answers the writer's question (its id echoed): the writer lets the lock go, and the follower writes", { writer: W0, who });
  }
  // ---- 8e''''. the want that answered the writer's question gone while the writer saves before letting go (its tab's bye),
  // and a stale want (no id) heard meanwhile: the lock is let go only for a want still answering that question, so the
  // writer keeps it
  {
    const W = (await A.ev(writes(A))) ? A : B, F = W === A ? B : A, W0 = W === A ? "A" : "B";
    await W.ev(countYields);
    await W.ev(`(() => { window.__hold8 = new Promise((r) => { window.__release8 = r; }); ${N}.store.t2Hold = window.__hold8; return 1; })()`);
    await own(W);
    await W.key("q");
    await W.ev(`(${N}.flush(), 1)`);
    await sleep(150);
    await F.ev(`(() => { const c = new BroadcastChannel(${lockName}); let once = false; c.onmessage = (ev) => { if (once || ev.data?.t !== "who-wants" || typeof ev.data.q !== "string") return; once = true; c.postMessage({ t: "want", tab: "live", at: Date.now() + 60000, q: ev.data.q }); setTimeout(() => { c.postMessage({ t: "want", tab: "stale", at: Date.now() + 60000 }); c.postMessage({ t: "bye", tab: "live" }); }, 300); }; c.postMessage({ t: "want", tab: "stale", at: Date.now() + 60000 }); window.__live8 = c; return 1; })()`);
    await sleep(1000);
    await W.ev(`(window.__release8(), ${N}.store.t2Hold = undefined, 1)`);
    const who = await writers(2000), yields = await W.ev("window.__yields ?? 0");
    await F.ev(`(window.__live8?.close(), delete window.__live8, 1)`);
    // (no other tab writes, ever; the writer's own cells read-only for a moment as it saved first)
    check(yields === 0 && ![...who].some((x) => x !== "-" && x !== W0) && who.at(-1) === W0, "8e''''. the want that answered the question gone (its bye) while the writer saved before letting go, a stale want heard meanwhile: the writer never lets the lock go, and keeps it", { writer: W0, yields, who });
  }

  // ---- 8e''''''. the tab that answered keeps wanting while the writer saves first (typed in again: wants with no id, as
  // a tab still waiting sends them): its answer stands, and the lock is let go once the save is done
  {
    const W = (await A.ev(writes(A))) ? A : B, F = W === A ? B : A, W0 = W === A ? "A" : "B", F0 = W0 === "A" ? "B" : "A";
    await W.ev(`(() => { window.__hold9 = new Promise((r) => { window.__release9 = r; }); ${N}.store.t2Hold = window.__hold9; return 1; })()`);
    await own(W);
    await W.key("t");
    await W.ev(`(${N}.flush(), 1)`);
    await sleep(150);
    await F.ev(`(() => { const c = new BroadcastChannel(${lockName}); let once = false; c.onmessage = (ev) => { if (once || ev.data?.t !== "who-wants" || typeof ev.data.q !== "string") return; once = true; c.postMessage({ t: "want", tab: "typing", at: Date.now() + 60000, q: ev.data.q }); window.__typing9 = setInterval(() => c.postMessage({ t: "want", tab: "typing", at: Date.now() + 60000 }), 200); }; c.postMessage({ t: "want", tab: "typing", at: Date.now() + 60000 }); window.__c9 = c; return 1; })()`);
    await sleep(1000);
    await W.ev(`(window.__release9(), ${N}.store.t2Hold = undefined, 1)`);
    const who = await writers(3000);
    await F.ev(`(clearInterval(window.__typing9), window.__c9?.close(), delete window.__c9, 1)`);
    check(who.at(-1) === F0, "8e''''''. the tab that answered keeps wanting (wants with no id) while the writer saves first: the writer still lets the lock go, and the follower writes", { writer: W0, who });
  }

  // ---- 8e'''''. the lock granted to a tab whose passOn fails (it rejects, after 400 ms): that tab, used, takes the lock
  // it was granted (never left with neither the lock nor a place in the queue), not writing while passOn is pending
  {
    const W = (await A.ev(writes(A))) ? A : B, F = W === A ? B : A;
    await F.ev(`(() => { const st = ${N}.store; window.__realPassOn = st.passOn; window.__po = 0; st.passOn = async () => { window.__po++; await new Promise((r) => setTimeout(r, 400)); window.__poWriter = st.writer; throw new Error("passOn failed (injected)"); }; return 1; })()`);
    const was = await code(W);
    await F.clickCell();
    await F.key("p");
    const took = await F.until(writes(F), 8000);
    await sleep(300);
    const po = await F.ev("window.__po"), poWriter = await F.ev("window.__poWriter"), got = await code(F);
    await F.ev(`(${N}.store.passOn = window.__realPassOn, delete window.__realPassOn, 1)`);
    check(took && po >= 1 && poWriter === false && whole(got, was, "p"), "8e'''''. a passOn that fails (rejects after 400 ms): the tab granted the lock isn't the writer while it is pending, then takes the lock and writes, the text whole", { took, po, poWriter, got });
    doc = got;
  }

  // (the writer and the follower now; the writer's typing saved and shown in the follower; the writer paused (it can't
  // answer) and going on again; the count of input actions the bar says weren't
  // applied)
  // (roles settled first: one tab writes and the other follows)
  const wf = async () => {
    for (const t0 = Date.now(); Date.now() - t0 < 10000; await sleep(100)) {
      const a = await A.ev(writes(A)), b = await B.ev(writes(B));
      if (a !== b && (await (a ? B : A).ev(follows))) { const W = a ? A : B; return [W, W === A ? B : A]; }
    }
    throw new Error("no settled writer and follower");
  };
  const settle = async (W, F) => { await W.ev(`${N}.saved().then(() => 1)`); const cs = await codes(W); await F.until(`JSON.stringify(${S}.snapshot().cells.map((c) => c.code)) === ${J(J(cs))}`, 8000); return cs; };
  const pause = async (W) => { await W.send("Debugger.enable"); await W.send("Debugger.pause"); };
  const resume = async (W) => { await W.send("Debugger.resume"); await W.send("Debugger.disable"); };
  // ---- 8k. a key typed with no field to type it into (the focus on something else among the cells): the notebook
  // as it was
  {
    const [W, F] = await wf();
    const cs = await settle(W, F);
    await pause(W);
    await F.send("Page.bringToFront");
    await F.ev(`(() => { const d = document.createElement("div"); d.id = "nofield"; d.tabIndex = 0; document.querySelector("#cells").append(d); d.focus(); return 1; })()`);
    await F.key("k");
    await sleep(300);
    await resume(W);
    const tookF = await F.until(writes(F), 8000);
    await sleep(600);
    const got = await codes(F);
    await F.ev(`(document.getElementById("nofield")?.remove(), 1)`);
    check(tookF && J(got) === J(cs), "8k. a key typed with no field in use: the notebook as it was", { tookF, got, cs });
  }

  // ---- 8j. very many keys typed meanwhile: no text changed
  {
    const [W, F] = await wf();
    const [c1] = await settle(W, F);
    await pause(W);
    await F.clickAt(0, "end");
    await Promise.all(Array.from({ length: 1000 }, () => F.key("o")));
    await sleep(500);
    await resume(W);
    const tookF = await F.until(writes(F), 20000);
    await sleep(600);
    const got = await code(F);
    check(tookF && got === c1, "8j. 1000 keys typed while it waited: the cell's text as it was", { tookF, len: got.length, want: c1.length });
  }

  // ---- 8g. the cell something was typed for deleted then; what is typed next, in another cell, typed in
  {
    const [W, F] = await wf();
    const [c1] = await settle(W, F);
    await pause(W);
    await F.clickAt(1, "end");
    await F.key("q");
    await sleep(300);
    await resume(W);
    const took = await F.until(writes(F), 10000);
    await sleep(300);
    await F.ev(`(document.querySelectorAll("#cells .cell")[1].querySelector('[data-a="del"]').click(), 1)`);
    const deleted = await F.ev(`document.querySelectorAll("#cells .cell").length === 1`);
    await F.clickAt(0, "end");
    await F.key("r");
    await F.until(`${S}.snapshot().cells[0].code.length === ${c1.length + 1}`, 8000);
    const got = await codes(F);
    check(took && deleted && got.length === 1 && keptAll(got[0], c1, "r"), "8g. the cell something was typed for deleted then: a key typed next in another cell typed in at once", { took, deleted, cells: got.length, len: got[0]?.length, want: c1.length + 1 });
  }

  // ---- 8i. a takeover that fails (its reload refused, injected): said, with what can be done; with nothing typed (the control), and with two keys typed: the mark
  // gone. The follower reloaded after each
  {
    const failOnce = `(() => { const n = ${N}; const real = n.attach; n.attach = () => { n.attach = real; return Promise.reject(new Error("injected: the takeover's reload refused")); }; return 1; })()`;
    const failedBar = `(() => { const b = document.querySelector("#writerbar"); return b && !b.hidden && /couldn't be opened \\(injected: /.test(b.textContent) && [...b.querySelectorAll("button")].map((x) => x.textContent).join() === "Try again,Keep it as a new notebook" ? b.textContent : null; })()`;
    const reloadF = async (F) => { await F.send("Page.reload", {}); await sleep(300); await F.until(`${follows} || ${writes(F)}`, 30000); };
    let [W, F] = await wf();
    await settle(W, F);
    await F.ev(failOnce);
    await F.clickCell();
    const failed0 = await F.until(`!!${failedBar}`, 10000);
    const bar0 = await F.ev(failedBar), same0 = await F.ev(unmarked(false));
    await reloadF(F);
    [W, F] = await wf();
    await settle(W, F);
    await F.ev(failOnce);
    await pause(W);
    await F.clickCell();
    await F.type("fi");
    await sleep(300);
    await resume(W);
    const failed2 = await F.until(`!!${failedBar}`, 10000);
    const bar2 = await F.ev(failedBar), same2 = (await F.ev(unmarked(true))) && (await lineGone(F));
    await reloadF(F);
    check(failed0 && same0 && failed2 && same2, "8i. a takeover that fails: said, and the mark gone, also with two keys typed", { same2, failed0, bar0, failed2, bar2 });
  }

  // ---- 9. a reload: nothing said at any moment; the reloaded page writes
  await B.send("Page.reload", {});
  let said = false;
  const r0 = Date.now();
  while (Date.now() - r0 < 4000) {
    const w = await B.ev(`(() => { const re = /open for editing in another tab|other tab let go/i; if (!re.test(document.body?.innerText ?? "")) return null; const el = [...document.querySelectorAll("body *")].reverse().find((e) => re.test(e.innerText ?? "")); return (el?.id || el?.className || el?.tagName) + ": " + (el?.innerText ?? "").slice(0, 160); })()`).catch(() => null);
    if (w) said = w;
    await sleep(25);
  }
  await B.clickCell().catch(() => {});
  const wrote9 = await B.until(writes(B), 15000);
  check(!said && wrote9, "9. B reloaded: never says another tab has it, and writes", { said, b: await st(B).catch(() => null), bar: await B.ev(`document.querySelector("#writerbar")?.textContent`).catch(() => null), logs: B.logs.slice(-6), a: await st(A).catch(() => null), alogs: A.logs.slice(-4) });

  // ---- 9b. a writer still loading (a reload that got the free lock at once): a want heard meanwhile is answered
  await B.ev(`${N}.saved().then(() => 1)`);
  doc = await code(B);
  await A.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await B.send("Page.reload", {});
  await sleep(150);
  const loadingB = await B.ev(`!!window.sagebrush?.notebook?.store && !(${S}.store.writer && ${S}.store.ready)`).catch(() => true);
  await A.clickCell();
  await A.type("w9");
  const t9 = Date.now(), took9 = await A.until(writes(A), 5000), ms9 = Date.now() - t9;
  await sleep(300);
  // (on a failure, the characters A has more (+) or fewer (-) than B's saved text and "w9": the codes themselves are
  //  thousands of characters, cut short in the output, so this says which race it was: A's keys lost, or A writing
  //  before B's last saved edits reached it (#13505))
  const a9 = await code(A), kept9 = whole(a9, doc, "w9");
  const count9 = (s) => { const m = {}; for (const c of String(s ?? "")) m[c] = (m[c] ?? 0) + 1; return m; };
  const diff9 = {};
  if (!kept9) { const ca = count9(a9), cw = count9(doc + "w9"); for (const k of new Set([...Object.keys(ca), ...Object.keys(cw)])) if ((ca[k] ?? 0) !== (cw[k] ?? 0)) diff9[k] = (ca[k] ?? 0) - (cw[k] ?? 0); }
  check(took9 && ms9 < 3000 && kept9, `9b. B reloading (still loading: ${loadingB}), A used: A writes (in ${ms9} ms), the text whole`, { diff: diff9, aLen: String(a9 ?? "").length, docLen: doc.length, aTail: String(a9 ?? "").slice(-16), docTail: doc.slice(-16), b: await st(B).catch(() => null) });
  await B.until(follows, 15000);

  // ---- 9b2. A granted the lock while B reloads and still taking over (its recovery held here, so the window stays open
  // as long as the test needs: following no more, not writing yet, its cell read-only) when it is used: the keys typed
  // then change nothing
  {
    await A.ev(`${N}.saved().then(() => 1)`);
    await A.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    await B.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await B.clickCell();
    await B.type("v");
    await B.until(writes(B), 15000);
    await B.ev(`${N}.saved().then(() => 1)`);
    await A.until(follows, 15000);
    const was = await code(B);
    // (A's takeover held at its recovery until the test lets it go: the journal store's own recover() made to wait first,
    // on its prototype, which the store taking over uses)
    const hooked = await A.ev(`(() => { const proto = Object.getPrototypeOf(${S}?.store ?? {}); if (typeof proto?.recover !== "function") return false; const orig = proto.recover; let go; const held = new Promise((r) => { go = r; }); window.__holdRecovery = { release: () => { proto.recover = orig; go(); } }; proto.recover = async function (...a) { await held; return orig.apply(this, a); }; return true; })()`);
    await A.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await B.send("Page.reload", {});
    // (the window: A follows no more (granted), doesn't write yet (its recovery held), and its cell is still read-only)
    const inWindow = hooked && (await A.until(`!!(${S}?.store?.readOnly !== "other" && !(${S}?.store?.writer && ${S}.store.ready) && document.querySelector("#cells .cell textarea")?.readOnly)`, 15000));
    await sleep(300);
    const stillIn = await A.ev(`!!(!(${S}?.store?.writer && ${S}?.store?.ready) && document.querySelector("#cells .cell textarea")?.readOnly)`);
    await A.clickCell();
    await A.type("s9");
    const look = await marked(A);
    // (then keys that aren't typing, left to the page as before, never typed in later: Escape (the cell's
    // command mode), there "c" (copy the cell), and a Tab)
    await A.key("Escape");
    await A.key("c");
    await A.key("Tab");
    await sleep(300);
    await A.ev(`(window.__holdRecovery?.release(), true)`);
    const took = await A.until(writes(A), 15000);
    await sleep(600);
    const now = await code(A);
    check(inWindow && stillIn, "9b2. A held granted the lock and still taking over (not writing yet, its cell read-only) when it is used", { hooked, inWindow, stillIn });
    check(inWindow && stillIn && took && now === was && look, "9b2. …A, used then, looks not editable, and writes once let go, the text as it was: nothing typed then, an Escape, a c or a Tab, did anything", { look, took, lenNow: now?.length, lenWas: was?.length, at: now?.indexOf("s9"), tail: now?.slice(-8), spaces: (now?.match(/ {4}/g) ?? []).length - (was?.match(/ {4}/g) ?? []).length });
    await B.until(follows, 15000);
  }

  // ---- 9c. a writer on its FIRST load (the lock was free when it opened), held there; a tab opened meanwhile, and used:
  // its want, heard while that load ran, is answered once it is done (or asked again)
  {
    await A.ev(`${N}.saved().then(() => 1)`).catch(() => {});
    await B.ev(`${N}.saved().then(() => 1)`).catch(() => {});
    await A.close();
    await B.close();
    tabs.splice(tabs.indexOf(A), 1);
    tabs.splice(tabs.indexOf(B), 1);
    await sleep(500);
    // (D held where its load goes on as the writer (the journal store's "recovering = true", found in the built
    // bundle), its writer lock held and its load not done)
    const bundle = await (await fetch(base + "sagebrush-history.js")).text();
    const at = bundle.indexOf("this.recovering=!0,this.ready=!1");
    const line = bundle.slice(0, at).split("\n").length - 1, col = at - (bundle.lastIndexOf("\n", at - 1) + 1);
    const D = await tab("about:blank");
    tabs.push(D);
    await D.send("Debugger.enable");
    const bp = at >= 0 ? await D.send("Debugger.setBreakpointByUrl", { urlRegex: "sagebrush-history\\.js", lineNumber: line, columnNumber: col }) : null;
    await D.send("Page.navigate", { url });
    const caught = await (async () => { for (const t0 = Date.now(); Date.now() - t0 < 20000; await sleep(20)) if (D.seen.paused) return true; return false; })();
    if (bp?.breakpointId) await D.send("Debugger.removeBreakpoint", { breakpointId: bp.breakpointId });
    const E = await tab(url);
    tabs.push(E);
    const followsE = await E.until(follows, 30000);
    // (E, opened while D's first load is held, must load and follow D: said by name if it doesn't, rather than a click on
    // a cell that isn't there)
    check(followsE, "9c. …E, opened while D's first load was held, loads and follows D within 30 s", { e: await st(E).catch(() => null) });
    const before = followsE ? await code(E) : "";
    if (followsE) {
      await E.clickCell();
      await E.type("e9");
    }
    await sleep(400);
    await D.send("Debugger.resume");
    await D.send("Debugger.disable");
    const t9 = Date.now(), tookE = followsE && (await E.until(writes(E), 5000)), ms = Date.now() - t9;
    await sleep(300);
    // (only a load really held counts: the place found in the bundle, the breakpoint set there, and D stopped at it)
    check(at >= 0 && !!bp?.breakpointId && caught, "9c. D held in its first load: the place found in the bundle, a breakpoint set there, and D stopped at it", { at, bp, caught });
    check(caught && followsE && tookE && whole(await code(E), before, "e9"), `9c. …E opened and used meanwhile: E writes (${ms} ms after D went on), the text whole`, { caught, d: await st(D).catch(() => null), e: await code(E) });
  }

  // ---- 10. a phone: the toolbar steps aside only while the keyboard is up
  const P = await tab("about:blank");
  tabs.push(P);
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await P.send("Network.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" });
  // (the visible viewport, the test's: its height set by the test, as a keyboard's coming up shrinks it)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const vv = new EventTarget(); let h = innerHeight; Object.defineProperties(vv, { height: { get: () => h }, width: { get: () => innerWidth }, scale: { get: () => 1 }, offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 } }); vv.__set = (x) => { h = x; vv.dispatchEvent(new Event("resize")); }; Object.defineProperty(window, "visualViewport", { get: () => vv }); })();` });
  await P.send("Page.navigate", { url: base });
  check(await P.until(`document.documentElement.classList.contains("phone") && !!document.querySelector("#cells .cell textarea")`, 30000), "10. a phone: the notebook page in the phone layout");
  const bar = `getComputedStyle(document.querySelector(".bar[role=toolbar]")).display !== "none"`;
  await P.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.readOnly = true; t.focus(); return 1; })()`);
  await sleep(100);
  const roBar = await P.ev(bar);
  await P.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.blur(); t.readOnly = false; t.focus(); return 1; })()`);
  await sleep(100);
  const focusBar = await P.ev(bar);
  await P.ev(`(visualViewport.__set(innerHeight - 300), 1)`);
  await sleep(100);
  const kbBar = await P.ev(bar);
  await P.ev(`(visualViewport.__set(innerHeight), 1)`);
  await sleep(100);
  const downBar = await P.ev(bar);
  check(roBar && focusBar && !kbBar && downBar, "10. the toolbar: kept for a read-only cell and a field with no keyboard up; aside while the keyboard is up; back when it goes", { roBar, focusBar, kbBar, downBar });

  const errs = tabs.flatMap((x) => x.errors);
  check(errs.length === 0, "no uncaught exceptions", errs.slice(0, 3));
} catch (e) {
  check(false, "the test ran: " + (e?.stack ?? e));
} finally {
  for (const x of tabs) await x.close();
  try { bws.close(); } catch {}
  const exited = new Promise((r) => (chrome.exitCode !== null ? r() : chrome.once("exit", r)));
  chrome.kill();
  await exited;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: focus takeover, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
