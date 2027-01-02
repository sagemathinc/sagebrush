// ci: checks.3 order=108 runner=bun
// (no browser, about 1 s: autosave.ts alone, with fakes; in CI through the registry, as test-latex-run and -units are)
// The LaTeX editor's autosave (autosave.ts; plan U8 r6, on top of #599), without a browser: a fake file (revisions,
// writes that can be held or made to fail), a fake page modelling page.ts's writeText (#599: compare-and-swap on the
// revision its saved text came from; a change made elsewhere opens its bar, and nothing is written while it asks),
// fake drafts (per fid and writer) and manual timers. Each case is one of the plan's: snapshots, one write at a time,
// the bar, settling, failures, two writers, recovery, closing.
//   bun web/latex/test-latex-autosave.mjs
import { AutoSaver, DEBOUNCE_MS } from "./autosave.ts";
import { leaver } from "./leave.ts";
import { browserDrafts, LS_PREFIX } from "./drafts.ts";
import { draftsAlsoOf } from "./boot-place.ts";
import { texNotSaved } from "../workspace/export/kept.ts";

const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 600)); };
const tick = () => new Promise((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };

// (one file, shared by every editor of a test: its text, revision and versions)
function fakeFile(text = "start") {
  const f = { text, rev: 1, versions: [], writes: 0, hold: null, failNext: null, keepFail: null, inFlight: 0, maxInFlight: 0 };
  f.outside = (t) => { f.versions.push(f.text); f.text = t; f.rev++; };
  return f;
}
// (the page's side, as page.ts: its baseline (savedText, docRev), its bar (conflict) and a choice under way (acting))
function fakePage(f) {
  const p = { savedText: f.text, docRev: f.rev, conflict: false, acting: false, readonly: false, bars: 0 };
  p.io = {
    async write(text) {
      if (p.readonly) return "readonly";
      if (p.conflict || p.acting) return "blocked";
      const base = p.docRev;
      f.inFlight++; f.maxInFlight = Math.max(f.maxInFlight, f.inFlight);
      try {
        if (f.hold) await f.hold;
        if (f.failNext) { const e = f.failNext; f.failNext = null; throw e; }
        if (base !== f.rev) { p.conflict = true; p.bars++; return "blocked"; }
        f.versions.push(f.text); f.text = text; f.rev++; f.writes++;
        p.savedText = text; p.docRev = f.rev;
        return "saved";
      } finally { f.inFlight--; }
    },
    async keepVersion(text) { if (f.keepFail) throw f.keepFail; f.versions.push(text); },
  };
  return p;
}
function fakeDrafts() {
  const m = new Map();
  const d = {
    m, putFail: null, putAsync: null,
    put(x) {
      if (d.putFail) throw d.putFail;
      if (d.putAsync) { const p = d.putAsync; return p.then(() => { m.set(x.fid + "|" + x.writerId, { ...x }); }); }
      m.set(x.fid + "|" + x.writerId, { ...x }); return true;
    },
    async drop(fid, w, upTo) { const k = fid + "|" + w, r = m.get(k); if (r && r.gen <= upTo) m.delete(k); },
    async all(fid) { if (d.allHold) await d.allHold; return [...m.values()].filter((r) => r.fid === fid); },
  };
  return d;
}
function fakeTimers() {
  const t = { q: [] };
  t.set = (f, ms) => { const h = { f, ms }; t.q.push(h); return h; };
  t.clear = (h) => { t.q = t.q.filter((x) => x !== h); };
  t.fire = () => { const q = t.q; t.q = []; for (const h of q) h.f(); };
  return t;
}
let wid = 0;
function editor(f, drafts, timers, page = fakePage(f)) {
  const ed = { text: page.savedText, ro: [], states: [], adopted: [], stale: 0, page };
  const writerId = (++wid).toString(16).padStart(32, "0");
  ed.saver = new AutoSaver(page.io, drafts, { fid: "F", writerId, path: () => "/a.tex" }, {
    text: () => ed.text, dirty: () => ed.text !== page.savedText, rev: () => page.docRev,
    blocked: () => page.conflict || page.acting, acting: () => page.over ?? null,
    adopt: (t) => { ed.text = t; ed.adopted.push(t); }, stale: () => { ed.stale++; page.conflict = true; },
    readOnly: (on) => ed.ro.push(on), state: (s) => ed.states.push(s),
  }, timers, () => 0);
  ed.type = (t) => { ed.text = t; ed.saver.edited(); };
  ed.writerId = writerId;
  ed.draft = () => drafts.m.get("F|" + writerId);
  return ed;
}

// ---- 1. an edit: its draft at once, the write after the debounce; acknowledged: Saved ✓, the draft gone
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("one");
  check("edit-draft-now", e.draft()?.text === "one" && e.draft().gen === 1 && e.draft().baseRev === 1 && f.writes === 0 && t.q.length === 1 && t.q[0].ms === DEBOUNCE_MS && e.saver.state.k === "edited", { d: [...d.m.values()], st: e.saver.state });
  t.fire(); await settle();
  check("edit-written-then-saved", f.text === "one" && e.saver.state.k === "saved" && !e.draft() && e.states.some((s) => s.k === "saving"), { f: f.text, st: e.saver.state });
}

// ---- 2. U8-SNAPSHOT-1: typing during a held write: its ack removes its own gen's draft only; the newer text gets the
// next write, scheduled as after any edit
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let release; f.hold = new Promise((r) => (release = r));
  e.type("first"); t.fire(); await tick();
  e.type("second");
  release(); f.hold = null; await settle();
  check("snapshot-ack-own-gen-only", f.text === "first" && e.draft()?.gen === 2 && e.draft().text === "second" && e.saver.state.k !== "saved" && t.q.length === 1, { f: f.text, st: e.saver.state, d: e.draft() });
  t.fire(); await settle();
  check("snapshot-next-write", f.text === "second" && !e.draft() && e.saver.state.k === "saved", { f: f.text, st: e.saver.state });
}

// ---- 3. Ctrl/Cmd+S (flush): written at once, the debounce cancelled; nothing pending: Saved ✓, nothing written
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("now");
  const ok = await e.saver.flush();
  check("flush-at-once", ok && f.text === "now" && f.writes === 1 && t.q.length === 0 && e.saver.state.k === "saved", { ok, f: f.text, q: t.q.length });
  const ok2 = await e.saver.flush();
  check("flush-nothing-pending", ok2 && f.writes === 1 && e.saver.state.k === "saved", { ok2, w: f.writes });
}

// ---- 4. one write at a time: flushes asked for during a held write wait for it, then write the newest text once
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let release; f.hold = new Promise((r) => (release = r));
  e.type("a"); const p1 = e.saver.flush(); await tick();
  e.type("ab"); const p2 = e.saver.flush(), p3 = e.saver.flush();
  release(); f.hold = null;
  const r = await Promise.all([p1, p2, p3]); await settle();
  check("one-write-at-a-time", f.maxInFlight === 1 && f.text === "ab" && f.writes === 2 && r.every(Boolean) && !e.draft(), { max: f.maxInFlight, f: f.text, w: f.writes, r });
}

