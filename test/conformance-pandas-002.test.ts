import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

type Input = { id: string; family: string; expression: string };
type Row = { id: string; value?: unknown; exception?: { type: string; message: string } };
type Known = Record<string, { reason: string; observed: Row }>;
const repo = join(__dirname, "../..");
const dir = join(repo, "test/conformance/pandas-002");
const raw = (name: string) => readFileSync(join(dir, name), "utf8");
const read = (name: string) => JSON.parse(raw(name));
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function validateFixtures(inputs: any, golden: any, known: any, provenance: any, goldenText: string) {
  assert.equal(inputs.format, 1); assert.equal(golden.format, 1); assert.equal(known.format, 1);
  assert.equal(provenance.format, 1);
  assert.equal(golden.oracle.system, "pandas"); assert.equal(golden.oracle.version, "3.1.0");
  assert.equal(golden.oracle.numpy, "2.5.1"); assert.equal(golden.oracle.python, "3.14.10");
  assert.equal(golden.oracle.implementation, "CPython");
  assert.equal(inputs.cases.length, 97);
  const ids = inputs.cases.map((c: Input) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(inputs.cases.map((c: Input) => c.expression)).size, ids.length);
  assert.deepEqual(golden.cases.map((r: Row) => r.id), ids);
  assert.equal(provenance.case_count, ids.length);
  assert.equal(digest(raw("cases.json")), provenance.cases_sha256);
  // Issue #4205 / PR #4411 lifetime repair: preserve generating provenance,
  // and bind the current input-closing recorder separately.
  const integrity = read("recorder-integrity.json");
  assert.equal(integrity.format, 1);
  assert.equal(digest(raw("record.py")), integrity.current_recorder_sha256);
  assert.equal(digest(raw("record.generating.txt")), provenance.recorder_sha256);
  assert.equal(integrity.historical_recorder_sha256, provenance.recorder_sha256);
  assert.equal(digest(raw("provenance.json")), integrity.historical_provenance_sha256);
  assert.equal(digest(goldenText), provenance.golden_sha256);
  for (const row of golden.cases) assert.ok(Object.hasOwn(row, "value") && !Object.hasOwn(row, "exception"), row.id);
  for (const [id, entry] of Object.entries(known.cases) as [string, {reason: string; observed: Row}][]) {
    assert.ok(ids.includes(id), `orphan KNOWN ${id}`);
    assert.equal(entry.observed.id, id); assert.ok(entry.reason);
    assert.ok(!isDeepStrictEqual(entry.observed, golden.cases.find((r: Row) => r.id === id)), `KNOWN already equals oracle ${id}`);
  }
}
function assess(inputs: Input[], actual: Row[], expected: Row[], known: Known) {
  assert.deepEqual(actual.map(r => r.id), inputs.map(c => c.id), "missing, duplicate, reordered or unexpected result");
  const fixed: string[] = [], pinned: string[] = [], exact: string[] = [];
  for (let i = 0; i < inputs.length; i++) {
    const id = inputs[i].id, got = actual[i], want = expected[i], entry = known[id];
    if (isDeepStrictEqual(got, want)) {
      (entry ? fixed : exact).push(id);
    } else if (entry) {
      assert.deepEqual(got, entry.observed, `KNOWN drift ${id}: ${inputs[i].expression}`);
      pinned.push(id);
    } else assert.deepEqual(got, want, `unexpected mismatch ${id}: ${inputs[i].expression}`);
  }
  return { exact, pinned, fixed };
}

test("pandas 3.1.0: independent small numerical tables (97 recorded cases)", async t => {
  const inputs = read("cases.json"), golden = read("golden.json"), known = read("KNOWN.json"), provenance = read("provenance.json");
  validateFixtures(inputs, golden, known, provenance, raw("golden.json"));
  // An explicit checkout-local prefix: this test never derives cleanup from a temporary-directory environment setting.
  const prefix = join(repo, ".pandas002-fixture-");
  const own = mkdtempSync(prefix);
  try {
    const esm = new Function("url", "return import(url)");
    const packages = await esm(pathToFileURL(join(repo, "scripts/optional-packages.mjs")).href);
    const id = await packages.buildSet(packages.readOptional(repo, ["pandas"]), packages.loadApi(repo), own);
    const stdout = execFileSync(process.execPath, [join(repo, "dist/src/cli.js"), "--pkgset", join(own, "pkgset", id + ".json"), join(dir, "record.py"), join(dir, "cases.json")], {
      encoding: "utf8", timeout: 90000 * Math.max(1, Number(process.env.SAGEBRUSH_TEST_SCALE) || 1), maxBuffer: 4 * 1024 * 1024,
    });
    const observed = JSON.parse(stdout);
    assert.equal(observed.format, 1);
    const counts = assess(inputs.cases, observed.cases, golden.cases, known.cases);
    for (let i = 0; i < inputs.cases.length; i++) {
      const c = inputs.cases[i] as Input;
      await t.test(`${c.id}: ${c.family}`, s => {
        if (counts.pinned.includes(c.id)) s.todo(`KNOWN: ${known.cases[c.id].reason}`);
        else assert.deepEqual(observed.cases[i], golden.cases[i], c.expression);
      });
    }
    console.log(`pandas-002: cases=97 exact=${counts.exact.length} KNOWN=${counts.pinned.length} newly-exact=${counts.fixed.length}`);
    if (counts.fixed.length) console.log(`pandas-002 newly exact (remove obsolete KNOWN after review): ${counts.fixed.join(", ")}`);
  } finally {
    assert.ok(own.startsWith(prefix) && own.length > prefix.length, "cleanup only the private directory this test created");
    rmSync(own, { recursive: true, force: true });
  }
});

