"""Signal processing, filter design, windows, systems and spectral analysis."""
import math as _math
import warnings as _warnings
import numpy as np

__all__ = ["find_peaks", "peak_prominences", "peak_widths"]


class _PeakPropertyWarning(RuntimeWarning):
    """Calculated property of a peak has unexpected value."""


# (SciPy's class is scipy.signal._peak_finding_utils.PeakPropertyWarning,
# which scipy.signal itself doesn't export: warnings name it so)
_PeakPropertyWarning.__name__ = _PeakPropertyWarning.__qualname__ = "PeakPropertyWarning"
_PeakPropertyWarning.__module__ = "scipy.signal._peak_finding_utils"

_INTP_MIN = -2 ** 63


def _arg_x_as_expected(value):
    value = np.asarray(value, order="C", dtype=np.float64)
    if value.ndim != 1:
        raise ValueError("`x` must be a 1-D array")
    return value


def _arg_peaks_as_expected(value):
    value = np.asarray(value)
    if value.size == 0:
        value = np.array([], dtype=np.intp)
    if value.dtype.kind == "U" or not np.can_cast(value.dtype, np.intp, "safe"):
        raise TypeError("cannot safely cast `peaks` to dtype('intp')")
    value = value.astype(np.intp)
    if value.ndim != 1:
        raise ValueError("`peaks` must be a 1-D array")
    return value


def _arg_wlen_as_expected(value):
    if value is None:
        # (no window: the whole signal)
        value = -1
    elif _greater(value, 1):
        # (SciPy rounds up a Python float or a float64, then converts as
        # np.intp does: a float32, a 0-d array, a Fraction or Decimal truncate)
        if isinstance(value, float) and (not isinstance(value, np.generic) or isinstance(value, np.float64)):
            value = _math.ceil(value)
        value = _np_intp(value)
    else:
        raise ValueError(f"`wlen` must be larger than 1, was {value}")
    return value


def _is_complex(value):
    """Is value a NumPy complex number or array?  (Not a Python complex, which
    has no order: SciPy's comparisons raise TypeError for it.)"""
    return isinstance(value, (np.ndarray, np.generic)) and value.dtype.kind == "c"


def _held(value):
    """The NumPy real or complex floating number that an object array of one
    item holds, any other value itself."""
    if isinstance(value, np.ndarray) and value.dtype == object and value.size == 1:
        item = value.reshape(())[()]
        if isinstance(item, np.inexact):
            return item
    return value


def _invalid(what, stacklevel):
    """NumPy's warning or error for an invalid floating point operation, as
    np.errstate says"""
    how = np.geterr()["invalid"]
    if how == "raise":
        raise FloatingPointError("invalid value encountered in " + what)
    if how != "ignore":
        _warnings.warn("invalid value encountered in " + what, RuntimeWarning, stacklevel=stacklevel)


def _unordered(value, number, bound):
    """Does comparing value with bound compare a NaN, for NumPy an invalid
    operation?  Of a complex array's numbers, and of the one an object array
    holds (number); not for a scalar or an array of floats.  Imaginary parts
    are compared only if the real ones are equal."""
    if number is value and not (isinstance(value, np.ndarray) and _is_complex(value)):
        return False
    re, im = number.real, number.imag
    return bool(np.any((re != re) | ((re == bound) & (im != im))))


def _less(value, bound):
    """value < bound, a real number: as NumPy orders complex numbers, by the
    real part and then by the imaginary one.  A NaN imaginary part makes the
    comparison False for an array, not for a scalar."""
    number = _held(value)
    if _unordered(value, number, bound):
        _invalid("less", 4)
    if not _is_complex(number):
        return number < bound
    re, im = number.real, number.imag
    if isinstance(number, np.ndarray):
        return ((re < bound) & (im == im)) | ((re == bound) & (im < 0))
    return re < bound or (re == bound and im < 0)


def _greater(value, bound):
    number = _held(value)
    if _unordered(value, number, bound):
        _invalid("greater", 5)
    if not _is_complex(number):
        return bound < number
    re, im = number.real, number.imag
    if isinstance(number, np.ndarray):
        return ((bound < re) & (im == im)) | ((re == bound) & (0 < im))
    return bound < re or (re == bound and 0 < im)


