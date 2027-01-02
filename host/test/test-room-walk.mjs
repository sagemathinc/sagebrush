// The look at the whole disk (host/src/drive/room-walk.ts): what each folder's line says, against folders made here: hard
// links inside and outside, which folders need another by a link, a file with holes, what can be made again, worktrees, a folder that goes while it's walked, one
// that can't be read, links in a loop, another disk below, a name that isn't UTF-8, and the process itself: its lines as it
// goes, its end when nobody reads, and its memory over 200,000 files.
//   bun host/test/test-room-walk.mjs
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { spawn } from "node:child_process";
import { chmodSync, closeSync, ftruncateSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { roomWalk } from "../src/drive/room-walk.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("room-walk");
const home = realpathSync(tempHome());
const FILE = new URL("../src/drive/room-walk.ts", import.meta.url).pathname;
const K = 1024;
const put = (p, bytes = 4 * K) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, Buffer.alloc(bytes, 7)); return p; };
const disk = (...ps) => ps.reduce((n, p) => n + lstatSync(p).blocks * 512, 0);
const walk = (root, o = {}, say = () => {}) => {
  const lines = [];
  roomWalk({ roots: [].concat(root), skip: [], depth: 9, least: 0, again: ["node_modules", "target"], ...o }, (l) => { lines.push(l); say(l); });
  return { lines, end: lines.at(-1), of: (p) => lines.find((l) => l.t === "folder" && l.path === p), paths: lines.filter((l) => l.t === "folder").map((l) => l.path) };
};
const whole = { t: "end", whole: true };
const J = JSON.stringify;

// ---- sums, order, depth, least
{ const r = join(home, "sums"), a = put(join(r, "a/x"), 8 * K), b = put(join(r, "a/deep/y"), 40 * K), c = put(join(r, "z"), 1);
  const w = walk(r), top = w.of(r);
  ok(top.files === 3 && top.size === 48 * K + 1 && top.frees === disk(r, a, b, c, join(r, "a"), join(r, "a/deep")) && top.unread === 0 && J(w.end) === J(whole), "a folder's files, their sizes, and what the disk gets back without it", [top, w.end]);
  ok(J(w.paths) === J([join(r, "a/deep"), join(r, "a"), r]), "a folder has its line after those in it", w.paths);
  ok(J(walk(r, { depth: 1 }).paths) === J([join(r, "a"), r]) && J(walk(r, { least: 20 * K * 1024 }).paths) === J([r]) && walk(r, { depth: 0 }).of(r).size === top.size, "deeper, or smaller than asked for: in the sum of the folder above, and the root always has a line");
  const when = Date.now() / 1000 + 500; utimesSync(b, when, when);
  ok(Math.abs(walk(r).of(r).changed - when * 1000) < 2, "the newest change of anything in it", walk(r).of(r).changed);
  const s = walk(r, { skip: [join(r, "a/deep")] }); ok(s.of(r).files === 2 && !s.of(join(r, "a/deep")), "a folder that's never entered isn't counted", s.paths);
  { const o = join(home, "opening"), on = "0123456789abcdef", left = "fedcba9876543210"; put(join(o, `.sagebrush-opening-${on}/it/x`), K); put(join(o, `.sagebrush-opening-${left}/it/x`), K); const n = (c) => walk(o, c).of(o).files; ok(J([n({ coming: [on] }), n({}), n({ coming: [on, left] })]) === "[1,2,0]", "what a closed folder brings along on its way back isn't counted, and one of that name that isn't on its way is", n({ coming: [on] })); }
  ok(J(walk(r, { only: [join(r, "a/deep")], depth: 1, least: 1e9 }).paths) === J([join(r, "a/deep"), r]), "only the folders asked for, however deep or small, and the root");
  ok(walk([r, join(r, "a"), r]).lines.filter((l) => l.t === "folder" && l.path === join(r, "a")).length === 1, "a root in another, or twice: counted once"); }

