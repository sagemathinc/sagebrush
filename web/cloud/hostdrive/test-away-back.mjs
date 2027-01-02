// A folder that was put away, brought back (host/src/drive/restore.ts `whole`): the same folder, into a new or empty place, and nothing is ever
// written through a link or over something.
//   bun web/cloud/hostdrive/test-away-back.mjs
// ci: checks.1 order=60 runner=bun
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { compareAway } from "../../../host/src/drive/away-compare.ts";
import { restore } from "../../../host/src/drive/restore.ts";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("away-back");
const root = mkdtempSync(join(tmpdir(), "sbback-")), opened = (d) => { try { chmodSync(d, 0o755); for (const n of readdirSync(d, { withFileTypes: true })) if (n.isDirectory()) opened(join(d, n.name)); } catch {} };
process.on("exit", () => { opened(root); rmSync(root, { recursive: true, force: true }); });
const { core, store, put, saveIn, copyOf, volumeStore, PASS } = await workshop(root);
const is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, a);
let nth = 0;
const made = async (l, also = () => {}) => {
  const v = await store.volume(), D = join(root, `d${++nth}`); mkdirSync(D);
  for (const [f, b] of Object.entries(l)) put(D, f, b);
  also(D);
  const r = await saveIn(v, D, { whole: { leave: [] }, emptied: true }); if (r.error) throw r.error;
  const { head } = await copyOf(v), s = await volumeStore(v, "ro"), x = { D, head, store: s };
  x.back = (to, o = {}, whole = {}) => restore({ folder: to, password: PASS, never: [], homes: [], generation: 1, whole: { version: head.snapshot, ...whole } }, { store: s, core, ...o });
  x.fails = (to, o, whole) => x.back(to, o, whole).then(() => "went on", (e) => e.code ?? e.message);
  x.same = async (to) => (await compareAway({ folder: to, password: PASS, version: head.snapshot, leave: [] }, { store: s, core })).differs.map((d) => `${d.path}: ${d.why}`);
  return x;
};
const at = (n = ++nth) => join(root, `to${n}`);
// a git worktree W of the repository G, saved with what G keeps of it
const git = (d, ...a) => execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const tree = async (trees = [""]) => {
  const v = await store.volume(), G = join(root, `g${++nth}`), W = join(root, `w${nth}`); mkdirSync(G); git(G, "init", "-q", "-b", "main"); put(G, "a.txt", "one"); put(G, "b.txt", "two"); git(G, "add", "."); git(G, "commit", "-qm", "1"); git(G, "worktree", "add", "-q", "--detach", W);
  put(W, "a.txt", "changed"); put(W, "new.txt", "staged"); git(W, "add", "new.txt");
  const about = { name: "me", folder: W, home: "/home/x" }, x = { G, W, v, at: join(G, ".git/worktrees", W.split("/").pop()) };
  x.save = async (t = trees) => { const r = await saveIn(v, W, { whole: { leave: [], trees: t }, about, emptied: true }); if (r.error) throw r.error; x.head = (await copyOf(v)).head; return r; };
  await x.save(); const s = await volumeStore(v, "ro");
  x.differs = async (o = {}) => (await compareAway({ folder: W, password: PASS, version: x.head.snapshot, leave: [], trees: [""], ...o }, { store: s, core })).differs.map((d) => `${d.path}: ${d.why}`);
  x.back = (to = W, whole = {}) => restore({ folder: to, password: PASS, never: [], homes: [], generation: 1, whole: { version: x.head.snapshot, ...whole } }, { store: s, core }); x.state = () => git(W, "status", "--porcelain");
  return x;
};
const forget = (x) => { rmSync(x.W, { recursive: true }); git(x.G, "worktree", "prune", "--expire", "now"); git(x.G, "reflog", "expire", "--expire=now", "--all"); git(x.G, "gc", "-q", "--prune=now"); }, works = (x) => { const far = `${x.G}-far`; git(x.G, "clone", "-q", "--bare", x.G, far); git(far, "update-ref", "HEAD", git(far, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "new there").trim()); git(x.G, "fetch", "-q", far); git(x.G, "gc", "-q"); git(x.G, "log", "--all", "--oneline"); return true; };
const lost = async (what, change, is1) => {
  const z = await tree(); change(z); await z.save(); forget(z); if (what.includes("elsewhere by")) git(z.G, "switch", "-q", "side");
  const r = await z.back(), left = readdirSync(join(z.G, ".git")).filter((n) => n.startsWith("sagebrush-")); let fine; try { fine = works(z); } catch (e) { fine = String(e.message).slice(0, 200); }
  is([r.trees?.[is1] ?? null, existsSync(z.at), left, fine, existsSync(join(z.W, "a.txt"))], [[""], is1 === "made", [], true, true], `${what}: ${is1 === "made" ? "git takes that, and it has the worktree again" : "nothing is written there"}; fetch, gc and log go on in the main clone`);
};

