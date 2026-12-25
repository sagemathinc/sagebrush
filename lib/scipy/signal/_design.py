"""Adapted from SciPy 1.18.1 signal/_filter_design.py, _fir_filter_design.py (BSD-3-Clause, see NOTICE.md)."""

import builtins
import cmath
import math
import operator
import warnings
from math import ceil, log, pi

import numpy as np
from numpy import fft as sp_fft

from scipy import optimize, special
from scipy.special import comb

from ._arraytools import _validate_fs
from ._support import _atleast, _check_backend, _fft, _isdtype, _unsupported, xp_promote


class BadCoefficients(UserWarning):
    pass


def _is_int_type(x):
    if np.ndim(x) != 0:
        return False
    try:
        operator.index(x)
    except TypeError:
        return False
    else:
        return True


def _real_dtype_for_complex(dtyp):
    if _isdtype(dtyp, "real floating"):
        return dtyp
    if dtyp == np.complex64:
        return np.float32
    elif dtyp == np.complex128:
        return np.float64
    else:
        raise ValueError(f"Unknown dtype {dtyp}.")


def _logspace(start, stop, num=50, endpoint=True, base=10.0, dtype=None):
    try:
        result_dt = np.result_type(start, stop, base)
    except ValueError:
        result_dt = np.float64
    y = np.linspace(start, stop, num=num, endpoint=endpoint, dtype=result_dt)
    yp = np.power(base, y)
    if dtype is None:
        return yp
    return yp.astype(dtype, copy=False)


def findfreqs(num, den, N, kind="ba"):
    """Find array of frequencies for computing the response of an analog filter."""
    num, den = map(np.asarray, (num, den))
    if kind == "ba":
        ep = _atleast(np.roots(den), ndim=1)
        tz = _atleast(np.roots(num), ndim=1)
    elif kind == "zp":
        ep = _atleast(den, ndim=1)
        tz = _atleast(num, ndim=1)
    else:
        raise ValueError("input must be one of {'ba', 'zp'}")
    ep = xp_float_to_complex(ep)
    tz = xp_float_to_complex(tz)
    if ep.shape[0] == 0:
        ep = np.asarray([-1000], dtype=ep.dtype)
    ez = np.concatenate((ep[np.imag(ep) >= 0], tz[(np.abs(tz) < 100000.0) & (np.imag(tz) >= 0)]))
    integ = (np.abs(ez) < 1e-10).astype(ez.dtype)
    hfreq = np.round(np.log10(np.max(3 * np.abs(np.real(ez) + integ) + 1.5 * np.imag(ez))) + 0.5)
    lfreq = np.round(np.log10(0.1 * np.min(np.abs(np.real(ez + integ)) + 2 * np.imag(ez))) - 0.5)
    w = _logspace(lfreq, hfreq, N)
    return w


def freqs(b, a, worN=200, plot=None):
    """Compute frequency response of analog filter."""
    if worN is None:
        w = findfreqs(b, a, 200)
    elif _is_int_type(worN):
        w = findfreqs(b, a, worN)
    else:
        w = _atleast(np.asarray(worN), ndim=1)
    s = 1j * w
    h = np.polyval(b, s) / np.polyval(a, s)
    if plot is not None:
        plot(w, h)
    return (w, h)


def freqs_zpk(z, p, k, worN=200):
    """Compute frequency response of analog filter."""
    z, p = map(np.asarray, (z, p))
    k = np.asarray(k, dtype=np.float64)
    if np.size(k) > 1:
        raise ValueError("k must be a single scalar gain")
    if worN is None:
        w = findfreqs(z, p, 200, kind="zp")
    elif _is_int_type(worN):
        w = findfreqs(z, p, worN, kind="zp")
    else:
        w = worN
    w = _atleast(np.asarray(w), ndim=1)
    s = 1j * w
    num = npp_polyvalfromroots(s, z)
    den = npp_polyvalfromroots(s, p)
    h = k * num / den
    return (w, h)


def freqz(b, a=1, worN=512, whole=False, plot=None, fs=2 * pi, include_nyquist=False):
    """Compute the frequency response of a digital filter."""
    b, a = map(np.asarray, (b, a))
    if _isdtype(a.dtype, "integral"):
        a = a.astype(np.float64)
    res_dtype = np.result_type(b, a)
    real_dtype = _real_dtype_for_complex(res_dtype)
    b = _atleast(b, ndim=1)
    a = _atleast(a, ndim=1)
    fs = _validate_fs(fs, allow_none=False)
    if worN is None:
        worN = 512
    h = None
    if _is_int_type(worN):
        N = operator.index(worN)
        del worN
        if N < 0:
            raise ValueError(f"worN must be nonnegative, got {N}")
        lastpoint = 2 * pi if whole else pi
        w = np.linspace(0, lastpoint, N, endpoint=include_nyquist and (not whole), dtype=real_dtype)
        n_fft = N if whole else 2 * (N - 1) if include_nyquist else 2 * N
        if np.size(a) == 1 and (b.ndim == 1 or b.shape[-1] == 1) and (n_fft >= b.shape[0]) and (n_fft > 0):
            if _isdtype(b.dtype, "real floating") and _isdtype(a.dtype, "real floating"):
                fft_func = sp_fft.rfft
            else:
                fft_func = _fft
            h = fft_func(b, n=n_fft, axis=0)
            h = h[: min(N, h.shape[0]), ...]
            h /= a
            if fft_func is sp_fft.rfft and whole:
                stop = None if n_fft % 2 == 1 else -1
                h_flipped = np.flip(h[1:stop, ...], axis=0)
                h = np.concatenate((h, np.conj(h_flipped)))
            if b.ndim > 1:
                h = h[..., 0]
                h = np.moveaxis(h, 0, -1)
    else:
        if isinstance(worN, complex):
            worN = worN.real
        w = _atleast(np.asarray(worN, dtype=res_dtype), ndim=1)
        if _isdtype(w.dtype, "integral"):
            w = w.astype(np.float64)
        del worN
        w = 2 * pi * w / fs
    if h is None:
        zm1 = np.exp(-1j * w)
        h = npp_polyval(zm1, b, tensor=False) / npp_polyval(zm1, a, tensor=False)
    w = w * (fs / (2 * pi))
    if plot is not None:
        plot(w, h)
    return (w, h)


def freqz_zpk(z, p, k, worN=512, whole=False, fs=2 * pi):
    """Compute the frequency response of a digital filter in ZPK form."""
    z, p = map(np.asarray, (z, p))
    z = _atleast(z, ndim=1)
    p = _atleast(p, ndim=1)
    res_dtype = np.result_type(z, p)
    res_dtype = np.float64 if res_dtype in (np.float64, np.complex128) else np.float32
    fs = _validate_fs(fs, allow_none=False)
    if whole:
        lastpoint = 2 * pi
    else:
        lastpoint = pi
    if worN is None:
        w = np.linspace(0, lastpoint, 512, endpoint=False, dtype=res_dtype)
    elif _is_int_type(worN):
        w = np.linspace(0, lastpoint, worN, endpoint=False, dtype=res_dtype)
    else:
        w = np.asarray(worN)
        if _isdtype(w.dtype, "integral"):
            w = w.astype(np.float64)
        w = _atleast(w, ndim=1)
        w = 2 * pi * w / fs
    zm1 = np.exp(1j * w)
    func = npp_polyvalfromroots
    h = np.asarray(k, dtype=res_dtype) * func(zm1, z) / func(zm1, p)
    w = w * (fs / (2 * pi))
    return (w, h)


def group_delay(system, w=512, whole=False, fs=2 * pi):
    """Compute the group delay of a digital filter."""
    b, a = map(np.atleast_1d, system)
    if w is None:
        w = 512
    fs = _validate_fs(fs, allow_none=False)
    if _is_int_type(w):
        if whole:
            w = np.linspace(0, 2 * pi, w, endpoint=False)
        else:
            w = np.linspace(0, pi, w, endpoint=False)
    else:
        w = np.atleast_1d(w)
        w = 2 * pi * w / fs
    c = np.convolve(b, np.conjugate(a[::-1]))
    cr = c * np.arange(c.size)
    z = np.exp(-1j * w)
    num = np.polyval(cr[::-1], z)
    den = np.polyval(c[::-1], z)
    gd = np.real(num / den) - a.size + 1
    singular = ~np.isfinite(gd)
    near_singular = np.absolute(den) < 10 * EPSILON
    if np.any(singular):
        gd[singular] = 0
        warnings.warn(
            f"The group delay is singular at frequencies [{', '.join((f'{ws:.3f}' for ws in w[singular]))}], setting to 0",
            stacklevel=2,
        )
    elif np.any(near_singular):
        warnings.warn(
            f"The filter's denominator is extremely small at frequencies [{', '.join((f'{ws:.3f}' for ws in w[near_singular]))}], around which a singularity may be present",
            stacklevel=2,
        )
    w = w * (fs / (2 * np.pi))
    return (np.asarray(w), np.asarray(gd))


def _validate_sos(sos):
    sos = np.asarray(sos)
    sos = _atleast(sos, ndim=2)
    if sos.ndim != 2:
        raise ValueError("sos array must be 2D")
    n_sections, m = sos.shape
    if m != 6:
        raise ValueError("sos array must be shape (n_sections, 6)")
    if not np.all(sos[:, 3] == 1):
        raise ValueError("sos[:, 3] should be all ones")
    return (sos, n_sections)


