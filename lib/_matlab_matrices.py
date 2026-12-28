"""del2, corrcoef, sprand, normest, invhilb, magic and the few-point cases of
spline, for the MATLAB modules that register them.

Written from public sources, all of them read: MathWorks' documentation pages
(del2, corrcoef, cov, sprand, rand, normest, invhilb, magic, spline, mkpp);
https://hbiostat.org/bbr/corr.html section 8.2; https://dlmf.nist.gov/8.17,
/3.10, /5.11 and /7.12; MathWorld's "Hilbert Matrix" and "Magic Square"; Wikipedia's
"Strachey method for magic squares".  Not consulted, and the basis of no step:
the books and papers those pages cite (Fornberg 1988, Fisher, Numerical Recipes,
Golub and Van Loan, Choi 1983, Kraitchik 1942, Rouse Ball 1911, de Boor); our
own derivations stand in the docstrings.  Where a page is silent the function
follows a rule of our own (design/matlab.md lists them) or raises
MatrixFunctionError.
"""
from collections import namedtuple
import math

import numpy as np

from _matlab_linspace import MatrixFunctionError, _fail, _floating, _is_single, _ldexp, _to_single, _two_powers


#: Sparse matrix as triplets: 0-based rows and cols (column-major order, no
#: duplicates), values, and shape (m, n).
Sparse = namedtuple("Sparse", "rows cols vals shape")


def _count(n, name):
    """A nonnegative integer scalar."""
    a = np.asarray(n)
    if a.size != 1 or a.dtype.kind not in "biuf":
        _fail(f"{name} must be a real integer scalar")
    v = a.reshape(-1)[0].item()
    if not math.isfinite(v) or v != math.floor(v) or v < 0:
        _fail(f"{name} must be a nonnegative integer")
    return int(v)


# ---------------------------------------------- numbers of any size (del2)
# A pair (m, e) of arrays stands for m * 2**(512*e).  A nonzero m is kept in
# [2**-256, 2**256), so sums, products and quotients of two such m neither
# overflow nor underflow, and each operation rounds once, as for doubles.
# A complex number is (m, e, m', e'): the pairs of its real and imaginary part.

_ZERO = -1e9                                     # the e of a zero: below all others


def _wide(m, e=0.0):
    """m * 2**(512*e) in this form, m any finite doubles."""
    if np.iscomplexobj(m):
        return _wide(np.real(m), e) + _wide(np.imag(m), e)
    m, e = np.asarray(m, dtype=float), np.asarray(e, dtype=float)
    for _ in range(2):                           # 2**-1074 and 2**1023 need two steps
        size = np.abs(m)
        big, small = size >= 2.0 ** 256, size < 2.0 ** -256
        m = m * np.where(big, 2.0 ** -512, np.where(small, 2.0 ** 512, 1.0))
        e = e + big - small
    return m, np.where(m == 0, _ZERO, e)


def _wide_sum(a, b, sign=1.0):
    """a + sign*b.  From two steps of e on, the smaller is below 2**-512 of
    the larger and is left out."""
    if len(a) + len(b) > 4:
        a, b = (v if len(v) == 4 else v + _wide(np.zeros(np.shape(v[0]))) for v in (a, b))
        return _wide_sum(a[:2], b[:2], sign) + _wide_sum(a[2:], b[2:], sign)
    e = np.maximum(a[1], b[1])
    m = 0.0
    for (part, own), factor in ((a, 1.0), (b, sign)):
        gap = e - own
        m = m + part * np.where(gap == 0, factor, np.where(gap == 1, factor * 2.0 ** -512, 0.0))
    return _wide(m, e)


def _wide_times(a, b):
    if len(a) == 2 and len(b) == 4:
        a, b = b, a
    if len(b) == 4:
        (x, y), (u, v) = (a[:2], a[2:]), (b[:2], b[2:])
        return (_wide_sum(_wide_times(x, u), _wide_times(y, v), -1.0)
                + _wide_sum(_wide_times(x, v), _wide_times(y, u)))
    if len(a) == 4:
        return _wide_times(a[:2], b) + _wide_times(a[2:], b)
    return _wide(a[0] * b[0], a[1] + b[1])


def _wide_over(a, b):
    if len(b) == 4:                              # a conj(b) / |b|^2
        x, y = b[:2], b[2:]
        size = _wide_sum(_wide_times(x, x), _wide_times(y, y))
        return _wide_over(_wide_times(a, x + (-y[0], y[1])), size)
    if len(a) == 4:
        return _wide_over(a[:2], b) + _wide_over(a[2:], b)
    return _wide(a[0] / b[0], a[1] - b[1])


def _wide_at(a, *where):
    return tuple(part[where] for part in a)


def _wide_double(a):
    """The nearest doubles; infinite beyond their range."""
    if len(a) == 4:
        out = np.empty(np.shape(a[0]), dtype=complex)
        out.real, out.imag = _wide_double(a[:2]), _wide_double(a[2:])
        return out
    m, e = a
    m = m * np.where(e >= 2, 2.0 ** 24, np.where(e == -2, 2.0 ** -24, 1.0))
    m = m * np.where(e >= 2, 2.0 ** 1000, np.where(e == 1, 2.0 ** 512, np.where(e == 0, 1.0,
                     np.where(e == -1, 2.0 ** -512, np.where(e == -2, 2.0 ** -1000, 0.0)))))
    far = e > 2
    return np.where(far, np.copysign(np.inf, m), m) if np.any(far) else m


# ------------------------------------------------------------------ del2

def _spacing(h, n):
    """A spacing for n points, checked: (s, differences of neighbours,
    differences two places apart, bounds for the least and the largest size of
    what the formula divides by).  s is a vector of doubles, complex only if it needs to be."""
    s = np.asarray(h)
    if s.dtype.kind not in "biufc":
        _fail("del2: spacing must be numeric")
    if s.size != max(s.shape, default=1):
        _fail("del2: a spacing must be a scalar or a vector")
    if s.dtype.kind == "c" and np.any(s.imag != 0):      # true for a NaN too
        s = s.astype(complex).reshape(-1)
    else:
        s = s.real.astype(float).reshape(-1)
    if s.size == 1:
        size = float(np.abs(s[0]))
        if not np.isfinite(s[0]) or size == 0:
            _fail("del2: spacing must be finite and nonzero")
        return s, None, None, size, size
    if s.size != n:
        _fail(f"del2: a coordinate vector here needs {n} elements")
    near, across = s[1:] - s[:-1], s[2:] - s[:-2]
    sizes = [np.abs(v) for v in (near, across) if v.size]
    # Bounds from sums, quicker than min and max; those only if the sums look odd.
    low, high = min(1 / float((1 / v).sum()) for v in sizes), max(float(v.sum()) for v in sizes)
    if not (low > 1e-30 and high < 1e30):
        low, high = min(float(v.min()) for v in sizes), max(float(v.max()) for v in sizes)
    if not high < math.inf and not np.all(np.isfinite(s)):
        _fail("del2: coordinates must be finite")
    if n > 2 and low == 0:
        _fail("del2: neighbouring coordinates, and those two places apart, must "
              "differ: the formula divides by their differences")
    return s, near, across, low, high


