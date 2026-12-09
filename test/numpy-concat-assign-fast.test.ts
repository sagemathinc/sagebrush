import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// np.concatenate's and slice assignment's same-dtype float paths give what the
// general paths gave: compared with CPython's NumPy, line by line,
// test/numpy_concat_assign_fast_cases.py.
const TEST = __dirname + "/../../test/";
test("np.concatenate and slice assignment of same-dtype floats, as NumPy", () => {
  const name = "numpy_concat_assign_fast_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8", timeout: 120_000 }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
