import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// mpmath 1.3.0 (packages/pypi-mpmath) on prime counting and the zeta function: li, Li, riemannr, zetazero and zeta
// on the critical line, at 15 and 30 digits. test/mpmath_zeta_cases.py; its .out is CPython 3.14.10's, with the
// committed package on its path. (Upstream's own suite runs in pypi-tests/mpmath.)
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/mpmath_zeta_cases.py");
const OUT = join(ROOT, "test/mpmath_zeta_cases.out");

test("mpmath interval atan2 encloses principal angles", () => {
  const cases = join(ROOT, "test/mpmath_iv_atan2_cases.py");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), cases], { encoding: "utf8" });
  assert.equal(got.trim(), "12 pinned atan2 rows and 200 random rectangles");
});

test("mpmath 1.3.0: li, Li, riemannr, zetazero and zeta on the critical line, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 40, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `mpmath_zeta_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("mpmath_zeta_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  const live = execFileSync("python3", [CASES], {
    encoding: "utf8",
    // (CPython runs the overlaid package on its python backend: the default, the core, is only Sagebrush's)
    env: { ...process.env, PYTHONPATH: join(ROOT, "packages/pypi-mpmath/py"), SAGEBRUSH_MPMATH_BACKEND: "python", MPMATH_NOGMPY: "1" },
  });
  assert.equal(live, readFileSync(OUT, "utf8"));
});

// NumPy's scalars and arrays in mpmath, and the last bits of its contour derivatives (the B1423 and B1424 audits):
// test/mpmath_numpy_cases.py, its .out CPython 3.14.10's with NumPy 2.5.1. Each row is one of the audits' witnesses
// or a control beside it: the python backend's trigonometric and cosh/sinh cutoffs under the core (libelefun's
// 'sagebrush' branch), NumPy integer scalars into the core's from_man_exp, NumPy scalars where mpmath's conversions
// take CPython's (ctx_mp's 'sagebrush' branch), float() and int() of a NumPy complex scalar, complex64 scalar math in
// float32, only a 0-d array converted to a scalar, and the diagnostics' names (+=, decimal.Decimal, numpy.complex64,
// tuple_iterator, complex()'s %T).
const NP_CASES = join(ROOT, "test/mpmath_numpy_cases.py");
const NP_OUT = join(ROOT, "test/mpmath_numpy_cases.out");

test("mpmath 1.3.0 with NumPy's scalars and arrays, and its contour derivatives' raw values, as CPython 3.14.10 with NumPy 2.5.1", () => {
  const want = readFileSync(NP_OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), NP_CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 250, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `mpmath_numpy_cases.py line ${i + 1}`);
});

test("mpmath_numpy_cases.out is what CPython 3.14.10 with NumPy 2.5.1 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys\ntry:\n import numpy; n = numpy.__version__\nexcept ImportError: n = None\nprint('%d.%d.%d' % sys.version_info[:3], n)"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10 2.5.1") return t.skip(`python3 and NumPy are ${v}, not the recording's 3.14.10 2.5.1`);
  const live = execFileSync("python3", [NP_CASES], {
    encoding: "utf8",
    // (pure-Python mpmath whatever the host has installed: gmpy2 would switch upstream's backend to gmpy, with mpz
    // mantissas and its own cutoffs; and NumPy on its X86_V3 loops, as every other recording)
    env: { ...process.env, PYTHONPATH: join(ROOT, "packages/pypi-mpmath/py"), SAGEBRUSH_MPMATH_BACKEND: "python", MPMATH_NOGMPY: "1", NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR" },
  });
  assert.equal(live, readFileSync(NP_OUT, "utf8"));
});

// Where Sagebrush differs from mpmath 1.3.0 on purpose, pinned both ways: the core's sum is correctly rounded where
// 1.3.0's far-apart shortcut was not (#2399, mpmath/mpmath#1251), which moves eig's and svd's last bits (B1424's
// first finding); a finite complex over an infinite one is 0 in the core (mpmath 1.4.1's mpc_div, engine/mp's
// mpc.rs), so diff with an infinite complex step is 0 (B1423's ninth); the rollback, the python backend, gives
// upstream's 1.3.0 values for both.
test("mpmath's documented divergences from 1.3.0: eig and svd's correctly rounded sums, a finite complex over an infinite one", () => {
  const code = [
    "from mpmath import mp, mpf, mpc, inf",
    "mp.dps = 30",
    "a = 2**40; b = mpf(2)**-50",
    "print(mp.eig(mp.matrix([[a,1,0,0],[0,a,1,0],[0,0,a,1],[b,0,0,a]]), right=False)[0]._mpc_)",
    "z = mp.mpc('0.013','-7e-19'); w = mp.mpc('-5e-16','-11e20')",
    "print(mp.svd(mp.matrix([[z,w],[z,0]]))[0][0,0].real._mpf_)",
    "mp.dps = 15",
    "print(mp.diff(lambda x: 1j, 0, h=mpc(inf)))",
  ].join("\n");
  const run = (backend: string) => execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8", env: { ...process.env, SAGEBRUSH_MPMATH_BACKEND: backend } });
  assert.equal(run("sagebrush"), [
    "((0, 5070602400912917605986812878749, -62, 103), (0, 3585457327479102055063919008511, -114, 102))",
    "(1, 5070602400912917605986812821505, -102, 103)",
    "(0.0 + 0.0j)",
    "",
  ].join("\n"));
  assert.equal(run("python"), [
    "((0, 2535301200456458802993406212713, -61, 101), (0, 1792728664600280346127482785007, -113, 101))",
    "(1, 1, 0, 1)",
    "(nan + nanj)",
    "",
  ].join("\n"));
});

