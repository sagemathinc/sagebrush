// ci: web-runner order=470 runner=bun
// web/cocalc/store.js (S1: open, the change check, and the save path) against a fake file-sync client and fake timers: each case
// is a row of the document-layer annex's test matrix (S-xx), so a store that reloads over unsaved work, polls at the
// wrong rate, or writes in M1 fails here.
//   bun web/cocalc/test-store.mjs
import { toIpynb } from "../notebook/ipynb.js";
import { fakeSession } from "./fake-session.js";
import { Drafts, SESSION_MARKER, draftKey } from "./drafts.js";
import { TYPING_MS, wireEntryWrites } from "./entry-writes.js";
import { openSession, RENEW_LEAD_MS } from "./session.js";
import { CocalcProjectStore, CHECK_HIDDEN_MS, CHECK_VISIBLE_MS, MAX_NOTEBOOK_BYTES, MIN_WRITE_GAP_MS as MIN_GAP } from "./store.js";

let checks = 0;
// (a real-time watchdog: the fake clock never moves on its own, so an awaited save that never settles would hang)
setTimeout(() => { console.log(`TIMEOUT after ${checks} checks`); process.exit(1); }, 30_000).unref?.();
const fails = [];
const ok = (cond, what) => {
  checks++;
  if (!cond) { fails.push(what); console.log("FAIL " + what); }
};

const nb = (src) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", language: "python", display_name: "Python 3" } }, cells: [{ id: "c1", cell_type: "code", source: src, metadata: {}, outputs: [], execution_count: null }] }, null, 1);

// (a project of one file: its text, its version, and a log of calls; errors to throw next, by call)
function project(text, { size } = {}) {
  const p = { text, ver: 1, missing: false, size, calls: [], fail: {}, writes: [] };
  const sha = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return "s" + h; };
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
      if (p.missing) throw Object.assign(new Error("gone"), { code: "NOT_FOUND" });
      return { bytes: new TextEncoder().encode(p.text), version: version(), sha256: sha(p.text) };
    },
    writeIfUnchanged: async (path, bytes, baseSha) => {
      p.calls.push("write");
      if (p.missing) throw Object.assign(new Error("gone"), { code: "NOT_FOUND" });
      if (p.fail.write?.length) { const f = p.fail.write.shift(); if (f.land) { p.text = new TextDecoder().decode(bytes); p.ver++; } throw f.err; }
      if (baseSha !== sha(p.text)) throw Object.assign(new Error("conflict"), { code: "CONFLICT", version: version() });
      p.text = new TextDecoder().decode(bytes); p.ver++; p.writes.push(p.text);
      return { version: version(), sha256: sha(p.text) };
    },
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
    now: () => c.now,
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
  const store = new CocalcProjectStore({ files: p.files, session: s, path: "hw/lab1.ipynb", env: c.env, writes: o.writes });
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
  // (#6276: run-only, so the page locks its edits and keeps its runs; a writable session's store isn't)
  const w = await open(nb("y"));
  ok(t.store.runOnly === true && w.store.runOnly === false, `read-only caps: runOnly, writable caps: not (${t.store.runOnly}, ${w.store.runOnly})`);
  w.store.close();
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
// ---- the save path (M2; annex §1.5, §1.7)
const docOf = (src) => ({ name: "lab1", mode: "python", cells: [{ id: "c1", type: "code", code: src }] });
for (const poll of [false, true]) {
  const t = await open(undefined, { writes: true });
  t.p.fail.write = [{ land: true, err: { code: "OFFLINE" } }];
  const doc = docOf("reply lost");
  t.store.markEdited();
  const first = t.store.save(doc);
  await t.c.settle(); await t.c.advance(500);
  const second = t.store.save(structuredClone(doc));
  if (poll) await t.store.check();
  await t.c.advance(500);
  ok(await first === "saved" && await second === "saved" && t.p.count("write") === 1 && t.store.state === "clean",
    "lost reply: identical snapshot resubmitted at 500 ms, both saved with one write" + (poll ? " despite a poll" : ""));
  t.store.close();
}
{
  const t = await open(undefined, { writes: true });
  t.p.fail.write = [{ land: true, err: { code: "OFFLINE" } }];
  t.store.markEdited();
  const first = t.store.save(docOf("reply lost"));
  await t.c.settle(); await t.c.advance(500);
  const second = t.store.save(docOf("reply lost"));
  t.p.edit(nb("changed outside"));
  await t.c.advance(500);
  ok((await first).policy === "ask" && (await second).policy === "ask" && t.p.count("write") === 1 && t.store.state === "diskChanged",
    "lost reply: a different file still asks on verification");
  t.store.close();
}
{
  const t = await open(undefined, { writes: true });
  const doc = { ...docOf("near limit"), metadata: { padding: "α".repeat(512) } };
  const size = MAX_NOTEBOOK_BYTES - 64;
  doc.metadata.padding += "x".repeat(size - Buffer.byteLength(toIpynb(doc)));
  t.store.markEdited(); await t.store.save(doc);
  t.p.size = Buffer.byteLength(t.p.text);
  const reopened = await t.store.load();
  ok(t.p.size === size && t.p.text === toIpynb(doc) && reopened.cells[0].code === "near limit",
    "last_saved: 64 bytes below the UTF-8 limit, omit the stamp and reopen");
  t.store.close();
}
{
  const t = await open(undefined, { writes: true });
  const stamp = (text) => t.store.stampHistory(text, t.store.path);
  const source = (n) => JSON.stringify({ metadata: { padding: "α" + "x".repeat(n) } });
  const room = MAX_NOTEBOOK_BYTES - Buffer.byteLength(stamp(source(0)));
  const exact = stamp(source(room));
  ok(Buffer.byteLength(exact) === MAX_NOTEBOOK_BYTES && exact.includes('"last_saved"'),
    "last_saved: keep the stamp at exactly the byte limit");
  const over = source(room + 1);
  ok(stamp(over) === over, "last_saved: skip the stamp one byte beyond the limit");
  t.store.close();
}
// (a file with NaN in it, #2891: opened, saved with an edit and the stamp, and opened again)
{
  const t = await open(nb("x = 1").replace('"metadata": {}', '"metadata": {"k": NaN, "n": 12345678901234567891}'), { writes: true });
  t.s.projectId = "p"; t.s.account = { account_id: "a", name: "A" };
  const doc = await t.store.load().catch(() => null);
  ok(doc?.cells?.[0]?.code === "x = 1", "a file with NaN: opened");
  if (doc) { doc.cells[0].code = "x = 2"; t.store.markEdited(); await t.store.save(doc); }
  ok(t.p.count("write") === 1 && /"k": NaN,\s*"n": 12345678901234567891\b/.test(t.p.text) && /x = 2/.test(t.p.text) && /"last_saved"/.test(t.p.text) && !/"numbers"/.test(t.p.text), "a file with NaN: saved with it", t.p.text.slice(0, 200));
  t.store.close();
}
// The stamp is part of a real save only. A clock change alone never makes another write.
{
  const t = await open(undefined, { writes: true });
  t.s.projectId = "p";
  t.s.account = { account_id: "a", name: "A", extra: "private" };
  const doc = { ...docOf("edited"), metadata: { sagebrush: { keep: 17 }, other: 3 } };
  await t.store.save(doc);
  ok(t.p.count("write") === 0 && !JSON.parse(t.p.text).metadata.sagebrush, "last_saved: no edit, no stamp or write");
  t.c.now = Date.parse("2026-11-30T15:01:02.987Z");
  t.store.markEdited(); await t.store.save(doc);
  const md = JSON.parse(t.p.text).metadata, stamp = md.sagebrush?.last_saved;
  ok(t.p.count("write") === 1 && JSON.stringify(stamp) === JSON.stringify({
    at: "2026-11-30T15:01:02Z", by: { name: "A" }, history: { project_id: "p", path: "hw/lab1.ipynb" },
  }), "last_saved: same write, UTC seconds, the account's name only (no account id) and project path");
  ok(md.sagebrush?.keep === 17 && md.other === 3 && !doc.metadata.sagebrush.last_saved, "last_saved: existing metadata kept and editor snapshot untouched");
  t.c.now += MIN_GAP;
  await t.store.save(doc);
  t.store.markEdited(); await t.store.save(doc);
  ok(t.p.count("write") === 1, "last_saved: a later unchanged save does not restamp even after a change event");
  t.store.markEdited(); await t.store.save(docOf("another"));
  ok(t.p.count("write") === 2 && JSON.parse(t.p.text).metadata.sagebrush?.last_saved?.at === "2026-11-30T15:01:07Z", "last_saved: the next edit gets a new stamp");
  t.store.close();
}
// Save as copy writes the notebook, stamped with the copy's own path (a store method named like another one would not)
{
  const t = await open(undefined, { writes: true });
  t.s.projectId = "p"; t.s.account = { account_id: "a", name: "A" };
  const made = [];
  t.p.files.create = async (path, bytes) => { made.push({ path, text: new TextDecoder().decode(bytes) }); };
  const path = await t.store.saveAsCopy(docOf("copied"));
  const copy = JSON.parse(made[0]?.text ?? "null");
  ok(made.length === 1 && made[0].path === path && copy?.cells?.[0]?.source?.join?.("") === "copied" &&
    copy.metadata.sagebrush?.last_saved?.history?.path === path, "last_saved: Save as copy writes the notebook, stamped with the copy's path", made[0]?.text?.slice(0, 40));
  t.store.close();
}
{
  const t = await open(undefined, { writes: false }), doc = docOf("edited");
  t.s.projectId = "p"; t.s.account = { account_id: "a", name: "A" };
  t.store.markEdited(); await t.store.save(doc);
  ok(t.p.text === toIpynb(doc) && !JSON.parse(t.p.text).metadata.sagebrush?.last_saved, "last_saved: writes flag off, original bytes");
  t.store.close();
}
{
  const t = await open(undefined, { writes: true });
  t.p.fail.write = [{ land: true, err: { code: "OFFLINE" } }];
  t.store.markEdited(); const saved = t.store.save(docOf("reply lost"));
  await t.c.settle(); await t.c.advance(MIN_GAP);
  ok((await saved) === "saved" && t.p.count("write") === 1 && JSON.parse(t.p.text).metadata.sagebrush?.last_saved?.at === "1970-01-01T00:00:00Z", "last_saved: retry recognizes exact stamped bytes");
  t.store.close();
}

// S-02 / D2: a save with nothing edited sends nothing
{
  const t = await open();
  ok((await t.store.save(docOf("x = 1"))) === "saved" && t.p.count("write") === 0, "S-02: nothing edited: nothing written");
  t.store.close();
}
// S-01: an edit is written; the store is clean; the next check doesn't call it a change
{
  const t = await open();
  t.store.markEdited();
  const r = await t.store.save(docOf("x = 2"));
  ok(r === "saved" && t.p.count("write") === 1 && /x = 2/.test(t.p.text) && t.last().state === "clean", "S-01: an edit is written, state clean");
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.docs.length === 0 && t.last().state === "clean", "S-01: our own write isn't seen as an outside change");
  ok(!t.store.unsynced(), "S-01: nothing unsynced");
  t.store.close();
}
// S-03: saves within 5 s coalesce into one write of the newest document
{
  const t = await open();
  t.store.markEdited(); await t.store.save(docOf("a"));
  t.store.markEdited(); const p2 = t.store.save(docOf("b"));
  t.store.markEdited(); const p3 = t.store.save(docOf("c"));
  await t.c.advance(4999);
  ok(t.p.count("write") === 1, "S-03: no second write within 5 s");
  ok(t.store.unsynced(), "S-03: unsynced while a save waits");
  await t.c.advance(1);
  ok(t.p.count("write") === 2 && /"c"/.test(t.p.text) && (await p2) === "saved" && (await p3) === "saved", "S-03: one write of the newest document; both waiters resolve");
  t.store.close();
}
// S-05: the file changed on disk first: CONFLICT, re-read, the dialog's answer, no further write
{
  const t = await open();
  t.p.edit(nb("theirs"));
  t.store.markEdited();
  const r = await t.store.save(docOf("mine"));
  ok(r && r.policy === "ask" && r.conflict?.cells[0].code === "theirs", "S-05: resolves {conflict, policy: ask} with the disk document");
  ok(t.last().state === "diskChanged" && t.p.count("write") === 1 && /theirs/.test(t.p.text), "S-05: state diskChanged; the file untouched");
  await t.c.advance(MIN_GAP * 3);
  ok(t.p.count("write") === 1, "S-05: nothing more written until the page decides");
  // S-11: Overwrite: a CAS against the disk just read
  const o = await t.store.overwrite(docOf("mine"));
  ok(o === "saved" && /mine/.test(t.p.text) && t.last().state === "clean", "S-11: Overwrite writes over the disk version just read");
  t.store.close();
}
// S-25 / a plan review finding: after a host change a clean tab asks; Keep mine (Overwrite) really writes
{
  const t = await open();
  t.s.rev = "r2"; t.s.emit("placementChanged");
  t.p.edit(nb("restored-older"));
  await t.c.advance(0);
  ok(t.last().state === "diskChanged", "S-25: clean tab after a host change: asked");
  const o = await t.store.overwrite(docOf("x = 1"));
  ok(o === "saved" && t.p.count("write") === 1 && /x = 1/.test(t.p.text), "a plan review finding: Keep mine from a clean tab writes the kept version");
  t.store.close();
}
// S-12: Overwrite raced by a third write: asks again
{
  const t = await open();
  t.p.edit(nb("theirs"));
  t.store.markEdited();
  await t.store.save(docOf("mine"));
  t.p.edit(nb("third"));
  const o = await t.store.overwrite(docOf("mine"));
  ok(o?.policy === "ask" && o.conflict.cells[0].code === "third" && /third/.test(t.p.text), "S-12: a third write before Overwrite: asked again, nothing lost");
  t.store.close();
}
// S-13: Reload: the disk document, the store clean, nothing written
{
  const t = await open();
  t.p.edit(nb("theirs"));
  t.store.markEdited();
  await t.store.save(docOf("mine"));
  const d = t.store.reload();
  ok(d?.cells[0].code === "theirs" && t.last().state === "clean" && !t.store.unsynced() && t.p.count("write") === 1, "S-13: Reload gives the disk document; clean; nothing written");
  t.store.close();
}
// S-14: Cancel holds saving
{
  const t = await open();
  t.p.edit(nb("theirs"));
  t.store.markEdited();
  await t.store.save(docOf("mine"));
  t.store.hold();
  t.store.markEdited(); t.store.save(docOf("mine2"));
  await t.c.advance(MIN_GAP * 3);
  ok(t.last().state === "held" && t.p.count("write") === 1, "S-14: held: no writes while editing on");
  t.store.close();
}
// S-06 / F2: the write lands but its reply is lost: the retry re-reads, finds it there, and doesn't write again
{
  const t = await open();
  t.p.fail.write = [{ land: true, err: Object.assign(new Error("timeout"), { code: "OFFLINE" }) }];
  t.store.markEdited();
  const p = t.store.save(docOf("landed"));
  await t.c.settle();
  ok(t.last().state === "offline", "S-06: a lost reply: offline");
  await t.c.advance(1000);
  ok((await p) === "saved" && t.p.count("write") === 1 && t.last().state === "clean", "S-06: the retry re-reads, finds it landed, writes nothing more");
  t.store.close();
}
// S-08: a check that sees our write before its reply isn't a change
{
  const t = await open();
  let release; const gate = new Promise((r) => (release = r));
  const w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (...a) => { const r = await w(...a); await gate; return r; };
  t.store.markEdited();
  const p = t.store.save(docOf("echo"));
  await t.c.settle();
  await t.store.check();
  ok(t.last().state === "saving" && t.docs.length === 0, "S-08: our write seen before its reply: not a change");
  release(); await p;
  ok(t.last().state === "clean", "S-08: then clean");
  t.store.close();
}
// AUTH_LAPSED during a write: paused, the edit kept; on reconnect it's written
{
  const t = await open();
  t.p.fail.write = [{ err: Object.assign(new Error("auth"), { code: "AUTH_LAPSED" }) }];
  t.store.markEdited();
  const p = t.store.save(docOf("later"));
  await t.c.settle();
  ok(t.last().state === "paused" && t.store.unsynced(), "auth lapse mid-write: paused, still unsynced");
  t.s.emit("reconnected");
  await t.c.advance(0);
  ok((await p) === "saved" && /later/.test(t.p.text), "reconnected: the kept edit is written");
  t.store.close();
}
// Also with history stamps and a concurrent push: both callers must settle.
{
  const t = await open(undefined, { writes: true });
  t.p.fail.write = [{ err: Object.assign(new Error("auth"), { code: "AUTH_LAPSED" }) }];
  t.store.markEdited();
  const p = Promise.allSettled([t.store.save(docOf("later")), t.store.push()]);
  await t.c.settle();
  ok(t.last().state === "paused" && t.store.unsynced(), "auth lapse mid-write: paused, still unsynced");
  t.s.emit("reconnected");
  await t.c.advance(0);
  const [save, push] = await p;
  ok(save.value === "saved" && push.status === "fulfilled" && /later/.test(t.p.text), "writable reconnect: save and push resolve");
  t.store.close();
}
// S-27: RATE_LIMITED on a write waits retryMs
{
  const t = await open();
  t.p.fail.write = [{ err: Object.assign(new Error("429"), { code: "RATE_LIMITED", retryMs: 8000 }) }];
  t.store.markEdited();
  const p = t.store.save(docOf("rl"));
  await t.c.settle(); // (the refusal arrives at time 0)
  await t.c.advance(7999);
  ok(t.p.count("write") === 1, "write 429: no retry before retryMs");
  await t.c.advance(1);
  ok((await p) === "saved" && t.p.count("write") === 2, "write 429: retried at retryMs");
  t.store.close();
}
// S-28: disk full: the waiter is told; the edit stays unsynced
{
  const t = await open();
  t.p.fail.write = [{ err: Object.assign(new Error("full"), { code: "DISK_FULL" }) }];
  t.store.markEdited();
  let code = null;
  try { await t.store.save(docOf("big")); } catch (e) { code = e.code; }
  ok(code === "DISK_FULL" && t.store.unsynced() && /disk is full/.test(t.last().problem), "S-28: disk full: rejected, edit kept");
  t.store.close();
}
// push(): resolves once written; rejects with CONFLICT when the file changed
{
  const t = await open();
  t.store.markEdited(); await t.store.save(docOf("p1"));
  t.store.markEdited(); t.store.save(docOf("p2"));
  await t.store.push();
  ok(/p2/.test(t.p.text) && !t.store.unsynced(), "push(): writes at once, inside the 5 s gap");
  t.p.edit(nb("theirs"));
  t.store.markEdited(); t.store.save(docOf("p3"));
  let code = null;
  try { await t.store.push(); } catch (e) { code = e.code; }
  ok(code === "CONFLICT" && t.last().state === "diskChanged", "push(): CONFLICT rejects, the dialog's state set");
  t.store.close();
}
// read-only: save refused, nothing written
{
  const t = await open(nb("ro"), { write: false });
  let refused = false;
  t.store.markEdited();
  try { await t.store.save(docOf("no")); } catch (e) { refused = !!e.refused; }
  ok(refused && t.p.count("write") === 0, "read-only: save refused, nothing written");
  t.store.close();
}
// (Codex final round at 831e14c4) read-only, the sign-in lapsed (the store paused), an edit, then reconnected: the
// save refused as read-only both while paused and after, never "saved", nothing written
{
  const t = await open(nb("ro"), { write: false });
  t.s.emit("authLapse");
  t.store.markEdited();
  const during = await t.store.save(docOf("101+9")).then(() => "saved", (e) => e.message);
  t.s.emit("reconnected"); await t.c.settle();
  t.store.markEdited();
  const after = await t.store.save(docOf("101+9")).then(() => "saved", (e) => e.message);
  await t.c.advance(60_000);
  ok(during === "not saved: read-only here" && after === during && t.p.count("write") === 0, `read-only through a lapse and reconnect: refused, never saved, nothing written (${during}; ${after})`);
  ok(!t.store.writesEnabled && !t.store.drafts && !t.store.pending && !t.store.waiters.length &&
    t.store.refusedDoc?.cells[0].code === "101+9", "M1: read-only reconnect keeps the refused edit without a draft or write queue");
  t.store.close();
}

// ---- drafts and recovery copies through the store (annex §1.11)
function memKv(failPut = false) {
  // (a signed-in origin: the session marker there, web/cocalc/drafts.js)
  const m = new Map([[SESSION_MARKER, { at: 0 }]]);
  // (update: one step, as IndexedDB's one transaction; onKeys: a hook that can hold a listing, for interleavings)
  const kv = { m, onKeys: null, beforeUpdate: null, onPut: null, get: async (k) => structuredClone(m.get(k)), put: async (k, v) => { if (kv.onPut) await kv.onPut(k); if (failPut) throw new Error("QuotaExceededError"); m.set(k, structuredClone(v)); }, del: async (k) => { m.delete(k); },
    keys: async (pre) => { const ks = [...m.keys()].filter((k) => k.startsWith(pre)); if (kv.onKeys) await kv.onKeys(pre); return ks; },
    update: async (k, f) => { if (kv.beforeUpdate) await kv.beforeUpdate(k); const r = f(structuredClone(m.get(k))); if (r === null) m.delete(k); else if (r !== undefined) m.set(k, structuredClone(r)); return r; } };
  return kv;
}
async function openWithDrafts(kv, tab = "t1", text = nb("x = 1"), { noSha = false, moveOnOpen = null, writes = false } = {}) {
  const p = project(text), c = clock(), s = session();
  if (noSha) { const r = p.files.read; p.files.read = async (path) => { const x = await r(path); delete x.sha256; return x; }; }
  // (the opening read retried on another host after PLACEMENT_STALE: the revision changes while it's out, its event
  //  emitted before the store listens)
  if (moveOnOpen) { const r = p.files.read; p.files.read = async (path) => { p.files.read = r; s.rev = moveOnOpen; s.emit("placementChanged"); return r(path); }; }
  const drafts = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab, now: () => c.now });
  const store = new CocalcProjectStore({ files: p.files, session: s, path: "hw/lab1.ipynb", env: c.env, drafts, writes });
  const offers = [], states = [], docs = [];
  store.onOffer((o) => offers.push(o)); store.onState((x) => states.push(x)); store.subscribe((d) => docs.push(d));
  await store.load(); await c.settle();
  return { p, c, s, store, drafts, offers, states, docs, kv, last: () => states.at(-1) };
}
// (a read with nothing to offer still tells the offers' listeners, so the page's kept list drops what it confirmed:
//  a Codex review of #12264)
{
  const t = await openWithDrafts(memKv());
  ok(t.offers.length >= 1 && t.offers.every((o) => o.drafts.length === 0 && o.recovery.length === 0), "a read with nothing to offer: the listeners are told, with empty offers");
}
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited();
  const pr = t.store.save(docOf("draft me"));
  await t.c.settle();
  await pr; await t.c.settle();
  const e = await kv.get(t.drafts.recoveryKey);
  ok(e?.kind === "recovery" && e.doc.cells[0].code === "draft me" && !(await kv.get(t.drafts.key)), "a save keeps a draft, then a recovery copy once it lands (the draft dropped)");
  let code = null;
  try { await t.store.clearOrigin(); } catch (err) { code = err.code; }
  ok(code === "UNCONFIRMED_RECOVERY" && [...kv.m.keys()].filter((k) => k !== SESSION_MARKER).length === 1, "clearOrigin refuses while a recovery copy isn't confirmed; nothing cleared");
  t.store.markEdited(); t.store.save(docOf("more"));
  code = null;
  try { await t.store.clearOrigin(); } catch (err) { code = err.code; }
  ok(code === "UNSYNCED", "clearOrigin refuses while something is unsynced");
  t.store.close();
}
// a crashed tab's draft is offered on the next open; a copy the file lacks is offered too
{
  const kv = memKv();
  const dead = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "dead", now: () => 0 });
  await dead.writeDraft(docOf("unsaved"), "x", 2);
  await dead.saved(docOf("saved-elsewhere"), "sha-missing", "r1");
  await dead.writeDraft(docOf("unsaved"), "x", 2);
  const ghost = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "ghost", now: () => 0 });
  await ghost.saved(docOf("ghost"), "sha-gone", "r1");
  const t = await openWithDrafts(kv, "me");
  ok(t.offers.length === 1 && t.offers[0].drafts.length === 1 && t.offers[0].recovery.length === 2, "on open: the crashed tab's draft, its own earlier copy and the copy the file lacks are offered");
  t.store.close();
}
// a plan review finding: a draft that can't be kept is said, persistently
{
  const t = await openWithDrafts(memKv(true));
  t.store.markEdited(); t.store.save(docOf("no room"));
  await t.c.settle();
  ok(/can't be kept in this browser/.test(t.states.at(-1)?.problem ?? ""), "a plan review finding: a draft that can't be kept is reported");
  t.store.close();
}

// review note P1: while asking about a disk version, later checks of that same version don't read the file again
{
  const t = await open();
  t.p.edit(nb("theirs"));
  t.store.markEdited();
  await t.store.save(docOf("mine"));
  const reads = t.p.count("read");
  await t.c.advance(CHECK_VISIBLE_MS * 3);
  ok(t.p.count("read") === reads && t.last().state === "diskChanged", "P1: no re-read of a version already being asked about");
  t.p.edit(nb("theirs again"));
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.p.count("read") === reads + 1 && /again/.test(t.last().problem), "P1: a newer disk version is read, and the dialog is told");
  t.store.close();
}
// a lapse error from a write sent before a reconnect doesn't pause the store again
{
  const t = await open();
  let release; const gate = new Promise((r) => (release = r));
  const w = t.p.files.writeIfUnchanged;
  let first = true;
  t.p.files.writeIfUnchanged = async (...a) => { if (first) { first = false; await gate; throw Object.assign(new Error("lapsed"), { code: "AUTH_LAPSED" }); } return w(...a); };
  t.store.markEdited();
  const p = t.store.save(docOf("across"));
  await t.c.settle();
  t.s.emit("authLapse"); t.s.emit("reconnected");
  await t.c.settle();
  release();
  await t.c.advance(0);
  ok((await p) === "saved" && t.last().state !== "paused" && /across/.test(t.p.text), "a stale AUTH_LAPSED after reconnect: not paused again; the edit lands");
  t.store.close();
}

// review note P3: a host change ends once the new host serves the file as last known; later changes reload silently again
{
  const t = await open();
  t.s.rev = "r2"; t.s.emit("placementChanged");
  t.p.touch();                                  // (same text, new version: the new host has our file)
  await t.c.advance(0);
  t.p.edit(nb("x = 7"));
  await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.docs.at(-1)?.cells[0].code === "x = 7" && t.last().state === "clean", "P3: after the new host confirms our file, an outside change reloads silently again");
  t.store.close();
}

