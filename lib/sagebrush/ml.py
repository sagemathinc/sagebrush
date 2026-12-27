"""Clusters, Gaussian mixtures, and the measures of clusterings and rankings, for Sagebrush's scikit-learn package.

Each function is one call of a kernel in WebAssembly (engine/algo-density-*, -partition-*, -mixtures-*, -metrics-*), which is
fetched and compiled at the first call; importing this module loads none of it.  The rules, options and messages are those of
scikit-learn 1.9.1 where it has the method; where a result differs on purpose, the Python side named in the function says so.

This is the core under that package, not a module to import in a program: the public names are scikit-learn's.
"""

__all__ = ["dbscan", "hdbscan", "birch_tree", "mini_batch_kmeans", "bisecting_kmeans", "gaussian_mixture",
           "gaussian_mixture_posterior", "gaussian_mixture_log_density", "gaussian_mixture_start",
           "silhouette_samples", "silhouette_score", "calinski_harabasz_score", "davies_bouldin_score",
           "contingency_matrix", "pair_confusion_matrix", "rand_score", "adjusted_rand_score",
           "fowlkes_mallows_score", "mutual_info_score", "expected_mutual_information",
           "homogeneity_completeness_v_measure", "homogeneity_score", "completeness_score", "v_measure_score",
           "normalized_mutual_info_score", "adjusted_mutual_info_score", "ranking_curve", "ranking_average",
           "ranking_pairs", "probability_loss", "ranking_rows"]


# (the packs' Python sides are imported inside the functions: each needs its kernel's module, which a page fetches then)


def dbscan(X, eps=0.5, *, min_samples=5, metric="minkowski", metric_params=None, algorithm="auto", leaf_size=30, p=2,
           sample_weight=None, n_jobs=None):
    """DBSCAN clustering of the rows of X, or of a matrix of distances with metric="precomputed".

    A point with at least min_samples points (their weights' sum with sample_weight) within eps, itself among them, is a core
    point.  Returns the core points' row numbers and each row's cluster, -1 for noise.  algorithm, leaf_size and n_jobs are
    checked and change no result, but for algorithm with metric="braycurtis" and whole numbers, as in scikit-learn.
    """
    from _packs import density_dbscan as _side
    return _side.dbscan(X, eps, min_samples=min_samples, metric=metric, metric_params=metric_params,
                        algorithm=algorithm, leaf_size=leaf_size, p=p, sample_weight=sample_weight, n_jobs=n_jobs)


def hdbscan(X, *, min_cluster_size=5, min_samples=None, cluster_selection_epsilon=0.0, max_cluster_size=None,
            metric="euclidean", metric_params=None, alpha=1.0, algorithm="auto", cluster_selection_method="eom",
            allow_single_cluster=False, store_centers=None, merged=False):
    """HDBSCAN clustering of the rows of X, or of a matrix of distances with metric="precomputed" (inf: no connection).

    The result has labels_ (-1 noise, -2 infinite, -3 NaN), probabilities_, with store_centers "centroid", "medoid" or "both"
    centroids_ and medoids_, and dbscan_clustering(cut_distance, min_cluster_size=5).  merged=True, which scikit-learn doesn't
    have, merges equal heights at once: the clusters don't depend on the order of the rows, and few columns are much faster.
    """
    from _packs import density_hdbscan as _side
    return _side.fit(X, min_cluster_size=min_cluster_size, min_samples=min_samples,
                     cluster_selection_epsilon=cluster_selection_epsilon, max_cluster_size=max_cluster_size,
                     metric=metric, metric_params=metric_params, alpha=alpha, algorithm=algorithm,
                     cluster_selection_method=cluster_selection_method, allow_single_cluster=allow_single_cluster,
                     store_centers=store_centers, merged=merged)


def birch_tree(threshold=0.5, branching_factor=50):
    """BIRCH's tree of clustering features, empty.

    insert(X) puts the rows of X (dense or a SciPy sparse matrix) in, in their order, and can be called again with more; len()
    is the number of subclusters, centers, sizes and radii describe them, nearest(X) gives the number of the nearest one for
    each row, and ward(n_clusters) a label for each subcluster by Ward's clustering of their centres.
    """
    from _packs import partition_birch as _side
    return _side.Tree(threshold, branching_factor)


