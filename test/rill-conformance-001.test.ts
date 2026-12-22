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
function check(got: Outcome, expected: Outcome, baseline: string | readonly string[], known?: Known): "exact" | "KNOWN" {
  valid(got); valid(expected);
  if (same(got, expected)) return "exact";
  assert.ok(known, `unmarked mismatch: ${JSON.stringify({ got, expected })}`);
  assert.ok(known.reason && known.class && known.observations.length, "invalid KNOWN annotation");
  for (const obs of known.observations) {
    valid(obs.outcome);
    assert.ok(obs.revisions.length > 0 && obs.revisions.every(r => /^[a-f0-9]{40}$/.test(r)));
    assert.ok(!same(obs.outcome, expected), "KNOWN signature duplicates the reference");
  }
  assert.ok(known.observations.some(o => o.revisions.some(r => (typeof baseline === "string" ? [baseline] : baseline).includes(r)) && same(got, o.outcome)), `KNOWN output drift or unsupported baseline: ${JSON.stringify(got)}`);
  return "KNOWN";
}

const MASTER = "8c07f541aa8b84c8af6895994a8dc95cd68d3fc5";
const TRACK = "0784b1aaf153d2d5b6b05078d05898a33940ffc9";

type RuntimeProfile = { schema: number; profile: string; runtime_revision: string; runtime_identity: string;
  observation_revisions: string[]; owner: string; modules: Record<string, string> };
function validProfile(profile: RuntimeProfile): RuntimeProfile {
  assert.equal(profile.schema, 1);
  assert.equal(profile.profile, "rill");
  assert.equal(profile.owner, "R");
  assert.equal(profile.runtime_identity, "loader-executed-source-sha256-v1");
  assert.match(profile.runtime_revision, /^[a-f0-9]{40}$/);
  assert.notEqual(profile.runtime_revision, MASTER);
  assert.deepEqual(profile.observation_revisions, [TRACK, profile.runtime_revision]);
  assert.ok(profile.modules && Object.hasOwn(profile.modules, "_rill") && Object.hasOwn(profile.modules, "_rill.eval") && Object.hasOwn(profile.modules, "_rill.values"));
  for (const [name, digest] of Object.entries(profile.modules)) {
    assert.match(name, /^_rill(?:\.[a-z_]+)*$/);
    assert.match(digest, /^[a-f0-9]{64}$/);
  }
  return profile;
}
/** The replay accepts only signatures recorded at the pinned runtime itself; TRACK-era ones are history (#4225). */
const replayBaseline = (profile: RuntimeProfile): string => profile.runtime_revision;
function checkRuntime(proof: any, profile: RuntimeProfile): void {
  assert.equal(proof?.schema, 1, "missing runtime provenance");
  assert.equal(proof.invalid, false, "ambiguous runtime provenance");
  assert.deepEqual(proof.modules, profile.modules, "loaded runtime differs from the committed profile");
}

test("conf-r-001: harness rejects unmarked mismatch, KNOWN drift and malformed outcomes", () => {
  const expected = { stdout: "[1] 1\n", stderr: "", status: 0 };
  const wrong = { stdout: "[1] 2\n", stderr: "", status: 0 };
  const known = { class: "wrong-value", reason: "negative control", observations: [{ revisions: [MASTER], outcome: wrong }] };
  assert.throws(() => check(wrong, expected, MASTER), /unmarked mismatch/);
  assert.equal(check(wrong, expected, MASTER, known), "KNOWN");
  assert.throws(() => check({ ...wrong, stdout: "[1] 3\n" }, expected, MASTER, known), /KNOWN output drift/);
  assert.equal(check(expected, expected, MASTER, known), "exact", "a correction is visible as exact, allowing annotation removal");
  for (const bad of [undefined, { ...wrong, status: -1 }, { ...wrong, stdout: null }, { ...wrong, stderr: "Traceback (most recent call last):" }]) {
    assert.throws(() => check(bad as any, expected, MASTER, known));
  }
});

