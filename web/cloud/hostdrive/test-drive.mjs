// A host's folder saved to the person's cloud (host/src/drive/), against the real store (web/cloud/store/serve.ts on a
// folder) and the page's own core: what is saved is read back and compared; only what changed is sent; a lost list, a
// folder that's gone or can't be read, and another writer leave the copy as it was; and what is left out is said. A save
// that's stopped is in test-drive-stops.mjs, and the host's part (when it saves, what it's told) in test-drive-host.mjs.
// With the sb-cloud program (SB_CLOUD_BIN), it opens the same volume: skipped, loudly, without it.
//   bun web/cloud/hostdrive/test-drive.mjs
//   SB_CLOUD_BIN=/path/to/sb-cloud bun web/cloud/hostdrive/test-drive.mjs
// ci: checks.1 order=60 runner=bun
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LARGE_FILES } from "../../../host/src/drive/core-module.ts";
import { mergeIndexes, poly1305, RepoKey } from "../../../host/src/drive/repo-key.ts";
import { Pace, sign } from "../../../host/src/drive/s3.ts";
import { openWith } from "../../../host/src/drive/save.ts";
import { settings } from "../../../host/src/drive/settings.ts";
import { fileEntry, folderEntry, leaveOut, skipRule, walk } from "../../../host/src/drive/walk.ts";
import { openCopy } from "../../workspace/copy-reader.ts";
import { startStore, workshop } from "./drive-kit.mjs";
import { check, spawnTracked, until } from "../../../host/test/kit.mjs";

const { ok, done } = check("drive");
const root = mkdtempSync(join(tmpdir(), "sbdrive-"));
const { store, core, put, old, RULES, PASS, volumeStore, saveIn, copyOf, same } = await workshop(root);

// ---- as a browser reads it: whether a file is the same in two versions
{
  const v = await store.volume(), D = join(root, "past-work"), state = join(root, "past-state"), t = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000), s = await volumeStore(v, "ro");
  const as = async (text, mode = 0o644) => { const p = put(D, "in/a.txt", text); chmodSync(p, mode); utimesSync(p, t, t); put(D, "b.txt", randomBytes(8)); await saveIn(v, D, { state }); return JSON.parse(new TextDecoder().decode((await s.get("HEAD")).body)); };
  const v1 = (await as("0123456789")).snapshot, v2 = (await as("0123456789")).snapshot, v3 = (await as("0123456789", 0o600)).snapshot, last = await as("9876543210", 0o600), v4 = last.snapshot;
  const r = await openCopy({ password: PASS, object: async (k) => (await s.get(k)).body, keys: () => s.names("repo/keys/") });
  await r.at(last);
  for (const x of [v4, v3, v2]) await r.past(x);
  const n = async (of) => (await r.list("in", of)).map((e) => `${e.size}:${e.mtime_ms}`).join();
  ok((await n(v4)) === (await n(v3)) && (await r.same("in/a.txt", v3, v4)) === false && (await r.same("in/a.txt", v2, v3)) === true && (await r.same("in/a.txt", v1, v2)) === true, "a file in two versions: the same by its bytes, whatever its size, time and permissions say", [await n(v4), await n(v3)]);
}

// ---- no room: what only goes or has another name is saved, and nothing leaves the copy that waits under another name
{
  const v = await store.volume(), D = join(root, "tidy-work"), state = join(root, "tidy-state");
  const full = (e) => e?.code === "QuotaExceeded" && e.whose === "account", now = async () => Object.keys((await copyOf(v)).files).sort().join(), none = () => ({ bytes: 0, whose: "account" });
  const mv = (a, b) => renameSync(join(D, a), join(D, b)), go = (mayAdd = none) => saveIn(v, D, { state, mayAdd }).then((r) => r.error ?? null);
  const set = async (l) => { rmSync(D, { recursive: true, force: true }); mkdirSync(D, { recursive: true }); for (const [f, n] of l) put(D, f, randomBytes(n)); const e = await go(null); if (e) throw e; };
  await set([["a/one.bin", 1000], ["a/two.bin", 1100], ["b.bin", 1200]]);
  mv("a", "c");
  ok((await go(() => ({ bytes: 10, whose: "account", needs: 5000 }))) === null && (await now()) === "b.bin,c/one.bin,c/two.bin", "a folder with another name needs no room", await now());
  put(D, "copy.bin", readFileSync(join(D, "b.bin"))); rmSync(join(D, "b.bin")); rmSync(join(D, "c/two.bin"));
  ok(full(await go()) && (await now()) === "b.bin,c/one.bin", "copied and the first one deleted: what waits as a copy of the same size keeps the first one there", await now());
  // (a folder's name taken by a file, and one of the folder's own files waits elsewhere)
  await set([["d/x.bin", 1300], ["z.bin", 1400], ["gone.bin", 1500]]);
  mv("d/x.bin", "y.bin"); writeFileSync(join(D, "y.bin"), "more", { flag: "a" }); rmSync(join(D, "d"), { recursive: true }); mv("z.bin", "d"); rmSync(join(D, "gone.bin"));
  ok(full(await go()) && (await now()) === "d/x.bin,z.bin", "a new name that's in the way of what waits: both stay as they were, and what's deleted goes", await now());
  // (the names of two files changed about, one of them written to)
  await set([["p.bin", 1600], ["q.bin", 1700]]);
  const q = readFileSync(join(D, "q.bin"));
  mv("q.bin", "r.bin"); mv("p.bin", "q.bin"); writeFileSync(join(D, "r.bin"), "more", { flag: "a" });
  ok(full(await go()) && q.equals((await copyOf(v)).files["q.bin"]) && (await now()) === "p.bin,q.bin", "written over by another file's new name, while its own waits: it stays", await now());
  ok((await go(null)) === null && (await now()) === "q.bin,r.bin", "with room all of it goes", await now());
}

// ---- the pieces
{
  // (RFC 8439, 2.5.2)
  const k = Buffer.from("85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b", "hex");
  ok(Buffer.from(poly1305(Buffer.from("Cryptographic Forum Research Group"), k.subarray(0, 16), k.subarray(16))).toString("hex") === "a8061dc1305136c6c22b8baf0c0127a9", "Poly1305: the RFC's example");
  // (A.3, 7 to 11: the carries at 2^130 - 5)
  const t = (r, s, m) => Buffer.from(poly1305(Buffer.from(m, "hex"), Buffer.from(r, "hex"), Buffer.from(s, "hex"))).toString("hex");
  const z = "00".repeat(16), two = "02" + "00".repeat(15), one = "01" + "00".repeat(15), ff = "ff".repeat(16);
  ok(t(two, z, ff) === "03" + "00".repeat(15) && t(two, ff, two) === "03" + "00".repeat(15) && t(one, z, ff + "f0" + "ff".repeat(15) + "11" + "00".repeat(15)) === "05" + "00".repeat(15) && t(one, z, ff + "fb" + "fe".repeat(15) + "01".repeat(16)) === z && t(two, z, "fd" + "ff".repeat(15)) === "fa" + "ff".repeat(15), "Poly1305: the RFC's carries");
  // (AWS's own example is for another service's headers: the store's verifier is the check, in every row below; here only
  //  that nothing secret is in what's sent)
  const h = sign({ accessKeyId: "AK", secretAccessKey: "THESECRET", sessionToken: "T", region: "auto" }, "GET", "https://x.example/s3/sb/vols/v/HEAD");
  ok(!JSON.stringify(h).includes("THESECRET") && h.host === undefined && /Signature=[0-9a-f]{64}$/.test(h.authorization), "a signed request: the secret isn't in it");
  const p = new Pace(100_000), t0 = Date.now();
  for (let i = 0; i < 5; i++) await p.take(10_000);
  ok(Date.now() - t0 >= 380, "the pace: 50 kB at 100 kB/s waits for the first four fifths", Date.now() - t0);
  ok(skipRule(" ./a/b/ ") === "a/b" && skipRule("*.iso") === "*.iso" && skipRule("../x") === null && skipRule("") === null && skipRule("a//b") === null && skipRule(7) === null && skipRule("/data/") === "/data" && skipRule("/a/b") === "a/b" && skipRule("//") === null && skipRule("/..") === null, "a rule of the person's: tidied, or refused");
}

