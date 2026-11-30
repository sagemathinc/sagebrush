import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const root = join(__dirname, "../../test/conformance/numeric-003");
const read = (name: string) => JSON.parse(readFileSync(join(root, name), "utf8"));
const cases: { id: string; family: string; setup: string; expr: string }[] = read("cases.json");
const expected: { id: string }[] = read("expected.json");
const known: Record<string, { reason: string }> = read("KNOWN.json");
const provenance = read("provenance.json");

test("numeric-003 fixture integrity and oracle provenance", () => {
  assert.equal(provenance.version, "3.1.0");
  assert.equal(provenance.case_count, cases.length);
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  assert.deepEqual(expected.map((c) => c.id), cases.map((c) => c.id));
  for (const id of Object.keys(known)) assert.ok(cases.some((c) => c.id === id), id);
  for (const [name, hash] of Object.entries(provenance.sha256))
    assert.equal(createHash("sha256").update(readFileSync(join(root, name))).digest("hex"), hash, name);
});

const output = execFileSync(process.execPath,
  [join(__dirname, "../src/cli.js"), "-c",
    "import sys\nsys.path.insert(0, " + JSON.stringify(join(__dirname, "../../optional/pandas/py")) + ")\n" +
    "sys.argv = " + JSON.stringify([join(root, "observe.py"), join(root, "cases.json")]) + "\n" +
    "exec(open(" + JSON.stringify(join(root, "observe.py")) + ").read())"],
  { encoding: "utf8", timeout: 120_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, SAGEBRUSH_CPUS: "1", OPENBLAS_CORETYPE: "Haswell",
      OPENBLAS_NUM_THREADS: "1", OMP_NUM_THREADS: "1", NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR" } });
const actual = output.trim().split("\n").map((line) => JSON.parse(line));
assert.equal(actual.length, cases.length, "replay must emit every case");
for (let i = 0; i < cases.length; ++i) {
  const c = cases[i];
  test(`${c.id} ${c.family}: ${c.expr}`, { todo: known[c.id]?.reason }, () => {
    assert.equal(actual[i].id, c.id);
    assert.deepEqual(actual[i], expected[i], `${c.id}; setup=${c.setup}; expr=${c.expr}`);
  });
}
