"""filloutliers, movmad and lscov; the tests and sample points of isoutlier and rmoutliers for lib/_matlab_numeric_more.py, and detrend's
pieces for lib/_matlab_data.py (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

Written from MathWorks' public help pages of isoutlier, rmoutliers, filloutliers, movmad, detrend and lscov (read December 30, 2026) and
what engine/algo-resistant-base-stats names.  What the pages leave open is refused, or marked "own choice"."""

import numpy as np

import _matlab as _m
import _matlab_data as _d
from _matlab import Char, _err, _istext, _text
from _matlab_fn import bi

_FILLS = ("center", "clip", "previous", "next", "nearest", "linear", "spline", "pchip", "makima")


def _pack(name, f, *args):
    from _packs import resistant_base_stats
    try:
        return getattr(resistant_base_stats, f)(*args)
    except resistant_base_stats.Refused as e:
        raise _err("%s: %s" % (name, e)) from None


def _timed(v):
    return isinstance(v, _m.ValueObj) and v.mclass in ("datetime", "duration")


def _numbers(v):
    """a real vector of numbers, or of times in milliseconds; None for anything else"""
    if _timed(v):
        return np.array(v.a, dtype=np.float64).reshape(-1)
    if _istext(v) or isinstance(v, _m.ValueObj) or not _m._isnumlike(v) or _m._arr(v).dtype.kind == "c":
        return None
    return _d._vec(v).real.astype(np.float64)


def points(v, n):
    """sample points, n of them, and whether they are times"""
    x = _numbers(v)
    if x is None or sum(1 for k in _m._dims(v) if k != 1) > 1:
        raise _err("SamplePoints must be a numeric, datetime or duration vector.")
    if x.size != n or not np.all(np.isfinite(x)) or np.any(np.diff(x) <= 0):
        raise _err("SamplePoints must be a sorted vector of unique values, one for each entry along the dimension.")
    return x, _timed(v)


def window(v, name, timed, whole):
    """a window as the kernels take it, for sample points that are times or not; whole: of whole numbers"""
    x = _numbers(v)
    if (isinstance(v, _m.ValueObj) and v.mclass == "duration") != timed or x is None:
        raise _err("%s: the window must be %s." % (name, "a duration when the sample points are times" if timed else "numeric"))
    if x.size not in (1, 2) or not np.all(np.isfinite(x)) or (x[0] <= 0 if x.size == 1 else np.any(x < 0)):
        raise _err("Window length must be a finite, positive scalar or a 2-element vector of nonnegative values.")
    if whole and np.any(x != np.floor(x)):
        raise _err("%s: without 'SamplePoints' the window must be of whole numbers." % name)
    # (a window longer than any data)
    return tuple((np.minimum(x, 2.0 ** 53) if whole else x).tolist())


# ------------------------------------------------------------------ isoutlier's and rmoutliers' tests, windows and sample points

def detect(F, method, param, factor, name, at):
    """[flags, lower, upper, center] for the columns of F, by the compiled kernels; at: the SamplePoints given, or None"""
    x, timed = (None, False) if at is None else points(at, F.shape[0])
    if method in ("movmedian", "movmean"):
        param = window(param, name, timed, x is None)
        if np.any(np.isnan(F)):
            raise _err("%s: '%s' of data with NaN is not supported in Sagebrush." % (name, method))
    if not F.size:
        n = F.shape[0] if method in ("movmedian", "movmean") else 1
        return [np.zeros(F.shape, dtype=bool)] + [np.full((n, F.shape[1]), np.nan) for _ in range(3)]
    return _pack(name, "outliers", F, method, param, factor, x)


# ------------------------------------------------------------------ filloutliers

