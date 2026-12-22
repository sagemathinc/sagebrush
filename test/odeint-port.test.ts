import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { spawnSync } from "node:child_process";

const root = join(__dirname, "../..");
// Dedicated x86-64 baseline through the first completed step: 118.461 us
// median / 125.734 us mean (200 samples). The PR gate is median <= 200 us;
// the 100 us target belongs to the runtime step-loop follow-up. F16 uses
// all five interleaved pair ratios: median 1.225608446 <= 1.25, no exclusions.
const read = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
const counts = read("test/data/odeint-counts.json");
const lu = read("test/data/odeint-lu.json");
const current = read("test/data/odeint-integrity.json");
const short = ["F1", "F2", "F4", "F5", "F6", "F7", "F9", "F10", "F11", "F12", "F13", "F14", "F15", "F16dt1", "F16dt01", "F17"];
const long = ["F3r10", "F3r23", "F3r24", "F3r25", "F5dense", "F8", "F18r10", "F18r23", "F18r24", "F18r25"];
const decode = (s: string) => JSON.parse(inflateSync(Buffer.from(s, "base64")).toString("utf8"));

function observe(name: string, values = false) {
  const run = spawnSync(process.execPath, [join(root, "dist/src/cli.js"), join(root, "scipy-tests/_odeint_record.py"), name, ...(values ? ["--values"] : [])], {
    cwd: root, encoding: "utf8", timeout: 280_000, killSignal: "SIGKILL", maxBuffer: 256 * 1024 * 1024,
  });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout.slice(-1000) + run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.fixture, name);
  return result.record;
}

test("odeint G1: immutable goldens, complete inventory and current helper integrity", () => {
  for (const [file, expected] of Object.entries({ ...current.helpers, ...current.goldens })) {
    assert.equal(createHash("sha256").update(readFileSync(join(root, file))).digest("hex"), expected, file);
  }
  assert.equal(counts.format, "odeint-g1-v1");
  assert.equal(lu.format, "odeint-g1-v1");
  assert.deepEqual(counts.oracle, lu.oracle);
  assert.equal(counts.oracle.kernel, "Haswell");
  assert.deepEqual(Object.keys(counts.fixtures).sort(), [...short, ...long, "F19"].sort());
  assert.match(counts.generating_script_sha256, /^[0-9a-f]{64}$/);
});

for (const name of [...short, ...long]) {
  test(`odeint G1: ${name} complete slots, types, warnings and row bits`, {
    skip: long.includes(name) && process.env.SAGEBRUSH_FULL_TIER !== "true",
    timeout: 300_000,
  }, () => {
    if (!["F11", "F12", "F13", "F14"].includes(name)) {
      assert.deepEqual(observe(name), decode(counts.fixtures[name]));
      return;
    }
    // The first differing RHS callback has identical time and state, but
    // CR.sin/cos versus glibc differs by an ulp. Only these four fixtures
    // use the numeric owner's terminal bands; the CPython port remains exact.
    const actual = observe(name, true), reference = decode(counts.fixtures[name])[0][1];
    const got = actual.observation;
    assert.deepEqual(got.shape, reference.shape);
    assert.equal(got.dtype, reference.dtype);
    assert.deepEqual(got.defined_rows, reference.defined_rows);
    assert.deepEqual(got.defined_slots, reference.defined_slots);
    for (const key of ["imxer", "lenrw", "leniw"]) assert.equal(got[key], reference[key], key);
    assert.equal(got.message, reference.message);
    assert.deepEqual(got.warnings, reference.warnings);
    for (const key of ["nfe", "nst", "nje", "nqu", "mused", "hu", "tcur", "tolsf", "tsw"]) {
      assert.equal(got.fields[key].dtype, reference.fields[key].dtype, key);
      assert.deepEqual(got.fields[key].shape, reference.fields[key].shape, key);
    }
    for (const key of ["nfe", "nst", "nje"]) {
      assert.equal(got.fields[key].dtype, reference.fields[key].dtype);
      assert.deepEqual(got.fields[key].shape, reference.fields[key].shape);
      const a = got.fields[key].values.at(-1)[1], b = reference.fields[key].values.at(-1)[1];
      assert.ok(key === "nje" ? Math.abs(a - b) <= 2 + 0.25*b : a > 0 && Math.abs(a - b) <= 0.05*b, key);
    }
    assert.equal(got.calls, got.fields.nfe.values.at(-1)[1]);
    const ceiling = read("scipy-tests/data/odeint-refs.json").fixtures[name].ceiling;
    assert.equal(actual.ceiling, ceiling);
    assert.ok(Number.isFinite(actual.max_error) && actual.max_error >= 0 && actual.max_error <= ceiling);
  });
}

test("odeint G1: full LU factors, pivots and solves, including a subnormal pivot", { timeout: 120_000 }, () => {
  assert.deepEqual(observe("LU"), decode(lu.cases));
});
