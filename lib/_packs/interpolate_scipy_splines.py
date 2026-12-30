"""Smoothing splines and spline surfaces of scipy.interpolate, over the kernels of engine/algo-interpolate-scipy-splines.

The classes, the arguments, their checks and messages are those of SciPy 1.18.1's scipy/interpolate/_fitpack2.py,
_fitpack_impl.py and _bsplines.py (BSD 3-Clause, see NOTICE.md).  Where the answers differ, and why: SPEC.md there,
section 10.  Evaluation needs no kernel.
"""

import math
import warnings
from operator import index

import numpy as np

from scipy._bsplines import (BSpline, _basis, _c_double, _c_int, _c_vector, _divide, _fpintb, _knots,
                             _knots_and_coefficients, _parametric, splantider, splder, splev, splint)
from scipy._fitpack import _BadInput, _checked_knots, sproot

_MOST = 1.7e308  # (an infinite s: any fit is good enough)

_ERRORS = {-10: "the knots don't suit the degree",
           -11: "the degree isn't supported",
           -12: "the arrays don't fit together",
           -13: "there are too few points for this degree",
           -14: "the numbers must be finite",
           -15: "the sites must increase",
           -16: "a weight isn't allowed",
           -17: "the smoothing factor must be finite and not negative",
           -18: "the interval must contain the data, and not be empty",
           -19: "the interior knots must increase, inside the interval",
           -20: "no data determine some of its coefficients: there are too few different sites where a knot was put, or too few "
                "in all, so there isn't one solution",
           -21: "rounding errors would decide the result: the sites or the weights are too uneven for this fit, or s is too small",
           -22: "more knots are needed than are allowed",
           -23: "the first and the last ordinate differ",
           -24: "all points of the curve coincide",
           -25: "a knot is repeated too often for a derivative",
           -26: "a point is outside the interval",
           -27: "an option is out of range",
           -28: "a number on the way to the result is too large for a double",
           -29: "large coefficients cancel, so that rounding errors would decide which roots there are"}


def _call(what, kernel, arrays, numbers):
    import _algos  # (which a page fetches: an ImportError without a connection)
    got = _algos.call("interpolate", "scipy-splines-" + kernel, arrays, numbers)
    if type(got) is int:
        refusal = ValueError(f"{what}: {_ERRORS[got]}")
        refusal.code = got
        raise refusal
    return got


def _floats(a):
    return np.ascontiguousarray(a, dtype=np.float64)


def _finite(*arrays):
    return all(a is None or np.isfinite(a).all() for a in arrays)


# ------------------------------------------------------------ fits along a line

def fit(x, y, w, xb, xe, k, s, interior, nest, curve, per):
    """splrep's and splprep's work: x or None, y with a row for each site.  Knots, coefficients (a row each), fp, ier, sites."""
    # (FITPACK squares the weights; and a sum of squares left by an interpolating spline is rounding, for which it says 0)
    t, c, (fp, ier), *sites = _call("spline fit", "fit", (None if x is None else _floats(x), _floats(y), None if w is None else np.abs(_floats(w)),
                                                          None if interior is None else _floats(interior)),
                                    (len(y), y.shape[1], k, min(s, _MOST), math.nan if per or x is None else xb, xe, bool(per), curve, max(nest, 2*k + 2)))
    return t, c, 0. if ier == -1 else float(fp), int(ier), sites[0] if sites else x


def least_squares(x, y, t, k, w):
    """make_lsq_spline's coefficients, or None where the kernel refuses."""
    rows, back = _columns(y)
    try:
        c, = _call("make_lsq_spline", "lsq", (_floats(x), rows, _floats(t), _floats(w)), (rows.shape[1], k))
    except ValueError:
        return None
    return back(c)


def interpolate(x, y, t, k, left, right):
    """make_interp_spline's coefficients on the knots t, with (orders, values) at each end; None where the kernel refuses."""
    rows, back = _columns(y)
    ends = []
    for orders, values in (left, right):
        if len(orders):
            values = values.reshape(len(orders), -1)
            if np.iscomplexobj(y):
                values = np.concatenate((values.real, values.imag), axis=1)
            if orders.dtype.kind not in "iu" or np.iscomplexobj(values) or values.shape[1] != rows.shape[1]:
                return None
            ends += [orders.astype(np.uint32), _floats(values)]
        else:
            ends += [None, None]
    if not _finite(t, rows, ends[1], ends[3]):
        return None
    try:
        return back(_call("make_interp_spline", "interpolate", (_floats(x), rows, _floats(t), *ends), (rows.shape[1], k))[1])
    except ValueError:
        return None


def periodic(x, y, k, axis):
    """make_interp_spline(bc_type='periodic') for k >= 2."""
    if len(x) < 2:
        raise ValueError("make_interp_spline: a periodic spline needs at least 2 points")
    rows, back = _columns(y if y.size else np.zeros((len(x), 1)))
    t, c = _call("make_interp_spline", "interpolate", (_floats(x), rows, None, None, None, None, None), (rows.shape[1], k))
    c = back(c) if y.size else np.zeros((len(c),) + y.shape[1:])
    return BSpline.construct_fast(t, c, k, extrapolate='periodic', axis=axis)


def _columns(y):
    """y as a table with a row for each site, complex numbers as two columns, and the way back."""
    rows, rest = y.reshape(len(y), -1), y.shape[1:]
    if not np.iscomplexobj(y):
        return _floats(rows), lambda c: c.reshape((len(c),) + rest)
    half = rows.shape[1]

    def back(c):
        z = np.empty((len(c), half), dtype=complex)
        z.real, z.imag = c[:, :half], c[:, half:]
        return z.reshape((len(c),) + rest)
    return _floats(np.concatenate((rows.real, rows.imag), axis=1)), back


