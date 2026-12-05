import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

const dir = join(__dirname, "../../test/conformance/sklearn-001");
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const hash = (name: string) => createHash("sha256").update(readFileSync(join(dir, name))).digest("hex");
type Row = { id: string; [key: string]: unknown };
type Input = { id: string; family: string; tolerance: { rtol: number; atol: number } };
// Numerical tolerance is restricted to float leaves. Types, shapes, integer and text values stay exact.
function equivalent(a: any, b: any, rtol: number, atol: number): boolean {
  if (isDeepStrictEqual(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  if (!isDeepStrictEqual(ka, kb)) return false;
  if (ka.length === 1 && ka[0] === "float64") {
    if (!/^[0-9a-f]{16}$/.test(a.float64) || !/^[0-9a-f]{16}$/.test(b.float64)) return false;
    const x = Buffer.from(a.float64, "hex").readDoubleBE(), y = Buffer.from(b.float64, "hex").readDoubleBE();
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (x === 0 && y === 0) return Object.is(x, y);
    return Math.abs(x-y) <= atol + rtol * Math.abs(y);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  return ka.every(k => equivalent(a[k], b[k], rtol, atol));
}
// Counts recorded as floats are not arithmetic: a family's listed result keys compare exactly, outside its tolerance.
const EXACT_KEYS: Record<string, string[]> = { "standard-scaler": ["n"] };
function conforms(got: any, want: any, c: Input): boolean {
  for (const key of EXACT_KEYS[c.family] ?? [])
    if (!isDeepStrictEqual(got?.value?.[key], want?.value?.[key])) return false;
  return equivalent(got, want, c.tolerance.rtol, c.tolerance.atol);
}

test("scikit-learn 1.9.1 deterministic recorded conformance", async t => {
  const inputs = read("cases.json");
  const golden = read("golden.json");
  const known = read("KNOWN.json") as { format: number; cases: Record<string, { reason: string; observed: Row }> };
  assert.equal(inputs.format, 1); assert.equal(golden.format, 1); assert.equal(known.format, 1);
  assert.equal(golden.oracle.system, "scikit-learn"); assert.equal(golden.oracle.version, "1.9.1");
  assert.equal(golden.oracle.numpy, "2.5.1"); assert.equal(golden.oracle.scipy, "1.18.1");
  assert.equal(golden.oracle.cases_sha256, hash("cases.json"));
  const recorder = JSON.parse(readFileSync(join(dir, "../script-integrity.json"), "utf8")).scripts["sklearn-001/record.py"];
  assert.equal(golden.oracle.recorder_sha256, recorder.previous_committed_sha256);
  assert.equal(hash("record.py"), recorder.current_sha256);
  const cases = inputs.cases as Input[];
  assert.ok(cases.length >= 50 && cases.length <= 300);
  const ids = cases.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(golden.cases.map((c: Row) => c.id), ids);
  for (const c of cases) {
    assert.ok(Number.isFinite(c.tolerance.rtol) && c.tolerance.rtol >= 0 && c.tolerance.rtol <= 1e-11);
    assert.ok(Number.isFinite(c.tolerance.atol) && c.tolerance.atol >= 0 && c.tolerance.atol <= 1e-11);
  }
  for (const [id, k] of Object.entries(known.cases)) {
    assert.ok(ids.includes(id)); assert.equal(k.observed.id, id); assert.ok(k.reason);
  }
  const run = spawnSync(process.execPath, [join(__dirname, "../src/cli.js"), join(dir, "record.py"), join(dir, "cases.json")], {
    encoding: "utf8", timeout: 120000 * Math.max(1, Number(process.env.SAGEBRUSH_TEST_SCALE) || 1), maxBuffer: 16*1024*1024,
  });
  assert.ifError(run.error); assert.equal(run.status, 0, run.stderr);
  const actual = JSON.parse(run.stdout);
  assert.equal(actual.format, 1);
  assert.deepEqual(actual.cases.map((c: Row) => c.id), ids);
  let matched = 0, pinned = 0, fixed = 0;
  for (let i=0; i<cases.length; i++) await t.test(cases[i].id, sub => {
    const c = cases[i], got = actual.cases[i], want = golden.cases[i], k = known.cases[c.id];
    if (conforms(got, want, c)) {
      matched++; if (k) { fixed++; sub.diagnostic("FIXED: remove KNOWN annotation"); }
    } else if (k) {
      assert.deepEqual(got, k.observed, "KNOWN signature changed; compare against the real oracle");
      pinned++; sub.todo(k.reason);
    } else assert.fail(`${c.id}: unexpected conformance mismatch\n${JSON.stringify({ got, want })}`);
  });
  t.diagnostic(`${matched} conforming (${fixed} newly conforming); ${pinned} pinned KNOWN`);
});

test("sklearn observation comparison limits tolerances to finite floating leaves", () => {
  const one = { float64: "3ff0000000000000" };
  const adjacent = { float64: "3ff0000000000001" };
  const two = { float64: "4000000000000000" };
  assert.equal(equivalent(adjacent, one, 1e-12, 1e-12), true);
  assert.equal(equivalent(adjacent, one, 0, 0), false);
  assert.equal(equivalent(two, one, 1e-12, 1e-12), false);
  assert.equal(equivalent({ float64: "8000000000000000" }, { float64: "0000000000000000" }, 1e-12, 1e-12), false);
  assert.equal(equivalent({ float64: "7ff0000000000000" }, one, 1e-12, 1e-12), false);
  assert.equal(equivalent({ float64: "nan" }, one, 1e-12, 1e-12), false);
  assert.equal(equivalent({ integer: "2" }, { integer: "1" }, 1e-12, 1e-12), false);
  assert.equal(equivalent({ scalar: "float32", value: one }, { scalar: "float64", value: one }, 1e-12, 1e-12), false);
  assert.equal(equivalent([one], [one, one], 1e-12, 1e-12), false);
});

test("sklearn StandardScaler's sample count compares exactly, outside the scaler tolerance", () => {
  const c = read("cases.json").cases.find((x: Input) => x.id === "SK191-standard-scaler-000") as Input;
  const want = read("golden.json").cases.find((x: Row) => x.id === c.id);
  assert.deepEqual(want.value.n, { scalar: "float64", value: { float64: "4008000000000000" } });
  assert.equal(conforms(structuredClone(want), want, c), true);
  const count = structuredClone(want);
  count.value.n.value.float64 = "4008000000001198"; // 3.000000000002, inside rtol 1e-12
  assert.equal(equivalent(count, want, c.tolerance.rtol, c.tolerance.atol), true);
  assert.equal(conforms(count, want, c), false);
  const missing = structuredClone(want);
  delete missing.value.n;
  assert.equal(conforms(missing, want, c), false);
  const mean = structuredClone(want);
  mean.value.mean.values.values[0].float64 = "4000000000000001"; // one ULP above 2.0: still tolerated arithmetic
  assert.equal(conforms(mean, want, c), true);
});
