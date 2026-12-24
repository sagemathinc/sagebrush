"""The incomplete beta function, its inverse and the incomplete gamma
function's inverse, for scipy.special and scipy.stats' distributions: a
module of its own (its own library chunk in the browser, mod-special-ibeta),
over lib/_special.py's incomplete gamma, beta and Stirling functions.

The power series and the two continued fractions follow Cephes's incbet
(Moshier), which SciPy's xsf carries (BSD 3-Clause, see NOTICE.md).  The
methods for large parameters are those of DiDonato and Morris, "Significant
digit computation of the incomplete beta function ratios" (ACM TOMS 18,
1992): the cancellation-free prefactor, the expansion for large a in
incomplete gamma functions and the continued fraction in lambda, each
derived here from the mathematics (the integral, DLMF 8.17.22 and its even
contraction) in Sagebrush's own form.  The inverses are Sagebrush's; their
starting values are from formulas of Abramowitz and Stegun and the DLMF and
from derivations given beside them (_gamma_start, _beta_start), and for a shape
parameter up to 1 and a root in reach of the power series they solve that
series' equation in log x (_series_root).  The accuracy each
docstring states is measured against mpmath in test/special.test.ts.
(Under CPython, use SciPy itself.)"""

import math as _math

from _special import (NotCovered, _B2K, _PI, _STIRLING_R, _betaln_pos, _elementwise, _exp_or_inf, _gammainc1, _gammainc_logd, _gammainc_pq, _gammainc_series, _isnan, _lgamma1p, _lgamma_diff, _log1pmx, _stirling_mu, polygamma, psi)


def _gammainc_deriv(a, x):
    """dP/dx = x^(a-1) e^-x / Gamma(a), from log D (x^a e^-x / Gamma(a+1)): a D / x"""
    return _exp_or_inf(_gammainc_logdx(a, x))


def _gammainc_logdx(a, x):
    """log dP/dx"""
    return _gammainc_logd(a, x) + _math.log(a) - _math.log(x)


def _gammainc_logtail(a, x, upper):
    """log P(a, x) or log Q(a, x), 0 < x < inf: the smaller tail as its scaled value (formed directly, never an
    underflowed value over D) plus log D, the larger as its log"""
    p, q, ps, qs = _gammainc_pq(a, x)
    v, sc = (q, qs) if upper else (p, ps)
    if 0 < sc < _math.inf:
        return _math.log(sc) + _gammainc_logd(a, x)
    return _math.log(v) if v > 0 else -_math.inf


def _tail_root(tail, ltail, slope, target, x, lo, hi, polish):
    """the x in (lo, hi) with tail(x) = target, for a monotone tail (a
    distribution's smaller tail, increasing in x when slope > 0): Newton's
    method on log tail(x) in log x, where a tail's power or exponential
    behaviour is near-linear, so the far tails converge as fast as the body;
    a step out of the bracket bisects it (geometrically).  Converged at the
    residual's rounding floor, a few ulps of log target, or when x stops
    moving: where the root is ill-conditioned (P ~ x^a for small a), x's
    last steps are rounding noise, not progress.  For a target below the
    normal doubles, the tail's rounded value is a staircase (the root would
    stop on the target's plateau, B29 F2): there, where the tail at x is
    below the normal doubles too, the tail is ltail(x), its log formed
    without the value (its log slope by _log_slope).  A normal target's
    iteration is the value's alone.  At the residual's floor one more Newton
    step is taken, without a new tail: for small a the root's relative error
    is the residual's over a, so a start already within the floor gains the
    digits it still lacks; by polish(x), the root from a residual of its own
    (_power_root), or None where that doesn't apply"""
    lt = _math.log(target)
    sub_target = target < _TINY
    for _ in range(400):
        t = tail(x)
        if t >= _TINY or not sub_target:
            l = None
            # (0: the tail underflowed, x is too far out on its small side)
            g = _math.log(t) - lt if t > 0 else -_math.inf
        else:
            l = ltail(x)
            # (-inf: the tail underflowed even in logs, x is too far out on its small side)
            g = l - lt if l > -_math.inf else -_math.inf
        if abs(g) <= 8 * 2.220446049250313e-16 * max(1.0, abs(lt)):
            nx = polish(x)
            if nx is not None:
                return nx if lo <= nx <= hi else x
            if g != 0:
                dl = _log_slope(slope, x, l) if l is not None else slope * x * abs(_exp_or_inf(_dtail[0](x))) / t
                if dl != 0 and dl == dl and abs(dl) < _math.inf:
                    nx = x * _exp_or_inf(-g / dl)
                    if lo <= nx <= hi:
                        return nx
            return x
        below = (g < 0) == (slope > 0)
        if below:
            lo = x
        else:
            hi = x
        nx = _math.nan
        if l is None:
            if t > 0:
                dl = slope * x * abs(_exp_or_inf(_dtail[0](x))) / t
                if dl != 0 and dl == dl and abs(dl) < _math.inf:
                    nx = x * _exp_or_inf(-g / dl)
        elif l > -_math.inf:
            dl = _log_slope(slope, x, l)
            if dl != 0 and dl == dl and abs(dl) < _math.inf:
                nx = x * _exp_or_inf(-g / dl)
        if abs(nx - x) <= 4e-16 * x:
            return nx
        if not (lo < nx < hi):
            if hi == _math.inf:
                nx = 4 * x
            elif lo == 0:
                nx = x / 16 if x > 1e-300 else 0.5 * x
            else:
                nx = _math.sqrt(lo) * _math.sqrt(hi)
            if not (lo < nx < hi):
                nx = 0.5 * (lo + hi)
        if nx == x or hi - lo <= 2 * _math.ulp(lo):
            return nx
        x = nx
    raise NotCovered("no convergence at target %r" % target)


def _power_root(a, x, p, q, c, dl):
    """x after one Newton step for x^a e^c = p, near its root: dl is d log(left side)/d log x, and of p and q = 1 - p
    the smaller is exact.  The residual a log x + c - log p loses |log p| eps where p is tiny, and a root's relative
    error is the residual's over a: with x = y 2^m and p = f 2^e, y and f near 1, it is a log y + (m a - e) log 2 + c -
    log f, where m a - e is formed without a rounding that counts (m has at most 11 bits, a is split after its 40th),
    so no large terms cancel.  (For a > 20 the callers don't use it: there c's own rounding, a log Gamma's, is what
    counts, and the root's error is small anyway)"""
    y, m = _math.frexp(x)
    if y < 0.7071067811865476:
        y, m = 2 * y, m - 1
    if p <= q:
        f, e = _math.frexp(p)
        lf = _math.log(f)
    else:
        e, lf = 0, _math.log1p(-q)
    r, s = _math.frexp(a)
    head = _math.ldexp(_math.floor(r * 1099511627776.0), s - 40)
    k = (head * m - e) + (a - head) * m
    g = a * _math.log(y) + k * 0.6931471805599453 + c - lf
    if not abs(g) < 1e-6 * max(a, 1e-6):
        return None
    return x * _math.exp(-g / dl)


