"""Seed 3584. Regenerate with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1."""
import sys
sys.tracebacklimit = 0
from random import Random
import warnings
import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import (factorized, splu, spilu, spsolve, use_solver,
                                 MatrixRankWarning, SuperLU)


def row(area, name, f, *args):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            value = repr(f(*args))
        except Exception as e:
            value = type(e).__name__ + ": " + str(e)
        print(area, name, value.replace("\n", "\\n"),
              [(w.category.__name__, str(w.message)) for w in caught])


def workflow(seed):
    rng = Random(seed)
    n = rng.randrange(2, 8)
    a = sp.lil_matrix((n, n))
    for i in range(n):
        a[i, i] = rng.randrange(6, 16)
        a[i, (i + 1) % n] = rng.randrange(-3, 4)
    b = np.array([rng.randrange(-7, 8) for _ in range(n)])
    c = a.tocsc()
    solve = factorized(c)
    c.data[0] += 1
    return solve(b), solve(b[:, None]), solve(b, "T"), solve(b), b


def mixed(seed, dtype, kind):
    rng = Random(seed)
    a = sp.lil_matrix((2, 3), dtype=dtype)
    values = [rng.randrange(-4, 5), rng.uniform(-2., 2.), rng.randrange(1, 5) + 2j,
              np.int32(rng.randrange(1, 8)), np.float32(0.25), True, np.complex128(3+1j)]
    a[0, 1] = values[kind]
    a[-1, -1] = values[(kind + 3) % len(values)]
    return a.dtype.name, a.data.tolist(), a[0, 1], a.tocsc().data


def indexing(seed, op):
    rng = Random(seed)
    a = sp.lil_matrix((3, 5), dtype=int)
    for _ in range(8):
        a[rng.randrange(-3, 3), rng.randrange(-5, 5)] = rng.randrange(-9, 10)
    if op == 0:
        a[1, ::2] = [1, 0, 3]
    elif op == 1:
        a[::-1, -1] = [4, 0, 6]
    elif op == 2:
        a[:, 1:3] = 0
    elif op == 3:
        a.setdiag([9, 0], rng.randrange(-2, 5))
    elif op == 4:
        a.getrowview(-1)[0, 2] = 12
    elif op == 5:
        a = a[::-1, ::-2]
    elif op == 6:
        a.setdiag(2)
        a[-2, -4] = 0
    elif op == 7:
        a[1:, 2:] = [1, 0, 2]
    elif op == 8:
        a[0] = [3, 4, 5, 0, 1]
    else:
        a[:, :] = sp.csr_matrix(a)
    r = a.getrow(-1)
    return a.rows.tolist(), a.data.tolist(), r.format, r.indices, r.data, a.getcol(2).toarray()


def storage(seed, op):
    rng = Random(seed)
    a = sp.csc_matrix(([rng.randrange(-2, 3) for _ in range(6)] + [0],
                       [2, 1, 0, 0, 0, 2, 1], [0, 3, 5, 7]), shape=(3, 3))
    if op == 0:
        a.sort_indices()
    elif op == 1:
        a.eliminate_zeros()
    elif op == 2:
        a.sum_duplicates()
    elif op == 3:
        a = a.tolil().tocsc()
    elif op == 4:
        a = a.sorted_indices()
        a.eliminate_zeros()
    elif op == 5:
        a = a.tolil()
        a[1, 1] = 0
        a = a.tocsc()
    elif op == 6:
        a[1, 0] = 0
    return a.indptr, a.indices, a.data, a.nnz, a.has_sorted_indices, a.has_canonical_format


def wide(seed, width):
    rng = Random(seed)
    a = sp.lil_matrix((3, width), dtype=np.int64)
    j = rng.randrange(width)
    a[0, j] = rng.randrange(1, 20)
    a[2, -1] = -5
    a[1, -2] = 11
    a[1, -2] = 0
    c = a.tocsr()
    return (a.shape, a.nnz, a[0, j], a[-1, -1], a.rows.tolist(), a[:, -3:].toarray(),
            c.indices, c.indptr, c.indices.dtype.name, c.T.data)


def factors(lu):
    return (isinstance(lu, SuperLU), lu.shape, lu.nnz, lu.perm_r, lu.perm_c,
            lu.L.format, lu.L.indptr, lu.L.indices, lu.L.data,
            lu.U.indptr, lu.U.indices, lu.U.data)