def mini_batch_kmeans(X, centers, batches, *, weights=None, counts=None, since=None, picks=None, tol=0.0,
                      max_no_improvement=10, reassignment_ratio=0.01, weighted_steps=True):
    """Mini-batch k-means of the rows of X from the given centres, one step for each of the batches (lists of row numbers).

    counts and since: the weights the centres have already, and the rows gone by since light centres were last looked for, both of
    an earlier result, to go on from its centers; since is needed with counts unless reassignment_ratio is 0.  The rules for
    stopping begin anew.  picks: for each batch
    min(len(centers), len(batch) // 2) different positions in it, whose rows replace centres lighter than reassignment_ratio
    times the heaviest; needed unless reassignment_ratio is 0.  tol is relative to the mean variance of X's columns, 0 turns
    that rule off; max_no_improvement: stop after so many steps without a new least smoothed inertia, or None.
    weighted_steps=False gives each row of a batch the weight 1, for batches that were drawn by weight.

    Returns labels, inertia, centers, counts, steps, stop ("batches", "tol" or "no improvement"), smoothed, replaced and since.
    """
    from _packs import partition_kmeans_variants as _side
    return _side.mini_batch(X, centers, batches, weights=weights, counts=counts, since=since, picks=picks, tol=tol,
                            max_no_improvement=max_no_improvement, reassignment_ratio=reassignment_ratio,
                            weighted_steps=weighted_steps)


def bisecting_kmeans(X, n_clusters, draws, *, weights=None, strategy="biggest_inertia", trials=1, max_iter=300,
                     tol=0.0, absolute_tol=False):
    """Bisecting k-means of the rows of X: the worst leaf is split in two until there are n_clusters.

    draws: uniform numbers in [0, 1), two for each trial of each of the n_clusters - 1 splits.  strategy: "biggest_inertia" or
    "largest_cluster".  tol is relative to the mean variance of X's columns, or a squared length with absolute_tol.

    Returns labels, inertia, centers, inertias and sizes (of each cluster), splits, tree, and the method predict(X).  With fewer
    than n_clusters different points there are fewer clusters.
    """
    from _packs import partition_kmeans_variants as _side
    return _side.bisecting(X, n_clusters, draws, weights=weights, strategy=strategy, trials=trials,
                           max_iter=max_iter, tol=tol, absolute_tol=absolute_tol)


def gaussian_mixture(X, n_components=1, *, covariance_type="full", tol=1e-3, reg_covar=1e-6, max_iter=100, n_init=1,
                     init_params="kmeans", weights_init=None, means_init=None, precisions_init=None,
                     random_state=None, earlier=None, verbose=0, verbose_interval=10, warn=None):
    """A Gaussian mixture of n_components fitted to the rows of X by expectation maximization, as GaussianMixture(...).fit(X).

    covariance_type: "full", "tied", "diag" or "spherical"; init_params: "kmeans", "k-means++", "random" or
    "random_from_data".  random_state: a numpy RandomState, a seed, or None for NumPy's own.  earlier: a result to go on from.
    warn is called with the text of each warning of convergence (None: warnings.warn).

    The result has weights_, means_, covariances_, precisions_, precisions_cholesky_, converged_, n_iter_, lower_bound_,
    lower_bounds_, and labels, the component of each row of X.
    """
    import warnings
    from numbers import Integral
    from _packs import mixtures_gmm_em as _side
    if isinstance(random_state, Integral):
        from numpy.random import RandomState
        random_state = RandomState(random_state)
    return _side.fit(X, n_components, covariance_type=covariance_type, tol=tol, reg_covar=reg_covar, max_iter=max_iter,
                     n_init=n_init, init_params=init_params, weights_init=weights_init, means_init=means_init,
                     precisions_init=precisions_init, random_state=random_state, earlier=earlier, verbose=verbose,
                     verbose_interval=verbose_interval, warn=warnings.warn if warn is None else warn)


