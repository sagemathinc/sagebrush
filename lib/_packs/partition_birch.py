"""BIRCH's tree of clustering features for Sagebrush, over the kernels of engine/algo-partition-birch: what
sklearn.cluster.Birch is made of.

    t = Tree(threshold=0.5, branching_factor=50)
    t.insert(X)             # fit; again with more rows: partial_fit
    t.centers               # subcluster_centers_
    t.ward(3)               # subcluster_labels_ for n_clusters=3
    t.ward(3)[t.nearest(X)] # labels_, predict

The rule is scikit-learn 1.9.1's.  Where this differs from it:
- The features keep the mean and the sum of squared distances to it (BETULA), where scikit-learn subtracts two sums of
  squares: far from 0 (from about 1e6 times the threshold on) its radii are rounding errors, and its tree is another one.
- When a node is split, scikit-learn's rounding decides which half comes first; here it is always the half of the seed that
  is first in the node.  So with more than branching_factor subclusters the same ones can be numbered in another order.
- Copies of a point are one subcluster at any threshold as long as there is one leaf; scikit-learn's radii of copies are
  rounding errors, which a tiny threshold takes for distances.
- Where a radius is the threshold itself, or two centres are equally near, rounding decides, here and there.
- Entries of a sparse matrix for the same place are added, as everywhere in SciPy; scikit-learn takes the last.
- float32 points are computed with as float64.
- A coordinate above 1e145 is refused: its square is too near the end of float64.
"""

from heapq import heappush, heappushpop
from operator import index

import numpy as np
import _algos

# (the kernels' own errors, but for the first, which `insert` answers)
_FULL = -10
_ERRORS = {-11: "threshold must be a finite number > 0",
           -12: "branching_factor must be an integer > 1",
           -13: "the points must be finite",
           -14: "a coordinate is larger than 1e145 in absolute value",
           -15: "the sums of squares are too large for float64",
           -16: "the points have another number of columns than those before",
           -17: "the number of clusters must be positive"}

# The first guess at a tree's bytes is at most this much above the last call's.
_ROOM = 2**25
# Up to this many centres Ward's clustering is the kernel of scipy.cluster.hierarchy, from all distances (400 MB for the most).
_ALL_PAIRS = 10_000


def _call(kernel, arrays, numbers):
    got = _algos.call("partition", kernel, arrays, numbers)
    if type(got) is int and got != _FULL:
        raise ValueError(_ERRORS[got])
    return got


def _points(X):
    """The points as the kernels take them (values; row starts and column indices if they are sparse), and their shape."""
    if hasattr(X, "tocsr"):
        X = X.tocsr()
        if X.dtype.kind == "c":
            raise ValueError("Complex data not supported")
        if not X.has_canonical_format:
            X = X.copy()
            X.sum_duplicates()
        arrays = [np.ascontiguousarray(a, dtype=t) for a, t in ((X.data, np.float64), (X.indptr, np.uint32), (X.indices, np.uint32))]
    else:
        X = np.asarray(X)
        if X.dtype.kind == "c":
            raise ValueError("Complex data not supported")
        if X.ndim != 2:
            raise ValueError("the points must be a 2-D array, one a row")
        arrays = [np.ascontiguousarray(X, dtype=np.float64), None, None]
    if X.shape[1] == 0:
        raise ValueError("the points have no columns")
    return arrays, X.shape


