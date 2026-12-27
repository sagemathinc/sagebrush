"""scipy.cluster.hierarchy for Sagebrush: hierarchical clustering, over the kernel of engine/algo-linkage.

The functions, their checks and messages are SciPy 1.18.1's scipy/cluster/hierarchy (BSD 3-Clause, see NOTICE.md);
linkage gives SciPy's matrix.  engine/algo-linkage/SPEC.md lists where results differ: optimal_leaf_ordering finds the
best order, which SciPy's often misses; distances must not be negative.  Not here yet: dendrogram, cut_tree, leaders,
fcluster's 'monocrit' criteria, DisjointSet.
"""

import warnings

import numpy as np
from scipy.spatial import distance

__all__ = ["ClusterNode", "ClusterWarning", "average", "centroid", "complete", "cophenet", "correspond", "fcluster",
           "fclusterdata", "from_mlab_linkage", "inconsistent", "is_isomorphic", "is_monotonic", "is_valid_im",
           "is_valid_linkage", "leaves_list", "linkage", "maxRstat", "maxdists", "maxinconsts", "median",
           "num_obs_linkage", "optimal_leaf_ordering", "single", "to_mlab_linkage", "to_tree", "ward", "weighted"]

_METHODS = {"single": 0, "complete": 1, "average": 2, "weighted": 3, "centroid": 4, "median": 5, "ward": 6}
_EUCLIDEAN = ("centroid", "median", "ward")
_ERRORS = {-10: "at least two observations are needed",
           -11: "too many observations",
           -12: "the arrays don't fit together",
           -13: "the distances must be finite and not negative",
           -14: "a distance is too large",
           -15: "the linkage matrix is not that of a tree",
           -16: "the number of clusters must be positive, and the threshold a number"}


class ClusterWarning(UserWarning):
    pass


def _done(r):
    if type(r) is int:
        raise ValueError("scipy.cluster.hierarchy: " + _ERRORS[r])
    return r


def _packs():
    # (the kernels' code, which a page fetches: only where one is called, so that what needs none works without a connection)
    import _algos
    return _algos


def _floats(a):
    a = np.asarray(a, dtype=np.float64)
    return np.ascontiguousarray(a) if a.ndim else a  # (ascontiguousarray makes a number an array of one)


def _tree(op, Z, t=0, extra=None):
    # arrays: the linkage matrix and, for op 2 the inconsistencies, for op 7 the condensed distances; the operations are
    # those of engine/algos-cluster/src/hierarchy.rs, TREE.  Gives an array; op 7 the matrix and the sum
    got = _done(_packs().call("cluster", "tree", (_floats(Z), None if extra is None else _floats(extra)), (op, float(t))))
    return got[0] if len(got) == 1 else got


def _admit(n, merges, order):
    """refuse a clustering of n points, the ordering of its leaves or both before their distances are computed"""
    pairs = n * (n - 1) // 2
    if merges:
        _packs().room("cluster", "linkage", (pairs,), (n, 0, 0))
    if order:
        _packs().room("cluster", "tree", (4 * (n - 1), pairs), (7, 0))


def _condensed(y, metric, merges=True, order=False):
    """the condensed distances of observations or of a condensed vector, finite"""
    if y.ndim == 1:
        distance.is_valid_y(y, throw=True, name="y")
    elif y.ndim == 2:
        if (y.shape[0] == y.shape[1] and np.allclose(np.diagonal(y), 0) and np.all(y >= 0) and np.allclose(y, y.T)):
            warnings.warn("The symmetric non-negative hollow observation matrix looks suspiciously like an "
                          "uncondensed distance matrix", ClusterWarning, stacklevel=3)
        _admit(len(y), merges, order)
        y = distance.pdist(y, metric)
    else:
        raise ValueError("`y` must be 1 or 2 dimensional.")
    if not np.all(np.isfinite(y)):
        raise ValueError("The condensed distance matrix must contain only finite values.")
    return _floats(y)