def gaussian_mixture_posterior(X, mixture, covariance_type="full"):
    """What a Gaussian mixture says of each row of X: the logarithm of its density, the probability of each component, and the
    likeliest component.  mixture: a result of gaussian_mixture, or anything with its attributes.
    """
    from _packs import mixtures_gmm_em as _side
    return _side.probabilities(X, mixture, covariance_type)


def gaussian_mixture_log_density(X, mixture, covariance_type="full"):
    """The logarithm of a Gaussian mixture's density at each row of X, without the components' probabilities.
    """
    from _packs import mixtures_gmm_em as _side
    return _side.score_samples(X, mixture, covariance_type)


def gaussian_mixture_start(n_components, n_features, covariance_type="full", *, weights=None, means=None,
                           precisions=None):
    """The weights, means and precisions that a fit would start from, checked as gaussian_mixture checks them: a ValueError in
    scikit-learn's words for a wrong shape, weights that don't add up to 1, or precisions that aren't positive definite.
    Returns the three as float64 or float32 arrays, None for one that isn't given.
    """
    from _packs import mixtures_gmm_em as _side
    return (None if weights is None else _side.check_weights(weights, n_components),
            None if means is None else _side.check_means(means, n_components, n_features),
            None if precisions is None else _side.check_precisions(precisions, covariance_type, n_components, n_features))


def silhouette_samples(X, labels, *, metric="euclidean", **options):
    """The silhouette coefficient of each row of X: (b - a) / max(a, b), with a the mean distance to the other points of its
    cluster and b the least mean distance to the points of another one; 0 for a point alone in its cluster.  options are the
    metric's; metric="precomputed" takes a matrix of distances.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.silhouette_samples(X, labels, metric=metric, **options)


def silhouette_score(X, labels, *, metric="euclidean", sample_size=None, random_state=None, **options):
    """The mean silhouette coefficient of all rows of X, or of sample_size of them drawn at random.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.silhouette_score(X, labels, metric=metric, sample_size=sample_size, random_state=random_state,
                                  **options)


def calinski_harabasz_score(X, labels):
    """The spread between the clusters over the spread within them: B (n - k) / (W (k - 1)); 1.0 if W is 0.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.calinski_harabasz_score(X, labels)


def davies_bouldin_score(X, labels):
    """The mean over the clusters of the largest (s_k + s_l) / |c_k - c_l|, with s the mean distance of a cluster's points to its
    centroid c; the smaller the better.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.davies_bouldin_score(X, labels)


def contingency_matrix(labels_true, labels_pred, *, eps=None, sparse=False, dtype=None):
    """How many points have each pair of labels: a row for each true label, a column for each predicted one, both in order.
    dtype None is int64; eps is added to every count.
    """
    from _packs import metrics_cluster_metrics as _side
    more = {} if dtype is None else {"dtype": dtype}
    return _side.contingency_matrix(labels_true, labels_pred, eps=eps, sparse=sparse, **more)


def pair_confusion_matrix(labels_true, labels_pred):
    """[[TN, FP], [FN, TP]] over all ordered pairs of points; positive is a pair in one cluster.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.pair_confusion_matrix(labels_true, labels_pred)


def rand_score(labels_true, labels_pred):
    """The part of the pairs of points on which the clusterings agree.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.rand_score(labels_true, labels_pred)


def adjusted_rand_score(labels_true, labels_pred):
    """The Rand index, adjusted for chance: 1 for equal clusterings, 0 on average for random ones.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.adjusted_rand_score(labels_true, labels_pred)


def fowlkes_mallows_score(labels_true, labels_pred):
    """TP / sqrt((TP + FP) (TP + FN)) over the pairs of points.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.fowlkes_mallows_score(labels_true, labels_pred)


def mutual_info_score(labels_true, labels_pred, *, contingency=None):
    """The mutual information of the clusterings in nats, from their labels or from their contingency table.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.mutual_info_score(labels_true, labels_pred, contingency=contingency)


def expected_mutual_information(contingency, n_samples):
    """The mean mutual information of random clusterings with the clusters' sizes of this contingency table.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.expected_mutual_information(contingency, n_samples)


