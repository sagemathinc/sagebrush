import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { sampleSkip, slowSkip } from "./slow-tests";

// pint 0.26.2 (packages/pypi-pint) in Sagebrush: test/pint_cases.py, which has the units' common list, scipy.constants,
// temperatures, formats, contexts, NumPy and three programs; and pint's own test suite (pypi-tests/pint), each test
// with the result a CPython 3.14.10 with NumPy 2.5.1 and SciPy 1.18.1 has, but for packages/pypi-pint/known.json.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/pint_cases.py");
const OUT = join(ROOT, "test/pint_cases.out");
const SUITE = join(ROOT, "pypi-tests/pint");
const run = promisify(execFile);

function sameLines(got: string, want: string, what: string) {
  const g = got.split("\n"), w = want.split("\n");
  for (let i = 0; i < Math.max(g.length, w.length); i++) assert.equal(g[i], w[i], `${what} line ${i + 1}`);
}

test("pint 0.26.2 as people use it, as CPython 3.14.10", async () => {
  const { stdout, stderr } = await run(process.execPath, [CLI, CASES], { encoding: "utf8" });
  sameLines(stdout, readFileSync(OUT, "utf8"), "pint_cases.py");
  assert.equal(stderr, "");
});

test("pint_cases.out is what CPython 3.14.10 prints", (t) => {
  const ask = "import sys, numpy, scipy; print('%d.%d.%d' % sys.version_info[:3], numpy.__version__, scipy.__version__)";
  let has = "none with NumPy and SciPy";
  try {
    has = execFileSync("python3", ["-c", ask], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch { /* (no NumPy there) */ }
  if (has !== "3.14.10 2.5.1 1.18.1") return t.skip(`python3 is ${has}, not the recording's 3.14.10, NumPy 2.5.1 and SciPy 1.18.1`);
  const path = ["pint", "flexcache", "flexparser", "platformdirs", "typing-extensions"].map((x) => join(ROOT, `packages/pypi-${x}/py`)).join(":");
  sameLines(execFileSync("python3", [CASES], { encoding: "utf8", env: { ...process.env, PYTHONPATH: path } }), readFileSync(OUT, "utf8"), "CPython's pint_cases.py");
});

// (the units' own common list, where it is: every row of pint_units.txt says what that list says)
const COMMON = join(ROOT, "test/units/cases.txt");
test("pint_units.txt has the units' common list's factors", { skip: existsSync(COMMON) ? false : "test/units/cases.txt isn't here" }, () => {
  const rows = (file: string) => readFileSync(file, "utf8").split("\n").filter((l) => l && !/^[#[]/.test(l)).map((l) => l.split(" | "));
  const factors = new Map(rows(COMMON).map(([a, b, f]) => [`${a} | ${b}`, f]));
  let shared = 0;
  for (const [a, b, f, x, y] of rows(join(ROOT, "test/pint_units.txt"))) {
    const want = factors.get(`${x ?? a} | ${y ?? b}`);
    if (want === undefined) continue;
    shared++;
    assert.equal(f, want, `${a} in ${b}`);
  }
  assert.ok(shared >= 150, `${shared} rows are the common list's`);
});

// ---- pint's own tests: a module's, in a process of its own
const records = (text: string) =>
  text.split("\n").flatMap((l) => {
    const m = /^(test_.*?): (FAIL .*)$/.exec(l) ?? /^(test_.*): (ok|skipped|excluded)$/.exec(l);
    return m ? [[m[1], m[2]] as const] : [];
  });
const known = new Map<string, string>(
  JSON.parse(readFileSync(join(ROOT, "packages/pypi-pint/known.json"), "utf8")).tests.map((x: any) => [x.test, `FAIL ${x.error}: ${x.message}`]),
);
const expected = records(readFileSync(join(SUITE, "expected.out"), "utf8"));
const MODULES = readdirSync(join(SUITE, "upstream")).filter((f) => /^test_.*\.py$/.test(f)).map((f) => f.slice(0, -3)).sort();
const moduleOf = (name: string) => name.split(/[.[]/)[0];

async function upstream(module: string) {
  const want = expected.filter(([n]) => moduleOf(n) === module).map(([n, s]) => `${n}: ${known.get(n) ?? s}`);
  assert.ok(want.length > 0, `expected.out has ${module}'s tests`);
  const { stdout, stderr } = await run(process.execPath, [CLI, join(ROOT, "pypi-tests/harness.py"), SUITE], {
    encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, PYPI_TESTS_ONLY: `${module}.` },
  });
  assert.deepEqual(records(stdout).map(([n, s]) => `${n}: ${s}`), want);
  assert.equal(stderr, "");
}

test("pint's own suite: every module is in expected.out, and every known difference is a test of it that passes in CPython", () => {
  assert.deepEqual([...new Set(expected.map(([n]) => moduleOf(n)))].sort(), MODULES);
  assert.equal(expected.length, 2758);
  const status = new Map(expected);
  for (const [name, fail] of known) {
    assert.equal(status.get(name), "ok", name);
    // (a refusal in words, never another answer)
    assert.match(fail, /^FAIL (NotImplementedError: .* not supported|AttributeError: .* is not in Sagebrush yet)/, name);
  }
});

// (a pull request runs these: NumPy, the formats and the errors; the long tier every module, issues and quantity the longest)
for (const module of ["test_numpy", "test_numpy_func", "test_umath", "test_formatting", "test_errors"])
  test(`pint's own ${module}`, { skip: sampleSkip }, () => upstream(module));
for (const module of MODULES) test(`pint's own suite: ${module}`, { skip: slowSkip }, () => upstream(module));
