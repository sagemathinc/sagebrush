"""Extra-precision scalar kernels for the central t and F distributions.

The beta and gamma integrals use NIST DLMF 8.17.22, 8.7.1 and 8.9.2.
Log gamma uses DLMF 5.11.1.
Fixed-point integers keep the power factors and gamma ratios accurate even
when their component logs are large. Probabilities are kept in log form
until the final conversion, including below the range of binary64.
"""

import math

from .eval import NotSupported

_BITS = 128
_ONE = 1 << _BITS
_HALF = _ONE // 2
_LN2 = 693147180559945309417232121458176568075 * _ONE // 10**39
_LOG_SQRT_2PI = 918938533204672741780329736405617639861 * _ONE // 10**39
_LOG_SQRT_PI = _LOG_SQRT_2PI - _LN2 // 2
# Relative truncation error allowed in the continued fraction and the gamma series. The most
# demanding use is 1 - I for I next to 1: below the switch to the reflected integral, 1 - I is
# about a E_1(1) = 0.22 a > 2^-28 at the least (a = 2^-25, b large), so half a unit in the last
# place of a binary64 result is 2^-28 2^-54 = 2^-82 of I; 2^-96 is 2^-14 of that.
_TOL = 1 << (_BITS - 96)
# Pairs of coefficients. The slowest case is the switch x = a + 1 of the gamma fraction at the
# largest a, 2^23. There d_(2m+1) = -(1 - m/a), d_(2m+2) = m/a nearly, so with e = m/a the tails
# (see _unit_fraction) are t = sqrt(e), s = 1 + sqrt(e) to first order, and pair m reduces the
# error by (1-t)(s-1)/(ts) = 1 - 2 sqrt(e). The product is exp(-(4/3) m^(3/2) / sqrt(a)), which is
# 2^-96 at m = (49.9 sqrt(a))^(2/3) = 2750 (measured: 2791). At the switch of the beta fraction,
# u = a/(a+b), the same expansion gives 1 - (4-2u)/sqrt(1-u) sqrt(e) <= 1 - 4 sqrt(e): 1735 pairs
# (measured: 1692). Both decrease away from the switch.
_CF_TERMS = 4096
# The gamma series is used for x < a + 1, where term k is below prod_(j=2..k) (a+1)/(a+j), about
# exp(-k^2/(2a)): 2^-96 at k = sqrt(2 a 96 log 2) = 33400 for a = 2^23. The terms left out sum to
# at most (a+k)/(k-1) times the last one, so to 2^-88 of the total there, and to about 2^-96 for
# the small a that need it (see _TOL).
_GAMMA_SERIES_TERMS = 65536
# Fraction bits of the recurrence in _unit_fraction, and the largest value it returns.
_CF_BITS = 192
_CF_ONE = 1 << _CF_BITS
_CF_MAX = 1 << 23


def _mul(a, b):
    return (a * b) >> _BITS


def _div(a, b):
    return (a << _BITS) // b


def _from_float(x):
    n, d = x.as_integer_ratio()
    return _div(n, d)


def _log_ratio(n, d):
    """log(n/d) from the exact ratio, even when n/d would round to 0 or 1."""
    if n <= 0 or d <= 0:
        raise NotSupported("a central t or F result outside the accuracy of the numerical kernel")
    k = n.bit_length() - d.bit_length()
    if k > 0:
        d <<= k
    elif k < 0:
        n <<= -k
    if 2 * n * n < d * d:
        n <<= 1
        k -= 1
    elif n * n > 2 * d * d:
        d <<= 1
        k += 1
    # log(n/d) = 2 atanh((n-d)/(n+d)) with |(n-d)/(n+d)| < 0.172.
    z = _div(abs(n - d), n + d)
    z2 = _mul(z, z)
    term = total = z
    j = 3
    while term:
        term = _mul(term, z2)
        total += term // j
        j += 2
    return k * _LN2 + (2 * total if n >= d else -2 * total)


def _exp(log_value):
    """The fixed-point mantissa and binary exponent of exp(log_value)."""
    k, r = divmod(log_value, _LN2)
    term = total = _ONE
    j = 1
    while term:
        term = _mul(term, r) // j
        total += term
        j += 1
    return total, k


def _exp_float(log_value):
    if log_value < -1076 * _LN2:
        return 0.0
    if log_value >= 1024 * _LN2:
        return math.inf
    m, k = _exp(log_value)
    return _to_float(m << k) if k >= 0 else m / (1 << (_BITS - k))


def _to_float(value):
    try:
        return value / _ONE
    except OverflowError:
        return -math.inf if value < 0 else math.inf


