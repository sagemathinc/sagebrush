"""sum and mean of sparse matrices into an out array: a matrix, a part of one, an array. Regenerate the .out file with
CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1: python scipy_sparse_out.py > scipy_sparse_out.out
"""
import warnings
import numpy as np
import scipy.sparse as sp

warnings.simplefilter("ignore")
D = np.array([[1, 2], [0, 4]])
OUT = ("m[:, :1]", "m[:1]", "m[:1, :1]", "m", "m.T[:1]", "b[:, :1]", "b[:1]", "b[:, 0]", "b[0, :1]")


def into(cls, name, axis, code, kind, **kw):
    b = np.full((2, 2), 9, dtype=kind)
    m = np.asmatrix(b)
    out = eval(code)
    try:
        r = getattr(getattr(sp, cls)(D), name)(axis=axis, out=out, **kw)
        r = "%s %s %s" % (type(r).__name__, np.asarray(r).tolist(), "out itself" if r is out else "")
    except Exception as e:
        r = type(e).__name__
    print(cls, name, axis, code, kind.__name__, *kw, "->", r, "|", b.tolist())


for cls in ("csr_matrix", "csc_matrix", "coo_matrix", "dia_matrix", "lil_matrix", "csr_array"):
    for name in ("sum", "mean"):
        for axis in (1, 0, None):
            for code in OUT:
                into(cls, name, axis, code, float)
                if name == "sum" and cls in ("csr_matrix", "coo_matrix"):
                    into(cls, name, axis, code, int)
for axis in (1, 0):
    into("csr_matrix", "sum", axis, "m[:, :1]" if axis else "m[:1]", float, dtype=float)
a = sp.csr_matrix(D)
d = a.todense()
print(a.sum(1, out=d[:, :1]).tolist(), d.tolist())
