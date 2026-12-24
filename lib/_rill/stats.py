"""Descriptive statistics (design/rill.md A3): median, quantile, var, sd, fivenum, IQR, mad and summary of
numeric vectors, as R 4.5.3 gives them (rill-tests/stats/test_2.R); imported at the first call (rill-more).

What R gives, observed:

- quantile: Hyndman and Fan's nine types (R's help).  For types 4 to 9 the position is a + p (n + 1 - a - b)
  (a = b = 1 for type 7, 1/3 for type 8, 3/8 for type 9; a = 0, b = 1 for type 4; 1/2 for type 5; 0 for type
  6), j = floor(position (1 + fuzz)) and g = position - j, set to 0 below fuzz (fuzz = 4 eps, 0 for type 7); a
  position before the first or past the last order statistic gives it; otherwise x[j] when g is 0 or x[j] equals
  x[j + 1], else (1 - g) x[j] + g x[j + 1].  Types 1 to 3: the position n p (n p - 1/2 for type 3), j the same,
  g not fuzzed, gamma R's help's 0, 1/2 or 1, the order statistic itself for gamma 0 or 1 and 0.5 x[j] + 0.5
  x[j + 1] for type 2's 1/2.  Probabilities within 100 eps outside [0, 1] are moved to it; the names are the
  percentages to `digits` significant digits in fixed notation, without trailing zeros (NA's name is empty).
- median: x[NA_integer_] for an NA (na.rm = FALSE) or no values; an odd length's middle element in x's own type
  (TRUE for logicals); else the mean of the two middle ones (_middle_two).
- var, cov and cor: the doubles nearest to the exact values, by exact integers (below); sd is var's root.  Strings and
  complex numbers are coerced as as.double coerces them, with R's warnings.
- var, cor and cov, their arguments (R's help page of cor, rill-tests/stats/test_21.R): use is read first, then method,
  then x and y: their types, their lengths, empty inputs, missing values.  "everything" gives NA for a missing value,
  "all.obs" an error, "complete.obs" and "na.or.complete" drop its row (an error and NA with none left), and
  "pairwise.complete.obs" gives NA with no pair left.  na.rm only chooses var's use when use isn't given.
- fivenum: Tukey's hinges, 0.5 (x[floor(d)] + x[ceiling(d)]) for d = 1, floor((n + 3) / 2) / 2, (n + 1) / 2 and
  their mirrors, in the sorted x with its names.  IQR: the two quartiles' difference.  mad: the constant times the
  (low, high or usual) median of the absolute deviations from the centre, which defaults to the median of x after
  its NAs are dropped.
- summary: a numeric vector's quartiles, mean and NA count (class summaryDefault), printed with digits =
  max(3, digits - 3): the finite values rounded to digits + 4 decimal digits below the largest, an NA count
  among them (zapsmall), then a named numeric vector whose NA and NaN print blank, or with an NA count, each
  value formatted and the count apart; a logical vector's counts; anything else's length, class and mode.
  round() of R 4: the nearer of floor(x 10^d) / 10^d and the next, ties to the even one, and x itself when 10^-d
  is within about six units in the last place of x.

Memory (design §8.5): each reserves its peak before it computes: a sorted copy of x as doubles and the result.
"""

import bisect
import contextlib
import fractions
import math

from . import mem
from .eval import PLAIN, LazyArg, NotSupported, RError, _condition, method_call, plain_error, user_call
from .summary import _ld_mean, _mean
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym, has_class, sym

EPS = 2.220446049250313e-16
FUZZ = 4 * EPS
# (types 4 to 9: Hyndman and Fan's a and b)
AB = {4: (0.0, 1.0), 5: (0.5, 0.5), 6: (0.0, 0.0), 7: (1.0, 1.0), 8: (1 / 3, 1 / 3), 9: (3 / 8, 3 / 8)}
SUMMARY_NAMES = ("Min.", "1st Qu.", "Median", "Mean", "3rd Qu.", "Max.")
# (the blank counts of a factor without levels, one for each whole number maxsum is below zero: Rill's own bound)
MAX_BLANKS = 1000


# ---------------------------------------------------------------- arguments

def _arg(args, name, default=MISSING):
    for n, v in args:
        if n == name:
            return v
    return default


def _missing(e):
    return e is None or e != e


def _is_factor(v):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return cls is not None and "factor" in cls.data


def _flag(v, what):
    """A logical argument as `if` reads it; NA and other values are refused."""
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and v.data and not _missing(v.data[0]):
        return bool(v.data[0])
    raise NotSupported("%s other than TRUE or FALSE" % what)


def _number(v, what):
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and not _missing(v.data[0]):
        return float(v.data[0])
    raise NotSupported("%s other than one number" % what)


def _numeric_elements(x):
    """A logical, integer or double vector's elements as floats (None for NA)."""
    return [None if e is None else float(e) for e in x.data]


def _numeric(x, what):
    """_numeric_elements of a plain (or named) logical, integer or double vector; anything else is refused."""
    if not isinstance(x, RVector) or x.type not in ("logical", "integer", "double") or _is_factor(x):
        raise NotSupported("%s of this kind of value" % what)
    if x.attrs and set(x.attrs) - {"names"}:
        raise NotSupported("%s of a value with attributes" % what)
    return _numeric_elements(x)


def _as_double(sess, x, call):
    """as.double(x)'s elements for var and sd (None for NA), with as.double's warnings under `call`."""
    if x.type == "character":
        from .access import _parse_number
        out, bad = [], False
        for s in x.data:
            e = _parse_number(s)
            if e is False:
                e, bad = None, True
            out.append(e)
        if bad:
            sess.warn("NAs introduced by coercion", call)
        return out
    if x.type == "complex":
        from .values import cplx_na
        # (only a value that isn't NA, by is.na(): one with a NaN part is NA, its imaginary part not "discarded")
        if any(not cplx_na(z) and z.real == z.real and z.imag == z.imag and z.imag != 0 for z in x.data):
            sess.warn("imaginary parts discarded in coercion", call)
        # (a NaN in either part is NA, as R's as.double: as.double(complex(real = 1, imaginary = NaN)) is NA)
        return [None if cplx_na(z) or z.real != z.real or z.imag != z.imag else z.real for z in x.data]
    return _numeric_elements(x)


# ---------------------------------------------------------------- rounding

def round_digits(x, d):
    """R 4's round(x, d) for a double x and an integer d."""
    if x != x or x in (math.inf, -math.inf) or x == 0:
        return x
    # (10^-d within about six units in the last place of x, a subnormal's 2^-1074: x is its own rounding)
    ulp = max(math.frexp(x)[1] - 53, -1074)
    if -d - ulp * math.log10(2) < math.log10(6.3):
        return x
    if d < -330:
        return math.copysign(0.0, x)
    ax = abs(x)
    if d > 300:
        # (10^d past the doubles: the candidates computed exactly, each rounded once; R 4.5.3's are within a few
        # units in the last place of these, which digits = 4's printing doesn't show)
        p = fractions.Fraction(10) ** d
        i = math.floor(fractions.Fraction(ax) * p)
        lo, hi = float(i / p), float((i + 1) / p)
    else:
        p = 10.0 ** d
        i = math.floor(ax * p)
        lo, hi = i / p, (i + 1) / p
    dl, dh = ax - lo, hi - ax
    r = lo if dl < dh else hi if dh < dl else (lo if i % 2 == 0 else hi)
    return math.copysign(r, x)


def signif_digits(x, d):
    """signif(x, d): round(x, d - ceiling(log10(|x|))), R's help's rule."""
    if x != x or x in (math.inf, -math.inf) or x == 0:
        return x
    return round_digits(x, d - math.ceil(math.log10(abs(x))))


def zapsmall(vals, digits):
    """zapsmall(x, digits) of the finite values, the others kept."""
    fin = [abs(v) for v in vals if v is not None and v == v and v not in (math.inf, -math.inf)]
    if not fin:
        return list(vals)
    mx = max(fin)
    # (R 4.5.3 rounds log10 of the largest: zapsmall(c(0.123456789, 9.99), 5) keeps 4 decimals, 1.23's 5)
    d = max(0, digits - round(math.log10(mx))) if mx > 0 else digits
    return [v if v is None or v != v or v in (math.inf, -math.inf) else round_digits(v, d) for v in vals]


# ---------------------------------------------------------------- quantile

def _position(n, p, t):
    """The type-t quantile at p (a number in [0, 1]) of n >= 1 order statistics: (j, j + 1, gamma), 1-based and
    within 1..n; the quantile is x[j] for gamma 0, x[j + 1] for 1, else (1 - gamma) x[j] + gamma x[j + 1]."""
    fz = 0.0 if t == 7 else FUZZ
    if t <= 3:
        pos = n * p - 0.5 if t == 3 else n * p
        j = math.floor(pos * (1 + fz))
        g = pos - j
        gam = (1.0 if g > 0 else 0.0) if t == 1 else (1.0 if g > 0 else 0.5) if t == 2 else \
            (0.0 if g == 0 and j % 2 == 0 else 1.0)
    else:
        a, b = AB[t]
        pos = a + p * (n + 1 - a - b)
        j = math.floor(pos * (1 + fz))
        g = pos - j
        if g < fz:
            g = 0.0
        if j < 1:
            return 1, 1, 0.0
        if j >= n:
            return n, n, 0.0
        gam = g
    return min(max(j, 1), n), min(max(j + 1, 1), n), gam


def _quantile1(x, p, t):
    """The type-t quantile at p of the sorted floats x (n >= 1)."""
    if p is None or p != p:
        return p
    j, k, gam = _position(len(x), p, t)
    lo, hi = x[j - 1], x[k - 1]
    if gam == 0:
        return lo
    if gam == 1:
        return hi
    if lo == hi:
        return lo
    if gam == 0.5:
        return 0.5 * lo + 0.5 * hi
    return (1 - gam) * lo + gam * hi


def _string_quantiles(xs, probs, t):
    """Quantiles of sorted strings: types 1 and 3 pick order statistics (an NaN probability gives "NaN", R's NaN
    as a string); type 7 is R's arithmetic error."""
    n = len(xs)
    if t == 7 and n:
        raise _quantile_error()
    if t not in (1, 3):
        raise NotSupported("quantile() of strings with type %d" % t)
    out = []
    for p in probs:
        if p is None:
            out.append(None)
        elif p != p:
            out.append("NaN")
        elif n == 0:
            out.append(None)
        else:
            j, k, gam = _position(n, p, t)
            out.append(xs[(k if gam == 1 else j) - 1])
    return out


def _quantile_error():
    err = RError("non-numeric argument to binary operator", PLAIN)
    err.frames = ("quantile", "quantile.default")
    return err


def pct_name(p, digits):
    """formatC(100 p, format = "fg", digits) and "%": fixed notation, `digits` significant, no trailing zeros."""
    if p is None or p != p:
        return ""
    v = 100.0 * p
    if v == 0:
        return "0%"
    mant, ex = ("%.*e" % (digits - 1, abs(v))).split("e")
    ex = int(ex)
    ds = mant.replace(".", "").rstrip("0") or "0"
    if ex + 1 > digits:
        # (an integer part longer than digits is kept whole: 25.5 at one digit is 26, R 4.5.3)
        return ("-" if v < 0 else "") + "%.0f" % abs(v) + "%"
    if ex >= 0:
        s = ds + "0" * (ex + 1 - len(ds)) if len(ds) <= ex + 1 else ds[:ex + 1] + "." + ds[ex + 1:]
    else:
        s = "0." + "0" * (-ex - 1) + ds
    return ("-" if v < 0 else "") + s + "%"


def _digits(sess, v, call):
    """quantile's digits, read only for names (R 4.5.3's checks, then formatC's limit of 50 with its warning, and
    its whole number)."""
    def stop(text):
        err = RError("%s is not TRUE" % text, call)
        err.frames = ("quantile", "quantile.default", "stopifnot")
        return err
    if not isinstance(v, RVector) or v.type not in ("integer", "double") or _is_factor(v):
        raise stop("is.numeric(digits)")
    if len(v.data) != 1:
        raise NotSupported("quantile(digits =) other than one number")
    d = v.data[0]
    if _missing(d) or d < 1:
        raise stop("digits >= 1")
    if d > 50:
        sess.warn("'digits' reduced to 50", PLAIN)
        return 50
    return int(d)


def _type(v, call):
    """quantile's type: a number 1 to 9 (R 4.5.3: a logical or a string is its error too)."""
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and not _missing(v.data[0]) \
            and v.data[0] in range(1, 10) and not _is_factor(v) and not _is_time(v):
        # (a factor, a Date and a time difference aren't numeric: "r8-type-classes")
        return int(v.data[0])
    if isinstance(v, RVector) and len(v.data) == 1:
        raise RError("'type' must be an integer in 1..9", call)
    raise NotSupported("quantile(type =) other than one value")


def _probs(v, call, t):
    if v is NULL:
        return []
    if isinstance(v, RVector) and v.type == "character" and not v.attrs:
        # (strings: R's range check compares them as strings, then its arithmetic on them is the error)
        from .collate import key
        lo, hi = key("-2.22044604925031e-14"), key("1.00000000000002")
        if any(p is not None and (key(p) < lo or key(p) > hi) for p in v.data):
            raise RError("'probs' outside [0,1]", call)
        raise _quantile_error()
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or _is_factor(v):
        raise NotSupported("quantile(probs =) other than numbers")
    ps = [None if e is None else float(e) for e in v.data]
    eps = 100 * EPS
    if any(p is not None and p == p and (p < -eps or p > 1 + eps) for p in ps):
        raise RError("'probs' outside [0,1]", call)
    return [p if p is None or p != p else min(1.0, max(0.0, p)) for p in ps]


def _quantiles(sess, x, probs, na_rm, t, call, what="quantile"):
    """The type-t quantiles of x's elements (floats, None for NA) at probs: (floats, None for NA)."""
    if na_rm:
        x = [e for e in x if not _missing(e)]
    elif any(_missing(e) for e in x):
        raise RError("missing values and NaN's not allowed if 'na.rm' is FALSE", call)
    if not x:
        return [None if p is None else (None if p == p else p) for p in probs]
    xs = _sorted_numbers(x)
    return [_quantile1(xs, p, t) for p in probs]


def quantile(sess, call, args):
    x = _arg(args, "x")
    for name, _ in args:
        if name == "fuzz":
            raise NotSupported("quantile(fuzz =)")
    mcall = method_call(call, "quantile.default")
    if _is_factor(x):
        if "ordered" not in x.attrs["class"].data:
            raise RError("(unordered) factors are not allowed", mcall)
        raise NotSupported("quantile() of an ordered factor")
    if x is NULL:
        x = RVector("double", [])
    if _is_time(x) and has_class(x, "difftime"):
        from .dates import numbers, restore
        return restore(quantile(sess, call, [(name, numbers(v) if v is x else v) for name, v in args]), x)
    if not isinstance(x, RVector) or (x.attrs and set(x.attrs) - {"names", "dim", "dimnames"}):
        raise NotSupported("quantile() of this kind of value")
    na_rm = _arg(args, "na.rm")
    na_rm = False if na_rm is MISSING else _flag(na_rm, "quantile(na.rm =)")
    from .values import cplx_na
    missing = (lambda e: e is None) if x.type == "character" else \
        (lambda z: cplx_na(z) or z != z) if x.type == "complex" else _missing
    if not na_rm and any(missing(e) for e in x.data):
        raise RError("missing values and NaN's not allowed if 'na.rm' is FALSE", mcall)
    t = _arg(args, "type")
    t = 7 if t is MISSING else _type(t, mcall)
    probs = _arg(args, "probs")
    probs = [0.0, 0.25, 0.5, 0.75, 1.0] if probs is MISSING else _probs(probs, mcall, t)
    names = _arg(args, "names")
    names = True if names is MISSING else _flag(names, "quantile(names =)")
    digits = _arg(args, "digits")
    digits = 7 if digits is MISSING or not (names and probs) else _digits(sess, digits, mcall)
    if x.type == "complex":
        raise NotSupported("quantile() of complex numbers")
    rtype = "character" if x.type == "character" else "double"
    with mem.reserve(len(probs), rtype, (len(x.data), rtype), *([(len(probs), "character")] if names else [])):
        attrs = {"names": RVector("character", [pct_name(p, int(digits)) for p in probs])} if names and probs else None
        if x.type == "character":
            from .collate import key
            xs = sorted((e for e in x.data if e is not None), key=key)
            return RVector("character", _string_quantiles(xs, probs, t), attrs)
        q = _quantiles(sess, _numeric_elements(x), probs, na_rm, t, mcall)
        return RVector("double", q, attrs)


