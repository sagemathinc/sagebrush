import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// NumPy scalars had none of the ndarray methods (np.int64(10).sum() was an
// AttributeError, so a course helper's table.sum(axis=0).sum() failed, #4153):
// a 0-d array's, a 0-d result the scalar, as NumPy's. Compared with CPython's
// NumPy (test/numpy_scalar_methods_cases.py).
const TEST = __dirname + "/../../test/";
test("NumPy scalars' ndarray methods are NumPy's", () => {
  const name = "numpy_scalar_methods_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
