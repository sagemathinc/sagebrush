import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// np.repeat's counts (broadcast, lengths, negative and unconvertible counts): compared with CPython's
// NumPy, line by line, test/numpy_repeat_cases.py.
const TEST = __dirname + "/../../test/";
test("np.repeat's counts, as NumPy's", () => {
  const name = "numpy_repeat_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8", timeout: 120_000 }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