def _second_difference_wide(u, s):
    """_second_difference for wide numbers u, with the same formulas."""
    n = u[0].shape[0]
    if n < 3:
        return _wide(np.zeros(u[0].shape))
    low, mid, high = (_wide_at(u, slice(i, n - 2 + i)) for i in range(3))
    if s.size == 1:
        h = _wide(s[0])
        inner = _wide_sum(_wide_sum(high, mid, -1.0), _wide_sum(mid, low, -1.0), -1.0)
        inner = _wide_over(_wide_over(inner, h), h)
        left = right = _wide(1.0)
    else:
        s = _wide(s.reshape((-1,) + (1,) * (u[0].ndim - 1)))
        h = _wide_sum(_wide_at(s, slice(1, None)), _wide_at(s, slice(None, -1)), -1.0)
        h1, h2 = _wide_at(h, slice(None, -1)), _wide_at(h, slice(1, None))
        inner = _wide_sum(_wide_over(_wide_sum(high, mid, -1.0), h2),
                          _wide_over(_wide_sum(mid, low, -1.0), h1), -1.0)
        across = _wide_sum(_wide_at(s, slice(2, None)), _wide_at(s, slice(None, -2)), -1.0)
        inner = _wide_over(_wide_times(_wide(2.0), inner), across)
        left = _wide_over(_wide_at(h, 0), _wide_at(h, 1))
        right = _wide_over(_wide_at(h, -1), _wide_at(h, -2))
    first, last = _wide_at(inner, 0), _wide_at(inner, -1)
    if n > 3:
        first = _wide_sum(first, _wide_times(left, _wide_sum(first, _wide_at(inner, 1), -1.0)))
        last = _wide_sum(last, _wide_times(right, _wide_sum(last, _wide_at(inner, -2), -1.0)))
    return tuple(np.concatenate([np.reshape(a, (1,) + b.shape[1:]), b, np.reshape(c, (1,) + b.shape[1:])])
                 for a, b, c in zip(first, inner, last))


def _laplacian_wide(u, axes, each, divisor):
    """The Laplacian without overflow or underflow on the way."""
    u, total = _wide(u), None
    for axis, h in zip(axes, each):
        d = _second_difference_wide(tuple(np.moveaxis(part, axis, 0) for part in u), h)
        d = tuple(np.moveaxis(part, 0, axis) for part in d)
        total = d if total is None else _wide_sum(total, d)
    return _wide_double(_wide_over(total, _wide(float(divisor))))


def _laplacian(u, axes, each, divisor):
    """Sum of the second derivatives over the axes, divided by divisor.

    Ordinary numbers go the direct way.  When the result is not finite
    although the data are, when all data are tiny, or when a spacing is
    outside 1e-100..1e100, the elements that no Inf or NaN of the data reaches
    are computed anew with a separate exponent."""
    with np.errstate(all="ignore"):
        steps = [_spacing(h, u.shape[axis]) for axis, h in zip(axes, each)]
        each = [step[0] for step in steps]
        low, high = min(step[3] for step in steps), max(step[4] for step in steps)
        total = None
        for axis, step in zip(axes, steps):
            d = np.moveaxis(_second_difference(np.moveaxis(u, axis, 0), *step[:3]), 0, axis)
            total = d if total is None else total + d
        total /= divisor
        moderate = low > 1e-100 and high < 1e100
        check = abs(total.sum())                 # finite only if every element is
        if moderate and 1e-280 < check < math.inf:
            return total
        size = np.abs(u.real)
        if np.iscomplexobj(u):
            size = np.maximum(size, np.abs(u.imag))
        if check < math.inf:                     # everything is finite
            top = float(size.max())
            if moderate and (top == 0 or top > 1e-200):
                return total
        elif low > 1e-30 and high < 1e30:
            # Under 1e150 nothing overflows: a factor 1e60 for the two divisions
            # and 1e60 for the edges' ratio.  The Inf or NaN is then the data's.
            if 1e-190 < float(np.where(size < math.inf, size, 0.0).sum()) < 1e150:
                return total
        finite = np.isfinite(u)
        wide = _laplacian_wide(np.where(finite, u, 0.0), axes, each, divisor)
        if finite.all():
            return wide
        reached = np.zeros(u.shape)              # NaN where an Inf or NaN has a part
        marks = np.where(finite, 0.0, np.nan)
        for axis in axes:
            d = _second_difference(np.moveaxis(marks, axis, 0), np.ones(1))
            reached = reached + np.moveaxis(d, 0, axis)
        return np.where(np.isnan(reached), total, wide)


def _second_difference(u, s, near=None, across=None):
    """Second derivative along axis 0: three-point formula inside, linear
    extrapolation (in the coordinate) of those values to the two ends.
    3 points have one interior value, which then holds at the ends too; with 1
    or 2 points there is no second difference and the direction adds 0."""
    n = u.shape[0]
    out = np.empty(u.shape, dtype=complex if np.iscomplexobj(u) or np.iscomplexobj(s) else float)
    if s.size == 1:
        h = s[0]
        if n > 2:
            # Neighbours first: exact when they are within a factor 2 of each
            # other, so a large common offset is not rounded in.
            steps = u[1:] - u[:-1]
            inner = steps[1:] - steps[:-1]
            if h != 1:
                inner = inner / h
                inner /= h
            out[1:-1] = inner
        left = right = 1.0
    else:
        h = near                                 # Inf between huge ones: see _laplacian
        if n > 2:
            hh = h.reshape((-1,) + (1,) * (u.ndim - 1))
            slope = np.diff(u, axis=0) / hh
            out[1:-1] = 2 * np.diff(slope, axis=0) / across.reshape(hh[1:].shape)
            left, right = h[0] / h[1], h[-1] / h[-2]
    if n < 3:
        return np.zeros_like(out)
    if n == 3:
        out[0] = out[2] = out[1]
        return out
    out[0] = out[1] + left * (out[1] - out[2])
    out[-1] = out[-2] + right * (out[-2] - out[-3])
    return out


