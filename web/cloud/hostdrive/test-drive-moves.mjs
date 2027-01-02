// A save of a host's folder (host/src/drive/save.ts) in which files were moved, one step for each file: what was in a file
// that was saved is in every version there is on the way, also when another file has its old name by now; and what can't
// be read, or is too big, keeps what was saved of it, whatever it's called now.
//   bun web/cloud/hostdrive/test-drive-moves.mjs
// ci: checks.3 order=60 runner=bun
import { Database } from "bun:sqlite";
import { chmodSync, copyFileSync, linkSync, lstatSync, mkdtempSync, rmSync, statSync, truncateSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-moves");
const root = mkdtempSync(join(tmpdir(), "sbdrivem-"));
const { store, put, mv, volumeStore, saveIn, copyOf, same } = await workshop(root);

// (the versions of a volume as they come, `n` of them, each read back: `every` says what has to be in all of them.  `more`: how often HEAD moved without
//  a new one, as when the last step found nothing changed, and only says that the save is over)
const watched = async (v, every) => {
  const real = await volumeStore(v), seen = { n: 0, more: 0, lost: [] }; let was = null;
  const store = { get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => real.create(p, b), swap: async (p, b, e) => { const r = await real.swap(p, b, e), now = p === "HEAD" ? JSON.parse(new TextDecoder().decode(b)).snapshot : was; if (now === was) seen.more++; else { was = now; seen.n++; } const c = Object.values((await copyOf(v)).files); for (const t of every) if (!c.some((b) => b.equals(Buffer.from(t)))) seen.lost.push(`${seen.n}: ${String(t.slice(0, 12))}`); return r; } };
  return { store, seen };
};
const one = { files: 1 };
const round = async (name, before, change, every, want) => {
  const v = await store.volume(), dir = join(root, name), st = join(root, `${name}-s`);
  Object.entries(before).forEach(([p, t], i) => put(dir, p, t, 100 + i));
  await saveIn(v, dir, { state: st });
  change(dir);
  const w = await watched(v, every), r = await saveIn(v, dir, { state: st, store: w.store, step: one }), c = (await copyOf(v)).files;
  return { ok: !r.error && !w.seen.lost.length && same(c, want), n: w.seen.n, more: w.seen.more, lost: w.seen.lost, why: r.error?.message, files: Object.keys(c) };
};
const turned = await round("turned", { "current.csv": "the first\n", "b.txt": "b\n" }, (d) => { mv(d, "current.csv", "old/one.csv"); put(d, "current.csv", "the second\n", 20); }, ["the first\n", "b\n"], { "old/one.csv": "the first\n", "current.csv": "the second\n", "b.txt": "b\n" });
ok(turned.ok && turned.n === 2 && turned.more <= 1, "a file moved away, and a new one with its name: what was in it is in every version", turned);
const logs = await round("logs", { log: "log now\n", "log.1": "log one\n", "log.2": "log two\n", "log.3": "log three\n" }, (d) => { mv(d, "log.3", "log.4"); mv(d, "log.2", "log.3"); mv(d, "log.1", "log.2"); mv(d, "log", "log.1"); put(d, "log", "anew\n", 10); }, ["log now\n", "log one\n", "log two\n", "log three\n"], { log: "anew\n", "log.1": "log now\n", "log.2": "log one\n", "log.3": "log two\n", "log.4": "log three\n" });
ok(logs.ok && logs.n === 5, "…a row of them, each moved to the next one's name", logs);
const swapped = await round("swapped", { a: "what a had\n", b: "what b had, longer\n", c: "what c had, longer still\n", d: "d\n" }, (d) => { mv(d, "a", "t"); mv(d, "b", "a"); mv(d, "c", "b"); mv(d, "t", "c"); put(d, "d", "d again\n", 10); }, ["what a had\n", "what b had, longer\n", "what c had, longer still\n"], { a: "what b had, longer\n", b: "what c had, longer still\n", c: "what a had\n", d: "d again\n" });
ok(swapped.ok && swapped.n === 2, "…and names exchanged: in one step", swapped);
const copied = await round("copied", { log: "the first\n", copy: "before it\n" }, (d) => { const { atime, mtime } = statSync(join(d, "log")); copyFileSync(join(d, "log"), join(d, "copy")); utimesSync(join(d, "copy"), atime, mtime); put(d, "log", "the second\n", 10); }, ["the first\n"], { log: "the second\n", copy: "the first\n" });
ok(copied.ok && copied.n === 2, "…and what was copied with its time, and then written over", copied);
{
  // (big files, exchanged, of one size and time; and by turns, with a new one beside them. Sizes as a save's own steps are,
  //  each a sixteenth of it: a step's 32 MB, and the 128 MB that may be exchanged)
  const MB = 1 << 16, sixteenth = { bytes: 32 * MB, tied: 128 * MB }, fill = (n, c) => Buffer.alloc(n * MB, `${c} was here `);
  const big = async (name, before, change, { lost = false } = {}) => {
    const v = await store.volume(), dir = join(root, name), st = join(root, `${name}-s`), t = Date.now() / 1000 - 500, every = Object.values(before);
    for (const [p, b] of Object.entries(before)) utimesSync(put(dir, p, b), t, t);
    await saveIn(v, dir, { state: st });
    if (lost) rmSync(st, { recursive: true });
    change(dir);
    const w = await watched(v, every), r = await saveIn(v, dir, { state: st, store: w.store, step: sixteenth });
    return { r, c: (await copyOf(v)).files, seen: w.seen, dir };
  };
  const A = fill(17, "a"), B = fill(17, "b"), swap = (d) => { mv(d, "A", "t"); mv(d, "B", "A"); mv(d, "t", "B"); };
  for (const lost of [false, true]) {
    const x = await big(`alike-${lost}`, { A, B }, swap, { lost });
    ok(!x.r.error && !x.seen.lost.length && same(x.c, { A: B, B: A }), `two files of one size and time, exchanged${lost ? ", and the list of what was saved lost" : ""}: both are in every version`, [x.r.error?.message, x.seen, Object.keys(x.c)]);
  }
  // (one of them by way of another disk: another file, as it was)
  const over = await big("disk", { A, B }, (d) => { const { atime, mtime } = statSync(join(d, "A")); mv(d, "A", "t"); mv(d, "B", "A"); copyFileSync(join(d, "t"), join(d, "B")); utimesSync(join(d, "B"), atime, mtime); rmSync(join(d, "t")); });
  ok(!over.r.error && !over.seen.lost.length && same(over.c, { A: B, B: A }), "…and one of them by way of another disk", [over.r.error?.message, over.seen]);
  const P = fill(58, "p"), Q = fill(8, "q"), R = fill(59, "r"), Z = fill(10, "z");
  const y = await big("turns", { A: P, B: Q, C: R }, (d) => { mv(d, "A", "t"); mv(d, "B", "A"); mv(d, "C", "B"); mv(d, "t", "C"); put(d, "Z", Z, 30); });
  ok(!y.r.error && !y.seen.lost.length && same(y.c, { A: Q, B: R, C: P, Z }), "names exchanged among files of nearly the most that may be, with a new file beside them: in one step still", [y.r.error?.message, y.seen, Object.keys(y.c)]);
}
{
  // (many files of one size and time, and the list lost: steps of the usual size)
  const v = await store.volume(), dir = join(root, "many"), t = Date.now() / 1000 - 500;
  for (let i = 0; i < 300; i++) utimesSync(put(dir, `f${i}`, `file ${1000 + i}\n`), t, t);
  await saveIn(v, dir);
  put(dir, "f0", "another\n", 20);
  const parts = [], r = await saveIn(v, dir, { step: { files: 50 }, progress: (p) => parts.push(p.files) });
  ok(!r.error && parts.length >= 7 && parts.every((n, i) => !i || n - parts[i - 1] <= 50), "many files of one size and time, and the list of what was saved lost: no step has more than it may", [r.error?.message, parts]);
}
/** The list of what was saved, gone from a host's own folder. */
const forget = (name) => { for (const x of ["", "-wal", "-shm"]) rmSync(join(root, `${name}-s`, `saved.sqlite${x}`), { force: true }); };
if (process.getuid?.() !== 0) {
  // (what can't be read and has another name by now)
  const shut = async (name, mode, before, change, open, kept, want) => {
    const v = await store.volume(), dir = join(root, name), st = join(root, `${name}-s`), at = [];
    for (const [p, t] of Object.entries(before)) put(dir, p, t, 100);
    await saveIn(v, dir, { state: st });
    change(dir, mode);
    for (let i = 0; i < 3; i++) { const r = await saveIn(v, dir, { state: st }); at.push([r.error?.message ?? null, r.left?.unreadable, same((await copyOf(v)).files, kept)]); }
    chmodSync(join(dir, open), open.includes(".") ? 0o644 : 0o755);
    const r = await saveIn(v, dir, { state: st }), c = (await copyOf(v)).files;
    return { ok: at.every(([e, n, k]) => !e && n > 0 && k) && !r.error && same(c, want), at, files: Object.keys(c) };
  };
  const files = { "draft/doc.txt": "the text\n", "draft/in/deep.txt": "deep\n", "gone/x.txt": "x\n" };
  for (const [name, mode] of [["none", 0], ["names", 0o444]]) {
    const s = await shut(`shut-${name}`, mode, files, (d, m) => { rmSync(join(d, "gone"), { recursive: true }); mv(d, "draft", "finished"); chmodSync(join(d, "finished"), m); }, "finished", { "draft/doc.txt": "the text\n", "draft/in/deep.txt": "deep\n" }, { "finished/doc.txt": "the text\n", "finished/in/deep.txt": "deep\n" });
    ok(s.ok, `a folder that can't be ${mode ? "entered" : "read"} and was renamed: its files stay in the copy at every save, what was deleted goes; it can be read again: under the new name only`, s);
  }
  const over = await shut("shut-over", 0, { "a/draft/doc.txt": "the text\n" }, (d, m) => { mv(d, "a", "b"); chmodSync(join(d, "b/draft"), m); put(d, "a/draft/doc2.txt", "another\n", 10); }, "b/draft", { "a/draft/doc.txt": "the text\n", "a/draft/doc2.txt": "another\n" }, { "a/draft/doc2.txt": "another\n", "b/draft/doc.txt": "the text\n" });
  ok(over.ok, "…in a folder that was renamed, with a new one in its place", over);
  const file = await shut("shut-file", 0, { "old.txt": "the text\n", "b.txt": "b\n" }, (d, m) => { mv(d, "old.txt", "new.txt"); chmodSync(join(d, "new.txt"), m); }, "new.txt", { "old.txt": "the text\n", "b.txt": "b\n" }, { "new.txt": "the text\n", "b.txt": "b\n" });
  ok(file.ok, "…a file that can't be read and was renamed", file);
  const deep = await shut("shut-deep", 0o444, { "top/mid/A": "deep\n", B: "b\n" }, (d, m) => { mv(d, "top", "new"); chmodSync(join(d, "new"), m); }, "new", { "top/mid/A": "deep\n", B: "b\n" }, { "new/mid/A": "deep\n", B: "b\n" });
  ok(deep.ok, "…a folder that can be listed but not entered, with folders in it", deep);
  const lost = await shut("shut-lost", 0, { "old.txt": "the text\n", "b.txt": "b\n", "c.txt": "gone, and no other\n" }, (d, m) => { rmSync(join(d, "c.txt")); mv(d, "old.txt", "new.txt"); chmodSync(join(d, "new.txt"), m); forget("shut-lost"); }, "new.txt", { "old.txt": "the text\n", "b.txt": "b\n" }, { "new.txt": "the text\n", "b.txt": "b\n" });
  ok(lost.ok, "…and with the list of what was saved lost", lost);
}
{
  const v = await store.volume(), dir = join(root, "grown"), st = join(root, "grown-s");
  put(dir, "log", "small\n"); put(dir, "b", "b\n"); await saveIn(v, dir, { state: st });
  mv(dir, "log", "log.1"); truncateSync(join(dir, "log.1"), (64 << 20) + 1);
  const r = await saveIn(v, dir, { state: st });
  ok(!r.error && r.left.big === 1 && same((await copyOf(v)).files, { log: "small\n", b: "b\n" }), "a file that grew too big and was renamed keeps its saved version, under the old name", r.error?.message);
  forget("grown"); put(dir, "b", "b again\n", 10);
  const r2 = await saveIn(v, dir, { state: st }), r3 = await saveIn(v, dir, { state: st });
  ok(!r2.error && !r3.error && same((await copyOf(v)).files, { log: "small\n", b: "b again\n" }), "…also with the list of what was saved lost", [r2.error?.message, r3.error?.message]);
  rmSync(join(dir, "log.1"));
  const r4 = await saveIn(v, dir, { state: st });
  ok(!r4.error && same((await copyOf(v)).files, { b: "b again\n" }), "…till that file is gone", r4.error?.message);
  linkSync(join(dir, "b"), join(dir, "c")); await saveIn(v, dir, { state: st });
  rmSync(join(dir, "c")); truncateSync(join(dir, "b"), (64 << 20) + 1);
  const r5 = await saveIn(v, dir, { state: st });
  ok(!r5.error && same((await copyOf(v)).files, { b: "b again\n" }), "one of a file's two names deleted, and the file too big now: it's kept under the name it has", r5.error?.message);
}
{
  // (the inode of a file that was deleted is given to a new one, which isn't it: here by writing it in the list, since a
  //  disk does so when it likes)
  const v = await store.volume(), dir = join(root, "again"), st = join(root, "again-s");
  put(dir, "A", "a\n"); put(dir, "B", "b\n"); await saveIn(v, dir, { state: st });
  rmSync(join(dir, "A"));
  const big = put(dir, "new", ""); truncateSync(big, (64 << 20) + 1);
  const db = new Database(join(st, "saved.sqlite")), { id } = db.query("SELECT id FROM files WHERE path = 'A'").get();
  db.query("UPDATE files SET id = ? WHERE path = 'A'").run(id.replace(/^\d+/, String(lstatSync(big).ino))); db.close();
  const r = await saveIn(v, dir, { state: st }), c = Object.keys((await copyOf(v)).files);
  ok(!r.error && r.left.big === 1 && c.join() === "B", "a new file too big to save, with the inode of one that was deleted: what was deleted goes", [r.error?.message, id, c]);
}
{
  // (a big file that has been there all along isn't what was deleted; the host's clock says the last save was long after)
  const v = await store.volume(), dir = join(root, "iso"), st = join(root, "iso-s"), save = async (days) => { const c = await volumeStore(v); return saveIn(v, dir, { state: st, store: c, now: () => Date.now() + days * 86400_000 }); };
  put(dir, "a", "a\n"); put(dir, "b", "b\n"); truncateSync(put(dir, "disk.iso", ""), (64 << 20) + 1);
  await save(3);
  rmSync(join(dir, "a")); forget("iso");
  const r = await save(3), c = await copyOf(v);
  // (a core without parts leaves it out)
  ok(!r.error && same(c.files, { b: "b\n", ...(c.repo.parts ? { "disk.iso": Buffer.alloc((64 << 20) + 1) } : {}) }), "the list lost, a file deleted, and one over 64 MB that was there before: what was deleted goes", r.error?.message);
}
if (process.getuid?.() !== 0) {
  // (a first save that was stopped knows which folders it saved from)
  const v = await store.volume(), dir = join(root, "half"), st = join(root, "half-s"), real = await volumeStore(v);
  put(dir, "d/x", "x\n"); put(dir, "e/y", "y\n"); put(dir, "shut/z", "z\n");
  let n = 0;
  const r0 = await saveIn(v, dir, { state: st, step: one, store: { get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => { if (n >= 2) throw new Error("stopped"); return real.create(p, b); }, swap: async (p, b, e) => { const x = await real.swap(p, b, e); n++; return x; } } });
  const had = Object.keys((await copyOf(v)).files), gone = had[0].split("/")[0];
  rmSync(join(dir, gone), { recursive: true }); chmodSync(join(dir, "shut"), 0);
  const r = await saveIn(v, dir, { state: st }), c = Object.keys((await copyOf(v)).files);
  chmodSync(join(dir, "shut"), 0o755);
  ok(r0.error?.message === "stopped" && had.length === 2 && gone !== "shut" && !r.error && !c.some((p) => p.startsWith(gone + "/")), "a first save stopped half way, a folder it saved from deleted, and another that can't be read: what was deleted goes", [r0.error?.message, had, r.error?.message, c]);
}
done();