// a review gap B: CONFLICT whose re-read finds exactly what we sent (a lost reply) counts as saved, one write
{
  const t = await open();
  const w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (path, bytes, base) => { t.p.calls.push("write"); t.p.text = new TextDecoder().decode(bytes); t.p.ver++; throw Object.assign(new Error("c"), { code: "CONFLICT" }); };
  t.store.markEdited();
  const r = await t.store.save(docOf("lost reply"));
  ok(r === "saved" && t.p.count("write") === 1 && t.last().state === "clean", "B: CONFLICT whose disk is ours: saved, not a dialog, one write");
  t.p.files.writeIfUnchanged = w;
  t.store.close();
}
// a review gap G: a failed write is requeued only if nothing newer was asked for meanwhile
{
  const t = await open();
  let release; const gate = new Promise((r) => (release = r));
  const w = t.p.files.writeIfUnchanged;
  let first = true;
  t.p.files.writeIfUnchanged = async (...a) => { if (first) { first = false; await gate; throw Object.assign(new Error("off"), { code: "OFFLINE" }); } return w(...a); };
  t.store.markEdited();
  const pa = t.store.save(docOf("older"));
  await t.c.settle();
  t.store.markEdited();
  const pb = t.store.save(docOf("newer"));
  release(); await t.c.settle();
  await t.c.advance(1000);
  await t.c.advance(MIN_GAP);
  ok((await pb) === "saved" && (await pa) === "saved" && /newer/.test(t.p.text) && !/older/.test(t.p.text), "G: the newer document wins over the failed older one");
  t.store.close();
}
// a review gap R: a placement change reaches the drafts, so a read on the old placement can't confirm a recovery copy (F3)
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("saved here")); await t.c.settle();
  const before = await kv.get(t.drafts.recoveryKey);
  t.c.now += 25 * 3600 * 1000;
  t.s.rev = "r2"; t.s.emit("placementChanged"); await t.c.settle();
  const e = await kv.get(t.drafts.recoveryKey);
  ok(before?.kind === "recovery" && e?.placementChangedAt === t.c.now && e?.lastPlacement === "r2", "R: placementChanged reaches the drafts (the change and the new placement recorded)");
  ok(!t.drafts.confirmed({ ...e, confirmations: [{ placement: "r1", at: t.c.now + 1 }] }, "r1"), "R: a match on the old placement after the change doesn't confirm it");
  t.store.close();
}
// S2: a read without a checksum: never a compare-and-swap against null; the edit is kept and retried
{
  const t = await open();
  const r = t.p.files.read;
  t.p.files.read = async (path) => { const x = await r(path); delete x.sha256; return x; };
  const fresh = new CocalcProjectStore({ files: t.p.files, session: t.s, path: "hw/lab1.ipynb", env: t.c.env });
  await fresh.load();
  const bases = [];
  const w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (path, bytes, base) => { bases.push(base); return w(path, bytes, base); };
  fresh.markEdited(); fresh.save(docOf("no sha")); await t.c.settle();
  ok(!bases.includes(null) && !bases.includes(undefined) && fresh.unsynced(), "S2: no checksum: nothing sent with a null base; the edit stays unsynced");
  fresh.close(); t.store.close();
}