class Tree:
    """A CF-tree.  Its attributes are arrays and numbers, so it can be copied; an insertion that fails or is
    stopped leaves it as it was."""

    def __init__(self, threshold=0.5, branching_factor=50):
        threshold, branching_factor = float(threshold), index(branching_factor)
        if not 0 < threshold < np.inf:
            raise ValueError(_ERRORS[-11])
        if branching_factor < 2:
            raise ValueError(_ERRORS[-12])
        self.threshold = threshold
        self.branching_factor = branching_factor
        self._tree = None  # the kernel's arrays
        self._leaves, self.height, self._bytes = 0, 1, 0

    def insert(self, X):
        """Insert the rows of X (dense or a SciPy sparse matrix) in their order."""
        points, (n, d) = _points(X)
        if self._tree is not None and d != self._tree[4].shape[1]:
            raise ValueError(_ERRORS[-16])
        if n == 0:
            return self
        old = [None] * 6 if self._tree is None else self._tree
        # (more entries in a node than 32 bits count can't be: the same tree)
        numbers = n, d, self.threshold, min(self.branching_factor, 2**32 - 1), self._leaves
        # A tree's size depends on the points.  So the first call may take some room, and where that doesn't suffice, the next
        # one several times as much, or as much more as there is.
        room = self._bytes + min(_ROOM, 4 * (n + 1) * (16 * d + 600))
        got = _call("birch", points + old, (*numbers, room))
        while got == _FULL:
            for more in (4, 2, 1.4):
                try:
                    got = _call("birch", points + old, (*numbers, int(room * more)))
                    break
                except MemoryError:
                    if more == 1.4:
                        raise
            room = int(room * more)
        *self._tree, (leaves, height, size) = got
        self._leaves, self.height, self._bytes = int(leaves), int(height), int(size)
        return self

    def __len__(self):
        """the number of subclusters"""
        return 0 if self._tree is None else int(self._tree[0][:self._leaves].sum())

    def _leaf(self, i):
        if self._tree is None:
            raise ValueError("the tree is empty")
        return self._tree[i][:len(self)]

    @property
    def centers(self):
        """The subclusters' means, a row each, in the order of the leaves."""
        return self._leaf(4).copy()

    @property
    def sizes(self):
        """How many points each subcluster holds."""
        return self._leaf(2).astype(np.int64)

    @property
    def radii(self):
        """The root mean square distance of each subcluster's points to its mean."""
        return np.sqrt(self._leaf(3) / self._leaf(2))

    def nearest(self, X):
        """The number of the subcluster whose centre is nearest to each row of X, the first on ties."""
        centers, low = self._leaf(4), self._leaf(5)
        points, (n, d) = _points(X)
        if d != centers.shape[1]:
            raise ValueError(_ERRORS[-16])
        if n == 0:
            return np.empty(0, dtype=np.int64)
        near, = _call("birch_nearest", points + [centers, low], (n, d))
        return near.astype(np.int64)

    def ward(self, n_clusters):
        """Ward's clustering of the centres, each counted once: a label for each subcluster.

        Up to 10,000 subclusters with the labels that scikit-learn's AgglomerativeClustering gives these centres, above that
        numbered by their first subcluster, and without the memory for all distances.  With at most n_clusters of them,
        each is a cluster of its own."""
        k, m = index(n_clusters), len(self)
        if k < 1:
            raise ValueError(_ERRORS[-17])
        centers, low = self._leaf(4), self._leaf(5)
        if k > m or m == 1:
            return np.arange(m)
        if m > _ALL_PAIRS:
            labels, = _call("birch_ward", (centers, low), (*centers.shape, k))
            return labels.astype(np.int64)
        # Where the centres are far from 0 beside their distances, what float64 rounds off them counts.
        if (np.abs(centers).max(0) > 2.0**26 * np.ptp(centers, 0)).any():
            centers = (centers - centers[0]) + (low - low[0])
        # (engine/algos-cluster/src/hierarchy.rs: scipy.cluster.hierarchy.ward's merges, by its method's number)
        merges, = _algos.call("cluster", "linkage", (np.ascontiguousarray(centers),), (*centers.shape, 6))
        return _cut(merges[:, :2].astype(np.int64).tolist(), k, m)


def _cut(children, k, m):
    """The k clusters of a tree of merges, numbered as scikit-learn's _hc_cut (sklearn/cluster/_agglomerative.py) does: by
    their places in a heap from which the last merge is taken k - 1 times."""
    nodes = [2 - 2 * m]
    for _ in range(k - 1):
        a, b = children[-nodes[0] - m]
        heappush(nodes, -a)
        heappushpop(nodes, -b)
    label = [-1] * (2 * m - 1)
    for i, node in enumerate(nodes):
        label[-node] = i
    for i in range(m - 2, -1, -1):
        if label[m + i] >= 0:
            for child in children[i]:
                label[child] = label[m + i]
    return np.array(label[:m])