def make_smoothing_spline(x, y, w=None, lam=None, *, axis=0):
    """The natural cubic spline f that minimizes sum(w * (y - f(x))**2) + lam * integral(f''**2), as a BSpline.

    x must increase, at least 5 sites.  lam=None: the lam with the least
    generalized cross-validation score that a search in [0, len(x)] finds
    (SciPy's), for each column of y.  For sites whose gaps differ by many
    decades (from about 9 on) it can refuse, a ValueError, where rounding
    would decide the result: scale or split such data."""
    x, y = np.ascontiguousarray(x, dtype=float), np.ascontiguousarray(y, dtype=float)
    if x.ndim == 1 and np.any(x[1:] - x[:-1] <= 0):
        raise ValueError('``x`` should be an ascending array')
    if x.ndim != 1 or x.shape[0] != y.shape[axis]:
        raise ValueError(f'``x`` should be 1D and {x.shape = } == {y.shape = }')
    if w is not None:
        w = np.ascontiguousarray(w, dtype=float)
        if np.any(w <= 0):
            raise ValueError('Invalid vector of weights')
        if w.shape != x.shape:
            raise ValueError(f'Shapes of x {x.shape} and w {w.shape} are incompatible')
    n = len(x)
    if n <= 4:
        raise ValueError('``x`` and ``y`` length must be at least 5')
    if lam is not None and lam < 0.:
        raise ValueError('Regularization parameter should be non-negative')
    if not _finite(x):
        raise ValueError("Array must not contain infs or nans.")
    if not _finite(y, w) or (lam is not None and not math.isfinite(lam)):
        raise ValueError("array must not contain infs or NaNs")
    axis = np._normalize_axis_index(axis, y.ndim)
    y = np.moveaxis(y, axis, 0)
    t = np.concatenate((np.full(3, x[0]), x, np.full(3, x[-1])))
    if y.size:
        gaps = np.diff(x)
        rows, back = _columns(y)
        # (from a quotient of 1e4 on the kernel computes the spline twice, which takes more memory)
        c, _ = _call("make_smoothing_spline", "smooth", (x, rows, w),
                     (rows.shape[1], math.nan if lam is None else float(lam), not gaps.max() < 5e3 * gaps.min()))
        c = back(c)
    else:
        c = np.zeros((n + 2,) + y.shape[1:])
    return BSpline.construct_fast(t, c, 3, axis=axis)


# ------------------------------------------------------------ zeros

def solve(p, c, y, discontinuity, extrapolate):
    """PPoly.solve for any degree; c is (degree, piece, component)."""
    x, shape = p.x, p.c.shape[2:]
    if not _finite(c, x) or y != y:
        raise RuntimeError("Internal error in root finding: a coefficient, a breakpoint or y isn't finite")
    order, pieces, dim = c.shape
    if math.isinf(y) or not dim:
        found = [np.empty(0) for _ in range(dim)]
    else:
        falls = x[-1] < x[0]
        if falls:  # (the same polynomials in -x)
            x, c = -x, c * ((-1.) ** np.arange(order - 1, -1, -1))[:, None, None]
        flat, counts = _call("PPoly.solve", "roots", (_floats(c), _floats(x)), (order, dim, y, bool(discontinuity), bool(extrapolate)))
        ends = np.cumsum(counts.astype(int)).tolist()
        found = [flat[a:b].copy() for a, b in zip([0] + ends, ends)]
        if falls:
            found = [0. - r for r in found]
    if not shape:
        return found[0]
    roots = np.empty(dim, dtype=object)
    for j, r in enumerate(found):
        roots[j] = r
    return roots.reshape(shape)


def zeros(t, c):
    """All zeros of a cubic spline, or None where the kernel refuses."""
    try:
        return _call("sproot", "sproot", (_floats(t), _floats(c[:len(t) - 4])), ())[0]
    except ValueError:
        return None


def spalde(x, tck):
    """All derivatives of a spline at x: orders 0 to k, for each x and each component."""
    if isinstance(tck, BSpline):
        raise TypeError("spalde does not accept BSpline instances.")
    t, c, k = tck
    if _parametric(c):
        return [spalde(x, [t, col, k]) for col in c]
    x = np.atleast_1d(x)
    if len(x) > 1:
        return [spalde(v, tck) for v in x]
    v, k = _c_double(x[0]), _c_int(k)
    t, c = _knots_and_coefficients(t, c, k, "Invalid input data")
    if v < t[k] or v > t[-k-1]:
        raise TypeError("Invalid input data. t(k)<=x<=t(n-k+1) must hold.")
    out = np.empty(k + 1)
    for nu in range(k + 1):
        i, h = _basis(t, k, np.array([v]), nu)
        out[nu] = np.sum(c[int(i[0]):int(i[0]) + k + 1] * h[:, 0])
    return out


# ------------------------------------------------------------ UnivariateSpline

_TOL = ("\nThere is an approximation returned but the corresponding weighted sum\n"
        "of squared residuals does not satisfy the condition abs(fp-s)/s < tol.")
