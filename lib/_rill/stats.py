"""Descriptive statistics (design/rill.md A3): median, quantile, var, sd, fivenum, IQR, mad and summary of
numeric vectors, as R 4.5.3 gives them (rill-tests/stats/test_2.R); imported at the first call (rill-more).

What R gives, observed:

- median: x[NA_integer_] for an NA (na.rm = FALSE) or no values; an odd length's middle element in x's own type
  (TRUE for logicals); else the mean of the two middle ones (mean's extended-precision rule).
- var and sd: the extended-precision sum over n, rounded to a double, is the mean; the squared deviations from it
  are summed in extended precision and divided by n - 1 there, then rounded once; sd is var's square root.
  Strings and complex numbers are coerced as as.double coerces them, with R's warnings.
- fivenum: Tukey's hinges, 0.5 (x[floor(d)] + x[ceiling(d)]) for d = 1, floor((n + 3) / 2) / 2, (n + 1) / 2 and
  their mirrors, in the sorted x with its names.  IQR: the two quartiles' difference.  mad: the constant times the
  (low, high or usual) median of the absolute deviations from the centre, which defaults to the median of x after
  its NAs are dropped.

Memory (design §8.5): each reserves its peak before it computes: a sorted copy of x as doubles and the result.
"""

import contextlib
import fractions
import math

from . import mem
from .eval import PLAIN, NotSupported, RError, _condition, method_call, user_call
from .summary import _LD, _ld_first, _ld_mean
from .values import MISSING, NULL, Lang, RList, RVector, has_class, sym

EPS = 2.220446049250313e-16
FUZZ = 4 * EPS
# (types 4 to 6, 8 and 9: Hyndman and Fan's a and b)
AB = {4: (0.0, 1.0), 5: (0.5, 0.5), 6: (0.0, 0.0), 8: (1 / 3, 1 / 3), 9: (3 / 8, 3 / 8)}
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
        p = fractions.Fraction(10) ** int(d)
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

# The nine types are the definitions of Hyndman and Fan as R's help page (?quantile, Types) states them, computed with
# the formulas of NumPy's quantile methods and of SciPy's stats.quantile (both BSD-3-Clause; in Sagebrush lib/numpy
# _quantile_virtual_index and lib/_scipy_stats_py.py _quantile_last), in plain Python so that numpy isn't loaded here.
# AB has the continuous types' (a, b), but for type 7, whose index NumPy writes apart ("linear"); M the discontinuous
# ones' m.
M = {1: 0.0, 2: 0.0, 3: -0.5}
# (?quantile: probs up to 2e-14 outside [0, 1] are moved to the end; the last doubles taken are 100 EPS outside,
# p-low-limit and p-high-limit)
PROBS_SLACK = 100 * EPS
NOT_NUMBERS = "non-numeric argument to binary operator"
OUTSIDE = "'probs' outside [0,1]"


def _position(n, p, t, fuzz):
    """(j, g): the quantile is (1 - g) x[j] + g x[j + 1], places of the n sorted values counted from 1.

    ?quantile, fuzz: it protects floor(n p + m) against rounding.  How far, seen in 7 printed digits: a place counts
    as the whole number k above it up to fuzz * k below (types 1-3: f-limit-2, f-limit-3, w-slack-below-2, -3; types
    4-9: c-slack-below, c-default-date; no k: c-default-inf); a continuous type's weight under fuzz is none
    (c-slack-above, c-default-date).  The discontinuous types' g tests see the place itself: type 3 a little below an
    even k takes x[k + 1] (w-type3-even-odd, w-half-type3), and just above k every one does (w-default-above)."""
    if t == 7:
        # (NumPy's "linear": the index (n - 1) p, counted from 0, and its own fraction; no fuzz, _fuzz)
        at = (n - 1) * p
        j = math.floor(at)
        return j + 1, at - j
    if t in AB:
        a, b = AB[t]
        at = n * p + (a + p * (1 - a - b))
    else:
        at = n * p + M[t]
    j = math.floor(at + fuzz * at)
    g = at - j
    if t in AB:
        return j, g if g >= fuzz else 0.0
    if t == 3:
        return j, 0.0 if g == 0 and j % 2 == 0 else 1.0
    above = 1.0 if g > 0 else 0.0
    return j, above if t == 1 else (1 + above) / 2


def _quantile1(x, p, t, fuzz=None, refusal=None):
    """The quantile at p of the sorted values x (None when there are none).  refusal: the message for values that
    can't be averaged (Dates, strings): R's error wherever a value isn't simply one of them (x2-type2-no-average,
    x2-interp-no-fraction, c-string-empty)."""
    if _missing(p):
        if refusal and t not in (1, 3):
            raise RError(refusal, PLAIN)  # (x2-date-p, x2-string-p)
        return p
    n = len(x)
    j, g = _position(n, p, t, (0.0 if t == 7 else FUZZ) if fuzz is None else fuzz)
    if j + (g > 0) > n + 2:
        # (only a large fuzz goes there: R's answer is the last value up to n + 2 and NA from n + 3 on, c-fuzz-past)
        raise NotSupported("quantile() with a fuzz that moves a place past the last value")
    # (before the first value and after the last, that value: t-values-1..9)
    lo, hi = (x[min(max(k, 1), n) - 1] if n else None for k in (j, j + 1))
    # (one of the two values, which an infinite neighbour doesn't reach, x-inf-exact; equal ones are their own average,
    # for Dates and strings too, c-equal-neighbours)
    if g == 0 or lo == hi and lo is not None:
        return lo
    if g == 1:
        return hi
    if refusal:
        raise RError(refusal, PLAIN)
    return None if lo is None else (1 - g) * lo + g * hi


def _kept(data, na_rm, call, missing=_missing):
    """The values without NA and NaN; an error for one unless na.rm (x-has-na, r-count)."""
    if na_rm:
        return [e for e in data if not missing(e)]
    if any(missing(e) for e in data):
        raise RError("missing values and NaN's not allowed if 'na.rm' is FALSE", call)
    return data


def _quantiles(sess, x, probs, na_rm, t, call, what="quantile"):
    """The quantiles of numbers (floats, None for NA) at probs already checked, for this and other modules; the caller
    has reserved them and the sorted copy."""
    x = _sorted_numbers(_kept(x, na_rm, call))
    return [_quantile1(x, p, t) for p in probs]


def _type(v, call):
    """type: a whole number 1 to 9, integer or double (t-is-..., t-frac-1..8)."""
    if isinstance(v, RVector) and v.type in ("integer", "double") and not _is_factor(v) and len(v.data) == 1 \
            and v.data[0] in range(1, 10):
        if _classes(v):
            raise NotSupported("quantile(type =) with a class")
        return int(v.data[0])
    raise RError("'type' must be an integer in 1..9", call)


def _classes(v):
    return v.attrs["class"].data if getattr(v, "attrs", None) and "class" in v.attrs else ()


def _string_probs(data, call):
    """Strings as probs are never computed with: the message says whether one is outside [0, 1] as text (p-string,
    p-word, x2-pstring-types, c-probs-odd)."""
    import re
    outside = [e is not None and re.match("[2-9A-Za-z]", e) is not None for e in data]
    if any(outside):
        raise RError(OUTSIDE, call)
    if all(e is None or re.fullmatch(r"0(\.\d*)?|1", e) for e in data):
        raise RError(NOT_NUMBERS, PLAIN)
    raise NotSupported("quantile(probs =) as these strings")


