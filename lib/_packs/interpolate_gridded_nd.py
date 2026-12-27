"""Interpolation on rectilinear grids over the kernels of engine/algo-interpolate-gridded-nd: the bodies of
scipy.interpolate.RegularGridInterpolator and interpn, and the splines of MATLAB's interp2, interp3 and interpn.

The arguments, their checks and their messages are those of SciPy 1.18.1's scipy/interpolate/_rgi.py and _interpnd.pyx
(BSD 3-Clause, see NOTICE.md).
"""

import numpy as np
import _algos

_DEGREES = {"slinear": 1, "cubic": 3, "quintic": 5, "pchip": 3, "slinear_legacy": 1, "cubic_legacy": 3, "quintic_legacy": 5}
_DERIVATIVES = {"slinear", "cubic", "quintic"}
_METHODS = ["linear", "nearest", *_DEGREES]
# the kernel's numbers of the methods (METHODS in engine/algos-interpolate/src/gridded_nd.rs)
_LINEAR, _NEAREST, _PCHIP, _CUBIC, _QUINTIC, _CONVOLUTION = range(6)
_NUMBER = {"linear": _LINEAR, "nearest": _NEAREST, "pchip": _PCHIP, "slinear": _LINEAR, "cubic": _CUBIC, "quintic": _QUINTIC,
           "slinear_legacy": _LINEAR, "cubic_legacy": _CUBIC, "quintic_legacy": _QUINTIC}
# data of more numbers than this are cut to the part that the queries read, before they are copied into the kernel's memory
_WHOLE = 4096


def _refused(got, name):
    """the kernel's own errors in words"""
    kind, a = divmod(-10 - got, 100)
    if kind == 0:
        if a == 0:
            raise ValueError(_BAD.get(name, "RHS must contain only finite numbers"))
        if a == 1:
            raise ValueError(f"method {name}: a number on the way is too large for a double")
        raise MemoryError(f"method {name}: too many numbers for one array")
    raise ValueError(f"The points in dimension {a} are too unevenly spaced for method {name}")


_BAD = {"pchip": "`y` must contain only finite values.",
        **{m: "Array must not contain infs or nans." for m in ("slinear_legacy", "cubic_legacy", "quintic_legacy")}}


def _floats(a):
    """as the kernel takes numbers: float64, in a row; complex ones as pairs, two data sets"""
    if a.dtype.kind == "c":
        a = np.stack([a.real, a.imag], axis=-1)
    return np.ascontiguousarray(a, dtype=np.float64)


def _pieces(grid, xi):
    """for each axis the first and the last piece (between two points) that a query is in; the end ones serve what is outside"""
    if len(xi) == 1:
        lows = highs = xi[0].tolist()
    else:
        # (NaN, which reads nothing, is left out)
        lows, highs = np.fmin.reduce(xi, axis=0).tolist(), np.fmax.reduce(xi, axis=0).tolist()
    out = []
    for g, low, high in zip(grid, lows, highs):
        last = max(g.size - 2, 0)
        if low != low:
            out.append((0, 0))
            continue
        lo = min(max(int(g.searchsorted(low, "right")) - 1, 0), last)
        out.append((lo, lo if high == low else min(max(int(g.searchsorted(high, "right")) - 1, 0), last)))
    return out


def _fit(grid, values, number, sets, name):
    """the coefficients of a spline, an axis of them for each of the grid's and one for the data sets, and their exponent"""
    got = _algos.call("interpolate", "gridded_fit", (np.concatenate(grid), _floats(values).reshape(-1)),
                      (number, sets, *(g.size for g in grid)))
    if type(got) is int:
        _refused(got, name)
    coefs, gain = got
    return coefs.reshape(tuple(2 * g.size + 6 if number == _CUBIC and g.size > 2 else g.size for g in grid) + (sets,)), float(gain[0])


