// np.where's result is in its operands' order in memory, so a sum of it ends in the same digit as NumPy's.
// The expected lines are NumPy 2.5.1's.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("np.where of transposed arrays: strides, values and the sum", () => {
  const out = execFileSync(process.execPath, ["dist/src/cli.js", "-c", `
import numpy as np
a, c, y = (np.arange(12.) / 7).reshape(3, 4).T, np.arange(12.).reshape(4, 3), np.arange(3.)
b = (np.arange(24.) / 7).reshape(4, 3, 2).T
for r in (np.where(a > 1, a, 0), np.where(a > 1, c, a), np.where(y > 1, a, 2), np.where(a[::-1] > 1, a, a[:, ::-1]), np.where(b > 1, b, b[0]), np.where(b > 1, 1, 0),
          np.where(a[:1] > 0, a[:1], y), np.where(a[:0] > 0, a[:0], 1.)):
    print(r.shape, r.strides, r.ravel()[-2:].round(3).tolist(), repr(float(r.sum())))
`], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [
    "(4, 3) (8, 32) [0.0, 1.571] 5.428571428571429",
    "(4, 3) (24, 8) [1.0, 11.0] 30.0",
    "(4, 3) (8, 32) [2.0, 1.571] 21.428571428571427",
    "(4, 3) (8, 32) [1.0, 1.571] 14.0",
    "(2, 3, 4) (8, 16, 48) [2.429, 3.286] 38.857142857142854",
    "(2, 3, 4) (8, 16, 48) [1, 1] 16.0",
    "(1, 3) (24, 8) [0.571, 1.143] 1.7142857142857142",
    "(0, 3) (0, 0) [] 0.0",
  ]);
});
