import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// None into a float, complex or bool array is NumPy's NaN or False, through
// every way a value goes in (test/numpy_none_nan_cases.py), compared with
// CPython's NumPy.
const TEST = __dirname + "/../../test/";
test("None into a numeric array converts as NumPy's: NaN, NaN in both parts, False, int()'s TypeError", () => {
  const name = "numpy_none_nan_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});
