"""Extra-precision scalar functions for the central t and F distributions, in fixed-point integers.

The beta integral uses NIST DLMF 8.17.22. Probabilities are kept as logs until the final conversion, including below the
range of binary64. The incomplete gamma functions use 8.7.1 and 8.9.2, log Gamma 5.5.1 and 5.11.1.
"""

import fractions
import functools
import math

from .eval import NotSupported

# Fraction bits of the fixed point: every value below with "log" or "fixed point" in its description is an integer that stands
# for value / 2^_BITS. A probability may be off by 0.01 ulp, 2^-59.6 relatively. What asks for the most, in units of 2^-_BITS:
# - log(1 - t) for t down to 2^-60 (_prob) has an error of 4 units: 122 bits;
# - 1 - I_x(a, b) for a = 2^-25, b = 2^23 can be 2^-27, and the logs behind I_x are then off by up to 2^33 units: 120 bits;
# - a value of the continued fraction itself is off by up to 2^48 units: 108 bits.
# The other 38 bits spare most log densities near 0 a second computation (f_density). At 160 bits the longest fraction takes 1.11 times as long as at 128,
# and 0.69 times as long as at 256.
_BITS = 160
# The bits of that second computation. The constants below are good to 398.
_FINE = 320
_ONE = 1 << _BITS
_HALF = _ONE // 2
# log(2) and log(sqrt(2 pi)) to 120 decimals (compared with mpmath's values to 150 digits)
_LN2_DIGITS = 693147180559945309417232121458176568075500134360255254120680009493393621969694715605863326996418687542001481020570685734
_LOG_SQRT_2PI_DIGITS = 918938533204672741780329736405617639861397473637783412817151540482765695927260397694743298635954197622005646624634337446
_LN2 = _LN2_DIGITS * _ONE // 10**120
_LOG_SQRT_2PI = _LOG_SQRT_2PI_DIGITS * _ONE // 10**120
# Relative truncation error allowed in the continued fraction.
_TOL = 1 << (_BITS - 96)
# Pairs of coefficients: the beta fraction needs at most 1692 for the shapes that shape() admits, the gamma fraction 2792
# (measured at a = x = 2^23).
_CF_TERMS = 4096
# Fraction bits of the recurrence in _unit_fraction, and the largest value it returns.
_CF_BITS = _BITS + 64
_CF_ONE = 1 << _CF_BITS
_CF_MAX = 1 << 23


def _mul(a, b):
    return (a * b) >> _BITS


def _div(a, b):
    return (a << _BITS) // b


def _from_float(x):
    n, d = x.as_integer_ratio()
    return _div(n, d)


def _log_ratio(n, d, bits=_BITS):
    """log(n/d) from the exact ratio, even when n/d would round to 0 or 1, with that many fraction bits."""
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
    z = (abs(n - d) << bits) // (n + d)
    z2 = z * z >> bits
    term = total = z
    j = 3
    while term:
        term = term * z2 >> bits
        total += term // j
        j += 2
    ln2 = _LN2 if bits == _BITS else (_LN2_DIGITS << bits) // 10**120
    return k * ln2 + (2 * total if n >= d else -2 * total)


def _exp(log_value):
    """The fixed-point mantissa and binary exponent of exp(log_value).

    exp(k log(2) + r) = 2^k exp(r), and exp(r) by its power series (DLMF 4.2.19). With 0 <= r < log(2) each term is less
    than 0.7 of the one before it, so once a term is 0 in fixed point the rest is below 3 units of 2^-_BITS."""
    k, r = divmod(log_value, _LN2)
    term = total = _ONE
    j = 1
    while term:
        term = _mul(term, r) // j
        total += term
        j += 1
    return total, k


def _exp_float(log_value):
    # Up to 2^-1075, half the smallest double, a value rounds to 0; the last factor of 2 is left to the rounding below. From
    # 2^1024 on it is Inf, and just below that the conversion overflows to it. Both limits also bound the shift.
    if log_value < -1076 * _LN2:
        return 0.0
    if log_value >= 1024 * _LN2:
        return math.inf
    m, k = _exp(log_value)
    return _to_float(m << k) if k >= 0 else m / (1 << (_BITS - k))


def _to_float(value, bits=_BITS):
    try:
        return value / (1 << bits)
    except OverflowError:
        return -math.inf if value < 0 else math.inf


