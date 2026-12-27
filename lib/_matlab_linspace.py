"""linspace's points, for lib/_matlab.py, and the helpers it shares with
lib/_matlab_matrices.py.

Written from public sources: MathWorks' linspace page (below) and T. Ogita,
S. M. Rump and S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput.
26 (2005) 1955-1988, https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf (its
section 3: algorithms 3.1 to 3.3, exact sums and products).
"""
import math

import numpy as np


class MatrixFunctionError(ValueError):
    """The input is invalid, or the documentation does not settle its result."""


def _fail(text):
    raise MatrixFunctionError(text)


def _is_single(*arrays):
    return any(np.asarray(a).dtype in (np.float32, np.complex64) for a in arrays)


def _to_single(a):
    a = np.asarray(a)
    return a.astype(np.complex64 if np.iscomplexobj(a) else np.float32)


def _floating(a, name):
    """a in double precision (real or complex)."""
    a = np.asarray(a)
    if a.dtype.kind not in "biufc":
        _fail(f"{name} must be numeric")
    return a.astype(np.complex128 if a.dtype.kind == "c" else np.float64)


def _times2(x, e):
    """x * 2**e for -1074 <= e <= 2000, rounded at most once (numpy.ldexp,
    which Sagebrush's numpy lacks)."""
    return x * 2.0 ** e if e < 1024 else x * 2.0 ** 1000 * 2.0 ** (e - 1000)


# -------------------------------------------------------------- linspace

def _two_sum(a, b):
    """a + b = s + t exactly (Ogita, Rump & Oishi 2005, Algorithm 3.1)."""
    s = a + b
    z = s - a
    return s, (a - (s - z)) + (b - z)


def _split(a):
    """a in two halves of 26 bits (Ogita, Rump & Oishi 2005, Algorithm 3.2)."""
    c = 134217729.0 * a                          # 2^27 + 1
    high = c - (c - a)
    return high, a - high


def _two_product(a, b):
    """a * b = p + t exactly (Ogita, Rump & Oishi 2005, Algorithm 3.3)."""
    p = a * b
    a1, a2 = _split(a)
    b1, b2 = _split(b)
    return p, a2 * b2 - (((p - a1 * b1) - a2 * b1) - a1 * b2)


def _spaced(a, b, n):
    """a + k*(b-a)/N for k = 0..N, N = n-1 >= 1, each rounded nearly correctly."""
    N = float(n - 1)
    k = np.arange(n, dtype=float)
    top = max(abs(a), abs(b))
    if not math.isfinite(a) or not math.isfinite(b):
        # the limit of (1-t)*a + t*b for 0 < t < 1 does not depend on t
        inner = math.nan if math.isnan(a) or math.isnan(b) or a == -b \
            else (a if math.isinf(a) else b)
        y = np.full(n, inner)
    elif top == 0:
        y = np.zeros(n)
    else:
        e = math.frexp(top)[1]
        # The numerator a*(N-k) + b*k as an unevaluated sum of two doubles.
        p, dp = _two_product(_times2(a, -e), N - k)
        q, dq = _two_product(_times2(b, -e), k)
        s, ds = _two_sum(p, q)
        high, low = _two_sum(s, ds + (dp + dq))
        y = high / N
        back, dback = _two_product(y, N)
        y = y + (((high - back) - dback) + low) / N
        y = np.clip(_times2(y, e), min(a, b), max(a, b))
    y[0], y[-1] = a, b
    return y


def linspace(x1, x2, n=100):
    """n points from x1 to x2 as a 1-by-n array:
    https://www.mathworks.com/help/matlab/ref/double.linspace.html

    Spacing (x2-x1)/(n-1), both ends exact; n is rounded down; n = 1 gives x2,
    n <= 0 an empty 1-by-0 array, n = NaN gives NaN.  With an infinite or NaN
    end the inner points are the limit of (1-t)*x1 + t*x2, 0 < t < 1: the
    infinity, or NaN between opposite infinities and next to a NaN.
    """
    ends = []
    for x, name in ((x1, "x1"), (x2, "x2")):
        a = np.asarray(x)
        if a.size != 1 or (a.dtype.kind not in "fc" and not isinstance(x, (int, float))):
            _fail(f"linspace: {name} must be a single or double scalar")
        ends.append(_floating(a, name).reshape(-1)[0])
    single = _is_single(x1, x2)
    a, b = ends
    is_complex = isinstance(a, np.complex128) or isinstance(b, np.complex128)
    count = np.asarray(n)
    if count.size != 1 or count.dtype.kind not in "biuf":
        _fail("linspace: n must be a real scalar")
    count = float(count.reshape(-1)[0])
    if math.isnan(count):
        y = np.array([math.nan])
    elif math.isinf(count) and count > 0:
        _fail("linspace: n must not be infinite")
    else:
        count = 0 if count < 1 else math.floor(count)
        if count == 0:
            y = np.zeros(0, dtype=complex if is_complex else float)
        elif count == 1:
            y = np.array([b])
        elif count == 2:
            y = np.array([a, b])
        else:
            if is_complex:
                y = np.empty(count, dtype=complex)
                y.real = _spaced(float(a.real), float(b.real), count)
                y.imag = _spaced(float(a.imag), float(b.imag), count)
            else:
                y = _spaced(float(a), float(b), count)
    y = y.reshape(1, -1)
    return _to_single(y) if single else y
