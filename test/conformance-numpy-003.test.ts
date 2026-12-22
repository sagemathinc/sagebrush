import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

const root = join(__dirname, "..", "..");
const folder = join(root, "test", "conformance", "numpy-003");
const read = (name: string) => JSON.parse(readFileSync(join(folder, name), "utf8"));
const sha = (name: string) => createHash("sha256").update(readFileSync(join(folder, name))).digest("hex");
const keys = (v: any, want: string[]) => assert.deepEqual(Object.keys(v).sort(), [...want].sort(), "missing or extra observation field");
function numeric(v: any) {
  assert.ok(v && typeof v === "object");
  if (v.kind === "none") { keys(v, ["kind"]); return; }
  if (v.kind === "list") { keys(v, ["kind", "items"]); assert.ok(Array.isArray(v.items)); v.items.forEach(numeric); return; }
  if (v.kind === "complex") { keys(v, ["kind", "real", "imag"]); numeric(v.real); numeric(v.imag); return; }
  if (v.kind === "float64") { keys(v, ["kind", "bits"]); assert.match(v.bits, /^(nan|[a-f0-9]{16})$/); return; }
  assert.ok(v.kind === "int" || v.kind === "bool"); keys(v, ["kind", "value"]);
  if (v.kind === "int") assert.match(v.value, /^-?[0-9]+$/); else assert.equal(typeof v.value, "boolean");
}
function value(v: any) {
  assert.ok(v && typeof v === "object");
  keys(v.type, ["module", "name"]); assert.equal(typeof v.type.module, "string"); assert.equal(typeof v.type.name, "string");
  if (v.kind === "tuple" || v.kind === "list") { keys(v, ["kind", "type", "items"]); assert.ok(Array.isArray(v.items)); v.items.forEach(value); return; }
  assert.ok(["ndarray", "numpy-scalar", "python-scalar"].includes(v.kind));
  keys(v, ["kind", "type", "dtype", "shape", "ndim", "value"]);
  if (v.kind === "python-scalar") { assert.equal(v.dtype, null); assert.equal(v.shape, null); assert.equal(v.ndim, null); }
  else { assert.equal(typeof v.dtype, "string"); assert.ok(Array.isArray(v.shape)); assert.equal(v.ndim, v.shape.length); if (v.kind === "numpy-scalar") assert.equal(v.ndim, 0); }
  numeric(v.value);
}
function observation(row: any) {
  assert.equal(typeof row.id, "string"); assert.ok(Array.isArray(row.warnings));
  row.warnings.forEach((w: any) => { keys(w, ["class", "message"]); assert.equal(typeof w.class, "string"); assert.equal(typeof w.message, "string"); });
  if ("error" in row) { keys(row, ["id", "error", "warnings"]); keys(row.error, ["class", "message", "phase"]); assert.equal(typeof row.error.class, "string"); assert.equal(typeof row.error.message, "string"); assert.ok(["setup", "expression"].includes(row.error.phase)); }
  else { keys(row, ["id", "value", "warnings"]); value(row.value); }
}
function compare(got: any, want: any, known: any) {
  observation(got); observation(want);
  if (isDeepStrictEqual(got, want)) { assert.equal(known, undefined, "KNOWN became correct: deliberate triage required"); return "exact"; }
  assert.ok(known, "unmarked mismatch");
  assert.equal(known.area, "numpy"); assert.ok(["capability-gap", "behavior-gap"].includes(known.kind));
  assert.ok(typeof known.reason === "string" && known.reason.length > 0 && known.reason.length <= 500);
  assert.ok(typeof known.work_item === "string" && known.work_item.length > 0);
  assert.deepEqual(got, known.observed, "KNOWN drift");
  if (known.kind === "capability-gap") assert.ok(got.error && (["AttributeError", "NotImplementedError", "ImportError"].includes(got.error.class) || (got.error.class === "TypeError" && /unexpected keyword argument|positional argument/.test(got.error.message))));
  return known.kind;
}

test("numpy 003: normal comparison refuses boxing, arguments, observation loss and KNOWN drift", () => {
  const np = { id: "control", warnings: [], value: { kind: "numpy-scalar", type: { module: "numpy", name: "int64" }, dtype: "int64", shape: [], ndim: 0, value: { kind: "int", value: "7" } } };
  const python = { ...np, value: { ...np.value, kind: "python-scalar", type: { module: "builtins", name: "int" }, dtype: null, shape: null, ndim: null } };
  assert.throws(() => compare(python, np, undefined), /unmarked mismatch/);
  const wrong = structuredClone(np); wrong.value.value.value = "8";
  assert.throws(() => compare(wrong, np, undefined), /unmarked mismatch/);
  const missing = structuredClone(np) as any; delete missing.value.shape;
  assert.throws(() => compare(missing, np, undefined), /missing or extra observation/);
  const gap = { id: "control", warnings: [], error: { class: "AttributeError", message: "no method", phase: "expression" } };
  const k = { area: "numpy", kind: "capability-gap", reason: "control", work_item: "numpy/control", observed: gap };
  assert.equal(compare(gap, np, k), "capability-gap");
  assert.throws(() => compare({ ...gap, error: { ...gap.error, message: "changed" } }, np, k), /KNOWN drift/);
  assert.throws(() => compare(gap, np, undefined), /unmarked mismatch/);
  assert.throws(() => compare(np, np, k), /KNOWN became correct/);
});

