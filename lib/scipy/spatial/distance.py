"""Vector distances and condensed or rectangular pairwise distance matrices.

Adapted from SciPy 1.18.1 spatial (see NOTICE.md). The individual functions
use array reductions. Named pairwise metrics use a separate serial reduction,
as in distance_metrics.h and distance_impl.h, to preserve rounding.
distance_impl.h: Copyright (c) 2007, 2008, Damian Eads. All rights reserved.
distance_wrap.c: Copyright (c) 2007, Damian Eads. All rights reserved.
(BSD 3-Clause; the notice is in NOTICE.md.)
"""

import math
import warnings
import numpy as np


def _vector(x, dtype=None):
    x = np.asarray(x, dtype=dtype)
    if x.ndim != 1:
        raise ValueError("Input vector should be 1-D.")
    return x


def _weights(w):
    w = _vector(w, float)
    if np.any(w < 0):
        raise ValueError("Input weights should be all non-negative")
    return w


def _difference(u, v):
    """u - v, or its absolute value for uint64. Narrow and unsigned types would wrap around."""
    dtype = np.result_type(u, v)
    if dtype == np.uint64:
        return np.maximum(u, v).astype(dtype) - np.minimum(u, v).astype(dtype)
    if dtype.kind in "iu":
        u, v = u.astype(np.int64), v.astype(np.int64)
    return u - v


def _weighted(values, w):
    return values if w is None else _weights(w) * values


def minkowski(u, v, p=2, w=None):
    """Weighted p-norm of the difference along the last axis."""
    if p <= 0:
        raise ValueError("p must be greater than 0")
    diff = _difference(np.asarray(u), np.asarray(v))
    if w is not None:
        w = _weights(w)
        if p == np.inf:
            w = w != 0
        elif p == 2:
            w = np.sqrt(w)
        elif p != 1:
            w = np.power(w, 1 / p)
        diff = w * diff
    # scipy.linalg.norm checks its argument, numpy.linalg.norm does not.
    if not np.all(np.isfinite(diff)):
        raise ValueError("array must not contain infs or NaNs")
    return np.linalg.norm(diff, ord=p, axis=-1)


def euclidean(u, v, w=None):
    """Euclidean distance, optionally weighted."""
    return minkowski(u, v, 2, w)


def sqeuclidean(u, v, w=None):
    """Squared Euclidean distance, optionally weighted."""
    # (an array of complex numbers stays one; all but arrays of floats become float64)
    u, v = [np.asarray(x, dtype=None if getattr(getattr(x, "dtype", None), "kind", "O") in "fc" else float) for x in (u, v)]
    if "c" in (u.dtype.kind, v.dtype.kind):
        d = u - v
        other = _weighted(d, w)
        if d.ndim == 0 or d.shape[-1] != other.shape[-1]:
            raise ValueError("vecdot: Input operand %d has a mismatch in its core dimension 0" % (d.ndim != 0))
        return np.sum(np.conj(d) * other, axis=-1)
    if u.dtype != np.float32 or v.dtype != np.float32:
        u, v = np.asarray(u, dtype=float), np.asarray(v, dtype=float)
    d = u - v
    other = _weighted(d, w)
    if d.ndim == 1:
        return other.dtype.type(_inner(d, other))
    return np.sum(d * other, axis=-1)


def cityblock(u, v, w=None):
    """Sum of absolute differences."""
    u, v = _vector(u), _vector(v)
    total = _weighted(abs(_difference(u, v)), w).sum()
    return np.uint64(total) if w is None and np.result_type(u, v).kind == "u" else total


def chebyshev(u, v, w=None):
    """Largest absolute difference over coordinates with positive weight."""
    u, v = _vector(u), _vector(v)
    d = abs(_difference(u, v))
    largest = max(d if w is None else (_weights(w) > 0) * d)
    dtype = np.result_type(u, v)
    if dtype.kind in "iu" and largest <= np.iinfo(dtype).max:
        return dtype.type(largest)
    return largest


def seuclidean(u, v, V):
    """Euclidean distance scaled by the variances V."""
    u, v, V = _vector(u), _vector(v), _vector(V, float)
    if len(u) != len(v) or len(V) != len(u):
        raise TypeError("V must be a 1-D array of the same dimension as u and v.")
    return euclidean(u, v, w=1 / V)


def mahalanobis(u, v, VI):
    """Mahalanobis distance with inverse covariance VI."""
    u, v = _vector(u), _vector(v)
    d = _difference(u, v)
    if d.dtype == np.uint64:
        d = np.where(u < v, -1., 1.) * d
    return np.sqrt(_inner(np.dot(d, np.atleast_2d(VI)), d))


