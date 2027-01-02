// How long a host's saved folder takes, and how much memory: the first save, a save after a small change, and putting it back. Each is
// done by a process of its own, as the host does it (host/src/drive/saver.ts), at full speed against the local test store; so the line
// takes next to nothing, and what's measured is the disk, the core and the host's own work. Made-up files only.
//   bun web/cloud/hostdrive/measure-save.mjs GB [small|middle|large] [folder for all of it: 3.3 times GB of free room]
//     small: files of 1 KB to 1 MB (some 100 KB on average); middle: of 60 MB, the largest without parts; large: of 4 GB, where the
//     core stores files in parts
//   MEASURE_LINE=12.5 before it: what goes out is held to so many MB a second, as on a slower line
// It prints a line for each, and all of it as JSON at the end. "core" is the time in the core's calls without what they wait for from the store.
import { randomFillSync } from "node:crypto";
import { appendFileSync, closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, renameSync, rmSync, statfsSync, statSync, utimesSync, writeSync } from "node:fs";
import { arch, cpus, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { LARGE_FILES, loadCore } from "../../../host/src/drive/core-module.ts";
import { restore } from "../../../host/src/drive/restore.ts";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { save } from "../../../host/src/drive/save.ts";

const MB = 1 << 20, PASS = "p".repeat(43);

if (process.argv[2] === "one") {
  // ---- one save or one putting back, in this process alone
  const j = JSON.parse(process.argv[3]), calls = {}; let waits = 0, since = 0, waited = 0, inside = 0;
  const wait = async (f) => { if (!waits++) since = performance.now(); try { return await f(); } finally { if (!--waits) waited += performance.now() - since; } };
  // (each call into the core, by name; a call within a call counts once)
  const timed = (o, pre = "") => new Proxy(o, { get: (t, k) => { const v = t[k]; if (k === "parts" && v) return timed(v, "parts."); if (typeof v !== "function") return v; return async (...a) => {
    const args = a.map((x) => (typeof x === "function" ? (...y) => wait(() => x(...y)) : x)), at = performance.now(), was = waited, outer = !inside++;
    try { const r = await v.apply(t, args); return /^open/.test(String(k)) ? timed(r) : r; } finally { inside--; if (outer) { const c = (calls[pre + String(k)] ??= { n: 0, ms: 0 }); c.n++; c.ms += performance.now() - at - (waited - was); } } }; } });
  let creds = null; const access = async (fresh) => {
    if (fresh || !creds || creds.expires - 120 < Date.now() / 1000) { const r = await fetch(`${j.site}/api/drive/v1/token`, { method: "POST", headers: { authorization: `Bearer ${j.grant}` }, body: "{}" }); if (!r.ok) throw new Error(`access: ${r.status}`); creds = await r.json(); }
    return creds; };
  let sent = 0, got = 0; const store = new VolumeStore({ volume: j.volume, creds: access, pace: new Pace(Number(process.env.MEASURE_LINE ?? 0) * 1e6), sent: (n) => { sent += n; }, got: (n) => { got += n; } });
  const core = timed(await loadCore()), at = performance.now(), job = { password: PASS, never: [], homes: [] };
  const r = j.back ? await restore({ ...job, folder: j.back, generation: 1 }, { store, core })
    : await save({ host: "measure", folder: j.folder, password: PASS, rules: { git: false, skip: [], never: [], homes: [] }, state: j.state }, { store, core });
  const ms = performance.now() - at, u = process.resourceUsage(), coreMs = Object.values(calls).reduce((n, c) => n + c.ms, 0);
  console.log(JSON.stringify({ seconds: ms / 1000, core: coreMs / 1000, processor: (u.userCPUTime + u.systemCPUTime) / 1e6, peakMB: Math.round(u.maxRSS / 1024), files: r.files, bytes: r.bytes, ...(j.back ? { kept: r.kept } : { steps: r.steps, more: !!r.more, big: r.left.big }), sentMB: Math.round(sent / MB), gotMB: Math.round(got / MB), calls: Object.fromEntries(Object.entries(calls).map(([k, c]) => [k, { n: c.n, seconds: +(c.ms / 1000).toFixed(2) }])) }));
  process.exit(0);
}

const { startSite, startStore } = await import("./drive-kit.mjs");
const GB = Number(process.argv[2]), kind = process.argv[3] ?? "small", base = process.argv[4] ?? tmpdir();
if (!(GB > 0) || !["small", "middle", "large"].includes(kind)) { console.log("GB [small|middle|large] [folder]"); process.exit(2); }
if (kind === "large" && !LARGE_FILES) { console.log("this core stores no files over 64 MB: nothing measured"); process.exit(3); }
const free = statfsSync(base); if (free.bavail * free.bsize < 3.3 * GB * 1e9) { console.log(`${(free.bavail * free.bsize / 1e9).toFixed(0)} GB are free in ${base}: too little for ${GB}`); process.exit(3); }
const root = mkdtempSync(join(base, "sbmeasure-")), D = join(root, "folder"), state = join(root, "state"), clean = () => rmSync(root, { recursive: true, force: true });
process.on("exit", clean); for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));
mkdirSync(D); mkdirSync(state, { mode: 0o700 });

