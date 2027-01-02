"""Adapted from SciPy 1.18.1 signal/_waveforms.py, _max_len_seq.py (BSD-3-Clause, see NOTICE.md)."""

import numpy as np
from numpy import asarray, cos, exp, log, pi, sin, sqrt, zeros

from ._support import xp_promote


def sawtooth(t, width=1.0):
    """Return a periodic sawtooth or triangle waveform."""
    t, w = xp_promote(t, width, broadcast=True, force_floating=True)
    y = np.zeros_like(t)
    mask1 = (w > 1) | (w < 0)
    y[mask1] = np.nan
    tmod = t % (2 * np.pi)
    mask2 = ~mask1 & (tmod < w * 2 * np.pi)
    y[mask2] = tmod[mask2] / (np.pi * w[mask2]) - 1
    mask3 = ~(mask1 | mask2)
    y[mask3] = (np.pi * (w[mask3] + 1) - tmod[mask3]) / (np.pi * (1 - w[mask3]))
    return y


def square(t, duty=0.5):
    """Return a periodic square-wave waveform."""
    t, w = xp_promote(t, duty, force_floating=True, broadcast=True)
    y = np.zeros_like(t)
    mask1 = (w > 1) | (w < 0)
    y[mask1] = np.nan
    tmod = t % (2 * np.pi)
    mask2 = ~mask1 & (tmod < w * 2 * np.pi)
    y[mask2] = 1
    mask3 = ~(mask1 | mask2)
    y[mask3] = -1
    return y


def gausspulse(t, fc=1000, bw=0.5, bwr=-6, tpr=-60, retquad=False, retenv=False):
    """Return a Gaussian modulated sinusoid."""
    if fc < 0:
        raise ValueError(f"Center frequency (fc={fc:.2f}) must be >=0.")
    if bw <= 0:
        raise ValueError(f"Fractional bandwidth (bw={bw:.2f}) must be > 0.")
    if bwr >= 0:
        raise ValueError(f"Reference level for bandwidth (bwr={bwr:.2f}) must be < 0 dB")
    ref = pow(10.0, bwr / 20.0)
    a = -((pi * fc * bw) ** 2) / (4.0 * log(ref))
    if isinstance(t, str):
        if t == "cutoff":
            if tpr >= 0:
                raise ValueError("Reference level for time cutoff must be < 0 dB")
            tref = pow(10.0, tpr / 20.0)
            return sqrt(-log(tref) / a)
        else:
            raise ValueError("If `t` is a string, it must be 'cutoff'")
    yenv = exp(-a * t * t)
    yI = yenv * cos(2 * pi * fc * t)
    yQ = yenv * sin(2 * pi * fc * t)
    if not retquad and (not retenv):
        return yI
    if not retquad and retenv:
        return (yI, yenv)
    if retquad and (not retenv):
        return (yI, yQ)
    if retquad and retenv:
        return (yI, yQ, yenv)


def chirp(t, f0, t1, f1, method="linear", phi=0, vertex_zero=True, *, complex=False):
    """Frequency-swept cosine generator."""
    phase = _chirp_phase(t, f0, t1, f1, method, vertex_zero) + np.deg2rad(phi)
    return np.exp(1j * phase) if complex else np.cos(phase)


def _chirp_phase(t, f0, t1, f1, method="linear", vertex_zero=True):
    t = asarray(t)
    f0 = float(f0)
    t1 = float(t1)
    f1 = float(f1)
    if method in ["linear", "lin", "li"]:
        beta = (f1 - f0) / t1
        phase = 2 * pi * (f0 * t + 0.5 * beta * t * t)
    elif method in ["quadratic", "quad", "q"]:
        beta = (f1 - f0) / t1**2
        if vertex_zero:
            phase = 2 * pi * (f0 * t + beta * t**3 / 3)
        else:
            phase = 2 * pi * (f1 * t + beta * ((t1 - t) ** 3 - t1**3) / 3)
    elif method in ["logarithmic", "log", "lo"]:
        if f0 * f1 <= 0.0:
            raise ValueError("For a logarithmic chirp, f0 and f1 must be nonzero and have the same sign.")
        if f0 == f1:
            phase = 2 * pi * f0 * t
        else:
            beta = t1 / log(f1 / f0)
            phase = 2 * pi * beta * f0 * (pow(f1 / f0, t / t1) - 1.0)
    elif method in ["hyperbolic", "hyp"]:
        if f0 == 0 or f1 == 0:
            raise ValueError("For a hyperbolic chirp, f0 and f1 must be nonzero.")
        if f0 == f1:
            phase = 2 * pi * f0 * t
        else:
            sing = -f1 * t1 / (f0 - f1)
            phase = 2 * pi * (-sing * f0) * log(np.abs(1 - t / sing))
    else:
        raise ValueError(
            f"method must be 'linear', 'quadratic', 'logarithmic', or 'hyperbolic', but a value of {method!r} was given."
        )
    return phase


