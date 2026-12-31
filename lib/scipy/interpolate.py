"""scipy.interpolate for Sagebrush: interp1d, the piecewise polynomials PPoly,
CubicHermiteSpline, CubicSpline, Akima1DInterpolator, PchipInterpolator and
BPoly, B-splines, FITPACK's splines of one and two variables; and over kernels
of our own (lib/_packs) pade, FloaterHormannInterpolator, AAA,
BarycentricInterpolator, KroghInterpolator, RBFInterpolator, griddata and its
interpolators, RegularGridInterpolator and interpn.

The algorithms are SciPy 1.18's scipy/interpolate (BSD 3-Clause, see
NOTICE.md), followed line for line so that the results are SciPy's to the
last bit: _interpolate.py's interp1d and PPoly, _polyint.py's
_Interpolator1D, _cubic.py's splines.  PPoly's evaluation, fix_continuity
and integrate, which SciPy has in Cython (_ppoly.pyx), are the same loops in
numpy, and CubicSpline's tridiagonal solve is LAPACK's dgtsv (as SciPy's
solve_banded calls it), in its order of operations; splines of 2000 points or
more, and integrals and antiderivatives over 200 pieces or more, are a kernel's
(_packs.interpolate_piecewise_cubic), whose last bits differ from SciPy's.
What is not ported (such as splines on n-dimensional grids) raises an error
saying it is not in Sagebrush yet (an AttributeError for a missing name,
so that hasattr() is False; NotImplementedError for a missing option or
method), never a plausible answer.  (Under CPython, use SciPy
itself.)
"""
try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)
import numpy as np
import _numpy
import math as _math
from scipy._fitpack import insert, splprep, splrep, sproot
from scipy._bsplines import BSpline, make_interp_spline, make_lsq_spline, splder, splantider, splev, splint

__all__ = ["interp1d", "PPoly", "CubicHermiteSpline", "CubicSpline", "PchipInterpolator",
           "pchip_interpolate", "Akima1DInterpolator", "BPoly", "BSpline", "make_interp_spline",
           "make_lsq_spline", "splder", "splantider", "splev", "splint", "insert", "splprep", "splrep", "sproot",
           "pade", "FloaterHormannInterpolator", "AAA", "BarycentricInterpolator", "KroghInterpolator",
           "barycentric_interpolate", "krogh_interpolate", "RBFInterpolator", "griddata", "LinearNDInterpolator",
           "NearestNDInterpolator", "CloughTocher2DInterpolator", "RegularGridInterpolator", "interpn"]

# Fetched with the kernels they are made of, when first asked for.
_KERNELS = ("UnivariateSpline", "InterpolatedUnivariateSpline", "LSQUnivariateSpline", "BivariateSpline",
            "SmoothBivariateSpline", "LSQBivariateSpline", "RectBivariateSpline", "make_smoothing_spline", "spalde",
            "bisplrep", "bisplev")
__all__ += _KERNELS

# scipy.interpolate's other public names: listed by dir(), as SciPy's are, but each a miss (the _not_yet module's
# AttributeError, which says it is not in Sagebrush yet), so hasattr() answers False rather than raising
_NOT_YET = ("LSQSphereBivariateSpline", "NdBSpline", "NdPPoly", "Rbf", "RectSphereBivariateSpline",
            "SmoothSphereBivariateSpline", "approximate_taylor_polynomial",
            "generate_knots", "interp2d", "lagrange", "make_splprep", "make_splrep")


def _unsupported(what):
    return NotImplementedError("scipy.interpolate.%s is not in Sagebrush yet (what is: %s)"
                               % (what, ", ".join(__all__)))


def __getattr__(name):
    if name in _KERNELS:
        try:
            from _packs import interpolate_scipy_splines as kernels
        except ImportError as e:
            # (without a connection: `import *` still works, and calling says what is missing)
            why = e

            def unavailable(*args, **kwargs):
                raise why
            return unavailable
        found = globals()[name] = getattr(kernels, name)
        return found
    msg = "module 'scipy.interpolate' has no attribute %r" % name
    raise _missing(msg, name, __name__)


def __dir__():
    return sorted({*globals(), *_KERNELS, *_NOT_YET})


# From this many pieces on the kernels of _packs.interpolate_piecewise_cubic take the place of loops over the pieces.
# (Below it the loops give SciPy's last bit, and cost less than loading the kernels, about 0.1 s once.  A spline's loop is
# quicker than those of an integral and an antiderivative.)
_KERNEL_FROM = 200
_SPLINE_KERNEL_FROM = 2000


def _pack(name, *args):
    """What a function of _packs.interpolate_piecewise_cubic returns, or None where it isn't there (no connection) or
    has no answer: then the loop does it."""
    try:
        from _packs import interpolate_piecewise_cubic as pack
        return getattr(pack, name)(*args)
    except (ImportError, MemoryError, RuntimeError):
        return None


def _prod(shape):
    p = 1
    for s in shape:
        p *= s
    return p


# ------------------------------------------------------------ _polyint.py

class _Interpolator1D:
    """Common features in univariate interpolation (SciPy's _Interpolator1D)."""

    def __init__(self, xi=None, yi=None, axis=None):
        self._y_axis = axis
        self._y_extra_shape = None
        self.dtype = None
        if yi is not None:
            self._set_yi(yi, xi=xi, axis=axis)

    def __call__(self, x):
        x, x_shape = self._prepare_x(x)
        y = self._evaluate(x)
        return self._finish_y(y, x_shape)

    def _evaluate(self, x):
        raise NotImplementedError()

    def _prepare_x(self, x):
        x = np.asarray(x)
        if not np.issubdtype(x.dtype, np.inexact):
            x = x.astype(np.float64)
        x_shape = x.shape
        return x.ravel(), x_shape

    def _finish_y(self, y, x_shape):
        y = y.reshape(x_shape + self._y_extra_shape)
        if self._y_axis != 0 and x_shape != ():
            nx = len(x_shape)
            ny = len(self._y_extra_shape)
            s = (list(range(nx, nx + self._y_axis))
                 + list(range(nx)) + list(range(nx + self._y_axis, nx + ny)))
            y = y.transpose(s)
        return y

    def _reshape_yi(self, yi, check=False):
        yi = np.asarray(yi)
        # (axis 0 already first: moveaxis's identity view, which reshape below makes a view of the same base anyway)
        if not (self._y_axis == 0 and type(self._y_axis) is int and yi.ndim > 0):
            # (a 2-D y with its last axis to the front: moveaxis's view is the transpose, made directly: a solver's
            # history (2, N), rebuilt every step)
            if yi.ndim == 2 and type(self._y_axis) is int and self._y_axis in (1, -1):
                yi = yi.T
            else:
                yi = np.moveaxis(yi, self._y_axis, 0)
        if check and yi.shape[1:] != self._y_extra_shape:
            ok_shape = (f"{self._y_extra_shape[-self._y_axis:]!r} + (N,) + "
                        f"{self._y_extra_shape[:-self._y_axis]!r}")
            raise ValueError(f"Data must be of shape {ok_shape}")
        return yi.reshape((yi.shape[0], -1))

    def _set_yi(self, yi, xi=None, axis=None):
        if axis is None:
            axis = self._y_axis
        if axis is None:
            raise ValueError("no interpolation axis specified")
        yi = np.asarray(yi)
        shape = yi.shape
        if shape == ():
            shape = (1,)
        if xi is not None and shape[axis] != len(xi):
            raise ValueError("x and y arrays must be equal in length along "
                             "interpolation axis.")
        self._y_axis = (axis % yi.ndim)
        self._y_extra_shape = yi.shape[:self._y_axis] + yi.shape[self._y_axis + 1:]
        self.dtype = None
        self._set_dtype(yi.dtype)

    def _set_dtype(self, dtype, union=False):
        if np.issubdtype(dtype, np.complexfloating) \
                or (self.dtype is not None and np.issubdtype(self.dtype, np.complexfloating)):
            self.dtype = np.complex128
        else:
            if not union or self.dtype != np.complex128:
                self.dtype = np.float64


# ------------------------------------------------------------ interp1d

def _check_broadcast_up_to(arr_from, shape_to, name):
    shape_from = arr_from.shape
    if len(shape_to) >= len(shape_from):
        for t, f in zip(shape_to[::-1], shape_from[::-1]):
            if f != 1 and f != t:
                break
        else:
            if arr_from.size != 1 and arr_from.shape != shape_to:
                arr_from = np.ones(shape_to, arr_from.dtype) * arr_from
            return arr_from.ravel()
    raise ValueError(f'{name} argument must be able to broadcast up '
                     f'to shape {shape_to} but had shape {shape_from}')


def _do_extrapolate(fill_value):
    return isinstance(fill_value, str) and fill_value == 'extrapolate'


def _ascending_f64(x, y, axis):
    """Whether interp1d's mergesort of x would leave it as it is: a 1-D float64 x in ascending order (equal values
    keep their places in a stable sort; a NaN fails the comparison), with a numeric y and an in-range int axis
    (anything else takes the sort, its gathers and their errors)."""
    if not (type(x) is np.ndarray and type(y) is np.ndarray and type(axis) is int):
        return False
    if x.ndim != 1 or x.dtype != _F64 or y.dtype.kind not in 'biufc' or not -y.ndim <= axis < y.ndim:
        return False
    if y.shape[axis] != x.shape[0]:
        return False
    return _numpy.ascending_f64(x)


_F64 = np.dtype(np.float64)
_FINISH_Y = _Interpolator1D._finish_y
_INF = float("inf")
_FAST_X_MAX = 16  # (x_new arrays of up to this many points take interp1d's point-by-point path)


def _fast_points(x):
    """x_new as a list of Python floats and its shape, when it is a float, a float64 scalar or array of at most
    _FAST_X_MAX points (or a list of as many floats), exactly what _prepare_x makes of it; else None."""
    tx = type(x)
    if tx is float or tx is np.float64:
        return [float(x)], ()
    if tx is np.ndarray:
        if x.dtype != _F64 or x.ndim > 1 or (x.ndim == 1 and not 0 < x.shape[0] <= _FAST_X_MAX):
            return None
        return ([float(x)], ()) if x.ndim == 0 else (x.tolist(), x.shape)
    if tx is list and 0 < len(x) <= _FAST_X_MAX:
        for v in x:
            if type(v) is not float:
                return None
        return x, (len(x),)
    return None


def _sub_overflows(d, a, b):
    """Whether NumPy's subtraction d = a - b of arrays overflowed: a real float d with an infinite difference of finite
    values (1), or not (0)."""
    if d.dtype.kind != "f" or not np.isinf(d).any():
        return 0
    return int(bool((np.isinf(d) & np.isfinite(a) & np.isfinite(b)).any()))


def _overflowed(d, a, b):
    """_sub_overflows for Python floats."""
    return abs(d) == _INF and abs(a) < _INF and abs(b) < _INF


def _report_overflow(name, count=1):
    """NumPy's floating-point overflow in count calls of the ufunc name, by the over error mode (np.seterr,
    np.errstate): each one warned or printed, or the first raised."""
    if count == 0:
        return
    mode = np.geterr()["over"]
    msg = "overflow encountered in " + name
    if mode == "warn":
        import warnings
        for _ in range(count):
            warnings.warn(msg, RuntimeWarning, stacklevel=2)
    elif mode == "print":
        import sys
        for _ in range(count):
            print("Warning: " + msg, file=sys.stderr)
    elif mode == "raise":
        raise FloatingPointError(msg)
    elif mode == "call":
        raise NameError("python callback specified for overflow (in  %s) but no function found." % name)
    elif mode == "log":
        raise NameError("log specified for overflow (in %s) but no object with write method found." % name)


