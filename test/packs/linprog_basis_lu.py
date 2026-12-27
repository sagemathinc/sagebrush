# scipy.sparse.linalg.spsolve on systems large enough for its kernel (engine/algo-linprog-basis-lu), against SciPy 1.18.1 with NumPy
# 2.5.1, whose output is linprog_basis_lu.expected.  The last digits aren't SciPy's, so a solution is compared with the
# exact one: A and x are whole numbers, up to powers of 2, and A x has no rounding.
import sys, warnings
import numpy as np, scipy.sparse as sp
from scipy.sparse.linalg import spsolve

HERE = "Sagebrush" in sys.version
r = np.random.RandomState(7)


def matrix(n, scale=None):
    M = np.zeros((n, n))
    M[r.randint(0, n, 2 * n), r.randint(0, n, 2 * n)] = r.randint(-4, 5, 2 * n)
    M[np.arange(n), r.permutation(n)] += 40.
    return M if scale is None else M * (2. ** r.randint(-scale, scale + 1, n))[:, None]


def show(tag, A, b, x=None, **options):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            y = spsolve(A, b, **options)
        except Exception as e:
            print(tag, type(e).__name__, e)
            return
    # (the largest error beside the solution, by the row of digits it is good to)
    good = None if x is None else bool(np.abs(y - np.reshape(x, y.shape)).max() <= 1e-13 * np.abs(x).max())
    print(tag, y.shape, y.dtype, y.flags.f_contiguous, y.flags.writeable, "exact to 1e-13:", good, "nan:", int(np.isnan(y).sum()),
          [w.category.__name__ for w in caught])


# What the kernel says it needs is enough: with the memory bounded by that (the formula of engine/algos-linprog/src/basis_lu.rs,
# the arrays twice, the results, 2 MB for the module), from the smallest shape to the largest, no call is refused.  (First, while
# the module holds nothing.)
refused = 0
if HERE:
    import _algos, _skltree
    shapes = []
    # (the order, and the entries allowed for each of the matrix's: hardly more than the factors get)
    for n, fill in ((64, 2.1), (100, 2.2), (200, 3.0), (300, 3.8), (400, 4.6), (500, 4.4), (600, 5.3), (700, 5.6), (1000, 7.1), (1200, 8.2)):
        A = sp.csc_matrix((r.uniform(-1, 1, 3 * n), (r.randint(0, n, 3 * n), r.randint(0, n, 3 * n))), shape=(n, n)) + sp.diags([4.], [0], shape=(n, n)).tocsc()
        A, z = A.tocsc(), A.nnz
        entries, arrays = min(n * n, int(fill * z)), 12 * z + 4 * (n + 1) + 8 * n
        shapes.append((136 * entries + 80 * z + 850 * n + 2 * arrays + 16 * n + 65536, n, entries, A))
    for need, n, entries, A in sorted(shapes, key=lambda s: s[0]):
        arrays = A.indptr.astype(np.uint32), A.indices.astype(np.uint32), A.data, np.ones(n)
        # (a call that fails: the next one gets a new instance of the module, with no room left over from the last)
        try:
            _algos.call("linprog", "basis-lu", (), (n, 1, False, entries, False))
        except SystemError:
            pass
        _skltree._test_bound(int(need) + 2 * 1024 * 1024 + _algos._state()[0])
        try:
            _algos.call("linprog", "basis-lu", arrays, (n, 1, False, entries, False))
        except MemoryError:
            refused += 1
    _skltree._test_bound(None)
print("refused after the start:", refused)

