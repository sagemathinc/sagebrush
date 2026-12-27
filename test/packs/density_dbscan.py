# DBSCAN (engine/algo-density-dbscan) through its Python side, against scikit-learn 1.9.1's sklearn.cluster.dbscan, whose
# output is density_dbscan.expected (its set of metrics printed sorted, its InvalidParameterError by its own name).
import warnings
import numpy as np
from scipy import sparse
try:
    from _packs.density_dbscan import dbscan
except ImportError:
    from sklearn.cluster import dbscan


def mark(a):
    return int(((a + 2) * (np.arange(len(a)) * 7919 % 104729 + 1)).sum())


def show(tag, *a, **k):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            core, labels = dbscan(*a, **k)
        except Exception as e:
            print(tag, type(e).__name__, str(e)[:150].replace("\n", " ").strip())
            return
    text = [mark(core), mark(labels)] if len(labels) > 12 else core.tolist()
    print(tag, text, labels[:12].tolist(), len(core), labels.max(), core.dtype, labels.dtype, *(str(x.message) for x in w))


r = np.random.default_rng(1)
centres = r.uniform(-9, 9, size=(8, 20))
def points(n, d):
    return centres[r.integers(0, 8, size=n), :d] + r.normal(size=(n, d))

# the example of the documentation; the grid, the tree and brute force; metrics; layouts and types
E1 = [[1, 2], [2, 2], [2, 3], [8, 7], [8, 8], [25, 80]]
show("example", E1, eps=3, min_samples=2)
for n, d, eps in ((5000, 2, .2), (4000, 3, .5), (1500, 6, 1.6), (500, 20, 4.8), (60, 2, 1.), (1500, 1, .002)):
    X = points(n, d)
    show(f"{n}x{d}", X, eps)
    show("whole weights", X, eps, min_samples=9, sample_weight=r.integers(-1, 5, size=n))
    show("real weights", X, eps, min_samples=9, sample_weight=r.uniform(-.2, 3, size=n))
X = points(250, 3)
for m, eps in (("l1", 1.8), ("cityblock", 1.6), ("chebyshev", .8), ("sqeuclidean", 1.2), ("cosine", .01), ("canberra", .3), ("correlation", .01)):
    show(m, X, eps, metric=m)
for p in (1, 1.5, 3, .5):
    show(f"p={p}", X, 1.2 if p > 1 else 4., p=p)
for m in ("jaccard", "dice", "rogerstanimoto", "russellrao", "sokalsneath", "yule"):
    show(m, X[:, :3] > 1, .3, metric=m, algorithm="brute")
show("hamming", np.rint(X), .4, metric="hamming")
show("both signs", X - X.mean(axis=0), .3, metric="braycurtis")
show("zero vectors", X[:, :3] > 3, .4, min_samples=1, metric="russellrao", algorithm="brute")
show("weighted p", X, .8, p=3, metric_params={"w": [1., .5, 2.]}, algorithm="brute")
show("haversine", X[:, :2] / 9, .05, metric="haversine")
show("callable", X[:90], 1.2, metric=lambda a, b: np.abs(a - b).max())
show("mahalanobis", X, 1.1, metric="mahalanobis", metric_params={"VI": np.diag([1., .5, 2.])}, algorithm="brute")
view = np.repeat(np.repeat(X, 2, 0), 3, 1)[::2, ::3]
view.flags.writeable = False
for tag, x in (("float32", X.astype(np.float32)), ("whole", np.rint(X).astype(int)), ("fortran", np.asfortranarray(X)), ("view", view), ("list", X.tolist()), ("one", X[:1])):
    show(tag, x, 1.1)
# distances equal to eps: rounded sums of squares are compared, as scikit-learn's kd_tree has it
show("tie", [[0, 0], [.6, .8]], 1, min_samples=2)
grid = np.stack(np.meshgrid(np.arange(12), np.arange(12)), -1).reshape(-1, 2) * .1
for eps in (.1, .2, .30000000000000004):
    show(f"lattice {eps}", grid, eps, algorithm="kd_tree")
# given distances: a matrix, float32 (0.1 is within 0.1), rounded differently both ways, a point far from itself, lists
D = np.sqrt(((X[:, None] - X[None]) ** 2).sum(-1))
show("matrix", D, 1.1, metric="precomputed")
show("float32 matrix", np.float32([[0, .1], [.1, 0]]), .1, min_samples=2, metric="precomputed")
show("rounded matrix", D * (1 + 1e-15 * np.triu(np.ones(D.shape))) + 1e-17, 1.1, metric="precomputed")
F = D.copy()
np.fill_diagonal(F, np.arange(250) % 3)
show("far from itself", F, 1.1, metric="precomputed", sample_weight=np.arange(250) % 4)
S = sparse.csr_matrix(np.where(D < 1.5, D, 0))
show("lists", S, 1.1, metric="precomputed")
show("lists by columns", S.tocsc(), 1.1, metric="precomputed")
show("sparse points", sparse.csr_matrix(np.where(abs(X) > 1, X, 0)), 1.6, metric="l1")
# large thresholds; wrong arguments
show("min_samples", E1, 3, min_samples=10**20)
show("beyond float64", E1, 3, min_samples=10**400)
show("huge weights", E1, 3, min_samples=5 * 10**9, sample_weight=[5e9, 1, 1, 2**31, 2**31, 0])
# (the exact sum of ten doubles 0.1 is above 1; added one by one they give less)
show("ten tenths", np.zeros((10, 1)), 1, min_samples=1, sample_weight=[.1] * 10)
show("just below", E1, 3, min_samples=5 * 10**9, sample_weight=[4999999997., 1, 1, 2**31, 2**31, 0])
for k in ({"eps": 0}, {"eps": float("nan")}, {"min_samples": 2.}, {"p": -1}, {"leaf_size": 0}, {"n_jobs": 1.5}, {"sample_weight": [1, 2]}, {"sample_weight": [0] * 6},
          {"sample_weight": [float("nan")] * 6}, {"metric": "precomputed"}, {"metric": "cosine", "algorithm": "kd_tree"}, {"p": .5, "algorithm": "ball_tree"}):
    show(f"{k}", E1, **k)
