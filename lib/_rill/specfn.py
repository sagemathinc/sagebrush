"""Rill's gamma, factorial, choose and zapsmall (plan80 family 2), as R 4.5.3 gives them (rill-tests/math/test_5).

What R does, observed with the corpus oracle (R 4.5.3 on x86-64 glibc 2.43) as a black box:

- gamma(x) takes logical, integer or double values and gives doubles, keeping attributes, with mathfn.py's argument
  checks.  At zero (either sign), a negative integer and -Inf it is NaN with "NaNs produced" in its own call; Inf
  gives Inf, and above 171.61447887182297 the result is Inf with no warning.  At an integer x Rill gives (x - 1)!
  rounded once, which is R's value for x up to 28 (and 9 of the integers above); R's others are an ulp or so off.
  Elsewhere R's values differ from the correctly rounded gamma by up to 2e-13 relatively; Rill uses Python's, within
  an ulp or so of the correctly rounded value, so the two agree to 12 significant digits (a documented deviation,
  design/rill.md section 14).  Below a limit R gives +0, and so does Rill (Python's gamma is subnormal
  there).  Nearer 0 than 2.25e-308 R gives a signed Inf with a "value out of range" warning; Rill refuses those.
- factorial(x) is gamma(x + 1): a non-numeric x is x + 1's error, and the NaN warning names gamma(x + 1).
- choose(n, k) recycles n and k (no warning for unequal lengths) and keeps the attributes of the argument as long as
  the result, n's first.  A non-integer k is rounded half to even with a warning per element,
  "'k' (%.2f) must be integer, rounded to %.0f", in its own call.  k < 0 is 0 and k = 0 is 1.  An n within 1e-9
  (relatively) of an integer r is that integer for the tests: 0 <= r < k is 0, k is replaced by r - k when that is
  smaller, and k = 1 is then r; but the product below multiplies n itself and is rounded (choose(30.00000001, 15)
  is 155117521).  Otherwise k = 1 is n.  For k < 30 the result is n * (n - 1) / 2 * (n - 2) / 3 ..., multiplying
  by (n - j + 1) / j in turn (8340 values agreed with R to the last bit), an overflow giving a signed Inf
  (choose(1e200, 2)).  For k >= 30 and an integer n R's value is within 3e-11 of the exact binomial coefficient;
  Rill gives the exact one, rounded once (n < 0 by choose(n, k) = (-1)^k choose(k - n - 1, k)).  For a
  non-integer n it is the product, or where that passes the doubles on the way its factors summed in logarithms
  (choose(1100.5, 1100) is 37.43686); R's value takes another route, and the two agree to 12 significant digits.  An infinite n with k >= 30 is NaN with "NaNs produced".
- zapsmall(x, digits = getOption("digits")) is round(x, digits = max(0, digits - log10(mx))) where mx is
  the largest |x| that isn't NA or NaN, or round(x, digits) when mx is 0; an x with no such value is returned as it
  is.  A non-numeric x is abs(x[!ina])'s error.

Memory (design section 8.5): each reserves its result before building it.
"""

import math

from . import mem
from .eval import PLAIN, NotSupported, RError
from .mathfn import NONNUM, _copy, _floats, _result_attrs, _round1, _round_like, _values
from .values import NULL, RList, RVector

NAN = float("nan")
INF = float("inf")
# (R's gamma is +0 at -170.56749727266123 (-0x1.55228f00a54c6p+7) and at every value tried below, even close to a pole,
# and -0x1.138bbd2bcd074p-1022 at the next double up, this one: rill-tests/math/test_8.R, gamma-zero-*)
GAMMA_ZERO_BELOW = float.fromhex("-0x1.55228f00a54c5p+7")
# (R's gamma is finite at 2.2474362225598545e-308 and Inf with a warning at the next double down: rill-tests/math/test_9.R,
# gamma-tiny-bracket.  Rill refuses from a little above that, both signs, and gives a finite value from here up: test_8.R,
# gamma-tiny-finite)
GAMMA_TINY = 2.25e-308
# (R's gamma is finite up to this and Inf from the next double, 171.614478871823: rill-tests/math/test_8.R,
# gamma-max-bracket; Python's is finite a little further)
GAMMA_MAX = 171.61447887182297


def _arg(args, formal):
    for name, v in args:
        if name == formal:
            return v
    return None


