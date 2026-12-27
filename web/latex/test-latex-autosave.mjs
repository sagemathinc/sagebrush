// ci: checks.3 order=108 runner=bun
// (no browser, about 1 s: autosave.ts alone, with fakes; in CI through the registry, as test-latex-run and -units are)
// The LaTeX editor's autosave (autosave.ts; plan U8 r6, on top of #599), without a browser: a fake file (revisions,
// writes that can be held or made to fail), a fake page modelling page.ts's writeText (#599: compare-and-swap on the
// revision its saved text came from; a change made elsewhere opens its bar, and nothing is written while it asks),
// fake drafts (per fid and writer) and manual timers. Each case is one of the plan's: snapshots, one write at a time,
// the bar, settling, failures, two writers, recovery, closing.
//   bun web/latex/test-latex-autosave.mjs
import { AutoSaver, DEBOUNCE_MS } from "./autosave.ts";
import { browserDrafts, LS_PREFIX } from "./drafts.ts";
import { leaver } from "./leave.ts";

const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 600)); };
const tick = () => new Promise((r) => setTimeout(r, 0));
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

{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  d.putFail = new Error("QuotaExceededError");
  e.type("mine"); t.fire(); await settle();
  check("file-write-despite-draft-quota", f.text === "mine" && e.saver.state.k === "saved", { text: f.text, state: e.saver.state });
}

{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  d.putFail = new Error("full"); e.type("mine");
  f.outside("other"); e.page.conflict = true; e.saver.held();
  await e.saver.flush();
  check("no-draft-while-conflicted", e.saver.failed && !await e.saver.settle() && !e.draft(), e.saver.state);
}

{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let abort; d.putAsync = new Promise((_, reject) => { abort = reject; });
  e.type("large"); d.putAsync = null; e.type("small");
  await e.saver.flush(); abort(new Error("aborted")); await settle();
  check("old-draft-abort-after-save", f.text === "small" && e.saver.state.k === "saved", e.saver.state);
}

{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  f.failNext = new Error("offline"); e.type("mine"); await e.saver.flush();
  e.type("start"); t.fire(); await settle();
  check("undo-after-failed-write", !e.saver.failed && e.saver.state.k === "saved" && f.writes === 0, e.saver.state);
}

// A draft recovered with no room for this editor's own copy, then written: the old draft must not come back over later text.
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t);
  a.type("old draft"); t.q = [];
  const e = editor(f, d, t); d.putFail = new Error("full");
  let release; f.hold = new Promise((yes) => { release = yes; });
  await e.saver.recover(f.text);
  const until = a.draft()?.text;
  release(); f.hold = null;
  t.fire(); await settle();
  e.type("newer text"); t.fire(); await settle();
  d.putFail = null;
  const n = editor(f, d, t), r = await n.saver.recover(f.text);
  check("recovered-draft-written-is-over", until === "old draft" && f.text === "newer text" && !a.draft() && !r.recovered && n.text === "newer text" && !n.stale, { until, f: f.text, a: a.draft(), r, n: n.text });
}
// ...but what the other tab, open still, types after that stays.
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t);
  a.type("theirs 1"); t.q = [];
  const e = editor(f, d, t); d.putFail = new Error("full");
  await e.saver.recover(f.text);
  d.putFail = null; a.type("theirs 2"); t.q = [];
  await e.saver.flush();
  check("recovered-draft-newer-stays", f.text === "theirs 1" && a.draft()?.text === "theirs 2", { f: f.text, a: a.draft() });
}

// Undone while the write of what is undone is under way, with no room for a draft: that text is nowhere but in the editor.
for (const large of [false, true]) {
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let release, abort; f.hold = new Promise((r) => (release = r));
  e.type("mine"); t.fire(); await tick();
  if (large) d.putAsync = new Promise((_, no) => (abort = no)); else d.putFail = new Error("full");
  e.type("start"); abort?.(new Error("full")); await settle();
  const during = e.saver.failed;
  release(); f.hold = null; await settle(); t.fire(); await settle();
  check(`undo-during-write-when-full${large ? "-large" : ""}`, during && f.text === "start" && !e.saver.failed && e.saver.state.k === "saved", { during, f: f.text, st: e.saver.state });
}