def sweep_poly(t, poly, phi=0):
    """A cosine whose frequency at the time t is the polynomial poly there (coefficients highest power first, or a poly1d), and
    whose phase at t = 0 is phi degrees."""
    return cos(2 * pi * np.polyval(np.polyint(poly), t) + phi * (pi / 180))


def unit_impulse(shape, idx=None, dtype=float):
    """Unit impulse signal (discrete delta function) or unit basis vector."""
    out = zeros(shape, dtype)
    shape = np.atleast_1d(shape)
    if idx is None:
        idx = (0,) * len(shape)
    elif idx == "mid":
        idx = tuple(shape // 2)
    elif not hasattr(idx, "__iter__"):
        idx = (idx,) * len(shape)
    out[idx] = 1
    return out


_mls_taps = {
    2: [1],
    3: [2],
    4: [3],
    5: [3],
    6: [5],
    7: [6],
    8: [7, 6, 1],
    9: [5],
    10: [7],
    11: [9],
    12: [11, 10, 4],
    13: [12, 11, 8],
    14: [13, 12, 2],
    15: [14],
    16: [15, 13, 4],
    17: [14],
    18: [11],
    19: [18, 17, 14],
    20: [17],
    21: [19],
    22: [21],
    23: [18],
    24: [23, 22, 17],
    25: [22],
    26: [25, 24, 20],
    27: [26, 25, 22],
    28: [25],
    29: [27],
    30: [29, 28, 7],
    31: [28],
    32: [31, 30, 10],
}


def max_len_seq(nbits, state=None, length=None, taps=None):
    """Maximum length sequence (MLS) generator."""
    taps_dtype = np.int32 if np.intp().itemsize == 4 else np.int64
    if taps is None:
        if nbits not in _mls_taps:
            known_taps = np.array(list(_mls_taps.keys()))
            raise ValueError(f"nbits must be between {known_taps.min()} and {known_taps.max()} if taps is None")
        taps = np.array(_mls_taps[nbits], taps_dtype)
    else:
        taps = np.unique(np.array(taps, taps_dtype))[::-1]
        if np.any(taps < 0) or np.any(taps > nbits) or taps.size < 1:
            raise ValueError("taps must be non-empty with values between zero and nbits (inclusive)")
        taps = np.array(taps)
    n_max = 2**nbits - 1
    if length is None:
        length = n_max
    else:
        length = int(length)
        if length < 0:
            raise ValueError("length must be greater than or equal to 0")
    if state is None:
        state = np.ones(nbits, dtype=np.int8, order="c")
    else:
        state = np.array(state, dtype=bool, order="c").astype(np.int8)
    if state.ndim != 1 or state.size != nbits:
        raise ValueError("state must be a 1-D array of size nbits")
    if np.all(state == 0):
        raise ValueError("state must not be all zeros")
    seq = np.empty(length, dtype=np.int8, order="c")
    state = _max_len_seq_inner(taps, state, nbits, length, seq)
    return (seq, state)


def _max_len_seq_inner(taps, state, nbits, length, seq):
    # Feedback shift register, retaining the state for continuation.
    for i in range(length):
        bit = int(state[0])
        seq[i] = bit
        for tap in taps:
            bit ^= int(state[int(tap) % nbits])
        state[:-1] = state[1:].copy()
        state[-1] = bit
    return state
