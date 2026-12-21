"""Run with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1 to record stdout."""
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np
import scipy
from scipy.spatial import distance

if scipy.__version__ != "0.0.sagebrush":
    assert sys.version_info[:3] == (3, 14, 10)
    assert (np.__version__, scipy.__version__) == ("2.5.1", "1.18.1")
warnings.simplefilter("ignore")


def row(case):
    try:
        print(repr(case()))
    except Exception as e:
        print(type(e).__name__, str(e))


# SciPy 1.18.1 docstring examples (non-graphical statements).

# directed_hausdorff
from scipy.spatial.distance import directed_hausdorff
u = np.array([(1.0, 0.0),
              (0.0, 1.0),
              (-1.0, 0.0),
              (0.0, -1.0)])
v = np.array([(2.0, 0.0),
              (0.0, 2.0),
              (-2.0, 0.0),
              (0.0, -4.0)])
row(lambda: directed_hausdorff(u, v)[0])
row(lambda: directed_hausdorff(v, u)[0])
row(lambda: max(directed_hausdorff(u, v)[0], directed_hausdorff(v, u)[0]))
row(lambda: directed_hausdorff(v, u)[1:])

# minkowski
row(lambda: distance.minkowski([1, 0, 0], [0, 1, 0], 1))
row(lambda: distance.minkowski([1, 0, 0], [0, 1, 0], 2))
row(lambda: distance.minkowski([1, 0, 0], [0, 1, 0], 3))
row(lambda: distance.minkowski([1, 1, 0], [0, 1, 0], 1))
row(lambda: distance.minkowski([1, 1, 0], [0, 1, 0], 2))
row(lambda: distance.minkowski([1, 1, 0], [0, 1, 0], 3))

# euclidean
row(lambda: distance.euclidean([1, 0, 0], [0, 1, 0]))
row(lambda: distance.euclidean([1, 1, 0], [0, 1, 0]))

# sqeuclidean
row(lambda: distance.sqeuclidean([1, 0, 0], [0, 1, 0]))
row(lambda: distance.sqeuclidean([1, 1, 0], [0, 1, 0]))

# correlation
from scipy.spatial.distance import correlation
row(lambda: correlation([1, 0, 1], [1, 1, 0]))
row(lambda: correlation([1, 0, 1], [1, 1, 0], w=[0.9, 0.1, 0.1]))
row(lambda: correlation([1, 0, 1], [1, 1, 0], centered=False))

# cosine
row(lambda: distance.cosine([1, 0, 0], [0, 1, 0]))
row(lambda: distance.cosine([100, 0, 0], [0, 1, 0]))
row(lambda: distance.cosine([1, 1, 0], [0, 1, 0]))

# hamming
row(lambda: distance.hamming([1, 0, 0], [0, 1, 0]))
row(lambda: distance.hamming([1, 0, 0], [1, 1, 0]))
row(lambda: distance.hamming([1, 0, 0], [2, 0, 0]))
row(lambda: distance.hamming([1, 0, 0], [3, 0, 0]))

# jaccard
row(lambda: distance.jaccard([1, 0, 0], [0, 1, 0]))
row(lambda: distance.jaccard([1, 0, 0, 0], [1, 1, 1, 0]))
row(lambda: distance.jaccard([1, 0, 0], [1, 0, 0]))
row(lambda: distance.jaccard([0, 0, 0], [0, 0, 0]))
row(lambda: distance.jaccard([1, 1, 0, 0], [1, 0, 1, 0], [31, 41, 59, 26]))

# seuclidean
row(lambda: distance.seuclidean([1, 0, 0], [0, 1, 0], [0.1, 0.1, 0.1]))
row(lambda: distance.seuclidean([1, 0, 0], [0, 1, 0], [1, 0.1, 0.1]))
row(lambda: distance.seuclidean([1, 0, 0], [0, 1, 0], [10, 0.1, 0.1]))

# cityblock
row(lambda: distance.cityblock([1, 0, 0], [0, 1, 0]))
row(lambda: distance.cityblock([1, 0, 0], [0, 2, 0]))
row(lambda: distance.cityblock([1, 0, 0], [1, 1, 0]))

