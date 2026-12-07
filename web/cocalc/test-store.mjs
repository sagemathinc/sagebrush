// ci: web-runner order=470 runner=bun
// web/cocalc/store.js (S1, M1: open and the change check) against a fake file-sync client and fake timers: each case
// is a row of the document-layer annex's test matrix (S-xx), so a store that reloads over unsaved work, polls at the
// wrong rate, or writes in M1 fails here.
//   bun web/cocalc/test-store.mjs
import { CocalcProjectStore, CHECK_HIDDEN_MS, CHECK_VISIBLE_MS, MAX_NOTEBOOK_BYTES } from "./store.js";

let checks = 0;
const fails = [];
const ok = (cond, what) => {
  checks++;
  if (!cond) { fails.push(what); console.log("FAIL " + what); }
};

const nb = (src) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", language: "python", display_name: "Python 3" } }, cells: [{ id: "c1", cell_type: "code", source: src, metadata: {}, outputs: [], execution_count: null }] }, null, 1);

// (a project of one file: its text, its version, and a log of calls; errors to throw next, by call)
function project(text, { size } = {}) {
  const p = { text, ver: 1, missing: false, size, calls: [], fail: {} };
  const version = () => ({ size: p.size ?? p.text.length, mtime_ns: String(p.ver * 1000), ino: 7 });
  p.files = {
    versions: async (paths) => {
      p.calls.push("versions");
      if (p.fail.versions?.length) throw p.fail.versions.shift();
      return paths.map((path) => (p.missing ? { path, missing: true } : { path, ...version() }));
    },
    read: async () => {
      p.calls.push("read");
      if (p.fail.read?.length) throw p.fail.read.shift();
      return { bytes: new TextEncoder().encode(p.text), version: version(), sha256: "x" };
    },
    writeIfUnchanged: async () => { p.calls.push("write"); throw new Error("M1 must not write"); },
    create: async () => { p.calls.push("create"); throw new Error("M1 must not create"); },
  };
  p.edit = (t) => { p.text = t; p.ver++; };
  p.touch = () => { p.ver++; };
  p.count = (k) => p.calls.filter((c) => c === k).length;
  return p;
}
// (fake timers and visibility: advance(ms) runs what is due, in order, letting each one's promises settle)
function clock() {
  const c = { now: 0, timers: [], hidden: false, vis: new Set(), seq: 0 };
  c.env = {
    setTimeout: (f, ms) => { const t = { f, at: c.now + ms, id: ++c.seq }; c.timers.push(t); return t; },
    clearTimeout: (t) => { c.timers = c.timers.filter((x) => x !== t); },
    hidden: () => c.hidden,
    onVisibility: (cb) => { c.vis.add(cb); return () => c.vis.delete(cb); },
  };
  c.settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  c.advance = async (ms) => {
    const end = c.now + ms;
    for (;;) {
      c.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const t = c.timers[0];
      if (!t || t.at > end) break;
      c.timers.shift(); c.now = t.at; t.f(); await c.settle();
    }
    c.now = end; await c.settle();
  };
  c.setHidden = async (h) => { c.hidden = h; for (const cb of [...c.vis]) cb(); await c.settle(); };
  return c;
}
function session({ write = true } = {}) {
  const s = { rev: "r1", handlers: {}, caps: { write } };
  s.placementRevision = () => s.rev;
  s.on = (ev, cb) => { (s.handlers[ev] ??= new Set()).add(cb); return () => s.handlers[ev].delete(cb); };
  s.emit = (ev) => { for (const cb of [...(s.handlers[ev] ?? [])]) cb(); };
  return s;
}
async function open(text = nb("x = 1"), o = {}) {
  const p = project(text, o), c = clock(), s = session(o);
  const store = new CocalcProjectStore({ files: p.files, session: s, path: "hw/lab1.ipynb", env: c.env });
  const states = [], docs = [];
  store.onState((st) => states.push(st));
  store.subscribe((d) => docs.push(d));
  const doc = await store.load();
  return { p, c, s, store, doc, states, docs, last: () => states.at(-1) };
}