def del2(U, *spacing):
    """Discrete Laplacian: https://www.mathworks.com/help/matlab/ref/del2.html

    L = (second derivative)/4 for a vector, (sum over the dimensions)/(2N) for
    N >= 2 dimensions.  Spacing: none (1), one scalar, or one entry per
    dimension in the order x (dimension 2), y (dimension 1), 3, ..., N; each a
    scalar or a coordinate vector.  Nonuniform points use the second derivative
    of the parabola through three points: the difference of the two slopes
    divided by the distance (h1+h2)/2 of the interval midpoints.  That is
    2*f[x(i-1), x(i), x(i+1)], which does not depend on the order of the
    points, so coordinates need not be monotonic; only those the formula
    subtracts, neighbours and those two places apart, must differ.  Spacings
    and coordinates may be complex: the same formulas, dividing by h^2.
    """
    u = _floating(U, "U")
    if u.size == 0:
        return _to_single(u) if _is_single(U) else u     # the same size as U
    single = _is_single(U)
    shape = u.shape
    if u.size == max(shape, default=1):                     # a vector: 1-D
        if len(spacing) > 1:
            _fail("del2: a vector takes one spacing; the page does not settle more")
        L = _laplacian(u.reshape(-1), [0], spacing or [1.0], 4).reshape(shape)
    else:
        work = u
        while work.ndim > 2 and work.shape[-1] == 1:
            work = work[..., 0]
        N = work.ndim
        if len(spacing) <= 1:
            h = spacing[0] if spacing else 1.0
            if np.size(h) != 1:
                _fail("del2: a single spacing for a matrix must be a scalar")
            each = [h] * N
        elif len(spacing) == N:
            each = list(spacing)
        else:
            _fail(f"del2: give one spacing or {N} of them")
        axes = [1, 0] + list(range(2, N))
        L = _laplacian(work, axes, each, 2 * N).reshape(shape)
    return _to_single(L) if single else L


# -------------------------------------------------------------- corrcoef

def _gamma_ratio(a):
    """Gamma(a + 1/2) / Gamma(a), a > 0."""
    if a < 200:
        return math.exp(math.lgamma(a + 0.5) - math.lgamma(a))
    # DLMF 5.11.13 and .15 with 1/2 and 0; the last two terms follow from
    # R(a) R(a+1/2) = a, which fixes each coefficient in turn.
    t = 1 / a
    return math.sqrt(a) * (1 + t * (-1/8 + t * (1/128 + t * (5/1024 - t * 21/32768))))


def _beta_fraction(x, a, b):
    """The continued fraction 1/(1 + d1/(1 + d2/(1 + ...))) of DLMF 8.17.22-23
    for an array x, by Steed's algorithm, DLMF 3.10.16-17, with every b = 1."""
    D, step, value = np.ones_like(x), np.ones_like(x), np.ones_like(x)
    for k in range(1, 100000):
        m = k // 2
        if k % 2:
            t = x * (-(a + m) * (a + b + m) / ((a + 2 * m) * (a + 2 * m + 1)))
        else:
            t = x * (m * (b - m) / ((a + 2 * m - 1) * (a + 2 * m)))
        D = 1 / (1 + t * D)
        step = step * (D - 1)
        value = value + step
        if np.all(np.abs(step) < 1e-17 * np.abs(value)):
            return value
    _fail("corrcoef: the incomplete beta function did not converge")


def correlation_pvalue(r, N):
    """Two-sided p-values of r (a number or an array) from N pairs under rho = 0.

    t = r*sqrt((N-2)/(1-r^2)) has Student's distribution with nu = N-2 degrees
    of freedom (https://hbiostat.org/bbr/corr.html, 8.2).  Substituting
    x = nu/(nu+t^2) = 1-r^2 in the integral of its density turns the two tails
    into I_x(nu/2, 1/2) (DLMF 8.17), so t itself is never formed.  NaN for
    N < 3, where no degree of freedom is left.
    """
    shape = np.shape(r)
    r = np.abs(np.asarray(r, dtype=float)).reshape(-1)
    p = np.full(r.shape, np.nan)
    if N >= 3:
        p[r >= 1] = 0.0
        p[r == 0] = 1.0
        a = (N - 2) / 2
        x = (1 - r) * (1 + r)
        # x^a (1-x)^(1/2) / B(a,1/2), and Gamma(1/2) = sqrt(pi)
        scale = _gamma_ratio(a) / math.sqrt(math.pi)
        inside = (r > 0) & (r < 1)
        tail = x < (a + 1) / (a + 2.5)
        w = np.flatnonzero(inside & tail)
        if w.size:
            q = r[w]
            big = q > 0.5
            log_x = np.where(big, np.log(x[w]), np.log1p(-q * q))
            p[w] = np.exp(a * log_x) * q * scale / a * _beta_fraction(x[w], a, 0.5)
        w = np.flatnonzero(inside & ~tail)
        if w.size:
            q = r[w]
            p[w] = 1 - np.exp(a * np.log1p(-q * q)) * q * scale * 2 * _beta_fraction(q * q, 0.5, a)
        p = np.clip(p, 0, 1)
    return p.reshape(shape) if shape else float(p[0])


def _normal_half_width(alpha):
    """z with P(|Z| > z) = erfc(z/sqrt(2)) = alpha for a standard normal Z.

    Newton's method for g(u) = log erfc(u) - log(alpha).  g is decreasing and
    concave and erfc(u) <= exp(-u^2), so from u = sqrt(-log(alpha)) on, which
    is not left of the root, the steps fall to the root without overshoot.
    For tiny alpha, where erfc underflows, log erfc(u) is -u^2 plus the log of
    the asymptotic series DLMF 7.12.1, solved for u^2 by fixed-point steps."""
    if alpha >= 1:
        return 0.0
    goal = math.log(alpha)
    u = math.sqrt(-goal)
    if goal < -640:
        for _ in range(8):
            v = 1 / (2 * u * u)
            series = 1 - v * (1 - 3 * v * (1 - 5 * v * (1 - 7 * v)))
            u = math.sqrt(math.log(series / (u * math.sqrt(math.pi))) - goal)
        return u * math.sqrt(2)
    for _ in range(100):
        e = math.erfc(u)
        step = (math.log(e) - goal) * e * math.sqrt(math.pi) / 2 * math.exp(u * u)
        u += step
        if abs(step) <= 1e-15 * u:
            break
    return u * math.sqrt(2)


def correlation_bounds(r, N, alpha=0.05):
    """Bounds of the 100*(1-alpha)% interval by Fisher's z transformation:
    tanh(atanh(r) -+ z(alpha/2)/sqrt(N-3)) (https://hbiostat.org/bbr/corr.html,
    8.2), for a number or an array r.  NaN for N < 4, where the standard error
    1/sqrt(N-3) is undefined."""
    shape = np.shape(r)
    r = np.asarray(r, dtype=float).reshape(-1)
    low, high = np.full(r.shape, np.nan), np.full(r.shape, np.nan)
    if N >= 4:
        known = ~np.isnan(r)
        if alpha == 0:
            low[known], high[known] = -1.0, 1.0
        else:
            low[known] = high[known] = r[known]  # stays for |r| = 1
            w = np.flatnonzero(np.abs(r) < 1)
            half = _normal_half_width(alpha) / math.sqrt(N - 3)
            z = np.arctanh(r[w])
            low[w] = np.minimum(r[w], np.tanh(z - half))
            high[w] = np.maximum(r[w], np.tanh(z + half))
    if shape:
        return low.reshape(shape), high.reshape(shape)
    return float(low[0]), float(high[0])


