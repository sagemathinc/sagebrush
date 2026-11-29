"""NumPy's NaN-ignoring functions (numpy/lib/_nanfunctions_impl.py and numpy/lib/_type_check_impl.py's nan_to_num,
BSD): ported step for step, so that values, dtypes, warnings and errors are NumPy's. numpy's own nansum etc. are thin
wrappers that load this module the first time one of them is called.

Not reproduced: the overflow warnings NumPy's ufuncs give on the way (Sagebrush's arithmetic sets no floating-point
flags; the 'invalid' ones these functions' own steps would raise are checked here instead), and results that depend
on how NumPy's compiled loops are built for the CPU: a complex64 product's fused multiply-adds (np.nanvar of complex64
data can differ from NumPy's in the last place), and the sign of a zero that maximum/minimum keep on a tie."""
import warnings
import numpy as np
from numpy import _NoValue


def _warn(msg, level=4):
    # (at the caller of numpy's wrapper: this function, the one here, the wrapper, then the caller)
    warnings.warn(msg, RuntimeWarning, stacklevel=level)


def _fp_invalid(op):
    # (NumPy's floating-point 'invalid' flag of a step here, under np.errstate's mode for it)
    mode = np.geterr()["invalid"]
    msg = "invalid value encountered in " + op
    if mode == "raise":
        raise FloatingPointError(msg)
    if mode == "warn":
        _warn(msg, 5)


def _new_nan(r, *given):
    # (a NaN in r where none of the operands had one: an invalid operation made it)
    bad = np.isnan(r)
    for g in given:
        bad = bad & ~np.isnan(g)
    return bool(np.any(bad))


def _copy_k(a):
    # (np.array(a, copy=True): a new array laid out as a is (order K), its axes by stride size, the largest
    # outermost, ties kept in order; a broadcast axis (stride 0) is innermost)
    perm = sorted(range(a.ndim), key=lambda i: -abs(a.strides[i]))
    back = [perm.index(i) for i in range(a.ndim)]
    return a.transpose(perm).copy().transpose(back)


def _replace_nan(a, val, walk=False):
    # (a float or complex array copied with val at each NaN, and where its NaNs were; any other as it is, no mask.
    # walk: laid out in the order the runtime's product walks an operand instead (nditer's, a broadcast axis taking no
    # part), as its float32 product takes only that)
    a = np.asanyarray(a)
    if a.dtype.kind not in "fc":
        return a, None
    mask = np.isnan(a)
    if walk:
        order = np._iter_order(a.ndim, [a.strides])[::-1]
        back = [order.index(i) for i in range(a.ndim)]
        return np.where(mask.transpose(order), val, a.transpose(order)).astype(a.dtype).transpose(back), mask
    a = _copy_k(a)
    a[...] = np.where(mask, val, a)
    return a, mask


def _copyto(a, val, mask):
    # (np.copyto(a, val, where=mask, casting='unsafe') for an array, in place; a scalar's own type for val otherwise)
    if isinstance(a, np.ndarray):
        a[...] = np.where(mask, val, a)
        return a
    return a.dtype.type(val)


def _divide_by_count(a, b, out=None):
    with np.errstate(invalid="ignore", divide="ignore"):
        if isinstance(a, np.ndarray):
            return np.divide(a, b, out=a if out is None else out, casting="unsafe")
        if out is None:
            return np.asarray(a / b).astype(a.dtype)[()]  # (rounded to a's type: np.float32(x) may not round here)
        return np.divide(a, b, out=out, casting="unsafe")


def _kd(keepdims):
    return False if keepdims is _NoValue else keepdims


def _sum(a, axis, dtype, out, keepdims, initial=_NoValue, where=True):
    # (np.sum; into out as NumPy's, add.reduce: in the loop both the input's and out's dtypes convert to)
    if out is not None:
        return np.add.reduce(a, axis, dtype, out, keepdims, initial, where)
    return np.sum(a, axis, dtype, None, keepdims, initial, where)


def _initial_nan(initial):
    return initial is not _NoValue and initial is not None and bool(np.any(np.isnan(np.asarray(initial))))


