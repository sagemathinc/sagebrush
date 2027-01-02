import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const rows = __dirname + "/../../test/scipy_sparse_numpy";
const run = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args],
  { encoding: "utf8" }).trimEnd().split("\n");

test("numpy's functions of a sparse array call its own methods and operators, as with SciPy 1.18.1", () => {
  const got = run(rows + ".py");
  const want = readFileSync(rows + ".out", "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => assert.equal(got[i], line));
});

test("np.size, np.real and np.reshape of other objects", () => {
  assert.deepEqual(run("-c", `
import numpy as np
from fractions import Fraction
class Own:
    size = 7
    shape = (7, 1)
    def real(self): return "a method"
    def __float__(self): return 2.5
print(np.size(Own()), np.size(Own(), 0), np.size(5), np.size("ab"), np.size(np.float32(1)), np.size(np.ones((2, 3)), 1))
print(np.real(Fraction(1, 3)), np.imag(Fraction(1, 3)), np.real(5), np.imag(np.arange(2)))
print(np.reshape(range(4), (2, 2)).tolist(), np.nonzero([0, 3])[0].tolist())
`), ["7 7 1 1 1 3", "1/3 0 5 [0 0]", "[[0, 1], [2, 3]] [1]"]);
});

test("np.size along one axis, several and one that isn't there, as NumPy 2.5.1 prints them", () => {
  assert.deepEqual(run("-c", `
import numpy as np
a = np.ones((2, 3, 4))
print(np.size(a), np.size(a, -1), np.size(a, (0, 1)), np.size(a, [0, 1]), np.size(a, ()), np.size([[1, 2, 3]], 1), np.size(a, True))
for x, axis in ((a, 3), (a, (0, 0)), (a, 1.0), ([1, 2], 1), (5, 0), (a, "a")):
    try:
        print(np.size(x, axis))
    except Exception as e:
        print(type(e).__name__ + ":", e)
`), ["24 4 6 6 1 3 3", "AxisError: axis 3 is out of bounds for array of dimension 3", "ValueError: repeated axis",
    "TypeError: 'float' object is not iterable", "AxisError: axis 1 is out of bounds for array of dimension 1",
    "AxisError: axis 0 is out of bounds for array of dimension 0", "TypeError: 'str' object cannot be interpreted as an integer"]);
});
