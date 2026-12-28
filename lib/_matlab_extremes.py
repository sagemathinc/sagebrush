"""Integer sums and products that saturate at each step, and complex quotients and whole powers at the ends of the double
range: loaded on first use, an integer class's sum(..., 'native'), prod(..., 'native'), cumsum or cumprod, a complex
division that may have lost a part of an element, sec and csc of a complex number, sind and the other degree functions of one, or movprod with a complex fill value."""

import math as _math

import numpy as np

import _matlab as _m


# (powers of 2 by exponent, from 2^-1000)
_POWERS = 2.0 ** np.arange(-1000.0, 1001.0)


def _scaled(x, k):
    """x .* 2.^k for whole k of any size, rounded once (the large factor last)"""
    k = np.clip(k, -4000, 4000).astype(np.int64)
    last = np.clip(k, -1000, 1000)
    k = k - last
    while np.any(k):
        step = np.clip(k, -1000, 1000)
        x, k = x * _POWERS[step + 1000], k - step
    return x * _POWERS[last + 1000]


def _exponent(x):
    """a whole e with 2^e next to |x|, at most a factor of 2 away; -9999 for 0"""
    x = np.abs(x)
    return np.where(x == 0, -9999.0, np.floor(np.log2(np.where(x == 0, 1.0, x))))


def _far(*parts):
    """where one of the parts is not 0 and outside [2^-340, 2^340]: within them no step of a division leaves the range"""
    out = False
    for v in parts:
        v = np.abs(v)
        out = out | ~((v > 2.0 ** -340) & (v < 2.0 ** 340) | (v == 0))
    return out


def divide_again(A, B, r):
    """r = A ./ B with the elements computed again that _matlab._div_extremes describes, where its first look found that
    there may be such an element"""
    # (only a result with a part outside [2^-60, 2^60]; a zero denominator has numpy's result already)
    A, B = np.broadcast_arrays(A, B)
    p, q = r.real * r.real, r.imag * r.imag
    w = p + q
    at = np.nonzero(((w + w / (p * q) < 2.0 ** 120) == False).reshape(-1))[0]  # noqa: E712  (true for NaN)
    a, b = A.reshape(-1)[at], B.reshape(-1)[at]
    redo = _far(a.real, a.imag, b.real, b.imag) & (b != 0)
    if not np.any(redo):
        return r
    at, a, b = at[redo], a[redo], b[redo]
    shape, r = r.shape, np.array(r).reshape(-1)
    q = r[at]
    finite = np.isfinite(a.real) & np.isfinite(a.imag) & np.isfinite(b.real) & np.isfinite(b.imag)
    if np.any(finite):
        q[finite] = _divide_scaled(a[finite], b[finite])
    re_, im = np.array(q.real), np.array(q.imag)
    lost = np.isnan(re_) & np.isnan(im) & ~finite
    if np.any(lost):
        unit = lambda t: np.copysign(np.where(np.isinf(t), 1.0, 0.0), t)
        whole = lambda z: np.isfinite(z.real) & np.isfinite(z.imag)
        some = lambda z: np.isinf(z.real) | np.isinf(z.imag)
        # (the signs alone: a sum of two finite products with 1, -1 or 0 that overflows has the right one)
        here, c, d = lost & some(b) & whole(a), unit(b.real), unit(b.imag)
        re_ = np.where(here, np.copysign(0.0, a.real * c + a.imag * d), re_)
        im = np.where(here, np.copysign(0.0, a.imag * c - a.real * d), im)
        here, p, s = lost & some(a) & whole(b), unit(a.real), unit(a.imag)
        re_ = np.where(here, _math.inf * (p * b.real + s * b.imag), re_)
        im = np.where(here, _math.inf * (s * b.real - p * b.imag), im)
    r[at] = _m._cplx(re_, im)
    return r.reshape(shape)


