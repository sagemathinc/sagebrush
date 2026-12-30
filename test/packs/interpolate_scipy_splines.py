# scipy.interpolate's smoothing splines, spline surfaces, periodic splines and roots (engine/algo-interpolate-scipy-splines)
# against SciPy 1.18.1, whose output is interpolate_scipy_splines.expected, but for the rows after "ours": there SciPy is
# wrong or doesn't answer, and each row checks what is right by itself.
import warnings
import numpy as np
from scipy.interpolate import (BSpline, CubicSpline, InterpolatedUnivariateSpline, LSQBivariateSpline, LSQUnivariateSpline, PPoly,
                               RectBivariateSpline, SmoothBivariateSpline, UnivariateSpline, bisplev, bisplrep, make_interp_spline,
                               make_lsq_spline, make_smoothing_spline, spalde, splev, splprep, splrep, sproot)


def plain(v):
    if isinstance(v, BSpline):
        return ["BSpline", v.k, plain(v.t), plain(v.c), plain(v.extrapolate), v.axis]
    if isinstance(v, np.ndarray) and v.dtype != object:
        flat = [f"{a:.8g}" if abs(a) > 1e-9 or a != a else "0" for a in v.ravel().tolist()]
        return [v.dtype.name, v.shape, " ".join(flat[:6]), " ".join(flat[-3:])]
    if isinstance(v, (list, tuple, np.ndarray)):
        return [type(v).__name__] + [plain(a) for a in v]
    if isinstance(v, float):
        return f"{type(v).__name__} {v:.7g}" if abs(v) > 1e-9 or v != v else "0"
    return v


def show(tag, f):
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        try:
            got = plain(f())
        except Exception as e:
            got = [type(e).__name__, str(e).strip()[:90]]
    print(tag, got, *[(w.category.__name__, str(w.message).strip().split("\n")[0][:40]) for w in seen])


r = np.random.RandomState(7)
def data(m, noise=.1):
    x = np.sort(r.rand(m)) * 10
    return x, np.sin(x) + noise * r.randn(m)


def line(s):
    a, b = s.get_knots()[[0, -1]]
    return (type(s).__name__, s.get_knots(), s(np.linspace(a - 1, b + 1, 9)), s(a + 1, 1), s.get_residual(), s.integral(a, b), s.derivatives(b))