def direct(seed, kind):
    rng = Random(seed)
    n = rng.randrange(2, 7)
    a = sp.lil_matrix((n, n))
    for j in range(n):
        for i in range(n):
            if rng.randrange(3) == 0:
                a[i, j] = rng.randrange(-4, 5)
        a[j, j] = rng.randrange(9, 16)
    c = a.tocsc()
    b = np.array([[rng.randrange(-5, 6) for _ in range(2)] for _ in range(n)], dtype=float)
    if kind == 0:
        return factors(splu(c))
    if kind == 1:
        return factors(splu(c, permc_spec="NATURAL"))
    if kind == 2:
        return factors(spilu(c, drop_tol=.01, fill_factor=5, drop_rule="basic,area"))
    if kind == 3:
        return spsolve(c, b), spsolve(c, b[:, :1]), spsolve(c.tocsr(), b)
    if kind == 4:
        lu = splu(c.astype(complex) * (1+1j))
        return lu.solve(b), lu.solve(b, "T"), lu.solve(b, "H")
    if kind == 5:
        return factors(splu(c, diag_pivot_thresh=0, options={"Equil": False, "IterRefine": "SINGLE"}))
    if kind == 6:
        return splu(c.astype(np.float32)).solve(b.astype(np.float32))
    return factorized(c)(b), spilu(c).solve(b, "t")


rng = Random(3584)
row("entry", "initial", use_solver)
row("entry", "enable", lambda: use_solver(useUmfpack=True))
row("entry", "missing", factorized, sp.eye(2, format="csc"))
row("entry", "sorted", lambda: use_solver(assumeSortedIndices=True))
row("entry", "disable", lambda: use_solver(useUmfpack=False))
for i in range(80):
    row("entry", i, workflow, rng.randrange(2**30))
for i in range(126):
    row("mixed", i, mixed, rng.randrange(2**30),
        (int, float, complex, bool, np.float32, np.complex64)[i % 6], i % 7)
for i in range(110):
    row("index", i, indexing, rng.randrange(2**30), i % 10)
for i in range(104):
    row("storage", i, storage, rng.randrange(2**30), i % 8)
for i in range(84):
    row("wide", i, wide, rng.randrange(2**30), (2**31-1, 2**31, 2**32+3, 2**40)[i % 4])
for i in range(144):
    row("solve", i, direct, rng.randrange(2**30), i % 8)

for dtype in (object, "float16"):
    row("mixed", str(dtype), lambda: sp.lil_matrix((3, 4), dtype=dtype))
a = sp.lil_matrix((2, 3))
for i, key in enumerate([(2, 0), (-3, 0), (0, 3), (0, -4), (slice(None), 3), (2, slice(None))]):
    row("index", "get%d" % i, lambda: a[key])
    row("index", "put%d" % i, a.__setitem__, key, 3)
row("index", "getrow", a.getrow, -3)
row("index", "diag", a.setdiag, 3, 3)
row("index", "sequence", a.__setitem__, (0, 0), [1, 2])
row("index", "broadcast", a.__setitem__, (1, slice(None)), [1, 2])
row("solve", "rectangle", splu, a)
row("solve", "rank", lambda: issubclass(MatrixRankWarning, UserWarning))
for i, data in enumerate(([[1, 2], [2, 4]], [[0, 0], [0, 1]], [[1, 1], [1, 1+2**-48]],
                          [[1e-25, 0], [0, 1]], [[1, 2j], [2, 4j]], [[0, 2], [1, 3]])):
    c = sp.csc_matrix(data)
    for fn in (splu, spilu):
        row("solve", fn.__name__ + str(i), lambda: factors(fn(c)))
    row("solve", "repeat%d" % i, lambda: factorized(c)(np.ones(2)))
    row("solve", "rank%d" % i, spsolve, c, np.ones((2, 2)))
for dtype in (bool, np.int8, np.int16, np.int32, int, np.float32, float, np.complex64, complex):
    c = sp.csc_matrix([[1, 1], [0, 1]], dtype=dtype)
    name = c.dtype.name
    row("solve", name, lambda: factors(splu(c)))
    for dt in (float, np.float32, int, complex, bool):
        row("solve", name + "-" + np.dtype(dt).name, lambda: factorized(c)(np.ones(2, dtype=dt)))
        row("solve", "promote-" + name + "-" + np.dtype(dt).name, spsolve, c, np.ones(2, dtype=dt))
