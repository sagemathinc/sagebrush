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

test("array and asarray: a scalar result and a buffer are never shared, and order is checked", () => {
  const out = py(`
import numpy as np

z = np.array(1 + 2j, np.complex64)
y = z * z
for f in (np.array, np.asarray):
    for x, kw in ((y, {"copy": False}), (bytearray(b"ab"), {"copy": False}), (bytearray(b"ab"), {"copy": False, "dtype": float}),
                  ([1], {"order": "X"}), (z, {"order": "Fortran"})):
        try:
            print(f(x, **kw))
        except Exception as e:
            print(type(e).__name__, str(e).splitlines()[0][:60])
    print(f(y, copy=None) is y, f(z, copy=None) is z)
`);
  // (a buffer without a cast is shared in NumPy; refused by name here)
  const each = `ValueError Unable to avoid copy while creating an array as requested.
NotImplementedError an array sharing a bytearray's or memoryview's memory (copy=
ValueError Unable to avoid copy while creating an array as requested.
ValueError order must be one of 'C', 'F', 'A', or 'K' (got 'X')
ValueError order must be one of 'C', 'F', 'A', or 'K' (got 'Fortran')
False True
`;
  assert.equal(out, each + each);
});

// CPython 3.14.10, NumPy 2.5.1 (every row of numpy-tests/test_matrix.py is compared with NumPy itself)
test("numpy.matrix: comparisons, truth, in-place operators, powers, indexing, reductions and refused copies", () => {
  const out = py(`
import numpy as np

m, n = np.matrix([[1, 2], [3, 4]]), np.matrix([[1, 2], [3, 4]])
A = np.array([[1, 1], [1, 1]])
print(np.all(m == n), np.any(m != n), np.all(m.T.T == m), np.all(np.asarray(m) == m), bool(np.matrix([[0]])))
print((1 == m).tolist(), (A == m).tolist())
B = A
A += m
print(type(A).__name__, B.tolist())
k = n
k += 1
k *= 2.5
print(n.tolist(), (m ** np.array(2)).tolist(), (np.array(2) * m).tolist())
for x in (m[[0, 1], 0], m[..., 0], np.sum(m, axis=1), m.mean(0), np.argmax(m, axis=1), m - np.sum(m, axis=1), np.linalg.inv(m) @ m):
    print(type(x).__name__, x.shape, np.round(x).tolist())
p = np.asmatrix(np.arange(6).reshape(2, 3).T)
for f in (np.asarray, np.array):
    try:
        print(f(p, np.float64, order="F", copy=False))
    except ValueError:
        print("ValueError")
    print(f(np.poly1d([1, 2]), copy=False))
`);
  assert.equal(out, `True False True True False
[[True, False], [False, False]] [[True, False], [False, False]]
ndarray [[2, 3], [4, 5]]
[[5, 7], [10, 12]] [[7, 10], [15, 22]] [[2, 4], [6, 8]]
matrix (2, 1) [[1], [3]]
matrix (2, 1) [[1], [3]]
matrix (2, 1) [[3], [7]]
matrix (1, 2) [[2.0, 3.0]]
matrix (2, 1) [[1], [1]]
matrix (2, 2) [[-2, -1], [-4, -3]]
matrix (2, 2) [[1.0, 0.0], [0.0, 1.0]]
ValueError
[1 2]
ValueError
[1 2]
`);
});

// SciPy 1.18.1
test("expm, sinm and cosm of a matrix with an Inf or NaN; a strided matrix's 1- and Inf-norms keep float32", () => {
  const out = py(`
import numpy as np
from scipy import linalg as la

nan, inf = np.nan, np.inf
for f in (la.sinm, la.cosm, la.expm):
    for a in ([[nan, 1], [0, 1]], [[1, inf], [0, 1]], [[nan]], [[inf, 0], [0, 0]], [[[0, 0], [0, 0]], [[nan, 1], [0, 1]]]):
        print(f(a).tolist())
    print(np.isnan(f([[complex(0, inf), 1], [0, 1]]).imag).all())
x = np.arange(24, dtype=np.float32).reshape(4, 6)
for a in (x, x.T, x[::2, ::2], x[::-1], x[:, 1:4].T):
    print(*[type(la.norm(a, o)).__name__ for o in (1, np.inf)], la.norm(a, 1), la.norm(a, np.inf))
`);
  assert.equal(out, `[[nan, nan], [nan, nan]]
[[nan, nan], [nan, nan]]
[[nan]]
[[nan, 0.0], [0.0, 0.0]]
[[[0.0, 0.0], [0.0, 0.0]], [[nan, nan], [nan, nan]]]
True
[[nan, nan], [nan, nan]]
[[nan, nan], [nan, nan]]
[[nan]]
[[nan, 0.0], [0.0, 1.0]]
[[[1.0, 0.0], [0.0, 1.0]], [[nan, nan], [nan, nan]]]
True
[[nan, nan], [nan, nan]]
[[nan, nan], [nan, nan]]
[[nan]]
[[inf, 0.0], [0.0, 1.0]]
[[[1.0, 0.0], [0.0, 1.0]], [[nan, nan], [nan, nan]]]
True
float float 56.0 123.0
float float 123.0 56.0
float32 float32 20.0 42.0
float32 float32 56.0 123.0
float32 float32 60.0 48.0
`);
});

// CPython 3.14.10, NumPy 2.5.1
test("a function that keeps numpy.matrix is no frame of a warning's stacklevel, and np.concat is np.concatenate", () => {
  const out = py(`
import warnings
import numpy as np

print(np.concat is np.concatenate, type(np.concat([np.matrix([1]), np.matrix([2])])).__name__)
def at(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        f()
    print([(x.category.__name__, x.filename == at.__code__.co_filename, x.lineno) for x in w])
at(lambda: np.linalg.qr([[1.0]], "full"))
m = np.matrix([[1.0]])
at(lambda: np.linalg.qr(m, "full"))
class I:
    def __index__(self):
        return True
at(lambda: np.concatenate([[[1]], [[2]]], I()))
`);
  assert.equal(out, `True matrix
[('DeprecationWarning', True, 11)]
[('DeprecationWarning', True, 13)]
[('DeprecationWarning', True, 17)]
`);
});

// (numpy-tests/test_matrix_walk.py holds every function's result type to NumPy's)
test("a later * of a function's result is the matrix product; a function whose matrix result isn't NumPy's is refused", () => {
  const out = py(`
import numpy as np

m = np.matrix([[1, 2], [3, 4]])
for x in (np.multiply(m, m), np.equal(m, m), np.conj(m), np.float_power(m, 2), np.gcd(m, 2), np.dot(m, m), np.vstack([m, m])[1:3]):
    print((x * m).tolist())
for f in (lambda: np.atleast_3d(m), lambda: np.intersect1d(m, m, True), lambda: np.trapezoid(m, [0, 1])):
    try:
        print(f())
    except NotImplementedError as e:
        print(e)
`);
  assert.equal(out, `[[13, 18], [57, 82]]
[[4, 6], [4, 6]]
[[7, 10], [15, 22]]
[[13.0, 18.0], [57.0, 82.0]]
[[7, 10], [7, 10]]
[[37, 54], [81, 118]]
[[15, 22], [7, 10]]
numpy.atleast_3d of a numpy.matrix is not supported yet: use np.asarray(m)
numpy.intersect1d (with assume_unique) of a numpy.matrix is not supported yet: use np.asarray(m)
numpy.trapezoid (with x) of a numpy.matrix is not supported yet: use np.asarray(m)
`);
});
