"""Qhull geometry. Adapted from SciPy 1.18.1 spatial/_qhull.pyx (NOTICE.md)."""
import warnings
import numpy as np
from _spatial_qhull import compute, transforms, locate


class QhullError(RuntimeError):
    """Qhull could not construct the requested geometry."""


def _rows(packed):
    data = packed.tolist()
    rows = []
    i = 0
    while i < len(data):
        end = i + 1 + data[i]
        rows.append(data[i+1:end])
        i = end
    return rows


class _Hull:
    def _build(self, mode, points, incremental, options, furthest=False, interior=None):
        if incremental:
            raise NotImplementedError("scipy.spatial Qhull: incremental=True")
        x = np.ascontiguousarray(points, dtype=np.float64)
        if mode == "i" and x.ndim < 2:
            raise IndexError("tuple index out of range")
        if x.ndim != 2:
            raise ValueError("Input points array must have 2 dimensions.")
        n, dim = x.shape
        d = dim - 1 if mode == "H" else dim
        if n == 0:
            raise ValueError("No points given")
        if d < 2:
            raise ValueError("Need at least 2-D data")
        if np.isnan(x).any():
            raise ValueError("Points cannot contain NaN")
        if options is None:
            opts = ["Qbb", "Qc", "Qz"] if mode in ("d", "v") else []
            if mode == "d":
                opts.append("Q12")
            if d >= 5:
                opts.append("Qx")
        else:
            opts = list(dict.fromkeys(options.split()))
        for flag in opts:
            if flag in ("QJ", "Pp", "Qt", "Qbb", "Qc", "Qz", "Qx", "Q12"):
                continue
            index = flag[2:].removeprefix("-")
            if flag.startswith("QG") and index.isascii() and index.isdigit():
                continue
            raise NotImplementedError("scipy.spatial qhull_options: " + flag)
        if furthest:
            if "Qz" in opts:
                opts.remove("Qz")
            opts.append("Qu")
        if mode in ("d", "i") and "QJ" not in opts and "Qt" not in opts:
            opts.append("Qt")
        result = compute(x, " ".join(["qhull", mode] + opts), interior)
        if isinstance(result, str):
            raise QhullError(result)
        if mode == "i" and "Qbb" in opts:
            # On an ordinary hull Qbb scales the last input column in place.
            x[:] = result.pop().reshape(x.shape)
        self._points = x
        self.ndim = d
        self.npoints = n
        self.min_bound = x.min(axis=0)
        self.max_bound = x.max(axis=0)
        if mode in ("d", "v"):
            self.furthest_site = furthest
        if mode in ("d", "i"):
            width = d + 1 if mode == "d" else d
            self.simplices = result[0].reshape(-1, width)
            self.nsimplex = len(self.simplices)
            self.equations = result[1].reshape(-1, width + 1)
            self.neighbors = result[2].reshape(-1, width)
            self.coplanar = result[3].reshape(-1, 3)
            self.good = result[4]
            if mode == "i":
                self.good = self.good.astype(bool) if any(o.startswith("QG") for o in opts) else None
        return result

    def close(self):
        """Release incremental resources. Batch calls already released them."""


class _Points(_Hull):
    @property
    def points(self):
        return self._points

    def add_points(self, points, restart=False):
        raise RuntimeError("incremental mode not enabled or already closed")


class ConvexHull(_Points):
    """The convex hull of a point set, with simplicial facets."""
    def __init__(self, points, incremental=False, qhull_options=None):
        result = self._build("i", points, incremental, qhull_options)
        self.volume, self.area = result[5].tolist()
        self._vertices = result[6] if self.ndim == 2 else None

    @property
    def vertices(self):
        if self._vertices is None:
            self._vertices = np.unique(self.simplices)
        return self._vertices


class HalfspaceIntersection(_Hull):
    """Intersect Ax + b <= 0. Supply a strictly feasible interior_point.

    Computing a point by linear programming requires scipy.optimize.linprog,
    which is unavailable here.
    """
    def __init__(self, halfspaces, interior_point=None, incremental=False, qhull_options=None):
        if interior_point is None:
            raise NotImplementedError("HalfspaceIntersection requires interior_point because scipy.optimize.linprog is not available")
        if interior_point.shape != (halfspaces.shape[1] - 1,):
            raise ValueError("Feasible point must be a (ndim-1,) array")
        self.interior_point = np.ascontiguousarray(interior_point, dtype=np.float64)
        facets, equations, points, measures = self._build(
            "H", halfspaces, incremental, qhull_options, interior=self.interior_point)
        self.nineq = self.npoints
        self.dual_facets = _rows(facets)
        self._vertices = None
        self.dual_equations = equations.reshape(-1, self.ndim + 1)
        self.dual_points = points.reshape(-1, self.ndim)
        self.dual_volume, self.dual_area = measures.tolist()
        self.intersections = self.dual_equations[:, :-1] / -self.dual_equations[:, -1:] + self.interior_point

    @property
    def halfspaces(self):
        return self._points

    @property
    def dual_vertices(self):
        if self._vertices is None:
            self._vertices = np.unique(np.array([i for row in self.dual_facets for i in row]))
        return self._vertices

    def add_halfspaces(self, halfspaces, restart=False):
        raise RuntimeError("incremental mode not enabled or already closed")


