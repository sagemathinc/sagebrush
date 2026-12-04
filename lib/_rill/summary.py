"""Rill's summaries (design/rill.md A3): sum, prod, min, max and mean, as R
4.5.3 gives them (rill-tests/vec/, rill-tests/na/).

What R prints, observed:

- sum and prod accumulate doubles in extended precision (R's help: "extended-
  precision accumulators"): an 80-bit value (_LD: a 64-bit significand, an
  exponent range to 2**16384, gradual underflow to 2**-16445), rounded to
  nearest even after each step, then once to a double; so prod(c(rep(1e300,
  17), rep(1e-300, 17))) is Inf and the reversed order 0.  Each argument is
  summed (or multiplied) on its own and the results combined in double, so
  sum(0.1, 0.2, 0.3) is not sum(c(0.1, 0.2, 0.3)).  An integer sum is exact;
  it is a double once the running total, checked after each argument, has
  left the integer range (so sum(-5L, c(2147483647L, 1L)) is integer but
  sum(c(2147483647L, 1L), -5L) is double, as is an NA met after that).
- NA and NaN: arithmetic keeps the first one met (an NaN made on the way, as
  Inf - Inf, included), except that sum gives NA for an NA in any logical or
  integer argument; mean, min and max give NA if any element is NA, else NaN.
  With na.rm, a complex element is dropped when either part is NA or NaN.
- min and max: integer for logical and integer arguments, double with any
  double; with any string, character: the running result and each argument's
  own extreme are compared as numbers while both are numbers, as strings
  (a number printed to 7 significant digits) once either is a string.  No
  elements: Inf or -Inf, or NA for strings, with R's warning.
- mean: the extended-precision sum divided by n, corrected (doubles only; not
  integers or logicals) by the mean of the residuals, also in extended
  precision, then rounded once (an infinite first mean is the result; a
  complex mean is corrected only when both parts' first means are finite);
  trim takes floor(n * trim) from each end of the sorted values (0.5 or more:
  the median, an odd length's middle element in x's own type), an NA or NaN
  giving NA, and is an error for complex numbers; a negative trim, -Inf
  included, trims nothing.  R's mean is a function that dispatches to
  mean.default, which its errors and warnings name (Calls: mean ->
  mean.default).
- Factors: sum, prod, min, max and range dispatch on their first argument,
  so a factor there is Summary.factor's error (an ordered factor's sum or
  prod Summary.ordered's), its call the arguments' values with the factor as
  its codes; an ordered factor's min, max and range are its extreme levels,
  as Summary.ordered gives them; a factor's mean is NA with mean.default's
  warning.
- na.rm: sum, prod, min and max coerce it to one logical (na.rm = 1 and
  na.rm = "TRUE" drop NAs; a longer one, or one that coerces to NA, is an
  error); mean drops NAs only for one TRUE.

Memory (design §8.5): each reserves its whole peak before it computes: the
one-element result, and for a trimmed mean the sorted copy of x.
"""

import fractions
import math

from . import mem
from .eval import NotSupported, RError
from .values import NULL, RVector, cplx_of, cplx_parts

INT_MAX = 2147483647
RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}


# ---------------------------------------------------------------- extended precision

BITS = 64
# the exponent of the least significant bit of the smallest subnormal, and the power of two that overflows
# (x87's 80-bit format: minimum exponent -16382, 64-bit significand; R 4.5.3's prod underflows and
# overflows there)
LOW_EXP = -16445
HIGH_EXP = 16384