def _scalar(value):
    """A 0-d array's scalar (an array of more dimensions is not one)."""
    if isinstance(value, np.ndarray):
        if value.ndim != 0:
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        value = value[()]
    return value


def _array_float(value):
    """float(value) of an array, 0-d: its item's float, so a string's number
    is read and a complex number is a TypeError."""
    number = _scalar(value)
    return float(number if value.dtype == object else number.item())


def _np_intp(value):
    """np.intp(value): a NumPy float out of range (or not finite) becomes the
    smallest intp, with NumPy's cast warning or error as np.errstate says; a
    NumPy unsigned integer wraps.  An array of one item is cast before SciPy
    refuses it for its dimensions."""
    if not (isinstance(value, np.ndarray) and value.ndim):
        return _cast_intp(value)
    if value.size == 1:
        _cast_intp(value.reshape(()))
    return _scalar(value)


def _cast_intp(value):
    held = isinstance(value, np.ndarray) and value.dtype == object
    value = _held(value)
    if _is_complex(value):
        _warnings.warn("Casting complex values to real discards the imaginary part", np.exceptions.ComplexWarning,
                       stacklevel=5)
        value = np.asarray(value).real
    value = _scalar(value)
    if held:
        # (its int(), with Python's errors)
        return _intp(value)
    if isinstance(value, np.unsignedinteger):
        value = int(value)
        return value - 2 ** 64 if 2 ** 63 <= value else value
    if isinstance(value, np.floating):
        f = float(value)
        if not (_math.isfinite(f) and _INTP_MIN <= _math.trunc(f) < 2 ** 63):
            _invalid("cast", 6)
            return _INTP_MIN
        return _math.trunc(f)
    return _intp(value)


def _intp(value):
    value = int(value)
    if not _INTP_MIN <= value < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    return value


def _real(value):
    """A float argument of SciPy's compiled peak functions (a C double)."""
    if isinstance(value, np.ndarray):
        number = _held(value) if value.ndim == 0 else value
        if not isinstance(number, np.complexfloating):
            return _array_float(value)
        # (cast here, not by float(): the warning names the caller's line)
        value = number
    if isinstance(value, np.complexfloating):
        _warnings.warn("Casting complex values to real discards the imaginary part", np.exceptions.ComplexWarning,
                       stacklevel=4)
        value = value.real
    if isinstance(value, (str, bytes)) or not (hasattr(value, "__float__") or hasattr(value, "__index__")):
        module = "numpy." if isinstance(value, np.generic) else ""
        raise TypeError("must be real number, not %s%s" % (module, type(value).__name__))
    return float(value)


# (a typed memoryview's checks, for peak_widths' prominence_data: the dtype
# names in its errors are C's, on a 64-bit Linux)
_C_NAMES = {"float64": "double", "float32": "float", "int64": "long", "int32": "int", "int16": "short",
            "int8": "signed char", "uint64": "unsigned long", "uint32": "unsigned int",
            "uint16": "unsigned short", "uint8": "unsigned char", "bool": "bool",
            "complex128": "complex double", "complex64": "complex float"}
# (and a buffer's struct format characters: the C type each names)
_FORMAT_NAMES = {"b": "signed char", "B": "unsigned char", "h": "short", "H": "unsigned short", "i": "int",
                 "I": "unsigned int", "l": "long", "L": "unsigned long", "q": "long long",
                 "Q": "unsigned long long", "f": "float", "d": "double", "c": "char", "?": "bool"}