// ---- a Codex review's round 1 (each case below failed before its fix)
const H = 3600 * 1000;
const gated = () => { let release; const gate = new Promise((r) => (release = r)); return { gate, release }; };
const pending = async (c, p) => Promise.race([p, c.settle().then(() => "pending")]);
// #15981: a read-only reconnect must answer every outstanding caller before any timer runs.
const readOnlyRefusal = (r) => r.status === "rejected" && r.reason?.refused === true && r.reason.message === "not saved: read-only here";
for (const code of ["AUTH_LAPSED", "ARCHIVED"]) {
  const { store, p, s, c, drafts, kv } = await openWithDrafts(memKv(), "t1", nb("x = 1"), { writes: true });
  p.fail.write = [{ err: Object.assign(new Error(code), { code }) }];
  store.markEdited();
  let calls = Promise.allSettled([store.save(docOf(code === "ARCHIVED" ? "original" : "x = 2")), store.push()]);
  await c.settle();
  if (code === "ARCHIVED") {
    // ARCHIVED already answered the first pair. A separate lapse allows saves to queue again.
    ok((await calls).every((r) => r.reason?.code === code), "ARCHIVED immediately rejects save and push");
    s.emit("authLapse");
    store.markEdited();
    calls = Promise.allSettled([store.save(docOf("earlier")), store.save(docOf("x = 2"))]);
  }
  ok(store.waiters.length === 2 && p.count("write") === 1, code + ": two callers still waiting before reconnect");
  s.caps.write = false; s.emit("reconnected");
  const result = await pending(c, calls);
  ok(Array.isArray(result) && result.every(readOnlyRefusal) && store.waiters.length === 0 && store.state === "readOnly" &&
    p.count("write") === 1 && !p.writes.length, code + ": read-only reconnect refuses both callers in the same tick without writing");
  await drafts.queue;
  ok(store.refusedDoc?.cells[0].code === "x = 2" && (await kv.get(drafts.key))?.doc.cells[0].code === "x = 2" &&
    await store.clearOrigin().catch((e) => e.code) === "UNSYNCED", code + ": the edit and draft survive and block sign-out");
  if (code === "AUTH_LAPSED") {
    store.markEdited();
    const [later] = await Promise.allSettled([store.save(docOf("x = 3"))]);
    await drafts.queue;
    ok(readOnlyRefusal(later) && (await kv.get(drafts.key))?.doc.cells[0].code === "x = 3", "read-only save updates the pending draft");
  }
  await c.advance(60_000);
  ok(p.count("write") === 1 && !p.writes.length, code + ": no retry while read-only");
  s.caps.write = true; s.emit("reconnected"); await c.advance(60_000);
  const latest = code === "AUTH_LAPSED" ? "x = 3" : "x = 2";
  ok(p.count("write") === 2 && p.writes.length === 1 && p.text.includes(latest) && !store.unsynced(),
    code + ": writable again saves only the newest edit once");
  store.close();
}
// The reconnect can also beat a write reply or the verification read before a write.
for (const during of ["ARCHIVED", "verification"]) {
  const { store, p, s, c } = await open(undefined, { writes: true });
  if (during === "ARCHIVED") p.fail.write = [{ err: { code: "ARCHIVED" } }];
  else s.emit("reconnected"); // the next write must verify the disk first
  store.markEdited();
  const calls = Promise.allSettled([store.save(docOf("waiting")), store.push()]);
  s.emit("authLapse"); s.caps.write = false; s.emit("reconnected");
  const result = await pending(c, calls);
  ok(Array.isArray(result) && result.every(readOnlyRefusal) && !store.waiters.length && p.count("write") === (during === "ARCHIVED" ? 1 : 0) &&
    store.state === "readOnly" && store.unsynced(), "late " + during + ": read-only reconnect refuses save and push before the reply");
  store.close();
}
// The retry can confirm only the snapshot it holds. The next edit hasn't reached save() yet.
{
  const { store, p, s, c } = await open(undefined, { writes: true });
  p.fail.write = [{ err: { code: "AUTH_LAPSED" } }];
  store.markEdited();
  const refused = store.save(docOf("first")).catch((e) => e.refused);
  await c.settle();
  store.markEdited();
  s.caps.write = false; s.emit("reconnected"); await c.settle();
  s.caps.write = true; s.emit("reconnected"); await c.settle();
  ok(await refused === true && p.writes.length === 1 && store.unsynced(), "retry leaves a later edit unsaved until its snapshot arrives");
  const latest = store.save(docOf("second"));
  await c.advance(MIN_GAP);
  ok(await latest === "saved" && p.writes.length === 2 && p.text.includes("second") && !store.unsynced(), "the later snapshot saves normally");
  store.close();
}
// #15981: let a poll, dialog answer or reconnect pass a single outstanding reply.
// The file service acts immediately. Only delivery of its result is delayed.
function delayReply(p, method, code) {
  const g = gated(), send = p.files[method];
  p.files[method] = async (...args) => {
    p.files[method] = send;
    try {
      if (!code) return await send(...args);
      p.calls.push(method === "read" ? "read" : "write");
      throw Object.assign(new Error(code), { code, retryMs: 8000 });
    } finally { await g.gate; }
  };
  return g.release;
}
// Exercise confirmation both with an unchanged version (#15981) and after a touch (#15980).
const writableStore = async (text) => ({ ...await openWithDrafts(memKv(), "t1", text, { writes: true }), confirmUnchanged: true });
const reconnect = (s, write) => { s.caps.write = write; s.emit("reconnected"); };
const refusedPair = async (c, calls) => {
  const results = await pending(c, calls);
  return Array.isArray(results) && results.length === 2 && results.every(readOnlyRefusal);
};
async function cleanAfterSave({ store, c, drafts, kv, p, confirmUnchanged }) {
  await drafts.queue;
  if (store.unsynced() || store.state !== "clean" || store.savedGen !== store.editGen || store.waiters.length || await kv.get(drafts.key)) return false;
  if (await pending(c, store.push()).catch(() => false) !== undefined) return false;
  // A recovery copy, unlike an unsaved edit, needs a confirming read after 24 h.
  c.now += 25 * H;
  if (!confirmUnchanged) p.touch();
  await store.check(); await drafts.queue;
  return store.state === "clean" && await store.clearOrigin().then(() => true, () => false);
}
for (const [method, answer] of [["read", "Reload"], ["read", "Overwrite"], ["read", "Copy"], ["read", "Cancel"],
    ["AUTH_LAPSED", "Reload"], ["ARCHIVED", "Cancel"], ["success", "Copy"], ["success", "Reload"], ["success", "Overwrite"]]) {
  const t = await writableStore(), { store, p, s, c } = t;
  const verify = method === "read";
  if (verify) s.emit("reconnected");
  if (method === "AUTH_LAPSED" || method === "ARCHIVED") p.fail.write = [{ err: { code: method } }];
  const release = delayReply(p, verify ? "read" : "writeIfUnchanged");
  // An adopted version matches the held read. Cancel keeps the original base.
  const alreadyChanged = verify && answer !== "Cancel";
  if (alreadyChanged) p.edit(nb("outside"));
  store.markEdited();
  const calls = Promise.allSettled([store.save(docOf("discarded")), store.push()]);
  await c.settle();
  reconnect(s, false);
  const refused = await refusedPair(c, calls);
  if (!alreadyChanged) p.edit(nb("outside"));
  await c.advance(0);
  const asked = store.diskSeen()?.doc?.cells[0].code === "outside";
  let choice, copy;
  if (answer !== "Reload") reconnect(s, true);
  if (answer === "Overwrite") choice = store.overwrite(docOf("chosen"));
  else if (answer === "Cancel") store.hold();
  else {
    if (answer === "Copy") {
      p.files.create = async (_, bytes) => { copy = new TextDecoder().decode(bytes); };
      await store.saveAsCopy(docOf("chosen")); // entry-writes reloads after copying an unchanged editor
    }
    choice = store.reload();
  }
  release(); await c.settle();
  if (answer === "Reload") reconnect(s, true);
  await c.advance(60_000);
  const writes = (verify ? 0 : 1) + (answer === "Overwrite" ? 1 : 0);
  const result = answer === "Cancel" ? store.state === "held" && store.unsynced() && p.text === nb("outside")
    : answer === "Overwrite" ? await pending(c, choice) === "saved" && p.text.includes("chosen") && await cleanAfterSave(t)
    : choice?.cells[0].code === "outside" && p.text === nb("outside") && store.diskText === p.text &&
      !store.unsynced() && !t.docs.length && (answer !== "Copy" || copy?.includes("chosen"));
  ok(refused && asked && result && !store.waiters.length && p.count("write") === writes,
    `15981-1 ${answer} during ${method}: the poll's answer stands and no obsolete write follows`);
  store.close();
}
for (const outside of [false, true]) {
  const original = docOf("original"), t = await writableStore(toIpynb(original));
  const { store, p, s, c } = t;
  p.fail.write = [{ land: true, err: { code: "OFFLINE" } }];
  store.markEdited();
  const a = store.save(docOf("A"));
  await c.settle(); await c.advance(500);
  store.markEdited();
  const calls = Promise.allSettled([a, store.save(original)]);
  reconnect(s, false);
  const refused = await refusedPair(c, calls);
  if (outside) p.edit(nb("outside"));
  reconnect(s, true);
  await c.settle();
  const verified = p.count("read") > 1;
  await c.advance(60_000);
  const result = outside ? p.count("write") === 1 && store.diskSeen()?.doc?.cells[0].code === "outside" && store.unsynced()
    : p.count("write") === 2 && p.text.includes("original") && await cleanAfterSave(t);
  ok(refused && verified && result && !t.docs.length && !store.waiters.length,
    "15981-2 lost reply: undo " + (outside ? "asks about an external edit" : "writes the original after verification"));
  store.close();
}
for (const method of ["write", "read"]) for (const code of ["success", "OFFLINE", "AUTH_LAPSED", "ARCHIVED", "RATE_LIMITED", "PROJECT_MOVING"]) {
  const t = await writableStore(), { store, p, s, c } = t;
  if (method === "read") s.emit("reconnected");
  const err = { code, retryMs: 8000 };
  if (code !== "success") p.fail[method] = [method === "read" ? err : { err }];
  const release = delayReply(p, method === "read" ? "read" : "writeIfUnchanged");
  store.markEdited();
  const first = store.save(docOf("A"));
  store.markEdited();
  const b = docOf("B"), stamp = store.stamp();
  store.noteQueued(b, stamp);
  const calls = Promise.allSettled([first, first.catch(() => {}).then(() => store.save(b, { stamp }))]);
  reconnect(s, false);
  const refused = await refusedPair(c, calls);
  reconnect(s, true);
  await c.advance(0); // poll with the old reply still out
  release(); await c.settle();
  const attempts = method === "write" ? 1 : 0;
  let timed = true;
  if (code === "RATE_LIMITED" || code === "PROJECT_MOVING") {
    await c.advance(7999);
    timed = p.count("write") === attempts;
    await c.advance(1);
    timed &&= p.count("write") === attempts + 1;
  }
  await c.advance(60_000);
  ok(refused && timed && p.count("write") === attempts + 1 && p.text.includes('"B"') && store.savedGen === 2 &&
    await cleanAfterSave(t), `15981-3 late ${method} ${code}: only B is sent after writable recovery`);
  store.close();
}
{
  const t = await writableStore(), { store, p, s, c } = t;
  p.fail.write = [{ err: { code: "AUTH_LAPSED" } }];
  store.markEdited();
  const calls = Promise.allSettled([store.save(docOf("mine")), store.push()]);
  await c.settle(); reconnect(s, false);
  const refused = await refusedPair(c, calls);
  p.edit(nb("outside")); await c.advance(0);
  reconnect(s, true);
  const choice = store.overwrite(docOf("mine"));
  await c.advance(60_000);
  ok(refused && await pending(c, choice) === "saved" && p.text.includes("mine") && p.count("write") === 2 &&
    await cleanAfterSave(t), "15981-4 Overwrite consumes the refused edit and allows push and sign-out");
  store.close();
}
for (const retry of [true, false]) {
  const { store, p, s, c, drafts, kv } = await writableStore();
  p.fail.write = [{ err: { code: "AUTH_LAPSED" } }];
  const a = docOf("A");
  store.markEdited();
  const calls = Promise.allSettled([store.save(a), store.push()]);
  await c.settle(); reconnect(s, false);
  const refused = await refusedPair(c, calls);
  store.markEdited();
  const again = await Promise.allSettled([retry ? store.save(a) : store.push()]);
  reconnect(s, true);
  const push = store.push().catch((e) => e.code);
  await c.advance(60_000); await drafts.queue;
  ok(refused && readOnlyRefusal(again[0]) && p.count("write") === 2 && p.text.includes('"A"') &&
    store.savedGen === 1 && store.editGen === 2 && store.unsynced() && !store.waiters.length &&
    await pending(c, push) === "UNSYNCED" && await store.clearOrigin().catch((e) => e.code) === "UNSYNCED" &&
    (await kv.get(drafts.key))?.editGen === 1, "15981-5 missing B snapshot: " + (retry ? "retrying A saves only A" : "both pushes settle"));
  store.close();
}
for (const code of ["RATE_LIMITED", "PROJECT_MOVING"]) {
  const t = await writableStore(), { store, p, s, c } = t;
  p.fail.write = [{ err: { code, retryMs: 8000 } }];
  const release = delayReply(p, "writeIfUnchanged");
  store.markEdited();
  const calls = Promise.allSettled([store.save(docOf("later")), store.push()]);
  reconnect(s, false);
  const refused = await refusedPair(c, calls);
  release(); await c.settle();
  await c.advance(1000); reconnect(s, true);
  const push = store.push().then(() => true, () => false);
  await c.advance(6999);
  const waiting = p.count("write") === 1;
  await c.advance(1);
  ok(refused && waiting && p.count("write") === 2 && await pending(c, push) === true && await cleanAfterSave(t),
    `15981-6 late ${code} while read-only: retry exactly at 8000 ms`);
  store.close();
}
// A capability refresh need not emit a reconnect. Observe it at the next save,
// push or poll, including when the verification reply is still outstanding.
for (const resume of ["save", "push", "poll"]) {
  const t = await writableStore(), { store, p, s, c } = t;
  s.emit("reconnected");
  const release = delayReply(p, "read");
  store.markEdited();
  const calls = Promise.allSettled([store.save(docOf("mine")), store.push()]);
  s.caps.write = false;
  await store.check();
  const refused = await refusedPair(c, calls);
  release(); await c.settle();
  const blocked = !p.count("write");
  s.caps.write = true;
  const next = Promise.allSettled([resume === "save" ? store.save(docOf("mine")) : resume === "push" ? store.push() : store.check()]);
  await c.advance(60_000);
  ok(refused && blocked && (await pending(c, next))[0]?.status === "fulfilled" && p.count("write") === 1 &&
    p.text.includes("mine") && await cleanAfterSave(t), "15981 caps only: poll refuses, writable " + resume + " resumes");
  store.close();
}
// A capability change during the question must leave the same choices open.
for (const action of ["overwrite", "saveAsCopy"]) {
  const { store, p, s, c } = await writableStore();
  const release = delayReply(p, "writeIfUnchanged");
  p.files.create = async () => { p.calls.push("create"); };
  store.markEdited();
  const calls = Promise.allSettled([store.save(docOf("mine")), store.push()]);
  await c.settle();
  p.edit(nb("outside")); await store.check();
  s.caps.write = false;
  const choice = await pending(c, Promise.allSettled([store[action](docOf("mine"))]));
  const kept = store.diskSeen()?.doc?.cells[0].code === "outside" && store.state === "diskChanged" && store.editGen === 1;
  store.reload(); s.caps.write = true;
  release(); await c.settle(); await c.advance(60_000);
  ok(readOnlyRefusal(choice[0]) && kept && !p.count("create") && p.count("write") === 1 &&
    (await pending(c, calls))[0]?.value?.policy === "ask" && !store.waiters.length && p.text === nb("outside") &&
    !store.unsynced(), "15981 caps only: " + action + " refuses while the old write is out");
  store.close();
}
// The editor can still deliver a queued snapshot after Reload, even while a
// newer change has no snapshot of its own. It must neither write nor wait.
{
  const { store, p, s, c } = await writableStore();
  s.emit("reconnected");
  const release = delayReply(p, "read");
  store.markEdited();
  const a = store.save(docOf("A"));
  const b = docOf("B"), stamp = store.stamp();
  store.markEdited(); store.noteQueued(b, stamp);
  p.edit(nb("outside")); await store.check();
  store.reload(); store.markEdited();
  const late = store.save(b, { stamp });
  release(); await c.settle(); await c.advance(60_000);
  ok((await pending(c, a))?.policy === "ask" && await pending(c, late) === "saved" && !store.waiters.length &&
    store.savedGen < store.editGen && store.unsynced() && p.text === nb("outside") && !p.count("write"),
    "15981-1 Reload retires delayed queue entries without crediting another edit");
  store.close();
}
// A separate lapse after ARCHIVED: even a later refusal or queue notification must survive recovery.
for (const latest of ["refused", "queued", "readOnly"]) {
  const t = await openWithDrafts(memKv());
  t.p.fail.write = [{ err: Object.assign(new Error("archived"), { code: "ARCHIVED" }) }];
  t.store.markEdited();
  await t.store.save(docOf("x = 2")).catch(() => {});
  t.store.markEdited();
  await t.store.save(docOf("x = 3")).catch(() => {});
  if (latest === "queued") { t.store.markEdited(); t.store.noteQueued(docOf("x = 4")); }
  t.s.emit("authLapse");
  t.s.caps.write = latest !== "readOnly";
  t.s.emit("reconnected"); await t.c.settle();
  const back = await t.store.load();
  if (latest === "readOnly") {
    const result = await pending(t.c, t.store.push()).catch((e) => e.code);
    ok(result === "ARCHIVED" && !t.p.writes.length && back.cells[0].code === "x = 3", "read-only reconnect keeps the refused edit without writing");
  } else {
    const code = latest === "queued" ? "x = 4" : "x = 3";
    ok(!t.store.unsynced() && t.p.writes.length === 1 && t.p.text.includes(code) && back.cells[0].code === code, `reconnect writes only the latest ${latest} edit`);
  }
  t.store.close();
}
// #15980: the sign-in lapses before the write rejects. A later edit is refused, then the disk changes.
async function archivedConflict(reconnect) {
  const t = await open(undefined, { writes: true });
  t.p.fail.write = [{ err: Object.assign(new Error("archived"), { code: "ARCHIVED" }) }];
  const old = docOf("x = 2");
  t.store.markEdited();
  const first = t.store.save(old).catch((e) => e.code);
  t.s.emit("authLapse");
  const error = await first;
  t.store.markEdited();
  const refused = await t.store.save(docOf("x = 3")).catch((e) => e.refused);
  t.p.edit(nb("outside"));
  t.s.caps.write = reconnect === "writable";
  t.s.emit("reconnected"); await t.c.advance(0);
  if (error !== "ARCHIVED" || refused !== true || t.store.state !== "diskChanged") throw new Error("expected an archived conflict");
  if (reconnect === "restored") {
    t.s.emit("authLapse"); t.s.caps.write = true;
    t.s.emit("reconnected"); await t.c.advance(0);
  }
  return { ...t, old };
}
for (const choice of ["overwrite", "saveAsCopy"]) {
  const t = await archivedConflict("readOnly");
  const calls = t.p.calls.length;
  const error = await t.store[choice](docOf("x = 3")).catch((e) => e);
  await t.c.advance(MIN_GAP);
  const signOut = await t.store.clearOrigin().catch((e) => e.code);
  ok(error?.refused === true && error.message === "not saved: read-only here" && t.p.calls.length === calls &&
    t.p.count("write") === 1 && !t.p.count("create") && t.p.text === nb("outside") && t.store.asking === "diskChanged" &&
    signOut === "UNSYNCED" && (await t.store.load()).cells[0].code === "x = 3",
    `#15980: read-only ${choice} sends nothing and keeps x = 3 for sign-out`);
  t.store.close();
}
// Write access can also return with the question still open. An older stamped snapshot must lose to
// the kept edit, and a fresh editor snapshot can be newer still (before the next autosave).
for (const which of ["writable", "restored", "typing"]) {
  const t = await archivedConflict(which === "typing" ? "restored" : which);
  const code = which === "typing" ? "x = 4" : "x = 3";
  const result = await pending(t.c, t.store.overwrite(which === "restored" ? t.old : docOf(code)));
  await t.c.advance(MIN_GAP);
  ok(result === "saved" && t.p.count("write") === 2 && t.p.writes.length === 1 &&
    JSON.parse(t.p.text).cells[0].source.join("") === code && !t.store.unsynced(),
    `#15980: Overwrite (${which}) saves ${code} exactly once after ARCHIVED`);
  t.store.close();
}
{
  const t = await archivedConflict("restored");
  const answer = t.store.overwrite(docOf("x = 3"));
  // The verification read is still out when the session reconnects read-only again.
  t.s.emit("authLapse"); t.s.caps.write = false; t.s.emit("reconnected");
  const error = await pending(t.c, answer).catch((e) => e);
  await t.c.advance(MIN_GAP);
  ok(error?.refused === true && error.message === "not saved: read-only here" && t.p.count("write") === 1 &&
    t.p.text === nb("outside") && t.store.unsynced() && t.store.newestOwn().cells[0].code === "x = 3",
    "#15980: Overwrite loses write access during verification and keeps the edit");
  t.store.close();
}
{
  const t = await open(undefined, { writes: true });
  t.p.files.create = async () => {
    t.p.calls.push("create");
    t.s.caps.write = false;
    throw Object.assign(new Error("taken"), { code: "EEXIST" });
  };
  const error = await t.store.saveAsCopy(t.doc).catch((e) => e);
  ok(error?.refused === true && error.message === "not saved: read-only here" && t.p.count("create") === 1,
    "#15980: Save as copy loses write access before retrying a taken name");
  t.store.close();
}
{
  const t = await open(undefined, { writes: true, write: false });
  t.s.caps.write = true;
  const calls = t.p.calls.length;
  for (const choice of ["overwrite", "saveAsCopy"]) {
    const e = await t.store[choice](t.doc).catch((e) => e);
    ok(t.store.state === "readOnly" && e?.refused === true && e.message === "not saved: read-only here" &&
      t.p.calls.length === calls, `#15980: the readOnly state alone blocks ${choice}`);
  }
  t.store.close();
}
// The reconnect's poll sees outside while the resumed x = 3 is verifying. Save as copy
// follows the entry's unchanged-editor path (create the copy, then reload the original).
for (const choice of ["Overwrite", "DISK_FULL", "read-only", "Reload", "Save as copy", "Cancel"]) {
  const t = await openWithDrafts(memKv(), "t1", undefined, { writes: true });
  t.p.fail.write = [{ err: { code: "ARCHIVED" } }];
  t.store.markEdited(); await t.store.save(docOf("x = 2")).catch(() => {});
  t.store.markEdited(); await t.store.save(docOf("x = 3")).catch(() => {});
  t.s.emit("authLapse");
  if (choice !== "Cancel") t.p.edit(nb("outside"));
  const release = delayReply(t.p, "read");
  t.s.emit("reconnected");
  if (choice === "Cancel") t.p.edit(nb("outside")); // the held read saw the original base
  await t.c.advance(0);
  const asking = t.store.asking === "diskChanged" && t.store.inflight?.text.includes("x = 3");
  const doc = docOf("x = 4");
  let answer, copied, reloaded;
  if (choice === "Cancel") t.store.hold();
  else if (choice === "Reload" || choice === "Save as copy") {
    if (choice === "Save as copy") {
      t.p.files.create = async (_, bytes) => { copied = new TextDecoder().decode(bytes); };
      await t.store.saveAsCopy(doc);
    }
    reloaded = t.store.reload();
  } else {
    if (choice === "DISK_FULL") {
      const write = t.p.files.writeIfUnchanged;
      t.p.files.writeIfUnchanged = (...args) => {
        if (new TextDecoder().decode(args[1]).includes("x = 4")) t.p.fail.write = [{ err: { code: "DISK_FULL" } }];
        return write(...args);
      };
    }
    answer = t.store.overwrite(doc).catch((e) => e.refused ? "refused" : e.code);
    if (choice === "read-only") { t.s.caps.write = false; t.s.emit("reconnected"); }
  }
  release(); await t.c.settle(); await t.c.advance(2 * MIN_GAP);
  const result = await pending(t.c, answer);
  const untouched = t.p.text === nb("outside") && !t.p.writes.length;
  const final = choice === "Overwrite" ? result === "saved" && t.p.writes.length === 1 && t.p.text.includes("x = 4") && await cleanAfterSave(t)
    : choice === "read-only" ? result === "refused" && untouched && t.store.asking && t.store.newestOwn().cells[0].code === "x = 4"
    : choice === "DISK_FULL" ? result === "DISK_FULL" && untouched && t.store.asking && t.store.savedGen < t.store.editGen
    : choice === "Cancel" ? untouched && t.p.count("write") === 1 && t.store.state === "held" && t.store.newestOwn().cells[0].code === "x = 3"
    : untouched && reloaded?.cells[0].code === "outside" && !t.store.unsynced() && (choice !== "Save as copy" || copied?.includes("x = 4"));
  ok(asking && !t.store.waiters.length && final, `#15980 verification: ${choice} supersedes the archived edit`);
  t.store.close();
}
// An earlier write can also answer after the poll and the choice. A success landed
// before the outside change. A service delay still applies to the new Overwrite.
for (const [choice, code] of [["Overwrite", null], ["Cancel", null], ["Reload", "AUTH_LAPSED"], ["Cancel", "OFFLINE"],
    ["Cancel", "ARCHIVED"], ["Overwrite", "RATE_LIMITED"], ["Overwrite", "PROJECT_MOVING"]]) {
  const t = await openWithDrafts(memKv(), "t1", undefined, { writes: true });
  const release = delayReply(t.p, "writeIfUnchanged", code);
  t.store.markEdited(); const first = t.store.save(docOf("x = 2")); await t.c.settle();
  t.p.edit(nb("outside")); t.s.emit("authLapse"); t.s.emit("reconnected"); await t.c.advance(0);
  let answer;
  if (choice === "Reload") t.store.reload();
  else if (choice === "Cancel") t.store.hold();
  else answer = t.store.overwrite(docOf("x = 4")).catch((e) => e.code);
  release(); await t.c.settle();
  await t.c.advance(7999);
  const waited = !code || t.p.count("write") === 1;
  await t.c.advance(1);
  const final = choice === "Overwrite" ? await pending(t.c, answer) === "saved" && t.p.text.includes("x = 4") && await cleanAfterSave(t)
    : t.p.text === nb("outside") && (choice === "Reload" ? !t.store.unsynced() : t.store.state === "held" && t.store.unsynced());
  ok((await pending(t.c, first))?.policy === "ask" && waited && final && !t.store.waiters.length,
    `#15980 write: ${choice} survives late ${code ?? "success"} after reconnect`);
  t.store.close();
}
// Both a silent capability change and a reconnect can revoke access during the wait.
for (const code of ["RATE_LIMITED", "PROJECT_MOVING"]) for (const reconnect of [false, true]) {
  const t = await openWithDrafts(memKv(), "t1", undefined, { writes: true });
  t.store.markEdited(); t.p.edit(nb("outside")); await t.store.check();
  t.p.fail.write = [{ err: { code, retryMs: 6000 } }];
  const answer = t.store.overwrite(docOf("x = 4")).catch((e) => e);
  await t.c.settle();
  t.s.caps.write = false;
  if (reconnect) t.s.emit("reconnected");
  await t.c.advance(6000);
  const refused = (await pending(t.c, answer))?.refused === true && !t.store.waiters.length && t.store.asking === "diskChanged" &&
    t.p.count("write") === 1 && t.p.text === nb("outside") && t.store.savedGen < t.store.editGen && t.store.newestOwn().cells[0].code === "x = 4";
  t.s.caps.write = true;
  const retry = t.store.overwrite(docOf("x = 4")).catch(() => false);
  await t.c.advance(MIN_GAP);
  ok(refused && await pending(t.c, retry) === "saved" && t.p.count("write") === 2 && await cleanAfterSave(t),
    `#15980 retry: ${code}, ${reconnect ? "read-only reconnect" : "caps only"} refuses, then access returns`);
  t.store.close();
}
// Read-only reconnect while verifying the choice. The dialog and a concurrent push
// must both be released, even if the old session's reply fails or arrives much later.
const delays = ["RATE_LIMITED", "PROJECT_MOVING"];
for (const conflict of [false, true]) for (const code of conflict ? delays : [null, "OFFLINE", "AUTH_LAPSED", "ARCHIVED", ...delays]) {
  const t = await openWithDrafts(memKv(), "t1", undefined, { writes: true });
  t.store.markEdited(); t.p.edit(nb("outside"));
  if (conflict) { await t.store.check(); t.p.fail.write = [{ err: { code: "CONFLICT" } }]; }
  else { t.s.emit("reconnected"); await t.c.advance(0); }
  const release = delayReply(t.p, "read", code);
  const answer = t.store.overwrite(docOf("x = 4")).catch((e) => e);
  const push = t.store.push().catch((e) => e);
  await t.c.settle();
  const sent = conflict ? 1 : 0;
  t.s.emit("authLapse"); t.s.caps.write = false; t.s.emit("reconnected"); await t.c.advance(0);
  const refused = (await pending(t.c, answer))?.refused === true && (await pending(t.c, push))?.refused === true;
  release(); await t.c.settle();
  const kept = t.store.state === "diskChanged" && !t.store.paused && !t.store.waiters.length && t.p.count("write") === sent &&
    t.p.text === nb("outside") && t.store.savedGen < t.store.editGen && (await t.kv.get(t.drafts.key))?.doc.cells[0].code === "x = 4";
  t.s.caps.write = true;
  const retry = t.store.overwrite(docOf("x = 4")).catch(() => false);
  await t.c.advance(7999);
  const waited = !delays.includes(code) || t.p.count("write") === sent;
  await t.c.advance(1);
  ok(refused && kept && waited && await pending(t.c, retry) === "saved" && t.p.count("write") === sent + 1 && t.p.text.includes("x = 4") && await cleanAfterSave(t),
    `#15980 read-only: late ${conflict ? "conflict read" : "verification"} ${code ?? "success"} leaves Overwrite usable`);
  t.store.close();
}
// A change event can precede its snapshot. Resuming the last document must not
// credit that later edit or leave push waiting for a generation nobody submitted.
for (const kept of ["refused", "queued"]) {
  const t = await openWithDrafts(memKv());
  t.p.fail.write = [{ err: { code: "ARCHIVED" } }];
  t.store.markEdited(); await t.store.save(docOf("x = 2")).catch(() => {});
  t.store.markEdited();
  if (kept === "queued") t.store.noteQueued(docOf("x = 3"));
  else await t.store.save(docOf("x = 3")).catch(() => {});
  const gen = t.store.editGen;
  t.store.markEdited();
  t.s.emit("reconnected");
  const push = t.store.push().catch((e) => e.code);
  await t.c.advance(MIN_GAP);
  const dirty = t.p.text.includes("x = 3") && t.store.savedGen === gen && t.store.unsynced() &&
    await pending(t.c, push) === "UNSYNCED" && !t.store.waiters.length;
  const save = t.store.save(docOf("x = 4"));
  await t.c.advance(MIN_GAP);
  ok(dirty && await pending(t.c, save) === "saved" && t.p.text.includes("x = 4") && await cleanAfterSave(t),
    `#15980 resumed ${kept} snapshot covers only its own generation`);
  t.store.close();
}
// Even a retry of the same stamped snapshot and a push during Reload must
// finish without reviving the discarded document when the old reply arrives.
{
  const t = await openWithDrafts(memKv());
  const release = delayReply(t.p, "writeIfUnchanged", "OFFLINE");
  const old = docOf("x = 2");
  t.store.markEdited(); const first = t.store.save(old);
  t.p.edit(nb("outside")); await t.store.check(); t.store.reload();
  const again = t.store.save(old), push = t.store.push().catch((e) => e.code);
  release(); await t.c.settle(); await t.c.advance(2 * MIN_GAP);
  ok((await pending(t.c, first))?.policy === "ask" && await pending(t.c, again) === "saved" &&
    await pending(t.c, push) !== "pending" && !t.store.waiters.length && !t.store.unsynced() && t.p.count("write") === 1 &&
    t.p.text === nb("outside"), "#15980 Reload: a retry and push cannot rejoin discarded work");
  t.store.close();
}
// The saving notification runs synchronously, before the service call.
{
  const t = await openWithDrafts(memKv());
  t.store.markEdited(); t.p.edit(nb("outside")); await t.store.check();
  t.store.onState(({ state }) => { if (state === "saving") t.s.caps.write = false; });
  const result = await pending(t.c, t.store.overwrite(docOf("x = 4"))).catch((e) => e);
  ok(result?.refused === true && !t.store.waiters.length && t.store.asking === "diskChanged" && !t.p.count("write") &&
    t.p.text === nb("outside"), "#15980 Overwrite: access lost on saving, before dispatch");
  t.store.close();
}
// An old session's refusal cannot pause a writable reconnect.
for (const code of ["AUTH_LAPSED", "ARCHIVED"]) {
  const t = await openWithDrafts(memKv());
  t.store.markEdited(); t.p.edit(nb("outside")); t.s.emit("reconnected"); await t.c.advance(0);
  const release = delayReply(t.p, "read", code);
  const answer = t.store.overwrite(docOf("x = 4")).catch(() => false);
  t.s.emit("authLapse"); t.s.emit("reconnected"); await t.c.advance(0);
  release(); await t.c.settle(); await t.c.advance(MIN_GAP);
  ok(await pending(t.c, answer) === "saved" && t.p.count("write") === 1 && t.p.text.includes("x = 4") &&
    await cleanAfterSave(t), `#15980 writable: late verification ${code} retries on the new session`);
  t.store.close();
}
// #15982: a refused edit replaces the archived snapshot. The copy must describe
// the actual write, even if the editor changes its object before the reply.
for (const reply of ["success", "changed snapshot", "OFFLINE", "CONFLICT"]) {
  const { store, p, s, c, kv, drafts, offers } = await writableStore();
  p.fail.write = [{ err: { code: "ARCHIVED" } }];
  store.markEdited();
  const archived = await store.save(docOf("x = 2")).catch((e) => e.code);
  reconnect(s, false);
  const doc = docOf("x = 3");
  store.markEdited();
  const refused = await store.save(doc).catch((e) => e.refused);
  const lost = reply === "OFFLINE" || reply === "CONFLICT";
  if (lost) p.fail.write = [{ land: true, err: { code: reply } }];
  const release = reply === "changed snapshot" && delayReply(p, "writeIfUnchanged");
  reconnect(s, true); await c.settle();
  if (release) {
    doc.cells[0].code = "x = 4";
    release(); await c.settle();
  }
  if (lost) await c.advance(1000);
  await drafts.queue;
  const copy = await kv.get(drafts.recoveryKey), sha = (await p.files.read()).sha256;
  const written = p.text, label = `#15982 read-only edit, ${reply}`;
  ok(archived === "ARCHIVED" && refused && p.count("write") === 2 && p.ver === 2 &&
    p.text.includes('"x = 3"') && store.state === "clean" && !store.unsynced() && !(await kv.get(drafts.key)) &&
    copy?.doc.cells[0].code === "x = 3" && copy.savedSha === sha, label + ": disk and recovery both hold x = 3");
  p.edit(nb("outside")); await store.check(); await c.settle();
  const offered = offers.at(-1)?.recovery[0]?.entry;
  ok(offered?.savedSha === sha && toIpynb(offered.doc) === written, label + ": mismatch offers the exact saved notebook");
  store.close();
}
// #15983: reopen a saved notebook so the undo matches the disk byte for byte.
for (const choice of ["outside", "offline", "unchanged", "Reload", "Overwrite", "Cancel"]) {
  const poll = ["Reload", "Overwrite", "Cancel"].includes(choice);
  for (const code of poll ? [null, "OFFLINE", "AUTH_LAPSED", "ARCHIVED", ...delays] : [null]) {
    await archivedUndo(choice, poll, code);
  }
}
async function archivedUndo(choice, poll, code) {
  const first = await writableStore();
  first.store.markEdited(); await first.store.save(docOf("x = 5")); first.store.close();
  const t = await writableStore(first.p.text), { store, p, s, c, states, docs } = t;
  const saved = await store.load();
  p.fail.write = [{ err: { code: "ARCHIVED" } }];
  store.markEdited();
  const archived = await store.save(docOf("x = 6")).catch((e) => e.code);
  store.markEdited();
  const refused = await store.save(saved).catch((e) => e.refused);
  const reads = p.count("read"), writes = p.count("write"), start = states.length;
  const undo = archived === "ARCHIVED" && refused && toIpynb(saved) === p.text;
  if (choice !== "unchanged") p.edit(nb("outside"));
  const release = (poll || choice === "unchanged") && delayReply(p, "read", code);
  reconnect(s, true);
  // Verification saw the change, but a conflict re-read and the reconnect poll can both fail.
  if (choice === "offline") p.fail.read = [{ code: "OFFLINE" }, { code: "OFFLINE" }];
  const push = store.push().catch((e) => e.code ?? e);
  if (poll) await c.advance(0);
  if (choice === "unchanged") {
    ok(await pending(c, push) === "pending" && !states.slice(start).some((x) => x.state === "clean") &&
      store.savedGen < store.editGen, "#15983 unchanged: no clean report while verification is out");
    release();
  }
  const result = await pending(c, push);
  const checked = undo && p.count("read") > reads && p.count("write") === writes && !docs.length && !store.waiters.length;
  if (choice === "unchanged") {
    ok(checked && result === undefined && await cleanAfterSave(t), "#15983 unchanged: verify before reporting the undo saved");
  } else {
    const asked = checked && result === "CONFLICT" && store.state === "diskChanged" && store.diskSeen()?.doc?.cells[0].code === "outside" &&
      !states.slice(start).some((x) => x.state === "clean") && store.savedGen < store.editGen;
    let answer;
    if (choice === "Reload") answer = store.reload();
    if (choice === "Overwrite") answer = store.overwrite(saved).catch(() => false);
    if (choice === "Cancel") store.hold();
    if (poll) release();
    await c.settle(); await c.advance(7999);
    const waited = !delays.includes(code) || p.count("write") === writes;
    await c.advance(1);
    const untouched = p.count("write") === writes && p.text === nb("outside");
    const final = choice === "Overwrite" ? await pending(c, answer) === "saved" && p.count("write") === writes + 1 &&
        p.text === toIpynb(saved) && await cleanAfterSave(t)
      : choice === "Reload" ? untouched && answer?.cells[0].code === "outside" && !store.unsynced()
      : untouched && store.state === (choice === "Cancel" ? "held" : "diskChanged") && store.unsynced();
    ok(asked && waited && final && !docs.length, `#15983 ${choice}${poll ? " during " + (code ?? "success") : ""}: ask about the outside edit before success and respect the answer`);
  }
  store.close();
}
// A verification and the reconnect poll can observe different versions.
// Hold the reply after the fake service has read the file.
for (const reply of [null, "OFFLINE"]) {
  const { store, p, s, c, drafts, kv } = await writableStore();
  p.fail.write = [{ err: { code: "ARCHIVED" } }];
  store.markEdited();
  const archived = await store.save(docOf("mine")).catch((e) => e.code);
  p.edit(nb("outside"));
  const verify = delayReply(p, "read", reply);
  reconnect(s, true);
  const push = store.push().catch((e) => e.code);
  p.missing = true; await c.advance(0);
  verify(); await c.settle();
  const reload = store.reload();
  await drafts.queue;
  ok(archived === "ARCHIVED" && await pending(c, push) === "NOT_FOUND" && store.state === "missing" &&
    reload === null && store.unsynced() && store.savedGen < store.editGen && !store.waiters.length &&
    p.count("write") === 1 && (await kv.get(drafts.key))?.doc.cells[0].code === "mine",
    `#15983 deletion: late ${reply ?? "success"} cannot revive a deleted file or discard the draft`);
  store.close();
}
// #15983: the service takes its snapshot at issue time. Delay every reply,
// including retries, so a slow verification always overlaps a visible poll.
function slowReplies(p, c, method, ms) {
  const send = p.files[method];
  p.files[method] = async (...args) => {
    try { return await send(...args); }
    finally { await new Promise((resolve) => c.env.setTimeout(resolve, ms)); }
  };
}
for (const [cause, ms] of [["placementChanged", 12000], ["PROJECT_NOT_RESIDENT", 12000], ["placementChanged", 8000]]) {
  const { store, p, s, c } = await writableStore();
  slowReplies(p, c, "versions", 100);
  slowReplies(p, c, "read", ms);
  store.markEdited();
  if (cause === "placementChanged") { s.rev = "r2"; s.emit(cause); }
  else p.fail.write = [{ err: { code: cause } }];
  // Control: let the immediate placement check finish before the short read.
  if (ms === 8000) await c.advance(100);
  const save = store.save(docOf("x = 2")), push = store.push();
  await c.settle(); await c.advance(ms - 1);
  const waiting = p.count("versions") >= 2 && !p.writes.length && await pending(c, save) === "pending" && await pending(c, push) === "pending";
  await c.advance(1001);
  ok(waiting && await pending(c, save) === "saved" && await pending(c, push) === undefined &&
    p.count("read") === 2 && p.count("write") === (cause === "placementChanged" ? 1 : 2) &&
    p.writes.length === 1 && p.text.includes('"x = 2"') && store.diskText === p.text &&
    store.state === "clean" && !store.unsynced() && !store.waiters.length,
    `#15983 ${cause}: one ${ms} ms verification and one successful write settle save and push`);
  store.close();
}
// The new placement can have the same version key but different bytes.
// A later deletion or a newer full read still supersedes the delayed reply.
for (const change of ["same key", "revision first", "deleted", "outside edit"]) {
  const { store, p, s, c } = await writableStore();
  slowReplies(p, c, "versions", 100);
  store.markEdited();
  s.rev = "r2"; s.emit(change === "revision first" ? "reconnected" : "placementChanged");
  p.text = nb("x = 9");
  const release = delayReply(p, "read");
  const save = store.save(docOf("x = 2")).catch((e) => e.code), push = store.push().catch((e) => e.code);
  c.env.setTimeout(release, 12000);
  await c.advance(100);
  if (change === "deleted") p.missing = true;
  if (change === "outside edit") p.edit(nb("x = 3"));
  await c.advance(11900);
  const result = await pending(c, save), pushed = await pending(c, push);
  const expected = change === "deleted" ? result === "NOT_FOUND" && pushed === "NOT_FOUND" && store.state === "missing"
    : result?.policy === "ask" && pushed === "CONFLICT" && store.state === "diskChanged" && store.diskSeen()?.text === p.text;
  ok(expected && store.unsynced() && !store.waiters.length && !p.count("write"),
    `#15983 placement: slow verification respects the latest file (${change})`);
  store.close();
}
// Start with a stamped file, so undo restores exactly the bytes on disk.
async function refusedUndo() {
  const first = await writableStore();
  first.store.markEdited(); await first.store.save(docOf("x = 5")); first.store.close();
  const t = await writableStore(first.p.text), { store, p } = t;
  const saved = await store.load();
  p.fail.write = [{ err: { code: "ARCHIVED" } }];
  store.markEdited();
  const archived = await store.save(docOf("x = 6")).catch((e) => e.code);
  store.markEdited();
  const refused = await store.save(saved).catch((e) => e.refused);
  if (archived !== "ARCHIVED" || !refused || toIpynb(saved) !== p.text) throw new Error("expected an archived undo");
  return { ...t, saved };
}
for (const sameKey of [false, true]) {
  const t = await refusedUndo(), { store, p, s, c } = t;
  const original = p.text, version = p.ver;
  p.edit(nb("outside"));
  const verify = delayReply(p, "read");
  reconnect(s, true);
  const push = store.push().catch((e) => e.code);
  p.edit(original);
  if (sameKey) p.ver = version;
  await c.advance(0);
  // The poll already confirmed the base. A redundant read would stall push.
  p.fail.read = [{ code: "OFFLINE" }];
  verify(); await c.settle();
  const noRetry = p.fail.read.length === 1;
  p.fail.read = [];
  ok(noRetry && await pending(c, push) === undefined && store.reload() === null && !store.asking &&
    store.diskText === original && p.text === original && p.count("write") === 1 && await cleanAfterSave(t),
    `#15983 restoration: the poll found the original (${sameKey ? "same" : "new"} version) after verification`);
  store.close();
}
for (const mode of ["cpython", "gnur"]) {
  const { store, p, offers, c, drafts } = await writableStore();
  const doc = await store.load();
  doc.mode = mode; doc.cells[0].code = "x = 3"; store.markEdited();
  await store.save(doc); await drafts.queue;
  const written = p.text, sha = (await p.files.read()).sha256;
  p.edit(nb("outside")); await store.check(); await c.settle();
  const offered = offers.at(-1)?.recovery[0]?.entry;
  ok(offered?.savedSha === sha && offered.doc.mode === mode && offered.doc.cells[0].code === "x = 3" &&
    offered.doc.metadata.sagebrush.last_saved?.at === "1970-01-01T00:00:00Z" && toIpynb(offered.doc) === written,
    `#15982 ${mode}: the offered notebook serializes to the saved bytes including the history stamp`);
  store.close();
}
for (const order of ["poll first", "verification first", "late deletion"]) {
  const { store, p, s, c } = await refusedUndo();
  p.fail.read = [{ code: "OFFLINE" }];
  reconnect(s, true); await c.settle();
  p.missing = order === "late deletion";
  if (!p.missing) p.edit(nb("outside1"));
  const poll = delayReply(p, p.missing ? "versions" : "read"); await c.advance(0);
  p.missing = false;
  p.edit(nb("outside2"));
  const verify = delayReply(p, "read"); await c.advance(1000);
  if (order === "poll first") { poll(); await c.settle(); verify(); }
  else { verify(); await c.settle(); poll(); }
  await c.settle();
  ok(store.state === "diskChanged" && store.reload()?.cells[0].code === "outside2" &&
    store.diskText === p.text && !store.unsynced() && p.count("write") === 1,
    `#15983 retry: verification is newer than the poll (${order})`);
  store.close();
}
for (const same of [true, false]) {
  const { store, p, s, c, saved, drafts, kv } = await refusedUndo();
  p.edit(nb("outside"));
  const verify = delayReply(p, "read");
  reconnect(s, true);
  const push = store.push().catch((e) => e.code);
  if (!same) store.markEdited();
  const save = store.save(same ? saved : docOf("new snapshot"));
  p.fail.read = [{ code: "OFFLINE" }, { code: "OFFLINE" }];
  verify(); await c.settle(); await c.advance(0);
  const result = await pending(c, save);
  ok(await pending(c, push) === "CONFLICT" && result?.policy === "ask" && result.conflict?.cells[0].code === "outside" &&
    !store.waiters.length && store.state === "diskChanged" && store.diskSeen()?.text === p.text &&
    store.savedGen < store.editGen && store.unsynced() && p.count("write") === 1 &&
    (await kv.get(drafts.key))?.doc.cells[0].code === (same ? "x = 5" : "new snapshot"),
    `#15983 concurrent save: answer both callers with the verified conflict (${same ? "same" : "new"} snapshot)`);
  store.close();
}
// #15984: the first reconnect's verification cannot authorize a write
// after a second reconnect or a change in write access alone.
for (const access of ["read-only", "caps only", "writable", "read-only with poll"]) for (const code of [null, "OFFLINE", "AUTH_LAPSED", "ARCHIVED", ...delays]) {
  const t = await writableStore(), { store, p, s, c, kv, drafts } = t;
  p.fail.write = [{ err: { code: "ARCHIVED" } }];
  store.markEdited();
  const archived = await store.save(docOf("x = 2")).catch((e) => e.code);
  const release = delayReply(p, "read", code);
  reconnect(s, true);
  const push = store.push().catch((e) => e);
  const verifying = archived === "ARCHIVED" && p.count("read") === 2 && p.count("write") === 1;
  if (access === "caps only") s.caps.write = false;
  else reconnect(s, access === "writable");
  if (access === "read-only with poll") await c.advance(0);
  release(); await c.settle();
  const writable = access === "writable";
  const blocked = writable || ((await pending(c, push))?.refused && !store.waiters.length &&
    store.state === "readOnly" && store.savedGen === 0 && store.unsynced() && p.count("write") === 1 &&
    p.text === nb("x = 1") && (await kv.get(drafts.key))?.doc.cells[0].code === "x = 2");
  if (!writable) reconnect(s, true);
  await c.advance(7999);
  const waited = !delays.includes(code) || p.count("write") === 1;
  await c.advance(1);
  ok(verifying && blocked && waited && (!writable || await pending(c, push) === undefined) &&
    p.calls.filter((op) => op !== "versions").join() === "read,write,read,read,write" &&
    p.text.includes('"x = 2"') && await cleanAfterSave(t), `#15984 ${access}, late ${code ?? "success"}: verify again with write access`);
  store.close();
}
// #16579: the poll offers Reload while the only save is still on the wire.
// Access may return before the old reply, even without a reconnect event.
const lateReplies = [null, "OFFLINE", "AUTH_LAPSED", "ARCHIVED", ...delays];
for (const access of ["after reply", "before reply", "caps only"]) {
  for (const method of ["writeIfUnchanged", "read"]) for (const code of lateReplies) {
    const { store, p, s, c, drafts, kv } = await writableStore();
    if (method === "read") reconnect(s, true);
    const release = delayReply(p, method, code);
    store.markEdited();
    const save = Promise.allSettled([store.save(docOf("discarded"))]);
    if (access === "caps only") s.caps.write = false;
    else reconnect(s, false);
    p.edit(nb("outside")); await store.check();
    const chosen = store.reload();
    if (access === "before reply") reconnect(s, true);
    if (access === "caps only") { s.caps.write = true; await store.check(); }
    release(); await c.settle();
    if (access === "after reply") reconnect(s, true);
    await c.advance(60_000); await drafts.queue;
    const sent = method === "read" ? 0 : 1;
    ok(readOnlyRefusal((await pending(c, save))[0]) && chosen?.cells[0].code === "outside" &&
      p.count("write") === sent && p.writes.length === (code ? 0 : sent) && p.text === nb("outside") &&
      store.diskText === p.text && store.state === "clean" && !store.unsynced() && !store.waiters.length &&
      !(await kv.get(drafts.key)), `#16579 Reload during ${method} ${code ?? "success"}, writable ${access}`);
    store.close();
  }
}
// #16580: a fresh push after sign-in sees the current access. A poll can
// also observe the permission change before the failing reply arrives.
for (const access of ["reconnect", "caps only", "poll before reply"]) {
  const t = await writableStore(), { store, p, s, c, drafts, kv } = t;
  const release = delayReply(p, "writeIfUnchanged", "AUTH_LAPSED");
  store.markEdited();
  const save = Promise.allSettled([store.save(docOf("mine"))]);
  if (access === "poll before reply") { reconnect(s, false); await store.check(); }
  release(); await c.settle();
  const paused = store.paused;
  if (access === "reconnect") reconnect(s, false);
  if (access === "caps only") s.caps.write = false;
  const push = await pending(c, Promise.allSettled([store.push()]));
  await c.advance(60_000); await drafts.queue;
  ok(paused === (access !== "poll before reply") && readOnlyRefusal((await pending(c, save))[0]) &&
    readOnlyRefusal(push[0]) && push[0].reason.code !== "AUTH_LAPSED" && store.state === "readOnly" &&
    !store.waiters.length && p.count("write") === 1 && !p.writes.length && (await kv.get(drafts.key))?.doc.cells[0].code === "mine",
    `#16580 fresh push refuses read-only after AUTH_LAPSED (${access})`);
  reconnect(s, true); await c.advance(60_000);
  ok(p.writes.length === 1 && p.text.includes('"mine"') && await cleanAfterSave(t), `#16580 retained edit saves (${access})`);
  store.close();
}
// A fresh push can also arrive during the retry, before a poll offers Reload.
for (const method of ["read", "writeIfUnchanged"]) for (const code of lateReplies) {
  const { store, p, s, c } = await writableStore();
  p.fail.write = [{ err: { code: "AUTH_LAPSED" } }];
  store.markEdited();
  const save = Promise.allSettled([store.save(docOf("mine"))]);
  await c.settle();
  const release = delayReply(p, method, code);
  reconnect(s, true); await c.settle();
  reconnect(s, false);
  const push = await pending(c, Promise.allSettled([store.push()]));
  p.edit(nb("outside")); await store.check();
  const chosen = store.reload();
  release(); await c.settle();
  reconnect(s, true); await c.advance(60_000);
  ok(readOnlyRefusal((await pending(c, save))[0]) && readOnlyRefusal(push[0]) && push[0].reason.code !== "AUTH_LAPSED" &&
    chosen?.cells[0].code === "outside" && p.text === nb("outside") && p.count("write") === (method === "read" ? 1 : 2) &&
    !store.waiters.length && !store.unsynced(), `#16580 fresh push during retry, Reload before ${method} ${code ?? "success"}`);
  store.close();
}
// #16582: B has no snapshot yet when access is lost. Only A can land.
const retries = [["immediate"], ["poll", "read"], ["caps loss", "read"], ["Reload", "read"]];
for (const method of ["read", "writeIfUnchanged"]) for (const code of lateReplies) retries.push(["reconnect", method, code]);
for (const [during, method, code] of retries) {
  const label = during === "reconnect" ? `late ${method} ${code ?? "success"}` : during;
  const t = await writableStore(), { store, p, s, c, drafts, kv } = t;
  p.fail.write = [{ err: { code: "AUTH_LAPSED" } }];
  store.markEdited();
  const a = Promise.allSettled([store.save(docOf("A"))]);
  await c.settle();
  store.markEdited();
  if (during === "caps loss") { s.caps.write = false; await store.check(); }
  else reconnect(s, false);
  const release = method && delayReply(p, method, code);
  reconnect(s, true);
  const push = store.push().catch((e) => e.code);
  const waiting = !release || await pending(c, push) === "pending";
  if (release) {
    if (during === "reconnect") reconnect(s, true);
    if (during === "Reload") p.edit(nb("outside"));
    await store.check();
    if (during === "Reload") store.reload();
    release(); await c.settle();
  }
  await c.advance(60_000); await drafts.queue;
  const result = await pending(c, push);
  const done = waiting && readOnlyRefusal((await pending(c, a))[0]) && !store.pending && !store.inflight && !store.waiters.length;
  if (during === "Reload") {
    ok(done && result === "CONFLICT" && p.count("write") === 1 && p.text === nb("outside") && !store.unsynced() &&
      !(await kv.get(drafts.key)), "#16582 Reload during retry settles push without writing A");
  } else {
    ok(done && result === "UNSYNCED" && p.writes.length === 1 && p.text.includes('"A"') && store.savedGen === 1 &&
      store.editGen === 2 && store.unsynced() && (await kv.get(drafts.key))?.editGen === 1,
      `#16582 push settles UNSYNCED once A lands without B (${label})`);
    const b = store.save(docOf("B")); await c.advance(MIN_GAP);
    ok(await pending(c, b) === "saved" && p.writes.length === 2 && p.text.includes('"B"') && await cleanAfterSave(t),
      `#16582 B can still be saved when submitted (${label})`);
  }
  store.close();
}
// #16583: access returns before the reply. No push to restart the save.
for (const access of ["reconnect", "reconnect with poll", "caps only"]) {
  for (const method of ["read", "writeIfUnchanged"]) for (const code of lateReplies) {
    const t = await writableStore(), { store, p, s, c } = t;
    const verify = method === "read";
    if (verify) reconnect(s, true);
    const release = delayReply(p, method, code);
    store.markEdited();
    const save = Promise.allSettled([store.save(docOf("mine"))]);
    const sent = verify ? 0 : 1;
    const started = p.count("read") === (verify ? 2 : 1) && p.count("write") === sent;
    if (access === "caps only") {
      s.caps.write = false; await store.check();
      s.caps.write = true; await store.check();
    } else {
      reconnect(s, false);
      reconnect(s, true);
      if (access === "reconnect with poll") await store.check();
    }
    const reads = p.count("read");
    release(); await c.settle();
    await c.advance(7999);
    const waited = !delays.includes(code) || (p.count("write") === sent && p.count("read") === reads);
    await c.advance(1);
    const retried = p.count("write") === (code ? sent + 1 : 1);
    await c.advance(60_000);
    ok(started && waited && retried && readOnlyRefusal((await pending(c, save))[0]) && !store.paused &&
      (!verify || !code || p.count("read") >= 3) && p.writes.length === 1 && p.text.includes('"mine"') && await cleanAfterSave(t),
      `#16583 late ${method} ${code ?? "success"} after ${access}`);
    store.close();
  }
}
// Losing access during verification does not excuse a new failure of the
// subsequent write. That request started with access restored.
{
  const t = await writableStore(), { store, p, s, c } = t;
  reconnect(s, true);
  const release = delayReply(p, "read");
  store.markEdited();
  const save = Promise.allSettled([store.save(docOf("mine"))]);
  s.caps.write = false; await store.check();
  s.caps.write = true; await store.check();
  p.fail.write = [{ err: { code: "AUTH_LAPSED" } }];
  release(); await c.settle(); await c.advance(60_000);
  const blocked = readOnlyRefusal((await pending(c, save))[0]) && store.paused && store.unsynced() &&
    p.count("write") === 1 && !p.writes.length;
  reconnect(s, true); await c.advance(60_000);
  ok(blocked && p.writes.length === 1 && await cleanAfterSave(t), "#16583 a current lapse still waits for reconnect");
  store.close();
}
// #17691: the real session over the same project. The timer's renew takes write access away at 5 s, and a poll's expired
// token renews at 10 s and gives it back, with no reconnect; the call held since before then is refused only after that.
// Only the session sees the order. (access: each renew's caps.write; null: the renew names no caps)
async function renewedSession({ access = [false, true], load = true } = {}) {
  const p = project(nb("x = 1")), c = clock(), kv = memKv(), hub = { renews: 0, dead: false };
  const caps = [true, ...access];
  const send = (name) => (...a) => p.files[name](...a);
  const { files, session: s } = await openSession({
    hub: "https://cocalc.test", location: { hash: "#code=C1&project=p1&path=hw%2Flab1.ipynb", pathname: "/", search: "" },
    history: { replaceState() {} }, storage: { getItem: () => null, setItem() {}, removeItem() {} },
    channel: () => ({ postMessage() {}, close() {} }), openWindow: () => null,
    now: c.env.now, setTimer: c.env.setTimeout, clearTimer: c.env.clearTimeout,
    connect: () => ({ close() {}, read: send("read"), versions: send("versions"), writeIfUnchanged: send("writeIfUnchanged") }),
    fetch: async (url) => {
      if (url.endsWith("/renew")) {
        hub.renews++;
        if (hub.dead) return { ok: false, status: 401, json: async () => ({ code: "SID_DEAD" }) };
      }
      const write = caps.length ? caps.shift() : null;
      return { ok: true, status: 200, json: async () => ({ token: `t${hub.renews}`, exp: c.now + RENEW_LEAD_MS + (caps.length ? 5000 : 900_000),
        sid: "sid", project: { id: "p1", title: "Lab" }, account: { account_id: "a1", name: "Student" },
        host: { id: "host-a", connect_url: "https://host-a.cocalc.test" }, path: "hw/lab1.ipynb", ...(write === null ? {} : { caps: { write } }) }) };
    },
  });
  const lapses = []; s.on("authLapse", (e) => lapses.push(e));
  const drafts = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t1", now: () => c.now });
  const store = new CocalcProjectStore({ files, session: s, path: "hw/lab1.ipynb", env: c.env, drafts, writes: true });
  if (load) await store.load();
  const settle = async () => { for (let i = 0; i < 5; i++) await c.settle(); };
  // (an edit whose write (or the read verifying it) is on the wire, unanswered: `release()` delivers its refusal)
  const hold = async (method, code) => {
    let release;
    if (method === "read") p.fail.write = [{ err: { code: "OFFLINE" } }];
    else release = delayReply(p, method, code);
    store.markEdited();
    const save = Promise.allSettled([store.save(docOf("mine"))]);
    await settle();
    if (method === "read") { release = delayReply(p, method, code); await c.advance(1000); }
    return { save, release: async () => { release(); await settle(); } };
  };
  // (past both renews, the store polling after each)
  const renewal = async (n) => {
    if (n === 2) p.fail.versions = [{ code: "TOKEN_EXPIRED" }];
    await c.advance(n * 5000 - c.now); await settle(); await store.check(); await settle();
  };
  const renewals = async () => { await renewal(1); await renewal(2); };
  return { p, c, kv, s, hub, lapses, drafts, store, settle, hold, renewal, renewals, confirmUnchanged: true };
}
for (const method of ["writeIfUnchanged", "read"]) for (const code of ["AUTH_LAPSED", "ARCHIVED"]) {
  for (const access of [[false, true], [true, true], [null, null]]) {
    const t = await renewedSession({ access }), { p, c, s, store, hub } = t;
    const { release } = await t.hold(method, code);
    await t.renewals();
    const held = hub.renews === 2 && s.caps.write && !!store.inflight && !p.writes.length;
    await release(); await c.advance(60_000); await t.settle();
    ok(held && !t.lapses.length && !s.lapsed && !store.paused && p.writes.length === 1 && p.text.includes('"mine"') && await cleanAfterSave(t),
      `#17691 a stale ${code} (${method}, ${access[0] === null ? "renews naming no caps" : access[0] ? "access kept" : "access lost and back"}) never lapses the session: verified again, saved once`);
    store.close();
  }
  // Reload discarded the edit: the stale refusal leaves the page clean, and a later edit saves.
  {
    const t = await renewedSession(), { p, c, s, store } = t;
    const { release } = await t.hold(method, code);
    p.edit(nb("outside")); await store.check();
    await t.renewal(1);
    const chosen = store.reload();
    await t.renewal(2);
    await release(); await c.advance(60_000); await t.settle();
    const clean = chosen?.cells[0].code === "outside" && !t.lapses.length && !store.paused && store.state === "clean" &&
      !store.unsynced() && p.text === nb("outside") && !p.writes.length;
    store.markEdited(); void store.save(docOf("next")); await c.advance(MIN_GAP); await t.settle();
    ok(clean && p.writes.length === 1 && p.text.includes('"next"') && s.caps.write, `#17691 Reload, then a stale ${code} (${method}): clean, and a later edit saves`);
    store.close();
  }
  // The file changed meanwhile, and a newer edit was made: asked, nothing written over it, the newest edit kept.
  {
    const t = await renewedSession(), { p, c, store } = t;
    const { release } = await t.hold(method, code);
    await t.renewals();
    store.markEdited(); void store.save(docOf("newer")).catch(() => {});
    p.edit(nb("outside"));
    await release(); await c.advance(60_000); await t.settle();
    const asked = store.state === "diskChanged" && p.text === nb("outside") && !p.writes.length && store.newestOwn().cells[0].code === "newer";
    void store.overwrite(store.newestOwn()); await c.advance(MIN_GAP); await t.settle();
    ok(asked && p.writes.length === 1 && p.text.includes('"newer"'), `#17691 a stale ${code} (${method}) after an outside change: asked first, the newest edit kept`);
    store.close();
  }
  // Refusals that are current: the session lapses and saving pauses, the edit kept.
  for (const what of ["no renew since", "access still lost", "sent after the renews", "still true on the retry"]) {
    const t = await renewedSession(), { p, c, s, store } = t;
    if (what === "sent after the renews") await t.renewals();
    const { release } = await t.hold(method, code);
    if (what === "access still lost") await c.advance(5000 - c.now);
    if (what === "still true on the retry") {
      await t.renewals();
      const refused = async () => { throw { code }; };
      p.files.read = refused; p.files.versions = refused; p.files.writeIfUnchanged = refused;
    }
    await t.settle(); await release();
    // (a read is asked again at once by the session, a write only by the store, after its backoff)
    const at = t.lapses.length, late = what === "still true on the retry" && method !== "read";
    await c.advance(60_000); await t.settle();
    ok(at === (late ? 0 : 1) && t.lapses.length === 1 && s.lapsed && store.paused && store.unsynced() &&
      !p.writes.length && store.newestOwn().cells[0].code === "mine", `#17691 a current ${code} (${method}, ${what}) lapses: paused, the edit kept`);
    store.close();
  }
}
// (a stale placement's own renew refused: the renew was sent last, so its refusal is current, whatever renews came before)
{
  const t = await renewedSession(), { p, s, store, hub } = t;
  const { release } = await t.hold("writeIfUnchanged", "TOKEN_EXPIRED");
  await t.renewals();
  hub.dead = true;
  await release(); await t.settle();
  ok(t.lapses.length === 1 && t.lapses[0].reason === "SID_DEAD" && s.lapsed && store.paused && !p.writes.length && store.unsynced(), "#17691 a call's own renew refused after earlier renews: lapsed");
  store.close();
}

