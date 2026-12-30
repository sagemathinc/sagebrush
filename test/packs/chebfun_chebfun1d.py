# Adaptive Chebyshev series (engine/algo-chebfun-chebfun1d).  The numbers in chebfun_chebfun1d.expected are not this program's: they
# were computed with mpmath (40 digits), exact fractions or by hand, and rounded to the digits printed here.
import numpy as np
from _packs.chebfun_chebfun1d import ChebyshevSeries, NotResolved, cheb2leg, cheb2poly, chebfun, leg2cheb, poly2cheb


def show(tag, *values, digits=11):
    def text(v):
        if isinstance(v, (bool, np.bool_, int, np.integer, str)):
            return str(v)
        if isinstance(v, (complex, np.complexfloating)):
            return text(v.real) + " " + text(v.imag)
        if isinstance(v, (float, np.floating)):
            return "%.*g" % (digits, 0.0 if abs(v) < 1e-13 else v)
        return "[" + ", ".join(text(x) for x in v) + "]"
    print(tag + ":", ", ".join(text(v) for v in values))


def refused(tag, f):
    try:
        f()
        print(tag, "was not refused")
    except Exception as e:
        print(tag + ":", type(e).__name__, str(e).split(":")[0])


# values, calculus, roots, extrema and norms of one piece
p = chebfun(lambda x: np.sin(20 * x) * np.exp(-x), (0, 3))
show("values", p(0.1), p([1, 2]), p(np.float32(0.5)), p(np.array([[0.25, 3.0]])).shape, type(p(1)).__name__)
show("calculus", p.integral(), p.deriv()(1.25), p.deriv(2)(1.25), p.integ()(0), p.integ()(1.25), digits=10)
r = p.roots()
show("roots", r.x.size, r.x[1:4], r.count.sum(), bool(r.certified[1:-1].all()), bool(((r.lo <= r.x) & (r.x <= r.hi)).all()))
show("extrema", p.max(), p.min(), digits=8)
show("norms", p.norm(), p.norm(1), p.norm(np.inf))
# arithmetic, with numbers and with other breakpoints
q = chebfun(np.abs, (0, 3)) + 0
k = chebfun(lambda x: np.abs(x - 1), (0, 3), split=True)
show("kink", k.breakpoints, k.pieces[0][2], k.pieces[1][2], k.roots().x, k.norm(1))
show("arithmetic", (p + k)(0.5), (2 - k)(2.5), (p * k)(2.5), (k * k - 1)(0.25), (k / 4)(3.0), (k ** 3)(3.0), (-q)(2.0), (np.float64(3) * q)(1.5))
show("arithmetic's kink", (p * k).breakpoints, (k - q).breakpoints)
show("coefficients", (ChebyshevSeries([1, 2, 3]) * ChebyshevSeries([4, 5])).coef, (ChebyshevSeries([1, 2, 3]) - ChebyshevSeries([1, 2, 3])).coef, ChebyshevSeries([1, 2, 3], (0, 4)).integ().coef)
show("composed", k.compose(np.exp)(2.0), k.compose(lambda y: 1 / (1 + y)).integral())
show("jump", chebfun(np.floor, (0.5, 3.5), split=True).breakpoints)
s = chebfun(lambda x: x - np.minimum(np.floor(x), 299), (0, 300), breakpoints=np.arange(1, 300), max_len=17)
show("many pieces", len(s.pieces), s.integral(), s(299.25), s.deriv()(7.5))
# (a product on 239 pieces: the memory that it is let have must count all of them)
s, t = (chebfun(lambda x: np.sin(500 * x), (0, 120), breakpoints=np.arange(1, 120) + d) for d in (0, 0.5))
show("cut pieces", len((s * t).pieces), (s * t)(77.7), (s + t)(3.3), digits=7)
# complex values, seen from what the function returns
z = chebfun(lambda x: (x - 1) * np.exp(3j * x), (0, 2))
show("complex", z(0.5), (z * 1j)(0.5), z.integral(), z.norm(), z.norm(1), z.norm(np.inf), z.roots().x, z.roots().count)
show("one by one", chebfun(lambda x, a: abs(a) * x * x, (0, 1), vectorized=False, args=(-3,)).coef)
# roots of a double zero, and where the function doesn't reach 0
show("double", chebfun(lambda x: (x - 0.3) ** 2 * np.exp(x)).roots().x, chebfun(lambda x: (x - 0.3) ** 2 * np.exp(x)).roots().count, digits=6)
show("none", chebfun(lambda x: 1e-3 + x ** 2).roots().x)
show("T_500", (lambda r: (r.x.size, bool(r.certified.all()), float(np.abs(r.x + np.cos(np.pi * (np.arange(500) + 0.5) / 500)).max()) < 1e-14))(ChebyshevSeries([0] * 500 + [1]).roots()))
show("flat", ChebyshevSeries([0.0]).roots().flat, ChebyshevSeries([0.0]).roots().count)
# a narrow interval far from 0, where NumPy's map loses digits
c = np.zeros(61)
c[60] = 1
show("far", ChebyshevSeries(c, (5, 5.0078125))([5.001953125, 5.0068359375]))
y, e = ChebyshevSeries(c, (5, 5.0078125)).eval_bound([5.001953125, 5.0068359375])
show("bound", bool((np.abs(y - np.cos(60 * np.arccos([-0.5, 0.75]))) <= e + 1e-13).all()), bool((e < 1e-12).all()))
# the other bases
a, bound = cheb2poly([1, 2, 3, 4])
show("monomials", a, bool((bound < 1e-13).all()), poly2cheb(np.arange(1, 9)[::2])[0], poly2cheb([0, 0, 0, 1])[0])
show("Legendre", cheb2leg([0, 0, 0, 1]), leg2cheb([0, 0, 0, 1]))
# what isn't resolved is refused, with the attempt; and wrong input
try:
    chebfun(np.abs, max_len=257)