// ---- what's left out
const F = join(root, "folder");
{
  put(F, "notes/a.md", "alpha\n"); put(F, "notes/b.md", "beta\n"); put(F, "run.sh", "#!/bin/sh\n"); chmodSync(join(F, "run.sh"), 0o755);
  put(F, "empty.txt", ""); put(F, "naïve ü/日本.txt", "unicode\n"); put(F, "quo\"te\\.txt", "odd name\n");
  put(F, "big.bin", Buffer.alloc(3 << 20, 7));
  put(F, "node_modules/x/index.js", "x"); put(F, "sub/__pycache__/m.pyc", "x"); put(F, "env/pyvenv.cfg", "x"); put(F, "env/lib/python3.12/site-packages/y.py", "x");
  put(F, "build/CACHEDIR.TAG", "Signature: 8a477f597d28d172789f06886806bc55\n"); put(F, "build/o.o", "x"); put(F, "kept/CACHEDIR.TAG", "not one"); put(F, "kept/k.txt", "k");
  put(F, ".git/HEAD", "ref: x"); put(F, ".gitignore", "dist\n"); put(F, ".DS_Store", "x"); put(F, "data/raw/r.csv", "1"); put(F, "data/clean.csv", "2"); put(F, "disk.iso", "3");
  put(F, "own/host-keys.json", "SECRET KEYS"); put(F, "notes/.sb-0123456789ab.tmp", "half");
  symlinkSync("/etc/passwd", join(F, "link")); symlinkSync(join(F, "own"), join(F, "alias"));
  writeFileSync(join(F, "huge.dat"), ""); truncateSync(join(F, "huge.dat"), (64 << 20) + 1); old(join(F, "huge.dat"));
}
const WANT = { "notes/a.md": "alpha\n", "notes/b.md": "beta\n", "run.sh": "#!/bin/sh\n", "empty.txt": "", "naïve ü/日本.txt": "unicode\n", "quo\"te\\.txt": "odd name\n", "big.bin": Buffer.alloc(3 << 20, 7), "kept/CACHEDIR.TAG": "not one", "kept/k.txt": "k", ".gitignore": "dist\n", "data/clean.csv": "2" };
const R = { rules: { skip: ["data/raw", "*.iso"], never: [join(F, "own")] } };
{
  const seen = [], w = await walk(F, { ...RULES, ...R.rules }, { file: (f) => seen.push(f.path) });
  ok(JSON.stringify(seen.sort()) === JSON.stringify(Object.keys(WANT).sort()), "the walk: caches, .git, the person's own list and the host's folder are left out", seen);
  ok(w.left.big === 1 && w.left.other === 2 && w.left.names.some((n) => n.path === "huge.dat" && n.why === "big") && w.left.names.some((n) => n.path === "link" && n.why === "other"), "and what's left out is said: a file over 64 MB, links", w.left);
  const out = Object.fromEntries((w.left.out ?? []).map((x) => [x.why, `${x.n}: ${[...x.paths].sort().join()}`]));
  ok(JSON.stringify(w.left.bigs) === JSON.stringify([{ path: "huge.dat", size: (64 << 20) + 1 }]) && out.git === "1: .git" && out.made === "4: build,env,node_modules,sub/__pycache__" && out.rule === "2: data/raw,disk.iso" && out.junk === "2: .DS_Store,notes/.sb-0123456789ab.tmp" && out.own === "1: own" && out.other === "2: alias,link" && Object.keys(out).length === 6, "nothing is left out without being named, a single file by the person's own list neither; and a file that's too large with its size", [w.left.bigs, out]);
  const large = join(root, "large"), sizes = Array.from({ length: 130 }, (_, i) => (64 << 20) + 1 + ((i * 37) % 130)); mkdirSync(large);
  for (const [i, n] of sizes.entries()) { writeFileSync(join(large, `f${i}`), ""); truncateSync(join(large, `f${i}`), n); }
  const lw = await walk(large, RULES);
  ok(lw.left.big === 130 && lw.left.bigs.length === 50 && lw.left.bigs.map((x) => x.size).join() === [...sizes].sort((a, b) => b - a).slice(0, 50).join(), "of many too large the largest are named, the largest first", lw.left.bigs.slice(0, 3));
  const by = async (...skip) => { const k = []; await walk(F, { ...RULES, skip }, { file: (f) => k.push(f.path) }); return ["data/raw/r.csv", "data/clean.csv", "notes/a.md", "disk.iso"].map((x) => (k.includes(x) ? 1 : 0)).join(""); };
  ok((await by("data/*/*.csv")) === "0111" && (await by("*/*.csv")) === "1011" && (await by("d*a/raw")) === "0111" && (await by("*/r*")) === "0111" && (await by("*.csv")) === "0011" && (await by("data*r.csv", "a*b")) === "1111", "a pattern of a path: a star in any of its names, and never more than one name", [await by("data/*/*.csv"), await by("*/*.csv")]);
  const g = []; await walk(F, { ...RULES, git: true }, { file: (f) => g.push(f.path) });
  ok(g.includes(".git/HEAD") && g.includes("data/raw/r.csv"), ".git is there when asked for");
  const h = []; await walk(F, { ...RULES, homes: [F] }, { file: (f) => h.push(f.path) });
  ok(!h.includes(".gitignore") && h.includes("notes/a.md"), "in the home folder itself, dot files are left out");
  const U = join(root, "users");
  for (const p of ["me/.ssh/id", "me/.claude/.credentials.json", "me/.sagebrush-host-private/c/mcp.json", "me/.profile", "me/work/.keep", "me/work/a.md", "you/b.md"]) put(U, p, "x");
  const u = [], uw = await walk(U, { ...RULES, homes: [join(U, "me")] }, { file: (f) => u.push(f.path) });
  ok(u.sort().join() === "me/work/.keep,me/work/a.md,you/b.md" && uw.left.folders === 3, "a folder above the home folder: the home folder's settings are left out all the same", [u, uw.left]);
  const at = (p, os) => settings(p, ["/Users/ann"], os);
  ok(at("/Users/ann/Library/Keychains/k", "darwin") && at("/Users/ann/library", "darwin") && at("/Users/ann/AppData/Roaming", "win32") && at("/Users/ann/.ssh", "linux") && !at("/Users/ann/Library", "linux") && !at("/Users/ann", "darwin") && !at("/Users/ann/work/.x", "darwin") && !at("/Users/anna/.ssh", "darwin"), "a home folder's settings, as each system has them");
  // (in a program of its own: waiting for the pipe would never end)
  const P = join(root, "piped"); put(P, "in/a.md", "a"); execFileSync("mkfifo", [join(P, "in", "CACHEDIR.TAG")]);
  const waits = spawnSync(process.execPath, ["-e", `const { walk } = await import(${JSON.stringify(new URL("../../../host/src/drive/walk.ts", import.meta.url).pathname)}); const w = await walk(${JSON.stringify(P)}, ${JSON.stringify(RULES)}); console.log(w.files, w.left.other)`], { encoding: "utf8", timeout: 15_000 });
  ok(waits.stdout?.trim() === "1 1", "a pipe with a cache mark's name: not waited for", [waits.stdout, waits.stderr?.slice(-300), waits.signal]);
  ok((await walk(F, RULES, { max: 3 })).stopped === "files", "too many files: said, not half a list");
  const top = []; await walk(F, { ...RULES, skip: ["/notes", "/raw"] }, { file: (f) => top.push(f.path) });
  ok(!top.some((p) => p.startsWith("notes/")) && top.includes("data/raw/r.csv"), "a rule with a slash before it: that one at the folder's top, and none of the name below it", top);
}
{
  // (a Python environment made in the midst of a person's own files: `python3 -m venv .`)
  const V = join(root, "envs"), py = (d, ...own) => { for (const p of ["pyvenv.cfg", ".gitignore", "bin/activate", "bin/Activate.ps1", "bin/pip3", "lib/python3.12/site-packages/pip/a.py", "include/python3.12/greenlet/g.h", ...own]) put(V, `${d}/${p}`, "x"); symlinkSync("/usr/bin/python3", join(V, d, "bin/python")); symlinkSync("lib", join(V, d, "lib64")); };
  const seen = async (d) => { const k = []; const w = await walk(V, RULES, { file: (f) => k.push(f.path) }); return { of: k.filter((p) => p.startsWith(`${d}/`)).map((p) => p.slice(d.length + 1)), made: (w.left.out.find((x) => x.why === "made")?.paths ?? []).filter((p) => p === d || p.startsWith(`${d}/`)) }; };
  py("project", "work.ipynb", "data/deep/r.csv");
  const a = await seen("project");
  ok(["work.ipynb", "data/deep/r.csv"].every((p) => a.of.includes(p)) && a.of.includes("bin/pip3") && !a.of.some((p) => p.includes("site-packages")) && a.made.join() === "project/lib/python3.12/site-packages", "an environment made in a project: the person's files are saved, and its bin; its packages aren't, by name", a);
  put(V, "win/pyvenv.cfg", "x"); put(V, "win/Lib/site-packages/a.py", "x"); put(V, "win/Scripts/python.exe", "x"); put(V, "win/mine.py", "x");
  const w = await seen("win");
  ok(w.of.includes("mine.py") && w.made.join() === "win/Lib/site-packages", "as Windows makes it too", w);
  // (an ordinary one: whole, whatever it's called, with what packages put in it)
  py("plain", "share/jupyter/kernels/python3/kernel.json", "share/man/man1/x.1", "etc/jupyter/j.json", "CACHEDIR.TAG", ".lock", "bin/__pycache__/x.pyc");
  put(V, "plain/bin/black", `#!${V}/plain/bin/python\nimport sys\n`); put(V, "plain/bin/long", `#!/bin/sh\n'''exec' "/a long/path/bin/python3.12" "$0" "$@"\n' '''\n`); put(V, "plain/bin/ruff", Buffer.from([127, 69, 76, 70, 2, 1, 1, 0, 0]));
  const b = await seen("plain");
  ok(!b.of.length && b.made.join() === "plain", "one with nothing of the person's in it is left out whole", b);
  // (the person's own folders with an environment's names)
  for (const [i, own] of ["lib/mine.py", "lib/tool/m.py", "bin/run.sh", "bin/go", "bin/tools/t.py", "share/data.csv", "include/mine.h", "lib/python3.12/mine.py", "src/pkg/m.py"].entries()) {
    py(`own${i}`); put(V, `own${i}/${own}`, own === "bin/go" ? "#!/usr/bin/python3\nprint(1)\n" : "echo mine\n");
    const c = await seen(`own${i}`);
    ok(c.of.includes(own) && !c.of.some((p) => p.includes("site-packages")), `the person's own ${own} beside an environment is saved`, c);
  }
  // (marked as a cache by the program that made it, around the person's files)
  py("tagged", "notes.md"); put(V, "tagged/CACHEDIR.TAG", "Signature: 8a477f597d28d172789f06886806bc55\n");
  ok((await seen("tagged")).of.includes("notes.md"), "also when its program marks the folder as a cache");
  for (const p of [".cargo/config.toml", ".cargo/credentials.toml", ".cargo/registry/r.crate", ".cargo/bin/tool", "src/main.rs"]) put(V, `rust/${p}`, "x");
  const r = await seen("rust");
  ok(r.of.sort().join() === ".cargo/bin/tool,.cargo/config.toml,src/main.rs", "a project's own settings for cargo are saved, its downloads and sign-in aren't", r);
  // (saved before the environment was made, and after)
  const v = await store.volume(), D = join(V, "later"), state = join(root, "later-state"); put(D, "p/work.ipynb", "mine"); put(D, "p/data/r.csv", "1"); put(D, "top.md", "t"); await saveIn(v, D, { state });
  py("later/p"); const after = await saveIn(v, D, { state });
  const kept = Object.keys((await copyOf(v)).files ?? {});
  ok(kept.includes("p/work.ipynb") && kept.includes("p/data/r.csv") && !kept.some((p) => p.includes("site-packages")) && !after.error, "a save after it: nothing of the person's leaves the copy", [kept, String(after.error)]);
}
{
  // (which folders to leave out when there are more files than can be saved)
  const say = (o, max) => leaveOut(new Map(Object.entries(o)), max).map((x) => `${x.rule}:${x.files}`).join();
  ok(say({ "": 5, src: 90, "data/frames": 400, "data/more": 30 }, 300) === "data/frames:400", "too many files: the smallest folder that's enough", say({ "": 5, src: 90, "data/frames": 400, "data/more": 30 }, 300));
  ok(say({ src: 90, a: 500, "b/x": 200, "b/y": 200 }, 300) === "/a:500,b/x:200" && say({ src: 90, a: 100 }, 300) === "", "or a few, the largest first; none when it fits", say({ src: 90, a: 500, "b/x": 200, "b/y": 200 }, 300));
  ok(say({ src: 10, "data/frames": 400, ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`data/s${i}`, 50])) }, 260) === "data/frames:400,data/s1:50", "a few folders in one, and not all of that", say({ src: 10, "data/frames": 400, ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`data/s${i}`, 50])) }, 260));
  ok(say(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`d${i}`, 100])), 300) === "" && say({ "": 1000, a: 5 }, 300) === "" && say({ "a*": 1000, "b/ c": 10 }, 300) === "", "spread over many, right at the top, or a name that no rule can say: nothing is proposed");
  const six = (d) => Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`${d}/${i}`, 40_000]));
  ok(say({ "": 250_000, ...six("a"), ...six("b") }) === "/b:240000,/a:240000", "two folders whose files are all in folders of theirs", say({ "": 250_000, ...six("a"), ...six("b") }));
  ok(say({ "": 299_990, a: 9, b: 6, c: 5 }) === "/b:6,/c:5", "as few files as it takes", say({ "": 299_990, a: 9, b: 6, c: 5 }));
  ok(leaveOut(new Map([["", 10], ["a", 5], ["b", 5]]), 10, 1).length === 0 && leaveOut(new Map([["", 10], ["a", 5], ["b", 5]]), 10, 2).length === 2 && leaveOut(new Map([["a", 5]]), 1, 0).length === 0, "no more of them than there's room for");
  const spaced = leaveOut(new Map([["", 299_990], [" foo/data", 100], [" foo/more", 5], ["foo/data", 1]])), E = join(root, "spaced"), left = [];
  put(E, " foo/data/x", "1"); put(E, "foo/data/y", "1"); put(E, "end /z", "1");
  await walk(E, { ...RULES, skip: spaced.map((x) => skipRule(x.rule)) }, { file: (f) => left.push(f.path) });
  ok(spaced.length === 1 && spaced[0].files === 100 && skipRule(spaced[0].rule) === spaced[0].rule && left.sort().join() === "end /z,foo/data/y", "a folder with a space at the start of its name: that very one is left out, not its neighbour", [spaced, left]);
}