def _log_slope(slope, x, l):
    """d log tail / d log x = slope x tail'(x) / tail(x) from l = log tail(x): x exp(log tail' - l), or where that
    factor overflows (a subnormal x, whose tail'/tail is about a/x), exp(log x + log tail' - l), one exponential
    of the logs"""
    d = _dtail[0](x)
    dl = slope * x * _exp_or_inf(d - l)
    if abs(dl) == _math.inf:
        dl = slope * _exp_or_inf(_math.log(x) + d - l)
    return dl


_TINY = 2.2250738585072014e-308

# (the log of the absolute derivative of the tail solved for, set by the caller: a one-slot cell, so _tail_root
# stays one function)
_dtail = [None]


# ------------------------------------------------------------------ the inverses' starting values

# (each from the formulas its docstring names; the four derivations behind them, in short:
#  - log(a B(a, b)) is divided by a, so its error must be small compared with a: a B(a, b) = Gamma(1+a) Gamma(1+b) /
#    Gamma(1+a+b) (1 + a/b), each part O(a), the difference of the last two log Gammas a psi(1 + b + a/2) + O(a^3) by
#    the midpoint rule, or two Stirling series for large b.
#  - the lower series, P = p <=> u^a = x^a (1 + a sum_k c_k x^k/(a + k)), inverted by Lagrange to second order and used as
#    the fraction u/(1 - c1 u + (c1^2 - c2) u^2) of the same order; for a, b -> 0 that is u/(1 + u), the exact root.
#  - with x0 = a/(a+b), m = x0, L = logit x - logit x0, N = ab/(a+b), the beta integrand is const exp(-N w^2/2) dL where
#    (1-m) w^2/2 = log(1 + m (e^L - 1))/m - L, w of L's sign; in w the density is a normal one of variance 1/N times
#    g(w) = dL/dw = w (1 + m (e^L - 1))/(e^L - 1), and that slowly varying factor moves the quantile w = z/sqrt(N) by
#    log(g)/(N w). The gamma case is b -> infinity: m = 0, L = log(x/a), N = a. It is the leading term and first
#    correction of a uniform expansion of the kind in DLMF 8.12.
#  - x = 1 - e^(-s) in the beta integral gives s^(a-1) e^(-(b + (a-1)/2) s) (1 + (a-1) s^2/24 + ...) ds, a gamma integral.
# The limits between the formulas are round numbers chosen by comparing the formulas' errors.)
_LEAST = 5e-324
_LARGEST = 1.7976931348623157e308
_EULER = 0.5772156649015329
_LOG_SQRT_2PI = 0.9189385332046728
_SQRT_HALF = 0.7071067811865476


def _exp_sat(t):
    """exp(t), saturating in [5e-324, 1.7976931348623157e308]."""
    if t < -744.0:
        return _LEAST
    if t > 709.7:
        return _LARGEST
    return _math.exp(t)


def _start_lgamma1p(a):
    """log Gamma(1 + a) for a >= 0, with small relative error also for small a (DLMF 5.7.3)."""
    if a < 1e-4:
        return a * (0.8224670334241132 * a - _EULER)
    return _math.lgamma(1.0 + a)


def _start_psi(w):
    """psi(w) for w >= 1: five steps of DLMF 5.5.2, then DLMF 5.11.2."""
    s = 1.0 / w + 1.0 / (w + 1.0) + 1.0 / (w + 2.0) + 1.0 / (w + 3.0) + 1.0 / (w + 4.0)
    r = 1.0 / (w + 5.0)
    r2 = r * r
    return _math.log(w + 5.0) - 0.5 * r - r2 * (1.0 / 12.0 - r2 / 120.0) - s


def _start_log_a_beta(a, b):
    """log(a B(a, b)), with an error that stays small when it is divided by a, however small a is."""
    if b > 20.0:
        # Stirling's series (DLMF 5.11.1) for log Gamma(b + a) - log Gamma(b).
        r = a / b
        # For tiny r the bracket is its limit, as r may underflow.
        bracket = (b + a - 0.5) * _math.log1p(r) - a if r > 1e-8 else 0.5 * r * (a - 1.0)
        d = a * _math.log(b) + bracket - r / (12.0 * (b + a))
        return _start_lgamma1p(a) - d
    # Gamma(b) = Gamma(1 + b)/b; for small a the difference of log Gamma is a psi(midpoint) + O(a^3).
    if a < 1e-3:
        d = a * _start_psi(1.0 + b + 0.5 * a)
    else:
        d = _math.lgamma(1.0 + b + a) - _math.lgamma(1.0 + b)
    r = a / b
    return _start_lgamma1p(a) - d + (_math.log1p(r) if r < 1e300 else _math.log(a) - _math.log(b))


def _start_log_p(p, q):
    """log p, from whichever of p and q = 1 - p is the smaller (and so the exact) one."""
    return _math.log(max(p, _LEAST)) if p <= q else _math.log1p(-q)


def _normal_tail_quantile(s):
    """x >= 0 with Q(x) = s, 0 < s <= 1/2, Q the upper tail of the standard normal distribution.

    A&S 26.2.23 (absolute error below 4.5e-4), then one Newton step on log Q, with Q = erfc(x/sqrt 2)/2 (A&S 26.2.29) or,
    far out, its asymptotic series A&S 26.2.12. The error after the step is about 1e-7 or less.
    """
    log_s = _math.log(max(s, _LEAST))
    t = _math.sqrt(-2.0 * log_s)
    x = t - (2.515517 + t * (0.802853 + t * 0.010328)) / (1.0 + t * (1.432788 + t * (0.189269 + t * 0.001308)))
    log_density = -0.5 * x * x - _LOG_SQRT_2PI
    if x < 30.0:
        log_tail = _math.log(0.5 * _math.erfc(x * _SQRT_HALF))
    else:
        r = 1.0 / (x * x)
        log_tail = log_density - _math.log(x) + _math.log1p(-r * (1.0 - r * (3.0 - 15.0 * r)))
    return max(0.0, x + (log_tail - log_s) * _math.exp(log_tail - log_density))


def _signed_quantile(p, q):
    """The z with Phi(z) = p, from the smaller one of p and q."""
    return -_normal_tail_quantile(p) if p <= q else _normal_tail_quantile(q)


def _halley(shift, m, target):
    """One Halley step for log(1 + m (e^L - 1))/m - L = target, at L = shift (for m = 0: e^L - 1 - L = target)."""
    e = _math.expm1(min(shift, 700.0))
    u = 1.0 + m * e
    f = (_math.log1p(m * e) / m if m > 1e-290 else e) - shift - target
    f1 = (1.0 - m) * e / u
    f2 = (1.0 - m) * (1.0 + e) / (u * u)
    step = f / f1
    return shift - step / max(0.5, 1.0 - 0.5 * step * f2 / f1)


