import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// float32 copied element by element keeps its bits (a signaling NaN stays signaling): compared with CPython's
// NumPy, line by line, test/numpy_f32_bits_cases.py.
const TEST = __dirname + "/../../test/";
test("float32 assignment, copies and gathers keep a signaling NaN's bits, as NumPy", () => {
  const name = "numpy_f32_bits_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8", timeout: 120_000 }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
