"""Sagebrush's opt-in budgets for sklearn's allocations whose size is a count the caller controls beyond the size of
the input. sklearn.matrix_cells: a confusion matrix's n_labels x n_labels cells, StratifiedKFold's n_splits x n_classes
allocation and the Dummy estimators' n_samples x n_classes (or n_outputs) predictions. sklearn.resample_samples: the
samples resample draws past the input's own. Each is read with sagebrush.limit, unlimited by default (a grading context
or a policy sets a finite value), and checked before the allocation: a count over it is refused with MemoryError, and
nothing is allocated."""

MATRIX_CELLS = "sklearn.matrix_cells"
RESAMPLE_SAMPLES = "sklearn.resample_samples"


def budget(key, count, what):
    """Refuse (MemoryError) `count` elements of `what` if they are over Sagebrush's limit `key`."""
    import sagebrush

    try:
        lim = sagebrush.limit(key)
    except ValueError:
        # (an engine older than the key: no context can have set it there, so it is unlimited)
        return
    count = int(count)
    if count > lim:
        raise MemoryError(
            "%s needs %d elements, over Sagebrush's limit %r (%d): set a larger one, or use fewer"
            % (what, count, key, int(lim)))
