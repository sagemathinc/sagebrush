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
- Dates and time differences: a Date or difftime first (time_class) goes to
  dates.summary, and mean keeps its class and units; after another value it
  counts as its numbers.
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
from .eval import NotSupported, RError, method_call
from .values import NULL, RBuiltin, RList, RVector, Sym, cplx_of, cplx_parts, has_class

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


def factor_summaries(sess, call, args, fn, others=("na.rm",)):
    """A factor in a summary: Summary.factor's error with its call as factor_dispatch writes it, or, where that
    can't (an ordered factor's min, max or range, a factor after the first argument), the Summary group's method
    as factor_summary fits it; None when no factor is involved."""
    from .factors import is_factor
    if not any(is_factor(v) for _, v in args):
        return None
    from .sumfactor import factor_dispatch
    try:
        factor_dispatch(call, args, fn, others)
    except NotSupported:
        pass
    if fn == "range" and _arg_named(args, "finite"):
        # (with finite =, a factor first that factor_dispatch didn't answer is refused; otherwise range() doesn't
        # dispatch on a factor at all, and a Date first is range.Date's: R 4.5.3, a factor as na.rm included)
        dots = [v for name, v in args if name not in others]
        if dots and is_factor(dots[0]):
            raise NotSupported("range() of a factor with finite =")
        return None
    return factor_summary(sess, call, args, fn)


def frame_summaries(call, args, fn, others=("na.rm",)):
    """Summary.data.frame (R 4.5.3, #3149): with a data frame first, each argument as as.matrix makes it, a frame
    of number-like columns as all its values (sum(data.frame(a = 1:2, b = 3:4)) is 10); a frame with any other
    column is R's error from FUN. The arguments, rewritten; args itself when no frame comes first.
    Refused (R does something else that Rill doesn't follow yet, #16668): complex or classed columns; other
    arguments beside a frame that aren't plain numbers; frames with no rows or no columns; an argument named
    before the frame or named other than na.rm or finite; an na.rm that isn't a plain TRUE or FALSE (R passes it on
    through do.call, where names, lists and longer vectors change the result)."""
    dots = [v for name, v in args if name not in others]
    if not dots or not any(_is_frame(v) for v in dots):
        return args
    if not _is_frame(dots[0]):
        return args
    first = next(i for i, (name, v) in enumerate(args) if name not in others)
    if first != 0 or any(name is not None and name not in others for name, _ in args):
        raise NotSupported("%s() of a data frame with an argument named before it or other than %s"
                           % (fn, " or ".join(others)))
    for name, v in args:
        if name in others and not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1
                                   and v.data[0] is not None and not v.attrs):
            raise NotSupported("%s() of a data frame with %s other than TRUE or FALSE" % (fn, name))
    rank = {"logical": 0, "integer": 1, "double": 2}
    total = 0
    for name, v in args:
        if name in others:
            continue
        if not _is_frame(v):
            if isinstance(v, RVector) and v.type in rank and not (v.attrs and set(v.attrs) - {"names"}):
                continue
            raise NotSupported("%s() of a data frame beside this kind of value" % fn)
        cols = v.data
        if not cols or any(not isinstance(c, (RVector, RList)) or len(c.data) == 0 for c in cols):
            raise NotSupported("%s() of a data frame with no rows or no columns" % fn)
        for c in cols:
            if isinstance(c, RVector) and (c.type == "character" or is_factor_value(c)):
                from .parse import parse
                err = RError("only defined on a data frame with all numeric-alike variables",
                             parse("FUN(X[[i]], ...)")[0])
                err.frames = ["Summary.data.frame", "lapply", "FUN"]
                raise err
            if not isinstance(c, RVector) or c.type not in rank or (c.attrs and set(c.attrs) - {"names"}):
                raise NotSupported("%s() of a data frame with this kind of column" % fn)
        total += sum(len(c.data) for c in cols)
    out = []
    # (every frame's values held at once, as the summary holds them: one reservation for them all)
    with mem.reserve(total, "double"):
        for name, v in args:
            if name in others or not _is_frame(v):
                out.append((name, v))
                continue
            cols = v.data
            t = max((c.type for c in cols), key=rank.get)
            data = []
            for c in cols:
                if t == "double" and c.type != "double":
                    data.extend(None if e is None else float(e) for e in c.data)
                elif t == "integer" and c.type == "logical":
                    data.extend(None if e is None else int(e) for e in c.data)
                else:
                    data.extend(c.data)
            out.append((name, RVector(t, data)))
    if fn in ("max", "min", "range"):
        # (with nothing left to compare, R warns from the flattened call, min(NA, na.rm = TRUE): refused rather
        # than warned with the frame's call; #16668)
        na_rm = any(name == "na.rm" and v.data[0] for name, v in args)
        if na_rm and not any(e is not None and e == e for name, v in out if name not in others for e in v.data):
            raise NotSupported("%s() of a data frame with no values left to compare" % fn)
    return out


