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
//   - its files are exactly LAZY_LIB's;
//   - each keyed family (LAZY_FAMILIES and LIB_FAMILIES, design/rill.md and design/sprig-mvp.md §6.3) is its own
//     blob: a Python start decodes none, every other mode's first start exactly the families named here (a later one,
//     its compiled modules kept, none), and the eager blob is empty, so that a
//     new library file costs no start anything; a family's files are exactly its own, in no other blob;
//   - what each first start unpacks is at most so many kB;
//   - no start unpacks the function catalog (catalog.gen.js), and its first read does, once.
//   node web/test-cli-lazy-lib.mjs [bundle]      (default build/cli/pyjs.cjs)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const bundle = resolve(process.argv[2] ?? fileURLToPath(new URL("../build/cli/pyjs.cjs", import.meta.url)));
const { LAZY_LIB, isLazyLib, LAZY_FAMILIES, familyOf } = await import(new URL("../scripts/lazy-lib.mjs", import.meta.url).href);
const dir = mkdtempSync(join(tmpdir(), "sb-lazylib-"));
const fails = [];
const check = (ok, what) => {
  console.log((ok ? "ok   " : "FAIL ") + what);
  if (!ok) fails.push(what);
};
// (the preload: each gunzip's output kept as the lazy one when it names pathlib's package and not sage_all, counted;
// every library blob's names, in order, the eager one's first, written at exit)
const preload = join(dir, "count.cjs");
writeFileSync(preload, `
const zlib = require("zlib");
const fs = require("fs");
const orig = zlib.gunzipSync;
const seen = { blobs: [], bytes: 0, catalog: 0, coeffpoly: 0, coeffpolyNames: null, lazy: 0, lazyNames: null, rill: 0, rillNames: null, datasets: 0, datasetsNames: null, dplyr: 0, dplyrNames: null, data: 0, dataNames: null, sprig: 0, sprigNames: null };
zlib.gunzipSync = function (...a) {
  const out = orig.apply(this, a);
  try {
    const t = Buffer.from(out).toString("utf8");
    if (t.startsWith("{")) { const names = Object.keys(JSON.parse(t)); if (names.every((n) => n.endsWith(".py"))) { seen.blobs.push(names); if (names.length) seen.bytes += a[0].length; } }
    if (t.startsWith('{"') && t.includes('"groups":{') && t.includes('"missing":[')) { const c = JSON.parse(t); if (c.python?.groups !== undefined) seen.catalog++; }
    if (t.startsWith("{") && t.includes('"pathlib/__init__.py":') && !t.includes('"sage_all.py":')) { seen.lazy++; seen.lazyNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_magma_coeffpoly.py":')) { seen.coeffpoly++; seen.coeffpolyNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/__init__.py":')) { seen.rill++; seen.rillNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/datasets.py":')) { seen.datasets++; seen.datasetsNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/dplyr/__init__.py":')) { seen.dplyr++; seen.dplyrNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_rill/data/__init__.py":')) { seen.data++; seen.dataNames = Object.keys(JSON.parse(t)); }
    else if (t.startsWith("{") && t.includes('"_sprig/__init__.py":')) { seen.sprig++; seen.sprigNames = Object.keys(JSON.parse(t)); }
  } catch {}
  return out;
};
process.on("exit", () => fs.writeFileSync(process.env.SB_LAZY_COUNT, JSON.stringify(seen)));
`);
// The keyed families decoded, sorted (a blob that isn't one whole family shows as "?").
const familiesOf = (seen) => seen.blobs.slice(1).filter((names) => !names.some(isLazyLib)).map((names) => { const f = new Set(names.map(familyOf)); return f.size === 1 ? [...f][0] : "?"; }).sort().join(" ");
// (without the cache of compiled modules, so that each run reads the sources it loads; with `cache`, a folder for it)
const run = (args, input = undefined, cache = undefined) => {
  const out = join(dir, "seen.json");
  rmSync(out, { force: true });
  const stdout = execFileSync(process.execPath, ["--require", preload, bundle, ...args], { cwd: dir, encoding: "utf8", input, env: { ...process.env, SB_LAZY_COUNT: out, SAGEBRUSH_NO_COMPILE_CACHE: cache === undefined ? "1" : "", ...(cache === undefined ? {} : { XDG_CACHE_HOME: cache }) }, timeout: 300000 });
  return { stdout, seen: JSON.parse(readFileSync(out, "utf8")) };
};

// (the bundle in ASCII, scripts/ascii-source.mjs: with one character above U+00FF, V8 holds all of it twice as wide)
check(!readFileSync(bundle).some((b) => b > 127), "the bundle is ASCII");

