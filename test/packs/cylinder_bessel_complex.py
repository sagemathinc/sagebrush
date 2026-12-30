# scipy.special's Bessel functions of a complex argument (engine/algo-cylinder-bessel-complex) against SciPy 1.18.1, whose output
# is cylinder_bessel_complex.expected.  Where SciPy has no right value, the numbers here are mpmath's (1.3, 60 digits), and
# under SciPy the program prints those.
import numpy as np
import scipy.special as sc
try:
    import _algos, _skltree
except ImportError:
    _algos = _skltree = None

np.seterr(all="ignore")
NAMES = "jv jve yv yve iv ive kv kve hankel1 hankel1e hankel2 hankel2e".split()


def part(x, size):
    return "%.9f" % (round(x / size, 9) + 0.0) if np.isfinite(x) else str(x)


def shown(w):
    w = complex(w)
    size = abs(w) if np.isfinite(abs(w)) and w else 1.0
    return "%.9e(%s %s)" % (size, part(w.real, size), part(w.imag, size))


def error(f):
    try:
        f()
        return "no error"
    except Exception as e:
        return "%s %s" % (type(e).__name__, str(e).strip())


# every function in every region of the kernel, each quadrant, both axes and the cut
orders = [0, 1, -0.3, -7.5, 30.25, 80]
points = [0.3 + 0.2j, -2 + 1.5j, 3 - 9j, -14 - 6j, 40 + 25j, 2 + 0j, complex(-2, -0.0), 5j]
for name in NAMES:
    for v in orders:
        print(name, v, *[shown(w) for w in getattr(sc, name)(v, points)])
# real arguments of the Hankel functions, and of the scaled J and Y (at 0 ours has yv's value, SciPy nan)
for name in ("hankel1", "hankel2", "hankel1e", "hankel2e", "jve", "yve"):
    print(name, "real", *[shown(w) for v in (0, 1.5, -4, 20) for w in getattr(sc, name)(v, [0.0, 0.7, 11.0, 300.0, -3.0, np.nan, np.inf])])
# z = 0, no numbers and infinities
odd = [0j, complex(-0.0, 0.0), complex(np.nan, 1), complex(1, np.nan), complex(np.inf, 0), complex(0, -np.inf)]
for name in NAMES:
    print(name, "odd", *[shown(w) for v in (0, 1, 0.5, -0.3, -2) for w in getattr(sc, name)(v, odd)], *[shown(getattr(sc, name)(v, 1 + 1j)) for v in (np.nan, np.inf, -np.inf)])
# too large, too small
print("overflow", *[shown(f(0, z)) for f in (sc.jv, sc.iv, sc.jve, sc.ive, sc.kve) for z in (1 + 800j, 1 - 800j, 800 + 1j, -800 + 1j)],
      *[shown(f(300, 1 + 1j)) for f in (sc.jv, sc.iv, sc.hankel1, sc.hankel2)], shown(sc.kv(0, 800 + 1j)), shown(sc.kv(200, 1 + 0j)), shown(sc.yv(200, 1 + 0j)))

# shapes and types
a = np.arange(1.0, 7) + 1j
print(sc.jv([[0], [1]], a).shape, sc.jv(np.zeros((3, 1, 2)), a[:2]).shape, sc.kv([], 1j).shape, sc.kv(np.zeros((2, 0)), 1j).shape, sc.hankel1(1, []).shape, sc.jv([0, 1, 2], 1j).shape, sc.iv([1], [[1j]]).shape)
grid = sc.hankel2([[0.5], [2]], a)
print([bool(np.array_equal(grid[i], sc.hankel2(v, a))) for i, v in enumerate((0.5, 2))], bool(np.array_equal(sc.yv([0, 1, 2], 1 + 1j), [sc.yv(v, 1 + 1j) for v in range(3)])))
fixed = a.copy()
fixed.flags.writeable = False
print(bool(np.array_equal(sc.iv(1, fixed[::-2]), sc.iv(1, a)[::-2])), bool(np.array_equal(sc.iv(1, fixed.reshape(2, 3).T), sc.iv(1, a).reshape(2, 3).T)), fixed.tolist() == (np.arange(1.0, 7) + 1j).tolist(), bool(np.array_equal(sc.iv(1, a.tolist()), sc.iv(1, a))))
one = np.complex64(1 + 1j)
for name in ("jv", "yve", "kv", "hankel1", "hankel2e"):
    f = getattr(sc, name)
    for v, z in [(1, 1j), (np.float32(1), 1j), (np.float32(1), one), (1.5, one), (np.int64(1), one), (np.int16(1), one), (np.float64(1), one), (np.int8(1), 1j),
                 (True, 1j), (np.array([1.0], "f"), 1j), ([1], [1j]), (np.array(1), np.array(1j)), (np.array([1, 2]), one), (1, 2.0), (1, np.float32(2)), (np.int8(1), np.int8(2)), (1, 1)]:
        r = f(v, z)
        print(name, type(r).__name__, r.dtype, r.shape, end="; ")
    print("%.6e %.6e" % (f(1, one).real, f(1, one).imag))
