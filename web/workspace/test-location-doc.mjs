// ci: web-runner order=494 runner=bun
// A text file of a Files location beside the chat (location-doc.ts), against a stand-in location: edits written on
// the version they started from; a change elsewhere never written over and never lost (Reload theirs, Keep mine, Save
// as new); our own write never taken for someone else's; writes in order, the newest text written; a late read never
// shown over newer text; a failed write said and tried again; Close keeps what couldn't be written as a copy beside it,
// or hands it back where the location takes no new files.
//   bun web/workspace/test-location-doc.mjs
import { LocationDoc } from "./location-doc.ts";

let fails = 0, checks = 0;
const ok = (cond, what, detail) => { checks++; if (!cond) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); } else console.log("ok   " + what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = new TextEncoder(), dec = new TextDecoder();
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");

/** A stand-in location: files by path, a version per write, onChange told on every change (ours too, as a real one). */
function stand(files = {}, o = {}) {
  const f = new Map(Object.entries(files).map(([p, t]) => [p, { bytes: typeof t === "string" ? enc.encode(t) : t, v: 1 }]));
  const subs = new Set();
  let gen = 1;
  const tell = () => { if (L.quiet) return; for (const s of [...subs]) s(); };
  const L = {
    id: "machine:test", label: "Test", kind: "machine", caps: {},
    canWrite: true, quiet: false, fail: null, writeDelay: 0, readDelay: 0, writes: [], creates: [],
    writable() { return L.canWrite; },
    status() { return "online"; },
    onChange(cb) { subs.add(cb); return () => subs.delete(cb); },
    async list() { return []; },
    async read(p) { if (L.readDelay) await sleep(L.readDelay); const x = f.get(p); if (!x) throw Object.assign(new Error(`${p}: no such file`), { code: "missing" }); return { bytes: x.bytes.slice(), version: String(x.v), sha256: await sha(x.bytes) }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: String(f.get(p).v) } : { path: p, missing: true })); },
    async writeIfUnchanged(p, bytes, base) {
      if (L.writeDelay) await sleep(L.writeDelay);
      if (L.fail) { const e = L.fail; throw e; }
      const x = f.get(p);
      if (!x) return { missing: true };
      const now = await sha(x.bytes);
      if (now !== base) return { conflict: true, current: { version: String(x.v), sha256: now } };
      x.bytes = bytes.slice(); x.v = ++gen;
      L.writes.push(dec.decode(bytes));
      tell();
      return { ok: true, version: String(x.v), sha256: await sha(bytes) };
    },
    async create(p, bytes) {
      if (L.fail) throw L.fail;
      if (f.has(p)) throw Object.assign(new Error(`${p} exists`), { code: "exists" });
      f.set(p, { bytes: bytes.slice(), v: ++gen }); L.creates.push(p); tell();
      return { path: p, kind: "file", size: bytes.length, mtime_ms: 0, version: String(gen) };
    },
    async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, async mkdir() { throw new Error("no"); }, async unlink() {},
    // (test helpers: a change made elsewhere)
    async theirs(p, t) { if (t === null) f.delete(p); else { const x = f.get(p); if (x) { x.bytes = enc.encode(t); x.v = ++gen; } else f.set(p, { bytes: enc.encode(t), v: ++gen }); } tell(); },
    now: (p) => (f.has(p) ? dec.decode(f.get(p).bytes) : null),
    poke: () => tell(),
    subs: () => subs.size,
  };
  Object.assign(L, o);
  return L;
}
function open(L, path) {
  const shown = [];
  let states = 0;
  const d = new LocationDoc(L, path, { text: (t) => shown.push(t), state: () => states++ });
  return { d, shown, states: () => states };
}
const until = async (f, ms = 2000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(5); } return false; };