// Undo while the previous text is on its way to the file. It still matches the old
// baseline when the draft fails. A change elsewhere then prevents saving the undo.
for (const keep of [false, true]) {
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("mine");
  const g = e.saver.gen;
  let finish, writing;
  if (keep) {
    f.outside("theirs"); e.page.conflict = e.page.acting = true; e.saver.held();
  } else {
    f.hold = new Promise((yes) => { finish = yes; });
    writing = e.saver.flush();
  }
  d.putFail = new Error("full"); e.type("start");
  if (keep) {
    await e.saver.flush(); // blur while Keep mine is still running
    f.outside("mine"); e.page.savedText = f.text; e.page.docRev = f.rev;
    e.page.conflict = e.page.acting = false; e.saver.settled(g);
  } else { finish(); await writing; }
  f.outside("changed again"); e.page.conflict = true; e.saver.held();
  const safe = await e.saver.settle();
  check("undo-without-draft-during-" + (keep ? "keep-mine" : "save"), !safe && e.saver.failed && !e.draft() && f.text === "changed again", { safe, state: e.saver.state });
}

// A switch just after Undo must wait for the older write and save the undo against its result.
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let finish; f.hold = new Promise((yes) => { finish = yes; });
  e.type("mine"); const writing = e.saver.flush();
  d.putFail = new Error("full"); e.type("start");
  let left = false;
  const closing = e.saver.dispose().then((ok) => { left = true; return ok; });
  await tick(); const early = left;
  finish(); await writing; const ok = await closing;
  check("switch-waits-for-undo", !early && ok && f.text === "start" && f.writes === 2 && !e.saver.failed, { early, ok, file: f.text, writes: f.writes });
}

// Undo to the saved file, with no room left for another draft. Reopening must respect the undo.
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("abandoned");
  d.putFail = new Error("full"); e.type("start");
  await e.saver.dispose(); t.q = []; d.putFail = null;
  const next = editor(f, d, t);
  const r = await next.saver.recover(f.text);
  check("undo-reopen-when-full", !r.recovered && next.text === "start", { r, text: next.text });
}

// On restart there may be several drafts and only room to save some as versions.
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const a = editor(f, d, t), b = editor(f, d, t);
  a.type("A"); b.type("B"); t.q = [];
  const e = editor(f, d, t);
  e.page.io.keepVersion = async (text) => { if (text === "B") throw new Error("disk full"); f.versions.push(text); };
  const r = await e.saver.recover(f.text);
  check("recovery-partial-warning", r.kept === 1 && e.saver.state.k === "left" && !a.draft() && b.draft()?.text === "B", { r, st: e.saver.state });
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
// (the adopted draft's own record not durable (a large one whose write failed), nor written: the old writer's draft kept)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers();
  const old = editor(f, d, t); old.type("only copy"); t.q = [];
  const e = editor(f, d, t);
  d.putAsync = Promise.reject(new Error("idb aborted")); d.putAsync.catch(() => {});
  f.failNext = new Error("offline");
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