except NotResolved as e:
    show("not resolved", str(e).split(":")[0], len(e.best), abs(e.best(0.5) - 0.5) < 0.01)
refused("nan", lambda: chebfun(lambda x: np.where(x > 0.5, np.nan, x)))
refused("infinite", lambda: chebfun(lambda x: 1 / np.where(x == 0, 0.0, x)))
refused("scalar", lambda: chebfun(lambda x: 1.0))
refused("raises", lambda: chebfun(lambda x: {}["a"]))
refused("outside", lambda: p(3.0000001))
refused("point nan", lambda: p(float("nan")))
refused("interval", lambda: chebfun(np.sin, (1, 1)))
refused("eps", lambda: chebfun(np.sin, eps=0))
refused("max_len", lambda: chebfun(np.sin, max_len=16))
refused("max_pieces", lambda: chebfun(np.sin, breakpoints=[0, 0.5], max_pieces=2))
refused("breakpoints", lambda: chebfun(np.sin, breakpoints=[0.5, 0]))
refused("domains", lambda: p + ChebyshevSeries([1]))
refused("overflow", lambda: ChebyshevSeries([1e200]) * ChebyshevSeries([1e200]))
refused("empty", lambda: ChebyshevSeries([]))
refused("zero", lambda: p / 0)
print(chebfun(np.sin, max_len=2 ** 20 + 2), chebfun(np.abs, split=True, max_pieces=10001))

# a jump is no root, also where one side ends at 0: the value there is that on the right
for f in (lambda x: np.where(x < 0, x, 1.0), lambda x: np.where(x < 0, x**3, -1.0), lambda x: np.where(x < 0, 1.0, x), lambda x: np.where(x < 0, x * (x + 0.5), 1.0)):
    q = chebfun(f, breakpoints=[0.0])
    print("jump", np.round(q.roots().x, 6).tolist(), q.roots().count.tolist())
