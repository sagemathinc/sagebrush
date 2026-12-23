# interp1d, PPoly and the cubic splines: SciPy's algorithms followed line for
# line, so every value printed (to the last bit: tolist()) must be SciPy's.
import sys
import numpy as np
from scipy.interpolate import interp1d, CubicSpline, PchipInterpolator, PPoly, CubicHermiteSpline, pchip_interpolate
sys.tracebacklimit = 0
x = np.array([0.0, 1.0, 2.5, 4.0, 4.5, 7.0])
y = np.array([1.0, -2.0, 0.5, 3.0, 2.0, -1.0])
xs = np.linspace(-1, 8, 19)
def show(name, f):
    try:
        v = f()
        print(name, repr(v.tolist()) if hasattr(v, "tolist") else repr(v))
    except Exception as e:
        print(name, "!!", type(e).__name__, e)
show("lin", lambda: interp1d(x, y)(np.array([0.5, 2.0, 4.25])))
show("lin-extrap", lambda: interp1d(x, y, fill_value="extrapolate")(xs))
show("lin-fill", lambda: interp1d(x, y, bounds_error=False, fill_value=(9.0, -9.0))(xs))
show("lin-err", lambda: interp1d(x, y)(8.0))
show("lin-2d", lambda: interp1d(x, np.vstack([y, 2 * y]))(np.array([0.5, 3.0])))
show("nearest", lambda: interp1d(x, y, kind="nearest", fill_value="extrapolate")(xs))
show("nearest-up", lambda: interp1d(x, y, kind="nearest-up", bounds_error=False)(xs))
show("previous", lambda: interp1d(x, y, kind="previous", fill_value="extrapolate")(xs))
show("next", lambda: interp1d(x, y, kind="next", fill_value="extrapolate")(xs))
# Small batches use a separate bisection. Check both NaN keys and NaN boundaries.
for kind in ("nearest", "nearest-up", "previous", "next"):
    for knots in ([1., 2., 3.], [1., 2., np.nan], [1., np.nan, 3.]):
        show(kind + " NaN", lambda: interp1d(knots, [1., 2., 3.], kind=kind, assume_sorted=True)([1., np.nan, 2.]))
show("unsorted", lambda: interp1d([2.0, 0.0, 1.0], [4.0, 0.0, 1.0])(1.5))
show("scalar", lambda: interp1d(x, y)(1.5))
for bc in ("not-a-knot", "natural", "clamped", ((1, 2.0), (2, -1.0))):
    show("cs-" + str(bc), lambda: CubicSpline(x, y, bc_type=bc)(xs))
show("cs-c", lambda: CubicSpline(x, y).c)
show("cs-deriv", lambda: CubicSpline(x, y)(xs, 1))
show("cs-deriv2", lambda: CubicSpline(x, y)(xs, 2))
show("cs-derivative", lambda: CubicSpline(x, y).derivative()(xs))
show("cs-anti", lambda: CubicSpline(x, y).antiderivative()(xs))
show("cs-integrate", lambda: CubicSpline(x, y).integrate(0.3, 6.1))
show("cs-integrate-rev", lambda: CubicSpline(x, y).integrate(6.1, -0.5))
yp = y.copy(); yp[-1] = yp[0]
show("cs-periodic", lambda: CubicSpline(x, yp, bc_type="periodic")(xs))
show("cs-periodic-int", lambda: CubicSpline(x, yp, bc_type="periodic").integrate(-3, 20))
show("cs-3pts", lambda: CubicSpline([0, 1, 3], [1, 5, 2])(xs))
show("cs-2pts", lambda: CubicSpline([0, 1], [1, 5])(xs))
show("cs-2d", lambda: CubicSpline(x, np.vstack([y, y ** 2]).T)(np.array([0.5, 3.3])))
show("cs-axis1", lambda: CubicSpline(x, np.vstack([y, y ** 2]), axis=1)(np.array([0.5, 3.3])))
show("cs-noext", lambda: CubicSpline(x, y, extrapolate=False)(xs))
show("cs-gap", lambda: CubicSpline([0, 1, 2, 3], [0, 1, 8, 27])(1.5))
show("pchip", lambda: PchipInterpolator(x, y)(xs))
show("pchip-fn", lambda: pchip_interpolate(x, y, xs, der=1))
show("hermite", lambda: CubicHermiteSpline(x, y, np.cos(x))(xs))
show("ppoly", lambda: PPoly(np.array([[1.0, 2.0], [0.0, -1.0], [3.0, 3.0]]), [0, 1, 2])(np.array([0.5, 1.5, 2.5])))
show("bad-x", lambda: CubicSpline([0, 0, 1], [1, 2, 3]))
show("bad-per", lambda: CubicSpline(x, y, bc_type="periodic"))