def freqz_sos(sos, worN=512, whole=False, fs=2 * pi):
    """Compute the frequency response of a digital filter in SOS format."""
    fs = _validate_fs(fs, allow_none=False)
    sos, n_sections = _validate_sos(sos)
    if n_sections == 0:
        raise ValueError("Cannot compute frequencies with no sections")
    h = 1.0
    for j in range(sos.shape[0]):
        row = sos[j, :]
        w, rowh = freqz(row[:3], row[3:], worN=worN, whole=whole, fs=fs)
        h *= rowh
    return (w, h)


def sosfreqz(*args, **kwargs):
    """Compute the frequency response of a digital filter in SOS format (legacy)."""
    return freqz_sos(*args, **kwargs)


def _cplxreal(z, tol=None):
    z = np.atleast_1d(z)
    if z.size == 0:
        return (z, z)
    elif z.ndim != 1:
        raise ValueError("_cplxreal only accepts 1-D input")
    if tol is None:
        tol = 100 * np.finfo((1.0 * z).dtype).eps
    z = z[np.lexsort((abs(z.imag), z.real))]
    real_indices = abs(z.imag) <= tol * abs(z)
    zr = z[real_indices].real
    if len(zr) == len(z):
        return (np.array([]), zr)
    z = z[~real_indices]
    zp = z[z.imag > 0]
    zn = z[z.imag < 0]
    if len(zp) != len(zn):
        raise ValueError("Array contains complex value with no matching conjugate.")
    same_real = np.diff(zp.real) <= tol * abs(zp[:-1])
    diffs = np.diff(np.concatenate(([0], same_real, [0])))
    run_starts = np.nonzero(diffs > 0)[0]
    run_stops = np.nonzero(diffs < 0)[0]
    for i in range(len(run_starts)):
        start = run_starts[i]
        stop = run_stops[i] + 1
        for chunk in (zp[start:stop], zn[start:stop]):
            chunk[...] = chunk[np.lexsort([abs(chunk.imag)])]
    if any(abs(zp - zn.conj()) > tol * abs(zn)):
        raise ValueError("Array contains complex value with no matching conjugate.")
    zc = (zp + zn.conj()) / 2
    return (zc, zr)


def tf2zpk(b, a):
    """Return zero, pole, gain (z, p, k) representation from a numerator, denominator representation of a linear filter."""
    b, a = normalize(b, a)
    a, b = xp_promote(a, b, force_floating=True)
    k = b[0]
    b = b / b[0]
    # (a constant polynomial has no roots, of its own dtype)
    z = np.roots(b) if len(b) > 1 else np.zeros(0, b.dtype)
    p = np.roots(a) if len(a) > 1 else np.zeros(0, a.dtype)
    return (z, p, k)


def zpk2tf(z, p, k):
    """Return polynomial transfer function representation from zeros and poles."""
    z, p = map(np.asarray, (z, p))
    k = np.asarray(k, dtype=np.result_type(np.real(z), np.real(p), k))
    if _isdtype(k.dtype, "integral"):
        k = k.astype(np.float64)
    z = _atleast(z, ndim=1)
    k = _atleast(k, ndim=1)
    if z.ndim > 1:
        temp = _poly(z[0, ...])
        result_dtype = np.result_type(temp, k)
        b = np.empty((z.shape[0], z.shape[1] + 1), dtype=result_dtype)
        if k.shape[0] == 1:
            k = [k[0]] * z.shape[0]
        for i in range(z.shape[0]):
            k_i = np.asarray(k[i], dtype=result_dtype)
            poly_i = np.asarray(_poly(z[i, ...]), dtype=result_dtype)
            b_i = k_i * poly_i
            b[i, ...] = b_i
    else:
        b = np.multiply(k, _poly(z))
    a = _poly(p)
    a = _atleast(np.asarray(a), ndim=1)
    return (b, a)


def tf2sos(b, a, pairing=None, *, analog=False):
    """Return second-order sections from transfer function representation."""
    return zpk2sos(*tf2zpk(b, a), pairing=pairing, analog=analog)


def sos2tf(sos):
    """Return a single transfer function from a series of second-order sections."""
    sos = np.asarray(sos)
    result_type = sos.dtype
    if _isdtype(result_type, "integral"):
        result_type = np.float64
    b = np.asarray([1], dtype=result_type)
    a = np.asarray([1], dtype=result_type)
    n_sections = sos.shape[0]
    for section in range(n_sections):
        b = np.polymul(b, sos[section, :3])
        a = np.polymul(a, sos[section, 3:])
    return (b, a)


def sos2zpk(sos):
    """Return zeros, poles, and gain of a series of second-order sections."""
    sos = np.asarray(sos)
    n_sections = sos.shape[0]
    z = np.zeros(n_sections * 2, dtype=np.complex128)
    p = np.zeros(n_sections * 2, dtype=np.complex128)
    k = 1.0
    for section in range(n_sections):
        zpk = tf2zpk(sos[section, :3], sos[section, 3:])
        z[slice(2 * section, 2 * section + zpk[0].shape[0])] = zpk[0]
        p[slice(2 * section, 2 * section + zpk[1].shape[0])] = zpk[1]
        k *= zpk[2]
    return (z, p, k)


def _nearest_real_complex_idx(fro, to, which):
    assert which in ("real", "complex", "any")
    order = np.argsort(np.abs(fro - to))
    if which == "any":
        return order[0]
    else:
        mask = _isreal(fro[order])
        if which == "complex":
            mask = ~mask
        return order[np.nonzero(mask)[0][0]]


def _single_zpksos(z, p, k):
    sos = np.zeros(6)
    b, a = zpk2tf(z, p, k)
    sos[3 - len(b) : 3] = b
    sos[6 - len(a) : 6] = a
    return sos


def zpk2sos(z, p, k, pairing=None, *, analog=False):
    """Return second-order sections from zeros, poles, and gain of a system."""
    z, p = map(np.asarray, (z, p))
    k = np.asarray(k)
    if pairing is None:
        pairing = "minimal" if analog else "nearest"
    valid_pairings = ["nearest", "keep_odd", "minimal"]
    if pairing not in valid_pairings:
        raise ValueError(f"pairing must be one of {valid_pairings}, not {pairing}")
    if analog and pairing != "minimal":
        raise ValueError('for analog zpk2sos conversion, pairing must be "minimal"')
    if len(z) == len(p) == 0:
        if not analog:
            return np.asarray(np.asarray([[k, 0.0, 0.0, 1.0, 0.0, 0.0]]))
        else:
            return np.asarray(np.asarray([[0.0, 0.0, k, 0.0, 0.0, 1.0]]))
    if pairing != "minimal":
        p = np.concatenate((p, np.zeros(max(len(z) - len(p), 0))))
        z = np.concatenate((z, np.zeros(max(len(p) - len(z), 0))))
        n_sections = (max(len(p), len(z)) + 1) // 2
        if len(p) % 2 == 1 and pairing == "nearest":
            p = np.concatenate((p, [0.0]))
            z = np.concatenate((z, [0.0]))
        assert len(p) == len(z)
    else:
        if len(p) < len(z):
            raise ValueError("for analog zpk2sos conversion, must have len(p)>=len(z)")
        n_sections = (len(p) + 1) // 2
    z = np.concatenate(_cplxreal(z))
    p = np.concatenate(_cplxreal(p))
    if not _isreal(k):
        raise ValueError("k must be real")
    k = k.real
    if not analog:

        def idx_worst(p):
            return np.argmin(np.abs(1 - np.abs(p)))
    else:

        def idx_worst(p):
            return np.argmin(np.abs(np.real(p)))

    sos = np.zeros((n_sections, 6))
    for si in range(n_sections - 1, -1, -1):
        p1_idx = idx_worst(p)
        p1 = p[p1_idx]
        p = np.delete(p, p1_idx)
        if _isreal(p1) and _isreal(p).sum() == 0:
            if pairing != "minimal":
                z1_idx = _nearest_real_complex_idx(z, p1, "real")
                z1 = z[z1_idx]
                z = np.delete(z, z1_idx)
                sos[si] = _single_zpksos([z1, 0], [p1, 0], 1)
            elif len(z) > 0:
                z1_idx = _nearest_real_complex_idx(z, p1, "real")
                z1 = z[z1_idx]
                z = np.delete(z, z1_idx)
                sos[si] = _single_zpksos([z1], [p1], 1)
            else:
                sos[si] = _single_zpksos([], [p1], 1)
        elif len(p) + 1 == len(z) and (not _isreal(p1)) and (_isreal(p).sum() == 1) and (_isreal(z).sum() == 1):
            z1_idx = _nearest_real_complex_idx(z, p1, "complex")
            z1 = z[z1_idx]
            z = np.delete(z, z1_idx)
            sos[si] = _single_zpksos([z1, np.conj(z1)], [p1, np.conj(p1)], 1)
        else:
            if _isreal(p1):
                prealidx = np.flatnonzero(_isreal(p))
                p2_idx = prealidx[idx_worst(p[prealidx])]
                p2 = p[p2_idx]
                p = np.delete(p, p2_idx)
            else:
                p2 = np.conj(p1)
            if len(z) > 0:
                z1_idx = _nearest_real_complex_idx(z, p1, "any")
                z1 = z[z1_idx]
                z = np.delete(z, z1_idx)
                if not _isreal(z1):
                    sos[si] = _single_zpksos([z1, np.conj(z1)], [p1, p2], 1)
                elif len(z) > 0:
                    z2_idx = _nearest_real_complex_idx(z, p1, "real")
                    z2 = z[z2_idx]
                    assert _isreal(z2)
                    z = np.delete(z, z2_idx)
                    sos[si] = _single_zpksos([z1, z2], [p1, p2], 1)
                else:
                    sos[si] = _single_zpksos([z1], [p1, p2], 1)
            else:
                sos[si] = _single_zpksos([], [p1, p2], 1)
    assert len(p) == len(z) == 0
    del p, z
    sos[0][:3] *= k
    return np.asarray(sos)


