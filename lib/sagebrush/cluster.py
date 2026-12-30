__doc__ = """Clusters around medoids, and how many clusters there are.

    from sagebrush.cluster import k_medoids
    k_medoids([[0.0], [1.0], [2.0], [10.0], [11.0], [12.0]], 2).medoids     # [1, 4]

    k_medoids             k of the points, such that all are near one of them
    k_medoids_line        the optimum for numbers on a line
    k_medoids_gap         how clearly each point belongs to its medoid
    gap_statistic         the gap statistic for k = 1, 2, ...
    choose_k              the number of clusters from its curve, by one of five rules
    consensus_clustering  clusters that agree over many resamples
    consensus_calibrate   the ambiguity of data without clusters, to compare with
    consensus_delta       the relative change of the area from k to k + 1

scikit-learn's clusterings are in sklearn.cluster, linkage and k-means also in scipy.cluster.

Each is also in `sagebrush` itself: sagebrush.k_medoids.  Each has its own help, help(sagebrush.cluster.k_medoids).
"""

from _sagebrush_homes import subject as _subject

# (a function comes from its file in lib/_packs, and its kernel, at the first use)
__all__, __getattr__, __dir__ = _subject("sagebrush.cluster")