def braycurtis(u, v, w=None):
    """Sum of absolute differences divided by the sum of absolute sums."""
    u, v = _vector(u), _vector(v, float)
    return _weighted(abs(u - v), w).sum() / _weighted(abs(u + v), w).sum()


def canberra(u, v, w=None):
    """Sum of absolute differences relative to the magnitudes of each pair.

    Undefined terms (0/0, or a missing value) are left out of the sum.
    """
    u, v = _vector(u), _vector(v, float)
    if u.dtype.kind in "biu":
        u = u.astype(float)
    with np.errstate(invalid="ignore"):
        return np.nansum(_weighted(abs(u - v) / (abs(u) + abs(v)), w))


def correlation(u, v, w=None, centered=True):
    """One minus the correlation of two vectors."""
    u, v = _vector(u), _vector(v)
    if np.iscomplexobj(u) or np.iscomplexobj(v):
        raise TypeError("`u` and `v` must be real.")
    if w is not None:
        w = _weights(w)
        w = w / w.sum()
    if centered:
        u = u - (u.mean() if w is None else np.float64(_inner(u, w)))
        v = v - (v.mean() if w is None else np.float64(_inner(v, w)))
    dtype = np.float32 if w is None and np.result_type(u, v) == np.float32 else np.float64
    # Products of narrow integers would wrap around, and those of booleans are booleans.
    whole = w is None and u.dtype.kind in "biu" and v.dtype.kind in "biu"
    u, v = [x.astype(float) if x.dtype.kind in "biu" else x for x in (u, v)]
    uw, vw = (u, v) if w is None else (u * w, v * w)
    # Sums of integers below 2**53 are exact in any order.
    whole = whole and len(u) == len(v) > 0 and len(u) * max(abs(u).max(), abs(v).max())**2 < 2**53
    inner = np.dot if whole else _inner
    den = math.sqrt(inner(u, uw) * inner(v, vw))
    uv = inner(u, vw)  # (vectors of different lengths are an error, whatever their norms)
    if not den:
        return dtype(np.nan)
    dist = 1.0 - uv / den
    # min and max would turn NaN into 0, the distance of equal vectors.
    return dtype(dist if math.isnan(dist) else min(2., max(0., dist)))


def cosine(u, v, w=None):
    """One minus cosine similarity."""
    return correlation(u, v, w, centered=False)


def jensenshannon(p, q, base=None, *, axis=0, keepdims=False):
    """Square root of the Jensen-Shannon divergence between distributions."""
    from scipy.special import rel_entr
    p, q = np.asarray(p), np.asarray(q)
    p = p / np.sum(p, axis=axis, keepdims=True)
    q = q / np.sum(q, axis=axis, keepdims=True)
    m = (p + q) / 2
    # The smallest double has no half: SciPy's infinite terms, here scaled.
    lost = ((m == 0) & (p + q > 0)).any()
    dtype = m.dtype
    if lost:
        p, q = p.astype(float) * 2.**600, q.astype(float) * 2.**600
        m = (p + q) / 2
    js = (np.sum(rel_entr(p, m), axis=axis, keepdims=keepdims)
          + np.sum(rel_entr(q, m), axis=axis, keepdims=keepdims))
    if base is not None:
        js = js / np.log(base)
    r = np.sqrt(js / 2)
    return (r * 2.**-300).astype(dtype) if lost else r


def hamming(u, v, w=None):
    """Proportion of unequal components."""
    u, v = _vector(u), _vector(v)
    if u.shape != v.shape:
        raise ValueError("The 1d arrays must have equal lengths.")
    if w is None:
        return np.mean(u != v)
    w = _weights(w)
    if w.shape != u.shape:
        raise ValueError("'w' should have the same length as 'u' and 'v'.")
    return np.float64(_inner(u != v, w / w.sum()))


def jaccard(u, v, w=None):
    """Fraction of the union outside the intersection."""
    a, b = _vector(u) != 0, _vector(v) != 0
    union = _weighted(a | b, w).sum()
    return np.float64(_weighted(a != b, w).sum() / union if union else 0)


def _counts(u, v, w):
    # Numeric inputs to the scalar functions use products, even for
    # non-binary entries. Pairwise callables can arrive already cast to bool.
    u, v = _vector(u, float), _vector(v, float)
    a, b = 1 - u, 1 - v
    if w is not None:
        w = _weights(w)
        a, u = a * w, u * w
    return (a * b).sum(), (a * v).sum(), (u * b).sum(), (u * v).sum()