test("numpy 003: scalar methods and zero-dimensional boxing, exact original observations", { timeout: 180000 }, async t => {
  const cases = read("cases.json"), golden = read("golden.json"), known = read("KNOWN.json"), provenance = read("provenance.json");
  assert.equal(provenance.reference.version, "2.5.1"); assert.equal(provenance.reference.python, "3.14.10");
  for (const name of ["cases.json", "observe.py", "record.py", "guard_checks.py", "golden.json", "KNOWN.json"]) assert.equal(sha(name), provenance.hashes[name], `integrity pin ${name}`);
  assert.equal(known.format, 1); assert.equal(golden.format, 1); assert.ok(cases.length > 0 && cases.length <= 60);
  const ids = cases.map((x: any) => x.id); assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(golden.cases.map((x: any) => x.id), ids);
  for (const id of Object.keys(known.cases)) assert.ok(ids.includes(id), "KNOWN has unknown case");
  const args = [join(root, "dist", "src", "cli.js"), join(folder, "observe.py"), join(folder, "cases.json")];
  if (process.env.NUMPY003_MUTANT) args.push("--mutant", process.env.NUMPY003_MUTANT);
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  assert.ifError(r.error); assert.equal(r.status, 0, r.stderr);
  const actual = JSON.parse(r.stdout); assert.equal(actual.format, 1); assert.deepEqual(actual.cases.map((x: any) => x.id), ids);
  const counts: Record<string, number> = { exact: 0, "capability-gap": 0, "behavior-gap": 0 };
  for (let i = 0; i < ids.length; i++) await t.test(ids[i], () => { counts[compare(actual.cases[i], golden.cases[i], known.cases[ids[i]])]++; });
  t.diagnostic(JSON.stringify(counts));
});

// Guard simulations use stdlib Python and fake modules, never installed NumPy.
test("numpy 003: recorder and oracle contracts survive all Python optimization modes", { timeout: 180000 }, () => {
  const r = spawnSync(process.env.PYTHON || "python3", [join(folder, "guard_checks.py"), "--scratch", folder],
    { cwd: root, encoding: "utf8", timeout: 150000, maxBuffer: 8 * 1024 * 1024 });
  assert.ifError(r.error); assert.equal(r.status, 0, r.stderr + r.stdout);
  const result = JSON.parse(r.stdout);
  assert.equal(result.checks, 204); assert.equal(result.passed, 204); assert.deepEqual(result.failures, []);
});

// The guard runner batches each mode's checks into one interpreter. It must
// report what a fresh interpreter would: exit status (including SystemExit
// mapping), stdout and stderr bytes, binary stream writes included.
const guards = (extra: string[], timeout: number) => spawnSync(process.env.PYTHON || "python3", [join(folder, "guard_checks.py"), ...extra],
  { cwd: root, encoding: "utf8", timeout, maxBuffer: 8 * 1024 * 1024 });

test("numpy 003: batched guard worker matches fresh interpreters", { timeout: 180000 }, () => {
  const r = guards(["--self-test", "--scratch", folder], 150000);
  assert.ifError(r.error); assert.equal(r.status, 0, r.stderr + r.stdout);
  const result = JSON.parse(r.stdout);
  assert.equal(result.checks, 52); assert.equal(result.passed, 52); assert.deepEqual(result.failures, []);
});

// Mutated copies of the production entry points must be caught, by mode.
const mutants: [string, string, string, string, Record<string, number>, string[]][] = [
  ["recorder writes binary stderr and exits 0 when the observer fails", "record.py",
    "    run = subprocess.run([sys.executable, str(root/'observe.py'), str(root/'cases.json'), '--oracle'],\n                         env=env, capture_output=True, timeout=60, check=True)\n",
    "    try:\n        run = subprocess.run([sys.executable, str(root/'observe.py'), str(root/'cases.json'), '--oracle'],\n                             env=env, capture_output=True, timeout=60, check=True)\n    except subprocess.CalledProcessError as exc:\n        sys.stderr.buffer.write(exc.stderr or b'observer failed\\n')\n        return\n",
    { normal: 2, "dash-O": 2, "env-1": 2, "env-2": 2 }, ["child-failure"]],
  ["observer rejects a wrong NumPy with sys.exit(256), status 0", "observe.py",
    "raise ValueError('NumPy version must be 2.5.1')", "sys.exit(256)",
    { normal: 1, "dash-O": 1, "env-1": 1, "env-2": 1 }, ["wrong-numpy"]],
  ["recorder contracts become assertions, stripped by optimization", "record.py",
    "    if not condition:\n        raise ValueError(message)\n", "    assert condition, message\n",
    { "dash-O": 13, "env-1": 13, "env-2": 13 }, []],
];
for (const [name, file, from, to, byMode, scenarios] of mutants) {
  test(`numpy 003: guard checks catch a mutant: ${name}`, { timeout: 180000 }, () => {
    const copy = mkdtempSync(join(tmpdir(), "numpy003-mutant-"));
    try {
      for (const f of ["record.py", "observe.py", "golden.json", "cases.json"]) copyFileSync(join(folder, f), join(copy, f));
      const text = readFileSync(join(copy, file), "utf8");
      assert.equal(text.split(from).length, 2, "mutation site must occur exactly once");
      writeFileSync(join(copy, file), text.replace(from, to));
      const r = guards(["--source", copy, "--scratch", copy], 150000);
      assert.ifError(r.error); assert.equal(r.status, 1, r.stderr);
      const result = JSON.parse(r.stdout);
      assert.equal(result.checks, 204);
      const counts: Record<string, number> = {};
      for (const f of result.failures) {
        counts[f.mode] = (counts[f.mode] ?? 0) + 1;
        assert.ok(f.problems.includes("accepted invalid input"), JSON.stringify(f));
        if (scenarios.length) assert.ok(scenarios.includes(f.scenario), JSON.stringify(f));
      }
      assert.deepEqual(counts, byMode);
    } finally { rmSync(copy, { recursive: true, force: true }); }
  });
}