class Voronoi(_Points):
    """Voronoi regions and ridges in N dimensions."""
    def __init__(self, points, furthest_site=False, incremental=False, qhull_options=None):
        pairs, ridges, regions, mapping, coords = self._build(
            "v", points, incremental, qhull_options, furthest_site)
        self.ridge_points = pairs.reshape(-1, 2)
        self.ridge_vertices = _rows(ridges)
        self.regions = _rows(regions)
        self.point_region = mapping.astype(np.int64)
        self.vertices = coords.reshape(-1, self.ndim)
        self._ridge_dict = None

    @property
    def ridge_dict(self):
        if self._ridge_dict is None:
            self._ridge_dict = dict(zip(map(tuple, self.ridge_points.tolist()), self.ridge_vertices))
        return self._ridge_dict


class Delaunay(_Points):
    """A Delaunay tessellation with adjacency and barycentric coordinates."""
    def __init__(self, points, furthest_site=False, incremental=False, qhull_options=None):
        result = self._build("d", points, incremental, qhull_options, furthest_site)
        self.paraboloid_scale, self.paraboloid_shift = result[5].tolist()
        self._transform = self._vts = self._adjacency = None

    @property
    def vertex_to_simplex(self):
        if self._vts is None:
            ids = [-1] * self.npoints
            for point, facet, nearest in self.coplanar.tolist():
                ids[point] = nearest
            for i, row in enumerate(self.simplices.tolist()):
                for v in row:
                    if ids[v] == -1:
                        ids[v] = i
            self._vts = np.array(ids, dtype=np.int32)
        return self._vts

    @property
    def vertex_neighbor_vertices(self):
        if self._adjacency is None:
            # Insertion order within each CSR row is significant.
            adj = [{} for _ in range(self.npoints)]
            for row in self.simplices.tolist():
                for u in row:
                    for v in row:
                        if u != v:
                            adj[u][v] = None
            offsets, indices = [0], []
            for row in adj:
                indices.extend(row)
                offsets.append(len(indices))
            self._adjacency = (np.array(offsets, dtype=np.int32), np.array(indices, dtype=np.int32))
        return self._adjacency

    @property
    def convex_hull(self):
        faces = []
        for row, neighbors in zip(self.simplices.tolist(), self.neighbors.tolist()):
            for j, opposite in enumerate(neighbors):
                if opposite == -1:
                    faces.append(row[:j] + row[j+1:])
        return np.array(faces, dtype=np.int32).reshape(-1, self.ndim)

    @property
    def transform(self):
        if self._transform is None:
            self._transform = transforms(self.points, self.simplices)
        return self._transform

    def lift_points(self, x):
        """Lift points to the scaled paraboloid."""
        z = np.empty(x.shape[:-1] + (x.shape[-1]+1,))
        z[..., :-1] = x
        z[..., -1] = (x**2).sum(axis=-1) * self.paraboloid_scale + self.paraboloid_shift
        return z

    def plane_distance(self, xi):
        """Return signed distances from lifted points to all simplex planes."""
        if xi.shape[-1] != self.ndim:
            raise ValueError("xi has different dimensionality than triangulation")
        z = self.lift_points(xi.astype(float)).reshape(-1, self.ndim+1)
        out = np.zeros((len(z), self.nsimplex))
        out[:] = self.equations[:, -1]
        for k in range(self.ndim+1):
            out += z[:, k:k+1] * self.equations[:, k]
        return out.reshape(xi.shape[:-1] + (self.nsimplex,))

    def find_simplex(self, xi, bruteforce=False, tol=None):
        """Indices of containing simplices, or -1 outside the triangulation."""
        x = np.asarray(xi, dtype=float)
        if x.shape[-1] != self.ndim:
            raise ValueError("wrong dimensionality in xi")
        eps = 100 * float(np.finfo(float).eps) if tol is None else float(tol)
        return locate(np.ascontiguousarray(x.reshape(-1, self.ndim)), self.transform,
                      self.neighbors, self.equations, self.min_bound, self.max_bound,
                      self.paraboloid_scale, self.paraboloid_shift, bruteforce, eps).reshape(x.shape[:-1])


def tsearch(tri, xi):
    """Find the simplex containing each point."""
    warnings.warn("`tsearch` is deprecated in favor of `Delaunay.find_simplex` and will be "
                  "removed in SciPy 1.22.0.", DeprecationWarning, stacklevel=2)
    return tri.find_simplex(xi)