// ---- a folder with more in it than its list can have
{
  // (what's counted for a list is never less than it is, and hardly more)
  const v = await store.volume(), D = join(root, "lists"), names = ["a", "b".repeat(200), "naïve 日本.txt", "quo\"te\\.txt", "tab\t\n\u0001\u007f.txt", "it's <&> .md"];
  names.forEach((n, i) => put(D, `in/${n}`, Buffer.alloc(i === 1 ? (2 << 20) + 5 : i, 1), 100.123)); put(D, "in/dir \"x\"/f", "1"); put(D, "in/日/f", "1");
  await saveIn(v, D);
  const s = await volumeStore(v, "ro"), head = JSON.parse(new TextDecoder().decode((await s.get("HEAD")).body)), [k] = await s.names("repo/keys/"), key = RepoKey.open((await s.get(`repo/keys/${k}`)).body, PASS);
  const sizes = JSON.parse(key.unseal((await s.get(`repo/index/${head.index[0]}`)).body).toString()).packs.flatMap((p) => p.blobs).filter((b) => b.type === "tree").map((b) => b.length - 32);
  const want = names.reduce((n, x) => n + fileEntry(x, statSync(join(D, "in", x)).size), 0) + folderEntry('dir "x"') + folderEntry("日"), is = Math.max(...sizes);
  ok(is <= want + 12 && want - is < 20 * (names.length + 2), "how long a folder's list is: counted before it's made", [is, want]);
}
{
  // (which are left out, and named: the saves of such folders are in test-drive-full.mjs)
  const D = join(root, "crowd"), at = async (dir, list, o = {}) => { const files = []; return { ...(await walk(join(D, dir), RULES, { list, file: (f) => files.push(f.path), ...o })), got: files.sort().join() }; };
  put(D, "one/a", "1"); put(D, "one/b", "1"); truncateSync(put(D, "one/z", ""), (64 << 20) + 1);
  const one = await at("one", 400);
  ok(one.got === "a,b" && one.left.big === 1 && one.left.full === 0, "a file that's too big itself takes no room in its folder's list", [one.got, one.left]);
  put(D, "links/x", "1"); for (let i = 0; i < 20; i++) symlinkSync("x", join(D, `links/l${String(i).padStart(2, "0")}`)); for (let i = 0; i < 10; i++) put(D, `links/big/f${i}`, "1");
  const links = await at("links", 1000);
  ok(links.got === "x" && links.left.other === 20 && links.left.fullFiles === 10 && links.left.names.length === 20 && links.left.names[0].path === "big" && links.left.names[0].why === "full", "the folder with too many files is named first, however much else is left out", links.left);
  for (const n of ["a", "b", "s1/x", "s2/x"]) put(D, `mixed/${n}`, "1");
  const mixed = await at("mixed", 400), only = await at("mixed", 200), folders = await at("mixed", 1000);
  ok(mixed.got === "s1/x,s2/x" && mixed.full?.get("") === 2 && mixed.left.names[0].path === "." && only.stopped === "files" && only.wide?.join() === "" && only.got === "" && folders.got === "a,b,s1/x,s2/x", "a folder's files and the folders in it are one list: the folders first; where these alone are too many, that's said", [mixed.got, mixed.left, only.stopped, only.wide, folders.got]);
  const [x, y] = [await at("mixed", 1000, { max: 3 }), await at("mixed", 1000, { max: 3, own: () => {} })];
  ok(x.stopped === "files" && y.stopped === "files" && y.files === 4 && y.counted && x.got === "", "more than can be saved: none is given, and all are counted where that's asked for", [x.stopped, y.stopped, y.files, y.counted]);
}