def _is_frame(v):
    from .values import RList
    cls = v.attrs.get("class") if isinstance(v, RList) and v.attrs else None
    return cls is not None and "data.frame" in cls.data


def is_factor_value(v):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return cls is not None and "factor" in cls.data


def _arg_named(args, name):
    return any(n == name for n, _ in args)


# ---------------------------------------------------------------- sum and prod

# ---------------------------------------------------------------- the Summary group on a factor

def _is_factor(v):
    return isinstance(v, RVector) and bool(v.attrs) and "class" in v.attrs and "factor" in v.attrs["class"].data


def factor_summary(sess, call, args, name, skip=("na.rm",)):
    """R's Summary.factor and Summary.ordered when the first of the arguments (NULL among them) is a factor, in
    sumfactor (rill-more, imported only then); None when it isn't."""
    vals = [(n, v) for n, v in args if n not in skip]
    if not vals or not _is_factor(vals[0][1]):
        return None
    from .sumfactor import summary
    return summary(sess, call, args, name, vals)


def time_class(args):
    """The class R's Summary group dispatches on, of the first value among args (na.rm isn't one, NULL is), where it is
    "Date" or "difftime"; else None."""
    for name, v in args:
        if name != "na.rm":
            if not isinstance(v, RVector) or not v.attrs or "class" not in v.attrs:
                return None
            return next((c for c in v.attrs["class"].data if c in ("Date", "difftime")), None)
    return None


def sum_(sess, call, args):
    """Each argument summed on its own (exactly for integers, in extended precision for doubles), then the
    arguments' sums added in a double, or as integers while every running total fits (R 4.5.3:
    sum(0.1, 0.2, 0.3) is not 0.6, sum(1L, 2147483647L, -5L) is a double)."""
    if time_class(args):
        from .dates import summary
        return summary(sess, call, args, "sum")
    return _sum(sess, call, args)


def _sum(sess, call, args):
    factor_summaries(sess, call, args, "sum")
    args = frame_summaries(call, args, "sum")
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
    if time_class(args):
        from .dates import summary
        return summary(sess, call, args, "prod")
    factor_summaries(sess, call, args, "prod")
    args = frame_summaries(call, args, "prod")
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

def _num_str(x, vtype, printed):
    """A number as min and max compare it with strings: R's printed form (TRUE is "1"), under the digits and scipen
    printed, those of the last value printed (Session.printed_options)."""
    if vtype in ("logical", "integer"):
        return str(int(x))
    from . import fmt
    return fmt.format_real([x], *printed)[0]


