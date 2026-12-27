# Total-variation denoising (engine/algo-denoise-tv).  denoise_tv.expected is from two references: the exact minimizers from all level
# sets in fractions, for a few elements each, and scikit-image 0.26.0's denoise_tv_chambolle, run to convergence, for `isotropic`.
import random
import numpy as np
from _packs import denoise_tv as tv

r = random.Random(3)
def numbers(shape, step=0.125):
    n = int(np.prod(shape))
    return np.array([r.randrange(-40, 41) * step for _ in range(n)], dtype=float).reshape(shape)
def weights(shape):
    return np.array([r.choice([0, 0.25, 1, 2.5, 6]) for _ in range(int(np.prod(shape)))], dtype=float).reshape(shape)
def show(tag, got):
    x, moved = got
    print(tag, x.dtype, x.shape, x.ravel().tolist(), moved)

# every shape and form of the weight, exact to the last bit; one row in any direction, no element, one plane or none
for shape in [(0,), (1,), (2,), (9,), (1, 1), (1, 6), (6, 1), (3, 3), (2, 5), (0, 3), (3, 0), (2, 2, 2), (1, 3, 3), (3, 1, 3), (1, 1, 6), (0, 2, 2), (2, 0, 2)]:
    y, n = numbers(shape), len(shape)
    show("number", tv.anisotropic(y, r.choice([0.25, 1.5, 4])))
    show("large", tv.anisotropic(y, 1000))
    show("directions" if n > 1 else "pairs", tv.anisotropic(y, weights((n,) if n > 1 else (max(0, y.size - 1),))))
    show("edges", tv.anisotropic(y, weights((n, *shape))))
    if n == 2:
        show("diagonals", tv.anisotropic(y, 0.75, diagonals=True))
        show("diagonals, directions", tv.anisotropic(y, [0, 1, 2.5, 0.5], True))
        show("diagonals, edges", tv.anisotropic(y, weights((4, *shape)), True))

# every kind of input
y = numbers((3, 3), 1)
for a in (y.tolist(), y.astype(np.float32), y.astype(np.int8), np.asfortranarray(y), y[::-1, ::-1], np.repeat(y, 2, 1)[:, ::2], y > 0, y.astype(object), y.astype(">f8")):
    show("input", tv.anisotropic(a, np.float32(1.5)))
y.flags.writeable = False
show("input", tv.anisotropic(y, 1))
# what stands at the border isn't read
w = np.ones((2, 3, 3))
w[0, -1] = w[1, :, -1] = np.nan
show("border", tv.anisotropic(y, w))
show("border", tv.anisotropic(y[:1], w[:, -1:]))

# sizes too far apart for exact sums: rounded, by no more than it says
x, moved = tv.anisotropic([2.0**100, 3 * 2.0**-20, 2.0**-60], 5 * 2.0**-20)
print(["%.5g" % v for v in x], 0 < moved < 1e-5)

for y in ([], [3], [3, 3, 3], [0, 1, 2, 3, 3, 1, 1, -1], numbers(9), numbers(10)):
    at, pieces, joined, start, rounded = tv.path(y)
    print("path", at.tolist(), pieces.dtype, pieces.tolist(), joined.tolist(), start, rounded)

# a long signal: its minimizer's optimality conditions
y = np.cumsum(np.array([r.gauss(0, 1) * (r.random() < 0.1) for _ in range(20000)])) + np.array([r.gauss(0, 0.5) for _ in range(20000)])
x, _ = tv.anisotropic(y, 7.0)
u, d = np.cumsum(y - x), np.diff(x)
print("long", bool(np.abs(u).max() <= 7 + 1e-9), bool((np.abs(u[:-1] + 7 * np.sign(d))[d != 0] < 1e-9).all()), int((d != 0).sum()) > 10)

# isotropic: the picture, and what is said of it
for shape, w in [((6, 5), 0.1), ((6, 5), 0.4), ((1, 8), 0.2), ((8, 1), 0.2), ((9, 12), 0.05), ((4, 4), 0), ((0, 4), 1), ((4, 0), 1)]:
    y = numbers(shape, 0.0137113) + (np.arange(shape[1]) > 2) * 0.5107
    x, gap, distance, reached, rounds = tv.isotropic(y, w, 1e-12, 100000)
    print("isotropic", x.shape, (np.round(x, 4) + 0.0).tolist(), gap <= 1e-12, distance < 1e-5, reached, type(rounds).__name__)
