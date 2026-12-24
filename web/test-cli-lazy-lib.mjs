// ci: checks.3 order=12 -- build/cli/pyjs.cjs
// The CLI's lazily embedded library (P3a design note, accepted Nov 7; scripts/lazy-lib.mjs, src/lib-embed.ts): the
// files LAZY_LIB lists are a second gzip blob in the bundle, decoded the first time one of them is read, never at
// startup. Counted from outside, with nothing added to the runtime: a --require preload wraps zlib.gunzipSync (the
// decoder lib-embed.ts calls through the zlib module) and counts the decodes whose output is the lazy blob's JSON
// (its own files' names, and none of the eager library's), reported at exit. Checked (the hardening review's and the hardening review's
// requirements on the design):
//   - every CLI start path decodes it 0 times: -c, a .py file, -m, the REPL, --sage, --magma, --matlab;
//   - importing pathlib decodes it exactly once, and pathlib, glob, fnmatch, stat, ntpath, errno and os's lazy part
//     (os.walk, os.scandir) together still once;
//   - its files are exactly LAZY_LIB's, and none of them is in the eager blob;
//   - each keyed family (LAZY_FAMILIES: Magma's, Rill's and Sprig's, design/rill.md and design/sprig-mvp.md §6.3) is its own
//     blob: no other mode's start decodes it, the Rill start decodes only Rill's and the Sprig start only Sprig's (and
//     neither pathlib's), and its files are exactly the family's, in no other blob.
//   node web/test-cli-lazy-lib.mjs [bundle]      (default build/cli/pyjs.cjs)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const bundle = resolve(process.argv[2] ?? new URL("../build/cli/pyjs.cjs", import.meta.url).pathname);
const { LAZY_LIB, isLazyLib, LAZY_FAMILIES, familyOf } = await import(new URL("../scripts/lazy-lib.mjs", import.meta.url).href);
const dir = mkdtempSync(join(tmpdir(), "sb-lazylib-"));
const fails = [];
const check = (ok, what) => {
  console.log((ok ? "ok   " : "FAIL ") + what);
  if (!ok) fails.push(what);
};
// (the preload: each gunzip's output kept as the lazy one when it names pathlib's package and not sage_all, counted;
// the eager blob's names and the lazy one's written at exit, for the split check)
const preload = join(dir, "count.cjs");
writeFileSync(preload, `
const zlib = require("zlib");
const fs = require("fs");
const orig = zlib.gunzipSync;
const seen = { coeffpoly: 0, coeffpolyNames: null, lazy: 0, lazyNames: null, eagerNames: null, rill: 0, rillNames: null, datasets: 0, datasetsNames: null, dplyr: 0, dplyrNames: null, data: 0, dataNames: null, graphics: 0, graphicsNames: null, plots: 0, plotsNames: null, sprig: 0, sprigNames: null };
zlib.gunzipSync = function (...a) {
  const out = orig.apply(this, a);
  try {
    const t = Buffer.from(out).toString("utf8");
    if (t.startsWith("{") && t.includes('"pathlib/__init__.py":') && !t.includes('"sage_all.py":')) { seen.lazy++; seen.lazyNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_magma_coeffpoly.py":')) { seen.coeffpoly++; seen.coeffpolyNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"sage_all.py":')) seen.eagerNames = Object.keys(JSON.parse(t));
    else if (t.startsWith("{") && t.includes('"_rill/__init__.py":')) { seen.rill++; seen.rillNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/datasets.py":')) { seen.datasets++; seen.datasetsNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/dplyr/__init__.py":')) { seen.dplyr++; seen.dplyrNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/data/__init__.py":')) { seen.data++; seen.dataNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/graphics.py":')) { seen.graphics++; seen.graphicsNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/plots.py":')) { seen.plots++; seen.plotsNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_sprig/__init__.py":')) { seen.sprig++; seen.sprigNames = Object.keys(JSON.parse(t)); }
  } catch {}
  return out;
};
process.on("exit", () => fs.writeFileSync(process.env.SB_LAZY_COUNT, JSON.stringify(seen)));
`);
const run = (args, input = undefined) => {
  const out = join(dir, "seen.json");
  rmSync(out, { force: true });
  const stdout = execFileSync(process.execPath, ["--require", preload, bundle, ...args], { cwd: dir, encoding: "utf8", input, env: { ...process.env, SB_LAZY_COUNT: out }, timeout: 300000 });
  return { stdout, seen: JSON.parse(readFileSync(out, "utf8")) };
};

