// Times bench/njit/boot.py's variants under several runtimes, each run several times, and prints a Markdown table of
// the medians (microseconds per iteration of the resampling loop) with the host's load.
//
//   node bench/njit/run.mjs [--runs 5] [--reps 20000] [--rt name=command ...]
//
// The default runtimes: CPython (python3, numba if it imports, else the no-op shim), and the CLI bundles
// build/cli/pyjs-master.cjs, build/cli/pyjs-6414.cjs (built from those commits: bench/njit/README.md) and
// build/cli/pyjs.cjs with SAGEBRUSH_NJIT=0 and with the JIT on, these two with this branch's numba package (the package
// set `node scripts/optional-packages.mjs build --out build/pkgnumba numba` makes, or --pkgset FILE): the bundles
// without it run boot.py's no-op shim. A runtime whose file is missing is skipped.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { loadavg, cpus } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const runs = Number(opt("--runs", "5"));
const reps = opt("--reps", "20000");
const variants = (opt("--variants", "py-loop,py-loop-sort,jit-loop,jit-loop-sort")).split(",");
const cli = (f) => join(root, "build", "cli", f);
const setDir = join(root, "build", "pkgnumba", "pkgset");
const pkgset = opt("--pkgset", existsSync(setDir) ? join(setDir, readdirSync(setDir).find((f) => f.endsWith(".json")) ?? "missing.json") : "missing.json");
let rts = [
  { name: "CPython 3.14 + NumPy (no numba)", cmd: ["python3"], file: null, env: {} },
  { name: "master 559929f06b", cmd: ["node", cli("pyjs-master.cjs")], file: cli("pyjs-master.cjs"), env: {} },
  { name: "#6414 alone", cmd: ["node", cli("pyjs-6414.cjs")], file: cli("pyjs-6414.cjs"), env: {} },
  { name: "#6414 + njit, SAGEBRUSH_NJIT=0", cmd: ["node", cli("pyjs.cjs"), "--pkgset", pkgset], file: cli("pyjs.cjs"), env: { SAGEBRUSH_NJIT: "0" } },
  { name: "#6414 + njit", cmd: ["node", cli("pyjs.cjs"), "--pkgset", pkgset], file: cli("pyjs.cjs"), env: {} },
];
const only = opt("--only", null);
if (only !== null) rts = rts.filter((r) => only.split(",").some((o) => r.name.includes(o)));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const loadBefore = loadavg();
const rows = [];
for (const rt of rts) {
  if (rt.file !== null && !existsSync(rt.file)) continue;
  const row = { name: rt.name, cells: [] };
  for (const v of variants) {
    // (the slow ones fewer iterations: the plain-Python insertion sort is ~1 ms an iteration)
    const n = /sort/.test(v) && !/njit$/.test(rt.name) && rt.name !== "#6414 + njit" ? String(Math.max(200, Number(reps) / 50)) : reps;
    const times = [];
    let checksum = null;
    for (let k = 0; k < runs; k++) {
      const p = spawnSync(rt.cmd[0], [...rt.cmd.slice(1), join(here, "boot.py"), v, n, "3"], { encoding: "utf8", env: { ...process.env, ...rt.env } });
      const m = /([\d.]+) us\/iter\s+checksum (\S+)/.exec(p.stdout);
      if (p.status !== 0 || m === null) {
        times.push(NaN);
        process.stderr.write(`${rt.name} ${v}: ${p.stderr.slice(-300)}\n`);
        continue;
      }
      times.push(Number(m[1]));
      checksum = m[2];
    }
    row.cells.push({ v, us: median(times), all: times, n, checksum });
    process.stderr.write(`${rt.name} ${v}: ${times.join(" ")}\n`);
  }
  rows.push(row);
}
const loadAfter = loadavg();
// (every runtime's result for the same variant and iteration count: one checksum)
const sums = new Map();
for (const r of rows) for (const c of r.cells) {
  const k = `${c.v} x${c.n}`;
  if (!sums.has(k)) sums.set(k, new Map());
  sums.get(k).set(r.name, c.checksum);
}
for (const [k, m] of sums) {
  const vals = new Set(m.values());
  console.error(vals.size === 1 ? `checksums ${k}: all ${[...vals][0]}` : `CHECKSUMS DIFFER ${k}: ${JSON.stringify(Object.fromEntries(m))}`);
}
console.log(`| runtime | ${variants.join(" | ")} |`);
console.log(`|---|${variants.map(() => "---:").join("|")}|`);
for (const r of rows) console.log(`| ${r.name} | ${r.cells.map((c) => (Number.isNaN(c.us) ? "failed" : c.us.toFixed(2))).join(" | ")} |`);
console.log("");
console.log(`(microseconds per iteration, the median of ${runs} runs, each the best of 3 timed rounds of ${reps} iterations`
  + ` (the plain-Python sort variants: ${Math.max(200, Number(reps) / 50)}); ${cpus().length} CPUs (${cpus()[0].model.trim()}),`
  + ` load average ${loadBefore.map((x) => x.toFixed(1)).join("/")} before, ${loadAfter.map((x) => x.toFixed(1)).join("/")} after;`
  + ` node ${process.version})`);