def _probs(sess, v, call):
    """probs as floats in [0, 1] (None for NA); every other kind is an error of R's or refused."""
    from .values import RBuiltin, RClosure
    if v is NULL or isinstance(v, RList) and not v.data:
        return []  # (p-null, c-probs-odd)
    if isinstance(v, (RClosure, RBuiltin)):
        from .listops import function_type
        sess.warn("is.na() applied to non-(list or vector) of type '%s'" % function_type(sess, v), PLAIN)
        raise RError("comparison (<) is possible only for atomic and list types", PLAIN)  # (p-func)
    if isinstance(v, RList):
        if "data.frame" in _classes(v) and len(v.data) == 1:
            return _probs(sess, v.data[0], call)  # (p-df)
        if not v.attrs and all(isinstance(e, RVector) and e.type == "double" and not e.attrs and len(e.data) == 1
                               and not _missing(e.data[0]) and 0 <= e.data[0] <= 1 for e in v.data):
            raise RError(NOT_NUMBERS, PLAIN)  # (p-list)
    if not isinstance(v, RVector):
        raise NotSupported("quantile(probs =) of this kind of value")
    if _is_factor(v):
        for op in "<>":
            sess.warn("\u2018%s\u2019 not meaningful for factors" % op, PLAIN)
        raise RError("missing value where TRUE/FALSE needed", PLAIN)  # (p-factor)
    if v.type == "character":
        _string_probs(v.data, call)
    if v.type == "complex" and v.data:
        raise RError("invalid comparison with complex values", PLAIN)  # (p-complex)
    if v.type not in ("logical", "integer", "double") or set(_classes(v)) - {"Date"}:  # (p-date)
        raise NotSupported("quantile(probs =) of this kind of value")
    if any(not _missing(e) and not -PROBS_SLACK <= e <= 1 + PROBS_SLACK for e in v.data):
        raise RError(OUTSIDE, call)
    return [e if _missing(e) else min(1.0, max(0.0, float(e))) for e in v.data]


def _fuzz(v, t, call):
    """fuzz as a number, or None when not given (f-is-..., c-fuzz-odd)."""
    if v is MISSING:
        return None
    if v is not NULL and not isinstance(v, RVector) or _classes(v):
        raise NotSupported("quantile(fuzz =) of this kind of value")
    if v is NULL or len(v.data) != 1:
        raise RError("length(fuzz) == 1L is not TRUE", call)
    e = v.data[0]
    if v.type == "complex" and not _missing(e):
        raise RError("invalid comparison with complex values", PLAIN)
    if v.type not in ("logical", "integer", "double") or _missing(e) or math.isinf(e):
        raise RError("is.finite(fuzz) is not TRUE", call)
    if e < 0:
        raise RError("fuzz >= 0 is not TRUE", call)
    if e > 2:
        # (2 is the largest whose answers are recorded for every type, f-is-two)
        raise NotSupported("quantile(fuzz =) above 2")
    if t == 7 and e:
        # (R lets it act from below only, unlike every other continuous type, w-slack-above-7)
        raise NotSupported("quantile(type = 7) with a fuzz other than 0")
    return float(e)


def _named(v, n):
    """Whether the n quantiles get names: by default when there are any; names = is one logical value or number, and what
    else is an error, also without probs, is in the cases n-names-..., c-names-odd and c-digits-order."""
    if v is MISSING:
        return n > 0
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double", "complex") or _is_factor(v):
        raise RError("invalid 'x' type in 'x && y'", PLAIN)
    if len(v.data) > 1:
        raise RError("'length = %d' in coercion to 'logical(1)'" % len(v.data), PLAIN)
    if not v.data or _missing(v.data[0]):
        if n:
            raise RError("missing value where TRUE/FALSE needed", PLAIN)
        return False
    return bool(v.data[0]) and n > 0


def _digits(sess, v, call, n):
    """digits for n labels: the whole part of a number from 1 up (n-digits-..., c-digits-order, c-digits-many)."""
    if v is MISSING:
        return 7  # (?quantile, Usage)
    if not isinstance(v, RVector) or v.type not in ("integer", "double") or {"factor", "Date"} & set(_classes(v)):
        raise RError("is.numeric(digits) is not TRUE", call)
    if any(_missing(e) or e < 1 for e in v.data):
        raise RError("digits >= 1 is not TRUE" if len(v.data) == 1 else "digits >= 1 are not all TRUE", call)
    many = n >= LABELS_TOGETHER
    if not v.data and many:
        raise NotSupported("quantile(digits = numeric(0)) with %d probs or more" % LABELS_TOGETHER)
    if not v.data:
        raise RError("argument is of length zero", PLAIN)
    if len(v.data) > 1 and not many:
        raise RError("the condition has length > 1", PLAIN)
    d = v.data[0]
    if many and d >= 2 ** 31:
        raise NotSupported("quantile(digits =) of this size")
    if many and d >= 23:
        raise RError("invalid value %d for 'digits' argument" % d, PLAIN)
    if not many and d > 50:
        sess.warn("'digits' reduced to 50", PLAIN)
        return 50
    return int(d)


# (from this many probs on, NA counted, the labels share one layout: l-99, l-100, l-100-na)
LABELS_TOGETHER = 100


def _decimal(v, digits):
    """v to digits significant digits: the digits without zeros at the end, and the power of ten of the first."""
    mantissa, power = ("%.*e" % (digits - 1, v)).split("e")
    return mantissa.replace(".", "").rstrip("0") or "0", int(power)


def pct_name(p, digits):
    """One label: 100 p in fixed notation to digits significant digits, without zeros at the end (?quantile, names:
    n-digits-..., n-small); the whole part keeps all its digits, 33%, unless v rounds up to a power of ten, 98.5 to 100
    (l-few-digits, n-digits-1); "" for NA."""
    if _missing(p):
        return ""
    v = 100 * p
    figures, power = _decimal(v, digits)
    if power >= digits and v >= 10 ** power:
        figures, power = _decimal(v, power + 1)
    if power < 0:
        return "0." + "0" * (-power - 1) + figures + "%"
    whole, rest = figures[:power + 1].ljust(power + 1, "0"), figures[power + 1:]
    return whole + ("." + rest if rest else "") + "%"


def _labels(sess, probs, digits):
    if len(probs) < LABELS_TOGETHER:
        return [pct_name(p, digits) for p in probs]
    # (the layout print() gives the numbers together, scipen included: l-100-..., p-many)
    from .fmt import format_real
    shown = iter(format_real([100 * p for p in probs if not _missing(p)], digits, sess.options["scipen"]))
    return ["" if _missing(p) else next(shown).strip() + "%" for p in probs]