// ---- several names
{ const r = join(home, "links"), one = put(join(r, "p/in/one"), 64 * K); mkdirSync(join(r, "p/in2")); linkSync(one, join(r, "p/in2/two"));
  const out = put(join(r, "q/a"), 128 * K); linkSync(out, join(home, "elsewhere"));
  const w = walk(r), own = (...d) => disk(...d.map((x) => join(r, x)));
  ok(w.of(join(r, "p")).frees === own("p", "p/in", "p/in2") + disk(one), "a file with two names in a folder comes back with it, once", w.of(join(r, "p")));
  ok(w.of(join(r, "p/in")).frees === own("p/in") && w.of(join(r, "p/in2")).frees === own("p/in2") && w.of(join(r, "p/in")).size === 64 * K, "…but not with a folder that has only one of them", [w.of(join(r, "p/in")), w.of(join(r, "p/in2"))]);
  ok(w.of(join(r, "q")).frees === own("q") && w.of(join(r, "q")).size === 128 * K, "a file with a name outside: no room comes back", w.of(join(r, "q")));
  const cut = walk(r, { links: 0 }); ok(cut.end.linksCut === true && cut.of(r).frees === w.of(r).frees - disk(one) && !("linksCut" in w.end), "more of them than are kept: said, and the number is only too small", [cut.end, cut.of(r).frees, w.of(r).frees]);
  const two = walk([join(r, "p/in"), join(r, "p/in2")]); ok(two.of(join(r, "p/in2")).frees === own("p/in2"), "its names in two roots: with neither of them", two.lines); }

// ---- holes
{ const r = join(home, "holes"); mkdirSync(r); const fd = openSync(join(r, "big"), "w"); ftruncateSync(fd, 3 * 2 ** 30); closeSync(fd);
  const x = walk(r).of(r); ok(x.size === 3 * 2 ** 30 && x.frees === disk(r, join(r, "big")) && x.frees < 2 ** 20, "a file with holes: its size, and the little that it takes", x); }

// ---- folders that the system asks the person about (a Mac): left alone, whatever leads there
{ const r = join(home, "asks"), docs = join(r, "Documents"), lib = join(r, "Library"); put(join(docs, "in/f"), 64 * K); put(join(docs, "repo/.git/objects/x")); put(join(lib, "Mail/m"), 64 * K); put(join(lib, "Caches/c"), 32 * K); put(join(lib, "loose")); put(join(lib, "Caches2/c")); symlinkSync(join(r, "Documents2"), join(lib, "Caches/on")); symlinkSync(join(lib, "Caches/on/g"), join(r, "b")); put(join(r, "Documents2/g")); put(join(r, "a/one"));
  symlinkSync(join(docs, "in/f"), join(r, "a/straight")); symlinkSync(docs, join(r, "way")); symlinkSync("../way/in", join(r, "a/round")); symlinkSync(join(lib, "Caches/c"), join(r, "a/cached")); symlinkSync(join(docs, "none"), join(r, "a/nowhere"));
  put(join(r, "wt/f")); writeFileSync(join(r, "wt/.git"), `gitdir: ${docs}/repo/.git/worktrees/wt\n`);
  for (const d of ["objects/info", "refs", "worktrees/t"]) mkdirSync(join(r, "main/.git", d), { recursive: true }); put(join(r, "main/.git/HEAD"), 1); writeFileSync(join(r, "main/.git/worktrees/t/gitdir"), `${r}/way/tree/.git\n`); writeFileSync(join(r, "main/.git/objects/info/alternates"), `${docs}/repo/.git/objects\n`);
  if (process.platform === "linux") put(Buffer.from(join(lib, "x")).toString() + "y"), writeFileSync(Buffer.concat([Buffer.from(lib + "/caf"), Buffer.from([0xe9])]), "odd");
  // (a store with a link in itself; and a link by a name in other letters, which a Mac's disk takes for the same)
  for (const [n, l] of [["s1", "objects"], ["s2", "objects/info"], ["s3", "worktrees"]]) { const g = join(r, n, ".git"); for (const d of ["objects", "refs", "worktrees"]) if (d !== l) mkdirSync(join(g, d), { recursive: true }); put(join(g, "HEAD"), 1); symlinkSync(join(docs, "repo/.git", l), join(g, l)); }
  mkdirSync(join(docs, "repo/.git/objects/info"), { recursive: true }); mkdirSync(join(docs, "repo/.git/worktrees/t"), { recursive: true }); writeFileSync(join(docs, "repo/.git/objects/info/alternates"), "/none\n"); symlinkSync(join(r, "DOCUMENTS/in/f"), join(r, "other-letters"));
  // (in a process of its own, each call to the disk written down)
  const s = join(home, "asks.mjs"), job = { roots: [r], skip: [], depth: 9, least: 0, again: [], leave: [{ at: docs }, { at: lib, but: ["Caches", "None"] }] };
  writeFileSync(s, `import { mock } from "bun:test"; import * as fs from "node:fs"; const real = { ...fs }, all = { ...fs }, seen = [], lines = [];
    for (const k of Object.keys(real)) if (typeof real[k] === "function" && k.endsWith("Sync") && !["readSync", "writeSync", "closeSync"].includes(k)) all[k] = (...a) => { seen.push([k, String(a[0])]); return real[k](...a); };
    mock.module("node:fs", () => ({ ...all, default: all })); const { roomWalk } = await import(${J(FILE)}); roomWalk(${J(job)}, (l) => lines.push(l)); console.log(JSON.stringify({ seen, lines }));`);
  const { seen, lines } = JSON.parse(await new Promise((done) => { const c = spawn(process.execPath, [s], { stdio: ["ignore", "pipe", "inherit"] }); let t = ""; c.stdout.on("data", (d) => { t += d; }); c.on("close", () => done(t)); }));
  const caches = join(lib, "Caches"), lies = (p) => `${p}/`.toLowerCase().startsWith(docs.toLowerCase() + "/") || (p.startsWith(lib + "/") && p !== caches && !p.startsWith(caches + "/")), of = (p) => lines.find((l) => l.t === "folder" && l.path === p);
  // (where each call ended: of a link itself, where the link lies; also as it's written)
  const went = (k, p) => { const own = k === "lstatSync" || k === "readlinkSync"; try { return own ? join(realpathSync(dirname(p)), p.slice(dirname(p).length)) : realpathSync(p); } catch { return p; } }, near = seen.filter(([k, p]) => lies(went(k, p)) || lies(p));
  ok(seen.length > 30 && seen.some(([, p]) => p === join(caches, "c")) && near.length === 0, "nothing is asked of them, nor of what's in them: not by a link, a worktree, a store's own link or a borrowed one that leads there", near);
  ok(J(lines.filter((l) => l.t === "hidden").sort((a, b) => (a.path < b.path ? -1 : 1))) === J([{ t: "hidden", path: docs, left: true }, { t: "hidden", path: lib, left: true, but: ["Caches", "None"] }]), "each is told, and of which only some is looked at", lines.filter((l) => l.t === "hidden"));
  ok(of(caches)?.files === 2 && of(lib).files === 2 && of(lib).skipped === 1 && of(r).skipped === 2 && !of(docs) && of(join(r, "Documents2")) && lines.at(-1).whole, "the others are counted, and those around say that a part isn't", [of(lib), of(r), lines.at(-1)]);
  ok(lines.some((l) => l.t === "tree" && l.at === join(docs, "tree")) && lines.some((l) => l.t === "needs" && l.from === join(r, "wt") && l.to.startsWith(docs)) && lines.filter((l) => l.t === "into" && l.from.startsWith(join(r, "a") + "/")).length === 1 && lines.some((l) => l.t === "into" && l.from === join(r, "b") && l.to.startsWith(join(r, "Documents2"))), "a worktree there still needs its repository; a link into what's looked at is told", lines.filter((l) => ["tree", "needs", "into"].includes(l.t))); }

