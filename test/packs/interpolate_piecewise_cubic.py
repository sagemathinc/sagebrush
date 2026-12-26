# scipy.interpolate where the kernels of engine/algo-interpolate-piecewise-cubic do the work, against SciPy 1.18.1, whose
# output is interpolate_piecewise_cubic.expected, but for the lines marked "exact": there SciPy loses digits or roots, and
# the numbers come from rational arithmetic.
import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator, PPoly, interp1d

try:
    import _algos
    real = _algos.call
    def call(area, kernel, *rest):
        got = real(area, kernel, *rest)
        assert type(got) is not int, (kernel, got)
        asked.append(kernel)
        return got
    _algos.call = call
except ImportError:  # (SciPy itself)
    real = None
asked = []


def show(tag, *values, kernel=None):
    print(tag, *(np.array2string(np.asarray(v), formatter={"all": lambda u: f"{u:.9g}"}, threshold=99) for v in values))
    # (a kernel that is refused or not asked leaves its work to a loop: the same numbers, much later)
    assert real is None or kernel is None or kernel in asked, (tag, asked)
    asked.clear()


rng = np.random.default_rng(1)
x = np.cumsum(rng.uniform(0.5, 1.5, 3001))
y = np.sin(x / 7) + 2
q = np.array([x[0] - 1, x[0], 3.3, 1500.25, x[-1], x[-1] + 1, np.nan])
s = CubicSpline(x, y)
show("spline", s(q), s(q, 1), s(q, 2), kernel="pwcubic")
show("attributes", s.c.shape, s.axis, s.extrapolate)
s = CubicSpline(x, np.stack([y, 1j * y ** 2, 1 - 2j * y]), axis=1)
show("complex columns", s(q[:-1]).real, s(q[:-1]).imag, kernel="pwcubic")
show("integral", s.integrate(3.3, 2900.7).real, s.integrate(2900.7, -5).imag, kernel="pwcubic-integral")
show("periodic", CubicSpline(x, y).integrate(-100, 9000, extrapolate="periodic"), kernel="pwcubic-integral")
show("outside", CubicSpline(x, y).integrate(-100, 90, extrapolate=False))
show("antiderivative", s.antiderivative()(q).imag, s.antiderivative(3)(q[:-1]).real, kernel="pwcubic-sums")

# many points: each call's memory is what it said it needs
x = np.arange(200000.0)
s = CubicSpline(x, np.cos(x))
show("many", s(1e5 + 0.5), kernel="pwcubic")
show("many, integral", s.integrate(0.5, 199998.5), kernel="pwcubic-integral")
show("many, antiderivative", s.antiderivative()(199999.0), kernel="pwcubic-sums")
show("many, roots", s.roots(extrapolate=False)[[0, -1]], kernel="scipy-splines-roots")

# decreasing breaks
p = PPoly(rng.normal(size=(3, 400)), -np.arange(401.0))
show("decreasing", p.integrate(-3.5, -390.25), p.antiderivative(2)([-0.5, -399.5]), kernel="pwcubic-integral")

# the cubic kind of interp1d
x, y = np.arange(7.0), np.array([0.0, 1, 0, 3, 1, 1, 2])
for kind in ("cubic", 3):
    show("interp1d", interp1d(x, y, kind=kind)([0, 0.5, 5.9]), interp1d(x[::-1], y, kind=kind, fill_value="extrapolate")([-1, 8]),
         interp1d(x, [y, y + 1], kind=kind, bounds_error=False, fill_value=(7, 8))([-1, 2.5, 9]))
y[2] = np.nan
show("interp1d, NaN", interp1d(x, y, kind="cubic")([1, 5]), interp1d([0, 0, np.nan, 3], x[:4], kind="cubic")([1, 2]))
for bad in (lambda: interp1d(x, x, kind="cubic")(9), lambda: interp1d(x[:3], x[:3], kind="cubic"),
            lambda: interp1d([0, 1, 1, 2], x[:4], kind="cubic"), lambda: interp1d([np.nan] * 4, x[:4], kind="cubic")):
    try:
        bad()
    except ValueError as e:
        print(e)

# the roots of cubics
s = CubicSpline([0, 1, 2, 3, 4], [0, 1, 0, 1, 0])
show("roots", s.roots(), s.solve(0.5), s.solve(-1), s.solve(-1, extrapolate=False), kernel="scipy-splines-roots")
c = [[0, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, -3, 3]]
show("flat, jump", PPoly(c, np.arange(5.0)).roots(), PPoly(c, np.arange(5.0)).roots(discontinuity=False), kernel="scipy-splines-roots")
r = PPoly(np.array([[1.0, 0], [-6, 1], [11, 0], [-6, -4]])[:, None], [0, 4]).roots()
show("columns", r[0], r[1])
p = PPoly([[1.0, -2], [0, 1], [-1, 0.5], [0.1, -0.4]], [0, -1.5, -3])
show("roots, decreasing", np.sort(p.roots()), p.roots(extrapolate=False), kernel="scipy-splines-roots")
for bad in (lambda: PPoly([[np.nan], [0], [0], [1]], [0, 1]).roots(), lambda: s.solve(np.nan)):
    try:
        bad()
    except RuntimeError as e:
        print(type(e).__name__)
if real is None:
    raise SystemExit("exact lines: by hand")
# exact: a double root once, at a break too; two columns with the same root
show("double root", PPoly([[1.0], [-5], [8], [-4]], [0, 4]).roots())
show("same root", *PPoly(np.array([[[1.0, 1]], [[0, 0]], [[0, 0]], [[-0.125, -0.125]]]), [0, 1]).roots())
show("flat on both sides", PchipInterpolator(range(5), [0, 0, 1, 0, 0]).roots())
# exact: 4 points and a long first step; beyond a short last step
show("long step", CubicSpline([0, 1e5, 100001, 100002.5], [0.3, -1.2, 0.8, 0.1])([7e4, 100000.7, 100002]), kernel="pwcubic")
show("short step", CubicSpline([0, 1, 2, 3, 4, 5, 6, 6 + 1e-8], [0.3, -1.2, 0.8, 0.1, 1.4, -0.6, 0.5, 0.9])(12), kernel="pwcubic")