// 1. opened: read and shown, clean
{
  const L = stand({ "/a.md": "hello" });
  const { d, shown } = open(L, "/a.md");
  ok(await until(() => d.state().kind === "clean") && shown.at(-1) === "hello", "opened: its text shown, clean");
  // 2. an edit, saved on the version it started from; our own write is never taken for a change elsewhere
  d.edit("hello world"); await d.save();
  await sleep(20);
  ok(L.now("/a.md") === "hello world" && d.state().kind === "clean" && !d.unsaved(), "an edit written; clean; our own write's change not a conflict", d.state());
  // 3. writes in order, the newest text written; an older save after a newer one writes nothing older
  d.edit("v1"); const p1 = d.save(); d.edit("v2"); const p2 = d.save(); await Promise.all([p1, p2]);
  ok(L.now("/a.md") === "v2" && !L.writes.includes("v1"), "two saves at once: the newest text written, never an older over it", L.writes);
}
// 4. a change elsewhere while clean: read again and shown
{
  const L = stand({ "/b.txt": "one" });
  const { d, shown } = open(L, "/b.txt");
  await until(() => d.state().kind === "clean");
  await L.theirs("/b.txt", "two");
  ok(await until(() => shown.at(-1) === "two") && d.state().kind === "clean", "a change elsewhere with nothing unsaved: shown at once");
}
// 5. a change elsewhere while the person has unsaved text: asked, nothing written over theirs
{
  const L = stand({ "/c.txt": "base" });
  const { d } = open(L, "/c.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine");
  await L.theirs("/c.txt", "theirs");
  ok(await until(() => d.state().kind === "conflict"), "a change elsewhere with unsaved text: the person is asked", d.state());
  await d.save();
  ok(L.now("/c.txt") === "theirs" && d.text() === "mine", "while asked: a save writes nothing over theirs; the person's text kept");
  // 6. Keep mine: written over theirs (on theirs's sha)
  await d.keepMine();
  ok(L.now("/c.txt") === "mine" && d.state().kind === "clean", "Keep mine: the person's text written over theirs", d.state());
}
// 7. a write refused because the file changed under it: nothing written; Reload theirs drops the person's text
{
  const L = stand({ "/d.txt": "start" });
  const { d, shown } = open(L, "/d.txt");
  await until(() => d.state().kind === "clean");
  // (a change elsewhere the page wasn't told of yet: the write itself finds it)
  d.edit("edited");
  // (theirs written without telling (a location that tells late))
  L.quiet = true;
  await L.theirs("/d.txt", "changed-there");
  await d.save();
  ok(d.state().kind === "conflict" && d.state().why === "changed" && L.now("/d.txt") === "changed-there", "a write on a stale version: refused, nothing written, the person asked", d.state());
  await d.reloadTheirs();
  ok(shown.at(-1) === "changed-there" && d.state().kind === "clean" && d.text() === "changed-there", "Reload theirs: the file as it is now, the person's text dropped by their choice");
  L.quiet = false;
}
// 8. Keep mine when a third change lands between the refused write and the click: asked again, the third kept
{
  const L = stand({ "/e.txt": "0" });
  const { d } = open(L, "/e.txt");
  await until(() => d.state().kind === "clean");
  L.quiet = true; // (a location that tells late: the write itself finds the change)
  d.edit("mine");
  await L.theirs("/e.txt", "theirs-1");
  await d.save();
  ok(d.state().kind === "conflict", "a refused write: asked", d.state());
  await L.theirs("/e.txt", "theirs-2"); // (a third change, after the refusal, before the click)
  await d.keepMine();
  ok(L.now("/e.txt") === "theirs-2" && d.state().kind === "conflict", "Keep mine after a third change: refused (it's based on what the refusal saw), asked again, the third kept", { now: L.now("/e.txt"), st: d.state() });
  await d.keepMine();
  ok(L.now("/e.txt") === "mine" && d.state().kind === "clean", "…Keep mine again: written over the version now seen");
  L.quiet = false;
}
// 9. the file went elsewhere while the person had unsaved text: Save as new
{
  const L = stand({ "/f.txt": "x" });
  const { d } = open(L, "/f.txt");
  await until(() => d.state().kind === "clean");
  d.edit("keep me");
  await L.theirs("/f.txt", null);
  ok(await until(() => d.state().kind === "conflict" && d.state().why === "missing"), "the file went, text unsaved: asked (missing)", d.state());
  await d.saveAsNew();
  ok(L.now("/f.txt") === "keep me" && d.state().kind === "clean", "Save as new: the person's text is the file again");
}
// 10. the file went with nothing unsaved: said gone
{
  const L = stand({ "/g.txt": "x" });
  const { d } = open(L, "/g.txt");
  await until(() => d.state().kind === "clean");
  await L.theirs("/g.txt", null);
  ok(await until(() => d.state().kind === "gone"), "the file went, nothing unsaved: said gone", d.state());
}
// 11. a failed write: said, the text kept; Try again writes it
{
  const L = stand({ "/h.txt": "a" });
  const { d } = open(L, "/h.txt");
  await until(() => d.state().kind === "clean");
  L.fail = new Error("offline");
  d.edit("b"); await d.save();
  ok(d.state().kind === "failed" && d.text() === "b" && L.now("/h.txt") === "a", "a failed write: said, the text kept, nothing written", d.state());
  L.fail = null;
  await d.retry();
  ok(L.now("/h.txt") === "b" && d.state().kind === "clean", "Try again: written");
}
// 12. a read that answers after a write is never shown over it
{
  const L = stand({ "/i.txt": "one" });
  const { d, shown } = open(L, "/i.txt");
  await until(() => d.state().kind === "clean");
  L.readDelay = 80;
  await L.theirs("/i.txt", "two"); // (a re-read starts, slow)
  L.readDelay = 0;
  await sleep(5);
  d.edit("three");
  await d.save();
  await sleep(150);
  ok(d.text() === "three" && shown.at(-1) !== "two" && L.now("/i.txt") === "two" && d.state().kind === "conflict", "a slow read never replaces the person's newer text; their write on the old version is refused and they're asked", { shown, text: d.text(), file: L.now("/i.txt"), st: d.state() });
}
// 13. Close: the newest text written first
{
  const L = stand({ "/j.txt": "a" });
  const { d } = open(L, "/j.txt");
  await until(() => d.state().kind === "clean");
  d.edit("typed just before close");
  const kept = await d.close();
  ok(kept === null && L.now("/j.txt") === "typed just before close" && L.subs() === 0, "Close: the newest text written, nothing kept aside, the watch let go");
}
// 14. Close during a conflict: the person's text kept as a copy beside the file, never dropped
{
  const L = stand({ "/k.md": "a" });
  const { d } = open(L, "/k.md");
  await until(() => d.state().kind === "clean");
  d.edit("mine");
  await L.theirs("/k.md", "theirs");
  await until(() => d.state().kind === "conflict");
  const kept = await d.close();
  ok(kept === null && L.now("/k.md (copy)") === null ? L.now("/k (copy).md") === "mine" : false, "Close in a conflict: the person's text kept as name (copy).ext", { kept, creates: L.creates });
  ok(L.now("/k.md") === "theirs", "…theirs untouched");
}
// 15. Close where nothing new can be made: handed back, never dropped
{
  const L = stand({ "/l.txt": "a" });
  const { d } = open(L, "/l.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine");
  await L.theirs("/l.txt", "theirs");
  await until(() => d.state().kind === "conflict");
  L.canWrite = false;
  const kept = await d.close();
  ok(kept?.text === "mine", "Close where no copy can be made: the text handed back to the page (a download)", kept);
  L.canWrite = true;
  const again = await d.close();
  ok(again === null && L.now("/l (copy).txt") === "mine", "…Try again once it can: kept as a copy then (the doc stayed open)", { again, creates: L.creates });
}
// 16. a copy's name never over another file
{
  const L = stand({ "/m.txt": "a", "/m (copy).txt": "older copy" });
  const { d } = open(L, "/m.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine");
  await L.theirs("/m.txt", "theirs");
  await until(() => d.state().kind === "conflict");
  await d.close();
  ok(L.now("/m (copy).txt") === "older copy" && L.now("/m (copy 2).txt") === "mine", "a copy's name: the next free one, never over another", L.creates);
}
// 17. read only: no write ever goes
{
  const L = stand({ "/n.txt": "a" }, { canWrite: false });
  const { d } = open(L, "/n.txt");
  await until(() => d.state().kind === "clean");
  ok(!d.writable(), "a read-only location: not writable");
  d.edit("b"); await d.save();
  ok(L.writes.length === 0 && L.now("/n.txt") === "a", "…a save writes nothing");
}
// 18. not text: said, nothing editable
{
  const L = stand({ "/o.bin": new Uint8Array([0xff, 0xfe, 0x00, 0x81]) });
  const { d } = open(L, "/o.bin");
  ok(await until(() => d.state().kind === "gone") && d.state().why === "not a text file", "not UTF-8: said so, never shown as text", d.state());
}
// 19. a file that isn't there: said
{
  const L = stand({});
  const { d } = open(L, "/nope.txt");
  ok(await until(() => d.state().kind === "gone"), "no such file: said", d.state());
}
// 20. Save as new, taken meanwhile: asked again, never over theirs
{
  const L = stand({ "/p.txt": "x" });
  const { d } = open(L, "/p.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine");
  await L.theirs("/p.txt", null);
  await until(() => d.state().kind === "conflict");
  L.quiet = true; // (theirs makes it again, without the page told)
  await L.theirs("/p.txt", "theirs again");
  await d.saveAsNew();
  ok(L.now("/p.txt") === "theirs again" && d.state().kind === "conflict", "Save as new where the name is taken again: asked, theirs kept", d.state());
  L.quiet = false;
}

