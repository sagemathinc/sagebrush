"""Distributions (design/rill.md §4): normal, uniform, exponential, binomial, Poisson, Student t and F.

What each returns, warns and refuses is R 4.5.3's (rill-tests/distributions/).  The arguments recycle to the
longest; the result takes its attributes from the first argument, in formal order, as long as the result; a missing
argument gives NA if any argument is NA, else NaN; and a NaN computed from arguments with no missing value is R's
"NaNs produced" warning, once per call.

The numerics, on Python's math module (each function says its formulas and errors): the normal density by its formula,
with z and its square in two doubles; the exponential functions by theirs, with rate x in two doubles; the normal tail
by exp(-x^2/2) times the Taylor series or, far out, the asymptotic series of the rest (DLMF 7.12.1); the normal
quantile by Wichura's AS 241 (PPND16), with one more step for a log probability, and by Newton's steps beyond its range; the binomial and Poisson probabilities
by Loader's saddle-point formulas, in doubles where a bound of a few ulps holds and otherwise in integers (their
section says how).  The runtime's special functions (lib/_special.py) import NumPy at load, so they are not used here.
"""

import functools
import itertools
import math

from .eval import PLAIN, NotSupported, RError
from .values import MISSING, NULL, RList, RVector
from . import mem
from ._distmath import _BITS

_FP = _BITS  # fraction bits of the fixed point, and of the logs returned here
INF = float("inf")
NAN = float("nan")
# (decimal expansions, each checked with mpmath to round to the right double)
LOG_SQRT_2PI = 0.918938533204672741780329736406  # log(sqrt(2 pi))
SQRT_2PI_INV = 0.398942280401432677939946059934  # 1 / sqrt(2 pi)
EXP_M512 = 4.3774910370530514541214727629e-223  # exp(-512)
LN2 = 0.693147180559945309417232121458


# ---------------------------------------------------------------- arguments

def _numeric(v, call):
    """An argument checked as numeric (logical, integer or double, not a factor); NULL and other values are R's
    error."""
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or \
            (cls is not None and "factor" in cls.data):
        raise RError("Non-numeric argument to mathematical function", call)
    return v


def _number(text):
    """A string read as a number, or None: decimal or hexadecimal (with a fraction and a binary exponent, 0x1p-1),
    Inf and NaN, spaces around (as.numeric)."""
    t = text.strip()
    if not t or "_" in t:
        return None
    try:
        if t.lower().lstrip("+-").startswith("0x"):
            return float.fromhex(t)
        return float(t)
    except OverflowError:
        # (a hexadecimal value past the doubles, 0x1p1024, is Inf, as R reads it)
        return -INF if t.startswith("-") else INF
    except ValueError:
        return None


def _flag(sess, call, v, name):
    """A logical flag as R reads it: its first element as an integer, nonzero being true. A number is truncated
    (0.4 is false); a string is read as a number first; NA, NaN, NULL, a list or an empty vector is NA, which is
    true; R's coercion warnings for a string that isn't a number, for a complex value's discarded imaginary part
    and for a value past the integer range."""
    if isinstance(v, RList) or v is NULL or (isinstance(v, RVector) and not v.data):
        return True
    if not isinstance(v, RVector):
        raise NotSupported("%s = of this kind of value" % name)
    e = v.data[0]
    if v.type == "complex" and e is not None:
        # (a complex flag is NA if either part is NaN, else its real part, with R's warning when the imaginary
        # part isn't zero)
        if e.real != e.real or e.imag != e.imag:
            return True
        if e.imag != 0:
            sess.warn("imaginary parts discarded in coercion", call)
        e = e.real
    if v.type == "character" and e is not None:
        e = _number(e)
        if e is None:
            sess.warn("NAs introduced by coercion", call)
            return True
    if e is None or e != e:
        return True
    if not -2147483648 < e < 2147483648:
        sess.warn("NAs introduced by coercion to integer range", call)
        return True
    return int(e) != 0


def _apply(sess, call, args, formals, flags, fn):
    """fn(*values, *flags) over the recycled numeric arguments named in formals (with their defaults)."""
    a = dict(args)
    rate = a.get("rate")
    if isinstance(rate, RVector) and rate.attrs and "class" in rate.attrs and "factor" in rate.attrs["class"].data:
        # (R 4.5.3 warns that '/' isn't meaningful for factors and returns as many NAs as the factor has elements, one for
        # an empty factor: test_2.R, dist2-43, dist2-44 and dist2-50)
        sess.warn(chr(0x2018) + "/" + chr(0x2019) + " not meaningful for factors",
                  PLAIN)
        # (only its length is kept here; its NA values are made inside the reservation below)
        a["rate"] = max(1, len(rate.data))
    srcs = [a[name] if isinstance(a.get(name), int) else _numeric(a[name], call) if name in a else None
            for name, _ in formals]
    fl = [_flag(sess, call, a[name], name) if name in a else default for name, default in flags]
    lens = [1 if v is None else v if isinstance(v, int) else len(v.data) for v in srcs]
    n = 0 if 0 in lens else max(lens)
    # (the attributes of the first argument as long as the result)
    attrs = None
    for k, v in zip(lens, srcs):
        if k == n:
            attrs = dict(v.attrs) if isinstance(v, RVector) and v.attrs else None
            break
    warn = False
    del _notes[:]
    # (the result and each argument's copy as floats, reserved before any is made)
    with mem.reserve(n, "double", *[(k, "double") for k in lens]):
        vals = [[d] if v is None else [None] * v if isinstance(v, int) else
                [None if e is None else float(e) for e in v.data] for v, (_, d) in zip(srcs, formals)]
        out = []
        for i in range(n):
            xs = [v[i % len(v)] for v in vals]
            # (a missing argument gives NA if any is NA, else NaN)
            if None in xs:
                out.append(None)
                continue
            if any(e != e for e in xs):
                out.append(NAN)
                continue
            r = fn(*xs, *fl)
            for note in _notes:
                sess.warn(note, call)
            del _notes[:]
            if r != r:
                warn = True
            out.append(r)
        if warn:
            sess.warn("NaNs produced", call)
        return RVector("double", out, attrs)


def _ln(x):
    """log as R's arithmetic gives it: -Inf at 0 (Python's math.log raises there)."""
    return math.log(x) if x > 0 else (-INF if x == 0 else NAN)


def _ln1p(x):
    """log1p as R's arithmetic gives it: -Inf at -1."""
    return math.log1p(x) if x > -1 else (-INF if x == -1 else NAN)


def _certain(below, lower, log_p):
    """A tail that is 0 or 1, or its log: below says that all the probability lies at or below the point."""
    p = 1.0 if below == lower else 0.0
    return _ln(p) if log_p else p


def _log1mexp(lp):
    """log(1 - exp(lp)) for lp <= 0, accurately at both ends: an error in expm1 is divided by |log(1 - exp(lp))|, one in
    exp by |log(1 - exp(lp))| (1 - exp(lp)) / exp(lp), and at lp = -log(2) both are log(2): there the switch, each side
    multiplying a relative error by at most 1 / log(2) = 1.44."""
    return _ln(-math.expm1(lp)) if lp > -LN2 else _ln1p(-math.exp(lp))


def _product(a, b):
    """a b for finite doubles as h + l, h the rounded product and l its error, exactly unless a b is subnormal or overflows.
    The significands are split into halves by Theorem 6 (Rounding Error, Exactly Rounded Operations) of Goldberg, What Every
    Computer Scientist Should Know About Floating-Point Arithmetic (1991), with m = 2^27 + 1; l is the sum of the halves' four
    products less h, in an order in which each partial sum is a double.  frexp keeps the split from overflowing."""
    ma, ea = math.frexp(a)
    mb, eb = math.frexp(b)
    t = 134217729.0 * ma
    ah = t - (t - ma)
    al = ma - ah
    t = 134217729.0 * mb
    bh = t - (t - mb)
    bl = mb - bh
    return a * b, math.ldexp(((ah * bh - ma * mb) + ah * bl + al * bh) + al * bl, ea + eb)


def _exp_minus(a, b):
    """exp(-a b) for a b >= 0.  Rounding a b first would multiply its error by the exponent, up to 745;
    with a b = h + l the factor exp(-l) is 1 - l, as |l| < 2^-43 where the result isn't 0.  Largest errors
    found against mpmath: 1.04 ulps, and 1.2 units of 2^-1074 below 2^-1022."""
    if a * b > 746.0:  # (exp(-746) < 2^-1075 rounds to 0)
        return 0.0
    h, l = _product(a, b)
    e = math.exp(-h)
    return e - e * l


# (exp(p) is a normal double, with all its digits, from p = log(2^-1022) = -708.396 on)
EXP_NORMAL = -708.0


def _far_exp(q, p):
    """q exp(p + 512) for p < EXP_NORMAL: c exp(p), or exp(p) / c, where exp(p) alone is subnormal or 0, with q = c exp(-512) or
    exp(-512) / c.  exp(p) = exp(-512) exp(p + 512) by DLMF 4.8.16, and once more below -1024, down to where every product with a
    double is 0; p + 512 is exact, as it is a multiple of p's last place and smaller.  The factors after q are at most 1, so a digit
    is lost only where the result is subnormal itself."""
    p += 512.0
    if p < -512.0:
        q *= EXP_M512
        p += 512.0
    return q * math.exp(p)


# ---------------------------------------------------------------- normal

# The scaled tail T(x) = P(Z > x) exp(x^2 / 2), x >= 0, is k times the integral of exp(-x t - t^2 / 2) over t > 0, with
# k = 1 / sqrt(2 pi), SQRT_2PI_INV. It falls from 1/2 to about k / x, and T' = x T - k.
# From _TAIL_SERIES on, DLMF 7.12.1 with _TERMS terms; the first one left out bounds the error: 23!! / 16^24 = 2^-57.8.
_TAIL_SERIES = 16.0
_TERMS = 12


