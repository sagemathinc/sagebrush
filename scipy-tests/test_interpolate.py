# interp1d, PPoly and the cubic splines: SciPy's algorithms followed line for
# line, so every value printed (to the last bit: tolist()) must be SciPy's.
import numpy as np
from scipy.interpolate import interp1d, CubicSpline, PchipInterpolator, PPoly, CubicHermiteSpline, pchip_interpolate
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
# #3814: fills of None and numeric strings (cast to the data's dtype, as SciPy's assignment does), a float
# derivative order (truncated), PPoly.extend, a NaN point with each kind (NaN after every knot, as np.searchsorted
# orders it) and complex points (their real and imaginary parts ordered, as NumPy compares them)
_q = [-1, .5, 2]
for _fv in (None, "5", ("1", None), (None, 7.0)):
    for _k in ("linear", "nearest", "previous", "next"):
        show("fill %r %s" % (_fv, _k), lambda: interp1d([0, 1], [2., 4.], kind=_k, bounds_error=False, fill_value=_fv)(_q))
        show("fill-arr %r %s" % (_fv, _k), lambda: interp1d([0, 1], [2., 4.], kind=_k, bounds_error=False,
                                                            fill_value=_fv)(np.array(_q + [np.nan])))
show("fill complex", lambda: interp1d([0, 1], [2., 4j], bounds_error=False, fill_value="5")(_q))
show("fill 2-d", lambda: interp1d([0, 1], [[2., 4.], [1., 3.]], bounds_error=False, fill_value=None)(_q))
show("fill float32", lambda: interp1d([0, 1], np.array([2., 4.], dtype=np.float32), bounds_error=False,
                                     fill_value="5")(_q).dtype.name)
_p = PPoly(np.array([[1., 2.], [3., 4.]]), np.array([0., 1., 2.]))
for _nu in (1.0, 1.5, -0.5, 2.7, np.float32(1.0), True, -1.0, float("nan"), float("inf"), "1", 1 + 0j):
    show("nu %r" % (_nu,), lambda: _p(np.array([0.5, 1.5]), nu=_nu))
def _ext(c0, c, x):
    pp = PPoly(np.array(c0), np.array([0., 1., 2.]))
    pp.extend(np.array(c), np.array(x))
    return [pp.c.tolist(), pp.x.tolist(), pp(np.linspace(-2, 6, 9)).tolist()]
_c0 = [[1., 2.], [3., 4.]]
show("extend append", lambda: _ext(_c0, [[5., 1.], [6., 2.]], [3., 4.]))
show("extend prepend", lambda: _ext(_c0, [[5.], [6.]], [-1.]))
show("extend higher order", lambda: _ext(_c0, [[7.], [5.], [6.]], [3.]))
show("extend lower order", lambda: _ext(_c0, [[6.]], [3.]))
show("extend complex", lambda: _ext(_c0, [[5j], [6.]], [3.]))
show("extend empty", lambda: _ext(_c0, np.zeros((2, 0)), np.zeros(0)))
show("extend inside", lambda: _ext(_c0, [[5.], [6.]], [1.5]))
show("extend unsorted", lambda: _ext(_c0, [[5., 1.], [6., 2.]], [4., 3.]))
show("extend shapes", lambda: _ext(_c0, [[5.], [6.]], [3., 4.]))
_s = CubicSpline([0., 1., 2., 4.], [1., 3., 2., 0.])
_s.extend(np.array([[0.], [1.], [2.], [3.]]), np.array([5.]))
show("extend spline", lambda: _s(np.array([3.5, 4.5, 4.9])))
for _k in ("nearest", "nearest-up", "previous", "next", "linear"):
    show("nan point " + _k, lambda: interp1d([0, 1], [2., 4.], kind=_k)(np.nan))
    show("nan points " + _k, lambda: interp1d([0, 1, 2], [2., 4., 8.], kind=_k)(np.array([np.nan, 0.2, 1.7] * 7)))
    for _y in ([2., 4.], [2., 4j]):
        for _qc in (0.5 + 0j, np.array([0.5 + 0j, 0.2 + 1j, 1 + 0j, 0.7 - 1j, -1 + 0j, 2 + 0j])):
            show("complex point %s %r %r" % (_k, _y, _qc),
                 lambda: interp1d([0, 1], _y, kind=_k, bounds_error=False)(_qc))
        show("complex point bounds %s %r" % (_k, _y), lambda: interp1d([0, 1], _y, kind=_k)(np.array([2 + 0j])))
