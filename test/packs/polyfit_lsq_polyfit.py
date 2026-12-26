# The kernels of engine/algo-polyfit-lsq-polyfit behind numpy.polyfit, numpy.polynomial's fits and MATLAB's polyfit and polyval.
# What is computed is compared with the least-squares fit in exact fractions, made here; NumPy 2.5.1 loses the digits asked for.
# The rows "as NumPy" are NumPy's own output.
import sys, warnings
from fractions import Fraction as F
import numpy as np
from numpy.polynomial import Polynomial, chebyshev, hermite
import _skltree
import _matlab as M, _matlab_poly as MP

warnings.simplefilter("always")

# memory: a call that may start is never refused halfway (the bound is the least with which it may; before every other
# call, whose memory the module would still hold).  These need the long arithmetic, with weights at its largest.
import _algos
rng = np.random.default_rng(3)
refused = 0
for m, n, basis in ((600, 6, 1), (1000, 7, 5)):
    x = np.arange(m) % 3 + 0.0
    x[::3] = 1e-20 * rng.random(len(x[::3]))
    args = (x, None, np.sin(np.arange(1.0 * m)), None, rng.random(m), np.arange(n + 1, dtype=np.uint32)), (basis, m * 2.0 ** -52, 1, 2, m, n, n + 1)
    lo, hi = 1 << 18, 1 << 30
    while hi - lo > 65536:
        middle = (lo + hi) // 2
        _skltree._test_bound(middle)
        try:
            _algos.room("polyfit", "polyfit", [0 if a is None else a.size for a in args[0]], args[1])
            hi = middle
        except MemoryError:
            lo = middle
    _skltree._test_bound(hi)
    try:
        _algos.call("polyfit", "polyfit", *args)
    except MemoryError:
        refused += 1
_skltree._test_bound(None)
print("refused halfway", refused)


def rows(basis, x, degrees):
    """the basis at x, exactly; numbers are pairs (real, imaginary)"""
    x = (F(complex(x).real), F(complex(x).imag))
    v = [(F(1), F(0)), times((F(2 if basis == "hermite" else 1), F(0)), x)]
    for j in range(1, max(degrees)):
        a = times(x, v[-1])
        s, c = {"power": (1, 0), "chebyshev": (2, 1), "hermite": (2, 2 * j)}[basis]
        v.append((s * a[0] - c * v[-2][0], s * a[1] - c * v[-2][1]))
    return [v[d] for d in degrees]


def times(a, b):
    return a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]


def exact(x, y, degrees, basis="power", w=None):
    """the coefficients of the least-squares fit, inv(A* A), and the sum of squares of the residuals"""
    w = [F(1)] * len(x) if w is None else [F(v) for v in w]
    A = [[(a * s, b * s) for a, b in rows(basis, t, degrees)] for t, s in zip(x, w)]
    b = [(F(complex(v).real) * s, F(complex(v).imag) * s) for v, s in zip(y, w)]
    def product(col, v):
        t = [times((c[0], -c[1]), u) for c, u in zip(col, v)]
        return sum(r for r, _ in t), sum(i for _, i in t)
    cols, n = list(zip(*A)), len(degrees)
    T = [[product(cols[i], cols[j]) for j in range(n)] + [product(cols[i], b)] + [(F(i == j), F(0)) for j in range(n)] for i in range(n)]
    for i in range(n):  # (A* A is positive definite: no pivots)
        re, im = T[i][i]
        T[i] = [times(v, (re / (re * re + im * im), -im / (re * re + im * im))) for v in T[i]]
        for r in range(n):
            if r != i:
                f = T[r][i]
                T[r] = [(a[0] - g[0], a[1] - g[1]) for a, g in zip(T[r], (times(f, t) for t in T[i]))]
    c = [T[i][n] for i in range(n)]
    left = F(0)
    for r, v in zip(A, b):
        t = [times(p, q) for p, q in zip(r, c)]
        left += (v[0] - sum(a for a, _ in t)) ** 2 + (v[1] - sum(a for _, a in t)) ** 2
    number = lambda v: complex(v[0], v[1])
    return np.array([number(v) for v in c]), np.array([[number(v) for v in r[n + 1:]] for r in T]), float(left)


