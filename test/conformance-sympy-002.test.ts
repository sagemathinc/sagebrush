import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

type Input = { id: string; family: string; expression: string; program: string; feature: string; ordering: string };
type Row = { id: string; value?: unknown; exception?: unknown; unavailable?: string };
type Known = {
  capabilities: Record<string, { reason: string; area: string; ids: string[]; observed: any }>;
  cases: Record<string, { reason: string; observed: Row }>;
};
const repo = join(__dirname, "../..");
const dir = join(repo, "test/conformance/sympy-002");
const raw = (name: string) => readFileSync(join(dir, name), "utf8");
const read = (name: string) => JSON.parse(raw(name));
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

function validateFixtures(input: any, golden: any, known: any, provenance: any, goldenText: string) {
  assert.equal(input.format, 1); assert.equal(golden.format, 1); assert.equal(known.format, 1); assert.equal(provenance.format, 1);
  assert.equal(golden.oracle.system, "sympy"); assert.equal(golden.oracle.version, "1.14.0");
  assert.equal(golden.oracle.mpmath, "1.3.0"); assert.equal(golden.oracle.python, "3.14.10");
  assert.equal(golden.oracle.implementation, "CPython");
  assert.deepEqual(golden.capability, { module: "sympy", available: true });
  assert.equal(input.cases.length, 36);
  const ids = input.cases.map((c: Input) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(input.cases.map((c: Input) => c.program + "\n" + c.expression)).size, ids.length);
  assert.deepEqual(golden.cases.map((r: Row) => r.id), ids);
  assert.equal(provenance.case_count, ids.length);
  assert.equal(digest(raw("cases.json")), provenance.cases_sha256);
  assert.equal(digest(raw("record.py")), provenance.recorder_sha256);
  assert.equal(digest(goldenText), provenance.golden_sha256);
  assert.equal(new Set(input.cases.map((c: Input) => c.feature)).size, ids.length);
  for (const c of input.cases) assert.ok(c.ordering === "ordered" || c.ordering === "solutions");
  for (const row of golden.cases) assert.ok(Object.hasOwn(row, "value") && !Object.hasOwn(row, "exception"), row.id);
  for (const [name, gap] of Object.entries(known.capabilities) as [string, Known["capabilities"][string]][]) {
    assert.equal(name, "sympy"); assert.ok(gap.reason && gap.area);
    assert.deepEqual(gap.ids, ids); assert.equal(gap.observed.module, "sympy"); assert.equal(gap.observed.available, false);
  }
  for (const [id, entry] of Object.entries(known.cases) as [string, Known["cases"][string]][]) {
    assert.ok(ids.includes(id), `orphan KNOWN ${id}`); assert.equal(entry.observed.id, id); assert.ok(entry.reason && (entry as any).area);
    assert.ok(!isDeepStrictEqual(entry.observed, golden.cases.find((r: Row) => r.id === id)), `KNOWN already equals reference ${id}`);
  }
}
function assess(inputs: Input[], actual: any, golden: any, known: Known) {
  assert.equal(actual.format, 1);
  const ids = inputs.map(c => c.id);
  assert.deepEqual(actual.cases.map((r: Row) => r.id), ids, "missing, duplicate, reordered or unexpected result");
  const gap = known.capabilities.sympy;
  if (actual.capability?.available === false) {
    assert.ok(gap, "unregistered capability gap: sympy");
    assert.deepEqual(actual.capability, gap.observed, "KNOWN capability drift: sympy");
    assert.deepEqual(actual.cases, ids.map(id => ({ id, unavailable: "sympy" })), "unavailable module observation contract changed");
    return { exact: [] as string[], pinned: ids, fixed: [] as string[], capabilityGaps: 1 };
  }
  assert.deepEqual(actual.capability, golden.capability);
  const exact: string[] = [], pinned: string[] = [], fixed: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i], got = actual.cases[i], want = golden.cases[i], entry = known.cases[id];
    if (isDeepStrictEqual(got, want)) (gap || entry ? fixed : exact).push(id);
    else if (entry) {
      assert.deepEqual(got, entry.observed, `KNOWN case drift ${id}`); pinned.push(id);
    } else assert.deepEqual(got, want, `unexpected mismatch ${id}: ${inputs[i].expression}`);
  }
  return { exact, pinned, fixed, capabilityGaps: 0 };
}