c = sp.csc_matrix([[.125, 1], [1, 3]])
for i, b in enumerate(([1, 2], np.ones(1), np.ones((1, 2)), np.ones((2, 2, 1)), np.array(1.), np.ones((2, 0)))):
    row("solve", "rhs%d" % i, lambda: splu(c).solve(b))
    row("solve", "sps%d" % i, spsolve, c, b)
for t in ("N", "T", "H", "n", "h", "x", "NN", 1, None):
    row("solve", "trans-" + str(t), lambda: splu(c).solve(np.ones(2), t))
for fn in (splu, spilu):
    for i, opts in enumerate(({"ColPerm": "bad"}, {"Equil": 0}, {"IterRefine": "bad"},
                              {"Bad": 2}, {"DiagPivotThresh": "x"}, {"Relax": 2.3},
                              {"DiagPivotThresh": 0}, {"DiagPivotThresh": 1})):
        row("solve", fn.__name__ + "-option%d" % i, lambda: factors(fn(c, options=opts)))
    row("solve", fn.__name__ + "-convert", lambda: factors(fn(c.tolil())))
row("solve", "drop", lambda: spilu(c, drop_rule="bad"))
row("solve", "sparse", lambda: spsolve(c, c.tocsr()).toarray())
row("solve", "dense", spsolve, c.toarray(), [1, 2])
for n in range(2, 10):
    c = sp.diags(([-1]*(n-1), [4]*n, [-1]*(n-1)), [-1, 0, 1], format="csc", dtype=float)
    for spec in ("COLAMD", "NATURAL", "MMD_ATA", "MMD_AT_PLUS_A"):
        row("solve", spec + str(n), lambda: factors(splu(c, permc_spec=spec)))


def lists():
    a = sp.lil_matrix((3, 5))
    a[:, :] = 2
    a[[0, 2], [1, 3]] = [8, 9]
    a[[0, 2], 3] = [8, 9]
    return a[2, [1, 3]].toarray(), a[[2, 1], 2].toarray(), a.data.tolist()


def insert_zero():
    c = sp.csc_matrix([[2., 1.], [1., 2.]])
    c[0, 1] = 0
    c.eliminate_zeros()
    c[0, 1] = 0
    return c.data, c.indices, c.indptr


def row_alias():
    a = sp.lil_array([[2, 3], [4, 5]])
    view = a.getrowview(1)
    copy = a.getrow(1)
    a[1, 1] = 0
    return view.rows.tolist(), copy.rows.tolist(), copy.data.tolist()


row("index", "vectors", lists)
row("index", "alias", row_alias)
row("storage", "insert", insert_zero)
for i, shape in enumerate(((1,), (3, 4, 5), (2., 4), (-1, 3))):
    row("mixed", "shape%d" % i, sp.lil_matrix, shape)
row("mixed", "dense", lambda: sp.lil_matrix([[1, 2]], shape=(2, 2)).shape)
row("solve", "none", lambda: splu(sp.eye(2, format="csc")).solve(None))
row("solve", "alias", lambda: splu(sp.eye(2, format="csc"), permc_spec="MMDATA").nnz)
for i, a in enumerate(([[2, 1], [1, 3]], [[1, 2], [3, 4]], [[3, 1], [2, 5]],
                       [[4, 1, 0], [1, 4, 1], [0, 1, 4]])):
    c = sp.csc_matrix(a, dtype=np.complex64) * (1+2j)
    x = np.arange(1, len(a)+1, dtype=np.complex64)
    for t in "NTH":
        row("solve", "complex%d%s" % (i, t), lambda: splu(c).solve(x, t))
for dtype in (np.float32, np.float64, np.complex64, np.complex128):
    row("solve", "structural-" + np.dtype(dtype).name,
        lambda: spilu(sp.csc_matrix((2, 2), dtype=dtype)))
for i, a in enumerate(([[1, 0, 0], [-4, 1, 1], [3, 1, 1]], [[3, 3], [5, 5]], [[3, 3], [7, 7]])):
    c = sp.csc_matrix(a)
    row("solve", "cancel%d" % i, lambda: factors(splu(c)))
    row("solve", "cancel-rhs%d" % i, spsolve, c, np.ones(len(a)))
m = sp.csc_matrix([[1, 2]]).todense()
row("matrix", "attributes", lambda: (hasattr(m, "shape"), hasattr(m, "toarray"), hasattr(m, "missing")))
row("matrix", "missing", lambda: m.missing)
