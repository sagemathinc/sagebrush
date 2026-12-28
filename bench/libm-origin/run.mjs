// Fetches the published files, builds them and ours, and compares the results bit for bit (README.md).
//   node bench/libm-origin/run.mjs [--n COUNT] [--all-floats] [--only NAME,...] [--no-rust] [--work FOLDER]
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as nodeModule from "node:module";
import { ARM_BUILDS, ARM_FILES, BSD_FLAGS, ROWS, SOURCES, SUN_FILES, SUN_FLAGS } from "./functions.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../..");
const { values: opt } = parseArgs({
  options: {
    n: { type: "string", default: "1000000" }, "all-floats": { type: "boolean", default: false },
    only: { type: "string" }, "no-rust": { type: "boolean", default: false }, work: { type: "string" },
  },
});
const stop = (why) => { console.error("libm-origin: " + why); process.exit(2); };
const N = Number(opt.n);
if (!Number.isSafeInteger(N) || N < 10000) stop("--n must be a whole number, at least 10000");
const only = opt.only?.split(",");
for (const id of only ?? []) if (!ROWS.some((r) => r.id === id)) stop(`no row ${id}; there are ${ROWS.map((r) => r.id).join(", ")}`);
const rows = ROWS.filter((r) => (!only || only.includes(r.id)) && !(opt["no-rust"] && r.rust));
if (!rows.length) stop("nothing to compare");

if (process.platform !== "linux" || process.arch !== "x64") stop("needs Linux on x86-64");
if (!/\bfma\b/.test(readFileSync("/proc/cpuinfo", "utf8"))) stop("this processor has no fused multiply-add");
if (!nodeModule.registerHooks || !process.features.typescript) stop("needs a newer Node, one that runs TypeScript (22.18 or 24)");

const work = resolve(opt.work ?? join(here, "work"));
mkdirSync(work, { recursive: true });
function tool(name, args, options = {}) {
  try {
    return execFileSync(name, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options });
  } catch (e) {
    return stop(e.code === "ENOENT" ? `${name} is not installed` : `${name} ${args.join(" ")} failed`);
  }
}

// ---- 1. the published files
for (const { dir, name, url, sha256 } of SOURCES) {
  const path = join(work, dir, name), sum = (data) => createHash("sha256").update(data).digest("hex");
  if (existsSync(path) && sum(readFileSync(path)) === sha256) continue;
  let data;
  try {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`status ${answer.status}`);
    data = Buffer.from(await answer.arrayBuffer());
  } catch (e) { stop(`cannot fetch ${url}: ${e.message}`); }
  if (sum(data) !== sha256) stop(`${url} has another SHA-256 than functions.mjs says`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}
console.log(`${SOURCES.length} published files, SHA-256 as expected`);

// ---- 2. the builds
const inWork = (...p) => join(work, ...p), arm = ["-I" + inWork("arm/include"), "-I" + inWork("arm")];
mkdirSync(inWork("build"), { recursive: true });
const objects = [];
for (const [build, flags] of Object.entries(ARM_BUILDS)) for (const f of ARM_FILES) {
  const o = inWork("build", `${build}.${f}.o`);
  tool("gcc", [...flags, ...arm, "-c", "-o", o, inWork("arm", f + ".c")]);
  tool("objcopy", [`--prefix-symbols=${build}_`, o]);
  objects.push(o);
}
for (const [build, flags] of Object.entries(ARM_BUILDS)) for (const f of SUN_FILES) {
  const o = inWork("build", `${build}.${f}.o`);
  tool("gcc", [...flags, ...SUN_FLAGS, "-c", "-o", o, inWork("sun", f + ".c")]);
  // __ieee754_exp and __ieee754_log are asked for by that name, which Arm's objects also have
  tool("objcopy", [`--prefix-symbols=${build}_`, o]);
  objects.push(o);
}
for (const f of ["netbsd", "openbsd", "newlib"]) {
  const o = inWork("build", `${f}.o`);
  tool("gcc", [...BSD_FLAGS, "-I" + join(here, "shim"), "-DDEF_STD(x)=struct unused_", "-c", "-o", o, inWork("bsd", f + ".c")]);
  tool("objcopy", ["--redefine-sym", `log1pf=${f}_log1pf`, o]);
  objects.push(o);
}
// (without the system's math library: a call into it would not link)
const NO_LIBM = ["-nodefaultlibs", "-lc"];
const check = inWork("build/check");
tool("gcc", ["-O2", "-o", check, join(here, "check.c"), ...objects, ...NO_LIBM]);
const printer = inWork("build/tables");
tool("gcc", ["-O2", ...arm, "-o", printer, join(here, "tables.c"),
  ...ARM_FILES.filter((f) => f.endsWith("_data")).map((f) => inWork("arm", f + ".c")), ...NO_LIBM]);