// ---- 4b. a held write, the text back to the last one saved meanwhile: something
//  is still pending, so a close, a switch and a settle wait
for (const [how, go] of [["dispose", (e) => e.saver.dispose()], ["settle", (e) => e.saver.settle()], ["leave", (e) => { const cur = { settle: () => e.saver.settle(), dirty: () => e.saver.failed, hold() {} }; return leaver(() => cur, () => false).leaveOk(); }]]) {
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let release, done = false; f.hold = new Promise((r) => (release = r));
  e.type("B"); t.fire(); await tick();
  e.type("A");
  const pending = e.saver.pending, p = go(e).then((r) => { done = true; return r; });
  await settle(); const early = done;
  release(); f.hold = null;
  const r = await p; await settle();
  check("back-during-write-" + how, pending && !early && r === true && f.text === "A" && f.writes === 2 && !e.draft() && !e.saver.pending, { pending, early, r, f: f.text, w: f.writes, d: e.draft() });
}
// (the same, the held write refused: the text shown is the file's, nothing to write, the refusal's draft gone at the next open)
{
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let release; f.hold = new Promise((r) => (release = r));
  e.type("B"); t.fire(); await tick(); e.type("A");
  f.failNext = new Error("full"); const p = e.saver.dispose(); release(); f.hold = null;
  check("back-during-refused-write", (await p) === true && f.text === "A" && f.writes === 0 && !e.saver.failed && !e.draft(), { f: f.text, w: f.writes, st: e.saver.state });
}
// (…and a switch isn't asked about; the state is Saved)
{
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let release, asked = 0; f.hold = new Promise((r) => (release = r));
  e.type("B"); t.fire(); await tick(); e.type("A"); f.failNext = new Error("full");
  const cur = { settle: () => e.saver.settle(), dirty: () => e.saver.failed, hold() {} }, p = leaver(() => cur, () => { asked++; return false; }).leaveOk();
  release(); f.hold = null;
  check("back-during-refused-write-leave", (await p) === true && asked === 0 && e.saver.state.k === "saved", { asked, st: e.saver.state });
}
// ---- 4c. the write a settle waits for refused, and tried again meanwhile (the debounce, Ctrl+S): that one waited for too
for (const how of ["timer", "flush"]) {
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  const hold = () => { let go; f.hold = new Promise((r) => (go = r)); return go; };
  let done = false;
  const first = hold(); e.type("B"); t.fire(); await tick(); e.type("A");
  const p = e.saver.dispose().then((r) => { done = true; return r; });
  if (how === "flush") void e.saver.flush();
  const second = hold(); first(); await settle();
  if (how === "timer") { e.saver.schedule(); t.fire(); await tick(); } else void e.saver.flush();
  f.failNext = new Error("busy"); const third = hold(); second(); await settle();
  const early = done, writing = f.inFlight;
  f.hold = null; third();
  const r = await p; await settle();
  check("retry-waited-for-" + how, writing === 1 && !early && r === true && f.text === "A" && !e.saver.pending && t.q.length === 0, { writing, early, r, f: f.text, q: t.q.length });
}
// ---- 4d. the bar's own save (Keep mine) under way: a settle waits for it, then writes what was typed since
for (const typed of [null, "A", "D"]) {
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t), p0 = e.page;
  e.type("B"); f.outside("C"); t.fire(); await settle();
  let release, done = false; const g = e.saver.gen, wait = new Promise((r) => (release = r));
  p0.acting = true;
  p0.over = wait.then(() => { f.versions.push(f.text); f.text = "B"; f.rev++; f.writes++; p0.savedText = "B"; p0.docRev = f.rev; p0.conflict = false; e.saver.settled(g); p0.acting = false; p0.over = null; });
  if (typed) e.type(typed);
  const p = e.saver.dispose().then((r) => { done = true; return r; });
  await settle(); const early = done;
  release(); const r = await p;
  check("keep-mine-waited-for-" + (typed ?? "none"), !early && r === true && f.text === (typed ?? "B") && !e.saver.pending && t.q.length === 0, { early, r, f: f.text });
}
// ---- 4e. closed with its last write refused: the edit is in its draft, and nothing is written after
{
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("B"); f.failNext = new Error("full");
  const r = await e.saver.dispose(); t.fire(); await settle();
  check("closed-writes-nothing-after", r === true && f.text === "A" && e.draft()?.text === "B" && t.q.length === 0, { r, f: f.text });
}

// ---- 5. #599's bar: the file changed elsewhere before the write: nothing written, "blocked"; edits made while it
// asks are durable in the draft, and nothing is scheduled
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("mine");
  f.outside("theirs");
  t.fire(); await settle();
  check("changed-elsewhere-blocked", f.text === "theirs" && f.writes === 0 && e.saver.state.k === "blocked" && e.page.bars === 1 && e.draft()?.text === "mine", { f: f.text, st: e.saver.state });
  e.type("mine 2");
  check("blocked-edit-draft-only", e.draft()?.text === "mine 2" && t.q.length === 0 && e.saver.state.k === "blocked", { q: t.q.length, st: e.saver.state });
  const ok = await e.saver.flush();
  check("blocked-flush-writes-nothing", !ok && f.text === "theirs" && f.writes === 0, { ok, f: f.text });
}

// ---- 6. held(): the bar shown by a check (not a write): the scheduled write cancelled, "blocked"
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("x");
  e.page.conflict = true; e.saver.held();
  check("held-cancels-write", t.q.length === 0 && e.saver.state.k === "blocked", { q: t.q.length });
  // (a choice under way (acting) blocks a write as the bar does)
  e.page.conflict = false; e.page.acting = true;
  const ok = await e.saver.flush();
  check("acting-blocks-write", !ok && f.writes === 0 && e.saver.state.k === "blocked", { ok, w: f.writes });
}

// ---- 7. settled(): Keep mine written by the page at gen g, typed since: drafts up to g removed, the newer pending
// text scheduled and written; Use theirs taken: drafts removed, Saved ✓
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("mine"); f.outside("theirs"); t.fire(); await settle();
  // (Keep mine: the page writes the text at gen 1 over the bar's revision)
  const g = e.saver.gen; e.page.acting = true;
  f.versions.push(f.text); f.text = e.text; f.rev++; e.page.savedText = e.text; e.page.docRev = f.rev;
  e.type("mine+");
  e.page.acting = false; e.page.conflict = false;
  e.saver.settled(g);
  await settle();
  check("settled-keep-mine-newer-pending", e.draft()?.gen === 2 && t.q.length === 1 && e.saver.state.k === "edited", { d: e.draft(), q: t.q.length, st: e.saver.state });
  t.fire(); await settle();
  check("settled-then-written", f.text === "mine+" && !e.draft() && e.saver.state.k === "saved", { f: f.text });
}
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("mine"); f.outside("theirs"); t.fire(); await settle();
  // (Use theirs: the page installs their text as its baseline)
  e.text = f.text; e.page.savedText = f.text; e.page.docRev = f.rev; e.page.conflict = false;
  e.saver.settled(); await settle();
  check("settled-use-theirs", !e.draft() && e.saver.state.k === "saved" && t.q.length === 0 && f.text === "theirs", { d: e.draft(), st: e.saver.state });
}

// ---- 8. a failed write: Not saved with its reason, kept (failed: the one state that keeps the leave prompt), the
// draft kept; the next edit writes again; written, Saved ✓
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  f.failNext = new Error("storage is full");
  e.type("lost?"); t.fire(); await settle();
  check("failed-shown-and-kept", e.saver.failed && e.saver.state.why === "storage is full" && e.draft()?.text === "lost?" && f.text === "start", { st: e.saver.state });
  e.type("lost? no");
  check("failed-stays-until-written", e.saver.failed && t.q.length === 1, { st: e.saver.state });
  t.fire(); await settle();
  check("failed-then-saved", !e.saver.failed && e.saver.state.k === "saved" && f.text === "lost? no" && !e.draft(), { st: e.saver.state, f: f.text });
}

// ---- 9. the draft can't be kept: Not saved, said (a draft store that throws; a large draft's write that fails)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  d.putFail = new Error("QuotaExceededError");
  e.type("x");
  check("draft-put-throws-failed", e.saver.failed && /couldn't keep a copy of your edits \(QuotaExceededError\)/.test(e.saver.state.why), e.saver.state);
}
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  d.putAsync = Promise.reject(new Error("idb aborted")); d.putAsync.catch(() => {});
  e.type("big"); await settle();
  check("draft-large-put-fails-failed", e.saver.failed && /idb aborted/.test(e.saver.state.why), e.saver.state);
}

// ---- 9b. a file that can't be saved here (the page's write says "readonly", the test review #551 A2): nothing written, not
// Saved, the draft kept (the edits aren't lost), and no failed state (no leave prompt)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.page.readonly = true;
  e.type("mixed endings edit");
  const ok = await e.saver.flush();
  check("readonly-write-keeps-draft", !ok && e.saver.state.k === "readonly" && !e.saver.failed && e.draft()?.text === "mixed endings edit" && f.writes === 0, { ok, st: e.saver.state, d: e.draft() });
}

// ---- 10. two editors of one file (two tabs): each its own draft, never replacing the other's
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t), b = editor(f, d, t);
  a.type("from a"); b.type("from b");
  check("two-writers-two-drafts", a.draft()?.text === "from a" && b.draft()?.text === "from b" && d.m.size === 2, [...d.m.keys()]);
}

