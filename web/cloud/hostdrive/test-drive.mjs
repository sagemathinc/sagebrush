// A host's folder saved to the person's cloud (host/src/drive/), against the real store (web/cloud/store/serve.ts on a
// folder) and the page's own core: what is saved is read back and compared; only what changed is sent; a stop at any
// point, a lost list, a folder that's gone, a full place and an ended grant leave the copy as it was; and what is left
// out is said. With the sb-cloud program (SB_CLOUD_BIN), it opens the same volume: skipped, loudly, without it.
//   bun web/cloud/hostdrive/test-drive.mjs
//   SB_CLOUD_BIN=/path/to/sb-cloud bun web/cloud/hostdrive/test-drive.mjs
// ci: checks.1 order=60 runner=bun
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadCore } from "../../../host/src/drive/core-module.ts";
import { mergeIndexes, poly1305, RepoKey } from "../../../host/src/drive/repo-key.ts";
import { Pace, sign, VolumeStore } from "../../../host/src/drive/s3.ts";
import { save } from "../../../host/src/drive/save.ts";
import { settings } from "../../../host/src/drive/settings.ts";
import { skipRule, walk } from "../../../host/src/drive/walk.ts";
import { startSite, startStore } from "./drive-kit.mjs";
import { check, spawnTracked, until } from "../../../host/test/kit.mjs";

const { ok, done } = check("drive");
const root = mkdtempSync(join(tmpdir(), "sbdrive-"));
if (process.env.KEEP !== "1") process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const store = await startStore(join(root, "store"));
const core = await loadCore();
const old = (p, s = 60) => { const t = Date.now() / 1000 - s; utimesSync(p, t, t); };
const put = (dir, path, bytes, s) => { const p = join(dir, path); mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, bytes); old(p, s); return p; };
const RULES = { git: false, skip: [], never: [], homes: [] };
const PASS = "p".repeat(43);
const counted = () => ({ sent: 0, got: 0 });
async function volumeStore(v, mode = "rw", n = counted()) {
  const c = await store.mint(v, { mode });
  return new VolumeStore({ volume: v.volume, creds: async () => c, pace: new Pace(0), sent: (x) => { n.sent += x; }, got: (x) => { n.got += x; } });
}
let states = 0;
/** One save in this process, its own list unless given one. */
async function saveIn(v, folder, o = {}) {
  const n = counted(), state = o.state ?? join(root, `state${++states}`);
  const r = await save({ host: o.host ?? "hostA", folder, password: o.password ?? PASS, rules: { ...RULES, ...o.rules }, state, emptied: o.emptied }, { store: o.store ?? (await volumeStore(v, "rw", n)), core, step: o.step, progress: o.progress }).catch((e) => ({ error: e }));
  return { ...r, sent: n.sent, got: n.got, state };
}
/** What the volume holds now, as a browser reads it: {path: text}, with modes and times. */
async function copyOf(v, password = PASS) {
  const s = await volumeStore(v, "ro"), head = JSON.parse(new TextDecoder().decode((await s.get("HEAD")).body));
  const config = (await s.get("repo/config")).body, [k] = await s.names("repo/keys/");
  const repo = await core.open(config, (await s.get(`repo/keys/${k}`)).body, password);
  const fetch = async (key) => (await s.get(`repo/${key}`)).body;
  await repo.loadIndex(head.index, fetch);
  const snap = await repo.snapshot(head.snapshot, fetch), files = {}, nodes = {}, dirs = [""];
  while (dirs.length) { const d = dirs.pop(); for (const n of await repo.list(snap, d, fetch)) { const p = d ? `${d}/${n.name}` : n.name; if (n.type === "dir") dirs.push(p); else { nodes[p] = n; files[p] = Buffer.from(await repo.read(snap, p, fetch)); } } }
  return { head, files, nodes, repo, snap };
}
const same = (files, want) => JSON.stringify(Object.keys(files).sort()) === JSON.stringify(Object.keys(want).sort()) && Object.entries(want).every(([p, b]) => files[p].equals(Buffer.from(b)));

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

