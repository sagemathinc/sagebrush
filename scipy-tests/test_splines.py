# SciPy 1.18.1, X86_V3. Compare full precision including the coefficients,
# inactive FITPACK padding, knot placement and extrapolation.
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy import interpolate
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


class Index:
    def __init__(self, n):
        self.n = n

    def __index__(self):
        return self.n


def plain(v):
    if isinstance(v, np.ndarray):
        return v.dtype, v.shape, [plain(u) for u in v] if v.dtype == object else v.tolist()
    if isinstance(v, interpolate.BSpline):
        return plain(v.t), plain(v.c), v.k, v.axis, v.extrapolate
    if hasattr(v, 'c'):
        return plain(v.x), plain(v.c), v.axis, v.extrapolate
    return v


def attempt(name, call):
    try:
        print(name, plain(call()))
    except Exception as exc:
        print(name, type(exc).__name__, exc)


mis, lsq = interpolate.make_interp_spline, interpolate.make_lsq_spline
nan = float('nan')
x = np.array([0., 1, 2.5, 3, 4.5, 6, 7])
y = np.array([1., -1, 2, .5, 3, 0, 1])
Y = np.stack([y, -y], axis=1)
ends = np.array([0., 0, 0, 0, 3, 7, 7, 7, 7])
# bc_type: orders are integers, a value for a matrix y is a row.
for left in ([(1.0, 0.)], [(1.5, 0)], [(True, 0)], [(Index(1), 0)], [(1, [1., 2.])], [(1, .5)], [(1, [1., 2., 3])],
             [(4, 0.)], [(0, 0.)], [(1,)], [1], 5):
    for rhs in (y, Y):
        attempt('bc_type', lambda: mis(x, rhs, 3, bc_type=(left, [(2, 0.)])))
attempt('one x', lambda: mis([1.], [1.], 1))
attempt('no x', lambda: mis([], [], 1))
attempt('no x', lambda: mis([], [], 0))
# (No NaN in x with check_finite=False: SciPy 1.18.1 then writes outside its matrix and may end with SIGABRT or SIGSEGV
# anywhere after. Sagebrush's answer is pinned in test/scipy-interpolate.test.ts.)
attempt('nan y', lambda: mis(x, [1, nan, 2, 0, 3, 0, 1], check_finite=False))
attempt('short knots', lambda: lsq(x, y, ends[:-1]))
attempt('no columns', lambda: lsq(x, np.zeros((7, 0)), ends))
# A complex right side is two real ones.
for seed in range(6):
    rng = np.random.default_rng(seed)
    z = np.sort(rng.uniform(0, 7, 20))
    attempt('complex', lambda: lsq(z, rng.standard_normal(20) + 1j*rng.standard_normal(20), ends))
# The caller's arrays are shared where SciPy shares them.
for k in (0, 1):
    kept = y.copy()
    mis(x, kept, k).c[0] = 9
    print(kept.tolist())
knots = np.array([0, 0, 0, 0, 1, 2.5, 3, 4, 4, 4, 4])
coefficients = np.array([1., -2, 3, .5, -1, 2, 1.5])
for bad in (4, 2):
    double = knots.copy()
    double[bad:bad+4] = double[bad+1]
    attempt('splder', lambda: interpolate.splder((double, np.arange(11.), 3)))
attempt('splder', lambda: interpolate.splder((knots, coefficients, 2)))
attempt('splder', lambda: interpolate.splder((knots, [1.]*11, 3)))
attempt('splder', lambda: interpolate.splder((knots, np.r_[np.inf, np.inf, np.zeros(9)], 3)))
attempt('splder', lambda: interpolate.splder((knots, np.r_[nan, np.zeros(10)], 3)))
fast = interpolate.BSpline.construct_fast
attempt('k', lambda: fast(knots, coefficients, Index(3))([1.]))
attempt('k', lambda: fast(knots, coefficients, None)([1.]))
# Bernstein: libm's pow for each point, Cython's complex power and quotient.
q = interpolate.BPoly(np.arange(12.).reshape(6, 2) % 5, [0, 1, 3.])
for nu in (1.0, 2.7, True, 6, -1, None, '1', Index(1)):
    attempt('nu', lambda: q([.5, 2, 5], nu))