def _uniform_shift(z, m, n):
    """The shift L of log x (gamma, m = 0) or logit x (beta) from the mean, by a normal approximation uniform in the tails.

    L solves log(1 + m (e^L - 1))/m - L = (1 - m) w^2/2 with w = z/sqrt(n) and the sign of w; the density in the variable w
    is then a normal one times g(w) = w (1 + m (e^L - 1))/(e^L - 1), which moves the quantile by log(g)/(n w). Derived
    above. Here 0 <= m <= 1/2.
    """
    w = z / _math.sqrt(n)
    c = 1.0 - 2.0 * m
    shift = w * (1.0 + w * (w * (1.0 - m * (1.0 - m)) / 36.0 - c / 6.0))
    if abs(w) > 0.01:
        if w > 1.0:
            shift = w / (1.0 + c * w / 6.0)
        target = 0.5 * (1.0 - m) * w * w
        shift = _halley(shift, m, target)
        if abs(w) > 1.0:
            shift = _halley(shift, m, target)
    if abs(w) < 1e-4:
        return shift - c / (3.0 * n)
    e = _math.expm1(min(shift, 700.0))
    g = w * (1.0 + m * e) / e
    return shift + g * _math.log(g) / (w * n)


def _gamma_small(a, log_u):
    """Lower series, DLMF 8.7.1: u = (p Gamma(a+1))^(1/a), and x = u (1 + c1 u + c2 u^2 + ...) as a [1/2] fraction."""
    u = _exp_sat(log_u)
    c1 = 1.0 / (a + 1.0)
    c2 = 0.5 * c1 * c1 * (3.0 * a + 5.0) / (a + 2.0)
    return u / (1.0 - u * (c1 + u * (c2 - c1 * c1)))


def _gamma_tail(a, y):
    """x with x^(a-1) e^(-x) (x + 1)/(x + 2 - a) = e^(-y): DLMF 8.11.2 with the factor of the third convergent of 8.9.2."""
    c = 1.0 - a
    x = y
    x = y - c * _math.log(x) - _math.log((x + 1.0 + c) / (x + 1.0))
    x = max(x, 0.3 * y)
    f = x + c * _math.log(x) + _math.log((x + 1.0 + c) / (x + 1.0)) - y
    return max(x - f / (1.0 + c / x - c / ((x + 1.0) * (x + 1.0 + c))), 0.3 * y)


def _gamma_start(a, p, q):
    """A start x, 0 < x < inf, for solving P(a, x) = p, where q = 1 - p and the smaller one of p, q is exact.

    Three formulas: the inverted lower series (DLMF 8.7.1) where x is small compared with a + 1; the leading behaviour of
    the upper tail (DLMF 8.11.2, 8.9.2) for a < 1 and far out; else a normal approximation uniform in the tails.
    """
    if a < 200.0:
        log_gamma = _start_lgamma1p(a)
        log_u = (_start_log_p(p, q) + log_gamma) / a
        v = _exp_sat(log_u) / (a + 1.0)
        if v < 0.4 and (a < 1.0 or v * v * v * a * a < 0.03):
            return min(max(_gamma_small(a, log_u), _LEAST), _LARGEST)
        y = _math.log(a) - log_gamma - _math.log(max(q, _LEAST))
        if a < 1.0 or y > 0.8 * a * a:
            return _gamma_tail(a, max(y, 0.5))
    z = _signed_quantile(p, q)
    return min(max(a * _exp_sat(_uniform_shift(z, 0.0, a)), _LEAST), _LARGEST)


def _gamma_huge(a, p, q):
    """The Wilson-Hilferty value a (1 - 1/(9a) + z/(3 sqrt a))^3 (A&S 26.4.17) for a > 1e30, at most 1.797...e308.

    With d the small part of the base, the cube is 1 + d (3 + d (3 + d)), so that a + a d (...) has one rounding that counts.
    """
    d = _signed_quantile(p, q) / (3.0 * _math.sqrt(a)) - 1.0 / (9.0 * a)
    return min(a + a * (d * (3.0 + d * (3.0 + d))), _LARGEST)


def _beta_small(a, b, log_u):
    """Lower series, DLMF 8.17.7: u = (p a B(a, b))^(1/a), and x = u (1 + c1 u + c2 u^2 + ...) as a [1/2] fraction."""
    u = _exp_sat(log_u)
    s = a + 1.0
    v = (b - 1.0) / s * u
    w = 0.5 * v * u * (((a - 1.0) * (a / s) - 4.0 / s + b * ((3.0 * a + 5.0) / s)) / (a + 2.0))
    return u / (1.0 - v + (v * v - w))


def _beta_uniform(a, b, z):
    """The uniform normal approximation on the logit scale, measured from the mean a/(a + b)."""
    x0 = a / (a + b)
    y0 = b / (a + b)
    n = a * y0 if a < b else b * x0
    shift = _uniform_shift(z, x0, n) if x0 <= y0 else -_uniform_shift(-z, y0, n)
    t = x0 * _exp_sat(shift)
    return t / (y0 + t)


def _beta_as_gamma(a, b, p, q):
    """x = 1 - exp(-X/(b + (a-1)/2)) with X the gamma start: the substitution x = 1 - e^(-s) in the beta integral."""
    return -_math.expm1(-_gamma_start(a, p, q) / (b + 0.5 * (a - 1.0)))


def _beta_start(a, b, p, q):
    """A start x in (0, 1/2] for solving I_x(a, b) = p where the root is at most 1/2; q = 1 - p, the smaller is exact.

    Three formulas: the inverted lower series (DLMF 8.17.7) for b < 1 and where x is small; the reduction to the gamma
    function where a is small and b is not; else a normal approximation uniform in the tails.
    """
    if a == b and p == q:
        return 0.5
    log_u = (_start_log_p(p, q) + _start_log_a_beta(a, b)) / a
    v = abs(b - 1.0) / (a + 1.0) * _exp_sat(log_u)
    if b < 1.0 or v < 0.1 and v * v * v * a * a < 0.005:
        x = _beta_small(a, b, min(log_u, 0.0))
    elif a < 1.0 or (a < 5.0 and b > 10.0 * a):
        x = _beta_as_gamma(a, b, p, q)
    else:
        x = _beta_uniform(a, b, _signed_quantile(p, q))
    return min(max(x, _LEAST), 0.5)


# (below it a tail proportional to a, and the limits as a -> 0 of quotients by a, are the same to the last digit)
_TINY_SHAPE = 2.0 ** -70


def _log_quotient_over(n, d, a):
    """(j, l), j an integer, with log(n/d)/a = j log 2 + l for integers n, d > 0 and a double 0 < a <= 1: j takes the power
    of two in (n/d)^(1/a), for the root's last digits, and n/d - 1 is formed exactly where it is small"""
    an, ad = a.as_integer_ratio()
    if d < 2 * n and n < 2 * d:
        num, den = (n - d) * ad, d * an
        if abs(num) > den << 1000:
            return 0, _math.inf if num > 0 else -_math.inf
        return 0, _log1p_over(a, num / den)
    k = n.bit_length() - d.bit_length()
    l = _math.log(n / (d << k) if k > 0 else (n << -k) / d)
    if abs(k) > 3000 * a:
        return 0, (l + k * _math.log(2)) / a
    j = round(k / a)
    return j, l / a + (k * ad - j * an) / an * _math.log(2)


def _log1p_over(a, t):
    """log(1 + a t)/a; for a t below 1e-20 that is t to the last digit, and a t could be subnormal, with few digits"""
    u = a * t
    return _math.log1p(u) / a if abs(u) > 1e-20 else t


