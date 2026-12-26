"""Scattered data for scipy.interpolate, over the kernels of engine/algo-scattered-scattered: LinearNDInterpolator,
CloughTocher2DInterpolator, NearestNDInterpolator and griddata.

Arguments, shapes, results and messages are those of SciPy 1.18.1 (scipy/interpolate/_ndgriddata.py and _interpnd.pyx, BSD
3-Clause, see NOTICE.md).  Where the two part, on purpose:
- the triangulation is exact, every distinct point is a vertex, and thin or far-flung data give no NaN and no wrong value;
- several points on one circle or sphere (a regular grid) have more than one Delaunay triangulation, and of several nearest
  points one has to be taken: SciPy's choice depends on Qhull's and the tree's order of work, here it is the one of SPEC.md (the
  nearest point with the smallest index), so linear and cubic values inside such cells can be other ones than SciPy's;
- a NaN among the values spoils only the results that depend on it;
- the gradients of the cubic are iterated until they are right for data flatter than 1, too, where SciPy stops early.
"""

import warnings

import numpy as np
import _algos

_TOLERANCE = 100 * np.finfo(np.float64).eps  # (SciPy's, for a query beside the hull; `simplex_tolerance` multiplies it)
_NO_CELLS = {-12: "a coordinate is infinite", -13: "all points are the same", -14: "all points lie on one line",
             -15: "all points lie in one plane"}


class GradientEstimationWarning(Warning):
    pass


def _done(got):
    if type(got) is not int:
        return got
    if got in _NO_CELLS:
        from scipy import spatial
        raise getattr(spatial, "QhullError", QhullError)("the points can't be triangulated: " + _NO_CELLS[got])
    raise ValueError("too many points" if got == -16 else f"the kernel refused the points ({got})")


class QhullError(RuntimeError):
    """SciPy's, for as long as scipy.spatial hasn't it"""


def _coordinates(points, ndim=None):
    """The points as an array of rows, from an array or a tuple of coordinate arrays (SciPy's _ndim_coords_from_arrays)."""
    if isinstance(points, tuple) and len(points) == 1:
        points = points[0]
    if isinstance(points, tuple):
        if not points:
            raise IndexError("tuple index out of range")
        p = np.broadcast_arrays(*points)
        points = np.empty(p[0].shape + (len(p),), dtype=float)
        for j, x in enumerate(p):
            points[..., j] = x
        return points
    points = np.asanyarray(points)
    if points.ndim == 1:
        points = points.reshape(-1, 1 if ndim is None else ndim)
    return points


def _doubles(a):
    return np.ascontiguousarray(a, dtype=np.float64)


def _scaling(f, points, rescale):
    """The points in the units of the triangulation, a copy; and those units, for the queries."""
    f.scale = None
    if rescale and len(points):
        f.offset = np.mean(points, axis=0)
        points = points - f.offset
        f.scale = np.ptp(points, axis=0)
        f.scale[~(f.scale > 0)] = 1.0
        points /= f.scale
    f.points = np.array(points, order="C")


def _queries(f, args):
    """The queries in rows, scaled; and the shape they came in."""
    xi = _coordinates(args, ndim=f.points.shape[1])
    if not xi.ndim:
        raise IndexError("tuple index out of range")
    if xi.shape[-1] != f.points.shape[1]:
        raise ValueError("number of dimensions in xi does not match x")
    return xi


def _scaled(f, xi):
    return xi if f.scale is None else (xi - f.offset) / f.scale


def _triangulate(name, points):
    if points.ndim != 2:
        raise ValueError("Input points array must have 2 dimensions.")
    n, d = points.shape
    if np.isnan(points).any():
        raise ValueError("Points cannot contain NaN")
    if n == 0:
        raise ValueError("No points given")
    if d < 2:
        raise ValueError("Need at least 2-D data")
    if d > 3:
        raise NotImplementedError(f"{name} for points in more than 3 dimensions (here {d}) is not in Sagebrush yet")
    # The room for the cells: in the plane this is always enough.  In space n points can have from 3 n to n^2 cells, usually less than
    # 7 n: with more, again with twice the room, until it is enough or memory ends.
    cells = 3 * n + 16 if d == 2 else 8 * n + 64
    while (got := _algos.call("scattered", "scattered-triangulate", (points,), (n, d, cells))) == -16 and cells < 2**29:
        cells = min(2 * cells, 2**29)
    vertex, corners, across, finite = _done(got)
    return (vertex, corners, across), int(finite[0])


def _columns(f):
    """The values as float64 columns: of complex ones the real and the imaginary parts."""
    v = f.values
    return np.stack([v.real, v.imag], axis=2).reshape(len(v), 2 * v.shape[1]) if f.is_complex else v