def _divide_scaled(a, b):
    """a ./ b of finite complex vectors, b without a 0: both scaled by powers of 2 so that the larger part is next to 1,
    which changes no digit of the division, and the quotient scaled back"""
    ea = np.maximum(_exponent(a.real), _exponent(a.imag))
    eb = np.maximum(_exponent(b.real), _exponent(b.imag))
    ar, ai, br, bi = _scaled(a.real, -ea), _scaled(a.imag, -ea), _scaled(b.real, -eb), _scaled(b.imag, -eb)
    z = _m._cplx(ar, ai) / _m._cplx(br, bi)
    re_, im = _scaled(z.real, ea - eb), _scaled(z.imag, ea - eb)
    # (a part more than 2^900 times smaller than the other: (ac + bd)/(c^2 + d^2) and (bc - ad)/(c^2 + d^2), each number
    # with an exponent of its own)
    tiny = lambda t: (t != 0) & (np.abs(t) < 2.0 ** -900)
    thin = tiny(ar) | tiny(ai) | tiny(br) | tiny(bi) | (ar == 0) & (a.real != 0) | (ai == 0) & (a.imag != 0) \
        | (br == 0) & (b.real != 0) | (bi == 0) & (b.imag != 0)
    if np.any(thin):
        parts = [t[thin] for t in (a.real, a.imag, b.real, b.imag)]
        e = [_exponent(t) for t in parts]
        m = [_scaled(t, -k) for t, k in zip(parts, e)]
        den, eb = (br * br + bi * bi)[thin], eb[thin]

        def two(i, j, k, l, sign):
            f, g = e[i] + e[j], e[k] + e[l]
            top = np.maximum(f, g)
            s = _scaled(m[i] * m[j], f - top) + sign * _scaled(m[k] * m[l], g - top)
            return _scaled(s / den, top - 2 * eb)
        re_[thin], im[thin] = two(0, 2, 1, 3, 1.0), two(1, 2, 0, 3, -1.0)
    return _m._cplx(re_, im)


def sec_csc(A, sine):
    """1 ./ cos(A), or (sine) 1 ./ sin(A), of a complex A. Far from the real axis the cosine is e^(|y| -+ ix)/2 and passes
    the largest double before its reciprocal passes the smallest: 2 e^-|y| (cos x +- i sin x) there"""
    r = _m._div(np.ones((1, 1)), np.sin(A) if sine else np.cos(A))
    x, y = A.real, A.imag
    far = np.abs(y) > 700
    if np.any(far):
        h, s = np.exp(-np.abs(y) / 2), np.copysign(1.0, y)
        c, d = np.cos(x), np.sin(x)
        re_, im = (d, -s * c) if sine else (c, s * d)
        r = np.where(far, _m._cplx(2 * h * re_ * h, 2 * h * im * h), r)
    return r


def complex_deg(name, A, real):
    """sind, cosd, tand, secd, cscd or cotd of a complex A = x + iy, by the addition formulas (DLMF 4.21.37-4.21.40):
    sin z = sin x cosh y + i cos x sinh y, and so on. The angle x is reduced exactly in degrees, as for a real one, so the
    parts that are 0 at the quarter turns are exact zeros (+0, as for the real functions). An element whose imaginary part
    is 0 has the value of `real`, the function of a real array."""
    s, c = _m._sincosd(A.real)
    y = A.imag * (_math.pi / 180)
    a = np.abs(y)
    if name in ("sind", "cosd"):
        # (from 700 on the factor e^|y| in two halves: it passes the largest double before its product with a small s or c)
        far = a > 700
        half = np.exp(np.where(far, a, 0.0) / 2)
        # (next to 0 the sine is below the normal doubles, and e^|y|/2 may be past the largest: x 2^200, whose sine is
        # x 2^200 pi/180, and e^|y| in four parts)
        low = far & (A.real != 0) & (np.abs(A.real) < 2.0 ** -900)
        quarter = np.exp(np.where(low, a, 0.0) / 4)

        def times(p, f):
            r = np.where(far, p * (half / 2) * half * (np.sign(y) if f is np.sinh else 1.0), p * f(np.where(far, 0.0, y)))
            r = np.where(p == 0, 0.0, r)
            if p is s and np.any(low):
                u = np.where(low, A.real, 0.0) * 2.0 ** 200 * (_math.pi / 180)
                u = u * (quarter / 2) * quarter * 2.0 ** -200 * quarter * quarter * (np.sign(y) if f is np.sinh else 1.0)
                r = np.where(low, u, r)
            return r
        re_, im = (times(s, np.cosh), times(c, np.sinh)) if name == "sind" else (times(c, np.cosh), -times(s, np.sinh))
    else:
        # (the numerator and the denominator divided by cosh(y)^2, so that nothing overflows: with t = tanh y, q = 1/cosh y,
        # |cos z|^2 / cosh(y)^2 = t^2 + (q cos x)^2, a sum without cancellation; sin z likewise with sin x)
        # (at a zero of the denominator's cosine or sine a y that underflowed to 0 still has its sign)
        pole = ((c if name in ("tand", "secd") else s) == 0) & (A.imag != 0)
        y = np.where(pole & (y == 0), np.copysign(5e-324, A.imag), y)
        t = np.tanh(y)
        q = np.where(a > 20, 2 * np.exp(-a), 1 / np.cosh(np.where(a > 20, 0.0, y)))
        p = q * (c if name in ("tand", "secd") else s)
        h = np.hypot(t, p)
        if name in ("tand", "cotd"):
            re_ = p / h * (q * (s if name == "tand" else c) / h)
            re_ = np.where(pole, 0.0, re_)
            im = t / h / h if name == "tand" else -t / h / h
        else:
            re_ = p / h / h
            im = t / h * (s if name == "secd" else -c) * q / h
    on = A.imag == 0
    if np.any(on):
        re_, im = np.where(on, real(np.array(A.real)), re_), np.where(on, 0.0, im)
    return _m._cplx(re_ + 0.0, im + 0.0)


