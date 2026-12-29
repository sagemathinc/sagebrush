"""numpy's creation functions beyond their usual calls: np.arange, np.linspace and np.logspace over NumPy scalars, arrays
and objects such as a Fraction, np.array's ndmax=, np.eye in Fortran order. numpy imports this module at the first such
call, so that a start of numpy loads none of its code. It reads numpy's names at each call."""
import math as _math
import warnings as _warnings

import numpy as np
from _pyjs_types import stands_for_c as _stands_for_c
from numpy import _builtins, _np, _operator, asarray, empty, generic, ndarray

_dtype = np.dtype
_OBJECT = _dtype(object)


# ------------------------------------------------------------------ arithmetic of objects

def _operand(x, other):
    # (an operand as NumPy's object arithmetic meets it beside an object such as a Fraction: a 0-d array its NumPy
    # scalar; a NumPy float or complex scalar other than float64 and complex128 a Python float or complex, as the
    # object's own arithmetic receives it (Fraction(1, 10) + np.float32(0.1) is the Python float 0.20000000149011612))
    if isinstance(x, ndarray) and x.ndim == 0:
        x = x[()]
    if isinstance(x, generic) and np._arange_object(other) and x.dtype.kind in "fc" and x.dtype not in (np.float64, np.complex128):
        return complex(x) if x.dtype.kind == "c" else float(x)
    return x


def _unboxed(r):
    return r[()] if isinstance(r, ndarray) and r.ndim == 0 else r


def _sub(a, b):
    return _unboxed(_operand(a, b) - _operand(b, a))


def _add(a, b):
    return _unboxed(_operand(a, b) + _operand(b, a))


def _div(a, b):
    return _unboxed(_operand(a, b) / _operand(b, a))


# ------------------------------------------------------------------ arange

# (the integer types whose arithmetic is a Python int's while no value leaves the type; not uint64, which makes a
# float64 range)
_BOUNDS = {t: (int(np.iinfo(t).min), int(np.iinfo(t).max))
           for t in (np.int8, np.uint8, np.int16, np.uint16, np.int32, np.uint32, np.int64)}


def _as_ints(start, stop, step):
    # (the operands as Python ints, if they are NumPy or Python integers and nothing in NumPy's length wraps: the
    # span, the step, start + step; else None)
    lo, hi, v = -2 ** 63, 2 ** 63 - 1, []
    for x in (start, stop, step):
        t = type(x)
        if t is ndarray and x.ndim == 0:
            t = x.dtype.type
        if t is not int:
            b = _BOUNDS.get(t)
            if b is None:
                return None
            lo, hi = _builtins.max(lo, b[0]), _builtins.min(hi, b[1])
            x = int(x)
        v.append(x)
    a, b, s = v
    if s and lo <= a <= hi and lo <= b <= hi and lo <= s <= hi and lo <= b - a <= hi and lo <= a + s <= hi:
        return v
    return None


def _in_doubles(x):
    # (a number that computes in doubles: a Python one, an np.float64, one of Sage's)
    t = type(x)
    if t in (float, _builtins.bool, np.float64):
        return True
    if x is None or isinstance(x, (generic, ndarray, list, tuple, str, bytes, complex)):
        return False
    return -2 ** 63 <= x < 2 ** 63 if isinstance(x, int) else not np._arange_object(x)


def _is_number(x):
    # (a number, an array of numbers among them: no object, text or sequence)
    if isinstance(x, (int, float)):
        return True
    if isinstance(x, (ndarray, generic)):
        return x.dtype.kind not in "OUS"
    return not (x is None or isinstance(x, (str, bytes, list, tuple)) or np._arange_object(x))


def _has_axes(x):
    return isinstance(x, ndarray) and x.ndim > 0


def _is_complex(x):
    return isinstance(x, complex) or isinstance(x, (generic, ndarray)) and x.dtype.kind == "c"