def linkage(y, method="single", metric="euclidean", optimal_ordering=False):
    """Cluster hierarchically: merge the two nearest clusters until one is left.

    y is a condensed distance matrix (as pdist gives) or a 2-D array of
    observations, one per row, whose distances by `metric` are taken.
    method: 'single', 'complete', 'average', 'weighted', 'centroid',
    'median' or 'ward'.  Row i of the result, [a, b, distance, size], says
    that clusters a and b become cluster n + i; clusters below n are the
    observations."""
    y = _floats(y)
    if method not in _METHODS:
        raise ValueError(f"Invalid method: {method}")
    if method in _EUCLIDEAN and metric != "euclidean" and y.ndim == 2:
        raise ValueError(f"`method={method}` requires the distance metric to be Euclidean")
    y = _condensed(y, metric, True, optimal_ordering)
    # (the condensed distances; the numbers of points and of dimensions, 0 for distances, and the method: the merges)
    Z, = _done(_packs().call("cluster", "linkage", (y,), (distance.num_obs_y(y), 0, _METHODS[method])))
    return optimal_leaf_ordering(Z, y) if optimal_ordering else Z


def single(y):
    """linkage(y, 'single'): the distance of the nearest members"""
    return linkage(y, method="single", metric="euclidean")


def complete(y):
    """linkage(y, 'complete'): the distance of the farthest members"""
    return linkage(y, method="complete", metric="euclidean")


def average(y):
    """linkage(y, 'average'): the mean distance of the members (UPGMA)"""
    return linkage(y, method="average", metric="euclidean")


def weighted(y):
    """linkage(y, 'weighted'): the mean of the two parts' distances (WPGMA)"""
    return linkage(y, method="weighted", metric="euclidean")


def centroid(y):
    """linkage(y, 'centroid'): the distance of the centroids (UPGMC)"""
    return linkage(y, method="centroid", metric="euclidean")


def median(y):
    """linkage(y, 'median'): the distance of the recursive midpoints (WPGMC)"""
    return linkage(y, method="median", metric="euclidean")


def ward(y):
    """linkage(y, 'ward'): the least growth of the variance within clusters"""
    return linkage(y, method="ward", metric="euclidean")


def _check(problems, warning, throw):
    for wrong, message in problems:
        if wrong:
            if throw:
                raise ValueError(message)
            if warning:
                warnings.warn(message, ClusterWarning, stacklevel=4)
            return False
    return True


def _refused(error, warning, throw):
    if throw:
        raise error
    if warning:
        warnings.warn(str(error), ClusterWarning, stacklevel=4)
    return False


def _valid_linkage(Z, warning=False, throw=False, name=None):
    at = f"{name!r} " if name else ""
    if Z.dtype != np.float64:
        return _refused(TypeError(f"Linkage matrix {at}must contain doubles."), warning, throw)
    if Z.ndim != 2:
        return _refused(ValueError(f"Linkage matrix {at}must have shape=2 (i.e. be two-dimensional)."), warning, throw)
    if Z.shape[1] != 4:
        return _refused(ValueError(f"Linkage matrix {at}must have 4 columns."), warning, throw)
    n = Z.shape[0]
    if n == 0:
        return _refused(ValueError("Linkage must be computed on at least two observations."), warning, throw)
    if n < 2:
        return True
    ids = Z[:, :2]
    return _check([(np.any(ids < 0), f"Linkage {at}contains negative indices."),
                   (np.any(Z[:, 2] < 0), f"Linkage {at}contains negative distances."),
                   (np.any(Z[:, 3] < 0), f"Linkage {at}contains negative counts."),
                   (np.any(Z[:, 3] > n + 1), f"Linkage {at}contains excessive observations in a cluster"),
                   (np.any(np.max(ids, axis=1) >= np.arange(n + 1, 2 * n + 1, dtype=np.float64)),
                    f"Linkage {at}uses non-singleton cluster before it is formed."),
                   (len(np.unique(ids)) < n * 2, f"Linkage {at}uses the same cluster more than once.")], warning, throw)