def _fill_row(fill, ncols, dtype):
    """A fill value (below or above) as the row interp1d's masked assignment writes, when that is a plain copy (the
    fill already of the result's dtype, of 1 or ncols entries); else None."""
    if type(fill) is not np.ndarray or fill.dtype != dtype or fill.ndim != 1:
        return None
    if fill.shape[0] == ncols:
        return fill.tolist()
    if fill.shape[0] == 1:
        return fill.tolist() * ncols
    return None


def _search_points(a, vs, left):
    # np.searchsorted(a, vs)'s own search at a few floats, without copying all of a
    return np._search_numeric(len(a), lambda i: np._search_key(a[i]), [np._search_key(v) for v in vs], left)


class interp1d(_Interpolator1D):
    """Interpolate a 1-D function (legacy): kind 'linear', 'nearest',
    'nearest-up', 'previous', 'next', or a spline: 'zero', 'slinear',
    'quadratic', 'cubic' or its degree."""

    def __init__(self, x, y, kind='linear', axis=-1,
                 copy=True, bounds_error=None, fill_value=np.nan,
                 assume_sorted=False):
        # (interp1d itself, kind 'linear', copy=True, not assume_sorted, an int axis: for exact float64 ndarrays, x
        # 1-d and ascending, the runtime makes the copies and checks in one call (_numpy.interp1d_prep), and the
        # attributes below are the general path's, set in its order; a delay-equation solver's history, rebuilt every
        # step, #12139)
        if type(self) is interp1d and type(kind) is str and kind == 'linear' and copy is True \
                and assume_sorted is False and type(axis) is int:
            prep = _numpy.interp1d_prep(x, y, axis)
            if prep is not None:
                x, y, ax, extra = prep
                self._y_axis = ax
                self._y_extra_shape = extra
                self.dtype = np.float64
                self.bounds_error = bounds_error
                self.copy = copy
                self.axis = ax
                self.y = y
                self._y = self._reshape_yi(y)
                self.x = x
                self._kind = kind
                self._call = interp1d._call_linear_np if len(extra) == 0 and not _do_extrapolate(fill_value) \
                    else interp1d._call_linear
                self.fill_value = fill_value
                return
        _Interpolator1D.__init__(self, x, y, axis=axis)
        self.bounds_error = bounds_error
        self.copy = copy
        if kind in ['zero', 'slinear', 'quadratic', 'cubic']:
            order = {'zero': 0, 'slinear': 1, 'quadratic': 2, 'cubic': 3}[kind]
            kind = 'spline'
        elif isinstance(kind, int):
            order = kind
            kind = 'spline'
        elif kind not in ('linear', 'nearest', 'nearest-up', 'previous', 'next'):
            raise NotImplementedError(f"{kind} is unsupported: Use fitpack "
                                      "routines for other types.")
        # copy=False keeps the caller's arrays when no conversion is needed, as SciPy does
        x = np.array(x, copy=True) if copy else np.asarray(x)
        y = np.array(y, copy=True) if copy else np.asarray(y)
        if not assume_sorted:
            if _ascending_f64(x, y, axis):
                # (already ascending: the stable sort's permutation is the identity and its gathers fresh C-order
                # copies, as np.array(copy=True) has just made; a solver's history, rebuilt every step, skips the sort)
                if not (copy and x.flags.c_contiguous and y.flags.c_contiguous and x.flags.writeable
                        and y.flags.writeable):
                    x = x.copy()
                    y = y.copy()
            else:
                ind = np.argsort(x, kind="mergesort")
                x = x[ind]
                y = np.take(y, ind, axis=axis)
        if x.ndim != 1:
            raise ValueError("the x array must have exactly one dimension.")
        if y.ndim == 0:
            raise ValueError("the y array must have at least one dimension.")
        if not np.issubdtype(y.dtype, np.inexact):
            y = y.astype(np.float64)
        self.axis = axis % y.ndim
        self.y = y
        self._y = self._reshape_yi(self.y)
        self.x = x
        del y, x
        self._kind = kind
        minval = 1
        if kind == 'nearest':
            self._side = 'left'
            self.x_bds = self.x / 2.0
            self.x_bds = self.x_bds[1:] + self.x_bds[:-1]
            self._call = self.__class__._call_nearest
        elif kind == 'nearest-up':
            self._side = 'right'
            self.x_bds = self.x / 2.0
            self.x_bds = self.x_bds[1:] + self.x_bds[:-1]
            self._call = self.__class__._call_nearest
        elif kind == 'previous':
            self._side = 'left'
            self._ind = 0
            self._x_shift = np.nextafter(self.x, -np.inf)
            self._call = self.__class__._call_previousnext
            if _do_extrapolate(fill_value):
                self._check_and_update_bounds_error_for_extrapolation()
                fill_value = (np.nan, np.take(self.y, -1, axis))
        elif kind == 'next':
            self._side = 'right'
            self._ind = 1
            self._x_shift = np.nextafter(self.x, np.inf)
            self._call = self.__class__._call_previousnext
            if _do_extrapolate(fill_value):
                self._check_and_update_bounds_error_for_extrapolation()
                fill_value = (np.take(self.y, 0, axis), np.nan)
        elif kind == 'spline':
            minval = order + 1
            nan, xx, yy = False, self.x, self._y
            if order > 1:
                # (with one NaN the whole spline is NaN: the shape is got from other data)
                mask = np.isnan(self.x)
                if mask.any():
                    if mask.all():
                        raise ValueError("`x` array is all-nan")
                    xx = np.linspace(np.nanmin(self.x), np.nanmax(self.x), len(self.x))
                    nan = True
                if np.isnan(self._y).any():
                    yy = np.ones_like(self._y)
                    nan = True
            self._spline = make_interp_spline(xx, yy, k=order, check_finite=False)
            self._call = self.__class__._call_nan_spline if nan else self.__class__._call_spline
        else:
            np_dtypes = (np.dtype(np.float64), np.dtype(int))
            cond = self.x.dtype in np_dtypes and self.y.dtype in np_dtypes
            cond = cond and self.y.ndim == 1
            cond = cond and not _do_extrapolate(fill_value)
            if cond:
                self._call = self.__class__._call_linear_np
            else:
                self._call = self.__class__._call_linear
        if len(self.x) < minval:
            raise ValueError(f"x and y arrays must have at least {minval} entries")
        self.fill_value = fill_value

    @property
    def fill_value(self):
        """The fill value."""
        return self._fill_value_orig

    @fill_value.setter
    def fill_value(self, fill_value):
        if _do_extrapolate(fill_value):
            self._check_and_update_bounds_error_for_extrapolation()
            self._extrapolate = True
        else:
            broadcast_shape = (self.y.shape[:self.axis] +
                               self.y.shape[self.axis + 1:])
            if len(broadcast_shape) == 0:
                broadcast_shape = (1,)
            if isinstance(fill_value, tuple) and len(fill_value) == 2:
                below_above = [np.asarray(fill_value[0]),
                               np.asarray(fill_value[1])]
                names = ('fill_value (below)', 'fill_value (above)')
                for ii in range(2):
                    below_above[ii] = _check_broadcast_up_to(
                        below_above[ii], broadcast_shape, names[ii])
            else:
                fill_value = np.asarray(fill_value)
                below_above = [_check_broadcast_up_to(
                    fill_value, broadcast_shape, 'fill_value')] * 2
            self._fill_value_below, self._fill_value_above = below_above
            self._extrapolate = False
            if self.bounds_error is None:
                self.bounds_error = True
        self._fill_value_orig = fill_value

    def _check_and_update_bounds_error_for_extrapolation(self):
        if self.bounds_error:
            raise ValueError("Cannot extrapolate and raise "
                             "at the same time.")
        self.bounds_error = False

    def __call__(self, x):
        # (a few float points, as a delay-equation solver asks for, point by point: the same searches (np.searchsorted's
        # and np.interp's, over the floats of x) and float operations as below on each, without the array round
        # trips; whatever else, the general path)
        # (only for data of at most _FAST_X_MAX columns, checked first, so that wider data pays nothing for it)
        # (interp1d itself only, checked before any attribute is read: a subclass may set them up lazily)
        pts = None
        if type(self) is interp1d:
            _y = self._y
            if type(_y) is np.ndarray and _y.ndim == 2 and _y.shape[1] <= _FAST_X_MAX:
                pts = _fast_points(x)
        if pts is not None:
            y, finished = self._evaluate_points(pts[0], pts[1])
            if y is not None:
                # (_finish_y called once, here, as on the general path, unless the runtime call made its shape)
                return y if finished else self._finish_y(y, pts[1])
        return _Interpolator1D.__call__(self, x)

    def _evaluate_points(self, vs, x_shape):
        """_evaluate at the Python floats vs, of shape x_shape, for float64 x and data, and whether that is already
        _finish_y's result; or None where that would not be exactly what _evaluate gives (other dtypes, a zero-width
        interval, a bounds error, a fill to convert)."""
        x = self.x
        call = self._call
        if call is interp1d._call_linear_np:
            # (np.interp's own steps for each point (its NaN, ends, search, exact knots and slopes), then the
            # fills, below before above, and for 1-d data _finish_y's reshape, in one runtime call; None where x and
            # y are not float64 1-d arrays of one length n >= 2, bounds_error not a bool (whose truth _check_bounds
            # reads at every call) or a bounds error to raise, or a fill not one float64 value)
            # (_finish_y fused only for 1-d data and interp1d's own method, none of an instance's or a patched one)
            plain = (self._y_axis == 0 and self._y_extra_shape == () and interp1d._finish_y is _FINISH_Y
                     and "_finish_y" not in self.__dict__)
            shape = x_shape if plain else None
            if self._extrapolate:
                y = _numpy.interp1d_linear_points(vs, x, self.y, True, None, None, None, shape)
            else:
                y = _numpy.interp1d_linear_points(vs, x, self.y, False, self.bounds_error, self._fill_value_below,
                                                  self._fill_value_above, shape)
            return y, plain
        if type(x) is not np.ndarray or x.dtype != _F64 or x.ndim != 1 or x.shape[0] < 2:
            return None, False
        # (bounds_error a bool, whose truth _check_bounds reads at every call; anything else the general path's)
        if not self._extrapolate and type(self.bounds_error) is not bool:
            return None, False
        n = x.shape[0]
        _y = self._y
        if type(_y) is not np.ndarray or _y.ndim != 2 or _y.shape[0] != n:
            return None, False
        dtype = _y.dtype
        ncols = _y.shape[1]
        # (float64 data only, and a few columns: a wide row is the array kernels' to make faster)
        if dtype != _F64 or ncols > _FAST_X_MAX:
            return None, False
        rows = []
        if call is interp1d._call_linear:
            # (_call_linear's interval, clipped to the inner ones, and its two weights, in its order)
            if dtype != _F64:
                return None, False
            # (the loop below in one runtime call, exactly; None where the loop would return None or not run)
            if self._extrapolate:
                y = _numpy.interp1d_linear_rows(vs, x, _y, True, None, None, None)
            else:
                y = _numpy.interp1d_linear_rows(vs, x, _y, False, self.bounds_error, self._fill_value_below,
                                                self._fill_value_above)
            if y is not None:
                return y, False
            for v in vs:
                hi = min(max(_search_points(x, [v], True)[0], 1), n - 1)
                lo = hi - 1
                x_lo, x_hi = float(x[lo]), float(x[hi])
                dx = x_hi - x_lo
                if dx == 0:
                    return None, False
                if _overflowed(dx, x_hi, x_lo) or _overflowed(v - x_lo, v, x_lo) or _overflowed(x_hi - v, x_hi, v):
                    return None, False  # (an overflowing subtraction: _call_linear's to report, by the over mode)
                a = (v - x_lo) / dx
                b = (x_hi - v) / dx
                row = [a * p + b * q for p, q in zip(_y[hi].tolist(), _y[lo].tolist())]
                for r in row:
                    if r != r:
                        return None, False  # (a NaN: the array kernels' to make, sign bit and all)
                rows.append(row)
        elif call is interp1d._call_nearest or call is interp1d._call_previousnext:
            if call is interp1d._call_nearest:
                bds, shift, i_lo, i_hi = self.x_bds, 0, 0, n - 1
            else:
                ind = self._ind
                bds, shift, i_lo, i_hi = self._x_shift, ind - 1, 1 - ind, n - ind
            if type(bds) is not np.ndarray or bds.dtype != _F64 or bds.ndim != 1:
                return None, False
            for pos in _search_points(bds, vs, self._side == "left"):
                i = min(max(pos, i_lo), i_hi) + shift
                rows.append(_y[i].tolist())
        else:
            return None, False
        if not self._extrapolate:
            # (_check_bounds: a bounds error is the general path's to raise; then the fills, below before above,
            # which _evaluate assigns even where no point is out of range: a fill to convert (its warnings) or to
            # broadcast is the general path's too)
            x0, x1 = float(x[0]), float(x[n - 1])
            below = [v < x0 for v in vs]
            above = [v > x1 for v in vs]
            if (True in below or True in above) and self.bounds_error:
                return None, False
            fill_below = _fill_row(self._fill_value_below, ncols, dtype)
            fill_above = _fill_row(self._fill_value_above, ncols, dtype)
            if fill_below is None or fill_above is None:
                return None, False
            for k in range(len(vs)):
                if above[k]:
                    rows[k] = fill_above
                elif below[k]:
                    rows[k] = fill_below
        return np.array(rows, dtype=dtype).reshape((len(vs), ncols)), False

    def _call_spline(self, x_new):
        return self._spline(x_new)

    def _call_nan_spline(self, x_new):
        out = self._spline(x_new)
        out[...] = np.nan
        return out

    def _call_linear_np(self, x_new):
        return np.interp(x_new, self.x, self.y)

    def _call_linear(self, x_new):
        x_new_indices = np.searchsorted(self.x, x_new)
        x_new_indices = x_new_indices.clip(1, len(self.x) - 1).astype(int)
        lo = x_new_indices - 1
        hi = x_new_indices
        x_lo = self.x[lo]
        x_hi = self.x[hi]
        y_lo = self._y[lo]
        y_hi = self._y[hi]
        with np.errstate(over='ignore'):
            d_lo = x_new - x_lo
            dx = x_hi - x_lo
            d_hi = x_hi - x_new
        # (SciPy's four subtractions, x_new - x_lo and x_hi - x_lo, then x_hi - x_new and x_hi - x_lo again: each one
        # that overflows reported as NumPy's subtract reports it, by the over error mode)
        dx_over = _sub_overflows(dx, x_hi, x_lo)
        _report_overflow("subtract", _sub_overflows(d_lo, x_new, x_lo) + dx_over)
        _report_overflow("subtract", _sub_overflows(d_hi, x_hi, x_new) + dx_over)
        y_new = (
            (d_lo / dx)[:, None] * y_hi
            + (d_hi / dx)[:, None] * y_lo
        )
        return y_new

    def _call_nearest(self, x_new):
        x_new_indices = np.searchsorted(self.x_bds, x_new, side=self._side)
        x_new_indices = x_new_indices.clip(0, len(self.x) - 1).astype(np.intp)
        return self._y[x_new_indices]

    def _call_previousnext(self, x_new):
        x_new_indices = np.searchsorted(self._x_shift, x_new, side=self._side)
        x_new_indices = x_new_indices.clip(1 - self._ind,
                                           len(self.x) - self._ind).astype(np.intp)
        return self._y[x_new_indices + self._ind - 1]

    def _evaluate(self, x_new):
        x_new = np.asarray(x_new)
        y_new = self._call(self, x_new)
        if not self._extrapolate:
            below_bounds, above_bounds = self._check_bounds(x_new)
            if len(y_new) > 0:
                y_new[below_bounds] = self._fill_value_below
                y_new[above_bounds] = self._fill_value_above
        return y_new

    def _check_bounds(self, x_new):
        below_bounds = x_new < self.x[0]
        above_bounds = x_new > self.x[-1]
        if self.bounds_error and below_bounds.any():
            below_bounds_value = x_new[np.argmax(below_bounds)]
            raise ValueError(f"A value ({below_bounds_value}) in x_new is below "
                             f"the interpolation range's minimum value ({self.x[0]}).")
        if self.bounds_error and above_bounds.any():
            above_bounds_value = x_new[np.argmax(above_bounds)]
            raise ValueError(f"A value ({above_bounds_value}) in x_new is above "
                             f"the interpolation range's maximum value ({self.x[-1]}).")
        return below_bounds, above_bounds


