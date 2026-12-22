import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// #3971: a freshly allocated array with no elements had C-order strides
// (np.linspace(0, 1, 0).strides was (8,), np.zeros((0, 3)).strides (24, 8)),
// where NumPy's are all 0; views and reshapes keep theirs, as NumPy's.
// Compared with CPython's NumPy: test/numpy_empty_strides_cases.py.
const TEST = __dirname + "/../../test/";
test("arrays with no elements have NumPy's strides: all 0 when freshly allocated, a view's or reshape's own", () => {
  const name = "numpy_empty_strides_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
