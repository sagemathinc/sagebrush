"""Regression rows generated with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1."""
import sys
sys.tracebacklimit = 0

import warnings
import numpy as np
import scipy.sparse as s
from scipy.sparse import csgraph as g, linalg as l

warnings.simplefilter("ignore", s.SparseEfficiencyWarning)
R = s.csr_array


def row(name, run):
    try:
        print(name, repr(run()))
    except Exception as exc:
        print(name, type(exc).__name__ + ": " + str(exc))


def transpose():
    a = R([[1, 2]])
    b, c = a.T, a.transpose(copy=True)
    a[0, 0] = 4
    first = int(b[0, 0])
    a[0, :] = [5, 6]
    second = b.toarray()
    a.setdiag(7)
    return first, second, b.toarray(), c.toarray()


def views(cls):
    a = cls([[1, 2], [3, 4]])
    b, c = a.tocoo(), a.tocoo(copy=True)
    d, e = a.reshape(4), a.reshape(4, copy=True)
    f = s.coo_array(a)
    a.data[0] = 4
    first = int(b[0, 0])
    a.indices[1] = 0
    return first, b.toarray(), c.toarray(), d.toarray(), e.toarray(), f.toarray()


def replace():
    a = R([[1, 2]])
    a.data = np.array([2.5, 1.])
    return str(a.dtype), a.toarray()


def duplicates(dtype):
    a = R((np.array([100, 100], dtype=dtype), [0, 0], [0, 2]), shape=(1, 1))
    return a.sum(axis=0), a.toarray(), a.sum(), a.nnz


def convert():
    a = R(([1, 2], [0, 0], [0, 2]), shape=(1, 1))
    b = a.tocsc()
    return b.nnz, b.data, b.tocsr().nnz, s.csc_array(a).nnz


def live():
    a = R([[1, 2]])
    op = l.aslinearoperator(a)
    a.data[0] = 4
    return op @ np.ones(2), op.H @ np.ones(1)


def assign():
    a = s.coo_array([[1, 2]])
    a[0, 0] = 4
    b = R([[1, 2]])
    b[0, :] = [[3, 4]]
    return a.toarray(), a.data, b.toarray()


def stored(a):
    return a.format, a.nnz, a.toarray()


row("01 unique", lambda: np.unique([[1., 0], [1., 1], [0., 2], [1., 1], [0., 3]],
                                  axis=0, return_counts=True))
row("02 transpose", transpose)
row("03 CSR", lambda: views(R))
row("03 CSC", lambda: views(s.csc_array))
row("04 dtype", replace)
row("05 bool", lambda: duplicates(bool))
row("05 int8", lambda: duplicates(np.int8))
row("06 compressed", convert)
row("07 explicit", lambda: R([[2, 0, 1]]).argmin(explicit=True))
row("07 empty", lambda: R((1, 2)).argmax(explicit=True))
row("08 nan", lambda: (R([[1., np.nan, 0.]]).argmax(), R([[1., np.nan, 0.]]).argmin(1)))
row("09 keys", lambda: (s.dok_array([0, 1, 2]).get(1), s.dok_array([[3]]).get((-1, -1))))
row("10 implicit", lambda: stored(R([[1., 0.]]).multiply(np.array([[0., np.inf]]))))
row("10 stored", lambda: stored(R([[1.]]).multiply(np.array([[0.]]))))
row("11 bool", lambda: (-R([[True]])).toarray())
row("11 unsigned", lambda: (-R([[1]], dtype=np.uint8)).toarray())
row("12 same", lambda: (R([[True]]) - R([[True]])).toarray())
row("12 subtract", lambda: (R([[True, False]]) - R([[True, True]])).toarray())
row("13 shape", lambda: R(R([[1, 2]]), shape=(1, 3)).toarray())
row("14 empty block", lambda: s.hstack([R((0, 1)), R([[2]])]))
row("15 positional", lambda: s.random(2, 3, .5, "coo", float, 42).toarray())
row("15 keyword", lambda: s.random(2, 3, .5, rng=42).toarray())
row("16 sampler", lambda: s.random_array((2, 2), density=1, rng=2, data_sampler=lambda size: np.ones(1)))
row("17 parallel", lambda: g.breadth_first_tree(R(([5., 1.], [1, 1], [0, 2, 2]), shape=(2, 2)), 0)[0, 1])
reverse = R(([0., 2.], [1, 0], [0, 1, 2]), shape=(2, 2))
row("17 reverse", lambda: [f(reverse, 0, directed=False)[0, 1] for f in (g.breadth_first_tree, g.depth_first_tree)])
graph = R([[0., np.inf], [0., 0.]])
row("18 unweighted", lambda: [f(graph, unweighted=True)[0, 1] for f in
                              (g.floyd_warshall, g.shortest_path, g.dijkstra)])
row("19 sentinel", lambda: g.csgraph_from_dense(np.array([[np.nan]]), null_value=np.nan, nan_null=False).nnz)
row("20 unsigned", lambda: g.laplacian(np.array([[0, 1], [2, 0]], dtype=np.uint8)))
row("21 live", live)
row("22 vector", lambda: float(l.norm(R([0, 1, 2]))))
a = R([[3., 0.], [0., 1.]])
row("23 inverse", lambda: stored(l.inv(a.tocoo())))
row("24 conflict", lambda: l.svds(np.eye(4), 2, rng=1, random_state=42, return_singular_vectors=False))
row("24 legacy", lambda: l.svds(np.eye(4), 2, random_state=np.random.RandomState(42), return_singular_vectors=False))
row("25 assignment", assign)
row("26 divide", lambda: stored(a / 2))
row("26 power", lambda: stored(a ** 2))
row("26 absolute", lambda: stored(abs(-a)))
row("27 solve", lambda: stored(l.spsolve(a, a)))
row("27 expm", lambda: stored(l.expm_multiply(a, a)))
row("27 CSC rhs", lambda: stored(l.expm_multiply(a, a.tocsc())))
row("27 operator", lambda: l.aslinearoperator(np.eye(2)) @ a)
row("27 sparse operator", lambda: stored(l.aslinearoperator(a) @ a))
vectors = [R([1, 2]), R([3, 4])]
row("28 vertical", lambda: stored(s.vstack(vectors)))
row("28 horizontal", lambda: stored(s.hstack(vectors)))