// ---- 11. recovery on open (the editors that left drafts are gone: their timers cleared): one draft another editor left, made on this revision: put in the editor (read-only
// meanwhile), written, the old draft removed
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const old = editor(f, d, t); old.type("unsaved before close"); t.q = [];
  const e = editor(f, d, t);
  const r = await e.saver.recover(e.page.savedText);
  check("recover-one-adopted", r.recovered === 1 && e.text === "unsaved before close" && e.ro[0] === true && e.ro.at(-1) === false && !old.draft() && e.draft()?.text === "unsaved before close" && e.stale === 0, { r, ro: e.ro, d: [...d.m.values()] });
  t.fire(); await settle();
  check("recover-one-written", f.text === "unsaved before close" && !e.draft(), { f: f.text });
}
// (made on an older revision: the page's bar first, nothing written)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const old = editor(f, d, t); old.type("old edits"); t.q = [];
  f.outside("changed since");
  const e = editor(f, d, t);
  const r = await e.saver.recover(e.page.savedText);
  t.fire(); await settle();
  check("recover-stale-bar-first", r.recovered === 1 && e.stale === 1 && e.text === "old edits" && f.text === "changed since" && f.writes === 0 && e.draft()?.text === "old edits" && e.saver.state.k === "blocked", { r, st: e.saver.state, f: f.text });
}
// (asked about and not answered: asked again at each opening, whatever was done with the editor meanwhile, never written by
//  itself, and the draft there till it's answered)
for (const how of ["left", "flushed", "closed", "undone", "typed on", "signed out"]) for (const down of [false, true]) {
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const old = editor(f, d, t); old.type("the draft"); t.q = [];
  if (down) d.m.set("F|" + old.writerId, { ...old.draft(), down: 1 }); else f.outside("changed since");
  const now = f.text, want = how === "typed on" ? "the draft, more" : "the draft", seen = [];
  for (let i = 0; i < 3; i++) {
    const e = editor(f, d, t); await e.saver.recover(f.text);
    const took = e.text;
    if (how === "flushed") await e.saver.flush();
    if (how === "undone") e.type(f.text);
    if (how === "typed on") e.type(want);
    if (how === "signed out") e.page.io.shut = () => "another account";
    t.fire(); await settle();
    if (how === "closed") await e.saver.dispose();
    const all = await d.all("F");
    seen.push([e.stale, took, all.length, all[0]?.text]); t.q = [];
  }
  check(`unanswered-${how}${down ? "-turned-down" : ""}`, f.text === now && f.writes === 0 && !f.versions.some((v) => v.includes("draft")) && seen.every(([s, took, n, x], i) => s === 1 && took === (i ? want : "the draft") && n === 1 && x === want), { f: f.text, seen, v: f.versions });
  const e = editor(f, d, t), p = e.page; await e.saver.recover(f.text);
  f.outside(e.text); p.savedText = f.text; p.docRev = f.rev; p.conflict = false; e.saver.settled(e.saver.gen); await settle();
  e.type("later"); const later = e.draft()?.down; t.fire(); await settle();
  check(`unanswered-${how}${down ? "-turned-down" : ""}-then-answered`, f.text === "later" && later === undefined && (await d.all("F")).length === 0 && e.saver.state.k === "saved", { f: f.text, later, rows: await d.all("F") });
}
// (…asked about in two tabs at once: neither writes it, whichever is typed in, and answered in one, the other has nothing
//  to write later)
for (const typed of [false, true]) {
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const old = editor(f, d, t); old.type("the draft"); t.q = []; f.outside("changed since");
  const a = editor(f, d, t); await a.saver.recover(f.text);
  const b = editor(f, d, t); await b.saver.recover(f.text);
  if (typed) a.type("the draft, more");
  t.fire(); await a.saver.flush(); await b.saver.flush(); await settle();
  const left = (await d.all("F")).map((x) => x.text).sort().join(), n = editor(f, d, t); await n.saver.recover(f.text); t.fire(); await settle();
  check("unanswered-in-two-tabs" + (typed ? "-typed-in" : ""), a.stale === 1 && b.stale === 1 && f.text === "changed since" && f.writes === 0 && (typed ? left === "the draft,the draft, more" && f.versions.includes("the draft") && f.versions.includes("the draft, more") : left === "the draft" && n.stale === 1), { left, v: f.versions, stale: [a.stale, b.stale, n.stale] });
}
// (one writer's two records, as while a draft moves between drafts.ts's two stores: its newest gen is the one
//  recovered, never the older text; the test review #551 A5)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const W = "f".repeat(32), rec = (gen, text) => ({ fid: "F", writerId: W, gen, path: "/a.tex", baseRev: 1, text, t: 0 });
  d.all = async () => [rec(2, "new"), rec(1, "old")];
  const e = editor(f, d, t);
  const r = await e.saver.recover(e.page.savedText);
  d.all = async () => [rec(1, "old"), rec(2, "new")];
  const e2 = editor(f, d, t);
  const r2 = await e2.saver.recover(e2.page.savedText);
  check("recover-newest-gen-of-a-writer", r.recovered === 1 && e.text === "new" && r2.recovered === 1 && e2.text === "new", { r, t: e.text, r2, t2: e2.text });
}
// (several: each kept as a version, none chosen; equal to the file: dropped)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const a = editor(f, d, t), b = editor(f, d, t), c = editor(f, d, t);
  a.type("draft a"); b.type("draft b"); c.type("start"); t.q = [];
  const e = editor(f, d, t);
  const r = await e.saver.recover(e.page.savedText);
  check("recover-several-kept-as-versions", r.recovered === 0 && r.kept === 2 && f.versions.includes("draft a") && f.versions.includes("draft b") && e.text === "start" && d.m.size === 0 && f.writes === 0, { r, v: f.versions, n: d.m.size });
}
// (an edit made while the drafts were read: the draft never replaces it; kept as a version)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const old = editor(f, d, t); old.type("left behind"); t.q = [];
  const e = editor(f, d, t);
  let release; d.allHold = new Promise((r) => (release = r));
  const p = e.saver.recover(e.page.savedText);
  e.type("typed now"); d.allHold = null; release();
  const r = await p;
  check("recover-never-replaces-typing", r.recovered === 0 && r.kept === 1 && e.text === "typed now" && f.versions.includes("left behind"), { r, t: e.text });
}
// (the adopted draft's own record not durable (a large one whose write failed): the old writer's draft kept)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const old = editor(f, d, t); old.type("only copy"); t.q = [];
  const e = editor(f, d, t);
  d.putAsync = Promise.reject(new Error("idb aborted")); d.putAsync.catch(() => {});
  await e.saver.recover(e.page.savedText);
  check("recover-old-draft-kept-until-durable", old.draft()?.text === "only copy", [...d.m.values()]);
}
// (keeping a version fails: the draft stays, for the next open)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const a = editor(f, d, t), b = editor(f, d, t); a.type("A"); b.type("B"); t.q = [];
  f.keepFail = new Error("no space");
  const e = editor(f, d, t);
  const r = await e.saver.recover(e.page.savedText);
  check("recover-keep-fails-draft-stays", r.kept === 0 && a.draft()?.text === "A" && b.draft()?.text === "B", { r });
}

// ---- 12. closing (a switch to another file, the page going away): what is pending written first; after it, no UI
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("closing");
  const ok = await e.saver.dispose();
  const n = e.states.length;
  e.type("after"); e.saver.settled(); e.saver.held();
  check("dispose-flushes", ok && f.text === "closing" && !e.draft(), { ok, f: f.text });
  check("dispose-then-no-ui", e.states.length === n && t.q.length === 0, { n, now: e.states.length });
}
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("mine"); f.outside("theirs"); t.fire(); await settle();
  const ok = await e.saver.dispose();
  // (settled: nothing written over theirs, and the edit durable in its draft, so the close is released)
  check("dispose-blocked-writes-nothing-draft-kept", ok && f.text === "theirs" && e.draft()?.text === "mine", { ok, f: f.text });
}

// ---- 13. a controlled close waits until the latest edit is written or durable (the correctness review U8-DURABLE-CLOSE-1): with the
// write not done (blocked, refused, read-only) and the draft a large one whose put is held, dispose resolves only
// when that put lands (true), or false when it fails; an edit made while it waits is waited for too
{
  const setups = {
    blocked: (e) => { e.page.conflict = true; },
    failed: (e, f) => { f.failNext = new Error("workspace unavailable"); },
    readonly: (e) => { e.page.readonly = true; },
  };
  for (const [kind, setup] of Object.entries(setups)) {
    for (const outcome of ["lands", "fails"]) {
      const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
      setup(e, f);
      let land, fail; d.putAsync = new Promise((res, rej) => { land = res; fail = rej; }); d.putAsync.catch(() => {});
      e.type("LATEST");
      let closed = null; const p = e.saver.dispose().then((v) => (closed = v));
      await settle();
      const waited = closed === null;
      if (outcome === "lands") land(); else fail(new Error("idb aborted"));
      await p; await settle();
      check(`close-waits-durable-${kind}-${outcome}`, waited && closed === (outcome === "lands") && f.writes === 0, { waited, closed, st: e.saver.state });
    }
  }
  // (a newer edit while the close waits: its own put waited for, the older one's landing isn't enough)
  {
    const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
    e.page.readonly = true;
    let land1; d.putAsync = new Promise((res) => (land1 = res));
    e.type("one");
    let closed = null; const p = e.saver.settle().then((v) => (closed = v));
    await settle();
    let land2; d.putAsync = new Promise((res) => (land2 = res));
    e.type("one two");
    land1(); await settle();
    const stillWaiting = closed === null;
    land2(); await p;
    check("close-waits-for-a-newer-edit", stillWaiting && closed === true, { stillWaiting, closed });
  }
  // (nothing pending, or written: settled at once)
  {
    const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
    const clean = await e.saver.settle();
    e.type("written"); const wrote = await e.saver.settle();
    check("settle-clean-or-written", clean && wrote && f.text === "written", { clean, wrote, f: f.text });
  }
}

