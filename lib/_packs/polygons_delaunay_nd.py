"""Delaunay triangulations, Voronoi diagrams and convex hulls in any dimension, over the kernels of
engine/algo-polygons-delaunay-nd: for scipy.spatial (in the plane triangles_delaunay2.py, triangles_power_voronoi.py and
hulls_hull_exact.py do it), LinearNDInterpolator in more than three dimensions, and MATLAB's delaunayn, convhulln, voronoin,
tsearchn and griddatan.

A double is taken for the number it is: which points make a cell is exact.  The order is that of the points: a cell's
corners ascend, but for the last two, which give it its orientation, and the cells are sorted."""

from math import sqrt

import numpy as np
import _algos

AREA = "polygons"
FLAT, MORE, PARTS = -11, -12, -15
_ERRORS = {-10: "the points must be finite", -13: "too many points or cells: their numbers have 32 bits",
           -14: "the computation stopped at a state that should not occur; please report the points",
           PARTS: "the cells don't fit the points"}
# how many cells a point has on average in a large random set, by dimension
_USUAL = (0, 0, 2, 7, 32, 190, 1300)
_NONE = 2 ** 32 - 1


def _call(kernel, points, cells, *numbers):
    """The kernel's arrays, or FLAT.  It gets room for `cells` cells, and more as long as that isn't enough: their number
    can be told only afterwards."""
    n, d = points.shape
    least = 0
    while True:
        try:
            got = _algos.call(AREA, kernel, (points,), (n, d, cells, *numbers))
        except MemoryError:
            # the most there is room for, if that is worth another call
            low, high = float(least), float(cells)
            while high > 1.1 * low + 64:
                middle = int(sqrt(max(low, 64.0) * high))
                try:
                    _algos.room(AREA, kernel, [points.size], (n, d, middle, *numbers))
                    low = middle
                except MemoryError:
                    high = middle
            if low <= 1.2 * least + 64 or low >= cells:
                raise
            cells = int(low)
            got = _algos.call(AREA, kernel, (points,), (n, d, cells, *numbers))
            if type(got) is int and got == MORE:
                raise MemoryError("%s: %d points in %d dimensions have more than %d cells, and there is no room for more" % (kernel, n, d, cells)) from None
        if type(got) is not int:
            return got
        if got == FLAT:
            return FLAT
        if got != MORE:
            raise ValueError(_ERRORS[got])
        least, cells = cells, min(3 * cells, 2 ** 31 - 1)


def _doubles(points):
    return np.ascontiguousarray(points, dtype=np.float64)


def _room(n, d):
    # (with those at infinity, and what small sets have more: cyclic polytopes)
    return int(1.4 * _USUAL[min(d, 6)] * n) + 60 * d * d


def _signed(a):
    # (2^32 - 1 becomes -1)
    return a.astype(np.int32)


class Mesh:
    """A Delaunay triangulation of the rows of `points`: simplices and neighbors (int32, -1 beyond the hull), and again, rows
    [point, the first one at its place]."""

    def __init__(self, points, corners, across, finite, again):
        self.points, self._parts, self.again = points, (corners, across), _signed(again)
        self.simplices, self.neighbors = _signed(corners[:finite]), _signed(across[:finite])
        self.neighbors[self.neighbors >= finite] = -1

    def locate(self, queries, tolerance=0.0, weights=False):
        """the first cell that has each row of `queries`, exactly, -1 for none; with weights also the barycentric coordinates.
        tolerance: a point outside counts for the cell behind the hull where its least coordinate is largest, if that is at least
        -tolerance"""
        q = _doubles(queries)
        got = _algos.call(AREA, "delaunay-nd-locate", (self.points, *self._parts, q), (self.points.shape[1], tolerance, bool(weights)))
        if type(got) is int:
            raise ValueError(_ERRORS[got])
        cells = _signed(got[0])
        return (cells, got[1]) if weights else cells


def triangulate(points):
    """The Mesh of finite points in rows, or None if they lie in a hyperplane."""
    points = _doubles(points)
    n, d = points.shape
    if n <= d:
        return None
    got = _call("delaunay-nd", points, _room(n, d))
    if type(got) is int:
        return None
    corners, across, (finite,), again = got
    return Mesh(points, corners, across, int(finite), again)


