# scipy.optimize.nnls and lsq_linear over their kernel (engine/algo-bounded-nnls-bvls), against SciPy 1.18.1 under
# CPython, whose output is bounded_nnls_bvls.expected.  Every problem here has one solution, and SciPy finds it, but for
# "dependent columns" and "several".
import numpy as np
import scipy.sparse as sp
from scipy.optimize import Bounds, lsq_linear, nnls

try:
    import _algos, _skltree
except ImportError:  # (CPython)
    _algos = None


def plain(v, digits=7):
    return (np.round(np.asarray(v, float), digits) + 0.0).tolist()


def row(tag, f):
    try:
        print(tag, *f())
    except Exception as e:
        print(tag, type(e).__name__, e)


def both(A, b):
    x, norm = nnls(A, b)
    return plain(x), plain(norm), x.dtype, type(norm).__name__


def box(A, b, *args, **more):
    r = lsq_linear(A, b, *args, **more)
    return plain(r.x), plain(r.cost), plain(r.active_mask), r.success, plain(r.optimality, 5)


# matrices of full rank with all variables free, which use all the room a call has asked for; the first is the first call of its instance
r = np.random.RandomState(0)
A = r.rand(500, 500)
row("nnls 500 500", lambda: (bool(abs(nnls(A, A @ np.ones(500))[0] - 1).max() < 1e-7),))
A, b = r.randn(700, 700), r.randn(700)
row("lsq_linear 700 700", lambda: (round(lsq_linear(A, b, (-1, 1)).cost, 4),))
A, b = sp.diags_array([-1.0, 4.0, -1.0], offsets=[-1, 0, 1], shape=(1000, 1000)).tocsr(), r.randn(1000)
row("tridiagonal 1000", lambda: (round(lsq_linear(A, b, (-0.3, 0.3)).cost, 4),))

r = np.random.RandomState(5)
for k in range(24):
    n = r.randint(1, 9)
    m = n + r.randint(0, 12)
    A, b = r.randint(-9, 10, (m, n)) + 10.0 * np.eye(m, n), r.randint(-20, 21, m) * 1.0
    row(f"nnls {m} {n}", lambda: both(A, b))
    low = -r.randint(0, 3, n) / 4.0
    row(f"box {m} {n}", lambda: box(A, b, (low, low + r.randint(1, 4, n) / 4.0), method="bvls"))

# a larger one: many variables on each bound, and here none that is only near it (SciPy leaves one 6e-17 inside)
A, b = r.standard_normal((120, 60)), r.standard_normal(120) * 9
x = lsq_linear(A, b, (-0.5, 0.5), method="bvls").x
g = A.T @ (A @ x - b)
print("larger", plain(x, 6), int(np.isclose(x, -0.5).sum()), int(np.isclose(x, 0.5).sum()),
      _algos is None or bool(((x == -0.5) == np.isclose(x, -0.5)).all() and (g[x == -0.5] > 0).all() and (g[x == 0.5] < 0).all()))

# what may be given
A, b = np.array([[1.0, 2, 0], [3, 1, 1], [0, 4, 2], [2, 2, 1]]), np.array([4.0, 1, 3, 1])
wide = np.zeros((8, 6))
wide[::2, ::2] = A
fixed = A.copy()
fixed.setflags(write=False)
for tag, P, q in [("lists", A.tolist(), b.tolist()), ("integers", A.astype(int), b.astype(int)), ("float32", A.astype("f4"), b.astype("f4")),
                  ("read-only", fixed, b), ("steps", wide[::2, ::2], np.repeat(b, 2)[::2]), ("backwards", A[::-1], b[::-1]),
                  ("Fortran", np.asfortranarray(A), b), ("one column", A[:, 1:2], b), ("no column", A[:, :0], b), ("zeros", A * 0, b)]:
    row(tag, lambda: both(P, q)[:3])
