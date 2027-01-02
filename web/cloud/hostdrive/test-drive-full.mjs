// Folders with more files than their list can have, and copies near what can be put back (host/src/drive/save.ts, walk.ts):
// what a version has is decided by the folder as it is; nothing that's saved leaves the copy for a limit, and no version
// on the way lacks a file that was moved, or is one that can't be put back. Rows, and then saves of a folder in which files
// are written, moved and deleted at random (SEED, ROUNDS).
//   bun web/cloud/hostdrive/test-drive-full.mjs
// ci: checks.8 order=61 runner=bun
import { chmodSync, mkdtempSync, renameSync, rmSync, truncateSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { look } from "../../../host/src/drive/look.ts";
import { fileEntry, folderEntry } from "../../../host/src/drive/walk.ts";
import { check } from "../../../host/test/kit.mjs";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-full");
const root = mkdtempSync(join(tmpdir(), "sbdrivef-"));
const { store, put, mv, RULES, volumeStore, saveIn, copyOf, same } = await workshop(root);
const up = (p) => p.slice(0, Math.max(0, p.lastIndexOf("/"))), base = (p) => p.slice(p.lastIndexOf("/") + 1);

/** What's wrong with a version of these files: {path: bytes}; null when nothing is. */
const wrong = (files, list, max) => {
  const lists = new Map([["", 0]]), add = (d, n) => lists.set(d, lists.get(d) + n);
  const folder = (d) => { if (lists.has(d)) return; folder(up(d)); lists.set(d, 0); add(up(d), folderEntry(base(d))); };
  for (const [p, b] of Object.entries(files)) { folder(up(p)); add(up(p), fileEntry(base(p), b.length)); }
  const long = [...lists].filter(([, n]) => n > list).map(([d]) => d || ".");
  return long.length ? `the list of ${long}` : Object.keys(files).length + lists.size - 1 > 2 * max ? "too many to be put back" : null;
};
/** A volume whose versions are each looked at as they come: `each` gives what's wrong with one, or null. */
async function watched(v, each) {
  const real = await volumeStore(v), bad = [];
  return { bad, store: { get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => real.create(p, b), swap: async (...a) => { const e = await real.swap(...a), x = each((await copyOf(v)).files); if (x) bad.push(x); return e; } } };
}

// ---- rows: a list of 400 bytes has room for two files of a byte (172 each), or for one and a folder (160)
let k = 0;
/** a folder saved, changed, and saved till it's at rest (three times at most) */
async function twice(before, change, o = {}) {
  const v = await store.volume(), dir = join(root, `row${++k}`), state = join(root, `row${k}-state`), step = { list: o.list ?? 400, max: o.max };
  Object.entries(before).forEach(([p, t], i) => put(dir, p, t, 1000 + i));
  const first = await saveIn(v, dir, { state, step }), had = (await copyOf(v)).files;
  change(dir);
  const w = await watched(v, (files) => { const lost = (o.every ?? []).filter((t) => !Object.values(files).some((b) => b.toString() === t)); return lost.length ? `without ${lost}` : wrong(files, step.list, step.max ?? 1e6); });
  // (what was written in the last two seconds is looked at again in any case)
  await Bun.sleep(2100);
  const saves = [];
  for (let i = 0; i < 3 && (!i || saves.at(-1).again); i++) saves.push(await saveIn(v, dir, { state, step: { ...step, ...o.step }, store: w.store, rules: o.rules }));
  const files = (await copyOf(v)).files, r = saves.at(-1);
  return { v, dir, state, step, first, r, saves: saves.length, code: r.error?.code, full: r.error?.full, left: r.left, kept: same(files, Object.fromEntries(Object.entries(had).map(([p, b]) => [p, b]))), files, bad: w.bad, is: (want) => !r.error && !w.bad.length && same(files, want), told: () => [r.error?.message, r.error?.full, r.left, saves.length, Object.keys(files), w.bad] };
}
{
  const a = await twice({ "d/x": "X", "d/y": "Y" }, (d) => mv(d, "d/x", "d/z"), { every: ["X", "Y"] });
  ok(a.is({ "d/y": "Y", "d/z": "X" }) && a.saves === 1, "a file renamed in a folder whose list is full: saved, and at rest at once", a.told());
  const ten = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`d/${i}`, `${i}`])), { "d/3": _, ...rest } = ten;
  const b = await twice(ten, (d) => mv(d, "d/3", "d/new"), { list: 1890, every: Object.values(ten) });
  ok(b.is({ ...rest, "d/new": "3" }) && b.saves === 1, "…and in a longer one that is all but full", b.told());
}
{
  const a = await twice({ "d/x": "X", "d/y": "Y" }, (d) => { mv(d, "d/x", "d/z"); rmSync(join(d, "d/y")); put(d, "d/x", "N", 10); }, { every: ["X"] });
  ok(a.is({ "d/x": "N", "d/z": "X" }) && a.saves === 1, "a file moved, another deleted and a new one in its place: the moved one is in every version", a.told());
  const names = ["a", "b"], b = await twice(Object.fromEntries(names.map((n) => [`d/old-${n}`, n])), (d) => { for (const n of names) mv(d, `d/old-${n}`, `d/new-${n}`); put(d, "e/large", Buffer.alloc(200_000, 7), 10); }, { step: { files: 1 }, every: names });
  ok(!b.r.error && !b.bad.length && Object.keys(b.files).sort().join() === "d/new-a,d/new-b,e/large" && b.saves === 1, "all of a full folder renamed: one version has the old names, the next the new ones", b.told());
  const four = { a: "1", b: "2", c: "3", d: "4" }, c = await twice(four, (d) => { for (const n of "abcd") mv(d, n, `to/in/${n}`); }, { list: 1e6, max: 4, step: { files: 1 }, every: Object.values(four) });
  ok(c.is({ "to/in/a": "1", "to/in/b": "2", "to/in/c": "3", "to/in/d": "4" }), "as many files as can be saved, all moved: no version on the way is more than can be put back", c.told());
}
{
  const a = await twice({ "d/x": "X", "d/y": "Y" }, (d) => { put(d, "d/z", "Z"); put(d, "e/a", "a"); put(d, "e/b", "b"); }, { max: 2 });
  ok(a.code === "many" && a.kept && !a.bad.length && a.full?.[0]?.path === "d", "a folder that's saved has too many files by now: it stops and says which, and the copy is as it was", a.told());
  const m = await twice({ "d/x": "X", "d/y": "Y" }, (d) => { put(d, "d/CACHEDIR.TAG", "Signature: 8a477f597d28d172789f06886806bc55\n"); put(d, "side", "s"); });
  ok(m.code === "many" && m.kept && m.full?.[0]?.path === "d", "…also one that a program has marked as a cache since", m.told());
  const b = await twice({ "d/x": "X", "d/y": "Y" }, (d) => { put(d, "d/z", "Z"); put(d, "d/sub/a", "a"); put(d, "side", "s"); });
  ok(b.code === "many" && b.kept && JSON.stringify(b.full) === '[{"path":"d","files":3}]', "…once, with its number of files", b.told());
  rmSync(join(b.dir, "d/z"));
  const less = await saveIn(b.v, b.dir, { state: b.state, step: { list: 600 } });
  ok(!less.error && same((await copyOf(b.v)).files, { "d/x": "X", "d/y": "Y", "d/sub/a": "a", side: "s" }), "with fewer files in it again, it's saved", [less.error?.message]);
  put(b.dir, "d/z", "Z");
  const out = await saveIn(b.v, b.dir, { state: b.state, step: { list: 600 }, rules: { skip: ["/d"] } });
  ok(!out.error && same((await copyOf(b.v)).files, { side: "s" }), "or left out by the person: the rest is", [out.error?.message]);
}
{
  const a = await twice({ side: "s" }, (d) => { for (const n of "xyz") put(d, `d/${n}`, n); put(d, "d/sub/a", "a"); });
  ok(a.is({ side: "s", "d/sub/a": "a" }) && a.left.full === 1 && a.left.fullFiles === 3 && a.left.names.filter((n) => n.why === "full").map((n) => n.path).join() === "d", "too many files in a folder that never was saved: named once, with their number; the folders in it are saved", a.told());
  const b = await twice({ "d/sub/a": "a", side: "s" }, (d) => { for (const n of "xyz") put(d, `d/${n}`, n); rmSync(join(d, "d/sub/a")); put(d, "d/sub/b", "b"); });
  ok(b.is({ "d/sub/b": "b", side: "s" }), "what's deleted in a folder of such a one leaves the copy", b.told());
  const c = await twice({ m: "M", side: "s" }, (d) => { put(d, "d/x", "x"); put(d, "d/y", "y"); mv(d, "m", "d/m"); });
  ok(c.code === "many" && c.kept && c.full?.[0]?.path === "d", "a saved file moved into one with too many: it doesn't leave the copy; the save stops and says which folder", c.told());
  const e = await twice({ m: "M", side: "s" }, (d) => { put(d, "d/x", "x"); put(d, "d/y", "y"); mv(d, "m", "d/m"); put(d, "m", "N", 10); });
  ok(e.code === "many" && e.kept, "…also when another has its name by now", e.told());
  rmSync(c.state, { recursive: true });
  const again = await saveIn(c.v, c.dir, { state: c.state, step: c.step });
  ok(again.error?.code === "many" && same((await copyOf(c.v)).files, { m: "M", side: "s" }), "…and when the host's list is lost", [again.error?.message]);
}
{
  // (one that has grown too big keeps its saved version: it needs its place in the list beside the new ones)
  const a = await twice({ "d/x": "X", side: "s" }, (d) => { truncateSync(join(d, "d/x"), (64 << 20) + 1); put(d, "d/y", "y"); put(d, "d/z", "z"); });
  ok(a.code === "many" && a.kept && !a.bad.length && JSON.stringify(a.full) === '[{"path":"d","files":0}]', "too many only with what's kept of a file that's too big now: it stops and says where, before a version that can't be made", a.told());
  const l = await look({ folder: a.dir, ms: 10_000, rules: RULES, stopped: a.full }, a.step), m = await look({ folder: a.dir, ms: 10_000, rules: { ...RULES, skip: ["/d"] }, stopped: a.full }, a.step);
  ok(l.stopped === "files" && JSON.stringify(l.leave) === '[{"rule":"/d","files":2}]' && m.stopped === null, "…and that one is offered to be left out", [l.stopped, l.leave, m.stopped]);
}
if (process.getuid?.() !== 0) {
  const a = await twice({ "d/x": "X", "d/y": "Y" }, (d) => { mv(d, "d/x", "d/z"); chmodSync(join(d, "d/z"), 0); });
  ok(same(a.files, { "d/x": "X", "d/y": "Y" }) && !a.r.error && !a.bad.length && a.left.unreadable === 1, "a renamed file that can't be read, in a full folder: it stays under its old name", a.told());
  const b = await twice({ "e/x": "X", "e/y": "Y" }, (d) => { mv(d, "e/x", "d/x"); chmodSync(join(d, "d/x"), 0); put(d, "e/w", "w"); });
  ok(b.code === "many" && b.kept && !b.bad.length && JSON.stringify(b.full) === '[{"path":"e","files":0}]', "…and where there's no room for that name beside the new ones: it stops, and the copy is as it was", b.told());
}
{
  // (stopped after the first of them is stored: HEAD is the old version still, and what's stored isn't sent again)
  const v = await store.volume(), dir = join(root, "stops"), state = join(root, "stops-state"), step = { list: 400, files: 1 }, big = (c) => Buffer.alloc(300_000, 0).map((_, i) => (i * 7919 * c + (i >> 8) * c) & 255);
  put(dir, "d/a", "1", 100); put(dir, "d/b", "2", 100);
  await saveIn(v, dir, { state, step });
  for (const n of "ab") rmSync(join(dir, `d/${n}`));
  put(dir, "d/p", big(3), 50); put(dir, "d/q", big(5), 50);
  const real = await volumeStore(v); let n = 0;
  const r = await saveIn(v, dir, { state, step, store: { get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => real.create(p, b), swap: (...a) => { if (++n > 1) throw new Error("the line is down"); return real.swap(...a); } } });
  const between = (await copyOf(v)).files, r2 = await saveIn(v, dir, { state, step }), last = (await copyOf(v)).files;
  ok(r.error && same(between, { "d/a": "1", "d/b": "2" }) && !r2.error && Object.keys(last).join() === "d/p,d/q" && last["d/q"].equals(Buffer.from(big(5))) && r2.sent < 450_000, "stopped on the way: the version before is there whole, and the next goes on from what's stored", [r.error?.message, Object.keys(between), r2.error?.message, r2.sent, Object.keys(last)]);
}
{
  const v = await store.volume(), O = join(root, "alone"); for (let i = 0; i < 60; i++) put(O, `g${i}`, "x");
  const r = await saveIn(v, O, { step: { list: 4000 } });
  ok(r.error?.code === "many" && r.error.full?.[0]?.files === 60, "nothing but too many files in one folder: said, no empty copy", r.error?.full);
  const W = join(root, "wide"); for (let i = 0; i < 5; i++) put(W, `d/s${i}/f`, "x");
  const w = await saveIn(v, W, { step: { list: 400 } });
  ok(w.error?.code === "many" && w.error.full?.[0]?.path === "d", "a folder with too many folders right in it: it stops, and says which", [w.error?.message, w.error?.full]);
}