def _evaluate(grid, data, gain, number, sets, xi, extrapolate, nu, name):
    """the values at the rows of xi, a column for each data set.  data: the values on the grid (any trailing shape), or
    what `_fit` gave"""
    spline = number in (_CUBIC, _QUINTIC)
    held = [(0, k) for k in data.shape[:len(grid)]]
    if data.size > _WHOLE:
        if spline:
            for a, (g, (lo, hi)) in enumerate(zip(grid, _pieces(grid, xi))):
                n = g.size
                # (Interpolant::reads in the crate)
                if number == _QUINTIC:
                    held[a] = min(max(lo - 2, 0), n - 6), min(max(hi - 2, 0), n - 6) + 6
                elif n > 2:
                    held[a] = 2 * lo + 3 if lo else 0, 2 * n + 6 if hi + 2 >= n else 2 * hi + 7
            data = data[tuple(slice(*h) for h in held)]
        else:
            # (the smaller grid gives the same: a slope of pchip reads one point more on each side)
            more = 1 if number == _PCHIP else 0
            cut = tuple(slice(max(lo - more, 0), hi + 2 + more) for lo, hi in _pieces(grid, xi))
            grid, data = [g[c] for g, c in zip(grid, cut)], data[cut]
            held = [(0, g.size) for g in grid]
    axes = []
    for g, h, k in zip(grid, held, nu):
        axes += g.size, *h, k
    got = _algos.call("interpolate", "gridded", (np.concatenate(grid), _floats(data).reshape(-1), _floats(xi).reshape(-1)),
                      (number, sets, extrapolate, gain, *axes))
    if type(got) is int:
        _refused(got, name)
    return got[0]


# ---------------------------------------------------------------- SciPy

def _check_points(points):
    grid, descending = [], []
    for i, p in enumerate(points):
        p = np.asarray(p, dtype=float)
        if not np.all(p[1:] > p[:-1]):
            if not np.all(p[1:] < p[:-1]):
                raise ValueError(f"The points in dimension {i} must be strictly ascending or descending")
            descending.append(i)
            p = np.flip(p)
        # (a copy: a change of the caller's array doesn't reach it)
        grid.append(np.array(p))
    return tuple(grid), tuple(descending)


def _check_dimensionality(grid, values):
    if len(grid) > values.ndim:
        raise ValueError(f"There are {len(grid)} point arrays, but values has {values.ndim} dimensions")
    for i, p in enumerate(grid):
        if p.ndim != 1:
            raise ValueError(f"The points in dimension {i} must be 1-dimensional")
        if values.shape[i] != len(p):
            raise ValueError(f"There are {len(p)} points and {values.shape[i]} values in dimension {i}")
        # (SciPy takes an infinite end point, and gives NaN in one of the pieces beside it)
        if not np.isfinite(p).all():
            raise ValueError(f"The points in dimension {i} must be finite")


def _check_lengths(points, method, called=False):
    k = _DEGREES[method]
    for i, p in enumerate(points):
        n = len(np.atleast_1d(p))
        if n <= k:
            what = f"order {k}" if called and method in _DERIVATIVES else f"method {method}"
            raise ValueError(f"There are {n} points in dimension {i}, but {what} requires at least  {k + 1} points per dimension.")


def _coordinates(xi, ndim):
    """xi as an array whose last axis is the coordinates: a tuple holds an array for each"""
    if isinstance(xi, tuple) and len(xi) == 1:
        xi = xi[0]
    if isinstance(xi, tuple):
        return np.stack([np.asarray(x, dtype=float) for x in np.broadcast_arrays(*xi)], axis=-1)
    xi = np.asanyarray(xi)
    return xi.reshape(-1, ndim) if xi.ndim == 1 else xi


def _check_bounds(grid, xi):
    for i, p in enumerate(xi.T):
        if not (np.all(grid[i][0] <= p) and np.all(p <= grid[i][-1])):
            raise ValueError(f"One of the requested xi is out of bounds in dimension {i}")


def _spline(self, method):
    grid, values = self._grid, self._values
    sets = _sets(values, len(grid))
    if sets == 0:
        return None
    return _fit(grid, values, _NUMBER[method], sets, method)


def _sets(values, ndim):
    """how many real data sets there are on the grid"""
    n = 2 if values.dtype.kind == "c" else 1
    for k in values.shape[ndim:]:
        n *= k
    return n


