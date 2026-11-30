/** Independent, frozen R 4.5.3 observations; recording is never part of CI. */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Outcome = { stdout: string; stderr: string; status: number };
type Case = { id: string; family: string; code: string };
type Known = { class: string; reason: string; observations: { revisions: string[]; outcome: Outcome }[] };
const ROOT = join(__dirname, "..", "..");
const DIR = join(ROOT, "test", "conformance", "r", "conf-r-001");
const CLI = join(ROOT, "dist", "src", "cli.js");
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const same = (a: Outcome, b: Outcome) => a.stdout === b.stdout && a.stderr === b.stderr && a.status === b.status;

function valid(o: any): asserts o is Outcome {
  assert.ok(o && typeof o.stdout === "string" && typeof o.stderr === "string", "missing/invalid output");
  assert.ok(o.status === 0 || o.status === 1, "invalid exit status");
  assert.doesNotMatch(o.stderr, /Traceback \(most recent|RangeError:|AssertionError:|InternalError:/, "host failure");
}
function check(got: Outcome, expected: Outcome, known?: Known): "exact" | "KNOWN" {
  valid(got); valid(expected);
  if (same(got, expected)) return "exact";
  assert.ok(known, `unmarked mismatch: ${JSON.stringify({ got, expected })}`);
  assert.ok(known.reason && known.class && known.observations.length, "invalid KNOWN annotation");
  for (const obs of known.observations) {
    valid(obs.outcome);
    assert.ok(obs.revisions.length > 0 && obs.revisions.every(r => /^[a-f0-9]{40}$/.test(r)));
    assert.ok(!same(obs.outcome, expected), "KNOWN signature duplicates the reference");
  }
  assert.ok(known.observations.some(o => same(got, o.outcome)), `KNOWN output drift: ${JSON.stringify(got)}`);
  return "KNOWN";
}

test("conf-r-001: harness rejects unmarked mismatch, KNOWN drift and malformed outcomes", () => {
  const expected = { stdout: "[1] 1\n", stderr: "", status: 0 };
  const wrong = { stdout: "[1] 2\n", stderr: "", status: 0 };
  const known = { class: "wrong-value", reason: "negative control", observations: [{ revisions: ["a".repeat(40)], outcome: wrong }] };
  assert.throws(() => check(wrong, expected), /unmarked mismatch/);
  assert.equal(check(wrong, expected, known), "KNOWN");
  assert.throws(() => check({ ...wrong, stdout: "[1] 3\n" }, expected, known), /KNOWN output drift/);
  assert.equal(check(expected, expected, known), "exact", "a correction is visible as exact, allowing annotation removal");
  for (const bad of [undefined, { ...wrong, status: -1 }, { ...wrong, stdout: null }, { ...wrong, stderr: "Traceback (most recent call last):" }]) {
    assert.throws(() => check(bad as any, expected, known));
  }
});

test("conf-r-001: numeric/vector boundary goldens", { timeout: 180000 }, async t => {
  const inputs = JSON.parse(readFileSync(join(DIR, "inputs.json"), "utf8"));
  const fixture = JSON.parse(readFileSync(join(DIR, "golden.json"), "utf8"));
  const known: Record<string, Known> = JSON.parse(readFileSync(join(DIR, "known.json"), "utf8")).cases;
  assert.equal(fixture.schema, 1);
  assert.equal(fixture.provenance.version, "R version 4.5.3 (2026-03-11)");
  assert.equal(fixture.inputs_sha256, sha(readFileSync(join(DIR, "inputs.json"))));
  assert.equal(fixture.recorder_sha256, sha(readFileSync(join(DIR, "record.py"))));
  const cases: Case[] = inputs.cases;
  assert.equal(cases.length, 160);
  const ids = cases.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(fixture.cases.map((c: any) => c.id), ids, "missing/reordered reference output");
  for (const id of Object.keys(known)) assert.ok(ids.includes(id), `unknown KNOWN id ${id}`);
  const temp = mkdtempSync(join(tmpdir(), "conf-r-001-"));
  let results: any[];
  try {
    const path = join(temp, "inputs.json");
    writeFileSync(path, JSON.stringify(cases.map(c => [c.id, c.code])));
    const source = `import json, _rill\nprint(json.dumps(_rill.run_cases(json.load(open(${JSON.stringify(path)})))))\n`;
    const processResult = spawnSync(process.execPath, [CLI, "-c", source], {
      cwd: ROOT, encoding: "utf8", timeout: 120000, maxBuffer: 8 << 20,
    });
    assert.ifError(processResult.error);
    assert.equal(processResult.signal, null, "runtime terminated by signal");
    assert.equal(processResult.status, 0, `harness process failed: ${processResult.stderr}`);
    assert.equal(processResult.stderr, "", "unexpected host stderr");
    results = JSON.parse(processResult.stdout);
    assert.ok(Array.isArray(results), "invalid serialization");
    assert.deepEqual(results.map(r => r.id), ids, "missing, extra, duplicate or reordered runtime output");
  } finally { rmSync(temp, { recursive: true, force: true }); }
  let exact = 0, xfail = 0;
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    await t.test(c.id, () => {
      const result = check(results[i], fixture.cases[i].expected, known[c.id]);
      if (result === "exact") {
        exact++;
        if (known[c.id]) t.diagnostic(`${c.id}: now exact on this tree; remove annotation when all supported trees agree`);
      } else { xfail++; t.diagnostic(`${c.id}: KNOWN ${known[c.id].class}: ${known[c.id].reason}`); }
    });
  }
  t.diagnostic(`conf-r-001: ${cases.length} cases; ${exact} exact; ${xfail} KNOWN`);
});