# ---------------------------------------------------------------- median

# (this many numbers sort on the runtime's stable argsort, kernels.py: the same order as sorted())
KERNEL_MIN = 256


def _kernels_on():
    from .kernels import ON
    return ON


def _sorted_numbers(vals):
    if len(vals) < KERNEL_MIN or not _kernels_on():
        return sorted(vals)
    from .kernels import stable_sorted
    out = stable_sorted(vals)
    return sorted(vals) if out is None else out


def _middle_two(a, b):
    """The mean of two doubles, neither NaN, rounded once to nearest even; either may be infinite (-Inf and Inf: NaN).

    The sum of two doubles is a multiple of 2^-1074.  Below 2^-1021 in size it is a double, so exact, and only the halving
    rounds.  From there on the sum rounds once (Goldberg, "What every computer scientist should know about floating-point
    arithmetic", IEEE operations), and its half, a normal number, is exact.  If the sum of finite a and b overflows, both are at least
    2^970 in size, so their halves are exact and only the halves' sum rounds.  A zero sum's mean is 0, for two -0
    too, as R's (vec/test_90.R mean-limits); -2^-1074 and 0 have the mean -0, to which it rounds."""
    s = a + b
    if math.isinf(s) and not math.isinf(a) and not math.isinf(b):
        return a / 2 + b / 2
    return s / 2 if s else 0.0


def _median_values(vals, typ):
    """The median of non-missing values (floats or the type's own elements) as (type, element)."""
    n = len(vals)
    if n == 0:
        return typ, None
    xs = _sorted_numbers(vals)
    half = (n + 1) // 2
    if n % 2:
        return typ, xs[half - 1]
    return "double", _middle_two(float(xs[half - 1]), float(xs[half]))


def median(sess, call, args):
    x = _arg(args, "x")
    na_rm = _arg(args, "na.rm")
    na_rm = False if na_rm is MISSING else _flag(na_rm, "median(na.rm =)")
    if x is NULL:
        return NULL
    if _is_factor(x):
        raise RError("need numeric data", method_call(call, "median.default"))
    if not isinstance(x, RVector):
        raise NotSupported("median() of this kind of value")
    if _is_time(x):
        # (the median of the numbers, with the class and unit, R 4.5.3)
        from .dates import numbers, restore
        out = median(sess, call, [(name, numbers(v) if v is x else v) for name, v in args])
        return restore(RVector(out.type, out.data), x)
    if x.type in ("character", "complex"):
        return _median_other(sess, x, na_rm)
    if x.attrs and set(x.attrs) - {"names", "dim", "dimnames"}:
        raise NotSupported("median() of a value with attributes")
    with mem.reserve(1, "double", (len(x.data), "double")):
        data = x.data
        if na_rm:
            data = [e for e in data if not _missing(e)]
        elif any(_missing(e) for e in data):
            return RVector(x.type, [None])
        typ, e = _median_values(data, x.type)
        return RVector(typ, [e])


