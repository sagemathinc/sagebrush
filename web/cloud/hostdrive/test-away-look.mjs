// The look at a folder before it's put away (host/src/drive/away-look.ts): what a copy can't hold stops it, by name, and a yes is a
// yes to exactly what was there.
//   bun web/cloud/hostdrive/test-away-look.mjs
// ci: checks.1 order=60 runner=bun
import { spawnSync } from "node:child_process";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { extras } from "../../../host/src/drive/away-extras.ts";
import { awayLook, mayGo } from "../../../host/src/drive/away-look.ts";

const { ok, done } = check("away-look");
const root = mkdtempSync(join(tmpdir(), "sbaway-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const HOME = join(root, "home"), OWN = join(HOME, "own-of-host"), WHEN = new Date("2026-01-02T03:04:05Z");
const put = (d, p, b = "text") => { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), b); };
let nth = 0;
const folder = (at = `work/f${++nth}`) => { const d = join(HOME, at); put(d, "a.txt", "one"); put(d, "sub/b.txt", "two two"); return d; };
const look = (d, o = {}) => awayLook(d, { never: [OWN], homes: [HOME], extras: async () => [], drive: () => false, ...o });
/** the reasons, each with its names */
const why = (l) => Object.fromEntries(l.map((x) => [x.why, x.paths]));
const stops = async (d, o) => why((await look(d, o)).stops);
const is = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, a);
mkdirSync(OWN, { recursive: true });

