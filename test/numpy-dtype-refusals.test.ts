import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("NumPy dtype refusals preserve errors for invalid inputs", () => {
  const file = __dirname + "/../../test/numpy_dtype_refusals.py";
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", file, "--sagebrush"], { encoding: "utf8" });
  assert.equal(out, "157 rows, 0 failed\n");
});
