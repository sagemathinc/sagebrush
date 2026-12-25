// A host's folder saved to the person's cloud (host/src/drive/), against the real store (web/cloud/store/serve.ts on a
// folder) and the page's own core: what is saved is read back and compared; only what changed is sent; a stop at any
// point, a lost list, a folder that's gone, a full place and an ended grant leave the copy as it was; and what is left
// out is said. The host's part (when it saves, and what it's told) is in test-drive-host.mjs. With the sb-cloud program (SB_CLOUD_BIN), it opens the same volume: skipped, loudly, without it.
//   bun web/cloud/hostdrive/test-drive.mjs
//   SB_CLOUD_BIN=/path/to/sb-cloud bun web/cloud/hostdrive/test-drive.mjs
// ci: checks.1 order=60 runner=bun
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeIndexes, poly1305, RepoKey } from "../../../host/src/drive/repo-key.ts";
import { Pace, sign, VolumeStore } from "../../../host/src/drive/s3.ts";
import { settings } from "../../../host/src/drive/settings.ts";
import { skipRule, walk } from "../../../host/src/drive/walk.ts";
import { startStore, workshop } from "./drive-kit.mjs";
import { check, spawnTracked } from "../../../host/test/kit.mjs";

const { ok, done } = check("drive");
const root = mkdtempSync(join(tmpdir(), "sbdrive-"));
const { store, core, put, old, RULES, PASS, volumeStore, saveIn, copyOf, same } = await workshop(root);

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
  ok(skipRule(" ./a/b/ ") === "a/b" && skipRule("*.iso") === "*.iso" && skipRule("../x") === null && skipRule("") === null && skipRule("a//b") === null && skipRule(7) === null, "a rule of the person's: tidied, or refused");
}

// ---- what's left out
const F = join(root, "folder");
{
  put(F, "notes/a.md", "alpha\n"); put(F, "notes/b.md", "beta\n"); put(F, "run.sh", "#!/bin/sh\n"); chmodSync(join(F, "run.sh"), 0o755);
  put(F, "empty.txt", ""); put(F, "naïve ü/日本.txt", "unicode\n"); put(F, "quo\"te\\.txt", "odd name\n");
  put(F, "big.bin", Buffer.alloc(3 << 20, 7));
  put(F, "node_modules/x/index.js", "x"); put(F, "sub/__pycache__/m.pyc", "x"); put(F, "env/pyvenv.cfg", "x"); put(F, "env/lib/y.py", "x");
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
}

