import test from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

type Case = { id: string; family: string; expected: unknown; [key: string]: unknown };
const dir = join(__dirname, "..", "..", "test", "conformance", "sage-002");
const fixture = JSON.parse(readFileSync(join(dir, "fixture.json"), "utf8"));
const cases: Case[] = fixture.cases;
const known: Record<string, { actual: unknown; reason: string }> = JSON.parse(readFileSync(join(dir, "known.json"), "utf8")).cases;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const program = readFileSync(join(dir, "oracle-input.py"), "utf8");
function rows(output: string): Map<string, unknown> {
  const parsed = output.trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.deepEqual(parsed.map(row => row[0]), cases.map(c => c.id), "missing, duplicated or reordered rows");
  return new Map(parsed);
}

test("Sage 10.10 conformance: recorded golden provenance and stable IDs", () => {
  assert.equal(fixture.oracle.version, "10.10");
  assert.equal(fixture.oracle.clean_room, "CLEAN-ROOM: no reference source read");
  assert.equal(cases.length, 150);
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
  for (const id of Object.keys(known)) assert.ok(cases.some(c => c.id === id), `unknown KNOWN ID: ${id}`);
  const source = program;
  const inputs = cases.map(({ expected, ...input }) => input);
  const generated = JSON.parse(readFileSync(join(dir, "cases.json"), "utf8"));
  assert.deepEqual(inputs, generated, "fixture inputs must match the saved generator inputs");
  const packed = JSON.stringify(inputs);
  assert.ok(!packed.includes("'") && !packed.includes("\\"), "input quoting contract");
  const expectedSource = "CASES_JSON = '" + packed + "'\n" + readFileSync(join(dir, "session.py"), "utf8");
  assert.equal(source, expectedSource, "fixture inputs and session must be the exact recorded oracle input");
  const output = readFileSync(join(dir, "oracle-stdout.jsonl"), "utf8");
  assert.ok(source.endsWith(readFileSync(join(dir, "session.py"), "utf8")), "committed session must match the oracle input");
  assert.equal(sha(source), fixture.oracle.input_sha256);
  assert.equal(sha(output), fixture.oracle.stdout_sha256);
  assert.equal(readFileSync(join(dir, "oracle-stderr.txt"), "utf8"), "");
  const golden = rows(output);
  for (const c of cases) {
    assert.deepEqual(golden.get(c.id), c.expected, `${c.id}: expected output must come from Sage`);
  }
});

test("Sage conformance: exact matrices, empty ambient dimensions, kernels and solves", async t => {
  const scale = Number(process.env.SAGEBRUSH_TEST_SCALE ?? "1");
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage"], {
    input: program, encoding: "utf8", timeout: 120000 * Math.max(1, scale), maxBuffer: 16 * 1024 * 1024,
  });
  assert.ifError(r.error);
  assert.equal(r.signal, null);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const actual = rows(r.stdout);
  for (const c of cases) await t.test(c.id, sub => {
    const got = actual.get(c.id)!;
    if (known[c.id] && !isDeepStrictEqual(got, c.expected)) {
      assert.deepEqual(got, known[c.id].actual, `KNOWN changed: ${known[c.id].reason}`);
      sub.diagnostic(`KNOWN: ${known[c.id].reason}`);
      sub.todo(known[c.id].reason);
    } else {
      assert.deepEqual(got, c.expected, c.family);
      if (known[c.id]) sub.diagnostic("FIXED: remove this fixture's known annotation");
    }
  });
});
