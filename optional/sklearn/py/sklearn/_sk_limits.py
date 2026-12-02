"""Sagebrush's opt-in budgets for sklearn's allocations whose size is a count the caller controls beyond the size of
the input. sklearn.matrix_cells: a confusion matrix's n_labels x n_labels cells, StratifiedKFold's n_splits x
n_classes allocation, the Dummy estimators' n_samples x n_classes (or n_outputs) predictions, the dense
preprocessing expansions, the linear models' n_features x n_targets coefficients, n_samples x n_targets
predictions and Ridge's Gram matrix, and KMeans's n_samples x n_clusters distances and n_clusters x n_features
centers (an array init's cells charged before check_array copies it). sklearn.resample_samples: the samples
resample draws past the input's own. Each is read with sagebrush.limit, unlimited by default (a grading context or a
policy sets a finite value), and checked before the allocation: a count over it is refused with MemoryError, and
nothing is allocated."""

MATRIX_CELLS = "sklearn.matrix_cells"
RESAMPLE_SAMPLES = "sklearn.resample_samples"


def budget(key, factors, what):
    """Refuse (MemoryError) the product of `factors` (a count, or a tuple of counts) elements of `what` if it is over
    Sagebrush's limit `key`. Each factor is made a Python int (operator.index) before they are multiplied, so a NumPy
    integer factor (an X.shape[0], say) can't wrap the product around to a small or negative count."""
    import operator

    import sagebrush

    if not isinstance(factors, tuple):
        factors = (factors,)
    count = 1
    for f in factors:
        count *= operator.index(f)
    try:
        lim = sagebrush.limit(key)
    except ValueError:
        # (an engine older than the key: no context can have set it there, so it is unlimited)
        return
    if count > lim:
        raise MemoryError(
            "%s needs %d elements, over Sagebrush's limit %r (%d): set a larger one, or use fewer"
            % (what, count, key, int(lim)))


def limit_value(key):
    """Sagebrush's limit `key` as an int, or None where it is unlimited (the default)."""
    import sagebrush

    try:
        lim = sagebrush.limit(key)
    except ValueError:
        # (an engine older than the key: unlimited, as budget reads it)
        return None
    return None if lim == float("inf") else int(lim)