// ---- A draft goes for one of two reasons only: its own text was written, or the person undid it; "Saved" is said only
// where the file has what is shown and no draft of it is left.
const reopen = async (f, d, t) => { t.q = []; d.putFail = null; const n = editor(f, d, t), r = await n.saver.recover(f.text); return { ...r, text: n.text, stale: n.stale }; };
// (another editor's draft recovered with no room for one more, and replaced at once: written first, as it was)
{
  const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t);
  a.type("A"); t.q = [];
  const e = editor(f, d, t); d.putFail = new Error("full");
  await e.saver.recover(f.text);
  e.type("Only B"); await settle(); t.fire(); await settle();
  check("recovered-no-room-written-before-replaced", f.text === "Only B" && f.versions.includes("A") && !a.draft() && e.saver.state.k === "saved", { f, a: a.draft(), st: e.saver.state });
}
// (...that write refused, or the bar asking first: another text saved then doesn't take the draft with it, and it says so)
for (const how of ["refused", "keep-mine", "use-theirs"]) {
  const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t);
  a.type("A"); t.q = [];
  if (how === "refused") f.failNext = new Error("offline"); else f.outside("theirs");
  const e = editor(f, d, t); d.putFail = new Error("full");
  await e.saver.recover(f.text); await settle();
  e.type("Only B");
  if (how === "refused") { t.fire(); await settle(); }
  else {
    // (as page.ts: the text is in the file, or in a copy beside it, and theirs is shown)
    const g = e.saver.gen, mine = e.text;
    if (how === "keep-mine") f.outside(mine); else e.text = f.text;
    e.page.savedText = f.text; e.page.docRev = f.rev; e.page.conflict = false;
    e.saver.settled(g, mine); await settle();
  }
  const st = e.saver.state.k, left = a.draft()?.text, safe = await e.saver.dispose(), n = await reopen(f, d, t);
  check("recovered-replaced-stays-" + how, f.text === (how === "use-theirs" ? "theirs" : "Only B") && left === "A" && st === "left" && !e.saver.failed && safe && n.recovered === 1 && n.text === "A" && n.stale === 1, { f: f.text, left, st, safe, n });
}
// (...undone: it doesn't come back, and is kept as a version)
{
  const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t);
  a.type("A"); t.q = [];
  const e = editor(f, d, t); d.putFail = new Error("full"); f.failNext = new Error("offline");
  await e.saver.recover(f.text); await settle();
  e.type("old"); await settle();
  check("recovered-undone-is-over", !a.draft() && f.versions.includes("A") && e.saver.state.k === "saved" && (await reopen(f, d, t)).text === "old", { a: a.draft(), st: e.saver.state });
}
// (typed and undone while a write is under way, with no room for the undo's draft: the write refused, or done)
for (const refused of [true, false]) {
  const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let finish; f.hold = new Promise((yes) => { finish = yes; });
  e.type("A"); const writing = e.saver.flush(); await tick();
  if (refused) f.failNext = new Error("offline"); else e.type("X");
  d.putFail = new Error("full"); e.type(refused ? "old" : "A");
  finish(); f.hold = null; await writing; t.fire(); await settle();
  const st = e.saver.state.k, left = e.draft()?.text, n = await reopen(f, d, t);
  check("undone-during-a-write-" + (refused ? "refused" : "done"), f.text === (refused ? "old" : "A") && st === "saved" && left === undefined && !n.recovered && n.text === f.text, { f: f.text, st, left, n });
}
// (...or while Keep mine is)
{
  const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  e.type("mine"); f.outside("theirs"); t.fire(); await settle();
  const g = e.saver.gen; e.page.acting = true;
  e.type("X"); d.putFail = new Error("full"); e.type("mine");
  f.outside("mine"); e.page.savedText = f.text; e.page.docRev = f.rev; e.page.conflict = e.page.acting = false;
  e.saver.settled(g, "mine"); await settle();
  const st = e.saver.state.k, left = e.draft()?.text, n = await reopen(f, d, t);
  check("undone-during-keep-mine", st === "saved" && left === undefined && !n.recovered && n.text === "mine", { st, left, n });
}
// (drafts found on open and not kept as versions; one that stays as another account is in: not Saved)
{
  const f = fakeFile(), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t), b = editor(f, d, t);
  a.type("A"); b.type("B"); t.q = []; f.keepFail = new Error("no space");
  const e = editor(f, d, t); await e.saver.recover(f.text); await settle();
  const open = e.saver.state.k; e.type("C"); t.fire(); await settle();
  check("drafts-left-not-saved", open === "left" && f.text === "C" && e.saver.state.k === "left" && !e.saver.failed && !!a.draft() && !!b.draft(), { open, st: e.saver.state });
  const s = editor(f, d, t); s.type("own"); s.page.io.shut = () => "another account"; s.type("C"); await s.saver.flush();
  check("shut-draft-left-not-saved", s.saver.state.k === "left" && s.draft()?.text === "own", { st: s.saver.state, d: s.draft() });
}
// (many orders, one editor's draft recovered by another, with room or without, writes slow or refused, the file changed
//  elsewhere: a draft gone was written, undone or gone on from in its own editor; "Saved" only as said above)
{
  const soon = async () => { for (let i = 0; i < 60; i++) await null; };
  let seed = 7, bad = null, saved = 0, left = 0;
  const rnd = (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >> 12) % n;
  for (let run = 0; run < 400 && !bad; run++) {
    const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t), log = [];
    a.type("A"); t.q = [];
    if (rnd(4) === 0) f.outside("theirs");
    const e = editor(f, d, t), at = f.text; let undone = false, finish = null;
    const ok = () => {
      const k = e.saver.state.k;
      if (k === "saved") { saved++; if (e.text !== f.text || d.m.size) bad = { why: "Saved", run, log, f: f.text, shown: e.text, d: [...d.m.values()] }; }
      if (k === "left") { left++; if (!d.m.size) bad = { why: "none is left", run, log }; }
      if (!a.draft() && !undone && ![f.text, ...f.versions].includes("A") && e.draft()?.text === undefined && !log.includes("room")) bad = { why: "lost", run, log };
    };
    if (rnd(4)) d.putFail = new Error("full"); else log.push("room");
    if (rnd(3) === 0) f.failNext = new Error("offline");
    await e.saver.recover(f.text); await soon(); ok();
    for (let i = 0; i < 12 && !bad; i++) {
      const o = rnd(8);
      if (o === 0) { e.type("B" + rnd(3)); log.push("type " + e.text); }
      else if (o === 1) { e.type(e.page.savedText); if (e.text === at) undone = true; log.push("undo"); }
      else if (o === 2) { t.fire(); log.push("timer"); }
      else if (o === 3) { d.putFail = d.putFail ? null : new Error("full"); log.push(d.putFail ? "full" : "room"); }
      else if (o === 4 && !finish) { let y; f.hold = new Promise((r) => (y = r)); finish = y; log.push("slow"); }
      else if (o === 5 && finish) { finish(); f.hold = finish = null; log.push("done"); }
      else if (o === 6 && !f.failNext) { f.failNext = new Error("offline"); log.push("refuse"); }
      else if (o === 7 && e.page.conflict) {
        const g = e.saver.gen, mine = e.text; f.outside(mine); e.page.savedText = f.text; e.page.docRev = f.rev; e.page.conflict = false;
        e.saver.settled(g, mine); log.push("keep mine");
      }
      await soon(); ok();
    }
    finish?.(); f.hold = null; await soon();
  }
  check("drafts-in-many-orders", !bad && saved > 200 && left > 20, bad ?? { saved, left });
}