def _gamma1(e):
    """gamma of a value that isn't NA or NaN: (value, whether it is a new NaN)."""
    if e == INF:
        return INF, False
    if e == -INF or (e <= 0 and e == math.floor(e)):
        return NAN, True
    if e != 0 and abs(e) < GAMMA_TINY:
        # (R 4.5.3: gamma(2.2e-308) is Inf and gamma(-1e-310) -Inf, with a warning; not fitted)
        raise NotSupported("gamma() of a number nearer 0 than 2.25e-308 (R's 'value out of range')")
    if e > GAMMA_MAX:
        return INF, False
    if e < GAMMA_ZERO_BELOW:
        return 0.0, False
    if e == math.floor(e) and e <= 171:
        # (an integer's factorial, rounded once: R's for 1 to 28 and many above)
        return float(math.factorial(int(e) - 1)), False
    try:
        return math.gamma(e), False
    except OverflowError:
        return INF, False


def _gamma_values(sess, x, warn_call):
    with mem.reserve(len(x.data), "double", *_copy(x)):
        out, nan = [], False
        for e in _floats(x):
            if e is None or e != e:
                out.append(e)
            else:
                r, new = _gamma1(e)
                nan = nan or new
                out.append(r)
        if nan:
            sess.warn("NaNs produced", warn_call)
        return RVector("double", out, dict(x.attrs) if x.attrs else None)


def gamma(sess, call, args):
    if not args or args[0][1] is None:
        raise RError(NONNUM, call)
    return _gamma_values(sess, _values(args[0][1], call, "gamma"), call)


def factorial(sess, call, args):
    x = _arg(args, "x")
    if x is NULL:
        # (NULL + 1 is numeric(0), R 4.5.3)
        return RVector("double", [])
    if isinstance(x, RList) or (isinstance(x, RVector) and x.type == "character"):
        err = RError("non-numeric argument to binary operator", PLAIN)
        err.frames = ["factorial"]
        raise err
    if not isinstance(x, RVector) or x.type == "complex" or (x.attrs and "class" in x.attrs):
        raise NotSupported("factorial() of this kind of value")
    # (x + 1 and its gamma are both live at the end: each reserved, the first held while the second is made)
    with mem.reserve(len(x.data), "double", *_copy(x)):
        x1 = RVector("double", [None if e is None else e + 1.0 for e in _floats(x)], dict(x.attrs) if x.attrs else None)
        return _gamma_values(sess, x1, PLAIN)


# (choose takes n and k within 1e-9, relatively above 1, as integers: R's switch is between 5.0000000049999995 and
# 5.0000000050000004, and as tight at 1 to 1000: rill-tests/math/test_8.R, choose-tolerance-*)
def _near_int(v):
    return abs(v - round(v)) <= 1e-9 * max(1.0, abs(v))


def _product(n, k):
    r = n
    for j in range(2, k + 1):
        r *= (n - j + 1) / j
    return r


# (beyond this many factors Rill refuses. A limit of our own, for time: an exact binomial coefficient of n = 2^53 with so
# many takes a few seconds, 2 to 4 where it was measured, and the time grows faster than k. An n that is no integer has the
# same limit, though its product is quick)
COMB_MAX_K = 100000


def _choose1(n, k):
    """choose for one n and an integer k (a float): (value, whether it is a new NaN)."""
    if k < 0:
        return 0.0, False
    if k == 0:
        return 1.0, False
    if math.isinf(n):
        # (R multiplies out k < 30 factors: choose(Inf, 29) is Inf, choose(Inf, 30) NaN: test_8.R, choose-factors)
        return (_product(n, int(k)), False) if k < 30 else (NAN, True)
    if _near_int(n):
        # (R 4.5.3 takes an n within 1e-9 of an integer as that integer for its tests and for k = 1, but multiplies
        # by n itself and rounds the product: choose(30.00000001, 15) is 155117521, choose(5 + 1e-10, 1) is 5)
        r = float(round(n))
        if 0 <= r < k:
            return 0.0, False
        if r >= 0 and r - k < k:
            k = r - k
        if k <= 1:
            return (1.0 if k == 0 else r), False
        if k < 30:
            v = _product(n, int(k))
            return (float(round(v)) if math.isfinite(v) else v), False
        # (past 2^53 a double n has no integer neighbours, so the exact coefficient isn't what R's would be)
        if k > COMB_MAX_K or abs(r) > 2.0 ** 53:
            raise NotSupported("choose() of an n or k this large")
        ni, ki = int(r), int(k)
        c = math.comb(ni, ki) if ni >= 0 else (-1) ** ki * math.comb(ki - ni - 1, ki)
        try:
            return float(c), False
        except OverflowError:
            return (INF if c > 0 else -INF), False
    if k == 1:
        return n, False
    if k < 30:
        return _product(n, int(k)), False
    if k > COMB_MAX_K:
        raise NotSupported("choose() of a k this large")
    # (k >= 30 and n not an integer: the product, unless it passes the doubles on the way; then its factors summed as
    # logarithms, so that a finite result isn't lost: choose(1100.5, 1100) is 37.43686, R 4.5.3)
    v = _product(n, int(k))
    if math.isfinite(v):
        return v, False
    sign, total = 1.0, 0.0
    for j in range(1, int(k) + 1):
        t = (n - j + 1) / j
        if t == 0:
            return 0.0, False
        if t < 0:
            sign = -sign
        total += math.log(abs(t))
    try:
        return sign * math.exp(total), False
    except OverflowError:
        return sign * INF, False