def _log_gamma_step_over(b, d):
    """(log Gamma(1 + b + d) - log Gamma(1 + b))/d for b >= 0, 0 < d <= 1, with no cancellation for small d: the
    recurrence (DLMF 5.5.1) up to v >= 15 and Stirling's series (DLMF 5.11.1), its differences by expm1"""
    m = max(1, _math.ceil(_STIRLING_R - b))
    v = b + m
    l = _math.log1p(d / v)
    mu = _math.fsum(_B2K[k - 1] / (2 * k * (2 * k - 1)) * v ** (1 - 2 * k) * _math.expm1((1 - 2 * k) * l) for k in range(1, 9))
    return ((v - 0.5) * l - d + mu) / d + _math.log(v + d) - _math.fsum(_math.log1p(d / (b + j)) for j in range(1, m)) / d


def _series_root(a, b, quotient):
    """x with log x + log(S(x))/a = target + g/a, S = 1 + a w(x) the power series of _beta_small_shape, or for b None the
    one of the incomplete gamma function with g = log Gamma(1 + a); None where the root is past min(1/2, 1/b) (gamma: 1).
    0 < a <= 1, target = j log 2 + l as _log_quotient_over gives it.  By Newton's method in l = log(x/2^j): the left
    side's derivative is (1 - x)^(b - 1)/S, or e^-x/S, which is monotone and between 1/3 and 2.  x is rounded once, from
    l, so it doesn't decrease as l grows, among the subnormals too"""
    j, c = quotient
    e = max(a, _TINY_SHAPE)
    if b is None:
        c += _lgamma1p(e) / e
        xm = 1.0
    else:
        c += _lgamma1p(e) / e - _log_gamma_step_over(b, e)
        xm = min(0.5, 1.0 / b) if b > 1 else 0.5
    total = j * _math.log(2) + c
    if total < -746:
        return 0.0
    if total > 1e-14:
        # (log(S)/a is at most log 2 for b <= 1, where xm = 1/2, and negative for the others)
        return None
    # (the rest of the power of two, so that e^l is near 1)
    s = round(c / _math.log(2))
    j += s
    c -= s * _math.log(2)

    def f(l, x):
        w = 0.0
        t = 1.0
        for k in range(1, 200):
            t *= (-x if b is None else (k - b) * x) / k
            term = t / (a + k)
            w += term
            if abs(term) <= 1e-17 * abs(w):
                break
        return l - c + _log1p_over(a, w), _math.exp(-x if b is None else (b - 1) * _math.log1p(-x)) / (1 + a * w)

    # (for b <= 1, 0 <= log(S)/a <= log 2 on x <= 1/2, so the target often tells on which side of 1/2 the root is; the
    # start there is x/(1 - k x) = e^total with k = (1 - b)/(1 + a), exact as a and b -> 0)
    lm = _math.log(xm)
    near = b is not None and b <= 1
    if not (near and total <= lm or f(lm - j * _math.log(2), xm)[0] >= -1e-14):
        return None
    l = min(lm - j * _math.log(2), c - _math.log1p((1 - b) / (1 + a) * _math.exp(total)) if near else c)
    for _ in range(60):
        v, dv = f(l, _math.ldexp(_math.exp(l), j))
        l -= v / dv
        if abs(v) <= 1e-9 * dv:
            break
    return _math.ldexp(_math.exp(l), j)


def _gamma_polish(a, x, p, q):
    """_power_root on P(a, x) = x^a e^-x S/Gamma(a + 1) (_gammainc_series), where x is not large and P not
    so near 1 that the upper tail's own residual says more"""
    if x > a + 1 or a > 20 or q < 0.2:
        return None
    s = _gammainc_series(a, x)
    return _power_root(a, x, p, q, _math.log(s) - x - _lgamma1p(a), a / s)


def _gammaincinv1(a, p, q):
    """the x >= 0 with P(a, x) = p (q = 1 - p, the one given exactly): the
    smaller tail is solved for, so that p or q near 1e-300 keeps its digits,
    by _tail_root from _gamma_start"""
    upper = q < p
    target = q if upper else p
    x = _gamma_start(a, p, q)
    _dtail[0] = lambda x: _gammainc_logdx(a, x)
    try:
        return _tail_root(lambda x: _gammainc1(a, x, upper=upper), lambda x: _gammainc_logtail(a, x, upper), -1 if upper else 1, target, x, 0.0, _math.inf, lambda x: _gamma_polish(a, x, p, q))
    except NotCovered:
        raise NotCovered("gammaincinv: no convergence at a = %r, p = %r" % (a, p)) from None


def _gammaincinv_check(name, a, y):
    if isinstance(a, complex) or isinstance(y, complex):
        raise NotCovered("%s: Sagebrush covers real arguments" % name)


def _gammaincinv_outer(a, y, upper):
    name = "gammainccinv" if upper else "gammaincinv"
    if _isnan(a) or _isnan(y):
        return _math.nan
    _gammaincinv_check(name, a, y)
    # (SciPy gives the endpoints at any a >= 0, including signed zero and infinity.)
    if a < 0:
        return _math.nan
    p, q = (1 - y, y) if upper else (y, 1 - y)
    if p == 0:
        return 0.0
    if q == 0:
        return _math.inf
    if a == 0:
        # SciPy 1.18.1 gives zero for a small positive upper tail at +0,
        # but only for a negative upper tail at -0. Elsewhere it gives NaN.
        if _math.copysign(1.0, a) < 0:
            return 0.0 if q < 0 else _math.nan
        return 0.0 if 0 < q <= 1e-5 else _math.nan
    if y < 0 or y > 1 or a == _math.inf:
        return _math.nan
    if a > 1e30:
        # (the quantile's spread about a, z sqrt(a), is below a's rounding: Wilson and Hilferty's cube, whose error is
        # O(1/a), is the root; at most the largest double, as scipy's)
        return _gamma_huge(a, p, q)
    if a <= 1:
        # (a log x + log S = log P + log Gamma(1 + a), S = 1 + a sum_{k >= 1} (-x)^k/(k! (a + k)) (DLMF 8.7.1))
        yn, yd = float(y).as_integer_ratio()
        x = _series_root(float(a), None, _log_quotient_over(yd - yn if upper else yn, yd, float(a)))
        if x is not None:
            return x
        if a < _TINY_SHAPE:
            # (Q(a, x) = a E_1(x) to first order in a: a and q scaled up to normal doubles)
            a, q = _TINY_SHAPE, q * (_TINY_SHAPE / a)
    return _gammaincinv1(a, p, q)


def gammaincinv(a, y):
    """the inverse of gammainc in x: the x >= 0 with P(a, x) = y, a > 0,
    0 <= y <= 1 (scipy's conventions: 0 at y = 0, inf at y = 1, nan outside
    or at a <= 0).  Newton's method on the log of the smaller of P and Q in
    log x (_tail_root), from _gamma_start, safeguarded
    by bisection; for a <= 1 and a root up to 1, _series_root; 0 where the root underflows; for a above 1e30, Wilson and
    Hilferty's cube (the root rounds to it), at most the largest double.  Largest error found against mpmath (a from 1e-3 to 1e8,
    y from 1e-300 to 1 - 1e-12): see test/special.test.ts's tolerance"""
    return _elementwise(lambda a, y: _gammaincinv_outer(a, y, False), a, y)