// ---- what the page is told of such a folder before it's saved
{
  const D = join(root, "looks"), rules = { ...RULES }, at = (o = {}, lim = { list: 400 }) => look({ folder: D, ms: 10_000, rules: { ...rules, ...o.rules }, ...o }, lim);
  for (const n of "xyz") put(D, `d/${n}`, n); put(D, "d/sub/a", "a"); put(D, "side", "s");
  const plain = await at(), after = await at({ stopped: [{ path: "d", files: 3 }] }), without = await at({ stopped: [{ path: "d", files: 3 }], rules: { ...rules, skip: ["/d"] } });
  ok(plain.stopped === null && plain.files === 2 && plain.left.fullFiles === 3 && !plain.leave, "one that was never saved: what can be, is", plain);
  ok(after.stopped === "files" && JSON.stringify([after.full, after.leave]) === '[[{"path":"d","files":3}],[{"rule":"/d","files":4}]]', "one for which the last save stopped: that's said, and offered to be left out", [after.stopped, after.full, after.leave]);
  ok(without.stopped === null && without.files === 1, "…and left out, the rest can be saved", without);
  const skip = Array.from({ length: 98 }, (_, i) => `n${i}`), lim = { max: 4 };
  for (const n of ["p", "q", "r"]) { put(D, `m/${n}/1`, "1"); put(D, `m/${n}/2`, "2"); }
  const some = await at({}, lim), few = await at({ rules: { ...rules, skip } }, lim), none = await at({ rules: { ...rules, skip: [...skip, "n98", "n99"] } }, lim);
  ok(some.stopped === "files" && some.leave.reduce((a, x) => a + x.files, 0) >= some.files - 4 && few.leave.length && few.leave.length <= 2 && none.stopped === "files" && !none.leave.length, "never more of them than the person's list has room for", [some.leave, few.leave, none.leave]);
}