// The first open: nothing retries it, so a stale refusal of its version check or its read is asked again by the session.
for (const method of ["versions", "read"]) for (const code of ["NOT_COLLABORATOR", "ARCHIVED"]) for (const still of [false, true]) {
  const t = await renewedSession({ access: [null], load: false }), { p, c, s, store } = t;
  const release = delayReply(p, method, code);
  const loading = store.load();
  await t.settle(); await c.advance(5000); await t.settle();
  if (still) p.files[method] = async () => { throw { code }; };
  release(); await t.settle();
  const doc = await loading;
  if (still) {
    ok(t.hub.renews === 1 && t.lapses.length === 1 && t.lapses[0].reason === code && s.lapseReason === code && store.state === "refused" && store.isPlaceholder(doc),
      `#17691 first open, ${method} refused ${code} again when asked again: lapsed, with its reason`);
  } else {
    const opened = t.hub.renews === 1 && doc.cells[0].code === "x = 1" && store.state === "clean" && !t.lapses.length;
    p.edit(nb("outside")); await c.advance(CHECK_VISIBLE_MS); await t.settle();
    ok(opened && store.diskText === nb("outside"), `#17691 first open, a stale ${code} (${method}): the file opens, and is checked from then on`);
  }
  store.close();
}

// #22267: a save refused for an expired token, which the session renews and sends again, after Reload discarded its edit
// and the file went back to the very version the edit was based on, so the write's own check would pass.
for (const code of ["TOKEN_EXPIRED", "PLACEMENT_STALE"]) for (const discard of [true, false]) {
  const t = await renewedSession({ access: [true, true] }), { p, c, s, store } = t, base = p.text;
  const { release } = await t.hold("writeIfUnchanged", code), sent = p.count("write");
  if (discard) {
    p.edit(nb("outside")); await store.check(); await t.settle();
    store.reload(); await t.settle();
    p.edit(base);
  }
  await release(); await t.settle();
  const resent = p.count("write") - sent;
  await c.advance(60_000); await store.check(); await t.settle();
  if (!discard) ok(resent === 1 && p.writes.length === 1 && p.text.includes('"mine"'), `#22267 a save refused ${code} is sent again and lands`, { resent, writes: p.writes.length });
  else {
    const kept = !resent && !p.writes.length && p.text === base && !store.unsynced() && !t.lapses.length;
    store.markEdited(); void store.save(docOf("next")); await c.advance(MIN_GAP); await t.settle();
    ok(kept && p.writes.length === 1 && p.text.includes('"next"') && s.caps.write, `#22267 Reload, the file back as it was, then ${code}: the discarded edit is never sent again, and a later edit saves`, { resent, kept, writes: p.writes.length });
  }
  store.close();
}
// #17692: Reload while typing (undone before its save) or a run is under way, and access back before that ends. The
// page's own wiring and dialog; the end of the typing or the run is all that is left to say "clean".
const tinyDoc = () => {
  const make = (tag) => { const el = { tag, children: [], textContent: "", setAttribute() {},
    append(...xs) { for (const x of xs) { x.parent = el; el.children.push(x); } },
    remove() { const xs = el.parent?.children; if (xs?.includes(el)) xs.splice(xs.indexOf(el), 1); } }; return el; };
  return { createElement: make };
};
const allEls = (el) => [el, ...el.children.flatMap(allEls)];
for (const why of ["typing", "run"]) for (const access of ["caps only", "reconnect"]) for (const first of ["reply", why]) {
  const t = await writableStore(), { store, p, s, c, drafts, kv } = t;
  const on = {}, doc = tinyDoc(), root = doc.createElement("div");
  const page = { doc: docOf("discarded"), store, on: (ev, f) => { on[ev] = f; return () => {}; }, snapshot: () => page.doc, applyRemote: (d) => { page.doc = d; } };
  const off = wireEntryWrites({ store, notebook: page, root, doc, timers: c.env });
  const release = delayReply(p, "writeIfUnchanged", "AUTH_LAPSED");
  on.change();
  const save = Promise.allSettled([store.save(page.doc)]);
  await c.settle();
  if (why === "typing") on.dirty(); else on.running(true, store);
  if (access === "caps only") { s.caps.write = false; await store.check(); } else reconnect(s, false);
  p.edit(nb("outside")); await store.check();
  await allEls(root).find((b) => b.textContent.startsWith("Reload")).onclick();
  if (access === "caps only") { s.caps.write = true; await store.check(); } else reconnect(s, true);
  const counted = store.unsynced() && store.state === "dirty";
  const end = async () => { if (why === "run") on.running(false, store); await c.advance(TYPING_MS); };
  if (first === "reply") { release(); await c.settle(); await end(); } else { await end(); release(); await c.settle(); }
  const atOnce = store.state;
  await c.advance(60_000); await drafts.queue;
  ok(counted && atOnce === "clean" && store.state === "clean" && !store.unsynced() && p.text === nb("outside") && !p.writes.length &&
    page.doc.cells[0].code === "outside" && !(await kv.get(drafts.key)) && readOnlyRefusal((await pending(c, save))[0]),
    `#17692 Reload, access back (${access}), then the ${why} ends, ${first} first: clean`);
  off(); store.close();
}
// (an edit not saved yet stays "dirty" when typing or a run ends; a closed store says nothing)
{
  const { store, states } = await writableStore();
  store.runStarted(); store.markTyping(true); store.markEdited();
  store.markTyping(false); store.runEnded();
  const n = states.length;
  ok(store.state === "dirty" && store.unsynced(), "#17692 an unsaved edit stays dirty when typing and a run end");
  store.discardUnsaved(); store.close(); store.markTyping(false);
  ok(states.length === n && store.state === "dirty", "#17692 a closed store tells its listeners nothing");
}
// The session opens read-only and later becomes writable, without browser drafts.
{
  const { store, p, s, c } = await open(undefined, { writes: true, write: false });
  reconnect(s, true);
  const old = docOf("A");
  store.markEdited(); await store.save(old); await c.advance(MIN_GAP);
  store.markEdited(); store.noteQueued(docOf("B"));
  p.edit(nb("outside")); await store.check();
  const answer = store.overwrite(old); await c.advance(MIN_GAP);
  ok(await pending(c, answer) === "saved" && p.text.includes('"B"') && !store.unsynced(),
    "Overwrite uses the newest queued snapshot after opening read-only");
  store.close();
}
// Retry Overwrite with A after B was submitted. A later change has no snapshot yet.
for (const during of ["write", "read-only"]) {
  const { store, p, s, c } = await writableStore();
  const old = docOf("A");
  store.markEdited(); await store.save(old); await c.advance(MIN_GAP);
  const release = during === "write" ? delayReply(p, "writeIfUnchanged") : null;
  s.caps.write = during === "write";
  const next = docOf("B");
  store.markEdited(); const b = store.save(next).catch((e) => e.refused);
  await c.settle();
  if (release) next.cells[0].code = "C"; // The write owns the serialized B.
  const gen = store.editGen;
  store.markEdited(); p.edit(nb("outside")); await store.check();
  s.caps.write = true;
  const answer = store.overwrite(old);
  release?.(); await c.settle(); await c.advance(MIN_GAP);
  const result = await pending(c, b);
  ok((release ? result?.policy === "ask" : result === true) && await pending(c, answer) === "saved" &&
    p.text.includes('"B"') && store.savedGen === gen && store.unsynced() && !store.waiters.length,
    `Overwrite during ${during} uses B without crediting a later unsent change`);
  store.close();
}
// A poll reads an intermediate version before the conflict read offers the latest one.
{
  const t = await writableStore(), { store, p, c } = t;
  p.edit(nb("first"));
  const reply = delayReply(p, "writeIfUnchanged", "CONFLICT");
  store.markEdited(); const save = store.save(docOf("mine")); await store.check();
  p.edit(nb("intermediate"));
  const read = delayReply(p, "read"), poll = store.check(); await c.settle();
  p.edit(nb("latest")); reply(); await c.settle();
  const chosen = store.reload();
  read(); await poll;
  ok((await pending(c, save))?.policy === "ask" && chosen?.cells[0].code === "latest" &&
    !t.docs.length && store.diskText === p.text && !store.unsynced(),
    "Reload keeps the latest conflict read when an older poll returns");
  store.close();
}
// (#6279 with #13994) a "Can't open" placeholder saved in the refused state after a refused real edit, with an ARCHIVED
// write pending: kept as the refused document, but never the newest own one, so the reconnect's resumed write is the
// real edit and the placeholder is never written over the file
for (const stamped of [false, true]) {
  const t = await openWithDrafts(memKv());
  const bad = await open("{bad"), ph = bad.doc; // (this page's placeholder)
  t.p.fail.write = [{ err: Object.assign(new Error("archived"), { code: "ARCHIVED" }) }];
  t.store.markEdited();
  await t.store.save(docOf("x = 2")).catch(() => {});
  t.store.markEdited();
  await t.store.save(docOf("x = 3")).catch(() => {});
  const phRefused = await t.store.save(ph, stamped ? { stamp: t.store.stamp() } : null).then(() => false, (e) => !!e);
  t.s.emit("authLapse");
  t.s.emit("reconnected"); await t.c.settle();
  const back = await t.store.load();
  ok(phRefused && t.p.writes.length === 1 && t.p.text.includes("x = 3") && !/Can't open/.test(t.p.text) && back.cells[0].code === "x = 3", `a placeholder kept while refused (${stamped ? "stamped" : "unstamped"}) is never the reconnect's resumed write: ` + JSON.stringify({ phRefused, writes: t.p.writes.length, back: back.cells[0].code }));
  t.store.close(); bad.store.close();
}

// #14003: a failed open's refusal, asked to be saved or queued with nothing changed on it, leaves nothing unsaved: the file
// opened next is clean, and a later open shows the file as it is then. An edit made on the refusal still counts
for (const how of ["save", "noteQueued"]) for (const bad of ["invalid", "missing", "read error"]) for (const write of [true, false]) {
  const say = `#14003 ${bad}, ${how}, writes ${write ? "on" : "off"}`, rest = write ? "clean" : "readOnly";
  const keep = (store, doc) => (how === "save" ? store.save(doc).catch(() => {}) : store.noteQueued(doc));
  const fail = async (t) => {
    if (bad === "invalid") t.p.edit("{bad"); else if (bad === "missing") t.p.missing = true; else t.p.fail.read = [new Error("x")];
    return t.store.load();
  };
  for (const undone of [false, true]) {
    const t = await open(nb("first"), { write, writes: write }), ph = await fail(t);
    if (undone) { t.store.markEdited(); await keep(t.store, { ...ph, name: "Renamed" }); }
    const edited = t.store.unsynced();
    t.store.markEdited(); await keep(t.store, structuredClone(ph));
    t.p.missing = false; t.p.edit(nb("second"));
    const shown = await t.store.load(), state = t.store.state, unsynced = t.store.unsynced();
    const push = await Promise.race([t.store.push().then(() => "ok", (e) => e.code), t.c.settle().then(t.c.settle)]);
    const cleared = await t.store.clearOrigin().then(() => "ok", (e) => e.code);
    t.p.edit(nb("third"));
    const later = await t.store.load();
    ok(edited === undone && shown.cells[0].code === "second" && state === rest && !unsynced && push === "ok" && cleared === "ok" && later.cells[0].code === "third" && !t.p.count("write"),
      `${say}${undone ? ", an edit undone" : ""}: ` + JSON.stringify({ edited, shown: shown.cells[0].code, state, unsynced, push, cleared, later: later.cells[0].code }));
    t.store.close();
  }
  const t = await open(nb("first"), { write, writes: write }), ph = await fail(t);
  t.store.markEdited(); await keep(t.store, { ...ph, cells: [...ph.cells, { id: "n1", type: "code", code: "typed" }] });
  t.p.missing = false; t.p.edit(nb("second")); const shown = await t.store.load();
  const code = await t.store.clearOrigin().then(() => "ok", (e) => e.code);
  // (read-only and the file gone: the page's edits are locked, and none is kept, as before)
  if (write || bad !== "missing") ok(shown.cells[0].code === "second" && code === "UNSYNCED" && t.store.refusedDoc?.cells[1]?.code === "typed" && !t.p.count("write"), `${say}: a cell typed on the refusal is kept, and sign-out asks: ` + code);
  t.store.close();
}
// ... and never hides a real edit refused meanwhile (a save of the last visit's document, late), nor a queued one
for (const late of ["save", "noteQueued"]) {
  const t = await open(nb("first"), { writes: true });
  t.p.edit("{bad"); const ph = await t.store.load();
  t.store.markEdited();
  if (late === "save") await t.store.save(docOf("mine")).catch(() => {}); else t.store.noteQueued(docOf("mine"));
  await t.store.save(structuredClone(ph)).catch(() => {});
  ok(t.store.unsynced() && t.store.savedGen < t.store.editGen, `#14003: a real edit (${late}) before the refusal's own save stays unsynced`);
  t.store.close();
}

// ... nor does an older snapshot of the refusal, asked for again late, hide an edit typed on it since (with or without a
// second failed open between, whose own reason can differ), nor does one saved after a failed open that kept that edit
for (const write of [true, false]) for (const again of [false, true]) for (const how of ["save", "noteQueued"]) {
  const t = await open(nb("first"), { write, writes: write });
  t.p.edit("{bad"); const ph = await t.store.load(), old = structuredClone(ph), s1 = t.store.stamp();
  t.store.markEdited(); await t.store.save(old, { stamp: s1 }).catch(() => {});
  if (again) { t.p.fail.read = [new Error("x")]; await t.store.load(); }
  const typed = { ...ph, cells: [...ph.cells, { id: "n1", type: "code", code: "typed" }] };
  t.store.markEdited(); if (how === "save") await t.store.save(typed, { stamp: t.store.stamp() }).catch(() => {}); else t.store.noteQueued(typed, t.store.stamp());
  await t.store.save(old, { stamp: write ? t.store.stamp() : s1 }).catch(() => {});
  ok(t.store.unsynced() && (t.store.queuedDoc ?? t.store.refusedDoc)?.cells[1]?.code === "typed", `#14003, writes ${write ? "on" : "off"}: a late older refusal never hides a cell typed since (${how}${again ? ", after a second failed open" : ""})`);
  t.store.close();
}
for (const extra of ["doc", "cell"]) {
  const t = await open(nb("first"), { writes: true });
  t.p.edit("{bad"); const ph = await t.store.load();
  t.store.markEdited();
  await t.store.save(extra === "doc" ? { ...ph, autorun: false } : { ...ph, cells: [{ ...ph.cells[0], metadata: { tags: ["mine"] } }] }).catch(() => {});
  ok(t.store.unsynced() && t.store.refusedDoc, `#14003: a ${extra}'s setting changed on the refusal is kept as an edit`);
  t.store.close();
}
// ... an edit kept through a second failed open isn't forgotten by the new refusal's own save; and one saved late, for
// the first failure's reason, is nothing unsaved
{
  const t = await open(nb("first"), { writes: true });
  t.p.edit("{bad"); const ph = await t.store.load();
  t.store.markEdited(); await t.store.save({ ...ph, name: "Mine" }).catch(() => {});
  t.p.fail.read = [new Error("x")]; const ph2 = await t.store.load();
  await t.store.save(ph2).catch(() => {});
  ok(t.store.unsynced(), "#14003: an edit unsaved when the file failed to open again stays unsynced");
  t.store.close();
  const u = await open(nb("first"), { writes: true });
  u.p.edit("{bad"); const first = await u.store.load();
  u.p.fail.read = [new Error("x")]; await u.store.load();
  u.store.markEdited(); await u.store.save(first).catch(() => {});
  ok(!u.store.unsynced(), "#14003: the first failure's refusal, saved after the second, leaves nothing unsaved");
  u.store.close();
}

// ... and read-only, a setting changed on the refusal of a file that's gone never stops the file, once back, being followed
{
  const t = await open(nb("first"), { write: false, writes: false });
  t.p.missing = true; const ph = await t.store.load();
  await t.store.save({ ...ph, autorun: "always" }).catch(() => {});
  t.p.missing = false; t.p.edit(nb("second")); await t.store.check();
  const seen = [t.docs.at(-1)?.cells[0].code];
  for (const x of ["third", "fourth"]) { t.p.edit(nb(x)); seen.push((await t.store.load()).cells[0].code); }
  ok(seen.join() === "second,third,fourth" && t.store.state === "readOnly" && !t.store.asking && !t.store.unsynced(), "#14003, read-only: the file is followed again: " + seen);
  t.store.close();
}
// a document made while a file couldn't be opened (the refusal's own cell deleted, or a cell typed just before the open
// failed) is never written over the file unasked: it is drafted, the next open shows it, and the page is asked
for (const bad of ["invalid", "missing", "read error"]) for (const answer of ["Reload", "Overwrite"]) for (const undone of [false, true]) {
  const kv = memKv(), t = await openWithDrafts(kv, "t1", nb("first"), { writes: true }), say = `${bad}, ${answer}${undone ? ", the refusal's own save after it" : ""}`;
  if (bad === "invalid") t.p.edit("{bad"); else if (bad === "missing") t.p.missing = true; else t.p.fail.read = [new Error("x")];
  const ph = await t.store.load();
  t.store.markEdited();
  const saved = await t.store.save(docOf("typed")).then((r) => r, (e) => (e.refused ? "refused" : e.code));
  await t.c.settle();
  const draft = (await kv.get(t.drafts.key))?.doc.cells[0].code;
  if (undone) { t.store.markEdited(); await t.store.save(structuredClone(ph)).catch(() => {}); ok(t.store.heldEdits(), `made on a refusal (${say}): a reconnect never reads over it`); }
  t.p.missing = false; if (bad === "invalid") t.p.edit(nb("first"));
  const shown = await t.store.load(); await t.c.advance(MIN_GAP * 2);
  const wrote = t.p.count("write");
  ok(saved === "refused" && draft === "typed" && shown.cells[0].code === "typed" && t.store.state === "diskChanged" && !wrote && t.store.unsynced(), `made on a refusal (${say}): refused, drafted, shown, asked, not written: ` + JSON.stringify({ saved, draft, shown: shown.cells[0].code, state: t.store.state, wrote }));
  if (answer === "Reload") ok(t.store.reload()?.cells[0].code === "first" && t.store.state === "clean" && !t.store.unsynced(), `made on a refusal (${say}): the file, nothing unsaved`);
  else { const p = t.store.overwrite(docOf("typed")); await t.c.advance(MIN_GAP); ok(await p === "saved" && t.p.text.includes("typed") && !t.store.unsynced(), `made on a refusal (${say}): written when chosen`); }
  t.store.markEdited(); const next = t.store.save(docOf("later")); await t.c.advance(MIN_GAP);
  ok(await next === "saved" && t.p.text.includes("later"), `made on a refusal (${say}): later edits save again`);
  t.store.close();
}
// the file gone and back unchanged, seen by a check: shown again, or, with an edit made meanwhile, left for the next open
for (const edited of [false, true]) {
  const t = await open(nb("first"), { writes: true });
  t.p.missing = true; await t.store.load();
  if (edited) { t.store.markEdited(); await t.store.save(docOf("typed")).catch(() => {}); }
  t.p.missing = false; await t.store.check(); await t.c.advance(MIN_GAP * 2);
  ok(!t.p.count("write") && (edited ? t.store.state === "missing" && !t.docs.length && (await t.store.load()).cells[0].code === "typed" && t.store.state === "diskChanged"
    : t.store.state === "clean" && t.docs.at(-1)?.cells[0].code === "first"), `the file back under its refusal${edited ? ", edited" : ""}: ${t.store.state}, ${t.p.count("write")} writes`);
  t.store.close();
}

// ... an unedited copy of the refusal counts for nothing but the edits undone on it, so a late one never hides the edits
// of the notebook shown since: they are written
for (const how of ["save", "noteQueued"]) {
  const t = await open(nb("first"), { writes: true });
  t.p.missing = true; const ph = await t.store.load();
  t.p.missing = false; t.p.edit(nb("second")); await t.store.check();
  const shown = t.docs.at(-1)?.cells[0].code;
  t.store.markEdited();
  if (how === "save") await t.store.save(ph).catch(() => {}); else t.store.noteQueued(ph);
  const before = t.store.unsynced(), saved = t.store.save(docOf("mine")).catch((e) => e.message);
  await t.c.advance(MIN_GAP); const answer = await saved;
  ok(shown === "second" && before && answer === "saved" && t.p.writes.length === 1 && t.p.text.includes("mine") && !t.store.unsynced(),
    `#14003: a late refusal (${how}) after the file was shown again: the next edit is written: ` + JSON.stringify({ shown, before, answer, writes: t.p.writes.length }));
  t.store.close();
}
// ... nor does it, or an edited one, take the place of a real edit refused here, nor an unedited one that of an edit kept
// from an earlier failed open: a reconnect still finds it held
for (const how of ["save", "noteQueued"]) for (const first of ["mine", "mine, refusal renamed", "refusal renamed"]) {
  const t = await open(nb("first"), { writes: true }), stamp = t.store.stamp(); // (of the last visit's document)
  t.p.edit("{bad"); let ph = await t.store.load();
  t.store.markEdited();
  const keep = (doc) => (how === "save" ? t.store.save(doc).catch(() => {}) : t.store.noteQueued(doc));
  if (first.startsWith("mine")) await t.store.save(docOf("mine"), how === "save" ? { stamp } : null).catch(() => {});
  if (first.endsWith("renamed")) { await keep({ ...ph, name: "Renamed" }); ph = await t.store.load(); }
  await keep(structuredClone(ph));
  t.p.edit(nb("second")); t.s.emit("reconnected"); await t.c.settle();
  const kept = first.startsWith("mine") ? t.store.refusedDoc?.cells[0].code === "mine" : t.store.refusedDoc?.name === "Renamed";
  const code = await t.store.clearOrigin().then(() => "ok", (e) => e.code);
  ok(t.store.heldEdits() && kept && code === "UNSYNCED", `#14003: ${first}, then the unedited refusal (${how}): the edit is still held: ` + JSON.stringify({ held: t.store.heldEdits(), kept, code }));
  t.store.close();
}
// ... but one typed in the refusal's place and undone lets a reconnect read the file (#7736), while sign-out still asks
{
  const t = await open("{bad", { writes: true }), ph = t.doc;
  t.store.markEdited(); await t.store.save(docOf("mine")).catch(() => {}); const typed = t.store.heldEdits();
  t.store.markEdited(); await t.store.save(structuredClone(ph)).catch(() => {}); const undone = t.store.heldEdits(), unsynced = t.store.unsynced();
  t.store.markEdited(); await t.store.save({ ...ph, name: "Renamed" }).catch(() => {});
  ok(typed && !undone && unsynced && t.store.heldEdits() && t.store.refusedDoc?.name === "Renamed", "#14003: a document typed in the refusal's place, then undone, isn't held; the next edit is: " + JSON.stringify({ typed, undone, unsynced, held: t.store.heldEdits() }));
  t.store.close();
}
// ... an earlier failed open's, saved late, undoes no edit of the one shown now
{
  const t = await open(nb("first"), { writes: true });
  t.p.edit("{bad"); const ph = await t.store.load();
  t.p.missing = true; const now = await t.store.load();
  t.store.markEdited(); await t.store.save({ ...now, name: "Renamed" }).catch(() => {});
  await t.store.save(ph).catch(() => {});
  ok(t.store.refusedDoc?.name === "Renamed" && t.store.unsynced(), "#14003: the first failure's refusal, saved late, keeps an edit of the second's");
  t.store.close();
}
// ... nor does an edit of the second's, undone again, drop one kept from the first
{
  const t = await open(nb("first"), { writes: true });
  t.p.edit("{bad"); const ph = await t.store.load();
  t.store.markEdited(); await t.store.save({ ...ph, name: "Renamed" }).catch(() => {});
  const again = await t.store.load();
  t.store.markEdited(); await t.store.save({ ...again, name: "Other" }).catch(() => {});
  const newest = t.store.refusedDoc?.name;
  t.store.markEdited(); await t.store.save(again).catch(() => {});
  ok(newest === "Other" && t.store.refusedDoc?.name === "Renamed" && t.store.heldEdits() && t.store.unsynced(), "#14003: an edit of the second refusal, undone, leaves the first's held: " + JSON.stringify({ newest, then: t.store.refusedDoc?.name }));
  t.store.close();
}
// ... and an edit kept while a reconnect's read was out leaves nothing once undone, whatever the new refusal says
{
  const t = await open("{bad", { writes: true }), ph = t.doc, typed = { ...ph, name: "Renamed" };
  t.p.missing = true; t.store.discardUnsaved();
  t.store.loadGuard = () => typed;
  const p = t.store.load(); t.store.markEdited(); const shown = await p, held = t.store.heldEdits() && t.store.unsynced();
  t.store.markEdited(); await t.store.save(ph).catch(() => {});
  ok(shown.name === "Renamed" && held && !t.store.heldEdits() && !t.store.unsynced(), "#14003: an edit kept during the read, undone, leaves nothing unsaved: " + JSON.stringify({ shown: shown.name, held, then: t.store.unsynced() }));
  t.store.close();
}
// ... it settles only the edits it was taken after: one made since, its own snapshot still to come, stays unsaved
for (const write of [true, false]) {
  const t = await open(nb("first"), { write, writes: write });
  t.p.edit("{bad"); const ph = await t.store.load();
  t.store.markEdited(); const stamp = t.store.stamp(); t.store.noteQueued(ph, stamp);
  const undone = !t.store.unsynced();
  t.store.markEdited(); await t.store.save(ph, { stamp }).catch(() => {});
  const code = await t.store.clearOrigin().then(() => "ok", (e) => e.code), unsynced = t.store.unsynced();
  await t.store.save(structuredClone(ph), { stamp: t.store.stamp() }).catch(() => {});
  ok(undone && unsynced && code === "UNSYNCED" && !t.store.unsynced(), `#14003, writes ${write ? "on" : "off"}: an edit made after the refusal's snapshot stays unsaved until its own: ` + JSON.stringify({ undone, unsynced, code, then: t.store.unsynced() }));
  t.store.close();
}
// ... nor does an older snapshot of it, saved again late, undo an edit made since: a document typed in its place, or a cell
// added to it, whether or not the snapshot came with a stamp
for (const write of [true, false]) for (const how of ["stamped", "unstamped"]) {
  const t = await open(nb("first"), { write, writes: write });
  t.p.edit("{bad"); const ph = await t.store.load(), old = structuredClone(ph), stamp = t.store.stamp();
  if (how === "stamped") t.store.noteQueued(old, stamp); else await t.store.save(old).catch(() => {});
  t.store.markEdited();
  await t.store.save(how === "stamped" ? docOf("mine") : { ...ph, cells: [...ph.cells, ...docOf("mine").cells] }, { stamp: t.store.stamp() }).catch(() => {});
  if (how === "stamped") await t.store.save(old, { stamp }).catch(() => {}); else t.store.noteQueued(old);
  const held = t.store.heldEdits(), kept = t.store.refusedDoc?.cells.at(-1).code;
  t.p.edit(nb("second")); t.s.emit("reconnected"); await t.c.settle();
  const code = await t.store.clearOrigin().then(() => "ok", (e) => e.code);
  ok(held && kept === "mine" && t.store.heldEdits() && t.store.unsynced() && code === "UNSYNCED", `#14003, writes ${write ? "on" : "off"}: an older snapshot of the refusal (${how}) saved again leaves a newer edit held: ` + JSON.stringify({ held, kept, code }));
  t.store.close();
}
// ... unedited is the very text shown, not one another file's refusal could have
{
  const t = await open(nb("first"), { writes: true, size: 51 * 2 ** 20 }), ph = t.doc;
  const edited = structuredClone(ph); edited.cells[0].code = edited.cells[0].code.replace("51 MB", "52 MB");
  t.store.markEdited(); await t.store.save(edited).catch(() => {});
  const code = await t.store.clearOrigin().then(() => "ok", (e) => e.code);
  ok(/51 MB/.test(ph.cells[0].code) && t.store.refusedDoc?.cells[0].code.includes("52 MB") && code === "UNSYNCED", "#14003: the size changed in the refusal's text is an edit, kept: " + code);
  t.store.close();
}
// ... with writes off, a setting changed on it is held too, so a reconnect says so and never reads over it; undone, not
for (const how of ["save", "noteQueued"]) {
  const t = await open("{bad", { write: false, writes: false }), ph = t.doc;
  const keep = (doc) => (how === "save" ? t.store.save(doc).catch(() => {}) : t.store.noteQueued(doc));
  await keep({ ...ph, autorun: "always" });
  t.p.edit(nb("second")); t.s.emit("reconnected"); await t.c.settle();
  const held = t.store.heldEdits(), kept = (t.store.queuedDoc ?? t.store.refusedDoc)?.autorun;
  await keep(structuredClone(ph));
  ok(held && kept === "always" && !t.store.heldEdits() && !t.store.unsynced(), `#14003, writes off: a setting changed on the refusal (${how}) is held until undone: ` + JSON.stringify({ held, kept, then: t.store.heldEdits() }));
  t.store.close();
}
// ... with writes off, one asked for again after the file opened is never what a later open shows
{
  const t = await open(nb("first"), { write: false, writes: false });
  t.p.edit("{bad"); const ph = await t.store.load(); await t.store.save(ph).catch(() => {});
  t.p.edit(nb("second")); await t.store.load();
  t.store.noteQueued(ph); await t.store.save(ph).catch(() => {});
  t.p.edit(nb("third")); const later = await t.store.load();
  ok(later.cells[0].code === "third" && !t.store.heldEdits() && !t.store.unsynced(), "#14003, writes off: a late refusal never comes back: " + later.cells[0].code);
  t.store.close();
}
// ... and a question asked only because of an edit undone since ends with it: the file is followed, at the next open or check
for (const held of [false, true]) for (const next of ["load", "check"]) {
  const t = await open(nb("first"), { writes: true });
  t.p.missing = true; const ph = await t.store.load();
  t.store.markEdited(); await t.store.save({ ...ph, name: "Renamed" }).catch(() => {});
  t.p.missing = false; t.p.edit(nb("second")); await t.store.check();
  const asked = t.store.asking; if (held) t.store.hold();
  t.store.markEdited(); await t.store.save(ph).catch(() => {});
  const see = async () => { if (next === "load") return (await t.store.load()).cells[0].code; await t.c.advance(CHECK_VISIBLE_MS); return t.docs.at(-1)?.cells[0].code; };
  const seen = [await see()]; t.p.edit(nb("third")); seen.push(await see());
  ok(asked === "diskChanged" && seen.join() === "second,third" && t.store.state === "clean" && !t.store.asking && !t.store.unsynced(), `#14003: an edit undone after the question (${held ? "held, " : ""}${next}): ` + JSON.stringify({ asked, seen, state: t.store.state }));
  t.store.close();
}

// ... whatever happens meanwhile: a lapse, a save queued or still to come, a write pending when the read failed
for (const how of ["lapse", "lapse in a check", "queued", "queued, then saved late", "queued, then refused", "typed while the read is out"]) {
  const t = await openWithDrafts(memKv(), "t1", nb("first"), { writes: true }), st = t.store;
  const d = docOf("typed"), stamp = st.stamp();
  if (how === "typed while the read is out") {
    const g = gated(), r = t.p.files.read; let hold = true;
    t.p.files.read = async (...a) => { if (hold) { hold = false; await g.gate; throw new Error("offline"); } return r(...a); };
    const l = st.load(); await t.c.settle(); t.p.files.writeIfUnchanged = ((w) => async (...a) => { await t.c.settle(); return w(...a); })(t.p.files.writeIfUnchanged);
    st.lastWrite = t.c.now; // (inside the write gap, so the save is still pending when the read fails)
    st.markEdited(); st.save(d, { stamp }).catch(() => {}); g.release(); await l;
  } else {
    if (how.startsWith("lapse")) t.p.missing = true; else t.p.edit("{bad");
    await st.load();
    if (!how.startsWith("queued")) st.markEdited();
    if (how.startsWith("queued")) st.noteQueued(d, stamp); else await st.save(d, { stamp }).catch(() => {});
    if (how === "queued, then refused") await st.save(d, { stamp }).catch(() => {});
    if (how === "lapse") t.s.emit("authLapse");
    if (how === "lapse in a check") { t.p.fail.versions = [Object.assign(new Error("lapsed"), { code: "AUTH_LAPSED" })]; await st.check(); }
    t.p.missing = false; if (how.startsWith("queued")) t.p.edit(nb("new on disk"));
    if (how.startsWith("lapse")) { t.s.emit("reconnected"); ok(st.state === "missing" && /isn't in the project/.test(st.problem), `made on a refusal (${how}): reconnected, the refusal stands until the file opens: ${st.state}`); await t.c.settle(); }
  }
  await t.c.advance(60_000);
  const quiet = t.p.count("write"), shown = (await st.load()).cells[0].code, state = st.state;
  if (how === "queued, then saved late") await st.save(d, { stamp }).catch(() => {});
  await t.c.advance(MIN_GAP * 2);
  const unasked = t.p.count("write");
  const p = st.overwrite(docOf("typed")); await t.c.advance(MIN_GAP); const over = await p;
  st.markEdited(); const next = st.save(docOf("later")); await t.c.advance(MIN_GAP);
  ok(!quiet && !unasked && shown === "typed" && state === "diskChanged" && over === "saved" && await next === "saved" && t.p.text.includes("later") && !st.unsynced(),
    `made on a refusal (${how}): shown, asked, never written unasked, and saving goes on: ` + JSON.stringify({ quiet, unasked, shown, state, over, unsynced: st.unsynced() }));
  st.close();
}
// the file gone and back changed under its refusal (moved too: the page is asked), then edits save again
for (const moved of [false, true]) {
  const t = await openWithDrafts(memKv(), "t1", nb("first"), { writes: true }), st = t.store;
  t.p.missing = true; await st.load();
  if (moved) { t.s.rev = "r2"; t.s.emit("placementChanged"); await t.c.settle(); }
  t.p.missing = false; t.p.edit(nb("second")); await st.check();
  const asked = st.state, doc = moved ? st.reload() : t.docs.at(-1);
  st.markEdited(); const p = st.save(docOf("mine")); p.catch(() => {}); await t.c.advance(MIN_GAP);
  ok(asked === (moved ? "diskChanged" : "clean") && doc?.cells[0].code === "second" && t.p.text.includes("mine") && !st.unsynced(), `the file back changed under its refusal${moved ? ", moved" : ""}: ${asked}, and edits save again`);
  st.close();
}
// access lost while the refusal is shown: the edit is shown and asked about, Overwrite refused until access is back
{
  const kv = memKv(), t = await openWithDrafts(kv, "t1", nb("first"), { writes: true }), st = t.store;
  t.p.edit("{bad"); await st.load();
  st.markEdited(); await st.save(docOf("typed")).catch(() => {}); await t.c.settle();
  t.s.caps.write = false; t.p.edit(nb("mended"));
  const shown = (await st.load()).cells[0].code;
  const locked = await st.overwrite(docOf("typed")).then(() => "written", () => "refused"), draft = (await kv.get(t.drafts.key))?.doc.cells[0].code;
  t.s.caps.write = true; await t.c.advance(60_000);
  const unasked = t.p.count("write"), p = st.overwrite(docOf("typed")); await t.c.advance(MIN_GAP);
  ok(shown === "typed" && locked === "refused" && draft === "typed" && !unasked && await p === "saved" && t.p.text.includes("typed") && !st.unsynced(), `access lost under a refusal: ${shown}, ${locked}, ${unasked} writes unasked`);
  st.close();
}
// a reopen while an edit is still going out: the edit stays shown, whether the read, or the write, is the slow one
{
  const t = await openWithDrafts(memKv(), "t1", nb("first"), { writes: true }), st = t.store, g = gated(), r = t.p.files.read;
  t.p.files.read = async (...a) => { await g.gate; return r(...a); };
  const l = st.load(); await t.c.settle();
  st.lastWrite = t.c.now; st.markEdited(); const p = st.save(docOf("typed")); await t.c.settle();
  g.release(); const shown = (await l).cells[0].code; await t.c.advance(MIN_GAP);
  ok(shown === "typed" && await p === "saved" && t.p.text.includes("typed") && !st.unsynced(), `typed while a reopen's read is out: ${shown} stays shown, and is saved`);
  st.close();
}
{
  const t = await openWithDrafts(memKv(), "t1", nb("first"), { writes: true }), st = t.store, g = gated(), w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (...a) => { await g.gate; return w(...a); };
  st.markEdited(); st.save(docOf("typed")).catch(() => {}); await t.c.settle();
  // (the load that found the file gone began before the edit)
  t.p.missing = true; st.refuse("lab1", "this file isn't in the project (deleted or renamed?)", "missing"); t.p.missing = false;
  const shown = (await st.load()).cells[0].code, state = st.state;
  g.release(); await t.c.advance(MIN_GAP);
  ok(shown === "typed" && state === "diskChanged", `a write on the wire when the open failed: ${shown}, ${state}`);
  st.close();
}
// a write waiting when the open fails, access lost, a change outside, access back: asked, never written over it
{
  const t = await openWithDrafts(memKv(), "t1", nb("first"), { writes: true }), st = t.store, g = gated(), r = t.p.files.read;
  t.p.files.read = async () => { await g.gate; throw new Error("offline"); };
  const l = st.load(); await t.c.settle();
  st.lastWrite = t.c.now; st.markEdited(); st.save(docOf("typed")).catch(() => {}); g.release(); await l;
  t.p.files.read = r; t.s.caps.write = false; await st.check(); t.p.edit(nb("outside"));
  const shown = (await st.load()).cells[0].code; await st.check();
  t.s.caps.write = true; await t.c.advance(60_000);
  const again = (await st.load()).cells[0].code;
  ok(shown === "typed" && again === "typed" && st.asking && t.p.text === nb("outside"), `a write waiting, access lost and back: ${shown}, ${again}, ${st.state}, the outside change kept`);
  st.close();
}
// ... and in random orders (seeded): what is made while the refusal is shown is written only by Overwrite, the newest edit is always in the file or
// shown by the next open, and the store never sticks
{
  const bad = [];
  for (let seed = 1; seed <= 400; seed++) {
    let z = seed * 0x9e3779b9;
    const rnd = (n) => { z = Math.imul(z ^ (z >>> 15), z | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); return ((z ^ (z >>> 14)) >>> 0) % n; };
    const t = await openWithDrafts(memKv(), "t1", nb("first"), { writes: true }), st = t.store, log = [];
    let latest = null, n = 0, away = false, wrote = false, chosen = false;
    const made = new Set(), typed = () => { latest = "e" + ++n; chosen = false; if (st.placeholderShown) made.add(latest); };
    const w0 = t.p.files.writeIfUnchanged, r0 = t.p.files.read, held = [], wait = async (k) => { const h = held.find((x) => x[0] === k); if (h) await h[1].gate; };
    const w = async (...a) => { await wait("write"); const r = await w0(...a); await wait("write"); return r; };
    t.p.files.read = async (...a) => { await wait("read"); return r0(...a); };
    // (an edit that reached the file is safe, whatever is written there from outside after it)
    t.p.files.writeIfUnchanged = async (...a) => { const x = JSON.parse(new TextDecoder().decode(a[1])).cells[0].source; wrote ||= made.has([x].flat().join("")) && !chosen; const r = await w(...a); if (latest && new TextDecoder().decode(a[1]).includes(`"${latest}"`)) latest = null; return r; };
    const answer = async () => {
      if (!st.asking) return;
      if (rnd(2)) { if (st.reload()) latest = null; } else { const o = st.newestOwn(); if (o) { chosen = true; const p = st.overwrite(structuredClone(o)).catch(() => {}); await t.c.advance(MIN_GAP); void p; } }
    };
    const acts = {
      type: async () => { typed(); st.markEdited(); st.save(docOf(latest), { stamp: st.stamp() }).catch(() => {}); await t.c.settle(); },
      queue: async () => { typed(); const d = docOf(latest), stamp = st.stamp(); st.markEdited(); st.noteQueued(d, stamp); if (rnd(2)) st.save(d, { stamp }).catch(() => {}); },
      undo: async () => { if (st.placeholderShown) { st.markEdited(); await st.save(JSON.parse(st.placeholderText)).catch(() => {}); } },
      gone: async () => { t.p.missing = true; }, back: async () => { t.p.missing = false; },
      damage: async () => { t.p.edit("{bad"); }, outside: async () => { t.p.edit(nb("o" + ++n)); },
      fail: async () => { t.p.fail.read = [new Error("offline")]; }, load: async () => { const p = st.load(); await t.c.settle(); if (!held.length) await p; else p.catch(() => {}); },
      lapse: async () => { if (!away) { away = true; t.s.emit("authLapse"); } }, reconnect: async () => { if (away) { away = false; t.s.emit("reconnected"); await t.c.settle(); } },
      archived: async () => { t.p.fail.write = [{ err: Object.assign(new Error("archived"), { code: "ARCHIVED" }) }]; },
      access: async () => { t.s.caps.write = !t.s.caps.write; },
      hold: async () => { held.push([rnd(2) ? "write" : "read", gated()]); }, release: async () => { for (const [, g] of held.splice(0)) g.release(); await t.c.settle(); },
      move: async () => { t.s.rev = "r" + ++n; t.s.emit("placementChanged"); await t.c.settle(); }, cancel: async () => { if (st.asking) st.hold(); },
      check: async () => { const p = st.check(); await t.c.settle(); if (!held.length) await p; }, wait: async () => { await t.c.advance(11_000); }, answer,
    };
    const names = Object.keys(acts);
    try {
      for (let i = 0; i < 14; i++) { const a = names[rnd(names.length)]; log.push(a); await acts[a](); }
      t.s.caps.write = true; await acts.release();
      // (a reconnect at the end always: an archived project's saves resume only then)
      t.p.missing = false; t.p.fail.read = []; t.p.fail.write = []; if (t.p.text === "{bad") t.p.edit(nb("mended"));
      await t.c.settle(); away = true; await acts.reconnect();
      await t.c.advance(40_000);
      const shown = (await st.load()).cells[0].code;
      const kept = latest === null || shown === latest || t.p.text.includes(`"${latest}"`);
      if (st.asking) { const p = st.overwrite(docOf("answer")).catch(() => {}); await t.c.advance(MIN_GAP * 2); void p; }
      st.markEdited(); st.save(docOf("final")).catch(() => {}); await t.c.advance(40_000);
      if (wrote || !kept || !t.p.text.includes("final") || st.unsynced()) bad.push({ seed, wrote, kept, latest, shown, state: st.state, unsynced: st.unsynced(), log: log.join(" ") });
    } catch (e) { bad.push({ seed, error: String(e?.stack ?? e).slice(0, 200), log: log.join(" ") }); }
    st.close();
  }
  ok(!bad.length, `random orders around a failed open: ${bad.length} of 400 failed, first ${JSON.stringify(bad.slice(0, 3))}`);
}

// ---- the page's side of a reopen, as web/notebook/notebook.js attach() does it with this file still shown: the text shown stays
// editable while the read is out, what is typed is saved 500 ms after the last change (`flush` here), and what the load
// gives then replaces the editor's text
const editorOf = (st, doc) => {
  let unsent = false;
  const e = { get text() { return e.doc.cells.map((c) => c.code).join("|"); }, doc,
    type: (d) => { e.doc = structuredClone(d); unsent = true; st.markTyping(true); },
    flush: () => { if (!unsent) return; unsent = false; st.markEdited(); st.markTyping(false); st.save(structuredClone(e.doc), { stamp: st.stamp() }).catch(() => {}); },
    attach: async () => { e.flush(); const d = await st.load(); e.flush(); e.doc = d; } };
  st.onHandOver?.(e.flush);
  // (applyRemote merges: a cell of the file's the editor doesn't have is added)
  st.subscribe((d) => { const ids = new Set(d.cells.map((c) => c.id)); e.doc = { ...d, cells: [...(unsent || st.unsynced() ? e.doc.cells.filter((c) => !ids.has(c.id)) : []), ...d.cells] }; });
  return e;
};
const cellDoc = (code) => ({ name: "lab1", mode: "python", cells: [{ id: "t1", type: "code", code }] });
// (holds the next call of a verb; its answer is the disk as it was when it was made)
const holdNext = (p, verb) => { const g = gated(), f = p.files[verb]; p.files[verb] = async (...a) => { p.files[verb] = f; const x = f(...a).then((v) => ({ v }), (e) => ({ e })); await g.gate; const { v, e } = await x; if (e) throw e; return v; }; return g; };
const sourcesOf = (text) => JSON.parse(text).cells.map((c) => [c.source].flat().join(""));
const overwriteAs = async (t, e) => { const p = t.store.overwrite(structuredClone(e.doc)).then((r) => r, (x) => x.code ?? x.message); await t.c.advance(MIN_GAP); return p; };
// typed over the note while a check's read is out, then checked again: the last visit's text is never put into it
{
  const t = await openWithDrafts(memKv(), "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc);
  t.p.missing = true; await e.attach();
  t.p.missing = false; t.p.edit(nb("outside"));
  const g = holdNext(t.p, "read"), c = t.store.check(); await t.c.settle();
  e.type(cellDoc("typed")); e.flush(); g.release(); await c; await t.store.check();
  const text = e.text, asked = t.store.state, over = await overwriteAs(t, e);
  ok(text === "typed" && asked === "diskChanged" && over === "saved" && sourcesOf(t.p.text).join() === "typed" && !t.store.unsynced(), "typed under a refusal while a check reads: only what was typed is shown and written: " + JSON.stringify({ text, asked, over, file: sourcesOf(t.p.text) }));
  t.store.close();
}
// typed, and typed again, while a reopen's read is out, none or one of them saved yet: the newest is shown, drafted, and
// asked about; nothing is written unasked, and Overwrite writes the newest
for (const saved of [false, true]) for (const verb of ["versions", "read"]) {
  const kv = memKv(), t = await openWithDrafts(kv, "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc);
  t.p.missing = true; await e.attach();
  if (saved) { e.type(cellDoc("typed")); e.flush(); }
  t.p.missing = false; t.p.edit(nb("outside"));
  const g = holdNext(t.p, verb), a = e.attach(); await t.c.settle();
  e.type(cellDoc("newest")); g.release(); await a; await t.c.advance(MIN_GAP * 2);
  const text = e.text, draft = (await kv.get(t.drafts.key))?.doc.cells[0].code, asked = t.store.state, quiet = t.p.text === nb("outside"), over = await overwriteAs(t, e);
  ok(text === "newest" && draft === "newest" && asked === "diskChanged" && quiet && over === "saved" && sourcesOf(t.p.text).join() === "newest" && !t.store.unsynced(),
    `typed inside the autosave's delay while a reopen's ${verb} is out${saved ? ", over a kept edit" : ""}: ` + JSON.stringify({ text, draft, asked, quiet, over, file: sourcesOf(t.p.text) }));
  t.store.close();
}
// typed while a reopen of a readable file reads: stays shown whether its save landed, was refused, or is still to come
for (const how of ["landed", "refused", "not saved yet"]) {
  const kv = memKv(), t = await openWithDrafts(kv, "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc);
  const g = holdNext(t.p, "read"), a = e.attach(); await t.c.settle();
  if (how === "refused") t.s.caps.write = false;
  e.type(cellDoc("typed")); if (how !== "not saved yet") e.flush();
  await t.c.settle(); const landed = t.p.text.includes("typed");
  g.release(); await a;
  const text = e.text, draft = (await kv.get(t.drafts.key))?.doc.cells[0].code; await t.c.advance(MIN_GAP * 2);
  // (access back: the next change is saved, as ever)
  if (how === "refused") { t.s.caps.write = true; e.type(e.doc); e.flush(); }
  await t.c.advance(60_000);
  ok(landed === (how === "landed") && text === "typed" && e.text === "typed" && (how !== "refused" || draft === "typed") && sourcesOf(t.p.text).join() === "typed" && t.store.state === "clean" && !t.store.unsynced(),
    `typed while a readable file reopens, its save ${how}: ` + JSON.stringify({ landed, text, draft, file: sourcesOf(t.p.text), then: t.store.state }));
  t.store.close();
}
// ... and the same with a question already open, the reopen checking the file again
{
  const t = await openWithDrafts(memKv(), "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc);
  e.type(cellDoc("typed")); t.p.edit(nb("outside")); await t.store.check(); e.flush();
  const asked = t.store.state, g = holdNext(t.p, "versions"), a = e.attach(); await t.c.settle();
  e.type(cellDoc("newest")); g.release(); await a;
  const text = e.text, over = await overwriteAs(t, e);
  ok(asked === "diskChanged" && text === "newest" && over === "saved" && sourcesOf(t.p.text).join() === "newest" && !t.store.unsynced(), "typed while a reopen checks a question again: " + JSON.stringify({ asked, text, over, file: sourcesOf(t.p.text) }));
  t.store.close();
}
// a check's read answered in the same instant as the open that failed: the page shows the note, so what is typed on it is kept
// and asked about, never written over the file as an ordinary edit
{
  const t = await openWithDrafts(memKv(), "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc);
  t.p.edit(nb("outside"));
  const checks = holdNext(t.p, "read"), c = t.store.check(); await t.c.settle();
  t.p.fail.read = [new Error("offline")];
  const opens = holdNext(t.p, "read"), a = e.attach(); await t.c.settle();
  opens.release(); checks.release(); await Promise.all([a, c]);
  const note = /Can't open/.test(e.text); e.type(cellDoc("typed")); e.flush(); await t.c.advance(MIN_GAP * 2);
  const quiet = t.p.text === nb("outside"); await e.attach();
  ok(note && quiet && e.text === "typed" && t.store.state === "diskChanged", "typed on the note after a check answered with the failed open: asked, not written: " + JSON.stringify({ note, quiet, text: e.text, state: t.store.state, file: sourcesOf(t.p.text) }));
  t.store.close();
}
// typed on the notebook just before its reopen failed, no drafts: the note saved as it is later undoes nothing of that edit
{
  const t = await open(nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc);
  t.p.edit("{bad");
  const g = holdNext(t.p, "read"), a = e.attach(); await t.c.settle();
  e.type(cellDoc("typed")); g.release(); await a;
  const note = /Can't open/.test(e.text); await t.store.save(structuredClone(e.doc), { stamp: t.store.stamp() }).catch(() => {});
  const held = t.store.heldEdits(); t.p.edit(nb("outside")); await e.attach();
  ok(note && held && e.text === "typed" && t.store.state === "diskChanged", "typed just before a reopen failed, the note then saved as it is: the edit is still held: " + JSON.stringify({ note, held, text: e.text, state: t.store.state }));
  t.store.close();
}
// the note's own text replaced, no cell added: a document like any other, its cell the same one (one id) in the editor,
// the draft and the file
for (const answer of ["Overwrite", "Reload"]) for (const beside of [false, true]) {
  const kv = memKv(), t = await openWithDrafts(kv, "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc);
  t.p.missing = true; await e.attach();
  const note = e.doc.cells[0].id;
  e.type({ ...e.doc, cells: [{ ...e.doc.cells[0], code: "typed" }, ...(beside ? [{ id: "n1", type: "code", code: "more" }] : [])] }); e.flush(); await t.c.settle();
  const draft = JSON.stringify((await kv.get(t.drafts.key))?.doc ?? null), want = beside ? "typed|more" : "typed";
  t.p.missing = false; await e.attach(); await t.c.advance(MIN_GAP * 2);
  const text = e.text, asked = t.store.state, wrote = t.p.count("write");
  if (answer === "Reload") { const d = t.store.reload(); ok(d?.cells[0].code === "x = 1" && !t.store.unsynced(), `the note's text replaced${beside ? ", a cell beside it" : ""}: Reload shows the file, nothing unsaved`); } else await overwriteAs(t, e);
  ok(draft.includes("typed") && draft.includes(note) && e.doc.cells[0].id === note && text === want && asked === "diskChanged" && !wrote && (answer === "Reload" || (sourcesOf(t.p.text).join("|") === want && JSON.parse(t.p.text).cells[0].id === note && !t.store.unsynced())),
    `the note's text replaced${beside ? ", a cell beside it" : ""} (${answer}): drafted, shown and asked: ` + JSON.stringify({ draft: draft.length, text, asked, wrote, file: sourcesOf(t.p.text) }));
  t.store.close();
}
// ... and that cell is the person's from then on: emptied, or with the note's words in it, it is saved like any other, and an
// edit from outside is followed. The note itself, asked to be saved late, is still never written, and the next note's cell is
// another one
for (const how of ["check", "reopen"]) for (const outside of [false, true]) {
  const t = await openWithDrafts(memKv(), "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store);
  t.p.missing = true; await e.attach();
  const note = structuredClone(e.doc), id = note.cells[0].id, put = async (code) => { e.type({ ...e.doc, cells: [{ ...e.doc.cells[0], code }] }); e.flush(); await t.c.advance(MIN_GAP * 2); };
  await put("typed"); t.p.missing = false; t.p.edit(nb("outside"));
  await (how === "check" ? t.store.check() : e.attach());
  const over = await overwriteAs(t, e), seen = [], see = () => { const c = JSON.parse(t.p.text).cells; seen.push(c.length === 1 && e.doc.cells.length === 1 && c[0].id === id && e.doc.cells[0].id === id && [c[0].source].flat().join("") === e.text && !t.store.unsynced() ? e.text : { file: c, editor: e.doc.cells }); };
  see();
  if (outside) { const f = JSON.parse(t.p.text); f.cells[0].source = "next"; t.p.edit(JSON.stringify(f)); await t.store.check(); await t.c.advance(MIN_GAP * 2); see(); }
  await put(""); see(); await put("Can't open it"); see();
  const late = await t.store.save(note).catch((x) => x.message), copy = await t.store.saveAsCopy(note).catch((x) => x.message); await t.c.advance(MIN_GAP * 2); see();
  ok(over === "saved" && JSON.stringify(seen) === JSON.stringify(["typed", ...(outside ? ["next"] : []), "", "Can't open it", "Can't open it"]) && late !== "saved" && !/my copy/.test(copy), `the note's cell after Overwrite (asked by a ${how}${outside ? ", then edited outside" : ""}): one cell, one id, every edit saved: ` + JSON.stringify({ over, seen, late, copy }));
  t.p.missing = true; await e.attach();
  ok(/Can't open/.test(e.text) && e.doc.cells[0].id !== id, `the next note after it (${how}${outside ? ", edited outside" : ""}) has a cell of its own`);
  t.store.close();
}
// ... changed only in part, or emptied, it is still the note: never written
for (const code of [(c) => c + " and mine", (c) => c.replace("Can't open", "Could open"), () => ""]) {
  const t = await openWithDrafts(memKv(), "t1", nb("x = 1"), { writes: true });
  t.p.missing = true; const ph = await t.store.load(), d = { ...ph, cells: [{ ...ph.cells[0], code: code(ph.cells[0].code) }] };
  t.store.markEdited(); const saved = await t.store.save(d).catch((e) => e.refused), over = await t.store.overwrite(d).catch((e) => e.refused);
  ok(saved === true && over === true && t.store.unsynced() && !t.p.count("write"), "the note changed in part is kept, never written: " + JSON.stringify(d.cells[0].code.slice(-20)));
  t.store.close();
}
// the file back unchanged under its refusal, whatever form its versions have (the fake session's read gives a string)
for (const texts of [false, true]) {
  const f = fakeSession({ projectId: "p", files: { "hw/lab1.ipynb": nb("x = 1") } }), c = clock();
  const read = texts ? f.files.read : async (p) => { const r = await f.files.read(p); return { ...r, version: (await f.files.versions([p]))[0] }; };
  const st = new CocalcProjectStore({ files: { ...f.files, read }, session: f.session, path: "hw/lab1.ipynb", env: c.env, writes: true }), e = editorOf(st, await st.load());
  const was = f.disk.get("hw/lab1.ipynb"); f.disk.delete("hw/lab1.ipynb"); await e.attach();
  const note = /Can't open/.test(e.text); f.touch("hw/lab1.ipynb", was.bytes);
  await st.check(); await st.check();
  ok(note && e.text === "x = 1" && st.state === "clean" && !st.unsynced(), `the file back with the same text (${texts ? "string" : "structured"} versions): shown again: ${st.state}`);
  // (and gone while the file itself is shown, an edit waiting: sent once it is back)
  f.disk.delete("hw/lab1.ipynb"); await st.check(); e.type(cellDoc("mine")); e.flush();
  const gone = st.state; f.touch("hw/lab1.ipynb", was.bytes); await st.check(); await c.advance(MIN_GAP);
  for (let i = 0; i < 50 && st.unsynced(); i++) await new Promise((r) => setTimeout(r, 2));
  ok(gone === "missing" && !st.unsynced() && sourcesOf(new TextDecoder().decode((await f.files.read("hw/lab1.ipynb")).bytes)).join() === "mine", `the file back with the same text (${texts ? "string" : "structured"} versions): the waiting edit is saved: ${st.state}`);
  st.close();
}
// a write still out when the file couldn't be opened, landed after a reopen asked: Reload never gives the text it replaced
for (const checked of [false, true]) {
  const t = await openWithDrafts(memKv(), "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc), w = t.p.files.writeIfUnchanged, g = gated();
  t.p.files.writeIfUnchanged = async (...a) => { await g.gate; return w(...a); };
  t.p.fail.versions = [new Error("offline")]; const a = e.attach(); e.type(cellDoc("typed")); e.flush(); await a; // (the save just before the failure)
  if (!t.store.inflight) { t.store.close(); ok(false, "no write out"); continue; }
  await e.attach(); const asked = t.store.state, text = e.text, later = holdNext(t.p, "versions");
  g.release(); await t.c.settle(); if (checked) { later.release(); await t.c.advance(10); await t.c.settle(); }
  const d = t.store.reload(), gave = d?.cells[0].code ?? null; if (d) e.doc = d;
  const at = { state: t.store.state, asking: t.store.asking }; later.release(); await t.c.advance(CHECK_VISIBLE_MS);
  ok(asked === "diskChanged" && text === "typed" && gave !== "x = 1" && e.text === "typed" && t.p.text.includes("typed") && t.store.state === "clean" && !t.store.asking && !t.store.unsynced(),
    `Reload after an outstanding write landed (${checked ? "checked since" : "its check still out"}): ` + JSON.stringify({ asked, text, gave, then: e.text, at }));
  t.store.close();
}
// a moved file changed and back under its refusal, asked about, then reopened: shown, the question over, and edits save
{
  const t = await openWithDrafts(memKv(), "t1", nb("x = 1"), { writes: true }), e = editorOf(t.store, t.doc);
  t.p.missing = true; await e.attach();
  t.s.rev = "r2"; t.s.emit("placementChanged"); await t.c.settle();
  t.p.missing = false; t.p.edit(nb("second")); await t.store.check();
  const asked = t.store.state; await e.attach();
  const text = e.text, asking = t.store.asking;
  e.type(cellDoc("mine")); e.flush(); await t.c.advance(CHECK_VISIBLE_MS * 2);
  ok(asked === "diskChanged" && text === "second" && !asking && sourcesOf(t.p.text).join() === "mine" && t.store.state === "clean" && !t.store.unsynced(), "a moved file reopened after its question: no question left behind, edits save: " + JSON.stringify({ asked, text, asking, state: t.store.state }));
  t.store.close();
}

// 1: edits made while a write is out, saved one after another as the notebook does: the newest reaches the file
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  const g = gated(), w = t.p.files.writeIfUnchanged;
  let first = true;
  t.p.files.writeIfUnchanged = async (...a) => { if (first) { first = false; await g.gate; } return w(...a); };
  t.store.markEdited();
  const p1 = t.store.save(docOf("one")); await t.c.settle();
  t.store.markEdited(); t.store.markEdited();         // (two more edits while the first write is out)
  g.release(); await p1;
  const p2 = t.store.save(docOf("two")); await t.c.advance(MIN_GAP); await p2;
  const p3 = t.store.save(docOf("three"));
  ok(t.store.unsynced(), "1: a document other than the one written is unsynced, though no edit was counted since");
  await t.c.advance(MIN_GAP); await p3; await t.c.settle();
  ok(/three/.test(t.p.text) && !t.store.unsynced() && (await kv.get(t.drafts.recoveryKey))?.doc.cells[0].code === "three", "1: the newest document is written, and is the recovery copy");
  t.store.close();
}
// 2: a new draft after a save keeps the unconfirmed recovery copy
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("saved")); await t.c.settle();
  t.store.markEdited(); t.store.save(docOf("next")); await t.c.settle();
  ok((await kv.get(t.drafts.recoveryKey))?.doc.cells[0].code === "saved" && (await kv.get(t.drafts.key))?.doc.cells[0].code === "next", "2: the recovery copy and the new draft are both kept");
  t.store.close();
}
// 3: a matching read started on the old placement, answered after a move to an older backup, confirms nothing
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.c.now += 25 * H;
  const g = gated(), r = t.p.files.read;
  let hold = true;
  t.p.files.read = async (path) => { const x = await r(path); if (hold) { hold = false; await g.gate; } return x; };
  t.p.touch();
  const chk = t.store.check(); await t.c.settle();
  t.s.rev = "r2"; t.s.emit("placementChanged"); t.p.edit(nb("older backup")); await t.c.settle();
  g.release(); await chk; await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "3: the recovery copy survives a delayed read from the old placement");
  ok(t.offers.at(-1)?.recovery.some((o) => o.entry.doc.cells[0].code === "mine"), "3: and it's offered");
  t.store.close();
}
// 4: confirmation by another tab while this tab keeps a new draft (and the save fails): the draft survives
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("a")); await t.c.settle();
  t.c.now += 25 * H;
  const other = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t2", now: () => t.c.now });
  const g = gated();
  kv.onKeys = async () => { kv.onKeys = null; await g.gate; };
  const conf = other.observedRead((await kv.get(t.drafts.recoveryKey)).savedSha, "r1"); await t.c.settle();
  t.p.fail.write = [{ err: Object.assign(new Error("full"), { code: "DISK_FULL" }) }];
  t.store.markEdited(); t.store.save(docOf("b")).catch(() => {}); await t.c.advance(MIN_GAP);
  g.release(); await conf; await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)) && (await kv.get(t.drafts.key))?.doc.cells[0].code === "b", "4: the confirmed copy goes; the newer unsaved draft stays");
  t.store.close();
}
// 5: sign-out while another tab keeps a draft between the check and the clearing: refused, the draft kept
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  const other = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t2", now: () => t.c.now });
  await other.writeDraft(docOf("old"), "x", 1);
  t.c.now += 31 * 24 * H;                              // (expired: it doesn't block sign-out)
  let calls = 0;
  kv.onKeys = async () => { if (++calls === 2) { kv.onKeys = null; await other.writeDraft(docOf("fresh"), "x", 2); } };
  let code = null;
  try { await t.store.clearOrigin(); } catch (e) { code = e.code; }
  ok(code === "UNCONFIRMED_RECOVERY" && (await kv.get(other.key))?.doc.cells[0].code === "fresh", "5: a draft kept during sign-out survives it, and sign-out is refused");
  t.store.close();
}
// 6: a write's reply after the project moved to an older backup: not taken as saved; asked, the local version kept
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  const g = gated(), w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (...a) => { const x = await w(...a); await g.gate; return x; };
  t.store.markEdited();
  const p = t.store.save(docOf("mine")); await t.c.settle();
  t.s.rev = "r2"; t.s.emit("placementChanged"); t.p.edit(nb("older backup"));
  g.release(); await t.c.advance(0);
  ok(t.last().state === "diskChanged" && t.docs.length === 0 && t.store.unsynced(), "6: asked, nothing reloaded, still unsynced");
  ok(!(await kv.get(t.drafts.recoveryKey)) && (await kv.get(t.drafts.key))?.doc.cells[0].code === "mine", "6: no recovery copy credited to the new placement; the draft kept");
  ok((await p)?.policy === "ask", "6: the save is answered with the question");
  t.store.close();
}
// 7 (and the write pump's stop while asking): a reconnect never ends Cancel, nor a question not yet answered
for (const cancel of [true, false]) {
  const t = await open();
  t.p.edit(nb("theirs"));
  t.store.markEdited(); await t.store.save(docOf("mine"));
  if (cancel) t.store.hold();
  t.p.edit(nb("x = 1"));                               // (another editor restores the original bytes)
  t.s.emit("authLapse"); t.s.emit("reconnected");
  ok(t.store.state === (cancel ? "held" : "diskChanged"), `7: at the reconnect itself, ${cancel ? "held" : "asking"} again (not dirty)`);
  await t.c.advance(MIN_GAP * 3);
  ok(t.last().state === (cancel ? "held" : "diskChanged") && t.p.count("write") === 1, `7: after a reconnect, still ${cancel ? "held" : "asking"}; nothing written`);
  t.store.close();
}
// 8: a conflict found by polling: a save is answered at once, every later edit is drafted, push() rejects
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited();
  t.p.edit(nb("theirs")); await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.last().state === "diskChanged", "8: polling found the conflict");
  const r = await pending(t.c, t.store.save(docOf("a")));
  ok(r?.policy === "ask", "8: a save is answered with the question, not left pending");
  t.store.hold();
  t.store.markEdited(); await pending(t.c, t.store.save(docOf("b")));
  t.store.markEdited(); await pending(t.c, t.store.save(docOf("c"))); await t.c.settle();
  let code = null;
  try { await pending(t.c, t.store.push()); } catch (e) { code = e.code; }
  ok(code === "CONFLICT" && (await kv.get(t.drafts.key))?.doc.cells[0].code === "c", "8: push() rejects with CONFLICT; the newest edit is the draft");
  t.store.close();
}
// 9: held, the disk becomes invalid JSON: Reload has nothing to apply; back to its original bytes: Reload gives those
{
  const t = await open();
  t.p.edit(nb("theirs"));
  t.store.markEdited(); await t.store.save(docOf("mine"));
  t.store.hold();
  t.p.edit("{not json"); await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.last().state === "held" && t.last().disk?.doc === null, "9: held: the newest disk version is told, not a notebook");
  ok(t.store.reload() === null && t.store.unsynced() && t.store.state === "held", "9: Reload of a non-notebook: nothing, still unsynced and held");
  t.p.edit(nb("x = 1")); await t.c.advance(CHECK_VISIBLE_MS);
  const d = t.store.reload();
  ok(d?.cells[0].code === "x = 1" && t.store.state === "clean", "9: the disk back to its original bytes: Reload gives those, not the older conflicting version");
  t.store.close();
}
// 10: Reload discards this tab's draft: not offered, and sign-out isn't blocked by it
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.p.edit(nb("theirs"));
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  ok((await kv.get(t.drafts.key))?.kind === "draft", "10: a draft of the conflicting edit");
  t.store.reload(); await t.c.settle();
  let err = null;
  try { await t.store.clearOrigin(); } catch (e) { err = e; }
  ok(!(await kv.get(t.drafts.key)) && err === null, "10: Reload drops it; sign-out clears");
  t.store.close();
}
// 11: offers on a read without a checksum (open), and on a conflict's re-read
{
  const kv = memKv();
  const dead = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "dead", now: () => 0 });
  await dead.writeDraft(docOf("crashed"), "x", 2);
  const t = await openWithDrafts(kv, "me", nb("x = 1"), { noSha: true });
  ok(t.offers.length === 1 && t.offers[0].drafts.length === 1, "11: a file read without a checksum: the crashed tab's draft is offered");
  t.store.close();
  const kv2 = memKv();
  const ghost = new Drafts({ kv: kv2, project: "p1", path: "hw/lab1.ipynb", tab: "ghost", now: () => 0 });
  await ghost.saved(docOf("ghost"), "sha-gone", "r1");
  const u = await openWithDrafts(kv2, "me");
  const n = u.offers.length;
  u.p.edit(nb("theirs"));
  u.store.markEdited(); await u.store.save(docOf("mine")); await u.c.settle();
  ok(u.offers.length === n + 1 && u.offers.at(-1).recovery.length === 1, "11: a conflict's re-read offers the copy the file lacks");
  u.store.close();
}
// 12: the storage warning stays beside a conflict's message
{
  const t = await openWithDrafts(memKv(true));
  t.p.edit(nb("theirs"));
  t.store.markEdited(); await t.store.save(docOf("no room")); await t.c.settle();
  t.store.hold();
  ok(/can't be kept in this browser/.test(t.last().problem) && /Not saving/.test(t.last().problem), "12: held, and the storage warning still said");
  t.store.close();
}
// 13: push() waits the service's retry delay
{
  const t = await open();
  t.p.fail.write = [{ err: Object.assign(new Error("429"), { code: "RATE_LIMITED", retryMs: 8000 }) }];
  t.store.markEdited();
  const p = t.store.save(docOf("rl")); await t.c.settle();
  const pp = t.store.push(); await t.c.settle();
  ok(t.p.count("write") === 1, "13: push() sends nothing before retryMs");
  await t.c.advance(7999);
  ok(t.p.count("write") === 1, "13: still nothing at 7999 ms");
  await t.c.advance(1); await pp;
  ok((await p) === "saved" && t.p.count("write") === 2, "13: written at retryMs");
  t.store.close();
}
// 14: a conflict's re-read delayed while the file returns to its original bytes and a newer edit is saved
{
  const t = await open();
  t.p.edit(nb("theirs"));
  const g = gated(), r = t.p.files.read;
  let hold = false;
  t.p.files.read = async (path) => { if (hold) { hold = false; await g.gate; } return r(path); };
  const w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (...a) => { try { return await w(...a); } catch (e) { hold = true; throw e; } };
  t.store.markEdited();
  const pa = t.store.save(docOf("A")); await t.c.settle();
  t.p.edit(nb("x = 1"));
  t.store.markEdited();
  const pb = t.store.save(docOf("B")); await t.c.advance(MIN_GAP);
  ok(t.p.count("write") === 1, "14: no newer write while the conflict's re-read is out");
  g.release(); await t.c.settle(); await t.c.advance(MIN_GAP);
  ok((await pa) === "saved" && (await pb) === "saved" && /"B"/.test(t.p.text) && t.store.state === "clean", "14: the file back as it was: the newer edit is written, no stale question");
  t.store.close();
}
// 15: a failed Overwrite: the question stands, with its disk version
{
  const t = await open();
  t.p.edit(nb("theirs"));
  t.store.markEdited(); await t.store.save(docOf("mine"));
  t.p.fail.write = [{ err: Object.assign(new Error("full"), { code: "DISK_FULL" }) }];
  let code = null;
  try { await t.store.overwrite(docOf("mine")); } catch (e) { code = e.code; }
  ok(code === "DISK_FULL" && t.store.state === "diskChanged" && t.store.diskSeen()?.doc?.cells[0].code === "theirs" && t.store.unsynced(), "15: Overwrite failed: still asking, the disk version kept for Reload");
  t.store.close();
}
// a review's test gap: the checksum a verification read brings back is the one the write is made against
{
  const t = await open();
  const r = t.p.files.read;
  let strip = true;
  t.p.files.read = async (path) => { const x = await r(path); if (strip) delete x.sha256; return x; };
  const fresh = new CocalcProjectStore({ files: t.p.files, session: t.s, path: "hw/lab1.ipynb", env: t.c.env });
  await fresh.load();
  const bases = [];
  const w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (path, bytes, base) => { bases.push(base); return w(path, bytes, base); };
  fresh.markEdited(); const p = fresh.save(docOf("sha back")); await t.c.settle();
  strip = false;
  await t.c.advance(1000);
  ok((await p) === "saved" && bases.length === 1 && bases[0] && /sha back/.test(t.p.text), "the write after a verification read uses the checksum it returned");
  fresh.close(); t.store.close();
}
// a review's test gap: a retry after a transport error re-reads, and a file changed meanwhile asks instead of writing
{
  const t = await open();
  t.p.fail.write = [{ err: Object.assign(new Error("off"), { code: "OFFLINE" }) }];
  t.store.markEdited();
  const p = t.store.save(docOf("retry")); await t.c.settle();
  t.p.edit(nb("theirs"));
  await t.c.advance(1000);
  ok((await p)?.policy === "ask" && t.p.count("write") === 1 && /theirs/.test(t.p.text), "a retry finds the file changed: asked, nothing written over it");
  t.store.close();
}

// ---- the review's second round
// R2-1: a queued save waiting its gap when the file changes outside: asked, the outside edit kept, nothing reloaded
{
  const t = await openWithDrafts(memKv());
  const g = gated(), w = t.p.files.writeIfUnchanged;
  let first = true;
  t.p.files.writeIfUnchanged = async (...a) => { if (first) { first = false; await g.gate; } return w(...a); };
  t.store.markEdited();
  const p1 = t.store.save(docOf("one")); await t.c.settle();
  t.store.markEdited(); t.store.markEdited();
  g.release(); await p1;
  const p2 = t.store.save(docOf("two")); await t.c.advance(MIN_GAP); await p2;
  const p3 = t.store.save(docOf("three")); await t.c.settle();
  t.p.edit(nb("outside")); await t.store.check();
  await t.c.advance(MIN_GAP * 2);
  ok((await p3)?.policy === "ask" && /outside/.test(t.p.text) && t.docs.length === 0 && t.store.state === "diskChanged", "R2-1: the waiting save asks; the outside edit stays; nothing reloaded over it");
  t.store.close();
}
// R2-2: a matching read decided while the project moves (storage paused mid-cleanup): the copy survives and is offered
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.c.now += 25 * H;
  const g = gated();
  kv.beforeUpdate = async (k) => { if (k === t.drafts.recoveryKey) { kv.beforeUpdate = null; await g.gate; } };
  t.p.touch();
  const chk = t.store.check(); await t.c.settle();
  t.s.rev = "r2"; t.s.emit("placementChanged"); t.p.edit(nb("older backup"));
  g.release(); await chk; await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)) && t.offers.at(-1)?.recovery.some((o) => o.entry.doc.cells[0].code === "mine"), "R2-2: a move during the cleanup: the copy kept and offered");
  t.store.close();
}
// R2-4: a lost reply, then a verifying read answered from before a move: not saved; asked about the backup
for (const [code, sameRev] of [["OFFLINE", false], ["CONFLICT", false], ["OFFLINE", true]]) {
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.p.fail.write = [{ land: true, err: Object.assign(new Error("lost"), { code }) }];
  const g = gated(), r = t.p.files.read;
  let hold = true;
  t.p.files.read = async (path) => { const x = await r(path); if (hold) { hold = false; await g.gate; } return x; };
  t.store.markEdited();
  const p = t.store.save(docOf("mine"));
  await t.c.settle(); await t.c.advance(code === "OFFLINE" ? 1000 : 0);
  ok(t.p.count("read") === 2, `R2-4 (${code}): the verifying read is out when the project moves`);
  // (sameRev: the move's event before its revision is seen: the event alone counts)
  if (!sameRev) t.s.rev = "r2";
  t.s.emit("placementChanged"); t.p.edit(nb("older backup"));
  g.release(); await t.c.settle(); await t.c.advance(0);
  ok(t.store.unsynced() && t.store.state === "diskChanged" && (await pending(t.c, p))?.policy === "ask", `R2-4 (${code}): the old read isn't taken as saved; asked about the backup`);
  ok(!(await kv.get(t.drafts.recoveryKey)) && (await kv.get(t.drafts.key))?.doc.cells[0].code === "mine", `R2-4 (${code}): no copy credited to the new placement; the draft kept`);
  t.store.close();
}
// R2-5 / R2-6: held, then the file deleted: no Reload, the draft kept; Overwrite says NOT_FOUND at once
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.p.edit(nb("theirs"));
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.store.hold();
  t.p.missing = true; await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.store.reload() === null && t.store.state === "held" && t.store.unsynced() && (await kv.get(t.drafts.key))?.doc.cells[0].code === "mine", "R2-5: the file gone: Reload gives nothing; held; the draft kept");
  let code = null;
  const calls = t.p.calls.length;
  try { await pending(t.c, t.store.overwrite(docOf("mine"))); } catch (e) { code = e.code; }
  ok(code === "NOT_FOUND" && t.p.calls.length === calls && t.store.diskText !== null, "R2-6: Overwrite of a deleted file rejects with NOT_FOUND at once, nothing sent, the base kept");
  t.store.close();
}
// R2-6: a save that finds the file deleted is told, not left waiting
{
  const t = await open();
  t.p.missing = true;
  t.store.markEdited();
  let code = null;
  try { await pending(t.c, t.store.save(docOf("x"))); } catch (e) { code = e.code; }
  ok(code === "NOT_FOUND" && t.store.state === "missing" && t.store.unsynced(), "R2-6: a save to a deleted file rejects NOT_FOUND; the edit kept");
  t.store.markEdited();
  code = null;
  const calls = t.p.calls.length;
  try { await pending(t.c, t.store.save(docOf("y"))); } catch (e) { code = e.code; }
  ok(code === "NOT_FOUND" && t.p.calls.length === calls, "R2-6: a later save while it's gone: told at once, nothing sent");
  t.store.close();
}

