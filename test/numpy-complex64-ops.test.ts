import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// complex64 arithmetic as NumPy's single-precision loops, each step rounded to float32 (division, product,
// integer powers, reciprocal), np.complex64's parts rounded to float32 on construction, and its repr and str
// in float32's shortest digits (audit B1517 #5): test/numpy_complex64_ops_cases.py against CPython's NumPy.
const TEST = __dirname + "/../../test/";
test("complex64 division, product, powers and reciprocal are NumPy's to the bit; its parts and repr are float32's", () => {
  const name = "numpy_complex64_ops_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