class _LD:
    """An 80-bit extended value: kind "num" (num * 2**exp, |num| < 2**64; a zero carries its sign in neg),
    "inf" (signed by neg), "na" or "nan" (R's two kinds of missing double, kept apart)."""
    __slots__ = ("kind", "num", "exp", "neg")

    def __init__(self, num=0, exp=0, neg=False):
        _set(self, num, exp, neg)

    @staticmethod
    def special(kind, neg=False):
        r = _LD.__new__(_LD)
        r.kind, r.num, r.exp, r.neg = kind, 0, 0, neg
        return r

    @staticmethod
    def of(x):
        """A double element (None is NA)."""
        if x is None:
            return _LD.special("na")
        x = float(x)
        if x != x:
            return _LD.special("nan")
        if math.isinf(x):
            return _LD.special("inf", x < 0)
        if x == 0:
            return _LD(0, 0, math.copysign(1.0, x) < 0)
        m, e = math.frexp(x)
        return _LD(int(m * (1 << 53)), e - 53)

    def missing(self):
        return self.kind in ("na", "nan")

    def add(self, o):
        if self.missing():
            return self
        if o.missing():
            return o
        if self.kind == "inf" or o.kind == "inf":
            if self.kind == "inf" and o.kind == "inf" and self.neg != o.neg:
                return _LD.special("nan")
            return self if self.kind == "inf" else o
        if self.num == 0 and o.num == 0:
            return _LD(0, 0, self.neg and o.neg)
        if self.num == 0:
            return o
        if o.num == 0:
            return self
        e = min(self.exp, o.exp)
        return _LD((self.num << (self.exp - e)) + (o.num << (o.exp - e)), e)

    def mul(self, o):
        if self.missing():
            return self
        if o.missing():
            return o
        neg = self.negative() != o.negative()
        if self.kind == "inf" or o.kind == "inf":
            if (self.kind == "num" and self.num == 0) or (o.kind == "num" and o.num == 0):
                return _LD.special("nan")
            return _LD.special("inf", neg)
        if self.num == 0 or o.num == 0:
            return _LD(0, 0, neg)
        return _LD(self.num * o.num, self.exp + o.exp)

    def negative(self):
        return self.num < 0 if self.kind == "num" and self.num else self.neg

    def neg_(self):
        if self.missing():
            return self
        if self.kind == "inf":
            return _LD.special("inf", not self.neg)
        return _LD(-self.num, self.exp, not self.neg)

    def div_int(self, n):
        """self / n (n a positive integer), rounded once."""
        if self.kind != "num" or self.num == 0:
            return self
        k = BITS + 2 + n.bit_length()
        q, r = divmod(abs(self.num) << k, n)
        # (a sticky bit below the quotient's: an inexact quotient never looks like a tie)
        m = (q << 1) | (1 if r else 0)
        return _LD(-m if self.num < 0 else m, self.exp - k - 1)

    def to_double(self):
        """The nearest double (None for NA)."""
        if self.kind == "na":
            return None
        if self.kind == "nan":
            return math.nan
        if self.kind == "inf":
            return -math.inf if self.neg else math.inf
        if self.num == 0:
            return -0.0 if self.neg else 0.0
        v = fractions.Fraction(self.num) * (fractions.Fraction(2) ** self.exp)
        try:
            return float(v)
        except OverflowError:
            return math.inf if v > 0 else -math.inf


def _set(r, num, exp, neg):
    """r := num * 2**exp rounded to the 80-bit format (ties to even), to a signed zero below the smallest
    subnormal or to an infinity at 2**HIGH_EXP; neg signs a zero num."""
    r.kind, r.neg = "num", neg
    if num == 0:
        r.num, r.exp = 0, 0
        return
    negative = num < 0
    a = -num if negative else num
    quantum = max(exp + a.bit_length() - BITS, LOW_EXP)
    if quantum > exp:
        shift = quantum - exp
        q, rem = a >> shift, a & ((1 << shift) - 1)
        half = 1 << (shift - 1)
        if rem > half or (rem == half and q & 1):
            q += 1
            if q.bit_length() > BITS:
                q >>= 1
                quantum += 1
        a, exp = q, quantum
    r.neg = negative
    if a == 0:
        r.num, r.exp = 0, 0
    elif a.bit_length() + exp > HIGH_EXP:
        r.kind, r.num, r.exp = "inf", 0, 0
    else:
        r.num, r.exp = (-a if negative else a), exp


def _double(x):
    """A double from an integer (an infinity past the largest double)."""
    try:
        return float(x)
    except OverflowError:
        return math.inf if x > 0 else -math.inf


def _first(total, x, op):
    """total op x in double, an NA or NaN met first kept (None is NA)."""
    if total is None or total != total:
        return total
    if x is None:
        return None
    return op(total, x)


# ---------------------------------------------------------------- arguments

# (the strings R reads as TRUE and FALSE when it coerces one to a logical)
_TRUE_STRINGS = ("TRUE", "true", "True", "T")
_FALSE_STRINGS = ("FALSE", "false", "False", "F")


def truth(v):
    """One element as R coerces it to a logical: True, False, or None where R can't (an NA, an NaN, a string
    other than R's TRUE and FALSE spellings, or not an atomic vector).  A factor is its code."""
    if not isinstance(v, RVector) or len(v.data) != 1:
        return None
    x = v.data[0]
    if x is None:
        return None
    if v.type == "logical":
        return x
    if v.type in ("integer", "double"):
        return None if x != x else x != 0
    if v.type == "complex":
        return None if x.real != x.real or x.imag != x.imag else x != 0
    if v.type == "character":
        return True if x in _TRUE_STRINGS else (False if x in _FALSE_STRINGS else None)
    return None


