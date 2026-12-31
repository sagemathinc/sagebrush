"""Multidimensional image processing, following SciPy 1.18.1.

The filters work on whole shifted views of a padded array. Only order
statistics and arbitrary callbacks need all the values in a window.
"""
import builtins as _b
import heapq as _heap
import math as _m
import operator as _op
import numpy as np
from _capacity import heap_figure as _heap_figure
from _memguard import memory_guard as _memory_guard


def _budget(elements, bytes_each=64):
    # Allow for boxed values, indices and temporaries in the JS heap.
    need = int(elements) * bytes_each
    limit = _heap_figure() // 2
    if need > limit:
        raise _memory_guard("scipy.ndimage workspace", need, limit, "one image operation")


def _array(x):
    a = np.asarray(x)
    if a.dtype.kind not in "biufc" or a.dtype == np.float16:
        raise NotImplementedError("scipy.ndimage input dtype " + str(a.dtype))
    _budget(a.size, 160)
    return a


def _out(a, output, shape=None, complex_result=False):
    shape = a.shape if shape is None else tuple(shape)
    _budget(_m.prod(shape), 128)
    if output is not None and not isinstance(output, (type, str, np.dtype, np.ndarray)):
        output = np.asarray(output)
    if isinstance(output, np.ndarray):
        if output.shape != shape:
            raise RuntimeError("output shape not correct")
        out = output
    else:
        dtype = a.dtype if output is None else np.dtype(output)
        if isinstance(output, str) and complex_result and dtype.kind != "c":
            raise RuntimeError("output must have complex dtype")
        if complex_result and dtype.kind != "c":
            dtype = np.result_type(dtype, np.complex64)
        out = np.empty(shape, dtype=dtype)
    if complex_result and out.dtype.kind != "c":
        raise RuntimeError("output must have complex dtype")
    if out.dtype.kind not in "biufc" or out.dtype == np.float16:
        raise NotImplementedError("scipy.ndimage output dtype " + str(out.dtype))
    return out


@np._quiet
def _put(out, data):
    # The C filters write npy_bool through an unsigned byte. In
    # particular a floating result between -1 and 1 becomes False.
    if out.dtype.kind == "b" and isinstance(data, np.ndarray) and data.dtype.kind == "f":
        data = data.astype(np.uint8)
    out[...] = data
    return out


def _pass_out(a, out):
    # The array between two passes. SciPy's C filters store -1 in a boolean
    # array as the byte 255 and the next pass reads 255 back, so sums are
    # exact modulo 256: -1 + 1 is False again. A boolean array here would
    # make the -1 a 1.
    return np.empty(a.shape, dtype=np.uint8) if out.dtype.kind == "b" else out


def _raised(part, height):
    # part + height in part's integer type: the height truncated, and the
    # sum reduced to the type's range.
    n = int(height)
    span = 1 << 8 * part.dtype.itemsize
    if part.dtype == np.uint64:
        # As doubles: 2**64 - 1 itself is not a uint64 here.
        r = part.astype(float) + _m.fmod(n, span)
        return np.where(r < 0, r + span, r)
    low = -(span >> 1) if part.dtype.kind == "i" else 0
    step = part.dtype.type((abs(n) - low) % span + low)
    return part + step if n >= 0 else part - step


def _select(values, rank):
    # Quickselect (Hoare's partition about the first value), the way SciPy's
    # multidimensional rank filter does it. With NaNs, which compare false,
    # the answer depends on the partitions; without, it is the sorted order's.
    lo, hi = 0, len(values) - 1
    while lo < hi:
        x = values[lo]
        i, j = lo, hi
        while True:
            while values[j] > x:
                j -= 1
            while values[i] < x:
                i += 1
            if i >= j:
                break
            values[i], values[j] = values[j], values[i]
            i += 1
            j -= 1
        if rank <= j - lo:
            hi = j
        else:
            rank -= j - lo + 1
            lo = j + 1
    return values[lo]


def _seq(x, n):
    if isinstance(x, str) or x is None or np.isscalar(x):
        return [x] * n
    result = list(x)
    if len(result) != n:
        raise RuntimeError("sequence argument must have length equal to input rank")
    return result


def _axis(axis, n):
    i = _op.index(axis)
    if not -n <= i < n:
        raise np.exceptions.AxisError(i, ndim=n)
    return i % n


def _axes(a, axes):
    if axes is None:
        return list(range(a.ndim))
    if np.isscalar(axes):
        axes = [axes]
    result = [_axis(i, a.ndim) for i in axes]
    if len(set(result)) != len(result):
        raise ValueError("axes must be unique")
    return result


def _coords(i, shape):
    result = []
    for n in shape[::-1]:
        i, k = divmod(i, n)
        result.append(k)
    return tuple(result[::-1])


def _mode(mode):
    if mode in ("grid-mirror", "reflect"):
        return "reflect"
    if mode in ("grid-wrap", "wrap"):
        return "wrap"
    if mode in ("grid-constant", "constant"):
        return "constant"
    if mode in ("mirror", "nearest"):
        return mode
    raise RuntimeError("boundary mode not supported")


def _fold(i, n, mode):
    if mode == "wrap":
        return i % n
    if mode in ("nearest", "constant") or n == 1:
        return np.clip(i, 0, n - 1)
    end = n if mode == "reflect" else n - 1
    j = i % (2 * end)
    return np.minimum(j, 2 * end - j - int(mode == "reflect"))


