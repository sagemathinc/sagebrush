import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const dir = __dirname + "/../../test/";

test("B108 arithmetic, comparison, iterator, sorting and cache regressions", () => {
  const want = readFileSync(dir + "audit_b108_cases.out", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [
    "--max-old-space-size=256", __dirname + "/../src/cli.js", dir + "audit_b108_cases.py",
  ], { encoding: "utf8", timeout: 60_000 }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (const [i, row] of want.entries()) assert.equal(got[i], row, "B108 row " + row.split(" ", 1)[0]);
});