# (PR #8178 review) fills cast at each call to the result's dtype (a float64 linear result, a float32 nearest one,
# with the cast's overflow), a fill array changed in place, bytes; a NaN among the nearest-up bounds on the short
# path; derivative orders as a C int takes them; extend with string or object coefficients and with a complex x
_f32 = np.array([2., 4.], dtype=np.float32)
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    for _k in ("linear", "nearest"):
        show("fill 1e39 float32 " + _k, lambda: interp1d([0., 1.], _f32, kind=_k, bounds_error=False, fill_value="1e39")([-1., .5, 2.]))
        show("fill dtype float32 " + _k, lambda: interp1d([0., 1.], _f32, kind=_k, bounds_error=False, fill_value="5")([-1.]).dtype.name)
def _over():
    with np.errstate(over="raise"):
        return interp1d([0., 1.], _f32, kind="nearest", bounds_error=False, fill_value="1e39")([-1., .5, 2.])
show("fill 1e39 float32 over=raise", _over)
def _mut():
    fill = np.array("5")
    f = interp1d([0., 1.], [2., 4.], bounds_error=False, fill_value=fill)
    fill[...] = "7"
    return f(-1.)
show("fill changed in place", _mut)
show("fill bytes", lambda: interp1d([0., 1.], [2., 4.], bounds_error=False, fill_value=b"5")(-1.))
_nu = interp1d([-np.inf, np.inf, np.inf], [2., 4., 6.], kind="nearest-up")
show("nearest-up nan bound", lambda: [_nu(0.), _nu(np.zeros(17))])
class _Index:
    def __index__(self):
        return 1
class _Int:
    def __int__(self):
        return 1
for _n in (bytearray(b"1"), memoryview(b"1"), _Index(), _Int(), np.array([1.5]), np.array("1"), np.array("1.5"),
           2. ** 31, 2 ** 31, 2 ** 63, 2. ** 63, np.int64(2 ** 40), np.array(1 + 0j)):
    show("nu %s" % type(_n).__name__, lambda: _p(np.array([0.5, 1.5]), nu=_n))
def _ext2(c, x, then):
    pp = PPoly(np.array([[1., 2.], [3., 4.]]), np.array([0., 1., 2.]))
    pp.extend(c, x)
    return then(pp)
show("extend strings", lambda: _ext2([["7."], ["6."]], [3.], lambda pp: [pp(2.5), pp.c.dtype.name]))
show("extend objects", lambda: _ext2(np.array([[7.], [6.]], dtype=object), [3.], lambda pp: [pp(2.5), pp.c.dtype.name]))
show("extend complex x dtype", lambda: _ext2([[7.], [6.]], [3. + 1j], lambda pp: pp.x.dtype.name))
show("extend complex x call", lambda: _ext2([[7.], [6.]], [3. + 1j], lambda pp: pp(3.5)))
show("extend complex x integrate", lambda: _ext2([[7.], [6.]], [3. + 1j], lambda pp: pp.integrate(0, 1)))
show("extend complex x antiderivative", lambda: _ext2([[7.], [6.]], [3. + 1j], lambda pp: pp.antiderivative().c))
show("extend complex x derivative", lambda: _ext2([[7.], [6.]], [3. + 1j], lambda pp: pp.derivative().c))
