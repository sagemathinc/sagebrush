# HDBSCAN (engine/algo-density-hdbscan, lib/_packs/density_hdbscan.py) against scikit-learn 1.9.1: the first part of
# density_hdbscan.expected is what this program prints with that, the part after "ours" what we promise beyond it.
# Two things about the reference: edges of equal weight are sorted stably here, since scikit-learn's own sort leaves their
# order to the processor; and it ran with NumPy 2.3.5, as its search with an epsilon raises a TypeError with 2.5.1.
import warnings
import numpy as np
try:
    from _packs.density_hdbscan import fit
    OURS = True
except ImportError:
    from sklearn.cluster import HDBSCAN
    import sklearn.cluster._hdbscan.hdbscan as module
    OURS = False
    class Stable:
        def __getattr__(self, name):
            return getattr(np, name)
        def argsort(self, a):
            return np.argsort(a, kind="stable")
    module.np = Stable()
    def fit(X, **k):
        return HDBSCAN(copy=True, **k).fit(X)

r = np.random.default_rng(5)
# the first call has an instance with no more memory than the kernel's estimate; the points are copied twice in it
X = r.normal(size=(387, 300)) + 40 * (np.arange(387)[:, None] % 3)
X[0, 0] = np.nan
f = fit(X, alpha=2.0, min_samples=1)
print("memory", np.bincount(f.labels_ + 3).tolist())


def show(tag, X, cut=None, **k):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            f = fit(X, **k)
        except (ValueError, TypeError) as e:
            print(tag, "|", str(e).split("\n")[0])
            return
    p = f.probabilities_
    print(tag, "|", f.labels_.dtype, p.dtype, "".join("?!. abcdefghijklmnopqrstuvwxyz"[v + (3 if v < 0 else 4)] for v in f.labels_.tolist()),
          "%.9f" % np.nansum(p), "%.9f" % np.nansum(p * np.arange(len(p))), int(np.isnan(p).sum()), [str(x.message)[:52] for x in w if x.category is UserWarning])
    for name in ("centroids_", "medoids_"):
        if hasattr(f, name):
            print("  ", name, np.round(getattr(f, name), 9).tolist())
    if cut is not None:
        g = f.dbscan_clustering(*cut)
        print("   cut", g.dtype, g.tolist())


c = np.array([[0, 0], [6, 0], [0, 7], [9, 9]])
X = np.concatenate([p + r.normal(size=(16, 2)) * s for p, s in zip(c, (1, .6, 1.4, .8))])
D = np.sqrt(((X[:, None] - X[None]) ** 2).sum(axis=2))
show("defaults", X, cut=(1.1, 3))
show("every point its own", X, cut=(0.6, 1))
for a in ("brute", "kd_tree", "ball_tree"):
    show(a + ", alpha", X, algorithm=a, alpha=1.7, min_samples=4, min_cluster_size=3, cut=(0.7, 2))
for m in ("manhattan", "chebyshev", "infinity", "p", "braycurtis", "canberra", "cosine", "correlation", "sqeuclidean", "hamming"):
    Y = np.round(np.concatenate([X, X[:, ::-1] ** 2], axis=1)) if m == "hamming" else np.concatenate([X, X[:, ::-1] ** 2 / 9], axis=1)
    show(m, Y, metric=m, min_samples=1, min_cluster_size=4)
for p in (1, 1.5, 3, np.inf):
    show(f"minkowski {p}", X, metric="minkowski", metric_params={"p": p}, min_samples=2)
