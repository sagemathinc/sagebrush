"""numpy's functions that skip NaNs, and nan_to_num. numpy.__getattr__ imports this module at the first use of one of
them (numpy._on_demand's way); they are numpy's own (their __module__ is "numpy") and read its names at each call."""
import numpy as np


def _nan_mask(a):
    # (where an array's NaNs are, an object's being what isn't equal to itself; None for a dtype that has none)
    if a.dtype.kind == "O":
        return np.array([np._builtins.bool(x != x) for x in a.ravel().tolist()], dtype=np.bool_).reshape(a.shape)
    return np.isnan(a) if a.dtype.kind in "fc" else None


def _replace_nan(a, value):
    # (NumPy's: a float, complex or object array copied with value at each NaN, and where its NaNs were; any other as
    # it is, with no mask)
    a = np.asarray(a)
    mask = _nan_mask(a)
    if mask is None:
        return a, None
    # (the copy keeps the operand's layout (order K), which the masked sums over it walk)
    order = np._iter_order(a.ndim, [a.strides])[::-1]
    back = [order.index(i) for i in range(a.ndim)]
    return np.where(mask.transpose(order), value, a.transpose(order)).astype(a.dtype).transpose(back), mask


def _over(total, n):
    # (a sum over its count; a sum of objects may be a Python number)
    if not isinstance(total, (np.ndarray, np.generic)):
        with np.errstate(all="ignore"):
            return total / n
    return (np._divided_quietly if np._fp_watch else np._divided)(total, n)


def _inexact_args(dtype, out):
    # (NumPy's nanmean/nanvar refusals for a float or complex operand)
    if dtype is not None and np._np_dtype(dtype).kind not in "fc":
        raise TypeError("If a is inexact, then dtype must be inexact")
    if out is not None and out.dtype.kind not in "fc":
        raise TypeError("If a is inexact, then out must be inexact")


def nansum(a, axis=None, dtype=None, out=None, keepdims=False, initial=np._NoValue, where=True):
    np._high_out(out)
    if out is not None:
        # (NumPy's np.sum into out is add.reduce's: in the loop the input's and out's dtypes convert to)
        return np.add.reduce(_replace_nan(a, 0)[0], axis, dtype, out, keepdims, initial, where)
    return np._sum0(_replace_nan(a, 0)[0], axis, dtype, out, keepdims, initial, where)


def nanprod(a, axis=None, dtype=None, out=None, keepdims=False, initial=np._NoValue, where=True):
    return np._prod0(_replace_nan(a, 1)[0], axis, dtype, out, keepdims, initial, where)


def _nan_minmax(a, axis, out, keepdims, initial, where, is_max):
    # (NumPy's nanmax/nanmin reduce with fmax/fmin, the names in their errors; a where mask needs initial first)
    # (the runtime's first-wins fold skips a NaN element itself; only a complex array is filled first)
    name = "fmax" if is_max else "fmin"
    given_array = isinstance(a, np.ndarray)
    if given_array:
        where = np._where_once(where)
    if given_array and a.dtype.kind != "O":
        out = None if out is None else np._one_out(out)  # (fmax's reduce takes out= by keyword: a tuple of one too)
    else:
        np._high_out(out)  # (anything else goes to amax's, which refuses a tuple, B74)
    a = np.asarray(a)  # (converted once, after the branch on what was given, as sum's)
    if a.dtype.kind == "O":
        # (objects: the NaNs out of the way, and NaN where there was nothing else)
        a, mask = _replace_nan(a, -np.inf if is_max else np.inf)
        r = (np.amax if is_max else np.amin)(a, axis, out, keepdims, initial, where)
        bad = np._all0(mask, axis=axis, keepdims=keepdims) if mask.size else False
        if np._any0(bad):
            import warnings
            warnings.warn("All-NaN axis encountered", RuntimeWarning, stacklevel=4)
            if not isinstance(r, np.ndarray):
                return np.nan
            r[...] = np.where(bad, np.nan, r)
        return r
    if not given_array:
        where = np._where_once(where)  # (anything but an array converted before its mask, as NumPy's, #3941)
    if out is not None and initial is not None and not np._backwards(a):
        # (into out from initial: fmax's or fmin's reduce, its loop resolved from out's dtype, B74)
        np._FOLD.append("fold")
        try:
            return (np.fmax if is_max else np.fmin).reduce(a, axis, None, out, keepdims, initial, where)
        finally:
            np._FOLD.pop()
    out = np._reduction_out(name, a, axis, keepdims, out, where)
    if where is not True:
        np._where_mask(a, where, axis)  # (checked first, as NumPy's reductions check it, #2088)
    if initial is None and where is not True:
        raise ValueError("reduction operation '%s' does not have an identity, so to use a where mask one has to "
                         "specify 'initial'" % name)
    a = np.asarray(a)
    # (a complex array's NaNs are skipped by the runtime's complex fold too, so an all-NaN slice stays NaN)
    if initial is None:
        if a.size == 0 and np._count(a, axis) == 0:
            raise ValueError("zero-size array to reduction operation %s which has no identity" % name)
        if out is not None:
            r = np._into_two_steps(a, axis, out, keepdims, is_max, True)
            if r is not None:
                return r
        r = (np._np.amax if is_max else np._np.amin)(np._in_loop(a, out), axis, keepdims, None, True, np._out_like(a, axis, keepdims, out))
        return r if out is None else np._out(r, out, "reduce")
    return np._out(np._minmax(a, axis, keepdims, initial, where, is_max, True, model=np._out_like(a, axis, keepdims, out)), out, "reduce")


