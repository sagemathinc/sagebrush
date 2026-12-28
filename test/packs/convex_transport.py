# Optimal transport (engine/algo-convex-transport).  Under CPython with SciPy 1.18.1 the same lines come from SciPy and from
# plain NumPy: convex_transport.expected is that output.
import warnings
import numpy as np
from scipy.stats import energy_distance, wasserstein_distance, wasserstein_distance_nd
from scipy.optimize import linear_sum_assignment

try:
    import _algos, _skltree
    from _packs import convex_transport as T
except ImportError:
    T = None

r = np.random.default_rng(7)
inf, nan = np.inf, np.nan


def show(tag, f, *args):
    try:
        x = f(*args)
        print(tag, type(x).__name__, f"{x:.10g}")
    except (TypeError, ValueError) as e:
        print(tag, type(e).__name__, e)


# ---- scipy.stats
def weights(k, n):
    return [None, r.random(n), r.integers(1, 5, n), r.random(n).astype(np.float32), (r.random(n) * 1e-300).tolist()][k % 5]

for k in range(12):
    n, m = int(r.integers(1, 40)), int(r.integers(1, 40))
    x, y = r.normal(size=n) * 10.0 ** (k - 5), r.integers(-3, 4, m) if k % 3 else r.random(2 * m)[::2]
    if k == 4:
        x.setflags(write=False)
        y = y.tolist()
    for f in (wasserstein_distance, energy_distance):
        show(f"line {k} {f.__name__}", f, x, y, weights(k, n), weights(k // 2, m))
for k in range(10):
    n, m, d = int(r.integers(1, 13)), int(r.integers(1, 13)), 1 + k % 4
    x, y = r.random((n, d)), np.asfortranarray(r.random((m, d)))
    print("points", k, f"{wasserstein_distance_nd(x[:, ::-1], y, weights(k, n), weights(k // 2, m)):.6g}")
a, b = [[0, 2, 3], [1, 2, 5]], [[3, 2, 3], [4, 2, 5]]
for f, args in [(wasserstein_distance, q) for q in [
        ([], [1]), ([1], []), (1, 2), ([1, 2], [1, 2], [1]), ([1, 2], [1, 2], [1, -1]), ([1, 2], [1, 2], None, [0, 0]), ([1, 2], [1, 2], [inf, 1]),
        ([1, 2], [1, 2], [nan, 1]), ([1, 2], [1, 2], [5e-324, 5e-324]), ([nan, 1], [1]), ([inf, 1], [1, 2]), ([-inf, 1], [inf, 2]), (["a"], [1]),
        ([1e308, 1], [-1e308, 2]), ([1.7e308], [-1.7e308]), ([True, False], [True])]] + [(energy_distance, q) for q in [([], [1]), ([1], [2], [-1]), ([1e308, 1], [-1e308, 2])]] + [
        (wasserstein_distance_nd, q) for q in [
        (a, b), (a, b, [1, 3], [2, 1]), ([1, 2, 3], [4, 5]), ([1, 2, 3], [[4], [5]]), (a, [[1, 2]]), (a, [[1, 2]], [1]), (np.zeros((2, 2, 2)), a),
        (np.zeros((0, 2)), [[1, 2]]), (1, 2), (a, b, [1, -1]), (a, b, [0, 0]), ([[inf, 1], [1, 2]], [[1, 2]]), ([[inf, 1]], [[inf, 2]])]]:
    show(f.__name__, f, *args)
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    print(wasserstein_distance([inf, 1], [inf, 2]), [str(x.message) for x in w][:1])
# where SciPy has no number, or a wrong one: a point of weight 0 at infinity, lengths whose squares leave the range, and this
# problem's best plan (its cost is known from rational arithmetic; SciPy's is 4e-9 off)
print(*([wasserstein_distance([inf, 2], [1, 3], [0, 1]), energy_distance([inf, 2], [1, 3], [0, 1]), wasserstein_distance_nd([[inf, 1], [1, 2]], [[1, 2]], [0, 1]),
         wasserstein_distance_nd([[1e200, 0]], [[0, 0]]), wasserstein_distance_nd([[1e-200, 0]], [[0, 0]]), wasserstein_distance_nd([[nan, 1]], [[0, 0]]),
         wasserstein_distance_nd([[1e308, 1e308]], [[0, 0]])]
        if T else [1.0, 1.0, 0.0, 1e200, 1e-200, nan, 1e308 * 2 ** 0.5]))

# ---- linear_sum_assignment: by the kernel, and with ties (Python's search, SciPy's choice)
for k, c in enumerate([r.random((60, 60)), r.random((45, 90)), r.random((90, 45)) * 1e-200, r.integers(0, 10**7, (70, 70)), r.integers(0, 9, (50, 50)),
                       np.outer(np.arange(50.0), np.arange(50.0)) + r.random((50, 50)), np.repeat(r.random((30, 60)), 2, axis=0), np.full((41, 41), 0.5)]):
    for largest in (False, True):
        i, j = linear_sum_assignment(c, largest)
        print("assignment", k, i.dtype, j.dtype, i.tolist() == list(range(len(c))) or i.tolist(), j.tolist())
asked = [r.random((40, 40)), r.random((30, 50)), np.ones((40, 40)), np.tile(r.random((40, 20)), 2)]
if T:
    asked = [T.assignment(c, False) is not None for c in asked]
print("asked", *(asked if T else (True, True, False, False)))

# ---- memory: a call that is let in is never refused later.  Each runs under the least bound that lets it in, in a new instance
# (a call that fails gives up the one before).
class Tight:
    refused = 0

    def call(area, kernel, arrays, numbers):
        try:
            _algos.call(area, kernel, (), ())
        except SystemError:
            pass
        low, high = 1 << 16, 1 << 30
        while high - low > 1 << 15:
            bound = (low + high) // 2
            _skltree._test_bound(bound)
            try:
                _algos.room(area, kernel, [0 if q is None else q.size for q in arrays], numbers)
                high = bound
            except MemoryError:
                low = bound
        _skltree._test_bound(high)
        try:
            return _algos.call(area, kernel, arrays, numbers)
        except MemoryError:
            Tight.refused += 1
            raise
        finally:
            _skltree._test_bound(None)


if T:
    T._algos = Tight
    # (just above a power of 2: a list that doubles is at its largest)
    long, wide = r.random(133000), r.random((400, 700))
    for f in [lambda: T.energy_distance(long, long[:9], long, None), lambda: T.wasserstein_distance(long, long[:900], None, None),
              lambda: T.wasserstein_distance_nd(long[:1600].reshape(-1, 2), long[1000:3000].reshape(-1, 2), None, None),
              lambda: T.assignment(wide, False)]:
        try:
            f()
        except MemoryError:
            pass
print("refused after the start:", Tight.refused)

# equal measures with weights of other sums and at far places, and a mass that is almost nothing far away
far = [0, 1e18], [0, 0, 1e18], [3, 7], [1, 2, 7]
print("equal, far", float(wasserstein_distance(*far)), float(energy_distance(*far)), float(wasserstein_distance_nd([[0], [1e18]], [[0], [0], [1e18]], *far[2:])) + 0.0)
print("equal, thirds", float(wasserstein_distance([1e18, 3], [1e18, 3, 3], [1, 2], [3, 5, 1])), float(wasserstein_distance([1e18, 3], [1e18, 3], [1, 2], [1 / 4, 2 / 4])))
print("almost nothing", float(wasserstein_distance([-1e40, 0], [0], [1e-40, 1])))
