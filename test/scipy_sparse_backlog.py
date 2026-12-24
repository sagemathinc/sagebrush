"""Classes, formats, dtypes, shapes, values, stored entries and errors of sparse operators.

Regenerate the .out file with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1.
"""
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np
import scipy.sparse as s
from scipy.sparse import linalg

warnings.simplefilter("ignore")
R, nan, inf = s.csr_array, np.nan, np.inf
formats = ("csr", "csc", "coo", "lil", "dok", "dia")


def show(x):
    if isinstance(x, tuple):
        return "(" + ", ".join(map(show, x)) + ")"
    if s.issparse(x):
        stored = (dict(x.items()) if x.format == "dok" else x.rows.tolist() if x.format == "lil"
                  else x.offsets.tolist() if x.format == "dia"
                  else [c.tolist() for c in x.coords] if x.format == "coo" else [x.indptr.tolist(), x.indices.tolist()])
        return " ".join([type(x).__name__, str(x.dtype), str(x.shape), str(x.nnz), str(x.toarray().tolist()),
                         str(list(stored) if x.format == "dok" else stored)])
    if hasattr(x, "tolist"):
        return " ".join([type(x).__name__, str(x.dtype), str(x.shape), str(x.tolist())])
    return type(x).__name__ + " " + str(x)


def row(name, run):
    try:
        print(name, show(run()))
    except Exception as e:
        print(name, type(e).__name__ + ":", str(e).rstrip().replace("\n", "\\n"))


def bsr(a, **kw):
    return s.kron(R(np.ones((1, 1), dtype=np.asarray(a).dtype)), np.asarray(a), format="bsr")


def each(name, run, blocks=True):
    """One row for each class. blocks=False leaves out BSR, whose general constructor is refused."""
    for f in formats:
        for kind in ("array", "matrix"):
            row(name + " " + f + "_" + kind, lambda: run(getattr(s, f + "_" + kind)))
    if blocks:
        row(name + " bsr", lambda: run(bsr))


# Format of a negation, a complex quotient, an adjoint product and a mixed operator product.
each("negate", lambda C: -C([[1, 0], [2, 3]]))
each("negate bool", lambda C: -C([[True]]))
each("complex quotient", lambda C: C([[1j, 0], [2, 3]]) / 2)
each("adjoint", lambda C: linalg.aslinearoperator(C(np.array([[1j, 2], [0, 3]]))).H @ R([[1, 0], [0, 1]]))
for C in (s.csc_array, s.csr_array, s.csc_matrix, s.lil_array):
    for D in (s.csr_matrix, s.csc_array, s.coo_matrix):
        row("operator product " + C.__name__ + " " + D.__name__, lambda: linalg.aslinearoperator(C([[1.]])) @ D([[1.]]))

# A dense operand on either side.
dense, line = np.array([[3, 4], [5, 6]]), np.array([3, 4])
each("dense * a", lambda C: line * C([[1, 0], [0, 2]]))
each("a * dense", lambda C: C([[1, 0], [0, 2]]) * dense)
each("a * column", lambda C: C([[1, 0], [0, 2]]) * line[:, None])
each("dense @ a", lambda C: line @ C([[1, 0], [0, 2]]))
each("dense2 @ a", lambda C: dense @ C([[1, 0], [0, 2]]))
each("a / dense", lambda C: C([[1, 0], [0, 2]]) / dense)
each("a / row", lambda C: C([[1, 0], [0, 2]]) / line)
each("a / sparse", lambda C: C([[1, 0], [0, 2]]) / R([[1, 4], [0, 4]]))
each("complex a / sparse", lambda C: C([[1j, 0], [2, 3]]) / R([[1, 4], [0, 4]]))
each("dense / a", lambda C: dense / C([[1, 0], [0, 2]]))
row("singleton row", lambda: R([[1, 2]]) @ np.ones(2))
row("singleton coo", lambda: s.coo_array([[1, 2]]) @ np.ones(2))