def _range_type(operands):
    # (the numbers' common type with int64; an object's is object)
    r = np.int64
    for x in operands:
        if np._arange_object(x) or isinstance(x, (list, tuple)) or x is None:
            return _dtype(object)
        if type(x) is int:
            t = np.int64 if -2 ** 63 <= x < 2 ** 63 else np.uint64 if 0 <= x < 2 ** 64 else object
        else:
            t = x.dtype if isinstance(x, (generic, ndarray)) else asarray(x).dtype
        r = np.result_type(r, t)
    if r.kind in "US":
        raise TypeError("arange() not supported for inputs with DType %s." % type(r))
    return _dtype(r)


def _length(start, stop, step, cplx, warned):
    # (NumPy's _calc_length: ceil((stop - start) / step) in the operands' own arithmetic, wrapping in a narrow or
    # unsigned type, so arange(np.uint8(3), np.uint8(1), -1) is empty; and the second sample, start + step; its
    # warnings are added to warned)
    span = _sub(stop, start)
    if not np._fp_watch and isinstance(span, np.integer) and span.dtype.itemsize < 8 and int(span) != int(stop) - int(start):
        warned.append(("scalar subtract", {"over": True}))
    nonzero = _builtins.bool(span != 0)
    if isinstance(step, (generic, ndarray)):
        divides = np.ndim(step) == 0 and step.dtype.kind in "iuf" and (step.dtype == np.float64 or not np._arange_object(span))
    else:
        divides = isinstance(span, generic) and isinstance(step, (int, float))
    if divides and not isinstance(span, ndarray) and step == 0:
        # (a NumPy zero divides to an infinity, or for no span to nan, with its warning)
        warned.append(("scalar divide", {"divide": nonzero, "invalid": not nonzero}))
        return None, None, "Maximum allowed size exceeded" if nonzero else "arange: cannot compute length"
    q = _div(span, step)
    if _is_complex(q):
        if type(q) is complex:
            raise TypeError("must be real number, not complex")
        # (a NumPy complex number by float(): its real part)
        warned.append(None)
        q = q.real
    zero = _builtins.bool(q == 0)
    v = float(q)
    if zero and nonzero:
        # (a quotient that underflows from a nonzero span: 1 element, or 0 if negative)
        n = 0 if _math.copysign(1.0, v) < 0 else 1
    elif v != v:
        return None, None, "arange: cannot compute length"
    else:
        n = _math.ceil(v) if _math.isfinite(v) else v
        if not -2 ** 63 <= n < 2 ** 63:
            return None, None, "Maximum allowed size exceeded"
    if n <= 0:
        return 0, None, None
    second = None
    try:
        second = _add(start, step)
    except NotImplementedError:
        # (a value no array holds here: refused only if it is an element)
        if n > 1:
            raise
    if not np._fp_watch and isinstance(second, np.integer) and int(second) != int(start) + int(step):
        warned.append(("scalar add", {"over": True}))
    return n, second, None


def _own_array(x):
    return not isinstance(x, (int, float, complex, generic, ndarray)) and hasattr(type(x), "__array__") and np._arange_object(x)


