import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";

type Tolerance = { path: string; rtol: number; atol: number; reason: string };
type Case = { id: string; family: string; setup: string; expr: string; observe: string; tolerances: Tolerance[] };
type Known = { area: string; work_item: string; classification: "capability"; reason: string; observed: any };
const root = join(__dirname, "../../test/conformance/scipy-004");
const read = (name: string) => JSON.parse(readFileSync(join(root, name), "utf8"));
const cases: Case[] = read("cases.json");
const expected: any[] = read("expected.json");
const known: Record<string, Known> = read("KNOWN.json");
const provenance = read("provenance.json");

function match(got: any, want: any, tolerances: Tolerance[], path = ""): void {
  if (want && got && want.kind === "float" && got.kind === "float") {
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), path);
    assert.equal(got.type, want.type, path + " type");
    if (got.bits === want.bits) return;
    assert.match(got.bits, /^[0-9a-f]{16}$/, path);
    assert.match(want.bits, /^[0-9a-f]{16}$/, path);
    const x = Buffer.from(got.bits, "hex").readDoubleBE();
    const y = Buffer.from(want.bits, "hex").readDoubleBE();
    // Zero signs and nonfinite classes are contracts, never approximate metadata.
    if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0))
      assert.equal(got.bits, want.bits, path);
    const tol = tolerances.find(t => path === t.path || path.startsWith(t.path + "."));
    assert.ok(tol, path + " has no numeric tolerance");
    assert.ok(Math.abs(x - y) <= tol.atol + tol.rtol * Math.abs(y), `${path}: ${x} vs ${y}`);
    return;
  }
  if (Array.isArray(want)) {
    assert.ok(Array.isArray(got), path);
    assert.equal(got.length, want.length, path + " length");
    want.forEach((v, i) => match(got[i], v, tolerances, path + "." + i));
  } else if (want !== null && typeof want === "object") {
    assert.ok(got !== null && typeof got === "object" && !Array.isArray(got), path);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), path);
    for (const key of Object.keys(want)) match(got[key], want[key], tolerances, path ? path + "." + key : key);
  } else assert.equal(got, want, path);
}

const allowedPaths = new Set(["value", "value.items.0", "value.items.1.fields.root", "value.fields.root", "value.values",
  "value.items.0.values", "value.items.1", "value.items.1.values", "value.items.3.values",
  "value.eigenvalues.values", "value.left.values", "value.right.values", "value.left_norms.values", "value.right_norms.values"]);
function integrity(): void {
  assert.equal(provenance.reference, "SciPy");
  assert.equal(provenance.version, "1.18.1");
  assert.equal(provenance.numpy_version, "2.5.1");
  assert.equal(provenance.python_version, "3.14.10");
  assert.ok(cases.length > 0 && cases.length <= 60);
  assert.equal(provenance.case_count, cases.length);
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
  assert.deepEqual(expected.map(row => row.id), cases.map(c => c.id));
  assert.deepEqual(Object.keys(provenance.sha256).sort(), ["cases.json", "expected.json", "observe.py", "record.py"]);
  for (const [name, hash] of Object.entries(provenance.sha256))
    assert.equal(createHash("sha256").update(readFileSync(join(root, name))).digest("hex"), hash, name);
  assert.equal(createHash("sha256").update(readFileSync(join(root, "KNOWN.json"))).digest("hex"), provenance.target.known_sha256);
  for (const c of cases) for (const t of c.tolerances) {
    assert.ok(allowedPaths.has(t.path), c.id + " tolerance path");
    assert.ok(t.reason.trim() && Number.isFinite(t.rtol) && t.rtol >= 0 && t.rtol <= 3e-6);
    assert.ok(Number.isFinite(t.atol) && t.atol >= 0 && t.atol <= 3e-7);
    // Root tolerances may never encompass count/status metadata.
    if (c.observe === "root" || c.observe === "root-counted") assert.equal(t.path, "value.fields.root");
    if (c.observe === "root-pair") assert.ok(["value.items.0", "value.items.1.fields.root"].includes(t.path));
  }
  for (const [id, entry] of Object.entries(known)) {
    const i = cases.findIndex(c => c.id === id);
    assert.ok(i >= 0 && entry.area === "numeric" && entry.work_item && entry.reason);
    assert.equal(entry.classification, "capability");
    assert.equal(entry.observed.id, id);
    assert.ok(!isDeepStrictEqual(entry.observed, expected[i]), "KNOWN must retain a differing observation");
  }
}
integrity();
test("scipy-004 immutable reference and capability snapshots", integrity);

const output = execFileSync(process.execPath,
  [join(__dirname, "../src/cli.js"), join(root, "observe.py"), join(root, "cases.json")],
  { encoding: "utf8", timeout: 90_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, SAGEBRUSH_CPUS: "1", OPENBLAS_CORETYPE: "Haswell", OPENBLAS_NUM_THREADS: "1",
      OMP_NUM_THREADS: "1", NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR" } });
const actual = output.trim().split("\n").map(line => JSON.parse(line));
assert.equal(actual.length, cases.length, "missing observation");
for (let i = 0; i < cases.length; i++) {
  const c = cases[i]; const entry = known[c.id];
  test(c.id + " " + c.family + (entry ? " CAPABILITY " + entry.work_item : ""), t => {
    assert.equal(actual[i].id, c.id);
    let agrees = false;
    try { match(actual[i], expected[i], c.tolerances); agrees = true; } catch (e) {
      if (!(e instanceof assert.AssertionError)) throw e;
    }
    if (agrees) {
      if (entry) t.diagnostic("KNOWN resolved; matches real reference, remove capability exemption");
      else match(actual[i], expected[i], c.tolerances);
    } else if (entry) {
      assert.deepEqual(actual[i], entry.observed, c.id + " KNOWN drift or available-but-wrong output");
      t.diagnostic("Capability gap; zero numerical agreement: " + entry.reason);
    } else match(actual[i], expected[i], c.tolerances);
  });
}
