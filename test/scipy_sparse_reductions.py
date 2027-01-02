"""Reductions of sparse matrices whose entries repeat: which leave the matrix as it was, and which add its duplicates up in it; and
sum and mean into an out array. Regenerate the .out file with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1:
python scipy_sparse_reductions.py > scipy_sparse_reductions.out
"""
import warnings
import numpy as np
import scipy.sparse as sp

warnings.simplefilter("ignore")
R, C, P = [0, 0, 0, 0, 1, 1, 1], [0, 0, 1, 2, 2, 2, 0], [0, 4, 7, 7]
DATA = {"bool": [True, True, False, True, True, True, True], "int": [1, 2, 0, 3, 4, -4, -5], "float": [1.5, 2., 0., 3., np.nan, -4., 5.]}


def made(cls, kind):
    d = np.array(DATA[kind])
    if cls.startswith("coo"):
        return getattr(sp, cls)((d, (R, C)), shape=(3, 3))
    return getattr(sp, cls)((d, C, P), shape=(3, 3))


def state(a):
    return a.nnz, a.data.tolist(), a.row.tolist() if a.format == "coo" else a.indptr.tolist(), a.col.tolist() if a.format == "coo" else a.indices.tolist()


def told(x):
    if sp.issparse(x):
        return "%s %s %s %s" % (type(x).__name__, x.dtype, x.nnz, x.toarray().tolist())
    if isinstance(x, (np.ndarray, np.matrix)):
        return "%s %s %s" % (type(x).__name__, x.dtype, x.tolist())
    return str(x)


for cls in ("coo_matrix", "coo_array", "csr_matrix", "csr_array", "csc_matrix"):
    for kind in DATA:
        for name in ("max", "min", "nanmax", "nanmin", "argmax", "argmin"):
            for kw in ({"axis": 0}, {"axis": 1}, {"axis": -1, "explicit": True}, {}):
                a = made(cls, kind)
                before = state(a)
                r = told(getattr(a, name)(**kw))
                after = state(a)
                print(cls, kind, name, *kw.values(), "->", r, "|", "as it was" if str(before) == str(after) else after)
# in one dimension, an axis is all there is
for f in ("coo", "csr"):
    a = getattr(sp, f + "_array")((np.array([2, 3, 4]), ([0, 0, 2],)) if f == "coo" else ([2, 3, 4], [0, 0, 2], [0, 3]), shape=(4,))
    print(f, a.max(axis=0), a.argmax(axis=0), a.min())
# the sums after a maximum are those before it
a = made("coo_matrix", "bool")
print(a.sum(axis=1).tolist(), a.max(axis=0).toarray().tolist(), a.nnz, a.sum(axis=1).tolist())