// ---- saved, and read back
// (the one over 64 MB was for the walk. A core with parts stores it once a minute has gone by without a change: test-drive-large.mjs)
rmSync(join(F, "huge.dat"));
const v = await store.volume();
let state;
{
  const r = await saveIn(v, F, R);
  state = r.state;
  const c = await copyOf(v);
  ok(!r.error && same(c.files, WANT), "a first save: every file, its bytes", [r.error?.message, Object.keys(c.files)]);
  ok((await c.repo.parts.missing([]).then(() => true, () => false)) === LARGE_FILES, "whether files over 64 MB are stored: what the person is told is what this core does", LARGE_FILES);
  ok(c.nodes["run.sh"].mode === 0o755 && c.nodes["notes/a.md"].mtime_ms === Math.floor(statSync(join(F, "notes/a.md")).mtimeMs), "its mode and its time");
  ok(r.files === Object.keys(WANT).length && r.bytes === Object.values(WANT).reduce((n, b) => n + Buffer.byteLength(b), 0) && c.head.generation === 1 && c.head.host === "hostA", "the count, and HEAD", [r.files, r.bytes, c.head]);
  const all = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(d, e.name)) : [readFileSync(join(d, e.name))]));
  const raw = Buffer.concat(all(join(root, "store")));
  ok(!["alpha", "notes", "SECRET KEYS", "日本", PASS, "folder"].some((w) => raw.includes(Buffer.from(w))), "the store has no name, no text and no key of it");
  const list = Buffer.concat(all(state));
  ok(!list.includes(Buffer.from(PASS)) && !list.includes(Buffer.from("alpha")), "nor has what the host keeps for it the password, or any text");
}
{
  const r = await saveIn(v, F, { ...R, state });
  ok(!r.error && r.steps === 0 && r.sent === 0 && r.generation === 1, "nothing changed: nothing sent, HEAD as it was", [r.steps, r.sent, r.error?.message]);
  put(F, "notes/a.md", "alpha 2\n", 30); rmSync(join(F, "notes/b.md")); put(F, "new/deep/c.txt", "new\n", 30);
  // (a file where a folder was, and a folder where a file was)
  rmSync(join(F, "kept"), { recursive: true }); put(F, "kept", "now a file\n", 30); rmSync(join(F, "empty.txt")); put(F, "empty.txt/x", "now a folder\n", 30);
  const want = { ...WANT, "notes/a.md": "alpha 2\n", "new/deep/c.txt": "new\n", kept: "now a file\n", "empty.txt/x": "now a folder\n" };
  for (const p of ["notes/b.md", "kept/CACHEDIR.TAG", "kept/k.txt", "empty.txt"]) delete want[p];
  const n = await saveIn(v, F, { ...R, state }), c = await copyOf(v);
  ok(!n.error && same(c.files, want), "changed, new and removed files, a folder become a file and the other way", [n.error?.message, Object.keys(c.files)]);
  ok(n.sent < 20_000, "and only those were sent, not the 3 MB beside them", n.sent);
  Object.keys(WANT).forEach((k) => delete WANT[k]); Object.assign(WANT, want);
}
{
  // (the same size and modification time, put back after a change: the change time tells)
  const p = join(F, "notes/a.md"), t = statSync(p).mtime;
  writeFileSync(p, "ALPHA 2\n"); utimesSync(p, t, t);
  await Bun.sleep(2100);
  const n = await saveIn(v, F, { ...R, state });
  WANT["notes/a.md"] = "ALPHA 2\n";
  ok(!n.error && same((await copyOf(v)).files, WANT) && n.again === false, "a change that keeps the size and the time is seen", n.error?.message);
  // (written just now: saved, but looked at again)
  // (changed a second before the save reads it, however long a busy machine took to get there: when it first says how much
  //  there is to read, the file is touched and the save held for that second, well inside the two that it takes for lately.
  //  Only then: what the save keeps of the file is as it stays)
  const written = (p) => { let first = true; writeFileSync(p, "one"); return () => { if (first) { chmodSync(p, statSync(p).mode & 0o777); Bun.sleepSync(1000); } first = false; }; };
  const a = await saveIn(v, F, { ...R, state, progress: written(join(F, "now.txt")) });
  ok(a.again === true, "a file written this moment: saved, and looked at again");
  await Bun.sleep(2100);
  const b = await saveIn(v, F, { ...R, state });
  ok(b.again === false && b.generation === a.generation && b.steps === 0, "and once it's settled, HEAD stays: the same bytes are no new version", [a.generation, b.generation]);
  WANT["now.txt"] = "one";
  // (…also when it looks the same as then, a second write within the clock's tick: read again, not taken for saved)
  await saveIn(v, F, { ...R, state, progress: written(join(F, "tick.txt")) });
  let read = 0;
  await saveIn(v, F, { ...R, state, progress: (p) => { read = p.ofFiles; } });
  ok(read === 1, "a file saved in the moment it was written is read again, though nothing of it looks changed", read);
  WANT["tick.txt"] = "one";
}

