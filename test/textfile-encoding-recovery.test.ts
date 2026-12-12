import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

test("strict text encoding errors preserve the buffer and later direct/logging writes", () => {
  const cases = join(__dirname, "../../test/textfile_encoding_recovery_cases.py");
  const oracle = spawnSync("python3", ["-I", cases], { encoding: "utf8", timeout: 60000 });
  assert.equal(oracle.status, 0, oracle.stderr);
  assert.equal(oracle.stderr, "");
  const rows = oracle.stdout.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(rows.length, 14, "all direct, logging, subclass and precedence controls ran");
  assert.deepEqual(rows[9], ["logging", "old\nbefore\nafter\n"]);
  const head = spawnSync(process.execPath, [join(__dirname, "../src/cli.js"), cases], {
    encoding: "utf8", timeout: 120000,
  });
  assert.equal(head.status, 0, head.stderr);
  assert.equal(head.stderr, "");
  assert.equal(head.stdout, oracle.stdout);
});