_curfit_messages = {
    1: "\nThe required storage space exceeds the available storage space, as\n"
       "specified by the parameter nest: nest too small. If nest is already\n"
       "large (say nest > m/2), it may also indicate that s is too small.\n"
       "The approximation returned is the weighted least-squares spline\n"
       "according to the knots t[0],t[1],...,t[n-1]. (n=nest) the parameter fp\n"
       "gives the corresponding weighted sum of squared residuals (fp>s).\n",
    2: "\nA theoretically impossible result was found during the iteration\n"
       "process for finding a smoothing spline with fp = s: s too small." + _TOL,
    3: "\nThe maximal number of iterations maxit (set to 20 by the program)\n"
       "allowed for finding a smoothing spline with fp=s has been reached: s\n"
       "too small." + _TOL,
    5: "\nNo more knots can be added: every site between two knots is a knot\n"
       "already. s is below what the data at repeated sites allow.\n"
       "The weighted least-squares spline corresponds to the current set of\nknots.",
    10: "\nError on entry, no approximation returned. The following conditions\n"
        "must hold:\nxb<=x[0]<x[1]<...<x[m-1]<=xe, w[i]>0, i=0..m-1\n"
        "if iopt=-1:\n  xb<t[k+1]<t[k+2]<...<t[n-k-2]<xe"}
_fpchec_message = """The input parameters have been rejected by fpchec. This means that at least one of the following conditions is violated:

1) k+1 <= n-k-1 <= m
2) t(1) <= t(2) <= ... <= t(k+1)
   t(n-k) <= t(n-k+1) <= ... <= t(n)
3) t(k+1) < t(k+2) < ... < t(n-k)
4) t(k+1) <= x(i) <= t(n-k)
5) The conditions specified by Schoenberg and Whitney must hold
   for at least one subset of data points, i.e., there must be a
   subset of data points y(j) such that
       t(j) < y(j) < t(j+k+1), j=1,2,...,n-k-1
"""
_extrap_modes = {0: 0, 'extrapolate': 0, 1: 1, 'zeros': 1, 2: 2, 'raise': 2, 3: 3, 'const': 3}


def _mode(ext):
    try:
        return _extrap_modes[ext]
    except KeyError as e:
        raise ValueError(f"Unknown extrapolation mode {ext}.") from e


