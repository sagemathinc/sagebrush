# Sagebrush's own bits for test_kmeans.py's "~" fits, whose inertia_ differs from scikit-learn 1.9.1's in its last bit
# (known.json's tolerances): pinned, so a change to them shows here. (This .out is Sagebrush's.)
from _cases import case
from _kmeans import CLOSE, same_partition, seeded

for seed in CLOSE:
    case("seed-%02d" % seed, lambda seed=seed: seeded(seed))
case("restarts-same-partition", same_partition)