# mahalanobis
iv = [[1, 0.5, 0.5], [0.5, 1, 0.5], [0.5, 0.5, 1]]
row(lambda: distance.mahalanobis([1, 0, 0], [0, 1, 0], iv))
row(lambda: distance.mahalanobis([0, 2, 0], [0, 1, 0], iv))
row(lambda: distance.mahalanobis([2, 0, 0], [0, 1, 0], iv))

# chebyshev
row(lambda: distance.chebyshev([1, 0, 0], [0, 1, 0]))
row(lambda: distance.chebyshev([1, 1, 0], [0, 1, 0]))

# braycurtis
row(lambda: distance.braycurtis([1, 0, 0], [0, 1, 0]))
row(lambda: distance.braycurtis([1, 1, 0], [0, 1, 0]))

# canberra
row(lambda: distance.canberra([1, 0, 0], [0, 1, 0]))
row(lambda: distance.canberra([1, 1, 0], [0, 1, 0]))

# jensenshannon
row(lambda: distance.jensenshannon([1.0, 0.0, 0.0], [0.0, 1.0, 0.0], 2.0))
row(lambda: distance.jensenshannon([1.0, 0.0], [0.5, 0.5]))
row(lambda: distance.jensenshannon([1.0, 0.0, 0.0], [1.0, 0.0, 0.0]))
a = np.array([[1, 2, 3, 4],
              [5, 6, 7, 8],
              [9, 10, 11, 12]])
b = np.array([[13, 14, 15, 16],
              [17, 18, 19, 20],
              [21, 22, 23, 24]])
row(lambda: distance.jensenshannon(a, b, axis=0))
row(lambda: distance.jensenshannon(a, b, axis=1))

# yule
row(lambda: distance.yule([1, 0, 0], [0, 1, 0]))
row(lambda: distance.yule([1, 1, 0], [0, 1, 0]))

# dice
row(lambda: distance.dice([1, 0, 0], [0, 1, 0]))
row(lambda: distance.dice([1, 0, 0], [1, 1, 0]))
row(lambda: distance.dice([1, 0, 0], [2, 0, 0]))

# rogerstanimoto
row(lambda: distance.rogerstanimoto([1, 0, 0], [0, 1, 0]))
row(lambda: distance.rogerstanimoto([1, 0, 0], [1, 1, 0]))
row(lambda: distance.rogerstanimoto([1, 0, 0], [2, 0, 0]))

# russellrao
row(lambda: distance.russellrao([1, 0, 0], [0, 1, 0]))
row(lambda: distance.russellrao([1, 0, 0], [1, 1, 0]))
row(lambda: distance.russellrao([1, 0, 0], [2, 0, 0]))

# sokalsneath
row(lambda: distance.sokalsneath([1, 0, 0], [0, 1, 0]))
row(lambda: distance.sokalsneath([1, 0, 0], [1, 1, 0]))
row(lambda: distance.sokalsneath([1, 0, 0], [2, 1, 0]))
row(lambda: distance.sokalsneath([1, 0, 0], [3, 1, 0]))

# pdist
from scipy.spatial.distance import pdist
x = np.array([[2, 0, 2], [2, 2, 3], [-2, 4, 5], [0, 1, 9], [2, 2, 4]])
row(lambda: pdist(x))
row(lambda: pdist(x, metric='minkowski', p=3.5))
row(lambda: pdist(x, metric='cityblock'))

# squareform
from scipy.spatial.distance import squareform
x = np.array([[2, 0, 2], [2, 2, 3], [-2, 4, 5], [0, 1, 9], [2, 2, 4]])
distvec = pdist(x)
row(lambda: distvec)
m = squareform(distvec)
row(lambda: m)
row(lambda: squareform(m))

# is_valid_dm
from scipy.spatial.distance import is_valid_dm
d = np.array([[0.0, 1.1, 1.2, 1.3],
              [1.1, 0.0, 1.0, 1.4],
              [1.2, 1.0, 0.0, 1.5],
              [1.3, 1.4, 1.5, 0.0]])