def gammainccinv(a, y):
    """the inverse of gammaincc in x: the x >= 0 with Q(a, x) = y, solved on
    Q itself where it is the smaller tail (see gammaincinv)"""
    return _elementwise(lambda a, y: _gammaincinv_outer(a, y, True), a, y)


# ------------------------------------------------------------------ incomplete beta functions

# (the continued fraction's largest number of terms: it converges in about
# sqrt(max(a, b)) of them near x = a/(a + b), so a and b up to about 1e8)
_BETAINC_TERMS = 20000
_BETAINC_MAX = 1e8


def _betainc_logpre(a, b, x, y):
    """log(x^a y^b / B(a, b)), y = 1 - x given as well (the complement of a
    rounded x near 1 is y, not 1 - x).  For a, b >= 15 by DiDonato and
    Morris's form (ACM TOMS 18, 1992, brcomp): with x0 = a/(a+b), the large
    terms of a log x + b log y - log B(a, b) cancel analytically, leaving
    log(ab/(a+b))/2 - log(2 pi)/2 + a (log(1 + e1) - e1) + b (log(1 + e2) - e2)
    - (mu(a) + mu(b) - mu(a + b)), e1 = (x - x0)/x0, e2 = (y - y0)/y0, whose
    linear terms cancel exactly (a e1 + b e2 = 0); else directly"""
    if a >= _STIRLING_R and b >= _STIRLING_R:
        s = a + b
        x0, y0 = a / s, b / s
        d = (x - x0) if x <= 0.5 else (y0 - y)
        e1, e2 = d / x0, -d / y0
        # (far below its mean 1 + e1 is x/x0 itself: rounded, e1 is -1 where x < 2^-54 x0; the same for y)
        la = _log1pmx(e1) if e1 > -0.75 else _math.log(x / x0) - e1
        lb = _log1pmx(e2) if e2 > -0.75 else _math.log(y / y0) - e2
        return (0.5 * _math.log(a / s * b) - 0.5 * _math.log(2 * _PI) + a * la + b * lb
                - (_stirling_mu(a) + _stirling_mu(b) - _stirling_mu(s)))
    lx = _math.log(x) if x <= 0.5 else _math.log1p(-y)
    ly = _math.log(y) if y <= 0.5 else _math.log1p(-x)
    return a * lx + b * ly - _betaln_pos(a, b)


_BIG = 4.503599627370496e15
_BIGINV = 2.22044604925031308085e-16


def _betainc_frac(z, k):
    """a continued fraction of Cephes's incbet (Moshier, Cephes Math Library,
    incbet.c: incbcf and incbd), by its convergents with their rescaling:
    k = [k1, ..., k8] the coefficients' starts, stepped as Cephes steps them"""
    k1, k2, k3, k4, k5, k6, k7, k8, d2, d6 = k
    pkm2, qkm2, pkm1, qkm1 = 0.0, 1.0, 1.0, 1.0
    ans, r = 1.0, 1.0
    thresh = 3.0 * 1.1102230246251565e-16
    for _ in range(_BETAINC_TERMS):
        xk = -(z * k1 * k2) / (k3 * k4)
        pk, qk = pkm1 + pkm2 * xk, qkm1 + qkm2 * xk
        pkm2, pkm1, qkm2, qkm1 = pkm1, pk, qkm1, qk
        xk = (z * k5 * k6) / (k7 * k8)
        pk, qk = pkm1 + pkm2 * xk, qkm1 + qkm2 * xk
        pkm2, pkm1, qkm2, qkm1 = pkm1, pk, qkm1, qk
        if qk != 0:
            r = pk / qk
        if r != 0:
            t = abs((ans - r) / r)
            ans = r
        else:
            t = 1.0
        if t < thresh:
            return ans
        k1 += 1.0
        k2 += d2
        k3 += 2.0
        k4 += 2.0
        k5 += 1.0
        k6 += d6
        k7 += 2.0
        k8 += 2.0
        if abs(qk) + abs(pk) > _BIG:
            pkm2 *= _BIGINV; pkm1 *= _BIGINV; qkm2 *= _BIGINV; qkm1 *= _BIGINV
        if abs(qk) < _BIGINV or abs(pk) < _BIGINV:
            pkm2 *= _BIG; pkm1 *= _BIG; qkm2 *= _BIG; qkm1 *= _BIG
    raise NotCovered("betainc: the continued fraction didn't converge")


def _betainc_series(a, b, x, log=False):
    """Cephes's pseries: I_x(a, b) for b x <= 1 and x <= 0.95, as
    x^a / B(a, b) times 1/a + sum_n (1 - b)_n x^n / (n! (a + n))"""
    ai = 1.0 / a
    u = (1.0 - b) * x
    v = u / (a + 1.0)
    t1, t, n, s = v, u, 2.0, 0.0
    z = 1.1102230246251565e-16 * ai
    while abs(v) > z:
        u = (n - b) * x / n
        t *= u
        v = t / (a + n)
        s += v
        n += 1.0
    s += t1 + ai
    lp = a * _math.log(x) - _betaln_pos(a, b)
    if log:
        return lp + _math.log(s) if s > 0 else -_math.inf
    if lp < -746:
        return 0.0
    return _math.exp(lp) * s


def _sinhc_power_coeffs(c, n):
    """e_0..e_n with (sinh(s/2)/(s/2))^c = sum_k e_k s^(2k): log(sinh(w)/w) =
    sum_{j >= 1} B_2j (2w)^(2j) / (2j (2j)!) (DLMF 4.33.? from 24.2.1's
    generating function), so the log's coefficients in s^2 are
    c B_2j / (2j (2j)!), and the power's follow by the exponential's
    recurrence k e_k = sum_{j=1..k} j l_j e_(k-j)"""
    logc = [0.0] + [c * _B2K[j - 1] / (2 * j * _math.factorial(2 * j)) for j in range(1, n + 1)]
    e = [1.0]
    for k in range(1, n + 1):
        e.append(_math.fsum(j * logc[j] * e[k - j] for j in range(1, k + 1)) / k)
    return e


_NTERMS = 20