def nan_to_num(x, copy=True, nan=0.0, posinf=None, neginf=None):
    if copy is False and not isinstance(x, np.ndarray):
        raise ValueError("Unable to avoid copy while creating an array as requested.\nIf using `np.array(obj, copy="
                         "False)` replace it with `np.asarray(obj)` to allow a copy when needed (no behavior change in "
                         "NumPy 1.x).\nFor more details, see https://numpy.org/devdocs/numpy_2_0_migration_guide.html"
                         "#adapting-to-changes-in-the-copy-keyword.")
    x = np.array(x, copy=True) if copy else np.asarray(x)
    isscalar = x.ndim == 0
    if x.dtype.kind not in "fc":
        return x[()] if isscalar else x
    dest = (x.real, x.imag) if x.dtype.kind == "c" else (x,)
    f = np.finfo(x.real.dtype)
    maxf = f.max if posinf is None else posinf
    minf = f.min if neginf is None else neginf
    for d in dest:
        idx_nan, idx_posinf, idx_neginf = np.isnan(d), np.isposinf(d), np.isneginf(d)
        for v, m in ((nan, idx_nan), (maxf, idx_posinf), (minf, idx_neginf)):
            # (np.copyto's same_kind rule: a complex replacement refused for a real part)
            if np.asarray(v).dtype.kind == "c":
                raise TypeError("Cannot cast %s from dtype('complex128') to dtype('%s') according to the rule "
                                "'same_kind'" % ("array data" if isinstance(v, np.ndarray) else "scalar", d.dtype.name))
            v = np.asarray(v)
            if v.ndim > d.ndim or np.broadcast_shapes(v.shape, d.shape) != d.shape:
                raise ValueError("could not broadcast input array from shape %s into shape %s"
                                 % (np._shape_text(v.shape), np._shape_text(d.shape)))
            d[...] = np.where(m, v, d)
    return x[()] if isscalar else x


def _nan_minmax(a, axis, out, keepdims, initial, where, is_max):
    if type(a) is np.ndarray and a.dtype != object:
        # (NumPy's fmax/fmin reduction, the names in its errors: the runtime's first-wins fold skips each NaN itself)
        name = "fmax" if is_max else "fmin"
        if where is not True:
            np._where_mask(a, where, axis)  # (checked first, as NumPy's reductions check it)
        if initial is None and where is not True:
            raise ValueError("reduction operation '%s' does not have an identity, so to use a where mask one has to "
                             "specify 'initial'" % name)
        res = None
        if initial is None:
            if a.size == 0 and np._count(a, axis) == 0:
                raise ValueError("zero-size array to reduction operation %s which has no identity" % name)
            if out is not None:
                res = np._into_two_steps(a, axis, out, keepdims, is_max, True)
            if res is None:
                res = np._out(np._np.amax(a, axis, keepdims, None, True) if is_max else
                              np._np.amin(a, axis, keepdims, None, True), out, "reduce")
        else:
            res = np._out(np._minmax(a, axis, keepdims, initial, where, is_max, True), out, "reduce")
        if np.any(np.isnan(res)):
            _warn("All-NaN slice encountered")
        return res
    # (any other input, a list say: NaNs as -inf (+inf), then maximum's (minimum's) reduction)
    a, mask = _replace_nan(a, -np.inf if is_max else np.inf)
    res = (np.amax if is_max else np.amin)(a, axis, out, keepdims, initial, where)
    if mask is None:
        return res
    if where is not True:
        mask = mask | ~np.asarray(where, dtype=bool)  # (np.all's where=: an element left out is True)
    mask = np.all(mask, axis=axis, keepdims=keepdims)
    if np.any(mask):
        res = _copyto(res, np.nan, mask)
        _warn("All-NaN axis encountered")
    return res


def nanmin(a, axis=None, out=None, keepdims=False, initial=None, where=True):
    return _nan_minmax(a, axis, out, _kd(keepdims), initial, where, False)


def nanmax(a, axis=None, out=None, keepdims=False, initial=None, where=True):
    return _nan_minmax(a, axis, out, _kd(keepdims), initial, where, True)


def _nanarg(a, axis, out, keepdims, val, f):
    a, mask = _replace_nan(a, val)
    if mask is not None and mask.size:
        if np.any(np.all(mask, axis=axis)):
            raise ValueError("All-NaN slice encountered")
    return f(a, axis=axis, out=out, keepdims=_kd(keepdims))