def close(got, want, tol=1e-13):
    """each number to a relative error of tol"""
    got, want = np.asarray(got).ravel(), np.asarray(want).ravel()
    return got.shape == want.shape and bool((np.abs(got - want) <= tol * np.abs(want)).all())


def raises(f):
    try:
        f()
    except Exception as e:
        return type(e).__name__ + ": " + str(e)
    return "nothing raised"


years = np.arange(1900.0, 2020.0, 10.0)
pop = np.array([76.0, 92, 106, 123, 132, 151, 179, 203, 227, 249, 281, 309])

# numpy.polyfit where doubles lose 3 to 12 digits
c, V, left = exact(years, pop, [4, 3, 2, 1, 0])
got = np.polyfit(years, pop, 4, full=True)
print("years", close(got[0], c), close(got[1], [left]), got[2], got[3].shape, got[0].dtype, type(got[2]).__name__)
got = np.polyfit(years, pop, 3, cov="unscaled")
print("covariance", close(got[1], exact(years, pop, [3, 2, 1, 0])[1].real), got[1].dtype, got[1].shape)
c, V, left = exact(range(20), np.arange(20) % 7, [8, 7, 6, 5, 4, 3, 2, 1, 0])
got = np.polyfit(range(20), np.arange(20) % 7, 8, cov=True)
print("scaled covariance", close(got[1], V.real * left / 11))

# weights, several columns, lists of degrees, the other bases; the arguments stay as they were
w = np.arange(1.0, 13.0)
w[3] = 0
Y = np.column_stack([pop, pop[::-1], np.arange(12) % 5.0])
for a in (years, Y, w):
    a.flags.writeable = False
got = np.polyfit(years[::-1], Y[::-1], 3, w=w[::-1], cov=True)
want = [exact(years, y, [3, 2, 1, 0], w=w) for y in Y.T]
print("weights and columns", close(got[0], np.column_stack([c for c, _, _ in want])),
      close(got[1], np.stack([V.real * left / 8 for _, V, left in want], axis=2)), got[1].shape)
got = np.polyfit(years, pop, 3, w=np.full(12, 1e80), cov=True)
c, V, left = exact(years, pop, [3, 2, 1, 0])
print("weights of 1e80", close(got[1], V.real * left / 8))
got = np.polyfit(years.astype(np.float32), pop.astype(np.float32), 4, rcond=0)
print("float32", close(got, exact(years, pop, [4, 3, 2, 1, 0])[0]), got.dtype)
f4 = np.float32
got = chebyshev.chebfit(years.astype(f4), pop.astype(f4), 3, rcond=1e-20, full=True)
print("float32 stays", close(got[0], exact(years, pop, [0, 1, 2, 3], "chebyshev")[0].astype(f4), 1e-7), got[0].dtype, got[1][0].dtype, got[1][2].dtype)
got = chebyshev.chebfit(years, pop, [5, 0, 1, 3, 2], full=True)
c, V, left = exact(years, pop, [0, 1, 2, 3, 5], "chebyshev")
print("a list of degrees", close(got[0][[0, 1, 2, 3, 5]], c), got[0][4], close(got[1][0], [left]), got[1][1])
print("hermite", close(hermite.hermfit(years, pop, 4), exact(years, pop, [0, 1, 2, 3, 4], "hermite")[0]))
got = Polynomial.fit(years, pop, 4, domain=[-1, 1])
print("a class", type(got).__name__, close(got.coef, exact(years, pop, range(5))[0]))
many = np.polyfit(years, np.outer(pop, np.arange(1.0, 5001.0)), 4)  # (more than the 4096 columns that were the most once)
print("5000 columns", close(many[:, 4999], 5000 * exact(years, pop, [4, 3, 2, 1, 0])[0]))

# complex numbers: the covariance is inv(A* A), with real variances
z = np.array([0, 1, 1j, 1 + 2j, 2 - 1j, -1])
got = np.polyfit(z, z ** 3 + 1, 2, cov="unscaled")
c, V, left = exact(z, z ** 3 + 1, [2, 1, 0])
print("complex x", bool(np.abs(got[0] - c).max() < 1e-14), bool(np.abs(got[1] - V).max() < 1e-14), got[1].diagonal().imag.tolist())
got = np.polyfit(years, pop + 1j * pop[::-1], 4, cov=True)
print("complex y", close(got[0], exact(years, pop + 1j * pop[::-1], [4, 3, 2, 1, 0])[0]), got[1].dtype)

