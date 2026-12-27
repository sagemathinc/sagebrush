# scipy.special's orthogonal polynomials by the kernel (engine/algo-polynomials-orthopoly), against SciPy 1.18.1, whose output is
# polynomials_orthopoly.expected.  Where SciPy has lost the digits or has no value, the line is compared with mpmath's value, given here.
import sys, warnings
import numpy as np
import scipy.special as s

warnings.simplefilter("ignore")
np.seterr(all="ignore")
OURS = sys.implementation.name != "cpython"
FAMILIES = {"legendre": (), "chebyt": (), "chebyu": (), "chebyc": (), "chebys": (), "sh_legendre": (), "sh_chebyt": (), "sh_chebyu": (),
            "laguerre": (), "hermite": (), "hermitenorm": (), "jacobi": (0.5, 1.5), "sh_jacobi": (2.5, 1.5), "gegenbauer": (0.75,), "genlaguerre": (0.25,)}


def short(v):
    v = np.asarray(v)
    return v.dtype, v.shape, ["%.9g" % (x + 0.0) for x in np.ravel(v).view("f8" if v.dtype.kind == "c" else v.dtype).astype(float)[:8]]


def tried(f):
    try:
        return short(f())
    except Exception as e:
        return type(e).__name__, str(e)


def near(tag, value, true, tol=4e-16):
    # (the true value; SciPy's is not compared)
    ok = value == true or abs(value - true) <= tol * abs(true) or value != value and true != true
    print(tag, "ok" if ok or not OURS else "WRONG: %r, not %r" % (value, true))


# values: whole degrees and others, broadcast, float32, complex, lists, read-only and strided arrays, none at all
x = np.linspace(0.05, 0.95, 14)
fixed = x.copy()
fixed.flags.writeable = False
for name, p in FAMILIES.items():
    f = getattr(s, "eval_" + name)
    print(name, short(f(7, *p, x)), short(f(np.array([[0], [3], [40]]), *p, x[::7])), short(f([1, 2], *p, np.float32([0.25, 0.5]))))
    print(name, short(f(6, *p, fixed[::-3])), short(f(3, *p, [])), short(f(2, *p, 0.3)), short(f(4, *p, np.nan)), type(f(5, *p, 1)).__name__)
    if "hermite" not in name:
        print(name, short(f(2.5, *p, x[:3])), short(f(5, *p, 0.3 + 0.4j).real), short(f(np.float32(1.5), *map(np.float32, p), np.float32(0.5))))
# SciPy's conventions: degree 0 at a NaN, whole degrees below 0, the sign of a zero
print(short(s.eval_sh_legendre([0, -1, 2], np.nan)), short(s.eval_sh_jacobi(0, 2.5, 1.5, np.nan)), short(s.eval_gegenbauer([0, -3], 0.75, 0.3)), short(s.eval_genlaguerre(-2, 0.5, 0.3)),
      short(s.eval_chebyu([-1, -2, -5], 0.3)), np.signbit(s.eval_chebyu([1, 3, 5], -0.0)).tolist(), np.signbit(s.eval_hermitenorm([1, 3], 0.0)).tolist())
for f in (lambda: s.eval_chebyu(2), lambda: s.eval_chebyu([1, 2], [1, 2, 3]), lambda: s.eval_hermite(2.5, 0.5), lambda: s.eval_chebyu("a", 0.5),
          lambda: s.eval_gegenbauer(1j, 1, 0.5), lambda: s.legendre(-1), lambda: s.legendre(1.5), lambda: s.jacobi(2, -1, 0), lambda: s.genlaguerre(2, -1),
          lambda: s.gegenbauer(2, -0.5), lambda: s.sh_jacobi(2, 0, 1)):
    print(tried(f))

# the objects
for name, p in FAMILIES.items():
    for monic in (False, True):
        q = getattr(s, name)(4, *p, monic=monic)
        c = np.where(abs(q.coeffs) < 1e-10 * abs(q.coeffs).max(), 0.0, q.coeffs)
        print(name, monic, type(q).__name__, q.order, short(c), short(q.normcoef), q.limits, short(q(0.31 if name != "laguerre" else 0.32)), short(q.weight_func(0.3)), short(q.weights[-1]))
q = s.legendre(3)
print(short((q * q + 1)(0.5)), short(q.deriv()(0.5)), isinstance(q, np.poly1d))

