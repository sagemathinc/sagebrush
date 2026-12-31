"""numpy's window functions, i0 and unwrap, the functions that take elements by a mask or put them by one, packbits and
unpackbits, histograms of several dimensions, and small questions about arrays and types.
numpy.__getattr__ imports this module at the first use of one of them (numpy._on_demand's way); they are numpy's own
(their __module__ is "numpy") and read its names at each call. Those NumPy writes in Python are from its files
(BSD; NOTICE.md)."""
import operator
import sys
from numbers import Rational

import numpy as np

_builtins = np._builtins
_int, _range = _builtins.int, _builtins.range


# ---- windows

def _window(M, f):
    # (float64 or complex128; M is an integer, but a float does too)
    values = np.array([0.0, M])
    M = values[1]
    if M < 1:
        return np.array([], dtype=values.dtype)
    if M == 1:
        return np.ones(1, dtype=values.dtype)
    return f(np.arange(1 - M, M, 2), M)


def blackman(M):
    return _window(M, lambda n, M: 0.42 + 0.5 * np.cos(np.pi * n / (M - 1)) + 0.08 * np.cos(2.0 * np.pi * n / (M - 1)))


def bartlett(M):
    return _window(M, lambda n, M: np.where(np.less_equal(n, 0), 1 + n / (M - 1), 1 - n / (M - 1)))


def hanning(M):
    return _window(M, lambda n, M: 0.5 + 0.5 * np.cos(np.pi * n / (M - 1)))


def hamming(M):
    return _window(M, lambda n, M: 0.54 + 0.46 * np.cos(np.pi * n / (M - 1)))


# (Chebyshev coefficients, from Cephes)
_i0A = (
    -4.41534164647933937950E-18, 3.33079451882223809783E-17, -2.43127984654795469359E-16, 1.71539128555513303061E-15,
    -1.16853328779934516808E-14, 7.67618549860493561688E-14, -4.85644678311192946090E-13, 2.95505266312963983461E-12,
    -1.72682629144155570723E-11, 9.67580903537323691224E-11, -5.18979560163526290666E-10, 2.65982372468238665035E-9,
    -1.30002500998624804212E-8, 6.04699502254191894932E-8, -2.67079385394061173391E-7, 1.11738753912010371815E-6,
    -4.41673835845875056359E-6, 1.64484480707288970893E-5, -5.75419501008210370398E-5, 1.88502885095841655729E-4,
    -5.76375574538582365885E-4, 1.63947561694133579842E-3, -4.32430999505057594430E-3, 1.05464603945949983183E-2,
    -2.37374148058994688156E-2, 4.93052842396707084878E-2, -9.49010970480476444210E-2, 1.71620901522208775349E-1,
    -3.04682672343198398683E-1, 6.76795274409476084995E-1)
_i0B = (
    -7.23318048787475395456E-18, -4.83050448594418207126E-18, 4.46562142029675999901E-17, 3.46122286769746109310E-17,
    -2.82762398051658348494E-16, -3.42548561967721913462E-16, 1.77256013305652638360E-15, 3.81168066935262242075E-15,
    -9.55484669882830764870E-15, -4.15056934728722208663E-14, 1.54008621752140982691E-14, 3.85277838274214270114E-13,
    7.18012445138366623367E-13, -1.79417853150680611778E-12, -1.32158118404477131188E-11,
    -3.14991652796324136454E-11, 1.18891471078464383424E-11, 4.94060238822496958910E-10, 3.39623202570838634515E-9,
    2.26666899049817806459E-8, 2.04891858946906374183E-7, 2.89137052083475648297E-6, 6.88975834691682398426E-5,
    3.36911647825569408990E-3, 8.04490411014108831608E-1)


def _chbevl(x, vals):
    b0, b1 = vals[0], 0.0
    for v in vals[1:]:
        b2 = b1
        b1 = b0
        b0 = x * b1 - b2 + v
    return 0.5 * (b0 - b2)