def _values(sess, x, na_rm, call):
    """x's values as quantile() sorts them, before it does: (type, values), their kind and NAs checked."""
    from .values import RBuiltin, RClosure, REnv, Sym, cplx_na
    if x is NULL:
        return "double", []  # (x-null)
    kind = "environment" if isinstance(x, REnv) else "symbol" if isinstance(x, Sym) else None
    if isinstance(x, (RClosure, RBuiltin)):
        from .listops import function_type
        kind = function_type(sess, x)
    if kind and not na_rm:
        raise RError("anyNA() applied to non-(list or vector) of type '%s'" % kind, PLAIN)  # (x-func, x-env, x-symbol)
    if isinstance(x, RList) and x.data:
        cells = (e for col in x.data for e in (col.data if isinstance(col, RVector) else ()))
        if "data.frame" in _classes(x) and not na_rm and not any(_missing(e) for e in cells):
            return "data.frame", x.data
        if not _classes(x) and not any(_missing(e) for e in cells):
            return "list", x.data
    if not isinstance(x, RVector):
        raise NotSupported("quantile() of this kind of value")
    if x.type in ("logical", "integer", "double"):
        # (names and dim leave no trace: x-named, x-matrix)
        if len(_classes(x)) > 1 and not _is_factor(x) or set(_classes(x)) - {"factor", "ordered", "Date", "difftime"}:
            raise NotSupported("quantile() of a value of this class")
        return x.type, _kept(x.data, na_rm, call)
    if _classes(x):
        raise NotSupported("quantile() of a classed value of this kind")
    if x.type == "complex":
        data = _kept(x.data, na_rm, call, lambda z: cplx_na(z) or z != z)
        if not all(math.isfinite(z.real) and math.isfinite(z.imag) for z in data):
            raise NotSupported("quantile() of infinite complex numbers")
        return x.type, data
    if x.type != "character":
        raise NotSupported("quantile() of this kind of value")
    return x.type, _kept(x.data, na_rm, call)


def quantile(sess, call, args):
    # (the checks in the order in which R's messages come: o-..., x2-ordered-messages)
    call = user_call(call)
    x, t = _arg(args, "x"), _arg(args, "type")
    t = 7 if t is MISSING else _type(t, call)  # (?quantile, Usage)
    factor = _is_factor(x)
    if factor and "ordered" not in _classes(x):
        raise RError("(unordered) factors are not allowed", call)
    if factor and t not in (1, 3):
        raise RError("'type' must be 1 or 3 for ordered factors", call)
    na_rm = _arg(args, "na.rm")
    na_rm = na_rm is not MISSING and _condition(na_rm, PLAIN)
    size = len(x.data) if isinstance(x, RVector) else 0
    probs = _arg(args, "probs")
    n, wide = (5, 0) if probs is MISSING else _labels_room(probs)
    with mem.reserve(n, "double", (size, "double"), (n, "character"), extra_bytes=400 * wide):
        kind, data = _values(sess, x, na_rm, call)
        probs = [0.0, 0.25, 0.5, 0.75, 1.0] if probs is MISSING else _probs(sess, probs, call)
        n = len(probs)
        fuzz = _fuzz(_arg(args, "fuzz"), t, call)
        if kind in ("list", "data.frame"):
            # (x-list, x-df1)
            raise RError("'x' must be atomic" if kind == "list" else "cannot xtfrm data frames", PLAIN)
        out = _result(sess, call, x, kind, data, probs, t, fuzz)
        if _named(_arg(args, "names"), n):
            digits = _digits(sess, _arg(args, "digits"), call, n)
            out.attrs = {**(out.attrs or {}), "names": RVector("character", _labels(sess, probs, digits))}
        elif n and "Date" in _classes(x) and "names" in x.attrs:
            # (R leaves the chosen elements' own names there, c-date-lt; not modelled)
            raise NotSupported("quantile(names = FALSE) of named Dates")
        return out


def _labels_room(v):
    """(how many probs v holds, how many of their labels are wide), from v as it is given."""
    while isinstance(v, RList) and len(v.data) == 1:
        v = v.data[0]
    data = v.data if isinstance(v, (RVector, RList)) else ()
    # (a label takes more than a string's allowance only when 100 p needs many decimals, 1e-300 all of its 298:
    # n-small; labels that share a layout then all do)
    tiny = sum(1 for p in data if isinstance(p, float) and 0 < p < 1e-60)
    return len(data), len(data) if tiny and len(data) >= LABELS_TOGETHER else tiny


def _result(sess, call, x, kind, data, probs, t, fuzz):
    """The quantiles without their names, of x's class where that has a meaning (x-types-..., x2-date-storage)."""
    date, factor = "Date" in _classes(x), _is_factor(x)
    refusal = '* not defined for "Date" objects' if date else NOT_NUMBERS if kind == "character" else None
    if refusal and t == 7:
        # (an error whatever is asked for, even nothing: x2-date-p, x2-date-one, x2-date-empty, x2-string-p)
        raise RError(refusal, PLAIN)
    if kind in ("character", "complex"):
        from .vecops import sort
        data = sort(sess, call, [("x", RVector(kind, data))]).data
    else:
        data = _sorted_numbers(data if date or factor else [float(e) for e in data])
    out = [_quantile1(data, p, t, fuzz, refusal) for p in probs]
    if factor:
        # (a NaN prob is NA, there are no NaN codes: c-ordered-attr)
        return RVector("integer", [None if _missing(e) else e for e in out],
                       {k: x.attrs[k] for k in ("levels", "class")})
    if date:
        if kind == "integer" and any(_missing(p) for p in probs):  # (c-date-storage)
            kind, out = "double", [None if e is None else float(e) for e in out]
        return RVector(kind, out, {"class": x.attrs["class"]})
    if kind in ("character", "complex"):
        # (a NaN prob as text or as a complex number: c-nan-prob)
        nan = "NaN" if kind == "character" else complex(math.nan, 0)
        return RVector(kind, [nan if e is not None and isinstance(e, float) else e for e in out])
    return RVector("double", out, {k: x.attrs[k] for k in ("class", "units")} if "difftime" in _classes(x) else None)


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


def _median_values(vals, typ):
    """The median of non-missing values (floats or the type's own elements) as (type, element)."""
    n = len(vals)
    if n == 0:
        return typ, None
    xs = _sorted_numbers(vals)
    half = (n + 1) // 2
    if n % 2:
        return typ, xs[half - 1]
    a, b = float(xs[half - 1]), float(xs[half])
    return "double", _ld_mean(lambda: iter((a, b)), 2, typ == "double")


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
        return RVector("complex", [cplx_of(_ld_mean(lambda: iter((a.real, b.real)), 2),
                                           _ld_mean(lambda: iter((a.imag, b.imag)), 2))])


# ---------------------------------------------------------------- var and sd

def _var(vals, na_rm):
    """var() of floats (None for NA): None for NA."""
    if na_rm:
        vals = [v for v in vals if not _missing(v)]
    elif any(_missing(v) for v in vals):
        return None
    n = len(vals)
    if n < 2:
        return None
    m = _LD.of(_ld_first(lambda: iter(vals), n).to_double()).neg_()
    q = _LD()
    for v in vals:
        d = _LD.of(v).add(m)
        q = q.add(d.mul(d))
    return q.div_int(n - 1).to_double()


