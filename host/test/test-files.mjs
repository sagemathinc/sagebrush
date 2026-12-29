// This host's files (host/src/files/place.ts, watch.ts): the host's own folder never reachable (by path, by "..", by a
// link, by a search), nothing ever overwritten by a move, copy, restore or create, writes atomic and guarded by etags,
// the Trash, paged listings in the tree's order, and folder watches.
//   bun host/test/test-files.mjs
// ci: checks.1 order=58 runner=bun
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { absOf, FsError, fsError, moveNoReplace, natCmp, Place, withoutHardLinks } from "../src/files/place.ts";
import { FolderWatches, WatchHub, WATCH_MAX } from "../src/files/watch.ts";
import { withoutLeases, withoutRenameNoReplace } from "../src/files/noreplace.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("files");
const root = tempHome("sbfiles-");
const home = join(root, "home");
const dir = join(home, ".sagebrush-host");
mkdirSync(join(dir, "chats"), { recursive: true });
writeFileSync(join(dir, "host-keys.json"), '{"secret":"never shown"}');
mkdirSync(join(home, "proj", "sub"), { recursive: true });
writeFileSync(join(home, "proj", "a.txt"), "alpha\n");
const P = new Place({ home, dir });
const reason = (f) => { try { f(); return null; } catch (e) { return e instanceof FsError ? e.reason : `not FsError: ${e?.message}`; } };
const areason = async (f) => { try { await f(); return null; } catch (e) { return e instanceof FsError ? e.reason : `not FsError: ${e?.message}`; } };

// ================= paths
ok(reason(() => absOf("proj/a.txt")) === "refused" && reason(() => absOf("/a\u0000b")) === "refused" && reason(() => absOf("/..")) === "refused", "a relative path, a control character, or one above the root: refused before anything is touched");
ok(absOf("/x/./y//z/../w") === "/x/y/w", "paths are normalised");

// ================= the host's own folder: never reachable
const keys = join(dir, "host-keys.json");
ok(reason(() => P.read(keys)) === "denied", "reading the host's keys: denied");
ok(reason(() => P.read(join(home, "proj", "..", ".sagebrush-host", "host-keys.json"))) === "denied", "…by a path through ..: denied");
symlinkSync(keys, join(home, "proj", "innocent.txt"));
ok(reason(() => P.read(join(home, "proj", "innocent.txt"))) === "denied", "…by a link elsewhere leading into it: denied");
symlinkSync(dir, join(home, "proj", "state-link"));
ok(reason(() => P.read(join(home, "proj", "state-link", "host-keys.json"))) === "denied" && reason(() => P.list(join(home, "proj", "state-link"))) === "denied", "…through a link to the folder itself: denied (read and list)");
ok(reason(() => P.stat(dir)) === "denied" && reason(() => P.list(dir)) === "denied" && reason(() => P.page(dir, {})) === "denied", "stat, list and a page of the host's folder: denied");
ok(reason(() => P.write(join(dir, "sessions.json"), Buffer.from("{}"))) === "denied" && reason(() => P.write(join(home, "proj", "innocent.txt"), Buffer.from("x"))) === "denied", "writing into it, directly or through a link: denied");
ok(readFileSync(keys, "utf8") === '{"secret":"never shown"}', "…and the keys are untouched");
ok(reason(() => P.mkdir(join(dir, "x"))) === "denied" && reason(() => P.rename(join(home, "proj", "a.txt"), join(dir, "a.txt"))) === "denied", "making a folder in it, or moving a file into it: denied");
ok(await areason(() => P.copy(join(dir, "host-keys.json"), join(home, "stolen.json"))) === "denied" && !existsSync(join(home, "stolen.json")), "copying out of it: denied, nothing copied");
ok(await areason(() => P.copy(home, join(root, "home-copy"))) === "refused" && reason(() => P.rename(home, join(root, "elsewhere"))) === "refused", "copying or moving a folder that holds it: refused");
ok(await areason(() => P.trash(dir)) === "denied" && await areason(() => P.trash(join(dir, "chats"))) === "denied", "trashing it, or anything in it: denied");
ok(!P.list(home).entries.some((e) => e.name === ".sagebrush-host") && !P.page(home, { hidden: true }).entries.some((e) => e.name === ".sagebrush-host"), "listing the home folder never shows the host's folder (hidden files shown or not)");
const found = await P.search("host", home);
ok(!found.results.some((r) => r.path.startsWith(dir)), "a search never finds anything in it", found);
ok(P.whyNot(keys) !== null && P.whyNot(join(home, "proj")) === null, "whyNot says which paths are reachable");

// ================= reading
writeFileSync(join(home, "proj", "big.bin"), Buffer.alloc(100, 7));
const r1 = P.read(join(home, "proj", "big.bin"), 10, 20);
ok(r1.data.length === 20 && r1.offset === 10 && r1.size === 100 && r1.more === true, "a read from an offset, of a length: that slice, and more after it");
ok(!P.read(join(home, "proj", "big.bin"), 90, 50).more && P.read(join(home, "proj", "big.bin"), 90, 50).data.length === 10, "the last slice: no more");
ok(reason(() => P.read(join(home, "proj"))) === "is_a_folder" && reason(() => P.read(join(home, "nope"))) === "not_found", "a folder or a missing file: said so, with its reason");
try { execFileSync("mkfifo", [join(home, "proj", "fifo")]); } catch {}
if (existsSync(join(home, "proj", "fifo"))) {
  const t0 = Date.now();
  ok(reason(() => P.read(join(home, "proj", "fifo"))) === "refused" && Date.now() - t0 < 2000, "a FIFO: refused at once, never a hang");
}

// ================= writing
const f = join(home, "proj", "w.txt");
const w1 = P.write(f, Buffer.from("one"), { create: true });
ok(w1.created === true && readFileSync(f, "utf8") === "one", "create: a new file");
ok(reason(() => P.write(f, Buffer.from("two"), { create: true })) === "exists" && readFileSync(f, "utf8") === "one", "create over an existing file: exists, nothing overwritten");
const conflict = P.write(f, Buffer.from("two"), { etag: "0-0-0" });
ok(conflict.conflict === true && conflict.etag === w1.etag && readFileSync(f, "utf8") === "one", "an etag that isn't the file's: a conflict with the etag now, nothing written");
const w2 = P.write(f, Buffer.from("two"), { etag: w1.etag });
ok(!("conflict" in w2) && readFileSync(f, "utf8") === "two" && w2.etag !== w1.etag, "the file's own etag: replaced, a new etag");
ok(!readdirSync(join(home, "proj")).some((n) => n.includes(".sb-") && n.endsWith(".tmp")), "no temporary file is left beside it");
symlinkSync(join(home, "proj", "a.txt"), join(home, "proj", "a-link"));
P.write(join(home, "proj", "a-link"), Buffer.from("through the link\n"));
ok(readFileSync(join(home, "proj", "a.txt"), "utf8") === "through the link\n", "a link to a file: its target is written");
symlinkSync(join(home, "proj", "nowhere"), join(home, "proj", "dangling"));
ok(reason(() => P.write(join(home, "proj", "dangling"), Buffer.from("x"))) === "refused" && !existsSync(join(home, "proj", "nowhere")), "a dangling link: refused, never written through");
ok(reason(() => P.write(join(home, "proj", "sub"), Buffer.from("x"))) === "is_a_folder", "writing a folder: is_a_folder");
ok(reason(() => P.write(join(home, "no", "such", "x.txt"), Buffer.from("x"))) === "not_found" && P.write(join(home, "made", "deep", "x.txt"), Buffer.from("x"), { parents: true }).created, "a missing folder: not_found, or made with parents");
const ro = join(home, "ro"); mkdirSync(ro);
writeFileSync(join(ro, "keep.txt"), "kept");
execFileSync("chmod", ["555", ro]);
const failedWrite = reason(() => P.write(join(ro, "keep.txt"), Buffer.from("lost?")));
execFileSync("chmod", ["755", ro]);
ok((failedWrite === "denied" || process.getuid?.() === 0) && readFileSync(join(ro, "keep.txt"), "utf8") === "kept" && readdirSync(ro).length === 1, "a write that can't be done (a read-only folder): denied, the file as it was, no temporary file left", failedWrite);
const st = P.stat(f);
ok(st.kind === "file" && st.size === 3 && typeof st.etag === "string", "stat: kind, size and etag");

// ================= moves, copies: never over anything
writeFileSync(join(home, "proj", "b.txt"), "bee");
ok(reason(() => P.rename(join(home, "proj", "b.txt"), join(home, "proj", "w.txt"))) === "exists" && readFileSync(join(home, "proj", "w.txt"), "utf8") === "two", "a move onto an existing name: exists, nothing overwritten");
ok(await areason(() => P.copy(join(home, "proj", "b.txt"), join(home, "proj", "w.txt"))) === "exists", "a copy onto an existing name: exists");
ok(reason(() => P.rename(join(home, "proj"), join(home, "proj", "sub", "inside"))) === "refused", "a folder moved inside itself: refused");
ok(reason(() => P.rename(home, join(root, "h2"))) === "refused" && reason(() => P.rename("/", "/x")) === "refused" && await areason(() => P.trash(home)) === "refused", "the home folder and the root: never moved or trashed");
const c = await P.copy(join(home, "proj", "sub"), join(home, "proj", "sub2"));
ok(c.dirs >= 1 && existsSync(join(home, "proj", "sub2")), "a folder copied, with its count", c);
P.rename(join(home, "proj", "b.txt"), join(home, "proj", "c.txt"));
ok(!existsSync(join(home, "proj", "b.txt")) && readFileSync(join(home, "proj", "c.txt"), "utf8") === "bee", "a move");

