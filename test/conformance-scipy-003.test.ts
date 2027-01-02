import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

type Tolerance = { path: string; rtol: number; atol: number; reason: string };
type Case = { id: string; family: string; setup: string; expr: string; tolerances: Tolerance[] };
type Known = { owner: string; backlog: string; reason: string; observed: unknown };
const root = join(__dirname, "../../test/conformance/scipy-003");
const read = (n: string) => JSON.parse(readFileSync(join(root, n), "utf8"));
const cases: Case[] = read("cases.json");
const expected: { id: string }[] = read("expected.json");
const known: Record<string, Known> = read("KNOWN.json");
const provenance = read("provenance.json");

// Approximation is confined to explicitly named numerical output fields.
// Metadata, warning/error messages and all other values always compare exactly.
function match(got: any, want: any, tolerances: Tolerance[], path = ""): void {
  if (got?.kind === "float" && want?.kind === "float") {
    const tol = tolerances.find((t) => path === t.path || path.startsWith(t.path + "."));
    if (!tol || got.bits === want.bits) { assert.equal(got.bits, want.bits, path); return; }
    if (got.bits === "nan" || want.bits === "nan") { assert.equal(got.bits, want.bits, path); return; }
    const g = Buffer.from(got.bits, "hex").readDoubleBE();
    const w = Buffer.from(want.bits, "hex").readDoubleBE();
    if (g === 0 && w === 0) { assert.equal(got.bits, want.bits, path + " signed zero"); return; }
    if (!Number.isFinite(g) || !Number.isFinite(w)) { assert.equal(got.bits, want.bits, path); return; }
    assert.ok(Math.abs(g - w) <= tol.atol + tol.rtol * Math.abs(w),
      `${path}: ${g} vs ${w}; atol=${tol.atol}, rtol=${tol.rtol}`);
    return;
  }
  if (Array.isArray(want)) {
    assert.ok(Array.isArray(got), path);
    assert.equal(got.length, want.length, path + ".length");
    want.forEach((v, i) => match(got[i], v, tolerances, path + "." + i));
    return;
  }
  if (want !== null && typeof want === "object") {
    assert.ok(got !== null && typeof got === "object" && !Array.isArray(got), path);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), path);
    for (const key of Object.keys(want)) match(got[key], want[key], tolerances, path ? path + "." + key : key);
    return;
  }
  assert.equal(got, want, path);
}

test("scipy-003 corpus and immutable oracle integrity", () => {
  assert.equal(provenance.reference, "SciPy");
  assert.equal(provenance.version, "1.18.0");
  assert.equal(provenance.numpy_version, "2.5.1");
  assert.equal(provenance.general_ci_pin, "SciPy 1.18.1");
  assert.equal(provenance.case_count, cases.length);
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  assert.deepEqual(cases.map((c) => c.id), expected.map((e) => e.id));
  for (const [name, hash] of Object.entries(provenance.sha256))
    assert.equal(createHash("sha256").update(readFileSync(join(root, name))).digest("hex"), hash, name);
  for (const [id, entry] of Object.entries(known)) {
    assert.ok(cases.some((c) => c.id === id), "unknown KNOWN id " + id);
    assert.ok(entry.owner && entry.backlog && entry.reason && entry.observed, "incomplete KNOWN entry " + id);
  }
  for (const c of cases) for (const t of c.tolerances) {
    assert.ok(["value.values", "value.solution.values"].includes(t.path), c.id);
    assert.ok(Number.isFinite(t.rtol) && t.rtol >= 0 && t.rtol <= 5e-4, c.id);
    assert.ok(Number.isFinite(t.atol) && t.atol >= 0 && t.atol <= 5e-5 && t.reason, c.id);
  }
});

const output = execFileSync(process.execPath,
  [join(__dirname, "../src/cli.js"), join(root, "observe.py"), join(root, "cases.json")],
  { encoding: "utf8", timeout: 90_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, SAGEBRUSH_CPUS: "1", OPENBLAS_CORETYPE: "Haswell", OPENBLAS_NUM_THREADS: "1",
      OMP_NUM_THREADS: "1", NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR" } });
const actual = output.trim().split("\n").map((line) => JSON.parse(line));
assert.equal(actual.length, cases.length, "observer must emit every case");
for (let i = 0; i < cases.length; ++i) {
  const c = cases[i]; const entry = known[c.id];
  test(`${c.id} ${c.family}${entry ? " KNOWN " + entry.backlog : ""}`, (t) => {
    assert.equal(actual[i].id, c.id);
    if (entry) {
      // An exact correction goes green with a diagnostic. A different
      // still-wrong observation is red rather than being silently ignored.
      let matchesReference = false;
      try { match(actual[i], expected[i], c.tolerances); matchesReference = true; } catch (error) {
        if (!(error instanceof assert.AssertionError)) throw error;
      }
      if (matchesReference) t.diagnostic(`${c.id} KNOWN resolved: matches reference; remove ${entry.backlog}`);
      else assert.doesNotThrow(() => match(actual[i], entry.observed, c.tolerances), `${c.id} KNOWN drift; triage the changed observation`);
    } else match(actual[i], expected[i], c.tolerances);
  });
}
