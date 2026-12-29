# scipy.linalg's band functions (engine/algo-eigen-banded): eigen_banded.expected is SciPy 1.18.1's output (NumPy 2.5.1).
import sys
import warnings
import numpy as np
from numpy.linalg import LinAlgError
from scipy.linalg import cho_solve_banded, cholesky_banded, eigvalsh_tridiagonal, solve_banded, solveh_banded
warnings.simplefilter("ignore")
rng = np.random.RandomState(7)
nan = float("nan")


def text(x):
    x = np.asarray(x)
    if x.dtype.kind == "c":
        return text(x.real) + " + i " + text(x.imag)
    return " ".join("%.6g" % (v + 0.0) for v in np.round(x.astype(float), 9 if x.dtype != np.float32 else 4).ravel()[:7])


def row(name, f):
    try:
        x = f()
        print(name, type(x).__name__, x.dtype, x.shape, *text(x).split())
    except Exception as e:
        print(name, type(e).__name__ + ":", str(e).strip())


def band(l, u, n, kind=float):
    ab = rng.randint(-9, 10, (l + u + 1, n)).astype(float)
    ab[u] += 3 * (l + u) + 8
    if kind is complex:
        ab = ab + 1j * rng.randint(-3, 4, ab.shape)
    return ab.astype(kind)


# a small system doesn't load the kernel, a large one does; its full matrix would take 80 GB
row("small", lambda: solve_banded((1, 1), [[0, 1, 1], [4, 4, 4], [1, 1, 0]], [1, 2, 3]))
print("loaded:", "_packs.eigen_banded" in sys.modules)
n = 100000
x = np.arange(n) % 5 - 2.0
ab = np.ones((3, n))
ab[1] = 4
b = 4 * x
b[1:] += x[:-1]
b[:-1] += x[1:]
row("100000 rows", lambda: np.array([abs(solve_banded((1, 1), ab, b) - x).max() < 1e-14, abs(solveh_banded(ab[:2], b) - x).max() < 1e-14]))

try:
    from _packs import eigen_banded as side
    import _algos, _skltree
except ImportError:
    side = None

# solve_banded: every kind of band, input and right-hand side
for l, u, n, kind, b in ((1, 1, 9, float, (9,)), (0, 0, 4, float, (4, 2)), (2, 1, 9, float, (9, 3)), (0, 3, 9, complex, (9,)), (2, 2, 6, complex, (6, 2)),
                         (1, 1, 5, complex, (5,)), (4, 5, 3, float, (3,)), (1, 2, 8, np.float32, (8,)), (1, 1, 7, int, (7, 1)), (1, 1, 6, float, (6, 0))):
    ab, b = band(l, u, n, kind), rng.randint(-9, 10, b).astype(kind)
    row(f"solve {l} {u} {n} {kind.__name__}", lambda: solve_banded((l, u), ab, b))
ab, b = band(1, 2, 8), rng.randint(-9, 10, (8, 2)) + 0.0
row("complex b", lambda: solve_banded((1, 2), ab, b + 1j * b[::-1]))
row("lists", lambda: solve_banded([1, 2], ab.tolist(), b.tolist()))
wide = np.full((8, 16), nan)
wide[::2, ::2] = ab
row("strides", lambda: solve_banded((1, 2), wide[::2, ::2], b[::-1]))
ab[:2, 0] = ab[0, 1] = ab[3, 7] = nan
row("junk in unused places", lambda: solve_banded((1, 2), ab, b, check_finite=False))
row("NaN", lambda: solve_banded((1, 2), ab, b))
row("NaN in b", lambda: solve_banded((0, 0), [[1, 2, 4]], [1, nan, 2], check_finite=False))
row("overflow", lambda: solve_banded((1, 1), [[0, 1], [1e-300, 1], [0, 0]], [1e300, 1]))
row("pivoting", lambda: solve_banded((1, 1), [[0, 1, 1, 1], [0, 0, 0, 0], [1, 1, 1, 0]], [1, 2, 3, 4]))
row("one", lambda: solve_banded((0, 0), [[2]], [4]))
row("none", lambda: solve_banded((1, 1), np.zeros((3, 0)), []))
row("singular", lambda: solve_banded((2, 1), np.zeros((4, 3)), [1, 2, 3]))
row("singular tridiagonal", lambda: solve_banded((1, 1), np.zeros((3, 3)), [1, 2, 3]))
row("rows of ab", lambda: solve_banded((1, 1), np.ones((2, 3)), [1, 2, 3]))
row("rows of b", lambda: solve_banded((1, 1), np.ones((3, 3)), [1, 2]))
row("stack", lambda: solve_banded((1, 1), np.array([band(1, 1, 4)] * 2), np.ones(4)))
row("empty stack", lambda: solve_banded((1, 1), np.zeros((0, 3, 3)), [1, 2, 3]))
# the positive definite ones, upper and lower
for w, n, kind in ((1, 8, float), (3, 8, float), (0, 4, float), (4, 3, float), (1, 6, complex), (2, 7, complex), (2, 6, np.float32)):
    for lower in (False, True):
        ab, b = band(0, w, n, kind), rng.randint(-9, 10, (n, 2)).astype(kind)
        ab[-1] = 20 * w + 9
        if kind is complex:
            ab[-1] += 2j  # (the diagonal's imaginary part isn't read)
        ab = ab[::-1] if lower else ab
        name = f"{w} {n} {kind.__name__} {lower}"
        row("solveh " + name, lambda: solveh_banded(ab, b, lower=lower))
        row("cholesky " + name, lambda: cholesky_banded(ab, lower=lower))
        row("cho_solve " + name, lambda: cho_solve_banded((cholesky_banded(ab, lower=lower), lower), b))
