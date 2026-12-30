"""The kernel of convex hulls (engine/algo-hulls-hull-exact), for scipy.spatial.ConvexHull and MATLAB's convhull
(lib/_matlab_geometry.py)."""

from fractions import Fraction

import numpy as np
import _algos

_ERRORS = {-10: "Points cannot contain infinities", -11: "too many points: their numbers have 32 bits",
           -12: "the convex hull failed an internal check"}


def _call(kernel, points, *numbers):
    got = _algos.call("hulls", kernel, (points,), (len(points), points.shape[1], *numbers))
    if type(got) is int and got in _ERRORS:
        raise (ValueError if got == -10 else RuntimeError)(_ERRORS[got])
    return got


def hull(points, boundary=False):
    """The exact convex hull of the rows of a float64 array, C-contiguous, with 2 or 3 finite columns.

    None if they lie in a line (in space: in a plane).  Else vertices (counterclockwise in the plane, increasing in space),
    simplices (counterclockwise from outside), neighbors and equations as ConvexHull has them, the volume, the area, and
    with `boundary` rows [point, simplex, nearest vertex] for the points that are on the boundary and aren't vertices."""
    # First a quick look for the points in the interior: the hull is given room for all its points to be vertices.
    keep, (low, high) = _call("hull-exact-keep", points)
    some = len(keep) < len(points)
    keep = keep.astype(np.int32)
    got = _call("hull-exact", points[keep] if some else points, low, high, boundary)
    if type(got) is int:
        return None
    vertices, simplices, neighbors, equations, (volume, area), rest = got
    vertices, simplices, neighbors, rest = [a.astype(np.int32) for a in (vertices, simplices, neighbors, rest)]
    if some:
        vertices, simplices = keep[vertices], keep[simplices]
        rest[:, 0], rest[:, 2] = keep[rest[:, 0]], keep[rest[:, 2]]
    return vertices, simplices, neighbors, equations, float(volume), float(area), rest


def visible(points, simplices, equations, x):
    """Which simplices of a hull of `points` the point x is strictly beyond, exactly."""
    normals, offsets = equations[:, :-1], equations[:, -1]
    with np.errstate(all="ignore"):
        s = normals @ x + offsets
        sure = np.abs(s) > 1e-14 * (np.abs(normals) @ np.abs(x) + np.abs(offsets)) + 1e-300
    good = s > 0
    unsure = np.flatnonzero(~(sure & np.isfinite(s)))
    if len(unsure):
        if points.shape[1] > 3:
            for i in unsure.tolist():
                good[i] = _side(points, simplices[i], x, normals[i]) > 0
            return good
        exact = lambda row: [Fraction(v) for v in row.tolist()]
        q = exact(x)
        for i in unsure.tolist():
            a, *others = [exact(points[k]) for k in simplices[i].tolist()]
            rows = [[u - v for u, v in zip(p, a)] for p in (*others, q)]
            if len(rows) == 2:
                (a, b), (c, d) = rows
                good[i] = a * d - b * c < 0
            else:
                (a, b, c), (d, e, f), (g, h, k) = rows
                good[i] = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g) > 0
    return good


def matlab(points, collinear):
    """MATLAB's convhull: None, or the numbers of the points (from 1) and the volume.  In the plane once around,
    counterclockwise, the first again at the end, and with `collinear` also the points between two vertices; in space
    the triangles."""
    got = hull(points, collinear and points.shape[1] == 2)
    if got is None:
        return None
    k, triangles, _, _, volume, _, rest = got
    if points.shape[1] == 3:
        return triangles + 1.0, volume
    if len(rest):
        # by edge, and along each from its first end: the coordinate that changes more is monotone on it
        edge = rest[:, 1]
        a, b, p = points[triangles[edge, 0]], points[triangles[edge, 1]], points[rest[:, 0]]
        step = b / 2 - a / 2
        axis = np.argmax(np.abs(step), axis=1)
        row = np.arange(len(rest))
        along = np.where(step[row, axis] < 0, -p[row, axis], p[row, axis])
        # (equal points: the first; a copy of a vertex has the coordinates of one end)
        other = np.any(p != a, axis=1) & np.any(p != b, axis=1)
        order = [i for i in np.lexsort((rest[:, 0], along, edge)).tolist() if other[i]]
        between = [[] for _ in range(len(k))]
        last = None
        for i in order:
            this = (int(edge[i]), *p[i].tolist())
            if this != last:
                between[this[0]].append(int(rest[i, 0]))
            last = this
        k = np.array([v for i, u in enumerate(k.tolist()) for v in (u, *between[i])])
    return np.append(k, k[0]) + 1.0, volume


def _side(X, corners, p, normal):
    """1, 0 or -1: the point p is outside, on or inside the plane through the rows `corners` of X, exactly"""
    Q = [[Fraction(v) for v in X[i].tolist()] for i in np.asarray(corners).tolist()]
    p = [Fraction(v) for v in p.tolist()]

    def sign(last):
        A = [[a - b for a, b in zip(q, Q[0])] for q in Q[1:]] + [last]
        s = 1
        for c in range(len(A)):
            k = next((i for i in range(c, len(A)) if A[i][c]), None)
            if k is None:
                return 0
            if k != c:
                A[c], A[k], s = A[k], A[c], -s
            if A[c][c] < 0:
                s = -s
            for r in A[c + 1:]:
                if r[c]:
                    f = r[c] / A[c][c]
                    for j in range(c, len(r)):
                        r[j] -= f * A[c][j]
        return s
    # (the normal is rounded, but it points outside)
    return sign([a - b for a, b in zip(p, Q[0])]) * sign([Fraction(v) for v in normal.tolist()])
