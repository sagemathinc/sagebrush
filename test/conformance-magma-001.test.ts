import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

type Case = { id: string; family: string; source: string; expected: string };
const dir = join(__dirname, "..", "..", "test", "conformance", "magma-001");
const fixture = JSON.parse(readFileSync(join(dir, "fixture.json"), "utf8"));
const cases: Case[] = fixture.cases;
const known: Record<string, { actual: string; reason: string }> = JSON.parse(readFileSync(join(dir, "known.json"), "utf8")).cases;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const program = cases.map(c => `print "__CONF_BEGIN__ ${c.id}";\n${c.source}\nprint "__CONF_END__";`).join("\n") + "\nquit;\n";
function frames(output: string): Map<string, string> {
  const result = new Map<string, string>();
  let current: string | null = null, lines: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith("__CONF_BEGIN__ ")) {
      assert.equal(current, null, "unclosed frame");
      current = line.slice("__CONF_BEGIN__ ".length); lines = [];
    } else if (line === "__CONF_END__") {
      assert.notEqual(current, null, "unopened frame");
      assert.ok(!result.has(current!), "duplicate fixture ID");
      result.set(current!, lines.join("\n").trim()); current = null;
    } else if (current !== null) lines.push(line);
    else assert.equal(line.trim(), "", `unframed output: ${line}`);
  }
  assert.equal(current, null, "unfinished frame");
  assert.deepEqual([...result.keys()], cases.map(c => c.id), "missing/reordered cases");
  return result;
}

test("Magma 2.18-5 conformance: recorded golden provenance and stable IDs", () => {
  assert.equal(fixture.oracle.version, "2.18-5");
  assert.equal(fixture.oracle.clean_room, "CLEAN-ROOM: no reference source read");
  assert.equal(cases.length, 184);
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
  for (const id of Object.keys(known)) assert.ok(cases.some(c => c.id === id), `unknown KNOWN ID: ${id}`);
  const source = readFileSync(join(dir, "oracle-input.m"), "utf8");
  const output = readFileSync(join(dir, "oracle-stdout.txt"), "utf8");
  assert.equal(source, program, "fixture source must be the actual oracle input");
  assert.equal(sha(source), fixture.oracle.input_sha256);
  assert.equal(sha(output), fixture.oracle.stdout_sha256);
  assert.equal(readFileSync(join(dir, "oracle-stderr.txt"), "utf8"), "");
  const golden = frames(output);
  for (const c of cases) {
    assert.equal(golden.get(c.id), c.expected, `${c.id}: expected output must come from Magma`);
    assert.ok(!c.expected.includes("__CONF_ERROR__"), `${c.id}: oracle did not answer`);
  }
});

test("Magma conformance: constant evaluation, finite-field invariants and repeated factors", async t => {
  const scale = Number(process.env.SAGEBRUSH_TEST_SCALE ?? "1");
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], {
    input: program, encoding: "utf8", timeout: 120000 * Math.max(1, scale), maxBuffer: 16 * 1024 * 1024,
  });
  assert.ifError(r.error);
  assert.equal(r.signal, null);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const actual = frames(r.stdout);
  for (const c of cases) await t.test(c.id, sub => {
    const got = actual.get(c.id)!;
    if (known[c.id] && got !== c.expected) {
      assert.equal(got, known[c.id].actual, `KNOWN changed: ${known[c.id].reason}`);
      sub.diagnostic(`KNOWN: ${known[c.id].reason}`);
      sub.todo(known[c.id].reason);
    } else {
      assert.equal(got, c.expected, c.family);
      if (known[c.id]) sub.diagnostic("FIXED: remove this fixture's known annotation");
    }
  });
});

test("Magma recorder preserves every prior artifact when a recording is rejected", () => {
  const r = spawnSync("python3", [join(dir,"test-record.py")], {
    encoding: "utf8", timeout: 60000, maxBuffer: 1024*1024,
  });
  assert.ifError(r.error); assert.equal(r.signal,null);
  assert.equal(r.status,0,r.stdout+r.stderr);
});