def _median_other(sess, x, na_rm):
    """median() of strings (in R's collation; an even count is mean's warning and NA) or complex numbers (ordered
    by real, then imaginary part; an even count's two middle ones averaged part by part)."""
    from .values import cplx_na, cplx_of
    # (a complex number with a NaN part is missing too, as is.na() says: median(complex(real = 1, imaginary = NaN)) is NA)
    missing = (lambda e: e is None) if x.type == "character" else \
        (lambda z: cplx_na(z) or z.real != z.real or z.imag != z.imag)
    with mem.reserve(1, x.type, (len(x.data), x.type)):
        data = [e for e in x.data if not missing(e)] if na_rm else x.data
        if not data or any(missing(e) for e in data):
            return RVector(x.type, [None])
        n = len(data)
        if x.type == "character":
            if n % 2 == 0:
                sess.warn("argument is not numeric or logical: returning NA", PLAIN)
                return RVector("double", [None])
            from .collate import key
            return RVector("character", [sorted(data, key=key)[n // 2]])
        xs = sorted(data, key=lambda z: (z.real, z.imag))
        if n % 2:
            return RVector("complex", [xs[n // 2]])
        a, b = xs[n // 2 - 1], xs[n // 2]
        return RVector("complex", [cplx_of(_middle_two(a.real, b.real), _middle_two(a.imag, b.imag))])


# ---------------------------------------------------------------- the numbers of var, sd, cov and cor
#
# Derived from the definition (R's help page of cor, Details: denominator n - 1).  With S_xy = sum (x - mean x)(y - mean y)
#     n S_xy = n sum x y - (sum x)(sum y) = N_xy,   cov = N_xy / (n (n - 1)),   cor = N_xy / sqrt(N_xx N_yy).
# Finite doubles are integers times one power of two, so every N is an exact Python integer: no mean is rounded, nothing
# cancels, overflows or underflows.  The only error is the last step's: one integer division rounded to a double (half to
# even), or one integer square root whose last bit says whether it was exact, then that division.  So each result is the
# double nearest to the exact value, an error of at most half a unit in the last place (DLMF 3.1(i): 2^-53 relatively);
# only sd is the root of the variance so rounded (column_sd).

# The time limit.  Its purpose is that a call which would run for minutes is refused before it starts; one under a minute
# is not, and Stop ends it (every long loop here is a Python loop).  The seconds are _exact_seconds' and
# _kendall_seconds' estimates, from rates measured on Dec 23, 2026.
EXACT_SECONDS = 60.0
# (the least normal double, 2^-1022)
MIN_NORMAL = 2.2250738585072014e-308
# (bytes for each number that the callers reserve beside its copy as a double, whose 64 hold its float and list slot
# with room to spare: together they hold its exact integer too, of up to 120 bits; _exact_work reserves for wider ones)
INTEGER_BYTES = 24


def _exponents(xs):
    """(the exponent of the least unit, the bits an integer needs) of finite doubles; None with an infinite one."""
    hi = max(map(abs, xs), default=0.0)
    if hi == math.inf:
        return None
    if hi == 0.0:
        return 0, 1
    lo = math.frexp(min(filter(None, map(abs, xs))))[1]
    return lo - 53, math.frexp(hi)[1] - lo + 53


def _exact_seconds(n, columns, products, bits):
    """The estimated seconds for `products` pairs among `columns` columns of n numbers whose integers have `bits` bits:
    0.5 microseconds and 0.8 for each 1000 bits to convert a number, 0.2 and 0.24 for each million bits^2 for a product,
    8 and 8 for each million bits^2 for a pair's quotient and root.  Measured on the engine under Node with integers of
    71, 465 and 2150 bits (the most there are): 0.42, 0.87 and 2.2 a number; 0.19, 0.38 and 1.23 a product; 4 to 12, 4 to
    8 and 18 to 41 a pair of columns of 2 numbers.  CPython 3.14 took a third to all of that."""
    square = bits * bits
    return (n * ((0.5e-6 + 0.8e-9 * bits) * columns + (0.2e-6 + 0.24e-12 * square) * products)
            + (8e-6 + 8e-12 * square) * products)


def _in_time(what, seconds):
    if seconds > EXACT_SECONDS:
        raise NotSupported("%s of this many numbers" % what)


def _exact_work(what, n, columns, products, bits):
    """A reservation for the columns' integers; a call estimated at more than EXACT_SECONDS is refused, not started."""
    _in_time(what, _exact_seconds(n, columns, products, bits))
    # (an int takes 4 bytes for each 30 bits: those past INTEGER_BYTES' 120 bits)
    wide = n * columns * 4 * max(0, (bits + 29) // 30 - 4)
    return mem.reserve(1 if wide else 0, "double", extra_bytes=wide)


def _exact_column(xs, unit):
    """(integers, their sum, unit) with x = integer 2^unit."""
    if -1022 <= -unit <= 1000 and max(map(abs, xs)) < math.ldexp(1.0, min(1023 + unit, 1023)):
        # (a product by a power of two is exact)
        scale = math.ldexp(1.0, -unit)
        out = [int(x * scale) for x in xs]
    else:
        out = [int(m * 9007199254740992.0) << (k - 53 - unit) if m else 0 for m, k in map(math.frexp, xs)]
    return out, sum(out), unit


def _centred(p, q):
    """N_xy, in units of 2^(p's + q's)."""
    total = 0
    for a, b in zip(p[0], q[0]):
        total += a * b
    return len(p[0]) * total - p[1] * q[1]


# (from this many columns on, _all_centred's one pass a column is quicker than _centred's one a pair: 0.05 microseconds a
# product for 1000 x 300 on the engine beside 0.19, but 0.43 for 20000 x 16)
PACKED_COLUMNS = 50
# (wider integers, of numbers of very different sizes, are multiplied pair by pair)
PACKED_BITS = 120


def _all_centred(cs, bits):
    """N_xy of every two of the exact columns cs, a list for each column of those with itself and the later ones.

    N_xy doesn't change when a constant is taken from a column, so each column counts from its least number.  With the
    later columns' numbers y_i, z_i, ... of row i as the digits of one integer R_i to a base above any sum of products,
    sum x_i R_i has the digits sum x y, sum x z, ...: one multiplication a row for all of them."""
    n = len(cs[0][0])
    least = [min(c[0]) for c in cs]
    sums = [c[1] - n * m for c, m in zip(cs, least)]
    size = (2 * (bits + 1) + n.bit_length() + 7) // 8
    with mem.reserve(0, "double", extra_bytes=2 * n * (64 + len(cs) * size * 16 // 15)):
        rows = [int.from_bytes(b"".join([(v - m).to_bytes(size, "little") for v, m in zip(row, least)]), "little")
                for row in zip(*[c[0] for c in cs])]
        out = []
        for i, c in enumerate(cs):
            total, m = 0, least[i]
            for a, b in zip(c[0], rows):
                total += (a - m) * b
            digits = total.to_bytes(size * (len(cs) - i), "little")
            out.append([n * int.from_bytes(digits[k * size:(k + 1) * size], "little") - sums[i] * sums[i + k]
                        for k in range(len(cs) - i)])
            rows = [b >> 8 * size for b in rows]
    return out


def _nearest(num, den, e):
    """num 2^e / den rounded once (int / int is correctly rounded, also below the normal range)."""
    try:
        return (num << e) / den if e >= 0 else num / (den << -e)
    except OverflowError:
        return -math.inf if num < 0 else math.inf


def _nearest_root(num, den, e):
    """sqrt(num 2^e / den) rounded once, num >= 0: the root to at least 65 bits and one more bit, set when anything is
    left over, which decides every later rounding rightly."""
    k = max(0, 132 + den.bit_length() - num.bit_length())
    k += (e - k) & 1
    q, left = divmod(num << k, den)
    r = math.isqrt(q)
    return _nearest(r << 1 | (left != 0 or r * r != q), 1, (e - k) // 2 - 1)


def _correlation(nxy, nxx, nyy):
    """N_xy / sqrt(N_xx N_yy), N_xx and N_yy > 0.  Within [-1, 1] by the Cauchy-Schwarz inequality (DLMF 1.7.1), which
    holds for the exact integers; 1 and -1 for proportional deviations."""
    r = _nearest_root(nxy * nxy, nxx * nyy, 0)
    return -r if nxy < 0 else r


def _columns(what, columns, products):
    """(a reservation, the exact columns): None for a column with an infinite value, whose mean and deviations aren't
    numbers."""
    shapes = [_exponents(c) for c in columns]
    held = _exact_work(what, len(columns[0]), len(columns), products, max([s[1] for s in shapes if s], default=1))
    return held, shapes


def column_covariance(xs, ys):
    """The covariance of n >= 2 pairs of doubles, no NA or NaN: the double nearest to the exact one, NaN with an
    infinite value."""
    held, shapes = _columns("the covariance", [xs, ys], 1)
    if None in shapes:
        return math.nan
    with held:
        p, q = _exact_column(xs, shapes[0][0]), _exact_column(ys, shapes[1][0])
        return _nearest(_centred(p, q), len(xs) * (len(xs) - 1), p[2] + q[2])


def _one_column(xs, finish):
    held, (shape,) = _columns("the variance", [xs], 1)
    if shape is None:
        return math.nan
    with held:
        p = _exact_column(xs, shape[0])
        return finish(_centred(p, p), len(xs) * (len(xs) - 1), 2 * p[2])


def column_variance(xs):
    """The variance of n >= 2 doubles, no NA or NaN: the double nearest to the exact one, NaN with an infinite value."""
    return _one_column(xs, _nearest)


def column_sd(xs):
    """The standard deviation of n >= 2 doubles, no NA or NaN; NaN with an infinite value.  The root of
    column_variance(xs), so that sd(x) == sqrt(var(x)) (R's help page of sd: var is its square; R 4.5.3:
    stats/test_13.R, sd-root-of-var).  Where the variance overflows or is below the normal doubles, the double nearest
    to the exact root (cor-tiny-and-huge there)."""
    def root(num, den, e):
        v = _nearest(num, den, e)
        return math.sqrt(v) if MIN_NORMAL <= v < math.inf else _nearest_root(num, den, e)
    return _one_column(xs, root)


def _of_one_vector(vals, na_rm, column):
    """var() or sd() of a vector: None (NA) with a missing value or for fewer than two values."""
    if any(map(_missing, vals)):
        if not na_rm:
            return None
        vals = [v for v in vals if not _missing(v)]
    return column(vals) if len(vals) > 1 else None


def _var(vals, na_rm):
    """var() of a list of doubles, None for NA (for lm.py)."""
    return _of_one_vector(vals, na_rm, column_variance)


def _correlations(columns, cor, own_pairs=False):
    """The covariances or correlations of p columns of n doubles (None: an infinite value makes them NaN), a p x p list
    by columns; NA for n < 2 (help, Details).  A constant column's correlations are NA, also beside an infinite value,
    and the diagonal is 1 (R 4.5.3: stats/test_3.R, cor-matrix-clamped-and-constant; df/test_85.R, hold8-94);
    with own_pairs it is computed as the others are."""
    p, n = len(columns), len(columns[0])
    if n < 2:
        return [None] * (p * p)
    held, shapes = _columns("%s()" % ("cor" if cor else "cov"), columns, p * (p + 1) // 2)
    out = [math.nan] * (p * p)
    with held:
        cs = [s and _exact_column(c, s[0]) for c, s in zip(columns, shapes)]
        finite = [i for i, c in enumerate(cs) if c]
        bits = max([shapes[i][1] for i in finite], default=0)
        packed = None
        if len(finite) >= PACKED_COLUMNS and bits <= PACKED_BITS:
            packed = dict(zip(finite, _all_centred([cs[i] for i in finite], bits)))
            place = {i: k for k, i in enumerate(finite)}
        own = [c and (packed[i][0] if packed else _centred(c, c)) for i, c in enumerate(cs)]
        for i in range(p):
            for j in range(i, p):
                if cor and i == j and not own_pairs:
                    r = 1.0
                elif cor and (own[i] == 0 or own[j] == 0):
                    r = None
                elif cs[i] is None or cs[j] is None:
                    continue
                else:
                    nxy = own[i] if i == j else packed[i][place[j] - place[i]] if packed else _centred(cs[i], cs[j])
                    r = _correlation(nxy, own[i], own[j]) if cor else _nearest(nxy, n * (n - 1), cs[i][2] + cs[j][2])
                out[i + j * p] = out[j + i * p] = r
    return out


def column_correlation(xs, ys):
    """The correlation of n >= 2 pairs of doubles, no NA or NaN: the double nearest to the exact one, None when either
    list is constant, else NaN with an infinite value."""
    return _correlations([xs, ys], True)[2]


def _kendall_seconds(n, pairs=1):
    """The estimated seconds for `pairs` pairs of columns of n numbers: 4 microseconds a number for the sort and the two
    searches, and 7e-11 n for its place in the list (400,000 numbers: 10.6 s in CPython 3.14, 8.7 on the engine)."""
    return pairs * n * (4e-6 + 7e-11 * n)


def _kendall_counts(xs, ys):
    """Sums over the ordered pairs i, j of sign(x_i - x_j) sign(y_i - y_j), and of either's squares.

    Each pair with x_i > x_j is counted at i: +1 for a lesser y_j, -1 for a greater one.  So the numbers are taken in the
    order of x, and the y of all those with a lesser x are held in a sorted list, where two searches count both kinds."""
    n = len(xs)
    _in_time('method = "kendall"', _kendall_seconds(n))
    with mem.reserve(0, "double", (n, "double")):
        order = sorted(range(n), key=xs.__getitem__)
        lesser, count, i = [], 0, 0
        while i < n:
            j = i
            while j < n and xs[order[j]] == xs[order[i]]:
                y = ys[order[j]]
                count += bisect.bisect_left(lesser, y) + bisect.bisect_right(lesser, y) - len(lesser)
                j += 1
            for k in range(i, j):
                bisect.insort_right(lesser, ys[order[k]])
            i = j
        return 2 * count, _unequal([xs[k] for k in order]), _unequal(lesser)


def _unequal(ordered):
    """The ordered pairs i, j of a sorted list whose numbers differ."""
    n = len(ordered)
    out, i = n * n, 0
    while i < n:
        j = i
        while j < n and ordered[j] == ordered[i]:
            j += 1
        out -= (j - i) * (j - i)
        i = j
    return out


def kendall_covariance(xs, ys):
    return float(_kendall_counts(xs, ys)[0])


def kendall_correlation(xs, ys):
    """tau-b (Kendall 1945): the count over the root of the two counts without ties, exact integers; None when either
    list is constant."""
    sxy, sxx, syy = _kendall_counts(xs, ys)
    return _correlation(sxy, sxx, syy) if sxx and syy else None


def _kendall_matrix(columns, cor):
    """_correlations for Kendall's: the counts, or tau-b."""
    p, n = len(columns), len(columns[0])
    if n < 2:
        return [None] * (p * p)
    _in_time('method = "kendall"', _kendall_seconds(n, p * (p + 1) // 2))
    out = [1.0] * (p * p)
    for i in range(p):
        for j in range(i + 1 if cor else i, p):
            out[i + j * p] = out[j + i * p] = (kendall_correlation if cor else kendall_covariance)(columns[i], columns[j])
    return out


def _matrix_values(columns, method, cor):
    """The p x p list of the columns' covariances or correlations by a method; Spearman's are Pearson's of the ranks."""
    if method == "kendall":
        return _kendall_matrix(columns, cor)
    if method == "spearman":
        # (the ranks take the columns' place one by one)
        for j, c in enumerate(columns):
            columns[j] = _ranks(c)
    return _correlations(columns, cor)


def column_matrix(sess, call, x, method, cor):
    """cor(x) or cov(x) of a numeric matrix with columns and without a missing value, the columns' names on both sides;
    one warning for all constant columns."""
    nr, nc = x.attrs["dim"].data
    # (a column's ranks, and the order they are read in, beside it)
    more = [] if method == "pearson" else [(2 * nr, "double"), (nr, "integer")]
    with mem.reserve(nc * nc, "double", (nr * nc, "double"), *more, extra_bytes=nr * nc * INTEGER_BYTES):
        out = _matrix_values([[float(e) for e in x.data[j * nr:(j + 1) * nr]] for j in range(nc)], method, cor)
        if cor and nr > 1 and None in out:
            sess.warn("the standard deviation is zero", call)
        return RVector("double", out, _matrix_attrs(x, nr, nc, method))


# (the estimated seconds of a pair of columns with missing values, for its lists, reservations and products, and more for
# each number's rank; the engine took 210 microseconds a pair of 5 numbers, 2 a number, and 1.4 more with ranks)
PAIR_SECONDS = 200e-6
PAIR_NUMBER_SECONDS = 2e-6
PAIR_RANK_SECONDS = 1.5e-6


def _pairwise_matrix(sess, call, x, method, cor):
    """The matrix with use = "pairwise.complete.obs": each entry, the diagonal's too, from the rows where neither column
    has a missing value (R's help page of cor, Details), NA for fewer than two.  A constant column is NA with itself as
    well; the warning comes once for Pearson's and once for each such pair for the ranks (stats/test_24.R)."""
    nr, nc = x.attrs["dim"].data
    with mem.reserve(nc * nc, "double", (nr * nc, "double"), (5 * nr, "double"), (nc, "integer"),
                     extra_bytes=(nr * nc + 2 * nr) * INTEGER_BYTES):
        columns = [_numeric_elements(RVector(x.type, x.data[j * nr:(j + 1) * nr])) for j in range(nc)]
        whole = [not any(map(_missing, c)) for c in columns]
        out, constant = [None] * (nc * nc), 0
        good = [j for j in range(nc) if whole[j]] if method != "kendall" else []
        k = len(good)
        # (the time of both parts, the columns without a missing value and the other pairs, before either is computed)
        left = nc * (nc + 1) // 2 - k * (k + 1) // 2
        seconds = left * (PAIR_SECONDS + nr * PAIR_NUMBER_SECONDS) + (
            _kendall_seconds(nr, left) if method == "kendall" else
            left * nr * PAIR_RANK_SECONDS if method == "spearman" else 0)
        if good and nr > 1:
            # (the ranks' integers are as wide as the least and the greatest rank say, each the mean of its ties')
            shapes = [_exponents([(c.count(min(c)) + 1) / 2, nr - (c.count(max(c)) - 1) / 2] if method == "spearman" else c)
                      for c in (columns[j] for j in good)]
            seconds += _exact_seconds(nr, k, k * (k + 1) // 2, max([s[1] for s in shapes if s], default=1))
        _in_time("%s()" % ("cor" if cor else "cov"), seconds)
        if good:
            # (the columns without a missing value: the same rows for each pair of them.  Their ranks take their place
            # one by one: beside another column, the ranks of some of the ranks are those of the same numbers)
            if method == "spearman":
                for j in good:
                    columns[j] = _ranks(columns[j])
            values = _correlations([columns[j] for j in good], cor, True)
            for a, i in enumerate(good):
                for b, j in enumerate(good):
                    out[i + j * nc] = values[a + b * k]
                    constant += a <= b and values[a + b * k] is None and nr > 1
        for i in range(nc):
            for j in range(i, nc):
                if good and whole[i] and whole[j]:
                    continue
                xs, ys = columns[i], columns[j]
                if not (whole[i] and whole[j]):
                    rows = [(a, b) for a, b in zip(xs, ys) if not (_missing(a) or _missing(b))]
                    xs, ys = [a for a, _ in rows], [b for _, b in rows]
                if len(xs) > 1:
                    v = _pair_value(xs, ys, method, cor)
                    constant += v is None
                    out[i + j * nc] = out[j + i * nc] = v
        for _ in range(min(constant, 1) if method == "pearson" else constant):
            sess.warn("the standard deviation is zero", call)
        return RVector("double", out, _both_names(x, nc))


def _pair_value(xs, ys, method, cor):
    """The covariance or correlation of n >= 2 pairs of doubles by a method; None when a correlation has no value."""
    if method == "kendall":
        return (kendall_correlation if cor else kendall_covariance)(xs, ys)
    if method == "spearman":
        xs, ys = _ranks(xs), _ranks(ys)
    return (column_correlation if cor else column_covariance)(xs, ys)


def _matrix_attrs(x, nr, nc, method):
    """The result's attributes for nr rows of x that count: with the ranks and one row R gives no names
    (stats/test_24.R, rank-one-row)."""
    if nr == 1 and method != "pearson":
        return {"dim": RVector("integer", [nc, nc])}
    return _both_names(x, nc)


def _both_names(x, nc):
    """The attributes of the matrix for x's columns: its size, and x's column names on both sides."""
    attrs = {"dim": RVector("integer", [nc, nc])}
    dn = x.attrs.get("dimnames")
    if isinstance(dn, RList) and dn.data[1] is not NULL:
        attrs["dimnames"] = RList([dn.data[1], dn.data[1]])
    return attrs


# ---------------------------------------------------------------- var, cor and cov: the arguments

USES = ("everything", "all.obs", "complete.obs", "na.or.complete", "pairwise.complete.obs")
PAIRWISE = USES[4]


def _var_values(sess, x, call, name="x"):
    """var's x (or y) as floats (None for NA), with R's errors and warnings under `call`; other attributes don't count."""
    _need_atomic(x, name, call)
    if x is NULL:
        raise RError("'x' is NULL", call)
    if _is_factor(x):
        raise RError("Calling var(x) on a factor x is defunct.\n"
                     "  Use something like 'all(duplicated(x)[-1L])' to test for a constant vector.", call)
    return _as_double(sess, x, call)


def _need_atomic(x, name, call):
    if x is not NULL and not isinstance(x, RVector):
        raise _untrue("is.atomic(%s)" % name, call, "var")


def _untrue(claim, call, fn):
    """R's error for a check that doesn't hold, with its Calls line (rill-tests/list/test_71.R, stats/test_21.R)."""
    err = RError(claim + " is not TRUE", call)
    if call is not PLAIN:
        err.frames = (fn, "stopifnot")
    return err


def _na_rm(args):
    """The na.rm of var() and sd(), read as `if` reads a condition (rill-tests/stats/test_21.R)."""
    from .eval import _condition
    na_rm = _arg(args, "na.rm")
    return False if na_rm is MISSING else _plainly(_condition, na_rm)


def _plainly(read, v):
    """read(v, call), its error without the call R shows from inside its own function."""
    try:
        return read(v, PLAIN)
    except RError as err:
        raise plain_error(err.message)


def next_arguments(sess, name, plan, order, done):
    """order, cor's, cov's, var's or sd's (eval.SPREAD_ORDER), once the arguments in done are evaluated: cut short where
    R 4.5.3 raises its error before it evaluates the others, which the function then does (stats/test_23.R)."""
    formal, v = plan[order[len(done) - 1]], done[-1][1]
    try:
        if formal == "na.rm":
            _na_rm([("na.rm", v)])
        elif formal == "use":
            _use(v, PLAIN)
        elif formal == "method":
            _cor_method(v)
        elif formal == "x" and name == "var" and not _is_frame(v):
            _need_atomic(v, "x", PLAIN)
    except (RError, NotSupported):
        return order[:len(done)]
    return order


def _need_x(sess, call, args, fn):
    """R's error for a missing x, which comes after the other arguments were read."""
    if _arg(args, "x") is MISSING:
        from .args import missing_formals
        missing_formals(call, sess.formals[fn], [n for n, _ in args])


def _use(v, call):
    """The value of use =, which may be abbreviated: a string, or a factor, a symbol, a call without arguments or a list
    of one string or symbol that says it (stats/test_23.R, use-other-kinds)."""
    if v is MISSING:
        return USES[0]
    if v is NULL or isinstance(v, (RVector, RList)) and len(v.data) == 0:
        raise plain_error("argument is of length zero")
    if isinstance(v, (RVector, RList)) and len(v.data) > 1 or isinstance(v, Lang) and v.args:
        raise plain_error("the condition has length > 1")
    if isinstance(v, Lang):
        # (a call without arguments says its function's name, a symbol or a string: stats/test_27.R, use-call and
        # use-call-other; one inside a list doesn't)
        v = v.fn
        if not isinstance(v, Sym) and not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1):
            raise RError("invalid 'use' argument", call)
    elif type(v) is RList and not (v.attrs and "class" in v.attrs):
        v = v.data[0]
        if isinstance(v, (Lang, RList)) or _is_factor(v) or isinstance(v, RVector) and len(v.data) != 1 or v is NULL:
            raise RError("invalid 'use' argument", call)
    elif _is_factor(v):
        from .factors import levels_of
        code = v.data[0]
        v = RVector("character", [None if code is None else levels_of(v)[code - 1]])
    if isinstance(v, Sym):
        v = RVector("character", [v.name])
    if not isinstance(v, RVector):
        raise NotSupported("use = of this kind")
    s = v.data[0]
    if v.type == "character" and s:
        for name in USES:
            if name.startswith(s):
                return name
    raise RError("invalid 'use' argument", call)


COR_METHODS = ("pearson", "kendall", "spearman")


def _cor_method(v):
    if v is MISSING or v is NULL:
        return "pearson"
    if not isinstance(v, RVector) or v.type != "character" or _is_factor(v):
        raise plain_error("'arg' must be NULL or a character vector")
    # (the three in this order and without any attribute, as the default is; with names or a dim, or in another order,
    # they are several strings: R 4.5.3, stats/test_27.R, method-as-the-default and method-several)
    if tuple(v.data) == COR_METHODS and not v.attrs:
        return "pearson"
    if len(v.data) != 1:
        raise plain_error("'arg' must be of length 1")
    m = v.data[0]
    hits = [w for w in COR_METHODS if m and w.startswith(m)]
    if hits:
        return hits[0]
    raise plain_error("'arg' should be one of \u201cpearson\u201d, \u201ckendall\u201d, \u201cspearman\u201d")


# ---------------------------------------------------------------- their observations

def _is_frame(v):
    if not isinstance(v, RList):
        return False
    from .frames import is_df
    return is_df(v)


def _is_matrix(v):
    return isinstance(v, RVector) and bool(v.attrs) and "dim" in v.attrs and len(v.attrs["dim"].data) == 2


def _shape(v):
    """(rows, columns) of a vector (one column), matrix or data frame."""
    if _is_frame(v):
        from .frames import nrow_of
        return nrow_of(v), len(v.data)
    return tuple(v.attrs["dim"].data) if _is_matrix(v) else (len(v.data), 1)


def _any_missing(v):
    if _is_frame(v):
        return any(e is None or e != e for c in v.data for e in c.data)
    return any(e is None or e != e for e in v.data)


def _row_missing(v, i):
    """Whether row i of a vector, matrix or data frame has a missing value (read in place, no list made)."""
    if _is_frame(v):
        return any(_missing(c.data[i]) for c in v.data)
    if not _is_matrix(v):
        return _missing(v.data[i])
    nr, nc = v.attrs["dim"].data
    return any(_missing(v.data[k]) for k in range(i, nr * nc, nr))


def _need_numeric(v, name, cor, call):
    """R's error for an x or y that isn't logical, integer or double; the columns of a data frame without rows may be
    of any type."""
    if _is_frame(v):
        if not _shape(v)[0]:
            return
        if any(isinstance(c, RList) and _is_frame(c) or isinstance(c, RVector) and c.attrs and "dim" in c.attrs
               for c in v.data):
            raise NotSupported("cor() and cov() of a data frame with a column of columns")
        good = all(_is_numeric(c) for c in v.data)
    else:
        good = _is_numeric(v)
    if not good:
        raise RError("'%s' must be numeric" % name, call) if cor else \
            _untrue("is.numeric({0}) || is.logical({0})".format(name), call, "cov")


def _is_numeric(v):
    return isinstance(v, RVector) and v.type in ("logical", "integer", "double") and \
        not (v.attrs and "class" in v.attrs and
             {"factor", "Date", "difftime", "POSIXct"} & set(v.attrs["class"].data))


def _fit(sess, x, y):
    """Kendall's and Spearman's with use = "complete.obs" or "na.or.complete" and x and y of unequal length: R recycles
    a vector to the other's rows, warning when it doesn't fit, and takes the rows with a missing value out of each as
    it is.  The numbers of rows left in x and in y, and which rows go."""
    nx, ny = _shape(x)[0], _shape(y)[0]
    wide = [_is_matrix(v) or _is_frame(v) for v in (x, y)]
    if all(wide):
        raise plain_error("number of rows of matrices must match (see arg 2)")
    n = nx if wide[0] else ny if wide[1] else max(nx, ny)
    for k, (m, w) in enumerate(zip((nx, ny), wide)):
        if not w and m and (m > n or n % m):
            sess.warn("number of rows of result is not a multiple of vector length (arg %d)" % (k + 1), PLAIN)
    gone = {i for i in range(n) if nx and _row_missing(x, i % nx) or ny and _row_missing(y, i % ny)}
    return nx - sum(i < nx for i in gone), ny - sum(i < ny for i in gone), gone


def _checked(sess, call, x, y, use, method, cor):
    """R's errors for the observations of x (and of y unless it is None), in R's order, for x and y of numbers.  Gives
    (whether a value is missing, whether a complete row is there, the rows _fit() takes out or None)."""
    nx, cx = _shape(x)
    ny, cy = (nx, 1) if y is None else _shape(y)
    ranks = method != "pearson"
    casewise = use in ("complete.obs", "na.or.complete")
    if ranks and use == PAIRWISE and y is not None:
        if not nx * cx or not ny * cy:
            raise RError("both 'x' and 'y' must be non-empty", call)
        if nx != ny:
            raise plain_error("not all arguments have the same length")
    if nx != ny:
        if ranks and casewise:
            # (a set of row numbers: up to twice a double's bytes each)
            with mem.reserve(1, "double", (2 * max(nx, ny), "double")):
                left_x, left_y, gone = _fit(sess, x, y)
            if left_x == left_y:
                if not left_x and use == "complete.obs":
                    raise RError("no complete element pairs", call)
                return True, bool(left_x), gone
        raise RError("incompatible dimensions", call)
    if not nx * cx:
        if use == "complete.obs":
            raise RError("no complete element pairs", call)
        # (with ranks a matrix without rows, but with columns, is no error)
        if use == "all.obs" or use == PAIRWISE and not (ranks and cx):
            raise RError("'x' is empty", call)
        return False, False, None
    values = [v for v in (x, y) if v is not None]
    missing = [v for v in values if _any_missing(v)]
    if use == "all.obs" and missing:
        # (one row of a matrix: R gives NAs for the ranks, no error)
        if not (ranks and nx == 1 and all(_is_matrix(v) or _is_frame(v) for v in missing)):
            raise RError("missing observations in cov/cor", call)
    complete = not missing or any(not any(_row_missing(v, i) for v in values) for i in range(nx))
    if use == "complete.obs" and not complete:
        raise RError("no complete element pairs", call)
    return bool(missing), complete, None


def _pair(sess, call, xs, ys, missing, use, method, cor):
    """The variance of xs (ys None), or the covariance or correlation of xs and ys: lists of floats of one length, None
    for NA, which are the caller's own and change."""
    if missing:
        if use == "everything":
            return RVector("double", [None])
        n = 0
        for i, a in enumerate(xs):
            if not _missing(a) and (ys is None or not _missing(ys[i])):
                xs[n] = a
                if ys is not None:
                    ys[n] = ys[i]
                n += 1
        del xs[n:]
        if ys is not None:
            del ys[n:]
    if len(xs) < 2:
        return RVector("double", [None])
    if ys is None:
        return RVector("double", [column_variance(xs)])
    v = _pair_value(xs, ys, method, cor)
    if v is None:
        sess.warn("the standard deviation is zero", call)
    return RVector("double", [v])


# ---------------------------------------------------------------- var

def var(sess, call, args):
    use = _arg(args, "use")
    # (a LazyArg: a use = that wasn't given to the caller either, eval.Session._var_plan)
    if use is MISSING or isinstance(use, LazyArg):
        use = "na.or.complete" if _na_rm(args) else "everything"
    else:
        use = _use(use, call)
    _need_x(sess, call, args, "var")
    x, y = _arg(args, "x"), _arg(args, "y", NULL)
    for v, name in ((x, "x"), (y, "y")):
        if not _is_frame(v):
            _need_atomic(v, name, call)
    if _is_frame(x) or _is_frame(y):
        from .dfops import as_matrix
        x, y = (as_matrix(sess, v) if _is_frame(v) else v for v in (x, y))
    n = sum(len(v.data) for v in (x, y) if v is not NULL)
    with mem.reserve(1, "double", (n, "double"), extra_bytes=n * INTEGER_BYTES):
        # (the arguments as numbers, each with its warning, before their lengths are compared)
        x, y = (None if v is NULL and name == "y" else
                RVector("double", _var_values(sess, v, call, name),
                        {k: v.attrs[k] for k in ("dim", "dimnames") if k in v.attrs} if _is_matrix(v) else None)
                for v, name in ((x, "x"), (y, "y")))
        if _is_matrix(x) and y is None:
            return _matrix(sess, call, x, use, "pearson", False)
        missing = _checked(sess, call, x, y, use, "pearson", False)[0]
        if _is_matrix(x) or _is_matrix(y):
            raise NotSupported("var() of a matrix and another value")
        return _pair(sess, call, x.data, None if y is None else y.data, missing, use, "pearson", False)


# ---------------------------------------------------------------- cor and cov

def _ranks(vals):
    """Average ranks (ties share the mean of their places), as floats."""
    order = sorted(range(len(vals)), key=lambda i: vals[i])
    out = [0.0] * len(vals)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and vals[order[j + 1]] == vals[order[i]]:
            j += 1
        for k in range(i, j + 1):
            out[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return out


def _two(sess, call, x, y, use, method, cor):
    """cov(x, y) or cor(x, y) of two vectors, or of a data frame x alone (y NULL), which is its matrix's.  A matrix or
    data frame beside another value: R's errors, else refused."""
    if y is NULL and not _is_frame(x):
        raise RError("supply both 'x' and 'y' or a matrix-like 'x'", call)
    _need_numeric(x, "x", cor, call)
    if y is not NULL:
        _need_numeric(y, "y", cor, call)
    _need_pearson(use, method, cor, call)
    alone = y is NULL
    missing, _, gone = _checked(sess, call, x, None if alone else y, use, method, cor)
    if alone:
        # (the matrix of the result must fit before x is copied)
        with mem.reserve(len(x.data) ** 2, "double"):
            pass
        from .dfops import as_matrix
        return _matrix(sess, call, as_matrix(sess, x), use, method, cor)
    for v in (x, y):
        if _is_frame(v) or _is_matrix(v):
            raise NotSupported("cor() and cov() of a %s and another value" % ("data frame" if _is_frame(v) else "matrix"))
    held = [(len(v.data), "double") for v in (x, y)] + ([(2 * len(gone), "double")] if gone else [])
    if method == "spearman":
        # (the ranks and the order they are read in)
        held += held[:2] + [(max(len(x.data), len(y.data)), "integer")]
    with mem.reserve(1, "double", *held, extra_bytes=(len(x.data) + len(y.data)) * INTEGER_BYTES):
        xs, ys = _numeric_elements(x), _numeric_elements(y)
        if gone is not None:
            xs, ys = ([e for i, e in enumerate(v) if i not in gone] for v in (xs, ys))
            missing = _any_missing(RVector("double", xs)) or _any_missing(RVector("double", ys))
        return _pair(sess, call, xs, ys, missing, use, method, cor)


def _need_pearson(use, method, cor, call):
    if use == PAIRWISE and method != "pearson" and not cor:
        raise RError("cannot handle 'pairwise.complete.obs'", call)


def _cor_cov(cor):
    def f(sess, call, args):
        use = _use(_arg(args, "use"), call)
        method = _cor_method(_arg(args, "method"))
        _need_x(sess, call, args, "cor" if cor else "cov")
        x, y = _arg(args, "x"), _arg(args, "y", NULL)
        return _matrix(sess, call, x, use, method, cor) if y is NULL and _is_matrix(x) else \
            _two(sess, call, x, y, use, method, cor)
    return f


def _matrix(sess, call, x, use, method, cor):
    """cor(x) or cov(x) of a matrix x."""
    _need_numeric(x, "x", cor, call)
    _need_pearson(use, method, cor, call)
    missing, complete, _ = _checked(sess, call, x, None, use, method, cor)
    nr, nc = _shape(x)
    if use == PAIRWISE and nr * nc:
        if method != "pearson" and nc == 1:
            # (R 4.5.3 gives 1 for 1:3 and the error "non-conformable arrays" for 1:2, by the last bit of its
            # quotient, it seems; a constant column or fewer than two numbers are always an error)
            raise NotSupported('cor() of one column with use = "pairwise.complete.obs" and method = "%s"' % method)
        return _pairwise_matrix(sess, call, x, method, cor)
    if not nr * nc or missing and not complete and use == "na.or.complete":
        if use == PAIRWISE and nc == 1:
            raise NotSupported('cor() of one column with use = "pairwise.complete.obs" and method = "%s"' % method)
        with mem.reserve(nc * nc, "double"):
            return RVector("double", [None] * (nc * nc), _both_names(x, nc))
    if not missing:
        return column_matrix(sess, call, x, method, cor)
    if nr == 1 and use in ("everything", "all.obs"):
        with mem.reserve(nc * nc, "double"):
            return RVector("double", [None] * (nc * nc), _matrix_attrs(x, nr, nc, method))
    if use != "everything":
        # (casewise deletion, R's help page of cor, Details: the matrix of the rows without a missing value, of which
        # there is at least one; stats/test_22.R)
        with mem.reserve(nr, "integer", (nr * nc, x.type)):
            rows = [i for i in range(nr) if not _row_missing(x, i)]
            kept = RVector(x.type, [x.data[i + j * nr] for j in range(nc) for i in rows],
                           {**x.attrs, "dim": RVector("integer", [len(rows), nc])})
            return column_matrix(sess, call, kept, method, cor)
    # (the columns without a missing value as if they were alone; NA for each pair with another one, but a column's
    # correlation with itself is 1 when there are two rows)
    good = [j for j in range(nc) if not any(_missing(x.data[k]) for k in range(j * nr, (j + 1) * nr))]
    k = len(good)
    with mem.reserve(nc * nc, "double", (nr * k, x.type), (nc, "integer")):
        out = [None] * (nc * nc)
        if cor and nr > 1:
            out[::nc + 1] = [1.0] * nc
        if good:
            part = RVector(x.type, [x.data[i] for j in good for i in range(j * nr, (j + 1) * nr)],
                           {"dim": RVector("integer", [nr, k])})
            values = column_matrix(sess, call, part, method, cor).data
            # (R 4.5.3 warns for the only column without missing values, a constant one, when it isn't the first:
            # stats/test_21.R, matrix-constant-alone and matrix-constant-last)
            if cor and nr > 1 and k == 1 and good[0] and min(part.data) == max(part.data) and (
                    method != "pearson" or not math.isinf(part.data[0])):
                sess.warn("the standard deviation is zero", call)
            for a, i in enumerate(good):
                for b, j in enumerate(good):
                    out[i + j * nc] = values[a + b * k]
        return RVector("double", out, _both_names(x, nc))


cor = _cor_cov(True)
cov = _cor_cov(False)


def _sd_of_frame(sess, x, na_rm):
    """sd() of a data frame: of one row, its values' as numbers, a factor's its code; without a row or a column NA; any
    other is R's error (R 4.5.3: stats/test_27.R, sd-frame-one-row, sd-frame-empty and sd-frame-error)."""
    if _shape(x)[0] < 2 and any(isinstance(c, RList) for c in x.data):
        raise NotSupported("sd() of a data frame with a column of lists or columns")
    if any(len(c.data) > 1 for c in x.data):
        raise plain_error("'list' object cannot be coerced to type 'double'")
    n = len(x.data)
    with mem.reserve(1, "double", (n, "double"), extra_bytes=n * INTEGER_BYTES):
        vals = [v for c in x.data for v in _as_double(sess, c, PLAIN)]
        return RVector("double", [_of_one_vector(vals, na_rm, column_sd)])


def sd(sess, call, args):
    na_rm = _na_rm(args)
    _need_x(sess, call, args, "sd")
    x = _arg(args, "x")
    if x is NULL:
        x = RVector("double", [])
    if _is_frame(x):
        return _sd_of_frame(sess, x, na_rm)
    if not isinstance(x, (RVector, RList)) or isinstance(x, RList) and x.attrs and set(x.attrs) - {"names"}:
        raise NotSupported("sd() of this kind of value")
    with mem.reserve(1, "double", (len(x.data), "double"), extra_bytes=len(x.data) * INTEGER_BYTES):
        return RVector("double", [_of_one_vector(_var_values(sess, x, PLAIN), na_rm, column_sd)])


# ---------------------------------------------------------------- fivenum, IQR and mad

def fivenum(sess, call, args):
    x = _arg(args, "x")
    na_rm = _arg(args, "na.rm")
    na_rm = True if na_rm is MISSING else _flag(na_rm, "fivenum(na.rm =)")
    if isinstance(x, RVector) and x.type == "character" and not _is_factor(x):
        err = RError("non-numeric argument to binary operator", PLAIN)
        err.frames = ("fivenum",)
        raise err
    if x is NULL:
        x = RVector("double", [])
    vals = _numeric(x, "fivenum()")
    names = x.attrs.get("names") if x.attrs else None
    with mem.reserve(5, "double", (len(vals), "double"), *([(5, "character")] if names is not None else [])):
        keep = [i for i, e in enumerate(vals) if not _missing(e)]
        # (R 4.5.3's rep.int(NA, 5): logical, for a missing value kept or nothing left)
        if len(keep) < len(vals) and not na_rm:
            return RVector("logical", [None] * 5)
        order = sorted(keep, key=lambda i: vals[i])
        n = len(order)
        if n == 0:
            return RVector("logical", [None] * 5)
        # (the lower hinge's depth, from R's help page boxplot.stats, Details: the hinges are the quartiles for an odd n, at
        # depth 1 + (n - 1) / 4 = (n + 3) / 4; for an even n they are observations when n = 2 mod 4 and the middle of two when
        # n = 0 mod 4, at depth (n + 2) / 4.  floor((n + 3) / 2) / 2 is both)
        n4 = math.floor((n + 3) / 2) / 2
        d = (1.0, n4, (n + 1) / 2, n + 1 - n4, float(n))
        out = []
        for di in d:
            a, b = order[math.floor(di) - 1], order[math.ceil(di) - 1]
            if x.type == "integer" and abs(vals[a] + vals[b]) > 2147483647:
                raise NotSupported("fivenum() of integers whose hinge sum overflows")
            out.append(0.5 * (vals[a] + vals[b]))
        attrs = None
        if names is not None:
            attrs = {"names": RVector("character", [names.data[order[math.floor(di) - 1]] for di in d])}
        return RVector("double", out, attrs)


def IQR(sess, call, args):
    x = _arg(args, "x")
    na_rm = _arg(args, "na.rm")
    na_rm = False if na_rm is MISSING else _flag(na_rm, "IQR(na.rm =)")
    t = _arg(args, "type")
    try:
        t = 7 if t is MISSING else _type(t, PLAIN)
    except RError as err:
        err.frames = ("IQR", "diff", "quantile", "quantile.default")
        raise
    if x is NULL:
        x = RVector("double", [])
    if not isinstance(x, RVector) or x.type == "complex":
        raise NotSupported("IQR() of this kind of value")
    vals = _as_double(sess, x, PLAIN) if x.type == "character" else _numeric_elements(x)
    with mem.reserve(1, "double", (len(vals), "double")):
        try:
            lo, hi = _quantiles(sess, vals, [0.25, 0.75], na_rm, t, PLAIN)
        except RError as err:
            err.frames = ("IQR", "diff", "quantile", "quantile.default")
            raise
        return RVector("double", [None if lo is None or hi is None else hi - lo])


def mad(sess, call, args):
    x = _arg(args, "x")
    na_rm = _arg(args, "na.rm")
    na_rm = False if na_rm is MISSING else _flag(na_rm, "mad(na.rm =)")
    low = _arg(args, "low")
    low = False if low is MISSING else _flag(low, "mad(low =)")
    high = _arg(args, "high")
    high = False if high is MISSING else _flag(high, "mad(high =)")
    constant = _arg(args, "constant")
    constant = 1.4826 if constant is MISSING else _number(constant, "mad(constant =)")
    center = _arg(args, "center")
    if x is NULL:
        x = RVector("double", [])
    vals = _numeric(x, "mad()")
    with mem.reserve(1, "double", (len(vals), "double")):
        if na_rm:
            vals = [e for e in vals if not _missing(e)]
        if center is MISSING:
            c = None if any(_missing(e) for e in vals) else _median_values(vals, "double")[1]
        else:
            c = _number(center, "mad(center =)")
        # (low and high both TRUE is an error only where they apply, an even count, R 4.5.3)
        if low and high and len(vals) % 2 == 0:
            raise RError("'low' and 'high' cannot be both TRUE", call)
        if len(vals) % 2:
            low = high = False
        if c is None or any(_missing(e) for e in vals):
            if low or high:
                raise NotSupported("mad(low =, high =) with missing values")
            return RVector("double", [None])
        dev = [abs(e - c) for e in vals]
        n = len(dev)
        if n == 0:
            return RVector("double", [None])
        if low or high:
            # (an even count's low or high median: element n/2 or n/2 + 1 of the deviations sorted, a NaN one (Inf - Inf)
            # dropped as sort() drops it; past their end, sort()'s error, R 4.5.3: mad(c(1, Inf), high = TRUE))
            k = n // 2 + (1 if high else 0)
            kept = sorted(e for e in dev if e == e)
            if k > len(kept):
                err = RError("'partial' index %d outside bounds" % k,
                             PLAIN)
                err.frames = ("mad", "sort", "sort.default", "sort.int")
                raise err
            m = kept[k - 1]
        elif any(e != e for e in dev):
            # (a NaN deviation makes median()'s anyNA true: NA, not NaN, R 4.5.3: mad(c(Inf, -Inf)) is NA)
            return RVector("double", [None])
        else:
            m = _median_values(dev, "double")[1]
        return RVector("double", [constant * m])


# ---------------------------------------------------------------- summary

def _is_time(x):
    from .dates import is_time
    return isinstance(x, RVector) and bool(x.attrs) and "class" in x.attrs and is_time(x)


def _classes(v):
    return v.attrs["class"].data if getattr(v, "attrs", None) and "class" in v.attrs else ()


def _summary_class():
    return RVector("character", ["summaryDefault", "table"])


_NUMBERS = {"integer": ("integer", "numeric"), "double": ("double", "numeric")}


def refuse_own(sess, names, what="summary()"):
    """Refuses what R does with the program's own methods of these names: Rill's code calls none."""
    from .s3 import find_method
    for name in names:
        if sess.has_shown(name[:name.rindex(".")]) and find_method(sess, name, None, False) is not None:
            raise NotSupported("%s with the program's own %s()" % (what, name))


def _own_names(x, column=False):
    """The names of the program's own methods with which the summary of a value is refused, as R's own summary() runs
    them for it: of mean(), quantile() and sort() for its numbers' type and an array's; of length(), levels(), is.na()
    and as.integer() for a factor's classes and for a logical vector, counted as a factor ("r8-own-factor",
    "r8-own-logical"); of length() and names() for a column of a frame or a matrix and for its summary, which is a
    table where it is six numbers or text, but not a factor's, a Date's or a time difference's
    ("r8-own-length-factor").  R passes over the program's mean.default() and the like ("s4-own-...")."""
    names = _own_more(x, column) if isinstance(x, RVector) else []
    classes = _classes(x)
    if isinstance(x, RVector):
        factor = _is_factor(x)
        if factor:
            names += ["levels." + k for k in classes]
            names += [g + "." + k for g in ("length", "is.na", "as.integer") for k in (*classes, "default")]
        else:
            kinds = _NUMBERS.get(x.type, ())
            if kinds and not classes and x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) == 1:
                kinds = ("array", *kinds)
            names += [g + "." + k for g in ("mean", "quantile", "sort") for k in kinds]
        if x.type == "logical":
            # (counted as a factor: "r8-own-logical")
            names += ["levels.factor", "is.na.factor", "is.na.default", "as.integer.factor", "as.integer.default"]
        if column and not factor:
            names += ["length." + k for k in (*classes, "default", "summaryDefault")]
            names += ["names." + k for k in (*classes, "summaryDefault")]
            if not _is_time(x):
                names += ["length.table", "names.table"]
    elif column:
        names = [g + "." + k for g in ("length", "names") for k in (*classes, "table", "summaryDefault")]
        names.append("length.default")
    if column:
        names.append("names.default")
    return names


_SUMMARY = ("default", "table", "summaryDefault")


def _own_more(x, column):
    """The other methods of the program's own that R's summary() was seen to call for x, by its kind and whether it
    has numbers or NAs ("r9-own-...")."""
    def each(generics, kinds):
        return [g + "." + k for g in generics.split() for k in kinds]
    if _is_factor(x):
        return each("dimnames c", ("default", "table"))
    nas = any(map(_missing, x.data))
    names = []
    if x.type == "logical":
        names = each("dimnames dimnames<-" if nas else "dimnames", ("default", "table"))
        names += ["unique.logical", "anyNA.default", "anyNA.factor"]
    elif x.type in _NUMBERS:
        some = not all(map(_missing, x.data))
        names = each("unique seq" if some else "seq", ("numeric", "double"))
        if _is_time(x):
            names += each("is.numeric", _SUMMARY[2:]) + ["dim.default", "dim.summaryDefault", "names.table"] + \
                each("dim", _classes(x)) if column else each("names", _SUMMARY)
            if nas:
                names += each("dim", _SUMMARY) + each("as.integer", _SUMMARY[:2]) + each("[", _SUMMARY[::2])
            return names
        if column:
            names += each("is.na", _SUMMARY[:2]) + each("[", _SUMMARY[::2])
            names += each("is.finite [<-", _SUMMARY)
            names += each("round abs max Math Summary", _SUMMARY[1:2]) if x.data else []
            names += each("as.vector", _SUMMARY[:2]) + ["as.character.table"] if nas else []
    return names + (each("dim is.numeric", _SUMMARY) if column else [])


def refuse_own_shown(sess, v, what):
    """Refuses print() or format() (what) of a summary v where R was seen to call a method of the program's own on the
    way ("r10-own-...", "r12-own-..."): by the kind of its values, and beside a count of NAs."""
    every, few = _SUMMARY, _SUMMARY[:2]
    if has_class(v, "Date") or has_class(v, "difftime"):
        own = "Date" if has_class(v, "Date") else "difftime"
        ask = {"is.numeric": every[2:], "names": ("default", "summaryDefault", own) if what == "format" else ()}
        if own == "difftime":
            ask["length"] = ("default", own)
            ask.update({"format": ("numeric", "double")} if what == "format" else {"names": ("default", own)})
    else:
        ask = {"is.numeric": every, "names": every if what == "format" else few}
        if v.type == "double":
            ask.update({"dim": every, "is.na": few, "[": every[::2], "[<-": every, "is.finite": every,
                        **dict.fromkeys(("abs", "round", "max", "Math", "Summary"), every[1:2])})
            if "NA's" in (v.attrs["names"].data if "names" in v.attrs else ()):
                ask.update({"as.vector": few, "as.character": every[1:2]})
                if what == "print":
                    ask["format"] = ("character",)
        elif what == "print":
            ask.update({"dim": few, "is.na": few})
    refuse_own(sess, [g + "." + k for g, kinds in ask.items() for k in kinds], what + "() of a summary")


def _own_methods(sess, frame):
    """Refuses the summary of a data frame, or of a matrix's columns, one of whose columns the program has a method for."""
    # (each name once, however many columns there are)
    names = {name for column in frame.data for name in _own_names(column, True)}
    refuse_own(sess, ["length.data.frame", "names.data.frame", "length.default", "names.default", *sorted(names)])
    if sess.has_shown("summary") or sess.has_shown("format"):
        from .s3 import refuse_basic
        refuse_basic(sess, "summary", frame)


def summary(sess, call, args):
    """summary() of a vector, a factor, a Date, a time difference or a data frame, by R's help page of summary: each
    method takes the call's arguments by its own formals.  A table's is tablefns.py's."""
    obj = _arg(args, "object")
    if _is_data_frame(obj):
        _own_methods(sess, obj)
        given, dots = _match_method(args, ("object", "maxsum", "digits", "..."), "summary.data.frame", call)
        qtype = _quantile_type_of(dots, call if any(not _is_factor(c) for c in obj.data) else None)
        return _summary_df(sess, obj, given.get("digits", MISSING), given.get("maxsum", MISSING), qtype, call)
    refuse_own(sess, _own_names(obj))
    if _is_factor(obj):
        given, _ = _match_method(args, ("object", "maxsum", "..."), "summary.factor", call)
        return _summary_factor(sess, obj, given.get("maxsum", MISSING))
    if isinstance(obj, RList) and obj.attrs and "class" in obj.attrs and list(obj.attrs["class"].data) == ["lm"]:
        from .lm import summary_lm
        # (of the fitted values, whatever the formula: "r8-own-lm-mean")
        refuse_own(sess, ["mean.numeric", "mean.double", "[.default", "[.lm"], "summary() of a linear model")
        # (help(summary.lm), Usage; what goes to `...`, digits = too, changes nothing: "cx1-lm-arguments")
        given, _ = _match_method(args, ("object", "correlation", "symbolic.cor", "..."), "summary.lm", call)
        wanted = "correlation" in given and _condition(given["correlation"], PLAIN)
        return summary_lm(sess, obj, call, given.get("symbolic.cor", RVector("logical", [False])) if wanted else None)
    if _is_time(obj):
        return _summary_time(sess, obj, args, call)
    if isinstance(obj, RVector) and obj.attrs and "dim" in obj.attrs and len(obj.attrs["dim"].data) == 2 and \
            obj.attrs.keys() <= {"dim", "dimnames", "names"}:
        # (the names of its elements count for nothing: "r8-matrix-names")
        given, dots = _match_method(args, ("object", "maxsum", "digits", "..."), "summary.data.frame", call)
        with _columns_room(obj):
            columns = _matrix_columns(obj)
            _own_methods(sess, columns)
            qtype = _quantile_type_of(dots, call if columns.data else None)
            return _summary_df(sess, columns, given.get("digits", MISSING), given.get("maxsum", MISSING), qtype, call)
    # (digits and quantile.type come after `...`: only their full names reach them, summary(x, 2) and
    # summary(x, dig = 2) have no digits; "sum-default-dots")
    given, _ = _match_method(args, ("object", "...", "digits", "quantile.type"), "summary.default", call)
    if obj is NULL:
        return _described(["0", "NULL", "NULL"])
    if not isinstance(obj, RVector) or obj.attrs and (
            "class" in obj.attrs or "levels" in obj.attrs):
        raise NotSupported("summary() of this kind of value")
    if obj.type in ("character", "complex"):
        # (an array's class is array: "cx1-array")
        return _described([str(len(obj.data)), "array" if obj.attrs and "dim" in obj.attrs else obj.type, obj.type])
    if obj.type == "logical":
        names, vals = _logical_counts(obj)
        return RVector("character", vals, {"names": RVector("character", names), "class": _summary_class()})
    vals, nas = _six(sess, obj, given.get("quantile.type", MISSING), call)
    # (the count of NAs isn't rounded: 1234 of them stay 1234 at digits = 2, "sum-default-count-digits")
    digits = given.get("digits", MISSING)
    with _rounded_room(digits):
        vals = _rounded(vals, digits, call)
        names = _six_names(vals) + (["NA's"] if nas else [])
        return RVector("double", vals + ([float(nas)] if nas else []),
                       {"names": RVector("character", names), "class": _summary_class()})


def _columns_room(m):
    """The reservation for _matrix_columns' copy of the matrix m, held while the summary is made of it."""
    nr, nc = m.attrs["dim"].data
    return mem.reserve(nr * nc, "list", (nc, "character"), extra_bytes=nc * mem.PART_BYTES)


def _matrix_columns(m):
    """A matrix as the data frame of its columns, whose summary is the matrix's ("cx1-matrix"): under their names, or
    V1, V2, ... where they have none."""
    nr, nc = m.attrs["dim"].data
    dn = m.attrs.get("dimnames", NULL)
    names = dn.data[1].data if dn is not NULL and dn.data[1] is not NULL else [""] * nc
    return RList([RVector(m.type, m.data[j * nr:(j + 1) * nr]) for j in range(nc)], {
        "names": RVector("character", ["V%d" % (j + 1) if s == "" else s for j, s in enumerate(names)]),
        "class": RVector("character", ["data.frame"])})


def _described(vals):
    names = RVector("character", ["Length", "Class", "Mode"])
    return RVector("character", vals, {"names": names, "class": _summary_class()})


def _logical_counts(x):
    """A logical vector's summary: (names, strings), a value that doesn't occur left out ("summary-other-types")."""
    counts = (("FALSE", x.data.count(False)), ("TRUE", x.data.count(True)), ("NA's", x.data.count(None)))
    return ["Mode"] + [k for k, c in counts if c], ["logical"] + [str(c) for _, c in counts if c]


def _six(sess, x, qtype, call, reserved=False):
    """(the values under SUMMARY_NAMES of x's numbers, how many of x are NA or NaN); reserved: the caller has."""
    try:
        t = 7 if qtype is MISSING else _type(qtype, user_call(call))
    except NotSupported:
        if qtype is not NULL and not isinstance(qtype, RVector):
            raise
        # (no value, or several: the same error, "sum-default-type")
        raise RError("'type' must be an integer in 1..9", user_call(call)) from None
    if qtype is not MISSING and qtype.attrs and "dim" in qtype.attrs:
        raise NotSupported("summary(quantile.type =) with a dim")
    n = len(x.data)
    with contextlib.nullcontext() if reserved else mem.reserve(7, "double", (n, "double"), (7, "character")):
        vals = _numeric_elements(x)
        keep = [e for e in vals if not _missing(e)]
        q = _quantiles(sess, keep, [0.0, 0.25, 0.5, 0.75, 1.0], False, t, call)
        mean = (_mean if x.type == "double" else _ld_mean)(lambda: iter(keep), len(keep))
        return [*q[:3], mean, *q[3:]], len(vals) - len(keep)


def _rounded_room(digits):
    """The reservation for the values and names of a summary with as many digits as given (_rounded)."""
    n = len(digits.data) if isinstance(digits, RVector) else 0
    return mem.reserve(n, "double", (2 * n, "integer"), (n, "list"))


def _six_names(vals):
    """The names of a numeric summary's values: those past the sixth have NA for one ("cx1-digits-many")."""
    return list(SUMMARY_NAMES) + [None] * (len(vals) - 6)


def _rounded(vals, digits, call):
    """vals to digits significant digits, by signif() (R's help page of summary); the shorter of the two is recycled,
    so that ten digits give ten values ("cx1-digits-many")."""
    if digits is MISSING:
        return vals
    if digits is NULL or isinstance(digits, (RVector, RList)) and not digits.data:
        raise RError("invalid second argument of length 0", call)
    cls = list(_classes(digits))
    if isinstance(digits, (RList, RClosure, RBuiltin)) or isinstance(digits, RVector) and (
            digits.type in ("character", "complex") or "factor" in cls):
        raise RError("non-numeric argument to mathematical function", call)
    # (a Date's or a time difference's number counts, "cx1-digits-kinds", and I()'s, "r8-digits-asis")
    if not isinstance(digits, RVector) or cls not in ([], ["Date"], ["difftime"], ["AsIs"]) or \
            len(digits.data) > len(vals) and digits.attrs and "dim" in digits.attrs:
        raise NotSupported("summary(digits =) of this kind")
    from .mathfn import _digit_list
    ds = _digit_list(RVector(digits.type, digits.data), None)
    out = []
    for i in range(max(len(vals), len(ds))):
        e, d = vals[i % len(vals)], ds[i % len(ds)]
        # (NA digits give NA, "sum-default-digits", and NaN digits NaN, "cx1-digits-nan")
        out.append(None if e is None or d is None else math.nan if d != d else _signif(e, d))
    return out


def _signif(x, d):
    """signif(x, d): Rill's own signif(), and its help page's rule (signif_digits) for the numbers that one refuses."""
    # (help(Round): 1 to 22 digits, the nearest of them for another number, Inf 22: "s-digits-inf"; a number that is no
    # integer in R is one digit, mathfn._digit_list)
    d = 22 if d == math.inf else 1 if abs(d) >= 2 ** 31 else min(max(d, 1), 22)
    from .mathfn import _by_power, _signif1
    try:
        return _signif1(x, d)
    except NotSupported:
        if d <= 15 and (_power_exact(x, d) or d >= 14 and 1e-10 <= abs(x) < 1e20):
            # (as Rill's signif() with fewer digits: "sum4-digits-fifteen", "s7-signif-ties"; R's can lie a last bit
            # beside it where the power of ten isn't exact, "sum4-digits-fifteen-last-bit")
            return _by_power(x, d)
        if d >= 14:
            # (the double nearest the decimal with d digits, x itself from 17 on; R's can lie some last bits beside it,
            # "sum-default-digits-last-bits")
            # (the largest doubles' decimals lie past the doubles: "cx1-digits-largest")
            near = float("%.*e" % (d - 1, x))
            return x if math.isinf(near) else near
        # (where 10^23 or more is needed, "s5-signif-outside"; a tie of decimals can go to the other side than R's,
        # "s5-signif-outside-ties")
        return signif_digits(x, d)


def _power_exact(x, d):
    """Whether the power of ten by which x is rounded to d digits is a double exactly, up to 10^22 (5^22 < 2^53 < 5^23).
    There R's signif() gives the decimal that Rill's rule does, mathfn._by_power, at ties too ("s7-signif-ties"), and
    the same double but for numbers a few bits from a power of ten ("s3-signif-beside-power").  With a
    larger one R's last bits differ, and with them the side of some ties ("s7-signif-beyond")."""
    return abs(d - math.ceil(math.log10(abs(x)))) <= 22


def _quantile_type_of(dots, call):
    """The quantile.type = among a method's other arguments, given once unless nothing reads it (call None)."""
    types = [v for name, v in dots if name == "quantile.type"]
    if len(types) > 1 and call is not None:
        raise RError('formal argument "quantile.type" matched by multiple actual arguments', call)
    return types[0] if types else MISSING


def _summary_time(sess, x, args, call):
    """summary() of a Date or a time difference: the six values in its class, the count of NAs in the attribute NAs."""
    date = has_class(x, "Date")
    # (digits is the second argument here, and is matched by a part of its name: "sum-time-digits")
    given, dots = _match_method(args, ("object", "digits", "..."), "summary.Date" if date else "summary.difftime", call)
    qtype = _quantile_type_of(dots, call)
    if x.type in ("complex", "character"):
        if not date:
            raise NotSupported("summary() of a time difference made of %s values" % x.type)
        # (as.Date(0) + 1i: Length, Class and Mode in a Date's class, digits and quantile.type not read:
        # "cx1-date-complex")
        out = _described([str(len(x.data)), x.type, x.type])
        return RVector("character", out.data, {**out.attrs, "class": RVector("character", ["summaryDefault", "Date"])})
    vals, nas = _six(sess, x, qtype, call)
    # (without digits, 12 for a Date and the session's for a time difference: "sum-time-digits", 12345.6789012 and
    # 1.234568 from numbers of 17 digits)
    digits = given.get("digits", RVector("integer", [12 if date else sess.options["digits"]]))
    with _rounded_room(digits):
        vals = _rounded(vals, digits, call)
        attrs = {"names": RVector("character", _six_names(vals)),
                 "class": RVector("character", ["summaryDefault", "Date" if date else "difftime"])}
    if not date:
        attrs["units"] = x.attrs["units"]
    if nas:
        attrs["NAs"] = RVector("integer", [nas])
    return RVector("double", vals, attrs)


def _match_method(args, formals, method, call):
    """summary()'s arguments matched again, by a method's formals (R's exact, partial and positional matching, args.py):
    ({formal: value}, what went to `...` as (name, value) pairs)."""
    from .args import Closure, match
    from .callfns import supplied
    where = user_call(call)
    for f in formals:
        # (with several formals given twice, the error names the first in the method's order: "sdf-twice-formal-order")
        if sum(n == f for n, _ in args) > 1:
            raise RError('formal argument "%s" matched by multiple actual arguments' % f, where)
    try:
        plan = match(Lang(sym(method), args), Closure(*formals), method)
    except RError as err:
        raise RError(err.message, where) from None
    args, plan = supplied(args, plan)
    given = {f: v for f, (_, v) in zip(plan, args) if f is not None and v is not MISSING}
    return given, [a for f, a in zip(plan, args) if f is None]


def _slots(sess, m, n, nas):
    """How many counts maxsum = m leaves for a factor's n levels (an NA count takes one of them), or None where the
    levels all fit.  What isn't one number is R's error where m is compared or used ("sum-factor-maxsum-kinds")."""
    if nas and _is_data_frame(m):
        raise NotSupported("summary(maxsum =) of this kind")
    if nas and m is not NULL and (not isinstance(m, RVector) or m.type == "character"):
        # (the place of the NA count can't be taken off, whatever the length: "cx1-maxsum-kinds")
        raise RError("non-numeric argument to binary operator", PLAIN)
    if _is_factor(m) and (nas or "ordered" not in _classes(m)):
        # (no arithmetic on a factor and no comparison with one: NA for each value, one for none, "s5-maxsum-ordered")
        sess.warn("'-' is not meaningful for ordered factors" if "ordered" in _classes(m) else
                  "‘%s’ not meaningful for factors" % ("-" if nas else ">"), PLAIN)
        # (what follows for one NA or several, without making them: "s6-maxsum-factor-several")
        raise RError("the condition has length > 1" if len(m.data) > 1 else "missing value where TRUE/FALSE needed", PLAIN)
    if m is NULL or isinstance(m, (RVector, RList)) and not m.data:
        raise RError("argument is of length zero", PLAIN)
    if _is_factor(m) and len(m.data) == 1:
        # (an ordered factor: the number of levels is looked for among its levels, and what is kept goes by the code,
        # "s5-maxsum-ordered")
        levels = m.attrs["levels"].data
        if m.data[0] is None or str(n) not in levels:
            raise RError("missing value where TRUE/FALSE needed", PLAIN)
        return float(m.data[0]) if levels.index(str(n)) + 1 > m.data[0] else None
    if not isinstance(m, (RVector, RList)):
        raise RError("comparison (>) is possible only for atomic and list types", PLAIN)
    listed = isinstance(m, RList)
    if listed and len(m.data) == 1 and not (m.attrs and "class" in m.attrs) and isinstance(m.data[0], RVector) and \
            len(m.data[0].data) == 1 and m.data[0].type != "complex":
        # (a list of one value is compared by the number in it, and no number afterwards: "cx1-maxsum-kinds")
        from .access import _parse_number
        e = m.data[0]
        m = e if e.type != "character" else RVector("double", [None if e.data[0] is None else _parse_number(e.data[0])])
        if m.data[0] is False and e.type == "character":
            sess.warn("NAs introduced by coercion", PLAIN)
            m = RVector("double", [None])
        if len(m.data) == 1 and not _missing(m.data[0]):
            # (compared as an integer, without its fraction: "r8-maxsum-list")
            if abs(m.data[0]) >= 2 ** 31:
                # (R warns with the method's call there: "r8-maxsum-list-past")
                raise NotSupported("summary(maxsum =) of this kind")
            m = RVector("double", [float(int(m.data[0]))])
    if not isinstance(m, RVector) and len(m.data) == 1 or not _is_factor(m) and not _counts_as_number(m):
        raise NotSupported("summary(maxsum =) of this kind")
    if m.type == "complex":
        raise RError("invalid comparison with complex values", PLAIN)
    if len(m.data) > 1:
        raise RError("the condition has length > 1", PLAIN)
    e = m.data[0]
    if _missing(e):
        raise RError("missing value where TRUE/FALSE needed", PLAIN)
    if m.type == "character":
        # (without an NA count to take off, a string is compared with the number of levels as a string, "12" < "2", and
        # read as a number afterwards)
        from .access import _parse_number
        from .collate import compare
        if compare(str(n), e) <= 0:
            return None
        e = _parse_number(e)
        if e is False or _missing(e):
            raise RError("NA/NaN argument", PLAIN)
        return float(e)
    slots = float(e) - (1 if nas else 0)
    if listed and n > slots:
        raise RError("NA/NaN argument", PLAIN)
    return slots if n > slots else None


def _counts_as_number(v):
    """Whether v has no class, or one under which a number compares and adds as itself: a Date's, a time difference's,
    whatever its unit, I()'s ("s5-maxsum-classes")."""
    cls = list(_classes(v))
    return not cls or cls in (["Date"], ["difftime"], ["AsIs"]) and v.type in ("logical", "integer", "double")


def _most_kept(m, n):
    """The most counts a factor of n levels shows at maxsum = m, "(Other)" and "NA's" among them."""
    one = isinstance(m, RVector) and m.type != "character" and len(m.data) == 1 and not _is_factor(m)
    e = m.data[0] if one else None
    if _missing(e) or isinstance(e, complex) or e >= n:
        return n + 2
    # (one with a fraction keeps the last level too; below zero, a blank for each whole number, at most MAX_BLANKS)
    return int(e) + 3 if e >= 0 else n + 3 + int(min(-e, MAX_BLANKS))


def _factor_room(n, k):
    """_factor_counts' peak for n levels, k of them shown: the counts and the levels' order (numbers, their places in a
    list) with what sorting takes; the k counts and names (the levels' own), once more while they are joined."""
    return (2 * n, "integer"), (4 * n, "list"), (k, "integer"), (4 * k, "list")


def _factor_counts(sess, obj, m, reserved=False):
    """summary.factor's (names, counts): the levels' counts; where they are more than maxsum = m, the m - 1 most
    frequent, in decreasing order (ties in level order), and "(Other)" for the rest; then "NA's".  reserved: the caller
    has reserved _factor_room."""
    from .factors import levels_of
    levels = levels_of(obj)
    n = len(levels)
    nas = sum(1 for e in obj.data if _missing(e))
    slots = _slots(sess, m, n, nas)
    if slots is not None:
        # (the numbers from slots to n, fewer than 2^52 of them, help(LongVectors): "r8-maxsum-huge")
        if math.isinf(slots) or abs(n - slots) + 1 >= 2 ** 52:
            raise RError("result would be too long a vector", PLAIN)
        if abs(slots) > LONGEST_SLOTS:
            raise NotSupported("summary(maxsum =) of this size")
        if n > 1 and slots <= -1:
            raise RError(MIXED, PLAIN)
        if slots < -MAX_BLANKS:
            raise NotSupported("summary() of a factor without levels at this maxsum")
    k = _most_kept(m, n)
    with contextlib.nullcontext() if reserved else mem.reserve(k, "integer", *_factor_room(n, k)):
        counts = [0] * n
        for e in obj.data:
            if not _missing(e):
                # (help(tabulate): codes that aren't integers are truncated and those of no level ignored; arithmetic on
                # a factor and an ordered one leaves 0.5, "sum-factor-double-codes")
                c = int(e)
                if 1 <= c <= n:
                    counts[c - 1] += 1
        if slots is None:
            names, out = list(levels), counts
        else:
            order = sorted(range(n), key=counts.__getitem__, reverse=True)
            if slots >= 1 and (slots == int(slots) or slots >= n):
                # (maxsum as text can sort before n and be a larger number: n - 1 levels are kept, and the rest, looked
                # for past the last level, has no count: "cx1-maxsum-text")
                kept = min(int(slots), n) - 1
                other = None if int(slots) > n else sum(counts[order[i]] for i in range(kept, n))
                kept = [order[i] for i in range(kept)]
            else:
                kept, other = _odd_kept(order, counts, slots, n)
            # (past the last level, a blank name without levels and NA beside one: "cx1-factor-name-na")
            names = [levels[i] if i is not None else None if n else "" for i in kept]
            names.append("(Other)")
            out = [None if i is None else counts[i] for i in kept]
            out.append(other)
        if nas:
            names.append("NA's")
            out.append(nas)
        return names, out


# (R makes a vector as long as maxsum, eight bytes each: what is longer than 80 GB is an error of its memory)
LONGEST_SLOTS = 10 ** 10
MIXED = "only 0's may be mixed with negative subscripts"


def _odd_kept(order, counts, slots, n):
    """(the levels kept, None for one past the last; the sum of the others) for a maxsum that isn't a whole number from
    1 up.  With the levels in decreasing count and p the positions slots, slots + 1, ... n, as `:` gives them
    ("factor-maxsum-colon-fuzz"), each truncated: x[-p] is kept and x[p] summed.  So maxsum = 2.7 keeps the first and
    the last of eight ("sum-factor-maxsum-explicit"), one level at 0.5 is neither kept nor summed, x[-0] and x[0], and
    no level at -2 gives two blank names with NA counts: "sum-factor-odd-maxsum"."""
    from .base import colon

    def pick(ks):
        if min(ks) < 0 < max(ks):
            raise RError(MIXED, PLAIN)
        if min(ks) < 0:
            gone = set(ks)
            return [i for k, i in enumerate(order) if -k - 1 not in gone]
        return [order[k - 1] if k <= n else None for k in ks if k]
    # (the positions as numbers, integers, their negatives and a set of them)
    with mem.reserve(0, "integer", (7 * (n + 2 + max(0, int(-slots))), "integer")):
        p = [int(k) for k in colon(None, PLAIN, [(None, RVector("double", [e])) for e in (slots, float(n))]).data]
        kept, rest = pick([-k for k in p]), pick(p)
        return kept, sum(counts[i] for i in rest)


def _summary_factor(sess, obj, maxsum):
    # (help(summary): maxsum = 100)
    names, out = _factor_counts(sess, obj, RVector("integer", [100]) if maxsum is MISSING else maxsum)
    # (no levels and no NA: integer(0), unnamed, "summary-factor")
    return RVector("integer", out, {"names": RVector("character", names)} if out else None)


def _is_data_frame(v):
    from .values import RList
    cls = v.attrs.get("class") if isinstance(v, RList) and v.attrs else None
    return cls is not None and "data.frame" in cls.data


def _numeric_strings(sess, v, digits=MISSING, cells=False):
    """(names, values, strings) of a numeric summary as its format() writes them, the count of NAs last.  cells: those of
    a data frame's summary.  The program's own format.summaryDefault isn't called here, its format.table for cells and
    beside a count of NAs ("stats-sum-print-digits-own-format", "stats-sum-own-table-format-refused")."""
    names, vals = _count_last(v)
    if cells or names is not NULL and names.data[-1:] == ["NA's"]:
        from .dispatch import refuse_own_method
        refuse_own_method(sess, "format", ["table"], True)
    attrs = {"names": v.attrs["names"]} if names is not NULL else {}
    x = RVector("double", v.data, {**attrs, "class": _summary_class()})
    args = [("x", x)] + ([("digits", digits)] if digits is not MISSING else [])
    return names, vals, format_summary(sess, Lang(sym("format"), args), args, False).data


def _count_last(v):
    """(names or NULL, values) of a summary with its count of NAs, the first element named "NA's", moved to the end:
    s[["SD"]] <- 0.25 prints before it ("stats-sum-13"), and it goes last from the front too
    ("sum-print-count-moved")."""
    names, vals = v.attrs.get("names", NULL) if v.attrs else NULL, list(v.data)
    if names is NULL or "NA's" not in names.data:
        return names, vals
    order = [i for i in range(len(vals)) if i != names.data.index("NA's")] + [names.data.index("NA's")]
    return RVector("character", [names.data[i] for i in order]), [vals[i] for i in order]


def format_summary(sess, call, args, own=True):
    """format() of a numeric vector's summary: its values zapped and formatted together, at max(3, digits - 3) digits
    unless digits = is given, with the call's other arguments; the NA count on its own, without them (R 4.5.3:
    format(summary(c(1.5, NA, 3)), width = 8) is "   1.500" ... "   3.000" "1", and format(s, 3) has 3 digits)."""
    from .strings import _format
    given = dict(args)
    x, digits = given["x"], given.get("digits", MISSING)
    # (unnamed arguments after x)
    others = sum(not name for name, _ in call.args) - (not any(name == "x" for name, _ in call.args))
    named = {f for f in ("trim", "digits") for n, _ in call.args if n and f.startswith(n)}
    if others == 1 and "digits" not in named:
        # (format(s, 3): the second argument is digits, R's help page of summary.default; format.default's second is
        # trim, and digits only where the call names trim)
        if "trim" not in named:
            digits = given.get("trim", MISSING)
            args = [(n, v) for n, v in args if n != "trim"]
        others = 0 if digits is not MISSING else 1
    if x.type != "double" or list(x.attrs["class"].data) != ["summaryDefault", "table"] or \
            not set(x.attrs) <= {"names", "class"} or others > 0:
        raise NotSupported("format() of this kind of summary, or with these arguments")
    if own:
        from .dispatch import refuse_own_method
        refuse_own_method(sess, "format", x.attrs["class"].data)
    (names, vals), d = _count_last(x), max(3, sess.options["digits"] - 3)
    places, shown = d, RVector("integer", [d])
    # (digits = NULL is getOption("digits") for format() and the usual ones for the zapping: R 4.5.3,
    # format(summary(c(1e-7, 1)), digits = NULL) keeps "0.0000001", and 1e-12 there is "0.00")
    if digits is NULL:
        shown = NULL
    elif digits is not MISSING:
        places, shown = _summary_digits(sess, digits)
        d = shown.data[0]
    if _missing(places):
        if not all(math.isfinite(v) for v in vals if v is not None) or None in vals or not any(vals):
            # (an infinite or missing value stays as it is, and of zeros only some go missing, R 4.5.3)
            raise NotSupported("format(digits =) of a summary, this value")
        places, vals = d, [places] * len(vals)
    count = len(vals) > 0 and names is not NULL and names.data[-1] == "NA's"
    top = max((abs(v) for v in vals if not _missing(v) and v not in (math.inf, -math.inf)), default=0)
    if top == 0 and digits is not MISSING and digits is not NULL and \
            len(digits.data) > sum(not _missing(v) and math.isfinite(v) for v in vals) > 0:
        raise NotSupported("format(digits =) of a summary of zeros, more numbers than zeros (R warns)")
    zapped = _zapped(vals, places) if d is not None and 1 <= d <= 22 else vals
    # (10^k is no double for k > 22 decimals, so that a value rounded there is right but for its last bits: where the
    # digits asked for would show them, no answer; stats-sum-many-digits-refused in rill-tests/stats/test_6.R)
    decimals = places + 4 - round(math.log10(top)) if top > 0 else 0
    # (of subnormal numbers, a tie of decimals can fall to the other side than R's: 12 of 135 programs with one,
    # design/rill.md, section 14; "s5-tiny", "s5-tiny-tie")
    if zapped is not vals and decimals > 22 and top >= 2.0 ** -1022:
        from . import fmt
        # (as many digits as are shown, the session's for NULL: "r9-digits-null*")
        at = sess.options["digits"] if shown is NULL else d
        # (a value with no more bits than the decimals keep is left as it is by round_digits, and is exact.  32 units, as
        # LAST_BITS: R's were up to 6 beside ours where 10^decimals is no double; so also of a value beside a tie of
        # the decimals kept, "r9-digits-null-vector")
        texts = []
        for k in (-32, 0, 32):
            moved = _zapped([v if _missing(v) or not math.isfinite(v) else v + k * math.ulp(v) for v in vals], places)
            texts.append(fmt.format_real(
                [z if _missing(z) or z == 0 or math.log10(math.ulp(z) * 6) > -decimals else y + k * math.ulp(y)
                 for z, y in zip(zapped, moved)], at, sess.options["scipen"]))
        if not texts[0] == texts[1] == texts[2]:
            raise NotSupported("format() of a summary with this many digits")
    shown_vals = zapped[:-1] if count else zapped
    args = [(n, v) for n, v in args if n not in ("x", "digits")]
    if all(_missing(v) for v in shown_vals):
        # (nsmall adds nothing to missing values, once it is read: R 4.5.3, format(summary(c(NA_real_, NA)), nsmall = 3)
        # is " NA" ... "NaN")
        _format(sess, PLAIN, args + [("x", RVector("double", [1.0])), ("digits", shown)])
        args = [(n, v) for n, v in args if n != "nsmall"]
    out = _format(sess, PLAIN, args + [("x", RVector("double", shown_vals, None)), ("digits", shown)]).data
    if count:
        from . import fmt
        # (the count at 15 digits: "s5-count-digits")
        out = [*out, None if zapped[-1] is None else fmt.format_real([zapped[-1]], 15, sess.options["scipen"])[0]]
    return RVector("character", list(out), {"names": names} if names is not NULL else None)


def _summary_digits(sess, v):
    """format.summaryDefault's digits: (the number as given, for the zapping; the integer part to format with). What
    isn't a number is an error before anything is formatted (stats-sum-digits in rill-tests/stats/test_6.R)."""
    if isinstance(v, RVector) and v.type == "complex" and not v.data or _is_data_frame(v) and not v.data:
        raise RError("invalid 'digits'", PLAIN)  # ("s5-digits-none")
    if _is_data_frame(v):
        raise RError("invalid 'type' (list) of argument", PLAIN)
    if not isinstance(v, RVector) or v.type == "character":
        raise RError("non-numeric argument to binary operator", PLAIN)
    if v.type == "complex":
        raise RError("invalid 'type' (complex) of argument", PLAIN)
    # (a number counts whatever its class, "s5-print-digits-class", but where the class has an arithmetic of its own)
    if v.type not in ("logical", "integer", "double") or _own_arithmetic(sess, v):
        raise NotSupported("format(digits =) of a summary, this value")
    if not v.data:
        raise RError("invalid 'digits'", PLAIN)
    # (its names and dim don't count; of several the first formats and the largest zaps, and a missing one makes every
    # value missing: stats-sum-digits-several in rill-tests/stats/test_6.R)
    e = v.data[0]
    if v.attrs or len(v.data) > 1:
        # (R warns of a number that is no integer, or whose sum with the four digits zapping keeps is none)
        if not _missing(e) and not abs(e) < 2 ** 31 or \
                v.type != "double" and max((k for k in v.data if k is not None), default=0) > 2 ** 31 - 5:
            raise NotSupported("format(digits =) of a summary, this value")
    if _missing(e) or not abs(e) < 2 ** 31:
        if not _missing(e):
            sess.warn("NAs introduced by coercion to integer range", PLAIN)
        return 0, RVector("integer", [None])
    lost = {k is None for k in v.data if _missing(k)}
    most = max(v.data) if not lost else None if lost == {True} else math.nan
    if len(lost) > 1 or not lost and not abs(most) < 2 ** 31:
        raise NotSupported("format(digits =) of a summary, this value")
    return most, RVector("integer", [int(e)])


def _own_arithmetic(sess, v):
    """Whether adding to v is a method's: a factor's gives NA, a version's is an error, the program's own is unknown."""
    cls = list(_classes(v))
    if cls in ([], ["Date"], ["difftime"]):
        return False
    from .dispatch import refuse_own_method
    for g in ("Ops", "+", "max"):
        refuse_own_method(sess, g, cls)
    return bool(set(cls) & {"factor", "numeric_version", "package_version", "R_system_version", "roman", "POSIXlt"})


def _zapped(vals, places):
    """A summary's values as format() and print() zap them for digits = places, which may have a fraction."""
    if not places < 10 ** 6:
        # (the largest value takes at most 309 places off: what is left is far below the smallest double)
        return list(vals)
    return zapsmall(vals, _whole_places(vals, places) + 4)


def _whole_places(vals, places):
    """The whole digits at which zapping vals to places, a number with a fraction, rounds them."""
    if places != int(places):
        # (digits with a fraction are rounded with the largest value's logarithm: R 4.5.3, digits = 2.4 keeps 3.6e-03
        # beside 681.5, and 0.00 for 1e-7 beside 1; stats-sum-digits in rill-tests/stats/test_6.R)
        top = max((abs(v) for v in vals if not _missing(v) and math.isfinite(v)), default=0)
        scale = math.log10(top) if top > 0 else 0
        places = math.floor(places - scale + 0.5) + round(scale)
    return int(places)


def digits_read(sess, vals, count, v):
    """Refuses the digits = v of a printed summary of the numbers vals, the last one an NA count if count, where R shows
    them otherwise than at v's first number cut to a whole one, which is all Rill's printing reads."""
    finite = [e for e in vals if not _missing(e) and math.isfinite(e)]
    if not finite and isinstance(v, RVector) and v.type == "complex" and v.data and v.data[0] is not None \
            and 1 <= v.data[0].real < 23:
        if v.data[0].imag != 0:
            sess.warn("imaginary parts discarded in coercion", PLAIN)  # ("s5-digits-imaginary")
        return
    if isinstance(v, RVector) and not _is_factor(v) and v.type in ("logical", "integer", "double") and v.data \
            and not _missing(v.data[0]) and 1 <= v.data[0] < 23:
        first = int(v.data[0])
        if len(v.data) == 1 and first == v.data[0] or not finite:
            return
        if any(_missing(e) for e in v.data):
            # (a missing number makes every finite value missing; of zeros, those at its place:
            # stats-sum-print-digits-missing* in rill-tests/stats/test_6.R)
            if not any(finite) and not any(_missing(e) for e in v.data[:len(finite)]):
                return
        else:
            from . import fmt
            shown = []
            for k in (max(v.data), first):
                z = _zapped(vals, k)
                n = len(z) - 1 if count else len(z)
                shown.append([fmt.format_real(part, d, sess.options["scipen"]) for part, d in ((z[:n], first), (z[n:], 15))])
            if shown[0] == shown[1]:
                return
    raise NotSupported("digits = of a summary, this value")


def check_date_digits(sess, digits):
    """digits = of a Date's summary, printed, formatted or in a data frame: one value or none changes nothing, not even
    0 or text ("sum-frame-date", "cx1-frame-date-digits"); R's errors for the others."""
    if digits is MISSING or digits is NULL:
        return
    if not isinstance(digits, (RVector, RList)):
        raise RError("comparison (!=) is possible only for atomic and list types", PLAIN)
    if len(digits.data) > 1:
        raise RError("'length = %d' in coercion to 'logical(1)'" % len(digits.data), PLAIN)
    if isinstance(digits, RVector) and digits.data:
        from .base import _digits_integer
        warning = _digits_integer(digits)[1]
        if warning:
            sess.warn(warning, PLAIN)


def print_digits(sess, v, digits):
    """The digits = of print() for a summary v: format()'s for numbers, then 1 to 22 ("cx1-print-digits"), one whole
    number for text, a data frame's summary among it, and time differences ("cx1-print-digits-text"); a Date's summary
    doesn't read them (None)."""
    if not v.data:
        return None
    if has_class(v, "summaryDefault"):
        from .dispatch import refuse_own_method
        refuse_own_method(sess, "print", ["summaryDefault"])
    if has_class(v, "Date"):
        check_date_digits(sess, digits)
        return None
    if v.type == "double" and not has_class(v, "difftime"):
        if digits is NULL:
            raise RError("invalid 'digits'", PLAIN)
        names, vals = _count_last(v)
        # (of several the first formats and the largest zaps: only where both show the same; a complex number is read
        # where there is nothing to round: "stats-sum-print-digits-missing-inf")
        if isinstance(digits, RVector) and (
                len(digits.data) > 1 and digits.type not in ("character", "complex") or
                digits.type == "complex" and not any(not _missing(e) and math.isfinite(e) for e in vals)):
            digits_read(sess, vals, names is not NULL and names.data[-1:] == ["NA's"], digits)
            return int(digits.data[0].real)
        d, whole = _summary_digits(sess, digits)
        k = whole.data[0]
    elif digits is NULL:
        # (for a time difference the session's own, not three fewer: "s-difftime-null-digits",
        # "s5-difftime-null-digits")
        return sess.options["digits"] if has_class(v, "difftime") else None
    else:
        from .base import _digits_integer
        k, warning = _digits_integer(digits)
        if warning:
            sess.warn(warning, PLAIN)
        d = k
    if k is None or not 1 <= k <= 22:
        if has_class(v, "difftime"):
            sess.write_out("Time differences in %s\n" % v.attrs["units"].data[0])
        raise RError("invalid value %d for 'digits' argument" % (-2 ** 31 if k is None else k), PLAIN)
    return d


def print_time_controls(sess, args):
    """print(quote =) of a time difference's summary: an error of R's whatever its value, after digits = is read and the
    unit is written ("s5-difftime-quote")."""
    given = dict(args)
    if "quote" in given:
        if "digits" in given:
            print_digits(sess, given["x"], given["digits"])
        sess.write_out("Time differences in %s\n" % given["x"].attrs["units"].data[0])
        raise RError('formal argument "quote" matched by multiple actual arguments', PLAIN)


# the characters a cell of a data frame's summary has room for in the reservation (a number at 22 digits)
CELL_CHARS = 24
# (how far R's 12-digit decimal of a very small or large number may lie beside ours, relatively: Rill's own bound,
# eight times the farthest recorded)
LAST_BITS = 32 * EPS


def _summary_df(sess, df, digits, maxsum, qtype, call):
    """summary.data.frame: each column's summary as cells "name:value  ", the names and the values padded to their
    widest, under its name centred over the colon; a "table" of strings, NA where a column has fewer cells."""
    # (help(summary): digits = max(3, getOption("digits") - 3), maxsum = 7)
    if digits is MISSING:
        digits = RVector("integer", [max(3, sess.options["digits"] - 3)])
    m = RVector("integer", [7]) if maxsum is MISSING else maxsum
    # (the peak: a column's copy as floats, one at a time; every cell, and the cells' text and padding, a level's
    # character up to ESCAPE_BOUND columns wide)
    from .base import ESCAPE_BOUND
    from .strings import CHAR_BYTES
    longest = max((len(c.data) for c in df.data if isinstance(c, RVector)), default=0)
    rows, text, most, held = 9, 0, 0, 0
    for c in df.data:
        if _is_factor(c):
            levels = c.attrs["levels"].data
            k = _most_kept(m, len(levels))
            rows, most, held = max(rows, k), max(most, len(levels)), held + k
            text += k * ESCAPE_BOUND * max((len(s or "") for s in levels), default=0)
    # (a factor's counts are made one factor at a time, and stay; its strings, widths and paddings with its cells)
    with mem.reserve(rows * len(df.data), "character", (longest, "double"), (rows * len(df.data), "character"),
                     (7 * len(df.data), "double"), *_factor_room(most, 0), (held, "integer"), (4 * held, "list"),
                     extra_bytes=2 * CHAR_BYTES * text + CELL_CHARS * CHAR_BYTES * (rows + 1) * len(df.data)):
        return _summary_df_cells(sess, df, digits, m, qtype, call, [], [])


def _signif12(x):
    """A column's summary to 12 significant digits, those a data frame's summary keeps whatever digits = is: at
    digits = NULL and options(digits = 15), 1.234567890123456 shows as 1.23456789012 ("sdf-twelve-digits").
    Rounded as by signif(), which at a tie isn't always the nearest decimal ("t-summary-twelve-digits-ties",
    "sdf-twelve-digits-boundary"); numbers below 1e-11 or from 1e34 to the nearest, the last bits not known
    (_unsure12)."""
    if x is None or x != x or math.isinf(x) or x == 0:
        return x
    return _signif(x, 12) if _power_exact(x, 12) else float("%.11e" % x)


def _ends12(raw, vals):
    """The six values raw, vals to 12 digits: two more lists of them, where the last bits of one or more are not known
    (_signif12), those a little lower and a little higher (LAST_BITS), else none.  Beside a tie at the 12th digit the
    two are the decimals on its two sides.  A cell is shown only if its text is the same for all three, and refused
    otherwise ("r8-frame-twelve", "r8-frame-twelve-refused")."""
    if all(x is None or x != x or math.isinf(x) or x == 0 or _power_exact(x, 12) for x in raw):
        return []
    ends = []
    for k in (1 - LAST_BITS, 1 + LAST_BITS):
        ends.append([v if x is None or x != x or math.isinf(x) or x == 0 or _power_exact(x, 12)
                     else float("%.11e" % (x * k)) * k for x, v in zip(raw, vals)])
    return ends


def _label_width(s):
    """The columns s takes as it is, not escaped (R's nchar(type = "width")): 0 for a control character."""
    from . import uchar
    w = 0
    for c in s:
        k = 1 if " " <= c <= "~" else uchar.klass(ord(c))
        if k == 3:
            import unicodedata
            if unicodedata.category(c) not in ("Cc", "Cf", "Mn"):
                raise NotSupported("summary() of a data frame with a character like %r" % c)
            k = 0
        w += min(k, 2)
    return w


def _column_summary(sess, col, m, qtype, call):
    """A column's summary before it is formatted: (names, "count", integers, []), ("text", strings), ("number", the
    six values and a count of NAs) or ("time", the six values as the column's kind, the count); at the end others of
    the same kind that have to give the same text (_ends12)."""
    if _is_factor(col):
        names, counts = _factor_counts(sess, col, m, True)
        return ["NA" if s is None else s for s in names], "count", RVector("integer", counts), []
    if _is_time(col) and col.type in ("logical", "integer", "double"):
        vals, nas = _six(sess, col, qtype, call, True)
        kept = {k: a for k, a in col.attrs.items() if k in ("class", "units")}
        out = [_signif12(e) for e in vals]
        same = [(RVector("double", e, kept), nas) for e in _ends12(vals, out)]
        return list(SUMMARY_NAMES) + (["NA's"] if nas else []), "time", (RVector("double", out, kept), nas), same
    if not isinstance(col, RVector) or col.attrs and set(col.attrs) - {"names"}:
        raise NotSupported("summary() of a data frame with this kind of column")
    if col.type == "logical":
        names, vals = _logical_counts(col)
        return names, "text", RVector("character", vals), []
    if col.type in ("character", "complex"):
        return ["Length", "Class", "Mode"], "text", RVector("character", [str(len(col.data)), col.type, col.type]), []
    vals, nas = _six(sess, col, qtype, call, True)
    names = list(SUMMARY_NAMES) + (["NA's"] if nas else [])
    out = [_signif12(e) for e in vals]
    out, *same = (RVector("double", e + ([float(nas)] if nas else []), {"names": RVector("character", names)})
                  for e in [out, *_ends12(vals, out)])
    return names, "number", out, same


def _column_strings(sess, kind, v, digits):
    """A column's summary as strings, formatted as format(digits =) formats it."""
    from .strings import _format
    if kind == "number":
        # (zapped, the count of NAs on its own and not padded: "stats-sum-1")
        # (a missing number among several digits makes every value missing, the count too: "s-frame-digits-na",
        # "s5-frame-digits-na-more")
        return ["NA" if s is None else s for s in _numeric_strings(sess, v, digits, True)[2]]
    if kind == "text":
        from .dispatch import refuse_own_method
        refuse_own_method(sess, "format", ["table"], True)
    if kind != "time":
        return _format(sess, PLAIN, [("x", v), ("digits", digits)]).data
    from . import dates
    vals, nas = v
    if has_class(vals, "Date"):
        check_date_digits(sess, digits)
        out = ["NA" if s is None else s for s in dates.as_character(vals).data]
    else:
        # (not zapped: 1.000e-10 mins beside 2.000e+00 mins, "sum-frame-difftime")
        out = list(dates.format_duration(sess, PLAIN, [("x", vals), ("digits", digits)]).data)
    return out + ([str(nas)] if nas else [])


def _summary_df_cells(sess, df, d, m, qtype, call, cols, heads):
    from . import fmt
    from .strings import CHAR_BYTES
    # (every column is summarised before one is formatted: "sum-frame-error-order")
    parts = [_column_summary(sess, col, m, qtype, call) for col in df.data]
    nrow = max([len(names) for names, *_ in parts] + [0])
    for (names, kind, v, same), head in zip(parts, df.attrs["names"].data):
        # (these strings are in _summary_df's reservation, but for characters past CELL_CHARS a cell)
        with mem.covered(len(names) * mem.ELEMENT_BYTES["character"] + CELL_CHARS * CHAR_BYTES * (len(names) + 1)):
            vals = _column_strings(sess, kind, v, d) if names else [""]
            if any(_column_strings(sess, kind, e, d) != vals for e in same):
                raise NotSupported("summary() of a data frame with numbers below 1e-11 or from 1e34 up, to so many digits")
        if not names:
            # (a factor without levels or NA: its one cell is "NULL:  ", shown only when another column has rows,
            # "sum-df-empty-factor-mixed")
            names = ["NULL"]
        # (a label is padded to the columns its escaped form takes, "\n" two: "sdf-escaped-label-padding")
        shown = [fmt.width(fmt.escape_string(s, "")) for s in names]
        pads = [" " * (max(shown) - w) for w in shown]
        cols.append([s + p + ":" + t + "  " for s, p, t in zip(names, pads, vals)][:nrow])
        # (the head's middle is over the colon, by the plain width of the first label with its padding, the other
        # labels' don't count: "sum-frame-head-first-label")
        head = "NA" if head is None else head
        w = _label_width(names[0] + pads[0])
        heads.append(" " * max(0, math.floor(w - _label_width(head) / 2)) + head)
    attrs = {"dim": RVector("integer", [nrow, len(cols)])}
    if cols:
        # (no columns: no dimnames; no rows: none for them, "sdf-empty-dimnames")
        attrs["dimnames"] = RList([RVector("character", [""] * nrow) if nrow else NULL, RVector("character", heads)])
    attrs["class"] = RVector("character", ["table"])
    return RVector("character", [e for c in cols for e in c + [None] * (nrow - len(c))], attrs)


def print_table(sess, v, opts, max_print, gap, right, na):
    """print() of a table of strings with two dimensions, summary.data.frame's: not quoted, justified left (right with
    right = TRUE), NA blank or na.print, each column the width of its widest cell or head, in blocks narrower than the
    line.  The other tables of strings are tables.py's."""
    from . import fmt
    from .base import _print_reservation
    d, dn = v.attrs.get("dim"), v.attrs.get("dimnames")
    if d is None or len(d.data) != 2 or not isinstance(dn, RList) or dn.attrs or NULL in dn.data or \
            not v.attrs.keys() <= {"dim", "dimnames", "class"}:
        if d is None or 0 not in d.data:
            from . import tables
            return tables.print_table(sess, v, opts, max_print, gap, right, na)
    nr, nc = d.data
    if nr == 0 or nc == 0:
        sess.write_out("< table of extent %d x %d >\n" % (nr, nc))
        return
    blank = ""
    if na is not None:
        from .tables import _na_text
        blank = _na_text(v, na)
    # (past max.print, the columns and then the rows that fit, one row at least; max = 0 still writes every row's label:
    # "sum-frame-print-max")
    shown_nc = nc if max_print is None or nr * nc <= max_print else min(nc, max_print)
    shown_nr = nr if max_print is None or nr * nc <= max_print else max(1, max_print // nc)
    with _print_reservation(RVector("character", [e if e is not None else blank for e in v.data])), \
            mem.reserve(0, "character", (nr + nc, "character"),
                        extra_bytes=2 * gap * nr * nc + 40 * sum(len(s or "") for x in dn.data for s in x.data)):
        labels, heads = (["<NA>" if s is None else fmt.escape_string(s, "") for s in x.data] for x in dn.data)
        cells = [blank if e is None else fmt.escape_string(e, "") for e in v.data]
        lw = max(map(fmt.width, labels))
        # (a column's width counts the rows left out too)
        widths = [max(map(fmt.width, [heads[j], *cells[j * nr:(j + 1) * nr]])) for j in range(shown_nc)]
        rows = range(nr if shown_nc == 0 else shown_nr)
        start = 0
        while True:
            end, used = start, lw
            # (a block that would fill the line exactly is broken: "sum-df-wrap-at-width")
            while end < shown_nc and (end == start or used + gap + widths[end] < opts.width):
                used += gap + widths[end]
                end += 1
            block = range(start, end)
            line = lambda label, texts: fmt._pad(label, lw, True) + "".join(
                " " * gap + fmt._pad(t, widths[j], not right) for j, t in zip(block, texts)) + "\n"
            sess.write_out(line("", [heads[j] for j in block]))
            for i in rows:
                sess.write_out(line(labels[i], [cells[j * nr + i] for j in block]))
            start = end
            if start >= shown_nc:
                break
    left_out = ((nr - shown_nr, "row"), (nc - shown_nc, "column"))
    omitted = ["%d %s%s" % (k, what, "" if k == 1 else "s") for k, what in left_out if k]
    if omitted:
        sess.write_out(' [ reached \'max\' / getOption("max.print") -- omitted %s ]\n' % " and ".join(omitted))


def print_date_summary(sess, v, opts, limit):
    """print() of a Date's summary: its days as text, quoted, with the count of NAs after them ("cx1-date-na"); one more
    than max.print all print, as in a named vector ("cx1-date-print-max")."""
    from . import fmt
    from .base import _print_prefix
    out = date_strings(sess, v)
    if len(out.data) > limit + 1:
        _print_prefix(sess, out, opts, limit)
    else:
        fmt.print_value(out, sess.write_out, opts, True)


def date_strings(sess, v):
    """A Date's summary as its format() gives it: the days, and the count of NAs under the name "NA's"."""
    from . import dates
    days = v
    if v.type == "character":
        # (Length, Class, Mode in a Date's class: the length is read as a day, the words are none, "cx1-date-complex")
        from .access import _parse_number
        read = [None if e is None else _parse_number(e) for e in v.data]
        if False in read:
            sess.warn("NAs introduced by coercion", PLAIN)
        days = RVector("double", [None if e is False else e for e in read], {"class": RVector("character", ["Date"])})
    out = list(dates.as_character(days).data)
    names = v.attrs.get("names", NULL)
    nas = v.attrs.get("NAs", NULL)
    if nas is not NULL:
        if not isinstance(nas, RVector) or len(nas.data) != 1 or nas.type not in ("integer", "double"):
            raise NotSupported("a Date's summary with this attribute NAs")
        from . import fmt
        names = RVector("character", [*([""] * len(out) if names is NULL else names.data), "NA's"])
        out.append(fmt.format_real([nas.data[0]], 15, 0)[0])
    # (no days, no names: "s5-date-empty")
    return RVector("character", out, {"names": names} if names is not NULL and out else None)


def format_time_summary(sess, x, args):
    """format() of a time difference's summary: its values to as many digits as print() shows and with their unit, the
    count of NAs after them; nsmall and width count for nothing ("r8-time-format")."""
    from . import dates
    for name, v in args:
        if name not in ("x", "digits", "nsmall", "width") or name == "digits" and not (
                isinstance(v, RVector) and not v.attrs and v.type in ("integer", "double") and len(v.data) == 1 and
                not _missing(v.data[0]) and 1 <= v.data[0] <= 15 and v.data[0] == int(v.data[0])):
            raise NotSupported("format(%s =) of this summary of a time difference" % name)
    digits = _arg(args, "digits")
    if digits is MISSING:
        digits = RVector("integer", [max(3, sess.options["digits"] - 3)])
    names, nas = x.attrs.get("names", NULL), x.attrs.get("NAs", NULL)
    bare = {"class": RVector("character", ["difftime"]), "units": x.attrs["units"]}
    out = dates.format_duration(sess, PLAIN, [("x", RVector(x.type, x.data, bare)), ("digits", digits)]).data
    if nas is not NULL:
        names = RVector("character", [*([""] * len(out) if names is NULL else names.data), "NA's"])
        out = [*out, str(nas.data[0])]
    return RVector("character", out, None if names is NULL else {"names": names})


def print_summary_default(sess, v, digits=None, limit=None, width=None, gap=1):
    """print() of a summary's strings, numbers or (without a class, from dates.py) time difference: format()'s strings
    without quotes, an NA blank unless the summary has a count of NAs ("sum-all-na" and "summary-blank")."""
    from . import fmt
    from .base import _print_reservation
    d = max(3, sess.options["digits"] - 3) if digits is None else digits
    opts = fmt.Options(d, sess.options["scipen"], sess.options["width"] if width is None else width)
    attrs = v.attrs or {}
    text = max([len(e or "") for e in v.data] + [24]) if v.type == "character" else 24
    with _print_reservation(RVector("character", ["x" * text] * len(v.data),
                                    {"names": attrs["names"]} if "names" in attrs else None)):
        names = attrs.get("names", NULL)
        if v.type == "character":
            strs = ["" if s is None else fmt.escape_string(s, "") for s in v.data]
        elif v.type != "double":
            raise NotSupported("printing this summary")
        elif "class" not in attrs:
            # (a time difference's numbers aren't zapped and its NAs show: "sum-time-print")
            strs = fmt.format_real(v.data, d, opts.scipen)
            # (one width without names too, NA and NaN among them: "r9-time-unnamed-empty")
            strs = [s.rjust(max(map(len, strs))) for s in strs]
            if "NAs" in attrs:
                # (blank names where there are none: "r8-time-unnamed")
                names = RVector("character", [*([""] * len(strs) if names is NULL else names.data), "NA's"])
                strs.append(str(attrs["NAs"].data[0]))
        else:
            given = MISSING if digits is None else RVector("double", [float(digits)])
            names, vals, strs = _numeric_strings(sess, v, given)
            count = names is not NULL and names.data[-1:] == ["NA's"]
            strs = ["" if s is None or _missing(e) and not count else s for e, s in zip(vals, strs)]
        n = len(strs)
        if names is NULL:
            if gap != 1:
                raise NotSupported("print(print.gap =) of a summary without names")
            if limit is not None and n > limit:
                raise NotSupported("printing a summary without names beyond max.print")
            fmt.print_value(RVector("character", strs), sess.write_out, opts, False)
            return
        # (as a named vector: max.print and one more all print, "summary-print-max", "s-max-print-one-more")
        shown = n if limit is None or n <= limit + 1 else limit
        if shown:
            # (numbers share one layout; text is as wide as the widest shown: "cx1-print-max-text")
            width = max(map(fmt.width, strs[:shown] if v.type == "character" else strs))
            fmt._print_named(strs[:shown], names.data[:shown], sess.write_out, opts, gap=gap, value_width=width)
        elif n:
            sess.write_out("\n")
        if shown < n:
            sess.write_out(' [ reached \'max\' / getOption("max.print") -- omitted %d entries ]\n' % (n - shown))


ENTRIES = {"median": median, "quantile": quantile, "var": var, "sd": sd, "fivenum": fivenum, "IQR": IQR,
           "mad": mad, "summary": summary, "cor": cor, "cov": cov}
