"""Normal numbers, integers and permutations from a given uniform source, for lib/_matlab_random.py (randn, randi and
randperm) and RandStream (lib/_matlab_fn/numeric_randstream.py).

Written from public sources:
  normal       M. J. Wichura, Algorithm AS 241: The Percentage Points of the Normal Distribution,
               Applied Statistics 37 (1988) 477-484
  integers     D. Lemire, Fast Random Integer Generation in an Interval, ACM TOMACS 29 (2019),
               arXiv 1805.10941, Lemma 4.1 and Algorithm 5
  permutation  D. Ting, Simple, Optimal Algorithms for Random Sampling Without Replacement (2021),
               arXiv 2104.05091, Algorithms 1 and 2: the shuffle of R. Durstenfeld, Algorithm 235,
               Comm. ACM 7 (1964) 420 (not consulted), stopped after k steps
  and the pages of rng, randn, randi and randperm in MathWorks' documentation, which don't specify the
  algorithms fully: the numbers have the stated distributions, they are not MATLAB's numbers.

The source is an object with two methods:

    words(n)    the next n outputs of MT19937, a numpy uint32 array
    doubles(n)  n float64 numbers in the OPEN interval (0,1), two words each

Nothing is remembered outside the source.  normal and integers have the stream property: f(s, 5) followed by f(s, 3)
gives the numbers of f(s, 8), and leaves the source at the same place.
"""

import operator

import numpy as np

__all__ = ["normal", "normal_quantile", "integers", "permutation"]

FLINTMAX = 2 ** 53      # integers up to here are exact in a double
_BLOCK = 8192           # numbers handled at a time, so that they stay in the cache


# ---------------------------------------------------------------- normal

# Coefficients of PPND16, Wichura 1988, pp. 482-483, constant term first.  They are
# strings, digit for digit the paper's, so that its "hash sums" of the mantissas can be checked.
_A = ("3.3871328727963666080e0", "1.3314166789178437745e2",
      "1.9715909503065514427e3", "1.3731693765509461125e4",
      "4.5921953931549871457e4", "6.7265770927008700853e4",
      "3.3430575583588128105e4", "2.5090809287301226727e3")
_B = ("1", "4.2313330701600911252e1",
      "6.8718700749205790830e2", "5.3941960214247511077e3",
      "2.1213794301586595867e4", "3.9307895800092710610e4",
      "2.8729085735721942674e4", "5.2264952788528545610e3")
_C = ("1.42343711074968357734e0", "4.63033784615654529590e0",
      "5.76949722146069140550e0", "3.64784832476320460504e0",
      "1.27045825245236838258e0", "2.41780725177450611770e-1",
      "2.27238449892691845833e-2", "7.74545014278341407640e-4")
_D = ("1", "2.05319162663775882187e0",
      "1.67638483018380384940e0", "6.89767334985100004550e-1",
      "1.48103976427480074590e-1", "1.51986665636164571966e-2",
      "5.47593808499534494600e-4", "1.05075007164441684324e-9")
_E = ("6.65790464350110377720e0", "5.46378491116411436990e0",
      "1.78482653991729133580e0", "2.96560571828504891230e-1",
      "2.65321895265761230930e-2", "1.24266094738807843860e-3",
      "2.71155556874348757815e-5", "2.01033439929228813265e-7")
_F = ("1", "5.99832206555887937690e-1",
      "1.36929880922735805310e-1", "1.48753612908506148525e-2",
      "7.86869131145613259100e-4", "1.84631831751005468180e-5",
      "1.42151175831644588870e-7", "2.04426310338993978564e-15")
_AB, _CD, _EF = (tuple(tuple(map(float, c)) for c in pair)
                 for pair in ((_A, _B), (_C, _D), (_E, _F)))


def _horner(c, r):
    y = c[-1] * r
    y += c[-2]
    for a in c[-3::-1]:
        y *= r
        y += a
    return y


def _ratio(pair, r):
    y = _horner(pair[0], r)
    y /= _horner(pair[1], r)
    return y


def _quantile_block(p):
    q = p - 0.5
    # |q| <= 0.425: z = q A(r)/B(r), r = 0.425^2 - q^2.  It is computed for every
    # element; max(r, 0) only keeps the others, replaced below, from dividing by 0.
    r = q * q
    np.subtract(0.180625, r, out=r)
    np.maximum(r, 0.0, out=r)
    z = _ratio(_AB, r)
    z *= q
    tail = np.flatnonzero(~(np.abs(q) <= 0.425))
    if tail.size:
        pt = p[tail]
        r = np.minimum(pt, 1.0 - pt)
        if not (r > 0.0).all():
            raise ValueError("a uniform number is outside the open interval (0,1)")
        r = np.sqrt(-np.log(r))
        x = _ratio(_CD, r - 1.6)
        far = np.flatnonzero(r > 5.0)
        if far.size:
            x[far] = _ratio(_EF, r[far] - 5.0)
        z[tail] = np.copysign(x, q[tail])
    return z


def normal_quantile(p):
    """The z with Phi(z) = p, for a 1-D float64 array p with 0 < p < 1.

    Routine PPND16 of Wichura, AS 241 (1988): about 16 correct figures.
    """
    p = np.asarray(p, dtype=np.float64)
    if p.size <= _BLOCK:
        return _quantile_block(p)
    z = np.empty(p.size)
    for i in range(0, p.size, _BLOCK):
        z[i:i + _BLOCK] = _quantile_block(p[i:i + _BLOCK])
    return z