for x in ([], [[]], [1, 2], 3, np.zeros((0, 2)), np.zeros((2, 2, 2)), [[float("nan"), 1]], [[float("inf"), 1]], [[1j, 1]], [["1", "2"]]):
    show(repr(x).replace("\n", ""), x)
show("negative", -D, 1, metric="precomputed")
# whole numbers of both signs, by Bray and Curtis: scikit-learn divides by the sum of |x + y| in a search without a tree, which
# "auto" makes for fewer than 12 points or more than 15 columns, and else, as for floats, by that of |x| + |y|
E2 = [[2, 2], [-1, 2]]
for tag, x in (("whole", E2), ("floats", np.array(E2, float)), ("objects", np.array(E2, object)), ("booleans", np.array(E2) > 0)):
    for a in ("auto", "brute", "ball_tree"):
        show(f"Bray-Curtis, {tag}, {a}", x, .55, min_samples=2, metric="braycurtis", algorithm=a)
for n, d in ((11, 3), (12, 3), (60, 3), (60, 15), (60, 16)):
    x = r.integers(-3, 4, size=(n, d))
    x[1] = -x[0]
    x[3] = x[4] = 0
    show(f"Bray-Curtis, {n}x{d}", x, .5, min_samples=2, metric="braycurtis")
    show(f"Bray-Curtis, {n}x{d} brute", x, .5, min_samples=2, metric="braycurtis", algorithm="brute")
# the options of nan_euclidean
x = r.integers(0, 4, size=(30, 3))
x[5] = 1
for o in ({"squared": True}, {"squared": False}, {"copy": False}, {"missing_values": 1}, {"missing_values": 1, "squared": True}, {"missing_values": 9, "squared": True}, {"missing_values": float("nan"), "squared": True}):
    show(f"nan_euclidean {o}", x, 1.3, min_samples=4, metric="nan_euclidean", metric_params=o)
    show(f"nan_euclidean {o}, alone", x[:9], .5, min_samples=1, metric="nan_euclidean", metric_params=o)
show("nan_euclidean, squared", [[0.], [.6]], min_samples=2, metric="nan_euclidean", metric_params={"squared": True})
# (a mark that is no float32: Python's number is found among float32 points, NumPy's float64 isn't)
E3 = [[-999.9, 1], [4, 1], [2, 5], [2, 6]]
for t in ("float32", "float64", "int64"):
    for m in (-999.9, np.float64(-999.9), np.float32(-999.9), -999):
        show(f"nan_euclidean, {t}, {type(m).__name__} {m:.6g}", np.array(E3).astype(t), min_samples=2, metric="nan_euclidean", metric_params={"missing_values": m})
show("nan_euclidean, two float32", np.float32(E3[:2]), min_samples=2, metric="nan_euclidean", metric_params={"missing_values": -999.9})
show("nan_euclidean, all missing", np.float32([[.1, .1], [.1, 1], [2, 1]]), min_samples=1, metric="nan_euclidean", metric_params={"missing_values": .1})
# a radius that is 0 in float32; complex weights
show("float32 matrix, 1e-50", np.float32([[0, 1], [1, 0]]), 1e-50, min_samples=1, metric="precomputed")
show("complex weights", [[0], [1]], min_samples=2, sample_weight=np.array([1 + 2j, 2]))
# (these rows are ours: scikit-learn 1.9.1 has the first, with two warnings of NumPy's; it finds the next two points near by brute
# force, not with a tree; and it has noise in the others, where the square of a distance is negative)
show("float32 matrix, 1e50", np.float32([[0, 1], [1, 0]]), 1e50, min_samples=1, metric="precomputed")
show("float32 points", np.float32([[0], [.1]]), .1, min_samples=2)
for big in (1e13, 1e30):
    show(f"indefinite VI, {big}", [[0, 0], [0, 1]], min_samples=2, metric="mahalanobis", metric_params={"VI": [[big, 0], [0, -1]]})
show("indefinite VI, 1e-13", [[0, 0], [1, -1]], min_samples=2, metric="mahalanobis", metric_params={"VI": [[1, 1], [1, 1 - 1e-13]]})
# weights with a large p (0.5**2000 is 0 in float64); what defines no distance (these rows are ours: scikit-learn 1.9.1 finds
# all three near in the first, none in the second, and labels for the last two)
show("weights, p=2000", [[0], [.5], [.55]], .1, min_samples=2, p=2000, metric_params={"w": [1]})
show("weights, p=2000, far", [[0], [30]], 100, min_samples=2, p=2000, metric_params={"w": [1]})
show("weights, p=inf", E1, 3, metric_params={"p": float("inf"), "w": [1, 1]})
show("indefinite VI", E1, 3, metric="mahalanobis", metric_params={"VI": [[1, 0], [0, -1]]})
show("negative V", E1, 3, metric="seuclidean", metric_params={"V": [1., -1.]})