def prepare(self, points, values, method, bounds_error, fill_value, solver, solver_args):
    """RegularGridInterpolator.__init__"""
    if method not in _METHODS:
        raise ValueError(f"Method '{method}' is not defined")
    points = tuple(points)
    if method in _DEGREES:
        _check_lengths(points, method)
    self.method = method
    self._spline = None
    self._finite = False
    self.bounds_error = bounds_error
    self._grid, self._descending_dimensions = _check_points(points)
    if not (hasattr(values, "ndim") and hasattr(values, "dtype")):
        values = np.asarray(values)
    if not np.issubdtype(values.dtype, np.inexact):
        values = values.astype(float)
    if np.finfo(values.dtype).bits > (128 if values.dtype.kind == "c" else 64):
        raise NotImplementedError("RegularGridInterpolator: values of more than double precision are not in Sagebrush yet")
    _check_dimensionality(self._grid, values)
    if fill_value is not None and not np.can_cast(np.asarray(fill_value).dtype, values.dtype, casting="same_kind"):
        raise ValueError("fill_value must be either 'None' or of a type compatible with values")
    self.fill_value = fill_value
    if self._descending_dimensions:
        values = np.flip(values, axis=self._descending_dimensions)
    self._values = values
    if method == "pchip" and values.dtype.kind == "c":
        raise ValueError("`PchipInterpolator` only works with real values. If you are trying to use the real components of the "
                         "passed array, use `np.real` on the array before passing to `RegularGridInterpolator`.")
    if method in _DERIVATIVES:
        # (the equations are solved directly: no solver of the caller's is needed, and none is asked)
        if solver is not None and not callable(solver):
            raise TypeError(f"'{type(solver).__name__}' object is not callable")
        dict(**(solver_args or {}))
        if method != "slinear":
            self._spline = _spline(self, method)
        elif not np.isfinite(values).all():
            raise ValueError("RHS must contain only finite numbers")
        else:
            # (the coefficients of this spline are the values: a copy, as the caller may use his array again)
            self._spline = np.array(values)
    elif solver is not None or solver_args:
        raise ValueError(f"{method =} does not accept the 'solver' argument. Got  {solver = } and with arguments {solver_args}.")


def evaluate(self, xi, method, nu):
    """RegularGridInterpolator.__call__"""
    method = self.method if method is None else method
    if method not in _METHODS:
        raise ValueError(f"Method '{method}' is not defined")
    if nu is not None and method not in _DERIVATIVES:
        raise ValueError(f"Can only compute derivatives for methods {_DERIVATIVES}, got {method =}.")
    grid, values = self._grid, self._values
    ndim = len(grid)
    if method != self.method and method in _DEGREES:
        _check_lengths(grid, method, called=True)
        if method == "pchip" and values.dtype.kind == "c":
            raise ValueError("`PchipInterpolator` only works with real values for `y`. If you are trying to use the real components "
                             "of the passed array, use `np.real` on the array before passing to `PchipInterpolator`.")
    xi = _coordinates(xi, ndim)
    if xi.shape[-1] != ndim:
        raise ValueError(f"The requested sample points xi have dimension {xi.shape[-1]} but this RegularGridInterpolator has dimension {ndim}")
    shape = xi.shape[:-1] + values.shape[ndim:]
    xi = np.asarray(xi, dtype=float).reshape(-1, ndim)
    if self.bounds_error:
        _check_bounds(grid, xi)
    orders = [0] * ndim
    if nu is not None:
        nu = np.asarray(nu)
        if nu.ndim != 1 or nu.size != ndim:
            raise ValueError(f"invalid number of derivative orders {nu = } for ndim = {ndim}.")
        if np.any(nu < 0):
            raise ValueError(f"derivatives must be positive, got {nu = }")
        orders = [int(k) for k in nu.tolist()]
        if any(a != b for a, b in zip(orders, nu.tolist())):
            raise ValueError(f"derivatives must be whole numbers, got {nu = }")
    for i, g in enumerate(grid):
        if g.size == 0:
            raise ValueError(f"There are no points in dimension {i}")

    number, name = _NUMBER[method], method
    kept = self._spline if method == self.method else None
    if name == "slinear" and kept is not None:
        values = kept
    elif number in (_LINEAR, _PCHIP) and name != "linear" and not self._finite:
        # (looked at once; the kernel looks at what it is given)
        if not np.isfinite(values).all():
            raise ValueError(_BAD.get(name, "RHS must contain only finite numbers"))
        self._finite = True
    complex_ = values.dtype.kind == "c"
    # (as SciPy: a sum with doubles for some methods, an array of the values' own type for the others)
    dtype = (np.complex128 if complex_ else np.float64) if name == "linear" or name in _DERIVATIVES else values.dtype
    sets = _sets(values, ndim)
    data, gain = values, 0.0
    if number in (_CUBIC, _QUINTIC) and sets:
        data, gain = kept if kept is not None else _spline(self, method)
    if sets == 0 or len(xi) == 0:
        return np.zeros(shape, dtype=dtype)
    fill = None if self.bounds_error else self.fill_value
    result = _evaluate(grid, data, gain, number, sets, xi, fill is None and not self.bounds_error, orders, name)
    if complex_:
        # (put together without arithmetic: an infinite part leaves the other)
        both = result.reshape(-1, 2)
        result = np.empty(len(both), dtype=np.complex128)
        result.real, result.imag = both[:, 0], both[:, 1]
        result = result.reshape(len(xi), -1)
    if complex_ or fill is not None and not (np.ndim(fill) == 0 and fill != fill):
        # (as SciPy: the fill value outside, and then NaN, without an imaginary part, where a coordinate is NaN)
        result = result.reshape((len(xi),) + values.shape[ndim:])
        if fill is not None:
            out = np.zeros(len(xi), dtype=bool)
            for x, g in zip(xi.T, grid):
                out |= (x < g[0]) | (x > g[-1])
            result[out] = fill
        result[np.isnan(xi).any(axis=1)] = np.nan
    return result.reshape(shape).astype(dtype, copy=False)