// ---- what can be made again
{ const r = join(home, "again"), m = join(r, "app/node_modules"); put(join(m, "x/node_modules/y/f"), 32 * K); put(join(m, "g"), 4 * K); put(join(r, "app/src/a")); put(join(r, "lib/target/o"), 100 * K); put(join(r, "target.txt"));
  const w = walk(r), top = w.of(r);
  ok(J(top.again.map((x) => [x.path, x.files])) === J([[join(r, "lib/target"), 1], [m, 2]]) && top.again[1].frees === disk(m, join(m, "g"), join(m, "x"), join(m, "x/node_modules"), join(m, "x/node_modules/y"), join(m, "x/node_modules/y/f")), "what can be made again, each with what it takes, the largest first, also from below", top.again);
  const when = Date.now() / 1000 + 900; utimesSync(join(m, "x/node_modules/y/f"), when, when); const now = walk(r).of(r).again;
  ok(Math.abs(now.find((x) => x.path === m).touched - when * 1000) < 2 && now.find((x) => x.path !== m).touched < Date.now() + 1000, "…and the newest change of anything in it", now);
  // (its date set back after an edit; and one with a second name made now, whose contents are old)
  const back = join(home, "back/node_modules"), two = join(home, "back2/node_modules"), T = (p, name) => walk(p).of(p).again.find((x) => x.path === name).touched; put(join(back, "f")); put(join(two, "f"));
  linkSync(join(two, "f"), join(home, "f-elsewhere")); utimesSync(two, 1e9, 1e9); utimesSync(join(two, "f"), 1e9, 1e9); const t0 = lstatSync(two).ctimeMs;
  await new Promise((x) => setTimeout(x, 60)); writeFileSync(join(back, "f"), "edited"); utimesSync(join(back, "f"), 1e9, 1e9); utimesSync(join(two, "f"), 1e9, 1e9);
  ok(T(dirname(back), back) >= Math.floor(lstatSync(join(back, "f")).ctimeMs) && T(dirname(two), two) === Math.round(t0) && lstatSync(join(two, "f")).ctimeMs > t0 + 30, "…also with the date set back; a new name elsewhere for a file isn't a change of it", [T(dirname(back), back), T(dirname(two), two), t0]);
  ok(!w.paths.some((p) => p.includes("node_modules") || p.endsWith("/target")) && w.of(join(r, "app")).files === 3 && J(w.of(join(r, "app/src")).again) === "[]", "it has no line itself, nor what's in it; the folder above counts it", w.paths);
  const many = join(home, "many"); for (let i = 0; i < 60; i++) put(join(many, `p${i}/target/o`), i < 50 ? 16 * K : 4 * K);
  const x = walk(many, { depth: 0 }).of(many); ok(x.again.length === 50 && x.more?.n === 10 && x.more.files === 10 && x.again.every((a) => a.frees > x.more.frees / 10), "of very many, the 50 largest by name and the others together", [x.again.length, x.more]); }

