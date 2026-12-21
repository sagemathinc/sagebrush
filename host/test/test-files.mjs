// This host's files (host/src/files/place.ts, watch.ts): the host's own folder never reachable (by path, by "..", by a
// link, by a search), nothing ever overwritten by a move, copy, restore or create, writes atomic and guarded by etags,
// the Trash, paged listings in the tree's order, and folder watches.
//   bun host/test/test-files.mjs
// ci: checks.1 order=58 runner=bun
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { absOf, FsError, moveAcross, natCmp, Place } from "../src/files/place.ts";
import { FolderWatches, WatchHub, WATCH_MAX } from "../src/files/watch.ts";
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
ok(reason(() => P.copy(join(dir, "host-keys.json"), join(home, "stolen.json"))) === "denied" && !existsSync(join(home, "stolen.json")), "copying out of it: denied, nothing copied");
ok(reason(() => P.copy(home, join(root, "home-copy"))) === "refused" && reason(() => P.rename(home, join(root, "elsewhere"))) === "refused", "copying or moving a folder that holds it: refused");
ok(reason(() => P.trash(dir)) === "denied" && reason(() => P.trash(join(dir, "chats"))) === "denied", "trashing it, or anything in it: denied");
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
ok(reason(() => P.copy(join(home, "proj", "b.txt"), join(home, "proj", "w.txt"))) === "exists", "a copy onto an existing name: exists");
ok(reason(() => P.rename(join(home, "proj"), join(home, "proj", "sub", "inside"))) === "refused", "a folder moved inside itself: refused");
ok(reason(() => P.rename(home, join(root, "h2"))) === "refused" && reason(() => P.rename("/", "/x")) === "refused" && reason(() => P.trash(home)) === "refused", "the home folder and the root: never moved or trashed");
const c = P.copy(join(home, "proj", "sub"), join(home, "proj", "sub2"));
ok(c.dirs >= 1 && existsSync(join(home, "proj", "sub2")), "a folder copied, with its count", c);
P.rename(join(home, "proj", "b.txt"), join(home, "proj", "c.txt"));
ok(!existsSync(join(home, "proj", "b.txt")) && readFileSync(join(home, "proj", "c.txt"), "utf8") === "bee", "a move");

// (the move itself never replaces, even when the name is taken after the check: a file, a link, a folder)
writeFileSync(join(home, "m1"), "one"); writeFileSync(join(home, "m2"), "two");
ok(reason(() => moveAcross(join(home, "m1"), join(home, "m2"))) === "exists" && readFileSync(join(home, "m1"), "utf8") === "one" && readFileSync(join(home, "m2"), "utf8") === "two", "a file moved onto a taken name at the last moment: exists, both as they were");
symlinkSync(join(home, "m1"), join(home, "m-link"));
ok(reason(() => moveAcross(join(home, "m-link"), join(home, "m2"))) === "exists" && readFileSync(join(home, "m2"), "utf8") === "two", "a link moved onto a taken name: exists");
mkdirSync(join(home, "d1")); mkdirSync(join(home, "d2")); writeFileSync(join(home, "d2", "inside"), "x");
ok(reason(() => moveAcross(join(home, "d1"), join(home, "d2"))) === "exists" && existsSync(join(home, "d2", "inside")) && existsSync(join(home, "d1")), "a folder moved onto a taken name: exists, both as they were");
moveAcross(join(home, "m1"), join(home, "m3"));
ok(!existsSync(join(home, "m1")) && readFileSync(join(home, "m3"), "utf8") === "one", "a move to a free name: moved");

// ================= the Trash
const it = P.trash(join(home, "proj", "c.txt"));
ok(!existsSync(join(home, "proj", "c.txt")) && P.trashList().some((x) => x.id === it.id && x.path === join(home, "proj", "c.txt")), "trashed: gone from its folder, listed in the Trash with where it was");
writeFileSync(join(home, "proj", "c.txt"), "a new one");
const back = P.restore(it.id);
ok(back.path === join(home, "proj", "c (restored).txt") && back.was === join(home, "proj", "c.txt") && readFileSync(join(home, "proj", "c.txt"), "utf8") === "a new one" && readFileSync(back.path, "utf8") === "bee", "restored beside a new file of the same name, never over it", back);
ok(reason(() => P.restore("../x")) === "refused" && reason(() => P.restore(".meta")) === "refused" && reason(() => P.restore(it.id)) === "not_found", "a Trash id with a slash or a dot first: refused; one restored already: not_found");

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
