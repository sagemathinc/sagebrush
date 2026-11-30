"""NumPy's NaN-ignoring functions (numpy/lib/_nanfunctions_impl.py and numpy/lib/_type_check_impl.py's nan_to_num,
BSD): ported step for step, so that values, dtypes, warnings and errors are NumPy's. numpy's own nansum etc. are thin
wrappers that load this module the first time one of them is called.

Not reproduced: the overflow warnings NumPy's ufuncs give on the way (Sagebrush's arithmetic sets no floating-point
flags; the 'invalid' ones these functions' own steps would raise are checked here instead), and results that depend
on how NumPy's compiled loops are built for the CPU: a complex64 product's fused multiply-adds (np.nanvar of complex64
data can differ from NumPy's in the last place), and the sign of a zero that maximum/minimum keep on a tie. Nor what
overwrite_input=True leaves in a writable input (NumPy: undefined, its partition's order): it is left unchanged here,
while a read-only one is refused where NumPy would write to it."""
import warnings
import numpy as np
from numpy import _NoValue


def _warn(msg, level=4):
    # (at the caller of numpy's wrapper: this function, the one here, the wrapper, then the caller)
    warnings.warn(msg, RuntimeWarning, stacklevel=level)


def _fp_invalid(op, flag="invalid"):
    # (NumPy's floating-point 'invalid' (or 'over') flag of a step here, under np.errstate's mode for it)
    mode = np.geterr()[flag]
    msg = ("invalid value" if flag == "invalid" else "overflow") + " encountered in " + op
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


