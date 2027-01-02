"""Norms of sparse matrices whose entries repeat. Regenerate the .out file with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1:
python scipy_sparse_norm.py > scipy_sparse_norm.out
"""
import warnings
import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import norm

warnings.simplefilter("ignore")
R, C, P = [0, 0, 0, 0, 1, 1, 1], [0, 0, 1, 2, 2, 2, 0], [0, 4, 7, 7]
DATA = {
    "bool": np.array([True, True, False, True, True, True, True]),
    "int64": np.array([1, 2, 0, 3, 4, -4, -5]),
    # (100 + 100 has no int8: the sum in the matrix's own type isn't the one of floats)
    "int8": np.array([100, 100, 0, 3, 4, -4, -5], dtype=np.int8),
    "float32": np.array([1.5, 2, 0, 3, 4, -4, 5], dtype=np.float32),
    "float64": np.array([1.5, 2, 0, 3, 4, -4, 5]),
    "complex128": np.array([3 + 4j, 1, 0, 3, 4, -4, 5j]),
}


def told(x):
    if isinstance(x, (np.ndarray, np.matrix)):
        return "%s %s %s" % (type(x).__name__, x.dtype, np.asarray(x).astype(float).round(12).tolist())
    return "%s %.6g" % (type(x).__name__, x)


for cls in ("coo_matrix", "coo_array", "csr_matrix", "csc_array"):
    for kind in DATA:
        for args in ((), ("fro",), (1,), (-1,), (np.inf,), (-np.inf,), (2,), (None, 0), (None, 1), (1, 0), (1, 1), (np.inf, 0), (-np.inf, 1), (2, 0),
                     (0, 0), (0, 1), (1, (0, 1)), (1, (1, 0)), (np.inf, (0, 1)), ("fro", (0, 1)), (None, (1, 0))):
            if args == (2,) and kind == "bool":
                continue  # (an error in SciPy: design/scipy-deviations.md)
            d = DATA[kind].copy()  # (SciPy adds a CSR matrix's repeated entries up in the array it was made of)
            a = getattr(sp, cls)((d, (R, C)) if cls.startswith("coo") else (d, C, P), shape=(3, 3))
            try:
                print(cls, kind, *args, "->", told(norm(a, *args)))
            except Exception as e:
                print(cls, kind, *args, "->", type(e).__name__)
for args in ((), (1,), (2,), (np.inf,), (3,), (1, 0)):
    a = sp.coo_array((np.array([True, True, True]), ([0, 0, 2],)), shape=(4,))
    print("coo_array 1-D", *args, "->", told(norm(a, *args)))
# what an axis may be
for name, a in (("csr_matrix", sp.csr_matrix([[1, 0], [2, 3]])), ("coo_array", sp.coo_array([[1, 0], [2, 3]])), ("dia_array", sp.dia_array([[1, 0], [2, 3]])),
                ("csr_array 1-D", sp.csr_array([1, 0, 2]))):
    for ord in (0, None, 1, np.inf, "fro"):
        for axis in ((), (0,), (1,), (-1,), (2,), (-3,), (0, 1), (1, 0), (-1, 0), (0, -2), (0, 0), (0, 2), (0, 1, 2), (0, 1, 0), (0, 0, 0), 0, 1, -1, -2, 2, -3,
                     1.0, 1.5, True, "1", [0], [0, 1], np.int64(1)):
            try:
                r = told(norm(a, ord, axis))
            except Exception as e:
                r = "%s: %s" % (type(e).__name__, e)
            print(name, ord, repr(axis), "->", r)
# other orders along an axis
for cls in ("coo_matrix", "coo_array", "csr_matrix", "csc_array"):
    for kind in DATA:
        for args in ((3, 1), (3, 0), (0.5, 1), (3, (-1,))):
            d = DATA[kind].copy()
            a = getattr(sp, cls)((d, (R, C)) if cls.startswith("coo") else (d, C, P), shape=(3, 3))
            print(cls, kind, *args, "->", told(norm(a, *args)))
# the members of a tuple: whole numbers of every type are taken, and no others
def tried(a, ord, axis):
    try:
        return told(norm(a, ord, axis))
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


a, v = sp.csr_array([[1, 0], [2, 3]]), sp.csr_array([1, 0, 2])
for ord in (0, None, 1, 2, 3):
    for axis in ((1.0,), (-1.0,), (True,), (np.int64(1),), (np.int8(-1),), (np.float64(1),), (np.array(1),)):
        print(ord, repr(axis), "->", tried(a, ord, axis))
for ord in (None, np.inf, -np.inf, "fro"):
    for axis in ((0, 1.0), (1.0, 0), (0.0, 1.0), (False, True), (0, np.array(1))):
        print(ord, repr(axis), "->", tried(a, ord, axis))
for axis in ((0.0,), (-1.0,), (False,), (np.int8(-1),)):
    print("1-D", 0, repr(axis), "->", tried(v, 0, axis))
FRACTIONS = (0.5,), (-0.5,), (1.5,)
for name, x in (("2-D", a), ("1-D", v)):
    for ord in (None, 1, np.inf, 3):
        for axis in FRACTIONS + ((2.0,), (np.nan,), (np.inf,), ("1",), (None,), ([0],), (0, "1"), (0, None), (0, 0.0), (0.5, 0.5), (0.5, 1, 2)):
            print(name, ord, repr(axis), "->", tried(x, ord, axis))
    # (SciPy's words for these depend on the matrix's format)
    for axis in FRACTIONS + ((np.array(0.5),), (0, 0.5)):
        print(name, 0, repr(axis), "-> refused", "Error" in tried(x, 0, axis))
    print(name, tried(x, 1, (0.5, 0)), tried(x, np.inf, (0, 0.5)))