for kind in (float, complex):
    bad = np.array([[0, 0, 0, 0, 0], [0, 1, 1, 3, 1], [4, 4, 4, 2, 4]], kind)
    row("not definite", lambda: solveh_banded(bad, np.ones(5)))
    row("not definite", lambda: cholesky_banded(bad))
row("not definite, tridiagonal", lambda: solveh_banded(bad.real[1:], np.ones(5)))
row("unused places kept", lambda: cholesky_banded([[7, 8, 1], [9, 1, 1], [4, 4, 4]]))
row("one-dimensional", lambda: cholesky_banded([4, 4]))
row("a factor with 0", lambda: cho_solve_banded(([[0, 1, 1], [2, 0, 2]], False), [1, 2, 3]))
row("a complex diagonal", lambda: cho_solve_banded(([[0, 1j], [2 + 1j, 2]], False), [1, 2]))
row("a complex diagonal", lambda: cho_solve_banded(([[2 + 1j, 2], [1j, 0]], True), [1, 2]))
row("NaN in b", lambda: cho_solve_banded(([[1, 2, 4]], False), [1, nan, 2], check_finite=False))
row("shapes", lambda: cho_solve_banded((np.ones((2, 3)), False), [1, 2]))
row("empty", lambda: cho_solve_banded((np.zeros((2, 0)), False), []))

# eigenvalues
d, e = rng.randint(-9, 10, 40) / 4, rng.randint(-9, 10, 39) / 4
every = eigvalsh_tridiagonal(d, e)
row("all", lambda: every)
row("sum, sum of squares", lambda: np.array([every.sum() - d.sum(), (every ** 2).sum() - (d ** 2).sum() - 2 * (e ** 2).sum()]))
row("(min, max]", lambda: eigvalsh_tridiagonal([1.0, 2, 2, 3], [0, 0, 0], select="v", select_range=(1, 3)))
row("by value", lambda: eigvalsh_tridiagonal(d, e, select="v", select_range=(-1, 0.5)))
for a, z in ((0, 0), (3, 9), (39, 39), (0, 39)):
    row(f"numbers {a} to {z}", lambda: eigvalsh_tridiagonal(d, e, select="i", select_range=(a, z)))
row("zeros", lambda: eigvalsh_tridiagonal([0, 0, 0], [0, 0], select="i", select_range=(1, 2)))
row("equal ones", lambda: eigvalsh_tridiagonal([2.0] * 5, [0.0] * 4, select="i", select_range=(1, 2)))
row("some of a zero matrix", lambda: eigvalsh_tridiagonal([0.0] * 3, [0.0] * 2, select="i", select_range=(0, 1)))
row("some of equal ones", lambda: eigvalsh_tridiagonal([3.0, 1, 1, 1, 2], [0.0] * 4, select="i", select_range=(1, 3)))
row("float32", lambda: eigvalsh_tridiagonal(d.astype("f"), e.astype("f")))
row("one", lambda: eigvalsh_tridiagonal([5], []))
for name, a, k in (("shape", (d, d), {}), ("complex", (d * 1j, e), {}), ("select", (d, e), dict(select="x")), ("range", (d, e), dict(select="i", select_range=(0, 40))),
                   ("order", (d, e), dict(select="v", select_range=(2, 1))), ("whole", (d, e), dict(select="i", select_range=(0.0, 1.0))),
                   ("empty", (d, e), dict(select="v", select_range=(1, 1))), ("driver", (d, e), dict(lapack_driver="x")), ("driver", (d, e), dict(select="v", select_range=(0, 1), lapack_driver="stev"))):
    row(name, lambda: eigvalsh_tridiagonal(*a, **k))

# memory: a call that is admitted is never refused halfway (each in a new instance, near the least it is said to need)
def halfway():
    count = 0
    d = np.ones(1)
    for name, shape, numbers in (
            ("banded_solve", lambda n: (3 * n, n), lambda n: (n, 1, 1, 1)), ("banded_solve", lambda n: (5 * n, n), lambda n: (n, 2, 2, 1)),
            ("banded_solve_definite", lambda n: (3 * n, n), lambda n: (n, 2, 0, 1)), ("banded_cholesky", lambda n: (3 * n,), lambda n: (n, 2, 0)),
            ("banded_cho_solve", lambda n: (3 * n, n), lambda n: (n, 0, 2, 0, 1)),
            ("tridiagonal_eigenvalues", lambda n: (n, n - 1), lambda n: (1, 0, 1))):
        for n in (17011, 139270):  # (8 n: a little over 17 pages, so that what is left of each is most)
            arrays = [np.resize(np.r_[2.0, 9.0, 4.0][:, None], (1, k))[0] if k % 2 else np.full(k, 1.5) for k in shape(n)]
            if name.startswith("banded"):
                arrays[0] = np.ones(len(arrays[0]))
                middle = len(arrays[0]) // n // 2 if name == "banded_solve" else 2
                arrays[0][middle * n:middle * n + n] = 7
            try:
                _algos.call("eigen", "banded_solve", (), (1, 1, 1, 1))  # (a mistake: its instance is given up)
            except SystemError:
                pass
            _skltree._test_bound(2 ** 31)  # (what is given up counts until the program ends)
            begun = False
            try:
                _algos.room("eigen", name, [len(a) for a in arrays], numbers(n))
                begun = True
                got = _algos.call("eigen", name, arrays, numbers(n))
                if type(got) is int:
                    print(name, "gives the error", got)
            except MemoryError as e:
                print(name, n, "refused halfway" if begun else "not admitted")
                count += 1
            finally:
                _skltree._test_bound(None)
    return count


print("refused after the start:", halfway() if side is not None else 0)