for n in (64, 100, 200):
    M = matrix(n)
    x = r.randint(-5, 6, (n, 3)).astype(float)
    b = M @ x
    for form in ("csc", "csr"):
        A = sp.csc_matrix(M) if form == "csc" else sp.csr_matrix(M)
        show(f"{n} {form} vector", A, b[:, 0], x[:, 0])
        show(f"{n} {form} column", A, b[:, :1], x[:, :1])
        show(f"{n} {form} block", A, b, x)
        show(f"{n} {form} two columns apart", A, b[:, ::2], x[:, ::2])
        show(f"{n} {form} natural order", A, b, x, permc_spec="NATURAL")
    show(f"{n} coo", sp.coo_matrix(M), b, x)
    show(f"{n} integers", sp.csc_matrix(M.astype(int)), b.astype(int), x)
    show(f"{n} list", sp.csc_matrix(M), b[:, 0].tolist(), x[:, 0])
    b.setflags(write=False)
    show(f"{n} read-only", sp.csc_matrix(M), b, x)
    show(f"{n} sparse column", sp.csc_matrix(M), sp.csc_matrix(b[:, :1]), x[:, :1])
    # no rounding at all: a permutation, a triangle of ones
    show(f"{n} permutation", sp.csc_matrix(np.eye(n)[r.permutation(n)] * 4), x, None)
    show(f"{n} triangle", sp.csc_matrix(np.tril(np.ones((n, n)))), np.tril(np.ones((n, n))) @ x, x)

M = matrix(100)
show("a row of zeros", sp.csc_matrix(M * (np.arange(100) != 7)[:, None]), M[:, 0])
show("an entry of b is nan", sp.csc_matrix(np.eye(100)), np.where(np.arange(100) == 3, np.nan, 1.))
show("not square", sp.csc_matrix(M[:, :90]), M[:, 0])
show("b too short", sp.csc_matrix(M), M[:90, 0])
show("no such order", sp.csc_matrix(M), M[:, 0], permc_spec="BEST")

# Each equation holds beside its own size, however small it is among the others: the refinement in the kernel.  SciPy doesn't
# refine and reaches 1e-10 here, so this line asks Sagebrush alone.
worst = 0
for k in range(12):
    n = 200
    A = sp.csc_matrix(matrix(n, 40)) if k % 2 else sp.csc_matrix((r.uniform(-1, 1, 3 * n), (r.randint(0, n, 3 * n), r.randint(0, n, 3 * n))), shape=(n, n)) + sp.diags([4.], [0], shape=(n, n)).tocsc()
    b = r.uniform(-1, 1, n)
    y = spsolve(A.tocsc(), b)
    worst = max(worst, (np.abs(A @ y - b) / (np.abs(b) + abs(A) @ np.abs(y))).max())
print("each equation to 1e-15:", not HERE or bool(worst <= 1e-15))

# Singular matrices, some of whose systems have solutions only because of rounding: NaN and a warning, for a vector and for a
# block, by columns.  (By rows SciPy factors the transpose, and there rounding hides that some are singular: exact zeros don't.)
def singular(name, S, rows=True):
    for f in (sp.csc_matrix, sp.csr_matrix) if rows else (sp.csc_matrix,):
        for b in (np.ones(len(S)), np.ones((len(S), 2))):
            with warnings.catch_warnings(record=True) as w:
                warnings.simplefilter("always")
                y = spsolve(f(S), b)
            print(name, f.__name__, y.shape, int(np.isnan(y).sum()), [x.category.__name__ for x in w])


S = np.eye(64)
S[:3, :3] = [[2, 3, 2], [4, 4, 3], [6, 7, 5]]
singular("rank 63", S, False)
for n in (64, 500):
    S = 2 * np.eye(n) - np.eye(n, k=1) - np.eye(n, k=-1)
    S[0, 0] = S[-1, -1] = 1
    singular("path %d" % n, S)
# (and not singular, but near: still solved)
S[0, 0] += 1e-6
y = spsolve(sp.csc_matrix(S), S.sum(axis=1))
print("near", bool(np.abs(S @ y - S.sum(axis=1)).max() < 1e-9), bool(np.abs(y - 1).max() < 1e-3))
S = np.eye(64)
S[:2, :2] = [[1, 1], [1, 1 + 2 ** -47]]
for f in (sp.csc_matrix, sp.csr_matrix):
    y = spsolve(f(S), S @ np.ones(64))
    print("nearer", y[:3].round(9).tolist())
