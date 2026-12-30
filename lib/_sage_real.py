"""Real and complex numbers of any precision, as in Sage: RealField(prec),
ComplexField(prec), and numerical approximation of symbolic expressions to
any number of digits: N(pi, digits=50).

A number is m * 2^e with m an integer of exactly prec bits (or 0), rounded
correctly (to nearest with ties to even, up, down or toward zero) after
each arithmetic operation.  The elementary functions and the constants pi,
e, log 2, Euler's gamma and Catalan's constant are computed in fixed point
with guard bits by Taylor series after argument reduction.  Printed as
Sage prints them: max(2, floor((prec - 1) log10 2)) significant digits."""

import math
import operator as _operator
import sys as _sys
from fractions import Fraction as _F

_LOG10_2 = 0.30102999566398119521
_LOG2_10 = 3.32192809488736234787


def _sa():
    import sage_all
    return sage_all


def digits_to_prec(d):
    """The precision Sage uses for d decimal digits: ceil((d + 1) log2 10).

    EXAMPLES::

        sage: from _sage_real import digits_to_prec  # sagebrush only
        sage: digits_to_prec(15), digits_to_prec(50)  # sagebrush only
        (54, 170)
    """
    # (a fractional d is not truncated, as Sage: 15.9 digits are 57 bits;
    # d is read as a real number, an int subclass by its value)
    x = (_real_double(d) + 1) * _LOG2_10
    return int(math.ceil(x - 1e-12))


def _asked_prec(prec, digits):
    """The precision x.n(prec, digits) asks for, in bits: prec when it is given, whatever digits says, as in Sage;
    None for neither."""
    return prec if prec is not None or digits is None else digits_to_prec(digits)


# ------------------------------------------------------------------ rounding

_RND = ("RNDN", "RNDZ", "RNDU", "RNDD", "RNDA")
_DEC_RND = {"RNDN": "N", "RNDU": "U", "RNDD": "D", "RNDZ": "D", "RNDA": "U"}


def _round_q(n, d, prec, rnd="RNDN", shift=0):
    """(m, e): the rational n/d * 2^shift (d > 0) rounded to prec bits."""
    if n == 0:
        return 0, 0
    # (plain ints: an int subclass with fixed-width arithmetic of its own, a
    # NumPy integer scalar, wraps the shifts below and never leaves the
    # loop, #15491: np.int64(1) + RealField(80)(0) hung)
    if type(n) is not int and isinstance(n, int):
        n = int.__index__(n)
    if type(d) is not int and isinstance(d, int):
        d = int.__index__(d)
    neg = n < 0
    a = abs(n)
    e = a.bit_length() - d.bit_length() - prec
    while True:
        if e >= 0:
            D = d << e
            q, r = divmod(a, D)
        else:
            D = d
            q, r = divmod(a << -e, d)
        if q >= (1 << prec):
            e += 1
            continue
        if q < (1 << (prec - 1)):
            e -= 1
            continue
        break
    if r:
        if rnd == "RNDN":
            c = 2 * r - D
            if c > 0 or (c == 0 and q & 1):
                q += 1
        elif rnd == "RNDU":
            if not neg:
                q += 1
        elif rnd == "RNDD":
            if neg:
                q += 1
        elif rnd == "RNDA":
            q += 1
    if q == (1 << prec):
        q >>= 1
        e += 1
    if e + shift + prec < _EMIN:
        # below the exponent range: decided on the exact value (the rounded
        # one has lost its sticky bit: an exact u/2 (1 + 2^-100) rounds to
        # the smallest number u, not to 0)
        return _underflow(neg, a, d, shift, rnd, prec)
    return (-q if neg else q), e + shift


def _underflow(neg, a, d, shift, rnd, prec):
    """The rounding of the nonzero (-1)^neg a/d 2^shift, whose rounding with
    an unbounded exponent falls below 2^(EMIN - 1) (MPFR's documented
    rule): 0 or the smallest number u = 2^(EMIN - 1), by the rounding mode;
    to nearest, u when |x| > u/2 and 0 when |x| <= u/2 (a tie to even 0)."""
    if rnd == "RNDN":
        # a 2^shift / d > 2^(EMIN - 2)  <=>  a 2^shift > d 2^(EMIN - 2)
        up = _cmp_dyadic(a, shift, d, _EMIN - 2, 1) > 0
    else:
        up = rnd == "RNDA" or (rnd == "RNDU" and not neg) or (rnd == "RNDD" and neg)
    if up:
        # (u with a mantissa of prec bits, as every other number's: #15563)
        return (-1 if neg else 1) << (prec - 1), _EMIN - prec
    # (a zero keeps the sign: RealNumberMP reads -0 from this exponent)
    return 0, (_NEGZ_E if neg else 0)


def _round_int(m, e, prec, rnd="RNDN"):
    """(m, e) with m any integer, rounded to prec bits."""
    if m == 0:
        return 0, 0
    b = abs(m).bit_length()
    if b <= prec:
        s = prec - b
        if e - s + prec < _EMIN:
            return _underflow(m < 0, abs(m), 1, e, rnd, prec)
        return m << s, e - s
    return _round_q(m, 1, prec, rnd, e)


# ------------------------------------------------------------------ exponent range
# As MPFR (Sage's RealField): x = f 2^E with 1/2 <= |f| < 1 and
# EMIN <= E <= EMAX; beyond, a result overflows to infinity or underflows
# to zero (or the largest/smallest number, by the rounding mode).
_EMAX = (1 << 62) - 1
_EMIN = 1 - (1 << 62)
# The exact rational value (and so the exact integer part) is formed only
# for binary exponents up to this size: beyond, _q() raises
# NotImplementedError instead of building a multi-megabyte integer.
_EXACT_BITS = 1 << 20
class _NegZeroMark:
    """The "exponent" _underflow gives a zero rounded from a negative
    number, for RealNumberMP to make it -0: an object, not a number, so no
    exponent arithmetic (a shift) can produce it, CORR-2E2-1."""
    __slots__ = ()


_NEGZ_E = _NegZeroMark()