def normal(source, n):
    """n independent standard normal numbers (float64).

    Inversion: the normal quantile (AS 241) of one uniform number each, so number i
    depends on the i-th uniform number alone.
    """
    return normal_quantile(source.doubles(_count(n, "n")))


# ---------------------------------------------------------------- integers

def _count(n, name):
    n = operator.index(n)
    if n < 0:
        raise ValueError(f"{name} must not be negative")
    return n


def _attempt(source, s, wide):
    """One pass of Lemire's Algorithm 5 for each range size in s.

    Returns (values in [0, s), accepted).  x is a random L-bit integer; the value is
    the high half of x*s, refused if the low half is below (2^L - s) mod s.
    L = 32 takes one word, s a float64 array; L = 64 (wide) takes two, the first being the high
    half of x, s a list of integers and the values a list.
    """
    if wide:
        w = source.words(2 * len(s)).tolist()
        value, ok = [], np.ones(len(s), dtype=bool)
        for i, r in enumerate(s):
            m = ((w[2 * i] << 32) | w[2 * i + 1]) * r
            low = m & 0xFFFFFFFFFFFFFFFF
            value.append(m >> 64)
            if low < r and low < ((1 << 64) - r) % r:
                ok[i] = False
        return value, ok
    # x*s < 2^64 in doubles, exactly: x = 2^16 a + b, so x*s = 2^16 a s + b s, both products below 2^48.
    x = source.words(s.size).astype(np.float64)
    a = np.floor(x / 65536.0)
    p = a * s
    m = np.floor(p / 65536.0)
    low = (p - m * 65536.0) * 65536.0 + (x - a * 65536.0) * s
    carry = np.floor(low / 4294967296.0)
    m += carry
    low -= carry * 4294967296.0
    ok = np.ones(s.size, dtype=bool)
    near = np.flatnonzero(low < s)              # only these need the remainder
    if near.size:
        ok[near] = low[near] >= (4294967296.0 - s[near]) % s[near]
    return m, ok


def integers(source, lo, hi, n):
    """n independent integers, uniform on lo..hi inclusive (int64).

    lo and hi are integers of magnitude at most 2^53.  Lemire's rejection method, one
    word per attempt if the range has at most 2^32 values, otherwise two.  Each pass
    makes as many attempts as numbers are missing, which one-at-a-time drawing would
    need as well: hence the stream property.
    """
    lo, hi, n = operator.index(lo), operator.index(hi), _count(n, "n")
    if lo > hi:
        raise ValueError("lo must not be greater than hi")
    if lo < -FLINTMAX or hi > FLINTMAX:
        raise ValueError("lo and hi must be between -2^53 and 2^53")
    span = hi - lo + 1
    out = np.empty(n, dtype=np.int64)
    done = 0
    wide = span > 1 << 32
    while done < n:
        size = min(n - done, _BLOCK)
        value, ok = _attempt(source, [span] * size if wide else np.full(size, float(span)), wide)
        value = np.array([lo + v for v in value], dtype=np.int64) if wide else value + lo
        if not ok.all():
            value = value[ok]
        out[done:done + value.size] = value
        done += value.size
    return out


# ---------------------------------------------------------------- permutation

def permutation(source, n, k):
    """k different integers of 1..n in random order (int64); all ordered choices are
    equally likely.  0 <= k <= n <= 2^53.

    Durstenfeld's shuffle stopped after k steps: step i draws a place r among the
    first n-i, takes the item there and moves the last of them into the gap.  If k is
    much smaller than n, only moved items are stored (Ting's Algorithm 2), so memory
    is O(k); both forms give the same result for the same words.
    """
    n, k = _count(n, "n"), _count(k, "k")
    if k > n:
        raise ValueError("k must not be greater than n")
    if n > FLINTMAX:
        raise ValueError("n must not be greater than 2^53")
    if k == 0:
        return np.empty(0, dtype=np.int64)

    # The places: a uniform number in [0, n-i) for i = 0..k-1; refused ones again.
    wide = n > 1 << 32
    spans = list(range(n, n - k, -1)) if wide else n - np.arange(k, dtype=np.float64)
    places, ok = _attempt(source, spans, wide)
    places = places if wide else places.astype(np.int64).tolist()
    missing = np.flatnonzero(~ok).tolist()
    while missing:
        value, ok = _attempt(source, [spans[i] for i in missing] if wide else spans[missing], wide)
        for i, v, good in zip(missing, value, ok.tolist()):
            if good:
                places[i] = int(v)
        missing = [i for i, good in zip(missing, ok.tolist()) if not good]

    out = []
    last = n - 1
    if n <= 8 * k:                              # an array of all items
        x = list(range(1, n + 1))
        for r in places:
            out.append(x[r])
            x[r] = x[last]
            last -= 1
    else:                                       # place r holds r+1 unless noted
        moved = {}
        for r in places:
            out.append(moved.get(r, r + 1))
            item = moved.pop(last, last + 1)    # place `last` is never drawn again
            if r != last:
                moved[r] = item
            last -= 1
    return np.array(out, dtype=np.int64)