def _log_complement(log_value):
    m, k = _exp(log_value)
    return _log_ratio(_ONE - (m >> -k), _ONE)


def _prob(log_value, invert, log_p):
    if not invert:
        return _to_float(log_value) if log_p else _exp_float(log_value)
    if not log_p:
        # Subtract before converting to binary64 when the subtraction can affect the answer.
        if log_value < -55 * _LN2:
            return 1.0
        m, k = _exp(log_value)
        return (_ONE - (m >> -k)) / _ONE
    if log_value < -32 * _LN2:
        return math.log1p(-_exp_float(log_value))
    return _to_float(_log_complement(log_value))


# B_(2k)/(2k(2k-1)), k = 1..12, for the log gamma expansion at x >= 32.
_STIRLING = ((1, 12), (-1, 360), (1, 1260), (-1, 1680), (1, 1188), (-691, 360360),
             (1, 156), (-3617, 122400), (43867, 244188), (-174611, 125400),
             (77683, 5796), (-236364091, 1506960))


def _lgamma(x):
    # Shift to the expansion's range using Gamma(x+1) = x Gamma(x).
    product = _ONE
    while x < 32 * _ONE:
        product = _mul(product, x)
        x += _ONE
    inv = _div(_ONE, x)
    inv2 = _mul(inv, inv)
    correction = 0
    for n, d in reversed(_STIRLING):
        correction = n * _ONE // d + _mul(inv2, correction)
    return (_mul(x - _HALF, _log_ratio(x, _ONE)) - x + _LOG_SQRT_2PI
            + _mul(inv, correction) - _log_ratio(product, _ONE))


def shape(df):
    # Keep errors from fixed-point rounding and cancellation below binary64 precision.
    if not 2.0**-24 <= df <= 2.0**24:
        raise NotSupported("central t or F at finite degrees of freedom outside [2^-24, 2^24]")
    return _from_float(df) // 2