def homogeneity_completeness_v_measure(labels_true, labels_pred, *, beta=1.0):
    """Homogeneity (each cluster has points of one class), completeness (each class is in one cluster), and their weighted
    harmonic mean (1 + beta) h c / (beta h + c).
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.homogeneity_completeness_v_measure(labels_true, labels_pred, beta=beta)


def homogeneity_score(labels_true, labels_pred):
    """How far each cluster has points of one class only: 1 if all have.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.homogeneity_score(labels_true, labels_pred)


def completeness_score(labels_true, labels_pred):
    """How far the points of each class are in one cluster: 1 if all are.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.completeness_score(labels_true, labels_pred)


def v_measure_score(labels_true, labels_pred, *, beta=1.0):
    """The weighted harmonic mean of homogeneity and completeness.
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.v_measure_score(labels_true, labels_pred, beta=beta)


def normalized_mutual_info_score(labels_true, labels_pred, *, average_method="arithmetic"):
    """The mutual information over a mean of the two entropies: "arithmetic", "geometric", "min" or "max".
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.normalized_mutual_info_score(labels_true, labels_pred, average_method=average_method)


def adjusted_mutual_info_score(labels_true, labels_pred, *, average_method="arithmetic"):
    """The mutual information adjusted for chance: (MI - E) / (mean of the entropies - E).
    """
    from _packs import metrics_cluster_metrics as _side
    return _side.adjusted_mutual_info_score(labels_true, labels_pred, average_method=average_method)


def ranking_curve(kind, y, scores, weights=None, drop=False):
    """A curve of the ranking of labels y (0 and 1) by their scores.

    kind: "counts" (weights of the false and of the true positives at each distinct score, falling), "roc", "precision_recall"
    (x is the recall) or "det".  drop leaves out points between two others that change nothing.  Returns x, y, the thresholds,
    and which classes there are: "both", "positives" or "negatives".
    """
    from _packs import metrics_rank_metrics as _side
    return _side.curve(kind, y, scores, weights, drop)


def ranking_average(measure, y, scores, weights=None, how="macro", max_fpr=1.0):
    """The "roc_auc", "average_precision" or "partial_auc" (standardized, up to max_fpr) of matrices y (0 and 1) and scores.

    how: over the columns, alike ("macro") or by their positives ("weighted"), over the rows ("samples"), or for all cells as one
    ranking ("micro").  A part without one of the classes is NaN (average precision without positives: 0), and so is the mean if
    that part has weight.  Returns the mean, the parts and the parts' weights.
    """
    from _packs import metrics_rank_metrics as _side
    return _side.average(measure, y, scores, weights, how, max_fpr)


def ranking_pairs(y, scores, prevalence=False):
    """The mean area under the ROC curve over all pairs of classes (Hand and Till), alike or by the pairs' rows with prevalence.
    y holds class numbers from 0, scores a column for each class.  NaN if a class has no row.
    """
    from _packs import metrics_rank_metrics as _side
    return _side.pairs(y, scores, prevalence)


def probability_loss(kind, y, p, weights=None, single=False):
    """The "log" loss or "brier" score of probabilities p: a column for each class, or the probability of class 1.

    y holds class numbers from 0.  The Brier score of a matrix is the sum over all classes, not halved.  single: p came as float32,
    so log loss keeps float32's distance from 0 and 1, and a row's sum may be off by float32's rounding.  Returns the weighted mean,
    the weighted sum, and how many rows of p (a column for each class) with a weight above 0 don't add up to 1.
    """
    from _packs import metrics_rank_metrics as _side
    return _side.loss(kind, y, p, weights, single)


def ranking_rows(kind, right, scores, k=None, last=False, weights=None):
    """A measure of each row's ranking: "dcg" or "ndcg" (right: relevances), "top_k" accuracy (right: class numbers), "coverage",
    "ranking_loss" or "ranking_average_precision" (right: 0 and 1).

    Tied scores count as the mean over their orders, or with last=True the larger column number comes first.  Only the first k
    columns count, if k is given.  Returns the weighted mean and the rows' numbers.
    """
    from _packs import metrics_rank_metrics as _side
    return _side.rows(kind, right, scores, k, last, weights)
