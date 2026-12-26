"""Piecewise cubics from the kernels of engine/algo-interpolate-piecewise-cubic: for scipy.interpolate (CubicSpline,
PPoly.integrate and .antiderivative) and MATLAB's interp1, pchip, makima and spline.

A function returns None where the kernel has no answer (numbers that aren't finite, steps or coefficients whose products
leave the range of a double): its caller then goes on with the code it has without a kernel.
"""

from math import factorial

import numpy as np
import _algos

_RULES = {"pchip": 0, "makima": 1, "spline": 2, "cubic": 3}


def _call(kernel, arrays, numbers):
    got = _algos.call("interpolate", kernel, [None if a is None else np.ascontiguousarray(a, np.float64) for a in arrays],
                      numbers)
    return None if type(got) is int else got


def _parts(a):
    """an array whose last axis is the columns, with a complex column as two real ones"""
    return np.concatenate((a.real, a.imag), axis=-1) if a.dtype.kind == "c" else a


def _joined(a, like):
    """_parts undone"""
    if like.dtype.kind != "c":
        return a
    k = a.shape[-1] // 2
    r = np.empty(a.shape[:-1] + (k,), np.complex128)
    r.real, r.imag = a[..., :k], a[..., k:]
    return r


def coefficients(x, y, rule):
    """the curve through the columns of y (n, k) at increasing x, as PPoly has it: (4, n - 1, k)"""
    v = _parts(y)
    got = _call("pwcubic", (x, v.T, None), (v.shape[1], _RULES[rule]))
    if got is None:
        return None
    return np.ascontiguousarray(_joined(got[0].reshape(v.shape[1], len(x) - 1, 4).transpose(2, 1, 0), y))


def values(x, y, rule, q):
    """its values at q, beyond the ends too: (len(q), k)"""
    v = _parts(y)
    if not len(q):
        return np.empty((0, y.shape[1]), y.dtype)
    got = _call("pwcubic", (x, v.T, q), (v.shape[1], _RULES[rule]))
    return None if got is None else _joined(got[0].reshape(v.shape[1], len(q)).T, y)


def _rising(c, x):
    """the breaks and [column][piece][power], over -x where x decreases"""
    v = _parts(c)
    if x[-1] < x[0]:
        x = -x
        v = v * ((-1.0) ** np.arange(len(v) - 1, -1, -1)).reshape(-1, 1, 1)
    return x, v.transpose(2, 1, 0)


def integral(c, x, a, b):
    """the integral from a to b of each column of c (order, pieces, k), the end pieces continued"""
    if len(c) > 17:  # (the kernel's degrees end at 16)
        return None
    if x[-1] < x[0]:
        a, b = -b, -a
    x, v = _rising(c, x)
    got = _call("pwcubic-integral", (x, v), (len(c) - 1, len(v), a, b))
    return None if got is None else _joined(got[0], c)


def continuous(c, x, order):
    """the lowest order + 1 coefficients of an antiderivative c (order, pieces, k), so that it and its derivatives up to
    `order` are 0 at x[0] and continuous: written into c, and True"""
    if len(c) > 17:
        return None
    sign = -1.0 if x[-1] < x[0] else 1.0
    for m in range(order, -1, -1):
        # (the derivative of order m + 1, whose antiderivative gives the coefficient of the power m)
        d = c[:len(c) - m - 1]
        factor = np.ones(len(d))
        for j in range(m + 1):
            factor = factor * np.arange(len(c) - 1 - j, m - j, -1)
        u, v = _rising(d * factor.reshape(-1, 1, 1), x)
        got = _call("pwcubic-sums", (u, v), (len(d) - 1, len(v)))
        if got is None:
            return None
        c[len(c) - 1 - m] = _joined(sign * got[0].reshape(len(v), -1).T, c) / factorial(m)
    return True