def _correlate(X):
    """R of the columns of X.  A column that is constant or holds NaN or Inf
    has NaN in its row and column."""
    k = X.shape[1]
    R = np.full((k, k), np.nan, dtype=X.dtype)
    if X.shape[0] == 0:
        return R
    Z = np.ascontiguousarray(X.T)                # variables as rows: contiguous sums
    with np.errstate(all="ignore"):
        U, square = _centred(Z)
        usual = np.all((square > 1e-200) & (square < 1e200))
    if usual:                                    # finite, not constant, no scaling needed
        return _products(U, square)
    good = np.isfinite(Z).all(axis=1) & (Z != Z[:, :1]).any(axis=1)
    if not good.any():
        return R
    if not good.all():
        Z = Z[good]
    U = _scaled_deviations(Z)
    square = U.real ** 2 + U.imag ** 2 if np.iscomplexobj(U) else U * U
    C = _products(U, square.sum(axis=1))
    if good.all():
        return C
    at = np.flatnonzero(good)
    R[at[:, None], at] = C
    return R


def _scale_rows(Z, e):
    """Row i of Z times 2**e[i]."""
    first, second = zip(*(_two_powers(v) for v in e))
    Z = Z * np.array(first)[:, None]
    if min(second) < 1 or max(second) > 1:
        Z = Z * np.array(second)[:, None]
    return Z


def _row_exponents(Z):
    """For each real row the e with largest size in [2**(e-1), 2**e)."""
    return [math.frexp(v)[1] if v else None for v in np.abs(Z).max(axis=1).tolist()]


def _scaled_deviations(Z):
    """Rows minus their means times a power of two that brings the largest
    deviation near 1.  The size of the data does not tell the size of the
    deviations: in 1i + 1e-200*[1 2 3] the constant part hides them.  So the
    real and the imaginary part are each scaled by their own size, centred,
    and scaled by their own largest deviation; then the smaller is brought to
    the scale of the larger.  All scalings are exact, but for what is some 300
    orders of magnitude below the largest deviation."""
    done = []
    for part in ((Z.real, Z.imag) if np.iscomplexobj(Z) else (Z,)):
        e = [v or 0 for v in _row_exponents(part)]
        d, _ = _centred(_scale_rows(part, [-v for v in e]))
        f = _row_exponents(d)
        d = _scale_rows(d, [-(v or 0) for v in f])
        # the part's deviations are d * 2**scale; None when it is constant
        done.append((d, [None if v is None else u + v for u, v in zip(e, f)]))
    if len(done) == 1:
        return done[0][0]
    (x, ex), (y, ey) = done
    top = [max(v for v in pair if v is not None) for pair in zip(ex, ey)]
    x, y = (_scale_rows(d, [0 if v is None else max(v - t, -1900) for v, t in zip(e, top)])
            for d, e in ((x, ex), (y, ey)))
    return x + 1j * y


def _centred(Z):
    """Rows minus their means, and the sums of squares.  The first entry goes
    first: that makes an all-equal row exactly 0, and only such a row."""
    Z = Z - Z[:, :1]
    Z -= Z.mean(axis=1)[:, None]
    Z -= Z.mean(axis=1)[:, None]                 # removes the first mean's rounding
    square = Z.real ** 2 + Z.imag ** 2 if np.iscomplexobj(Z) else Z * Z
    return Z, square.sum(axis=1)


def _near_one(U, i, j, c):
    """The correlations c of the unit rows i and j of U, all with |c| near 1, anew.

    Our own rule.  With p = c/|c| (the sign of c, for real data)
        |v - p*u|^2 = (|u| - |v|)^2 + 2 |u| |v| (1 - |c|),
    so 1 - |c| is half the squared length of v - p*u.  The rounding of u and v,
    a few units of 2^-53, enters squared, where in the sum u'*v it enters as it
    is.  Data exactly on a line leave only that square, about 1e-32, and
    1 - 1e-32 rounds to 1; data just off a line keep their distance from 1.
    Nothing is compared with a tolerance, and |c| > 1 cannot come out."""
    p = c / np.abs(c)
    if len(c) <= 8 or np.iscomplexobj(U):
        out = []
        for a, b, t in zip(i.tolist(), j.tolist(), p.tolist()):
            w = U[a] * t
            w -= U[b]
            out.append(t * (1 - float(np.vdot(w, w).real) / 2))
        return np.array(out)
    # Many pairs, real: for rows a, b near the row o (up to sign) the lengths
    # |a - b|^2 = |a-o|^2 + |b-o|^2 - 2 (a-o)'*(b-o) come from one matrix
    # product.  Its factors are below 2^-9, so its rounding is harmless.
    out, todo = np.empty_like(c), np.ones(len(c), dtype=bool)
    while todo.any():
        o = int(i[np.flatnonzero(todo)[0]])
        mine = todo & (i == o)
        rows = np.concatenate([[o], j[mine]])
        place = np.full(len(U), -1)
        place[rows] = np.arange(len(rows))
        W = U[rows] * np.concatenate([[1.0], p[mine]])[:, None]
        W -= U[o]
        G = W @ W.T
        a, b = place[i], place[j]
        at = np.flatnonzero(todo & (a >= 0) & (b >= 0))
        a, b = a[at], b[at]
        out[at] = p[at] * (1 - np.maximum(G[a, a] + G[b, b] - 2 * G[a, b], 0) / 2)
        todo[at] = False
    return out


def _products(Z, square):
    """The correlations of the centred rows of Z (which is overwritten)."""
    Z /= np.sqrt(square)[:, None]
    C = (Z.conj() if np.iscomplexobj(Z) else Z) @ Z.T     # conjugates the first, as cov does
    C = np.triu(C, 1)                            # one triangle decides both
    i, j = np.nonzero(np.abs(C) > 1 - 2.0 ** -20)
    if i.size:
        C[i, j] = _near_one(Z, i, j, C[i, j])
    C = C + C.conj().T
    index = np.arange(len(C))
    C[index, index] = 1
    return C