@_stands_for_c
def arange(start, stop, step, dtype, device=None, like=None):
    """np.arange of operands that are not all plain Python numbers, as NumPy's PyArray_ArangeObj: the length ceil((stop -
    start) / step) in the operands' own arithmetic; of numbers their common type with int64, of objects dtype object,
    unless given; the first two samples start and start + step, set as items; the rest as NumPy's fill: an object
    array's by repeated addition of delta = second - start, another dtype's as start + i * delta in it."""
    if step is None:
        step = 1
    if stop is None:
        stop, start = start, 0
    # (a DType class is object here, as np.dtype reads it)
    dt = None if dtype is None else dtype if isinstance(dtype, type) else np._array_dtype(dtype)
    if dt is not None:
        dt = _dtype(dt)
    elif _builtins.any(_own_array(x) for x in (start, stop, step)):
        # (an object that makes an array of itself, as a quantity with a unit: that array says its dtype alone)
        dt = _range_type(tuple(asarray(x) if _own_array(x) else x for x in (start, stop, step)))
    elif np._arange_object(start) or _np.object_int(start) or _np.object_int(stop) or _np.object_int(step):
        dt = _OBJECT
    if device is not None or like is not None:
        np._check_device(device)
        np._check_like(like)
    # (ints no double holds, into a float dtype: below, their span and second sample exact)
    wide = dt is not None and dt.kind in "fc" and _builtins.any(isinstance(x, int) and not -2 ** 52 <= x <= 2 ** 52
                                                               for x in (start, stop, step))
    objects = dt is not None and dt.kind == "O"
    v = None if wide or objects else _as_ints(start, stop, step)
    if v is not None and not (isinstance(start, ndarray) and dt is not None and dt.kind in "iu"
                              and not np.iinfo(dt).min <= v[0] <= np.iinfo(dt).max):
        return _np.arange(v[0], v[1], v[2], dt)
    if not wide and not objects and _in_doubles(start) and _in_doubles(stop) and _in_doubles(step) and step != 0:
        return _np.arange(start, stop, step, dt)
    numbers = _is_number(start) and _is_number(stop) and _is_number(step)
    if numbers and not objects and (_is_complex(start) or _is_complex(stop) or _is_complex(step)):
        return _np.arange(start, stop, step, dt)
    if not numbers and (_has_axes(start) or _has_axes(stop) or _has_axes(step)):
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
    if dt is None:
        dt = _range_type((start, stop, step))
    elif dt.kind in "US":
        raise TypeError("arange() not supported for inputs with DType %s." % type(dt))
    warned = []
    try:
        n, second, refused = _length(start, stop, step, dt.kind == "c", warned)
    except OverflowError:
        # (a quotient past a double's range, as Fraction(10**400), or an operand past another's type, as -1 beside
        # np.uint64(3): NumPy's size error, of either sign)
        n, second, refused = None, None, "Maximum allowed size exceeded"
    for w in warned:
        if w is None:
            _warnings.warn("Casting complex values to real discards the imaginary part", np.exceptions.ComplexWarning, stacklevel=3)
        else:
            np._fp_report(w[0], **w[1])
    if refused is not None:
        raise ValueError(refused) from None
    if n == 0:
        return empty(0, dt)
    if dt.kind == "b" and n > 2:
        raise TypeError("arange() is only supported for booleans when the result has at most length 2.")
    out = empty(n, dt)
    if dt.kind in "iu":
        # (the samples set by int(), checked; an array without dimensions is cast, wrapping)
        # (one that makes an array of itself, by its own int())
        start = start if isinstance(start, ndarray) else int(start)
        second = second if second is None or isinstance(second, ndarray) else int(second)
    # (a float dtype's item read once, by float(), as NumPy's setitem reads it)
    out[0] = float(start) if dt.kind == "f" and not _own_array(start) else start
    if n > 1:
        out[1] = float(second) if dt.kind == "f" and not _own_array(second) else second
    if n > 2:
        if dt.kind == "O":
            delta = _sub(second, start)
            cur = _add(start, delta)
            if isinstance(delta, (generic, ndarray)) or isinstance(cur, (generic, ndarray)):
                for i in range(2, n):
                    cur = _add(cur, delta)
                    out[i] = cur
            else:
                for i in range(2, n):
                    cur = cur + delta
                    out[i] = cur
        elif dt.kind == "u" and dt.itemsize == 8 and 0 <= int(out[0]) + (n - 1) * (int(out[1]) - int(out[0])) < 2 ** 53:
            # (a falling range: its negative delta wrapped is past the integers held here)
            lo, d = int(out[0]), int(out[1]) - int(out[0])
            out[2:] = lo + _np.arange(2, n) * d
        else:
            delta = out[1:2] - out[0:1]
            # (the indices in dt itself when it holds them all exactly, so a narrow output, as uint8, needs no int64
            # temporary; otherwise int64 ones cast to dt, wrapping as NumPy's fill does)
            bits = {2: 11, 4: 24}.get(dt.itemsize // (2 if dt.kind == "c" else 1), 53)
            exact = np.iinfo(dt).max if dt.kind in "iu" else 2 ** bits
            idx = _np.arange(2, n, 1, dt) if n - 1 <= exact else _np.arange(2, n).astype(dt)
            out[2:] = out[0:1] + idx * delta
    return out


# ------------------------------------------------------------------ linspace, logspace

def _object_array(values, shape):
    r = empty(len(values), object)
    for i, v in enumerate(values):
        r[i] = v
    return r if shape == r.shape else _np._own(r.reshape(shape), True)


def linspace(start, stop, num, endpoint, dtype, axis):
    """np.linspace of endpoints that make an object array, a Fraction or a Decimal: NumPy's linspace step for step
    (numpy/_core/function_base.py, BSD-3-Clause), each sample in the endpoints' own arithmetic: (samples, step)"""
    if axis is None:
        np._normalize_axis_tuple(axis, 1, "destination")
    div = num - 1 if endpoint else num
    # (an np.int64 as its Python int, which an object array holds at any size)
    ends = [np.array(int(x), object) if isinstance(x, np.integer) else asarray(x).astype(object) for x in (stop, start)]
    shape = np.broadcast_shapes(*[x.shape for x in ends])
    stop, start = [np.broadcast_to(x, shape).ravel().tolist() for x in ends]
    delta = [b - a for a, b in zip(start, stop)]
    empty((num,) + shape, object)  # (its size admitted before a sample is computed)
    over = lambda p, q: _np.obj_loop("true_divide", [np._object0(p), np._object0(q)])[()]
    step = [over(d, div) for d in delta] if div > 0 else None
    if step is None:
        y = [i * d + a for i in range(num) for a, d in zip(start, delta)]
    elif _builtins.any(s == 0 for s in step):
        y = [over(i, div) * d + a for i in range(num) for a, d in zip(start, delta)]
    else:
        y = [i * s + a for i in range(num) for a, s in zip(start, step)]
    if endpoint and num > 1:
        y[-len(stop):] = stop
    integral = dtype is not None and dtype.kind in "iu"
    if axis != 0:
        axis = np._normalize_axis_tuple(axis, len(shape) + 1, "destination")[0]
    r = _object_array([_math.floor(v) for v in y] if integral else y, (num,) + shape)
    if axis != 0:
        r = np.moveaxis(r, 0, axis)
    elif step is not None and not shape:
        r = r[:]
    if dtype is not None and dtype.kind != "O":
        r = r.astype(dtype)
    if step is None:
        return r, np.nan
    return r, _object_array(step, shape) if shape else step[0]


def power(base, y):
    """base ** y of object samples y, or an object base: each by Python's operator"""
    b, y = asarray(base), asarray(y)
    if b.dtype.kind != "O" or not np._arange_object(base):
        b = b.astype(object)
        base = b[()] if b.ndim == 0 else b
    shape = np.broadcast_shapes(b.shape, y.shape)
    e = np.broadcast_to(y.astype(object), shape).ravel().tolist()
    bases = np.broadcast_to(b, shape).ravel().tolist() if b.ndim else [base] * len(e)
    return _object_array([p ** v for p, v in zip(bases, e)], shape)


# ------------------------------------------------------------------ array(ndmax=), eye

def _c_int(x):
    if isinstance(x, float):
        raise TypeError("integer argument expected, got float")
    x = _operator.index(x)
    if not -2 ** 63 <= x < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    if not -2 ** 31 <= x < 2 ** 31:
        raise OverflowError("Python int too large to convert to C int")
    return x


def array_ndmax(a, dtype, copy, order, ndmin, ndmax, like):
    """np.array with ndmax=, the most dimensions its data's nesting gives (deeper data is refused, or for dtype object
    kept as its elements), or like="""
    ndmin, ndmax = _c_int(ndmin), _c_int(ndmax)
    if isinstance(copy, str) or dtype is not None:
        # (the arguments refused before the data is read)
        _np.array((), dtype, copy if isinstance(copy, str) else None, 0, order)
    np._check_like(like)
    if not 0 <= ndmax <= 64:
        raise ValueError("ndmax must be in the range [0, NPY_MAXDIMS (64)] ")
    if ndmin > ndmax:
        raise ValueError("ndmin must be <= ndmax (%d)" % ndmax)
    a = np._matrices_in(a, dtype, ndmax)
    if type(a) is ndarray and (dtype is None or a.dtype == dtype):
        # (an array of the dtype asked for: as it is)
        return _np.array(a, dtype, copy, ndmin, order)
    if not (isinstance(a, (ndarray, bytearray, memoryview)) or type(a).__module__ == "array" or hasattr(a, "__array__")):
        if dtype is not None and _dtype(dtype).kind == "O":
            return _np.array(a if copy is False else _np._object_array(a, ndmax), dtype, False if copy is False else None, ndmin, order)
        # (data too deep is refused before its items are read)
        # (without a dtype, or for text, the items' own __array__ is asked for what it has)
        if dtype is None or _dtype(dtype).kind == "U":
            a = _np.read_within(a, ndmax)
        elif ndmax < 64:
            a = _np.read_within_as(a, ndmax, dtype)
        return _np.array(a, dtype, copy, ndmin, order)
    r = _np.array(a, dtype, copy, ndmin, order)
    if r.ndim > ndmax:
        raise ValueError("object too deep for desired array")
    return r


def check_shape(dims, dtype):
    """np.empty's refusals of a shape, without the array"""
    size = dtype.itemsize or 1
    for n in dims:
        if n < 0:
            raise ValueError("negative dimensions are not allowed")
        size *= n or 1
    if size >= 2 ** 63:
        raise ValueError("array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.")


def eye(N, M, k, dtype, order, device, like):
    # (NumPy's np.eye (numpy/lib/_twodim_base_impl.py, BSD-3-Clause), for an order, a device or a like given)
    if M is None:
        M = N
    m = np.zeros((N, M), dtype, order, device=device, like=like)
    if k >= M:
        return m
    M, k = _operator.index(M), _operator.index(k)
    m[:M - k].flat[(k if k >= 0 else -k * M)::M + 1] = 1
    return m


def _pandas_column(c):
    # (one column's values as pandas gives them to NumPy, an array; None when that is not certain here: dates and
    # durations, which NumPy holds in dtypes of its own, and categories other than text, int64 and float64)
    t = c.dtype
    if getattr(t, "kind", "O") in "mM":
        return None
    held = getattr(t, "categories", None)
    if held is None:
        try:
            return c.to_numpy()
        except NotImplementedError:
            if str(t) != "str":
                return None
    elif len(held) == 0:
        return None
    elif str(held.dtype) in ("int64", "float64"):
        return asarray(list(c))  # (float64 when one is missing)
    elif str(held.dtype) != "str":
        return None
    return _objects(list(c))


def _objects(values):
    out = empty(len(values), dtype=object)
    for i, v in enumerate(values):
        out[i] = v
    return out


def object_values(c):
    """The elements of a pandas column or index as the object array NumPy asks it for, where Sagebrush's pandas refuses
    its array: numbers of categories as their array holds them, missing dates as NaT."""
    if c.ndim != 1:
        raise NotImplementedError
    held = getattr(c.dtype, "categories", None)
    if held is not None and len(held) and str(held.dtype) in ("int64", "float64"):
        return _objects(asarray(list(c)).tolist())
    values = list(c)
    if getattr(held if held is not None and len(held) else c, "dtype", c.dtype).kind in "mM":
        import pandas
        values = [pandas.NaT if isinstance(v, float) else v for v in values]
    return _objects(values)


def pandas_values(x, unread=False):
    """
    The array pandas gives NumPy for a column, an index or a table of its own whose array Sagebrush's pandas refuses, a
    missing value still missing; None where that array is not certain here, and for any other object. unread: its shape
    alone, for a destination without elements.
    """
    t = type(x)
    if t.__module__ != "pandas" or t.__name__ not in ("Series", "Index", "DataFrame"):
        return None
    shape = tuple(x.shape)
    if unread or 0 in shape:
        return empty(shape, dtype=object)
    if len(shape) == 1:
        return _pandas_column(x)
    try:
        return x.to_numpy()
    except NotImplementedError:
        pass
    columns = [x.iloc[:, j] for j in range(shape[1])]
    out = empty(shape, dtype=object)
    text = False
    for j, c in enumerate(columns):
        held = getattr(c.dtype, "categories", None)
        # (a table's numbers and categories of numbers share one dtype, which its missing values enter in ways of
        # their own; dates beside other columns are pandas' own Timestamps)
        if held is not None and (len(held) == 0 or str(held.dtype) != "str"):
            return None
        text = text or getattr(c.dtype, "kind", "O") not in "mM"
        for i, v in enumerate(c):
            out[i, j] = v
    return out if text else None