show("minkowski 0.5", X, metric="minkowski", metric_params={"p": 0.5}, min_samples=2, algorithm="brute")
show("minkowski 0.5", X, metric="minkowski", metric_params={"p": 0.5})
show("weights", X, metric="minkowski", metric_params={"p": 2, "w": np.array([1, 4.0])}, algorithm="brute", min_samples=1)
show("a function", X[::2], metric=lambda a, b, k: float(abs(a - b).max() * k), metric_params={"k": 2}, min_samples=2)
show("leaf", X, cluster_selection_method="leaf", min_cluster_size=3, min_samples=1)
show("two groups", X[:32], min_samples=1)
show("one group", X[:16], min_samples=1, min_cluster_size=4)
show("one group allowed", X[:16], allow_single_cluster=True, min_samples=1, min_cluster_size=9)
show("largest", X, max_cluster_size=17, min_samples=1)
show("epsilon", X, cluster_selection_epsilon=0.9, min_samples=1, min_cluster_size=3, cluster_selection_method="leaf")
show("centres", X, store_centers="both", min_samples=3)
show("medoids", X, store_centers="medoid", metric="manhattan", min_samples=3)
for s in 2, 9, 12:  # (the medoids are others without the memberships as weights)
    q = np.random.default_rng(s)
    show("weighted medoids", np.round(np.concatenate([q.normal(size=(9, 2)), q.normal(size=(9, 2)) + 9]), 2), min_samples=1, store_centers="medoid")
show("cosine of zeros", np.where(np.arange(64)[:, None] % 9 == 5, 0, X), metric="cosine", min_samples=1, min_cluster_size=3)
for k in range(8):
    show(f"brute, numbers {k}", X[k::4], algorithm="brute", min_samples=1, cut=(2.0, 1))
show("matrix", D, metric="precomputed", min_samples=3)
Y = np.where(D > 5, np.inf, D)
show("missing distances", Y, metric="precomputed", min_samples=2, min_cluster_size=4)
Y = D * (1 + 1e-13 * r.normal(size=D.shape))
show("rounded matrix", Y, metric="precomputed", min_samples=1)
Y = 1 - np.corrcoef(np.concatenate([X, X ** 2, np.sin(X)], axis=1))
show("correlations", Y, metric="precomputed", min_samples=4)
Y = X.copy()
Y[3] = np.nan, np.inf
Y[7, 1], Y[40, 0] = np.inf, np.nan
show("special rows", Y, min_samples=3, cut=(1.0, 1))
show("special rows, brute", Y, min_samples=3, metric="cosine", min_cluster_size=3)
Z = np.repeat(np.repeat(X, 2, axis=0), 3, axis=1)[::2, ::3]
Z.flags.writeable = False
for tag, A in ("list", X.tolist()), ("strided", Z), ("fortran", np.asfortranarray(X)), ("float32", X.astype(np.float32)), ("ints", np.round(X * 1000).astype(np.int64)):
    show(tag, A, min_samples=3)
Y = D.copy()
show("unchanged", Y, metric="precomputed")
print(np.array_equal(Y, D))
E = D.copy()
E[0, 1] += 1e-3
N = D.copy()
N[0, 1] = N[1, 0] = np.nan
for tag, A, k in [("empty", X[:0], {}), ("no columns", X[:, :0], {}), ("one row", X[:1], {}), ("few", X[:4], {}), ("two", X[:2], {"min_samples": 1}),
                  ("one usable", np.where(np.arange(64)[:, None] == 5, X, np.nan), {}), ("none usable", X * np.nan, {}), ("vector", X[:, 0], {}), ("cube", X[None], {}),
                  ("text", [["a", 1]], {}), ("complex", X * 1j, {}), ("asymmetric", E, {"metric": "precomputed"}), ("rectangle", D[:9], {"metric": "precomputed"}),
                  ("nan in matrix", N, {"metric": "precomputed"}), ("tree of a matrix", D, {"metric": "precomputed", "algorithm": "kd_tree"}),
                  ("centres of a matrix", D, {"metric": "precomputed", "store_centers": "both"}), ("ball of cosine", X, {"metric": "cosine", "algorithm": "ball_tree"}),
                  ("size", X, {"min_cluster_size": 1}), ("size", X, {"min_cluster_size": 5.0}), ("samples", X, {"min_samples": 0}), ("samples", X, {"min_samples": 65}), ("alpha", X, {"alpha": 0}),
                  ("epsilon", X, {"cluster_selection_epsilon": np.inf}), ("largest", X, {"max_cluster_size": 0}), ("single", X, {"allow_single_cluster": 1})]:
    if tag == "text" and OURS:  # (NumPy's words for it aren't ours)
        try:
            fit(A)
        except ValueError:
            print("text | could not convert string to float: 'a'")
        continue
    show(tag, A, **k)