def voronoi(points, join=True):
    """The Voronoi diagram of finite points in rows, or None if they lie in a hyperplane: vertices; ridges, pairs of points; the starts of
    the ridges' vertices and these; the starts of the regions' vertices and these; rows [point, the one whose region it shares], whose own is empty.
    -1 is the vertex at infinity, and comes first.  join: vertices, and points, that the coordinates' last digits can keep apart
    are one, by the rule of SPEC.md, section 6."""
    points = _doubles(points)
    n, d = points.shape
    if n <= d:
        return None
    got = _call("delaunay-nd-voronoi", points, _room(n, d), bool(join))
    if type(got) is int:
        return None
    vertices, pairs, starts, ends, regions, corners, again = got
    return vertices, _signed(pairs), starts.astype(np.int64), _signed(ends), regions.astype(np.int64), _signed(corners), _signed(again)


def lists(starts, items):
    starts, items = starts.tolist(), items.tolist()
    return [items[a:b] for a, b in zip(starts, starts[1:])]


def diagram(points):
    """`voronoi` as triangles_power_voronoi.plane gives it: vertices; pairs of points and the lists of their ridges' vertices; the starts of the
    regions' vertices and these; for each point the one whose region is its own.  None if the points lie in a hyperplane."""
    got = voronoi(points)
    if got is None:
        return None
    vertices, pairs, starts, ends, regions, corners, again = got
    owner = np.arange(len(points))
    owner[again[:, 0]] = again[:, 1]
    return vertices, pairs, lists(starts, ends), regions, corners, owner


def hull(points, boundary=False):
    """The convex hull as hulls_hull_exact.hull gives it, in any dimension: None if the points lie in a hyperplane, exactly or within the
    rounding of their coordinates; else vertices, simplices, neighbors, equations, volume, area, and with `boundary` rows [point, simplex,
    nearest vertex] for the points on it that are no vertices."""
    points = _doubles(points)
    n, d = points.shape
    if n <= d:
        return None
    got = _call("delaunay-nd-hull", points, 40 * d * d + 2 * n, bool(boundary))
    if type(got) is int:
        return None
    vertices, simplices, neighbors, equations, (volume, area), on = got
    if _is_flat(points[vertices], equations, volume):
        return None
    if len(on):
        corners = points[vertices]
        near = [int(vertices[np.argmin(((corners - points[i]) ** 2).sum(axis=1))]) for i in on[:, 0].tolist()]
        on = np.concatenate([on, np.array(near, np.uint32)[:, None]], axis=1)
    return _signed(vertices), _signed(simplices), _signed(neighbors), equations, float(volume), float(area), _signed(on).reshape(-1, 3)


def _is_flat(corners, planes, volume):
    """whether moving each coordinate by its rounding could make the hull flat: some facet has all points that close to it (SciPy refuses
    such a set, and a volume of 1e-17 would be no better)"""
    box = corners.max(axis=0) - corners.min(axis=0)
    with np.errstate(all="ignore"):
        most = np.abs(corners).max(axis=0)
        # (where the hull fills a part of its box, it is as wide as that part of the box in every direction)
        if (box > 1e-6 * most).all() and volume > 1e-6 * float(np.prod(box)) > 0:
            return False
        for k in range(0, len(planes), 1000):
            part = planes[k:k + 1000]
            far = -(corners @ part[:, :-1].T + part[:, -1]).min(axis=0)
            if (far <= 8 * 2.0 ** -53 * (np.abs(part[:, :-1]) @ most)).any():
                return True
    return False


# ------------------------------------------------------------------ scipy.spatial.Delaunay in space and beyond

def _error(text):
    from scipy.spatial._qhull import QhullError
    return QhullError(text)


def _flat_error(d):
    return _error("QH6154 Qhull precision error: Initial simplex is flat (facet 1 is coplanar with the interior point)\n\n"
                  f"The input to qhull appears to be less than {d + 1} dimensional: all points are in one hyperplane.\n")


def _few_error(n, d):
    return _error(f"QH6214 qhull input error: not enough points({n}) to construct initial simplex (need {d + 2})\n\n"
                  f"{d + 1} points that are not in one hyperplane are needed.\n")


def delaunay(points):
    """simplices, neighbors, for each point the first one at its place, and the Mesh"""
    mesh = checked(points)
    kept = np.arange(len(points), dtype=np.int32)
    kept[mesh.again[:, 0]] = mesh.again[:, 1]
    return mesh.simplices, mesh.neighbors, kept, mesh


