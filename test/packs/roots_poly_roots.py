# numpy.roots, poly1d.roots and polyroots over the kernel of engine/algo-roots-poly-roots.  roots_poly_roots.expected is
# NumPy 2.5.1's output, but for the lines "exact:" (NumPy's roots are off there), which are the true roots, by mpmath in 60 digits.
import sys, warnings
import numpy as np
from numpy.polynomial import polynomial as P, Polynomial
numpy = sys.implementation.name == "cpython"
warnings.simplefilter("ignore")


def show(*xs):
    print(*(repr(x) if isinstance(x, np.ndarray) else x for x in xs))


def error(f, *a):
    try:
        return f(*a)
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


# memory: a first call that is admitted with nothing to spare isn't refused on the way (a polynomial that takes the most)
p = np.zeros(1001)
p[::500] = [1, -2, 1]
if not numpy:
    import _algos, _skltree
    low, high = 2 ** 20, 2 ** 26
    while high - low > 4096:
        mid = (low + high) // 2
        _skltree._test_bound(mid)
        try:
            _algos.room("roots", "poly_roots", (len(p),), ())
            high = mid
        except MemoryError:
            low = mid
    _skltree._test_bound(high)
print("memory:", len(error(np.roots, p)))
if not numpy:
    _skltree._test_bound(None)

# values, order and the signs of zeros
r = np.random.RandomState(7)
print("signs:", *["%+.6f%+.6fj" % (z.real, z.imag) for q in ([1, 0, 1], [1 + 0j, -3, 2]) for z in np.roots(q)])
print("order:", *[np.round(np.roots(q), 6).tolist() for q in
                  ([1, 0, 1j], [1, 1 + 1j, -2 + 1j, 2 + 2j, 1 - 2j], [1, -10, 35, -50, 24], [2, -3, 4, -5, 6])])
for n in (3, 8, 20, 40, 75):
    for q in (r.standard_normal(n + 1), r.standard_normal(n + 1) + 1j * r.standard_normal(n + 1)):
        z = np.roots(q)
        print("order:", n, z.dtype, np.round(z[:2], 6).tolist(), np.round(z[-1], 6), np.round(np.sum(z * np.arange(n)), 6))
q = r.standard_normal(131)
print("above 75:", np.round(np.sort_complex(np.roots(q))[::26], 6).tolist(), np.round(P.polyroots(q[::-1])[::26], 6).tolist())

# the true roots, where the eigenvalues are not good enough
off = lambda z, w: float(np.max(np.abs(np.asarray(z) - w) / np.abs(w)))
circle = np.exp(2j * np.pi * np.arange(100) / 100)
exact = [
    ("(x-1)^3", lambda: np.roots([1, -3, 3, -1]).tolist(), [1.0, 1.0, 1.0]),
    ("(x-1)^3", lambda: P.polyroots([-1, 3, -3, 1]).tolist(), [1.0, 1.0, 1.0]),
    ("(x-1)^3", lambda: np.poly1d([1, 1, 1], r=True).roots.tolist(), [1.0, 1.0, 1.0]),
    ("(x-1)^3", lambda: np.poly1d([1, -3, 3, -1]).r.tolist(), [1.0, 1.0, 1.0]),
    ("(x-2)^2 (x+3)^4", lambda: np.sort(np.roots(np.poly([2, 2, -3, -3, -3, -3])).real).tolist(), [-3.0] * 4 + [2.0] * 2),
    # (whole roots of a high multiplicity beside others; coefficients whose products are below every double)
    ("(x-1)^13 (x-3)", lambda: np.sort(np.roots(np.poly([1] * 13 + [3]))).tolist(), [1.0] * 13 + [3.0]),
    ("(x-1)^8 (x-2)^8 (x-3)^8", lambda: P.polyroots(np.poly([1, 2, 3] * 8)[::-1]).tolist(), [1.0] * 8 + [2.0] * 8 + [3.0] * 8),
    ("(x-1)^10 (x-2)^10 (2x+1)", lambda: np.sort(np.roots(np.polymul(np.poly([1, 2] * 10), [2, 1]))).tolist(), [-0.5] + [1.0] * 10 + [2.0] * 10),
    ("(x+4)^12 (x-5)^7 (x-1)^5", lambda: np.sort(np.roots(np.poly([-4] * 12 + [5] * 7 + [1] * 5))).tolist(), [-4.0] * 12 + [1.0] * 5 + [5.0] * 7),
    ("2^-1074 (x-1)^3", lambda: np.roots([2.0**-1074, -3 * 2.0**-1074, 3 * 2.0**-1074, -2.0**-1074]).tolist(), [1.0, 1.0, 1.0]),
    ("moduli 1e200 to 1e-200", lambda: off(np.roots([1, -1e200, 1e200, -1]), np.array([1e200, 1, 1e-200])) < 3e-16, True),
    ("ratios beyond the doubles", lambda: off(np.roots([1e-300, 1, 1e300]), 1e300 * np.array([-0.5 - 0.75 ** 0.5 * 1j, -0.5 + 0.75 ** 0.5 * 1j])) < 5e-16, True),
    ("x^7 - 1e20 x^6 + 1e40", lambda: off(np.roots([1.0, -1e20, 0, 0, 0, 0, 0, 1e40])[0], 1e20) < 3e-16, True),
    ("x^100 - 1", lambda: max(np.min(np.abs(np.roots([1] + [0] * 99 + [-1]) - w)) for w in circle) < 1e-15, True),
    ("1 to 16", lambda: off(np.sort(np.roots(np.poly(np.arange(1, 17))).real), np.arange(1.0, 17)) < 3e-16, True),
]
for name, got, true in exact:
    print("exact:", name, true if numpy else got())

