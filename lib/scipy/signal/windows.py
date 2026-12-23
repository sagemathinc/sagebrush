"""Adapted from SciPy 1.18.1 signal/windows/_windows.py (BSD-3-Clause, see NOTICE.md)."""

import math
import numbers
import operator
import warnings

import numpy as np
from numpy import fft as sp_fft

from ._support import _check_backend, _fast_len

__all__ = [
    "barthann",
    "bartlett",
    "blackman",
    "blackmanharris",
    "bohman",
    "boxcar",
    "chebwin",
    "cosine",
    "dpss",
    "exponential",
    "flattop",
    "gaussian",
    "general_cosine",
    "general_gaussian",
    "general_hamming",
    "get_window",
    "hamming",
    "hann",
    "kaiser",
    "kaiser_bessel_derived",
    "lanczos",
    "nuttall",
    "parzen",
    "taylor",
    "triang",
    "tukey",
]


def _len_guards(M):
    if int(M) != M or M < 0:
        raise ValueError("Window length M must be a non-negative integer")
    return M <= 1


def _extend(M, sym):
    if not sym:
        return (M + 1, True)
    else:
        return (M, False)


def _truncate(w, needed):
    if needed:
        return w[:-1]
    else:
        return w


def _general_cosine_impl(M, a, sym=True):
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    fac = np.linspace(-np.pi, np.pi, M, dtype=np.float64)
    w = np.zeros(M, dtype=np.float64)
    for k in range(a.shape[0]):
        w += a[k] * np.cos(k * fac)
    return _truncate(w, needs_trunc)


def general_cosine(M, a, sym=True):
    """Generic weighted sum of cosine terms window."""
    a = np.asarray(a)
    return _general_cosine_impl(M, a, sym=sym)


