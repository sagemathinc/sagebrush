// ci: web-runner order=410 runner=bun chrome
// An attach overtaken by a later one (sagebrush#6278), in headless Chromium through the real notebook component
// (createNotebook): a slow read (the CoCalc entry's project file read again on reconnect) that comes back after another
// notebook was attached (File → New) or after a detach is never shown: the attach rejects (navWon), the later notebook
// stays shown and keeps its store; a journal's store so overtaken is let go (its writer lock), unless it is the store
// attached again. An attach not overtaken shows its document as before. A notebook opened again while its own save is
// still under way shows what that save holds, never the version before it (#11582).
//   CHROME=google-chrome bun web/notebook/test-attach-superseded.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-attach-site-")), profile = mkdtempSync(join(tmpdir(), "sb-attach-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
// (the page: stores whose read is released by the test, attached to one notebook in an overtaking order)
const PAGE = `import { createNotebook, MemoryStore, IdbStore, openDb } from "./all.js";
const store = (name, code) => { let release; const s = { name, gate: new Promise((r) => (release = r)), letRead: () => release(),
  async load() { await s.gate; return { name, mode: "python", cells: [{ id: name, code }] }; }, async save() {} }; return s; };
const settle = () => new Promise((r) => setTimeout(r, 20));
window.run = async () => {
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: null });
  const codes = () => nb.cells().map((c) => c.ta.value);
  // (1) the project file's read still out; another notebook attached and shown meanwhile; then the read comes back
  const lab = store("lab", "Project cell"), untitled = store("untitled", "");
  const late = nb.attach(lab).then(() => "attached", (e) => (e?.navWon ? "navWon" : "error: " + e?.message));
  await settle();
  nb.detach(); untitled.letRead(); await nb.attach(untitled);
  const before = codes();
  lab.letRead();
  const lateResult = await late; await settle();
  const r1 = { before, after: codes(), late: lateResult, store: nb.store?.name ?? null, name: nb.meta?.name ?? null };
  // (2) a detach while a read is out: nothing shown when it comes back
  const slow = store("slow", "slow cell");
  const p2 = nb.attach(slow).then(() => "attached", (e) => (e?.navWon ? "navWon" : "error: " + e?.message));
  await settle(); nb.detach(); slow.letRead();
  const r2 = { late: await p2, after: codes(), store: nb.store?.name ?? null };
  // (3) an attach not overtaken: shown, its store kept
  const ok = store("ok", "x = 1"); ok.letRead();
  await nb.attach(ok);
  const r3 = { after: codes(), store: nb.store?.name ?? null };
  // (4) two File → New's at once, their stores a journal's: the first, overtaken, is let go (its writer lock), the
  //  second kept (review round 2)
  const journal = (name) => Object.assign(store(name, ""), { journaled: true, releases: 0, release() { this.releases++; return Promise.resolve(); } });
  const first = journal("first"), second = journal("second");
  const p4 = nb.attach(first).then(() => "attached", (e) => (e?.navWon ? "navWon" : "error: " + e?.message));
  await settle(); nb.detach(); second.letRead(); first.letRead();
  await nb.attach(second);
  const r4 = { late: await p4, first: first.releases, second: second.releases, store: nb.store?.name ?? null };
  // (5) the same journal's store attached again while its first attach is out (a takeover's reload): not let go
  const same = journal("same");
  const p5 = nb.attach(same).then(() => "attached", (e) => (e?.navWon ? "navWon" : "error: " + e?.message));
  await settle(); nb.detach(); const again = nb.attach(same); same.letRead();
  const r5 = { late: await p5, again: await again.then(() => "attached"), releases: same.releases, store: nb.store?.name ?? null };
  // (6) left and opened again while its save is under way (#11582): shown once the save has landed, as saved; what is
  //  typed next is saved over that; another notebook, or a store that shows what is queued itself, never waits for it
  const held = (code, more = {}) => { const s = Object.assign(new MemoryStore({ name: code, mode: "python", cells: [{ id: "c", code }] }), more), save = s.save.bind(s); let open;
    const gate = new Promise((r) => (open = r)); s.saves = 0; s.save = async (d) => { s.saves++; await gate; return save(d); }; return Object.assign(s, { letSave: open }); };
  const code = (s) => s.doc.cells[0].code;
  const reopen = async (first, again = first) => {
    const other = new MemoryStore({ mode: "python", cells: [{ id: "o", code: "other" }] });
    await nb.attach(first); nb.setInput(nb.cells()[0], "7 pages"); nb.flush(); nb.setInput(nb.cells()[0], "8 pages"); nb.flush();
    const left = await Promise.race([nb.attach(other).then(() => codes()[0]), new Promise((r) => setTimeout(() => r("waited"), 500))]);
    let shown = null; const p = nb.attach(again).then(() => (shown = codes()[0]));
    await settle(); await settle(); const early = shown;
    first.letSave(); await p; const opened = shown, stored = code(first);
    nb.setInput(nb.cells()[0], codes()[0] + "!"); nb.flush(); await nb.saved();
    return { left, early, opened, stored, end: code(first), saves: first.saves };
  };
  const plain = await reopen(held("2 pages"));
  // (the page makes a new store for the same notebook each time it opens it)
  const one = held("2 pages", { id: "nb1" }), two = { id: "nb1", load: () => one.load(), save: (d) => one.save(d) };
  const byId = await reopen(one, two);
  const cloud = held("2 pages", { noteQueued() {} });
  await nb.attach(cloud); nb.setInput(nb.cells()[0], "7 pages"); nb.flush();
  await nb.attach(new MemoryStore({ mode: "python", cells: [] }));
  const quick = await Promise.race([nb.attach(cloud).then(() => "opened"), new Promise((r) => setTimeout(() => r("waited"), 1000))]);
  // (…nor does a browser notebook wait for that one's save, still out: its own save lands and it opens again as saved)
  const local = new MemoryStore({ name: "local", mode: "python", cells: [{ id: "c", code: "2 pages" }] });
  await nb.attach(local); nb.setInput(nb.cells()[0], "7 pages"); nb.flush();
  await nb.attach(new MemoryStore({ mode: "python", cells: [] }));
  const beside = await Promise.race([nb.attach(local).then(() => codes()[0]), new Promise((r) => setTimeout(() => r("waited"), 1000))]);
  cloud.letSave();
  // (…nor does one in this browser wait for its own edit's save: another tab may hold the lock that save needs for long.
  //  The save is told to the notebook shown when it lands)
  const subs = new Set(), kept = { doc: { name: "kept", mode: "python", cells: [{ id: "c", code: "2 pages" }] }, rev: 1 };
  let land; const lock = new Promise((r) => (land = r));
  const idb = () => ({ id: "kept", appliesSaves: true, load: async () => ({ ...kept.doc, rev: kept.rev }), subscribe(f) { subs.add(f); return () => subs.delete(f); },
    async save(d) { await lock; if (d.baseRev !== kept.rev) return { conflict: { ...kept.doc, rev: kept.rev } }; const { baseRev: _b, ...doc } = d; kept.doc = doc; kept.rev++; for (const f of [...subs]) f({ ...doc, rev: kept.rev }); return { saved: "saved", rev: kept.rev }; } });
  await nb.attach(idb()); nb.setInput(nb.cells()[0], "7 pages"); nb.flush();
  await nb.attach(new MemoryStore({ mode: "python", cells: [] }));
  const locked = [await Promise.race([nb.attach(idb()).then(() => "opened"), new Promise((r) => setTimeout(() => r("waited"), 1000))])];
  land(); await settle(); await settle(); locked.push(codes()[0]);
  nb.setInput(nb.cells()[0], "8 pages"); nb.flush(); await nb.saved(); locked.push(kept.doc.cells[0].code);
  // (…and shows what that save holds at once, not the older text of the record, so what is typed before it lands is
  //  typed into it, #23356: \`n\` edits, each saved, all behind the lock; then left, opened again and typed into.
  //  \`elsewhere\`: another tab writes the record first; \`during\`: the saves land while the record is read)
  const back = async (n, { type = true, elsewhere = false, during = false } = {}) => {
    const subs = new Set(), rec = { doc: { name: "b", mode: "python", cells: [{ id: "c", code: "1 page" }, { id: "d", code: "beside" }] }, rev: 1 };
    let land, reading = null; const lock = new Promise((r) => (land = r)), kept = [];
    const write = (d) => { const { baseRev: _b, ...doc } = structuredClone(d); rec.doc = doc; rec.rev++; for (const f of [...subs]) f(structuredClone({ ...doc, rev: rec.rev })); };
    const store = () => ({ id: "back", appliesSaves: true, subscribe(f) { subs.add(f); return () => subs.delete(f); },
      async load() { const d = structuredClone({ ...rec.doc, rev: rec.rev }); if (reading) await reading(); return d; },
      async save(d, o) { await lock; if (d.baseRev !== rec.rev) return { conflict: structuredClone({ ...rec.doc, rev: rec.rev }) }; o?.committed?.(rec.rev + 1); write(d); return { saved: "saved", rev: rec.rev }; } });
    const was = nb.onDetachedConflict(async (doc) => { kept.push(doc.cells.map((c) => c.code)); });
    await nb.attach(store());
    for (let i = 0; i < n; i++) { nb.setInput(nb.cells()[0], i + 2 + " pages"); nb.flush(); }
    await nb.attach(new MemoryStore({ mode: "python", cells: [] }));
    if (elsewhere) write({ ...rec.doc, cells: [rec.doc.cells[0], { id: "d", code: "theirs" }] });
    if (during) reading = async () => { reading = null; land(); await settle(); await settle(); };
    await nb.attach(store());
    const opened = codes();
    if (type) nb.setInput(nb.cells()[0], "typed");
    land(); await settle(); await settle();
    const landed = codes();
    nb.flush(); await nb.saved();
    nb.onDetachedConflict(was);
    return { opened, landed, end: codes(), stored: rec.doc.cells.map((c) => c.code), kept };
  };
  const typed = { one: await back(1), three: await back(3), read: await back(2, { type: false }), during: await back(2, { during: true }), elsewhere: await back(1, { elsewhere: true }) };
  // (the page lets go the notebook shown first: nothing can be typed into it while the wait lasts, and the next one is
  //  editable; one overtaken meanwhile is never read)
  const slowSave = held("2 pages"); let reads = 0; const load = slowSave.load.bind(slowSave); slowSave.load = () => { reads++; return load(); };
  await nb.attach(slowSave); nb.setInput(nb.cells()[0], "7 pages"); nb.flush(); nb.detach();
  const waiting = nb.attach(slowSave).then(() => "attached", (e) => (e?.navWon ? "navWon" : String(e)));
  await settle();
  const during = nb.cells()[0].ta.readOnly;
  nb.detach();
  await nb.attach(new MemoryStore({ mode: "python", cells: [{ id: "m", code: "" }] }));
  const another = nb.cells()[0].ta.readOnly;
  nb.detach();
  const next = nb.attach(slowSave).then(() => "attached", (e) => String(e));
  await settle(); slowSave.letSave();
  const hold = { during, another, first: await waiting, second: await next, reads, after: nb.cells()[0].ta.readOnly, code: codes()[0] };
  // (the notebook shown attached again during its own save: held, and what still changes it meanwhile is saved, and
  //  waited for, before the read)
  const self = held("zero"); let selfOpen = false;
  await nb.attach(self); nb.setInput(nb.cells()[0], "first"); nb.flush();
  const selfAgain = nb.attach(self).then(() => (selfOpen = true)); await settle();
  const selfHeld = nb.cells()[0].ta.readOnly;
  nb.setInput(nb.cells()[0], "second"); nb.flush(); await settle();
  const selfEarly = selfOpen; self.letSave(); await selfAgain;
  const selfShown = codes()[0]; nb.setInput(nb.cells()[0], selfShown + "!"); nb.flush(); await nb.saved();
  const itself = { selfHeld, selfEarly, selfShown, end: code(self), after: nb.cells()[0].ta.readOnly };
  // (Save As over a file whose older saves are still under way: the replacement lands after them, and is what opens)
  const over = held("zero", { saveKey: "file:/a" });
  await nb.attach(over); nb.setInput(nb.cells()[0], "old"); nb.flush(); nb.setInput(nb.cells()[0], "older"); nb.flush();
  await nb.attach(new MemoryStore({ mode: "python", cells: [{ id: "c", code: "newer" }] })); nb.detach();
  const file2 = { saveKey: "file:/a", load: () => over.load(), save: (d) => over.save(d) };
  const put = nb.replaceStored(file2, () => file2.save(nb.snapshot())).then(() => nb.attach(file2));
  await settle(); over.letSave(); await put;
  const overShown = codes()[0]; nb.setInput(nb.cells()[0], overShown + "!"); nb.flush(); await nb.saved();
  // (one that fails says so, and holds up nothing after it)
  const failed = await nb.replaceStored(file2, async () => { throw new Error("disk full"); }).then(() => "saved", (e) => e.message);
  await nb.attach(file2);
  const saveAs = { overShown, end: code(over), failed, then: codes()[0] };
  const r6 = { plain, byId, quick, beside, locked, typed, hold, itself, saveAs };
  nb.destroy(); root.remove();
  return { r1, r2, r3, r4, r5, r6 };
};
// (7) the same in the browser's own storage (IdbStore), each save of this page held until let go; \`other\` is another
//  writer of the notebook. Every case starts with the cells 0 and x, saves 1 and 2 in the first, and leaves.
const refs = [];
let db, cases = 0;
async function reopened(steps, { edits = ["1", "2"], fail = null } = {}) {
  const root = document.body.appendChild(document.createElement("div")), nb = createNotebook(root, { kernel: null });
  const id = "again" + ++cases, copies = [], gates = []; let open = false, sends = 0;
  class Held extends IdbStore {
    async save(d, o) {
      refs.push(new WeakRef(d.cells));
      if (!open) await new Promise((ok) => gates.push(ok));
      const e = fail?.(d, ++sends);
      if (e) { if (typeof e === "string") return e; throw e; }
      return super.save(d, o);
    }
  }
  nb.onDetachedConflict(async (doc) => { copies.push(doc.cells.map((c) => c.code).join()); });
  const other = new IdbStore(db, id);
  await other.save({ id, name: "again", mode: "python", cells: ["0", "x"].map((code, i) => ({ id: "cd"[i], code, outputs: [], n: null })) });
  const t = {
    nb, copies, shown: () => nb.cells().map((c) => c.ta.value), stored: async () => (await other.loadRecord()).cells.map((c) => c.code), record: () => other.loadRecord(),
    // (the next save held, let go once it is there: it may wait for the one before it, still being written, or for its
    //  timer; false if none comes)
    async one() { if (!gates.length) await until(() => gates.length); const go = gates.shift(); go?.(); return !!go; },
    held: () => gates.length,
    type(i, text) { nb.setInput(nb.cells()[i], text); }, flush: () => nb.flush(),
    leave: () => nb.attach(new MemoryStore({ mode: "python", cells: [] })), open: () => nb.attach(new Held(db, id)),
    async release() { open = true; for (const g of gates.splice(0)) g(); await nb.saved().catch(() => {}); await nb.saved(); await settle(); },
    async write(f) { const { rev, ...d } = await other.loadRecord(); await other.save({ ...f(d), baseRev: rev }); await settle(); },
  };
  await t.open();
  for (const e of edits) { t.type(0, e); t.flush(); }
  await t.leave();
  const extra = await steps(t);
  await nb.saved().catch(() => {});
  const out = { shown: t.shown(), stored: await t.stored(), copies, ...extra };
  nb.destroy(); root.remove();
  return out;
}
// (true once \`f\` is, however slow the machine; false after \`ms\`)
async function until(f, ms = 10000) {
  for (const end = performance.now() + ms; !(await f()); await settle()) if (performance.now() > end) return false;
  return true;
}
const second = (code) => (d) => ({ ...d, cells: [d.cells[0], { ...d.cells[1], code }] });
const first = (code) => (d) => ({ ...d, cells: [{ ...d.cells[0], code }, d.cells[1]] });
window.again = async () => {
  db = await openDb();
  const r = {};
  r.beside = await reopened(async (t) => { await t.open(); t.type(0, "3"); await t.write(second("y")); await t.release(); });
  r.untyped = await reopened(async (t) => { await t.open(); await t.write(second("y")); await t.release(); });
  r.renamed = await reopened(async (t) => { await t.open(); t.type(0, "3"); await t.write((d) => ({ ...d, name: "renamed" })); await t.release(); return { name: (await t.record()).name }; });
  r.later = await reopened(async (t) => {
    await t.open(); await t.release(); await t.write((d) => ({ ...first("1")(d), reproducible: false }));
    const then = t.shown(); t.type(1, "y"); t.flush(); await t.nb.saved();
    return { then, reproducible: (await t.record()).reproducible };
  });
  r.same = await reopened(async (t) => { await t.write(first("1")); await t.open(); await t.release(); });
  r.twice = await reopened(async (t) => { await t.open(); t.type(0, "3"); t.flush(); await t.leave(); await t.open(); const opened = t.shown(); await t.release(); return { opened }; }, { edits: ["1"] });
  r.leftAgain = await reopened(async (t) => { await t.open(); t.type(0, "3"); t.flush(); await t.leave(); await t.release(); await t.open(); }, { edits: ["1"] });
  const once = (code, e) => { let n = 0; return (d) => d.cells[0].code === code && !n++ ? e : null; };
  const busyOnce = () => { let n = 0; return (d) => d.cells[0].code === "2" && !n++ ? Object.assign(new Error("busy"), { busy: true }) : null; };
  r.busy = await reopened(async (t) => { await t.open(); await t.release(); }, { fail: busyOnce() });
  r.busyTyped = await reopened(async (t) => { await t.open(); t.type(0, "3"); await t.release(); }, { fail: busyOnce() });
  r.busyFirst = await reopened(async (t) => { await t.open(); t.type(0, "3"); t.flush(); await t.leave(); await t.open(); await t.release(); }, { edits: ["2"], fail: busyOnce() });
  let n = 0;
  r.older = await reopened(async (t) => { t.one(); await settle(); await t.release(); await t.open(); }, { fail: () => !n++ && "not saved: full" });
  const waiting = async (t) => { await t.open(); t.type(0, "3"); t.flush(); t.one(); await settle(); const all = t.nb.saved().catch(() => {}); await settle(); await t.leave(); await t.open(); const opened = t.shown(); await all.constructor.race([all, settle()]); await t.release(); return { opened }; };
  r.retry = await reopened(waiting, { edits: ["1"], fail: once("1", Object.assign(new Error("busy"), { busy: true })) });
  r.retryRefused = await reopened(waiting, { edits: ["1"], fail: once("1", "not saved: full") });
  const sent = [];
  r.onceOnly = await reopened(async (t) => { await t.open(); t.type(0, "3"); t.flush(); t.one(); await settle(); await t.release(); return { sent }; },
    { edits: ["1"], fail: (d, n) => { sent.push(d.cells[0].code); return n === 1 ? Object.assign(new Error("busy"), { busy: true }) : null; } });
  r.undone = await reopened(async (t) => { await t.open(); t.type(0, "3"); t.flush(); t.type(0, "0"); await t.write(second("y")); await t.leave(); await t.release(); await t.open(); }, { edits: ["1"] });
  r.undoneShown = await reopened(async (t) => { await t.open(); t.type(0, "3"); t.flush(); t.type(0, "0"); await t.write(second("y")); await t.leave(); await t.open(); const opened = t.shown(); await t.release(); return { opened }; }, { edits: ["1"] });
  r.undoneFailed = await reopened(async (t) => { await t.open(); await t.release(); t.type(0, "3"); t.flush(); await settle(); t.type(0, "2"); await t.write(second("y")); await t.leave(); await t.nb.saved(); await t.open(); }, { fail: once("3", "not saved: full") });
  r.reopenFailed = await reopened(async (t) => { await t.one(); await t.one(); await settle(); await t.open(); const opened = t.shown(); t.type(0, "1"); await t.release(); return { opened }; }, { fail: once("2", "not saved: full") });
  r.reopenRetried = await reopened(async (t) => {
    await t.one(); await t.one(); await settle(); await t.open();
    // (what is stored before release(), whose saved() would send it again too)
    if (await t.one()) await until(async () => (await t.stored())[0] === "2");
    const landed = await t.stored(); await t.release(); return { landed };
  }, { fail: once("2", "not saved: full") });
  // (the other order: opened again first, then refused; \`asks\`: how many notebooks left the page asks about before it
  //  closes, once refused, while it is sent again, and once stored)
  const refusedAfter = (more = async () => {}) => async (t) => {
    const asks = [], ask = () => asks.push(t.nb.leftOutstanding);
    await t.open(); const extra = await more(t);
    await t.one(); await t.one(); await until(() => t.nb.unsaved.length);
    const says = [...t.nb.unsaved]; ask();
    const again = await until(() => t.held(), 4000); ask();
    if (again) { await t.one(); await until(async () => (await t.stored())[0] === "2" && !t.nb.leftOutstanding); }
    const landed = await t.stored(); ask();
    // (sent once: nothing more after the time a save waits)
    await new Promise((ok) => setTimeout(ok, 700));
    const then = t.held(), so = extra?.(); await t.release();
    return { says, asks, landed, then, ...so };
  };
  r.refusedAfter = await reopened(refusedAfter(), { fail: once("2", "not saved: full") });
  r.refusedTwice = await reopened(refusedAfter(async (t) => { await t.leave(); await t.open(); }), { fail: once("2", "not saved: full") });
  // (…and while the other cell runs, for as long as it takes: \`running\`, still so when all of that is over)
  r.refusedRunning = await reopened(refusedAfter(async (t) => {
    let sink = null;
    const cell = t.nb.cells()[1], running = () => !!sink && cell.el.classList.contains("running");
    t.nb.setKernel({ on() {}, execute(_code, o, s) { if (!o.cell) return s.done(0, {}); s.start(); sink = s; } }, { stale: false });
    void t.nb.runCells([cell.id]);
    const began = await until(running);
    return () => { const still = running(); sink?.done(0, {}); return { running: [began, still] }; };
  }), { fail: once("2", "not saved: full") });
  let refuse = true;
  r.refused = await reopened(async (t) => { await t.open(); const said = await t.release().then(() => "saved", (e) => e.message); refuse = false; return { said }; }, { fail: () => refuse && "not saved: full" });
  refs.length = 0;
  let held;
  await reopened(async (t) => {
    await t.open(); await t.release(); held = refs.slice();
    for (const x of ["7", "8"]) { t.type(0, x); t.flush(); await t.nb.saved(); }
    window.t = t; await window.collect();
    r.kept = [held.length, held.filter((x) => x.deref()).length];
    window.t = null;
  }, { edits: ["1", "2", "3", "4", "5", "6"] });
  return r;
};
// A browser without field-sizing. Shortening the editors for measurement can
// make the scrollbar disappear, giving each line a little more room.
window.wrapped = async (css) => {
  const style = document.head.appendChild(document.createElement("style"));
  style.textContent = css + ".sbnb .ed textarea { field-sizing: fixed }";
  const root = document.body.appendChild(document.createElement("div"));
  root.style.cssText = "width:500px;height:500px;overflow:auto";
  const supports = CSS.supports;
  CSS.supports = (p, v) => p === "field-sizing" ? false : supports.call(CSS, p, v);
  const nb = createNotebook(root, {});
  CSS.supports = supports;
  const code = Array(5).fill("x".repeat(47)).join("\\n");
  const cells = Array.from({ length: 5 }, (_, i) => ({ id: "wrap" + i, type: "code", code }));
  await nb.attach({ load: async () => ({ name: "wrapped", mode: "python", cells }) });
  const heights = [];
  for (const width of [500, 550, 500]) {
    root.style.width = width + "px";
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    heights.push(nb.cells().map(({ ta }) => [ta.clientHeight, ta.scrollHeight]));
  }
  nb.destroy(); root.remove(); style.remove();
  return heights;
};
window.ready = true;
`;
try {
  writeFileSync(join(site, "entry.js"), `export { createNotebook } from ${J(join(here, "notebook.js"))}; export { MemoryStore, IdbStore, openDb } from ${J(join(here, "stores.js"))};`);
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  writeFileSync(join(site, "page.js"), PAGE);
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await Promise.race([new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }), sleep(5000).then(() => { throw new Error("DevTools socket timeout"); })]);
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception"); };
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 15000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const r = await ev("window.run()", 30000);
  // (window.collect: a garbage collection, asked of the browser)
  await ev("window.collect = () => new Promise((ok) => { window.collected = ok; document.title = 'collect'; }); 1");
  let again = null, stop = false;
  const collecting = (async () => { while (!stop) { if ((await ev("document.title")) === "collect") { await ev("document.title = ''; 1"); for (let i = 0; i < 3; i++) await send("HeapProfiler.collectGarbage"); await ev("window.collected(); 1"); } await sleep(50); } })();
  try { again = await ev("window.again()", 30000); } finally { stop = true; await collecting.catch(() => {}); }
  check(J(r?.r1?.before) === J([""]) && J(r?.r1?.after) === J([""]) && r?.r1?.store === "untitled", "a read overtaken by another notebook's attach (File → New): the new notebook stays shown with its store", r?.r1);
  check(r?.r1?.late === "navWon", "…and the overtaken attach rejects as superseded (navWon)", r?.r1?.late);
  check(r?.r2?.late === "navWon" && r?.r2?.store === null && !r?.r2?.after.includes("slow cell"), "a read overtaken by a detach: nothing shown, no store", r?.r2);
  check(J(r?.r3?.after) === J(["x = 1"]) && r?.r3?.store === "ok", "an attach not overtaken: shown, its store kept", r?.r3);
  check(r?.r4?.late === "navWon" && r?.r4?.first === 1 && r?.r4?.second === 0 && r?.r4?.store === "second", "two File → New's at once (a journal's stores): the overtaken one's store let go (its writer lock), the one shown kept", r?.r4);
  check(r?.r5?.late === "navWon" && r?.r5?.again === "attached" && r?.r5?.releases === 0 && r?.r5?.store === "same", "the same store attached again while its first attach is out: shown, never let go", r?.r5);
  for (const [k, what] of [["plain", "the same store"], ["byId", "a new store for the same notebook"]]) {
    const x = r?.r6?.[k];
    check(x?.left === "other" && x?.early === null && x?.opened === "8 pages" && x?.stored === "8 pages" && x?.end === "8 pages!", `a notebook opened again during its own save (${what}): shown as that save left it, and edited from there; another opens meanwhile`, x);
  }
  check(r?.r6?.quick === "opened", "a store that shows its queued edits itself opens without waiting for its save", r?.r6?.quick);
  check(r?.r6?.beside === "7 pages", "another notebook's save still out holds up neither this one's save nor its opening", r?.r6?.beside);
  check(J(r?.r6?.locked) === J(["opened", "7 pages", "8 pages"]), "a notebook in this browser opens again at once while its own save waits for a lock, shows that save once it lands, and is edited from there", r?.r6?.locked);
  const typed = (first) => ({ opened: [first, "beside"], landed: ["typed", "beside"], end: ["typed", "beside"], stored: ["typed", "beside"], kept: [] });
  check(J(r?.r6?.typed?.one) === J(typed("2 pages")), "...it opens with that save's text, and what is typed before it lands stays, in its cell", r?.r6?.typed?.one);
  check(J(r?.r6?.typed?.three) === J(typed("4 pages")), "...with three saves under way too: the last one's text", r?.r6?.typed?.three);
  check(J(r?.r6?.typed?.read) === J({ opened: ["3 pages", "beside"], landed: ["3 pages", "beside"], end: ["3 pages", "beside"], stored: ["3 pages", "beside"], kept: [] }), "...and nothing typed: the same text shown and stored", r?.r6?.typed?.read);
  check(J(r?.r6?.typed?.during) === J(typed("3 pages")), "...and when they land while the record is read", r?.r6?.typed?.during);
  check(J(r?.r6?.typed?.elsewhere) === J({ opened: ["1 page", "theirs"], landed: ["typed", "theirs"], end: ["typed", "theirs"], stored: ["typed", "theirs"], kept: [["2 pages", "beside"]] }), "...written by another tab meanwhile: that is shown, and the save's text kept beside it", r?.r6?.typed?.elsewhere);
  const is = (name, want, what) => { const { copies: _c, ...got } = again?.[name] ?? {}; check(J(got) === J(want), what, again?.[name]); };
  const none = (name, what) => check(J(again?.[name]?.copies) === "[]", what, again?.[name]?.copies);
  is("beside", { shown: ["3", "y"], stored: ["3", "y"] }, "opened again and typed into, another writer changes another cell before the saves land: both changes, no second cell");
  is("untyped", { shown: ["2", "y"], stored: ["2", "y"] }, "...nothing typed: the text left and that change, shown and stored");
  is("renamed", { shown: ["3", "x"], stored: ["3", "x"], name: "renamed" }, "...another writer renames it: the name taken, no second cell");
  is("later", { shown: ["1", "y"], stored: ["1", "y"], then: ["1", "x"], reproducible: false }, "the saves landed, another writer puts an earlier text back and changes a setting: shown at once, and not written over");
  is("same", { shown: ["1", "x"], stored: ["1", "x"] }, "another writer's text that is the same as a waiting save's is not taken for it: what is stored is shown");
  is("twice", { shown: ["3", "x"], stored: ["3", "x"], opened: ["3", "x"] }, "left and opened again twice before the first save lands: the last text, shown and stored");
  none("twice", "...and no copy of it, as nobody else wrote");
  is("leftAgain", { shown: ["3", "x"], stored: ["3", "x"] }, "...left until both saves land: the last text is stored");
  none("leftAgain", "...with no copy");
  is("busy", { shown: ["2", "x"], stored: ["2", "x"] }, "the last of the saves is busy once: sent again and stored");
  none("busy", "...with no copy");
  is("busyTyped", { shown: ["3", "x"], stored: ["3", "x"] }, "...typed into meanwhile: what was typed is stored");
  none("busyTyped", "...with no copy");
  is("busyFirst", { shown: ["3", "x"], stored: ["3", "x"] }, "a busy save of a notebook left is not sent over a later one's");
  none("busyFirst", "...with no copy");
  is("retry", { shown: ["3", "x"], stored: ["3", "x"], opened: ["3", "x"] }, "left and opened again while an earlier busy save waits to be sent again: the last text, no older one beside it");
  none("retry", "...with no copy");
  is("retryRefused", { shown: ["3", "x"], stored: ["3", "x"], opened: ["3", "x"] }, "...a refused one the same");
  none("retryRefused", "...with no copy");
  is("onceOnly", { shown: ["3", "x"], stored: ["3", "x"], sent: ["1", "3"] }, "an earlier save busy while the next is on its way: that one is sent once, for both");
  is("undone", { shown: ["0", "y"], stored: ["0", "y"] }, "an edit undone, another writer's change taken in, then left: the waiting save doesn't write over that change");
  is("undoneShown", { shown: ["0", "y"], stored: ["0", "y"], opened: ["0", "y"] }, "...and opened again before it lands");
  is("undoneFailed", { shown: ["2", "y"], stored: ["2", "y"] }, "...nor does one that was refused, sent again");
  is("reopenFailed", { shown: ["1", "x"], stored: ["1", "x"], opened: ["2", "x"] }, "opened again after a save that was refused: its text, and what is typed over it is stored");
  is("reopenRetried", { shown: ["2", "x"], stored: ["2", "x"], landed: ["2", "x"] }, "...and nothing typed: saved again by itself");
  const after = { shown: ["2", "x"], stored: ["2", "x"], says: ["not saved: again, a notebook you left: full"], asks: [1, 1, 0], landed: ["2", "x"], then: 0 };
  is("refusedAfter", after, "opened again while its save is on its way, which is then refused: saved again by itself, once, the page asking before it closes until then");
  none("refusedAfter", "...with no copy");
  is("refusedTwice", after, "...left and opened again twice before that: the same");
  none("refusedTwice", "...with no copy");
  is("refusedRunning", { ...after, running: [true, true] }, "...while a cell runs: the same, not only once it has ended");
  none("refusedRunning", "...with no copy");
  is("older", { shown: ["2", "x"], stored: ["2", "x"] }, "a save refused while a later one is on its way is not sent again over it");
  is("refused", { shown: ["2", "x"], stored: ["2", "x"], said: "full" }, "the saves refused: said of the notebook shown, and its text stored once they pass");
  check(J(again?.kept) === J([6, 0]), "the documents of saves that landed are let go", again?.kept);
  check(J(r?.r6?.hold) === J({ during: true, another: false, first: "navWon", second: "attached", reads: 2, after: false, code: "7 pages" }), "opened again during its save: read-only meanwhile, editable once shown, as is another opened instead at once; an opening overtaken never reads", r?.r6?.hold);
  check(J(r?.r6?.itself) === J({ selfHeld: true, selfEarly: false, selfShown: "second", end: "second!", after: false }), "the notebook shown opened again during its own save: held read-only, then shown with all that was saved meanwhile", r?.r6?.itself);
  check(J(r?.r6?.saveAs) === J({ overShown: "newer", end: "newer!", failed: "disk full", then: "newer!" }), "Save As over a file with saves under way: the replacement lands after them and is what opens", r?.r6?.saveAs);
  const fit = await ev("window.wrapped(" + J(await Bun.file(join(here, "notebook.css")).text()) + ")");
  check(fit.length === 3 && fit.every(a => a.length === 5 && a.every(([h, needed]) => h > 0 && h + 1 >= needed)),
    "wrapped code fits after the scrollbar returns on attach and after widening and narrowing the notebook", fit);
  check(errors.length === 0, "no page errors", errors);
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.stop(true);
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