def dice(u, v, w=None):
    """Dice dissimilarity."""
    _, ft, tf, tt = _counts(u, v, w)
    return float((tf + ft) / (2 * tt + tf + ft))


def rogerstanimoto(u, v, w=None):
    """Rogers-Tanimoto dissimilarity."""
    ff, ft, tf, tt = _counts(u, v, w)
    return float(2 * (tf + ft)) / float(tt + ff + 2 * (tf + ft))


def russellrao(u, v, w=None):
    """Russell-Rao dissimilarity."""
    matches = _weighted(_vector(u) * _vector(v), w).sum()
    n = float(len(u)) if w is None else _weights(w).sum()
    return float(n - matches) / n


def sokalsneath(u, v, w=None):
    """Sokal-Sneath dissimilarity."""
    _, ft, tf, _ = _counts(u, v, w)
    tt = _weighted(_vector(u) * _vector(v), w).sum()
    den = tt + 2 * (tf + ft)
    if not den:
        raise ValueError("Sokal-Sneath dissimilarity is not defined for vectors that are entirely false.")
    return np.float64(2 * (tf + ft) / den)


def yule(u, v, w=None):
    """Yule dissimilarity."""
    ff, ft, tf, tt = _counts(u, v, w)
    h = tf * ft
    return float(2 * h / (tt * ff + h)) if h else 0.0


_DEFAULT = object()


def directed_hausdorff(u, v, *args, rng=_DEFAULT, seed=_DEFAULT):
    """Directed Hausdorff distance and indices of a realizing pair."""
    a, b = np.asarray(u, dtype=float), np.asarray(v, dtype=float)
    if a.shape[1] != b.shape[1]:
        raise ValueError("u and v need to have the same number of columns")
    # The positional argument and legacy seed= use MT19937, rng= uses
    # default_rng. The shuffled traversal determines both indices on ties.
    if len(args) > 1:
        raise TypeError(f"directed_hausdorff() takes from 2 to 3 positional arguments but {2+len(args)} were given")
    if bool(args) + (rng is not _DEFAULT) + (seed is not _DEFAULT) > 1:
        raise TypeError("directed_hausdorff() got multiple values for argument now known as `rng`. "
                        "Specify one of `rng` or `seed`.")
    if rng is not _DEFAULT:
        gen = np.random.default_rng(rng)
    else:
        if args:
            seed = args[0]
        elif seed is _DEFAULT:
            seed = 0
        gen = seed if isinstance(seed, np.random.Generator) else np.random.RandomState(seed)
    ii, jj = np.arange(len(a)), np.arange(len(b))
    gen.shuffle(ii)
    gen.shuffle(jj)
    a, b = a.tolist(), b.tolist()
    # (no point in v, or every squared distance past the doubles: inf, and the first points visited, as SciPy's)
    ii, jj = ii.tolist(), jj.tolist()
    best, left, right = 0., (ii or [0])[0], (jj or [0])[0]
    d, index = math.inf, right
    for i in ii:
        closest = math.inf
        for j in jj:
            d = _squared(a[i], b[j])
            if d < best:
                break
            if d < closest:
                closest, index = d, j
        else:
            if d >= best:  # (not a NaN)
                best, left, right = closest, i, index
    return math.sqrt(best), left, right


def _squared(a, b):
    total = 0.
    for x, y in zip(a, b):
        diff = x - y
        total += diff * diff
    return total


def _serial_sum(values):
    # Python's sum can use compensated summation. SciPy accumulates in order.
    total = 0.
    for x in values:
        total += x
    return total


def _fused(a, b, total):
    # Recover the product residual by splitting each significand (Dekker),
    # then round the three-term sum once.
    ab = a * b
    ca, cb = 134217729. * a, 134217729. * b
    ah, bh = ca - (ca - a), cb - (cb - b)
    al, bl = a - ah, b - bh
    error = (ah * bh - ab) + ah * bl + al * bh + al * bl
    # The splitting has no residual for infinities, NaN or values near overflow.
    if not math.isfinite(error) or not math.isfinite(total + ab):
        return total + ab
    return math.fsum((total, ab, error))


