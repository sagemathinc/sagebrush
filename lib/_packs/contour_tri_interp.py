"""scipy.interpolate's LinearNDInterpolator and CloughTocher2DInterpolator on a triangulation that the caller gives in place of
the points, over the kernels of engine/algo-contour-tri-interp: a scipy.spatial.Delaunay, or any object with `points` and
`simplices`.  (Bare points: lib/_packs/scattered_scattered.py.)

The arguments, their checks and messages are those of SciPy 1.18.1 (scipy/interpolate/_interpnd.pyx, BSD 3-Clause, see
NOTICE.md), compared with it by running both.
"""

from operator import index

import numpy as np

_FLOAT_EPS = 2.220446049250313e-16
# SciPy takes a point as inside a triangle if no weight is below -100 eps (times simplex_tolerance).  The kernel moves a
# point outside by this part of its way to the centre of the whole: a third of the width at least lies between the hull
# and the centre, so whatever SciPy's rule takes gets inside.
_SHIFT = 300 * _FLOAT_EPS
# From here on the moved point's value would differ visibly from SciPy's, which continues the triangle's.
_MOST_TOLERANCE = 1e4

_ERRORS = ("all the simplices have size zero", "Points must be finite", "a coordinate of a point is above 2**1000",
           "`simplices` has an index that is not a point's", "a simplex has a corner twice",
           "the simplices overlap: two of them lie on the same side of a common edge or face",
           "the gradients can't be estimated: an edge is too short for the size of the whole",
           "the gradients can't be estimated to enough digits: some edges are too short, or some triangles too thin, "
           "for the change of the values there",
           "the gradients are too large for floating-point numbers", "too many points or simplices")


def _kernel(name, arrays, numbers):
    import _algos
    got = _algos.call("contour", name, arrays, numbers)
    if type(got) is int:
        raise ValueError(_ERRORS[-10 - got])
    return got


def _coordinates(points, ndim=None):
    """an array of points from a tuple of coordinate arrays, or from an array"""
    if isinstance(points, tuple) and len(points) == 1:
        points = points[0]
    if isinstance(points, tuple):
        p = np.broadcast_arrays(*points)
        out = np.empty(p[0].shape + (len(p),), dtype=float)
        for j, item in enumerate(p):
            out[..., j] = item
        return out
    points = np.asanyarray(points)
    if points.ndim == 1:
        points = points.reshape(-1, 1 if ndim is None else ndim)
    return points


def _doubles(a):
    return np.ascontiguousarray(a, dtype=np.float64)


def _start(self, tri, fill_value, rescale):
    if rescale:
        raise ValueError("Rescaling is not supported when passing a Delaunay triangulation as ``points``.")
    self.tri, self.scale, self.offset, self.fill_value = tri, None, None, fill_value
    self.points = _doubles(tri.points)
    if self.points.ndim != 2:
        raise ValueError("invalid shape for input data points")


def _set_values(self, values):
    p = self.points
    values = np.asarray(values)
    if values.shape[0] != p.shape[0]:
        raise ValueError("different number of values and points")
    self.values_shape = values.shape[1:]
    self.is_complex = bool(np.issubdtype(values.dtype, np.complexfloating))
    columns = 1
    for d in self.values_shape:
        columns *= d
    kind = np.complex128 if self.is_complex else np.float64
    self.values = np.ascontiguousarray(values.reshape(p.shape[0], columns), dtype=kind)
    self.fill_value = (complex if self.is_complex else float)(self.fill_value)


def _cells(self):
    """the triangles for the kernel, uint32"""
    cells, d = np.asarray(self.tri.simplices), self.points.shape[1]
    if cells.ndim != 2 or cells.shape[1] != d + 1 or not np.issubdtype(cells.dtype, np.integer):
        raise ValueError(f"`simplices` must have {d + 1} integers in a row")
    if cells.size and (cells.min() < 0 or cells.max() >= self.points.shape[0]):
        raise ValueError(_ERRORS[3])
    return np.ascontiguousarray(cells, dtype=np.uint32)


def _parts(a):
    """real columns, and then the imaginary ones if there are any"""
    return np.ascontiguousarray(np.concatenate([a.real, a.imag], axis=1)) if np.iscomplexobj(a) else a


def _joined(a, k):
    """the inverse of _parts"""
    out = np.empty((a.shape[0], k) + a.shape[2:], dtype=np.complex128)
    out.real, out.imag = a[:, :k], a[:, k:]
    return out


