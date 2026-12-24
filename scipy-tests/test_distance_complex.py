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


def kind(name, f):
    try:
        r = f()
        print(name, getattr(r, "dtype", None), r)
    except Exception as e:
        print(name, type(e).__name__)


z = np.array([4096j], "c8")
for name, w in (("two", [1, 2]), ("three", [1, 2, 3]), ("complex", np.array([1j, 2])), ("one", [2]), ("negative", [-1])):
    kind("weights " + name, lambda: d.sqeuclidean(np.array([1j]), np.array([0j]), w=w))
for t in ("i1", "?", "f4", "f8", "c8"):
    kind("complex64 and " + t, lambda: d.sqeuclidean(z, np.array([1], t)))
kind("past the float32", lambda: d.sqeuclidean(np.array([2e20j], "c8"), np.array([1], "i1")))
kind("lists", lambda: d.sqeuclidean([1j], [0]))
kind("array and list", lambda: d.sqeuclidean(np.array([1j]), [2]))
kind("no dimensions", lambda: d.sqeuclidean(np.array(1j), np.array(1j)))
w = np.array([1j, 2])
for metric in ("euclidean", "sqeuclidean", "cityblock", "chebyshev", "canberra", "braycurtis", "minkowski", "hamming"):
    show("complex weights " + metric, lambda: d.pdist([[1, 2], [2, 3]], metric, w=w))
    show("complex weights cdist " + metric, lambda: d.cdist([[1, 2]], [[2, 3]], metric, w=w))
nan = np.nan
for name, u, v in (("overflow", [[1e170]], [[1.], [2], [3]]), ("nan", [[nan], [nan]], [[1.], [2], [3]]),
                   ("one nan", [[nan], [1], [5]], [[1.], [2], [3]]), ("nan in v", [[1.], [5]], [[nan], [2], [3]]),
                   ("all nan in v", [[1.], [5]], [[nan], [nan]]), ("two rows", [[1e170], [1]], [[1.], [2], [3]])):
    for seed in (0, 1, 7):
        show("hausdorff points %s %d" % (name, seed), lambda: d.directed_hausdorff(u, v, seed))