row(lambda: is_valid_dm(d))
row(lambda: is_valid_dm([[0, 2, 2], [2, 0, 2]]))
row(lambda: is_valid_dm([[0, 1, 1], [1, 2, 3], [1, 3, 0]]))
row(lambda: is_valid_dm([[0, 1, 3], [2, 0, 1], [3, 1, 0]]))

# is_valid_y
from scipy.spatial.distance import is_valid_y
v = [1.0, 1.2, 1.0, 0.5, 1.3, 0.9]
row(lambda: is_valid_y(v))
row(lambda: is_valid_y([1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7]))

# num_obs_dm
from scipy.spatial.distance import num_obs_dm
d = [[0, 100, 200], [100, 0, 150], [200, 150, 0]]
row(lambda: num_obs_dm(d))

# num_obs_y
from scipy.spatial.distance import num_obs_y
Y = [1, 2, 3.5, 7, 10, 4]
row(lambda: num_obs_y(Y))

# cdist
coords = [(35.0456, -85.2672),
          (35.1174, -89.9711),
          (35.9728, -83.9422),
          (36.1667, -86.7833)]
row(lambda: distance.cdist(coords, coords, 'euclidean'))
a = np.array([[0, 0, 0],
              [0, 0, 1],
              [0, 1, 0],
              [0, 1, 1],
              [1, 0, 0],
              [1, 0, 1],
              [1, 1, 0],
              [1, 1, 1]])
b = np.array([[ 0.1,  0.2,  0.4]])
row(lambda: distance.cdist(a, b, 'cityblock'))

# procrustes
from scipy.spatial import procrustes
a = np.array([[1, 3], [1, 2], [1, 1], [2, 1]], 'd')
b = np.array([[4, -2], [4, -4], [4, -6], [2, -6]], 'd')
mtx1, mtx2, disparity = procrustes(a, b)
row(lambda: round(disparity))

# minkowski_distance_p
from scipy.spatial import minkowski_distance_p
row(lambda: minkowski_distance_p([[0, 0], [0, 0]], [[1, 1], [0, 1]]))

# minkowski_distance
from scipy.spatial import minkowski_distance
row(lambda: minkowski_distance([[0, 0], [0, 0]], [[1, 1], [0, 1]]))

# distance_matrix
from scipy.spatial import distance_matrix
row(lambda: distance_matrix([[0,0],[0,1]], [[1,0],[1,1]]))


# Spatial tutorial, from the KDTree import through the grid for pcolormesh.
from scipy.spatial import KDTree
points = np.array([[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2],
                   [2, 0], [2, 1], [2, 2]])
tree = KDTree(points)
row(lambda: tree.query([0.1, 0.1]))
x = np.linspace(-0.5, 2.5, 31)
y = np.linspace(-0.5, 2.5, 33)
xx, yy = np.meshgrid(x, y)
xy = np.c_[xx.ravel(), yy.ravel()]
dx_half, dy_half = np.diff(x[:2])[0] / 2., np.diff(y[:2])[0] / 2.
x_edges = np.concatenate((x - dx_half, [x[-1] + dx_half]))
y_edges = np.concatenate((y - dy_half, [y[-1] + dy_half]))
row(lambda: (x_edges.shape, y_edges.shape, tree.query(xy)[1].reshape(33, 31).tolist()))

from scipy.spatial import cKDTree, geometric_slerp
from scipy.spatial.distance import cdist
start = np.array([1, 0])
end = np.array([0, 1])
row(lambda: geometric_slerp(start, end, np.linspace(0, 1, 4)))
row(lambda: geometric_slerp(start, -start, [0, .5, 1], tol=1.e-6))
row(lambda: geometric_slerp(start, start, [.2, .9]))
row(lambda: geometric_slerp([1, 0, 0], [0, 0, 1], .25))
row(lambda: geometric_slerp([1, 0, 0], [0, 0, 1], np.linspace(0, 1, 200))[[0, 100, 199]])
row(lambda: geometric_slerp([1, 0, 0], [0, 0, 1], np.linspace(0, 2, 400))[[0, 200, 399]])
row(lambda: procrustes(a, b)[:2])
row(lambda: distance_matrix([[0, 1], [1, 2]], points, p=1, threshold=1))
row(lambda: minkowski_distance_p(points, [1, 2], np.inf))
row(lambda: minkowski_distance(points, [1, 2], 3))