// (the move itself never replaces, even when the name is taken after the check: a file, a link, a folder)
writeFileSync(join(home, "m1"), "one"); writeFileSync(join(home, "m2"), "two");
ok(reason(() => moveNoReplace(join(home, "m1"), join(home, "m2"))) === "exists" && readFileSync(join(home, "m1"), "utf8") === "one" && readFileSync(join(home, "m2"), "utf8") === "two", "a file moved onto a taken name at the last moment: exists, both as they were");
symlinkSync(join(home, "m1"), join(home, "m-link"));
ok(reason(() => moveNoReplace(join(home, "m-link"), join(home, "m2"))) === "exists" && readFileSync(join(home, "m2"), "utf8") === "two", "a link moved onto a taken name: exists");
mkdirSync(join(home, "d1")); mkdirSync(join(home, "d2")); writeFileSync(join(home, "d2", "inside"), "x");
ok(reason(() => moveNoReplace(join(home, "d1"), join(home, "d2"))) === "exists" && existsSync(join(home, "d2", "inside")) && existsSync(join(home, "d1")), "a folder moved onto a taken name: exists, both as they were");
moveNoReplace(join(home, "m1"), join(home, "m3"));
ok(!existsSync(join(home, "m1")) && readFileSync(join(home, "m3"), "utf8") === "one", "a move to a free name: moved");

// ================= the Trash
const it = await P.trash(join(home, "proj", "c.txt"));
ok(!existsSync(join(home, "proj", "c.txt")) && P.trashList().some((x) => x.id === it.id && x.path === join(home, "proj", "c.txt")), "trashed: gone from its folder, listed in the Trash with where it was");
writeFileSync(join(home, "proj", "c.txt"), "a new one");
const back = P.restore(it.id);
ok(back.path === join(home, "proj", "c (restored).txt") && back.was === join(home, "proj", "c.txt") && readFileSync(join(home, "proj", "c.txt"), "utf8") === "a new one" && readFileSync(back.path, "utf8") === "bee", "restored beside a new file of the same name, never over it", back);
ok(reason(() => P.restore("../x")) === "refused" && reason(() => P.restore(".meta")) === "refused" && reason(() => P.restore(it.id)) === "not_found", "a Trash id with a slash or a dot first: refused; one restored already: not_found");

// ================= hardening rows (each a witness that failed before)
// (a removed but still open file of the host's, reached through /proc/self/fd: denied, by what the link says)
writeFileSync(join(dir, "open-secret.json"), "secret while open");
const fd = openSync(join(dir, "open-secret.json"), "r");
unlinkSync(join(dir, "open-secret.json"));
if (existsSync(`/proc/self/fd/${fd}`)) ok(reason(() => P.read(`/proc/self/fd/${fd}`)) === "denied", "a removed host file still open, through /proc/self/fd: denied");
closeSync(fd);
// (relative and dangling links trashed and restored exactly as they were)
mkdirSync(join(home, "links"));
writeFileSync(join(home, "links", "t.txt"), "t");
symlinkSync("t.txt", join(home, "links", "rel"));
symlinkSync("missing.txt", join(home, "links", "dangling"));
const tRel = await P.trash(join(home, "links", "rel")), tDang = await P.trash(join(home, "links", "dangling"));
const listed = P.trashList().map((x) => x.id);
ok(listed.includes(tRel.id) && listed.includes(tDang.id), "a relative link and a dangling one: listed in the Trash (never lost from it)", listed);
P.restore(tRel.id); P.restore(tDang.id);
ok(readlinkSync(join(home, "links", "rel")) === "t.txt" && readFileSync(join(home, "links", "rel"), "utf8") === "t" && readlinkSync(join(home, "links", "dangling")) === "missing.txt", "…restored exactly: the same link text, so a relative link means what it meant");
symlinkSync("t.txt", join(home, "links", "rel2"));
moveNoReplace(join(home, "links", "rel2"), join(home, "links", "rel3"));
ok(lstatSync(join(home, "links", "rel3")).isSymbolicLink() && readlinkSync(join(home, "links", "rel3")) === "t.txt", "a link moved: a link still (never a hard link to its target), with its text");
// (another disk: a move or a trash is refused, and nothing is removed)
let other = null; try { other = mkdtempSync("/dev/shm/sbfiles-"); } catch {}
if (other && statSync(other).dev !== statSync(home).dev) {
  const far = join(other, "work"); mkdirSync(far);
  for (let i = 0; i < 20; i++) writeFileSync(join(far, `f${i}`), String(i));
  ok(await areason(() => P.trash(far)) === "refused" && readdirSync(far).length === 20 && !P.trashList().some((x) => x.path === far), "a folder on another disk than the Trash: refused, all its files where they were, no hidden copy", readdirSync(far).length);
  ok(reason(() => P.rename(far, join(home, "moved-here"))) === "refused" && readdirSync(far).length === 20 && !existsSync(join(home, "moved-here")), "a move across disks: refused, nothing copied, nothing removed");
  // (a link moved to another disk: refused, the link kept (a link could be made anywhere; a move never crosses disks))
  mkdirSync(join(home, "xd")); symlinkSync("../proj", join(home, "xd", "rel-link"));
  ok(reason(() => P.rename(join(home, "xd", "rel-link"), join(far, "rel-link"))) === "refused" && readlinkSync(join(home, "xd", "rel-link")) === "../proj" && !existsSync(join(far, "rel-link")) && !readdirSync(join(home, "xd")).some((n) => n.startsWith(".sb-")), "a link moved to another disk: refused, the link kept, nothing made there");
  rmSync(other, { recursive: true, force: true });
}
// (the host's folder configured through a link: moving the link's parent is refused, and the real folder stays protected)
const real2 = join(root, "srv"); mkdirSync(join(real2, "state"), { recursive: true }); writeFileSync(join(real2, "state", "host-keys.json"), "k2");
symlinkSync(real2, join(home, "cfg"));
const P2 = new Place({ home, dir: join(home, "cfg", "state") });
ok(reason(() => P2.rename(join(home, "cfg"), join(home, "cfg-moved"))) === "refused", "the host's folder configured through a link: moving the link (a parent as configured) is refused");
renameSync(join(home, "cfg"), join(home, "cfg-moved-outside"));
ok(reason(() => P2.read(join(real2, "state", "host-keys.json"))) === "denied", "…and if it's moved outside the host, the real folder (as it was at start) stays protected");
renameSync(join(home, "cfg-moved-outside"), join(home, "cfg"));
// (a listing never tells the size or time of a host file behind a link)
writeFileSync(join(dir, "big-secret.bin"), Buffer.alloc(1234));
symlinkSync(join(dir, "big-secret.bin"), join(home, "links", "to-secret"));
const e = P.list(join(home, "links")).entries.find((x) => x.name === "to-secret");
ok(e?.kind === "link" && e.size === 0 && e.target === undefined && e.etag === undefined, "a link to a host file in a listing: only the link itself (size 0, no target, no etag)", e);
// (a listing's etag is the one stat and read give: a file, and a link to a file (its target's))
writeFileSync(join(home, "links", "plain.txt"), "plain");
symlinkSync(join(home, "links", "plain.txt"), join(home, "links", "to-plain"));
const le = P.list(join(home, "links")).entries;
const pe = le.find((x) => x.name === "plain.txt"), te = le.find((x) => x.name === "to-plain");
ok(pe?.etag === P.stat(join(home, "links", "plain.txt")).etag && pe.etag === P.read(join(home, "links", "plain.txt")).etag, "a listed file's etag is stat's and read's", { list: pe?.etag });
ok(te?.etag === P.stat(join(home, "links", "to-plain")).etag && te.etag === pe.etag, "a listed link to a file: its target's etag, as stat gives it", te);
// (an OS error's own words, which may name paths, never reach a client)
const g = fsError(Object.assign(new Error("EWEIRD: secret at /home/x/.sagebrush-host/k"), { code: "EWEIRD" }));
ok(!/sagebrush-host/.test(g.message) && /EWEIRD/.test(g.message), "an unmapped OS error: its code, never its message", g.message);
// (a copy is bounded: too many entries is refused before anything is copied)
const P3 = new Place({ home, dir, copyMax: { entries: 10, bytes: 1e9 } });
mkdirSync(join(home, "many-files"));
for (let i = 0; i < 20; i++) writeFileSync(join(home, "many-files", `x${i}`), "x");
ok(await areason(() => P3.copy(join(home, "many-files"), join(home, "many-copy"))) === "too_large" && !existsSync(join(home, "many-copy")) && !readdirSync(home).some((n) => n.includes(".sb-") && n.endsWith(".part")), "a copy over its bound: too_large, nothing copied, nothing left behind");
// (a search, while the folder it's in is swapped for a link to the host's folder and back, never finds the host's files)
mkdirSync(join(home, "swap", "inner"), { recursive: true });
let swaps = 0, stop = false;
const swapper = (async () => { while (!stop) { try { renameSync(join(home, "swap", "inner"), join(home, "swap", "inner-real")); symlinkSync(dir, join(home, "swap", "inner")); await new Promise((r) => setImmediate(r)); unlinkSync(join(home, "swap", "inner")); renameSync(join(home, "swap", "inner-real"), join(home, "swap", "inner")); swaps++; } catch {} await new Promise((r) => setImmediate(r)); } })();
let leaked = false;
for (let i = 0; i < 40 && !leaked; i++) { const s2 = await P.search("host-keys", join(home, "swap")); if (s2.results.length) leaked = true; }
stop = true; await swapper;
ok(!leaked && swaps > 0, "a search racing swaps of its folder with a link to the host's: never finds the host's files", { swaps, leaked });