def _runs_invalid(a, axis, where, dtype=None, out=None):
    # (add.reduce from a NaN seed: the iterator's inner loop, when it runs along reduced axes (those it can coalesce
    # with it too), is summed pairwise on its own and then added to the seed, so an invalid sum within one run still
    # raises the flag; a reduction whose inner loop is along a kept axis adds each element to the seed (NaN) itself.
    # With where=, NumPy's masked loop sums each stretch of kept elements within a run on its own: an element left out
    # ends one. Each stretch is summed here as such a run is, pairwise in the data's dtype: the stretches of one length
    # gathered as the rows of an array and summed along them. The sums are in the loop's dtype: dtype=, else the data's
    # and out's promoted)
    t = np.dtype(dtype) if dtype is not None else a.dtype if out is None else np.result_type(a.dtype, out.dtype)
    if t.kind not in "fc":
        return False
    cast = t != a.dtype
    if cast:  # (cast laid out as a is, as the sum has already given any warning)
        perm = sorted(range(a.ndim), key=lambda i: -abs(a.strides[i]))
        with np.errstate(all="ignore"), warnings.catch_warnings():
            warnings.simplefilter("ignore")
            a = a.transpose(perm).astype(t).transpose([perm.index(i) for i in range(a.ndim)])
    nd = a.ndim
    if nd == 0 or a.size == 0:
        return False
    red = set(range(nd)) if axis is None else set(np._normalize_axis_tuple(axis, nd))
    order = [i for i in np._iter_order(nd, [a.strides]) if a.shape[i] != 1]
    if not order or order[0] not in red:
        return False
    run = [order[0]]
    for prev, nxt in zip(order, order[1:]):
        if nxt not in red or a.strides[nxt] != a.strides[prev] * a.shape[prev]:
            break
        run.append(nxt)
    if where is True and not cast:
        return _new_nan(np.sum(a, axis=tuple(run)))
    perm = [i for i in range(nd) if i not in run] + run[::-1]
    x = a.transpose(perm).reshape(-1, int(np.prod([a.shape[i] for i in run])))
    m = np.broadcast_to(np.asarray(where, dtype=bool), a.shape).transpose(perm).reshape(x.shape)
    if cast and x.shape[1] > 8192:  # (a cast loop is buffered: each run is cut every 8192 elements, NumPy's bufsize)
        b = -(-x.shape[1] // 8192) * 8192
        x = np.concatenate([x, np.zeros((x.shape[0], b - x.shape[1]), x.dtype)], 1).reshape(-1, 8192)
        m = np.concatenate([m, np.zeros((m.shape[0], b - m.shape[1]), bool)], 1).reshape(-1, 8192)
    k, n = x.shape
    keep = np.zeros((k, n + 1), bool)  # (a False after each run ends the stretch there)
    keep[:, :n] = m
    vals = np.zeros((k, n + 1), x.dtype)
    vals[:, :n] = x
    keep, vals = keep.ravel(), vals.ravel()
    edge = np.diff(np.concatenate([np.zeros(1, np.int8), keep.astype(np.int8)]))
    start, end = np.nonzero(edge == 1)[0], np.nonzero(edge == -1)[0]
    size = end - start
    for s in np.unique(size):
        first = start[size == s]
        if _new_nan(np.sum(vals[first[:, None] + np.arange(s)], axis=1)):
            return True
    return False


def nan_to_num(x, copy=True, nan=0.0, posinf=None, neginf=None):
    if copy is not None and not copy and not isinstance(x, np.ndarray):  # (np.array's copy=False, a np.bool_ too)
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
            if type(v) is int and not -2**63 <= v < 2**63:
                v = float(v)  # (as NumPy converts a Python int past int64: 10**400's OverflowError)
            py = type(v) in (int, float)
            v = np.asarray(v)
            while v.ndim > d.ndim and v.shape[0] == 1:
                v = v[0]  # (assignment drops the value's leading dimensions of 1)
            if v.ndim > d.ndim or np.broadcast_shapes(v.shape, d.shape) != d.shape:
                raise ValueError("could not broadcast input array from shape %s into shape %s"
                                 % (np._shape_text(v.shape), np._shape_text(d.shape)))
            big = False
            if v.dtype.kind == "f" and v.dtype.itemsize > d.dtype.itemsize:
                # (np.copyto's cast of a finite value past d's range: the 'over' flag. A Python scalar is cast once,
                # first, whether or not any element takes it; a NumPy scalar (0-d) once, after the read-only check,
                # if any does; an array element by element, the flag after the copy, where one is used)
                with np.errstate(over="ignore", invalid="ignore"):
                    big = np.isfinite(v) & np.isinf(v.astype(d.dtype))
                big = bool(np.any(big if py else big & m))
                if big and v.ndim == 0:
                    if not py and not d.flags.writeable:
                        raise ValueError("assignment destination is read-only")
                    _fp_invalid("cast", "over")
                    big = False
            d[...] = np.where(m, v, d)
            if big:
                _fp_invalid("cast", "over")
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


def _str_initial(a, dtype, out, initial):
    # (a string initial converted as NumPy converts it into the loop's dtype: by Python's float, int or complex)
    if not isinstance(initial, (str, bytes)) or a.dtype.kind not in "biufc":
        return initial
    dt = np.dtype(dtype) if dtype is not None else a.dtype if out is None else np.result_type(a.dtype, out.dtype)
    if dt.kind == "b" and (dtype is not None or out is not None):
        return initial  # (a bool sum's or product's loop is int64's)
    conv = {"f": float, "c": complex}.get(dt.kind, int)
    if isinstance(initial, bytes):
        # (NumPy's: complex of the bytes decoded as UTF-8; float or int of the bytes themselves, which takes ASCII
        # alone, only its whitespace stripped)
        if conv is complex:
            return conv(initial.decode())
        bad = ValueError(("could not convert string to float: %r" if conv is float else
                          "invalid literal for int() with base 10: %r") % (initial,))
        if any(c >= 0x80 or 0x1c <= c <= 0x1f for c in initial):
            raise bad
        try:
            return conv(initial.decode("ascii"))
        except ValueError:
            raise bad from None
    return conv(initial)


def nansum(a, axis=None, dtype=None, out=None, keepdims=False, initial=_NoValue, where=True):
    a, mask = _replace_nan(a, 0)
    initial = _str_initial(a, dtype, out, initial)
    r = _sum(a, axis, dtype, out, _kd(keepdims), initial, where)
    if mask is not None and (_runs_invalid(a, axis, where, dtype, out) if _initial_nan(initial) else _new_nan(r)):
        _fp_invalid("reduce")
    return r


def nanprod(a, axis=None, dtype=None, out=None, keepdims=False, initial=_NoValue, where=True):
    a, mask = _replace_nan(a, 1, True)
    initial = _str_initial(a, dtype, out, initial)
    if dtype is None and out is not None and out.dtype.kind == "c" and a.dtype.kind in "biuf":
        # (into a complex out: NumPy's complex loop (the data's and out's dtypes promoted, so float64 data into a
        # complex64 out multiplies in complex128), from the identity 1+0j, so inf * -inf is nan+nanj)
        dtype = np.result_type(a.dtype, out.dtype)
    r = np.prod(a, axis, dtype, out, _kd(keepdims), initial, where)
    if mask is not None and not _initial_nan(initial) and _new_nan(r):
        _fp_invalid("reduce")
    return r


def _nancum(a, val, f, axis, dtype, out):
    a, mask = _replace_nan(a, val)
    cw = out is not None and dtype is not None and out.dtype.kind == "c" and np.dtype(dtype).kind != "c"
    was = out.copy() if cw else None
    r = f(a, axis=axis, dtype=dtype, out=out)
    if cw:
        # (a complex out read into a real loop: NumPy's cast of it, with its warning, once, after the arguments are
        # checked and before out is written: out as it was if the warning raises)
        try:
            warnings.warn("Casting complex values to real discards the imaginary part", np.exceptions.ComplexWarning, 4)
        except BaseException:
            out[...] = was
            raise
    # (an out of another dtype than the loop's (dtype's, else the operand's and out's promoted), float64's into float32
    # say, is written through a cast that drops the loop's flags: NumPy then raises nothing)
    lost = out is not None and (np.result_type(a.dtype, out.dtype) if dtype is None else np.dtype(dtype)) != out.dtype
    if mask is not None and not lost and _new_nan(r):
        _fp_invalid("accumulate")
    return r


def nancumsum(a, axis=None, dtype=None, out=None):
    return _nancum(a, 0, np.cumsum, axis, dtype, out)


def nancumprod(a, axis=None, dtype=None, out=None):
    return _nancum(a, 1, np.cumprod, axis, dtype, out)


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


def _root1(r):
    # (np.std's root of a bool, int8 or uint8 scalar variance: NumPy's sqrt in float16, then back to r's type. Taken in
    # float32 here: no root of 0..255 is within float16's rounding of the integer above it, so the truncation is the
    # same. A negative (wrapped) variance: NaN, flagged in sqrt and in the cast, which gives 0)
    if r < 0:
        _fp_invalid("sqrt")
        _fp_invalid("cast")
        return r.dtype.type(0)
    return r.dtype.type(np.sqrt(np.float32(r)))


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
            def merged(x):
                x = np.moveaxis(x, keep, list(range(len(keep))))
                return x.reshape(x.shape[:len(keep)] + (-1,))
            a = merged(a)
            if kw.get("weights") is not None:
                kw["weights"] = merged(kw["weights"])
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


def _remove_nan_1d(arr1d, second=None):
    # (NumPy's: the NaNs' places filled with the values after them from the end, the end cut off, so a partition then
    # sees NumPy's order (which of +0.0 and -0.0 it picks can depend on it); the weights, second, moved with them;
    # None for a slice of NaNs alone)
    c = np.isnan(arr1d)
    s = np.nonzero(c)[0]
    if s.size == arr1d.size:
        return None, None
    if s.size == 0:
        return arr1d, second
    parts = []
    for x in (arr1d, second):
        if x is not None:
            x = x.copy()
            enonan = x[-s.size:][~c[-s.size:]]
            x[s[:enonan.size]] = enonan
            x = x[:-s.size]
        parts.append(x)
    return parts[0], parts[1]


def _cdiv(tot, c):
    # (NumPy's complex division by c+0j (c > 0): (re + im*0)*(1/c), (im - re*0)*(1/c); a real one's true division)
    if tot.dtype.kind != "c":
        return np.true_divide(tot, np.asarray(c, dtype=tot.dtype))  # (a float32 median stays float32)
    scl = 1.0 / np.asarray(c, dtype=tot.real.dtype)
    re, im = tot.real, tot.imag
    r = np.empty(tot.shape, tot.dtype)
    r.real[...] = (re + im * 0.0) * scl
    r.imag[...] = (im - re * 0.0) * scl
    return r


def _median_mean(lo, hi, odd):
    # (np.median's mean of the middle value or two, slice by slice: the sum from the identity 0 (so -0.0 alone gives
    # 0.0), divided by the count 1 or 2 as a scalar; each slice's 'invalid' steps flagged in turn (np.median's warnings,
    # one slice's after another's))
    tot = np.where(odd, hi + 0.0, (lo + 0.0) + hi)
    r = _cdiv(tot, np.where(odd, 1.0, 2.0))
    sbad = np.isnan(tot) & ~np.isnan(lo) & ~np.isnan(hi)
    dbad = np.isnan(r) & ~np.isnan(tot)
    return r, sbad, dbad


def _nanmedian1d(arr1d):
    part = _remove_nan_1d(arr1d)[0]
    if part is None:
        _warn("All-NaN slice encountered", 7)
        return arr1d[-1]  # (that NaN itself, a complex one's imaginary part with it)
    s = np.sort(part)
    h = s.size // 2
    odd = s.size % 2 == 1
    r, sbad, dbad = _median_mean(s[h - 1 + odd:h + odd], s[h:h + 1], np.array([odd]))
    if sbad[0]:
        _fp_invalid("reduce")
    if dbad[0]:
        _fp_invalid("scalar divide")
    return r[0]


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
    rows = np.arange(b.shape[0])
    h = cnt // 2
    odd = cnt % 2 == 1
    li, hi_ = np.maximum(np.where(odd, h, h - 1), 0), np.minimum(h, n - 1)
    if small:
        # (the masked median: the NaNs as inf for the sort (a complex one inf+0j, which can sort before a value inf+2j);
        # a masked one picked is the dtype's minimum fill value, inf (inf+infj); the two summed from the identity 0,
        # then halved, a complex sum divided by 2+0j as NumPy's complex division does)
        order = np.argsort(np.where(nan, np.inf, b), axis=1, kind="stable")
        flat = (rows * n)[:, None] + order
        s, sm = b.ravel()[flat], nan.ravel()[flat]
        fill = complex(np.inf, np.inf) if b.dtype.kind == "c" else np.inf
        lo, hi = s[rows, li], s[rows, hi_]
        lo, hi = np.where(sm[rows, li], fill, lo), np.where(sm[rows, hi_], fill, hi)
        lo, hi = np.where(cnt == 0, 0, lo), np.where(cnt == 0, 0, hi)  # (a slice of NaNs alone: masked, sums 0)
        tot = (lo + 0.0) + hi
        if _new_nan(tot, lo, hi):
            _fp_invalid("reduce")
        if tot.dtype.kind == "c":
            re, im = tot.real, tot.imag
            r = np.empty(tot.shape, tot.dtype)
            r.real[...] = (re + im * 0.0) * 0.5
            r.imag[...] = (im - re * 0.0) * 0.5
            if _new_nan(r, tot):
                _fp_invalid("divide")
        else:
            r = np.true_divide(tot, 2.0)
    else:
        # (the NaNs sorted last: a complex one as inf+infj, which no value sorts after)
        s = np.sort(np.where(nan, complex(np.inf, np.inf) if b.dtype.kind == "c" else np.inf, b), axis=1)
        r, sbad, dbad = _median_mean(s[rows, li], s[rows, hi_], odd)
    empty = cnt == 0
    if np.any(empty):
        r[empty] = np.nan if small else b[empty, -1]
    if small:
        for _ in range(int(np.sum(empty))):
            _warn("All-NaN slice encountered", 6)
    else:
        # (apply_along_axis: each slice's warnings in turn)
        for i in range(b.shape[0]):
            if empty[i]:
                _warn("All-NaN slice encountered", 6)
            else:
                if sbad[i]:
                    _fp_invalid("reduce")
                if dbad[i]:
                    _fp_invalid("scalar divide")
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
    if overwrite_input:
        _read_only(a, axis, "median")
    if a.dtype.kind not in "fc":
        return np.median(a, axis, out, False, _kd(keepdims))
    return _ureduce(a, _nanmedian, keepdims, axis, out)


_TAKES = ("inverted_cdf", "closest_observation", "lower", "higher", "nearest")


def _lerp_flags(part, q, method, weak_q):
    # (NumPy's _lerp's 'invalid' steps over a slice's two neighbours a <= b and weight t, for every q at once:
    # b - a, (b - a) * t, a + that, (b - a) * (1 - t), and b - that where t >= 1/2; one flag for each step that made a
    # NaN, under np.errstate. Its operands are NumPy scalars for a 0-d q (a weak q's t a Python float))
    if part.dtype.kind != "f" or method in _TAKES or (method == "linear" and q.dtype.kind in "biu") or \
            not np.any(np.isinf(part)):
        return
    import math
    s = np.sort(part)
    n = s.size
    ops = [False] * 5
    for qq in q.ravel():
        v = np._quantile_virtual_index(method, n, qq)
        lo = int(math.floor(float(v)))
        if v >= n - 1:
            lo = hi = -1
        elif v < 0:
            lo = hi = 0
        else:
            hi = lo + 1
        t = float(v - lo)
        if method == "midpoint":
            t = 0.0 if v % 1 == 0 else 0.5
        elif method == "averaged_inverted_cdf":
            t = 0.5 if t == 0 else 1.0
        a, b = float(s[lo]), float(s[hi])
        d = b - a
        x, y = d * t, d * (1 - t)
        ops[0] |= math.isinf(a) and a == b
        ops[1] |= math.isinf(d) and t == 0
        ops[2] |= math.isinf(a) and a == -x
        ops[3] |= math.isinf(d) and 1 - t == 0
        ops[4] |= t >= 0.5 and math.isinf(b) and b == y
    q0 = q.ndim == 0
    mul = "scalar multiply" if q0 and weak_q else "multiply"
    for f, op in zip(ops, ("scalar subtract" if q0 else "subtract", mul, "add", mul, "subtract")):
        if f:
            _fp_invalid(op)


def _weighted_1d(arr, w, q):
    # (NumPy's inverted_cdf with weights: sorted (stably), the weights' cumulative sum in float64 over their total (in
    # q's float dtype), the first index where it reaches q, a leading 0 as -1 so a zero weight is never picked; a total
    # of 0, inf or NaN refused, after the division's 'invalid' flag)
    idx = np.argsort(arr, kind="stable")
    arr, w = arr[idx], w.reshape(-1)[idx]
    tot = np.cumsum(w, dtype=np.float64)
    with np.errstate(invalid="ignore", divide="ignore"):
        cdf = tot / tot[-1]
    if _new_nan(cdf, tot, tot[-1]):
        _fp_invalid("divide")
    if np.isnan(cdf[-1]):
        raise ValueError("Weights included NaN, inf or were all zero.")
    if q.dtype.kind == "f":
        cdf = cdf.astype(q.dtype)
    if cdf[0] == 0:
        cdf[cdf == 0] = -1
    r = np.empty(q.shape, arr.dtype)
    r[...] = arr[np.minimum(np.searchsorted(cdf, q, side="left"), arr.size - 1)]
    return r


def _nanquantile_1d(arr1d, q, method, weak_q, msg, weights=None):
    part, w = _remove_nan_1d(arr1d, weights)
    if part is None:
        _warn("All-NaN slice encountered", 8)
        return np.full(q.shape, np.nan, dtype=arr1d.dtype)[()]
    if weights is not None:
        return _weighted_1d(part, w, q)
    r = np._quantile(part, q, weak_q, None, method, False, msg)
    _lerp_flags(part, q, method, weak_q)
    return r


def _nanquantile_rows(a, axis, q, method, weak_q, msg, weights=None):
    if axis is None or a.ndim == 1:
        return _nanquantile_1d(a.ravel(), q, method, weak_q, msg, None if weights is None else weights.ravel())
    if weights is not None:
        # (NumPy's loop over the other axes, the weights indexed as they are, into an array of a's dtype)
        import itertools
        a, weights = np.moveaxis(a, axis, -1), np.moveaxis(weights, axis, -1)
        res = np.empty(q.shape + a.shape[:-1], a.dtype)
        for ii in itertools.product(*[range(k) for k in a.shape[:-1]]):
            res[(Ellipsis,) + ii] = _nanquantile_1d(a[ii], q, method, weak_q, msg, weights[ii])
        return res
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


def _read_only(a, axis, kind):
    # (overwrite_input=True on a read-only array: NumPy's refusal where it would write. _ureduce's reshape, or a slice
    # taken whole (axis None, or every axis) by ravel, copies an array it can't view (a transpose, say): the copy is
    # written then, with no refusal. Each slice of nanquantile's, of a long median axis, or the whole one: removing its
    # NaNs writes, a slice with none is partitioned (but not for weights), a slice of NaNs alone is left; a median along
    # a short axis (the masked median) always writes)
    if not isinstance(a, np.ndarray) or a.flags.writeable or a.size == 0:
        return
    nd = a.ndim
    axes = None if axis is None else np._normalize_axis_tuple(axis, nd)
    if axes is None or len(axes) == nd:
        b = a.ravel()
        if b.flags.writeable:
            return
        rows = [b]
    else:
        keep = [i for i in range(nd) if i not in axes]
        b = np.moveaxis(a, keep, list(range(len(keep))))
        if len(axes) > 1:
            b = b.reshape(b.shape[:len(keep)] + (-1,))
            if b.flags.writeable:
                return
        if kind == "median" and b.shape[-1] < 600:
            raise ValueError("assignment destination is read-only")
        import itertools
        rows = [b[ii] for ii in itertools.product(*[range(k) for k in b.shape[:-1]])]
    # (the slices before the refused one are reduced first: each of NaNs alone warns. A slice with no NaN is partitioned
    # in its ravel, a copy when it is not contiguous: written, no refusal)
    seen = 0
    for r in rows:
        c = np.isnan(r) if r.dtype.kind in "fc" else np.zeros(r.shape, bool)
        if c.all():
            seen += 1
            continue
        if c.any():
            msg = "assignment destination is read-only"
        elif kind != "weights" and not r.ravel().flags.writeable:
            msg = "partition array is read-only"
        else:
            continue
        for _ in range(seen):
            _warn("All-NaN slice encountered", 5 if kind == "median" else 6)
        raise ValueError(msg)


def _nanquantile(a, q, weak_q, axis, out, method, keepdims, weights, msg, overwrite_input):
    if weights is not None:
        if method != "inverted_cdf":
            raise ValueError("Only method 'inverted_cdf' supports weights. Got: %s." % (method,))
        if axis is not None:
            axis = np._normalize_axis_tuple(axis, a.ndim, argname="axis")
        w = np.asanyarray(weights)
        if a.shape != w.shape:
            # (NumPy's _weights_are_valid: weights along the given axes, set to broadcast along them)
            if axis is None:
                raise TypeError("Axis must be specified when shapes of a and weights differ.")
            if w.shape != tuple(a.shape[ax] for ax in axis):
                raise ValueError("Shape of weights must be consistent with shape of a along specified axis.")
            w = w.transpose(np.argsort(axis))
            w = w.reshape(tuple((k if ax in axis else 1) for ax, k in enumerate(a.shape)))
        if np.any(w < 0):
            raise ValueError("Weights must be non-negative.")
        weights = w
    if a.size == 0:
        return nanmean(a, axis, out=out, keepdims=keepdims)
    if overwrite_input:
        _read_only(a, axis, "quantile" if weights is None else "weights")
    return _ureduce(a, _nanquantile_rows, keepdims, axis, out, q=q, method=method, weak_q=weak_q, msg=msg,
                    weights=weights)


def nanpercentile(a, q, axis=None, out=None, overwrite_input=False, method="linear", keepdims=_NoValue, *,
                  weights=None):
    a = np.asanyarray(a)
    if a.dtype.kind == "c":
        raise TypeError("a must be an array of real numbers")
    weak_q = type(q) in (int, float)
    q = np.true_divide(np.asarray(q), 100)
    if not (np.all(0 <= q) and np.all(q <= 1)):
        raise ValueError("Percentiles must be in the range [0, 100]")
    return _nanquantile(a, q, weak_q, axis, out, method, keepdims, weights, "Percentiles must be in the range [0, 100]",
                        overwrite_input)


def nanquantile(a, q, axis=None, out=None, overwrite_input=False, method="linear", keepdims=_NoValue, *,
                weights=None):
    a = np.asanyarray(a)
    if a.dtype.kind == "c":
        raise TypeError("a must be an array of real numbers")
    weak_q = type(q) in (int, float)
    q = np.asanyarray(q)
    if not (np.all(0 <= q) and np.all(q <= 1)):
        raise ValueError("Quantiles must be in the range [0, 1]")
    return _nanquantile(a, q, weak_q, axis, out, method, keepdims, weights, "Quantiles must be in the range [0, 1]",
                        overwrite_input)