writeFileSync(inWork("tables.txt"), tool(printer, []));
console.log(tool("gcc", ["--version"]).split("\n")[0]);

if (rows.some((r) => r.rust)) {
  const buffers = `#![allow(dead_code)]
static mut INPUT: [f64; 131072] = [0.0; 131072];
static mut OUTPUT: [f64; 65536] = [0.0; 65536];
static mut TABLES: [f64; 1024] = [0.0; 1024];
#[no_mangle] pub extern "C" fn input() -> *const f64 { &raw const INPUT as _ }
#[no_mangle] pub extern "C" fn output() -> *const f64 { &raw const OUTPUT as _ }
#[no_mangle] pub extern "C" fn tables() -> *const f64 { &raw const TABLES as _ }
`;
  const from = (path, name) => `#[path = ${JSON.stringify(join(root, path))}]\nmod ${name};\n`;
  writeFileSync(inWork("build/kernel.rs"), buffers + from("kernels/src/libm.rs", "libm") +
    `#[no_mangle] pub unsafe extern "C" fn vlog1p(x: *const f64, y: *mut f64, n: usize, _: *const f64) { for i in 0..n { *y.add(i) = libm::log1p(*x.add(i)); } }
`);
  writeFileSync(inWork("build/engine.rs"), buffers + from("engine/glibm/src/lib.rs", "ours") +
    `#[no_mangle] pub extern "C" fn log(n: usize) { unsafe { for i in 0..n { OUTPUT[i] = ours::log(INPUT[i]); } } }
#[no_mangle] pub extern "C" fn pow(n: usize) { unsafe { for i in 0..n { OUTPUT[i] = ours::pow(INPUT[2 * i], INPUT[2 * i + 1]); } } }
`);
  // (in engine/, so that rustup takes the version that engine/rust-toolchain.toml names)
  const rustc = (source, name, ...more) => tool("rustc", ["--edition", "2021", "--crate-type", "cdylib", "--target",
    "wasm32-unknown-unknown", "-C", "opt-level=3", "-C", "panic=abort", "-A", "warnings", ...more, "-o", inWork(name + ".wasm"),
    inWork("build", source)], { cwd: join(root, "engine") });
  rustc("kernel.rs", "kernel", "-C", "target-feature=+simd128");
  rustc("kernel.rs", "relaxed", "-C", "target-feature=+simd128,+relaxed-simd", "--cfg", 'feature="relaxed"');
  rustc("engine.rs", "engine");
  console.log(tool("rustc", ["--version"], { cwd: join(root, "engine") }).trim());
}
console.log(`Node ${process.version}, ${cpus()[0]?.model ?? "unknown processor"}\n`);

// ---- 3. the tables
let failed = false;
const quiet = ["--no-warnings", "--max-old-space-size=2000"];
console.log("Tables");
await new Promise((done) => spawn(process.execPath, [...quiet, join(here, "tables.mjs"), work], { stdio: "inherit" })
  .on("close", (code) => { if (code !== 0) failed = true; done(); }));