def _start(f, name, points, values, fill_value, rescale):
    points = _doubles(_coordinates(points))
    if points.ndim == 2:
        _scaling(f, points, rescale)
        points = f.points
    f._mesh, f._finite = _triangulate(name, points)
    values = np.asarray(values)
    if values.shape[0] != len(points):
        raise ValueError("different number of values and points")
    f.values_shape = values.shape[1:]
    f.is_complex = np.issubdtype(values.dtype, np.complexfloating)
    # (not -1, which can't be found out if there are no values)
    columns = int(np.prod(values.shape[1:], dtype=np.int64))
    f.values = np.ascontiguousarray(values.reshape(len(points), columns), dtype=np.complex128 if f.is_complex else np.float64)
    f.fill_value = complex(fill_value) if f.is_complex else float(fill_value)
    f._gradients = None


def linear(f, points, values, fill_value, rescale):
    _start(f, "LinearNDInterpolator", points, values, fill_value, rescale)


def cubic(f, points, values, fill_value, tol, maxiter, rescale):
    if tol is None or isinstance(tol, str):
        raise TypeError(f"must be real number, not {type(tol).__name__}")
    if maxiter is None or isinstance(maxiter, str):
        raise TypeError("an integer is required")
    given = _doubles(_coordinates(points))
    if given.ndim == 2 and given.shape[1] > 2:
        if np.shape(values)[0] != len(given):
            raise ValueError("different number of values and points")
        raise ValueError("this mode of interpolation available only for 2-D data")
    _start(f, "CloughTocher2DInterpolator", given, values, fill_value, rescale)
    v = _columns(f)
    if not v.shape[1]:
        return
    # (a tolerance that can't be met, 0 or less, is the least one that can)
    tol = float(tol)
    f._gradients, (met,) = _done(_algos.call(
        "scattered", "scattered-gradients", (f.points, *f._mesh, v),
        (len(v), len(f._mesh[1]), f._finite, v.shape[1], tol if tol > 0 else 0.0, max(0, int(maxiter)))))
    if not met:
        warnings.warn("Gradient estimation did not converge, the results may be inaccurate", GradientEstimationWarning, stacklevel=3)


def evaluate(f, args, simplex_tolerance):
    """The interpolant `linear` or `cubic` made, at the queries."""
    if simplex_tolerance <= 0:
        raise ValueError("simplex_tolerance must be positive")
    tol = float(simplex_tolerance) * _TOLERANCE
    if not tol <= 0.01:
        raise NotImplementedError("a simplex_tolerance that is NaN or above 4.5e11 (1 % of a triangle) is not in Sagebrush")
    xi = _doubles(_queries(f, args))
    shape = xi.shape[:-1]
    xi = np.ascontiguousarray(_scaled(f, xi.reshape(-1, xi.shape[-1])))
    out = np.full((len(xi), f.values.shape[1]), f.fill_value, dtype=f.values.dtype)
    if out.size:
        v, fill = _columns(f), f.fill_value
        g = f._gradients
        if f.is_complex:
            # A complex value outside is another number for each part.  A column of ones, 0 outside, tells which queries are there.
            v, fill = np.concatenate([v, np.ones((len(v), 1))], axis=1), 0.0
            if g is not None:
                g = np.concatenate([g, np.zeros((len(g), 1, 4))], axis=1)
        got, = _done(_algos.call("scattered", "scattered-evaluate", (f.points, *f._mesh, v, xi, g),
                                 (*f.points.shape, len(f._mesh[1]), f._finite, v.shape[1], len(xi), fill, tol)))
        # (at a query with a NaN the kernel gives NaN, SciPy the value outside)
        known = ~np.isnan(xi).any(axis=1)
        if f.is_complex:
            known &= got[:, -1] == 1.0
            parts, got = got, np.empty_like(out)
            got.real, got.imag = parts[:, :-1:2], parts[:, 1::2]
        if known.all():
            out = got
        else:
            out[known] = got[known]
    return out.reshape(shape + f.values_shape)


def nearest(f, x, y, rescale, tree_options):
    points = _coordinates(x)
    if not points.ndim:
        raise IndexError("tuple index out of range")
    if points.shape[0] != np.shape(y)[0]:
        raise ValueError("different number of values and points")
    if points.ndim != 2 or points.shape[1] < 2:
        raise ValueError("input data must be at least 2-D")
    if np.iscomplexobj(points):
        raise TypeError("KDTree does not work with complex data")
    points = _doubles(points)
    if not np.isfinite(points).all():
        raise ValueError("data must be finite, check for nan or inf values")
    _scaling(f, points, rescale)
    f.values = np.asarray(y)
    f._tree = f._other = None
    n, d = f.points.shape
    if tree_options or d > 3 or n == 0:
        _other_tree(f, tree_options or {})
    else:
        f._tree = _done(_algos.call("scattered", "scattered-tree", (f.points,), (n, d)))