// ================= races and edge cases (each a review witness, at the step another process could act)
{
  let hook = () => {};
  const R = new Place({ home, dir, race: (step) => hook(step) });
  const rd2 = join(home, "race"); mkdirSync(rd2);
  // (1) a copy's destination made just before the copy is put in place: exists, the late file kept
  writeFileSync(join(rd2, "src.txt"), "test");
  hook = (step) => { if (step === "copy:before-place") writeFileSync(join(rd2, "dst.txt"), "mine"); };
  ok(await areason(() => R.copy(join(rd2, "src.txt"), join(rd2, "dst.txt"))) === "exists" && readFileSync(join(rd2, "dst.txt"), "utf8") === "mine" && !readdirSync(rd2).some((n) => n.startsWith(".sb-")), "a copy's destination made at the last moment: exists, the late file kept, nothing left behind");
  // (2) an empty folder made at the destination just before a folder move: exists, both folders kept
  mkdirSync(join(rd2, "dir-a")); writeFileSync(join(rd2, "dir-a", "f"), "f");
  hook = (step) => { if (step === "move:before-reserve") mkdirSync(join(rd2, "dir-b")); };
  ok(reason(() => R.rename(join(rd2, "dir-a"), join(rd2, "dir-b"))) === "exists" && existsSync(join(rd2, "dir-a", "f")) && existsSync(join(rd2, "dir-b")), "an empty folder made at a folder move's destination at the last moment: exists, both kept");
  // (3) a save to the source while it's being moved: the moved file is the version taken, and the new save survives
  writeFileSync(join(rd2, "doc.txt"), "test");
  hook = (step) => { if (step === "move:captured") writeFileSync(join(rd2, "doc.txt"), "mine"); };
  R.rename(join(rd2, "doc.txt"), join(rd2, "doc-moved.txt"));
  ok(readFileSync(join(rd2, "doc-moved.txt"), "utf8") === "test" && readFileSync(join(rd2, "doc.txt"), "utf8") === "mine", "a save to a file while it's moved: the save survives at the old name, the moved one is the version taken");
  // (5) a guarded write whose file is replaced after its version was checked: a conflict, the newer file kept
  const g1 = R.write(join(rd2, "g.txt"), Buffer.from("old"), { create: true });
  hook = (step) => { if (step === "write:checked") { writeFileSync(join(rd2, "g.new"), "mine"); renameSync(join(rd2, "g.new"), join(rd2, "g.txt")); } };
  const gw = R.write(join(rd2, "g.txt"), Buffer.from("ours"), { etag: g1.etag });
  ok(gw.conflict === true && readFileSync(join(rd2, "g.txt"), "utf8") === "mine" && !readdirSync(rd2).some((n) => n.startsWith(".sb-")), "a file replaced after its version was checked: a conflict, the newer file kept, nothing left behind", gw);
  hook = () => {};
  // (6) a change in place that puts the modification time back: still a different version
  const v1 = R.write(join(rd2, "same-time.txt"), Buffer.from("one"), { create: true });
  const t1 = statSync(join(rd2, "same-time.txt")).mtime;
  await new Promise((r) => setTimeout(r, 20));
  writeFileSync(join(rd2, "same-time.txt"), "two"); utimesSync(join(rd2, "same-time.txt"), t1, t1);
  const v2 = R.write(join(rd2, "same-time.txt"), Buffer.from("abc"), { etag: v1.etag });
  ok(v2.conflict === true && readFileSync(join(rd2, "same-time.txt"), "utf8") === "two", "a change in place with its modification time put back: still a conflict", v2);
  // (17) a move out of a read-only folder: denied, and nothing left at the destination
  const roDir = join(rd2, "ro"); mkdirSync(roDir); writeFileSync(join(roDir, "x"), "x");
  execFileSync("chmod", ["555", roDir]);
  const mro = reason(() => R.rename(join(roDir, "x"), join(rd2, "x-out")));
  execFileSync("chmod", ["755", roDir]);
  if (process.getuid?.() !== 0) ok(mro === "denied" && !existsSync(join(rd2, "x-out")) && existsSync(join(roDir, "x")) && readdirSync(roDir).length === 1, "a move out of a read-only folder: denied, no second name left anywhere", mro);
  // (18) a search keeps every word
  writeFileSync(join(rd2, "a b c d e f g h i j"), "x");
  ok(await areason(() => R.search("a b c d e f g h i j missing", rd2)) === "refused", "a search of more than 10 words: refused, never words dropped");
  // (19) long names (many bytes each) write, trash and restore
  const longName = "漢".repeat(82);
  ok(!("conflict" in R.write(join(rd2, longName), Buffer.from("x"), { create: true })), "a file name of 82 three-byte characters: written");
  const tl = await R.trash(join(rd2, longName));
  ok(!existsSync(join(rd2, longName)) && R.trashList().some((x) => x.id === tl.id), "…trashed");
  writeFileSync(join(rd2, longName), "newer");
  const back2 = R.restore(tl.id);
  ok(existsSync(back2.path) && readFileSync(join(rd2, longName), "utf8") === "newer" && Buffer.byteLength(back2.path.split("/").pop()) <= 255, "…restored beside a newer one of the same name, the name fitting", back2.path.split("/").pop()?.length);
  const ascii = "n".repeat(250) + ".txt";
  writeFileSync(join(rd2, ascii), "a");
  const ta = await R.trash(join(rd2, ascii)); writeFileSync(join(rd2, ascii), "b");
  ok(existsSync(R.restore(ta.id).path), "a 254-character name restored beside a newer one");
  // (16) a watched folder removed and made again at once (the disk may give the new one the old one's number): the
  //      replacement told, the watch armed again on the new folder, its changes told (no need to watch it again)
  const hostRule = (abs) => { const why = P.whyNot(abs); if (why) throw new FsError(why, "denied"); };
  const hub5 = new WatchHub(), told5 = [];
  const W5 = new FolderWatches(hub5, (p) => told5.push(p), hostRule, 30);
  // (a folder is known by its number and birth time, so the one replaced has to be older than a tick of the disk's
  //  clock: two made in one tick with one number can't be told apart)
  const re = join(rd2, "re"), made = async () => { mkdirSync(re); await new Promise((r) => setTimeout(r, 50)); };
  await made();
  W5.add(re);
  rmSync(re, { recursive: true }); mkdirSync(re);
  ok(await until(() => told5.includes(re), 3000) && W5.size === 1 && hub5.size === 1, "a watched folder removed and made again at once: told as a change, still watched", { told5, w: W5.size, hub: hub5.size });
  await new Promise((r) => setTimeout(r, 100));
  told5.length = 0;
  writeFileSync(join(re, "after"), "x");
  ok(await until(() => told5.includes(re), 3000) && hub5.size === 1, "…and the new folder's changes told", { told5, size: hub5.size });
  // (16b) replaced several times quickly: one watch still, on the last folder
  for (let i = 0; i < 8; i++) { rmSync(re, { recursive: true }); mkdirSync(re); }
  await new Promise((r) => setTimeout(r, 300));
  told5.length = 0;
  writeFileSync(join(re, "after-many"), "x");
  ok(await until(() => told5.includes(re), 3000) && W5.size === 1 && hub5.size === 1, "a watched folder replaced 8 times quickly: one watch, on the last folder, its changes told", { told5, w: W5.size, hub: hub5.size });
  // (16c) replaced by a file: the watch ends, told once more
  told5.length = 0;
  rmSync(re, { recursive: true }); writeFileSync(re, "a file now");
  ok(await until(() => W5.size === 0 && hub5.size === 0, 3000) && await until(() => told5.includes(re), 3000), "a watched folder replaced by a file: told, and its watch ended", { told5, w: W5.size, hub: hub5.size });
  // (16d) replaced by a link to the host's folder: never armed on it (the watch ends), nothing in it ever told
  rmSync(re); mkdirSync(re);
  W5.add(re);
  told5.length = 0;
  rmSync(re, { recursive: true }); symlinkSync(dir, re);
  ok(await until(() => W5.size === 0 && hub5.size === 0, 3000), "a watched folder replaced by a link to the host's folder: its watch ended", { w: W5.size, hub: hub5.size });
  await new Promise((r) => setTimeout(r, 100));
  told5.length = 0;
  writeFileSync(join(dir, "watched-secret"), "x");
  await new Promise((r) => setTimeout(r, 300));
  ok(told5.length === 0 && reason(() => W5.add(re)) === "denied", "…a change in the host's folder never told, and watching the link: denied", told5);
  rmSync(re, { recursive: true, force: true }); rmSync(join(dir, "watched-secret"), { force: true });
  W5.closeAll();
  // (16e) a folder swapped for a link to the host's folder while its watch is armed again (after the check, before the
  //       OS watch): never armed on the host's folder
  let armHook = () => {};
  const hub6 = new WatchHub(undefined, (step) => armHook(step)), told6 = [];
  const W6 = new FolderWatches(hub6, (p) => told6.push(p), hostRule, 30);
  await made();
  W6.add(re);
  let swapped = false;
  armHook = (step) => { if (step === "watch:checked") { armHook = () => {}; rmSync(re, { recursive: true }); symlinkSync(dir, re); swapped = true; } };
  rmSync(re, { recursive: true }); mkdirSync(re);
  ok(await until(() => swapped && W6.size === 0 && hub6.size === 0, 3000), "a folder swapped for a link to the host's folder during its re-arm: its watch ended", { swapped, w: W6.size, hub: hub6.size });
  await new Promise((r) => setTimeout(r, 100));
  told6.length = 0;
  writeFileSync(join(dir, "watched-secret2"), "x");
  await new Promise((r) => setTimeout(r, 300));
  ok(told6.length === 0, "…and a change in the host's folder is never told", told6);
  rmSync(re, { recursive: true, force: true }); rmSync(join(dir, "watched-secret2"), { force: true });
  W6.closeAll();
  // (16f) the watch closed while it's armed again: no OS watch left, nothing told after
  const hub7 = new WatchHub(undefined, (step) => armHook(step)), told7 = [];
  const W7 = new FolderWatches(hub7, (p) => told7.push(p), hostRule, 30);
  await made();
  W7.add(re);
  let closedInArm = false;
  armHook = (step) => { if (step === "watch:checked") { armHook = () => {}; W7.closeAll(); closedInArm = true; } };
  rmSync(re, { recursive: true }); mkdirSync(re);
  ok(await until(() => closedInArm, 3000) && hub7.size === 0 && W7.size === 0, "a watch closed during its re-arm: no watch left", { closedInArm, hub: hub7.size, w: W7.size });
  writeFileSync(join(re, "after-close"), "x");
  await new Promise((r) => setTimeout(r, 300));
  ok(told7.length === 0 && hub7.size === 0, "…and nothing told after", told7);

  // ================= review round 2 witnesses (each at the step another process could act)
  const rd3 = join(home, "race2"); mkdirSync(rd3);
  const noSb = (d) => !readdirSync(d).some((n) => n.startsWith(".sb-"));
  const text = (f) => { try { return readFileSync(f, "utf8"); } catch { return null; } };
  // (c1) a change in place at the guarded write's "checked" step, its modification time put back: a conflict, kept
  writeFileSync(join(rd3, "c1.txt"), "old");
  const c1t = new Date(1_600_000_000_000); utimesSync(join(rd3, "c1.txt"), c1t, c1t);
  const c1e = R.stat(join(rd3, "c1.txt")).etag;
  hook = (step) => { if (step === "write:checked") { writeFileSync(join(rd3, "c1.txt"), "two"); utimesSync(join(rd3, "c1.txt"), c1t, c1t); } };
  const c1w = R.write(join(rd3, "c1.txt"), Buffer.from("abc"), { etag: c1e });
  hook = () => {};
  ok(c1w.conflict === true && text(join(rd3, "c1.txt")) === "two" && noSb(rd3), "a change in place (same size, modification time put back) after the version was checked: a conflict, the change kept", c1w);
  // (c1b) a save through a descriptor opened earlier, after the version was taken aside (before ours goes in, and after)
  for (const step of ["write:after-capture", "write:placed"]) {
    writeFileSync(join(rd3, "c1b.txt"), "old");
    const e0 = R.stat(join(rd3, "c1b.txt")).etag;
    const fdw = openSync(join(rd3, "c1b.txt"), "r+");
    hook = (s2) => { if (s2 === step) writeSync(fdw, "two", 0); };
    const wb = R.write(join(rd3, "c1b.txt"), Buffer.from("abc"), { etag: e0 });
    hook = () => {}; closeSync(fdw);
    ok(wb.conflict === true && readFileSync(join(rd3, "c1b.txt"), "utf8") === "two" && noSb(rd3), `a save through an open descriptor at ${step}: a conflict, the save kept`, { wb, now: readFileSync(join(rd3, "c1b.txt"), "utf8") });
  }
  // (c1c) after ours went in, a save to the version taken aside (an old descriptor) and another to the name (in place,
  //       or as a new file): a conflict, and both saves kept, never ours left over either
  for (const how of ["in place", "a new file"]) {
    const f1c = join(rd3, "c1c.txt"), kept1c = join(rd3, "c1c (kept).txt");
    rmSync(kept1c, { force: true }); writeFileSync(f1c, "old");
    const e1c = R.stat(f1c).etag;
    const fd1c = openSync(f1c, "r+");
    hook = (step) => {
      if (step !== "write:placed") return;
      writeSync(fd1c, "save1", 3);
      if (how === "in place") writeFileSync(f1c, "save2"); else { writeFileSync(join(rd3, "c1c.new"), "save2"); renameSync(join(rd3, "c1c.new"), f1c); }
    };
    const w1c = R.write(f1c, Buffer.from("ours"), { etag: e1c });
    hook = () => {}; closeSync(fd1c);
    ok(w1c.conflict === true && text(f1c) === "save2" && text(kept1c) === "oldsave1" && noSb(rd3), `a save to the version taken aside and another to the name (${how}) after ours went in: a conflict, both saves kept`, { w1c, now: text(f1c), kept: text(kept1c) });
    ok(w1c.etag === R.stat(f1c).etag, `…(${how}) the conflict's etag is the file's now (a write with it goes in)`, { answered: w1c.etag, now: R.stat(f1c).etag });
  }
  rmSync(join(rd3, "c1c (kept).txt"), { force: true });
  // (r3) a writer holds the original open (a descriptor opened before the write): with a read lease, it can't be proven
  //      unchanged, so both are kept: a conflict, the original back at the name (ours, proven, taken back), and the
  //      writer's save, even one made after the answer, lands in the file at the name. Without leases (best effort):
  //      a save at the moment it's being removed is seen and comes back at the name
  for (const leases of [true, false]) {
    withoutLeases(!leases);
    const f = join(rd3, `r3-${leases}.txt`); writeFileSync(f, "old");
    const e3 = R.stat(f).etag;
    const fd3 = openSync(f, "r+");
    hook = (step) => { if (step === "drop:opened") writeSync(fd3, "two", 0); };
    const w3 = R.write(f, Buffer.from("abc"), { etag: e3 });
    hook = () => {};
    const etagNow = R.stat(f).etag;
    if (leases) writeSync(fd3, "two", 0);
    closeSync(fd3);
    ok(w3.conflict === true && text(f) === "two" && !readdirSync(rd3).some((n) => n.startsWith(`r3-${leases} (kept`)) && noSb(rd3), leases ? "a writer holding the original open: a conflict, the original back at the name, its save (after the answer too) in it" : "without leases, a save to the version taken aside as it's being removed: a conflict, the save back at the name", { w3, now: text(f) });
    ok(w3.etag === etagNow, `…(${leases ? "leases" : "best effort"}) and the conflict's etag is the file's then`, { answered: w3.etag, now: etagNow });
  }
  withoutLeases(false);
  // (r3b) writers hold both the original and ours open, and both save: with leases neither can be proven, both kept
  //       (the original, saved to, at the name; ours beside it); without leases, the save to ours as it's being taken
  //       back keeps the name and the other is kept beside it
  for (const leases of [true, false]) {
    withoutLeases(!leases);
    const f = join(rd3, `r3b-${leases}.txt`), kept = join(rd3, `r3b-${leases} (kept).txt`);
    writeFileSync(f, "old");
    const e3b = R.stat(f).etag;
    const fdOld = openSync(f, "r+");
    let fdOurs = -1;
    hook = (step) => {
      if (step === "write:placed") { writeSync(fdOld, "save1", 3); fdOurs = openSync(f, "r+"); }
      if (step === "takeback:aside") writeSync(fdOurs, "save2", 0);
    };
    const w3b = R.write(f, Buffer.from("ours-data"), { etag: e3b });
    hook = () => {}; closeSync(fdOld); if (fdOurs >= 0) closeSync(fdOurs);
    const want = leases ? ["oldsave1", "ours-data"] : ["save2data", "oldsave1"];
    ok(w3b.conflict === true && text(f) === want[0] && text(kept) === want[1] && noSb(rd3), leases ? "writers holding both the original and ours: a conflict, the original (saved to) at the name, ours kept beside it" : "without leases, a save to ours as it's being taken back: a conflict, that save at the name, the other kept beside it", { w3b, now: text(f), kept: text(kept) });
    rmSync(kept, { force: true });
  }
  withoutLeases(false);
  // (r3e) item 14: a save through the name once ours is in (by a new file, or in place), then a write with the etag
  //       our answer gave: a conflict, that save kept (the etag answered is ours as it went in, not the name's now)
  for (const step of ["write:linked", "write:placed", "drop:done"]) for (const how of ["new file", "in place"]) {
    const f = join(rd3, "r3e.txt"); writeFileSync(f, "old");
    hook = (s2) => { if (s2 !== step) return; if (how === "new file") { writeFileSync(f + ".new", "newer"); renameSync(f + ".new", f); } else writeFileSync(f, "newer"); };
    const first = R.write(f, Buffer.from("abc"), { etag: R.stat(f).etag });
    hook = () => {};
    const second = "conflict" in first ? first : R.write(f, Buffer.from("abc!"), { etag: first.etag });
    ok(second.conflict === true && text(f) === "newer" && noSb(rd3), `a save through the name (${how}, at ${step}) after ours went in, then a write with our answer's etag: a conflict, that save kept`, { first, second, now: text(f) });
    rmSync(f, { force: true });
  }
  // (r3f) item 16 for a new file and a plain write (no etag): a save through the name the moment ours appears there,
  //       then a guarded write with our answer's etag: a conflict, that save kept
  for (const kind of ["create", "plain"]) for (const how of ["new file", "in place"]) {
    const f = join(rd3, "r3f.txt"); rmSync(f, { force: true });
    if (kind === "plain") writeFileSync(f, "old");
    hook = (s2) => { if (s2 !== "write:linked") return; if (how === "new file") { writeFileSync(f + ".new", "newer"); renameSync(f + ".new", f); } else writeFileSync(f, "newer"); };
    let first; try { first = R.write(f, Buffer.from("abc"), kind === "create" ? { create: true } : {}); } catch (e) { first = { error: e?.reason }; }
    hook = () => {};
    // (never success: a conflict (a new file: exists); and if it were, a write with its etag is a conflict)
    const second = first.etag && !first.conflict ? R.write(f, Buffer.from("abc!"), { etag: first.etag }) : first;
    ok((first.conflict === true || first.error === "exists") && (second.conflict === true || second.error === "exists") && text(f) === "newer" && noSb(rd3), `a save through the name (${how}) the moment ours appears (${kind} write): a conflict (a new file: exists), that save kept`, { first, second, now: text(f) });
    rmSync(f, { force: true });
  }
  // (r3c) a guarded write answers the etag the file has after it (the temporary name gone first)
  {
    const f = join(rd3, "r3c.txt"); writeFileSync(f, "old");
    const w = R.write(f, Buffer.from("new"), { etag: R.stat(f).etag });
    ok(!("conflict" in w) && w.etag === R.stat(f).etag && !("conflict" in R.write(f, Buffer.from("newer"), { etag: w.etag })), "a guarded write's etag is the file's now: the next write with it goes in", w);
  }
  // (r4) under a real file-size limit (32 KB, SIGXFSZ ignored, in a child process): nothing anyone saved is lost.
  //      A save to the version taken aside (in place, through a descriptor opened earlier) once ours is in: a
  //      conflict, and that version (64 KB, over the limit) renamed back whole, never copied; the same save at the
  //      moment it's being removed (after its proof, before the unlink: best effort): an explicit error, ours at the
  //      name, nothing half-written left; ours over the limit: an error, the file as it was
  {
    const lim = join(rd3, "limit"); mkdirSync(lim);
    const big = "a".repeat(65536);
    const underLimit = (f, step, size, openAt = null, later = false) => {
      const script = `import { Place } from ${JSON.stringify(new URL("../src/files/place.ts", import.meta.url).pathname)};
        import { openSync, writeSync } from "node:fs";
        let fd = ${openAt ? "-1" : `openSync(${JSON.stringify(f)}, "r+")`};
        const R = new Place({ home: ${JSON.stringify(home)}, dir: ${JSON.stringify(dir)}, race: (s) => { if (s === ${JSON.stringify(openAt)}) fd = openSync(${JSON.stringify(f)}, "r+"); if (s === ${JSON.stringify(step)}) writeSync(fd, "save1", 0); } });
        const e = R.stat(${JSON.stringify(f)}).etag;
        try { const w = R.write(${JSON.stringify(f)}, Buffer.alloc(${size}, 98), { etag: e }); ${later ? `writeSync(fd, "later", 0);` : ""} console.log(JSON.stringify(w)); }
        catch (x) { console.log(JSON.stringify({ error: x?.reason ?? "not FsError", message: String(x?.message) })); }`.replace(/\n\s*/g, " ");
      const r = spawnSync("bash", ["-c", `trap '' XFSZ; ulimit -f 32; exec ${JSON.stringify(process.execPath)} -e ${JSON.stringify(script)}`], { encoding: "utf8" });
      try { return JSON.parse(r.stdout.trim().split("\n").pop()); } catch { return { raw: r.stdout + r.stderr }; }
    };
    const clean = (d) => !readdirSync(d).some((n) => n.startsWith(".sb-") || n.includes("(kept"));
    const sub = (n) => { const d = join(lim, n); mkdirSync(d); return d; };
    const d1 = sub("1"), d2 = sub("2"), d3 = sub("3");
    const f1 = join(d1, "big1.txt"); writeFileSync(f1, big);
    const r1 = underLimit(f1, "write:placed", 8192);
    ok(r1.conflict === true && text(f1) === "save1" + big.slice(5) && clean(d1), "under a file-size limit, a save to the version taken aside once ours is in: a conflict, that version renamed back whole (never copied)", { r1, size: existsSync(f1) ? statSync(f1).size : null, left: readdirSync(d1) });
    // (item 15: the writer's descriptor opened after the guarded write starts; its save made once ours is in, and
    //  another after the answer: the version it writes to is at the name, whole, with both saves)
    const f2 = join(d2, "big2.txt"); writeFileSync(f2, big);
    const r2 = underLimit(f2, "drop:opened", 8192, "write:checked", true);
    ok(r2.conflict === true && text(f2) === "later" + big.slice(5) && clean(d2), "…a writer that opened the file after the guarded write started, under the limit: a conflict, the file it writes to renamed back whole at the name, its saves (one after the answer too) in it", { r2, now: text(f2)?.slice(0, 10), size: existsSync(f2) ? statSync(f2).size : null, left: readdirSync(d2) });
    const f3 = join(d3, "big3.txt"); writeFileSync(f3, big);
    const r3l = underLimit(f3, "none", 40960);
    ok(typeof r3l.error === "string" && text(f3) === big && clean(d3), "…ours over the limit: an error, the file as it was, nothing left", { r3l, left: readdirSync(d3) });
  }
  // (r5) the version taken aside swapped (once ours is in) for a link to the host's keys: never followed, so nothing of
  //      the host's folder is read or copied out; a conflict
  {
    const d5 = join(rd3, "r5"); mkdirSync(d5);
    const f = join(d5, "r5.txt"); writeFileSync(f, "old");
    const e5 = R.stat(f).etag;
    hook = (step) => {
      if (step !== "write:placed") return;
      const h = readdirSync(d5).find((n) => n.endsWith(".held"));
      if (h) { renameSync(join(d5, h), join(d5, "moved-away")); symlinkSync(join(dir, "host-keys.json"), join(d5, h)); }
    };
    const w5 = R.write(f, Buffer.from("ours"), { etag: e5 });
    hook = () => {};
    const leaked = readdirSync(d5).filter((n) => { try { return !lstatSync(join(d5, n)).isSymbolicLink() && /never shown/.test(readFileSync(join(d5, n), "utf8")); } catch { return false; } });
    ok(w5.conflict === true && leaked.length === 0 && readFileSync(join(dir, "host-keys.json"), "utf8") === '{"secret":"never shown"}', "the version taken aside swapped for a link to the host's keys: never followed, nothing of them copied out; a conflict", { w5, leaked, files: readdirSync(d5) });
  }
  // (r7) no hard links (as on a disk without them). Ours is never written at the name: put there whole by a rename in
  //      one step that never replaces, or, with neither, refused before anything is touched. A save through the name
  //      the moment ours appears (a new file there, or written into ours): never success, that save kept (item 18)
  {
    const d7 = join(rd3, "r7"); mkdirSync(d7);
    const clean7 = () => !readdirSync(d7).some((n) => n.startsWith(".sb-"));
    withoutHardLinks(true);
    for (const kind of ["guarded", "create"]) for (const how of ["new file", "in place"]) {
      const f = join(d7, `${kind}-${how.replace(" ", "-")}.txt`);
      if (kind === "guarded") writeFileSync(f, "old");
      hook = (step) => { if (step !== "write:linked") return; if (how === "new file") { writeFileSync(f + ".new", "xyz"); renameSync(f + ".new", f); } else writeFileSync(f, "xyz"); };
      let r; try { r = R.write(f, Buffer.from("abc"), kind === "guarded" ? { etag: R.stat(f).etag } : { create: true }); } catch (e) { r = { error: e?.reason ?? String(e) }; }
      hook = () => {};
      ok((r.conflict === true || r.error === "exists") && text(f) === "xyz" && clean7(), `no hard links, a ${kind} write: a save through the name (${how}) the moment ours appears: never success, that save kept`, { r, now: text(f), left: readdirSync(d7) });
    }
    // (with neither hard links nor a rename that never replaces: refused before anything is touched)
    withoutRenameNoReplace(true);
    const g = join(d7, "neither.txt"); writeFileSync(g, "old");
    const rg = reason(() => R.write(g, Buffer.from("abc"), { etag: R.stat(g).etag }));
    const rc = reason(() => R.write(join(d7, "neither-new.txt"), Buffer.from("abc"), { create: true }));
    const rm = reason(() => R.rename(g, join(d7, "neither-moved.txt")));
    ok(rg === "refused" && rc === "refused" && rm === "refused" && text(g) === "old" && !existsSync(join(d7, "neither-new.txt")) && !existsSync(join(d7, "neither-moved.txt")) && clean7(), "neither hard links nor a rename that never replaces: a guarded write, a new file and a move refused before anything is touched", { rg, rc, rm, left: readdirSync(d7) });
    withoutRenameNoReplace(false);
    // (an injected ENOSPC once ours is in, after a save through the name: an explicit error, that save kept, nothing of
    //  ours or of the version read left in the way)
    for (const kind of ["guarded", "create"]) {
      const f = join(d7, `enospc-${kind}.txt`);
      if (kind === "guarded") writeFileSync(f, "old");
      hook = (step) => { if (step !== "write:linked") return; writeFileSync(f + ".new", "newer"); renameSync(f + ".new", f); throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); };
      let r; try { r = R.write(f, Buffer.from("abc"), kind === "guarded" ? { etag: R.stat(f).etag } : { create: true }); } catch (e) { r = { error: e?.reason ?? String(e) }; }
      hook = () => {};
      ok(typeof r.error === "string" && text(f) === "newer" && clean7(), `no hard links, a ${kind} write failing (ENOSPC) after a save through the name: an explicit error, that save kept`, { r, now: text(f), kept: readdirSync(d7).filter((n) => n.includes("(kept")), left: readdirSync(d7) });
      for (const n of readdirSync(d7)) if (n.startsWith(`enospc-${kind} (kept`)) rmSync(join(d7, n));
    }
    withoutHardLinks(false);
    // (items 17 / #21574 item 7: a real file-size limit (8 KB, imposed after ours is staged, SIGXFSZ ignored, in a child
    //  process), no hard links, and another's save renamed over the name the moment ours appears: never success, that
    //  save kept, nothing removed that the write didn't make)
    for (const kind of ["guarded", "create"]) {
      const f = join(d7, `efbig-${kind}.txt`);
      if (kind === "guarded") writeFileSync(f, "o".repeat(65536));
      writeFileSync(f + ".theirs", "newer");
      const script = `import { Place, withoutHardLinks } from ${JSON.stringify(new URL("../src/files/place.ts", import.meta.url).pathname)};
        import { renameSync } from "node:fs"; import { execFileSync } from "node:child_process";
        withoutHardLinks(true);
        const R = new Place({ home: ${JSON.stringify(home)}, dir: ${JSON.stringify(dir)}, race: (s) => {
          if (s === "write:staged") execFileSync("prlimit", ["--pid", String(process.pid), "--fsize=8192"]);
          if (s === "write:linked") renameSync(${JSON.stringify(f + ".theirs")}, ${JSON.stringify(f)});
        } });
        try { const w = R.write(${JSON.stringify(f)}, Buffer.alloc(16384, 98), ${kind === "guarded" ? `{ etag: R.stat(${JSON.stringify(f)}).etag }` : "{ create: true }"}); console.log(JSON.stringify(w)); }
        catch (x) { console.log(JSON.stringify({ error: x?.reason ?? "not FsError", message: String(x?.message) })); }`.replace(/\n\s*/g, " ");
      const out = spawnSync("bash", ["-c", `trap '' XFSZ; exec ${JSON.stringify(process.execPath)} -e ${JSON.stringify(script)}`], { encoding: "utf8" });
      let r; try { r = JSON.parse(out.stdout.trim().split("\n").pop()); } catch { r = { raw: out.stdout + out.stderr }; }
      ok((r.conflict === true || typeof r.error === "string") && text(f) === "newer" && clean7(), `no hard links, a ${kind} write under a real 8 KB size limit, another's save renamed over the name as ours appears: never success, that save kept`, { r, now: text(f)?.slice(0, 10), left: readdirSync(d7) });
    }
  }
  // (r3d) a file whose version can't be checked (it can't be read): not replaced, said
  if (process.getuid?.() !== 0) {
    const f = join(rd3, "r3d.txt"); writeFileSync(f, "secret-ish");
    execFileSync("chmod", ["200", f]);
    const e = R.stat(f).etag;
    const why = reason(() => R.write(f, Buffer.from("x"), { etag: e }));
    execFileSync("chmod", ["644", f]);
    ok(why === "denied" && text(f) === "secret-ish" && noSb(rd3), "a guarded write over a file that can't be read (its version can't be checked): denied, the file as it was", why);
  }
  // (etag) a change that moves only the change time (same size, modification time put back): another etag
  writeFileSync(join(rd3, "et.txt"), "one"); utimesSync(join(rd3, "et.txt"), c1t, c1t);
  const et1 = R.stat(join(rd3, "et.txt")).etag;
  await new Promise((r) => setTimeout(r, 20));
  writeFileSync(join(rd3, "et.txt"), "two"); utimesSync(join(rd3, "et.txt"), c1t, c1t);
  ok(R.stat(join(rd3, "et.txt")).etag !== et1 && R.read(join(rd3, "et.txt")).etag !== et1, "an etag moves with the change time: a same-size change with its modification time put back has another etag");
  // (c2) a folder moved where the system can't rename without replacing: another empty folder put on the reservation
  //      at the last moment is never replaced (exists, both kept); and with the system's one step, the same
  for (const native of [false, true]) {
    withoutRenameNoReplace(!native);
    mkdirSync(join(rd3, "src-dir")); writeFileSync(join(rd3, "src-dir", "f"), "f");
    mkdirSync(join(rd3, "late"));
    hook = (step) => { if (step === "move:reserved" || (native && step === "move:before-reserve")) renameSync(join(rd3, "late"), join(rd3, "dst-dir")); };
    const m2 = reason(() => R.rename(join(rd3, "src-dir"), join(rd3, "dst-dir")));
    hook = () => {};
    ok(m2 === "exists" && existsSync(join(rd3, "src-dir", "f")) && existsSync(join(rd3, "dst-dir")) && readdirSync(join(rd3, "dst-dir")).length === 0, `a folder put on a folder move's destination at the last moment (${native ? "one step" : "reserved"}): exists, both kept`, m2);
    rmSync(join(rd3, "src-dir"), { recursive: true, force: true }); rmSync(join(rd3, "dst-dir"), { recursive: true, force: true }); rmSync(join(rd3, "late"), { recursive: true, force: true });
  }
  withoutRenameNoReplace(false);
  // (c3) a folder moved away while it's counted for the Trash, and a file put at its name: a conflict, the file kept
  mkdirSync(join(rd3, "work")); writeFileSync(join(rd3, "work", "w"), "w");
  hook = (step) => { if (step === "trash:counted") { renameSync(join(rd3, "work"), join(rd3, "kept")); writeFileSync(join(rd3, "work"), "replacement"); } };
  const c3 = await areason(() => R.trash(join(rd3, "work")));
  hook = () => {};
  ok(c3 === "conflict" && text(join(rd3, "work")) === "replacement" && existsSync(join(rd3, "kept", "w")) && !R.trashList().some((x) => x.path === join(rd3, "work")), "a folder replaced by a file while it's counted for the Trash: a conflict, the file untouched, nothing trashed", c3);
  // (a checked move: the folder is the one named, empty folders and links included)
  for (const action of ["add", "edit", "delete", "empty", "occupied", "during"]) {
    const d = join(rd3, "compare-" + action), f = join(d, "one");
    mkdirSync(d); writeFileSync(f, "first");
    const sum = (await import("node:crypto")).createHash("sha256").update(JSON.stringify([["one", 5, R.stat(f).etag]])).digest("hex");
    let during = false;
    hook = (step) => {
      if (step === "trash:counted") {
        if (action === "delete") unlinkSync(f);
        if (action === "edit") writeFileSync(f, "latest");
        if (action === "empty") mkdirSync(join(d, "empty"));
        if (action === "add" || action === "occupied") writeFileSync(join(d, "two"), "new");
      }
      if (step === "trash:checking") {
        if (action === "occupied") writeFileSync(d, "newcomer");
        if (action === "during") {
          const id = readdirSync(R.trashDir).find(n => n.endsWith("-compare-during"));
          writeFileSync(join(R.trashDir, id, "one"), "latest"); during = true;
        }
      }
    };
    const error = await R.trash(d, { files: 1, sum }).then(() => null, e => e);
    hook = () => {};
    const kept = R.trashList().find(x => x.path === d);
    const restored = existsSync(d) && (action === "delete" ? !existsSync(f) : action === "empty" ? existsSync(join(d, "empty")) :
      action === "add" ? text(join(d, "two")) === "new" : action === "occupied" ? text(d) === "newcomer" : text(f) === "latest");
    ok(error?.reason === "conflict" && restored && (action !== "during" || during) &&
      (action === "occupied" ? kept && error.message.includes(kept.id) && text(join(R.trashDir, kept.id, "two")) === "new" : !kept),
      "a checked move keeps both versions after " + action, error?.message);
  }
  // (a host that ends during a check, and the next one on that disk)
  const { VerbTable } = await import("../src/verbs.ts"), { registerFsVerbs } = await import("../src/verbs/fs.ts");
  const blank = { files: 0, sum: (await import("node:crypto")).createHash("sha256").update("[]").digest("hex") };
  const wire = (place, log) => {
    const verbs = new VerbTable();
    registerFsVerbs(verbs, { place, placeName: () => "test", log });
    return verbs;
  };
  {
    const path = join(rd3, "active-move");
    mkdirSync(path);
    let second;
    hook = step => {
      if (step !== "trash:checking") return;
      const id = readdirSync(R.trashDir).find(n => n.endsWith("-active-move"));
      const script = `import { Place } from ${JSON.stringify(new URL("../src/files/place.ts", import.meta.url).pathname)};
        const P = new Place({home:${JSON.stringify(home)},dir:${JSON.stringify(dir)}});
        P.recoverTrash(console.log);
        if (P.trashList().some(x => x.id === ${JSON.stringify(id)})) process.exit(2);
        try { P.restore(${JSON.stringify(id)}); } catch (e) { if (e.reason === "conflict") process.exit(0); }
        process.exit(3);`;
      second = spawnSync(process.execPath, ["-e", script], { encoding:"utf8" });
    };
    const moved = await R.trash(path, blank).catch(e => e);
    hook = () => {};
    ok(second?.status === 0 && !existsSync(path) && R.trashList().some(x => x.path === path && x.id === moved.id),
      "one host checks a folder and the other leaves it to that host", [second?.status, second?.stdout, second?.stderr, moved.message]);
  }
  {
    const path = join(rd3, "record");
    mkdirSync(path);
    hook = step => { if (step === "trash:sync") throw Object.assign(new Error("disk error"), {code:"EIO"}); };
    const error = await areason(() => R.trash(path, blank));
    hook = () => {};
    ok(error && existsSync(path) && !readdirSync(join(dir,"trash",".meta")).some(n => n.endsWith("-record.json") || n.endsWith("-record.checking")),
      "a move needs a record on disk", error);
  }
  for (const state of ["free", "busy", "parent changed"]) {
    const parent = join(rd3, "interrupted-" + state), path = join(parent, "book");
    mkdirSync(parent);
    mkdirSync(path); writeFileSync(join(path, "latest"), "kept");
    const script = `import { Place } from ${JSON.stringify(new URL("../src/files/place.ts", import.meta.url).pathname)};
      const P = new Place({home:${JSON.stringify(home)},dir:${JSON.stringify(dir)},race: step => { if (step === "trash:checking") process.exit(37); }});
      await P.trash(${JSON.stringify(path)}, ${JSON.stringify(blank)});`;
    const ran = spawnSync(process.execPath, ["-e", script], { encoding:"utf8" });
    if (state === "busy") writeFileSync(path, "another");
    if (state === "parent changed") { renameSync(parent, parent + "-old"); mkdirSync(parent); }
    const report = [], back = new Place({home, dir});
    wire(back, m => report.push(m));
    const kept = back.trashList().find(x => x.path === path);
    const named = kept && text(join(back.trashDir, kept.id, "latest")) === "kept" && report.some(m => m.includes(kept.id));
    ok(ran.status === 37 && (state === "free" ? text(join(path, "latest")) === "kept" && !kept :
      named && (state === "busy" ? text(path) === "another" : !existsSync(path))),
      "host stopped in the check, then restarted with the name " + state, [ran.status, ran.stderr, report]);
  }
  {
    const path = join(rd3, "lost-page"), ac = new AbortController();
    mkdirSync(path);
    const verbs = wire(R);
    hook = step => { if (step === "trash:checking") ac.abort(); };
    const lost = await verbs.call("fs.trash", {path, expect: blank}, {peer:{kind:"browser",id:"test"}, signal:ac.signal});
    hook = () => {};
    ok(ac.signal.aborted && lost.error?.data?.reason === "conflict" && existsSync(path) && !R.trashList().some(x => x.path === path),
      "the page goes away during the check: even a matching folder is put back", lost);
  }
  {
    const path = join(rd3, "folder-link"), target = join(rd3, "link-target");
    mkdirSync(target); symlinkSync("link-target", path);
    hook = step => { if (step === "trash:counted") writeFileSync(join(target,"later"), "late"); };
    const result = await R.trash(path, blank).catch(e => e.message);
    hook = () => {};
    ok(result.kind === "link" && readlinkSync(join(R.trashDir,result.id)) === "link-target" && text(join(target,"later")) === "late",
      "a link to a folder: only the link goes, its folder and a late file stay", result);
  }
  // (…and one whose host ends while the link has its private name: at the next start it's back, or in the Trash)
  for (const [state, native] of [["free", true], ["busy", true], ["free", false]]) {
    const parent = join(rd3, `link-${state}-${native}`), path = join(parent, "book"), target = join(parent, "shelf");
    mkdirSync(target, { recursive: true }); writeFileSync(join(target, "page"), "kept"); symlinkSync("shelf", path);
    const script = `import { Place } from ${JSON.stringify(new URL("../src/files/place.ts", import.meta.url).pathname)};
      import { withoutRenameNoReplace } from ${JSON.stringify(new URL("../src/files/noreplace.ts", import.meta.url).pathname)};
      withoutRenameNoReplace(${!native});
      const P = new Place({home:${JSON.stringify(home)},dir:${JSON.stringify(dir)},race: step => { if (step === "move:captured") process.exit(37); }});
      await P.trash(${JSON.stringify(path)}, ${JSON.stringify(blank)});`;
    const ran = spawnSync(process.execPath, ["-e", script], { encoding:"utf8" }), between = readdirSync(parent);
    if (state === "busy") writeFileSync(path, "another");
    const report = [], next = new Place({home, dir});
    wire(next, m => report.push(m));
    const kept = next.trashList().find(x => x.path === path), names = readdirSync(parent).sort();
    ok(ran.status === 37 && between.some(n => n.endsWith(".moving")) && names.join() === "book,shelf" && text(join(target, "page")) === "kept" && report.length === 1 &&
      (state === "free" ? readlinkSync(path) === "shelf" && !kept : text(path) === "another" && kept?.kind === "link" && readlinkSync(join(next.trashDir, kept.id)) === "shelf"),
      `a link to a folder, its host stopped partway, the name ${state} at the next start${native ? "" : " (no one-step rename)"}: ${state === "free" ? "back at its name" : "in the Trash"}`, [ran.status, ran.stderr, between, names, report]);
  }
  // (a folder somebody else makes between the look and the making is theirs)
  hook = step => { if (step === "mkdir:looked") mkdirSync(join(rd3, "both")); };
  const both = R.mkdir(join(rd3, "both"));
  hook = () => {};
  ok(both.existed === true && R.mkdir(join(rd3, "mine-alone/in")).existed === false, "a folder made says whether it was there, also one made at that moment", both);
  // (c3b) a move told what it must move (the identity checked): something else at the name is a conflict, nothing moved
  writeFileSync(join(rd3, "id-a"), "a"); writeFileSync(join(rd3, "id-b"), "b");
  const idB = lstatSync(join(rd3, "id-b"));
  ok(reason(() => moveNoReplace(join(rd3, "id-a"), join(rd3, "id-moved"), () => {}, { dev: idB.dev, ino: idB.ino })) === "conflict" && text(join(rd3, "id-a")) === "a" && !existsSync(join(rd3, "id-moved")), "a move of what's no longer the entry checked (another identity): a conflict, nothing moved");
  // (c5) a link whose text isn't UTF-8 (bytes 64 e9 61): moved, and trashed and restored, the same bytes, still working
  const raw = Buffer.from([0x64, 0xe9, 0x61]);
  writeFileSync(Buffer.concat([Buffer.from(rd3 + "/"), raw]), "target");
  for (const native of [true, false]) {
    withoutRenameNoReplace(!native);
    symlinkSync(raw, join(rd3, "bin-link"));
    R.rename(join(rd3, "bin-link"), join(rd3, "bin-link-2"));
    const moved = readlinkSync(join(rd3, "bin-link-2"), { encoding: "buffer" });
    const tb = await R.trash(join(rd3, "bin-link-2"));
    const back5 = R.restore(tb.id);
    const restored = readlinkSync(back5.path, { encoding: "buffer" });
    ok(Buffer.compare(moved, raw) === 0 && Buffer.compare(restored, raw) === 0 && readFileSync(back5.path, "utf8") === "target", `a link to a name that isn't UTF-8, moved and restored (${native ? "one step" : "made again"}): the same bytes, still working`, { moved, restored });
    unlinkSync(back5.path);
  }
  withoutRenameNoReplace(false);
  // (c6) a copy of a link (to a file, or dangling): a link, its text as it was
  writeFileSync(join(rd3, "t6.txt"), "t6"); symlinkSync("t6.txt", join(rd3, "l6")); symlinkSync("nowhere6", join(rd3, "d6"));
  await R.copy(join(rd3, "l6"), join(rd3, "l6-copy"));
  ok(lstatSync(join(rd3, "l6-copy")).isSymbolicLink() && readlinkSync(join(rd3, "l6-copy")) === "t6.txt" && readFileSync(join(rd3, "l6-copy"), "utf8") === "t6", "a copy of a link to a file: a link, the same text");
  const c6 = await areason(() => R.copy(join(rd3, "d6"), join(rd3, "d6-copy")));
  ok(c6 === null && lstatSync(join(rd3, "d6-copy")).isSymbolicLink() && readlinkSync(join(rd3, "d6-copy")) === "nowhere6" && noSb(rd3), "a copy of a dangling link: a link, the same text", c6);
  // (put back) an unexpected failure once a move or a trash has taken a file aside: it's put back, nothing left over
  const boom = () => { throw new Error("injected"); };
  for (const native of [true, false]) {
    withoutRenameNoReplace(!native);
    rmSync(join(rd3, "pb-moved.txt"), { force: true }); writeFileSync(join(rd3, "pb.txt"), "pb");
    hook = (step) => { if (step === "move:captured") boom(); };
    const pb1 = reason(() => R.rename(join(rd3, "pb.txt"), join(rd3, "pb-moved.txt")));
    ok(pb1 !== null && text(join(rd3, "pb.txt")) === "pb" && !existsSync(join(rd3, "pb-moved.txt")) && noSb(rd3), `a move failing after the file was taken aside (${native ? "one step" : "linked"}): put back, nothing at the new name`, pb1);
    const pb2 = await areason(() => R.trash(join(rd3, "pb.txt")));
    ok(pb2 !== null && text(join(rd3, "pb.txt")) === "pb" && !R.trashList().some((x) => x.path === join(rd3, "pb.txt")) && !readdirSync(join(dir, "trash", ".meta")).some((n) => n.includes("pb.txt")), "a trash failing after the file was taken aside: put back, no record left in the Trash", pb2);
    hook = () => {};
  }
  withoutRenameNoReplace(true);
  mkdirSync(join(rd3, "pb-dir")); writeFileSync(join(rd3, "pb-dir", "f"), "f");
  hook = (step) => { if (step === "move:reserved") boom(); };
  const pb3 = reason(() => R.rename(join(rd3, "pb-dir"), join(rd3, "pb-dir-2")));
  hook = () => {}; withoutRenameNoReplace(false);
  ok(pb3 !== null && existsSync(join(rd3, "pb-dir", "f")) && !existsSync(join(rd3, "pb-dir-2")), "a folder move failing after its new name was reserved: the folder where it was, the reservation removed", pb3);
  writeFileSync(join(rd3, "pb-w.txt"), "old");
  const pbe = R.stat(join(rd3, "pb-w.txt")).etag;
  hook = (step) => { if (step === "write:placed") boom(); };
  const pb4 = reason(() => R.write(join(rd3, "pb-w.txt"), Buffer.from("new"), { etag: pbe }));
  hook = () => {};
  ok(pb4 !== null && text(join(rd3, "pb-w.txt")) === "old" && noSb(rd3) && !readdirSync(rd3).some((n) => n.includes("(kept")), "a guarded write failing after its bytes went in: ours taken back, the version taken aside put back", pb4);
  // (c8) a watched folder moved with its parent, and the tree made again: watching it again watches the new one; and
  //      the periodic check finds it unasked
  for (const how of ["watched again", "checked"]) {
    const hub8 = new WatchHub(undefined, undefined, how === "checked" ? 100 : 60_000), told8 = [];
    const W8 = new FolderWatches(hub8, (p) => told8.push(p), hostRule, 30);
    const par = join(rd3, `parent-${how === "checked" ? "c" : "w"}`), sub = join(par, "sub");
    mkdirSync(sub, { recursive: true });
    W8.add(sub);
    renameSync(par, par + "-moved"); mkdirSync(sub, { recursive: true });
    if (how === "watched again") W8.add(sub);
    await new Promise((r) => setTimeout(r, 300));
    told8.length = 0;
    writeFileSync(join(sub, "new"), "x");
    ok(await until(() => told8.includes(sub), 3000) && hub8.size === 1 && W8.size === 1, `a watched folder moved with its parent, the tree made again (${how}): the new folder's changes told`, { told8, hub: hub8.size });
    W8.closeAll();
  }
  // (c9) a child of the watched folder's own name, made and removed 14 times in a second: the folder stays watched
  const hub9 = new WatchHub(), told9 = [];
  const W9 = new FolderWatches(hub9, (p) => told9.push(p), hostRule, 30);
  const build = join(rd3, "build"); mkdirSync(build);
  W9.add(build);
  const pause = () => new Promise((r) => setTimeout(r, 15));
  for (let i = 0; i < 14; i++) { writeFileSync(join(build, "build"), "x"); await pause(); unlinkSync(join(build, "build")); await pause(); }
  await new Promise((r) => setTimeout(r, 200));
  told9.length = 0;
  writeFileSync(join(build, "other"), "x");
  ok(await until(() => told9.includes(build), 3000) && W9.size === 1 && hub9.size === 1, "a child named as its folder, made and removed 14 times in a second: the folder still watched, a later change told", { told9, w: W9.size, hub: hub9.size });
  W9.closeAll();
  // (closed) a connection's watches closed: watching again is refused, and nothing is held
  ok(reason(() => W9.add(build)) === "refused" && hub9.size === 0 && W9.size === 0, "after a connection's watches are closed: watching again refused, no watch held");
}