// ---- the host's part: turned on, told of changes, paused, off
import { ERR } from "../../../host/src/protocol.ts";
import { startHost } from "../../../host/src/main.ts";
import { newDevice, pairedClient } from "../../../host/test/client.mjs";
{
  const home = join(root, "home"), dir = join(home, ".sagebrush-host"), W = join(home, "work"), logs = [];
  mkdirSync(home); put(W, "one.txt", "one\n");
  const STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname;
  const times = { quiet: 300, gap: 200, longest: 2000, retry: 300, retryMost: 600, start: 300 };
  const start = () => startHost({ dir, name: "Test Box", work: W, home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, drive: { times }, log: (s) => logs.push(s) });
  let H = start();
  const dev = newDevice();
  const connect = async (first) => (await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: dev }, { kind: "browser", ...(first ? { code: H.pairingLink().code } : {}) })).client;
  let A = await connect(true);
  const site = startSite(store), vol = await store.volume(), grant = site.give(vol);
  const call = (m, p = {}) => A.call(m, p, 20_000), status = async () => (await call("drive.status")).result;
  const state = (s, ms = 20_000) => until(async () => { const x = await status(); return x?.state === s ? x : null; }, ms);
  ok((await status())?.state === "off" && (await call("drive.access")).error, "off until it's turned on, and there's nothing to give");
  const l = await call("drive.look", { folder: W });
  ok(l.result?.files === 1 && l.result.bytes === 4, "drive.look: how much there is, before anything", l);
  put(home, "deep/x/1.txt", "1\n");
  const two = await Promise.all([call("drive.look", { folder: join(home, "deep") }), call("drive.look", { folder: W })]);
  ok(two[1].result?.files === 1 && two[1].result.folder === W && two[0].error?.data?.reason === "conflict", "another folder asked for meanwhile: the last one is measured, the one before let go", two);
  const on = { folder: W, site: site.url, volume: vol.volume, grant };
  ok((await call("drive.on", { ...on, folder: dir })).error?.data?.reason === "denied" && (await call("drive.on", { ...on, folder: "/" })).error && (await call("drive.on", { ...on, folder: join(W, "one.txt") })).error?.data?.reason === "not_a_folder", "the host's own folder, the whole disk, a file: refused");
  symlinkSync(dir, join(home, "sneaky"));
  put(home, ".ssh/id", "KEY"); symlinkSync(join(home, ".ssh"), join(home, "keys"));
  const denied = await Promise.all([".ssh", ".sagebrush-host-private", "keys"].map((n) => call("drive.on", { ...on, folder: join(home, n) })));
  ok(denied.every((x) => x.error?.data?.reason === "denied"), "a home folder's settings, by their name or a link: refused", denied);
  ok((await call("drive.on", { ...on, folder: join(home, "sneaky") })).error?.data?.reason === "denied" && (await call("drive.on", { ...on, site: "http://example.com" })).error?.code === ERR.BAD_PARAMS && (await call("drive.on", { ...on, grant: "x" })).error?.code === ERR.BAD_PARAMS, "a link into it, a site that isn't https, a grant that isn't one: refused");
  // (the site's address may mean nothing to the host, or something else: asked before anything, and nothing half on)
  const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { const p = new URL(r.url).pathname; return p.startsWith("/slow") ? Bun.sleep(30_000).then(() => new Response()) : p.startsWith("/moved") ? Response.redirect(site.url + "/api/drive/v1/token", 307) : new Response("no", { status: 401 }); } });
  const reach = async (s) => (await call("drive.reach", { site: s })).result?.reached;
  ok((await reach(site.url)) === true && (await reach("http://127.0.0.1:1")) === false && (await reach(`http://127.0.0.1:${other.port}`)) === false && (await call("drive.reach", { site: "http://example.com" })).error?.code === ERR.BAD_PARAMS, "drive.reach: the site, nothing there, another program there");
  {
    const { Drive } = await import("../../../host/src/drive/drive.ts"), d = new Drive({ dir: join(root, "reach-host"), host: "hostR", home, log: () => {}, times: { reach: 400 } }), from = Date.now();
    ok((await d.reach(`http://127.0.0.1:${other.port}/slow`)) === false && Date.now() - from < 3000 && (await d.reach(`http://127.0.0.1:${other.port}/moved`)) === false, "…one that doesn't answer is given a few seconds, and one that sends it elsewhere isn't the site");
    // (a site's answer that would have the host send to this computer's own ports)
    const real = globalThis.fetch, answer = (endpoint) => { globalThis.fetch = async () => Response.json({ accessKeyId: "a", secretAccessKey: "s", bucket: "b", region: "auto", expires: Date.now() + 1e6, endpoint }); };
    const taken = async (site, endpoint) => { answer(endpoint); try { return "creds" in (await d.credsFrom(site, grant)); } finally { globalThis.fetch = real; } };
    const got = []; for (const e of ["http://localhost:9000", "https://localhost./x", "https://127.0.0.2", "http://[::1]:9000", "https://[::ffff:127.0.0.1]"]) got.push(await taken("https://site.example", e));
    ok(got.every((x) => x === false) && await taken("https://site.example", "https://store.example") && await taken("http://localhost:8080", "http://127.0.0.1:9000"), "a site elsewhere can't name this computer as its store; one on this computer can", got);
    d.close();
  }
  const dead = await call("drive.on", { ...on, site: "http://127.0.0.1:1" }), ungiven = await call("drive.on", { ...on, grant: "hd_" + "z".repeat(43) });
  ok(/can't reach http:\/\/127\.0\.0\.1:1/.test(dead.error?.message ?? "") && /refused/.test(ungiven.error?.message ?? "") && (await status()).state === "off" && !existsSync(join(dir, "drive")), "turned on for a site that isn't reached, or with a grant it doesn't take: said, nothing on and nothing kept", [dead, ungiven]);
  other.stop(true);
  await call("drive.on", on);
  const s1 = await state("saved");
  const acc = (await call("drive.access")).result;
  ok(s1?.saved?.files === 1 && acc?.password?.length === 43 && same((await copyOf(vol, acc.password)).files, { "one.txt": "one\n" }), "turned on: saved, and a paired browser gets what opens it", s1);
  ok(!JSON.stringify(s1).includes(acc.password) && !JSON.stringify(s1).includes(grant) && !JSON.stringify(A.notes).includes(grant) && !logs.join("\n").includes(grant) && !logs.join("\n").includes(acc.password) && !JSON.stringify(A.notes).includes(acc.password), "neither the grant nor the password is in a status, a notification or the log");
  ok((statSync(join(dir, "drive", "drive.json")).mode & 0o777) === 0o600 && (statSync(join(dir, "drive")).mode & 0o777) === 0o700, "what's kept is the host's alone");
  ok(A.notes.some((n) => n.method === "drive.changed" && n.params.state === "saving"), "clients are told as it goes");
  mkdirSync(join(W, "sub")); writeFileSync(join(W, "sub", "two.txt"), "two\n");
  await until(async () => (await status()).saved?.files === 2, 20_000);
  writeFileSync(join(W, "sub", "two.txt"), "two, again\n");
  const got = await until(async () => { const c = await copyOf(vol, acc.password); return c.files["sub/two.txt"]?.toString() === "two, again\n"; }, 20_000, 300);
  ok(got, "a change is saved by itself, in a folder made since too");

  ok((await call("drive.on", { ...on, site: "http://127.0.0.1:1", volume: "v_other" })).error && (await status()).volume === vol.volume && (await status()).on, "another site that isn't reached: what was on goes on");

  // paused, and on again
  await call("drive.set", { paused: true });
  writeFileSync(join(W, "three.txt"), "three\n");
  await Bun.sleep(1500);
  ok((await status()).state === "paused" && !(await copyOf(vol, acc.password)).files["three.txt"], "paused: nothing is saved");
  await call("drive.set", { paused: false });
  ok(await until(async () => (await copyOf(vol, acc.password)).files["three.txt"], 20_000, 300), "on again: what changed meanwhile is");

  // the site down, then back
  site.down = true;
  // (credentials are for one save: the next asks again)
  writeFileSync(join(W, "four.txt"), "four\n");
  ok(await state("offline"), "the site can't be reached: said, and tried again");
  site.down = false;
  ok(await until(async () => (await status()).saved?.files === 4 && (await status()).state === "saved", 20_000), "and saved once it's back");

  // stopped and started again: goes on, with what changed while it was off
  A.close(); H.stop();
  writeFileSync(join(W, "five.txt"), "five\n");
  H = start(); A = await connect(false);
  ok(await until(async () => (await status())?.saved?.files === 5, 20_000), "the host started again: what changed while it was off is saved");
  ok((await call("drive.access")).result?.password === acc.password, "with the same password");

  // something else answers in the site's place: its access isn't taken as ended
  site.odd = 403;
  writeFileSync(join(W, "five.txt"), "five, again\n");
  ok((await state("offline")) && (await status()).on, "a proxy's or a sign-in page's no: not the site's, and it's tried again");
  site.odd = 0;
  ok(await until(async () => (await status()).state === "saved", 20_000), "and saved once the site is back");
  {
    const front = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("<html>not found</html>", { status: 404 }) }), t = await store.mint(vol, { mode: "ro" });
    const s = new VolumeStore({ volume: vol.volume, creds: async () => ({ ...t, endpoint: `http://127.0.0.1:${front.port}` }), pace: new Pace(0) });
    const threw = (p) => p.then(() => null, (e) => e.status);
    ok((await threw(s.get("HEAD"))) === 404 && (await threw(s.names("repo/keys/"))) === 404, "another program's 404 at the store's address isn't \"there's none\"");
    front.stop(true);
  }

  // the grant ended by the site
  site.grants.delete(grant);
  writeFileSync(join(W, "six.txt"), "six\n");
  const e = await state("stopped");
  ok(e?.why === "ended", "the site ended its access: it stops, and says so", e);
  const g2 = site.give(vol);
  await call("drive.on", { ...on, grant: g2 });
  ok(await until(async () => (await status()).saved?.files === 6, 20_000) && (await call("drive.access")).result?.password === acc.password, "turned on again with a new grant: the same copy goes on");
  const o = (await call("drive.off")).result;
  ok(o?.state === "off" && !readFileSync(join(dir, "drive", "drive.json"), "utf8").includes(g2) && (await call("drive.access")).result?.password === acc.password, "off: the grant is gone from the host, what opens the copy isn't");
  writeFileSync(join(W, "seven.txt"), "seven\n"); await Bun.sleep(1200);
  ok(!(await copyOf(vol, acc.password)).files["seven.txt"] && (await call("drive.save")).error, "and nothing more is saved");
  A.close(); H.stop(); site.stop();
}
{
  // a place with little room: it stops there, and what was saved stays
  const small = await startStore(join(root, "small"), { SB_STORE_QUOTA_BYTES: "2000000" }), site = startSite(small), vol = await small.volume(), grant = site.give(vol);
  const { Drive } = await import("../../../host/src/drive/drive.ts");
  const dir = join(root, "small-host"), W = join(root, "small-work");
  put(W, "ok.txt", "ok\n");
  const d = new Drive({ dir, host: "hostS", home: root, log: () => {}, times: { quiet: 200, gap: 100, start: 100 } });
  d.on({ folder: W, site: site.url, volume: vol.volume, grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "saved", 20_000);
  put(W, "large.bin", randomBytes(3 << 20));
  const full = await until(() => (d.status().why === "full" ? d.status() : null), 20_000);
  const t = await small.mint(vol, { mode: "ro" }), s = new VolumeStore({ volume: vol.volume, creds: async () => t, pace: new Pace(0) });
  ok(full?.state === "stopped" && full.saved.files === 1 && !!(await s.get("HEAD")), "the place is full: it stops and says so, and the version before is there", full);
  d.close(); site.stop(); small.stop();
}
{
  // what the saving process is started with: nothing of the host's own environment, and none of what's secret
  const { Drive } = await import("../../../host/src/drive/drive.ts");
  const W = join(root, "env-work"), out = join(root, "started.json"), spy = join(root, "spy.mjs"), grant = "hd_" + "g".repeat(43);
  put(W, "a.txt", "a\n");
  writeFileSync(spy, `import { writeFileSync } from "node:fs"; for await (const l of console) { writeFileSync(process.argv[2], JSON.stringify({ env: process.env, argv: process.argv, job: JSON.parse(l) })); console.log(JSON.stringify({ failed: { code: "error", message: "a stand-in" } })); process.exit(0); }`);
  process.env.HOST_OWN_SECRET = "not for it";
  const said = [], d = new Drive({ dir: join(root, "env-host"), host: "hostE", home: root, log: (t) => said.push(t), times: { quiet: 100, gap: 100, start: 100 }, saver: { command: process.execPath, args: [spy, out] } });
  d.on({ folder: W, site: "http://127.0.0.1:1", volume: "v_x", grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "stopped", 10_000);
  const st = JSON.parse(readFileSync(out, "utf8")), pass = d.access().password, open = JSON.stringify([st.env, st.argv, said, d.status()]);
  ok(st.job.job.password === pass && !open.includes(pass) && !open.includes(grant) && !JSON.stringify(st.job).includes(grant) && !("HOST_OWN_SECRET" in st.env), "the saving process: its password by its input only; not in its arguments, its environment, a log line or the status", [Object.keys(st.env), said]);
  delete process.env.HOST_OWN_SECRET;
  d.close();
}
{
  // the packaged program: the core is in it, and it saves by itself
  const { buildHost } = await import("../../../host/build.ts"), { platformKey } = await import("../../../host/src/release/upgrade.ts"), { Drive } = await import("../../../host/src/drive/drive.ts");
  const key = randomBytes(32).toString("base64"), [exe] = buildHost({ out: join(root, "exe"), targets: [platformKey()], keys: { active: key, recovery: "" } });
  const W = join(root, "exe-work"), site = startSite(store), vol = await store.volume();
  put(W, "a.txt", "packaged\n");
  const d = new Drive({ dir: join(root, "exe-host"), host: "hostX", home: root, log: () => {}, saver: { command: exe, args: ["drive-saver"] } });
  d.on({ folder: W, site: site.url, volume: vol.volume, grant: site.give(vol), git: false, skip: [], rate: 0 });
  await until(() => d.status().saved || d.status().state === "stopped", 30_000);
  ok(d.status().saved?.files === 1 && same((await copyOf(vol, d.access().password)).files, { "a.txt": "packaged\n" }), "the packaged program saves the same way", d.status());
  d.close(); site.stop();
}
done();