def linear(self, tri, values, fill_value, rescale):
    _start(self, tri, fill_value, rescale)
    if self.points.shape[1] > 3:
        from _packs.polygons_delaunay_nd import Mesh
        self._mesh = getattr(tri, "_search", [None])[0]
        if type(self._mesh) is not Mesh or tri.simplices is not self._mesh.simplices:
            raise NotImplementedError("scipy.interpolate.LinearNDInterpolator in more than 3 dimensions takes points or a scipy.spatial.Delaunay, "
                                      "and in Sagebrush no other triangulation")
    else:
        self._mesh = _cells(self)
    _set_values(self, values)


def cubic(self, tri, values, fill_value, tol, maxiter, rescale):
    _start(self, tri, fill_value, rescale)
    _set_values(self, values)
    if self.points.shape[1] != 2:
        raise ValueError("this mode of interpolation available only for 2-D data")
    # (checked, and not used: the gradients are always found to the last digits)
    if isinstance(tol, (str, bytes)):
        raise TypeError(f"must be real number, not {type(tol).__name__}")
    float(tol)
    if not hasattr(maxiter, "__index__"):
        raise TypeError("an integer is required")
    index(maxiter)
    self._mesh = _cells(self)
    f = _parts(self.values)
    if f.shape[1]:
        g, = _kernel("tri_gradients", (self.points, self._mesh, f), (f.shape[1],))
    else:
        g = np.zeros((f.shape[0], 0, 2))
    self._slopes = g
    self.grad = _joined(g, self.values.shape[1]) if self.is_complex else g


def _queries(self, args):
    d = self.points.shape[1]
    xi = _coordinates(args, ndim=d)
    if xi.shape[-1] != d:
        raise ValueError("number of dimensions in xi does not match x")
    return xi


def evaluate(self, args, simplex_tolerance):
    """LinearNDInterpolator.__call__, and CloughTocher2DInterpolator's"""
    if simplex_tolerance <= 0:
        raise ValueError("simplex_tolerance must be positive")
    if not simplex_tolerance <= _MOST_TOLERANCE:
        raise NotImplementedError(f"a simplex_tolerance above {_MOST_TOLERANCE:g} is not in Sagebrush yet")
    xi = _queries(self, args)
    shape = xi.shape[:-1] + self.values_shape
    x = _doubles(xi).reshape(-1, xi.shape[-1])
    m, k = x.shape[0], self.values.shape[1]
    if m == 0 or k == 0:
        return np.empty(shape, dtype=self.values.dtype)
    if self.points.shape[1] > 3:
        from _packs.polygons_delaunay_nd import interpolate
        out, outside = interpolate(self._mesh, self.values, x, 100 * _FLOAT_EPS * float(simplex_tolerance))
        out[outside] = self.fill_value
        return out.reshape(shape)
    f = _parts(self.values)
    numbers = (f.shape[1], _SHIFT * float(simplex_tolerance))
    if self.points.shape[1] == 3:
        out, outside = _kernel("tet_interp", (self.points, self._mesh, f, x), numbers)
    else:
        out, outside = _kernel("tri_interp", (self.points, self._mesh, f, getattr(self, "_slopes", None), x), numbers)
    if self.is_complex:
        out = _joined(out, k)
    if outside.size:
        out[outside] = self.fill_value
    return out.reshape(shape)


# ------------------------------------------------------------------ for MATLAB's triangulations (lib/_matlab_geometry_classes.py)

def _mesh(points, cells):
    return _doubles(points), np.ascontiguousarray(cells, dtype=np.uint32)


def locate(points, cells, x):
    """the first of the triangles (in space: tetrahedra) that holds each row of x, or -1; exactly, boundaries included"""
    got, = _kernel("tri_locate" if points.shape[1] == 2 else "tet_locate", (*_mesh(points, cells), _doubles(x)), ())
    return got.astype(np.int32).astype(np.int64)


def on_mesh(points, cells, values, x):
    """the function that is linear on each simplex, from its values (n, k) at the points: (its values at the rows of x, which of them
    are outside: NaN there).  A point outside by rounding only is taken as inside."""
    points, cells = _mesh(points, cells)
    f = _parts(np.ascontiguousarray(values, np.complex128 if np.iscomplexobj(values) else np.float64))
    k = f.shape[1]
    space = points.shape[1] == 3
    out, outside = _kernel("tet_interp" if space else "tri_interp", (points, cells, f, _doubles(x)) if space else (points, cells, f, None, _doubles(x)),
                           (k, _SHIFT))
    beyond = np.zeros(len(x), bool)
    beyond[outside] = True
    return (_joined(out, values.shape[1]) if np.iscomplexobj(values) else out), beyond