# Query examples. Seed the random examples for reproducible row data.
x, y = np.mgrid[0:5, 2:8]
tree = KDTree(np.c_[x.ravel(), y.ravel()])
for k in (1, [1], [2], 2, [1, 2]):
    row(lambda: tree.query([[0, 0], [2.2, 2.9]], k=k))
x, y = np.mgrid[0:5, 0:5]
tree = KDTree(np.c_[x.ravel(), y.ravel()])
row(lambda: sorted(tree.query_ball_point([2, 0], 1)))
row(lambda: tree.query_ball_point(([2, 0], [3, 3]), 1))
rng = np.random.default_rng(31)
p1, p2 = rng.random((15, 2)), rng.random((15, 2))
t1, t2 = KDTree(p1), KDTree(p2)
row(lambda: t1.query_ball_tree(t2, r=0.2))
row(lambda: sorted(KDTree(rng.random((20, 2))).query_pairs(r=0.2)))
t1, t2 = KDTree(p1[:5]), KDTree(p2[:5])
row(lambda: t1.count_neighbors(t2, 0.2))
row(lambda: sum(len(i) for i in t1.query_ball_tree(t2, r=0.2)))
row(lambda: t1.sparse_distance_matrix(t2, 0.3, output_type="dict"))
row(lambda: cdist(p1[:5], p2[:5]))

# Ties across splits, non-contiguous ranks, missing neighbours and box wrap.
for cls in (KDTree, cKDTree):
    t = cls(points)
    row(lambda: (t.n, t.m, t.leafsize, t.size, t.data, t.maxes, t.mins))
    row(lambda: t.query([1, 1]))
    row(lambda: t.query([[1, 1], [0, 0]], k=6))
    t = cls(points, leafsize=2, copy_data=True, balanced_tree=False, compact_nodes=False)
    row(lambda: (t.size, t.indices, t.query([1, 1], k=7)))
    row(lambda: t.query([1, 1], k=[4, 2, 1, 10], p=1, eps=0.1, workers=-1))
    row(lambda: t.query([1, 1], k=4, distance_upper_bound=1))
    q = np.array([[[0, 1], [0, 2]], [[1, 0], [1, 1]]])
    row(lambda: t.query(q, k=[1], p=np.inf))
    row(lambda: [(v.shape, str(v.dtype)) for v in t.query(q, k=1)])
    row(lambda: t.query_ball_point(q, [1, 1.5], return_length=True, workers=2))
    row(lambda: t.query_ball_point(q, 1, return_sorted=False))
    row(lambda: t.query_ball_point([1, 1], 1, p=1, eps=.1, return_sorted=True))
    row(lambda: t.query_ball_point([1, 1], 1, return_length=True))
    row(lambda: t.query_pairs(1., output_type="ndarray"))
    row(lambda: sorted(t.query_pairs(1., p=1)))
    row(lambda: t.query_ball_tree(t, 1, p=np.inf))
    row(lambda: t.count_neighbors(t, [2, 0, 1]))
    row(lambda: t.count_neighbors(t, [0, 1, 2], cumulative=False, weights=np.arange(9)))
    row(lambda: t.count_neighbors(t, 1, weights=(None, np.ones(9))))
    box = cls(points, leafsize=1, boxsize=[3, 4])
    row(lambda: box.query([-0.1, 4.2], k=5))
    row(lambda: box.query_ball_point([3, 0], 1, return_sorted=False))
    row(lambda: box.query_pairs(1, output_type="ndarray"))
    row(lambda: box.sparse_distance_matrix(box, 1, output_type="dict"))

