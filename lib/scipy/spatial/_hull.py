"""scipy.spatial.ConvexHull, over the exact hulls of lib/_packs/hulls_hull_exact.py (in the plane and in space) and
lib/_packs/polygons_delaunay_nd.py (in more dimensions)."""

import numpy as np

from ._qhull import QhullError, _Growing, unmasked

# Options of Qhull's that change nothing in an exact hull: how it treats rounding, what it prints and checks.  (Qt, triangles
# only, is always on, as in SciPy.)
_NO_EFFECT = {"Qt", "QJ", "Qx", "Qs", "Qw", "Q11", "Q12", "C-0", "i", "Pp", "Tv", "FA"}


class ConvexHull(_Growing):
    """ConvexHull(points, incremental=False, qhull_options=None)

    The convex hull of points in 2 or more dimensions: points, vertices (indices; counterclockwise in the plane, in input
    order otherwise), simplices, neighbors, equations, coplanar, good, volume, area, min_bound, max_bound; with
    incremental=True also add_points and close.

    The hull is that of the numbers as given, in exact arithmetic: a point outside the hull of the others by one rounding error
    is a vertex, and only points that lie exactly in a line or plane are refused as flat (in more than 3 dimensions also
    those in a hyperplane but for the rounding of their coordinates).  SciPy's Qhull joins facets that are within
    rounding errors of one another, and refuses points that are nearly flat.

    The order of the simplices is Sagebrush's own, not SciPy's (which leaves it open), and a facet with more corners than a
    simplex may be cut in another way; in 2 and 3 dimensions the corners of each simplex are counterclockwise seen from outside.  Of
    Qhull's options, Qc, QGn and QG-n act as in SciPy; Qt is always on; those that only concern rounding or printing are taken and do
    nothing (QJ too: no point is moved); any other raises NotImplementedError."""

    def __init__(self, points, incremental=False, qhull_options=None):
        points = unmasked(points)
        options = "" if qhull_options is None else qhull_options.encode("latin1").decode("latin1")
        self._coplanar = False
        self._seen_from = None
        for o in options.split():
            if o == "Qc":
                self._coplanar = True
            elif o[:2] == "QG" and o[2 + (o[2:3] == "-"):].isdigit():
                if self._seen_from is not None:
                    raise QhullError("qhull option error: good point already defined for option 'QGn'")
                self._seen_from = (int(o[2:].lstrip("-")), o[2] == "-")
            elif o not in _NO_EFFECT:
                raise NotImplementedError(f"scipy.spatial.ConvexHull: the option {o!r} of Qhull is not supported in "
                                          "Sagebrush. The hull is computed exactly, without Qhull")
        if points.ndim < 2:  # (what SciPy raises for one point, a number or an empty list)
            raise IndexError("tuple index out of range")
        if points.ndim != 2:
            raise ValueError("`points` should be a 2-dimensional array")
        self._make(points)
        self._incremental = bool(incremental)

    def _make(self, points):
        n, d = points.shape
        if d < 2:
            raise ValueError("Need at least 2-D data")
        if n == 0:
            raise ValueError("No points given")
        if np.isnan(points).any():
            raise ValueError("Points cannot contain NaN")
        need = d + 1 + (self._seen_from is not None)
        if n < need:
            raise QhullError(f"QH6214 qhull input error: not enough points({n}) to construct initial simplex (need {need})")
        if not np.isfinite(points).all():
            raise QhullError("qhull input error: the points must be finite")
        use, others = points, None
        if self._seen_from is not None:
            q, hidden = self._seen_from
            if q >= n:
                raise QhullError(f"QH6150 qhull input error: either QGn or QVn point is > p{n - 1}")
            others = np.delete(np.arange(n, dtype=np.int32), q)
            use = points[others]
        from _packs import hulls_hull_exact as _side
        if d > 3:
            from _packs import polygons_delaunay_nd
            got = polygons_delaunay_nd.hull(use, self._coplanar)
        else:
            got = _side.hull(use, self._coplanar)
        if got is None:
            same = np.flatnonzero(use.min(axis=0) == use.max(axis=0))
            if d > 3:
                raise QhullError("QH6154 Qhull precision error: Initial simplex is flat (the points lie in a hyperplane, but for "
                                 "the rounding of their coordinates)")
            if len(same):
                raise QhullError(f"QH6013 qhull input error: input is less than {d}-dimensional since all points have the same "
                                 f"{'xyz'[same[0]]} coordinate {use[0, same[0]]:4.4g}")
            raise QhullError("QH6154 Qhull precision error: Initial simplex is flat (the points lie in a "
                             + ("line)" if d == 2 else "plane)"))
        vertices, simplices, neighbors, equations, volume, area, coplanar = got
        good = None
        if others is not None:
            good = _side.visible(use, simplices, equations, points[q])
            if hidden:
                good = ~good
            vertices, simplices = others[vertices], others[simplices]
            coplanar[:, 0], coplanar[:, 2] = others[coplanar[:, 0]], others[coplanar[:, 2]]
        self.simplices, self.neighbors, self.equations = simplices, neighbors, equations
        self.coplanar, self.good, self.volume, self.area = coplanar, good, volume, area
        self._vertices, self.nsimplex = vertices, len(simplices)
        self._points, self.ndim, self.npoints = points, d, n
        self.min_bound, self.max_bound = points.min(axis=0), points.max(axis=0)

    @property
    def vertices(self):
        return self._vertices

    def add_points(self, points, restart=False):
        """Add points to a hull made with incremental=True.  (The hull is made anew from all points, whatever `restart`
        says.)"""
        if not self._incremental:
            raise RuntimeError("incremental mode not enabled or already closed")
        points = np.ascontiguousarray(points, dtype=np.double)
        if points.ndim != 2 or points.shape[1] != self._points.shape[1]:
            raise ValueError("invalid size for new points array")
        if len(points):
            self._make(np.concatenate([self._points, points], axis=0))


ConvexHull.__module__ = "scipy.spatial._qhull"