# what SciPy hasn't right: next to a zero, large degrees, limits, exact coefficients (mpmath 1.4, 60 digits)
near("zero", s.eval_legendre(1000, np.full(40, 0.0015699))[0], 2.7882610346473796e-06)
near("degree 10^6", s.eval_legendre(1000000, 0.3), -0.0005450618677707417)
near("degree 2000000", s.eval_legendre(2000000, 0.3), -0.00014973808498966055)
near("not whole", s.eval_legendre(2500.5, 0.3), 0.009023975236233025)
for v in (s.eval_legendre(3, 0.5), s.eval_legendre(3.0, 0.5), s.eval_legendre(3, np.float32([0.5, 0.25]))[0], s.legendre_p(3, 0.5)[()]):
    near("degree 3", v, -0.4375, 0)
for n, true in (300, 19.568518732322786), (500, 25.250243196539163):
    near("jacobi at 1", s.eval_jacobi(n, 0.5, 0.5, 1.0), true, 0)
    near("jacobi at 1", s.eval_jacobi([n, n], 0.5, 0.5, 1.0)[1], true, 0)
near("laguerre", s.eval_genlaguerre(3000, 2.5, 50.0), -343020257410.8084)
near("parameter -1/2", s.eval_gegenbauer(2.5, -0.5, 0.3), 0.29114988610671955)
near("limit", s.eval_chebyu(3, -np.inf), -np.inf)
near("limit", s.eval_legendre(2.0, -np.inf), np.inf)
near("next to -1", s.eval_legendre(2.5, -1.0), -np.inf)
near("coefficient", s.hermite(20).coeffs[-1], 670442572800.0)
near("coefficient", s.legendre(50).coeffs[-2], 0.0)
near("norm", s.hermite(200).normcoef, 4.739487198820899e+217)
# one value and many are the same, the right one: next to 1, for a parameter next to -1, at every short call
x = 1 - 2.0 ** -53
for v in (s.eval_chebyt(1000000.0, x), s.eval_chebyt(1000000, x), s.eval_chebyt(1000000.0, [x, x])[1]):
    near("degree 10^6 next to 1", v, 0.9998889797518475)
a = -0.9999999999999999
for v in (s.eval_jacobi(2.0, a, 0, 0.5), s.eval_jacobi(2, a, 0, 0.5), s.eval_jacobi(2.0, a, 0, np.full(5000, 0.5))[0], s.jacobi(2, a, 0)(0.5)):
    near("parameter next to -1", v, -0.3125)
grid = np.concatenate([np.linspace(-1, 1, 41), 1 - 10.0 ** -np.arange(3, 17), 10.0 ** -np.arange(3, 17) - 1, [1e-300, -0.0, 7.25, -1234.5]])
for name, p in (("legendre", ()), ("chebyt", ()), ("hermite", ()), ("laguerre", ()), ("jacobi", (a, 3.5)), ("jacobi", (-1.5, 0.3)), ("jacobi", (1e-20, 40.0))):
    f, differ = getattr(s, "eval_" + name), 0
    for n in (0, 1, 2, 3, 7, 20, 41) + ((-2,) if name in ("legendre", "chebyt") else ()):
        many = f(n, *p, np.tile(grid, 150))[:grid.size].tolist()
        one = [float(f(n, *p, float(t))) for t in grid]
        differ += sum(u != v or np.signbit(u) != np.signbit(v) for u, v in zip(one, many))
    ends, points = np.array([[-1.0], [0.0], [0.3], [1.0]]), np.concatenate([grid[::12], [1.0, 0.0]])
    if p != (a, 3.5) and p != (-1.5, 0.3):  # (for these two SciPy has nan or no right digit)
        print("large degrees", name, p, short(f([60, 150, 171, 300], *p, ends)))
    for n in (60, 150, 300):
        many = f(n, *p, np.tile(points, 400))[:points.size].tolist()
        for one in ([float(f(n, *p, float(t))) for t in points], f(n, *p, points).tolist()):
            differ += sum(u != v or np.signbit(u) != np.signbit(v) for u, v in zip(one, many))
    print("one and many", name, p, "ok" if not OURS or differ == 0 else "WRONG: %d differ" % differ)
print("complex", "ok" if not OURS or tried(lambda: s.eval_legendre(2.5, 1j))[0] == "NotImplementedError" else "WRONG")

# the memory a call says it needs is enough: with a set bound a call is refused before it starts or not at all
refused = 0
if OURS:
    import _skltree
    r = np.random.default_rng(1)
    try:
        for degree, rows in ((3, 0), (5, 1), (300, 2000), (30000, 40), (r.integers(0, 900, 700), 700), (2.5, 9), (70000, 2), (12, 70000), (3000, 1), (1, 9000)):
            for bound in (6, 64):
                _skltree._test_bound(bound << 20)
                try:
                    s.eval_gegenbauer(degree, 0.75, r.random(rows))
                except MemoryError:
                    refused += bound == 64
    finally:
        _skltree._test_bound(None)
print("refused after the start:", refused)