// ---- a folder of very many files: each step writes its list again, and what's kept here of them stays bounded
{
  const M = join(root, "very-many"), v5 = await store.volume(), st = join(root, "s5"), most = 100_000;
  for (let i = 0; i < 600; i++) put(M, randomBytes(60).toString("hex"), "x");
  const kept = [], cached = () => { try { return readdirSync(join(st, "cache")).reduce((n, x) => n + statSync(join(st, "cache", x)).size, 0); } catch { return 0; } };
  const r = await saveIn(v5, M, { state: st, step: { files: 30, cache: most }, progress: () => kept.push(cached()) });
  ok(!r.error && r.steps === 20 && Math.max(...kept) < most + 2 * (r.sent / r.steps) + 150_000 && r.sent > 5 * most && cached() <= most, "many steps in one folder: what's kept here is trimmed after each", [r.error?.message, r.steps, r.sent, kept]);
}

// ---- folders with nothing in them
{
  const E = join(root, "bare"), v6 = await store.volume(), st = join(root, "s6"), dir = (p) => mkdirSync(join(E, p), { recursive: true });
  const seen = async () => { const c = await copyOf(v6), all = [], dirs = [""]; while (dirs.length) { const d = dirs.pop(), l = await c.repo.list(c.snap, d, c.fetch); if (d && !l.length) all.push(d); for (const n of l) if (n.type === "dir") dirs.push(d ? `${d}/${n.name}` : n.name); } return `${all.sort()} ${c.head.empty}`; };
  const go = async (o = {}) => { const r = await saveIn(v6, E, { state: st, ...o }); return r.error ? r.error.code ?? r.error.message : `${r.steps} ${r.left.empty ?? "-"}`; };
  put(E, "a.txt", "a\n"); put(E, "sub/b.txt", "b\n"); dir("none"); dir("deep/er/still"); dir("sub/none"); put(E, "junk/.DS_Store", "x"); symlinkSync("/", (dir("linked"), join(E, "linked/l")));
  ok((await go()) === "1 -" && (await seen()) === "deep/er/still,none,sub/none 1", "a folder with nothing in it is saved, and one with only what's never saved in it isn't taken for one", await seen());
  ok((await go()) === "0 -", "…and not again when nothing changed");
  // (one gone, one with a file in it, one that's a file now, one that lost its last file, a new one)
  rmSync(join(E, "none"), { recursive: true }); put(E, "deep/er/still/c.txt", "c\n"); rmSync(join(E, "sub/none"), { recursive: true }); put(E, "sub/none", "a file\n"); rmSync(join(E, "a.txt")); dir("a.txt"); dir("new");
  ok((await go()) === "1 -" && (await seen()) === "a.txt,new 1" && Object.keys((await copyOf(v6)).files).sort().join() === "deep/er/still/c.txt,sub/b.txt,sub/none", "gone, filled, become a file, a file become one, new: the copy is as the folder", await seen());
  // (an older program saves: it keeps the folders in the copy, and drops the mark)
  const unmarked = async () => { const s = await volumeStore(v6), h = await s.get("HEAD"), x = JSON.parse(new TextDecoder().decode(h.body)); delete x.empty; await s.swap("HEAD", new TextEncoder().encode(JSON.stringify(x)), h.etag); };
  await unmarked(); rmSync(join(E, "new"), { recursive: true });
  ok((await go()) === "1 -" && (await seen()) === "a.txt 1", "the mark gone: which there are is read from the copy again", await seen());
  await unmarked();
  ok((await go()) === "0 -" && (await seen()) === "a.txt 1", "…and set again when there's nothing else to save");
  rmSync(st, { recursive: true }); rmSync(join(E, "a.txt"), { recursive: true }); dir("other");
  ok(!(await go()).includes("rror") && (await seen()) === "other 1", "the list of what's saved lost: the same", await seen());
  // (…and made anew by an older program, that stopped before it saved: it knows of none, and HEAD says that they're in it)
  { const l = new (await import("bun:sqlite")).Database(join(st, "saved.sqlite")); l.exec("DROP TABLE empties"); l.close(); } rmSync(join(E, "other"), { recursive: true });
  ok(!(await go()).includes("rror") && (await seen()) === " 1", "a list from an older program: which there are is read from the copy", await seen());
  // (in several steps, a file going where a folder comes)
  for (let i = 0; i < 25; i++) dir(`many/${i}`);
  ok(/^\d+ -$/.test(await go({ step: { files: 2 } })) && (await seen()).split(",").length === 25, "many of them, in small steps", await seen());
  // (no room for them all: the files are saved, and it's said)
  put(E, "late.txt", "late\n");
  const tight = await go({ step: { max: 6 } });
  ok(tight.endsWith(" 25") && (await seen()) === " 0" && !!(await copyOf(v6)).files["late.txt"], "no room for them: every file is saved, none of them is, and how many is said", [tight, await seen()]);
  ok((await go()).endsWith(" -") && (await seen()).endsWith(" 1") && (await seen()).split(",").length === 25, "room again: they're saved");
  // (nothing is left but folders like that: a disk that isn't mounted can look so)
  const was = (await copyOf(v6)).head.generation; for (const p of ["deep", "sub", "late.txt", "junk", "linked"]) rmSync(join(E, p), { recursive: true });
  ok((await go()) === "empty" && (await copyOf(v6)).head.generation === was, "all files gone and only such folders left: it stops as for an empty folder");
}

