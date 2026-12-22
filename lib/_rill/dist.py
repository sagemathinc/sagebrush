"""Distributions (design/rill.md §4): normal, uniform, exponential, binomial, Poisson, Student t and F.

What each returns, warns and refuses is R 4.5.3's (rill-tests/distributions/).  The arguments recycle to the
longest; the result takes its attributes from the first argument, in formal order, as long as the result; a missing
argument gives NA if any argument is NA, else NaN; and a NaN computed from arguments with no missing value is R's
"NaNs produced" warning, once per call.

The numerics are published algorithms on Python's math module: the normal tail from erfc near the centre and,
beyond, from the scaled erfc's continued fraction times exp(-x^2/2) with x^2 split exactly (so x's rounding isn't
amplified); the normal quantile by Wichura's AS 241 (PPND16), refined by Newton steps on log pnorm in the tail
beyond its range.  The runtime's special functions
(lib/_special.py) import NumPy at load, so they are not used here.
"""

import itertools
import math

from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RList, RVector, sym
from . import mem

INF = float("inf")
NAN = float("nan")
LN_SQRT_2PI = 0.918938533204672741780329736406  # log(sqrt(2 pi))
INV_SQRT_2PI = 0.398942280401432677939946059934  # 1 / sqrt(2 pi)
SQRT1_2 = 0.707106781186547524400844362105  # 1 / sqrt(2)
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
        # (R's exponential functions divide by rate in R code, where a factor gives Ops.factor's warning and a
        # plain NA of the factor's length, at least 1: copied, as R 4.5.3 gives it)
        sess.warn(chr(0x2018) + "/" + chr(0x2019) + " not meaningful for factors",
                  Lang(sym("Ops.factor"), [(None, RVector("double", [1.0])), (None, sym("rate"))]))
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


def _logp(p, lower, log_p):
    """A probability p of the lower tail, as R gives it: of the upper tail when not lower, and logged when log_p."""
    if lower:
        return _ln(p) if log_p else p
    return _ln1p(-p) if log_p else 1.0 - p


def _log1mexp(lp):
    """log(1 - exp(lp)) for lp <= 0, accurately at both ends."""
    return _ln(-math.expm1(lp)) if lp > -LN2 else _ln1p(-math.exp(lp))


# ---------------------------------------------------------------- normal

def _erfcx(t):
    """exp(t^2) erfc(t) for t >= 2, by its continued fraction (DLMF 7.9.2), 60 terms evaluated from the inside."""
    f = t
    for k in range(60, 0, -1):
        f = t + (k / 2.0) / f
    return 1.0 / (math.sqrt(math.pi) * f)


def _exp_half_sq(x):
    """exp(-x^2 / 2) with x^2 split exactly (x's leading part a multiple of 1/16), so x's rounding isn't squared."""
    xs = math.trunc(x * 16.0) / 16.0
    return math.exp(-0.5 * xs * xs) * math.exp(-0.5 * (x - xs) * (x + xs))


def _lower(x):
    """The standard normal's lower tail at x <= 0 (0 below -40, where it leaves the doubles)."""
    if x < -40.0:
        return 0.0
    if x < -2.8284271247461903:
        return 0.5 * _erfcx(-x * SQRT1_2) * _exp_half_sq(x)
    return 0.5 * math.erfc(-x * SQRT1_2)


def _log_lower(x):
    """log of the standard normal's lower tail at x; -Inf only where x^2 / 2 itself leaves the doubles."""
    if x > 0:
        return math.log1p(-_lower(-x))
    if x < -2.8284271247461903:
        t = -x * SQRT1_2
        # (erfcx(t) is 1 / (t sqrt(pi)) to the last bit for t past 1e8, taken as a log so it can't underflow;
        # x^2 / 2 as (x / 2) x, which stays finite to |x| = sqrt(2) * 1.34e154)
        lg = -math.log(t) - 0.5723649429247001 if t > 1e8 else math.log(_erfcx(t))
        return lg - LN2 - (0.5 * x) * x
    return math.log(_lower(x))


def _pnorm_std(x, lower, log_p):
    if not lower:
        x = -x
    if log_p:
        return _log_lower(x)
    return _lower(x) if x <= 0 else 1.0 - _lower(-x)


