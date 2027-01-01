// ci: web-runner order=488 runner=bun chrome
// Typing while the notebook page turns notebooks' sync on (web/workspace/doc-sync-switch.ts enableDocSync, web/page/
// session.ts reopenJournaled, notebook.js moveTo): in headless Chromium with real keys (CDP Input), the notebook
// component, the workspace and both kinds of stores the real ones, each stage made slow in turn.  The notebook is typed in
// before, during and after: every letter once, in order, in its cell, shown and saved; the cursor where it was; what runs
// goes on.  Two tabs: one writes, and what the other's cells had taken is put back as that one writes.  The built page: web/workspace/test-sync-first-visit.mjs.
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (q) => document.querySelector(q);
window.start = async ({ ws, id, make }) => {
  const w = await W.Workspace.open(ws), hdb = await W.openHistoryDb(), KIT = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const slow = {}, T = (window.T = { slow, bars: [], said: [], outs: [] });
  const slowly = (o, k, name) => { const f = o[k].bind(o); o[k] = async (...a) => { T.stage = name; await wait(slow[name] ?? 0); const r = await f(...a); await wait(slow[name] ?? 0); return r; }; return o; };
  const plainOf = (i) => slowly(new W.IdbStore(w.main, i), "save", "save");
  if (make) await new W.IdbStore(w.main, id).save({ id, name: id, mode: "python", cells: make.map(([i, code]) => ({ id: i, code })) });
  const nb = createNotebook($("#cells"), { mode: "python" });
  T.took = ""; document.addEventListener("input", (e) => { if (e.isTrusted && e.data) T.took += e.data; }, true); // (what the cells took)
  nb.on("saved", (t) => T.said.push(String(t?.saved ?? t)));
  let docSwitch = null, current = { id, kind: "browser" }, docSyncNeedsReload = false;
  // (what isn't saved as the store is changed: as index.html has it)
  let typedCells = null;
  // (\`T.full\`: no room in the tab's storage, or in both, as it is overtaken)
  nb.on("overtaken", () => { T.over = true; const set = Storage.prototype.setItem; if (T.full) Storage.prototype.setItem = function (...a) { if (T.full === "both" || this === (T.full === "tab" ? sessionStorage : localStorage)) throw new DOMException("full", "QuotaExceededError"); return set.apply(this, a); }; try { typedCells?.wait(); } finally { Storage.prototype.setItem = set; } typedCells = null; });
  nb.on("attached", (s, moved) => { if (moved && typedCells) return void (typedCells.at.store = s); const was = typedCells, i = s?.id, at = { store: s }; typedCells = i && i === current.id ? Object.assign(keepCells(nb, { ref: i, name: () => i, shown: () => nb.store === at.store && current.id === i, back: () => { T.back = (T.back ?? 0) + 1; }, ask: () => {} }), { at }) : null; was?.end(was.ref !== typedCells?.ref); });
  const handover = writerHandover({ view: $("#cells"), quiesce: () => nb.saved(), hold: () => nb.setReadOnly(true), follow: () => showWriter(nb.store, current.id),
    readOnly: () => nb.readOnly, onReadOnly: (f) => nb.on("readonly", f), taking: takingMark($("#cells")) });
  const showWriter = (store, i) => {
    handover.bind(store?.journaled ? store : null);
    const c = N.pageControls(store);
    nb.setReadOnly(c.readOnly || docSyncNeedsReload);
    if (c.readOnly && store.onTakeover) store.onTakeover(() => session.takeOver(store, i));
  };
  const p = { nb, ws: w, replaying: false, replayEnded: null, trashTest: {}, statusEl: {}, journal: {}, nbHistory: null, historyQueue: [], kernels: new Map(), ttEl: { hidden: true }, ttRefresh() {}, historyDbReady: Promise.resolve(hdb), ttUnavailable: "",
    loadHistory: async () => H, IdbPatchStore: W.IdbPatchStore, journalPage: { pageControls: N.pageControls, switchJournal: N.switchJournal, TAKEOVER: N.TAKEOVER, TAKEOVER_FAILED: N.TAKEOVER_FAILED }, writerBar: {}, writerBarHeight() {},
    get current() { return current; }, get docSwitch() { return docSwitch; }, set docSwitch(v) { docSwitch = v; }, get docSyncNeedsReload() { return docSyncNeedsReload; }, get handover() { return handover; },
    navLease: async () => () => {}, navIntent: () => null, anchorOf: () => null, restoreAnchor() {}, showWriter,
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
    kept: () => [localStorage, sessionStorage].reduce((n, l) => n + Object.keys(l).filter((k) => /"as":"notebook"/.test(l.getItem(k))).length, 0),
    saved: () => nb.saved().then(() => true, (e) => String(e)), nb, w,
    run: () => { T.out = null; T.done = enableDocSync({ loadHistory: async () => ({ DOC_SYNC: N.DOC_SYNC }), makeDocs: () => ({ kick() {} }), makeChannel: () => null, register: W.registerJournalWriter,
      setReadOnly: (ro) => nb.setReadOnly(ro), own: session.ownNotebook, readOnlyNow: session.shownReadOnly, flush: () => nb.flush(), saved: () => nb.saved(), activate: () => w.activateJournal(), begun: () => w.journalBegun(),
      reopen: session.reopenJournaled, setDocs() {}, needReload: () => { docSyncNeedsReload = true; nb.setReadOnly(true); }, warn: (...a) => T.outs.push(a.map(String).join(" ")) }).then((o) => (T.out = o)); },
  });
  return true;
};
window.ready = true;`);
try {
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(b.logs.map(String).join("\n").slice(0, 800));
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (q) => (new URL(q.url).pathname === "/all.js" ? new Response(Bun.file(join(site, "all.js")), { headers: { "content-type": "text/javascript" } }) : new Response('<!doctype html><body><div id="cells"></div><script type="module" src="/all.js"></script>', { headers: { "content-type": "text/html" } })) });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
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
    /** Letters, one every 25 ms, until `e` holds and a few more; what was typed. */
    const typing = async (e) => { let t = "", more = 6; for (let i = 0; i < 120 && more; i++) { const c = "qwertyuiopasdfghjklzxcvbnm"[i % 26]; await press(c); t += c; await sleep(25); if (more < 6 || (await ev(e))) more--; } return t; };
    return { send, ev, until, press, keys, start, typing, state: () => ev("T.state()") };
  };
  let n = 0;
  const A = await tab();

  // ---- the first switch-on, typed in all the while, each stage slow in turn
  for (const stage of ["none", "save", "activate", "load"]) {
    await A.start({ ws: "w" + ++n, id: "n" + n, make: [["a", "ab"], ["b", "two"]] });
    await A.ev(`T.slow[${J(stage)}] = 250, T.mark(), T.focus(0, 1)`); await A.keys("12"); await A.ev("T.run(), 1");
    const typed = await A.typing("!!T.out"), want = "a12" + typed + "b", ok = await A.ev("T.saved()"), r = await A.state();
    check((await A.ev("T.out")) === "on" && r.journaled && r.writer && r.synced, `first switch-on (${stage} slow): on, through the journal, its history started`, [await A.ev("[T.out, T.outs]"), r]);
    check(r.shown[0] === want && r.shown[1] === "two", `...every letter typed meanwhile, once and in order`, [typed.length, r]);
    check(ok === true && r.rec?.[0] === want, "...and saved", [ok, r]);
    check(J(r.at) === J([0, 3 + typed.length, 3 + typed.length]) && !r.ro && (await A.ev("T.same()")) && r.back === 0 && r.shown.length === 2, "...the cursor and the cells where they were, nothing to enter again", r);
    await A.ev("T.nb.undo?.(), 1");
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
  await A.ev("T.slow.activate = 250, T.focus(0, 2)"); await A.ev("T.run(), 1"); await A.keys("cd"); await A.ev("T.saved()"); await A.ev(`T.open("o" + ${n})`); await A.ev("T.focus(0, 5)"); await A.keys("ef"); await A.until("!!T.out"); await A.keys("gh"); await A.ev("T.saved()");
  { const r = await A.state(), first = await A.ev(`T.open("n" + ${n}).then(() => T.state())`); check(r.shown[0] === "otherefgh" && r.rec[0] === "otherefgh" && first.shown[0] === "abcd" && first.rec[0] === "abcd", "another notebook opened while sync is switched on: both with what was typed in them", [await A.ev("[T.out, T.outs]"), r, first]); }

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
    // (AWAY: nothing more typed once the record is read, so that it follows and doesn't ask for the lock)
    const some = async () => { await B.ev("T.slow.load = 600, 1"); await B.until('T.stage === "load"'); await B.keys("qwe"); await B.until("!!T.out"); return "qwe"; };
    const [x, y] = await Promise.all([later ? "" : A.typing("!!T.out"), away ? some() : B.typing("!!T.out")]);
    await sleep(1000); for (const t of [A, B]) await t.ev("Promise.race([T.saved(), new Promise((r) => setTimeout(r, 2000))])");
    check((await A.ev("T.out")) === "on" && (await B.ev("T.out")) === "on", `two tabs, ${way}: both on`, [await A.ev("T.outs"), await B.ev("T.outs")]);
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
    check(took.join("").length > (away ? 3 : later ? 2 : 10) && count(all, "one:") === 1 && count(all, "two:") === 1, "...none of it twice over", [took, r.rec]);
  }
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
