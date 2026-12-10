"""scipy.signal for Sagebrush: peak finding (find_peaks, peak_prominences
and peak_widths).

The algorithms are SciPy 1.18's documented ones (scipy/signal/_peak_finding.py
and its Cython helpers, BSD 3-Clause, see NOTICE.md): local maxima with a flat
top's midpoint as the peak, the conditions applied in SciPy's order (plateau
size, height, threshold, distance, prominence, width), distance's removal of
the lower of two close peaks, prominence's bases within the window wlen, and
the widths' linearly interpolated crossings, so that the indices and
properties are SciPy's.  The rest of scipy.signal is not here yet.  (Under
CPython, use SciPy itself.)
"""
try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)
import math
import warnings
import numpy as np

__all__ = ["find_peaks", "peak_prominences", "peak_widths"]


def __getattr__(name):
    msg = "module 'scipy.signal' has no attribute %r" % name
    raise _missing(msg, name, __name__)


class PeakPropertyWarning(RuntimeWarning):
    """Calculated property of a peak has unexpected value."""
    pass


# (as SciPy's, not a public name of scipy.signal: the warnings' category)
_PeakPropertyWarning = PeakPropertyWarning
del PeakPropertyWarning


def _intp(values):
    return np.array(values, dtype=np.intp)


def _arg_x_as_expected(value):
    value = np.asarray(value, order="C", dtype=np.float64)
    if value.ndim != 1:
        raise ValueError("`x` must be a 1-D array")
    return value


def _arg_peaks_as_expected(value):
    value = np.asarray(value)
    if value.size == 0:
        value = np.array([], dtype=np.intp)
    # (can_cast first: as NumPy's astype(casting="safe") would, refuse floats)
    if not np.can_cast(value.dtype, np.intp, casting="safe"):
        raise TypeError("cannot safely cast `peaks` to dtype('intp')")
    value = value.astype(np.intp, order="C", copy=False)
    if value.ndim != 1:
        raise ValueError("`peaks` must be a 1-D array")
    return value


def _c_double(value):
    # a C double argument of SciPy's Cython: a float, never a float32 product or an array
    if isinstance(value, np.ndarray) and value.ndim != 0:
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
    if isinstance(value, (complex, np.complexfloating)) or not (hasattr(value, "__float__") or hasattr(value, "__index__")):
        raise TypeError(f"must be real number, not {type(value).__name__}")
    return float(value)


def _np_intp(value):
    # np.intp(value): a float other than float64 truncates, an unsigned integer wraps, any other integer must fit
    if isinstance(value, np.ndarray) and value.ndim != 0:
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
    unsigned = isinstance(value, np.unsignedinteger)
    value = int(value)
    if unsigned and value >= 2 ** 63:
        value -= 2 ** 64
    if not -2 ** 63 <= value < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    return value


_CTYPES = {"float64": "double", "float32": "float", "int64": "long", "int32": "int",
           "int16": "short", "int8": "signed char", "uint64": "unsigned long", "uint32": "unsigned int",
           "uint16": "unsigned short", "uint8": "unsigned char", "bool": "bool", "complex128": "complex double",
           "complex64": "complex float"}


def _c_buffer(value, name, dtype):
    # a `const dtype[::1]` argument of SciPy's Cython: a C-contiguous 1-D ndarray of exactly that dtype
    if value is None:
        raise TypeError(f"Argument '{name}' must not be None")
    if not isinstance(value, np.ndarray):
        raise TypeError(f"a bytes-like object is required, not '{type(value).__name__}'")
    if value.ndim != 1:
        raise ValueError(f"Buffer has wrong number of dimensions (expected 1, got {value.ndim})")
    if not value.flags["C_CONTIGUOUS"]:
        raise ValueError("ndarray is not C-contiguous")
    if value.dtype != dtype:
        got = "Python object" if value.dtype == object else "'%s'" % _CTYPES.get(value.dtype.name, value.dtype.name)
        expected = "float64_t" if dtype == np.float64 else "intp_t"
        raise ValueError(f"Buffer dtype mismatch, expected 'const {expected}' but got {got}")
    return value


def _arg_wlen_as_expected(value):
    if value is None:
        # (-1: no window, the whole signal)
        value = -1
    elif 1 < value:
        # (a Python or NumPy float64 is rounded up; np.intp truncates the other floats)
        if isinstance(value, float) and (not isinstance(value, np.floating) or isinstance(value, np.float64)):
            value = math.ceil(value)
        value = _np_intp(value)
    else:
        raise ValueError(f"`wlen` must be larger than 1, was {value}")
    return value


