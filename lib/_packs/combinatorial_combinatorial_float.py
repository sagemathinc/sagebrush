"""The kernel of scipy.special's binom, comb, perm and factorials (engine/algo-combinatorial-combinatorial-float), and
scipy.special's stirling2, bernoulli and euler."""

import math

import numpy as np
import _algos


_STIRLING = 5


def values(function, x, y):
    """a function of engine/algos-combinatorial/src/combinatorial_float.rs, VALUES, at one-dimensional contiguous float64 arrays"""
    got = _algos.call("combinatorial", "combinatorial-float", (x, y), (function,))
    if type(got) is int:
        raise NotImplementedError("scipy.special.factorialk: an order k between 0 and 2**-20 is not supported in Sagebrush")
    return got[0]


# ------------------------------------------------------------------ Stirling numbers of the second kind

def _one(n, k):
    """S(n, k) as an integer"""
    if not 0 < k < n:
        return int(k == n >= 0)
    d = n - k
    if k <= 2 * d:
        # S(n, k) = k S(n-1, k) + S(n-1, k-1), d times over a row of k (DLMF 26.8.22)
        row = [1] * k
        for _ in range(d):
            left = 0
            for i in range(k):
                left += row[i] * (i + 1)
                row[i] = left
        return row[-1]
    # the sum over j < d of E(d, j) C(n + d - 1 - j, 2 d), E the second-order Eulerian numbers
    # (engine/algo-combinatorial-combinatorial-float/SPEC.md, Stirling numbers): its work doesn't grow with k
    row = [1]
    for m in range(2, d + 1):
        row = [(j + 1) * a + (2 * m - 1 - j) * b for j, (a, b) in enumerate(zip(row + [0], [0] + row))]
    top = n + d - 1
    c, s = math.comb(top, 2 * d), 0
    for j, e in enumerate(row):
        s += e * c
        c = c * (top - 2 * d - j) // (top - j)
    return s


def _work(n, k):
    """the steps of _one"""
    return min(k, 2 * (n - k)) * (n - k) if 0 < k < n else 0


def _integers(pairs):
    """S(n, k) for each of these pairs: from one table of the recurrence up to some n, singly beyond, whichever is less work"""
    pairs = sorted(pairs)
    left = best = sum(_work(n, k) for n, k in pairs)
    widest = split = columns = 0
    for i, (n, k) in enumerate(pairs):
        left -= _work(n, k)
        if 0 < k < n:
            widest = max(widest, k)
        if n * widest + left < best:
            best, split, columns = n * widest + left, i + 1, widest
    found = {(n, k): _one(n, k) for n, k in pairs[split:]}
    row, at = [1] + [0] * columns, 0
    for n, k in pairs[:split]:
        if not 0 < k < n:
            found[n, k] = _one(n, k)
            continue
        while at < n:
            at += 1
            for j in range(min(at, columns), 0, -1):
                row[j] = row[j] * j + row[j - 1]
            row[0] = 0
        found[n, k] = row[k]
    return found


def _double(n):
    try:
        return float(n)
    except OverflowError:
        return math.inf


_LARGE = 2 ** 53
_SIDE = 1025  # (S(n, k) for 1 < k < n is past the doubles from n = 1025 on, but for k near n)
_STEP = 8  # (so many steps of the kernel take the time of one here)


def _doubles(n, k):
    """S(n, k) rounded once, for integer arrays"""
    if max(n.max(), k.max()) > _LARGE:
        # (not all of them are doubles)
        def value(n, k):
            return math.inf if 0 < k < n and (n - k) * (k.bit_length() - 1) >= 1024 else _double(_one(n, k))
        return np.array([value(a, b) for a, b in zip(n.tolist(), k.tolist())], dtype=np.float64)
    n, k = n.astype(np.float64), k.astype(np.float64)
    out = np.zeros(n.size)
    rest = np.ones(n.size, dtype=bool)
    if n.size > 100:
        # many small ones: each once, and from one table if that is less work
        rest = ~((k >= 0) & (k <= n) & (n < _SIDE))
        key, back = np.unique((n * _SIDE + k)[~rest].astype(np.int64), return_inverse=True)
        a, b = key // _SIDE, key % _SIDE
        d = a - b
        finite = d * np.floor(np.log2(np.maximum(b, 1))) < 1024
        steps = np.where(finite, np.minimum(b, d) * d, 0)
        if finite.any() and int(steps.sum()) > _STEP * int(a[finite].max()) * int(b[finite].max()):
            pairs = [(int(x), int(y)) for x, y, f in zip(a, b, finite) if f]
            found = _integers(pairs)
            got = np.full(key.size, math.inf)
            got[finite] = [_double(found[p]) for p in pairs]
        else:
            got = values(_STIRLING, a.astype(np.float64), b.astype(np.float64)) if key.size else np.zeros(0)
        out[~rest] = got[back.reshape(-1)]
    if rest.any():
        out[rest] = values(_STIRLING, n[rest], k[rest])
    return out


def stirling2(N, K, exact):
    scalar = np.isscalar(N) and np.isscalar(K)
    N, K = np.asarray(N), np.asarray(K)
    for name, a in (("N", N), ("K", K)):
        if a.dtype.kind not in "iu":
            raise TypeError(f"Argument `{name}` must contain only integers")
    try:
        n, k = np.broadcast_arrays(N, K)
    except ValueError:
        raise ValueError(f"operands could not be broadcast together with shapes {N.shape} {K.shape} ") from None
    shape, n, k = n.shape, n.ravel(), k.ravel()
    if exact:
        pairs = list(zip(n.tolist(), k.tolist()))
        found = _integers(set(pairs))
        if scalar:
            return found[pairs[0]]
        out = np.empty(len(pairs), dtype=object)
        for i, p in enumerate(pairs):
            out[i] = found[p]
        return out.reshape(shape)
    return (_doubles(n, k) if n.size else np.zeros(0)).reshape(shape)[()]


# ------------------------------------------------------------------ Bernoulli and Euler numbers

_LAST = 260  # (from here on they are infinite, or 0 at odd places)


def sequence(which, n):
    """B_0 to B_n (which = 0) or E_0 to E_n (1)"""
    if not np.isscalar(n) or n < 0:
        raise ValueError("n must be a non-negative integer.")
    n = int(n)
    head, = _algos.call("combinatorial", "combinatorial-float-sequence", (), (which, min(n, _LAST)))
    if n <= _LAST:
        return head
    out = np.zeros(n + 1)
    out[::4] = math.inf if which else -math.inf
    out[2::4] = -math.inf if which else math.inf
    out[:_LAST + 1] = head
    return out