data = np.array([[0., 0.], [1., 1.]])
shared, copied = KDTree(data), KDTree(data, copy_data=True)
data[0, 1] = 4
row(lambda: (shared.data[0], copied.data[0], shared.data.flags.writeable))
row(lambda: (tree.size, tree.indices, tree.query([2., 2.], k=12)))
row(lambda: tree.query([[2.3, 1.2], [3.4, .7]], p=3, k=4, eps=.25))
row(lambda: tree.query_pairs(1, eps=.1, output_type="ndarray"))

# Pin full precision, including differences between direct and pairwise reductions.
a = np.array([[.1, 2., 3.3, .7], [4., 1.5, .1, .2], [2.1, 0., .5, .7]])
b = np.array([[1., 1., .5, 0.], [2., 0., 1., .6]])
w = np.array([.4, .2, 0., 1.3])
bits = np.array([[True, False, True, False], [True, True, False, True], [False, True, True, False]])
for name in ("braycurtis", "canberra", "chebyshev", "cityblock", "correlation",
             "cosine", "euclidean", "minkowski", "sqeuclidean", "hamming", "jaccard",
             "dice", "rogerstanimoto", "russellrao", "sokalsneath", "yule"):
    fn = getattr(distance, name)
    z = bits if name in ("jaccard", "dice", "rogerstanimoto", "russellrao", "sokalsneath", "yule") else a
    print(name)
    row(lambda: fn(z[0], z[1], w=w))
    row(lambda: pdist(z, name, w=w).tolist())
    row(lambda: cdist(z[:2], z[1:], name).tolist())
    row(lambda: pdist(z, fn).tolist())

row(lambda: pdist(a, "mi", w=w, p=3.5).tolist())
row(lambda: distance.minkowski(a[0], a[1], p=3.5, w=w))
row(lambda: distance.minkowski(a[0], a[1], p=np.inf, w=w))
row(lambda: distance.jensenshannon(a, a[::-1], base=2, axis=1, keepdims=True))
row(lambda: pdist(a, "js").tolist())
row(lambda: cdist(a, b, "seuclidean").tolist())
row(lambda: pdist(a, "seuclidean", V=[1, 2, 3, 4]).tolist())
row(lambda: pdist(a[:, :2], "mahalanobis").tolist())
row(lambda: cdist(a, b, "mahalanobis", VI=np.eye(4)).tolist())
row(lambda: directed_hausdorff(points, points[::-1], rng=91))
row(lambda: directed_hausdorff(points, points[::-1], seed=91))
row(lambda: directed_hausdorff(a, b))
out = np.empty(3)
row(lambda: (pdist(a, "euclidean", out=out) is out, out.tolist()))
out = np.empty((3, 2))
row(lambda: (cdist(a, b, lambda x, y, s: s * abs(x-y).max(), s=2, out=out) is out, out))
row(lambda: squareform([2, 3, 4], force="tomatrix"))
row(lambda: squareform([[1, 3], [4, 5]], checks=False, force="tovector"))
row(lambda: is_valid_dm([[.01, 1], [1.01, 0]], tol=.02))
row(lambda: is_valid_y([1, 2], warning=True))

# SciPy 1.18.1 has neither kulczynski1 nor sokalmichener.
for name in ("kulczynski1", "sokalmichener"):
    row(lambda: hasattr(distance, name))
    row(lambda: getattr(distance, name, "absent"))
    row(lambda: pdist(bits, name))
    row(lambda: cdist(bits, bits, name))

