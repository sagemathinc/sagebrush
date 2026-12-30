"""The kernels of engine/algo-triangles-cdt: Delaunay triangulations in the plane, with constraints and of polygons, for
MATLAB's delaunay and delaunayTriangulation and sagebrush.geometry's triangulate_polygon.

All decisions are exact for the given doubles, and the triangles depend on the points alone: counterclockwise, the smallest
index first, sorted, and points on one circle joined to the one with the least x, then y."""

import numpy as np
import _algos

# the first number of a kernel's first result (engine/algos-triangles/src/cdt.rs)
_REACHABLE, _COLLINEAR, _NOT_FINITE, _BAD_INDEX, _CROSSING, _SHORT_RING, _TOUCH, _HOLE_OUTSIDE, _HOLE_IN_HOLE = range(1, 10)

_REFUSED = {
    _NOT_FINITE: "point {} has a coordinate that is not finite",
    _BAD_INDEX: "constraint {} names a point that doesn't exist",
    _CROSSING: "constraints {} and {} cross at a point that is not a vertex",
    _SHORT_RING: "ring {} has fewer than three distinct points",
    _TOUCH: "the ring edge from point {} touches point {}",
    _HOLE_OUTSIDE: "hole {} is not inside the outer ring",
    _HOLE_IN_HOLE: "hole {} is inside another hole",
}
_ERRORS = {-10: "more points or constraints than can be numbered", -11: "a check of the triangulation failed"}


class Refused(ValueError):
    """an input that has no triangulation: `what`, one of the names above, and `at`, the numbers in the message, from 0"""

    def __init__(self, what, at):
        self.what, self.at = what, at[:_REFUSED[what].count("{}")]
        super().__init__(_REFUSED[what].format(*self.at))


def _call(kernel, arrays, numbers=()):
    got = _algos.call("triangles", kernel, arrays, numbers)
    if type(got) is int:
        raise RuntimeError("Delaunay triangulation: " + _ERRORS.get(got, "the kernel refused the problem"))
    return got


def _status(got):
    what, *at = [int(x) for x in got[0].tolist()]
    if what > _COLLINEAR:
        raise Refused(what, at)
    return what


def _points(points):
    p = np.ascontiguousarray(points, dtype=np.float64)
    if p.ndim != 2 or p.shape[1] != 2:
        raise ValueError("the points must be an array of shape (n, 2)")
    return p


def _signed(a):
    """indices as int32, none as -1 (which the kernels give as 2**32 - 1)"""
    return a.astype(np.int32)


class Triangles:
    """triangles (t, 3); neighbours (t, 3), each opposite to its corner, -1 for none; constrained (t, 3), whether that side is on a
    constraint; inside (t); closed, whether the constraints are closed curves, so that inside alternates across them (else it
    is what can't be reached from outside); vertex_of (n), the first point equal to each.  Points on one line: no triangles."""


def triangulate(points, constraints=None):
    """The constrained Delaunay triangulation of n points (n, 2); constraints: pairs of indices (k, 2).  They may overlap, touch and
    pass through points, but not cross elsewhere (Refused)."""
    p = _points(points)
    ends = None
    if constraints is not None and len(constraints):
        c = np.asarray(constraints)
        if c.ndim != 2 or c.shape[1] != 2 or c.dtype.kind not in "iu":
            raise ValueError("the constraints must be an integer array of shape (k, 2)")
        bad = np.flatnonzero(((c < 0) | (c >= len(p))).any(axis=1))
        if bad.size:
            raise Refused(_BAD_INDEX, [int(bad[0])])
        ends = np.ascontiguousarray(c, dtype=np.uint32)
    got = _call("cdt", (p, ends))
    r, what = Triangles(), _status(got)
    if what == _COLLINEAR:
        r.triangles = r.neighbours = np.zeros((0, 3), np.int32)
        r.constrained, r.inside = np.zeros((0, 3), bool), np.zeros(0, bool)
    else:
        r.triangles, r.neighbours = _signed(got[1]), _signed(got[2])
        r.constrained, r.inside = got[3].astype(bool), got[4].astype(bool)
    r.closed = what != _REACHABLE
    r.vertex_of = _signed(got[-1])
    return r


def polygon(rings):
    """The triangles of a polygon with holes: rings, a list of arrays (n, 2), the outer one first, closed or not, in either
    direction.  Gives triangles (t, 3), indices through all rings in order, and neighbours (t, 3), -1 across a ring.  Rings that
    touch, cross or lie in the wrong place are Refused."""
    rings = [_points(r) for r in rings]
    if not rings:
        raise ValueError("a polygon needs an outer ring")
    starts = np.cumsum([0] + [len(r) for r in rings]).astype(np.uint32)
    got = _call("cdt-polygon", (np.concatenate(rings), starts))
    _status(got)
    return _signed(got[1]), _signed(got[2])


def locate(points, triangles, neighbours, asked, tol, every=False):
    """A triangle of a triangulated convex set that holds each of the points `asked` (m, 2), or -1: one whose barycentric
    coordinates there are all at least -tol.  every: the first such one, all triangles looked at."""
    got, = _call("cdt-locate", (_points(points), np.ascontiguousarray(triangles, dtype=np.uint32),
                                np.ascontiguousarray(neighbours).astype(np.uint32), _points(asked)), (tol, bool(every)))
    return _signed(got)
