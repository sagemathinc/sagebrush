# scipy.special's spheroidal wave functions (engine/algo-spheroidal-spheroidal).
# Parts 1 and 5 are pinned from an independent computation in 40 digits (mpmath: shooting for the characteristic value,
# integration of the equation for the functions): every double must be the nearest.  Part 2 is pinned from SciPy 1.18.1,
# on input where its digits are right.  Part 3 has the limits and refusals that differ from SciPy on purpose.  Part 4 is
# a short fuzz of the kernel's memory estimate.
import numpy as np
from scipy import special as s

print("1. values")
for m, n, c in [(0, 0, 1.0), (1, 4, 6.5), (3, 9, 10.462), (2, 2, 0.01), (0, 3, 25.0), (0, 210, 1.0), (5, 1050, 1050.0)]:
    print(m, n, c, float(s.pro_cv(m, n, c)), float(s.obl_cv(m, n, c)))
for m, n, c, x, y in [(0, 0, 1.0, 1.5, 0.5), (1, 4, 6.5, 1.0009765625, 0.0), (3, 9, 10.462, 1.3, 1.8), (0, 3, 25.0, 9.0, 0.01)]:
    for f, at in [(s.pro_ang1, 1 / 8), (s.obl_ang1, -7 / 8), (s.pro_rad1, x), (s.obl_rad1, y), (s.pro_rad2, x), (s.obl_rad2, y)]:
        print(f.__name__, m, n, c, at, *map(float, f(m, n, c, at)))

print("2. as SciPy")


def show(tag, f):
    try:
        r = f()
    except Exception as e:
        return print(tag, type(e).__name__, str(e).rstrip())
    for a in r if type(r) is tuple else (r,):
        print(tag, type(r).__name__, type(a).__name__, a.dtype, a.shape, ["%.9g" % x for x in np.ravel(a)])


ro = np.array([0.1, 0.2, 0.3])
ro.flags.writeable = False
grid = np.arange(24.0).reshape(4, 6) / 30
show("broadcast", lambda: s.pro_ang1(np.arange(2)[:, None], [2, 3, 4], 2, 0.4))
show("modes mixed", lambda: s.obl_rad1([0, 1, 0, 1], [1, 2, 1, 2], 2.0, [4.0, 3.0, 2.0, 1.0]))
show("read-only", lambda: s.pro_ang1(1, 2, 3.0, ro))
show("strides", lambda: s.pro_ang1(0, 3, 2.0, grid[::-2, ::3]))
show("Fortran", lambda: s.obl_ang1(0, 3, 2.0, np.asfortranarray(grid[1:3, :3])))
show("float32", lambda: s.pro_ang1(0, np.array([2]), 1.5, np.array([0.25, 0.5], np.float32)))
show("empty", lambda: s.pro_rad2(0, 1, 1.0, np.zeros((0, 3))))
show("no modes", lambda: s.pro_cv([0.5, 1, 3, -1, np.nan, 0], [2, 2, 2, 1, 1, 1.5], 1.0))
show("outside", lambda: s.pro_ang1(0, 1, 1.0, [2.0, -1.5, 0.5, np.nan]))
show("given cv", lambda: s.obl_rad1_cv(1, 2, 3.0, s.obl_cv(1, 2, 3.0), [0.5, 2.0]))
show("sequence", lambda: s.obl_cv_seq(1, 5, 2))
show("out", lambda: s.pro_ang1(0, 1, [1.0, 2.0], 0.5, out=(np.zeros((2, 2)), np.zeros((2, 2), np.float32))))
show("where", lambda: s.pro_cv(0, 1, [1.0, 2.0], where=np.array([True, False]), out=np.full(2, 9.0)))
for tag, f in [("text", lambda: s.pro_cv(0, 1, "a")), ("complex", lambda: s.pro_cv(0, 1, 1j)), ("few", lambda: s.pro_ang1(0, 1, 1)),
               ("keyword", lambda: s.pro_cv(0, 1, 1, foo=1)), ("shapes", lambda: s.pro_cv([1, 2], [1, 2, 3], 1)),
               ("out alone", lambda: s.pro_ang1(0, 1, 1, 0.5, out=np.zeros(1))), ("out short", lambda: s.pro_cv(0, 1, [[1.0, 2.0]], out=np.zeros(1))),
               ("list", lambda: s.pro_cv_seq([0], 3, 1)), ("half", lambda: s.pro_cv_seq(0, 3.5, 1)), ("n < m", lambda: s.pro_cv_seq(3, 1, 1)),
               ("text c", lambda: s.obl_cv_seq(0, 3, "a"))]:
    show(tag, f)

# (a refused call leaves every array of out= as it was; obl_rad2 has no right digit in SciPy, so it isn't among these)
def fixed(a):
    a.flags.writeable = False
    return a