const disk = (kind, ...more) => [{ at: "/", kind }, ...more];
{ // ---- a plain folder
  const d = folder(); mkdirSync(join(d, "empty")); symlinkSync("a.txt", join(d, "near")); symlinkSync("../../elsewhere", join(d, "sub/far")); symlinkSync(join(d, "a.txt"), join(d, "full"));
  const l = await look(d);
  is([l.files, l.folders, l.links, l.bytes, l.stops, l.asks], [2, 2, 3, 10, [], []], "files, folders (an empty one too), links and bytes are counted, and nothing stops it");
  is(l.out, { n: 2, paths: ["full", "sub/far"] }, "links that lead out, or by the full path, are named");
  is(mayGo(l, l.id, []), "yes", "with a yes to this it may go");
  const c = new AbortController(); c.abort(); for (let i = 0; i < 300; i++) put(d, `many/${i}`);
  const slow = Date.now, t = { n: 0 }; Date.now = () => slow() + (t.n += 30); let seen = 0;
  try {
    await look(d, { seen: (n) => { seen = n; } }); ok(seen > 200, "it says how far it is", seen);
    is(await look(d, { signal: c.signal }).then(() => "went on", (e) => e.message), "stopped", "it can be stopped");
  } finally { Date.now = slow; }
}
{ // ---- the number is of exactly this
  const d = folder(), f = join(d, "sub/b.txt"); symlinkSync("a.txt", join(d, "near")); utimesSync(f, WHEN, WHEN);
  const id = async () => (await look(d)).id, first = await id();
  is(await id(), first, "looked at twice: the same number");
  writeFileSync(f, "two TWO"); utimesSync(f, WHEN, WHEN);
  const second = await id(); ok(second !== first, "a file written with its size and time as before: another number");
  chmodSync(f, 0o755); const third = await id(); ok(third !== second, "the right to execute: another number");
  rmSync(join(d, "near")); symlinkSync("b.txt", join(d, "near")); const fourth = await id(); ok(fourth !== third, "a link that leads elsewhere: another number");
  mkdirSync(join(d, "new")); const fifth = await id(); ok(fifth !== fourth, "a new empty folder: another number");
  is(mayGo(await look(d), first, []), "changed", "a yes to the first look is none to this");
  const { sum } = await look(d); renameSync(d, `${d}-aside`); const l = await look(`${d}-aside`);
  is([l.sum === sum, l.id === fifth], [true, false], "moved aside, all else as it was: the same sum, but a yes to the one place is none to the other");
  const e = `${d}-e`; mkdirSync(e); const one = await look(e); renameSync(e, `${e}-was`); mkdirSync(e); const two = await look(e);
  is([one.sum === two.sum, one.id === two.id], [true, false], "another folder in its place isn't what the yes was for");
}
{ // ---- what the copy can't hold
  const d = folder();
  spawnSync("mkfifo", [join(d, "sub/pipe")]); is(await stops(d), { special: ["sub/pipe"] }, "a pipe stops it"); rmSync(join(d, "sub/pipe"));
  if (process.getuid() !== 0) {
    chmodSync(join(d, "a.txt"), 0o200); is(await stops(d), { unreadable: ["a.txt"] }, "a file that can't be read"); chmodSync(join(d, "a.txt"), 0o644);
    chmodSync(join(d, "sub"), 0o300); is(await stops(d), { unreadable: ["sub"] }, "a folder that can't be read"); chmodSync(join(d, "sub"), 0o755);
    chmodSync(d, 0o555); is(await stops(d), { fixed: ["."] }, "a folder that can't be written"); chmodSync(d, 0o755);
  }
  chmodSync(join(d, "a.txt"), 0o4755); is(await stops(d), { rights: ["a.txt"] }, "special rights"); chmodSync(join(d, "a.txt"), 0o644);
  chmodSync(join(d, "sub"), 0o1755); is(await stops(d), { rights: ["sub"] }, "a sticky folder"); chmodSync(join(d, "sub"), 0o755);
  is(await stops(d, { mounts: () => disk("ext4", { at: join(d, "sub"), kind: "ext4" }, { at: "/elsewhere", kind: "nfs4" }) }), { disk: ["sub"] }, "a folder mounted in it, of the same disk too");
  for (const [kind, why] of [["nfs4", "network"], ["cifs", "network"], ["fuse.sshfs", "network"], ["9p", "kind"], ["fuse.other", "kind"], ["", "kind"]]) is(await stops(d, { platform: "linux", mounts: () => disk("ext4", { at: dirname(d), kind }) }), { [why]: ["."] }, `on a drive of the kind "${kind}"`);
  is(await stops(d, { platform: "linux", mounts: () => disk("nfs4", { at: dirname(d), kind: "nfs4" }, { at: dirname(d), kind: "xfs" }) }), {}, "one of the computer's own, though what it lies over is on a network");
  for (const [is_, why] of [[true, "network"], [null, "kind"]]) is(await stops(d, { platform: "darwin", mounts: () => [], drive: () => is_ }), { [why]: ["."] }, `on a Mac's drive of which it is said: ${is_}`);
  is(await stops(d, { platform: "darwin", mounts: () => [] }), {}, "…one of the Mac's own");
  is(await stops(d, { mounts: () => null }), { disk: ["."], kind: ["."] }, "…and where the disks can't be told, it stays");
  is(why((await look(d, { gid: 1 + process.getgid() })).asks), { group: [".", "a.txt", "sub", "sub/b.txt"] }, "another group than this user's: it asks");
  // (a Mac's disk takes no such name: then there's nothing to find)
  let odd = true; try { writeFileSync(Buffer.concat([Buffer.from(`${d}/n`), Buffer.from([0xff])]), ""); } catch { odd = false; }
  if (odd) { is(Object.keys(await stops(d)), ["name"], "a name that isn't UTF-8"); for (const n of readdirSync(d, { encoding: "buffer" })) if (n.includes(0xff)) rmSync(Buffer.concat([Buffer.from(`${d}/`), n])); }
  is(await stops(d, { uid: 1 + process.getuid() }), { owner: [".", "a.txt", "sub", "sub/b.txt"] }, "another user's");
  is(await stops(d, { max: 1 }), { many: ["sub"] }, "more files than a copy can have");
  is(await stops(d, { list: 200 }), { list: ["."] }, "a folder whose list is too long");
  is(await stops(d, { extras: async () => ["a.txt"] }), { extras: ["a.txt"] }, "an access list or a tag");
  is(await stops(d, { extras: async () => null }), { extras: ["."] }, "it can't be told whether there are any: that stops it too");
  is(await stops(d), {}, "all of it taken away again: nothing stops it");
  const l = await look(d, { max: 1 }); is(mayGo(l, l.id, ["hard"]), "stops", "no yes goes past what stops it");
}
if (process.platform === "linux") { // ---- access lists and attributes, as the system says
  const d = folder(), set = (p, name, hex) => spawnSync("python3", ["-c", "import os,sys; os.setxattr(sys.argv[1], sys.argv[2], bytes.fromhex(sys.argv[3]), follow_symlinks=False)", join(d, p), name, hex], { encoding: "utf8" });
  symlinkSync("a.txt", join(d, "near"));
  is(await extras(d), [], "an ordinary folder has none");
  let r = set("sub/b.txt", "user.note", "61");
  if (r.status) console.log(`(not tried: this disk takes no attributes: ${r.stderr.trim().split("\n").at(-1)})`);
  else is([await extras(d), await stops(d, { extras })], [["sub/b.txt"], { extras: ["sub/b.txt"] }], "an attribute of the person's is found, and stops it");
  // (rw for its owner, r for user 12345, a mask, nothing for others)
  r = set("sub", "system.posix_acl_access", "02000000" + "01000700ffffffff" + "0200040039300000" + "04000500ffffffff" + "10000500ffffffff" + "20000500ffffffff");
  if (r.status) console.log(`(not tried: this disk takes no access lists: ${r.stderr.trim().split("\n").at(-1)})`);
  else ok((await extras(d)).includes("sub"), "an access list is found", await extras(d));
  is(await extras(join(d, "nowhere")), null, "one that can't be asked about isn't called free of them");
}
{ // ---- a second name
  const d = folder(); linkSync(join(d, "a.txt"), join(d, "sub/same"));
  const l = await look(d);
  is([why(l.asks), l.stops], [{ hard: ["a.txt", "sub/same"] }, []], "a file with two names asks, and doesn't stop it");
  is([mayGo(l, l.id, []), mayGo(l, l.id, ["hard"])], ["asks", "yes"], "it goes only with a yes to that");
}
{ // ---- a repository in a folder above: what it has of this one, "git add -A" there would delete
  const up = join(HOME, "outer"), git = (...a) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b.invalid", "-c", "init.defaultBranch=main", ...a], { cwd: up, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
  const [d, near, deep, odd] = ["outer/f", "outer/f2", "outer/a/b/c", "outer/od\n\u00e9*"].map((p) => folder(p)); git("init", "-q");
  is([await stops(d), await stops(deep)], [{}, {}], "it has nothing of them: they may go");
  git("add", "f2/a.txt"); is([await stops(d), await stops(near)], [{}, { tracked: ["."] }], "one file in its index, not committed: that folder stays, and the one whose name its name begins with may go");
  git("add", "a"); git("commit", "-qm", "x"); is(await stops(deep), { tracked: ["."] }, "committed, and the repository some folders above: it stays"); git("rm", "-rq", "--cached", "a"); is(await stops(deep), {}, "…taken out of it, and the files kept: it may go");
  put(up, "od\n\u00e9-x/x"); git("add", "--", "od\n\u00e9-x"); is(await stops(odd), {}, "a name with signs that git could take for a pattern is only that name"); git("add", "--", ":(literal)od\n\u00e9*"); is(await stops(odd), { tracked: ["."] }, "…and is found by it");
  put(d, ".git/config"); rmSync(join(d, ".git"), { recursive: true }); execFileSync("git", ["init", "-q", d]); is(await stops(d), {}, "a repository of its own, that the one above doesn't know"); git("update-index", "--add", "--cacheinfo", `160000,${"a".repeat(40)},f`); is(await stops(d), { tracked: ["."] }, "…known there as a submodule: it stays");
  git("add", "f2/a.txt"); renameSync(near, join(up, "F2")); is(await stops(join(up, "F2")), {}, "its name in capitals is another folder"); { const M = { platform: "darwin", mounts: () => [] }; for (const set of [false, true]) { if (set) git("config", "core.ignorecase", "false"); is([await stops(join(up, "F2"), M), await stops(folder("outer/new2"), M), await stops(folder("outer/\u00e9t\u00e92"), M)], [{ tracked: ["."] }, {}, { tracked: ["."] }], `…on Linux; on a Mac it isn't, though the repository ${set ? "says that it is" : "doesn't say"}`); } } git("config", "core.ignorecase", "true"); is([await stops(join(up, "F2")), await stops(folder("outer/new"))], [{ tracked: ["."] }, {}], "…but not where capitals make no other name"); { const far = folder("outer/\u00e9t\u00e9"), on = await stops(far); git("config", "core.ignorecase", "false"); is([on, await stops(far)], [{ tracked: ["."] }, {}], "…and there git can't tell for signs beside A to Z: it stays"); } git("config", "core.ignorecase", "false"); renameSync(join(up, "F2"), near);
  const ran = join(root, "ran"); put(up, ".git/hooks/x"); writeFileSync(join(up, ".git/run"), `#!/bin/sh\ntouch ${ran}\n`, { mode: 0o755 }); git("config", "core.fsmonitor", join(up, ".git/run")); is([await stops(near), existsSync(ran)], [{ tracked: ["."] }, false], "no program that its settings name is run");
  writeFileSync(join(up, ".git/index"), "no index"); is(await stops(join(HOME, "outer/a/b/c")), { tracked: ["."] }, "git can't say: it stays"); const PATH = process.env.PATH; process.env.PATH = "/nowhere"; try { is([await stops(near), await stops(folder())], [{ tracked: ["."] }, {}], "no git here: so does one below a repository, and no other"); } finally { process.env.PATH = PATH; }
}
{ // ---- repositories
  const d = folder(); put(d, ".git/config"); put(d, "mod/.git", "gitdir: ../.git/modules/mod\n");
  is(await stops(d), {}, "a repository, with a part of it in the folder: nothing stops it");
  put(d, ".git/worktrees/w/gitdir", "/elsewhere/.git"); is(await stops(d), { tied: [".git"] }, "one with a second folder of its own elsewhere"); rmSync(join(d, ".git/worktrees"), { recursive: true });
  put(d, ".git/objects/info/alternates", "/elsewhere/objects\n"); is(await stops(d), { tied: [".git"] }, "one that takes objects from elsewhere"); rmSync(join(d, ".git/objects/info/alternates"));
  const bare = (at) => { for (const p of ["HEAD", "config", "objects/x", "refs/x"]) put(d, `${at}/${p}`); };
  bare("store.git"); bare(".git/modules/mod"); is(await stops(d), {}, "a bare repository, and a submodule's store: nothing stops them");
  put(d, "store.git/objects/info/alternates", "/elsewhere/objects\n"); put(d, ".git/modules/mod/worktrees/w/gitdir", "/elsewhere/.git"); is(await stops(d), { tied: [".git/modules/mod", "store.git"] }, "…but those that share with a folder elsewhere do"); rmSync(join(d, "store.git"), { recursive: true }); rmSync(join(d, ".git/modules"), { recursive: true });
  put(d, "part/commondir", "/elsewhere/.git\n"); is(await stops(d), { tied: ["part"] }, "a worktree's own store, whose repository is elsewhere"); rmSync(join(d, "part"), { recursive: true });
  put(d, "mod/.git", "gitdir: /elsewhere/.git/worktrees/w\n"); is(await stops(d), { tied: ["mod/.git"] }, "such a second folder itself");
}
{ // ---- which folders
  is((await stops(HOME)).place, ["."], "the home folder"); is((await stops(root)).place, ["."], "the folder it's in");
  is(await stops(folder("Documents")), { place: ["."] }, "Documents itself"); is(await stops(folder("Documents/thesis")), {}, "…a folder in it may go");
  is(await stops(folder(".ssh")), { place: ["."] }, "a home folder's settings"); is(await stops(folder("own-of-host/x")), { place: ["."] }, "Sagebrush's own");
  for (const p of ["Dropbox/x", "Dropbox (Work)/x", "OneDrive - School/x", "Nextcloud", "MEGAsync/x"]) is(await stops(folder(p)), { synced: ["."] }, `a folder that's kept the same elsewhere: ${p}`);
  is(await stops(folder("Synchrotron/x")), {}, "…not one whose name only begins like that");
  const far = folder("far/shared/in/it"); mkdirSync(join(HOME, "far/shared/.stfolder")); is(await stops(far), { synced: ["."] }, "one by its program's mark, in a folder above it"); is(await stops(folder("far/other")), {}, "…and not its neighbour");
  const has = folder(); put(has, "sub/deep/.sync_0123abcd.db"); is(await stops(has), { synced: ["sub/deep"] }, "one that has such a folder in it"); put(has, "node_modules/insync/index.js", "x"); is(await stops(has), { synced: ["sub/deep"] }, "…a package of such a name isn't one"); put(has, "node_modules/x/.stfolder", ""); is(await stops(has), { synced: ["node_modules/x", "sub/deep"] }, "…but a mark is one there too"); rmSync(join(has, "node_modules"), { recursive: true });
  put(HOME, ".config/onedrive/config", "sync_dir = '~/far'\n"); is(await stops(folder()), { unsaid: ["."] }, "a program's settings don't say which folder is its: that's said as it is, not that this is one"); rmSync(join(HOME, ".config"), { recursive: true });
  const real = folder(); symlinkSync(real, join(HOME, "work/by-link")); is(await stops(join(HOME, "work/by-link")), { link: ["."] }, "a link to a folder"); is(await stops(folder("work/Tool.app/Contents"), { platform: "darwin" }), { place: ["."] }, "a Mac's program");
}
{ // ---- what a tool makes again is saved too, and named
  const d = folder(); put(d, "web/node_modules/p/i.js", "12345"); put(d, "web/node_modules/p/node_modules/q/i.js", "123");
  const l = await look(d); is([l.files, l.again], [4, [{ path: "web/node_modules", files: 2, bytes: 8 }]], "counted with the rest, and named once with its size");
}
done();
