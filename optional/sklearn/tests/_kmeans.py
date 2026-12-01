# The KMeans tests' fits and data (test_kmeans.py, against scikit-learn 1.9.1, and test_kmeans_pinned.py,
# Sagebrush's own bits): every value shown to the bit.
import warnings
from fractions import Fraction

import numpy as np
from sklearn.cluster import KMeans


def hx(a):
    a = np.asarray(a)
    return (str(a.dtype), a.shape, [float(x).hex() for x in a.ravel().tolist()])


def exact_inertia(X, weights, centers, labels):
    """sum_i w_i |x_i - c_(l_i)|^2 in Fractions, for the floats X, weights and centers are."""
    total = Fraction(0)
    for i, row in enumerate(np.asarray(X).tolist()):
        w = 1 if weights is None else Fraction(float(weights[i]))
        c = centers[labels[i]].tolist()
        total += w * sum((Fraction(float(x)) - Fraction(float(v))) ** 2 for x, v in zip(row, c))
    return total


def fit(X, *, rng=None, sample_weight=None, close=False, **params):
    """A fit's labels_, its predict(X), cluster_centers_, inertia_, n_iter_, its warnings (category and message, in
    order) and, given the RandomState it drew from, that RandomState's next draw. With close=True, inertia_ is shown
    only as whether it is within relative 1e-12 (float64) or 1e-5 (float32) of exact_inertia for the fitted centers and
    labels (known.json's tolerance: scikit-learn sums it in OpenMP threads, an order that depends on their number)."""
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        m = KMeans(**params).fit(X, sample_weight=sample_weight)
        inertia = (type(m.inertia_).__name__, float(m.inertia_).hex())
        if close:
            ref = exact_inertia(X, sample_weight, m.cluster_centers_, m.labels_)
            rtol = Fraction(1, 10 ** 5) if m.cluster_centers_.dtype == np.float32 else Fraction(1, 10 ** 12)
            inertia = (type(m.inertia_).__name__, abs(Fraction(float(m.inertia_)) - ref) <= rtol * abs(ref))
        out = {"labels_": (str(m.labels_.dtype), m.labels_.tolist()), "predict": m.predict(X).tolist(),
               "cluster_centers_": hx(m.cluster_centers_), "inertia_": inertia, "n_iter_": m.n_iter_}
    out["warnings"] = [(w.category.__name__, str(w.message)) for w in seen]
    if rng is not None:
        out["next draw"] = float(rng.uniform()).hex()
    return out


# The seeded fits, whose inertia_ can differ from scikit-learn 1.9.1's in its last bit (test_kmeans.py's "~" rows):
# scikit-learn sums it in OpenMP threads, and which of these rows differ changes from one oracle run to the next
CLOSE = tuple(range(20))


def choose_rows(X, n_clusters, *, random_state):
    return X[random_state.choice(X.shape[0], size=n_clusters, replace=False)]


def seeded_args(seed):
    """Seed `seed`'s data and parameters: dimensions, dtype (every fifth float32), weights (every third), the
    initialization, the restart count and the stopping rule all vary with it."""
    rs = np.random.RandomState(100 + seed)
    rng = np.random.RandomState(seed)
    dtype = np.float32 if seed % 5 == 4 else np.float64
    X = rs.uniform(-4, 4, size=(11 + seed % 7, 2 + seed % 4)).astype(dtype)
    init = ("k-means++", "k-means++", choose_rows, "k-means++")[seed % 4]
    if seed in (6, 18):
        init = "random"
    weights = rs.randint(1, 5, size=X.shape[0]) if seed % 3 == 0 else None
    return X, dict(rng=rng, sample_weight=weights, random_state=rng, n_clusters=2 + seed % 4, init=init,
                   n_init=("auto", 1, 3)[seed % 3], max_iter=(1, 40, 10)[seed % 3], tol=(0., 1e-4, 0.25)[seed % 3])


def seeded(seed, close=False):
    X, kwargs = seeded_args(seed)
    return fit(X, close=close, **kwargs)


# Restarts that find the same partition with the labels permuted: a later run's lower inertia (max_iter=1 leaves its
# centers elsewhere) doesn't replace the first, as scikit-learn's _is_same_clustering decides
SAME_PARTITION = np.array([[1.0], [3.5], [3.5], [3.5], [1.25], [-1.25], [-2.0], [-4.5], [-2.25], [-0.25]])


def same_partition(close=False):
    return fit(SAME_PARTITION, close=close, n_clusters=2, init="k-means++", n_init=4, max_iter=1, tol=0.,
               random_state=0)
