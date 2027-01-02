"""Relative extrema: the arguments and messages of SciPy 1.18.1's signal/_peak_finding.py (BSD-3-Clause, see NOTICE.md)."""

import numpy as np


def argrelextrema(data, comparator, axis=0, order=1, mode="clip"):
    """The positions, as nonzero gives them, of the values for which comparator(value, neighbour) holds for each of the
    `order` neighbours on both sides along axis.  Beyond an end the last value there counts (mode 'clip'), or the data
    go round ('wrap')."""
    if int(order) != order or order < 1:
        raise ValueError("Order must be an int >= 1")
    data = np.asarray(data)
    at = np.arange(data.shape[axis])
    found = np.ones(data.shape, bool)
    for shift in range(1, int(order) + 1):
        found &= comparator(data, np.take(data, at + shift, axis=axis, mode=mode))
        found &= comparator(data, np.take(data, at - shift, axis=axis, mode=mode))
        if not found.any():
            break
    return np.nonzero(found)


def argrelmin(data, axis=0, order=1, mode="clip"):
    """The positions of the values less than each of the `order` neighbours on both sides along axis.  Of a flat valley
    no position is given."""
    return argrelextrema(data, np.less, axis, order, mode)


def argrelmax(data, axis=0, order=1, mode="clip"):
    """The positions of the values greater than each of the `order` neighbours on both sides along axis.  Of a flat top
    no position is given; find_peaks gives its middle."""
    return argrelextrema(data, np.greater, axis, order, mode)