{ // ---- the same folder
  const x = await made({ "a.txt": "one", "empty.txt": "", "run.sh": "#!", "sub/b.bin": randomBytes(300_000), "shut/in/c.txt": "three", ".git/HEAD": "ref", "node_modules/p.js": "p" }, (D) => {
    chmodSync(join(D, "run.sh"), 0o755); chmodSync(join(D, "a.txt"), 0o400); mkdirSync(join(D, ".git/refs/tags"), { recursive: true });
    symlinkSync("a.txt", join(D, "near")); symlinkSync("/nowhere/at all", join(D, "sub/far")); symlinkSync("shut", join(D, "to-shut"));
    utimesSync(join(D, "sub"), 1e9, 1e9); chmodSync(join(D, "shut/in"), 0o555); utimesSync(join(D, "shut"), 1.1e9, 1.1e9); chmodSync(join(D, "shut"), 0o555); utimesSync(D, 1.2e9 + 0.123, 1.2e9 + 0.123);
  });
  const to = at(), r = await x.back(to);
  is([await x.same(to), r.files, r.links, r.kept, r.missing], [[], 7, 3, 0, 0], "into a new folder: all as it was, with links, empty folders, rights and times, also in folders that may not be written");
  ok(!readdirSync(to).some((n) => n.startsWith(".sb-")), "nothing of ours is left there");
  const e = at(); mkdirSync(e); await x.back(e); is(await x.same(e), [], "into an empty one");
  const b = at(); put(b, "mine.txt", "mine"); is([await x.fails(b), readdirSync(b)], ["taken", ["mine.txt"]], "one with something in it: refused, and nothing is written");
  is([await x.fails(at(), {}, { version: "0".repeat(64) })], ["broken"], "another version than the one that was put away: refused");
}
{ // ---- a link never leads a file out of the folder
  // (a copy that says a link and a file below it can't be: here the link comes in the folder's place while the files are written)
  const out = join(root, "outside"); mkdirSync(out);
  const x = await made({ "a/one.txt": "1", "z/two.txt": "2" }), to = at(); let n = 0;
  const r = await x.back(to, { disk: (what, p) => { if (what === "file" && p === "z/two.txt" && !n++) { renameSync(join(to, "z"), join(to, "z-was")); symlinkSync(out, join(to, "z")); } } });
  is([readdirSync(out), r.names.includes("z/two.txt")], [[], true], "a link put in a folder's place meanwhile: nothing is written outside, and the file is named");
  const y = await made({ "f.txt": "f" }, (D) => { symlinkSync(out, join(D, "dir")); }), t2 = at(); await y.back(t2);
  is([readdirSync(out), readlinkSync(join(t2, "dir")), lstatSync(join(t2, "dir")).isSymbolicLink()], [[], out, true], "a link that leads out comes back as a link");
  const seen = []; await x.back(at(), { disk: (what) => seen.push(what) }); await y.back(at(), { disk: (what) => seen.push(what) });
  ok(seen.lastIndexOf("link") > seen.lastIndexOf("name") && seen.includes("link"), "links are made after the last file");
}
{ // ---- names that are one on another disk
  const x = await made({ "A.txt": "big", "a.txt": "small", "\u00e9": "1", "e\u0301": "2" }), to = at();
  if (existsSync(join(x.D, "A.TXT"))) console.log("(not tried: this disk takes them for one)");
  else { await x.back(to); is(await x.same(to), [], "on a disk that tells them apart: each as it was"); }
  const one = at(), e = await x.back(one, { as: (n) => n.normalize("NFD").toLowerCase() }).catch((e) => e);
  is([e.code, e.total, e.clash?.map((c) => c.map((n) => n.normalize("NFC")).sort()).sort(), readdirSync(one)], ["names", 2, [["A.txt", "a.txt"], ["\u00e9", "\u00e9"]], []], "on one that doesn't: both pairs are named, and nothing is written");
}
{ // ---- the disk
  const x = await made({ "a.txt": "one", "b.txt": "two" }), to = at();
  const r = await x.back(to, { disk: (what, p, b) => { if (what === "again" && p === "a.txt") b[0] ^= 1; } });
  is([existsSync(join(to, "a.txt")), r.names, readFileSync(join(to, "b.txt"), "utf8")], [false, ["a.txt"], "two"], "a file that reads back otherwise than it was written never gets its name");
  const full = at(); is([await x.fails(full, { free: () => ({ bavail: 0, bsize: 4096, files: 0, ffree: 0 }) }), readdirSync(full)], ["room", []], "no room: nothing is written");
  {
    // (others fill the disk while it comes)
    const y = await made(Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`${n}.bin`, randomBytes(9 << 20)]))), GB = 1 << 30, less = at(); let asked = 0;
    const free = () => ({ bavail: (asked++ > 2 ? 1.005 * GB : 100 * GB) / 4096, bsize: 4096, files: 0, ffree: 0 });
    is([await y.fails(less, { free }), readdirSync(less).filter((n) => n.startsWith(".")).length], ["room", 0], "the disk gets full while it comes: it ends before the last gigabyte, and leaves no half file");
    const n = readdirSync(less).length; ok(n > 0 && n < 5, "…with what was brought so far", n);
    is([await y.back(less, {}, { goOn: true }).then((r) => r.had), await y.same(less)], [n, []], "…and goes on from there once there's room");
    is(await y.fails(at(), { free: () => ({ bavail: (46 << 20) / 4096, bsize: 4096, files: 0, ffree: 0 }) }), "room", "room for the folder and nothing else isn't enough");
  }
}
{ // ---- beside its place first (`at`): what may be written is told by where it goes, and so much of the disk stays free as is said
  const x = await made({ "a.txt": "one", "sub/b.txt": "two" }, (D) => { mkdirSync(join(D, "none")); }), H = at(); mkdirSync(H); const box = join(H, ".sagebrush-opening-0123456789abcdef"); mkdirSync(box);
  const into = (n, whole = {}, o = {}) => restore({ folder: join(box, n), password: PASS, never: [join(H, "host")], homes: [H], generation: 1, whole: { version: x.head.snapshot, at: join(H, n), ...whole } }, { store: x.store, core, ...o }).then((r) => r, (e) => e.code ?? e.message);
  await into("proj"); is(await x.same(join(box, "proj")), [], "in a hidden folder of the home folder, as it goes to a plain one: all of it");
  is([await into(".ssh"), await into("host"), readdirSync(box)], ["gone", "gone", ["proj"]], "not what goes among a home folder's settings, or into Sagebrush's own folder");
  is([await restore({ folder: join(H, "no/it"), password: PASS, never: [], homes: [], generation: 1, whole: { version: x.head.snapshot, at: join(H, "it") } }, { store: x.store, core }).catch((e) => e.code), existsSync(join(H, "no"))], ["ENOENT", false], "no folder above it is made");
  // (two files and three folders, the top one among them, of 4096 each)
  const free = (n) => ({ free: () => ({ bavail: n, bsize: 4096, files: 0, ffree: 0 }) }), line = { leaves: 100 * 4096 };
  is([await into("less", line, free(103)), readdirSync(join(box, "less"))], ["room", []], "whole blocks count, and its folders: a block too few, and nothing is fetched"); is(typeof (await into("just", line, free(105))), "object", "…as many as it needs over what has to stay");
  let n = 0; is([await into("filled", line, { free: () => ({ bavail: n++ ? 100 : 200, bsize: 4096, files: 0, ffree: 0 }) }), readdirSync(join(box, "filled")).includes("a.txt")], ["room", false], "somebody fills the disk meanwhile: it ends at the same line"); is(await into("blind", line, { free: () => { throw Object.assign(new Error("x"), { code: "ENOSYS" }); } }), "room", "…and where the room can't be told");
}
{ // ---- a file of the person's by a name like ours
  const mine = "sub/.sb-0123456789ab.restoring", x = await made({ "a.txt": "one", [mine]: "mine", ".sb-ba9876543210.restoring": "mine too" }), to = at();
  await x.back(to); is(await x.same(to), [], "it comes back, and stays");
}
{ // ---- cut off, and gone on with
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`d${i % 3}/f${i}`, `text ${i}`])), x = await made(files, (D) => { symlinkSync("d0", join(D, "l")); utimesSync(join(D, "d1"), 1e9, 1e9); }), to = at(); let n = 0;
  const e = await x.fails(to, { disk: (what) => { if (what === "file" && ++n === 12) throw Object.assign(new Error("EIO"), { code: "EIO" }); } });
  ok(e !== "went on" && existsSync(join(to, "d0")), "the disk fails in the middle", e);
  is(await x.fails(to), "taken", "begun anew, it's a folder with something in it");
  await x.back(to, {}, { goOn: true }); is(await x.same(to), [], "gone on with: the same folder at the end");
  const r = await x.back(to, {}, { goOn: true }); is([await x.same(to), r.missing, r.had], [[], 0, 20], "…also when it's done already, and then nothing is said to be missing");
}
{ // ---- killed between two steps of one file's move: what's left is known for ours, and goes with the next start
  const x = await made({ "a.txt": "one", "b.txt": "two" }), to = at(), seen = new Set(), names = () => readdirSync(to).filter((n) => n.startsWith(".sb-"));
  await x.back(to, { disk: (what) => { if (what === "name") for (const n of names()) seen.add(n.replace(/^\.sb-[0-9a-f]{12}/, "")); } }); is([...seen], [".restoring"], "a file that's moved to its name has no other name on the way than one that's taken away again");
  const two = (a, b, t = "x") => { writeFileSync(join(to, a), t); linkSync(join(to, a), join(to, b)); }; two(".sb-0123456789ab.restoring", ".sb-ba9876543210.probe"); two(".sb-1123456789ab.restoring", "mine.txt", "mine"); writeFileSync(join(to, ".sb-2123456789ab.moving"), "theirs"); writeFileSync(join(to, ".sb-3123456789ab.probe"), "x");
  await x.back(to, {}, { goOn: true }); is([names().sort(), readFileSync(join(to, "mine.txt"), "utf8")], [[".sb-1123456789ab.restoring", ".sb-2123456789ab.moving", ".sb-3123456789ab.probe"], "mine"], "one with a second name that only tried the disk goes, both names; one with any other second name stays, and so does what another move took aside");
  linkSync(join(to, "a.txt"), join(to, ".sb-4123456789ab.restoring")); await x.back(to, {}, { goOn: true });
  is([names().includes(".sb-4123456789ab.restoring"), readFileSync(join(to, "a.txt"), "utf8"), lstatSync(join(to, "a.txt")).nlink], [false, "one", 1], "one that has its place already, and both names still: ours goes, the file stays");
}
{ // ---- a git worktree: what its repository keeps of it is in the copy, and goes back there only where nothing lies
  const x = await tree(), was = x.state(), index = readFileSync(join(x.at, "index"));
  is([await x.differs(), await x.differs({ sums: true })], [[], []], "saved with what the repository keeps of it, and the same");
  const h = x.head; await x.save(); is([x.head.generation, x.head.snapshot], [h.generation, h.snapshot], "nothing changed: nothing is saved anew");
  writeFileSync(join(x.at, "FETCH_HEAD"), "x"); writeFileSync(join(x.at, "locked"), "ours"); is(await x.differs({ sums: true }), [], "what a fetch leaves there, and our own lock, are no difference"); rmSync(join(x.at, "FETCH_HEAD")); rmSync(join(x.at, "locked"));
  writeFileSync(join(x.at, "MERGE_HEAD"), `${"a".repeat(40)}\n`); writeFileSync(join(x.at, "HEAD"), `${"b".repeat(40)}\n`); is(await x.differs({ sums: true }), [".git/HEAD: bytes", ".git/MERGE_HEAD: new"], "another commit there by now, or a merge under way: named");
  await x.save(); is([await x.differs({ sums: true }), x.head.generation > h.generation], [[], true], "…and saved with the next one"); rmSync(join(x.at, "MERGE_HEAD")); writeFileSync(join(x.at, "HEAD"), git(x.G, "rev-parse", "HEAD")); is(await x.differs(), [".git/HEAD: bytes", ".git/MERGE_HEAD: gone"], "one that's gone there by now"); await x.save();
  rmSync(x.W, { recursive: true }); { const r = await x.back(); is([r.trees ?? null, x.state()], [null, was], "back, and its repository knows it still: nothing is written there"); }
  rmSync(x.W, { recursive: true }); git(x.G, "worktree", "prune", "--expire", "now"); ok(!existsSync(x.at), "(the repository forgot it)");
  { const to = at(), r = await x.back(to); is([r.trees ?? null, existsSync(x.at)], [null, false], "brought to another place: nothing is written in the repository"); }
  { const r = await x.back(); is([r.trees, readFileSync(join(x.at, "index")).equals(index), x.state(), readdirSync(join(x.G, ".git")).filter((n) => n.startsWith("sagebrush-"))], [{ made: [""], without: [] }, true, was, []], "back at its own place: the repository has it again, with what was staged"); git(x.W, "commit", "-qm", "goes on"); }
  rmSync(x.W, { recursive: true }); git(x.G, "worktree", "prune", "--expire", "now");
  { const b = at(), r = await x.back(b, { at: x.W }); const made = existsSync(x.at); renameSync(b, x.W); const k = await x.back(x.W, { trees: true }); is([r.trees ?? null, r.treesAt, made, k.trees, x.state(), k.files], [null, [{ path: "", at: x.at }], false, { made: [""], without: [] }, git(x.W, "status", "--porcelain"), 0], "fetched beside its place, its repository is told once it's there, and not before"); }
  rmSync(x.W, { recursive: true }); git(x.G, "worktree", "prune", "--expire", "now"); mkdirSync(x.at, { recursive: true }); writeFileSync(join(x.at, "theirs"), "t");
  { const r = await x.back(); is([r.trees, readdirSync(x.at), readFileSync(join(x.W, "new.txt"), "utf8")], [{ made: [], without: [""] }, ["theirs"], "staged"], "something else lies there: it stays, and the files are back"); }
  rmSync(x.W, { recursive: true }); rmSync(x.G, { recursive: true }); { const r = await x.back(); is([r.trees, existsSync(x.G), readFileSync(join(x.W, "a.txt"), "utf8")], [{ made: [], without: [""] }, false, "changed"], "the repository is gone: nothing is made, it's said, and the files are back"); }
  const y = await tree([]); is(await y.differs({ sums: true }), [".git: new"], "a copy that has nothing of the repository isn't the same");
}
{ // ---- what a worktree's files name is gone from its repository: there they'd stop every fetch and every cleaning, in the main clone too
  for (const l of [["its commit was nowhere else, and is gone", (x) => git(x.W, "commit", "-qm", "only here"), "without"], ["a staged file was nowhere else, and is gone", () => {}, "without"], ["a merge was under way with a commit that's gone", (x) => { git(x.W, "reset", "-q", "--hard"); const c = git(x.W, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "theirs"); writeFileSync(join(x.at, "MERGE_HEAD"), c); }, "without"]]) await lost(...l);
}
{ // ---- …its branch is open elsewhere, or only an old line of its log is lost
  for (const l of [["its branch is open elsewhere by now", (x) => { git(x.W, "reset", "-q", "--hard"); git(x.W, "switch", "-qc", "side"); }, "without"], ["only an old line of its log names what's gone", (x) => { git(x.W, "commit", "-qm", "x"); git(x.W, "reset", "-q", "--hard", "HEAD~1"); }, "made"]]) await lost(...l);
}
{ // ---- …and where it was before a rebase that's under way: newer versions of git look at those too when they clean
  await lost("a rebase is under way, and where it began is lost, in ORIG_HEAD too", (x) => { git(x.W, "reset", "-q", "--hard"); const c = git(x.W, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "before"); mkdirSync(join(x.at, "rebase-merge")); for (const f of ["ORIG_HEAD", "rebase-merge/orig-head"]) writeFileSync(join(x.at, f), `${c}\n`); }, "made");
}
done();
