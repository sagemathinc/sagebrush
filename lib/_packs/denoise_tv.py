"""Total-variation denoising (engine/algo-denoise-tv): the x that minimizes

    1/2 sum (y - x)**2  +  weight * (the total variation of x),

over the kernels of engine/algos-denoise/src/tv.rs.  `weight` has the meaning it has in scikit-image's denoise_tv_chambolle,
but the data is taken as it is, as doubles: integers are not scaled to 0 .. 1, and the result is always float64."""

import operator

import numpy as np
import _algos

_ERRORS = {-10: "{} must be finite (no NaN or infinity)",
           -11: "weight must not be negative",
           -12: "the numbers in {} are too large, too small or too far apart in size",
           -13: "y must have fewer than 2**31 elements"}


def _call(kernel, arrays, numbers, name="y and weight"):
    got = _algos.call("denoise", kernel, arrays, numbers)
    if type(got) is int:
        raise ValueError(_ERRORS[got].format(name))
    return got


def _reals(a, name):
    a = np.asarray(a)
    if a.dtype.kind not in "biufO":
        raise TypeError(f"{name} must be real numbers, not {a.dtype}")
    return np.ascontiguousarray(a, dtype=np.float64).reshape(a.shape)


def _check(weights):
    # (those that no edge uses too)
    if not np.isfinite(weights).all():
        raise ValueError(_ERRORS[-10].format("weight"))
    if (weights < 0).any():
        raise ValueError(_ERRORS[-11])


def anisotropic(y, weight, diagonals=False):
    """The minimizer for the sum of the absolute differences between neighbours, and `moved`.

    y: a signal, a picture or a volume (1 to 3 dimensions).  diagonals: a picture's diagonal neighbours count too.
    weight: a number; or one for each axis of y in order, with `diagonals` then one for the neighbours down and to the right and
    one for those down and to the left; or an array with these as its first axis and then y's shape, the weight between each
    element and its neighbour in that direction (what stands where there is no neighbour is not read).  For a signal, an array
    one shorter than y has the weight of each pair.

    No tolerance: each element is the exact minimizer's, correctly rounded.  Only for numbers of very different sizes
    (1 and 1e-30) is the data rounded first; then no element is further off than `moved`, which is otherwise 0."""
    y, weight, diagonals = _reals(y, "y"), _reals(weight, "weight"), bool(diagonals)
    if not 1 <= y.ndim <= 3:
        raise ValueError(f"y must have 1, 2 or 3 dimensions, not {y.ndim}")
    if diagonals and y.ndim != 2:
        raise ValueError(f"diagonals=True needs a y with 2 dimensions, not {y.ndim}")
    count = 4 if diagonals else y.ndim
    pairs = y.ndim == 1 and weight.shape == (max(0, y.size - 1),)
    each = weight.ndim > 1 and weight.shape == (count, *y.shape)
    if weight.ndim == 0:
        _check(weight)
        weight = np.full(count, weight)
    elif not each and not pairs:
        if weight.shape != (count,) or y.ndim == 1:
            shapes = f"({y.size - 1},)" if y.ndim == 1 and y.size else f"({count},)" if y.ndim > 1 else "(0,)"
            raise ValueError(f"weight must be a number or have the shape {shapes} or {(count, *y.shape)}, not {weight.shape}")
        _check(weight)

    long = [k for k in range(y.ndim) if y.shape[k] != 1]
    if len(long) < 2:
        # (one row, in whatever direction: a linear time, where the method for pictures can take very long)
        axis = long[0] if long else 0
        if each:
            weight, pairs = np.ascontiguousarray(weight[axis].reshape(-1)[:max(0, y.size - 1)]), True
        x, (moved,) = _call("tv-line", (y.reshape(-1), weight if pairs else None), (0 if pairs else weight[axis],))
        return x.reshape(y.shape), float(moved)
    # the kernel's directions: along a row, down, then a volume's planes or the two diagonals.  (A volume of one plane, or none, is a picture.)
    order = [1, 0, 2, 3] if diagonals else [1, 0] if y.ndim == 2 else [2, 1] if y.shape[0] < 2 else [2, 1, 0]
    dims = y.shape if y.ndim == 3 else (1, *y.shape)
    x, (moved,) = _call("tv-grid", (y, weight[order]), (*dims, diagonals, each))
    return x.reshape(y.shape), float(moved)


def path(y):
    """How the minimizer for a signal y depends on the weight: (weights, pieces, joined, start, rounded).

    With weight 0 it has `start` pieces (runs of equal elements).  From weights[i] on, up to the next, it has pieces[i]; with
    the last one, and any larger weight, it is the mean of y.  joined[k] is the i from which on elements k and k + 1 are equal, -1
    if they are equal in y.  The weights are the exact ones, correctly rounded, so one may be slightly below its exact value.
    rounded: as `moved` above, but how far elements of y were rounded."""
    y = _reals(y, "y")
    if y.ndim != 1:
        raise ValueError(f"y must have 1 dimension, not {y.ndim}")
    weights, pieces, joined, (start, rounded) = _call("tv-path", (y,), (), "y")
    return weights, pieces.astype(np.int64), joined.astype(np.int64) - 1, int(start), float(rounded)


def isotropic(y, weight, tol, max_iter=10000):
    """An approximation of the minimizer for a picture and the sum of sqrt(down**2 + right**2), the lengths of the differences to the
    neighbours below and to the right: (x, gap, distance, reached, n_iter).

    Two proved bounds, rounding included: the objective at x is at most `gap` above its minimum, and the Euclidean norm of
    x - minimizer is at most `distance`.  It stops when gap <= tol (then `reached` is True) or after max_iter rounds.  A start for
    tol: y.size * (white / 1000)**2 makes the root mean square error at most about a thousandth of white.  An offset that is large
    beside the differences in y costs accuracy: subtract it first."""
    y, weight, tol = _reals(y, "y"), float(weight), float(tol)
    max_iter = operator.index(max_iter)
    if y.ndim != 2:
        raise ValueError(f"y must have 2 dimensions, not {y.ndim}")
    if not tol >= 0:
        raise ValueError("tol must not be negative or NaN")
    if max_iter < 0:
        raise ValueError("max_iter must not be negative")
    # (rounds are counted in 32 bits: years of them)
    x, (gap, distance, reached, rounds) = _call("tv-plane", (y,), (*y.shape, weight, tol, min(max_iter, 2**32 - 1)))
    return x.reshape(y.shape), float(gap), float(distance), bool(reached), int(rounds)