// ---- the narrow check after the second round: a placement event that comes before its revision
// cx-witness: a matching read's cleanup paused across the event (the revision still the old one): the copy survives
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.c.now += 25 * H;
  const g = gated();
  kv.beforeUpdate = async (k) => { if (k === t.drafts.recoveryKey) { kv.beforeUpdate = null; await g.gate; } };
  t.p.touch();
  const chk = t.store.check(); await t.c.settle();
  t.s.emit("placementChanged"); t.p.edit(nb("older backup"));   // (the event first; the revision still r1)
  g.release(); await chk; await t.c.settle();
  t.s.rev = "r2"; await t.c.advance(0);
  ok(!!(await kv.get(t.drafts.recoveryKey)) && t.offers.at(-1)?.recovery.some((o) => o.entry.doc.cells[0].code === "mine"), "event before revision: a paused cleanup confirms nothing; the copy kept and offered");
  t.store.close();
}
// a read made after the event but before the new revision is seen confirms nothing either
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.c.now += 25 * H;
  t.s.emit("placementChanged");                       // (the revision still r1; the old host still answers)
  t.p.touch(); await t.store.check(); await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "event before revision: a matching read before the new revision keeps the copy");
  t.s.rev = "r2"; t.p.edit(nb("older backup")); await t.store.check(); await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)) && t.offers.at(-1)?.recovery.length === 1, "then on the new revision, the backup lacks it: offered");
  t.store.close();
}
// a settled move still confirms: every order, a matching read on the new revision after 24 h deletes the copy
// (#5559: the event arriving after a poll already read, or version-checked, on the new revision settles it at once)
for (const order of ["revision first", "event first", "read, then event", "version check, then event"]) {
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  if (order === "event first") { t.s.emit("placementChanged"); t.s.rev = "r2"; }
  else if (order === "revision first") { t.s.rev = "r2"; t.s.emit("placementChanged"); }
  else {
    t.s.rev = "r2";
    if (order === "read, then event") t.p.touch();
    await t.store.check(); await t.c.settle();       // (a poll on r2: a read of the matching file, or a version check)
    t.s.emit("placementChanged");                    // (the move's event arrives late)
  }
  t.p.touch(); await t.store.check(); await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)) && t.store.pendingMoves === 0, `${order}: the move settled; kept before 24 h`);
  t.c.now += 25 * H;
  t.p.touch(); await t.store.check(); await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)), `${order}: a match on the new revision after 24 h confirms it`);
  t.store.close();
}
// ... but a late event settles only the move whose revision was seen: a second move's event, its revision not seen
// yet, still confirms nothing on that revision
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.s.rev = "r2"; t.p.touch(); await t.store.check(); await t.c.settle();
  t.s.emit("placementChanged"); t.s.emit("placementChanged");     // (the first move's late event, then the second's)
  t.c.now += 25 * H;
  t.p.touch(); await t.store.check(); await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)) && t.store.pendingMoves === 1, "read on r2, then two events: a match on r2, the second move pending, keeps the copy");
  t.s.rev = "r3"; t.p.touch(); await t.store.check(); await t.c.settle();
  ok(t.store.pendingMoves === 0 && !(await kv.get(t.drafts.recoveryKey)), "then a match on r3: both moves settled, it confirms the copy");
  t.store.close();
}
// (Codex review of #10113, 1) the opening read retried on r2 after PLACEMENT_STALE: a move back to r1 settles, and a
// matching read after 24 h confirms the copy, so sign-out can clear
{
  const kv = memKv();
  const t = await openWithDrafts(kv, "t1", nb("x = 1"), { moveOnOpen: "r2" });
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.s.rev = "r1"; t.s.emit("placementChanged"); await t.c.settle();
  t.c.now += 25 * H;
  t.p.touch(); await t.store.check(); await t.c.settle();
  ok(t.store.pendingMoves === 0 && !(await kv.get(t.drafts.recoveryKey)), "open retried on r2, then a move back to r1: settled, a match after 24 h confirms the copy");
  let err = null;
  try { await t.store.clearOrigin(); } catch (e) { err = e; }
  ok(err === null, "and sign-out clears the origin");
  t.store.close();
}
// (2) a matching read on r2 that finished before its late event, its recovery update paused across the event: it
// confirms nothing; a fresh match after the event does
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.c.now += 25 * H;
  const g = gated();
  kv.beforeUpdate = async (k) => { if (k === t.drafts.recoveryKey) { kv.beforeUpdate = null; await g.gate; } };
  t.s.rev = "r2"; t.p.touch();
  const chk = t.store.check(); await t.c.settle();
  t.s.emit("placementChanged");
  g.release(); await chk; await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "a read finished before the late event, its update paused across it: the copy kept");
  t.p.touch(); await t.store.check(); await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)), "a fresh match after the event confirms it");
  t.store.close();
}
// (3) a matching read on r2 before its event, its update not paused: it confirms nothing either (the revision no settled
// move announced yet); the copy goes on the first match after the event
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.c.now += 25 * H;
  t.s.rev = "r2"; t.p.touch(); await t.store.check(); await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "a match on r2 before its event, after 24 h: the copy kept");
  t.s.emit("placementChanged"); await t.c.settle();
  t.p.touch(); await t.store.check(); await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)), "the first match after the event confirms it");
  t.store.close();
}
// (backlog) the confirming read of an unchanged file on r3 before its event decides nothing, and stays due: after the
// event, an unchanged poll reads again and confirms
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.s.rev = "r2"; t.s.emit("placementChanged"); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  t.s.rev = "r3"; await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "unchanged file on r3 before its event: nothing confirmed");
  t.s.emit("placementChanged"); await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)), "after the event, an unchanged poll reads again and confirms the copy");
  t.store.close();
}
// (backlog) a round trip r1 -> r2 -> r1 while a matching read on r1's recovery update is paused: it confirms nothing
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.c.now += 25 * H;
  const g = gated();
  kv.beforeUpdate = async (k) => { if (k === t.drafts.recoveryKey) { kv.beforeUpdate = null; await g.gate; } };
  t.p.touch();
  const chk = t.store.check(); await t.c.settle();
  t.s.rev = "r2"; t.s.emit("placementChanged"); t.s.rev = "r1"; t.s.emit("placementChanged");
  g.release(); await chk; await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "a round trip during a paused update: the read before it confirms nothing");
  t.store.close();
}

