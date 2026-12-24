"""Complex vectors in scipy.spatial.distance, and directed_hausdorff without a nearest point."""
import warnings
import numpy as np
from scipy.spatial import distance as d

warnings.simplefilter("ignore")


def show(name, f):
    try:
        r = f()
        print(name, type(r).__name__, np.round(r, 9).tolist() if not isinstance(r, tuple) else r)
    except Exception as e:
        print(name, type(e).__name__, e)


u, v, x = np.array([1 + 2j, 3, -1j]), np.array([2, 1 - 1j, 4 + 1j]), np.array([1., 5, 2])
show("sqeuclidean", lambda: d.sqeuclidean(u, v))
show("sqeuclidean complex64", lambda: d.sqeuclidean(u.astype("c8"), v.astype("c8")))
show("sqeuclidean and real", lambda: d.sqeuclidean(u, x))
show("sqeuclidean real and", lambda: d.sqeuclidean(x, u))
show("sqeuclidean weights", lambda: d.sqeuclidean(u, v, [1, 2, 3]))
show("sqeuclidean rows", lambda: d.sqeuclidean(np.array([u, v]), np.array([v, x])))
show("sqeuclidean real", lambda: d.sqeuclidean(x, [1, 2, 3]))
show("euclidean", lambda: d.euclidean(u, v))
A, R = np.array([u, v, 2 * u]), np.array([x, 2 * x])
for metric in ("euclidean", "sqeuclidean", "cityblock", "chebyshev", "minkowski", "canberra", "braycurtis", "hamming",
               "jaccard", "dice", "yule", "russellrao", "rogerstanimoto", "sokalsneath"):
    show("cdist " + metric, lambda: d.cdist(A, A, metric))
    show("cdist and real " + metric, lambda: d.cdist(R, A, metric))
    show("pdist " + metric, lambda: d.pdist(A, metric))
show("cdist sum", lambda: d.cdist(A, A, lambda p, q: abs(p - q).sum()))
show("cdist real", lambda: d.cdist(R, R))
show("cdist integers", lambda: d.cdist([[1, 2]], [[4, 6]]))
show("pdist cosine", lambda: d.pdist(R * [1, 2, 3] + [[0, 1, 0], [2, 0, 1]], "cosine"))

show("hausdorff overflow", lambda: d.directed_hausdorff([[1e170, 0]], [[0., 0]]))
show("hausdorff one overflows", lambda: d.directed_hausdorff([[0., 0], [1e170, 0]], [[0., 0]]))
show("hausdorff nan", lambda: d.directed_hausdorff([[np.nan, 0]], [[0., 0]]))
show("hausdorff nan and", lambda: d.directed_hausdorff([[0., 0], [np.nan, 0]], [[0., 1]]))
show("hausdorff to nothing", lambda: d.directed_hausdorff([[1., 2], [3, 4]], np.zeros((0, 2)))[0])
show("hausdorff from nothing", lambda: d.directed_hausdorff(np.zeros((0, 2)), [[1., 2]])[0])
show("hausdorff", lambda: d.directed_hausdorff([[1., 2], [3, 4], [0, 9]], [[1., 1], [2, 5]]))