// ---- leaving (leave.ts, page.ts's leaveOk): the editor shown settled, held, and only the newest intent going on.
// Fake editors: settle() resolved by the test, dirty() set by it, every hold recorded in one log (the test review H10b, R2, R3)
{
  const log = [];
  const ed = (name, { dirty = false } = {}) => { const e = { name, dirtyNow: dirty, settles: 0, res: null };
    e.settle = () => { e.settles++; return new Promise((r) => (e.res = r)); };
    e.dirty = () => e.dirtyNow;
    e.hold = (on) => log.push(name + (on ? "+" : "-"));
    return e; };
  const run = (cur, asks, answer = true) => leaver(() => cur.v, (lost) => { asks.push(lost); return answer; });
  // (1) the editor shown replaced under the wait, no newer intent (the mount's placeholder by its file's editor): the
  //     new one held and settled, the old one let go first, and the answer the new one's (H10b, R1, R2)
  {
    log.length = 0; const P = ed("P"), E = ed("E"), cur = { v: P }, asks = [];
    const { leaveOk } = run(cur, asks);
    const r = leaveOk(); await tick();
    cur.v = E; P.res(true); await settle();
    const settledE = E.settles; E.res?.(true); const out = await r;
    check("leave: the editor shown replaced under the wait: the new one held and settled, the request kept (H10b, R1)",
      out === true && settledE === 1 && log.includes("E+") && asks.length === 0, { out, settledE, log: [...log], asks });
    check("leave: the replaced editor let go before the new one is held (R2)",
      log.indexOf("P-") !== -1 && log.indexOf("P-") < log.indexOf("E+"), { log: [...log] });
  }
  // (1b) the same, the new editor's write failed and its draft not kept: asked (LEAVE_LOST); declined, let go
  {
    log.length = 0; const P = ed("P"), E = ed("E", { dirty: true }), cur = { v: P }, asks = [];
    const { leaveOk } = run(cur, asks, false);
    const r = leaveOk(); await tick();
    cur.v = E; P.res(true); await settle(); E.res?.(false); const out = await r;
    check("leave: the new editor's edit in neither the file nor a draft: asked as lost, declined, the new editor let go",
      out === false && asks.length === 1 && asks[0] === true && log[log.length - 1] === "E-", { out, asks, log: [...log] });
  }
  // (2) a newer intent and the editor replaced, both under the wait: the leave does nothing, and the new editor is never
  //     held by it (the newer intent comes first: R3)
  {
    log.length = 0; const P = ed("P"), E = ed("E"), cur = { v: P }, asks = [];
    const { leaveOk, intent } = run(cur, asks);
    const r = leaveOk(); await tick();
    cur.v = E; intent(); P.res(true); await settle();
    if (E.res) E.res(true);
    const out = await r;
    check("leave: a newer intent and the editor replaced: nothing done, the new editor never held by it (R3)",
      out === null && !log.includes("E+") && E.settles === 0 && log.includes("P-") && asks.length === 0, { out, log: [...log], settlesE: E.settles, asks });
  }
  // (3) two leaves on the same editor: the older, superseded, lets go of nothing the newer holds; the newer asks once
  {
    log.length = 0; const A = ed("A", { dirty: true }), cur = { v: A }, asks = [];
    const { leaveOk } = run(cur, asks, false);
    const settles = [];
    const r1 = leaveOk(); await tick(); settles.push(A.res);
    const r2 = leaveOk(); await tick(); settles.push(A.res);
    settles[0](true); await settle();
    const midLog = [...log];
    settles[1](true); const [o1, o2] = await Promise.all([r1, r2]);
    check("leave: two leaves: the older superseded lets go of nothing; the newer asks once and, declined, lets go (H4)",
      o1 === null && o2 === false && !midLog.includes("A-") && asks.length === 1 && log[log.length - 1] === "A-", { o1, o2, midLog, log: [...log], asks });
  }
}

// ---- another account signed in since the file was opened (shut): no draft of what is typed then, small or large, and the
// one from before stays as it is, also as the page's bar settles and the editor closes
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("own");
  e.page.io.shut = () => "another account";
  const write = e.page.io.write;
  e.page.io.write = async () => { throw new Error("another account"); };
  e.type("others'");
  const now = { draft: e.draft()?.text, st: e.saver.state, timers: t.q.length };
  e.saver.settled(); d.putAsync = Promise.resolve(); e.type("others', large"); await settle();
  const closed = await e.saver.dispose();
  check("shut: nothing typed then is a draft, it says why, and the one from before stays", now.draft === "own" && now.st.k === "failed" && now.st.why === "another account" && e.draft()?.text === "own" && closed === false, { now, after: e.draft()?.text, closed });
  // (the next page of the files' own account)
  d.putAsync = null; e.page.io.write = write; delete e.page.io.shut;
  const n = editor(f, d, t); await n.saver.recover(f.text); t.fire(); await settle();
  check("shut: ...which the next page recovers and writes", f.text === "own", f.text);
}

// ---- the same with an edit undone while its save is under way and then refused: Saved, and the draft stays
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t), start = e.text;
  e.type("own");
  let refuse; e.page.io.write = () => new Promise((_, no) => (refuse = no));
  const w = e.saver.flush(); e.page.io.shut = () => "another account"; e.type(start);
  refuse(new Error("another account")); const r = await w; await settle();
  check("shut: an undone edit's refused save leaves the draft from before", r === true && e.saver.state.k === "saved" && e.draft()?.text === "own", { r, st: e.saver.state, d: e.draft()?.text });
}

// ---- the same as drafts are recovered: one, several, or one as the file has it: all of them stay, and no version is made
{
  for (const texts of [["one"], ["one", "two"], ["start"]]) {
    const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
    texts.forEach((text, i) => { const x = editor(f, d, t); x.type(text); x.saver.disposed = true; });
    const n = d.m.size, e = editor(f, d, t); e.page.io.shut = () => "another account";
    const r = await e.saver.recover(f.text); await settle();
    check(`shut: ${texts.length} draft${texts.length > 1 ? "s" : ""} (${texts}) not recovered, kept as they are`, r.recovered === 0 && r.kept === 0 && d.m.size === n && f.versions.length === 0 && e.text === f.text, { r, v: f.versions, n: d.m.size, was: n });
  }
}

