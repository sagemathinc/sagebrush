import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";

const dir = join(__dirname, "../../test/conformance/td-scipy-userguide");

type Tolerance = { rtol: number; atol: number };
type Input = { id: string; family: string; tolerance: Tolerance };
type Row = { id: string; value?: unknown; error?: unknown; warnings: unknown[] };
type Known = { reason: string; observed: Row };

function read<T>(filename: string): T {
  return JSON.parse(readFileSync(join(dir, filename), "utf8"));
}

function hash(filename: string): string {
  return createHash("sha256").update(readFileSync(join(dir, filename))).digest("hex");
}

function equivalent(actual: unknown, expected: unknown, tolerance: Tolerance): boolean {
  if (isDeepStrictEqual(actual, expected)) return true;
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object") return false;
  if (Array.isArray(actual) !== Array.isArray(expected)) return false;
  const a = actual as Record<string, unknown>;
  const b = expected as Record<string, unknown>;
  const keys = Object.keys(a).sort();
  if (!isDeepStrictEqual(keys, Object.keys(b).sort())) return false;
  if (keys.length === 1 && keys[0] === "float64") {
    if (typeof a.float64 !== "string" || typeof b.float64 !== "string") return false;
    const bits = /^[0-9a-f]{16}$/;
    if (!bits.test(a.float64) || !bits.test(b.float64)) return false;
    const x = Buffer.from(a.float64, "hex").readDoubleBE();
    const y = Buffer.from(b.float64, "hex").readDoubleBE();
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (x === 0 && y === 0) return Object.is(x, y);
    return Math.abs(x - y) <= tolerance.atol + tolerance.rtol * Math.abs(y);
  }
  return keys.every(key => equivalent(a[key], b[key], tolerance));
}

function conforms(got: Row, want: Row, tolerance: Tolerance): boolean {
  return isDeepStrictEqual(got.error, want.error) &&
    isDeepStrictEqual(got.warnings, want.warnings) &&
    equivalent(got.value, want.value, tolerance);
}

test("SciPy 1.18.1 tutorial conformance", async t => {
  const inputs = read<{ format: number; cases: Input[] }>("cases.json");
  const golden = read<{ format: number; cases: Row[]; oracle: Record<string, unknown> }>("golden.json");
  const known = read<{ format: number; validated_base: string; cases: Record<string, Known> }>("KNOWN.json");
  assert.equal(inputs.format, 1);
  assert.equal(golden.format, 1);
  assert.equal(known.format, 1);
  assert.match(known.validated_base, /^[0-9a-f]{40}$/);
  assert.equal(golden.oracle.system, "SciPy");
  assert.equal(golden.oracle.version, "1.18.1");
  assert.equal(golden.oracle.numpy, "2.5.1");
  assert.equal(golden.oracle.python, "3.14.10");
  assert.equal(golden.oracle.cases_sha256, hash("cases.json"));
  assert.equal(golden.oracle.recorder_sha256, hash("record.py"));

  const ids = inputs.cases.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate input ID");
  assert.deepEqual([...new Set(inputs.cases.map(c => c.family))].sort(),
    ["integrate", "interpolate", "linalg", "optimize", "special", "stats"]);
  assert.deepEqual(golden.cases.map(c => c.id), ids);
  for (const { id, tolerance: { rtol, atol } } of inputs.cases) {
    assert.ok(Number.isFinite(rtol) && rtol >= 0, `${id} rtol`);
    assert.ok(Number.isFinite(atol) && atol >= 0, `${id} atol`);
  }
  for (const [id, pin] of Object.entries(known.cases)) {
    assert.ok(ids.includes(id), `unknown KNOWN case ${id}`);
    assert.equal(pin.observed.id, id);
    assert.ok(pin.reason.trim());
  }

  const run = spawnSync(process.execPath, [join(__dirname, "../src/cli.js"),
    join(dir, "record.py"), join(dir, "cases.json")], {
    encoding: "utf8",
    timeout: 120_000 * Math.max(1, Number(process.env.SAGEBRUSH_TEST_SCALE) || 1),
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "", "unexpected CLI stderr");
  const actual = JSON.parse(run.stdout) as { format: number; cases: Row[] };
  assert.equal(actual.format, 1);
  assert.deepEqual(actual.cases.map(c => c.id), ids);

  let matched = 0;
  let pinned = 0;
  for (const [i, { id, tolerance }] of inputs.cases.entries()) {
    await t.test(id, sub => {
      const got = actual.cases[i];
      const want = golden.cases[i];
      const pin = known.cases[id];
      if (conforms(got, want, tolerance)) {
        assert.equal(pin, undefined, "now conforms; remove its KNOWN entry to ratchet");
        matched++;
      } else if (pin) {
        // A pinned observation replays under the case's own tolerance (#3936).
        assert.ok(conforms(got, pin.observed, tolerance), "KNOWN observation changed; compare with golden");
        pinned++;
        sub.diagnostic(pin.reason);
      } else {
        assert.fail(`unexpected conformance mismatch\n${JSON.stringify({ want, got })}`);
      }
    });
  }
  t.diagnostic(`${matched} conforming, ${pinned} pinned divergences`);
});
