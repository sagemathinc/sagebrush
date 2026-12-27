"""frexp's exponent and ldexp on arrays of doubles, each result rounded at most once: for the matrix and data functions
that scale by powers of two (lib/_matlab_rank.py, _matlab_null_rational.py, _matlab_rescale.py)."""

import math

import numpy as np


def exponent(a):
    """e with 0.5 <= |a| * 2**-e < 1, for each element of a (finite); 0 for 0. A number gives an int"""
    if isinstance(a, (int, float)) or np.ndim(a) == 0:
        return math.frexp(float(a))[1]
    a = np.abs(np.asarray(a, dtype=np.float64))
    if a.size < 32:
        return np.array([math.frexp(x)[1] for x in a.reshape(-1).tolist()], dtype=np.int64).reshape(a.shape)
    e = np.where(a > 0, np.floor(np.log2(np.where(a > 0, a, 1.0))) + 1, 0.0)
    # (the logarithm is rounded: one off next to a power of two)
    m = ldexp(a, -e)
    e = np.where(m >= 1, e + 1, np.where((m < 0.5) & (a > 0), e - 1, e))
    return e.astype(np.int64)


def ldexp(a, e):
    """a * 2**e, e a whole number or an array of them that fits a"""
    if np.ndim(e) == 0:
        e = int(e)
        if -1022 <= e <= 1022:
            return a * 2.0 ** e
        for step in _steps(e):
            a = a * 2.0 ** step
        return a
    e = np.asarray(e, dtype=np.float64)
    inside = np.minimum(np.maximum(e, -1022.0), 1022.0)
    if np.all(inside == e):
        return a * np.power(2.0, e)
    # (2^1022 at a time upwards. Downwards the last factor is 2^-1022, and only it can round a result that isn't 0)
    rest = np.minimum(np.maximum(e - inside, -1200.0), 1200.0)
    half = np.floor(rest / 2)
    for step in (half, rest - half, inside):
        a = a * np.power(2.0, step)
    return a


def _steps(e):
    """the factors' exponents for an |e| above 1022, as ldexp's for an array"""
    inside = max(-1022, min(1022, e))
    rest = max(-1200, min(1200, e - inside))
    return rest // 2, rest - rest // 2, inside