test("conf-r-001: committed runtime profile cannot downgrade track progress", () => {
  const profile = validProfile(JSON.parse(readFileSync(join(DIR, "runtime-profile.json"), "utf8")));
  assert.throws(() => validProfile({ ...profile, observation_revisions: [MASTER] }));
  assert.throws(() => validProfile({ ...profile, runtime_revision: MASTER }));
  checkRuntime({ schema: 1, invalid: false, modules: profile.modules }, profile);
  for (const bad of [undefined, { schema: 1, invalid: false, modules: {} },
    { schema: 1, invalid: true, modules: profile.modules },
    { schema: 1, invalid: false, modules: { ...profile.modules, _rill: "0".repeat(64) } }]) {
    assert.throws(() => checkRuntime(bad, profile));
  }
  const fixture = JSON.parse(readFileSync(join(DIR, "golden.json"), "utf8"));
  const known: Record<string, Known> = JSON.parse(readFileSync(join(DIR, "known.json"), "utf8")).cases;
  let rejected = 0;
  for (const c of fixture.cases) {
    const annotation = known[c.id];
    const master = annotation?.observations.find(o => o.revisions.includes(MASTER));
    if (master && !annotation.observations.some(o => o.revisions.includes(TRACK) && same(o.outcome, master.outcome))) {
      assert.equal(check(master.outcome, c.expected, MASTER, annotation), "KNOWN");
      assert.throws(() => check(master.outcome, c.expected, TRACK, annotation), /unsupported baseline/);
      rejected++;
    }
  }
  assert.equal(rejected, 156, "every master-only signature is forbidden on track, including its 146 exact cases");
  // The replay accepts only signatures recorded at the profile's runtime: a historical TRACK or MASTER
  // failure cannot stand in for a current runtime that now matches R (#4225).
  const baseline = replayBaseline(profile);
  let historical = 0;
  for (const c of fixture.cases) {
    const annotation = known[c.id];
    for (const o of annotation?.observations ?? []) {
      if (annotation.observations.some(p => p.revisions.includes(profile.runtime_revision) && same(p.outcome, o.outcome))) continue;
      assert.throws(() => check(o.outcome, c.expected, baseline, annotation), /unsupported baseline/);
      historical++;
    }
  }
  assert.ok(historical > 0, "no historical-only signature was checked");
  const zeroAbs = fixture.cases.find((c: any) => c.id === "conf-r-001/zero-abs");
  const missingAbs = known[zeroAbs.id].observations.find(o => o.revisions.includes(TRACK))!;
  assert.match(missingAbs.outcome.stderr, /could not find function "abs"/);
  assert.throws(() => check(missingAbs.outcome, zeroAbs.expected, baseline, known[zeroAbs.id]), /unsupported baseline/);
  assert.equal(check(zeroAbs.expected, zeroAbs.expected, baseline, known[zeroAbs.id]), "exact");
});

test("conf-r-001: recorder preserves CR and CRLF in both streams", () => {
  const source = `import importlib.util, json, os, sys
spec = importlib.util.spec_from_file_location("recorder", ${JSON.stringify(join(DIR, "record.py"))})
recorder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recorder)
r = recorder.run_transcript([sys.executable, "-c", "import sys;sys.stdout.buffer.write(bytes([97,13,98,13,10,99,10]));sys.stderr.buffer.write(bytes([101,13,102,13,10]))"], "", dict(os.environ))
print(json.dumps([r.stdout, r.stderr, r.returncode]))
`;
  const result = spawnSync("python3", ["-c", source], { encoding: "utf8", timeout: 15000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), ["a\rb\r\nc\n", "e\rf\r\n", 0]);
});

test("conf-r-001: numeric/vector boundary goldens", { timeout: 180000 }, async t => {
  const inputs = JSON.parse(readFileSync(join(DIR, "inputs.json"), "utf8"));
  const fixture = JSON.parse(readFileSync(join(DIR, "golden.json"), "utf8"));
  const known: Record<string, Known> = JSON.parse(readFileSync(join(DIR, "known.json"), "utf8")).cases;
  assert.equal(fixture.schema, 1);
  assert.equal(fixture.provenance.version, "R version 4.5.3 (2026-03-11)");
  assert.equal(fixture.inputs_sha256, sha(readFileSync(join(DIR, "inputs.json"))));
  assert.equal(fixture.recorder_sha256, sha(readFileSync(join(DIR, "record.py"))));
  const profile = validProfile(JSON.parse(readFileSync(join(DIR, "runtime-profile.json"), "utf8")));
  const baseline = replayBaseline(profile);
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
    const processResult = spawnSync(process.execPath, ["--require", join(DIR, "runtime-provenance.cjs"), CLI, "-c", source], {
      cwd: ROOT, encoding: "utf8", timeout: 120000, maxBuffer: 8 << 20,
    });
    assert.ifError(processResult.error);
    assert.equal(processResult.signal, null, "runtime terminated by signal");
    assert.equal(processResult.status, 0, `harness process failed: ${processResult.stderr}`);
    assert.equal(processResult.stderr, "", "unexpected host stderr");
    const lines = processResult.stdout.trimEnd().split("\n");
    assert.equal(lines.length, 2, "missing, duplicated or extra runtime envelope");
    assert.ok(lines[1].startsWith("CONF_R_RUNTIME "), "missing runtime provenance");
    checkRuntime(JSON.parse(lines[1].slice("CONF_R_RUNTIME ".length)), profile);
    results = JSON.parse(lines[0]);
    assert.ok(Array.isArray(results), "invalid serialization");
    assert.deepEqual(results.map(r => r.id), ids, "missing, extra, duplicate or reordered runtime output");
  } finally { rmSync(temp, { recursive: true, force: true }); }
  let exact = 0, xfail = 0;
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    await t.test(c.id, () => {
      const result = check(results[i], fixture.cases[i].expected, baseline, known[c.id]);
      if (result === "exact") {
        exact++;
        if (known[c.id]) t.diagnostic(`${c.id}: now exact on this tree; remove annotation when all supported trees agree`);
      } else { xfail++; t.diagnostic(`${c.id}: KNOWN ${known[c.id].class}: ${known[c.id].reason}`); }
    });
  }
  t.diagnostic(`conf-r-001 profile ${profile.profile} runtime ${profile.runtime_revision}: ${cases.length} cases; ${exact} exact; ${xfail} KNOWN`);
});
