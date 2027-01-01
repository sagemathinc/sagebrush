// A small part of a folder's copy brought back over the line and compared, before the folder may go (host/src/drive/away-sample.ts); which
// files that is; and the pieces' own tables held against the list of them (away-compare.ts).
//   bun web/cloud/hostdrive/test-away-sample.mjs
// ci: checks.1 order=60 runner=bun
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { compareAway } from "../../../host/src/drive/away-compare.ts";
import { sampleAway } from "../../../host/src/drive/away-sample.ts";
import { sha256 } from "../../../host/src/drive/away-store.ts";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("away-sample"), is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, a);
const root = mkdtempSync(join(tmpdir(), "sbsamp-")), place = join(root, "place"); mkdirSync(place);
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const { core, store, put, saveIn, copyOf, volumeStore, PASS } = await workshop(root);
let nth = 0;
const over = 1_000_000, step = { large: { over, quiet: 0 } };
const made = async (l) => {
  const v = await store.volume(), D = join(root, `d${++nth}`); for (const [f, b] of Object.entries(l)) put(D, f, b);
  symlinkSync("nowhere", join(D, "link"));
  const r = await saveIn(v, D, { whole: { leave: [] }, step }); if (r.error) throw r.error;
  const { head } = await copyOf(v), s = await volumeStore(v, "ro"), job = { folder: D, password: PASS, version: head.snapshot };
  return { v, D, s, head, compare: (o = {}, x = {}) => compareAway({ ...job, leave: [], sums: true, pick: true, ...x }, { store: s, core, over, ...o }), sample: (picked, o = {}) => sampleAway({ ...job, picked, place }, { store: s, core, over, ...o }) };
};
const x = await made({ "a.txt": "one", "none.txt": "", "sub/deep/b.bin": randomBytes(5000), "large.bin": randomBytes(3_300_000) });
{ // ---- a small folder: all of it
  const { picked: p, same } = await x.compare();
  is([same, p.bring.files.map((f) => f.path).sort(), p.bring.ends], [true, ["a.txt", "large.bin", "none.txt", "sub/deep/b.bin"], null], "a small folder: every file comes back");
  is(p.open.map((f) => f.path).sort(), ["a.txt", "sub/deep/b.bin"], "a browser opens small ones, none of them empty"); ok(p.open.every((f) => f.sha256 === sha256(readFileSync(join(x.D, f.path)))), "…with their sums as they are here");
  const r = await x.sample(p.bring); is([r.same, r.files, r.bytes, readdirSync(place)], [true, 4, 3_305_003, []], "they come back the same, and nothing of them is left here");
  is((await x.compare({}, { sums: false })).picked.open.every((f) => f.sha256.length === 64), true, "also where everything was read back");
  const f = join(x.D, "sub/deep/b.bin"), t = statSync(f).mtimeMs / 1000, b = readFileSync(f), c = Buffer.from(b); c[4999] ^= 1; writeFileSync(f, c); utimesSync(f, t, t);
  is([(await x.sample(p.bring)).differs, readdirSync(place)], [["sub/deep/b.bin"], []], "one byte is another here: that's seen, and nothing is left"); writeFileSync(f, b); utimesSync(f, t, t);
  is((await x.sample({ files: p.bring.files.slice(0, 1), ends: null })).files, 1, "one file alone");
  is(await x.sample({ files: [{ path: "gone.txt", size: 1 }], ends: null }).catch((e) => e.code), "broken", "one that the copy hasn't got");
  const none = (await made({ "e.txt": "" })); is((await none.compare()).picked.open.map((f) => f.size), [0], "only empty files: then one of those");
  const big = await made({ "l1.bin": randomBytes(1_200_000), "l2.bin": randomBytes(1_100_000) }), only = await big.compare(); is([only.same, only.picked.open, only.picked.bring.files.length], [true, [], 2], "only large files: a browser is asked for none of them, and they come back all the same");
}
{ // ---- the two ends of a large one
  const ends = { files: [], ends: { path: "large.bin", size: 3_300_000 } }; is([(await x.sample(ends)).same, (await x.sample(ends)).bytes], [true, (1 << 20) + 3_300_000 % (1 << 20)], "its first piece and its last");
  const f = join(x.D, "large.bin"), b = readFileSync(f), t = statSync(f).mtimeMs / 1000;
  for (const [at, what] of [[0, "first"], [3_299_999, "last"]]) { const c = Buffer.from(b); c[at] ^= 1; writeFileSync(f, c); is((await x.sample(ends)).differs, ["large.bin"], `a byte in the ${what} is another`); }
  truncateSync(f, 3_299_999); is((await x.sample(ends)).differs, ["large.bin"], "…or it's a byte shorter"); writeFileSync(f, b); utimesSync(f, t, t);
}
{ // ---- a store that gives nothing, or another's bytes
  const { picked: p } = await x.compare(), kind = (o) => x.sample(p.bring, { store: o }).then((r) => (r.same ? "the same" : "differs"), () => "it ends"), like = (get) => ({ get, names: (k) => x.s.names(k), all: () => x.s.all(), part: (...a) => x.s.part(...a) }), data = (k) => k.startsWith("repo/data/");
  is([await kind(like((k) => (data(k) ? null : x.s.get(k)))), await kind(like(async (k) => { const r = await x.s.get(k); return r && data(k) ? { ...r, body: r.body.map((b, i) => (i === 50 ? b ^ 1 : b)) } : r; }))], ["it ends", "it ends"], "a store that gives no piece, or one with another byte: never called the same"); is(readdirSync(place), [], "…and nothing is left");
}
{ // ---- each piece's own table, against the list
  const fails = (part) => compareAway({ folder: x.D, password: PASS, version: x.head.snapshot, leave: [], sums: true }, { store: { get: (k) => x.s.get(k), names: (k) => x.s.names(k), all: () => x.s.all(), part }, core, over }).then((r) => (r.same ? "the same" : "differs"), (e) => e.code ?? e.kind);
  const seen = []; is(await fails(async (k, a, b) => { seen.push([k, b - a]); return x.s.part(k, a, b); }), "the same", "all say of themselves what the list says of them");
  const packs = [...(await x.s.all()).keys()].filter((k) => k.startsWith("repo/data/")); is([new Set(seen.map((s) => s[0])).size, seen.every(([, n]) => n < 4096)], [packs.length, true], "every piece is asked, for a few KB");
  is(await fails(async (k, a, b) => { const r = await x.s.part(k, a, b); if (k === packs[0]) r[9] ^= 1; return r; }), "broken", "one says otherwise"); is(await fails(async (k, a, b) => (k === packs[0] ? null : x.s.part(k, a, b))), "broken", "…or isn't there");
  const at = new Map(); await fails(async (k, a, b) => { at.set(k, [a, b]); return x.s.part(k, a, b); }); is(await fails((k, a, b) => (k === packs[0] ? x.s.part(packs[1], ...at.get(packs[1])) : x.s.part(k, a, b))), "broken", "…or gives another's");
  ok((await x.s.part(packs[0], 3, 10)).length === 7 && (await x.s.part("repo/data/00/none", 0, 5)) === null, "a part of a file in the store, and of none");
}
done();