def _var_values(sess, x, call):
    """var's x as floats, with R's errors and warnings under `call`."""
    if x is NULL:
        raise RError("'x' is NULL", call)
    if _is_factor(x):
        raise RError("Calling var(x) on a factor x is defunct.\n"
                     "  Use something like 'all(duplicated(x)[-1L])' to test for a constant vector.", call)
    if not isinstance(x, RVector):
        raise NotSupported("var() of this kind of value")
    if _is_time(x) and has_class(x, "difftime"):
        from .dates import numbers
        x = numbers(x)
    if x.attrs and set(x.attrs) - {"names"}:
        raise NotSupported("var() of a matrix or a value with attributes (A3's matrices)")
    return _as_double(sess, x, call)


def _var_args(args, fn):
    na_rm = _arg(args, "na.rm")
    if isinstance(na_rm, RVector) and len(na_rm.data) == 1 and na_rm.type in ("logical", "integer", "double") \
            and _missing(na_rm.data[0]):
        err = RError("missing value where TRUE/FALSE needed", PLAIN)
        err.frames = ("sd", "var") if fn == "sd" else ("var",)
        raise err
    return False if na_rm is MISSING else _flag(na_rm, "%s(na.rm =)" % fn)


def var(sess, call, args):
    na_rm = _var_args(args, "var")
    y, use = _arg(args, "y", NULL), _arg(args, "use")
    use = _use(use, call) if use is not MISSING else "na.or.complete" if na_rm else "everything"
    if y is not NULL:
        # (var(x, y) is cov(x, y) of x and y as var coerces them)
        x = _var_values(sess, _arg(args, "x"), call)
        if _is_factor(y):
            raise NotSupported("var(y =) of a factor")
        y = _var_values(sess, y, call)
        return _two(sess, call, x, y, use, "pearson", False)
    vals = _var_values(sess, _arg(args, "x"), call)
    if use != ("na.or.complete" if na_rm else "everything"):
        # (one vector with use =: its missing values as cov's use treats them)
        if not vals and use in ("all.obs", "pairwise.complete.obs"):
            raise RError("'x' is empty", call)
        missing = any(_missing(v) for v in vals)
        if missing and use == "all.obs":
            raise RError("missing observations in cov/cor", call)
        if use in ("complete.obs", "pairwise.complete.obs", "na.or.complete"):
            vals = [v for v in vals if not _missing(v)]
            if not vals and use == "complete.obs":
                raise RError("no complete element pairs", call)
        na_rm = False
    with mem.reserve(1, "double", (len(vals), "double")):
        return RVector("double", [_var(vals, na_rm)])


# ---------------------------------------------------------------- cor and cov of two vectors

USES = ("all.obs", "complete.obs", "pairwise.complete.obs", "everything", "na.or.complete")
COR_METHODS = ("pearson", "kendall", "spearman")


def _use(v, call):
    """cor's use, partially matched; anything else is R's error."""
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
        raise NotSupported("use = other than one string")
    u = v.data[0]
    if u in USES:
        return u
    hits = [w for w in USES if u and w.startswith(u)]
    if len(hits) == 1:
        return hits[0]
    raise RError("invalid 'use' argument", call)


def _cor_method(v, fn):
    if v is MISSING:
        return "pearson"
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
        raise NotSupported("%s(method =) other than one string" % fn)
    m = v.data[0]
    hits = [w for w in COR_METHODS if m and w.startswith(m)]
    if m in COR_METHODS or len(hits) == 1:
        return m if m in COR_METHODS else hits[0]
    err = RError("'arg' should be one of \u201cpearson\u201d, \u201ckendall\u201d, \u201cspearman\u201d",
                 PLAIN)
    err.frames = (fn, "match.arg")
    raise err