# Broadcasting only stretches the dense operand of a sum.
for name, f in (("+", lambda a, b: a + b), ("-", lambda a, b: a - b), ("==", lambda a, b: a == b), ("<", lambda a, b: a < b),
                ("*", lambda a, b: a * b), ("@", lambda a, b: a @ b), ("/", lambda a, b: a / b), ("**", lambda a, b: a ** b),
                ("//", lambda a, b: a // b), ("%", lambda a, b: a % b)):
    for label, a, b in (("rank", np.array([[3, 4]]), R([1, 2])), ("rank r", R([1, 2]), np.array([[3, 4]])),
                        ("shape", np.ones((3, 2)), R([[1, 2]])), ("bad", np.ones((3, 3)), R([[1, 2]])),
                        ("bad vector", np.ones(3), R([[1, 2]])), ("stretch", np.array([3]), R([[1, 2]])),
                        ("0-d", np.array(1), R([[1, 2]])), ("0-d r", R([[1, 2]]), np.array(1)),
                        ("0-d zero", np.array(0), R([[1, 2]])), ("sparse", R([[1, 2]]), R([1, 2])),
                        ("list", [3, 4], R([[1, 2]])), ("none", None, R([[1, 2]]))):
        # (NumPy hands Python's // and % a scalar of a one-element array, and names it in the message)
        if name in ("//", "%") and label in ("rank r", "0-d r") or label + name == "none@":
            continue
        row(label + " " + name, lambda: f(a, b))
each("== 0-d", lambda C: C([[1, 2], [0, 3]]) == np.array(2))
each("< 0-d", lambda C: C([[1, 2], [0, 3]]) < np.array(2))
each("!= nan", lambda C: C([[1, 2], [0, 3]]) != nan, blocks=False)
each("== shape", lambda C: C([[1, 2], [0, 3]]) == R([[1, 2]]))
each("<= sparse", lambda C: C([[1, 2], [0, 3]]) <= R([[1, 0], [-1, 5]]))
each("complex <", lambda C: C([[1 + 2j, 1], [0, 3]]) < R([[1 + 3j, 0], [1j, 3]]))

# Dimension errors through an operator.
L = linalg.aslinearoperator(np.eye(2))
for name, f in (("left matrix", lambda: np.ones((1, 3)) @ L), ("left vector", lambda: np.ones(3) @ L),
                ("left sparse", lambda: R((1, 3)) @ L), ("right matrix", lambda: L @ np.ones((3, 1))),
                ("right vector", lambda: L @ np.ones(3)), ("right sparse", lambda: L @ R((3, 1))),
                ("left scalar", lambda: 2 @ L), ("quotient", lambda: L / np.ones(2)),
                ("left good", lambda: R([[1, 2]]) @ L), ("vector good", lambda: np.array([1, 2]) @ L)):
    row("operator " + name, f)

# A narrow or unsigned sparse operand is promoted before a subtraction, and casting= is honoured.
for dtype, data in (("uint8", [[7, 1]]), ("int8", [[-128, 1]]), ("bool", [[True, False]])):
    each("dense - " + dtype, lambda C: np.array([[5, 0]]) - C(np.array(data, dtype=dtype)))
each("0 - uint8", lambda C: 0 - C(np.array([[7, 1]], dtype="uint8")))
each("casting", lambda C: C([[1.5]]).astype("int64", casting="same_kind"))
each("casting ok", lambda C: C([[1.5]]).astype("float32", casting="same_kind"))
each("astype object", lambda C: C([[1.5]]).astype(object))

# Duplicates wrap in their own dtype, and conversions between compressed formats keep them.
for dtype, v in (("bool", [1, 1, 1]), ("int8", [127, 1, 3]), ("uint8", [255, 1, 3])):
    a = R((np.array(v, dtype=dtype), [0, 0, 1], [0, 2, 3]), shape=(2, 2))
    row("duplicates " + dtype, lambda: (a.tocsc(), a.tocsc().tocsr(), s.csc_array(a), a.sum(axis=0), a.sum(axis=1), a.mean()))
    row("duplicates sum " + dtype, lambda: (a.sum(), a.toarray()))
    row("minus false", lambda: R((np.array([True, True]), [0, 0], [0, 2]), shape=(1, 1)) - R([[False]]))

# nan and inf times a stored or implicit zero.
z = R(([0., 1.], [0, 1], [0, 2]), shape=(1, 2))
row("nan sparse", lambda: R([[1., nan]]).multiply(R([[1., 0.]])))
row("inf sparse", lambda: R([[inf, 2.]]).multiply(z))
row("inf dense", lambda: z.multiply(np.array([[inf, 2.]])))
row("inf scalar", lambda: z * inf)
row("inf product", lambda: z @ np.array([inf, 1.]))
row("dia product", lambda: s.dia_array(([[0., 1.]], [0]), shape=(2, 2)) @ np.array([inf, 1.]))
row("dia nan", lambda: s.dia_array([[0., 1.], [0., 2.]]).multiply(np.array([nan, 4.])))

# out= has to have the shape of the result.
for C in (R, s.coo_array, s.dia_array, s.lil_array):
    for shape in ((2,), (1, 2)):
        def total(method):
            out = np.full(shape, 9.)
            try:
                return getattr(C([[1, 2], [3, 4]]), method)(axis=0, out=out) is out, out
            except ValueError:
                return "ValueError", out
        row("sum out " + C.__name__ + str(shape), lambda: total("sum"))
        row("mean out " + C.__name__ + str(shape), lambda: total("mean"))
each("max out", lambda C: C([[1, 2]]).max(out=np.zeros(1)))
each("mean integer", lambda C: C([[1, 2], [3, 5]]).mean(dtype="int64"))
each("mean axis", lambda C: C([[1, 2], [3, 5]]).mean(axis=1))

# Formats and stored entries.
each("sum of formats", lambda C: C([[1, 0], [2, 3]]) + s.dok_array([[0, 1], [0, 1]]))
each("dok first", lambda C: s.dok_array([[0, 1], [0, 1]]) + C([[1, 0], [2, 3]]))
each("dia first", lambda C: s.dia_array([[0, 1], [0, 1]]) + C([[1, 0], [2, 3]]))
each("unsorted sum", lambda C: R(([1, 2, 3], [1, 0, 1], [0, 2, 3]), shape=(2, 2)) + C([[1, 0], [2, 3]]))
each("maximum", lambda C: C([[1, 0], [-2, 3]]).maximum(R([[0, -1], [0, 5]])))
each("minimum", lambda C: C([[1, 0], [-2, 3]]).minimum(-1), blocks=False)
each("maximum dense", lambda C: C([[1, 0], [-2, 3]]).maximum(dense))
each("power", lambda C: C([[1, 0], [-2, 3]]).power(3))
each("power dtype", lambda C: C([[1, 0], [-2, 3]]).power(2, dtype=float))
each("power zero", lambda C: C([[1, 0], [-2, 3]]).power(0))
each("conj", lambda C: C([[1j, 0], [-2, 3]]).conj())
each("real", lambda C: (C([[1j, 0], [-2, 3]]).real, C([[1j, 0], [-2, 3]]).imag))
each("nonzero", lambda C: C([[1, 0], [-2, 3]]).nonzero())
each("trace", lambda C: C([[1, 0], [-2, 3]]).trace(-1))
each("sign", lambda C: C([[0., 1.]]).sign())
each("nanmax", lambda C: C([[nan, 1.], [0, -1]]).nanmax(axis=0))
each("product", lambda C: C([[1, 2], [3, 4]]) @ s.csc_matrix([[0, 1], [1, 1]]))
each("row times column", lambda C: C([[1, 2]]).multiply(R([[3], [4]])))
each("transpose", lambda C: C([[1, 0, 2]]).T)
each("numpy", lambda C: (np.shape(C([[1, 0, 2]])), np.ndim(C([[1, 0, 2]])), np.transpose(C([[1, 0, 2]]))))


def after(a, f):
    f(a)
    return a


def add(a, b):
    a += b
    return a


def put(a, key, value):
    a[key] = value
    return a


for C in (getattr(s, f + "_array") for f in formats):
    name = " " + C.__name__
    row("setdiag" + name, lambda: after(C([[1, 0, 2], [0, 3, 0]]), lambda a: a.setdiag([7, 8], 1)))
    row("setdiag scalar" + name, lambda: after(C([[1, 0, 2], [0, 3, 0]]), lambda a: a.setdiag(9)))
    row("setdiag dtype" + name, lambda: after(C([[True, False], [True, True]]), lambda a: a.setdiag([2, 0], 0)))
    row("resize" + name, lambda: after(C([[1, 0, 2], [0, 3, 0]]), lambda a: a.resize((3, 2))))
    row("in place" + name, lambda: (lambda a: (add(a, R([[1, 1]])) is a, a))(C([[1, 0]])))
    row("rows" + name, lambda: tuple(C([[1, 0], [2, 3]])) if C is not s.dia_array else None)
row("dok vector", lambda: (len(s.dok_array([1, 0, 2])), 2 in s.dok_array([1, 0, 2]), str(list(s.dok_array([1, 0, 2]).keys()))))
row("dok scalar", lambda: s.dok_array([[1, 0]]) + 2)
row("empty kron", lambda: s.kron(R((1, 1), dtype=bool), R((1, 1), dtype=bool)))
row("index float", lambda: R([[1, 2]])[1.0])
row("index name", lambda: R([[1, 2]])["x"])
row("index pairs", lambda: s.lil_matrix([[1, 2], [3, 4]])[[0, 1], [0, 1, 0]])
B = bsr([[1, 2], [3, 4]])
row("bsr", lambda: (B.blocksize, B.data, (B + R([[1, 0], [0, 0]])).data, (B @ B).data, B.T.data, (B * 2).data))

# Elementwise products with an empty dense operand, and empty sparse ones.
for m, n in ((0, 3), (3, 0), (0, 0), (1, 3), (3, 1), (2, 3), (1, 1)):
    for shape in ((0, 3), (3, 0), (0, 0), (1, 0), (0, 1), (0,), (1,), (3,), (m, n), (1, n), (m, 1)):
        for name, f in (("multiply", lambda a, b: a.multiply(b)), ("/", lambda a, b: a / b), ("dense *", lambda a, b: b * a)):
            row("empty %s %s %s" % ((m, n), shape, name), lambda: f(R(np.ones((m, n))), np.ones(shape)))
each("empty", lambda C: (C((0, 3)).multiply(np.ones((0, 3))), C((0, 3)) @ np.ones(3), C((0, 3)) + C((0, 3)), C((0, 3)).sum(axis=0),
                         C((0, 3)) @ C((3, 2)), C((0, 3)) != C((0, 3))), blocks=False)
row("empty vector", lambda: R((3,)).multiply(np.ones((0, 3))))

# Repeated entries, hidden entries and explicit zeros.
twice = lambda dtype="int64", v=(1, 2): R((np.array(v, dtype=dtype), [0, 0], [0, 2]), shape=(1, 2))
row("repeated + dense", lambda: twice() + np.zeros((1, 2)))
row("repeated + sparse", lambda: (twice() + R([[0, 5]]), R([[0, 5]]) - twice(), twice().multiply(twice()), twice() @ R([[1, 2], [3, 4]])))
row("repeated coo", lambda: s.coo_array(([1, 2, 3], ([0, 0, 1], [1, 1, 0])), shape=(2, 2)) + np.ones((2, 2)))
row("repeated uint8", lambda: (twice("uint8", (200, 100)).sum(axis=1, dtype=int), twice("uint8", (200, 100)).sum(axis=0, dtype=int)))
row("repeated comparison", lambda: (twice() == R([[3, 0]]), twice() <= 2, twice() != 0))
row("unsorted slice", lambda: (R(([1, 2], [1, 0], [0, 2]), shape=(1, 2))[:], s.csr_matrix([[1, 2, 3]])[0, ::-1],
                               s.csc_matrix([[1], [2]])[::-1, 0], s.csr_matrix([[1, 2, 3]])[:, ::-1]))
row("hidden entries", lambda: after(s.dia_array((np.array([[1, 2, 3]]), [0]), shape=(2, 3)), lambda a: a.resize((3, 3))))
zeros = lambda: R(([1, 0, 2], [0, 1, 1], [0, 2, 3]), shape=(2, 2))
row("explicit zeros", lambda: (zeros().count_nonzero(axis=0), zeros().count_nonzero(axis=1), zeros().nonzero(), zeros().tocsc().count_nonzero(axis=0)))
row("repeated wide", lambda: R((np.array([1., 2.]), np.array([5, 5]), np.array([0, 0, 0, 0, 2])), shape=(4, 2**31 + 9)).sum(axis=1))

# Values that only one branch gets right.
three = np.arange(1, 10).reshape(3, 3)
each("times dense", lambda C: C([[1, 2, 0], [0, 3, 4], [6, 0, 5]]).multiply(three))
each("nan maximum", lambda C: C([[nan, 1.]]).maximum(R([[1., nan]])))
each("nan minimum", lambda C: C([[nan, 1.]]).minimum(R([[1., nan]])))
each("< nan", lambda C: C([[1., 2.]]) < nan, blocks=False)
each("0 - a", lambda C: 0 - C([[1, 2]]))
each("round", lambda C: round(C([[1.26, -2.74]]), 1))
each("own conj", lambda C: (lambda a: a.conj() is a)(C([[1., 2.]])))
row("operator / 4", lambda: (linalg.aslinearoperator(np.eye(2)) / 4) @ np.ones(2))
row("operator T", lambda: (linalg.aslinearoperator(np.array([[1j, 2]])).T @ np.array([[1j]]), linalg.aslinearoperator(np.array([[1j, 2]])).H @ np.array([[1j]])))
row("dok order", lambda: (lambda a: (put(a, (slice(0, 1), slice(0, 1)), R([[9]])), str([tuple(map(int, k)) for k in a.keys()])))(s.dok_array([[1, 2], [3, 4]])))
row("dok + 0", lambda: (s.dok_array([[0, 1], [2, 0]]) + 0, 0 + s.dok_array([[0, 1]]), sum([s.dok_array([[0, 1]])] * 2), s.dok_array([[0, 1]]) + 0.0))
row("dok large", lambda: (lambda a: (a.nnz, (a + 0).nnz, sum([a, a]).nnz))(put(s.dok_array((5000, 5000)), (0, 0), 1)))
for dtype in ("int8", "uint8", "int64"):
    for value in (128, 300, 1.5, nan, inf, 1e30):
        row("dok astype %s %s" % (dtype, value), lambda: s.dok_array([[value]]).astype(dtype) if dtype != "uint8" or value < 1000 else None)
L2 = s.lil_matrix([[1, 2], [3, 4]])
row("lil row list", lambda: L2[[9]])
row("lil column list", lambda: L2[:, [9]])
row("lil set row list", lambda: put(L2.copy(), [9], 1))
for values in ([1.5], [], [1.5, 2]):
    for shape in ((0, 2), (2, 2)):
        row("setdiag %s %s" % (values, shape), lambda: tuple(after(getattr(s, f + "_array")(np.zeros(shape, dtype=int)), lambda a: a.setdiag(values)).dtype
                                                             for f in formats))
row("index dtype", lambda: (lambda a, c: tuple(x.indices.dtype for x in (a + c, c + a, a.multiply(c), a @ c, a == c, a != c, c.tocsr())))(
    R(np.eye(2)), s.coo_array((np.ones(2), (np.array([0, 1]), np.array([0, 1]))), shape=(2, 2))))

# The operands' order in an error, a whole-array key, and a stack whose cast adds the repeated entries.
row("complex shapes", lambda: np.ones((3, 2)) < s.csr_array(np.ones((2, 3), dtype=complex)))
row("complex shapes r", lambda: s.csr_array(np.ones((2, 3), dtype=complex)) >= np.ones((3, 2)))
row("complex order", lambda: (R([[1j, 2, 1]]) > np.array([[0, 2, 1 + 1j]]), R([[1j, 2, 1]]) >= R([[0, 2, 1 + 1j]]), R([[nan + 1j, 1]]) <= np.array([[1j, 1]])))
row("whole key", lambda: R([[1, 0, 2]])[()])
row("cast stack", lambda: (s.vstack([twice(), twice()], dtype="float32"), s.vstack([twice(), twice()]), s.vstack([twice("uint8", (200, 100))], dtype=int)))
row("lil item", lambda: put(L2.copy(), (0, 0), np.array([1, 2, 3])))
row("lil item list", lambda: put(L2.copy(), (0, 0), [1, 2]))
row("lil diagonal", lambda: after(L2.copy(), lambda a: a.setdiag(np.array([[1, 2]]))))


# Shortcuts for small operands: patterns that differ, mixed dtypes, orders and pointers.
P, Q = R([[1, 0, 2], [0, 3, 0]]), R([[1, 2, 0], [0, 0, 3]])
row("patterns", lambda: (P + Q, P - Q, P.multiply(Q), P == Q, P <= Q, P != Q, P > Q, P.maximum(Q), P + R([[4, 0, 5], [0, 6, 0]])))
row("same columns", lambda: (R([[1, 0], [1, 1]]) + R([[1, 1], [0, 1]]), R([[0, 1], [0, 0]]) + R([[0, 0], [0, 1]]), R([[0, 1], [0, 0]]) == R([[0, 0], [0, 1]])))
row("mixed ==", lambda: (R([[1, 2]]) == R([[1.5, 2.]]), R([[1, 0]], dtype="int8") >= R([[1.5, -1]]), R([[True, False]]) <= R([[2, -1]])))
row("vectors ==", lambda: (R([1, 0, 2]) == R([1, 0, 3]), R([1, 0, 2]) <= R([0, 0, 3]), s.csc_array([[1, 0], [2, 0]]) == s.csc_array([[1, 0], [0, 0]])))
row("nan ==", lambda: (R([[nan, 1.]]) == R([[nan, 1.]]), R([[nan, 0.]]) != R([[nan, 0.]])))
row("scalar ==", lambda: (P == 2, P > 1, P != 1, P == 0, P < 1, P >= 0, s.csc_matrix([[1, 0], [2, 2]]) == 2))
row("wide sums", lambda: (R(([2**62] * 4, ([0] * 4, [0, 1, 2, 3])), shape=(1, 4)).sum(axis=1), R([[2**62] * 4]) @ np.ones(4, dtype=int), R([[2**62] * 4]) @ R([[3]] * 4)))
row("unsigned sums", lambda: [(a.sum(axis=0), a.sum(), a.sum(axis=1)) for a in (R([[200, 100], [100, 0]], dtype="uint8"),)][0])
row("bool sums", lambda: [(a.sum(axis=0), a.sum(), a.sum(axis=1)) for a in (s.lil_array([[True, True], [True, False]]),)][0])


def backwards():
    a = s.dok_array((2, 3))
    a[1, 2], a[1, 0], a[0, 1] = 1, 2, 3
    return a


row("dok backwards", lambda: (backwards().tocoo(), backwards().tocoo().tocsr().toarray(), backwards().tocsr().toarray(), backwards().tocsc().toarray(), backwards() @ np.ones(3), backwards() + backwards()))
row("dia corners", lambda: (lambda a: (a @ np.ones(3), a.T @ np.ones(2), a.tocsr()))(s.dia_array(([[1, 2, 3], [4, 5, 6], [7, 8, 9]], [-1, 0, 2]), shape=(2, 3))))
row("fraction stack", lambda: s.vstack([s.coo_array(([.6, .6], ([0, 0], [0, 0])), shape=(1, 1)), s.coo_array([[1.]])], dtype=int))
row("dense order", lambda: (np.array([[1], [2]]) - P, P - np.array([1, 2, 3]), P + np.array([[1, 2, 3]]), s.dok_array([[1, 0]]) + np.array([[1, 2]])))

# Reductions with out=, a cancelling mean, and the width of the accumulator.
big = 2**53 - 2
for c in ("array", "matrix"):
    for f in formats:
        F = getattr(s, f + "_" + c)
        row("cancelling mean %s_%s" % (f, c), lambda: tuple(F([[big, 3, -big]]).mean(axis=k) for k in (None, 0, 1))
            + (F([[big, 3, -big]]).mean(dtype=int),))
        for name in "sum", "mean":
            for axis in None, 0, 1:
                for shape in ((), (1,), (2,), (1, 1), (1, 2)) + ((2, 1),) * (axis != 0):
                    def reduce():
                        o = np.zeros(shape, dtype=int)
                        y = getattr(F([[1., 3.], [2., 6.]]), name)(axis=axis, out=o)
                        return y, o, y is o
                    row("%s into %s %s_%s axis=%s" % (name, shape, f, c, axis), reduce)
        for shape in (1,), (1, 1):
            row("int8 sum into float %s %s_%s" % (shape, f, c),
                lambda: F([[100, 100]]).sum(axis=1, dtype="int8", out=np.zeros(shape)))
        for dtype in "complex64", "float32", "int8":
            for divisor in 3., 1e-50, 0.:
                row("%s_%s %s / sparse %s" % (f, c, dtype, divisor), lambda: F([[1]], dtype=dtype) / F([[divisor]]))
        for name, value in (("wide", np.array([3, 300], dtype="int32")), ("complex", np.array([2j])), ("300", 300),
                            ("0-d", np.array(300)), ("2-d", np.array([[1, 2], [3, 4]])), ("nan", np.array([np.nan]))):
            def diagonal():
                a = F([[1, 0], [0, 2]], dtype="int8")
                try:
                    a.setdiag(value)
                except Exception as e:
                    return type(e).__name__, str(a.toarray().tolist())
                return a
            row("setdiag %s %s_%s" % (name, f, c), diagonal)
        for axes in None, (1, 0), (0, 1), (3, 0), (0, -2), (0, 0), (0,), 5:
            row("transpose %s %s_%s" % (axes, f, c), lambda: np.transpose(F([[1, 2]]), axes))
        m = s.csr_matrix([[2, 7]]).todense()
        for name, op in (("a + m", lambda a: a + m), ("m + a", lambda a: m + a), ("a - m", lambda a: a - m), ("m - a", lambda a: m - a)):
            row("%s %s_%s" % (name, f, c), lambda: op(F([[1, 2]])))
for name, op in (("<", lambda a, b: a < b), ("<=", lambda a, b: a <= b), (">", lambda a, b: a > b), (">=", lambda a, b: a >= b)):
    for z in complex(1, nan), complex(nan, 1), 2 + 1j, 2 - 1j, inf * 1j:
        row("complex %r %s dense" % (z, name), lambda: op(R([[z]]), np.array([[2.]])))
z = bsr(np.ones((2, 2))) - bsr(np.ones((2, 2)))
for name, op in (("+", lambda a, b: a + b), ("-", lambda a, b: a - b), ("*", lambda a, b: a.multiply(b))):
    row("empty bsr " + name, lambda: op(z, z))
    row("empty bsr %s bsr" % name, lambda: op(z, bsr(np.ones((2, 2)))))

# LinearOperator: boolean counts, 0-d operands, and the precision of scaled adjoints.
v = np.ones(2, dtype=bool)
B = linalg.aslinearoperator(R(np.ones((2, 2), dtype=bool)))
row("boolean operator", lambda: (B @ v, B.rdot(v), B.T @ v, B.H @ v, (B / 2) @ v, (B / 2).T @ v, (B / 2).H @ v, (B + B).T @ v, (B @ B).T @ v))
for dtype in "float32", "complex64", "int8", "float64":
    A = linalg.aslinearoperator(R([[3, 1], [0, 2]], dtype=dtype))
    x = np.ones(2, dtype=dtype)
    row("scaled operator " + dtype, lambda: ((A / 2) @ x, (A / 2).T @ x, (A / 2).H @ x, (2 * A).H @ x, (A * 2j).H @ x, ((A / 2) / 4).H @ x))
    row("0-d divisor " + dtype, lambda: ((A / np.array(2)) @ x, (A / np.array(2)).H @ x))
    row("0-d dot " + dtype, lambda: A.dot(np.array(2)))
    row("0-d rdot " + dtype, lambda: A.rdot(np.array(2)))

# Larger operands, canonical or not, against sums of digests.
def big(cls, dtype, seed, raw):
    rng = np.random.RandomState(seed)
    i, j, v = rng.randint(0, 40, 300), rng.randint(0, 30, 300), rng.randint(-60, 60, 300)
    v = (v / 8 if dtype[0] in "fc" else v).astype(dtype) + (1j if dtype[0] == "c" else np.zeros(1, dtype=dtype)[0])
    if not raw:
        return getattr(s, cls)((v.astype(dtype), (i, j)), shape=(40, 30))
    order = np.argsort(i if cls[:3] == "csr" else j, kind="stable")
    major, minor, m = (i, j, 40) if cls[:3] == "csr" else (j, i, 30)
    ptr = np.append(0, np.cumsum(np.bincount(major, minlength=m)))
    return getattr(s, cls)((v.astype(dtype)[order], minor[order], ptr), shape=(40, 30))


def digest(a):
    """Position-weighted sums of the stored arrays."""
    if not s.issparse(a):
        a = np.asarray(a)
        return a.dtype.name, a.shape, str(complex((a.ravel() * (np.arange(a.size) % 7 + 1.)).sum()))
    parts = [a.data] + ([a.indices, a.indptr] if a.format in ("csr", "csc") else list(a.coords) if a.format == "coo" else [])
    return (type(a).__name__, a.dtype.name) + tuple(str(complex((x.astype(complex) * (np.arange(x.size) % 7 + 1)).sum())) for x in parts)


for dtype in ("bool", "int8", "uint8", "int64", "float32", "float64", "complex128"):
    for cls in ("csr_array", "csc_matrix"):
        for raw in (False, True):
            a, b = big(cls, dtype, 1, raw), big(cls, dtype, 2, False)
            print("big", dtype, cls, raw, *[digest(f()) for f in (
                lambda: a + b, lambda: b.multiply(a), lambda: a != b, lambda: a == b, lambda: a < b, lambda: a @ b.T, lambda: a.T @ b,
                lambda: a.sum(axis=0), lambda: a.sum(axis=1), lambda: a @ np.ones(30), lambda: a @ np.ones((30, 2)), lambda: a + np.ones((40, 30)),
                lambda: a.maximum(b), lambda: a.tocsc() + b.tocoo())])