@bi("filloutliers")
def filloutliers_(nargout, A, *args):
    """[B, TF, L, U, C] = filloutliers(A, fillmethod, findmethod, ...): A with its outliers, found by isoutlier's methods or given by
    OutlierLocations, replaced by a number, the center, the nearer threshold ('clip'), or from the other elements along the dimension"""
    import _matlab_numeric_more as more
    name, args = "filloutliers", list(args)
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    how, value = args.pop(0), None
    if _istext(how):
        how = _text(how).lower()
        if how not in _FILLS:
            raise _err("filloutliers: the fill method must be a number, 'center', 'clip', 'previous', 'next', 'nearest', 'linear', 'spline', "
                       "'pchip' or 'makima'.")
    else:
        v = _numbers(how) if not _timed(how) else None
        if v is None or v.size != 1:
            raise _err("filloutliers: the value to fill with must be a real number.")
        how, value = "value", float(v[0])
    keep, loc = [], None
    while args:
        a = args.pop(0)
        if _istext(a) and _text(a).lower() == "outlierlocations" and args:
            loc = args.pop(0)
        else:
            keep.append(a)
    cls = more._floating(A, name)
    if type(A) is _m.Sparse or _m._arr(A).dtype.kind == "c":
        raise _err("filloutliers: the data must be real and full.")
    M = _d._md(A).astype(np.float64)
    axis, method, param, factor, at = more._outlier_args(keep, name)
    axis = _d._first_dim(M.shape) if axis is None else axis
    if loc is not None:
        if any(_istext(a) and _text(a).lower() != "samplepoints" for a in keep):
            raise _err("filloutliers: OutlierLocations is not used with a detection method.")
        if _m.class_(loc) != "logical" or _m._dims(loc) != _m._dims(A):
            raise _err("filloutliers: OutlierLocations must be a logical array of A's size.")
        if how in ("center", "clip") or nargout > 2:
            raise _err("filloutliers: with OutlierLocations there are no thresholds and no center.")
        found = [np.transpose(_m._arr(loc)).astype(bool)]
    else:
        found, _ = more._outliers(A, axis, method, param, factor, name, nargout > 4 or how == "center", at, nargout > 2 or how in ("center", "clip"))
    F, back = _d._to_front(M, axis)
    x = None if at is None else points(at, F.shape[0])[0]
    marked = _d._to_front(found[0], axis)[0]
    B = np.array(F)
    if how == "value":
        B[marked] = value
    elif how == "center":
        B = np.where(marked, _d._to_front(found[3], axis)[0], F)
    elif how == "clip":
        with np.errstate(invalid="ignore"):
            lo, hi = (_d._to_front(t, axis)[0] for t in found[1:3])
            B = np.where(marked & (F < lo), lo, np.where(marked & (F > hi), hi, F))
    elif np.any(marked):
        B = _pack(name, "fill", F, marked, how, x)
    return more._outputs([_d._out(_d._from_front(B, back), cls), more._back(found[0], "logical")] + [more._back(t, cls) for t in found[1:]], nargout)


# ------------------------------------------------------------------ movmad

@bi("movmad")
def movmad_(nargout, A, k, *args):
    """movmad(A, k), movmad(A, [kb kf]), with a dimension, a NaN flag, 'Endpoints' and 'SamplePoints': the median absolute deviation from the
    median of each window"""
    name, args, at = "movmad", list(args), None
    for i in range(len(args) - 1):
        if _istext(args[i]) and _text(args[i]).lower() == "samplepoints":
            at = args[i + 1]
            del args[i:i + 2]
            break
    if isinstance(A, _m.ValueObj) or _istext(A) or not _m._isnumlike(A):
        raise _err("movmad: the data must be numeric or logical.")
    _, axis, omit, ends = _d._mov_args(args, name, False)
    M = _d._md(A)
    if np.iscomplexobj(M) or isinstance(ends, complex):
        raise _err("movmad: complex values are not supported.")
    F, back = _d._to_front(M, _d._first_dim(M.shape) if axis is None else axis)
    x, timed = (None, False) if at is None else points(at, F.shape[0])
    k = window(k, name, timed, x is None)
    if x is not None and ends != "shrink":
        # (own choice: the page asks for 'shrink' where the points are not equally apart)
        raise _err("movmad: with 'SamplePoints' the 'Endpoints' must be 'shrink' in Sagebrush.")
    R = _pack(name, "movmad", F, k, omit, np.nan if ends == "fill" else ends, x) if F.size else F
    return _d._out(_d._from_front(R, back), _d._cls(A))


# ------------------------------------------------------------------ detrend with breakpoints, sample points and NaN