print("ours")
if OURS:
    # equal weights: with merged=True the order of the rows changes nothing but the clusters' numbers
    Y = np.round(np.concatenate([c + 1.5 * r.normal(size=(4, 2)) for _ in range(30)]))
    def parts(f, order):
        return sorted(sorted(order[f.labels_ == k].tolist()) for k in range(f.labels_.max() + 1))
    order = r.permutation(len(Y))
    a, b = fit(Y, merged=True), fit(Y[order], merged=True)
    print(parts(a, np.arange(len(Y))) == parts(b, order), np.array_equal(a.probabilities_[order], b.probabilities_), a.labels_.max() + 1 > 1)
    print(parts(a, np.arange(len(Y))) == parts(fit(Y), np.arange(len(Y))))
    show("merged", [[6], [4], [4], [5]], merged=True, min_cluster_size=2)
    show("scikit-learn's order", [[6], [4], [4], [5]], min_cluster_size=2)
    # a matrix as float32 arithmetic makes it: asymmetric by 1e-8
    print(np.array_equal(fit(D * (1 + 1e-8 * np.triu(np.ones(D.shape))), metric="precomputed").labels_, fit(D).labels_))
    # rows with NaN or infinity stay out of the centres
    Y = X.copy()
    Y[0] = np.nan
    f, g = fit(Y, store_centers="both", min_samples=3), fit(Y[1:], store_centers="both", min_samples=3)
    print(np.array_equal(f.centroids_, g.centroids_), np.array_equal(f.medoids_, g.medoids_), f.labels_[0], np.array_equal(f.labels_[1:], g.labels_))
    # a matrix a rounding below 0, and off it on the diagonal, is as one without, and stays as it is
    A = np.concatenate([X, X[:3]])
    A = np.sqrt(((A[:, None] - A[None]) ** 2).sum(axis=2))
    Y = np.where(A == 0, -1e-16, A)
    Y[4, 4] = 1e-16
    Y.flags.writeable = False
    f, g = fit(Y, metric="precomputed", min_samples=1, min_cluster_size=2), fit(A, metric="precomputed", min_samples=1, min_cluster_size=2)
    print(np.array_equal(f.labels_, g.labels_), np.array_equal(f.probabilities_, g.probabilities_), Y.min() < 0)
    # what scikit-learn takes, and we can't give a right answer for
    for tag, A in ("diagonal", D + np.eye(64)), ("negative", D - 1), ("diagonal in small units", (D + np.eye(64)) * 1e-12), ("asymmetric in small units", E * 1e-12):
        show(tag, A, metric="precomputed")
    # far from the origin, and in units whose squares leave a float64's range
    for scale, shift in (1, 1e8), (2.0**-600, 0), (2.0**600, 0):
        print(np.array_equal(fit(X * scale + shift, algorithm="brute", min_samples=1).labels_, fit(X, min_samples=1).labels_))
    for k in {"metric": "jaccard"}, {"metric": "seuclidean"}:
        try:
            fit(X, **k)
        except NotImplementedError as e:
            print(e)
    # too large for the memory there is: said before the start
    import _skltree
    _skltree._test_bound(4 * 2**20)
    try:
        fit(np.zeros((100000, 2)))
    except MemoryError as e:
        print("HDBSCAN needs about" in str(e))
    _skltree._test_bound(None)
    print(fit(X).labels_.max())
