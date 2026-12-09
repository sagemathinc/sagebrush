import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync, spawn } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

const root = join(__dirname, "..", "..");
const folder = join(root, "test", "conformance", "matplotlib-artists-001");
const read = (n: string) => JSON.parse(readFileSync(join(folder, n), "utf8"));
const sha = (n: string) => createHash("sha256").update(readFileSync(join(folder, n))).digest("hex");
function schema(document: any, reference: boolean) {
  const r = spawnSync(process.env.PYTHON || "python3", [join(folder, "contract.py"), ...(reference ? ["--reference"] : [])],
    { input: JSON.stringify(document), encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
  assert.ifError(r.error); assert.equal(r.status, 0, r.stderr);
}
function compare(got: any, want: any, known: any) {
  if (isDeepStrictEqual(got, want)) { assert.equal(known, undefined, "KNOWN became exact"); return "exact"; }
  assert.ok(known, "unmarked mismatch");
  assert.equal(known.area, "Python plotting");
  assert.ok(["capability-gap", "structure-gap", "behavior-gap"].includes(known.kind));
  assert.ok(typeof known.reason === "string" && known.reason.length > 0);
  assert.ok([4157, 4158].includes(known.issue));
  assert.deepEqual(got, known.observed, "KNOWN signature drift");
  const changed = Object.keys(want).filter(k => !isDeepStrictEqual(got[k], want[k]));
  assert.deepEqual(known.channels, changed, "KNOWN must enumerate every changed independent channel");
  if (known.kind === "capability-gap") {
    const e = got.operation.error;
    assert.ok(e && ["AttributeError", "NotImplementedError", "ImportError"].includes(e.type.name), "capability classification needs actual refusal");
  }
  return known.kind;
}

test("artist comparator rejects unmarked differences, pinned drift and newly exact KNOWN", () => {
  const a = { id: "control", axes_after: { x: 1 } }, b = { id: "control", axes_after: { x: 2 } };
  assert.throws(() => compare(a, b, undefined), /unmarked mismatch/);
  const k = { area: "Python plotting", kind: "behavior-gap", issue: 4157, reason: "control", channels: ["axes_after"], observed: a };
  assert.equal(compare(a, b, k), "behavior-gap");
  assert.throws(() => compare(b, b, k), /KNOWN became exact/);
  assert.throws(() => compare({ ...a, axes_after: { x: 3 } }, b, k), /KNOWN signature drift/);
  assert.throws(() => compare(a, b, { ...k, channels: [] }), /enumerate every changed/);
});

test("Matplotlib 3.11.1 arrow/table: original structured artists and independent axes", { timeout: 180000 }, async t => {
  const input = read("cases.json"), golden = read("golden.json"), known = read("KNOWN.json"), integrity = read("integrity.json"), provenance = read("provenance.json");
  for (const [n, hash] of Object.entries(integrity.files)) assert.equal(sha(n), hash, `current integrity ${n}`);
  for (const [n, hash] of Object.entries(provenance.generating_source)) assert.equal(sha(n), hash, `historical generating source ${n}`);
  assert.deepEqual(provenance.reference, { python: "3.14.10", matplotlib: "3.11.1", numpy: "2.5.1", backend: "Agg" });
  assert.equal(sha("reference-first.json"), provenance.repeated_recording_sha256);
  assert.equal(sha("reference-second.json"), provenance.repeated_recording_sha256);
  assert.equal(sha("golden.json"), provenance.repeated_recording_sha256);
  const ids = input.cases.map((c: any) => c.id); assert.equal(ids.length, 33); assert.equal(new Set(ids).size, 33);
  assert.deepEqual(golden.cases.map((c: any) => c.id), ids); schema(golden, true);
  assert.equal(known.format, 1);
  for (const id of Object.keys(known.cases)) assert.ok(ids.includes(id), "orphan KNOWN");
  // Explicit reference controls are real black-box executions, never target agreement.
  const refControl = process.env.MPLARTISTS_REFERENCE_CONTROL;
  const executable = refControl ? process.env.MPLARTISTS_REFERENCE_PYTHON : process.execPath;
  assert.ok(executable, "missing reference control executable");
  const args = [...(refControl ? [] : [join(root, "dist", "src", "cli.js")]), join(folder, "observe.py"), join(folder, "cases.json"), "--cases-sha", sha("cases.json"), "--observer-sha", sha("observe.py")];
  if (refControl) args.push("--oracle");
  const mutant = refControl === "baseline" ? undefined : (refControl || process.env.MPLARTISTS_MUTANT);
  if (mutant) args.push("--mutant", mutant);
  const r = spawnSync(executable, args, { cwd: root, encoding: "utf8", timeout: 120000, maxBuffer: 24 * 1024 * 1024 });
  assert.ifError(r.error); assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, "");
  const actual = JSON.parse(r.stdout); schema(actual, !!refControl);
  const counts: Record<string, number> = { exact: 0, "capability-gap": 0, "structure-gap": 0, "behavior-gap": 0 };
  for (let i = 0; i < ids.length; i++) await t.test(ids[i], () => { counts[compare(actual.cases[i], golden.cases[i], refControl ? undefined : known.cases[ids[i]])]++; });
  t.diagnostic(JSON.stringify({ execution: refControl ? "reference runtime control; not target agreement" : "actual target", ...counts }));
});

// Explicit private system-temp parent, independent of TMPDIR and the corpus.
// Cleanup is constrained to the exact owned mkdtemp result, never its dirname.
async function guardScratch(run: (parent: string) => Promise<void>) {
  const parent = mkdtempSync("/tmp/sagebrush-mpl-artists-");
  try { await run(parent); }
  finally {
    assert.equal(dirname(parent), "/tmp"); assert.ok(parent.startsWith("/tmp/sagebrush-mpl-artists-"));
    rmSync(parent, { recursive: true, force: true });
  }
}

test("interrupted guard leaves fixture-named files only in its owned external scratch", { timeout: 35000 }, async () => {
  const before = readdirSync(folder).sort();
  await guardScratch(async parent => {
    const child = spawn(process.env.PYTHON || "python3", [join(folder, "guard_checks.py"), "--scratch", parent, "--interruption-probe"],
      { cwd: root, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let exited = false; const closed = new Promise<void>(resolve => child.once("close", () => { exited = true; resolve(); }));
    try {
      const ready: any = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("interruption probe not ready")), 25000);
        let output = "";
        child.once("error", e => { clearTimeout(timer); reject(e); });
        child.stdout!.on("data", chunk => {
          output += chunk.toString();
          if (output.includes("\n")) { clearTimeout(timer); try { resolve(JSON.parse(output.split("\n")[0])); } catch (e) { reject(e); } }
        });
        child.once("close", () => { clearTimeout(timer); reject(new Error("probe exited before interruption")); });
      });
      assert.equal(ready.ready, true); assert.equal(dirname(ready.scratch), parent);
      assert.ok(ready.scratch.startsWith(join(parent, "mpl-artists-guards-")));
      process.kill(-child.pid!, "SIGKILL"); await closed;
      for (const name of ["golden.json", "reference-first.json", "reference-second.json", "provenance.json"])
        assert.ok(existsSync(join(ready.scratch, name)), "interruption witness must retain seeded files outside corpus");
      assert.deepEqual(readdirSync(folder).sort(), before, "interrupted guard contaminated corpus");
    } finally { if (!exited && child.pid) { process.kill(-child.pid, "SIGKILL"); await closed; } }
  });
});

test("artist recorder validates and preserves all four artifacts in four optimization modes", { timeout: 180000 }, async () => {
  await guardScratch(async parent => {
  const r = spawnSync(process.env.PYTHON || "python3", [join(folder, "guard_checks.py"), "--scratch", parent], { cwd: root, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" }, encoding: "utf8", timeout: 150000, maxBuffer: 4 * 1024 * 1024 });
  assert.ifError(r.error); assert.equal(r.status, 0, r.stderr); const result = JSON.parse(r.stdout);
  assert.equal(result.checks, 92); assert.equal(result.passed, 92);
  });
});
