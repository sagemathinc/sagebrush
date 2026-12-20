# SciPy 1.18.1, X86_V3. Compare full precision including the coefficients,
# inactive FITPACK padding, knot placement and extrapolation.
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy.interpolate import (BSpline, PPoly, BPoly, make_interp_spline, make_lsq_spline,
                               CubicSpline, Akima1DInterpolator, PchipInterpolator)


def show(*values):
    print(*(v.tolist() if hasattr(v, 'tolist') else v for v in values))


def trial(i, x, y):
    k = (0, 1, 2, 3, 4, 5)[i % 6]
    q = np.array([x[0]-.17, x[0], x[2]+.1, x[-1], x[-1]+.83])
    ext = (False, True, 'periodic')[i % 3]
    b = make_interp_spline(x, y, k=k)
    show('interp', i, b.k, b.t, b.c, b(q), b(q, nu=k))
    b = BSpline(b.t, b.c, k, extrapolate=ext)
    show('bs', b(q), b(q, extrapolate=True), b(q[2]), b(q, nu=k+2))
    d, a = b.derivative(min(1, k)), b.antiderivative(1+i%2)
    show('diff', d.t, d.c, d(q), a.t, a.c, a(q))
    show("int shape", b.integrate(q[2], q[-1], extrapolate=False).shape)
    show('int', b.integrate(q[2], q[-1]), b.integrate(q[-2], q[0], extrapolate=False))
    h = BSpline.basis_element(x[1:k+3], extrapolate=ext)
    show('basis', h.t, h.c, h(q))
    bc = ('natural', 'clamped', ([(1, .25)], [(2, -.5)]), None)[i % 4]
    s = make_interp_spline(x, y, bc_type=bc)
    show('bc', s.t, s.c, s(q), s.derivative()(q))
    yy = np.stack((y, y[::-1]))
    v = make_interp_spline(x, yy, axis=1)
    show('axis', v.c, v(q), v.integrate(x[2], x[4]))
    w = np.linspace(.5, 1.5, len(x))
    knots = np.concatenate((np.full(k+1, x[0]), x[3:6:2], np.full(k+1, x[-1])))
    ls = make_lsq_spline(x, yy, knots, k=k, w=w, axis=1)
    show('lsq', ls.c, ls(q))
    for method in ('akima', 'makima'):
        ak = Akima1DInterpolator(x, yy, axis=1, method=method)
        show(method, ak.c, ak(q), ak(q, nu=1, extrapolate=True))
    pc = PchipInterpolator(x, y)
    cs = CubicSpline(x, y, bc_type=('natural', 'clamped', 'not-a-knot')[i % 3])
    for p in [cs, pc]:
        d = p.derivative()
        show('pp', p(q), d.roots(), d.solve(.3, extrapolate=False),
             d.integrate(q[1], q[3]), d.antiderivative().c)
    pp = PPoly.from_spline(s)
    show('from', pp.x, pp.c, pp(q), pp.integrate(q[2], q[3]))
    bp = BPoly.from_power_basis(cs)
    show('bern', bp.c, bp(q), bp(q, 1), bp.derivative().c, bp.antiderivative().c,
         bp.integrate(q[2], q[-2]))
    bp = BPoly.from_derivatives(x[:3], [[y[0], .5], [y[1], -.1], [y[2]]])
    show('hermite', bp.c, bp(q[:3]))
    try:
        BSpline.design_matrix(q, knots, k)
    except ValueError as e:
        print(type(e).__name__, str(e))


rng = np.random.default_rng(2418)
for i in range(12):
    try:
        trial(i, np.cumsum(rng.uniform(.2, 1.3, 10)), rng.normal(size=10))
    except Exception as e:
        print(type(e).__name__, str(e))

for f in [
    lambda: PPoly([[0., 1., -1.], [0., -1., 2.]], [0, 1, 2, 3]).roots(),
    lambda: PPoly([[1., -1.]], [0, 1, 2]).roots(discontinuity=False),
    lambda: PPoly([[1., -1.]], [0, 1, 2]).roots(),
    lambda: Akima1DInterpolator([1, 3], [2, 8])([0., 1., 2.]),
    lambda: Akima1DInterpolator([0, 1, 2, 3], [1, 3, 5, 7]).c,
    lambda: BSpline([0, 0, 1, 1], [1+2j, 3+5j], 1)([.1, .7]),
    lambda: BSpline([0, 0, 1, 1], [1, 3], 1)([]),
    lambda: PPoly([[-1., 1.], [0., -1.]], [2., 1., 0.]).roots(),
    lambda: PPoly([[[1., -1.]], [[0., 1.]]], [0, 2]).roots(),
    lambda: BPoly([[1., 2.], [2., 3.]], [0., 1., 3.]).integrate(-1., 9., 'periodic'),
    lambda: Akima1DInterpolator([1, 3], [2, 8], method='bad'),
    lambda: BSpline.basis_element([1]),
    lambda: BPoly.from_power_basis(123),
    lambda: make_interp_spline([0, 1, 2], [1, 2, 3], bc_type=([(1, np.inf)], [(2, 0.)])),
    lambda: BSpline([0, 0, 1, 1, 2, 2], [0, 1, 2, 3], 1).derivative(),
    lambda: make_interp_spline([0, 1, 1], [2, 3, 4]),
    lambda: make_interp_spline([0, 1, 2], [2, 3, 4]),
]:
    try:
        show(f())
    except Exception as e:
        print(type(e).__name__, str(e))
