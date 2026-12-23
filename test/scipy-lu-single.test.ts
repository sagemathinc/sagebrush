import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// scipy.linalg.lu_factor of singular matrices in single precision: always the warning, where SciPy's rounding can hide it
test("lu_factor in single precision warns of every singular matrix, and of no other", () => {
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", __dirname + "/../../test/scipy_lu_single_cases.py"], { encoding: "utf8" });
  assert.equal(got.trim(), "ok 525 True");
});