def detrend_pieces(A, degree, args):
    """detrend(A, degree, bp, nanflag, 'Continuous', tf, 'SamplePoints', x): the arguments after the degree"""
    breaks, omit, meet, at = None, False, True, None
    if args and not _istext(args[0]):
        breaks = args.pop(0)
    while args:
        key = _text(args[0]).lower() if _istext(args[0]) else ""
        if key in _d._NAN_FLAGS:
            omit = key.startswith("omit")
            args.pop(0)
            continue
        if key not in ("continuous", "samplepoints") or len(args) < 2:
            raise _err("detrend: the options are a NaN flag, 'Continuous' and 'SamplePoints'.")
        v = args[1]
        del args[:2]
        if key == "samplepoints":
            at = v
        elif _istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1 or _m._scalar(v) not in (0, 1):
            raise _err("detrend: 'Continuous' must be true or false.")
        else:
            meet = bool(_m._scalar(v))
    if isinstance(A, _m.ValueObj) or _istext(A) or _m.class_(A) not in ("double", "single"):
        raise _err("detrend: the data must be double or single.")
    M = _d._md(A)
    F, back = _d._to_front(M, 1 if M.ndim == 2 and M.shape[0] == 1 else 0)
    n = F.shape[0]
    x, timed = (None, False) if at is None else points(at, n)
    b = np.zeros(0)
    if breaks is not None:
        b = _numbers(breaks)
        if b is None or _timed(breaks) != timed or not np.all(np.isfinite(b)):
            raise _err("detrend: the breakpoints must be a vector of sample point values, or logical.")
        if _m.class_(breaks) == "logical":
            if b.size != n:
                raise _err("detrend: logical breakpoints must be as many as the sample points.")
            b = (np.arange(1.0, n + 1) if x is None else x)[b != 0]
    if not F.size:
        return A
    f = lambda X: _pack("detrend", "detrend", X, degree, b, meet, omit, x)
    if np.iscomplexobj(F):
        gone = np.isnan(F)
        re, im = f(np.where(gone, np.nan, F.real)), f(np.where(gone, np.nan, F.imag))
        R = np.zeros(F.shape, dtype=np.complex128)
        R.real, R.imag = re, im
    else:
        R = f(F)
    return _d._out(_d._from_front(R, back), _d._cls(A))


# ------------------------------------------------------------------ lscov

@bi("lscov")
def lscov_(nargout, A, b, *args):
    """[x, stdx, mse, S] = lscov(A, b), lscov(A, b, w), lscov(A, b, C), lscov(A, b, C, 'orth'): least squares with weights, or with errors
    of a known covariance"""
    name, args = "lscov", list(args)
    if nargout > 4:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    for v in (A, b, *args[:1]):
        if isinstance(v, _m.ValueObj) or _istext(v) or not _m._isnumlike(v) or _m.class_(v) not in ("double", "single", "logical"):
            raise _err("lscov: the inputs must be double or single.")
        if len(_m._dims(v)) != 2:
            raise _err("lscov: the inputs must be vectors or matrices.")
        if np.iscomplexobj(_m._farr(v)):
            raise _err("lscov: complex values are not supported in Sagebrush.")
    M, B = _d._md(A), _d._md(b)
    (m, n), p = M.shape, B.shape[1]
    if B.shape[0] != m:
        raise _err("lscov: A and b must have the same number of rows.")
    if nargout > 3 and p != 1:
        raise _err("lscov: the covariance matrix of x is only for one right-hand side.")
    w = C = None
    if args and _m._numel(args[0]):
        V = _d._md(args[0])
        if V.shape == (m, m) and m != 1:
            C = V
        elif V.shape == (m, 1):
            w = V[:, 0]
            if not np.all(w >= 0):
                raise _err("lscov: the weights must be nonnegative.")
        else:
            raise _err("lscov: the third argument must be a column of %d weights or a covariance matrix, %d-by-%d." % (m, m, m))
    orthogonal = False
    if len(args) == 2:
        alg = _text(args[1]).lower() if _istext(args[1]) else ""
        if alg not in ("chol", "orth"):
            raise _err("lscov: the algorithm must be 'chol' or 'orth'.")
        orthogonal = alg == "orth"
    if not m or not n or not p:
        raise _err("lscov: empty inputs are not supported in Sagebrush.")
    x, std, mse, S, rank = _pack(name, "lscov", M, B, w, C, orthogonal)
    if rank < min(m, n):
        _m._B["warning"].call(0, [Char("A is rank deficient to within machine precision.")])
    cls = _d._cls(A, b, *args[:1])
    return [_d._out(t, cls) for t in (x, std, mse.reshape(1, -1), S)][:max(nargout, 1)] if nargout > 1 else _d._out(x, cls)