def is_valid_linkage(Z, warning=False, throw=False, name=None):
    """Whether Z has the form of a linkage matrix; with throw, an error says why not."""
    return _valid_linkage(np.asarray(Z), warning, throw, name)


def _valid_im(R, warning=False, throw=False, name=None):
    at = f"{name!r} " if name else ""
    if R.dtype != np.float64:
        return _refused(TypeError(f"Inconsistency matrix {at}must contain doubles (double)."), warning, throw)
    if R.ndim != 2:
        return _refused(ValueError(f"Inconsistency matrix {at}must have shape=2 (i.e. be two-dimensional)."), warning, throw)
    if R.shape[1] != 4:
        return _refused(ValueError(f"Inconsistency matrix {at}must have 4 columns."), warning, throw)
    if R.shape[0] < 1:
        return _refused(ValueError(f"Inconsistency matrix {at}must have at least one row."), warning, throw)
    return _check([(np.any(R[:, 0] < 0), f"Inconsistency matrix {at} contains negative link height means."),
                   (np.any(R[:, 1] < 0), f"Inconsistency matrix {at} contains negative link height standard deviations."),
                   (np.any(R[:, 2] < 0), f"Inconsistency matrix {at} contains negative link counts.")], warning, throw)


def is_valid_im(R, warning=False, throw=False, name=None):
    """Whether R has the form of an inconsistency matrix; with throw, an error says why not."""
    return _valid_im(np.asarray(R), warning, throw, name)


def _linkage_arg(Z, doubles=False):
    # (doubles: other numbers are refused, as where SciPy doesn't convert them)
    Z = np.asarray(Z) if doubles else _floats(Z)
    _valid_linkage(Z, throw=True, name="Z")
    return Z


def num_obs_linkage(Z):
    """The number of observations of a linkage matrix."""
    Z = np.asarray(Z)
    _valid_linkage(Z, throw=True, name="Z")
    return Z.shape[0] + 1


def correspond(Z, Y):
    """Whether a linkage matrix and condensed distances are of the same number of observations."""
    Z, Y = np.asarray(Z), np.asarray(Y)
    _valid_linkage(Z, throw=True)
    distance.is_valid_y(Y, throw=True)
    return distance.num_obs_y(Y) == num_obs_linkage(Z)


def is_monotonic(Z):
    """Whether no merge is at a smaller distance than the one before."""
    Z = np.asarray(Z)
    _valid_linkage(Z, throw=True, name="Z")
    return np.all(Z[1:, 2] >= Z[:-1, 2])


def is_isomorphic(T1, T2):
    """Whether two assignments of observations to clusters are the same but for the clusters' numbers."""
    T1, T2 = np.asarray(T1), np.asarray(T2)
    if T1.ndim != 1:
        raise ValueError("T1 must be one-dimensional.")
    if T2.ndim != 1:
        raise ValueError("T2 must be one-dimensional.")
    if T1.shape != T2.shape:
        raise ValueError("T1 and T2 must have the same number of elements.")
    pairs = set(zip(T1.tolist(), T2.tolist()))
    return np.bool_(len(pairs) == len({a for a, _ in pairs}) == len({b for _, b in pairs}))


def optimal_leaf_ordering(Z, y, metric="euclidean"):
    """The same tree with children exchanged so that neighbouring leaves are nearest in total."""
    Z, y = _floats(_linkage_arg(Z, doubles=True)), _floats(y)
    y = _condensed(y, metric, False, True)
    return _tree(7, Z, extra=y)[0]


def cophenet(Z, Y=None):
    """The distances at which each pair of observations is first in one cluster, condensed; with the distances Y,
    a pair: their correlation with Y, and they."""
    Z = _linkage_arg(Z)
    zz = _tree(5, Z)
    if Y is None:
        return zz
    Y = np.asarray(Y)
    distance.is_valid_y(Y, throw=True, name="Y")
    a, b = Y - np.mean(Y), zz - np.mean(zz)
    return np.sum(a * b) / np.sqrt(np.sum(a**2) * np.sum(b**2)), zz