def _local_maxima_1d(x):
    # every local maximum, a flat one's (plateau's) midpoint rounded down, with its plateau's edges
    mids, lefts, rights = [], [], []
    i, i_max = 1, len(x) - 1
    while i < i_max:
        if x[i - 1] < x[i]:
            i_ahead = i + 1
            while i_ahead < i_max and x[i_ahead] == x[i]:
                i_ahead += 1
            if x[i_ahead] < x[i]:
                lefts.append(i)
                rights.append(i_ahead - 1)
                mids.append((i + i_ahead - 1) // 2)
                i = i_ahead
        i += 1
    return _intp(mids), _intp(lefts), _intp(rights)


def _unpack_condition_args(interval, x, peaks):
    try:
        imin, imax = interval
    except (TypeError, ValueError):
        imin, imax = (interval, None)
    if isinstance(imin, np.ndarray):
        if imin.size != x.size:
            raise ValueError("array size of lower interval border must match x")
        imin = imin[peaks]
    if isinstance(imax, np.ndarray):
        if imax.size != x.size:
            raise ValueError("array size of upper interval border must match x")
        imax = imax[peaks]
    return imin, imax


def _and_into(keep, cond):
    # keep &= cond, as NumPy's in-place operation: refuse a condition that would broadcast keep to more dimensions
    shape = (keep & cond).shape
    if shape != keep.shape:
        fmt = lambda t: "(%s%s)" % (",".join(str(d) for d in t), "," if len(t) == 1 else "")
        raise ValueError(f"non-broadcastable output operand with shape {fmt(keep.shape)} doesn't match the "
                         f"broadcast shape {fmt(shape)}")
    keep &= cond


def _select_by_property(peak_properties, pmin, pmax):
    keep = np.ones(peak_properties.size, dtype=bool)
    if pmin is not None:
        _and_into(keep, pmin <= peak_properties)
    if pmax is not None:
        _and_into(keep, peak_properties <= pmax)
    return keep


def _select_by_peak_threshold(x, peaks, tmin, tmax):
    left = x[peaks] - x[peaks - 1]
    right = x[peaks] - x[peaks + 1]
    keep = np.ones(peaks.size, dtype=bool)
    if tmin is not None:
        _and_into(keep, tmin <= np.minimum(left, right))
    if tmax is not None:
        _and_into(keep, np.maximum(left, right) <= tmax)
    return keep, left, right


def _select_by_peak_distance(peaks, priority, distance):
    # from the highest peak down, each kept peak removes the others closer than distance
    pk = peaks.tolist()
    n = len(pk)
    # (SciPy's is a C intp: a NaN, infinite or too large ceiling converts to the smallest intp on x86, as in
    # SciPy's results there, and then no peak is removed)
    # (and a C double first: an integer distance rounds to a double, 2**63 - 1 to 2**63)
    distance = _c_double(distance)
    distance_ = math.ceil(distance) if math.isfinite(distance) and math.ceil(distance) < 2 ** 63 else -2 ** 63
    keep = [True] * n
    order = np.argsort(priority).tolist()
    for i in range(n - 1, -1, -1):
        j = order[i]
        if not keep[j]:
            continue
        k = j - 1
        while 0 <= k and pk[j] - pk[k] < distance_:
            keep[k] = False
            k -= 1
        k = j + 1
        while k < n and pk[k] - pk[j] < distance_:
            keep[k] = False
            k += 1
    return np.array(keep, dtype=bool)


def _peak_prominences(x, peaks, wlen):
    xs = x.tolist()
    proms, lbases, rbases = [], [], []
    warn = False
    for peak in peaks.tolist():
        i_min, i_max = 0, len(xs) - 1
        if not i_min <= peak <= i_max:
            raise ValueError(f"peak {peak} is not a valid index for `x`")
        if 2 <= wlen:
            # (the window, centered on the peak, is rounded up to an odd length)
            i_min = max(peak - wlen // 2, i_min)
            i_max = min(peak + wlen // 2, i_max)
        xp = xs[peak]
        i = lb = peak
        left_min = xp
        while i_min <= i and xs[i] <= xp:
            if xs[i] < left_min:
                left_min, lb = xs[i], i
            i -= 1
        i = rb = peak
        right_min = xp
        while i <= i_max and xs[i] <= xp:
            if xs[i] < right_min:
                right_min, rb = xs[i], i
            i += 1
        p = xp - max(left_min, right_min)
        warn = warn or p == 0
        proms.append(p)
        lbases.append(lb)
        rbases.append(rb)
    if warn:
        warnings.warn("some peaks have a prominence of 0", _PeakPropertyWarning, stacklevel=3)
    return np.array(proms, dtype=np.float64), _intp(lbases), _intp(rbases)


def _peak_widths(x, peaks, rel_height, prominences, left_bases, right_bases):
    # (the arguments as SciPy's Cython takes them: a C double, then three C-contiguous 1-D buffers)
    rel_height = _c_double(rel_height)
    prominences = _c_buffer(prominences, "prominences", np.float64)
    left_bases = _c_buffer(left_bases, "left_bases", np.intp)
    right_bases = _c_buffer(right_bases, "right_bases", np.intp)
    if rel_height < 0:
        raise ValueError("`rel_height` must be greater or equal to 0.0")
    if not (peaks.shape[0] == prominences.shape[0] == left_bases.shape[0] == right_bases.shape[0]):
        raise ValueError("arrays in `prominence_data` must have the same shape as `peaks`")
    xs = x.tolist()
    widths, heights, lips, rips = [], [], [], []
    warn = False
    for peak, prom, i_min, i_max in zip(peaks.tolist(), prominences.tolist(), left_bases.tolist(),
                                        right_bases.tolist()):
        if not 0 <= i_min <= peak <= i_max < len(xs):
            raise ValueError(f"prominence data is invalid for peak {peak}")
        height = xs[peak] - prom * rel_height
        # the first sample at or below height on each side, within the bases, then linear interpolation
        i = peak
        while i_min < i and height < xs[i]:
            i -= 1
        left_ip = float(i)
        # (a flat step, possible only with supplied prominence data, adds nothing, as in SciPy)
        if xs[i] < height and xs[i + 1] != xs[i]:
            left_ip += (height - xs[i]) / (xs[i + 1] - xs[i])
        i = peak
        while i < i_max and height < xs[i]:
            i += 1
        right_ip = float(i)
        if xs[i] < height and xs[i - 1] != xs[i]:
            right_ip -= (height - xs[i]) / (xs[i - 1] - xs[i])
        w = right_ip - left_ip
        warn = warn or w == 0
        widths.append(w)
        heights.append(height)
        lips.append(left_ip)
        rips.append(right_ip)
    if warn:
        warnings.warn("some peaks have a width of 0", _PeakPropertyWarning, stacklevel=3)
    f = lambda v: np.array(v, dtype=np.float64)
    return f(widths), f(heights), f(lips), f(rips)


def peak_prominences(x, peaks, wlen=None):
    """The prominence of each peak, and its left and right bases."""
    x = _arg_x_as_expected(x)
    peaks = _arg_peaks_as_expected(peaks)
    wlen = _arg_wlen_as_expected(wlen)
    return _peak_prominences(x, peaks, wlen)


def peak_widths(x, peaks, rel_height=0.5, prominence_data=None, wlen=None):
    """The width of each peak at rel_height of its prominence: widths, width_heights, left_ips, right_ips."""
    x = _arg_x_as_expected(x)
    peaks = _arg_peaks_as_expected(peaks)
    if prominence_data is None:
        wlen = _arg_wlen_as_expected(wlen)
        prominence_data = _peak_prominences(x, peaks, wlen)
    return _peak_widths(x, peaks, rel_height, *prominence_data)


def find_peaks(x, height=None, threshold=None, distance=None, prominence=None, width=None, wlen=None,
               rel_height=0.5, plateau_size=None):
    """Peaks (local maxima) of the 1-D signal x that meet the given conditions, and their properties."""
    x = _arg_x_as_expected(x)
    if distance is not None and distance < 1:
        raise ValueError("`distance` must be greater or equal to 1")
    peaks, left_edges, right_edges = _local_maxima_1d(x.tolist())
    properties = {}

    def select(keep):
        return peaks[keep], {key: array[keep] for key, array in properties.items()}

    if plateau_size is not None:
        plateau_sizes = right_edges - left_edges + 1
        pmin, pmax = _unpack_condition_args(plateau_size, x, peaks)
        keep = _select_by_property(plateau_sizes, pmin, pmax)
        properties["plateau_sizes"] = plateau_sizes
        properties["left_edges"] = left_edges
        properties["right_edges"] = right_edges
        peaks, properties = select(keep)
    if height is not None:
        peak_heights = x[peaks]
        hmin, hmax = _unpack_condition_args(height, x, peaks)
        keep = _select_by_property(peak_heights, hmin, hmax)
        properties["peak_heights"] = peak_heights
        peaks, properties = select(keep)
    if threshold is not None:
        tmin, tmax = _unpack_condition_args(threshold, x, peaks)
        keep, left_thresholds, right_thresholds = _select_by_peak_threshold(x, peaks, tmin, tmax)
        properties["left_thresholds"] = left_thresholds
        properties["right_thresholds"] = right_thresholds
        peaks, properties = select(keep)
    if distance is not None:
        keep = _select_by_peak_distance(peaks, x[peaks], distance)
        peaks, properties = select(keep)
    if prominence is not None or width is not None:
        wlen = _arg_wlen_as_expected(wlen)
        properties.update(zip(["prominences", "left_bases", "right_bases"], _peak_prominences(x, peaks, wlen)))
    if prominence is not None:
        pmin, pmax = _unpack_condition_args(prominence, x, peaks)
        keep = _select_by_property(properties["prominences"], pmin, pmax)
        peaks, properties = select(keep)
    if width is not None:
        properties.update(zip(["widths", "width_heights", "left_ips", "right_ips"],
                              _peak_widths(x, peaks, rel_height, properties["prominences"],
                                           properties["left_bases"], properties["right_bases"])))
        wmin, wmax = _unpack_condition_args(width, x, peaks)
        keep = _select_by_property(properties["widths"], wmin, wmax)
        peaks, properties = select(keep)
    return peaks, properties


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