try {
  writeFileSync(join(dir, "prog.py"), "print('file')\n");
  writeFileSync(join(dir, "modx.py"), "print('module')\n");
  // (kB: at most this much of the library, gzipped, unpacked and read at every such start until its
  // compiled modules are kept: each release's first one, and every one without a cache.  Bytes and not milliseconds:
  // the same on every machine.  About a quarter above the 775, 999 and 801 of Dec 26 2026, when the Sage start's had grown by 29 % in
  // a week.  Over it: move what the start doesn't read to the mode's "-more" family, scripts/lazy-lib.mjs, or raise the
  // number here and say in the pull request what these starts now pay for)
  const starts = [
    ["-c", ["-c", "print('c')"], "c", "", 0],
    ["a .py file", ["prog.py"], "file", "", 0],
    ["-m", ["-m", "modx"], "module", "", 0],
    ["the REPL", [], null, "", 0, "1 + 1\n"],
    ["--sage", ["--sage", "-c", "print(2^3)"], "8", "base sage", 960],
    ["--magma", ["--magma", "-c", "print 2^3;"], "8", "base magma sage", 1240],
    ["--matlab", ["--matlab", "-c", "disp(2^3)"], "8", "base matlab numpy special", 1000],
  ];
  const inBudget = (what, r, most) => check(r.seen.bytes <= most * 1024, `${what}: unpacks ${r.seen.bytes} bytes of the library, gzipped (at most ${most} kB, ${most * 1024})`);
  for (const [what, args, want, families, most, input] of starts) {
    const r = run(args, input);
    check(familiesOf(r.seen) === families, `${what}: decodes ${families || "no family"} (${familiesOf(r.seen)}): a family more here makes every such start slower, scripts/lazy-lib.mjs`);
    inBudget(what, r, most);
    check(want === null || r.stdout.trim().split("\n").pop() === want, `${what}: runs (${JSON.stringify(r.stdout.trim().slice(-40))})`);
    check(r.seen.coeffpoly === 0, `${what}: magma-more decoded 0 times at startup (${r.seen.coeffpoly})`);
    check(r.seen.lazy === 0, `${what}: the lazy library decoded 0 times at startup (${r.seen.lazy})`);
    check(r.seen.rill === 0, `${what}: Rill's family decoded 0 times (${r.seen.rill})`);
    check(r.seen.datasets === 0, `${what}: Rill's dataset family decoded 0 times (${r.seen.datasets})`);
    check(r.seen.sprig === 0, `${what}: Sprig's family decoded 0 times (${r.seen.sprig})`);
    check(r.seen.catalog === 0, `${what}: the function catalog unpacked 0 times (${r.seen.catalog})`);
  }
  // (the first start with a cache, an empty one of its own: no more than without. A later one, its modules compiled and
  // kept: no source is read, so no blob is unpacked at all; a traceback through the library still shows its lines,
  // which unpacks them then)
  for (const [i, [what, args, want, families, most, input]] of starts.entries()) {
    const own = join(dir, `cache-${i}`), first = run(args, input, own), again = run(args, input, own);
    check(familiesOf(first.seen) === families, `${what}, an empty cache: decodes ${families || "no family"} (${familiesOf(first.seen)})`);
    inBudget(`${what}, an empty cache`, first, most);
    check(again.stdout === first.stdout && (want === null || again.stdout.trim().split("\n").pop() === want) && again.seen.blobs.slice(1).length === 0, `${what} again: no blob unpacked (${JSON.stringify(again.stdout.trim().slice(-40))}, ${familiesOf(again.seen)})`);
  }
  // (the function catalog, src/lib-embed.ts installEmbeddedText: unpacked once, by the first thing that reads it)
  const cat = run(["-c", "import sys, json; a = sys._sagebrush_catalog; print(a is sys._sagebrush_catalog, 'python' in json.loads(a))"]);
  check(cat.stdout === "True True\n" && cat.seen.catalog === 1, `the function catalog: unpacked once, at its first read (${JSON.stringify(cat.stdout)}, ${cat.seen.catalog})`);
  const cache = join(dir, "cache");
  const trace = "import traceback, json\ntry: json.loads('{')\nexcept ValueError: print(traceback.format_exc())";
  const [first, again] = [run(["-c", trace], undefined, cache), run(["-c", trace], undefined, cache)];
  check(first.stdout === again.stdout && /return _default_decoder|raise JSONDecodeError/.test(again.stdout), `a traceback through a kept module shows its lines, as the first (${JSON.stringify(again.stdout.trim().slice(-160))})`);
  // Both signatures in one session, with the parent and element checks from Magma 2.18-5.
  const poly = run(["--magma", "-c", "R<y> := PolynomialRing(Integers()); b := Polynomial(R,[1]); A := Parent(b); b eq 1; b in A; A!b; Polynomial([1,2]);"]);
  check(poly.stdout === "true\ntrue\n1\n2*y + 1\n" && poly.seen.coeffpoly === 1,
    `Polynomial: both signatures decode the module once (${JSON.stringify(poly.stdout)}, ${poly.seen.coeffpoly})`);
  // (the family is exactly LAZY_FAMILIES["magma-more"]: the Polynomial module and the other Magma modules loaded on use)
  check(JSON.stringify([...poly.seen.coeffpolyNames].sort()) === JSON.stringify([...LAZY_FAMILIES["magma-more"]].sort())
      && poly.seen.coeffpolyNames.includes("_magma_coeffpoly.py"),
    `magma-more contains exactly its family's modules (${JSON.stringify(poly.seen.coeffpolyNames)})`);
  const groups = run(["--magma", "-c", "A := AbelianGroup([4,6]); B,g := quo<A|2*A.1>; print #B, Order(g(A.1)), Order(g(A.2));"]);
  check(groups.stdout === "12 2 6\n" && groups.seen.coeffpoly === 1,
    `AbelianGroup and quo decode magma-more once (${JSON.stringify(groups.stdout)}, ${groups.seen.coeffpoly})`);
  // (the Rill start, hidden until A1.7: decodes its own family once, and not pathlib's)
  const rill = run(["--rill", "-c", "1"]);
  check(rill.stdout === "[1] 1\n", `--rill: runs (${JSON.stringify(rill.stdout)})`);
  check(rill.seen.rill === 1 && rill.seen.lazy === 0 && rill.seen.sprig === 0, `--rill: Rill's family decoded once, pathlib's and Sprig's 0 times (${rill.seen.rill}, ${rill.seen.lazy}, ${rill.seen.sprig})`);
  check(familiesOf(rill.seen) === "base rill", `--rill: decodes base rill (${familiesOf(rill.seen)})`);
  const rillNames = rill.seen.rillNames ?? [];
  check(rillNames.length > 0 && rillNames.every((n) => familyOf(n) === "rill"), `Rill's blob holds only its family's files (${rillNames.length}: ${rillNames.join(", ")})`);
  check(rill.seen.datasets === 0 && !rillNames.includes("_rill/datasets.py"), "Rill starts without decoding the dataset family");
  check(rill.seen.dplyr === 0 && !rillNames.some((n) => n.startsWith("_rill/dplyr/") || n === "_rill/tibble.py"), "Rill starts without decoding the dplyr family");
  check(!rillNames.includes("_rill/adapt.py") && !rillNames.some((n) => /^_rill\/parts\/(?!names\/)[^/]+\//.test(n)), "Rill's blob holds no part of Rill's, nor what they share");
  check(rill.seen.data === 0 && !rillNames.some((n) => n.startsWith("_rill/data/")), "Rill starts without decoding the rill-data family");
  // (a stored dataset decodes the rill-data family once; a second set decodes nothing more)
  const data = run(["--rill", "-c", "swiss$Fertility[1]; nrow(trees)"]);
  check(data.stdout === "[1] 80.2\n[1] 31\n" && data.seen.data === 1 && (data.seen.dataNames ?? []).every((n) => familyOf(n) === "rill-data"),
    `swiss and trees: run and decode the rill-data family once (${JSON.stringify(data.stdout)}, ${data.seen.data})`);
  // (library(dplyr) decodes the rill-dplyr family once; a second library() and the verbs decode nothing more)
  const dplyr = run(["--rill", "-c", "suppressPackageStartupMessages(library(dplyr)); library(tibble); nrow(filter(data.frame(x = 1:3), x > 1))"]);
  check(dplyr.stdout === "[1] 2\n" && dplyr.seen.dplyr === 1 && dplyr.seen.rill === 1 && (dplyr.seen.dplyrNames ?? []).includes("_rill/tibble.py") &&
    (dplyr.seen.dplyrNames ?? []).every((n) => familyOf(n) === "rill-dplyr"),
    `library(dplyr): runs and decodes the rill-dplyr family once (${JSON.stringify(dplyr.stdout)}, ${dplyr.seen.dplyr}: ${(dplyr.seen.dplyrNames ?? []).join(", ")})`);
  const datasetImport = run(["-c", "import _rill.datasets; import _rill.datasets; print('datasets')"]);
  check(datasetImport.stdout.trim() === "datasets" && datasetImport.seen.datasets === 1 &&
    JSON.stringify(datasetImport.seen.datasetsNames) === JSON.stringify(["_rill/datasets.py", "_rill/graphics.py", "_rill/kernels.py", "_rill/packed.py"]),
    "the rill-more family contains datasets.py, graphics.py, kernels.py and packed.py and decodes once on import: " + JSON.stringify(datasetImport.seen.datasetsNames));
  // (the Sprig start, hidden until S1.4: decodes its own family once, and not pathlib's or Rill's)
  const sprig = run(["--sprig", "-c", "1"]);
  check(sprig.stdout === "1\n", `--sprig: runs (${JSON.stringify(sprig.stdout)})`);
  check(sprig.seen.sprig === 1 && sprig.seen.lazy === 0 && sprig.seen.rill === 0, `--sprig: Sprig's family decoded once, pathlib's and Rill's 0 times (${sprig.seen.sprig}, ${sprig.seen.lazy}, ${sprig.seen.rill})`);
  check(familiesOf(sprig.seen) === "base sprig", `--sprig: decodes base sprig (${familiesOf(sprig.seen)})`);
  const sprigNames = sprig.seen.sprigNames ?? [];
  check(sprigNames.length > 0 && sprigNames.every((n) => familyOf(n) === "sprig"), `Sprig's blob holds only its family's files (${sprigNames.length}: ${sprigNames.join(", ")})`);
  check(JSON.stringify(Object.keys(LAZY_FAMILIES)) === JSON.stringify(["packs", "magma-more", "magma-everyday", "magma-groups", "magma-curves", "magma-universe", "rill-more", "rill-dplyr", "rill-data", "rill-adapt", "rill", "sprig"]), `the keyed families are the ones with files: ${Object.keys(LAZY_FAMILIES).join(", ")}`);
  const one = run(["-c", "import pathlib; print(pathlib.Path('x').suffix == '')"]);
  check(one.stdout.trim() === "True" && one.seen.lazy === 1, `import pathlib: works, the lazy library decoded exactly once (${one.seen.lazy})`);
  const all = run(["-c", "import pathlib, glob, fnmatch, stat, ntpath, errno, genericpath, os; list(os.scandir('.')); list(os.walk('.')); import pathlib._os; print('all')"]);
  check(all.stdout.trim() === "all" && all.seen.lazy === 1, `every lazy module and os's lazy part: still exactly once (${all.seen.lazy})`);
  const names = all.seen.lazyNames ?? [];
  check(names.length > 0 && names.every((n) => isLazyLib(n)), `the lazy blob holds only LAZY_LIB's files (${names.length}: ${names.join(", ")})`);
  check(LAZY_LIB.every((e) => names.some((n) => (e.endsWith("/") ? n.startsWith(e) : n === e))), `…and every LAZY_LIB entry is in it (${LAZY_LIB.join(", ")})`);
  const eager = all.seen.blobs[0];
  check(eager !== undefined && eager.length === 0, `the eager blob is empty: every file is in a blob read on use (${eager?.length} files)`);
  check(!names.some((n) => familyOf(n) !== null), `no keyed family's file is in pathlib's blob`);
  // (a library's import decodes its own family and those it uses; together with the starts above and "rest", each
  // family's blob is read once, and holds exactly its family's files)
  const libFiles = Object.keys((await import(new URL("../scripts/build-id.mjs", import.meta.url).href)).libFiles(fileURLToPath(new URL("..", import.meta.url))));
  const imports = [
    ["numpy", "import numpy", "base numpy"],
    ["scipy.stats", "import scipy.stats", "base numpy rest scipy special"],
    ["sympy", "import sympy", "base sage sympy"],
    ["matplotlib.pyplot", "import matplotlib.pyplot", "base matplotlib rest"],
    ["one file of every family", `import json, sys; L = json.loads(${JSON.stringify(JSON.stringify([...new Set(libFiles.map((n) => familyOf(n)))].filter((f) => f !== null).map((f) => libFiles.find((n) => familyOf(n) === f))))}); print(sum(sys._sagebrush_lib_file(n) is not None for n in L) == len(L))`, null],
  ];
  for (const [what, code, families] of imports) {
    const r = run(["-c", code]);
    if (families !== null) { check(familiesOf(r.seen) === families, `import ${what}: decodes ${families} (${familiesOf(r.seen)})`); continue; }
    const want = [...new Set(libFiles.map((n) => familyOf(n)))].filter((f) => f !== null);
    check(r.stdout.trim() === "True" && familiesOf(r.seen) === want.sort().join(" "), `${what}: each blob decoded once (${JSON.stringify(r.stdout.trim())}, ${familiesOf(r.seen)})`);
    const got = r.seen.blobs.flat().sort().join(), all = libFiles.filter((n) => familyOf(n) !== null).sort().join();
    check(got === all, `${what}: the blobs hold exactly the library's files but pathlib's, each in one blob`);
  }
} catch (e) {
  check(false, "the test ran: " + String(e?.stack ?? e).slice(0, 400));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails.length ? `${fails.length} failed` : "all passed");
process.exit(fails.length ? 1 : 0);