// The correctly rounded trig ruling (Sagebrush's math.sin/cos are correctly rounded, kept over glibc's by
// @sagebrush's ruling; crmath.ts): fp.diff's contour quadrature sums those values, so its last bits differ from
// CPython's glibc-based ones (B1423's fourth finding). Pinned so that a change to the trig kernels shows here.
test("mpmath fp.diff by contour quadrature uses the correctly rounded trig ruling's sin and cos", () => {
  const code = "from mpmath import fp\nprint(fp.diff(fp.exp, 0, method='quad'))";
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });
  assert.equal(out, "(0.9999999999999989+9.52839817187792e-17j)\n");
});

// pypi-tests/mpmath is the pinned listing of upstream's suite, but its per-PR gate is bench/mpmath/compare.py (CI's
// numeric group; SOURCE.json's "gate"; @sagebrush's ruling, Nov 9). So that the two can't drift apart: CI must
// still run compare.py over the same mpmath release, compare.py must still run every test_*.py of mpmath's own
// tests, and those must be the files pypi-tests/mpmath pins, byte for byte.
test("bench/mpmath runs the very suite pypi-tests/mpmath pins, over the shipped release", async () => {
  const { createHash } = await import("node:crypto");
  const { readdirSync } = await import("node:fs");
  const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
  const src = JSON.parse(readFileSync(join(ROOT, "pypi-tests/mpmath/SOURCE.json"), "utf8"));
  const pkg = JSON.parse(readFileSync(join(ROOT, "packages/pypi-mpmath/sagebrush.json"), "utf8"));
  assert.deepEqual(src.gate?.runner, "bench/mpmath/compare.py", "SOURCE.json names compare.py as the gate");
  assert.equal(src.version, pkg.version, "the pinned suite is the shipped release's");
  // (CI: the numeric group installs that release for CPython and runs compare.py over it, whole)
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  assert.ok(new RegExp(`pip install [^\\n]*\\bmpmath==${src.version.replace(/\./g, "\\.")}\\b`).test(ci), `CI installs mpmath==${src.version}`);
  const numeric = /numeric\)\n([\s\S]*?);;/.exec(ci);
  assert.ok(numeric, "CI has the numeric mode group");
  // (in the modes job's one step, each command through its group helper: the CI capacity ruling, Nov 22 2026)
  assert.match(numeric![1], /^\s*group mpmath-compare python3 bench\/mpmath\/compare\.py -j "\$SAGEBRUSH_CPUS" \|\| rc=\$\?\s*$/m, "the numeric group runs compare.py, every module");
  // (compare.py: the installed mpmath's tests, every test_*.py, discovered, not listed)
  const cmp = readFileSync(join(ROOT, "bench/mpmath/compare.py"), "utf8");
  assert.ok(cmp.includes('shutil.copytree(os.path.dirname(mpmath.__file__), os.path.join(work, "mpmath")'), "compare.py runs the installed mpmath");
  assert.ok(cmp.includes('mods = sorted(f[:-3] for f in os.listdir(os.path.join(work, "mpmath", "tests")) if f.startswith("test_") and f.endswith(".py"))'), "compare.py runs every test_*.py");
  // (the shipped wheel's tests, the files CI's pip installs: exactly the pinned ones)
  const shipped = join(ROOT, "packages/pypi-mpmath/py/mpmath/tests");
  const tests = readdirSync(shipped).filter((f) => f.startsWith("test_") && f.endsWith(".py")).sort();
  assert.deepEqual(Object.keys(src.files).sort(), tests, "pypi-tests/mpmath pins every test_*.py the release ships");
  for (const f of tests) assert.equal(src.files[f], sha(join(shipped, f)), `${f} is the shipped file`);
  assert.equal(pkg.files[`py/mpmath/tests/${tests[0]}`], src.files[tests[0]], "and the package's own record agrees");
});

// The Core API records a registry package's modules only as its sagebrush.json declares them (python.modules),
// not every submodule the introspection reaches; what was already recorded stays (scripts/core-api-surface.mjs,
// undeclared(); @sagebrush's ruling, Nov 9). So mpmath is recorded as `mpmath` alone, and the packages recorded
// before keep their entries byte for byte (their hash below is master 2614c7ad's, but for the inherited `args`
// descriptor every exception class gained at level 74, scipy.io's MatReadError's too).
test("Core API: a registry package's undeclared submodules aren't recorded; earlier packages' records are unchanged", async () => {
  const { createHash } = await import("node:crypto");
  const api = JSON.parse(readFileSync(join(ROOT, "core-api-surface.json"), "utf8"));
  const reg = JSON.parse(readFileSync(join(ROOT, "packages/registry.json"), "utf8"));
  assert.ok(api.modules.mpmath, "mpmath, which pypi-mpmath declares, is recorded");
  assert.deepEqual(Object.keys(api.modules).filter((k) => k.startsWith("mpmath.")), [], "none of its undeclared submodules (mpmath.ctx_mp, mpmath.libmp, ...)");
  const roots = Object.keys(reg.modules).filter((m) => m !== "mpmath");
  const keys = Object.keys(api.modules).filter((k) => roots.some((r) => k === r || k.startsWith(r + "."))).sort();
  assert.deepEqual(keys, ["scipy.io", "scipy.io.matlab", "sortedcontainers", "sortedcontainers.sorteddict", "sortedcontainers.sortedlist", "sortedcontainers.sortedset", "tabulate"]);
  const h = createHash("sha256").update(JSON.stringify(keys.map((k) => [k, api.modules[k]]))).digest("hex");
  assert.equal(h, "2275c9889ccfaed2d0ffceeb5d24ea8e207b4c3e71743aad4ace47057188923a", "their recorded entries, byte for byte");
});
