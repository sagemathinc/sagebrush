"""Distances with NaN, infinite and broadcast weights, empty features and mismatched lengths."""
import warnings

import numpy as np
from scipy.spatial import distance, geometric_slerp

warnings.simplefilter("ignore")
np.seterr(all="ignore")
nan, inf = np.nan, np.inf


def show(name, f):
    try:
        print(name, [round(float(x), 13) + 0. for x in np.ravel(f())])
    except Exception as e:
        print(name, type(e).__name__)


rows = {"zeros": [[0, 0, 0], [0, 0, 0]], "bits": [[0, 1, 0], [0, 0, 1], [1, 1, 0]], "real": [[0, 1.5, 2], [0, 2, 0]]}
for metric in ("braycurtis", "canberra", "chebyshev", "cityblock", "dice", "euclidean", "hamming", "jaccard", "minkowski",
               "rogerstanimoto", "russellrao", "sokalsneath", "sqeuclidean", "yule"):
    for key, x in rows.items():
        x = np.array(x)
        for w in ([nan, 1, 1], [1, nan, 1], [1, 1, nan], [inf, 1, 1], [0, 1, 2], [1, 1, 1]):
            show(f"{metric} {key} {w}", lambda: distance.pdist(x, metric, w=w))
            show(f"{metric} {key} {w} cdist", lambda: distance.cdist(x, x[:1], metric, w=w))

for metric in ("braycurtis", "canberra", "chebyshev", "cityblock", "correlation", "cosine", "dice", "euclidean", "hamming",
               "jaccard", "minkowski", "rogerstanimoto", "russellrao", "sokalsneath", "sqeuclidean", "yule"):
    f = getattr(distance, metric)
    for w in ([1], [2.5], [1, 2], []):
        w = np.array(w, float)
        show(f"{metric} broadcast {w}", lambda: distance.pdist(np.array(rows["real"]), f, w=w))
        show(f"{metric} broadcast {w} cdist", lambda: distance.cdist(np.array(rows["bits"]), np.array([[1, 1, 1]]), f, w=w))
        show(f"{metric} named {w}", lambda: distance.pdist(np.array(rows["real"]), metric, w=w))
    show(f"{metric} no features", lambda: distance.pdist(np.empty((2, 0)), f))
    show(f"{metric} no features cdist", lambda: distance.cdist(np.empty((2, 0)), np.empty((1, 0)), f))

for f in (distance.cosine, distance.correlation):
    for u, v in (([0], [1, 2]), ([1, 2], [0]), ([0, 0], [1, 2, 3]), ([0, 0], [1, 2]), ([3, 3], [1, 2])):
        show(f"{f.__name__} {u} {v}", lambda: f(u, v))
for a, b in (([nan, 0], [0, 1]), ([0, 1], [nan, 0]), ([inf, 0], [0, 1]), ([1, 0], [0, 1]), ([1, 1], [0, 1])):
    show(f"slerp {a} {b}", lambda: geometric_slerp(a, b, .5))
show("mahalanobis nan", lambda: distance.pdist([[0, 1], [2, nan], [3, 1], [5, 5]], "mahalanobis"))