def _rational_bits(q):
    """Admit the numerator, divisor and workspace for scaled division."""
    from _capacity import heap_figure
    bits = q.numerator.bit_length() + q.denominator.bit_length()
    need = 48 * ((bits + 7) // 8)
    allowance = heap_figure() // 4
    if need > allowance:
        from _memguard import memory_guard
        raise memory_guard("Rounding a rational", need, allowance, "one conversion")


def _range(R, m, e):
    """(m, e, special) for the rounded m 2^e (m != 0) in R's exponent range."""
    E = e + abs(m).bit_length()
    if _EMIN <= E <= _EMAX:
        return m, e, None
    p, rnd, neg = R._prec, R._rnd, m < 0
    if E > _EMAX:
        away = rnd in ("RNDN", "RNDA") or (rnd == "RNDU" and not neg) or (rnd == "RNDD" and neg)
        if away:
            return 0, 0, "-inf" if neg else "+inf"
        top = (1 << p) - 1
        return (-top if neg else top), _EMAX - p, None
    # underflow: 0 or the smallest number 2^(EMIN - 1)
    if rnd == "RNDN":
        # nearest: above half the smallest number (2^(EMIN - 2)) rounds up
        up = E == _EMIN - 1 and abs(m) & (abs(m) - 1) != 0
    else:
        up = rnd == "RNDA" or (rnd == "RNDU" and not neg) or (rnd == "RNDD" and neg)
    if up:
        return (-1 if neg else 1) << (p - 1), _EMIN - p, None
    return 0, 0, None


def _bound(v, s, W, up):
    """v 2^s (v > 0) cut to W bits: rounded down, or up."""
    k = v.bit_length() - W
    if k <= 0:
        return v, s
    q = v >> k
    if up and (q << k) != v:
        q += 1
    return q, s + k


def _ipow(a, N, W, up):
    """(v, s) with v 2^s a lower (up: an upper) bound for a^N, a > 0, N >= 0,
    by binary powering cut to W bits after each product."""
    rv, rs = 1, 0
    bv, bs = _bound(a, 0, W, up)
    while N:
        if N & 1:
            rv, rs = _bound(rv * bv, rs + bs, W, up)
        N >>= 1
        if N:
            bv, bs = _bound(bv * bv, bs + bs, W, up)
    return rv, rs


def _pow_round(m, e, n, prec, rnd):
    """(m 2^e)^n (m != 0, n != 0 an integer) correctly rounded to prec bits.
    The exact power is bracketed by binary powering cut down and up to W
    bits; when both ends round alike that is the result, else W doubles.
    This ends: the power of the odd part of m either fits in W bits (no
    cut, the ends agree) or is odd with more than prec + 1 significant
    bits, so not a rounding boundary."""
    neg = m < 0 and n % 2 == 1
    a = abs(m)
    t = (a & -a).bit_length() - 1
    a >>= t
    e += t
    N = abs(n)
    sgn = -1 if neg else 1
    if a == 1:
        return _round_int(sgn, e * n, prec, rnd)
    W = prec + 2 * N.bit_length() + 20
    while True:
        lo, slo = _ipow(a, N, W, False)
        hi, shi = _ipow(a, N, W, True)
        if n > 0:
            r1 = _round_int(sgn * lo, slo + e * n, prec, rnd)
            r2 = _round_int(sgn * hi, shi + e * n, prec, rnd)
        else:
            # 1/a^N lies between 1/hi and 1/lo
            r1 = _round_q(sgn, hi, prec, rnd, e * n - shi)
            r2 = _round_q(sgn, lo, prec, rnd, e * n - slo)
        if r1 == r2:
            return r1
        W *= 2


# log2(10) lies strictly between these (3.32192809488736234...)
_LOG2_10_LO = _F(3321928094887362, 10 ** 15)
_LOG2_10_HI = _F(3321928094887363, 10 ** 15)


# 1/ln(2) lies strictly between these (1.44269504088896340...)
_INV_LN2_LO = _F(14426950408889634, 10 ** 16)
_INV_LN2_HI = _F(14426950408889635, 10 ** 16)


def _log2_bounds(m, e):
    """Rational lo <= log2(m 2^e) <= hi (m > 0), from m's bits alone.  With
    m 2^e = 2^k y, y in [1, 2) and d = y - 1: d/(1 + d) <= ln y <= d; the
    same around y/2 in [1/2, 1) (d' = y/2 - 1 < 0) is tight when y is near
    2, so the two brackets intersect to one that excludes 0 for every m 2^e
    other than a power of 2 (1.5 or 0.75: where bit lengths alone give
    [0, 1] or [-1, 0])."""
    b = m.bit_length()
    k = e + b - 1
    y = _F(m, 1 << (b - 1))
    if y == 1:
        return _F(k), _F(k)
    d = y - 1
    lo1, hi1 = k + d / y * _INV_LN2_LO, k + d * _INV_LN2_HI
    d2 = y / 2 - 1
    # (ln of y/2 is negative: the smaller magnitude d2/(1 + d2) ... d2,
    # each scaled by the bound on 1/ln 2 that keeps it a bound)
    lo2, hi2 = k + 1 + d2 / (1 + d2) * _INV_LN2_HI, k + 1 + d2 * _INV_LN2_LO
    return max(lo1, lo2), min(hi1, hi2)


def _beyond(lo, hi, neg):
    """(m, e) past the exponent range when lo <= log2|x| <= hi puts x past
    it for certain (|x| >= 2^EMAX: overflow; |x| < 2^(EMIN - 2): below half
    the smallest number), for RealNumberMP to round by its mode; else None.
    lo and hi are integers or Fractions, from bit lengths: no power is
    formed."""
    if lo >= _EMAX:
        return (-1 if neg else 1), _EMAX + 8
    if hi < _EMIN - 2:
        return (-1 if neg else 1), _EMIN - 8
    return None


def _round_dec(M, E, prec, rnd):
    """(m, e): M 10^E (M != 0) correctly rounded to prec bits, with the
    exponent range decided on that final value (never on a separately
    computed 10^E: 10^200 x 10^-(E + 200) is in range when 10^-E is not).
    M 10^E = M 5^E 2^E: the 2^E is an exact shift and 5^|E| is bracketed by
    binary powering cut to W bits, as in _pow_round.  This ends: for E < 0
    the 5s of M are cancelled first, so the value is either exact (dyadic)
    or not dyadic, never a rounding boundary; for E > 0 it is an integer
    whose odd part, M's times 5^E, is exact once W holds it.  A value past
    the exponent range for certain is decided first, from bit lengths and
    bounds on log2(10): then |E| < 2^62 and 5^|E| is never formed for it."""
    b = abs(M).bit_length()
    t = _beyond(b - 1 + min(E * _LOG2_10_LO, E * _LOG2_10_HI), b + max(E * _LOG2_10_LO, E * _LOG2_10_HI), M < 0)
    if t is not None:
        return t
    if E < 0:
        N = -E
        while N and M % 5 == 0:
            M //= 5
            N -= 1
        if N == 0:
            return _round_int(M, E, prec, rnd)
    else:
        N = E
    W = prec + 2 * N.bit_length() + 20
    while True:
        lo, slo = _ipow(5, N, W, False)
        hi, shi = _ipow(5, N, W, True)
        if E >= 0:
            r1 = _round_int(M * lo, slo + E, prec, rnd)
            r2 = _round_int(M * hi, shi + E, prec, rnd)
        else:
            # M / 5^N lies between M/hi and M/lo
            r1 = _round_q(M, hi, prec, rnd, E - shi)
            r2 = _round_q(M, lo, prec, rnd, E - slo)
        if r1 == r2:
            return r1
        W *= 2


def _dround(v, rnd, neg):
    """The decimal mantissa rounding of _format: v >= 0 a Fraction."""
    N = math.floor(v)
    r = v - N
    if rnd == "N":
        if r > _F(1, 2) or (r == _F(1, 2) and N % 2):
            N += 1
    elif r and ((rnd == "U") != neg):
        N += 1
    return N


_L10 = []


def _log10_2():
    """log10(2) as a Fraction to about 200 bits (error < 2^-190)."""
    if not _L10:
        R = RealField(240)
        _L10.append((R(2).log() / R(10).log())._q())
    return _L10[0]


def _format_big(m, e, D, no_sci=None, rnd="N"):
    """_format(m 2^e, D, no_sci, rnd) without forming the exact rational
    (for huge binary exponents): the decimal exponent and the D digits are
    found from intervals for m 2^e 10^k, 10^|k| bracketed by binary
    powering, refined until both ends give the same digits (they do: such
    a number is not a decimal rounding boundary, see the comments)."""
    neg = m < 0
    a = abs(m)
    # E: 10^E <= a 2^e < 10^(E+1), first estimated (within 1 or so)
    t = max(0, a.bit_length() - 53)
    le = e * _log10_2()
    ip = math.floor(le)
    E = ip + math.floor(float(le - ip) + math.log10(a >> t) + t * _LOG10_2)
    W = 4 * D + 64
    lo10, hi10 = _F(10) ** (D - 1), _F(10) ** D
    while True:
        k = D - 1 - E
        K = abs(k)
        pl, sl = _ipow(10, K, W, False)
        ph, sh = _ipow(10, K, W, True)
        if k >= 0:
            vl = _F(a * pl) * _F(2) ** (e + sl)
            vh = _F(a * ph) * _F(2) ** (e + sh)
        else:
            vl = _F(a, ph) * _F(2) ** (e - sh)
            vh = _F(a, pl) * _F(2) ** (e - sl)
        if vh < lo10:
            E -= 1
            continue
        if vl >= hi10:
            E += 1
            continue
        if vl >= lo10 and vh < hi10:
            Nl, Nh = _dround(vl, rnd, neg), _dround(vh, rnd, neg)
            if Nl == Nh:
                N, E2 = Nl, E
                if N >= 10 ** D:
                    N //= 10
                    E2 += 1
                return _layout(N, E2, D, neg, no_sci)
        W *= 2


def _use_sci(no_sci, E):
    # (str()'s no_sci, as Sage reads it: None or True, scientific notation
    # for a decimal exponent of 6 or more, or -6 or less; another true value
    # (1, 2), never; a false one (False, 0), always)
    if no_sci is None or no_sci is True:
        return E >= 6 or E <= -6
    return not no_sci


def _layout(N, E, D, neg, no_sci):
    """The digits N (D of them) of a number with decimal exponent E, laid
    out as Sage prints a RealNumber."""
    s = str(N)
    sign = "-" if neg else ""
    if _use_sci(no_sci, E):
        return sign + s[0] + "." + s[1:] + "e" + str(E)
    if E >= 0:
        if E + 1 >= D:
            return sign + s + _zeros(E + 1 - D) + "."
        return sign + s[:E + 1] + "." + s[E + 1:]
    return sign + "0." + _zeros(-E - 1) + s


def _cmp_special(s1, s2):
    """The sign of x1 - x2 where s1, s2 are "+inf", "-inf", "nan", or None
    for a finite number (two finite numbers do not come here)."""
    if s1 == "nan" or s2 == "nan":
        return "nan"
    rank = {"-inf": -1, None: 0, "+inf": 1}
    a, b = rank[s1], rank[s2]
    return (a > b) - (a < b)


def _special_op(a, b, op, R):
    """a op b when a or b is an infinity or NaN (IEEE rules, by signs: a
    finite operand counts only by its sign, however large)."""
    def sgn(x):
        if x._special:
            return {"+inf": 1, "-inf": -1}.get(x._special)
        return (x._m > 0) - (x._m < 0)

    def inf(sign):
        return RealNumberMP(R, 0, 0, "+inf" if sign > 0 else "-inf")

    nan = RealNumberMP(R, 0, 0, "nan")
    if a._special == "nan" or b._special == "nan":
        return nan
    sa, sb = sgn(a), sgn(b)
    if op in "+-":
        if op == "-":
            sb = -sb
            bs = {"+inf": "-inf", "-inf": "+inf"}.get(b._special)
        else:
            bs = b._special
        if a._special and bs:
            return inf(sa) if sa == sb else nan
        return inf(sa) if a._special else inf(sb)
    if op == "*":
        if sa == 0 or sb == 0:
            return nan
        return inf(sa * sb)
    # division
    if a._special and b._special:
        return nan
    # (an infinity over a finite number, or a finite one over an infinity:
    # the sign is the product of the signs, a zero's included)
    neg = a._signbit() != b._signbit()
    if a._special:
        return inf(-1 if neg else 1)
    return RealNumberMP(R, 0, 0, None, neg)


def _cmp_dyadic(m1, e1, n2, e2, d2):
    """The sign of m1 2^e1 - n2 2^e2 / d2 (d2 > 0), without forming large
    powers of 2: by the binary magnitudes first."""
    s1 = (m1 > 0) - (m1 < 0)
    s2 = (n2 > 0) - (n2 < 0)
    if s1 != s2 or s1 == 0:
        return (s1 > s2) - (s1 < s2)
    a, b = abs(m1), abs(n2)
    # |x1| in [2^(E1-1), 2^E1); |x2| in (2^(E2-2), 2^E2)
    E1 = e1 + a.bit_length()
    E2 = e2 + b.bit_length() - d2.bit_length() + 1
    if E1 > E2 + 1:
        return s1
    if E2 > E1 + 2:
        return -s1
    # comparable sizes: a 2^e1 d2 vs b 2^e2, shifts bounded by the lengths
    x, y = a * d2, b
    k = e1 - e2
    if k >= 0:
        x <<= k
    else:
        y <<= -k
    c = (x > y) - (x < y)
    return c * s1


def _nudge(R, m, e, d):
    """m 2^e (exact in R, m != 0) moved by a nonzero amount far below its
    last place, upward (d = 1) or downward (d = -1), rounded in R's
    direction: m 2^e itself to nearest, else it or its neighbour."""
    p, rnd = R._prec, R._rnd
    b = abs(m).bit_length()
    m, e = m << (p - b), e - (p - b)
    pos = m > 0
    if rnd == "RNDN":
        move = 0
    elif rnd == "RNDU":
        move = 1 if d > 0 else 0
    elif rnd == "RNDD":
        move = -1 if d < 0 else 0
    elif rnd == "RNDZ":
        move = d if (d < 0) == pos else 0
    else:
        move = d if (d > 0) == pos else 0
    if move:
        top = 1 << (p - 1)
        if move < 0 and m == top:
            m, e = (1 << p) - 1, e - 1
        elif move > 0 and m == -top:
            m, e = -((1 << p) - 1), e - 1
        else:
            m += move
            if abs(m) == 1 << p:
                m, e = m >> 1, e + 1
    return RealNumberMP(R, m, e)


# the small-argument behaviour f(x) = x (1 + c x^2 + ...) of odd functions,
# the sign of c; and f(x) = 1 + c x^2 + ... for cos, cosh
_ODD = {"sin": -1, "tan": 1, "arctan": -1, "arcsin": 1, "sinh": 1, "tanh": -1, "arcsinh": -1, "arctanh": 1}
_EVEN = {"cos": -1, "cosh": 1}
# (and of f(x) = x + c x^2 + ...)
_NEAR = {"expm1": 1, "log1p": -1}


def _exp_big(x, R, shift=0, sign=1, delta_bits=None):
    """sign 2^shift exp(x) for 512 <= |x| < 2^63 (x a finite RealNumberMP),
    correctly rounded in R: exp(x) = 2^k exp(r), k = floor(x / log 2) and
    r = x - k log 2 in [0, log 2), in a field of p + bits(k) + G bits (so
    the error of r is below 2^-(p + G - 8)); the value is accepted when both
    ends of its error interval round alike, else G doubles.  delta_bits:
    a further relative perturbation below 2^-delta_bits allowed for (sinh
    and cosh drop exp(-|x|))."""
    p = R._prec
    G = 64
    while True:
        F = RealField(p + 2 * abs(x._e + abs(x._m).bit_length()) + G)
        X = F(x)
        L2 = F(2).log()
        k = (X / L2).floor()
        r = X - F(k) * L2
        y = r.exp()
        m, e = y._m, y._e
        # relative error below 2^-(p + G/2)
        g = p + G // 2
        if delta_bits is not None:
            g = min(g, delta_bits - 2)
        t = abs(m) >> g
        lo = _round_int(sign * (abs(m) - t - 1), e + int(k) + shift, p, R._rnd)
        hi = _round_int(sign * (abs(m) + t + 1), e + int(k) + shift, p, R._rnd)
        if lo == hi:
            return RealNumberMP(R, lo[0], lo[1])
        G *= 2


def _exact_log(x, b):
    """k when the positive finite x is exactly b^k, b an integer >= 2 or
    the reciprocal 1/c of one (or a real equal to one of these), else None
    (an exact result is a rounding boundary that a checked evaluation
    cannot settle in the directed modes: log(2^-100, 1/2) is 100)."""
    try:
        q = (None if b._special else b._q()) if isinstance(b, RealNumberMP) else _F(b)
    except (TypeError, ValueError, NotImplementedError, OverflowError):
        q = None
    if q is not None and q > 0 and q.numerator == 1 and q.denominator >= 2:
        k = _exact_log(x, q.denominator)
        return None if k is None else -k
    try:
        if isinstance(b, RealNumberMP):
            if b._special or not b.is_integer():
                return None
            b = int(b)
        b = int(b) if _F(b).denominator == 1 else None
    except (TypeError, ValueError):
        return None
    if b is None or b < 2:
        return None
    m, e = x._m, x._e
    t = (m & -m).bit_length() - 1
    m >>= t
    e += t
    j = (b & -b).bit_length() - 1
    o = b >> j
    if m == 1:
        # x = 2^e: b must be a power of 2
        if o != 1 or j == 0 or e % j:
            return None
        return e // j
    if o == 1 or e < 0:
        return None
    k = max(1, round(math.log(m) / math.log(o)))
    for kk in (k - 1, k, k + 1):
        if kk >= 1 and o ** kk == m and j * kk == e:
            return kk
    return None


def _ziv_eval(R, fn, extra=40, limit=None, overflow=False, exact=None):
    """fn(F), F = RealField(p + extra), rounded in R.  fn must return the
    value within 2^8 units in the last place of F (relative), and the value
    must not be a rounding boundary of R; both ends of that interval must
    round alike, else extra doubles.

    limit: past that many extra bits the interval still holds a rounding
    boundary c = cm 2^ce (the value's nearest (p + 1)-bit number):
    exact(cm, ce) tells whether the value is exactly c (True: c is rounded,
    the correct rounding), is not (False: the extra bits keep doubling, up
    to _ZIV_CAP(p, limit), as the value is then not a boundary), or cannot
    be told within its budget (None): NotImplementedError, never an
    unproved rounding.  (c stays a pair: 2^ce is never formed.)"""
    p = R._prec
    checked = False
    if p + extra == 53:
        extra += 1  # (RealField(53) is RR, whose elements have no _special, _m and _e)
    while True:
        v = fn(RealField(p + extra))
        if overflow and v._special in ("+inf", "-inf"):
            # (overflow=True: fn's value is finite, so an infinity is the
            # working field's overflow; its threshold is above this field's,
            # so the value is beyond this range too, rounded in this field's
            # direction.  Otherwise an infinity is a true one: log(2, 1).
            # Callers: tiny gamma and log_gamma (finite for finite x > 0)
            # opt in; log(x, b) (|log x / log b| < 2^(62 + p) for b != 1)
            # and arctan (|value| < pi/2) cannot overflow and stay out.)
            return RealNumberMP(R, 1 if v._special == "+inf" else -1, _EMAX + 8)
        if v._special or not v._m:
            return R(v)
        m, e = v._m, v._e
        # 2^8 units of F's last place, in units of m's last bit
        B = abs(m).bit_length()
        k = B - (p + extra)
        t = (256 << k) if k >= 0 else max(1, 256 >> -k) + 1
        sgn = 1 if m > 0 else -1
        lo = _round_int(m - sgn * t, e, p, R._rnd)
        hi = _round_int(m + sgn * t, e, p, R._rnd)
        if lo == hi:
            return RealNumberMP(R, lo[0], lo[1])
        if limit is not None and extra > limit:
            if not checked:
                checked = True
                cm, ce = _round_int(v._m, v._e, p + 1, "RNDN")
                t = exact(cm, ce) if exact is not None else None
                if t:
                    return RealNumberMP(R, *_round_int(cm, ce, p, R._rnd))
                if t is None:
                    raise NotImplementedError("the correct rounding of this value to %d bits is not decided within %d extra bits (it may be a rounding boundary) in sagebrush yet" % (p, extra))
            if extra > _ZIV_CAP(p, limit):
                raise NotImplementedError("the correct rounding of this value to %d bits is not decided within %d extra bits in sagebrush yet" % (p, extra))
        extra *= 2


def _ZIV_CAP(p, limit):
    """The most extra bits _ziv_eval spends on a value shown not to be a
    rounding boundary (one that close to a boundary needs about p more
    bits: the root of 1 + 3 2^(1-p) to p = 8192 bits needs 2p)."""
    return max(16 * limit, 8 * p)


def _odd2(n, d=1, s=0):
    """(N, D, t) with n/d 2^s = N/D 2^t, N and D odd and coprime (n, d >
    0 integers)."""
    g = math.gcd(n, d)
    n, d = n // g, d // g
    a, b = (n & -n).bit_length() - 1, (d & -d).bit_length() - 1
    return n >> a, d >> b, s + a - b


def _iroot(n, k):
    """The integer k-th root of n >= 1, rounded down (Newton's method from
    above)."""
    if k == 1:
        return n
    x = 1 << -(-n.bit_length() // k)
    while True:
        y = ((k - 1) * x + n // x ** (k - 1)) // k
        if y >= x:
            return x
        x = y


def _ipow_eq(A, m1, B, m2):
    """Whether A^m1 == B^m2, for odd A, B >= 1 and coprime m1, m2 >= 1:
    exactly when A = C^m2 and B = C^m1 for an integer C, so only roots no
    larger than A and B are formed (C >= 3 when A > 1, so m2 < bitlen(A))."""
    if A == 1 or B == 1:
        return A == B
    if m2 >= A.bit_length() or m1 >= B.bit_length():
        return False
    C = _iroot(A, m2)
    if C ** m2 != A or (C.bit_length() - 1) * m1 >= B.bit_length():
        return False
    return C ** m1 == B


def _pow_eq(a, n1, b, n2):
    """Whether a^n1 == b^n2, exactly, for positive rationals a, b given as
    _odd2 triples (N, D, t) and integers n1 > 0, n2 of any size: the odd
    numerators and denominators and the powers of 2 must agree separately
    (unique factorization), and an equality of odd powers is decided by
    integer roots no larger than the operands (no float, no power formed)."""
    if n2 < 0:
        b, n2 = (b[1], b[0], -b[2]), -n2
    if n2 == 0:
        return a == (1, 1, 0)
    if a[2] * n1 != b[2] * n2:
        return False
    g = math.gcd(n1, n2)
    m1, m2 = n1 // g, n2 // g
    return _ipow_eq(a[0], m1, b[0], m2) and _ipow_eq(a[1], m1, b[1], m2)


def _dyadic_ratio(m, e):
    """(n, d) with m 2^e = n/d (m != 0), or None when |e| (after m's
    trailing zeros) exceeds _EXACT_BITS: an exponent of that size is not
    formed as an integer."""
    t = (abs(m) & -abs(m)).bit_length() - 1
    m, e = m >> t, e + t
    if abs(e) > _EXACT_BITS:
        return None
    return (m << e, 1) if e >= 0 else (m, 1 << -e)


def _huge(m, e):
    """Whether m 2^e is too large or small to handle by its exact rational
    value comfortably (formatting, comparison, hashing take other paths)."""
    return abs(e) > 4096


# ------------------------------------------------------------------ format()
# format(x, spec) as Sage gives it: the printed decimal digits formatted by
# Python's documented format-spec rules for Decimal (no float: a 100-bit
# 1/3 with '.30f' is 0.333...330, 2^2000 with '.3e' is 1.148e+602).
# Checked against CPython's Decimal on 60000 random specs.
import re as _re

# A printed number's exponent as LaTeX writes it, as Sage's latex() does for
# every real and complex type and for Python floats: 2.5e-7 is
# 2.5 \times 10^{-7}, 1.5e+20 is 1.5 \times 10^{20} (a "+" dropped, the
# digits as printed: RDF's 2.5e-07 keeps its 07); NaN and infinity have none
_SCI_EXP = _re.compile(r"(\d)e([+-]?)(\d+)")


def _sci_latex(s):
    return _SCI_EXP.sub(lambda m: "%s \\times 10^{%s%s}" % (m.group(1), "-" if m.group(2) == "-" else "", m.group(3)), s)


_SPEC = _re.compile(r"\A(?:(?P<fill>.)?(?P<align>[<>=^]))?(?P<sign>[-+ ])?(?P<alt>#)?(?P<zero>0)?(?P<width>\d+)?(?P<grouping>[,_])?(?:\.(?P<precision>\d+))?(?P<type>[eEfFgG%])?\Z", _re.S)

_Z_FLAG = _re.compile(r"((?:.?[<>=^])?[-+ ]?)z")


def _dec_parse(s):
    """(negative, digits, exponent) of a decimal string: the value is
    (-1)^negative int(digits) 10^exponent (digits without leading zeros)."""
    s = s.strip()
    neg = s.startswith("-")
    s = s.lstrip("+-")
    mant, _, ex = s.lower().partition("e")
    ex = int(ex) if ex else 0
    ip, _, fp = mant.partition(".")
    digits = (ip + fp).lstrip("0") or "0"
    return neg, digits, ex - len(fp)


def _zeros(n):
    """n zeros, for a fixed-point string (Sage too raises MemoryError for
    2^(2^40) with '.30f')."""
    if n > 10 ** 7:
        raise MemoryError("a fixed-point string of more than 10^7 digits")
    return "0" * n


def _dec_round(digits, exp, q):
    """int(digits) 10^exp rounded half to even to a multiple of 10^q:
    (digits, q), digits without leading zeros ('0' for zero)."""
    if exp >= q:
        return (digits + _zeros(exp - q)).lstrip("0") or "0", q
    cut = q - exp
    if cut > len(digits):
        return "0", q
    head, tail = digits[:len(digits) - cut], digits[len(digits) - cut:]
    n = int(head) if head else 0
    half = "5" + "0" * (len(tail) - 1)
    if tail > half or (tail == half and n % 2):
        n += 1
    return str(n), q


def _fixed(d, k):
    """The digits d times 10^k in fixed point (no exponent)."""
    if k >= 0:
        return (d + _zeros(k)) if d != "0" else "0"
    n = -k
    if len(d) <= n:
        d = _zeros(n - len(d) + 1) + d
    return d[:-n] + "." + d[-n:]


def _sci(d, top, e_char, alt):
    """The digits d (d[0] nonzero unless zero) as d[0].d[1:] e top."""
    mant = d[0] + ("." + d[1:] if len(d) > 1 else ("." if alt else ""))
    return mant + e_char + ("%+d" % top)


def _fmt_e(digits, exp, prec, e_char, alt):
    if digits == "0":
        if prec is None:
            return _sci("0", exp, e_char, alt)
        return _sci(_zeros(prec + 1), exp + prec, e_char, alt)
    top = exp + len(digits) - 1
    if prec is None:
        return _sci(digits, top, e_char, alt)
    d, _ = _dec_round(digits, exp, top - prec)
    if len(d) > prec + 1:
        top += 1
        d, _ = _dec_round(digits, exp, top - prec)
    return _sci(d, top, e_char, alt)


def _fmt_f(digits, exp, prec, alt):
    if prec is None:
        s = _fixed(digits, exp) if exp < 0 else (digits + _zeros(exp) if digits != "0" else "0")
    else:
        d, k = _dec_round(digits, exp, -prec)
        s = _fixed(d, k)
    if alt and "." not in s:
        s += "."
    return s


def _fmt_g(digits, exp, prec, e_char, alt):
    """'g' (and no type): with a precision p, a value of more than p digits
    is rounded to p significant digits (fewer are kept as they are, and
    trailing zeros stay); then Decimal's to-scientific-string rule: fixed
    point when the exponent is <= 0 and the adjusted exponent >= -6."""
    d, k = digits, exp
    if prec is not None and digits != "0":
        p = max(prec, 1)
        if len(d) > p:
            top = exp + len(digits) - 1
            d, k = _dec_round(digits, exp, top - (p - 1))
            if len(d) > p:
                d, k = _dec_round(digits, exp, top + 1 - (p - 1))
    X = k + len(d) - 1
    if k <= 0 and X >= -6:
        s = _fixed(d, k)
        if alt and "." not in s:
            s += "."
        return s
    return _sci(d, X, e_char, alt)


def _dec_format(neg, digits, exp, spec):
    """format(Decimal((neg, digits, exp)), spec) for the presentation types
    e, E, f, F, g, G, % and none, with fill, align, sign, #, 0, width,
    grouping and precision."""
    m = _SPEC.match(spec)
    if m is None:
        raise ValueError("invalid format specifier %r" % spec)
    t = m.group("type")
    prec = m.group("precision")
    prec = int(prec) if prec is not None else None
    alt = bool(m.group("alt"))
    if t in ("e", "E"):
        body = _fmt_e(digits, exp, prec, t, alt)
    elif t in ("f", "F"):
        body = _fmt_f(digits, exp, prec, alt)
    elif t == "%":
        body = _fmt_f(digits, exp + 2, prec, alt) + "%"
    else:
        body = _fmt_g(digits, exp, prec, "e" if t == "g" else "E", alt)
    sign = m.group("sign") or "-"
    s = "-" if neg else {"+": "+", " ": " "}.get(sign, "")
    return _pad(s, body, m)


_COMPLEX_SPEC = _re.compile(r"(?:(.)?([<>=^]))?([-+ ])?(0)?(\d+)?")


def _complex_format(z, spec):
    """format(z, spec) of an element of CC, CDF or a ComplexField, as Sage's:
    the parts each formatted as a real number, joined as str(z) joins them,
    and the whole padded to the width.  Without a presentation type a part
    that is zero is left out, as str(z) leaves it out.

    EXAMPLES::

        sage: '{:.3f}'.format(CC(1, 2)), format(CDF(1/3, -2), '.2f'), f'{ComplexField(100)(1/3, 1):.5f}'
        ('1.000 + 2.000*I', '0.33 - 2.00*I', '0.33333 + 1.00000*I')
        sage: format(CC(0, 1), '.2f'), format(CC(0, 1), '.3'), format(CC(1, 2), '>20.1f')
        ('0.00 + 1.00*I', '1.00*I', '         1.0 + 2.0*I')
    """
    if spec == "":
        return str(z)
    m = _COMPLEX_SPEC.match(spec)
    fill, align, sign, zero, width = m.groups()
    if align == "=" and width:
        raise ValueError("'=' alignment not allowed in complex format specifier")
    # (what comes after the width, a # or z and another width among it, is for each part)
    rest, sign = (zero or "") + spec[m.end():], sign or ""
    a, b = z.real(), z.imag()
    typed = rest[-1:] in tuple("eEfFgGn%")
    if rest[-1:] == "N" and "," not in rest and "_" not in rest and type(z).__name__ != "ComplexDoubleElement":
        rest = rest[:-1] + "G"  # (Decimal's N)
    if not typed and b == 0:
        s = format(a, sign + rest)
    elif not typed and a == 0:
        s = format(b, sign + rest) + "*I"
    else:
        s = format(b, "+" + rest)
        s = "%s %s %s*I" % (format(a, sign + rest), s[:1], s[1:])
    n = int(width or 0) - len(s)
    if n <= 0:
        return s
    left = {"<": 0, "^": n // 2}.get(align, n)
    fill = fill or " "
    return fill * left + s + fill * (n - left)


def _pad(sign, body, m):
    grouping = m.group("grouping")
    width = int(m.group("width") or 0)
    fill = m.group("fill") or " "
    align = m.group("align")
    zero = m.group("zero") and not m.group("align")
    if zero:
        fill, align = "0", "="
    if grouping:
        j = 0
        while j < len(body) and body[j].isdigit():
            j += 1
        ip, rest = body[:j], body[j:]
        if zero:
            # zero padding goes through the grouping (Decimal pads digits)
            need = width - len(sign) - len(rest)
            while len(_group(ip, grouping)) < need:
                ip = "0" + ip
            g = _group(ip, grouping)
            if len(g) > need and need > 0 and g.startswith("0"):
                pass
            body = g + rest
            return sign + body
        body = _group(ip, grouping) + rest
    if align is None:
        align = ">"
    n = width - len(sign) - len(body)
    if n <= 0:
        return sign + body
    if align == "<":
        return sign + body + fill * n
    if align == ">":
        return fill * n + sign + body
    if align == "=":
        return sign + fill * n + body
    left = n // 2
    return fill * left + sign + body + fill * (n - left)


def _group(ip, sep):
    groups = []
    while len(ip) > 3:
        groups.insert(0, ip[-3:])
        ip = ip[:-3]
    groups.insert(0, ip)
    return sep.join(groups)


# ------------------------------------------------------------------ fixed-point kernels
# A fixed-point number at scale W is an integer X standing for X / 2^W.

_CACHE = {}


def _fx(m, e, W):
    """m 2^e as a fixed-point integer at scale W (truncated)."""
    s = e + W
    if s < 0 and -s > abs(m).bit_length():
        # (below the last place: 0, without a shift by a huge count)
        return 0
    return m << s if s >= 0 else (m >> -s if m >= 0 else -((-m) >> -s))


def _sh(a, g):
    """a / 2^g truncated toward zero (so series of either sign terminate)."""
    return a >> g if a >= 0 else -((-a) >> g)


def _dv(a, n):
    """a / n truncated toward zero (n > 0)."""
    return a // n if a >= 0 else -((-a) // n)


def _fx_div(a, b, W):
    return (a << W) // b


def _fx_mul(a, b, W):
    return (a * b) >> W


def _fx_sqrt(a, W):
    return math.isqrt(a << W)


def _atan_inv(k, W):
    """atan(1/k) at scale W (k an integer > 1)."""
    x = (1 << W) // k
    k2 = k * k
    s, t, n = x, x, 1
    sign = -1
    while t:
        t //= k2
        n += 2
        s += sign * (t // n)
        sign = -sign
    return s


# The largest magnitude (log2 |x|) whose trigonometric functions are
# computed (argument reduction takes pi to that many bits)
_TRIG_MAX_MAG = 1 << 16


def _pi(W):
    key = ("pi", W)
    if key not in _CACHE:
        g = W + 20
        # Machin: pi = 16 atan(1/5) - 4 atan(1/239)
        p = 16 * _atan_inv(5, g) - 4 * _atan_inv(239, g)
        _CACHE[key] = p >> 20
    return _CACHE[key]


def _atanh_inv(k, W):
    """atanh(1/k) at scale W."""
    x = (1 << W) // k
    k2 = k * k
    s, t, n = x, x, 1
    while t:
        t //= k2
        n += 2
        s += t // n
    return s


def _ln2(W):
    key = ("ln2", W)
    if key not in _CACHE:
        g = W + 20
        # ln 2 = 18 atanh(1/26) - 2 atanh(1/4801) + 8 atanh(1/8749)
        v = 18 * _atanh_inv(26, g) - 2 * _atanh_inv(4801, g) + 8 * _atanh_inv(8749, g)
        _CACHE[key] = v >> 20
    return _CACHE[key]


def _exp_fx(x, W):
    """exp(x) for a fixed-point x (scale W), at scale W."""
    g = W + 30
    X = x << 30
    L = _ln2(g)
    k = (X + (L >> 1)) // L if X >= 0 else -((-X + (L >> 1)) // L)
    r = X - k * L
    s = max(4, int(math.isqrt(g)) // 2)
    r = _sh(r, s)
    one = 1 << g
    t, total, n = one, one, 0
    while t:
        n += 1
        t = _dv(_sh(t * r, g), n)
        total += t
    for _ in range(s):
        total = total * total >> g
    total >>= 30
    return total << k if k >= 0 else total >> -k


def _log_fx(m, e, W):
    """log(m 2^e) (m > 0) at scale W."""
    g = W + 30
    b = m.bit_length()
    k = e + b  # m 2^e = f 2^k with f = m / 2^b in [1/2, 1)
    f = _fx(m, -b, g)
    # f in [1/2, 1): log f = 2 atanh((f - 1)/(f + 1)); reduce with square roots
    one = 1 << g
    sq = 0
    while abs(f - one) > (one >> 12) and sq < 40:
        f = _fx_sqrt(f, g)
        sq += 1
    y = _dv((f - one) << g, f + one)
    y2 = y * y >> g
    s, t, n = y, y, 1
    while t:
        t = _sh(t * y2, g)
        n += 2
        s += _dv(t, n)
    v = (2 * s) << sq
    v += k * _ln2(g)
    return _sh(v, 30)


def _sincos_fx(x, W):
    """(sin x, cos x) for a fixed-point x at scale W."""
    g = W + 30 + max(0, abs(x).bit_length() - W)
    X = x << (g - W)
    P = _pi(g)
    half = P >> 1
    q = (X + (half >> 1)) // half if X >= 0 else -((-X + (half >> 1)) // half)
    r = X - q * half
    s = 8
    r = _sh(r, s)
    one = 1 << g
    r2 = r * r >> g
    # Taylor for sin and cos of r
    sn, t, n = r, r, 1
    while t:
        t = -_dv(_sh(t * r2, g), (n + 1) * (n + 2))
        n += 2
        sn += t
    cs, t, n = one, one, 0
    while t:
        t = -_dv(_sh(t * r2, g), (n + 1) * (n + 2))
        n += 2
        cs += t
    for _ in range(s):
        sn, cs = _sh(2 * sn * cs, g), _sh(cs * cs - sn * sn, g)
    q %= 4
    if q == 1:
        sn, cs = cs, -sn
    elif q == 2:
        sn, cs = -sn, -cs
    elif q == 3:
        sn, cs = -cs, sn
    sh = g - W
    return _sh(sn, sh), _sh(cs, sh)


def _atan_fx(x, W):
    """atan of a fixed-point x at scale W."""
    g = W + 30
    X = x << 30
    one = 1 << g
    neg = X < 0
    X = abs(X)
    inv = False
    if X > one:
        X = (one << g) // X
        inv = True
    k = 0
    while X > (one >> 4):
        # atan(x) = 2 atan(x / (1 + sqrt(1 + x^2)))
        X = (X << g) // (one + math.isqrt((one << g) + X * X))
        k += 1
    x2 = X * X >> g
    s, t, n = X, X, 1
    sign = -1
    while t:
        t = t * x2 >> g
        n += 2
        s += sign * (t // n)
        sign = -sign
    s <<= k
    if inv:
        s = (_pi(g) >> 1) - s
    if neg:
        s = -s
    return _sh(s, 30)


def _euler_gamma(W):
    """Euler's constant (Brent-McMillan: gamma = A/B - log n)."""
    key = ("gamma", W)
    if key not in _CACHE:
        g = W + 40
        n = max(1, int(W * 0.1733) + 1)  # n with exp(-4n) < 2^-W
        one = 1 << g
        a = -_log_fx(n, 0, g)
        b = one
        u, v = a, b
        k = 1
        n2 = n * n
        while True:
            b = b * n2 // (k * k)
            a = (a * n2 // k + b) // k
            if not b and not a:
                break
            u += a
            v += b
            k += 1
        _CACHE[key] = (u << g) // v >> 40
    return _CACHE[key]


def _catalan(W):
    """Catalan's constant: pi/8 log(2 + sqrt 3) + 3/8 sum (k!)^2 / ((2k)! (2k+1)^2)."""
    key = ("catalan", W)
    if key not in _CACHE:
        g = W + 30
        one = 1 << g
        s = 0
        t = one  # (k!)^2/(2k)!
        k = 0
        while t:
            s += t // ((2 * k + 1) ** 2)
            k += 1
            t = t * k * k // ((2 * k) * (2 * k - 1))
        r = 3 * s // 8
        two_sqrt3 = (2 << g) + math.isqrt(3 << (2 * g))
        lg = _log_fx(two_sqrt3, -g, g)
        r += _pi(g) * lg // (8 << g)
        _CACHE[key] = r >> 30
    return _CACHE[key]


# ------------------------------------------------------------------ fields

_FIELDS = {}


def RealField(prec=53, sci_not=False, rnd="RNDN"):
    """The field of real numbers with prec bits of precision (RR for 53
    bits, rounding to nearest).

    EXAMPLES::

        sage: RealField(100)
        Real Field with 100 bits of precision
        sage: RealField(100)(2).sqrt(), RealField(10)(1/3)
        (1.4142135623730950488016887242, 0.33)
        sage: RealField(3, rnd='RNDU')
        Real Field with 3 bits of precision and rounding RNDU
    """
    prec = int(prec)
    if prec < 1:
        raise ValueError("prec (=%d) must be >= 1 and <= 9223372036854775551" % prec)
    rnd = str(rnd)
    if rnd not in _RND:
        raise ValueError("rounding mode (=%s) must be one of %s" % (rnd, ", ".join(_RND)))
    if prec > _EXACT_BITS:
        # (HARD-RRQ-1: rounding to prec bits builds integers of that size;
        # checked before the cache holds the field)
        raise NotImplementedError("RealField(%d): a precision past the limit of %d bits is not available in sagebrush yet" % (prec, _EXACT_BITS))
    if prec == 53 and rnd == "RNDN":
        return _sa().RR
    key = (prec, rnd)
    if key not in _FIELDS:
        _FIELDS[key] = RealField_(prec, rnd)
    return _FIELDS[key]


import _parents
from _parents import _is_expression, ParentMethods as _ParentMethods, member as _member, value_member as _value_member, _embedded, _is_a, _is_real, _layer, _rational, _series_value, _NUMBER_FIELD  # Sage's generic parent methods (defaults)
class RealField_(_ParentMethods):
    """A real field with a given precision and rounding mode.

    EXAMPLES::

        sage: R = RealField(30); R, R.precision(), R.pi()
        (Real Field with 30 bits of precision, 30, 3.1415927)
    """

    _is_generic_field = True
    _numeric = True


    # (True only for the 53-bit field that holds RR's elements past the
    # doubles: its arithmetic keeps MP values instead of returning RR)
    _rr_internal = False

    def __getitem__(self, names):
        """The polynomial ring over this field in the given variable(s): RR['t'].

        EXAMPLES::

            sage: RealField(100)['t']
            Univariate Polynomial Ring in t over Real Field with 100 bits of precision
        """
        import _sage_poly
        if isinstance(names, list):
            # [['t']]: power series
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        return _sage_poly._bracket_ring(self, names)

    def __init__(self, prec, rnd="RNDN"):
        self._prec, self._rnd = prec, rnd

    def __repr__(self):
        s = "Real Field with %d bits of precision" % self._prec
        return s + (" and rounding %s" % self._rnd if self._rnd != "RNDN" else "")

    def _latex_(self):
        return "\\Bold{R}"

    def __eq__(self, o):
        return isinstance(o, RealField_) and (o._prec, o._rnd) == (self._prec, self._rnd)

    def __hash__(self):
        return hash(("RealField", self._prec, self._rnd))

    def precision(self):
        """The precision in bits.

        EXAMPLES::

            sage: RealField(100).precision(), RealField(100).prec()
            (100, 100)
        """
        return _sa().Integer(self._prec)

    prec = precision

    def rounding_mode(self):
        """The rounding mode.

        EXAMPLES::

            sage: RealField(10, rnd='RNDD').rounding_mode()
            'RNDD'
        """
        return self._rnd

    def is_exact(self):
        """False.

        EXAMPLES::

            sage: RealField(100).is_exact()
            False
        """
        return False

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: RealField(100).is_field()
            True
        """
        return True

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: RealField(100).characteristic()
            0
        """
        return _sa().Integer(0)

    def to_prec(self, prec):
        """The real field with another precision.

        EXAMPLES::

            sage: RealField(100).to_prec(20)
            Real Field with 20 bits of precision
        """
        return RealField(prec, rnd=self._rnd)

    def complex_field(self):
        """ComplexField of the same precision.

        EXAMPLES::

            sage: RealField(100).complex_field()
            Complex Field with 100 bits of precision
        """
        return ComplexField(self._prec)

    def zero(self):
        """0.

        EXAMPLES::

            sage: RealField(30).zero()
            0.00000000
        """
        return RealNumberMP(self, 0, 0)

    def one(self):
        """1.

        EXAMPLES::

            sage: RealField(30).one()
            1.0000000
        """
        return self(1)

    def pi(self):
        """pi to the precision of the field.

        EXAMPLES::

            sage: RealField(100).pi()
            3.1415926535897932384626433833
        """
        return self._const(_pi)

    def log2(self):
        """log(2).

        EXAMPLES::

            sage: RealField(100).log2()
            0.69314718055994530941723212146
        """
        return self._const(_ln2)

    def euler_constant(self):
        """Euler's constant gamma.

        EXAMPLES::

            sage: RealField(100).euler_constant()
            0.57721566490153286060651209008
        """
        return self._const(_euler_gamma)

    def catalan_constant(self):
        """Catalan's constant.

        EXAMPLES::

            sage: RealField(100).catalan_constant()
            0.91596559417721901505460351493
        """
        return self._const(_catalan)

    def _const(self, f):
        W = self._prec + 20
        return self._fixed(f(W), W)

    def _fixed(self, X, W):
        m, e = _round_q(X, 1, self._prec, self._rnd, -W) if X else (0, 0)
        return RealNumberMP(self, m, e)

    def _ziv(self, f, W):
        """f(W) rounded in this field's direction (Ziv): f(W) approximates
        a value at scale W within 2^8 units (30 guard bits inside); both ends
        of that interval must round alike, else W grows.  The value must not
        be a binary number (exp, log, sin, cos, atan at nonzero rationals,
        other than log 1 and cos 0, are transcendental), so this ends.  (The
        rounded approximation alone went the wrong way: exp(2^-300) rounded
        up was 1, the systematic review's R2-NUM-F10.)"""
        E = 1 << 8
        for k in range(10):
            X = f(W)
            lo = _round_q(X - E, 1, self._prec, self._rnd, -W) if X - E else None
            hi = _round_q(X + E, 1, self._prec, self._rnd, -W) if X + E else None
            if lo is not None and lo == hi:
                return RealNumberMP(self, *lo)
            W += 64 << k
        return self._fixed(X, W)

    def __call__(self, x=0, base=10):
        """Convert a number, a string or an exact expression.

        EXAMPLES::

            sage: R = RealField(100); R(1/3), R('1.5'), R(pi)
            (0.33333333333333333333333333333, 1.5000000000000000000000000000, 3.1415926535897932384626433833)
        """
        return _to_real(self, x, base)

    def __contains__(self, x):
        return _value_member(self, x)

    def random_element(self, min=-1, max=1):
        """A random number in [min, max].

        EXAMPLES::

            sage: RealField(100).random_element().parent()
            Real Field with 100 bits of precision
        """
        import random as _r
        b = self._prec + 10
        u = _F(_r.getrandbits(b), 1 << b)
        return self(_F(min) + (_F(max) - _F(min)) * u)



_BIG = None


_RR53 = _RR_CLASS = None


def _rr_class():
    """The class of RR's elements."""
    global _RR_CLASS
    if _RR_CLASS is None:
        import _sage_lang
        _RR_CLASS = _sage_lang.RealNumber
    return _RR_CLASS


def _rr53():
    """RR as a field of RealNumberMPs."""
    global _RR53
    if _RR53 is None:
        _RR53 = RealField_(53, "RNDN")
    return _RR53


def _rr_big_mp(x):
    """The 53-bit value of x when x is an element of RR past the doubles
    (lib/_sage_lang.py's _RealBig), else None.  (An isinstance test: a
    missing attribute's lookup is slow in pyjs, and this is on every path.)"""
    global _BIG
    if _BIG is None:
        import _sage_lang
        _BIG = _sage_lang._RealBig
    return x._mp if isinstance(x, _BIG) else None


def _lit_of(x):
    """The decimal digits of a literal x (RealNumber('1e-20')), or None.  An
    x + 0 or x * 1 that may or may not still be a literal in Sage (pyjs
    cannot tell a Python int from an Integer: lib/_sage_lang.py
    _literal_identity) is refused: its digits and its value give different
    numbers in another precision (astra's CORR-28E-3)."""
    if getattr(x, "_lit_ambiguous", None) is not None:
        raise NotImplementedError("converting x + 0 or x * 1 for a decimal literal x to another precision is not implemented: "
                                  "Sage keeps x a literal when 0 or 1 is a Python int and not when it is an Integer, which "
                                  "are one type here; convert x itself, or float(x)")
    return getattr(x, "_lit", None)


def _sage_exact(x):
    """Whether x is an integer or an element of QQ, which a comparison with a
    real or complex number converts to its field."""
    return isinstance(x, int) or isinstance(x, _F) and isinstance(x, _sa().Rational)


def _from_mpf(R, raw):
    sign, mantissa, exponent, bits = raw
    if not mantissa:
        if not exponent:
            return R(0)
        from mpmath.libmp import fnan
        return RealNumberMP(R, 0, 0, "nan" if raw == fnan else "-inf" if sign else "+inf")
    m, e = _round_int(-int(mantissa) if sign else int(mantissa), int(exponent), R._prec, R._rnd)
    return RealNumberMP(R, m, e)


def _to_real(R, x, base=10):
    prec, rnd = R._prec, R._rnd
    if isinstance(x, _RealLiteralMP):
        # (a literal of more than 15 digits: itself in its field, else its
        # digits, as Sage converts it)
        if x._R is R:
            return x
        return _parse(R, _lit_of(x))
    # (at 53 bits to nearest a 53-bit literal's digits and its value are the
    # same number: neither is read differently, ambiguous or not)
    same = prec == 53 and rnd == "RNDN"
    # (an element of RR past the doubles is its 53-bit value, not its float;
    # a decimal literal's, its digits: RealField(100)(1e400) is 1e400)
    big = _rr_big_mp(x)
    if big is not None:
        lit = None if same else _lit_of(x)
        if lit is not None:
            return _parse(R, lit)
        x = big
    if isinstance(x, RealNumberMP):
        if x._special:
            # (a NaN keeps its sign bit, as MPFR's mpfr_set)
            return RealNumberMP(R, 0, 0, x._special, x._neg)
        m, e = _round_int(x._m, x._e, prec, rnd) if x._m else (0, 0)
        return RealNumberMP(R, m, e, None, x._neg)
    if type(x).__name__ == "mpf" and hasattr(x, "_mpf_"):
        return _from_mpf(R, x._mpf_)
    if isinstance(x, RealIntervalElement):
        return _to_real(R, x._toward(rnd))
    if isinstance(x, bool):
        x = int(x)
    if isinstance(x, int):
        m, e = _round_q(x, 1, prec, rnd) if x else (0, 0)
        return RealNumberMP(R, m, e)
    if isinstance(x, _F):
        _rational_bits(x)
        m, e = _round_q(x.numerator, x.denominator, prec, rnd) if x else (0, 0)
        return RealNumberMP(R, m, e)
    lit = None if same else _lit_of(x)
    if lit is not None:
        return _parse(R, lit)
    if isinstance(x, float):
        if x != x:
            return RealNumberMP(R, 0, 0, "nan")
        if x in (float("inf"), float("-inf")):
            return RealNumberMP(R, 0, 0, "+inf" if x > 0 else "-inf")
        q = _F(x)
        m, e = _round_q(q.numerator, q.denominator, prec, rnd) if q else (0, 0)
        return RealNumberMP(R, m, e, None, not q and math.copysign(1.0, x) < 0)
    if isinstance(x, str):
        return _parse(R, x, base)
    if isinstance(x, ComplexNumberMP):
        if x._im:
            raise TypeError("unable to convert %r to a real number" % (x,))
        return _to_real(R, x._re)
    s = getattr(x, "_s", None)
    if s is not None:
        if hasattr(s, "atoms"):
            if rnd != "RNDN":
                raise NotImplementedError("Choose rounding to nearest for an algebraic expression.")
            return _to_real(R, x.n(prec))
        if "F9:integrate4{" in s and not x._names():
            # (an integral is a double: no guard bits are to be had)
            return _to_real(R, x.n(prec))
        v = evaluate(x, prec + 20)
        if isinstance(v, ComplexNumberMP):
            if not v._im.is_zero():
                raise TypeError("unable to convert %r to a real number" % (x,))
            v = v._re
        return _to_real(R, v)
    if _is_algebraic(x):
        # correctly rounded from certified balls (a fixed prec + 10 digits
        # gave wrong digits, 0 or the wrong sign after cancellation)
        if not x._is_real():
            raise TypeError("unable to convert %r to a real number" % (x,))
        if x._is_rational() and x._q() == 0 and getattr(R, "_rnd", "RNDN") == "RNDU":
            # (Sage's AA(0) rounded up is -0, so 1/it is -infinity: audit B1876; QQ(0) stays +0)
            return -_to_real(R, 0)
        return _to_real(R, x._rounded(lambda v: _to_real(R, v), prec)[0])
    if type(x).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement"):
        z = _embedded_value(x)
        if z is not None:
            return _to_real(R, z)
        # (a rational element of a number field is that rational: its float gave 1/3 to 53 bits)
        return _to_real(R, _F(x._rational_()))
    try:
        return _to_real(R, _F(x))
    except (TypeError, ValueError):
        pass
    try:
        return _to_real(R, float(x))
    except (TypeError, ValueError):
        raise TypeError("unable to convert %r to a real number" % (x,))


def _parse(R, s, base=10):
    t = s.strip().replace("_", "")
    low = t.lower()
    if low in ("inf", "+inf", "infinity", "+infinity"):
        return RealNumberMP(R, 0, 0, "+inf")
    if low in ("-inf", "-infinity"):
        return RealNumberMP(R, 0, 0, "-inf")
    if low == "nan":
        return RealNumberMP(R, 0, 0, "nan")
    if base != 10:
        neg = t.startswith("-")
        t = t.lstrip("+-")
        if "." in t:
            ip, fp = t.split(".")
        else:
            ip, fp = t, ""
        n = int(ip or "0", base) * base ** len(fp) + (int(fp, base) if fp else 0)
        q = _F(n, base ** len(fp))
        if not q and neg:
            # ("-0" in any base: a negative zero, CORR-2E2-2)
            return RealNumberMP(R, 0, 0, None, True)
        return _to_real(R, -q if neg else q)
    m = _re.match(r"^([+-]?)(\d*)(?:\.(\d*))?[eE]([+-]?)(\d+)$", t)
    if m and (m.group(2) or m.group(3)):
        neg = m.group(1) == "-"
        if not (m.group(2) or "").strip("0") and not (m.group(3) or "").strip("0"):
            return RealNumberMP(R, 0, 0) if not neg else -RealNumberMP(R, 0, 0)
        ed = m.group(5).lstrip("0")
        if len(ed) > 25 and len(t) < 10 ** 20:
            # an exponent of 10^24 or more, against a mantissa of fewer
            # than 10^20 digits: past the range by its sign alone (the
            # exponent is never converted: a 5000-digit one was)
            big = (1, _EMAX + 8) if m.group(4) != "-" else (1, _EMIN - 8)
            return RealNumberMP(R, -big[0] if neg else big[0], big[1])
        Ex = int(ed or "0") * (-1 if m.group(4) == "-" else 1)
        if abs(Ex) > 4096:
            # a large decimal exponent (RR('1e1000000000')): not the exact
            # rational, whose size is the exponent's, but M 10^E correctly
            # rounded (_round_dec)
            fp = m.group(3) or ""
            M = int((m.group(2) or "0") + fp) * (-1 if neg else 1)
            return RealNumberMP(R, *_round_dec(M, Ex - len(fp), R._prec, R._rnd))
    try:
        q = _F(t)
    except ValueError:
        raise TypeError("unable to convert %r to a real number" % s)
    if not q and t.startswith("-"):
        # ("-0", "-0.0": a negative zero, as Sage's)
        return RealNumberMP(R, 0, 0, None, True)
    return _to_real(R, q)


def _simplest_real(x):
    """Search at the field's precision, even outside the double range."""
    v = x if isinstance(x, RealNumberMP) else x._as_mp()
    if v._special:
        raise ValueError("cannot convert NaN or infinity to rational number")
    if not v._m:
        return _sa().QQ(0)
    # Admit the endpoints and continued fraction workspace before making
    # the power of two, as for conversion to a p-adic in sage_all.
    import _capacity
    p = v._R._prec
    # Directed underflow can leave a one-bit significand after rescaling.
    m, e = v._normal()
    need = 48 * ((p + abs(e) + 7) // 8)
    allowance = _capacity.heap_figure() // 4
    if need > allowance:
        import _memguard
        raise _memguard.memory_guard("simplest_rational", need, allowance, "one number")
    return _sa()._simplest_dyadic(m, e, p, v._R._rnd, _lit_of(x))


def _zeta(F, s):
    """zeta(s) in F for a dyadic Fraction s, not 1, 0 or a negative even integer, within a few units in the last place.

    EXAMPLES::

        sage: from _sage_real import _zeta  # sagebrush only
        sage: _zeta(RealField(100), 1/2), _zeta(RealField(100), -7/2)  # sagebrush only
        (-1.4603545088095868128894991525, 0.0044410113354794319585346580178)
    """
    p = F._prec
    if s < _F(1, 2):
        # zeta(s) = 2 (2 pi)^-t sin(pi s/2) gamma(t) zeta(t) for t = 1 - s; an error of t counts about t log(t) times
        G, t = RealField(p + 20 + 2 * int(-s).bit_length()), 1 - s
        r = s / 2 % 2
        r = 1 - r if r <= _F(3, 2) and r > _F(1, 2) else r - 2 if r > 1 else r  # (in [-1/2, 1/2], of the same sine)
        x = G(t)
        return F(2 * (-x * (2 * G.pi()).log()).exp() * (G.pi() * G(r)).sin() * x.gamma() * _zeta(G, t))
    # Borwein's sum (An efficient algorithm for the Riemann zeta function, 2000, algorithm 2) in fixed point:
    # (1 - 2^(1-s)) zeta(s) = sum((-1)^k (1 - d_k/d_n) (k + 1)^-s, k < n), within 2.3 (3 + sqrt(8))^-n for s >= 1/2.
    # 1 - 2^(1-s) is about (s - 1) log(2): that many more bits
    d = s - 1
    W = p + 20 + max(0, d.denominator.bit_length() - abs(d.numerator).bit_length())
    n = W * 100 // 254 + 3
    W += 2 * n.bit_length() + 8
    if s.denominator == 1:
        power = [(1 << W) // k ** int(s) for k in range(1, n + 1)]
    else:
        # (of the primes; the others are products)
        E = RealField(W)
        x, power = -E(s), [1 << W]
        for k in range(2, n + 1):
            q = next((q for q in range(2, math.isqrt(k) + 1) if k % q == 0), None)
            if q is None:
                y = (x * E(k).log()).exp()
                power.append(y._m << y._e + W if y._e + W >= 0 else y._m >> -y._e - W)
            else:
                power.append(power[q - 1] * power[k // q - 1] >> W)
    term, below = 1, []
    for i in range(n + 1):
        below.append(term + (below[-1] if below else 0))
        term = term * (n + i) * (n - i) * 4 // ((2 * i + 1) * (2 * i + 2))
    total = 0
    for k in range(n):
        t = (below[n] - below[k]) * power[k]
        total += -t if k & 1 else t
    return F(_F(total, below[n] * ((1 << W) - 2 * power[1])))


class RealNumberMP:
    """A real number of a RealField(prec).

    EXAMPLES::

        sage: R = RealField(100); x = R(2).sqrt(); x
        1.4142135623730950488016887242
        sage: x^2, x.parent(), x.prec()
        (2.0000000000000000000000000000, Real Field with 100 bits of precision, 100)

    Integer powers are correctly rounded for any exponent, and the exponent
    range is MPFR's, as in Sage: beyond about 2^(+-2^62) a result
    overflows to infinity or underflows to 0::

        sage: R(3)^(10^9)
        5.2439970329552882635606695895e477121254
        sage: R(2)^(2^62), R(2)^(-2^63), R(1.5)^-11
        (+infinity, 0.00000000000000000000000000000, 0.011561019943888409061400983364)
        sage: R(-1.1), R(oo), R(-oo)
        (-1.1000000000000000000000000000, +infinity, -infinity)
    """

    __slots__ = ("_R", "_m", "_e", "_special", "_neg")

    def __init__(self, R, m, e, special=None, neg=False):
        if m and special is None:
            # (an underflow to zero keeps the sign, as MPFR's)
            neg = m < 0
            m, e, special = _range(R, m, e)
        if not m:
            # (a zero's exponent is 0; _underflow's -0 is marked by its)
            neg, e = neg or e is _NEGZ_E, 0
        self._R, self._m, self._e, self._special = R, m, e, special
        # the sign of a zero (-0 is MPFR's, as Sage prints it) or of a NaN
        # (MPFR's sign bit, which -x and abs(x) set: #4628); False for every
        # nonzero number and the infinities
        self._neg = bool(neg) and not m and special in (None, "nan")

    def __getstate__(self):
        # (a pickle keeps a zero's sign but not a NaN's, as Sage's: #4628;
        # a subclass's own attributes are kept, as object's state)
        d, s = object.__getstate__(self)
        if self._special and s.get("_neg"):
            s = dict(s, _neg=False)
        return d, s

    # (a copy of a RealNumberMP is the number itself, -NaN's sign included:
    # numbers are immutable; an instance of a subclass, which may have
    # attributes of its own, is copied as any object, its sign kept)
    def __copy__(self):
        return self if type(self) is RealNumberMP else self._copied(None)

    def __deepcopy__(self, memo):
        return self if type(self) is RealNumberMP else self._copied(memo)

    def _copied(self, memo):
        import copy
        cls = type(self)
        r = cls.__new__(cls)
        if memo is not None:
            memo[id(self)] = r
        d, s = object.__getstate__(self)
        for k, v in s.items():
            object.__setattr__(r, k, v)
        if d:
            r.__dict__.update(d if memo is None else copy.deepcopy(d, memo))
        return r

    @property
    def _mpf_(self):
        # mpmath requires an odd mantissa. Keep all bits until it rounds
        # to the caller's requested precision.
        from mpmath.libmp import from_man_exp, finf, fninf, fnan
        if self._special:
            return {"+inf": finf, "-inf": fninf, "nan": fnan}[self._special]
        return from_man_exp(self._m, self._e)

    def zeta(self):
        """Riemann zeta at this field's precision, correctly rounded.

        EXAMPLES::

            sage: RealField(80)(0).zeta()
            -0.50000000000000000000000
            sage: RR(53).zeta() - 1, (RealField(64, rnd='RNDU')(63).zeta() - 1) * 2^63
            (2.22044604925031e-16, 2.00000000000000000)
        """
        if self == 1:
            return self._R("+inf")
        if self._special:
            return self._R(1) if self._special == "+inf" else self._R("nan")
        if not self._m:
            return self._R(_F(-1, 2))
        bits = abs(self._m).bit_length() + self._e  # (|self| < 2^bits)
        if self._m < 0 and self._e + (self._m & -self._m).bit_length() > 1:
            # A negative even integer, possibly far too large to expand.
            return self._R(0)
        # Keep the direction of corrections smaller than the working
        # ulp. At large s, 0 < zeta(s)-1 <= 2^-s (1 + 2/(s-1)).
        # Near zero zeta(0) = -1/2 and zeta'(0) = -log(2*pi)/2.
        p = self._R._prec
        if self > p + 3:
            m, e = _round_int((1 << (p + 3)) + 1, -p - 3, p, self._R._rnd)
            return RealNumberMP(self._R, m, e)
        if bits < -p - 3:
            sticky = -1 if self._m > 0 else 1
            m, e = _round_int(-(1 << (p + 3)) + sticky, -p - 4, p, self._R._rnd)
            return RealNumberMP(self._R, m, e)
        # (zeta(s) is no dyadic number but at 0, so more bits always decide the rounding)
        try:
            from mpmath.libmp import mpf_zeta
        except ImportError:  # (the Python package doesn't require it; the same digits, a few times slower)
            s = self._q()
            return _ziv_eval(self._R, lambda F: _zeta(F, s))
        raw = self._mpf_
        return _ziv_eval(self._R, lambda F: _from_mpf(F, mpf_zeta(raw, F._prec + 10, "n")))

    def _signbit(self):
        """Whether the sign is negative, a zero's (-0) and a NaN's included."""
        return self._m < 0 or self._neg or self._special == "-inf"

    # ---- data
    def parent(self):
        """The real field.

        EXAMPLES::

            sage: RealField(20)(1).parent()
            Real Field with 20 bits of precision
        """
        return self._R

    def prec(self):
        """The precision in bits.

        EXAMPLES::

            sage: RealField(20)(1).prec()
            20
        """
        return _sa().Integer(self._R._prec)

    precision = prec

    def _q(self):
        """The exact rational value."""
        if self._special:
            raise ValueError("%s has no exact value" % self._special)
        if abs(self._e) > _EXACT_BITS:
            raise NotImplementedError("the exact value of a real number with binary exponent %d (beyond 2^20) is not available in sagebrush" % (self._e + abs(self._m).bit_length()))
        if self._e >= 0:
            return _F(self._m << self._e)
        return _F(self._m, 1 << -self._e)

    def exact_rational(self):
        """The rational number this is exactly.

        EXAMPLES::

            sage: RealField(20)(1/3).exact_rational(), RealField(20)(3).exact_rational().parent()
            (699051/2097152, Rational Field)
        """
        if self._special:
            raise ValueError("unable to convert %s to a rational number" % ("NaN" if self._special == "nan" else self))
        return _sa().QQ(self._q())

    def nearby_rational(self, max_error=None, max_denominator=None):
        """Closest rational of bounded denominator, or simplest in an error interval."""
        if (max_error is None) == (max_denominator is None):
            raise ValueError("Must specify exactly one of max_error or max_denominator in nearby_rational()")
        if self._special:
            raise ValueError("cannot convert NaN or infinity to rational number")
        sa = _sa()
        x = self._q()
        if not x:
            return sa.QQ(0)
        # Work on the magnitude so half-integer ties go towards zero.
        if max_denominator is not None:
            bound = sa._int_value(max_denominator)
            if bound == 0:
                raise ZeroDivisionError("Integer division by zero")
            q = abs(x).limit_denominator(bound)
        else:
            # Round the endpoints in the real field before looking for
            # the simplest fraction, e.g. RR(1.1) - RR(0.1) is exactly 1.
            # A coarser real bound determines the field of both endpoints.
            R = self._other(max_error)[1] or self._R
            # A double bound uses the center rounded to double in its
            # own rounding mode. Coercing directly to RR rounds to nearest.
            center = R(float(self) if self._uses_double(max_error) else self)
            error = abs(R(max_error))
            if error >= abs(center):
                return sa.QQ(0)
            # Directed rounding does not commute with negation.
            lo = _arith(center, error, "-", R)._q()
            hi = _arith(center, error, "+", R)._q()
            if x < 0:
                lo, hi = -hi, -lo
            q = sa._simplest_in(lo, hi, True, True)
        return sa.QQ(-q if x < 0 else q)

    def simplest_rational(self):
        """Return the rational rounding to this value with the smallest
        denominator, breaking ties by the smallest absolute numerator.

        EXAMPLES::

            sage: RealField(2)(8).simplest_rational()
            7
            sage: RealField(5, rnd='RNDU')(31/32).simplest_rational()
            16/17
        """
        return _simplest_real(self)

    def is_zero(self):
        """Whether 0.

        EXAMPLES::

            sage: RealField(20)(0).is_zero()
            True
        """
        return self._m == 0 and not self._special

    def __bool__(self):
        return not self.is_zero()

    def factor(self):
        """The factorization: a nonzero element of a field is a unit, so it has
        no prime factors and is its own unit, however integral its value.

        EXAMPLES::

            sage: x = RealField(100)(12); x.factor(), list(x.factor())
            (12.000000000000000000000000000, [])
        """
        return _sa()._unit_factorization(self)

    def is_infinity(self):
        """Whether infinite.

        EXAMPLES::

            sage: RealField(30)(1).is_infinity(), (RealField(30)(1)/0).is_infinity()
            (False, True)
        """
        return self._special in ("+inf", "-inf")

    def is_positive_infinity(self):
        """Whether +infinity.

        EXAMPLES::

            sage: RealField(30)('inf').is_positive_infinity(), RealField(30)('-inf').is_positive_infinity()
            (True, False)
        """
        return self._special == "+inf"

    def is_negative_infinity(self):
        """Whether -infinity.

        EXAMPLES::

            sage: RealField(30)('-inf').is_negative_infinity(), RealField(30)(1).is_negative_infinity()
            (True, False)
        """
        return self._special == "-inf"

    def is_NaN(self):
        """Whether NaN.

        EXAMPLES::

            sage: RealField(30)(1).is_NaN()
            False
        """
        return self._special == "nan"

    def sign(self):
        """-1, 0 or 1.

        EXAMPLES::

            sage: RealField(20)(-3).sign()
            -1
        """
        if self._special:
            return {"+inf": 1, "-inf": -1}.get(self._special, 0)
        return _sa().Integer((self._m > 0) - (self._m < 0))

    def sign_mantissa_exponent(self):
        """(sign, mantissa, exponent) with self = sign * mantissa * 2^exponent.

        EXAMPLES::

            sage: RealField(20)(3).sign_mantissa_exponent()
            (1, 786432, -18)
        """
        Z = _sa().Integer
        if self._special:
            # (an infinity or NaN: mantissa 0 at the least exponent, as Sage's;
            # -NaN's sign is -1, #4628)
            return Z(-1 if self._signbit() else 1), Z(0), Z(_EMIN)
        return Z(-1 if self._signbit() else 1), Z(abs(self._m)), Z(self._e)

    # ---- printing
    def __repr__(self):
        if self._special:
            return {"+inf": "+infinity", "-inf": "-infinity", "nan": "NaN"}[self._special]
        rnd = self._digits_rounding()
        if self._m and _huge(self._m, self._e):
            return _format_big(self._m, self._e, _digits(self._R._prec), rnd=rnd)
        return ("-" if self._neg else "") + _format(self._q(), _digits(self._R._prec), rnd=rnd)

    __str__ = __repr__

    def _digits_rounding(self):
        """The rounding of printed digits, as _format takes it: this field's own."""
        rnd = self._R._rnd
        if self._m < 0 and rnd in ("RNDZ", "RNDA"):
            # toward zero is up for a negative number, away from it down
            return "U" if rnd == "RNDZ" else "D"
        return _DEC_RND[rnd]

    def str(self, base=10, digits=0, *args, no_sci=None, e=None, truncate=False, skip_zeroes=False):
        """The binary or decimal string: all the digits needed to read the number back
        (1 + ceil(prec log10 2)), or digits digits, rounded as the field rounds.

        EXAMPLES::

            sage: RealField(100)(1/3).str(), RealField(100)(1/3).str(digits=5), RealField(8, rnd='RNDU')(1/3).str(digits=2)
            ('0.33333333333333333333333333333346', '0.33333', '0.34')
        """
        if base == 2 and not args:
            if truncate:
                raise ValueError("truncate is only supported in base 10")
            if not self._special:
                return self._binary_str(digits, no_sci, e, skip_zeroes)
            base, e, skip_zeroes = 10, None, False
        _str_supported("RealField(%d)" % self._R._prec, base, e, skip_zeroes, args)
        _str_digits(digits, truncate)
        if self._special:
            return {"+inf": "+infinity", "-inf": "-infinity", "nan": "NaN"}[self._special]
        D = int(digits) if digits else 1 + int(math.ceil(self._R._prec * _LOG10_2 - 1e-12))
        if truncate and not digits:
            D = _digits(self._R._prec)
        if self._m and _huge(self._m, self._e):
            return _format_big(self._m, self._e, D, no_sci, self._digits_rounding())
        return ("-" if self._neg else "") + _format(self._q(), D, no_sci, self._digits_rounding())

    def _binary_str(self, digits, no_sci, e, skip_zeroes):
        """Round the dyadic mantissa directly, even for very large exponents."""
        D = _sa()._int_value(digits) if digits else self._R._prec
        if D < 0:
            raise OverflowError("can't convert negative value to size_t")
        import _capacity
        limit = _capacity.heap_figure() // 4
        if 4 * D > limit:
            import _memguard
            raise _memguard.memory_guard("binary real string", 4 * D, limit, "one string")
        m, exp = _round_int(self._m, self._e, D, self._R._rnd)
        E = exp + D - 1 if m else 0
        s = bin(abs(m))[2:] if m else "0" * D
        if skip_zeroes:
            s = s.rstrip("0") or "0"
        sign = "-" if self._signbit() else ""
        if _use_sci(no_sci, E):
            return sign + s[0] + ("." + s[1:] if len(s) > 1 else "") + ("e" if e is None else e) + str(E)
        return _layout(s, E, len(s), self._signbit(), no_sci)

    def _latex_(self):
        """The printed digits, an exponent as a power of ten (Sage's latex()).

        EXAMPLES::

            sage: latex(RR(2.5e-7)), latex(RR(-1.5e20)), latex(RR(0.001)), latex(RR(oo))
            (2.50000000000000 \\times 10^{-7}, -1.50000000000000 \\times 10^{20}, 0.00100000000000000, +infinity)
        """
        return _sci_latex(repr(self))

    def __format__(self, spec):
        """format(x, spec): Sage's printed digits formatted as a Decimal.

        EXAMPLES::

            sage: x = RealField(100)(1)/3
            sage: format(x, '.30f'), format(RealField(100)(2)^2000, '.3e'), '{:>12.4g}'.format(x)
            ('0.333333333333333333333333333330', '1.148e+602', '      0.3333')
        """
        if spec == "":
            return repr(self)
        z = _Z_FLAG.match(spec)
        if z:
            s = format(self, z.group(1) + spec[z.end():])
            # (z: no sign on what is 0 as printed)
            if self._special or not s.lstrip().startswith("-") or any(c in "123456789" for c in _re.split("[eE]", s)[0]):
                return s
            return format(abs(self), z.group(1) + spec[z.end():])
        if spec[-1] == "n" and "," not in spec and "_" not in spec:
            spec = spec[:-1] + "g"
        if self._special:
            m = _SPEC.match(spec)
            if m is None:
                raise ValueError("invalid format specifier %r" % spec)
            body = ("NaN" if self._special == "nan" else "Infinity") + ("%" if m.group("type") == "%" else "")
            neg = self._special == "-inf"
            sign = m.group("sign") or "-"
            if m.group("zero") and not m.group("align"):
                # (no zero padding of a non-number: spaces, as Decimal)
                m = _SPEC.match(spec.replace("0", "", 1)) if not m.group("fill") else m
            return _pad("-" if neg else {"+": "+", " ": " "}.get(sign, ""), body, m)
        neg, digits, exp = _dec_parse(repr(self))
        return _dec_format(neg, digits, exp, spec)

    # ---- conversion
    def __float__(self):
        # (the double nearest in the field's rounding mode, as Sage's
        # mpfr_get_d(x, rnd): a RNDD field's 2^1024 is the largest double, not
        # +infinity, B77 item 17; 53 bits, then the subnormal grid 2^-1074)
        if self._special:
            return {"+inf": float("inf"), "-inf": float("-inf"), "nan": float("nan")}[self._special]
        m, e = self._m, self._e
        if not m:
            return -0.0 if self._neg else 0.0
        neg, a = m < 0, abs(m)
        rnd = self._R._rnd
        # the rounding of the magnitude: to nearest (N), toward zero (Z) or away (A)
        mode = {"RNDN": "N", "RNDZ": "Z", "RNDA": "A", "RNDU": "Z" if neg else "A", "RNDD": "A" if neg else "Z"}[rnd]

        def q_round(x, sh):
            # x 2^-sh rounded to an integer in mode
            if sh <= 0:
                return x << -sh
            q, r = divmod(x, 1 << sh)
            if r == 0 or mode == "Z":
                return q
            if mode == "A":
                return q + 1
            c = 2 * r - (1 << sh)
            return q + 1 if c > 0 or (c == 0 and q & 1) else q
        E = e + a.bit_length()
        if E > 1025:
            r = float("inf") if mode != "Z" else _sys.float_info.max
        elif E < -1076:
            # (below half the smallest subnormal: 0, or that subnormal away)
            r = math.ldexp(1, -1074) if mode == "A" else 0.0
        elif E <= -1022:
            r = math.ldexp(q_round(a, -1074 - e), -1074)
        else:
            sh = a.bit_length() - 53
            q, k = q_round(a, sh), e + sh
            if q.bit_length() > 53:
                q, k = q >> 1, k + 1
            if k + q.bit_length() > 1024:
                r = float("inf") if mode != "Z" else _sys.float_info.max
            else:
                r = math.ldexp(q, k)
        return -r if neg else r

    def __int__(self):
        return int(self.trunc())

    def _is_float64(self):
        # (a number of at most 53 bits is a float64 to NumPy, one of more an object, as in Sage)
        return self._R._prec <= 53

    def __complex__(self):
        return complex(float(self))

    def _rational_(self):
        return self._q()

    def numerical_approx(self, prec=None, digits=None):
        """The number in another precision.

        EXAMPLES::

            sage: RealField(100)(1/3).n(20)
            0.33333
        """
        prec = _asked_prec(prec, digits)
        prec = _approx_prec(53 if prec is None else prec, self._R._prec)
        return RealField(prec)(self) if prec != 53 else _sa().RR(self)

    n = N = numerical_approx

    def __hash__(self):
        # (its double's, as Sage's: RealField(100)(2^60 + 1) and the RR(2^60) it equals are one key of a dictionary)
        return hash(float(self))

    def _value_hash(self):
        """The hash of the exact value, an element of QQ, as a float of that
        value has it."""
        if self._special:
            return hash(self._special)
        if _huge(self._m, self._e):
            # Python's hash of the rational m 2^e, without forming it
            P = (1 << 61) - 1
            k = self._e % (P - 1)
            h = abs(self._m) % P * pow(2, k, P) % P
            h = -h if self._m < 0 else h
            return -2 if h == -1 else h
        return hash(self._q())

    # ---- arithmetic
    def _other(self, o):
        """(o as a RealNumberMP, the field of the result), or (None, None)."""
        m = _sys.modules.get("_sage_ff")
        if m is not None and m.is_exact_algebraic(o):
            # (an element of Zmod(n), a finite field or a number field refuses RealField(p), as Sage)
            return None, None
        mp = _rr_big_mp(o)
        if mp is not None:
            # an element of RR past the doubles: its 53-bit value, the
            # result in RR when this field is not coarser
            return mp, (RealField_(53, "RNDN") if self._R._prec > 53 else self._R)
        if isinstance(o, RealNumberMP):
            return o, (o._R if o._R._prec < self._R._prec else self._R)
        if isinstance(o, (int, _F)) or type(o).__name__ in ("Integer", "Rational"):
            return _to_real(self._R, o), self._R
        if isinstance(o, float):
            # a Python float or an element of RR: 53 bits
            R53 = RealField_(53, "RNDN")
            return _to_real(R53, o), (R53 if self._R._prec > 53 else self._R)
        return None, None

    def _uses_double(self, o):
        return self._R._prec > 53 and isinstance(o, float) and (type(o) is float or type(o).__name__ == "RealDoubleElement")

    def _in_rr(self, o, rev):
        """Whether o op self, for an o of RR or RDF and self of another field of 53 bits, is in o's field: the left one's
        rounding mode counts."""
        return rev and self._R._prec == 53 and isinstance(o, float) and type(o) is not float and hasattr(o, "parent")

    def _binop(self, o, op, rev=False):
        if self._uses_double(o) or self._in_rr(o, rev) and type(o).__name__ == "RealDoubleElement":
            # (a double against a finer field: the double's arithmetic, a
            # Python float or RDF's, as Sage: RealField(100)(2) + 0.5r is
            # the float 2.5)
            a = float(self) if type(o) is float else _sa().RDF(self)
            x, y = (o, a) if rev else (a, o)
            return x + y if op == "+" else x - y if op == "-" else x * y if op == "*" else x / y
        b, R = self._other(o)
        if b is None:
            if isinstance(o, complex) and not hasattr(o, "parent"):
                # (a Python or NumPy complex: its own arithmetic, that of ComplexField(p) for p < 53, as Sage)
                F = complex if self._R._prec >= 53 else ComplexField(self._R._prec)
                a, b = F(self), o if F is complex else F(o)
                if rev:
                    a, b = b, a
                return a + b if op == "+" else a - b if op == "-" else a * b if op == "*" else a / b
            return NotImplemented
        if self._in_rr(o, rev):
            R = RealField_(53, "RNDN")
        # (each operand is first rounded into the result's field, as Sage
        # converts it, CORR-2F5-1: a 53-bit RR number added in RealField(30)
        # is its 30-bit value)
        a = self if self._R is R else _to_real(R, self)
        if b._R is not R:
            b = _to_real(R, b)
        if rev:
            a, b = b, a
        r = _arith(a, b, op, R)
        if R._prec == 53 and R._rnd == "RNDN" and not R._rr_internal:
            # (53 bits to nearest is RR: a double, or past the doubles an RR
            # element held at 53 bits; the field RR uses internally for that
            # keeps its MP values)
            return _sa().RR(r)
        return r

    def __add__(self, o): return self._binop(o, "+")
    def __radd__(self, o): return self._binop(o, "+", True)
    def __sub__(self, o): return self._binop(o, "-")
    def __rsub__(self, o): return self._binop(o, "-", True)
    def __mul__(self, o): return self._binop(o, "*")
    def __rmul__(self, o): return self._binop(o, "*", True)
    def __truediv__(self, o): return self._binop(o, "/")
    def __rtruediv__(self, o): return self._binop(o, "/", True)

    # ---- %, // and divmod, as Sage: % is the remainder to the nearest
    # quotient in the coarser field (_mp_remainder); // is refused; divmod
    # is (x / y, 0), its zero in the left operand's field.  Against a
    # double, a finer field is the double's (a Python float's floor
    # remainder and quotient; RDF has no %, its // is its division)
    def _divlike(self, o, op, rev):
        from _sage_rdf import RealDoubleElement
        if rev and isinstance(o, RealDoubleElement):
            # (RDF on the left: RDF's own rules and result conventions,
            # CORR-D6D-2; a coarser field's when RDF leaves it to us)
            r = {"%": o.__mod__, "//": o.__floordiv__, "divmod": o.__divmod__}[op](self)
            if r is not NotImplemented:
                return r
        from _sage_lang import _numpy_float
        if self._R._prec > 53 and type(o) is float or _numpy_float(o) and (op == "//" or op == "%" and (rev or self._R._prec >= 53)):
            a, b = (o, float(self)) if rev else (float(self), o)
            return a % b if op == "%" else a // b if op == "//" else divmod(a, b)
        if self._R._prec > 53 and isinstance(o, RealDoubleElement):
            if op == "%":
                raise TypeError("unsupported operand parent(s) for %: 'Real Double Field' and 'Real Double Field'")
            if op == "divmod" and float(o) == 0:
                # (CORR-D6D-1: divmod by zero is refused, as in Sage)
                raise ZeroDivisionError("")
            q = _sa().RDF(self) / o
            return q if op == "//" else (q, self._R(0))
        if type(o) in (float, bool) and op != "%":
            # (a Python float or bool: refused by type, as Sage's; an int
            # is an Integer here)
            t = "'%s'" % type(o).__name__
            raise TypeError("unsupported operand type(s) for //: %s and %s" % ((t, "'sage.rings.real_mpfr.RealNumber'") if rev else ("'sage.rings.real_mpfr.RealNumber'", t)))
        b, R = self._other(o)
        if b is None:
            return NotImplemented
        if self._in_rr(o, rev):
            R = RealField_(53, "RNDN")
        if op == "//":
            raise TypeError("unsupported operand parent(s) for //: '%s' and '%s'" % (R, R))
        a = self if self._R is R else _to_real(R, self)
        if b._R is not R:
            b = _to_real(R, b)
        if rev:
            a, b = b, a
        rr = R._prec == 53 and R._rnd == "RNDN" and not R._rr_internal
        if op == "%":
            r = _mp_remainder(a, b, R)
            return _sa().RR(r) if rr else r
        if not b._special and not b._m:
            raise ZeroDivisionError("")
        q = self._binop(o, "/", rev)
        # (the zero in the left operand's field: an RR number's, or this
        # one's; an integer or rational's, the quotient's)
        if not rev:
            z = self._R(0)
        elif isinstance(o, float):
            z = _sa().RR(0)
        else:
            z = q.parent()(0)
        return q, z

    def __mod__(self, o): return self._divlike(o, "%", False)
    def __rmod__(self, o): return self._divlike(o, "%", True)
    def __floordiv__(self, o): return self._divlike(o, "//", False)
    def __rfloordiv__(self, o): return self._divlike(o, "//", True)
    def __divmod__(self, o): return self._divlike(o, "divmod", False)
    def __rdivmod__(self, o): return self._divlike(o, "divmod", True)

    def __neg__(self):
        if self._special:
            # (a NaN's sign bit flips, as MPFR's mpfr_neg: #4628)
            return RealNumberMP(self._R, 0, 0, {"+inf": "-inf", "-inf": "+inf"}.get(self._special, "nan"), not self._neg)
        return RealNumberMP(self._R, -self._m, self._e, None, not self._m and not self._neg)

    def __pos__(self):
        return self

    def __abs__(self):
        """The absolute value.

        EXAMPLES::

            sage: RealField(30)(-2).abs()
            2.0000000
        """
        return -self if self._m < 0 or self._neg or self._special == "-inf" else self

    abs = __abs__

    def __pow__(self, n, mod=None):
        R = self._R
        if isinstance(n, int) or (isinstance(n, _F) and n.denominator == 1) or type(n).__name__ == "Integer":
            n = int(n)
            if self._special:
                return R(float(self) ** n)
            if n == 0:
                return R(1)
            if self._m == 0:
                # (-0 to an odd power keeps its sign: -0^3 is -0, -0^-3 is
                # -infinity)
                neg = self._neg and n % 2 == 1
                if n > 0:
                    return RealNumberMP(R, 0, 0, None, neg)
                return RealNumberMP(R, 0, 0, "-inf" if neg else "+inf")
            # past the exponent range for certain: decided from bit lengths
            # before any powering (RR(3)^(2^20000) squared a 20000-bit
            # exponent's worth of big integers to reach infinity)
            lo, hi = _log2_bounds(abs(self._m), self._e)
            t = _beyond(min(n * lo, n * hi), max(n * lo, n * hi), self._m < 0 and n % 2 == 1)
            if t is not None:
                return RealNumberMP(R, *t)
            # correctly rounded, by bracketed binary powering (any n)
            m, e = _pow_round(self._m, self._e, n, R._prec, R._rnd)
            return RealNumberMP(R, m, e)
        if isinstance(n, (complex, ComplexNumberMP)) and type(n).__name__ != "ComplexDoubleElement":
            # (a complex exponent: the coarser complex field's, CORR-726-2)
            return _real_complex_pow(self, R._prec, n)
        if _user_float(n):
            # (a user's float subclass: Python float's power of its value,
            # no __float__ call, above 53 bits; refused below, as Sage)
            if R._prec < 53:
                if float.__float__(n) == 0:
                    # (x^0 = 1 before any coercion, as Sage, CORR-C9B-2)
                    return R(1)
                raise TypeError("unsupported operand parent(s) for ^: '%s' and '%s'" % (R, type(n)))
            return _cpow(float(self), float.__float__(n))
        if isinstance(n, RealNumberMP) and n._m == 0 and not n._special:
            return R(1)
        # (as Sage: against a double the coarser wins: an RDF exponent makes
        # a finer base's power RDF's, a Python float's a Python float; any
        # other real exponent goes to the base's field)
        from _sage_rdf import RealDoubleElement
        if R._prec > 53 and isinstance(n, RealDoubleElement):
            return _sa().RDF(self) ** n
        if R._prec > 53 and type(n) is float:
            return _cpow(float(self), n)
        if _is_expression(n):
            # (a symbolic exponent: the symbolic ring's power, as Sage:
            # RealField(100)(2)^x is 2.0000000000000000000000000000^x)
            return NotImplemented
        if type(n).__name__ in ("AlgebraicNumber", "NumberFieldElement"):
            # (in the field where the two meet, a complex one unless n's field is real: n.__rpow__)
            return NotImplemented
        x = self
        y = n if isinstance(n, RealNumberMP) else R(n)
        # (Sage's identities, whatever the operands' field: x^0 = 1 (NaN
        # too), 1^y = 1 (an infinity or NaN too), CORR-2F5-2)
        if not y._special and y._m == 0:
            return R(1)
        if not x._special and x == 1:
            return R(1)
        # (a complex power is in the complex field of the lower precision:
        # RealField(100)(-3.5)^RR(0.5) is in CC)
        P = min(R._prec, n._R._prec if isinstance(n, RealNumberMP) else 53 if isinstance(n, float) else R._prec)
        if x._special == "nan" or y._special == "nan":
            # (no real power: Sage's is a complex NaN, in that field)
            nan = float("nan")
            return ComplexField(P)(nan, nan)
        if x._special:
            # an infinite base: an infinity for a positive exponent, 0 for a
            # negative one (negative for -infinity to an odd one)
            pos = y._special == "+inf" or (not y._special and y._m > 0)
            # (bounded: a tiny exponent, e near -2^62, is no integer, HARD-FAB-1)
            odd = not y._special and y._e <= 0 and _mp_integral(y._m, y._e) and (y._m >> -y._e) % 2 == 1
            if not pos:
                # (-infinity to a negative odd power: -0)
                return RealNumberMP(R, 0, 0, None, x._special == "-inf" and odd)
            return RealNumberMP(R, 0, 0, "-inf" if x._special == "-inf" and odd else "+inf")
        if x._m == 0:
            # a zero base, as MPFR: 0 for a positive exponent, +infinity for
            # a negative one; -0 to an odd integer keeps its sign
            pos = y._special == "+inf" or (not y._special and y._m > 0)
            odd = not y._special and y._e <= 0 and _mp_integral(y._m, y._e) and (y._m >> -y._e) % 2 == 1
            neg = x._neg and odd
            if pos:
                return RealNumberMP(R, 0, 0, None, neg)
            return RealNumberMP(R, 0, 0, "-inf" if neg else "+inf")
        if x._m < 0 and y._special:
            if y._special == "nan":
                # (a complex NaN)
                nan = float("nan")
                return ComplexField(P)(nan, nan)
            # (|x| to an infinite power: no complex part, as Sage)
            a = -x
            return R(1) if a == 1 else a ** y
        if x._m < 0 and not y._special and _mp_integral(y._m, y._e):
            # a negative real to an integral real power: real, as Sage (an
            # even power when y has trailing zero bits: no 2^e-bit integer)
            return (-x) ** y if y._e > 0 else x ** (y._m >> -y._e)
        if x._m < 0:
            # a negative real to a real power: complex
            return ComplexField(P)(x) ** ComplexField(P)(n if isinstance(n, (RealNumberMP, float)) else y)
        if x._special or y._special or not x._m or x == 1:
            return (y * x.log()).exp()
        # exp(y log x), correctly rounded (Ziv): an error d in y log x is a
        # relative error d in the power, so y log x is computed with as many
        # more bits as its magnitude has (beyond 2^80 the power is past any
        # exponent and rounds to an infinity or zero)
        # (log2 |y log x| <= log2 |y| + log2 (|exponent of x| + 1), summed
        # rather than multiplied: |y| may be near the largest double)
        yf = abs(float(y))
        lx = abs(x._e + abs(x._m).bit_length()) + 1
        mag = min(80, max(0, math.ceil(math.log2(yf) + math.log2(lx)) + 2)) if 0 < yf < float("inf") else 80

        def fn(F):
            H = RealField(F._prec + mag)
            return F((H(y) * H(x).log()).exp())

        def exact(cm, ce):
            # x^y == c, y = n/d (d a power of 2)  <=>  c^d == x^n
            nd = _dyadic_ratio(y._m, y._e)
            if nd is None or cm <= 0:
                return None
            return _pow_eq(_odd2(cm, 1, ce), nd[1], _odd2(x._m, 1, x._e), nd[0])
        return _ziv_eval(R, fn, limit=4096, overflow=True, exact=exact)

    def __rpow__(self, b):
        if self._R._prec > 53 and type(b) is float:
            # (a Python float base to a finer field's power: a float, as Sage)
            return _cpow(b, float(self))
        if isinstance(b, complex):
            # (a Python complex base: Python's complex power above 53 bits,
            # the coarser complex field's below, CORR-3FE-1)
            return _real_complex_pow(self, self._R._prec, b, True)
        if _user_float(b):
            # (a user's float subclass, as in __pow__)
            if self._R._prec < 53:
                if float.__float__(b) == 0:
                    # (a zero base, as Sage: 0^y in the field, a complex NaN
                    # for y NaN, CORR-C9B-2)
                    R = self._R
                    if self._special == "nan":
                        nan = float("nan")
                        return ComplexField(R._prec)(nan, nan)
                    if not self._special and self._m == 0:
                        return R(1)
                    pos = self._special == "+inf" or (not self._special and self._m > 0)
                    return RealNumberMP(R, 0, 0) if pos else RealNumberMP(R, 0, 0, "+inf")
                raise TypeError("unsupported operand parent(s) for ^: '%s' and '%s'" % (type(b), self._R))
            return _cpow(float.__float__(b), float(self))
        return self._R(b) ** self

    # ---- comparison
    def _cmpq(self, o):
        """The sign of self - o, "nan" when unordered, None when o is not a
        number; infinities by their sign (a finite number, however large,
        is below +infinity: no float conversion)."""
        o = _rr_big_mp(o) or o
        if isinstance(o, RealNumberMP):
            if o._special or self._special:
                return _cmp_special(self._special, o._special)
            return _cmp_dyadic(self._m, self._e, o._m, o._e, 1)
        if isinstance(o, float) and (o != o or o in (float("inf"), float("-inf"))):
            return _cmp_special(self._special, "nan" if o != o else ("+inf" if o > 0 else "-inf"))
        try:
            b = _F(o) if not isinstance(o, float) else _F(o)
        except (TypeError, ValueError):
            return None
        if self._special:
            return _cmp_special(self._special, None)
        if _sage_exact(o):
            # (an integer or an element of QQ rounds to self's field first, as Sage's: RR(1/3) == 1/3; the rounding
            # itself, with no limit on their size. Any other object _F reads, a Fraction, a Decimal or a string, is
            # compared by its exact value)
            m, e = _round_q(b.numerator, b.denominator, self._R._prec, self._R._rnd)
            return _cmp_dyadic(self._m, self._e, m, e, 1)
        return _cmp_dyadic(self._m, self._e, b.numerator, 0, b.denominator)

    def _cmp_coerced(self, o):
        """_cmpq in the field where Sage compares the two: the coarser of two real fields, and self's for an integer
        or a rational number.  (_cmpq is by the exact values.)

        EXAMPLES::

            sage: r = RealField(100)(1)/3
            sage: r == 1/3, r == RR(1)/3, r > RR(1)/3, r >= RR(1)/3, N(pi, 100) == pi.n(), 1/3 == RR(1)/3
            (True, True, False, True, True, True)
            sage: r == RealField(100)(1/3) + RealField(100)(2)^-101, ComplexField(100)(1/3) == CC(1/3)
            (False, True)
            sage: x = 1.200000000000000; a = RealField(53, rnd='RNDU')(abs(x)); a == x, a > x  # by x's digits
            (False, False)
            sage: u = RealField(100)(2)^-1100; u == RDF(0), u == RR(0), 1/u == float('inf')  # a double's exponents
            (True, False, True)
        """
        if type(o) is _F:
            return None
        if type(o) is complex and self._R._prec < 53:
            sign = _complex_compare(self, o, None)
            return "nan" if sign is None else sign
        c = RealNumberMP._cmpq(self, o)
        if c is None or c == "nan" or self._special:
            return c
        # (rounding keeps the order, so the two are then in the same order or equal; a decimal literal's digits are
        # what is rounded, so it can differ from a number that has its value)
        R = self._R
        if not c and not (isinstance(self, _RealLiteralMP) or isinstance(o, _RealLiteralMP) or getattr(o, "_lit", None) is not None):
            return c
        b = _rr_big_mp(o) or o
        if isinstance(b, (RealNumberMP, float)):
            wide = isinstance(b, RealNumberMP)
            if R._prec > 53 and not wide and not isinstance(b, _rr_class()):
                # (a double, RDF's too, is met by self as a double, rounded its own way: 0 or an infinity past them)
                x, y = float(self), float.__float__(b)
                return (x > y) - (x < y)
            if wide and b._special or not wide and b in (float("inf"), float("-inf")):
                return c
            S = b._R if wide else _rr53()
            if S._prec == R._prec:
                return c
            if S._prec < R._prec:
                return RealNumberMP._cmpq(_to_real(S, self), b)
            return RealNumberMP._cmpq(self, _to_real(R, b if wide or getattr(b, "_lit_ambiguous", None) is None else _F(b)))
        if isinstance(o, int):
            return c if o.bit_length() <= R._prec else RealNumberMP._cmpq(self, _to_real(R, o))
        if c and o and self._m and isinstance(o, _F) and type(o) is not _F:  # (Python's own fractions: by value)
            n, d = o.numerator, o.denominator
            if n.bit_length() > _EXACT_BITS or d.bit_length() > _EXACT_BITS:
                if _cmp_dyadic(self._m - 1, self._e, n, 0, d) == _cmp_dyadic(self._m + 1, self._e, n, 0, d):
                    return c  # (more than a last digit apart: it doesn't round to self)
                _rational_bits(o)  # (refused, as its conversion is)
            m, e = _round_q(n, d, R._prec, R._rnd)
            return _cmp_dyadic(self._m, self._e, m, e, 1)
        return c

    def __eq__(self, o):
        if self._special == "nan":
            return False
        if isinstance(o, complex):
            z = complex(o)
            if z.imag or z != z:
                return False
            R = self._R
            if R._prec < 53:  # (in ComplexField(p), which rounds to nearest)
                return RealNumberMP._cmpq(self, _to_real(RealField_(R._prec, "RNDN"), z.real)) == 0
            return float(self) == z.real if type(o) is complex else self._cmp_coerced(_rr_class()(z.real)) == 0
        c = self._cmp_coerced(o)
        return NotImplemented if c is None else (c != "nan" and c == 0)

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __lt__(self, o):
        c = self._cmp_coerced(o)
        return NotImplemented if c is None else (c != "nan" and c < 0)

    def __le__(self, o):
        c = self._cmp_coerced(o)
        return NotImplemented if c is None else (c != "nan" and c <= 0)

    def __gt__(self, o):
        c = self._cmp_coerced(o)
        return NotImplemented if c is None else (c != "nan" and c > 0)

    def __ge__(self, o):
        c = self._cmp_coerced(o)
        return NotImplemented if c is None else (c != "nan" and c >= 0)

    # ---- integer parts
    def floor(self):
        """The greatest integer at most self.

        EXAMPLES::

            sage: RealField(100)(-2.5).floor(), RealField(100)(2.5).ceil()
            (-3, 3)
        """
        return _sa().Integer(self._floor())

    def _floor(self):
        """floor(m 2^e), exactly (an integer of at most 2^20 bits)."""
        if self._special:
            raise ValueError("cannot convert %s to an integer" % self)
        m, e = self._m, self._e
        if e >= 0:
            if e > _EXACT_BITS:
                raise NotImplementedError("the integer part of a real number with binary exponent %d (beyond 2^20) is not available in sagebrush" % (e + abs(m).bit_length()))
            return m << e
        if -e > abs(m).bit_length():
            return 0 if m >= 0 else -1
        return m >> -e

    def ceil(self):
        """The least integer at least self.

        EXAMPLES::

            sage: RealField(100)(2.1).ceil()
            3
        """
        return _sa().Integer(-(-self)._floor())

    ceiling = ceil

    def round(self):
        """The nearest integer (halves to even).

        EXAMPLES::

            sage: RealField(100)(2.5).round(), RealField(100)(-2.5).round(), RealField(100)(3.5).round()
            (2, -2, 4)
        """
        # (halves to even: floor(x + 1/2), less 1 at an exact odd tie)
        m, e = self._m, self._e
        if self._special or e >= 0:
            return _sa().Integer(self._floor())
        if -e > abs(m).bit_length() + 1:
            return _sa().Integer(0)
        f = (2 * m + (1 << -e)) >> (1 - e)
        if (2 * m + (1 << -e)) % (1 << (1 - e)) == 0 and f % 2:
            f -= 1
        return _sa().Integer(f)

    def trunc(self):
        """The integer part.

        EXAMPLES::

            sage: RealField(100)(-2.7).trunc()
            -2
        """
        return _sa().Integer(self._floor() if self._m >= 0 else -(-self)._floor())

    def frac(self):
        """self minus its integer part.

        EXAMPLES::

            sage: RealField(20)(2.75).frac()
            0.75000
        """
        if self._special == "nan":
            # (a new NaN, without -NaN's sign, as Sage's: #4628)
            return self._nan()
        if self._special in ("+inf", "-inf"):
            # (an infinity's: a zero with its sign, as MPFR's)
            return RealNumberMP(self._R, 0, 0, None, self._special == "-inf")
        if not self._special and (self._e >= 0 or not self._m):
            return RealNumberMP(self._R, 0, 0, None, self._signbit())
        r = self - self._R(int(self.trunc()))
        if not r._special and not r._m:
            # (an integer's is a zero with its sign: R(-3).frac() is -0)
            return RealNumberMP(self._R, 0, 0, None, self._signbit())
        return r

    def is_integer(self):
        """Whether an integer.

        EXAMPLES::

            sage: RealField(20)(3).is_integer(), RealField(20)(2.5).is_integer()
            (True, False)
        """
        if self._special:
            return False
        m, e = self._m, self._e
        if e >= 0 or m == 0:
            return True
        return -e <= abs(m).bit_length() and m % (1 << -e) == 0

    def _normal(self):
        """(m, e) with m of exactly the field's precision in bits (a finite nonzero number)."""
        m, e, p = self._m, self._e, self._R._prec
        k = abs(m).bit_length() - p
        return (m >> k, e + k) if k >= 0 else (m << -k, e + k)

    def ulp(self):
        """The unit in the last place: for 0 the smallest positive number, +infinity for an infinity, as MPFR's.

        EXAMPLES::

            sage: RealField(20)(1).ulp(), RealField(3)(-1).ulp()
            (1.9073e-6, 0.25)
            sage: RealField(3)(0).ulp().sign_mantissa_exponent(), RealField(3)('-infinity').ulp()
            ((1, 4, -4611686018427387906), +infinity)
        """
        p = self._R._prec
        if self._special:
            return RealNumberMP(self._R, 0, 0, "nan" if self._special == "nan" else "+inf")
        e = self._normal()[1]
        if not self._m or e < _EMIN - 1:
            # (never below the smallest positive number, 2^(EMIN - 1), as MPFR's)
            return RealNumberMP(self._R, 1 << (p - 1), _EMIN - p)
        return RealNumberMP(self._R, 1 << (p - 1), e - p + 1)

    def nextabove(self):
        """The next representable number above, as MPFR's: above a negative power of two the step halves
        (RealField(3)(-1).nextabove() is -7/8), above 0 the smallest positive number, above -infinity the most
        negative finite number.

        EXAMPLES::

            sage: RealField(3)(1).nextabove(), RealField(3)(-1).nextabove()
            (1.2, -0.88)
            sage: RealField(3)(0).nextabove().sign_mantissa_exponent(), RealField(3)('+infinity').nextabove()
            ((1, 4, -4611686018427387906), +infinity)
        """
        R, p = self._R, self._R._prec
        if self._special == "nan" or self._special == "+inf":
            return self
        if self._special == "-inf":
            return RealNumberMP(R, -((1 << p) - 1), _EMAX - p)
        if not self._m:
            return RealNumberMP(R, 1 << (p - 1), _EMIN - p)
        m, e = self._normal()
        if m > 0:
            # (past the largest number: +infinity)
            if m == (1 << p) - 1:
                # (the top of a binade: the next power of two, its mantissa normalized, 2^(p-1) 2^(e+1), as MPFR's;
                # past the largest number, +infinity)
                return RealNumberMP(R, 0, 0, "+inf") if e == _EMAX - p else RealNumberMP(R, 1 << (p - 1), e + 1)
            return RealNumberMP(R, m + 1, e)
        if m == -(1 << (p - 1)):
            # (at a negative power of two the binade below has half the step; past the smallest, -0)
            if e == _EMIN - p:
                return RealNumberMP(R, 0, 0, None, True)
            return RealNumberMP(R, -((1 << p) - 1), e - 1)
        return RealNumberMP(R, m + 1, e)

    def nextbelow(self):
        """The next representable number below: -(-self).nextabove().

        EXAMPLES::

            sage: RealField(3)(1).nextbelow(), RealField(3)(-1).nextbelow()
            (0.88, -1.2)

        At the top of a binade the mantissa is normalized, as MPFR's::

            sage: RealField(3)('1.75').nextabove().sign_mantissa_exponent(), RealField(3)('-1.75').nextbelow().sign_mantissa_exponent()
            ((1, 4, -1), (-1, 4, -1))
        """
        return -((-self).nextabove())

    # ---- functions
    def sqrt(self, extend=True, all=False):
        """The square root (complex for negative numbers).

        EXAMPLES::

            sage: RealField(100)(2).sqrt(), RealField(30)(-4).sqrt()
            (1.4142135623730950488016887242, 2.0000000*I)

        Both roots with all=True; a negative number's is in the complex field, its parts rounded to nearest whatever
        this field's rounding, as Sage's; and at 53 bits it keeps MPFR's exponent range::

            sage: RealField(3)(4).sqrt(all=True), RealField(3)('-infinity').sqrt(all=True)
            ([2.0, -2.0], [+infinity*I, -infinity*I])
            sage: RealField(80)('+infinity').sqrt(all=True), RealField(80)(0).sqrt(all=True)
            ([+infinity, -infinity], [0.00000000000000000000000])
            sage: RealField(3, rnd='RNDU')(-3).sqrt().real().parent().rounding_mode()
            'RNDN'
            sage: RR('-1e-800').sqrt().imag(), RR('-1e800').sqrt().imag()
            (1.00000000000000e-400, 1.00000000000000e400)
        """
        R = self._R
        if self._special == "nan":
            # (a new NaN, without -NaN's sign, and with all=True its negation, as Sage's: #4628)
            r = self._nan()
            return [r, -r] if all else r
        if self._special == "-inf" or self._m < 0:
            if not extend:
                raise ValueError("negative number has no real square root")
            # (in the complex field, rounded to nearest whatever this field's rounding: RealField(2, rnd='RNDU')(-3)'s
            # is 3/2*I, not 2*I; sqrt(-infinity) is +infinity*I, not -infinity)
            r = (-RealField_(R._prec)(self)).sqrt()
            z = _complex_result(R._prec, R(0), r)
            return [z, -z] if all else z
        if self._m == 0:
            # (0 has one root, +infinity two)
            return ([self, -self] if self._special else [self]) if all else self
        m, e = self._m, self._e
        if e % 2:
            m <<= 1
            e -= 1
        p = R._prec
        shift = max(0, 2 * p + 4 - m.bit_length())
        if shift % 2:
            shift += 1
        s = math.isqrt(m << shift)
        exact = s * s == (m << shift)
        # s 2^((e - shift)/2), with a sticky bit for the rounding
        mm = 2 * s + (0 if exact else 1)
        mo, eo = _round_q(mm, 1, p, R._rnd, (e - shift) // 2 - 1)
        r = RealNumberMP(R, mo, eo)
        return [r, -r] if all else r

    def _fix(self, W):
        return _fx(self._m, self._e, W)

    def _W(self, extra=30):
        return self._R._prec + extra + max(0, self._e + abs(self._m).bit_length())

    def _nan(self):
        return RealNumberMP(self._R, 0, 0, "nan")

    def _mag(self):
        """floor(log2 |self|) + 1 (self nonzero and finite)."""
        return self._e + abs(self._m).bit_length()

    def _small(self, name):
        """The correctly rounded name(self) when self is so small that the
        function is x or 1 to far below the last place, else None:
        f(x) = x (1 + c x^2 + ...) or 1 + c x^2 + ... (exp: 1 + x + ...),
        so the value is x or 1 nudged by the sign of c x."""
        if self._special or not self._m:
            return None
        R, E = self._R, self._mag()
        p = R._prec
        if name in _ODD:
            if E > -(p // 2) - 4:
                return None
            d = _ODD[name] if self._m > 0 else -_ODD[name]
            return _nudge(R, self._m, self._e, d)
        if name == "exp" or name in _NEAR:
            if E > -(p + 3):
                return None
            return _nudge(R, self._m, self._e, _NEAR[name]) if name in _NEAR else _nudge(R, 1, 0, 1 if self._m > 0 else -1)
        if E > -(p // 2) - 4:
            return None
        return _nudge(R, 1, 0, _EVEN[name])

    def exp(self):
        """e^self.

        EXAMPLES::

            sage: RealField(100)(1).exp()
            2.7182818284590452353602874714
            sage: RealField(100)(10^6).exp(), RealField(100)(2^70).exp()
            (3.0332153968020875450864021414e434294, +infinity)
        """
        t = self._small("exp")
        if t is not None:
            return t
        R = self._R
        if self._special:
            return {"+inf": self, "-inf": R(0)}.get(self._special, self._nan())
        if self._m == 0:
            return R(1)
        mag = self._e + abs(self._m).bit_length()
        if mag > 9:
            # (|x| >= 512: by range reduction, not a fixed-point series with
            # |x| / log 2 more bits, which took minutes for gamma(10^6))
            if mag >= 64:
                # |x| >= 2^63 > EMAX log 2: overflow, or underflow
                return RealNumberMP(R, 1, _EMAX + 8) if self._m > 0 else RealNumberMP(R, 1, _EMIN - 8)
            return _exp_big(self, R)
        # the result has about |x|/ln 2 integer bits: enough fraction bits
        W = R._prec + 30 + max(0, int(abs(float(self)) * 1.4427) + 2)
        return R._ziv(lambda W: _exp_fx(self._fix(W), W), W)

    def log(self, base=None):
        """The natural logarithm (or to the given base), rounded once; of a
        negative number, the principal value in ComplexField(p).

        EXAMPLES::

            sage: RealField(100)(2).log(), RealField(30)(8).log(2)
            (0.69314718055994530941723212146, 3.0000000)
            sage: RealField(100)(1/3).log(10), RealField(100)(1000).log(10)
            (-0.47712125471966243729502790325, 3.0000000000000000000000000000)
            sage: RealField(100)(-8).log(2)
            3.0000000000000000000000000000 + 4.5323601418271938096276829457*I

        An exact result is exact in every rounding mode::

            sage: RealField(100, rnd='RNDA')(2^-100).log(1/2)  # sagebrush only
            100.00000000000000000000000000
        """
        import _sage_log
        R = self._R
        if self._special == "nan":
            return self._nan()
        x = _log_number(self)
        b = _log_base(_complex_mp_field(R._prec) if x[0] == -1 or x == _sage_log.NINF else None, R, base)
        if b is None:
            v = _sage_log.real_log(x, R._prec, _LOG_MODES[R._rnd])
        elif isinstance(b, tuple) and len(b) == 2:
            v = _sage_log.complex_log_base((x, _sage_log.PZERO), b, R._prec)
        else:
            v = _sage_log.real_log_base(x, b, R._prec, _LOG_MODES[R._rnd])
        return _log_result(R, v)

    ln = log

    def log2(self):
        """The logarithm to base 2.

        EXAMPLES::

            sage: RealField(30)(8).log2()
            3.0000000
        """
        return self.log(2)

    def log10(self):
        """The logarithm to base 10.

        EXAMPLES::

            sage: RealField(30)(1000).log10()
            3.0000000
        """
        return self.log(10)

    def exp2(self):
        """2^self.

        EXAMPLES::

            sage: RealField(100)(1/3).exp2(), RealField(30)(-1).exp2()
            (1.2599210498948731647672106073, 0.50000000)
        """
        return self._R(2) ** self

    def expm1(self):
        """e^self - 1, without the loss of digits at small numbers.

        EXAMPLES::

            sage: RealField(100)(10^-20).expm1(), RealField(30)(-infinity).expm1()
            (1.0000000000000000000050000000e-20, -1.0000000)
        """
        return self if not self._m and not self._special else self._R(self._hyp()(self).exp() - 1)

    def log1p(self):
        """The logarithm of 1 + self, without the loss of digits at small
        numbers; below -1 the principal value in ComplexField(p).

        EXAMPLES::

            sage: RealField(100)(10^-20).log1p(), RealField(30)(-1).log1p()
            (9.9999999999999999999500000000e-21, -infinity)
        """
        if self._cmpq(-1) < 0:
            return (RealField(self._R._prec + 30 + max(0, self._mag()))(self) + 1).log().n(self._R._prec)
        return self if not self._m and not self._special else self._R((self._hyp()(self) + 1).log())

    def _trig_W(self):
        # tiny arguments: sin x is about x, so -log2|x| more fixed-point
        # bits keep the relative precision (sin(2^-300) is not 0)
        if self._m and not self._special and self._mag() > _TRIG_MAX_MAG:
            # (reducing x mod pi needs pi to as many bits as x has before
            # the point: seconds at 2^15, minutes at 2^17)
            raise NotImplementedError("the sine and cosine of a number of magnitude 2^%d (above 2^%d) are not available in sagebrush yet"
                                      % (self._mag(), _TRIG_MAX_MAG))
        return self._R._prec + 30 + (max(0, -self._mag()) if self._m else 0)

    def _trig(self):
        W = self._trig_W()
        return _sincos_fx(self._fix(W), W), W

    def sin(self):
        """The sine.

        EXAMPLES::

            sage: RealField(100)(1).sin()
            0.84147098480789650665250232163
        """
        t = self._small("sin")
        if t is not None:
            return t
        if self._special:
            return self._nan()
        if self._m == 0:
            return self
        W = self._trig_W()
        return self._R._ziv(lambda W: _sincos_fx(self._fix(W), W)[0], W)

    def cos(self):
        """The cosine.

        EXAMPLES::

            sage: RealField(100)(1).cos()
            0.54030230586813971740093660744
        """
        t = self._small("cos")
        if t is not None:
            return t
        if self._special:
            return self._nan()
        if self._m == 0:
            return self._R(1)
        W = self._trig_W()
        return self._R._ziv(lambda W: _sincos_fx(self._fix(W), W)[1], W)

    def tan(self):
        """The tangent.

        EXAMPLES::

            sage: RealField(100)(1).tan()
            1.5574077246549022305069748075
        """
        t = self._small("tan")
        if t is not None:
            return t
        if self._special:
            return self._nan()
        if self._m == 0:
            return self
        (s, c), W = self._trig()
        return self._R(_F(s, c))

    def sec(self):
        """The secant.

        EXAMPLES::

            sage: RealField(100)(1).sec()
            1.8508157176809256179117532414
            sage: RealField(7)(1).sec().exact_rational()
            59/32
        """
        if self._special or not self._m:
            return 1 / self.cos()
        # (1/cos x, rounded once: 1 / self.cos() rounded cos first, B77 item 19)
        return _ziv_eval(self._R, lambda F: 1 / F(self).cos())

    def csc(self):
        """The cosecant.

        EXAMPLES::

            sage: RealField(100)(1).csc()
            1.1883951057781212162615994524
        """
        if self._special or not self._m:
            return 1 / self.sin()
        # (1/sin x, rounded once, as sec)
        return _ziv_eval(self._R, lambda F: 1 / F(self).sin())

    def cot(self):
        """The cotangent.

        EXAMPLES::

            sage: RealField(100)(1).cot()
            0.64209261593433070300641998659
        """
        if self._special:
            return self._nan()
        (s, c), W = self._trig()
        return self._R(_F(c, s))

    def arctan(self):
        """The arctangent.

        EXAMPLES::

            sage: RealField(100)(1).arctan()
            0.78539816339744830961566084582
        """
        t = self._small("arctan")
        if t is not None:
            return t
        R = self._R
        if self._special:
            sgn = {"+inf": 1, "-inf": -1}.get(self._special)
            return _ziv_eval(R, lambda F: sgn * F.pi() / 2) if sgn else self._nan()
        if self._m == 0:
            return self
        if self._mag() > R._prec + 10:
            # pi/2 - 1/x + 1/(3 x^3) - ...: the cubic term is far below
            sgn = 1 if self._m > 0 else -1
            a = abs(self)
            return _ziv_eval(R, lambda F: sgn * (F.pi() / 2 - 1 / F(a)))
        W = R._prec + 30 + max(0, -(self._e + abs(self._m).bit_length()))
        return R._ziv(lambda W: _atan_fx(self._fix(W), W), W)

    atan = arctan

    def arcsin(self):
        """The arcsine.

        EXAMPLES::

            sage: RealField(100)(1/2).arcsin()
            0.52359877559829887307710723055
            sage: RealField(100)(5).arcsin()
            NaN
        """
        t = self._small("arcsin")
        if t is not None:
            return t
        R = self._R
        if self._special:
            return self._nan()
        if self._m == 0:
            # (+-0 itself: arcsin(-0) is -0)
            return self
        c = abs(self)._cmpq(1)
        if c > 0:
            # (outside [-1, 1]: NaN, as Sage's real arcsin)
            return self._nan()
        sgn = 1 if self._m > 0 else -1
        if c == 0:
            # (+-pi/2 rounded in R's direction itself: pi/2 rounded and then
            # negated rounds -1's the wrong way, B77 item 20)
            return _ziv_eval(R, lambda F: sgn * F.pi() / 2)

        def fn(F):
            x = F(self)
            # (1 - x^2 as (1 - x)(1 + x): no cancellation near +-1)
            return _to_real(F, x / ((1 - x) * (1 + x)).sqrt()).arctan()
        return _ziv_eval(R, fn)

    asin = arcsin

    def arccos(self):
        """The arccosine.

        EXAMPLES::

            sage: RealField(100)(1/2).arccos()
            1.0471975511965977461542144611
        """
        R = self._R
        if self._special or abs(self)._cmpq(1) > 0:
            # (outside [-1, 1]: NaN, as Sage)
            return self._nan()
        H = RealField(R._prec + 30)
        return R(H.pi() / 2 - H(self).arcsin())

    acos = arccos

    def _arctan2(self, x):
        """atan2(self, x)."""
        R = self._R
        # (always this class: RealField(53) is RR, of doubles, which _m below does not reach; RealField(3)(-1).log()
        # took this path at 23 + 30 bits)
        H = RealField_(R._prec + 30)
        y, x = H(self), H(x)
        if x._m == 0:
            if y._m == 0:
                return R(0)
            return R(H.pi() / 2 * (1 if y._m > 0 else -1))
        a = (y / x).arctan()
        if x._m < 0:
            a = a + H.pi() if y._m >= 0 else a - H.pi()
        return R(a)

    def sinh(self):
        """The hyperbolic sine.

        EXAMPLES::

            sage: RealField(100)(1).sinh()
            1.1752011936438014568823818506
        """
        t = self._small("sinh")
        if t is not None:
            return t
        if self._special == "nan":
            # (a new NaN, without -NaN's sign, as Sage's: #4628)
            return self._nan()
        if self._special or self._m == 0:
            return self  # (sinh of +-oo is itself)
        big = self._big_hyp()
        if big is not None:
            return big
        H = self._hyp()
        t = H(self).exp()
        return self._R((t - 1 / t) / 2)

    def _big_hyp(self, even=False):
        """sinh (cosh if even) for |x| >= 512 and |x| > p + 64: +-e^|x| / 2,
        the other exponential below 2^-(2.88 (p + 64)) relative, rounded
        once with the halving inside (exp(x) / 2 overflowed first at the top
        of the range), overflow by the field's rounding mode."""
        R = self._R
        if self._mag() <= 9 or abs(self)._cmpq(R._prec + 64) <= 0:
            return None
        sign = 1 if (even or self._m > 0) else -1
        if self._mag() >= 64:
            return RealNumberMP(R, sign, _EMAX + 8)
        return _exp_big(abs(self), R, shift=-1, sign=sign)

    def cosh(self):
        """The hyperbolic cosine.

        EXAMPLES::

            sage: RealField(100)(1).cosh()
            1.5430806348152437784779056208

        Near the top of the exponent range cosh x is e^x/2 to far below its
        last place, finite whenever that is (Sage gives +infinity for this
        x, at which its sinh is finite: e^x/2 is 0.59 times the largest
        100-bit number)::

            sage: x = RealField(100)(878668439483319573475365403401) / 2^38
            sage: x.cosh() == x.sinh(), x.cosh().is_infinity()  # sagebrush only (Sage: False, True)
            (True, False)
        """
        t = self._small("cosh")
        if t is not None:
            return t
        if self._special:
            return self._nan() if self._special == "nan" else RealNumberMP(self._R, 0, 0, "+inf")
        big = self._big_hyp(even=True)
        if big is not None:
            return big
        H = RealField(self._R._prec + 30)
        t = H(self).exp()
        return self._R((t + 1 / t) / 2)

    def tanh(self):
        """The hyperbolic tangent.

        EXAMPLES::

            sage: RealField(100)(1).tanh()
            0.76159415595576488811945828260
        """
        t = self._small("tanh")
        if t is not None:
            return t
        if self._m == 0 and not self._special:
            return self
        if self._special:
            return {"+inf": self._R(1), "-inf": self._R(-1)}.get(self._special, self._nan())
        if self._mag() > 40:
            # 1 - 2 e^(-2|x|): between 1 - 2^-(p+12) and 1, rounded as that is
            p = self._R._prec
            v = RealField(p + 20)(1) - RealField(p + 20)(_F(1, 1 << (p + 12)))
            return self._R(v if self._m > 0 else -v)
        H = self._hyp()
        t = H(2 * H(self)).exp()
        return self._R((t - 1) / (t + 1))

    def arcsinh(self):
        """The inverse hyperbolic sine.

        EXAMPLES::

            sage: RealField(100)(1).arcsinh()
            0.88137358701954302523260932498
        """
        t = self._small("arcsinh")
        if t is not None:
            return t
        if self._special == "nan":
            # (a new NaN, without -NaN's sign, as Sage's: #4628)
            return self._nan()
        if self._special or self._m == 0:
            return self
        if self._m < 0:
            # odd: x + sqrt(x^2 + 1) cancels for x < 0 (asinh(-2^300) was -oo)
            return self._R(-(RealField(self._R._prec + 30)(-self).arcsinh()))
        H = self._hyp()
        x = H(self)
        return self._R((x + (x * x + 1).sqrt()).log())

    def arccosh(self):
        """The inverse hyperbolic cosine.

        EXAMPLES::

            sage: RealField(100)(2).arccosh()
            1.3169578969248167086250463473
        """
        if self._special == "+inf":
            return self
        if self._special or self._cmpq(1) < 0:
            # (below 1: NaN, as Sage)
            return self._nan()
        if self._cmpq(1) == 0:
            return self._R(0)
        # log(x + sqrt((x - 1)(x + 1))) is about sqrt(2 (x - 1)) near 1: log's
        # absolute error there is relative error times 2^(-mag/2), so the
        # working precision gains half of x - 1's leading zero bits (B77 item
        # 21: RealField(80)(1 + 2^-78) was off in its last digits)
        d = RealField(self._R._prec + 64)(self) - 1
        boost = max(0, -d._mag()) // 2 + 8 if d._m else 0

        def fn(F):
            G = RealField(F._prec + boost)
            x = G(self)
            # (x - 1)(x + 1): x^2 - 1 cancels near 1
            return F((x + ((x - 1) * (x + 1)).sqrt()).log())
        return _ziv_eval(self._R, fn)

    def arctanh(self):
        """The inverse hyperbolic tangent.

        EXAMPLES::

            sage: RealField(100)(1/2).arctanh()
            0.54930614433405484569762261846
        """
        t = self._small("arctanh")
        if t is not None:
            return t
        if self._m == 0 and not self._special:
            return self
        if self._special:
            return self._nan()
        c = abs(self)._cmpq(1)
        if c > 0:
            # (outside [-1, 1]: NaN, as Sage)
            return self._nan()
        if c == 0:
            return RealNumberMP(self._R, 0, 0, "+inf" if self._m > 0 else "-inf")
        H = self._hyp()
        x = H(self)
        return self._R(((1 + x) / (1 - x)).log() / 2)

    def _hyp(self):
        """The working field for a hyperbolic function: -log2|x| more bits for
        tiny x, whose 1 + x or e^x - e^-x cancels (sinh(2^-300) was 0, the
        systematic review's R2-NUM-F9)."""
        return RealField(self._R._prec + 30 + (max(0, -self._mag()) if self._m else 0))

    def nth_root(self, n, algorithm=0):
        """The real n-th root, rounded once; n is cut to an integer.  algorithm
        must be a number, and has no other effect.

        EXAMPLES::

            sage: RealField(100)(2).nth_root(3)
            1.2599210498948731647672106073
            sage: RealField(7, rnd='RNDZ')(1/64).nth_root(3).exact_rational()
            1/4
            sage: RealField(60)('-0').nth_root(2), RealField(60)('-inf').nth_root(3)
            (-0.00000000000000000, -infinity)
        """
        import _sage_nthroot
        return _sage_nthroot.real_number_root(self, n, algorithm)

    def gamma(self):
        """The gamma function (by Stirling's series after shifting).

        EXAMPLES::

            sage: RealField(53)(5).gamma(), RealField(100)(1/2).gamma()
            (24.0000000000000, 1.7724538509055160272981674833)
            sage: RealField(100)(10^6).gamma()
            8.2639316883312400623766461032e5565702
        """
        R = self._R
        if self._special:
            # Gamma(+infinity) = +infinity; -infinity and NaN give NaN
            return self if self._special == "+inf" else self._nan()
        if not self._special and self._m and self._mag() < -(R._prec + 40):
            # Gamma(x) = 1/x - euler_gamma + O(x), the O(x) term below 2^-2(p+40)
            # relative.  When 1/x is a power of 2 it is a rounding boundary
            # and the value lies just below it (by about euler_gamma, far
            # below its last place): it is rounded from that, analytically,
            # not by working precision growing toward the input's exponent.
            # Otherwise 1/x is not dyadic, at relative distance >= 2^-(2p+1)
            # from every boundary, and the checked evaluation settles.
            a = abs(self._m)
            if a & (a - 1) == 0:
                t = a.bit_length() - 1
                return _nudge(R, 1 if self._m > 0 else -1, -(self._e + t), -1)
            return _ziv_eval(R, lambda F: 1 / F(self) - F.euler_constant(), overflow=True)
        v = _gamma(self._q(), R._prec)
        if not self._special and getattr(v, "_special", None) in ("+inf", "-inf"):
            # the working field overflowed: the value is beyond the range,
            # rounded in this field's direction (the largest number toward 0)
            return RealNumberMP(R, 1 if v._special == "+inf" else -1, _EMAX + 8)
        if (not self._special and self._m < 0 and isinstance(v, RealNumberMP)
                and not v._special and (not v._m or v._mag() < _EMIN + 64)):
            # the reflection Gamma(x) = pi / (sin(pi x) Gamma(1 - x)) with
            # Gamma(1 - x) overflowed (a zero: Gamma has none) or nearly so:
            # |Gamma(x)| is near or below 2^EMIN, where the working field's
            # value is not reliable; it is taken from log |Gamma(x)|
            if (1 - self)._cmpq(128) < 0:
                raise NotImplementedError("Gamma(%s) at the bottom of the exponent range is not available in sagebrush yet" % self)
            return _gamma_reflected(self)
        return R(v)

    def log_gamma(self):
        """The logarithm of the gamma function; of a negative number, its
        principal branch log |Gamma(x)| + pi floor(x) I in ComplexField(p)
        (not log(gamma(x))).

        EXAMPLES::

            sage: RealField(100)(10).log_gamma()
            12.801827480081469611207717875
            sage: RealField(100)(-2.1).log_gamma()  # sagebrush only
            1.5317138081950864826801495456 - 9.4247779607693797153879301498*I
            sage: RealField(100)(10^6).log_gamma()
            1.2815504569147611659976971785e7
            sage: R = RealField(100, rnd='RNDZ'); x = R(2)^(2^62 - 2); x.log_gamma() / x
            1.9999999999999999999999999999
            sage: R(oo).log_gamma(), R(oo).gamma(), R(-oo).gamma()
            (+infinity, +infinity, NaN)
            sage: R(0).log_gamma(), R(-3).log_gamma()
            (+infinity, NaN + NaN*I)
        """
        import _sage_log
        R = self._R
        if self._special == "nan":
            # (a new NaN, without -NaN's sign, as Sage's: #4628)
            return self._nan()
        return _log_result(R, _sage_log.real_log_gamma(_log_number(self), R._prec, _LOG_MODES[R._rnd]))

    def __round__(self, n=None):
        return round(float(self), n) if n is not None and _operator.index(n) else int(self.round())

    def _shift(self, n, op):
        """self 2^n (2^-n for >>), as Sage's: n an integer (an integral
        real or rational too) with |n| < 2^63; a zero keeps its sign, an
        infinity or NaN is itself."""
        k = _shift_count(n, op)
        if abs(k) > (1 << 63) - 1:
            raise OverflowError("n (=%d) must be <= 9223372036854775807" % abs(k))
        if self._special or not self._m:
            return self
        return RealNumberMP(self._R, self._m, self._e + (k if op == "<<" else -k))

    def __lshift__(self, n):
        return self._shift(n, "<<")

    def __rshift__(self, n):
        return self._shift(n, ">>")

    def real(self):
        """The number itself.

        EXAMPLES::

            sage: RealField(30)(2).real()
            2.0000000
        """
        return self

    def imag(self):
        """0.

        EXAMPLES::

            sage: RealField(30)(2).imag()
            0
        """
        return _sa().Integer(0)

    def conjugate(self):
        """The number itself.

        EXAMPLES::

            sage: RealField(30)(2).conjugate()
            2.0000000
        """
        return self


def _mp_integral(m, e):
    """Whether m 2^e is an integer, without a 2^-e-bit integer: a nonzero
    value below 1 (-e past m's bits; e may be near -2^62) is not."""
    if e >= 0:
        return True
    return -e <= abs(m).bit_length() and m & ((1 << -e) - 1) == 0


def _remainder_dyadic(ma, ea, mb, eb):
    """The remainder of a = ma 2^ea by b = mb 2^eb (both nonzero) to the
    nearest quotient, ties to an even one (IEEE's and MPFR's remainder, as
    Sage's %), exactly: (m, e), m possibly 0, with the sign of a.  The
    quotient's bits are never formed: a far larger a is reduced modulo 2|b|
    with a modular power of 2, and a far smaller a is its own remainder."""
    sa = -1 if ma < 0 else 1
    A, B = abs(ma), abs(mb)
    if ea + A.bit_length() < eb + B.bit_length() - 1:
        # |a| < |b| / 2
        return ma, ea
    e = min(ea, eb)
    # (eb - e is at most A's bit length + 1 here: Y is bounded)
    Y = B << (eb - e)
    if ea > e:
        R2 = A % (2 * Y) * pow(2, ea - e, 2 * Y) % (2 * Y)
    else:
        R2 = A % (2 * Y)
    # R2 = q Y + r with the quotient's parity q, r in [0, Y)
    odd = R2 >= Y
    r = R2 - Y if odd else R2
    if 2 * r > Y or (2 * r == Y and odd):
        r -= Y
    return sa * r, e


def _mp_remainder(a, b, R):
    """a % b for numbers a, b of the field R, as Sage: the remainder to the
    nearest quotient (exact, so in R); NaN for an infinite a, a zero b or a
    NaN, a itself for an infinite b or a zero a."""
    if a._special == "nan" or b._special == "nan" or a._special or (not b._special and not b._m):
        return RealNumberMP(R, 0, 0, "nan")
    if b._special or not a._m:
        return a
    m, e = _remainder_dyadic(a._m, a._e, b._m, b._e)
    if not m:
        # (a zero remainder has the sign of a, as MPFR's: -3 % 3 is -0)
        return RealNumberMP(R, 0, 0, None, a._m < 0)
    return RealNumberMP(R, *_round_int(m, e, R._prec, R._rnd))


def _double_remainder(a, b):
    """a % b for doubles, as Sage's RR: _mp_remainder's rules, a zero
    remainder with the sign of a."""
    inf = float("inf")
    if a != a or b != b or a in (inf, -inf) or b == 0:
        return float("nan")
    if b in (inf, -inf) or a == 0:
        return a
    na, da = a.as_integer_ratio()
    nb, db = b.as_integer_ratio()
    m, e = _remainder_dyadic(na, 1 - da.bit_length(), nb, 1 - db.bit_length())
    return math.ldexp(float(m), e) if m else math.copysign(0.0, a)


def _user_float(o):
    """o is a float subclass that is none of Sage's real types (a user's
    class): Sage computes with its value, never calling its __float__."""
    if not isinstance(o, float) or type(o) is float:
        return False
    import _sage_lang
    from _sage_rdf import RealDoubleElement
    return not isinstance(o, (_sage_lang.RealNumber, RealDoubleElement))


def _shift_count(n, op):
    """The integer count of a shift, as Sage converts it (CORR-3B5-1): an
    int's own value (bool and int subclasses too, no hook); a float's int()
    (its __int__, Python's errors for NaN and infinity), refused unless
    equal to it; an integral real or rational; an integer str or bytes;
    anything else refused (no ratio hook is read)."""
    bad = "unsupported operands for %s" % op
    if isinstance(n, int):
        return int.__int__(n)
    if isinstance(n, float):
        k = int(n)
        # (Sage compares with ==: a subclass's __eq__ runs, CORR-603-1)
        if not (n == k):
            raise TypeError(bad)
        return k
    if isinstance(n, RealNumberMP):
        if n._special or not n.is_integer():
            raise TypeError(bad)
        return int(n._q())
    if isinstance(n, _F):
        if n.denominator != 1:
            raise TypeError(bad)
        return n.numerator
    if isinstance(n, (str, bytes)):
        k = _sage_int_text(n)
        if k is None:
            raise TypeError(bad)
        return k
    raise TypeError(bad)


# Whitespace in Sage's integer text (C's isspace: ASCII only)
_INT_WS = frozenset(" \t\n\r\x0b\x0c")
# The longest significant-digit string whose value is formed to name an
# out-of-range count in the error, as Sage does; past it the error says
# only the bound (forming it is the work a long text must not cause)
_INT_TEXT_NAMED = 4300


def _sage_int_text(n):
    """The integer Sage reads from the text n (a str or bytes, subclasses by
    their native characters: no hook runs), or None when Sage refuses it,
    in one pass with no copy (CORR-D6A-1, daybreak2's limits HOLD):
    underscores, and ASCII whitespace among the digits, are ignored; before
    the digits one sign; a 0x, 0o or 0b prefix (either case) counts only
    when nothing but spaces, underscores and the sign precede it, else the
    text is decimal (a leading 0 too).  A count past 2^63 - 1 stops being
    accumulated as soon as it is: OverflowError, naming it as Sage does when
    it has at most _INT_TEXT_NAMED significant digits."""
    chars = str.__iter__(n) if isinstance(n, str) else map(chr, bytes.__iter__(n))
    LIMIT = (1 << 63) - 1
    neg = False
    signed = False
    tabbed = False      # a whitespace other than a space before the digits
    base = 0            # 0 until the base is known
    pend0 = False       # a first 0 that may begin a prefix
    v = 0
    sig = 0             # significant digits
    over = False
    digits = ""
    for c in chars:
        if c == "_":
            continue
        if base == 0 and not pend0:
            # before the digits
            if c in _INT_WS:
                if c != " ":
                    tabbed = True
                continue
            if c in "+-":
                if signed:
                    return None
                signed, neg = True, c == "-"
                continue
            if c == "0":
                pend0 = True
                continue
            base, digits = 10, "0123456789"
        elif pend0:
            pend0 = False
            if c in "xXoObB":
                if tabbed:
                    return None
                base = {"x": 16, "o": 8, "b": 2}[c.lower()]
                digits = "0123456789abcdef"[:base]
                sig = -1      # (no digit yet after the prefix)
                continue
            base, digits = 10, "0123456789"
            sig = 0           # (the leading 0 is a digit)
            if c in _INT_WS:
                continue
        if c in _INT_WS:
            continue
        d = digits.find(c.lower())
        if d < 0:
            return None
        if sig < 0:
            sig = 0
        if sig == 0 and d == 0:
            continue          # (a leading zero; the number has a digit)
        sig += 1
        if not over:
            v = v * base + d
            if v > LIMIT:
                over = True
    if pend0:
        return 0
    if base == 0 or sig < 0:
        return None           # (no digit, or a prefix without one)
    if over:
        if sig <= _INT_TEXT_NAMED:
            raise OverflowError("n (=%d) must be <= 9223372036854775807" % _sage_int_value(n))
        raise OverflowError("n must be <= 9223372036854775807 (a count of %d digits)" % sig)
    return -v if neg else v


def _sage_int_value(n):
    """The absolute value of the valid integer text n of at most
    _INT_TEXT_NAMED significant digits, for the error: a second pass that
    keeps only the significant digits (leading zeros and padding are not
    copied)."""
    base = 10
    seen0 = False
    keep = []
    for c in (str.__iter__(n) if isinstance(n, str) else map(chr, bytes.__iter__(n))):
        if c in _INT_WS or c in "_+-":
            continue
        if not keep:
            if c in "xXoObB" and seen0 and base == 10:
                base = {"x": 16, "o": 8, "b": 2}[c.lower()]
                continue
            if c == "0":
                seen0 = True
                continue
        keep.append(c)
    return int("".join(keep), base) if keep else 0


def _cparts(v):
    """(v is zero, v's parts are finite) for a CC or ComplexField number,
    from its parts (no double conversion: 1e-1000000 is no zero)."""
    if isinstance(v, ComplexNumberMP):
        re, im = v._re, v._im
        return (not re._special and not re._m and not im._special and not im._m), not (re._special or im._special)
    c = complex(v)
    return c == 0, math.isfinite(c.real) and math.isfinite(c.imag)


def _real_complex_pow(x, prec, z, rev=False):
    """x^z (z^x if rev) for a real x of precision prec and a CC or
    ComplexField(q) number z, as Sage: in the complex field of the lower
    precision (RealField(30)(2)^CC(3) is in ComplexField(30), RDF(2)^CC(3)
    in CC), CORR-726-2. A Python complex z against 53 bits or more is
    Python's complex power, as Sage (RR(2)^complex(3,0) is (8+0j)),
    CORR-3FE-1."""
    import _sage_matrix
    if isinstance(z, complex) and not isinstance(z, _sage_matrix.ComplexNumber) and prec >= 53:
        c = complex(float.__float__(x) if isinstance(x, float) else float(x), 0.0)
        a, b = (z, c) if rev else (c, z)
        if b != 0 and any(math.isinf(t) for t in (a.real, a.imag, b.real, b.imag)):
            # (Python's errors for these, OverflowError or ZeroDivisionError,
            # differ from sagebrush's complex power: refused)
            raise NotImplementedError("a complex power of an infinite number is not available in sagebrush yet")
        return a ** b
    q = z._C._prec if isinstance(z, ComplexNumberMP) else 53
    C = ComplexField(min(prec, q))
    a, b = C(x), C(z)
    if rev:
        a, b = b, a
    (za, fa), (zb, fb) = _cparts(a), _cparts(b)
    if za or not (fa and fb):
        # (Sage's x^z = exp(z log x): a zero base, or an infinite or NaN
        # part, is a complex NaN, x^0 too, CORR-3FE-3)
        nan = float("nan")
        return C(nan, nan)
    return a ** b


def _cpow(x, y):
    """x ** y for Python floats as Sage computes it: 0.0 to -infinity is
    +infinity (Python raises ZeroDivisionError), to a finite negative power
    ZeroDivisionError "zero to a negative power"; -infinity to a power is
    real (C's pow); a finite overflow raises OverflowError, and a negative
    finite base to a fractional power is Python's complex number, as in
    Sage."""
    inf = float("inf")
    # (y an odd integer: the sign of a negative base survives)
    odd = -inf < y < inf and y == math.floor(y) and math.fmod(y, 2) != 0
    if x == -inf and y == y and y != 0:
        if y > 0:
            return -inf if odd else inf
        return -0.0 if odd else 0.0
    try:
        return x ** y
    except ZeroDivisionError:
        # (Sage: an error for a finite negative power, +infinity for -infinity)
        if y > -inf:
            raise ZeroDivisionError("zero to a negative power") from None
        return inf
    # (a finite result past the doubles raises OverflowError, as in Sage:
    # CORR-FAB-1)


def _arith(a, b, op, R):
    """a op b in the field R, rounded once."""
    if a._special or b._special:
        return _special_op(a, b, op, R)
    p, rnd = R._prec, R._rnd
    if op in "+-":
        mb = b._m if op == "+" else -b._m
        if a._m == 0:
            if not mb:
                # (two zeros: their common sign, else +0, -0 rounding down)
                nb = b._neg if op == "+" else not b._neg
                return RealNumberMP(R, 0, 0, None, a._neg and nb or (a._neg != nb and rnd == "RNDD"))
            m, e = _round_int(mb, b._e, p, rnd)
            return RealNumberMP(R, m, e)
        if mb == 0:
            m, e = _round_int(a._m, a._e, p, rnd)
            return RealNumberMP(R, m, e)
        ea, eb = a._e, b._e
        ta = ea + a._m.bit_length() if a._m > 0 else ea + (-a._m).bit_length()
        tb = eb + abs(mb).bit_length()
        # (q: the result's precision or an operand's, if wider: a 53-bit RR
        # number in RealField(30); "far" is measured in the widest, so the
        # larger operand's last bit is well above the smaller one)
        q = max(p, abs(a._m).bit_length(), abs(mb).bit_length())
        if ta - tb > q + 8 or tb - ta > q + 8:
            # one operand is far below the other's last bit: a sticky bit
            if ta > tb:
                big, be, small = a._m, ea, mb
            else:
                big, be, small = mb, eb, a._m
            shift = q + 10 - abs(big).bit_length()
            M = (big << (shift + 3)) + (1 if small > 0 else -1)
            m, e = _round_q(M, 1, p, rnd, be - shift - 3)
            return RealNumberMP(R, m, e)
        e = min(ea, eb)
        M = (a._m << (ea - e)) + (mb << (eb - e))
        if M == 0:
            # (an exact cancellation: +0, -0 rounding down)
            return RealNumberMP(R, 0, 0, None, rnd == "RNDD")
        m, e2 = _round_q(M, 1, p, rnd, e)
        return RealNumberMP(R, m, e2)
    # (* and /: the sign is the product of the signs, a zero's included)
    neg = a._signbit() != b._signbit()
    if op == "*":
        M = a._m * b._m
        if M == 0:
            return RealNumberMP(R, 0, 0, None, neg)
        m, e = _round_q(M, 1, p, rnd, a._e + b._e)
        return RealNumberMP(R, m, e)
    if op == "/":
        if b._m == 0:
            if a._m == 0:
                return RealNumberMP(R, 0, 0, "nan")
            return RealNumberMP(R, 0, 0, "-inf" if neg else "+inf")
        n, d = a._m, b._m
        if d < 0:
            n, d = -n, -d
        if n == 0:
            return RealNumberMP(R, 0, 0, None, neg)
        m, e = _round_q(n, d, p, rnd, a._e - b._e)
        return RealNumberMP(R, m, e)
    raise ValueError(op)


def _digits(prec):
    return max(2, int(math.floor((prec - 1) * _LOG10_2 + 1e-12)))


def _prec_int(prec):
    """The precision prec in bits as an integer, as Sage admits it: an int,
    or a number with __int__ (truncated: 53.9 is 53); a string, bytes or an
    object with only __index__ raises TypeError."""
    if isinstance(prec, int):
        # (an int's own value: a subclass's __int__ is not called, as Sage)
        return int.__int__(prec)
    if isinstance(prec, (str, bytes, bytearray, memoryview)) or getattr(type(prec), "__int__", None) is None:
        raise TypeError("an integer is required")
    return int(prec)


def _real_double(x):
    """x as a double, as Sage reads a real argument (CPython's
    PyFloat_AsDouble): a float's own value (a subclass's __float__ is not
    called), else __float__, else __index__; a string or bytes raises
    TypeError.  Each special method is bound once, and one present in the
    type is called even when it is None (TypeError, as Python's slots)."""
    if isinstance(x, float):
        return float.__float__(x)
    f = _special(x, "__float__")
    if f is not _ABSENT:
        r = f()
        if not isinstance(r, float):
            raise TypeError("%s.__float__ returned non-float (type %s)" % (type(x).__name__, type(r).__name__))
        return float.__float__(r)
    f = _special(x, "__index__")
    if f is not _ABSENT:
        r = f()
        if not isinstance(r, int):
            raise TypeError("__index__ returned non-int (type %s)" % type(r).__name__)
        return float(int.__index__(r))
    raise TypeError("must be real number, not %s" % type(x).__name__)


# (a special method the type does not have, as against one set to None)
_ABSENT = object()


def _special(x, name):
    """The special method name of x bound as Python binds one: looked up on
    its type, then the descriptor's __get__ (a staticmethod or classmethod
    too), once; _ABSENT if the type has none (None if it is None)."""
    f = _type_lookup(type(x), name, _ABSENT)
    if f is _ABSENT or f is None:
        return f
    get = _type_lookup(type(f), "__get__")
    return get(f, x, type(x)) if get is not None else f


_TYPE_MRO = type.__dict__["__mro__"]
_TYPE_DICT = type.__dict__["__dict__"]


def _type_lookup(t, name, default=None):
    """name in the dicts of t's MRO, as the interpreter's slot lookup reads
    it: type's own __mro__ and __dict__, so no metaclass __getattribute__ is
    called (CORR-8C8-1)."""
    # (type's own descriptors for both: a metaclass property named __mro__
    # or __dict__ is not consulted either, CORR-93C-1)
    for k in _TYPE_MRO.__get__(t, type):
        d = _TYPE_DICT.__get__(k, type)
        if name in d:
            return d[name]
    return default


def _plain_mp(prec, rnd, m, e, special):
    """A RealNumberMP from its parts (a literal's pickle is a plain number,
    as in Sage)."""
    return RealNumberMP(RealField_(prec, rnd), m, e, special)


class _RealLiteralMP(RealNumberMP):
    """A decimal literal of more than 15 significant digits: as in Sage, an
    element of RealField(p) with p the bits of 10^digits (54 for 16 digits,
    57 for 17), keeping its digits.  Every conversion to another precision
    (RR(x), x.n(), float(x), RDF(x), arithmetic or comparison with a coarser
    number) reads the digits again, not the p-bit value (found by running
    Sage).  -x, +x, copies and x + 0 / x * 1 with a Python int keep the
    literal, as for 53-bit literals (lib/_sage_lang.py _literal_identity).

    EXAMPLES::

        sage: x = 1.2345678901234567; x, x.parent()
        (1.234567890123457, Real Field with 57 bits of precision)
        sage: x.n(), float(x), x * RR(3)
        (1.23456789012346, 1.2345678901234567, 3.70370367037037)
    """

    __slots__ = ("_lit", "_lit_ambiguous")

    def __init__(self, R, m, e, special=None, lit=None):
        RealNumberMP.__init__(self, R, m, e, special)
        self._lit = lit
        self._lit_ambiguous = None

    def _same(self):
        return RealNumberMP(self._R, self._m, self._e, self._special)

    def _ambiguous_copy(self):
        r = _RealLiteralMP(self._R, self._m, self._e, self._special)
        r._lit_ambiguous = self._lit if self._lit is not None else self._lit_ambiguous
        return r

    def __reduce__(self):
        return (_plain_mp, (self._R._prec, self._R._rnd, self._m, self._e, self._special))

    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    def __neg__(self):
        from _sage_lang import _negated_literal
        r = _RealLiteralMP(self._R, -self._m, self._e, {"+inf": "-inf", "-inf": "+inf"}.get(self._special, self._special))
        if self._lit is not None:
            r._lit = _negated_literal(self._lit)
        elif self._lit_ambiguous is not None:
            r._lit_ambiguous = _negated_literal(self._lit_ambiguous)
        return r

    def __pos__(self):
        return self

    # (abs(x) and x^1 are plain numbers in Sage, while +x, x.real() and
    # x.conjugate() stay the literal: RealNumberMP's own return self there,
    # the correctness review's CORR-A29-1)
    def __abs__(self):
        return RealNumberMP.__abs__(self._same())

    abs = __abs__

    def __pow__(self, n, mod=None):
        r = RealNumberMP.__pow__(self, n, mod)
        return self._same() if r is self else r

    def _symbolic_(self):
        # (the symbolic ring's numbers are doubles: rounding the literal to
        # one would be another number than Sage's, so it is refused)
        raise NotImplementedError("%s, a real number of %d bits (a decimal literal of more than 15 digits), has no symbolic form "
                                  "in sagebrush yet: symbolic numbers are doubles; use RR(x) for its double" % (self, self._R._prec))

    def __float__(self):
        # (its digits read at 53 bits, then as a double, as Sage converts it:
        # float(1.2345678901234567) is not the 57-bit value's double, and a
        # subnormal is rounded twice, 53 bits first)
        return float(_parse(RealField_(53, "RNDN"), _lit_of(self)))

    def numerical_approx(self, prec=None, digits=None):
        if digits is None and (prec is None or prec == 53):
            return _sa().RR(_parse(RealField_(53, "RNDN"), _lit_of(self)))
        r = RealNumberMP.numerical_approx(self, prec, digits)
        # (in its own precision: the plain number, as Sage's x.n(p))
        return self._same() if r is self else r

    n = N = numerical_approx

    def _with(self, o, op, rev=False):
        from _sage_lang import _literal_identity
        r = _literal_identity(self, o, 0 if op == "+" else 1)
        if r is not None:
            return r
        return RealNumberMP._binop(self, o, op, rev)

    def __add__(self, o): return self._with(o, "+")
    def __radd__(self, o): return self._with(o, "+", True)
    def __mul__(self, o): return self._with(o, "*")
    def __rmul__(self, o): return self._with(o, "*", True)

    def _cmpq(self, o):
        # (against a coarser real, in its precision, from the digits: Sage
        # compares after converting the literal there)
        mp = _rr_big_mp(o)
        if mp is not None or (isinstance(o, float) and o == o and o not in (float("inf"), float("-inf"))):
            return RealNumberMP._cmpq(_to_real(RealField_(53, "RNDN"), self), o)
        if isinstance(o, RealNumberMP) and o._R._prec < self._R._prec:
            return RealNumberMP._cmpq(_to_real(o._R, self), o)
        return RealNumberMP._cmpq(self, o)


def _literal_mp(s, prec):
    """RealNumber(s) for a literal of more than 15 digits: in RealField(prec)."""
    r = _parse(RealField(prec), s)
    return _RealLiteralMP(r._R, r._m, r._e, r._special, s)


class _Bits(int):
    """A precision converted once (sage_all.n): its value, named as it was
    given in a refusal (54.2000000000000 bits, not 54)."""

    def __new__(cls, p, shown):
        o = int.__new__(cls, p)
        o._shown = shown
        return o

    def __repr__(self):
        return repr(self._shown)


def _approx_prec(prec, own):
    """The precision prec in bits as an integer (_prec_int), refused past
    the number's own precision own as Sage refuses it."""
    p = _prec_int(prec)
    if p > own:
        raise TypeError(f"cannot approximate to a precision of {prec!r} bits, use at most {own} bits")
    return p


def _str_supported(field, base, e, skip_zeroes, args=()):
    # (as Sage: the options after digits are keyword-only)
    if args:
        raise TypeError("str() takes at most 2 positional arguments (%d given)" % (2 + len(args)))
    # (str()'s options that are not implemented here are refused, not
    # ignored: another base would print decimal digits as if they were its)
    if base != 10:
        raise NotImplementedError(f"{field} str() in base {base} is not available in sagebrush yet")
    if e is not None or skip_zeroes:
        raise NotImplementedError(f"{field} str() with e or skip_zeroes is not available in sagebrush yet")


def _str_digits(digits, truncate):
    # (as Sage)
    if digits and truncate:
        raise ValueError("cannot truncate when digits is given")


def _format(q, D, no_sci=None, rnd="N"):
    """The rational q printed with D significant digits, as Sage prints a
    RealNumber (rounded to nearest, or toward +infinity "U" / -infinity
    "D")."""
    if q == 0:
        return "0." + _zeros(D)
    neg = q < 0
    a = -q if neg else q
    E = math.floor(math.log10(a.numerator) - math.log10(a.denominator)) if a.numerator < 10 ** 300 and a.denominator < 10 ** 300 else len(str(a.numerator)) - len(str(a.denominator))
    # correct E: 10^E <= a < 10^(E+1)
    while _F(10) ** E > a:
        E -= 1
    while _F(10) ** (E + 1) <= a:
        E += 1
    k = D - 1 - E
    v = a * _F(10) ** k
    N = math.floor(v)
    r = v - N
    if rnd == "N":
        if r > _F(1, 2) or (r == _F(1, 2) and N % 2):
            N += 1
    elif r and ((rnd == "U") != neg):
        N += 1
    if N >= 10 ** D:
        N //= 10
        E += 1
    s = str(N)
    sign = "-" if neg else ""
    if _use_sci(no_sci, E):
        return sign + s[0] + "." + s[1:] + "e" + str(E)
    if E >= 0:
        if E + 1 >= D:
            return sign + s + _zeros(E + 1 - D) + "."
        return sign + s[:E + 1] + "." + s[E + 1:]
    return sign + "0." + _zeros(-E - 1) + s


def _gamma_reflected(x):
    """Gamma(x) for a negative non-integer x with 1 - x >= 2^7, correctly
    rounded in x's field, where the reflection Gamma(x) = pi / (sin(pi x)
    Gamma(1 - x)) cannot be formed: Gamma(1 - x) is beyond the exponent
    range while Gamma(x) is near or below its bottom.  Instead
    L = log |Gamma(x)| = log pi - log |sin(pi x)| - log Gamma(1 - x)
    (Stirling), and Gamma(x) = s 2^k exp(r) with k = floor(L / log 2),
    r = L - k log 2 and the sign s = (-1)^ceil(-x).  With |L| < 2^B, at W
    bits L is within 2^(B - W + 8) (Stirling's sum to a few units of its
    last place, the logarithms to a few of theirs) and k log 2 within
    2^(B - W + 1), so exp(r) is within 2^-(W - B - 12) relative; the value
    is accepted when both ends of that interval round alike in x's field
    (below the range, decided on their exact values), else W grows."""
    R = x._R
    p = R._prec
    fl = x._floor()
    sign = 1 if (-fl) % 2 == 0 else -1
    # |L| <= (1 - x) log(1 - x) + log(pi / |sin(pi x)|) < 2^B, 1 - x < 2^n
    n = (-fl).bit_length() + 1
    B = n + n.bit_length() + 1
    # bits that hold x, 1 - x and the fractional part of x exactly
    exact = abs(x._m).bit_length() + abs(fl).bit_length() + 64
    G = 64
    while G <= 1 << 14:
        F = RealField(max(p + B + G, exact))
        X = F(x)
        lg = _log_gamma_stirling(1 - X)
        if lg is None or lg._special:
            # (an infinite log Gamma(1 - x) would need |x| near 2^(2^62))
            break
        # |sin(pi x)| = sin(pi f), f = min(frac(x), 1 - frac(x)) (no
        # cancellation near pi)
        f = X - F(fl)
        if (2 * f)._cmpq(1) > 0:
            f = 1 - f
        L = F.pi().log() - (F.pi() * f).sin().log() - lg
        L2 = F(2).log()
        k = int((L / L2).floor())
        y = (L - F(k) * L2).exp()
        m, e = y._m, y._e
        g = F._prec - B - 12
        t = abs(m) >> g if g > 0 else abs(m)
        lo = _round_int(sign * (abs(m) - t - 1), e + k, p, R._rnd)
        hi = _round_int(sign * (abs(m) + t + 1), e + k, p, R._rnd)
        if lo == hi:
            return RealNumberMP(R, lo[0], lo[1])
        G *= 2
    raise NotImplementedError("Gamma(%s) at the bottom of the exponent range is not available in sagebrush yet" % x)


def _cc_of(p, re, im):
    """re + im I in ComplexField(p) (CC for 53 bits)."""
    if p == 53:
        import _sage_cc
        return _sage_cc.element((_sage_cc.number(re), _sage_cc.number(im)))
    return ComplexNumberMP(ComplexField(p), re, im)


_CCMP = None


def _cc_mp():
    """The 53-bit MP complex field, its parts in RR's MP field: Sage's CC,
    MPFR's exponents and all, for CC's values past the doubles."""
    global _CCMP
    if _CCMP is None:
        import _sage_lang
        _CCMP = ComplexField_(53)
        _CCMP._R = _sage_lang._rr_mp()
    return _CCMP


def _cc_from_mp(v):
    """The element of CC with the value of v (a number of _cc_mp())."""
    return _cc_of(53, v._re, v._im)


_LOG_MODES = {"RNDN": "N", "RNDU": "U", "RNDD": "D", "RNDZ": "Z", "RNDA": "A"}


def _log_number(x):
    """The RealNumberMP x as _sage_log writes numbers: (sign, m, e), or the
    name of an infinity or NaN."""
    import _sage_log
    if x._special:
        return {"+inf": _sage_log.INF, "-inf": _sage_log.NINF, "nan": _sage_log.NAN}[x._special]
    if not x._m:
        return _sage_log.NZERO if x._neg else _sage_log.PZERO
    return (1 if x._m > 0 else -1), abs(x._m), x._e


def _log_element(R, v):
    """The element of R for a number of _sage_log, in R's exponent range."""
    import _sage_log
    if isinstance(v, str):
        return RealNumberMP(R, 0, 0, {_sage_log.INF: "+inf", _sage_log.NINF: "-inf", _sage_log.NAN: "nan"}[v])
    s, m, e = v
    return RealNumberMP(R, s * m, e) if m else RealNumberMP(R, 0, 0, None, s < 0)


def _log_result(R, v):
    """(re, im) of _sage_log: in R for im None, else in ComplexField(p)."""
    if v[1] is None:
        return _log_element(R, v[0])
    N = _complex_mp_field(R._prec)._R
    return _complex_result(R._prec, _log_element(N, v[0]), _log_element(N, v[1]))


def _log_base(C, R, base):
    """The base of a logarithm in the field of the number: None for the
    natural logarithm, one number of _sage_log, or a pair if it isn't real.
    C is None for the logarithm of a real number >= 0, which takes every
    symbolic real number as the base; the others take SR(2), but not pi."""
    if base is None or isinstance(base, str) and base == "e":
        return None
    if C is None and R._prec < 3 and not isinstance(base, str) and (
            _tree_q(base) if type(base).__name__ == "Expression" else base) == 10:
        # (10 has 3 bits; of a real number >= 0 its logarithm to base 10 is taken exactly all the same)
        return 1, 5, 1
    if R._prec < 53 and (type(base) in (float, complex) or type(base).__name__ in ("RealDoubleElement", "ComplexDoubleElement")):
        # (a double as it is: rounded into a coarser field, a base near 1 would lose its logarithm)
        b = _complex_mp_field(53)(base)
        return (_log_number(b._re), _log_number(b._im)) if b._im._special or b._im._m else _log_number(b._re)
    if type(base).__name__ == "Expression":
        if C is None:
            if str(base) == "e":
                return None
            try:
                return _log_number(R(base))
            except TypeError:
                pass
        if base._s in ("c+", "c-"):
            return _log_number(R(base))
        if base._s[:1] == "z":
            # (I, 1 + I: a number that isn't real)
            base = (C or _complex_mp_field(R._prec))(base)
        else:
            base = _symbolic_log_base(base)
    big = _rr_big_mp(base)
    if big is not None:
        base = big
    if isinstance(base, (complex, ComplexNumberMP)) or type(base).__name__ in ("ComplexNumber", "ComplexDoubleElement"):
        b = (C or _complex_mp_field(R._prec))(base)
        if b._im._special or b._im._m:
            return _log_number(b._re), _log_number(b._im)
        base = b._re
    return _log_number(R(base))


def _log_of_two_fields(v, b, below=False):
    """log(v, b) in the coarser of the fields of v and b, from the values
    themselves: neither is rounded into the other's field first, where a
    number near 1 would lose its logarithm.  A negative number has the
    logarithm above the cut, whatever the sign of its imaginary zero; with
    below (for a positive real base, as v.log(b)) below it for -0."""
    import _sage_log
    p = min(v.prec(), b.prec())
    if not any(type(x).__name__ in ("ComplexNumber", "_WideComplex", "ComplexNumberMP") for x in (v, b)):
        x, y = getattr(v, "_mp", v), getattr(b, "_mp", b)
        R = x._R if isinstance(x, RealNumberMP) and x._R._prec == p else RealField_(p, "RNDN")
        return R(_log_result(R, _sage_log.real_log_base(*(_log_number(RealField_(t.prec(), "RNDN")(t)) for t in (v, b)), p, _LOG_MODES[R._rnd])))

    def number(x):
        minus = below and _below_cut(x)
        x = _complex_mp_field(x.prec())(x)
        return _log_number(x._re), _log_number(x._im) if x._im._special or x._im._m else _sage_log.NZERO if minus else _sage_log.PZERO
    re, im = _sage_log.complex_log_base(number(v), number(b), p)
    N = _complex_mp_field(p)._R
    return _complex_result(p, _log_element(N, re), _log_element(N, im))


def _below_cut(b):
    """Whether the number b of a complex field has the imaginary part -0."""
    if not isinstance(b, (_Element, ComplexNumberMP)):
        return False
    y = b.imag()
    return not y and (getattr(y, "_mp", y)._neg if not isinstance(y, float) else math.copysign(1, y) < 0)


def _log_gamma_stirling(x):
    """log Gamma(x) for x >= 128 in x's field F, to a few units in the last
    place: x (log x - 1) - (log x)/2 + log(2 pi)/2 + sum B_2k / (2k (2k-1)
    x^(2k-1)), summed while the terms matter (for x > 0 the series' error is
    below its first omitted term, DLMF 5.11.ii); None when 19 terms do not
    get below the last place.

    Only A = x (log x - 1) can leave the exponent range (the other terms are
    below 2^63).  (x - 1/2) log x, the former arrangement, could overflow
    while log Gamma(x) is representable.  When A rounds to +infinity at W
    bits, x (log x - 1) >= (1 - 2^(2 - W)) 2^EMAX, so log Gamma(x) >=
    (1 - 2^(2 - W)) 2^EMAX - 2^63, above the largest number of any field of
    at most W - 40 bits plus half its last place: the result overflows,
    and +infinity is returned as that proof (callers at p <= W - 40 bits
    round it as overflow)."""
    F = x.parent()
    L = x.log()
    A = x * (L - 1)
    if A._special:
        return A
    lg = A - L / 2 + (2 * F.pi()).log() / 2
    B = _bernoulli_list(40)
    xp = x
    x2 = x * x
    # (magnitudes compared by binary exponent: lg may be far beyond the
    # double range, log_gamma(2^1015))
    lim = lg._mag() - (F._prec + 4)
    for k in range(1, 20):
        t = F(B[2 * k]) / (F(2 * k * (2 * k - 1)) * xp)
        lg = lg + t
        if t._m == 0 or t._mag() < lim:
            return lg
        xp = xp * x2
    return None


def _gamma(q, prec):
    """Gamma(q) to prec bits, q rational (Stirling's series; near a pole the
    reflection loses no bits: test/real-gamma-reflection.test.ts)."""
    # log Gamma(q) is about q log q: its exponential needs that many more
    # bits (gamma(3^30) lost its last digits at prec + 40)
    big = max(0, abs(q.numerator).bit_length() - q.denominator.bit_length())
    R = RealField(prec + 40 + (big + big.bit_length() + 2 if big > 4 else 0))
    if q.denominator == 1 and q > 0 and q < 3000:
        return math.factorial(int(q) - 1)
    if q <= 0 and q.denominator == 1:
        raise ValueError("gamma has a pole at %s" % q)
    if q < _F(1, 2):
        # reflection: Gamma(q) Gamma(1 - q) = pi / sin(pi q), with
        # sin(pi q) = (-1)^n sin(pi (q - n)) for the integer n nearest q, q - n
        # exact: the sine of pi q itself cancelled near the poles (Gamma(-1 +
        # 2^-97) to 100 bits was wrong from its 13th digit)
        n = round(q)
        s = (R.pi() * R(q - n)).sin()
        if n % 2:
            s = -s
        return R.pi() / (s * R(_gamma(1 - q, prec + 20)))
    # shift q up to N, then Stirling with Bernoulli numbers
    N = int(prec * 0.35) + 10
    shift = 0
    prod = R(1)
    x = R(q)
    while x._cmpq(N) < 0:
        prod = prod * x
        x = x + 1
        shift += 1
    # log Gamma(x) = (x - 1/2) log x - x + log(2 pi)/2 + sum B_2k / (2k (2k-1) x^(2k-1))
    lg = (x - R(_F(1, 2))) * x.log() - x + (2 * R.pi()).log() / 2
    B = _bernoulli_list(2 * N + 2)
    xp = x
    x2 = x * x
    for k in range(1, N):
        t = R(B[2 * k]) / (R(2 * k * (2 * k - 1)) * xp)
        lg = lg + t
        xp = xp * x2
        if t._m == 0 or t._mag() < -(prec + 45):
            break
    return lg.exp() / prod


_BERN = [_F(1)]


def _bernoulli_list(n):
    """B_0 .. B_n (B_1 = -1/2), from the tangent numbers T_k (integers, Brent
    and Harvey's recurrence): B_2k = (-1)^(k-1) 2k T_k / (4^k (4^k - 1)).
    (The Akiyama-Tanigawa recurrence on fractions, from scratch for each
    number, took a minute for the 140 numbers of a 132-bit gamma.)"""
    if len(_BERN) <= n:
        K = n // 2 + 1
        T = [0] * (K + 1)
        T[1] = 1
        for k in range(2, K + 1):
            T[k] = (k - 1) * T[k - 1]
        for k in range(2, K + 1):
            for j in range(k, K + 1):
                T[j] = (j - k) * T[j - 1] + (j - k + 2) * T[j]
        B = [_F(1), _F(-1, 2)]
        for m in range(2, 2 * K + 1):
            if m % 2:
                B.append(_F(0))
            else:
                k = m // 2
                q = 4 ** k
                B.append(_F((-1) ** (k - 1) * 2 * k * T[k], q * (q - 1)))
        _BERN[:] = B
    return _BERN


# ------------------------------------------------------------------ complex numbers

_CFIELDS = {}


def _complex_result(prec, re, im):
    """re + im*I in ComplexField(prec): for 53 bits an element of CC (of doubles), which CC's own numbers compare with
    and add to; otherwise of this module's field."""
    # (the parts in the complex field's own real field, rounded to nearest, as Sage's: a RNDU field's negative square
    # root has RNDN parts; and at 53 bits an MPFR-backed element, with MPFR's exponent range, not a pair of doubles,
    # which made RR('-1e-800').sqrt() 0 and RR('-1e800').sqrt() +infinity*I)
    C = _complex_mp_field(prec)
    z = ComplexNumberMP(C, C._R(re), C._R(im))
    return _cc_from_mp(z) if prec == 53 else z


def ComplexField(prec=53, names=None):
    """The field of complex numbers with prec bits of precision.

    EXAMPLES::

        sage: ComplexField(100)
        Complex Field with 100 bits of precision
        sage: ComplexField(100)(1, 2), ComplexField(100)(-2).sqrt()
        (1.0000000000000000000000000000 + 2.0000000000000000000000000000*I, 1.4142135623730950488016887242*I)
    """
    prec = int(prec)
    if prec == 53:
        return _sa().CC
    return _complex_mp_field(prec)


def _complex_mp_field(prec):
    if prec not in _CFIELDS:
        _CFIELDS[prec] = ComplexField_(prec)
    return _CFIELDS[prec]


_REAL_TEXT = None


def _complex_part(t, prec):
    """A part of ComplexNumber, read as Sage reads it: spaces and underscores anywhere are dropped, other blanks only
    at the start; then the text of a real number in ASCII digits, with an optional point and an exponent after e, E
    or @; NaN (or @nan@, either followed by a parenthesized tag of letters, digits and underscores), or an infinity: inf in any case, signed or not, infinity in any case only signed (an
    unsigned one is refused, as in Sage). It is rounded to prec bits; any other text is refused, in Sage's words."""
    global _REAL_TEXT
    if _REAL_TEXT is None:
        import re
        _REAL_TEXT = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE@][+-]?[0-9]+)?")
        globals()["_NAN_TEXT"] = re.compile(r"[+-]?(?:nan|@nan@)(?:\([0-9a-z_]*\))?")
    s = t.replace(" ", "").replace("_", "").lstrip("\t\n\v\f\r")
    low = s.lower()
    R = RealField(prec)
    if _NAN_TEXT.fullmatch(low):
        return R(float("nan"))
    if low == "infinity":
        raise ValueError("can only convert signed infinity to RR")
    if low in ("inf", "+inf", "+infinity", "-inf", "-infinity"):
        return R(float("-inf") if low.startswith("-") else float("inf"))
    if not _REAL_TEXT.fullmatch(s):
        raise TypeError("unable to coerce to a ComplexNumber: <class 'str'>")
    return R(s.replace("@", "e"))


def ComplexNumber(s_real, s_imag=None, pad=0, min_prec=53):
    """The complex number real + imag*I, as Sage's ComplexNumber, which the preparser makes of an imaginary literal
    (2j is ComplexNumber(0, '2')).  Each part is read through its text, as Sage reads it: a number through its
    printed form, so 0.1 is the decimal 0.1 at any precision, and QQ(1)/3, printed 1/3, is refused.  The precision
    is as many bits as the longest part's text holds as decimal digits, floor(length * log2(10)), plus pad, and at
    least min_prec.

    EXAMPLES::

        sage: ComplexNumber(0, '2'), ComplexNumber(1, 2), 2j, 1.5j + 1/2
        (2.00000000000000*I, 1.00000000000000 + 2.00000000000000*I, 2.00000000000000*I, 0.500000000000000 + 1.50000000000000*I)
        sage: z = 1.0000000000000000000000000001j; z, z.parent()
        (1.0000000000000000000000000001*I, Complex Field with 99 bits of precision)
        sage: (2j).norm(), 2jr
        (4.00000000000000, 2j)
        sage: ComplexNumber(1, 2, min_prec=100).parent(), ComplexNumber(0, '2', min_prec=20).parent()
        (Complex Field with 100 bits of precision, Complex Field with 20 bits of precision)
        sage: ComplexNumber(0, '1.' + '0'*787).prec()
        2621
        sage: ComplexNumber(QQ(2), QQ(3)), ComplexNumber(RealField(100)(1)/3, 0).parent()
        (2.00000000000000 + 3.00000000000000*I, Complex Field with 102 bits of precision)
        sage: ComplexNumber(QQ(1)/3, QQ(2)/7)
        Traceback (most recent call last):
        ...
        TypeError: unable to coerce to a ComplexNumber: <class 'str'>
        sage: 1e400j, 1e-400j, 1e-400j == 0, 1e-320j
        (1.00000000000000e400*I, 1.00000000000000e-400*I, False, 1.00000000000000e-320*I)
        sage: CC('1e-320')
        1.00000000000000e-320
        sage: 1.5e-30j, 1e-300j == 0
        (1.50000000000000e-30*I, False)
        sage: ComplexNumber(0.1, 0, min_prec=100).real() == RealField(100)('0.1'), ComplexNumber(RR(1.5), 0, min_prec=20).prec()
        (True, 53)
        sage: [ComplexNumber(0, t).imag() for t in ['NAN', '+Infinity', '1@2', ' 1.5 ', '1e1_0']]
        [NaN, +infinity, 100.000000000000, 1.50000000000000, 1.00000000000000e10]
        sage: ComplexNumber(1, 2, 100).prec(), ComplexNumber(1, 2, pad=60).prec(), ComplexNumber(s_real=1, s_imag=2, pad=100, min_prec=200).prec()
        (103, 63, 200)
    """
    texts = [x if isinstance(x, str) else str(x) for x in ((s_real,) if s_imag is None else (s_real, s_imag))]
    # (a text of n characters: the largest b with 2^b <= 10^n, exactly)
    prec = max(int(min_prec), max((10 ** len(t)).bit_length() - 1 for t in texts) + int(pad))
    parts = [_complex_part(t, prec) for t in texts]
    return ComplexField(prec)(*parts)


def _complex_contains(field, x):
    # Explicit conversion also accepts strings and lifts of residues.
    # Neither makes these elements of a complex field.
    if isinstance(x, (str, bytes, RealIntervalElement)):
        return False
    if _is_a(x, _parents._SERIES):
        c = _series_value(x)
        return c is not x and not _is_a(c, _parents._SERIES) and not _parents._characteristic(x) and c in _parents._ZZ[0]
    kind, c = _layer(x)
    if kind is not None:
        return kind == "constant" and not _parents._characteristic(x) and _complex_contains(field, c)
    if _is_a(x, _NUMBER_FIELD):
        return _embedded(x, False)
    if isinstance(x, (RealNumberMP, ComplexNumberMP, float, complex)):
        return True
    try:
        parent = getattr(x, "parent", None)
        if callable(parent) and getattr(parent(), "characteristic", lambda: 0)():
            return False
        field(x)
        return True
    except (TypeError, ValueError, OverflowError):
        return False


class ComplexField_(_ParentMethods):
    """A complex field of a given precision.

    EXAMPLES::

        sage: C = ComplexField(30); C, C.gen()
        (Complex Field with 30 bits of precision, 1.0000000*I)
    """

    _is_generic_field = True
    _numeric = True


    def __contains__(self, x):
        return _complex_contains(self, x)

    def __getitem__(self, names):
        """The polynomial ring over this field in the given variable(s): RR['t'].

        EXAMPLES::

            sage: ComplexField(100)['t']
            Univariate Polynomial Ring in t over Complex Field with 100 bits of precision
        """
        import _sage_poly
        if isinstance(names, list):
            # [['t']]: power series
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        return _sage_poly._bracket_ring(self, names)

    def __init__(self, prec):
        from _sage_lang import _rr_mp
        self._prec = prec
        self._R = RealField(prec) if prec != 53 else _rr_mp()

    def _latex_(self):
        """LaTeX, as Sage: latex(ComplexField(100)) is \\Bold{C}."""
        return "\\Bold{C}"

    def __repr__(self):
        return "Complex Field with %d bits of precision" % self._prec

    def __eq__(self, o):
        return isinstance(o, ComplexField_) and o._prec == self._prec

    def __hash__(self):
        return hash(("ComplexField", self._prec))

    def precision(self):
        """The precision in bits.

        EXAMPLES::

            sage: ComplexField(30).precision()
            30
        """
        return _sa().Integer(self._prec)

    prec = precision

    def gen(self, i=0):
        """I.

        EXAMPLES::

            sage: ComplexField(30).gen()
            1.0000000*I
        """
        return ComplexNumberMP(self, self._R(0), self._R(1))

    def zeta(self, n=2):
        """Principal primitive n-th root of unity rounded in this field."""
        # rewritten from public sources: Sage 10.10 printed answers, IEEE 754-2019 §4.3
        from _sage_qqbar import _unity_disk
        n = 0 if n is None else int(_sa().ZZ(n))
        if n < 1:
            raise UnboundLocalError("a positive order is required")
        if n <= 2:
            return self(1 if n == 1 else -1)
        if n == 4:
            return self.gen()
        # Neither coordinate vanishes. Refine until rounding both endpoints
        # of each enclosing interval gives the same result.
        p = int(self.precision())
        R, digits = RealField_(p), p // 3 + 10
        while True:
            x, y, e = _unity_disk(_F(1, n), digits)
            if R(x-e) == R(x+e) and R(y-e) == R(y+e):
                return self(R(x), R(y))
            digits *= 2

    def _real_field(self):
        return self._R

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: ComplexField(30).is_field()
            True
        """
        return True

    def is_exact(self):
        """False.

        EXAMPLES::

            sage: ComplexField(30).is_exact()
            False
        """
        return False

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: ComplexField(30).characteristic()
            0
        """
        return _sa().Integer(0)

    def pi(self):
        """pi as a complex number.

        EXAMPLES::

            sage: ComplexField(30).pi()
            3.1415927
        """
        return ComplexNumberMP(self, self._R.pi(), self._R(0))

    def zero(self):
        """0.

        EXAMPLES::

            sage: ComplexField(30).zero()
            0.00000000
        """
        return self(0)

    def one(self):
        """1.

        EXAMPLES::

            sage: ComplexField(30).one()
            1.0000000
        """
        return self(1)

    def __call__(self, re=0, im=None):
        """A complex number from a number, or real and imaginary parts.

        EXAMPLES::

            sage: C = ComplexField(30); C(1/3), C(1, -2), C(I)
            (0.33333333, 1.0000000 - 2.0000000*I, 1.0000000*I)
        """
        R = self._R
        if im is not None:
            return ComplexNumberMP(self, R(re), R(im))
        x = re
        if isinstance(x, ComplexNumberMP):
            return ComplexNumberMP(self, R(x._re), R(x._im))
        if isinstance(x, complex) or type(x).__name__ in ("ComplexNumber", "ComplexDoubleElement"):
            # (CC, CDF and Python complex: their two doubles; ComplexField(30)(CDF(1, 2)) was a TypeError)
            z = complex(x)
            return ComplexNumberMP(self, R(z.real), R(z.imag))
        s = getattr(x, "_s", None)
        if s is not None:
            if hasattr(s, "atoms"):
                return self(x.n(self._prec))
            if "F9:integrate4{" in s and not x._names():
                return self(x.n(self._prec))
            v = evaluate(x, self._prec + 20)
            if isinstance(v, ComplexNumberMP):
                return ComplexNumberMP(self, R(v._re), R(v._im))
            return ComplexNumberMP(self, R(v), R(0))
        z = _embedded_value(x)
        if z is not None:
            x = z
        elif type(x).__name__ == "NumberFieldElement" and x._K._emb is None:
            if x._K._uf == (1, 0, 1) and not hasattr(x._K, "_cyclotomic_order"):
                return ComplexNumberMP(self, R(x._c[0]), R(x._c[1]))
        elif type(x).__name__ == "_TowerElement" and not x._is_rational():
            if not _parents._has_embedding(x.parent().base_field()):
                raise ValueError("neither the base field nor the extension has a specified place")
        if _is_algebraic(x):
            # each part correctly rounded, from certified balls
            re, im = x._rounded(R, self._prec)
            return ComplexNumberMP(self, R(re), R(im))
        return ComplexNumberMP(self, R(x), R(0))


def _sgn(x):
    """-1, 0 or 1 for a RealNumberMP (0 for a zero or NaN), as mpfr_sgn."""
    if x._special:
        return {"+inf": 1, "-inf": -1}.get(x._special, 0)
    return (x._m > 0) - (x._m < 0)


def _complex_value(C, v):
    """The element of the complex field C for a pair of numbers of _sage_complex."""
    return ComplexNumberMP(C, _log_element(C._R, v[0]), _log_element(C._R, v[1]))


def _complex_hash(re, im):
    """The hash of a complex number whose parts hash as re and im: Python's rule, so that equal numbers of CC,
    ComplexField(p), CDF, Python's complex and QQbar hash alike."""
    import sys
    h = (re + sys.hash_info.imag * im) & 0xFFFFFFFFFFFFFFFF
    h -= (h >> 63) << 64
    return -2 if h == -1 else h


def _complex_compare(z, o, op):
    """Compare represented components, rounding once to the lower precision.

    EXAMPLES::

        sage: H = ComplexField(100); h = H(1 + 2^-60)
        sage: h > 1, h == CC(1), CC(1,-2) < CDF(1,0)
        (True, True, True)
    """
    from _sage_ff import _inexact
    from _sage_order import unsupported
    import operator
    if o is None:
        return op(1, 0)
    for v, w in ((z, o), (o, z)):
        if _parents._is_a(v, _parents._NUMBER_FIELD) and not _parents._has_embedding(v._K):
            from _sage_order import incompatible
            return incompatible(z, o, op)
        if type(w) is _F:
            from _sage_order import incompatible
            return incompatible(z, o, op)
        if type(w) is complex and op not in (operator.eq, operator.ne) and (
                _parents.is_exact_number(v) or isinstance(v, ComplexNumberMP) and v.prec() > 53):
            raise TypeError("a Python complex number has no ordering")
    if not (_inexact(o) or _parents.is_exact_number(o)):
        return unsupported(z, o, op)
    if all(isinstance(v, complex) or type(v).__name__ == "ComplexDoubleElement" for v in (z, o)):
        a, b = _cdf_parts(z), _cdf_parts(o)
        if any(math.isnan(v) for v in a + b):
            return op is operator.ne
        return op(a, b)
    prec = min(int(v.prec()) if hasattr(v, "prec") else 53 for v in (z, o) if _inexact(v))
    R = _rr53() if prec == 53 else RealField_(prec, "RNDN")

    def parts(x):
        if _parents._is_a(x, _parents._NUMBER_FIELD):
            from _sage_nf_more import _algebraic
            x = _algebraic(x)
        if _parents._is_a(x, _parents._ALGEBRAIC):
            return tuple(_to_real(R, v) for v in x._rounded(lambda q: _to_real(R, q), prec))
        if isinstance(x, ComplexNumberMP):
            coords = x._re, x._im
        elif isinstance(x, complex) or type(x).__name__ == "ComplexDoubleElement":
            coords = _cdf_parts(x)
        else:
            coords = x, 0
        return tuple(_to_real(R, v) for v in coords)

    # A rational in AA or QQbar remains exact. Compare from the
    # dyadic side, without converting its exponent into a denominator.
    for x, y, direction in ((z, o, -1), (o, z, 1)):
        if _parents._is_a(x, _parents._ALGEBRAIC) and x._is_rational():
            re, im = parts(y)
            if re._special == "nan" or im._special == "nan":
                return None if op is None else op is operator.ne
            c = direction * (re._cmpq(x._q()) or im._cmpq(0))
            return c if op is None else op(c, 0)
    binary64 = any(type(x).__name__ == "ComplexDoubleElement" for x in (z, o))
    native = any(type(x) is complex for x in (z, o))
    if prec >= 53 and (binary64 or native and not isinstance(z, _WideComplex)):
        def doubles(x):
            if isinstance(x, (int, _F)):
                return _sa()._q_double(x), 0.0
            if isinstance(x, ComplexNumberMP):
                return float(x._re), float(x._im)
            if isinstance(x, (float, RealNumberMP)):
                return float(x), 0.0
            if _parents.is_exact_number(x):
                return tuple(float(v) for v in parts(x))
            return _cdf_parts(x)
        a, b = doubles(z), doubles(o)
        if any(math.isnan(v) for v in a + b):
            return None if op is None else op is operator.ne
        return (a > b) - (a < b) if op is None else op(a, b)
    a, b = parts(z), parts(o)
    if any(v._special == "nan" for v in a + b):
        return None if op is None else op is operator.ne
    c = a[0]._cmpq(b[0]) or a[1]._cmpq(b[1])
    return c if op is None else op(c, 0)


def _cdf_parts(z):
    """Binary64 components of CC, CDF or a Python complex."""
    w = complex(z)
    return w.real, w.imag


def _complex_order(z):
    """Recognize the four exact Gaussian units. Near the unit circle
    the approximate coordinates alone cannot certify an order."""
    sa = _sa()
    if z == 1:
        return sa.Integer(1)
    if z == -1:
        return sa.Integer(2)
    if z.real() == 0 and abs(z.imag()) == 1:
        return sa.Integer(4)
    # Sage 10.10 leaves the order unknown within 0.1 of unit modulus.
    if abs(abs(z) - 1) > 0.1:
        return sa.Infinity
    raise NotImplementedError("order of element not known")


class ComplexNumberMP:
    """A complex number of a ComplexField(prec).

    EXAMPLES::

        sage: z = ComplexField(100)(1, 1); z^2, z.abs(), z.arg()
        (2.0000000000000000000000000000*I, 1.4142135623730950488016887242, 0.78539816339744830961566084582)
    """

    __slots__ = ("_C", "_re", "_im")

    def __format__(self, spec):
        return _complex_format(self, spec)

    def __init__(self, C, re, im):
        self._C, self._re, self._im = C, re, im

    def parent(self):
        """The complex field.

        EXAMPLES::

            sage: ComplexField(30)(1).parent()
            Complex Field with 30 bits of precision
        """
        return self._C

    def prec(self):
        """The precision in bits.

        EXAMPLES::

            sage: ComplexField(30)(1).prec()
            30
        """
        return _sa().Integer(self._C._prec)

    def real(self):
        """The real part.

        EXAMPLES::

            sage: ComplexField(30)(1, 2).real()
            1.0000000
        """
        return self._re

    real_part = real

    def imag(self):
        """The imaginary part.

        EXAMPLES::

            sage: ComplexField(30)(1, 2).imag()
            2.0000000
        """
        return self._im

    imag_part = imag

    def __repr__(self):
        re, im = self._re, self._im
        if im.is_zero():
            return repr(re)
        if re.is_zero():
            # (the imaginary part as it prints, its sign with it: -infinity*I, as Sage)
            return repr(im) + "*I"
        si = repr(abs(im)) + "*I"
        # (" - " for a negative imaginary part, -infinity too, as Sage's y < 0)
        return "%r %s %s" % (re, "-" if im._m < 0 or im._special == "-inf" else "+", si)

    __str__ = __repr__

    def _latex_(self):
        # (as Sage's ComplexField: its infinities are \infty, unlike RealField's and CDF's +infinity)
        return _sci_latex(repr(self).replace("*I", "i")).replace("infinity", "\\infty")

    def __float__(self):
        # (as Sage: NaN for a NaN real part, the real part for a zero
        # imaginary part, else refused)
        if self._re._special == "nan" or (not self._im._special and not self._im._m):
            return float(self._re)
        raise TypeError("unable to convert %r to float; use abs() or real_part() as desired" % (self,))

    def __int__(self):
        raise TypeError("can't convert complex to int; use int(abs(z))")

    def __complex__(self):
        return complex(float(self._re), float(self._im))

    def __hash__(self):
        # (a complex number with no imaginary part hashes as its real part, which equals it, so hash follows ==:
        # a set of ComplexField(54)(1/2) is the set of 1/2. Sage's sets keep them apart only because its hashes
        # differ across parents; a known difference, B1320)
        if self._im == 0:
            return hash(self._re)
        return hash(complex(self))

    def _value_hash(self):
        return self._re._value_hash() if self._im == 0 else _complex_hash(self._re._value_hash(), self._im._value_hash())

    def _c(self, o):
        if isinstance(o, ComplexNumberMP):
            return o
        if getattr(o, "_is_ffmatrix", False):
            # (a matrix answers for itself: converting it into the field
            # recursed, so A / ComplexField(200)(1) was a RecursionError)
            return None
        m = _sys.modules.get("_sage_ff")
        if m is not None and m.is_exact_algebraic(o):
            # (an element of Zmod(n), a finite field or a number field refuses ComplexField(p), as Sage)
            return None
        if isinstance(o, RealNumberMP):
            return ComplexNumberMP(self._C, self._C._R(o), self._C._R(0))
        if isinstance(o, RealIntervalElement):
            # (no coercion between ComplexField(p) and an interval field, as Sage: the conversion takes the midpoint)
            return None
        try:
            return self._C(o)
        except (TypeError, ValueError):
            return None

    def _double(self, o):
        """For p >= 53 against a 53-bit number (an element of RR, RDF, CC or
        CDF, a float or a complex): self in the field they meet in, as Sage's
        coercion: CDF against CDF, a Python complex against one, else CC;
        None otherwise (for p < 53 o comes into ComplexField(p): _pair).
        """
        if self._C._prec < 53:
            return None
        t = type(o).__name__
        if t == "ComplexDoubleElement":
            import _sage_rdf
            return _sage_rdf.CDF(complex(self))
        if t == "ComplexNumber" or t == "RealDoubleElement" or isinstance(o, float) or (
                isinstance(o, RealNumberMP) and o._R._prec == 53):
            return _cc_from_mp(self)
        if isinstance(o, complex):
            return complex(self)
        return None

    def _pair(self, o):
        """(self, o) in their common field, the coarser one, as Sage's
        coercion meets them (a real of RealField(q) as a number of
        ComplexField(q)); None if o is no number."""
        if isinstance(o, RealNumberMP) and o._R._prec != 53:
            o = ComplexNumberMP(ComplexField(o._R._prec), o, o._R(0))
        o = self._c(o)
        if o is None:
            return None
        p, q = self._C._prec, o._C._prec
        if p == q:
            return self, o
        if p < q:
            R = self._C._R
            return self, ComplexNumberMP(self._C, R(o._re), R(o._im))
        R = o._C._R
        return ComplexNumberMP(o._C, R(self._re), R(self._im)), o

    # Arithmetic and functions: _sage_complex, each part the exact value
    # rounded once to nearest (for powers and roots a proven bound).  Two
    # numbers meet in the field of the lower precision; with a 53-bit number
    # (p >= 53) in CC or CDF, as Sage's coercion.

    def _numbers(self):
        """The two parts as _sage_complex writes numbers."""
        return _log_number(self._re), _log_number(self._im)

    def _apply(self, name, *more):
        """_sage_complex's function name of self, in self's field."""
        import _sage_complex
        return _complex_value(self._C, getattr(_sage_complex, name)(self._numbers(), *more, self._C._prec))

    def _operate(self, name, o, swap=False):
        """The operation name (add, sub, mul, div) of self and o, or of o and
        self with swap, in their common field."""
        d = self._double(o)
        if d is not None:
            f = _OPERATORS[name]
            return f(o, d) if swap else f(d, o)
        t = self._pair(o)
        if t is None:
            return NotImplemented
        x, y = t[::-1] if swap else t
        return x._apply(name, y._numbers())

    def __add__(self, o):
        return self._operate("add", o)

    __radd__ = __add__

    def __neg__(self):
        return ComplexNumberMP(self._C, -self._re, -self._im)

    def __sub__(self, o):
        return self._operate("sub", o)

    def __rsub__(self, o):
        return self._operate("sub", o, True)

    def __mul__(self, o):
        """The product, each part rounded once from ac - bd and ad + bc.

        EXAMPLES::

            sage: C = ComplexField(100); C(1, 2) * C(3, -4)
            11.000000000000000000000000000 + 2.0000000000000000000000000000*I
            sage: C = ComplexField(53); C(1 + 2^-52, 1) * C(1 - 2^-53, 1)  # sagebrush only
            1.11022302462516e-16 + 2.00000000000000*I
        """
        return self._operate("mul", o)

    __rmul__ = __mul__

    def __truediv__(self, o):
        """The quotient, each part rounded once.

        EXAMPLES::

            sage: C = ComplexField(100); C(1, 2) / C(3, -4)
            -0.20000000000000000000000000000 + 0.40000000000000000000000000000*I
            sage: C(1, 2) / C(0)  # sagebrush only
            +infinity + +infinity*I
        """
        return self._operate("div", o)

    def __rtruediv__(self, o):
        return self._operate("div", o, True)

    def __pos__(self):
        return self

    def __floordiv__(self, o):
        """The quotient, as in Sage.

        EXAMPLES::

            sage: C = ComplexField(100); C(3, 1) // 2, 1 // C(0, 2), C(1) // 0
            (1.5000000000000000000000000000 + 0.50000000000000000000000000000*I, -0.50000000000000000000000000000*I, NaN + NaN*I)
        """
        return self._quotient(o, False)

    def __rfloordiv__(self, o):
        return self._quotient(o, True)

    def _quotient(self, o, swap):
        if self._C._prec >= 53 and isinstance(o, complex) and not hasattr(o, "parent"):
            return NotImplemented  # (Python's complex numbers have no //)
        r = self._operate("div", o, swap)
        if r is NotImplemented or not (self == 0 if swap else o == 0):
            return r
        nan = float("nan")
        return r.parent()(nan, nan)

    def __invert__(self):
        """1/self, each part rounded once.

        EXAMPLES::

            sage: ~ComplexField(100)(1, 2)
            0.20000000000000000000000000000 - 0.40000000000000000000000000000*I
        """
        return self._apply("inv")

    def _order(self, o, op):
        return _parents.complex_order(self, o, op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, o):
        if (_parents.is_exact_number(o) or isinstance(o, (complex, float))
                or type(o).__name__ in ("ComplexDoubleElement", "ComplexNumberMP", "RealNumberMP", "_WideComplex")):
            return _parents.complex_order(self, o, _parents._op.eq)
        if getattr(o, "_is_ffmatrix", False):
            return NotImplemented  # (the matrix compares: c == A as A == c)
        if type(o).__name__ in ("AlgebraicNumber", "AlgebraicReal"):
            return NotImplemented
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array answers for each of its values)
        if type(o).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement"):
            return NotImplemented  # (the element knows its embedding: C(3) == K(3) as K(3) == C(3))
        if type(o).__name__ in ("Polynomial", "Polynomial_nf", "MPolynomial", "PolynomialInexact"):
            return NotImplemented  # the polynomial compares its constant
        if isinstance(o, (str, bytes)):
            # (a string is never a number in a comparison: ComplexField(54)(1) == "1" is False, as Sage's, though
            # ComplexField(54)("1") reads it, B1931)
            return False
        if type(o).__name__ == "Expression":
            return NotImplemented
        m = _sys.modules.get("_sage_ff")
        if m is not None and m.is_generic_polynomial(o):
            return NotImplemented  # (a polynomial over AA or QQbar compares its constant)
        m = _sys.modules.get("_sage_qqbar")
        if m is not None and isinstance(o, m.AlgebraicNumber):
            return m.equals_inexact(o, self)  # (by the exact values: CDF(1/3) == AA(1/3) is False, as RR's)
        # (component by component, each in the coarser field)
        if isinstance(o, complex):
            z = complex(o)
            K = float if type(o) is complex else _rr_class()  # (CC's have RR's exponents)
            return self._re == K(z.real) and self._im == K(z.imag)
        if type(o).__name__ == "ComplexDoubleElement":
            return self == o._z
        if isinstance(o, RealNumberMP) and o._R._rnd != "RNDN":
            # (as a complex number of its precision, which rounds to nearest)
            R = RealField_(min(self._C._prec, o._R._prec), "RNDN")
            return self._im.is_zero() and RealNumberMP._cmpq(_to_real(R, self._re), _to_real(R, o)) == 0
        if isinstance(o, float) and not isinstance(o, _rr_class()):
            o = _rr_class()(float.__float__(o))  # (in a ComplexField(p), whose exponents are not a double's)
        if isinstance(o, (RealNumberMP, float, int, _F)):
            return self._im.is_zero() and self._re == o
        o = self._c(o)
        return o is not None and self._re == o._re and self._im == o._im

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __bool__(self):
        return not (self._re.is_zero() and self._im.is_zero())

    def abs(self):
        """The absolute value, rounded once.

        EXAMPLES::

            sage: ComplexField(30)(3, 4).abs()
            5.0000000
        """
        import _sage_complex
        return _log_element(self._C._R, _sage_complex.absolute(self._numbers(), self._C._prec))

    __abs__ = abs

    def multiplicative_order(self):
        """The multiplicative order if known."""
        return _complex_order(self)

    def norm(self):
        """The square of the absolute value, rounded once.

        EXAMPLES::

            sage: ComplexField(30)(3, 4).norm()
            25.000000
        """
        import _sage_complex
        return _log_element(self._C._R, _sage_complex.norm(self._numbers(), self._C._prec))

    def arg(self):
        """The argument, from -pi to pi, rounded once; an imaginary part -0
        is below the negative real axis.

        EXAMPLES::

            sage: ComplexField(30)(0, 1).arg()
            1.5707963
        """
        import _sage_complex
        return _log_element(self._C._R, _sage_complex.arg(self._numbers(), self._C._prec))

    argument = arg

    def conjugate(self):
        """The complex conjugate.

        EXAMPLES::

            sage: ComplexField(30)(1, 2).conjugate()
            1.0000000 - 2.0000000*I
        """
        return ComplexNumberMP(self._C, self._re, -self._im)

    def sqrt(self, all=False):
        """The principal square root, each part rounded once; with all, the
        list of both roots ([0] for 0).

        EXAMPLES::

            sage: ComplexField(30)(-4).sqrt(), ComplexField(30)(0, 2).sqrt()
            (2.0000000*I, 1.0000000 + 1.0000000*I)
        """
        r = self._apply("sqrt")
        if not all:
            return r
        return [r, -r] if r else [r]

    def nth_root(self, n, all=False):
        """The principal n-th root, self^(1/n); with all, the list of the n
        roots, |self|^(1/n) e^((arg(self) + 2 pi k) I/n) for k = 0, ..., n - 1.

        EXAMPLES::

            sage: C = ComplexField(30); C(-8).nth_root(3), C(2, 11).nth_root(3)
            (1.0000000 + 1.7320508*I, 2.0000000 + 1.0000000*I)
            sage: C(16).nth_root(4, all=True)  # sagebrush only
            [2.0000000, 2.0000000*I, -2.0000000, -2.0000000*I]
        """
        import _sage_complex
        n = int(_sa().ZZ(n))
        if not all:
            return self._apply("nth_root", n)
        return [_complex_value(self._C, v) for v in _sage_complex.nth_root_all(self._numbers(), n, self._C._prec)]

    def exp(self):
        """e^self, each part rounded once.

        EXAMPLES::

            sage: ComplexField(100)(0, 1).exp()
            0.54030230586813971740093660744 + 0.84147098480789650665250232163*I
        """
        return self._apply("exp")

    def log(self, base=None):
        """The principal logarithm log|z| + arg(z)*I (or to the given base),
        each part rounded once; a NaN part gives NaN + NaN*I.

        EXAMPLES::

            sage: ComplexField(30)(-1).log()
            3.1415927*I
        """
        import _sage_log
        C = self._C
        z = _log_number(self._re), _log_number(self._im)
        b = _log_base(C, C._R, base)
        if b is not None and (len(b) != 2 or isinstance(b, str)):
            # (-CC(2) as the base lies below the cut, as it does as self: its logarithm is log 2 - pi*I)
            b = b, _sage_log.NZERO if _below_cut(base) else _sage_log.PZERO
        v = _sage_log.complex_log(z, C._prec) if b is None else _sage_log.complex_log_base(z, b, C._prec)
        return ComplexNumberMP(C, _log_element(C._R, v[0]), _log_element(C._R, v[1]))

    def __pow__(self, n, mod=None):
        """self^n = exp(n log(self)). An integer or rational n is taken
        exactly; another n meets self in their common field.

        EXAMPLES::

            sage: C = ComplexField(100); C(1, 2)^3, C(1, 2)^-2
            (-11.000000000000000000000000000 - 2.0000000000000000000000000000*I, -0.12000000000000000000000000000 - 0.16000000000000000000000000000*I)
            sage: C(-1)^(1/2), C(-4)^(3/2)  # sagebrush only
            (1.0000000000000000000000000000*I, -8.0000000000000000000000000000*I)
        """
        if isinstance(n, _F):
            return self._apply("power_ratio", int(n.numerator), int(n.denominator))
        if isinstance(n, int) or type(n).__name__ == "Integer":
            return self._apply("power_int", int(n))
        if type(n).__name__ == "Expression":
            if n._s[:1] == "z":
                # (I, 1 + 2*I: numbers of the field)
                return self ** self._C(n)
            q = _tree_q(n)
            return (self.log() * n).exp() if q is None else self ** (int(q) if q.denominator == 1 else q)
        if self._C._prec > 53 and type(n) is complex:
            raise TypeError("unsupported operand type(s) for ^: '%s' and 'complex'" % self._C)
        d = self._double(n)
        if d is not None:
            return d ** n
        t = self._pair(n)
        if t is None:
            return NotImplemented
        x, y = t
        return x._apply("power", y._numbers())

    def __rpow__(self, b):
        if type(b) in (float, complex) or _user_float(b):
            # (Python's own numbers as a base come into the field of the exponent, whatever its precision)
            return self._C(b)._apply("power", self._numbers())
        d = self._double(b)
        if d is not None and not isinstance(b, _rr_class()):
            return b ** d
        t = self._pair(b)
        if t is None:
            return NotImplemented
        x, y = t
        return y._apply("power", x._numbers())

    def n(self, prec=None, digits=None):
        """The number in another precision.

        EXAMPLES::

            sage: ComplexField(100)(1, 2).n(20)
            1.0000 + 2.0000*I
        """
        if prec is None and digits is not None:
            prec = digits_to_prec(digits)
        prec = _approx_prec(53 if prec is None else prec, self._C._prec)
        return ComplexField(prec)(self) if prec != 53 else _cc_from_mp(self if self._C._prec == 53 else _cc_mp()(self))

    numerical_approx = N = n

    def is_real(self):
        """Whether the imaginary part is 0.

        EXAMPLES::

            sage: ComplexField(30)(2).is_real(), ComplexField(30)(0, 1).is_real()
            (True, False)
        """
        return self._im.is_zero()

    def factor(self):
        """The factorization: a nonzero element of a field is a unit, so it has
        no prime factors and is its own unit, however integral its value.

        EXAMPLES::

            sage: z = ComplexField(30)(1, 2); z.factor(), list(z.factor())
            (1.0000000 + 2.0000000*I, [])
        """
        return _sa()._unit_factorization(self)

    def is_infinity(self):
        """Whether a part is infinite, as Sage's.

        EXAMPLES::

            sage: C = ComplexField(30); i, n = float('inf'), float('nan')
            sage: C(0, -i).is_infinity(), C(i, n).is_infinity(), C(1, 2).is_infinity()
            (True, True, False)
        """
        return self._re.is_infinity() or self._im.is_infinity()

    def is_positive_infinity(self):
        """Whether self is +infinity: the real part +infinity, the imaginary
        part 0, as Sage's.

        EXAMPLES::

            sage: C = ComplexField(30); i, n = float('inf'), float('nan')
            sage: C(i, 0).is_positive_infinity(), C(i, n).is_positive_infinity(), C(0, i).is_positive_infinity()
            (True, False, False)
        """
        return self._re.is_positive_infinity() and self._im.is_zero()

    def is_negative_infinity(self):
        """Whether self is -infinity: the real part -infinity, the imaginary
        part 0, as Sage's.

        EXAMPLES::

            sage: C = ComplexField(30)
            sage: C(float('-inf'), 0).is_negative_infinity(), C(float('inf'), 0).is_negative_infinity()
            (True, False)
        """
        return self._re.is_negative_infinity() and self._im.is_zero()

    def is_NaN(self):
        """Whether a part is NaN, as Sage's.

        EXAMPLES::

            sage: C = ComplexField(30); n = float('nan')
            sage: C(1, n).is_NaN(), C(float('inf'), n).is_NaN(), C(1, 2).is_NaN()
            (True, True, False)
        """
        return self._re.is_NaN() or self._im.is_NaN()


def _complex_function(name, what, value):
    def f(self):
        return self._apply(name)
    f.__name__ = f.__qualname__ = name
    f.__doc__ = """%s, each part rounded once.

        EXAMPLES::

            sage: ComplexField(30)(1, 1).%s()%s
            %s
        """ % (what[0].upper() + what[1:], name, "  # sagebrush only" if name in ("tan", "tanh") else "", value)
    return f


for _name, _what, _value in (
        ("sin", "the sine", "1.2984576 + 0.63496391*I"),
        ("cos", "the cosine", "0.83373003 - 0.98889771*I"),
        ("tan", "the tangent", "0.27175259 + 1.0839233*I"),
        ("cot", "the cotangent", "0.21762156 - 0.86801414*I"),
        ("sec", "the secant", "0.49833703 + 0.59108384*I"),
        ("csc", "the cosecant", "0.62151802 - 0.30393100*I"),
        ("sinh", "the hyperbolic sine", "0.63496391 + 1.2984576*I"),
        ("cosh", "the hyperbolic cosine", "0.83373003 + 0.98889771*I"),
        ("tanh", "the hyperbolic tangent", "1.0839233 + 0.27175259*I"),
        ("coth", "the hyperbolic cotangent", "0.86801414 - 0.21762156*I"),
        ("sech", "the hyperbolic secant", "0.49833703 - 0.59108384*I"),
        ("csch", "the hyperbolic cosecant", "0.30393100 - 0.62151802*I"),
        ("arcsin", "the arcsine", "0.66623943 + 1.0612751*I"), ("arccos", "the arccosine", "0.90455689 - 1.0612751*I"), ("arctan", "the arctangent", "1.0172220 + 0.40235948*I"),
        ("arcsinh", "the inverse hyperbolic sine", "1.0612751 + 0.66623943*I"), ("arccosh", "the inverse hyperbolic cosine", "1.0612751 + 0.90455689*I"),
        ("arctanh", "the inverse hyperbolic tangent", "0.40235948 + 1.0172220*I"), ("arccoth", "the inverse hyperbolic cotangent", "0.40235948 - 0.55357436*I"),
        ("arcsech", "the inverse hyperbolic secant", "0.53063753 - 1.1185179*I"), ("arccsch", "the inverse hyperbolic cosecant", "0.53063753 - 0.45227845*I")):
    setattr(ComplexNumberMP, _name, _complex_function(_name, _what, _value))
_OPERATORS = {"add": lambda x, y: x + y, "sub": lambda x, y: x - y, "mul": lambda x, y: x * y, "div": lambda x, y: x / y}


from _sage_cc import Element as _Element


class _WideComplex(_Element, ComplexNumberMP):
    """An element of CC with a part that isn't a double."""
    __slots__ = ()

    def _parts(self):
        import _sage_cc
        return _sage_cc.number(self._re), _sage_cc.number(self._im)

    def __pos__(self):
        return self

    def is_imaginary(self):
        """Whether the real part is 0.

        EXAMPLES::

            sage: CC(0, 2^2000).is_imaginary(), CC(1, 2^2000).is_imaginary()
            (True, False)
        """
        return self._re.is_zero()

    def is_zero(self):
        # (a zero is a double)
        return False

    is_one = is_zero

    def parent(self):
        return _sa().CC

    def real(self):
        from _sage_lang import _rr_from_mp
        return _rr_from_mp(self._re)

    real_part = real_ = real

    def imag(self):
        from _sage_lang import _rr_from_mp
        return _rr_from_mp(self._im)

    imag_part = imag


def _symbolic_log_base(base):
    """The number a symbolic log base stands for, as Sage's x.log(b) of a
    real x takes it: a numeric expression other than a non-integral
    rational (SR(2), SR(0), SR(RR(2.5)), SR(CC(2, 0))), its value; any
    other (pi, sqrt(2), SR(1/2)) refused with TypeError, as Sage."""
    v = base.pyobject() if base.is_numeric() else None
    d = getattr(v, "denominator", None)
    if v is None or (d is not None and (d() if callable(d) else d) != 1):
        raise TypeError("unable to convert %r to a real number" % (str(base),))
    return v


def _negative_real_log(x, base=None):
    """The principal log of a negative real, optionally to a base."""
    return x.log(base)


# ------------------------------------------------------------------ symbolic evaluation

def evaluate(expr, prec, R=None):
    """The value of a constant symbolic expression to prec bits: a
    RealNumberMP, or a ComplexNumberMP if it is not real.

    EXAMPLES::

        sage: from _sage_real import evaluate  # sagebrush only
        sage: evaluate(pi + sqrt(2), 100)  # sagebrush only
        4.5558062159628882872643321075
    """
    if R is None:
        R = RealField(prec) if prec != 53 else RealField_(53, "RNDN")
    v = _ev(expr._s, R, prec)
    return v


def _cplx(v, prec):
    C = _complex_mp_field(prec)
    if isinstance(v, ComplexNumberMP):
        return v
    return ComplexNumberMP(C, v, v._R(0))


def _ev(s, R, prec):
    import _sage_expr
    e = _sage_expr._bare(s)
    op = e._op()
    tag = op[0]
    if s.startswith("n"):
        num, den = s[1:].rstrip(";").split("/")
        return R(_F(int(num), int(den)))
    if tag in ("mp", "mpc"):
        return _ev_number(_sage_expr._py_number(s), R, prec)
    if tag == "float":
        # (the bits of a double, or of two)
        return _ev_number(complex(*map(_bits_to_float, s[1:].rstrip(";").split(","))), R, prec)
    if tag == "complex":
        body = s[1:].split(";")
        re, im = _F(body[0]), _F(body[1])
        if im == 0:
            return R(re)
        C = ComplexField_(prec)
        return ComplexNumberMP(C, R(re), R(im))
    if tag == "constant":
        name = s[1:]
        W = prec + 20
        if name == "p":
            return R._fixed(_pi(W), W)
        if name == "e":
            return R(1).exp()
        if name == "g":
            return R._fixed(_euler_gamma(W), W)
        if name == "l":
            return R._fixed(_ln2(W), W)
        if name in ("+", "-"):
            # oo and -oo: RealField(100)(oo) is +infinity, as in Sage
            return RealNumberMP(R, 0, 0, "+inf" if name == "+" else "-inf")
        f = {"pi": "p"}.get(name)
        raise TypeError("cannot evaluate the constant %r" % name)
    if s.startswith("F9:integrate4{") and _sage_expr._closed(e):
        return _ev_number(_sage_expr._integral_value(*e.operands(), prec), R, prec)
    args = [_ev(t, R, prec) for t in op[1:]]
    cx = any(isinstance(a, ComplexNumberMP) for a in args)
    if tag == "add":
        r = args[0]
        for a in args[1:]:
            r = (_cplx(r, prec) + _cplx(a, prec)) if (cx) else r + a
        return _simplify(r)
    if tag == "mul":
        r = args[0]
        for a in args[1:]:
            r = _cplx(r, prec) * _cplx(a, prec) if cx else r * a
        return _simplify(r)
    if tag == "pow":
        b, x = args
        if op[1] == "ce":
            # e^x is exp(x), as in Sage (not a rounded e to the power x)
            return _simplify(x.exp())
        # an exact rational exponent of a real base
        if not cx:
            xs = op[2]
            if xs.startswith("n"):
                num, den = xs[1:].rstrip(";").split("/")
                q = _F(int(num), int(den))
                if q.denominator == 1:
                    return b ** int(q)
                if b._m >= 0 or q.denominator % 2 == 1:
                    if q.denominator == 2 and b._m >= 0:
                        return b.sqrt() ** q.numerator if q.numerator > 0 else 1 / (b.sqrt() ** -q.numerator)
                    if b._m >= 0:
                        return b ** R(q)
            if b._m >= 0:
                return b ** x
            return _simplify(_ev_power(_cplx(b, prec), _cplx(x, prec), op[2]))
        return _simplify(_ev_power(_cplx(b, prec), _cplx(x, prec), op[2]))
    if tag.startswith("fun:"):
        name = tag[4:]
        a = args[0]
        if name == "conjugate":
            return a.conjugate() if isinstance(a, ComplexNumberMP) else a
        if name in ("real_part", "imag_part"):
            re, im = (a._re, a._im) if isinstance(a, ComplexNumberMP) else (a, R(0))
            return re if name == "real_part" else im
        if name == "max" and not cx:
            return max(args)
        if name == "zeta" and len(args) == 1 and isinstance(a, RealNumberMP):
            return a.zeta()
        if name in ("gamma", "zeta") and len(args) == 1 and isinstance(a, ComplexNumberMP) and not (a._re._special or a._im._special):
            return _ev_mpmath(name, a, R, prec)
        if name == _sage_expr._BESSEL_I:
            order = _sage_expr._py_number(op[1])
            if len(args) != 2 or cx or args[1]._special or not isinstance(order, int):
                raise NotImplementedError("bessel_I needs an integer order and a finite real argument")
            # N supplies guard bits. Transfer dyadics in both directions without
            # rounding through a Python float or changing the user's precision.
            try:
                from mpmath import mp
            except ImportError:
                raise NotImplementedError("bessel_I numerical evaluation needs mpmath") from None
            with mp.workprec(prec):
                t = args[1]
                # I_-n = I_n and I_n(-x) = (-1)^n I_n(x). Stay on the
                # positive real axis where mpmath returns an mpf.
                n = abs(int(order))
                v = mp.besseli(n, mp.mpf((abs(t._m), t._e)))
                if t._m < 0 and n % 2:
                    v = -v
                sign, m, e, _ = v._mpf_
                return RealNumberMP(R, *_round_int(-m if sign else m, e, prec, R._rnd))
        # the remaining special functions: gamma and log_gamma of real arguments only
        # (the other ones are 53-bit only, from lib/_special.py)
        from _sage_expr import _SPECIAL_NAMES
        if name in _SPECIAL_NAMES and not (name in ("gamma", "log_gamma") and len(args) == 1 and not isinstance(a, ComplexNumberMP)):
            raise NotImplementedError("%s at more than 53 bits is not available in sagebrush yet" % name)
        if name in ("abs",):
            return abs(a)
        if name in ("arctanh", "arccosh") and len(args) == 1 and not isinstance(a, ComplexNumberMP):
            v = _ev_arc_hyp(name, a, op[1], R, prec)
            if v is not None:
                return v
        if name in ("arcsin", "arccos") and len(args) == 1 and (isinstance(a, ComplexNumberMP) or abs(a) > 1):
            return _ev_arcsin(name, a, prec)
        if isinstance(a, ComplexNumberMP):
            f = getattr(a, {"argument": "arg", "ln": "log"}.get(name, name), None)
            if f is None:
                raise TypeError("cannot evaluate %s numerically" % name)
            return _simplify(f())
        alias = {"arctan": "arctan", "arcsin": "arcsin", "arccos": "arccos", "ln": "log", "gamma": "gamma",
                 "arcsinh": "arcsinh", "arccosh": "arccosh", "arctanh": "arctanh", "sqrt": "sqrt"}
        if name == "log" and len(args) == 2:
            return args[0].log() / args[1].log()
        if name == "arctan2":
            return args[0]._arctan2(args[1])
        if name == "exp":
            return a.exp()
        if name == "arg" and len(args) == 1:
            # (a real's argument, exactly: pi for a negative sign, -0.0 and
            # -oo included, else 0; NaN's is NaN; as Sage's n(arg(-pi)))
            P = a._R
            return a if a._special == "nan" else (P.pi() if a._signbit() else P(0))
        f = getattr(a, alias.get(name, name), None)
        if f is None and name in ("coth", "sech", "csch"):
            # (RealField(200)(coth(2)))
            return 1 / getattr(a, {"coth": "tanh", "sech": "cosh", "csch": "sinh"}[name])()
        if f is None:
            raise TypeError("cannot evaluate %s numerically" % name)
        return f()
    raise TypeError("cannot evaluate %r numerically" % (e,))


def _ev_mpmath(name, a, R, prec):
    """gamma or zeta of the complex number a, by mpmath with 30 bits to spare."""
    try:
        from mpmath import mp
    except ImportError:
        raise NotImplementedError("%s of a complex number at %d bits needs mpmath" % (name, prec)) from None
    with mp.workprec(prec + 30):
        v = getattr(mp, name)(mp.mpc(*[mp.mpf((t._m, t._e)) for t in (a._re, a._im)]))
        parts = []
        for t in (v.real, v.imag):
            sign, m, e, _ = t._mpf_
            parts.append(RealNumberMP(R, *_round_int(-m if sign else m, e, prec, R._rnd)) if m else R(0))
    return _simplify(ComplexNumberMP(ComplexField_(prec), *parts))


def _ev_number(v, R, prec):
    """The inexact number v of an expression, each part rounded into R."""
    if isinstance(v, ComplexNumberMP):
        return ComplexNumberMP(ComplexField_(prec), R(v._re), R(v._im))
    if isinstance(v, complex):
        v = complex(v)
        if v.imag != 0:
            return ComplexNumberMP(ComplexField_(prec), R(v.real), R(v.imag))
        v = v.real
    return R(v)


def _ev_power(b, x, exponent):
    """b^x in ComplexField(p), an exact rational exponent (its text) taken exactly."""
    if exponent.startswith("n"):
        num, den = exponent[1:].rstrip(";").split("/")
        return b ** _F(int(num), int(den))
    return b ** x


def _ev_arcsin(name, a, prec):
    """arcsin or arccos of a complex number, or of a real one past 1 or -1 (where the real methods give NaN), on
    Sage's branches: arcsin(x) is pi/2 - arccosh(x)*I for x > 1, and arcsin(-z) = -arcsin(z).

    Kahan's formulas, with a = sqrt(1 - z) and b = sqrt(1 + z), in which nothing cancels however large or small z
    is: arcsin(z) = atan2(x, Re(a*b)) + asinh(Im(conj(a)*b))*I, and
    arccos(z) = 2*atan2(Re a, Re b) + asinh(Im(conj(b)*a))*I."""
    x, y = (a._re, a._im) if isinstance(a, ComplexNumberMP) else (a, a._R(0))
    if x._special or y._special:
        return RealField(prec)(float("nan"))
    W = RealField(2 * prec + 80)
    x, y = W(x), W(y)

    def root(p, q):
        # the principal square root u + v*I of p + q*I
        m = (p * p + q * q).sqrt()
        if p >= 0:
            u = ((m + p) / 2).sqrt()
            return u, q / (2 * u) if u != 0 else W(0)
        v = ((m - p) / 2).sqrt()
        return abs(q) / (2 * v), -v if q < 0 else v

    def asinh(t):
        if t == 0 or int(t._m.bit_length() + t._e) < -(prec + 20):
            return t
        s = abs(t)
        s = (s + (s * s + 1).sqrt()).log()
        return -s if t < 0 else s

    # (on the cuts, y = 0, both roots take the side of Sage's value)
    (ar, ai), (br, bi) = root(1 - x, -y), root(1 + x, y)
    if name == "arcsin":
        re, im = x._arctan2(ar * br - ai * bi), asinh(ar * bi - ai * br)
    else:
        re, im = 2 * ar._arctan2(br), asinh(br * ai - bi * ar)
    R = RealField(prec) if prec != 53 else (a._re if isinstance(a, ComplexNumberMP) else a)._R
    re, im = R(re), R(im)
    return re if im == 0 else ComplexNumberMP(ComplexField_(prec), re, im)


def _ev_arc_hyp(name, a, arg_s, R, prec):
    """arctanh or arccosh of the real a (its expression arg_s) as Sage's, also off the real domain (audit
    B1901): arctanh(x) for |x| > 1 is log((x + 1)/(x - 1))/2 + sign(x) pi/2 i, arccosh(x) for x <= -1 is
    -arccosh(-x) + pi i, and for |x| < 1 it is arccos(x) i (Sage's NaN for x = +-1/2 is a known
    difference). An exact rational is taken exactly, at the precision its size needs, so 1 + 2^-53 is not
    the pole 1 and -2^1024 not an infinity. At the infinities Sage's values: arctanh(+-oo) is -+pi/2 i,
    arccosh(+-oo) is +infinity. None where the real method is right as it is."""
    q = None
    if arg_s.startswith("n"):
        num, den = arg_s[1:].rstrip(";").split("/")
        q = _F(int(num), int(den))
    special = getattr(a, "_special", None)
    if q is None and special in ("+inf", "-inf"):
        if name == "arccosh":
            return RealNumberMP(R, 0, 0, "+inf")
        C = ComplexField_(prec)
        half_pi = R(0).arccos()
        return ComplexNumberMP(C, R(0), -half_pi if special == "+inf" else half_pi)
    if q is None:
        # (only an exact rational is taken exactly: another argument, exp(-50000) or sqrt(2), keeps the
        # real method, as before (Codex's review of #9978: a capped exact reading lost exp(-50000)))
        return None
    extra = q.numerator.bit_length() + q.denominator.bit_length()
    if extra > 1 << 16:
        # (past 65536 bits the real method, as before, rather than a capped and so inexact reading)
        return None
    W = RealField(prec + 20 + extra)
    one = _F(1)
    if name == "arctanh":
        if abs(q) == 1:
            return None
        re = W((one + q) / (one - q) if abs(q) < 1 else (q + one) / (q - one)).log() / 2
        if abs(q) < 1:
            return R(re)
        half_pi = W(0).arccos()
        return ComplexNumberMP(ComplexField_(prec), R(re), R(half_pi if q > 0 else -half_pi))
    # arccosh
    if abs(q) < 1:
        return ComplexNumberMP(ComplexField_(prec), R(0), R(W(q).arccos()))
    m = abs(q)
    re = (W(m) + W(m * m - one).sqrt()).log() if m != 1 else W(0)
    if q > 0:
        return R(re)
    return ComplexNumberMP(ComplexField_(prec), R(-re), R(W(-1).arccos()))


def _bits_to_float(h):
    """The double with the IEEE bits h (hexadecimal), as a Fraction."""
    b = int(h, 16)
    sign = -1 if b >> 63 else 1
    ex = (b >> 52) & 0x7FF
    man = b & ((1 << 52) - 1)
    if ex == 0:
        return sign * _F(man, 1 << 1074)
    if ex == 0x7FF:
        return float("inf") * sign if not man else float("nan")
    v = _F((1 << 52) + man) * (_F(2) ** (ex - 1075))
    return sign * v


def _simplify(v):
    if isinstance(v, ComplexNumberMP) and v._im.is_zero():
        return v._re
    return v


# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-8, SPEC-7
def _algebraic_box(s, bits, proof):
    """Enclose an SR constant with exact algebraic leaves. Return dyadic
    endpoints in the same order as the engine's enclose_ball."""
    import _sage_expr as sym
    from _sage_qqbar import _convert
    F = RealIntervalField(bits)
    zero = F(0)

    class Refine(Exception):
        pass

    def point(t):
        box = sym._engine("enclose_ball", t, str(bits), proof)
        if box[0] == "retry":
            raise Refine
        if len(box) != 8:
            raise NotImplementedError("Cannot enclose this function at an algebraic argument.")
        ends = []
        for i in range(0, 8, 2):
            e = int(box[i + 1])
            if abs(e) > _EXACT_BITS:
                raise NotImplementedError("This enclosure exceeds the exact arithmetic budget.")
            ends.append(_F(int(box[i], 16)) * _F(2)**e)
        return F._mk(*ends[:2]), F._mk(*ends[2:])

    def atom(v):
        x, y, r = v._ball(bits // 3 + 1)
        a = zero if abs(x) <= r and not v.real() else F._mk(x-r, x+r)
        b = zero if abs(y) <= r and v._is_real() else F._mk(y-r, y+r)
        return a, b

    def mul(u, v):
        a, b = u
        c, d = v
        return a*c - b*d, a*d + b*c

    def integer_power(z, n):
        if n < 0:
            a, b = z
            norm = a*a + b*b
            if norm.contains_zero():
                raise Refine
            z, n = (a/norm, -b/norm), -n
        result = F(1), zero
        while n:
            if n & 1:
                result = mul(result, z)
            n >>= 1
            if n:
                z = mul(z, z)
        return result

    def middle(a):
        return (a._lo + a._hi) / 2

    def trig(a):
        # Both derivatives are bounded by one on the real axis.
        m = middle(a)
        delta = F._mk(a._lo - m, a._hi - m)
        t = sym._to_s(m)
        return tuple(point(sym._engine("fun", name, t)[0])[0] + delta for name in ("sin", "cos"))

    def exponential(z):
        a, b = z
        mag = a.exp()
        if b._lo == b._hi == 0:
            return mag, zero
        sn, cs = trig(b)
        return mag*cs, mag*sn

    def logarithm(z):
        a, b = z
        real = b._lo == b._hi == 0
        d = max(a._lo, -a._hi, b._lo, -b._hi)
        if d <= 0 or (not real and b.contains_zero() and a._lo <= 0):
            raise Refine
        m = sym._expr(middle(a)) + sym.I * sym._expr(middle(b))
        x, y = point(sym._engine("fun", "log", m._s)[0])
        # Integrate 1/z on the segment from the center to any point.
        r = (a._hi - a._lo + b._hi - b._lo) / (2*d)
        delta = F._mk(-r, r)
        return x + delta, y if real else y + delta

    def visit(t):
        if not isinstance(t, sym._AlgebraicWire):
            return point(t)
        value = sym._atom(t)
        if value is not None:
            return atom(value)
        tag, *args = sym._call("operator", t)
        if tag == "pow" and args[0] == "ce":
            return exponential(visit(args[1]))
        z = visit(args[0])
        if tag in ("add", "mul"):
            for arg in args[1:]:
                w = visit(arg)
                z = mul(z, w) if tag == "mul" else (z[0]+w[0], z[1]+w[1])
            return z
        a, b = z
        if tag == "pow":
            q = sym._py_number(args[1])
            if isinstance(q, int):
                return integer_power(z, q)
            if args[1] == "n1/2;" and b._lo == b._hi == 0:
                if a._hi < 0:
                    return zero, (-a).sqrt()
                if a._lo >= 0:
                    return a.sqrt(), zero
                raise Refine
            return exponential(mul(logarithm(z), visit(args[1])))
        if tag == "fun:abs":
            return (a*a + b*b).sqrt(), zero
        if tag == "fun:log":
            return logarithm(z)
        if tag in ("fun:sin", "fun:cos", "fun:sinh", "fun:cosh"):
            if tag.endswith("h"):
                a, b = b, a
            sn, cs = trig(a)
            pos, neg = b.exp(), (-b).exp()
            ch, sh = (pos + neg)/2, (pos - neg)/2
            if tag == "fun:sin":
                return sn*ch, cs*sh
            if tag == "fun:cos":
                return cs*ch, -sn*sh
            if tag == "fun:sinh":
                return cs*sh, sn*ch
            return cs*ch, sn*sh
        raise NotImplementedError("Cannot certify this operation on algebraic constants.")

    try:
        if proof:
            try:
                value = _convert(sym.Expression(s))
            except (NotImplementedError, TypeError, ValueError, ArithmeticError):
                value = None
            z = visit(s) if value is None else atom(value)
        else:
            z = visit(s)
    except Refine:
        return ["retry"]
    result = []
    for part in z:
        for q in (part._lo, part._hi):
            result.extend(("%x" % q.numerator, str(1 - q.denominator.bit_length())))
    return result


def _certified_n(expr, prec):
    """Round certified component bounds once, or return None for the base evaluator."""
    import _sage_expr
    from _sage_lang import _rr_from_mp, _rr_mp
    R = _rr_mp() if prec == 53 else RealField(prec)
    # The field's own precision ceiling also bounds the working integers.
    limit = min(_EXACT_BITS, 64 * prec)
    w = min(limit, prec + 24)
    proof = ""
    s = expr._s
    # Only for numerical evaluation, identify log(2) with the named
    # constant. Independent enclosures cannot certify exact cancellation.
    if _sage_expr.log2._s in s:
        logarithm = _sage_expr.log(2)._s
        if logarithm in s:
            s = _sage_expr._call("subs", s, logarithm, _sage_expr.log2._s)[0]
    while True:
        box = _sage_expr._call("enclose_ball", s, str(w), proof)
        if box[0] == "base":
            return None
        if box[0] == "complex_nan":
            return ComplexField(prec)(float("nan"), float("nan"))
        if box[0] in ("inf", "-inf", "nan"):
            return RealField(prec)(box[0])
        if box[0] != "retry":
            # The exact dyadic endpoints must agree after rounding in
            # *both* components. No midpoint or binary64 conversion.
            ends = [_round_int(int(box[i], 16), int(box[i + 1]), prec, R._rnd)
                    for i in range(0, 8, 2)]
            if ends[0] == ends[1] and ends[2] == ends[3]:
                re = RealNumberMP(R, *ends[0])
                if ends[2][0]:
                    z = ComplexNumberMP(_complex_mp_field(prec), re, RealNumberMP(R, *ends[2]))
                    if prec != 53:
                        return z
                    return _cc_from_mp(z)
                return _rr_from_mp(re) if prec == 53 else re
            # First refine. The next enclosure may already exclude zero,
            # in which case the engine skips the proof for that part.
            if any(ends[i] != ends[i + 1] and ends[i][0] <= 0 <= ends[i + 1][0] for i in (0, 2)):
                proof = "proof"
        if w == limit:
            # (enclosures never decide that algebraic numbers cancel: CC((AA(2).sqrt() - sqrt(2))^(1/3)) is 0)
            t = _sage_expr._atoms()._without_zeros(expr._s) if "@aa:" in expr._s else None
            if t is not None:
                return _certified_n(_sage_expr.Expression(t), prec)
            raise NotImplementedError("cannot certify numerical approximation to %s bits at %s working bits" % (prec, w))
        w = min(limit, 2 * w)


def _is_algebraic(x):
    """Whether x is an element of AA or QQbar (by its class, not its class's name: an int subclass named
    AlgebraicReal is an int; Codex review of #9255)."""
    if type(x).__name__ not in ("AlgebraicNumber", "AlgebraicReal"):
        return False
    from _sage_qqbar import AlgebraicNumber
    return isinstance(x, AlgebraicNumber)


def _embedded_value(x):
    """An irrational element of a number field with an embedding as an element of QQbar; None for anything else."""
    if type(x).__name__ != "NumberFieldElement":
        return None
    import _sage_nf
    if not isinstance(x, _sage_nf.NumberFieldElement) or x._is_rational() or not _sage_nf._nf_embedded(x._K):
        return None
    return _sage_nf._more()._algebraic(x)


def N(x, prec=None, digits=None):
    """A numerical approximation to prec bits or digits decimal digits.

    For constant symbolic expressions built from supported ball operations,
    N certifies rounding in each component or raises if refinement fails.
    If any function lacks an enclosure (for example erf or zeta), N uses
    the original numerical evaluator for the entire expression. Its digits
    have no rounding guarantee.

    EXAMPLES::

        sage: from _sage_real import N as _N  # sagebrush only
        sage: _N(pi, digits=30)  # sagebrush only
        3.14159265358979323846264338328
    """
    prec = _asked_prec(prec, digits)
    if prec is None:
        prec = 53
    from _sage_lang import RealNumber
    from _sage_rdf import RealDoubleElement
    if isinstance(x, float) and not isinstance(x, (RealDoubleElement, RealNumber)):
        # (a Python float, or a subclass: a double, 53 bits as in Sage)
        # (its own double: a subclass's __float__ is not called; a Python
        # float has at most 53 bits, a subclass is converted as it is, as
        # in Sage)
        p = _approx_prec(prec, 53) if type(x) is float else _prec_int(prec)
        return RealField(p)(float.__float__(x))
    prec = _prec_int(prec)
    s = getattr(x, "_s", None)
    if s is not None:
        if "F9:integrate4{" in s:
            return x.n(prec)
        v = _certified_n(x, prec)
        if v is not None:
            return v
        # (past 53 bits a conjugate is one of the value at that precision: its parts as doubles gave 16 right digits)
        v = evaluate(x if prec > 53 else x._base_conjugates(), prec + 20)
        if isinstance(v, ComplexNumberMP):
            return ComplexField(prec)(v) if prec != 53 else _sa().CC(complex(v))
        return RealField(prec)(v) if prec != 53 else _sa().RR(v)
    if isinstance(x, (RealNumberMP, ComplexNumberMP)):
        return x.n(prec)
    # (an element of RR or RDF: its own n(), which refuses a precision past
    # its 53 bits, as Sage's N does)
    if isinstance(x, float):
        return x.n(prec)
    return RealField(prec)(x)


# ------------------------------------------------------------------ intervals

_IFIELDS = {}


def RealIntervalField(prec=53):
    """The field of real intervals with endpoints of prec bits.

    EXAMPLES::

        sage: RealIntervalField(10), RealIntervalField(10)(1/3)
        (Real Interval Field with 10 bits of precision, 0.334?)
        sage: RIF(pi), RealIntervalField(100)(2).sqrt()
        (3.141592653589794?, 1.414213562373095048801688724210?)
    """
    prec = int(prec)
    if prec < 1:
        raise ValueError("the precision of a real interval field must be at least 1 bit, not %d" % prec)
    if prec not in _IFIELDS:
        _IFIELDS[prec] = RealIntervalField_(prec)
    return _IFIELDS[prec]


class RealIntervalField_:
    """A real interval field.

    EXAMPLES::

        sage: RealIntervalField(30).precision()
        30
    """

    def __getitem__(self, names):
        """A ring over this one: RIF[['w']], power series in w.

        EXAMPLES::

            sage: RIF[['w']]
            Power Series Ring in w over Real Interval Field with 53 bits of precision
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def __init__(self, prec):
        self._prec = prec

    def _ball_box(self, x):
        """The ends of the engine's enclosure of the real constant x, narrower than this field's precision, or None
        (a function without one, a value that isn't real, not separated from 0, or past 2^(10^6))."""
        import _sage_expr
        for w in (self._prec + 32, 4 * self._prec + 256, 16 * self._prec + 1024):
            b = _sage_expr._ball(x, w)
            if b == "base":
                return None
            if b is None or any(m for m, _ in b[1]):
                continue
            (a, i), (c, j) = b[0]
            if max(abs(i), abs(j)) > 10 ** 6:
                return None
            lo, hi = (_F(m * 2 ** k) if k >= 0 else _F(m, 2 ** -k) for m, k in ((a, i), (c, j)))
            if hi - lo <= min(abs(lo), abs(hi)) / 2 ** (self._prec + 2):
                return lo, hi
        return None

    def _tree(self, x, count, depth):
        """x evaluated in this field: rationals, pi, e, sums, products,
        quotients, integer powers and square roots (also x^(p/2)); anything
        else, more than 10000 nodes or more than 64 levels (HARD-33D-1)
        raises _NoTree."""
        import operator as o
        count[0] += 1
        if count[0] > 10000 or depth > 64:
            raise _NoTree()
        q = _tree_q(x)
        if q is not None:
            return self._mk(q, q)
        # (pi and e by their encoding, in constant time, not by rendering
        # the subtree at every node, HARD-33D-2)
        if x._s in _constants():
            v = evaluate(x, self._prec + 40)
            c = v._q()
            err = abs(c) / (_F(2) ** (self._prec + 30))
            return self._mk(c - err, c + err)
        try:
            op, args = x.operator(), x.operands()
        except Exception:
            raise _NoTree()
        try:
            if op is o.add and args:
                r = self._tree(args[0], count, depth + 1)
                for a in args[1:]:
                    r = r + self._tree(a, count, depth + 1)
                return r
            if op is o.mul and args:
                r = self._tree(args[0], count, depth + 1)
                for a in args[1:]:
                    r = r * self._tree(a, count, depth + 1)
                return r
            if op is o.pow and len(args) == 2:
                if args[0]._s == "ce":
                    return self._tree(args[1], count, depth + 1).exp()
                e = _tree_q(args[1])
                if e is None or e.denominator not in (1, 2) or abs(e.numerator) > 1000:
                    raise _NoTree()
                b = self._tree(args[0], count, depth + 1)
                if e.denominator == 2:
                    if b._lo < 0:
                        raise _NoTree()
                    b = b.sqrt()
                n = e.numerator
                return b ** n if n >= 0 else 1 / (b ** -n)
            if len(args) == 1 and x._op()[0] == "fun:exp":
                return self._tree(args[0], count, depth + 1).exp()
            if getattr(op, "__name__", None) == "sqrt" and len(args) == 1:
                b = self._tree(args[0], count, depth + 1)
                if b._lo < 0:
                    raise _NoTree()
                return b.sqrt()
        except (ZeroDivisionError, NotImplementedError, ArithmeticError, ValueError):
            raise _NoTree()
        raise _NoTree()

    def __repr__(self):
        return "Real Interval Field with %d bits of precision" % self._prec

    def __contains__(self, x):
        if _is_real(x) or hasattr(x, "degree") and _is_real(_layer(x)[1]):
            return False  # (a number of a limited precision has no canonical interval)
        x = _series_value(x)
        if _is_a(x, _NUMBER_FIELD):
            from _sage_nf_numeric import interval_place
            if not x._is_rational() or not interval_place(x._K):
                return False
            t = self(x)
            return t._lo == t._hi
        q = _rational(x)
        if q is not None and not isinstance(x, _F):
            # (a rational number of AA, SR or an embedded number field: by its value)
            return x in _sa().SR and _member(self, q)
        try:
            return _member(self, x)
        except NotImplementedError:
            return False  # (a symbolic value with no enclosure: I, x)

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: RIF.is_field()
            True
        """
        return True

    def __eq__(self, o):
        return isinstance(o, RealIntervalField_) and o._prec == self._prec

    def __hash__(self):
        return hash(("RIF", self._prec))

    def precision(self):
        """The precision of the endpoints.

        EXAMPLES::

            sage: RIF.precision()
            53
        """
        return _sa().Integer(self._prec)

    prec = precision

    def is_exact(self):
        """False.

        EXAMPLES::

            sage: RIF.is_exact()
            False
        """
        return False

    def has_coerce_map_from(self, S):
        """Whether S coerces into this interval field, as Sage 10.10 decides it: an
        interval field of at least this precision, ZZ, QQ, Python's int, AA and number
        fields embedded in the reals; never a floating-point field (its elements are not
        intervals), Python's float, complex or bool, or a ring in variables. What these
        rules don't decide is refused (NotImplementedError), never guessed.

        EXAMPLES::

            sage: RIF.has_coerce_map_from(RealIntervalField(100)), RIF.has_coerce_map_from(RealIntervalField(30))
            (True, False)
            sage: RIF.has_coerce_map_from(QQ), RIF.has_coerce_map_from(RR), RIF.has_coerce_map_from(AA)
            (True, False, True)

        A number field by its embedding, a quadratic one also without::

            sage: RIF.has_coerce_map_from(QuadraticField(2, 'a')), RIF.has_coerce_map_from(CyclotomicField(3))
            (True, False)
        """
        sa = _sa()
        if isinstance(S, RealIntervalField_):
            return S._prec >= self._prec
        if isinstance(S, type):
            return S is int
        if S is sa.ZZ or S is sa.QQ:
            return True
        t = type(S).__name__
        if t == "_AlgebraicRealField":
            return True
        if t == "_AlgebraicField":
            return False
        if t == "NumberField_absolute":
            from _sage_nf_numeric import interval_map
            return interval_map(S)
        r = str(S)
        if r.startswith(("Real Field", "Real Double Field", "Complex Field", "Complex Double Field",
                         "Complex Interval Field", "Symbolic Ring")):
            return False
        try:
            if S.characteristic() != 0:
                return False
        except Exception:
            pass
        import _parents
        if _parents._in_variables_(S):
            return False
        raise NotImplementedError("whether %s coerces into %s is not known in sagebrush yet" % (S, self))

    def coerce(self, x):
        """x in this interval field when its parent coerces in, else TypeError.

        EXAMPLES::

            sage: RIF.coerce(1/3)
            0.3333333333333334?
        """
        import _parents
        P = _parents.parent_of(x)
        if P is self or self == P:
            return x
        if not self.has_coerce_map_from(P):
            raise TypeError("no canonical coercion from %s to %s" % (P, self))
        return self(x)

    def pi(self):
        """An interval containing pi.

        EXAMPLES::

            sage: RIF.pi()
            3.141592653589794?
        """
        W = self._prec + 30
        p = _pi(W)
        return self._mk(_F(p - 2, 1 << W), _F(p + 2, 1 << W))

    def _of(self, x):
        """x as an argument of _sage_interval.interval: an int, a Fraction, an end or a pair of ends."""
        if isinstance(x, int):
            return int(x)
        if isinstance(x, _F) or type(x).__name__ == "Rational":
            return _F(x)
        if isinstance(x, (float, RealNumberMP)):
            m = x if isinstance(x, RealNumberMP) else _rr_big_mp(x)
            if m is not None and not m._special:
                return m._m, m._e
            return _end(_exact_real(x))
        return (x if isinstance(x, RealIntervalElement) else self(x))._ends()

    def _join(self, x, y):
        """The smallest interval of this field that contains x and y (numbers or intervals, in either order)."""
        from _sage_interval import interval
        lo, hi = interval(self._of(x), self._of(y), self._prec)
        minus = lo == (0, 0) and any(isinstance(e, RealIntervalElement) and e._ends()[0] == "-0" for e in (x, y))
        return RealIntervalElement(self, _end_value(lo), _end_value(hi), 2 * minus + (hi == (0, 0)))

    def _text(self, x):
        """An interval from a string: a decimal number, infinity, NaN, or two of them in brackets.

        EXAMPLES::

            sage: RIF('0.1'), RIF('[1 .. 2.5]').endpoints(), RIF('[1, infinity]')
            (0.1000000000000000?, (1.00000000000000, 2.50000000000000), [1.0000000000000000 .. +infinity])
        """
        t = x.strip()
        ends = [t, t]
        if t[:1] == "[" and t[-1:] == "]":
            ends = t[1:-1].split(".." if ".." in t else ",")
        v = [_text_number(e.strip()) for e in ends]
        if len(v) != 2 or None in v:
            raise TypeError("unable to convert %r to real interval" % x)
        if v[0] > v[1]:
            raise ValueError("the lower end of the interval %s is greater than its upper end" % x)
        # (each end as it is written: a NaN beside a number, the sign of a zero)
        a, b = self._join(v[0], v[0]), self._join(v[1], v[1])
        minus = [e.strip()[:1] == "-" for e in ends]
        return RealIntervalElement(self, a._lo, b._hi, 2 * minus[0] + (not minus[1]))

    def _mk(self, lo, hi):
        if type(lo) is float or type(hi) is float:
            # (an infinite or NaN end, the only floats among the ends)
            raise NotImplementedError("arithmetic with an interval that has an infinite or NaN end is not available in sagebrush yet")
        p = self._prec
        a = _round_q(lo.numerator, lo.denominator, p, "RNDD") if lo else (0, 0)
        b = _round_q(hi.numerator, hi.denominator, p, "RNDU") if hi else (0, 0)
        return RealIntervalElement(self, _F(a[0]) * _F(2) ** a[1] if a[0] else _F(0), _F(b[0]) * _F(2) ** b[1] if b[0] else _F(0))

    def __call__(self, x=0, y=None):
        """An interval: around a number or expression, or [x, y].

        EXAMPLES::

            sage: RIF(1, 2), RIF(1/3)
            (2.?, 0.3333333333333334?)
            sage: RIF(pi, 3).endpoints(), RIF((2, 1)).endpoints(), RIF(0, infinity)
            ((3.00000000000000, 3.14159265358980), (1.00000000000000, 2.00000000000000), [0.0000000000000000 .. +infinity])
        """
        def placed(t):
            return self(t) if _is_a(t, _NUMBER_FIELD) else t
        if x is None:
            raise TypeError("unable to convert None to real interval")
        if y is None and isinstance(x, (tuple, list)):
            if len(x) != 2:
                raise TypeError("list defining an interval must have length 2")
            return self._join(*map(placed, x))
        if y is not None:
            return self._join(placed(x), placed(y))
        if isinstance(x, RealIntervalElement):
            return self._join(x, x)
        if isinstance(x, (complex, _Element, ComplexNumberMP)) or type(x).__name__ == "ComplexDoubleElement":
            re, im = (x.real, x.imag) if type(x) is complex else (x.real(), x.imag())
            if not im == 0:
                raise TypeError("unable to convert complex number %s to real interval" % (x,))
            x = re
        if _is_a(x, _NUMBER_FIELD):
            from _sage_nf_numeric import interval_value
            x = interval_value(x)
        elif type(x).__name__ in ("_RelativeElement", "_TowerElement"):
            try:
                x = x._rational_()
            except TypeError:
                raise ValueError("no real image specified for this relative element") from None
        if _is_algebraic(x):
            # (an algebraic real: a rational one is a point, another its certified ball rounded
            # outward, as Sage's RIF(AA(2).sqrt()); it was a TypeError, audit B1876. The ball is refined
            # until it is narrower than the field's precision at its value, so a value left by cancellation,
            # 10^40 sqrt(2) less a close integer, gets an enclosure of its own size; Codex review of #9255)
            if not x._is_real():
                raise TypeError("unable to convert %r to a real interval" % (x,))
            if x._is_rational():
                return self._mk(x._q(), x._q())
            d = int(self._prec * 0.30103) + 20
            for _ in range(12):
                re, im, err = x._ball(d)
                re, err = _F(re), _F(err)
                if err == 0 or (re != 0 and err * (2 ** (self._prec + 2)) <= abs(re)):
                    break
                d *= 2
            return self._mk(re - err, re + err)
        if isinstance(x, (int, _F)) or type(x).__name__ in ("Integer", "Rational"):
            q = _F(x)
            return self._mk(q, q)
        if isinstance(x, (float, RealNumberMP)):
            # (its exact value: a decimal literal is the binary number it stands for, as in Sage)
            q = _exact_real(x)
            return self._mk(q, q) if type(q) is not float else RealIntervalElement(self, q, q)
        if isinstance(x, str):
            return self._text(x)
        if getattr(x, "_s", None) is not None:
            # an exact number is a point; anything else gets the engine's
            # certified enclosure (outward rounding, in doubles), or none: a
            # radius guessed around an approximation enclosed 0 for
            # 10^100 (exp(10^-100) - 1), which is above 1 (the systematic
            # review's ROOT-F3)
            s = x._s
            if s.startswith("n") and s.endswith(";") and "/" in s:
                try:
                    q = _F(*map(int, s[1:-1].split("/")))
                    return self._mk(q, q)
                except ValueError:
                    pass
            t = str(x)
            if t in ("+Infinity", "-Infinity"):
                q = float(t)
                return RealIntervalElement(self, q, q)
            if t in ("pi", "e"):
                # a constant alone: its high-precision value has no
                # cancellation, so a tight interval around it is sound
                v = evaluate(x, self._prec + 40)
                q = v._q()
                err = abs(q) / (_F(2) ** (self._prec + 30))
                return self._mk(q - err, q + err)
            # (an expression of numbers, pi and e with + - * /, integer
            # powers and square roots: evaluated in this field's interval
            # arithmetic, so as tight as its precision, CORR-AA4-1)
            too_large = None
            try:
                return self._tree(x, [0], 0)
            except (_NoTree, RecursionError):
                pass
            except MemoryError as e:
                # (1/(1 + e^(10^9)): the enclosure in doubles may still answer)
                too_large = e
            import _sage_expr
            r = self._ball_box(x)
            if r is not None:
                return self._mk(*r)
            r = _sage_expr._call("enclose", s)
            if len(r) == 2:
                return self._mk(_F(float(r[0])), _F(float(r[1])))
            if too_large is not None:
                raise too_large
            if x.variables() or _not_real(x):
                raise TypeError("unable to simplify to a real interval approximation")
            raise NotImplementedError("no certified enclosure of %r" % (x,))
        q = _F(x)
        return self._mk(q, q)


class _NoTree(Exception):
    """an expression RealIntervalField cannot evaluate in its own arithmetic"""


_CONSTANTS = []


def _constants():
    """the encodings of pi and e, found once"""
    if not _CONSTANTS:
        import _sage_expr
        _CONSTANTS.extend(_sage_expr._call("const", c)[0] for c in ("pi", "e"))
    return _CONSTANTS


def _tree_q(x):
    """x as an exact Fraction if it is a rational literal, else None"""
    s = x._s
    if s.startswith("n") and s.endswith(";") and "/" in s:
        try:
            return _F(*map(int, s[1:-1].split("/")))
        except ValueError:
            return None
    return None


def _exact_real(x):
    """A float or an element of a real field as an exact Fraction, or as a float if it is infinite or NaN."""
    m = x if isinstance(x, RealNumberMP) else _rr_big_mp(x)
    if m is not None:
        return float(m._special) if m._special else _end_value((m._m, m._e))
    x = float.__float__(x)
    return _F(x) if math.isfinite(x) else x


def _end(q):
    """An end of an interval, a dyadic Fraction or a float that is infinite or NaN, as _sage_interval takes it."""
    if type(q) is float:
        return "nan" if q != q else "+inf" if q > 0 else "-inf"
    return q.numerator, 1 - q.denominator.bit_length()


def _end_in(R, q):
    """The end q in the real field R of its interval's precision."""
    if type(q) is not _F or max(abs(q.numerator).bit_length(), q.denominator.bit_length()) <= 1000:
        return R(q)
    m, e = _end(q)
    t = (m & -m).bit_length() - 1
    return R(m >> t) * R(2) ** (e + t)


def _end_value(e):
    """The inverse of _end."""
    if type(e) is str:
        return _F(0) if e == "-0" else float(e)
    return _F(e[0] << e[1]) if e[1] >= 0 else _F(e[0], 1 << -e[1])


_TEXT_NUMBER = _re.compile(r"[+-]?(\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?")


def _text_number(t):
    """The number a string stands for, a Fraction or a float that is infinite or NaN; None if it isn't one."""
    t = t.lower()
    if t in ("nan", "inf", "+inf", "-inf", "infinity", "+infinity", "-infinity"):
        return float(t)
    m = _TEXT_NUMBER.fullmatch(t)
    if m is None:
        return None
    if m[2] and abs(int(m[2][1:])) > _EXACT_BITS:
        raise NotImplementedError("an end of an interval with the decimal exponent %s is not available in sagebrush yet" % m[2][1:])
    return _F(t)


def _not_real(x):
    """Whether the engine's enclosure of the constant x proves that its imaginary part isn't 0."""
    import _sage_expr
    b = _sage_expr._ball(x, 128)
    if b is None or b == "base":
        return False
    (a, _), (c, _) = b[1]
    return a > 0 or c < 0


def _without_variables(o):
    """The refusal of a symbolic expression with variables beside an interval."""
    if getattr(o, "_s", None) is not None and o.variables():
        raise NotImplementedError("an interval beside a symbolic expression with variables is not available in sagebrush yet")


RIF = RealIntervalField(53)


class RealIntervalElement:
    """A real interval [lo, hi], printed as Sage prints it (with ?).

    EXAMPLES::

        sage: I = RIF(1/3); I, I.lower(), I.upper(), I.endpoints()
        (0.3333333333333334?, 0.333333333333333, 0.333333333333334, (0.333333333333333, 0.333333333333334))

    Membership of an algebraic real is decided from its exact value, refined
    as far as needed. Known difference from Sage, by ruling (correctness over
    bug-compatibility, #9255): Sage decides from whatever interval the number
    holds at that moment, so a fresh ``AA(2).sqrt()^2 in RIF(2)`` is False
    there and becomes True once the value has been compared with 2. The
    value is exactly 2, so here it is True from the start:

        sage: AA(1) in RIF(0, 2), AA(3) in RIF(0, 2), AA(2).sqrt()^2 in RIF(2)
        (True, False, True)

    Powers are tight (an even power of an interval containing 0 starts at 0),
    and the printing follows sage.rings.real_mpfi.printing_style:

        sage: x = RIF(-1, 1); 1 - x^2, 1 - x*x, RIF(-2, -1)^3, RIF(1, 2)^-1, RIF(0, 4)
        (1.?, 1.?, -1.?e1, 1.?, 1.?e1)
        sage: sage.rings.real_mpfi.printing_style = 'brackets'
        sage: 1 - x^2, RIF(2)
        ([0.0000000000000000 .. 1.0000000000000000], [2.0000000000000000 .. 2.0000000000000000])
        sage: sage.rings.real_mpfi.printing_style = 'question'
    """

    # The ends are Fractions, or floats if they are infinite or NaN.  _z: the signs of ends 0, as Sage prints them:
    # + 1: an upper end 0 is +0, not -0; + 2: a lower end 0 is -0, not +0.
    __slots__ = ("_F_", "_lo", "_hi", "_z")

    def __init__(self, Fld, lo, hi, z=0):
        self._F_, self._lo, self._hi, self._z = Fld, lo, hi, int(z)

    def _ends(self):
        """The ends as _sage_interval takes them."""
        lo, hi, z = self._lo, self._hi, self._z
        return "-0" if not lo and z & 2 else _end(lo), _end(hi) if hi or z & 1 else "-0"

    def _inner(self):
        """Whether the end next to 0 of an interval that doesn't go across 0 has a minus sign."""
        if self._lo >= 0:
            return not self._lo and self._z & 2 != 0
        return self._hi < 0 or not self._z & 1

    def _finite(self):
        """The interval itself if both ends are finite; else the refusal."""
        if type(self._lo) is float or type(self._hi) is float:
            raise NotImplementedError("this function of an interval with an infinite or NaN end is not available in sagebrush yet")
        return self

    def parent(self):
        """The interval field.

        EXAMPLES::

            sage: RIF(1).parent()
            Real Interval Field with 53 bits of precision
        """
        return self._F_

    def __repr__(self):
        """As Sage prints an interval: sage.rings.real_mpfi.printing_style
        'question' (the default) or 'brackets' (examples in the class's
        docstring)."""
        return self.str()

    __str__ = __repr__

    def simplest_rational(self):
        """The rational of least denominator contained in this interval."""
        from _sage_cf import simplest_closed
        self._finite()
        return simplest_closed(self._lo, self._hi)

    def exp(self):
        """An outward enclosure of the exponential, monotone on this interval.

        EXAMPLES::

            sage: RIF(1/3).exp(), exp(RIF(-3)), RIF(0).exp()
            (1.395612425086090?, 0.04978706836786394?, 1)
            sage: import _capacity; saved_hf = _capacity.heap_figure  # sagebrush only
            sage: _capacity.heap_figure = lambda: 4 * 10^6  # sagebrush only
            sage: try:  # sagebrush only
            ....:     RIF(5 * 10^5).exp()
            ....: except MemoryError as e:
            ....:     print(str(e).splitlines()[1].split(" needs")[0])
            Enclosing an exponential
            sage: RIF(-5 * 10^5).exp().lower(), RIF(-5 * 10^5).exp() < 10^-1000  # sagebrush only
            (0.000000000000000, True)
            sage: _capacity.heap_figure = saved_hf; _capacity.heap_figure is saved_hf  # sagebrush only
            True
        """
        self._finite()
        lo, hi = self._exp_point(self._lo, "RNDD"), self._exp_point(self._hi, "RNDU")
        return self._F_._mk(lo, hi)

    def _by_ends(self, name, *more, flip=False):
        """The interval of a monotone function, a method of the real numbers, from its values at the ends, each rounded
        outward (flip: a decreasing function); NaN where one end has no real value, as MPFI.

        EXAMPLES::

            sage: RIF(1, 2).sinh(), RIF(1/2).arccos(), RIF(0, 1).log(), RIF(1, 2).arcsin()
            (3.?, 1.047197551196598?, [-infinity .. -0.0000000000000000], [.. NaN ..])
        """
        p, ends = self._F_._prec, (self._hi, self._lo) if flip else (self._lo, self._hi)
        ends = [e if e or self._z & 1 else "-0" for e in ends]
        v = [getattr(_end_in(RealField_(p, r), e), name)(*more) for e, r in zip(ends, ("RNDD", "RNDU"))]
        nan = any(not isinstance(x, RealNumberMP) or x._special == "nan" for x in v)
        if nan:
            return self._F_("NaN")
        r = self._F_._join(*v)
        if not r._hi and str(v[1])[0] != "-":
            r._z |= 1
        return r

    def __abs__(self):
        """The interval of the absolute values.

        EXAMPLES::

            sage: abs(RIF(-3, 1)).endpoints(), abs(RIF(-2, -1)), RIF(3).abs()
            ((0.000000000000000, 3.00000000000000), 2.?, 3)
        """
        return self if self._lo >= 0 else -self if self._hi <= 0 else self._F_._join(0, max(-self._lo, self._hi))

    abs = __abs__

    def __pos__(self):
        return self

    def log(self, base=None):
        """The logarithm, natural or to the given base.

        EXAMPLES::

            sage: RIF(2, 3).log(), RIF(8).log(2), RIF(1/2, 2).log(1/2).endpoints(), RIF(-1, 1).log()
            (1.?, 3, (-1.00000000000001, 1.00000000000001), [.. NaN ..])

        The two logarithms are rounded outward, so an exact value at an end is inside::

            sage: 2 in RIF(1, 16/9).log(4/3), RIF(9).log(3)
            (True, 2.000000000000000?)
        """
        if self._hi < 0:
            raise NotImplementedError("the logarithm of a negative interval, an interval of complex numbers, is not available in sagebrush yet")
        r = self._by_ends("log") if base is None else self._log_base(self._F_(base))
        r._z = 0  # (an upper end 0 prints as -0, as in Sage)
        return r

    def _log_base(self, b):
        """The logarithm to the base in the interval b: the quotient of two logarithms, both rounded outward, as in Sage."""
        if type(b._lo) is float or type(b._hi) is float or b._lo <= 0:
            raise NotImplementedError("the logarithm to a base that isn't positive and finite is not available in sagebrush yet")
        if b._lo == b._hi and b._lo in (2, 10):
            return self._by_ends("log", int(b._lo))
        if b._lo <= 1 <= b._hi:
            raise ZeroDivisionError("a logarithm to base 1")
        x, y = self._by_ends("log"), b._by_ends("log")
        if x._lo != x._lo:
            return x
        q = [(u if v > 0 else -u) if type(u) is float else u / v for u in (x._lo, x._hi) for v in (y._lo, y._hi)]
        return self._F_._join(min(q), max(q))

    def log2(self):
        """The logarithm to base 2."""
        return self.log(2)

    def log10(self):
        """The logarithm to base 10."""
        return self.log(10)

    def cosh(self):
        """The hyperbolic cosine.

        EXAMPLES::

            sage: RIF(-1, 2).cosh().endpoints()
            (1.00000000000000, 3.76219569108364)
        """
        return abs(self)._by_ends("cosh")

    def arccos(self):
        """The inverse cosine."""
        return self._by_ends("arccos", flip=True)

    def _quarters(self):
        """The whole numbers k with self in [k*pi/2, (k + n)*pi/2], n least, as (k, n)."""
        ends = []
        for q in (self._lo, self._hi):
            if type(q) is float:
                # (an infinite end: more than a whole turn)
                return 0, 9
            W = 64 + 2 * max(q.numerator.bit_length(), self._F_._prec)
            ends.append(math.floor(2 * q / _F(_pi(W), 1 << W)))
        return ends[0], ends[1] - ends[0] + 1

    def sin(self):
        """The sine.

        EXAMPLES::

            sage: RIF(1, 2).sin().endpoints(), RIF(1/3).sin(), RIF(3, 9).sin().endpoints()
            ((0.841470984807896, 1.00000000000000), 0.3271946967961523?, (-1.00000000000000, 1.00000000000000))
        """
        return self._wave("sin", 1)

    def cos(self):
        """The cosine.

        EXAMPLES::

            sage: RIF(-1, 1).cos().endpoints(), RIF(1/3).cos()
            ((0.540302305868139, 1.00000000000000), 0.944956946314738?)
        """
        return self._wave("cos", 0)

    def _wave(self, name, top):
        """The sine or cosine, whose value at k*pi/2 is 1 for k = top modulo 4, and -1 for k = top + 2."""
        if self._lo != self._lo or self._hi != self._hi:
            return self._F_("NaN")
        k, n = self._quarters()
        within = [(j - top) % 4 for j in range(k + 1, k + min(n, 5))]
        if len(within) == 4:
            return self._F_(-1, 1)
        p = self._F_._prec
        v = [getattr(_end_in(RealField_(p, r), e), name)() for r in ("RNDD", "RNDU") for e in (self._lo, self._hi)]
        r = self._F_._join(-1 if 2 in within else min(v[:2]), 1 if 0 in within else max(v[2:]))
        if not r._hi:
            r._z |= self._z & 1
        return r

    def tan(self):
        """The tangent: every number if a pole is inside.

        EXAMPLES::

            sage: RIF(-1, 1).tan().endpoints(), RIF(1, 2).tan()
            ((-1.55740772465491, 1.55740772465491), [-infinity .. +infinity])
        """
        if self._lo != self._lo or self._hi != self._hi:
            return self._F_("NaN")
        k, n = self._quarters()
        if any(j % 2 for j in range(k + 1, k + min(n, 3))):
            return self._F_(-math.inf, math.inf)
        return self._by_ends("tan")

    def _exp_point(self, q, rnd):
        """e^q for an end q, rounded down (rnd 'RNDD') or up ('RNDU') to the
        field's precision, admitted first (exp's doctest)."""
        from _capacity import heap_figure
        from _memguard import memory_guard
        # A rational endpoint needs a numerator or denominator of about
        # |q|/log(2) bits, plus the field precision; the squarings hold
        # several such numbers at once: measured, about 2 bytes per unit of
        # |q| (202 MB at |q| = 10^8, 1212 MB at 6*10^8), so 3 are admitted.
        p = self._F_._prec
        need = 3 * math.ceil(abs(q)) + p
        limit = heap_figure() // 4
        if q < 0 and (need > limit or 14427 * math.ceil(-q) // 10000 + p > _EXACT_BITS):
            # (e^q has too many digits for the memory, or for an end of an interval at all:
            # it is between 0 and 2^q, or 2^(-2^16))
            return _F(0) if rnd == "RNDD" else _F(1, 2 ** min(int(-q), 2 ** 16))
        if need > limit:
            raise memory_guard("Enclosing an exponential", need, limit, "one interval computation")
        # (e^q rounded once, down for the lower end and up for the upper one, as
        # MPFI: a sum in interval arithmetic took 5 s at 8000 bits)
        R = RealField_(max(p, abs(q.numerator).bit_length()), rnd)
        return R(q).exp()._q()

    def str(self, style=None):
        """The interval as text: style 'question' (2.?) or 'brackets'
        ([lo .. hi]); None, the default, follows
        sage.rings.real_mpfi.printing_style, as Sage does. An explicit style
        is always honoured (the correctness review CORR-42D-1).

        EXAMPLES::

            sage: RIF(1/3).str(style='brackets')
            '[0.33333333333333331 .. 0.33333333333333338]'
            sage: import sage.rings.real_mpfi as M; M.printing_style = 'brackets'
            sage: RIF(1, 2).str(style='question'), RIF(1, 2).str()
            ('2.?', '[1.0000000000000000 .. 2.0000000000000000]')
            sage: M.printing_style = 'question'
        """
        if style is None:
            import sys
            m = sys.modules.get("sage.rings.real_mpfi")
            style = "brackets" if m is not None and m.__dict__.get("printing_style") == "brackets" else "question"
        if self._lo != self._lo or self._hi != self._hi:
            return "[.. NaN ..]"
        if style == "brackets" or type(self._lo) is float or type(self._hi) is float:
            D = 1 + int(math.ceil(self._F_._prec * _LOG10_2 - 1e-12))

            def end(q, rnd):
                # (a zero endpoint has D digits in all, as Sage prints it)
                if type(q) is float:
                    return "+infinity" if q > 0 else "-infinity"
                return ("-0." if (not self._z & 1 if rnd == "U" else self._z & 2) else "0.") + "0" * (D - 1) if q == 0 else _format(q, D, rnd=rnd)
            return "[%s .. %s]" % (end(self._lo, "D"), end(self._hi, "U"))
        from _sage_qqbar import _str_interval
        return _str_interval(self._lo, self._hi, self._F_._prec)

    def lower(self):
        """The lower endpoint (in a field rounding down).

        EXAMPLES::

            sage: RIF(1, 2).lower()
            1.00000000000000
        """
        return _end_in(RealField_(self._F_._prec, "RNDD"), "-0" if not self._lo and self._z & 2 else self._lo)

    def upper(self):
        """The upper endpoint (in a field rounding up).

        EXAMPLES::

            sage: RIF(1, 2).upper()
            2.00000000000000
        """
        hi = self._hi
        return _end_in(RealField_(self._F_._prec, "RNDU"), hi if hi or self._z & 1 else "-0")

    def endpoints(self):
        """(lower, upper).

        EXAMPLES::

            sage: RIF(1, 2).endpoints()
            (1.00000000000000, 2.00000000000000)
        """
        return self.lower(), self.upper()

    def center(self):
        """The midpoint.

        EXAMPLES::

            sage: RIF(1, 2).center()
            1.50000000000000
        """
        return RealField(self._F_._prec)((self._lo + self._hi) / 2)

    def _toward(self, rnd):
        """The interval as one number for a real field, as in Sage: its upper end for a field that rounds up, its lower
        end for one that rounds down, its number nearest 0 for one that rounds to 0, its end farthest from 0 (the upper
        one of two) for one that rounds away from 0, else its midpoint.  "-0" is a 0 with a minus sign.

        EXAMPLES::

            sage: [RealField(24, rnd=r)(RIF(1, 2)) for r in ('RNDN', 'RNDU', 'RNDD', 'RNDZ')], RealField(80)(RIF(2^-1100)) == 0
            ([1.50000, 2.00000, 1.00000, 1.00000], False)
            sage: A = RealField(24, rnd='RNDA'); A(RIF(-3, 2)), A(RIF(-2, 2)), RealField(24, rnd='RNDD')(RIF('[-0..1]'))
            (-3.00000, 2.00000, -0.000000)
        """
        lo, hi = self._lo, self._hi
        low, high = "-0" if not lo and self._z & 2 else lo, hi if hi or self._z & 1 else "-0"
        if rnd == "RNDZ":
            return lo if lo > 0 else hi if hi < 0 else _F(0) if lo <= 0 <= hi else lo
        if rnd == "RNDA":
            return low if abs(lo) > abs(hi) else high
        return high if rnd == "RNDU" else low if rnd == "RNDD" or low == high == "-0" else (lo + hi) / 2

    def _diameter(self, kind):
        """The diameter of this kind (a name in _sage_interval) in RealField(prec)."""
        import _sage_interval
        d = getattr(_sage_interval, kind)(*self._ends(), self._F_._prec)
        # (the ends' exponents are far inside the range of a real field, so its limits play no part)
        return _end_in(RealField(self._F_._prec), "-0" if d == "-0" else _end_value(d))

    def absolute_diameter(self):
        """hi - lo, rounded up.

        EXAMPLES::

            sage: RIF(1, 2).absolute_diameter(), RealIntervalField(2)(-1, 4).absolute_diameter(), RIF(1, oo).absolute_diameter()
            (1.00000000000000, 6.0, +infinity)
        """
        return self._diameter("absolute_diameter")

    def relative_diameter(self):
        """The absolute diameter divided by the center's absolute value, rounded up once: the smallest number of the
        real field that isn't below it.  Sage's is an upper bound too, but often some units in the last place larger.

        EXAMPLES::

            sage: RIF(1, 2).relative_diameter(), RIF(-1, 1).relative_diameter(), RIF(0).relative_diameter()
            (0.666666666666667, +infinity, NaN)
        """
        return self._diameter("relative_diameter")

    def diameter(self):
        """The absolute diameter if 0 is in the interval, else the relative one.

        EXAMPLES::

            sage: RIF(1, 2).diameter(), RIF(-1, 1).diameter(), RealIntervalField(2)(-1, 4).diameter()
            (0.666666666666667, 2.00000000000000, 6.0)
        """
        return self._diameter("diameter")

    def contains_zero(self):
        """Whether 0 is in the interval.

        EXAMPLES::

            sage: RIF(-1, 1).contains_zero(), RIF(1, 2).contains_zero()
            (True, False)
        """
        return self._lo <= 0 <= self._hi

    def __contains__(self, x):
        # (whether x lies in the interval; an algebraic real by its exact value:
        # see the class's examples for the known difference from Sage)
        if x is None:
            return False
        if not isinstance(x, (int, _F, float, RealNumberMP, RealIntervalElement)):
            # (anything else by its interval in this field: AA(1) in RIF(0, 2), pi in RIF(3, 4), (1, 2) in RIF(0, 2))
            y, s = x, getattr(x, "_s", None)
            try:
                x = self._F_(x)
            except (TypeError, ValueError):
                return False
            if s is not None and x._lo < x._hi:
                # (log(8)/log(2) is in RIF(3): its enclosure goes past an end that it is proved to equal)
                for q in {self._lo, self._hi}:
                    if type(q) is not float and x._lo <= q <= x._hi and bool(y == _sa().QQ(q)):
                        return True
        from _sage_interval import contains
        return contains(*self._ends(), x._ends() if isinstance(x, RealIntervalElement) else self._F_._of(x))

    def _o(self, o):
        if isinstance(o, RealIntervalElement):
            return o
        if _is_a(o, _NUMBER_FIELD):
            from _sage_nf_numeric import interval_place
            if not interval_place(o._K):
                raise TypeError("mixed interval arithmetic requires an embedding")
        elif type(o).__name__ in ("_RelativeElement", "_TowerElement"):
            raise TypeError("mixed interval arithmetic requires an embedding")
        if isinstance(o, (float, complex, str, bytes, tuple, list, RealNumberMP, _Element, ComplexNumberMP)) or type(o).__name__ == "ComplexDoubleElement":
            # (as in Sage: an interval encloses a number, and these are approximations or no numbers)
            raise TypeError("unsupported operand parent(s): '%s' and '%s'" % (self._F_, _parents.parent_of(o)))
        _without_variables(o)
        return self._F_(o)

    def __add__(self, o):
        if type(o).__name__ == "ndarray":
            return NotImplemented
        o = self._o(o)
        r = self._F_._mk(self._lo + o._lo, self._hi + o._hi)
        # (beside the point 0 the other one stays as it is, the signs of its zeros too; the first of two points 0)
        if o._lo == o._hi == 0:
            r._z = self._z
        elif self._lo == self._hi == 0:
            r._z = o._z
        return r

    def __radd__(self, o):
        # (sum() starts at the int 0, which changes nothing)
        return self if type(o) is int and not o else self._o(o) + self

    def __neg__(self):
        # (an upper end +0 becomes a lower end -0, a lower end -0 an upper end +0)
        return RealIntervalElement(self._F_, -self._hi, -self._lo, 2 * (self._z & 1) + (self._z >> 1))

    def __sub__(self, o):
        if type(o).__name__ == "ndarray":
            return NotImplemented
        return self + -self._o(o)

    def __rsub__(self, o):
        return self._o(o) - self

    def __mul__(self, o):
        if type(o).__name__ == "ndarray":
            return NotImplemented
        o = self._o(o)
        p = [self._lo * o._lo, self._lo * o._hi, self._hi * o._lo, self._hi * o._hi]
        r = self._F_._mk(min(p), max(p))
        for x in (self, o):
            if x._lo == x._hi == 0:
                r._z = x._z
                return r
        if not r._lo or not r._hi:
            # (an end 0 is the product of the two ends next to 0)
            minus = self._inner() != o._inner()
            r._z = 2 * minus if not r._lo else int(not minus)
        return r

    def __rmul__(self, o):
        return self._o(o) * self

    def __truediv__(self, o):
        if type(o).__name__ == "ndarray":
            return NotImplemented
        o = self._o(o)
        if o._lo <= 0 <= o._hi:
            raise ZeroDivisionError("interval contains 0")
        q = [self._lo / o._lo, self._lo / o._hi, self._hi / o._lo, self._hi / o._hi]
        return self._F_._mk(min(q), max(q))

    def __rtruediv__(self, o):
        return self._o(o) / self

    def __pow__(self, n):
        """x^n for an integer n: the tight interval of the endpoints' powers
        (an even power of an interval containing 0 starts at 0, as in Sage:
        RIF(-1, 1)^2 is [0, 1], not the product [-1, 1]), rounded outward
        once for n >= 0; a negative power is the reciprocal of that, rounded
        outward again, so it may be an ulp wider than tight (examples in the
        class's docstring)."""
        if type(n) is not int:
            if isinstance(n, (int, _F)) and n.denominator == 1:
                n = int(n)
            else:
                raise NotImplementedError("a power of an interval with a non-integer exponent is not available in sagebrush yet")
        if n == 0:
            return self._F_(1)
        if n < 0:
            return 1 / (self ** -n)
        self._finite()
        lo, hi = self._lo, self._hi
        # (the exact endpoint powers: refused beyond a million bits rather
        # than computed; the loop of products was unbounded in n)
        bits = max(abs(lo.numerator).bit_length() + lo.denominator.bit_length(),
                   abs(hi.numerator).bit_length() + hi.denominator.bit_length())
        if n * bits > 1 << 20:
            raise NotImplementedError("an interval power of more than 2^20 bits is not available in sagebrush yet")
        if n % 2:
            r = self._F_._mk(lo ** n, hi ** n)
            r._z = self._z
            return r
        if lo >= 0:
            return self._F_._mk(lo ** n, hi ** n)
        if hi <= 0:
            return self._F_._mk(hi ** n, lo ** n)
        return self._F_._mk(_F(0), max(-lo, hi) ** n)

    def sqrt(self):
        """The square root (of a nonnegative interval).

        EXAMPLES::

            sage: RIF(2).sqrt(), RIF(4).sqrt(), RIF(10^-50).sqrt()
            (1.414213562373095?, 2, 1.0000000000000000?e-25)
        """
        self._finite()
        if self._lo < 0:
            raise ValueError("%s is not a nonnegative interval: its square root is not real" % self)
        if not self._hi:
            return self  # (0, with the signs of its ends)
        p = self._F_._prec
        r = self._F_._mk(*(RealField_(p, rnd)(q).sqrt()._q() for q, rnd in ((self._lo, "RNDD"), (self._hi, "RNDU"))))
        if not self._lo:
            r._z = self._z & 2  # (a lower end -0 stays -0)
        return r

    def _common(self, o):
        """o as an interval to compare with by == and !=, or None if there is no field for both, as in Sage: floats,
        numbers of real and complex fields, strings, lists."""
        if isinstance(o, RealIntervalElement):
            return o
        if not (_parents.is_exact_number(o) or _is_algebraic(o) or type(o).__name__ == "NumberFieldElement"):
            return None
        try:
            return self._comparison_interval(o)
        except (TypeError, ValueError):
            return None

    def _comparison_interval(self, o):
        return self._o(o)

    def _compared(self, o):
        """(self == o, self != o); both are False for intervals that overlap and aren't the same point."""
        y = self._common(o)
        if y is None:
            return False, True
        from _sage_interval import differ, interval
        a, b = self._ends(), y._ends()
        if any(type(e) is float and e != e for e in (self._lo, self._hi, y._lo, y._hi)):
            return False, bool(self._hi < y._lo or y._hi < self._lo)
        p, q = self._F_._prec, y._F_._prec
        if p != q:
            a, b = interval(a, p=min(p, q)), interval(b, p=min(p, q))
        return self._lo == self._hi == y._lo == y._hi, differ(a, b)

    def __eq__(self, o):
        if type(o).__name__ == "Expression":
            from _sage_order import symbolic
            return symbolic(self, o, _parents._op.eq)
        if type(o).__name__ in ("ndarray", "Series"):
            return NotImplemented  # (the array answers for each of its values, a series by its constant term)
        if type(o).__name__ in ("Polynomial", "MPolynomial"):
            return NotImplemented  # (the polynomial compares)
        return self._compared(o)[0]

    def __ne__(self, o):
        """Whether the two have no number in common.  True for a float or a number of a real field: Sage has no
        field for it and an interval.

        EXAMPLES::

            sage: RIF(0, 2) != RIF(1, 3), RIF(0, 1) != RIF(2, 3), RIF(0, 2) != 1, RIF(1) != 1.0
            (False, True, False, True)
        """
        if type(o).__name__ == "Expression":
            from _sage_order import symbolic
            return symbolic(self, o, _parents._op.ne)
        if type(o).__name__ in ("ndarray", "Series"):
            return NotImplemented  # (the array answers for each of its values, a series by its constant term)
        if type(o).__name__ in ("Polynomial", "MPolynomial"):
            return NotImplemented  # (the polynomial compares)
        return self._compared(o)[1]

    def _beside(self, o):
        """o as an interval to order self with, or None (an array answers for each of its values)."""
        if type(o).__name__ in ("ndarray", "Polynomial", "AlgebraicNumber", "NumberFieldElement") or isinstance(o, (str, bytes)):
            return None
        try:
            return self._o(o)
        except (TypeError, ValueError):
            return None

    def __lt__(self, o):
        """Certainly less, for every pair of numbers of the two intervals, as Sage's; likewise <=, > and >=.

        EXAMPLES::

            sage: RIF(0, 1) < RIF(2, 3), RIF(0, 2) < RIF(1, 3), RIF(0, 1) <= 1, 2 > RIF(0, 1), RIF(1) >= 1
            (True, False, True, True, True)
        """
        if type(o).__name__ == "Expression":
            from _sage_order import symbolic
            return symbolic(self, o, _parents._op.lt)
        o = self._beside(o)
        return NotImplemented if o is None else self._hi < o._lo

    def __le__(self, o):
        if type(o).__name__ == "Expression":
            from _sage_order import symbolic
            return symbolic(self, o, _parents._op.le)
        o = self._beside(o)
        return NotImplemented if o is None else self._hi <= o._lo

    def __gt__(self, o):
        if type(o).__name__ == "Expression":
            from _sage_order import symbolic
            return symbolic(self, o, _parents._op.gt)
        o = self._beside(o)
        return NotImplemented if o is None else self._lo > o._hi

    def __ge__(self, o):
        if type(o).__name__ == "Expression":
            from _sage_order import symbolic
            return symbolic(self, o, _parents._op.ge)
        o = self._beside(o)
        return NotImplemented if o is None else self._lo >= o._hi

    def __bool__(self):
        """False for the point 0 only.

        EXAMPLES::

            sage: bool(RIF(0)), bool(RIF(-1, 1)), bool(RIF(1)), bool(RIF(float('nan')))
            (False, True, True, True)
        """
        from _sage_interval import truth
        return truth(self._ends())

    def __hash__(self):
        return hash((self._lo, self._hi))

    def __float__(self):
        return float((self._lo + self._hi) / 2)


# ------------------------------------------------------------------ checked functions
# RealNumberMP's functions, correctly rounded by a Ziv check.  Each method
# works at a fixed number of guard bits, which is not enough near the points
# where its formula cancels (tan and cot near multiples of pi/2, arcsin,
# arccos and arccosh near +-1, gamma near its poles), where it gave wrong digits: tan(RealField(100).pi()) was
# -1.6956855279e-31 for Sage's -1.6956855320e-31.  So each is evaluated, to
# nearest, at W and at 2W bits; the difference of the two values, and at least
# 4 units in the last place of W bits, is taken as the 2W value's error, and
# the value is accepted only when both ends of that interval round alike in
# the field's own mode (two directed roundings agreeing proved nothing next
# to a boundary: sec(2^-200) rounded up was 1).  Otherwise W doubles; past
# _ZIV_CHECK_TRIES doublings it is NotImplementedError, never a guess.  Values
# that lie next to a boundary by their nature are decided first, analytically
# (_ziv_edge): sec, csc and cot of tiny numbers, tanh of large ones.  The calls
# a checked function makes inside are not checked again (_ziv_depth).

_ZIV_CHECK_TRIES = 4
_ziv_depth = [0]


def _ziv_edge(name, x, raw):
    """name(x) when x is so small (or, for tanh, so large) that the value is a
    number of the field moved far below its last place, else None: sec x =
    1 + x^2/2, csc x = 1/x + x/6, cot x = 1/x - x/3, tanh x = +-(1 - 2 e^-2|x|);
    and gamma(n) = (n - 1)! at the integers n < 3000, exact; gamma of numbers
    below 2^-(p+40), the method's own analytic value (1/x - euler_gamma)."""
    R = x._R
    p, E = R._prec, x._mag()
    sgn = 1 if x._m > 0 else -1
    if name == "gamma":
        if E < -(p + 40):
            return raw(x)
        if x._m > 0 and 0 < E <= 40:
            q = x._q()
            # ((n - 1)! exactly when it has at most about 4p + 4096 bits: the
            # value is then a number of the field, or a midpoint, at the
            # largest precisions, gamma(3000) to 27330 bits)
            if q.denominator == 1 and int(q) * max(1, int(q).bit_length() - 1) <= 4 * p + 4096 + 3000 * 11:
                return R(math.factorial(int(q) - 1))
        return None
    if name == "sec" and E < -(p // 2) - 4:
        return _nudge(R, 1, 0, 1)
    if name in ("csc", "cot") and E < -(p + 8):
        d = sgn if name == "csc" else -sgn
        a = abs(x._m)
        if a & (a - 1) == 0:
            # (1/x a number of the field: moved by x/6 or -x/3)
            return _nudge(R, sgn, -(x._e + a.bit_length() - 1), d)
        # (1/x is not dyadic, so x^2 / 3 relative, below 2^-(2p+16), does not
        # cross a boundary of the field: 1/x correctly rounded)
        return R(_F(1) / x._q())
    if name == "tanh" and abs(x)._cmpq(_F(p + 8, 2)) > 0:
        # (e^-2|x| < 2^-(1.44 (p + 8)): 1 - tanh |x| is far below the last place)
        return _nudge(R, sgn, 0, -sgn)
    return None


def _ziv_rounds_alike(a, b, W, R):
    """Whether b, with the error |a - b| and at least 4 units of W bits, rounds
    alike at both ends in R (a and b finite, b nonzero)."""
    top = b._e + abs(b._m).bit_length()
    e = min(a._e, b._e, top - W) if a._m else min(b._e, top - W)
    am = (a._m << (a._e - e)) if a._m else 0
    bm = b._m << (b._e - e)
    err = max(abs(am - bm), 4 << (top - W - e))
    lo, hi = bm - err, bm + err
    if (lo > 0) != (hi > 0) or lo == 0 or hi == 0:
        return None
    rl, rh = _round_int(lo, e, R._prec, R._rnd), _round_int(hi, e, R._prec, R._rnd)
    return RealNumberMP(R, *rl) if rl == rh else None


def _ziv_checked(name):
    raw = getattr(RealNumberMP, name)

    def checked(self, *args, **kw):
        if args or kw or _ziv_depth[0] or self._special or not self._m:
            return raw(self, *args, **kw)
        v = _ziv_edge(name, self, raw) if name in ("sec", "csc", "cot", "tanh", "gamma") else None
        if v is None and (name in _ODD or name in _EVEN or name in _NEAR or name == "exp"):
            # (the method's own analytic value at tiny numbers: x or 1 moved far
            # below the last place, in the field's direction)
            v = self._small(name)
        if v is not None:
            return v
        R = self._R
        W = R._prec + 32
        _ziv_depth[0] += 1
        try:
            for _ in range(_ZIV_CHECK_TRIES):
                # (never 53 bits: RealField(53) is RR, a double)
                W = W + 1 if W == 53 else W
                a = raw(RealNumberMP(RealField_(W, "RNDN"), self._m, self._e))
                b = raw(RealNumberMP(RealField_(2 * W, "RNDN"), self._m, self._e))
                if (not (isinstance(a, RealNumberMP) and isinstance(b, RealNumberMP)) or a._special or b._special
                        or not b._m or not _EMIN + 4 * W < b._e + abs(b._m).bit_length() < _EMAX - 64):
                    # (a complex value, an infinity, NaN or 0, or a value at the ends
                    # of the exponent range, where the working fields overflow or
                    # underflow too: the function's own range and domain logic, in
                    # this field's rounding mode)
                    break
                v = _ziv_rounds_alike(a, b, W, R)
                if v is not None:
                    return v
                W *= 2
            else:
                raise NotImplementedError("%s(%s) correctly rounded to %d bits is not decided within %d bits in sagebrush yet"
                                          % (name, self, R._prec, W))
        finally:
            _ziv_depth[0] -= 1
        _ziv_depth[0] += 1
        try:
            return raw(self)
        finally:
            _ziv_depth[0] -= 1

    checked.__name__, checked.__doc__, checked.__wrapped__ = raw.__name__, raw.__doc__, raw
    return checked


for _name in ("exp", "sin", "cos", "tan", "cot", "sec", "csc", "arctan", "arcsin", "arccos", "sinh", "cosh",
              "tanh", "arcsinh", "arccosh", "arctanh", "gamma", "expm1", "log1p"):
    setattr(RealNumberMP, _name, _ziv_checked(_name))
for _name in ("arcsin", "arctan", "sinh", "tanh", "arcsinh", "arccosh", "arctanh", "exp2"):
    # (an increasing function of an interval)
    setattr(RealIntervalElement, _name, lambda self, _name=_name: self._by_ends(_name))
RealNumberMP.atan, RealNumberMP.asin, RealNumberMP.acos = RealNumberMP.arctan, RealNumberMP.arcsin, RealNumberMP.arccos
RealNumberMP.ln = RealNumberMP.log
