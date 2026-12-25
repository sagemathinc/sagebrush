"""Integer sums and products that saturate at each step, and complex quotients at the ends of the double range:
loaded by _matlab on first use, an integer class's sum(..., 'native'), prod(..., 'native'), cumsum or cumprod, or a
complex division that may have lost an element."""

import math as _math

import numpy as np

import _matlab as _m


def divide_again(A, B, r):
    """r = A ./ B with the elements computed again that _matlab._div_extremes describes, where its first look found that
    there may be such an element"""
    # (t - t is NaN where r is not finite; a result of 0 counts only beside a denominator past 2^1023; a zero denominator
    # has numpy's result already)
    A, B = np.broadcast_arrays(A, B)
    t = (r.real + r.imag).reshape(-1)
    t = t - t
    at = np.nonzero(t != t)[0]
    c, d = np.abs(B.real).reshape(-1), np.abs(B.imag).reshape(-1)
    if not (np.max(c) < 2.0 ** 1023 and np.max(d) < 2.0 ** 1023):
        huge = np.nonzero((c >= 2.0 ** 1023) | (d >= 2.0 ** 1023))[0]
        at = np.unique(np.concatenate((at, huge[r.reshape(-1)[huge] == 0])))
    at = at[(c[at] != 0) | (d[at] != 0)]
    if not at.size:
        return r
    shape, r = r.shape, np.array(r).reshape(-1)
    a, b, q = A.reshape(-1)[at], B.reshape(-1)[at], r[at]
    m = np.maximum(np.abs(b.real), np.abs(b.imag))
    n = np.maximum(np.abs(a.real), np.abs(a.imag))
    redo = (m != 0) & np.isfinite(m) & np.isfinite(n)
    sa = np.where(n >= 2.0 ** 1000, 2.0 ** -10, np.where(n < 2.0 ** -900, 2.0 ** 200, 1.0))
    sb = np.where(m >= 2.0 ** 1000, 2.0 ** -100, np.where(m < 2.0 ** -960, 2.0 ** 200, 1.0))
    z = _m._cplx(a.real * sa, a.imag * sa) / _m._cplx(b.real * sb, b.imag * sb)
    re_, im = np.where(redo, z.real * (sb / sa), q.real), np.where(redo, z.imag * (sb / sa), q.imag)
    lost = np.isnan(re_) & np.isnan(im)
    if np.any(lost):
        unit = lambda t: np.copysign(np.where(np.isinf(t), 1.0, 0.0), t)
        whole = lambda z: np.isfinite(z.real) & np.isfinite(z.imag)
        some = lambda z: np.isinf(z.real) | np.isinf(z.imag)
        for here, by, p, s, c, d in (
                (lost & some(b) & whole(a), 0.0, 0.25 * a.real, 0.25 * a.imag, unit(b.real), unit(b.imag)),
                (lost & some(a) & whole(b), _math.inf, unit(a.real), unit(a.imag), 0.25 * b.real, 0.25 * b.imag)):
            re_ = np.where(here, by * (p * c + s * d), re_)
            im = np.where(here, by * (s * c - p * d), im)
    r[at] = _m._cplx(re_, im)
    return r.reshape(shape)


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
        out.append(float(t) if t > lo or lo == 0 else 2.0 * lo)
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