def nanmax(a, axis=None, out=None, keepdims=False, initial=None, where=True):
    return _nan_minmax(a, axis, out, keepdims, initial, where, True)


def nanmin(a, axis=None, out=None, keepdims=False, initial=None, where=True):
    return _nan_minmax(a, axis, out, keepdims, initial, where, False)


def nanmean(a, axis=None, dtype=None, out=None, keepdims=False, *, where=True):
    # (as NumPy's: no NaN to skip in another dtype, its mean; otherwise the NaNs as 0, the others (kept by where=,
    # #2088) counted (intp) and summed (into out if given), and the sum divided there)
    arr, isn = _replace_nan(a, 0)
    if isn is None:
        return np._mean0(arr, axis, dtype, out, keepdims, where=where)
    _inexact_args(dtype, out)
    n = np._sum0(~isn, axis, np.intp, None, keepdims, where=where)
    # (into out as NumPy's sum into out, add.reduce: in the loop the input's and out's dtypes convert to)
    tot = np.add.reduce(arr, axis, dtype, out, keepdims, where=where) if out is not None else \
        np._sum0(arr, axis, dtype, None, keepdims, where=where)
    return _over(tot, n)


def nanvar(a, axis=None, dtype=None, out=None, ddof=0, keepdims=False, *, where=True, mean=np._NoValue,
           correction=np._NoValue):
    # (as NumPy's: no NaN to skip in another dtype, its var; otherwise the NaNs as 0, the others (kept by where=,
    # #2088) counted, their mean (unless given), each deviation from it in the operand's dtype (a NaN's 0), the kept
    # ones' squares summed (into out if given) and divided by the count less ddof: NaN where that is not above 0)
    a = np.asarray(a)  # (converted once: an array-like's __array__ called once, as by NumPy; its layout read below)
    arr, isn = _replace_nan(a, 0)
    if isn is None:
        return np._var0(arr, axis, dtype, out, ddof, keepdims, where=where, mean=None if mean is np._NoValue else mean,
                   correction=None if correction is np._NoValue else correction)
    _inexact_args(dtype, out)
    if correction is not np._NoValue:
        if ddof != 0:
            raise ValueError("ddof and correction can't be provided simultaneously.")
        ddof = correction
    n = np._sum0(~isn, axis, np.intp, None, True, where=where)
    avg = _over(np._sum0(arr, axis, dtype, None, True, where=where), n) if mean is np._NoValue else mean
    # (NumPy's copy of the operand keeps its layout (order K), and the deviations and squares are made in it: computed
    # here in that order, so that the masked sum walks them as NumPy's does)
    order = np._iter_order(arr.ndim, [np.asarray(a).strides])[::-1]
    back = [order.index(i) for i in range(arr.ndim)]
    # (a given Python number stays a weak scalar in the subtraction)
    weak = type(avg) in (int, float, complex)
    x = np.asarray(arr.transpose(order) - (avg if weak else np.broadcast_to(avg, arr.shape).transpose(order))).astype(arr.dtype)
    x = np._np.where3(isn.transpose(order), np.zeros((), x.dtype), x)  # (the parameter where hides the function)
    # Keep the component dtype and axes when the product is a complex scalar.
    x = (np.asarray(x * x.conj()).real if x.dtype.kind == "c" else x * x).transpose(back)
    r = np.add.reduce(x, axis, dtype, out, keepdims, where=where) if out is not None else \
        np._sum0(x, axis, dtype, None, keepdims, where=where)
    if np.ndim(r) < n.ndim:
        n = n.squeeze(axis)
        n = n[()] if n.ndim == 0 else n
    dof = n - ddof
    r = _over(r, dof)
    bad = dof <= 0
    if np._builtins.bool(np._any0(bad)):
        if isinstance(r, np.ndarray):
            r[...] = np._np.where3(bad, np.nan, r)  # (a 0-d out too, which a boolean index doesn't take)
        else:
            r = r.dtype.type(np.nan) if isinstance(r, np.generic) else np.nan
    return r