// ---- what goes wrong
{
  const before = (await copyOf(v)).head;
  const moved = join(root, "elsewhere");
  renameSync(F, moved);
  ok((await saveIn(v, F, { ...R, state })).error?.code === "gone", "the folder is gone: not saved, and said");
  mkdirSync(F);
  ok((await saveIn(v, F, { ...R, state })).error?.code === "empty" && (await copyOf(v)).head.generation === before.generation, "an empty folder in its place (a disk that isn't mounted): nothing is taken as deleted");
  const v2 = await store.volume(), s2 = join(root, "s2");
  await saveIn(v2, moved, { ...R, state: s2 });
  const e = await saveIn(v2, F, { ...R, state: s2, emptied: true });
  ok(!e.error && Object.keys((await copyOf(v2)).files).length === 0, "unless the person says it's meant", e.error?.message);
  rmSync(F, { recursive: true }); renameSync(moved, F);
  if (process.getuid?.() !== 0) {
    chmodSync(join(F, "notes"), 0o000); chmodSync(join(F, "run.sh"), 0o000);
    const r = await saveIn(v, F, { ...R, state }), c = await copyOf(v);
    chmodSync(join(F, "notes"), 0o755); chmodSync(join(F, "run.sh"), 0o755);
    ok(!r.error && r.left.unreadable === 2 && c.files["notes/a.md"] && c.files["run.sh"], "a folder and a file that can't be read now: said, and their saved versions stay", [r.error?.message, r.left]);
    put(F, "notes/c.md", "gamma\n"); await saveIn(v, F, { ...R, state });
    // (a folder that may be listed, but not entered: its files' names are seen, and nothing else of them)
    chmodSync(join(F, "notes"), 0o444);
    const n = await saveIn(v, F, { ...R, state }), nc = await copyOf(v);
    chmodSync(join(F, "notes"), 0o755);
    ok(!n.error && n.left.unreadable === 2 && nc.files["notes/a.md"] && nc.files["notes/c.md"], "a folder that can be listed but not entered: its files are counted, and stay", [n.error?.message, n.left]);
    // (…while a folder beside them became a file, and a file a folder)
    const B = join(root, "beside"), bv = await store.volume(), bs = join(root, "bs");
    put(B, "in/was/x.txt", "x"); put(B, "in/file", "f"); put(B, "in/shut/s.txt", "s"); await saveIn(bv, B, { state: bs });
    rmSync(join(B, "in/was"), { recursive: true }); rmSync(join(B, "in/file")); put(B, "in/was", "a file"); put(B, "in/file/y.txt", "y"); chmodSync(join(B, "in/shut"), 0o444);
    const bn = await saveIn(bv, B, { state: bs }), bc = await copyOf(bv);
    chmodSync(join(B, "in/shut"), 0o755);
    ok(!bn.error && same(bc.files, { "in/was": "a file", "in/file/y.txt": "y", "in/shut/s.txt": "s" }), "…and what changed beside it is saved", [bn.error?.message, Object.keys(bc.files)]);
    const T = join(root, "top"), tv = await store.volume(), ts = join(root, "ts");
    put(T, "a.txt", "a"); put(T, "b.txt", "b"); await saveIn(tv, T, { state: ts });
    chmodSync(T, 0o444);
    const t = await saveIn(tv, T, { state: ts }), tc = await copyOf(tv);
    chmodSync(T, 0o755);
    ok(!t.error && t.left.unreadable === 2 && Object.keys(tc.files).length === 2, "…the saved folder itself too", [t.error?.message, t.left]);
    rmSync(join(F, "notes/c.md"));
    await saveIn(v, F, { ...R, state });
  }
  // (a folder's name that has come to lead among a home folder's settings)
  const hm = join(root, "hm"); put(hm, ".ssh/id", "KEY"); symlinkSync(join(hm, ".ssh"), join(root, "leads"));
  ok((await saveIn(await store.volume(), join(root, "leads"), { rules: { homes: [hm] } })).error?.code === "gone", "a folder that leads into a home folder's settings by now: not saved");
  // (a folder that becomes a link to the home folder once the files were looked for)
  const M = join(root, "machine"), me = join(M, "me"), mv = await store.volume(), ms = await volumeStore(mv, "rw"), first = ms.get.bind(ms);
  put(me, ".netrc", "KEY"); put(M, "x/.netrc", "mine"); put(M, "y.txt", "y");
  let swapped = false;
  ms.get = (k) => { if (k === "HEAD" && !swapped) { swapped = true; rmSync(join(M, "x"), { recursive: true }); symlinkSync(me, join(M, "x")); } return first(k); };
  const mr = await saveIn(mv, M, { store: ms, rules: { homes: [me] } }), mc = (await copyOf(mv)).files;
  ok(swapped && !mr.error && Object.keys(mc).join() === "y.txt", "a folder that became a link to the home folder meanwhile: nothing of its settings is read through it", [mr.error?.message, Object.keys(mc)]);
  // (it's the folder's only file: that isn't an empty folder)
  const only = join(root, "only"), ov = await store.volume(), os = join(root, "os");
  put(only, "log", "small"); await saveIn(ov, only, { state: os }); truncateSync(join(only, "log"), (64 << 20) + 1); old(join(only, "log"));
  const lone = await saveIn(ov, only, { state: os });
  ok(!lone.error && lone.left.big === 1 && (await copyOf(ov)).files.log?.toString() === "small", "the only file is too big now: said, not taken for an empty folder, and its saved version stays", lone.error?.message);
  // (a saved file that grew too big keeps the version that was saved)
  put(F, "grows.log", "small"); await saveIn(v, F, { ...R, state }); truncateSync(join(F, "grows.log"), (64 << 20) + 5); old(join(F, "grows.log"));
  const g = await saveIn(v, F, { ...R, state });
  ok(g.left.names.some((n) => n.path === "grows.log") && (await copyOf(v)).files["grows.log"]?.toString() === "small", "a file that's too big now: said, its saved version stays", g.left);
  rmSync(join(F, "grows.log"));
  ok((await saveIn(v, F, { ...R, state, host: "hostB" })).error?.code === "other-host", "another host never saves over this one's");
  ok((await saveIn(v, F, { ...R, state, password: "q".repeat(43) })).error?.code === "password", "nor with another password");
}
{
  const v = await store.volume(), C = join(root, "costly"), state = join(root, "costly-state");
  put(C, "one.txt", "one\n"); await saveIn(v, C, { state });
  // (a key file whose numbers are over what the core gives any: 2 GiB. The volume's keys are looked through in the order of their names)
  const st = await volumeStore(v), [ours] = await st.names("repo/keys/"), sum = (b) => createHash("sha256").update(b).digest("hex");
  const costly = (first) => { for (;;) { const b = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(mine)), N: 2 ** 21, salt: randomBytes(64).toString("base64") })); if (!first || sum(b) < ours) return b; } };
  const mine = (await st.get(`repo/keys/${ours}`)).body, big = costly(true);
  await st.create(`repo/keys/${sum(big)}`, big);
  put(C, "after a costly key.txt", "saved\n");
  const past = await saveIn(v, C, { state });
  ok((await st.names("repo/keys/"))[0] === sum(big) && !past.error && past.sent > 0, "a key file that asks for too much, before the one that opens: gone past", past.error);
  const tried = async (names) => openWith({ names: async () => names, get: (k) => st.get(k) }, core, (await st.get("repo/config")).body, "q".repeat(43)).catch((e) => `${e.code}: ${e.message}`);
  const said = [await tried([sum(big)]), await tried([sum(big), ours])];
  ok(said.every((x) => /^costly: /.test(x) && /memory or work/.test(x) && !/another password|damaged|can't be read/.test(x)), "none opens, and one of them asked for too much: that's what is said", said);
  // (the sum that's signed is the one taken as the bytes were made)
  const body = randomBytes(5000), other = Buffer.from(body); other[77] ^= 1;
  const no = await st.create(`repo/data/${sum(body).slice(0, 2)}/${sum(body)}`, other, sum(body)).catch((e) => e), at = `repo/data/${sum(body).slice(0, 2)}/${sum(body)}`;
  ok(no?.status === 400 && (await st.get(at)) === null, "bytes that aren't those of the sum they go with: the store refuses them, and has nothing", no);
  ok((await st.create(at, body, sum(body))) === true && Buffer.compare((await st.get(at)).body, body) === 0 && (await st.create(at, body, sum(body))) === false, "…and takes the right ones, once");
}
{
  // (the host's list lost, or older than HEAD: made again from HEAD, and nothing sent twice)
  await saveIn(v, F, { ...R, state });
  const r = await saveIn(v, F, R);
  ok(!r.error && r.steps === 0 && r.sent === 0 && same((await copyOf(v)).files, WANT), "the host's list lost: made again from HEAD, no file sent again", [r.error?.message, r.sent]);

  // (what HEAD says of a file can't tell a change that kept its size and time: each is read again, once)
  const t = statSync(join(F, "notes/a.md")).mtime, was = readFileSync(join(F, "notes/a.md"), "utf8"), now = was.toLowerCase();
  writeFileSync(join(F, "notes/a.md"), now); utimesSync(join(F, "notes/a.md"), t, t);
  WANT["notes/a.md"] = now;
  const fresh = await saveIn(v, F, R);
  ok(now !== was && !fresh.error && same((await copyOf(v)).files, WANT), "…and a change made meanwhile that kept the size and the time is found", fresh.error?.message);
  await saveIn(v, F, { ...R, state });
  // (a file changed less than 2 s before it's read is read once more at the next save: a.md isn't one of those any more)
  await until(() => Date.now() - statSync(join(F, "notes/a.md")).ctimeMs > 2100);
  writeFileSync(join(state, "saved.sqlite"), "not a database");
  const d = await saveIn(v, F, { ...R, state });
  ok(!d.error && d.sent === 0, "a damaged one too", d.error?.message);
  // (the save before, stopped, still has it for a moment: in a process of its own, as locks are)
  const held = join(root, "held");
  spawnTracked(process.execPath, ["-e", `const { Database } = require("bun:sqlite"); const db = new Database(${JSON.stringify(join(state, "saved.sqlite"))}); db.exec("PRAGMA locking_mode=EXCLUSIVE; BEGIN IMMEDIATE; UPDATE files SET size = size; COMMIT"); require("fs").writeFileSync(${JSON.stringify(held)}, ""); setTimeout(() => process.exit(0), 1000)`]);
  await until(() => existsSync(held), 15_000);
  let again = 0;
  const b = await saveIn(v, F, { ...R, state, progress: (p) => { again = p.ofFiles; } });
  ok(!b.error && again === 0, "one that's in use for a moment is waited for, not made again with every file read again", [b.error?.message, again]);
  for (const n of readdirSync(join(state, "cache"))) writeFileSync(join(state, "cache", n), "damaged");
  put(F, "notes/after.md", "after\n");
  const c = await saveIn(v, F, { ...R, state });
  WANT["notes/after.md"] = "after\n";
  ok(!c.error && same((await copyOf(v)).files, WANT), "and a damaged cache", c.error?.message);
  // (this host's other process saved between this save's look at HEAD and its own move of it)
  const real = await volumeStore(v);
  let once = true;
  const late = { get: async (p) => { const r = await real.get(p); if (p === "HEAD" && once) { once = false; put(F, "notes/first.md", "first\n"); await saveIn(v, F, R); put(F, "notes/second.md", "second\n"); } return r; }, names: (p) => real.names(p), create: (p, b) => real.create(p, b), swap: (p, b, e) => real.swap(p, b, e) };
  put(F, "notes/first.md", "first\n");
  const w = await saveIn(v, F, { ...R, state, store: late });
  WANT["notes/first.md"] = "first\n";
  ok(w.error?.code === "moved" && same((await copyOf(v)).files, WANT), "HEAD moved by another meanwhile: not moved over it", [w.error?.code, Object.keys((await copyOf(v)).files).length]);
  const x = await saveIn(v, F, { ...R, state });
  WANT["notes/second.md"] = "second\n";
  ok(!x.error && same((await copyOf(v)).files, WANT), "and the next save goes on from there", x.error?.message);

}
{
  // (many index files are written again as one, and everything still opens)
  const v4 = await store.volume(), dir = join(root, "many"), s = join(root, "s4"), want = {};
  for (let i = 0; i < 12; i++) { put(dir, `d${i % 3}/n${i}.txt`, `n${i}\n`); want[`d${i % 3}/n${i}.txt`] = `n${i}\n`; }
  const r = await saveIn(v4, dir, { state: s, step: { files: 1, index: 5 } }), c = await copyOf(v4);
  ok(!r.error && r.steps === 12 && c.head.index.length <= 5 && same(c.files, want), "a long list of index files is made short, and every file is still there", [r.error?.message, c.head.index.length]);
  // (…in the versions before, too: each names the one it was made from, and is read by the list HEAD has now)
  put(dir, "d0/n0.txt", "changed since\n"); want["d0/n0.txt"] = "changed since\n"; await saveIn(v4, dir, { state: s });
  const now = await copyOf(v4), rs = await volumeStore(v4, "ro"), get = async (k) => (await rs.get(`repo/${k}`)).body, past = [], was = [];
  for (let id = now.head.snapshot; id;) { const v = await now.repo.snapshot(id, get); past.push(v); id = v.parent; }
  for (const v of past) was.push(await now.repo.read(v, "d0/n0.txt", get).then((b) => Buffer.from(b).toString(), (e) => e.kind));
  ok(past.length === 13 && now.head.index.length < past.length && past.every((v, n) => !n || v.time_ms < past[n - 1].time_ms) && was[0] === "changed since\n" && was[1] === "n0\n" && was.slice(1).every((t, n, a) => t === "n0\n" || (t === "MissingBlob" && a[n + 1] !== "n0\n")), "every version before can still be read, back to the first", [past.length, now.head.index.length, was]);
  put(dir, "d0/more.txt", "more\n"); want["d0/more.txt"] = "more\n";
  const m = await saveIn(v4, dir, { state: s });
  ok(!m.error && same((await copyOf(v4)).files, want), "and saving goes on from it", m.error?.message);
  const st = await volumeStore(v4, "ro"), [k] = await st.names("repo/keys/"), key = RepoKey.open((await st.get(`repo/keys/${k}`)).body, PASS);
  const box = key.seal(Buffer.from("x")); box[17] ^= 1;
  let refused = false; try { key.unseal(box); } catch { refused = true; }
  ok(refused && mergeIndexes(key, [], 10).length === 0, "a sealed file that was changed is refused");
}
{
  // (however many other key files are in it: saves that began beside each other leave one each)
  const real = await volumeStore(v, "ro"), config = (await real.get("repo/config")).body, [k] = await real.names("repo/keys/"), other = Buffer.from("another");
  const bad = { ...core, open: async (c, f, p) => { if (f === other) throw Object.assign(new Error("another password's"), { kind: "BadKey" }); return core.open(c, f, p); } };
  const many = Array.from({ length: 25 }, (_, i) => String(i).padStart(64, "0")), its = { ...real, names: async () => [...many, k], get: async (p) => (many.includes(p.slice(10)) ? { body: other } : real.get(p)) };
  ok(!!(await openWith(its, bad, config, PASS).catch(() => null))?.repo, "the key file that the password opens is found behind 25 others");
}
{
  // (something else moved HEAD between the read and the write)
  const real = await volumeStore(v), head = (await copyOf(v)).head;
  put(F, "race.txt", "mine\n");
  let once = true;
  const racing = { get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => real.create(p, b), swap: async (p, b, e) => { if (once) { once = false; await real.swap("HEAD", Buffer.from(JSON.stringify({ ...head, generation: head.generation + 1 })), e); } return real.swap(p, b, e); } };
  const r = await saveIn(v, F, { ...R, state, store: racing });
  ok(r.error?.code === "moved" && (await copyOf(v)).head.generation === head.generation + 1, "HEAD moved meanwhile: this save gives way", r.error?.message);
  WANT["race.txt"] = "mine\n";
  ok(!(await saveIn(v, F, { ...R, state })).error && same((await copyOf(v)).files, WANT), "and the next one saves it");
}

// ---- what a copy says of itself
{
  const { openAbout } = await import("../../../host/src/drive/about.ts");
  const w = await store.volume(), d = join(root, "about-folder"), about = { name: "lab box", folder: d, home: root };
  put(d, "a.txt", "a\n", 30);
  const read = async (o = {}) => { const { head } = await copyOf(w); return { head, a: head.about === undefined ? null : await openAbout(o.password ?? PASS, { host: o.host ?? "hostA", snapshot: o.snapshot ?? head.snapshot }, head.about) }; };
  const began = Date.now();
  let r = await saveIn(w, d, { about }), g = await read();
  const { state } = r;
  ok(!r.error && g.a?.name === "lab box" && g.a.folder === d && g.a.home === root && g.a.generation === g.head.generation && began <= g.a.at && Math.floor(g.a.at / 1000) <= g.head.time && g.head.time <= Date.now() / 1000, "HEAD says whose copy it is, of which folder, and which version, sealed", [r.error?.message, g]);
  ok(!JSON.stringify(g.head).includes("lab box") && !JSON.stringify(g.head).includes("about-folder"), "none of it in the clear");
  ok((await read({ password: "q".repeat(43) })).a === null && (await read({ host: "hostB" })).a === null && (await read({ snapshot: "0".repeat(64) })).a === null, "opened with the copy's password only, as this host's and this version's");
  const long = g.head.about.length;
  r = await saveIn(w, d, { about, state });
  ok(r.steps === 0 && (await copyOf(w)).head.generation === g.head.generation, "nothing changed: HEAD as it was");
  const was = g;
  r = await saveIn(w, d, { about: { ...about, name: "lab two" }, state }); g = await read();
  ok(!r.error && r.sent < 4096 && g.a?.name === "lab two" && g.head.generation === was.head.generation + 1 && g.head.snapshot === was.head.snapshot && g.a.at === was.a.at && g.head.about.length === long, "the host renamed: said with the next save, the same version of the files, no longer than before", [r.error?.message, r.sent, g]);
  put(d, "b.txt", "b\n", 30);
  r = await saveIn(w, d, { about: { ...about, name: "lab two" }, state }); g = await read();
  ok(!r.error && g.a?.generation === g.head.generation && g.a.at > was.a.at, "each version says its own number and time", g);
}

// ---- sb-cloud, where there's one
{
  const bin = process.env.SB_CLOUD_BIN;
  if (!bin || !existsSync(bin)) console.log("SKIPPED  sb-cloud opens the volume (pull, ls): no program given. SB_CLOUD_BIN=/path/to/sb-cloud runs it (it isn't published anywhere this suite could get it from)");
  else {
    // (it speaks https only: the same store's folder served again, behind a certificate made for this run)
    const d = join(root, "tls"); mkdirSync(d);
    const o = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-addext", "basicConstraints=critical,CA:FALSE", "-keyout", join(d, "key.pem"), "-out", join(d, "cert.pem")]);
    if (o.exitCode !== 0) throw new Error("openssl: " + o.stderr);
    const front = await startStore(join(root, "store"), {}, ["--tls-cert", join(d, "cert.pem"), "--tls-key", join(d, "key.pem")]);
    const c = await store.mint(v, { mode: "ro" });
    writeFileSync(join(d, "creds"), `access_key_id=${c.accessKeyId}\nsecret_access_key=${c.secretAccessKey}\ns3_endpoint=${front.url}/s3\n${c.sessionToken ? `session_token=${c.sessionToken}\n` : ""}`, { mode: 0o600 });
    writeFileSync(join(d, "pass"), PASS, { mode: 0o600 });
    const env = { PATH: process.env.PATH, HOME: d, SSL_CERT_FILE: join(d, "cert.pem"), SBCLOUD_CREDS: join(d, "creds"), SBCLOUD_BUCKET: c.bucket, SBCLOUD_NAME: v.volume, SBCLOUD_PASSWORD_FILE: join(d, "pass"), SBCLOUD_NO_KEY_CACHE: "1", SBCLOUD_HOST: "reader" };
    const run = (args) => new Promise((resolve) => { const p = spawnTracked(bin, args, { env, stdio: ["ignore", "pipe", "pipe"] }); let out = "", err = ""; p.stdout.on("data", (x) => { out += x; }); p.stderr.on("data", (x) => { err += x; }); p.on("close", (code) => resolve({ code, out, err })); });
    const l = await run(["ls", "-r", "--json"]);
    ok(l.code === 0 && JSON.parse(l.out).items.filter((i) => !i.dir).length === Object.keys(WANT).length, "sb-cloud lists the volume", [l.code, l.err.slice(-300)]);
    const to = join(d, "back"), p = await run(["pull", "--to", to, "--json"]);
    const all = (dir, pre = "") => Object.assign({}, ...readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? all(join(dir, e.name), `${pre}${e.name}/`) : { [pre + e.name]: readFileSync(join(dir, e.name)) })));
    ok(p.code === 0 && same(all(to), WANT) && (statSync(join(to, "run.sh")).mode & 0o777) === 0o755, "sb-cloud pulls every file back, its bytes and mode", [p.code, p.err.slice(-300)]);
    front.stop();
  }
}

done();