def _extend(a, axis, left, right, mode, cval):
    mode = _mode(mode)
    n = a.shape[axis]
    if not a.size or left == right == 0:
        return a
    _budget(a.size // n * (n + left + right), 128)
    i = np.arange(-left, n + right)
    result = np.take(a, _fold(i, n, mode), axis=axis)
    if mode == "constant":
        key = [slice(None)] * a.ndim
        for s in (slice(0, left), slice(left + n, None)):
            key[axis] = s
            result[tuple(key)] = cval
    return result


def _center(n, origin):
    c = n // 2 + _op.index(origin)
    if not 0 <= c < n:
        raise ValueError("invalid origin")
    return c


def _line(a, axis, size, origin, mode, cval):
    if size < 1:
        raise RuntimeError("incorrect filter size")
    c = _center(size, origin)
    a = np.moveaxis(a, _axis(axis, a.ndim), -1)
    return _extend(a, -1, c, size - 1 - c, mode, cval)


def _real(value):
    # Numeric C callbacks call PyFloat_AsDouble, which does not parse strings.
    if not hasattr(value, "__float__") and not hasattr(value, "__index__"):
        raise TypeError(f"must be real number, not {type(value).__name__}")
    return float(value)


def _filter_cval(a, out, cval, line=False):
    if not np.iscomplexobj(a) and np.iscomplexobj(out):
        if line:
            raise RuntimeError(f"array type {out.dtype!r} not supported")
        raise RuntimeError("array type not supported")
    return cval if np.iscomplexobj(a) else _real(cval)


def _correlation_cval(a, out, cx, cval, line=False):
    if not cx:
        return _filter_cval(a, out, cval, line)
    if not np.iscomplexobj(a) and np.iscomplexobj(cval):
        raise ValueError("Cannot provide a complex-valued cval when the input is real.")
    return cval


def _correlate1d(input, weights, axis, output, mode, cval, origin, reverse):
    a = _array(input)
    w = np.asarray(weights)
    _budget(w.size)
    if w.ndim != 1 or not w.size:
        raise RuntimeError("no filter weights given")
    cx = np.iscomplexobj(a) or np.iscomplexobj(w)
    out = _out(a, output, complex_result=cx)
    cval = _correlation_cval(a, out, cx, cval, line=True)
    if not -(w.size // 2) <= origin <= (w.size - 1) // 2:
        raise ValueError("Invalid origin; origin must satisfy -(len(weights) // 2) <= origin <= (len(weights)-1) // 2")
    if reverse:
        origin = -origin - int(w.size % 2 == 0)
        w = w[::-1]
    elif np.iscomplexobj(w):
        w = w.conj()
    n = a.shape[_axis(axis, a.ndim)]
    v = _line(a.astype(complex if cx else float), axis, w.size, origin, mode, cval)
    w = w.astype(complex if cx else float).tolist()
    mid = len(w) // 2
    # ni_filters.c adds pairs from the outside inward for odd symmetric
    # kernels. The order matters when casting a near-integer back to int.
    if len(w) % 2:
        for sign in (1, -1):
            if all(abs(w[i] - sign * w[-1-i]) <= 2.220446049250313e-16 for i in range(mid)):
                r = v[..., mid:mid+n] * w[mid]
                for i in range(mid):
                    j = len(w) - 1 - i
                    r += (v[..., i:i+n] + sign * v[..., j:j+n]) * w[i]
                return _put(out, np.moveaxis(r, -1, axis))
    r = v[..., len(w)-1:] * w[-1]
    for i in range(len(w)-1):
        r += v[..., i:i+n] * w[i]
    return _put(out, np.moveaxis(r, -1, axis))


def correlate1d(input, weights, axis=-1, output=None, mode="reflect", cval=0.0, origin=0):
    """Correlate along one axis."""
    return _correlate1d(input, weights, axis, output, mode, cval, origin, False)


def convolve1d(input, weights, axis=-1, output=None, mode="reflect", cval=0.0, origin=0):
    """Convolve along one axis."""
    return _correlate1d(input, weights, axis, output, mode, cval, origin, True)


def _footprint_axes(a, axes, origin):
    # SciPy expands the footprint by inserting singleton dimensions. Its
    # dimensions therefore remain in image order even for permuted axes.
    origins = _seq(origin, len(axes))
    if len(axes) < a.ndim:
        origins = [origins[axes.index(i)] for i in sorted(axes)]
    return sorted(axes), origins


def _windows(a, shape, axes, origin, mode, cval, reverse=False):
    origins = _seq(origin, len(axes))
    for i, axis in enumerate(axes):
        n = shape[i]
        c = _center(n, origins[i])
        if reverse:
            c = n - 1 - c
        a = _extend(a, axis, c, n - 1 - c, mode, cval)
    return a


def _view(padded, shape, axes, pos):
    key = [slice(None)] * len(shape)
    for axis, offset in zip(axes, pos):
        key[axis] = slice(offset, offset + shape[axis])
    return padded[tuple(key)]


def _correlate(input, weights, output, mode, cval, origin, axes, reverse):
    a = _array(input)
    axes = _axes(a, axes)
    w = np.asarray(weights)
    _budget(w.size)
    if w.ndim != len(axes) or not w.size:
        raise RuntimeError(f"weights.ndim ({w.ndim}) must match len(axes) ({len(axes)})")
    cx = np.iscomplexobj(a) or np.iscomplexobj(w)
    out = _out(a, output, complex_result=cx)
    cval = _correlation_cval(a, out, cx, cval)
    axes, origin = _footprint_axes(a, axes, origin)
    for n, o in zip(w.shape, origin):
        if not -(n // 2) <= o <= (n - 1) // 2:
            raise ValueError("Invalid origin; origin must satisfy -(weights.shape[k] // 2) <= origin[k] <= (weights.shape[k]-1) // 2")
    if reverse:
        w = np.flip(w)
    elif np.iscomplexobj(w):
        w = w.conj()
    v = _windows(a.astype(complex if cx else float), w.shape, axes, origin, mode, cval, reverse)
    r = np.zeros(a.shape, dtype=v.dtype)
    for i, weight in enumerate(w.ravel().tolist()):
        if abs(weight) > 2.220446049250313e-16:
            r += _view(v, a.shape, axes, _coords(i, w.shape)) * weight
    return _put(out, r)


def correlate(input, weights, output=None, mode="reflect", cval=0.0, origin=0, *, axes=None):
    """Correlate an image with a multidimensional kernel."""
    return _correlate(input, weights, output, mode, cval, origin, axes, False)


def convolve(input, weights, output=None, mode="reflect", cval=0.0, origin=0, *, axes=None):
    """Convolve an image with a multidimensional kernel."""
    return _correlate(input, weights, output, mode, cval, origin, axes, True)


def gaussian_filter1d(input, sigma, axis=-1, order=0, output=None, mode="reflect",
                      cval=0.0, truncate=4.0, *, radius=None):
    """Smooth or differentiate along one axis with a Gaussian kernel."""
    s = float(sigma)
    r = int(truncate * s + 0.5) if radius is None else radius
    if not isinstance(r, (int, np.integer)) or r < 0:
        raise ValueError("Radius must be a nonnegative integer.")
    if order < 0:
        raise ValueError("order must be non-negative")
    _budget(2 * r + 1, 192)
    x = np.arange(-r, r + 1, dtype=float)
    g = np.exp((-0.5 / (s * s)) * (x * x))
    g /= g.sum()
    # Successive derivatives of exp(-x*x/(2*s*s)) by the Hermite recurrence.
    prev, p = 0, 1
    for k in range(order):
        prev, p = p, -(x * p + k * prev) / (s * s)
    return correlate1d(input, (g * p)[::-1], axis, output, mode, cval)


def _passes(input, output, axes, mode, sizes, op, threshold, *params):
    a = _array(input)
    axes = _axes(a, axes)
    out = _out(a, output, complex_result=np.iscomplexobj(a))
    n = len(axes)
    sequences = [_seq(x, n) for x in (mode, sizes, *params)]
    step = _pass_out(a, out)
    for axis, m, size, *args in zip(axes, *sequences):
        if size > threshold:
            a = op(a, size, axis, step, m, *args)
    return out if a is out else _put(out, a)


def gaussian_filter(input, sigma, order=0, output=None, mode="reflect", cval=0.0,
                    truncate=4.0, *, radius=None, axes=None):
    """Apply a separable Gaussian filter, casting after each axis."""
    def apply(a, s, axis, out, m, derivative, r):
        return gaussian_filter1d(a, s, axis, derivative, out, m, cval, truncate, radius=r)
    return _passes(input, output, axes, mode, sigma, apply, 1e-15, order, radius)


def uniform_filter1d(input, size, axis=-1, output=None, mode="reflect", cval=0.0, origin=0):
    """Moving average along one axis."""
    a = _array(input)
    out = _out(a, output, complex_result=np.iscomplexobj(a))
    cval = _filter_cval(a, out, cval, line=True)
    size = _op.index(size)
    v = _line(a.astype(complex if np.iscomplexobj(a) else float), axis, size, origin, mode, cval)
    if not a.size:
        return out
    # SciPy's running sum starts at the left edge of the padded line.
    sums = np.cumsum(v[..., :size], axis=-1)[..., -1:]
    changes = v[..., size:] - v[..., :-size]
    r = np.cumsum(np.concatenate((sums, changes), axis=-1), axis=-1) / size
    return _put(out, np.moveaxis(r, -1, axis))


def uniform_filter(input, size=3, output=None, mode="reflect", cval=0.0, origin=0, *, axes=None):
    """Separable multidimensional moving average."""
    def apply(a, s, axis, out, m, o):
        return uniform_filter1d(a, s, axis, out, m, cval, o)
    return _passes(input, output, axes, mode, size, apply, 1, origin)


def _moving_extreme(row, size, high):
    # Keep candidate indices in order of expiry. A new best value clears
    # even unordered candidates (NaN) between it and the head.
    candidates = []
    head = 0
    better = _op.ge if high else _op.le
    result = []
    for i, x in enumerate(row):
        if candidates and candidates[head] == i - size:
            head += 1
        if head == len(candidates) or better(x, row[candidates[head]]):
            candidates = [i]
            head = 0
        else:
            while better(x, row[candidates[-1]]):
                candidates.pop()
            candidates.append(i)
        if i >= size - 1:
            result.append(row[candidates[head]])
    return result


def _minmax1d(input, size, axis, output, mode, cval, origin, high):
    a = _array(input)
    if np.iscomplexobj(a):
        raise TypeError("Complex type not supported")
    out = _out(a, output)
    n = a.shape[_axis(axis, a.ndim)]
    cval = _filter_cval(a, out, cval, line=True)
    v = _line(a.astype(float), axis, _op.index(size), origin, mode, cval)
    if size > 1 and np.isnan(v).any():
        lines = v.reshape((-1, v.shape[-1]))
        result = [_moving_extreme(row, size, high) for row in lines.tolist()]
        return _put(out, np.moveaxis(np.asarray(result).reshape(v.shape[:-1] + (n,)), -1, axis))
    op = np.maximum if high else np.minimum
    # Combine adjacent blocks, doubling their width at each step.
    width = 1
    while width < size:
        step = min(width, size - width)
        v = op(v[..., :-step], v[..., step:])
        width += step
    return _put(out, np.moveaxis(v[..., :n], -1, axis))


def minimum_filter1d(input, size, axis=-1, output=None, mode="reflect", cval=0.0, origin=0):
    """Moving minimum along one axis."""
    return _minmax1d(input, size, axis, output, mode, cval, origin, False)


def maximum_filter1d(input, size, axis=-1, output=None, mode="reflect", cval=0.0, origin=0):
    """Moving maximum along one axis."""
    return _minmax1d(input, size, axis, output, mode, cval, origin, True)


def _line_rank_nan(line, size, rank):
    # NaNs are unordered. Preserve the comparisons of the running rank
    # filter instead of independently sorting each window. A max-heap
    # below the rank and a min-heap above it share the root at rank.
    values = [0.] * size
    slots = list(range(size))
    where = slots.copy()

    def swap(i, j):
        i += rank
        j += rank
        slots[i], slots[j] = slots[j], slots[i]
        where[slots[i]], where[slots[j]] = i, j

    def before(i, j, side):
        x = values[slots[rank + i]]
        y = values[slots[rank + j]]
        return x < y if side > 0 else x > y

    def down(i, side):
        while 0 <= rank + 2*i < size:
            child = 2*i
            if 0 <= rank + child + side < size and before(child + side, child, side):
                child += side
            if not before(child, i, side):
                break
            swap(i, child)
            i = child

    result = []
    for k, x in enumerate(line):
        slot = k % size
        old, values[slot] = values[slot], x
        i = where[slot] - rank
        side = 1 if i > 0 else -1
        if i and (x > old if side > 0 else x < old):
            down(i, side)
        else:
            while i:
                parent = side * (abs(i) // 2)
                if not before(i, parent, side):
                    break
                swap(i, parent)
                i = parent
            if not i:
                for child in (-1, 1):
                    if before(child, 0, child):
                        swap(child, 0)
                        down(child, child)
        result.append(values[slots[rank]])
    return result


def _long_ranks(v, a, fp, axes, rank):
    """The rank filter of a whole line of neighbors along one axis, by the packs' kernel, in time that hardly grows with the
    line; None for other footprints, NaN, little work (loading the kernel takes longer) or no kernel (no connection)."""
    long = [i for i, n in enumerate(fp.shape) if n > 1]
    if len(long) != 1 or a.size * fp.size < 500_000 or not fp.all() or np.isnan(v).any():
        return None
    try:
        from _packs import windows_roll_order
        windows_roll_order.ready()
    except (ImportError, RuntimeError):
        return None
    axis = axes[long[0]]
    return np.moveaxis(windows_roll_order.ranks(np.moveaxis(v, axis, -1), fp.size, rank), -1, axis)


def _neighborhood(input, size, footprint, output, mode, cval, origin, axes,
                  kind, value=None, structure=None, reverse=False):
    a = _array(input)
    if np.iscomplexobj(a):
        raise TypeError("Complex type not supported")
    axes = _axes(a, axes)
    if structure is not None:
        structure = np.asarray(structure, dtype=float)
        if footprint is None:
            size = structure.shape
    if footprint is None:
        if size is None:
            raise RuntimeError("no footprint or filter size provided")
        shape = tuple(_op.index(s) for s in _seq(size, len(axes)))
        if kind in ("min", "max") and structure is None:
            shape = tuple(max(1, s) for s in shape)
        _budget(_m.prod(shape))
        fp = np.ones(shape, dtype=bool)
    else:
        fp = np.asarray(footprint, dtype=bool)
    if fp.ndim != len(axes):
        raise RuntimeError("footprint.ndim must match len(axes)")
    if structure is not None and structure.shape != fp.shape:
        raise ValueError("structure and footprint must have the same shape")
    if kind in ("min", "max") and structure is None and fp.size and fp.all():
        def apply(x, s, axis, out, m, o):
            if reverse:
                o = -o - int(s % 2 == 0)
            return _minmax1d(x, s, axis, out, m, cval, o, kind == "max")
        return _passes(a, output, axes, mode, fp.shape, apply, 1, origin)
    if reverse:
        origin = [-o - int(n % 2 == 0) for n, o in zip(fp.shape, _seq(origin, len(axes)))]
        fp = np.flip(fp)
        if structure is not None:
            structure = np.flip(structure)
    requested_axes = axes
    axes, origin = _footprint_axes(a, axes, origin)
    count = int(fp.sum())
    if count == 0 and kind not in ("rank", "median", "percentile"):
        raise ValueError("All-zero footprint is not supported.")
    out = _out(a, output)
    if kind == "percentile":
        p = value + 100 if value < 0 else value
        if not 0 <= p <= 100:
            raise RuntimeError("invalid percentile")
        value = min(int(count * p / 100), count - 1)
    rank_dtype = None
    fast_line = False
    if kind in ("rank", "median", "percentile"):
        rank = count // 2 if kind == "median" else _op.index(value)
        if rank < 0:
            rank += count
        if not 0 <= rank < count:
            raise RuntimeError("rank not within filter footprint size")
        if rank == 0 or rank == count - 1:
            # Footprint dimensions stay in image order, but modes always
            # follow the requested axes, even for a full permutation.
            if not isinstance(mode, str):
                modes = _seq(mode, len(axes))
                mode = [modes[requested_axes.index(axis)] for axis in axes]
            # Separable passes skip singleton dimensions.
            for n, o in zip(fp.shape, origin):
                _center(n, o)
            return _neighborhood(a, None, fp, out, mode, cval, origin, axes,
                                 "min" if rank == 0 else "max")
        elif a.ndim == 1 and (a.size == 1 or a.size >= (fp.size - 1) // 2 - origin[0]):
            # SciPy 1.18.1's fast line filter takes the entire span,
            # and writes in the input type even for a supplied output.
            fast_line = True
            fp = np.ones(fp.shape, dtype=bool)
            count = fp.size
            if a.dtype in (np.int64, np.float64, np.float32):
                cval = a.dtype.type(cval)
                if out.dtype != a.dtype:
                    if out.dtype.itemsize != a.dtype.itemsize:
                        raise NotImplementedError("scipy.ndimage rank filter with unequal line element widths")
                    rank_dtype = a.dtype
            else:
                cval = int(cval)
    if not isinstance(mode, str):
        if kind in ("rank", "median", "percentile"):
            raise RuntimeError("A sequence of modes is not supported by non-separable rank filters")
        raise RuntimeError("A sequence of modes is not supported for non-separable footprints")
    _budget(fp.size, 128 + 32 * fp.ndim)
    cval = _filter_cval(a, out, cval)
    held = True  # (whether the image's integer type can hold the border's value)
    constant = _mode(mode) == "constant"
    if kind != "generic" and constant:
        # SciPy fills the border in the input's type here (not in the
        # separable filters), a boolean one's as a byte. A value the type
        # cannot hold is undefined in C: it stays as it is.
        if a.dtype.kind == "f":
            cval = float(a.dtype.type(cval))
        else:
            low, high = (0, 255) if a.dtype.kind == "b" else (np.iinfo(a.dtype).min, np.iinfo(a.dtype).max)
            held = _m.isfinite(cval) and low <= int(cval) <= high
            if held:
                cval = float(int(cval))
    v = _windows(a.astype(float), fp.shape, axes, origin, mode, cval)
    if fast_line and np.isnan(v).any():
        # The line filter seeds the heaps with one extra left sample,
        # except for odd-width wrap where it starts on the first window.
        if _mode(mode) != "wrap" or count % 2 == 0:
            left = _center(count, origin[0])
            v = _extend(a.astype(float), 0, left + 1, count - left - 1, mode, cval)
        r = np.asarray(_line_rank_nan(v.tolist(), count, rank)[-a.size:])
        if rank_dtype is not None:
            r = np.frombuffer(r.astype(rank_dtype).tobytes(), dtype=out.dtype)
        return _put(out, r)
    r = _long_ranks(v, a, fp, axes, rank) if kind in ("rank", "median", "percentile") else None
    if r is not None:
        if rank_dtype is not None:
            r = np.frombuffer(r.astype(rank_dtype).tobytes(), dtype=out.dtype)
        return _put(out, r)
    r = None
    # (a height can be NaN too, or make one: inf - inf)
    has_nan = structure is not None and not np.isfinite(structure).all() or a.dtype.kind == "f" and bool(np.isnan(v).any())
    has_nan = has_nan or not held and not _m.isfinite(cval)

    def better(r, part):
        if has_nan:
            # A NaN never replaces a value nor is replaced.
            return np.where(part > r if kind == "max" else part < r, part, r)
        return np.maximum(r, part) if kind == "max" else np.minimum(r, part)
    whole = rest = border = None
    if structure is not None and a.dtype.kind != "f":
        whole = a.astype(np.uint8) if a.dtype.kind == "b" else a
        whole = _windows(whole, fp.shape, axes, origin, mode, whole.dtype.type(int(cval) if constant and held else 0))
        if not held:
            border = _windows(np.zeros(a.shape, dtype=bool), fp.shape, axes, origin, mode, True)
    windows = []
    for i, active in enumerate(fp.ravel().tolist()):
        if active:
            pos = _coords(i, fp.shape)
            part = _view(v, a.shape, axes, pos)
            if structure is not None:
                height = structure[pos] if reverse else -structure[pos]
                if r is None:
                    part = part + height
                else:
                    # As in SciPy, every candidate but the first is held in
                    # the input's type, and its height is read in that type
                    # (uint8 0 - 1 is 255, not a new minimum). An infinite or
                    # NaN height has no such value and stays as it is.
                    if whole is not None and _m.isfinite(height):
                        part = _raised(_view(whole, a.shape, axes, pos), height)
                        if border is not None:
                            part = np.where(_view(border, a.shape, axes, pos), cval + height, part.astype(float))
                        rest = part if rest is None else better(rest, part)
                        continue
                    if a.dtype == np.float32:
                        height = np.float64(np.float32(height))
                    part = part + height
                    if a.dtype == np.float32:
                        part = part.astype(np.float32).astype(float)
            if kind in ("min", "max"):
                r = part if r is None else better(r, part)
            else:
                windows.append(part)
    if rest is not None:
        r = better(r, rest.astype(float))
    if windows and a.size:
        # Bound the stacked temporary by the available heap. Work in
        # raster order so stateful callbacks see a consistent sequence.
        width = _m.prod(a.shape[1:])
        _budget(width * count, 96)
        batch = max(1, _heap_figure() // (8 * 96 * width * count))
        r = np.empty(a.shape, dtype=float)
        for start in range(0, a.shape[0] if a.ndim else 1, batch):
            key = slice(start, start + batch) if a.ndim else ()
            block = np.stack([part[key] for part in windows], axis=-1)
            if kind == "generic":
                rows = block.reshape((-1, count))
                r[key] = np.asarray([_real(value(row.copy())) for row in rows]).reshape(block.shape[:-1])
            else:
                r[key] = np.sort(block, axis=-1)[..., rank]
                if has_nan:
                    part = r[key]
                    for pos in zip(*np.nonzero(np.isnan(block).any(axis=-1))):
                        part[pos] = _select(block[pos].tolist(), rank)
                    r[key] = part
    elif windows:
        return out
    if rank_dtype is not None:
        r = np.frombuffer(r.astype(rank_dtype).tobytes(), dtype=out.dtype)
    return _put(out, r)


def minimum_filter(input, size=None, footprint=None, output=None, mode="reflect", cval=0.0, origin=0, *, axes=None):
    """Minimum over a rectangle or footprint."""
    return _neighborhood(input, size, footprint, output, mode, cval, origin, axes, "min")


def maximum_filter(input, size=None, footprint=None, output=None, mode="reflect", cval=0.0, origin=0, *, axes=None):
    """Maximum over a rectangle or footprint."""
    return _neighborhood(input, size, footprint, output, mode, cval, origin, axes, "max")


def median_filter(input, size=None, footprint=None, output=None, mode="reflect", cval=0.0, origin=0, *, axes=None):
    """Select the middle rank in each neighborhood."""
    return _neighborhood(input, size, footprint, output, mode, cval, origin, axes, "median")


def rank_filter(input, rank, size=None, footprint=None, output=None, mode="reflect", cval=0.0, origin=0, *, axes=None):
    """Select the zero-based rank in each neighborhood."""
    return _neighborhood(input, size, footprint, output, mode, cval, origin, axes, "rank", rank)


def percentile_filter(input, percentile, size=None, footprint=None, output=None, mode="reflect",
                      cval=0.0, origin=0, *, axes=None):
    """Select a percentile in each neighborhood."""
    return _neighborhood(input, size, footprint, output, mode, cval, origin, axes, "percentile", percentile)


def generic_filter(input, function, size=None, footprint=None, output=None, mode="reflect", cval=0.0,
                   origin=0, extra_arguments=(), extra_keywords=None, *, axes=None):
    """Call function with each flattened neighborhood in image order."""
    def call(row):
        return function(row, *extra_arguments, **(extra_keywords or {}))
    return _neighborhood(input, size, footprint, output, mode, cval, origin, axes, "generic", call)


def generic_filter1d(input, function, filter_size, axis=-1, output=None, mode="reflect",
                     cval=0.0, origin=0, extra_arguments=(), extra_keywords=None):
    """Call function with a padded input line and a writable output line."""
    a = _array(input)
    out = _out(a, output)
    if np.iscomplexobj(a):
        raise TypeError("Complex type not supported")
    v = _line(a.astype(float), axis, filter_size, origin, mode, cval)
    if a.size:
        rows = v.reshape((-1, v.shape[-1]))
        r = np.empty((len(rows), a.shape[axis]), dtype=float)
        for i in range(len(rows)):
            line = np.zeros(a.shape[axis])
            function(rows[i].copy(), line, *extra_arguments, **(extra_keywords or {}))
            r[i] = line
        _put(out, np.moveaxis(r.reshape(v.shape[:-1] + (a.shape[axis],)), -1, axis))
    return out


def _edge(input, axis, output, mode, cval, middle):
    a = _array(input)
    axis = _axis(axis, a.ndim)
    modes = _seq(mode, a.ndim)
    out = _out(a, output, complex_result=np.iscomplexobj(a))
    step = _pass_out(a, out)
    correlate1d(a, [-1, 0, 1], axis, step, modes[axis], cval)
    for i in range(a.ndim):
        if i != axis:
            correlate1d(step, [1, middle, 1], i, step, modes[i], cval)
    return out if step is out else _put(out, step)


def sobel(input, axis=-1, output=None, mode="reflect", cval=0.0):
    """Sobel derivative along axis."""
    return _edge(input, axis, output, mode, cval, 2)


def prewitt(input, axis=-1, output=None, mode="reflect", cval=0.0):
    """Prewitt derivative along axis."""
    return _edge(input, axis, output, mode, cval, 1)


def _derivatives(input, fn, output, mode, cval, args, kw, axes, magnitude):
    a = _array(input)
    out = _out(a, output, complex_result=np.iscomplexobj(a))
    axes = _axes(a, axes)
    if not axes:
        return _put(out, a)
    total = np.zeros(a.shape, dtype=out.dtype)
    for i, (axis, m) in enumerate(zip(axes, _seq(mode, len(axes)))):
        d = fn(a, axis, out if i == 0 else out.dtype, m, cval, *args, **(kw or {}))
        if i == 0:
            d = out
        total += d * d if magnitude else d
    # Preserve byte overflow in the accumulation. For byte inputs the
    # half-precision sqrt loop and float32 truncate to the same integer.
    if magnitude and total.dtype.itemsize == 1:
        total = total.astype(np.float32)
    return _put(out, np.sqrt(total) if magnitude else total)


def generic_laplace(input, derivative2, output=None, mode="reflect", cval=0.0,
                    extra_arguments=(), extra_keywords=None, *, axes=None):
    """Sum second derivatives computed by a callback."""
    return _derivatives(input, derivative2, output, mode, cval, extra_arguments, extra_keywords, axes, False)


def generic_gradient_magnitude(input, derivative, output=None, mode="reflect", cval=0.0,
                               extra_arguments=(), extra_keywords=None, *, axes=None):
    """Euclidean magnitude of derivatives computed by a callback."""
    return _derivatives(input, derivative, output, mode, cval, extra_arguments, extra_keywords, axes, True)


def laplace(input, output=None, mode="reflect", cval=0.0, *, axes=None):
    """Discrete Laplacian using second differences."""
    def second(a, axis, out, m, c):
        return correlate1d(a, [1, -2, 1], axis, out, m, c)
    return generic_laplace(input, second, output, mode, cval, axes=axes)


def _gauss_deriv(input, sigma, output, mode, cval, axes, kw, order):
    a = _array(input)
    axes = _axes(a, axes)
    def derivative(x, axis, out, m, c):
        # The gradient smooths across all axes. The Laplacian uses a
        # zero sigma on each omitted axis (SciPy _filters.py).
        orders = [order if i == axis else 0 for i in range(a.ndim)]
        scales = sigma
        if order == 2:
            scales = [0] * a.ndim
            for i, s in zip(axes, _seq(sigma, len(axes))):
                scales[i] = s
        return gaussian_filter(x, scales, orders, out, m, c, **kw)
    return _derivatives(a, derivative, output, mode, cval, (), {}, axes, order == 1)


def gaussian_laplace(input, sigma, output=None, mode="reflect", cval=0.0, *, axes=None, **kwargs):
    """Laplacian of a Gaussian-smoothed image."""
    return _gauss_deriv(input, sigma, output, mode, cval, axes, kwargs, 2)


def gaussian_gradient_magnitude(input, sigma, output=None, mode="reflect", cval=0.0, *, axes=None, **kwargs):
    """Magnitude of the Gaussian gradient."""
    return _gauss_deriv(input, sigma, output, mode, cval, axes, kwargs, 1)


def generate_binary_structure(rank, connectivity):
    """Boolean neighbors with squared distance at most connectivity."""
    if rank < 1:
        return np.asarray(True)
    # Check before exponentiation too, even when rank itself is enormous.
    _budget(rank)
    _budget(3 ** rank, 128)
    d = np.zeros((3,) * rank, dtype=int)
    for i in range(rank):
        d += np.array([1, 0, 1]).reshape((3,) + (1,) * i)
    return d <= max(1, connectivity)


def iterate_structure(structure, iterations, origin=None):
    """Dilate a structure by itself, scaling an optional origin."""
    s = _array(structure)
    if iterations < 2:
        return s.copy()
    shape = tuple(1 + iterations * (n - 1) for n in s.shape)
    _budget(_m.prod(shape))
    a = np.zeros(shape, dtype=bool)
    start = [(iterations - 1) * (n // 2) for n in s.shape]
    a[tuple(slice(k, k + n) for k, n in zip(start, s.shape))] = s != 0
    r = binary_dilation(a, s, iterations - 1)
    if origin is None:
        return r
    return r, [o * iterations for o in _seq(origin, s.ndim)]


def _binary_flood(a, r, mask, grow, axes, shape, center, offsets, brute_force):
    # The first pass handles borders and frozen markers. Only changed
    # pixels can affect the next pass. Traverse the sampling offsets in
    # reverse, flooding ones for dilation and zeros for erosion.
    available = ~r if grow else r
    if mask is not None:
        # The default frontier uses an int8 mask after the first pass.
        available = available & (mask if brute_force else mask.astype(np.int8) != 0)
    if not brute_force and any(n > a.shape[i] for i, n in zip(axes, shape)):
        return _binary_wide(a, r, available, grow, axes, shape, center, offsets)

    # Pad with blocked cells so every neighbor is a single flat addition.
    padded = list(a.shape)
    inner = [slice(None)] * a.ndim
    for axis, n, c in zip(axes, shape, center):
        padded[axis] += n - 1
        inner[axis] = slice(n - 1 - c, padded[axis] - c)
    _budget(_m.prod(padded), 128)
    strides = [_m.prod(padded[axis+1:]) for axis in axes]
    steps = [_b.sum((c - x) * stride for c, x, stride in zip(center, p, strides))
             for p in offsets if p != center]
    inner = tuple(inner)
    work = np.zeros(tuple(padded), dtype=bool)
    work[inner] = a != r
    queue = np.flatnonzero(work).tolist()
    work[inner] = available
    cells = work.ravel().tolist()
    # Appending while iterating visits the queue in breadth-first order.
    for i in queue:
        for step in steps:
            j = i + step
            if cells[j]:
                cells[j] = False
                queue.append(j)
    changed = available & ~np.asarray(cells, dtype=bool).reshape(tuple(padded))[inner]
    return r ^ changed


def _binary_wide(a, r, available, grow, axes, shape, center, offsets):
    # On axes shorter than the footprint, SciPy's frontier uses the
    # reflected center as the last boundary lookup. Keep logical positions
    # separate from storage offsets and always bound the flat index.
    _budget(a.size, 192 + 32 * len(axes))
    sizes = tuple(a.shape[i] for i in axes)
    strides = [_m.prod(a.shape[i+1:]) for i in axes]
    last = [n - 1 - c if n > m else m - 1 for n, c, m in zip(shape, center, sizes)]
    steps = []
    for p in offsets:
        if p != center:
            delta = tuple(c - x for c, x in zip(center, p))
            steps.append((_b.sum(d * s for d, s in zip(delta, strides)), delta))
    queue = []
    for i in np.flatnonzero(a != r).tolist():
        pos = _coords(i, a.shape)
        queue.append((i, tuple(pos[k] for k in axes)))
    cells = available.ravel().tolist()
    result = r.ravel().tolist()
    for i, pos in queue:
        edge = tuple(min(x, end) for x, end in zip(pos, last))
        for step, delta in steps:
            j = i + step
            if 0 <= j < a.size and cells[j] and _inside(edge, delta, sizes):
                cells[j] = False
                result[j] = grow
                queue.append((j, tuple(x + d for x, d in zip(pos, delta))))
    return np.asarray(result, dtype=bool).reshape(a.shape)


def _binary(input, structure, iterations, mask, output, border, origin, axes, grow, brute_force):
    a = _array(input)
    if np.iscomplexobj(a):
        raise TypeError("Complex type not supported")
    a = a != 0
    axes = _axes(a, axes)
    s = generate_binary_structure(len(axes), 1) if structure is None else np.asarray(structure, dtype=bool)
    if s.ndim != len(axes) or not s.size:
        raise RuntimeError("structure and input must have same dimensionality")
    if grow:
        s = np.asarray(np.flip(s))
        origin = [-o - int(n % 2 == 0) for n, o in zip(s.shape, _seq(origin, len(axes)))]
    axes, origins = _footprint_axes(a, axes, origin)
    if not isinstance(output, np.ndarray):
        output = bool
    elif np.iscomplexobj(output):
        raise TypeError("Complex output type not supported")
    center = tuple(_center(n, o) for n, o in zip(s.shape, origins))
    iterations = _op.index(iterations)
    if iterations < 1 and not s[center]:
        raise NotImplementedError("scipy.ndimage binary convergence without a central element")
    if mask is not None:
        mask = np.asarray(mask, dtype=bool if iterations == 1 or brute_force else None)
        if mask.shape != a.shape:
            raise RuntimeError("mask and input must have equal sizes")
    _budget(s.size, 128 + 32 * s.ndim)
    offsets = [_coords(i, s.shape) for i, on in enumerate(s.ravel().tolist()) if on]
    if iterations < 1 and not a.size:
        return _put(_out(a, output), a)
    step = 0
    while True:
        v = _windows(a, s.shape, axes, origins, "constant", bool(border))
        r = np.zeros_like(a) if grow else np.ones_like(a)
        for pos in offsets:
            if grow:
                r |= _view(v, a.shape, axes, pos)
            else:
                r &= _view(v, a.shape, axes, pos)
        if mask is not None:
            r = np.where(mask, r, a)
        step += 1
        if step == iterations or np.array_equal(a, r):
            return _put(_out(a, output), r)
        if iterations < 1:
            # SciPy's erosion frontier treats masked floating-point ones
            # as available after the first pass.
            if not grow and not brute_force and isinstance(output, np.ndarray) and output.dtype.kind == "f":
                mask = None
            r = _binary_flood(a, r, mask, grow, axes, s.shape, center, offsets, brute_force)
            return _put(_out(a, output), r)
        if step == 1 and mask is not None and not brute_force and s[center]:
            # SciPy's frontier reads the mask as int8 after the first pass,
            # as in _binary_flood.
            mask = mask.astype(np.int8) != 0
        a = r


def binary_erosion(input, structure=None, iterations=1, mask=None, output=None, border_value=0,
                   origin=0, brute_force=False, *, axes=None):
    """Keep foreground where the entire structure fits."""
    return _binary(input, structure, iterations, mask, output, border_value, origin, axes, False, brute_force)


def binary_dilation(input, structure=None, iterations=1, mask=None, output=None, border_value=0,
                    origin=0, brute_force=False, *, axes=None):
    """Expand foreground by a structure."""
    return _binary(input, structure, iterations, mask, output, border_value, origin, axes, True, brute_force)


def binary_opening(input, structure=None, iterations=1, output=None, origin=0, mask=None,
                   border_value=0, brute_force=False, *, axes=None):
    """Erode and then dilate."""
    v = binary_erosion(input, structure, iterations, mask, None, border_value, origin, axes=axes)
    return binary_dilation(v, structure, iterations, mask, output, border_value, origin, axes=axes)


def binary_closing(input, structure=None, iterations=1, output=None, origin=0, mask=None,
                   border_value=0, brute_force=False, *, axes=None):
    """Dilate and then erode."""
    v = binary_dilation(input, structure, iterations, mask, None, border_value, origin, axes=axes)
    return binary_erosion(v, structure, iterations, mask, output, border_value, origin, axes=axes)


def binary_propagation(input, structure=None, mask=None, output=None, border_value=0, origin=0, *, axes=None):
    """Dilate under a mask until stable."""
    return binary_dilation(input, structure, -1, mask, output, border_value, origin, axes=axes)


def binary_fill_holes(input, structure=None, output=None, origin=0, *, axes=None):
    """Fill background components disconnected from the border."""
    mask = _array(input) == 0
    r = binary_propagation(np.zeros_like(mask), structure, mask, None, 1, origin, axes=axes)
    if isinstance(output, np.ndarray):
        _put(_out(mask, output), ~r)
        return None
    return ~r


def binary_hit_or_miss(input, structure1=None, structure2=None, output=None, origin1=0, origin2=None, *, axes=None):
    """Locate foreground and background patterns simultaneously."""
    a = _array(input)
    if structure1 is None:
        structure1 = generate_binary_structure(len(_axes(a, axes)), 1)
    if structure2 is None:
        structure2 = np.logical_not(structure1)
    hit = binary_erosion(a, structure1, origin=origin1, axes=axes)
    miss = binary_erosion(a == 0, structure2, border_value=1,
                          origin=origin1 if origin2 is None else origin2, axes=axes)
    if isinstance(output, np.ndarray):
        _put(_out(a, output), hit & miss)
        return None
    return hit & miss


def grey_erosion(input, size=None, footprint=None, structure=None, output=None, mode="reflect",
                 cval=0.0, origin=0, *, axes=None):
    """Minimum after subtracting the optional non-flat structure."""
    return _neighborhood(input, size, footprint, output, mode, cval, origin, axes, "min", structure=structure)


def grey_dilation(input, size=None, footprint=None, structure=None, output=None, mode="reflect",
                  cval=0.0, origin=0, *, axes=None):
    """Maximum after adding the reflected structure."""
    return _neighborhood(input, size, footprint, output, mode, cval, origin, axes, "max",
                         structure=structure, reverse=True)


def _between(a, output):
    # The types of the array between an opening's or a closing's two steps,
    # and of the result. SciPy keeps the first step of a boolean image as
    # bytes, and the second reads those: 1 + 1 is 2 there, not True.
    if a.dtype.kind == "b":
        return np.uint8, a.dtype if output is None else output
    return None, output


def grey_opening(input, size=None, footprint=None, structure=None, output=None, mode="reflect",
                 cval=0.0, origin=0, *, axes=None):
    """Grey erosion followed by dilation."""
    a = _array(input)
    step, output = _between(a, output)
    a = grey_erosion(a, size, footprint, structure, step, mode, cval, origin, axes=axes)
    return grey_dilation(a, size, footprint, structure, output, mode, cval, origin, axes=axes)


def grey_closing(input, size=None, footprint=None, structure=None, output=None, mode="reflect",
                 cval=0.0, origin=0, *, axes=None):
    """Grey dilation followed by erosion."""
    a = _array(input)
    step, output = _between(a, output)
    a = grey_dilation(a, size, footprint, structure, step, mode, cval, origin, axes=axes)
    return grey_erosion(a, size, footprint, structure, output, mode, cval, origin, axes=axes)


def morphological_gradient(input, size=None, footprint=None, structure=None, output=None,
                           mode="reflect", cval=0.0, origin=0, *, axes=None):
    """Difference between grey dilation and erosion."""
    hi = grey_dilation(input, size, footprint, structure, None, mode, cval, origin, axes=axes)
    if not isinstance(output, np.ndarray):
        output = None
    lo = grey_erosion(input, size, footprint, structure, output, mode, cval, origin, axes=axes)
    return _put(lo, hi - lo)


def white_tophat(input, size=None, footprint=None, structure=None, output=None, mode="reflect",
                 cval=0.0, origin=0, *, axes=None):
    """Difference between the image and its opening."""
    a = _array(input)
    r = grey_opening(a, size, footprint, structure, output, mode, cval, origin, axes=axes)
    return _put(r, a ^ r if a.dtype.kind == r.dtype.kind == "b" else a - r)


def black_tophat(input, size=None, footprint=None, structure=None, output=None, mode="reflect",
                 cval=0.0, origin=0, *, axes=None):
    """Difference between the closing and the image."""
    a = _array(input)
    r = grey_closing(a, size, footprint, structure, output, mode, cval, origin, axes=axes)
    return _put(r, a ^ r if a.dtype.kind == r.dtype.kind == "b" else r - a)


def _offsets(shape, structure=None):
    n = len(shape)
    s = generate_binary_structure(n, 1) if structure is None else np.asarray(structure, dtype=bool)
    if s.ndim != n:
        raise RuntimeError("structure and input must have equal rank")
    if s.shape != (3,) * n:
        raise ValueError("structure dimensions must be equal to 3")
    _budget(s.size, 128 + 32 * n)
    strides = [_m.prod(shape[i+1:]) for i in range(n)]
    offsets = []
    for i, active in enumerate(s.ravel().tolist()):
        if active and i != s.size // 2:
            delta = tuple(j - 1 for j in _coords(i, s.shape))
            offsets.append((_b.sum(d * k for d, k in zip(delta, strides)), delta))
    return offsets


def _inside(pos, delta, shape):
    return all(0 <= x + d < n for x, d, n in zip(pos, delta, shape))


def _distance_output(d, ind, rd, ri, distances, indices):
    if not (rd or ri) or (not rd and distances is not None) or (not ri and indices is not None):
        raise RuntimeError("invalid distance transform output arguments")
    result = []
    for requested, dst, src in ((rd, distances, d), (ri, indices, ind)):
        if requested:
            if dst is None:
                result.append(src)
            elif dst.shape != src.shape or dst.dtype != src.dtype:
                raise RuntimeError("invalid distance transform output shape or dtype")
            else:
                dst[...] = src
    if result:
        return result[0] if len(result) == 1 else tuple(result)


def _indices(a, sites):
    _budget(a.size * a.ndim)
    src = np.asarray(sites).reshape(a.shape)
    result = np.empty((a.ndim,) + a.shape, dtype=np.int32)
    for i in range(a.ndim - 1, -1, -1):
        result[i] = src % a.shape[i]
        src = src // a.shape[i]
    return result


def _envelope(costs, sites, scale):
    # Lower envelope of parabolas (Felzenszwalb and Huttenlocher).
    # At an intersection keep the earlier site, as in the feature transform.
    if scale == 0:
        raise NotImplementedError("scipy.ndimage.distance_transform_edt zero sampling")
    roots, starts = [], []
    for j, cost in enumerate(costs):
        if cost == _m.inf:
            continue
        while roots:
            i = roots[-1]
            x = (i + j + (cost - costs[i]) / (scale * (j - i))) / 2
            if x > starts[-1]:
                break
            roots.pop()
            starts.pop()
        starts.append(x if roots else -_m.inf)
        roots.append(j)
    if not roots:
        return costs, sites
    d, labels = [], []
    k = 0
    for j in range(len(costs)):
        while k + 1 < len(roots) and j > starts[k + 1]:
            k += 1
        i = roots[k]
        d.append(costs[i] + scale * (j - i) ** 2)
        labels.append(sites[i])
    return d, labels


def distance_transform_edt(input, sampling=None, return_distances=True, return_indices=False,
                           distances=None, indices=None):
    """Exact Euclidean distance and optional nearest background coordinates."""
    a = np.atleast_1d(_array(input))
    spacing = _seq(1 if sampling is None else sampling, a.ndim)
    d = np.where(a != 0, _m.inf, 0.0)
    sites = np.arange(a.size).reshape(a.shape)
    _budget(a.size * a.ndim)
    if a.size and a.all():
        ind = np.zeros((a.ndim,) + a.shape, dtype=np.int32)
        ind[0] = -1
    else:
        for axis, step in enumerate(spacing):
            if not a.size:
                break
            width = a.shape[axis]
            x = np.moveaxis(d, axis, -1)
            y = np.moveaxis(sites, axis, -1)
            rows = x.reshape((-1, width)).tolist()
            ids = y.reshape((-1, width)).tolist()
            for i in range(len(rows)):
                rows[i], ids[i] = _envelope(rows[i], ids[i], float(step) ** 2)
            d = np.moveaxis(np.asarray(rows).reshape(x.shape), -1, axis)
            sites = np.moveaxis(np.asarray(ids).reshape(x.shape), -1, axis)
        ind = _indices(a, sites)
    if return_distances:
        d = np.zeros(a.shape, dtype=float)
        for axis, step in enumerate(spacing):
            x = np.arange(a.shape[axis]).reshape((a.shape[axis],) + (1,) * (a.ndim - axis - 1))
            delta = (ind[axis] - x) * float(step)
            d += delta * delta
        d = np.sqrt(d)
    return _distance_output(d, ind, return_distances, return_indices, distances, indices)


def _metric(metric, n):
    if isinstance(metric, str):
        if metric.lower() in ("taxicab", "cityblock", "manhattan"):
            return generate_binary_structure(n, 1)
        if metric.lower() == "chessboard":
            return generate_binary_structure(n, n)
        raise ValueError("invalid metric provided")
    metric = np.asarray(metric)
    if any(s != 3 for s in metric.shape):
        raise ValueError("metric sizes must be equal to 3")
    # The chamfer scan consumes one byte per position, even when the
    # caller supplied a wider dtype. Both passes use the same half-mask.
    _budget(metric.size)
    return np.frombuffer(metric.tobytes(), dtype=np.uint8)[:metric.size].astype(bool).reshape(metric.shape)


def distance_transform_cdt(input, metric="chessboard", return_distances=True, return_indices=False,
                           distances=None, indices=None):
    """Chamfer distances by forward and backward raster scans."""
    a = _array(input)
    structure = _metric(metric, a.ndim)
    offsets = _offsets(a.shape, structure)
    offsets = offsets[:int(structure.ravel()[:structure.size // 2].sum())]
    d = [-1 if x else 0 for x in a.ravel().tolist()]
    sites = list(range(a.size))
    for sign in (1, -1):
        for k in range(a.size):
            i = k if sign == 1 else a.size - 1 - k
            if d[i] == 0:
                continue
            pos = _coords(k, a.shape)
            for off, delta in offsets:
                if _inside(pos, delta, a.shape):
                    j = i + sign * off
                    if d[j] >= 0 and (d[i] < 0 or d[j] + 1 < d[i]):
                        d[i], sites[i] = d[j] + 1, sites[j]
    result = np.asarray(d, dtype=np.int32).reshape(a.shape)
    ind = _indices(a, sites) if return_indices else None
    return _distance_output(result, ind, return_distances, return_indices, distances, indices)


def distance_transform_bf(input, metric="euclidean", sampling=None, return_distances=True,
                          return_indices=False, distances=None, indices=None):
    """Brute-force distance to the background, testing boundary sites only."""
    a = _array(input) != 0
    metric = metric.lower()
    euclidean = metric == "euclidean"
    if not euclidean:
        _metric(metric, a.ndim)
    spacing = _seq(1 if sampling is None else sampling, a.ndim)
    edge = binary_dilation(a, generate_binary_structure(a.ndim, a.ndim)) & ~a
    fg = np.nonzero(a)
    _budget(a.size, 64 * (a.ndim + 3))
    d = np.full(len(fg[0]), 1.7976931348623157e308 if euclidean else 4294967295)
    sites = np.arange(a.size).reshape(a.shape)
    closest = np.zeros(len(fg[0]), dtype=int)
    for i in np.nonzero(edge.ravel())[0].tolist()[::-1]:
        dist = 0
        for k, x in enumerate(_coords(i, a.shape)):
            diff = np.abs(fg[k] - x)
            if euclidean:
                diff = diff * float(spacing[k])
                dist = dist + diff * diff
            elif metric == "chessboard":
                dist = np.maximum(dist, diff)
            else:
                dist = dist + diff
        if return_indices:
            closest = np.where(dist < d, i, closest)
        d = np.minimum(d, dist)
    result = np.zeros(a.shape, dtype=float if euclidean else np.uint32)
    result[fg] = np.sqrt(d) if euclidean else d
    if return_indices:
        sites[fg] = closest
    ind = _indices(a, sites) if return_indices else None
    return _distance_output(result, ind, return_distances, return_indices, distances, indices)


def label(input, structure=None, output=None):
    """Label connected components in raster order. Return only the count for a supplied array."""
    a = _array(input)
    if np.iscomplexobj(a):
        raise TypeError("Complex type not supported")
    if structure is not None:
        structure = np.asarray(structure, dtype=bool)
    offsets = _offsets(a.shape, structure)
    if structure is not None and not np.array_equal(structure, np.flip(structure)):
        raise AssertionError("Structuring element is not symmetric")
    labels = [-1 if x else 0 for x in a.ravel().tolist()]
    count = 0
    for start in range(a.size):
        if labels[start] != -1:
            continue
        count += 1
        labels[start] = count
        todo = [start]
        while todo:
            i = todo.pop()
            pos = _coords(i, a.shape)
            for off, delta in offsets:
                j = i + off
                if 0 <= j < a.size and labels[j] == -1 and _inside(pos, delta, a.shape):
                    labels[j] = count
                    todo.append(j)
    out = _out(a, np.int32 if output is None else output)
    data = np.asarray(labels, dtype=int).reshape(a.shape)
    # The labeling routine uses an unsigned byte view of boolean storage.
    storage = np.uint8 if out.dtype.kind == "b" else out.dtype
    if not np.array_equal(data, data.astype(storage)):
        raise RuntimeError("insufficient bit-depth in requested output type")
    _put(out, data)
    return count if isinstance(output, np.ndarray) else (out, count)


def find_objects(input, max_label=0):
    """Bounding slices for labels one through max_label, with None for gaps."""
    a = _array(input)
    if a.dtype.kind not in "biu":
        raise TypeError("integer labels required")
    n = int(a.max()) if max_label < 1 else _op.index(max_label)
    _budget(max(n, 0), 64 + 128 * a.ndim)
    boxes = [None] * n
    for i, label_id in enumerate(a.ravel().tolist()):
        if 1 <= label_id <= n:
            p = _coords(i, a.shape)
            box = boxes[label_id - 1]
            if box is None:
                boxes[label_id - 1] = [[x, x + 1] for x in p]
            else:
                for b, x in zip(box, p):
                    b[0], b[1] = min(b[0], x), max(b[1], x + 1)
    return [None if b is None else tuple(slice(lo, hi) for lo, hi in b) for b in boxes]


def watershed_ift(input, markers, structure=None, output=None):
    """Flood by minimum path cost, processing negative seeds after positive seeds."""
    a, seeds = _array(input), _array(markers)
    if a.dtype not in (np.uint8, np.uint16):
        raise TypeError("only 8 and 16-bit unsigned inputs are supported")
    if seeds.shape != a.shape:
        raise RuntimeError("input and markers must have equal shape")
    out = _out(seeds, output)
    if seeds.dtype.kind != "i" or out.dtype.kind != "i":
        raise RuntimeError("marker and output types must be signed integers")
    offsets = _offsets(a.shape, structure)
    _budget(a.size, 192 + 96 * len(offsets))
    values, labels = a.ravel().tolist(), seeds.ravel().tolist()
    costs = [_m.inf] * a.size
    queue = []
    serial = 0
    for i, seed in enumerate(labels):
        if seed:
            costs[i] = 0
            serial += 1
            _heap.heappush(queue, (0, -serial if seed > 0 else serial, i))
    while queue:
        cost, _, i = _heap.heappop(queue)
        if cost != costs[i]:
            continue
        for off, delta in offsets:
            # ni_measure.c bounds the flat neighbor index before decoding it.
            j = i + off
            if 0 <= j < a.size:
                candidate = max(cost, abs(values[i] - values[j]))
                if candidate < costs[j]:
                    costs[j], labels[j] = candidate, labels[i]
                    serial += 1
                    _heap.heappush(queue, (candidate, -serial if labels[j] > 0 else serial, j))
    return _put(out, np.asarray(labels).reshape(a.shape))


def _selection(labels, index, stats=False):
    # Dense integer labels use indices into bincount. Sparse, signed-negative
    # and noninteger labels instead match the original index values exactly.
    dense = (labels.dtype.kind == "i" or
             (labels.dtype.kind == "u" and labels.dtype.itemsize < np.dtype(int).itemsize))
    dense = dense and labels.min() >= 0 and labels.max() <= labels.size
    ix = np.asarray(index, dtype=int if dense else None)
    if ix.ndim == 0 and (stats or not dense):
        raise TypeError("'numpy.int64' object does not support item assignment")
    if not labels.size and ix.size:
        raise IndexError("index 0 is out of bounds for axis 0 with size 0")
    return ix


def _label_order(labels):
    # Callbacks can observe tie order. Mirror NumPy 2.5.1's indirect
    # quicksort for narrow labels and its AVX2 path for 32/64-bit labels.
    keys = labels.tolist()
    order = list(range(len(keys)))
    depth = 2 * (len(keys).bit_length() - 1)
    if labels.dtype.itemsize < 4:
        return _narrow_order(keys, order, depth)
    if all(x <= y for x, y in zip(keys, keys[1:])):
        return order
    return _wide_order(keys, order, depth)


def _partition_labels(keys, order, pivot, j):
    i = 1
    while True:
        while keys[order[i]] < pivot:
            i += 1
        while keys[order[j]] > pivot:
            j -= 1
        if i >= j:
            return i
        order[i], order[j] = order[j], order[i]
        i, j = i + 1, j - 1


def _narrow_order(keys, order, depth):
    # Median-of-three pivot, then stable insertion order within each run.
    n = len(order)
    if n <= 16:
        return sorted(order, key=keys.__getitem__)
    if depth < 0:
        raise NotImplementedError("scipy.ndimage label argsort depth fallback")
    mid = (n - 1) // 2
    for i, j in ((0, mid), (mid, -1), (0, mid)):
        if keys[order[i]] > keys[order[j]]:
            order[i], order[j] = order[j], order[i]
    pivot = keys[order[mid]]
    order[mid], order[-2] = order[-2], order[mid]
    i = _partition_labels(keys, order, pivot, n - 3)
    order[i], order[-2] = order[-2], order[i]
    return (_narrow_order(keys, order[:i], depth - 1) + [order[i]] +
            _narrow_order(keys, order[i+1:], depth - 1))


def _fallback_order(keys, order, depth):
    # NumPy's AVX2 indirect sort falls back to a median-of-three
    # partition with the pivot at the front. Break pivot ties from
    # right to left so callbacks observe the same order within runs.
    n = len(order)
    if n <= 16:
        return sorted(order, key=keys.__getitem__)
    if not depth:
        raise NotImplementedError("scipy.ndimage label argsort depth fallback")
    mid = sorted((n - 1, n // 2, 1), key=lambda i: keys[order[i]])[1]
    order[0], order[mid] = order[mid], order[0]
    i = _partition_labels(keys, order, keys[order[0]], n - 1)
    return (_fallback_order(keys, order[:i], depth - 1) +
            _fallback_order(keys, order[i:], depth - 1))


def _wide_order(keys, order, depth):
    n = len(order)
    if not depth:
        return _fallback_order(keys, order, 2 * (n.bit_length() - 1))
    if n > 256:
        # Above the AVX2 sorting network threshold, partition in blocks
        # of four four-lane registers. Reserve both end blocks until last.
        stride = (n - 1) // 4
        pivot = sorted(keys[order[i * stride]] for i in range(1, 5))[2]
        left, right = 0, n
        for _ in range(n % 16):
            if keys[order[left]] < pivot:
                left += 1
            else:
                right -= 1
                order[left], order[right] = order[right], order[left]
        lo, hi = order[:left], order[right:][::-1]
        ends = order[left:left+16] + order[right-16:right]
        left += 16
        right -= 16
        while left < right:
            if n - len(hi) - right < left - len(lo):
                right -= 16
                start = right
            else:
                start = left
                left += 16
            for i in order[start:start+16]:
                (lo if keys[i] < pivot else hi).append(i)
        for i in ends:
            (lo if keys[i] < pivot else hi).append(i)
        hi.reverse()
        if lo:
            lo = _wide_order(keys, lo, depth - 1)
        if any(keys[i] != pivot for i in hi):
            hi = _wide_order(keys, hi, depth - 1)
        return lo + hi
    # Merge sorted runs by comparing reflected pairs, then halving
    # the comparison distance. Equal keys stay in their lanes.
    span = 2
    while span // 2 < n:
        gap = span // 2
        while gap:
            for start in range(0, n, 2 * gap):
                for i in range(start, min(start + gap, n)):
                    j = 2 * start + span - 1 - i if gap * 2 == span else i + gap
                    if j < n and keys[order[i]] > keys[order[j]]:
                        order[i], order[j] = order[j], order[i]
            gap //= 2
        span *= 2
    return order


def _groups(a, labels, index, positions=False, callback=False):
    """Return flat image and positions, preserving duplicate and absent indices."""
    if labels is None:
        return a.ravel(), [np.arange(a.size)], False
    shape = a.shape
    a, labels = np.broadcast_arrays(a, np.asarray(labels))
    _budget(a.size, 192)
    # Position arrays are made from the original shape, before broadcasting.
    pos = np.arange(_m.prod(shape)).reshape(shape) if positions and shape != a.shape else None
    if index is None or np.isscalar(index):
        mask = labels > 0 if index is None else labels == index
        selected = pos[mask] if pos is not None else np.nonzero(mask.ravel())[0]
        return a.ravel(), [selected], False
    if callback:
        mask = (labels >= index.min()) & (labels <= index.max())
        selected = pos[mask] if pos is not None else np.nonzero(mask.ravel())[0]
        order = _label_order(labels[mask])
        indices = selected[order].tolist() if order else []
    else:
        index = _selection(labels, index)
        indices = range(a.size)
        if pos is not None and pos.size != a.size:
            # Multi-label extrema gather positions in sorted intensity order.
            indices = pos.ravel()[_label_order(a.ravel())].tolist()
    groups = {}
    keys = labels.ravel().tolist()
    for i in indices:
        groups.setdefault(keys[i], []).append(i)
    result = []
    for key in index.ravel().tolist():
        pos = groups.get(key, [])
        if isinstance(pos, list):
            pos = np.asarray(pos, dtype=int)
            groups[key] = pos
        result.append(pos)
    return a.ravel(), result, True


def _stat(input, labels, index, kind):
    a = _array(input)
    if labels is not None and index is not None and not np.isscalar(index):
        if np.iscomplexobj(a):
            raise TypeError("complex labeled sums are not supported")
        a, labels = np.broadcast_arrays(a, np.asarray(labels))
        _budget(a.size, 192)
        # Compact arbitrary labels before counting. Missing indices get
        # their own empty bin, without allocating up to the largest label.
        keys, ids = np.unique(labels.ravel(), return_inverse=True)
        ids = ids.ravel()
        bins = {k: i for i, k in enumerate(keys.tolist())}
        ix = _selection(labels, index, stats=True)
        selected = np.asarray([bins.get(k, len(keys)) for k in ix.ravel().tolist()], dtype=int).reshape(ix.shape)
        data = a.ravel().astype(float)
        totals = np.bincount(ids, weights=data, minlength=len(keys) + 1)
        if kind == "sum":
            return totals[selected]
        counts = np.bincount(ids, minlength=len(keys) + 1)
        if kind == "variance":
            delta = data - totals[ids] / counts[ids]
            totals = np.bincount(ids, weights=delta * delta, minlength=len(keys) + 1)
        return totals[selected] / counts[selected]
    if labels is not None:
        a, labels = np.broadcast_arrays(a, np.asarray(labels))
        a = a[labels > 0 if index is None else labels == index]
    if kind == "sum":
        return a.sum()
    if not a.size:
        return np.float64(_m.nan)
    if kind == "mean":
        return a.sum() / np.float64(a.size)
    delta = a - a.mean()
    return (delta * delta.conj()).sum() / np.float64(a.size)


def sum_labels(input, labels=None, index=None):
    """Sum values over the whole image or selected labels."""
    return _stat(input, labels, index, "sum")


def sum(input, labels=None, index=None):
    """Alias of sum_labels."""
    return sum_labels(input, labels, index)


def mean(input, labels=None, index=None):
    """Mean intensity for each selected label."""
    return _stat(input, labels, index, "mean")


def variance(input, labels=None, index=None):
    """Population variance for each selected label."""
    return _stat(input, labels, index, "variance")


def standard_deviation(input, labels=None, index=None):
    """Population standard deviation for each selected label."""
    return np.sqrt(variance(input, labels, index))


def _extreme(input, labels, index, want):
    a = _array(input)
    positions = want in ("minimum_position", "maximum_position", "extrema")
    data, groups, many = _groups(a, labels, index, positions)
    lo, hi, first, last = [], [], [], []
    for pos in groups:
        if many and not pos.size:
            low = high = i = j = 0
        else:
            v = data[pos]
            # Sorted multi-label groups place NaNs last. Single-label
            # reductions retain their ordinary NaN propagation.
            nan = np.isnan(v) if many and v.dtype.kind == "f" else None
            if want in ("minimum", "minimum_position", "extrema"):
                low = v[~nan].min() if nan is not None and not nan.all() else v.min()
            if want in ("maximum", "maximum_position", "extrema"):
                high = v.max()
            # SciPy sorts the whole image for multiple labels. NumPy's
            # unstable argsort can pick different tied pixels by CPU.
            # A scalar label always uses the first matching pixel.
            if want in ("minimum_position", "extrema"):
                matches = np.nonzero(nan if many and low != low else v == low)[0]
                if many and matches.size > 1:
                    raise NotImplementedError("scipy.ndimage tied minimum positions for multiple labels")
                i = int(pos[matches[0]])
            if want in ("maximum_position", "extrema"):
                matches = np.nonzero(nan if many and high != high else v == high)[0]
                if many and matches.size > 1:
                    raise NotImplementedError("scipy.ndimage tied maximum positions for multiple labels")
                j = int(pos[matches[0]])
        if want in ("minimum", "extrema"):
            lo.append(low)
        if want in ("maximum", "extrema"):
            hi.append(high)
        if want in ("minimum_position", "extrema"):
            first.append(tuple(np.int64(x) for x in _coords(i, a.shape)))
        if want in ("maximum_position", "extrema"):
            last.append(tuple(np.int64(x) for x in _coords(j, a.shape)))
    if many:
        shape = np.asarray(index).shape
        if want in ("minimum", "extrema"):
            lo = np.asarray(lo, dtype=a.dtype).reshape(shape)[()]
        if want in ("maximum", "extrema"):
            hi = np.asarray(hi, dtype=a.dtype).reshape(shape)[()]
        if not shape and positions:
            if first:
                first = first[0]
            if last:
                last = last[0]
    if want == "extrema":
        return (lo, hi, first, last) if many else (lo[0], hi[0], first[0], last[0])
    result = {"minimum": lo, "maximum": hi, "minimum_position": first, "maximum_position": last}[want]
    return result if many else result[0]


def extrema(input, labels=None, index=None):
    """Minimum and maximum values and their image coordinates."""
    return _extreme(input, labels, index, "extrema")


def minimum(input, labels=None, index=None):
    """Minimum intensity for each selected label."""
    return _extreme(input, labels, index, "minimum")


def maximum(input, labels=None, index=None):
    """Maximum intensity for each selected label."""
    return _extreme(input, labels, index, "maximum")


def minimum_position(input, labels=None, index=None):
    """Coordinates of a minimum for each selected label."""
    return _extreme(input, labels, index, "minimum_position")


def maximum_position(input, labels=None, index=None):
    """Coordinates of a maximum for each selected label."""
    return _extreme(input, labels, index, "maximum_position")


def center_of_mass(input, labels=None, index=None):
    """Intensity-weighted coordinates for each selected label."""
    a = _array(input)
    total = sum_labels(a, labels, index)
    result = []
    for axis, n in enumerate(a.shape):
        grid = np.arange(n, dtype=float).reshape((n,) + (1,) * (a.ndim - axis - 1))
        result.append(sum_labels(a * grid, labels, index) / total)
    if np.isscalar(total):
        return tuple(result)
    return list(zip(*result))


def labeled_comprehension(input, labels, index, func, out_dtype, default, pass_positions=False):
    """Apply func to the pixels of each label and optionally their flat positions."""
    if labels is None and index is not None:
        raise ValueError("index without defined labels")
    a = _array(input)
    if index is None:
        if labels is None:
            return func(a.ravel(), np.arange(a.size)) if pass_positions else func(a.ravel())
        data, groups, _ = _groups(a, labels, None, pass_positions)
        pos = groups[0]
        return func(data[pos], pos) if pass_positions else func(data[pos])
    scalar = np.isscalar(index)
    keys = np.atleast_1d(index)
    dtype = np.asarray(labels).dtype
    if np.any(keys.astype(dtype).astype(keys.dtype) != keys):
        raise ValueError(f"Cannot convert index values from <{keys.dtype}> to <{dtype}> "
                         "(labels' type) without loss of precision")
    keys = keys.astype(dtype)
    data, groups, _ = _groups(a, labels, keys, pass_positions, callback=True)
    result = np.empty(len(groups), dtype=out_dtype)
    for i in _label_order(keys):
        pos = groups[i]
        if pos.size:
            result[i] = func(data[pos], pos) if pass_positions else func(data[pos])
        else:
            result[i] = default
    return result[0] if scalar else result


def histogram(input, min, max, bins, labels=None, index=None):
    """Histogram of intensities for each selected label."""
    _budget(bins + 1)
    edges = np.linspace(min, max, bins + 1)
    def hist(v):
        return np.histogram(v, bins=edges)[0]
    return labeled_comprehension(input, labels, index, hist, object, None)


# Spline poles, boundary initialization and polynomial evaluation follow
# SciPy's ni_splines.c (Unser, Aldroubi and Eden, 1993).
_POLES = ((), (), (-0.1715728752538099024,), (-0.2679491924311227065,),
          (-0.3613412259002201771, -0.01372542929733912136),
          (-0.4305753470999737919, -0.04309628820326465382))


def _spline_line(c, z, mode):
    n = len(c)
    power = z
    reflect = mode in ("reflect", "grid-mirror", "nearest")
    if mode == "grid-wrap":
        for i in range(1, n):
            c[0] += power * c[n-i]
            power *= z
        c[0] /= 1 - power
    else:
        end = n if reflect else n - 1
        zn = z ** end
        s = c[0] + zn * c[-1]
        for i in range(1, end):
            s += power * (c[i] + zn * c[-1-i])
            power *= z
        if reflect:
            c[0] += s * z / (1 - zn * zn)
        else:
            c[0] = s / (1 - zn * zn)
    for i in range(1, n):
        c[i] += z * c[i-1]
    if mode == "grid-wrap":
        power = z
        for i in range(n - 1):
            c[-1] += power * c[i]
            power *= z
        c[-1] *= z / (power - 1)
    elif reflect:
        c[-1] *= z / (z - 1)
    else:
        c[-1] = (z * c[-2] + c[-1]) * z / (z * z - 1)
    for i in range(n - 2, -1, -1):
        c[i] = z * (c[i+1] - c[i])


def spline_filter1d(input, order=3, axis=-1, output=np.float64, mode="mirror"):
    """Compute B-spline coefficients along one axis."""
    if not 0 <= order <= 5:
        raise RuntimeError("spline order not supported")
    a = _array(input)
    out = _out(a, output, complex_result=np.iscomplexobj(a))
    _mode(mode)
    n = a.shape[_axis(axis, a.ndim)]
    if n <= 1 or not a.size or order < 2:
        return _put(out, a)
    v = np.moveaxis(a, axis, -1)
    gain = 1.0
    for z in _POLES[order]:
        gain *= (1 - z) * (1 - 1 / z)
    rows = (v.astype(complex if np.iscomplexobj(a) else float) * gain).reshape((-1, n)).tolist()
    for row in rows:
        for z in _POLES[order]:
            _spline_line(row, z, mode)
    return _put(out, np.moveaxis(np.asarray(rows).reshape(v.shape), -1, axis))


def spline_filter(input, order=3, output=np.float64, mode="mirror"):
    """Compute multidimensional B-spline coefficients by successive line filters."""
    if not 2 <= order <= 5:
        raise RuntimeError("spline order not supported")
    a = _array(input)
    out = _out(a, output, complex_result=np.iscomplexobj(a))
    for axis in range(a.ndim):
        a = spline_filter1d(a, order, axis, out, mode)
    return out if a is out else _put(out, a)


def _weights(x, order):
    z = 1.0 - x
    if order == 0:
        return [1.0]
    if order == 1:
        w = [z]
    elif order == 2:
        y = 0.5 - x
        w = [0.5 * y * y, 0.75 - x * x]
    elif order == 3:
        def cubic(y):
            return (y * y * (y - 2.0) * 3.0 + 4.0) / 6.0
        w = [z * z * z / 6.0, cubic(x), cubic(z)]
    elif order == 4:
        def quartic(y):
            return y * (y * (y * (5 - y) / 6 - 1.25) + 5 / 24) + 55 / 96
        t = x * x
        u = (0.5 - x) * (0.5 - x)
        w = [u * u / 24, quartic(1 + x), t * (t * 0.25 - 0.625) + 115 / 192, quartic(z)]
    else:
        def inner(y):
            t = y * y
            return t * (t * (0.25 - y / 12) - 0.5) + 0.55
        def outer(y):
            return y * (y * (y * (y * (y / 24 - 0.375) + 1.25) - 1.75) + 0.625) + 0.425
        t = z * z
        w = [z * t * t / 120, outer(x + 1), inner(x), inner(z), outer(z + 1)]
    last = 1.0
    for term in w:
        last = last - term
    return w + [last]


def _mapped(x, n, mode):
    if mode in ("nearest", "grid-constant", "constant"):
        return x
    if n == 1:
        return np.zeros_like(x)
    if mode == "wrap":
        # The first and last sample overlap. At negative multiples choose the last.
        return np.where(x < 0, n - 1 - ((-x) % (n - 1)), np.where(x > n - 1, x % (n - 1), x))
    if mode == "grid-wrap":
        return x % n
    reflect = mode in ("reflect", "grid-mirror")
    period = 2 * (n if reflect else n - 1)
    y = x % period
    positive = np.where(y >= n, period - y - int(reflect), y)
    # Negative coordinates are reflected before rounding. In mirror
    # mode -1.5 and +1.5 must select the same nearest sample.
    distance = (-x) % period
    if reflect:
        negative = np.where(distance > n, period - distance, np.maximum(distance, 1e-15) - 1)
    else:
        negative = np.minimum(distance, period - distance)
    return np.where(x < 0, negative, positive)


def _interpolate(a, coords, out, order, mode, cval, prefilter):
    if not 0 <= order <= 5:
        raise RuntimeError("spline order not supported")
    if not a.ndim or not out.ndim:
        raise RuntimeError("input and output rank must be > 0")
    if not np.iscomplexobj(a):
        if np.iscomplexobj(out):
            raise RuntimeError("data type not supported")
        cval = _real(cval)
    if len(coords) != a.ndim:
        raise RuntimeError("invalid shape for coordinate array")
    _mode(mode)
    if not out.size:
        return out
    if not a.size:
        raise NotImplementedError("scipy.ndimage sampling an empty image")
    _budget(out.size, 128 + 48 * (order + 1) * a.ndim)
    pad = 0
    if prefilter and order > 1:
        # SciPy pre-extends by twelve samples for modes lacking exact
        # boundary conditions in the recursive spline prefilter.
        if mode in ("nearest", "grid-constant"):
            pad = 12
            fill = np.asarray([cval]).astype(a.dtype)[0]
            for axis in range(a.ndim):
                a = _extend(a, axis, pad, pad, mode, fill)
        a = spline_filter(a, order, mode=mode)
    # Grid-constant samples outside the prefiltered array use the
    # uncast cval, including negative values for an unsigned image.
    a = a.astype(complex if np.iscomplexobj(a) else float)
    spline_mode = "mirror" if mode in ("constant", "wrap") else _mode(mode)
    indices, weights, outside = [], [], []
    invalid = np.zeros(out.shape, dtype=bool)
    for axis, n in enumerate(a.shape):
        x = coords[axis].astype(float) + pad
        if mode == "constant":
            invalid |= (x < 0) | (x > n - 1)
        x = _mapped(x, n, mode)
        knot = np.floor(x if order % 2 else x + 0.5)
        weights.append(_weights(x - knot, order))
        base = knot.astype(int) - order // 2
        samples = [base + j for j in range(order + 1)]
        indices.append([_fold(j, n, spline_mode) for j in samples])
        if mode == "grid-constant":
            outside.append([(j < 0) | (j >= n) for j in samples])
    r = np.zeros(out.shape, dtype=complex if np.iscomplexobj(a) else float)
    shape = (order + 1,) * a.ndim
    for i in range(_m.prod(shape)):
        pos = _coords(i, shape)
        key = tuple(ix[j] for ix, j in zip(indices, pos))
        term = a[key]
        if outside:
            mask = outside[0][pos[0]]
            for axis in range(1, a.ndim):
                mask = mask | outside[axis][pos[axis]]
            term = np.where(mask, cval, term)
        for w, j in zip(weights, pos):
            term = term * w[j]
        r += term
    if mode == "constant":
        r = np.where(invalid, cval, r)
    if out.dtype.kind in "iu":
        limits = np.iinfo(out.dtype)
        r = np.clip(np.where(r > 0, r + 0.5, r - 0.5), limits.min, limits.max)
    elif out.dtype.kind == "b":
        r = r.astype(np.uint8)
    return _put(out, r)


def map_coordinates(input, coordinates, output=None, order=3, mode="constant", cval=0.0, prefilter=True):
    """Evaluate the image spline at an array of input coordinates."""
    a = _array(input)
    coords = np.asarray(coordinates)
    if np.iscomplexobj(coords):
        raise TypeError("Complex type not supported")
    out = _out(a, output, coords.shape[1:], np.iscomplexobj(a))
    return _interpolate(a, coords, out, order, mode, cval, prefilter)


def geometric_transform(input, mapping, output_shape=None, output=None, order=3, mode="constant",
                        cval=0.0, prefilter=True, extra_arguments=(), extra_keywords=None):
    """Map each output index to an input point with a Python callback."""
    a = _array(input)
    out = _out(a, output, output_shape, np.iscomplexobj(a))
    _budget(out.size * a.ndim, 128)
    coords = np.empty((a.ndim, out.size))
    for i in range(out.size):
        point = mapping(_coords(i, out.shape), *extra_arguments, **(extra_keywords or {}))
        if not isinstance(point, tuple) or len(point) < a.ndim:
            raise TypeError("bad argument type for built-in operation")
        coords[:, i] = [_real(x) for x in point[:a.ndim]]
    return _interpolate(a, coords.reshape((a.ndim,) + out.shape), out, order, mode, cval, prefilter)


def _grid(shape):
    _budget(_m.prod(shape) * len(shape), 96)
    return np.indices(shape, dtype=float)


def affine_transform(input, matrix, offset=0.0, output_shape=None, output=None, order=3,
                     mode="constant", cval=0.0, prefilter=True):
    """Sample at matrix times the output index plus offset."""
    a = _array(input)
    if output_shape is None and isinstance(output, np.ndarray):
        output_shape = output.shape
    out = _out(a, output, output_shape, np.iscomplexobj(a))
    mat = np.asarray(matrix, dtype=float)
    if mat.ndim == 1:
        if mat.size != a.ndim or out.ndim != a.ndim:
            raise RuntimeError("affine matrix has wrong number of rows")
        # The diagonal fast path shifts before scaling. A zero scale
        # makes the shifted coordinate invalid, even at offset zero.
        grid = _grid(out.shape)
        for i, start in enumerate(_seq(offset, a.ndim)):
            scale = float(mat[i])
            if scale:
                grid[i] = (grid[i] + float(start) / scale) * scale
            elif mode == "constant":
                grid[i] = -1
            else:
                raise NotImplementedError("scipy.ndimage zero diagonal scale outside constant mode")
        return _interpolate(a, grid, out, order, mode, cval, prefilter)
    if mat.shape in ((a.ndim, a.ndim + 1), (a.ndim + 1, a.ndim + 1)):
        if len(mat) > a.ndim and mat[-1].tolist() != [0] * a.ndim + [1]:
            raise ValueError("invalid homogeneous transformation matrix")
        offset = mat[:a.ndim, -1]
        mat = mat[:a.ndim, :-1]
    if mat.shape != (a.ndim, out.ndim):
        raise RuntimeError("affine matrix has wrong shape")
    grid = _grid(out.shape)
    coords = []
    for i, start in enumerate(_seq(offset, a.ndim)):
        x = np.full(out.shape, float(start))
        for j in range(out.ndim):
            x += grid[j] * mat[i, j]
        coords.append(x)
    return _interpolate(a, coords, out, order, mode, cval, prefilter)


def shift(input, shift, output=None, order=3, mode="constant", cval=0.0, prefilter=True):
    """Translate an image by a scalar or a shift per axis."""
    a = _array(input)
    out = _out(a, output, complex_result=np.iscomplexobj(a))
    grid = _grid(a.shape)
    for i, x in enumerate(_seq(shift, a.ndim)):
        grid[i] -= x
    return _interpolate(a, grid, out, order, mode, cval, prefilter)


def zoom(input, zoom, output=None, order=3, mode="constant", cval=0.0, prefilter=True, *, grid_mode=False):
    """Resample by factors along each axis, optionally scaling full pixel extents."""
    a = _array(input)
    if not 0 <= order <= 5:
        raise RuntimeError("spline order not supported")
    factors = _seq(zoom, a.ndim)
    shape = tuple(int(round(n * float(f))) for n, f in zip(a.shape, factors))
    out = _out(a, output, shape, np.iscomplexobj(a))
    if all(f == 1 for f in factors) and prefilter:
        return _put(out, a)
    # SciPy zooms the real and imaginary components on the default grid.
    if np.iscomplexobj(a):
        grid_mode = False
    grid = _grid(shape)
    for i, (n, m) in enumerate(zip(a.shape, shape)):
        if grid_mode and m:
            grid[i] = (grid[i] + 0.5) * (n / m) - 0.5
        elif m > 1:
            grid[i] *= (n - 1) / (m - 1)
    return _interpolate(a, grid, out, order, mode, cval, prefilter)


def rotate(input, angle, axes=(1, 0), reshape=True, output=None, order=3,
           mode="constant", cval=0.0, prefilter=True):
    """Rotate in the specified coordinate plane by an angle in degrees."""
    a = _array(input)
    if a.ndim < 2:
        raise ValueError("input array should be at least 2D")
    i, j = sorted(_axes(a, axes))
    # Reduce to the nearest quadrant as in cosdg/sindg. At exactly
    # 45 degrees the residual is -45, which matters at half pixels.
    quadrant = (int(abs(angle) // 45) + 1) // 2
    t = _m.radians(abs(angle) - quadrant * 90)
    c, s = _m.cos(t), _m.sin(t)
    for _ in range(quadrant % 4):
        c, s = -s, c
    if angle < 0:
        s = -s
    matrix = [[c, s], [-s, c]]
    h, w = a.shape[i], a.shape[j]
    if reshape:
        h1, w1 = int(abs(c*h) + abs(s*w) + 0.5), int(abs(s*h) + abs(c*w) + 0.5)
    else:
        h1, w1 = h, w
    # The reference matrix-vector product fuses the first multiply
    # with the addition. Round just once for each center coordinate.
    from fractions import Fraction
    x, y = (h1 - 1) / 2, (w1 - 1) / 2
    center = [float(Fraction(u) * Fraction(x) + Fraction(v * y)) for u, v in matrix]
    offset = [(h - 1) / 2 - center[0], (w - 1) / 2 - center[1]]
    shape = list(a.shape)
    shape[i], shape[j] = h1, w1
    out = _out(a, output, shape, np.iscomplexobj(a))
    rest = [k for k in range(a.ndim) if k not in (i, j)]
    planes = tuple(a.shape[k] for k in rest)
    for k in range(_m.prod(planes)):
        key = [slice(None)] * a.ndim
        for axis, index in zip(rest, _coords(k, planes)):
            key[axis] = index
        out[tuple(key)] = affine_transform(a[tuple(key)], matrix, offset, (h1, w1), out.dtype,
                                           order, mode, cval, prefilter)
    return out


@np._quiet
def _fourier(input, parameters, n, axis, output, kind):
    a = _array(input)
    axis = _axis(axis, a.ndim)
    if kind == "ellipsoid" and a.ndim > 3:
        raise NotImplementedError("scipy.ndimage.fourier_ellipsoid supports up to three dimensions")
    if output is None:
        if np.iscomplexobj(a):
            output = a.dtype
        elif kind == "shift":
            output = np.complex128
        else:
            output = np.float32 if a.dtype == np.float32 else np.float64
    elif isinstance(output, type):
        if output not in (np.float32, np.float64, np.complex64, np.complex128):
            raise RuntimeError("output type not supported")
    elif isinstance(output, np.dtype) or output.shape != a.shape:
        raise RuntimeError("output shape not correct")
    out = _out(a, output)
    if out.dtype.kind not in "cf" or (kind == "shift" and out.dtype.kind != "c"):
        raise RuntimeError("output type not supported")
    if not a.size:
        return out
    if np.iscomplexobj(a) and out.dtype.kind != "c":
        raise RuntimeError("output type not supported")
    kernel = 1.0 if kind in ("gaussian", "uniform") else 0.0
    for i, p in enumerate(_seq(parameters, a.ndim)):
        m = a.shape[i]
        k = np.arange(m, dtype=float)
        length = n if axis == i and n >= 0 else m
        if i != axis or n < 0:
            k = np.where(k < (m + 1) // 2, k, k - m)
        k = k.reshape((m,) + (1,) * (a.ndim - 1 - i))
        step = np.divide(_m.pi * p, length)
        if kind == "gaussian":
            t = -2 * step * step * k * k
            kernel = kernel * np.where(t < -50, 0, np.exp(t))
        elif kind == "uniform":
            t = step * k
            factor = np.sin(t) / np.where(t == 0, 1, t) if step > 0 else 0
            kernel = kernel * np.where(k == 0, 1, factor)
        elif kind == "shift":
            kernel = kernel + (-2 * step) * k
        else:
            t = k * step
            kernel = kernel + t * t
    if kind == "shift":
        # Multiplication by a complex phase can lose the sign of zero
        # for real input. Store the two components independently.
        if not np.iscomplexobj(a):
            re = a * np.cos(kernel)
            im = a * np.sin(kernel)
            out.real[...] = re
            out.imag[...] = im
            return out
        kernel = np.cos(kernel) + 1j * np.sin(kernel)
    if kind == "ellipsoid":
        r = np.sqrt(kernel)
        denom = np.where(r == 0, 1, r)
        if a.ndim == 1:
            factor = np.sin(r) / denom
        elif a.ndim == 2:
            from scipy.special import j1
            factor = 2 * j1(r) / denom
        else:
            factor = 3 * (np.sin(r) - r * np.cos(r)) / (denom * denom * denom)
        kernel = np.where(r == 0, 1, factor)
    return _put(out, a * kernel)


def fourier_gaussian(input, sigma, n=-1, axis=-1, output=None):
    """Multiply Fourier coefficients by a Gaussian transfer function."""
    return _fourier(input, sigma, n, axis, output, "gaussian")


def fourier_uniform(input, size, n=-1, axis=-1, output=None):
    """Apply a box filter to Fourier coefficients."""
    return _fourier(input, size, n, axis, output, "uniform")


def fourier_ellipsoid(input, size, n=-1, axis=-1, output=None):
    """Apply an ellipsoid filter to Fourier coefficients."""
    return _fourier(input, size, n, axis, output, "ellipsoid")


def fourier_shift(input, shift, n=-1, axis=-1, output=None):
    """Apply the phase ramp of a spatial shift to Fourier coefficients."""
    return _fourier(input, shift, n, axis, output, "shift")


__all__ = sorted(name for name in globals() if not name.startswith("_") and name != "np")

try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