def corrcoef(A, B=None, *, alpha=0.05, rows="all", nargout=1, pvalue=None):
    """Correlation coefficients:
    https://www.mathworks.com/help/matlab/ref/corrcoef.html

    nargout 1: R; 2: (R, P); 3: (R, P, RL); 4: (R, P, RL, RU).  Columns are
    variables; two inputs are flattened.  ``pvalue(r, N)`` replaces the built-in
    p-value for N >= 3.  |r| is at most 1 and the diagonal is set to 1; a
    constant variable has NaN in its whole row and column, a constant vector
    alone gives NaN.
    """
    if nargout not in (1, 2, 3, 4):
        _fail("corrcoef: between one and four outputs")
    a_level = np.asarray(alpha)
    if a_level.size != 1 or a_level.dtype.kind not in "biuf" \
            or not 0 <= float(a_level.reshape(-1)[0]) <= 1:
        _fail("corrcoef: Alpha must be a number between 0 and 1")
    alpha = float(a_level.reshape(-1)[0])
    if rows not in ("all", "complete", "pairwise"):
        _fail("corrcoef: Rows must be 'all', 'complete' or 'pairwise'")
    X = _floating(A, "A")
    single = _is_single(A) or (B is not None and _is_single(B))
    special = None
    if B is not None:
        Y = _floating(B, "B")
        if X.shape != Y.shape:
            _fail("corrcoef: A and B must be the same size")
        if X.size == 0:
            if X.shape != (0, 0):
                _fail("corrcoef: of empty inputs the page settles only 0-by-0")
            special = np.full((2, 2), np.nan)
        elif X.size == 1:
            u, v = X.reshape(-1)[0], Y.reshape(-1)[0]
            special = math.nan if u == v or np.isnan(u) or np.isnan(v) else 1.0
        else:
            X = np.stack([X.T.reshape(-1), Y.T.reshape(-1)], axis=1)
    else:
        if X.size == 0:
            _fail("corrcoef: the page does not define the result for one empty input")
        if X.size == 1:
            special = math.nan
        elif X.size == max(X.shape):
            X = X.reshape(-1, 1)
        elif X.ndim != 2:
            _fail("corrcoef: one input must be a vector or a matrix")
    if special is not None:
        if nargout == 1:
            return special
        # at most one observation: no statistic exists
        return (special,) + (np.full_like(special, np.nan)[()],) * (nargout - 1)

    if rows != "all":
        missing = np.isnan(X)
    if rows == "complete":
        X = X[~missing.any(axis=1)]
    k = X.shape[1]
    counts = np.full((k, k), X.shape[0])
    if rows == "pairwise":
        R = np.empty((k, k), dtype=X.dtype)
        for i in range(k):
            R[i, i] = _correlate(X[~missing[:, i]][:, [i]])[0, 0]
            for j in range(i + 1, k):
                keep = ~(missing[:, i] | missing[:, j])
                r = _correlate(X[keep][:, [i, j]])
                R[i, j], R[j, i] = r[0, 1], r[1, 0]
                counts[i, j] = counts[j, i] = keep.sum()
    else:
        R = _correlate(X)
    if nargout == 1:
        out = [R]
    else:
        if np.iscomplexobj(R):
            if np.any(R.imag != 0):
                _fail("corrcoef: P, RL and RU are invalid for complex R")
            R = R.real
        P, RL, RU = (np.where(np.isnan(R), np.nan, 1.0) for _ in range(3))
        index = np.arange(k)
        i, j = np.nonzero((index[:, None] < index) & ~np.isnan(R))
        r, N = R[i, j], counts[i, j]
        for size in np.unique(N).tolist():       # one size unless Rows is 'pairwise'
            w = N == size
            a, b = i[w], j[w]
            if pvalue is None or size < 3:
                p = correlation_pvalue(r[w], size)
            else:
                p = [pvalue(v, size) for v in r[w].tolist()]
            P[a, b] = P[b, a] = p
            if nargout > 2:
                lo, hi = correlation_bounds(r[w], size, alpha)
                RL[a, b] = RL[b, a] = lo
                RU[a, b] = RU[b, a] = hi
        out = [R, P, RL, RU][:nargout]
    if single:
        out = [_to_single(o) for o in out]
    return out[0] if nargout == 1 else tuple(out)


# ---------------------------------------------------------------- sprand

def _sparse(rows, cols, vals, shape):
    rows, cols = np.asarray(rows, dtype=np.int64), np.asarray(cols, dtype=np.int64)
    order = np.lexsort((rows, cols))
    return Sparse(rows[order], cols[order], np.asarray(vals, dtype=float)[order], shape)


def _typed(S, typename):
    if typename == "double":
        return S
    # rounding may reach 1, which is outside the open interval of rand
    v = S.vals.astype(np.float32)
    v[(np.abs(S.vals) < 1) & (v == 1)] = np.nextafter(np.float32(1), np.float32(0))
    return S._replace(vals=v)


def _entries(source, k):
    """k uniform values in the open interval (0,1)."""
    v = np.array(source.doubles(k), dtype=float).reshape(-1)
    while (bad := np.flatnonzero(~((v > 0) & (v < 1)))).size:
        v[bad] = np.asarray(source.doubles(bad.size), dtype=float)
    return v


def _draw_index(u, n):
    return min(int(u * n), n - 1)


def sprand_pattern(S, source, typename="double"):
    """sprand(S): the pattern of S with uniform values on (0,1).
    S is a dense array or a Sparse.
    https://www.mathworks.com/help/matlab/ref/sprand.html"""
    _check_typename(typename)
    if isinstance(S, Sparse):
        nz = np.asarray(S.vals) != 0
        r, c, shape = np.asarray(S.rows)[nz], np.asarray(S.cols)[nz], tuple(S.shape)
    else:
        S = np.asarray(S)
        if S.ndim != 2:
            _fail("sprand: S must be a matrix")
        (c, r), shape = np.nonzero(S.T), S.shape
    out = _sparse(r, c, np.zeros(len(r)), shape)
    return _typed(out._replace(vals=_entries(source, len(r))), typename)


def _check_typename(typename):
    if typename not in ("double", "single"):
        _fail('typename must be "double" or "single"')


def sprand(m, n, density, source, rc=None, typename="double"):
    """sprand(m,n,density[,rc]): https://www.mathworks.com/help/matlab/ref/sprand.html

    ``source.doubles(k)`` gives k uniform doubles on (0,1).  Without rc,
    round(density*m*n) positions are drawn with replacement and each position
    hit gets one value, so somewhat fewer entries come out, as the page warns.
    With rc, a diagonal matrix of singular values is mixed by random plane
    rotations until the count is as near density*m*n as they bring it.
    """
    _check_typename(typename)
    m, n = _count(m, "m"), _count(n, "n")
    d = np.asarray(density)
    if d.size != 1 or d.dtype.kind not in "biuf" or not 0 <= float(d.reshape(-1)[0]) <= 1:
        _fail("sprand: density must be a number in [0,1]")
    target = round(float(d.reshape(-1)[0]) * m * n)
    if rc is None:
        rows = np.minimum((np.asarray(source.doubles(target), dtype=float) * m).astype(np.int64), m - 1)
        cols = np.minimum((np.asarray(source.doubles(target), dtype=float) * n).astype(np.int64), n - 1)
        order = np.lexsort((rows, cols))
        rows, cols = rows[order], cols[order]
        first = np.ones(target, dtype=bool)      # keep each position once
        first[1:] = (rows[1:] != rows[:-1]) | (cols[1:] != cols[:-1])
        rows, cols = rows[first], cols[first]
        out = Sparse(rows, cols, _entries(source, len(rows)), (m, n))
        return _typed(out, typename)

    rc = np.asarray(rc)
    if rc.dtype.kind not in "biuf" or rc.size == 0 or rc.size != max(rc.shape, default=1):
        _fail("sprand: rc must be a real scalar or vector")
    rc = rc.astype(float).reshape(-1)
    if not np.all((rc >= 0) & (rc <= 1)):
        _fail("sprand: rc must lie in [0,1]")
    p = min(m, n)
    if p == 0:
        _fail("sprand: the page does not say what rc means for an empty matrix")
    if rc.size > p:
        _fail("sprand: rc may have at most min(m,n) values")
    if rc.size > 1:
        sigma = rc
    elif p == 1:
        sigma = np.ones(1)
    else:
        sigma = 1 - (1 - rc[0]) * np.arange(p) / (p - 1)
        sigma[-1] = rc[0]
    return _typed(_rotated_diagonal(m, n, sigma, target, source), typename)


