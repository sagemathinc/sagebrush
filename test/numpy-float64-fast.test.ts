import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// np.float64's arithmetic and comparisons take a fast path, in lib/numpy and
// the runtime's operators (#4191): every result, type, warning and error as
// NumPy's. Compared with CPython's NumPy (test/numpy_float64_fast_cases.py).
const TEST = __dirname + "/../../test/";
test("np.float64's fast arithmetic is NumPy's", () => {
  const name = "numpy_float64_fast_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
test("np.float64's fast path keeps master's answers where NumPy refuses", () => {
  const name = "numpy_float64_fast_master_cases";
  const want = readFileSync(TEST + name + ".expected", "utf8").split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name + ".py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name}.py line ${i + 1}`);
});