test("pandas-002 fixture guards detect missing results, mismatches, altered goldens and KNOWN drift", () => {
  const input = read("cases.json"), golden = read("golden.json"), known = read("KNOWN.json"), provenance = read("provenance.json");
  validateFixtures(input, golden, known, provenance, raw("golden.json"));
  const results = golden.cases as Row[], id = results[0].id;
  assert.throws(() => assess(input.cases, results.slice(1), results, {}));
  assert.throws(() => assess(input.cases, [...results, { id: "not-a-fixture", value: 0 }], results, {}));
  const mismatch = structuredClone(results); mismatch[0] = { id, value: { changed: true } };
  assert.throws(() => assess(input.cases, mismatch, results, {}));
  const altered = structuredClone(golden); altered.cases[0] = { id, value: { altered: true } };
  assert.throws(() => validateFixtures(input, altered, known, provenance, JSON.stringify(altered)));
  const fakeKnown: Known = { [id]: { reason: "negative control", observed: { id, value: { originalKnown: true } } } };
  assert.throws(() => assess(input.cases, mismatch, results, fakeKnown));
  const nowExact = assess(input.cases, results, results, fakeKnown);
  assert.deepEqual(nowExact.fixed, [id]); // Improvements pass and are explicitly reported, never silently rewritten into goldens.
  const orphan = { format: 1, cases: { absent: { reason: "negative control", observed: { id: "absent", value: 0 } } } };
  assert.throws(() => validateFixtures(input, golden, orphan, provenance, raw("golden.json")));
});

test("observer controls: child reference calls keep the effective -O level (#4372)", () => {
  // Runs observer-controls.py's own child_optimize_flags in each mode, then a child with those flags and the
  // inherited env; observer-contract-controls.py takes its flags from the same function.
  const probe = "import ast,subprocess,sys\ntree=ast.parse(open(sys.argv[1]).read())\nfn=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='child_optimize_flags']\nif len(fn)!=1:raise SystemExit('child_optimize_flags missing')\nns={'sys':sys};exec(compile(ast.Module(body=fn,type_ignores=[]),sys.argv[1],'exec'),ns)\nchild=subprocess.run([sys.executable,*ns['child_optimize_flags'](),'-c','import sys;print(sys.flags.optimize)'],capture_output=True,text=True,check=True).stdout.strip()\nprint(sys.flags.optimize,child)";
  const modes: [string[], string | undefined, number][] = [[[], undefined, 0], [["-O"], undefined, 1], [["-OO"], undefined, 2],
    [["-O"], "0", 1], [[], "0", 0], [[], "1", 1], [[], "2", 2], [["-O"], "1", 1], [["-O"], "2", 2], [["-OO"], "1", 2], [["-O"], "", 1]];
  for (const [flags, optimize, level] of modes) {
    const env = { ...process.env }; delete env.PYTHONOPTIMIZE; if (optimize !== undefined) env.PYTHONOPTIMIZE = optimize;
    const out = execFileSync("python3", [...flags, "-c", probe, join(dir, "observer-controls.py")],
      { env, encoding: "utf8", timeout: 30_000 }).trim();
    assert.equal(out, `${level} ${level}`, `${flags.join(" ") || "no flags"} with PYTHONOPTIMIZE=${optimize}`);
  }
  assert.match(raw("observer-contract-controls.py"), /flags = module\['child_optimize_flags'\]\(\)/);
  for (const name of ["observer-controls.py", "observer-contract-controls.py"])
    assert.doesNotMatch(raw(name), /os\.environ\.get\('PYTHONOPTIMIZE'\)/);
});