def boxcar(M, sym=True, *, xp=None, device=None):
    """Return a boxcar or rectangular window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    w = np.ones(M, dtype=np.float64)
    return _truncate(w, needs_trunc)


def triang(M, sym=True, *, xp=None, device=None):
    """Return a triangular window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    n = np.arange(1, (M + 1) // 2 + 1, dtype=np.float64)
    if M % 2 == 0:
        w = (2 * n - 1.0) / M
        w = np.concatenate([w, np.flip(w)])
    else:
        w = 2 * n / (M + 1.0)
        w = np.concatenate([w, np.flip(w[:-1])])
    return _truncate(w, needs_trunc)


def parzen(M, sym=True, *, xp=None, device=None):
    """Return a Parzen window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    n = np.arange(-(M - 1) / 2.0, (M - 1) / 2.0 + 0.5, 1.0, dtype=np.float64)
    w = np.where(
        abs(n) <= (M - 1) / 4.0,
        1 - 6 * (abs(n) / (M / 2.0)) ** 2.0 + 6 * (abs(n) / (M / 2.0)) ** 3.0,
        2 * (1 - abs(n) / (M / 2.0)) ** 3.0,
    )
    return _truncate(w, needs_trunc)


def bohman(M, sym=True, *, xp=None, device=None):
    """Return a Bohman window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    fac = abs(np.linspace(-1, 1, M, dtype=np.float64)[1:-1])
    w = (1 - fac) * np.cos(np.pi * fac) + 1.0 / np.pi * np.sin(np.pi * fac)
    one = np.zeros(1, dtype=np.float64)
    w = np.concatenate([one, w, one])
    return _truncate(w, needs_trunc)


def blackman(M, sym=True, *, xp=None, device=None):
    """Return a Blackman window."""
    _check_backend(xp, device)
    a = np.asarray([0.42, 0.5, 0.08], dtype=np.float64)
    return _general_cosine_impl(M, a, sym=sym)


def nuttall(M, sym=True, *, xp=None, device=None):
    """Return a minimum 4-term Blackman-Harris window according to Nuttall."""
    _check_backend(xp, device)
    a = np.asarray([0.3635819, 0.4891775, 0.1365995, 0.0106411], dtype=np.float64)
    return _general_cosine_impl(M, a, sym=sym)


def blackmanharris(M, sym=True, *, xp=None, device=None):
    """Return a minimum 4-term Blackman-Harris window."""
    _check_backend(xp, device)
    a = np.asarray([0.35875, 0.48829, 0.14128, 0.01168], dtype=np.float64)
    return _general_cosine_impl(M, a, sym=sym)


def flattop(M, sym=True, *, xp=None, device=None):
    """Return a flat top window."""
    _check_backend(xp, device)
    a = np.asarray([0.21557895, 0.41663158, 0.277263158, 0.083578947, 0.006947368], dtype=np.float64)
    return _general_cosine_impl(M, a, sym=sym)


def bartlett(M, sym=True, *, xp=None, device=None):
    """Return a Bartlett window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    n = np.arange(0, M, dtype=np.float64)
    w = np.where(n <= (M - 1) / 2.0, 2.0 * n / (M - 1), 2.0 - 2.0 * n / (M - 1))
    return _truncate(w, needs_trunc)


def hann(M, sym=True, *, xp=None, device=None):
    """Return a Hann window."""
    _check_backend(xp, device)
    return general_hamming(M, 0.5, sym, xp=xp, device=device)


def tukey(M, alpha=0.5, sym=True, *, xp=None, device=None):
    """Return a Tukey window, also known as a tapered cosine window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    if alpha <= 0:
        return np.ones(M, dtype=np.float64)
    elif alpha >= 1.0:
        return hann(M, sym=sym, xp=xp, device=device)
    M, needs_trunc = _extend(M, sym)
    n = np.arange(0, M, dtype=np.float64)
    width = int(math.floor(alpha * (M - 1) / 2.0))
    n1 = n[0 : width + 1]
    n2 = n[width + 1 : M - width - 1]
    n3 = n[M - width - 1 :]
    w1 = 0.5 * (1 + np.cos(np.pi * (-1 + 2.0 * n1 / alpha / (M - 1))))
    w2 = np.ones(n2.shape)
    w3 = 0.5 * (1 + np.cos(np.pi * (-2.0 / alpha + 1 + 2.0 * n3 / alpha / (M - 1))))
    w = np.concatenate((w1, w2, w3))
    return _truncate(w, needs_trunc)


def barthann(M, sym=True, *, xp=None, device=None):
    """Return a modified Bartlett-Hann window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    n = np.arange(0, M, dtype=np.float64)
    fac = abs(n / (M - 1.0) - 0.5)
    w = 0.62 - 0.48 * fac + 0.38 * np.cos(2 * np.pi * fac)
    return _truncate(w, needs_trunc)


def general_hamming(M, alpha, sym=True, *, xp=None, device=None):
    """Return a generalized Hamming window."""
    _check_backend(xp, device)
    a = np.asarray([alpha, 1.0 - alpha], dtype=np.float64)
    return _general_cosine_impl(M, a, sym=sym)


def hamming(M, sym=True, *, xp=None, device=None):
    """Return a Hamming window."""
    _check_backend(xp, device)
    return general_hamming(M, 0.54, sym, xp=xp, device=device)


def kaiser(M, beta, sym=True, *, xp=None, device=None):
    """Return a Kaiser window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    n = np.arange(0, M, dtype=np.float64)
    alpha = (M - 1) / 2.0
    w = _i0(beta * np.sqrt(1 - ((n - alpha) / alpha) ** 2.0)) / _i0(np.asarray(beta, dtype=np.float64))
    return _truncate(w, needs_trunc)


def kaiser_bessel_derived(M, beta, *, sym=True, xp=None, device=None):
    """Return a Kaiser-Bessel derived window."""
    _check_backend(xp, device)
    if not sym:
        raise ValueError("Kaiser-Bessel Derived windows are only defined for symmetric shapes")
    elif M < 1:
        return np.asarray([])
    elif M % 2:
        raise ValueError("Kaiser-Bessel Derived windows are only defined for even number of points")
    kaiser_window = kaiser(M // 2 + 1, beta, xp=xp, device=device)
    csum = np.cumsum(kaiser_window)
    half_window = np.sqrt(csum[:-1] / csum[-1])
    w = np.concatenate((half_window, np.flip(half_window)), axis=0)
    return np.asarray(w)


def gaussian(M, std, sym=True, *, xp=None, device=None):
    """Return a Gaussian window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    n = np.arange(0, M, dtype=np.float64) - (M - 1.0) / 2.0
    sig2 = 2 * std * std
    w = np.exp(-(n**2) / sig2)
    return _truncate(w, needs_trunc)


def general_gaussian(M, p, sig, sym=True, *, xp=None, device=None):
    """Return a window with a generalized Gaussian shape."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    n = np.arange(0, M, dtype=np.float64) - (M - 1.0) / 2.0
    w = np.exp(-0.5 * abs(n / sig) ** (2 * p))
    return _truncate(w, needs_trunc)


def chebwin(M, at, sym=True, *, xp=None, device=None):
    """Return a Dolph-Chebyshev window."""
    _check_backend(xp, device)
    if abs(at) < 45:
        warnings.warn(
            "This window is not suitable for spectral analysis for attenuation values lower than about 45dB because the equivalent noise bandwidth of a Chebyshev window does not grow monotonically with increasing sidelobe attenuation when the attenuation is smaller than about 45 dB.",
            stacklevel=2,
        )
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    order = M - 1.0
    _val = np.asarray(10 ** (abs(at) / 20.0), dtype=np.float64)
    beta = np.cosh(1.0 / order * np.arccosh(_val))
    k = np.arange(M, dtype=np.float64)
    x = beta * np.cos(np.pi * k / M)
    p = np.zeros_like(x)
    p[x > 1] = np.cosh(order * np.arccosh(x[x > 1]))
    p[x < -1] = (2 * (M % 2) - 1) * np.cosh(order * np.arccosh(-x[x < -1]))
    p[abs(x) <= 1] = np.cos(order * np.arccos(x[abs(x) <= 1]))
    if M % 2:
        w = np.real(sp_fft.fft(p))
        n = (M + 1) // 2
        w = w[:n]
        w = np.concatenate((np.flip(w[1:n]), w))
    else:
        p = p * np.exp(1j * np.pi / M * np.arange(M, dtype=np.float64))
        w = np.real(sp_fft.fft(p))
        n = M // 2 + 1
        w = np.concatenate((np.flip(w[1:n]), w[1:n]))
    w = w / np.max(w)
    return _truncate(w, needs_trunc)


def cosine(M, sym=True, *, xp=None, device=None):
    """Return a window with a simple cosine shape."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    w = np.sin(np.pi / M * (np.arange(M, dtype=np.float64) + 0.5))
    return _truncate(w, needs_trunc)


def exponential(M, center=None, tau=1.0, sym=True, *, xp=None, device=None):
    """Return an exponential (or Poisson) window."""
    _check_backend(xp, device)
    if sym and center is not None:
        raise ValueError("If sym==True, center must be None.")
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    if center is None:
        center = (M - 1) / 2
    n = np.arange(0, M, dtype=np.float64)
    w = np.exp(-abs(n - center) / tau)
    return _truncate(w, needs_trunc)


def taylor(M, nbar=4, sll=30, norm=True, sym=True, *, xp=None, device=None):
    """Return a Taylor window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)
    B = np.asarray(10 ** (sll / 20))
    A = np.arccosh(B) / np.pi
    s2 = nbar**2 / (A**2 + (nbar - 0.5) ** 2)
    ma = np.arange(1, nbar, dtype=np.float64)
    Fm = np.empty(nbar - 1, dtype=np.float64)
    signs = np.empty_like(ma)
    signs[::2] = 1
    signs[1::2] = -1
    m2 = ma * ma
    for mi, m in enumerate(ma):
        numer = signs[mi] * np.prod(1 - m2[mi] / s2 / (A**2 + (ma - 0.5) ** 2))
        denom = 2 * np.prod(1 - m2[mi] / m2[:mi]) * np.prod(1 - m2[mi] / m2[mi + 1 :])
        Fm[mi] = numer / denom

    def W(n):
        return 1 + 2 * np.matmul(Fm, np.cos(2 * np.pi * ma[:, np.newaxis] * (n - M / 2.0 + 0.5) / M))

    w = W(np.arange(M, dtype=np.float64))
    if norm:
        scale = 1.0 / W((M - 1) / 2)
        w *= scale
    return _truncate(w, needs_trunc)


def dpss(M, NW, Kmax=None, sym=True, norm=None, return_ratios=False, *, xp=None, device=None):
    """Compute the Discrete Prolate Spheroidal Sequences (DPSS)."""
    _check_backend(xp, device)
    if norm is None:
        norm = "approximate" if Kmax is None else 2
    known_norms = (2, "approximate", "subsample")
    if norm not in known_norms:
        raise ValueError(f"norm must be one of {known_norms}, got {norm}")
    if Kmax is None:
        singleton = True
        Kmax = 1
    else:
        singleton = False
    if _len_guards(M):
        if not return_ratios:
            return np.ones(M, dtype=np.float64)
        elif singleton:
            return (np.ones(M, dtype=np.float64), 1.0)
        else:
            return (np.ones(M, dtype=np.float64), np.ones(1, dtype=np.float64))
    Kmax = operator.index(Kmax)
    if not 0 < Kmax <= M:
        raise ValueError("Kmax must be greater than 0 and less than M")
    if NW >= M / 2.0:
        raise ValueError("NW must be less than M/2.")
    if NW <= 0:
        raise ValueError("NW must be positive")
    M, needs_trunc = _extend(M, sym)
    W = float(NW) / M
    nidx = np.arange(M, dtype=np.float64)
    d = ((M - 1 - 2 * nidx) / 2.0) ** 2 * np.cos(np.asarray(2 * np.pi * W))
    e = nidx[1:] * (M - nidx[1:]) / 2.0
    w, windows = _tridiagonal(d, e, select="i", select_range=(M - Kmax, M - 1))
    w = w[::-1]
    windows = windows[:, ::-1].T
    fix_even = windows[::2, ...].sum(axis=1) < 0
    for i, f in enumerate(fix_even):
        if f:
            windows[2 * i] *= -1
    thresh = max(1e-07, 1.0 / M)
    for i, w in enumerate(windows[1::2, ...]):
        if w[w * w > thresh][0] < 0:
            windows[2 * i + 1] *= -1
    if return_ratios:
        dpss_rxx = _fftautocorr(np.asarray(windows))
        r = 4 * W * np.sinc(np.asarray(2 * W * nidx))
        r[0] = 2 * W
        ratios = np.matmul(dpss_rxx, r)
        if singleton:
            ratios = ratios[0]
        ratios = np.asarray(ratios)
    if norm != 2:
        windows /= windows.max()
        if M % 2 == 0:
            if norm == "approximate":
                correction = M**2 / float(M**2 + NW)
            else:
                s = sp_fft.rfft(windows[0])
                shift = -(1 - 1.0 / M) * np.arange(1, M // 2 + 1, dtype=np.float64)
                s[1:] *= 2 * np.exp(-1j * np.pi * shift)
                correction = M / s.real.sum()
            windows *= correction
    if needs_trunc:
        windows = windows[:, :-1]
    if singleton:
        windows = windows[0]
    windows = np.asarray(windows)
    return (windows, ratios) if return_ratios else windows


def lanczos(M, *, sym=True, xp=None, device=None):
    """Return a Lanczos window also known as a sinc window."""
    _check_backend(xp, device)
    if _len_guards(M):
        return np.ones(M, dtype=np.float64)
    M, needs_trunc = _extend(M, sym)

    def _calc_right_side_lanczos(n, m):
        return np.sinc(2.0 * np.arange(n, m, dtype=np.float64) / (m - 1) - 1.0)

    if M % 2 == 0:
        wh = _calc_right_side_lanczos(M / 2, M)
        w = np.concatenate([np.flip(wh), wh])
    else:
        wh = _calc_right_side_lanczos((M + 1) / 2, M)
        w = np.concatenate([np.flip(wh), np.ones(1), wh])
    return _truncate(w, needs_trunc)


def _fftautocorr(x):
    N = x.shape[-1]
    use_N = _fast_len(2 * N - 1)
    x_fft = sp_fft.rfft(x, use_N, axis=-1)
    cxy = sp_fft.irfft(x_fft * x_fft.conj(), n=use_N)[:, :N]
    return cxy


_WIN_FUNC_DATA = {
    ("barthann", "brthan", "bth"): (barthann, False),
    ("bartlett", "bart", "brt"): (bartlett, False),
    ("blackman", "black", "blk"): (blackman, False),
    ("blackmanharris", "blackharr", "bkh"): (blackmanharris, False),
    ("bohman", "bman", "bmn"): (bohman, False),
    ("boxcar", "box", "ones", "rect", "rectangular"): (boxcar, False),
    ("chebwin", "cheb"): (chebwin, True),
    ("cosine", "halfcosine"): (cosine, False),
    ("dpss",): (dpss, True),
    ("exponential", "poisson"): (exponential, "OPTIONAL"),
    ("flattop", "flat", "flt"): (flattop, False),
    ("gaussian", "gauss", "gss"): (gaussian, True),
    ("general cosine", "general_cosine"): (general_cosine, True),
    ("general gaussian", "general_gaussian", "general gauss", "general_gauss", "ggs"): (general_gaussian, True),
    ("general hamming", "general_hamming"): (general_hamming, True),
    ("hamming", "hamm", "ham"): (hamming, False),
    ("hann", "han"): (hann, False),
    ("kaiser", "ksr"): (kaiser, True),
    ("kaiser bessel derived", "kaiser_bessel_derived", "kbd"): (kaiser_bessel_derived, True),
    ("lanczos", "sinc"): (lanczos, False),
    ("nuttall", "nutl", "nut"): (nuttall, False),
    ("parzen", "parz", "par"): (parzen, False),
    ("taylor", "taylorwin"): (taylor, "OPTIONAL"),
    ("triangle", "triang", "tri"): (triang, False),
    ("tukey", "tuk"): (tukey, "OPTIONAL"),
}


_WIN_FUNCS = dict()


for nn_, v_ in _WIN_FUNC_DATA.items():
    _WIN_FUNCS.update({n_: v_ for n_ in nn_})


def get_window(window, Nx, fftbins=True, *, xp=None, device=None):
    """Convenience function for creating various windows."""
    _check_backend(xp, device)
    if not (Nx > 0 and isinstance(Nx, numbers.Integral)):
        raise ValueError(f"Parameter Nx={Nx!r} is not a positive integer")
    if not isinstance(fftbins, bool):
        raise ValueError(f"Parameter fftbins={fftbins!r} is not of type bool!")
    if not isinstance(window, str | tuple):
        try:
            beta = float(window)
        except Exception as float_exception:
            err_msg = f"Parameter window={window!r} must be a tuple, a string or a float!"
            raise ValueError(err_msg) from float_exception
        return kaiser(Nx, beta, not fftbins, xp=xp, device=device)
    if isinstance(window, tuple) and (not isinstance(window[0], str)):
        raise ValueError(f"First tuple entry of parameter window={window!r} is not a str!")
    sym = not fftbins
    win_name = window if isinstance(window, str) else window[0]
    if win_name.endswith("_symmetric"):
        sym, win_name = (True, win_name[:-10])
    elif win_name.endswith("_periodic"):
        sym, win_name = (False, win_name[:-9])
    if win_name not in _WIN_FUNCS:
        raise ValueError(f"Invalid window name '{win_name}' in parameter window={window!r}!")
    func, has_args = _WIN_FUNCS[win_name]
    args = window[1:] if isinstance(window, tuple) else tuple()
    if len(args) > 0 and has_args is False:
        raise ValueError(f"'{win_name}' does not allow parameters, but window={window!r}!")
    if len(args) == 0 and has_args is True:
        raise ValueError(f"'{win_name}' must have parameters, but window={window!r}!")
    if not has_args:
        return func(Nx, sym=sym, xp=xp, device=device)
    if func is dpss:
        if len(args) != 1:
            raise ValueError(f"Window {win_name} must have one parameter but window={window!r}")
        return dpss(Nx, args[0], Kmax=None, sym=sym, xp=xp, device=device)
    if func is general_cosine:
        if not (xp is None and device is None):
            raise ValueError("'general_cosine' does not accept the parameters xp " + "and device not being None!")
        return general_cosine(Nx, *args, sym=sym)
    return func(Nx, *args, sym=sym, xp=xp, device=device)


def _i0(x):
    # Modified Bessel I0, power series in x^2/4.
    x = np.asarray(x)
    y = np.ones_like(x)
    term = y.copy()
    k = 1
    while True:
        term = term * (x / (2 * k)) ** 2
        nxt = y + term
        if not np.any(nxt > y):
            return nxt
        y = nxt
        k += 1


def _tridiagonal(d, e, select, select_range):
    matrix = np.diag(d) + np.diag(e, 1) + np.diag(e, -1)
    w, v = np.linalg.eigh(matrix)
    lo, hi = select_range
    return w[lo : hi + 1], v[:, lo : hi + 1]

try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
