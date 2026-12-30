"""What SciPy has from Qhull, computed exactly by kernels of Sagebrush's own: Delaunay, HalfspaceIntersection, tsearch and
QhullError; ConvexHull is in _hull.py, Voronoi in _voronoi.py.  The work is done in lib/_packs, imported at the first use: a page
fetches it and its kernel only then.

SciPy promises no order of simplices, ridges and regions, and here it is another one than Qhull's: that of the points."""


class QhullError(RuntimeError):
    pass


def _side():
    from _packs import triangles_delaunay2 as side
    return side


def unmasked(points):
    """the points as an array of doubles in rows, checked as SciPy checks them"""
    import numpy as np
    if type(points).__name__ == "MaskedArray":
        raise ValueError("Input points cannot be a masked array")
    return np.ascontiguousarray(points, dtype=np.double)


class _Growing:
    @property
    def points(self):
        return self._points

    def close(self):
        """End incremental processing: no more points can be added."""
        self._incremental = False


class Delaunay(_Growing):
    """Delaunay(points, furthest_site=False, incremental=False, qhull_options=None)

    The Delaunay triangulation of points in two or more dimensions, given in rows.

    Every different point is a vertex, and no point is strictly inside the circle or sphere through a cell's vertices; both
    are decided exactly for the numbers given.  The cells are in `simplices` (indices of points; triangles counterclockwise),
    their neighbours in `neighbors` (-1 at the hull), points given again in `coplanar`.  Also: equations, transform,
    vertex_to_simplex, convex_hull, vertex_neighbor_vertices, paraboloid_scale, paraboloid_shift, and the methods find_simplex,
    plane_distance, lift_points, add_points and close.  A QhullError says that all points are on one line or in one hyperplane.

    The order of the cells is Sagebrush's own, not SciPy's (which leaves it open): they are sorted, a triangle starts at its least
    index, and in more dimensions the corners ascend but for the last two, which give the orientation.  More points on one circle
    or sphere than a cell has corners may be cut into other cells than Qhull's.  furthest_site=True is not in Sagebrush yet."""

    def __init__(self, points, furthest_site=False, incremental=False, qhull_options=None):
        _side().delaunay(self, unmasked(points), furthest_site, incremental, qhull_options)

    def add_points(self, points, restart=False):
        """Add points, given in rows, to a triangulation made with incremental=True.

        Everything is computed again, with or without restart."""
        _side().add_points(self, points, restart)

    @property
    def equations(self):
        """The hyperplanes of the cells lifted to the paraboloid: unit normals downwards, and offsets."""
        return _side().equations(self)

    @property
    def transform(self):
        """Affine maps to barycentric coordinates, one for each cell; NaN for a nearly degenerate one."""
        return _side().transform(self)

    @property
    def convex_hull(self):
        """The facets of the convex hull (edges in the plane) by their corners, in no particular order."""
        return _side().convex_hull(self)

    @property
    def vertex_neighbor_vertices(self):
        """(indptr, indices): the neighbours of vertex k are indices[indptr[k]:indptr[k+1]]."""
        return _side().vertex_neighbor_vertices(self)

    def find_simplex(self, xi, bruteforce=False, tol=None):
        """The cell that contains each point of xi, -1 for none.

        In the hull the answer is exact, the least index on a shared border.  A point outside still counts if its barycentric
        coordinates in some cell are at least -tol (100 eps if None)."""
        return _side().find_simplex(self, xi, tol)

    def lift_points(self, x):
        """The points of x on Qhull's paraboloid."""
        return _side().lift_points(self, x)

    def plane_distance(self, xi):
        """The distances of the lifted points of xi from the hyperplanes of all cells."""
        return _side().plane_distance(self, xi)


class HalfspaceIntersection:
    """HalfspaceIntersection(halfspaces, interior_point, incremental=False, qhull_options=None)

    The vertices of the intersection of half-spaces A x + b <= 0, rows [A, b], around a point inside, in 2 or more dimensions.

    intersections has each vertex once, rounded from its exact value; then, for an unbounded set, a row with inf for each
    extreme direction (Qhull lists points there that are not in the set).  dual_facets are the half-spaces that meet in
    each, dual_points, dual_vertices, dual_equations, dual_area and dual_volume SciPy's.  The order of the intersections is
    Sagebrush's own; SciPy leaves it open."""

    def __init__(self, halfspaces, interior_point, incremental=False, qhull_options=None):
        self._pack().start_intersection(self, halfspaces, interior_point, incremental, qhull_options)

    @staticmethod
    def _pack():
        from _packs import hulls_polytope_dd
        return hulls_polytope_dd

    def add_halfspaces(self, halfspaces, restart=False):
        """Add half-spaces to an intersection made with incremental=True (all of it is computed anew, with `restart` or without)."""
        self._pack().add_halfspaces(self, halfspaces)

    def close(self):
        """No more half-spaces will be added."""
        self._open = False

    @property
    def dual_volume(self):
        return self._pack().dual(self)[0]

    @property
    def dual_area(self):
        return self._pack().dual(self)[1]


def tsearch(tri, xi):
    """tri.find_simplex(xi), which SciPy recommends instead."""
    import warnings
    warnings.warn("`tsearch` is deprecated in favor of `Delaunay.find_simplex` and will be removed in SciPy 1.22.0.",
                  DeprecationWarning, stacklevel=2)
    return tri.find_simplex(xi)
