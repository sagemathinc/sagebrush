# sagebrush.ml, the core under the scikit-learn package: each function once, with its result beside it in ml_core.expected.
from sagebrush import ml


def show(*a):
    print(repr(a if len(a) > 1 else a[0]))


# module
core, labels = ml.dbscan([[1, 2], [2, 2], [2, 3], [8, 7], [8, 8], [25, 80]], eps=3, min_samples=2)
show(labels.tolist())
# dbscan
core, labels = ml.dbscan([[0.0], [0.2], [0.4], [5.0]], eps=0.3, min_samples=3)
show(core.tolist(), labels.tolist())
# hdbscan
X = [[0.0], [0.1], [0.2], [5.0], [5.1], [5.2], [20.0]]
show(ml.hdbscan(X, min_cluster_size=3, min_samples=2).labels_.tolist())
# birch_tree
X = [[0, 1], [0.3, 1], [-0.3, 1], [0, -1], [0.3, -1], [-0.3, -1]]
tree = ml.birch_tree()
_ = tree.insert(X)
show(len(tree), tree.nearest(X).tolist())
# mini_batch_kmeans
X = [[0.0], [1.0], [10.0], [11.0]]
r = ml.mini_batch_kmeans(X, [[0.0], [10.0]], [[0, 2], [1, 3]], reassignment_ratio=0)
show(r.centers.tolist(), r.labels.tolist())
# bisecting_kmeans
r = ml.bisecting_kmeans([[0.0], [1.0], [10.0], [11.0]], 2, [0.1, 0.9])
show(sorted(r.centers.ravel().tolist()), r.inertia)
# gaussian_mixture
m = ml.gaussian_mixture([[0.0], [1.0], [10.0], [11.0]], 2, random_state=0)
show(sorted(m.means_.ravel().round(6).tolist()), m.converged_)
# gaussian_mixture_posterior
m = ml.gaussian_mixture([[0.0], [1.0], [10.0], [11.0]], 1)
density, probabilities, labels = ml.gaussian_mixture_posterior([[5.5]], m)
show(round(float(density[0]), 6), probabilities.tolist(), labels.tolist())
# gaussian_mixture_log_density
m = ml.gaussian_mixture([[0.0], [1.0], [10.0], [11.0]], 1)
show(ml.gaussian_mixture_log_density([[5.5]], m).round(6).tolist())
# gaussian_mixture_start
weights, means, precisions = ml.gaussian_mixture_start(2, 1, weights=[0.25, 0.75])
show(weights.tolist(), means, precisions)
# silhouette_samples
show(ml.silhouette_samples([[0.0], [1.0], [10.0], [11.0]], [0, 0, 1, 1]).round(4).tolist())
# silhouette_score
show(round(ml.silhouette_score([[0.0], [1.0], [10.0], [11.0]], [0, 0, 1, 1]), 4))
# calinski_harabasz_score
show(float(ml.calinski_harabasz_score([[0.0], [1.0], [10.0], [11.0]], [0, 0, 1, 1])))
# davies_bouldin_score
show(float(ml.davies_bouldin_score([[0.0], [1.0], [10.0], [11.0]], [0, 0, 1, 1])))
# contingency_matrix
show(ml.contingency_matrix([0, 0, 1, 1], [1, 1, 1, 0]).tolist())
# pair_confusion_matrix
show(ml.pair_confusion_matrix([0, 0, 1, 1], [0, 0, 1, 2]).tolist())
# rand_score
show(round(ml.rand_score([0, 0, 1, 1], [0, 0, 1, 2]), 6))
# adjusted_rand_score
show(round(ml.adjusted_rand_score([0, 0, 1, 1], [0, 0, 1, 2]), 6))
# fowlkes_mallows_score
show(round(float(ml.fowlkes_mallows_score([0, 0, 1, 1], [0, 0, 1, 2])), 6))
# mutual_info_score
show(round(float(ml.mutual_info_score([0, 0, 1, 1], [0, 0, 1, 1])), 6))
# expected_mutual_information
import numpy as np
show(round(float(ml.expected_mutual_information(np.array([[2, 0], [0, 2]]), 4)), 6))
# homogeneity_completeness_v_measure
show([round(float(v), 6) for v in ml.homogeneity_completeness_v_measure([0, 0, 1, 1], [0, 0, 1, 2])])
# homogeneity_score
show(round(float(ml.homogeneity_score([0, 0, 1, 1], [0, 0, 1, 2])), 6))
# completeness_score
show(round(float(ml.completeness_score([0, 0, 1, 1], [0, 0, 1, 2])), 6))
# v_measure_score
show(round(float(ml.v_measure_score([0, 0, 1, 1], [0, 0, 1, 2])), 6))
# normalized_mutual_info_score
show(round(float(ml.normalized_mutual_info_score([0, 0, 1, 1], [0, 0, 1, 2])), 6))
# adjusted_mutual_info_score
show(round(float(ml.adjusted_mutual_info_score([0, 0, 1, 1], [0, 0, 1, 2])), 6))
# ranking_curve
x, y, thresholds, there = ml.ranking_curve("roc", [0, 0, 1, 1], [0.1, 0.4, 0.35, 0.8])
show(x.tolist(), y.tolist(), there)
# ranking_average
show(ml.ranking_average("roc_auc", [[0], [0], [1], [1]], [[0.1], [0.4], [0.35], [0.8]])[0])
# ranking_pairs
show(ml.ranking_pairs([0, 1, 2], [[0.8, 0.1, 0.1], [0.2, 0.7, 0.1], [0.1, 0.3, 0.6]]))
# probability_loss
mean, total, off = ml.probability_loss("brier", [0, 1, 1, 0], [0.1, 0.9, 0.8, 0.3])
show(round(mean, 6), off)
# ranking_rows
show(ml.ranking_rows("coverage", [[1, 0, 0], [0, 0, 1]], [[0.75, 0.5, 1], [1, 0.2, 0.1]])[0])
