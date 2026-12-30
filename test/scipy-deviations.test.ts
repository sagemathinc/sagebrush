// Where Sagebrush's SciPy differs from SciPy 1.18.1 on purpose (design/python-deviations.md, design/scipy-deviations.md). Each result is checked
// against something other than SciPy's value: exact integer arithmetic, or the same data by another path.
import test from "node:test";
import { execFileSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
const run = (code: string) => execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8" });

test("scalar distances of integer vectors do not wrap around", () => {
  run(`
import math
import random
import numpy as np
from scipy.spatial import distance as D

def near(a, b):
    assert abs(float(a) - b) <= 4e-15 * max(1, abs(b)), (dtype, a, b)

rng = random.Random(5)
for dtype in ("uint8", "int8", "uint16", "int16", "uint32", "int32"):
    lo, hi = int(np.iinfo(dtype).min), int(np.iinfo(dtype).max)
    for trial in range(8):
        a, b = [[rng.choice([lo, hi, rng.randint(lo, hi)]) for _ in range(5)] for _ in range(2)]
        u, v = np.array(a, dtype), np.array(b, dtype)
        d = [x - y for x, y in zip(a, b)]
        square = sum(x * x for x in d)
        assert int(D.cityblock(u, v)) == sum(map(abs, d)), dtype
        assert int(D.chebyshev(u, v)) == max(map(abs, d)), dtype
        assert int(D.chebyshev(u, v, w=[1, 0, 1, 1, 1])) == max(abs(x) for i, x in enumerate(d) if i != 1), dtype
        near(D.euclidean(u, v), math.sqrt(square))
        near(D.minkowski(u, v, np.inf), max(map(abs, d)))
        near(D.minkowski(u, v, 1), sum(map(abs, d)))
        near(D.seuclidean(u, v, np.full(5, 4.)), math.sqrt(square) / 2)
        near(D.mahalanobis(u, v, np.eye(5)), math.sqrt(square))
        near(D.canberra(u, v), sum(abs(x - y) / (abs(x) + abs(y)) for x, y in zip(a, b) if x or y))
        dot = sum(x * y for x, y in zip(a, b))
        norms = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
        near(D.cosine(u, v), 1 - dot / norms)
        near(D.cosine(u, v), float(D.cdist([u], [v], "cosine")[0, 0]))

# uint64, past int64's range too (built by shifts: larger literals are refused).
dtype = "uint64"
for a, b, shift in (([1, 2, 0], [0, 0, 0], 62), ([1, 3, 2], [3, 0, 2], 61), ([10, 250], [20, 240], 0), ([1, 0], [0, 0], 63)):
    u, v = [np.left_shift(np.array(x, dtype), np.uint64(shift)) for x in (a, b)]
    d = [(x - y) << shift for x, y in zip(a, b)]
    root = math.sqrt(sum(x * x for x in d))
    assert int(D.cityblock(u, v)) == sum(map(abs, d)), (a, b)
    assert int(D.chebyshev(u, v)) == max(map(abs, d)), (a, b)
    near(D.euclidean(u, v), root)
    near(D.minkowski(u, v, 1), sum(map(abs, d)))
    near(D.minkowski(u, v, np.inf), max(map(abs, d)))
    near(D.seuclidean(u, v, np.full(len(a), 4.)), root / 2)
    near(D.mahalanobis(u, v, np.eye(len(a))), root)
    # (off the diagonal the signs of the differences count)
    VI = np.eye(len(a))
    VI[0, 1] = VI[1, 0] = .5
    near(D.mahalanobis(u, v, VI), math.sqrt(sum(x * x for x in d) + d[0] * d[1]))

# A long integer vector gives cdist's cosine by a plain product.
dtype = "uint8"
u, v = [np.array([rng.randint(0, 255) for _ in range(5000)], dtype) for _ in range(2)]
near(D.cosine(u, v), float(D.cdist([u], [v], "cosine")[0, 0]))

dtype = "bool"
x, y = np.array([[1, 1, 0, 0], [1, 0, 1, 1]], bool)
near(D.cosine(x, y), 1 - 1 / math.sqrt(6))

# The scalar types stay SciPy's where the value fits.
u, v = np.array([[10, 250], [20, 240]], np.uint8)
assert repr((D.cityblock(u, v), D.chebyshev(u, v), D.cosine(u, v))) == "(np.uint64(20), np.uint8(10), np.float64(0.0009313580280889688))"
p, q = np.array([[100, -100], [-100, 100]], np.int8)
assert repr((D.cityblock(p, q), D.chebyshev(p, q))) == "(np.int64(400), np.int64(200))"
`);
});

test("undefined distances and correlations are NaN", () => {
  run(`
import warnings
import numpy as np
from scipy import stats
from scipy.spatial import distance as D

warnings.simplefilter("ignore")
nan = np.nan
a, b = [nan, 1, 2], [5, nan, 0]
assert np.isnan(D.jensenshannon(a, b))
assert np.isnan(D.pdist([a, b], "jensenshannon")).all()
assert np.isnan(D.cdist([a], [b], "jensenshannon")).all()
for alternative in ("two-sided", "less", "greater"):
    omitted = stats.spearmanr([1, nan, 3, 4, 6], [2, 5, 2, 2, 2], nan_policy="omit", alternative=alternative)
    dropped = stats.spearmanr([1, 3, 4, 6], [2, 2, 2, 2], alternative=alternative)
    assert np.isnan([omitted.statistic, omitted.pvalue, dropped.statistic, dropped.pvalue]).all()
`);
});

test("scipy.signal extends one sample by itself and refuses to extend none", () => {
  run(`
import numpy as np
from scipy import signal as S

h = [1, 2, 3]
for mode in ("reflect", "antireflect", "smooth"):
    assert S.upfirdn(h, [2], mode=mode).tolist() == [12, 12, 12], mode
    assert S.upfirdn(h, [[2], [5]], 2, axis=1, mode=mode).tolist() == S.upfirdn(h, [[2], [5]], 2, axis=1, mode="edge").tolist()
    assert S.resample_poly([7.], 2, 3, padtype=mode).tolist() == S.resample_poly([7.], 2, 3, padtype="edge").tolist()
for mode in ("wrap", "edge", "smooth", "symmetric", "reflect", "antisymmetric", "antireflect", "line"):
    try:
        S.upfirdn(h, [], mode=mode)
    except ValueError as e:
        assert str(e) == "mode %r cannot extend an empty signal" % mode, e
    else:
        assert False, mode
    assert S.resample_poly([], 2, 3, padtype=mode).shape == (0,)

x = np.arange(6.).reshape(2, 3)
try:
    S.upfirdn(h, x, 2, axis=True)
except ValueError as e:
    assert str(e) == "axis=True needs 7 samples or more along every other axis", e
else:
    assert False
y, zf = S.lfilter([1., 2.], [1., .5], [], zi=[3.])
assert y.shape == (0,) and zf.tolist() == [3]
`);
});

// (design/scipy-deviations.md, #23445: h = 1/L, where the pair's own error estimate is 0, gave 1/3 for exp(-1))
test("RK23's first step on a fast decay is within the tolerance", () => {
  run(`
import numpy as np
from scipy.integrate import RK23, solve_ivp

def worst(s, L):
    e = np.abs(s.y[0] - np.exp(-L * s.t)) / (1e-3 * np.exp(-L * s.t) + 1e-6)
    return float(e[1]), float(e.max())

for L in (1e5, 1e6, 1e8):
    s = solve_ivp(lambda t, y: -L * y, (0, 15 / L), [1.0], method="RK23")
    first, most = worst(s, L)
    # (about 14 tolerances come from later steps, as on the slow problem below)
    assert s.status == 0 and first < 1 and most < 20, (L, first, most)
    # the native arithmetic, and the Python loops, which take the complex state
    c = solve_ivp(lambda t, y: -L * y, (0, 15 / L), [1 + 1j], method="RK23")
    assert abs(c.y[0][1] / (1 + 1j) - np.exp(-L * c.t[1])) < 1e-3, L

# backwards, and with the solver's own steps
s = RK23(lambda t, y: 1e6 * y, 0, [1.0], -15e-6)
s.step()
assert abs(s.y[0] - np.exp(1e6 * s.t)) < 1e-3, (s.t, s.y)

# a small state, whose step is only 1.3 tolerances off; a driven decay, and one beside a slow component
s = solve_ivp(lambda t, y: -1e6 * y, (0, 15e-6), [4e-5], method="RK23")
assert abs(s.y[0][1] - 4e-5 * np.exp(-1e6 * s.t[1])) < 1e-6 and s.t[1] < 1e-6
s = solve_ivp(lambda t, y: -1e6 * (y - 3), (0, 15e-6), [1.0], method="RK23")
assert abs(s.y[0][1] - (3 - 2 * np.exp(-1e6 * s.t[1]))) < 4e-3
s = solve_ivp(lambda t, y: [-1e6 * y[0], -y[1]], (0, 15e-6), [1.0, 1e-3], method="RK23")
assert abs(s.y[0][1] - np.exp(-1e6 * s.t[1])) < 2e-3

# other equations keep SciPy's step: these two are exact at it, and the first allows no smaller one
T = 1e15
s = solve_ivp(lambda t, y: 2 * (t - T) - (y - (t - T)**2) / (4 * (t - T) + 1), (T, T + 1), [0.0], method="RK23")
assert s.status == 0 and abs(s.y[0][-1] - 1) < 1e-12, s
s = solve_ivp(lambda t, y: 2e8 * t - 12e6 * (1 - 1e6 * t)**2 * (y - 1e8 * t * t), (0, 1e-6), [0.0], method="RK23", t_eval=[2e-7])
assert s.status == 0 and abs(s.y[0][0] - 4e-6) < 1e-15, s
# a decay whose first step cannot be smaller goes on as in SciPy
s = solve_ivp(lambda t, y: -0.8 * y, (T, T + 2), [1.0], method="RK23")
assert len(s.t) > 1 and s.t[1] == T + 1.25 and abs(s.y[0][1] - 1 / 3) < 1e-15, s

# a first step the user gives is not questioned, and a good one is SciPy's
s = solve_ivp(lambda t, y: -1e6 * y, (0, 15e-6), [1.0], method="RK23", first_step=1e-6)
assert s.t[1] == 1e-6 and abs(s.y[0][1] - 1 / 3) < 1e-15
s = solve_ivp(lambda t, y: -1e3 * y, (0, 15e-3), [1.0], method="RK23")
assert abs(s.t[1] * 1e3 - 0.2155) < 1e-4 and s.nfev == 80 and len(s.t) == 27
`);
});

test("scipy.special and scipy.stats give the value at the edges of the doubles", () => {
  // (each true value from mpmath at 400 digits)
  run(`
import numpy as np
import scipy.special as sp
from scipy import stats
from scipy.integrate import simpson, trapezoid
inf = np.inf
def near(a, b, tol=1e-13):
    assert abs(a - b) <= tol * abs(b), (a, b)
near(stats.binom.logpmf(1, 1e15, 5e-324), -709.90129552647058)
near(stats.binom.logpmf(667, 1e15, 5e-324), -477178.6955352755)
near(stats.binom.logpmf(1, 1e308, 0.5), -6.9314718055994532e307)
near(stats.binom.logpmf(1, 1e308, 5e-324), -35.243863279215192)
for law in (stats.gamma(2), stats.f(3, 7.5), stats.f(30, 2), stats.chi2(2.5), stats.chi2(1e4), stats.dweibull(2), stats.genhyperbolic(1.5, 2, .5)):
    assert law.pdf(inf) == 0 and law.logpdf(inf) == -inf and law.pdf(-inf) == 0 and law.logpdf(-inf) == -inf
near(stats.chi2.logpdf(1e4, 1e4), -5.8706989761393812)
near(stats.chi2.logpdf(1e308, 1e308), -355.86361644456768)
assert sp.betainc(1e-313, 1e-313, 0.3) == 0.5 and sp.betainc(1e-300, 1e-300, 0.3) == 0.5
near(sp.binom(1e5, 2.5), 951515020755.30316)
near(sp.binom(-0.5, 1e5), 0.0017841218859990198, 1e-11)
near(sp.binom(-0.5, 1e300), 5.6418958354775627e-151)
assert sp.binom(0, 1e300) == 0 and sp.binom(1e5, 1e300) == 0 and sp.binom(inf, 1e5) == inf
assert sp.poch(0, -1e5) == 0 and sp.poch(-1e5, 1e5) == inf and sp.poch(inf, -3) == 0 and np.isnan(sp.poch(0, np.nan))
for n in (3, 3.0, 5.0):
    assert sp.eval_legendre(n, inf) == inf and sp.eval_legendre(n, -inf) == -inf
assert sp.eval_legendre(2, -inf) == inf and sp.eval_legendre(2.0, -inf) == inf and sp.eval_legendre(-3.0, -inf) == inf
assert sp.eval_chebyt(3, inf) == inf and sp.eval_chebyu(3, -inf) == -inf and sp.eval_laguerre(1.0, inf) == -inf and sp.eval_hermite(5, inf) == inf
assert sp.eval_legendre(2.5, -1) == -inf and np.isnan(sp.eval_legendre(2.5, -1.5)) and sp.eval_gegenbauer(0, 0, 0.3) == 1
near(sp.eval_gegenbauer(2.5, -0.5, 0.3), 0.29114988610671955)
near(sp.eval_jacobi(-3, 0, 0, 0.3), -0.365)
assert sp.legendre(50).coeffs[-2] == 0 and sp.hermite(20).coeffs[-2] == 0 and sp.sh_chebyt(0).limits == (0, 1)
near(sp.gegenbauer(1, -0.3).normcoef, 1.2696217447590368)
near(sp.chebyu(0).normcoef, 1.2533141373155003)
for x, y, re in ((1e-310, 27, 4499169.622955824), (1e-310, 30, 8.26968128796497e80), (1e-200, 27, 4.4991696229558376e116)):
    v, w, u = complex(sp.erf(complex(x, y))), complex(sp.erfc(complex(x, y))), complex(sp.erfi(complex(y, x)))
    near(v.real, re)
    near(w.real, 1 - re)
    near(u.imag, re)
    assert v.imag == inf and w.imag == -inf and u.real == inf
v = trapezoid([1.0, 2.0, 3.0], x=[0j, 1j, 2j])
assert v == 4j and v.dtype == np.complex128
assert trapezoid(np.array([1, 2, 3], "F"), x=[0.0, 1.0, 2.0]).dtype == np.complex64
near(simpson([True] * 4, dx=np.int8(100)), 300.0)
near(simpson(np.int16([0, 1, 2, 3]), dx=np.int16(100)), 450.0)
`);
});

test("Jensen-Shannon distances of rows with a tiny sum, and a boolean distance matrix with a tolerance", () => {
  run(`
import numpy as np
from scipy.spatial import distance as D
from scipy.special import rel_entr
assert D.pdist([[1e-320], [1]], "jensenshannon").tolist() == [0.0]
x = np.array([[3e-318, 1e-318], [1., 1.]])
p, q = x[0] / x[0].sum(), x[1] / x[1].sum()
m = (p + q) / 2
want = np.sqrt((rel_entr(p, m).sum() + rel_entr(q, m).sum()) / 2)
assert abs(D.pdist(x, "jensenshannon")[0] - want) < 1e-14, (D.pdist(x, "jensenshannon"), want)
assert D.is_valid_dm(np.array([[False, True], [True, False]]), tol=.5) is True
assert D.is_valid_dm(np.array([[False, True], [False, False]]), tol=.5) is False
assert D.is_valid_dm(np.array([[False, False], [True, False]]), tol=.5) is False
`);
});

test("scipy.stats: bounds between two points, a box with a NaN bound, complex arguments", () => {
  run(`
import numpy as np
from scipy import stats
b = stats.binom(2, .5)
for lb, ub, want in ((.5, 1.5, .5), (1, 1.5, .5), (.5, 2, 1.), (1.2, 1.8, 0.), (-.5, .5, 0.), (-3.5, 9.5, 1.)):
    assert abs(b.expect(lb=lb, ub=ub) - want) < 1e-14, (lb, ub)
assert abs(b.expect(lb=.5, ub=1.5, conditional=True) - 1) < 1e-14
assert abs(stats.binom(200, .5).expect(lb=89.5, ub=110.5) - stats.binom(200, .5).expect(lb=90, ub=110)) < 1e-9
assert abs(stats.binom(2, .5, loc=3).expect(lb=3.5, ub=4.5) - 2) < 1e-14
k = stats.gaussian_kde([[0, 1, 0], [0, 0, 1]])
assert np.isnan(k.integrate_box([-np.inf] * 2, [0, np.nan])) and np.isnan(k.integrate_box([np.nan, 0], [1, 1]))
for f in (lambda: stats.uniform.cdf(np.array([.5 + 1j])), lambda: stats.expon.pdf(.5 + 1j), lambda: stats.gamma.pdf([.5 + 1j], 2),
          lambda: stats.norm.pdf(1, loc=1j), lambda: stats.binom.pmf(1 + 1j, 2, .5)):
    try:
        f()
    except NotImplementedError as e:
        assert "complex" in str(e)
    else:
        raise AssertionError("the imaginary part was dropped")
for x in (1 + 2j, np.array([1 + 2j]), np.array([np.complex128(1 + 2j)], object)):
    for f in (lambda: stats.uniform.rvs(loc=x, size=1, random_state=0), lambda: stats.norm.rvs(scale=x, size=1), lambda: stats.gamma.rvs(x, size=1),
              lambda: stats.binom.rvs(3, x, size=1), lambda: stats.norm.pdf(x), lambda: stats.uniform.interval(x), lambda: stats.uniform.interval(.5, x),
              lambda: stats.gamma.support(x), lambda: stats.gamma.support(1, x), lambda: stats.gamma.mean(x)):
        try:
            f()
        except NotImplementedError as e:
            assert "complex" in str(e)
        else:
            raise AssertionError("the imaginary part was dropped")
assert stats.norm.pdf(np.array([.5], object)).tolist() == [stats.norm.pdf(.5)]
assert stats.uniform.cdf(np.array([.5 + 0j])).tolist() == [.5]
`);
});

test("results where SciPy stops for the dtype or the shape alone", () => {
  run(`
import numpy as np
from scipy import optimize, sparse
from scipy.sparse.csgraph import laplacian
from scipy.sparse.linalg import norm
from scipy.special import log_softmax
g = [[0, 3, 1], [3, 0, 0], [1, 0, 0]]
assert laplacian(np.uint8(g), normed=True).tolist() == laplacian(np.array(g, float), normed=True).tolist()
assert log_softmax([True, False]).tolist() == log_softmax([1, 0]).tolist()
assert norm(sparse.csr_array(np.zeros((0, 3))), np.inf) == np.linalg.norm(np.zeros((0, 3)), np.inf) == 0
assert norm(sparse.csr_array([]), np.inf).tolist() == [0.0]
x, r = optimize.ridder(lambda x: x - 3, 1, 9, maxiter=0, disp=False, full_output=True)
assert not r.converged and 1 <= x <= 9
`);
});

test("the order -1 norm of a sparse vector, and a masked erosion into a float array", () => {
  run(`
import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.linalg import norm
assert norm(sparse.coo_array(np.array([3., 0., 1.])), -1) == 0
assert norm(sparse.coo_array(np.array([3., 1.])), -1) == .75
for iterations in (1, 2):
    out = np.zeros((1, 5))
    ndimage.binary_erosion(np.ones((1, 5), bool), iterations=iterations, mask=np.array([[1, 0, 1, 1, 1]], bool), output=out)
    assert out.tolist() == [[0, 1, 0, 0, 0]], (iterations, out)
`);
});

test("a border value the image's type can't hold, and heights that are not finite", () => {
  run(`
import numpy as np
from scipy import ndimage as nd
a = np.uint8([5, 7])
constant = dict(mode="constant", cval=-1)
assert nd.maximum_filter(a, footprint=[1, 1, 0], **constant).tolist() == [5, 7]
assert nd.maximum_filter(a, size=2, **constant).tolist() == [5, 7]
assert nd.minimum_filter(a, footprint=[1, 1, 0], output=float, **constant).tolist() == [-1, 5]
assert nd.minimum_filter(a, size=2, output=float, **constant).tolist() == [-1, 5]
for d in (np.uint8, np.uint64):
    assert nd.grey_dilation(d([10, 20, 30]), structure=[0, 0, 1], **constant).tolist() == [20, 30, 30]
image = np.uint8([[10, 20, 30], [40, 255, 60], [70, 80, 90]])
for c in (-1, 300, np.inf, np.nan):
    assert nd.grey_dilation(image, structure=[[0, 0, 0], [0, 1, 0], [0, 0, 0]], mode="constant", cval=c)[1, 1] == 90
for d in (np.int32, np.int64):
    assert nd.grey_erosion(d([10, 20, 30]), structure=[0, 0, -np.inf]).tolist() == [10, 10, 20]
`);
});

test("scipy.spatial.distance: the smallest double, and observations whose squares overflow", () => {
  run(`
import math
import numpy as np
from scipy.spatial import distance as D
want = 1.3085492146388467e-162
for got in (D.pdist([[5e-324, 1], [0, 1]], "jensenshannon")[0], D.cdist([[0, 1]], [[5e-324, 1]], "jensenshannon")[0, 0], D.jensenshannon([5e-324, 1], [0, 1])):
    assert abs(got / want - 1) < 1e-14, got
r = D.jensenshannon(np.float32([[1e-45, 1], [1, 0]]), np.float32([[0, 1], [0, 1]]), axis=1)
assert r.dtype == np.float32 and abs(r[1] - math.sqrt(math.log(2))) < 1e-6 and 0 < r[0] < 1e-22
assert abs(D.jensenshannon([5e-324, 1], [0, 1], base=2) / (want / math.sqrt(math.log(2))) - 1) < 1e-14
line = [[0.], [1.], [2.]]
for unit in (1, 1e200, 1.7e307 / 2):
    for metric in ("mahalanobis", D.mahalanobis):
        assert np.allclose(D.pdist(np.array(line) * unit, metric), [1, 2, 1], rtol=1e-14)
x = np.random.RandomState(0).randn(7, 3)
y = x * [1e200, 1, 1e-3]
assert np.allclose(D.pdist(y, "mahalanobis"), D.pdist(x, "mahalanobis"), rtol=1e-12)
assert np.allclose(D.cdist(y[:2], y, "mahalanobis"), D.cdist(x[:2], x, "mahalanobis"), rtol=1e-12)
assert np.allclose(D.pdist([[0., 1], [1e200, 3], [2e200, -1]], "mahalanobis"), 2, rtol=1e-12)
for lost in (np.nan, np.inf):
    assert np.isnan(D.pdist([[0.], [lost], [2.]], "mahalanobis")).all()
`);
});

test("sqrtm of a diagonal matrix with -inf is the diagonal of the roots", () => {
  run(`
import numpy as np
from scipy.linalg import sqrtm
for d, roots in (([4., 0., -np.inf], [2, 0, complex(0, np.inf)]), ([4., 1., -np.inf], [2, 1, complex(0, np.inf)])):
    for r in (sqrtm(np.diag(d)), sqrtm(np.stack([np.eye(3), np.diag(d)]))[1]):
        for i in range(3):
            for j in range(3):
                assert complex(r[i, j]) == (roots[i] if i == j else 0), (d, r)
`);
});