// ---- a draft given up never comes back: whenever the text is the file's and it says Saved, no draft of another text is
// left (its own put may have failed, the browser's storage full), so the next page puts nothing over the file
const full = () => new Error("quota");
const reopened = async (f, d, t) => { const n = editor(f, d, t); await n.saver.recover(f.text); t.fire(); await settle(); return f.text; };
for (const how of ["debounce", "switch", "close"]) {
  const f = fakeFile("A long"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("Short"); d.putFail = full(); e.type("A long"); const at = e.saver.state.k;
  let asked = 0; const shown = { settle: () => e.saver.settle(), dirty: () => e.saver.failed, hold() {} }, l = leaver(() => shown, () => (asked++, false));
  const ok = how === "debounce" ? (t.fire(), await settle(), true) : how === "switch" ? await l.leaveOk() : await e.saver.dispose();
  d.putFail = null;
  check("given-up-" + how, at === "saved" && ok === true && asked === 0 && !e.draft() && (how === "close" || e.saver.state.k === "saved"), { at, ok, asked, st: e.saver.state, d: e.draft() });
  check("given-up-" + how + "-reopened", (await reopened(f, d, t)) === "A long", f.text);
}
// ---- an earlier draft found on opening and turned down (the file's text restored) is never put in the editor by itself
// again, whatever is cleaned up after it: drafts.ts itself, on a storage of `cap` characters (no database here)
const storage = (cap) => {
  const m = new Map(), size = () => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return { cap, get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, removeItem: (k) => { m.delete(k); }, used: size,
    setItem(k, v) { if (size() - (m.has(k) ? k.length + m.get(k).length : 0) + k.length + v.length > this.cap) throw full(); m.set(k, v); } };
};
const noDb = { open() { const q = {}; queueMicrotask(() => { q.error = new Error("no database"); q.onerror?.(); }); return q; } };
const ORIG = "o".repeat(7816), EARLY = "e".repeat(4000);
for (const versions of [true, false]) for (const steps of ["short", "restored", "restored-gone", "typed-over", "room"]) for (const later of ["free", "full"]) {
  const name = `turned-down-${steps}-${versions ? "versions" : "no-versions"}-${later}`;
  const f = fakeFile(ORIG), ls = storage(Infinity), d = browserDrafts(ls, noDb), t = fakeTimers();
  const old = editor(f, d, t); old.writerId; old.type(EARLY); t.q = []; old.saver.disposed = true;
  const cap = ls.used() + 300; if (steps !== "room") ls.cap = cap;
  if (!versions) f.keepFail = new Error("no room for a version");
  const e = editor(f, d, t); await e.saver.recover(f.text);
  const took = e.text === EARLY; e.type(ORIG);
  if (steps !== "restored-gone") { await settle(); if (steps !== "restored") { e.type("Short"); if (steps !== "typed-over") e.type(ORIG); } t.fire(); await settle(); }
  const left = steps === "restored-gone" ? true : await e.saver.dispose(), now = steps === "typed-over" ? "Short" : ORIG;
  await settle(); if (later === "free") ls.cap = Infinity;
  // (opened twice, a second apart, the bar unanswered)
  const seen = [];
  for (let i = 0; i < 2; i++) { const n = editor(f, d, t), rec = await n.saver.recover(f.text); t.fire(); await settle(); seen.push({ rec: rec.recovered, asked: n.stale, same: f.text === now }); t.q = []; n.saver.disposed = true; }
  const found = f.versions.includes(EARLY) || [...Array(ls.length).keys()].some((i) => JSON.parse(ls.getItem(ls.key(i))).text === EARLY);
  check(name, took && left && f.text === now && found && seen.every((x) => x.same && x.asked === x.rec) && (!versions || f.versions.includes(EARLY)), { took, left, found, seen, len: f.text.length });
}
// (neither the mark nor a version possible: not Saved, so leaving asks; and said again until one is)
{
  const f = fakeFile(ORIG), d = fakeDrafts(), t = fakeTimers(), old = editor(f, d, t);
  old.type(EARLY); t.q = []; d.putFail = full(); f.keepFail = new Error("no room for a version");
  const e = editor(f, d, t); await e.saver.recover(f.text); e.type(ORIG);
  const left = await e.saver.settle(), st = e.saver.state, there = old.draft()?.text === EARLY;
  f.keepFail = null; const then = await e.saver.settle(); await settle();
  check("turned-down-unrecorded-asks", !left && st.k === "failed" && there && then && e.saver.state.k === "saved" && !old.draft() && f.versions.includes(EARLY), { left, st, there, then, now: e.saver.state });
}
// (its own editor still open, and typed in since: that newer draft is neither marked nor removed)
{
  const f = fakeFile(ORIG), ls = storage(Infinity), d = browserDrafts(ls, noDb), t = fakeTimers(), a = editor(f, d, t);
  a.type(EARLY); t.q = []; const cap = ls.used() + 300; ls.cap = cap; f.keepFail = full();
  const e = editor(f, d, t); await e.saver.recover(f.text); a.type("newer"); t.q = []; e.type(ORIG); await settle();
  const rows = await d.all("F"), k = LS_PREFIX + "F:" + a.writerId;
  check("turned-down-newer-stays", rows.length === 1 && rows[0].text === "newer" && !rows[0].down && ls.getItem(k) !== null, rows.map((x) => [x.text.slice(0, 9), x.down]));
}
// (offered with the bar's question, then answered: Keep mine writes it, Use theirs keeps the file's; either way it is over)
for (const keep of [true, false]) {
  const f = fakeFile(ORIG), ls = storage(Infinity), d = browserDrafts(ls, noDb), t = fakeTimers(), old = editor(f, d, t);
  old.type(EARLY); t.q = []; f.keepFail = full(); ls.cap = ls.used() + 300;
  const e = editor(f, d, t); await e.saver.recover(f.text); e.type(ORIG); await settle(); ls.cap = Infinity; f.keepFail = null;
  const n = editor(f, d, t), p = n.page; await n.saver.recover(f.text); const asked = n.stale, g = n.saver.gen;
  if (keep) f.outside(EARLY); else n.text = ORIG;
  p.savedText = f.text; p.docRev = f.rev; p.conflict = false; n.saver.settled(g); await settle();
  check("turned-down-answered-" + (keep ? "keep" : "theirs"), asked === 1 && f.text === (keep ? EARLY : ORIG) && (await d.all("F")).length === 0 && n.saver.state.k === "saved" && (keep || f.versions.includes(EARLY)), { asked, rows: (await d.all("F")).length, st: n.saver.state });
}
// (the browser's database never answering: leaving a file with nothing unsaved doesn't wait for it, edited before or not)
for (const edited of [false, true]) {
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  if (edited) { e.type("B"); e.type("A"); }
  d.drop = () => new Promise(() => {}); let r = null; void e.saver.settle().then((x) => (r = x)); await settle();
  check("leaving-waits-for-no-database-" + edited, r === true && e.saver.state.k === "saved", { r, st: e.saver.state });
}
// (the same during a write: B being written, X typed, then B again with its draft refused)
{
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let release; f.hold = new Promise((r) => (release = r));
  e.type("B"); t.fire(); await tick(); e.type("X"); d.putFail = full(); e.type("B");
  release(); f.hold = null; await settle(); d.putFail = null;
  check("given-up-during-a-write", e.saver.state.k === "saved" && !e.draft() && (await reopened(f, d, t)) === "B", { st: e.saver.state, f: f.text, d: e.draft() });
}
// (and during Keep mine: the page's settled() with the text it wrote)
{
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t), p = e.page;
  e.type("B"); f.outside("C"); p.conflict = p.acting = true; const g = e.saver.gen;
  e.type("X"); d.putFail = full(); e.type("B");
  f.text = "B"; f.rev++; p.savedText = "B"; p.docRev = f.rev; p.conflict = p.acting = false; e.saver.settled(g); await settle(); d.putFail = null;
  check("given-up-during-keep-mine", e.saver.state.k === "saved" && !e.draft() && (await reopened(f, d, t)) === "B", { st: e.saver.state, d: e.draft() });
}
// (Keep mine refused with the edit undone: the bar still asks, and it says so; the draft stays)
{
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t), p = e.page;
  e.type("B"); f.outside("C"); p.conflict = true; e.saver.held(); let end;
  p.acting = true; p.over = new Promise((r) => (end = r)); e.type("A"); const s = e.saver.settle();
  p.acting = false; p.over = null; end(); await s; await settle();
  check("keep-mine-refused-still-asks", e.saver.state.k === "blocked" && !!e.draft(), { st: e.saver.state });
}
// (closed as a write under way and the next one are refused: no write after it)
{
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let release; f.hold = new Promise((r) => (release = r));
  e.type("B"); t.fire(); await tick(); e.type("A"); const p = e.saver.dispose();
  f.hold = null; release(); await tick(); f.failNext = full(); const r = await p; const w = f.writes; t.fire(); await settle();
  check("closed-no-timer-left", t.q.length === 0 && f.writes === w, { r, w, now: f.writes, q: t.q.length });
}
// (random orders of typing, storage full, writes held, refused and let go, timers and Ctrl+S)
{
  let seed = 7, bad = null, saved = 0; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 400 && !bad; run++) {
    const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t), log = []; let let1 = null;
    const look = () => { if (e.saver.state.k === "saved" && !e.saver.pending) { saved++; if (e.draft() && e.draft().text !== f.text) bad ??= { run, log, d: e.draft(), f: f.text }; } };
    for (let i = 0; i < 14; i++) {
      const op = rnd(8); log.push(op);
      if (op < 3) e.type("ABC"[rnd(3)]);
      else if (op === 3) d.putFail = d.putFail ? null : full();
      else if (op === 4) t.fire();
      else if (op === 5) void e.saver.flush();
      else if (op === 6) { if (let1) { let1(); let1 = null; f.hold = null; } else f.hold = new Promise((r) => (let1 = r)); }
      else f.failNext = full();
      for (let k = rnd(4); k--; ) await tick();
      if (!let1) { await tick(); await tick(); } look();
    }
    let1?.(); f.hold = null; f.failNext = null; d.putFail = null; await e.saver.settle(); for (let k = 0; k < 4; k++) await tick(); look();
    if (e.saver.pending || f.text !== e.text || (await reopened(f, d, t)) !== e.text) bad ??= { run, log, f: f.text, e: e.text, d: e.draft() };
  }
  check("random-orders", !bad && saved > 400, bad ?? saved);
}