def nanstd(a, axis=None, dtype=None, out=None, ddof=0, keepdims=False, *, where=True, mean=np._NoValue,
           correction=np._NoValue):
    # (the variance (into out if given), then its root there, as NumPy's)
    return np._root(nanvar(a, axis, dtype, out, ddof, keepdims, where=where, mean=mean, correction=correction))


def _median_kept(v):
    bad = _nan_mask(v)
    return np.median(v if bad is None else v[~bad])


def nanmedian(a, axis=None, out=None, overwrite_input=False, keepdims=False):
    a = np.asarray(a)
    if a.size == 0:
        # (NumPy's: an empty array's is nanmean's, given the axis argument as it came)
        return nanmean(a, axis, out=out, keepdims=keepdims)
    # (the axes as NumPy's _ureduce reads them, once (an iterator is used up), as median's: one or several, moved last
    # and taken as one)
    axes = axis = None if axis is None else np._normalize_axis_tuple(axis, a.ndim)
    ix = Ellipsis if out is None else np._keepdims_out_index(out, a.ndim, axis, keepdims)
    if axis is None:
        r = _median_kept(a.ravel())
    else:
        r = np.apply_along_axis(_median_kept, -1, np._axes_last(a, axes))
    if out is not None:
        # (as NumPy writes it, out[...] = result, refused by assignment's own rule and words when the result doesn't
        # broadcast to out's shape)
        r, t = np.asarray(r), np.asarray(out[ix]).shape
        rs = r.shape
        while len(rs) > len(t) and rs[0] == 1:
            rs = rs[1:]  # (assignment drops the value's leading dimensions of 1)
        try:
            fits = len(rs) <= len(t) and np.broadcast_shapes(rs, t) == t
        except ValueError:
            fits = False
        if not fits:
            raise ValueError("could not broadcast input array from shape %s into shape %s" % (np._shape_text(r.shape), np._shape_text(t)))
        out[ix] = r.reshape(rs)
        return out
    if keepdims:
        r = np.asarray(r).reshape((1,) * a.ndim) if axis is None else np.expand_dims(r, axes)
    r = np.asarray(r)
    return r if r.ndim else r[()]


def nan_to_num(x, copy=True, nan=0.0, posinf=None, neginf=None):
    x = np.array(x, copy=copy)
    if x.dtype.kind in "fc":
        big = np.finfo(x.dtype)
        for d in (x.real, x.imag) if x.dtype.kind == "c" else (x,):
            # (the three masks first: a replacement may be a NaN or an infinity)
            masks = np.isnan(d), np.isposinf(d), np.isneginf(d)
            for v, m in zip((nan, big.max if posinf is None else posinf, big.min if neginf is None else neginf), masks):
                np.copyto(d, v, where=m)
    return x[()] if x.ndim == 0 else x


def _nanarg(find, fill, a, axis, out, keepdims):
    a, mask = _replace_nan(a, fill)
    if mask is not None and mask.size and np._any0(np._all0(mask, axis=axis)):
        raise ValueError("All-NaN slice encountered")
    return find(a, axis=axis, out=out, keepdims=keepdims)


def nanargmax(a, axis=None, out=None, *, keepdims=np._NoValue):
    return _nanarg(np.argmax, -np.inf, a, axis, out, keepdims)


def nanargmin(a, axis=None, out=None, *, keepdims=np._NoValue):
    return _nanarg(np.argmin, np.inf, a, axis, out, keepdims)


def nancumsum(a, axis=None, dtype=None, out=None):
    return np.cumsum(_replace_nan(a, 0)[0], axis=axis, dtype=dtype, out=out)


def nancumprod(a, axis=None, dtype=None, out=None):
    return np.cumprod(_replace_nan(a, 1)[0], axis=axis, dtype=dtype, out=out)


def _all_nan(level):
    import warnings
    warnings.warn("All-NaN slice encountered", RuntimeWarning, stacklevel=level)


def _weighted(v, w, q):
    # (method "inverted_cdf" with weights: the first value, sorted, at which the weights' running sum reaches q of the
    # whole; a leading weight of 0 is never reached)
    order = np.argsort(v, kind="stable")
    v, total = v[order], np.cumsum(w[order], dtype=np.float64)
    with np.errstate(all="ignore"):
        part = total / total[-1]
    if np.isnan(part[-1]):
        raise ValueError("Weights included NaN, inf or were all zero.")
    if q.dtype.kind == "f":
        part = part.astype(q.dtype)
    if part[0] == 0:
        part[part == 0] = -1
    return v[np.minimum(np.searchsorted(part, q), v.size - 1)]