def _buffer(value, argname, dtype, cname):
    """prominence_data's arrays as SciPy takes them, a 1-D C-contiguous
    buffer of float64 (prominences) or intp (bases): an ndarray, an
    array.array, a memoryview, bytes.  Returns the values as a list."""
    if value is None:
        raise TypeError("Argument '%s' must not be None" % argname)
    if isinstance(value, np.ndarray):
        if not value.flags.c_contiguous:
            raise ValueError("ndarray is not C-contiguous")
        if value.ndim != 1:
            raise ValueError("Buffer has wrong number of dimensions (expected 1, got %d)" % value.ndim)
        name = value.dtype.name
        code = "e" if name == "float16" else "w" if value.dtype.kind == "U" else None
        if code is not None:
            raise ValueError("Does not understand character buffer dtype format string ('%s')" % code)
        if value.dtype != dtype:
            got = "Python object" if name == "object" else "'%s'" % _C_NAMES.get(name, name)
            raise ValueError("Buffer dtype mismatch, expected 'const %s' but got %s" % (cname, got))
        return value.tolist()
    try:
        view = memoryview(value)
    except TypeError:
        raise TypeError("a bytes-like object is required, not '%s'" % type(value).__name__) from None
    if not view.c_contiguous:
        raise BufferError("memoryview: underlying buffer is not C-contiguous")
    if view.ndim != 1:
        raise ValueError("Buffer has wrong number of dimensions (expected 1, got %d)" % view.ndim)
    fmt = view.format.lstrip("@")
    if fmt not in _FORMAT_NAMES:
        raise ValueError("Does not understand character buffer dtype format string ('%s')" % fmt)
    if fmt not in (("d",) if dtype is np.float64 else ("l", "q")):
        raise ValueError("Buffer dtype mismatch, expected 'const %s' but got '%s'" % (cname, _FORMAT_NAMES[fmt]))
    return view.tolist()