# as NumPy: warnings, errors, and fits that need no more digits
for x, y, n, kw in ((years, pop, 11, {}), ([1, 1, 2], [1, 2, 3], 2, {}), ([1, 2, 3], [1, 3, 2], 1, {}), ([5], [2], 0, {})):
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        got = np.polyfit(x, y, n, **kw)
    print("as NumPy", got.shape, [str(v.message) for v in seen], np.round(got, 9).tolist() if n < 11 else "many")
print("as NumPy", raises(lambda: np.polyfit([], [], 1)), "|", raises(lambda: np.polyfit([1, 2], [1], 1)), "|", raises(lambda: np.polyfit([1, 2], [1, 2], -1)))
print("as NumPy", raises(lambda: np.polyfit(years[:4], pop[:4], 3, cov=True)), "|", raises(lambda: np.polyfit([1, np.nan], [1, 2], 1)))
print("as NumPy", np.polyfit(years, np.where(years == 1950, np.nan, pop), 4).tolist())


# MATLAB's polyfit and polyval
def matlab(x, y, n, out=3, **kw):
    return MP.polyfit_(out, M._unmat(np.array([x])), M._unmat(np.array([y])), float(n), *kw.get("opts", ()))


p, S, mu = matlab(years, pop, 4, opts=(M.Str("Normalize"), False))
S = S.a[0]
R = M._mat(S["R"])
c, V, left = exact(years, pop, [4, 3, 2, 1, 0])
print("polyfit", close(np.ravel(p), c), close([S["normr"]], [left ** 0.5]), S["df"], list(S),
      close([S["rsquared"]], [1 - left / float(np.sum((pop - pop.mean()) ** 2))]), close((R.T @ R)[-1], [float(sum(F(t) ** k for t in years)) for k in (4, 3, 2, 1, 0)]))
p, S, mu = matlab(years, pop, 2)
y, delta = MP.polyval_(2, p, M._unmat(np.array([[1955.0, 2050.0]])), S, mu)
t = [(v - np.ravel(mu)[0]) / np.ravel(mu)[1] for v in (*years, 1955.0, 2050.0)]
c, V, left = exact(t[:12], pop, [2, 1, 0])
v = np.vander(t[12:], 3)
print("polyval", close(np.ravel(y), v @ c, 1e-12), close(np.ravel(delta), np.sqrt(left / 9 * (1 + (v @ V.real * v).sum(axis=1))), 1e-12))
print("complex polyfit", bool(np.abs(np.ravel(matlab(z, z ** 3 + 1, 2, 1)) - exact(z, z ** 3 + 1, [2, 1, 0])[0]).max() < 1e-14))
print(raises(lambda: matlab([1.0, 1, 1, 2], [1.0, 2, 3, 4], 2, 1)))
print(raises(lambda: matlab([1.0, 2, 3], [1.0, 2], 1, 1)))
p, S, mu = matlab(years, pop, 8, opts=(M.Str("Normalize"), False))
print(raises(lambda: MP.polyval_(2, p, 2050.0, S)))

# a fit that the kernel would cut, and the caller's rcond and doubles don't, stays the caller's
near = 1 + 1e-6 * np.sin(np.arange(9.0))
uncut = np.polyfit(near, np.cos(np.arange(9.0)), 4, rcond=1e-20, full=True)

# without the kernels everything that worked before works, with the digits doubles have
sys.modules["_packs"] = sys.modules["_packs.polyfit_lsq_polyfit"] = None
c = exact(years, pop, [4, 3, 2, 1, 0])[0]
print("without the kernel", close(np.polyfit(years, pop, 4), c), close(np.polyfit(years, pop, 4), c, 1e-4), close(np.ravel(matlab(years, pop, 4, 1)), c, 1e-4))
print("cut by the kernel only", uncut[2], np.array_equal(uncut[0], np.polyfit(near, np.cos(np.arange(9.0)), 4, rcond=1e-20)))
