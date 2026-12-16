import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// np.concatenate's shape errors were a broadcast failure (or always named
// dimension 0 and the array at index 1); NumPy names the dimension and the
// index of the array that differs. Compared with CPython's NumPy, line by
// line: test/numpy_concatenate_shape_cases.py.
const TEST = __dirname + "/../../test/";
test("np.concatenate refuses mismatched shapes in NumPy's words, and joins the matching ones", () => {
  const name = "numpy_concatenate_shape_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