# ------------------------------------------------------------ _ppoly.pyx, in numpy

def _find_intervals(x, xv, extrapolate):
    """_ppoly's find_interval for ascending breakpoints x, at every point of
    xv: the interval i with x[i] <= v < x[i+1] (v == x[-1] in the last one;
    out of range, the first or last if extrapolating), and which points
    have none (NaN, or out of range without extrapolation)."""
    n = len(x)
    if x[n - 1] < x[0]:
        # (decreasing: x[i] >= v > x[i+1])
        return _find_intervals(-x, -xv, extrapolate)
    a, b = x[0], x[n - 1]
    idx = np.searchsorted(x, xv, side='right') - 1
    idx = idx.clip(0, n - 2)
    inside = (xv >= a) & (xv <= b)
    if extrapolate:
        valid = inside | (xv < a) | (xv > b)
    else:
        valid = inside
    return idx, valid


def _evaluate_poly1(s, c, ci, dx):
    """evaluate_poly1 at every point: s the offsets from each point's
    breakpoint, c (k, m, r), ci the intervals, dx the derivative (or
    antiderivative, < 0) order; the result (len(s), r)."""
    k = c.shape[0]
    res = np.zeros((len(s), c.shape[2]), dtype=c.dtype)
    z = np.ones(len(s))
    if dx < 0:
        for kp in range(-dx):
            z = z * (s / (kp + 1))
    for kp in range(k):
        if dx == 0:
            prefactor = 1.0
        elif dx > 0:
            if kp < dx:
                continue
            prefactor = 1.0
            for kk in range(kp, kp - dx, -1):
                prefactor *= kk
        else:
            prefactor = 1.0
            for kk in range(kp, kp - dx):
                prefactor /= kk + 1
        res = res + c[k - kp - 1][ci] * z[:, None] * prefactor
        if kp < k - 1 and kp >= dx:
            z = z * s
    return res


_C_NAMES = {'l': 'long', 'q': 'long long', 'i': 'int', 'h': 'short', 'b': 'signed char', '?': 'bool', 'f': 'float'}


def _c_double(a):
    # (a const double[::1] argument of _ppoly.pyx)
    if a.dtype != np.float64:
        kind = a.dtype.char
        got = 'Python object' if kind == 'O' else "'%s'" % _C_NAMES.get(kind, a.dtype.name)
        raise ValueError("Buffer dtype mismatch, expected 'const double' but got " + got)


def _c_arrays(c, x):
    # The arrays as _ppoly.pyx and _bspl take them: construct_fast checks none, and integer coefficients have
    # no compiled loop.
    if c.dtype != np.float64 and c.dtype != np.complex128:
        raise TypeError("No matching signature found")
    _c_double(x)


def _derivative_order(nu):
    # Cython's conversion to a C int: a float is truncated
    if not hasattr(type(nu), '__int__') or isinstance(nu, str):
        raise TypeError("an integer is required")
    nu = int(nu)
    if not -2**31 <= nu < 2**31:
        raise OverflowError("value too large to convert to int" if -2**63 <= nu < 2**63 else
                            "Python int too large to convert to C long")
    return nu


def _ppoly_evaluate(c, x, xv, dx, extrapolate):
    _c_arrays(c, x)
    out = np.empty((len(xv), c.shape[2]), dtype=c.dtype)
    if len(xv) == 0:
        return out
    idx, valid = _find_intervals(x, xv, extrapolate)
    s = xv - x[idx]
    out = _evaluate_poly1(s, c, idx, dx)
    if not valid.all():
        out[~valid] = np.nan
    return out


def _fix_continuity(c, x, order):
    """Make the added low-order coefficients of an antiderivative continuous
    up to `order` across each breakpoint (_ppoly's fix_continuity)."""
    k = c.shape[0]
    if c.shape[1] >= _KERNEL_FROM and c.shape[2] and _pack("continuous", c, x, order):
        return
    for ip in range(1, c.shape[1]):
        s = np.array([x[ip] - x[ip - 1]])
        for dx in range(order, -1, -1):
            res = _evaluate_poly1(s, c, np.array([ip - 1]), dx)[0]
            for kp in range(dx):
                res = res / (kp + 1)
            c[k - dx - 1, ip] = res


def _ppoly_integrate(c, x, a, b, extrapolate):
    """The integral over [a, b] (a <= b) of each column (_ppoly's integrate)."""
    if b < a:
        raise ValueError("Integral bounds not in order")
    down = x[-1] < x[0]
    if down:
        a, b = b, a  # (the pieces in their own order; the sign is turned at the end)
    xa = np.array([float(a)])
    xb = np.array([float(b)])
    ia, va_ok = _find_intervals(x, xa, extrapolate)
    ib, vb_ok = _find_intervals(x, xb, extrapolate)
    if not (va_ok[0] and vb_ok[0]):
        # SciPy integrates the real and imaginary parts apart: both are NaN
        if np.iscomplexobj(c):
            return np.full(c.shape[2], complex(np.nan, np.nan), dtype=c.dtype)
        return np.full(c.shape[2], np.nan)
    start, end = int(ia[0]), int(ib[0])
    if end - start >= _KERNEL_FROM and c.shape[2] and np.isfinite(a) and np.isfinite(b):
        out = _pack("integral", c[:, start:end + 1], x[start:end + 2], a, b)
        if out is not None:
            return -out if down else out
    out = np.zeros(c.shape[2], dtype=c.dtype)
    for k in range(start, end + 1):
        hi = xb - x[k] if k == end else np.array([x[k + 1] - x[k]])
        lo = xa - x[k] if k == start else np.array([0.0])
        vb = _evaluate_poly1(hi, c, np.array([k]), -1)[0]
        va = _evaluate_poly1(lo, c, np.array([k]), -1)[0]
        out = out + vb - va
    return -out if down else out


def _poch(z, m):
    """The rising factorial z (z+1) ... (z+m-1) of small integers."""
    r = np.ones(len(z))
    for j in range(m):
        r = r * (z + j)
    return r


# ------------------------------------------------------------ PPoly

