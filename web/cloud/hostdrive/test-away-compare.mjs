// A saved copy read back from its store and compared with the folder (host/src/drive/away-compare.ts), before a folder is put away:
// the same only if every name and every byte is, and nothing is called the same that couldn't be read.
//   bun web/cloud/hostdrive/test-away-compare.mjs
// ci: checks.1 order=60 runner=bun
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { compareAway } from "../../../host/src/drive/away-compare.ts";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("away-compare");
const root = mkdtempSync(join(tmpdir(), "sbcomp-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const { core, store, put, saveIn, copyOf, volumeStore, PASS } = await workshop(root, { parts: true });
const is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, a);
const WHOLE = { whole: { leave: [] } };
let nth = 0;
const made = async (l) => {
  const v = await store.volume(), D = join(root, `d${++nth}`);
  for (const [f, b] of Object.entries(l)) put(D, f, b);
  const r = await saveIn(v, D, WHOLE); if (r.error) throw r.error;
  const { head } = await copyOf(v), s = await volumeStore(v, "ro");
  const compare = (job = {}, o = {}) => compareAway({ folder: D, password: PASS, version: head.snapshot, leave: [], ...job }, { store: s, core, ...o });
  return { v, D, head, s, compare, why: async (job, o) => (await compare(job, o)).differs.map((x) => `${x.path}: ${x.why}`), fails: (job, o) => compare(job, o).then((r) => (r.same ? "the same" : "differs"), (e) => e.why ?? e.reason ?? e.code ?? e.message) };
};
const FILES = { "a.txt": "one", "empty.txt": "", "sub/b.bin": randomBytes(3000), "sub/deep/c.txt": "three", "mid.bin": randomBytes(2_500_000) };
/** …done to it, looked at, and undone */
const x = await made(FILES), { D } = x;
// (what these rows do to a file changes the time of the folder that it's in too: that has rows of its own, test-away-save.mjs)
const ways = async (...a) => (await x.why(...a)).filter((l) => !/^(\.|sub|SUB): time$/.test(l));
const when = (f) => statSync(join(D, f)).mtimeMs / 1000;
const without = async (f, how, want, what) => {
  const p = join(D, f), t = when(f), b = readFileSync(p), { mode } = statSync(p);
  how(p, t); is(await ways(), want, what);
  rmSync(p, { recursive: true, force: true }); writeFileSync(p, b); chmodSync(p, mode); utimesSync(p, t, t);
};

{ // ---- the same
  const seen = [], r = await x.compare({}, { progress: (p) => seen.push(p) });
  is([r.same, r.files, r.folders, r.bytes, r.differsTotal], [true, 5, 2, 3 + 3000 + 5 + 2_500_000, 0], "all of it was read back and is the same");
  is([seen[0].bytes, seen.at(-1).bytes, seen.at(-1).ofBytes, seen.at(-1).files], [0, r.bytes, r.bytes, 5], "it says how far it is");
  is(await ways({}, { over: 1_000_000 }), [], "a large file is compared a part at a time");
  const { mtimeMs } = statSync(join(D, "a.txt"));
  ok(readFileSync(join(D, "a.txt"), "utf8") === "one" && statSync(join(D, "a.txt")).mtimeMs === mtimeMs && readdirSync(D).length === 4, "nothing was changed here");
}
{ // ---- each way to differ
  const flip = (at) => (p, t) => { const b = readFileSync(p); b[at] ^= 1; writeFileSync(p, b); utimesSync(p, t, t); };
  await without("sub/b.bin", flip(2999), ["sub/b.bin: bytes"], "one byte is another, with its size and time as before");
  {
    const p = join(D, "mid.bin"), t = when("mid.bin"), b = readFileSync(p); flip(2_499_999)(p, t);
    is(await ways({}, { over: 1_000_000 }), ["mid.bin: bytes"], "…the last byte of a large one"); writeFileSync(p, b); utimesSync(p, t, t);
  }
  await without("a.txt", (p, t) => { writeFileSync(p, "one more"); utimesSync(p, t, t); }, ["a.txt: bytes"], "longer than it was");
  await without("a.txt", (p) => rmSync(p), ["a.txt: gone"], "one that is no longer here");
  await without("a.txt", (p) => { rmSync(p); mkdirSync(p); }, ["a.txt: kind"], "a folder in its place");
  await without("a.txt", (p) => { rmSync(p); symlinkSync("sub/deep/c.txt", p); }, ["a.txt: kind"], "a link in its place");
  await without("a.txt", (p) => chmodSync(p, 0o755), ["a.txt: rights"], "it may be run now");
  await without("a.txt", (p) => chmodSync(p, 0o1000 | (statSync(p).mode & 0o777)), ["a.txt: rights"], "a file's sticky bit");
  await without("a.txt", (p, t) => utimesSync(p, t + 5, t + 5), ["a.txt: time"], "another time");
  { const sum = async (...l) => { for (const n of l) put(D, n, "x"); const r = await x.compare(); for (const n of l) rmSync(join(D, n)); return [r.differsTotal, r.differsSum]; }, l = Array.from({ length: 60 }, (_, i) => `n${i}`), a = await sum(...l), b = await sum(...l), c = await sum(...l.slice(1), "other");
    ok(a[0] >= 60 && /^[0-9a-f]{64}$/.test(a[1]) && a[1] === b[1] && c[0] === a[0] && c[1] !== a[1], "a sum over all that differs, also of more than are named", [a, b, c]); }
  put(D, "sub/new.txt", "x"); is(await ways(), ["sub/new.txt: new"], "a new one"); is(await ways({ leave: ["sub/new.txt"] }), [], "…which the person said may be left out"); rmSync(join(D, "sub/new.txt"));
  mkdirSync(join(D, "sub/none")); is(await ways(), ["sub/none: new"], "a new empty folder"); rmSync(join(D, "sub/none"), { recursive: true });
  renameSync(join(D, "sub"), join(D, "SUB")); is(await ways(), ["SUB: new", "sub: gone"], "a folder of another name is named once"); renameSync(join(D, "SUB"), join(D, "sub"));
  if (process.getuid() !== 0) await without("a.txt", (p) => chmodSync(p, 0), ["a.txt: unread"], "one that the disk doesn't give isn't the same");
  const t = when("a.txt");
  is(await ways({}, { opened: (p) => { if (p === "a.txt") writeFileSync(join(D, p), "one"); } }), ["a.txt: changing"], "written while it was read, even with the same in it");
  utimesSync(join(D, "a.txt"), t, t);
  is(await ways(), [], "all of it undone: the same again");
}
{ // ---- a time just before the next millisecond
  const y = await made({ "a.txt": "one" }), p = join(y.D, "b.txt"), t = spawnSync("touch", ["-d", "@1767225600.123999999", p]);
  if (t.status) console.log("(not tried: this system's touch sets no such time)");
  else { await saveIn(y.v, y.D, WHOLE); const { head } = await copyOf(y.v); is((await y.compare({ version: head.snapshot })).same, true, "a time just before the next millisecond is the same"); }
}
{ // ---- changed while it's compared, where it was compared already
  const { awayLook } = await import("../../../host/src/drive/away-look.ts"), y = await made({ "a.txt": "one", "sub/b.txt": "two", "z.txt": "z" });
  const of = async () => (await awayLook(y.D, { never: [], homes: [], extras: async () => [] })).id, id = await of(), look = { id, of };
  is((await y.compare({ look })).same, true, "looked at before and after: the same");
  for (const [what, how] of [["a file compared already is changed", (D, first) => writeFileSync(join(D, first), "new")], ["a new file in a folder listed already", (D) => put(D, "sub/new.txt", "x")]]) {
    const v = await made({ "a.txt": "one", "sub/b.txt": "two", "z.txt": "z" }), of = async () => (await awayLook(v.D, { never: [], homes: [], extras: async () => [] })).id, seen = [];
    is(await v.why({ look: { id: await of(), of } }, { opened: (p) => { seen.push(p); if (seen.length === 3) how(v.D, seen[0]); } }), [".: changing"], what);
  }
  is(await y.why({ look: { id: "another", of } }), [".: changing"], "it isn't what the yes was for");
  { let n = 0; const id = await of(); is(await y.why({ look: { id, of: async () => (n++ ? id : "another") } }), [".: changing"], "…nor when it was that only at the end"); }
  const o = await store.volume(), D2 = join(root, "ordinary"); put(D2, "a.txt", "one"); await saveIn(o, D2); const { head } = await copyOf(o);
  is(await compareAway({ folder: D2, password: PASS, version: head.snapshot, leave: [] }, { store: await volumeStore(o, "ro"), core }).catch((e) => e.code), "broken", "an ordinary copy, which has no rights and times of folders: refused");
}
{ // ---- a link's own bytes
  const y = await made({ "a.txt": "one" }); symlinkSync("x\ufffdy", join(y.D, "l")); await saveIn(y.v, y.D, WHOLE); const { head } = await copyOf(y.v), job = { version: head.snapshot };
  is(await y.why(job), [], "a link to a name with the replacement character"); rmSync(join(y.D, "l")); symlinkSync(Buffer.from([0x78, 0xff, 0x79]), join(y.D, "l"));
  is(await y.why(job), [".: time", "l: link"], "…isn't one to a name that isn't UTF-8");
}
{ // ---- what isn't known is never called the same
  is(await x.fails({ version: "0".repeat(64) }), "broken", "another version than the one that's held");
  const lacks = (key) => ({ get: async (k) => (key(k) ? null : x.s.get(k)), names: (p) => x.s.names(p) });
  is(await x.fails({}, { store: lacks((k) => k === "HEAD") }), "broken", "no copy there");
  {
    // (a core that gives a part of a large file without its end)
    const short = new Proxy(core, { get: (c, k) => (typeof c[k] !== "function" ? c[k] : async (...a) => { const r = await c[k](...a); return r?.parts ? { ...r, parts: { ...r.parts, part: async (...b) => { const y = await r.parts.part(...b); return y.subarray(0, y.length - 1000); } } } : r; }) });
    is(await x.fails({}, { over: 1_000_000, core: short }), "broken", "a part of a large file that comes short, all else the same");
  }
  let n = 0;
  ok(!/same|differs/.test(await x.fails({}, { store: lacks((k) => k.includes("/data/") && ++n > 1) })), "a piece that isn't in the store: it ends, and nothing is said of the folder");
  const c = new AbortController(); ok(!/same|differs/.test(await x.fails({}, { signal: c.signal, opened: () => c.abort() })), "it can be stopped, and then says nothing of the folder");
  ok(!/same|differs/.test(await x.fails({ password: "q".repeat(43) })), "with another password it can't be read");
}
{ // ---- by the sums: nothing of the contents is fetched, and what lies in the store is looked at
  const y = await made({ "a.txt": "one", "same.txt": "one", "empty.txt": "", "sub/b.bin": randomBytes(3000), "mid.bin": randomBytes(2_500_000) }), sums = { sums: true };
  const got = [], seen = { get: (k) => { got.push(k); return y.s.get(k); }, names: (p) => y.s.names(p), part: (...a) => y.s.part(...a), all: () => y.s.all() };
  const r = await y.compare(sums, { store: seen, over: 1_000_000 });
  is([r.same, r.files, r.folders], [true, 5, 1], "by the sums: the same");
  const packs = [...r.store.sizes].filter(([k]) => k.startsWith("repo/data/")), big = packs.reduce((n, [, b]) => n + b, 0), read = new Set(got.filter((k) => k.startsWith("repo/data/")));
  ok(read.size < packs.length && packs.filter(([k]) => read.has(k)).reduce((n, [, b]) => n + b, 0) * 4 < big, "…with no file's contents fetched", [...read].length);
  const lines = []; for (const [k, b] of [...r.store.sizes].sort(([a], [b]) => (a < b ? -1 : 1))) lines.push(`${createHash("sha256").update((await y.s.get(k)).body).digest("hex")} ${b} ${k}\n`);
  is([r.store.sum, r.store.files, r.generation], [createHash("sha256").update(lines.join("")).digest("hex"), lines.length, y.head.generation], "the list of all that lies there is what somebody gets who reads every file");
  const flip = async (f, at, want, what) => { const p = join(y.D, f), t = statSync(p).mtimeMs / 1000, b = readFileSync(p), c = Buffer.from(b); c[at] ^= 1; writeFileSync(p, c); utimesSync(p, t, t); is(await y.why(sums, { over: 1_000_000 }), want, what); writeFileSync(p, b); utimesSync(p, t, t); };
  await flip("sub/b.bin", 2999, ["sub/b.bin: bytes"], "by the sums: one byte of a small file is another");
  await flip("mid.bin", 2_499_999, ["mid.bin: bytes"], "…the last byte of a large one");
  await flip("mid.bin", 1 << 20, ["mid.bin: bytes"], "…the first of its second part");
  // (a store that says of itself what a row makes up)
  const says = (f) => ({ get: (k) => y.s.get(k), names: (p) => y.s.names(p), part: (...a) => y.s.part(...a), all: async () => { const m = new Map(await y.s.all()); f(m); return m; } }), piece = packs.sort((a, b) => b[1] - a[1])[0][0];
  is(await y.fails(sums, { store: says((m) => m.delete(piece)) }), "broken", "a piece that the version needs isn't there");
  is(await y.fails(sums, { store: says((m) => m.set(piece, { ...m.get(piece), bytes: m.get(piece).bytes - 1 })) }), "broken", "…or is a byte too short");
  is(await y.fails(sums, { store: says((m) => m.delete(`repo/index/${y.head.index[0]}`)) }), "broken", "…or a list of what's where");
  is(await y.fails(sums, { store: says((m) => m.delete(`repo/snapshots/${y.head.snapshot}`)) }), "broken", "…or the version itself");
  is(await y.fails(sums, { store: says((m) => m.set("repo/data/zz", { bytes: 1, at: 0 })) }), "moved", "a file that the store lists and doesn't give");
  { let n = 0; is(await y.fails(sums, { store: { ...says(() => {}), get: async (k) => { const r = await y.s.get(k); return k === "HEAD" && n++ ? { ...r, etag: '"' + "0".repeat(32) + '"' } : r; } } }), "moved", "HEAD is written again meanwhile"); }
  // (an index that doesn't know a piece: another index file in HEAD, of a save of something else)
  const z = await made({ "z.txt": "other" }), h = JSON.stringify({ ...y.head, index: z.head.index });
  is(await y.fails(sums, { store: { ...says(() => {}), get: async (k) => (k === "HEAD" ? { body: new TextEncoder().encode(h), etag: '"' + "1".repeat(32) + '"' } : z.head.index.some((i) => k.endsWith(i)) ? z.s.get(k) : y.s.get(k)) } }).then((e) => /same|differs/.test(e)), false, "an index that doesn't have the version's pieces");
}
done();