for case in [
    lambda: pdist([1, 2]), lambda: cdist(a, [1]), lambda: cdist(a, points),
    lambda: pdist(a, "not-a-metric"), lambda: cdist(a, b, 42),
    lambda: pdist(a, out=np.zeros(2)), lambda: pdist(a, out=np.zeros(3, dtype=int)),
    lambda: pdist(a, w=[1]), lambda: pdist(a, w=[1, 2, 3, -1]),
    lambda: pdist(a, "mahalanobis"), lambda: pdist(a, "seuclidean", V=[2]),
    lambda: distance.minkowski([1], [2], p=0), lambda: distance.hamming([1], [1, 2]),
    lambda: distance.hamming([1], [1], w=[1, 2]), lambda: distance.cityblock(a, b),
    lambda: distance.sokalsneath([0], [0]), lambda: directed_hausdorff(a, points),
    lambda: squareform([1, 2]), lambda: squareform([[0, 2], [1, 0]]),
    lambda: squareform([[1, 2], [2, 1]]), lambda: squareform(points),
    lambda: is_valid_y([1, 2], throw=True, name="bad"), lambda: num_obs_y([[1]]),
    lambda: is_valid_dm([1], throw=True), lambda: num_obs_dm([1]),
    lambda: distance_matrix(a, points), lambda: procrustes(a, b),
    lambda: procrustes([[1]], [[2]]), lambda: geometric_slerp([1], [2], .5),
    lambda: geometric_slerp([1, 1], [0, 1], .5), lambda: geometric_slerp(start, end, [[1]]),
    lambda: KDTree([1]), lambda: KDTree(points, leafsize=0), lambda: KDTree(points, boxsize=2),
    lambda: KDTree([[-1]], boxsize=2), lambda: tree.query([1]),
    lambda: tree.query([1, 2], p=.5), lambda: tree.query([1, 2], workers=0),
    lambda: tree.query([1, 2], k=None), lambda: tree.query_pairs(1, output_type="list"),
    lambda: tree.query_ball_tree(KDTree(a), 1), lambda: tree.count_neighbors(tree, [[1]]),
    lambda: tree.count_neighbors(tree, [1, 0], cumulative=False),
    lambda: tree.count_neighbors(t, 1, weights=[1]),
    lambda: tree.sparse_distance_matrix(t, 1, output_type="bad")
]:
    row(case)

row(lambda: pdist(a, "euclidean", w=[[1, 1, 1, 1]]))
row(lambda: cdist(a, b, out=np.zeros((2, 3)).T))
row(lambda: pdist(a, "jensenshannon", base=2))
row(lambda: cdist(a, b, "correlation", centered=False))
row(lambda: directed_hausdorff(a, b, seed=1, rng=2))
row(lambda: directed_hausdorff(a, b, 2))
row(lambda: distance.euclidean(bits[0], bits[1]))
row(lambda: distance.sqeuclidean(bits[0], bits[1]))
row(lambda: distance.mahalanobis(a[0], a[1], np.eye(4)))
row(lambda: pdist(bits, "hamming", w=w))
row(lambda: cdist(bits, bits, distance.jaccard, w=w))
row(lambda: pdist(a, distance.seuclidean))
row(lambda: cdist(a, b, distance.minkowski, p=1, w=w))
wide = np.random.default_rng(14).random((2, 53))
row(lambda: distance.sqeuclidean(wide[0], wide[1]))
row(lambda: distance.correlation(wide[0], wide[1]))
row(lambda: distance.cosine(wide[0], wide[1]))
row(lambda: pdist(wide, "cosine").tolist())

# Approximate pair search can terminate the distance sum at the original
# radius, then compare that partial sum with the expanded radius.
cloud = np.random.default_rng(443).random((9, 3))
for periodic in (None, 1.):
    small = KDTree(cloud, leafsize=3, boxsize=periodic)
    for p in (1, 2, 3, np.inf):
        row(lambda: small.query_pairs(.32, p=p, eps=.15, output_type="ndarray"))
row(lambda: KDTree(cloud, leafsize=1).query_pairs(2., output_type="ndarray"))

# Registered callable metrics select a common row dtype before subtracting.
unsigned = np.array([[0], [1]], dtype=np.uint8)
row(lambda: pdist(unsigned, distance.euclidean).tolist())
row(lambda: cdist(unsigned[:1], unsigned[1:], distance.cityblock).tolist())
row(lambda: pdist(np.array([[0, 0], [1, 1]], np.float32), distance.euclidean).tolist())
row(lambda: cdist([[False]], [[True]], distance.euclidean).tolist())
row(lambda: pdist(bits, distance.sqeuclidean).tolist())
row(lambda: pdist(bits, distance.cityblock).tolist())
row(lambda: cdist([[True]], [[2]], distance.hamming).tolist())
row(lambda: cdist([[2]], [[True]], distance.hamming).tolist())
row(lambda: cdist(unsigned, bits[:, :1], lambda x, y: 10*int(x.dtype == np.uint8) + int(y.dtype == np.bool_)).tolist())

