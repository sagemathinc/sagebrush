# The measures of a clustering of sklearn.metrics (lib/_packs/metrics_cluster_metrics.py, engine/algo-metrics-cluster-metrics).
# The first part prints what scikit-learn 1.9.1 prints: the .expected file was made by running this file with it.
# The rows after "exact:" hold where scikit-learn's don't: against exact fractions, or a refusal in words; all must be True.
import math, random, warnings
from fractions import Fraction
import numpy as np
try:
    import _packs.metrics_cluster_metrics as M
    C = M
except ImportError:
    from sklearn import metrics as M
    from sklearn.metrics import cluster as C

r = random.Random(3)
warnings.simplefilter("always")


def text(v):
    if isinstance(v, tuple):
        return "(" + ", ".join(map(text, v)) + ")"
    if isinstance(v, np.ndarray):
        return f"{v.dtype.name}{list(v.shape)} " + " ".join(text(x) for x in v.reshape(-1)[:6].tolist())
    if type(v) is float:
        return "0" if abs(v) < 1e-13 else f"{v:.10g}"
    return f"{type(v).__name__} {v}"


def show(tag, f, *args, digits=None, **options):
    with warnings.catch_warnings(record=True) as said:
        warnings.simplefilter("always")
        try:
            v = f(*args, **options)
            got = text(v) if digits is None else f"{v.dtype.name} " + " ".join(f"{x:.{digits}f}" for x in v[:6].tolist())
        except Exception as e:
            got = f"{type(e).__name__}: {str(e).splitlines()[0]}"
    print(tag, "|", got, *(f"| {w.category.__name__}: {str(w.message)[:60]}" for w in said))


# ---- from the data
inner = [M.silhouette_samples, M.silhouette_score, M.calinski_harabasz_score, M.davies_bouldin_score]
X = np.array([[r.gauss(0, 1) + 3 * (i % 3), r.gauss(0, 1) - i % 3] for i in range(60)])
y = [i % 3 if r.random() < 0.9 else 3 for i in range(60)]
wide = np.zeros((120, 4))
wide[::2, ::2] = X
fixed = X.copy()
fixed.flags.writeable = False
for name, x, l in [("lists", X.tolist(), y), ("strided", wide[::2, ::2], np.array(y)), ("Fortran", np.asfortranarray(X), np.array(y, dtype=np.uint8)),
                   ("read-only", fixed, [f"c{v}" for v in y]), ("integers", np.rint(X).astype(np.int64), np.array(y) / 2),
                   ("labels far apart", X, np.array(y) * 10**12 - 5), ("int8", X, (np.array(y) * 80 - 120).astype(np.int8)), ("a column", X, np.array(y)[:, None])]:
    for f in inner:
        show(f"{name}: {f.__name__}", f, x, l)
show("float32", M.silhouette_samples, X.astype(np.float32), y, digits=5)
for m in ("l1", "sqeuclidean", "cosine", "chebyshev", "seuclidean", "canberra"):
    show(m, M.silhouette_samples, X, y, metric=m)
show("minkowski", M.silhouette_samples, X, y, metric="minkowski", p=3)
show("a function", M.silhouette_samples, X[:12], y[:12], metric=lambda a, b: float(abs(a - b).max()))
for o in ({}, {"squared": True}, {"squared": False, "copy": False}, {"missing_values": 0}, {"missing_values": 0, "squared": True}, {"missing_values": 99, "squared": True}, {"missing_values": math.nan, "squared": True}, {"other": 1}):
    show(f"nan_euclidean {o}", M.silhouette_samples, np.column_stack([np.rint(X[:20]), np.ones(20)]), y[:20], metric="nan_euclidean", **o)
show("nan_euclidean, squared", M.silhouette_score, [[0], [1], [5], [6]], [0, 0, 1, 1], metric="nan_euclidean", squared=True)
# (a mark that is no float32: Python's number is found among float32 points, NumPy's float64 isn't)
E = [[-999.9, 1], [4, 1], [2, 5], [2, 6]]
for t in ("float32", "float64", "int64"):
    for m in (-999.9, np.float64(-999.9), np.float32(-999.9), -999):
        show(f"nan_euclidean, {t}, {type(m).__name__} {m:.6g}", M.silhouette_samples, np.array(E).astype(t), [0, 0, 1, 1], digits=5, metric="nan_euclidean", missing_values=m)
# (six digits: scikit-learn's mean of float32 numbers has no more)
score = lambda *a, **k: round(M.silhouette_score(*a, **k), 6)
show("nan_euclidean, float32", score, np.float32(E), [0, 0, 1, 1], metric="nan_euclidean", missing_values=-999.9)
show("nan_euclidean, a sample", score, np.float32(E * 3), [0, 0, 1, 1] * 3, metric="nan_euclidean", missing_values=-999.9, sample_size=8, random_state=1)
D = np.array([[math.dist(a, b) for b in X.tolist()] for a in X.tolist()])
show("distances", M.silhouette_samples, D, y, metric="precomputed")
show("almost 0 on the diagonal", M.silhouette_score, D + 1e-14 * np.eye(60), y, metric="precomputed")
show("not 0 on the diagonal", M.silhouette_score, D + np.eye(60), y, metric="precomputed")
show("a sample", M.silhouette_score, X, y, sample_size=30, random_state=5)
show("a sample of distances", M.silhouette_score, D, y, metric="precomputed", sample_size=30, random_state=5)
show("a point alone", M.silhouette_samples, [[0.0], [1.0], [5.0]], [0, 0, 1])
G = [[0.0, 0], [0, 1], [5, 5], [5, 6]]
for name, x, l in [("no rows", np.empty((0, 2)), []), ("one row", G[:1], [0]), ("one cluster", G, [1] * 4), ("each its own", G, range(4)), ("NaN", [[math.nan, 1]] * 4, [0, 0, 1, 1]),
                   ("infinity", [[math.inf, 1]] * 4, [0, 0, 1, 1]), ("lengths", G, [0, 1]), ("one dimension", [1.0, 2, 3], [0, 0, 1]), ("text", [["a"]] * 4, [0, 0, 1, 1]), ("NaN label", G, [math.nan, 0, 1, 1]), ("None", None, [0])]:
    show(f"{name}: {inner[2].__name__}", inner[2], x, l)