def inconsistent(Z, d=2):
    """For each merge the mean and standard deviation of the distances of the merges at most d - 1 levels below it,
    their number, and how many deviations its own distance is above the mean."""
    Z = _linkage_arg(Z)
    if d != np.floor(d) or d < 0:
        raise ValueError("The second argument d must be a nonnegative integer value.")
    return _tree(4, Z, int(d))


def _stats_arg(Z, R):
    Z, R = _floats(Z), _floats(R)
    _valid_linkage(Z, throw=True, name="Z")
    _valid_im(R, throw=True, name="R")
    if Z.shape[0] != R.shape[0]:
        raise ValueError("The inconsistency matrix and linkage matrix each have a different number of rows.")
    return Z, R


def _greatest(Z, values):
    """for each merge the greatest value of the merges in its subtree"""
    n, out = Z.shape[0] + 1, values.tolist()
    for i, (a, b) in enumerate(Z[:, :2].astype(int).tolist()):
        for c in (a, b):
            if c >= n and out[c - n] > out[i]:
                out[i] = out[c - n]
    return np.array(out, dtype=np.float64)


def maxdists(Z):
    """For each cluster the greatest distance of a merge in it."""
    Z = _linkage_arg(Z)
    return _greatest(Z, Z[:, 2])


def maxinconsts(Z, R):
    """For each cluster the greatest inconsistency coefficient of a merge in it."""
    Z, R = _stats_arg(Z, R)
    return _greatest(Z, R[:, 3])


def maxRstat(Z, R, i):
    """For each cluster the greatest value of column i of R of a merge in it."""
    if not isinstance(i, int):
        raise TypeError("The third argument must be an integer.")
    Z, R = _stats_arg(Z, R)
    if i < 0 or i > 3:
        raise ValueError("i must be an integer between 0 and 3 inclusive.")
    return _greatest(Z, R[:, i])


def fcluster(Z, t, criterion="inconsistent", depth=2, R=None, monocrit=None):
    """Cut a tree into flat clusters: the cluster of each observation, numbered from 1.

    criterion 'distance': observations whose cophenetic distance is at most
    t are together; 'maxclust': at most t clusters, by the smallest such
    distance; 'inconsistent': clusters in which no merge has an
    inconsistency coefficient above t."""
    Z = _linkage_arg(Z)
    if criterion == "inconsistent":
        if R is None:
            R = inconsistent(Z, depth)
        else:
            Z, R = _stats_arg(Z, R)
        T = _tree(2, Z, t, R)
    elif criterion == "distance":
        T = _tree(0, Z, t)
    elif criterion == "maxclust":
        T = _tree(1, Z, t)
    elif criterion in ("monocrit", "maxclust_monocrit"):
        raise NotImplementedError(f"scipy.cluster.hierarchy.fcluster: criterion={criterion!r} is not in Sagebrush's scipy subset")
    else:
        raise ValueError(f"Invalid cluster formation criterion: {str(criterion)}")
    return T.astype(np.int32)


def fclusterdata(X, t, criterion="inconsistent", metric="euclidean", depth=2, method="single", R=None):
    """Cluster the rows of X and cut the tree: pdist, linkage and fcluster in one."""
    X = _floats(X)
    if X.ndim != 2:
        raise TypeError("The observation matrix X must be an n by m array.")
    _admit(len(X), True, False)
    Z = linkage(distance.pdist(X, metric=metric), method=method)
    return fcluster(Z, criterion=criterion, depth=depth, R=inconsistent(Z, d=depth) if R is None else R, t=t)


def leaves_list(Z):
    """The observations in the order of the tree's leaves, from left to right."""
    return _tree(6, _linkage_arg(Z, doubles=True)).astype(np.int32)