def nanargmin(a, axis=None, out=None, *, keepdims=_NoValue):
    return _nanarg(a, axis, out, keepdims, np.inf, np.argmin)


def nanargmax(a, axis=None, out=None, *, keepdims=_NoValue):
    return _nanarg(a, axis, out, keepdims, -np.inf, np.argmax)


def nansum(a, axis=None, dtype=None, out=None, keepdims=False, initial=_NoValue, where=True):
    a, mask = _replace_nan(a, 0)
    r = _sum(a, axis, dtype, out, _kd(keepdims), initial, where)
    if mask is not None and not _initial_nan(initial) and _new_nan(r):
        _fp_invalid("reduce")
    return r


def nanprod(a, axis=None, dtype=None, out=None, keepdims=False, initial=_NoValue, where=True):
    a, mask = _replace_nan(a, 1, True)
    r = np.prod(a, axis, dtype, out, _kd(keepdims), initial, where)
    if mask is not None and not _initial_nan(initial) and _new_nan(r):
        _fp_invalid("reduce")
    return r


def nancumsum(a, axis=None, dtype=None, out=None):
    return np.cumsum(_replace_nan(a, 0)[0], axis=axis, dtype=dtype, out=out)


def nancumprod(a, axis=None, dtype=None, out=None):
    return np.cumprod(_replace_nan(a, 1)[0], axis=axis, dtype=dtype, out=out)


def _inexact_args(dtype, out):
    if dtype is not None and np.dtype(dtype).kind not in "fc":
        raise TypeError("If a is inexact, then dtype must be inexact")
    if out is not None and out.dtype.kind not in "fc":
        raise TypeError("If a is inexact, then out must be inexact")


def nanmean(a, axis=None, dtype=None, out=None, keepdims=False, *, where=True):
    arr, mask = _replace_nan(a, 0)
    keepdims = _kd(keepdims)
    if mask is None:
        return np.mean(arr, axis, dtype, out, keepdims, where=where)
    _inexact_args(dtype, out)
    cnt = np.sum(~mask, axis, np.intp, None, keepdims, where=where)
    tot = _sum(arr, axis, dtype, out, keepdims, where=where)
    if _new_nan(tot):
        _fp_invalid("reduce")
    avg = _divide_by_count(tot, cnt, out=out)
    if np.any(cnt == 0):
        _warn("Mean of empty slice", 3)
    return avg


def nanvar(a, axis=None, dtype=None, out=None, ddof=0, keepdims=False, *, where=True, mean=_NoValue,
           correction=_NoValue):
    arr, mask = _replace_nan(a, 0)
    keepdims = _kd(keepdims)
    if mask is None:
        return np.var(arr, axis, dtype, out, ddof, keepdims, where=where, mean=None if mean is _NoValue else mean,
                      correction=None if correction is _NoValue else correction)
    _inexact_args(dtype, out)
    if correction is not _NoValue:
        if ddof != 0:
            raise ValueError("ddof and correction can't be provided simultaneously.")
        ddof = correction
    cnt = np.sum(~mask, axis, np.intp, None, True, where=where)
    if mean is not _NoValue:
        avg = mean
    else:
        avg = np.sum(arr, axis, dtype, None, True, where=where)
        if _new_nan(avg):
            _fp_invalid("reduce")
        avg = _divide_by_count(avg, cnt)
    # (the squared deviations made in place in the copy, which keeps the operand's layout, so the sum walks them as
    # NumPy's does)
    np.subtract(arr, avg, out=arr, casting="unsafe", where=where)
    if _new_nan(arr if where is True else np.where(where, arr, 0), avg):
        _fp_invalid("subtract")
    arr = _copyto(arr, 0, mask)
    if arr.dtype.kind == "c":
        was = np.isnan(arr)
        sqr = np.multiply(arr, arr.conj(), out=arr, where=where)
        if np.any(np.isnan(sqr) & ~was):
            _fp_invalid("multiply")
        sqr = sqr.real
    else:
        sqr = np.multiply(arr, arr, out=arr, where=where)
    var = _sum(sqr, axis, dtype, out, keepdims, where=where)
    if np.ndim(var) < cnt.ndim:
        cnt = cnt.squeeze(axis)
    dof = cnt - ddof
    var = _divide_by_count(var, dof)
    isbad = dof <= 0
    if np.any(isbad):
        _warn("Degrees of freedom <= 0 for slice.", 3)
        var = _copyto(var, np.nan, isbad)
    return var