def _rotated_diagonal(m, n, sigma, target, source):
    """Random plane rotations of rows and of columns applied to a scattered
    diagonal.  [c s; -s c] is orthogonal, so the singular values stay."""
    size = (m, n)
    at = [np.argsort(np.asarray(source.doubles(k), dtype=float), kind="stable").tolist()
          for k in size]
    # lines[0][i] is row i as {column: value}; lines[1][j] is column j
    lines = ({}, {})
    for i, j, s in zip(at[0], at[1], sigma.tolist()):
        if s:
            lines[0][i] = {j: s}
            lines[1][j] = {i: s}
    used = [list(lines[0]), list(lines[1])]
    count = len(used[0])
    for _ in range(1000 + 200 * (m + n)):
        if count >= target or count == 0 or m * n == 1:
            break
        u_axis, u_p, u_q, u_angle = (float(v) for v in source.doubles(4))
        axis = 0 if u_axis * (m + n) < m else 1
        if size[axis] == 1:
            axis = 1 - axis
        p = used[axis][_draw_index(u_p, len(used[axis]))]
        q = _draw_index(u_q, size[axis] - 1)
        q += q >= p
        a, b = lines[axis][p], lines[axis].get(q, {})
        both = sorted(a.keys() | b.keys())
        after = count + 2 * len(both) - len(a) - len(b)
        if after == count:
            continue
        if after - target > target - count:
            break
        c, s = math.cos(2 * math.pi * u_angle), math.sin(2 * math.pi * u_angle)
        if q not in lines[axis]:
            used[axis].append(q)
        x = {k: c * a.get(k, 0.0) + s * b.get(k, 0.0) for k in both}
        y = {k: c * b.get(k, 0.0) - s * a.get(k, 0.0) for k in both}
        lines[axis][p], lines[axis][q] = x, y
        for k in both:
            lines[1 - axis][k][p] = x[k]
            lines[1 - axis][k][q] = y[k]
        count = after
    entries = [(i, j, v) for i, row in lines[0].items() for j, v in row.items() if v]
    r, c, v = zip(*entries) if entries else ((), (), ())
    return _sparse(r, c, v, (m, n))


# --------------------------------------------------------------- normest

def _start_weights(m):
    """Two vectors of m fixed weights, w and v; the iteration starts from S'*w
    and S'*v.

    w(k) = exp(frac(k*sqrt(7))) and v(k) = exp(frac(k*sqrt(15))) - 17/10.  The
    exponents are distinct algebraic numbers, so by the theorem of Lindemann and
    Weierstrass their exponentials (and 1) satisfy no linear relation with
    algebraic coefficients.  A matrix of integers, or of any algebraic numbers,
    has algebraic singular vectors: none is orthogonal to w or to v, whatever
    the pattern.  w is positive, which suits a nonnegative S; v has both signs.
    The roots 7 and 15 were chosen by trial, over matrices of -1, 0 and 1.
    """
    k = np.arange(1.0, m + 1)
    return np.exp(k * math.sqrt(7) % 1.0), np.exp(k * math.sqrt(15) % 1.0) - 1.7


def _fresh_weights(m, j):
    """The j-th further start, of the same kind, from another root."""
    d = (11, 14, 2, 5, 19, 22, 3, 13)[j % 8]
    return np.exp(np.arange(1.0, m + 1) * math.sqrt(d) % 1.0) - 1.7


#: Up to this smaller size normest iterates all unit vectors at once.
_ALL_STARTS = 32


def _power_of_all(B, tol):
    """(x, steps): a unit vector x with x'*B*x >= (1 - t)^2 * norm(B), t = max(tol, 1e-13),
    up to rounding, for a positive semidefinite p-by-p matrix B.

    The columns of B^q are the power iterates of all unit vectors; x is the
    longest one, normalised.  Take norm(B) = 1 and let l(j) be the eigenvalues,
    v(j) the eigenvectors.  Column i has squared length
    sum l(j)^(2q) |v(j)(i)|^2; these add up to at least 1 over i, so the longest
    has at least 1/p.  For it 1 - x'*B*x is at most
    p * sum (1 - l(j)) l(j)^(2q) |v(j)(i)|^2 <= p * max (1-l) l^(2q) <= p/(2 e q).
    This holds whatever the matrix.  Squaring doubles q in each step; it ends
    when that bound is reached, or when squaring changes nothing any more
    (every l^q is then 0 or 1).
    """
    q, steps = 1.0, 0
    P = B / np.linalg.norm(B)
    t = min(max(tol, 1e-13), 1.0)
    need = len(B) / (2 * math.e * t * (2 - t))   # makes p/(2 e q) <= 1 - (1-t)^2
    while q < need:
        Q = P @ P
        Q = Q / np.linalg.norm(Q)
        q, steps = 2 * q, steps + 1
        still = float(np.abs(Q - P).max()) < 1e-15
        P = Q
        if still:
            break
    lengths = [float(np.linalg.norm(P[:, i])) for i in range(len(P))]
    i = lengths.index(max(lengths))
    return P[:, i] / lengths[i], steps


def _orthonormal_pair(x, y):
    """The two vectors made orthonormal, x kept in direction; y becomes 0 if
    nothing of it is left, which does no harm."""
    x = x / np.linalg.norm(x)
    for _ in range(2):                           # the second round removes rounding
        size = np.linalg.norm(y)
        if size == 0:
            return x, y
        y = y / size
        y = y - x * np.vdot(x, y)
    size = np.linalg.norm(y)
    return x, (y / size if size > 0.5 else y * 0)


def _longest_first(p, q):
    """[p q] times the unitary 2-by-2 matrix that makes the first column as
    long as possible: the eigenvectors of [p q]'*[p q] = [a b; b' d]."""
    a, d, b = float(np.vdot(p, p).real), float(np.vdot(q, q).real), np.vdot(p, q).item()
    half = (a - d) / 2
    root = math.hypot(half, abs(b))
    if root == 0:
        return p, q
    # From (l - d) h = b' g or (l - a) g = b h, whichever has no cancellation.
    g, h = (half + root, b.conjugate()) if half >= 0 else (b, root - half)
    size = math.hypot(abs(g), abs(h))
    g, h = g / size, h / size
    return p * g + q * h, q * g.conjugate() - p * h.conjugate()