def _inner32(x, y):
    # The pinned wheel reduces 64 floats at a time, then a possible
    # 32-float block. The scalar tail adds rounded products in double.
    n = len(x)
    wide, end = n // 64 * 64, n // 32 * 32
    total = 0.
    if end:
        lanes = np.zeros(64, dtype=np.float32)
        for i in range(0, wide, 64):
            # Widen the product so the multiply-add rounds once to float32.
            lanes = (lanes + x[i:i+64].astype(float) * y[i:i+64]).astype(np.float32)
        lanes = lanes.reshape(4, 16)
        v = (lanes[:, :8] + lanes[:, 8:]).ravel()
        if wide != end:
            v = (v + x[wide:end].astype(float) * y[wide:end]).astype(np.float32)
        v = v[:8] + v[8:16] + v[16:24] + v[24:]
        v = v[:4] + v[4:]
        total = float((v[0] + v[1]) + (v[2] + v[3]))
    for product in (x[end:] * y[end:]).tolist():
        total += product
    return np.float32(total)


def _inner(x, y):
    # NumPy's vector dot, including the horizontal reduction order observed
    # on the pinned x86-64 wheel. The scalar tail uses fused multiply-add.
    if len(x) != len(y) or (x.dtype.kind != "f" and y.dtype.kind != "f"):
        return np.dot(x, y)
    if x.dtype == y.dtype == np.float32:
        return _inner32(x, y)
    a, b = x.tolist(), y.tolist()
    n = len(a)
    wide, end = n // 32 * 32, n // 16 * 16
    total = 0.
    if end:
        v = [0.] * 32
        for i in range(wide):
            v[i % 32] = _fused(a[i], b[i], v[i % 32])
        v = [v[i] + v[i+4] for i in range(32) if i % 8 < 4]
        for i in range(wide, end):
            v[i % 16] = _fused(a[i], b[i], v[i % 16])
        v = [v[i] + v[i+4] + v[i+8] + v[i+12] for i in range(4)]
        total = v[0] + v[2] + (v[1] + v[3])
    for i in range(end, n):
        total = _fused(a[i], b[i], total)
    # Not a Python float, whose product with a float32 result is rounded to float32.
    return np.float64(total)


def _two_lanes(values):
    # The wheel vectorizes distance_wrap.c's dot and standardized Euclidean
    # loops in pairs. An unpaired last element follows the horizontal sum.
    even = odd = 0.
    it = iter(values)
    for first in it:
        second = next(it, None)
        if second is None:
            return (even + odd) + first
        even += first
        odd += second
    return even + odd


def _dot(x, y):
    return _two_lanes(a * b for a, b in zip(x, y))


def _js(x, y):
    sx, sy = _serial_sum(x), _serial_sum(y)
    if not sx or not sy or any(t < 0 for t in x) or any(t < 0 for t in y):
        return math.inf
    total = 0.
    fx, fy = 1 / sx, 1 / sy
    if fx == math.inf or fy == math.inf:
        # A sum below 2**-1024 has no reciprocal (SciPy gives NaN).
        x, y, fx, fy = [a / sx for a in x], [b / sy for b in y], 1., 1.
    lost = False
    for a, b in zip(x, y):
        a, b = a * fx, b * fy
        m = (a + b) / 2
        if not m:
            lost = lost or a + b > 0  # (the smallest double has no half)
            continue
        if a:
            total += a * math.log(a / m)
        if b:
            total += b * math.log(b / m)
    if lost and 0 <= total < 1e-290:
        # Only such terms: the same sum with every term times 2**600.
        big = 2.**600
        for a, b in zip(x, y):
            a = a * big * fx if a < 1 else a * fx * big
            b = b * big * fy if b < 1 else b * fy * big
            m = (a + b) / 2
            total += (a * math.log(a / m) if a else 0.) + (b * math.log(b / m) if b else 0.)
        return math.sqrt(total / 2) * 2.**-300
    # Reciprocal normalization can round proportional rows to a slightly
    # negative divergence. The pairwise kernel's square root then yields NaN.
    return math.sqrt(total / 2) if total >= 0 else math.nan


def _divide(a, b):
    # C's division: a zero divisor gives an infinity or NaN.
    if b:
        return a / b
    return math.nan if not a or math.isnan(a) else math.copysign(math.inf, a) * math.copysign(1., b)


def _root(x):
    # C's sqrt: NaN below zero.
    return math.nan if x < 0 else math.sqrt(x)