# Nonbinary entries distinguish scalar products, callable conversions and
# the named kernels, including weighted Dice and exact Hamming comparisons.
row(lambda: pdist([[0, 1], [2, 3]], distance.dice).tolist())
numeric = np.array([[2, 1, 0, 0], [3, 0, 4, 0]], dtype=np.uint8)
weights = np.array([1, 2, 3, 4])
for name in ("dice", "jaccard", "hamming", "rogerstanimoto", "russellrao", "sokalsneath", "yule"):
    fn = getattr(distance, name)
    row(lambda: (name, fn(*numeric), fn(*numeric, w=weights)))
    row(lambda: (pdist(numeric, fn).tolist(), pdist(numeric, name).tolist()))
    row(lambda: (cdist(numeric[:1], numeric[1:], fn, w=weights).tolist(),
                 cdist(numeric[:1], numeric[1:], name, w=weights).tolist()))
row(lambda: distance.sokalsneath(*np.array([[19, 0, 3], [20, 7, 0]], np.uint8)))
row(lambda: pdist([[1], [-1]], "dice").tolist())

# Box multiples, negative coordinates and exact periodic ties.
for cls in (KDTree, cKDTree):
    t = cls([[.025], [.075]], boxsize=.1)
    row(lambda: (t.query([1.]), t.query_ball_point([1.], .025)))
    outside = [[1.], [-1.], [.3], [-.3], [1.025]]
    row(lambda: tuple(a.tolist() for a in t.query(outside, k=2)))
    row(lambda: t.query_ball_point(outside, .025).tolist())
    t = cls([[.125, 1], [.875, 1], [.375, 1], [.625, 1]], boxsize=[1, 0], leafsize=1)
    row(lambda: t.query([[-2., 1], [3.5, 1]], k=4)[1].tolist())
    row(lambda: t.query_ball_point([[-2., 1], [3.5, 1]], .125, return_sorted=False).tolist())

# Single-vector reductions keep their scalar dtype, including overflow.
row(lambda: distance.sqeuclidean(np.array([1e20], np.float32), np.array([0], np.float32)))
u, v = np.array([[1, 2, 3], [3, 4, 1]], np.float32)
for name in ("sqeuclidean", "euclidean", "minkowski", "cityblock", "chebyshev",
             "correlation", "cosine", "canberra", "braycurtis", "jensenshannon"):
    row(lambda: (name, getattr(distance, name)(u, v)))
row(lambda: distance.mahalanobis(u, v, np.eye(3, dtype=np.float32)))
row(lambda: distance.seuclidean(u, v, u))
row(lambda: distance.sqeuclidean(u, v, w=u))
row(lambda: distance.sqeuclidean(u, v.astype(np.uint8)))
row(lambda: distance.correlation(u, v, w=u))

# Normalization can round proportional integer rows to either side of zero.
row(lambda: pdist([[1, 4], [7, 28]], "jensenshannon").tolist())
row(lambda: cdist([[1, 4]], [[7, 28], [2, 8], [2, 1]], "js").tolist())

# Radius arrays are assigned into the batch shape of the query points.
for cls in (KDTree, cKDTree):
    t = cls([[0]])
    row(lambda: t.query_ball_point([[0], [2]], np.array([[1, 2]])).tolist())
    row(lambda: t.query_ball_point([2], np.array([[2]])))
    batch = [[[0], [2]], [[2], [3]]]
    row(lambda: t.query_ball_point(batch, np.array([[[1], [2]]]), return_length=True).tolist())
    row(lambda: t.query_ball_point(batch, [1, 3]).tolist())

# Float32 dot products with a scalar tail and both vector block sizes.
u, v = np.random.default_rng(17).random((2, 103)).astype(np.float32)
for n in (7, 39, 103):
    row(lambda: (distance.sqeuclidean(u[:n], v[:n]), distance.cosine(u[:n], v[:n])))
