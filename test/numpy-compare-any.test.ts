// == and != of an array with Sage objects, and of a dictionary or a permutation with an array on its right: the
// array's answer for each value, whichever side it is on. Expected values from Sage 10.10. (Plain Python objects:
// numpy-tests/test_compare_any.py, against NumPy.)
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
const run = (code: string) => execFileSync(process.execPath, [cli, "--sage", "-c", code], { encoding: "utf8" }).trim().split("\n");

test("an array compared with a Sage object answers for each value", () => {
  assert.deepEqual(run(`
import numpy as np
a, o = np.array([1, 2]), np.array([1, None], object)
R.<x> = QQ[]
L.<q> = PowerSeriesRing(QQ)
K.<c> = NumberField(x^2 - 2)
def show(r):
    return r.tolist() if isinstance(r, np.ndarray) else f"{type(r).__name__} {r}"
for v in (1, 1/2, RR(1), pi, x, c, K(1), GF(7)(1), QQbar(2).sqrt(), CDF(1), RIF(1), 1/x, q):
    print(show(a == v), show(v == a), show(a != v), show(v != a), show(o == v), show(o != v))
p = SymmetricGroup(3)([2, 1])
print(show(p != a), show(a != p), show(p != o), show(p == a))
from collections import OrderedDict
print(show(OrderedDict({1: 2}) != a), show(OrderedDict({1: 2}) == a), OrderedDict({1: 2}) != OrderedDict({1: 2}), OrderedDict() != 3)
`), [
    "[True, False] [True, False] [False, True] [False, True] [True, False] [False, True]",
    "[False, False] [False, False] [True, True] [True, True] [False, False] [True, True]",
    "[True, False] [True, False] [False, True] [False, True] [True, False] [False, True]",
    "[False, False] [False, False] [True, True] [True, True] [False, False] [True, True]",
    "[False, False] [False, False] [True, True] [True, True] [False, False] [True, True]",
    "[False, False] [False, False] [True, True] [True, True] [False, False] [True, True]",
    "[True, False] [True, False] [False, True] [False, True] [True, False] [False, True]",
    "[True, False] [True, False] [False, True] [False, True] [True, False] [False, True]",
    "[False, False] [False, False] [True, True] [True, True] [False, False] [True, True]",
    "[True, False] [True, False] [False, True] [False, True] [True, False] [False, True]",
    "[True, False] [True, False] [False, True] [False, True] [True, False] [False, True]",
    "[False, False] [False, False] [True, True] [True, True] [False, False] [True, True]",
    "[False, False] [False, False] [True, True] [True, True] [False, False] [True, True]",
    "[True, True] [True, True] [True, True] [False, False]",
    "[True, True] [False, False] False True",
  ]);
});

test("savefig takes a color given as an array", () => {
  assert.deepEqual(run(`
import io
import numpy as np
import matplotlib.pyplot as plt
plt.plot([1, 2])
def svg(c):
    b = io.BytesIO()
    plt.savefig(b, format="svg", facecolor=c)
    return b.getvalue()
print([b"#ff8000" in svg(c).lower() for c in (np.array([1.0, 0.5, 0.0]), (1.0, 0.5, 0.0), "auto")])
`), ["[True, True, False]"]);
});

test("a ComplexField number, an interval, a residue and an algebraic number on the left of an array", () => {
  assert.deepEqual(run(`
import numpy as np
a = np.array([1, 2]); z = ComplexField(100)(1)
print((z == a).tolist(), (a == z).tolist(), (z != a).tolist())
for w in (RIF(1), RIF(0, 3), GF(7)(1), QQbar(1)):
    print((a < w).tolist(), (w < a).tolist(), (a >= w).tolist(), (w >= a).tolist())
`), [
    "[True, False] [True, False] [False, True]",
    "[False, False] [False, True] [True, True] [True, False]",
    "[False, False] [False, False] [False, False] [False, False]",
    "[False, False] [False, True] [True, True] [True, False]",
    "[False, False] [False, True] [True, True] [True, False]",
  ]);
});