// ---- git
{ const r = join(home, "git"); put(join(r, "repo/.git/HEAD")); put(join(r, "tree/f")); writeFileSync(join(r, "tree/.git"), `gitdir: ${r}/repo/.git/worktrees/tree\n`); put(join(r, "sub/f")); writeFileSync(join(r, "sub/.git"), "gitdir: ../.git/modules/sub\n");
  mkdirSync(join(r, "repo/.git/worktrees/tree"), { recursive: true }); put(join(r, "alone/.git/HEAD")); put(join(r, "copy/f")); symlinkSync(join(r, "tree/.git"), join(r, "copy/.git"));
  const w = walk(r); ok(w.of(join(r, "repo")).git === "repository" && w.of(join(r, "tree")).git === "worktree" && !("git" in w.of(join(r, "sub"))) && !("git" in w.of(r)), "a repository, a worktree, and neither for a part of the one above", w.lines);
  ok(w.of(join(r, "repo")).trees === 1 && !("trees" in w.of(join(r, "alone"))) && !("trees" in w.of(join(r, "tree"))), "a repository says how many worktrees need it", w.of(join(r, "repo")));
  { const q = join(home, "desktop/repo"); put(join(q, ".git/worktrees/.DS_Store"), 1); put(join(q, ".git/HEAD"), 1); for (const d of ["objects", "refs"]) mkdirSync(join(q, ".git", d)); ok(!walk(q).lines.some((l) => l.t === "tree"), "a desktop's own file in a repository's list is no worktree", walk(q).lines); }
  ok(!("git" in w.of(join(r, "copy"))), "a .git that is only a link to a worktree's: a copy, no worktree", w.of(join(r, "copy"))); }

// ---- who needs a folder
{ const r = join(home, "into"), into = (w) => w.lines.filter((l) => l.t === "into").map((l) => [l.from.slice(r.length + 1), l.to.slice(r.length + 1), l.n]).sort();
  put(join(r, "w/old/node_modules/p/f")); put(join(r, "w/old/src/a")); put(join(r, "w/live/f")); put(join(r, "w/chain/f"));
  symlinkSync("../old/node_modules", join(r, "w/live/node_modules")); symlinkSync(join(r, "w/old/src/a"), join(r, "w/live/a"));
  symlinkSync("../live/node_modules/p", join(r, "w/chain/p")); symlinkSync("w/old", join(r, "current"));
  symlinkSync("p/f", join(r, "w/old/node_modules/own")); symlinkSync("../..", join(r, "w/old/up")); symlinkSync("../nothing", join(r, "w/old/gone")); symlinkSync("/usr/bin", join(r, "w/old/bin"));
  const w = walk(r, { depth: 2 });
  ok(J(into(w)) === J([["current", "w/old", 1], ["w/chain", "w/live", 1], ["w/chain", "w/old", 1], ["w/live", "w/old", 2]]), "links into another folder: from where, and how many; over a link between, both; not one's own, one that leads up, nowhere, or out of what is walked", into(w));
  ok(J(into(walk(r, { depth: 3 })).filter((x) => x[0] === "w/live/node_modules")) === J([["w/live/node_modules", "w/old/node_modules", 1]]), "…as deep as asked for", into(walk(r, { depth: 3 })));
  put(join(r, "w/old/node_modules/q/f")); symlinkSync("../p", join(r, "w/old/node_modules/q/p")); ok(!into(walk(r, { depth: 9 })).some((x) => x[0].startsWith("w/old/")), "…but not within what can be made again", into(walk(r, { depth: 9 })));
  ok(J(into(walk([join(r, "w/live"), join(r, "w/old")], { depth: 0 }))) === J([["w/live/a", "w/old/src", 1], ["w/live/node_modules", "w/old/node_modules", 1]]), "…and from one root into another", into(walk([join(r, "w/live"), join(r, "w/old")], { depth: 0 })));
  const c = walk(r, { depth: 2, pairs: 1 }); ok(c.end.intoCut === true && into(c).length === 1 && !("intoCut" in w.end), "more than are kept: said", c.end); }