for name in ("jv", "hankel1", "hankel1e", "kve"):
    f = getattr(sc, name)
    for args in [(1j, 1), (np.array([1j]), 1.0), ("a", 1), (None, 1j), (1, "b"), ([1, 2], [1j, 2, 3]), (1, 2, 3, 4)]:
        print(name, error(lambda: f(*args)))

# where SciPy has no right value
right = [("hankel1e", 90, 120 - 3j, 0.03051227374771205 + 0.01103254995371724j), ("yve", 90, 120 - 3j, 0.013590240762755583 - 0.0090308333630285052j), ("hankel2e", 90, 85 + 30j, -2.5588216798954282e-10 - 2.5568990739190901e-10j),
         ("jv", 0, 1e17 + 1j, -3.7168546621091681e-9 - 8.8276979653745307e-10j), ("ive", 0, 1e17 + 1j, 6.8162715982919365e-10 + 1.0615714040525678e-9j),
         ("ive", 0, 3e9 + 1j, 3.9353762433289217e-6 + 6.1289853585370686e-6j), ("kve", 0, 3e9 + 1j, 2.2882280820640796e-5 - 3.81371346978899e-15j),
         ("hankel1", 0, 1e17 + 1j, -8.8611987290988652e-10 + 2.7633809528928824e-10j), ("yve", 169.5, -321 - 141.5j, -4.5895665443133245e-10 + 4.7983088576730875e-10j),
         ("hankel1", 0, 1e-306, 1 - 448.63039080931846j), ("hankel1", 0, 2.0 ** 51 + 1, 5.2462014965195939e-9 + 1.5974772034165664e-8j),
         ("hankel1", 1, 1e305, -1.3025327435441013e-154 + 2.5197682052513816e-153j), ("kv", 200, 1 + 1j, complex(np.inf, -np.inf)), ("yv", 200, 1 + 1j, complex(-np.inf, -np.inf))]
for name, v, z, w in right:
    print(name, v, z, shown(getattr(sc, name)(v, z) if _algos else w))
refusal = "NotImplementedError scipy.special.jv: an order beyond 2**44 with a complex argument is not supported in Sagebrush"
print(error(lambda: sc.jv([1, 2.0 ** 50], 1j)) if _algos else refusal)


# memory: a call that starts is never refused halfway
def halfway():
    lost = 0
    for n, orders, args in [(1, 1, 1), (9000, 1, 9000), (9000, 9000, 1), (9000, 9000, 9000), (8191, 8191, 1), (8193, 1, 8193), (16384, 16384, 1), (12288, 12288, 12288), (15000, 1, 15000), (3000, 3000, 1)]:
        arrays, numbers = (np.full(orders, 400.0), np.full(args, 0.5), np.full(args, 0.5)), (0, 0, n)
        for pages in range(1, 200):
            _skltree._test_bound(pages * 65536)
            try:
                _algos.room("cylinder", "bessel-complex", (orders, args, args), numbers)
            except MemoryError:
                continue
            try:
                _algos.call("cylinder", "bessel-complex", arrays, numbers)
                break
            except MemoryError:
                lost += 1
        else:
            raise AssertionError("no bound was enough")
    _skltree._test_bound(None)
    return lost


print("refused after the start:", halfway() if _algos else 0)