# ---- whole powers without a range: a real number as (m, e), the integers of m 2^e, m of at most 300 bits

def _wide(x):
    m, d = x.as_integer_ratio()
    return m, 1 - d.bit_length()


def _wide_sum(x, y, sign=1):
    (m, e), (n, f) = x, y
    gap = m.bit_length() + e - n.bit_length() - f
    if not n or m and gap > 700:
        g = e
    elif not m or gap < -700:
        m, g = sign * n, f
    else:
        g = min(e, f)
        m = (m << e - g) + sign * (n << f - g)
    k = max(m.bit_length() - 300, 0)
    return m >> k, g + k


def _wide_times(z, w):
    """the product of two complex numbers, each a pair of (m, e)"""
    (a, b), (c, d) = z, w
    by = lambda x, y: (x[0] * y[0], x[1] + y[1])
    return _wide_sum(by(a, c), by(b, d), -1), _wide_sum(by(a, d), by(b, c))


def _wide_power(z, n):
    """z^n for a pair z and a whole n >= 1"""
    p = None
    while n:
        if n & 1:
            p = z if p is None else _wide_times(p, z)
        n >>= 1
        if n:
            z = _wide_times(z, z)
    return p


def _narrow(x):
    """the double next to m 2^e: 0 or Inf with its sign past the range"""
    m, e = x
    top = m.bit_length() + e
    if not m or top < -1080:
        return _math.copysign(0.0, m)
    if top > 1024:
        return _math.copysign(_math.inf, m)
    try:
        return float(m << e) if e >= 0 else m / (1 << -e)
    except OverflowError:
        return _math.copysign(_math.inf, m)