// ---- a write refused, and the file not read again yet: nothing is said to be saved, and the draft stays, whatever the
// editor's text is meanwhile; then the page has read it (its look: the baseline moved, `settled`)
{
  // (a page whose write is refused when told, and that hasn't looked at the file since)
  const refusing = (f) => { const p = fakePage(f); p.io.write = () => new Promise((r) => (p.refuse = () => r("blocked"))); return p; };
  const look = (f, e, follow) => { e.page.savedText = f.text; e.page.docRev = f.rev; if (follow) e.text = f.text; e.saver.settled(); };
  for (const [name, theirs] of [["another", "C"], ["as-it-was", null]]) {
    const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), page = refusing(f), e = editor(f, d, t, page);
    e.type("B"); const flushed = e.saver.flush(); await tick();
    f.outside("C"); e.type("A"); page.refuse(); const ok = await flushed; await settle();
    const was = [ok, e.saver.state.k, !!e.draft()];
    // (a blur, one more edit undone, and a switch, before the look)
    was.push(await e.saver.flush(), e.saver.state.k, !!e.draft());
    e.type("A2"); e.type("A"); was.push(!!e.draft()); was.push(await e.saver.settle(), !!e.draft());
    check("refused-then-undone-not-saved-" + name, JSON.stringify(was) === '[false,"blocked",true,false,"blocked",true,true,true,true]', was);
    if (theirs === null) f.outside("A");
    look(f, e, true); await settle();
    check("refused-then-read-" + name, e.saver.state.k === "saved" && !e.draft() && e.text === (theirs ?? "A") && await e.saver.flush() && f.writes === 0, { st: e.saver.state, d: e.draft() });
  }
  // (another tab wrote this very text first; the look at the file ends before the refusal, or after it)
  for (const early of [true, false]) {
    const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), page = refusing(f), e = editor(f, d, t, page);
    e.type("the same"); const flushed = e.saver.flush(); await tick(); f.outside("the same");
    if (early) look(f, e);
    page.refuse(); await flushed; await settle(); const k = e.saver.state.k;
    if (early) e.saver.settled(0); else look(f, e);
    await settle();
    check("same-text-saved-first-" + (early ? "early" : "late"), k === "blocked" && e.saver.state.k === "saved" && !e.draft() && f.writes === 0, { k, st: e.saver.state, d: e.draft() });
  }
  // (read again, and as it was: what was typed is written then, over that, its draft there till it is)
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), page = fakePage(f), e = editor(f, d, t, page), write = page.io.write; let refuse;
  page.io.write = () => new Promise((r) => (refuse = () => r("blocked")));
  e.type("B"); const flushed = e.saver.flush(); await tick(); refuse(); await flushed;
  page.io.write = write; e.saver.settled(0); const there = e.draft()?.text;
  t.fire(); await settle();
  check("refused-then-read-as-it-was", there === "B" && f.text === "B" && !e.draft() && e.saver.state.k === "saved", { there, f: f.text, st: e.saver.state });
}

// ---- two tabs find the same draft; the other one's is in the file, and followed here, while this one still reads the
// drafts: nothing to put back, nothing asked, none left
{
  const f = fakeFile("A"), d = fakeDrafts(), t = fakeTimers(), old = editor(f, d, t); old.type("B"); t.q = [];
  const e = editor(f, d, t), all = d.all; let go;
  d.all = async (x) => { const got = await all(x); await new Promise((r) => (go = r)); return got; };
  const r = e.saver.recover(e.page.savedText); await tick();
  f.outside("B"); e.page.savedText = e.text = f.text; e.page.docRev = f.rev; e.saver.settled();
  go(); const got = await r; await settle();
  check("recover-followed-meanwhile", got.recovered === 0 && got.kept === 0 && e.stale === 0 && e.saver.state.k === "saved" && !d.m.size && f.writes === 0, { got, stale: e.stale, st: e.saver.state, d: [...d.m.values()] });
}