def _binary(name, x, y, weights, weighted):
    diff = tt = tf = ft = ff = union = n = 0.
    for a, b, w in zip(x, y, weights):
        if name == "dice" and not weighted:
            tt += a * b
            diff += a * (1 - b) + b * (1 - a)
            continue
        n += w
        if a or b:
            union += w
        if a and b:
            tt += w
        elif a:
            tf += w
        elif b:
            ft += w
        else:
            ff += w
        unequal = a != b if name in ("hamming", "dice") else bool(a) != bool(b)
        if unequal:
            diff += w
    return _binary_ratio(name, diff, tt, tf, ft, ff, union, n)


def _binary_nonfinite(name, x, y, weights):
    # SciPy adds weight * condition for every coordinate, so a NaN or
    # infinite weight makes each sum NaN where its condition is false.
    pairs = [(a, b, bool(a), bool(b), w) for a, b, w in zip(x, y, weights)]

    def total(condition):
        return _serial_sum(w * condition(a, b, p, q) for a, b, p, q, w in pairs)
    return _binary_ratio(
        name,
        total(lambda a, b, p, q: a != b if name in ("hamming", "dice") else p != q),
        total(lambda a, b, p, q: p and q), total(lambda a, b, p, q: p and not q),
        total(lambda a, b, p, q: q and not p), total(lambda a, b, p, q: not (p or q)),
        total(lambda a, b, p, q: p or q), _serial_sum(weights))


def _binary_ratio(name, diff, tt, tf, ft, ff, union, n):
    if name == "hamming":
        return _divide(diff, n)
    if name == "jaccard":
        return diff / union if union else 0.
    if name == "dice":
        den = 2 * tt + diff
        return diff / den if den else (math.copysign(math.inf, diff) if diff else math.nan)
    if name == "rogerstanimoto":
        return _divide(2 * diff, n + diff)
    if name == "russellrao":
        return _divide(n - tt, n)
    if name == "sokalsneath":
        return 2 * diff / (2 * diff + tt) if union else math.nan
    return 2 * (tf * ft) / (tt * ff + tf * ft) if tf * ft else 0.


def _kernel(name, n, w=None, p=2, V=None, VI=None):
    weights = [1.] * n if w is None else w.tolist()
    if name == "minkowski":
        name = {1: "cityblock", 2: "euclidean", math.inf: "chebyshev"}.get(p, name)
    if name == "euclidean":
        if w is None:
            return lambda x, y: math.sqrt(_squared(x, y))
        return lambda x, y: math.sqrt(_serial_sum(t * ((a-b) * (a-b)) for a, b, t in zip(x, y, weights)))
    if name == "sqeuclidean":
        if w is None:
            return _squared
        return lambda x, y: _serial_sum(t * (a-b) * (a-b) for a, b, t in zip(x, y, weights))
    if name == "cityblock":
        return lambda x, y: _serial_sum(t * abs(a-b) for a, b, t in zip(x, y, weights))
    if name == "chebyshev":
        def cheb(x, y):
            # std::max keeps the running value when the other one is NaN.
            largest = 0.
            for a, b, t in zip(x, y, weights):
                d = abs(a - b)
                if t > 0 and d > largest:
                    largest = d
            return largest
        return cheb
    if name == "minkowski":
        return lambda x, y: _serial_sum(t * abs(a-b)**p for a, b, t in zip(x, y, weights)) ** (1/p if p else math.inf)
    if name == "braycurtis":
        def bray(x, y):
            num = _serial_sum(t * abs(a-b) for a, b, t in zip(x, y, weights))
            den = _serial_sum(t * abs(a+b) for a, b, t in zip(x, y, weights))
            return num / den if den else (math.inf if num else math.nan)
        return bray
    if name == "canberra":
        # (0/0 counts as 0, but its weight is still a factor)
        return lambda x, y: _serial_sum(t * abs(a-b) / (abs(a) + abs(b) or 1.)
                                         for a, b, t in zip(x, y, weights))
    if name == "seuclidean":
        variances = V.tolist()
        return lambda x, y: _root(_two_lanes(_divide((a-b) * (a-b), v)
                                             for a, b, v in zip(x, y, variances)))
    if name == "mahalanobis":
        inverse = VI.tolist()

        def mahal(x, y):
            z = [a - b for a, b in zip(x, y)]
            return _root(_dot(z, [_dot(z, row) for row in inverse]))
        return mahal
    if name == "jensenshannon":
        return _js
    if name in ("cosine", "correlation"):
        def angular(x, y):
            den = math.sqrt(_dot(x, x)) * math.sqrt(_dot(y, y))
            cosine = _dot(x, y) / den if den else math.nan
            return 1 - (math.copysign(1., cosine) if abs(cosine) > 1 else cosine)
        return angular
    if not math.isfinite(sum(weights)):
        return lambda x, y: _binary_nonfinite(name, x, y, weights)
    return lambda x, y: _binary(name, x, y, weights, w is not None)