for f, m, n, c, at in [(s.pro_ang1, 0, 1, 1.0, [0.3, 0.4]), (s.obl_ang1, 0, 1, 1.0, [0.3, 0.4]), (s.pro_rad1, 0, 1, 1.0, [1.3, 1.4]), (s.obl_rad1, 0, 1, 1.0, [1.3, 1.4]), (s.pro_rad2, 0, 1, 1.0, [1.3, 1.4])]:
    for tag, b, more in [("second read-only", fixed(np.array([7.0, 8.0])), {}), ("second of integers", np.array([7, 8]), {}), ("second too long", np.array([7.0, 8.0, 9.0]), {}),
                         ("second a list", [7.0, 8.0], {}), ("second ...", ..., {}), ("where int", np.array([7.0, 8.0]), {"where": np.array([1, 0])}),
                         ("where float", np.array([7.0, 8.0]), {"where": np.array([1.0, 0.0])}), ("where 3", np.array([7.0, 8.0]), {"where": np.array([True] * 3)}),
                         ("where bool", np.array([7.0, 8.0]), {"where": np.array([True, False])})]:
        a = np.array([42.0, 43.0])
        show(f.__name__ + " " + tag, lambda: f(m, n, c, at, out=(a, b), **more))
        print("  left", ["%.9g" % v for v in a], b if b is ... else ["%.9g" % v for v in b])
for f in (s.pro_cv, s.obl_cv):
    for w in (np.array([1, 0]), np.int8([1, 0]), [1, 0]):
        a = np.array([42.0, 43.0])
        show(f.__name__ + " where", lambda: f(0, 1, [1.0, 2.0], where=w, out=a))
        print("  left", ["%.9g" % v for v in a])
show("out=...", lambda: s.pro_ang1(0, 1, 1.0, 0.5, out=...))
show("out=None", lambda: s.pro_ang1(0, 1, 1.0, 0.5, out=None))
show("... in its place", lambda: s.pro_ang1(0, 1, 1.0, 0.5, ...))

print("3. not as SciPy")
show("the ends", lambda: s.pro_ang1([0, 1, 2, 3], [0, 2, 3, 4], 0.0, [1, -1, 1, 1]))
show("x = 1", lambda: s.pro_rad2(0, 1, 1.0, 1))
show("c < 0", lambda: s.obl_cv(1, 3, [2.0, -2.0]))
show("c < 0", lambda: s.pro_rad1(0, 1, -1.0, 1.5))
show("no number", lambda: s.pro_cv(0, [1, 1, np.inf], [np.nan, np.inf, 1]))
show("another cv", lambda: s.pro_ang1_cv(0, 1, 1.0, [17.0, 2.593084], 0.5))
show("another cv", lambda: s.pro_ang1_cv(0, 1, 1.0, 17.0, 0.5))
show("all float32", lambda: s.pro_cv(np.float32(0), np.float32(1), np.float32(1)))
show("m < 0", lambda: s.pro_cv_seq(-1, 3, 1))
print(s.pro_cv_seq(0, 250, 1.0).shape)

print("4. memory")
import _algos, _skltree
from _packs import spheroidal_spheroidal as side
call, count = _algos.call, [0, 0, 0]


def watched(area, name, arrays, numbers):
    try:
        _algos.room(area, name, [0 if a is None else a.size for a in arrays], numbers)
    except MemoryError:
        count[1] += 1
        raise
    try:
        r = call(area, name, arrays, numbers)
    except MemoryError:
        count[2] += 1  # (admitted, and then refused)
        raise
    count[0] += 1
    return r


class Watched:
    call = staticmethod(watched)


side._algos = Watched
MB = 1 << 20
for bound, f, a in [(2, s.pro_cv, (0, 900, 40.0)), (2, s.obl_ang1, (2, 12, 9.0, 0.5)), (3, s.pro_ang1, (0, 300, 1.0, 0.99)), (3, s.pro_rad1, (0, 260, 50.0, 1.2)),
                    (3, s.obl_rad1, (3, 200, 90.0, 0.3)), (4, s.pro_rad2, (0, 0, 1.0, 1.0001)), (4, s.obl_rad2, (2, 7, 5.0, 0.2)), (6, s.pro_rad2, (0, 35, 9.0, 1.1)),
                    (16, s.obl_rad2, (0, 4, 90.0, 0.01)), (48, s.obl_rad2, (0, 1, 110.0, 0.0)), (2, s.obl_rad2, (0, 300, 200.0, 0.1)), (2, s.pro_cv, (0, 0, 1e9))]:
    _skltree._test_bound(bound * MB)
    try:
        f(*a)
    except MemoryError:
        pass
_skltree._test_bound(None)
print("more than 5 calls ran:", count[0] > 5, "| refused at the start:", count[1] > 0, "| refused after it:", count[2])
side._algos = _algos

print("5. an array whose middle place needs more bits than a call starts with")
print(*[float(v) for a in s.obl_rad2(0, 0, [1.0, 320.0, 2.0], [1.0, 0.01, 1.0]) for v in a])
