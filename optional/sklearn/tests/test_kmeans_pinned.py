# Sagebrush's own bits for test_kmeans.py's "~" fits, whose inertia_ differs from scikit-learn 1.9.1's in its last bit
# (known.json's tolerances): pinned, so a change to them shows here. (This .out is Sagebrush's.)
from _cases import case
from _kmeans import CLOSE, same_partition, seeded

for seed in CLOSE:
    case("seed-%02d" % seed, lambda seed=seed: seeded(seed))
case("restarts-same-partition", same_partition)


# (and, with no limit set, an init known only through __array__: test_limits refuses it under a finite limit, before
# converting it; here it is converted by check_array, as before, and fits as scikit-learn 1.9.1 fits it)
class ArrayOnly:
    def __init__(self, a):
        self.a = a
        self.calls = 0

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        return self.a


def array_only_unlimited():
    import numpy as np
    from sklearn.cluster import KMeans
    init = ArrayOnly(np.array([[0.], [8.]]))
    m = KMeans(2, init=init, n_init=1).fit(np.array([[0.], [1.], [8.], [9.]]))
    return m.cluster_centers_.tolist(), m.labels_.tolist(), m.n_iter_, init.calls > 0


case("array-only-init-unlimited", array_only_unlimited)
