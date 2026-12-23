"""Run with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1 to record stdout."""
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np
import scipy
from scipy.spatial import KDTree, cKDTree, distance

if scipy.__version__ != "0.0.sagebrush":
    assert sys.version_info[:3] == (3, 14, 10)
    assert (np.__version__, scipy.__version__) == ("2.5.1", "1.18.1")
warnings.simplefilter("ignore")
nan, inf = np.nan, np.inf


def row(name, case):
    try:
        print(name, repr(case()))
    except Exception as e:
        print(name, type(e).__name__, str(e))

# A missing value, or weights that are all zero, leave the angle undefined.
rows = np.array([[1., 2., 3., 4.], [2., nan, 1., 0.], [4., 3., 2., 1.], [2., 4., 6., 8.]])
for name in ("cosine", "correlation"):
    metric = getattr(distance, name)
    row(name, lambda: [float(metric(rows[0], y)) for y in rows])
    row(name, lambda: float(metric(rows[0], rows[1], w=[1, 0, 1, 1])))
    row(name, lambda: float(metric(rows[0], rows[2], w=np.zeros(4))))
    row(name, lambda: float(metric(rows[1].astype(np.float32), rows[0].astype(np.float32))))
    row(name, lambda: distance.pdist(rows, name).tolist())
    row(name, lambda: distance.cdist(rows[:2], rows, name).tolist())
    row(name, lambda: distance.pdist(rows, name, w=np.zeros(4)).tolist())

# The largest difference among the coordinates both rows have.
rows = np.array([[nan, 1., 5.], [0., 3., nan], [2., nan, 1.], [nan, nan, nan], [inf, 0., 1.]])
row("chebyshev", lambda: distance.pdist(rows, "chebyshev").tolist())
row("chebyshev", lambda: distance.cdist(rows[:2], rows, "chebyshev").tolist())
row("chebyshev", lambda: distance.pdist(rows, "chebyshev", w=[1, 0, 2]).tolist())
row("chebyshev", lambda: distance.pdist(rows, "minkowski", p=inf).tolist())
row("chebyshev", lambda: distance.pdist(np.empty((3, 0)), "chebyshev").tolist())
row("chebyshev", lambda: float(distance.chebyshev(rows[0], rows[1])))
row("chebyshev", lambda: float(distance.chebyshev(rows[1], rows[2])))
row("jensenshannon", lambda: distance.pdist([[nan, -1., 2.], [1., 1., 1.], [-1., nan, 2.]], "jensenshannon").tolist())

# Only the scalar function skips the undefined terms.
u, v = np.array([1., nan, 0., inf, 3.]), np.array([2., 1., 0., inf, -1.])
row("canberra", lambda: float(distance.canberra(u, v)))
row("canberra", lambda: float(distance.canberra(u, v, w=[1, 2, 3, 4, .5])))
row("canberra", lambda: float(distance.canberra(u[:3], v[:3])))
row("canberra", lambda: float(distance.canberra([nan, nan], [1, 2])))
row("canberra", lambda: distance.pdist([u, v], distance.canberra).tolist())
row("canberra", lambda: distance.pdist([u, v], "canberra").tolist())

# The scalar norms check their argument. pdist and cdist do not.
for bad in (nan, inf):
    u, v = np.array([1., bad, 3.]), np.array([2., 0., 5.])
    row("euclidean", lambda: float(distance.euclidean(u, v)))
    row("euclidean", lambda: float(distance.euclidean(u, v, w=[1, 2, 1])))
    for p in (1, 2, 3, inf):
        row("minkowski", lambda: float(distance.minkowski(u, v, p)))
    row("seuclidean", lambda: float(distance.seuclidean(u, v, [1, 2, 1])))
    row("euclidean", lambda: distance.pdist([u, v], distance.euclidean).tolist())
    row("euclidean", lambda: distance.pdist([u, v], "euclidean").tolist())
row("seuclidean", lambda: float(distance.seuclidean([1, 2], [1, 3], [0, 1])))
row("euclidean", lambda: float(distance.euclidean([1, 2], [4, 6])))

# Infinite and very large differences.
row("sqeuclidean", lambda: float(distance.sqeuclidean([1, inf, 2], [0, 0, 0])))
row("sqeuclidean", lambda: float(distance.sqeuclidean([1, inf, 2], [0, inf, 0])))
row("sqeuclidean", lambda: float(distance.sqeuclidean([1e200, 1], [0, 0])))
row("sqeuclidean", lambda: float(distance.sqeuclidean([1, 2, -inf], [0, 0, 0], w=[1, 2, 3])))
row("sqeuclidean", lambda: float(distance.sqeuclidean(np.r_[np.ones(39), inf], np.zeros(40))))
row("mahalanobis", lambda: float(distance.mahalanobis([1e200, 1], [0, 0], np.eye(2))))

