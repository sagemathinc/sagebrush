import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

test("Unicode decimal format indices and explicit zero-fill grouping match CPython", () => {
  const cases = join(__dirname, "../../test/format_index_padding_cases.py");
  const oracle = spawnSync("python3", ["-I", cases], { encoding: "utf8", timeout: 60000 });
  assert.equal(oracle.status, 0, oracle.stderr);
  assert.equal(oracle.stderr, "");
  const rows = oracle.stdout.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(rows.length, 112, "every field, padding and logging control ran");
  assert.deepEqual(rows.at(-2), ["logging decimal", ["value", "zero"]]);
  assert.deepEqual(rows.at(-1), ["logging padding", ["value", "0,001,234"]]);
  const head = spawnSync(process.execPath, [join(__dirname, "../src/cli.js"), cases], {
    encoding: "utf8", timeout: 120000,
  });
  assert.equal(head.status, 0, head.stderr);
  assert.equal(head.stderr, "");
  assert.equal(head.stdout, oracle.stdout);
});