// ---- the independent pre-review's cases (each failed before its fix)
// P1: the person types while a change-elsewhere read is on its way: their text is never replaced; asked
{
  const L = stand({ "/p1.txt": "base" });
  const { d, shown } = open(L, "/p1.txt");
  await until(() => d.state().kind === "clean");
  L.readDelay = 100;
  await L.theirs("/p1.txt", "theirs"); // (a notice: versions, then a slow read)
  await sleep(20);
  d.edit("base + my typing"); // (typed; the debounce not fired yet)
  await sleep(200);
  ok(d.text() === "base + my typing" && shown.at(-1) !== "theirs" && d.state().kind === "conflict", "P1: typing during a re-read: the person's text kept, never replaced by theirs; asked", { text: d.text(), shown: shown.at(-1), st: d.state() });
  L.readDelay = 0;
  await d.keepMine();
  ok(L.now("/p1.txt") === "base + my typing", "…Keep mine then writes it");
}
// P2: Keep mine fails (offline), then any change notice: the person's text never read over; close keeps it
{
  const L = stand({ "/p2.txt": "base" });
  const { d, shown } = open(L, "/p2.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine");
  await L.theirs("/p2.txt", "theirs");
  await until(() => d.state().kind === "conflict");
  L.fail = new Error("offline");
  await d.keepMine();
  ok(d.unsaved() && d.state().kind === "conflict" && /offline/.test(d.failedChoice ?? ""), "P2: a failed Keep mine: still asked, the person's text unsaved, why said", { st: d.state(), why: d.failedChoice });
  L.fail = null;
  await L.theirs("/p2.txt", "theirs2");
  await sleep(50);
  ok(d.text() === "mine" && shown.at(-1) !== "theirs2", "…a change notice after it: their text never read over", { text: d.text(), shown: shown.at(-1) });
  const kept = await d.close();
  ok(kept === null && L.now("/p2 (copy).txt") === "mine", "…Close keeps it as a copy", { kept, creates: L.creates });
}
// P3: a versions() answer from before our own write: never a false conflict
{
  const L = stand({ "/p3.txt": "base" });
  const { d } = open(L, "/p3.txt");
  await until(() => d.state().kind === "clean");
  const realV = L.versions.bind(L);
  L.versions = async (ps) => { const r = await realV(ps); await sleep(100); return r; };
  await L.theirs("/p3.txt", "base"); // (a notice; its versions answer, slow, is from before what follows)
  await sleep(10);
  ok(await until(() => d.state().kind === "clean", 500), "P3 (setup): the base's own text again read in");
  d.edit("mine"); await d.save();
  d.edit("mine more");
  await sleep(250);
  ok(d.state().kind !== "conflict" && L.now("/p3.txt") === "mine", "P3: an answer from before our write: no false conflict, our write stands", { st: d.state(), file: L.now("/p3.txt") });
}
// P4: Keep mine in flight while the debounced save fires: one line, no false conflict, the newest text written
{
  const L = stand({ "/p4.txt": "base" });
  const { d } = open(L, "/p4.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine"); await L.theirs("/p4.txt", "theirs"); await until(() => d.state().kind === "conflict");
  L.writeDelay = 50;
  const k = d.keepMine(); await sleep(5);
  d.edit("mine+typed"); const sv = d.save();
  await Promise.all([k, sv]); await sleep(150);
  ok(d.state().kind === "clean" && L.now("/p4.txt") === "mine+typed", "P4: Keep mine with a save right behind it: written in order, the newest text, no false conflict", { st: d.state(), file: L.now("/p4.txt") });
  L.writeDelay = 0;
}
// P5: Reload theirs while the location is unreachable: away, not gone; back when it is
{
  const L = stand({ "/p5.txt": "base" });
  const { d, shown } = open(L, "/p5.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine"); await L.theirs("/p5.txt", "theirs"); await until(() => d.state().kind === "conflict");
  const r = L.read; L.read = async () => { throw new Error("offline"); };
  await d.reloadTheirs();
  ok(d.state().kind === "away" && /offline/.test(d.state().why), "P5: Reload theirs while unreachable: said away (not gone), why given", d.state());
  L.read = r; await L.theirs("/p5.txt", "theirs2");
  // (the Reload never happened, so the person's text is still theirs: asked again, never dropped behind their back)
  ok(await until(() => d.state().kind === "conflict") && d.text() === "mine", "…the location back (a change told): asked again, their text kept", { st: d.state(), text: d.text() });
  await d.reloadTheirs();
  ok(d.state().kind === "clean" && shown.at(-1) === "theirs2", "…Reload theirs now: the file shown", { st: d.state(), shown: shown.at(-1) });
}
// P5b: the first read while unreachable: away, then read on Try again
{
  const L = stand({ "/p5b.txt": "hi" });
  const r = L.read; L.read = async () => { throw new Error("offline"); };
  const { d, shown } = open(L, "/p5b.txt");
  ok(await until(() => d.state().kind === "away"), "P5b: opened while unreachable: away, not gone", d.state());
  L.read = r;
  await d.retry();
  ok(d.state().kind === "clean" && shown.at(-1) === "hi", "…Try again: read and shown");
}
// close bounded: a location that never answers a create never holds Close forever; the text handed back
{
  const L = stand({ "/q.txt": "a" });
  const { d } = open(L, "/q.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine"); await L.theirs("/q.txt", "theirs"); await until(() => d.state().kind === "conflict");
  L.create = () => new Promise(() => {}); // (never answers)
  const t0 = Date.now();
  const kept = await d.close();
  ok(kept?.text === "mine" && Date.now() - t0 < 15_000, "a hung create: Close ends within bounds, the text handed back", { kept, ms: Date.now() - t0 });
}
// restore: unsaved text kept across a page reload, on the same base: written; on another: asked
{
  const L = stand({ "/r.txt": "base" });
  const { d } = open(L, "/r.txt");
  await until(() => d.state().kind === "clean");
  const sha0 = d.baseSha();
  d.dispose();
  const a = open(L, "/r.txt");
  await a.d.restore("restored typing", sha0);
  await sleep(20);
  ok(L.now("/r.txt") === "restored typing" && a.d.state().kind === "clean", "restore on the same base: the kept text written");
  await L.theirs("/r.txt", "theirs");
  a.d.dispose();
  const b = open(L, "/r.txt");
  await b.d.restore("my old typing", sha0);
  ok(b.d.state().kind === "conflict" && b.d.text() === "my old typing" && L.now("/r.txt") === "theirs", "restore on another base: asked, theirs untouched, the kept text shown");
}

