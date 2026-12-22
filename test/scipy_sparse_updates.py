"""Seed 20748. Regenerate with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1:

    python scipy_sparse_true_division_reference.py scipy_sparse_updates.py

That corrects LIL and DOK / and /= only. SciPy's own 17 lines for them are in scipy_sparse_updates.scipy.out.
"""
import sys
sys.tracebacklimit = 0
from random import Random
import warnings
import numpy as np
import scipy.sparse as s
from scipy.sparse import csgraph, linalg

warnings.simplefilter("ignore", s.SparseEfficiencyWarning)
R = s.csr_array


def row(name, run, *args):
    try:
        print(name, run(*args))
    except Exception as e:
        print(name, type(e).__name__, str(e).replace("\n", "\\n"))


def stored(a):
    return (a.format, str(a.dtype), int(a.nnz), getattr(a, "has_canonical_format", None),
            a.toarray().tolist())


def graph(cls):
    a = cls((3, 3))
    a[:, :] = cls([[0, 2, 0], [0, 0, 1], [0, 0, 0]])
    return a.nnz, csgraph.dijkstra(a, indices=0).tolist()


def assign(a, key, value):
    a[key] = value
    return stored(a)


def arithmetic(a, op):
    original = a
    if op == "/":
        a = a / 2
    elif op == "//":
        a = a // 2
    elif op == "*":
        a = a * 2
    elif op == "**":
        a = a ** 2
    elif op == "/=":
        a /= 2
    elif op == "//=":
        a //= 2
    elif op == "*=":
        a *= 2
    else:
        a **= 2
    return a is original, stored(a)


row("edges", graph, R)
row("division", lambda: stored(s.lil_array([[1, 2], [0, 3]]) / 2))
row("power", lambda: stored(R([True, False]) ** 2))
row("broadcast", lambda: stored(R([1, 0, 2]).multiply(np.array([[2]]))))
row("column", assign, R((2, 2)), (slice(None), 0), R([0, 9]))
row("norm", lambda: linalg.norm(s.coo_array([1, 0, 2]), ord=0))
row("norm-dok", lambda: linalg.norm(s.dok_array([1, 0, 2]), ord=0))
row("norm-csr", lambda: linalg.norm(R([1, 0, 2]), ord=0))

rng = Random(20748)
full = slice(None)
for kind in ("array", "matrix"):
    for fmt in ("csr", "csc", "coo", "lil", "dok", "dia"):
        cls = getattr(s, fmt + "_" + kind)
        row(cls.__name__ + " graph", graph, cls)
        explicit = R(([2, 0, 3], ([0, 1, 0], [1, 0, 1])), shape=(2, 2))
        row(cls.__name__ + " explicit", assign, cls((2, 2)), (full, full), explicit)
        for dtype in (int, bool, float, complex):
            name = cls.__name__ + " " + dtype.__name__ + " "
            x = rng.randrange(1, 6) + (1j if dtype is complex else 0)
            data = np.array([[x, -3], [0, 1]], dtype=dtype)
            for op in ("/", "//", "*", "**", "/=", "//=", "*=", "**="):
                row(name + op, arithmetic, cls(data), op)
            for label, key, rhs in (
                ("full", (full, full), [[0, x], [0, 0]]),
                ("reverse", (full, slice(None, None, -1)), [[0, x], [0, 0]]),
                ("row", (1, full), [[0, x]]),
                ("column", (full, 1), [[0], [x]]),
                ("fancy", ([1, 0], full), [[0, x], [0, 0]]),
                ("pairs", ([1, 0], [0, 1]), [[0, x]]),
                ("scalar", (1, 0), [[0]]),
            ):
                dense = np.array(rhs, dtype=dtype)
                row(name + label + " dense", assign, cls(data), key, dense)
                row(name + label + " sparse", assign, cls(data), key, R(dense))


def overlap(cls):
    a = cls([[1, 0], [2, 3]])
    a[:, ::-1] = a
    return stored(a)


for cls in (R, s.csc_array, s.coo_array, s.dok_array, s.lil_array):
    name = cls.__name__ + " "
    row(name + "alias", overlap, cls)
    row(name + "mask", assign, cls((2, 2)), np.array([[True, False], [True, False]]), R([0, 2]))
    row(name + "outer", assign, cls((2, 2)), (np.array([[0], [1]]), [1, 0]), R([[1, 0]]))
    row(name + "repeat", assign, cls((2, 2)), ([0, 0], [0, 0]), R([5, 0]))
    row(name + "vector", assign, cls((2, 2)), (full, full), R([2, 0]))
    row(name + "clear", assign, cls([[1, 2], [3, 4]]), (full, 0), 0)
    row(name + "empty", assign, cls((2, 2)), (slice(0, 0), full), R([[1, 2]]))
    row(name + "complex", lambda: stored(cls([[1, 0]], dtype=np.complex64) / -1))
    row(name + "zero", lambda: stored(cls([[1, 0]]) * 0))

for cls in (R, s.csc_array):
    for indices in ([1, 0], [0, 0]):
        row(cls.__name__ + str(indices), assign, cls(([1, 2], indices, [0, 2, 2]), shape=(2, 2)),
            (full, full), R([[0]]))

for cls in (R, s.coo_array, s.dok_array):
    for i, rhs in enumerate(([0, 2, 0], [[0, 2, 0]], [[0], [2], [0]])):
        for value in (np.array(rhs), R(rhs)):
            row(cls.__name__ + " 1d " + str(i) + " " + type(value).__name__, assign, cls([0, 1, 0]), full, value)

for fmt in ("csr", "csc", "coo", "lil", "dok", "dia"):
    for kind in ("_array", "_matrix"):
        cls = getattr(s, fmt + kind)
        for dtype in ("bool", "int8", "uint8", "uint16", "uint32", "float32"):
            a = cls(np.array([[127, 1], [0, 3]]).astype(dtype))
            for left in ("uint8", "int64", "float64"):
                d = np.array([[5, 0], [2, 1]], dtype=left)
                row(" ".join(("dense minus", cls.__name__, dtype, left)),
                    lambda: (type(d - a).__name__, str((d - a).dtype), (d - a).tolist()))
        row("zero minus " + cls.__name__, lambda: stored(0 - cls(np.array([[7, 1]], dtype="uint8"))))