def whole_power(z, n):
    """z^n of a finite complex z that is not 0, for a whole n that is not 0: each part rounded once"""
    re_, im = _wide_power((_wide(z.real), _wide(z.imag)), abs(n))
    if n < 0:
        # (1/w = conj(w)/|w|^2)
        d, f = _wide_sum((re_[0] ** 2, 2 * re_[1]), (im[0] ** 2, 2 * im[1]))
        over = lambda m, e: ((m << 700) // d, e - f - 700)
        re_, im = over(*re_), over(-im[0], im[1])
    return complex(_narrow(re_), _narrow(im))


def _wide_windows(col, rows, kb, kf):
    """the product of col[i-kb .. i+kf], as a pair of (m, e), for each i of the ascending rows: the products of the
    window's elements from each one to `mid`, and one of those after it, so about three products an element"""
    out, front, back, s, mid, e = [], [], None, 0, 0, 0
    for i in rows:
        a, b = max(i - kb, 0), min(i + kf + 1, len(col))
        if a >= e:
            front, back, s, mid, e = [], None, a, a, a
        while e < b:
            z = complex(col[e])
            z = _wide(z.real), _wide(z.imag)
            back, e = z if back is None else _wide_times(back, z), e + 1
        if a >= mid:
            front, p = [], None
            for x in reversed(col[a:e]):
                z = complex(x)
                z = _wide(z.real), _wide(z.imag)
                p = z if p is None else _wide_times(z, p)
                front.append(p)
            front.reverse()
            s, mid, back = a, e, None
        out.append(front[a - s] if back is None else _wide_times(front[a - s], back))
    return out


def moving_prod(A, kb, kf, omit, v):
    """the product of each window [i-kb, i+kf] down axis 0 of A, a finite complex v standing for each position outside the
    data: mantissas and exponents apart, so that only the product itself can pass the range"""
    L = A.shape[0]
    missing = np.isnan(A)
    A = np.where(missing, 1.0, A)
    size = lambda t: np.maximum(_exponent(t.real), _exponent(t.imag)) if np.iscomplexobj(t) else _exponent(t)
    e = np.where(np.isfinite(A) & (A != 0), size(np.where(np.isfinite(A), A, 1.0)), 0.0)
    scaled = lambda t, k: _m._cplx(_scaled(t.real, k), _scaled(t.imag, k)) if np.iscomplexobj(t) else _scaled(t, k)
    M = scaled(A, -e)
    P, E, nan = np.ones(A.shape, dtype=A.dtype), np.zeros(A.shape), np.zeros(A.shape, dtype=bool)
    with np.errstate(over="ignore", invalid="ignore", under="ignore"):
        for k, o in enumerate(range(-min(kb, L - 1), min(kf, L - 1) + 1)):
            i, j = max(0, -o), min(L, L - o)
            P[i:j] = P[i:j] * M[i + o:j + o]
            E[i:j] += e[i + o:j + o]
            nan[i:j] |= missing[i + o:j + o]
            if k % 400 == 399:
                t = np.where(np.isfinite(P) & (P != 0), size(np.where(np.isfinite(P), P, 1.0)), 0.0)
                P, E = scaled(P, -t), E + t
        # (the fill values' power at each position, from the last one with fewer)
        counts = {}
        for i in range(L):
            k = max(kb - i, 0) + max(kf - (L - 1 - i), 0)
            if k:
                counts.setdefault(k, []).append(i)
        w, f = np.tile([1.0, 0.0], (L, 1)), np.zeros((L, 2))
        v, p, last, powers = (_wide(v.real), _wide(v.imag)), None, 0, {}
        for k in sorted(counts):
            step = _wide_power(v, k - last)
            p, last = step if p is None else _wide_times(p, step), k
            powers[k] = p
            for h, (m, x) in enumerate(p):
                b = m.bit_length()
                w[counts[k], h], f[counts[k], h] = _narrow((m, -b)), float(max(min(x + b, 10 ** 15), -10 ** 15)) if m else -1e15
        # (a part of the power that is 0 stays 0 beside an infinite product)
        part = lambda t, h: np.where(w[:, h:h + 1] == 0, 0.0, _scaled(t * w[:, h:h + 1], E + f[:, h:h + 1]))
        if np.iscomplexobj(P):
            # (the two terms of each part added before they are scaled back)
            top = np.max(f, axis=1, keepdims=True)
            c, d = (_scaled(w[:, h:h + 1], f[:, h:h + 1] - top) for h in (0, 1))
            re_, im = _scaled(P.real * c - P.imag * d, E + top), _scaled(P.real * d + P.imag * c, E + top)
            # (one scale for both parts: a window with a part that this may have lost is done again in integers)
            apart = lambda t, u: (t > -9999) & (u > -9999) & (np.abs(t - u) > 500)
            odd = apart(_exponent(A.real), _exponent(A.imag))
            again = np.isnan(re_) | np.isnan(im) | apart(_exponent(P.real), _exponent(P.imag)) | np.reshape((w[:, 0] != 0) & (w[:, 1] != 0) & (np.abs(f[:, 0] - f[:, 1]) > 500), (L, 1))
            if np.any(odd):
                n = np.concatenate([np.zeros((1, A.shape[1])), np.cumsum(odd, axis=0)])
                i = np.arange(L)
                again = again | (n[np.minimum(i + kf, L - 1) + 1] > n[np.maximum(i - kb, 0)])
            for j in np.nonzero(np.any(again, axis=0))[0].tolist():
                rows = np.nonzero(again[:, j])[0].tolist()
                for i, z in zip(rows, _wide_windows(A[:, j].tolist(), rows, kb, kf)):
                    k = max(kb - i, 0) + max(kf - (L - 1 - i), 0)
                    re_[i, j], im[i, j] = map(_narrow, _wide_times(z, powers[k]) if k else z)
        else:
            re_, im = part(P, 0), np.where(np.isnan(P), 0.0, part(P, 1))
    if not omit:
        re_, im = np.where(nan, _math.nan, re_), np.where(nan, 0.0, im)
    return _m._cplx(re_, im)


def int_running(A, ax, cls, times, last):
    """the running sums (times: products) along axis ax of values of the integer class cls, or (last) only the last of
    each, computed in that class: each step saturates, so that int8's 100 + 100 - 100 is 27, as sum's and cumsum's pages
    have it (the operation is performed in the class, and the order of the additions matters for a signed one)"""
    _, lo, hi = _m._INTS[cls]
    n = A.shape[ax]
    with np.errstate(over="ignore", invalid="ignore"):
        if last:
            R = np.prod(A, axis=ax) if times else np.sum(A, axis=ax)
        else:
            R = np.cumprod(A, axis=ax) if times else np.cumsum(A, axis=ax)
        if n == 0 or hi < 2 ** 53 and lo == 0 or not (np.any(A < 0) or hi >= 2 ** 53):
            # (without a negative value the double results, saturated by the caller, are right in a class whose values
            # are all exact; Inf * 0 past the doubles is 0)
            return np.where(np.isnan(R), 0.0, R)
        # (the double results are right in each row whose partial results cannot leave the class or, in 64 bits, reach
        # 2^53, by the sum of the magnitudes, or the product of those above 1; the other rows are done step by step)
        W = np.abs(A)
        W = np.prod(np.maximum(W, 1.0), axis=ax) if times else np.sum(W, axis=ax)
    rows = np.nonzero(np.reshape(W, (-1,)) > min(hi, 2 ** 53 - 1))[0]
    if not rows.size:
        return R
    m = W.size
    B = np.moveaxis(A, ax, -1).reshape((m, n))
    B = B if rows.size == m else B[rows]
    if hi < 2 ** 53 and B.size > 300:
        got = _clamped_run(B, float(lo), float(hi), times, last)
    else:
        got = np.array([_exact_run(row, lo, hi, times, last) for row in B.tolist()], dtype=np.float64)
    if last:
        V = np.array(np.reshape(R, (m,)))
        V[rows] = got
        return V.reshape(np.shape(R))
    if rows.size < m:
        V = np.array(np.moveaxis(R, ax, -1).reshape((m, n)))
        V[rows] = got
        got = V
    return np.moveaxis(got.reshape(A.shape[:ax] + A.shape[ax + 1:] + (n,)), -1, ax)


def _exact_run(row, lo, hi, times, last):
    """the running sums (times: products) of whole numbers saturated at each step to [lo, hi], or (last) the last, in
    Python's integers"""
    t, out = 1 if times else 0, []
    for v in row:
        t = min(max(t * int(v) if times else t + int(v), lo), hi)
        # (int64's least value as one below it, which _int_round knows to have saturated)
        out.append(float(t) if t > lo or hi < 2 ** 53 or lo == 0 else 2.0 * lo)
    return out[-1] if last else out


def _clamped_run(B, lo, hi, times, last):
    """the running sums (times: products) of each row of B, every step clamped to [lo, hi], or (last) each row's last;
    whole numbers, the bounds below 2^53. Many rows go step by step, all together. Few long ones are first cut into about
    sqrt(n) blocks: steps x -> clamp(x + v) compose to x -> clamp'(x + a) with other bounds (products likewise), so the
    blocks' compositions, all together, give each block's first value, block after block; then the blocks are rows"""
    m, n = B.shape
    start = 1.0 if times else 0.0
    if m >= 100 or n < 16:
        S = np.ascontiguousarray(np.moveaxis(B, 1, 0))
        first = np.full((m,), start)
        out = None if last else np.empty((n, m))
        for i in range(n):
            first = np.minimum(np.maximum(first * S[i] if times else first + S[i], lo), hi)
            if not last:
                out[i] = first
        return first if last else np.moveaxis(out, 0, 1)
    w = int(_math.ceil(_math.sqrt(n)))
    q = (n + w - 1) // w
    P = np.full((m, q * w), start)
    P[:, :n] = B
    # (step i of every block: S[i], m by q)
    S = np.ascontiguousarray(np.moveaxis(P.reshape((m, q, w)), 2, 0))
    a, l, h = np.full((m, q), start), np.full((m, q), lo), np.full((m, q), hi)
    for i in range(w):
        v = S[i]
        if times:
            # (2^100: past every bound for any whole x but 0, as the true factor is)
            a = np.minimum(np.maximum(a * v, -2.0 ** 100), 2.0 ** 100)
            l, h = l * v, h * v
            l, h = np.minimum(l, h), np.maximum(l, h)
        else:
            a, l, h = a + v, l + v, h + v
        l, h = np.minimum(np.maximum(l, lo), hi), np.minimum(np.maximum(h, lo), hi)
    x = np.full((m,), start)
    first = np.empty((m, q))
    for j in range(q):
        first[:, j] = x
        y = x * a[:, j] if times else x + a[:, j]
        x = np.minimum(np.maximum(y, l[:, j]), h[:, j])
    if last:
        return x
    for i in range(w):
        first = np.minimum(np.maximum(first * S[i] if times else first + S[i], lo), hi)
        S[i] = first
    return np.moveaxis(S, 0, 2).reshape((m, q * w))[:, :n]