try {
  writeFileSync(join(dir, "prog.py"), "print('file')\n");
  writeFileSync(join(dir, "modx.py"), "print('module')\n");
  const starts = [
    ["-c", ["-c", "print('c')"], "c"],
    ["a .py file", ["prog.py"], "file"],
    ["-m", ["-m", "modx"], "module"],
    ["the REPL", [], null, "1 + 1\n"],
    ["--sage", ["--sage", "-c", "print(2^3)"], "8"],
    ["--magma", ["--magma", "-c", "print 2^3;"], "8"],
    ["--matlab", ["--matlab", "-c", "disp(2^3)"], "8"],
  ];
  for (const [what, args, want, input] of starts) {
    const r = run(args, input);
    check(want === null || r.stdout.trim().split("\n").pop() === want, `${what}: runs (${JSON.stringify(r.stdout.trim().slice(-40))})`);
    check(r.seen.coeffpoly === 0, `${what}: Polynomial's module decoded 0 times at startup (${r.seen.coeffpoly})`);
    check(r.seen.lazy === 0, `${what}: the lazy library decoded 0 times at startup (${r.seen.lazy})`);
    check(r.seen.rill === 0, `${what}: Rill's family decoded 0 times (${r.seen.rill})`);
    check(r.seen.datasets === 0, `${what}: Rill's dataset family decoded 0 times (${r.seen.datasets})`);
    check(r.seen.sprig === 0, `${what}: Sprig's family decoded 0 times (${r.seen.sprig})`);
  }
  // Both signatures in one session, with the parent and element checks from Magma 2.18-5.
  const poly = run(["--magma", "-c", "R<y> := PolynomialRing(Integers()); b := Polynomial(R,[1]); A := Parent(b); b eq 1; b in A; A!b; Polynomial([1,2]);"]);
  check(poly.stdout === "true\ntrue\n1\n2*y + 1\n" && poly.seen.coeffpoly === 1,
    `Polynomial: both signatures decode the module once (${JSON.stringify(poly.stdout)}, ${poly.seen.coeffpoly})`);
  // (the family is exactly LAZY_FAMILIES["magma-more"]: the Polynomial module and the other Magma modules loaded on use)
  check(JSON.stringify([...poly.seen.coeffpolyNames].sort()) === JSON.stringify([...LAZY_FAMILIES["magma-more"]].sort())
      && poly.seen.coeffpolyNames.includes("_magma_coeffpoly.py"),
    `magma-more contains exactly its family's modules (${JSON.stringify(poly.seen.coeffpolyNames)})`);
  // (the Rill start, hidden until A1.7: decodes its own family once, and not pathlib's)
  const rill = run(["--rill", "-c", "1"]);
  check(rill.stdout === "[1] 1\n", `--rill: runs (${JSON.stringify(rill.stdout)})`);
  check(rill.seen.rill === 1 && rill.seen.lazy === 0 && rill.seen.sprig === 0, `--rill: Rill's family decoded once, pathlib's and Sprig's 0 times (${rill.seen.rill}, ${rill.seen.lazy}, ${rill.seen.sprig})`);
  const rillNames = rill.seen.rillNames ?? [];
  check(rillNames.length > 0 && rillNames.every((n) => familyOf(n) === "rill"), `Rill's blob holds only its family's files (${rillNames.length}: ${rillNames.join(", ")})`);
  check(rill.seen.datasets === 0 && !rillNames.includes("_rill/datasets.py"), "Rill starts without decoding the dataset family");
  check(rill.seen.dplyr === 0 && !rillNames.some((n) => n.startsWith("_rill/dplyr/") || n === "_rill/tibble.py"), "Rill starts without decoding the dplyr family");
  check(rill.seen.data === 0 && !rillNames.some((n) => n.startsWith("_rill/data/")), "Rill starts without decoding the rill-data family");
  // (a stored dataset decodes the rill-data family once; a second set decodes nothing more)
  const data = run(["--rill", "-c", "swiss$Fertility[1]; nrow(trees)"]);
  check(data.stdout === "[1] 80.2\n[1] 31\n" && data.seen.data === 1 && (data.seen.dataNames ?? []).every((n) => familyOf(n) === "rill-data"),
    `swiss and trees: run and decode the rill-data family once (${JSON.stringify(data.stdout)}, ${data.seen.data})`);
  check(rill.seen.graphics === 0 && !rillNames.includes("_rill/graphics.py"), "Rill starts without decoding the rill-graphics family");
  // (the first graphics call decodes the rill-graphics family once, only graphics.py, and not rill-more; a second decodes nothing more)
  const graphics = run(["--rill", "-c", 'par("mfrow"); par("cex")']);
  check(graphics.stdout === "[1] 1 1\n[1] 1\n" && graphics.seen.graphics === 1 && graphics.seen.datasets === 0 &&
    JSON.stringify(graphics.seen.graphicsNames) === JSON.stringify(["_rill/graphics.py"]),
    `par(): runs and decodes the rill-graphics family once, graphics.py only (${JSON.stringify(graphics.stdout)}, ${graphics.seen.graphics}, rill-more ${graphics.seen.datasets})`);
  check(graphics.seen.plots === 0, "par(): the rill-plots family stays undecoded");
  // (the first legend(), matplot(), plot method or quantile plot decodes rill-plots once, only plots.py; ppoints() draws nothing)
  const plots = run(["--rill", "-c", "ppoints(2); ppoints(1)"]);
  check(plots.stdout === "[1] 0.2777778 0.7222222\n[1] 0.5\n" && plots.seen.plots === 1 && plots.seen.datasets === 0 &&
    JSON.stringify(plots.seen.plotsNames) === JSON.stringify(["_rill/plots.py"]),
    `ppoints(): runs and decodes the rill-plots family once, plots.py only (${JSON.stringify(plots.stdout)}, ${plots.seen.plots}, rill-more ${plots.seen.datasets})`);
  // (library(dplyr) decodes the rill-dplyr family once; a second library() and the verbs decode nothing more)
  const dplyr = run(["--rill", "-c", "suppressPackageStartupMessages(library(dplyr)); library(tibble); nrow(filter(data.frame(x = 1:3), x > 1))"]);
  check(dplyr.stdout === "[1] 2\n" && dplyr.seen.dplyr === 1 && dplyr.seen.rill === 1 && (dplyr.seen.dplyrNames ?? []).includes("_rill/tibble.py") &&
    (dplyr.seen.dplyrNames ?? []).every((n) => familyOf(n) === "rill-dplyr"),
    `library(dplyr): runs and decodes the rill-dplyr family once (${JSON.stringify(dplyr.stdout)}, ${dplyr.seen.dplyr}: ${(dplyr.seen.dplyrNames ?? []).join(", ")})`);
  const datasetImport = run(["-c", "import _rill.datasets; import _rill.datasets; print('datasets')"]);
  check(datasetImport.stdout.trim() === "datasets" && datasetImport.seen.datasets === 1 &&
    JSON.stringify(datasetImport.seen.datasetsNames) === JSON.stringify(["_rill/datasets.py", "_rill/kernels.py", "_rill/packed.py"]),
    "the rill-more family contains datasets.py, kernels.py and packed.py and decodes once on import: " + JSON.stringify(datasetImport.seen.datasetsNames));
  // (the Sprig start, hidden until S1.4: decodes its own family once, and not pathlib's or Rill's)
  const sprig = run(["--sprig", "-c", "1"]);
  check(sprig.stdout === "1\n", `--sprig: runs (${JSON.stringify(sprig.stdout)})`);
  check(sprig.seen.sprig === 1 && sprig.seen.lazy === 0 && sprig.seen.rill === 0, `--sprig: Sprig's family decoded once, pathlib's and Rill's 0 times (${sprig.seen.sprig}, ${sprig.seen.lazy}, ${sprig.seen.rill})`);
  const sprigNames = sprig.seen.sprigNames ?? [];
  check(sprigNames.length > 0 && sprigNames.every((n) => familyOf(n) === "sprig"), `Sprig's blob holds only its family's files (${sprigNames.length}: ${sprigNames.join(", ")})`);
  check(JSON.stringify(Object.keys(LAZY_FAMILIES)) === JSON.stringify(["magma-more", "magma-universe", "rill-more", "rill-dplyr", "rill-data", "rill-graphics", "rill-plots", "rill", "sprig"]), `the keyed families are the ones with files: ${Object.keys(LAZY_FAMILIES).join(", ")}`);
  const one = run(["-c", "import pathlib; print(pathlib.Path('x').suffix == '')"]);
  check(one.stdout.trim() === "True" && one.seen.lazy === 1, `import pathlib: works, the lazy library decoded exactly once (${one.seen.lazy})`);
  const all = run(["-c", "import pathlib, glob, fnmatch, stat, ntpath, errno, genericpath, os; list(os.scandir('.')); list(os.walk('.')); import pathlib._os; print('all')"]);
  check(all.stdout.trim() === "all" && all.seen.lazy === 1, `every lazy module and os's lazy part: still exactly once (${all.seen.lazy})`);
  const names = all.seen.lazyNames ?? [];
  check(names.length > 0 && names.every((n) => isLazyLib(n)), `the lazy blob holds only LAZY_LIB's files (${names.length}: ${names.join(", ")})`);
  check(LAZY_LIB.every((e) => names.some((n) => (e.endsWith("/") ? n.startsWith(e) : n === e))), `…and every LAZY_LIB entry is in it (${LAZY_LIB.join(", ")})`);
  const eager = all.seen.eagerNames ?? [];
  check(eager.length > 100 && !eager.some((n) => isLazyLib(n)), `the eager blob (${eager.length} files) holds none of them`);
  check(!eager.some((n) => familyOf(n) !== null) && !names.some((n) => familyOf(n) !== null), `no keyed family's file is in the eager or pathlib's blob`);
} catch (e) {
  check(false, "the test ran: " + String(e?.stack ?? e).slice(0, 400));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails.length ? `${fails.length} failed` : "all passed");
process.exit(fails.length ? 1 : 0);