// ---- made-up files: half of each like text (it packs to about a half), half like pictures (it doesn't)
const block = new Uint8Array(MB), words = new TextEncoder().encode("abcdefghijklmnop");
const fill = () => { randomFillSync(block); for (let i = 0; i < MB / 2; i++) block[i] = words[block[i] & 15]; return block; };
const make = (path, size) => { const fd = openSync(path, "w"); try { for (let n = 0; n < size; n += MB) writeSync(fd, fill(), 0, Math.min(MB, size - n)); } finally { closeSync(fd); } };
let files = 0, bytes = 0; const all = [];
const size = () => (kind === "middle" ? 60 * MB : kind === "large" ? Math.min(4096 * MB, Math.max(65 * MB, GB * 1e9 / 3)) : Math.round(1024 * 1024 ** Math.random() * 0.69) + 1);
while (bytes < GB * 1e9) {
  const dir = join(D, `d${Math.floor(files / 1000)}`); if (files % 1000 === 0) mkdirSync(dir);
  const p = join(dir, `f${files}.dat`), n = Math.floor(size()); make(p, n); utimesSync(p, 1.7e9, 1.7e9); all.push(p); files++; bytes += n;
}
console.log(`${files} files, ${(bytes / 1e9).toFixed(2)} GB (${kind}); ${cpus()[0]?.model ?? "?"}, ${cpus().length} cores, ${arch()}, ${(totalmem() / 2 ** 30).toFixed(0)} GB of memory; bun ${Bun.version}${process.env.MEASURE_LINE ? `; ${process.env.MEASURE_LINE} MB/s out` : ""}`);

const store = await startStore(join(root, "store")), site = startSite(store), v = await store.volume(), rows = {};
const one = async (what, j) => {
  const mode = j.back ? "giveRead" : "give", p = Bun.spawn([process.execPath, new URL(import.meta.url).pathname, "one", JSON.stringify({ site: site.url, grant: site[mode](v), volume: v.volume, folder: D, state, ...j })], { stdout: "pipe", stderr: "inherit" });
  const out = await new Response(p.stdout).text(); if ((await p.exited) !== 0) throw new Error(`${what} failed`);
  const r = (rows[what] = JSON.parse(out));
  console.log(`${what}: ${r.seconds.toFixed(1)} s in all, ${r.core.toFixed(1)} s in the core, ${r.processor.toFixed(1)} s of processor time, ${r.peakMB} MB at most; sent ${r.sentMB} MB, got ${r.gotMB} MB`);
  return r;
};
let bad = 0; const want = (c, m) => { if (!c) { bad++; console.log(`WRONG: ${m}`); } };
try {
  let r = await one("first save", {}); for (let n = 1; r.more && n < 500; n++) r = await one(`first save, turn ${n + 1}`, {});
  want(r.files === files && r.bytes === bytes && !r.big, "not all of it is in the copy");
  // (a small change: some written again, some new, one with another name)
  const some = Math.max(1, Math.min(20, Math.floor(files / 10)));
  for (const p of all.slice(0, some)) appendFileSync(p, "changed\n");
  if (kind !== "large") for (let i = 0; i < 5; i++) make(join(D, `new${i}`), 50_000);
  renameSync(all.at(-1), join(D, "renamed.dat"));
  r = await one("after a small change", {}); for (let n = 1; r.more && n < 500; n++) r = await one(`after a small change, turn ${n + 1}`, {});
  want(r.files === files + (kind === "large" ? 0 : 5), "the change isn't all in the copy");
  await one("nothing changed", {});
  const back = join(root, "back"); const b = await one("put back", { back });
  want(b.files === r.files && !b.kept, "not all of it came back");
  // (each byte of it, by the host's own reading of both)
  const walk = (d, p = "") => readdirSync(join(d, p), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d, join(p, e.name)) : [join(p, e.name)]));
  const sum = async (p) => { const h = new Bun.CryptoHasher("sha256"); for await (const c of Bun.file(p).stream()) h.update(c); return h.digest("hex"); };
  let differ = 0; for (const f of walk(D)) if (statSync(join(D, f)).size !== statSync(join(back, f), { throwIfNoEntry: false })?.size || (await sum(join(D, f))) !== (await sum(join(back, f)))) differ++;
  want(!differ, `${differ} files came back otherwise`);
  console.log(JSON.stringify({ kind, files, bytes, cpu: cpus()[0]?.model, cores: cpus().length, bun: Bun.version, rows }));
  console.log(bad ? `${bad} WRONG` : "every file came back as it was");
} finally { site.stop(); store.stop(); }
process.exit(bad ? 1 : 0);
