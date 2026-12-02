# KMeans (dense, Lloyd's algorithm), as scikit-learn 1.9.1: labels, predictions, cluster centers, inertia and
# iteration counts to the bit, with warnings and errors. Initialization is k-means++, "random", an array or a
# callable, with and without restarts, sample weights and float32. Each seeded row also shows the RandomState's next
# draw after the fit, so k-means++ and "random" seeding must take the same draws as scikit-learn's.
import numpy as np
from sklearn.cluster import KMeans
from _cases import case, sorted_sets
from _kmeans import CLOSE, fit, same_partition, seeded

# The six KMeans requests in #2847, including the duplicate-point warning.
for i, (rows, seeds) in enumerate([
    ([[0., 0.], [0., 2.], [10., 10.], [10., 12.]], [[0., 0.], [10., 10.]]),
    ([[0.], [1.], [2.], [8.], [9.], [10.]], [[0.], [10.]]),
    ([[3., 3.], [3., 3.], [3., 3.]], [[3., 3.], [3., 3.]]),
]):
    for j, steps in enumerate((1, 30)):
        case("SK191-kmeans-%03d" % (2 * i + j), lambda rows=rows, seeds=seeds, steps=steps: fit(
            np.array(rows), n_clusters=2, init=np.array(seeds), n_init=1, max_iter=steps, tol=0., random_state=7))

# One row per seed: dimensions, dtype, weights, initialization, restarts and the stopping rule vary. These are "~"
# rows: scikit-learn sums inertia_ in OpenMP threads, so its last bit depends on their number and order (known.json's
# tolerances). Labels, predictions, centers, iteration counts, warnings and the next draw compare exactly; inertia_ is
# held to the exact sum for the fitted centers, and test_kmeans_pinned.py pins Sagebrush's own bits.
for seed in CLOSE:
    case("~seed-%02d" % seed, lambda seed=seed: seeded(seed, close=True))

# One empty cluster, moved to the single farthest sample; the final reassignment after max_iter; an array init with
# n_init > 1 (one run, and a warning)
case("relocation", lambda: fit(np.array([[0.], [1.], [2.], [15.], [24.]]), n_clusters=2,
                               init=np.array([[0.], [0.]]), max_iter=1, tol=0.))
case("last-reassignment", lambda: fit(np.array([[0.], [1.], [2.], [3.], [8.]]), n_clusters=2,
                                      init=np.array([[0.], [2.]]), max_iter=1, tol=0.))
case("explicit-restart", lambda: fit(np.array([[0.], [1.], [2.], [3.], [8.]]), n_clusters=2,
                                     init=np.array([[0.], [2.]]), n_init=4, max_iter=1))
case("~restarts-same-partition", lambda: same_partition(close=True))
# An integer init array is cast to X's dtype; a callable's result is checked as an array is.
case("int-init", lambda: fit(np.array([[0.], [1.], [2.], [9.]], np.float32), n_clusters=2, init=[[0], [9]]))
case("callable-bad-shape", lambda: fit(np.array([[0.], [1.], [2.]]), n_clusters=2,
                                       init=lambda X, k, random_state: X[:1]))

# Parameters and shapes checked before anything is fitted
case("bad-shape", lambda: fit(np.array([[0.], [1.]]), n_clusters=2, init=np.array([[0.]])))
case("bad-features", lambda: fit(np.array([[0.], [1.]]), n_clusters=2, init=np.array([[0., 1.], [1., 0.]])))
case("too-few-samples", lambda: fit(np.array([[0.], [1.]]), n_clusters=3))
case("bad-n-init", lambda: fit(np.array([[0.], [1.]]), n_clusters=1, n_init=0))
case("bad-init-string", sorted_sets(lambda: fit(np.array([[0.], [1.]]), n_clusters=1, init="kmeans++")))
case("bad-algorithm", sorted_sets(lambda: fit(np.array([[0.], [1.]]), n_clusters=1, algorithm="auto")))


# predict, fit_predict and score after a fit; predict refuses the other float dtype as scikit-learn's Cython does
def after_fit():
    X = np.array([[0., 0.], [0., 1.], [5., 5.], [6., 5.]])
    m = KMeans(2, init=np.array([[0., 0.], [5., 5.]]), n_init=1).fit(X)
    new = np.array([[1., 1.], [4., 4.], [10., 10.]])
    return (m.predict(new).tolist(), float(m.score(new)).hex(), float(m.score(new, sample_weight=[1., 2., 0.])).hex(),
            KMeans(2, init=np.array([[0., 0.], [5., 5.]]), n_init=1).fit_predict(X).tolist())


case("predict-score", after_fit)
case("predict-float32", lambda: KMeans(1, n_init=1).fit(np.zeros((2, 1))).predict(np.zeros((1, 1), np.float32)))
case("predict-float64", lambda: KMeans(1, n_init=1).fit(np.zeros((2, 1), np.float32)).predict(np.zeros((1, 1))))
case("predict-before-fit", lambda: KMeans(1).predict(np.zeros((1, 1))))


# copy_x=False centers the caller's X during the fit and puts it back afterwards
def copy_false():
    X = np.array([[0.], [1.], [7.], [8.]])
    KMeans(2, init=np.array([[0.], [8.]]), n_init=1, copy_x=False).fit(X)
    return [float(v).hex() for v in X.ravel().tolist()]


case("copy-x-false", copy_false)