# After options(digits =) or (scipen =) max() and min() still write a number as before, until something has written a
# value: these functions don't, unless they fail or warn, those of _QUIET_ALONE when no argument is a string beside
# another type (R 4.5.3, each function run between options() and max(); vec/test_84 text-after-options*).
_QUIET = set("""! $ $<- %% %*% %/% & * + - / : [ [[ [[<- ^ | ( abs acos all any anyNA array as.double as.integer as.list
as.logical as.numeric asin assign atan attr attributes ceiling choose cos cummax cummin cumprod cumsum diag dim dim<-
dimnames duplicated exists exp floor gamma get identical inherits invisible is.character is.double is.finite is.function
is.infinite is.integer is.list is.logical is.matrix is.na is.nan is.null is.numeric is.vector length lgamma list log log10
log1p log2 matrix median names names<- nargs new.env options order prod rank rep rep_len rnorm round runif
sample scale sd seq_along seq_len sign signif sin sqrt sum tail tan trunc unique var which writeLines""".split())
_QUIET_ALONE = set("""!= < <= == > >= [<- append as.vector c character integer logical match mean ncol nrow numeric range
rev seq sort""".split())
_HOLDS_LISTS = {"$", "$<-", "[[", "attributes", "is.list", "is.null", "length", "list", "names", "options"}


def _mixed(args):
    text = [isinstance(v, RVector) and v.type == "character" for _, v in args]
    return any(text) and not all(text)


def options_changed(sess):
    """options() has set the digits or scipen: they count for max() and min() (Session.printed_options) once a function
    has run that may write a value.  Until then each call of a builtin goes through here."""
    sess.unwritten.add((sess.options["digits"], sess.options["scipen"]))
    apply = type(sess)._apply

    def counts():
        try:
            del sess._apply
        except AttributeError:
            pass  # (a call within the one that wrote a value has done it)
        sess.printed_options |= sess.unwritten
        sess.unwritten = set()

    def watched(f, e, args):
        name = f.name if isinstance(f, RBuiltin) else e.fn.name if isinstance(e.fn, Sym) else None
        if name in ("<-", "=", "<<-"):
            # (a replacement function: [<- and [[<- make strings of numbers beside strings, another one of its value)
            table = sess.builtins
            name = "$<-" if f is table["$<-"] or f is table["[[<-"] and isinstance(args[0][1], RList) else \
                "[<-" if f is table["[<-"] or f is table["[[<-"] else "names<-"
        if name == "names<-" and args and args[-1][1] is not NULL and getattr(args[-1][1], "type", None) != "character":
            name = None
        extreme = name in ("max", "min")
        if not extreme and (name not in _QUIET and (name not in _QUIET_ALONE or _mixed(args)) or
                            name not in _HOLDS_LISTS and any(isinstance(v, RList) for _, v in args)):
            counts()
            return apply(sess, f, e, args)
        before, quiet = len(sess.warnings), False
        try:
            v = apply(sess, f, e, args)
            quiet = not (extreme and _mixed(args)) and len(sess.warnings) == before
        finally:
            if not quiet:
                counts()
        return v
    sess._apply = watched


def _extreme(sess, call, args, which):
    f = factor_summaries(sess, call, args, which)
    if f is not None:
        return f
    args = frame_summaries(call, args, which)
    na_rm = _na_rm(args, call)
    vs = _values(args, which)
    t = _top(vs)
    if any(v.type == "complex" for v in vs):
        # (among strings too: max("a", 1i), R 4.5.3)
        raise RError("invalid 'type' (complex) of argument", call)
    # (strings in R's collation: collate.key refuses what Rill doesn't order exactly yet)
    from .collate import key
    rtype = t if t in ("double", "character") else "integer"
    with mem.reserve(1, rtype):
        # (each pair of digits and scipen that may count: refused only where the results differ,
        # text-that-does-not-matter)
        results = [_running(vs, which, na_rm, key, t, pair) for pair in
                   (sess.printed_options if t == "character" else ((7, 0),))]
        cur = results[0]
        if any(r != cur for r in results):
            raise NotSupported("max() or min() of a number and a string after a change of options(digits =) or (scipen =)")
        if cur == "na":
            return RVector(rtype, [None])
        if cur is None:
            if t == "character":
                sess.warn("no non-missing arguments, returning NA", call)
                return RVector("character", [None])
            inf = math.inf if which == "min" else -math.inf
            sess.warn("no non-missing arguments to %s; returning %s" % (which, "Inf" if inf > 0 else "-Inf"), call)
            return RVector("double", [inf])
        if t == "character":
            return RVector("character", [cur[1]])
        return RVector(rtype, [float(cur[1]) if rtype == "double" else int(cur[1])])