# fits along a line, below and above the size from which the kernel does them
for i, m in enumerate((12, 99, 101, 400)):
    x, y = data(m)
    k, closed, w = 1 + i % 5, np.r_[y[:-1], y[0]], .5 + r.rand(m)
    show(f"splrep {m}", lambda: splrep(x, y, k=k, full_output=1))
    show(f"splrep s {m}", lambda: splrep(x, y, w, s=.02 * m, k=k, full_output=1))
    show(f"splrep knots {m}", lambda: splrep(x, y, t=[3., 6.], k=k, full_output=1))
    show(f"splrep per {m}", lambda: splrep(x, closed, s=.02 * m, k=k, per=1, full_output=1))
    show(f"splrep per knots {m}", lambda: splrep(x, closed, t=[3., 6.], per=1, full_output=1))
    show(f"splprep {m}", lambda: splprep([x, y], s=.02 * m, k=k, full_output=1))
    show(f"splprep per {m}", lambda: splprep([np.cos(x), y], s=.05 * m, per=1, full_output=1))
    show(f"Univariate {m}", lambda: line(UnivariateSpline(x, y, w, s=.02 * m, k=k, ext=i % 4 if i % 4 != 2 else 0)))
    show(f"Interpolated {m}", lambda: line(InterpolatedUnivariateSpline(x, y, k=k)))
    show(f"LSQ {m}", lambda: line(LSQUnivariateSpline(x, y, [3., 6.], bbox=[-1, 11], k=k)))
    # (the lam that a search finds: to about 1e-5 in both)
    show(f"smoothing {m}", lambda: make_smoothing_spline(x, np.c_[y, x * y], w)(x[::m // 6]).round(2) + 0.)
    show(f"smoothing lam {m}", lambda: make_smoothing_spline(x, y, lam=.1)(x[::m // 6]))
    show(f"interp {m}", lambda: make_interp_spline(x, np.c_[y + 2j * y, y + 1j * x], 3, bc_type="natural"))
    show(f"periodic {m}", lambda: make_interp_spline(x, closed, k + 1, bc_type="periodic")([-3., 1, 25]))
    show(f"lsq {m}", lambda: make_lsq_spline(x, y, [x[0]] * 4 + [3, 6] + [x[-1]] * 4, w=w))
    show(f"sproot {m}", lambda: sproot(splrep(x, y), 100))
    show(f"roots {m}", lambda: UnivariateSpline(x, y, s=.02 * m).roots())
show("roots of degree 5", lambda: PPoly([[1.], [0], [-5], [0], [4], [0]], [-2.5, 2.5]).roots()[[0, 1, 2, 3, 4]])
show("solve", lambda: CubicSpline(np.arange(6), [[0, 1], [2, 0], [0, 3], [1, 1], [4, 0], [0, 2]]).solve(.5, extrapolate=False))
show("roots of a long piece", lambda: PPoly([[1.], [-6], [11], [-6]], [0., 1e6]).roots(extrapolate=False).round(4))
# zeros a second apart, in microseconds since 1970: each is one, though they are only a few rounding units of the time apart
at = 1.7e15
for m in (50, 100):
    tck = splrep(at + np.arange(m), (-1.)**np.arange(m))
    show(f"sproot, times {m}", lambda: [len(sproot(tck, 200)), sproot(tck, 200)[[0, 1, -1]] - at])
    show(f"roots, times {m}", lambda: len(UnivariateSpline(at + np.arange(m), (-1.)**np.arange(m), s=0).roots()))
cubic = [[1.], [-6], [11], [-6]]
for e in (False, True):
    show(f"roots of a very long piece {e}", lambda: PPoly(cubic, [0., 1e16]).roots(extrapolate=e))
    show(f"roots, times {e}", lambda: PPoly(cubic, [at, at + 4]).roots(extrapolate=e) - at)
    show(f"roots, times, two pieces {e}", lambda: PPoly([[1., 1], [-6, 0], [11, -1], [-6, 0]], [at, at + 2, at + 4]).roots(extrapolate=e) - at)
    # a value at the left end that differs from y by a rounding unit isn't y
    for y in (1 + 2.**-52, 1 - 2.**-52, 1):
        show(f"solve, near the left end {e} {y - 1:.3g}", lambda: PPoly([[2.**-49], [0], [0], [1]], [0., 1]).solve(y, extrapolate=e))
    # outside, the polynomial of the last (the first) piece counts, also where it has no length
    for jumps in (False, True):
        show(f"last piece empty {e} {jumps}", lambda: PPoly([[1., 1], [0, 0], [0, 0], [-8, 1]], [0., 1, 1]).roots(jumps, e))
        show(f"last piece empty, 3 {e} {jumps}", lambda: PPoly([[1., 1], [0, 0], [0, 0], [1, -8]], [0., 1, 1]).roots(jumps, e))
        show(f"last piece empty, falling {e} {jumps}", lambda: PPoly([[1., 1], [0, 0], [0, 0], [-8, 1]], [0., -1, -1]).roots(jumps, e))
    show(f"first piece empty {e}", lambda: PPoly([[1., 1], [0, 0], [0, 0], [8, 1]], [0., 0, 1]).roots(False, e))
show("closed, two points", lambda: splrep([0., 1.], [3., 3.], k=1, s=1., per=True))
show("closed curve, two points", lambda: splprep([[3., 3.], [4., 4.]], u=[0., 1.], k=1, s=1., per=True))
show("solve twice zero", lambda: PPoly([[0.], [0], [0], [0]], [1., 2]).roots())

# surfaces
g, h = np.cumsum(.2 + r.rand(9)), np.cumsum(.2 + r.rand(8))
G = np.sin(g)[:, None] * np.cos(h) + .05 * r.randn(9, 8)
X, Y = r.rand(2, 150) * 4
Z = np.sin(X) * np.cos(Y) + .05 * r.randn(150)
box, at = [0, 4, 0, 4], np.linspace(0, 4, 5)
def surface(s):
    return (type(s).__name__, s.tck, s(at, at), s.ev([1, 9], [2, -9]), s(at, 1., 1, 0), s.get_residual(), s.integral(0, 3, -1, 2),
            s.partial_derivative(1, 1)(1., 1.), s.partial_derivative(1, 0).degrees)
for s in (0, .1, .3, 9):
    show(f"Rect {s}", lambda: surface(RectBivariateSpline(g, h, G, kx=2, s=s)))
for s in (.5, 2, 1e3):
    show(f"Smooth {s}", lambda: surface(SmoothBivariateSpline(X, Y, Z, ky=2, s=s)))
    show(f"bisplrep {s}", lambda: bisplrep(X, Y, Z, s=s, full_output=1))
show("LSQ surface", lambda: surface(LSQBivariateSpline(X, Y, Z, [1.5, 2.5], [2], bbox=box)))
tck = bisplrep(X, Y, Z, s=.5)
for a, b, dx in ((1, 2, 0), ([1, 2], 2, 1), (1, [1, 2], 0), ([2, 1], 1, 0), (1, 1, 3)):
    show("bisplev", lambda: bisplev(a, b, tck, dx=dx))

# arguments: kinds of input, and refusals in SciPy's words
x, y = np.arange(12.), np.array([1, 3, 2, 5, 4, 6, 5, 8, 7, 3, 1, 2.])
fixed = y.copy()
fixed.flags.writeable = False
for tag, a in (("lists", (range(12), y.astype(int).tolist())), ("float32", (x.astype("f"), y.astype("f"))), ("read-only", (x, fixed)),
               ("strided", (np.arange(24.)[::2], np.repeat(y, 2)[::2])), ("empty", ([], [])), ("one", ([1.], [2.])), ("lengths", (x, y[:5])),
               ("nan", (x, np.where(x == 3, np.nan, y))), ("descending", (x[::-1], y))):
    show(f"Univariate {tag}", lambda: line(UnivariateSpline(*a)))
    if tag != "empty":
        show(f"smoothing {tag}", lambda: make_smoothing_spline(*a))
for kw in (dict(k=6), dict(s=-1), dict(ext="no"), dict(bbox=[1]), dict(w=[1, 2]), dict(s=0, k=3, ext=2)):
    show(f"Univariate {kw}", lambda: UnivariateSpline(x, y, **kw)(99.))
show("smoothing lam < 0", lambda: make_smoothing_spline(x, y, lam=-1))
show("Rect shape", lambda: RectBivariateSpline(g, g, G))
show("Rect order", lambda: RectBivariateSpline(g[::-1], h, G))
show("few points", lambda: SmoothBivariateSpline(X[:9], Y[:9], Z[:9]))
show("task", lambda: bisplrep(X, Y, Z, task=5))
show("not closed", lambda: make_interp_spline(x, y, bc_type="periodic"))
show("spalde", lambda: spalde([0., 3.5], splrep(x, y)))
u = UnivariateSpline(x, y, s=3, ext=3)
show("derivative", lambda: (u.derivative()([-1, 2.]), u.antiderivative(2)([1, 2.]), u.derivative().derivative(2)(3.)))
def again():
    u.set_smoothing_factor(30)
    return line(u)
show("set_smoothing_factor", again)

show("warning, surface", lambda: SmoothBivariateSpline(X, Y, Z, s=.01).get_residual())
show("warning, bisplrep", lambda: bisplrep(X, Y, Z, s=.5, quiet=0)[0])
show("warning, sproot", lambda: sproot(splrep(x, np.cos(3 * x)), 3))

# (FITPACK squares the weights)
xs, ys = data(120)
show("negative weights", lambda: line(UnivariateSpline(xs, ys, -1 - r.rand(120), s=5)))

print("ours")
# a zero at the last knot is found, and one at an inner knot is found once
print(np.allclose(sproot(splrep([0, 1, 2, 3], [1, 2, -1, 0])), [(6 + 52**.5) / 8, 3], rtol=1e-14, atol=0),
      sproot(([0, 0, 0, 0, 1, 2.5, 3, 4, 4, 4, 4], [0, 1, 2, 3, 4, 5, 6], 3)).tolist())
# roots come in order
p = PPoly([[1.], [0], [-5], [0], [4], [0]], [-2.5, 2.5]).roots()
print(np.all(np.diff(p) > 0))
# where large coefficients cancel none is lost: the Taylor polynomial of sin(40 u) to degree 99 has 14 (SciPy finds 12)
c = np.r_[0., np.cumprod(40. / np.arange(1, 100))] * np.resize([0, 1, 0, -1], 100)
p = PPoly(c[::-1, None], [0., 1]).roots(extrapolate=False)
print(len(p), np.allclose(p[:12], np.arange(12) * np.pi / 40, rtol=0, atol=2e-3))
# fp is what is left, also on a lattice of integers
a, b = (X * 10).astype(int), (Y * 10).astype(int)
t, fp, ier, _ = bisplrep(a, b, Z, s=20, full_output=1)
print(ier <= 0, fp <= 20, np.isclose(fp, sum((bisplev(i, j, t) - v)**2 for i, j, v in zip(a, b, Z))))
# where there are many answers, or none, that is said, and no NaN given
for f in (lambda: UnivariateSpline(np.floor(x / 2), y, s=0), lambda: splrep(np.floor(x / 2), y, s=0), lambda: bisplrep(X, Y, Z, w=-Z**2),
          lambda: UnivariateSpline(x, y, bbox=[1, 5]), lambda: LSQBivariateSpline(X, Y, Z, [2, 1], [2], bbox=box),
          lambda: make_smoothing_spline(np.cumsum([0, 1, 1e13, 1e13, 1e9]), [2, 1, 5, 1, 5.], lam=0)):
    try:
        print(f())
    except ValueError as e:
        print("ValueError", str(e).strip().split("\n")[0][:60])
# a large lam: the straight line of least squares
print(np.allclose(make_smoothing_spline(x, y, lam=1e14)(x), np.polyval(np.polyfit(x, y, 1), x), rtol=1e-9))
# gaps from 1 to 1e9: the values at the sites, by 400 digits
at = np.cumsum([0, 1, 1, 1e6, 1e8, 1e3, 1e9, 10])
print(np.allclose(make_smoothing_spline(at, [0, 2, 2, 1, 3, 2, 4, 0.], lam=1e8)(at), [
    1.3267353876495376, 1.3333326701022465, 1.339929940398714, 1.000002002105191, 2.9999097127895764, 2.0000902871934274,
    3.9841071512217763, 0.015892848539530966], rtol=0, atol=1e-7))