# Zero variances, given and computed (the first column is constant).
rows = np.array([[1., 2., 3.], [1., 5., 3.], [2., 2., 4.], [1., 2., 3.]])
for variances in ([1, 0, 2], [0, 1, 1], [0, 0, 0]):
    row("seuclidean", lambda: distance.pdist(rows, "seuclidean", V=variances).tolist())
    row("seuclidean", lambda: distance.cdist(rows[:2], rows, "seuclidean", V=variances).tolist())
row("seuclidean", lambda: distance.pdist([[1, 2], [1, 3], [1, 5]], "seuclidean").tolist())

# Zero weights, some or all of them.
bits = np.array([[1, 0, 1, 0], [1, 1, 0, 0], [0, 0, 0, 0], [1, 0, 1, 1]], bool)
for name in ("dice", "hamming", "jaccard", "rogerstanimoto", "russellrao", "sokalsneath", "yule"):
    for w in ([0, 0, 0, 0], [0, 1, 0, 0], [1, 0, 0, 2]):
        row(name, lambda: distance.pdist(bits, name, w=w).tolist())
        row(name, lambda: distance.cdist(bits[:2], bits, name, w=w).tolist())
        row(name, lambda: float(getattr(distance, name)(bits[0], bits[3], w=w)))
    row(name, lambda: distance.pdist(np.empty((3, 0)), name).tolist())

# Weights whose products leave their integer type.
grid = np.array([[i, j] for i in range(4) for j in range(3)], float)
for cls in (KDTree, cKDTree):
    s, t = cls(grid), cls(grid[::2] + .25)
    for dtype, value in (("int8", 100), ("uint8", 200), ("int16", 30000), ("uint16", 60000),
                         ("int32", 2 * 10**9), ("uint32", 4 * 10**9), ("int64", 2**40), ("bool", 1)):
        a, b = np.full(12, value, dtype), np.full(6, value, dtype)
        row(dtype, lambda: float(s.count_neighbors(t, 1, weights=(a, b))))
        row(dtype, lambda: s.count_neighbors(t, [.5, 1, 2], weights=(a, b), cumulative=False).tolist())
        row(dtype, lambda: s.count_neighbors(s, [.5, 1, 2], weights=a).tolist())
        row(dtype, lambda: float(s.count_neighbors(t, 1, weights=(a, None))))
        row(dtype, lambda: float(s.count_neighbors(t, 1, weights=(None, b))))

# One float32 vector and one of another type. Sums of small integers are exact.
v = np.array([4, 0, 4, 0, 2, 2], np.float32)
for dtype in ("int8", "uint8", "int16", "int32", "int64", "float64", "float32"):
    u = np.array([0, 5, 5, 1, 0, 1], dtype)
    row(dtype, lambda: distance.correlation(u, v))
    row(dtype, lambda: distance.correlation(v, u))
    row(dtype, lambda: distance.cosine(u, v))
row("large", lambda: distance.correlation(np.array([0, 2e18, 2e18, 1, 0]), np.array([3e18, 0, 3e18, 0, 0], np.float32)))

# A complex first vector keeps its imaginary part; a negative or NaN divisor or weight.
row("complex", lambda: distance.canberra([3+4j, 0, 1j], [0., 1, 1]))
pair = np.array([[1., 2, 0, 4], [2., 0, 0, 1]])
row("seuclidean", lambda: distance.pdist(pair, "seuclidean", V=[-0.0, 1, 1, 1]).tolist())
row("seuclidean", lambda: distance.pdist(pair, "seuclidean", V=[-1., 1, 1, 1]).tolist())
row("seuclidean", lambda: distance.pdist(pair, "seuclidean", V=[-.1, 1, 1, 1]).tolist())
row("mahalanobis", lambda: distance.pdist(pair, "mahalanobis", VI=np.diag([-20., 1, 1, 1])).tolist())
row("chebyshev", lambda: distance.pdist(pair, "chebyshev", w=[1, np.nan, 1, 1]).tolist())
row("chebyshev", lambda: distance.pdist(pair, "chebyshev", w=[np.nan] * 4).tolist())

# uint64 beyond int64's range, larger minus smaller, so that nothing wraps in SciPy either.
high, low = [np.array(x, np.uint64) << np.uint64(62) for x in ([1, 3, 1], [0, 1, 1])]
for name in ("cityblock", "chebyshev", "euclidean", "cosine"):
    row("uint64", lambda: getattr(distance, name)(high[1:2], low[:1]))
row("uint64", lambda: distance.chebyshev(high, low))
row("uint64", lambda: distance.euclidean(high, low))
