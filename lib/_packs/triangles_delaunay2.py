"""scipy.spatial.Delaunay, in the plane over the kernels of engine/algo-triangles-delaunay2; the class is in
lib/scipy/spatial/_qhull.py, and what differs in more dimensions in lib/_packs/polygons_delaunay_nd.py.

The arguments, the attributes and the messages are those of SciPy 1.18.1.  Where the two part:
- every decision is exact for the coordinates as they are given.  Qhull merges what is nearly on one circle or line, and leaves
  points that are very near others out of the triangles; here every different point is a vertex, only a repeated
  one is in `coplanar`.
- the triangles come sorted, each from its least index, whatever the order of the points; Qhull promises no order.
- no furthest_site, and only the Qhull options that change no result (and QJ where no point is moved for it).
"""

import math

import numpy as np
import _algos

# what an exact triangulation has or doesn't need; Qbb scales the paraboloid, Qz lifts it, Qc lists the points left out
_OPTIONS = {"Qbb", "Qc", "Qz", "Qt", "Qx", "QJ", "Qs", "Q3", "Q5", "Q8", "Q11", "Q12", "Pp"}


def _not_in(what):
    return NotImplementedError(f"scipy.spatial.{what} is not in Sagebrush yet")


def _error(message):
    from scipy.spatial import QhullError
    return QhullError(message)


def _space():
    from _packs import polygons_delaunay_nd
    return polygons_delaunay_nd


def _kernel(name, points, options):
    """the kernel's arrays for points in rows; its refusals in Qhull's words"""
    if len(points) < 3:
        raise _error(f"QH6214 qhull input error: not enough points({len(points)}) to construct initial simplex (need 4)\n\n"
                     "Three points that are not on one line are needed.\n")
    got = _algos.call("triangles", name, (points.reshape(-1),), ())
    if type(got) is int:
        raise _error(_ERRORS.get(got, "the triangulation failed: an error of Sagebrush"))
    return got


_ERRORS = {-10: "Points cannot contain infinity",
           -11: "too many points: their numbers don't fit in 32 bits",
           # (-12 is an error of the pack's own: no such input is known)
           -13: "QH6154 Qhull precision error: Initial simplex is flat (facet 1 is coplanar with the interior point)\n\n"
                "The input to qhull appears to be less than 3 dimensional: all points are on one line.\n"}


def _signed(a):
    # (2^32 - 1 becomes -1)
    return a.astype(np.int32, copy=False)


def _checked(points, what, furthest_site, incremental, qhull_options, default):
    """the points as an array in rows, and the options as a set"""
    points = np.ascontiguousarray(points, dtype=np.float64)
    if qhull_options is None:
        options = default - {"Qz", "Qbb"} if incremental else default
    else:
        options = set(qhull_options.encode("latin1").decode("latin1").split())
    if points.ndim != 2:
        raise ValueError("Input points array must have 2 dimensions.")
    if points.shape[1] < 2:
        raise ValueError("Need at least 2-D data")
    if len(points) == 0:
        raise ValueError("No points given")
    if np.isnan(points).any():
        raise ValueError("Points cannot contain NaN")
    if furthest_site:
        raise _not_in(f"{what} with furthest_site=True")
    for o in sorted(options - _OPTIONS):
        raise _not_in(f"{what} with the Qhull option {o!r}")
    return points, options


def _repeated(kept, options, what):
    """the points that repeat an earlier one"""
    again = np.flatnonzero(kept != np.arange(len(kept)))
    if len(again) and "QJ" in options:
        raise _not_in(f"{what} with the Qhull option 'QJ' (points moved at random) and a point given twice")
    return again


def _common(self, points, options, incremental):
    self._points, self._options, self._incremental = points, options, bool(incremental)
    self.npoints, self.ndim = points.shape
    self.min_bound, self.max_bound = points.min(axis=0), points.max(axis=0)
    self.furthest_site = False


def add_points(self, points, restart):
    if not self._incremental:
        raise RuntimeError("incremental mode not enabled or already closed")
    points = np.asarray(points)
    if points.ndim != 2 or points.shape[1] != self.ndim:
        raise ValueError("invalid size for new points array")
    if len(points):
        # (all of them again: the triangles are the same as if the points had come one by one)
        self.__init__(np.concatenate([self._points, points.astype(np.float64)]), incremental=True, qhull_options=" ".join(self._options))


# ------------------------------------------------------------------ Delaunay

def delaunay(self, points, furthest_site, incremental, qhull_options):
    points, options = _checked(points, "Delaunay", furthest_site, incremental, qhull_options, {"Qbb", "Qc", "Qz", "Q12"})
    d = points.shape[1]
    if d > 2:
        triangles, neighbours, kept, *search = _space().delaunay(points)
    else:
        triangles, neighbours, kept, *search = _kernel("delaunay2", points, options)
    again = _repeated(kept, options, "Delaunay")
    _common(self, points, options, incremental)
    self.simplices, self.neighbors = _signed(triangles), _signed(neighbours)
    self.nsimplex = len(triangles)
    # (what the search for a point starts from: a tree, or the triangulation as the kernel has it)
    self._search, self._cache = search, {}
    of = np.full(len(points), -1, np.int32)
    of[self.simplices.reshape(-1)] = np.repeat(np.arange(len(triangles), dtype=np.int32), d + 1)
    self.coplanar = np.zeros((0, 3), np.int32)
    if len(again) and "Qc" in options:
        first = kept[again]
        of[again] = of[first]
        self.coplanar = np.stack([again, of[again], first], axis=1).astype(np.int32)
    self.vertex_to_simplex = of
    # Qhull's third coordinate: |x|^2, with Qbb brought to [0, the largest coordinate]; Qz adds a point above all, at 1.1 times the largest
    self.paraboloid_scale, self.paraboloid_shift = 1.0, 0.0
    if options & {"Qbb", "QJ"} and not incremental:
        with np.errstate(all="ignore"):
            z = (points * points).sum(axis=1)
            low, high = z.min(), z.max()
            scale = np.abs(points).max() / ((1.1 * high if "Qz" in options else high) - low)
            self.paraboloid_scale, self.paraboloid_shift = float(scale), float(-low * scale)


