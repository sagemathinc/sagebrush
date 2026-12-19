import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

test("scipy.sparse and csgraph match SciPy 1.18.1 and NumPy 2.5.1", () => {
  const rows = __dirname + "/../../test/scipy_sparse_cases";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", rows + ".py"], { encoding: "utf8" });
  assert.equal(got, readFileSync(rows + ".out", "utf8"));
});
