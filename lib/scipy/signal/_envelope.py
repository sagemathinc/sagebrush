"""Envelopes: follows SciPy 1.18.1's signal/_signaltools.py (BSD-3-Clause, see NOTICE.md)."""

import numpy as np

from ._filter import resample


def _whole(v):
    return isinstance(v, (int, np.integer))


def envelope(z, bp_in=(1, None), *, n_out=None, squared=False, residual="lowpass", axis=-1):
    """The envelope of a real or complex signal z of n samples along axis: the size of its part in the frequency band
    bp_in, counted in cycles over the n samples from bp_in[0] up to but without bp_in[1] (None: as far as they go).  A real
    signal's part is taken as an analytic signal, without negative frequencies.  With it comes, stacked along a new first
    axis, the residual: what lies below the band ('lowpass'), all outside it ('all'), or none (None).  n_out is the number
    of samples of the result; of a band with more frequencies than that the uppermost are left out."""
    z = np.asarray(z)
    if not -z.ndim <= axis < z.ndim:
        raise ValueError(f"Invalid parameter {axis=} for {z.shape=}!")
    if not z.shape[axis] > 0:
        raise ValueError(f"z.shape[axis] not > 0 for {z.shape=}, {axis=}!")
    if len(bp_in) != 2 or not all(b is None or _whole(b) for b in bp_in):
        raise ValueError(f"{bp_in=} isn't a 2-tuple of type (int | None, int | None)!")
    if not (n_out is None or _whole(n_out) and n_out > 0):
        raise ValueError(f"{n_out=} is not a positive integer or None!")
    if residual not in ("lowpass", "all", None):
        raise ValueError(f"{residual=} not in ['lowpass', 'all', None]!")
    n = z.shape[axis]
    n_out = n if n_out is None else int(n_out)
    first = -(n // 2)  # the frequencies are first, ..., -1, 0, 1, ..., last - 1; that of index i in the transform is i or i - n
    last = (n + 1) // 2
    start = first if bp_in[0] is None else int(bp_in[0])
    stop = last if bp_in[1] is None else int(bp_in[1])
    if not first <= start < stop <= last:
        raise ValueError(f"`-n//2 <= bp_in[0] < bp_in[1] <= (n+1)//2` does not hold for n={z.shape[axis]=} and {bp_in=}!")
    z = np.moveaxis(z, axis, -1)
    real = z.dtype.kind != "c"
    if real:
        half = np.fft.rfft(z)
        Z = np.zeros(z.shape, half.dtype)
        Z[..., :n // 2 + 1] = half
        Z[..., 1:last] *= 2
    else:
        Z = np.fft.fft(z)
    # (moving the band to the frequencies from 0 on leaves the size as it is)
    part = np.fft.ifft(Z[..., np.arange(start, stop) % n], n=n_out) * (n_out / n)
    size = part.real ** 2 + part.imag ** 2 if squared else np.abs(part)
    size = np.moveaxis(size, -1, axis)
    if residual is None:
        return size
    Z[..., np.arange(start, last if residual == "lowpass" else stop) % n] = 0
    if real:
        half = Z[..., :n // 2 + 1]
        half[..., 1:last] /= 2
        m = min(n, n_out)
        if n_out != n and m % 2 == 0:  # (the frequency m/2 stands for m/2 and -m/2 in one of the two lengths only)
            half[..., m // 2] *= 2 if n_out < n else 0.5
        rest = np.fft.irfft(half, n=n_out) * (n_out / n)
    else:
        rest = resample(Z, n_out, axis=-1, domain="freq")
    return np.stack((size, np.moveaxis(rest, -1, axis)), axis=0)
