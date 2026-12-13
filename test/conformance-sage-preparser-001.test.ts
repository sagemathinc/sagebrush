import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

type Observation = { id: string; preparse: { value?: string; error?: string }; result: { value?: string; error?: string } };
type Known = { reason: string; observed: Observation };
const root = join(__dirname, "..", "..");
const dir = join(root, "test", "conformance", "sage-preparser-001");
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const sha = (name: string) => createHash("sha256").update(readFileSync(join(dir, name))).digest("hex");
const wall = 120000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("Sage 10.10 recorded preparser and execution conformance (batch 001)", async (t) => {
  const inputs = read("cases.json");
  const golden = read("golden.json");
  const known = read("KNOWN.json") as { format: number; cases: Record<string, Known> };
  assert.equal(inputs.format, 1);
  assert.equal(golden.format, 1);
  assert.equal(known.format, 1);
  assert.equal(golden.oracle.system, "SageMath");
  assert.equal(golden.oracle.version, "10.10");
  assert.equal(golden.oracle.cases_sha256, sha("cases.json"), "inputs changed without a fresh oracle recording");
  assert.equal(golden.oracle.driver_sha256, sha("driver.py"), "driver changed without a fresh oracle recording");
  assert.ok(inputs.cases.length >= 50 && inputs.cases.length <= 300);
  const ids = inputs.cases.map((c: { id: string }) => c.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate input IDs");
  const byId = (rows: Observation[]) => new Map(rows.map((r) => [r.id, r]));
  const expected = byId(golden.cases);
  assert.deepEqual([...expected.keys()], ids, "golden IDs/order must match inputs");
  assert.equal(expected.size, golden.cases.length, "duplicate golden IDs");
  for (const [id, entry] of Object.entries(known.cases)) {
    assert.ok(expected.has(id), `unknown KNOWN ID ${id}`);
    assert.ok(entry.reason && entry.reason.length <= 240, `missing/long reason for ${id}`);
    assert.equal(entry.observed.id, id);
    assert.notDeepEqual(entry.observed, expected.get(id), `KNOWN ${id} is already exact`);
  }
  const child = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(dir, "driver.py"), "--runtime", join(dir, "cases.json")], {
    encoding: "utf8", timeout: wall, maxBuffer: 8 * 1024 * 1024,
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  const returned = JSON.parse(child.stdout);
  assert.equal(returned.format, 1);
  assert.equal(returned.cases.length, ids.length);
  const actual = byId(returned.cases);
  assert.deepEqual([...actual.keys()], ids, "runtime IDs/order must match inputs");
  assert.equal(actual.size, returned.cases.length, "duplicate runtime IDs");
  let exact = 0, pinned = 0, fixed = 0;
  for (const id of ids) {
    await t.test(id, () => {
      const got = actual.get(id)!;
      const want = expected.get(id)!;
      const entry = known.cases[id];
      if (!entry) {
        assert.deepEqual(got, want);
        exact++;
      } else if (isDeepStrictEqual(got, want)) {
        fixed++;
        t.diagnostic(`FIXED ${id}: remove its KNOWN annotation`);
      } else {
        assert.deepEqual(got, entry.observed, `KNOWN ${id} changed; compare with the oracle before updating it`);
        pinned++;
        t.diagnostic(`KNOWN ${id}: ${entry.reason}`);
      }
    });
  }
  t.diagnostic(`recorded Sage cases: ${exact} exact, ${pinned} pinned KNOWN, ${fixed} newly exact`);
});
