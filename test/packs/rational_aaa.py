# scipy.interpolate.AAA (engine/algo-rational-aaa).  The first part prints what SciPy 1.18.1 prints; the second, after the
# line "ours", what SciPy doesn't do or does otherwise, each line's value known beforehand.
import copy, warnings
import numpy as np
from scipy.interpolate import AAA


def said(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
        except Exception as e:
            r = f"{type(e).__name__}: {e}"
    return r, [f"{c.category.__name__}: {c.message}" for c in w]


def tidy(a, digits=6):
    a = np.asarray(a)
    a = a[np.lexsort((a.imag.round(digits), a.real.round(digits)))] + 0
    return [(round(float(z.real), digits) + 0.0, round(float(z.imag), digits) + 0.0) for z in a]


x = np.linspace(-1, 1, 50)
z = np.exp(np.linspace(-0.5, 0.5 + 15j * np.pi, 300))
new = np.linspace(-0.9, 0.9, 7)

# values, poles, residues and zeros
for name, p, y in [("rational", x, (x - 0.3) / ((x - 1.5) * (x + 2.25))), ("pair", x, 1 / (1 + 25 * x**2)),
                   ("exp", x, np.exp(x)), ("spiral", z, (z**2 + 1) / (z - 3)), ("complex values", x, np.exp(1j * x))]:
    r, w = said(lambda: AAA(p, y))
    print(name, r.weights.size, w, r.errors.size, bool(r.errors[-1] <= 1.9e-12 * np.abs(y).max()), tidy(r(new), 9)[:3])
    if name in ("rational", "pair"):
        order = np.argsort(r.poles().round(6))
        print("  ", tidy(r.poles()), tidy(r.residues()), tidy(r.roots()))
        print("   residue of", tidy(r.poles()[order][:1]), "is", tidy(r.residues()[order][:1]))

# a support point has its value exactly; the limit at infinity; NaN; every shape and order
r = AAA(x, x / (x - 1.5))
print(bool((r(r.support_points) == r.support_values).all()), r(np.inf).round(9), r(np.nan), r(complex(0, 2)).round(9))
for q in (0.5, 1, [], np.zeros((2, 0)), [[0.1, 0.2]], np.float32(0.5), np.array([1], "i1"), 0.5j, True, np.asfortranarray(np.arange(4.0).reshape(2, 2))):
    v = r(q)
    print(type(v).__name__, v.dtype, v.shape, v.round(6).tolist())

# types of the results
for a, b in [("d", "d"), ("f", "f"), ("f", "d"), ("F", "f"), ("D", "d"), ("i", "i")]:
    p = (np.arange(20) if a == "i" else np.linspace(-1, 1, 20)).astype(a)
    r = AAA(p, (p * p + 1).real.astype(b))
    print(a, b, [str(t.dtype) for t in (r.support_points, r.support_values, r.weights, r.errors, r.poles(), r.residues(), r.roots(), r(p))])

# which samples are used: finite values, the first of equal points, in any order, any memory layout
y = np.exp(x)
holes = np.where(np.arange(50) % 7 == 3, np.nan, y)
a = AAA(x, holes)
print(bool(np.isin(a.support_values, y).all()), bool(np.abs(a(x) - y).max() < 1e-11))
a = AAA(np.r_[x, x], np.r_[y, y + 1])
print(bool(np.abs(a(x) - y).max() < 1e-11))
fixed = x.copy()
fixed.setflags(write=False)
print([bool(np.abs(AAA(p, q)(x) - y).max() < 1e-11) for p, q in ((fixed, y), (x[::-1], y[::-1]), (np.repeat(x, 2)[::2], np.repeat(y, 2)[::2]), (list(x), tuple(y)))])
for p, q in (([1.0], [2.0]), ([1, 2.0], [np.nan, 1]), (x, 0 * x + 3), (x, 0 * x)):
    r = AAA(p, q)
    print(r.support_points, r.support_values, r.weights, r.errors.round(12), r.poles(), r.residues(), r.roots(), r(9.0).round(9))

# the options and their warnings
for o in (dict(max_terms=1), dict(max_terms=np.int64(3)), dict(rtol=1e-3), dict(rtol=np.inf), dict(rtol=-1, max_terms=4), dict(rtol=np.nan, max_terms=4),
          dict(clean_up_tol=np.nan), dict(clean_up_tol=-1), dict(clean_up="no")):
    r, w = said(lambda: AAA(x, y, **o))
    print(o, r.weights.size, r.errors.size, w)

# wrong arguments
n = np.nan
for args, o in (((x, y, 1e-3), {}), ((x,), {}), (([1.0, 2, 3], [2.0, 3]), {}), ((1.0, 2.0), {}), ((np.ones((2, 2)), np.ones(4)), {}), (([], []), {}),
                ((np.arange(4), np.ones((4, 1))), {}), (([1, n], [1, 2]), {}), (([1, 1j * np.inf], [1, 2]), {}), (([True, False], [1, 2]), {}),
                ((np.array([1, 2], object), [1, 2]), {}), ((["a", "b"], [1, 2]), {}), ((x, y), dict(max_terms=0)), ((x, y), dict(max_terms=2.0)),
                ((x, y), dict(max_terms=None)), ((x, y), dict(max_terms=True)), (([1, n], [1, 2]), dict(max_terms=0)), (([1.0, 2], [n, n]), {})):
    print(said(lambda: AAA(*args, **o))[0])
for f in (lambda: AAA(x, y)("a"), lambda: AAA(x, y)(None), lambda: AAA(x, y, rtol="a"), lambda: AAA(x, y, clean_up_tol=None), lambda: AAA(x, y).clean_up([1])):
    print(isinstance(said(f)[0], str) and "TypeError" in said(f)[0])
r = AAA(x, y)
print(said(lambda: setattr(r, "support_points", 3))[0].split(":")[0])
print(copy.deepcopy(r)(0.5) == r(0.5), r.poles() is r.poles())
# weights set by the caller are used
r.weights = r.weights * 3
print(abs(r(0.3) - np.exp(0.3)) < 1e-11)

print("ours")
import _algos, _skltree

# the default of 100 terms is no reason to refuse many samples that need few; what does need more is refused in words
many = np.linspace(-1, 1, 20000)
_skltree._test_bound(8 << 20)
print(AAA(many, np.exp(many)).weights.size < 9)
try:
    AAA(many, np.abs(many))
except MemoryError as e:
    print("AAA approximation needs about" in str(e))
_skltree._test_bound(None)

# n samples: at most (n + 1) // 2 terms, and it is said that the tolerance isn't reached
r, w = said(lambda: AAA(np.arange(6.0), [1, 0, 2, 0, 1, 3]))
print(r.weights.size, w)
# no error is below a negative tolerance, not even 0
print(said(lambda: AAA(x, 0 * x + 3, rtol=-1))[1])
# integers are taken as numbers (0 - 1 is -1, also for uint8), and no pole at infinity is listed
r = AAA(np.arange(9, dtype="u1"), np.arange(9, dtype="u1"))
print(r.weights.size, r(100.0).round(6), r.poles().size, tidy(r.roots()))
# clean_up: as in the constructor, twice, with values 0 among them, and from copies of the samples
p, q = np.linspace(-1, 1, 200), np.linspace(-1, 1, 200) * np.exp(np.linspace(-1, 1, 200))
a, wa = said(lambda: AAA(p, q, rtol=0, max_terms=25))
b, wb = said(lambda: AAA(p, q, rtol=0, max_terms=25, clean_up=False))
q[:] = 0
before = b.poles().size
k, wk = said(b.clean_up)
print(type(k) is int, 0 < k, wa[1:] == wk == [f"RuntimeWarning: {k} Froissart doublets detected."], len(wb), np.array_equal(a.weights, b.weights),
      np.array_equal(a.support_points, b.support_points), b.poles().size < before, said(lambda: (b.clean_up(np.nan), b.clean_up(-1))))
# the largest weight is positive
print(all(r.weights[np.abs(r.weights).argmax()] > 0 for r in (a, b, AAA(x, -y))))
# points and values near the ends of the range
t = AAA(x * 1e-300, np.exp(x) * 1e300)
print(abs(t(0.5e-300) / 1e300 - np.exp(0.5)) < 1e-11)
# points too close for a quotient of their distances: refused
print(said(lambda: AAA([1.0, 0.0, 1e-130, 2, 3], [1.0, 5, 2, 0, 0], rtol=0))[0])

# a call that starts is never refused for memory halfway
from _packs import rational_aaa as P
g, refused = np.random.default_rng(1), 0


def tight(kernel, arrays, numbers):
    # (after a call that fails its instance is given up: the next one's memory may grow by what the kernel said, no more)
    global refused
    try:
        _algos.call("rational", "values", (), (0, 0))
    except SystemError:
        pass
    try:
        return _algos.call("rational", kernel, arrays, numbers)
    except MemoryError:
        refused += 1


for i, (n, terms) in enumerate([(20000, 12), (40, 20), (240, 120), (10000, 4), (3, 2), (30000, 2)]):
    pairs = i % 2
    p, q = np.sort(g.uniform(-1, 1, n)), g.normal(size=n)
    p, q = (P._floats(v, pairs) for v in (p + 1j * g.normal(size=n) if pairs else p, q))
    got = tight("aaa", (p, q), (pairs, terms, 0.0, 1e-9))
    if got is not None:
        tight("clean", (p, q, got[0], got[3]), (pairs, 0.0, 1e-6))
        tight("roots", got[1:4], (pairs, 0))
        tight("roots", got[1:4], (pairs, 1))
        tight("values", (*got[1:4], g.normal(size=200000 if terms < 20 else 10000)), (pairs, 1))
print("refused halfway:", refused)
