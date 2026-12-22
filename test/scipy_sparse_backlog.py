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
each("sin", lambda C: C([[0., 1.]]).sign())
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
