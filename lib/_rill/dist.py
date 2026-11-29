"""Distributions (design/rill.md §4): the d, p and q functions of the normal, uniform and exponential families.

What each returns, warns and refuses is R 4.5.3's (rill-tests/dist/).  The arguments recycle to the longest; the
result takes its attributes from the first argument, in formal order, as long as the result; a missing argument
gives NA if any argument is NA, else NaN; and a NaN computed from arguments with no missing
value is R's "NaNs produced" warning, once per call.

The numerics are published algorithms on Python's math module: the normal tail from erfc near the centre and,
beyond, from the scaled erfc's continued fraction times exp(-x^2/2) with x^2 split exactly (so x's rounding isn't
amplified); the normal quantile by Wichura's AS 241 (PPND16), refined by Newton steps on log pnorm in the tail
beyond its range.  The runtime's special functions
(lib/_special.py) import NumPy at load, so they are not used here.
"""

import math

from .eval import NotSupported, RError
from .values import NULL, Lang, RList, RVector, sym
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
        prob, lp, l1mp = p, _ln(p), _ln1p(-p)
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


# ---------------------------------------------------------------- the builtins

def _d(fn, formals):
    return lambda sess, call, args: _apply(sess, call, args, formals, [("log", False)], fn)


def _pq(fn, formals):
    return lambda sess, call, args: _apply(sess, call, args, formals, [("lower.tail", True), ("log.p", False)], fn)


_NORM = [("mean", 0.0), ("sd", 1.0)]
_UNIF = [("min", 0.0), ("max", 1.0)]
_EXP = [("rate", 1.0)]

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
}