def _corners(self):
    """the corners of all cells (cells, d + 1, d)"""
    return self._points[self.simplices]


def equations(self):
    """the hyperplanes through the lifted cells: unit normals downwards, and offsets"""
    p = _corners(self)
    s = self.paraboloid_scale
    m, d = len(p), p.shape[2]
    if not m:
        return np.zeros((0, d + 2))
    # (the height over the first corner as a product, without the cancellation of the squares)
    e = p[:, 1:] - p[:, :1]
    h = (e * (p[:, 1:] + p[:, :1])).sum(axis=2) * s
    size = np.abs(e).max(axis=(1, 2))
    e, h = e / size[:, None, None], h / size[:, None]
    g = np.full((m, d), np.nan)
    good = np.flatnonzero(np.linalg.slogdet(e)[0])
    g[good] = np.linalg.solve(e[good], h[good][:, :, None])[:, :, 0]
    normal = np.concatenate([g, np.full((m, 1), -1.0)], axis=1)
    normal /= np.sqrt((normal ** 2).sum(axis=1))[:, None]
    z = (p[:, 0] ** 2).sum(axis=1) * s + self.paraboloid_shift
    return np.concatenate([normal, -((normal[:, :-1] * p[:, 0]).sum(axis=1) + normal[:, -1] * z)[:, None]], axis=1)


def _inverses(a):
    """the inverses of many square matrices, by their sizes; NaN where one is singular or as good as that"""
    size = np.abs(a).max(axis=(1, 2))[:, None, None]
    out = np.full(a.shape, np.nan)
    a = a / size
    good = np.flatnonzero(np.linalg.slogdet(a)[0])
    inverse = np.linalg.inv(a[good])
    condition = np.abs(a[good]).sum(axis=1).max(axis=1) * np.abs(inverse).sum(axis=1).max(axis=1)
    fine = condition < 1 / (1000 * np.finfo(float).eps)
    out[good[fine]] = inverse[fine]
    return out / size


def transform(self):
    """for each cell the inverse of the matrix with the columns v_i - v_d, and v_d; NaN where it is as good as singular"""
    p = _corners(self)
    return np.concatenate([_inverses((p[:, :-1] - p[:, -1:]).transpose(0, 2, 1)), p[:, -1:]], axis=1)


def convex_hull(self):
    t, j = np.nonzero(self.neighbors < 0)
    k = self.simplices.shape[1]
    others = np.array([[i for i in range(k) if i != j] for j in range(k)])
    return self.simplices[t[:, None], others[j]]


def vertex_neighbor_vertices(self):
    s, n = self.simplices.astype(np.int64), self.npoints
    k = s.shape[1]
    keys = [np.zeros(0, np.int64)]
    for i in range(k):
        for j in range(k):
            if i != j:
                # (each pair of columns by itself: a list of all cells' edges is many times the triangulation)
                keys.append(np.unique(s[:, i] * n + s[:, j]))
    key = np.unique(np.concatenate(keys))
    starts = np.concatenate([[0], np.cumsum(np.bincount(key // n, minlength=n))])
    return starts.astype(np.int32), (key % n).astype(np.int32)


# ------------------------------------------------------------------ scipy.interpolate.LinearNDInterpolator beyond space

def checked(points):
    """`triangulate` with SciPy's errors"""
    n, d = points.shape
    if not np.isfinite(points).all():
        raise _error("Points cannot contain infinity")
    if n <= d:
        raise _few_error(n, d)
    mesh = triangulate(points)
    if mesh is None:
        raise _flat_error(d)
    return mesh


def interpolate(mesh, values, queries, tolerance=100 * 2.0 ** -52):
    """(the values (m, k) of the function that is linear on the mesh's cells, which queries are in none)"""
    known = np.isfinite(queries).all(axis=1)
    cells = np.full(len(queries), -1, np.int32)
    out = np.zeros((len(queries), values.shape[1]), values.dtype)
    if known.any():
        cells[known], weights = mesh.locate(queries[known], tolerance, True)
        inside = cells[known] >= 0
        at = np.flatnonzero(known)[inside]
        w, v = weights[inside], mesh.simplices[cells[at]]
        for j in range(v.shape[1]):
            # (a weight 0 leaves out its corner, whatever the value there)
            some = w[:, j] != 0
            out[at[some]] += w[some, j, None] * values[v[some, j]]
    return out, cells < 0
