// A folder saved whole, as it is before it's put away (host/src/drive/save.ts `whole`): what an ordinary save leaves out is in it, links, and
// the rights and times of folders; and the comparison (away-compare.ts) finds the copy the same.
//   bun web/cloud/hostdrive/test-away-save.mjs
// ci: checks.1 order=60 runner=bun
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { check } from "../../../host/test/kit.mjs";
import { compareAway } from "../../../host/src/drive/away-compare.ts";
import { RepoKey } from "../../../host/src/drive/repo-key.ts";
import { save } from "../../../host/src/drive/save.ts";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("away-save");
const root = mkdtempSync(join(tmpdir(), "sbwhole-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const { core, store, put, saveIn, copyOf, volumeStore, PASS } = await workshop(root);
const is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, a);
let nth = 0;
const made = async (l = {}) => {
  const v = await store.volume(), D = join(root, `d${++nth}`), state = `${D}-state`; mkdirSync(D);
  for (const [f, b] of Object.entries(l)) put(D, f, b);
  const x = { v, D, save: async (o = {}) => { const r = await saveIn(v, D, { state, whole: { leave: [] }, ...o }); if (r.error) throw r.error; return r; } };
  x.compare = async (leave = []) => { const { head } = await copyOf(v); return compareAway({ folder: D, password: PASS, version: head.snapshot, leave }, { store: await volumeStore(v, "ro"), core }); };
  x.differs = async (leave) => (await x.compare(leave)).differs.map((d) => `${d.path}: ${d.why}`);
  return x;
};
const USUAL = { "a.txt": "one", "sub/b.txt": "two" };

{ // ---- all of it
  const x = await made({ ...USUAL, ".git/config": "c", ".git/objects/ab/cd": "o", "node_modules/p/i.js": "j", "env/pyvenv.cfg": "home", "env/lib.py": "l", "big/CACHEDIR.TAG": "Signature: 8a477f597d28d172789f06886806bc55", "big/x": "x", ".DS_Store": "d", "run.sh": "#!/bin/sh" }), { D } = x;
  mkdirSync(join(D, ".git/refs/tags"), { recursive: true }); chmodSync(join(D, "run.sh"), 0o755); chmodSync(join(D, "sub"), 0o700); chmodSync(join(D, "sub/b.txt"), 0o600);
  symlinkSync("a.txt", join(D, "near")); symlinkSync("/nowhere/at all", join(D, "sub/far")); symlinkSync("sub", join(D, "to-sub"));
  utimesSync(join(D, "sub"), 1_000_000_000.123, 1_000_000_000.123); utimesSync(D, 1_100_000_000, 1_100_000_000);
  const r = await x.save(), c = await x.compare();
  is([c.same, c.files, c.links, c.folders, c.differs], [true, 11, 3, 10, []], "nothing is left out, and the copy is the same: .git with its empty folders, packages, caches, links");
  is([r.left.other, r.left.folders, r.left.unreadable, r.left.big], [0, 0, 0, 0], "…and the save says that it left nothing out");
  is((await x.save()).steps, 0, "saved again: nothing new");
  is((await x.save({ state: `${D}-state2` })).steps, 0, "…nor when this computer has lost its list of what's saved");
  chmodSync(join(D, "sub"), 0o755); is(await x.differs(), ["sub: rights"], "a folder's rights are compared"); utimesSync(join(D, ".git/refs"), 1e9, 1e9); is(await x.differs(), ["sub: rights", ".git/refs: time"], "…and its time");
  { const y = await made(USUAL); chmodSync(join(y.D, "sub"), 0o1700); await y.save(); is(await y.differs(), [], "a folder's sticky bit is saved"); chmodSync(join(y.D, "sub"), 0o700); is(await y.differs(), ["sub: rights"], "…and compared"); }
  await x.save(); is(await x.differs(), [], "saved once more: the same");
}
{ // ---- what the person said may be left out
  const x = await made({ ...USUAL, "web/node_modules/p/i.js": "j", "node_modules/q": "q" }), leave = ["web/node_modules"];
  await x.save({ whole: { leave } });
  is([await x.differs(leave), await x.differs()], [[], ["web/node_modules: new"]], "only that very one, and the comparison knows of it");
}
{ // ---- a folder changed between two saves, as after a stop
  const x = await made({ ...USUAL, "was-dir/in/f": "f", "was-file": "f" }), { D } = x, link = (to, p) => symlinkSync(to, join(D, p)), gone = (p) => rmSync(join(D, p), { recursive: true });
  mkdirSync(join(D, "was-empty")); link("a.txt", "was-link"); link("a.txt", "moves"); link("sub", "link-to-dir"); await x.save();
  gone("was-dir"); put(D, "was-dir", "a file now"); gone("was-file"); put(D, "was-file/g", "g"); gone("was-empty"); link("a.txt", "was-empty"); gone("was-link"); mkdirSync(join(D, "was-link")); put(D, "was-link/h", "h");
  gone("moves"); link("sub/b.txt", "moves"); gone("link-to-dir"); renameSync(join(D, "sub"), join(D, "link-to-dir"));
  await x.save(); is(await x.differs(), [], "files, folders and links that took each other's places");
  const t = 1e9; utimesSync(join(D, "was-file"), t, t); chmodSync(join(D, "was-file"), 0o700); await x.save(); link("g", "was-file/l"); utimesSync(join(D, "was-file"), t, t);
  await x.save(); is(await x.differs(), [], "a new link in a folder that has its rights and time as before");
  gone("was-link"); gone("moves"); await x.save(); is(await x.differs(), [], "a link and a folder that are gone");
}
{ // ---- nothing but what isn't a file
  const x = await made(); await x.save(); is(await x.differs(), [], "an empty folder");
  mkdirSync(join(x.D, "in/deep"), { recursive: true }); symlinkSync("in", join(x.D, "l")); await x.save(); const c = await x.compare(); is([c.same, c.files, c.folders, c.links], [true, 0, 2, 1], "folders and a link alone");
  for (const f of ["in/deep", "in", "l"]) rmSync(join(x.D, f), { recursive: true }); await x.save(); is(await x.differs(), [], "…and all of them gone again");
  put(x.D, "f", "f"); await x.save(); rmSync(join(x.D, "f")); await x.save(); is(await x.differs(), [], "its only file gone: an empty folder, and no question");
}
{ // ---- in several steps, a large file among them, and a stop between
  const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i % 3}/f${i}`, randomBytes(200_000)])), x = await made({ ...files, "s1/large.bin": randomBytes(5_300_000) });
  symlinkSync("s1/large.bin", join(x.D, "l")); utimesSync(join(x.D, "s1"), 1e9, 1e9);
  const step = { bytes: 500_000, large: { over: 1_000_000, bytes: 2 << 20, ms: 60_000, turn: 1, quiet: 0 } }; let n = 0, r;
  do { r = await x.save({ step }); n++; } while (r.more && n < 20);
  ok(n > 1 && !r.more, "the large file takes several saves", n);
  is(await x.differs(), [], "…and at the end all is the same, folders' times too");
}
{ // ---- a large file that was written just now, as by a job that has only ended
  const x = await made({ a: "a" }), step = { large: { over: 1_000_000 } }; await x.save({ step }); put(x.D, "result.bin", randomBytes(1_200_000)); let r = await x.save({ step });
  is([!!r.more, await x.differs()], [false, []], "it's in the copy at once, and isn't waited for");
  put(x.D, "result.bin", randomBytes(1_200_000)); r = await x.save({ step }); is([!!r.more, await x.differs()], [false, []], "…so is what it was changed to right after, in the same size");
  const y = await made({ "b.bin": randomBytes(1_200_000) }); r = await y.save({ whole: undefined, step }); is(r.left.bigs?.map((b) => [b.path, b.why]), [["b.bin", "changes"]], "an ordinary save waits for it");
}
{ // ---- a file that gets another name while the first steps are sent, after they were opened again
  const x = await made(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`b/${i + 1}`, `${i}`]))); for (let i = 1; i < 10; i++) utimesSync(join(x.D, `b/${i}`), 1e9 + i, 1e9 + i);
  const s = await volumeStore(x.v), get = s.get.bind(s), swap = s.swap.bind(s); let looks = 0, moved = 0;
  // (as the first step is stored: what it sent was opened again by then, and the oldest file, which is read last, wasn't read yet)
  s.get = async (k) => { if (k === "HEAD") looks++; return get(k); };
  s.swap = async (...a) => { const r = await swap(...a); if (a[0] === "HEAD" && !moved++) renameSync(join(x.D, "b/1"), join(x.D, "b/0")); return r; };
  await x.save({ store: s, step: { files: 1 } }); const { head } = await copyOf(x.v);
  is([looks, head.unfinished ?? 0, await x.differs()], [2, 0, []], "a folder to be put away: it's looked at once more, and what moved is there under its new name");
}
{ // ---- an ordinary save is as it was
  const x = await made({ ...USUAL, "node_modules/q": "q" }); symlinkSync("a.txt", join(x.D, "near"));
  const r = await x.save({ whole: undefined }), { nodes, snap } = await copyOf(x.v);
  is([Object.keys(nodes).sort(), snap.whole ?? null, r.left.other, r.left.folders], [["a.txt", "sub/b.txt"], null, 1, 1], "no links, no packages, and older programs can still read it");
}
{ // ---- opened again before it's sent: a core that hands over something else than it should
  const faulty = (how) => ({ ...core, open: async (...a) => { const r = await core.open(...a), of = (o) => ({ ...o, objects: how(o.objects, o) ?? o.objects });
    return new Proxy(r, { get: (t, k) => (k === "edit" ? async (...b) => of(await t.edit(...b)) : k === "parts" && t.parts ? { ...bound(t.parts), step: async (h) => of(await t.parts.step(h)), add: async (p) => of(await t.parts.add(p)) } : typeof t[k] === "function" ? t[k].bind(t) : t[k]) }); } });
  const bound = (p) => Object.fromEntries(["add", "step", "letGo", "missing", "pieces", "part"].map((k) => [k, p[k].bind(p)]));
  const flip = (at) => (l) => { const p = l.filter((x) => x.role === "data"); for (const x of p) { x.bytes = x.bytes.slice(); x.bytes[at < 0 ? x.bytes.length + at : at] ^= 1; } };
  const large = { step: { large: { over: 1_000_000, bytes: 2 << 20, ms: 60_000, quiet: 0 } } };
  /** saved with that core: what it says, and whether any of it was stored */
  const tried = async (x, how, o = {}) => { const s = await volumeStore(x.v), was = await s.all(), e = await save({ host: "hostA", folder: x.D, password: PASS, rules: { git: false, skip: [], never: [], homes: [] }, state: `${x.D}-state`, whole: { leave: [] }, away: 0 }, { store: s, core: faulty(how), ...o }).then(() => "saved", (y) => y.code ?? y.kind ?? y.message); const now = await s.all(); return [e, [...now.keys()].filter((k) => !was.has(k) && !/config|keys/.test(k)).length, now.get("HEAD")?.at === was.get("HEAD")?.at]; };
  const x = await made({ ...USUAL, "twin.bin": randomBytes(9000) }); await x.save();
  const { head } = await copyOf(x.v); is(head.opened, 1, "HEAD says that all of it was opened again");
  put(x.D, "twin2.bin", readFileSync(join(x.D, "twin.bin"))); put(x.D, "sub/new.txt", "new");
  is((await tried(x, flip(40))).slice(1), [0, true], "one byte of a sealed piece is another: nothing of the step is sent, and HEAD stays");
  is((await tried(x, flip(-1))).slice(1), [0, true], "…also at the very end of it, which is no piece");
  const key = RepoKey.open((await (await volumeStore(x.v)).get(`repo/keys/${(await (await volumeStore(x.v)).names("repo/keys/"))[0]}`)).body, PASS);
  const list = (change) => (l, o) => { for (const b of l) if (b.role === "index") { const p = key.unseal(b.bytes), j = JSON.parse((p[0] === 2 ? zstdDecompressSync(p.subarray(1)) : p).toString()); change(j.packs); b.bytes = key.seal(Buffer.from(JSON.stringify(j))); const id = createHash("sha256").update(b.bytes).digest("hex"), was = b.key.slice(6); b.key = `index/${id}`; o.index = o.index.map((i) => (i === was ? id : i)); } };
  const blobs = (packs, t) => packs.flatMap((p) => p.blobs).filter((b) => b.type === t);
  is((await tried(x, list((p) => { blobs(p, "data")[0].offset += 1; }))).slice(1), [0, true], "the list says that a file's piece is a little beside its place");
  is((await tried(x, list((p) => { blobs(p, "tree")[0].offset += 1; }))).slice(1), [0, true], "…or a folder's");
  is((await tried(x, list((p) => { blobs(p, "data")[0].id = "ab".repeat(32); }))).slice(1), [0, true], "…or has another name for it");
  is((await tried(x, list((p) => { p.pop(); }))).slice(1), [0, true], "…or leaves out a piece that goes with it");
  { const [e, n, stays] = await tried(x, () => {}); is([e, n > 0, stays], ["saved", true, false], "with nothing changed it's saved"); }
  is(await x.differs(), [], "two equal files, the second added later: its contents aren't sent again, and all is the same");
  // (a large one: its pieces wait for the list of their step)
  put(x.D, "large.bin", randomBytes(3_300_000)); put(x.D, "large2.bin", readFileSync(join(x.D, "large.bin")));
  const v = await tried(x, flip(40), large); is([v[0] !== "saved", v[1], v[2]], [true, 0, true], "one byte of a large file's piece: nothing of it is sent");
  await x.save(large); is(await x.differs(), [], "…and with nothing changed it is, once for the two");
  // (what a program from before this stored isn't vouched for)
  const s = await volumeStore(x.v), h = await s.get("HEAD"), { opened: _, ...before } = JSON.parse(Buffer.from(h.body)); await s.swap("HEAD", new TextEncoder().encode(JSON.stringify(before)), h.etag);
  put(x.D, "more.txt", "more"); await x.save(large); const now = (await copyOf(x.v)).head;
  is([now.opened ?? null, await compareAway({ folder: x.D, password: PASS, version: now.snapshot, leave: [], sums: true }, { store: s, core }).catch((e) => e.code)], [null, "broken"], "once a save didn't look, none after it says so, and by the sums alone it isn't enough");
  is((await compareAway({ folder: x.D, password: PASS, version: now.snapshot, leave: [] }, { store: s, core })).same, true, "…read back whole it is");
}
done();