// a review on an earlier head: a save waiting its gap when polling finds the file deleted is told NOT_FOUND, never left pending
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("one"));
  t.store.markEdited();
  const p2 = t.store.save(docOf("two")); await t.c.settle();     // (waits the 5 s gap)
  t.p.missing = true; await t.store.check(); await t.c.settle();
  let code = null;
  try { await pending(t.c, p2); } catch (e) { code = e.code; }
  await t.c.advance(CHECK_VISIBLE_MS * 2);
  ok(code === "NOT_FOUND" && t.store.state === "missing" && t.store.unsynced() && (await kv.get(t.drafts.key))?.doc.cells[0].code === "two", "a waiting save, the file deleted by the next poll: NOT_FOUND, the edit kept and drafted");
  t.store.close();
}

// a review on an earlier head: two moves in a row, the second's event before any read on the first's revision: a match
// on that revision confirms nothing; the backup on the last revision lacks it: offered
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.c.now += 25 * H;
  t.s.emit("placementChanged"); t.s.rev = "r2"; t.s.emit("placementChanged");
  t.p.touch(); await t.store.check(); await t.c.settle();         // (r2 still serves mine; the second move pending)
  ok(!!(await kv.get(t.drafts.recoveryKey)), "two moves: a match on the first's revision, the second pending, keeps the copy");
  t.s.rev = "r3"; t.p.edit(nb("older backup")); await t.store.check(); await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)) && t.offers.at(-1)?.recovery.some((o) => o.entry.doc.cells[0].code === "mine"), "two moves: on the last revision, the backup lacks it: offered");
  t.store.close();
}