class PPoly:
    """Piecewise polynomial in the power basis: c[k, i] is the coefficient of
    (x - x[i])**(n-k) on the interval between x[i] and x[i+1]."""

    def __init__(self, c, x, extrapolate=None, axis=0):
        self.c = np.asarray(c)
        self.x = np.ascontiguousarray(x, dtype=np.float64)
        if extrapolate is None:
            extrapolate = True
        elif extrapolate != 'periodic':
            extrapolate = bool(extrapolate)
        self.extrapolate = extrapolate
        if self.c.ndim < 2:
            raise ValueError("Coefficients array must be at least "
                             "2-dimensional.")
        if not (0 <= axis < self.c.ndim - 1):
            raise ValueError(f"axis={axis} must be between 0 and {self.c.ndim - 1}")
        self.axis = axis
        if axis != 0:
            self.c = np.moveaxis(self.c, axis + 1, 0)
            self.c = np.moveaxis(self.c, axis + 1, 0)
        if self.x.ndim != 1:
            raise ValueError("x must be 1-dimensional")
        if self.x.size < 2:
            raise ValueError("at least 2 breakpoints are needed")
        if self.c.ndim < 2:
            raise ValueError("c must have at least 2 dimensions")
        if self.c.shape[0] == 0:
            raise ValueError("polynomial must be at least of order 0")
        if self.c.shape[1] != self.x.size - 1:
            raise ValueError("number of coefficients != len(x)-1")
        dx = np.diff(self.x)
        if not (np.all(dx >= 0) or np.all(dx <= 0)):
            raise ValueError("`x` must be strictly increasing or decreasing.")
        dtype = self._get_dtype(self.c.dtype)
        self.c = np.ascontiguousarray(self.c, dtype=dtype)

    def _get_dtype(self, dtype):
        if np.issubdtype(dtype, np.complexfloating) \
                or np.issubdtype(self.c.dtype, np.complexfloating):
            return np.complex128
        return np.float64

    @classmethod
    def construct_fast(cls, c, x, extrapolate=None, axis=0):
        self = object.__new__(cls)
        self.c = np.asarray(c)
        self.x = np.asarray(x)
        self.axis = axis
        if extrapolate is None:
            extrapolate = True
        self.extrapolate = extrapolate
        return self

    def _c3(self, c=None):
        c = self.c if c is None else c
        return c.reshape((c.shape[0], c.shape[1], -1))

    def extend(self, c, x):
        """Add pieces at one end, in place: x, sorted as self.x is, holds the new breakpoints, all of them beyond that end, and
        c, of shape (k, len(x), ...), the coefficients of the pieces they add."""
        c, x = np.asarray(c), np.asarray(x)
        if c.ndim < 2:
            raise ValueError("c must have at least 2 dimensions")
        if x.ndim != 1:
            raise ValueError("x must be 1-dimensional")
        if x.shape[0] != c.shape[1]:
            raise ValueError(f"x has {x.shape[0]} breakpoints and c has {c.shape[1]} pieces: as many are needed")
        if c.shape[2:] != self.c.shape[2:]:
            raise ValueError(f"c.shape[2:] is {c.shape[2:]}, and must be {self.c.shape[2:]}, as that of the coefficients there")
        if c.size == 0:
            return
        if np.iscomplexobj(x):
            raise ValueError("x must be real")
        x = x.astype(np.float64)
        # (compared turned round where self.x decreases)
        turn = 1. if self.x[-1] >= self.x[0] else -1.
        old, more = turn * self.x, turn * x
        if not np.all(more[1:] >= more[:-1]):
            raise ValueError("x must be sorted, in the direction of the breakpoints there")
        if more[0] >= old[-1]:
            after = True
        elif more[-1] <= old[0]:
            after = False
        else:
            raise ValueError("x must be wholly on one side of the breakpoints there")
        k, m, n = max(len(c), len(self.c)), self.c.shape[1], len(x)
        both = np.zeros((k, m + n) + self.c.shape[2:], dtype=self._get_dtype(c.dtype))
        # (the constant terms are last: a lower order has zeros above)
        both[k - len(self.c):, slice(0, m) if after else slice(n, None)] = self.c
        both[k - len(c):, slice(m, None) if after else slice(0, n)] = c
        x = np.concatenate((self.x, x) if after else (x, self.x))
        self.c, self.x = both, x  # (last, so that an error or a Stop before leaves self whole)

    def __call__(self, x, nu=0, extrapolate=None):
        if extrapolate is None:
            extrapolate = self.extrapolate
        nu = _derivative_order(nu)
        if nu < 0:
            # (SciPy's refusal, before any work: a huge negative order looped once per order (SEC review of dca2fae3))
            raise ValueError("Order of derivative cannot be negative")
        x = np.asarray(x)
        x_shape, x_ndim = x.shape, x.ndim
        x = np.ascontiguousarray(x.ravel(), dtype=np.float64)
        if extrapolate == 'periodic':
            x = self.x[0] + (x - self.x[0]) % (self.x[-1] - self.x[0])
            extrapolate = False
        out = _ppoly_evaluate(self._c3(), self.x, x, nu, bool(extrapolate))
        out = out.reshape(x_shape + self.c.shape[2:])
        if self.axis != 0:
            l = list(range(out.ndim))
            l = l[x_ndim:x_ndim + self.axis] + l[:x_ndim] + l[x_ndim + self.axis:]
            out = out.transpose(l)
        return out

    def derivative(self, nu=1):
        """The piecewise polynomial of the derivative of order nu."""
        if nu < 0:
            return self.antiderivative(-nu)
        if nu >= self.c.shape[0]:
            # (the order or more: the zero polynomial times SciPy's factor nu!, at once, where _poch would loop nu
            # times (SEC review of dca2fae3); nu! is inf from 171 on, and 0 * inf NaN with its warning, as SciPy's)
            c2 = np.zeros((1,) + self.c.shape[1:], dtype=self.c.dtype)
            if nu > 170:
                c2 = c2 * np.float64(np.inf)
            return self.construct_fast(c2, self.x, self.extrapolate, self.axis)
        if nu == 0:
            c2 = self.c.copy()
        else:
            c2 = self.c[:-nu, :].copy()
        factor = _poch(np.arange(c2.shape[0], 0, -1), nu)
        c2 *= factor.reshape((c2.shape[0],) + (1,) * (c2.ndim - 1))
        return self.construct_fast(c2, self.x, self.extrapolate, self.axis)

    def antiderivative(self, nu=1):
        """The piecewise polynomial of the antiderivative of order nu,
        continuous across the breakpoints."""
        if nu <= 0:
            return self.derivative(-nu)
        c = np.zeros((self.c.shape[0] + nu, self.c.shape[1]) + self.c.shape[2:],
                     dtype=self.c.dtype)
        factor = _poch(np.arange(self.c.shape[0], 0, -1), nu)
        c[:-nu] = self.c
        c[:-nu] /= factor.reshape((self.c.shape[0],) + (1,) * (self.c.ndim - 1))
        c3 = self._c3(c)
        _c_arrays(c3, self.x)
        _fix_continuity(c3, self.x, nu - 1)
        c = c3.reshape(c.shape)
        if self.extrapolate == 'periodic':
            extrapolate = False
        else:
            extrapolate = self.extrapolate
        return self.construct_fast(c, self.x, extrapolate, self.axis)

    def integrate(self, a, b, extrapolate=None):
        """The definite integral from a to b."""
        if extrapolate is None:
            extrapolate = self.extrapolate
        _c_arrays(self.c, self.x)
        sign = 1
        if b < a:
            a, b = b, a
            sign = -1
        c3 = self._c3()
        if extrapolate == 'periodic':
            xs, xe = self.x[0], self.x[-1]
            period = xe - xs
            interval = b - a
            n_periods, left = divmod(interval, period)
            if n_periods > 0:
                range_int = _ppoly_integrate(c3, self.x, xs, xe, False) * n_periods
            else:
                range_int = np.zeros(c3.shape[2], dtype=self.c.dtype)
            a = xs + (a - xs) % period
            b = a + left
            if b <= xe:
                range_int = range_int + _ppoly_integrate(c3, self.x, a, b, False)
            else:
                range_int = range_int + _ppoly_integrate(c3, self.x, a, xe, False)
                range_int = range_int + _ppoly_integrate(c3, self.x, xs, xs + left + a - xe, False)
        else:
            range_int = _ppoly_integrate(c3, self.x, a, b, bool(extrapolate))
        range_int = range_int * sign
        return range_int.reshape(self.c.shape[2:])

    def solve(self, y=0., discontinuity=True, extrapolate=None):
        if np.iscomplexobj(self.c):
            raise ValueError("Root finding is only for real-valued polynomials")
        if extrapolate is None:
            extrapolate = self.extrapolate
        c = self._c3()
        _c_double(c)
        if not len(c):
            raise ValueError("polynomial must be at least of order 0")
        if np.any(c[:-3]):
            from _packs import interpolate_scipy_splines as kernels
            return kernels.solve(self, c, float(y), discontinuity, extrapolate)
        y = float(y)
        if self.c.ndim == 2:
            return _real_roots(c[:, :, 0], self.x, y, discontinuity, extrapolate)
        roots = np.empty(c.shape[2], dtype=object)
        last = np.nan
        for j in range(c.shape[2]):
            r = _real_roots(c[:, :, j], self.x, y, discontinuity, extrapolate, last)
            roots[j] = r
            if len(r):
                last = r[-1]
        return roots.reshape(self.c.shape[2:])

    def roots(self, discontinuity=True, extrapolate=None):
        return self.solve(0., discontinuity, extrapolate)

    @classmethod
    def from_spline(cls, tck, extrapolate=None):
        if isinstance(tck, BSpline):
            if extrapolate is None:
                extrapolate = tck.extrapolate
            tck = tck.tck
        t, c, k = tck
        t, c = np.asarray(t), np.asarray(c)
        if c.ndim != 1 or np.iscomplexobj(c):
            raise _unsupported("PPoly.from_spline with multidimensional or complex coefficients")
        values = np.empty((k+1, len(t)-1), dtype=c.dtype)
        for m in range(k, -1, -1):
            values[k-m] = splev(t[:-1], (t, c, k), der=m) / _math.factorial(m)
        return cls.construct_fast(values, t, extrapolate)

    @classmethod
    def from_bernstein_basis(cls, bp, extrapolate=None):
        """The BPoly bp in the power basis."""
        if not isinstance(bp, BPoly):
            raise TypeError(f".from_bernstein_basis only accepts BPoly instances. Got {type(bp)} instead.")
        dx = np.diff(bp.x)[(slice(None),) + (None,) * (bp.c.ndim - 2)]
        k = bp.c.shape[0] - 1
        c = np.zeros_like(bp.c)
        for a in range(k + 1):
            # (floats: from degree 67 on, the binomials can be too large for int64)
            factor = float((-1)**a * _math.comb(k, a)) * bp.c[a]
            for s in range(a, k + 1):
                c[k - s] += factor * float(_math.comb(k - a, s - a) * (-1)**s) / dx**s
        if extrapolate is None:
            extrapolate = bp.extrapolate
        return cls.construct_fast(c, bp.x, extrapolate, bp.axis)


def _local_roots(c, y):
    # _ppoly.pyx croots_poly1. Preserve the order of the two quadratic
    # roots, even for negative leading coefficient.
    d = c[0] - y
    if len(c) == 1:
        return None if d == 0 else []
    if len(c) == 2:
        return [-d / c[1]]
    if len(c) == 3:
        a, b = c[2], c[1]
        disc = b*b - 4*a*d
        if disc < 0:
            return []
        r = _math.sqrt(disc)
        if r == 0:
            return [-b / (2*a)]
        if b < 0:
            return [(2*d) / (-b+r), (-b+r) / (2*a)]
        return [(-b-r) / (2*a), (2*d) / (-b-r)]
    raise _unsupported("PPoly.solve for degree >= 3")  # (PPoly.solve has seen to it that none comes here)


def _power(c, s, dx=0):
    value, power = 0., 1.
    for j in range(dx, len(c)):
        value += c[j] * power * (j if dx else 1.)
        power *= s
    return value


def _real_roots(coeffs, x, y, discontinuity, extrapolate, last=np.nan):
    # _ppoly.pyx real_roots: check jumps before each piece, refine each
    # real root once, then test membership in the closed interval.
    roots = []
    x = x.tolist()
    asc = x[-1] >= x[0]
    previous = None
    for i, c in enumerate(coeffs[::-1].T.tolist()):
        if i and discontinuity:
            va = _power(previous, x[i] - x[i-1]) - y
            vb = c[0] - y
            if (va < 0 < vb or vb < 0 < va) and last != x[i]:
                last = x[i]
                roots.append(last)
        while len(c) > 1 and c[-1] == 0:
            c.pop()
        previous = c
        candidates = _local_roots(c, y)
        if candidates is None:
            if x[i] != x[i+1]:
                roots.extend([x[i], np.nan])
                last = np.nan
            elif x[i] != last:
                last = x[i]
                roots.append(last)
            continue
        for z in candidates:
            df = _power(c, z, 1)
            if df:
                step = (_power(c, z) - y) / df
                if abs(step) < abs(z):
                    z -= step
            z += x[i]
            if not (i == 0 and extrapolate):
                if not (z >= x[i] if asc else z <= x[i]):
                    continue
            if not (i == len(x)-2 and extrapolate):
                if not (z <= x[i+1] if asc else z >= x[i+1]):
                    continue
            if z != last:
                roots.append(z)
                last = z
    return np.array(roots, dtype=float)