def _betainc_large_a_series(a, b, x, y, log=False):
    """I_x(a, b) for large a and 0 < b <= 1, from the integral with t = e^-s:
    I_x(a, b) = 1/B(a, b) int_u^inf e^(-nu s) s^(b-1) (sinh(s/2)/(s/2))^(b-1) ds,
    u = -log x, nu = a + (b - 1)/2 (DiDonato and Morris 1992, section 4's
    expansion).  With (sinh(s/2)/(s/2))^(b-1) = sum e_k s^(2k), each term is an
    upper incomplete gamma: I = Gamma(a+b)/(Gamma(a) nu^b) sum_k e_k
    Gamma(b + 2k, z) / (Gamma(b) nu^(2k)), z = nu u.  Its terms h_k =
    Gamma(b + 2k, z) / (Gamma(b) r nu^(2k)), r = z^b e^-z / Gamma(b), follow
    from Gamma(s + 1, z) = s Gamma(s, z) + z^s e^-z twice: h_(k+1) =
    ((b + 2k)(b + 2k + 1) h_k + (b + 2k + 1 + z) u^(2k)) / nu^2, from h_0 =
    Q(b, z) / r.  The series in s converges for s < 2 pi, and its integral
    is an expansion in 1/nu: None where its terms don't fall below eps of
    the sum within _NTERMS (20, the Bernoulli numbers _special holds) of them"""
    nu = a + 0.5 * (b - 1.0)
    u = -(_math.log(x) if y > 0.375 else _math.log1p(-y))
    z = nu * u
    if z <= 0:
        return None
    # (the prefactor Gamma(a+b) r / (Gamma(a) nu^b), in logs; r's own scale kept out of h_0, gammaincc scaled)
    logpre = b * _math.log(z) - z - _math.lgamma(b) - _lgamma_diff(a, b) - b * _math.log(nu)
    if logpre < -745 and not log:
        return 0.0
    e = _sinhc_power_coeffs(b - 1.0, _NTERMS)
    h = _gammainc1(b, z, upper=True, scaled=True) / b
    u2 = u * u
    nu2 = nu * nu
    total = e[0] * h
    upow = 1.0
    for k in range(_NTERMS - 1):
        h = ((b + 2 * k) * (b + 2 * k + 1) * h + (b + 2 * k + 1 + z) * upow) / nu2
        upow *= u2
        term = e[k + 1] * h
        total += term
        if total <= 0:
            return None
        if abs(term) <= 1e-16 * total:
            return logpre + _math.log(total) if log else _math.exp(logpre) * total
    return None


def _betainc_large_a(a, b, x, y, log=False):
    """I_x(a, b) for a >= 15 and 0 < b <= 40: the series above at b0 = b - n
    in (0, 1], then DLMF 8.17.21 upward, I_x(a, b) = I_x(a, b0) +
    sum_{k < n} x^a y^(b0+k) / ((b0 + k) B(a, b0 + k)), all its terms
    positive.  None where the series is"""
    n = int(_math.ceil(b) - 1) if b > 1 else 0
    b0 = b - n
    w = _betainc_large_a_series(a, b0, x, y, log)
    if w is None:
        return None
    if log:
        # (the same sum in logs: its largest term factored out)
        logs = [w] + [_betainc_logpre(a, b0 + k, x, y) - _math.log(b0 + k) for k in range(n)]
        m = max(logs)
        if m == -_math.inf:
            return m
        return m + _math.log(_math.fsum(_math.exp(l - m) for l in logs))
    if n:
        terms = []
        for k in range(n):
            bk = b0 + k
            lp = _betainc_logpre(a, bk, x, y)
            terms.append(0.0 if lp < -746 else _math.exp(lp) / bk)
        w += _math.fsum(terms)
    return w


def _betainc_cf_lambda(a, b, x, y, lam, log=False):
    """I_x(a, b) for a > 1, b > 0 below the mean, lambda = (a + b) y - b >= 0:
    the even contraction of DLMF 8.17.22's continued fraction (DiDonato and
    Morris 1992's section 3 uses its form in lambda), I_x(a, b) = pre / (a f),
    f = beta_0 + alpha_1 / (beta_1 + alpha_2 / (beta_2 + ...)), whose
    denominators, written exactly in lambda (no cancellation for lambda >= 0
    and a > 1), are beta_0 = (1 + lambda)/(a + 1) and
    beta_m = ((a+b)(a-1) + 2m(a+2b)(a+m) + lambda ((a+b)(a-1) + 2m(a+m)))
             / ((a+b)(a+2m-1)(a+2m+1)),
    and numerators alpha_m = (a+m-1)(a+b+m-1) m (b-m) x^2 /
    ((a+2m-2)(a+2m-1)^2 (a+2m)); by the modified Lentz method (I. J. Thompson
    and A. R. Barnett, J. Comput. Phys. 64 (1986) 490-509), until a convergent
    moves by less than eps.  None if it doesn't converge"""
    lp = _betainc_logpre(a, b, x, y)
    if lp < -746 and not log:
        return 0.0
    tiny = 1e-300
    s_ab = a + b
    k0 = s_ab * (a - 1.0)
    f = (1.0 + lam) / (a + 1.0)
    if f == 0:
        f = tiny
    cc, dd = f, 0.0
    x2 = x * x
    for m in range(1, _BETAINC_TERMS):
        alpha = (a + m - 1) * (s_ab + m - 1) * m * (b - m) * x2 / ((a + 2 * m - 2) * (a + 2 * m - 1) ** 2 * (a + 2 * m))
        beta = (k0 + 2 * m * (a + 2 * b) * (a + m) + lam * (k0 + 2 * m * (a + m))) / (s_ab * (a + 2 * m - 1) * (a + 2 * m + 1))
        dd = beta + alpha * dd
        dd = 1.0 / (dd if abs(dd) > tiny else tiny)
        cc = beta + alpha / cc
        if abs(cc) < tiny:
            cc = tiny
        delta = cc * dd
        f *= delta
        if abs(delta - 1.0) <= 1e-16:
            if log:
                return lp - _math.log(a * f) if a * f > 0 else None
            return _math.exp(lp) / (a * f)
    return None


def _betainc_pq(a, b, x, y):
    """(I_x(a, b), 1 - I_x(a, b)), y = 1 - x given as well, after Cephes's
    incbet: the tail below the mean a/(a + b) computed directly (through the
    symmetry I_x(a, b) = 1 - I_y(b, a), DLMF 8.17.4, above it); there the
    power series for b x <= 1 and x <= 0.95, else incbcf's continued
    fraction (DLMF 8.17.22) or incbd's, in x/(1 - x), by the sign of
    x (a + b - 2) - (a - 1); and the prefactor x^a y^b / B(a, b) by
    _betainc_logpre.  A tiny a (or b) has all but a tail of order a beside 0
    (beside 1), which 1 - t would round away: _betainc_tiny"""
    if a < _BETAINC_TINY and b * x <= 1 and x <= 0.95:
        return _betainc_tiny(a, b, x)
    if b < _BETAINC_TINY and a * y <= 1 and 0 < y <= 0.95:
        return _betainc_tiny(b, a, y)[::-1]
    swap, t = _betainc_direct(a, b, x, y)
    t = min(max(t, 0.0), 1.0)
    return (1 - t, t) if swap else (t, 1 - t)


_BETAINC_TINY = 1e-3