// ---- M2 follow-ups
// a file left unchanged: one read once the copy is 24 h old confirms it, so sign-out can clear the origin
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  const reads = t.p.count("read");
  await t.c.advance(CHECK_VISIBLE_MS * 3);
  ok(t.p.count("read") === reads && !!(await kv.get(t.drafts.recoveryKey)), "unchanged file: no reads before the copy is 24 h old");
  t.c.now += 24 * H; await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  ok(t.p.count("read") === reads + 1 && !(await kv.get(t.drafts.recoveryKey)), "unchanged file: one read after 24 h confirms the copy");
  await t.c.advance(CHECK_VISIBLE_MS * 3);
  let err = null;
  try { await t.store.clearOrigin(); } catch (e) { err = e; }
  ok(t.p.count("read") === reads + 1 && err === null, "and no more reads; sign-out clears");
  t.store.close();
}
// #5651: reopened before the copy is 24 h old, the file left unchanged: one read once it is confirms the copy
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.store.close();
  t.c.now += H;
  const drafts = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t1", now: () => t.c.now });
  const store = new CocalcProjectStore({ files: t.p.files, session: t.s, path: "hw/lab1.ipynb", env: t.c.env, drafts });
  await store.load(); await t.c.settle();
  const reads = t.p.count("read");
  await t.c.advance(CHECK_VISIBLE_MS * 3);
  ok(t.p.count("read") === reads && !!(await kv.get(drafts.recoveryKey)), "reopened: no reads before the copy is 24 h old");
  t.c.now += 24 * H; await t.c.advance(CHECK_VISIBLE_MS * 5); await t.c.settle();
  let err = null;
  try { await store.clearOrigin(); } catch (e) { err = e; }
  ok(t.p.count("read") === reads + 1 && !(await kv.get(drafts.recoveryKey)) && err === null, "reopened: one read after 24 h confirms the copy; sign-out clears");
  store.close();
}
// (a store opening the same project's file, on the same kv, clock and session: a reopen in tab `tab`)
async function reopen(t, tab = "t1", path = "hw/lab1.ipynb") {
  const drafts = new Drafts({ kv: t.kv, project: "p1", path, tab, now: () => t.c.now });
  const store = new CocalcProjectStore({ files: t.p.files, session: t.s, path, env: t.c.env, drafts });
  await store.load(); await t.c.settle();
  return { drafts, store };
}
const clears = async (store) => { try { await store.clearOrigin(); return null; } catch (e) { return e.code; } };
// a Codex review: another notebook whose path begins with this one's and ":" keeps its copy, even when its text matches
{
  const kv = memKv();
  const sha = (await project(nb("x = 1")).files.read()).sha256;
  const other = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb:b.ipynb", tab: "t9", now: () => 0 });
  await other.saved(docOf("x = 1"), sha, "r1", Infinity, 0);
  const t = await openWithDrafts(kv);
  const reads = t.p.count("read");
  t.c.now += 25 * H; await t.c.advance(CHECK_VISIBLE_MS * 5); await t.c.settle();
  ok(t.p.count("read") === reads && !!(await kv.get(other.recoveryKey)) && (await clears(t.store)) === "UNCONFIRMED_RECOVERY", "a.ipynb's unchanged file never confirms a.ipynb:b.ipynb's copy");
  t.store.close();
}
// a Codex review: two tabs' copies of the same text, saved an hour apart: each is confirmed by a read after its own 24 h
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.store.close();
  t.c.now += H;
  const b = await reopen(t, "t2");
  b.store.markEdited(); await b.store.save(docOf("mine")); await t.c.settle();
  b.store.close();
  t.c.now += H;
  const r = await reopen(t, "t3");
  const reads = t.p.count("read");
  t.c.now += 22 * H; await t.c.advance(CHECK_VISIBLE_MS * 3);
  ok(t.p.count("read") === reads + 1 && !(await kv.get(t.drafts.recoveryKey)) && !!(await kv.get(b.drafts.recoveryKey)), "two copies: the first's 24 h, one read confirms it; the second kept");
  t.c.now += H; await t.c.advance(CHECK_VISIBLE_MS * 3);
  ok(t.p.count("read") === reads + 2 && !(await kv.get(b.drafts.recoveryKey)) && (await clears(r.store)) === null, "two copies: the second's 24 h, one more read confirms it; sign-out clears");
  r.store.close();
}
// a Codex review: the opening's scan for the copy's time interrupted (a storage error, a lapse and reconnect): tried again
for (const how of ["storage", "reconnect"]) {
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.store.close();
  t.c.now += H;
  const r = await reopen(t);
  let armed = true;
  kv.onKeys = async () => {
    if (!armed) return;
    armed = false;
    if (how === "storage") throw Object.assign(new Error("aborted"), { name: "AbortError" });
    t.s.emit("authLapse"); t.s.emit("reconnected");
  };
  await t.c.advance(CHECK_VISIBLE_MS * 3);
  const reads = t.p.count("read");
  t.c.now += 24 * H; await t.c.advance(CHECK_VISIBLE_MS * 3);
  ok(!armed && t.p.count("read") === reads + 1 && !(await kv.get(r.drafts.recoveryKey)) && (await clears(r.store)) === null, `scan interrupted (${how}): tried again, one read after 24 h confirms the copy`);
  r.store.close();
}
// a Codex review: a slow scan for the copy's time never holds up the polling: an outside edit is still loaded at once
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.settle();
  t.store.close();
  t.c.now += H;
  const r = await reopen(t);
  const g = gated();
  let held = false;
  kv.onKeys = async () => { if (!held) { held = true; await g.gate; } };
  await t.c.advance(CHECK_VISIBLE_MS);                      // (the scan starts, and waits)
  const versions = t.p.count("versions");
  t.p.edit(nb("theirs")); await t.c.advance(CHECK_VISIBLE_MS * 2);
  ok(held && t.p.count("versions") > versions && r.store.diskText === nb("theirs"), "scan held: polling goes on, the outside edit loaded");
  g.release(); await t.c.settle();
  r.store.close();
}
// a Codex review: a draft kept under a tab id with ":" is still this path's, offered on reopen
{
  const kv = memKv();
  const dead = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "tab:previous", now: () => 0 });
  await dead.writeDraft(docOf("unsaved"), "x", 2);
  const t = await openWithDrafts(kv, "me");
  ok(t.offers.length === 1 && t.offers[0].drafts.length === 1 && t.offers[0].drafts[0].entry.doc.cells[0].code === "unsaved", "a tab id with \":\": its draft offered on reopen");
  t.store.close();
}
// a move after 24 h: the confirming read waits for it to settle, then confirms on the new revision
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  t.s.emit("placementChanged");                        // (the event first: the revision still r1)
  await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "move unsettled: nothing confirmed");
  t.s.rev = "r2"; await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)), "settled on r2, which has the file: a later read confirms it");
  t.store.close();
}
// a stale NOT_FOUND from a conflict's re-read doesn't override a question a newer poll asked
{
  const t = await open();
  t.p.edit(nb("theirs"));
  const g = gated(), r = t.p.files.read;
  let hold = false;
  t.p.files.read = async (path) => { if (hold) { hold = false; await g.gate; throw Object.assign(new Error("gone"), { code: "NOT_FOUND" }); } return r(path); };
  const w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (...a) => { try { return await w(...a); } catch (e) { hold = true; throw e; } };
  t.store.markEdited();
  const p = t.store.save(docOf("mine")); await t.c.settle();
  t.p.edit(nb("restored")); await t.store.check(); await t.c.settle();
  ok(t.store.state === "diskChanged" && (await pending(t.c, p))?.policy === "ask", "a newer poll asks about the restored file");
  g.release(); await t.c.settle();
  ok(t.store.state === "diskChanged" && t.store.diskSeen()?.doc?.cells[0].code === "restored" && t.store.unsynced(), "the stale NOT_FOUND changes nothing: still asking about the restored file");
  t.store.close();
}
// a conflict's re-read that succeeds, held while a newer poll asks: its older version never replaces the newer one
// the dialog offers (#5650); one showing our own write landed still counts as saved
for (const landed of [false, true]) {
  const t = await open();
  if (!landed) t.p.edit(nb("theirs-old"));
  const g = gated(), r = t.p.files.read;
  let hold = false;
  t.p.files.read = async (path) => { if (hold) { hold = false; const x = await r(path); await g.gate; return x; } return r(path); };
  const w = t.p.files.writeIfUnchanged;
  // (landed: the write lands, its reply lost as a CONFLICT)
  t.p.files.writeIfUnchanged = async (...a) => {
    hold = true;
    if (!landed) return w(...a);
    await w(...a); throw Object.assign(new Error("conflict"), { code: "CONFLICT" });
  };
  t.store.markEdited();
  const p = t.store.save(docOf("mine")); await t.c.settle();
  t.p.edit(nb("theirs-new")); await t.store.check(); await t.c.settle();
  ok(t.store.state === "diskChanged" && t.store.diskSeen()?.doc?.cells[0].code === "theirs-new" && (await pending(t.c, p))?.policy === "ask", `${landed ? "landed" : "older edit"}: a newer poll asks about theirs-new`);
  g.release(); await t.c.settle();
  ok(t.store.state === "diskChanged" && t.store.diskSeen()?.doc?.cells[0].code === "theirs-new", `${landed ? "landed" : "older edit"}: the stale re-read leaves the question about theirs-new`);
  if (landed) ok(!t.store.unsynced(), "landed: the edit counts as saved");
  else ok(t.store.unsynced(), "older edit: the edit is kept, unsynced");
  t.store.close();
}
// ...but a conflict's re-read that begins after the question was asked is newer than it: the dialog, and Reload, take
// what it found (a Codex review)
{
  const t = await open();
  t.p.edit(nb("theirs-old"));
  const g = gated(), w = t.p.files.writeIfUnchanged;
  let first = true;
  t.p.files.writeIfUnchanged = async (...a) => { if (first) { first = false; try { return await w(...a); } catch (e) { await g.gate; throw e; } } return w(...a); };
  t.store.markEdited();
  const p = t.store.save(docOf("mine")); await t.c.settle();
  await t.store.check(); await t.c.settle();
  ok(t.store.state === "diskChanged" && t.store.diskSeen()?.doc?.cells[0].code === "theirs-old" && (await pending(t.c, p))?.policy === "ask", "a poll asks about theirs-old while the CONFLICT reply is held");
  t.p.edit(nb("theirs-new"));
  g.release(); await t.c.settle();
  ok(t.store.state === "diskChanged" && t.store.diskSeen()?.doc?.cells[0].code === "theirs-new" && t.store.unsynced(), "the re-read after it finds theirs-new: the question offers it");
  const d = t.store.reload();
  ok(d?.cells[0].code === "theirs-new" && !t.store.unsynced(), "Reload opens theirs-new");
  t.store.close();
}
// ...and a poll's read sent before that re-read is older than it, whichever reply arrives first: the dialog, and
// Reload, take the re-read's (a Codex review, round 2)
for (const order of ["poll first", "re-read first"]) {
  const t = await open();
  t.p.edit(nb("first"));
  const gw = gated(), w = t.p.files.writeIfUnchanged;
  let first = true;
  t.p.files.writeIfUnchanged = async (...a) => { if (first) { first = false; try { return await w(...a); } catch (e) { await gw.gate; throw e; } } return w(...a); };
  const holds = [], r = t.p.files.read;
  t.p.files.read = async (path) => { const g = holds.shift(); const x = await r(path); if (g) await g.gate; return x; };
  t.store.markEdited();
  t.store.save(docOf("mine")).catch(() => {}); await t.c.settle();
  await t.store.check(); await t.c.settle();
  ok(t.store.state === "diskChanged" && t.store.diskSeen()?.doc?.cells[0].code === "first", `${order}: a poll asks about first`);
  t.p.edit(nb("intermediate"));
  const gp = gated(), gr = gated();
  holds.push(gp); const chk = t.store.check(); await t.c.settle();   // (a second poll reads intermediate; its reply held)
  t.p.edit(nb("latest"));
  holds.push(gr); gw.release(); await t.c.settle();                  // (the CONFLICT: its re-read reads latest; held)
  for (const g of order === "poll first" ? [gp, gr] : [gr, gp]) { g.release(); await t.c.settle(); }
  await chk;
  ok(t.store.state === "diskChanged" && t.store.diskSeen()?.doc?.cells[0].code === "latest" && t.store.unsynced(), `${order}: the question offers latest`);
  const d = t.store.reload();
  ok(d?.cells[0].code === "latest", `${order}: Reload opens latest`);
  t.store.close();
}
// the file deleted, then back: the kept edit is written again
{
  const t = await open();
  t.p.missing = true;
  t.store.markEdited();
  await t.store.save(docOf("kept")).catch(() => {});
  ok(t.store.state === "missing" && t.store.unsynced(), "deleted: the edit kept");
  t.p.missing = false; t.p.ver = 1;                     // (the same file back, its version as read)
  await t.store.check(); await t.c.advance(MIN_GAP * 2);
  ok(/kept/.test(t.p.text) && !t.store.unsynced() && t.store.state === "clean", "back: the kept edit is written");
  t.store.close();
}

// a tests review, H1: a check whose version answer is held while this tab saves: no offer of the copy being replaced
for (const poll of ["confirm", "change"]) {
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const gv = gated(), v = t.p.files.versions;
  let holdV = true;
  t.p.files.versions = async (ps) => { const x = await v(ps); if (holdV) { holdV = false; await gv.gate; } return x; };
  const gw = gated(), w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (...a) => { const x = await w(...a); await gw.gate; return x; };
  if (poll === "change") t.p.touch();                   // (the held answer shows a new version: the ordinary read path)
  const chk = t.store.check(); await t.c.settle();
  t.store.markEdited(); const p = t.store.save(docOf("second")); await t.c.advance(MIN_GAP); await t.c.settle();
  const offers = t.offers.length;
  gv.release(); await chk; await t.c.settle();
  ok(t.offers.length === offers, `H1 (${poll}): a read while this tab's write is out offers nothing`);
  gw.release(); await p; await t.c.settle();
  ok(/second/.test(t.p.text) && (await kv.get(t.drafts.recoveryKey))?.doc.cells[0].code === "second", `H1 (${poll}): the save lands; the copy is the new one`);
  t.store.close();
}
// a tests review: the confirming read finds the file changed between the version check and the read: handled as a change
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const r = t.p.files.read;
  t.p.files.read = async (path) => { t.p.text = nb("outside"); return r(path); };   // (changed just before the read)
  await t.store.check(); await t.c.settle();
  ok(t.docs.at(-1)?.cells[0].code === "outside", "a change seen by the confirming read reloads it (nothing unsaved)");
  t.store.close();
}
// a tests review: no confirming read while asking
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.store.markEdited(); t.p.edit(nb("theirs")); await t.c.advance(CHECK_VISIBLE_MS);
  ok(t.store.state === "diskChanged", "asking");
  t.c.now += 25 * H;
  const reads = t.p.count("read");
  await t.c.advance(CHECK_VISIBLE_MS * 2);
  ok(t.p.count("read") === reads, "no confirming read while asking");
  t.store.close();
}
// a tests review: a confirming read answered after a sign-in lapse decides nothing
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const g = gated(), r = t.p.files.read;
  t.p.files.read = async (path) => { const x = await r(path); await g.gate; return x; };
  const chk = t.store.check(); await t.c.settle();
  t.s.emit("authLapse");
  g.release(); await chk; await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "a confirming read answered after a lapse confirms nothing");
  t.store.close();
}
// a tests review: a conflict re-read's NOT_FOUND from before a move decides nothing (re-read on the new placement)
{
  const t = await open();
  t.p.edit(nb("theirs"));
  const g = gated(), r = t.p.files.read;
  let hold = false;
  t.p.files.read = async (path) => { if (hold) { hold = false; await g.gate; throw Object.assign(new Error("gone"), { code: "NOT_FOUND" }); } return r(path); };
  const w = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (...a) => { try { return await w(...a); } catch (e) { hold = true; throw e; } };
  t.store.markEdited();
  const p = t.store.save(docOf("mine")); await t.c.settle();
  t.s.rev = "r2"; t.s.emit("placementChanged");
  g.release(); await t.c.settle(); await t.c.advance(0);
  ok(t.store.state !== "missing" && t.store.unsynced() && (await pending(t.c, p))?.policy === "ask", "a pre-move NOT_FOUND isn't taken as gone: re-read on the new placement, asked");
  t.store.close();
}