def _log_complement(log_value):
    m, k = _exp(log_value)
    return _log_ratio(_ONE - (m >> -k), _ONE)


def _prob(log_value, invert, log_p):
    if not invert:
        return _to_float(log_value) if log_p else _exp_float(log_value)
    if not log_p:
        # The subtraction is exact in fixed point, and the division of integers rounds once.
        m, k = _exp(log_value)
        return (_ONE - (m >> -k)) / _ONE
    # log(1 - t) = -t - t^2/2 - ... (DLMF 4.6.1): below t = 2^-60 the first term is all of it, to a relative 2^-61.
    if log_value < -60 * _LN2:
        return -_exp_float(log_value)
    return _to_float(_log_complement(log_value))


# _lgamma moves its argument up to at least _STIRLING_MIN (the fastest of 20 to 96 for small x; at 16 the series
# can't reach 2^-_BITS), and with _FINE bits up to twice that.
_STIRLING_MIN = 32


@functools.lru_cache(maxsize=2)
def _stirling(bits):
    """The least argument z0 and the coefficients B_2k / (2k (2k-1)) of DLMF 5.11.1, in fixed point.

    For real z > 0 the remainder is smaller than the first term left out (5.11(ii)), and that falls with z: the list ends before
    the first term below 2^-bits at z = z0. The Bernoulli numbers come from t = (e^t - 1) sum B_n t^n / n!, whose
    coefficient of t^(n+1) is sum_(j<=n) C(n+1, j) B_j = 0."""
    z0 = _STIRLING_MIN if bits <= _BITS else 2 * _STIRLING_MIN
    bernoulli = [fractions.Fraction(1), fractions.Fraction(-1, 2)]
    out = []
    # (the terms fall until 2k is near 2 pi z)
    for n in range(2, 6 * z0, 2):
        b = -sum(math.comb(n + 1, j) * bernoulli[j] for j in range(n) if bernoulli[j]) / (n + 1)
        bernoulli += [b, fractions.Fraction(0)]
        c = b / (n * (n - 1))
        if abs(c) * (1 << bits) < z0 ** (n - 1):
            return z0, out[::-1]
        out.append((c.numerator << bits) // c.denominator)
    raise NotSupported("log(Gamma(x)) at this precision")


# (a density or a probability needs three values, and a quantile asks for the same ones at every step)
@functools.lru_cache(maxsize=16)
def _lgamma(x, bits=_BITS):
    """log(Gamma(x)) for x > 0, both in fixed point with that many bits.

    Gamma(z) = x (x+1) ... (x+n-1) Gamma(x) for z = x + n (DLMF 5.5.1), and log(Gamma(z)) by 5.11.1. The error is that of
    log(z), below 2^7.4 units at _BITS, times z: 2^31.4 units of 2^-_BITS at x = 2^24, 2^13 for x < _STIRLING_MIN."""
    z0, series = _stirling(bits)
    one = 1 << bits
    n = max(0, z0 - (x >> bits))
    z = x + n * one
    y = one * one // (z * z >> bits)
    total = 0
    for c in series:
        total = c + (total * y >> bits)
    total = (total << bits) // z + ((z - one // 2) * _log_ratio(z, one, bits) >> bits) - z
    total += _LOG_SQRT_2PI if bits == _BITS else (_LOG_SQRT_2PI_DIGITS << bits) // 10**120
    if n:
        # Factors above 1 are rounded, each by a unit at most; x can be 2^-25 and stays exact.
        p = one
        for j in range(1, n):
            p = p * (x + j * one) >> bits
        total -= _log_ratio(x * p, one * one, bits)
    return total


def shape(df):
    # The range that is promised; outside it a call is refused.
    if not 2.0**-24 <= df <= 2.0**24:
        raise NotSupported("central t or F at finite degrees of freedom outside [2^-24, 2^24]")
    return _from_float(df) // 2


def _unit_fraction(terms):
    """1/(1 + d1/(1 + d2/(1 + ...))) for the pairs of coefficients that terms gives.

    Method: the recurrence of numerators and denominators, DLMF 1.12.5-1.12.6, in integers with
    rescaling. The rescaling is that of DLMF 3.10(iii), "Forward Recurrence Algorithm": overflow and
    underflow may occur when evaluating A_n and B_n, "making it necessary to re-scale from time to
    time"; a common factor of A_n and B_n cancels in C_n = A_n/B_n (1.12.4). Read for the method:
    DLMF 1.12, 3.10, 8.17(v). The bounds below are derived here; the paper of Thompson and
    Barnett (1986) was not read or used.

    Tails. Let t_m = 1 + d_(2m+1)/s_m and s_m = 1 + d_(2m+2)/t_(m+1), so the result is 1/t_0.
    - Beta (8.17.22): with A = a+b+m, B = m, C = a+2m and F = 2F1(.;x), Gauss's continued
      fraction (DLMF 15.7.1) gives t_m = F(A,B;C)/F(A,B+1;C+1) and s_m = F(A,B+1;C+1)/F(A+1,B+1;C+2).
    - Gamma (8.9.2, x >= a): let I(p,q) be the integral of e^(-xt) t^p (1+t)^-q / p! over t > 0. Then
      I(p,q-1) = I(p,q) + (p+1) I(p+1,q), and by parts I(p,q) = x I(p+1,q) + q I(p+1,q+1) and 1 = x I(0,q) + q I(0,q+1).
      With q = 1-a the result is x I(0,q), t_m = I(m-1,q+m)/(x I(m,q+m)) and s_m = I(m,q+m)/I(m,q+m+1). Here
      d_(2m+2) > 0, and d_(2m+1) > -1.
    So every tail is positive, and s_m >= 1 exactly when d_(2m+2) >= 0.

    Remainder. By 1.12.20-1.12.21 the result is (a + w a')/(b + w b'), with a/b the convergent
    after 2m coefficients, a'/b' the one before it, and w = d_(2m+1)/s_m. By 1.12.7 its distance
    from a/b is |w| det / (b (b + w b')), det = |d_1 ... d_2m|. It remains to bound |w|:
    - d_(2m+2) >= 0: |w| <= |d_(2m+1)|.
    - d_(2m+2) < 0 happens only for b < m+1. In Euler's integral (DLMF
      15.6.1) for the two functions in s_m the integrands differ by a factor u <= 1, or 1-u over
      1-xu, so s_m >= (a+b+m)/(a+2m+1) and s_m >= (a+m)/(a+2m+1). For m >= 1 the first gives
      |w| <= 3 |d_(2m+1)|; the product of both, with 8.17.23 and x <= (a+1)/(a+b+2), gives
      s_m^2 >= |d_(2m+1)|, so |w| <= sqrt(|d_(2m+1)|). For m = 0 the test is skipped.
    b and b' are positive: |d_(2m+1)| < 1 while d_(2m+2) >= 0, and afterwards b + w b' > 0 > w.

    Rounding. The recurrence itself has 64 guard bits, so the error is that of the coefficients:
    their own rounding, 2^-_BITS each, and that of x, 2^-_BITS too, which d_n carries times |d_n / x|, up to about
    (a+b)/(a+1). A change of d_n changes the result, relatively, by g_n times as much, with
    g_n = prod_(j<=n-2) |1-T_j| / prod_(j<=n) T_j over the tails T = t_0, s_0, t_1, ... Each pair
    multiplies g by |1-t||1-s|/(ts), which is below 1: for s >= 1 because s^2 - 2|d|s + |d| > 0
    when |d| < 1, for s < 1 because s^2 > |d| (d = d_(2m+1)). Hence the first terms dominate, and
    sum g_n is of the order of the square of the result: at most 3.4 times it when measured over
    the whole range of a, b and x. Up to _CF_MAX the error is thus below 4 2^46 2^-_BITS;
    the largest result in range is 5.0e6 (a = 2^23, b = 2^-25). For gamma no g_n is above the square of the largest result,
    3630 at a = x = 2^23, so all 5600 coefficients together give less than 2^37 units.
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
    # DLMF 8.17(v): the fraction 8.17.22 "converges rapidly for x < (a+1)/(a+b+2)", and above that I_(1-x)(b,a) with
    # 8.17.4 does. Here x = n/(n+m), and the test is x (b+1) > (1-x) (a+1).
    reflect = n * (b + _ONE) > m * (a + _ONE)
    if reflect:
        a, b, n, m = b, a, m, n
    s = n + m
    cf = _unit_fraction(_beta_terms(a, b, _div(n, s)))
    return (_mul(a, _log_ratio(n, s)) + _mul(b, _log_ratio(m, s))
            - log_beta + _log_ratio(cf, a)), reflect


# Below x = _GAMMA_SERIES the series of P is taken even for x > a. The fraction of Q needs about 1/x pairs there, the series a
# fixed number of terms. The price is Q = 1 - P: at a = 2^-25, x = 4 it is 2^-33, and the 2^-96 that _TOL leaves in P becomes
# 2^-63 in Q. At x = 8 it would be 2^-56, more than 0.01 ulp.
_GAMMA_SERIES = 4 * _ONE
# Terms of the series: 34786 at a = x = 2^23, where they fall most slowly, like exp(-k^2/(2a)).
_SERIES_TERMS = 1 << 16


def _gamma_tail(a, n, d):
    """The regularized incomplete gamma functions of a (fixed point) at x = n/d (integers), DLMF 8.2.4: the log of P(a,x) or of
    Q(a,x), in fixed point, and True when it is Q's.

    P(a,x) = x^a e^-x / Gamma(a+1) (1 + x/(a+1) + x^2/((a+1)(a+2)) + ...) (8.7.1), all terms positive;
    Q(a,x) = x^(a-1) e^-x / Gamma(a) times the fraction 8.9.2. The terms of P fall for x < a+1 and the fraction converges for
    every x > 0. Near x = a either takes a multiple of sqrt(a) steps, more the further x lies on the wrong side; so the switch is
    at x = a, or at _GAMMA_SERIES if that is larger."""
    x = _div(n, d)
    log_x = _log_ratio(n, d)
    if x >= max(a, _GAMMA_SERIES):
        cf = _unit_fraction((((m * _ONE - a) << _BITS) // x, (m << 2 * _BITS) // x) for m in range(1, _CF_TERMS + 1))
        return _mul(a - _ONE, log_x) - x - _lgamma(a) + _log_ratio(cf, _ONE), True
    term = total = _ONE
    c = a
    for _ in range(_SERIES_TERMS):
        c += _ONE
        term = term * x // c
        total += term
        # The ratio of two terms, r = x/c, falls from term to term, so the rest is at most term r/(1-r).
        if x < c and term * x <= _TOL * (c - x):
            return _mul(a, log_x) - x - _lgamma(a) + _log_ratio(total, a), False
    raise NotSupported("an incomplete gamma function whose series did not converge")


def _t_tail(a, x, log_beta):
    """Log of the tail on the positive side of the symmetric t distribution.

    T^2 = Z^2/(V/v), with Z normal and V chi-squared with v = 2a degrees of freedom, has the F distribution of 1 and v
    degrees, so P(T > t) = P(T^2 > t^2)/2, which by _f_tail's formula is I_x(a, 1/2)/2 at x = v/(v + t^2). For v = Inf, V/v
    is 1 and P(Z^2 > t^2) = Q(1/2, t^2/2). At t = 0 it is 1/2."""
    n, d = x.as_integer_ratio()
    if not n:
        return -_LN2
    if a is None:
        v, upper = _gamma_tail(_HALF, n * n, 2 * d * d)
        return (v if upper else _log_complement(v)) - _LN2
    v, reflect = _beta_tail(a, _HALF, 2 * a * d * d, _ONE * n * n, log_beta)
    return (v if not reflect else _log_complement(v)) - _LN2


def t_probability(df, x, small, log_p):
    a = None if math.isinf(df) else shape(df)
    log_beta = None if a is None else _beta_log(a, _HALF)
    return _prob(_t_tail(a, x, log_beta), not small, log_p)


def t_density(df, x, log_p):
    # The derivative of _t_tail's I_y(a, 1/2)/2, y = v/(v + x^2), v = 2a: by DLMF 8.17.1 it is
    # y^(a-1) (1-y)^(-1/2) |dy/dx| / (2 B(a, 1/2)) = y^(a+1/2) / (sqrt(v) B(a, 1/2)). For v = Inf, exp(-x^2/2)/sqrt(2 pi).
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
    # F = (U/df1)/(V/df2) with U, V independent chi-squared, that is twice gamma variables of shapes a = df1/2, b = df2/2. So
    # U/(U + V) has the beta distribution of a and b, and F <= x when U/(U + V) <= df1 x/(df1 x + df2) = a x/(a x + b):
    # P(F <= x) = I_y(a, b) there. As df2 -> Inf, V/df2 -> 1: P(U/2 <= a x) = P(a, a x). As df1 -> Inf, U/df1 -> 1:
    # P(V/2 >= b/x) = Q(b, b/x).
    n, d = x.as_integer_ratio()
    if a is None:
        value, upper = _gamma_tail(b, b * d, _ONE * n)
        return value, not upper
    if b is None:
        return _gamma_tail(a, a * n, _ONE * d)
    return _beta_tail(a, b, a * n, b * d, norm)


def _f_norm(a, b):
    return None if None in (a, b) else _beta_log(a, b)


def f_probability(a, b, x, lower, log_p):
    value, upper = _f_tail(a, b, x, _f_norm(a, b))
    return _prob(value, upper == lower, log_p)


def _f_log_density(a, b, n, d, bits):
    # The derivatives of _f_tail's three formulas: with y = a x/(a x + b), dy/dx = y (1-y)/x, so y^a (1-y)^b / (x B(a, b));
    # (a x)^a exp(-a x) / (x Gamma(a)) for df2 = Inf; (b/x)^b exp(-b/x) / (x Gamma(b)) for df1 = Inf.
    # (a, b and the result have that many fraction bits)
    one = 1 << bits
    if a is None:
        value = b * _log_ratio(b * d, one * n, bits) - (b * d << bits) // n - (_lgamma(b, bits) << bits)
    elif b is None:
        value = a * _log_ratio(a * n, one * d, bits) - (a * n << bits) // d - (_lgamma(a, bits) << bits)
    else:
        u, v = a * n, b * d
        value = (a * _log_ratio(u, u + v, bits) + b * _log_ratio(v, u + v, bits)
                 - (_lgamma(a, bits) + _lgamma(b, bits) - _lgamma(a + b, bits) << bits))
    return (value >> bits) - _log_ratio(n, d, bits)


def _f_log_density_2(b, n, d):
    # df1 = 2, a = 1: B(1, b) = 1/b, so the density is (1 + x/b)^-(b+1), or exp(-x) for df2 = Inf. It tends to 1 as x -> 0, and
    # its log then to 0 like -(b+1) x/b: that term alone is within a relative 2^-61 for x/b < 2^-60.
    if b is None:
        return -n / d
    u, v = _ONE * n, b * d
    if u << 60 < v:
        return -(b + _ONE) * n / v
    return _to_float(-_mul(b + _ONE, _log_ratio(u + v, v)))


def f_density(a, b, x, log_p):
    n, d = x.as_integer_ratio()
    if log_p and a == _ONE:
        return _f_log_density_2(b, n, d)
    value, bits = _f_log_density(a, b, n, d, _BITS), _BITS
    if not log_p:
        return _exp_float(value)
    # Where the density is near 1 its log is near 0. The logs above are off by at most 2^7.4 units (2^8.5 with _FINE bits), times
    # a shape (or the 65 of _lgamma): 2^10 (a + b + 64) units together, and that must stay below 2^-60 of the result. For df1
    # close to 2 and x near 2^-48 neighbouring doubles have logs of 2^-100, which only _FINE bits resolve.
    limit = ((a or 0) + (b or 0) + 64 * _ONE) << 70 >> _BITS
    if abs(value) < limit:
        bits, more = _FINE, _FINE - _BITS
        value = _f_log_density(a and a << more, b and b << more, n, d, bits)
        if abs(value) < limit:
            raise NotSupported("the log of an F density this close to 1")
    # (-Inf past the doubles, as next to x = 0 for df1 = Inf, where it is about -df2/(2x): test_15.R, d15-df-log-far)
    return _to_float(value, bits)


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
    """The positive x where passed turns from false to true, as it does once because a tail is monotone in x.

    First its power of 2, between 2^-1075 (which stands for 0) and 2^1024 (for the largest double, and Inf if that fails
    too); then the interval of a factor 2 is halved until its ends are adjacent doubles, at most 53 steps. The true x lies
    between them, so either end is within an ulp; the halving's last, rounded middle is the one returned."""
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
