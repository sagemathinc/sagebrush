import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// np.deg2rad of float32 (and int16, computed in float32) bit for bit as NumPy's: compared with CPython's NumPy,
// line by line, test/numpy_deg2rad_f32_cases.py.
const TEST = __dirname + "/../../test/";
test("float32 deg2rad and radians (arrays, strided, scalars, int16) round in float32 as NumPy's", () => {
  const name = "numpy_deg2rad_f32_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8", timeout: 120_000 }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
