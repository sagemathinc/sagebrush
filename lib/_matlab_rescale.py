"""zscore and rescale (lib/_matlab_data.py calls them).

Written from public sources, MathWorks' pages stats/zscore, matlab/ref/rescale, double.std, double.mean, double.min and
compatible-array-sizes-for-basic-operations (www.mathworks.com/help/).  The order of the steps is Sagebrush's own, derived
where it is used.  The error of rescale is at most 6*u times the distance to the nearer end of [l, u] plus 2*u*|result|,
u = 2**-53, and two smallest subnormals.  "Own rule" marks what the pages leave open.
"""

import math
from fractions import Fraction

import numpy as np

import _matlab_pow2 as _pow2


def _floating(value, name, allow_complex=True):
    a = np.asarray(value)
    kinds = (np.float32, np.float64)
    if allow_complex:
        kinds += (np.complex64, np.complex128)
    if a.dtype.type not in kinds:
        wanted = "real or complex" if allow_complex else "real"
        raise ValueError(f"{name} must be a {wanted} single or double array")
    return a


def _is_single(a):
    return a.dtype.type in (np.float32, np.complex64)


# ----------------------------------------------------------------------- zscore

def _operating_axes(shape, axis):
    if axis is None:
        return (next((i for i, s in enumerate(shape) if s != 1), 0),)
    if isinstance(axis, str):
        if axis != "all":
            raise ValueError("axis must be an integer, a tuple, 'all' or None")
        return tuple(range(len(shape)))
    axes = axis if isinstance(axis, (tuple, list)) else (axis,)
    if not axes or any(isinstance(i, bool)
                       or not isinstance(i, (int, np.integer))
                       or not 0 <= i < len(shape) for i in axes):
        raise ValueError("axis must name dimensions of x, counted from 0")
    if len(set(axes)) != len(axes):
        raise ValueError("axis must not repeat a dimension")
    return tuple(int(i) for i in axes)


def _rescaled(p, k):
    """p * 2**k by rows, exact unless the result is subnormal."""
    if np.abs(k).max(initial=0) <= 1000:
        return p * _pow2.ldexp(1.0, k)
    half = k // 2
    return p * _pow2.ldexp(1.0, half) * _pow2.ldexp(1.0, k - half)


def _add_pairs(v):
    """Rows of v -> (t, errors) with t + sum(errors) exactly the row's sum.

    Halves are added until one column is left.  The rounding error of c = a+b
    is itself a double: with w = c-a (the part of b that arrived), it is
    (a-(c-w)) + (b-w).
    """
    errors = []
    while v.shape[1] > 1:
        h = v.shape[1] // 2
        a, b, odd = v[:, :h], v[:, h:2 * h], v[:, 2 * h:]
        # Why this is exact: "Derivations" at the end, 1.
        c = a + b
        w = c - a
        e = c - w
        np.subtract(a, e, out=e)
        np.subtract(b, w, out=w)
        e += w
        errors.append(e)
        v = np.concatenate([c, odd], axis=1) if odd.shape[1] else c
    return v, errors