show("each its own", M.silhouette_samples, G, range(4))
show("sample_size", M.silhouette_score, G, [0, 0, 1, 1], sample_size=0)

# ---- the agreement of two clusterings
outer = [M.rand_score, M.adjusted_rand_score, M.fowlkes_mallows_score, M.mutual_info_score, M.homogeneity_completeness_v_measure, M.normalized_mutual_info_score,
         M.adjusted_mutual_info_score, C.pair_confusion_matrix]
a = [r.randrange(5) for _ in range(400)]
b = [v if r.random() < 0.5 else r.randrange(7) for v in a]
for name, p, q in [("400 labels", a, b), ("text", [f"k{v}" for v in a], np.array(b, dtype=np.uint8)), ("equal", a, a), ("one cluster", [0] * 4, [0, 0, 1, 1]), ("empty", [], []), ("halves", [0.5, 0.5, 1, 2], [0, 0, 1, 1]),
                   ("NaN", [math.nan, 1], [0, 1]), ("NaN among objects", np.array([1, 1, math.nan, math.nan], dtype=object), [0, 0, 1, 1]), ("lengths", [0, 1], [0]), ("2-D", [[0], [1]], [0, 1]), ("None", None, [0])]:
    for f in outer:
        show(f"{name}: {f.__name__}", f, p, q)
for m in ("min", "max", "geometric"):
    show(m, M.normalized_mutual_info_score, a, b, average_method=m)
    show(m, M.adjusted_mutual_info_score, a, b, average_method=m)
show("beta", M.v_measure_score, a, b, beta=0.25)
show("beta", M.v_measure_score, a, b, beta=-1)
show("table", C.contingency_matrix, ["b", "a", "b"], [7, 7, -1])
show("table, eps", C.contingency_matrix, [0, 1, 1], [0, 0, 1], eps=0.5, dtype=np.float32)
show("from a table", M.mutual_info_score, None, None, contingency=[[2, 0, 1], [0, 0, 0], [1, 0, 5]])
show("expected", C.expected_mutual_information, np.array([[20, 5, 3], [1, 30, 9]]), 68)
print("exact:")


# ---- where scikit-learn loses digits or has another value
def refused(f, *args, error=ValueError, **options):
    try:
        f(*args, **options)
    except error as e:
        return bool(str(e))
    return False


def calinski(X, y):
    P, k = [[Fraction(v) for v in row] for row in X.tolist()], sorted(set(y))
    mean = lambda Q: [sum(c) / len(Q) for c in zip(*Q)]
    square = lambda p, q: sum((u - v)**2 for u, v in zip(p, q))
    parts = [[p for p, l in zip(P, y) if l == c] for c in k]
    between = sum(len(Q) * square(mean(Q), mean(P)) for Q in parts)
    within = sum(square(p, mean(Q)) for Q in parts for p in Q)
    return float(between * (len(P) - len(k)) / (within * (len(k) - 1)))


# (first a call that needs its memory to the last part: 2048 clusters whose centroids differ in their 1000th bit)
k = 2048
near = np.zeros((3 * k, 1))
near[1::3, 0], near[2::3, 0] = np.arange(1, k + 1) * 1e-300, 1.0
print("equal to the last digit", M.calinski_harabasz_score(near, np.repeat(np.arange(k), 3)) == 0.0)
Q = np.rint(X * 1024) / 1024
print("far from the origin", all(abs(f(Q + 2.0**30, y) / f(Q, y) - 1) < 1e-13 for f in inner[1:]))
print("tiny numbers", all(abs(f(Q * 2.0**-500, y) / f(Q, y) - 1) < 1e-13 for f in inner[1:]))
print("Calinski-Harabasz", abs(M.calinski_harabasz_score(Q + 2.0**30, y) / calinski(Q, y) - 1) < 1e-13)
print("constant clusters", M.calinski_harabasz_score([[0.1]] * 3 + [[0.7]] * 3, [0] * 3 + [1] * 3) == 1.0)
print("agreement of chance", M.adjusted_mutual_info_score([0, 0, 1, 1], [0, 1, 2, 3], average_method="min") == 0.0)
print("beta 0, one cluster", M.v_measure_score([0] * 4, [0, 0, 1, 1], beta=0) == 0.0)
print("not defined", refused(M.silhouette_samples, [[1.0, 1], [1, 2], [2, 1], [3, 4]], [0, 0, 1, 1], metric="correlation"))
print("not a distance", refused(M.silhouette_samples, G, [0, 0, 1, 1], metric=lambda a, b: 1.0))
print("half a point", refused(M.mutual_info_score, None, None, contingency=[[0.5, 1], [1, 2]]))
print("too many points", refused(M.mutual_info_score, None, None, contingency=[[2**31, 1], [1, 2]]))
print("no room for all distances", refused(M.silhouette_samples, np.zeros((60000, 1)), np.arange(60000) % 2, metric="chebyshev", error=MemoryError))
