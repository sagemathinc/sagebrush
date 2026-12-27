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
  await e.saver.recover(f.text);
  const until = a.draft()?.text;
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
  check("recovery-partial-warning", r.kept === 1 && r.remaining === 1 && !a.draft() && b.draft()?.text === "B", r);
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

// ---- another editor's draft put in this one, with no room for a copy of it here: whatever is typed, undone, refused or
// answered then, its text is in the file, a version or a draft, and one given up is never put over the file without asking
const kept = (f, d, text) => f.text === text || f.versions.includes(text) || [...d.m.values()].some((x) => x.text === text);
for (const how of ["saved", "refused", "keep-mine", "use-theirs"]) for (const versions of [true, false]) {
  const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t);
  a.type("A"); t.q = [];
  if (!versions) f.keepFail = full();
  if (how.includes("-")) f.outside("theirs");
  const e = editor(f, d, t); await e.saver.recover(f.text);
  const put = d.put; d.put = (x) => { if (!x.down) throw full(); return put(x); };   // (a mark is no longer than what it marks)
  e.type("A "); if (how === "refused") f.failNext = new Error("offline");
  if (how === "refused") { t.fire(); await settle(); }
  e.type("Only B");
  if (how.includes("-")) {
    const g = e.saver.gen, mine = e.text; if (how === "keep-mine") f.outside(mine); else e.text = f.text;
    e.page.savedText = f.text; e.page.docRev = f.rev; e.page.conflict = false; e.saver.settled(g);
  } else t.fire();
  await settle(); const st = e.saver.state.k, now = how === "use-theirs" ? "theirs" : "Only B", there = kept(f, d, "A"), safe = await e.saver.dispose();
  d.put = put; const n = editor(f, d, t), r = await n.saver.recover(f.text); t.fire(); await settle();
  check(`recovered-replaced-${how}-${versions ? "versions" : "no-versions"}`, st === "saved" && safe && there && f.text === now && r.recovered === n.stale, { st, safe, there, f: f.text, r, stale: n.stale });
}
// (written by Keep mine, and typed on meanwhile: it is over, not turned down)
{
  const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t);
  a.type("A"); t.q = []; f.outside("theirs"); d.putFail = full();
  const e = editor(f, d, t), p = e.page; await e.saver.recover(f.text);
  const g = e.saver.gen; e.type("A more"); f.outside("A"); p.savedText = "A"; p.docRev = f.rev; p.conflict = false; e.saver.settled(g, "A"); await settle();
  check("recovered-written-by-keep-mine", !a.draft() && e.saver.failed && f.versions.filter((x) => x === "A").length === 0, { a: a.draft(), st: e.saver.state, v: f.versions });
}
// (a large draft refused once its text is in the file: Saved stays; before that, leaving asks)
for (const written of [true, false]) {
  const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), e = editor(f, d, t);
  let abort; d.putAsync = new Promise((_, no) => { abort = no; }); e.type("large");
  if (written) await e.saver.flush(); else { f.outside("theirs"); e.page.conflict = true; e.saver.held(); }
  abort(full()); await settle();
  check("large-draft-refused-" + (written ? "after" : "before"), e.saver.failed === !written && (await e.saver.settle()) === written, e.saver.state);
}
// (random orders of all that, the other editor still open and typing now and then)
{
  let seed = 11, bad = null, saved = 0, asked = 0; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 500 && !bad; run++) {
    const f = fakeFile("old"), d = fakeDrafts(), t = fakeTimers(), a = editor(f, d, t), log = [];
    let last = "A", go = null; a.type("A"); t.q = [];
    if (!rnd(4)) f.outside("theirs");
    let room = !rnd(3); const put = d.put; d.put = (x) => { const was = d.m.get("F|" + x.writerId); if (!room && !(x.down && was)) throw full(); if (x.down && was?.gen > x.gen) return true; return put(x); };
    const e = editor(f, d, t); log.push(room ? "room" : "full", f.text); await e.saver.recover(f.text); await tick();
    for (let i = 0; i < 12 && !bad; i++) {
      const o = rnd(9);
      if (o === 0) e.type("B" + rnd(3)); else if (o === 1) e.type(e.page.savedText); else if (o === 2) t.fire(); else if (o === 3) room = !room;
      else if (o === 4) { if (go) { go(); go = f.hold = null; } else f.hold = new Promise((y) => (go = y)); }
      else if (o === 5) f.failNext = full(); else if (o === 6) f.keepFail = f.keepFail ? null : full();
      else if (o === 7 && e.page.conflict) { const g = e.saver.gen, mine = e.text; f.outside(mine); e.page.savedText = f.text; e.page.docRev = f.rev; e.page.conflict = false; e.saver.settled(g, mine); }
      else if (o === 8 && room && !rnd(3)) { a.text = last = "A" + i; a.saver.edited(); t.q = t.q.filter((h) => e.saver.timer === h); }
      log.push(o); for (let k = 0; k < 4; k++) await tick();
      if (e.saver.state.k === "saved" && !e.saver.pending) { saved++; if (e.text !== f.text || e.draft()) bad = { why: "Saved", run, log, f: f.text, e: e.text, d: e.draft() }; }
      // (typed over and not saved yet, it is the open editor's still, as any text typed over is)
      if (!kept(f, d, last) && e.text !== last && !e.saver.adopted) bad = { why: "lost", run, log, last, f, d: [...d.m.values()] };
      if (e.saver.pending && !go && !e.saver.failed && e.draft()?.text !== e.text) bad = { why: "no warning", run, log, st: e.saver.state };
    }
    go?.(); f.hold = null; for (let k = 0; k < 4; k++) await tick();
    // (undone here and its mark or version made: the next page asks, or has nothing)
    const over = last === "A" && e.text !== "A" && !e.saver.pending && !e.saver.failed; e.saver.disposed = true; t.q = [];
    const n = editor(f, d, t), at = f.text, r = await n.saver.recover(f.text); await tick();
    if (over) { if (r.recovered) asked++; if (r.recovered && !n.stale) bad ??= { why: "not asked", run, log, at, n: n.text }; }
  }
  check("recovered-random-orders", !bad && saved > 500 && asked > 20, bad ?? { saved, asked });
}

const failed = results.filter(([, ok]) => !ok);
console.log(`${results.length - failed.length}/${results.length} autosave checks passed`);
if (failed.length) process.exit(1);