def _betainc_tiny(a, b, x):
    """(I_x(a, b), 1 - I_x(a, b)) for a < _BETAINC_TINY, b x <= 1 and x <= 0.95, where I is about 1 and its
    complement about a.  Cephes's series (_betainc_series) is e^L (1 + a S) with e^L = x^a / (a B(a, b)) and
    S = sum_{n >= 1} (1 - b)_n x^n / (n! (a + n)), so the complement is -expm1(L) - a e^L S; L, of order a, is formed
    without cancellation: log Gamma(a + b) - log Gamma(b) by its Taylor series in a, the polygamma functions'"""
    c, r, d = b, 1.0, 0.0
    if b < 1:
        # (DLMF 5.5.1: Gamma(b) = Gamma(b + 1) / b, the factor b / (a + b) kept out of the logs)
        c, r, d = b + 1, b / (a + b), a / (a + b)
    s = 0.0
    for n in range(5, 0, -1):
        s = a * (polygamma(n, c) + s) / (n + 1)
    L = a * _math.log(x) + a * (psi(c) + s) - _lgamma1p(a)
    t, S, n = 1.0, 0.0, 0
    while n < 100000:
        n += 1
        t *= (n - b) * x / n
        v = t / (a + n)
        S += v
        if abs(v) <= 1e-17 * abs(S):
            break
    p = r * _math.exp(L)
    return p * (1 + a * S), d - r * _math.expm1(L) - a * p * S


def _betainc_direct(a, b, x, y, log=False):
    """(swap, t): t the tail below the mean, I_x(a, b) or (swap) 1 - I_x(a, b), computed directly (_betainc_pq);
    with log, log t, never an underflowed value's log"""
    swap = x > a / (a + b)
    if swap:
        a, b, x, y = b, a, y, x
    t = None
    if b * x <= 1.0 and x <= 0.95:
        t = _betainc_series(a, b, x, log)
    elif a >= _STIRLING_R and b <= 40:
        # (a large, b small, x near 1: there Cephes's continued fractions are ill-conditioned in doubles (1e-11 at
        # a = 8e4, b = 0.13, x = 1 - 1.4e-5), and DiDonato and Morris's expansion is accurate)
        t = _betainc_large_a(a, b, x, y, log)
    elif a > 1 and b > 1:
        # (Algorithm 708's choice for a, b > 1 below the mean: Temme's expansion near the mean for both above 100,
        # else their continued fraction in lambda; lambda computed from whichever of x, y is the smaller)
        lam = (a + b) * y - b if a > b else a - (a + b) * x
        t = _betainc_cf_lambda(a, b, x, y, max(lam, 0.0), log)
    if t is None:
        if x * (a + b - 2.0) - (a - 1.0) < 0:
            w = _betainc_frac(x, [a, a + b, a, a + 1.0, 1.0, b - 1.0, a + 1.0, a + 2.0, 1.0, -1.0])
        else:
            w = _betainc_frac(x / y, [a, b - 1.0, a, a + 1.0, 1.0, a + b, a + 1.0, a + 2.0, -1.0, 1.0]) / y
        lp = _betainc_logpre(a, b, x, y)
        if log:
            t = lp + _math.log(w) - _math.log(a) if w > 0 else -_math.inf
        else:
            t = 0.0 if lp < -746 else _math.exp(lp) * w / a
    return swap, t


def _betainc_logtail(a, b, x, upper):
    """log I_x(a, b) or (upper) log(1 - I_x(a, b)), 0 < x < 1: the directly computed tail in logs, the other as
    log1p of minus it (at least about 0.3 there)"""
    if min(a, b) < _BETAINC_TINY:
        t = _betainc_pq(a, b, x, 1 - x)[1 if upper else 0]
        if t > 1e-300:
            return _math.log(t) if t < 1 else 0.0
    swap, lt = _betainc_direct(a, b, x, 1 - x, True)
    lt = min(lt, 0.0)
    if swap == upper:
        return lt
    return _math.log1p(-_math.exp(lt)) if lt < 0 else -_math.inf


def _betainc_check(name, a, b, x):
    if isinstance(a, complex) or isinstance(b, complex) or isinstance(x, complex):
        raise NotCovered("%s: Sagebrush covers real arguments" % name)
    if max(a, b) > _BETAINC_MAX and a < _math.inf and b < _math.inf:
        raise NotCovered("%s: Sagebrush covers a and b up to %g" % (name, _BETAINC_MAX))


def _betainc1(a, b, x, upper=False):
    name = "betaincc" if upper else "betainc"
    if _isnan(a) or _isnan(b) or _isnan(x):
        return _math.nan
    if a < 0 or b < 0 or x < 0 or x > 1 or (a == 0 and b == 0) or (a == _math.inf and b == _math.inf):
        return _math.nan
    # (scipy's limits: x = 0 and x = 1 first; then a = 0, all the mass at 0, b = 0 at 1; an infinite a at 1, b at 0)
    if x == 0:
        p = 0.0
    elif x == 1:
        p = 1.0
    elif a == 0 or b == _math.inf:
        p = 1.0
    elif b == 0 or a == _math.inf:
        p = 0.0
    else:
        _betainc_check(name, a, b, x)
        p, q = _betainc_pq(a, b, x, 1 - x)
        return max(0.0, q) if upper else max(0.0, p)
    return 1 - p if upper else p


def betainc(a, b, x):
    """the regularized incomplete beta function I_x(a, b) =
    B(x; a, b) / B(a, b) (DLMF 8.17.2), real a, b >= 0 and 0 <= x <= 1
    (scipy's argument order).  The tail below the mean a/(a + b) is computed
    directly, the other through I_x(a, b) = 1 - I_{1-x}(b, a) (DLMF 8.17.4;
    _betainc_pq): there Cephes's power series (b x <= 1, x <= 0.95); for a
    large and b up to 40 the expansion of DiDonato and Morris's section 4,
    derived in _betainc_large_a_series; for a, b > 1 the even contraction of
    DLMF 8.17.22 in lambda (_betainc_cf_lambda); else Cephes's continued
    fractions incbcf and incbd by their convergents.  The prefactor
    x^a (1 - x)^b / B(a, b) for a, b >= 15 in DiDonato and Morris's
    cancellation-free form (see _betainc_logpre).
    scipy's limits: 0 at x = 0, 1 at x = 1, 1 at a = 0 and 0 at b = 0
    (otherwise), 0 at a = inf and 1 at b = inf; nan outside the domain and
    at a = b = 0.  NotCovered above a or b = 1e8 (the fractions need about
    sqrt(max(a, b)) terms) or for complex arguments.  Largest error found
    against mpmath: 5e-15 of max(1, |log value|) for a, b up to 1e5 in
    test/special.test.ts, as gammainc's; growing to about 2e-13 for a and b
    both near 1e7 about the mean, the fraction's rounding over its
    sqrt(a + b) terms"""
    return _elementwise(lambda a, b, x: _betainc1(a, b, x), a, b, x)


def betaincc(a, b, x):
    """1 - I_x(a, b), computed directly where it is the smaller (see betainc)"""
    return _elementwise(lambda a, b, x: _betainc1(a, b, x, upper=True), a, b, x)


def _betainc_deriv(a, b, x):
    """dI_x/dx = x^(a-1) (1 - x)^(b-1) / B(a, b)"""
    return _exp_or_inf(_betainc_logdx(a, b, x))


def _betainc_logdx(a, b, x):
    """log dI_x/dx"""
    return _betainc_logpre(a, b, x, 1 - x) - _math.log(x) - _math.log1p(-x)