const full = () => new Error("quota");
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
  old.type(EARLY); t.q = [];
  const e = editor(f, d, t); await e.saver.recover(f.text); d.putFail = full(); f.keepFail = new Error("no room for a version"); e.type(ORIG);
  const left = await e.saver.settle(), st = e.saver.state;
  f.keepFail = null; const then = await e.saver.settle(); await settle();
  check("turned-down-unrecorded-asks", !left && st.k === "failed" && then && e.saver.state.k === "saved" && !old.draft() && f.versions.includes(EARLY), { left, st, then, now: e.saver.state });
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
  old.type(EARLY); t.q = []; f.keepFail = full();
  const e = editor(f, d, t); await e.saver.recover(f.text); ls.cap = ls.used() + 300; e.type(ORIG); await settle(); ls.cap = Infinity; f.keepFail = null;
  const n = editor(f, d, t), p = n.page; await n.saver.recover(f.text); const asked = n.stale, g = n.saver.gen;
  if (keep) f.outside(EARLY); else n.text = ORIG;
  p.savedText = f.text; p.docRev = f.rev; p.conflict = false; n.saver.settled(g); await settle();
  check("turned-down-answered-" + (keep ? "keep" : "theirs"), asked === 1 && f.text === (keep ? EARLY : ORIG) && (await d.all("F")).length === 0 && n.saver.state.k === "saved" && (keep || f.versions.includes(EARLY)), { asked, rows: (await d.all("F")).length, st: n.saver.state });
}

const failed = results.filter(([, ok]) => !ok);
console.log(`${results.length - failed.length}/${results.length} autosave checks passed`);
if (failed.length) process.exit(1);