// ---- at random
const seed0 = Number(process.env.SEED ?? 1), rounds = Number(process.env.ROUNDS ?? 14), seeds = Number(process.env.SEEDS ?? 4);
let saves = 0, stopped = 0;
const trouble = [];
for (let seed = seed0; seed < seed0 + seeds; seed++) {
  let x = seed * 2654435761 % 4294967296;
  const rnd = (n) => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 4294967296) * n); }, one = (l) => l[rnd(l.length)];
  const v = await store.volume(), dir = join(root, `model${seed}`), list = one([400, 560, 900]), max = one([4, 6, 9]);
  const state = join(root, `model${seed}-state`);
  let n = 0, edited = false, blind = false;
  // (blind: the list of what was saved was lost, and nothing was saved since. A file that's moved and written then is another
  //  one to the host, so here too)
  /** path → the file there, which stays the same one when it's moved; and what was in it when the last version was made */
  const disk = new Map(), t0 = Date.now() / 1000 - 1e6;
  let last = new Map(), has = false;
  const FOLDERS = ["", "d", "d/s", "e"], NAMES = ["a", "b", "c", "f", "g"], path = () => { const d = one(FOLDERS); return (d ? d + "/" : "") + one(NAMES); };
  const write = (p) => { if (blind && disk.has(p)) drop(p);
    const text = `${++n}`, old = disk.get(p), full = put(dir, p, text); utimesSync(full, t0 + n * 10, t0 + n * 10); if (old) { old.was.push(text); old.text = text; edited = true; } else disk.set(p, { text, was: [text] }); };
  const drop = (p) => { rmSync(join(dir, p)); disk.delete(p); };
  put(dir, ".keep/x", "");
  rmSync(join(dir, ".keep"), { recursive: true });
  const acts = {
    write: () => write(path()), more: () => { const d = one(FOLDERS); for (const m of NAMES.slice(0, 2 + rnd(4))) write((d ? d + "/" : "") + m); },
    move: () => { const from = one([...disk.keys()]), to = path(); if (!from || from === to) return; mv(dir, from, to); disk.set(to, disk.get(from)); disk.delete(from); },
    swap: () => { const a = one([...disk.keys()]), b = one([...disk.keys()]); if (!a || a === b) return; mv(dir, a, "tmp"); mv(dir, b, a); renameSync(join(dir, "tmp"), join(dir, b)); const f = disk.get(a); disk.set(a, disk.get(b)); disk.set(b, f); },
    drop: () => { const p = one([...disk.keys()]); if (p) drop(p); }, empty: () => { const d = one(FOLDERS); for (const p of [...disk.keys()]) if (up(p) === d) drop(p); },
  };
  for (let i = 0; i < rounds; i++) {
    const did = [];
    for (let j = 1 + rnd(4); j > 0; j--) { const a = one(["write", "write", "more", "move", "move", "move", "swap", "drop", "drop", "empty"]); did.push(a); acts[a](); }
    if (!edited && rnd(8) === 0) { rmSync(state, { recursive: true, force: true }); blind = true; did.push("lost"); }
    // (what the next version is to have: the rule, once more)
    const full = new Set(), want = new Map();
    const some = (d) => {
      const own = [...disk].filter(([p]) => up(p) === d), below = FOLDERS.filter((f) => f && up(f) === d && f !== d).filter(some);
      const long = own.reduce((s, [p, f]) => s + fileEntry(base(p), f.text.length), 0) + below.reduce((s, f) => s + folderEntry(base(f)), 0);
      if (long > list && own.length) full.add(d); else for (const [p, f] of own) want.set(p, f);
      return below.length > 0 || (own.length > 0 && !full.has(d));
    };
    some("");
    const dirs = new Set([...want.keys()].flatMap((p) => { const o = []; for (let d = up(p); d; d = up(d)) o.push(d); return o; }));
    const at = new Map([...disk].map(([p, f]) => [f, p])), still = [...last].some(([p, f]) => (disk.has(p) && full.has(up(p))) || (at.has(f) && full.has(up(at.get(f)))));
    const why = want.size > max || want.size + dirs.size > 2 * max ? "many" : !want.size && full.size && (last.size || !has) ? "many" : !want.size && last.size && !full.size ? "empty" : still ? "many" : null;
    // (a file that's saved, and is to be: in every version, as it was or as it is)
    const every = [...last.values()].filter((f) => at.has(f) && !full.has(up(at.get(f))));
    const w = await watched(v, (files) => { const all = new Set(Object.values(files).map(String)), gone = every.filter((f) => !f.was.some((t) => all.has(t))); return gone.length ? `${gone.map((f) => at.get(f))} isn't in a version` : Object.keys(files).length > 2 * max ? "too many files" : wrong(files, list, max); });
    const step = { list, max, files: 1 + rnd(3) }, r = await saveIn(v, dir, { state, step, store: w.store }), told = { seed, i, list, max, did, disk: [...disk.keys()], last: [...last.keys()], full: [...full] };
    saves++;
    if (w.bad.length) trouble.push({ ...told, bad: w.bad });
    if ((r.error?.code ?? r.error?.message ?? null) !== why) { trouble.push({ ...told, said: r.error?.code ?? r.error?.message ?? null, why }); break; }
    if (why) { stopped++; continue; }
    has = true;
    const files = (await copyOf(v)).files, texts = Object.fromEntries([...want].map(([p, f]) => [p, f.text]));
    if (!same(files, texts)) { trouble.push({ ...told, has: Object.keys(files), want: Object.keys(texts) }); break; }
    // (nothing changed: at rest)
    const rest = await saveIn(v, dir, { state, step, store: w.store });
    if (rest.error || rest.steps || rest.generation !== r.generation || !same((await copyOf(v)).files, texts)) { trouble.push({ ...told, rest: [rest.error?.message, rest.steps] }); break; }
    last = new Map(want); edited = blind = false;
    for (const f of disk.values()) f.was = [f.text];
  }
}
ok(!trouble.length && stopped > 0 && saves - stopped > seeds, `files written, moved, exchanged and deleted at random, ${saves} saves (${stopped} that rightly stop): each version can be put back, has every file that's to be saved, and the next save has nothing to do`, trouble.slice(0, 1));
done();