def _align_nums(nums):
    try:
        nums = np.asarray(nums)
        if not _isdtype(nums.dtype, "numeric"):
            raise ValueError("dtype of numerator is non-numeric")
        return nums
    except ValueError:
        nums = [_atleast(np.asarray(num), ndim=1) for num in nums]
        max_width = max((np.size(num) for num in nums))
        aligned_nums = np.zeros((len(nums), max_width))
        for index, num in enumerate(nums):
            aligned_nums[index, -num.size :] = num
        return aligned_nums


def normalize(b, a):
    """Normalize numerator/denominator of a continuous-time transfer function."""
    den = np.asarray(a)
    den = _atleast(den, ndim=1)
    num = np.asarray(b)
    num = _atleast(_align_nums(num), ndim=2)
    if den.ndim != 1:
        raise ValueError("Denominator polynomial must be rank-1 array.")
    if num.ndim > 2:
        raise ValueError("Numerator polynomial must be rank-1 or rank-2 array.")
    if np.all(den == 0):
        raise ValueError("Denominator must have at least on nonzero element.")
    den = _trim_zeros(den, "f")
    num, den = (num / den[0], den / den[0])
    leading_zeros = 0
    for j in range(num.shape[-1]):
        col = num[:, j]
        if np.all(np.abs(col) <= 1e-14):
            leading_zeros += 1
        else:
            break
    if leading_zeros > 0:
        warnings.warn(
            "Badly conditioned filter coefficients (numerator): the results may be meaningless",
            BadCoefficients,
            stacklevel=2,
        )
        if leading_zeros == num.shape[1]:
            leading_zeros -= 1
        num = num[:, leading_zeros:]
    if num.shape[0] == 1:
        num = num[0, :]
    return (num, den)


def lp2lp(b, a, wo=1.0):
    """Transform a lowpass filter prototype to a different frequency."""
    a, b = map(np.asarray, (a, b))
    a, b = xp_promote(a, b, force_floating=True)
    a = _atleast(a, ndim=1)
    b = _atleast(b, ndim=1)
    try:
        wo = float(wo)
    except TypeError:
        wo = float(wo[0])
    d = a.shape[0]
    n = b.shape[0]
    M = max((d, n))
    pwo = wo ** np.arange(M - 1, -1, -1, dtype=np.float64)
    start1 = max((n - d, 0))
    start2 = max((d - n, 0))
    b = b * pwo[start1] / pwo[start2:]
    a = a * pwo[start1] / pwo[start1:]
    return normalize(b, a)


