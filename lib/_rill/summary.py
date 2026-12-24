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
- mean: of doubles the exact mean of the values, rounded once to a double, a
  complex one by parts (_mean; R 4.5.3's last digit can be another one,
  design/rill.md 14); of integers and logicals the sum divided by n in extended
  precision, then rounded.  trim takes floor(n * trim) from each end of the
  sorted values (0.5 or more: the median, an odd length's middle element in
  x's own type), an NA or NaN giving NA, and is an error for complex numbers; a negative trim, -Inf
  included, trims nothing.  R's mean is a function that dispatches to
  mean.default, which its errors and warnings name (Calls: mean ->
  mean.default).
- Dates and time differences: a Date or difftime first (time_class) goes to
  dates.summary, and mean keeps its class and units; after another value it
  counts as its numbers.
- Factors: sum, prod, min, max and range dispatch on their first argument,
  so a factor there is an error, shown without R's inner call; an ordered
  factor's min, max and range are its extreme levels (sumfactor); a
  factor's mean is NA with mean.default's warning.
- Data frames: one that comes first makes every argument plain values, its
  own as one vector (frame_summaries); after another value it is a list.
- na.rm: sum, prod, min and max coerce it to one logical (na.rm = 1 and
  na.rm = "TRUE" drop NAs; a longer one, or one that coerces to NA, is an
  error); mean drops NAs only for one TRUE.

Memory (design §8.5): each reserves its whole peak before it computes: the
one-element result, and for a trimmed mean the sorted copy of x.
"""

import fractions
import itertools
import math

from . import mem
from .eval import PLAIN, NotSupported, RError, method_call
from .values import NULL, RList, RVector, Sym, cplx_of, cplx_parts, has_class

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


def frames_memory(args):
    """A reservation for the vectors frame_summaries() makes of the data frames among args, held while they are used."""
    return mem.reserve(0, "list", *[(sum(len(c.data) for c in v.data), _top(v.data)) for _, v in args
                                    if _is_frame(v) and len(v.data) > 1 and all(isinstance(c, RVector) for c in v.data)])


def frame_summaries(sess, call, args, fn):
    """sum, prod, min, max or range (fn) with a data frame among args: args with a data frame that comes first as one
    vector of all its values, and the call later errors and warnings name; or R's error (R 4.5.3)."""
    if not any(_is_frame(v) for _, v in args):
        return args, call
    vals = [(name, v) for name, v in args if name != "na.rm"]
    if not vals or not _is_frame(vals[0][1]):
        # (no method then: range() takes a list's elements; the others stop at the first argument of a type they lack,
        # and min and max take strings but no complex numbers)
        if fn != "range":
            _na_rm(args, call)
            wrong = ("character",) if fn in ("sum", "prod") else ("complex",)
            for _, v in vals:
                t = "list" if isinstance(v, RList) else v.type if isinstance(v, RVector) else None
                if t is None and v is not NULL:
                    raise NotSupported("%s() of this kind of value" % fn)
                if t == "list" or t in wrong:
                    raise RError("invalid 'type' (%s) of argument" % t, call)
        return args, call
    given = next((v for name, v in args if name == "na.rm"), None)
    if given is not None and not (isinstance(given, RVector) and len(given.data) == 1 and not _has_names(given)):
        # (a na.rm with names or of another length is one more value, and nothing is left out: na-rm-with-names; one
        # without values doesn't count: na-rm-without-values)
        if given is NULL or isinstance(given, (RVector, RList)) and not given.data:
            return [(name, _frame_values(sess, v, fn)) for name, v in vals], PLAIN
        if not isinstance(given, RVector) or given.attrs and "class" in given.attrs:
            raise NotSupported("%s() of a data frame with this na.rm" % fn)
        return [(name, _frame_values(sess, v, fn)) for name, v in vals] + [(None, RVector(given.type, given.data))], PLAIN
    # (every argument but na.rm goes the data frame's way, range()'s finite = included, checked from left to right)
    return [(name, v if name == "na.rm" else _frame_values(sess, v, fn)) for name, v in args], PLAIN


def _frame_values(sess, v, fn):
    """An argument of a data frame's summary as a plain vector: a data frame's values in the widest type of its columns,
    which must be numbers, logicals or complex (?groupGeneric); a data frame without rows is not checked, R 4.5.3."""
    if v is NULL:
        raise RError("'data' must be of a vector type, was 'NULL'", PLAIN)
    frame = _is_frame(v)
    cols = v.data if frame else [v]
    if frame and not (cols and v.attrs["row.names"].data):
        return RVector("logical", [])
    if frame:
        from .dfops import refuse_own_format
        refuse_own_format(sess, v)
    for c in cols:
        cls = c.attrs["class"].data if isinstance(c, (RVector, RList)) and c.attrs and "class" in c.attrs else ()
        if isinstance(c, RList) or isinstance(c, RVector) and (
                c.type == "character" or "factor" in cls or frame and ("Date" in cls or "difftime" in cls)):
            raise RError("only defined on a data frame with all numeric-alike variables", PLAIN)
        if not isinstance(c, RVector) or not {"AsIs", "table", "Date", "difftime"}.issuperset(cls):
            raise NotSupported("%s() of a data frame with this kind of value" % fn)
    if len(cols) == 1:
        return RVector(cols[0].type, cols[0].data)
    from .base import coerce
    kind = _top(cols)
    # (the joined vector itself is in frames_memory())
    with mem.reserve(max(len(c.data) for c in cols), kind):
        out = []
        for c in cols:
            out.extend(coerce(c, kind))
        return RVector(kind, out)


def _has_names(v):
    """Whether names() gives v any but "": its names, or those of its one dimension."""
    a = v.attrs or {}
    own = a.get("names") or "dim" in a and len(a["dim"].data) == 1 and "dimnames" in a and a["dimnames"].data[0]
    return bool(own) and own is not NULL and any(k != "" for k in own.data)


def _is_frame(v):
    cls = v.attrs.get("class") if isinstance(v, RList) and v.attrs else None
    return cls is not None and "data.frame" in cls.data


# ---------------------------------------------------------------- sum and prod

# ---------------------------------------------------------------- the Summary group on a factor

def _is_factor(v):
    return isinstance(v, RVector) and bool(v.attrs) and "class" in v.attrs and "factor" in v.attrs["class"].data


def factor_summary(sess, call, args, name):
    """R's Summary.factor and Summary.ordered when the first of the arguments (NULL among them) is a factor, in
    sumfactor (rill-more, imported only then); None when it isn't."""
    vals = [(n, v) for n, v in args if n != "na.rm"]
    if not vals or not _is_factor(vals[0][1]):
        return None
    from .sumfactor import summary
    return summary(sess, call, args, name, vals)


def time_class(args):
    """The class R's Summary group dispatches on, of the first value among args (na.rm isn't one, NULL is), where it is
    "Date" or "difftime"; else None."""
    if args and all(name == "na.rm" and getattr(v, "attrs", None) and "class" in v.attrs
                    and list(v.attrs["class"].data) != ["AsIs"] for name, v in args):
        # (errors of its class's methods, or its values: na-rm-alone; I()'s class has none, na-rm-alone-as-is)
        raise NotSupported("a summary of nothing but na.rm with a class")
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
    with frames_memory(args):
        return _sum_held(sess, call, args)


def _sum_held(sess, call, args):
    factor_summary(sess, call, args, "sum")
    args, call = frame_summaries(sess, call, args, "sum")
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
    with frames_memory(args):
        return _prod_held(sess, call, args)


def _prod_held(sess, call, args):
    factor_summary(sess, call, args, "prod")
    args, call = frame_summaries(sess, call, args, "prod")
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


def options_changed(sess):
    """options() has set the digits or scipen: max() and min() may write a number with them from here on, or still as
    before, until print() or cat() has written one.  Which it is depends on what R has run between, its compiling of a
    loop or of a function called twice too (R 4.5.3; vec/test_84 text-after-options*), so both count."""
    sess.printed_options.add((sess.options["digits"], sess.options["scipen"]))


def _extreme(sess, call, args, which):
    with frames_memory(args):
        return _extreme_held(sess, call, args, which)


def _extreme_held(sess, call, args, which):
    f = factor_summary(sess, call, args, which)
    if f is not None:
        return f
    args, call = frame_summaries(sess, call, args, which)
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
            # (a part with a missing value isn't summed; its mean is that value)
            return RVector("complex", [cplx_of(_mean(re, n) if miss_re is NOTHING else miss_re,
                                               _mean(im, n) if miss_im is NOTHING else miss_im)])
        exact = x.type in ("logical", "integer")
        average = _ld_mean if exact else _mean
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
                from .stats import _middle_two
                return RVector("double", [_middle_two(float(xs[n // 2 - 1]), float(xs[n // 2]))])
            lo = int(math.floor(n * trim))
            return RVector("double", [average(lambda: (float(xs[i]) for i in range(lo, n - lo)), n - 2 * lo)])
        return RVector("double", [average(lambda: (float(e) for e in data if not dropped(e)), n)])


def _ld_first(values, n):
    """The extended-precision sum of the n values divided by n (None for none)."""
    if n == 0:
        return None
    s = _LD()
    for x in values():
        s = s.add(_LD.of(x))
    return s.div_int(n)


def _ld_mean(values, n):
    """The mean of n integers or logicals, values() iterating them as doubles: their extended-precision sum divided by
    n in extended precision, then rounded to a double (NaN for none); vec/test_3.R mean-integer-one-pass."""
    s = _ld_first(values, n)
    return math.nan if s is None else s.to_double()


def _mean(values, n):
    """The mean of n doubles, values() iterating them afresh: the exact sum divided by n, rounded once to the nearest
    double, ties to even (NaN for none).  math.fsum loses nothing on the way and rounds at its end (Python Library
    Reference, math.fsum; J. R. Shewchuk, Adaptive Precision Floating-Point Arithmetic, Discrete & Computational
    Geometry 18 (1997)), so with s its result, the sum of the values and -s is what that rounding left out; repeated
    until nothing is left, the results add up to the exact sum.  Nothing proportional to n is held."""
    if n == 0:
        return math.nan
    try:
        parts = [math.fsum(values())]
        if not math.isfinite(parts[0]):
            return parts[0]
        while True:
            rest = math.fsum(itertools.chain(values(), [-p for p in parts]))
            if rest == 0:
                break
            parts.append(rest)
    except ValueError:
        # (Inf and -Inf.  This and OverflowError are fsum's in the browser's Python as in CPython: vec/test_90.R,
        # mean-missing and mean-overflowing-sum, run in both)
        return math.nan
    except OverflowError:
        # (a sum on the way past the largest double)
        parts = values()
        for x in values():
            if not math.isfinite(x):
                return _ld_mean(values, n)
    else:
        if len(parts) == 1:
            return parts[0] / n
    # (whole multiples of the smallest double, 2**-1074; the quotient of two integers is correctly rounded)
    total = 0
    for x in parts:
        a, b = x.as_integer_ratio()
        total += a << (1075 - b.bit_length())
    return total / (n << 1074)