def i0(x):
    x = np.asanyarray(x)
    if x.dtype.kind == "c":
        raise TypeError("i0 not supported for complex values")
    if x.dtype.kind != "f":
        x = x.astype(float)
    x = np.abs(x)
    return np.piecewise(x, [x <= 8.0], [lambda x: np.exp(x) * _chbevl(x / 2.0 - 2, _i0A),
                                        lambda x: np.exp(x) * _chbevl(32.0 / x - 2.0, _i0B) / np.sqrt(x)])


def kaiser(M, beta):
    _, M, beta = np.array([0.0, M, beta])
    if M == 1:
        return np.ones(1, dtype=float)
    n = np.arange(0, M)
    alpha = (M - 1) / 2.0
    return i0(beta * np.sqrt(1 - ((n - alpha) / alpha) ** 2.0)) / i0(beta)


def unwrap(p, discont=None, axis=-1, *, period=2 * np.pi):
    p = np.asarray(p)
    nd = p.ndim
    dd = np.diff(p, axis=axis)
    if discont is None:
        discont = period / 2
    later = [slice(None, None)] * nd
    later[axis] = slice(1, None)
    later = tuple(later)
    dtype = np.result_type(dd, period)
    if np.issubdtype(dtype, np.integer):
        high, rem = _builtins.divmod(period, 2)
        ambiguous = rem == 0
    else:
        high, ambiguous = period / 2, True
    low = -high
    ddmod = np.mod(dd - low, period) + low
    if ambiguous:
        # (a step of exactly half a period keeps its sign)
        np.copyto(ddmod, high, where=(ddmod == low) & (dd > 0))
    correct = ddmod - dd
    np.copyto(correct, 0, where=np.abs(dd) < discont)
    up = np.array(p, copy=True, dtype=dtype)
    up[later] = p[later] + correct.cumsum(axis)
    return up


def _integer(n, what=""):
    if isinstance(n, (_builtins.bool, np.bool_)):
        raise TypeError("an integer is required" + what)
    n = operator.index(n)
    if not -2**63 <= n < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    return n


def _axis_number(axis):
    return None if axis is None else _integer(axis, " for the axis")


# ---- by a mask

def extract(condition, arr):
    return np.take(np.asarray(arr).ravel(), np.nonzero(np.asarray(condition).ravel())[0])


def _masked(arr, mask, vals, name):
    # (the array, the mask's truth values and the values in the array's own type: an array's by a cast that is safe,
    # anything else converted as an assignment converts it)
    if isinstance(arr, np._matrix_type):
        arr = arr._a
    if not isinstance(arr, np.ndarray):
        raise TypeError("putmask: first argument must be an array" if name == "putmask" else
                        "place() argument 1 must be numpy.ndarray, not %s" % type(arr).__name__)
    if not arr.flags.writeable:
        raise ValueError("%s: output array is read-only" % name)
    mask = np.asarray(mask, dtype=np.bool_)
    if mask.size != arr.size:
        raise ValueError("%s: mask and data must be the same size" % name)
    if isinstance(vals, np._matrix_type):
        vals = vals._a
    if isinstance(vals, np.ndarray):
        if not np.can_cast(vals.dtype, arr.dtype, "safe"):
            raise TypeError("Cannot cast %s from %r to %r according to the rule 'safe'" % (
                "array data" if vals.ndim else "scalar", vals.dtype, arr.dtype))
        if vals.dtype == arr.dtype and vals.flags.c_contiguous and arr.flags.c_contiguous and may_share_memory(arr, vals):
            return arr, mask.ravel(), vals.reshape(-1)  # (read as it is written: place)
    # (a copy, as vals may be a part of arr)
    return arr, mask.ravel(), np.array(vals, dtype=arr.dtype).ravel()


def _write(arr, mask, vals):
    if arr.flags.c_contiguous:
        arr.reshape(-1)[mask] = vals
    else:
        flat = arr.flatten()
        flat[mask] = vals
        arr[...] = flat.reshape(arr.shape)


