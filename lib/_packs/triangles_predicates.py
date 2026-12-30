"""Exact signs of the determinants orient2d, orient3d, incircle and insphere (engine/algo-triangles-predicates), and the
points in a polygon by them.

A sign is that of the real number the coordinates give, never of a rounded one: 0 is exactly collinear, coplanar,
cocircular or cospherical.  Points are arrays (..., 2) or (..., 3) that broadcast as NumPy's do; the result is an int8
-1, 0 or 1 for each.  Integers are taken as they are: any that are float64s, and up to 64 bits where one isn't.  (A list
with a float in it is all float64 to NumPy, which rounds its large integers before they get here.)"""

import numpy as np
import _algos

_NAMES = ("orient2d", "orient3d", "incircle", "insphere")
_EXACT = 2 ** 53  # (float64 holds every integer up to here)


def _array(name, p, dim):
    try:
        p = np.asarray(p)
    except NotImplementedError:  # (integers that Sagebrush's int64 arrays don't hold)
        p = np.array(p, dtype=object)
    if p.dtype.kind not in "fiubO":
        raise TypeError(f"{name}: the coordinates must be real numbers, not {p.dtype}")
    if p.ndim == 0 or p.shape[-1] != dim:
        raise ValueError(f"{name}: a point has {dim} coordinates, in the last axis")
    if p.dtype.kind in "iu" and p.size and (int(p.max()) > _EXACT or int(p.min()) < -_EXACT):
        p = p.astype(object)
    return p


def _held(v):
    """whether an integer is a float64"""
    try:
        return int(float(v)) == v
    except OverflowError:
        return False


def _alike(name, points):
    """the points all as float64, or all as lists of integers below 2**63: none is rounded"""
    if all(p.dtype.kind != "O" for p in points):
        return False, [p.astype(np.float64) for p in points]
    lists = [p.reshape(-1).tolist() for p in points]
    if not all(isinstance(v, (int, float, np.integer, np.floating)) for q in lists for v in q):
        raise TypeError(f"{name}: the coordinates must be integers or floats")
    if all(isinstance(v, (float, np.floating)) or _held(int(v)) for q in lists for v in q):
        return False, [np.array([float(v) for v in q], np.float64).reshape(p.shape) for p, q in zip(points, lists)]
    if any(v - v != 0 for q in lists for v in q):
        raise ValueError(f"{name}: a coordinate is NaN or infinite")
    if any(v != int(v) for q in lists for v in q):
        raise ValueError(f"{name}: an integer that is no float64 and a fraction: one of them would be rounded")
    lists = [[int(v) for v in q] for q in lists]
    if any(not -2 ** 63 <= v < 2 ** 63 for q in lists for v in q):
        raise ValueError(f"{name}: an integer coordinate needs more than 64 bits")
    # (the kernels take no int64: the two halves of each, the low one first)
    return True, [np.array([h for v in q for h in (v & 0xffffffff, v >> 32 & 0xffffffff)], np.uint32).reshape(p.shape[:-1] + (-1,))
                  for p, q in zip(points, lists)]


def _signs(which, dim, points):
    name = _NAMES[which]
    points = [_array(name, p, dim) for p in points]
    shape = np.broadcast_shapes(*(p.shape[:-1] for p in points))
    rows = 1
    for s in shape:
        rows *= s
    if rows == 0:
        return np.zeros(shape, np.int8)
    whole, points = _alike(name, points)
    arrays = []
    for p in points:
        if p.size != p.shape[-1]:  # (one point goes in as one)
            p = np.broadcast_to(p, shape + p.shape[-1:])
        arrays.append(np.ascontiguousarray(p).reshape(-1))
    got = _algos.call("triangles", "predicates", arrays, (which, whole, rows))
    if type(got) is int:
        raise ValueError(f"{name}: a coordinate is NaN or infinite")
    return (got[0].astype(np.int8) - np.int8(1)).reshape(shape)[()]


def orient2d(a, b, c):
    """1 where a, b, c turn counterclockwise, -1 clockwise, 0 on one line."""
    return _signs(0, 2, (a, b, c))


def orient3d(a, b, c, d):
    """1 where a, b, c appear clockwise seen from d, -1 counterclockwise, 0 in one plane."""
    return _signs(1, 3, (a, b, c, d))


def incircle(a, b, c, d):
    """1 where d is inside the circle through a, b, c, which turn counterclockwise, -1 outside, 0 on it.  The other way
    round for clockwise a, b, c."""
    return _signs(2, 2, (a, b, c, d))


def insphere(a, b, c, d, e):
    """1 where e is inside the sphere through a, b, c, d with orient3d(a, b, c, d) = 1, -1 outside, 0 on it.  The other
    way round for orient3d = -1."""
    return _signs(3, 3, (a, b, c, d, e))


def inpolygon(x, y, xv, yv):
    """For each point 0 outside the polygon, 1 inside (its loops go around the point), 2 on an edge; or None if a vertex is
    infinite.  Vectors of float64; NaN vertices divide the loops, each of which is closed."""
    apart = np.isnan(xv) | np.isnan(yv)
    keep = ~apart
    loop = np.cumsum(apart)[keep]
    ax, ay = xv[keep], yv[keep]
    if not (np.isfinite(ax).all() and np.isfinite(ay).all()):
        return None
    n = len(ax)
    after = np.arange(1, n + 1)
    if n:
        new = np.flatnonzero(loop[1:] != loop[:-1]) + 1
        after[np.append(new - 1, n - 1)] = np.append(0, new)  # (a loop's last vertex goes back to its first)
    edges = np.stack([ax, ay, ax[after], ay[after]], axis=1).reshape(-1)
    return _algos.call("triangles", "predicates-inpolygon", [np.ascontiguousarray(v) for v in (x, y, edges)], ())[0]
