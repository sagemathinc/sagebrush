# scipy.linalg.interpolative (engine/algo-leastsq-strong-rrqr-id).  Up to the line "Sagebrush's own" the expected output is SciPy
# 1.18.1's; what follows is where we differ on purpose, checked by what must hold, and the memory a call asks for.
import sys
import numpy as np
import scipy.linalg.interpolative as sli
from scipy.sparse.linalg import LinearOperator, aslinearoperator


def show(tag, f):
    try:
        r = f()
    except Exception as e:
        return print(tag, type(e).__name__, str(e) if tag[0] == "!" else "")
    text = []
    for x in r if type(r) is tuple else (r,):
        if isinstance(x, np.ndarray):
            v = (np.round(x, 6) + 0.0).ravel()
            text.append(f"{x.dtype}{x.shape} {v.tolist()[:8]} {complex(np.round((x * (1 + np.arange(x.size).reshape(x.shape))).sum(), 5)) + 0.0}")
        else:
            text.append(f"{type(x).__name__} {round(x, 9)}")
    print(tag, "; ".join(text))


# (no two columns as long as each other, so that the pivots are the same)
def matrix(m, n, seed, whole=False):
    i = np.arange(1, m * n + 1)
    x = ((i * i % 65521 * i + (seed * 7919 + 104729) * i) % 65521 / 65521 - 0.5).reshape(m, n) * (1 + 0.37 * np.arange(n) % 1.7)
    return x + 1j * matrix(m, n, seed + 1) if whole else x