def dnorm(x, mu, sigma, log_):
    if math.isinf(x) and mu == x:
        return NAN
    if sigma < 0:
        return NAN
    if sigma == 0:
        return (INF if x == mu else (-INF if log_ else 0.0))
    if math.isinf(sigma):
        return -INF if log_ else 0.0
    z = (x - mu) / sigma
    if math.isinf(z):
        return -INF if log_ else 0.0
    if log_:
        return -(LN_SQRT_2PI + 0.5 * z * z + math.log(sigma))
    return INV_SQRT_2PI * math.exp(-0.5 * z * z) / sigma


def pnorm(x, mu, sigma, lower, log_p):
    if math.isinf(x) and mu == x:
        return NAN
    if sigma < 0:
        return NAN
    if sigma == 0:
        return _logp(0.0 if x < mu else 1.0, lower, log_p)
    z = (x - mu) / sigma
    if math.isinf(z):
        return _logp(0.0 if x < mu else 1.0, lower, log_p)
    return _pnorm_std(z, lower, log_p)


def _as241(q, r):
    """Wichura's AS 241 (PPND16): the central branch at q = p - 1/2 (r unused), or a tail branch at
    r = sqrt(-log(tail)) (q unused, None), the result for the lower tail's side."""
    if r is None:
        s = 0.180625 - q * q
        num = (((((((2509.0809287301226727 * s + 33430.575583588128105) * s + 67265.770927008700853) * s +
                   45921.953931549871457) * s + 13731.693765509461125) * s + 1971.5909503065514427) * s +
                133.14166789178437745) * s + 3.387132872796366608)
        den = (((((((5226.495278852545925 * s + 28729.085735721942674) * s + 39307.89580009271061) * s +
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


def _qnorm_std(p, lower, log_p):
    """The standard normal quantile; p in range (boundaries handled by the caller)."""
    if log_p:
        prob, lp, l1mp = math.exp(p), p, _log1mexp(p)
    else:
        # (the upper tail's log as log(1 - p), not log1p(-p): R 4.5.3's last bit in the tails, #16131.  It is only
        # taken for p > 0.5, where 1 - p is exact)
        prob, lp, l1mp = p, _ln(p), _ln(1.0 - p)
    q = (prob - 0.5) if lower else (0.5 - prob)
    if abs(q) <= 0.425:
        return _as241(q, None)
    # (the smaller tail's log: of the lower tail when q < 0, of the upper otherwise)
    if q < 0:
        ltail = lp if lower else l1mp
    else:
        ltail = l1mp if lower else lp
    r = math.sqrt(-ltail)
    if r <= 27.0:
        z = _as241(None, r)
    else:
        # (beyond AS 241's range: log pnorm(-z) = log(erfcx(z / sqrt 2) / 2) - z^2 / 2 = ltail solved for z by
        # fixed-point steps, z = sqrt(2) sqrt(log(erfcx / 2) - ltail), which converge fast as erfcx varies slowly;
        # the square root taken apart so that -2 ltail can't overflow)
        z = math.sqrt(2.0) * r
        for _ in range(60):
            nz = math.sqrt(2.0) * math.sqrt(math.log(0.5 * _erfcx(z * SQRT1_2)) - ltail)
            if abs(nz - z) <= 4e-16 * nz:
                z = nz
                break
            z = nz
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
    return mu + sigma * _qnorm_std(p, lower, log_p)


# ---------------------------------------------------------------- uniform

def dunif(x, a, b, log_):
    if b <= a:
        return NAN
    if not a <= x <= b:
        return -INF if log_ else 0.0
    # (the log as -log(b - a): 1 / (b - a) overflows for a range below the smallest normal double)
    return -math.log(b - a) if log_ else 1.0 / (b - a)


def punif(x, a, b, lower, log_p):
    if b < a or math.isinf(a) or math.isinf(b):
        return NAN
    if x >= b:
        p = 1.0
    elif x <= a:
        p = 0.0
    else:
        p = (x - a) / (b - a)
    if lower:
        return _ln(p) if log_p else p
    u = (b - x) / (b - a) if a < x < b else 1.0 - p
    return _ln(u) if log_p else u


def qunif(p, a, b, lower, log_p):
    lo, hi = (-INF, 0.0) if log_p else (0.0, 1.0)
    if p < lo or p > hi or math.isinf(a) or math.isinf(b) or b < a:
        return NAN
    if b == a:
        return a
    pl = math.exp(p) if log_p else p
    if not lower:
        pl = -math.expm1(p) if log_p else 1.0 - p
    return a + pl * (b - a)


# ---------------------------------------------------------------- exponential (R's rate, as its scale 1/rate)

def dexp(x, rate, log_):
    scale = 1.0 / rate if rate != 0 else INF
    if scale <= 0:
        return NAN
    if x < 0:
        return -INF if log_ else 0.0
    return (-x / scale - math.log(scale)) if log_ else math.exp(-x / scale) / scale


def pexp(x, rate, lower, log_p):
    scale = 1.0 / rate if rate != 0 else INF
    if scale < 0:
        return NAN
    if x <= 0:
        return _logp(0.0, lower, log_p)
    if rate == -INF:
        # (deliberately R 4.5.3's output, though not a probability: -Inf for the lower tail, NaN for its log,
        # Inf for the upper tail and its log; the oracle is the reference, so don't "fix" it)
        if lower:
            return NAN if log_p else -INF
        return INF
    u = -x / scale if scale > 0 else -INF  # (log of the upper tail; a zero scale, rate Inf, puts all mass at 0)
    if lower:
        return _log1mexp(u) if log_p else -math.expm1(u)
    return u if log_p else math.exp(u)


def qexp(p, rate, lower, log_p):
    scale = 1.0 / rate if rate != 0 else INF
    lo, hi = (-INF, 0.0) if log_p else (0.0, 1.0)
    if p < lo or p > hi or scale < 0:
        return NAN
    # (the upper tail's log, then the quantile -scale * log(upper))
    if lower:
        lu = _log1mexp(p) if log_p else _ln1p(-p)
    else:
        lu = p if log_p else _ln(p)
    if lu == 0:
        return 0.0
    return -scale * lu


# ---------------------------------------------------------------- binomial and Poisson
#
# The probabilities by Loader's saddle-point method ("Fast and accurate computation of binomial probabilities",
# 2000, the reference of R's help page): the Stirling error of each factorial and the deviance term bd0, so that no
# factorial is formed.  The distribution functions sum the probabilities of the tail away from the mode, from q
# outward (the terms fall geometrically), and take the other tail as its complement; the quantiles search those.

EPS = 2.220446049250313e-16
# (log(n!) - log(sqrt(2 pi n) (n / e)^n) for n = 0..15, correctly rounded; past 15 its asymptotic series)
_SFERR = (0.0, 0.08106146679532726, 0.0413406959554093, 0.02767792568499834, 0.020790672103765093,
          0.016644691189821193, 0.013876128823070748, 0.01189670994589177, 0.010411265261972096,
          0.009255462182712733, 0.00833056343336287, 0.007573675487951841, 0.00694284010720953,
          0.006408994188004207, 0.0059513701127588475, 0.005554733551962801)
_S0, _S1, _S2, _S3, _S4 = 1 / 12, 1 / 360, 1 / 1260, 1 / 1680, 1 / 1188
LN_2PI = 1.837877066409345483560659472811  # log(2 pi)
LOG_DBL_MIN = -708.3964185322641  # log(2^-1022)
# (a tail that would take more terms than this is refused rather than summed: the terms run to about ten standard
# deviations past the mode)
MAX_TERMS = 200000
_notes = []  # warnings a kernel raises for one element, given by _apply in order


def _stirlerr(n):
    if n <= 15:
        return _SFERR[int(n)]
    n = float(n)
    nn = n * n
    if n > 500:
        return (_S0 - _S1 / nn) / n
    if n > 80:
        return (_S0 - (_S1 - _S2 / nn) / nn) / n
    if n > 35:
        return (_S0 - (_S1 - (_S2 - _S3 / nn) / nn) / nn) / n
    return (_S0 - (_S1 - (_S2 - (_S3 - _S4 / nn) / nn) / nn) / nn) / n


def _bd0(x, m):
    """x log(x / m) + m - x, by its series in v = (x - m) / (x + m) when x is near m."""
    t = x + m
    # (past the doubles, x + m is taken in halves, which round the same)
    near = abs(x - m) < 0.1 * t if t < INF else abs(x - m) < 0.2 * (0.5 * x + 0.5 * m)
    if near:
        v = (x - m) / t if t < INF else (0.5 * (x - m)) / (0.5 * x + 0.5 * m)
        s = (x - m) * v
        ej = 2 * (x * v)
        v = v * v
        for j in range(1, 1000):
            ej *= v
            s1 = s + ej / (2 * j + 1)
            if s1 == s:
                break
            s = s1
        return s
    r = x / m
    return x * (math.log(r) if r < INF else math.log(x) - math.log(m)) + m - x


def _nonint(x):
    """Not an integer, to R's tolerance (relative 1e-9)."""
    return abs(x - round(x)) > 1e-9 * max(1.0, abs(x)) if not math.isinf(x) else False


def _dbinom_raw(x, n, p, q, log_):
    """The probability of integer x in 0..n, n finite, 0 <= p <= 1."""
    if p == 0 or q == 0:
        hit = x == (0 if p == 0 else n)
        return (0.0 if hit else -INF) if log_ else (1.0 if hit else 0.0)
    if x == 0 or x == n:
        a, b = (q, p) if x == 0 else (p, q)
        # (the probability of all failures, or of all successes, as a power; through log1p when the base is near 1)
        if b < 0.1:
            lc = n * math.log1p(-b)
            return lc if log_ else math.exp(lc)
        return n * math.log(a) if log_ else a ** n
    lc = _stirlerr(n) - _stirlerr(x) - _stirlerr(n - x) - _bd0(x, n * p) - _bd0(n - x, n * q)
    lf = LN_2PI + math.log(x) + math.log1p(-x / n)
    return lc - 0.5 * lf if log_ else math.exp(lc - 0.5 * lf)


def _dpois_raw(x, lam, log_):
    """The probability of integer x >= 0, 0 < lam < Inf."""
    if x == 0:
        return -lam if log_ else math.exp(-lam)
    f = -_stirlerr(x) - _bd0(x, lam)
    r = 2 * math.pi * x
    if r == INF:
        # (2 pi x past the doubles: its square root in two factors)
        return f - 0.5 * (LN_2PI + math.log(x)) if log_ else math.exp(f) / (math.sqrt(2 * math.pi) * math.sqrt(x))
    if log_:
        return f - 0.5 * math.log(r)
    return math.exp(f) / math.sqrt(r)


def _tail(pmf, x, mode, hi, lower, log_p):
    """P(X <= x) (lower) or P(X > x), for integer 0 <= x < hi, of a unimodal distribution on 0..hi: the side away
    from the mode summed from x outward (until a term is 2^-65 of the first), the other its complement.  pmf(k, log_)
    gives a probability or its log; the sum is of the probabilities themselves unless the first underflows, so that a
    small tail isn't a log taken back (which costs its log's size in epsilons)."""
    first, step, end = (x, -1, -1) if x < mode else (x + 1, 1, hi + 1)
    t0 = pmf(first, False)
    in_logs = t0 < 1e-300
    m = pmf(first, True) if in_logs else t0

    def rest():
        # (the terms after the first, streamed: only fsum's partial sums are kept)
        k = first + step
        for _ in range(MAX_TERMS):
            if k == end:
                return
            if k + step == k:
                # (counts past 2^53 have no neighbours to step to)
                break
            t = pmf(k, in_logs)
            if (t < m - 45.0) if in_logs else (t < m * 2.0 ** -65):
                return
            yield math.exp(t - m) if in_logs else t
            k += step
        raise NotSupported("a binomial or Poisson tail of more than %d terms" % MAX_TERMS)
    small = lower == (x < mode)
    if in_logs:
        s = m + math.log(math.fsum(itertools.chain((1.0,), rest()))) if m > -INF else -INF
        s = min(s, 0.0)
        if small:
            return s if log_p else math.exp(s)
        return _log1mexp(s) if log_p else -math.expm1(s)
    s = min(math.fsum(itertools.chain((t0,), rest())), 1.0)
    if small:
        return _ln(s) if log_p else s
    return _ln1p(-s) if log_p else 1.0 - s


def _binom_tail(x, n, p, lower, log_p):
    q = 1.0 - p
    if p > 0.5:
        # (as the count of failures, so the counts summed stay small: P(X <= x) is P(n - X > n - x - 1))
        x, p, q, lower = n - x - 1, q, p, not lower
    mode = min(n, math.floor((n + 1) * p))
    l1q = math.log1p(-p)

    def pmf(k, log_):
        if k <= 20 and n * p < 1:
            # (a small mean: the product of (n - i) p / (i + 1), times (1 - p)^(n - k), accurate to a few epsilons
            # where the saddle point's logs are large; each factor near the mean, so none overflows)
            if log_:
                # (in logs throughout: the product itself can underflow while its log is ordinary)
                return math.fsum(math.log(n - i) - math.log(i + 1) for i in range(int(k))) + k * math.log(p) + \
                    (n - k) * l1q
            c = 1.0
            for i in range(int(k)):
                c = c * ((n - i) * p) / (i + 1)
            return c * math.exp((n - k) * l1q)
        return _dbinom_raw(k, n, p, q, log_)
    return _tail(pmf, x, mode, n, lower, log_p)


def _pois_tail(x, lam, lower, log_p):
    def pmf(k, log_):
        if k <= 20 and lam < 1:
            # (a small mean: lam^k e^-lam / k!, as for the binomial)
            if log_:
                return k * math.log(lam) - lam - math.lgamma(k + 1)
            return lam ** k * math.exp(-lam) / math.factorial(int(k))
        return _dpois_raw(k, lam, log_)
    return _tail(pmf, x, math.floor(lam), INF, lower, log_p)


def _search(tail, mu, sigma, gamma, hi, p, lower, log_p):
    """The smallest integer y in 0..hi whose tail (P(X <= y), or P(X > y) when not lower) passes p, as R allows it:
    within 8 epsilon of p relative, or in logs 2 (1.5 for the upper tail); from the Cornish-Fisher guess, by doubling
    steps and then bisection."""
    if 10 * sigma > MAX_TERMS:
        # (the tails near the answer would each run past the cap: refused before searching)
        raise NotSupported("a binomial or Poisson tail of more than %d terms" % MAX_TERMS)

    def ok(y):
        if y >= hi:
            return True
        t = tail(y)
        if lower:
            return t >= (p - 2 * EPS * abs(p) if log_p else p * (1 - 8 * EPS))
        if log_p:
            return t <= p + 1.5 * EPS * abs(p)
        # (where the fuzz would reach 1, R takes none: a tail equal to p is not enough there)
        return t <= p * (1 + 8 * EPS) if p * (1 + 8 * EPS) < 1 else t < p
    z = _qnorm_std(p, lower, log_p)
    g = mu + sigma * (z + gamma * (z * z - 1) / 6)
    # (the guess rounded to the nearest integer, keeping its sign: a guess just below 0 is R's -0, its answer when
    # the search doesn't move from it)
    if g != g or math.isinf(g):
        g = mu
    y = math.copysign(float(round(g)), g)
    y = 0.0 if y < 0 else min(y, hi)
    step = 1
    if ok(y):
        good, bad = y, -1
        while good > 0:
            t = max(good - step, 0)
            if not ok(t):
                bad = t
                break
            good, step = t, step * 2
    else:
        bad, good = y, None
        while good is None:
            t = min(bad + step, hi)
            if ok(t):
                good = t
            else:
                bad, step = t, step * 2
    while good - bad > 1:
        mid = (good + bad) // 2
        if mid == good or mid == bad:
            # (no double between them, past 2^53)
            break
        if ok(mid):
            good = mid
        else:
            bad = mid
    return float(good)


def _in01(p, log_p):
    return p <= 0 if log_p else 0 <= p <= 1


def _at01(p, lower, log_p):
    """A boundary probability's side: 0 for the bottom of the support, 1 for the top, None for neither."""
    at0, at1 = p == (-INF if log_p else 0.0), p == (0.0 if log_p else 1.0)
    return None if not (at0 or at1) else (0 if at0 == lower else 1)


def dbinom(x, n, p, log_):
    if _nonint(n) or n < 0 or not 0 <= p <= 1:
        return NAN
    if _nonint(x):
        _notes.append("non-integer x = %f" % x)
        return -INF if log_ else 0.0
    if x < 0 or math.isinf(x):
        return -INF if log_ else 0.0
    x = float(round(x))
    if math.isinf(n):
        # (an infinite size: all mass at 0 when p is 0, else none at any finite x)
        return (0.0 if x == 0 else -INF) if log_ and p == 0 else (1.0 if x == 0 else 0.0) if p == 0 else \
            (-INF if log_ else 0.0)
    n = float(round(n))
    if x > n:
        return -INF if log_ else 0.0
    return _dbinom_raw(x, n, p, 1.0 - p, log_)


def pbinom(x, n, p, lower, log_p):
    if _nonint(n):
        _notes.append("non-integer n = %f" % n)
        return NAN
    if math.isinf(n) or n < 0 or not 0 <= p <= 1:
        return NAN
    if x < 0:
        return _logp(0.0, lower, log_p)
    n = float(round(n))
    # (q to the integer below it, though within 1e-7 of the one above counts as that one)
    x = math.floor(x + 1e-7) if not math.isinf(x) else INF
    if x >= n or p == 0:
        return _logp(1.0, lower, log_p)
    if p == 1:
        return _logp(0.0, lower, log_p)
    return _binom_tail(int(x), n, p, lower, log_p)


def qbinom(pr, n, p, lower, log_p):
    if not _in01(pr, log_p) or math.isinf(n):
        return NAN
    n = float(round(n))
    if n < 0 or not 0 <= p <= 1:
        return NAN
    side = _at01(pr, lower, log_p)
    if side is not None:
        return float(n) if side else 0.0
    if p == 0 or n == 0:
        return 0.0
    if p == 1:
        return float(n)
    if log_p and pr < LOG_DBL_MIN:
        # (R's own binomial tails underflow there, with warnings and quantiles that depend on where they do)
        raise NotSupported("qbinom() of a log probability below log(2^-1022)")
    sigma = math.sqrt(n * p * (1 - p))
    y = _search(lambda y: _binom_tail(y, n, p, lower, log_p), n * p, sigma, (1 - 2 * p) / sigma, n, pr, lower, log_p)
    if y > 2.0 ** 53:
        # (past 2^53 the counts have no integer neighbours, and where R's own search lands isn't documented)
        raise NotSupported("a binomial quantile past 2^53")
    return y


def dpois(x, lam, log_):
    if lam < 0:
        return NAN
    if _nonint(x):
        _notes.append("non-integer x = %f" % x)
        return -INF if log_ else 0.0
    if x < 0 or math.isinf(x) or math.isinf(lam):
        return -INF if log_ else 0.0
    # (rounded first: x within the tolerance of 0 is 0)
    x = float(round(x))
    if lam == 0:
        return (0.0 if x == 0 else -INF) if log_ else (1.0 if x == 0 else 0.0)
    return _dpois_raw(x, lam, log_)


def ppois(x, lam, lower, log_p):
    if lam < 0:
        return NAN
    # (in R's order: an infinite q has all the mass below it, even for an infinite lambda)
    if x < 0:
        return _logp(0.0, lower, log_p)
    if math.isinf(x) or lam == 0:
        return _logp(1.0, lower, log_p)
    if math.isinf(lam):
        return _logp(0.0, lower, log_p)
    # (as pbinom: q within 1e-7 below an integer counts as it)
    return _pois_tail(int(math.floor(x + 1e-7)), lam, lower, log_p)


def qpois(pr, lam, lower, log_p):
    if not _in01(pr, log_p) or lam < 0 or math.isinf(lam):
        return NAN
    if lam == 0:
        return 0.0
    side = _at01(pr, lower, log_p)
    if side is not None:
        return INF if side else 0.0
    sigma = math.sqrt(lam)
    return _search(lambda y: _pois_tail(y, lam, lower, log_p), lam, sigma, 1 / sigma, INF, pr, lower, log_p)


# ---------------------------------------------------------------- Student t and F

def _cdf_boundary(at_top, lower, log_p):
    hit = at_top == lower
    return (0.0 if hit else -INF) if log_p else float(hit)


def pt(x, df, lower, log_p):
    if df <= 0:
        return NAN
    if math.isinf(x):
        return _cdf_boundary(x > 0, lower, log_p)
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
        return _cdf_boundary(x > 0, lower, log_p)
    if df1 == df2 == INF:
        if x == 1:
            return -LN2 if log_p else 0.5
        return _cdf_boundary(x > 1, lower, log_p)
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