// ---- drafts.ts's two stores together: a storage of `cap` characters, and a database whose transactions end one after another
globalThis.IDBKeyRange ??= { bound: (a, b) => ({ a, b }) };
function fakeDb() {
  const rows = new Map(), key = (k) => JSON.stringify(k), D = { rows, n: 0, stopAt: 0, stuck: false, get drafts() { return [...rows.values()].filter((x) => x.text !== undefined); } };
  let last = Promise.resolve();
  const transaction = () => {
    const t = { error: null }, todo = [], i = ++D.n; // (the `stopAt`th is stopped)
    const ask = (f) => { const q = {}; todo.push(() => { q.result = f(); q.onsuccess?.(); }); return q; };
    t.objectStore = () => ({
      openCursor: () => { const l = [...rows.values()], q = {}; let i = 0; const next = () => todo.push(() => { q.result = i < l.length ? { value: structuredClone(l[i++]), continue: next } : null; q.onsuccess?.(); }); next(); return q; },
      get: (k) => ask(() => structuredClone(rows.get(key(k)))), getAll: (r) => ask(() => [...rows.values()].filter((x) => x.fid === r.a[0]).map((x) => structuredClone(x))),
      put: (v) => ask(() => void rows.set(key([v.fid, v.writerId]), structuredClone(v))), delete: (k) => ask(() => void rows.delete(key(k))),
    });
    last = last.then(async () => { await tick(); if (D.stuck) await new Promise(() => {}); await D.hold; if (D.abort || i === D.stopAt) return t.onabort?.(); while (todo.length) todo.shift()(); t.oncomplete?.(); });
    return t;
  };
  D.open = () => { const q = { result: { transaction, close() {} } }; queueMicrotask(() => q.onsuccess?.()); return q; };
  return D;
}
// (no room in the storage: the database has it, nothing is said to have failed, and the next page offers it: whether it was over
//  couldn't have been noted there either)
{
  const f = fakeFile("A"), ls = storage(40), db = fakeDb(), t = fakeTimers(), a = editor(f, browserDrafts(ls, db), t);
  a.type("typed with no room"); await settle(); const st = a.saver.state; t.q = []; a.saver.disposed = true;
  const d = browserDrafts(ls, db), e = editor(f, d, t); await e.saver.recover(f.text); const back = e.text; t.fire(); await settle();
  check("no-room-in-storage", ls.length === 0 && st.k === "edited" && back === "typed with no room" && e.stale === 1 && f.writes === 0 && db.drafts.length === 1, { ls: ls.length, st, back, f: f.text, rows: db.drafts.length });
}
// (the browser ended as a whole: the storage is as it was some seconds before, or has nothing of it: the last text is offered)
for (const had of [false, true]) {
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), a = editor(f, browserDrafts(ls, db), t), k = LS_PREFIX + "F:" + a.writerId;
  a.type("first"); const then = ls.getItem(k); a.type("first and more"); await settle(); t.q = []; a.saver.disposed = true;
  if (had) ls.setItem(k, then); else ls.removeItem(k);
  const e = editor(f, browserDrafts(ls, db), t); await e.saver.recover(f.text); t.fire(); await settle();
  check("browser-ended-" + (had ? "older-in-storage" : "none-in-storage"), e.text === "first and more" && e.stale === 1 && f.writes === 0 && db.drafts.length === 1, { t: e.text, f: f.text, rows: db.drafts.length, ls: ls.length });
}
// (saved, and the page gone before the database let go of the draft: it's over, also once the file has changed since)
{
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), a = editor(f, browserDrafts(ls, db), t);
  a.type("B"); await settle(); db.stuck = true; t.fire(); await settle(); const left = db.drafts.map((x) => x.text), at = f.text;
  a.saver.disposed = true; f.outside("C");
  const db2 = fakeDb(); for (const [k, v] of db.rows) db2.rows.set(k, v);
  const e = editor(f, browserDrafts(ls, db2), t), r = await e.saver.recover(f.text); t.fire(); await settle();
  check("over-before-the-database-knows", at === "B" && left.join() === "B" && r.recovered === 0 && e.stale === 0 && e.text === "C" && f.text === "C", { at, left, r, stale: e.stale, text: e.text });
}
// (typed, and undone before it was saved: that text is never put back by itself, the file's version being the one it was typed on)
const undone = async (cap, f, ls, db, t) => {
  const a = editor(f, browserDrafts(ls, db), t); ls.cap = cap;
  a.type("B".repeat(160)); await settle(); const was = [...Array(ls.length).keys()].map((i) => [ls.key(i), ls.getItem(ls.key(i))]), there = db.drafts.length;
  return { a, was, there };
};
const again = async (f, ls, db, t) => { const e = editor(f, browserDrafts(ls, db), t), r = await e.saver.recover(f.text); t.fire(); await settle(); return { ok: r.recovered === 0 && e.stale === 0 && e.text === "A" && f.text === "A" && f.writes === 0 && f.rev === 1, r, text: e.text.slice(0, 5), writes: f.writes }; };
const later = (db) => { const n = fakeDb(); for (const [k, v] of db.rows) n.rows.set(k, v); return n; };
{
  // (room for the note, none for the draft; the page gone before the database let go of it)
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), { a, was, there } = await undone(128, f, ls, db, t);
  db.stuck = true; a.type("A"); await settle(); const st = a.saver.state.k; t.q = []; a.saver.disposed = true;
  const r = await again(f, ls, later(db), t);
  check("undone-draft-only-in-the-database", there === 1 && was.length === 0 && st === "saved" && r.ok, { there, was: was.length, st, r });
}
for (const late of [0, 40 * 86_400_000]) {
  // (undone for good in both; then the browser ended as a whole, its storage as it was before that; opened again at once, or weeks after
  //  with another file used first)
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), { a, was } = await undone(Infinity, f, ls, db, t);
  a.type("A"); await settle(); const none = db.drafts.length === 0 && ls.length === 0; t.q = []; a.saver.disposed = true;
  for (const [k, v] of was) ls.setItem(k, v);
  const now = Date.now; if (late) Date.now = () => now() + late;
  try {
    if (late) { await browserDrafts(ls, db).drop("other", "b".repeat(32), 1); await settle(); }
    const r = await again(f, ls, db, t);
    check("undone-then-browser-ended" + (late ? "-weeks-ago" : ""), none && was.length === 1 && r.ok, { none, was: was.length, r });
  } finally { Date.now = now; }
}
{
  // (no room for the note either: Saved is said, and leaving is free, only once the database has let go of it)
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), { a, there } = await undone(10, f, ls, db, t);
  let go; db.hold = new Promise((ok) => (go = ok)); a.type("A"); await settle(); const before = a.saver.state.k;
  let left = null; void a.saver.settle().then((x) => (left = x)); await settle(); const waits = left === null;
  go(); db.hold = null; await settle(); const after = a.saver.state.k, r = await again(f, ls, db, t);
  check("undone-no-room-for-the-note", there === 1 && before === "saving" && waits && left === true && after === "saved" && r.ok, { there, before, waits, left, after, r });
  // (…typed on meanwhile: that is what it says, and it's saved)
  const g = fakeFile("A"), x = await undone(10, g, storage(Infinity), fakeDb(), t); x.a.type("A"); x.a.type("C"); await settle(); t.fire(); await settle(); await settle();
  check("undone-no-room-typed-on", g.text === "C" && x.a.saver.state.k === "saved", { f: g.text, st: x.a.saver.state });
}
{
  // (what the database says of drafts that are over goes after a day, where the storage has nothing of them)
  const ls = storage(Infinity), db = fakeDb(), d = browserDrafts(ls, db), W = (c) => c.repeat(32);
  await d.drop("F", W("1"), 2); await d.drop("F", W("2"), 2); const two = db.rows.size, now = Date.now; ls.setItem(LS_PREFIX + "F:" + W("2"), "{}");
  Date.now = () => now() + 2 * 86_400_000; try { await d.drop("F", W("3"), 1); } finally { Date.now = now; }
  check("over-notes-swept", two === 2 && [...db.rows.values()].map((r) => r.writerId[2]).sort().join() === "2,3", [...db.rows.values()]);
}
// (a page's exports look at this browser's own stores: these, for as long as `f` runs)
const notSaved = async (f, ls, db) => {
  const had = ["localStorage", "indexedDB"].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  Object.defineProperty(globalThis, "localStorage", { value: ls, configurable: true }); Object.defineProperty(globalThis, "indexedDB", { value: db, configurable: true });
  try { return (await texNotSaved({ pathOfFile: async () => ({ ok: true, path: "/a.tex" }), stat: async () => ({ kind: "file", rev: f.rev }), contents: async () => f.text }, async () => "")).files.map((x) => x.path + " " + x.how).join(); }
  finally { for (const [k, d] of had) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
};
{
  // (what an export says isn't in its file: the draft while it's typed text, not once it's undone, also with the storage as it was)
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), { a, was } = await undone(Infinity, f, ls, db, t);
  const typed = await notSaved(f, ls, db); a.type("A"); await settle(); for (const [k, v] of was) ls.setItem(k, v);
  const over = await notSaved(f, ls, db);
  check("undone-not-in-an-export", typed === "/a.tex open" && over === "", { typed, over });
}
// (found on opening and undone there, no version to be had: on record, so offered at the next opening, and an export names it)
for (const cap of [Infinity, 10]) {
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), a = editor(f, browserDrafts(ls, db), t);
  a.type("B".repeat(160)); await settle(); t.q = []; a.saver.disposed = true;
  const b = editor(f, browserDrafts(ls, db), t); await b.saver.recover(f.text); await settle(); ls.cap = cap; f.keepFail = new Error("full"); b.type("A"); await settle();
  const ok = await b.saver.settle(), st = b.saver.state.k; t.q = []; b.saver.disposed = true; await settle();
  const names = await notSaved(f, ls, db), c = editor(f, browserDrafts(ls, db), t), r = await c.saver.recover(f.text); t.fire(); await settle();
  check("turned-down-no-version-offered-again" + (cap === 10 ? "-no-room" : ""), ok && st === "saved" && r.recovered === 1 && c.stale === 1 && c.text[0] === "B" && f.writes === 0 && names === "/a.tex ask", { ok, st, r, stale: c.stale, writes: f.writes, names });
}
// (undone with no room for the note, in the plain store and as the Agents page has a file of its own; the page left, by whichever way,
//  before the database has let go of it: offered at the next opening, never written by itself. Nor is it Saved when that fails)
for (const [name, as] of [["", (s) => s], ["-own-file", (s) => draftsAlsoOf(s, "named")]]) for (const end of ["left", "failed"]) {
  const f = fakeFile("A"), ls = storage(10), db = fakeDb(), t = fakeTimers(), a = editor(f, as(browserDrafts(ls, db)), t);
  a.type("B".repeat(160)); await settle(); let go; db.hold = new Promise((ok) => (go = ok)); a.type("A"); await settle();
  let left = null; void a.saver.settle().then((x) => (left = x)); await settle(); const st = a.saver.state.k, waits = left === null;
  let after = "", db2 = later(db);
  if (end === "failed") { db.abort = true; go(); await settle(); after = a.saver.state.k; db.abort = false; db.hold = null; db2 = later(db); }
  t.q = []; a.saver.disposed = true;
  const names = await notSaved(f, ls, db2), c = editor(f, as(browserDrafts(ls, db2)), t), r = await c.saver.recover(f.text); t.fire(); await settle();
  check("undone-no-room-page-" + end + name, st === "saving" && waits && (end === "left" || (after === "failed" && left === false)) && r.recovered === 1 && c.stale === 1 && f.writes === 0 && f.text === "A" && names === "/a.tex ask", { st, waits, after, left, r, stale: c.stale, writes: f.writes, names });
}
// (saved, and the page left: nothing of it stays, no note either. Left before the database had let go: the next opening sees to that)
{
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), a = editor(f, browserDrafts(ls, db), t);
  a.type("B"); await settle(); t.fire(); await settle(); await settle(); const saved = ls.length; db.stuck = true;
  void a.saver.flush(); void a.saver.flush(); await settle(); a.saver.disposed = true;
  check("left-saved-no-note", f.text === "B" && saved === 0 && ls.length === 0, { f: f.text, saved, ls: ls.length });
  const g = fakeFile("A"), db2 = fakeDb(), b = editor(g, browserDrafts(ls, db2), t);
  b.type("C"); await settle(); t.fire(); await tick(); db2.stuck = true; await settle(); b.saver.disposed = true; const note = ls.length, db3 = later(db2);
  const e = editor(g, browserDrafts(ls, db3), t), r = await e.saver.recover(g.text); await settle();
  check("left-over-note-cleared-at-the-next-opening", g.text === "C" && note === 1 && r.recovered === 0 && ls.length === 0 && db3.drafts.length === 0, { g: g.text, note, r, ls: ls.length, rows: db3.drafts.length });
}
// (…and a text turned down just as another tab clears such a note, which read it unmarked: it stays, to be asked about)
for (const room of [true, false]) {
  const ls = storage(Infinity), db = fakeDb(), W = "a".repeat(32), k = LS_PREFIX + "F:" + W, rec = { fid: "F", writerId: W, gen: 1, path: "/a.tex", baseRev: 1, text: "B".repeat(160), t: 5 };
  const one = browserDrafts(ls, db); one.put(rec); await settle(); ls.setItem(k, JSON.stringify({ over: 1 })); if (!room) ls.cap = ls.used?.() ?? k.length + 10;
  let go; db.hold = new Promise((ok) => (go = ok)); const read = browserDrafts(ls, db).all("F"); await settle();
  const put = one.put({ ...rec, t: 0, down: 1 }); go(); db.hold = null; await put; await read; await settle(); await settle();
  const l = await browserDrafts(ls, db).all("F"), again = await browserDrafts(ls, db).all("F"); await settle();
  check("turned-down-as-a-note-is-cleared" + (room ? "" : "-no-room"), [l, again].every((x) => x.length === 1 && x[0].text === rec.text && x[0].down) && (await browserDrafts(ls, db).all("F")).length === 1, { l: l.length, again: again.length, ls: ls.length });
}
// (…the same with editors: the text found in one tab is undone there, no version to be had, as another tab opens the file; the
//  removal before that hadn't come through)
for (const reader of [false, true]) {
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), a = editor(f, browserDrafts(ls, db), t), B = "B".repeat(160);
  a.type(B); await settle(); a.saver.disposed = true; t.q = []; let used = 0; for (let i = 0; i < ls.length; i++) used += ls.key(i).length + ls.getItem(ls.key(i)).length; ls.cap = used;
  // (its writes: the draft; the read on opening, the new draft, the old one's removal)
  db.stopAt = 4; const b = editor(f, browserDrafts(ls, db), t), first = await b.saver.recover(f.text); await settle();
  f.keepFail = new Error("full"); let go; db.hold = new Promise((ok) => (go = ok));
  const c = editor(f, browserDrafts(ls, db), t), opening = reader ? c.saver.recover(f.text) : null; await settle();
  b.type("A"); go(); db.hold = null; await opening; await settle(); const ok = await b.saver.settle(); await settle();
  const d = editor(f, browserDrafts(ls, db), t), again = await d.saver.recover(f.text); await settle();
  check("turned-down-as-another-tab-opens" + (reader ? "" : "-alone"), first.recovered === 1 && ok && again.recovered === 1 && d.stale === 1 && d.text === B && f.writes === 0, { first, ok, again, bar: d.stale, writes: f.writes });
}
// (typed fast: the database has the last text, and after the save neither store has any)
{
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), a = editor(f, browserDrafts(ls, db), t);
  for (let i = 1; i <= 30; i++) { a.type("x".repeat(i)); if (i % 7 === 0) await tick(); }
  await settle(); await settle(); const last = db.drafts.map((x) => x.text.length).join();
  t.fire(); await settle(); await settle();
  check("typed-fast", last === "30" && f.text.length === 30 && db.drafts.length === 0 && ls.length === 0, { last, rows: db.drafts.length, ls: ls.length });
}
// (turned down with no room in the storage to say so: the database says it, and it's asked about, not put in the file)
{
  const f = fakeFile("A"), ls = storage(Infinity), db = fakeDb(), t = fakeTimers(), W = "a".repeat(32);
  const d = browserDrafts(ls, db), rec = { fid: "F", writerId: W, gen: 1, path: "/a.tex", baseRev: 1, text: "B", t: 5 };
  d.put(rec); await settle(); ls.cap = 1; await (async () => d.put({ ...rec, t: 0, down: 1 }))().catch(() => {});
  const e = editor(f, browserDrafts(ls, db), t); await e.saver.recover(f.text); t.fire(); await settle();
  check("turned-down-said-in-the-database", e.stale === 1 && f.text === "A", { stale: e.stale, f: f.text });
}