for seed in range(16):
    rng = np.random.default_rng(seed)
    b = np.sort(rng.uniform(-3, 3, 9))
    v = rng.standard_normal((4 + seed % 5, 8))
    if seed >= 8:
        v = v + 1j*rng.standard_normal(v.shape)
    q = interpolate.BPoly(v, b)
    for nu in range(4):
        attempt(f'bernstein {seed} {nu}', lambda: q(np.linspace(-3.5, 3.5, 300 if seed < 8 else 12), nu))
attempt('akima', lambda: interpolate.Akima1DInterpolator.from_bernstein_basis(q))

def seen(label, f):
    try:
        v = f()
        print(label, v.tolist() if isinstance(v, np.ndarray) else v)
    except Exception as e:
        print(label, type(e).__name__, str(e).strip())


# Breakpoints that go down: evaluation, derivatives, integrals, both forms
for x in ([3., 1.5, 0.], [1., 0.]):
    n = len(x) - 1
    for degree in (0, 1, 2):
        c = np.array([[1.5, -2., .25], [3., 4., -1.], [.5, 1., 2.]])[:degree+1, :n]
        for kind in (PPoly, BPoly):
            for extrapolate in (True, False, 'periodic'):
                p = kind(c, x, extrapolate)
                at = [-1., 0., .5, 1.5, 2., 3., 4.]
                print(kind.__name__, x, degree, extrapolate)
                seen(" values", lambda: p(at))
                seen(" slopes", lambda: p(at, 1))
                seen(" derivative", lambda: p.derivative()(at))
                seen(" antiderivative", lambda: p.antiderivative().c)
                for a, b in ((0, 3), (3, 0), (1.5, 1.5), (1.5, 3), (0, 1.5), (-1, 5)):
                    seen(" integral %s %s" % (a, b), lambda: p.integrate(a, b))
seen("bernstein down", lambda: BPoly([[1], [3]], [1, 0])(.5))

# One part of a complex coefficient that isn't finite
s = BSpline([0, 0, 1, 1], [complex(1, np.nan), 1], 1)
seen("complex", lambda: [s(.5).real, s(.5).imag])
seen("complex inf", lambda: [str(v) for v in BSpline([0, 0, 1, 1], [complex(np.inf, 2), 1], 1)([.25, .5, 1.])])

# Coefficients and breakpoints that the compiled loops don't take
p = PPoly.from_spline(([0., 0., 2., 2.], [1, 2], 1))
seen("int coefficients", lambda: p(.5))
seen("int integral", lambda: p.integrate(0, 1))
seen("int roots", lambda: p.roots())
seen("float32", lambda: PPoly.construct_fast(np.ones((2, 1), 'f4'), np.array([0., 1.]))(.5))
seen("int breakpoints", lambda: PPoly.construct_fast(np.ones((2, 1)), np.array([0, 1]))(.5))

# Powers beyond the floats, at points that have no value and at points that have one
seen("far point", lambda: BPoly([[1]]*5, [0, 1], extrapolate=False)([.5, 1e100]))
seen("far point, extrapolated", lambda: BPoly([[1]]*5, [0, 1])([.5, 1e100]))
seen("wide", lambda: BPoly([[0], [0], [1]], [0, 1e200])(5e199, nu=2))
seen("wide 1", lambda: BPoly([[0], [0], [1]], [0, 1e200])([5e199, 1e200], nu=1))

# The order of a derivative is a C int
for nu in (2**31 - 1, 2**31, 2**32, 2**70, -2**40, 1.7, '1', None):
    for name, p in (('BSpline', BSpline([0, 0, 1, 1], [0, 1], 1)), ('BPoly', BPoly([[1], [2]], [0, 1])),
                    ('PPoly', PPoly([[1], [2]], [0, 1]))):
        if name != 'BPoly' or nu != 2**31 - 1:
            seen("nu %s %r" % (name, nu), lambda: p(.5, nu))

# Weights and samples that a least-squares spline can't use
x = np.arange(6.)
for w in (np.ones((6, 1)), np.ones(5), np.float64(1.)):
    seen("weights", lambda: make_lsq_spline(x, x, [0.]*4 + [5.]*4, w=w).c.round(6))
seen("few samples", lambda: make_lsq_spline(x[:3], x[:3], [0.]*4 + [5.]*4))
seen("few samples, inner knots", lambda: make_lsq_spline(x, x, [0.]*4 + [1., 2., 3.] + [5.]*4))
seen("index only", lambda: PPoly([[1], [2]], [0, 1])(.5, Index(1)))
