// ci: web-runner order=494 runner=bun
// A text file of a Files location beside the chat (location-doc.ts), against a stand-in location: edits written on
// the version they started from; a change elsewhere never written over and never lost (Reload theirs, Keep mine, Save
// as new); our own write never taken for someone else's; writes in order, the newest text written; a late read never
// shown over newer text; a failed write said and tried again; Close keeps what couldn't be written as a copy beside it,
// or hands it back where the location takes no new files.
//   bun web/workspace/test-location-doc.mjs
import { Worker } from "node:worker_threads";
import { LocationDoc } from "./location-doc.ts";
import { mergeText, resolveText } from "./review/merge3.ts";
import { placesIn } from "./text-place.ts";
import { followed } from "./followed-file.ts";
import { joinTexts } from "./merge-both.ts";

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
      const v = x.v, now = await sha(x.bytes);
      if (now !== base) return { conflict: true, current: { version: String(x.v), sha256: now } };
      // (moved, or written by another, while that was read: refused, as a real one does)
      if (f.get(p) !== x || x.v !== v) { const y = f.get(p); return y ? { conflict: true, current: { version: String(y.v), sha256: await sha(y.bytes) } } : { missing: true }; }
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
    async cut(p, t, n) { const x = f.get(p); x.bytes = enc.encode(t).slice(0, n); x.v = ++gen; tell(); },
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
  ok(/^\/k\.md: your last changes weren't saved there; they're kept as \/k \(copy\)\.md\.$/.test(d.keptSay?.text ?? d.keptSay ?? "") && (d.keptSay?.as ?? "/k (copy).md") === "/k (copy).md", "…said, with the copy's name", d.keptSay);
  ok(kept === null && L.now("/k.md (copy)") === null ? L.now("/k (copy).md") === "mine" : false, "Close in a conflict: the person's text kept as name (copy).ext", { kept, creates: L.creates });
  ok(L.now("/k.md") === "theirs", "…theirs untouched");
}
// 14b. a write still going past the close's bound, a copy made meanwhile: what's said is so once the copy is there
for (const [what, writeMs, copy, want, kept] of [
  ["it landed while the copy was made", 120, 200, /^\/n\.txt: your last changes are saved; there's a copy of them too, \/n \(copy\)\.txt\.$/, null],
  ["it's still going", 600, 0, /may not be saved there; they're kept as \/n \(copy\)\.txt\.$/, null],
  ["it landed, and no copy could be made", 120, "no", /^$/, null],
  ["it's still going, and no copy could be made", 600, "no", /^$/, "mine"],
]) {
  const L = stand({ "/n.txt": "a" }, { writeDelay: writeMs }), create = L.create;
  L.create = async (...a) => { await sleep(copy === "no" ? 200 : copy); if (copy === "no") throw new Error("full"); return create(...a); };
  const { d } = open(L, "/n.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine");
  const r = await d.close(50), said = d.keptSay?.text ?? d.keptSay ?? "";
  await sleep(writeMs === 600 ? 700 : 50);
  ok(want.test(said) && (r?.text ?? null) === kept && L.now("/n.txt") === "mine", `closed with a slow write: ${what}`, { said, r, creates: L.creates });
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
// 15b. a view that merges: a change elsewhere in another place than the unsaved text: both kept, nothing asked; in the same
//      place: asked, as ever
{
  const merge = (b, m, t) => { const r = mergeText(b, m, t); return r.conflicts ? null : resolveText(r, {}); };
  const L = stand({ "/mg.txt": "one\ntwo\nthree\n" }), shown = [];
  const d = new LocationDoc(L, "/mg.txt", { text: (t) => shown.push(t), state: () => {}, merge });
  await until(() => d.state().kind === "clean");
  d.edit("one, mine\ntwo\nthree\n");
  await L.theirs("/mg.txt", "one\ntwo\nthree\nfour\n");
  const both = "one, mine\ntwo\nthree\nfour\n";
  ok(await until(() => L.now("/mg.txt") === both && d.state().kind === "clean") && shown.at(-1) === both, "merged: told of a change in another place, both kept, shown and written", { file: L.now("/mg.txt"), st: d.state() });
  // (found only by the save)
  L.quiet = true;
  await L.theirs("/mg.txt", both.replace("three", "3"));
  L.quiet = false;
  d.edit("one, mine too\ntwo\nthree\nfour\n");
  await d.save();
  ok(await until(() => L.now("/mg.txt") === "one, mine too\ntwo\n3\nfour\n" && d.state().kind === "clean"), "merged: a change only the save met, too", { file: L.now("/mg.txt"), st: d.state() });
  d.edit("one, again\ntwo\n3\nfour\n");
  await L.theirs("/mg.txt", "one, theirs\ntwo\n3\nfour\n");
  ok(await until(() => d.state().kind === "conflict") && L.now("/mg.txt") === "one, theirs\ntwo\n3\nfour\n" && d.text() === "one, again\ntwo\n3\nfour\n", "the same line changed on both sides: asked, theirs untouched, the person's text kept", d.state());
  d.dispose();
}
// 15c. a view that merges, and a write that landed without its answer: what's there may have in it what the person has
//      undone since, so with another's change there too they're asked, nothing merged
{
  const merge = (b, m, t) => { const r = mergeText(b, m, t); return r.conflicts ? null : resolveText(r, {}); };
  const now = "A\nb\nC\nd\ne\n", near = "A\nB\nc\nd\ne\n";
  for (const [what, mine, told, theirs] of [["and more typed", "a\nb\nc\nd\nE\n", false, now], ["and more typed, told of theirs", "a\nb\nc\nd\nE\n", true, now], ["nothing else typed", "a\nb\nc\nd\ne\n", false, now], ["nothing else typed, theirs on the next line", "a\nb\nc\nd\ne\n", false, near], ["nothing else typed, told of it on the next line", "a\nb\nc\nd\ne\n", true, near]]) {
    const L = stand({ "/un.txt": "a\nb\nc\nd\ne\n" }), write = L.writeIfUnchanged, shown = [];
    const d = new LocationDoc(L, "/un.txt", { text: (t) => shown.push(t), state: () => {}, merge });
    await until(() => d.state().kind === "clean");
    L.quiet = true;
    L.writeIfUnchanged = async (...a) => { await write(...a); throw Object.assign(new Error("no answer"), { code: "offline" }); };
    d.edit("A\nb\nc\nd\ne\n"); await d.save();
    L.writeIfUnchanged = write;
    d.edit(mine);
    L.quiet = !told;
    await L.theirs("/un.txt", theirs);
    L.quiet = false;
    if (!told) await d.save();
    ok(await until(() => d.state().kind === "conflict") && L.now("/un.txt") === theirs && d.text() === mine && shown.length === 1, `an unanswered write undone since (${what}), and theirs beside it: asked, what was undone isn't brought back`, { st: d.state(), file: L.now("/un.txt"), text: d.text() });
    // (their text is in no file: kept as any that couldn't be saved; the place connected again first, once, reads it anew)
    if (told) { await d.connect({ ...L, id: "machine:test" }); await sleep(20); }
    const asks = d.unsaved() && d.state().kind === "conflict", r = await d.close();
    ok(asks && r === null && L.now("/un (copy).txt") === mine && L.now("/un.txt") === theirs, `…and closed then (${what}): kept as a copy, theirs untouched`, { asks, r, copy: L.now("/un (copy).txt"), creates: L.creates });
  }
  // (…answered: Keep mine writes it, Reload theirs drops it, and it's saved then)
  for (const keep of [true, false]) {
    const L = stand({ "/un.txt": "a\nb\nc\n" }), write = L.writeIfUnchanged;
    const d = new LocationDoc(L, "/un.txt", { text: () => {}, state: () => {}, merge });
    await until(() => d.state().kind === "clean");
    L.quiet = true;
    L.writeIfUnchanged = async (...a) => { await write(...a); throw Object.assign(new Error("no answer"), { code: "offline" }); };
    d.edit("A\nb\nc\n"); await d.save(); L.writeIfUnchanged = write; d.edit("a\nb\nc\n");
    await L.theirs("/un.txt", "A\nb\nC\n"); L.quiet = false; await d.save();
    await until(() => d.state().kind === "conflict");
    await (keep ? d.keepMine() : d.reloadTheirs());
    const want = keep ? "a\nb\nc\n" : "A\nb\nC\n";
    ok(d.state().kind === "clean" && !d.unsaved() && L.now("/un.txt") === want && d.text() === want && (await d.close()) === null && !L.creates.length, `…${keep ? "Keep mine writes" : "Reload theirs drops"} what was undone: saved, no copy at its close`, { st: d.state(), file: L.now("/un.txt"), creates: L.creates });
  }
}
// 15d. while an input method composes in the view, no text is given to it; what came meanwhile is once it's done
{
  const merge = (b, m, t) => { const r = mergeText(b, m, t); return r.conflicts ? null : resolveText(r, {}); };
  const L = stand({ "/im.txt": "one\ntwo\nthree\n" }), shown = [];
  let composing = false;
  const d = new LocationDoc(L, "/im.txt", { text: (t) => shown.push(t), state: () => {}, merge, composing: () => composing });
  await until(() => d.state().kind === "clean");
  composing = true;
  d.edit("one\ntwo\nthree ni\n");
  await L.theirs("/im.txt", "1\ntwo\nthree\n");
  await d.save(); // (the save that waited for a pause meets it too)
  await sleep(30);
  const during = [shown.length, L.now("/im.txt"), d.text(), d.state().kind];
  d.edit("one\ntwo\nthree 你\n"); composing = false; d.lookAgain();
  ok(await until(() => L.now("/im.txt") === "1\ntwo\nthree 你\n" && d.state().kind === "clean") && shown.at(-1) === "1\ntwo\nthree 你\n" && during.join("|") === ["1", "1\ntwo\nthree\n", "one\ntwo\nthree ni\n", "saving"].join("|"), "a change elsewhere while an input method composes: merged and shown once it's done", { during, file: L.now("/im.txt"), shown });
  composing = true;
  await L.theirs("/im.txt", "1\n2\nthree 你\n"); await sleep(20);
  const held = shown.length;
  composing = false; d.lookAgain();
  ok(await until(() => shown.at(-1) === "1\n2\nthree 你\n") && held === 2, "…so is one with nothing unsaved", { held, shown });
  d.dispose();
}
// 15e. where the caret and a selection are in a text changed elsewhere (| the caret, [ ] a selection)
{
  const caret = (a, b) => { const k = a.indexOf("|"), at = placesIn(a.replace("|", ""), b).at(k); return b.slice(0, at) + "|" + b.slice(at); };
  const range = (a, b) => { const s = a.indexOf("["), e = a.indexOf("]") - 1, r = placesIn(a.replace(/[[\]]/g, ""), b).range(s, e); return b.slice(0, r[0]) + "[" + b.slice(...r) + "]" + b.slice(r[1]); };
  for (const [f, what, a, want] of [
    [caret, "beside a name that stays, all around it changed", "x=foo|+y", "total=foo|+bar"],
    [caret, "within a name", "x=fo|o+y", "total=fo|o+bar"],
    [caret, "at the start of a line that changed, a line put in above", "|x = 1\ny = 2\n", "import os\n|x = 5\ny = 2\n"],
    [caret, "…and its first name with it", "|x = 1\ny = 2\n", "import os\n|z = 5\ny = 2\n"],
    [caret, "…before its first word", "def f():\n    |a(1)\n", "def f():\n    b(2)\n    |a(3)\n"],
    [caret, "…in the middle of the text, two lines", "a\n|x = 1\n", "a\nb\nc\n|x = 2\n"],
    [caret, "…that begins as the next one does", "|import a1\n", "import os\n|import a2\n"],
    [caret, "at the end of a line, one put in below", "x = 1|\n", "y = 1|\nz = 2\n"],
    [caret, "at the text's end, a line added after it", "a\nb|", "a\nb|\nc"],
    [caret, "in a word put into two lines", "one two thr|ee four", "one two\nthr|ee five"],
    [range, "words put in before it", "pick [one] now", "pick just [one] now"],
    [range, "words put in after it", "pick [one] now", "pick [one] only now"],
    [range, "words put in within it", "pick [one now]", "pick [one just now]"],
    [range, "words taken out within it", "pick [one just now] here", "pick [one now] here"],
    [range, "a line put in above that begins the same", "[import a1]\n", "import os\n[import a1]\n"],
    [range, "a line put in below that begins the same", "[import a1]\n", "[import a1]\nimport a12\n"],
    [range, "lines put in above it and below: a caret", "a\n[b]\nc\n", "a\nx\nb[]\ny\nc\n"],
    [range, "a name, another that begins with it in its place: a caret", "plot([x], x_fit)", "plot(x_fit, x[])"],
    [range, "a line, one that begins with it in its place: a caret", "[import sys]\nimport sysconfig\n", "import sysconfig\nimport sys[]\n"],
    [range, "a word, its line below another now: a caret", "[import] a\nimport b\n", "import b\nimport[] a\n"],
    [range, "a line of the same put in beside it: a caret", "[b]\n", "b[]\nb\n"],
    [range, "signs put in around it: a caret", "f([x])", "f(g(x[]), y)"],
    [range, "its line's start, a line put in above and its end changed: a caret", "[x] = 1\n", "import os\nx[] = 2\n"],
    [range, "two lines, the next one between them now: a caret", "[alpha\nbeta]\ngamma\n", "alpha\ngamma\nbeta[]\n"],
    [range, "two of three, reordered: a caret", "f([red, green], blue)", "f(green[], red, blue)"],
    [range, "one of three, reordered: a caret", "f([red], green, blue)", "f(green, red[], blue)"],
    [caret, "after a name that moved in its line", "total = price| * count", "total = base + price|"],
    [caret, "in a name that moved in its line", "total = pr|ice * count", "total = base + pr|ice"],
    [caret, "after a name now the last of more", "f(a, bb|)", "f(x + y, z - 1, bb|)"],
    [caret, "after a name whose two sides were swapped", "total = quantity*price| + tax", "total = price|*quantity + tax"],
    [caret, "in it", "total = quantity*pr|ice + tax", "total = pr|ice*quantity + tax"],
    [caret, "before it", "total = quantity*|price + tax", "total = |price*quantity + tax"],
    [caret, "…its line one of two that are alike", "a = quantity*price|\nb = quantity*price\n", "a = price|*quantity\nb = price*quantity\n"],
    [caret, "a name there twice now: where the rest of its line is", "x = a*price|", "x = price*a*price|"],
    [caret, "a value that another line has now: with its line", "x = 1|\ny = 2\n", "x = 5|\ny = 1\n"],
    [caret, "in a line that went below another", "x = o|ne\ny = two\n", "y = two\nx = o|ne\n"],
    [range, "whose two sides were swapped: a caret", "total = quantity*[price] + tax", "total = price[]*quantity + tax"],
    [range, "both of them, swapped: a caret", "total = [quantity*price] + tax", "total = price[]*quantity + tax"],
    [range, "two names with another between them now", "[a, b], c", "a, c, b[]"],
    [range, "its line's start, words put in before it", "[read]()\n", "data.[read]()\n"],
    [range, "…and a line above: a caret", "[read]()\n", "import data\ndata.read[]()\n"],
    [range, "a part of it changed, and a line elsewhere: a caret", "x = 1\n[one two]\n", "x = 2\none three two[]\n"],
    [range, "its first word replaced: a caret after it all", "pick [one now] here", "pick two now[] here"],
    [range, "its last word replaced", "pick [one now] here", "pick one then[] here"],
    [range, "all of it replaced: a caret after that", "pick [one] now", "pick two[] now"],
    [range, "taken out", "pick [one ]now", "pick []now"],
  ]) { const got = f(a, want.replace(/[|[\]]/g, "")); ok(got === want, `where it is then, ${f === caret ? "the caret" : "a selection"}: ${what}`, { got, want }); }
}
// 15f. …at random: a caret after a word that's there still is after it
{
  let seed = 11;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; }, bad = [], N = 4000;
  let kept = 0;
  const word = (from, k) => [0, 1, 2].map((p) => String.fromCharCode(from + (Math.floor(k / 12 ** p) % 12))).join("") + String.fromCharCode(from + (k % 7));
  for (let r = 0; r < N && bad.length < 3; r++) {
    // (each word once: the first text's of a-l, those put in of N-Y; signs, spaces and lines' ends as they fall)
    const gap = () => [" ", " ", " ", "\n", "\n\n", " + ", ".", ", "][rnd(8)], n = 3 + rnd(14), W = Array.from({ length: n }, (_, i) => word(97, i * 5 + 1)), G = W.map(gap);
    const place = []; let a = "";
    W.forEach((w, i) => { place.push(a.length); a += w + G[i]; });
    let put = 0, b = "";
    const some = () => word(78, put++), out = W.map((w, i) => {
      const x = rnd(9);
      return (rnd(6) ? "" : some() + gap()) + (x === 0 ? "" : x === 1 ? some() + gap() : w + (rnd(8) ? G[i] : gap()));
    });
    b = out.join("");
    const at = placesIn(a, b);
    W.forEach((w, i) => { const k = b.indexOf(w); if (k < 0) return; kept++; if (at.at(place[i] + w.length) !== k + w.length) bad.push(["caret", a, b, w, at.at(place[i] + w.length)]); });
  }
  ok(!bad.length && kept > N, `${N} texts changed at random: a caret after a word that's there still is after it`, { kept, bad });
}
// 15g. …the words of a line in another order, some twice, some gone, some new: in a word that's there once the caret stays at
//      its letter
{
  let seed = 23;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; }, bad = [], N = 4000;
  const of = (from) => (k) => [k % 12, Math.floor(k / 12) % 12, (k * 7) % 12, (k * 5) % 12].map((x) => String.fromCharCode(from + x)).join(""), old = of(97), fresh = of(78);
  let moved = 0;
  for (let r = 0; r < N && bad.length < 3; r++) {
    const op = () => ["*", " * ", " + ", " ", ", ", " - ", ".", "/"][rnd(8)], L = 1 + rnd(3), W = [];
    let a = "", b = "", put = 0;
    for (let l = 0; l < L; l++) {
      const its = Array.from({ length: 2 + rnd(6) }, () => { const w = old(W.length); W.push({ w, k: 0, l }); return W.at(-1); }), ops = its.map(op);
      const line = (ws, f) => ws.map((w, i) => (f(w, i), w) + (i < ws.length - 1 ? ops[i % ops.length] : "")).join("");
      let k = a.length;
      a += its.map((x, i) => { x.k = k; const t = x.w + (i < its.length - 1 ? ops[i] : ""); k += t.length; return t; }).join("") + "\n";
      // (swapped, moved, or all of them shuffled; one twice, taken out, or put in)
      const now = its.map((x) => x.w), take = () => now.splice(rnd(now.length), 1)[0];
      for (let n = rnd(3); n; n--) now.splice(rnd(now.length), 0, take());
      if (!rnd(4)) { const i = rnd(now.length), j = rnd(now.length); [now[i], now[j]] = [now[j], now[i]]; }
      if (!rnd(6)) for (let i = now.length - 1; i > 0; i--) { const j = rnd(i + 1); [now[i], now[j]] = [now[j], now[i]]; }
      if (!rnd(5)) now.splice(rnd(now.length + 1), 0, now[rnd(now.length)]);
      if (!rnd(5) && now.length > 1) take();
      if (!rnd(4)) now.splice(rnd(now.length + 1), 0, fresh(put++));
      if (!rnd(8)) b += fresh(put++) + " = " + fresh(put++) + "\n";
      b += line(now, () => {}) + "\n";
    }
    const at = placesIn(a, b);
    for (const x of W) {
      const k = b.indexOf(x.w);
      if (k < 0 || b.indexOf(x.w, k + 1) >= 0) continue;
      moved++;
      const got = [0, 1, 2, 3, 4].map((o) => at.at(x.k + o) - k);
      if (got.join() !== "0,1,2,3,4") bad.push(["left its word", a, b, x.w, got]);
    }
  }
  ok(!bad.length && moved > 2 * N, `${N} texts with their words in another order: the caret stays with its word`, { moved, bad });
}
// 15h. a selection after changes elsewhere, each name and each line followed by an identity of its own (not by its text;
//      two lines whose names changed places are others than before):
//      what's selected then has nothing that was there and wasn't selected, and leaves out nothing that was. Many names
//      begin or end as another does. A change in other lines on one side of it leaves it
{
  let seed = 37, uid = 0;
  const rnd = (n) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) % n; }, pick = (l) => l[rnd(l.length)];
  const bad = [], N = 40000, seen = { same: 0, inside: 0, none: 0, beside: 0 }, stems = ["x", "a", "fit", "sys", "config", "os"];
  for (let r = 0; r < N && bad.length < 3; r++) {
    const used = new Set();
    // (each name once in a text, ever)
    const name = () => { for (let k = 0; ; k++) { let t = pick(stems); for (let n = rnd(3) + (k >> 3); n > 0; n--) t = pick([t + "_" + pick(stems), pick(stems) + "_" + t, t + pick(stems), t + rnd(10)]); if (!used.has(t)) { used.add(t); return { id: ++uid, t }; } } };
    const say = (t) => ({ id: ++uid, t, sign: true });
    const line = () => ({ id: ++uid, p: pick([() => [say("import "), name()], () => [say("import "), name()], () => [name(), say(" = plot("), name(), say(", "), name(), say(")")], () => [name(), say(", "), name(), say(", "), name()], () => [say("return "), name(), say("*"), name()], () => []])() });
    const text = (doc, last) => { let t = ""; const at = []; doc.forEach((l, i) => { l.p.forEach((x, j) => { for (let k = 0; k < x.t.length; k++) at.push(/\w/.test(x.t[k]) ? [(x.sign ? "s" : "n") + x.id, k] : null); t += x.t; }); if (i < doc.length - 1 || last) { t += "\n"; at.push(null); } }); return [t, at.map((x) => x && x.join(":")), at.map((x) => x?.[0])]; };
    let doc = Array.from({ length: 1 + rnd(6) }, line);
    const last = !!rnd(3), was = doc, [a, ida, oa] = text(doc, last);
    const names = (d) => d.flatMap((l, i) => l.p.flatMap((x, j) => (x.sign ? [] : [[i, j]]))), touched = [];
    const ops = 1 + rnd(3);
    for (let c = 0; c < ops; c++) {
      doc = doc.map((l) => ({ ...l, p: [...l.p] }));
      const i = rnd(doc.length), how = rnd(9), its = names(doc);
      if (how < 2) { const l = doc.splice(i, 1 + rnd(2)), k = rnd(doc.length + 1); doc.splice(k, 0, ...l); touched.push("moved"); }
      else if (how === 2) { const k = rnd(doc.length + 1); doc.splice(k, 0, line()); touched.push(["put", doc[k].id]); }
      else if (how === 3 && doc.length > 1) touched.push(["gone", doc.splice(i, 1)[0].id]);
      else if (how < 6 && its.length > 1) { const [i1, j1] = pick(its), here = its.filter(([x]) => how === 4 || x === i1), [i2, j2] = pick(here); [doc[i1].p[j1], doc[i2].p[j2]] = [doc[i2].p[j2], doc[i1].p[j1]]; if (i1 !== i2) for (const x of [i1, i2]) doc[x] = { id: ++uid, p: doc[x].p.map((y) => (y.sign ? say(y.t) : y)) }; touched.push("swapped"); }
      else if (how === 6 && its.length) { const [i1, j1] = pick(its); doc[i1].p[j1] = name(); touched.push(["named", doc[i1].id]); }
      else if (how === 7 && its.length) { const [i1, j1] = pick(its); doc[i1].p.splice(j1, 0, name(), say(", ")); touched.push(["named", doc[i1].id]); }
      else if (its.length) { const [i1, j1] = pick(its); doc[i1].p.splice(j1, 1); touched.push(["named", doc[i1].id]); }
    }
    const [b, idb, ob] = text(doc, last), s = rnd(a.length), e = Math.min(a.length, s + 1 + rnd(pick([4, 12, 40])));
    if (s >= e) continue;
    const [p, q] = placesIn(a, b).range(s, e), sel = new Set(ida.slice(s, e).filter(Boolean)), now = new Set(idb.slice(p, q).filter(Boolean)), all = new Set(ida.filter(Boolean)), still = new Set(idb.filter(Boolean));
    if (p === q) seen.none++;
    else {
      seen[b.slice(p, q) === a.slice(s, e) ? "same" : "inside"]++;
      if ([...now].some((x) => all.has(x) && !sel.has(x))) bad.push(["more than was selected", a, b, a.slice(s, e), b.slice(p, q)]);
      if ([...sel].some((x) => still.has(x) && !now.has(x))) bad.push(["less than was selected", a, b, a.slice(s, e), b.slice(p, q)]);
    }
    // (one change, in a line that has nothing of the selection; each line with its end;
    //  not a blank one, which could be any beside it)
    const t = touched[0], l = was.findIndex((x) => x.id === t?.[1]), k = l < 0 ? -1 : text(was.slice(0, l), true)[0].length;
    if (last && ops === 1 && Array.isArray(t) && (l < 0 ? doc.find((x) => x.id === t[1])?.p : was[l].p)?.length && oa.slice(s, e).some((x) => x?.[0] === "n") && (l < 0 ? t[0] === "put" : e <= k || s > k + text([was[l]], false)[0].length)) {
      seen.beside++;
      const inside = l < 0 && ((x) => x > s && x < e)(text(doc.slice(0, doc.findIndex((x) => x.id === t[1])), true)[0].length);
      if (!inside && b.slice(p, q) !== a.slice(s, e)) bad.push(["let go", a, b, a.slice(s, e), b.slice(p, q)]);
    }
  }
  ok(!bad.length && seen.same > N / 5 && seen.inside > N / 100 && seen.none > N / 5 && seen.beside > N / 25, `${N} selections, the names and lines of the text followed by identity: nothing more is selected after a change, and nothing less, or nothing at all`, { ...seen, bad });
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
// P6 (#21554 r1-27): typing while Reload theirs is on its way is newer than the choice: kept, and asked
{
  const L = stand({ "/p6.txt": "base" });
  const { d, shown } = open(L, "/p6.txt");
  await until(() => d.state().kind === "clean");
  d.edit("mine"); await L.theirs("/p6.txt", "theirs"); await until(() => d.state().kind === "conflict");
  L.readDelay = 60;
  const reload = d.reloadTheirs();
  await sleep(10);
  d.edit("typed after the choice");
  await reload; L.readDelay = 0;
  ok(d.text() === "typed after the choice" && d.state().kind === "conflict" && shown.at(-1) !== "theirs", "P6: typing while Reload theirs is on its way: the typing kept, asked (never replaced by theirs, never marked clean)", { st: d.state(), text: d.text(), shown: shown.at(-1) });
}
// P6b (#21554 r1-27): typing after a read failed (away), then Try again: the typing kept, asked
{
  const L = stand({ "/p6b.txt": "base" });
  const { d, shown } = open(L, "/p6b.txt");
  await until(() => d.state().kind === "clean");
  const r = L.read; L.read = async () => { throw new Error("offline"); };
  await L.theirs("/p6b.txt", "theirs");
  await until(() => d.state().kind === "away");
  d.edit("typed while away");
  L.read = r;
  await d.retry();
  ok(d.text() === "typed while away" && d.unsaved() && d.state().kind === "conflict" && shown.at(-1) !== "theirs", "P6b: typing after a failed read, then Try again: the typing kept, asked (never replaced, never clean)", { st: d.state(), text: d.text(), shown: shown.at(-1) });
}
// P7 (#21554 r1-28): a save on its way, the person undoes back to the file's text, then closes: the file ends as shown
{
  const L = stand({ "/p7.txt": "start" });
  const { d } = open(L, "/p7.txt");
  await until(() => d.state().kind === "clean");
  L.writeDelay = 60;
  d.edit("mine"); const s = d.save();
  await sleep(10);
  d.edit("start");
  const kept = await d.close();
  await s; await sleep(100); L.writeDelay = 0;
  ok(kept === null && L.now("/p7.txt") === "start", "P7: undo to the file's text while a save is on its way, then Close: the file has the text shown (start), never the undone one", { kept, file: L.now("/p7.txt"), writes: L.writes });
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

// ---- the location editor's review (#21523): each failed before its fix
// (as the page does: the unsaved text and the version it came from kept on every state, put back when the file opens)
const store = new Map();
function page(L, path) {
  let d;
  const keep = () => { if (!d) return; const k = d.state().kind; if (d.unsaved() || k === "conflict" || k === "failed") store.set(path, { text: d.text(), base: d.baseSha(), sent: d.unanswered?.() ?? null }); else store.delete(path); };
  d = new LocationDoc(L, path, { text() {}, state: keep });
  const b = store.get(path);
  return { d, type: (t) => { d.edit(t); keep(); }, back: b ? d.restore(b.text, b.base, b.sent).then(keep) : Promise.resolve() };
}
const clean = (d) => until(() => d.state().kind === "clean");
const asked = (d, why = "changed") => until(() => d.state().kind === "conflict" && d.state().why === why);
const offline = async () => { throw Object.assign(new Error("offline"), { code: "offline" }); };
// L1: a conflict left open over any number of reloads of the page: theirs never written over, still asked
{
  const L = stand({ "/l1.txt": "base" });
  let p = page(L, "/l1.txt"); await clean(p.d);
  p.type("mine"); await L.theirs("/l1.txt", "theirs"); await asked(p.d);
  const seen = [];
  for (let i = 0; i < 3; i++) { p.d.dispose(); p = page(L, "/l1.txt"); await p.back; await sleep(20); seen.push(p.d.state().kind, p.d.text()); }
  ok(L.now("/l1.txt") === "theirs" && seen.every((x, i) => x === (i % 2 ? "mine" : "conflict")), "L1: a conflict, the page reloaded three times, nothing chosen: theirs untouched, still asked, the person's text kept", { file: L.now("/l1.txt"), seen });
  await p.d.keepMine();
  ok(L.now("/l1.txt") === "mine" && p.d.state().kind === "clean" && !store.has("/l1.txt"), "…then Keep mine: written, nothing kept aside any more", { file: L.now("/l1.txt"), st: p.d.state() });
}
// L2: told of a change, a further one (told or not) before the click: asked again about that one, never written over
for (const told of [false, true]) {
  const L = stand({ "/l2.txt": "base" });
  const { d } = open(L, "/l2.txt"); await clean(d);
  d.edit("mine"); await L.theirs("/l2.txt", "B"); await asked(d); await sleep(20);
  L.quiet = !told; await L.theirs("/l2.txt", "C"); await sleep(20);
  await d.keepMine();
  ok(L.now("/l2.txt") === "C" && d.state().kind === "conflict" && d.text() === "mine" && /again/.test(d.failedChoice ?? ""), `L2: Keep mine after a further change (${told ? "told" : "not told"}): the further change kept, asked again, said why`, { file: L.now("/l2.txt"), st: d.state(), why: d.failedChoice });
  await d.keepMine();
  ok(L.now("/l2.txt") === "mine" && d.state().kind === "clean" && d.failedChoice === null, "…Keep mine again: written over the version asked about", { file: L.now("/l2.txt"), st: d.state() });
}
// L5: unsaved text, the page reloaded while the place can't be reached: kept, over a second reload too; then asked
{
  const L = stand({ "/l5.txt": "base" });
  let p = page(L, "/l5.txt"); await clean(p.d);
  p.type("mine"); await L.theirs("/l5.txt", "theirs"); await asked(p.d);
  const read = L.read; L.read = offline;
  const seen = [];
  for (let i = 0; i < 2; i++) { p.d.dispose(); p = page(L, "/l5.txt"); await p.back; seen.push(p.d.state().kind, p.d.text(), store.get("/l5.txt")?.text, p.d.unsaved()); }
  ok(JSON.stringify(seen) === JSON.stringify(["away", "mine", "mine", true, "away", "mine", "mine", true]), "L5: reloaded twice while the place can't be reached: the person's text shown and kept", seen);
  p.type("mine, more"); // (and typed on while away)
  L.read = read; await p.d.retry();
  ok(p.d.state().kind === "conflict" && p.d.text() === "mine, more" && L.now("/l5.txt") === "theirs", "…reachable again: asked, theirs untouched", { st: p.d.state(), text: p.d.text() });
}
// L5b: the same, the file unchanged meanwhile: the text simply written once it can be reached
{
  const L = stand({ "/l5b.txt": "base" });
  let p = page(L, "/l5b.txt"); await clean(p.d);
  p.type("mine"); p.d.dispose();
  const read = L.read; L.read = offline;
  p = page(L, "/l5b.txt"); await p.back;
  L.read = read; await p.d.retry();
  ok(L.now("/l5b.txt") === "mine" && p.d.state().kind === "clean", "L5b: …the file still the version it came from: written, not asked", { file: L.now("/l5b.txt"), st: p.d.state() });
}
// L5c: reloaded, and the file is gone: the text kept, Save as new offered
{
  const L = stand({ "/l5c.txt": "base" });
  let p = page(L, "/l5c.txt"); await clean(p.d);
  p.type("mine"); p.d.dispose(); await L.theirs("/l5c.txt", null);
  p = page(L, "/l5c.txt"); await p.back;
  ok(p.d.state().kind === "conflict" && p.d.state().why === "missing" && store.get("/l5c.txt")?.text === "mine", "L5c: unsaved text, reloaded, the file gone: kept, asked (missing)", { st: p.d.state(), kept: store.get("/l5c.txt") });
  await p.d.saveAsNew();
  ok(L.now("/l5c.txt") === "mine" && p.d.state().kind === "clean", "…Save as new: written", { file: L.now("/l5c.txt"), st: p.d.state() });
}
// L7: a close that could keep nothing, then more typing: the text to download is the newest
{
  const L = stand({ "/l7.txt": "a\r\n" });
  const { d } = open(L, "/l7.txt"); await clean(d);
  L.fail = new Error("offline"); d.edit("first\n");
  const kept = await d.close();
  d.edit("first\nand more\n");
  ok(kept !== null && d.fileText?.() === "first\r\nand more\r\n", "L7: a failed close, then typing: the text for a download is the newest, with the file's line endings", { kept, now: d.fileText?.() });
}
// L8: line endings and the byte-order mark: untouched when nothing's typed, the file's own when something is
{
  const eol = async (from, typed, want, what) => {
    const L = stand({ "/l8.txt": from });
    const { d } = open(L, "/l8.txt"); await clean(d);
    const text = d.text().replace(/\r\n?/g, "\n"); // (as a textarea gives it)
    d.edit(typed(text)); const kept = await d.close();
    const raw = new TextDecoder("utf-8", { ignoreBOM: true }).decode((await L.read("/l8.txt")).bytes);
    ok(kept === null && raw === want && (want !== from || L.writes.length === 0), "L8: " + what, { raw, writes: L.writes.length });
  };
  const same = (t) => t;
  await eol("a\r\nb\r\n", same, "a\r\nb\r\n", "CRLF, nothing typed, closed: not written");
  await eol("a\r\nb\n\rc", same, "a\r\nb\n\rc", "mixed endings, nothing typed: not written");
  await eol("a\r\nb\r\n", (t) => t + "c\n", "a\r\nb\r\nc\r\n", "CRLF, a line added: CRLF throughout");
  await eol("a\nb\r\nc\r\n", (t) => t.replace("b", "B\nx"), "a\nB\r\nx\r\nc\r\n", "mixed: each line not touched keeps its ending, a new one the most common");
  await eol("a\nb\n", (t) => t + "c\n", "a\nb\nc\n", "LF stays LF");
  await eol("a\r\nb\nc\n\nd\r\ne\r\nf\r\n", (t) => "X" + t.replace("d", "d\nD").replace("f", "fY"), "Xa\r\nb\nc\n\nd\r\nD\r\ne\r\nfY\r\n", "mixed, changed in three places at once: the lines between keep theirs");
  await eol("\uFEFFx\r\n", (t) => t + "y", "\uFEFFx\r\ny", "a byte-order mark kept");
  // (any text over any mix of endings: what's written reads back as exactly what was typed)
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const some = (parts, n) => Array.from({ length: rnd(n) }, () => parts[rnd(parts.length)]).join("");
  let bad = null;
  for (let i = 0; i < 300 && !bad; i++) {
    const from = some(["a", "b", "\n", "\r", "\r\n"], 9), L = stand({ "/r": from });
    const { d } = open(L, "/r"); await until(() => d.state().kind === "clean");
    const t = d.text(), k = rnd(t.length + 1), to = t.slice(0, k) + some(["a", "\n"], 4) + t.slice(k + rnd(4));
    d.edit(to); await d.save();
    if (L.now("/r").replace(/\r\n?/g, "\n") !== to || (to === t && L.now("/r") !== from)) bad = { from, to, got: L.now("/r") };
    d.dispose();
  }
  ok(!bad, "L8: 300 edits over mixed endings: each reads back as what was typed", bad);
}
// L9: Keep mine on its way, then Reload theirs, then typing, all before the first answers: the typing is newer than both
{
  const L = stand({ "/l9.txt": "base" });
  const { d } = open(L, "/l9.txt"); await clean(d);
  d.edit("mine"); await L.theirs("/l9.txt", "B"); await asked(d);
  L.quiet = true; await L.theirs("/l9.txt", "C"); L.quiet = false; // (so Keep mine asks again, and writes nothing)
  const read = L.read; let go; const hold = new Promise((r) => { go = r; });
  L.read = async (p) => { await hold; return read(p); };
  void d.keepMine(); await sleep(5);
  const re = d.reloadTheirs();
  d.edit("typed after both");
  go(); await re;
  ok(d.text() === "typed after both" && d.unsaved() && d.state().kind === "conflict" && L.now("/l9.txt") === "C", "L9: typed after Keep mine and Reload theirs were clicked, on a slow place: kept, asked", { text: d.text(), file: L.now("/l9.txt"), st: d.state() });
}
// L9b: clicked twice while the place is slow: the second click answers no question but the one it was asked
{
  const slow = async (f) => {
    const L = stand({ "/l9b.txt": "base" });
    const { d } = open(L, "/l9b.txt"); await clean(d);
    d.edit("mine"); await L.theirs("/l9b.txt", "B"); await asked(d);
    L.quiet = true; await L.theirs("/l9b.txt", "C"); L.quiet = false;
    L.readDelay = 20;
    await f(d); L.readDelay = 0;
    return { file: L.now("/l9b.txt"), text: d.text(), st: d.state().kind, unsaved: d.unsaved(), creates: L.creates };
  };
  const keep = await slow((d) => Promise.all([d.keepMine(), d.keepMine()]));
  ok(keep.file === "C" && keep.st === "conflict" && keep.text === "mine", "L9b: Keep mine clicked twice, a further change there: asked about it, never written over", keep);
  const reload = await slow(async (d) => { const a = d.reloadTheirs(), b = d.reloadTheirs(); await sleep(5); d.edit("typed after"); await Promise.all([a, b]); });
  ok(reload.text === "typed after" && reload.unsaved && reload.st === "conflict", "L9b: Reload theirs clicked twice, then typing: the typing kept, asked", reload);
  const L = stand({ "/n9b.txt": "base" });
  const { d } = open(L, "/n9b.txt"); await clean(d);
  d.edit("mine"); await L.theirs("/n9b.txt", null); await asked(d, "missing");
  await Promise.all([d.saveAsNew(), d.saveAsNew()]);
  ok(d.state().kind === "clean" && L.now("/n9b.txt") === "mine", "L9b: Save as new clicked twice: written once, no question about our own file", { st: d.state(), creates: L.creates });
}
// L9b2: Keep mine clicked, then Reload theirs before it has written: the last click counts
{
  const L = stand({ "/m9b.txt": "base" });
  const { d } = open(L, "/m9b.txt"); await clean(d);
  d.edit("mine"); await L.theirs("/m9b.txt", "theirs"); await asked(d);
  L.readDelay = 20; const a = d.keepMine(); await sleep(5); await Promise.all([a, d.reloadTheirs()]); L.readDelay = 0;
  ok(L.now("/m9b.txt") === "theirs" && d.text() === "theirs" && d.state().kind === "clean", "L9b: Keep mine, then Reload theirs before it has written: theirs", { file: L.now("/m9b.txt"), text: d.text(), st: d.state() });
  d.edit("mine 2"); await L.theirs("/m9b.txt", "theirs 2"); await asked(d);
  L.readDelay = 20; const b = d.reloadTheirs(); await sleep(5); await Promise.all([b, d.keepMine()]); L.readDelay = 0; if (d.state().kind === "conflict") await d.keepMine();
  ok(L.now("/m9b.txt") === "mine 2" && d.text() === "mine 2" && d.state().kind === "clean", "L9b: Reload theirs, then Keep mine while it reads: mine", { file: L.now("/m9b.txt"), text: d.text(), st: d.state() });
}
// L9c: a slow re-read from before Keep mine (or Save as new) answers after it: never shown over what was written
for (const gone of [false, true]) {
  const L = stand({ "/l9c.txt": "A" });
  const { d, shown } = open(L, "/l9c.txt"); await clean(d);
  const read = L.read; let go; const hold = new Promise((r) => { go = r; });
  L.read = async (p) => { const r = await read(p); await hold; return r; };
  await L.theirs("/l9c.txt", "B"); await sleep(10); // (nothing unsaved: read again, slowly)
  L.read = read;
  d.edit("mine"); await L.theirs("/l9c.txt", gone ? null : "B2"); await asked(d, gone ? "missing" : "changed");
  await d.keepMine(); if (!gone && d.state().kind === "conflict") await d.keepMine();
  go(); await sleep(20);
  ok(d.text() === "mine" && L.now("/l9c.txt") === "mine" && d.state().kind === "clean" && shown.at(-1) !== "B", `L9c: a slow read from before ${gone ? "Save as new" : "Keep mine"} answers after it: the person's text stays`, { text: d.text(), file: L.now("/l9c.txt"), st: d.state() });
}
// L9d: a write that landed (now or later) but never answered: known for ours, never lost over, never "changed elsewhere"
{
  // (the answer lost: the write lands (at once, or when `land` is called) and the person's side sees only a failure)
  const losing = (L, late = false) => {
    const write = L.writeIfUnchanged; let land = null;
    L.writeIfUnchanged = async (...x) => { L.writeIfUnchanged = write; if (late) land = () => write(...x); else await write(...x); throw new Error("no answer"); };
    return () => land?.();
  };
  const start = async (p) => { const L = stand({ [p]: "A" }); const { d } = open(L, p); await clean(d); return { L, d }; };
  { const { L, d } = await start("/u1.txt");
    L.quiet = true; losing(L); d.edit("AB"); await d.save(); d.edit("A"); await d.save(); await clean(d);
    ok(L.now("/u1.txt") === "A" && d.state().kind === "clean", "L9d: a save that landed without an answer, then undone: the file has the text shown", { file: L.now("/u1.txt"), st: d.state() }); }
  { const { L, d } = await start("/u2.txt");
    L.quiet = true; losing(L); d.edit("AB"); await d.save(); d.edit("A"); const kept = await d.close();
    ok(kept === null && L.now("/u2.txt") === "A" && L.creates.length === 0, "L9d: …undone, then closed at once: the same", { kept, file: L.now("/u2.txt"), creates: L.creates }); }
  { const { L, d } = await start("/u3.txt");
    L.fail = new Error("quota exceeded"); d.edit("AB"); await d.save(); L.fail = null; d.edit("A"); await d.save(); await clean(d);
    await L.theirs("/u3.txt", "AB"); await until(() => d.text() === "AB", 500); await sleep(30);
    ok(L.now("/u3.txt") === "AB" && d.text() === "AB" && L.writes.length === 0, "L9d: a refused save, undone; later someone else makes that same change: theirs, shown, never taken for ours and undone", { file: L.now("/u3.txt"), text: d.text(), writes: L.writes }); }
  { const L = stand({ "/u9.txt": "A" }); L.quiet = true; const { d } = open(L, "/u9.txt"); await clean(d);
    const write = L.writeIfUnchanged;
    L.writeIfUnchanged = async (...x) => { L.writeIfUnchanged = write; await write(...x); throw new Error("no answer"); };
    d.edit("AB"); await d.save(); d.edit("ABC"); await d.save();
    const t = Date.now(), kept = await d.close();
    ok(kept === null && L.now("/u9.txt") === "ABC" && L.creates.length === 0 && Date.now() - t < 1000, "L9d: an unanswered save, then one that answered, then Close: no copy, no wait", { kept, creates: L.creates, ms: Date.now() - t }); }
  { const { L, d } = await start("/u4.txt");
    losing(L); d.edit("AB"); await d.save(); await until(() => d.state().kind === "clean", 500);
    ok(d.state().kind === "clean" && L.now("/u4.txt") === "AB", "L9d: landed without an answer, its change told: Saved, not changed elsewhere", d.state()); }
  { const { L, d } = await start("/u5.txt");
    L.quiet = true; losing(L); d.edit("AB"); await d.save(); d.edit("ABC"); await d.save();
    ok(d.state().kind === "clean" && L.now("/u5.txt") === "ABC", "L9d: …typed on, saved: written over our own, not asked about", { st: d.state(), file: L.now("/u5.txt") }); }
  { const { L, d } = await start("/u6.txt");
    L.quiet = true; losing(L); d.edit("AB"); await d.save(); await L.theirs("/u6.txt", "theirs"); d.edit("A"); await d.save(); await until(() => d.text() === "theirs", 300);
    ok(L.now("/u6.txt") === "theirs", "L9d: …then someone else's change over it: theirs never written over", { file: L.now("/u6.txt"), st: d.state() }); }
  { const L = stand({ "/u7.txt": "A" }); L.quiet = true; let p = page(L, "/u7.txt"); await clean(p.d);
    let go; const hold = new Promise((r) => { go = r; }); const write = L.writeIfUnchanged;
    L.writeIfUnchanged = async (...x) => { L.writeIfUnchanged = write; await hold; return write(...x); };
    p.type("AB"); void p.d.save(); await sleep(5); p.type("A"); p.d.dispose(); go(); await sleep(10);
    p = page(L, "/u7.txt"); await p.back; await clean(p.d);
    ok(L.now("/u7.txt") === "A" && p.d.text() === "A", "L9d: undone while a save is on its way, the page reloaded: the file ends as the person left it", { file: L.now("/u7.txt"), text: p.d.text(), st: p.d.state() }); }
  // (the page reloaded with a save on its way, that lands only after the file was read again, just before the kept text is
  //  written; and the person's undo of it meanwhile)
  for (const undo of [false, true]) {
    const L = stand({ "/u9.txt": "A" }); L.quiet = true; let p = page(L, "/u9.txt"); await clean(p.d);
    let land = null; const write = L.writeIfUnchanged;
    L.writeIfUnchanged = (...x) => new Promise((_, no) => { land = async () => { await write(...x); no(new Error("page gone")); };
      L.writeIfUnchanged = async (...y) => { L.writeIfUnchanged = write; await land(); if (undo) p.d.edit("A"); return write(...y); }; });
    p.type("AB"); void p.d.save(); await sleep(5); p.d.dispose();
    p = page(L, "/u9.txt"); await p.back; await clean(p.d);
    const want = undo ? "A" : "AB";
    ok(p.d.state().kind === "clean" && p.d.text() === want && L.now("/u9.txt") === want, "L9d: a save from before a reload of the page that lands after it: ours, not changed elsewhere" + (undo ? "; undone meanwhile: undone in the file" : ""), { st: p.d.state(), file: L.now("/u9.txt"), text: p.d.text() }); }
  // (gone when the page was reloaded, there again by the time of Save as new, then Keep mine: the file's line endings kept)
  { const L = stand({ "/u10.txt": "a\r\nb\r\n" }); let p = page(L, "/u10.txt"); await clean(p.d);
    p.type("a\nb2\n"); await L.theirs("/u10.txt", null); await asked(p.d, "missing"); p.d.dispose();
    p = page(L, "/u10.txt"); await p.back; await asked(p.d, "missing");
    L.quiet = true; await L.theirs("/u10.txt", "c\r\nb\r\n"); await p.d.saveAsNew(); await asked(p.d, "changed"); await p.d.keepMine(); await clean(p.d);
    ok(L.now("/u10.txt") === "a\r\nb2\r\n", "L9e: Keep mine over a file first read after a page reload: its line endings kept", { file: L.now("/u10.txt"), st: p.d.state() }); }
  // (typed on after a reload of the page, before the file is read again)
  { const L = stand({ "/u11.txt": "A" }); let p = page(L, "/u11.txt"); await clean(p.d); p.type("A1"); p.d.dispose();
    p = page(L, "/u11.txt"); p.d.edit("A12"); void p.d.save(); await p.back; await clean(p.d);
    ok(p.d.text() === "A12" && L.now("/u11.txt") === "A12", "L9f: typed on before the file is read again: written with the rest", { file: L.now("/u11.txt"), text: p.d.text() }); }
  // (a version the view can't show, asked about, then the text put back: still asked, though the file is that version)
  { const L = stand({ "/u13.txt": "A" }); let p = page(L, "/u13.txt"); await clean(p.d); await L.theirs("/u13.txt", "odd"); await until(() => p.d.text() === "odd"); p.d.edit("mine"); p.d.dispute();
    const kept = { text: p.d.text(), base: p.d.baseSha() }; p.d.dispose(); const { d } = open(L, "/u13.txt"); void d.restore(kept.text, kept.base); await asked(d, "changed");
    ok(L.now("/u13.txt") === "odd" && d.text() === "mine", "L15: asked about a version the view can't show, put back after a rename: asked again", { file: L.now("/u13.txt"), st: d.state() }); }
  // (a version the view can't show, then one it can: a change on each side is joined again)
  { const L = stand({ "/u18.txt": "A" }); const d = new LocationDoc(L, "/u18.txt", { text: (t) => { if (t === "odd") d.cantShow(); }, state: () => {}, merge: (_b, m, t) => `${m}+${t}` }); await clean(d);
    await L.theirs("/u18.txt", "odd"); await until(() => d.unshown()); await L.theirs("/u18.txt", "B"); await until(() => d.text() === "B"); await clean(d);
    L.quiet = true; await L.theirs("/u18.txt", "C"); L.quiet = false; d.edit("BB"); await d.save(); await clean(d);
    ok(L.now("/u18.txt") === "BB+C", "L18: after a version the view couldn't show, changes on both sides are joined as before", { file: L.now("/u18.txt"), st: d.state() }); }
  // (gone, typed over, back)
  { const L = stand({ "/u14.txt": "A" }); const { d } = open(L, "/u14.txt"); await clean(d); await L.theirs("/u14.txt", null); await until(() => d.state().kind === "gone"); d.edit("AB");
    ok(d.state().kind === "conflict" && d.state().why === "missing" && d.unsaved(), "L16: typed over a file that went: asked (Save as new)", d.state());
    await d.saveAsNew(); await clean(d); ok(L.now("/u14.txt") === "AB", "…Save as new: written", L.now("/u14.txt")); }
  // (undone, the file gone, then typed on (told by the view only when asked) while Reload theirs looks)
  { const L = stand({ "/u15.txt": "A" }); let v = null; const d = new LocationDoc(L, "/u15.txt", { text: () => {}, state: () => {}, typed: () => v }); await clean(d);
    d.edit("AB"); await L.theirs("/u15.txt", "B"); await asked(d, "changed"); v = "A"; await L.theirs("/u15.txt", null); L.readDelay = 40; const p = d.reloadTheirs(); await sleep(10); v = "AC"; await p;
    ok(d.state().kind === "conflict" && d.state().why === "missing" && d.text() === "AC", "L17: typed while Reload theirs finds the file gone: asked (Save as new), the text kept", { st: d.state(), text: d.text() }); }
  // (its place connected again: read and written through that one, the old one never again)
  { const L = stand({ "/u12.txt": "A" }), N = stand({ "/u12.txt": "A" }); const { d } = open(L, "/u12.txt"); await clean(d);
    await d.connect(N); d.edit("AB"); await d.save(); await clean(d);
    ok(N.now("/u12.txt") === "AB" && L.now("/u12.txt") === "A", "L14: its place connected again: written there, never through the old one", { old: L.now("/u12.txt"), now: N.now("/u12.txt") });
    d.edit("ABC"); const M = stand({ "/u12.txt": "other" }); await d.connect(M); await asked(d, "changed");
    ok(M.now("/u12.txt") === "other" && d.text() === "ABC", "…another text there: asked, nothing written over it", { file: M.now("/u12.txt"), st: d.state() }); }
  { const L = stand({ "/u8.txt": "A" }); const { d } = open(L, "/u8.txt"); await clean(d);
    d.edit("mine"); await L.theirs("/u8.txt", null); await asked(d, "missing");
    const create = L.create; L.create = async (...x) => { L.create = create; await create(...x); throw new Error("no answer"); };
    await d.saveAsNew(); await d.saveAsNew();
    ok(d.state().kind === "clean" && L.now("/u8.txt") === "mine", "L9d: Save as new that landed without an answer, asked again: ours, Saved", { st: d.state() }); }
}
// L10: a change told while the file is being opened, or while Reload theirs is reading: shown once that's done
{
  const L = stand({ "/l10.txt": "A" });
  const read = L.read; let go; const hold = new Promise((r) => { go = r; });
  L.read = async (p) => { const r = await read(p); await hold; return r; };
  const { d } = open(L, "/l10.txt"); await sleep(10);
  L.read = read; await L.theirs("/l10.txt", "B"); go();
  ok(await until(() => d.text() === "B" && d.state().kind === "clean", 500), "L10: a change told while opening: shown once open", { text: d.text(), st: d.state() });
  d.edit("mine"); await L.theirs("/l10.txt", "C"); await asked(d);
  let go2; const hold2 = new Promise((r) => { go2 = r; });
  L.read = async (p) => { const r = await read(p); await hold2; return r; };
  const re = d.reloadTheirs(); await sleep(10);
  L.read = read; await L.theirs("/l10.txt", "D"); go2(); await re;
  ok(await until(() => d.text() === "D" && d.state().kind === "clean", 500), "…and one told while Reload theirs reads: shown too", { text: d.text(), st: d.state() });
}
// L11: a file gone and there again is shown again; a late "missing" never takes a file read since
{
  const L = stand({ "/l11.txt": "one" });
  const { d } = open(L, "/l11.txt"); await clean(d);
  await L.theirs("/l11.txt", null); await until(() => d.state().kind === "gone");
  await L.theirs("/l11.txt", "again");
  ok(await until(() => d.state().kind === "clean" && d.text() === "again", 500), "L11: deleted, then there again: shown", { st: d.state(), text: d.text() });
  const versions = L.versions; let first = true;
  L.versions = async (ps) => { const r = await versions(ps); if (first) { first = false; await sleep(80); } return r; };
  L.quiet = true; await L.theirs("/l11.txt", null); L.quiet = false;
  const f = L.theirs("/l11.txt", null); // (told: its answer, missing, comes late)
  await sleep(10); await L.theirs("/l11.txt", "back"); await f;
  await until(() => d.text() === "back", 500); await sleep(150);
  ok(d.state().kind === "clean" && d.text() === "back", "L11: a late answer (missing) from before it was back: the file stays shown", { st: d.state(), text: d.text() });
  await L.theirs("/l11.txt", null); await until(() => d.state().kind === "gone");
}
// L11b: replaced by something that isn't text, then text again; unsaved text over it isn't lost
{
  const L = stand({ "/l11b": "one", "/bin": new Uint8Array([0xff, 0xfe, 0]) });
  const { d } = open(L, "/l11b"); await clean(d);
  const read = L.read; L.read = async (p) => { const r = await read(p); return L.bin ? { ...r, bytes: new Uint8Array([0xff, 0xfe, 0]), sha256: "bin" } : r; };
  L.bin = true; d.edit("mine"); await L.theirs("/l11b", "x"); await asked(d); await d.keepMine();
  ok(d.state().kind === "conflict" && d.text() === "mine", "L11b: replaced by something that isn't text while the person has text unsaved: asked, their text kept", { st: d.state(), text: d.text() });
  await d.reloadTheirs();
  ok(d.state().kind === "gone" && !d.unsaved(), "…Reload theirs: said not text", d.state());
  L.bin = false; await L.theirs("/l11b", "text again");
  ok(await until(() => d.state().kind === "clean" && d.text() === "text again", 500), "…text again: shown", { st: d.state(), text: d.text() });
}
// L12: deleted while asked about a change: Keep mine finds it gone and offers Save as new
{
  const L = stand({ "/l12.txt": "base" });
  const { d } = open(L, "/l12.txt"); await clean(d);
  d.edit("mine"); await L.theirs("/l12.txt", "B"); await asked(d);
  await L.theirs("/l12.txt", null); await d.keepMine();
  ok(d.state().kind === "conflict" && d.state().why === "missing" && L.now("/l12.txt") === null, "L12: deleted while asked, Keep mine: asked again, now as missing (Save as new)", { st: d.state(), why: d.failedChoice });
  await d.saveAsNew();
  ok(L.now("/l12.txt") === "mine" && d.state().kind === "clean", "…Save as new: written");
}
// L13: closed twice while a copy is being made: one copy; typing during a save, then Close: no copy
{
  const L = stand({ "/l13.txt": "base" });
  const { d } = open(L, "/l13.txt"); await clean(d);
  d.edit("mine"); await L.theirs("/l13.txt", "theirs"); await asked(d);
  const create = L.create; L.create = async (...x) => { await sleep(40); return create(...x); };
  const a = d.close(); await sleep(10); const r = await Promise.all([a, d.close()]);
  await sleep(100);
  ok(L.creates.length === 1 && r.every((x) => x === null), "L13: Close clicked twice while the copy is made: one copy", { creates: L.creates, r });
  const M = stand({ "/m13.txt": "A" });
  const m = open(M, "/m13.txt"); await clean(m.d);
  M.writeDelay = 40; m.d.edit("B"); void m.d.save(); await sleep(10); m.d.edit("C"); await m.d.close();
  ok(M.now("/m13.txt") === "C" && M.creates.length === 0, "L13: typed during a save, then Close: written once, no copy", { file: M.now("/m13.txt"), creates: M.creates });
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

// its file renamed while it stays open (hold, then moved): a write on its way ends first, what's typed meanwhile goes to
// the file where it is then, and nobody is told that it's gone; not renamed after all (stay): on where it was
{
  const L = stand({ "/r.txt": "A" }), said = [];
  const d = new LocationDoc(L, "/r.txt", { text: () => {}, state: () => said.push(d?.state().kind) });
  await clean(d);
  L.writeDelay = 60; d.edit("B"); void d.save(); await sleep(10);
  await d.hold();
  ok(L.now("/r.txt") === "B", "a file about to be renamed: the save on its way lands first", L.now("/r.txt"));
  L.writeDelay = 0; said.length = 0;
  d.edit("C"); void d.save(); await sleep(30);
  await L.create("/r2.txt", enc.encode("B")); await L.theirs("/r.txt", null);
  await sleep(60);
  ok(L.now("/r2.txt") === "B" && d.unsaved(), "…what's typed as it's renamed waits", [L.now("/r2.txt"), d.state()]);
  await d.moved("/r2.txt"); await d.save();
  ok(L.now("/r2.txt") === "C" && L.now("/r.txt") === null && !d.unsaved() && !said.some((k) => /missing|gone|conflict/.test(k)), "…and is written where it is now", [L.now("/r2.txt"), L.now("/r.txt"), d.state(), said]);
  await L.theirs("/r2.txt", "theirs");
  ok(await until(() => d.text() === "theirs"), "…whose changes are the ones shown", d.text());
  await d.hold(); d.edit("D"); void d.save(); await sleep(30);
  const waited = L.now("/r2.txt"); d.stay();
  ok(waited === "theirs" && await until(() => L.now("/r2.txt") === "D"), "not renamed after all: written where it was", [waited, L.now("/r2.txt")]);
  d.dispose();
}

// let go while its file is moved (to another place, or named as another kind of file) and a save waits for that: the save
// ends, writes nothing, and the page goes on
{
  const L = stand({ "/m.txt": "A" }), tried = [], { writeIfUnchanged } = L;
  L.writeIfUnchanged = async (p, ...a) => { tried.push(p); return writeIfUnchanged(p, ...a); };
  const d = new LocationDoc(L, "/m.txt", { text: () => {}, state: () => {} });
  await clean(d);
  await d.hold(); d.edit("B"); const waits = d.save(); await sleep(10);
  // (a save that never ends holds up every timer: this one tells from outside)
  const watch = new Worker(`const { workerData } = require("node:worker_threads"); setTimeout(() => { require("node:fs").writeSync(1, "FAIL let go while a save waits: the page hangs\\n"); process.kill(workerData, "SIGKILL"); }, 5000);`, { eval: true, workerData: process.pid });
  d.dispose();
  const ended = await Promise.race([waits.then(() => true), sleep(500).then(() => false)]);
  await watch.terminate();
  ok(ended && !tried.length && L.now("/m.txt") === "A", "let go while a save waits for its file's move: the save ends, and writes nothing", [ended, tried, L.now("/m.txt")]);
  d.stay(); await d.save();
  ok(!tried.length, "…nor does anything after", tried);
}

// renamed again before it was read under its first new name: nothing is written till the second has its answer (given, or
// refused), and nobody is told that it's gone; nor by a read of the old name that answers while it's renamed
for (const refused of [false, true]) {
  const L = stand({ "/1.txt": "A" }), said = [], tried = [], { read, writeIfUnchanged } = L;
  const slow = new Map(); // (a path's reads that wait: a promise)
  L.read = async (p) => { await slow.get(p); return read(p); };
  L.writeIfUnchanged = async (p, ...a) => { tried.push(p); return writeIfUnchanged(p, ...a); };
  const move = async (a, b) => { const t = L.now(a); L.quiet = true; await L.create(b, enc.encode(t)); await L.theirs(a, null); L.quiet = false; };
  const d = new LocationDoc(L, "/1.txt", { text: () => {}, state: () => said.push([d?.state().kind, d?.state().why]) });
  await clean(d);
  let answer; slow.set("/2.txt", new Promise((r) => { answer = r; }));
  await d.hold(); await move("/1.txt", "/2.txt"); const first = d.moved("/2.txt"); await sleep(10);
  await d.hold(); if (!refused) await move("/2.txt", "/3.txt");
  answer(); await sleep(30);
  d.edit("B"); void d.save(); await sleep(60);
  const early = tried.length;
  slow.clear();
  if (refused) d.stay(); else await d.moved("/3.txt");
  await first;
  const at = refused ? "/2.txt" : "/3.txt";
  ok(!early && await until(() => L.now(at) === "B" && !d.unsaved()) && tried.every((p) => p === at) && !said.some(([k]) => /missing|gone|conflict/.test(k)), `renamed again before it was read${refused ? ", that one refused" : ""}: written once it's known where it is, and nothing said to be gone`, { early, tried, there: L.now(at), said });
  d.dispose();
}
{
  const L = stand({ "/1.txt": "A" }), said = [], { read } = L;
  const d = new LocationDoc(L, "/1.txt", { text: () => {}, state: () => said.push(d?.state().kind) });
  await clean(d);
  let answer; L.read = (p) => (p === "/1.txt" ? new Promise((ok, no) => { answer = () => read(p).then(ok, no); }) : read(p));
  await L.theirs("/1.txt", "T"); await until(() => answer);
  await d.hold(); L.quiet = true; await L.create("/2.txt", enc.encode("T")); await L.theirs("/1.txt", null); L.quiet = false;
  answer(); await sleep(30);
  const during = d.state().kind;
  await d.moved("/2.txt");
  ok(during === "clean" && !said.includes("gone") && d.text() === "T", "a read of the old name answers as it's renamed: not said to be gone, and read under its new one", { during, said, text: d.text() });
  d.dispose();
}

// …where a version is of the file as the place has it (its name's change changes it), not of its text: what's typed as it's
// renamed is written all the same, and nothing asked; written by another program too: asked
for (const theirs of [false, true]) {
  const L = stand({ "/r.txt": "A" }), said = [], tag = (p, s) => `${p} ${s}`, { read, writeIfUnchanged } = L;
  L.read = async (p) => { const r = await read(p); return { ...r, version: tag(p, r.sha256), sha256: tag(p, r.sha256) }; };
  L.versions = async (ps) => Promise.all(ps.map(async (p) => (L.now(p) === null ? { path: p, missing: true } : { path: p, version: (await L.read(p)).version })));
  L.writeIfUnchanged = async (p, b, base) => {
    const at = L.now(p) === null ? null : (await L.read(p)).version;
    if (at && at !== base) return { conflict: true, current: { version: at, sha256: at } };
    const r = await writeIfUnchanged(p, b, base.split(" ")[1]);
    return "ok" in r ? { ok: true, version: tag(p, r.sha256), sha256: tag(p, r.sha256) } : r;
  };
  const d = new LocationDoc(L, "/r.txt", { text: () => {}, state: () => said.push(d?.state().kind) });
  await clean(d);
  await d.hold(); said.length = 0;
  d.edit("B"); void d.save(); await sleep(10);
  await L.create("/r2.txt", enc.encode(theirs ? "T" : "A")); await L.theirs("/r.txt", null);
  await d.moved("/r2.txt"); await d.save();
  if (theirs) ok(d.state().kind === "conflict" && L.now("/r2.txt") === "T" && d.text() === "B", "…changed there by another program as well: asked, and neither lost", [L.now("/r2.txt"), d.state(), d.text()]);
  else ok(L.now("/r2.txt") === "B" && !d.unsaved() && !said.includes("conflict"), "renamed where the file's version is another then: what was typed meanwhile is written, nothing asked", [L.now("/r2.txt"), d.state(), said]);
  d.dispose();
}

// a file grown too large to be given whole: said so, never as a place that can't be reached; shown again once it's
// smaller; text that isn't saved stays, and is asked about
{
  const grow = (L) => { const read = L.read; L.read = async () => { throw Object.assign(new Error("too large to open here (70 MB)"), { code: "too_large" }); }; return () => { L.read = read; }; };
  const L = stand({ "/big.txt": "small" });
  const { d, shown } = open(L, "/big.txt");
  await until(() => d.state().kind === "clean");
  let shrink = grow(L);
  await L.theirs("/big.txt", "larger"); await sleep(20);
  ok(d.state().kind === "gone" && d.state().large && !d.holds() && !d.unsaved(), "an open file grown too large: said to be too large", d.state());
  await d.reload(); await d.retry();
  ok(d.state().kind === "gone" && d.state().large, "\u2026and after Reload too", d.state());
  shrink(); await L.theirs("/big.txt", "small again");
  ok(await until(() => d.state().kind === "clean") && shown.at(-1) === "small again", "\u2026smaller again: shown", d.state());
  d.edit("mine"); shrink = grow(L); L.quiet = true; await L.theirs("/big.txt", "larger"); L.quiet = false;
  await d.reload();
  ok(d.state().kind === "gone" && d.state().large && !d.unsaved(), "Reload, the edits dropped by the person's choice: too large", d.state());
  shrink(); await L.theirs("/big.txt", "small"); await until(() => d.state().kind === "clean");
  d.edit("mine"); shrink = grow(L); await L.theirs("/big.txt", "larger"); await sleep(20);
  ok(d.state().kind === "conflict" && d.text() === "mine" && d.fileText() === "mine", "with text that isn't saved: asked, the text kept", { st: d.state(), text: d.text() });
  await d.keepMine();
  ok(d.state().kind === "conflict" && d.text() === "mine" && /too large/.test(d.failedChoice ?? "") && L.now("/big.txt") === "larger", "\u2026Keep mine: not written over what can't be read, said why, the text still here", { st: d.state(), why: d.failedChoice });
  await d.reloadTheirs();
  ok(d.state().kind === "gone" && d.state().large && !d.unsaved(), "\u2026Reload theirs: too large", d.state());
  d.dispose();
  const L2 = stand({ "/k.txt": "larger" }); grow(L2);
  const { d: d2 } = open(L2, "/k.txt");
  await d2.restore("kept", "old");
  ok(d2.state().kind === "conflict" && d2.text() === "kept" && d2.unsaved(), "text kept over a reload of the page, the file too large since: asked, never can't be reached", d2.state());
  d2.dispose();
}

// a place out of reach that gives its saved copy instead: the person's unsaved text is never weighed against that, maybe
// an older one; with nothing unsaved the copy is shown, and the place itself once it's back
{
  let copied = null;
  const L = stand({ "/s.txt": "from the place" }, { copied: () => copied, status: () => (copied ? "offline" : "online") });
  const { d, shown } = open(L, "/s.txt");
  await until(() => d.state().kind === "clean");
  copied = { time: 1 }; L.canWrite = false;
  d.edit("from the place, and mine");
  await L.theirs("/s.txt", "an older text, saved");
  await sleep(50);
  ok(d.text() === "from the place, and mine" && d.unsaved() && d.state().kind !== "conflict" && !shown.includes("an older text, saved"), "unsaved text while a saved copy stands in: not asked about, not replaced", { st: d.state(), text: d.text() });
  copied = null; L.canWrite = true;
  await L.theirs("/s.txt", "from the place");
  await until(() => d.state().kind === "conflict" || !d.unsaved());
  ok(d.state().kind === "conflict" || L.now("/s.txt") === "from the place, and mine", "the place back: written, or asked about if it changed", { st: d.state(), file: L.now("/s.txt") });
  d.dispose();
  // (text put back after a reload of the page, the place still out of reach)
  const L2 = stand({ "/s.txt": "an older text, saved" }, { copied: () => copied, status: () => (copied ? "offline" : "online") });
  copied = { time: 1 }; L2.canWrite = false;
  const o = open(L2, "/s.txt");
  await o.d.restore("typed before the reload", "x");
  await sleep(50);
  ok(o.d.text() === "typed before the reload" && o.d.unsaved() && o.d.state().kind !== "conflict", "unsaved text put back after a reload: kept, the copy not asked about", o.d.state());
  copied = null; L2.canWrite = true; L2.poke();
  ok(await until(() => o.d.state().kind === "conflict") && o.d.text() === "typed before the reload", "…and weighed against the place's own file once it's back", o.d.state());
  o.d.dispose();
}

// A file of this browser's own (DocEvents.beside): what can't be put together is a copy beside it at once, nothing asked.
{
  const mergeOld = (b, m, t) => { const r = mergeText(b, m, t); return typeof r === "string" ? r : r?.clean ? r.text : null; };
  const beside = (L, path, made = [], merge = mergeOld) => {
    const states = [], shown = [], own = followed(L, () => d.unsaved());
    const d = new LocationDoc(own, path, { text: (t) => shown.push(t), state: () => states.push(d?.state().kind), merge, beside: (e, why) => { own.goOn(e); made.push([e.path, why]); } });
    return { d, states, shown, made };
  };
  const place = (files) => stand(files, { fileOf: (v) => "f" + (ids.get(v) ?? v), where: async (f) => at(f) });
  // (each file's id: the version it began with)
  let ids = new Map(), L, at = () => null;
  const start = (files) => {
    ids = new Map(); const own = new Map();
    L = place(files);
    const read = L.read, versions = L.versions, create = L.create, write = L.writeIfUnchanged, id = (p, v) => { if (!own.has(p)) own.set(p, p + v); ids.set(v, own.get(p)); };
    L.read = async (p) => { const r = await read(p); id(p, r.version); return r; };
    L.versions = async (ps) => { const r = await versions(ps); for (const x of r) if (!x.missing) id(x.path, x.version); return r; };
    L.create = async (p, b) => { const e = await create(p, b); id(p, e.version); return e; };
    L.writeIfUnchanged = async (p, b, sha) => { const r = await write(p, b, sha); if (r.ok) id(p, r.version); return r; };
    L.moveNow = async (a, b, told = true) => { const t = L.now(a); own.set(b, own.get(a)); own.delete(a); L.quiet = true; await L.theirs(a, null); L.quiet = !told; await L.theirs(b, t); L.quiet = false; };
    at = (f) => [...own].find(([p, x]) => "f" + x === f && L.now(p) !== null)?.[0] ?? null;
  };
  for (const [what, theirs, why] of [["changed elsewhere in the same place", "theirs\n", "changed"], ["deleted elsewhere", null, "missing"]]) {
    start({ "/a.txt": "one\n" });
    const o = beside(L, "/a.txt");
    await o.d.ready();
    o.d.edit("mine\n"); await L.theirs("/a.txt", theirs); void o.d.save();
    ok(await until(() => o.d.state().kind === "clean" && L.now("/a (copy).txt") === "mine\n") && L.now("/a.txt") === theirs && JSON.stringify(o.made) === JSON.stringify([["/a (copy).txt", why]]) && !o.states.includes("conflict"), `beside: ${what}: what was typed is in a copy at once, never asked, the file as it is`, [o.made, o.states, L.now("/a.txt"), L.now("/a (copy).txt")]);
    o.d.edit("mine\nmore\n"); await o.d.save();
    ok(L.now("/a (copy).txt") === "mine\nmore\n" && L.now("/a.txt") === theirs && o.made.length === 1, "…and what is typed from then on goes there", [L.now("/a (copy).txt"), L.now("/a.txt")]);
    ok((await o.d.close()) === null && L.creates.length === 1, "…closed: no other copy", L.creates);
  }
  // (moved right after any of the answers to where it is, and told of only later: with nothing at its name then, or another file)
  for (const other of [null, "another\n"]) for (const nth of [1, 2, 3, 4, 5, 6, 7, 8]) {
    start({ "/a.txt": "one\n\ntwo\n" });
    const o = beside(L, "/a.txt", [], (b, m, t) => joinTexts("/a.txt", b, m, t));
    await o.d.ready();
    const versions = L.versions;
    let left = nth;
    L.versions = async (ps) => {
      const r = await versions(ps);
      if (ps[0] === "/a.txt" && left && !--left) { await L.moveNow("/a.txt", "/b/a.txt", false); if (other) { L.quiet = true; await L.theirs("/a.txt", other); L.quiet = false; } }
      return r;
    };
    o.d.edit("one\n\ntwo, mine\n"); await L.theirs("/a.txt", "one, theirs\n\ntwo\n");
    await until(() => left === 0 || o.d.state().kind === "clean"); if (!left) await sleep(20);
    L.poke(); void o.d.save();
    await until(() => L.now("/b/a.txt") === "one, theirs\n\ntwo, mine\n" && o.d.state().kind === "clean", 1000);
    ok(left === 0 && L.now("/b/a.txt") === "one, theirs\n\ntwo, mine\n" && L.now("/a.txt") === other && !L.creates.length && o.d.state().kind === "clean", `beside: moved right after answer ${nth} to where it is${other ? ", another file put at its name" : ""}: what was typed is in it, and in no copy`, { left, there: L.now("/b/a.txt"), made: o.made, st: o.d.state() });
    o.d.dispose();
  }
  // (moved again once it was found at its new place, right before it's asked about or read there: some of these have to see that)
  for (const other of [null, "another\n"]) {
    let twice = 0;
    for (const nth of [1, 2, 3, 4, 5, 6, 7, 8]) {
      start({ "/a.txt": "one\n\ntwo\n" });
      const o = beside(L, "/a.txt", [], (b, m, t) => joinTexts("/a.txt", b, m, t));
      await o.d.ready();
      const versions = L.versions, read = L.read;
      let left = nth, to = "/a.txt";
      const move = async (path) => { const from = to; to = path; await L.moveNow(from, path, false); };
      const again = async (p) => { if (p === "/b/a.txt" && to === p) { twice++; await move("/c/a.txt"); } };
      L.read = async (p, ...x) => { await again(p); return read(p, ...x); };
      L.versions = async (ps) => {
        await again(ps[0]);
        const r = await versions(ps);
        if (ps[0] === "/a.txt" && left && !--left) { await move("/b/a.txt"); if (other) { L.quiet = true; await L.theirs("/a.txt", other); L.quiet = false; } }
        return r;
      };
      o.d.edit("one\n\ntwo, mine\n"); await L.theirs("/a.txt", "one, theirs\n\ntwo\n");
      await until(() => left === 0 || o.d.state().kind === "clean"); if (!left) await sleep(20);
      L.poke(); void o.d.save();
      const want = "one, theirs\n\ntwo, mine\n";
      await until(() => L.now(to) === want && o.d.state().kind === "clean", 1000);
      ok(to !== "/a.txt" && L.now(to) === want && (to === "/b/a.txt" || L.now("/b/a.txt") === null) && L.now("/a.txt") === other && !L.creates.length && o.d.state().kind === "clean", `beside: moved right after answer ${nth}${other ? ", another file put at its name" : ""}, and again before it is read there: what was typed is in it, and in no copy`, { left, to, there: L.now(to), made: o.made, st: o.d.state() });
      o.d.dispose();
    }
    ok(twice > 0, `beside: …and there was such a second move${other ? ", with another file at its name" : ""}`, twice);
  }
  // (typed on while the copy is made)
  start({ "/a.txt": "one\n" });
  { const make = L.create; L.create = async (...x) => { o.d.edit("mine, on\n"); return make(...x); }; }
  let o = beside(L, "/a.txt"); await o.d.ready();
  o.d.edit("mine\n"); await L.theirs("/a.txt", "theirs\n"); void o.d.save();
  ok(await until(() => L.now("/a (copy).txt") === "mine, on\n") && L.now("/a.txt") === "theirs\n" && o.d.state().kind === "clean", "beside: typed on as the copy is made: in the copy too", [L.now("/a (copy).txt"), o.d.state()]);
  o.d.dispose();
  // (no room for a copy: asked, the text still here)
  start({ "/a.txt": "one\n" });
  const make1 = L.create; L.create = async () => { throw new Error("full"); };
  o = beside(L, "/a.txt"); await o.d.ready();
  o.d.edit("mine\n"); await L.theirs("/a.txt", "theirs\n"); void o.d.save();
  ok(await until(() => o.d.state().kind === "conflict") && o.d.text() === "mine\n" && o.d.unsaved() && /full/.test(o.d.failedChoice ?? "") && o.states.at(-1) === "conflict", "beside: no copy can be made: asked, and why, the text still here", [o.d.state(), o.d.failedChoice, o.states]);
  // (there's room again: what was asked is still for them to answer)
  L.create = make1; await L.theirs("/a.txt", "theirs again\n"); void o.d.keepMine();
  ok(await until(() => /changed again/.test(o.d.failedChoice ?? "")) && o.d.state().kind === "conflict" && L.creates.length === 0, "…changed once more as they answer: asked again, no copy by itself", [o.d.state(), o.d.failedChoice, L.creates]);
  await o.d.keepMine();
  ok(L.now("/a.txt") === "mine\n" && o.d.state().kind === "clean", "…Keep mine writes it", [L.now("/a.txt"), o.d.state()]);
  o.d.dispose();
  // (that copy gone too, whatever its name was by then: never the file at the first path, another's by now)
  for (const [what, name, orig, copy] of [["deleted", "/a (copy).txt", "theirs\n", "/a (copy).txt"], ["renamed, then deleted", "/b.txt", "theirs\n", "/a (copy).txt"], ["deleted, and the first file too", "/a (copy).txt", null, "/a (copy).txt"]]) {
    start({ "/a.txt": "one\n" });
    o = beside(L, "/a.txt"); await o.d.ready();
    o.d.edit("mine\n"); await L.theirs("/a.txt", "theirs\n"); void o.d.save();
    await until(() => o.d.state().kind === "clean" && L.now("/a (copy).txt") === "mine\n");
    if (name !== "/a (copy).txt") await L.moveNow("/a (copy).txt", name);
    if (orig === null) await L.theirs("/a.txt", null);
    await L.theirs(name, null);
    const gone = await until(() => o.d.state().kind === "gone"), shown = o.d.text();
    o.d.edit("mine, on\n"); await o.d.save();
    ok(await until(() => L.now(copy) === "mine, on\n") && gone && shown === "mine\n" && L.now("/a.txt") === orig && o.d.state().kind === "clean" && o.d.path === "/a.txt", `beside: the copy ${what}: said to be gone, and what is typed next is a copy again, the first file as it is`, [gone, shown, L.now("/a.txt"), L.now(copy), o.d.state()]);
    o.d.dispose();
  }
  // (…with no room for a copy then: asked, and Save as new takes neither the first file nor its question)
  start({ "/a.txt": "one\n" });
  o = beside(L, "/a.txt"); await o.d.ready();
  o.d.edit("mine\n"); await L.theirs("/a.txt", "theirs\n"); void o.d.save();
  await until(() => o.d.state().kind === "clean" && L.now("/a (copy).txt") === "mine\n");
  await L.theirs("/a (copy).txt", null); await until(() => o.d.state().kind === "gone");
  { const make = L.create; L.create = async () => { throw new Error("full"); }; o.d.edit("mine, on\n"); await until(() => o.d.state().kind === "conflict"); await o.d.saveAsNew(); L.create = make; }
  const why = o.d.state(); await o.d.saveAsNew();
  ok(why.kind === "conflict" && why.why === "missing" && await until(() => L.now("/a (copy).txt") === "mine, on\n") && L.now("/a.txt") === "theirs\n" && o.d.state().kind === "clean", "beside: the copy gone and no room for another: asked, and Save as new is a copy, the first file as it is", [why, o.d.state(), o.d.failedChoice, L.now("/a.txt"), L.now("/a (copy).txt")]);
  o.d.dispose();
  // (…the first name free: Save as new is there, and goes on there)
  start({ "/a.txt": "one\n" });
  o = beside(L, "/a.txt"); await o.d.ready();
  o.d.edit("mine\n"); await L.theirs("/a.txt", "theirs\n"); void o.d.save();
  await until(() => o.d.state().kind === "clean" && L.now("/a (copy).txt") === "mine\n");
  await L.theirs("/a.txt", null); await L.theirs("/a (copy).txt", null); await until(() => o.d.state().kind === "gone");
  { const make = L.create; L.create = async () => { throw new Error("full"); }; o.d.edit("mine, on\n"); await until(() => o.d.state().kind === "conflict"); L.create = make; }
  await o.d.saveAsNew(); o.d.edit("mine, on and on\n"); await o.d.save();
  ok(L.now("/a.txt") === "mine, on and on\n" && L.now("/a (copy).txt") === null && o.d.state().kind === "clean", "…and with the first name free, Save as new is that file from then on", [L.now("/a.txt"), L.now("/a (copy).txt"), o.d.state()]);
  o.d.dispose();
  // (put back after a reload over another version: asked, as it was)
  start({ "/a.txt": "theirs\n" });
  o = beside(L, "/a.txt");
  await o.d.restore("mine\n", "another");
  ok(o.d.state().kind === "conflict" && L.creates.length === 0, "beside: a text put back after a reload, the file another by then: asked", [o.d.state(), L.creates]);
  o.d.dispose();
}

// ---- "clean" only for a text its place has confirmed, and never for one that wasn't taken
{
  let go;
  const L = stand({ "/s.txt": "abc" }), read = L.read;
  const wait = new Promise((r) => { go = r; });
  L.read = async (p) => { await wait; return read(p); };
  const { d } = open(L, "/s.txt"), before = d.edit("typed");
  go(); await d.ready(); await d.save();
  ok(d.state().kind !== "clean", "typed before the file was read: never said to be saved", d.state());
  const taken = d.edit("abc, typed"); await d.save();
  ok(before === false && taken === true && L.now("/s.txt") === "abc, typed", "typed before the file was read: said not to be taken; typed after it: taken, and written", { before, taken, now: L.now("/s.txt") });
  d.dispose();
  ok(d.edit("more") === false && d.state().kind === "failed", "typed into a document that was let go: said not to be taken, and not to be saved", d.state());
}
for (const what of ["isn't there", "can't be reached", "isn't a text"]) {
  const L = stand(what === "isn't there" ? {} : { "/s.txt": what === "isn't a text" ? new Uint8Array([0, 255, 1]) : "abc" }), read = L.read;
  if (what === "can't be reached") L.read = async () => { throw new Error("no answer"); };
  const { d } = open(L, "/s.txt");
  await d.ready();
  const taken = d.edit("typed"), said = d.state();
  await d.save();
  ok(taken === false && said.kind === "failed" && d.state().kind === "failed" && !L.writes.length, `typed though the file ${what}: said not to be taken, and not to be saved`, { taken, said, now: d.state() });
  L.read = read;
  d.dispose();
}
for (const what of ["another text", "another sum"]) {
  const L = stand({ "/s.txt": "abc" }), write = L.writeIfUnchanged;
  let once = true;
  L.writeIfUnchanged = async (p, b, base) => {
    if (!once) return write(p, b, base);
    once = false;
    const r = await write(p, what === "another text" ? b.slice(0, 4) : b, base);
    return what === "another text" ? r : { ...r, sha256: "0".repeat(64) };
  };
  const said = [], d = new LocationDoc(L, "/s.txt", { text() {}, state: () => { if (d && d.state().kind === "clean" && L.now("/s.txt") !== d.text()) said.push([d.text(), L.now("/s.txt")]); }, merge: (b, m, t) => { const r = mergeText(b, m, t); return typeof r === "string" ? r : r?.clean ? r.text : null; } });
  await d.ready();
  d.edit("abc typed"); await d.save(); await sleep(30);
  ok(!said.length && d.text() === "abc typed" && (L.now("/s.txt") === "abc typed" ? d.state().kind === "clean" : d.unsaved() || d.state().kind === "conflict"), `a write answered with ${what}: not said to be saved till the place has it, and what's typed stays`, { said, state: d.state(), text: d.text(), now: L.now("/s.txt") });
  d.dispose();
}
// (a computer's files: what it gives for a sum is a word of its own for the version)
{
  const L = stand({ "/s.txt": "abc" }), read = L.read, write = L.writeIfUnchanged, word = (x) => "etag-" + x;
  let reads = 0;
  L.read = async (p) => { reads++; const r = await read(p); return { ...r, sha256: word(r.sha256) }; };
  L.writeIfUnchanged = async (p, b, base) => { const r = await write(p, b, base.slice(5)); return "ok" in r ? { ...r, sha256: word(r.sha256) } : r; };
  L.quiet = true;
  const { d } = open(L, "/s.txt");
  await d.ready();
  for (const t of ["abc 1", "abc 1 2"]) { d.edit(t); await d.save(); }
  ok(L.now("/s.txt") === "abc 1 2" && d.state().kind === "clean" && !d.unsaved() && reads === 1, "a place whose sums are words of its own: saved, and not read again after each write", { now: L.now("/s.txt"), state: d.state(), reads });
  d.dispose();
}
// (the write is answered, and somebody else has written on before the person is told: both changes, nothing asked, no copy)
for (const typed of [false, true]) {
  const L = stand({ "/s.txt": "a\n\n\nend\n" }), write = L.writeIfUnchanged;
  let once = true, d;
  L.fileOf = () => "f"; L.where = async () => "/s.txt";
  L.writeIfUnchanged = async (p, b, base) => { const r = await write(p, b, base); if (once) { once = false; L.quiet = true; await L.theirs(p, "top\na\n\n\nend mine\n"); L.quiet = false; if (typed) d.edit("a\n\n\nend mine too\n"); } return r; };
  const said = [];
  d = new LocationDoc(L, "/s.txt", { text() {}, state: () => said.push(d?.state().kind), merge: (b, m, t) => joinTexts("/s.txt", b, m, t) });
  await d.ready();
  d.edit("a\n\n\nend mine\n"); await d.save(); if (typed) await d.save();
  const want = `top\na\n\n\nend mine${typed ? " too" : ""}\n`;
  ok(await until(() => L.now("/s.txt") === want && d.text() === want && d.state().kind === "clean") && !said.includes("conflict"), `the file written on by somebody else as a write of ours is answered${typed ? ", and typed in meanwhile" : ""}: both changes are kept, and nothing is asked`, { said, now: L.now("/s.txt"), text: d.text() });
  d.dispose();
}
// (the write is answered, and the file has its earlier text again before the person is told: a sync that put its own there)
{
  const L = stand({ "/s.txt": "abc" }), write = L.writeIfUnchanged;
  let once = true;
  L.fileOf = () => "f"; L.where = async () => "/s.txt";
  L.writeIfUnchanged = async (p, b, base) => { const r = await write(p, b, base); if (once) { once = false; L.quiet = true; await L.theirs(p, "abc"); L.quiet = false; } return r; };
  const shown = [], d = new LocationDoc(L, "/s.txt", { text: (t) => shown.push(t), state() {}, merge: (b, m, t) => { const r = mergeText(b, m, t); return typeof r === "string" ? r : r?.clean ? r.text : null; } });
  await d.ready();
  d.edit("abc typed"); await d.save();
  ok(await until(() => L.now("/s.txt") === "abc typed" && d.state().kind === "clean"), "the file has its earlier text again as a write of ours is answered: ours is written again, then said to be saved", { state: d.state(), now: L.now("/s.txt"), shown });
  d.dispose();
}

// ---- a read that was on its way as a write of ours was answered has the text from before it: never shown after it, but asked again
for (const more of [false, true]) {
  const L = stand({ "/s.txt": "abc" }), read = L.read, write = L.writeIfUnchanged, shown = [];
  L.quiet = true;
  const { d } = open(L, "/s.txt");
  await d.ready();
  let land, answer, had;
  const lands = new Promise((r) => { land = r; }), answers = new Promise((r) => { answer = r; }), asked = new Promise((r) => { had = r; });
  L.writeIfUnchanged = async (p, b, s) => { L.writeIfUnchanged = write; await lands; return write(p, b, s); };
  L.read = async (p) => { L.read = read; const r = await read(p); had(); await answers; return r; };
  d.edit("abc typed"); const saved = d.save(); await sleep(5);
  // (its file told to be moved, and not waited for)
  void d.hold(); const moved = d.moved("/s.txt"); await asked;
  land(); await saved; if (more) d.edit("abc typed on"); shown.push(d.text());
  answer(); await moved; await d.save();
  const want = more ? "abc typed on" : "abc typed";
  ok(await until(() => d.state().kind === "clean" && L.now("/s.txt") === want) && d.text() === want && !L.creates.length, `read as a write of ours was on its way, answered after it${more ? ", typed on meanwhile" : ""}: what is typed stays, and is in the file`, { text: d.text(), now: L.now("/s.txt"), state: d.state(), creates: L.creates, shown });
  d.dispose();
}
// ---- held for a move: answers once no write of it is on its way, and says so if one still is
{
  const L = stand({ "/s.txt": "abc" }), write = L.writeIfUnchanged;
  let land; const lands = new Promise((r) => { land = r; });
  L.writeIfUnchanged = async (p, b, s) => { await lands; return write(p, b, s); };
  const { d } = open(L, "/s.txt");
  await d.ready();
  d.edit("abc typed"); const saved = d.save(); await sleep(5);
  const late = await d.hold(60);
  d.stay();
  const then = d.hold(5000); land();
  const free = await then; d.stay(); await saved;
  ok(late === false && free === true && L.now("/s.txt") === "abc typed", "held for a move while a write is on its way: not free in time, said; free once it's answered", { late, free, now: L.now("/s.txt") });
  d.dispose();
}

// ---- its place registered anew: another doc goes on from it, taking what's typed at once, whatever the place is slow with
for (const [what, there] of [["the same there", "abc\n\nd\n"], ["a line more there", "abc\n\nd\nmore\n"]]) {
  const L = stand({ "/s.txt": "abc\n\nd\n" }), N = stand({ "/s.txt": there }), { d } = open(L, "/s.txt");
  await d.ready();
  if (/more/.test(there)) { const v = N.versions; N.versions = async (ps) => (await v(ps)).map((x) => ({ ...x, version: x.version + "n" })); const r = N.read; N.read = async (p) => { const x = await r(p); return { ...x, version: x.version + "n" }; }; }
  let go; const wait = new Promise((r) => { go = r; }), read = N.read;
  N.read = async (p) => { await wait; return read(p); };
  const shown = [], e = new LocationDoc(N, "/s.txt", { text: (t) => shown.push(t), state() {}, merge: (b, m, t) => joinTexts("/s.txt", b, m, t) });
  const from = e.from(d); d.dispose();
  const taken = e.edit("Xabc\n\nd\n"); go(); void e.save();
  const want = "X" + there;
  ok(from && taken && (await until(() => N.now("/s.txt") === want && e.state().kind === "clean")) && e.text() === want && L.now("/s.txt") === "abc\n\nd\n", `its place registered anew (${what}): what is typed at once is taken, and written there`, { from, taken, now: N.now("/s.txt"), state: e.state(), text: e.text() });
  e.dispose();
}
{
  const L = stand({ "/s.txt": "abc" }), { d } = open(L, "/s.txt"); await d.ready(); L.canWrite = false; d.edit("abc typed");
  const { d: e } = open(L, "/s.txt");
  ok(e.from(d) === false, "…but not from one with unsaved text: that is put back, as after a reload");
  d.dispose(); e.dispose();
}

// a file that reads as half of one for a moment, as another writes it in two pieces (DocEvents.whole): read again before
// anything is decided, and what was typed before or meanwhile put together with the whole one
{
  const join = (b, m, t) => joinTexts("/h.txt", b, m, t), A = "[a\n\nb\n\nc]", HALF = "[a\n\nb", WHOLE = "[a\n\nb\n\nC]", BOTH = "[A\n\nb\n\nC]", MINE = "[A\n\nb\n\nc]";
  const start = async () => {
    const L = stand({ "/h.txt": A }), kinds = [], shown = [];
    const d = new LocationDoc(L, "/h.txt", { text: (t) => { shown.push(t); if (!t.endsWith("]")) d.cantShow(); }, state: () => kinds.push(d?.state().kind), merge: join, whole: (t) => t.endsWith("]") });
    await until(() => d.state().kind === "clean");
    return { L, d, kinds, shown };
  };
  for (const [what, first] of [["typed just before it, not written yet", true], ["typed while it is half", false]]) {
    const { L, d, kinds, shown } = await start();
    if (first) d.edit(MINE);
    await L.theirs("/h.txt", HALF); await sleep(50);
    if (!first) d.edit(MINE);
    void d.save(); await sleep(300);
    const then = L.now("/h.txt");
    await L.theirs("/h.txt", WHOLE);
    const good = await until(() => L.now("/h.txt") === BOTH && d.state().kind === "clean", 5000);
    ok(good && then === HALF && !kinds.includes("conflict") && !shown.includes(HALF), `half of a file for a moment, ${what}: nothing asked, nothing written over it, and both are in the whole one`, { then, now: L.now("/h.txt"), kinds, shown });
    d.dispose();
  }
  // (cut within a letter: no text at all)
  for (const [letter, typed] of [["é", true], ["é", false], ["\u{1F600}", true], ["\u{1F600}", false]]) {
    const { L, d, kinds } = await start(), W = `[${letter}\n\nb\n\nC]`, M = typed ? "[a\n\nb2\n\nc]" : A, want = typed ? `[${letter}\n\nb2\n\nC]` : W;
    if (typed) d.edit(M);
    await L.cut("/h.txt", W, 2); await sleep(50);
    if (typed) void d.save();
    await sleep(300); await L.theirs("/h.txt", W);
    const good = await until(() => d.text() === want && L.now("/h.txt") === want && d.state().kind === "clean", 5000);
    ok(good && !kinds.some((k) => k === "conflict" || k === "gone"), `…cut within ${letter}, ${typed ? "with text typed" : "nothing typed"}: waited for too`, { now: L.now("/h.txt"), text: d.text(), kinds });
    d.dispose();
  }
  const { L, d, shown } = await start();
  await L.theirs("/h.txt", HALF);
  ok(await until(() => shown.at(-1) === HALF, 8000), "…and one that stays so is shown as it is", shown);
  await L.theirs("/h.txt", WHOLE); await until(() => shown.at(-1) === WHOLE);
  const many = shown.length;
  await L.theirs("/h.txt", HALF); await sleep(300); await L.theirs("/h.txt", A); await until(() => shown.at(-1) === A);
  ok(shown.length === many + 1 && shown.at(-1) === A, "…whole again, and half once more: waited for as the first time", shown.slice(many));
  await L.theirs("/h.txt", HALF); await until(() => shown.at(-1) === HALF, 8000);
  await L.theirs("/h.txt", WHOLE); await until(() => shown.at(-1) === WHOLE);
  d.edit(WHOLE.replace("a", "A")); await L.theirs("/h.txt", HALF);
  ok((await until(() => d.state().kind === "conflict", 8000)) && L.now("/h.txt") === HALF && d.text() === WHOLE.replace("a", "A"), "…asked then, with text typed here, which is kept, and nothing is written over the file", d.state());
  d.dispose();
  const { L: M, d: e } = await start();
  e.edit(MINE); await M.theirs("/h.txt", HALF); await sleep(50); await M.theirs("/h.txt", "[theirs\n\nb\n\nc]");
  ok((await until(() => e.state().kind === "conflict", 5000)) && e.text() === MINE && M.now("/h.txt") === "[theirs\n\nb\n\nc]", "…and the same words changed by both, once it's whole: asked, as ever", e.state());
  e.dispose();
}
// a slow line: a write is waited for as long as its bytes may take (`takes`); one that never answered is looked for before
// anything is sent again, and what failed so is tried again by itself
{
  const L = stand({ "/w.txt": "a" }); L.quiet = true; L.takes = () => -29_900; const { d } = open(L, "/w.txt"); await d.ready();
  const write = L.writeIfUnchanged; let land;
  L.writeIfUnchanged = (...x) => new Promise((ok) => { land = async () => ok(await write(...x)); });
  d.edit("ab"); await d.save();
  ok(d.state().kind === "failed" && /no answer/.test(d.state().why), "a write is given what the place says its bytes may take, beside its own time", d.state());
  await land(); L.takes = () => 0;
  let sent = 0; L.writeIfUnchanged = (...x) => { sent++; return write(...x); };
  await d.retry();
  ok((await until(() => d.state().kind === "clean")) && L.now("/w.txt") === "ab" && sent === 0, "one that landed after that isn't sent a second time", { st: d.state(), sent });
  L.writeIfUnchanged = async () => { throw Object.assign(new Error("the line is gone"), { code: "offline" }); };
  d.edit("abc"); await d.save(); const said = d.state().kind;
  L.writeIfUnchanged = write;
  ok(said === "failed" && (await until(() => d.state().kind === "clean", 8000)) && L.now("/w.txt") === "abc", "a save without an answer is tried again by itself", { said, st: d.state() });
  // (…and somebody else's change meanwhile: asked, never written over)
  L.writeIfUnchanged = async () => { throw Object.assign(new Error("the line is gone"), { code: "offline" }); };
  d.edit("abcx"); await d.save(); await L.theirs("/w.txt", "theirs");
  L.writeIfUnchanged = write;
  await d.retry();
  ok(d.state().kind === "conflict" && L.now("/w.txt") === "theirs" && d.text() === "abcx", "after a save without an answer, a file somebody else changed meanwhile: asked, nothing written over it", { st: d.state(), file: L.now("/w.txt") });
  await d.keepMine();
  L.writeIfUnchanged = async () => { sent++; throw Object.assign(new Error("not allowed"), { code: "denied" }); };
  sent = 0; d.edit("abcd"); await d.save(); await sleep(5500);
  ok(d.state().kind === "failed" && sent === 1, "one that was refused isn't", { st: d.state(), sent });
  d.dispose();
}
{
  // (typed on while it's on its way, and closed: the newest text goes after it, once, and no copy is made)
  const L = stand({ "/w.txt": "a" }); L.takes = () => 4000; const { d } = open(L, "/w.txt"); await d.ready();
  L.writeDelay = 700; d.edit("ab"); void d.save(); await sleep(50); d.edit("abc"); void d.save(); d.edit("abcd");
  const kept = await d.close(300);
  ok(kept === null && L.now("/w.txt") === "abcd" && L.writes.join() === "ab,abcd" && !L.creates.length, "closed while a slow save is on its way: waited for, then the newest text, and no copy", { kept, writes: L.writes, creates: L.creates });
}
{
  // (one that landed unheard, then typed on: the text since goes over it once, also where that is refused)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const write = L.writeIfUnchanged, off = () => Object.assign(new Error("the line is gone"), { code: "offline" });
  L.writeIfUnchanged = async (...x) => { await write(...x); throw off(); };
  d.edit("ab"); await d.save(); d.edit("abc");
  let sent = 0; L.writeIfUnchanged = async () => { sent++; throw Object.assign(new Error("not allowed"), { code: "denied" }); };
  await d.save(); await sleep(100);
  ok(sent === 1 && d.state().kind === "failed" && L.now("/w.txt") === "ab" && d.text() === "abc", "typed on after a save that landed unheard: the text since is sent once, and once only where it's refused", { sent, st: d.state() });
  d.dispose();
}
{
  // (…and renamed while it's looked for: what is typed goes under the new name, and nobody is asked)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const write = L.writeIfUnchanged, versions = L.versions; let asked = false;
  L.writeIfUnchanged = async () => { throw Object.assign(new Error("the line is gone"), { code: "offline" }); };
  d.edit("ab"); await d.save(); L.writeIfUnchanged = write;
  L.versions = async (p) => { const r = await versions(p); if (!asked) { asked = true; await sleep(300); } return r; };
  const again = d.retry(); await until(() => asked); const held = await d.hold(1000);
  await L.theirs("/v.txt", "a"); await L.theirs("/w.txt", null); await sleep(500); const then = d.state().kind;
  await d.moved("/v.txt"); await again;
  ok(held && then === "saving" && (await until(() => d.state().kind === "clean")) && L.now("/v.txt") === "ab" && L.now("/w.txt") === null, "renamed while the file is looked for after a save without an answer: saved under its new name, and nothing asked", { held, then, st: d.state(), v: L.now("/v.txt"), w: L.now("/w.txt") });
  d.dispose();
}
{
  // (…and the file couldn't be read as it was looked for: again by itself)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const write = L.writeIfUnchanged, off = () => Object.assign(new Error("the line is gone"), { code: "offline" });
  L.writeIfUnchanged = async (...x) => { await write(...x); throw off(); };
  d.edit("abc"); await d.save(); d.edit("abcd");
  L.writeIfUnchanged = write;
  const read = L.read; let no = 1; L.read = async (...x) => { if (no) { no = 0; throw off(); } return read(...x); };
  await d.save(); const said = d.state().kind;
  ok(said === "away" && (await until(() => d.state().kind === "clean", 14_000)) && L.now("/w.txt") === "abcd", "a file not to be read just as it was looked for after such a save: asked again by itself, and saved", { said, st: d.state(), file: L.now("/w.txt") });
  d.dispose();
}
{
  // (…and one that may not be read isn't asked again)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const write = L.writeIfUnchanged;
  L.writeIfUnchanged = async (...x) => { await write(...x); throw Object.assign(new Error("the line is gone"), { code: "offline" }); };
  d.edit("abc"); await d.save(); d.edit("abcd");
  let sent = 0, reads = 0; L.writeIfUnchanged = (...x) => { sent++; return write(...x); };
  L.read = async () => { reads++; throw Object.assign(new Error("not allowed"), { code: "denied" }); };
  await d.save(); const first = reads; await sleep(11_000);
  ok(d.state().kind === "away" && first > 0 && reads === first && sent === 0 && d.text() === "abcd", "a file that may not be read as it was looked for after such a save: not asked again by itself, the text stays", { st: d.state(), first, reads, sent });
  d.dispose();
}
{
  // (…also where it's read because a change was told; Retry reads it)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const write = L.writeIfUnchanged, read = L.read;
  L.writeIfUnchanged = async (...x) => { await write(...x); throw Object.assign(new Error("the line is gone"), { code: "offline" }); };
  d.edit("abc"); await d.save(); d.edit("abcd"); L.writeIfUnchanged = write;
  let reads = 0; L.read = async () => { reads++; throw Object.assign(new Error("not allowed"), { code: "denied" }); };
  L.quiet = false; L.poke(); await until(() => d.state().kind === "away"); L.quiet = true;
  const first = reads; await sleep(5500); const st = d.state(), then = reads, there = L.now("/w.txt");
  L.read = read; await d.retry();
  ok(st.kind === "away" && first === 1 && then === 1 && there === "abc" && (await until(() => d.state().kind === "clean")) && L.now("/w.txt") === "abcd", "a read refused after a save that got no answer, as a change was told: no further read by itself, and Retry saves it", { st, first, then, there, now: d.state(), file: L.now("/w.txt") });
  d.dispose();
}
{
  // (a large one: how much of it has left this browser)
  const L = stand({ "/w.txt": "a" }); let left = 0; L.left = () => left; const said = []; const o = open(L, "/w.txt"), { d } = o; await d.ready();
  d.ev.moves = () => said.push(d.saving());
  L.writeDelay = 1800; left = 2_000_000; d.edit("x".repeat(3_000_000)); const p = d.save();
  const first = d.saving(); await sleep(700); left = 500_000; await sleep(500); left = 0; await p;
  ok(first === "Saving…" && said[0] === "Saving, 1.0 of 3.0 MB" && said.includes("Saving, 2.5 of 3.0 MB") && said.at(-1) === "Saving…" && d.saving() === "Saving…" && d.state().kind === "clean", "a large save says how far it is, and Saving… once all of it has left", { first, said });
  // (two at once: what is left is of both, so no number is said while they overlap, and none is less than one said before)
  said.length = 0; await L.theirs("/v.txt", "b"); const o2 = open(L, "/v.txt"); await o2.d.ready();
  left = 1_000_000; d.edit("y".repeat(3_000_000)); const p1 = d.save(); await sleep(600); const one = said.at(-1);
  L.writeDelay = 700; left = 4_000_000; o2.d.edit("z".repeat(3_000_000)); const p2 = o2.d.save(); await sleep(50); const both = [d.saving(), o2.d.saving()];
  await p2; const less = d.saving(); left = 500_000; const more = d.saving(); left = 0; await p1;
  ok(one === "Saving, 2.0 of 3.0 MB" && both.join() === "Saving…,Saving…" && less === "Saving…" && more === "Saving, 2.5 of 3.0 MB" && d.state().kind === "clean" && o2.d.state().kind === "clean", "two large saves at once: Saving… with no number while they overlap, and never a smaller one after it", { one, both, less, more });
  o2.d.dispose(); L.writeDelay = 0;
  said.length = 0; left = 1000; d.edit("small"); await d.save();
  ok(!said.length, "…a small one doesn't", said);
  d.dispose();
}

{
  // (one that goes in pieces: waited for while they arrive, however long; given up, no more of it is sent)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const write = L.writeIfUnchanged; let way, land;
  L.writeIfUnchanged = (p, b, sha, by, file, w) => { way = w; return new Promise((ok, no) => { land = async () => ok(await write(p, b, sha)); w.signal.addEventListener("abort", () => no(new Error("it took too long"))); }); };
  // (its own time is over after 0.3 s; that of a piece, after 30 s)
  L.takes = () => -29_700;
  d.edit("ab"); const p = d.save(); await until(() => way); way.moved(); await sleep(700);
  const st = d.state().kind; await land(); await p;
  ok(st === "saving" && !way.signal.aborted && d.state().kind === "clean" && L.now("/w.txt") === "ab", "a save whose pieces still arrive isn't given up", { st, now: d.state() });
  way = null; d.movedAt = 0;
  d.edit("abc"); await d.save();
  ok(d.state().kind === "failed" && way.signal.aborted, "one that has stopped moving is, and no more of it is sent", d.state());
  L.takes = () => 0; L.writeIfUnchanged = write; await d.retry(); await until(() => d.state().kind === "clean");
  // (closed: as long as it moves it's waited for; else it's stopped before a copy is made)
  way = null; L.writeIfUnchanged = (p, b, sha, by, file, w) => { way = w; return new Promise((ok, no) => { land = async () => ok(await write(p, b, sha)); w.signal.addEventListener("abort", () => no(new Error("it took too long"))); }); };
  d.edit("abcd"); void d.save(); await until(() => way); way.moved();
  let over = false; const c = d.close(200).then((x) => { over = true; return x; }); await sleep(600); const early = over; await land();
  ok(!early && (await c) === null && L.now("/w.txt") === "abcd" && !L.creates.length, "closed while its pieces arrive: waited for, and no copy", { early, creates: L.creates });
  const M = stand({ "/w.txt": "a" }); M.quiet = true; const { d: e } = open(M, "/w.txt"); await e.ready();
  let w2 = null, atCopy = null; const create = M.create;
  M.writeIfUnchanged = (p, b, sha, by, file, w) => { w2 = w; return new Promise(() => {}); };
  M.create = (...x) => { atCopy = w2.signal.aborted; return create(...x); };
  e.edit("ab"); void e.save(); await until(() => w2);
  const kept = await e.close(200);
  ok(kept === null && atCopy === true && M.now("/w (copy).txt") === "ab", "closed while nothing of it moves: no more of it is sent, then a copy", { kept, atCopy, creates: M.creates });
}

{
  // (two large ones at once, in pieces: each says how much of its own has arrived)
  const L = stand({ "/w.txt": "a", "/v.txt": "a" }); L.left = () => 9e6; const ways = new Map(), write = L.writeIfUnchanged;
  L.writeIfUnchanged = (p, b, sha, by, file, w) => new Promise((ok) => ways.set(p, { w, land: async () => ok(await write(p, b, sha)) }));
  const docs = []; for (const p of ["/w.txt", "/v.txt"]) { const { d } = open(L, p); await d.ready(); d.ev.moves = () => {}; d.edit("x".repeat(3_000_000)); docs.push([d, d.save()]); }
  await until(() => ways.size === 2); await sleep(700);
  const [a, b] = docs.map((x) => x[0]), w = ways.get("/w.txt").w, says = () => [a.saving(), b.saving()].join(" | ");
  const said = [says()]; w.moved(1_000_000); ways.get("/v.txt").w.moved(); said.push(says()); ways.get("/v.txt").w.moved(500_000); w.moved(2_500_000); said.push(says()); w.moved(3_000_000); said.push(says());
  for (const x of ways.values()) await x.land(); for (const [, p] of docs) await p;
  ok(said.join("; ") === "Saving… | Saving…; Saving, 1.0 of 3.0 MB | Saving…; Saving, 2.5 of 3.0 MB | Saving, 0.5 of 3.0 MB; Saving… | Saving, 0.5 of 3.0 MB", "two large saves in pieces at once: each says how much of it has arrived", said);
  a.dispose(); b.dispose();
}

{
  // (closed, and what's typed goes into a copy that takes long: nothing goes into the file any more, by a retry or a save in line)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const create = L.create, off = () => Object.assign(new Error("the save took too long"), { code: "offline" }); let tries = 0;
  L.writeIfUnchanged = (p, b, sha, by, file, w) => { tries++; return new Promise((ok, no) => { if (w.signal.aborted) no(off()); w.signal.addEventListener("abort", () => no(off())); }); };
  L.create = async (...x) => { await sleep(1000); return create(...x); };
  d.wait = 200; d.edit("ab"); void d.save(); await until(() => tries === 1);
  const closed = d.close(200); await sleep(500); void d.save(); const kept = await closed; await sleep(700);
  ok(kept === null && tries === 1 && L.now("/w.txt") === "a" && L.now("/w (copy).txt") === "ab", "closed into a copy: the file isn't written after that", { kept, tries, file: L.now("/w.txt"), creates: L.creates });
}
{
  // (the copy can't be made either: still open, and tried again by itself)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const write = L.writeIfUnchanged, create = L.create, off = () => Object.assign(new Error("the save took too long"), { code: "offline" }); let tries = 0;
  L.writeIfUnchanged = (p, b, sha, by, file, w) => { tries++; return new Promise((ok, no) => w.signal.addEventListener("abort", () => no(off()))); };
  L.create = async () => { await sleep(500); throw off(); };
  d.wait = 200; d.edit("ab"); void d.save(); await until(() => tries === 1);
  const kept = await d.close(200), during = tries; L.writeIfUnchanged = write; L.create = create;
  ok(kept?.text === "ab" && during === 1 && (await until(() => d.state().kind === "clean", 3000)) && L.now("/w.txt") === "ab", "no copy could be made: the text is handed back, and the save tried again", { kept, during, st: d.state() });
  d.dispose();
}
for (const how of ["Save as new", "a close"]) for (const moves of [true, false]) {
  // (the file is gone; what is typed goes into a new one, in pieces: as long as they arrive it's waited for; else no more is sent)
  const L = stand({ "/w.txt": "a" }); L.quiet = true; const { d } = open(L, "/w.txt"); await d.ready();
  const create = L.create; let way = null, aborted = 0;
  L.create = (p, b, by, w) => { way = w; return new Promise((ok, no) => { const t = setTimeout(() => ok(create(p, b)), 900); w.signal.addEventListener("abort", () => { aborted++; clearTimeout(t); no(Object.assign(new Error("the save took too long"), { code: "offline" })); }); }); };
  d.edit("ab"); await L.theirs("/w.txt", null); await d.changedElsewhere(); await until(() => d.state().kind === "conflict");
  L.takes = () => (how === "a close" ? -9_700 : -29_700);
  const done = how === "a close" ? d.close(100) : d.saveAsNew(); await until(() => way); if (moves) way.moved(1);
  const kept = await done; await sleep(moves ? 0 : 900);
  const at = how === "a close" ? "/w (copy).txt" : "/w.txt";
  if (moves) ok(!aborted && L.now(at) === "ab" && !d.failedChoice && (how === "a close" ? kept === null : d.state().kind === "clean"), `${how}, in pieces that arrive: made, however long it takes`, { kept, st: d.state(), why: d.failedChoice, creates: L.creates });
  else ok(aborted === 1 && !L.creates.length && (how === "a close" ? kept?.text === "ab" : d.state().kind === "conflict" && !!d.failedChoice), `${how} that stops moving: said, and nothing is made after that`, { kept, st: d.state(), aborted, creates: L.creates });
  d.dispose();
}

console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} passed`);
process.exit(fails ? 1 : 0);