def _beta_polish(a, b, x, p, q):
    """_power_root on I_x(a, b) = x^a S/(a B(a, b)), S = 1 + a sum_{k >= 1} (1 - b)_k x^k/(k! (a + k)) (DLMF 8.17.7),
    where b x <= 1 and x <= 1/2: its terms don't grow, so nothing cancels (and as in _gamma_polish)"""
    if b * x > 1 or x > 0.5 or a > 20 or q < 0.01:
        return None
    w = 0.0
    c = 1.0
    for k in range(1, 200):
        c *= (k - b) * x / k
        term = c / (a + k)
        w += term
        if abs(term) <= 1e-17:
            break
    s = 1.0 + a * w
    if not s > 0.1:
        return None
    # (log(a B(a, b)) = log Gamma(a + 1) + log(Gamma(b)/Gamma(a + b)), the latter by DLMF 5.5.1 up to b + m >= 15)
    m = max(0, _math.ceil(_STIRLING_R - b))
    lab = _lgamma1p(a) + _math.fsum(_math.log1p(a / (b + j)) for j in range(m)) + _lgamma_diff(b + m, a)
    return _power_root(a, x, p, q, _math.log1p(a * w) - lab, a * _math.exp((b - 1) * _math.log1p(-x)) / s)


def _betaincinv1(a, b, p, q, side=None):
    """the x in (0, 1) with I_x(a, b) = p (q = 1 - p, the one given exactly).
    It is solved for in x where the root is at most 1/2, I_(1/2)(a, b) >= p,
    and in y = 1 - x by the symmetry I_x(a, b) = 1 - I_y(b, a) (DLMF 8.17.4)
    otherwise, so a root near 0 or near 1 keeps its digits; the residual is
    the smaller of the two tails, so that p or q near 1e-300 keeps its
    digits.  By _tail_root from _beta_start"""
    if side is None:
        # (compared on the smaller tail: p near 1 rounds, q doesn't)
        h = _betainc_pq(a, b, 0.5, 0.5)
        side = "x" if (h[0] >= p if p <= q else h[1] <= q) else "y"
    if side == "y":
        return 1 - _betaincinv1(b, a, q, p, "x")
    x = _beta_start(a, b, p, q)
    _dtail[0] = lambda x: _betainc_logdx(a, b, x)
    polish = lambda x: _beta_polish(a, b, x, p, q)
    try:
        if p <= q:
            return _tail_root(lambda x: _betainc_pq(a, b, x, 1 - x)[0], lambda x: _betainc_logtail(a, b, x, False), 1, p, x, 0.0, 0.5 + 1e-16, polish)
        return _tail_root(lambda x: _betainc_pq(a, b, x, 1 - x)[1], lambda x: _betainc_logtail(a, b, x, True), -1, q, x, 0.0, 0.5 + 1e-16, polish)
    except NotCovered:
        raise NotCovered("betaincinv: no convergence at a = %r, b = %r, p = %r" % (a, b, p)) from None


def _beta_small_shape(a, b, y, upper):
    """the x with I_x(a, b) = y, or (upper) 1 - I_x(a, b) = y, by _series_root: x itself where a <= 1 and x is at most
    1/2 and 1/b, or 1 - x, the root for (b, a) (DLMF 8.17.4), where b <= 1 and that is; else None.  The equation is
    a log x + log S = log(y (a + b)/b) + g, S = 1 + a sum_{k >= 1} (1 - b)_k x^k/(k! (a + k)) (DLMF 8.17.7),
    g = log(Gamma(1 + a) Gamma(1 + b)/Gamma(1 + a + b)), its first quotient formed in integers: for small a or b,
    I_x(a, b) rounds to one value on a wide stretch of x, and no residual y - I_x(a, b) finds the root there"""
    (an, ad), (bn, bd), (yn, yd) = a.as_integer_ratio(), b.as_integer_ratio(), y.as_integer_ratio()
    s = an * bd + bn * ad
    lower, rest = (yd - yn, yn) if upper else (yn, yd - yn)
    if a <= 1:
        x = _series_root(a, b, _log_quotient_over(lower * s, yd * bn * ad, a))
        if x is not None:
            return x
    if b <= 1:
        x = _series_root(b, a, _log_quotient_over(rest * s, yd * an * bd, b))
        if x is not None:
            return 1 - x
    return None


def _betaincinv_outer(a, b, y, upper):
    name = "betainccinv" if upper else "betaincinv"
    if _isnan(a) or _isnan(b) or _isnan(y):
        return _math.nan
    if isinstance(a, complex) or isinstance(b, complex) or isinstance(y, complex):
        raise NotCovered("%s: Sagebrush covers real arguments" % name)
    # (scipy's conventions: nan for a or b <= 0 or y outside [0, 1]; the ends y = 0 and y = 1 for a or b infinite
    # too, nan elsewhere there)
    if a <= 0 or b <= 0 or y < 0 or y > 1:
        return _math.nan
    p, q = (1 - y, y) if upper else (y, 1 - y)
    if p == 0:
        return 0.0
    if q == 0:
        return 1.0
    if a == _math.inf or b == _math.inf:
        return _math.nan
    if max(a, b) > _BETAINC_MAX:
        raise NotCovered("%s: Sagebrush covers a and b up to %g" % (name, _BETAINC_MAX))
    if a == b and p == q:
        # (the symmetric distribution's median, exactly: I_(1/2)(a, a) = 1/2, DLMF 8.17.4)
        return 0.5
    if a <= 1 or b <= 1:
        x = _beta_small_shape(float(a), float(b), float(y), upper)
        if x is not None:
            return x
        # (what is left is a tail proportional to the tiny shape parameter; both are scaled up to normal doubles)
        if a < _TINY_SHAPE:
            a, q = _TINY_SHAPE, q * (_TINY_SHAPE / a)
        elif b < _TINY_SHAPE:
            b, p = _TINY_SHAPE, p * (_TINY_SHAPE / b)
    # (where the root underflows: I_x(a, b) ~ x^a / (a B(a, b)) for small x)
    if p < 0.5:
        lx = (_math.log(p) + _math.log(a) + _betaln_pos(a, b)) / a
        if lx < -745.2:
            return 0.0
    return _betaincinv1(a, b, p, q)


def betaincinv(a, b, y):
    """the inverse of betainc in x: the x in [0, 1] with I_x(a, b) = y,
    a, b > 0, 0 <= y <= 1 (scipy's conventions: 0 at y = 0, 1 at y = 1, nan
    outside or at a, b <= 0 or infinite).  Newton's method on the log of the
    smaller tail in log x (_tail_root), on the side of 1/2 the root is on,
    from _beta_start, safeguarded by bisection; for a or b up to 1,
    _series_root where the root is in its reach; 0 where the root underflows.  NotCovered above a or b = 1e8.
    Largest error found against mpmath: see test/special.test.ts's tolerance"""
    return _elementwise(lambda a, b, y: _betaincinv_outer(a, b, y, False), a, b, y)


def betainccinv(a, b, y):
    """the inverse of betaincc in x: the x with 1 - I_x(a, b) = y, solved on
    1 - I itself where it is the smaller tail (see betaincinv)"""
    return _elementwise(lambda a, b, y: _betaincinv_outer(a, b, y, True), a, b, y)