// ---- moved-drafts.ts: a .tex known by its name (a computer's) renamed or moved in Files, its unsaved text with it
{
  const ls = storage(Infinity), db = fakeDb(), held = new Set();
  globalThis.localStorage = ls; globalThis.indexedDB = db;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: { query: async () => ({ held: [...held].map((name) => ({ name })) }) } } });
  const { docOf, draftsMoved, moveDrafts } = await import("./moved-drafts.ts"), { DRAFT_OPEN, draftsHere } = await import("./drafts.ts");
  const M = "machine:one", d = browserDrafts(ls, db), W = (c) => c.repeat(32), id = (path, place = M) => docOf(place, path);
  const put = async (w, path, text, more) => { await d.put({ fid: await id(path), writerId: W(w), gen: 3, path, baseRev: 7, text, t: 5, ...more }); };
  const has = async (path, place) => (await d.all(await id(path, place))).map((x) => [x.text, x.path, x.baseRev, x.down ?? 0].join()).sort().join("|");
  const go = async (from, to, place = M, was = M) => { moveDrafts({ place: was, path: from }, { place, path: to }); await draftsMoved(); await settle(); };
  await put("a", "/p/one.tex", "one"); await put("b", "/p/one.tex", "down", { down: 1 }); await put("c", "/p/one.tex.tex", "other"); await settle();
  await go("/p/one.tex", "/p/new.tex");
  check("renamed-goes-along", (await has("/p/new.tex")) === "down,/p/new.tex,7,1|one,/p/new.tex,7,0" && (await has("/p/one.tex")) === "" && (await has("/p/one.tex.tex")) === "other,/p/one.tex.tex,7,0", [await has("/p/new.tex"), await has("/p/one.tex"), await has("/p/one.tex.tex")]);
  await go("/p", "/q/r");
  check("renamed-folder", (await has("/q/r/new.tex")).startsWith("down,/q/r/new.tex") && (await has("/q/r/one.tex.tex")) === "other,/q/r/one.tex.tex,7,0" && (await has("/p/new.tex")) === "", await has("/q/r/new.tex"));
  await go("/q/r/one.tex.tex", "/x.tex", "machine:two");
  check("moved-to-another-computer", (await has("/x.tex", "machine:two")) === "other,/x.tex,7,0" && (await has("/q/r/one.tex.tex")) === "", await has("/x.tex", "machine:two"));
  // (the same path on another computer: not its file)
  await put("d", "/same.tex", "mine"); await go("/same.tex", "/else.tex", "machine:two", "machine:two");
  check("another-computers-file-renamed", (await has("/same.tex")) === "mine,/same.tex,7,0", await has("/same.tex"));
  held.add(DRAFT_OPEN + W("d")); await go("/same.tex", "/then.tex");
  check("renamed-open-editors-own-stays", (await has("/same.tex")) === "mine,/same.tex,7,0" && (await has("/then.tex")) === "", [await has("/same.tex"), await has("/then.tex")]);
  // (there and back, and so again: still found, by the one opening it and by an export)
  await put("e", "/to.tex", "back"); await settle(); for (const _ of [1, 2]) { await go("/to.tex", "/fro.tex"); await go("/fro.tex", "/to.tex"); }
  const all = (await draftsHere()).drafts.filter((x) => x.text === "back").map((x) => x.path).join();
  check("renamed-there-and-back", (await has("/to.tex")) === "back,/to.tex,7,0" && (await has("/fro.tex")) === "" && all === "/to.tex", [await has("/to.tex"), await has("/fro.tex"), all]);
  // (two renames at once, the editor just closed: it's where the file is in the end)
  setTimeout(() => held.clear(), 120); moveDrafts({ place: M, path: "/same.tex" }, { place: M, path: "/s2.tex" }); await go("/s2.tex", "/s3.tex");
  check("renamed-twice-as-it-closes", (await has("/s3.tex")) === "mine,/s3.tex,7,0" && (await has("/same.tex")) === "" && (await has("/s2.tex")) === "", await has("/s3.tex"));
  // (another account here while it waits for the editor to close: the text stays the first one's, where it was)
  ls.setItem("sagebrush-signed-in", "one"); await put("f", "/acct.tex", "first's"); held.add(DRAFT_OPEN + W("f")); moveDrafts({ place: M, path: "/acct.tex" }, { place: M, path: "/acct2.tex" });
  await new Promise((ok) => setTimeout(ok, 60)); ls.setItem("sagebrush-signed-in", "two"); held.clear(); await draftsMoved(); await settle();
  const other = await has("/acct2.tex"); ls.setItem("sagebrush-signed-in", "one");
  check("renamed-as-the-account-changes", other === "" && (await has("/acct.tex")) === "first's,/acct.tex,7,0" && (await has("/acct2.tex")) === "", [other, await has("/acct.tex"), await has("/acct2.tex")]);
}

const failed = results.filter(([, ok]) => !ok);
console.log(`${results.length - failed.length}/${results.length} autosave checks passed`);
if (failed.length) process.exit(1);