// a refusal when a change is looked at (a permission taken away): said (away), never "gone"; read again once it can be,
// the file's text now shown
{
  const L = stand({ "/p.txt": "abc" });
  const { d, shown } = open(L, "/p.txt");
  await until(() => d.state().kind === "clean");
  const realVersions = L.versions;
  L.versions = async () => { throw Object.assign(new Error("permission denied"), { code: "denied" }); };
  await L.theirs("/p.txt", "abc");
  ok(await until(() => d.state().kind === "away") && /permission/.test(d.state().why ?? ""), "a refusal when a change is looked at: away, said (not gone)", d.state());
  L.versions = realVersions;
  await L.theirs("/p.txt", "DEF");
  ok(await until(() => d.state().kind === "clean" && shown.at(-1) === "DEF"), "…and once it can be read: the text now shown, clean", { st: d.state(), shown: shown.at(-1) });
  // (unreachable (offline): nothing changes here)
  L.versions = async () => { throw Object.assign(new Error("not connected"), { code: "offline" }); };
  await L.theirs("/p.txt", "DEF");
  await sleep(30);
  ok(d.state().kind === "clean", "unreachable when a change is looked at: nothing said, still clean", d.state());
  d.dispose();
}

// text typed while away (a refusal), then Try again: never read over it. The file as it was: the text written; changed
// elsewhere meanwhile: asked, the text kept; a change told while away and unsaved, the file as it was: written
{
  const denied = async () => { throw Object.assign(new Error("permission denied"), { code: "denied" }); };
  for (const how of ["unchanged", "changed", "told"]) {
    const L = stand({ "/q.txt": "abc" });
    const { d } = open(L, "/q.txt");
    await until(() => d.state().kind === "clean");
    const realVersions = L.versions;
    L.versions = denied;
    L.poke();
    await until(() => d.state().kind === "away");
    d.edit("abc mine"); await d.save();
    L.versions = realVersions;
    if (how === "changed") { L.quiet = true; await L.theirs("/q.txt", "DEF"); L.quiet = false; }
    if (how === "told") L.poke(); else await d.retry();
    await sleep(30);
    if (how === "changed") ok(d.state().kind === "conflict" && d.text() === "abc mine" && L.now("/q.txt") === "DEF", "away with text unsaved, the file changed meanwhile, Try again: asked, the text kept, theirs untouched", { st: d.state(), text: d.text(), file: L.now("/q.txt") });
    else ok(await until(() => L.now("/q.txt") === "abc mine" && d.state().kind === "clean"), `away with text unsaved, the file as it was, ${how === "told" ? "a change told" : "Try again"}: the text written`, { st: d.state(), file: L.now("/q.txt") });
    d.dispose();
  }
}

console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} passed`);
process.exit(fails ? 1 : 0);