def _other_tree(f, options):
    """scipy.spatial's tree, for what the kernel hasn't: other norms, a bound of the distance, periodic boxes, more dimensions."""
    if f._other is None:
        from scipy.spatial import KDTree
        f._other = KDTree(f.points, **options)
    return f._other


def evaluate_nearest(f, args, options):
    xi = _queries(f, args)
    if np.iscomplexobj(xi):
        raise TypeError("KDTree does not work with complex data")
    shape = xi.shape[:-1]
    xi = np.ascontiguousarray(_scaled(f, _doubles(xi.reshape(-1, xi.shape[-1]))))
    out = np.full((len(xi),) + f.values.shape[1:], np.nan,
                  dtype=f.values.dtype if np.issubdtype(f.values.dtype, np.complexfloating) else np.float64)
    if f._tree is None or set(options) - {"workers"}:
        distance, i = _other_tree(f, {}).query(xi, **options)
        near = np.isfinite(distance)
        out[near] = f.values[i[near], ...]
    else:
        from scipy.spatial._kdtree import _workers
        _workers(options.get("workers", 1))
        if not np.isfinite(xi).all():
            raise ValueError("'x' must be finite, check for nan or inf values")
        i, = _done(_algos.call("scattered", "scattered-nearest", (f.points, *f._tree, xi), (*f.points.shape, len(xi))))
        out[...] = f.values[i.astype(np.intp), ...]
    return out.reshape(shape + f.values.shape[1:])


def _cubic_1d(x, y, xi, fill_value):
    """interp1d(x, y, kind="cubic", axis=0, bounds_error=False, fill_value=fill_value)(xi), for sorted x."""
    from scipy.interpolate import interp1d, make_interp_spline
    # (whatever interp1d says about the arguments, and its values outside)
    outside = interp1d(x, y, kind="linear", axis=0, bounds_error=False, fill_value=fill_value)
    y = np.asarray(y)
    if not np.issubdtype(y.dtype, np.inexact):
        y = y.astype(np.float64)
    out = outside(xi)
    xi = np.asarray(xi)
    if not np.issubdtype(xi.dtype, np.inexact):
        xi = xi.astype(np.float64)
    extrapolate = isinstance(fill_value, str)
    if np.isnan(x).any() or np.isnan(y).any():
        # (as in SciPy: every coefficient depends on each value)
        values = np.full(out.shape, np.nan, dtype=out.dtype)
    else:
        parts = [y.real, y.imag] if np.iscomplexobj(y) else [y]
        parts = [make_interp_spline(x, part, k=3)(xi) for part in parts]
        values = parts[0] + 1j * parts[1] if len(parts) == 2 else parts[0]
    if extrapolate:
        return values
    beyond = (xi < x[0]) | (xi > x[-1])
    values = np.array(values, dtype=out.dtype)
    values[beyond] = out[beyond]
    return values


def griddata(points, values, xi, method, fill_value, rescale, simplex_tolerance):
    from scipy import interpolate as si
    if simplex_tolerance <= 0:
        raise ValueError("simplex_tolerance must be positive")
    points = _coordinates(points)
    ndim = points.ndim if points.ndim < 2 else points.shape[-1]
    if ndim == 1 and method in ("nearest", "linear", "cubic"):
        points = points.ravel()
        if isinstance(xi, tuple):
            if len(xi) != 1:
                raise ValueError("invalid number of dimensions in xi")
            xi, = xi
        order = np.argsort(points)
        # (SciPy takes no list here, though its documentation has nothing against one)
        points, values = points[order], np.asarray(values)[order]
        if method == "cubic":
            return _cubic_1d(points, values, xi, fill_value)
        if method == "nearest":
            fill_value = "extrapolate"
        return si.interp1d(points, values, kind=method, axis=0, bounds_error=False, fill_value=fill_value)(xi)
    if method == "nearest":
        return si.NearestNDInterpolator(points, values, rescale=rescale)(xi)
    if method == "linear":
        return si.LinearNDInterpolator(points, values, fill_value=fill_value, rescale=rescale)(xi, simplex_tolerance=simplex_tolerance)
    if method == "cubic" and ndim == 2:
        return si.CloughTocher2DInterpolator(points, values, fill_value=fill_value, rescale=rescale)(xi, simplex_tolerance=simplex_tolerance)
    raise ValueError(f"Unknown interpolation method {method!r} for {ndim} dimensional data")