def place(arr, mask, vals):
    arr, mask, vals = _masked(arr, mask, vals, "place")
    n = np.count_nonzero(mask)
    if n and not vals.size:
        raise ValueError("Cannot insert from an empty array!")
    if n and vals.base is not None and may_share_memory(arr, vals):
        # (each value is read when its turn comes, after those before it are written)
        flat, size = arr.reshape(-1), vals.size
        for k, i in enumerate(np.flatnonzero(mask).tolist()):
            flat[i] = vals[k % size]
    elif n:
        _write(arr, mask, vals[np.arange(n) % vals.size])


def putmask(a, /, mask, values):
    a, mask, values = _masked(a, mask, values, "putmask")
    if values.size:
        # (the value of an element is the one at its own place, counted around)
        _write(a, mask, values[np.flatnonzero(mask) % values.size])


@np._keeps_matrix
def compress(condition, a, axis=None, out=None):
    axis = _axis_number(axis)
    condition = np.asarray(condition)
    if condition.ndim != 1:
        raise ValueError("condition must be a 1-d array")
    return np.take(a, np.nonzero(condition)[0], axis=axis, out=out)


# ---- bits

_BITS = None


def _bit_order(bitorder, pack):
    if not isinstance(bitorder, str):
        raise TypeError("%s must be str, not %s" % ("pack() argument 3" if pack else "unpack() argument 4",
                                                    None if bitorder is None else type(bitorder).__name__))
    if not bitorder.startswith(("big", "little") if pack else ("b", "l")):
        raise ValueError("'order' must be either 'little' or 'big'" if pack else "'order' must begin with 'l' or 'b'")
    return bitorder[0] == "l"


