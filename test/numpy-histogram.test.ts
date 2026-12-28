// np.histogram's edges, refusals and named rules, np.logaddexp of equal numbers and np.reciprocal of the integer 0,
// against NumPy 2.5.1's recorded output (its x86-64 build, for the last).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TEST = __dirname + "/../../test/";
test("np.histogram, np.logaddexp and np.reciprocal as NumPy 2.5.1", () => {
  const want = readFileSync(TEST + "numpy_histogram_cases.out", "utf8").split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "numpy_histogram_cases.py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i]);
});
