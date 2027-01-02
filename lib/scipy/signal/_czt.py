"""The chirp z-transform: the names, arguments, messages and FFT method of SciPy 1.18.1's signal/_czt.py (see NOTICE.md).

Along a circle the sum is a convolution with a chirp (Bluestein's way), done by FFT.  Along a spiral the chirp grows or
decays like exp(k**2), and its largest values would drown the others: there each sum is evaluated by itself."""

import cmath
import math
import numbers

import numpy as np

from ._support import _fast_len


def _sizes(n, m):
    """n and m (n where None) as integers, at least 1."""
    if not isinstance(n, numbers.Integral) or n < 1:
        raise ValueError(f"Invalid number of CZT data points ({n}) specified. n must be positive and integer type.")
    if m is None:
        return n, n
    if not isinstance(m, numbers.Integral) or m < 1:
        raise ValueError(f"Invalid number of CZT output points ({m}) specified. m must be positive and integer type.")
    return n, m


def czt_points(m, w=None, a=1 + 0j):
    """The m points a * w**-k, k = 0, 1, ..., m - 1, of the z-plane at which a chirp z-transform is taken.  Without w
    they go once around the circle through a, counterclockwise."""
    m = _sizes(1, m)[1]
    k = np.arange(m)
    if w is None:
        return 1.0 * a * np.exp(2j * np.pi * k / m)
    return 1.0 * a * (1.0 * w) ** -k


class CZT:
    """The chirp z-transform of n samples x at the m points z = a * w**-k: the sums of x[j] * z**-j.  It is prepared
    once and can be called with any number of signals, each along `axis`."""

    def __init__(self, n, m=None, w=None, a=1 + 0j):
        n, m = _sizes(n, m)
        k = np.arange(max(m, n))
        if w is None:
            # (k**2 is reduced by the chirp's period first, so that a long signal loses no digits)
            chirp = np.exp(-1j * np.pi * (k * k % (2 * m)) / m)
            w = cmath.exp(-2j * cmath.pi / m)
        else:
            w = 1.0 * w
            size = abs(w)
            if size == 0 or not math.isfinite(size) or abs(math.log(size)) * len(k) ** 2 > 4:
                chirp = None
            else:
                chirp = (w + 0j) ** (k * k / 2.0)
        self.w, self.a, self.m, self.n = w, 1.0 * a, m, n
        self._prepare(chirp, None if chirp is None else self.a ** -k[:n])

    def _prepare(self, chirp, start):
        self._chirp = chirp
        if chirp is None:
            return
        n, m = self.n, self.m
        self._before = start * chirp[:n]
        self._after = chirp[:m]
        self._length = _fast_len(n + m - 1)
        self._filter = np.fft.fft(1 / np.concatenate((chirp[n - 1:0:-1], chirp[:m])), self._length)

    def __call__(self, x, *, axis=-1):
        """The transform of x along axis."""
        x = np.asarray(x)
        if x.shape[axis] != self.n:
            raise ValueError(f"CZT defined for length {self.n}, not {x.shape[axis]}")
        x = np.moveaxis(x, axis, -1)
        if self._chirp is None:
            y = self._sums(x)
        else:
            y = np.fft.ifft(self._filter * np.fft.fft(x * self._before, self._length))
            y = y[..., self.n - 1:self.n + self.m - 1] * self._after
        return np.moveaxis(y, -1, axis)

    def _sums(self, x):
        step = (self.w + 0j) ** np.arange(self.m) / self.a  # 1/z
        y = np.zeros(x.shape[:-1] + (self.m,), complex)
        for j in range(self.n - 1, -1, -1):
            y = y * step + x[..., j:j + 1]
        return y

    def points(self):
        """The points of the z-plane at which the transform is taken."""
        return czt_points(self.m, self.w, self.a)


class ZoomFFT(CZT):
    """The Fourier transform of n samples at m equally spaced frequencies from fn[0] to fn[1] (from 0 to fn if fn is one
    number), of a sampling rate fs.  The last frequency itself is taken only with endpoint=True."""

    def __init__(self, n, fn, m=None, *, fs=2, endpoint=False):
        n, m = _sizes(n, m)
        if np.size(fn) == 2:
            f1, f2 = fn
        elif np.size(fn) == 1:
            f1, f2 = 0.0, fn
        else:
            raise ValueError("fn must be a scalar or 2-length sequence")
        self.f1, self.f2, self.fs = f1, f2, fs
        # (a single point is the first frequency, whether the last one is asked for or not)
        turns = (f2 - f1) / fs if not endpoint else (f2 - f1) * m / (fs * (m - 1)) if m > 1 else 0.0
        k = np.arange(max(m, n))
        self.w = cmath.exp(-2j * cmath.pi / m * turns)
        self.a = cmath.exp(2j * cmath.pi * f1 / fs)
        self.m, self.n = m, n
        self._prepare(np.exp(-1j * np.pi * turns * (k * k) / m), np.exp(-2j * np.pi * f1 / fs * k[:n]))


def czt(x, m=None, w=None, a=1 + 0j, *, axis=-1):
    """The chirp z-transform of x along axis: the sums of x[j] * z**-j at the m points z = a * w**-k.  Without w, a and
    m it is the discrete Fourier transform."""
    x = np.asarray(x)
    return CZT(x.shape[axis], m, w, a)(x, axis=axis)


def zoom_fft(x, fn, m=None, *, fs=2, endpoint=False, axis=-1):
    """The Fourier transform of x along axis at m equally spaced frequencies from fn[0] to fn[1] (from 0 to fn if fn is
    one number), of a sampling rate fs.  The last frequency itself is taken only with endpoint=True."""
    x = np.asarray(x)
    return ZoomFFT(x.shape[axis], fn, m, fs=fs, endpoint=endpoint)(x, axis=axis)
