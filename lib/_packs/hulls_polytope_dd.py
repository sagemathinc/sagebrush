"""Exact intersections of half-spaces, over the kernel of engine/algo-hulls-polytope-dd, for scipy.spatial.

A double is taken for the number it is, so nothing here depends on a tolerance: a half-space belongs to a corner if its
equation holds there exactly.  Qhull, which SciPy calls, takes corners that differ by its rounding for one.
"""

from math import frexp, sqrt

import numpy as np

AREA = "hulls"
# what a call may take at first, and the least that is tried: the kernels' memory can't be told from the input
# (engine/algos-hulls/src/polytope_dd.rs)
_START, _LEAST = 2.0 ** 28, 2.0 ** 22


def _call(kernel, arrays, numbers):
    """The results of a kernel, which gets as much memory as it turns out to need: a MemoryError where the host has less."""
    import _algos
    budget, short = _START, 0.0
    while True:
        try:
            got = _algos.call(AREA, kernel, arrays, (budget, *numbers))
        except MemoryError:
            # the most there is room for, if that is worth another call
            low, high = max(_LEAST, short), budget
            sizes = [0 if a is None else a.size for a in arrays]
            while high > 1.1 * low:
                middle = sqrt(low * high)
                try:
                    _algos.room(AREA, kernel, sizes, (middle, *numbers))
                    low = middle
                except MemoryError:
                    high = middle
            if low <= 1.2 * max(_LEAST, short):
                raise
            got = _algos.call(AREA, kernel, arrays, (low, *numbers))
            if type(got) is not int and got[0][0] == 1:
                raise MemoryError("%s: more memory is needed than there is room for: about %d MB were not enough" % (kernel, low // 1e6))
        if type(got) is int:
            raise ValueError("the numbers must be finite")
        if got[0][0] != 1:
            return got
        short, budget = budget, max(4 * budget, min(1.5 * float(got[0][1]), 16 * budget))


def _wide(X):
    """how many bytes the numerator and the denominator of a double in X have together at most"""
    a = np.abs(X[X != 0])
    if not a.size:
        return 16
    top, low = float(a.max()).as_integer_ratio(), float(a.min())
    # (the lowest bit of a double x is 2^-52 of the power of 2 below it, or 2^-1074)
    bits = max(53, top[0].bit_length()) + max(1, min(1075, 54 - frexp(low)[1]))
    return bits // 8 + 2



def _error(text):
    from scipy.spatial._qhull import QhullError
    return QhullError(text)


# Options of Qhull that change nothing here: facets are always cut into simplices (Qt), never merged (Qx) or moved (QJ), and
# nothing is printed (Pp).
_SAME = {"Qt", "Qc", "Qx", "QJ", "Pp", "Qw", "Q12", "Qz", "Qs", "Qi", "i"}


def _options(text):
    if text is None:
        return
    if not isinstance(text, str):
        raise AttributeError("'%s' object has no attribute 'encode'" % type(text).__name__)
    for o in text.split():
        # (QGn: which facets of the dual a point sees, which nothing here shows)
        if o not in _SAME and not (o[:2] == "QG" and o[2:].lstrip("-").isdigit()):
            raise NotImplementedError("the option %r of Qhull is not supported in Sagebrush, whose intersections are exact" % o)


def _more(old, new, is_open, what="points"):
    if not is_open:
        raise RuntimeError("incremental mode not enabled or already closed")
    new = np.ascontiguousarray(new, dtype=np.double)
    if new.ndim != 2 or new.shape[1] != old.shape[1]:
        raise ValueError("invalid size for new %s array" % what)
    # (as SciPy: `restart` starts the computation again, with the old rows too; here that is always so)
    return np.concatenate([old, new])


# ------------------------------------------------------------------ intersections of half-spaces

def _corners(A):
    """The corners of {x : A[:, :-1] x + A[:, -1] <= 0}, and of its extreme rays their directions; the rows of A that are
    equalities at each, of those that are needed.  None if it has no corner, or lies in a hyperplane."""
    got = _call("polytope-dd-corners", (np.ascontiguousarray(A),), (A.shape[1] - 1, _wide(A)))
    if got[0][0] != 0:
        return None
    head, places, starts, rows = got
    starts, rows = starts.tolist(), rows.tolist()
    return int(head[1]), places, [rows[a:b] for a, b in zip(starts, starts[1:])]


def _fill_corners(h, A, x):
    n, d = A.shape[0], A.shape[1] - 1
    if n == 0:
        raise ValueError("No points given")
    if x.ndim != 1 or x.shape[0] != d:
        raise ValueError("Feasible point must be a (ndim-1,) array")
    if d < 2:
        raise _error("QH6050 qhull error: dimension %d must be > 1" % d)
    if np.isnan(A).any():
        raise ValueError("Points cannot contain NaN")
    if np.isinf(A).any():
        raise _error("qhull input error: the halfspaces must be finite")
    with np.errstate(all="ignore"):
        inside = -(A[:, :-1] @ x + A[:, -1])
    bad = np.flatnonzero(~(inside > 0))
    if bad.size:
        k = int(bad[0])
        raise _error("QH6023 qhull input error: feasible point is not clearly inside halfspace\nfeasible point: %s\n     halfspace: %s\n"
                     "     at offset: %g  and distance: %g\nThe halfspace was at index %d"
                     % (" ".join("%6.4g" % v for v in x), " ".join("%6.4g" % v for v in A[k, :-1]), A[k, -1], -inside[k], k))
    if n <= d:
        raise _error("QH6214 qhull input error: not enough points(%d) to construct initial simplex (need %d)" % (n, d + 1))
    got = _corners(A)
    if got is None:
        raise _error("QH6154 Qhull precision error: Initial simplex is flat (the intersection of the halfspaces has no vertex)")
    k, places, rows = got
    h.halfspaces, h.interior_point, h.ndim, h.nineq, h.npoints = A, x, d, n, n
    h.dual_points = A[:, :-1] / inside[:, None]
    h.min_bound, h.max_bound = h.dual_points.min(axis=0), h.dual_points.max(axis=0)
    h.dual_facets = rows
    # the plane y.z = 1 of the dual that belongs to the corner x + y; through the origin for a ray, whose corner is at
    # infinity (as in SciPy: inf where it goes, and NaN across)
    N = places.copy()
    N[:k] -= x
    size = np.abs(N).max(axis=1, keepdims=True)
    N = N / size
    more = np.sqrt((N * N).sum(axis=1, keepdims=True))
    N = N / more
    h.dual_equations = np.concatenate([N, np.concatenate([-1 / (size[:k] * more[:k]), np.full((len(N) - k, 1), -0.0)])], axis=1)
    h.intersections = places.copy()
    with np.errstate(all="ignore"):
        h.intersections[k:] = places[k:] / 0.0
    used = np.array(sorted({i for r in rows for i in r}), dtype=np.int64)
    if d == 2:
        # (counterclockwise in the plane, as SciPy's manual promises; SciPy 1.18.1 gives them in increasing order)
        P = h.dual_points[used]
        P = P - P.mean(axis=0)
        used = used[np.argsort(np.arctan2(P[:, 1], P[:, 0]), kind="stable")]
        used = np.roll(used, -int(np.argmin(used)))
    h.dual_vertices = used
    h._dual = None


def start_intersection(h, halfspaces, interior_point, incremental, options):
    x = np.ascontiguousarray(interior_point, dtype=np.double)
    A = np.ascontiguousarray(halfspaces, dtype=np.double)
    if A.ndim != 2:
        raise IndexError("tuple index out of range") if A.ndim < 2 else ValueError("the halfspaces must be a 2-D array")
    _options(options)
    _fill_corners(h, A, x)
    h._open = bool(incremental)


def add_halfspaces(h, halfspaces):
    _fill_corners(h, _more(h.halfspaces, halfspaces, h._open, "halfspaces"), h.interior_point)


def dual(h):
    """(volume, area) of the hull of the dual points"""
    if h._dual is None:
        if h.ndim > 3:
            from _packs.polygons_delaunay_nd import hull
        else:
            from _packs.hulls_hull_exact import hull
        H = hull(h.dual_points)
        h._dual = (0.0, 0.0) if H is None else H[4:6]
    return h._dual
