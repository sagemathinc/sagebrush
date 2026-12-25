// A save of a host's folder (host/src/drive/save.ts) in which files were moved, one step for each file: what was in a file
// that was saved is in every version there is on the way, also when another file has its old name by now; and what can't
// be read, or is too big, keeps what was saved of it, whatever it's called now.
//   bun web/cloud/hostdrive/test-drive-moves.mjs
// ci: checks.3 order=60 runner=bun
import { chmodSync, mkdtempSync, rmSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-moves");
const root = mkdtempSync(join(tmpdir(), "sbdrivem-"));
const { store, put, mv, volumeStore, saveIn, copyOf, same } = await workshop(root);

// (the versions of a volume as they come, each read back: `every` says what has to be in all of them)
const watched = async (v, every) => {
  const real = await volumeStore(v), seen = { n: 0, lost: [] };
  const store = { get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => real.create(p, b), swap: async (p, b, e) => { const r = await real.swap(p, b, e), c = Object.values((await copyOf(v)).files).map(String); seen.n++; for (const t of every) if (!c.includes(t)) seen.lost.push(`${seen.n}: ${t.slice(0, 12)}`); return r; } };
  return { store, seen };
};
const one = { files: 1 };
const round = async (name, before, change, every, want) => {
  const v = await store.volume(), dir = join(root, name), st = join(root, `${name}-s`);
  Object.entries(before).forEach(([p, t], i) => put(dir, p, t, 100 + i));
  await saveIn(v, dir, { state: st });
  change(dir);
  const w = await watched(v, every), r = await saveIn(v, dir, { state: st, store: w.store, step: one }), c = (await copyOf(v)).files;
  return { ok: !r.error && !w.seen.lost.length && same(c, want), n: w.seen.n, lost: w.seen.lost, why: r.error?.message, files: Object.keys(c) };
};
const turned = await round("turned", { "current.csv": "the first\n", "b.txt": "b\n" }, (d) => { mv(d, "current.csv", "old/one.csv"); put(d, "current.csv", "the second\n", 20); }, ["the first\n", "b\n"], { "old/one.csv": "the first\n", "current.csv": "the second\n", "b.txt": "b\n" });
ok(turned.ok && turned.n === 2, "a file moved away, and a new one with its name: what was in it is in every version", turned);
const logs = await round("logs", { log: "log now\n", "log.1": "log one\n", "log.2": "log two\n", "log.3": "log three\n" }, (d) => { mv(d, "log.3", "log.4"); mv(d, "log.2", "log.3"); mv(d, "log.1", "log.2"); mv(d, "log", "log.1"); put(d, "log", "anew\n", 10); }, ["log now\n", "log one\n", "log two\n", "log three\n"], { log: "anew\n", "log.1": "log now\n", "log.2": "log one\n", "log.3": "log two\n", "log.4": "log three\n" });
ok(logs.ok && logs.n === 5, "…a row of them, each moved to the next one's name", logs);
const swapped = await round("swapped", { a: "what a had\n", b: "what b had, longer\n", c: "what c had, longer still\n", d: "d\n" }, (d) => { mv(d, "a", "t"); mv(d, "b", "a"); mv(d, "c", "b"); mv(d, "t", "c"); put(d, "d", "d again\n", 10); }, ["what a had\n", "what b had, longer\n", "what c had, longer still\n"], { a: "what b had, longer\n", b: "what c had, longer still\n", c: "what a had\n", d: "d again\n" });
ok(swapped.ok && swapped.n === 2, "…and names exchanged: in one step", swapped);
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
}
{
  const v = await store.volume(), dir = join(root, "grown"), st = join(root, "grown-s");
  put(dir, "log", "small\n"); put(dir, "b", "b\n"); await saveIn(v, dir, { state: st });
  mv(dir, "log", "log.1"); truncateSync(join(dir, "log.1"), (64 << 20) + 1);
  const r = await saveIn(v, dir, { state: st });
  ok(!r.error && r.left.big === 1 && same((await copyOf(v)).files, { log: "small\n", b: "b\n" }), "a file that grew too big and was renamed keeps its saved version, under the old name", r.error?.message);
}
done();