def _unit_fraction(terms):
    """1/(1 + d1/(1 + d2/(1 + ...))) for the pairs of _beta_terms or _gamma_terms.

    Method: the recurrence of numerators and denominators, DLMF 1.12.5-1.12.6, in integers with
    rescaling. The rescaling is that of DLMF 3.10(iii), "Forward Recurrence Algorithm": overflow and
    underflow may occur when evaluating A_n and B_n, "making it necessary to re-scale from time to
    time"; a common factor of A_n and B_n cancels in C_n = A_n/B_n (1.12.4). Read for the method:
    DLMF 1.12, 3.10, 8.9, 8.17(v). The bounds below are derived here; the paper of Thompson and
    Barnett (1986) was not read or used.

    Tails. Let t_m = 1 + d_(2m+1)/s_m and s_m = 1 + d_(2m+2)/t_(m+1), so the result is 1/t_0.
    - Beta (8.17.22): with A = a+b+m, B = m, C = a+2m and F = 2F1(.;x), Gauss's continued
      fraction (DLMF 15.7.1) gives t_m = F(A,B;C)/F(A,B+1;C+1) and s_m = F(A,B+1;C+1)/F(A+1,B+1;C+2).
    - Gamma (8.9.2): with p(u,v) = int_0^oo e^-y y^(u-1) (1+y/x)^-v dy / Gamma(u), which is
      symmetric in u and v, t_m = p(m,m+1-a)/p(m+1,m+1-a), s_m = p(m+1,m+1-a)/p(m+1,m+2-a).
    So every tail is positive, and s_m >= 1 exactly when d_(2m+2) >= 0.

    Remainder. By 1.12.20-1.12.21 the result is (a + w a')/(b + w b'), with a/b the convergent
    after 2m coefficients, a'/b' the one before it, and w = d_(2m+1)/s_m. By 1.12.7 its distance
    from a/b is |w| det / (b (b + w b')), det = |d_1 ... d_2m|. It remains to bound |w|:
    - d_(2m+2) >= 0: |w| <= |d_(2m+1)|.
    - d_(2m+2) < 0 happens only in the beta fraction, for b < m+1. In Euler's integral (DLMF
      15.6.1) for the two functions in s_m the integrands differ by a factor u <= 1, or 1-u over
      1-xu, so s_m >= (a+b+m)/(a+2m+1) and s_m >= (a+m)/(a+2m+1). For m >= 1 the first gives
      |w| <= 3 |d_(2m+1)|; the product of both, with 8.17.23 and x <= (a+1)/(a+b+2), gives
      s_m^2 >= |d_(2m+1)|, so |w| <= sqrt(|d_(2m+1)|). For m = 0 the test is skipped.
    b and b' are positive: |d_(2m+1)| < 1 while d_(2m+2) >= 0, and afterwards b + w b' > 0 > w.

    Rounding. The recurrence itself has 64 guard bits, so the error is that of the coefficients:
    their own rounding, 2^-_BITS each, and in the beta fraction that of x, 2^-_BITS too, which d_n
    carries times |d_n / x|, up to about (a+b)/(a+1). The g_n below are small where that is large: with
    x's rounding counted the first-order error was at most 2^-101 (measured for five pairs a, b from
    2^-25 to 2^23, the worst a = b = 2^23). A change of d_n changes the result, relatively, by g_n times as much, with
    g_n = prod_(j<=n-2) |1-T_j| / prod_(j<=n) T_j over the tails T = t_0, s_0, t_1, ... Each pair
    multiplies g by |1-t||1-s|/(ts), which is below 1: for s >= 1 because s^2 - 2|d|s + |d| > 0
    when |d| < 1, for s < 1 because s^2 > |d| (d = d_(2m+1)). Hence the first terms dominate, and
    sum g_n is of the order of the square of the result: at most 3.4 times it when measured over
    the whole range of a, b and x. Up to _CF_MAX the error is thus below 4 2^46 2^-128 = 2^-80;
    the largest result in range is 5.0e6 (a = 2^23, b = 2^-25). Results that large belong to
    tails that are not close to 1, for which 2^-80 is ample.
    """
    a0, b0, a, b, det = 0, _CF_ONE, _CF_ONE, _CF_ONE, _CF_ONE
    first = True
    for d1, d2 in terms:
        w = abs(d1)
        if (d2 >= 0 or not first) and w * det <= _TOL * (a * b >> _CF_BITS):
            if d2 < 0:
                w = min(3 * w, math.isqrt(w << _BITS) + 1)
            low = b - (w * b0 >> _BITS) if d1 < 0 else b
            if low > 0 and w * det <= _TOL * (a * low >> _CF_BITS):
                if a > _CF_MAX * b:
                    break
                return (a << _BITS) // b
        first = False
        a1 = a + (d1 * a0 >> _BITS)
        b1 = b + (d1 * b0 >> _BITS)
        a0, a = a1, a1 + (d2 * a >> _BITS)
        b0, b = b1, b1 + (d2 * b >> _BITS)
        if b0 <= 0 or b <= 0:
            break
        det = (abs(d1 * d2) * det >> 2 * _BITS) + 1
        # Keep b within 2^32 of 1; det is relative to b^2.
        k = b.bit_length() - _CF_BITS
        if k > 32:
            a0 >>= k
            b0 >>= k
            a >>= k
            b >>= k
            det = (det >> 2 * k) + 1
        elif k < -32:
            a0 <<= -k
            b0 <<= -k
            a <<= -k
            b <<= -k
            det <<= -2 * k
    else:
        raise NotSupported("a central t or F tail whose continued fraction did not converge")
    raise NotSupported("a central t or F tail outside the accuracy of the continued fraction")