test("SymPy 1.14.0: independent tutorial acceptance contracts (36 real-reference cases)", async t => {
  const input = read("cases.json"), golden = read("golden.json"), known = read("KNOWN.json"), provenance = read("provenance.json");
  validateFixtures(input, golden, known, provenance, raw("golden.json"));
  const stdout = execFileSync(process.execPath, [join(repo, "dist/src/cli.js"), join(dir, "record.py"), join(dir, "cases.json")], {
    encoding: "utf8", timeout: 90000 * Math.max(1, Number(process.env.SAGEBRUSH_TEST_SCALE) || 1), maxBuffer: 4 * 1024 * 1024,
  });
  const actual = JSON.parse(stdout);
  const counts = assess(input.cases, actual, golden, known);
  for (let i = 0; i < input.cases.length; i++) {
    const c = input.cases[i] as Input;
    await t.test(`${c.id}: ${c.family}`, s => {
      if (counts.pinned.includes(c.id)) s.todo(counts.capabilityGaps ? "KNOWN: one missing SymPy public-module capability; no mathematical agreement claimed" : `KNOWN: ${known.cases[c.id].reason}`);
      else assert.deepEqual(actual.cases[i], golden.cases[i], c.expression);
    });
  }
  console.log(`sympy-002: cases=36 exact=${counts.exact.length} KNOWN=${counts.pinned.length} newly-exact=${counts.fixed.length} capability-gaps=${counts.capabilityGaps}`);
  if (counts.fixed.length) console.log(`sympy-002 newly exact (review obsolete KNOWN): ${counts.fixed.join(", ")}`);
});

test("sympy-002 guards distinguish one capability gap, real mismatches and immutable goldens", () => {
  const input = read("cases.json"), golden = read("golden.json"), known = read("KNOWN.json"), provenance = read("provenance.json");
  validateFixtures(input, golden, known, provenance, raw("golden.json"));
  const noKnown: Known = { capabilities: {}, cases: {} };
  const current = structuredClone(golden);
  assert.equal(assess(input.cases, current, golden, noKnown).exact.length, 36);
  const missing = structuredClone(current); missing.cases.shift();
  assert.throws(() => assess(input.cases, missing, golden, noKnown));
  const extra = structuredClone(current); extra.cases.push({ id: "not-a-fixture", value: 0 });
  assert.throws(() => assess(input.cases, extra, golden, noKnown));
  const mismatch = structuredClone(current); mismatch.cases[0] = { id: input.cases[0].id, value: { changed: true } };
  assert.throws(() => assess(input.cases, mismatch, golden, noKnown));
  const altered = structuredClone(golden); altered.cases[0] = { id: input.cases[0].id, value: { altered: true } };
  assert.throws(() => validateFixtures(input, altered, known, provenance, JSON.stringify(altered)));
  const ids = input.cases.map((c: Input) => c.id);
  const absent = { format: 1, capability: { module: "sympy", available: false, exception: { type: "ModuleNotFoundError", message: "negative control" } }, cases: ids.map((id: string) => ({ id, unavailable: "sympy" })) };
  const fixtureKnown: Known = { capabilities: { sympy: { area: "symbolic algebra", reason: "negative control", ids, observed: absent.capability } }, cases: {} };
  assert.equal(assess(input.cases, absent, golden, fixtureKnown).capabilityGaps, 1);
  const drift = structuredClone(absent); drift.capability.exception.message += " changed";
  assert.throws(() => assess(input.cases, drift, golden, fixtureKnown));
  assert.throws(() => assess(input.cases, absent, golden, noKnown));
  const fixed = assess(input.cases, current, golden, fixtureKnown);
  assert.equal(fixed.fixed.length, 36); assert.equal(fixed.capabilityGaps, 0);
  // Importing a module only lifts the import exemption: it never excuses wrong mathematics.
  assert.throws(() => assess(input.cases, mismatch, golden, fixtureKnown));
});
