import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

const root = join(__dirname, "..", "..");
const dir = join(root, "test", "conformance", "pilot-plots-001");
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const sha = (name: string) => createHash("sha256").update(readFileSync(join(dir, name))).digest("hex");
const bits = (x: any): x is { float64: string } => x && typeof x === "object" && Object.keys(x).length === 1 && typeof x.float64 === "string";
function equal(got: any, want: any): boolean {
  if (bits(got) && bits(want)) {
    if (got.float64 === want.float64) return true;
    if (!/^[a-f0-9]{16}$/.test(got.float64) || !/^[a-f0-9]{16}$/.test(want.float64)) return false;
    const a = Buffer.from(got.float64, "hex").readDoubleBE();
    const b = Buffer.from(want.float64, "hex").readDoubleBE();
    // Artist coordinates, limits and histogram counts/densities only. Integers/labels/errors stay exact.
    // A zero on either side (identical bits returned above) is exact, signed: 1e-15 is not a recorded -0.0.
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b === 0) return false;
    return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b));
  }
  if (Array.isArray(got) || Array.isArray(want)) return Array.isArray(got) && Array.isArray(want) && got.length === want.length && got.every((x, i) => equal(x, want[i]));
  if (got && want && typeof got === "object" && typeof want === "object") {
    const keys = Object.keys(want);
    return isDeepStrictEqual(Object.keys(got).sort(), [...keys].sort()) && keys.every(k => equal(got[k], want[k]));
  }
  return Object.is(got, want);
}
function check(got: any, want: any, entry?: { reason: string; observed: any }): "match" | "KNOWN" {
  if (equal(got, want)) return "match";
  assert.ok(entry, "unmarked mismatch");
  // A pinned observation replays under the same float tolerance as the reference check (#3936).
  assert.ok(equal(got, entry.observed), "KNOWN observation changed; compare with the real reference before updating");
  return "KNOWN";
}
const f = (x: number) => { const b = Buffer.alloc(8); b.writeDoubleBE(x); return { float64: b.toString("hex") }; };
test("pilot plots 001 comparator rejects shape, discrete, nonfinite and signed-zero drift", () => {
  assert.equal(equal(f(1), f(1 + 1e-14)), true);
  assert.equal(equal(f(-0), f(-0)), true);
  for (const [a, b] of [[f(1.01), f(1)], [f(0), f(-0)], [f(-0), f(0)], [f(1e-15), f(-0)], [f(-1e-15), f(0)], [f(-0), f(1e-300)], [f(0), f(-5e-324)], [f(Infinity), f(2)], [[1], [1, 2]], ["x", "y"], [{ n: 2 }, { n: 1 }]]) assert.equal(equal(a, b), false);
  const want = { id: "control", value: [f(1)] }, wrong = { id: "control", value: [f(2)] };
  assert.throws(() => check(wrong, want), /unmarked mismatch/);
  const known = { reason: "control", observed: wrong };
  assert.equal(check(wrong, want, known), "KNOWN");
  assert.throws(() => check({ ...wrong, value: [f(3)] }, want, known), /KNOWN observation changed/);
  // #3936: one-ULP drift of a pinned float (Matplotlib -1.9375 vs -1.9374999999999998) is within tolerance.
  const limits = { reason: "control", observed: { id: "control", value: [f(-1.9375)] } };
  assert.equal(check({ id: "control", value: [f(-1.9374999999999998)] }, want, limits), "KNOWN");
  assert.throws(() => check({ id: "control", value: [f(-1.9376)] }, want, limits), /KNOWN observation changed/);
  assert.throws(() => check({ id: "control", value: [f(-0)] }, { id: "control", value: [f(1)] }, { reason: "control", observed: { id: "control", value: [f(0)] } }), /KNOWN observation changed/);
  assert.equal(check(want, want, known), "match", "correction is visible and goes green");
});