for m, n in [(1, 1), (1, 5), (5, 1), (4, 6), (7, 5), (20, 33), (40, 40), (70, 45)]:
    for whole in (False, True):
        A = matrix(m, n, m, whole)
        for e in (1, max(1, min(m, n) // 2), min(m, n), 1.9, 0.3, 1e-3, 0):
            show(f"{m}x{n} {whole} {e}", lambda: sli.interp_decomp(A, e, rand=False))
        k = max(1, min(m, n) // 2)
        idx, proj = sli.interp_decomp(A, k, rand=False)
        B = sli.reconstruct_skel_matrix(A, k, idx)
        show("  B", lambda: B)
        show("  P", lambda: sli.reconstruct_interp_matrix(idx, proj))
        show("  A", lambda: sli.reconstruct_matrix_from_id(B, idx, proj))
        show("  norm", lambda: sli.estimate_spectral_norm(np.outer(A[:, 0], A[0]), rng=1))

A = matrix(6, 8, 3)
idx, proj = sli.interp_decomp(A, 3, rand=False)
frozen = np.asfortranarray(A)
frozen.flags.writeable = False
show("read-only", lambda: sli.interp_decomp(frozen, 3, rand=False))
show("strided", lambda: sli.interp_decomp(np.repeat(np.repeat(A, 2, 0), 3, 1)[::2, ::3], 3, rand=False))
show("backwards", lambda: sli.interp_decomp(A[::-1, ::-1], 3, rand=False))
show("numpy rank", lambda: sli.interp_decomp(A, np.int64(3), rand=False))
show("an array of the rank", lambda: sli.interp_decomp(A, np.array(3), rand=False))
show("rand", lambda: sli.interp_decomp(A, 3, rng=np.random.default_rng(1)))
show("lists", lambda: sli.reconstruct_matrix_from_id(A[:, idx[:3]].tolist(), idx.tolist(), proj.tolist()))
for tag, f in {
        "list": lambda: sli.interp_decomp(A.tolist(), 3), "integers": lambda: sli.interp_decomp(np.ones((3, 3), int), 1),
        "float32": lambda: sli.interp_decomp(A.astype(np.float32), 1), "rank": lambda: sli.estimate_rank([[1.0]], 0.1),
        "one row": lambda: sli.interp_decomp(A[0], 1), "three axes": lambda: sli.interp_decomp(A[None], 1),
        "eps nan": lambda: sli.interp_decomp(A, float("nan")), "eps inf": lambda: sli.interp_decomp(A, float("inf")),
        "eps text": lambda: sli.interp_decomp(A, "2"), "eps None": lambda: sli.interp_decomp(A, None),
        "rank eps": lambda: sli.estimate_rank(A, "a"), "its": lambda: sli.estimate_spectral_norm(A, "a"),
        "rng": lambda: sli.interp_decomp(A, 1, rng=-1), "proj": lambda: sli.reconstruct_interp_matrix(idx, proj.astype(np.float32)),
        "operator": lambda: sli.estimate_spectral_norm(LinearOperator((2, 2), matvec=lambda x: x, dtype=float)),
        "operator32": lambda: sli.interp_decomp(LinearOperator((2, 2), matvec=lambda x: x, dtype=np.float32), 1)}.items():
    show("! " + tag, f)
show("no steps", lambda: sli.estimate_spectral_norm(A, 0))
show("an operator's norm", lambda: sli.estimate_spectral_norm(aslinearoperator(A[:, :1]), rng=1))
show("NaN", lambda: float(np.isnan(sli.estimate_spectral_norm(A * np.nan))))
if hasattr(sli, "svd"):  # (SciPy: what follows is not its)
    sys.exit()

print("Sagebrush's own")
import _algos, _skltree
A = 1.0 / (1 + np.arange(40)[:, None] + np.arange(60)) + 0j
for eps in (1e-3, 1e-9):
    k, idx, proj = sli.interp_decomp(A, eps)  # (rand=True: the matrix itself all the same)
    same = sli.interp_decomp(aslinearoperator(A), eps)
    print(k, sli.estimate_rank(A, eps), sli.estimate_rank(aslinearoperator(A), eps), k == same[0], (idx == same[1]).all(), (proj == same[2]).all(),
          np.linalg.norm(A[:, idx[:k]] @ proj - A[:, idx[k:]]) < 40 * eps)
# Kahan's matrix, where column pivoting alone has coefficients of some thousands
c, s, n = np.cos(0.4), np.sin(0.4), 40
K = (np.eye(n) - c * np.triu(np.ones((n, n)), 1)) * (s ** np.arange(n))[:, None] * (1 - 1e-3) ** np.arange(n)
idx, proj = sli.interp_decomp(K, n - 1, rand=False)
print("Kahan", abs(proj).max() <= 2, np.linalg.norm(K[:, idx[:-1]] @ proj - K[:, idx[-1:]]) < 1e-15)
# a rank over the matrix's own: the size that was asked for, further columns with coefficients 0
L = np.outer(np.arange(1.0, 7), [3.0, 1, 2, 5]) * (1 + 0j)
for a, k in ((L, 3), (np.zeros((3, 4)), 2)):
    idx, proj = sli.interp_decomp(a, k)
    print("over", idx.tolist(), proj.shape, proj.dtype, np.allclose(sli.reconstruct_matrix_from_id(a[:, idx[:k]], idx, proj), a, rtol=1e-15, atol=1e-13))
print(sli.interp_decomp(np.zeros((3, 4)), 0.1)[0], sli.interp_decomp(np.zeros((3, 0)), 0.1)[0], sli.estimate_rank(np.zeros((9, 9)), 0.1))
# rand=True: no sketch, whose error would be larger
A = matrix(200, 150, 1)
a, b = sli.interp_decomp(A, 20), sli.interp_decomp(A, 20, rand=False)
print("rand", (a[0] == b[0]).all() and (a[1] == b[1]).all())
A = np.array([[1.0, 2, 3], [3, 4, 9]])
for f in (1e300, 1e-300):
    print(f, sli.interp_decomp(A * f, 1)[0].tolist(), round(sli.estimate_spectral_norm(A * f) / f, 9))
show("matrix", lambda: sli.interp_decomp(np.matrix(A), 1))
for tag, f in {
        "k": lambda: sli.interp_decomp(A, 3), "eps": lambda: sli.interp_decomp(A, -0.5), "rank": lambda: sli.estimate_rank(A, float("nan")),
        "nan": lambda: sli.interp_decomp(A * [1, np.nan, 1], 1), "inf": lambda: sli.estimate_rank(A * [1, np.inf, 1], 0.1),
        "apart": lambda: sli.interp_decomp(np.diag([1e300, 1.0, 1e-300]), 3), "twice": lambda: sli.reconstruct_interp_matrix([0, 0, 1], np.ones((1, 2))),
        "svd": lambda: sli.svd}.items():
    show("! " + tag, f)
print(sli.reconstruct_matrix_from_id(np.ones((1, 1)), [1, 0], np.array([[2j]])).tolist())

# A call may take what it said it needs and no more.  Each shape in a new instance; those with few rows use nearly all
# of what is asked for.
def leaning(m, n):
    """Like Kahan's matrix: it needs interchanges, and copies to undo them."""
    w = min(m, n)
    A = np.zeros((m, n))
    A[:w, :w] = (np.eye(w) - 0.9 * np.triu(np.ones((w, w)), 1)) * (np.sin(0.45) ** np.arange(w))[:, None]
    return A


late = 0
_algos.room("cluster", "kmeans", (1, 0, 0, 0, 1), (1, 1, 1, 0, 1, 0))
for f, A, k in [(sli.interp_decomp, leaning(900, 880), 46), (sli.interp_decomp, leaning(300, 300), 200),
                (sli.interp_decomp, matrix(33, 4024, 5), 33), (sli.interp_decomp, matrix(1, 60000, 5), 1),
                (sli.interp_decomp, leaning(202, 224) * (1 + 1j), 144), (sli.estimate_rank, matrix(373, 353, 5), 1e-9),
                (sli.estimate_rank, matrix(40, 6000, 5), 1e-9), (sli.estimate_rank, matrix(40, 3000, 5, True), 1e-9),
                (sli.estimate_spectral_norm, matrix(600, 300, 5), 3), (sli.estimate_spectral_norm, matrix(600, 300, 5, True), 3)]:
    # (what the last call's instance holds is given back by a refusal in another area)
    _skltree._test_bound(1 << 22)
    try:
        _algos.room("cluster", "kmeans", (1e6, 0, 0, 0, 1), (1e6, 1, 1, 0, 1, 0))
    except MemoryError:
        pass
    _skltree._test_bound(1 << 28)
    try:
        f(A, k)
    except MemoryError:
        late += 1
_skltree._test_bound(None)
print("refused after the start:", late)