row("b a column", lambda: both(A, b[:, None]))
for form in ("csr_array", "csc_array", "coo_array"):
    row(form, lambda: box(getattr(sp, form)(A), b, Bounds(np.zeros(3), np.ones(3)))[:3])
row("one side", lambda: box(A, b, (-np.inf, [0.5, 0.25, np.inf]), method="bvls"))
row("no bounds", lambda: box(A, b))
# the first column is the sum of the others: SciPy says success at x near 2e15 (1, -1, -1), with a cost above the least.  By hand:
# A x is 5/3 and 50/3, the means of the halves of b; the shortest such x is (55, -40, 95)/9, and the cost is 206/3
row("dependent columns", lambda: box([[1, 1, 0]] * 3 + [[1, 0, 1]] * 3, [0, 1, 4, 9, 16, 25]))

# numbers whose squares overflow
row("1e200", lambda: (plain(nnls(A * 1e200, b * 1e200)[0]), plain(nnls(A * 1e200, b * 1e200)[1] / 1e200)))
# more variables free at once than there is room for at first
at = np.arange(17)
tall = sp.csr_array((np.ones(17), (at * 50000, at)), shape=(1050000, 17))
q = np.zeros(1050000)
q[at * 50000] = (at + 1) / 100
row("17 free", lambda: (plain(lsq_linear(tall, q, (0, 1)).x, 3),))

# what is refused
row("NaN", lambda: nnls(A * np.nan, b))
row("infinite b", lambda: nnls(A, b * np.inf))
row("A a vector", lambda: nnls(A[0], b))
row("b too short", lambda: nnls(A, b[:3]))
row("b a matrix", lambda: nnls(A, np.c_[b, b]))
row("one change", lambda: nnls(np.eye(4), np.ones(4), maxiter=1))
row("bounds crossed", lambda: box(A, b, (1, 0)))
row("bounds' shape", lambda: box(A, b, ([0, 0], [1, 1])))
row("method", lambda: box(A, b, method="x"))


def halfway():
    """how many of ten calls that had started ended for lack of memory, under a bound that some of them don't fit in"""
    if _algos is None:
        return 0
    late = 0
    for m, n in [(300, 300), (9, 7000), (4, 20000), (700, 200), (60000, 5), (100000, 1), (900, 60), (60, 900), (400, 390), (1, 1)]:
        # (every variable is set free: the most room is used)
        A = np.abs(r.standard_normal((m, n)))
        b = A @ np.ones(n) + r.standard_normal(m) / 100
        for size in (5, 12, 24):
            _skltree._test_bound(_algos._state()[0] + int(size * 2 ** 20))
            try:
                nnls(A, b)
            except MemoryError:
                # (refused before the start, the same call is refused again and gives no instance up)
                given_up = _algos._state()[1]
                try:
                    nnls(A, b)
                except MemoryError:
                    pass
                late += _algos._state()[1] != given_up
            finally:
                _skltree._test_bound(None)
    return late


print("refused after the start:", halfway())

# 100 + 100 at one place of an int8 matrix, and columns of very different sizes
s = lsq_linear(sp.csr_array((np.array([100, 100], np.int8), [0, 0], [0, 2]), shape=(1, 1)), [200.], bounds=(0, 3))
print("int8", plain(s.x), plain(s.cost), s.success)
for big in (1e8, 1e15):
    A = np.zeros((10, 2))
    A[0, 0], A[1, 1] = big, 1
    s = lsq_linear(A, [0, 1] + [0] * 8, bounds=(0, 2))
    print("beside %g" % big, plain(s.x), plain(s.cost), s.success)

# More columns than rows, so that several x are best: the one that the largest gradient leads to, as in SciPy
row("several", lambda: both([[1, 2, 3]], [4]))
r = np.random.default_rng(3)
for k in range(24):
    m = int(r.integers(1, 5))
    n = m + int(r.integers(1, 6))
    A, b = r.integers(0, 10, (m, n)) * 1.0, r.integers(1, 12, m) * 1.0
    row("several %d %d" % (m, n), lambda: both(A, b))