def _integer_mean(p, k):
    """Mean of one row by integers: (m1, m2, mean) as in _row_means."""
    total = 0
    for v in p.tolist():
        num, den = v.as_integer_ratio()
        total += num * ((1 << 1074) // den)
    mean = Fraction(total, len(p) << 1074)
    moved = mean * Fraction(2)**int(k)
    m1 = float(moved)
    return m1, float(moved - Fraction(m1)), float(mean)


def _row_means(p, s, k):
    """Means of the rows of s = p*2**k as m1+m2, and those of p rounded.

    m1 is the mean as a double and m2 the small rest.  _add_pairs is repeated
    on its own output until the errors, summed plainly, cannot disturb the
    last digit of the total; rows that resist go to integers.
    """
    count, n = s.shape
    if count <= 8 and n <= 500 and k.min(initial=999) >= 174:
        # Few numbers: math.fsum, which rounds the exact sum once, is quicker.
        m1, m2 = np.empty((2, count, 1))
        for r, row in enumerate(s.tolist()):
            m = math.fsum(row) / n
            m1[r] = m
            m2[r] = math.fsum(row + [-m] * n) / n
        return m1, m2, _pow2.ldexp(m1 + m2, -k)
    t, rest = np.zeros((2, count, 1))
    slow = np.zeros(count, bool)
    # Elements that came (or may come) near the subnormal range.  Doubles are
    # multiples of 2**-1074, so this needs a small k.
    low = np.flatnonzero(k[:, 0] < 174)
    if low.size:
        slow[low] = ((np.abs(s[low]) < 2.0**-900) & (p[low] != 0)).any(axis=1)
    todo = np.flatnonzero(~slow)
    v = s if todo.size == count else s[todo]
    for _ in range(6):
        if not todo.size:
            break
        head, errors = _add_pairs(v)
        tail, size = np.zeros((2, todo.size, 1))
        for e in errors:
            tail += e.sum(axis=1, keepdims=True)
            size += np.abs(e).sum(axis=1, keepdims=True)
        t[todo], rest[todo] = head, tail
        open_ = (size * (4 * (n.bit_length() + 2)) * 2.0**-53
                 > np.abs(head + tail) * 2.0**-53)[:, 0]
        if not open_.any():
            todo = todo[:0]
            break
        v = np.concatenate([head[open_]] + [e[open_] for e in errors], axis=1)
        todo = todo[open_]
    slow[todo] = True

    hi = t + rest
    lo = rest - (hi - t)
    m1 = hi / n
    # hi - n*m1 without rounding: m1 in two halves of at most 26 bits, by the
    # factor 2**27 + 1 ("Derivations" at the end, 2).
    c = 134217729.0 * m1
    upper = c - (c - m1)
    m2 = ((hi - upper * n) - (m1 - upper) * n + lo) / n
    mean = _pow2.ldexp(m1 + m2, -k)
    for r in np.flatnonzero(slow):
        m1[r], m2[r], mean[r] = _integer_mean(p[r], k[r, 0])
    return m1, m2, mean


def zscore(x, w=0, axis=None):
    """Return (Z, mean, std) with Z = (x - mean) / std along `axis`.

    Page: www.mathworks.com/help/stats/zscore.html.  w = 0 divides by n-1,
    w = 1 by n (the page allows no weight vector); constant samples give Z = 0
    and std = 0; a sample with a NaN gives NaN.  `axis` counts from 0; None is
    the first dimension whose size is not 1, 'all' or a tuple takes several.
    Own rules: a sample with an infinite element has NaN scores and std, and
    the mean its sum gives (Inf, -Inf or NaN); an empty sample has mean and
    std NaN.

    The real and the imaginary part are each scaled by a power of two of their
    own, so squares neither overflow nor vanish and neither part disturbs the
    other.  The mean m1+m2 comes from sums that keep their rounding errors;
    (x-m1)-m2 then has a small error relative to the deviation itself.
    """
    x = _floating(x, "x")
    if x.ndim < 1:
        x = x.reshape(1, 1)
    w = np.asarray(w)
    if w.size != 1 or w.dtype.kind not in "biuf" or w.item() not in (0, 1):
        raise ValueError("zscore: the flag must be 0 or 1")
    axes = _operating_axes(x.shape, axis)
    n = int(np.prod([x.shape[i] for i in axes]))

    # One sample per contiguous row (numpy then sums pairwise).
    others = [i for i in range(x.ndim) if i not in axes]
    order = others + list(axes)
    moved = x.transpose(order)
    count = int(np.prod([x.shape[i] for i in others]))
    samples = moved.reshape(count, n)
    if n == 0:  # own rule: nothing to score, mean and std undefined
        samples = np.full((count, 1), np.nan, x.dtype)
    size = samples.shape[1]
    is_complex = np.iscomplexobj(x)
    parts = [samples.real, samples.imag] if is_complex else [samples]
    parts = [p.astype(np.float64, copy=False) for p in parts]
    with np.errstate(over="ignore", under="ignore", invalid="ignore"):
        ends = [(p.min(axis=1, keepdims=True), p.max(axis=1, keepdims=True))
                for p in parts]
        lost = np.zeros((count, 1), bool)
        bad = lost.copy()
        for lo, hi in ends:
            lost |= np.isnan(lo)
            bad |= ~(np.isfinite(lo) & np.isfinite(hi))
        any_bad = bad.any()

        devs, means, sigmas, shifts = [], [], [], []
        for p, (lo, hi) in zip(parts, ends):
            same = lo == hi
            if any_bad:  # this part's own NaN and Inf; the other keeps its mean
                own = ~(np.isfinite(lo) & np.isfinite(hi))
                p = np.where(own, 0.0, p)
                same = same | own
                lo, hi = np.where(own, 0.0, lo), np.where(own, 0.0, hi)
            top = np.where(same & (lo == 0), 1.0, np.maximum(np.abs(lo), np.abs(hi)))
            k = 480 - _pow2.exponent(top)  # largest element near 2**480
            s = _rescaled(p, k)
            m1, m2, mean = _row_means(p, s, k)
            d = s
            d -= m1
            d -= m2
            if same.any():
                d[same[:, 0]] = 0.0
            # A constant part has exactly its own value as mean.
            means.append(np.where(same, p[:, :1], np.clip(mean, lo, hi)))
            total = (d * d).sum(axis=1, keepdims=True)
            sigmas.append(np.sqrt(total / (size if w.item() == 1 or size == 1
                                           else size - 1)))
            devs.append(d)
            shifts.append(np.where(same, 9999, k))

        # The part with the smallest shift sets the common scale.
        if is_complex:
            common = np.minimum(*shifts)
            std = np.hypot(*(_pow2.ldexp(v, common - k)
                             for v, k in zip(sigmas, shifts)))
        else:
            common, std = shifts[0], sigmas[0]
        constant = common == 9999
        divisor = np.where(constant, 1.0, std)
        scores = []
        for d, k in zip(devs, shifts):
            d /= divisor
            if (k != common).any():
                d = _pow2.ldexp(d, common - k)
            if any_bad:
                d[bad[:, 0]] = np.nan
            scores.append(d)
        std = np.where(bad, np.nan, _pow2.ldexp(std, -common))
        if any_bad:
            # Own rule: what the infinite elements of the part add up to.
            means = [np.where(lost, np.nan, np.where(
                np.isinf(lo) | np.isinf(hi), lo + hi, v))
                for v, (lo, hi) in zip(means, ends)]

        def finish(values, shape):
            out = np.empty(values[0].shape, x.dtype)
            if is_complex:
                out.real, out.imag = values
            else:
                out[...] = values[0]
            return out.reshape(shape).transpose(np.argsort(order))

        reduced = [x.shape[i] for i in others] + [1] * len(axes)
        z = finish(scores, moved.shape) if n else x.copy()
        mu = finish(means, reduced)
        real = np.float32 if _is_single(x) else np.float64
        sigma = std.astype(real).reshape(reduced).transpose(np.argsort(order))
    return z, mu, sigma


# ---------------------------------------------------------------------- rescale

def _bound(value, name, shape):
    b = np.asarray(value)
    if b.dtype.kind in "iu":
        b = b.astype(np.float64)
    b = _floating(b, name, allow_complex=False).astype(np.float64)
    try:
        return np.broadcast_to(b, shape)
    except ValueError:
        raise ValueError(f"rescale: the size of {name} does not fit A") from None


def _width(low, high):
    """(scale, scale*(high-low)), with scale 1/2 where high-low overflows."""
    scale = np.where(np.isinf(high - low), 0.5, 1.0)
    return scale, scale * high - scale * low


def _portion(part, whole, width):
    """part/whole*width for 0 <= part <= whole, all three times a power of two.

    `width` is the pair of _width.  Where part/whole or the product falls below
    the normal range, or overflows, the quotient of the mantissas is taken and
    the exponents are put back at the end, because part/whole alone can be
    subnormal and lose digits when `whole` is near the overflow limit.
    Elsewhere the plain steps round to the same numbers.
    """
    scale, wide = width
    ratio = part / whole
    r = ratio * wide * np.where(scale < 1, 2.0, 1.0)
    low = 2.0 ** -1022
    odd = (part != 0) & (wide != 0) & ~((ratio >= low) & (r >= low) & (r < np.inf))
    for i in np.flatnonzero(odd):
        p, q, w = (float(np.broadcast_to(t, r.shape).reshape(-1)[i]) for t in (part, whole, wide))
        (pm, pe), (qm, qe), (wm, we) = math.frexp(p), math.frexp(q), math.frexp(w)
        halved = float(np.broadcast_to(scale, r.shape).reshape(-1)[i]) < 1
        r.reshape(-1)[i] = _pow2.ldexp(pm / qm * wm, pe - qe + we + halved)
    return r


def _product(a, b):
    """a*b as (rounded product, its error), for |a|, |b| in [1/2, 1)."""
    # Halves by 2**27 + 1, and the error term: "Derivations" at the end, 2, 3.
    p = a * b
    c = 134217729.0 * a
    a1 = c - (c - a)
    c = 134217729.0 * b
    b1 = c - (c - b)
    a2, b2 = a - a1, b - b1
    return p, a2 * b2 - (((p - a1 * b1) - a2 * b1) - a1 * b2)


def _split(v):
    """v as (m, e) with v = m * 2**e, 0.5 <= |m| < 1 or m = 0"""
    e = _pow2.exponent(v)
    return _pow2.ldexp(v, -e), e


def _near_zero(r, x, a, b, low, high):
    """Replace results that cancelled although the map sends 0 to 0.

    l + (x-a)/(b-a)*(u-l) = (x*(u-l) + (l*b - u*a))/(b-a).  When u*a == l*b
    exactly, this is x*u/b, which has no cancellation.  Used only for |x| below
    2**-20 of both |a| and b, hence results as small against |l| and u.
    """
    at = ((low < 0) & (high > 0) & (a < 0) & (b > 0)
          & (np.abs(x) < 2.0**-20 * np.minimum(-a, b)))
    if not at.any():
        return
    (xm, xe), (am, ae), (bm, be), (lm, le), (um, ue) = (
        _split(v[at]) for v in (x, a, b, low, high))
    p, pe = _product(um, am)
    q, qe = _product(lm, bm)
    # Equal products differ by at most one in the split of the exponent.
    shift = np.clip(ue + ae - le - be, -4, 4)
    exact = (_pow2.ldexp(p, shift) == q) & (_pow2.ldexp(pe, shift) == qe)
    value = _pow2.ldexp(xm * um / bm, xe + ue - be) + 0.0
    r[at] = np.where(exact, value, r[at])


def rescale(A, l=0.0, u=1.0, inputmin=None, inputmax=None):
    """Map [inputmin, inputmax] linearly onto [l, u], clipping A first.

    Page: www.mathworks.com/help/matlab/ref/rescale.html.  The four bounds
    broadcast to the size of A; inputmin and inputmax default to the smallest
    and largest element of A, NaN left out (.../ref/double.min.html).  Constant
    input gives l, or NaN where l or u is infinite.
    Infinite elements are clipped like any other to a finite InputMin or
    InputMax.  Own rules: NaN elements stay NaN; an infinite inputmin or
    inputmax (given, or taken from A) and a NaN bound give NaN where they
    apply; l == u gives l; a single result beyond single range is Inf.

    The value is l + t*(u-l), t = (A-inputmin)/(inputmax-inputmin).  In the
    lower half it is computed so; in the upper half as u - s*(u-l) with
    s = (inputmax-A)/(inputmax-inputmin).  Each end is then hit exactly (t = 0
    or s = 0), and the rounded correction is at most half the interval.
    """
    A = _floating(A, "A", allow_complex=False)
    l = _bound(l, "l", A.shape)
    u = _bound(u, "u", A.shape)
    if (l > u).any():
        raise ValueError("rescale: l must not exceed u")
    given = [None if b is None else _bound(b, name, A.shape)
             for b, name in ((inputmin, "InputMin"), (inputmax, "InputMax"))]
    if A.size == 0:
        return A.copy()

    x = A.astype(np.float64)
    known = x[~np.isnan(x)]
    least, most = (known.min(), known.max()) if known.size else (np.nan, np.nan)
    a = np.broadcast_to(least, x.shape) if given[0] is None else given[0]
    b = np.broadcast_to(most, x.shape) if given[1] is None else given[1]
    if (a > b).any():
        raise ValueError("rescale: InputMin must not exceed InputMax")

    # NaN results: a NaN operand, or no finite input interval.
    missing = (np.isnan(x) | np.isnan(l) | np.isnan(u)
               | ~np.isfinite(a) | ~np.isfinite(b))
    a = np.where(missing, 0.0, a)
    b = np.where(missing, 0.0, b)

    constant = a == b
    unbounded = np.isinf(l) | np.isinf(u)
    if (unbounded & ~constant & ~missing).any():
        raise ValueError("rescale: an infinite l or u is documented only for "
                         "constant input")

    # Neutral values where the formula does not apply.
    low = np.where(unbounded | missing, 0.0, l)
    high = np.where(unbounded | missing, 1.0, u)
    x = np.minimum(np.maximum(np.where(missing, a, x), a), b)
    with np.errstate(over="ignore", under="ignore"):
        k, span = _width(a, b)
        span = np.where(constant, 1.0, span)
        above = k * x - k * a
        below = k * b - k * x
        width = _width(low, high)
        nearer = _portion(np.where(constant, 0.0, np.minimum(above, below)),
                          span, width)
        r = np.where(above <= below, low + nearer, high - nearer)
        r = np.minimum(np.maximum(r, low), high)  # rounding may pass the far end
        _near_zero(r, x, a, b, low, high)
        r = np.where(constant, np.where(unbounded, np.nan, low), r)
        r = np.where(missing, np.nan, r)
        return r.astype(A.dtype)


# ------------------------------------------------------------------ Derivations
#
# Doubles have 53 bits; "unit" is the last place of a number, and fl rounds to nearest. No overflow occurs at the
# scales used. Fact S: if x and y have the same sign and differ by at most a factor 2, x-y is exact, since it is a
# multiple of the smaller unit and no larger than the smaller number.
#
# 1. _add_pairs. Let c = fl(a+b).
#    - The error a+b-c is a double: it is a multiple of the smaller operand's unit, and no larger than the smaller
#      operand, because the larger operand is itself a candidate for c.
#    - Subtracting the larger operand from c is exact: either a+b was exact by S, or c is within a factor 2 of that
#      operand, and S applies.
#    - If |a| >= |b|, then w = c-a is exact, c-w = a, and the result is 0 + (b-w) = a+b-c.
#    - If |a| < |b| and c is exact, then w = b and the result is 0. Otherwise |c| >= |a|, and w = c-a+h with h the
#      rounding error of that subtraction. By the two facts above c-w = a-h is exact, and so is a-(c-w) = h. w
#      differs from b by a few roundings only, so b-w = (a+b-c)-h is exact by S. The sum of the two is a+b-c, a
#      double, so it is exact too.
# 2. Two halves by 134217729 = 2^27+1 (_row_means, _product). Scale m to an integer in [2^52, 2^53).
#    - c = fl((2^27+1)m) and t = fl(c-m), about 2^27*m, lie between 2^79 and about 2^80, so both are multiples of
#      2^27. Their difference is a multiple of 2^27 of size at most 2^53: exact, with at most 26 bits.
#    - It equals m minus the rounding error of t, which is an integer of size at most 2^26. So the other half, m -
#      upper, also fits in 26 bits.
#    - In _row_means both halves times n are therefore exact for n <= 2^27. hi - upper*n is exact by S. The last
#      difference is hi - n*m1, a multiple of m1's unit and at most n/2 units, hence exact. For longer samples (over
#      1 GB of doubles) m2 is only rounded.
# 3. Error term of _product. With a = a1+a2 and b = b1+b2 as in 2, the four partial products have at most 52 bits
#    and are exact. For a, b in [1/2, 1):
#    - p-a1*b1 is a multiple of 2^-54 below 2^-25;
#    - after a2*b1 is taken off, a multiple of 2^-79 below 2^-26 is left, and after a1*b2 a smaller one: all of
#      these fit in 53 bits;
#    - a2*b2 minus the rest is a*b-p, a multiple of 2^-106 of size at most 2^-54, hence exact.