def _beta_terms(a, b, x):
    for j in range(_CF_TERMS):
        m = j * _ONE
        am = a + 2 * m
        yield (-(a + m) * (a + b + m) * x // (am * (am + _ONE)),
               (m + _ONE) * (b - m - _ONE) * x // ((am + _ONE) * (am + 2 * _ONE)))


def _beta_log(a, b):
    return _lgamma(a) + _lgamma(b) - _lgamma(a + b)


def _beta_tail(a, b, n, m, log_beta):
    """I_x(a,b), x = n/(n+m), as a log and a flag for the reflected integral."""
    reflect = n * (b + _ONE) > m * (a + _ONE)
    if reflect:
        a, b, n, m = b, a, m, n
    s = n + m
    cf = _unit_fraction(_beta_terms(a, b, _div(n, s)))
    return (_mul(a, _log_ratio(n, s)) + _mul(b, _log_ratio(m, s))
            - log_beta + _log_ratio(cf, a)), reflect


def _gamma_terms(a, n, d):
    for k in range(1, _CF_TERMS + 1):
        yield ((k * _ONE - a) * d // n, k * _ONE * d // n)


def _gamma_tail(a, n, d, log_gamma):
    """P(a,x), x = n/d, as a log and a flag for the upper integral Q."""
    x = _div(n, d)
    log_x = _log_ratio(n, d)
    common = _mul(a, log_x) - x - log_gamma
    if x >= a + _ONE:
        cf = _unit_fraction(_gamma_terms(a, n, d))
        return common - log_x + _log_ratio(cf, _ONE), True
    term = total = _ONE
    for k in range(1, _GAMMA_SERIES_TERMS + 1):
        term = term * x // (a + k * _ONE)
        total += term
        if term <= _mul(total, _TOL):
            return common + _log_ratio(total, a), False
    raise NotSupported("a central t or F tail whose gamma series did not converge")


def _t_tail(a, x, log_beta):
    """Log of the tail on the positive side of the symmetric t distribution."""
    n, d = x.as_integer_ratio()
    if not n:
        return -_LN2
    if a is None:
        v, upper = _gamma_tail(_HALF, n * n, 2 * d * d, _LOG_SQRT_PI)
        return (v if upper else _log_complement(v)) - _LN2
    v, reflect = _beta_tail(a, _HALF, 2 * a * d * d, _ONE * n * n, log_beta)
    return (v if not reflect else _log_complement(v)) - _LN2


def t_probability(df, x, small, log_p):
    a = None if math.isinf(df) else shape(df)
    log_beta = None if a is None else _beta_log(a, _HALF)
    return _prob(_t_tail(a, x, log_beta), not small, log_p)


def t_density(df, x, log_p):
    n, d = x.as_integer_ratio()
    if math.isinf(df):
        value = -_LOG_SQRT_2PI - _div(n * n, 2 * d * d)
    else:
        a = shape(df)
        k = 2 * a * d * d
        value = (-_beta_log(a, _HALF) - _log_ratio(2 * a, _ONE) // 2
                 + _mul(a + _HALF, _log_ratio(k, k + _ONE * n * n)))
    return _to_float(value) if log_p else _exp_float(value)


def _f_tail(a, b, x, norm):
    n, d = x.as_integer_ratio()
    if a is None:
        value, upper = _gamma_tail(b, b * d, _ONE * n, norm)
        return value, not upper
    if b is None:
        return _gamma_tail(a, a * n, _ONE * d, norm)
    return _beta_tail(a, b, a * n, b * d, norm)


def _f_norm(a, b):
    return _lgamma(b if a is None else a) if None in (a, b) else _beta_log(a, b)


def f_probability(a, b, x, lower, log_p):
    value, upper = _f_tail(a, b, x, _f_norm(a, b))
    return _prob(value, upper == lower, log_p)


def f_density(a, b, x, log_p):
    n, d = x.as_integer_ratio()
    log_x = _log_ratio(n, d)
    norm = _f_norm(a, b)
    if a is None:
        value = _mul(b, _log_ratio(b * d, _ONE * n)) - _div(b * d, _ONE * n)
    elif b is None:
        value = _mul(a, _log_ratio(a * n, _ONE * d)) - _div(a * n, _ONE * d)
    else:
        u, v = a * n, b * d
        value = _mul(a, _log_ratio(u, u + v)) + _mul(b, _log_ratio(v, u + v))
    value -= norm + log_x
    return _to_float(value) if log_p else _exp_float(value)


def _quantile_target(p, lower, log_p):
    """Return the log of the smaller target probability and its direction."""
    if not log_p:
        n, d = p.as_integer_ratio()
        return _log_ratio(min(n, d - n), d), lower == (n <= d - n)
    lp = _from_float(p)
    if lp < -_LN2:
        return lp, lower
    if p > -2.0**-60:
        # log(-expm1(p)) = log(-p) + p/2 + O(p^2).
        n, d = (-p).as_integer_ratio()
        return _log_ratio(n, d) + lp // 2, not lower
    return _log_complement(lp), not lower


def _invert(passed):
    """Locate a positive quantile by exponent, then bisect adjacent doubles."""
    lo, hi = -1075, 1024
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if passed(math.ldexp(1.0, mid)):
            hi = mid
        else:
            lo = mid
    x = math.ldexp(1.0, lo) if lo > -1075 else 0.0
    y = math.ldexp(1.0, hi) if hi < 1024 else 1.7976931348623157e308
    if hi == 1024 and not passed(y):
        return math.inf
    while True:
        mid = x + (y - x) * 0.5
        if mid == x or mid == y:
            return mid
        if passed(mid):
            y = mid
        else:
            x = mid


def t_quantile(df, p, lower, log_p):
    target, small_lower = _quantile_target(p, lower, log_p)
    a = None if math.isinf(df) else shape(df)
    log_beta = None if a is None else _beta_log(a, _HALF)
    x = _invert(lambda x: _t_tail(a, x, log_beta) <= target)
    return -x if small_lower else x


def f_quantile(a, b, p, lower, log_p):
    target, small_lower = _quantile_target(p, lower, log_p)
    norm = _f_norm(a, b)

    def passed(x):
        value, upper = _f_tail(a, b, x, norm)
        if upper == small_lower:
            # The complementary probability already exceeds 1/2 in this branch.
            if value <= -_LN2:
                return small_lower
            value = _log_complement(value)
        return (value >= target) if small_lower else (value <= target)

    return _invert(passed)