def from_mlab_linkage(Z):
    """A linkage matrix of MATLAB's form (clusters from 1, no sizes) as one of SciPy's."""
    Z = np.asarray(Z, dtype=np.float64, order="C")
    if Z.shape in ((), (0,)):
        return Z.copy()
    if Z.ndim != 2:
        raise ValueError("The linkage array must be rectangular.")
    n = Z.shape[0]
    if n == 0:
        return Z.copy()
    if np.min(Z[:, :2]) != 1.0 and np.max(Z[:, :2]) != 2 * n:
        raise ValueError("The format of the indices is not 1..N")
    sizes = []
    for a, b in (Z[:, :2] - 1.0).astype(int).tolist():
        sizes.append(sum(sizes[c - n - 1] if c > n else 1 for c in (a, b)))
    return np.column_stack([Z[:, :2] - 1.0, Z[:, 2:], np.array(sizes, dtype=np.float64)])


def to_mlab_linkage(Z):
    """A linkage matrix in MATLAB's form: clusters numbered from 1, without the sizes."""
    Z = np.asarray(Z, dtype=np.float64)
    if Z.shape in ((), (0,)):
        return Z.copy()
    _valid_linkage(Z, throw=True, name="Z")
    return np.concatenate((Z[:, :2] + 1.0, Z[:, 2:3]), axis=1)


class ClusterNode:
    """A node of the tree to_tree makes: id, left, right, dist and count."""

    def __init__(self, id, left=None, right=None, dist=0.0, count=1):
        if id < 0:
            raise ValueError("The id must be non-negative.")
        if dist < 0:
            raise ValueError("The distance must be non-negative.")
        if (left is None and right is not None) or (left is not None and right is None):
            raise ValueError("Only full or proper binary trees are permitted. This node has one child.")
        if count < 1:
            raise ValueError("A cluster must contain at least one original observation.")
        self.id, self.left, self.right, self.dist = id, left, right, dist
        self.count = count if left is None else left.count + right.count

    def __lt__(self, node):
        if not isinstance(node, ClusterNode):
            raise ValueError(f"Can't compare ClusterNode to type {type(node)}")
        return self.dist < node.dist

    def __gt__(self, node):
        if not isinstance(node, ClusterNode):
            raise ValueError(f"Can't compare ClusterNode to type {type(node)}")
        return self.dist > node.dist

    def __eq__(self, node):
        if not isinstance(node, ClusterNode):
            raise ValueError(f"Can't compare ClusterNode to type {type(node)}")
        return self.dist == node.dist

    def get_id(self):
        """The cluster's number: below n an observation, else n + the row of its merge."""
        return self.id

    def get_count(self):
        """The number of observations in the cluster."""
        return self.count

    def get_left(self):
        """The left child, or None for an observation."""
        return self.left

    def get_right(self):
        """The right child, or None for an observation."""
        return self.right

    def is_leaf(self):
        """Whether the node is an observation."""
        return self.left is None

    def pre_order(self, func=(lambda x: x.id)):
        """func of each leaf, from left to right."""
        out, todo = [], [self]
        while todo:
            node = todo.pop()
            if node.left is None:
                out.append(func(node))
            else:
                todo += [node.right, node.left]
        return out


def to_tree(Z, rd=False):
    """A linkage matrix as a tree of ClusterNode objects: its root; with rd, the pair of the root and all nodes."""
    Z = np.asarray(Z, order="C")
    _valid_linkage(Z, throw=True, name="Z")
    n = Z.shape[0] + 1
    nodes = [ClusterNode(i) for i in range(n)]
    for i, row in enumerate(Z):
        a, b = int(row[0]), int(row[1])
        if a >= i + n:
            raise ValueError(f"Corrupt matrix Z. Index to derivative cluster is used before it is formed. See row {a}, column 0")
        if b >= i + n:
            raise ValueError(f"Corrupt matrix Z. Index to derivative cluster is used before it is formed. See row {b}, column 1")
        node = ClusterNode(i + n, nodes[a], nodes[b], row[2])
        if row[3] != node.count:
            raise ValueError(f"Corrupt matrix Z. The count Z[{i},3] is incorrect.")
        nodes.append(node)
    return (nodes[-1], nodes) if rd else nodes[-1]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