def _power_of_two(times, adjoint, m, row2, tol):
    """(estimate, count) by iterating two orthonormal vectors.

    One still step proves nothing: the part along the top singular vector may
    just be too small to show.  So at a standstill a fresh start is added to
    the second vector, and the iteration goes on for max(3, count/4) steps.  A
    step that rises by more than tol in that time starts all this over."""
    w, v = _start_weights(m)
    x, z = adjoint(w), adjoint(v)
    if not x.any():                              # only rounding could do this
        x = adjoint((np.arange(m) == row2.argmax()).astype(float))
    previous, count, fresh, left = -1.0, 0, 0, None
    while True:
        x, z = _orthonormal_pair(x, z)
        # y is S times the best combination of x and z, y2 the rest
        y, y2 = _longest_first(times(x), times(z))
        count += 1
        estimate = float(np.linalg.norm(y))
        # In exact arithmetic the estimates never fall, so a fall is rounding.
        still = previous >= 0 and estimate - previous <= tol * estimate
        previous = max(previous, estimate)
        join = still and left is None
        if not still:
            left = None
        elif left is None:
            left = max(3, count // 4)
        else:
            left -= 1
            if left == 0:
                break
        x, z = adjoint(y), adjoint(y2)
        if not x.any():
            break
        if join:
            z = _join(z, adjoint(_fresh_weights(m, fresh)))
            fresh += 1
    return previous, count


def _join(z, new):
    """The sum of the two directions, each at length 1."""
    a, b = np.linalg.norm(z), np.linalg.norm(new)
    return (z / a if a else z) + (new / b if b else new)


def normest(S, tol=1e-6):
    """(estimate, count) of the 2-norm by power iteration with S and S':
    https://www.mathworks.com/help/matlab/ref/normest.html

    Each estimate is norm(S*x) for a unit x, hence at most norm(S) up to
    rounding.  The estimates never fall: with y = S*x/norm(S*x) and
    z = S'*y/norm(S'*y), norm(S*z) >= y'*S*z = norm(S'*y) >= y'*S*x = norm(S*x).
    Two orthonormal vectors are iterated together, x being the best combination
    of them: a single start that is nearly orthogonal to the dominant singular
    vector would let two estimates agree at a smaller singular value.
    S is a dense matrix or a Sparse.  count is the number of products with S.
    An infinite entry gives Inf, a NaN gives NaN.

    If the smaller size is at most 32, the iteration runs from all unit vectors
    at once, and the estimate is within tol (relative) of the norm, proven in
    _power_of_all.  For larger matrices, when the estimate stands still a new
    independent start joins, and the iteration ends only after several more
    still steps.  That is no proof: the estimate can then still be too low.
    """
    t = np.asarray(tol)
    if t.size != 1 or t.dtype.kind not in "biuf" or not float(t.reshape(-1)[0]) >= 0:
        _fail("normest: tol must be a nonnegative real number")
    tol = float(t.reshape(-1)[0])
    if isinstance(S, Sparse):
        single = _is_single(S.vals)
        vals, (m, n) = _floating(S.vals, "S").reshape(-1), S.shape
        r, c = np.asarray(S.rows), np.asarray(S.cols)
    else:
        single = _is_single(S)
        M = _floating(S, "S")
        if M.ndim < 2:
            M = M.reshape(1, -1)
        if M.ndim != 2:
            _fail("normest: S must be a matrix")
        vals, (m, n) = M.reshape(-1), M.shape

    def give(e, k):
        return (np.float32(e) if single else float(e)), k

    if vals.size == 0:
        return give(0.0, 0)
    parts = (vals.real, vals.imag) if np.iscomplexobj(vals) else (vals,)
    tops = [float(np.abs(part).max()) for part in parts]     # NaN if an entry is
    top = math.nan if any(map(math.isnan, tops)) else max(tops)
    if top == 0 or not math.isfinite(top):
        return give(top, 0)
    e = math.frexp(top)[1]
    vals = _ldexp(vals, -e)
    if isinstance(S, Sparse):
        def total(index, v, k):
            if np.iscomplexobj(v):
                return (np.bincount(index, v.real, k) + 1j * np.bincount(index, v.imag, k))
            return np.bincount(index, v, k)

        def times(x):
            return total(r, vals * x[c], m)

        def adjoint(y):
            return total(c, vals.conj() * y[r], n)
        square = np.abs(vals) ** 2
        row2, col2 = np.bincount(r, square, m), np.bincount(c, square, n)
    else:
        M = vals.reshape(m, n)
        MH = M.conj().T if np.iscomplexobj(M) else M.T

        def times(x):
            return M @ x

        def adjoint(y):
            return MH @ y
        square = M * M if not np.iscomplexobj(M) else np.abs(M) ** 2
        row2, col2 = square.sum(axis=1), square.sum(axis=0)

    small = min(m, n)
    if small <= _ALL_STARTS:
        first, second = (times, adjoint) if n <= m else (adjoint, times)
        if isinstance(S, Sparse):
            B = np.stack([second(first((np.arange(small) == i).astype(float)))
                          for i in range(small)], axis=1)
        else:
            B = MH @ M if n <= m else M @ MH
        x, count = _power_of_all(B, tol)
        best = float(np.linalg.norm(first(x)))
        count += 1
    else:
        best, count = _power_of_two(times, adjoint, m, row2, tol)
    best = max(best, math.sqrt(row2.max()), math.sqrt(col2.max()))
    return give(_ldexp(best, e), count)


# --------------------------------------------------------------- invhilb

def _round_integer(v, bits, top):
    """The integer v rounded to `bits` significant bits, ties to even, as a
    float; infinite from 2**top on, as in IEEE 754."""
    a, shift = abs(v), abs(v).bit_length() - bits
    if shift > 0:
        q, rest = a >> shift, a & ((1 << shift) - 1)
        half = 1 << (shift - 1)
        a = (q + (rest > half or (rest == half and q & 1))) << shift
    f = math.inf if a.bit_length() > top else float(a)
    return -f if v < 0 else f


def invhilb(n, typename="double"):
    """Inverse Hilbert matrix: https://www.mathworks.com/help/matlab/ref/invhilb.html

    Entry (i,j) is (-1)^(i+j) (i+j-1) C(n+i-1,n-j) C(n+j-1,n-i) C(i+j-2,i-1)^2
    (https://mathworld.wolfram.com/HilbertMatrix.html, eq. 5), computed in
    integers and rounded once.
    """
    n = _count(n, "n")
    _check_typename(typename)
    bits, top = (53, 1024) if typename == "double" else (24, 128)
    H = np.zeros((n, n), dtype=np.float64 if typename == "double" else np.float32)
    for i in range(1, n + 1):
        for j in range(i, n + 1):
            v = ((i + j - 1) * math.comb(n + i - 1, n - j) * math.comb(n + j - 1, n - i)
                 * math.comb(i + j - 2, i - 1) ** 2)
            H[i - 1, j - 1] = H[j - 1, i - 1] = _round_integer(-v if (i + j) % 2 else v, bits, top)
    return H


# ----------------------------------------------------------------- magic

def _siamese(n):
    """Odd n: 1 in the middle of the top row, then up and to the right; below
    the last number when the cell is taken
    (https://mathworld.wolfram.com/MagicSquare.html).  A run of n numbers ends in a taken cell, so
    run q starts 2q rows below and q columns left of the first cell."""
    count = np.arange(n * n)
    run, step = count // n, count % n
    M = np.empty((n, n))
    M[(2 * run - step) % n, (n // 2 - run + step) % n] = np.arange(1, n * n + 1)
    return M


def _diagonal_exchange(n):
    """n = 4k: number the cells by rows and replace a by n^2+1-a on both
    diagonals of every 4-by-4 block (MathWorld, "Magic Square")."""
    M = np.arange(1, n * n + 1, dtype=float).reshape(n, n)
    i, j = np.indices((n, n)) % 4
    marked = (i == j) | (i + j == 3)
    M[marked] = n * n + 1 - M[marked]
    return M


def _strachey(n):
    """n = 4k+2: Strachey's method
    (https://en.wikipedia.org/wiki/Strachey_method_for_magic_squares): quarters A C / D B, then exchanges between upper and lower."""
    h, k = n // 2, (n - 2) // 4
    A = _siamese(h)
    upper = np.hstack([A, A + 2 * h * h])
    lower = np.hstack([A + 3 * h * h, A + h * h])
    change = np.zeros((h, n), dtype=bool)
    change[:, :k] = True
    change[k, 0], change[k, k] = False, k > 0    # the middle row's exception
    if k > 1:
        change[:, n - k + 1:] = True
    return np.vstack([np.where(change, lower, upper), np.where(change, upper, lower)])


def magic(n):
    """Magic square: https://www.mathworks.com/help/matlab/ref/magic.html

    n is reduced to floor(real(double(n(1)))) as the page says.
    """
    a = np.asarray(n)
    if a.dtype.kind in "US" and a.size and len(a.reshape(-1)[0]):
        first = a.reshape(-1)[0]
        v = float(first[0] if isinstance(first, bytes) else ord(first[0]))
    elif a.size and a.dtype.kind in "biufc":
        v = float(a.reshape(-1)[0].real)
    else:
        _fail("magic: n must be numeric and not empty")
    if not math.isfinite(v):
        _fail("magic: n must be finite")
    n = math.floor(v)
    if n < 0:
        _fail("magic: the page does not say what a negative order gives")
    if n == 0:
        return np.zeros((0, 0))
    if n % 2:
        return _siamese(n)
    return _strachey(n) if n % 4 else _diagonal_exchange(n)


# ------------------------------------------------------------ spline_few

def spline_few(x, y):
    """The piecewise polynomial of spline(x,y) for 2 or 3 points:
    https://www.mathworks.com/help/matlab/ref/spline.html

    Returns the page's pp fields as a dict: form, breaks, coefs (highest power
    first, in powers of the distance from the left break), pieces, order, dim.
    Without slopes: the line, or the parabola as one piece.  With n+2 values
    the first and last are the slopes at min(x) and max(x), and the cubic
    spline with those slopes comes out: one cubic for 2 points, two cubics with
    a continuous second derivative for 3.  With slopes s, steps h and divided
    differences d, the two second derivatives at the middle point are
    2(2 s2 + s1 - 3 d1)/h1 and 2(3 d2 - 2 s2 - s3)/h2; equating them gives s2.
    """
    single = _is_single(x, y)
    x = np.asarray(x)
    if x.dtype.kind not in "biuf" or x.size != max(x.shape, default=0) or x.size not in (2, 3):
        _fail("spline_few: x must be a real vector of 2 or 3 points")
    x = x.astype(float).reshape(-1)
    n = x.size
    Y = _floating(y, "y")
    if Y.size == 0 or Y.ndim == 0:
        _fail("spline_few: y must be a vector or an array")
    if Y.size == max(Y.shape):
        dim, Y = 1, Y.reshape(1, -1)
    else:
        dim = Y.shape[0] if Y.ndim == 2 else list(Y.shape[:-1])
        Y = Y.transpose(*range(Y.ndim - 2, -1, -1), Y.ndim - 1).reshape(-1, Y.shape[-1])
    if Y.shape[1] not in (n, n + 2):
        _fail(f"spline_few: y needs {n} values, or {n + 2} with end slopes")
    if not np.all(np.isfinite(x)) or not np.all(np.isfinite(Y)):
        _fail("spline_few: x and y must be finite")
    slopes = None
    if Y.shape[1] == n + 2:
        slopes, Y = (Y[:, 0], Y[:, -1]), Y[:, 1:-1]
    order = np.argsort(x, kind="stable")
    x, Y = x[order], Y[:, order]
    h = np.diff(x)
    if not np.all(h > 0):
        _fail("spline_few: the elements of x must be distinct")
    d = np.diff(Y, axis=1) / h                   # first divided differences

    if slopes is None:
        if n == 2:
            pieces = [[d[:, 0], Y[:, 0]]]
        else:                                    # Newton's form, moved to x(1)
            second = (d[:, 1] - d[:, 0]) / (x[2] - x[0])
            pieces = [[second, d[:, 0] - second * h[0], Y[:, 0]]]
        breaks = x[[0, -1]]
    else:
        s = [slopes[0], slopes[1]]
        if n == 3:                               # equal second derivatives at x(2)
            u, v = h[1] / (x[2] - x[0]), h[0] / (x[2] - x[0])
            s.insert(1, (3 * (u * d[:, 0] + v * d[:, 1]) - u * s[0] - v * s[1]) / 2)
        pieces = []
        for i in range(n - 1):                   # cubic Hermite form
            left, right = (d[:, i] - s[i]) / h[i], (s[i + 1] - d[:, i]) / h[i]
            pieces.append([(right - left) / h[i], 2 * left - right, s[i], Y[:, i]])
        breaks = x
    # Our row order: the dim rows of piece 1, then those of piece 2
    coefs = np.vstack([np.stack(piece, axis=1) for piece in pieces])
    if single:
        breaks, coefs = _to_single(breaks), _to_single(coefs)
    return {"form": "pp", "breaks": breaks.reshape(1, -1), "coefs": coefs,
            "pieces": len(pieces), "order": coefs.shape[1], "dim": dim}


def few_slopes(x, y):
    """The derivatives at the points x of spline_few's polynomial, for y a list
    of numbers or of arrays (one per point): a list of the same kind.  Our own
    rule where values are infinite or NaN: the slopes of those columns are NaN,
    and of the line through two points its rise over its run."""
    y = np.asarray(y)
    x = np.asarray(x, dtype=float)
    rows = y.reshape(len(x), -1).T
    known = np.isfinite(rows).all(axis=1)
    pp = spline_few(x, np.where(known[:, None], rows, 0))
    c, t = pp["coefs"], x - x[0]
    with np.errstate(all="ignore"):
        rest = (rows[:, 1] - rows[:, 0]) / (x[1] - x[0]) if len(x) == 2 else np.nan
    d = [np.where(known, c[:, -2] + (2 * c[:, 0] * v if pp["order"] == 3 else 0), rest) for v in t]
    return [v.reshape(y.shape[1:]) if y.ndim > 1 else v[0] for v in d]