def _numeric(x, call):
    if x is NULL or isinstance(x, RList) or (isinstance(x, RVector) and x.type == "character"):
        raise RError(NONNUM, call)
    if not isinstance(x, RVector) or x.type == "complex" or (x.attrs and "class" in x.attrs):
        raise NotSupported("choose() of this kind of value")
    return x


def choose(sess, call, args):
    n, k = _arg(args, "n"), _arg(args, "k")
    n, k = _numeric(n, call), _numeric(k, call)
    m = 0 if not n.data or not k.data else max(len(n.data), len(k.data))
    with mem.reserve(m, "double", *(_copy(n) + _copy(k))):
        ns, ks = _floats(n), _floats(k)
        out, nan = [], False
        for i in range(m):
            a, b = ns[i % len(ns)], ks[i % len(ks)]
            if a is None or b is None:
                out.append(None)
                continue
            if a != a or b != b:
                out.append(NAN)
                continue
            if not math.isinf(b) and not _near_int(b):
                r = round(b)
                rk = math.copysign(float(r), b) if r == 0 else float(r)
                sess.warn("'k' (%.2f) must be integer, rounded to %.0f" % (b, rk), call)
                b = rk
            elif not math.isinf(b):
                b = float(round(b))
            if b == INF:
                # (choose(5, Inf) is 0, choose(Inf, Inf) isn't observed)
                if math.isinf(a) or not _near_int(a) or a < 0:
                    raise NotSupported("choose() with an infinite k")
                out.append(0.0)
                continue
            r, new = _choose1(a, b)
            nan = nan or new
            out.append(r)
        if nan:
            sess.warn("NaNs produced", call)
        return RVector("double", out, _result_attrs(m, n, k))


_round = _round_like("round", 0, _round1)


def zapsmall(sess, call, args):
    from .factors import is_factor
    from .frames import is_df
    x = _arg(args, "x")
    digits = _arg(args, "digits")
    for name in ("mFUN", "min.d"):
        if _arg(args, name) is not None:
            raise NotSupported("zapsmall() with %s" % name)
    if x is NULL or (isinstance(x, (RList, RVector)) and not x.data and not x.attrs):
        # (R 4.5.3: nothing to round, zapsmall(NULL) is NULL)
        return x
    parts = x.data if isinstance(x, RList) and (is_df(x) or not (x.attrs and "class" in x.attrs)) else [x]
    text = [c for c in parts if isinstance(c, RVector) and (c.type == "character" or is_factor(c))]
    if text and all(isinstance(c, RVector) and all(e is None or e != e for e in c.data) for c in parts):
        # (nothing to round: zapsmall-of-missing-text)
        return x
    if text and is_df(x):
        # (zapsmall-of-a-frame-of-text)
        err = RError(NONNUM, PLAIN)
        err.frames = ["zapsmall", "mFUN"]
        raise err
    if isinstance(x, RList) and x.attrs and "class" in x.attrs:
        raise NotSupported("zapsmall() of this kind of value")
    if isinstance(x, RList) or (isinstance(x, RVector) and x.type == "character"):
        err = RError(NONNUM, PLAIN)
        err.frames = ["zapsmall", "mFUN"]
        raise err
    if not isinstance(x, RVector) or x.type == "complex" or (x.attrs and "class" in x.attrs):
        raise NotSupported("zapsmall() of this kind of value")
    if digits is None:
        d = float(sess.options["digits"])
    else:
        if not (isinstance(digits, RVector) and digits.type in ("integer", "double", "logical") and len(digits.data) == 1
                and digits.data[0] is not None and not digits.attrs):
            raise NotSupported("zapsmall() with this digits")
        d = float(digits.data[0])
        if d != d or math.isinf(d):
            raise NotSupported("zapsmall() with this digits")
    with mem.reserve(0, "double", *_copy(x)):
        mx = max((abs(e) for e in _floats(x) if e is not None and e == e), default=None)
    if mx is None:
        return x
    if math.isinf(mx):
        # (rill-tests/math/test_33.R)
        d = 0.0
    elif mx > 0:
        # (no ceiling: R 4.5.3's zapsmall(c(2, 1e-7)) keeps 1e-07, digits 7 - log10(2) rounding to 7)
        d = max(0.0, d - math.log10(mx))
    return _round(sess, call, [("x", x), ("digits", RVector("double", [d]))])


ENTRIES = {"gamma": gamma, "factorial": factorial, "choose": choose, "zapsmall": zapsmall}
