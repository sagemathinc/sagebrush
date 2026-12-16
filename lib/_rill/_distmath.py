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
_TOL = 1 << (_BITS - 96)
_CF_TERMS = 2048
_GAMMA_SERIES_TERMS = 65536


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
    """1/(1 + d1/(1 + d2/(1 + ...))), using modified Lentz iteration."""
    c, d, value = _ONE, 0, _ONE
    for v, w in terms:
        previous = value
        for coefficient in (v, w):
            c = (_ONE + _div(coefficient, c)) or 1
            d = _div(_ONE, (_ONE + _mul(coefficient, d)) or 1)
            product = _mul(c, d)
            if not product:
                raise NotSupported("a central t or F tail outside the accuracy of the continued fraction")
            value = _div(value, product)
        if abs(value - previous) <= _mul(abs(value), _TOL):
            return value
    raise NotSupported("a central t or F tail whose continued fraction did not converge")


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