def _cached(f):
    def get(self):
        if f.__name__ not in self._cache:
            with np.errstate(all="ignore"):
                self._cache[f.__name__] = (f if self.ndim == 2 else getattr(_space(), f.__name__))(self)
        return self._cache[f.__name__]
    return get


def _corners(self):
    """x and y of the triangles' vertices, a column each"""
    p = self._points[self.simplices.reshape(-1)]
    return p[:, 0].reshape(-1, 3).T, p[:, 1].reshape(-1, 3).T


@_cached
def equations(self):
    """the planes through the lifted triangles: unit normals downwards, and offsets"""
    x, y = _corners(self)
    # (z less that of the first vertex as a product, without the cancellation of the squares)
    (ux, vx), (uy, vy) = x[1:] - x[0], y[1:] - y[0]
    uz = (ux * (x[1] + x[0]) + uy * (y[1] + y[0])) * self.paraboloid_scale
    vz = (vx * (x[2] + x[0]) + vy * (y[2] + y[0])) * self.paraboloid_scale
    a, b, c = uz * vy - uy * vz, ux * vz - uz * vx, uy * vx - ux * vy
    size = np.sqrt(a * a + b * b + c * c)
    a, b, c = a / size, b / size, c / size
    z = (x[0] * x[0] + y[0] * y[0]) * self.paraboloid_scale + self.paraboloid_shift
    return np.stack([a, b, c, -(a * x[0] + b * y[0] + c * z)], axis=1)


@_cached
def transform(self):
    """for each triangle the inverse of [v0 - v2, v1 - v2] and v2; NaN where it is as good as singular"""
    x, y = _corners(self)
    a, b, c, d = x[0] - x[2], x[1] - x[2], y[0] - y[2], y[1] - y[2]
    det = a * d - b * c
    inverse = np.stack([d / det, -b / det, -c / det, a / det], axis=1)
    p, q, r, s = np.abs(inverse).T
    condition = np.maximum(abs(a) + abs(c), abs(b) + abs(d)) * np.maximum(p + r, q + s)
    inverse[~(condition < 1 / (1000 * np.finfo(float).eps))] = np.nan
    return np.concatenate([inverse, x[2][:, None], y[2][:, None]], axis=1).reshape(-1, 3, 2)


@_cached
def convex_hull(self):
    t, j = np.nonzero(self.neighbors < 0)
    # (the two other vertices, in their order)
    return np.stack([self.simplices[t, (j == 0).astype(int)], self.simplices[t, 2 - (j == 2)]], axis=1)


@_cached
def vertex_neighbor_vertices(self):
    # each edge once: a triangle's directed edges, and the hull's the other way round
    s, n = self.simplices.astype(np.int64), self.npoints
    a, b = s.reshape(-1), s[:, [1, 2, 0]].reshape(-1)
    t, j = np.nonzero(self.neighbors < 0)
    from_, to = np.concatenate([a, s[t, (j + 2) % 3]]), np.concatenate([b, s[t, (j + 1) % 3]])
    key = np.sort(from_ * n + to)
    starts = np.concatenate([[0], np.cumsum(np.bincount(from_, minlength=n))])
    return starts.astype(np.int32), (key % n).astype(np.int32)


def lift_points(self, x):
    x = np.asarray(x)
    z = np.zeros(x.shape[:-1] + (x.shape[-1] + 1,))
    z[..., :-1] = x
    z[..., -1] = (z[..., :-1] ** 2).sum(axis=-1) * self.paraboloid_scale + self.paraboloid_shift
    return z


def plane_distance(self, xi):
    xi = np.asarray(xi)
    if xi.shape[-1] != self.ndim:
        raise ValueError("xi has different dimensionality than triangulation")
    e, z = equations(self), lift_points(self, xi)
    if self.ndim > 2:
        return z @ e[:, :-1].T + e[:, -1]
    return z[..., 0:1] * e[:, 0] + z[..., 1:2] * e[:, 1] + z[..., 2:3] * e[:, 2] + e[:, 3]


def find_simplex(self, xi, tol):
    xi = np.asanyarray(xi)
    if xi.shape[-1] != self.ndim:
        raise ValueError("wrong dimensionality in xi")
    q = np.ascontiguousarray(xi.astype(np.float64)).reshape(-1)
    tol = 100 * np.finfo(float).eps if tol is None else math.fabs(tol) * math.copysign(1.0, tol)
    if q.size == 0:
        return np.zeros(xi.shape[:-1], np.int32)
    if self.ndim > 2:
        return self._search[0].locate(q.reshape(-1, self.ndim), tol).reshape(xi.shape[:-1])
    whole = [np.ascontiguousarray(a, dtype=np.int32).reshape(-1).astype(np.uint32) for a in (self.simplices, self.neighbors)]
    got = _algos.call("triangles", "delaunay2-locate", (self._points.reshape(-1), q, *whole, *self._search), (tol,))
    if type(got) is int:
        raise ValueError("the triangulation's points, simplices or neighbors were changed and don't fit together")
    return _signed(got[0]).reshape(xi.shape[:-1])