# types of the coefficients and of the result
ro = np.array([1., -6, 11, -6])
ro.flags.writeable = False
for q in ([], [0, 0], [5], [0, 0, 2, 0, 0], [0, 2, -3], (1, -3, 2), [1, 2, 3, 0, 0], range(1, 4), np.array([1, -3, 2], np.float32),
          np.array([1, 2, 5], np.float32), np.array([1, 1 + 2j, 8], np.complex64), np.array([200, 3, 2], np.uint8), ro, np.arange(20.)[::-3],
          np.arange(12.).reshape(3, 4)[:, 1], np.array([1, -3, 2], ">f8"), [True, True]):
    z, w = np.roots(q), error(P.polyroots, q)
    print("types:", z.dtype, z.shape, np.round(z, 5).tolist(), (w.dtype, np.round(w, 5).tolist()) if isinstance(w, np.ndarray) else w)
# complex64: sorted after they are rounded, so that the imaginary parts decide between equal real ones
for q in ([0, 0, 2 + 1e-8j, -2, 1], [2, -2 + 1e-9j, 1]):
    z = P.polyroots(np.array(q, np.complex64))
    print("complex64:", z.dtype, np.round(z, 5).tolist())
print("domain:", np.round(Polynomial([1, 2, 3, -4], domain=[0, 2]).roots(), 6).tolist())

# what the kernel has no answer for is as before
nan, inf = np.nan, np.inf
for q in ([nan], [1, nan, 1], [1, inf, 1], [inf, 1, 1], [1, 2, inf, 0], [[1, 2], [3, 4]], [1, 1.797e308], [1, 2j, nan]):
    show("no answer:", error(np.roots, q))

# ordinary roots are the eigenvalues, without the kernel; one of each kind that needs it
if not numpy:
    def asked(f, *a):
        kept = sys.modules.pop("_packs.roots_poly_roots", None)
        f(*a)
        return "_packs.roots_poly_roots" in sys.modules
s = np.random.RandomState(1)
print("asked:", *([False] * 6 + [True] * 7 if numpy else
                  [asked(np.roots, [1, -3, 2]), asked(np.roots, s.standard_normal(76)), asked(np.roots, [1, 1j, 2, 3 - 1j]), asked(P.polyroots, [2, -3, 1]),
                   asked(np.roots, [1, 0, 1, 0, 0]), asked(np.roots, np.array([1, -3, 2], np.float32)),
                   asked(np.roots, [1, -3, 3, -1]), asked(P.polyroots, [-1, 3, -3, 1]), asked(np.roots, np.poly([1, 1 + 1e-7, 3])),
                   asked(np.roots, [1, -1e200, 1e200, -1]), asked(np.roots, [1e-300, 1, 1e300]), asked(np.roots, s.standard_normal(77)),
                   asked(np.roots, s.standard_normal(18) + 1j)]))

# without the kernels (no connection): by the eigenvalues, as NumPy
if not numpy:
    kept = {k: sys.modules.pop(k, None) for k in ("_algos", "_packs", "_packs.roots_poly_roots")}
    sys.modules["_algos"] = sys.modules["_packs"] = None
print("without:", np.roots([1, -3, 2]).tolist(), abs(np.roots([1, -3, 3, -1])[0] - 1) > 1e-7, P.polyroots([2, -3, 1]).tolist())
