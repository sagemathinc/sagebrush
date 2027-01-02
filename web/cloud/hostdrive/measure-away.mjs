// How much memory and time each step takes of putting a folder with very many files away (host/src/drive/away-work.ts), and of bringing it back:
// each in a process of its own, as the host does it, against the local test store. The lists are what grows with the number of files, so
// the files are small. Made-up files only. The most it may be is walk.ts WHOLE_MAX.
//   bun web/cloud/hostdrive/measure-away.mjs FILES [files in a folder: 1000] [folder for all of it]
// It prints a line for each step, and all of it as JSON at the end; "peakMB": the most memory that the step's process had.
import { mkdirSync, mkdtempSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { availableParallelism, cpus, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { compareAway } from "../../../host/src/drive/away-compare.ts";
import { extras } from "../../../host/src/drive/away-extras.ts";
import { awayLook } from "../../../host/src/drive/away-look.ts";
import { storeList } from "../../../host/src/drive/away-store.ts";
import { loadCore } from "../../../host/src/drive/core-module.ts";
import { restore } from "../../../host/src/drive/restore.ts";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { save } from "../../../host/src/drive/save.ts";

const PASS = "p".repeat(43);
if (process.argv[2] === "one") {
  const j = JSON.parse(process.argv[3]), at = performance.now(), look = () => awayLook(j.folder, { never: [], homes: [], extras, max: j.max });
  let creds = null; const access = async (fresh) => { if (fresh || !creds || creds.expires - 120 < Date.now() / 1000) { const r = await fetch(`${j.site}/api/drive/v1/token`, { method: "POST", headers: { authorization: `Bearer ${j.grant}` }, body: "{}" }); if (!r.ok) throw new Error(`access: ${r.status}`); creds = await r.json(); } return creds; };
  const store = new VolumeStore({ volume: j.volume, creds: access, pace: new Pace(0) });
  let out;
  if (j.step === "look") { const l = await look(); out = { id: l.id, files: l.files, stops: l.stops.map((s) => s.why).join() }; }
  if (j.step === "save") { const r = await save({ host: "measure", folder: j.folder, password: PASS, rules: { git: true, skip: [], never: [], homes: [] }, state: j.state, whole: { leave: [] } }, { store, core: await loadCore(), step: { max: j.max } }); out = { version: r.snapshot, files: r.files, more: !!r.more, steps: r.steps }; }
  if (j.step === "compare") { const c = await compareAway({ folder: j.folder, password: PASS, version: j.version, leave: [], sums: true, pick: true, ...(j.id ? { look: { id: j.id, of: async () => (await look()).id } } : {}) }, { store, core: await loadCore(), max: j.max }); out = { same: c.same, files: c.files }; }
  if (j.step === "list") { const l = await storeList(store); out = { files: l.files, bytes: l.bytes }; }
  if (j.step === "back") { const r = await restore({ folder: j.to, password: PASS, never: [], homes: [], generation: 0, whole: { version: j.version } }, { store, core: await loadCore(), max: j.max }); out = { files: r.files }; }
  const u = process.resourceUsage();
  console.log(JSON.stringify({ ...out, seconds: (performance.now() - at) / 1000, processor: (u.userCPUTime + u.systemCPUTime) / 1e6, peakMB: Math.round(u.maxRSS / 1024) }));
  process.exit(0);
}

const { startSite, startStore } = await import("./drive-kit.mjs");
const N = Number(process.argv[2]), each = Number(process.argv[3] ?? 1000), base = process.argv[4] ?? tmpdir();
if (!(N > 0) || !(each > 0)) { console.log("FILES [files in a folder] [folder]"); process.exit(2); }
// (a small file takes a block of 4 KB, twice; and an entry of its own)
const free = statfsSync(base); if (free.bavail * free.bsize < N * 12_000 || free.ffree < 2.5 * N) { console.log(`too little room in ${base} for ${N} files: ${(free.bavail * free.bsize / 1e9).toFixed(0)} GB and ${free.ffree} entries are free`); process.exit(3); }
const root = mkdtempSync(join(base, "sbmany-")), folder = join(root, "folder"), state = join(root, "state"), max = Math.max(N + 1, 300_000);
process.on("exit", () => rmSync(root, { recursive: true, force: true })); for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));
mkdirSync(folder); mkdirSync(state, { mode: 0o700 });
let bytes = 0; for (let i = 0; i < N; i++) { const d = join(folder, `part-${Math.floor(i / each / 1000)}`, `d${Math.floor(i / each)}`); if (i % each === 0) mkdirSync(d, { recursive: true }); const t = `file ${i} ${"x".repeat((i * 37) % 900)}\n`; writeFileSync(join(d, `a-file-with-a-name-${i}.txt`), t); bytes += t.length; }
console.log(`${N} files, ${each} in a folder, ${(bytes / 1e6).toFixed(0)} MB; ${cpus()[0]?.model ?? "?"}, ${availableParallelism()} cores, ${(totalmem() / 2 ** 30).toFixed(0)} GB of memory; bun ${Bun.version}`);
const store = await startStore(join(root, "store")), site = startSite(store), v = await store.volume(), rows = {};
const one = async (step, j = {}) => {
  const p = Bun.spawn([process.execPath, new URL(import.meta.url).pathname, "one", JSON.stringify({ step, site: site.url, grant: site.give(v), volume: v.volume, folder, state, max, ...j })], { stdout: "pipe", stderr: "inherit" });
  const out = await new Response(p.stdout).text(), code = await p.exited; if (code !== 0) { console.log(`${step} FAILED (${p.signalCode ?? code})`); throw new Error(step); }
  const r = JSON.parse(out), was = rows[step]; rows[step] = was ? { ...r, seconds: was.seconds + r.seconds, peakMB: Math.max(was.peakMB, r.peakMB), turns: (was.turns ?? 1) + 1 } : r;
  console.log(`${step}: ${r.seconds.toFixed(1)} s, ${r.peakMB} MB at most`); return r;
};
let bad = 0; const want = (c, m) => { if (!c) { bad++; console.log(`WRONG: ${m}`); } };
try {
  const l = await one("look"); want(l.files === N && !l.stops, `the look: ${l.files} files, ${l.stops}`);
  let s = await one("save"); for (let n = 0; s.more && n < 500; n++) s = await one("save"); want(s.files === N, `saved: ${s.files}`);
  const c = await one("compare", { version: s.version, id: l.id }); want(c.same && c.files === N, "the comparison: not the same");
  await one("list");
  const to = join(root, "back"), b = await one("back", { version: s.version, to }); want(b.files === N, `back: ${b.files}`);
  want((await one("compare", { version: s.version, folder: to })).same, "what came back isn't the same");
  console.log(JSON.stringify({ files: N, each, bytes, cpu: cpus()[0]?.model, memory: totalmem(), bun: Bun.version, rows }));
  console.log(bad ? `${bad} WRONG` : "all of it was put away and came back");
} catch (e) { bad++; console.log(`stopped at: ${e.message}`); } finally { site.stop(); store.stop(); }
process.exit(bad ? 1 : 0);
