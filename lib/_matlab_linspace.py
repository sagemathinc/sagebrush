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
    with np.errstate(over="ignore"):             # Inf beyond the range of single
        return a.astype(np.complex64 if np.iscomplexobj(a) else np.float32)


def _floating(a, name):
    """a in double precision (real or complex); a itself if it is so already,
    so never write to the result."""
    a = np.asarray(a)
    if a.dtype in (np.float64, np.complex128):
        return a
    if a.dtype.kind not in "biufc":
        _fail(f"{name} must be numeric")
    return a.astype(np.complex128 if a.dtype.kind == "c" else np.float64)


def _two_powers(e):
    """Two doubles whose product is 2**e, |e| < 2000.  Of the two
    multiplications by them only the last can round."""
    if e > 1023:
        return 2.0 ** 1023, 2.0 ** (e - 1023)
    if e < -1022:
        return 2.0 ** (e + 1022), 2.0 ** -1022
    return 2.0 ** e, 1.0


def _ldexp(x, e):
    """x * 2**e.  (Sagebrush's numpy has no ldexp or frexp.)"""
    first, second = _two_powers(e)
    return x * first if second == 1 else x * first * second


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


def _whole_product(a, k):
    """a * k = p + t exactly for whole 0 <= k < 2^26: the split of k is (k, 0),
    so Algorithm 3.3 loses the terms with its second half."""
    p = k * a
    a1, a2 = _split(a)
    t = k * a1
    t -= p
    t += k * a2
    return p, t


def _spaced(a, b, n, single=False):
    """n >= 3 points from a to b: rounded correctly up to 4096 points, the
    quick way beyond, the careful way there for ends of extreme size."""
    if not math.isfinite(a) or not math.isfinite(b):
        # the limit of (1-t)*a + t*b for 0 < t < 1 does not depend on t
        inner = math.nan if math.isnan(a) or math.isnan(b) or a == -b \
            else (a if math.isinf(a) else b)
        y = np.full(n, inner)
        y[0], y[-1] = a, b
        return y
    if a == b:
        return np.full(n, a)
    if n <= 4096:
        return _spaced_exact(a, b, n, single)
    y = None
    if 1e-200 < max(abs(a), abs(b)) < 1e200:
        y = _spaced_quick(a, b, n)
    return _spaced_careful(a, b, n) if y is None else y


def _spaced_exact(a, b, n, single):
    """a + k*(b-a)/N for k = 0..N, N = n-1, each rounded once.

    With a = A/D and b = B/D in integers, element k is (A*N + k*(B-A))/(D*N),
    and Python divides integers with correct rounding (ties to even).  For
    single the doubles returned are such that rounding them to single gives
    what one rounding of the exact value gives: near the middle between two
    singles, an inexact y with an even last bit is moved one unit towards the
    exact value.  Its last bit is then odd, so it is not the middle itself, and
    it is on the same side of the middle as the exact value.
    """
    (A, p), (B, q) = a.as_integer_ratio(), b.as_integer_ratio()
    D, N = max(p, q), n - 1                      # p and q are powers of 2
    A, B = A * (D // p) * N, B * (D // q) * N
    D *= N
    step = (B - A) // N
    y = np.array([v / D for v in range(A, B + (1 if step > 0 else -1), step)])
    if single:
        up, down = np.nextafter(y, math.inf), np.nextafter(y, -math.inf)
        for k in np.flatnonzero(_to_single(up) != _to_single(down)).tolist():
            r, s = y[k].item().as_integer_ratio()
            side = (A + k * step) * s - r * D    # the sign of exact minus y
            if side and int(math.frexp(y[k])[0] * 2.0 ** 53) % 2 == 0:
                y[k] = up[k] if side > 0 else down[k]
    y[0], y[-1] = a, b
    return y


def _spaced_quick(a, b, n):
    """The first half as a + k*h, the second as b - k*h, h = (b-a)/(n-1).

    h is held as hi + lo, hi so short that k*hi is exact.  Then k*h is rounded
    once (to within a tiny rest) and the sum once: the error is at most
    ulp(k*h)/2 + ulp(y)/2 <= 1 ulp of the larger end, as k*h <= |b-a|/2.
    Both roundings preserve order, so each half is monotonic; the middle is
    looked at, and None returned if it is not.  b-a, h, hi, lo only change sign
    when a and b are exchanged, so reversal gives the same numbers.
    """
    N = n - 1
    d, rest = _two_sum(b, -a)
    h = d / N
    c = float((1 << N.bit_length()) + 1) * h     # Algorithm 3.2, another length
    hi = c - (c - h)
    lo = ((d - hi * N) + rest) / N               # d - hi*N is exact
    m = n // 2
    x = np.arange(m, dtype=float)
    tail = x * lo
    x *= hi
    x += tail
    y = np.empty(n)
    y[:m] = x + a
    y[n - m:] = (b - x)[::-1]
    if n % 2:
        y[m] = a / 2 + b / 2
    y[0], y[-1] = a, b
    middle = y[m - 1:m + 2].tolist()
    if middle != sorted(middle, reverse=b < a):
        return None
    return y


def _spaced_careful(a, b, n):
    """a + k*(b-a)/N for k = 0..N, N = n-1, each rounded nearly correctly.
    a and b are finite and differ."""
    N = float(n - 1)
    k = np.arange(n, dtype=float)
    top = max(abs(a), abs(b))
    e = math.frexp(top)[1]
    # The numerator a*(N-k) + b*k as an unevaluated sum of two doubles.
    product = _whole_product if n <= 2 ** 26 else _two_product
    p, dp = product(float(_ldexp(a, -e)), N - k)
    q, dq = product(float(_ldexp(b, -e)), k)
    s, ds = _two_sum(p, q)
    high, low = _two_sum(s, ds + (dp + dq))
    y = high / N
    back, dback = _two_product(y, N)
    y = y + (((high - back) - dback) + low) / N
    y = np.clip(_ldexp(y, e), min(a, b), max(a, b))
    y[0], y[-1] = a, b
    return y


def linspace(x1, x2, n=100):
    """n points from x1 to x2 as a 1-by-n array:
    https://www.mathworks.com/help/matlab/ref/double.linspace.html

    Spacing (x2-x1)/(n-1), both ends exact; n is rounded down; n = 1 gives x2,
    n <= 0 an empty 1-by-0 array, n = NaN gives NaN.  With an infinite or NaN
    end the inner points are the limit of (1-t)*x1 + t*x2, 0 < t < 1: the
    infinity, or NaN between opposite infinities and next to a NaN.

    Up to 4096 points every element is the exact value rounded once, to double,
    or to single if an end is single (the ends themselves are used unrounded).
    Beyond, the error is at most 1 ulp of the larger end in double, and single
    results are those doubles rounded.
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
                y.real = _spaced(float(a.real), float(b.real), count, single)
                y.imag = _spaced(float(a.imag), float(b.imag), count, single)
            else:
                y = _spaced(float(a), float(b), count, single)
    y = y.reshape(1, -1)
    return _to_single(y) if single else y
