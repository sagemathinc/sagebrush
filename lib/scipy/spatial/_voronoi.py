"""scipy.spatial.Voronoi for Sagebrush, over the kernels of engine/algo-triangles-power-voronoi (in the plane) and
engine/algo-polygons-delaunay-nd (in more dimensions).

The arguments, attributes and messages are SciPy 1.18.1's; the diagram is not Qhull's.  Which points share a vertex is decided
from the exact coordinates, joining by a rule what their last digits may keep apart, and each vertex is rounded once: Qhull loses
vertices, and at last points, of data that lie far from the origin for their spacing.  The numbering differs: vertices, ridges
and regions come in the order of the points (SciPy's order is Qhull's and has no meaning), and regions in the plane run counterclockwise.
"""

import numpy as np

from ._qhull import QhullError, _Growing, unmasked


def _checked(points):
    points = unmasked(points)
    # (ascontiguousarray makes a number an array of one)
    if points.ndim != 2:
        raise ValueError("Input points array must have 2 dimensions.")
    if points.shape[0] == 0:
        raise ValueError("No points given")
    if points.shape[1] < 2:
        raise ValueError("Need at least 2-D data")
    if np.isnan(points).any():
        raise ValueError("Points cannot contain NaN")
    return points


class Voronoi(_Growing):
    """
    Voronoi(points, furthest_site=False, incremental=False, qhull_options=None)

    Voronoi diagram of points in 2 or more dimensions.

    Attributes: points, vertices, ridge_points (the pairs of points with a common ridge), ridge_vertices (the vertices of each
    ridge, -1 for infinity: in the plane its two ends, in space those around it in turn), regions (the vertices of each region,
    in the plane around it, -1 for infinity), point_region (the region of each point) and ridge_dict.  As in SciPy one region is empty: that of a point at infinity, which the option Qz adds.

    Differences from SciPy: the numbering of vertices, ridges and regions; points at the same place share the region of the
    first of them, and so do in 3 or more dimensions those that differ in every column by at most 4e-16 of that column's usual
    size, as 0.1 + 0.2 and 0.3 do.  Points that share a region have the same number in point_region.  Others keep their own,
    however near: the last row of a closed surface, which is often a little off the first, can have a tiny one; leaving
    such rows out avoids it.

    Which vertices are one is a rule: those that changes in the last digits of the coordinates can bring together, judged for each
    column by itself; a column of whole numbers counts as exact, up to 4.5e15.  A grid that was moved far away and back keeps some
    vertices apart, with very short ridges between them.  A ridge can be missing where its two regions hardly touch: where points
    lie on a common circle or sphere to nearly all their digits, where two points agree to 8 digits or more or columns differ 1e8
    times in size, and with times since 1970 that have fractions.  Whole numbers help, and times counted from the first one.

    furthest_site=True and options other than Qbb, Qc, Qz and Qx raise NotImplementedError.
    """

    def __init__(self, points, furthest_site=False, incremental=False, qhull_options=None):
        points = _checked(points)
        if furthest_site:
            raise NotImplementedError("scipy.spatial.Voronoi with furthest_site=True is not in Sagebrush yet")
        if qhull_options is None:
            options = {"Qbb", "Qc"} if incremental else {"Qbb", "Qc", "Qz"}
        else:
            options = set(qhull_options.encode("latin1").decode("latin1").split())
            if not options <= {"Qbb", "Qc", "Qz", "Qx"}:
                raise NotImplementedError("scipy.spatial.Voronoi with the Qhull options "
                                          f"{' '.join(sorted(options - {'Qbb', 'Qc', 'Qz', 'Qx'}))} is not in Sagebrush yet")
            if incremental and "Qz" in options:
                raise QhullError("Qhull option 'Qz' is not compatible with incremental mode")
        self._empty, self._shared = "Qz" in options, "Qc" in options
        self._incremental = bool(incremental)
        self.furthest_site = False
        self._update(points)

    def _update(self, points):
        n, d = points.shape
        if n < d + 1:
            raise QhullError(f"QH6214 qhull input error: not enough points({n}) to construct initial simplex (need {d + 2})")
        if not np.isfinite(points).all():
            raise QhullError("qhull input error: the points must be finite")
        if d > 2:
            from _packs import polygons_delaunay_nd as side
            got = side.diagram(points)
        else:
            from _packs import triangles_power_voronoi as side
            got = side.plane(points)
            got = None if got is side.FLAT else got[:2] + (got[2].tolist(),) + got[3:]
        if got is None:
            raise QhullError("QH6154 Qhull precision error: Initial simplex is flat (facet 1 is coplanar with the interior point)")
        vertices, ridges, ends, starts, corners, owner = got
        first = owner == np.arange(n)
        region = np.cumsum(first) - (0 if self._empty else 1)
        region = region[owner]
        if not self._shared:
            region[~first] = -1
        corners, starts = corners.tolist(), starts.tolist()
        regions = [corners[starts[i]:starts[i + 1]] for i in np.flatnonzero(first).tolist()]
        # (nothing of the object changes before the diagram is there)
        self._points = points
        self.ndim, self.npoints = d, n
        self.min_bound, self.max_bound = points.min(axis=0), points.max(axis=0)
        self.vertices, self.ridge_points, self.ridge_vertices = vertices, ridges, ends
        self.regions = [[]] + regions if self._empty else regions
        self.point_region = region.astype(np.intp)
        self._ridge_dict = None

    @property
    def ridge_dict(self):
        if self._ridge_dict is None:
            self._ridge_dict = dict(zip(map(tuple, self.ridge_points.tolist()), self.ridge_vertices))
        return self._ridge_dict

    def add_points(self, points, restart=False):
        """Add points to a diagram made with incremental=True.  (The diagram is made anew, whatever `restart` is.)"""
        if not self._incremental:
            raise RuntimeError("incremental mode not enabled or already closed")
        points = np.ascontiguousarray(points, dtype=np.double)
        if points.ndim != 2 or points.shape[1] != self._points.shape[1]:
            raise ValueError("invalid size for new points array")
        if np.isnan(points).any():
            raise ValueError("Points cannot contain NaN")
        if len(points):
            self._update(np.concatenate([self._points, points]))


Voronoi.__module__ = "scipy.spatial._qhull"