// ---- links, what can't be read, what goes meanwhile
{ const r = join(home, "odd"); put(join(r, "d/f")); symlinkSync(r, join(r, "d/up")); symlinkSync("loop", join(r, "loop")); symlinkSync("/usr", join(r, "usr"));
  const w = walk(r); ok(w.of(r).files === 4 && w.of(r).size < 8 * K && w.end.whole, "links are what they are, and none is followed", w.of(r));
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    put(join(r, "shut/f")); chmodSync(join(r, "shut"), 0); const s = walk(r); symlinkSync(join(r, "shut/f"), join(r, "d/in")); symlinkSync("c2", join(r, "d/c1")); symlinkSync("c1", join(r, "d/c2")); const t = walk(r); for (const x of ["in", "c1", "c2"]) rmSync(join(r, "d", x)); chmodSync(join(r, "shut"), 0o700);
    ok(J(s.lines.filter((l) => l.t === "hidden")) === J([{ t: "hidden", path: join(r, "shut") }]), "…and named", s.lines);
    ok(w.of(r).unread === 0 && t.of(join(r, "d")).unread === 1, "a link whose end can't be looked at: not known; one that leads nowhere, or in a circle, needs nothing", [w.of(r), t.of(join(r, "d"))]);
    ok(s.of(r).unread === 1 && s.of(join(r, "shut")).unread === 1 && s.of(r).files === 4 && s.end.whole, "a folder that can't be read is said, there and above, and the others are counted", [s.of(r), s.end]); } }
{ const r = join(home, "goes"); for (const n of ["a", "b", "c"]) put(join(r, n, "f"));
  let first = null; const w = walk(r, {}, (l) => { if (!first && l.t === "folder") { first = l.path; for (const n of ["a", "b", "c"]) if (join(r, n) !== first) rmSync(join(r, n), { recursive: true }); } });
  ok(w.of(r).files === 1 && w.of(r).unread === 0 && w.paths.length === 2 && w.end.whole, "folders that are removed while it walks: not there, and no fault", [w.paths, w.of(r)]);
  const r2 = join(home, "turns"); for (const n of ["a", "b"]) put(join(r2, n, "f")); put(join(home, "out/secret"), 9 * K);
  let did = false; const t = walk(r2, {}, (l) => { if (did || l.t !== "folder") return; did = true; const o = join(r2, l.path.endsWith("/a") ? "b" : "a"); renameSync(o, `${o}-was`); symlinkSync(join(home, "out"), o); });
  ok(t.of(r2).files === 1 && !t.paths.some((p) => p.includes("out")), "a folder that becomes a link meanwhile isn't followed", t.lines);
  const none = walk([join(home, "nothing"), r]); ok(none.end.whole === false && none.end.why.includes("nothing") && none.of(r)?.files === 1, "a root that isn't there: said at the end, and the others are walked", none.lines); }