test("pilot plots 001 histogram counts are recorded as float64, never truncated to integers (#3895)", () => {
  const input = read("cases.json"), golden = read("golden.json");
  const hist = input.cases.filter((c: any) => c.group === "histogram");
  assert.ok(hist.length >= 9);
  for (const c of hist) {
    assert.doesNotMatch(c.expression, /\bint\(/, c.id);
    const counts = golden.cases.find((r: any) => r.id === c.id).value[0];
    assert.ok(counts.length > 0 && counts.every(bits), `${c.id} counts are float64 leaves`);
  }
  // A wrong fractional count no longer encodes to the reference's value.
  const want = golden.cases.find((r: any) => r.id === "PLOT-hist-0").value;
  assert.deepEqual(want[0], [f(4), f(4)]);
  assert.equal(equal([[f(4.25), f(4.25)], want[1]], want), false);
  assert.throws(() => check({ id: "PLOT-hist-0", value: [[f(4.25), f(4.25)], want[1]], warnings: [] }, golden.cases.find((r: any) => r.id === "PLOT-hist-0")), /unmarked mismatch/);
});

test("pilot plots 001: real Matplotlib 3.11.1 structured artist observations", { timeout: 180000 }, async t => {
  const input = read("cases.json"), golden = read("golden.json"), known = read("KNOWN.json");
  assert.equal(input.format, 1); assert.equal(golden.format, 1); assert.equal(known.format, 1);
  assert.equal(golden.oracle.system, "Matplotlib"); assert.equal(golden.oracle.version, "3.11.1");
  assert.equal(golden.oracle.numpy, "2.5.1"); assert.equal(golden.oracle.python, "3.14.10");
  assert.equal(golden.oracle.cases_sha256, sha("cases.json")); assert.equal(golden.oracle.driver_sha256, sha("driver.py"));
  assert.equal(input.cases.length, 120);
  const ids = input.cases.map((c: any) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  const probes = input.cases.map((c: any) => JSON.stringify([c.setup, c.expression]));
  assert.equal(new Set(probes).size, probes.length, "every case probes a distinct (setup, expression) pair");
  assert.deepEqual(golden.cases.map((r: any) => r.id), ids);
  for (const [id, entry] of Object.entries(known.cases) as [string, any][]) {
    assert.ok(ids.includes(id)); assert.ok(entry.reason.length > 0 && entry.reason.length <= 500);
    assert.equal(entry.observed.id, id);
    assert.ok(!equal(entry.observed, golden.cases[ids.indexOf(id)]), "KNOWN duplicates reference");
  }
  const result = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(dir, "driver.py"), join(dir, "cases.json")], {
    cwd: root, encoding: "utf8", timeout: 120000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1), maxBuffer: 8 * 1024 * 1024,
  });
  assert.ifError(result.error); assert.equal(result.status, 0, result.stderr);
  const actual = JSON.parse(result.stdout); assert.equal(actual.format, 1);
  assert.deepEqual(actual.cases.map((r: any) => r.id), ids);
  let matched = 0, pinned = 0, fixed = 0, bitwise = 0;
  for (let i = 0; i < ids.length; i++) {
    const got = actual.cases[i], want = golden.cases[i], entry = known.cases[ids[i]];
    await t.test(ids[i], () => {
      if (input.cases[i].axis_limits) assert.ok(equal(got.axis_limits, want.axis_limits), "scatter axis limits differ from real reference; artist KNOWN cannot exempt them");
      const state = check(got, want, entry);
      if (state === "KNOWN") { pinned++; t.diagnostic(`KNOWN ${ids[i]}: ${entry.reason}`); }
      else { matched++; if (isDeepStrictEqual(got, want)) bitwise++; if (entry) { fixed++; t.diagnostic(`FIXED ${ids[i]}: remove its annotation`); } }
    });
  }
  t.diagnostic(`pilot plots: ${matched} matches (${bitwise} bitwise exact), ${pinned} pinned KNOWN, ${fixed} newly conforming`);
});

test("pilot plots 001 recorder rejects invalid references and keeps the saved file, also under -O/-OO/PYTHONOPTIMIZE", () => {
  // Validation simulation on the real golden recording (#3897); not an oracle replay.
  const python = process.env.PYTHON || "python3", golden = readFileSync(join(dir, "golden.json"), "utf8");
  const scratch = mkdtempSync(join(tmpdir(), "pilot-plots-001-record-"));
  try {
    const stub = join(scratch, "fake-python"), candidate = join(scratch, "candidate.json"), out = join(scratch, "out.json");
    // Stands in for the reference interpreter; it refuses to run optimized, like the driver's own asserts.
    writeFileSync(stub, `#!/bin/sh\n[ -n "$PYTHONOPTIMIZE" ] && { echo "reference run optimized" >&2; exit 3; }\nexec cat '${candidate}'\n`, { mode: 0o755 });
    const mutations: [string, (d: any) => any][] = [
      ["wrong Matplotlib", d => { d.oracle.version = "0.0"; }],
      ["wrong NumPy", d => { d.oracle.numpy = "0.0"; }],
      ["wrong Python", d => { d.oracle.python = "3.14.4"; }],
      ["wrong driver hash", d => { d.oracle.driver_sha256 = "0".repeat(64); }],
      ["wrong cases hash", d => { d.oracle.cases_sha256 = "0".repeat(64); }],
      ["wrong format", d => { d.format = 2; }],
      ["missing case", d => { d.cases.pop(); }],
      ["case order", d => { d.cases.reverse(); }],
      ["empty bogus recording", () => ({ format: 1, cases: [], oracle: { version: "0.0", numpy: "0.0", python: "0.0" } })],
    ];
    const modes: [string, string[], Record<string, string>][] = [
      ["normal", [], {}], ["-O", ["-O"], {}], ["-OO", ["-OO"], {}],
      ["PYTHONOPTIMIZE=1", [], { PYTHONOPTIMIZE: "1" }], ["PYTHONOPTIMIZE=2", [], { PYTHONOPTIMIZE: "2" }],
    ];
    const env: NodeJS.ProcessEnv = { ...process.env, PYTHONDONTWRITEBYTECODE: "1" };
    delete env.PYTHONOPTIMIZE;
    const record = (flags: string[], extra: Record<string, string>) => spawnSync(python, [...flags, join(dir, "record.py"), "--python", stub, "--output", out],
      { cwd: root, env: { ...env, ...extra }, encoding: "utf8", timeout: 60000 });
    for (const [mode, flags, extra] of modes) {
      for (const [name, mutate] of mutations) {
        const d = JSON.parse(golden);
        writeFileSync(candidate, JSON.stringify(mutate(d) ?? d));
        writeFileSync(out, "PRIOR\n");
        const r = record(flags, extra);
        assert.ifError(r.error);
        assert.notEqual(r.status, 0, `${mode}: ${name} accepted`);
        assert.match(r.stderr, /RuntimeError: rejected recording: /, `${mode}: ${name}: ${r.stderr}`);
        assert.equal(readFileSync(out, "utf8"), "PRIOR\n", `${mode}: ${name} replaced the saved file`);
      }
      // Positive control: the real recording is accepted and the reference runs unoptimized.
      writeFileSync(candidate, golden);
      writeFileSync(out, "PRIOR\n");
      const r = record(flags, extra);
      assert.ifError(r.error); assert.equal(r.status, 0, `${mode}: ${r.stderr}`);
      assert.equal(readFileSync(out, "utf8"), golden, `${mode}: accepted recording differs`);
    }
    assert.deepEqual(readdirSync(scratch).filter(n => n.startsWith(".plot-record-")), [], "staging file left behind");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