def _resize(a, new_shape):
    a = np.reshape(a, (-1,))
    new_size = 1
    for dim_length in new_shape:
        new_size *= dim_length
        if dim_length < 0:
            raise ValueError("all elements of `new_shape` must be non-negative")
    if np.size(a) == 0 or new_size == 0:
        return np.zeros_like(a, shape=new_shape)
    repeats = -(-new_size // np.size(a))
    a = np.concatenate((a,) * repeats)[:new_size]
    return np.reshape(a, new_shape)


def lp2hp(b, a, wo=1.0):
    """Transform a lowpass filter prototype to a highpass filter."""
    a, b = map(np.asarray, (a, b))
    a, b = xp_promote(a, b, force_floating=True)
    a = _atleast(a, ndim=1)
    b = _atleast(b, ndim=1)
    try:
        wo = float(wo)
    except TypeError:
        wo = float(wo[0])
    d = a.shape[0]
    n = b.shape[0]
    if wo != 1:
        pwo = wo ** np.arange(max((d, n)), dtype=b.dtype)
    else:
        pwo = np.ones(max((d, n)), dtype=b.dtype)
    if d >= n:
        outa = np.flip(a) * pwo
        outb = _resize(b, (d,))
        outb[n:] = 0.0
        outb[:n] = np.flip(b) * pwo[:n]
    else:
        outb = np.flip(b) * pwo
        outa = _resize(a, (n,))
        outa[d:] = 0.0
        outa[:d] = np.flip(a) * pwo[:d]
    return normalize(outb, outa)


def lp2bp(b, a, wo=1.0, bw=1.0):
    """Transform a lowpass filter prototype to a bandpass filter."""
    a, b = map(np.asarray, (a, b))
    a, b = xp_promote(a, b, force_floating=True)
    a = _atleast(a, ndim=1)
    b = _atleast(b, ndim=1)
    D = a.shape[0] - 1
    N = b.shape[0] - 1
    ma = max([N, D])
    Np = N + ma
    Dp = D + ma
    bprime = np.empty(Np + 1, dtype=b.dtype)
    aprime = np.empty(Dp + 1, dtype=a.dtype)
    wosq = wo * wo
    for j in range(Np + 1):
        val = 0.0
        for i in range(0, N + 1):
            for k in range(0, i + 1):
                if ma - i + 2 * k == j:
                    val += comb(i, k) * b[N - i] * wosq ** (i - k) / bw**i
        bprime[Np - j] = val
    for j in range(Dp + 1):
        val = 0.0
        for i in range(0, D + 1):
            for k in range(0, i + 1):
                if ma - i + 2 * k == j:
                    val += comb(i, k) * a[D - i] * wosq ** (i - k) / bw**i
        aprime[Dp - j] = val
    return normalize(bprime, aprime)


def lp2bs(b, a, wo=1.0, bw=1.0):
    """Transform a lowpass filter prototype to a bandstop filter."""
    a, b = map(np.asarray, (a, b))
    a, b = xp_promote(a, b, force_floating=True)
    a = _atleast(a, ndim=1)
    b = _atleast(b, ndim=1)
    D = a.shape[0] - 1
    N = b.shape[0] - 1
    M = max([N, D])
    Np = M + M
    Dp = M + M
    bprime = np.empty(Np + 1, dtype=b.dtype)
    aprime = np.empty(Dp + 1, dtype=a.dtype)
    wosq = wo * wo
    for j in range(Np + 1):
        val = 0.0
        for i in range(0, N + 1):
            for k in range(0, M - i + 1):
                if i + 2 * k == j:
                    val += comb(M - i, k) * b[N - i] * wosq ** (M - i - k) * bw**i
        bprime[Np - j] = val
    for j in range(Dp + 1):
        val = 0.0
        for i in range(0, D + 1):
            for k in range(0, M - i + 1):
                if i + 2 * k == j:
                    val += comb(M - i, k) * a[D - i] * wosq ** (M - i - k) * bw**i
        aprime[Dp - j] = val
    return normalize(bprime, aprime)


def bilinear(b, a, fs=1.0):
    """Calculate a digital IIR filter from an analog transfer function by utilizing the bilinear transform."""
    b, a = map(np.asarray, (b, a))
    b, a = (np.atleast_1d(b), np.atleast_1d(a))
    if not a.ndim == 1:
        raise ValueError(f"Parameter a is not a 1d array since a.shape={a.shape!r}")
    if not b.ndim == 1:
        raise ValueError(f"Parameter b is not a 1d array since b.shape={b.shape!r}")
    b, a = (_trim_zeros(b, "f"), _trim_zeros(a, "f"))
    fs = _validate_fs(fs, allow_none=False)
    fac = np.sqrt(fs * 2)
    zp1 = np.polynomial.Polynomial((+1, 1)) / fac
    zm1 = np.polynomial.Polynomial((-1, 1)) * fac
    N = max(len(a), len(b)) - 1
    numerator = sum((b_ * zp1 ** (N - q) * zm1**q for q, b_ in enumerate(b[::-1])))
    denominator = sum((a_ * zp1 ** (N - p) * zm1**p for p, a_ in enumerate(a[::-1])))
    return normalize(np.asarray(numerator.coef[::-1].copy()), np.asarray(denominator.coef[::-1].copy()))


def _validate_gpass_gstop(gpass, gstop):
    if gpass <= 0.0:
        raise ValueError("gpass should be larger than 0.0")
    elif gstop <= 0.0:
        raise ValueError("gstop should be larger than 0.0")
    elif gpass > gstop:
        raise ValueError("gpass should be smaller than gstop")


def iirdesign(wp, ws, gpass, gstop, analog=False, ftype="ellip", output="ba", fs=None):
    """Complete IIR digital and analog filter design."""
    wp, ws = map(np.asarray, (wp, ws))
    try:
        ordfunc = filter_dict[ftype][1]
    except KeyError as e:
        raise ValueError(f"Invalid IIR filter type: {ftype}") from e
    except IndexError as e:
        raise ValueError(f"{ftype} does not have order selection. Use iirfilter function.") from e
    _validate_gpass_gstop(gpass, gstop)
    wp = _atleast(wp, ndim=1)
    ws = _atleast(ws, ndim=1)
    fs = _validate_fs(fs, allow_none=True)
    if wp.shape[0] != ws.shape[0] or wp.shape not in [(1,), (2,)]:
        raise ValueError(
            f"wp and ws must have one or two elements each, and the same shape, got {wp.shape} and {ws.shape}"
        )
    if np.any(wp <= 0) or np.any(ws <= 0):
        raise ValueError("Values for wp, ws must be greater than 0")
    if not analog:
        if fs is None:
            if np.any(wp >= 1) or np.any(ws >= 1):
                raise ValueError("Values for wp, ws must be less than 1")
        elif np.any(wp >= fs / 2) or np.any(ws >= fs / 2):
            raise ValueError(f"Values for wp, ws must be less than fs/2 (fs={fs} -> fs/2={fs / 2})")
    if wp.shape[0] == 2:
        if not (ws[0] < wp[0] and wp[1] < ws[1] or (wp[0] < ws[0] and ws[1] < wp[1])):
            raise ValueError("Passband must lie strictly inside stopband or vice versa")
    band_type = 2 * (wp.shape[0] - 1)
    band_type += 1
    if wp[0] >= ws[0]:
        band_type += 1
    btype = {1: "lowpass", 2: "highpass", 3: "bandstop", 4: "bandpass"}[band_type]
    N, Wn = ordfunc(wp, ws, gpass, gstop, analog=analog, fs=fs)
    return iirfilter(N, Wn, rp=gpass, rs=gstop, analog=analog, btype=btype, ftype=ftype, output=output, fs=fs)


def iirfilter(N, Wn, rp=None, rs=None, btype="band", analog=False, ftype="butter", output="ba", fs=None):
    """IIR digital and analog filter design given order and critical points."""
    Wn = np.asarray(Wn, dtype=np.float64)
    fs = _validate_fs(fs, allow_none=True)
    ftype, btype, output = (x.lower() for x in (ftype, btype, output))
    if fs is not None:
        if analog:
            raise ValueError("fs cannot be specified for an analog filter")
        Wn = Wn / (fs / 2)
    if np.any(Wn <= 0):
        raise ValueError("filter critical frequencies must be greater than 0")
    if np.size(Wn) > 1 and (not Wn[0] < Wn[1]):
        raise ValueError("Wn[0] must be less than Wn[1]")
    try:
        btype = band_dict[btype]
    except KeyError as e:
        raise ValueError(f"'{btype}' is an invalid bandtype for filter.") from e
    try:
        typefunc = filter_dict[ftype][0]
    except KeyError as e:
        raise ValueError(f"'{ftype}' is not a valid basic IIR filter.") from e
    if output not in ["ba", "zpk", "sos"]:
        raise ValueError(f"'{output}' is not a valid output form.")
    if rp is not None and rp < 0:
        raise ValueError("passband ripple (rp) must be positive")
    if rs is not None and rs < 0:
        raise ValueError("stopband attenuation (rs) must be positive")
    if typefunc == buttap:
        z, p, k = typefunc(N)
    elif typefunc == besselap:
        z, p, k = typefunc(N, norm=bessel_norms[ftype])
    elif typefunc == cheb1ap:
        if rp is None:
            raise ValueError("passband ripple (rp) must be provided to design a Chebyshev I filter.")
        z, p, k = typefunc(N, rp)
    elif typefunc == cheb2ap:
        if rs is None:
            raise ValueError("stopband attenuation (rs) must be provided to design a Chebyshev II filter.")
        z, p, k = typefunc(N, rs)
    elif typefunc == ellipap:
        if rs is None or rp is None:
            raise ValueError("Both rp and rs must be provided to design an elliptic filter.")
        z, p, k = typefunc(N, rp, rs)
    else:
        raise NotImplementedError(f"'{ftype}' not implemented in iirfilter.")
    if not analog:
        if np.any(Wn <= 0) or np.any(Wn >= 1):
            if fs is not None:
                raise ValueError(
                    f"Digital filter critical frequencies must be 0 < Wn < fs/2 (fs={fs} -> fs/2={fs / 2})"
                )
            raise ValueError("Digital filter critical frequencies must be 0 < Wn < 1")
        fs = 2.0
        warped = 2 * fs * np.tan(np.pi * Wn / fs)
    else:
        warped = Wn
    if btype in ("lowpass", "highpass"):
        if np.size(Wn) != 1:
            raise ValueError("Must specify a single critical frequency Wn for lowpass or highpass filter")
        if btype == "lowpass":
            z, p, k = lp2lp_zpk(z, p, k, wo=warped)
        elif btype == "highpass":
            z, p, k = lp2hp_zpk(z, p, k, wo=warped)
    elif btype in ("bandpass", "bandstop"):
        try:
            bw = warped[1] - warped[0]
            wo = np.sqrt(warped[0] * warped[1])
        except IndexError as e:
            raise ValueError("Wn must specify start and stop frequencies for bandpass or bandstop filter") from e
        if btype == "bandpass":
            z, p, k = lp2bp_zpk(z, p, k, wo=wo, bw=bw)
        elif btype == "bandstop":
            z, p, k = lp2bs_zpk(z, p, k, wo=wo, bw=bw)
    else:
        raise NotImplementedError(f"'{btype}' not implemented in iirfilter.")
    if not analog:
        z, p, k = bilinear_zpk(z, p, k, fs=fs)
    if output == "zpk":
        # Polynomial root estimates and Bessel-function zeros can differ
        # in their last bits, which the digital scalar gain exposes.
        if typefunc == besselap and not analog and N > 1:
            _unsupported("digital Bessel zpk gain from polynomial roots")
        return (z, p, k)
    elif output == "ba":
        return zpk2tf(z, p, k)
    elif output == "sos":
        return zpk2sos(z, p, k, analog=analog)


def _relative_degree(z, p):
    degree = p.shape[0] - z.shape[0]
    if degree < 0:
        raise ValueError("Improper transfer function. Must have at least as many poles as zeros.")
    else:
        return degree


def bilinear_zpk(z, p, k, fs):
    """Return a digital IIR filter from an analog one using a bilinear transform."""
    z, p = map(np.asarray, (z, p))
    z = _atleast(z, ndim=1)
    p = _atleast(p, ndim=1)
    fs = _validate_fs(fs, allow_none=False)
    degree = _relative_degree(z, p)
    fs2 = 2.0 * fs
    z_z = (fs2 + z) / (fs2 - z)
    p_z = (fs2 + p) / (fs2 - p)
    z_z = np.concatenate((z_z, -np.ones(degree)))
    k_z = k * np.real(np.prod(fs2 - z) / np.prod(fs2 - p))
    return (z_z, p_z, k_z)


def lp2lp_zpk(z, p, k, wo=1.0):
    """Transform a lowpass filter prototype to a different frequency."""
    z, p = map(np.asarray, (z, p))
    z = _atleast(z, ndim=1)
    p = _atleast(p, ndim=1)
    wo = float(wo)
    degree = _relative_degree(z, p)
    z_lp = wo * z
    p_lp = wo * p
    k_lp = k * wo**degree
    return (z_lp, p_lp, k_lp)


def lp2hp_zpk(z, p, k, wo=1.0):
    """Transform a lowpass filter prototype to a highpass filter."""
    z, p = map(np.asarray, (z, p))
    z = _atleast(z, ndim=1)
    p = _atleast(p, ndim=1)
    wo = float(wo)
    degree = _relative_degree(z, p)
    z_hp = wo / z
    p_hp = wo / p
    z_hp = np.concatenate((z_hp, np.zeros(degree)))
    k_hp = k * np.real(np.prod(-z) / np.prod(-p))
    return (z_hp, p_hp, k_hp)


def lp2bp_zpk(z, p, k, wo=1.0, bw=1.0):
    """Transform a lowpass filter prototype to a bandpass filter."""
    z, p = map(np.asarray, (z, p))
    z, p = xp_promote(z, p, force_floating=True)
    z = _atleast(z, ndim=1)
    p = _atleast(p, ndim=1)
    wo = float(wo)
    bw = float(bw)
    degree = _relative_degree(z, p)
    z_lp = z * bw / 2
    p_lp = p * bw / 2
    z_lp = z_lp.astype(np.complex128)
    p_lp = p_lp.astype(np.complex128)
    z_bp = np.concatenate((z_lp + np.sqrt(z_lp**2 - wo**2), z_lp - np.sqrt(z_lp**2 - wo**2)))
    p_bp = np.concatenate((p_lp + np.sqrt(p_lp**2 - wo**2), p_lp - np.sqrt(p_lp**2 - wo**2)))
    z_bp = np.concatenate((z_bp, np.zeros(degree)))
    k_bp = k * bw**degree
    return (z_bp, p_bp, k_bp)


def lp2bs_zpk(z, p, k, wo=1.0, bw=1.0):
    """Transform a lowpass filter prototype to a bandstop filter."""
    z, p = map(np.asarray, (z, p))
    z, p = xp_promote(z, p, force_floating=True)
    z = _atleast(z, ndim=1)
    p = _atleast(p, ndim=1)
    wo = float(wo)
    bw = float(bw)
    degree = _relative_degree(z, p)
    z_hp = bw / 2 / z
    p_hp = bw / 2 / p
    z_hp = z_hp.astype(np.complex128)
    p_hp = p_hp.astype(np.complex128)
    z_bs = np.concatenate((z_hp + np.sqrt(z_hp**2 - wo**2), z_hp - np.sqrt(z_hp**2 - wo**2)))
    p_bs = np.concatenate((p_hp + np.sqrt(p_hp**2 - wo**2), p_hp - np.sqrt(p_hp**2 - wo**2)))
    z_bs = np.concatenate((z_bs, np.full(degree, +1j * wo)))
    z_bs = np.concatenate((z_bs, np.full(degree, -1j * wo)))
    k_bs = k * np.real(np.prod(-z) / np.prod(-p))
    return (z_bs, p_bs, k_bs)


def butter(N, Wn, btype="low", analog=False, output="ba", fs=None):
    """Butterworth digital and analog filter design."""
    return iirfilter(N, Wn, btype=btype, analog=analog, output=output, ftype="butter", fs=fs)


def cheby1(N, rp, Wn, btype="low", analog=False, output="ba", fs=None):
    """Chebyshev type I digital and analog filter design."""
    return iirfilter(N, Wn, rp=rp, btype=btype, analog=analog, output=output, ftype="cheby1", fs=fs)


def cheby2(N, rs, Wn, btype="low", analog=False, output="ba", fs=None):
    """Chebyshev type II digital and analog filter design."""
    return iirfilter(N, Wn, rs=rs, btype=btype, analog=analog, output=output, ftype="cheby2", fs=fs)


def ellip(N, rp, rs, Wn, btype="low", analog=False, output="ba", fs=None):
    """Elliptic (Cauer) digital and analog filter design."""
    return iirfilter(N, Wn, rs=rs, rp=rp, btype=btype, analog=analog, output=output, ftype="elliptic", fs=fs)


def bessel(N, Wn, btype="low", analog=False, output="ba", norm="phase", fs=None):
    """Bessel/Thomson digital and analog filter design."""
    return iirfilter(N, Wn, btype=btype, analog=analog, output=output, ftype="bessel_" + norm, fs=fs)


def band_stop_obj(wp, ind, passb, stopb, gpass, gstop, type):
    """Band Stop Objective Function for order minimization."""
    _validate_gpass_gstop(gpass, gstop)
    passbC = passb.copy()
    passbC[ind] = wp
    nat = stopb * (passbC[0] - passbC[1]) / (stopb**2 - passbC[0] * passbC[1])
    nat = min(abs(nat))
    if type == "butter":
        GSTOP = 10 ** (0.1 * abs(gstop))
        GPASS = 10 ** (0.1 * abs(gpass))
        n = np.log10((GSTOP - 1.0) / (GPASS - 1.0)) / (2 * np.log10(nat))
    elif type == "cheby":
        GSTOP = 10 ** (0.1 * abs(gstop))
        GPASS = 10 ** (0.1 * abs(gpass))
        n = np.arccosh(np.sqrt((GSTOP - 1.0) / (GPASS - 1.0))) / np.arccosh(nat)
    elif type == "ellip":
        GSTOP = 10 ** (0.1 * gstop)
        GPASS = 10 ** (0.1 * gpass)
        arg1 = np.sqrt((GPASS - 1.0) / (GSTOP - 1.0))
        arg0 = 1.0 / nat
        d0 = special.ellipk([arg0**2, 1 - arg0**2])
        d1 = special.ellipk([arg1**2, 1 - arg1**2])
        n = d0[0] * d1[1] / (d0[1] * d1[0])
    else:
        raise ValueError(f"Incorrect type: {type}")
    return n


def _pre_warp(wp, ws, analog):
    if not analog:
        passb = np.tan(np.pi * wp / 2.0)
        stopb = np.tan(np.pi * ws / 2.0)
    else:
        passb, stopb = (wp, ws)
    return (passb, stopb)


def _validate_wp_ws(wp, ws, fs, analog):
    wp = _atleast(wp, ndim=1)
    ws = _atleast(ws, ndim=1)
    wp, ws = xp_promote(wp, ws, force_floating=True)
    if fs is not None:
        if analog:
            raise ValueError("fs cannot be specified for an analog filter")
        wp = 2 * wp / fs
        ws = 2 * ws / fs
    filter_type = 2 * (wp.shape[0] - 1) + 1
    if wp[0] >= ws[0]:
        filter_type += 1
    return (wp, ws, filter_type)


def _find_nat_freq(stopb, passb, gpass, gstop, filter_type, filter_kind):
    if filter_type == 1:
        nat = stopb / passb
    elif filter_type == 2:
        nat = passb / stopb
    elif filter_type == 3:
        passb, stopb = (np.asarray(passb), np.asarray(stopb))
        wp0 = optimize.fminbound(
            band_stop_obj, passb[0], stopb[0] - 1e-12, args=(0, passb, stopb, gpass, gstop, filter_kind), disp=0
        )
        wp1 = optimize.fminbound(
            band_stop_obj, stopb[1] + 1e-12, passb[1], args=(1, passb, stopb, gpass, gstop, filter_kind), disp=0
        )
        passb = [float(wp0), float(wp1)]
        passb, stopb = (np.asarray(passb), np.asarray(stopb))
        nat = stopb * (passb[0] - passb[1]) / (stopb**2 - passb[0] * passb[1])
    elif filter_type == 4:
        nat = (stopb**2 - passb[0] * passb[1]) / (stopb * (passb[0] - passb[1]))
    else:
        raise ValueError(f"should not happen: filter_type ={filter_type!r}.")
    nat = np.min(np.abs(nat))
    return (nat, passb)


def _postprocess_wn(WN, analog, fs):
    wn = WN if analog else np.arctan(WN) * 2.0 / np.pi
    if wn.shape[0] == 1:
        wn = wn[0]
    if fs is not None:
        wn = wn * fs / 2
    return wn


def buttord(wp, ws, gpass, gstop, analog=False, fs=None):
    """Butterworth filter order selection."""
    wp, ws = map(np.asarray, (wp, ws))
    _validate_gpass_gstop(gpass, gstop)
    fs = _validate_fs(fs, allow_none=True)
    wp, ws, filter_type = _validate_wp_ws(wp, ws, fs, analog)
    passb, stopb = _pre_warp(wp, ws, analog)
    nat, passb = _find_nat_freq(stopb, passb, gpass, gstop, filter_type, "butter")
    GSTOP = 10 ** (0.1 * builtins.abs(gstop))
    GPASS = 10 ** (0.1 * builtins.abs(gpass))
    ord = int(math.ceil(math.log10((GSTOP - 1.0) / (GPASS - 1.0)) / (2 * math.log10(nat))))
    try:
        W0 = (GPASS - 1.0) ** (-1.0 / (2.0 * ord))
    except ZeroDivisionError:
        W0 = 1.0
        warnings.warn("Order is zero...check input parameters.", RuntimeWarning, stacklevel=2)
    if filter_type == 1:
        WN = W0 * passb
    elif filter_type == 2:
        WN = passb / W0
    elif filter_type == 3:
        discr = np.sqrt((passb[1] - passb[0]) ** 2 + 4 * W0**2 * passb[0] * passb[1])
        WN0 = (passb[1] - passb[0] + discr) / (2 * W0)
        WN1 = (passb[1] - passb[0] - discr) / (2 * W0)
        WN = np.asarray([float(WN0), float(WN1)])
        WN = np.sort(np.abs(WN))
    elif filter_type == 4:
        W0 = np.asarray([-W0, W0], dtype=np.float64)
        WN = -W0 * (passb[1] - passb[0]) / 2.0 + np.sqrt(
            W0**2 / 4.0 * (passb[1] - passb[0]) ** 2 + passb[0] * passb[1]
        )
        WN = np.sort(np.abs(WN))
    else:
        raise ValueError(f"Bad type: {filter_type}")
    wn = _postprocess_wn(WN, analog, fs)
    return (ord, wn)


def cheb1ord(wp, ws, gpass, gstop, analog=False, fs=None):
    """Chebyshev type I filter order selection."""
    wp, ws = map(np.asarray, (wp, ws))
    fs = _validate_fs(fs, allow_none=True)
    _validate_gpass_gstop(gpass, gstop)
    wp, ws, filter_type = _validate_wp_ws(wp, ws, fs, analog)
    passb, stopb = _pre_warp(wp, ws, analog)
    nat, passb = _find_nat_freq(stopb, passb, gpass, gstop, filter_type, "cheby")
    GSTOP = 10 ** (0.1 * builtins.abs(gstop))
    GPASS = 10 ** (0.1 * builtins.abs(gpass))
    v_pass_stop = math.acosh(math.sqrt((GSTOP - 1.0) / (GPASS - 1.0)))
    ord = int(np.ceil(v_pass_stop / np.arccosh(nat)))
    wn = _postprocess_wn(passb, analog, fs)
    return (ord, wn)


def cheb2ord(wp, ws, gpass, gstop, analog=False, fs=None):
    """Chebyshev type II filter order selection."""
    wp, ws = map(np.asarray, (wp, ws))
    fs = _validate_fs(fs, allow_none=True)
    _validate_gpass_gstop(gpass, gstop)
    wp, ws, filter_type = _validate_wp_ws(wp, ws, fs, analog)
    passb, stopb = _pre_warp(wp, ws, analog)
    nat, passb = _find_nat_freq(stopb, passb, gpass, gstop, filter_type, "cheby")
    GSTOP = 10 ** (0.1 * builtins.abs(gstop))
    GPASS = 10 ** (0.1 * builtins.abs(gpass))
    v_pass_stop = math.acosh(math.sqrt((GSTOP - 1.0) / (GPASS - 1.0)))
    ord = int(np.ceil(v_pass_stop / np.arccosh(nat)))
    new_freq = math.cosh(1.0 / ord * v_pass_stop)
    new_freq = 1.0 / new_freq
    if filter_type == 1:
        nat = passb / new_freq
    elif filter_type == 2:
        nat = passb * new_freq
    elif filter_type == 3:
        nat0 = new_freq / 2.0 * (passb[0] - passb[1]) + math.sqrt(
            new_freq**2 * (passb[1] - passb[0]) ** 2 / 4.0 + passb[1] * passb[0]
        )
        nat1 = passb[1] * passb[0] / nat0
        nat = np.asarray([float(nat0), float(nat1)])
    elif filter_type == 4:
        nat0 = 1.0 / (2.0 * new_freq) * (passb[0] - passb[1]) + math.sqrt(
            (passb[1] - passb[0]) ** 2 / (4.0 * new_freq**2) + passb[1] * passb[0]
        )
        nat1 = passb[0] * passb[1] / nat0
        nat = np.asarray([float(nat0), float(nat1)])
    wn = _postprocess_wn(nat, analog, fs)
    return (ord, wn)


_POW10_LOG10 = math.log(10)


def _pow10m1(x):
    return math.expm1(_POW10_LOG10 * x)


def ellipord(wp, ws, gpass, gstop, analog=False, fs=None):
    """Elliptic (Cauer) filter order selection."""
    wp, ws = map(np.asarray, (wp, ws))
    fs = _validate_fs(fs, allow_none=True)
    _validate_gpass_gstop(gpass, gstop)
    wp, ws, filter_type = _validate_wp_ws(wp, ws, fs, analog)
    passb, stopb = _pre_warp(wp, ws, analog)
    nat, passb = _find_nat_freq(stopb, passb, gpass, gstop, filter_type, "ellip")
    arg1_sq = _pow10m1(0.1 * gpass) / _pow10m1(0.1 * gstop)
    arg0 = 1.0 / nat
    arg0 = np.asarray(arg0)
    d0 = (special.ellipk(arg0**2), _ellipkm1(arg0**2))
    d1 = (special.ellipk(arg1_sq), _ellipkm1(arg1_sq))
    ord = int(np.ceil(d0[0] * d1[1] / (d0[1] * d1[0])))
    wn = _postprocess_wn(passb, analog, fs)
    return (ord, wn)


def buttap(N, *, xp=None, device=None):
    """Return (z,p,k) for analog prototype of Nth-order Butterworth filter."""
    _check_backend(xp, device)
    if abs(int(N)) != N:
        raise ValueError("Filter order must be a nonnegative integer")
    z = np.asarray([], dtype=np.float64)
    m = np.arange(-N + 1, N, 2, dtype=np.float64)
    p = -np.exp(1j * np.pi * m / (2 * N))
    k = 1.0
    return (z, p, k)


def cheb1ap(N, rp, *, xp=None, device=None):
    """Return (z,p,k) for Nth-order Chebyshev type I analog lowpass filter."""
    _check_backend(xp, device)
    if abs(int(N)) != N:
        raise ValueError("Filter order must be a nonnegative integer")
    elif N == 0:
        return (np.asarray([], dtype=np.float64), np.asarray([], dtype=np.complex128), 10 ** (-rp / 20))
    z = np.asarray([], dtype=np.float64)
    eps = math.sqrt(10 ** (0.1 * rp) - 1.0)
    mu = 1.0 / N * math.asinh(1 / eps)
    m = np.arange(-N + 1, N, 2, dtype=np.float64)
    theta = np.pi * m / (2 * N)
    p = -_sinh(mu, theta)
    k = np.real(np.prod(-p, axis=0))
    if N % 2 == 0:
        k = k / math.sqrt(1 + eps * eps)
    return (z, p, k)


def cheb2ap(N, rs, *, xp=None, device=None):
    """Return (z,p,k) for Nth-order Chebyshev type II analog lowpass filter."""
    _check_backend(xp, device)
    if abs(int(N)) != N:
        raise ValueError("Filter order must be a nonnegative integer")
    elif N == 0:
        return (np.asarray([], dtype=np.complex128), np.asarray([], dtype=np.complex128), 1.0)
    de = 1.0 / math.sqrt(10 ** (0.1 * rs) - 1)
    mu = math.asinh(1.0 / de) / N
    if N % 2:
        m = np.concatenate((np.arange(-N + 1, 0, 2, dtype=np.float64), np.arange(2, N, 2, dtype=np.float64)))
    else:
        m = np.arange(-N + 1, N, 2, dtype=np.float64)
    z = 1j / np.sin(m * np.pi / (2 * N))
    m1 = np.arange(-N + 1, N, 2, dtype=np.float64)
    theta1 = np.pi * m1 / (2 * N)
    p = -1 / _sinh(mu, theta1)
    k = np.real(np.prod(-p, axis=0) / np.prod(-z, axis=0))
    return (z, p, k)


EPSILON = 2e-16


_ELLIPDEG_MMAX = 7


def _ellipdeg(n, m1):
    K1 = special.ellipk(m1)
    K1p = _ellipkm1(m1)
    q1 = np.exp(-np.pi * K1p / K1)
    q = q1 ** (1 / n)
    mnum = np.arange(_ELLIPDEG_MMAX + 1)
    mden = np.arange(1, _ELLIPDEG_MMAX + 2)
    num = np.sum(q ** (mnum * (mnum + 1)))
    den = 1 + 2 * np.sum(q**mden**2)
    return 16 * q * (num / den) ** 4


_ARC_JAC_SN_MAXITER = 10


def _arc_jac_sn(w, m):

    def _complement(kx):
        return ((1 - kx) * (1 + kx)) ** 0.5

    k = m**0.5
    if k > 1:
        return np.nan
    elif k == 1:
        return np.arctanh(w)
    ks = [k]
    niter = 0
    while ks[-1] != 0:
        k_ = ks[-1]
        k_p = _complement(k_)
        ks.append((1 - k_p) / (1 + k_p))
        niter += 1
        if niter > _ARC_JAC_SN_MAXITER:
            raise ValueError("Landen transformation not converging")
    K = np.prod(1 + np.array(ks[1:])) * np.pi / 2
    wns = [w]
    for kn, knext in zip(ks[:-1], ks[1:]):
        wn = wns[-1]
        wnext = 2 * wn / ((1 + knext) * (1 + _complement(kn * wn)))
        wns.append(wnext)
    u = 2 / np.pi * cmath.asin(wns[-1])
    z = K * u
    return z


def _arc_jac_sc1(w, m):
    zcomplex = _arc_jac_sn(1j * w, m)
    if abs(zcomplex.real) > 1e-14:
        raise ValueError
    return zcomplex.imag


def ellipap(N, rp, rs, *, xp=None, device=None):
    """Return (z,p,k) of Nth-order elliptic analog lowpass filter."""
    _check_backend(xp, device)
    if abs(int(N)) != N:
        raise ValueError("Filter order must be a nonnegative integer")
    elif N == 0:
        return (np.asarray([], dtype=np.complex128), np.asarray([], dtype=np.complex128), 10 ** (-rp / 20))
    elif N == 1:
        p = -math.sqrt(1.0 / _pow10m1(0.1 * rp))
        k = -p
        z = []
        return (np.asarray(z, dtype=np.complex128), np.asarray(p, dtype=np.complex128), k)
    eps_sq = _pow10m1(0.1 * rp)
    eps = math.sqrt(eps_sq)
    ck1_sq = eps_sq / _pow10m1(0.1 * rs)
    if ck1_sq == 0:
        raise ValueError("Cannot design a filter with given rp and rs specifications.")
    val = (special.ellipk(ck1_sq), _ellipkm1(ck1_sq))
    m = _ellipdeg(N, ck1_sq)
    capk = special.ellipk(m)
    j = np.arange(1 - N % 2, N, 2)
    jj = len(j)
    [s, c, d, phi] = _ellipj(j * capk / N, m * np.ones(jj))
    snew = s[abs(s) > EPSILON]
    z = 1.0 / (np.sqrt(m) * snew)
    z = 1j * z
    z = np.concatenate((z, np.conjugate(z)))
    r = _arc_jac_sc1(1.0 / eps, ck1_sq)
    v0 = capk * r / (N * val[0])
    [sv, cv, dv, phi] = _ellipj(v0, 1 - m)
    p = -(c * d * sv * cv + 1j * s * dv) / (1 - (d * sv) ** 2.0)
    if N % 2:
        newp = p[abs(p.imag) > EPSILON * np.sqrt(np.sum(p * np.conjugate(p), axis=0).real)]
        p = np.concatenate((p, np.conjugate(newp)))
    else:
        p = np.concatenate((p, np.conjugate(p)))
    k = (np.prod(-p, axis=0) / np.prod(-z, axis=0)).real
    if N % 2 == 0:
        k = k / np.sqrt(1 + eps_sq)
    return (np.asarray(z, dtype=np.complex128), np.asarray(p, dtype=np.complex128), float(k))


def _falling_factorial(x, n):
    val = 1
    for k in range(x - n + 1, x + 1):
        val *= k
    return val


def _bessel_poly(n, reverse=False):
    if abs(int(n)) != n:
        raise ValueError("Polynomial order must be a nonnegative integer")
    else:
        n = int(n)
    out = []
    for k in range(n + 1):
        num = _falling_factorial(2 * n - k, n)
        den = 2 ** (n - k) * math.factorial(k)
        out.append(num // den)
    if reverse:
        return out[::-1]
    else:
        return out


def _norm_factor(p, k):
    p = np.asarray(p, dtype=np.complex128)

    def G(w):
        """Gain of filter"""
        return np.abs(k / np.prod(1j * w - p))

    def cutoff(w):
        """When gain = -3 dB, return 0"""
        return G(w) - 1 / math.sqrt(2)

    return optimize.brentq(cutoff, 0.0, max(abs(p)) * 2)


def besselap(N, norm="phase", *, xp=None, device=None):
    """Return (z,p,k) for analog prototype of an Nth-order Bessel filter."""
    _check_backend(xp, device)
    if abs(int(N)) != N:
        raise ValueError("Filter order must be a nonnegative integer")
    N = int(N)
    if N == 0:
        p = []
        k = 1
    else:
        p = 1 / _bessel_zeros(N)
        a_last = _falling_factorial(2 * N, N) // 2**N
        if norm in ("delay", "mag"):
            k = a_last
            if norm == "mag":
                norm_factor = _norm_factor(p, k)
                p /= norm_factor
                k = norm_factor ** (-N) * a_last
        elif norm == "phase":
            p *= 10 ** (-math.log10(a_last) / N)
            k = 1
        else:
            raise ValueError("normalization not understood")
    z = np.asarray([], dtype=np.float64)
    return (z, np.asarray(p, dtype=np.complex128), float(k))


filter_dict = {
    "butter": [buttap, buttord],
    "butterworth": [buttap, buttord],
    "cauer": [ellipap, ellipord],
    "elliptic": [ellipap, ellipord],
    "ellip": [ellipap, ellipord],
    "bessel": [besselap],
    "bessel_phase": [besselap],
    "bessel_delay": [besselap],
    "bessel_mag": [besselap],
    "cheby1": [cheb1ap, cheb1ord],
    "chebyshev1": [cheb1ap, cheb1ord],
    "chebyshevi": [cheb1ap, cheb1ord],
    "cheby2": [cheb2ap, cheb2ord],
    "chebyshev2": [cheb2ap, cheb2ord],
    "chebyshevii": [cheb2ap, cheb2ord],
}


band_dict = {
    "band": "bandpass",
    "bandpass": "bandpass",
    "pass": "bandpass",
    "bp": "bandpass",
    "bs": "bandstop",
    "bandstop": "bandstop",
    "bands": "bandstop",
    "stop": "bandstop",
    "l": "lowpass",
    "low": "lowpass",
    "lowpass": "lowpass",
    "lp": "lowpass",
    "high": "highpass",
    "highpass": "highpass",
    "h": "highpass",
    "hp": "highpass",
}


bessel_norms = {"bessel": "phase", "bessel_phase": "phase", "bessel_delay": "delay", "bessel_mag": "mag"}
from numpy.fft import irfft

from .windows import get_window


def kaiser_beta(a):
    """Compute the Kaiser parameter `beta`, given the attenuation `a`."""
    if a > 50:
        beta = 0.1102 * (a - 8.7)
    elif a > 21:
        beta = 0.5842 * (a - 21) ** 0.4 + 0.07886 * (a - 21)
    else:
        beta = 0.0
    return beta


def kaiser_atten(numtaps, width):
    """Compute the attenuation of a Kaiser FIR filter."""
    a = 2.285 * (numtaps - 1) * np.pi * width + 7.95
    return a


def kaiserord(ripple, width):
    """Determine the filter window parameters for the Kaiser window method."""
    A = abs(ripple)
    if A < 8:
        raise ValueError(f"Requested maximum ripple attenuation {A:f} is too small for the Kaiser formula.")
    beta = kaiser_beta(A)
    numtaps = (A - 7.95) / 2.285 / (np.pi * width) + 1
    return (int(ceil(numtaps)), beta)


def firwin(numtaps, cutoff, *, width=None, window="hamming", pass_zero=True, scale=True, fs=None):
    """FIR filter design using the window method."""
    fs = _validate_fs(fs, allow_none=True)
    fs = 2 if fs is None else fs
    nyq = 0.5 * fs
    cutoff = np.asarray(cutoff, dtype=np.float64)
    cutoff = _atleast(cutoff, ndim=1) / float(nyq)
    if cutoff.ndim > 1:
        raise ValueError("The cutoff argument must be at most one-dimensional.")
    if np.size(cutoff) == 0:
        raise ValueError("At least one cutoff frequency must be given.")
    if np.min(cutoff) <= 0 or np.max(cutoff) >= 1:
        raise ValueError("Invalid cutoff frequency: frequencies must be greater than 0 and less than fs/2.")
    if np.any(cutoff[1:] - cutoff[:-1] <= 0):
        raise ValueError("Invalid cutoff frequencies: the frequencies must be strictly increasing.")
    if width is not None:
        atten = kaiser_atten(numtaps, float(width) / nyq)
        beta = kaiser_beta(atten)
        window = ("kaiser", beta)
    if pass_zero in ("bandstop", "lowpass"):
        if pass_zero == "lowpass":
            if np.size(cutoff) != 1:
                raise ValueError(f'cutoff must have one element if pass_zero=="lowpass", got {cutoff.shape}')
        elif np.size(cutoff) <= 1:
            raise ValueError(
                f'cutoff must have at least two elements if pass_zero=="bandstop", got {cutoff.shape}'
            )
        pass_zero = True
    elif pass_zero in ("bandpass", "highpass"):
        if pass_zero == "highpass":
            if np.size(cutoff) != 1:
                raise ValueError(f'cutoff must have one element if pass_zero=="highpass", got {cutoff.shape}')
        elif np.size(cutoff) <= 1:
            raise ValueError(
                f'cutoff must have at least two elements if pass_zero=="bandpass", got {cutoff.shape}'
            )
        pass_zero = False
    elif not (pass_zero is True or pass_zero is False):
        raise ValueError(
            f"Parameter pass_zero={pass_zero!r} not in (True, False, 'bandpass', "
            + "'lowpass', 'highpass', 'bandstop')"
        )
    pass_nyquist = (np.size(cutoff) % 2 == 0) == pass_zero
    if pass_nyquist and numtaps % 2 == 0:
        raise ValueError(
            "A filter with an even number of coefficients must have zero response at the Nyquist frequency."
        )
    cutoff = np.concatenate((np.zeros(int(pass_zero)), cutoff, np.ones(int(pass_nyquist))))
    bands = np.reshape(cutoff, (-1, 2))
    alpha = 0.5 * (numtaps - 1)
    m = np.arange(0, numtaps, dtype=cutoff.dtype) - alpha
    h = 0
    for j in range(bands.shape[0]):
        left, right = (bands[j, 0], bands[j, 1])
        h += right * np.sinc(right * m)
        h -= left * np.sinc(left * m)
    win = get_window(window, numtaps, fftbins=False)
    h *= win
    if scale:
        left, right = bands[0, ...]
        if left == 0:
            scale_frequency = 0.0
        elif right == 1:
            scale_frequency = 1.0
        else:
            scale_frequency = 0.5 * (left + right)
        c = np.cos(np.pi * m * scale_frequency)
        s = np.sum(h * c)
        h /= s
    return h


def firwin2(numtaps, freq, gain, *, nfreqs=None, window="hamming", antisymmetric=False, fs=None):
    """FIR filter design using the window method."""
    freq, gain = (np.asarray(freq), np.asarray(gain))
    fs = _validate_fs(fs, allow_none=True)
    fs = 2 if fs is None else fs
    nyq = 0.5 * fs
    if freq.shape[0] != gain.shape[0]:
        raise ValueError("freq and gain must be of same length.")
    if nfreqs is not None and numtaps >= nfreqs:
        raise ValueError(
            f"ntaps must be less than nfreqs, but firwin2 was called with ntaps={numtaps} and nfreqs={nfreqs}"
        )
    if freq[0] != 0 or freq[-1] != nyq:
        raise ValueError("freq must start with 0 and end with fs/2.")
    d = freq[1:] - freq[:-1]
    if np.any(d < 0):
        raise ValueError("The values in freq must be nondecreasing.")
    d2 = d[:-1] + d[1:]
    if np.any(d2 == 0):
        raise ValueError("A value in freq must not occur more than twice.")
    if freq[1] == 0:
        raise ValueError("Value 0 must not be repeated in freq")
    if freq[-2] == nyq:
        raise ValueError("Value fs/2 must not be repeated in freq")
    if antisymmetric:
        if numtaps % 2 == 0:
            ftype = 4
        else:
            ftype = 3
    elif numtaps % 2 == 0:
        ftype = 2
    else:
        ftype = 1
    if ftype == 2 and gain[-1] != 0.0:
        raise ValueError("A Type II filter must have zero gain at the Nyquist frequency.")
    elif ftype == 3 and (gain[0] != 0.0 or gain[-1] != 0.0):
        raise ValueError("A Type III filter must have zero gain at zero and Nyquist frequencies.")
    elif ftype == 4 and gain[0] != 0.0:
        raise ValueError("A Type IV filter must have zero gain at zero frequency.")
    if nfreqs is None:
        nfreqs = 1 + 2 ** int(ceil(log(numtaps, 2)))
    if np.any(d == 0):
        freq = np.asarray(freq, copy=True)
        eps = np.finfo(np.float64).eps * nyq
        for k in range(freq.shape[0] - 1):
            if freq[k] == freq[k + 1]:
                freq[k] = freq[k] - eps
                freq[k + 1] = freq[k + 1] + eps
        d = freq[1:] - freq[:-1]
        if np.any(d <= 0):
            raise ValueError(
                f"freq cannot contain numbers that are too close (within eps * (fs/2): {eps}) to a repeated value"
            )
    x = np.linspace(0.0, nyq, nfreqs)
    fx = np.interp(x, np.asarray(freq), np.asarray(gain))
    x = np.asarray(x)
    fx = np.asarray(fx)
    shift = np.exp(-(numtaps - 1) / 2.0 * 1j * np.pi * x / nyq)
    if ftype > 2:
        shift *= 1j
    fx2 = fx * shift
    out_full = irfft(fx2)
    if window is not None:
        wind = get_window(window, numtaps, fftbins=False)
    else:
        wind = 1
    out = out_full[:numtaps] * wind
    if ftype == 3:
        out[np.size(out) // 2] = 0.0
    return out


def remez(numtaps, bands, desired, *, weight=None, type="bandpass", maxiter=25, grid_density=16, fs=None):
    """Calculate the minimax optimal filter using the Remez exchange algorithm."""
    bands = np.asarray(bands)
    desired = np.asarray(desired)
    if weight is not None:
        weight = np.asarray(weight)
    fs = _validate_fs(fs, allow_none=True)
    fs = 1.0 if fs is None else fs
    try:
        tnum = {"bandpass": 1, "differentiator": 2, "hilbert": 3}[type]
    except KeyError as e:
        raise ValueError("Type must be 'bandpass', 'differentiator', or 'hilbert'") from e
    if weight is None:
        weight = [1] * len(desired)
    bands = np.asarray(bands).copy()
    result = _remez(numtaps, bands, desired, weight, tnum, fs, maxiter, grid_density)
    return np.asarray(result)


def _trim_zeros(x, trim):
    return x[np.flatnonzero(x)[0] :] if np.any(x) else x[:0]


def xp_float_to_complex(x):
    return x.astype(np.complex64 if x.dtype in (np.float32, np.complex64) else np.complex128)


def npp_polyvalfromroots(x, roots):
    return np.prod(x[..., None] - roots, axis=-1)


def npp_polyval(x, c, tensor=False):
    return np.polyval(c[::-1], x)


def _ellipkm1(p):
    # Compute K(1-p) without subtracting a small complementary parameter.
    if p == 0:
        return math.inf
    a, b = 1.0, math.sqrt(p)
    while abs(a - b) > 3e-16 * a:
        a, b = (a + b) / 2, math.sqrt(a * b)
    return pi / (2 * a)


def _ellipj(u, m):
    # Descending Landen transformation (Abramowitz and Stegun 16.4).
    a, b = 1.0, math.sqrt(1.0 - float(np.asarray(m).reshape(-1)[0]))
    if b == 0:
        _unsupported("degenerate elliptic filter")
    steps = []
    while abs(a - b) > 3e-16 * a:
        steps.append((a - b) / (a + b))
        a, b = (a + b) / 2, math.sqrt(a * b)
    phi = (2 ** len(steps) * a) * u
    for c in reversed(steps):
        phi = (phi + np.arcsin(c * np.sin(phi))) / 2
    sn = np.sin(phi)
    return sn, np.cos(phi), np.sqrt(1 - m * sn * sn), phi


def _bessel_zeros(n):
    coeffs = _bessel_poly(n)
    # Scale the variable by n before forming a floating-point companion
    # matrix. Its eigenvalues then have order one even for large n.
    roots = np.roots([c / n ** (n - i) for i, c in enumerate(coeffs)]) / n
    roots = np.array([_refine_bessel(complex(z), coeffs) for z in roots])
    if len(set(roots.tolist())) != n:
        _unsupported("Bessel design with unresolved polynomial roots")
    # In the order of the poles 1 / root, from the largest imaginary part.
    return roots[np.argsort(-(1 / roots).imag)]


def _refine_bessel(z, coeffs):
    # Newton correction with enough guard bits for cancellation in the
    # Bessel polynomial. Horner evaluates P and P' in binary fixed point.
    bits = coeffs[0].bit_length() + 53
    scale = 1 << bits
    previous = math.inf
    while True:
        x, y = round(z.real * scale), round(z.imag * scale)
        a, b = coeffs[0] * scale, 0
        u = v = 0
        for c in coeffs[1:]:
            u, v = a + ((x * u - y * v) >> bits), b + ((x * v + y * u) >> bits)
            a, b = c * scale + ((x * a - y * b) >> bits), (x * b + y * a) >> bits
        norm = u * u + v * v
        if not norm:
            _unsupported("Bessel design with unresolved polynomial roots")
        step = complex((a * u + b * v) / norm, (b * u - a * v) / norm)
        if z - step == z:
            return z
        if abs(step) >= previous:
            _unsupported("Bessel design with unresolved polynomial roots")
        previous = abs(step)
        z -= step


def _sinh(mu, theta):
    return math.sinh(mu) * np.cos(theta) + 1j * math.cosh(mu) * np.sin(theta)


def _isreal(x):
    return np.imag(x) == 0


def _poly(roots):
    roots = np.atleast_1d(roots)
    if not roots.size:
        return np.asarray(1.0, dtype=roots.real.dtype)
    a = np.ones(1, dtype=roots.dtype)
    for root in roots:
        a = np.convolve(a, np.array([1, -root], dtype=roots.dtype))
    if roots.dtype.kind == "c" and np.all(np.sort(roots.imag) == np.sort(-roots.imag)):
        a = a.real.copy()
    return a


def _remez(numtaps, bands, desired, weight, kind, fs, maxiter, density):
    # Parks and McClellan exchange on the dense frequency grid. Solve
    # directly for the distinct taps and the alternating weighted error.
    if len(bands) != 2 * len(desired) or len(weight) != len(desired):
        raise ValueError(
            "The inputs desired and weight must have same length.\n  The input bands must have twice this length."
        )
    if numtaps < 2:
        raise ValueError("The number of taps must be greater than 1.")
    if np.any(np.diff(bands) < 0) or bands[0] < 0:
        raise ValueError("Bands must be monotonic starting at zero.")
    if bands[-1] > fs / 2:
        raise ValueError("Band edges should be less than 1/2 the sampling frequency")
    if density < 1 or maxiter < 1 or any(w <= 0 for w in weight):
        _unsupported("remez with nonpositive grid density, iteration count or weights")
    odd = numtaps % 2
    antisymmetric = kind != 1
    count = numtaps // 2 + (odd and not antisymmetric)
    step = 0.5 / (density * count)
    freqs, goals, weights = [], [], []
    for j, (lo, hi) in enumerate((bands / fs).reshape(-1, 2)):
        if antisymmetric:
            lo = max(lo, step)
        f = np.arange(int((hi - lo) / step) + 1) * step + lo
        if not f.size:
            _unsupported("remez with empty band")
        f[-1] = hi
        if odd == antisymmetric and f[-1] > 0.5 - step:
            f = f[:-1]
        freqs.append(f)
        goals.append(desired[j] * (f if kind == 2 else np.ones_like(f)))
        weights.append(weight[j] / (f if kind == 2 and desired[j] > 0.0001 else np.ones_like(f)))
    grid = np.concatenate(freqs)
    target = np.concatenate(goals)
    weights = np.concatenate(weights)
    phase = 2 * np.pi * grid[:, None] * ((numtaps - 1) / 2 - np.arange(count))
    basis = 2 * np.sin(phase) if antisymmetric else 2 * np.cos(phase)
    if odd and not antisymmetric:
        basis[:, -1] = 1
    extrema = np.linspace(0, len(grid) - 1, count + 1).astype(int)
    signs = np.where(np.arange(count + 1) % 2 == 0, 1.0, -1.0)
    for iteration in range(maxiter):
        system = np.column_stack((basis[extrema], signs / weights[extrema]))
        solution = np.linalg.solve(system, target[extrema])
        taps = solution[:-1]
        error = (basis @ taps - target) * weights
        peaks = []
        for i, e in enumerate(error):
            if not peaks or e * error[peaks[-1]] < 0:
                peaks.append(i)
            elif abs(e) > abs(error[peaks[-1]]):
                peaks[-1] = i
        if len(peaks) < count + 1:
            if np.max(abs(error)) < 1.0e-12:
                break
            _unsupported("remez without alternating extrema")
        while len(peaks) > count + 1:
            if len(peaks) == count + 2:
                del peaks[0 if abs(error[peaks[0]]) < abs(error[peaks[-1]]) else -1]
            else:
                j = min(range(len(peaks) - 1), key=lambda k: max(abs(error[peaks[k]]), abs(error[peaks[k + 1]])))
                del peaks[j : j + 2]
        if np.array_equal(peaks, extrema):
            break
        extrema = np.array(peaks)
    else:
        _unsupported("remez without convergence")
    if np.any((abs(taps) > 0) & (abs(taps) <= np.finfo(float).eps * count * np.max(abs(taps)))):
        _unsupported("remez with cancellation-sensitive taps")
    if antisymmetric:
        return np.concatenate((taps, np.zeros(odd), -taps[::-1]))
    return np.concatenate((taps, taps[: numtaps // 2][::-1]))
