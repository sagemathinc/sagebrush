import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// CPython 3.14.10, NumPy 2.5.1
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("array and asarray enforce copy and layout before prepending axes", () => {
  const out = py(`
import numpy as np

a = np.arange(6).reshape(2, 3)
for f in (np.array, np.asarray):
    for x, dtype, order in ((a, float, "K"), (a, None, "F"), (a.T, a.dtype, "C"),
                            (a[::-1], None, "A"), (a.T, None, "K"), ([1], None, "C")):
        try:
            b = f(x, dtype, order=order, copy=False)
            print(b is x, b.strides)
        except Exception as e:
            print(type(e).__name__, str(e).splitlines()[0])
    b = f(a.T, order="C", copy=None)
    print(b.strides, b.flags.owndata, b.tolist())
    print(f(a.T[::-1], float, order="A", copy=True).strides)
for x in (a[::-1], np.broadcast_to(a[0], a.shape), a.T):
    b = np.array(x, copy=None, ndmin=4)
    print(b.strides, b.flags.writeable, b.flags.owndata)
s = np.array(["ab", "cd"])[::-1]
b = np.asarray(s, "U2", copy=False)
print(b is s, b.flags.owndata, b.strides)

class Returns:
    def __array__(self, dtype=None, copy=None):
        return a

try:
    np.asarray(Returns(), a.dtype, copy=False, order="F")
except ValueError as e:
    print(str(e).splitlines()[0])
`);
  assert.equal(out, `ValueError Unable to avoid copy while creating an array as requested.
ValueError Unable to avoid copy while creating an array as requested.
ValueError Unable to avoid copy while creating a new array.
True (-24, 8)
True (8, 24)
ValueError Unable to avoid copy while creating an array as requested.
(16, 8) True [[0, 3], [1, 4], [2, 5]]
(8, 24)
ValueError Unable to avoid copy while creating an array as requested.
ValueError Unable to avoid copy while creating an array as requested.
ValueError Unable to avoid copy while creating a new array.
True (-24, 8)
True (8, 24)
ValueError Unable to avoid copy while creating an array as requested.
(16, 8) True [[0, 3], [1, 4], [2, 5]]
(8, 24)
(-48, -48, -24, 8) True False
(0, 0, 0, 8) False False
(8, 8, 8, 24) True False
False False (-8,)
Unable to avoid copy while creating an array as requested.
`);
});

test("matmul honors ufunc overrides and legacy matrix priority on either side", () => {
  const out = py(`
import numpy as np

a = np.arange(6).reshape(2, 3)

class Priority:
    __array_priority__ = 10

    def __array__(self, dtype=None, copy=None):
        return a.T

    def __rmatmul__(self, other):
        return "reflected"

class Override(Priority):
    def __array_ufunc__(self, ufunc, method, *args, **kw):
        return ufunc.__name__, method, args[0] is self

for x in (Priority(), Override()):
    print(a @ x, x @ a)
m = np.asmatrix(a.T)
for b in (a * m, m * a, a @ m, m @ a):
    print(type(b).__name__, np.asarray(b).tolist())
`);
  assert.equal(out, `reflected [[ 9 12 15]
 [12 17 22]
 [15 22 29]]
('matmul', '__call__', False) ('matmul', '__call__', True)
matrix [[5, 14], [14, 50]]
matrix [[9, 12, 15], [12, 17, 22], [15, 22, 29]]
matrix [[5, 14], [14, 50]]
matrix [[9, 12, 15], [12, 17, 22], [15, 22, 29]]
`);
});