y = numbers((20, 20), 0.0125)
x, gap, distance, reached, rounds = tv.isotropic(y, 0.2, 0, max_iter=8)
z = tv.isotropic(y, 0.2, 1e-13, 100000)[0]
print("stopped early", reached, rounds, 0 < gap, bool(np.linalg.norm(x - z) <= distance + 1e-6))

nan, ys = float("nan"), numbers((2, 3))
for tag, f in [("0-d", lambda: tv.anisotropic(1.0, 1)), ("4-d", lambda: tv.anisotropic(np.zeros((1, 1, 1, 1)), 1)), ("NaN", lambda: tv.anisotropic([1, nan], 1)),
               ("infinite", lambda: tv.anisotropic([[1, 2], [np.inf, 3]], 1)), ("NaN weight", lambda: tv.anisotropic(ys, nan)), ("negative", lambda: tv.anisotropic([1, 2], -1)),
               ("negative, unused", lambda: tv.anisotropic([1], -1)), ("negative pair", lambda: tv.anisotropic([1, 2, 3], [1, -1])), ("pairs", lambda: tv.anisotropic([1, 2, 3], [1, 1, 1])),
               ("directions", lambda: tv.anisotropic(ys, [1, 1, 1])), ("diagonals", lambda: tv.anisotropic([1, 2], 1, True)), ("text", lambda: tv.anisotropic(["a"], 1)),
               ("complex", lambda: tv.anisotropic([1j], 1)), ("path 2-d", lambda: tv.path(ys)), ("path NaN", lambda: tv.path([nan])), ("isotropic 1-d", lambda: tv.isotropic([1, 2], 1, 1)),
               ("tol", lambda: tv.isotropic(ys, 1, -1)), ("tol NaN", lambda: tv.isotropic(ys, 1, nan)), ("max_iter", lambda: tv.isotropic(ys, 1, 1, 2.5)), ("max_iter", lambda: tv.isotropic(ys, 1, 1, -1)),
               ("isotropic negative", lambda: tv.isotropic(ys, -1, 1)), ("isotropic NaN", lambda: tv.isotropic(ys * nan, 1, 1)), ("isotropic sizes", lambda: tv.isotropic(ys * 1e200, 1, 1))]:
    try:
        f()
        print(tag, "no error")
    except (TypeError, ValueError) as e:
        print(tag, type(e).__name__, e)


def late():
    """The memory each kernel says it needs, over a set bound: how many calls were refused after they had started, and whether each kernel ran."""
    import _algos, _skltree
    call, ran, refused = _algos.call, set(), 0

    class Watched:
        @staticmethod
        def call(area, kernel, arrays, numbers):
            nonlocal refused
            _algos.room(area, kernel, [0 if a is None else a.size for a in arrays], numbers)
            try:
                got = call(area, kernel, arrays, numbers)
            except MemoryError:
                refused += 1
                raise
            ran.add(kernel)
            return got

    wide = lambda *shape: (np.arange(np.prod(shape)) * 7919 % 10007 * 2.0**-30 + 2.0**40 * (np.arange(np.prod(shape)) % 3)).reshape(shape)
    tv._algos = Watched
    _skltree._test_bound(400 * 2**20)
    try:
        for f in (lambda: tv.anisotropic(wide(120000), 3), lambda: tv.anisotropic(wide(120000), np.ones(119999)), lambda: tv.path(wide(40000)),
                  lambda: tv.anisotropic(wide(200, 220), 1), lambda: tv.anisotropic(wide(200, 200), np.ones((2, 200, 200))), lambda: tv.anisotropic(wide(140, 140), np.ones((4, 140, 140)), True),
                  lambda: tv.anisotropic(wide(32, 32, 32), np.ones((3, 32, 32, 32))), lambda: tv.isotropic(wide(400, 400), 1, 0, 2), lambda: tv.isotropic(wide(1, 120000), 1, 0, 2),
                  lambda: tv.isotropic(wide(120000, 1), 1, 0, 2), lambda: tv.anisotropic(np.zeros((3000, 3000)), 1)):
            # (after a call this small the large instance is given up, so that the next has no free memory that hides a mistake)
            tv.anisotropic([1, 2], 1)
            try:
                f()
            except MemoryError:
                pass
    finally:
        _skltree._test_bound(None)
        tv._algos = _algos
    return refused, sorted(ran)


print("refused after the start, and what ran:", *late())

# a signal has one axis, so one weight in a row is a number
for y in ([1.0, 2.0, 9.0, 8.0], [1.0, 5.0], [3.0], []):
    print("one axis", tv.anisotropic(y, [1.0])[0].tolist(), tv.anisotropic(y, 1.0)[0].tolist())