@np._keeps_matrix
def packbits(a, /, axis=None, bitorder="big"):
    little, axis = _bit_order(bitorder, True), _axis_number(axis)
    a = np.asarray(a)
    a = a if a.ndim else a.ravel()
    if a.dtype.kind not in "biu":
        raise TypeError("Expected an input array of integer or boolean data type")
    a, axis = (a.ravel(), 0) if axis is None else (a, np._normalize_axis_index(axis, a.ndim))
    order = "F" if a.flags.fnc else "C"
    a = np.moveaxis(a, axis, -1)
    n = a.shape[-1]
    bits = np.zeros(a.shape[:-1] + ((n + 7) // 8 * 8,), np.uint8)
    bits[..., :n] = a != 0
    out = bits.reshape(a.shape[:-1] + (-1, 8) if bits.size else a.shape[:-1] + (bits.shape[-1] // 8, 8)) @ (
        1 << np.arange(8) if little else 128 >> np.arange(8)).astype(np.uint8)
    return np.array(np.moveaxis(out, -1, axis), order=order)


@np._keeps_matrix
def unpackbits(a, /, axis=None, count=None, bitorder="big"):
    little, axis = _bit_order(bitorder, False), _axis_number(axis)
    a = np.asarray(a)
    a = a if a.ndim else a.ravel()
    if a.dtype != np.uint8:
        raise TypeError("Expected an input array of unsigned byte data type")
    a, axis = (a.ravel(), 0) if axis is None else (a, np._normalize_axis_index(axis, a.ndim))
    order = "F" if a.flags.fnc else "C"
    a = np.moveaxis(a, axis, -1)
    n = size = a.shape[-1] * 8
    if count is not None:
        count = _integer(count)
        if count < 0:
            if -count > size:
                raise ValueError("-count larger than number of elements")
            count += size
        n = count
    global _BITS
    if _BITS is None:  # (the bits of each byte, the highest first)
        _BITS = (np.arange(256)[:, None] >> np.arange(7, -1, -1) & 1).astype(np.uint8)
    out = np.take(_BITS[:, ::-1] if little else _BITS, a, axis=0).reshape(a.shape[:-1] + (size,))
    if n <= size:
        out = out[..., :n]
    else:
        out = np.concatenate([out, np.zeros(a.shape[:-1] + (n - size,), np.uint8)], -1)
    return np.array(np.moveaxis(out, -1, axis), order=order)


def binary_repr(num, width=None):
    def enough(binwidth):
        if width is not None and width < binwidth:
            raise ValueError("Insufficient bit width=%r provided for binwidth=%r" % (width, binwidth))
    num = operator.index(num)
    if num == 0:
        return "0" * (width or 1)
    if num > 0:
        binary = f"{num:b}"
        n = len(binary)
        wide = n if width is None else _builtins.max(n, width)
        enough(n)
        return binary.zfill(wide)
    if width is None:
        return f"-{-num:b}"
    n = len(f"{-num:b}")
    if 2 ** (n - 1) == -num:
        n -= 1
    binary = f"{2 ** (n + 1) + num:b}"
    n = len(binary)
    wide = _builtins.max(n, width)
    enough(n)
    return "1" * (wide - n) + binary


def base_repr(number, base=2, padding=0):
    digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    if base > len(digits):
        raise ValueError("Bases greater than 36 not handled in base_repr.")
    if base < 2:
        raise ValueError("Bases less than 2 not handled in base_repr.")
    num, res = _builtins.abs(_int(number)), []
    while num:
        res.append(digits[num % base])
        num //= base
    if padding:
        res.append("0" * padding)
    if number < 0:
        res.append("-")
    return "".join(_builtins.reversed(res or "0"))


# ---- histograms of several dimensions

def histogramdd(sample, bins=10, range=None, density=None, weights=None):
    try:
        N, D = sample.shape
    except (AttributeError, ValueError):
        sample = np.atleast_2d(sample).T
        N, D = sample.shape
    if weights is not None:
        weights = np.asarray(weights)
    try:
        if len(bins) != D:
            raise ValueError("The dimension of bins must be equal to the dimension of the sample x.")
    except TypeError:
        bins = D * [bins]
    if range is None:
        range = (None,) * D
    elif len(range) != D:
        raise ValueError("range argument must have one entry per dimension")
    edges = []
    for i, b in enumerate(bins):
        if np.ndim(b) == 0:
            if b < 1:
                raise ValueError("`bins[%d]` must be positive, when an integer" % i)
            lo, hi = np._histogram_range(sample[:, i], range[i])
            try:
                n = operator.index(b)
            except TypeError as e:
                raise TypeError("`bins[%d]` must be an integer, when a scalar" % i) from e
            edges.append(np.linspace(lo, hi, n + 1))
        elif np.ndim(b) == 1:
            b = np.asarray(b)
            if (b[:-1] > b[1:]).any():
                raise ValueError("`bins[%d]` must be monotonically increasing, when an array" % i)
            edges.append(b)
        else:
            raise ValueError("`bins[%d]` must be a scalar or 1d array" % i)
    # (one more bin at each end, for what lies outside; the last edge's own values are in the bin before it)
    nbin = [len(e) + 1 for e in edges]
    places = []
    for i, e in enumerate(edges):
        x = sample[:, i]
        k = np.searchsorted(e, x, side="right")
        k[x == e[-1]] -= 1
        places.append(k)
    hist = np.bincount(np.ravel_multi_index(places, nbin), weights, minlength=np._math.prod(nbin))
    hist = hist.reshape(nbin).astype(float, casting="safe")[D * (slice(1, -1),)]
    if density:
        s = hist.sum()
        for i, e in enumerate(edges):
            shape = [1] * D
            shape[i] = nbin[i] - 2
            hist = hist / np.diff(e).reshape(shape)
        hist /= s
    return hist, edges


def histogram2d(x, y, bins=10, range=None, density=None, weights=None):
    if len(x) != len(y):
        raise ValueError("x and y must have the same length.")
    try:
        N = len(bins)
    except TypeError:
        N = 1
    if N not in (1, 2):
        xedges = yedges = np.asarray(bins)
        bins = [xedges, yedges]
    hist, edges = histogramdd([x, y], bins, range, density, weights)
    return hist, edges[0], edges[1]


# ---- arrays

def setxor1d(ar1, ar2, assume_unique=False):
    if not assume_unique:
        ar1, ar2 = np.unique(ar1), np.unique(ar2)
    aux = np.concatenate((ar1, ar2), axis=None)
    if aux.size == 0:
        return aux
    aux.sort()
    flag = np.concatenate(([True], aux[1:] != aux[:-1], [True]))
    return aux[flag[1:] & flag[:-1]]


def trim_zeros(filt, trim="fb", axis=None):
    a = np.asarray(filt)
    trim = trim.lower()
    if trim not in ("fb", "bf", "f", "b"):
        raise ValueError("unexpected character(s) in `trim`: %r" % trim)
    axes = tuple(_range(a.ndim)) if axis is None else np._normalize_axis_tuple(axis, a.ndim, "axis")
    if not axes:
        return filt
    # (None in an array of objects is not a zero)
    places = np.argwhere(a if a.dtype != np.object_ else a != 0)
    if places.size == 0:
        start = stop = [0] * a.ndim
    else:
        start = places.min(axis=0).tolist() if "f" in trim else [None] * a.ndim
        stop = (places.max(axis=0) + 1).tolist() if "b" in trim else [None] * a.ndim
    sl = tuple(slice(start[k], stop[k]) if k in axes else slice(None) for k in _range(a.ndim))
    # (a list of one dimension stays a list)
    return filt[sl[0] if len(sl) == 1 else sl]


def rollaxis(a, axis, start=0):
    n = a.ndim
    axis = np._normalize_axis_index(axis, n)
    if start < 0:
        start += n
    if not 0 <= start < n + 1:
        raise np.exceptions.AxisError("'start' arg requires %d <= start < %d, but %d was passed in" % (-n, n + 1, start))
    if axis < start:
        start -= 1
    if axis == start:
        return a[...]
    axes = list(_range(n))
    axes.remove(axis)
    axes.insert(start, axis)
    return a.transpose(axes)


def matrix_transpose(x, /):
    x = np.asanyarray(x)
    if x.ndim < 2:
        raise ValueError("Input array must be at least 2-dimensional, but it is %d" % x.ndim)
    return np.swapaxes(x, -1, -2)


def unstack(x, /, *, axis=0):
    if x.ndim == 0:
        raise ValueError("Input array must be at least 1-d.")
    return tuple(np.moveaxis(x, axis, 0))


def diagflat(v, k=0):
    v = np.asarray(v).ravel()
    n = len(v) + _builtins.abs(k)
    res = np.zeros((n, n), v.dtype)
    i = np.arange(0, len(v), dtype=np.intp)
    res[(i, i + k) if k >= 0 else (i - k, i)] = v
    return res


def apply_over_axes(func, a, axes):
    val = np.asarray(a)
    N = a.ndim
    if np.array(axes).ndim == 0:
        axes = (axes,)
    for axis in axes:
        if axis < 0:
            axis = N + axis
        res = func(val, axis)
        if res.ndim != val.ndim:
            res = np.expand_dims(res, axis)
            if res.ndim != val.ndim:
                raise ValueError("function is not returning an array of the correct shape")
        val = res
    return val


def mask_indices(n, mask_func, k=0):
    return np.nonzero(mask_func(np.ones((n, n), _int), k) != 0)


def asarray_chkfinite(a, dtype=None, order=None):
    a = np.asarray(a, dtype=dtype, order=order)
    if a.dtype.kind in "fc" and not np.isfinite(a).all():
        raise ValueError("array must not contain infs or NaNs")
    if a.dtype.kind == "O":
        # (NumPy doesn't look into an array of objects; Sage's oo is an infinity all the same)
        items = a.ravel().tolist()
        if _builtins.any(map(_sage_type, items)) and _builtins.any(_infinite(v) for v in items):
            raise ValueError("array must not contain infs or NaNs")
    return a


def astype(x, dtype, /, *, copy=True, device=None):
    if not (isinstance(x, (np.ndarray, np._matrix_type or np.ndarray)) or np.isscalar(x)):
        raise TypeError("Input should be a NumPy array or scalar. It is a %s instead." % type(x))
    if device is not None and device != "cpu":
        raise ValueError('Device not understood. Only "cpu" is allowed, but received: %s' % device)
    return x.astype(dtype, copy=copy)


_FLAGS = {"C": "C", "C_CONTIGUOUS": "C", "CONTIGUOUS": "C", "F": "F", "F_CONTIGUOUS": "F", "FORTRAN": "F", "A": "A", "ALIGNED": "A",
          "W": "W", "WRITEABLE": "W", "O": "O", "OWNDATA": "O", "E": "E", "ENSUREARRAY": "E"}


def require(a, dtype=None, requirements=None, *, like=None):
    if not requirements:
        return np.asanyarray(a, dtype=dtype, like=like)
    need = {_FLAGS[x.upper()] for x in requirements}
    subok = "E" not in need
    if need >= {"C", "F"}:
        raise ValueError('Cannot specify both "C" and "F" order')
    order = "F" if "F" in need else "C" if "C" in need else "A"
    arr = np.array(a, dtype=dtype, order=order, copy=None, subok=subok, like=like)
    for prop in need - {"C", "F", "E"}:
        if not arr.flags[prop]:
            return arr.copy(order)
    return arr


# ---- questions

_REFUSED = ("numpy.%s of %s is not implemented in Sagebrush: of Sage's own numbers it takes integers, rationals, and real and complex "
            "floating-point numbers")


# (the numbers of Sage mode that are Python's or a fraction as well; the others have a type of their own)
_PLAIN = (_int, _builtins.float, _builtins.complex, Rational)


def _shown(v):
    s = str(v)
    return s if len(s) <= 40 else "a " + type(v).__name__


def _our_module(name):
    """whether a class's module is Sage mode's: sage's own names, and the _sage_ modules beside this package (a person's own
    module may be called _sagehelper or _sage_mine)"""
    if not isinstance(name, str):
        return False
    if name == "sage" or name.startswith("sage."):
        return True
    if not name.startswith("_sage_"):
        return False
    file = getattr(sys.modules.get(name), "__file__", None)
    return file is None or file.rpartition("/")[0] == __file__.rpartition("/")[0].rpartition("/")[0]


def _sage_type(v):
    """whether v is of one of Sage mode's own types (its real and imaginary part are methods, or there are none)"""
    return _builtins.any(_our_module(getattr(c, "__module__", None)) for c in type(v).__mro__)


def _infinite(v):
    """whether v is an infinity, in whatever direction, or no number"""
    kind = type(v).__name__ if _sage_type(v) else ""
    if kind == "Expression" and "Infinity" in str(v):
        return True  # (I*oo has no sign)
    if isinstance(v, (_builtins.complex, np.complexfloating)):
        v = _builtins.complex(v)
        return _infinite(v.real) or _infinite(v.imag)
    if kind in ("ComplexNumberMP", "ComplexDoubleElement"):
        return _infinite(v.real()) or _infinite(v.imag())
    if kind not in ("Expression", "RealNumberMP") and not isinstance(v, (_builtins.float, np.floating)):
        return False
    return _builtins.bool(v != v or np._signed_infinities(np.array([v], dtype=object))[0])


def _imaginary(v, name):
    """the imaginary part of an element of an object array, for the question `name`: of Sage mode's numbers only where it's
    plain, a whole number, a fraction, or a real or complex floating-point number"""
    if not _sage_type(v):
        # (NumPy's rule: iscomplex says False of every object)
        return 0 if name == "iscomplex" else getattr(v, "imag", 0)
    if isinstance(v, _PLAIN):
        return _builtins.complex(v).imag if isinstance(v, _builtins.complex) else 0
    kind = type(v).__name__
    if kind == "RealNumberMP":
        return 0
    if kind in ("ComplexNumberMP", "ComplexDoubleElement"):
        return v.imag()
    raise NotImplementedError(_REFUSED % (name, _shown(v)))


def _imaginaries(x, name):
    return np.array([_builtins.bool(_imaginary(v, name) != 0) for v in x.ravel().tolist()], np.bool_).reshape(x.shape)


def iscomplex(x):
    ax = np.asanyarray(x)
    if ax.dtype.kind == "c":
        return ax.imag != 0
    if ax.dtype.kind == "O":
        return _imaginaries(ax, "iscomplex")[()]
    return np.zeros(ax.shape, _builtins.bool)[()]


def isreal(x):
    try:
        if _sage_type(x):
            raise AttributeError
        im = x.imag
    except (AttributeError, NotImplementedError):
        x = np.asanyarray(x)
        if x.dtype.kind == "O":
            if not x.ndim:
                # (NumPy's rule: what the one object's own comparison gives, a bool of Python's or of NumPy's)
                return _imaginary(x.ravel().tolist()[0], "isreal") == 0
            return np.logical_not(_imaginaries(x, "isreal"))
        im = x if x.dtype.kind == "U" else x.imag
    return im == 0


def isfortran(a):
    return a.flags.fnc


def _max_work(max_work):
    if not isinstance(max_work, _int) or isinstance(max_work, np.generic):
        raise ValueError("max_work must be an integer")
    if not -2**63 <= max_work < 2**63:
        raise OverflowError("Python int too large to convert to C ssize_t")
    return max_work


def may_share_memory(a, b, /, max_work=0):
    # (0, or None: whether the ranges of memory meet; else exactly, however much work it is)
    a, b = np.asarray(a), np.asarray(b)
    if max_work is not None and _max_work(max_work) != 0:
        return np._np.shares_memory(a, b)
    return _builtins.bool(np._np._fp_overlaps(a, b, True))


def min_scalar_type(a, /):
    if type(a) is _int:
        kind, v = "i", a
    else:
        a = np.asarray(a)
        kind = a.dtype.kind
        if a.ndim or kind not in "iufc":
            return a.dtype
        v = a.item()
    if kind in "iu":
        for t in ("u1", "u2", "u4", "u8") if v >= 0 else ("i1", "i2", "i4", "i8"):
            info = np.iinfo(t)
            if info.min <= v <= info.max:
                return np.dtype(t)
        return np.dtype(object)

    def fits(x, limit):
        # (what isn't finite fits every type)
        return x != x or x in (np.inf, -np.inf) or -limit < x < limit
    if kind == "f":
        return np.dtype(a.dtype if a.dtype.itemsize == 2 or not fits(v, 3.4e38) else "f2" if fits(v, 65000) else "f4")
    return np.dtype("c8" if a.dtype.itemsize == 8 or _builtins.max(_builtins.abs(v.real), _builtins.abs(v.imag)) < 3.4e38 and v == v else "c16")


_CODES = {"S1": "character", "?": "bool", "b": "signed char", "B": "unsigned char", "h": "short", "H": "unsigned short", "i": "integer",
          "I": "unsigned integer", "l": "long integer", "L": "unsigned long integer", "q": "long long integer",
          "Q": "unsigned long long integer", "f": "single precision", "d": "double precision", "g": "long precision",
          "F": "complex single precision", "D": "complex double precision", "G": "complex long double precision", "S": "string",
          "U": "unicode", "V": "void", "O": "object"}


def typename(char):
    import warnings
    warnings.warn("numpy.typename is deprecated. Use numpy.dtype.name instead.", DeprecationWarning, stacklevel=2)
    return _CODES[char]


bitwise_left_shift, bitwise_right_shift, permute_dims = np.left_shift, np.right_shift, np.transpose

for _n in ("apply_over_axes", "asarray_chkfinite", "astype", "bartlett", "base_repr", "binary_repr", "blackman", "compress", "diagflat", "extract",
           "hamming", "hanning", "histogram2d", "histogramdd", "i0", "iscomplex", "isfortran", "isreal", "kaiser", "mask_indices",
           "matrix_transpose", "may_share_memory", "min_scalar_type", "packbits", "place", "putmask", "require", "rollaxis", "setxor1d",
           "trim_zeros", "typename", "unpackbits", "unstack", "unwrap"):
    globals()[_n].__module__ = "numpy"
    if _n == "diagflat":
        globals()[_n] = np._keeps_matrix(globals()[_n], first=True)
del _n