def _nanquantile(a, q, weak, axis, out, method, keepdims, weights):
    a = np.asanyarray(a)
    if a.dtype.kind in "cU":
        raise TypeError("a must be an array of real numbers")
    if weights is not None:
        if method != "inverted_cdf":
            raise ValueError("Only method 'inverted_cdf' supports weights. Got: %s." % (method,))
        w = np.asanyarray(weights)
        axis = None if axis is None else np._normalize_axis_tuple(axis, a.ndim, argname="axis")
        if w.shape != a.shape:
            if axis is None:
                raise TypeError("Axis must be specified when shapes of a and weights differ.")
            if w.shape != tuple(a.shape[k] for k in axis):
                raise ValueError("Shape of weights must be consistent with shape of a along specified axis.")
            w = w.transpose(np.argsort(axis)).reshape([n if k in axis else 1 for k, n in enumerate(a.shape)])
        if np._any0(w < 0):
            raise ValueError("Weights must be non-negative.")
        weights = np.broadcast_to(w, a.shape)
    if a.size == 0:
        return nanmean(a, axis, out=out, keepdims=keepdims is not np._NoValue and keepdims)
    axes = tuple(range(a.ndim)) if axis is None else np._normalize_axis_tuple(axis, a.ndim)
    rest = [k for k in range(a.ndim) if k not in axes]
    def rows(x):
        return x.transpose(rest + list(axes)).reshape([-1, np._builtins.max(1, int(np.prod([a.shape[k] for k in axes])))])
    x, w = rows(a), None if weights is None else rows(weights)
    bad = _nan_mask(x)
    if bad is None:
        bad = np.zeros(x.shape, bool)
    res = []
    for i in range(x.shape[0]):
        keep = ~bad[i]
        if not keep.any():
            _all_nan(4)
            res.append(np.full(q.shape, np.nan, dtype=x.dtype))
        elif w is not None:
            res.append(np.asarray(_weighted(x[i][keep], w[i][keep], q)))
        else:
            v = np._quantile(x[i][keep], q, weak, None, method, False, "")
            if x.dtype.kind == "O":
                v = np.array([e.item() if isinstance(e, np.ndarray) else e for e in ([v] if q.ndim == 0 else np.asarray(v).ravel().tolist())], object).reshape(q.shape)
            res.append(np.asarray(v))
    r = np.stack(res, axis=-1) if len(res) > 1 or rest else res[0]
    kept = tuple(1 if k in axes else n for k, n in enumerate(a.shape))
    keepdims = keepdims is not np._NoValue and keepdims
    if out is not None:
        # (NumPy's: out indexed with 0 at each axis kept, so that its other elements there stay)
        out[np._keepdims_out_index(out, a.ndim, None if axis is None else axes, keepdims)] = r.reshape(
            q.shape + tuple(a.shape[k] for k in rest))
        return out
    r = r.reshape(q.shape + (kept if keepdims else tuple(a.shape[k] for k in rest)))
    return r if r.ndim or keepdims or (weights is not None and not bad.all()) else r[()]  # (NumPy's: weighted, a 0-d array)


def nanquantile(a, q, axis=None, out=None, overwrite_input=False, method="linear", keepdims=np._NoValue, *, weights=None):
    weak, q = type(q) in (int, float), np.asanyarray(q)
    if not (np._all0(0 <= q) and np._all0(q <= 1)):
        raise ValueError("Quantiles must be in the range [0, 1]")
    return _nanquantile(a, q, weak, axis, out, method, keepdims, weights)


def nanpercentile(a, q, axis=None, out=None, overwrite_input=False, method="linear", keepdims=np._NoValue, *, weights=None):
    weak, q = type(q) in (int, float), np.true_divide(np.asarray(q), 100)
    if not (np._all0(0 <= q) and np._all0(q <= 1)):
        raise ValueError("Percentiles must be in the range [0, 100]")
    return _nanquantile(a, q, weak, axis, out, method, keepdims, weights)


# (each NumPy's own, and one that keeps a numpy.matrix a matrix, as numpy's end makes its others)
for _n in ("nanargmax", "nanargmin", "nanmax", "nanmean", "nanmedian", "nanmin", "nanpercentile", "nanprod", "nanquantile", "nanstd",
           "nansum", "nanvar", "nan_to_num", "nancumprod", "nancumsum"):
    _f = globals()[_n]
    _f.__module__ = "numpy"
    globals()[_n] = np._keeps_matrix(_f, first=True) if _n in ("nan_to_num", "nancumprod", "nancumsum") else np._keeps_matrix(
        _f, lambda r, args, kw: np._as_matrix(np.asarray(r) if isinstance(np._argument(args, kw, 2, "axis"), tuple) else r),
        first=True) if _n in ("nanpercentile", "nanquantile") else np._keeps_matrix(_f, np._along(1, None))
del _n, _f