def nanstd(a, axis=None, dtype=None, out=None, ddof=0, keepdims=False, *, where=True, mean=_NoValue,
           correction=_NoValue):
    # (the variance (into out if given), then its root there; a scalar's in its own type)
    return np._root(nanvar(a, axis, dtype, out, ddof, keepdims, where=where, mean=mean, correction=correction))


def _ureduce(a, func, keepdims, axis, out, **kw):
    # (NumPy's _ureduce: several axes moved last, in their order, and merged, the others kept in theirs; func reduces
    # one axis; the result written into out (at index 0 of each axis keepdims keeps) or given keepdims' dimensions)
    nd = a.ndim
    keepdims = _kd(keepdims)
    ix = Ellipsis
    if axis is not None:
        axis = np._normalize_axis_tuple(axis, nd)
        if keepdims and out is not None:
            ix = (Ellipsis,) + tuple(0 if i in axis else slice(None) for i in range(nd))
        if len(axis) == 1:
            ax = axis[0]
        else:
            keep = sorted(set(range(nd)) - set(axis))
            a = np.moveaxis(a, keep, list(range(len(keep))))
            a = a.reshape(a.shape[:len(keep)] + (-1,))
            ax = -1
    else:
        ax = None
        if keepdims and out is not None:
            ix = (Ellipsis,) + (0,) * nd
    r = func(a, ax, **kw)
    if out is not None:
        _store(out, ix, r)
        return out
    if keepdims:
        r = np.asarray(np.asarray(r)[(Ellipsis,) + tuple(None if axis is None or i in axis else slice(None)
                                                         for i in range(nd))])  # (a 0-d array stays one)
    return r


def _store(out, ix, r):
    # (out[...] = result, refused by assignment's rule and words when the result doesn't broadcast to out's shape)
    r, t = np.asarray(r), np.asarray(out[ix]).shape
    rs = r.shape
    while len(rs) > len(t) and rs[0] == 1:
        rs = rs[1:]  # (assignment drops the value's leading dimensions of 1)
    try:
        fits = len(rs) <= len(t) and np.broadcast_shapes(rs, t) == t
    except ValueError:
        fits = False
    if not fits:
        raise ValueError("could not broadcast input array from shape %s into shape %s"
                         % (np._shape_text(r.shape), np._shape_text(t)))
    out[ix] = r.reshape(rs)


def _remove_nan_1d(arr1d):
    # (NumPy's: the NaNs' places filled with the values after them from the end, the end cut off, so a partition then
    # sees NumPy's order (which of +0.0 and -0.0 it picks can depend on it); None for a slice of NaNs alone)
    c = np.isnan(arr1d)
    s = np.nonzero(c)[0]
    if s.size == arr1d.size:
        return None
    if s.size == 0:
        return arr1d
    arr1d = arr1d.copy()
    enonan = arr1d[-s.size:][~c[-s.size:]]
    arr1d[s[:enonan.size]] = enonan
    return arr1d[:-s.size]


def _nanmedian1d(arr1d):
    part = _remove_nan_1d(arr1d)
    if part is None:
        _warn("All-NaN slice encountered", 7)
        return arr1d[-1]  # (that NaN itself, a complex one's imaginary part with it)
    return np.median(part)


def _nanmedian_rows(a, axis):
    # (each slice along axis: NumPy's apply_along_axis of _nanmedian1d for a long axis (600 or more), else its
    # masked-array median (_nanmedian_small): the NaNs masked and sorted last, the middle one or two values added and
    # halved (an odd count's value added to itself), an all-NaN slice NaN, one warning for each)
    b = np.moveaxis(a, axis, -1)
    shp, n = b.shape[:-1], b.shape[-1]
    small = n < 600
    b = b.reshape(-1, n)
    nan = np.isnan(b)
    cnt = n - np.sum(nan, axis=1)
    s = np.sort(np.where(nan, np.inf, b), axis=1)
    rows = np.arange(b.shape[0])
    h = cnt // 2
    odd = cnt % 2 == 1
    lo, hi = s[rows, np.maximum(np.where(odd, h, h - 1), 0)], s[rows, np.minimum(h, n - 1)]
    # (the two summed as a reduction sums them, from its identity 0, so -0.0 alone gives 0.0; one value's mean is that
    # sum too)
    r = np.true_divide((lo + 0.0) + hi, 2.0)
    if not small:
        r = np.where(odd, hi + 0.0, r)
    empty = cnt == 0
    k = int(np.sum(empty))
    if k:
        r[empty] = np.nan if small else b[empty, -1]
        for _ in range(k):
            _warn("All-NaN slice encountered", 6)
    return r.reshape(shp)