_METRICS = {f.__name__: f for f in (
    braycurtis, canberra, chebyshev, cityblock, correlation, cosine, dice, euclidean,
    hamming, jaccard, jensenshannon, mahalanobis, minkowski, rogerstanimoto,
    russellrao, seuclidean, sokalsneath, sqeuclidean, yule)}
_ALIASES = {alias: name for name, aliases in {
    "chebyshev": "cheb chebychev cheby ch", "cityblock": "c cblock cb",
    "correlation": "co", "cosine": "cos", "euclidean": "eu e euclid",
    "hamming": "hamm matching h ha", "jaccard": "ja j jacc", "jensenshannon": "js",
    "mahalanobis": "mahal mah", "minkowski": "m pnorm mi", "seuclidean": "se s",
    "sqeuclidean": "sqeuclid sqe"}.items() for alias in aliases.split()}


def _inverse_covariance(data):
    from scipy.linalg import lu_factor
    centered = (data - data.mean(axis=0)).T
    cov = np.array([[_inner(x, y) for y in centered] for x in centered])
    if not np.isfinite(cov).all():
        return np.full(cov.shape, np.nan)  # (missing or infinite observations: _options scales large ones)
    lu, pivots = lu_factor(cov * (1 / (len(data) - 1)))
    # Solve against the identity. Multiplying each row by the reciprocal
    # pivot, as in the reference triangular solve, matters to the last bit.
    n = len(cov)
    inverse = np.eye(n)
    for i, j in enumerate(pivots.tolist()):
        if i != j:
            inverse[[i, j]] = inverse[[j, i]]
    for i in range(n):
        for j in range(i):
            inverse[i] -= lu[i, j] * inverse[j]
    for i in reversed(range(n)):
        if lu[i, i] == 0:
            raise np.linalg.LinAlgError("Singular matrix")
        for j in range(n - 1, i, -1):
            inverse[i] -= lu[i, j] * inverse[j]
        inverse[i] *= 1. / lu[i, i]
    return inverse.T


def _options(name, a, b, kw, named):
    """complete kw's options; the powers of 2 by which to divide the columns, or None"""
    n = a.shape[1]
    scale = None
    if kw.get("w") is not None:
        native = named and name not in ("cosine", "correlation")
        if native and np.ndim(kw["w"]) != 1:
            raise ValueError("Weights must be a vector (ndim = 1)")
        w = kw["w"] = _weights(kw["w"])
        # The Python functions broadcast their weights, except Hamming's and Minkowski's.
        if len(w) != n and (native or name in ("hamming", "minkowski")):
            raise ValueError(f"Weights must have same size as input vector. {len(w)} vs. {n}{'.' if native else ''}")
    if name == "seuclidean":
        v = kw.get("V")
        if v is None:
            v = np.var(a if b is None else np.vstack((a, b)), axis=0, ddof=1)
        v = np.asarray(v, dtype=float)
        if v.ndim != 1:
            raise ValueError("Variance vector V must be one-dimensional.")
        if len(v) != n:
            raise ValueError("Variance vector V must be of the same dimension as the vectors on which the distances are computed.")
        kw["V"] = v
    if name == "mahalanobis":
        vi = kw.get("VI")
        if vi is None:
            data = a if b is None else np.vstack((a, b))
            if len(data) <= n:
                raise ValueError(f"The number of observations ({len(data)}) is too small; the covariance "
                                 f"matrix is singular. For observations with {n} dimensions, at least "
                                 f"{n+1} observations are required.")
            if np.isfinite(data).all() and n and abs(data).max() > 1e140:
                # Their squares overflow (SciPy's distances are then 0 or
                # NaN). The distance doesn't change with a column's unit.
                scale = np.array([2. ** max(math.frexp(t)[1] - 1, -1022) for t in abs(data).max(axis=0).tolist()])
                data = data / scale
            vi = _inverse_covariance(data)
        vi = np.asarray(vi, dtype=float)
        if vi.shape != (n, n):
            raise NotImplementedError("mahalanobis requires a square inverse covariance matching the feature dimension")
        kw["VI"] = vi
    return scale