def _curfit(x, y, k, w, xb, xe, s, interior=None):
    """The fit as UnivariateSpline keeps it: x, y, w, xb, xe, k, s, n, t, c, fp, None, None, ier."""
    x, y = (np.asarray(v, dtype=float).ravel() for v in (x, y))
    w = np.ones(len(x)) if w is None else np.asarray(w, dtype=float).ravel()
    xb, xe = float(x[0] if xb is None else xb), float(x[-1] if xe is None else xe)
    m, k, s = len(x), index(k), float(len(x) if s is None else s)
    if m <= k:
        raise ValueError("m must be > k")
    if not (xb <= x[0] and x[-1] <= xe and np.all(x[:-1] <= x[1:]) and s >= 0):
        raise ValueError(_curfit_messages[10])
    if not _finite(y, w):
        # (as SciPy: a spline of NaNs on all knots)
        t = _knots(x, k, xb, xe) if interior is None else np.concatenate((np.full(k+1, xb), interior, np.full(k+1, xe)))
        c, fp, ier = np.full((len(t) - k - 1, 1), np.nan), math.nan, 0 if interior is not None and len(interior) else -1
    else:
        got = None
        if s > 0 and interior is None:
            # with few knots first; if they don't suffice (or don't determine one spline), from the start with all
            try:
                got = fit(x, y[:, None], w, xb, xe, k, s, None, max(m // 2, 2*k + 2), False, False)
            except ValueError as e:
                if e.code not in (-20, -21):
                    raise
        if got is None or got[3] == 1:
            got = fit(x, y[:, None], w, xb, xe, k, s, interior, m + k + 1, False, False)
        t, c, fp, ier, _ = got
    return x, y, w, xb, xe, k, s, len(t), t, np.concatenate((c[:, 0], np.zeros(k+1))), fp, None, None, ier


class UnivariateSpline:
    """A smoothing spline of degree k through or near points: UnivariateSpline(x, y, w=None, bbox=[None]*2, k=3, s=None,
    ext=0, check_finite=False).

    It has as few knots as sum((w * (y - spline(x)))**2) <= s needs (s=None: len(x); s=0 interpolates).  ext says what it is
    outside: 0 or 'extrapolate', 1 or 'zeros', 2 or 'raise', 3 or 'const'."""

    def __init__(self, x, y, w=None, bbox=[None]*2, k=3, s=None, ext=0, check_finite=False):
        x, y, w, bbox, self.ext = self.validate_input(x, y, w, bbox, k, s, ext, check_finite)
        self._data = _curfit(x, y, k, w, bbox[0], bbox[1], s)
        self._reset_class()

    @staticmethod
    def validate_input(x, y, w, bbox, k, s, ext, check_finite):
        x, y, bbox = np.asarray(x), np.asarray(y), np.asarray(bbox)
        if w is not None:
            w = np.asarray(w)
        if check_finite and not _finite(x, y, w):
            raise ValueError("x and y array must not contain NaNs or infs.")
        if s is None or s > 0:
            if not np.all(np.diff(x) >= 0.0):
                raise ValueError("x must be increasing if s > 0")
        elif not np.all(np.diff(x) > 0.0):
            raise ValueError("x must be strictly increasing if s = 0")
        if x.size != y.size:
            raise ValueError("x and y should have a same length")
        elif w is not None and not x.size == y.size == w.size:
            raise ValueError("x, y, and w should have a same length")
        elif bbox.shape != (2,):
            raise ValueError("bbox shape should be (2,)")
        elif not (1 <= k <= 5):
            raise ValueError("k should be 1 <= k <= 5")
        elif s is not None and not s >= 0.0:
            raise ValueError("s should be s >= 0.0")
        return x, y, w, bbox, _mode(ext)

    @classmethod
    def _from_tck(cls, tck, ext=0):
        self = cls.__new__(cls)
        t, c, k = self._eval_args = tck
        self._data = (None, None, None, None, None, k, None, len(t), t, c, None, None, None, None)
        self.ext = ext
        return self

    def _reset_class(self):
        data = self._data
        ier = data[-1]
        self._eval_args = data[8], data[9], data[5]
        if ier == -1:
            self._set_class(InterpolatedUnivariateSpline)
        elif ier == -2:
            self._set_class(LSQUnivariateSpline)
        elif ier:
            if ier == 1:
                self._set_class(LSQUnivariateSpline)
            warnings.warn(_curfit_messages.get(ier, f'ier={ier}'), stacklevel=3)

    def _set_class(self, cls):
        self._spline_class = cls
        if self.__class__ in (UnivariateSpline, InterpolatedUnivariateSpline, LSQUnivariateSpline):
            self.__class__ = cls

    def set_smoothing_factor(self, s):
        """Fit the same data again with another s."""
        x, y, w, xb, xe, k = self._data[:6]
        if x is None:
            raise ValueError("m must be > k")  # (SciPy's words: a derivative has no data)
        self._data = _curfit(x, y, k, w, xb, xe, s)
        self._reset_class()

    def __call__(self, x, nu=0, ext=None):
        x = np.asarray(x)
        if x.size == 0:
            return np.array([])
        return splev(x, self._eval_args, der=nu, ext=self.ext if ext is None else _mode(ext))

    def get_knots(self):
        """The knots: the ends of the interval and those inside."""
        k, n = self._data[5], self._data[7]
        return self._data[8][k:n-k]

    def get_coeffs(self):
        k, n = self._data[5], self._data[7]
        return self._data[9][:n-k-1]

    def get_residual(self):
        """sum((w * (y - spline(x)))**2); 0 for an interpolating spline."""
        return self._data[10]

    def integral(self, a, b):
        """The integral from a to b; the spline counts as 0 outside its interval."""
        return splint(a, b, self._eval_args)

    def derivatives(self, x):
        """The derivatives of orders 0 to k at x."""
        return spalde(x, self._eval_args)

    def roots(self):
        """The zeros of a cubic spline."""
        if self._data[5] == 3:
            return sproot(self._eval_args, mest=3 * (len(self._eval_args[0]) - 7))
        raise NotImplementedError('finding roots unsupported for non-cubic splines')

    def derivative(self, n=1):
        """The spline that is the derivative of order n."""
        return UnivariateSpline._from_tck(splder(self._eval_args, n), ext=1 if self.ext == 3 else self.ext)

    def antiderivative(self, n=1):
        """The spline that is the antiderivative of order n."""
        return UnivariateSpline._from_tck(splantider(self._eval_args, n), self.ext)


class InterpolatedUnivariateSpline(UnivariateSpline):
    """The spline of degree k through all points: InterpolatedUnivariateSpline(x, y, w=None, bbox=[None]*2, k=3, ext=0,
    check_finite=False).  x must increase."""

    def __init__(self, x, y, w=None, bbox=[None]*2, k=3, ext=0, check_finite=False):
        x, y, w, bbox, self.ext = self.validate_input(x, y, w, bbox, k, None, ext, check_finite)
        if not np.all(np.diff(x) > 0.0):
            raise ValueError('x must be strictly increasing')
        self._data = _curfit(x, y, k, w, bbox[0], bbox[1], 0)
        self._reset_class()


class LSQUnivariateSpline(UnivariateSpline):
    """The least-squares spline of degree k with the interior knots t: LSQUnivariateSpline(x, y, t, w=None, bbox=[None]*2, k=3,
    ext=0, check_finite=False)."""

    def __init__(self, x, y, t, w=None, bbox=[None]*2, k=3, ext=0, check_finite=False):
        x, y, w, bbox, self.ext = self.validate_input(x, y, w, bbox, k, None, ext, check_finite)
        if not np.all(np.diff(x) >= 0.0):
            raise ValueError('x must be increasing')
        xb, xe = x[0] if bbox[0] is None else bbox[0], x[-1] if bbox[1] is None else bbox[1]
        t = np.concatenate(([xb]*(k+1), t, [xe]*(k+1))).astype(float)
        n = len(t)
        if not np.all(t[k+1:n-k] - t[k:n-k-1] > 0, axis=0):
            raise ValueError('Interior knots t must satisfy Schoenberg-Whitney conditions')
        try:
            _checked_knots(np.asarray(x, dtype=float).ravel(), t, k)
            self._data = _curfit(x, y, k, w, xb, xe, None, t[k+1:n-k-1])
        except _BadInput:
            raise ValueError(_fpchec_message) from None
        except ValueError as e:
            raise ValueError(_fpchec_message) if getattr(e, "code", 0) == -20 else e from None
        self._reset_class()


# ------------------------------------------------------------ surfaces

_LSQ = "\nThe weighted least-squares spline corresponds to the current set of\nknots."
_surfit_messages = {
    1: "\nThe required storage space exceeds the available storage space: nxest\nor nyest too small, or s too small." + _LSQ,
    2: "\nA theoretically impossible result was found during the iteration\nprocess for finding a smoothing spline with fp = s: "
       "s too small or\nbadly chosen eps.\nWeighted sum of squared residuals does not satisfy abs(fp-s)/s < tol.",
    3: "\nthe maximal number of iterations maxit (set to 20 by the program)\nallowed for finding a smoothing spline with fp=s has "
       "been reached:\ns too small.\nWeighted sum of squared residuals does not satisfy abs(fp-s)/s < tol.\n"
       "Try increasing maxit by passing it as a keyword argument.",
    4: "\nNo more knots can be added because the number of b-spline coefficients\n(nx-kx-1)*(ny-ky-1) already exceeds the number "
       "of data points m:\neither s or m too small." + _LSQ,
    5: "\nNo more knots can be added because the additional knot would (quasi)\ncoincide with an old one: s too small or too large "
       "a weight to an\ninaccurate data point." + _LSQ,
    10: "\nError on entry, no approximation returned. The following conditions\nmust hold:\n"
        "xb<=x[i]<=xe, yb<=y[i]<=ye, w[i]>0, i=0..m-1\nIf iopt==-1, then\n"
        "  xb<tx[kx+1]<tx[kx+2]<...<tx[nx-kx-2]<xe\n  yb<ty[ky+1]<ty[ky+2]<...<ty[ny-ky-2]<ye",
    -3: "\nThe coefficients of the spline returned have been computed as the\nminimal norm least-squares solution of a (numerically) "
        "rank deficient\nsystem (deficiency=%i). If deficiency is large, the results may be\ninaccurate. Deficiency may strongly "
        "depend on the value of eps."}
_FP = "\n(abs(fp-s)/s>0.001)"
_iermess2 = {
    0: ["The spline has a residual sum of squares fp such that abs(fp-s)/s<=0.001", None],
    -1: ["The spline is an interpolating spline (fp=0)", None],
    -2: ["The spline is weighted least-squares polynomial of degree kx and ky.\nfp gives the upper bound fp0 for the smoothing factor s", None],
    -3: ["Warning. The coefficients of the spline have been computed as the\nminimal norm least-squares solution of a rank deficient system.", None],
    1: ["The required storage space exceeds the available storage space.\nProbable causes: nxest or nyest too small or s is too small. (fp>s)", ValueError],
    2: ["A theoretically impossible result when finding a smoothing spline\nwith fp = s. Probable causes: s too small or badly chosen eps." + _FP, ValueError],
    3: ["The maximal number of iterations (20) allowed for finding smoothing\nspline with fp=s has been reached. Probable cause: s too small." + _FP, ValueError],
    4: ["No more knots can be added because the number of B-spline\ncoefficients already exceeds the number of data points m.\n"
        "Probable causes: either s or m too small. (fp>s)", ValueError],
    5: ["No more knots can be added because the additional knot would\ncoincide with an old one. Probable cause: s too small or too large\n"
        "a weight to an inaccurate data point. (fp>s)", ValueError],
    10: ["Error on input data", ValueError]}


def _surfit(x, y, z, w, box, kx, ky, s, nxest, nyest, eps, tx, ty, bad):
    """The surface near scattered points; tx and ty are interior knots or None.  Knots, coefficients, fp, ier, rank."""
    x, y, z = (_floats(v).ravel() for v in (x, y, z))
    w = None if w is None else _floats(w).ravel()
    kx, ky, s, eps = _c_int(kx), _c_int(ky), _c_double(s), _c_double(eps)
    xb, xe, yb, ye = (_c_double(v) for v in box)
    m = len(x)
    if m < (kx + 1)*(ky + 1):
        raise ValueError("m must be >= (kx+1)*(ky+1)")
    good = (1 <= kx <= 5 and 1 <= ky <= 5 and 0 < eps < 1 and np.all((xb <= x) & (x <= xe) & (yb <= y) & (y <= ye)) and xb < xe and yb < ye
            and (w is None or not np.any(w <= 0)))
    if tx is None:
        good = good and s >= 0 and nxest >= 2*kx + 2 and nyest >= 2*ky + 2
    else:
        tx, ty = _floats(tx), _floats(ty)
        nxest, nyest = len(tx) + 2*kx + 2, len(ty) + 2*ky + 2
        good = good and all(np.all(np.diff(np.concatenate(([a], t, [b]))) > 0) for a, t, b in ((xb, tx, xe), (yb, ty, ye)))
    if not good:
        raise ValueError(bad)
    if not _finite(z, w):
        # (as SciPy: NaNs on the first knots, or on those given)
        full = [np.concatenate((np.full(k+1, a), [] if t is None else t, np.full(k+1, b))) for a, t, b, k in ((xb, tx, xe, kx), (yb, ty, ye, ky))]
        n = (len(full[0]) - kx - 1)*(len(full[1]) - ky - 1)
        return *full, np.full(n, np.nan), math.nan, 5 if tx is None else 0, n
    if tx is not None and not len(tx) + len(ty):
        # (no knots inside: the polynomial, which any s gives that is large enough)
        s, tx, ty, nxest, nyest = _MOST, None, None, 2*kx + 2, 2*ky + 2
    tx, ty, c, (fp, ier, rank) = _call("spline surface", "surface", (x, y, z, w, tx, ty),
                                       (kx, ky, min(s, _MOST), xb, xe, yb, ye, nxest, nyest, eps))
    return tx, ty, c, 0. if ier == -1 else float(fp), int(ier), int(rank)


def _axes(tx, ty, c, kx, ky):
    tx, ty, c, kx, ky = _c_vector(tx), _c_vector(ty), _c_vector(c), _c_int(kx), _c_int(ky)
    nx, ny = len(tx) - kx - 1, len(ty) - ky - 1
    if kx < 0 or ky < 0 or nx < kx + 1 or ny < ky + 1 or c.size < nx*ny:
        raise ValueError("Invalid input data")
    return tx, ty, c[:nx*ny].reshape(nx, ny), kx, ky


def _values(tck, x, y, dx, dy, grid):
    """A surface or a derivative on a grid or at points; outside its rectangle it is what it is at the nearest point of it."""
    tx, ty, c, kx, ky = _axes(*tck)
    i, u = _basis(tx, kx, np.clip(_floats(x), tx[kx], tx[-kx-1]), dx)
    j, v = _basis(ty, ky, np.clip(_floats(y), ty[ky], ty[-ky-1]), dy)
    if grid:
        lines = np.zeros((len(x), c.shape[1]))
        for a in range(kx + 1):
            lines += c[i + a] * u[a][:, None]
        out = np.zeros((len(x), len(y)))
        for b in range(ky + 1):
            out += lines[:, j + b] * v[b]
        return out
    out = np.zeros(len(x))
    for a in range(kx + 1):
        part = np.zeros(len(x))
        for b in range(ky + 1):
            part += c[i + a, j + b] * v[b]
        out += part * u[a]
    return out


class _BivariateSplineBase:
    """What all surfaces have: .tck (knots in x, knots in y, coefficients) and .degrees."""

    @classmethod
    def _from_tck(cls, tck):
        self = cls.__new__(cls)
        if len(tck) != 5:
            raise ValueError("tck should be a 5 element tuple of tx, ty, c, kx, ky")
        self.tck, self.degrees = tck[:3], tck[3:]
        return self

    def get_residual(self):
        """The weighted sum of the squared residuals."""
        return self.fp

    def get_knots(self):
        """The knots in x and in y."""
        return self.tck[:2]

    def get_coeffs(self):
        return self.tck[2]

    def __call__(self, x, y, dx=0, dy=0, grid=True):
        """The values, or a derivative, on the grid of x and y (which must not decrease), or at points (grid=False)."""
        x, y = np.asarray(x), np.asarray(y)
        scalar = x.ndim == y.ndim == 0
        x, y = np.atleast_1d(x), np.atleast_1d(y)
        kx, ky = self.degrees
        if grid:
            x, y = x.ravel(), y.ravel()
            if x.size == 0 or y.size == 0:
                return np.zeros((x.size, y.size), dtype=self.tck[2].dtype)
            if x.size >= 2 and not np.all(np.diff(x) >= 0.0):
                raise ValueError("x must be strictly increasing when `grid` is True")
            if y.size >= 2 and not np.all(np.diff(y) >= 0.0):
                raise ValueError("y must be strictly increasing when `grid` is True")
        else:
            if x.shape != y.shape:
                x, y = np.broadcast_arrays(x, y)
            shape = x.shape
            x, y = x.ravel(), y.ravel()
            if x.size == 0:
                return np.zeros(shape, dtype=self.tck[2].dtype)
        dx, dy = _c_int(dx), _c_int(dy)
        if (dx or dy) and not (0 <= dx < kx and 0 <= dy < ky):
            raise ValueError(f"Error code returned by {'parder' if grid else 'pardeu'}: 10")
        z = _values((*self.tck[:3], kx, ky), x, y, dx, dy, grid)
        if not grid:
            z = z.reshape(shape)
            if scalar:
                z = z.squeeze()
        return z

    def partial_derivative(self, dx, dy):
        """The surface that is the derivative of orders dx and dy, each less than the degree."""
        if dx == 0 and dy == 0:
            return self
        kx, ky = self.degrees
        if not (dx >= 0 and dy >= 0):
            raise ValueError("order of derivative must be positive or zero")
        if not (dx < kx and dy < ky):
            raise ValueError("order of derivative must be less than degree of spline")
        tx, ty, c, kx, ky = _axes(*self.tck[:3], kx, ky)
        parts = []
        for t, k, n in ((tx, kx, index(dx)), (ty, ky, index(dy))):
            for _ in range(n):
                step = t[k+1:-1] - t[1:-k-1]
                c = np.diff(c, axis=0) * k / np.where(step > 0, step, 1.)[:, None]
                t, k = t[1:-1], k - 1
            parts.append((t, k))
            c = c.T
        (tx, kx), (ty, ky) = parts
        return _DerivedBivariateSpline._from_tck((tx, ty, c.ravel(), kx, ky))


class BivariateSpline(_BivariateSplineBase):
    """The base class of spline surfaces s(x, y) on a rectangle, see SmoothBivariateSpline, LSQBivariateSpline and
    RectBivariateSpline."""

    def ev(self, xi, yi, dx=0, dy=0):
        """The values, or a derivative, at points."""
        return self.__call__(xi, yi, dx=dx, dy=dy, grid=False)

    def integral(self, xa, xb, ya, yb):
        """The integral over [xa, xb] x [ya, yb]; the surface counts as 0 outside its rectangle."""
        tx, ty, c, kx, ky = _axes(*self.tck[:3], *self.degrees)
        u, v = _fpintb(tx.tolist(), kx, _c_double(xa), _c_double(xb)), _fpintb(ty.tolist(), ky, _c_double(ya), _c_double(yb))
        return float(np.sum((c * np.array(v)).sum(axis=1) * np.array(u)))

    @staticmethod
    def _validate_input(x, y, z, w, kx, ky, eps):
        x, y, z = np.asarray(x), np.asarray(y), np.asarray(z)
        if not x.size == y.size == z.size:
            raise ValueError('x, y, and z should have a same length')
        if w is not None:
            w = np.asarray(w)
            if x.size != w.size:
                raise ValueError('x, y, z, and w should have a same length')
            elif not np.all(w >= 0.0):
                raise ValueError('w should be positive')
        if (eps is not None) and (not 0.0 < eps < 1.0):
            raise ValueError('eps should be between (0, 1)')
        if not x.size >= (kx + 1) * (ky + 1):
            raise ValueError('The length of x, y and z should be at least (kx+1) * (ky+1)')
        return x, y, z, w

    def _keep(self, got, kx, ky):
        tx, ty, c, self.fp, ier, rank = got
        self.tck, self.degrees = (tx, ty, c), (kx, ky)
        if rank < c.size and ier < 0:
            warnings.warn(_surfit_messages[-3] % (c.size - rank), stacklevel=3)
        elif ier > 0:
            warnings.warn(_surfit_messages.get(ier, f'ier={ier}'), stacklevel=3)


class _DerivedBivariateSpline(_BivariateSplineBase):
    """A surface made of the knots and coefficients of another one."""

    _invalid_why = ("is unavailable, because _DerivedBivariateSpline instance is not constructed from data that are to be"
                    " interpolated or smoothed, but derived from the underlying knots and coefficients of another spline object")

    @property
    def fp(self):
        raise AttributeError(f"attribute \"fp\" {self._invalid_why}")

    def get_residual(self):
        raise AttributeError(f"method \"get_residual\" {self._invalid_why}")


def _box(bbox):
    bbox = np.ravel(bbox)
    if not bbox.shape == (4,):
        raise ValueError('bbox shape should be (4,)')
    return bbox.tolist()


def _least(given, default):
    return default() if given is None else given


class SmoothBivariateSpline(BivariateSpline):
    """A smoothing surface near scattered points: SmoothBivariateSpline(x, y, z, w=None, bbox=[None]*4, kx=3, ky=3, s=None,
    eps=1e-16), with sum((w * (z - s(x, y)))**2) <= s if the knots that it allows itself suffice (s=None: len(x)).

    Where the points don't determine all coefficients (a warning says so) these are a damped solution, not SciPy's."""

    def __init__(self, x, y, z, w=None, bbox=[None]*4, kx=3, ky=3, s=None, eps=1e-16):
        x, y, z, w = self._validate_input(x, y, z, w, kx, ky, eps)
        box = _box(bbox)
        if s is not None and not s >= 0.0:
            raise ValueError("s should be s >= 0.0")
        box = [_least(v, f) for v, f in zip(box, (x.min, x.max, y.min, y.max))]
        m = x.size
        nx, ny = (max(k + 1 + int(math.sqrt(m / 2)), 2*(k + 1)) for k in (kx, ky))
        self._keep(_surfit(x, y, z, w, box, kx, ky, float(m) if s is None else s, nx, ny, eps, None, None, _surfit_messages[10]), kx, ky)


class LSQBivariateSpline(BivariateSpline):
    """The least-squares surface with the interior knots tx and ty: LSQBivariateSpline(x, y, z, tx, ty, w=None, bbox=[None]*4,
    kx=3, ky=3, eps=None).  Give bbox: without it SciPy's rule, which is kept, can take a larger rectangle than the data's."""

    def __init__(self, x, y, z, tx, ty, w=None, bbox=[None]*4, kx=3, ky=3, eps=None):
        x, y, z, w = self._validate_input(x, y, z, w, kx, ky, eps)
        xb, xe, yb, ye = _box(bbox)
        # (SciPy looks for the ends in its padded arrays of knots, zeros included)
        size = max(2*kx + 2 + len(tx), 2*ky + 2 + len(ty))
        padded = []
        for t, k in ((tx, kx), (ty, ky)):
            full = np.zeros(size)
            full[k+1:k+1+len(t)] = t
            padded.append(full)

        def begin(data, knots):
            low, first = np.min(data), np.min(knots)
            return low if first > low else first - (np.max(knots) - first) / len(knots)

        def end(data, knots):
            high, last = np.max(data), np.max(knots)
            return high if last < high else last + (last - np.min(knots)) / len(knots)
        box = (begin(x, padded[0]) if xb is None else xb, end(x, padded[0]) if xe is None else xe,
               begin(y, padded[1]) if yb is None else yb, end(y, padded[1]) if ye is None else ye)
        self._keep(_surfit(x, y, z, w, box, kx, ky, 0., 0, 0, 1e-16 if eps is None else eps, padded[0][kx+1:kx+1+len(tx)],
                           padded[1][ky+1:ky+1+len(ty)], _surfit_messages[10]), kx, ky)


class RectBivariateSpline(BivariateSpline):
    """A surface through (s=0) or near values on a grid: RectBivariateSpline(x, y, z, bbox=[None]*4, kx=3, ky=3, s=0, maxit=20);
    z has a row for each x."""

    def __init__(self, x, y, z, bbox=[None]*4, kx=3, ky=3, s=0, maxit=20):
        x, y, z = np.ravel(x), np.ravel(y), np.asarray(z)
        bbox = np.ravel(bbox)
        if not np.all(np.diff(x) > 0.0):
            raise ValueError('x must be strictly increasing')
        if not np.all(np.diff(y) > 0.0):
            raise ValueError('y must be strictly increasing')
        if not x.size == z.shape[0]:
            raise ValueError('x dimension of z must have same number of elements as x')
        if not y.size == z.shape[1]:
            raise ValueError('y dimension of z must have same number of elements as y')
        box = _box(bbox)
        if s is not None and not s >= 0.0:
            raise ValueError("s should be s >= 0.0")
        x, y, z, s = _floats(x), _floats(y), _floats(z), _c_double(s)
        kx, ky, maxit = _c_int(kx), _c_int(ky), _c_int(maxit)
        xb, xe, yb, ye = (_c_double(_least(v, f)) for v, f in zip(box, (x.min, x.max, y.min, y.max)))
        if x.size <= kx:
            raise ValueError("mx must be > kx")
        if y.size <= ky:
            raise ValueError("my must be > ky")
        if not (1 <= kx <= 5 and 1 <= ky <= 5 and xb <= x[0] and x[-1] <= xe and yb <= y[0] and y[-1] <= ye):
            raise ValueError(_surfit_messages[10])
        if s > 0 and maxit < 1:
            raise ValueError("maxit must be at least 1")
        if _finite(z):
            tx, ty, c, (fp, ier) = _call("RectBivariateSpline", "grid", (x, y, z), (kx, ky, min(s, _MOST), xb, xe, yb, ye, max(maxit, 1)))
            if ier > 0:
                raise ValueError(_surfit_messages.get(int(ier), f'ier={int(ier)}'))
        else:
            # (as SciPy: a surface of NaNs on all knots)
            tx, ty, c, fp, ier = _knots(x, kx, xb, xe), _knots(y, ky, yb, ye), np.full(z.size, np.nan), math.nan, 0
        self.fp = 0. if ier == -1 else float(fp)
        self.tck, self.degrees = (tx, ty, c), (kx, ky)


def bisplrep(x, y, z, w=None, xb=None, xe=None, yb=None, ye=None, kx=3, ky=3, task=0, s=None, eps=1e-16, tx=None, ty=None,
             full_output=0, nxest=None, nyest=None, quiet=1):
    """A smoothing surface near scattered points as [tx, ty, c, kx, ky], for bisplev.

    s=None: len(x) - sqrt(2*len(x)).  task=-1: the least-squares surface on the knots tx, ty (with their ends).  With
    full_output also fp, ier and its message.  Where the points don't determine all coefficients (ier < -2) these are a
    damped solution, not SciPy's."""
    x, y, z = map(np.ravel, [x, y, z])
    m = len(x)
    if not (m == len(y) == len(z)):
        raise TypeError('len(x)==len(y)==len(z) must hold.')
    w = None if w is None else np.atleast_1d(w)
    if w is not None and not len(w) == m:
        raise TypeError(f'len(w)={len(w)} is not equal to m={m}')
    box = [_least(v, f) for v, f in ((xb, x.min), (xe, x.max), (yb, y.min), (ye, y.max))]
    if not (-1 <= task <= 1):
        raise TypeError('task must be -1, 0 or 1')
    if s is None:
        s = m - math.sqrt(2*m)
    if tx is None and task == -1:
        raise TypeError('Knots_x must be given for task=-1')
    if ty is None and task == -1:
        raise TypeError('Knots_y must be given for task=-1')
    if task == -1:
        tx, ty = np.atleast_1d(tx), np.atleast_1d(ty)
        if len(tx) < 2*kx + 2:
            raise TypeError('There must be at least 2*kx+2 knots_x for task=-1')
        if len(ty) < 2*ky + 2:
            raise TypeError('There must be at least 2*ky+2 knots_x for task=-1')
    if not ((1 <= kx <= 5) and (1 <= ky <= 5)):
        raise TypeError(f'Given degree of the spline (kx,ky={kx},{ky}) is not supported. (1<=k<=5)')
    if m < (kx + 1)*(ky + 1):
        raise TypeError('m >= (kx+1)(ky+1) must hold')
    if task == 1:
        raise NotImplementedError("bisplrep(task=1), going on from an earlier fit, is not in Sagebrush: call it with task=0 and the new s")
    nxest = max(int(kx + math.sqrt(m/2)) if nxest is None else nxest, 2*kx + 3)
    nyest = max(int(ky + math.sqrt(m/2)) if nyest is None else nyest, 2*ky + 3)
    if task == 0 and s == 0:
        nxest, nyest = int(kx + math.sqrt(3*m)), int(ky + math.sqrt(3*m))
    given = (tx[kx+1:-kx-1], ty[ky+1:-ky-1]) if task == -1 else (None, None)
    tx, ty, c, fp, ier, rank = _surfit(x, y, z, w, box, kx, ky, s, nxest, nyest, eps, *given, _iermess2[10][0])
    tck = [tx, ty, c, kx, ky]
    message, _ = _iermess2[max(-3, ier)]
    if ier <= 0 and quiet:
        pass
    elif ier <= 0 or not full_output:
        gap = "\t" if ier <= 0 else "\n\t"
        warnings.warn(RuntimeWarning(message + gap + f"kx,ky={kx},{ky} nx,ny={len(tx)},{len(ty)} m={m} fp={fp} s={s}"), stacklevel=2)
    return (tck, fp, ier, message) if full_output else tck


def bisplev(x, y, tck, dx=0, dy=0):
    """The surface [tx, ty, c, kx, ky], or a derivative, on the grid of x and y, which must not decrease."""
    tx, ty, c, kx, ky = tck
    if not (0 <= dx < kx):
        raise ValueError(f"0 <= dx = {dx} < kx = {kx} must hold")
    if not (0 <= dy < ky):
        raise ValueError(f"0 <= dy = {dy} < ky = {ky} must hold")
    x, y = map(np.atleast_1d, [x, y])
    if (len(x.shape) != 1) or (len(y.shape) != 1):
        raise ValueError("First two entries should be rank-1 arrays.")
    if not (x.size and y.size) or np.any(x[1:] < x[:-1]) or np.any(y[1:] < y[:-1]):
        raise ValueError("Invalid input data")
    z = _values(tck, x, y, _c_int(dx), _c_int(dy), True)
    if len(z) > 1:
        return z
    if len(z[0]) > 1:
        return z[0]
    return z[0][0]


for _f in (UnivariateSpline, InterpolatedUnivariateSpline, LSQUnivariateSpline, BivariateSpline, SmoothBivariateSpline, LSQBivariateSpline,
           RectBivariateSpline, make_smoothing_spline, spalde, bisplrep, bisplev):
    _f.__module__ = "scipy.interpolate"  # (where it is looked for: by help() and by pickle)