// ================= pages of a folder, in the tree's order
const big = join(home, "many"); mkdirSync(big);
for (const n of ["file10", "file2", "File1", "zdir", ".hidden"]) writeFileSync(join(big, n), n);
mkdirSync(join(big, "adir"));
const p1 = P.page(big, { offset: 0, limit: 3 });
ok(p1.total === 5 && p1.entries.map((e) => e.name).join() === "adir,File1,file2" && typeof p1.version === "string", "a page: folders first, names in the tree's order (numbers as numbers), dot files left out", p1);
const p2 = P.page(big, { offset: 3, limit: 3, find: ["zdir"] });
ok(p2.version === p1.version && p2.entries.map((e) => e.name).join() === "file10,zdir" && p2.found?.zdir === 4, "the next page: the same listing (version), and find gives a name's place", p2);
ok(P.page(big, { hidden: true }).total === 6, "hidden: dot files too");
writeFileSync(join(big, "new"), "x");
ok(await until(() => P.page(big, {}).version !== p1.version, 3000), "a name added: a new version");
ok(natCmp("a2", "a10") < 0 && natCmp("B", "a") > 0 && natCmp("x01", "x1") !== 0, "natCmp: numbers as numbers, case aside");

// ================= folder watches
const hub = new WatchHub(3);
const seen = [];
const W = new FolderWatches(hub, (p) => seen.push(p), (abs) => { const why = P.whyNot(abs); if (why) throw new FsError(why, "denied"); }, 50);
const wd = join(home, "watched"); mkdirSync(wd);
W.add(wd);
writeFileSync(join(wd, "x"), "1"); writeFileSync(join(wd, "y"), "2");
ok(await until(() => seen.length >= 1, 3000) && seen.every((p) => p === wd), "a change in a watched folder: told, with the folder's path", seen);
await new Promise((r) => setTimeout(r, 200));
ok(seen.length <= 2, "two quick changes: told once or twice, debounced, never per file", seen);
ok(reason(() => W.add(dir)) === "denied" && reason(() => W.add(join(home, "proj", "state-link"))) === "denied", "watching the host's folder, or a link to it: denied");
ok(reason(() => W.add(join(home, "proj", "a.txt"))) === "not_a_folder", "watching a file: not_a_folder");
const W2 = new FolderWatches(hub, () => {}, () => {}, 50);
W2.add(wd);
ok(hub.size === 1, "two connections watching one folder: one OS watch");
W.add(join(home, "proj")); W.add(join(home, "many"));
ok(reason(() => W2.add(join(home, "made"))) === "refused", "the host's cap on folders watched: refused past it");
W.closeAll();
ok(hub.size === 1, "one connection's watches closed: the shared folder stays watched for the other");
W2.closeAll();
ok(hub.size === 0, "the last one closed: no OS watch left");
const before = seen.length;
writeFileSync(join(wd, "z"), "3");
await new Promise((r) => setTimeout(r, 200));
ok(seen.length === before, "after close: nothing more is told");
const hub4 = new WatchHub(), told4 = [];
const W4 = new FolderWatches(hub4, (p) => told4.push(p), () => {}, 50);
const doomed = join(root, "doomed"); mkdirSync(doomed);
W4.add(doomed);
execFileSync("rm", ["-rf", doomed]);
ok(await until(() => hub4.size === 0 && W4.size === 0, 3000) && await until(() => told4.includes(doomed), 3000), "a watched folder removed: told once more, and its watch ended (it never holds a place)", { hub: hub4.size, w: W4.size, told4 });
W4.closeAll();
const W3 = new FolderWatches(new WatchHub(), () => {}, () => {}, 50);
for (let i = 0; i < WATCH_MAX; i++) { mkdirSync(join(root, `w${i}`)); W3.add(join(root, `w${i}`)); }
mkdirSync(join(root, "one-more"));
ok(reason(() => W3.add(join(root, "one-more"))) === "refused", `a connection's cap (${WATCH_MAX} folders): refused past it`);
W3.closeAll();

done();
