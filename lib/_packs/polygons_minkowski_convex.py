"""The Minkowski sum of two polytopes in the plane or in space (engine/algo-polygons-minkowski-convex), exact, for
sagebrush.geometry.minkowski_sum."""

from collections import namedtuple
from fractions import Fraction

import numpy as np
import _algos


def _coded(points, n, d):
    """The coordinates as the kernel reads them: numerators of n bytes, each with its denominator of d bytes (0: none)."""
    def number(x):
        top = x.numerator.to_bytes(n, "little", signed=True)
        return top + x.denominator.to_bytes(d, "little", signed=True) if d else top
    return np.frombuffer(b"".join([number(x) for p in points for x in p]), dtype=np.uint8)


def minkowski_sum(A, B):
    """The sum of the convex hulls of A and B, lists of points with 2 or 3 coordinates, ints or Fractions.

    (pairs, facets): each vertex once as [i, j], for A[i] + B[j]; and the facets as lists of places in `pairs`,
    counterclockwise from outside.  In the plane facets is None and the vertices go counterclockwise; a flat sum in space
    has one facet, a segment or a point none.  None: more points than the kernel numbers."""
    dim = len(A[0])
    numbers = [x for P in (A, B) for p in P for x in p]
    n = max(x.numerator.bit_length() for x in numbers) // 8 + 1
    d = max(x.denominator.bit_length() for x in numbers)
    d = 0 if d == 1 else d // 8 + 1
    arrays = _coded(A, n, d), _coded(B, n, d)
    # (of |A| |B| possible vertices a sum in space mostly has two to five times |A| + |B|: only as many as are allowed
    # count in the memory asked for)
    most, all_ = 8 * (len(A) + len(B)) + 64, len(A) * len(B)
    while True:
        got = _algos.call("polygons", "minkowski_sum", arrays, (dim, n, d, min(most, all_)))
        if got != -10:
            break
        most *= 2
    if type(got) is int:
        return None
    pairs = got[0].tolist()
    if dim == 2:
        return pairs, None
    corners, starts = got[1].tolist(), got[2].tolist()
    return pairs, [corners[i:j] for i, j in zip(starts, starts[1:])]


def _nearest(x):
    """the float nearest to a Fraction; infinite beyond the largest"""
    try:
        return float(x)
    except OverflowError:
        return float("inf") if x > 0 else float("-inf")


MinkowskiSum = namedtuple("MinkowskiSum", "vertices pairs facets")


def convex_sum(a, b):
    """The Minkowski sum of two convex polygons or polytopes: all p + q with p in the convex hull of a and q in that of b.

    a, b: the points of each, arrays of shape (n, 2) or (n, 3), in any order; points inside the hull don't matter.
    Integers and floats are taken as they are, and what is a vertex is decided exactly.

    The result: vertices, an array (of int64 for integers with sums up to 2^53, else of floats, each the nearest to the
    exact sum); pairs, for each vertex the rows (i, j) of a and
    b it is the sum of; facets, None in the plane, where the vertices go counterclockwise, and in space for each facet the
    list of its vertices, counterclockwise from outside.  A flat sum in space has one facet, a segment or a point none."""
    a, b = np.asarray(a), np.asarray(b)
    for p in (a, b):
        if p.ndim != 2 or p.shape[1] not in (2, 3) or not len(p):
            raise ValueError("the points must be arrays of shape (n, 2) or (n, 3), with at least one point each")
        if p.dtype.kind not in "iuf":
            raise TypeError("the coordinates must be integers or floats")
        if p.dtype.kind == "f" and not np.isfinite(p).all():
            raise ValueError("the coordinates must be finite")
    if a.shape[1] != b.shape[1]:
        raise ValueError("the points of a and b must have the same number of coordinates")
    exact = [[[Fraction(x) for x in p] for p in P.tolist()] for P in (a, b)]
    got = minkowski_sum(*exact)
    if got is None:
        raise ValueError("too many points for 32-bit numbers")
    pairs = np.array(got[0], dtype=np.int64).reshape(-1, 2)
    # (added as they are, small integers would wrap)
    sums = [[p + q for p, q in zip(exact[0][i], exact[1][j])] for i, j in got[0]]
    whole = a.dtype.kind != "f" and b.dtype.kind != "f" and all(abs(x) <= 2 ** 53 for p in sums for x in p)
    vertices = np.array([[int(x) if whole else _nearest(x) for x in p] for p in sums], dtype=np.int64 if whole else np.float64)
    return MinkowskiSum(vertices, pairs, got[1])
