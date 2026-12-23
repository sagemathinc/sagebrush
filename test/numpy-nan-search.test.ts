import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// np.searchsorted and np.digitize compared with Python's < (a NaN, never less
// nor greater, landed anywhere) and digitize flipped the side for decreasing
// bins: both search in NumPy's sort order, NaN after every number, +inf too,
// complex numbers by real then imaginary part, NaNs last, and digitize's
// decreasing bins are searched reversed on the same side, as NumPy's. The
// searches are NumPy's own binary searches (numeric and generic), so interior
// NaNs and unsorted arrays give NumPy's index; strings, bytes and objects
// search by their own <; digitize's bins cast to float64 under the safe rule
// (test/numpy_nan_search_cases.py; its expected output, .out, is NumPy 2.5.1's).
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
test("searchsorted and digitize order NaN last, as NumPy's", () => {
  const name = "numpy_nan_search_cases";
  const want = readFileSync(TEST + name + ".out", "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, TEST + name + ".py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name}.out line ${i + 1}`);
});
