import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// One-operand ufuncs (np.exp, np.sin ...) on an np.float64 or a Python float
// take a fast path, in lib/numpy's ufunc call and the runtime's u_ functions
// (#4191): every result as master gave it, bit for bit, NaN signs included
// (test/numpy_scalar_ufunc_cases.expected is master 9b20aafb's output; it
// differs from NumPy's where master does, a last bit of tanh and some NaN
// signs, tracked separately; deg2rad and rad2deg since take NumPy's one
// constant, x * (pi / 180), and their bits are NumPy's).
const TEST = __dirname + "/../../test/";
test("one-operand ufuncs on a float64 scalar give master's bits", () => {
  const want = readFileSync(TEST + "numpy_scalar_ufunc_cases.expected", "utf8").split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "numpy_scalar_ufunc_cases.py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `numpy_scalar_ufunc_cases.py line ${i + 1}`);
});