def _local_maxima_1d(x):
    """The local maxima of x, a flat run's middle index (rounded down), with
    each run's first and last index."""
    xs = x.tolist()
    midpoints, left_edges, right_edges = [], [], []
    i, i_max = 1, len(xs) - 1
    while i < i_max:
        if xs[i - 1] < xs[i]:
            i_ahead = i + 1
            while i_ahead < i_max and xs[i_ahead] == xs[i]:
                i_ahead += 1
            if xs[i_ahead] < xs[i]:
                left_edges.append(i)
                right_edges.append(i_ahead - 1)
                midpoints.append((i + i_ahead - 1) // 2)
                i = i_ahead
        i += 1
    return (np.array(midpoints, dtype=np.intp), np.array(left_edges, dtype=np.intp),
            np.array(right_edges, dtype=np.intp))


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


def _select_by_property(peak_properties, pmin, pmax):
    keep = np.ones(peak_properties.size, dtype=bool)
    if pmin is not None:
        keep &= (pmin <= peak_properties)
    if pmax is not None:
        keep &= (peak_properties <= pmax)
    return keep


def _select_by_peak_threshold(x, peaks, tmin, tmax):
    stacked_thresholds = np.vstack([x[peaks] - x[peaks - 1], x[peaks] - x[peaks + 1]])
    keep = np.ones(peaks.size, dtype=bool)
    if tmin is not None:
        min_thresholds = np.min(stacked_thresholds, axis=0)
        keep &= (tmin <= min_thresholds)
    if tmax is not None:
        max_thresholds = np.max(stacked_thresholds, axis=0)
        keep &= (max_thresholds <= tmax)
    return keep, stacked_thresholds[0], stacked_thresholds[1]


def _select_by_peak_distance(peaks, priority, distance):
    """Which peaks to keep so that no two are closer than distance: the
    highest first (of equal ones, as argsort orders them, the last first)."""
    distance = _real(distance)
    # (SciPy rounds up to a C integer: infinity, NaN and the out-of-range
    # become the smallest one, which removes nothing)
    d = _math.ceil(distance) if _math.isfinite(distance) else _INTP_MIN
    if not _INTP_MIN <= d < 2 ** 63:
        d = _INTP_MIN
    pk = peaks.tolist()
    n = len(pk)
    keep = [True] * n
    order = np.argsort(priority).tolist()
    for i in range(n - 1, -1, -1):
        j = order[i]
        if not keep[j]:
            continue
        k = j - 1
        while 0 <= k and pk[j] - pk[k] < d:
            keep[k] = False
            k -= 1
        k = j + 1
        while k < n and pk[k] - pk[j] < d:
            keep[k] = False
            k += 1
    return np.array(keep, dtype=bool)


def _peak_prominences(x, peaks, wlen):
    xs = x.tolist()
    n = len(xs)
    prominences, left_bases, right_bases = [], [], []
    show_warning = False
    for peak in peaks.tolist():
        i_min, i_max = 0, n - 1
        if not i_min <= peak <= i_max:
            raise ValueError(f"peak {peak} is not a valid index for `x`")
        if 2 <= wlen:
            i_min = max(peak - wlen // 2, i_min)
            i_max = min(peak + wlen // 2, i_max)
        top = xs[peak]
        i = left_base = peak
        left_min = top
        while i_min <= i and xs[i] <= top:
            if xs[i] < left_min:
                left_min, left_base = xs[i], i
            i -= 1
        i = right_base = peak
        right_min = top
        while i <= i_max and xs[i] <= top:
            if xs[i] < right_min:
                right_min, right_base = xs[i], i
            i += 1
        prominence = top - max(left_min, right_min)
        if prominence == 0:
            show_warning = True
        prominences.append(prominence)
        left_bases.append(left_base)
        right_bases.append(right_base)
    if show_warning:
        _warnings.warn("some peaks have a prominence of 0", _PeakPropertyWarning, stacklevel=3)
    return (np.array(prominences, dtype=np.float64), np.array(left_bases, dtype=np.intp),
            np.array(right_bases, dtype=np.intp))


def _peak_widths(x, peaks, rel_height, *prominence_data):
    if len(prominence_data) != 3:
        raise TypeError("_peak_widths() takes exactly 6 positional arguments (%d given)" % (3 + len(prominence_data)))
    rel_height = _real(rel_height)
    prominences = _buffer(prominence_data[0], "prominences", np.float64, "float64_t")
    left_bases = _buffer(prominence_data[1], "left_bases", np.intp, "intp_t")
    right_bases = _buffer(prominence_data[2], "right_bases", np.intp, "intp_t")
    if rel_height < 0:
        raise ValueError("`rel_height` must be greater or equal to 0.0")
    if not (peaks.shape[0] == len(prominences) == len(left_bases) == len(right_bases)):
        raise ValueError("arrays in `prominence_data` must have the same shape as `peaks`")
    xs = x.tolist()
    n = len(xs)
    widths, width_heights, left_ips, right_ips = [], [], [], []
    show_warning = False
    for peak, prominence, i_min, i_max in zip(peaks.tolist(), prominences, left_bases, right_bases):
        if not 0 <= i_min <= peak <= i_max < n:
            raise ValueError(f"prominence data is invalid for peak {peak}")
        height = xs[peak] - prominence * rel_height
        i = peak
        while i_min < i and height < xs[i]:
            i -= 1
        left_ip = float(i)
        # (a prominence below 0 puts the height above the peak: a neighbour as
        # high as the peak is no crossing, and one outside x, where SciPy reads
        # past the end of its buffer, isn't there)
        if xs[i] < height and i + 1 < n and xs[i + 1] != xs[i]:
            left_ip += (height - xs[i]) / (xs[i + 1] - xs[i])
        i = peak
        while i < i_max and height < xs[i]:
            i += 1
        right_ip = float(i)
        if xs[i] < height and 0 < i and xs[i - 1] != xs[i]:
            right_ip -= (height - xs[i]) / (xs[i - 1] - xs[i])
        width = right_ip - left_ip
        if width == 0:
            show_warning = True
        widths.append(width)
        width_heights.append(height)
        left_ips.append(left_ip)
        right_ips.append(right_ip)
    if show_warning:
        _warnings.warn("some peaks have a width of 0", _PeakPropertyWarning, stacklevel=3)
    return tuple(np.array(a, dtype=np.float64) for a in (widths, width_heights, left_ips, right_ips))


def peak_prominences(x, peaks, wlen=None):
    """Calculate the prominence of each peak in a signal.

    The prominence of a peak is how far it stands out from the surrounding
    baseline: its height above the higher of the lowest points on either side
    before a higher sample (or the end of the window of wlen samples centred
    on it).  Returns (prominences, left_bases, right_bases).
    """
    x = _arg_x_as_expected(x)
    peaks = _arg_peaks_as_expected(peaks)
    wlen = _arg_wlen_as_expected(wlen)
    return _peak_prominences(x, peaks, wlen)


def peak_widths(x, peaks, rel_height=0.5, prominence_data=None, wlen=None):
    """Calculate the width of each peak in a signal.

    The width is measured at the height rel_height * prominence below the
    peak, between the linearly interpolated points where the signal crosses
    it.  Returns (widths, width_heights, left_ips, right_ips).
    """
    x = _arg_x_as_expected(x)
    peaks = _arg_peaks_as_expected(peaks)
    if prominence_data is None:
        wlen = _arg_wlen_as_expected(wlen)
        prominence_data = _peak_prominences(x, peaks, wlen)
    return _peak_widths(x, peaks, rel_height, *prominence_data)


def find_peaks(x, height=None, threshold=None, distance=None, prominence=None, width=None, wlen=None,
               rel_height=0.5, plateau_size=None):
    """Find peaks inside a signal based on peak properties.

    A peak is a sample larger than both neighbours (of a flat plateau, its
    middle index, rounded down).  height, threshold, prominence, width and
    plateau_size are each a minimum, a (min, max) pair (either None), or
    arrays as long as x; distance is the smallest number of samples between
    peaks, the higher kept.  Returns (peaks, properties), the properties dict
    holding what the conditions given computed.
    """
    x = _arg_x_as_expected(x)
    if distance is not None and _less(distance, 1):
        raise ValueError("`distance` must be greater or equal to 1")

    peaks, left_edges, right_edges = _local_maxima_1d(x)
    properties = {}

    def select(keep):
        nonlocal peaks, properties
        peaks = peaks[keep]
        properties = {key: array[keep] for key, array in properties.items()}

    if plateau_size is not None:
        plateau_sizes = right_edges - left_edges + 1
        pmin, pmax = _unpack_condition_args(plateau_size, x, peaks)
        keep = _select_by_property(plateau_sizes, pmin, pmax)
        properties["plateau_sizes"] = plateau_sizes
        properties["left_edges"] = left_edges
        properties["right_edges"] = right_edges
        select(keep)

    if height is not None:
        peak_heights = x[peaks]
        hmin, hmax = _unpack_condition_args(height, x, peaks)
        keep = _select_by_property(peak_heights, hmin, hmax)
        properties["peak_heights"] = peak_heights
        select(keep)

    if threshold is not None:
        tmin, tmax = _unpack_condition_args(threshold, x, peaks)
        keep, left_thresholds, right_thresholds = _select_by_peak_threshold(x, peaks, tmin, tmax)
        properties["left_thresholds"] = left_thresholds
        properties["right_thresholds"] = right_thresholds
        select(keep)

    if distance is not None:
        select(_select_by_peak_distance(peaks, x[peaks], distance))

    if prominence is not None or width is not None:
        wlen = _arg_wlen_as_expected(wlen)
        properties.update(zip(["prominences", "left_bases", "right_bases"], _peak_prominences(x, peaks, wlen)))

    if prominence is not None:
        pmin, pmax = _unpack_condition_args(prominence, x, peaks)
        select(_select_by_property(properties["prominences"], pmin, pmax))

    if width is not None:
        # (before width's own checks: their errors come after the widths' warning or error)
        properties.update(zip(["widths", "width_heights", "left_ips", "right_ips"],
                              _peak_widths(x, peaks, rel_height, properties["prominences"],
                                           properties["left_bases"], properties["right_bases"])))
        wmin, wmax = _unpack_condition_args(width, x, peaks)
        select(_select_by_property(properties["widths"], wmin, wmax))

    return peaks, properties


from . import windows
from .windows import get_window

__all__ += ["windows", "get_window"]

from ._design import (
    BadCoefficients, bessel, besselap, bilinear, bilinear_zpk, buttap, butter, buttord, cheb1ap, cheb1ord,
    cheb2ap, cheb2ord, cheby1, cheby2, ellip, ellipap, ellipord, findfreqs, firwin, firwin2, freqs,
    freqs_zpk, freqz, freqz_sos, freqz_zpk, group_delay, iirdesign, iirfilter, kaiser_atten, kaiser_beta,
    kaiserord, lp2bp, lp2bp_zpk, lp2bs, lp2bs_zpk, lp2hp, lp2hp_zpk, lp2lp, lp2lp_zpk, normalize, remez,
    sos2tf, sos2zpk, sosfreqz, tf2sos, tf2zpk, zpk2sos, zpk2tf,
)

__all__ += [
    "BadCoefficients", "bessel", "besselap", "bilinear", "bilinear_zpk", "buttap", "butter", "buttord",
    "cheb1ap", "cheb1ord", "cheb2ap", "cheb2ord", "cheby1", "cheby2", "ellip", "ellipap", "ellipord",
    "findfreqs", "firwin", "firwin2", "freqs", "freqs_zpk", "freqz", "freqz_sos", "freqz_zpk",
    "group_delay", "iirdesign", "iirfilter", "kaiser_atten", "kaiser_beta", "kaiserord", "lp2bp",
    "lp2bp_zpk", "lp2bs", "lp2bs_zpk", "lp2hp", "lp2hp_zpk", "lp2lp", "lp2lp_zpk", "normalize", "remez",
    "sos2tf", "sos2zpk", "sosfreqz", "tf2sos", "tf2zpk", "zpk2sos", "zpk2tf",
]

from ._filter import (
    choose_conv_method, convolve, convolve2d, correlate, correlate2d, correlation_lags, decimate, deconvolve,
    detrend, fftconvolve, filtfilt, hilbert, lfilter, lfilter_zi, lfiltic, medfilt, medfilt2d, oaconvolve,
    order_filter, resample, resample_poly,
    savgol_coeffs, savgol_filter, sosfilt, sosfilt_zi, sosfiltfilt, upfirdn, vectorstrength, wiener,
)

__all__ += [
    "choose_conv_method", "convolve", "convolve2d", "correlate", "correlate2d", "correlation_lags",
    "decimate", "deconvolve", "detrend", "fftconvolve", "filtfilt", "hilbert", "lfilter", "lfilter_zi",
    "lfiltic", "medfilt", "medfilt2d", "oaconvolve", "order_filter", "resample", "resample_poly", "savgol_coeffs", "savgol_filter", "sosfilt", "sosfilt_zi", "sosfiltfilt",
    "upfirdn", "vectorstrength", "wiener",
]

from ._czt import CZT, ZoomFFT, czt, czt_points, zoom_fft

__all__ += ["CZT", "ZoomFFT", "czt", "czt_points", "zoom_fft"]

from ._envelope import envelope

__all__ += ["envelope"]

from ._extrema import argrelextrema, argrelmax, argrelmin

__all__ += ["argrelextrema", "argrelmax", "argrelmin"]

from ._residues import invres, invresz, residue, residuez, unique_roots

__all__ += ["invres", "invresz", "residue", "residuez", "unique_roots"]

from ._splines import (
    cspline1d, cspline1d_eval, cspline2d, qspline1d, qspline1d_eval, qspline2d, sepfir2d, symiirorder1,
    symiirorder2,
)

__all__ += [
    "cspline1d", "cspline1d_eval", "cspline2d", "qspline1d", "qspline1d_eval", "qspline2d", "sepfir2d",
    "symiirorder1", "symiirorder2",
]

from ._systems import (
    StateSpace, TransferFunction, ZerosPolesGain, abcd_normalize, bode, cont2discrete, dbode, dfreqresp,
    dimpulse, dlsim, dlti, dstep, freqresp, impulse, lsim, lti, ss2tf, ss2zpk, step, tf2ss, zpk2ss,
)

__all__ += [
    "StateSpace", "TransferFunction", "ZerosPolesGain", "abcd_normalize", "bode", "cont2discrete",
    "dbode", "dfreqresp", "dimpulse", "dlsim", "dlti", "dstep", "freqresp", "impulse", "lsim", "lti",
    "ss2tf", "ss2zpk", "step", "tf2ss", "zpk2ss",
]

from ._spectral import (
    ShortTimeFFT, check_COLA, check_NOLA, coherence, csd, istft, lombscargle, periodogram, spectrogram,
    stft, welch,
)

__all__ += [
    "ShortTimeFFT", "check_COLA", "check_NOLA", "coherence", "csd", "istft", "lombscargle", "periodogram",
    "spectrogram", "stft", "welch",
]

from ._waveforms import (
    chirp, gausspulse, max_len_seq, sawtooth, square, sweep_poly, unit_impulse,
)

__all__ += [
    "chirp", "gausspulse", "max_len_seq", "sawtooth", "square", "sweep_poly", "unit_impulse",
]

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
