"""zscore and rescale (lib/_matlab_data.py calls them).

Written from public sources, MathWorks' pages stats/zscore, matlab/ref/rescale, double.std, double.mean, double.min and
compatible-array-sizes-for-basic-operations (www.mathworks.com/help/).  The order of the steps is Sagebrush's own, derived
where it is used.  The error of rescale is at most 6*u times the distance to the nearer end of [l, u] plus 2*u*|result|,
u = 2**-53, and two smallest subnormals.  "Own rule" marks what the pages leave open.
"""

import math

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


def zscore(x, w=0, axis=None):
    """Return (Z, mean, std) with Z = (x - mean) / std along `axis`.

    Page: www.mathworks.com/help/stats/zscore.html.  w = 0 divides by n-1,
    w = 1 by n (the page allows no weight vector); constant samples give Z = 0
    and std = 0; a sample with a NaN gives NaN.  `axis` counts from 0; None is
    the first dimension whose size is not 1, 'all' or a tuple takes several.
    Own rules: a sample with an infinite element has NaN scores and std, and
    the mean its sum gives (Inf, -Inf or NaN); an empty sample has mean and
    std NaN.

    Each sample is scaled by a power of two and shifted to its midrange, and
    the mean of what is left is removed twice: the shifted data are no larger
    than the spread, so the first mean is wrong by roundings of that size only,
    and the second removes most of that.  Scaled squares cannot overflow.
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
    lost = np.isnan(samples).any(axis=1)[:, None]
    bad = lost | np.isinf(samples).any(axis=1)[:, None]
    with np.errstate(invalid="ignore"):  # Inf - Inf
        undefined = [np.where(np.isfinite(p), 0.0, p).sum(axis=1, keepdims=True)
                     for p in parts]
    parts = [np.where(bad, 0.0, p.astype(np.float64)) for p in parts]

    top = np.zeros((count, 1))
    for p in parts:
        top = np.maximum(top, np.abs(p).max(axis=1, keepdims=True))
    shift = _pow2.exponent(top)

    with np.errstate(over="ignore", under="ignore"):
        square = np.zeros((count, 1))
        constant = np.ones((count, 1), bool)
        devs, means = [], []
        for p in parts:
            s = _pow2.ldexp(p, -shift)
            lo = s.min(axis=1, keepdims=True)
            hi = s.max(axis=1, keepdims=True)
            mid = (lo + hi) / 2
            d = s - mid
            first = d.sum(axis=1, keepdims=True) / size
            d -= first
            second = d.sum(axis=1, keepdims=True) / size
            d -= second
            # A constant part has exactly its own value as mean.
            same = (p.min(axis=1, keepdims=True)
                    == p.max(axis=1, keepdims=True))
            d = np.where(same, 0.0, d)
            mean = np.minimum(np.maximum(mid + (first + second), lo), hi)
            means.append(np.where(same, p[:, :1], _pow2.ldexp(mean, shift)))
            devs.append(d)
            square += (d * d).sum(axis=1, keepdims=True)
            constant &= same
        std = np.sqrt(square / (size if w.item() == 1 or size == 1 else size - 1))
        divisor = np.where(constant, 1.0, std)
        scores = [np.where(bad, np.nan, d / divisor) for d in devs]
        means = [np.where(lost, np.nan, np.where(bad, v0, v))
                 for v0, v in zip(undefined, means)]
        std = np.where(bad, np.nan, _pow2.ldexp(std, shift))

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
        r = np.where(constant, np.where(unbounded, np.nan, low), r)
        r = np.where(missing, np.nan, r)
        return r.astype(A.dtype)