def _nanmedian(a, axis):
    if axis is None or a.ndim == 1:
        return _nanmedian1d(a.ravel())
    return _nanmedian_rows(a, axis)


def nanmedian(a, axis=None, out=None, overwrite_input=False, keepdims=False):
    a = np.asanyarray(a)
    if a.size == 0:
        # (an empty array's is nanmean's, given the axis argument as it came)
        return nanmean(a, axis, out=out, keepdims=keepdims)
    if a.dtype.kind not in "fc":
        return np.median(a, axis, out, overwrite_input, _kd(keepdims))
    return _ureduce(a, _nanmedian, keepdims, axis, out)


def _nanquantile_1d(arr1d, q, method, weak_q, msg):
    part = _remove_nan_1d(arr1d)
    if part is None:
        _warn("All-NaN slice encountered", 8)
        return np.full(q.shape, np.nan, dtype=arr1d.dtype)[()]
    return np._quantile(part, q, weak_q, None, method, False, msg)


def _nanquantile_rows(a, axis, q, method, weak_q, msg):
    if axis is None or a.ndim == 1:
        return _nanquantile_1d(a.ravel(), q, method, weak_q, msg)
    # (NumPy's apply_along_axis: the first slice's result sets the dtype; q's dimensions then moved first)
    b = np.moveaxis(a, axis, -1)
    outer = b.shape[:-1]
    b = b.reshape(-1, b.shape[-1])
    res = None
    for i in range(b.shape[0]):
        v = np.asarray(_nanquantile_1d(b[i], q, method, weak_q, msg))
        if res is None:
            res = np.empty((b.shape[0],) + v.shape, v.dtype)
        res[i] = v
    res = res.reshape(outer + q.shape)
    if q.ndim:
        res = np.moveaxis(res, list(range(len(outer), res.ndim)), list(range(q.ndim)))
    return res if res.ndim else res[()]


def _nanquantile(a, q, weak_q, axis, out, method, keepdims, weights, msg):
    if weights is not None:
        if method != "inverted_cdf":
            raise ValueError("Only method 'inverted_cdf' supports weights. Got: %s." % (method,))
        raise NotImplementedError("weights= is not supported yet")
    if a.size == 0:
        return nanmean(a, axis, out=out, keepdims=keepdims)
    return _ureduce(a, _nanquantile_rows, keepdims, axis, out, q=q, method=method, weak_q=weak_q, msg=msg)


def nanpercentile(a, q, axis=None, out=None, overwrite_input=False, method="linear", keepdims=_NoValue, *,
                  weights=None):
    a = np.asanyarray(a)
    if a.dtype.kind == "c":
        raise TypeError("a must be an array of real numbers")
    weak_q = type(q) in (int, float)
    q = np.true_divide(np.asarray(q), 100)
    if not (np.all(0 <= q) and np.all(q <= 1)):
        raise ValueError("Percentiles must be in the range [0, 100]")
    return _nanquantile(a, q, weak_q, axis, out, method, keepdims, weights, "Percentiles must be in the range [0, 100]")


def nanquantile(a, q, axis=None, out=None, overwrite_input=False, method="linear", keepdims=_NoValue, *,
                weights=None):
    a = np.asanyarray(a)
    if a.dtype.kind == "c":
        raise TypeError("a must be an array of real numbers")
    weak_q = type(q) in (int, float)
    q = np.asanyarray(q)
    if not (np.all(0 <= q) and np.all(q <= 1)):
        raise ValueError("Quantiles must be in the range [0, 1]")
    return _nanquantile(a, q, weak_q, axis, out, method, keepdims, weights, "Quantiles must be in the range [0, 1]")