// S-01 (open): the file is read once, as the document; the state is clean
{
  const t = await open();
  ok(t.doc.cells?.[0]?.code === "x = 1" && t.store.diskText === nb("x = 1"), "open: the document is the project's file");
  ok(t.p.count("read") === 1 && t.last().state === "clean", "open: one read, state clean");
  t.store.close();
}
// S-32: read-only caps
{
  const t = await open(nb("y"), { write: false });
  ok(t.last().state === "readOnly", "read-only caps: state readOnly");
  t.store.close();
}
// S-33 / F17: too large, invalid JSON, missing: a placeholder, nothing read beyond what's needed, nothing written
{
  const big = await open(nb("z"), { size: MAX_NOTEBOOK_BYTES + 1 });
  ok(big.last().state === "refused" && big.p.count("read") === 0 && /too large/.test(big.doc.cells[0].code), "over 50 MB: refused before any read");
  const bad = await open("{not json");
  ok(bad.last().state === "refused" && /can't be read as a notebook/.test(bad.doc.cells[0].code), "invalid JSON: refused with the reason");
  ok(bad.c.timers.length === 0, "a refused file isn't checked");
  {
    // (a service error's message is remote text: never in the notebook's Markdown, only in the state's problem)
    const p = project(nb("q")), c = clock(), s = session();
    p.fail.read = [Object.assign(new Error("<img src=x onerror=alert(1)> [click](javascript:x)"), { code: "OFFLINE" })];
    const st = new CocalcProjectStore({ files: p.files, session: s, path: "hw/q.ipynb", env: c.env });
    let last; st.onState((x) => (last = x));
    const d = await st.load();
    ok(!/img|javascript|click/.test(d.cells[0].code) && /onerror/.test(last.problem), "a service error's message stays out of the Markdown placeholder (in the state's problem only)");
    st.close();
  }
  for (const t of [big, bad]) t.store.close();
}
// the cadence (annex §1.6): 10 s visible, 60 s hidden, at once when shown again; an unchanged version means no read
{
  const t = await open();
  await t.c.advance(CHECK_VISIBLE_MS - 1);
  ok(t.p.count("versions") === 1, "no check before 10 s (the one at open only)");
  await t.c.advance(1);
  ok(t.p.count("versions") === 2 && t.p.count("read") === 1, "a check at 10 s; an unchanged version reads nothing");
  await t.c.setHidden(true);
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.p.count("versions") === 2, "hidden: no check at the visible rate");
  await t.c.advance(CHECK_HIDDEN_MS - CHECK_VISIBLE_MS);
  ok(t.p.count("versions") === 3, "hidden: a check at 60 s");
  await t.c.setHidden(false);
  await t.c.advance(0);
  ok(t.p.count("versions") === 4, "shown again: a check at once");
  t.store.close();
  await t.c.advance(CHECK_HIDDEN_MS * 2);
  ok(t.p.count("versions") === 4, "closed: no more checks");
}
// S-09: a CoCalc edit, nothing unsaved here: a silent reload, with the notice
{
  const t = await open();
  t.p.edit(nb("x = 2"));
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.docs.length === 1 && t.docs[0].cells[0].code === "x = 2", "S-09: reloaded silently with the new document");
  ok(t.last().state === "clean" && /Reloaded: changed outside Sagebrush/.test(t.last().problem ?? ""), "S-09: the notice is shown");
  ok(t.store.diskText === nb("x = 2"), "S-09: the new text is the base");
  t.store.close();
}
// a new version with the same text (a touch, or an echo): no reload
{
  const t = await open();
  t.p.touch();
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.docs.length === 0 && t.p.count("read") === 2, "same text, new version: read, not reloaded");
  t.p.touch();
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.docs.length === 0, "and still not reloaded");
  t.store.close();
}
// S-10 / S-39: a CoCalc edit with unsaved edits here (keystrokes count at once): never a reload, the dialog's state
{
  const t = await open();
  t.store.markEdited();
  t.p.edit(nb("x = 3"));
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.docs.length === 0 && t.last().state === "diskChanged" && t.last().disk?.doc?.cells[0].code === "x = 3", "S-10: unsaved edits: diskChanged with the disk document, no reload");
  t.store.close();
}
// S-18: a running cell counts as unsaved
{
  const t = await open();
  t.store.runStarted();
  t.p.edit(nb("x = 4"));
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.docs.length === 0 && t.last().state === "diskChanged", "S-18: a running cell: diskChanged, not a reload");
  t.store.close();
}
// S-25 / D3: after a placement change, a changed file asks even with nothing unsaved
{
  const t = await open();
  t.s.rev = "r2"; t.s.emit("placementChanged");
  t.p.edit(nb("older"));
  await t.c.advance(0);
  ok(t.docs.length === 0 && t.last().state === "diskChanged" && /moved or restored/.test(t.last().problem), "S-25: after a host change: never a silent reload");
  t.store.close();
}
// S-17: changed to something that isn't a notebook: diskChanged, no reload, no document
{
  const t = await open();
  t.p.edit("{broken");
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.docs.length === 0 && t.last().state === "diskChanged" && t.last().disk.doc === null, "S-17: not a notebook any more: diskChanged, no reload");
  t.store.close();
}
// S-19 / F16: deleted, then back
{
  const t = await open();
  t.p.missing = true;
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.last().state === "missing" && /deleted or renamed/.test(t.last().problem), "S-19: deleted in CoCalc: state missing");
  t.p.missing = false;
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.last().state === "clean", "and back: state clean again");
  t.store.close();
}
// S-59 (part): an auth lapse pauses checking; Reconnect checks at once
{
  const t = await open();
  t.s.emit("authLapse");
  await t.c.advance(CHECK_VISIBLE_MS * 3);
  ok(t.last().state === "paused" && t.p.count("versions") === 1, "auth lapse: paused, no checks");
  t.p.edit(nb("x = 5"));
  t.s.emit("reconnected");
  await t.c.advance(0);
  ok(t.p.count("versions") === 2 && t.docs.at(-1)?.cells[0].code === "x = 5", "reconnected: a check at once, and the missed change applied");
  t.store.close();
}
// S-20 (part): transport errors back off 1, 2, 4 ... s, then the normal rate again
{
  const t = await open();
  const off = () => Object.assign(new Error("offline"), { code: "OFFLINE" });
  t.p.fail.versions = [off(), off(), off()];
  await t.c.advance(CHECK_VISIBLE_MS);        // fails (1st): next in 1 s
  await t.c.advance(1000);                     // fails (2nd): next in 2 s
  await t.c.advance(2000);                     // fails (3rd): next in 4 s
  const n = t.p.count("versions");
  await t.c.advance(3999);
  ok(t.p.count("versions") === n, "backoff: no check before 4 s");
  await t.c.advance(1);
  ok(t.p.count("versions") === n + 1, "backoff: a check at 4 s, which succeeds");
  await t.c.advance(CHECK_VISIBLE_MS - 1);
  ok(t.p.count("versions") === n + 1, "after a success: the normal 10 s again");
  t.store.close();
}
// S-27: RATE_LIMITED waits retryMs
{
  const t = await open();
  t.p.fail.versions = [Object.assign(new Error("429"), { code: "RATE_LIMITED", retryMs: 7000 })];
  await t.c.advance(CHECK_VISIBLE_MS);
  const n = t.p.count("versions");
  await t.c.advance(6999);
  ok(t.p.count("versions") === n, "429: no check before retryMs");
  await t.c.advance(1);
  ok(t.p.count("versions") === n + 1, "429: a check at retryMs");
  t.store.close();
}
// a check whose read is still out when the page closes, or the sign-in lapses: nothing it found is applied
for (const ev of ["close", "authLapse"]) {
  const t = await open();
  let release;
  const gate = new Promise((r) => (release = r));
  const read = t.p.files.read;
  t.p.files.read = async (path) => { await gate; return read(path); };
  t.p.edit(nb("late"));
  const pending = t.c.advance(CHECK_VISIBLE_MS);
  await t.c.settle();
  if (ev === "close") t.store.close(); else t.s.emit("authLapse");
  release();
  await pending; await t.c.settle();
  ok(t.docs.length === 0 && t.store.diskText === nb("x = 1"), `a read still out at ${ev}: its result is not applied`);
  if (ev === "close") ok(t.c.timers.length === 0, "closed mid-check: nothing scheduled after");
  t.store.close();
}
// repeated READ failures (versions fine) back off too: the streak resets only when a whole check succeeds (Codex review)
{
  const t = await open();
  const off = () => Object.assign(new Error("offline"), { code: "OFFLINE" });
  t.p.fail.read = [off(), off(), off()];
  t.p.edit(nb("x = 9"));
  await t.c.advance(CHECK_VISIBLE_MS);        // read fails (1st): next in 1 s
  await t.c.advance(1000);                     // read fails (2nd): next in 2 s
  const n = t.p.count("read");
  await t.c.advance(1999);
  ok(t.p.count("read") === n, "read backoff: no read before 2 s after the 2nd failure");
  await t.c.advance(1);
  ok(t.p.count("read") === n + 1, "read backoff: a read at 2 s (3rd failure)");
  await t.c.advance(4000);
  ok(t.docs.at(-1)?.cells[0].code === "x = 9", "and after the streak, the change is applied");
  t.store.close();
}
// a server delay longer than the store's own 30 s cap is honored as given (Codex review)
{
  const t = await open();
  t.p.fail.versions = [Object.assign(new Error("moving"), { code: "PROJECT_MOVING", retryMs: 60000 })];
  await t.c.advance(CHECK_VISIBLE_MS);
  const n = t.p.count("versions");
  await t.c.advance(59999);
  ok(t.p.count("versions") === n, "retryMs 60 s: no check before 60 s");
  await t.c.advance(1);
  ok(t.p.count("versions") === n + 1, "retryMs 60 s: a check at 60 s");
  t.store.close();
}
// after an auth lapse with a read still out, the state stays paused (Codex review)
{
  const t = await open();
  let release; const gate = new Promise((r) => (release = r));
  const read = t.p.files.read;
  t.p.files.read = async (path) => { await gate; return read(path); };
  t.p.edit(nb("late2"));
  const pending = t.c.advance(CHECK_VISIBLE_MS);
  await t.c.settle();
  t.s.emit("authLapse");
  release(); await pending; await t.c.settle();
  ok(t.last().state === "paused", "auth lapse with a read out: the state stays paused");
  t.store.close();
}
// a read left over from before an auth lapse settles after reconnect: dropped; the fresh check publishes the newest (Codex review)
for (const outcome of ["ok", "AUTH_LAPSED"]) {
  const t = await open();
  let release; const gate = new Promise((r) => (release = r));
  const read = t.p.files.read;
  let first = true;
  t.p.files.read = async (path) => {
    if (first) { first = false; await gate; if (outcome !== "ok") throw Object.assign(new Error("lapsed"), { code: "AUTH_LAPSED" }); return { bytes: new TextEncoder().encode(nb("x = 2")), version: { size: 1, mtime_ns: "old", ino: 7 }, sha256: "old" }; }
    return read(path);
  };
  t.p.edit(nb("x = 2"));
  const pending = t.c.advance(CHECK_VISIBLE_MS);
  await t.c.settle();
  t.s.emit("authLapse");
  t.p.edit(nb("x = 3"));
  t.s.emit("reconnected");
  await t.c.advance(0);
  release(); await pending; await t.c.settle();
  ok(t.docs.length === 1 && t.docs[0].cells[0].code === "x = 3", `reconnect with a stale read (${outcome}): only the newest disk version is published`);
  ok(t.last().state !== "paused", `reconnect with a stale read (${outcome}): not paused again`);
  t.store.close();
}
// M1 never writes
{
  const t = await open();
  let refused = false;
  try { await t.store.save({ name: "lab1", mode: "python", cells: [] }); } catch (e) { refused = !!e.refused; }
  ok(refused && t.p.count("write") === 0 && t.p.count("create") === 0, "M1: save is refused, and nothing is written");
  t.store.close();
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