// ---- saved, and read back
const v = await store.volume();
let state;
{
  const r = await saveIn(v, F, R);
  state = r.state;
  const c = await copyOf(v);
  ok(!r.error && same(c.files, WANT), "a first save: every file, its bytes", [r.error?.message, Object.keys(c.files)]);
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
  // (its change time kept at now till the save has read it, however long a busy machine takes to get there)
  const q = join(F, "now.txt");
  writeFileSync(q, "one");
  const touching = setInterval(() => chmodSync(q, statSync(q).mode & 0o777), 50);
  const a = await saveIn(v, F, { ...R, state });
  clearInterval(touching);
  ok(a.again === true, "a file written this moment: saved, and looked at again");
  await Bun.sleep(2100);
  const b = await saveIn(v, F, { ...R, state });
  ok(b.again === false && b.generation === a.generation && b.steps === 0, "and once it's settled, HEAD stays: the same bytes are no new version", [a.generation, b.generation]);
  WANT["now.txt"] = "one";
  // (…also when it looks the same as then, a second write within the clock's tick: read again, not taken for saved)
  writeFileSync(join(F, "tick.txt"), "one");
  await saveIn(v, F, { ...R, state });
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
  writeFileSync(join(state, "saved.sqlite"), "not a database");
  const d = await saveIn(v, F, { ...R, state });
  ok(!d.error && d.sent === 0, "a damaged one too", d.error?.message);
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
  // (stopped after each write in turn: the copy is always a whole version, and the next save finishes)
  const v3 = await store.volume(), dir = join(root, "steps"), want = {};
  for (let i = 0; i < 9; i++) { const b = Buffer.alloc(300_000, i + 1); put(dir, `f${i}.bin`, b); want[`f${i}.bin`] = b; }
  const s = join(root, "s3"), step = { bytes: 700_000 };
  let bad = 0, stops = 0, last = 0;
  for (let n = 1; n < 60; n++) {
    const real = await volumeStore(v3); let left = n % 7;
    const dying = { get: (p) => real.get(p), names: (p) => real.names(p), create: async (p, b) => { if (left-- <= 0) throw new Error("stopped"); return real.create(p, b); }, swap: async (p, b, e) => { if (left-- <= 0) throw new Error("stopped"); const r = await real.swap(p, b, e); if (n % 2) throw new Error("stopped"); return r; } };
    const r = await saveIn(v3, dir, { state: s, step, store: dying });
    if (await real.get("HEAD")) { const c = await copyOf(v3); const k = Object.keys(c.files); if (k.length < last || !k.every((p) => c.files[p].equals(want[p]))) bad++; last = k.length; }
    if (r.error) stops++; else break;
  }
  const c = await copyOf(v3);
  ok(stops >= 4 && bad === 0 && same(c.files, want), "stopped at every point in turn: always a whole version, never fewer files, and at the end all of them", { stops, bad, files: Object.keys(c.files).length });
  const keys = await (await volumeStore(v3, "ro")).names("repo/keys/");
  ok(keys.length === 1, "and one key file, though the first save stopped after it: another would open nothing", keys.length);
}
{
  // (files moved, stopped after each step: what was saved is in every version, under the one name or the other)
  const vm = await store.volume(), M = join(root, "moves"), s = join(root, "sm"), texts = [..."abcdef"].map((c) => `text ${c}\n`);
  texts.forEach((t, i) => put(M, `old/${i}.txt`, t));
  put(M, "turns", "was a file\n"); texts.push("was a file\n");
  await saveIn(vm, M, { state: s });
  renameSync(join(M, "old"), join(M, "new")); renameSync(join(M, "turns"), join(M, "a-file")); put(M, "turns/in/it.txt", "in it\n"); put(M, "old", "now a file\n");
  const real = await volumeStore(vm); let lost = 0, versions = 0;
  const seen = { get: (p) => real.get(p), names: (p) => real.names(p), create: (p, b) => real.create(p, b), swap: async (p, b, e) => { const r = await real.swap(p, b, e); const c = Object.values((await copyOf(vm)).files).map(String); versions++; if (!texts.every((t) => c.includes(t))) lost++; return r; } };
  const r = await saveIn(vm, M, { state: s, step: { files: 1 }, store: seen });
  const want = { "a-file": "was a file\n", "turns/in/it.txt": "in it\n", old: "now a file\n", ...Object.fromEntries(texts.slice(0, 6).map((t, i) => [`new/${i}.txt`, t])) };
  ok(!r.error && versions === 9 && lost === 0 && same((await copyOf(vm)).files, want), "files that were moved are in every version there is on the way, a folder become a file and the other way too", [r.error?.message, versions, lost]);
}
{
  // (something else answers one of the requests with a page and "200 OK", a sign-in page's: nothing was stored by it, so
  //  nothing goes on as if it was)
  const page = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { await r.arrayBuffer(); return new Response("<html>welcome</html>"); } });
  const full = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { await r.arrayBuffer(); return new Response("<html>no</html>", { status: 412 }); } });
  const res = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8, 9].map(async (nth) => {
    const vol = await store.volume(), c = await store.mint(vol), dir = join(root, `page${nth}`), st = join(root, `ps${nth}`);
    put(dir, "a.txt", "one\n"); await saveIn(vol, dir, { state: st }); put(dir, "a.txt", "two, and more\n", 30);
    let n = 0, lied = false;
    const s = new VolumeStore({ volume: vol.volume, pace: new Pace(0), creds: async () => (++n === nth ? ((lied = true), { ...c, endpoint: page.url.origin }) : c) });
    const r = await saveIn(vol, dir, { state: st, store: s });
    return { lied, ok: !r.error && same((await copyOf(vol)).files, { "a.txt": "two, and more\n" }), why: r.error?.message };
  }));
  ok(res.filter((r) => r.lied).length >= 6 && res.every((r) => r.ok), "a page answered in the store's place: not taken for the store's answer, and asked again", res);
  const c = await store.mint(v), at412 = new VolumeStore({ volume: v.volume, pace: new Pace(0), creds: async () => ({ ...c, endpoint: full.url.origin }) });
  ok((await at412.create("repo/data/x", Buffer.from("x")).catch((e) => e.status)) === 412, "nor is another program's refusal for \"it's there already\"");
  page.stop(true); full.stop(true);
}
{
  // (many index files are written again as one, and everything still opens)
  const v4 = await store.volume(), dir = join(root, "many"), s = join(root, "s4"), want = {};
  for (let i = 0; i < 12; i++) { put(dir, `d${i % 3}/n${i}.txt`, `n${i}\n`); want[`d${i % 3}/n${i}.txt`] = `n${i}\n`; }
  const r = await saveIn(v4, dir, { state: s, step: { files: 1, index: 5 } }), c = await copyOf(v4);
  ok(!r.error && r.steps === 12 && c.head.index.length <= 5 && same(c.files, want), "a long list of index files is made short, and every file is still there", [r.error?.message, c.head.index.length]);
  put(dir, "d0/more.txt", "more\n"); want["d0/more.txt"] = "more\n";
  const m = await saveIn(v4, dir, { state: s });
  ok(!m.error && same((await copyOf(v4)).files, want), "and saving goes on from it", m.error?.message);
  const st = await volumeStore(v4, "ro"), [k] = await st.names("repo/keys/"), key = RepoKey.open((await st.get(`repo/keys/${k}`)).body, PASS);
  const box = key.seal(Buffer.from("x")); box[17] ^= 1;
  let refused = false; try { key.unseal(box); } catch { refused = true; }
  ok(refused && mergeIndexes(key, [], 10).length === 0, "a sealed file that was changed is refused");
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