# random data: every boundary condition, derivatives and integrals, both sides
rng = np.random.default_rng(3)
for trial in range(12):
    m = int(rng.integers(4, 30))
    xx = np.sort(rng.uniform(-5, 5, m)); yy = rng.normal(size=m)
    q = np.linspace(xx[0] - 1, xx[-1] + 1, 41)
    bc = ("not-a-knot", "natural", "clamped", ((1, 0.5), (2, -0.25)))[trial % 4]
    s = CubicSpline(xx, yy, bc_type=bc)
    show("rand-cs-%d" % trial, lambda: [s(q).tolist(), s(q, 1).tolist(), s.integrate(xx[0] - 0.5, xx[-1] - 0.1).tolist()])
    show("rand-pchip-%d" % trial, lambda: PchipInterpolator(xx, yy)(q))
    show("rand-lin-%d" % trial, lambda: interp1d(xx, yy, fill_value="extrapolate")(q))

# complex y: the real and imaginary parts splined alike, every bc_type (NUMERIC review of dca2fae3)
def _r(a):
    a = np.asarray(a)
    return (np.round(a.real, 9) + 1j * np.round(a.imag, 9)).tolist()
_x = np.linspace(0, 2, 6)
for _y in (np.exp(1j * _x), 1j * _x**2, (1 + 2j) * np.sin(_x)):
    for _bc in ("not-a-knot", "natural", "clamped", ((1, 0.5j), (2, 1 - 1j))):
        _cs = CubicSpline(_x, _y, bc_type=_bc)
        print("complex", _bc, _r(_cs(np.array([.3, 1.1, 2.4]))), _r(_cs(1.3, 1)), _r(_cs.integrate(0, 2)))
_x3 = np.array([0., 1., 3.])
print("complex n3", _r(CubicSpline(_x3, 1j * _x3**2)(np.array([.5, 2.5]))))
print("complex periodic", _r(CubicSpline(_x, np.exp(1j * np.pi * _x), bc_type="periodic")(np.array([.3, 1.7]))))
# a huge derivative order: answered at once, as SciPy's (SEC review of dca2fae3)
import warnings
_p = PPoly(np.array([[1.0], [2.0]]), np.array([0.0, 1.0]))
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    print("derivative 10**9", _p.derivative(10**9).c.tolist(), "derivative 5", _p.derivative(5).c.tolist())
try:
    _p(0.5, nu=-10**9)
except ValueError as e:
    print("nu -10**9", e)
# copy=False keeps the caller's arrays: a later change to y shows in the values (Codex review of ea62ff5a)
_yc = np.array([0., 1.])
_fc = interp1d(np.array([0., 1.]), _yc, copy=False, assume_sorted=True)
_yc[0] = 10.
print("copy=False", _fc(0.5).tolist(), interp1d([0., 1.], [0., 1.], copy=False)(0.25).tolist())
_yt = np.array([0., 1.])
_ft = interp1d([0., 1.], _yt)
_yt[0] = 10.
print("copy=True", _ft(0.5).tolist())
# a complex integral beyond the breakpoints without extrapolation: NaN in both parts, complex dtype
_pc = PPoly(np.array([[1 + 2j]]), np.array([0., 1.]), extrapolate=False)
_ic = _pc.integrate(0, 2)
print("complex integral out of range", _ic.dtype, repr(complex(_ic)), _pc.integrate(0, 1).tolist())
print("real integral out of range", repr(float(PPoly(np.array([[1.]]), np.array([0., 1.]), extrapolate=False).integrate(0, 2))))
# a filled point still runs np.interp's search, its index the next point's guess: a NaN knot then gives NumPy's knot
# on the short path (at most 16 points) as on the general one (Codex review of #9994, item 4)
_fn = interp1d([0., 1., 2., np.nan, 4.], [0., 1., 2., 3., 4.], assume_sorted=True, bounds_error=False, fill_value=-99.)
for _q in ([0., 6., 2.], [0., 6., 2.] + [2.] * 14, [0., -6., 2.], [0., -6., 2.] + [2.] * 14, [6., 2.], [-6., 0.5, 6., 3.5],
           [6., 0.5], [6., 2.5, -1., 2.]):
    show("nan knot fills %r" % (_q[:4],) + (" +%d" % (len(_q) - 4) if len(_q) > 4 else ""), lambda: _fn(np.array(_q)))
    show("nan knot fills list %d" % len(_q), lambda: _fn(_q))
# x taken as sorted when it is not, or with NaNs inside: np.searchsorted's index, for a few points and for many
for _x, _q in (([1., 3., 5., 3., 1., 0., 3., 1., 3.], [3.3, 1.5, 6.5]), ([2., 2., np.nan, 4., 4., 5., 6.5, 1., np.nan], [0., 5.2, 1.]),
               ([2., 1., 4., 6.5, 2., np.nan, 4., 3., 5.], [3.3, 5.2, 0.])):
    for kind in ("linear", "nearest", "nearest-up", "previous", "next"):
        _f = interp1d(_x, np.arange(18.).reshape(9, 2) ** 2, kind=kind, axis=0, assume_sorted=True, fill_value="extrapolate")
        for _m in (1, 12):
            with np.errstate(all="ignore"):
                show("taken as sorted %s x%d" % (kind, _m), lambda: _f(_q * _m)[:3])