// ---- 4. the functions
/** ours | check: check's line of JSON */
function compare(ourArgs, checkArgs) {
  const ours = spawn(process.execPath, [...quiet, join(here, "ours.mjs"), ...ourArgs], { stdio: ["ignore", "pipe", "inherit"] });
  const them = spawn(check, checkArgs, { stdio: [ours.stdout, "pipe", "inherit"] });
  ours.stdout.destroy(); // (check holds the pipe's other end now)
  let text = "";
  them.stdout.on("data", (d) => (text += d));
  const end = (p) => new Promise((done) => p.on("close", (code, signal) => done(code ?? signal)).on("error", (e) => done(e.message)));
  return Promise.all([end(ours), end(them)]).then(([a, b]) => {
    if (a !== 0 || b !== 0) throw new Error(`ended with ${a} (ours) and ${b} (check)`);
    return JSON.parse(text);
  });
}
const sum = { count: 0, nans: 0 };
const PART = 10_000_000; // arguments at a time (at most 160 MB on disk)
async function* parts(row) {
  if (row.ranges) {
    const size = row.ranges.reduce((s, [, n]) => s + n, 0);
    const step = opt["all-floats"] || N >= size ? 1 : Math.floor(size / N) | 1; // odd, so that all last bits occur
    for (const [first, n] of row.ranges) yield compare([row.ours, first, Math.ceil(n / step), step], ["sweep", row.fn, first, Math.ceil(n / step), step].map(String));
    if (step > 1) for (const x of row.listed ?? []) yield compare([row.ours, x, 1, 1], ["sweep", row.fn, x, 1, 1].map(String));
    return;
  }
  const file = inWork("arguments");
  for (let left = N, seed = 1; left > 0; left -= PART, seed++) {
    const n = Math.min(PART, left), out = openSync(file, "w");
    tool(check, ["gen", row.fn, String(n), String(seed), row.mode ?? "mix"], { stdio: ["ignore", out, "inherit"] });
    closeSync(out);
    const r = await compare([row.ours, file, work], ["cmp", row.fn, file]);
    if (r.count !== n) throw new Error(`${r.count} arguments in place of ${n}`);
    yield r;
  }
  rmSync(file, { force: true });
}

const NAMES = Object.keys(ARM_BUILDS), out = [], notes = [];
for (const row of rows) {
  const total = { ...sum, by: Object.fromEntries(NAMES.map((b) => [b, { differ: 0, examples: [] }])) };
  const start = Date.now();
  let problem = "";
  try {
    for await (const r of parts(row)) {
      total.count += r.count;
      total.nans += r.nans;
      for (const b of NAMES) { total.by[b].differ += r[b].differ; total.by[b].examples.push(...r[b].examples); }
    }
    if (total.nans > total.count / 2) problem = "most results are NaN: these arguments show nothing";
  } catch (e) { problem = e.message; }
  const bad = total.by[row.same];
  if (bad.differ) problem ||= `${bad.differ} differ`;
  if (problem) {
    failed = true;
    notes.push(`${row.id}: ${problem}`, ...bad.examples.slice(0, 3).map((e) => "    " + e));
  }
  const bsd = row.id.startsWith("log1pf");
  const cell = (b) => (bsd && b !== "plain" ? "" : row.same === b ? `**${total.by[b].differ}**` : String(total.by[b].differ));
  out.push(`| ${row.label} | ${row.file} | ${total.count.toLocaleString("en-US")} | ${NAMES.map(cell).join(" | ")} | ${problem ? "WRONG" : "same bits"} |`);
  console.error(`${row.id}: ${problem || "same bits"} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
}
console.log(`
| Ours | Published | Arguments | \`-O2 -mfma\` | \`-O2\` | \`-O2 -mfma -ffp-contract=off\` | Result |
|---|---|---|---|---|---|---|
${out.join("\n")}

Numbers of results with other bits. Bold: the build that ours must agree with.`);
if (notes.length) console.log("\nWRONG (arguments and results in hexadecimal):\n" + notes.join("\n"));
process.exitCode = failed ? 1 : 0;
