"""The dense results of the legacy sparse matrices are numpy's own matrix. Regenerate the .out file with
CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1: python scipy_sparse_matrix.py > scipy_sparse_matrix.out
"""
import sys
import warnings
import numpy as np
import scipy.sparse as sp

warnings.simplefilter("ignore")


def told(x):
    if isinstance(x, tuple):
        return "(" + ", ".join(told(y) for y in x) + ")"
    if sp.issparse(x):
        return "%s %s %s" % (type(x).__name__, x.dtype, x.toarray().tolist())
    if isinstance(x, (np.ndarray, np.matrix)):
        return "%s %s %s %s" % (type(x).__name__, x.dtype, x.shape, (np.asarray(x) if x.dtype.kind in "bi" else np.asarray(x).round(9)).tolist())
    return "%s %s" % (type(x).__name__, x)


def row(code):
    try:
        print(code, "->", told(eval(code, globals())))
    except Exception as e:
        print(code, "->", type(e).__name__)


A = sp.csr_matrix([[4, 0, 9], [0, 25, 0]])
s, m, t, d = A.sum(axis=0), A.mean(axis=0), A.sum(axis=1), A.todense()
v, w = np.array([1, 2, 3]), np.array([[1, 2], [3, 4]])

# every way to one, in every format
for f in ("csr", "csc", "coo", "dia", "lil", "dok"):
    a = getattr(sp, f + "_matrix")([[4, 0, 9], [0, 25, 0]])
    print(f)
    for code in ("a.sum(axis=0)", "a.sum(axis=1)", "a.mean(axis=0)", "a.mean(axis=1)", "a.todense()", "a + np.ones((2, 3))",
                 "np.ones((2, 3)) + a", "a - v", "v - a", "a @ d.T", "d.T @ a", "a * d.T", "d.T * a", "a @ s.T", "t.T @ a",
                 "a + d", "d + a", "a - d", "d - a", "a / t", "a / d", "a.multiply(1 / t)", "a.multiply(s)", "a.multiply(d)",
                 "a == d", "a != d", "a < d", "a.maximum(d)", "a.toarray()", "a.sum()"):
        row(code)
print("sparse arrays")
b = sp.csr_array(A)
for code in ("b.sum(axis=0)", "b.mean(axis=1)", "b.todense()", "b + d", "d + b", "b @ d.T", "d.T @ b", "b.sum(axis=0) == 4",
             "b.multiply(t)", "b == d", "d == b", "d > b", "d - b", "b - d", "d @ b.T", "d.T * b"):
    row(code)
print("one matrix")
for code in (
        # comparisons, one answer for each element
        "s == 4", "s != 4", "t == 25", "m == 2", "d == 0", "s > 5", "4 <= s", "s == s", "s == t", "[4, 25, 9] == s",
        "v == s", "4 in s", "5 in s", "bool(s)", "hash(s)", "'yes' if d == 0 else 'no'", "np.where(s > 5)",
        # * is the matrix product, from either side
        "np.eye(3) * s.T", "np.eye(2) * t", "w * d[:, :2]", "d[:, :2] * w", "v * s", "v * s.T", "s * v", "s.T * v",
        "d * d", "d * d.T", "d[:, :2] ** 2", "w @ t", "v @ s.T", "s @ v", "2 * s", "s * 2", "np.float64(2) * s",
        "np.int64(2) * s", "np.array(2) * s",
        # arithmetic
        "s + 1", "1 - s", "s / 2", "36 / s", "v + s", "v / s", "s - v", "-s", "s // 2", "s % 2", "s - s", "s - m",
        # functions of one stay matrices, whose * is the product
        "np.sqrt(s)", "np.abs(d)", "np.exp(d * 0)", "np.add(s, 1)", "np.multiply(d, d)", "np.sqrt(d) * np.sqrt(d).T",
        "np.sqrt(d) * np.sqrt(d)", "np.abs(d) * np.abs(d).T", "np.abs(d) * np.abs(d)", "np.exp(t * 0) * w[:1]",
        "np.abs(d) ** 2", "np.sqrt(d[:, :2]) ** 2", "np.sqrt(t) * w[:1]", "A * np.sqrt(s).T", "np.dot(d, d.T)",
        "np.vstack([s, s])", "np.hstack([t, t])", "np.concatenate([d, d])", "np.zeros_like(d)", "np.isnan(d)",
        # and none loses a dimension
        "np.sum(d, axis=0)", "np.sum(d, axis=1)", "np.max(d, axis=0)", "np.min(d, axis=1)", "np.mean(d, axis=0)",
        "np.prod(d, axis=1)", "np.argmax(d, axis=1)", "np.squeeze(t)", "np.ravel(s)", "np.reshape(s, 3)",
        "np.reshape(d, -1)", "np.abs(d)[0]", "np.abs(d)[:, 0]", "np.sqrt(s)[0]", "d[0]", "d[:, 0]", "t[1]", "d[0, 2]",
        "s[0][0]", "d.sum(axis=0)", "d.max(axis=1)", "d.mean()", "d.sum(axis=1).sum(axis=0)", "s.ravel()", "s.flatten()",
        "s.reshape(-1)", "s.squeeze()", "d @ v", "list(s)[0]", "len(t)", "len(s)",
        # the ndarray of one
        "s.A", "s.A1", "np.asarray(s)", "np.asarray(s) == 4", "s.tolist()", "sp.diags(1 / t.A1) @ A", "sp.csr_matrix(s)",
        "s.max()", "s.argmax()", "s.std() > 0", "s.nonzero()", "s.item(1)", "isinstance(s, np.matrix)", "str(s)", "repr(m)"):
    row(code)
# assignment, in place
x = A.todense()
x[0, 1] = 7
x += 1
x[1] = 0
print(told(x), A.toarray().tolist())
