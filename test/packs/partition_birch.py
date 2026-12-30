# BIRCH's tree (engine/algo-partition-birch, lib/_packs/partition_birch.py) against scikit-learn 1.9.1, whose output is
# partition_birch.expected: under CPython with scikit-learn this program prints it.
import copy
import hashlib

import numpy as np
from scipy import sparse

try:
    from _packs import partition_birch as ours
    Tree = ours.Tree
except ImportError:
    ours = None
    import warnings
    from sklearn.cluster import Birch
    warnings.simplefilter("ignore")

    class Tree:
        def __init__(self, threshold=0.5, branching_factor=50):
            self.b = Birch(threshold=threshold, branching_factor=branching_factor, n_clusters=None)

        def insert(self, X):
            self.b.partial_fit(X)
            return self

        def leaves(self):
            return [s for leaf in self.b._get_leaves() for s in leaf.subclusters_]

        centers = property(lambda self: self.b.subcluster_centers_)
        sizes = property(lambda self: np.array([s.n_samples_ for s in self.leaves()]))
        radii = property(lambda self: np.array([s.radius for s in self.leaves()]))

        def __len__(self):
            return len(self.centers)

        def nearest(self, X):
            return self.b.set_params(n_clusters=None).partial_fit().predict(X)

        def ward(self, k):
            return self.b.set_params(n_clusters=k).partial_fit().subcluster_labels_


def digest(*arrays):
    return hashlib.sha256(repr([np.asarray(a).tolist() for a in arrays]).encode()).hexdigest()[:12]


def close(a):
    return np.round(a, 6) + 0.0


def partition(labels):
    """labels numbered by their first appearance"""
    first = {}
    return np.array([first.setdefault(x, len(first)) for x in np.asarray(labels).tolist()])


r = np.random.RandomState(5)

# scikit-learn's own example
X = [[0, 1], [0.3, 1], [-0.3, 1], [0, -1], [0.3, -1], [-0.3, -1]]
t = Tree().insert(X)
print(close(t.centers).tolist(), t.nearest(X).tolist(), t.sizes.tolist(), close(t.radii).tolist(), t.nearest(X).dtype, t.ward(2).dtype)

# one leaf: everything as scikit-learn has it, the numbers of the final clusters too; with ties of Ward's distances on the
# grid (at 1.2 a radius on it can be the threshold itself, and rounding decides)
for i in range(18):
    n, d, k = int(r.choice([5, 40, 200])), int(r.choice([1, 2, 6])), int(r.choice([2, 3, 8]))
    X = r.normal(size=(n, d)) + 5 * r.randint(0, 4, size=(n, 1))
    X = [X, np.round(X), X.astype(np.float32), np.asfortranarray(X), np.repeat(X, 2, 0)[::2], sparse.csr_matrix(X)][i % 6]
    t = Tree(1.15, 300).insert(X)
    print("one leaf", i, len(t), digest(close(t.centers.astype(np.float64)) if i % 6 != 2 else np.round(t.centers.astype(np.float64), 3) + 0.0), digest(t.sizes, t.nearest(X)), t.ward(k).tolist()[:12])

# many leaves, all at once and in batches: the same subclusters, and final clusters
for i in range(12):
    n, d, B = int(r.choice([300, 900])), int(r.choice([2, 4])), int(r.choice([2, 3, 10, 50]))
    X = r.normal(size=(n, d)) + 5 * r.randint(0, 4, size=(n, 1))
    t = Tree(0.4, B)
    if i % 2:
        for part in np.array_split(X, 5):
            t.insert(part)
    else:
        t.insert(X)
    if ours:
        # a first guess at the tree's room that doesn't suffice; the tree copied
        ours._ROOM = 5000
        assert copy.deepcopy(Tree(0.4, B).insert(X[:n // 2])).insert(X[n // 2:]).centers.tobytes() == t.centers.tobytes()
        ours._ROOM = 2**25
    near = t.nearest(X)
    print("leaves", i, len(t), sorted(t.sizes.tolist())[-3:], digest(partition(near)), digest(partition(t.ward(4)[near])))
    if ours:
        # the pack's own Ward, for so many subclusters that all their distances have no room
        ours._ALL_PAIRS = 1
        labels = t.ward(4)
        ours._ALL_PAIRS = 10_000
        assert (partition(labels[near]) == partition(t.ward(4)[near])).all()

# far from 0 the tree is the one near 0 (scikit-learn's is not, so it is asked near 0; the shift is exact)
X = np.round(r.normal(size=(400, 2)) * 40)
for shift in (1e6, 2.0**33, 2.0**52):  # (there the next number is 1 away: the centres' low parts count)
    t = Tree(15.0).insert(X + shift if ours else X)
    print("far", len(t), t.sizes.tolist()[:8], digest(t.nearest(X + shift if ours else X)), t.ward(3).tolist()[:20])
# (centres 0, 2.5 and 4.5 above 2^52, where float64 has whole numbers: the last two are the nearest)
X = np.array([[0.0], [2.0], [3.0], [4.0], [5.0]])
t = Tree(0.6).insert(X + 2.0**52 if ours else X)
print("far", t.sizes.tolist(), t.ward(2)[t.nearest(X + 2.0**52 if ours else X)].tolist())

# copies of a point are one subcluster at any threshold (scikit-learn's radii of them are rounding errors: counted here)
X = r.normal(size=(20, 3))[r.randint(0, 20, size=200)]
print("copies", len(Tree(1e-9).insert(X)) if ours else len(np.unique(X, axis=0)))

# a sparse matrix's entries out of order, and two for one place, which are added (scikit-learn takes the last: it gets the
# table)
X = sparse.csr_matrix(([3.0, 1.0, 4.0, 1.0, 5.0], [2, 0, 1, 1, 0], [0, 2, 4, 5]), shape=(3, 3))
t = Tree(1.0).insert(X if ours else X.toarray())
print(t.centers.tolist(), t.nearest(X).tolist())

# more clusters than subclusters: each its own
print(Tree().insert([[0.0], [5.0]]).ward(3).tolist())


# what is no table of finite numbers is a ValueError, and leaves the tree as it was
def refused(f):
    try:
        f()
    except ValueError:
        return True
    return False


t = Tree(0.1).insert([[1.0, 2.0], [3.0, 4.0]])
before = t.centers.tolist()
nan = [[1.0, 1.0], [np.nan, 1.0]]
print([refused(lambda: t.insert(x)) for x in (nan, sparse.csr_matrix(nan), [[1.0, -np.inf]], [1.0, 2.0], [[1.0]], [[[1.0, 2.0]]], np.array([[1j, 0.0]]), np.zeros((2, 0)))],
      refused(lambda: t.nearest([[1.0]])), refused(lambda: t.nearest(nan)), t.centers.tolist() == before, len(t))
print([refused(lambda: Tree(*a).insert([[1.0]])) for a in ((0.0,), (-1.0,), (float("nan"),), (0.5, 1), (float("inf"), 2))])
print("complex, sparse", refused(lambda: t.insert(sparse.csr_matrix([[1j, 0.0]]))), refused(lambda: t.nearest(sparse.csr_matrix([[1j, 0.0]]))), len(t))