@functools.lru_cache(maxsize=None)
def _tail_row(i):
    """T's Taylor coefficients t_n = T^(n)(c) / n! at c = i / 4: t_12 ... t_1, then t_0 and what rounding took from it.

    t_1 = c t_0 - k and (n + 1) t_(n+1) = c t_n + t_(n-1), the equation above differentiated n times. |T^(n)| / T falls with x
    (by the integral), so on |x - c| <= 1/8 the remainder is relatively largest at c = 0: k / 13!! / 8^13 / T = 2^-56.
    t_0 = Q(1/2, c^2 / 2) exp(c^2 / 2) / 2 (DLMF 8.4.6), in fixed point as all of the row."""
    from ._distmath import _BITS, _HALF, _LN2, _LOG_SQRT_2PI, _ONE, _exp, _gamma_tail, _log_complement
    if i:
        v, upper = _gamma_tail(_HALF, i * i, 32)
        m, e = _exp((v if upper else _log_complement(v)) - _LN2 + i * i * _ONE // 32)
        t = m >> -e
    else:
        t = _HALF
    m, e = _exp(-_LOG_SQRT_2PI)
    row = [t, i * t // 4 - (m >> -e)]
    for n in range(1, _TERMS):
        row.append((i * row[n] // 4 + row[n - 1]) // (n + 1))
    top = t / _ONE
    return [c / _ONE for c in row[:0:-1]], top, (t - int(top * 2.0**_BITS)) / _ONE


def _scaled_tail(x):
    """T(x) for x >= 0."""
    if x < _TAIL_SERIES:
        i = round(4.0 * x)
        row, top, low = _tail_row(i)
        # (exact: i / 4 is 0, or within a factor 2 of x)
        h = x - 0.25 * i
        s = 0.0
        for c in row:
            s = s * h + c
        return top + (s * h + low)
    # sum (-1)^m (2m-1)!! / x^(2m), from the inside out
    y = 1.0 / (x * x)
    s = 1.0
    for m in range(2 * _TERMS - 3, 0, -2):
        s = 1.0 - m * y * s
    return SQRT_2PI_INV / x * s


def _half_square(x):
    """x^2 / 2 for x >= 0 as p + e: p rounded, e what that took.

    x is split into halves of 26 bits, whose products are exact (Goldberg, "What every computer scientist should know about
    floating-point arithmetic", Theorem 6 and the text before it). e is left at 0 where a product could overflow; p is the
    nearest double to p + e there as everywhere. e grows with x (up to half an ulp of p), so it is small only where exp(-p)
    isn't 0."""
    p = x * (0.5 * x)
    if x > 1e150:
        return p, 0.0
    m = 134217729.0 * x
    hi = m - (m - x)
    lo = x - hi
    return p, (0.5 * hi * hi - p + hi * lo) + 0.5 * lo * lo


# (pnorm's log of a probability that rounds to 1 is -0, and +0 only from here on: R's last -0 is at
# z = 9.999999999999999e169, its first +0 at 1e170, both tails: rill-tests/distributions/test_6.R, d6-zero-pnorm)
Z_CERTAIN = 1e170


def _pnorm_std(x, lower, log_p):
    """P(Z <= x) of a standard normal Z, or P(Z > x) when not lower; its natural log when log_p.  |x| < Z_CERTAIN.

    The tail beyond |x| is Q = exp(-x^2 / 2) T(|x|) <= 1/2, and the other side is 1 - Q. In the log of Q both parts are negative,
    so nothing cancels; log1p multiplies Q's relative error by at most 1.44."""
    z = abs(x)
    p, e = _half_square(z)
    t = _scaled_tail(z)
    small = (x < 0) == lower
    if log_p and small:
        return -p + (math.log(t) - e)
    # exp(-p - e) = exp(-p) (1 - e): |e| is below 2^-43 where exp(-p) isn't 0. Where it is, Q is less than half the smallest
    # double, so 0; e can be large there and t - t e negative, which would make it -0.
    q = math.exp(-p)
    if q:
        q *= t - t * e
    if small:
        return q
    return math.log1p(-q) if log_p else 1.0 - q


def _half_z_squared(x, mu, sigma):
    """z^2 / 2 as h + c, z = (x - mu) / sd not rounded, for |z| <= 55: a relative error e in z would count z^2 e times in the
    density.  c is the small part, below 2^-40, and what is left out is below 2^-80."""
    # (x - mu = d + dl exactly: a + b = s + ((a - s) + b) for |a| >= |b|, Goldberg 1991, The Details, Rounding Error, at the
    # end of the proof of Theorem 6)
    a, b = (x, -mu) if abs(x) >= abs(mu) else (-mu, x)
    d = a + b
    dl = (a - d) + b
    # (scaled by a power of two so that sd is in [1/2, 1))
    s, e = math.frexp(sigma)
    d = math.ldexp(d, -e)
    dl = math.ldexp(dl, -e)
    # The remainder r = d - q s of the rounded quotient is a double: |q - d / s| <= ulp(q) / 2 gives |r| <= ulp(q) s / 2, d and
    # q s are multiples of ulp(q) ulp(s), and s < 2^53 ulp(s), so r is less than 2^52 of these units.  With q s = h + l
    # exactly (Theorem 6), d - h is exact by Goldberg's Theorem 11 (h is within a factor of 2 of d), so (d - h) - l is r.
    # Then z = q + (r + dl) / s
    q = d / s
    h, l = _product(q, s)
    g = (((d - h) - l) + dl) / s
    h, l = _product(q, q)
    return 0.5 * h, 0.5 * l + q * g


def dnorm(x, mu, sigma, log_):
    """exp(-z^2 / 2) / (sqrt(2 pi) sd), z = (x - mean) / sd (R's help page Normal), or its log.  The largest errors
    found against mpmath (rill-tests/sample-dist.py): 3.5 ulps for the density, 2.1 for the log at sd = 1.  At another sd the log
    can be near 0, its error then being that of a difference of larger terms."""
    # (sd = 0 is a point mass at the mean, sd = Inf a density of 0 everywhere, even at x = mean = Inf: test_9.R, d9-dnorm-edges)
    if sigma < 0:
        return NAN
    if sigma == INF:
        return -INF if log_ else 0.0
    if math.isinf(x) and x == mu:
        return NAN
    if sigma == 0:
        return INF if x == mu else -INF if log_ else 0.0
    if math.isinf(x) or math.isinf(mu):
        return -INF if log_ else 0.0
    d = x - mu
    # (past the doubles: halves of x and the mean, so that a large sd still gives its density: d9-dnorm-wide)
    z = (x / 2 - mu / 2) / sigma * 2 if math.isinf(d) else d / sigma
    if log_:
        # (the two terms without x are added first: d9-dnorm-log-order)
        return -(0.5 * z * z + (math.log(sigma) + LOG_SQRT_2PI))
    if abs(z) >= 55.0:
        # (z^2 / 2 > 1489 is past log(2^1075) + log(2^1074 / sqrt(2 pi)): 0 even for the smallest sd)
        return 0.0
    h, c = _half_z_squared(x / 2, mu / 2, sigma / 2) if math.isinf(d) else _half_z_squared(x, mu, sigma)
    # (exp(-h) = exp(512 j - h) exp(-512)^j keeps the exponential a normal double, 512 j - h being exact: the density is 0 only
    # where it rounds to 0 itself: d9-dnorm-deep, d9-dnorm-zero, d9-dnorm-end)
    j = 0 if h <= 700.0 else 1 if h <= 1200.0 else 2
    t = math.exp(512.0 * j - h)
    t -= t * c
    k = SQRT_2PI_INV / sigma
    if k == INF:
        # (sd < 2.3e-309: the density is finite away from the mean.  2^60 sd is exact: d9-dnorm-smallest-sd)
        r = SQRT_2PI_INV / (sigma * 2.0 ** 60) * t * 2.0 ** 60
    else:
        r = k * t
    for _ in range(j):
        r *= EXP_M512
    return r


def pnorm(x, mu, sigma, lower, log_p):
    if math.isinf(x) and mu == x:
        return NAN
    if sigma < 0:
        return NAN
    # (an infinite x or mean is certain either way, sd = Inf too, where the quotient would be Inf / Inf: test_7.R, d7-pnorm-*)
    if sigma == 0 or math.isinf(x) or math.isinf(mu):
        return _certain(x >= mu, lower, log_p)
    d = x - mu
    # (past the doubles: halves, as in dnorm: test_40.R, d40-pnorm-wide)
    z = (x / 2 - mu / 2) / sigma * 2 if math.isinf(d) else d / sigma
    if abs(z) >= Z_CERTAIN:
        return _certain(z > 0, lower, log_p)
    return _pnorm_std(z, lower, log_p)


def _as241(q, r):
    """Wichura's AS 241 (PPND16, Applied Statistics 37, 1988, 477-484; the constants compared with those in
    CPython 3.14.10's Lib/statistics.py; against mpmath the result is within 6.1e-16 relatively in the centre and 7.5e-16 in
    the tails, to r = 27): the central branch at q = p - 1/2 (r unused), or a tail branch at
    r = sqrt(-log(tail)) (q unused, None), the result for the lower tail's side."""
    if r is None:
        s = 0.180625 - q * q
        num = (((((((2509.0809287301226727 * s + 33430.575583588128105) * s + 67265.770927008700853) * s +
                   45921.953931549871457) * s + 13731.693765509461125) * s + 1971.5909503065514427) * s +
                133.14166789178437745) * s + 3.387132872796366608)
        den = (((((((5226.495278852854561 * s + 28729.085735721942674) * s + 39307.89580009271061) * s +
                   21213.794301586595867) * s + 5394.1960214247511077) * s + 687.1870074920579083) * s +
                42.313330701600911252) * s + 1.0)
        return q * num / den
    if r <= 5.0:
        s = r - 1.6
        num = (((((((7.7454501427834140764e-4 * s + 0.0227238449892691845833) * s + 0.24178072517745061177) * s +
                   1.27045825245236838258) * s + 3.64784832476320460504) * s + 5.7694972214606914055) * s +
                4.6303378461565452959) * s + 1.42343711074968357734)
        den = (((((((1.05075007164441684324e-9 * s + 5.475938084995344946e-4) * s + 0.0151986665636164571966) * s +
                   0.14810397642748007459) * s + 0.68976733498510000455) * s + 1.6763848301838038494) * s +
                2.05319162663775882187) * s + 1.0)
    else:
        s = r - 5.0
        num = (((((((2.01033439929228813265e-7 * s + 2.71155556874348757815e-5) * s + 0.0012426609473880784386) * s +
                   0.026532189526576123093) * s + 0.29656057182850489123) * s + 1.7848265399172913358) * s +
                5.4637849111641143699) * s + 6.6579046435011037772)
        den = (((((((2.04426310338993978564e-15 * s + 1.4215117583164458887e-7) * s + 1.8463183175100546818e-5) * s +
                   7.868691311456132591e-4) * s + 0.0148753612908506148525) * s + 0.13692988092273580531) * s +
                0.59983220655588793769) * s + 1.0)
    return num / den


def _qnorm_step(z, lp):
    """Newton's step from z towards the root of log P(Z > z) = lp; the slope is -k / T(z)."""
    p, e = _half_square(z)
    t = _scaled_tail(z)
    # (-lp - p is a difference of close numbers, exact next to the root far out)
    return z - ((-lp - p) + (math.log(t) - e)) * (-t / SQRT_2PI_INV)


def _qnorm_far(lp):
    """The z > 0 with log P(Z > z) = lp, for lp < -729.

    Newton's steps from sqrt(-2 lp), what the factor exp(-z^2 / 2) alone gives (DLMF 7.12.1). The start is too large by about
    log(z sqrt(2 pi)) / z, at most 0.12. The slope of log P(Z > z) is -k / T(z), about -z, and its second derivative about -1, so
    an error e becomes e^2 / (2 z): 1.9e-4, 5e-10, 3e-21."""
    # (2 sqrt(-lp / 2), since -2 lp can overflow)
    z = 2.0 * math.sqrt(-0.5 * lp)
    # (from here on the start is relatively within log(z sqrt(2 pi)) / (-2 lp) < 2^-59)
    if lp < -2.0**64:
        return z
    for _ in range(3):
        z = _qnorm_step(z, lp)
    return z


def _qnorm_tail(ltail):
    """The z >= 0 with log P(Z > z) = ltail, for exp(ltail) < 0.075."""
    # (AS 241's error passes 1e-14 by r = 30, against mpmath)
    r = math.sqrt(-ltail)
    return _as241(None, r) if r <= 27.0 else _qnorm_far(ltail)


# (log(2) - LN2 and sqrt(2 pi) - SQRT_2PI as doubles, checked with mpmath)
_LN2_REST = 2.3190468138462996e-17
SQRT_2PI = 2.5066282746310005024157652848
_SQRT_2PI_REST = -1.8328579980459167e-16
# (-1)^n / (2^n n! (2n + 1)) for n = 16 to 1: at z = 1 the next term is below 2^-70)
_CENTRE = [(-1) ** n / (2 ** n * math.factorial(n) * (2 * n + 1)) for n in range(16, 0, -1)]


def _qnorm_log(p, lower):
    """The standard normal quantile of a probability given by its natural log, -Inf < p < 0: z with log P(Z <= z) = p, or
    log P(Z > z) = p when not lower.  The largest error found against mpmath is 2.51 units in the last place, just below
    z = 1; no proven bound."""
    # q = e^p - 1/2 = (e^(p + log 2) - 1) / 2 is near 0 where z is, and must be good relative to its own size: s + e = p + log 2,
    # s rounded and e what that took (as in _half_z_squared), and expm1(s + e) = expm1(s) + e exp(s).  Next to -log 2 the sum s
    # is exact (Goldberg 1991, Theorem 11) and e is the rest of log 2: test_3.R, quant-13 and quant-14
    s = p + LN2
    e = ((p - s) + LN2 if p < -LN2 else (LN2 - s) + p) + _LN2_REST
    m = math.expm1(s)
    q, r = 0.5 * m, 0.5 * (e + e * m)
    below = q + r < 0
    if below:
        q, r = -q, -r
    z = _as241(q + r, None) if q <= 0.425 else INF
    if z < 1.0:
        # AS 241's rounding alone is up to 5 units.  With q sqrt(2 pi) = the integral of exp(-t^2 / 2) from 0 to z = z (1 + w)
        # (DLMF 7.6.1 at z / sqrt(2)), one step of Newton's rule; h - z is exact, as -0.15 < w <= 0, so only w's rounding is left
        h, l = _product(q, SQRT_2PI)
        l += q * _SQRT_2PI_REST + r * SQRT_2PI
        y, w = z * z, 0.0
        for c in _CENTRE:
            w = (w + c) * y
        z += ((h - z) + l - z * w) * math.exp(0.5 * y)
    else:
        ltail = p if below else _log1mexp(p)
        if z == INF:
            z = _qnorm_tail(ltail)
        if ltail >= -729.0:
            # (_qnorm_tail is AS 241 alone to -ltail = 27^2, up to 6 units off: one of the steps _qnorm_far takes)
            z = _qnorm_step(z, ltail)
    return -z if below == lower else z


def _qnorm_std(p, lower, log_p):
    """The standard normal quantile; p in range (boundaries handled by the caller)."""
    if log_p:
        return _qnorm_log(p, lower)
    q = (p - 0.5) if lower else (0.5 - p)
    if abs(q) <= 0.425:
        return _as241(q, None)
    # (the smaller tail's log.  log(1 - p), not log1p(-p): R 4.5.3's last bit in the tails, #16131.  It is only taken for p > 0.5,
    # where 1 - p is exact)
    z = _qnorm_tail(_ln(p) if p < 0.5 else _ln(1.0 - p))
    return -z if q < 0 else z


def qnorm(p, mu, sigma, lower, log_p):
    lo, hi = (-INF, 0.0) if log_p else (0.0, 1.0)
    if p < lo or p > hi:
        return NAN
    # (the boundaries, before sd is checked: the lower tail's 0 is -Inf, its 1 is Inf, whatever sd)
    at0 = p == (-INF if log_p else 0.0)
    at1 = p == (0.0 if log_p else 1.0)
    if at0 or at1:
        return -INF if at0 == lower else INF
    if sigma < 0:
        return NAN
    if sigma == 0:
        return mu
    # (For sd > 0, P(X <= q) = P(Z <= (q - mean) / sd), so q is the quantile when (q - mean) / sd = z, Z's quantile: solved for
    # q, mean + sd z.  That is two roundings, u |sd z| + u |q| at most to first order, u = 2^-53.  sd (mean / sd + z), the same
    # number, has a third, of mean / sd, which can also leave the doubles for a small sd: test_8.R, d8-qnorm-scale, fails with it)
    z = _qnorm_std(p, lower, log_p)
    d = sigma * z
    if math.isinf(d) and sigma != INF:
        # (|sd z| < 2^1025 wherever the sum is a double, as |mean| < 2^1024: a quarter of each is a double, exact at this size, and
        # the two roundings stay the same: test_40.R, d40-qnorm-far-mean.  An infinite mean is the sum, though the quarter of
        # |sd z| can be past the doubles too: d40-qnorm-infinite-mean-far)
        return mu if math.isinf(mu) else 4.0 * (mu / 4 + sigma / 4 * z)
    return mu + d


# ---------------------------------------------------------------- uniform

def dunif(x, a, b, log_):
    if b <= a:
        return NAN
    if not a <= x <= b:
        return -INF if log_ else 0.0
    w = b - a
    if w == INF and not math.isinf(a) and not math.isinf(b):
        # (a range past the doubles: its half isn't: test_40.R, d40-unif-wide)
        w = b / 2 - a / 2
        return -(math.log(w) + LN2) if log_ else 0.5 / w
    # (the log as -log(b - a): 1 / (b - a) overflows for a range below the smallest normal double)
    return -math.log(b - a) if log_ else 1.0 / (b - a)


def punif(x, a, b, lower, log_p):
    if b < a or math.isinf(a) or math.isinf(b):
        return NAN
    if b - a == INF:
        # (halves of all three have the same quotient: test_40.R, d40-unif-wide)
        x, a, b = x / 2, a / 2, b / 2
    if x >= b:
        p = 1.0
    elif x <= a:
        p = 0.0
    else:
        p = (x - a) / (b - a)
    if lower:
        return _ln(p) if log_p else p
    # (P(X > x) is the integral of the density 1 / (b - a) from x to b, so (b - x) / (b - a): three roundings, a relative error of
    # at most 3 u to first order, u = 2^-53, for every x.  1 - p is the same number, but p's own error of up to 3 u p is then
    # relative to 1 - p, without a bound as x nears b: dist-inexact/test_1.R, r-matched-punif-112, and test_8.R, d8-punif-upper,
    # fail with it)
    u = (b - x) / (b - a) if a < x < b else 1.0 - p
    return _ln(u) if log_p else u


def qunif(p, a, b, lower, log_p):
    """The point that has the share p of [a, b] below it, a + p (b - a), or above it, b - p (b - a): what the density
    1 / (b - a) of R's help page Uniform integrates to, solved from either end."""
    if (p > 0 if log_p else not 0 <= p <= 1) or b < a or math.isinf(a) or math.isinf(b):
        return NAN
    if a == b:
        return a
    w = b - a
    if w == INF:
        # (halves of the ends stay in the doubles, and so does twice a point between them: test_11.R, d11-qunif-wide)
        return 2.0 * qunif(p, a / 2, b / 2, lower, log_p)
    # The share is measured from the end where it is at most 1/2: 1 - p is exact for p >= 1/2 (Goldberg 1991, Theorem 11),
    # 1 - exp(p) is -expm1(p).  The rounding of w and of the product then counts at most half as much as from the other end,
    # p = 1 gives the end itself, and no result leaves [a, b]: a share of 1/2 can't pass the other end by rounding
    # (d11-qunif-ends, d11-qunif-halves, d11-qunif-near-zero)
    if log_p:
        if p > -LN2:
            lower = not lower
            p = -math.expm1(p)
        elif p < EXP_NORMAL:
            # (w can be up to 2^1024: test_14.R, d14-qunif-far)
            d = _far_exp(EXP_M512 * w, p)
            return a + d if lower else b - d + 0.0
        else:
            p = math.exp(p)
    elif p > 0.5:
        lower = not lower
        p = 1.0 - p
    if p == 0.5:
        # (the same point from either end: taken from the lower one, so that both tails round alike: test_40.R, d40-qunif-half)
        lower = True
    # (+ 0.0: an upper end of 0 is reached as +0 where it is given as -0 too, and a lower one as it is given:
    # test_41.R, d41-qunif-zero-ends)
    return a + p * w if lower else b - p * w + 0.0


# ---------------------------------------------------------------- exponential

# The density rate exp(-rate x) for x >= 0 (R's help page Exponential) and its integral.  rate = 0 and rate = Inf are taken as
# limits, a negative rate is NaN, and so is rate = -0, though not rate = -Inf: test_7.R, d7-exp-*, test_2.R, dist2-22 and dist2-37
# to dist2-42.

def _bad_rate(rate):
    return rate < 0 and rate != -INF or rate == 0 and math.copysign(1.0, rate) < 0


# (bits for log(rate) - rate x next to 0: _log_rate_less)
_LOG_RATE_BITS = 320


@functools.lru_cache(maxsize=64)
def _log_rate(rate):
    """log(rate) with _LOG_RATE_BITS fraction bits, and as the sum of two doubles."""
    from ._distmath import _log_ratio
    one = 1 << _LOG_RATE_BITS
    exact = _log_ratio(*rate.as_integer_ratio(), _LOG_RATE_BITS)
    top = exact / one
    n, d = top.as_integer_ratio()
    return exact, top, (exact - n * (one // d)) / one


def _log_rate_less(rate, x, u):
    """log(rate) - rate x where rate x is within a factor of 2 of u, the double of log(rate) > 0, and can cancel most of it.  The
    subtraction of the leading doubles is exact (Goldberg 1991, Theorem 11).

    Three stages, as each costs more than the last (test_14.R, d14-dexp-log*).  From u / 4 on u's own error, half a last place and a
    little, is at most 2.1 of the result's.  Below it log(rate) is taken as two doubles, good to 2^-105 u, which serves to 2^-50 u.
    Closer still, all is done in _LOG_RATE_BITS.  The smallest difference found is of the size of 2 (rate - 1)^3, for rate = 1 + 2^-52
    2^-156 (there x, a double, can match the first two terms of log(rate) / rate): 160 bits are left for it."""
    h, l = _product(rate, x)
    d = (u - h) - l
    if abs(d) >= 0.25 * u:
        return d
    exact, top, low = _log_rate(rate)
    d = (top - h) + (low - l)
    if abs(d) >= 2.0 ** -50 * u:
        return d
    (n, m), (n1, m1) = rate.as_integer_ratio(), x.as_integer_ratio()
    return (exact - (n * n1 << _LOG_RATE_BITS) // (m * m1)) / (1 << _LOG_RATE_BITS)


def dexp(x, rate, log_):
    """The largest error found against mpmath (rill-tests/sample-dist.py) is 2.0 ulps, for rates of 1e-3 to 1e3 and rate x to 650, and
    3.6 for a large rate and rate x past 700; of its log 2.6, for any rate, also next to 1 and next to rate x = log(rate)."""
    if _bad_rate(rate) or math.isinf(rate) or rate == 0 and x == INF:
        return NAN
    if x < 0 or rate == 0 or x == INF:
        return -INF if log_ else 0.0
    if log_:
        u, y = math.log(rate), rate * x
        return _log_rate_less(rate, x, u) if 0.5 * u < y < 2.0 * u else u - y
    y = rate * x
    if y > 1500.0:
        # (rate exp(-y) < 2^1024 exp(-1500) < 2^-1075; it also keeps y's error in the doubles: test_14.R, d14-dexp-overflow)
        return 0.0
    if y > -EXP_NORMAL:
        # (a large rate brings exp(-rate x) back: test_14.R, d14-dexp-far; h + l as in _exp_minus)
        h, l = _product(rate, x)
        d = _far_exp(rate * EXP_M512, -h)
        return d - d * l
    return rate * _exp_minus(rate, x)


def pexp(x, rate, lower, log_p):
    """1 - exp(-rate x), by expm1, or the upper tail exp(-rate x).  Largest errors found against mpmath
    (rill-tests/sample-dist.py): 1.4 and 1.1 ulps, 2.3 for the log of the lower tail."""
    if _bad_rate(rate) or rate == 0 and x == INF:
        return NAN
    if x <= 0:
        return _certain(False, lower, log_p)
    y = rate * x
    if y == -INF:
        # (rate = -Inf: the formulas' values, 1 - Inf and Inf: test_2.R, dist2-39 and dist2-42)
        return INF if not lower else NAN if log_p else -INF
    if log_p and lower and y < 2.0 ** -1022 and rate:
        # (rate x is subnormal or 0, though its log isn't out of reach.  log(1 - exp(-y)) = log(y) - y / 2 + ... (DLMF 4.6.1), and
        # y = m 2^e with m from the two significands, rounded once: test_40.R, d40-pexp-tiny)
        (m, e), (m1, e1) = math.frexp(rate), math.frexp(x)
        return math.log(m * m1) + (e + e1) * LN2
    if log_p:
        # (-0 for a lower tail that rounds to 1: test_6.R, d6-zero-punif-pexp)
        # (expm1 up to y = log(2), then log1p, as in _log1mexp, but with the exact product in the exponent)
        return -y if not lower else _ln(-math.expm1(-y)) if y < LN2 else _ln1p(-_exp_minus(rate, x))
    if lower:
        return -math.expm1(-y)
    return _exp_minus(rate, x)


def qexp(p, rate, lower, log_p):
    """-log(upper tail) / rate, the upper tail's log taken from p without forming 1 - p.  Largest errors
    found against mpmath (rill-tests/sample-dist.py): 1.5 ulps, 1.9 from a lower log."""
    if _bad_rate(rate) or (p > 0 if log_p else not 0 <= p <= 1):
        return NAN
    if p == (-INF if log_p else 0.0) if lower else p == (0.0 if log_p else 1.0):
        return 0.0
    if rate == 0:
        # (the limit: the upper tail is less than 1 here)
        return INF
    if log_p:
        if lower and p < EXP_NORMAL:
            # (-log(1 - y) = y + y^2 / 2 + ... (DLMF 4.6.1), y = exp(p) to far below a double's last place, and a small rate
            # brings it back: test_14.R, d14-qexp-*, dist-inexact/test_1.R, r-matched-qexp-35)
            return _far_exp(EXP_M512 / rate, p)
        e = -_log1mexp(p) if lower else -p
    else:
        e = -_ln1p(-p) if lower else -_ln(p)
    return e / rate


# ---------------------------------------------------------------- binomial and Poisson
# Probabilities: C. Loader, "Fast and Accurate Computation of Binomial Probabilities" (2000; the 2002 copy on R's site),
# equations 3 to 7.  A binomial mass is
#   sqrt(n / (2 pi x (n - x))) exp(d(n) - d(x) - d(n - x) - n p D0(x / (n p)) - n q D0((n - x) / (n q)))
# and a Poisson one exp(-d(x) - lam D0(x / lam)) / sqrt(2 pi x), with d(n) the error of Stirling's formula for log(n!)
# and D0(e) = e log(e) + 1 - e (the paper's saddle-point expansion and deviance).  They are evaluated in fixed-point
# integers from the exact ratios of the doubles given, so the deviance's cancellation costs nothing and 1 - p isn't
# rounded: a result is within an ulp of the exact one.  dbinom and dpois take the same equations in doubles first
# (_binom_mass, _pois_mass) and the integers where those can't promise a few ulps.
#
# Tails: from x outward, past the mean, a tail is mass(x) (1 + r1 (1 + r2 (1 + ...))) with r the ratios of successive
# masses.  Where that is too long, the same factor is an integral (from the beta and gamma integrals for the tails,
# DLMF 8.17.5 and 8.4.10, with the variable measured from the end of the range):
#   binomial X >= x:  x     int_0^1   (1 - v)^(x - 1) (1 + v p / q)^(n - x) dv
#   Poisson  X >= x:  x     int_0^1   (1 - v)^(x - 1) exp(lam v) dv
#   Poisson  X <= x:  lam   int_0^oo  (1 + v)^x exp(-lam v) dv
# The integrands are exp(-h) with h convex, h(0) = 0, so the integral is cut where h passes 48 and taken by one
# Gauss-Legendre rule, whatever the size.  A binomial X <= x is n - x or more failures.

_notes = []  # warnings a kernel raises for one element, given by _apply in order

# (the distance from an integer that dbinom's x and size, pbinom's size and dpois's x may have, relative to |x| above 1:
# at 1, R's switch is between 1.0000000009999999, accepted, and 1.0000000010000001, refused; it is as tight at 0, 2, 10,
# ..., 1e8: rill-tests/distributions/test_5.R, d5-integer-*)
INTEGER_TOL = 1e-9
# (added to pbinom's and ppois's q before its floor: 0.99999990000000005 counts as 1, 0.99999989999999994 doesn't,
# and the distance stays 1e-7 at q = 1e8: test_5.R, d5-floor-*)
FLOOR_FUZZ = 1e-7

# How far qbinom and qpois let p pass a value of the distribution function (test_5.R, d5-fuzz-* and d5-top-*).  With
# e = 2^-52, R takes the first x with P(X <= x) >= p (1 - 8e), or with P(X > x) < p (1 + 8e) for an upper tail; for log
# probabilities the allowance is 2e.  Of the multiples of e / 4, only 7.75 to 8.25, and 1.75 to 2.25, explain 10,551
# decisions of R 4.5.3 at random parameters (for an upper log tail <= with 0.75e to 1.25e does too, but not
# d5-fuzz-log-upper-strict).  An upper p has no allowance when 1 - p is 32e = 64 * 2^-53 or less
# (65 * 2^-53 has it).
Q_FUZZ = 8 * 2.0 ** -52
Q_FUZZ_LOG = 2 * 2.0 ** -52
Q_FUZZ_TOP = 32 * 2.0 ** -52
# At 1,223 steps of the two quantiles, bisected in R to neighbouring doubles of p, these and the strictness given are right for
# all 98,459 doubles within 40 of a step once R's own pbinom or ppois value stands for the probability; 7.5 or 8.5, 1.5 or
# 2.5, 31.5 or 32.5, or the other strictness, are not.  With the exact probability, as here, a step can lie some doubles away from R's.
# (what the comparison does to the other tail near p = 1: _target.  A quantile 0 is +0 for every p; R 4.5.3 gives -0 for some,
# which 1 / x or sprintf("%g") shows and print doesn't: design/rill.md section 14)

# (a tail's series stops at a term below 2^-80 of its first, so what is left is below 2^-70 of the sum: terms fall
# faster than a normal density's there, and _SUM_TERMS keeps the standard deviation below about 200)
_SUM_STOP = 80
# (terms summed before the integral is taken instead: about the time the integral takes, measured in CPython 3.14)
_SUM_TERMS = 2000
# (the integral's cut: exp(-48) < 2^-69 of the integrand's top is dropped; the search accepts a cut between 48 and 72)
_CUT = 48
_CUT_MAX = 72
# (Gauss-Legendre points: the rule's error for exp(-c v) on [0, 1] is c^(2m) (m!)^4 / ((2m + 1) (2m)!^3), DLMF 3.5.19
# for the interval [0, 1]: 4e-28 of the integral at c = 72 and m = 48; exp(-72 v^2) comes out within 1e-35)
_NODES = 48


@functools.lru_cache(maxsize=8)
def _ln2(bits):
    """log(2) with this many fraction bits: 2 atanh(1/3)."""
    total, power, j = 0, (2 << bits) // 3, 1
    while power:
        total += power // j
        power //= 9
        j += 2
    return total


def _ln_ratio(n, d, bits):
    """log(n / d) of positive integers, with this many fraction bits: a power of 2 taken out, then 2 atanh."""
    k = n.bit_length() - d.bit_length()
    if k > 0:
        d <<= k
    else:
        n <<= -k
    # (1/2 < n/d < 2: brought within [5/7, 10/7], where |z| <= 0.177)
    if 7 * n < 5 * d:
        n <<= 1
        k -= 1
    elif 7 * n > 10 * d:
        d <<= 1
        k += 1
    z = ((n - d) << bits) // (n + d)
    z2 = (z * z) >> bits
    total, j = 0, 1
    # (z rounds towards -oo, so a negative one's powers end at -1, not 0)
    while z not in (0, -1):
        total += z // j
        z = (z * z2) >> bits
        j += 2
    return k * _ln2(bits) + 2 * total


@functools.lru_cache(maxsize=1024)
def _stirling_error(n):
    """log(n!) - log(sqrt(2 pi n) (n / e)^n), n >= 1, with _FP fraction bits (Loader's delta): from n! itself, or by
    _distmath's series, DLMF 5.11.1, from where that reaches _FP bits."""
    from ._distmath import _LOG_SQRT_2PI, _stirling
    least, series = _stirling(_FP)
    if n < least:
        return (_ln_ratio(math.factorial(n), 1, _FP) - (2 * n + 1) * _ln_ratio(n, 1, _FP) // 2 + (n << _FP)
                - _LOG_SQRT_2PI)
    total = 0
    for c in series:
        total = c + total // (n * n)
    return total // n


def _half_ln_2pi(n, d):
    """log(2 pi n / d) / 2 with _FP fraction bits."""
    from ._distmath import _LOG_SQRT_2PI
    return _LOG_SQRT_2PI + _ln_ratio(n, d, _FP) // 2


def _binom_log(x, n, a, b):
    """log P(X = x) with _FP fraction bits, for x of n with p = a / (a + b), 0 <= x <= n (Loader's formula)."""
    # (bits enough that n times a logarithm's error is still far below an ulp)
    bits = _FP + n.bit_length()
    if x in (0, n):
        return (n * _ln_ratio(a if x else b, a + b, bits)) >> (bits - _FP)
    deviance = x * _ln_ratio(x * (a + b), n * a, bits) + (n - x) * _ln_ratio((n - x) * (a + b), n * b, bits)
    return (_stirling_error(n) - _stirling_error(x) - _stirling_error(n - x) - _half_ln_2pi(x * (n - x), n)
            - (deviance >> (bits - _FP)))


def _pois_log(x, a, b):
    """log P(X = x) with _FP fraction bits, for the mean a / b (Loader's formula)."""
    if x == 0:
        return -(a << _FP) // b
    bits = _FP + max(x.bit_length(), a.bit_length() - b.bit_length())
    deviance = x * _ln_ratio(x * b, a, bits) + (a << bits) // b - (x << bits)
    return -_stirling_error(x) - _half_ln_2pi(x, 1) - (deviance >> (bits - _FP))


@functools.lru_cache(maxsize=None)
def _gauss_legendre():
    """The points and weights on [0, 1] of the _NODES-point Gauss-Legendre rule, with _FP fraction bits: Newton's
    method on the Legendre polynomial by its recurrence (DLMF 18.9.1), the weights 2 / ((1 - x^2) P'(x)^2) (Abramowitz
    and Stegun 25.4.29)."""
    one, m, out = 1 << _FP, _NODES, []
    for i in range(1, m + 1):
        x = int(math.cos(math.pi * (i - 0.25) / (m + 0.5)) * 2.0 ** 53) << (_FP - 53)
        # (a guess good to 1e-4 or so: quadratic convergence passes 160 bits in six steps, near x = 1 too)
        for _ in range(6):
            p0, p1 = one, x
            for k in range(2, m + 1):
                p0, p1 = p1, ((2 * k - 1) * ((x * p1) >> _FP) - (k - 1) * p0) // k
            slope = (m * (((x * p1) >> _FP) - p0) << _FP) // (((x * x) >> _FP) - one)
            x -= (p1 << _FP) // slope
        # (x and the weight taken from [-1, 1] to [0, 1])
        out.append(((one + x) // 2, (one << (3 * _FP)) // ((one - ((x * x) >> _FP)) * slope * slope)))
    return out


def _integral(h, bits):
    """The integral of exp(-h(v)) from 0, for h convex, about 0 at 0 and past _CUT before v = 1; v and h have this
    many fraction bits, and so does the result."""
    from ._distmath import _exp
    # (the cut's power of 2, by bisection; then the cut within it)
    small, big = bits, 0
    while small - big > 1:
        mid = (small + big) // 2
        if h(1 << (bits - mid)) < _CUT << bits:
            small = mid
        else:
            big = mid
    lo, hi = 1 << (bits - small), 1 << (bits - big)
    while hi - lo > 1:
        cut = (lo + hi) // 2
        at = h(cut)
        if at < _CUT << bits:
            lo = cut
        elif at > _CUT_MAX << bits:
            hi = cut
        else:
            break
    total = 0
    for u, w in _gauss_legendre():
        m, k = _exp(-h((cut * u) >> _FP) >> (bits - _FP))
        total += (w * m << 8) >> (_FP - k)
    return (cut * total) >> (_FP + 8)


def _series(ratio):
    """1 + r1 (1 + r2 (1 + ...)) with _FP fraction bits, r_j = n / d for (n, d) from ratio; None if too long."""
    term = total = 1 << _FP
    for n, d in itertools.islice(ratio, _SUM_TERMS):
        term = term * n // d
        total += term
        if term >> (_FP - _SUM_STOP) == 0:
            return total
    return None


def _binom_upper(x, n, a, b):
    """log P(X >= x) with _FP fraction bits, for x >= 1 above the mean n a / (a + b)."""
    mass = _binom_log(x, n, a, b)
    factor = _series(((n - j) * a, (j + 1) * b) for j in range(x, n + 1))
    if factor is None:
        bits = _FP + n.bit_length()
        one = 1 << bits
        factor = x * _integral(lambda v: -(x - 1) * _ln_ratio(one - v, one, bits)
                               - (n - x) * _ln_ratio(one + v * a // b, one, bits), bits) >> (bits - _FP)
    return mass + _ln_ratio(factor, 1 << _FP, _FP)


@functools.lru_cache(maxsize=1024)
def _binom_tail(k, n, a, b):
    """The tail of 0 <= k < n away from the mean: (its log, whether it is P(X > k)); the other
    tail is P(X <= k)."""
    # (k + 1 past the mean, P(X > k); if not, n - k failures are past theirs)
    if (k + 1) * (a + b) > n * a:
        return _binom_upper(k + 1, n, a, b), True
    return _binom_upper(n - k, n, b, a), False


@functools.lru_cache(maxsize=1024)
def _pois_tail(k, a, b):
    """The same of the Poisson distribution with mean a / b, k >= 0."""
    upper = (k + 1) * b > a
    x = k + 1 if upper else k
    mass = _pois_log(x, a, b)
    factor = _series(((a, (j + 1) * b) for j in itertools.count(x)) if upper else
                     ((j * b, a) for j in range(x, -1, -1)))
    if factor is None:
        bits = _FP + max(x.bit_length(), a.bit_length() - b.bit_length())
        one = 1 << bits
        if upper:
            integral = x * _integral(lambda v: -(x - 1) * _ln_ratio(one - v, one, bits) - v * a // b, bits)
        else:
            integral = a * _integral(lambda v: v * a // b - x * _ln_ratio(one + v, one, bits), bits) // b
        factor = integral >> (bits - _FP)
    return mass + _ln_ratio(factor, 1 << _FP, _FP), upper


def _whole(x):
    """Whether x counts as an integer (INTEGER_TOL)."""
    return x % 1.0 == 0 or math.isinf(x) or abs(x - round(x)) <= INTEGER_TOL * max(1.0, abs(x))


def _odds(p):
    """p as the integers a, b with p = a / (a + b) exactly."""
    a, d = p.as_integer_ratio()
    return a, d - a


# The masses in doubles, u = 2^-53.  Each function gives None where its bound doesn't hold, and the integers are used.
#
# Small: a coefficient that is a double exactly (C(n, x) for n <= 56, x! for x <= 22) and powers.  pow, exp and log are
# assumed good to an ulp, 2u; 1 - p's rounding, d, enters as (1 + d)^(n - x), corrected in the exponent.
# Otherwise Loader's product, with b = n p / x and c = n q / (n - x):
#   sqrt(n / (2 pi x (n - x))) exp(d(n) - d(x) - d(n - x)) b^x c^(n - x),    lam / x: exp(x - lam) b^x / ...
# In (5) and (6) the terms 1 - e of D0 add to 0, which leaves these powers.  b and c are ratios of integers rounded once,
# and that rounding, found exactly from the integers, goes in the exponent too.  b^x is about exp(n p - x), so this needs
# |x - n p| <= _FAR.
# Farther than that but relatively near (|v| <= 2^-5, v = (x - n p) / (x + n p), and v' of the failures) D is taken by the
# paper's series: its leading terms add to 2 n (x - n p)^2 / ((x + n p) (n - x + n q)), one ratio of integers, for exp;
# what is left, 2 x v^3 (1/3 + v^2/5 + ...) and the failures' term, may add to 1/8 in absolute values.  (Poisson:
# (x - lam)^2 / (x + lam).)  In both, the small terms and the roundings z multiply sqrt(...) as 1 + expm1(z).
#
# Bounds, counting 2u for pow, exp or log and u for a rounding.  Small: two functions, four products or sums at most: 8u.
# The square root of a ratio rounded once: 1.5u.  Then z: Stirling's errors are at most 0.17, and 0.09 for n > 56; x and
# n - x times a rounding at most n u <= 1/4 for n <= 2^51 (where the integers take over); the series' rest at most 1/8 with
# 9u of its own size.  So |z| < 1/2 and its error is below 1.2u, and 1 + expm1(z) >= 0.6 has at most 2u |z| + 1.2u from
# these and u from the sum: 4.5u.  Two powers, or a power and exp, 4u, and two products, 2u, make 12u; the series has one
# exp and one product instead: 9u.  So a mass is within 12 ulps always.  Against mpmath the worst of 3.6 million random ones
# is 4.2 ulps, the mean 0.3 to 0.6, and at most 1.3 % are past 2 ulps for any range of sizes.  log(mass) divides the error
# by |log(mass)| >= log(2) (0 < x < n, or x > 0): 20 ulps at worst, 3 seen.
# A mass below 1e-290 is left to the integers, so nothing on the way is subnormal.
_FAR = 600.0
# (1 / (2 pi) as a ratio of integers, rounded to 2^-65)
_RATIO_2PI = (2935890503282001226, 1 << 64)
_FACTORIALS = [float(math.factorial(k)) for k in range(23)]
_LEAST = 1e-290
# (a p or lambda below this has a denominator near or past the largest double)
_TINY = 1e-200


@functools.lru_cache(maxsize=1)
def _stirling_table():
    """Loader's delta(n) as doubles for n = 0 (unused) to 56."""
    return [0.0] + [_stirling_error(n) / (1 << _FP) for n in range(1, 57)]


def _delta(n):
    """Loader's delta(n) as a double, n >= 1: his series to n^-7 from n = 57 on, where the next term, 1 / (1188 n^9), is
    below 2^-62."""
    if n <= 56:
        return _stirling_table()[n]
    r = 1.0 / n
    s = r * r
    return r * (1 / 12 - s * (1 / 360 - s * (1 / 1260 - s / 1680)))


def _excess(v):
    """1/3 + v^2/5 + v^4/7 + ..., for |v| <= 2^-5: the first term left out, v^12 / 15, is below 2^-63."""
    y = v * v
    return 1 / 3 + y * (1 / 5 + y * (1 / 7 + y * (1 / 9 + y * (1 / 11 + y / 13))))


def _rounded_ratio(n, d):
    """n / d of integers as a double, and the relative error that rounding made: (r, n / (d r) - 1)."""
    r = n / d
    a, b = r.as_integer_ratio()
    a *= d
    return r, (n * b - a) / a


def _binom_mass(x, n, p):
    """P(X = x) in doubles, 0 <= x <= n and 0 < p < 1, or None."""
    if p < _TINY:
        return None
    m = n - x
    q = 1.0 - p
    # (1 - p is q (1 + lost): 1 - q is exact for q >= 1/2, and for q < 1/2 so is q)
    lost = ((1.0 - q) - p) / q
    if n <= 56:
        value = math.comb(n, x) * p ** x * q ** m
        value += value * m * lost
    elif n > 2 ** 51:
        return None
    elif not x:
        value = q ** n
        value += value * math.expm1(n * lost)
    elif not m:
        value = p ** n
    else:
        front = math.sqrt(n * _RATIO_2PI[0] / (x * m * _RATIO_2PI[1]))
        delta = _delta(n) - _delta(x) - _delta(m)
        a, d = p.as_integer_ratio()
        mean, whole = n * a, x * d
        t = whole - mean
        if abs(t) <= _FAR * d:
            b, eb = _rounded_ratio(mean, whole)
            c, ec = _rounded_ratio(n * (d - a), m * d)
            b **= x
            c **= m
            if b < _LEAST or c < _LEAST:
                return None
            value = (front + front * math.expm1(delta + x * eb + m * ec)) * b * c
        else:
            up, down = whole + mean, m * d + n * (d - a)
            v, w = t / up, -t / down
            if abs(v) > 0.03125 or abs(w) > 0.03125:
                return None
            r, s = 2.0 * x * v * v * v * _excess(v), 2.0 * m * w * w * w * _excess(w)
            # (v and w, so r and s, have opposite signs)
            if abs(r - s) > 0.125:
                return None
            lead, e = _rounded_ratio(2 * n * t * t, up * down)
            if lead > 700.0:
                return None
            value = (front + front * math.expm1(delta - (r + s) - lead * e)) * math.exp(-lead)
    return value if value > _LEAST else None


def _pois_mass(x, lam):
    """P(X = x) in doubles, x >= 1 and lam > 0, or None."""
    if x <= 22:
        if not _TINY < lam < _FAR:
            return None
        value = lam ** x * math.exp(-lam) / _FACTORIALS[x]
    elif x > 2 ** 51 or lam < _TINY:
        return None
    else:
        front = math.sqrt(_RATIO_2PI[0] / (x * _RATIO_2PI[1]))
        a, d = lam.as_integer_ratio()
        whole = x * d
        t = whole - a
        if abs(t) <= _FAR * d:
            b, eb = _rounded_ratio(a, whole)
            b **= x
            if b < _LEAST:
                return None
            away, e = _rounded_ratio(t, d) if t else (0.0, 0.0)
            value = (front + front * math.expm1(away * e - _delta(x) + x * eb)) * b * math.exp(away)
        else:
            up = whole + a
            v = t / up
            if abs(v) > 0.03125:
                return None
            rest = 2.0 * x * v * v * v * _excess(v)
            if abs(rest) > 0.125:
                return None
            lead, e = _rounded_ratio(t * t, up * d)
            if lead > 700.0:
                return None
            value = (front + front * math.expm1(-_delta(x) - rest - lead * e)) * math.exp(-lead)
    return value if value > _LEAST else None


def _mass(log_value, log_):
    from ._distmath import _exp_float, _to_float
    return _to_float(log_value) if log_ else _exp_float(log_value)


def _in01(p, log_p):
    return p <= 0 if log_p else 0 <= p <= 1


def _at01(p, lower, log_p):
    """A boundary probability's side: 0 for the bottom of the support, 1 for the top, None for neither."""
    at0, at1 = p == (-INF if log_p else 0.0), p == (0.0 if log_p else 1.0)
    return None if not (at0 or at1) else (0 if at0 == lower else 1)


def _target(p, lower, log_p, binom):
    """What the distribution function must reach at the quantile of p: (the log of the smaller of the two tails' probabilities
    there, whether that is the upper tail, the log of the other one, the limit itself), the logs with _FP fraction bits.  The
    limit is (n, d, counts): with P the tail p is given for, or its log when log_p, R's double for P is p or more, after the
    allowance, when P > n / d, and at n / d itself when counts.  _reached compares with it.  binom: for qbinom, not qpois."""
    from ._distmath import _div, _exp, _log_complement, _log_ratio
    scale = 1
    if log_p:
        if p < -(2.0 ** 1000):
            # (the allowance and the neighbour can pass the largest double: 2^-64 p has the same last places, and the limit below is
            # an integer ratio: quant/test_3.R, quant-21 and quant-22)
            p, scale = p * 2.0 ** -64, 1 << 64
        p *= 1 + Q_FUZZ_LOG if lower else 1 - Q_FUZZ_LOG
    elif lower:
        p *= 1 - Q_FUZZ
    elif 1 - p > Q_FUZZ_TOP:
        p *= 1 + Q_FUZZ
    # R compares doubles: a value at least p after rounding is one past the midpoint of p and the double below it, and the
    # midpoint itself goes to the even one of the two, by p's multiple of its own spacing.  That is a derivation, rounding to
    # nearest even.  R follows it at all 5,521 midpoints tried (one trial, T the other tail from 1/4 to 1/2) where its own
    # pbinom gives T exactly, and at all 15,026 of 24,000 (sizes 1 to 6, both tails, p < 3/4) where its own pbinom of that tail
    # is the even neighbour (d7-tie-midpoint, d13-tie-*).  At the other 8,974 its tail is an ulp or so off: R's answer is this
    # one's at 2,289 and the one that never counts a midpoint at 4,503 (d13-tie-inexact), but no property of the arguments
    # marks them; over all 24,000 it is 17,315 against 11,956.
    # Next to 2^-1074 it is the same rule (d7-subnormal-p).  R's own binomial tails are farther off there
    # (pbinom(1, 2, sqrt(1.3) * 2^-537, FALSE) is 2 * 2^-1074), and a tail of exactly 2^-1075 goes either way: sizes 5 and 215
    # up, 25 and 43 down.  So no one rule gives them all, and the exact tail rounded once stands: d13-subnormal-*.
    n, d = p.as_integer_ratio()
    n1, d1 = math.nextafter(p, -INF).as_integer_ratio()
    n, d = (n * d1 + n1 * d) * scale, 2 * d * d1
    counts = even = p / math.ulp(p) % 2 == 0
    if binom and not log_p and p > 0.75:
        # For qbinom the value is 1 - T, T the other tail, and R 4.5.3's decisions are those of a 1 - T rounded twice, as
        # (1/2 - T) + 1/2 is: first to a multiple of u / 2 (u = 2^-53), then to one of u, each time to even.  So 1 - T
        # counts as p or more for T < 1 - p + 3/4 u if p is an even multiple of u, and for T <= 1 - p + 1/4 u if odd.
        # Measured: on the doubles within 40 of 49 steps of qbinom (sizes 1 to 1e15, 1 - p up to 4096 u, both tails) this misses
        # none of 3,194, one rounding 1,173.  With T a chosen double (one trial, or two) all 9,000 decisions within 1.5 u of
        # the limit agree for 1 - p from u to 0.001.  Exactly on the limit (one trial), R is on the side given here in all
        # 1,221 cases where its own T is exact, and in 3,979 of 7,779 where it isn't.
        # T here is exact; in R it is itself a rounded double, with an error in its last bits that grows with size.  That
        # shows once T's spacing nears u: for 1 - p from 1/8 to 1/4, 855 of 77,760 doubles beside steps differ for sizes to
        # 1000 (none for one trial), half of them past 1e6.  Rounding the exact T first is no better: up to 1/4 it changes 214 of
        # 466,560 decisions, 112 of them to R's (of size 2: 41, 29).  Nor can one rounding and two be told apart for 1 - p from
        # 1/8 to 1/4 (4,889 and 4,879 of 340,200 doubles differ; no double T lies between their limits): there two is the
        # derivation carried on.  From 1/4 on 1/2 - T is exact and the two forms agree.
        # qpois has one rounding: for means from 10 to 1000 it misses none of 15,627 doubles beside 222 steps, two roundings
        # 158.  For means from 1e3 to 1e12, and below 10 for a lower p, R's ppois near 1 is up to 1 (1.7) u from the exact
        # value, in 3 to 34 of 100 tails, and its qpois then a step from the exact comparison's, which is what is given here.
        # So qpois(0.9999999999999902, 1993.4923275601636, FALSE) is 1660: P(X <= 1660) is 72.880 u, past the limit of 72 u that
        # the allowance leaves of 1 - p = 88 u.  Without the allowance it would be 1662; R gives 1661, its upper tail at 1660
        # being 1 - 72 u, an ulp from the nearest double, 1 - 73 u.
        # (test_6.R, d6-near-one-*; test_7.R, d7-near-one-*, d7-tie-*, d7-two-roundings-* and d7-qpois-upper-inexact)
        n, d = int(p * 2.0 ** 53) * 4 - (3 if even else 1), 1 << 55
        counts = not even
    limit = n, d, counts
    if not log_p:
        return _log_ratio(min(n, d - n), d), (2 * n <= d) != lower, _log_ratio(max(n, d - n), d), limit
    lp = _div(n, d)
    # (log(1 - exp(t)) = log(-t) + t / 2 + O(t^2))
    # (and 0 to _FP bits from t = -128 on)
    rest = _log_ratio(-n, d) + lp // 2 if p > -2.0 ** -60 else _log_complement(lp) if p > -128 else 0
    return (lp, not lower, rest, limit) if lp < -_ln2(_FP) else (rest, lower, lp, limit)


# A tail's log is compared with the limit's as it is, unless the two are closer than _CLOSE (2^-60; the tails' logs were within
# 2^-70 of longer sums at 5,000 random points, standard deviations to 4e4).  Then both are computed again with more bits, until they
# differ by more than 2^16 times their error.  How many that takes:
# - A binomial tail is a multiple of 2^-(n e), p = a / 2^e, and a limit one of 2^-1075 or of a larger power of 2.  So two that
#   differ do so by 2^-max(n e, 1075) at least, and their logs too: with a few bits more than that, "too close" is a tie.
# - No other pair is ever equal (Lindemann and Weierstrass: exp of a rational number but 0 is no rational number, nor are two such
#   dependent): a Poisson tail isn't rational, the log of a tail is rational only for P(X = 0) = exp(-lam), where it is a
#   double and no limit is one, and a limit given as a log t is exp(t).  So more bits always tell them apart.
# - They can be close because the leading term of a tail equals the limit: P(X > 0) = 3 p - 3 p^2 + p^3 for three trials, t = -3 p.  Then
#   the next term decides, which is smaller by a factor of the size of p, n p or lam.  Where P(X <= 0) = (1 - p)^n and n p >= 1,
#   its log n p + n p^2 / 2 + ... differs from n p by p / 2 or more.  p and lam are 2^-1074 or more, and so is n p: 1,144 bits
#   leave 37 beyond the margin of 2^32 below (quant/test_3.R, quant-18 to quant-20).
_CLOSE = 1 << (_FP - 60)
_MORE_BITS = 256
_LEADING_BITS = 1144
_MOST_BITS = 1 << 14
# (n! is taken as it is up to here, and by Stirling's series beyond, to 2^-_MORE_BITS)
_FACTORIAL_MOST = 4096
# (a binomial coefficient is taken as it is up to about this many bits: any with n <= 4096, and few successes or failures of any n)
_COEFFICIENT_BITS = 1 << 15
# (measured at 256 bits: enough for standard deviations to about 5,000, and at most 0.7 s for a sum given up here, at sizes and means
# up to 1.7e308; a longer sum isn't done, and the first comparison stands)
_MORE_TERMS = 1 << 17


def _ln_factorial(n, bits):
    """log(n!) with this many fraction bits, of which _MORE_BITS count for a large n."""
    from ._distmath import _stirling
    if n <= _FACTORIAL_MOST:
        return _ln_ratio(math.factorial(n), 1, bits)

    # DLMF 5.11.1; its constant log(2 pi) / 2 from n = _FACTORIAL_MOST, by the same series
    def rest(m):
        total = 0
        for c in _stirling(_MORE_BITS)[1]:
            total = (c << bits - _MORE_BITS) + total // (m * m)
        return (2 * m + 1) * _ln_ratio(m, 1, bits) // 2 - (m << bits) + total // m
    m = _FACTORIAL_MOST
    return rest(n) + _ln_factorial(m, bits) - rest(m)


def _more_exact(k, params, upper, bits):
    """The log of P(X > k), or of P(X <= k), whichever is past the mean, with this many fraction bits (the last 16 uncertain):
    its nearest mass times the sum of the ratios to it.  None where the sum is too long."""
    size = max(v.bit_length() for v in (k, *params[:1]))
    work = bits + size + 16
    if len(params) == 3:
        n, a, b = params
        if not upper:
            k, a, b = n - k - 1, b, a
        x = k + 1
        if min(x, n - x) * n.bit_length() <= _COEFFICIENT_BITS:
            mass = _ln_ratio(math.comb(n, x), 1, work)
        else:
            mass = _ln_factorial(n, work) - _ln_factorial(x, work) - _ln_factorial(n - x, work)
        mass += x * _ln_ratio(a, a + b, work) + (n - x) * _ln_ratio(b, a + b, work)
        ratios = (((n - j) * a, (j + 1) * b) for j in range(x, n + 1))
    else:
        a, b = params
        x = k + 1 if upper else k
        mass = x * _ln_ratio(a, b, work) - (a << work) // b - _ln_factorial(x, work)
        ratios = ((a, (j + 1) * b) for j in itertools.count(x)) if upper else ((j * b, a) for j in range(x, -1, -1))
    term = total = 1 << work
    for up, down in itertools.islice(ratios, _MORE_TERMS):
        term = term * up // down
        total += term
        # (the ratios fall, so the last bits of the terms, and those left out, are below 2^(size + 1) units)
        if term == 0:
            return (mass + _ln_ratio(total, 1 << work, work)) >> (work - bits)
    return None


def _more_complement(n, d, bits):
    """log(1 - exp(n / d)), n / d < 0, with this many fraction bits."""
    # (1 - exp(-t) is about t for a small t, so an error in it counts 1 / t times: as many bits more: quant/test_3.R, quant-18)
    work = bits + 64 + max(d.bit_length() - (-n).bit_length(), 0)
    k, r = divmod((n << work) // d, _ln2(work))
    term = total = 1 << work
    j = 1
    while term:
        term = (term * r >> work) // j
        total += term
        j += 1
    return _ln_ratio((1 << work) - (total >> -k), 1 << work, work) >> (work - bits)


def _reached(k, value, upper, target, params, lower, log_p):
    """Whether k's distribution function reaches the target.  value: the log of P(X > k) (upper) or of P(X <= k), with _FP
    fraction bits.  params: the binomial's (n, a, b), n trials of probability a / (a + b), or the Poisson's (a, b), mean a / b."""
    goal, goal_upper, rest, (n, d, counts) = target
    gap = value - (goal if upper == goal_upper else rest)
    if abs(gap) < _CLOSE:
        if len(params) == 3:
            size, a, b = params
            past = (k + 1) * (a + b) > size * a
            x = k + 1 if past else k
            exact = min(x, size - x) * size.bit_length() <= _COEFFICIENT_BITS
            need = max(1080, size * (a + b).bit_length()) + 64
        else:
            past = (k + 1) * params[1] > params[0]
            exact = k < _FACTORIAL_MOST
            need = _LEADING_BITS
        # (a log is never a tie, so for one the last step is only there in case)
        for bits in sorted({_MORE_BITS, _LEADING_BITS, _MOST_BITS if log_p else min(need, _MOST_BITS)}):
            if bits > _MORE_BITS and not exact:
                break
            fine = _more_exact(k, params, past, bits)
            if fine is None:
                return gap < 0 if upper else gap > 0
            if past != lower:
                level = (n << bits) // d if log_p else _ln_ratio(n, d, bits)
            else:
                level = _more_complement(n, d, bits) if log_p else _ln_ratio(d - n, d, bits)
            if abs(fine - level) >= 1 << 32:
                return fine < level if past else fine > level
        # (a tie: P's double is p or more when it counts, which is enough for P(X <= k) and too much for P(X > k))
        return counts == lower
    return gap < 0 if upper else gap > 0


# The search of qbinom and qpois.  It asks one question of a k, whether the distribution function there reaches the target, and the
# result rests on nothing else.  A model of the tails, in doubles, only proposes where to ask: it decides how many tails are taken,
# never the result.
#
# The model: with a = k + 1, m = lambda, or m = (n + 1) p, b = n - k and m' = (n + 1) q, and
#   W^2 / 2 = a log(a / m) + m - a  (Poisson),    a log(a / m) + b log(b / m')  (binomial),    W with the sign of a - m,
# W is the normal quantile of P(X <= k), to leading order for large means and uniformly in k: DLMF 8.12.1-8.12.4 for
# P(X <= k) = Q(k + 1, lambda), and 8.18.9-8.18.10 for P(X > k) = I_p(k + 1, n - k).
_MODEL_STEPS = 8  # (tails at the model's points before bisection takes over; at most 5 were needed for 140,000 arguments over the whole range)
# (To 2^53 a mass added to a tail gives the neighbour's: up to _WALK of them after a tail, and the first point lies _MARGIN farther
# out than the model says, so that they lead towards the quantile.)
_WALK = 3
_MARGIN = 0.5
_LAST = (1 << 53) + 971 * (1 << 52)  # (the index of 2^1024, which stands for Inf)


def _index_of(k):
    """The index of the double nearest to the integer k >= 0 (half to even): k itself up to 2^53, then one more a double."""
    if k <= 1 << 53:
        return k
    try:
        k = int(float(k))
    except OverflowError:
        return _LAST
    s = k.bit_length() - 53
    return (k >> s) + (s << 52)


def _double_at(i):
    """The double of an index, as an integer, and the largest integer that rounds to it."""
    if i < 1 << 53:
        return i, i
    s = (i >> 52) - 1
    m = i - (s << 52)
    return m << s, (m << s) + (1 << s >> 1) - (m & 1)


def _whole_from(k, d):
    """The integer k + d, d rounded up, and at least 0; for an infinite d the bottom, or 2^1024; None for NaN."""
    if d != d:
        return None
    return (1 << 1024 if d > 0 else 0) if math.isinf(d) else max(k + math.ceil(d), 0)


def _near(n, d=1):
    """n / d in the doubles, for the model only: kept off 0 and Inf."""
    try:
        return max(n / d, 1e-290)
    except OverflowError:
        return 1.7976931348623157e308


def _bend(a, d):
    """a ((1 + r) log(1 + r) - r) at r = d / a >= -1, for a > 0; Inf where it leaves the doubles."""
    if abs(d) < 0.1 * a:
        # (the power series, r^2 times the sum of (-r)^(j - 2) / (j (j - 1)) from j = 2 to 17, 0.1^16 / 306 being left)
        r, s = d / a, 0.0
        for j in range(17, 1, -1):
            s = 1.0 / (j * (j - 1)) - r * s
        return d * r * s
    y = a + d
    return y * (math.log(y) - math.log(a)) - d if y > 0 else -d


def _move(slope, a, b, t, d):
    """The d with g(d) = d slope + _bend(a, d) + _bend(b, -d) = t, which is W^2 / 2 at a + d less its value at a, slope being
    log((a / m) / (b / m')) there (expand the logs); b None: no such term.  -Inf or Inf if the end, -a or b, doesn't reach t.

    By Newton's rule (DLMF 3.8.4) from the d given.  g is convex, so from a point where g > t the steps go to the root
    monotonically (3.8(ii)); one that would leave -a < d < b goes half the way to that end."""
    if t >= 0:
        # (away from g's least value; a t < 0 lies between it and g(0) = 0)
        if (d or slope) < 0:
            if t >= a - a * slope + (_bend(b, a) if b else 0.0):
                return -INF
        elif b and t >= b * slope + _bend(a, b) + b:
            return INF
    for _ in range(60):
        g = d * slope + _bend(a, d) + (_bend(b, -d) if b else 0.0)
        s = slope + (math.log1p(d / a) if abs(d) < a else math.log(a + d) - math.log(a))
        if b:
            s -= math.log1p(-d / b)
        if not math.isfinite(g):
            new = d / 2
        elif s == 0:
            break
        else:
            new = d - (g - t) / s
        if new <= -a:
            new = 0.5 * d - 0.5 * a
        elif b and new >= b:
            new = 0.5 * d + 0.5 * b
        if abs(new - d) <= 1e-15 * abs(d):
            return new
        d = new
    return d


def _from_mean(w, params):
    """The model's a where W = w: (the floor of the mean m, the rest as a double)."""
    if len(params) == 3:
        n, u, v = params
        n += 1
        mean, rest = divmod(n * u, u + v)
        frac, m, m1 = rest / (u + v), _near(n * u, u + v), _near(n * v, u + v)
        sd = math.sqrt(m) * math.sqrt(v / (u + v))
    else:
        u, v = params
        mean, rest = divmod(u, v)
        frac, m, m1 = rest / v, _near(u, v), None
        sd = math.sqrt(m)
    # (W is near d / sd: from there, but not past half the way to an end)
    first = max(-0.5 * m, min(sd * w, 0.5 * m1 if m1 else INF))
    return mean, frac + (_move(0.0, m, m1, min(0.5 * w * w, 1.7e308), first) if first else 0.0)


def _w_at(a, params):
    """W and _move's slope, a and b at the integer a = k + 1."""
    from ._distmath import _to_float
    if len(params) == 3:
        n, u, v = params
        n += 1
        b = n - a
        bits = _FP + n.bit_length()
        la, lb = _ln_ratio(a * (u + v), n * u, bits), _ln_ratio(b * (u + v), n * v, bits)
        half, slope, b = a * la + b * lb, la - lb, _near(b)
    else:
        u, v = params
        bits = _FP + max(a.bit_length(), u.bit_length() - v.bit_length())
        slope, b = _ln_ratio(a * v, u, bits), None
        half = a * slope - (a << bits) + (u << bits) // v
    # (the square root taken so that W^2 / 2 can pass the largest double)
    half = max(half >> (bits - _FP), 0)
    e = max(half.bit_length() - _FP - 1000, 0) + 1 >> 1
    w = math.ldexp(math.sqrt(2.0) * math.sqrt(_to_float(half >> 2 * e)), e)
    slope = _to_float(slope >> (bits - _FP))
    return w if slope >= 0 else -w, slope, _near(a), b


def _z_of(value, upper):
    """The normal quantile of a tail's log in fixed point: z with P(Z > z), or P(Z <= z), = exp(value); NaN where that is 1."""
    from ._distmath import _to_float
    v = max(_to_float(value), -1.7976931348623157e308)
    return _qnorm_log(v, not upper) if v < 0 else NAN


def _z_step(value, goal, z, z_goal, upper):
    """z_goal - z, the quantiles of two logs of the same tail: past 5 by the difference of the logs, which the doubles of z would
    lose.  From log(tail) = -y^2 / 2 + log(_scaled_tail(y)), y = |z|."""
    from ._distmath import _to_float
    y, y1 = (z, z_goal) if upper else (-z, -z_goal)
    if y < 5 or y1 < 5:
        return z_goal - z
    s = (_to_float(value - goal) + math.log(_scaled_tail(y1)) - math.log(_scaled_tail(y))) / (0.5 * y + 0.5 * y1)
    return s if upper else -s


def _quantile(p, lower, log_p, params, tail, top):
    """The smallest whole k >= 0 whose distribution function reaches what _target asks for at p, as a double; Inf when it is
    past the largest one.  params: the binomial's (n, a, b), n trials of probability a / (a + b), or the Poisson's (a, b),
    of mean a / b, all exact integers.  tail(k): _binom_tail or _pois_tail at k.  top: the support's last value n, or None.

    The search is over the index i of the results: x_i = i to 2^53, then the doubles in order.  With r_i the largest integer that
    rounds to x_i, the quantile rounds to the x_i of the least i whose r_i passes, as rounding is monotone.  lo never passes and hi
    does: at first -1, where the distribution function is 0, and n, where it is 1, or the index of 2^1024, for Inf; these take no
    tail.  Each tail moves one of them, so after _MODEL_STEPS tails bisection (DLMF 3.8(iii)) ends in at most 62 more, as
    hi - lo < 2^62: never more than 70 in all.

    An integer k that passes makes hi the index of k, and one that fails makes lo the index before that of k + 1, as the quantile is
    k + 1 or more: right for every integer, also past 2^53, where 2^53 + 1 rounds to 2^53 (test_2.R, quant-11 and quant-12).

    To 2^53 a tail also gives its neighbour's on the side where it grows, P(X > k - 1) = P(X > k) + P(X = k) and
    P(X <= k + 1) = P(X <= k) + P(X = k + 1), as exactly as the tail and the mass: so one tail can settle it.  (Next to 1 too:
    _reached compares a tail with the limit's own log for it, and takes the tail again where the two are close.)"""
    from ._distmath import _exp
    target = _target(p, lower, log_p, len(params) == 3)
    goal, goal_upper = target[:2]

    lo, hi = -1, _LAST if top is None else _index_of(top)
    z_goal = _z_of(goal, goal_upper)
    k, d = _from_mean(z_goal, params)
    # (past the mean tail(k) is P(X > k), from which k - 1 can be reached: from the model's k = a - 1 and up.  Before it, it is
    # P(X <= k), and k + 1 can: from a - 2 and down)
    k = _whole_from(k - 1, d + _MARGIN) if d > 0 else _whole_from(k - 2, d - _MARGIN)
    taken = 0
    while hi - lo > 1:
        i = (lo + hi) // 2 if k is None or taken >= _MODEL_STEPS else min(max(_index_of(k), lo + 1), hi - 1)
        k = _double_at(i)[1]
        value, upper = tail(k)
        taken += 1
        ok = _reached(k, value, upper, target, params, lower, log_p)
        if ok:
            hi = i
        else:
            lo = i
        for _ in range(_WALK if k < 1 << 53 else 0):
            if hi - lo <= 1 or ok != upper:
                break
            x = k if upper else k + 1
            r, e = _exp((_binom_log if len(params) == 3 else _pois_log)(x, *params) - value)
            value += _ln_ratio((1 << _FP) + (r << e if e >= 0 else r >> -e), 1 << _FP, _FP)
            k += -1 if upper else 1
            ok = _reached(k, value, upper, target, params, lower, log_p)
            if ok:
                hi = min(hi, _index_of(k))
            else:
                lo = max(lo, _index_of(k + 1) - 1)
        if hi - lo <= 1:
            break
        # The next point: the tail at k has the quantile z, and the model's error there, z - W, is taken to stay the same
        z = _z_of(value, upper)
        step = _z_step(value, goal, z, z_goal, upper) if upper == goal_upper else z_goal - z
        if not math.isfinite(step):
            k = None
            continue
        w, slope, a, b = _w_at(k + 1, params)
        if w * (w + step) > 0 and abs(w) > 1e-3:
            # (W^2 / 2 changes by step (w + step / 2))
            k = _whole_from(k, _move(slope, a, b, step * (w + 0.5 * step), 0.0))
        else:
            # (next to the mean, or across it)
            k, d = _from_mean(w + step, params)
            k = _whole_from(k - 1, d)
    return float(_double_at(hi)[0]) if hi < _LAST else INF


def dbinom(x, n, p, log_):
    if not 0 <= p <= 1 or n < 0 or not _whole(n):
        return NAN
    none = -INF if log_ else 0.0
    if not _whole(x):
        _notes.append("non-integer x = %f" % x)
        return none
    if x < 0 or math.isinf(x):
        return none
    x = round(x)
    # (p = 0 before an infinite size: dbinom(0, Inf, 0) is 1, dbinom(0, Inf, 1) 0: test_5.R, d5-infinite-size)
    if p == 0:
        return (0.0 if log_ else 1.0) if x == 0 else none
    if math.isinf(n) or x > round(n):
        return none
    n = round(n)
    if p == 1:
        return (0.0 if log_ else 1.0) if x == n else none
    if log_ and (x == 0 or x == n):
        # (two operations, 1.5 ulps; an empty sample is certain, and its log is +0: test_6.R, d6-zero-*)
        return 0.0 if not n else n * (math.log(p) if x else math.log1p(-p))
    mass = _binom_mass(x, n, p)
    if mass is not None:
        return math.log(mass) if log_ else mass
    return _mass(_binom_log(x, n, *_odds(p)), log_)


def pbinom(x, n, p, lower, log_p):
    if not _whole(n):
        _notes.append("non-integer n = %f" % n)
        return NAN
    if math.isinf(n) or not 0 <= p <= 1:
        return NAN
    n = round(n)
    if n < 0:
        return NAN
    if x < 0:
        return _certain(False, lower, log_p)
    if x + FLOOR_FUZZ >= n or p == 0:
        return _certain(True, lower, log_p)
    if p == 1:
        return _certain(False, lower, log_p)
    from ._distmath import _prob
    value, upper = _binom_tail(math.floor(x + FLOOR_FUZZ), n, *_odds(p))
    return _prob(value, upper == lower, log_p)


def qbinom(pr, n, p, lower, log_p):
    if math.isinf(n) or not 0 <= p <= 1 or not _in01(pr, log_p):
        return NAN
    # (any size is rounded, half to even: 2.5 is 2, 3.5 is 4, with no warning: test_5.R, d5-qbinom-size)
    n = round(n)
    if n < 0:
        return NAN
    side = _at01(pr, lower, log_p)
    if side is not None:
        return float(n) if side else 0.0
    if p == 0 or n == 0:
        return 0.0
    if p == 1:
        return float(n)
    a, b = _odds(p)
    return _quantile(pr, lower, log_p, (n, a, b), lambda k: _binom_tail(k, n, a, b), n)


def dpois(x, lam, log_):
    if lam < 0:
        return NAN
    none = -INF if log_ else 0.0
    if not _whole(x):
        _notes.append("non-integer x = %f" % x)
        return none
    if x < 0 or math.isinf(x) or math.isinf(lam):
        return none
    x = round(x)
    if x == 0:
        return 0.0 - lam if log_ else math.exp(-lam)
    if lam == 0:
        return none
    mass = _pois_mass(x, lam)
    if mass is not None:
        return math.log(mass) if log_ else mass
    return _mass(_pois_log(x, *lam.as_integer_ratio()), log_)


def ppois(x, lam, lower, log_p):
    if lam < 0:
        return NAN
    if x < 0:
        return _certain(False, lower, log_p)
    if lam == 0 or math.isinf(x):
        return _certain(True, lower, log_p)
    if math.isinf(lam):
        return _certain(False, lower, log_p)
    from ._distmath import _prob
    value, upper = _pois_tail(math.floor(x + FLOOR_FUZZ), *lam.as_integer_ratio())
    return _prob(value, upper == lower, log_p)


def qpois(pr, lam, lower, log_p):
    if lam < 0 or math.isinf(lam) or not _in01(pr, log_p):
        return NAN
    if lam == 0:
        return 0.0
    side = _at01(pr, lower, log_p)
    if side is not None:
        return INF if side else 0.0
    a, b = lam.as_integer_ratio()
    return _quantile(pr, lower, log_p, (a, b), lambda k: _pois_tail(k, a, b), None)


# ---------------------------------------------------------------- Student t and F

def pt(x, df, lower, log_p):
    if df <= 0:
        return NAN
    if math.isinf(x):
        return _certain(x > 0, lower, log_p)
    # (the t distribution is symmetric about 0: 1/2 on either side, for every df: test_4.R, t-log-lower-*, test_8.R, d8-t-half)
    if x == 0:
        return -LN2 if log_p else 0.5
    from ._distmath import t_probability
    return t_probability(df, abs(x), (x < 0) == lower, log_p)


def qt(p, df, lower, log_p):
    if not _in01(p, log_p):
        return NAN
    side = _at01(p, lower, log_p)
    if side is not None:
        return INF if side else -INF
    if df <= 0:
        return NAN
    # (0 by the same symmetry; bisection can't end there: test_8.R, d8-t-half)
    if not log_p and p == 0.5:
        return 0.0
    from ._distmath import t_quantile
    return t_quantile(df, p, lower, log_p)


def dt(x, df, log_):
    if df <= 0:
        return NAN
    if math.isinf(x):
        return -INF if log_ else 0.0
    from ._distmath import t_density
    return t_density(df, x, log_)


def _f_shapes(df1, df2):
    from ._distmath import shape
    return tuple(None if math.isinf(df) else shape(df) for df in (df1, df2))


def pf(x, df1, df2, lower, log_p):
    if df1 <= 0 or df2 <= 0:
        return NAN
    if x <= 0 or math.isinf(x):
        return _certain(x > 0, lower, log_p)
    if df1 == df2 == INF:
        if x == 1:
            return -LN2 if log_p else 0.5
        return _certain(x > 1, lower, log_p)
    from ._distmath import f_probability
    a, b = _f_shapes(df1, df2)
    return f_probability(a, b, x, lower, log_p)


def qf(p, df1, df2, lower, log_p):
    if df1 <= 0 or df2 <= 0 or not _in01(p, log_p):
        return NAN
    side = _at01(p, lower, log_p)
    if side is not None:
        return INF if side else 0.0
    if df1 == df2 == INF:
        return 1.0
    from ._distmath import f_quantile
    a, b = _f_shapes(df1, df2)
    return f_quantile(a, b, p, lower, log_p)


def df(x, df1, df2, log_):
    if df1 <= 0 or df2 <= 0:
        return NAN
    if x < 0 or math.isinf(x):
        return -INF if log_ else 0.0
    if x == 0 or df1 == df2 == INF:
        if (x == 0 and df1 < 2) or x == 1:
            return INF
        if x == 0 and df1 == 2:
            return 0.0 if log_ else 1.0
        return -INF if log_ else 0.0
    from ._distmath import f_density
    a, b = _f_shapes(df1, df2)
    return f_density(a, b, x, log_)


# ---------------------------------------------------------------- the builtins

def _d(fn, formals):
    return lambda sess, call, args: _apply(sess, call, args, formals, [("log", False)], fn)


def _pq(fn, formals):
    return lambda sess, call, args: _apply(sess, call, args, formals, [("lower.tail", True), ("log.p", False)], fn)


def _central(fn, formals, density=False):
    flags = [("log", False)] if density else [("lower.tail", True), ("log.p", False)]

    def noncentral(*args):
        raise NotSupported("%s() with a non-centrality parameter" % fn.__name__)

    def apply(sess, call, args):
        args = [(name, value) for name, value in args if value is not MISSING]
        supplied = dict(args)
        for name, _ in formals:
            if name not in supplied:
                raise RError('argument "%s" is missing, with no default' % name, call)
        if "ncp" in supplied:
            # Missing numeric elements and zero-length vectors need no noncentral calculation.
            return _apply(sess, call, args, formals + [("ncp", None)], flags, noncentral)
        return _apply(sess, call, args, formals, flags, fn)

    return apply


_NORM = [("mean", 0.0), ("sd", 1.0)]
_UNIF = [("min", 0.0), ("max", 1.0)]
_EXP = [("rate", 1.0)]
_BINOM = [("size", None), ("prob", None)]
_POIS = [("lambda", None)]
_T = [("df", None)]
_F = [("df1", None), ("df2", None)]

# the builtins base.py registers, by R name (each reached through base._lazy at its first call)
ENTRIES = {
    "dnorm": _d(dnorm, [("x", None)] + _NORM),
    "pnorm": _pq(pnorm, [("q", None)] + _NORM),
    "qnorm": _pq(qnorm, [("p", None)] + _NORM),
    "dunif": _d(dunif, [("x", None)] + _UNIF),
    "punif": _pq(punif, [("q", None)] + _UNIF),
    "qunif": _pq(qunif, [("p", None)] + _UNIF),
    "dexp": _d(dexp, [("x", None)] + _EXP),
    "pexp": _pq(pexp, [("q", None)] + _EXP),
    "qexp": _pq(qexp, [("p", None)] + _EXP),
    "dbinom": _d(dbinom, [("x", None)] + _BINOM),
    "pbinom": _pq(pbinom, [("q", None)] + _BINOM),
    "qbinom": _pq(qbinom, [("p", None)] + _BINOM),
    "dpois": _d(dpois, [("x", None)] + _POIS),
    "ppois": _pq(ppois, [("q", None)] + _POIS),
    "qpois": _pq(qpois, [("p", None)] + _POIS),
    "dt": _central(dt, [("x", None)] + _T, density=True),
    "pt": _central(pt, [("q", None)] + _T),
    "qt": _central(qt, [("p", None)] + _T),
    "df": _central(df, [("x", None)] + _F, density=True),
    "pf": _central(pf, [("q", None)] + _F),
    "qf": _central(qf, [("p", None)] + _F),
}