def _ld_sqrt(v):
    """The 80-bit square root of an _LD value, rounded once (NaN for a negative number)."""
    if v.kind != "num" or v.num == 0:
        return v if v.kind != "inf" or not v.neg else _LD.special("nan")
    if v.num < 0:
        return _LD.special("nan")
    m, e = v.num, v.exp
    # (scaled to at least 2 * 64 + 2 bits with an even exponent; a sticky bit for an inexact root)
    k = max(0, 2 * BITS_LD + 2 - m.bit_length())
    if (e - k) % 2:
        k += 1
    m <<= k
    r = math.isqrt(m)
    return _LD((r << 1) | (1 if r * r != m else 0), (e - k) // 2 - 1)


BITS_LD = 64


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


def _pair_values(v, which, call):
    if isinstance(v, list):
        return v
    if isinstance(v, RList) and v.attrs and "row.names" in v.attrs:
        # (R makes a matrix of it: cor(d, y) is each column's correlation with y)
        raise NotSupported("cor() and cov() of a data frame and another value")
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or _is_factor(v):
        raise RError("'%s' must be numeric" % which, call)
    if v.attrs and set(v.attrs) - {"names"}:
        raise NotSupported("cor() and cov() of a matrix (A3's matrices)")
    return _numeric_elements(v)


def _missing_observations(x, frame, cols, empty_frame, use, call):
    """R's errors for missing observations in cor(x) or cov(x) of a matrix or data frame, which come before any result
    and so stay catchable (R 4.5.3): use = "all.obs" with no elements is "'x' is empty" and with an NA or NaN is
    "missing observations in cov/cor"; use = "complete.obs" with no complete row is "no complete element pairs".
    Read in place: no container per row or per column (a frame's columns are its own list, a matrix's elements are
    indexed in its column-major storage)."""
    dim = x.attrs.get("dim")
    if use not in ("all.obs", "complete.obs") or not (frame or len(dim.data) == 2):
        return
    if frame:
        nc = len(cols)
        nr = 0 if empty_frame or not nc else len(cols[0].data)

        def at(i, j):
            return cols[j].data[i]
        elements = (e for c in cols for e in c.data)
    else:
        nr, nc = dim.data
        data = x.data

        def at(i, j):
            return data[i + j * nr]
        elements = iter(data)

    def missing(e):
        return e is None or isinstance(e, float) and e != e
    if use == "all.obs":
        if not nr or not nc:
            raise RError("'x' is empty", call)
        if any(missing(e) for e in elements):
            raise RError("missing observations in cov/cor", call)
    elif not nc or not any(all(not missing(at(i, j)) for j in range(nc)) for i in range(nr)):
        raise RError("no complete element pairs", call)


def _two(sess, call, x, y, use, method, cor):
    """cov(x, y) or cor(x, y) of two vectors (None for NA)."""
    if y is NULL:
        # (a data frame alone is R's correlation matrix of its columns, which Rill doesn't compute yet (a numeric
        # matrix is _matrix's); only a vector alone is R's error)
        if (isinstance(x, (RVector, RList)) and x.attrs and ("dim" in x.attrs or "class" in x.attrs
                                                             and "data.frame" in x.attrs["class"].data)):
            # (a matrix or data frame that isn't all numbers or logicals is R's own error, caught as any is; a
            # data frame with no rows is R's matrix of NAs, whatever its columns' types, so it is refused too)
            frame = isinstance(x, RList) and "dim" not in x.attrs
            cols = x.data if frame else [x]
            empty_frame = frame and all(isinstance(c, (RVector, RList)) and len(c.data) == 0 for c in cols)
            if not empty_frame and not all(isinstance(c, RVector) and c.type in ("logical", "integer", "double") and not _is_factor(c)
                       for c in cols):
                raise RError("'x' must be numeric" if cor else "is.numeric(x) || is.logical(x) is not TRUE", call)
            _missing_observations(x, frame, cols, empty_frame, use, call)
            raise NotSupported("cor() and cov() of a matrix or data frame")
        raise RError("supply both 'x' and 'y' or a matrix-like 'x'", call)
    xs, ys = _pair_values(x, "x", call), _pair_values(y, "y", call)
    if method != "pearson" and use not in ("everything", "all.obs"):
        # (the rank methods drop incomplete pairs first, by R's own cbind and complete.cases)
        if len(xs) != len(ys):
            raise NotSupported("cor(method = \"%s\") of vectors of different lengths with use = \"%s\"" % (method, use))
        if not xs and use == "pairwise.complete.obs":
            raise RError("both 'x' and 'y' must be non-empty", call)
    if len(xs) != len(ys):
        raise RError("incompatible dimensions", call)
    if not xs and use in ("all.obs", "pairwise.complete.obs"):
        raise RError("'x' is empty", call)
    with mem.reserve(1, "double", (2 * len(xs), "double")):
        pairs = list(zip(xs, ys))
        incomplete = any(_missing(a) or _missing(b) for a, b in pairs)
        if incomplete:
            if use == "all.obs":
                raise RError("missing observations in cov/cor", call)
            if use == "everything":
                return RVector("double", [None])
            pairs = [(a, b) for a, b in pairs if not (_missing(a) or _missing(b))]
        if not pairs and use == "complete.obs":
            raise RError("no complete element pairs", call)
        n = len(pairs)
        if n < 2:
            return RVector("double", [None])
        xs, ys = [a for a, _ in pairs], [b for _, b in pairs]
        if method == "spearman":
            xs, ys = _ranks(xs), _ranks(ys)
        if method == "kendall":
            # (sign products over ordered pairs, exact)
            sxy = sxx = syy = 0
            for i in range(n):
                for j in range(i + 1, n):
                    dx = (xs[i] > xs[j]) - (xs[i] < xs[j])
                    dy = (ys[i] > ys[j]) - (ys[i] < ys[j])
                    sxy += 2 * dx * dy
                    sxx += 2 * dx * dx
                    syy += 2 * dy * dy
            cov, vx, vy = float(sxy), _LD(sxx, 0), _LD(syy, 0)
        else:
            mx = _LD.of(_ld_first(lambda: iter(xs), n).to_double()).neg_()
            my = _LD.of(_ld_first(lambda: iter(ys), n).to_double()).neg_()
            sxy, sxx, syy = _LD(), _LD(), _LD()
            for a, b in zip(xs, ys):
                dx, dy = _LD.of(a).add(mx), _LD.of(b).add(my)
                sxy, sxx, syy = sxy.add(dx.mul(dy)), sxx.add(dx.mul(dx)), syy.add(dy.mul(dy))
            cov, vx, vy = sxy.div_int(n - 1).to_double(), sxx.div_int(n - 1), syy.div_int(n - 1)
        if not cor:
            return RVector("double", [cov])
        # (each standard deviation the 80-bit root rounded to a double; the quotient in double, within [-1, 1])
        sx, sy = _ld_sqrt(vx).to_double(), _ld_sqrt(vy).to_double()
        if sx == 0 or sy == 0:
            sess.warn("the standard deviation is zero", call)
            return RVector("double", [None])
        # (IEEE division: a product of the deviations that underflows to 0 gives NaN over 0, R 4.5.3)
        d = sx * sy
        r = cov / d if d != 0 else math.nan if cov == 0 or cov != cov else math.copysign(math.inf, cov)
        return RVector("double", [max(-1.0, min(1.0, r)) if r == r else r])


def _cor_cov(cor):
    fn = "cor" if cor else "cov"

    def f(sess, call, args):
        use = _arg(args, "use")
        use = "everything" if use is MISSING else _use(use, call)
        method = _cor_method(_arg(args, "method"), fn)
        if not cor and method != "pearson" and use == "pairwise.complete.obs":
            raise RError("cannot handle 'pairwise.complete.obs'", call)
        x, y = _arg(args, "x"), _arg(args, "y", NULL)
        if y is NULL and isinstance(x, RVector) and x.attrs and "dim" in x.attrs:
            return _matrix(sess, call, x, use, method, cor)
        return _two(sess, call, x, y, use, method, cor)
    return f


def _matrix(sess, call, x, use, method, cor):
    """cor(m) or cov(m) of a numeric matrix, R 4.5.3, a p x p matrix with the columns' names on both sides.  Its
    covariances are cov(x, y) of each pair of columns (_two), bit for bit R's; its correlations come from them:
    c[i, j] / (sqrt(c[i, i]) * sqrt(c[j, j])), each root a double's, clamped to [-1, 1], the diagonal exactly 1 (R's
    values, checked bit for bit on 920 entries).  A column with zero standard deviation is NA against the others, with
    R's one warning; fewer than 2 rows is NA throughout.  Pearson's, with no NA, only."""
    from .mat import dims
    from .values import RList
    d = dims(x)
    # (R's own errors come before any refusal, so they stay catchable, R 4.5.3: a character matrix is "'x' must be
    # numeric" in cor() and cov()'s check "is.numeric(x) || is.logical(x) is not TRUE"; then R's errors for missing
    # observations, whatever the method: _missing_observations)
    plain = d is not None and not set(x.attrs) - {"dim", "dimnames"}
    if plain and x.type == "character":
        raise RError("'x' must be numeric" if cor else "is.numeric(x) || is.logical(x) is not TRUE", call)
    if plain and x.type in ("logical", "integer", "double"):
        # (and R's errors for missing observations: no elements, an NA or NaN with use = "all.obs", no complete row
        # with use = "complete.obs")
        _missing_observations(x, False, [x], False, use, call)
    if d is None or x.type not in ("logical", "integer", "double") or set(x.attrs) - {"dim", "dimnames"}:
        raise NotSupported("cor() and cov() of this kind of matrix")
    if method != "pearson":
        raise NotSupported("cor() and cov() of a matrix with method = \"%s\"" % method)
    nr, nc = d
    if any(e is None or e != e for e in x.data):
        raise NotSupported("cor() and cov() of a matrix with NA or NaN")
    if use == "pairwise.complete.obs":
        # (R 4.5.3 gives a constant column's own correlation NA there, not 1: not fitted)
        raise NotSupported("cor() and cov() of a matrix with use = \"pairwise.complete.obs\"")
    if nc == 0 or (nr == 0 and use != "everything"):
        # (no columns is a 0 x 0 matrix, or R's "'x' is empty" with use = "all.obs": not fitted)
        raise NotSupported("cor() and cov() of a matrix with no rows or no columns")
    names = None
    dn = x.attrs.get("dimnames")
    if dn is not None and isinstance(dn, RList) and len(dn.data) == 2 and dn.data[1] is not NULL:
        names = dn.data[1]
    with mem.reserve(nc * nc, "double", (nr * nc, "double")):
        cols = [RVector("double", [float(e) for e in x.data[j * nr:(j + 1) * nr]]) for j in range(nc)]
        c = [None] * (nc * nc)
        for i in range(nc):
            for j in range(i, nc):
                c[i + j * nc] = c[j + i * nc] = _two(sess, call, cols[i], cols[j], use, method, False).data[0]
        out = c
        if cor:
            sd = [None if c[i + i * nc] is None else math.sqrt(c[i + i * nc]) for i in range(nc)]
            out = [None] * (nc * nc)
            zero = False
            for i in range(nc):
                for j in range(nc):
                    if sd[i] is None or sd[j] is None:
                        continue
                    if i == j:
                        out[i + j * nc] = 1.0
                    elif sd[i] == 0 or sd[j] == 0:
                        zero = True
                    else:
                        # (clamped to [-1, 1], a NaN kept: R 4.5.3, columns overflowing to Inf, or holding one, give
                        # NaN against the others, the diagonal still 1)
                        q = c[i + j * nc] / (sd[i] * sd[j])
                        out[i + j * nc] = q if q != q else max(-1.0, min(1.0, q))
            if zero:
                sess.warn("the standard deviation is zero", call)
        attrs = {"dim": RVector("integer", [nc, nc])}
        if names is not None:
            attrs["dimnames"] = RList([names, names])
        return RVector("double", out, attrs)


cor = _cor_cov(True)
cov = _cor_cov(False)


def sd(sess, call, args):
    na_rm = _var_args(args, "sd")
    x = _arg(args, "x")
    if x is NULL:
        x = RVector("double", [])
    try:
        vals = _var_values(sess, x, PLAIN)
    except RError as err:
        err.frames = ("sd", "var")
        raise
    with mem.reserve(1, "double", (len(vals), "double")):
        v = _var(vals, na_rm)
        return RVector("double", [None if v is None else math.sqrt(v) if v == v else v])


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
    call = user_call(call)
    t = 7 if t is MISSING else _type(t, call)
    if x is NULL:
        x = RVector("double", [])
    if not isinstance(x, RVector) or x.type == "complex":
        raise NotSupported("IQR() of this kind of value")
    vals = _as_double(sess, x, PLAIN) if x.type == "character" else _numeric_elements(x)
    with mem.reserve(1, "double", (len(vals), "double")):
        lo, hi = _quantiles(sess, vals, [0.25, 0.75], na_rm, t, call)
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


def _summary_class():
    return RVector("character", ["summaryDefault", "table"])


def summary(sess, call, args):
    """summary() of a vector, a factor, a Date, a time difference or a data frame, by R's help page of summary: each
    method takes the call's arguments by its own formals.  A table's is tablefns.py's."""
    obj = _arg(args, "object")
    if _is_data_frame(obj):
        given, dots = _match_method(args, ("object", "maxsum", "digits", "..."), "summary.data.frame", call)
        qtype = _quantile_type_of(dots, call if any(not _is_factor(c) for c in obj.data) else None)
        return _summary_df(sess, obj, given.get("digits", MISSING), given.get("maxsum", MISSING), qtype, call)
    if _is_factor(obj):
        given, _ = _match_method(args, ("object", "maxsum", "..."), "summary.factor", call)
        return _summary_factor(obj, given.get("maxsum", MISSING))
    if isinstance(obj, RList) and obj.attrs and "class" in obj.attrs and list(obj.attrs["class"].data) == ["lm"]:
        if len(args) != 1:
            raise NotSupported("summary() of a linear model with other arguments")
        from .lm import summary_lm
        return summary_lm(sess, obj, call)
    if _is_time(obj):
        return _summary_time(sess, obj, args, call)
    # (digits and quantile.type come after `...`: only their full names reach them, summary(x, 2) and
    # summary(x, dig = 2) have no digits; "sum-default-dots")
    given, _ = _match_method(args, ("object", "...", "digits", "quantile.type"), "summary.default", call)
    if obj is NULL:
        return _described(["0", "NULL", "NULL"])
    if not isinstance(obj, RVector) or obj.attrs and (
            "class" in obj.attrs or "levels" in obj.attrs or "dim" in obj.attrs and len(obj.attrs["dim"].data) == 2):
        raise NotSupported("summary() of this kind of value")
    if obj.type in ("character", "complex"):
        return _described([str(len(obj.data)), obj.type, obj.type])
    if obj.type == "logical":
        names, vals = _logical_counts(obj)
        return RVector("character", vals, {"names": RVector("character", names), "class": _summary_class()})
    vals, nas = _six(sess, obj, given.get("quantile.type", MISSING), call)
    # (the count of NAs isn't rounded: 1234 of them stay 1234 at digits = 2, "sum-default-count-digits")
    vals = _rounded(vals, given.get("digits", MISSING), call) + ([float(nas)] if nas else [])
    names = SUMMARY_NAMES + (("NA's",) if nas else ())
    return RVector("double", vals, {"names": RVector("character", list(names)), "class": _summary_class()})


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
    vals = _numeric_elements(x)
    with contextlib.nullcontext() if reserved else mem.reserve(7, "double", (len(vals), "double"), (7, "character")):
        keep = [e for e in vals if not _missing(e)]
        q = _quantiles(sess, keep, [0.0, 0.25, 0.5, 0.75, 1.0], False, t, call)
        mean = _ld_mean(lambda: iter(keep), len(keep), x.type == "double")
        return [*q[:3], mean, *q[3:]], len(vals) - len(keep)


def _rounded(vals, digits, call):
    """vals to digits significant digits, by signif() (R's help page of summary), digits recycled along them."""
    if digits is MISSING:
        return vals
    if digits is NULL:
        raise RError("invalid second argument of length 0", call)
    if not isinstance(digits, RVector) or digits.attrs and "class" in digits.attrs or len(digits.data) > len(vals):
        raise NotSupported("summary(digits =) of this kind")
    from .mathfn import _digit_list, _digits
    ds = _digit_list(_digits(digits, call), None)
    # (NA digits give NA, "sum-default-digits")
    return [None if e is None or _missing(ds[i % len(ds)]) else _signif(e, ds[i % len(ds)]) for i, e in enumerate(vals)]


def _signif(x, d):
    """signif(x, d): Rill's own signif(), and its help page's rule (signif_digits) for the numbers that one refuses."""
    # (help(Round): 1 to 22 digits, the nearest of them for another number; a number that is no integer in R is one
    # digit, mathfn._digit_list)
    d = 22 if d == math.inf else 1 if abs(d) >= 2 ** 31 else min(max(d, 1), 22)
    from .mathfn import _signif1
    try:
        return _signif1(x, d)
    except NotSupported:
        if d > 15:
            # (the last bits of R's differ from the rule's, "sum-default-digits-16")
            raise NotSupported("summary(digits =) above 15 of this number") from None
        return signif_digits(x, d)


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
    vals, nas = _six(sess, x, _quantile_type_of(dots, call), call)
    if date and nas:
        raise NotSupported("summary() of a Date with missing values")
    # (without digits, 12 for a Date and the session's for a time difference: "sum-time-digits", 12345.6789012 and
    # 1.234568 from numbers of 17 digits)
    digits = given.get("digits", RVector("integer", [12 if date else sess.options["digits"]]))
    attrs = {"names": RVector("character", list(SUMMARY_NAMES)),
             "class": RVector("character", ["summaryDefault", "Date" if date else "difftime"])}
    if nas:
        attrs["NAs"] = RVector("integer", [nas])
    if not date:
        attrs["units"] = x.attrs["units"]
    return RVector("double", _rounded(vals, digits, call), attrs)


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


def _slots(m, n, nas):
    """How many counts maxsum = m leaves for a factor's n levels (an NA count takes one of them), or None where the
    levels all fit.  What isn't one number is R's error where m is compared or used ("sum-factor-maxsum-kinds")."""
    if m is NULL or isinstance(m, RVector) and not m.data:
        raise RError("argument is of length zero", PLAIN)
    if not isinstance(m, RVector) or m.attrs and "class" in m.attrs:
        raise NotSupported("summary(maxsum =) of this kind")
    if m.type == "character" and nas:
        raise RError("non-numeric argument to binary operator", PLAIN)
    if len(m.data) > 1:
        raise RError("the condition has length > 1", PLAIN)
    if m.type == "complex":
        raise RError("invalid comparison with complex values", PLAIN)
    e = m.data[0]
    if _missing(e):
        raise RError("missing value where TRUE/FALSE needed", PLAIN)
    if m.type == "character":
        # (without an NA count to take off, a string is compared with the number of levels as a string, "12" < "2", and
        # read as a number afterwards)
        from .access import _parse_number
        from .collate import key
        if not key(str(n)) > key(e):
            return None
        e = _parse_number(e)
        if e is False or _missing(e):
            raise RError("NA/NaN argument", PLAIN)
        if n <= e:
            # (R leaves out levels there, "sum-factor-maxsum-string-compare")
            raise NotSupported('summary(maxsum = "%s"), text that sorts before the number of levels' % m.data[0])
    slots = float(e) - (1 if nas else 0)
    return slots if n > slots else None


def _factor_counts(obj, m):
    """summary.factor's (names, counts): the levels' counts; where they are more than maxsum = m, the m - 1 most
    frequent, in decreasing order (ties in level order), and "(Other)" for the rest; then "NA's"."""
    from .factors import levels_of
    levels = levels_of(obj)
    n = len(levels)
    counts = [0] * n
    nas = 0
    for e in obj.data:
        if _missing(e):
            nas += 1
        else:
            # (help(tabulate): codes that aren't integers are truncated and those of no level ignored; arithmetic on a
            # factor and an ordered one leaves 0.5, "sum-factor-double-codes")
            k = int(e)
            if 1 <= k <= n:
                counts[k - 1] += 1
    names, out = list(levels), counts
    slots = _slots(m, n, nas)
    if slots is not None:
        if slots == -math.inf:
            raise RError("result would be too long a vector", PLAIN)
        mixed = RError("only 0's may be mixed with negative subscripts", PLAIN)
        if n > 1 and slots <= -1:
            raise mixed
        if slots < -MAX_BLANKS:
            raise NotSupported("summary() of a factor without levels at this maxsum")
        # (with the levels in decreasing count and p the positions slots, slots + 1, ... n, as `:` gives them
        # ("factor-maxsum-colon-fuzz"), each truncated: x[-p] is kept and x[p] summed.  So maxsum = 2.7 keeps the first
        # and the last of eight ("sum-factor-maxsum-explicit"), one level at 0.5 is neither kept nor summed, x[-0] and
        # x[0], and no level at -2 gives two blank names with NA counts: "sum-factor-odd-maxsum")
        from .base import colon
        order = sorted(range(n), key=lambda i: -counts[i])
        p = [int(k) for k in colon(None, PLAIN, [(None, RVector("double", [e])) for e in (slots, float(n))]).data]

        def pick(ks):
            if min(ks) < 0 < max(ks):
                raise mixed
            if min(ks) < 0:
                gone = set(ks)
                return [i for k, i in enumerate(order) if -k - 1 not in gone]
            return [order[k - 1] if k <= n else None for k in ks if k]
        kept, rest = pick([-k for k in p]), pick(p)
        names = ["" if i is None else levels[i] for i in kept] + ["(Other)"]
        out = [None if i is None else counts[i] for i in kept] + [sum(counts[i] for i in rest)]
    if nas:
        names, out = names + ["NA's"], out + [nas]
    return names, out


def _summary_factor(obj, maxsum):
    # (help(summary): maxsum = 100)
    names, out = _factor_counts(obj, RVector("integer", [100]) if maxsum is MISSING else maxsum)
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
        places, shown = _summary_digits(digits)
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
    if zapped is not vals and decimals > 22:
        from . import fmt
        # (a value with no more bits than the decimals keep is left as it is by round_digits, and is exact; 4 units:
        # 10^decimals and the division each add at most about one unit in the last place, here and in R)
        texts = [fmt.format_real([z if _missing(z) or z == 0 or math.log10(math.ulp(z) * 6) > -decimals else z + k * math.ulp(z)
                                  for z in zapped], d, sess.options["scipen"]) for k in (-4, 0, 4)]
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
        out = [*out, None if zapped[-1] is None else fmt.format_real([zapped[-1]], 15, sess.options["scipen"])[0]]
    return RVector("character", list(out), {"names": names} if names is not NULL else None)


def _summary_digits(v):
    """format.summaryDefault's digits: (the number as given, for the zapping; the integer part to format with). What
    isn't a number is an error before anything is formatted (stats-sum-digits in rill-tests/stats/test_6.R)."""
    if not isinstance(v, RVector) or v.type == "character":
        raise RError("non-numeric argument to binary operator", PLAIN)
    if v.type == "complex":
        raise RError("invalid 'type' (complex) of argument", PLAIN)
    if v.attrs and "class" in v.attrs or v.type not in ("logical", "integer", "double"):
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
        return 0, RVector("integer", [None])
    lost = {k is None for k in v.data if _missing(k)}
    most = max(v.data) if not lost else None if lost == {True} else math.nan
    if len(lost) > 1 or not lost and not abs(most) < 2 ** 31:
        raise NotSupported("format(digits =) of a summary, this value")
    return most, RVector("integer", [int(e)])


def _zapped(vals, places):
    """A summary's values as format() and print() zap them for digits = places, which may have a fraction."""
    if not places < 10 ** 6:
        # (the largest value takes at most 309 places off: what is left is far below the smallest double)
        return list(vals)
    if places != int(places):
        # (digits with a fraction are rounded with the largest value's logarithm: R 4.5.3, digits = 2.4 keeps 3.6e-03
        # beside 681.5, and 0.00 for 1e-7 beside 1; stats-sum-digits in rill-tests/stats/test_6.R)
        top = max((abs(v) for v in vals if not _missing(v) and math.isfinite(v)), default=0)
        scale = math.log10(top) if top > 0 else 0
        places = math.floor(places - scale + 0.5) + round(scale)
    return zapsmall(vals, int(places) + 4)


def digits_read(sess, vals, count, v):
    """Refuses the digits = v of a printed summary of the numbers vals, the last one an NA count if count, where R shows
    them otherwise than at v's first number cut to a whole one, which is all Rill's printing reads."""
    finite = [e for e in vals if not _missing(e) and math.isfinite(e)]
    if not finite and isinstance(v, RVector) and v.type == "complex" and v.data and v.data[0] is not None \
            and 1 <= v.data[0].real < 23:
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


def print_digits(sess, x, v):
    """print(<summary x>, digits = v), before digits is read: only a numeric summary's numbers depend on more than the
    first one, and only where the program has no print method of its own for it."""
    if x.type != "double" or list(x.attrs["class"].data) != ["summaryDefault", "table"] or "units" in x.attrs:
        return
    from .dispatch import refuse_own_method
    refuse_own_method(sess, "print", ["summaryDefault"])
    if v is NULL:
        raise RError("invalid 'digits'", PLAIN)
    names, vals = _count_last(x)
    digits_read(sess, vals, names is not NULL and names.data[-1:] == ["NA's"], v)


# the characters a cell of a data frame's summary has room for in the reservation (a number at 22 digits)
CELL_CHARS = 24


def _summary_df(sess, df, digits, maxsum, qtype, call):
    """summary.data.frame: each column's summary as cells "name:value  ", the names and the values padded to their
    widest, under its name centred over the colon; a "table" of strings, NA where a column has fewer cells."""
    # (help(summary): digits = max(3, getOption("digits") - 3), maxsum = 7)
    if digits is MISSING:
        digits = RVector("integer", [max(3, sess.options["digits"] - 3)])
    if isinstance(digits, RVector) and digits.type == "double" and any(
            e is not None and e == e and abs(e) >= 2 ** 31 for e in digits.data):
        raise NotSupported("summary(digits =) of this size")
    m = RVector("integer", [7]) if maxsum is MISSING else maxsum
    # (the peak: a column's copy as floats, one at a time; every cell, and the cells' text and padding, a level's
    # character up to ESCAPE_BOUND columns wide)
    from .base import ESCAPE_BOUND
    from .strings import CHAR_BYTES
    longest = max([len(c.data) for c in df.data if isinstance(c, RVector)] + [0])
    rows, text = 9, 0
    for c in df.data:
        if _is_factor(c):
            levels = c.attrs["levels"].data
            k = len(levels) if maxsum is not MISSING else min(len(levels), 7)
            rows, text = max(rows, k + 2), text + (k + 2) * ESCAPE_BOUND * max([len(s or "") for s in levels] + [0])
    with mem.reserve(rows * len(df.data), "character", (longest, "double"), (rows * len(df.data), "character"),
                     (7 * len(df.data), "double"),
                     extra_bytes=2 * CHAR_BYTES * text + CELL_CHARS * CHAR_BYTES * (rows + 1) * len(df.data)):
        return _summary_df_cells(sess, df, digits, m, qtype, call, [], [])


def _signif12(x):
    """A column's summary to 12 significant digits, those a data frame's summary keeps whatever digits = is: at
    digits = NULL and options(digits = 15), 1.234567890123456 shows as 1.23456789012 ("sdf-twelve-digits").
    The decimal nearest to the exact number, which lies on one side of a tie ("sdf-twelve-digits-boundary")."""
    return None if x is None else float("%.11e" % x)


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
    """A column's summary before it is formatted: (names, "count", integers), ("text", strings), ("number", the six
    values and a count of NAs) or ("time", the six values as the column's kind, the count)."""
    if _is_factor(col):
        names, counts = _factor_counts(col, m)
        return ["NA" if s is None else s for s in names], "count", RVector("integer", counts)
    if _is_time(col) and col.type in ("logical", "integer", "double"):
        vals, nas = _six(sess, col, qtype, call, True)
        kept = {k: a for k, a in col.attrs.items() if k in ("class", "units")}
        vals = RVector("double", [_signif12(e) for e in vals], kept)
        return list(SUMMARY_NAMES) + (["NA's"] if nas else []), "time", (vals, nas)
    if not isinstance(col, RVector) or col.attrs and set(col.attrs) - {"names"}:
        raise NotSupported("summary() of a data frame with this kind of column")
    if col.type == "logical":
        names, vals = _logical_counts(col)
        return names, "text", RVector("character", vals)
    if col.type in ("character", "complex"):
        return ["Length", "Class", "Mode"], "text", RVector("character", [str(len(col.data)), col.type, col.type])
    vals, nas = _six(sess, col, qtype, call, True)
    names = list(SUMMARY_NAMES) + (["NA's"] if nas else [])
    vals = [_signif12(e) for e in vals] + ([float(nas)] if nas else [])
    return names, "number", RVector("double", vals, {"names": RVector("character", names)})


def _column_strings(sess, kind, v, digits):
    """A column's summary as strings, formatted as format(digits =) formats it."""
    from .strings import _format
    if kind == "number":
        # (zapped, the count of NAs on its own and not padded: "stats-sum-1")
        return _numeric_strings(sess, v, digits, True)[2]
    if kind == "text":
        from .dispatch import refuse_own_method
        refuse_own_method(sess, "format", ["table"], True)
    if kind != "time":
        return _format(sess, PLAIN, [("x", v), ("digits", digits)]).data
    from . import dates
    vals, nas = v
    if has_class(vals, "Date"):
        # (digits, where it is one number, changes nothing, not even 0: "sum-frame-date")
        e = digits.data[0] if isinstance(digits, RVector) and len(digits.data) == 1 else None
        if digits is not NULL and (isinstance(e, (str, complex)) or _missing(e) or abs(e) >= 2 ** 31):
            raise NotSupported("summary(digits =) of this kind for a Date")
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
    nrow = max([len(names) for names, _, _ in parts] + [0])
    for (names, kind, v), head in zip(parts, df.attrs["names"].data):
        # (these strings are in _summary_df's reservation, but for characters past CELL_CHARS a cell)
        with mem.covered(len(names) * mem.ELEMENT_BYTES["character"] + CELL_CHARS * CHAR_BYTES * (len(names) + 1)):
            vals = _column_strings(sess, kind, v, d) if names else [""]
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


def print_summary_default(sess, v, digits=None, limit=None):
    """print() of a summary's strings, numbers or (without a class, from dates.py) time difference: format()'s strings
    without quotes, an NA blank unless the summary has a count of NAs ("sum-all-na" and "summary-blank")."""
    from . import fmt
    from .base import _print_reservation
    d = max(3, sess.options["digits"] - 3) if digits is None else digits
    opts = fmt.Options(d, sess.options["scipen"], sess.options["width"])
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
            if "NAs" in attrs:
                names = RVector("character", [*names.data, "NA's"])
                strs.append(str(attrs["NAs"].data[0]))
        else:
            names, vals, strs = _numeric_strings(sess, v, MISSING if digits is None else RVector("integer", [digits]))
            count = names is not NULL and names.data[-1:] == ["NA's"]
            strs = ["" if s is None or _missing(e) and not count else s for e, s in zip(vals, strs)]
        n = len(strs)
        if names is NULL:
            if limit is not None and n > limit:
                raise NotSupported("printing a summary without names beyond max.print")
            fmt.print_value(RVector("character", strs), sess.write_out, opts, False)
            return
        # (as a named vector: max.print and one more all print, "summary-print-max")
        shown = n if limit is None or n <= limit + 1 else limit
        if shown:
            width = max(map(fmt.width, strs))
            fmt._print_named(strs[:shown], names.data[:shown], sess.write_out, opts, value_width=width)
        elif n:
            sess.write_out("\n")
        if shown < n:
            sess.write_out(' [ reached \'max\' / getOption("max.print") -- omitted %d entries ]\n' % (n - shown))


ENTRIES = {"median": median, "quantile": quantile, "var": var, "sd": sd, "fivenum": fivenum, "IQR": IQR,
           "mad": mad, "summary": summary, "cor": cor, "cov": cov}
