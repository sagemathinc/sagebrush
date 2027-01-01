// ci: web-runner order=488 runner=bun chrome
// Typing while the notebook page turns notebooks' sync on (web/workspace/doc-sync-switch.ts enableDocSync, web/page/
// session.ts reopenJournaled, notebook.js moveTo): in headless Chromium with real keys (CDP Input), the notebook
// component, the workspace and both kinds of stores the real ones, each stage made slow in turn.  The notebook is typed in
// before, during and after: the switch holds it, so that nothing can be changed meanwhile, and every letter its cell took is
// there once, in order, shown and saved; the cursor where it was; what runs goes on.  Two tabs: one writes, and what the other's cells had taken is put back as that one writes; one runs a cell, and the other is
// looked at, or used.  The built page: web/workspace/test-sync-first-visit.mjs.
//   CHROME=google-chrome bun web/page/test-switch-keys.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const web = join(new URL(".", import.meta.url).pathname, ".."), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-switch-site-")), profile = mkdtempSync(join(tmpdir(), "sb-switch-chrome-"));
let server, chrome, checks = 0;
const sockets = [], fails = [], check = (ok, what, detail) => { checks++; if (process.env.SAY) console.error(ok ? "ok" : "RED", Math.round(performance.now()), what, ok ? "" : J(detail ?? null).slice(0, 500)); if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 600))); };
writeFileSync(join(site, "entry.js"), `
import { createNotebook } from ${J(join(web, "notebook/notebook.js"))};
import * as W from ${J(join(web, "workspace/index.ts"))};
import * as N from ${J(join(web, "notebook/journal.js"))};
import * as H from ${J(join(web, "notebook/history.js"))};
import { writerHandover } from ${J(join(web, "page/handover.ts"))};
import { takingMark } from ${J(join(web, "page/taking-over.ts"))};
import { keepCells, onlyHere } from ${J(join(web, "page/cells-kept.ts"))};
import { pageSession } from ${J(join(web, "page/session.ts"))};
import { enableDocSync } from ${J(join(web, "workspace/doc-sync-switch.ts"))};
import { analyzeCell } from ${J(join(web, "../src/dataflow.ts"))};
import { analysisToWire } from ${J(join(web, "../src/analysis-wire.ts"))};
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (q) => document.querySelector(q);
window.start = async ({ ws, id, make, plans }) => {
  const w = await W.Workspace.open(ws), hdb = await W.openHistoryDb(), KIT = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const slow = {}, T = (window.T = { slow, bars: [], said: [], warned: [], refused: [] });
  const slowly = (o, k, name) => { const f = o[k].bind(o); o[k] = async (...a) => { T.stage = name; await wait(slow[name] ?? 0); const r = await f(...a); await wait(slow[name] ?? 0); return r; }; return o; };
  const plainOf = (i) => slowly(new W.IdbStore(w.main, i), "save", "save");
  if (make) await new W.IdbStore(w.main, id).save({ id, name: id, mode: "python", cells: make.map(([i, code]) => ({ id: i, code })) });
  // (\`plans\`: runs are planned from what the cells read and write, and that is known once \`T.planned\` is settled)
  const nb = createNotebook($("#cells"), { mode: "python", images: { folder: () => null, read: async () => null, say() {}, save: async () => ({ path: "p.png" }) }, ...(plans ? { reactive: true, analyzer: { rename: async () => null, analyze: async (c, mode) => { await T.planned; return analysisToWire(analyzeCell(c, "c", { mode })); } } } : {}) });
  T.took = ""; document.addEventListener("input", (e) => { if (e.isTrusted && e.data) T.took += e.data; }, true); // (what the cells took)
  nb.on("saved", (t) => T.said.push(String(t?.saved ?? t)));
  let docSwitch = null, current = { id, kind: "browser" }, docSyncNeedsReload = false;
  // (what isn't saved as the store is changed: as index.html has it)
  let typedCells = null;
  // (\`T.full\`: no room in the tab's storage, or in both, as it is overtaken)
  nb.on("refused", (why) => T.refused.push(why));
  nb.on("overtaken", () => { T.over = true; const set = Storage.prototype.setItem; if (T.full) Storage.prototype.setItem = function (...a) { if (T.full === "both" || this === (T.full === "tab" ? sessionStorage : localStorage)) throw new DOMException("full", "QuotaExceededError"); return set.apply(this, a); }; try { typedCells?.wait(); } finally { Storage.prototype.setItem = set; } typedCells = null; });
  nb.on("attached", (s, moved) => { if (moved && typedCells) return void (typedCells.at.store = s); const was = typedCells, i = s?.id, at = { store: s }; typedCells = i && i === current.id ? Object.assign(keepCells(nb, { ref: i, name: () => i, shown: () => nb.store === at.store && current.id === i, back: () => { T.back = (T.back ?? 0) + 1; }, ask: () => {} }), { at }) : null; was?.end(was.ref !== typedCells?.ref); });
  const handover = writerHandover({ view: $("#cells"), quiesce: () => nb.saved(), hold: () => nb.setReadOnly(true), follow: () => showWriter(nb.store, current.id),
    readOnly: () => nb.readOnly, busy: () => nb.underWay, onReadOnly: (f) => nb.on("readonly", f), taking: takingMark($("#cells")) });
  const showWriter = (store, i) => {
    handover.bind(store?.journaled ? store : null);
    const c = N.pageControls(store);
    nb.setReadOnly(c.readOnly || docSyncNeedsReload);
    if (c.readOnly && store.onTakeover) store.onTakeover(() => session.takeOver(store, i));
  };
  const p = { nb, ws: w, replaying: false, replayEnded: null, trashTest: {}, statusEl: {}, journal: {}, nbHistory: null, historyQueue: [], kernels: new Map(), ttEl: { hidden: true }, ttRefresh() {}, historyDbReady: Promise.resolve(hdb), ttUnavailable: "",
    loadHistory: async () => H, IdbPatchStore: W.IdbPatchStore, journalPage: { pageControls: N.pageControls, switchJournal: N.switchJournal, TAKEOVER: N.TAKEOVER, TAKEOVER_FAILED: N.TAKEOVER_FAILED }, writerBar: {}, writerBarHeight() {},
    get current() { return current; }, get docSwitch() { return docSwitch; }, set docSwitch(v) { docSwitch = v; }, get docSyncNeedsReload() { return docSyncNeedsReload; }, get handover() { return handover; },
    navLease: async () => () => {}, navIntent: () => null, switchLate: () => { T.late = (T.late ?? 0) + 1; }, anchorOf: () => null, restoreAnchor() {}, showWriter,
    storeFor: async (i) => (await w.journalActive() ? slowly(new KIT.JournalStore(w.main, hdb, i, undefined, H), "load", "load") : plainOf(i)),
    open: async (store, i) => { nb.lockEdits(true); try { nb.detach(); current = { id: i, kind: "browser" }; await nb.attach(store); showWriter(store, i); void session.startHistory(i); } finally { nb.lockEdits(false); } } };
  const session = pageSession(p);
  N.DOC_SYNC.on = false;
  await p.open(await p.storeFor(id), id);
  slowly(w, "activateJournal", "activate");
  const ta = (i) => document.querySelectorAll("#cells .cell textarea")[i];
  Object.assign(T, {
    focus: (i, s, e = s) => { const t = ta(i); t.focus(); t.setSelectionRange(s, e); }, ro: () => ta(0).readOnly, mark: () => { T.fields = [...document.querySelectorAll("#cells .cell")]; },
    same: () => T.fields.every((c, i) => c === document.querySelectorAll("#cells .cell")[i]), open: async (i) => p.open(await p.storeFor(i), i),
    state: async () => { const r = await new W.IdbStore(w.main, current.id).loadRecord(); const a = document.activeElement; return { shown: nb.cells().map((c) => c.ta.value), rec: r?.cells.map((c) => c.code), at: [nb.cells().findIndex((c) => c.ta === a), a?.selectionStart, a?.selectionEnd], ro: nb.readOnly, journaled: !!nb.store?.journaled, writer: !!nb.store?.writer, synced: !!nb.store?.synced,
      back: T.back ?? 0, alone: onlyHere(), said: T.said.filter((x) => /^not saved/.test(x)).length, last: T.said.at(-1) ?? null, unsaved: nb.unsaved }; },
    // (an interpreter whose runs end when the test says: a cell run, and the first run under way ended with \`text\`)
    kernel: () => { T.runs = []; nb.setKernel({ on() {}, execute(_c, o, s) { if (!o.cell) return s.done(0, {}); T.runs.push({ cell: o.cell, s }); if (T.runs.length === 1) s.start(); } }, { stale: false }); return 1; },
    runAll: (ids) => { for (const i of ids) void nb.runCells([i]); return 1; },
    ends: (text) => { const { s } = T.runs.shift(); s.out(text); s.done(5, {}); T.runs[0]?.s.start(); return 1; },
    outs: async () => { const r = await new W.IdbStore(w.main, current.id).loadRecord(), text = (l) => l.map((c) => (c.outputs ?? []).map((o) => [o.text].flat().join("")).join("")); return { rec: text(r.cells), shown: text(nb.snapshot().cells), code: r.cells.map((c) => c.code), writer: !!nb.store?.writer, ro: nb.readOnly }; },
    record: () => new W.IdbStore(w.main, current.id).loadRecord(),
    named: async () => { const r = await new W.IdbStore(w.main, current.id).loadRecord(); return { rec: r.name, shown: nb.meta.name, figures: /png/.test(JSON.stringify({ ...r, cells: 0 })), shownFigures: nb.figures() }; },
    kept: () => [localStorage, sessionStorage].reduce((n, l) => n + Object.keys(l).filter((k) => /"as":"notebook"/.test(l.getItem(k))).length, 0),
    saved: () => nb.saved().then(() => true, (e) => String(e)), nb, w,
    run: () => { T.out = null; T.done = enableDocSync({ loadHistory: async () => ({ DOC_SYNC: N.DOC_SYNC }), makeDocs: () => ({ kick() {} }), makeChannel: () => null, register: W.registerJournalWriter,
      setReadOnly: (ro) => nb.setReadOnly(ro), own: session.ownNotebook, readOnlyNow: session.shownReadOnly, flush: () => nb.flush(), saved: () => nb.saved(), activate: () => w.activateJournal(), begun: () => w.journalBegun(),
      reopen: session.reopenJournaled, setDocs() {}, needReload: () => { docSyncNeedsReload = true; nb.setReadOnly(true); }, warn: (...a) => T.warned.push(a.map(String).join(" ")) }).then((o) => (T.out = o)); },
  });
  return true;
};
window.ready = true;`);
try {
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(b.logs.map(String).join("\n").slice(0, 800));
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (q) => (new URL(q.url).pathname === "/all.js" ? new Response(Bun.file(join(site, "all.js")), { headers: { "content-type": "text/javascript" } }) : new Response('<!doctype html><body><div id="cells"></div><script type="module" src="/all.js"></script>', { headers: { "content-type": "text/html" } })) });
  // (no page kept by the browser once it is left: each start here is a page of its own, and the one before is gone)
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--disable-features=BackForwardCache", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome }), errors = [];
  /** A tab of its own. */
  const tab = async () => {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl), pending = new Map();
    let n = 0;
    sockets.push(ws);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { pending.get(m.id)?.(m.result ?? m.error); pending.delete(m.id); } if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true }); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception"); };
    const send = (method, params = {}) => new Promise((ok) => { const id = ++n, late = setTimeout(() => ok(null), 12000); pending.set(id, (r) => { clearTimeout(late); ok(r); }); ws.send(J({ id, method, params })); });
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, timeout: 10000 }); if (!r?.result) throw new Error("no answer: " + expression.slice(0, 200)); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
    const until = async (e, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (await ev(e).catch(() => false)) return true; return false; };
    const press = async (key) => { const text = key === "Enter" ? "\r" : key.length === 1 ? key : undefined; await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code: key, text, windowsVirtualKeyCode: { Backspace: 8 }[key] ?? key.toUpperCase().charCodeAt(0) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key }); };
    const keys = async (t) => { for (const k of t) await press(k); };
    for (const m of ["Runtime.enable", "Page.enable"]) await send(m);
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    // (each workspace an origin of its own: its own storage)
    const start = async (o) => { await send("Page.navigate", { url: `http://${o.ws}.localhost:${server.port}/?${Math.random()}` }); await until("window.ready === true"); return ev(`start(${J(o)})`); };
    /** Letters, one every 25 ms, until `e` holds and a few more; those a cell took (none while the switch holds the notebook). */
    const typing = async (e) => { const had = (await ev("T.took")).length; let more = 6; for (let i = 0; i < 120 && more; i++) { const c = "qwertyuiopasdfghjklzxcvbnm"[i % 26]; await press(c); await sleep(25); if (more < 6 || (await ev(e))) more--; } return (await ev("T.took")).slice(had); };
    return { send, ev, until, press, keys, start, typing, state: () => ev("T.state()") };
  };
  let n = 0;
  const A = await tab();

  // ---- the first switch-on, typed in all the while, each stage slow in turn
  for (const stage of ["none", "save", "activate", "load"]) {
    await A.start({ ws: "w" + ++n, id: "n" + n, make: [["a", "ab"], ["b", "two"]] });
    await A.ev(`T.slow[${J(stage)}] = 250, T.mark(), T.focus(0, 1)`); await A.keys("12"); await A.ev("T.run(), 1");
    const typed = await A.typing("!!T.out"), want = "a12" + typed + "b", ok = await A.ev("T.saved()"), r = await A.state();
    check((await A.ev("T.out")) === "on" && r.journaled && r.writer && r.synced, `first switch-on (${stage} slow): on, through the journal, its history started`, [await A.ev("[T.out, T.warned]"), r]);
    check(r.shown[0] === want && r.shown[1] === "two", `...every letter the cell took, once and in order`, [typed.length, r]);
    check(ok === true && r.rec?.[0] === want, "...and saved", [ok, r]);
    check(J(r.at) === J([0, 3 + typed.length, 3 + typed.length]) && !r.ro && (await A.ev("T.same()")) && r.back === 0 && r.shown.length === 2, "...the cursor and the cells where they were, nothing to enter again", r);
    await A.ev("T.nb.undo?.(), 1");
  }

  // ---- its title noted by a program (its file renamed) while it is switched on, at each stage: kept
  for (const stage of ["save", "activate", "load"]) {
    await A.start({ ws: "w" + ++n, id: "n" + n, make: [["a", "ab"]] }); await A.ev(`T.slow[${J(stage)}] = 400, T.focus(0, 2)`); await A.keys("c"); await A.ev("T.stage = null, T.run(), 1");
    await A.until(`T.stage === ${J(stage)}`); await sleep(150); const during = await A.ev("!T.out && T.nb.readOnly"); await A.ev('T.nb.setMeta({ name: "TITLE" }), 1'); await A.until("!!T.out"); const ok = await A.ev("T.saved()");
    const r = await A.ev("T.named()");
    check(during && ok === true && (await A.state()).rec[0] === "abc" && r.rec === "TITLE" && r.shown === "TITLE", `its title changed by a program while it is switched on (${stage} slow): shown, and saved`, [during, ok, r]);
  }

  // ---- nothing typed, a selection kept; then an edit is one version more, and the notebook opens again as it was
  await A.start({ ws: "w" + ++n, id: "n" + n, make: [["a", "abcd"]] }); await A.ev("T.focus(0, 1, 3)"); await A.ev("T.run(), T.done");
  check(J((await A.state()).at) === J([0, 1, 3]), "nothing typed: the selection as it was", await A.state());
  await A.keys("X"); await A.ev("T.saved()"); check((await A.state()).rec[0] === "aXd", "...typed over then, and saved", await A.state());
  await A.start({ ws: "w" + n, id: "n" + n }); await A.ev("T.run(), T.done"); { const r = await A.state(); check(r.shown[0] === "aXd" && r.synced, "...and the page loaded again: the same", r); }

  // ---- on the journal already, a notebook whose synced history hasn't started: the same
  await A.start({ ws: "w" + n, id: "m" + n, make: null }); await A.ev("T.focus(0, 0)"); await A.keys("12"); { const r0 = await A.state(); await A.ev("T.slow.load = 250, T.run(), 1"); const typed = await A.typing("!!T.out"); const ok = await A.ev("T.saved()"), r = await A.state();
    check(r0.journaled && !r0.synced && r.synced && r.shown[0] === "12" + typed && r.rec?.[0] === r.shown[0] && ok === true && r.back === 0 && r.shown.length === 1, "opened through the journal, its synced history not started: every letter there, and saved", [typed, r0, r]); }

  // ---- another notebook opened meanwhile: each has its own
  await A.start({ ws: "w" + ++n, id: "n" + n, make: [["a", "ab"]] }); await A.ev(`new Promise(async (ok) => { const s = new T.nb.store.constructor(T.w.main, "o" + ${n}); await s.save({ id: "o" + ${n}, name: "o", mode: "python", cells: [{ id: "x", code: "other" }] }); ok(true); })`);
  await A.ev("T.slow.activate = 250, T.focus(0, 2)"); await A.keys("cd"); await A.ev("T.run(), 1"); await A.ev("T.saved()"); await A.ev(`T.open("o" + ${n})`); await A.ev("T.focus(0, 5)"); await A.keys("ef"); await A.until("!!T.out"); await A.keys("gh"); await A.ev("T.saved()");
  { const r = await A.state(), first = await A.ev(`T.open("n" + ${n}).then(() => T.state())`); check(r.shown[0] === "othergh" && r.rec[0] === "othergh" && first.shown[0] === "abcd" && first.rec[0] === "abcd", "another notebook opened while sync is switched on: both with what their cells took", [await A.ev("[T.out, T.warned]"), r, first]); }

  // ---- typed in, left for another, saved: nothing of it stays kept
  await A.ev("T.focus(0, 4)"); await A.keys("xy"); await sleep(700); { const had = await A.ev("T.kept()"); await A.keys("z"); await A.ev(`T.open("o" + ${n})`); await sleep(900); const has = await A.ev("T.kept()"), r = await A.ev(`T.open("n" + ${n}).then(() => T.state())`); check(r.rec[0] === "abcdxyz" && r.back === 0 && has === 0, "a notebook left and saved: nothing of it stays kept", [had, has, r]); }

  // ---- the activation doesn't come: as before; begun and not done: read-only, and what was typed stays shown
  await A.start({ ws: "w" + ++n, id: "n" + n, make: [["a", "ab"]] }); await A.ev("T.w.activateJournal = async () => { await new Promise((r) => setTimeout(r, 200)); return false; }, T.focus(0, 2), T.run(), 1"); { const typed = await A.typing("!!T.out"); await A.ev("T.saved()"); const r = await A.state(); check((await A.ev("T.out")) === "off" && r.rec[0] === "ab" + typed && !r.ro, "the activation refused: off, everything typed saved as before", r); }

  // ---- two tabs, both typed in as both switch
  const B = await tab(), count = (t, c) => t.split(c).length - 1;
  const SLOW = "the second while the first writes already, its record slow to read", AWAY = SLOW + ", another notebook opened and this one again", FULL = { [AWAY + ", the tab's storage full"]: "tab", [AWAY + ", the browser's storage full"]: "browser", [AWAY + ", all storage full"]: "both" };
  for (const way of ["at the same time", SLOW, AWAY, ...Object.keys(FULL)]) {
    const away = way.startsWith(AWAY);
    const two = { ws: "w" + ++n, id: "n" + n }, later = way !== "at the same time";
    await A.start({ ...two, make: [["a", "one:"], ["b", "two:"]] }); await B.start(two);
    await A.ev(`new T.nb.store.constructor(T.w.main, "o" + ${n}).save({ id: "o" + ${n}, name: "o", mode: "python", cells: [{ id: "x", code: "other" }] }).then(() => 1)`);
    await A.ev("T.focus(0, 4)"); await B.ev("T.focus(1, 4)"); await A.ev("T.slow.activate = 150, T.run(), 1");
    if (FULL[way]) await B.ev(`T.full = "${FULL[way]}"`);
    if (later) { await A.until("!!T.out"); await B.ev("T.slow.load = 250, 1"); }
    await B.ev("T.run(), 1");
    // (the test lets go of the hold as the second's record is read: what a cell takes all the same isn't lost)
    // (AWAY: nothing more typed once the record is read, so that it follows and doesn't ask for the lock)
    const some = async () => { await B.ev("T.slow.load = 600, 1"); await B.until('T.stage === "load"'); await B.ev("T.nb.lockEdits(false)"); await B.keys("qwe"); await B.until("!!T.out"); return "qwe"; };
    const [x, y] = await Promise.all([later ? "" : A.typing("!!T.out"), away ? some() : B.typing("!!T.out"), later && !away ? B.until('T.stage === "load"').then(() => B.ev("T.nb.lockEdits(false)")) : 0]);
    await sleep(1000); for (const t of [A, B]) await t.ev("Promise.race([T.saved(), new Promise((r) => setTimeout(r, 2000))])");
    check((await A.ev("T.out")) === "on" && (await B.ev("T.out")) === "on", `two tabs, ${way}: both on`, [await A.ev("T.warned"), await B.ev("T.warned")]);
    // (one of them writes now, the other shows what that has: what its cells had taken and not saved comes back as it writes)
    const other = (await A.state()).writer ? B : A, late = await other.state(), at = other === A ? 0 : 1;
    check(late.ro && !late.writer, "...one writes, the other can't be edited", late);
    if (away) check(other === B && (await B.ev("[!!T.over, T.back ?? 0, T.took]")).join() === "true,0,qwe" && late.rec[1] === "two:", "...what it had taken isn't there yet", [late, await B.ev("[!!T.over, T.back ?? 0, T.took]")]);
    if (away) check(late.alone.length === (FULL[way] === "both" ? 1 : 0), "...and it says so if that is on this page alone", late.alone);
    // (the tab that follows: saves of the other shown in it, and it goes elsewhere and back, before it writes)
    if (away) { await A.ev("T.focus(0, 4)"); await A.press("k"); await A.ev("T.saved()"); check(await B.until('T.nb.cells()[0].ta.value === "one:k"'), "...what the other saves shown in it", await B.state()); for (const i of way === AWAY ? ["o", "n", "o", "n"] : ["o", "n"]) { await B.ev(`T.open("${i}" + ${n})`); await sleep(600); } }
    await other.ev(`T.focus(${at}, 0)`); await other.press("ArrowLeft"); const wrote = await other.until("T.nb.store.writer && T.nb.store.ready && !T.nb.readOnly");
    await sleep(600); await other.ev("T.saved()");
    const r = await other.state(), took = [await A.ev("T.took"), await B.ev("T.took")], all = r.rec.join("\n");
    const gone = took.map((w) => [...new Set(w)].filter((c) => count(all, c) - count("one:two:", c) < count(took.join(""), c)).join(""));
    check(wrote && !gone.join("") && r.rec[0].startsWith("one:") && r.rec[1].startsWith("two:"), "...and every letter that a cell of either took is saved", [gone, x, y, took, late, r]);
    if (later) check((await B.ev("[!!T.over, T.back]")).join() === "true,1" && !(await B.state()).alone.length, "...those typed as its record was read put back, once", await B.state());
    check(took.join("").length > (away ? 3 : later ? 2 : 4) && count(all, "one:") === 1 && count(all, "two:") === 1, "...none of it twice over", [took, r.rec]);
  }
  // ---- everything that changes a notebook, tried as its tab switches, this one that will write it or another: refused, and
  // nothing said to be saved; it works after, and a run under way goes on
  const TRIES = ["typed", "moved", "moved by key", "removed", "removed by key", "added", "made Markdown", "a picture", "cleared"];
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const tries = async (t) => {
    const r = {}, doc = () => t.ev("JSON.stringify(T.nb.snapshot())"), cell = (i) => `T.nb.cells().find((c) => c.id === "${i}")`;
    const click = (i, a) => t.ev(`(() => { const b = ${cell(i)}.el.querySelector('[data-a="${a}"]'); ${cell(i)}.el.scrollIntoView(); if (b.checkVisibility()) b.click(); return 1; })()`), by = async (i, ...ks) => { await t.ev(`T.nb.select(${cell(i)}), 1`); for (const k of ks) await t.press(k); };
    for (const k of TRIES) {
      const was = await doc();
      if (k === "typed") { await t.ev(`${cell("a")}.ta.focus(), 1`); await t.press("z"); }
      if (k === "moved") await click("b", "up");
      if (k === "moved by key") { await t.ev(`T.nb.select(${cell("a")}), 1`); await t.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38, modifiers: 1 }); await t.send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowUp", code: "ArrowUp" }); }
      if (k === "removed") await click("c", "del");
      if (k === "removed by key") await by("d", "d", "d");
      if (k === "added") await by("a", "b");
      if (k === "made Markdown") await by("b", "m");
      if (k === "a picture") await t.ev(`(async () => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob("${PNG}"), (c) => c.charCodeAt(0))], "p.png", { type: "image/png" })); ${cell("e")}.ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); await new Promise((ok) => setTimeout(ok, 60)); return 1; })()`);
      if (k === "cleared") await t.ev("(() => { try { T.nb.clearOutputs(); } catch {} return 1; })()");
      r[k] = (await doc()) !== was;
    }
    return r;
  };
  for (const way of ["it writes then", "the other tab writes"]) {
    const two = { ws: "w" + ++n, id: "n" + n }, other = way !== "it writes then", old = [{ output_type: "stream", name: "stdout", text: "old" }];
    await B.start({ ...two, make: "abcdef".split("").map((c) => [c, c + "0"]) }); await B.ev(`(async () => { const s = new T.nb.store.constructor(T.w.main, "n" + ${n}), { rev, ...r } = await s.loadRecord(); r.cells[0].outputs = ${J(old)}; r.cells[4] = { id: "e", type: "markdown", code: "e0" }; await s.save({ ...r, baseRev: rev }); return 1; })()`);
    await B.start(two); if (other) { await A.start(two); await A.ev("T.run(), T.done"); }
    await B.ev("T.focus(0, 2)"); if (!other) { await B.ev("T.kernel()"); await B.ev('T.runAll(["f"])'); await B.until("T.runs.length === 1"); }
    await B.ev("T.slow.load = 1500, T.stage = null, T.run(), 1"); await B.until('T.stage === "load"'); await B.ev("T.said.length = 0, 1");
    const r = await tries(B), during = await B.ev('[!T.out, T.nb.readOnly, !!document.querySelector(".readonly"), T.said.filter((x) => /^saved/.test(x)).length]');
    check(J(during) === J([true, true, true, 0]) && !Object.values(r).some(Boolean), `everything tried as the tab switches (${way}): refused, shown so, nothing said to be saved`, [during, r]);
    if (!other) await B.ev('T.ends("res"), 1');
    await B.until("!!T.out"); await B.ev("T.saved()");
    if (!other) { const o = await B.ev("T.outs()"); check(/res/.test(o.rec) && !o.ro, "...a run under way went on, its result saved", o); }
    else { const s = await B.state(); check(s.ro && !s.writer, "...then the other tab writes", s); await B.ev("T.focus(1, 0)"); await B.press("ArrowLeft"); await B.until("T.nb.store.writer && T.nb.store.ready && !T.nb.readOnly"); }
    const after = await tries(B), ok = await B.ev("T.saved()"), same = await B.ev("T.record().then((x) => JSON.stringify(x.cells.map((c) => [c.id, c.code])) === JSON.stringify(T.nb.snapshot().cells.map((c) => [c.id, c.code])))");
    check(Object.values(after).every(Boolean) && ok === true && same, "...and all of it works after, and is saved", [after, ok, same]);
  }
  // ---- and asked for by the page's buttons or an agent's tools (the component's own functions): refused, and why; what a
  // program notes of the notebook is there once this tab writes
  for (const other of [false, true]) {
    const two = { ws: "w" + ++n, id: "n" + n }, ASKS = { addCell: "('x')", applyEdits: "({ insert: [{ code: 'x', after: null }] }, { run: false })", replace: "({ mode: 'sage', cells: [] })", setMode: "('sage')", setType: "(T.nb.cells()[0], 'markdown')", setInput: "(T.nb.cells()[0], 'x')", setFigures: "('png')", clearOutputs: "()" };
    await B.start({ ...two, make: [["a", "one"], ["b", "two"]] }); if (other) { await A.start(two); await A.ev("T.run(), T.done"); }
    await B.ev("T.slow.load = 400, T.stage = null, T.run(), 1"); await B.until('T.stage === "load"');
    const r = await B.ev(`(async () => { const out = {}, doc = () => JSON.stringify(T.nb.snapshot()); ${Object.entries(ASKS).map(([f, a]) => `{ const was = doc(), told = T.refused.length; let e = null; try { await T.nb.${f}${a}; } catch (x) { e = x.message; } out.${f} = /^Sync is being turned on/.test(e ?? "") && T.refused.length === told + 1 && doc() === was; }`).join("")} T.nb.setMeta({ name: "FILE", pkgset: "mine", share_id: "s1" }); return out; })()`);
    await B.until("!!T.out"); if (other) { await A.ev('T.nb.setMeta({ pkgset: "theirs" }), 1'); await A.ev("T.saved()"); await B.until('T.nb.meta.pkgset === "theirs"'); await B.ev("T.focus(1, 0)"); await B.press("ArrowLeft"); await B.until("T.nb.store.writer && T.nb.store.ready && !T.nb.readOnly"); await sleep(700); }
    await B.ev("T.saved()"); const x = await B.ev("T.record()");
    check(Object.values(r).length === 8 && Object.values(r).every(Boolean), `asked for as the tab switches (${other ? "the other tab writes" : "it writes then"}): refused, and why`, r);
    check(x.name === "FILE" && x.share_id === "s1" && x.pkgset === "mine" && x.cells.map((c) => c.code).join() === "one,two", "...what a program noted is there, this tab's where both changed it, as in any merge", x);
  }
  // ---- runs, as the other tab comes to write: one begun before goes on, and its result is there and saved once this tab writes,
  // whether it ends before the other's is shown or after; one asked for meanwhile waits
  const TAKES = async (t) => { await t.ev("T.focus(0, 0)"); await t.press("ArrowLeft"); await t.until("T.nb.store.writer && T.nb.store.ready && !T.nb.readOnly"); await sleep(700); await t.ev("T.saved()"); };
  // (the page says that something is set aside, and the browser would ask before it is left: both, or neither)
  const ASIDE = `(() => { const e = new Event("beforeunload", { cancelable: true }), d = document.querySelector("#cells .setaside"); dispatchEvent(e); const says = !!d && !d.hidden && /^Another tab writes this notebook now/.test(d.textContent); return says === e.defaultPrevented ? says : "only one"; })()`;
  const note = (t) => t.ev('document.querySelector("#cells .heldrun")?.textContent ?? ""');
  for (const way of ["ends as the tab switches", "ends after", "asked for meanwhile, and the other tab writes", "asked for meanwhile, and this one writes", "asked for after the hold was let go of"]) {
    const two = { ws: "w" + ++n, id: "n" + n }, before = way.startsWith("ends"), alone = way.endsWith("this one writes");
    await B.start({ ...two, make: [["a", "one"], ["b", "two"]] }); if (!alone) { await A.start(two); await A.ev("T.run(), T.done"); } await B.ev("T.kernel()");
    const go = async () => { await B.ev('T.runAll(["a"])'); };
    if (before) { await go(); await B.until("T.runs.length === 1"); }
    await B.ev("T.slow.load = 600, T.stage = null, T.run(), 1"); await B.until('T.stage === "load"');
    if (way.endsWith("let go of")) await B.ev(`T.nb.lockEdits(false, ${J("Sync is being turned on: this notebook can be changed again in a moment.")})`);
    if (!before) { await go(); await sleep(50); }
    const begun = await B.ev("T.runs.length"), said = await note(B); let still = false, asked = null;
    if (way.startsWith("ends as") || way.endsWith("let go of")) await B.ev('T.ends("42"), 1');
    await B.until("!!T.out"); await sleep(100);
    if (way === "ends after") await B.ev('T.ends("42"), 1');
    const results = await B.ev(ASIDE), then = [await B.ev("T.runs.length"), await note(B)];
    if (alone) { await B.until("T.runs.length === 1"); await B.ev('T.ends("42"), 1'); await B.ev("T.saved()"); } else { await A.ev("T.focus(1, 3)"); await A.press("k"); await A.ev("T.saved()"); await sleep(700); still = await B.ev(ASIDE);
      // (every 2 ms from before this tab is used till its first save is done: the question stands; and no more after it)
      await B.ev(`(() => { window.ASKED = []; let n = T.said.length; const look = () => { const saved = T.said.slice(n).some((x) => /^saved/.test(x)), e = new Event("beforeunload", { cancelable: true }); if (saved) return; dispatchEvent(e); ASKED.push([T.nb.readOnly, e.defaultPrevented]); setTimeout(look, 2); }; look(); return 1; })()`);
      await TAKES(B); await B.ev("T.saved()"); await sleep(50);
      asked = await B.ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return [ASKED.some(([ro]) => ro), ASKED.some(([ro]) => !ro), ASKED.every(([, q]) => q), e.defaultPrevented, ASKED.filter(([ro]) => !ro).length].join(); })()`); }
    const r = await B.ev("T.outs()"), a = alone ? r : await A.until('/42/.test(JSON.stringify(T.nb.snapshot().cells[0].outputs ?? 0))', 2000) && (await A.ev("T.outs()"));
    if (way.endsWith("the other tab writes")) check(begun === 0 && /^Runs in a moment/.test(said) && then[0] === 0 && /^Not run/.test(then[1]), `a run ${way}: not begun, and its cell says so`, [begun, said, then]);
    else if (alone) check(begun === 0 && /^Runs in a moment/.test(said) && !then[1] && /42/.test(r.rec[0]) && /42/.test(r.shown[0]), `a run ${way}: begun then, its result saved`, [begun, said, then, r]);
    else check(results === true && still === true && /^true,true,true,false,/.test(asked) && (await B.ev(ASIDE)) === false && /42/.test(r.rec[0]) && /42/.test(r.shown[0]) && /42/.test(a?.shown?.[0]) && r.code.join() === "one,twok", `a run ${way}: said, and asked about before the page is left, until this tab has saved it: then its result is there, and in the other tab`, [results, still, asked, r, a]);
  }
  // ---- after the hold was let go of, the switch still not done, and the other tab writes then: a picture, a cell, a move and a
  // text are there once this tab writes
  {
    const two = { ws: "w" + ++n, id: "n" + n };
    await B.start({ ...two, make: "abcdef".split("").map((c) => [c, c + "0"]) }); await A.start(two); await A.ev("T.run(), T.done");
    await B.ev("T.slow.load = 2000, T.stage = null, T.run(), 1"); await B.until('T.stage === "load"'); await B.ev(`T.nb.lockEdits(false, "x")`);
    await B.ev(`(async () => { T.nb.setType(T.nb.cells()[4], "markdown"); const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob("${PNG}"), (c) => c.charCodeAt(0))], "p.png", { type: "image/png" })); T.nb.cells()[4].ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); await new Promise((ok) => setTimeout(ok, 60)); await T.nb.applyEdits({ insert: [{ id: "new", code: "mine", after: "a" }], remove: ["c"] }, { run: false }); return 1; })()`);
    await B.ev("T.focus(0, 2)"); await B.keys("xy"); await B.ev(`T.nb.cells().find((c) => c.id === "f").el.querySelector('[data-a="up"]').click(), 1`); const mine = await B.ev("T.nb.cells().map((c) => c.id + ':' + c.ta.value).join()"), early = await B.ev("!T.out");
    await B.until("!!T.out"); await sleep(700); const follows = await B.ev("T.nb.readOnly && T.nb.cells().map((c) => c.id).join()"), told = await B.ev(ASIDE); await A.ev("T.focus(3, 2)"); await A.press("k"); await A.ev("T.saved()"); await sleep(200);
    await TAKES(B); const r = await B.ev("T.record()"), want = mine.replace("d:d0", "d:d0k"), pic = r.cells.find((c) => c.id === "e");
    check(early && told === true && follows === "a,b,c,d,e,f" && r.cells.map((c) => c.id + ":" + c.code).join() === want && /^a:a0xy,new:mine,b:/.test(want), "changed after the hold was let go of, the other tab writing: all of it there once this tab writes, and what the other changed", [early, follows, want, r.cells]);
    check(/attachment:/.test(pic?.code) && Object.keys(pic.attachments ?? {}).length === 1 && await A.until(`Object.keys(T.nb.cells().find((c) => c.id === "e").attachments ?? {}).length === 1`), "...the picture too, in both tabs", [pic, await A.ev("T.nb.snapshot().cells.find((c) => c.id === 'e')")]);
    check((await B.ev("T.back")) === 1 && (await B.ev("T.nb.cells().length")) === 6, "...and nothing twice", await B.state());
    await B.ev("T.saved()"); await sleep(50);
    check((await B.ev("T.nb.leftOutstanding")) === 0 && (await B.ev(ASIDE)) === false, "...and once it is saved, no notebook is waited for", [await B.ev("T.nb.leftOutstanding"), await B.ev("T.said.slice(-4)")]);
  }
  // ---- both tabs changed and computed the same cell: both texts, and both results if they differ, one if they don't
  for (const [way, theirs] of [["differ", "41"], ["are the same", "42"]]) {
    const two = { ws: "w" + ++n, id: "n" + n };
    await B.start({ ...two, make: [["a", "one"], ["b", "two"]] }); await A.start(two); await A.ev("T.run(), T.done"); await B.ev("T.kernel()"); await A.ev("T.kernel()");
    await B.ev('T.runAll(["a"])'); await B.until("T.runs.length === 1"); await B.ev("T.slow.load = 2000, T.stage = null, T.run(), 1"); await B.until('T.stage === "load"'); await B.ev('T.ends("42"), 1');
    await B.ev('T.nb.lockEdits(false, "x"), T.focus(1, 0)'); await B.keys("mine "); await B.until("!!T.out");
    await A.ev('T.runAll(["a"])'); await A.until("T.runs.length === 1"); await A.ev(`T.ends("${theirs}"), T.focus(1, 3)`); await A.keys(" its"); await A.ev("T.saved()"); await sleep(300); await TAKES(B);
    const r = await B.ev("T.record()"), out = r.cells.filter((c) => c.code === "one").map((c) => (c.outputs ?? []).map((o) => [o.text].flat().join("")).join(""));
    check(r.cells.some((c) => c.code === "mine two its") && J(out) === J(theirs === "42" ? ["42"] : ["41", "42"]) && r.cells.length === (theirs === "42" ? 2 : 3), `both changed and computed the same cells, and the results ${way}: both texts there, ${theirs === "42" ? "the result once" : "and both results"}`, r.cells);
    check(await A.until(`T.nb.cells().length === ${theirs === "42" ? 2 : 3}`), "...so in the other tab too", await A.state());
  }
  // ---- a switch that fails, or hangs: the notebook can be changed again
  for (const [way, how] of [["the activation fails", 'T.w.activateJournal = () => Promise.reject(new Error("no")), T.w.journalBegun = async () => false'], ["what it waits for never comes", "T.w.activateJournal = () => new Promise(() => {})"]]) {
    await A.start({ ws: "w" + ++n, id: "n" + n, make: [["a", "ab"]] }); await A.ev(how + ", T.focus(0, 2), T.run(), 1"); const shut = await A.ev("T.nb.readOnly || !!T.out"), t0 = Date.now(), open = await A.until("!T.nb.readOnly", 15000), ms = Date.now() - t0;
    await A.keys("c"); await A.ev("T.saved()"); const r = await A.state(), late = await A.ev("T.late ?? 0"); check(shut && open && r.rec[0] === "abc" && late === (way.endsWith("fails") ? 0 : 1), `${way}: let go of, and typed in and saved as before`, [shut, open, ms, late, r]);
  }
  // ---- a cell runs in the tab that writes, and another waits, as the person looks at the other tab: that one takes nothing,
  // whenever they end; once nothing runs, it writes as soon as it is in front; and used (a key), it writes as ever
  const front = async (t) => { for (const x of [A, B]) await x.send("Emulation.setFocusEmulationEnabled", { enabled: false }); await t.send("Page.bringToFront"); await t.send("Emulation.setFocusEmulationEnabled", { enabled: true }); };
  const WRITES = "T.nb.store.writer && T.nb.store.ready && !T.nb.readOnly";
  const use = async (t) => { await t.ev("T.focus(1, 0)"); await t.press("ArrowLeft"); return t.until(WRITES); };
  for (const way of ["both end meanwhile", "one ends meanwhile, one once back", "both end once back", "used while they run"]) {
    const two = { ws: "w" + ++n, id: "n" + n };
    await front(A); await A.start({ ...two, make: [["a", "one"], ["b", "two"]] }); await A.ev("T.run(), T.done"); await B.start(two); await B.ev("T.run(), T.done"); await A.ev("T.kernel()");
    await use(A); await A.ev('T.runAll(["a", "b"])'); await A.until("T.runs.length === 2"); await sleep(300);
    await front(B); await sleep(700);
    { const a = await A.ev("T.outs()"), b = await B.ev("T.outs()"); check(a.writer && !a.ro && !b.writer && !(await B.ev('!!document.querySelector(".taking-over, .taking-over-note")')), `${way}: the other tab in front, and the one that runs still writes, nothing said`, [a, b]); }
    if (way.startsWith("used")) { check(await use(B) && await A.until("T.nb.readOnly"), `${way}: that one writes`, await B.ev("T.outs()")); await B.ev("T.focus(1, 0)"); await B.keys("X"); await B.ev("T.saved()"); await A.ev('T.ends("new1"), T.ends("new2")'); check(await A.until('T.nb.cells()[1].ta.value === "Xtwo"') && J((await B.ev("T.outs()")).code) === J(["one", "Xtwo"]), "...and what is typed there is saved, and shown in both", await A.ev("T.outs()")); continue; }
    if (!way.startsWith("both end once")) await A.ev('T.ends("new1")'); if (way.startsWith("both end mean")) await A.ev('T.ends("new2")');
    await sleep(700);
    if (way.startsWith("both end mean")) check(await B.until('T.nb.snapshot().cells[1].outputs?.length === 1'), `${way}: shown in the tab looked at`, await B.ev("T.outs()"));
    await front(A); await sleep(200); while (await A.ev("T.runs.length")) await A.ev(`T.ends(T.runs.length === 2 ? "new1" : "new2")`);
    await sleep(700); await A.ev("T.saved()"); const r = await A.ev("T.outs()"); check(r.writer && J(r.rec) === J(["new1", "new2"]) && J(r.shown) === J(r.rec), `${way}: back, both results shown and saved`, r);
    await front(B); check(await B.until(WRITES) && J((await B.ev("T.outs()")).shown) === J(r.rec), `${way}: nothing runs any more, and the other tab in front writes at once`, await B.ev("T.outs()"));
  }
  // ---- a Run asked for and still being planned, no cell marked as waiting yet: the same
  for (const way of ["one cell", "all cells"]) {
    const two = { ws: "w" + ++n, id: "n" + n, plans: true };
    await front(A); await A.start({ ...two, make: [["a", "1"], ["b", "2"]] }); await A.ev("T.run(), T.done"); await B.start(two); await B.ev("T.run(), T.done"); await A.ev("T.kernel()");
    await use(A); await sleep(300); await A.ev("T.planned = new Promise((ok) => (T.plan = ok)), 1"); await A.ev("T.focus(0, 1)"); await A.press("3"); await A.ev("T.saved()");
    await A.ev(way === "one cell" ? 'void T.nb.runCells(["a"])' : "void T.nb.runAll()"); await sleep(200);
    check(await A.ev('T.runs.length === 0 && T.nb.reactive.busy && !document.querySelector("#cells .cell.queued, #cells .cell.running")'), `${way}, still planned: asked for, and nothing sent or marked yet`, await A.ev("[T.runs.length, T.nb.reactive?.busy, [...document.querySelectorAll('#cells .cell')].map((c) => c.className)]"));
    await front(B); await sleep(700);
    { const a = await A.ev("T.outs()"), b = await B.ev("T.outs()"); check(a.writer && !a.ro && !b.writer, `${way}, still planned: the other tab in front, and the one that runs still writes`, [a, b]); }
    await A.ev("T.plan(), 1"); await A.until("T.runs.length"); await A.ev('T.ends("new1")'); if (way === "all cells") { await A.until("T.runs.length"); await A.ev('T.ends("new2")'); }
    await sleep(700); await A.ev("T.saved()"); const r = await A.ev("T.outs()"), want = way === "one cell" ? ["new1", ""] : ["new1", "new2"]; check(J(r.rec) === J(want) && J(r.shown) === J(want) && r.code[0] === "13", `${way}, still planned: then it runs, and its result is shown and saved`, r);
    check(await B.until(`${WRITES} || T.nb.snapshot().cells[0].outputs?.length === 1`) && J((await B.ev("T.outs()")).shown) === J(want), `${way}, still planned: and shown in the tab looked at`, await B.ev("T.outs()"));
  }
  // ---- nothing runs: the other tab shows that it takes over in the very step that it comes to the front, so that no key before
  // that goes unsaid; and a writer that only works out what its cells read (nothing was run) is waited for, with no click
  {
    const two = { ws: "w" + ++n, id: "n" + n, plans: true }, spy = `(() => { const l = (T.log = []), on = () => document.querySelector("#cells").classList.contains("taking-over"); T.opens = 0; T.nb.on("readonly", (ro) => { if (!ro) T.opens++; }); for (const t of ["focus", "visibilitychange"]) (t === "focus" ? window : document).addEventListener(t, () => { if (document.hasFocus() && document.visibilityState === "visible") l.push([t, on(), T.opens]); }); window.addEventListener("keydown", () => l.push(["key", on(), T.opens]), true); return 1; })()`;
    await front(A); await A.start({ ...two, make: [["a", "1"], ["b", "2"]] }); await A.ev("T.run(), T.done"); await B.start(two); await B.ev("T.run(), T.done"); await A.ev("T.kernel()"); await B.ev("T.kernel()"); await use(A); for (const x of [A, B]) await x.ev(spy);
    const bad = []; let turn = 0;
    for (const gap of [0, 10, 20, 40, 60, 0, 10, 20, 40, 60]) { const x = turn++ % 2 ? A : B; await x.ev("T.log.length = T.opens = 0, 1"); await front(x); if (gap) await sleep(gap); await x.press("k"); const wrote = await x.until(WRITES); await sleep(150); const l = await x.ev("T.log"); if (!wrote || !l.some(([t]) => t === "key") || l.some(([, on, opens]) => !on && !opens)) bad.push([gap, wrote, l]); }
    check(!bad.length, "in front, and a key 0 to 60 ms later: shown as changing tabs from the first step till it writes", bad);
    await use(A); await sleep(300); await A.ev("T.planned = new Promise((ok) => (T.plan = ok)), 1"); await A.ev("T.focus(0, 1)"); await A.press("3"); await A.ev("T.saved()"); await A.ev('void T.nb.reactive.plan(["b"], ["a"])'); await sleep(100);
    const busy = await A.ev("T.nb.underWay"); await front(B); await sleep(500); const kept = await A.ev("T.nb.store.writer"); await A.ev("T.plan(), 1");
    check(busy && kept && await B.until(WRITES, 3000), "the writer only works out what its cells read: waited for, then the tab in front writes", [busy, kept, await B.state()]);
  }
  // ---- a cell runs; the other tab looked at for a moment, and back; and then the run ends: the tab looked at last still writes
  {
    const two = { ws: "w" + ++n, id: "n" + n };
    await front(A); await A.start({ ...two, make: [["a", "one"], ["b", "two"]] }); await A.ev("T.run(), T.done"); await B.start(two); await B.ev("T.run(), T.done"); await A.ev("T.kernel()"); await use(A);
    const lost = []; for (const gap of [50, 200, 500]) { await A.ev('T.runAll(["a"])'); await A.until("T.runs.length === 1"); await front(B); await sleep(gap); await front(A); await A.ev(`T.ends("new${gap}")`); await sleep(1000); const r = await A.ev("T.outs()"); if (!r.writer || r.ro || r.rec[0] !== "new" + gap) { lost.push([gap, r]); await use(A); } }
    check(!lost.length, "looked at for a moment, and back: that one still writes", lost);
  }
  // ---- a run ended just now, its result not saved yet, as the person looks at the other tab: saved before that one writes
  {
    const two = { ws: "w" + ++n, id: "n" + n };
    await front(A); await A.start({ ...two, make: [["a", "one"]] }); await A.ev("T.run(), T.done"); await B.start(two); await B.ev("T.run(), T.done"); await A.ev("T.kernel()");
    await A.ev("T.focus(0, 0)"); await A.press("ArrowLeft"); await A.until(WRITES); await A.ev('T.runAll(["a"])'); await A.until("T.runs.length === 1"); await sleep(300); await A.ev("T.saved()");
    for (const x of [A, B]) await x.send("Emulation.setFocusEmulationEnabled", { enabled: x === B });
    const unsaved = await A.ev('T.ends("new1"), T.outs()'); await front(B);
    check(!unsaved.rec[0] && await B.until(WRITES) && J((await B.ev("T.outs()")).rec) === J(["new1"]) && await B.until('T.nb.snapshot().cells[0].outputs?.length === 1'), "a run ended just before: its result saved first, then the other tab writes", [unsaved, await B.ev("T.outs()")]);
  }
  for (const t of [A, B]) await t.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  check(!errors.length, "no page error", errors);
} catch (e) { fails.push("it threw: " + (e?.stack ?? e)); }
finally {
  for (const s of sockets) try { s.close(); } catch {}
  server?.stop(true);
  if (chrome) { const gone = new Promise((r) => chrome.once("exit", r)); try { process.kill(-chrome.pid, "SIGKILL"); } catch {} await Promise.race([gone, sleep(3000)]); }
  for (const d of [site, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ${fails.join("\n  ")}` : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