def _pairwise(a, b, metric, out, kw):
    named = isinstance(metric, str)
    if named:
        name = metric.lower()
        name = _ALIASES.get(name, name)
        if name not in _METRICS:
            raise ValueError(f"Unknown Distance Metric: {metric.lower()}")
        metric = _METRICS[name]
    elif callable(metric):
        name = getattr(metric, "__name__", "")
        name = _ALIASES.get(name, name)
    else:
        raise TypeError("2nd argument metric must be a string identifier or a function.")

    wrapped = ("cosine", "correlation", "mahalanobis", "seuclidean", "jensenshannon")
    native = named and name not in wrapped
    if named:
        for x in (a, b, kw.get("w")):
            if native and x is not None and np.asarray(x).dtype.kind == "c":
                raise ValueError("Unsupported dtype complex128")
        a = np.asarray(a, dtype=float)
        b = None if b is None else np.asarray(b, dtype=float)
    m, n = a.shape
    shape = (m * (m - 1) // 2,) if b is None else (m, len(b))
    if out is None:
        out = np.empty(shape)
    elif out.shape != shape:
        raise ValueError("Output array has incorrect shape.")
    elif not out.flags.c_contiguous:
        raise ValueError("Output array must be C-contiguous" + ("" if native else "."))
    elif out.dtype != np.float64:
        if native:
            raise ValueError("wrong out dtype, expected float64")
        raise ValueError("Output array must be double type.")

    if name in _METRICS:
        if not named:
            # Registered callables share the first matrix's selected type.
            # Unknown callables receive the original arrays, and named
            # kernels implement their own numeric and logical reductions.
            logical = name in ("dice", "rogerstanimoto", "russellrao", "sokalsneath", "yule")
            if name in ("hamming", "jaccard"):
                logical = a.dtype == np.bool_
            dtype = bool if logical else float
            a = np.ascontiguousarray(a, dtype=dtype)
            if b is not None:
                b = np.ascontiguousarray(b, dtype=dtype)
        if kw.get("w", _DEFAULT) is None:
            kw.pop("w")
        scale = _options(name, a, b, kw, named)
        if scale is not None:
            a = a / scale
            b = None if b is None else b / scale
    if named and name in wrapped:
        op = "pdist" if b is None else "cdist"
        if kw.get("w") is not None:
            if name not in ("cosine", "correlation"):
                raise TypeError(f"{name}() got an unexpected keyword argument 'w'")
            named = False
        elif name == "jensenshannon" and kw:
            raise TypeError(f"{op}_jensenshannon_double_wrap() takes no keyword arguments")
        elif name in ("cosine", "correlation") and kw:
            args = 2 if b is None else 3
            raise TypeError(f"{op}_cosine_double_wrap() takes at most {args} arguments ({args + len(kw)} given)")
    if named:
        allowed = {"minkowski": ("p", "w"), "mahalanobis": ("VI",), "seuclidean": ("V",),
                   "jensenshannon": (), "correlation": (), "cosine": ()}.get(name, ("w",))
        for key in kw:
            if key not in allowed:
                raise NotImplementedError(f"scipy.spatial.distance {name} with {key}=")
        if name in ("euclidean", "sqeuclidean") and kw.get("w") is None:
            import _distances
            out[...] = _distances.between(np.ascontiguousarray(a), None if b is None else np.ascontiguousarray(b), name == "euclidean")
            return out
        evaluate = _kernel(name, n, **kw)
        if name == "correlation":
            a = a - a.mean(axis=1, keepdims=True)
            if b is not None:
                b = b - b.mean(axis=1, keepdims=True)
        a = a.tolist()
        if b is not None:
            b = b.tolist()
    else:
        def evaluate(x, y):
            return metric(x, y, **kw)
        if name == "hamming" and not n and metric is hamming and "w" not in kw:
            # SciPy gives the function weights of one, whose empty sum is 0, not the NaN of an empty mean.
            kw["w"] = np.ones(0)

    if b is None:
        k = 0
        for i in range(m):
            for j in range(i + 1, m):
                out[k] = evaluate(a[i], a[j])
                k += 1
    else:
        for i in range(m):
            for j in range(len(b)):
                out[i, j] = evaluate(a[i], b[j])
    return out


def pdist(X, metric="euclidean", *, out=None, **kwargs):
    """Distances between rows in condensed upper triangle order."""
    a = np.asarray(X)
    if a.ndim != 2:
        raise ValueError(f"A 2-dimensional array must be passed. (Shape was {a.shape}).")
    return _pairwise(a, None, metric, out, kwargs)


def cdist(XA, XB, metric="euclidean", *, out=None, **kwargs):
    """Distances between all pairs of rows of two matrices."""
    a, b = np.asarray(XA), np.asarray(XB)
    if a.ndim != 2:
        raise ValueError("XA must be a 2-dimensional array.")
    if b.ndim != 2:
        raise ValueError("XB must be a 2-dimensional array.")
    if a.shape[1] != b.shape[1]:
        raise ValueError("XA and XB must have the same number of columns (i.e. feature dimension.)")
    return _pairwise(a, b, metric, out, kwargs)


def squareform(X, force="no", checks=True):
    """Convert between a condensed vector and a symmetric distance matrix."""
    x = np.asarray(X)
    if force.lower() == "tomatrix" and x.ndim != 1:
        raise ValueError("Forcing 'tomatrix' but input X is not a distance vector.")
    if force.lower() == "tovector" and x.ndim != 2:
        raise ValueError("Forcing 'tovector' but input X is not a distance matrix.")
    if x.ndim == 1:
        n = max(1, math.ceil(math.sqrt(2 * len(x))))
        if n * (n - 1) != 2 * len(x):
            raise ValueError("Incompatible vector size. It must be a binomial coefficient n choose 2 for some integer n >= 2.")
        matrix = np.zeros((n, n), dtype=x.dtype)
        vector = x
    elif x.ndim == 2:
        n = len(x)
        if n != x.shape[1]:
            raise ValueError("The matrix argument must be square.")
        if checks:
            is_valid_dm(x, throw=True, name="X")
        matrix = x
        vector = np.empty(n * (n - 1) // 2, dtype=x.dtype)
    else:
        raise ValueError("The first argument must be one or two dimensional array. "
                         f"A {x.ndim}-dimensional array is not permitted")
    k = 0
    for i in range(n - 1):
        end = k + n - i - 1
        if x.ndim == 1:
            matrix[i, i+1:] = vector[k:end]
            matrix[i+1:, i] = vector[k:end]
        else:
            vector[k:end] = matrix[i, i+1:]
        k = end
    return matrix if x.ndim == 1 else vector


def _invalid(error, throw, warning):
    if throw:
        raise error
    if warning:
        warnings.warn(str(error), stacklevel=3)
    return False


def is_valid_dm(D, tol=0.0, throw=False, name="D", warning=False):
    """Check symmetry and a zero diagonal within tolerance."""
    d = np.asarray(D)
    label = "Distance matrix" + (f" '{name}'" if name else "")
    try:
        if d.ndim != 2:
            raise ValueError(label + " must have shape=2 (i.e. be two-dimensional).")
        if tol == 0:
            if not (d == d.T).all():
                raise ValueError(label + " must be symmetric.")
            if not (np.diag(d) == 0).all():
                raise ValueError(label + " diagonal must be zero.")
        else:
            if not ((d.astype(int) if d.dtype.kind == "b" else d) - d.T <= tol).all():
                raise ValueError(label + f" must be symmetric within tolerance {tol:5.5f}.")
            if not (np.diag(d) <= tol).all():
                raise ValueError(label + f" diagonal must be close to zero within tolerance {tol:5.5f}.")
    except ValueError as e:
        return _invalid(e, throw, warning)
    return True


def is_valid_y(y, warning=False, throw=False, name=None):
    """Check the length of a condensed distance vector."""
    y = np.asarray(y)
    label = "condensed distance matrix " + (f"'{name}' " if name else "")
    if y.ndim != 1:
        return _invalid(ValueError("C" + label[1:] + "must have shape=1 (i.e. be one-dimensional)."),
                        throw, warning)
    n = math.ceil(math.sqrt(2 * len(y)))
    if n * (n - 1) != 2 * len(y):
        return _invalid(ValueError("Length n of " + label + "must be a binomial coefficient, i.e. "
                                   "there must be a k such that (k \\choose 2)=n)!"), throw, warning)
    return True


def num_obs_dm(d):
    """Number of observations in a redundant distance matrix."""
    is_valid_dm(d, tol=np.inf, throw=True, name="d")
    return len(d)


def num_obs_y(Y):
    """Number of observations in a condensed distance vector."""
    is_valid_y(Y, throw=True, name="Y")
    if not len(Y):
        raise ValueError("The number of observations cannot be determined on an empty distance matrix.")
    return math.ceil(math.sqrt(2 * len(Y)))


__all__ = sorted(_METRICS) + ["cdist", "pdist", "squareform", "is_valid_dm", "is_valid_y",
                              "num_obs_dm", "num_obs_y", "directed_hausdorff"]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