def _na_rm(args, call):
    """na.rm as sum, prod, min and max read it (R 4.5.3): one value coerced to a logical, so na.rm = 1 and
    na.rm = "TRUE" are TRUE; a longer one and one that coerces to NA are errors."""
    for name, v in args:
        if name == "na.rm":
            if isinstance(v, RVector) and len(v.data) > 1:
                raise RError("'length = %d' in coercion to 'logical(1)'" % len(v.data), call)
            flag = truth(v)
            if flag is None:
                raise RError("NA in coercion to boolean", call)
            return flag
    return False


def _values(args, what):
    """The `...` arguments' vectors (NULL skipped), refusing what isn't an atomic vector."""
    out = []
    for name, v in args:
        if name == "na.rm":
            continue
        if v is NULL:
            continue
        if not isinstance(v, RVector):
            raise NotSupported("%s() of this kind of value" % what)
        out.append(v)
    return out


def _is_na(e):
    return e is None or (isinstance(e, float) and e != e)


def _complex_na(e):
    """A complex element is.na() counts: NA, or a part NaN."""
    return e is None or e.real != e.real or e.imag != e.imag


def _top(vs):
    return max((v.type for v in vs), key=RANK.get, default="integer")


# ---------------------------------------------------------------- factors

def _shown(n):
    """How many of a vector's elements its deparse can show on an error's one line: R prints only the call's first
    line, and each element takes at least three characters ("1, "), so the rest are never built."""
    from .fmt import DEPARSE_CUTOFF
    return min(n, DEPARSE_CUTOFF // 3 + 2)


def _int_header(data, names=None):
    """Integer data as R deparses it in a call: 1L, 2:1, c(1L, NA), integer(0), c(n = 1L)."""
    from .values import Lang, sym
    n = len(data)
    if names is not None:
        if any(e is None for e in data):
            raise NotSupported("this factor in an error's call")
        return Lang(sym("c"), [(names[i], RVector("integer", [data[i]])) for i in range(_shown(n))])
    if n == 0:
        return Lang(sym("integer"), [(None, RVector("double", [0.0]))])
    if n == 1:
        return RVector("integer", [data[0]])
    if None not in data and abs(data[1] - data[0]) == 1 and all(data[i + 1] - data[i] == data[1] - data[0] for i in range(n - 1)):
        return Lang(sym(":"), [(None, RVector("double", [float(data[0])])), (None, RVector("double", [float(data[-1])]))])
    every_na = all(e is None for e in data)
    return Lang(sym("c"), [(None, RVector("integer", [e]) if (e is not None or every_na) else RVector("logical", [None]))
                           for e in (data[i] for i in range(_shown(n)))])


_EMPTY_CALL = {"logical": "logical", "double": "numeric", "character": "character"}


def _header_value(v):
    """An argument's value as R deparses it in Summary.factor's call, or a refusal where Rill can't write it."""
    from .values import Lang, sym
    from .factors import is_factor
    if v is NULL:
        return v
    if not isinstance(v, RVector) or is_factor(v) or (v.attrs and set(v.attrs) != {"names"}):
        raise NotSupported("this value in an error's call")
    names = list(v.attrs["names"].data) if v.attrs else None
    if v.type == "integer":
        return _int_header(v.data, names)
    if names is not None or v.type == "complex":
        raise NotSupported("this value in an error's call")
    if len(v.data) == 1:
        return v
    if not v.data:
        return Lang(sym(_EMPTY_CALL[v.type]), [(None, RVector("double", [0.0]))])
    every_na = all(e is None for e in v.data)
    return Lang(sym("c"), [(None, RVector(v.type if (e is not None or every_na) else "logical", [e]))
                           for e in (v.data[i] for i in range(_shown(len(v.data))))])


def _codes_header(f, names):
    """A factor's codes as R deparses them in the method's call: integers, or the doubles arithmetic left in a
    malformed factor (R 4.5.3: Summary.factor(c(1, 0.5), na.rm = FALSE))."""
    if f.type == "integer":
        return _int_header(f.data, list(names.data) if names is not None else None)
    attrs = {"names": names} if names is not None else None
    return _header_value(RVector(f.type, f.data, attrs))


def factor_dispatch(call, args, fn, others=("na.rm",)):
    """R's summaries dispatch on their first argument's class: a factor's sum, prod, min, max or range is
    Summary.factor's error (an ordered factor's sum or prod Summary.ordered's), its call the arguments' values
    with the factor as its codes, then na.rm (R 4.5.3: Summary.factor(c(1L, 3L), na.rm = FALSE))."""
    from .factors import is_factor
    dots = [(name, v) for name, v in args if name not in others]
    if not dots or not is_factor(dots[0][1]):
        return
    f = dots[0][1]
    # (the error's call, each argument's shown start of its values, reserved before it is built, as
    # factor_summary's: R 4.5.3 writes the whole vector, of which the one line shows the start)
    with mem.reserve(0, "list", extra_bytes=len(args) * _shown(max(len(v.data) if isinstance(v, RVector) else 1
                                                                   for _, v in args)) * CALL_CODE_BYTES):
        _factor_error(args, fn, others, dots, f)


def _factor_error(args, fn, others, dots, f):
    from .values import Lang, sym
    first = [name for name, _ in args if name != "na.rm"]
    if fn == "range" and first and first[0] == "finite":
        # (range dispatches on the first argument of its `...`, finite = included: written first, range.default's
        # .rangeNum takes min() of the factor, na.rm TRUE when finite is, R 4.5.3: range(finite = TRUE,
        # factor("a")) is 'min' in Summary.factor(1L, na.rm = TRUE))
        if len(dots) != 1 or "ordered" in f.attrs["class"].data:
            raise NotSupported("range() of a factor after its other arguments")
        given = dict((name, v) for name, v in args if name in others)
        fin = given["finite"]
        if not (isinstance(fin, RVector) and fin.type == "logical" and len(fin.data) == 1 and fin.data[0] is not None):
            raise NotSupported("range() of a factor after this finite =")
        names = f.attrs.get("names")
        na_rm = RVector("logical", [True]) if fin.data[0] else (
            _header_value(given["na.rm"]) if "na.rm" in given else RVector("logical", [False]))
        head = [(None, _codes_header(f, names)), ("na.rm", na_rm)]
        err = RError("\u2018min\u2019 not meaningful for factors", Lang(sym("Summary.factor"), head))
        err.frames = ["range", ".rangeNum", "Summary.factor"]
        raise err
    ordered = "ordered" in f.attrs["class"].data
    if ordered and fn not in ("sum", "prod"):
        raise NotSupported("%s() of an ordered factor" % fn)
    names = f.attrs.get("names")
    head = [(dots[0][0], _codes_header(f, names))]
    head += [(name, _header_value(v)) for name, v in dots[1:]]
    given = dict((name, v) for name, v in args if name in others)
    for name in others:
        if name == "na.rm":
            head.append(("na.rm", _header_value(given["na.rm"]) if "na.rm" in given else RVector("logical", [False])))
        elif name in given:
            head.append((name, _header_value(given[name])))
    method = "Summary.ordered" if ordered else "Summary.factor"
    msg = ("'%s' not defined for ordered factors" if ordered else "\u2018%s\u2019 not meaningful for factors") % fn
    err = RError(msg, Lang(sym(method), head))
    err.frames = [method]
    raise err


def factor_summaries(sess, call, args, fn, others=("na.rm",)):
    """A factor in a summary: Summary.factor's error with its call as factor_dispatch writes it, or, where that
    can't (an ordered factor's min, max or range, a factor after the first argument), the Summary group's method
    as factor_summary fits it; None when no factor is involved."""
    try:
        factor_dispatch(call, args, fn, others)
    except NotSupported:
        pass
    if fn == "range" and _arg_named(args, "finite"):
        # (with finite =, a factor first that factor_dispatch didn't answer is refused; otherwise range() doesn't
        # dispatch on a factor at all, and a Date first is range.Date's: R 4.5.3, a factor as na.rm included)
        from .factors import is_factor
        dots = [v for name, v in args if name not in others]
        if dots and is_factor(dots[0]):
            raise NotSupported("range() of a factor with finite =")
        return None
    return factor_summary(sess, call, args, fn)


def _arg_named(args, name):
    return any(n == name for n, _ in args)


# ---------------------------------------------------------------- sum and prod

# ---------------------------------------------------------------- the Summary group on a factor

def _is_factor(v):
    return isinstance(v, RVector) and bool(v.attrs) and "class" in v.attrs and "factor" in v.attrs["class"].data


# a factor's codes in an error's call: R writes the whole vector, of which the error's one line shows the start, so
# a long one is built only this far (at least a character a code, more than the line holds)
_CALL_CODES = 100
# (each code in the call: its vector of one, an object, a list and an integer, and its slot in the call's arguments;
# measured under CPython's tracemalloc at about 130 bytes, pinned in test/rill.test.ts)
CALL_CODE_BYTES = 256


def _well_formed(v):
    """A factor whose codes are integers among its levels' positions (or NA)."""
    levels = v.attrs.get("levels")
    k = len(levels.data) if isinstance(levels, RVector) else -1
    return v.type == "integer" and all(c is None or 1 <= c <= k for c in v.data)


def _codes_dput(codes):
    """A factor's codes as dput writes them in R's error call: 5L, 1:3, c(2L, NA) or integer(0) (only the start
    of a long one: see _CALL_CODES)."""
    from .values import Lang, sym
    n = len(codes)
    if not n:
        return Lang(sym("integer"), [(None, RVector("double", [0.0]))])
    if n == 1:
        return RVector("integer", [codes[0]])
    step = codes[1] - codes[0] if codes[0] is not None and codes[1] is not None else 0
    if step in (1, -1) and all(codes[i] is not None and codes[i + 1] is not None and codes[i + 1] - codes[i] == step
                               for i in range(n - 1)):
        return Lang(sym(":"), [(None, RVector("double", [float(codes[0])])),
                               (None, RVector("double", [float(codes[-1])]))])
    return Lang(sym("c"), [(None, RVector("integer", [e]) if e is not None else RVector("logical", [None]))
                           for e in codes[:_CALL_CODES]])


def _summary_call(method, vals, na_rm):
    """Summary.factor(...)'s call as R writes it: each argument as its tag and value, a factor as its codes, then
    na.rm (a few hundred bytes: a long factor's codes only as far as the error's line shows)."""
    from .values import Lang, sym
    args = []
    with mem.reserve(0, "list", extra_bytes=len(vals) * _CALL_CODES * CALL_CODE_BYTES):
        for n, v in vals:
            if v is NULL:
                args.append((n, NULL))
            elif _is_factor(v):
                args.append((n, _codes_dput(v.data)))
            elif isinstance(v, RVector) and (not v.attrs or set(v.attrs) == {"names"}) and len(v.data) <= _CALL_CODES:
                args.append((n, RVector(v.type, v.data)))
            else:
                raise NotSupported("Summary.factor's error with an argument of this kind")
        return Lang(sym(method), args + [("na.rm", RVector("logical", [na_rm]))])


def factor_summary(sess, call, args, name, skip=("na.rm",)):
    """R's Summary.factor and Summary.ordered, when the first of the arguments (NULL among them) is a factor, as R
    dispatches: an error for a factor ("'sum' not meaningful for factors"), and for an ordered one but from max,
    min and range, which give the level at the extreme code as an ordered factor, NA where a code is NA and na.rm
    isn't TRUE, every argument an ordered factor of the same levels.  None when the first argument isn't a
    factor."""
    vals = [(n, v) for n, v in args if n not in skip]
    if not vals or not _is_factor(vals[0][1]):
        return None
    for _, v in vals:
        if _is_factor(v) and not _well_formed(v):
            # (codes that aren't the levels' positions, as arithmetic on a factor leaves them: R's methods compute
            # on whatever they hold; refused, never a level picked from them)
            raise NotSupported("%s() of a factor whose codes aren't its levels' positions" % name)
    na_rm = _na_rm(args, call)
    x = vals[0][1]
    ordered = "ordered" in x.attrs["class"].data
    method = "Summary.ordered" if ordered else "Summary.factor"
    if not ordered:
        raise RError("\u2018%s\u2019 not meaningful for factors" % name, _summary_call(method, vals, na_rm))
    if name not in ("max", "min", "range"):
        raise RError("'%s' not defined for ordered factors" % name, _summary_call(method, vals, na_rm))
    levels = x.attrs["levels"].data
    for _, v in vals[1:]:
        if not (_is_factor(v) and "ordered" in v.attrs["class"].data and v.attrs["levels"].data == levels):
            raise RError("'%s' is only meaningful for ordered factors if all arguments have the same level sets"
                         % name, _summary_call(method, vals, na_rm))
    # (the extremes, streamed over the codes)
    lo = hi = None
    missing = False
    for _, v in vals:
        for c in v.data:
            if c is None:
                missing = True
            elif lo is None:
                lo = hi = c
            elif c < lo:
                lo = c
            elif c > hi:
                hi = c
    if missing and not na_rm:
        lo = hi = None
    elif lo is None:
        raise NotSupported("%s() of an ordered factor with no values" % name)
    # (the result shares x's levels and class)
    with mem.reserve(2, "integer"):
        out = {"min": [lo], "max": [hi], "range": [lo, hi]}[name]
        return RVector("integer", out, {"levels": x.attrs["levels"], "class": x.attrs["class"]})


def sum_(sess, call, args):
    """Each argument summed on its own (exactly for integers, in extended precision for doubles), then the
    arguments' sums added in a double, or as integers while every running total fits (R 4.5.3:
    sum(0.1, 0.2, 0.3) is not 0.6, sum(1L, 2147483647L, -5L) is a double)."""
    factor_summaries(sess, call, args, "sum")
    na_rm = _na_rm(args, call)
    vs = _values(args, "sum")
    t = _top(vs)
    if t == "character":
        raise RError("invalid 'type' (character) of argument", call)
    # (the whole peak is the one-element result; an integer sum may end as a double)
    with mem.reserve(1, "complex" if t == "complex" else "double"):
        if t in ("logical", "integer"):
            return _sum_integers(vs, na_rm)
        if t == "complex":
            return _sum_complex(vs, na_rm)
        return _sum_doubles(vs, na_rm)


def _sum_integers(vs, na_rm):
    total, wide = 0, False
    # (the total is checked after each argument: once outside the integer range, the result is double,
    # an NA included; within an argument the sum is exact)
    for v in vs:
        for e in v.data:
            if e is None:
                if na_rm:
                    continue
                return RVector("double" if wide else "integer", [None])
            total += int(e)
        if not -INT_MAX <= total <= INT_MAX:
            wide = True
    return RVector("double", [_double(total)]) if wide else RVector("integer", [total])


def _sum_doubles(vs, na_rm):
    total = 0.0
    for v in vs:
        if v.type in ("logical", "integer"):
            s = 0
            for e in v.data:
                if e is None:
                    if na_rm:
                        continue
                    # (an NA in a logical or integer argument is the result, whatever came before)
                    return RVector("double", [None])
                s += int(e)
            x = _double(s)
        else:
            acc = _LD()
            for e in v.data:
                if na_rm and _is_na(e):
                    continue
                acc = acc.add(_LD.of(e))
            x = acc.to_double()
        total = _first(total, x, lambda a, b: a + b)
    return RVector("double", [total])


def _first_missing(ps):
    """The missing value a running sum of the parts ps (None for NA) keeps (R 4.5.3): the first NA or NaN met, an
    Inf against a -Inf being NaN (sum(complex(real = c(-Inf, Inf, NA), imaginary = 1)) is NaN+3i); NOTHING if there
    is neither."""
    pos = neg = False
    for p in ps:
        if p is None or p != p:
            return p
        if p == math.inf:
            pos = True
        elif p == -math.inf:
            neg = True
        if pos and neg:
            return math.nan
    return NOTHING


NOTHING = object()  # (_first_missing: no missing value)


def _sum_complex(vs, na_rm):
    # (each argument summed on its own, a complex one by parts keeping the first missing value each part meets, in
    # extended precision; then added to the running total in a double, a complex argument's missing value before
    # the total's and a number's after it, as R 4.5.3 adds them (sum(complex(real = NA, imaginary = 1),
    # complex(real = NaN, imaginary = 1)) is NaN+2i, sum(1i, NA_real_, complex(real = NaN, imaginary = 0))
    # NaN+1i); an NA in a logical or integer argument is NA_complex_; nothing proportional to the input is held)
    tot = [0.0, 0.0]
    for v in vs:
        if v.type in ("logical", "integer"):
            n = 0
            for e in v.data:
                if e is None:
                    if na_rm:
                        continue
                    return RVector("complex", [None])
                n += int(e)
            part, own_first = (_double(n), 0.0), False
        elif v.type == "double":
            acc = _LD()
            for e in v.data:
                if na_rm and _is_na(e):
                    continue
                acc = acc.add(_LD.of(e))
            x = acc.to_double()
            part, own_first = (x, 0.0), False
        else:
            part, own_first = (_part_sum(v.data, 0, na_rm), _part_sum(v.data, 1, na_rm)), True
        tot = [_fold(part[k], tot[k], own_first) for k in (0, 1)]
    return RVector("complex", [cplx_of(*tot)])


def _part_sum(data, k, na_rm):
    """One part's sum over a complex vector, streamed: its first missing value, else the extended-precision sum."""
    miss = _first_missing(cplx_parts(e)[k] for e in data if not (na_rm and _complex_na(e)))
    if miss is not NOTHING:
        return miss
    acc = _LD()
    for e in data:
        if not (na_rm and _complex_na(e)):
            acc = acc.add(_LD.of(cplx_parts(e)[k]))
    return acc.to_double()


def _fold(part, total, own_first):
    """part added to total in a double: of two missing values the first operand's, part's when own_first."""
    a, b = (part, total) if own_first else (total, part)
    for v in (a, b):
        if v is None or v != v:
            return v
    return a + b


def prod(sess, call, args):
    """Each argument's product on its own, in extended precision, then the arguments' products multiplied in a
    double (R 4.5.3: prod(1e200, 1e200, 1e-200) is Inf)."""
    factor_summaries(sess, call, args, "prod")
    na_rm = _na_rm(args, call)
    vs = _values(args, "prod")
    t = _top(vs)
    if t == "character":
        raise RError("invalid 'type' (character) of argument", call)
    if t == "complex":
        raise NotSupported("prod() of complex numbers")
    with mem.reserve(1, "double"):
        total = 1.0
        for v in vs:
            acc = _LD(1, 0)
            for e in v.data:
                if na_rm and _is_na(e):
                    continue
                acc = acc.mul(_LD.of(e))
            total = _first(total, acc.to_double(), lambda a, b: a * b)
        return RVector("double", [total])


# ---------------------------------------------------------------- min and max

def _num_str(x, vtype):
    """A number as min and max compare it with strings: R's printed form, 7 significant digits (TRUE is "1")."""
    if vtype in ("logical", "integer"):
        return str(int(x))
    from . import fmt
    return fmt.format_real([x])[0]


def _extreme(sess, call, args, which):
    f = factor_summaries(sess, call, args, which)
    if f is not None:
        return f
    na_rm = _na_rm(args, call)
    vs = _values(args, which)
    t = _top(vs)
    if t == "complex":
        raise RError("invalid 'type' (complex) of argument", call)
    # (strings in R's collation: collate.key refuses what Rill doesn't order exactly yet)
    from .collate import key
    rtype = t if t in ("double", "character") else "integer"
    with mem.reserve(1, rtype):
        # cur: the running result, ("num", x, its type) or ("str", s); an NA anywhere is the result
        cur = None
        for v in vs:
            got = _arg_extreme(v, which, na_rm, key)
            if got == "na":
                return RVector(rtype, [None])
            if got is not None:
                cur = got if cur is None else _better(cur, got, which, key)
        if cur is None:
            if t == "character":
                sess.warn("no non-missing arguments, returning NA", call)
                return RVector("character", [None])
            inf = math.inf if which == "min" else -math.inf
            sess.warn("no non-missing arguments to %s; returning %s" % (which, "Inf" if inf > 0 else "-Inf"), call)
            return RVector("double", [inf])
        if t == "character":
            return RVector("character", [cur[1] if cur[0] == "str" else _num_str(cur[1], cur[2])])
        return RVector(rtype, [float(cur[1]) if rtype == "double" else int(cur[1])])


def _arg_extreme(v, which, na_rm, key):
    """One argument's own extreme: ("num", x, type) or ("str", s), None when it has no elements left, or "na"."""
    best, nan = None, False
    if v.type == "character":
        best_key = None
        for e in v.data:
            if e is None:
                if na_rm:
                    continue
                return "na"
            k = key(e)
            if best is None or (k < best_key if which == "min" else k > best_key):
                best, best_key = e, k
        return None if best is None else ("str", best)
    for e in v.data:
        if e is None or (v.type == "double" and e != e):
            if na_rm:
                continue
            if e is None:
                return "na"
            nan = True
            continue
        if best is None or (e < best if which == "min" else e > best):
            best = e
    if nan:
        return ("num", math.nan, "double")
    return None if best is None else ("num", best, v.type)


def _better(cur, new, which, key):
    """The running result after one more argument's extreme: compared as numbers while both are numbers (NaN
    sticks), else as strings; the earlier one kept on a tie (max(-0, 0) is -0)."""
    if cur[0] == "num" and new[0] == "num":
        if cur[1] != cur[1]:
            return cur
        if new[1] != new[1]:
            return new
        wins = new[1] < cur[1] if which == "min" else new[1] > cur[1]
        if not wins:
            return cur
        return new if new[2] == "double" or cur[2] != "double" else ("num", new[1], "double")
    a = cur[1] if cur[0] == "str" else _num_str(cur[1], cur[2])
    b = new[1] if new[0] == "str" else _num_str(new[1], new[2])
    ka, kb = key(a), key(b)
    return ("str", b) if (kb < ka if which == "min" else kb > ka) else ("str", a)


def min_(sess, call, args):
    return _extreme(sess, call, args, "min")


def max_(sess, call, args):
    return _extreme(sess, call, args, "max")


# ---------------------------------------------------------------- mean

def _method_call(call):
    from .values import Lang, sym
    return Lang(sym("mean.default"), call.args)


def mean(sess, call, args):
    x = None
    trim, na_rm = 0.0, False
    for name, v in args:
        if name == "x":
            x = v
        elif name == "trim":
            trim = v
        elif name == "na.rm":
            # (mean.default drops NAs only for one TRUE: any other na.rm, 1 and "TRUE" included, keeps them,
            # R 4.5.3, unlike sum's coercion)
            na_rm = isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is True
        else:
            raise NotSupported("mean() with other arguments")
    from .factors import is_factor
    # (a factor is not numeric only while its codes are integers: arithmetic between a factor and an ordered one
    # leaves doubles, whose mean R takes, R 4.5.3; and the trim is read only after this check, so mean(factor("a"),
    # trim = NA) is NA with the warning)
    if not isinstance(x, RVector) or x.type == "character" or (is_factor(x) and x.type == "integer"):
        if x is NULL or isinstance(x, RVector):
            sess.warn("argument is not numeric or logical: returning NA", _method_call(call))
            return RVector("double", [None])
        raise NotSupported("mean() of this kind of value")
    if not isinstance(trim, float):
        if not (isinstance(trim, RVector) and trim.type in ("integer", "double") and len(trim.data) == 1
                and trim.data[0] is not None):
            raise NotSupported("mean(trim =) other than one number")
        trim = float(trim.data[0])
    if trim != trim:
        raise NotSupported("mean(trim = NaN)")
    # (a negative trim, -Inf included, trims nothing: mean(1:3, trim = -0.1) is 2, R 4.5.3)
    trim = max(trim, 0.0)
    data = x.data
    cplx = x.type == "complex"
    if cplx:
        dropped = _complex_na if na_rm else (lambda e: False)
    else:
        dropped = _is_na if na_rm else (lambda e: False)
    n = sum(1 for e in data if not dropped(e))
    rtype = "complex" if cplx else "double"
    trimmed = trim > 0 and n > 0
    # (the whole peak: the result, and for a trimmed mean the sorted copy of x)
    with mem.reserve(1, rtype, *([(n, "double")] if trimmed and not cplx else [])):
        if trimmed and cplx:
            raise RError("trimmed means are not defined for complex data", call)
        if not cplx and any(e is None for e in data if not dropped(e)):
            return RVector(rtype, [None])
        if cplx:
            # (a part's first missing value, as for sum(); the parts streamed, nothing proportional to x held)
            miss_re = _first_missing(cplx_parts(e)[0] for e in data if not dropped(e))
            miss_im = _first_missing(cplx_parts(e)[1] for e in data if not dropped(e))
            def part(k):
                return lambda: (cplx_parts(e)[k] for e in data if not dropped(e))
            re, im = part(0), part(1)
            # (a part with a missing value isn't summed; its mean is that value, and the other part's isn't
            # corrected)
            s_re = _ld_first(re, n) if miss_re is NOTHING else None
            s_im = _ld_first(im, n) if miss_im is NOTHING else None
            # (the correction only when both first means are finite: mean(complex(real = NaN, imaginary =
            # c(1e16, 1, -1e16))) keeps the imaginary part's first mean, R 4.5.3)
            if s_re is not None and s_im is not None and s_re.kind == "num" and s_im.kind == "num":
                s_re, s_im = _ld_correct(re, n, s_re), _ld_correct(im, n, s_im)
            return RVector("complex", [cplx_of(_ld_double(s_re) if miss_re is NOTHING else miss_re,
                                               _ld_double(s_im) if miss_im is NOTHING else miss_im)])
        # (integers and logicals: one pass, no correction, R 4.5.3)
        exact = x.type in ("logical", "integer")
        if trimmed:
            xs = [e if exact else float(e) for e in data if not dropped(e)]
            if any(e != e for e in xs):
                # (a trimmed mean of an NaN is NA, R 4.5.3)
                return RVector("double", [None])
            xs.sort()
            if trim >= 0.5:
                if n % 2:
                    # (an odd length's middle element, in x's own type: mean(c(FALSE, TRUE, TRUE), trim = 0.5) is
                    # TRUE)
                    return RVector(x.type, [xs[n // 2]])
                return RVector("double", [_ld_mean(lambda: iter((float(xs[n // 2 - 1]), float(xs[n // 2]))), 2, not exact)])
            lo = int(math.floor(n * trim))
            return RVector("double", [_ld_mean(lambda: (float(xs[i]) for i in range(lo, n - lo)), n - 2 * lo, not exact)])
        return RVector("double", [_ld_mean(lambda: (float(e) for e in data if not dropped(e)), n, not exact)])


def _ld_first(values, n):
    """The extended-precision sum of the n values divided by n (None for none)."""
    if n == 0:
        return None
    s = _LD()
    for x in values():
        s = s.add(_LD.of(x))
    return s.div_int(n)


def _ld_correct(values, n, s):
    """s corrected by the extended-precision mean of the residuals."""
    t = _LD()
    for x in values():
        t = t.add(_LD.of(x).add(s.neg_()))
    return s.add(t.div_int(n))


def _ld_double(s):
    return math.nan if s is None else s.to_double()


def _ld_mean(values, n, correct=True):
    """R's mean of n doubles, values() iterating them afresh: the extended-precision sum divided by n, then (for
    doubles) corrected by the extended-precision mean of the residuals (R 4.5.3: mean(c(1e20, 1, -1e20)) is 0);
    an infinite or NaN first mean is the result."""
    s = _ld_first(values, n)
    if s is None:
        return math.nan
    if correct and s.kind == "num":
        s = _ld_correct(values, n, s)
    return s.to_double()