def _pow(a, n):
    # C's pow for an integer n >= 0: an infinity where Python raises
    try:
        return _math.pow(a, n)
    except OverflowError:
        return -_math.inf if a < 0 and n % 2 else _math.inf


def _c_powers(v, n, is_complex):
    # Cython's power, a column: libm's pow, one point at a time. (NumPy's
    # loop over an array rounds about one power in 10**5 differently.) For
    # complex coefficients the point is complex too, and Cython multiplies
    # up to the fourth power.
    if not is_complex:
        return np.array([_pow(a, n) for a in v]).reshape(-1, 1)
    out = []
    for a in v:
        if n <= 4:
            a = (1., a, a*a, a*a*a, (a*a)*(a*a))[n]
        elif a >= 0:
            a = _pow(a, n)
        elif a < 0:
            angle = _math.pi * n
            try:
                r = _math.exp(_math.log(-a) * n)
            except OverflowError:
                r = _math.inf
            a = complex(r * _math.cos(angle), r * _math.sin(angle))
        out.append(a)
    return np.array(out).reshape(-1, 1)


class BPoly:
    """Piecewise polynomial in the Bernstein basis."""
    __init__ = PPoly.__init__
    _get_dtype = PPoly._get_dtype
    _c3 = PPoly._c3

    def extend(self, c, x):
        """Add pieces at one end, in place, as PPoly.extend does; the lower degree is raised to the higher."""
        c = np.asarray(c)
        if c.ndim >= 2 and len(c):
            # (at one degree first; self.c only once the rest is found right)
            k = max(len(c), len(self.c))
            old, c = self.c, self._raise_degree(c * 1., k - len(c))
            self.c = self._raise_degree(old, k - len(old))
            try:
                PPoly.extend(self, c, x)
            except BaseException:
                self.c = old
                raise
        else:
            PPoly.extend(self, c, x)

    @classmethod
    def construct_fast(cls, c, x, extrapolate=None, axis=0):
        self = object.__new__(cls)
        self.c, self.x, self.axis = np.asarray(c), np.asarray(x), axis
        self.extrapolate = True if extrapolate is None else extrapolate
        return self

    def __call__(self, x, nu=0, extrapolate=None):
        nu = _derivative_order(nu)
        if nu < 0:
            raise NotImplementedError("Cannot do antiderivatives in the B-basis yet.")
        if extrapolate is None:
            extrapolate = self.extrapolate
        _c_arrays(self.c, self.x)
        x = np.asarray(x, dtype=float)
        xv = x.ravel()
        if extrapolate == 'periodic':
            xv = self.x[0] + (xv - self.x[0]) % (self.x[-1] - self.x[0])
            extrapolate = False
        i, valid = _find_intervals(self.x, xv, extrapolate)
        ds = (self.x[i+1] - self.x[i])[:, None]
        with np.errstate(all='ignore'):  # (compiled code, which warns of nothing)
            return self._bernstein(x, np.where(valid, xv, self.x[i])[:, None], i, valid, ds, nu)

    def _bernstein(self, x, xv, i, valid, ds, nu):
        s = (xv - self.x[i, None]) / ds
        c = self._c3()
        if nu:
            k = len(c)-1
            if nu > k+1:
                raise ValueError("negative dimensions are not allowed")
            poch = 1.
            for j in range(nu):
                poch *= k-j
            deriv = np.zeros((len(c)-nu,) + c.shape[1:], dtype=c.dtype)
            for a in range(len(deriv)):
                term, comb = 0., 1.
                for j in range(nu+1):
                    term = term + c[j+a] * (-1)**(j+nu) * comb
                    comb *= (nu-j) / (j+1.)
                deriv[a] = term * poch
            c = deriv
        # evaluate_bpoly1 uses explicit products for degrees 1 to 3.
        k, u = len(c)-1, 1.-s
        if k == 0:
            out = c[0][i]
        elif k == 1:
            out = c[0][i]*u + c[1][i]*s
        elif k == 2:
            out = c[0][i]*u*u + c[1][i]*2.*u*s + c[2][i]*s*s
        elif k == 3:
            out = c[0][i]*u*u*u + c[1][i]*3.*u*u*s + c[2][i]*3.*u*s*s + c[3][i]*s*s*s
        else:
            out = np.zeros((len(xv), c.shape[2]), dtype=c.dtype)
            comb = 1.
            su, uu = s[:, 0].tolist(), u[:, 0].tolist()
            is_complex = np.iscomplexobj(c)
            for j in range(k+1):
                out = out + comb * _c_powers(su, j, is_complex) * _c_powers(uu, k-j, is_complex) * c[j][i]
                comb *= (k-j) / (j+1.)
        if nu:
            scale = _c_powers(ds[:, 0].tolist(), nu, np.iscomplexobj(c))
            if np.iscomplexobj(c):
                # (Cython divides the parts, where NumPy multiplies by 1/scale)
                out.real, out.imag = out.real / scale, out.imag / scale
            else:
                out = out / scale
        if not valid.all():
            out[~valid] = np.nan
        out = out.reshape(x.shape + self.c.shape[2:])
        if self.axis:
            dims = list(range(out.ndim))
            out = out.transpose(dims[x.ndim:x.ndim+self.axis] + dims[:x.ndim] +
                                dims[x.ndim+self.axis:])
        return out

    def derivative(self, nu=1):
        if nu < 0:
            return self.antiderivative(-nu)

        if nu > 1:
            bp = self
            for k in range(min(nu, len(self.c))):
                bp = bp.derivative()
            return bp

        # reduce order
        if nu == 0:
            c2 = self.c.copy()
        else:
            # For a polynomial
            #    B(x) = \sum_{a=0}^{k} c_a b_{a, k}(x),
            # we use the fact that
            #   b'_{a, k} = k ( b_{a-1, k-1} - b_{a, k-1} ),
            # which leads to
            #   B'(x) = \sum_{a=0}^{k-1} (c_{a+1} - c_a) b_{a, k-1}
            #
            # finally, for an interval [y, y + dy] with dy != 1,
            # we need to correct for an extra power of dy

            rest = (None,)*(self.c.ndim-2)

            k = self.c.shape[0] - 1
            dx = np.diff(self.x)[(None, slice(None))+rest]
            c2 = k * np.diff(self.c, axis=0) / dx

        if c2.shape[0] == 0:
            # derivative of order 0 is zero
            c2 = np.zeros((1,) + c2.shape[1:], dtype=c2.dtype)

        # construct a compatible polynomial
        return self.construct_fast(c2, self.x, self.extrapolate, self.axis)

    def antiderivative(self, nu=1):
        if nu <= 0:
            return self.derivative(-nu)

        if nu > 1:
            bp = self
            for k in range(nu):
                bp = bp.antiderivative()
            return bp

        # Construct the indefinite integrals on individual intervals
        c, x = self.c, self.x
        k = c.shape[0]
        c2 = np.zeros((k+1,) + c.shape[1:], dtype=c.dtype)

        c2[1:, ...] = np.cumsum(c, axis=0) / k
        delta = x[1:] - x[:-1]
        c2 *= delta[(None, slice(None)) + (None,)*(c.ndim-2)]

        # Now fix continuity: on the very first interval, take the integration
        # constant to be zero; on an interval [x_j, x_{j+1}) with j>0,
        # the integration constant is then equal to the jump of the `bp` at x_j.
        # The latter is given by the coefficient of B_{n+1, n+1}
        # *on the previous interval* (other B. polynomials are zero at the
        # breakpoint). Finally, use the fact that BPs form a partition of unity.
        c2[:, 1:] += np.cumsum(c2[k, :], axis=0)[:-1]

        if self.extrapolate == 'periodic':
            extrapolate = False
        else:
            extrapolate = self.extrapolate

        return self.construct_fast(c2, self.x, extrapolate, axis=self.axis)

    def integrate(self, a, b, extrapolate=None):
        ib = self.antiderivative()
        if extrapolate is None:
            extrapolate = self.extrapolate

        # ib.extrapolate shouldn't be 'periodic', it is converted to
        # False for 'periodic. in antiderivative() call.
        if extrapolate != 'periodic':
            ib.extrapolate = extrapolate

        if extrapolate == 'periodic':
            # Split the integral into the part over period (can be several
            # of them) and the remaining part.

            # For simplicity and clarity convert to a <= b case.
            if a <= b:
                sign = 1
            else:
                a, b = b, a
                sign = -1

            xs, xe = self.x[0], self.x[-1]
            period = xe - xs
            interval = b - a
            n_periods, left = divmod(interval, period)
            res = n_periods * (ib(xe) - ib(xs))

            # Map a and b to [xs, xe].
            a = xs + (a - xs) % period
            b = a + left

            # If b <= xe then we need to integrate over [a, b], otherwise
            # over [a, xe] and from xs to what is remained.
            if b <= xe:
                res += ib(b) - ib(a)
            else:
                res += ib(xe) - ib(a) + ib(xs + left + a - xe) - ib(xs)

            return np.asarray(sign * res)
        else:
            return np.asarray(ib(b) - ib(a))

    @classmethod
    def from_power_basis(cls, pp, extrapolate=None):
        if not isinstance(pp, PPoly):
            raise TypeError(f".from_power_basis only accepts PPoly instances. Got {type(pp)} instead.")
        dx = np.diff(pp.x)
        k = pp.c.shape[0] - 1   # polynomial order

        rest = (None,)*(pp.c.ndim-2)

        c = np.zeros_like(pp.c)
        for a in range(k+1):
            factor = pp.c[a] / _math.comb(k, k-a) * dx[(slice(None),) + rest]**(k-a)
            for j in range(k-a, k+1):
                c[j] += factor * _math.comb(j, k-a)

        if extrapolate is None:
            extrapolate = pp.extrapolate

        return cls.construct_fast(c, pp.x, extrapolate, pp.axis)

    @classmethod
    def from_derivatives(cls, xi, yi, orders=None, extrapolate=None):
        xi = np.asarray(xi)
        if len(xi) != len(yi):
            raise ValueError("xi and yi need to have the same length")
        if np.any(xi[1:] - xi[:1] <= 0):
            raise ValueError("x coordinates are not in increasing order")

        # number of intervals
        m = len(xi) - 1

        # global poly order is k-1, local orders are <=k and can vary
        try:
            k = max(len(yi[i]) + len(yi[i+1]) for i in range(m))
        except TypeError as e:
            raise ValueError(
                "Using a 1-D array for y? Please .reshape(-1, 1)."
            ) from e

        if orders is None:
            orders = [None] * m
        else:
            if isinstance(orders, (int, np.integer)):
                orders = [orders] * m
            k = max(k, max(orders))

            if any(o <= 0 for o in orders):
                raise ValueError("Orders must be positive.")

        c = []
        for i in range(m):
            y1, y2 = yi[i], yi[i+1]
            if orders[i] is None:
                n1, n2 = len(y1), len(y2)
            else:
                n = orders[i]+1
                n1 = min(n//2, len(y1))
                n2 = min(n - n1, len(y2))
                n1 = min(n - n2, len(y2))
                if n1 + n2 != n:
                    mesg = (
                        f"Point {xi[i]} has {len(y1)} derivatives, point {xi[i+1]} has "
                        f"{len(y2)} derivatives, but order {orders[i]} requested"
                    )
                    raise ValueError(mesg)

                if not (n1 <= len(y1) and n2 <= len(y2)):
                    raise ValueError("`order` input incompatible with"
                                     " length y1 or y2.")

            b = BPoly._construct_from_derivatives(xi[i], xi[i+1],
                                                  y1[:n1], y2[:n2])
            if len(b) < k:
                b = BPoly._raise_degree(b, k - len(b))
            c.append(b)

        return cls(np.stack(c, axis=1), xi, extrapolate)

    @staticmethod
    def _construct_from_derivatives(xa, xb, ya, yb):
        ya, yb = np.asarray(ya), np.asarray(yb)
        if ya.shape[1:] != yb.shape[1:]:
            raise ValueError(
                f"Shapes of ya {ya.shape} and yb {yb.shape} are incompatible"
            )

        dta, dtb = ya.dtype, yb.dtype
        if (np.issubdtype(dta, np.complexfloating) or
               np.issubdtype(dtb, np.complexfloating)):
            dt = np.complex128
        else:
            dt = np.float64

        na, nb = len(ya), len(yb)
        n = na + nb

        c = np.empty((na+nb,) + ya.shape[1:], dtype=dt)

        # compute coefficients of a polynomial degree na+nb-1
        # walk left-to-right
        for q in range(0, na):
            c[q] = ya[q] / float(_math.perm(n - 1, q)) * (xb - xa)**q
            for j in range(0, q):
                c[q] -= (-1)**(j+q) * _math.comb(q, j) * c[j]

        # now walk right-to-left
        for q in range(0, nb):
            c[-q-1] = yb[q] / float(_math.perm(n - 1, q)) * (-1)**q * (xb - xa)**q
            for j in range(0, q):
                c[-q-1] -= (-1)**(j+1) * _math.comb(q, j+1) * c[-q+j]

        return c

    @staticmethod
    def _raise_degree(c, d):
        if d == 0:
            return c

        k = c.shape[0] - 1
        out = np.zeros((c.shape[0] + d,) + c.shape[1:], dtype=c.dtype)

        for a in range(c.shape[0]):
            f = c[a] * _math.comb(k, a)
            for j in range(d+1):
                out[a+j] += f * _math.comb(d, j) / _math.comb(k+d, a+j)
        return out


# ------------------------------------------------------------ _cubic.py

def _prepare_input(x, y, axis, dydx=None):
    x, y = np.asarray(x), np.asarray(y)
    if np.issubdtype(x.dtype, np.complexfloating):
        raise ValueError("`x` must contain real values.")
    x = x.astype(np.float64)
    if np.issubdtype(y.dtype, np.complexfloating):
        dtype = np.complex128
    else:
        dtype = np.float64
    if dydx is not None:
        dydx = np.asarray(dydx)
        if y.shape != dydx.shape:
            raise ValueError("The shapes of `y` and `dydx` must be identical.")
        if np.issubdtype(dydx.dtype, np.complexfloating):
            dtype = np.complex128
        dydx = dydx.astype(dtype)
    y = y.astype(dtype)
    axis = axis % y.ndim
    if x.ndim != 1:
        raise ValueError("`x` must be 1-dimensional.")
    if x.shape[0] < 2:
        raise ValueError("`x` must contain at least 2 elements.")
    if x.shape[0] != y.shape[axis]:
        raise ValueError(f"The length of `y` along `axis`={axis} doesn't "
                         "match the length of `x`")
    if not np.all(np.isfinite(x)):
        raise ValueError("`x` must contain only finite values.")
    if not np.all(np.isfinite(y)):
        raise ValueError("`y` must contain only finite values.")
    if dydx is not None and not np.all(np.isfinite(dydx)):
        raise ValueError("`dydx` must contain only finite values.")
    dx = np.diff(x)
    if np.any(dx <= 0):
        raise ValueError("`x` must be strictly increasing sequence.")
    y = np.moveaxis(y, axis, 0)
    if dydx is not None:
        dydx = np.moveaxis(dydx, axis, 0)
    return x, dx, y, axis, dydx


class CubicHermiteSpline(PPoly):
    """Piecewise cubic interpolator to fit values and first derivatives (C1 smooth)."""

    def __init__(self, x, y, dydx, axis=0, extrapolate=None):
        if extrapolate is None:
            extrapolate = True
        x, dx, y, axis, dydx = _prepare_input(x, y, axis, dydx)
        dxr = dx.reshape((dx.shape[0],) + (1,) * (y.ndim - 1))
        slope = np.diff(y, axis=0) / dxr
        t = (dydx[:-1, ...] + dydx[1:, ...] - 2 * slope) / dxr
        c = np.stack((
            t / dxr,
            (slope - dydx[:-1, ...]) / dxr - t,
            dydx[:-1, ...],
            y[:-1, ...]
        ))
        super().__init__(c, x, extrapolate=extrapolate)
        self.axis = axis


# Adapted from SciPy 1.18.1, _cubic.py, which says: "Original implementation in MATLAB by N. Shamsundar (BSD licensed), see
# https://www.mathworks.com/matlabcentral/fileexchange/1814-akima-interpolation"
class Akima1DInterpolator(CubicHermiteSpline):
    """Local cubic Hermite interpolation with Akima or modified Akima slopes."""

    def __init__(self, x, y, axis=0, *, method="akima", extrapolate=None):
        if method not in ("akima", "makima"):
            raise NotImplementedError(f"`method`={method} is unsupported.")
        x, dx, y, axis, _ = _prepare_input(x, y, axis)
        if np.iscomplexobj(y):
            raise ValueError("`Akima1DInterpolator` only works with real values for `y`. "
                             "If you are trying to use the real components of the passed array, "
                             "use `np.real` on the array before passing to `Akima1DInterpolator`.")
        if extrapolate is None:
            extrapolate = False
        dx = dx.reshape((-1,) + (1,) * (y.ndim-1))
        if len(x) == 2:
            t = np.zeros_like(y)
            t[...] = np.diff(y, axis=0) / dx
        else:
            m = np.empty((len(x)+3,) + y.shape[1:])
            m[2:-2] = np.diff(y, axis=0) / dx
            m[1] = 2. * m[2] - m[3]
            m[0] = 2. * m[1] - m[2]
            m[-2] = 2. * m[-3] - m[-4]
            m[-1] = 2. * m[-2] - m[-3]
            t = .5 * (m[3:] + m[:-3])
            dm = np.abs(np.diff(m, axis=0))
            if method == "makima":
                dm = dm + .5 * np.abs(m[1:] + m[:-1])
            f1, f2 = dm[2:], dm[:-2]
            f12 = f1 + f2
            if f12.size:
                mask = f12 > 1.e-9 * np.max(f12)
                a, b = m[1:-2][mask], m[2:-1][mask]
                t[mask] = a + (f2[mask] / f12[mask]) * (b - a)
        super().__init__(x, y, t, axis=0, extrapolate=extrapolate)
        self.axis = axis

    def extend(self, c, x, right=True):
        raise NotImplementedError("Extending a 1-D Akima interpolator is not yet implemented")

    @classmethod
    def from_spline(cls, tck, extrapolate=None):
        raise NotImplementedError("This method does not make sense for an Akima interpolator.")

    @classmethod
    def from_bernstein_basis(cls, bp, extrapolate=None):
        raise NotImplementedError("This method does not make sense for an Akima interpolator.")


class PchipInterpolator(CubicHermiteSpline):
    """PCHIP 1-D monotonic cubic interpolation."""

    def __init__(self, x, y, axis=0, extrapolate=None):
        x, _, y, axis, _ = _prepare_input(x, y, axis)
        if np.issubdtype(y.dtype, np.complexfloating):
            msg = ("`PchipInterpolator` only works with real values for `y`. "
                   "If you are trying to use the real components of the passed array, "
                   "use `np.real` on the array before passing to `PchipInterpolator`.")
            raise ValueError(msg)
        xv = x.reshape((x.shape[0],) + (1,) * (y.ndim - 1))
        dk = self._find_derivatives(xv, y)
        super().__init__(x, y, dk, axis=0, extrapolate=extrapolate)
        self.axis = axis

    @staticmethod
    def _edge_case(h0, h1, m0, m1):
        d = ((2 * h0 + h1) * m0 - h0 * m1) / (h0 + h1)
        mask = np.sign(d) != np.sign(m0)
        mask2 = (np.sign(m0) != np.sign(m1)) & (np.abs(d) > 3. * np.abs(m0))
        mmm = (~mask) & mask2
        d[mask] = 0.
        d[mmm] = 3. * m0[mmm]
        return d

    @staticmethod
    def _find_derivatives(x, y):
        y_shape = y.shape
        if y.ndim == 1:
            x = x[:, None]
            y = y[:, None]
        hk = x[1:] - x[:-1]
        mk = (y[1:] - y[:-1]) / hk
        if y.shape[0] == 2:
            dk = np.zeros_like(y)
            dk[0] = mk
            dk[1] = mk
            return dk.reshape(y_shape)
        smk = np.sign(mk)
        condition = (smk[1:] != smk[:-1]) | (mk[1:] == 0) | (mk[:-1] == 0)
        w1 = 2 * hk[1:] + hk[:-1]
        w2 = hk[1:] + 2 * hk[:-1]
        with np.errstate(divide='ignore', invalid='ignore'):
            whmean = (w1 / mk[:-1] + w2 / mk[1:]) / (w1 + w2)
        inner = np.zeros_like(whmean)
        keep = ~condition
        inner[keep] = 1.0 / whmean[keep]
        dk = np.zeros_like(y)
        dk[1:-1] = inner
        dk[0] = PchipInterpolator._edge_case(hk[0], hk[1], mk[0], mk[1])
        dk[-1] = PchipInterpolator._edge_case(hk[-1], hk[-2], mk[-1], mk[-2])
        return dk.reshape(y_shape)


def pchip_interpolate(xi, yi, x, der=0, axis=0):
    """Convenience function for pchip interpolation."""
    P = PchipInterpolator(xi, yi, axis=axis)
    if der == 0:
        return P(x)
    elif np.isscalar(der) or (hasattr(der, 'shape') and der.shape == ()):
        return P.derivative(der)(x)
    else:
        return [P.derivative(nu)(x) for nu in der]


def _solve_banded_11(ab, b):
    """solve_banded((1, 1), ab, b) for b of shape (n, r): SciPy hands a
    tridiagonal system to LAPACK's dgtsv, Gaussian elimination with partial
    pivoting, here in its order of operations."""
    if np.iscomplexobj(b):
        # (a real system, so its complex solve is the real and imaginary parts solved apart, as zgtsv's arithmetic
        # with real pivots and factors gives them; the float64 copy below would drop the imaginary part:
        # NUMERIC review of dca2fae3)
        b = np.asarray(b)
        return _solve_banded_11(ab, b.real) + 1j * _solve_banded_11(ab, b.imag)
    n = ab.shape[1]
    du = ab[0, 1:].astype(np.float64)
    d = ab[1, :].astype(np.float64)
    dl = ab[2, :-1].astype(np.float64)
    B = np.array(b, dtype=np.float64)
    nr = B.shape[1]
    for i in range(n - 1):
        last = i == n - 2
        if abs(d[i]) >= abs(dl[i]):
            if d[i] == 0:
                raise np.linalg.LinAlgError("singular matrix")
            fact = dl[i] / d[i]
            d[i + 1] = d[i + 1] - fact * du[i]
            for j in range(nr):
                B[i + 1, j] = B[i + 1, j] - fact * B[i, j]
            if not last:
                dl[i] = 0.0
        else:
            fact = d[i] / dl[i]
            d[i] = dl[i]
            temp = d[i + 1]
            d[i + 1] = du[i] - fact * temp
            if not last:
                dl[i] = du[i + 1]
                du[i + 1] = -fact * dl[i]
            du[i] = temp
            for j in range(nr):
                temp = B[i, j]
                B[i, j] = B[i + 1, j]
                B[i + 1, j] = temp - fact * B[i + 1, j]
    if d[n - 1] == 0:
        raise np.linalg.LinAlgError("singular matrix")
    for j in range(nr):
        B[n - 1, j] = B[n - 1, j] / d[n - 1]
        if n > 1:
            B[n - 2, j] = (B[n - 2, j] - du[n - 2] * B[n - 1, j]) / d[n - 2]
        for i in range(n - 3, -1, -1):
            B[i, j] = (B[i, j] - du[i] * B[i + 1, j] - dl[i] * B[i + 2, j]) / d[i]
    return B


class CubicSpline(CubicHermiteSpline):
    """Cubic spline data interpolator: bc_type 'not-a-knot' (the default),
    'periodic', 'clamped', 'natural' or a pair of (order, value)."""

    def __init__(self, x, y, axis=0, bc_type='not-a-knot', extrapolate=None):
        x, dx, y, axis, _ = _prepare_input(x, y, axis)
        n = len(x)
        bc, y = self._validate_bc(bc_type, y, y.shape[1:], axis)
        if extrapolate is None:
            if bc[0] == 'periodic':
                extrapolate = 'periodic'
            else:
                extrapolate = True
        if all(isinstance(b, str) and b == 'not-a-knot' for b in bc) and n > 3 and y.size:
            # (a kernel for many points, and for few where the elimination below loses digits, as SciPy's does: 4 points
            # with a long first or last step, wrong by about its ratio to the next one squared, in units of rounding, and
            # a short first or last step, whose cubic then goes wrong outside by the cube of the ratio)
            first, last = dx[0] / dx[1], dx[-1] / dx[-2]
            uneven = min(first, last) < 1 / 30 or (n == 4 and max(first, last) > 10)
            c = _pack("coefficients", x, y.reshape(n, -1), "spline") if uneven or n >= _SPLINE_KERNEL_FROM else None
            if c is not None:
                PPoly.__init__(self, c.reshape((4, n - 1) + y.shape[1:]), x, extrapolate=extrapolate)
                self.axis = axis
                return
        if y.size == 0:
            s = np.zeros_like(y)
        else:
            dxr = dx.reshape([dx.shape[0]] + [1] * (y.ndim - 1))
            slope = np.diff(y, axis=0) / dxr
            if n == 2:
                if bc[0] in ['not-a-knot', 'periodic']:
                    bc[0] = (1, slope[0])
                if bc[1] in ['not-a-knot', 'periodic']:
                    bc[1] = (1, slope[0])
            if n == 3 and bc[0] == 'not-a-knot' and bc[1] == 'not-a-knot':
                A = np.zeros((3, 3))
                b = np.empty((3,) + y.shape[1:], dtype=y.dtype)
                A[0, 0] = 1
                A[0, 1] = 1
                A[1, 0] = dx[1]
                A[1, 1] = 2 * (dx[0] + dx[1])
                A[1, 2] = dx[0]
                A[2, 1] = 1
                A[2, 2] = 1
                b[0] = 2 * slope[0]
                b[1] = 3 * (dxr[0] * slope[1] + dxr[1] * slope[0])
                b[2] = 2 * slope[1]
                m = b.shape[0]
                bb = b.reshape((m, -1))
                if np.iscomplexobj(bb):
                    s = (np.linalg.solve(A, bb.real) + 1j * np.linalg.solve(A, bb.imag)).reshape(b.shape)
                else:
                    s = np.linalg.solve(A, bb).reshape(b.shape)
            elif n == 3 and bc[0] == 'periodic':
                t = (slope / dxr).sum(0) / (1. / dxr).sum(0)
                s = np.broadcast_to(t, (n,) + y.shape[1:])
            else:
                A = np.zeros((3, n))
                b = np.empty((n,) + y.shape[1:], dtype=y.dtype)
                A[1, 1:-1] = 2 * (dx[:-1] + dx[1:])
                A[0, 2:] = dx[:-1]
                A[-1, :-2] = dx[1:]
                b[1:-1] = 3 * (dxr[1:] * slope[:-1] + dxr[:-1] * slope[1:])
                bc_start, bc_end = bc
                if bc_start == 'periodic':
                    A = A[:, 0:-1].copy()
                    A[1, 0] = 2 * (dx[-1] + dx[0])
                    A[0, 1] = dx[-1]
                    b = b[:-1].copy()
                    a_m1_0 = dx[-2]
                    a_m1_m2 = dx[-1]
                    a_m1_m1 = 2 * (dx[-1] + dx[-2])
                    a_m2_m1 = dx[-3]
                    a_0_m1 = dx[0]
                    b[0] = 3 * (dxr[0] * slope[-1] + dxr[-1] * slope[0])
                    b[-1] = 3 * (dxr[-1] * slope[-2] + dxr[-2] * slope[-1])
                    Ac = A[:, :-1].copy()
                    b1 = b[:-1].copy()
                    b2 = np.zeros_like(b1)
                    b2[0] = -a_0_m1
                    b2[-1] = -a_m2_m1
                    m = b1.shape[0]
                    s1 = _solve_banded_11(Ac, b1.reshape((m, -1))).reshape(b1.shape)
                    m = b2.shape[0]
                    s2 = _solve_banded_11(Ac, b2.reshape((m, -1))).reshape(b2.shape)
                    s_m1 = ((b[-1] - a_m1_0 * s1[0] - a_m1_m2 * s1[-1]) /
                            (a_m1_m1 + a_m1_0 * s2[0] + a_m1_m2 * s2[-1]))
                    s = np.empty((n,) + y.shape[1:], dtype=y.dtype)
                    s[:-2] = s1 + s_m1 * s2
                    s[-2] = s_m1
                    s[-1] = s[0]
                else:
                    if bc_start == 'not-a-knot':
                        A[1, 0] = dx[1]
                        A[0, 1] = x[2] - x[0]
                        d = x[2] - x[0]
                        b[0] = ((dxr[0] + 2 * d) * dxr[1] * slope[0] +
                                dxr[0] ** 2 * slope[1]) / d
                    elif bc_start[0] == 1:
                        A[1, 0] = 1
                        A[0, 1] = 0
                        b[0] = bc_start[1]
                    elif bc_start[0] == 2:
                        A[1, 0] = 2 * dx[0]
                        A[0, 1] = dx[0]
                        b[0] = -0.5 * bc_start[1] * dx[0] ** 2 + 3 * (y[1] - y[0])
                    if bc_end == 'not-a-knot':
                        A[1, -1] = dx[-2]
                        A[-1, -2] = x[-1] - x[-3]
                        d = x[-1] - x[-3]
                        b[-1] = ((dxr[-1] ** 2 * slope[-2] +
                                  (2 * d + dxr[-1]) * dxr[-2] * slope[-1]) / d)
                    elif bc_end[0] == 1:
                        A[1, -1] = 1
                        A[-1, -2] = 0
                        b[-1] = bc_end[1]
                    elif bc_end[0] == 2:
                        A[1, -1] = 2 * dx[-1]
                        A[-1, -2] = dx[-1]
                        b[-1] = 0.5 * bc_end[1] * dx[-1] ** 2 + 3 * (y[-1] - y[-2])
                    m = b.shape[0]
                    s = _solve_banded_11(A, b.reshape((m, -1))).reshape(b.shape)
        super().__init__(x, y, s, axis=0, extrapolate=extrapolate)
        self.axis = axis

    @staticmethod
    def _validate_bc(bc_type, y, expected_deriv_shape, axis):
        if isinstance(bc_type, str):
            if bc_type == 'periodic':
                if not np.allclose(y[0], y[-1], rtol=1e-15, atol=1e-15):
                    raise ValueError(
                        f"The first and last `y` point along axis {axis} must "
                        "be identical (within machine precision) when "
                        "bc_type='periodic'.")
            bc_type = (bc_type, bc_type)
        else:
            if len(bc_type) != 2:
                raise ValueError("`bc_type` must contain 2 elements to "
                                 "specify start and end conditions.")
            if 'periodic' in bc_type:
                raise ValueError("'periodic' `bc_type` is defined for both "
                                 "curve ends and cannot be used with other "
                                 "boundary conditions.")
        validated_bc = []
        for bc in bc_type:
            if isinstance(bc, str):
                if bc == 'clamped':
                    validated_bc.append((1, np.zeros(expected_deriv_shape)))
                elif bc == 'natural':
                    validated_bc.append((2, np.zeros(expected_deriv_shape)))
                elif bc in ['not-a-knot', 'periodic']:
                    validated_bc.append(bc)
                else:
                    raise ValueError(f"bc_type={bc} is not allowed.")
            else:
                try:
                    deriv_order, deriv_value = bc
                except Exception as e:
                    raise ValueError(
                        "A specified derivative value must be "
                        "given in the form (order, value)."
                    ) from e
                if deriv_order not in [1, 2]:
                    raise ValueError("The specified derivative order must "
                                     "be 1 or 2.")
                deriv_value = np.asarray(deriv_value)
                if deriv_value.shape != expected_deriv_shape:
                    raise ValueError(
                        f"`deriv_value` shape {deriv_value.shape} is not "
                        f"the expected one {expected_deriv_shape}."
                    )
                if np.issubdtype(deriv_value.dtype, np.complexfloating):
                    y = y.astype(complex)
                validated_bc.append((deriv_order, deriv_value))
        return validated_bc, y


# ------------------------------------------------------------ rational functions (lib/_packs/rational_pade_fh.py)

def pade(an, m, n=None):
    """Pade approximation p/q, as two poly1d, of the function with the Taylor coefficients an: q of order m, p of order n
    (default len(an) - 1 - m).  Deprecated by SciPy, which will remove it in 1.20."""
    import warnings
    warnings.warn("`pade` is deprecated and will be removed in SciPy 1.20.0. Use `mpmath.pade` instead.",
                  DeprecationWarning, stacklevel=2)
    from _packs import rational_pade_fh
    return rational_pade_fh.pade(an, m, n)


class FloaterHormannInterpolator:
    """Floater-Hormann barycentric rational interpolation: no poles on the real axis, and an error of order h^(d+1).

    points: (n,), real or complex, finite; values: (n, ...), whose rows with NaN or infinity are left out; d: 0 <= d < n, the
    degree of the polynomials that are blended; axis: that of values which belongs to points.  Of equal points the first
    counts.  Attribute: weights.

    Unlike SciPy's: complex points have the weights of the definition (SciPy takes the absolute values of the differences,
    which gives another function); far outside real points the values keep their digits; NaN stands where no digit is certain, and
    at infinity where the limit isn't finite; when fewer than d + 1 different points with finite values are left, it is a
    ValueError.  As with SciPy's, digits of the values are lost, unseen, with a large d on clustered points.
    """

    def __init__(self, points, values, *, d=3, axis=0):
        from _packs import rational_pade_fh
        rational_pade_fh.build(self, points, values, d, axis)

    def __call__(self, z):
        """The values at z, of the shape of z and then that of a row of values."""
        from _packs import rational_pade_fh
        return rational_pade_fh.values(self, z)

    def poles(self):
        """The poles, in no particular order."""
        from _packs import rational_pade_fh
        return rational_pade_fh.poles(self)

    def residues(self):
        """The residues at poles()."""
        from _packs import rational_pade_fh
        return rational_pade_fh.residues(self)

    def roots(self):
        """The zeros of the numerator, in no particular order."""
        from _packs import rational_pade_fh
        return rational_pade_fh.roots(self)


class AAA:
    """AAA(x, y, *, rtol=None, max_terms=100, clean_up=True, clean_up_tol=1e-13)

    The AAA rational approximation of the values y at the real or complex points x, in barycentric form: r(z) is its
    value, r.poles(), r.residues() and r.roots() what they say.  Attributes: support_points, support_values, weights, and
    errors, the largest error after each step.  At most (len(x) + 1) // 2 terms, and poles at infinity aren't listed."""

    # (the kernel is loaded at the first call, not with this module)
    def __init__(self, x, y, *, rtol=None, max_terms=100, clean_up=True, clean_up_tol=1e-13):
        from _packs import rational_aaa
        rational_aaa.fit(self, x, y, rtol, max_terms, clean_up, clean_up_tol)

    @property
    def support_points(self):
        return self._support_points

    @property
    def support_values(self):
        return self._support_values

    def __call__(self, z):
        """The values at the points z."""
        from _packs import rational_aaa
        return rational_aaa.evaluate(self, z)

    def poles(self):
        """The poles, repeated according to their multiplicity."""
        from _packs import rational_aaa
        return rational_aaa.poles(self)

    def residues(self):
        """The residues at the poles."""
        from _packs import rational_aaa
        return rational_aaa.residues(self)

    def roots(self):
        """The zeros, repeated according to their multiplicity."""
        from _packs import rational_aaa
        return rational_aaa.roots(self)

    def clean_up(self, cleanup_tol=1e-13):
        """Remove spurious poles (Froissart doublets): how many were removed."""
        from _packs import rational_aaa
        return rational_aaa.clean_up(self, cleanup_tol)


class RBFInterpolator:
    """Radial basis function interpolation (or smoothing) of the values d at the points y, the rows of an (n, ndim) array.

    An instance is called with the points to evaluate at, the rows of x.  neighbors: use only that many nearest
    points for each of them.  kernel: 'linear', 'thin_plate_spline', 'cubic', 'quintic', 'multiquadric',
    'inverse_multiquadric', 'inverse_quadratic' or 'gaussian'; the last four need epsilon, their shape.  degree: of the
    polynomial that is added.

    It differs from SciPy where the equations can't be solved reliably: a LinAlgError for equal points
    without smoothing, and where rounding errors might change the values at the data points by more than 1e-6 of the largest
    (often so for the last four kernels with a small epsilon).  A degree below the kernel's least is a
    NotImplementedError, negative smoothing a ValueError.
    """

    __class_getitem__ = classmethod(__import__("types").GenericAlias)

    def __init__(self, y, d, neighbors=None, smoothing=0.0, kernel="thin_plate_spline", epsilon=None, degree=None):
        from _packs import scattered_rbf as _side
        _side.setup(self, y, d, neighbors, smoothing, kernel, epsilon, degree)

    def __call__(self, x):
        """the values at the rows of x"""
        from _packs import scattered_rbf as _side
        return _side.evaluate(self, x)

    def __getstate__(self):
        return ((self.y, self.d, self.d_shape, self.d_dtype, self.neighbors, self.smoothing, self.kernel, self.epsilon,
                 self.powers), (self._shift, self._scale, self._coeffs) if self.neighbors is None else ())

    def __setstate__(self, state):
        ((self.y, self.d, self.d_shape, self.d_dtype, self.neighbors, self.smoothing, self.kernel, self.epsilon,
          self.powers), fitted) = state
        if self.neighbors is None:
            self._shift, self._scale, self._coeffs = fitted


# ------------------------------------------------------------ scattered data
# (lib/_packs/scattered_scattered.py, and in a page its kernels too, are fetched where one is made)

class LinearNDInterpolator:
    """LinearNDInterpolator(points, values, fill_value=np.nan, rescale=False): piecewise linear on the Delaunay
    triangulation of points in 2 or 3 dimensions; fill_value outside their convex hull.  Call it with xi of shape (..., ndim)
    or with x1, x2, ...; simplex_tolerance multiplies the tolerance at the hull."""

    def __init__(self, points, values, fill_value=np.nan, rescale=False):
        from _packs import scattered_scattered
        scattered_scattered.linear(self, points, values, fill_value, rescale)

    def __call__(self, *args, simplex_tolerance=1.0):
        from _packs import scattered_scattered
        return scattered_scattered.evaluate(self, args, simplex_tolerance)


class CloughTocher2DInterpolator:
    """CloughTocher2DInterpolator(points, values, fill_value=np.nan, tol=1e-06, maxiter=400, rescale=False): piecewise
    cubic, C1 smooth and approximately curvature-minimizing, on the Delaunay triangulation of points in the plane.  tol and
    maxiter are those of the iteration for the gradients.  Called as a LinearNDInterpolator."""

    def __init__(self, points, values, fill_value=np.nan, tol=1e-06, maxiter=400, rescale=False):
        from _packs import scattered_scattered
        scattered_scattered.cubic(self, points, values, fill_value, tol, maxiter, rescale)

    __call__ = LinearNDInterpolator.__call__


class NearestNDInterpolator:
    """NearestNDInterpolator(x, y, rescale=False, tree_options=None): the value of the nearest point, of equally near ones
    the first.  Call it with xi of shape (..., ndim) or with x1, x2, ..., and with options of scipy.spatial.KDTree.query."""

    def __init__(self, x, y, rescale=False, tree_options=None):
        from _packs import scattered_scattered
        scattered_scattered.nearest(self, x, y, rescale, tree_options)

    def __call__(self, *args, **query_options):
        from _packs import scattered_scattered
        return scattered_scattered.evaluate_nearest(self, args, query_options)


def griddata(points, values, xi, method="linear", fill_value=np.nan, rescale=False, simplex_tolerance=1.0):
    """The values at xi of an interpolant of scattered data: method "linear", "nearest" or "cubic" (in 1 or 2 dimensions).
    xi: an array of shape (m, D) or a tuple of D coordinate arrays; fill_value outside the convex hull of the points."""
    from _packs import scattered_scattered
    return scattered_scattered.griddata(points, values, xi, method, fill_value, rescale, simplex_tolerance)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass


# ------------------------------------------------------------ _polyint.py: polynomials

def _poly():
    # (with the kernels' code, which a page fetches: only where one is called)
    from _packs import chebyshev_barycentric
    return chebyshev_barycentric


class _NotGiven:
    def __repr__(self):
        return "None"  # (what a signature shows)


_NOT_GIVEN = _NotGiven()


class _Interpolator1DWithDerivatives(_Interpolator1D):
    def _prepare_x(self, x):
        x = np.asarray(x)
        if x.dtype.kind == "O":
            raise ValueError("object arrays are not supported")
        return super()._prepare_x(x)

    def _evaluate(self, x):
        return _poly().evaluate(self, x)

    def derivatives(self, x, der=None):
        """The derivatives 0 to der - 1 at x (None: all that can differ from 0), the order being the first axis."""
        return _poly().derivatives(self, x, der)

    def derivative(self, x, der=1):
        """The derivative of order der at x."""
        return _poly().derivative(self, x, der)


class KroghInterpolator(_Interpolator1DWithDerivatives):
    """The polynomial through yi at xi.  An x given s times in a row has the value there and s - 1 derivatives in yi.

    Call it for values; derivative(x, der) and derivatives(x, der) evaluate its derivatives."""

    def __init__(self, xi, yi, axis=0):
        super().__init__(xi, yi, axis)
        _poly().krogh(self, xi, yi)

    def _data(self):
        return self._y


class BarycentricInterpolator(_Interpolator1DWithDerivatives):
    """The polynomial through yi at the distinct points xi, in any order.

    wi: the barycentric weights, if they are known.  Call it for values; derivative(x, der) and derivatives(x, der)
    evaluate its derivatives, set_yi changes the values, add_xi adds points.  rng is taken as SciPy takes it, but
    results don't depend on it."""

    def __init__(self, xi, yi=None, axis=0, *, wi=None, rng=_NOT_GIVEN, random_state=_NOT_GIVEN):
        # (rng=None is a new generator; without rng it is NumPy's global one)
        gen = _poly().generator(rng, random_state, _NOT_GIVEN)
        super().__init__(xi, yi, axis)
        _poly().barycentric(self, xi, yi, wi, gen)

    def _data(self):
        return self.yi

    def set_yi(self, yi, axis=None):
        """Other values for the same points; None: they come later."""
        _poly().set_yi(self, yi, axis)

    def add_xi(self, xi, yi=None):
        """More points, with their values if the interpolator has values."""
        _poly().add_xi(self, xi, yi)


def _derivatives_of(P, x, der):
    if der is None:  # (as SciPy's manual says; SciPy 1.18.1 raises a TypeError)
        return P.derivatives(x)
    if der == 0:
        return P(x)
    if np.isscalar(der) or (hasattr(der, 'shape') and der.shape == ()):
        return P.derivative(x, der=der)
    return P.derivatives(x, der=np.amax(der) + 1)[der]


def barycentric_interpolate(xi, yi, x, axis=0, *, der=0, rng=None):
    """BarycentricInterpolator(xi, yi, axis)(x), or its derivative der, or those of a list der."""
    return _derivatives_of(BarycentricInterpolator(xi, yi, axis=axis, rng=rng), x, der)


def krogh_interpolate(xi, yi, x, der=0, axis=0):
    """KroghInterpolator(xi, yi, axis)(x), or its derivative der, or those of a list der."""
    return _derivatives_of(KroghInterpolator(xi, yi, axis=axis), x, der)


class RegularGridInterpolator:
    """RegularGridInterpolator(points, values, method='linear', bounds_error=True, fill_value=nan, *, solver=None,
    solver_args=None): interpolation on a regular or rectilinear grid in any number of dimensions.

    points: a tuple of 1-D arrays, each strictly ascending or descending; values: an array of shape
    (len(points[0]), ..., len(points[-1]), ...), real or complex.  method: 'linear', 'nearest', 'slinear', 'cubic',
    'quintic' or 'pchip'.  A point outside the grid is an error, or with bounds_error=False gets fill_value (None:
    the values are extrapolated).  Calling it with xi, an array of shape (..., ndim) or a tuple of arrays, one for each
    coordinate, gives the values there; nu, a tuple of orders, a derivative ('slinear', 'cubic', 'quintic').

    'cubic' and 'quintic' solve their equations directly, so the interpolant goes through the data, which SciPy's default
    solver misses by up to 1e-4; solver and solver_args are taken and not used.  A NaN or infinite value is not read where its weight
    is 0, 'pchip' takes a NaN coordinate, points must be finite, and 'cubic' and 'quintic' refuse grids too uneven for doubles."""

    def __init__(self, points, values, method="linear", bounds_error=True, fill_value=np.nan, *, solver=None, solver_args=None):
        from _packs.interpolate_gridded_nd import prepare
        prepare(self, points, values, method, bounds_error, fill_value, solver, solver_args)

    def __call__(self, xi, method=None, *, nu=None):
        """The values at xi, of shape xi.shape[:-1] + values.shape[ndim:]; by another method, or a derivative of orders nu."""
        from _packs.interpolate_gridded_nd import evaluate
        return evaluate(self, xi, method, nu)

    @property
    def grid(self):
        """The points of each dimension, ascending."""
        return self._grid

    @property
    def values(self):
        """The values, in the order of `grid`."""
        return self._values


def interpn(points, values, xi, method="linear", bounds_error=True, fill_value=np.nan):
    """interpn(points, values, xi, method='linear', bounds_error=True, fill_value=nan): interpolation on a regular or rectilinear
    grid, RegularGridInterpolator(points, values, ...)(xi); also with method 'splinef2d', the cubic spline of 2-D data
    (of complex data too, both parts of which are interpolated, where SciPy drops the imaginary one)."""
    from _packs.interpolate_gridded_nd import interpn as f
    return f(points, values, xi, method, bounds_error, fill_value)