def interpn(points, values, xi, method, bounds_error, fill_value):
    from scipy.interpolate import RegularGridInterpolator
    if method not in _METHODS and method != "splinef2d":
        raise ValueError("interpn only understands the methods 'linear', 'nearest', 'slinear', 'cubic', 'quintic', 'pchip', "
                         f"and 'splinef2d'. You provided {method}.")
    if not hasattr(values, "ndim"):
        values = np.asarray(values)
    points = tuple(points)
    flat = method == "splinef2d"
    if (values.ndim > 2 or values.ndim == len(points) == 1) and flat:
        raise ValueError("The method splinef2d can only be used for 2-dimensional input data")
    if not bounds_error and fill_value is None and flat:
        raise ValueError("The method splinef2d does not support extrapolation.")
    if len(points) > values.ndim:
        raise ValueError(f"There are {len(points)} point arrays, but values has {values.ndim} dimensions")
    if len(points) != values.ndim and flat:
        raise ValueError("The method splinef2d can only be used for scalar data with one point per coordinate")
    grid, _ = _check_points(points)
    _check_dimensionality(grid, values)
    xi = _coordinates(xi, len(grid))
    if xi.shape[-1] != len(grid):
        raise ValueError(f"The requested sample points xi have dimension {xi.shape[-1]}, but this RegularGridInterpolator has "
                         f"dimension {len(grid)}")
    if bounds_error:
        _check_bounds(grid, xi)
    if not flat:
        return RegularGridInterpolator(points, values, method=method, bounds_error=bounds_error, fill_value=fill_value)(xi)
    # (the bicubic spline through the data is the tensor product of cubic ones)
    for i, g in enumerate(grid):
        if g.size < 4:
            raise ValueError(f"There are {g.size} points in dimension {i}, but method splinef2d requires at least  4 points per dimension.")
    if fill_value is not None and not np.can_cast(np.asarray(fill_value).dtype, np.result_type(values.dtype, float), casting="same_kind"):
        raise ValueError("fill_value must be either 'None' or of a type compatible with values")
    shape = xi.shape[:-1]
    xi = np.asarray(xi, dtype=float).reshape(-1, 2)
    # (a NaN in the data reaches every value of FITPACK's spline)
    if np.issubdtype(values.dtype, np.inexact) and not np.isfinite(values).all():
        result = np.full(len(xi), np.nan)
    else:
        result = RegularGridInterpolator(points, values, method="cubic", bounds_error=False)(xi)
    if not bounds_error:
        inside = np.ones(len(xi), dtype=bool)
        for x, g in zip(xi.T, grid):
            inside &= (g[0] <= x) & (x <= g[-1])
        # (a NaN coordinate counts as outside for this method)
        result = np.where(inside, result, fill_value)
    return result.reshape(shape)


# ---------------------------------------------------------------- MATLAB

def tensor(grids, V, qs, method):
    """The 'spline' (which extrapolates) or 'cubic' (convolution; NaN outside) interpolant of real, finite float64 V on the
    increasing grid vectors, at the flat coordinates qs; None where the kernel refuses them"""
    grids = [np.ascontiguousarray(g, dtype=np.float64) for g in grids]
    xi = np.stack(qs, axis=-1)
    try:
        if method == "cubic":
            return _evaluate(grids, V, 0.0, _CONVOLUTION, 1, xi, False, [0] * len(grids), method).reshape(-1)
        coefs, gain = _fit(grids, V, _CUBIC, 1, method)
        return _evaluate(grids, coefs, gain, _CUBIC, 1, xi, True, [0] * len(grids), method).reshape(-1)
    except ValueError:
        return None
