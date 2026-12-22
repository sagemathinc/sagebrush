import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// #4191: a course's resampling loop ran 10-20x slower than CPython; operator.index of an exact int, a reduction's
// single int axis or axis=None, and a float64 mean's quotient now take fast paths. They give what the general paths
// give: compared with CPython's NumPy (test/numpy_loop_fast_paths_cases.py).
const TEST = __dirname + "/../../test/";
test("the loop fast paths give NumPy's results", () => {
  const name = "numpy_loop_fast_paths_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