if (process.platform === "linux") {
  const r = join(home, "bytes"); mkdirSync(join(r), { recursive: true });
  const b = (...x) => Buffer.concat(x.map((y) => Buffer.from(y))); mkdirSync(b(r, "/d", [0xff])); writeFileSync(b(r, "/d", [0xff], "/f", [0xfe]), Buffer.alloc(12 * K)); put(join(r, "real-\ufffd"), 5);
  const w = walk(r).of(r); ok(w.files === 2 && w.size === 12 * K + 5 && w.unread === 2, "names that aren't UTF-8 are counted, and said", w);
  // (a link whose own name isn't: whom it needs is known as with any other, what it names and where that ends)
  const o = join(home, "odd-link"), at = (n) => join(o, n); put(at("real/x/f")); mkdirSync(at("a")); symlinkSync(at("real"), at("hop")); symlinkSync(at("hop/x"), b(at("a/l"), [0xff]));
  for (const leave of [undefined, [{ at: at("left") }]]) { const to = walk(o, { leave }).lines.filter((l) => l.t === "into" && l.from === at("a/l\ufffd")).map((l) => l.to).sort(); ok(J(to) === J([at("hop/x"), at("real/x")]), `a link whose name isn't UTF-8 needs what it names, and the folder at its real end${leave ? ", also where some folders are left alone" : ""}`, to); }
  if (statSync("/dev/shm").dev !== statSync("/dev").dev) { const d = walk("/dev", { depth: 1 }); ok(!!d.of("/dev") && !d.of("/dev/shm") && !d.of("/dev/pts"), "another disk below isn't entered", d.paths);
    const n = readdirSync("/dev").filter((x) => lstatSync(`/dev/${x}`).dev !== lstatSync("/dev").dev).length; ok(n >= 1 && d.of("/dev").other >= n && !("other" in w), "…and is said, with how many", [n, d.of("/dev")]); }
  // (one that is deeper: what lies in /sys/kernel, and nothing else of /sys)
  const dev = (x) => { try { return lstatSync(x).dev; } catch { return -1; } }, sys = dev("/sys"), kernel = dev("/sys/kernel") === sys ? readdirSync("/sys/kernel").map((x) => `/sys/kernel/${x}`) : [], disks = kernel.filter((x) => ![sys, -1].includes(dev(x)));
  if (disks.length) { const w = walk("/sys", { depth: 1, skip: [...readdirSync("/sys").filter((x) => x !== "kernel").map((x) => `/sys/${x}`), ...kernel.filter((x) => !disks.includes(x))] });
    ok(w.of("/sys/kernel").other === disks.length && w.of("/sys").other === disks.length, "…also in the folders above", w.lines); } }

// ---- the process
const start = (job) => { const p = spawn(process.execPath, [FILE], { stdio: ["pipe", "pipe", "inherit"] }); p.stdin.write(J({ skip: [], depth: 1, least: 0, again: [], ...job }) + "\n"); return p; };
const over = (p) => new Promise((r) => p.on("exit", (code, signal) => r({ code, signal })));
{ const p = start({ roots: [join(home, "sums")] }); let out = ""; p.stdout.on("data", (d) => { out += d; }); const e = await over(p), lines = out.trim().split("\n").map((l) => JSON.parse(l));
  ok(e.code === 0 && J(lines.at(-1)) === J(whole) && lines.filter((l) => l.t === "folder").length === 2, "one line in (its input still open), lines out, and it ends", [e, lines]); }
{ const r = join(home, "large"), MANY = 200_000, linked = 20_000; mkdirSync(join(r, "kept"), { recursive: true });
  for (let i = 0; i < MANY / 1000; i++) { const d = join(r, `d${i}`); mkdirSync(d); for (let k = 0; k < 1000; k++) { const f = join(d, `f${k}`); if (k < linked / (MANY / 1000)) { writeFileSync(f, ""); linkSync(f, join(home, `large/kept/${i}-${k}`)); } else writeFileSync(f, ""); } }
  const p = start({ roots: [r] }), t0 = Date.now(); let out = "", most = 0;
  const rss = setInterval(() => { try { most = Math.max(most, Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${p.pid}/status`, "utf8"))[1])); } catch {} }, 20);
  p.stdout.on("data", (d) => { out += d; }); const e = await over(p); clearInterval(rss);
  const lines = out.trim().split("\n").map((l) => JSON.parse(l)), top = lines.find((l) => l.path === r);
  console.log(`     (${MANY + linked} names in ${Date.now() - t0} ms, at most ${Math.round(most / 1024)} MB)`);
  ok(e.code === 0 && top.files === MANY + linked && lines.at(-1).whole, "200,000 files: all counted", [e, top]);
  if (process.platform === "linux") ok(most > 0 && most < 200 * 1024, "…in less than 200 MB of memory", most);
  // (nobody reads any more: it ends by itself, though there'd be much to walk)
  const q = start({ roots: ["/usr", r] }); q.stdout.destroy(); const how = await Promise.race([over(q), new Promise((x) => setTimeout(x, 20_000, "still there"))]); if (how === "still there") q.kill("SIGKILL");
  ok(how !== "still there" && how.code === 1, "nobody reads any more: it ends", how); }
done();
