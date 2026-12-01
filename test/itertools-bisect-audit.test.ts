import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const cases = __dirname + "/../../test/itertools_bisect_audit_cases";
const cli = __dirname + "/../src/cli.js";
const want = readFileSync(cases + ".out", "utf8").trimEnd().split("\n");
const teeSize = 13;

function check(rows: number[], heapMiB: number) {
  const got = execFileSync(process.execPath, [
    `--max-old-space-size=${heapMiB}`, cli, cases + ".py", ...rows.map(String),
  ], { encoding: "utf8", timeout: 30_000 }).trimEnd().split("\n");
  assert.equal(got.length, rows.length);
  for (let i = 0; i < rows.length; i++) assert.equal(got[i], want[rows[i] - 1]);
}

// The B1030 reproductions and controls, recorded with CPython 3.14.6.
test("B1030 iterator state, comparison callbacks and bounds", () => {
  const rows = want.map((_, i) => i + 1).filter((i) => i !== teeSize);
  check(rows, 256);
});

test("tee fits 1,228,801 forks within the 1,200 MiB heap's budget", () => {
  check([teeSize], 1200);
});