// ---- the Codex review of the follow-ups (each failed before its fix)
// C1: a re-read's NOT_FOUND answered after Reload resurrects nothing: the restored file is never overwritten
{
  const t = await open();
  t.p.missing = true;
  const g = gated(), r = t.p.files.read;
  let hold = true;
  t.p.files.read = async (path) => { if (hold) { hold = false; await g.gate; throw Object.assign(new Error("gone"), { code: "NOT_FOUND" }); } return r(path); };
  t.store.markEdited();
  const p = t.store.save(docOf("mine")); p.catch(() => {}); await t.c.settle();
  t.p.missing = false; t.p.edit(nb("restored")); await t.store.check(); await t.c.settle();
  ok(t.store.state === "diskChanged", "C1: the restored file asks");
  t.store.reload();
  g.release(); await t.c.settle(); await t.c.advance(CHECK_VISIBLE_MS * 2);
  ok(/restored/.test(t.p.text) && t.p.writes.length === 0 && !t.store.unsynced(), "C1: after Reload, the late NOT_FOUND writes nothing over the restored file");
  t.store.close();
}
// C2: a confirming read overtaken by this tab's save neither reloads the old text nor offers the new copy; a later one confirms it
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const g = gated(), r = t.p.files.read;
  let hold = true;
  t.p.files.read = async (path) => { const x = await r(path); if (hold) { hold = false; await g.gate; } return x; };
  const chk = t.store.check(); await t.c.settle();
  t.store.markEdited(); await t.store.save(docOf("second")); await t.c.settle();
  const offers = t.offers.length;
  g.release(); await chk; await t.c.settle();
  ok(t.docs.length === 0 && t.offers.length === offers && /second/.test(t.p.text), "C2: the overtaken read reloads nothing and offers nothing");
  t.c.now += 25 * H; await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  let err = null;
  try { await t.store.clearOrigin(); } catch (e) { err = e; }
  ok(!(await kv.get(t.drafts.recoveryKey)) && err === null, "C2: a later confirming read confirms the new copy; sign-out clears");
  t.store.close();
}
// C3: a confirming read whose storage step is held across a sign-in lapse confirms nothing
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const g = gated();
  kv.beforeUpdate = async (k) => { if (k === t.drafts.recoveryKey) { kv.beforeUpdate = null; await g.gate; } };
  const chk = t.store.check(); await t.c.settle();
  t.s.emit("authLapse");
  g.release(); await chk; await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)) && t.store.state === "paused", "C3: a lapse during the confirmation keeps the copy; still paused");
  t.store.close();
}
// C4: an unchanged poll after the revision advanced, before its event: the event still settles; a later match confirms
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.s.rev = "r2"; await t.store.check(); await t.c.settle();   // (unchanged poll on r2, no event yet)
  t.s.emit("placementChanged"); await t.c.settle();
  t.c.now += 25 * H; t.p.touch(); await t.store.check(); await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)), "C4: the event after an unchanged poll settles; a match after 24 h confirms");
  t.store.close();
}
// C5: a move while the confirming read is out: tried again on the settled placement, which confirms
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const g = gated(), r = t.p.files.read;
  let hold = true;
  t.p.files.read = async (path) => { const x = await r(path); if (hold) { hold = false; await g.gate; } return x; };
  const chk = t.store.check(); await t.c.settle();
  t.s.rev = "r2"; t.s.emit("placementChanged");
  g.release(); await chk; await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)), "C5: the old-placement read confirms nothing");
  await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle(); await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)), "C5: a fresh confirming read on r2 confirms it");
  t.store.close();
}
// C6: browser storage slow to keep the copy: its time is the save's, so a poll 24 h after the save confirms it
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  const g = gated();
  kv.onPut = async (k) => { if (k === t.drafts.key) { kv.onPut = null; await g.gate; } };   // (the draft write ahead of the copy is slow)
  t.store.markEdited();
  await t.store.save(docOf("mine"));
  const landedAt = t.c.now;
  t.c.now += 10_000; g.release(); await t.c.settle();     // (the copy is kept 10 s after the save landed)
  ok((await kv.get(t.drafts.recoveryKey))?.savedAt === landedAt, "C6: the copy's time is the save's");
  t.c.now = landedAt + 24 * H + 1; await t.store.check(); await t.c.settle();
  ok(!(await kv.get(t.drafts.recoveryKey)), "C6: the first eligible poll confirms it");
  t.store.close();
}
// C7: confirming reads that fail back off 1, 2, 4 s
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const off = () => Object.assign(new Error("off"), { code: "OFFLINE" });
  t.p.fail.read = [off(), off(), off()];
  const seen = [];
  for (let i = 0; i < 3; i++) { await t.store.check(); await t.c.settle(); seen.push(t.store.backoff); }
  ok(seen.join(",") === "1000,2000,4000", `C7: backoff 1, 2, 4 s (got ${seen.join(",")})`);
  t.store.close();
}

// C2 (the ordinary check, the review's backlog item): a change-check read overtaken by this tab's save reloads nothing
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  const g = gated(), r = t.p.files.read;
  let hold = true;
  t.p.files.read = async (path) => { const x = await r(path); if (hold) { hold = false; await g.gate; } return x; };
  t.p.touch();
  const chk = t.store.check(); await t.c.settle();
  t.store.markEdited(); await t.store.save(docOf("second")); await t.c.settle();
  const offers = t.offers.length;
  g.release(); await chk; await t.c.settle();
  ok(t.docs.length === 0 && t.offers.length === offers && t.store.state === "clean" && /second/.test(t.p.text), "C2: an overtaken change-check read reloads nothing, offers nothing");
  t.store.close();
}

// a confirming read that finds an outside edit, answered after a sign-in lapse: nothing reloaded, still paused
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const g = gated(), r = t.p.files.read;
  t.p.files.read = async (path) => { t.p.text = nb("outside"); const x = await r(path); await g.gate; return x; };
  const chk = t.store.check(); await t.c.settle();
  t.s.emit("authLapse");
  g.release(); await chk; await t.c.settle();
  ok(t.docs.length === 0 && t.store.state === "paused", "a confirming read answered after a lapse reloads nothing; still paused");
  t.store.close();
}

// ---- the Codex review's round 2
// D1: Reload while the write's own reply is held; the reply and its re-read come after: the restored file is never overwritten
{
  const t = await open();
  const g = gated(), w = t.p.files.writeIfUnchanged;
  let first = true;
  t.p.files.writeIfUnchanged = async (...a) => { if (first) { first = false; await g.gate; } return w(...a); };
  t.store.markEdited();
  const p = t.store.save(docOf("discarded")); p.catch(() => {}); await t.c.settle();
  t.p.edit(nb("restored")); await t.store.check(); await t.c.settle();
  ok(t.store.state === "diskChanged", "D1: asked about the restored file while the write is out");
  t.store.reload();
  t.p.missing = true;                                   // (renamed away: the reply's re-read finds nothing)
  g.release(); await t.c.settle();
  t.p.missing = false; await t.store.check(); await t.c.advance(CHECK_VISIBLE_MS * 2);
  ok(/restored/.test(t.p.text) && t.p.writes.length === 0 && t.store.state === "clean", "D1: the discarded edit is never written");
  t.store.close();
}
// D2: a confirming read that captured an outside edit, overtaken by two saves that end on the same text: still dropped
{
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  const mine = t.p.text;
  t.c.now += 25 * H;
  const g = gated(), r = t.p.files.read;
  let hold = true;
  t.p.files.read = async (path) => {
    if (!hold) return r(path);
    hold = false; t.p.text = nb("outside"); const x = await r(path); t.p.text = mine; await g.gate; return x;
  };
  const chk = t.store.check(); await t.c.settle();
  t.store.markEdited(); await t.store.save(docOf("second")); await t.c.settle();
  t.store.markEdited(); const p2 = t.store.save(docOf("mine")); await t.c.advance(MIN_GAP); await p2; await t.c.settle();
  g.release(); await chk; await t.c.settle();
  ok(t.docs.length === 0 && t.p.text === mine && t.store.state === "clean", "D2: the overtaken read reloads nothing, though the text is the same again");
  t.store.close();
}
// D3 (and its backlog items): a confirmation decided across a lapse and reconnect confirms nothing, offers nothing while
// paused, and stays due
for (const outside of [true, false]) {
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.store.markEdited(); await t.store.save(docOf("mine")); await t.c.advance(CHECK_VISIBLE_MS);
  t.c.now += 25 * H;
  const g = gated();
  kv.beforeUpdate = async (k) => { if (k === t.drafts.recoveryKey) { kv.beforeUpdate = null; await g.gate; } };
  const chk = t.store.check(); await t.c.settle();
  t.s.emit("authLapse");
  const offers = t.offers.length;
  if (outside) { t.p.edit(nb("outside")); t.s.emit("reconnected"); }
  g.release(); await chk; await t.c.settle();
  ok(!!(await kv.get(t.drafts.recoveryKey)) && t.offers.length === offers, `D3 (${outside ? "reconnected, file changed" : "still paused"}): the old decision deletes nothing and offers nothing`);
  if (!outside) t.s.emit("reconnected");
  await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle(); await t.c.advance(CHECK_VISIBLE_MS); await t.c.settle();
  let code = null;
  try { await t.store.clearOrigin(); } catch (e) { code = e.code; }
  if (outside) ok(t.docs.at(-1)?.cells[0].code === "outside" && t.offers.at(-1)?.recovery.length === 1 && code === "UNCONFIRMED_RECOVERY", "D3: the fresh poll loads the outside edit and offers the kept copy; sign-out refuses");
  else ok(!(await kv.get(t.drafts.recoveryKey)) && code === null, "D3: after reconnect, a fresh confirming read confirms it; sign-out clears");
  t.store.close();
}

// D1 (an OFFLINE reply): Reload while the write is out, then the write fails offline: the discarded edit isn't retried
{
  const t = await open();
  const g = gated(), w = t.p.files.writeIfUnchanged;
  let first = true;
  t.p.files.writeIfUnchanged = async (...a) => { if (first) { first = false; await g.gate; throw Object.assign(new Error("off"), { code: "OFFLINE" }); } return w(...a); };
  t.store.markEdited();
  const p = t.store.save(docOf("discarded")); p.catch(() => {}); await t.c.settle();
  t.p.edit(nb("restored")); await t.store.check(); await t.c.settle();
  t.store.reload();
  g.release(); await t.c.settle(); await t.c.advance(CHECK_VISIBLE_MS * 3);
  ok(/restored/.test(t.p.text) && t.p.writes.length === 0 && !t.store.unsynced(), "D1: an offline reply after Reload retries nothing");
  t.store.close();
}

// #13293: both snapshots have the same counted generation. The older landing can't speak for the queued one.
{
  const t = await openWithDrafts(memKv());
  t.store.markEdited();
  const save = t.store.save(docOf("x = 2"));
  t.store.noteQueued(docOf("x = 3"));
  await save; await t.drafts.queue;
  const draft = await t.kv.get(t.drafts.key);
  ok(t.p.text.includes("x = 2") && draft?.doc.cells[0].code === "x = 3" && !(await t.kv.get(t.drafts.recoveryKey)), "landing with a newer document queued: keep its draft, no recovery copy");
  t.store.close();
}
// #18377: a queued duplicate of what's saved, answered while the file is gone or the sign-in lapsed: that stays said, a
// listener waiting for the queue to clear is still told
for (const why of ["missing", "paused"]) {
  const t = await openWithDrafts(memKv());
  t.store.markEdited(); await t.store.save(docOf("x = 2"));
  t.store.noteQueued(docOf("x = 2"));
  if (why === "missing") { t.p.missing = true; await t.c.advance(CHECK_VISIBLE_MS); } else t.s.emit("authLapse");
  const before = t.last().state, problem = t.last().problem, told = t.states.length;
  const answer = await t.store.save(docOf("x = 2"));
  ok(before === why && answer === "saved" && t.store.state === why && t.last().state === why && t.last().problem === problem && t.states.length > told && t.store.queuedDoc === null,
    `#18377: a queued duplicate saved while ${why}: still ${why}, and said`);
  if (why === "paused") { t.s.emit("reconnected"); await t.c.advance(MIN_GAP); ok(t.store.state === "clean", "#18377: ...signed in again: clean"); }
  t.store.close();
}
// ...and the file put back with the same bytes and a new modification time: the first check that reads it takes it as
// back, with nothing to send, and with an edit made while it was gone, which is then sent
for (const edited of [false, true]) {
  const t = await openWithDrafts(memKv());
  t.store.markEdited(); await t.store.save(docOf("x = 2"));
  t.store.noteQueued(docOf("x = 2"));
  t.p.missing = true; await t.c.advance(CHECK_VISIBLE_MS);
  await t.store.save(docOf("x = 2"));
  if (edited) { t.store.markEdited(); await t.store.save(docOf("x = 3")).catch(() => {}); }
  const gone = t.store.state;
  t.p.missing = false; t.p.touch(); await t.c.advance(CHECK_VISIBLE_MS);
  const back = t.store.state;
  if (edited) await t.c.advance(MIN_GAP);
  else { t.store.markEdited(); const w = t.store.save(docOf("x = 3")).catch((e) => e.code); await t.c.advance(MIN_GAP); ok((await w) === "saved", "a file put back with a new modification time takes the next save"); }
  ok(gone === "missing" && back !== "missing" && t.store.state === "clean" && t.p.text.includes("x = 3"), `...it is no longer said gone${edited ? ", and an edit made meanwhile is sent" : ""}: ${JSON.stringify([gone, back, t.store.state])}`);
  t.store.close();
}
// ...and with a write that landed while its answer was lost
{
  const t = await openWithDrafts(memKv());
  t.p.fail.write = [{ land: true, err: { code: "OFFLINE" } }];
  t.store.markEdited(); void t.store.save(docOf("x = 2")).catch(() => {});
  await t.c.advance(0);
  t.p.missing = true; await t.c.advance(CHECK_VISIBLE_MS * 2);
  const gone = t.store.state;
  t.p.missing = false; t.p.touch(); await t.c.advance(CHECK_VISIBLE_MS); await t.c.advance(MIN_GAP);
  ok(gone === "missing" && t.store.state === "clean" && t.p.text.includes("x = 2"), `...with a write whose answer was lost before: ${JSON.stringify([gone, t.store.state])}`);
  t.store.close();
}
// (an older queue notification, then an older save: inspect the actual draft before a landing can remove it)
{
  const t = await openWithDrafts(memKv());
  t.s.emit("authLapse");
  t.store.markEdited();
  const old = t.store.stamp(), latest = t.store.stamp();
  t.store.noteQueued(docOf("x = 5"), latest);
  t.store.noteQueued(docOf("x = 4"), old);
  await t.drafts.queue;
  const queued = await t.kv.get(t.drafts.key);
  const save = t.store.save(docOf("x = 4"), { stamp: old });
  await t.drafts.queue;
  const pending = await t.kv.get(t.drafts.key);
  ok(queued?.doc.cells[0].code === "x = 5" && pending?.doc.cells[0].code === "x = 5" && t.store.pending?.text.includes("x = 5"), "older noteQueued and save: the newer queued draft survives both and is sent instead");
  t.s.emit("reconnected"); await save;
  t.store.close();
}
// (sign out and discard while a write is on the wire: come back before its reply)
{
  const t = await open();
  const g = gated(), write = t.p.files.writeIfUnchanged;
  t.p.files.writeIfUnchanged = async (...args) => { await g.gate; return write(...args); };
  t.store.markEdited();
  const save = t.store.save(docOf("x = 2"));
  t.store.discardUnsaved();
  const back = await t.store.load();
  ok(t.store.inflight?.text.includes("x = 2") && back.cells[0].code === "x = 1", "discard while writing: reattach never restores the discarded text");
  g.release(); await save;
  t.store.close();
}

// I1 (#13225): one order per store, by stamp: an older document's save never replaces a newer one, nor is written after it
{
  const t = await open();
  const d = (x) => { const v = structuredClone(t.doc); v.cells[0].code = x; return v; };
  t.store.markEdited();
  const s4 = t.store.stamp(), s5 = t.store.stamp();
  const p5 = t.store.save(d("x = 5"), { stamp: s5 });
  const p4 = t.store.save(d("x = 4"), { stamp: s4 });
  const out = () => JSON.stringify([t.store.pending, t.store.inflight]);
  ok(out().includes("x = 5") && !out().includes("x = 4") && t.store.lastDoc?.cells[0].code === "x = 5", "I1: a save of an older stamp after a newer one: the newer stays the one pending or on the wire, and kept (the draft)");
  await t.c.advance(MIN_GAP + 10); await p5; await p4;
  ok(t.p.text.includes("x = 5") && t.p.writes.every((w) => !w.includes("x = 4")), "I1: …and only the newer is written: " + JSON.stringify(t.p.writes.map((w) => /x = \d/.exec(w)?.[0])));
  t.store.close();
}
{
  const t = await open();
  const d = (x) => { const v = structuredClone(t.doc); v.cells[0].code = x; return v; };
  t.store.markEdited();
  const s4 = t.store.stamp(), s5 = t.store.stamp();
  t.store.noteQueued(d("x = 5"), s5);
  const p4 = t.store.save(d("x = 4"), { stamp: s4 });
  const out = () => JSON.stringify([t.store.pending, t.store.inflight]);
  ok(out().includes("x = 5") && !out().includes("x = 4") && t.store.queuedDoc === null, "I1: a newer document queued, an older one's save comes: the newer is sent in its place");
  await t.c.advance(MIN_GAP + 10); await p4;
  ok(t.p.text.includes("x = 5") && t.p.writes.every((w) => !w.includes("x = 4")), "I1: …and the older is never written");
  t.store.noteQueued(d("x = 3"), s4);
  ok(t.store.queuedDoc === null && t.store.lastDoc?.cells[0].code === "x = 5", "I1: noting an older document than one kept changes nothing");
  t.store.close();
}
// (the question ends when the file can't be opened again: no Overwrite or Reload of a placeholder (#13225, Codex round 5))
{
  const t = await open();
  const d2 = structuredClone(t.doc); d2.cells[0].code = "x = 2";
  t.p.edit(nb("x = 3"));
  t.store.markEdited();
  const r = await t.store.save(d2);
  const asked = !!t.store.asking && r?.policy === "ask";
  t.store.discardUnsaved(); // (nothing of its own to show again: the re-attach reads the file)
  t.p.fail.versions = [Object.assign(new Error("offline"), { code: "OFFLINE" })];
  const back = await t.store.load();
  let overwrote = true;
  await t.store.overwrite(back).then(() => {}, () => { overwrote = false; });
  ok(asked && t.store.asking === null && t.store.lastDisk === null && t.last().state === "refused" && t.store.reload() === null && !overwrote && t.p.writes.length === 0, "a re-attach that can't read the file ends the question: no Reload, no Overwrite, nothing written");
  t.store.close();
}

// A fresh module load (another page) has its own marker. Each refusal here gets the same one.
{
  const t = await open("{bad");
  const { CocalcProjectStore: OtherPage } = await import("./store.js?otherPage");
  const other = new OtherPage({ files: t.p.files, session: t.s, path: t.store.path, env: t.c.env });
  const id = t.doc.cells[0].id;
  t.doc.cells[0].code = "edited";
  t.doc.cells.unshift(docOf("another cell").cells[0]);
  ok(await t.store.saveAsCopy(t.doc).then(() => false, (e) => e.refused) && !t.p.count("create"), "this page's exact marker still blocks an edited placeholder in a later cell");
  ok((await t.store.load()).cells[0].id === id && (await other.load()).cells[0].id !== id, "the placeholder id is stable on one page and different on another");
  t.store.close(); other.close();
}
// A real cell can have the old placeholder id, or another id with the same prefix.
for (const id of ["cocalc-refused", "cocalc-refused-deadbeef"]) {
  const t = await open(nb("x = 1").replace('"c1"', JSON.stringify(id)));
  t.doc.cells[0].code = "x = 2"; t.store.markEdited();
  const saved = await t.store.save(t.doc).catch(() => false);
  ok(saved === "saved" && JSON.parse(t.p.text).cells[0].id === id && t.p.text.includes("x = 2"), `real cell ${id} saves normally`);
  t.store.close();
}

for (const id of ["cocalc-refused", "cocalc-refused-" + "ab".repeat(16)]) {
  const t = await open();
  const bad = await open("{bad");
  const ph = bad.doc, cell = ph.cells[0];
  cell.id = id;
  bad.store.close();
  t.store.markEdited();
  const refused = (p) => p.then(() => false, (e) => e.refused);
  ok(await refused(t.store.save(ph)) && await refused(t.store.saveAsCopy(ph)) && !t.p.count("write") && !t.p.count("create"), `${id}: an earlier page's placeholder can't be saved or copied`);
  t.doc.cells.push(cell);
  t.store.markEdited(); await t.c.advance(MIN_GAP);
  ok(await t.store.save(t.doc) === "saved" && JSON.parse(t.p.text).cells[1]?.id === id, `${id}: a real notebook with that second cell saves`);
  t.store.close();
}

// #15979: use actual refusal documents, including escaped labels and a size rounded down to 50 MB.
for (const reason of ["missing", "invalid", "read", "size"]) {
  const kv = memKv(), path = "hw/a_b:[1].ipynb", p = project("{bad", { size: reason === "size" ? MAX_NOTEBOOK_BYTES + 1 : 4 });
  p.missing = reason === "missing";
  if (reason === "read") p.fail.read = [new Error("offline")];
  const st = new CocalcProjectStore({ files: p.files, session: session(), path, env: clock().env });
  const ph = await st.load();
  st.close();
  const d = new Drafts({ kv, project: "p1", path, tab: "new", now: () => 0 });
  await kv.put(draftKey("p1", path, "old"), { kind: "draft", time: 0, doc: ph });
  ok(!(await d.offers()).length && !(await d.unconfirmed("rev1")) && await d.clearAll("rev1") === 0
    && !(await kv.get(draftKey("p1", path, "old"))), `#15979: an old ${reason} refusal is hidden and clears`);
}

// #15979: the store must let this notebook reach both draft writes and the next page's offers.
for (const kind of ["draft", "recovery"]) {
  const kv = memKv(), t = await openWithDrafts(kv);
  const code = "**Can't open CSV files?**\n\nTry UTF-8.\nMy notes.";
  const user = { name: "lab1", mode: "python", cells: [{ id: "cocalc-refused", type: "markdown", code }] };
  t.store.markEdited();
  t.store.noteQueued(user);
  if (kind === "recovery") await t.store.save(user);
  await t.drafts.queue;
  t.store.close();
  const next = await openWithDrafts(kv, "next");
  const result = await clears(next.store);
  next.store.close();
  const again = await openWithDrafts(kv, "again");
  const offered = again.offers.at(-1)?.[kind === "draft" ? "drafts" : "recovery"]?.[0]?.entry;
  ok(result === "UNCONFIRMED_RECOVERY" && offered?.kind === kind && offered.doc.cells[0].code === code,
    `#15979: user ${kind} blocks sign-out with UNCONFIRMED_RECOVERY and reopens intact`);
  again.store.close();
}

// R6-1 (#13225, Codex round 6; the harness's seeds 10 and 6): a re-open that can't read the file shows the placeholder.
// Whatever follows, the placeholder is never written: Overwrite, save and Save as copy of it are refused.
//  - gone (seed 10): when the file comes back changed, the question may be asked (Reload then shows the file);
//  - unreadable (seed 6): nothing is asked while it's refused.
for (const how of ["gone", "unreadable"]) {
  const t = await open();
  if (how === "gone") t.p.missing = true; else t.p.fail.versions = [Object.assign(new Error("offline"), { code: "OFFLINE" })];
  const ph = await t.store.load();
  const shownPh = /^cocalc-refused-[0-9a-f]+$/.test(ph.cells[0].id) && /Can't open/.test(ph.cells[0].code) && ["missing", "refused"].includes(t.last().state);
  t.p.missing = false; t.p.edit(nb("x = 3"));
  t.store.markEdited();
  await t.c.advance(CHECK_VISIBLE_MS + 1);
  const asked = !!t.store.asking;
  const why = async (p) => p.then(() => "done", (e) => (e?.refused ? "refused" : String(e?.code ?? e?.message)));
  const ow = await why(t.store.overwrite(ph)), sv = await why(t.store.save(ph)), cp = await why(t.store.saveAsCopy(ph));
  ok(shownPh && (how === "gone" || !asked) && ow === "refused" && sv === "refused" && cp === "refused" && t.p.writes.length === 0 && t.p.text === nb("x = 3"), `R6-1 (${how}): the placeholder is never written: Overwrite, save and Save as copy of it refused` + (how === "unreadable" ? ", and nothing asked while refused" : "") + ": " + JSON.stringify({ shownPh, asked, ow, sv, cp, writes: t.p.writes.length }));
  t.store.close();
}
// R6-3 (#13225, Codex round 6; the harness's seed 285): a question raised by a read begun before the file was shown
// again (here a save's conflict re-read) isn't about a version known now: Reload and Overwrite stay off until a read
// made since succeeds
{
  const t = await open();
  const d2 = structuredClone(t.doc); d2.cells[0].code = "x = 2";
  let let_ = null;
  const read0 = t.p.files.read;
  t.p.files.read = async (...a) => { if (let_) { await let_.p; } return read0(...a); };
  t.p.edit(nb("x = 3"));
  t.store.markEdited();
  let r; let_ = { p: new Promise((ok) => (r = ok)) };
  const sp = t.store.save(d2);
  await t.c.settle();
  const back = await t.store.load(); // (shown again while the conflict's re-read is out)
  const held = let_; let_ = null; r();
  await sp; await t.c.settle();
  const unknownAfter = !!t.store.asking && t.store.lastDisk?.unknown === true && t.store.reload() === null;
  let ow = "done"; await t.store.overwrite(back).catch((e) => { ow = e?.code; });
  await t.c.advance(10);
  const knownAgain = t.store.lastDisk?.unknown !== true && t.store.lastDisk?.text === nb("x = 3");
  ok(!!held && unknownAfter && ow === "CHECKING" && knownAgain && t.p.writes.length === 0, "R6-3: a question from a re-read begun before the return: no Reload or Overwrite until a read made since succeeds, then the version read now: " + JSON.stringify({ unknownAfter, ow, knownAgain }));
  t.store.close();
}
// (the same for the change check's own read: a poll's read begun before the return, answering after it)
{
  const t = await open();
  let let_ = null, r;
  const read0 = t.p.files.read;
  t.p.files.read = async (...a) => { if (let_) { await let_.p; } return read0(...a); };
  t.store.markEdited(); // (an edit not yet saved: a change seen now asks)
  t.p.edit(nb("x = 3"));
  let_ = { p: new Promise((ok) => (r = ok)) };
  const poll = t.store.check();
  await t.c.settle();
  await t.store.load();
  let_ = null; r();
  await poll; await t.c.settle();
  const unknownAfter = !!t.store.asking && t.store.lastDisk?.unknown === true;
  await t.c.advance(10);
  ok(unknownAfter && t.store.lastDisk?.unknown !== true && t.store.lastDisk?.text === nb("x = 3"), "R6-3: a question from a poll's read begun before the return: unknown until read again, then the version read now");
  t.store.close();
}

// (one load at a time: a second load while one is out shares it (one read), and each gets its own copy)
{
  const t = await open();
  const reads = t.p.count("read");
  const [a, b] = await Promise.all([t.store.load(), t.store.load()]);
  ok(t.p.count("read") === reads + 1 && a !== b && a.cells[0].code === b.cells[0].code, "a load while one is out shares it: one read, a copy each");
  t.store.close();
}

// the "Can't open" placeholder is never kept as a draft (noteQueued, or a save of it), so no later page load can offer it
for (const changed of [false, true]) {
  const kv = memKv();
  const t = await openWithDrafts(kv);
  t.p.missing = true;
  const ph = await t.store.load(); // (the file gone: the placeholder, with this page's marker)
  const before = [...kv.m.keys()].filter((k) => !k.includes("session")).length;
  if (changed) t.store.markEdited();
  t.store.noteQueued(ph);
  await t.store.save(ph).catch(() => {});
  await t.c.settle();
  const after = [...kv.m.keys()].filter((k) => !k.includes("session")).length;
  const kept = [...kv.m.values()].some((v) => JSON.stringify(v ?? "").includes("Can't open"));
  ok(/Can't open/.test(ph.cells[0].code) && after === before && !kept && t.store.lastDoc?.cells?.[0]?.code !== ph.cells[0].code, "the placeholder is never kept as a draft, nor as the store's own document: " + JSON.stringify({ before, after, kept }));
  t.p.missing = false;
  t.p.edit(nb("x = 42"));
  ok((await t.store.load()).cells[0].code === "x = 42" && t.store.state === "clean", `queued placeholder: reattach reads the restored file (change event: ${changed})`);
  t.store.close();
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
