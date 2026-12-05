import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Outcome = { kind: "value"; repr: string } | { kind: "exception"; name: string; message: string };
type Row = { id: string; outcome: Outcome };
const dir = join(__dirname, "../../test/conformance/python-numeric-001");
const load = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const fixtures = load("cases.json") as { schema_version: number; cases: { id: string; family: string; expression: string }[] };
const oracle = load("oracle.json") as {
  schema_version: number;
  oracle: { implementation: string; version: string };
  results: Row[];
};
const known = load("known.json") as { schema_version: number; known: { id: string; reason: string; observed: Outcome }[] };
const provenance = load("provenance.json") as { schema_version: number; case_count: number; cases_sha256: string; oracle_sha256: string; recorder_sha256: string };
const hash = (name: string) => createHash("sha256").update(readFileSync(join(dir, name))).digest("hex");

// CI consumes a recorded CPython oracle; it does not require Python installed.
assert.equal(fixtures.schema_version, 1);
assert.equal(oracle.schema_version, 1);
assert.equal(known.schema_version, 1);
assert.equal(provenance.schema_version, 1);
assert.equal(oracle.oracle.implementation, "CPython");
assert.equal(oracle.oracle.version, "3.14.10");
assert.equal(fixtures.cases.length, 250);
assert.equal(provenance.case_count, fixtures.cases.length);
assert.equal(hash("cases.json"), provenance.cases_sha256);
assert.equal(hash("oracle.json"), provenance.oracle_sha256);
const recorder = JSON.parse(readFileSync(join(dir, "../script-integrity.json"), "utf8")).scripts["python-numeric-001/record.py"];
assert.equal(provenance.recorder_sha256, recorder.previous_committed_sha256);
assert.equal(hash("record.py"), recorder.current_sha256);
const ids = fixtures.cases.map(c => c.id);
assert.equal(new Set(ids).size, ids.length);
assert.equal(new Set(fixtures.cases.map(c => c.expression)).size, ids.length);
assert.deepEqual(oracle.results.map(r => r.id), ids);
const want = new Map(oracle.results.map(r => [r.id, r.outcome]));
const failures = new Map(known.known.map(r => [r.id, r]));
assert.equal(failures.size, known.known.length);
for (const id of failures.keys()) assert.ok(want.has(id), `orphan KNOWN id ${id}`);

const stdout = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), join(dir, "record.py"), join(dir, "cases.json")], {
  encoding: "utf8", timeout: 60000, maxBuffer: 4 * 1024 * 1024,
});
const actual = JSON.parse(stdout) as { results: Row[] };
assert.deepEqual(actual.results.map(r => r.id), ids);
for (const row of actual.results) {
  const fixture = fixtures.cases.find(c => c.id === row.id)!;
  test(`${row.id}: ${fixture.family}`, t => {
    const expected = want.get(row.id)!;
    const entry = failures.get(row.id);
    if (!entry) {
      assert.deepEqual(row.outcome, expected, fixture.expression);
      return;
    }
    // Strict xfail: a fix must remove the KNOWN entry, and changed failures
    // must be reviewed instead of being silently hidden by a broad exemption.
    assert.notDeepEqual(row.outcome, expected, `XPASS: remove KNOWN ${row.id}`);
    assert.deepEqual(row.outcome, entry.observed, `KNOWN outcome changed: ${row.id}`);
    t.todo(`KNOWN: ${entry.reason}`);
  });
}