def _running(vs, which, na_rm, key, t, printed):
    """The extreme of the arguments vs: ("num", x, its type) or ("str", s), a string where t, the highest of their types,
    is one; None for no value at all, "na" for an NA."""
    # cur: the running result, ("num", x, its type) or ("str", s); an NA anywhere is the result
    cur = None
    # (from a character argument on, one without values too, everything is compared as text: max(9, character(0),
    # 10) is "9", max(9, 10, character(0)) "10")
    # (an integer is then written as a double if a double argument, empty or not, came before the character one:
    # max(100000L, numeric(0), character(0)) is "1e+05")
    text = double = False
    for v in vs:
        got = _arg_extreme(v, which, na_rm, key)
        if got == "na":
            return got
        if v.type == "character" and not text:
            text = True
            if double and cur is not None:
                cur = (cur[0], cur[1], "double")
        double = double or v.type == "double"
        if text:
            cur, got = _as_text(cur, printed), _as_text(got, printed)
        if got is not None:
            cur = got if cur is None else _better(cur, got, which, key, printed)
    return _as_text(cur, printed) if t == "character" else cur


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


def _as_text(x, printed):
    return x if x is None or x[0] == "str" else ("str", _num_str(x[1], x[2], printed))


def _better(cur, new, which, key, printed):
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
    a = cur[1] if cur[0] == "str" else _num_str(cur[1], cur[2], printed)
    b = new[1] if new[0] == "str" else _num_str(new[1], new[2], printed)
    ka, kb = key(a), key(b)
    return ("str", b) if (kb < ka if which == "min" else kb > ka) else ("str", a)


def min_(sess, call, args):
    if time_class(args):
        from .dates import summary
        return summary(sess, call, args, "min")
    return _extreme(sess, call, args, "min")


def max_(sess, call, args):
    if time_class(args):
        from .dates import summary
        return summary(sess, call, args, "max")
    return _extreme(sess, call, args, "max")


# ---------------------------------------------------------------- mean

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
    if time_class([(None, x)]):
        # (mean.Date and mean.difftime: the mean of the numbers, with the class and units, R 4.5.3)
        from .dates import bare, restore
        if x.type == "complex" or not (isinstance(trim, float) or (isinstance(trim, RVector) and not trim.attrs)):
            raise NotSupported("mean() of dates or time differences like these")
        return restore(mean(sess, call, [("x", bare(x)) if name == "x" else (name, v) for name, v in args]), x)
    from .factors import is_factor
    # (a factor is not numeric only while its codes are integers: arithmetic between a factor and an ordered one
    # leaves doubles, whose mean R takes, R 4.5.3; and the trim is read only after this check, so mean(factor("a"),
    # trim = NA) is NA with the warning)
    if not isinstance(x, RVector) or x.type == "character" or (is_factor(x) and x.type == "integer"):
        if x is NULL or isinstance(x, RVector):
            sess.warn("argument is not numeric or logical: returning NA", method_call(call, "mean.default"))
            return RVector("double", [None])
        raise NotSupported("mean() of this kind of value")
    if not isinstance(trim, float):
        if not (isinstance(trim, RVector) and trim.type in ("integer", "double") and len(trim.data) == 1
                and trim.data[0] is not None):
            raise NotSupported("mean(trim =) other than one number")
        trim = float(trim.data[0])
    if trim != trim:
        raise NotSupported("mean(trim = NaN)")
    if x.attrs and any(has_class(x, c) for c in ("Date", "difftime")):
        # (the mean of the numbers, of x's class and units, without its names, R 4.5.3)
        out = mean(sess, call, [(name, RVector(x.type, x.data) if name == "x" else v) for name, v in args])
        return RVector(out.type, out.data, {k: v for k, v in x.attrs.items() if k in ("class", "units")})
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
