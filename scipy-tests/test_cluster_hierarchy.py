# scipy.cluster.hierarchy: every linkage method on points and on distances, with ties, the statistics and flat
# clusters of each tree (arrays by their hash: to the bit), and the errors. Pinned in test/test_cluster_hierarchy.expected.
import numpy as np, warnings
from scipy.cluster import hierarchy as H
from scipy.spatial.distance import pdist
def h(a): return hash(tuple(np.asarray(a, dtype=float).ravel().tolist())) % 10**9
rng = np.random.default_rng(1)
M = ["single", "complete", "average", "weighted", "centroid", "median", "ward"]
for trial in range(21):
    n, d = int(rng.integers(2, 60)), int(rng.integers(1, 4))
    X = rng.normal(size=(n, d)) if trial % 3 else rng.integers(0, 5, size=(n, d)).astype(float)
    Y = pdist(X)
    for m in M:
        Z = H.linkage(X, m); Z1 = H.linkage(Y, m)
        R = H.inconsistent(Z); c, cz = H.cophenet(Z, Y) if Y.any() and n > 2 else (0, H.cophenet(Z))
        print(trial, m, h(Z), h(Z1), h(R), h(H.inconsistent(Z, 4)), h(cz), round(float(c), 10), h(H.leaves_list(Z)), H.is_monotonic(Z), h(H.maxdists(Z)), h(H.maxinconsts(Z, R)), h(H.maxRstat(Z, R, 1)))
        print([h(H.fcluster(Z, t)) for t in (0.5, 0.8, 1.1)], [h(H.fcluster(Z, t, "distance")) for t in (0, 0.3, 1.0, 9)], [h(H.fcluster(Z, t, "maxclust")) for t in (1, 2, 5, n)], h(H.to_mlab_linkage(Z)), h(H.from_mlab_linkage(H.to_mlab_linkage(Z))), H.to_tree(Z).pre_order()[:5], H.correspond(Z, Y))
for trial in range(6):
    X = rng.normal(size=(40, 2)); Z = H.linkage(X, M[trial]); print("depth", [H.fcluster(Z, t, depth=d).tolist() for d in (1, 3, 4, 9) for t in (0.75, 1.15)], H.fclusterdata(X, 1.1, depth=3, method=M[trial]).tolist())
print(h(H.fclusterdata(X, 1.0)), H.fcluster(Z, 2, "maxclust").dtype, H.leaves_list(Z).dtype, H.num_obs_linkage(Z), H.is_isomorphic([1, 1, 2], [2, 2, 1]), H.is_isomorphic([1, 1, 2], [2, 1, 1]))
def t(f):
    try: print(f())
    except BaseException as e: print(type(e).__name__, str(e)[:150])
t(lambda: H.linkage(X, "x")); t(lambda: H.linkage([1.0, 2.0])); t(lambda: H.linkage([1.0, np.nan, 2])); t(lambda: H.linkage(np.zeros((2, 2, 2)))); t(lambda: H.linkage(X, "ward", "cityblock"))
t(lambda: H.fcluster(Z[:, :3], 1)); t(lambda: H.fcluster(Z, 1, "zz")); t(lambda: H.is_valid_linkage(Z[:, :3])); t(lambda: H.is_valid_linkage(Z)); t(lambda: H.is_valid_im(R)); t(lambda: H.inconsistent(Z, 1.5)); t(lambda: H.linkage(X, metric="cityblock").shape); t(lambda: H.linkage(X, metric="cosine").shape)
Zb = Z.copy(); Zb[0, 0] = -1; t(lambda: H.leaves_list(Zb)); t(lambda: H.to_tree(Zb)); t(lambda: H.maxRstat(Z, R, 5))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always"); H.linkage(np.array([[0, 1.0, 2], [1, 0, 3], [2, 3, 0]])); print(w[0].category.__name__, w[0].message)
