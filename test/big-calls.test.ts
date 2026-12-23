import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Calls with hundreds of thousands of positional arguments, f(*xs)
// (test/big_calls_cases.py): compiled functions, methods, classes and the
// variadic builtins take them as CPython does, through array forms rather
// than a JS spread (V8 puts spread arguments on the stack: a RecursionError).
const TEST = __dirname + "/../../test/";
test("f(*xs) with 300,000 arguments: functions, methods, classes, struct.pack, print, min/max, format, set operations, gcd, zip, as CPython", () => {
  const want = execFileSync("python3", [TEST + "big_calls_cases.py"], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "big_calls_cases.py"], { encoding: "utf8", timeout: 120000 });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `line ${i + 1}`);
});

// (the same for a[i:j] = xs, del a[i:j:k] and the widths of an array printed in full)
test("slice assignment and deletion of lists: 300,000 items, and every small slice, as CPython", () => {
  const want = execFileSync("python3", [TEST + "big_slices_cases.py"], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "big_slices_cases.py"], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(got.split("\n"), want.split("\n"));
});

test("numpy: a float array of 200,000 elements printed in full", () => {
  const src = "import numpy as np\nnp.set_printoptions(threshold=10**9)\ns = repr(np.arange(200000)/8)\nprint(len(s), s[:40], s[-40:])\ns = repr(np.arange(1, 200001)*1e-9)\nprint(len(s), s[:40], s[-40:])";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(got, "3350000 array([0.0000000e+00, 1.2500000e-01, 2.5 9625e+04, 2.4999750e+04, 2.4999875e+04])\n2880000 array([1.00000e-09, 2.00000e-09, 3.00000  1.99998e-04, 1.99999e-04, 2.00000e-04])\n"); // NumPy 2.5.1's
});
