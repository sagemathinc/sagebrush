"""Descriptive statistics (design/rill.md A3): median, fivenum and summary of numeric vectors, as R 4.5.3 gives
them (rill-tests/stats/test_2.R); imported at the first call (rill-more).  quantile, IQR, mad, var, sd, cov and cor
are in quantiles.py, mad.py and spread.py, joined by statjoin.py; ENTRIES holds them too.

What R gives, observed:

- median: x[NA_integer_] for an NA (na.rm = FALSE) or no values; an odd length's middle element in x's own type
  (TRUE for logicals); else the mean of the two middle ones (mean's extended-precision rule).
- fivenum: Tukey's hinges, 0.5 (x[floor(d)] + x[ceiling(d)]) for d = 1, floor((n + 3) / 2) / 2, (n + 1) / 2 and
  their mirrors, in the sorted x with its names.
- summary: a numeric vector's quartiles, mean and NA count (class summaryDefault), printed with digits =
  max(3, digits - 3): the finite values rounded to digits + 4 decimal digits below the largest, an NA count
  among them (zapsmall), then a named numeric vector whose NA and NaN print blank, or with an NA count, each
  value formatted and the count apart; a logical vector's counts; anything else's length, class and mode.
  round() of R 4: the nearer of floor(x 10^d) / 10^d and the next, ties to the even one, and x itself when 10^-d
  is within about six units in the last place of x.

Memory (design §8.5): each reserves its peak before it computes: a sorted copy of x as doubles and the result.
"""

import fractions
import math

from . import mem
from .eval import NotSupported, RError
from .statjoin import JOINED, quantile_values_bytes
from .summary import _ld_mean
from .values import MISSING, NULL, Lang, RList, RVector, sym

SUMMARY_NAMES = ("Min.", "1st Qu.", "Median", "Mean", "3rd Qu.", "Max.")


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


def _inner(text):
    """A call of R's own code (its errors and warnings name it), parsed from its text."""
    from .parse import parse
    return parse(text)[0]


def _method(call, name):
    return Lang(sym(name), call.args)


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


MEDIAN_MEAN = "mean.default(sort(x, partial = half + 0L:1L)[half + 0L:1L])"


def median(sess, call, args):
    x = _arg(args, "x")
    na_rm = _arg(args, "na.rm")
    na_rm = False if na_rm is MISSING else _flag(na_rm, "median(na.rm =)")
    if x is NULL:
        return NULL
    if _is_factor(x):
        raise RError("need numeric data", _method(call, "median.default"))
    if not isinstance(x, RVector):
        raise NotSupported("median() of this kind of value")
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
    missing = (lambda e: e is None) if x.type == "character" else cplx_na
    with mem.reserve(1, x.type, (len(x.data), x.type)):
        data = [e for e in x.data if not missing(e)] if na_rm else x.data
        if not data or any(missing(e) for e in data):
            return RVector(x.type, [None])
        n = len(data)
        if x.type == "character":
            if n % 2 == 0:
                sess.warn("argument is not numeric or logical: returning NA", _inner(MEDIAN_MEAN))
                return RVector("double", [None])
            from .collate import key
            return RVector("character", [sorted(data, key=key)[n // 2]])
        xs = sorted(data, key=lambda z: (z.real, z.imag))
        if n % 2:
            return RVector("complex", [xs[n // 2]])
        a, b = xs[n // 2 - 1], xs[n // 2]
        return RVector("complex", [cplx_of(_ld_mean(lambda: iter((a.real, b.real)), 2),
                                           _ld_mean(lambda: iter((a.imag, b.imag)), 2))])


# ---------------------------------------------------------------- fivenum

def fivenum(sess, call, args):
    x = _arg(args, "x")
    na_rm = _arg(args, "na.rm")
    na_rm = True if na_rm is MISSING else _flag(na_rm, "fivenum(na.rm =)")
    if isinstance(x, RVector) and x.type == "character" and not _is_factor(x):
        err = RError("non-numeric argument to binary operator", _inner("x[floor(d)] + x[ceiling(d)]"))
        err.frames = ("fivenum",)
        raise err
    if x is NULL:
        x = RVector("double", [])
    vals = _numeric(x, "fivenum()")
    names = x.attrs.get("names") if x.attrs else None
    with mem.reserve(5, "double", (len(vals), "double"), *([(5, "character")] if names is not None else [])):
        keep = [i for i, e in enumerate(vals) if not _missing(e)]
        if len(keep) < len(vals) and not na_rm:
            return RVector("double", [None] * 5)
        order = sorted(keep, key=lambda i: vals[i])
        n = len(order)
        if n == 0:
            return RVector("double", [None] * 5)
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


# ---------------------------------------------------------------- summary

def quartiles(values, type):
    """The least value, the three quartiles and the greatest of floats without NA or NaN, None for each without any
    (quantiles.py gives NaN there, and a summary shows NA).  The caller reserves quantile_values_bytes."""
    from .quantiles import quantile_values
    return quantile_values(values, [0.0, 0.25, 0.5, 0.75, 1.0], type) if values else [None] * 5


def _summary_class():
    return RVector("character", ["summaryDefault", "table"])


def summary(sess, call, args):
    obj = _arg(args, "object")
    if _is_data_frame(obj) or _is_factor(obj):
        # (the method's formals before its dots, summary.data.frame(object, maxsum, digits, ...) or
        # summary.factor(object, maxsum, ...), matched as R matches them: exact names, then unique partial names,
        # then the unnamed arguments in order; the others go on in the dots)
        args = _match_method(args, ["maxsum", "digits"] if _is_data_frame(obj) else ["maxsum"],
                             "summary.data.frame" if _is_data_frame(obj) else "summary.factor", call)
    digits = _arg(args, "digits")
    qtype = _arg(args, "quantile.type")
    maxsum = _arg(args, "maxsum")
    if _is_data_frame(obj):
        return _summary_df(sess, obj, digits, maxsum, qtype, call)
    from .values import RList
    if isinstance(obj, RList) and obj.attrs and "class" in obj.attrs and "lm" in obj.attrs["class"].data:
        from .lm import summary_lm
        return summary_lm(sess, obj, call)
    if obj is NULL:
        return RVector("character", ["0", "NULL", "NULL"],
                       {"names": RVector("character", ["Length", "Class", "Mode"]), "class": _summary_class()})
    if not isinstance(obj, RVector) or (obj.attrs and set(obj.attrs) - {"names", "class", "levels"}):
        raise NotSupported("summary() of this kind of value")
    if _is_factor(obj):
        return _summary_factor(obj, maxsum)
    if obj.attrs and "class" in obj.attrs:
        raise NotSupported("summary() of a classed value")
    if obj.type in ("character", "complex"):
        return RVector("character", [str(len(obj.data)), obj.type, obj.type],
                       {"names": RVector("character", ["Length", "Class", "Mode"]), "class": _summary_class()})
    if obj.type == "logical":
        counts = [("FALSE", sum(1 for e in obj.data if e is False)), ("TRUE", sum(1 for e in obj.data if e is True)),
                  ("NA's", sum(1 for e in obj.data if e is None))]
        shown = [(k, c) for k, c in counts if c]
        return RVector("character", ["logical"] + [str(c) for _, c in shown],
                       {"names": RVector("character", ["Mode"] + [k for k, _ in shown]), "class": _summary_class()})
    from .quantiles import quantile_type
    t = 7 if qtype is MISSING else quantile_type(qtype, call)
    vals = _numeric_elements(obj)
    with mem.reserve(7, "double", (len(vals), "double"), (7, "character"),
                     extra_bytes=quantile_values_bytes(len(vals), 5)):
        keep = [e for e in vals if not _missing(e)]
        nas = len(vals) - len(keep)
        q = quartiles(keep, t)
        mean = _ld_mean(lambda: iter(keep), len(keep), obj.type == "double")
        out = [q[0], q[1], q[2], mean, q[3], q[4]]
        if digits is not MISSING:
            d = _number(digits, "summary(digits =)")
            d = int(min(22, max(1, round(d))))
            out = [e if e is None else signif_digits(e, d) for e in out]
        names = list(SUMMARY_NAMES)
        if nas:
            out.append(float(nas))
            names.append("NA's")
        return RVector("double", out, {"names": RVector("character", names), "class": _summary_class()})


def _match_method(args, formals, method, call):
    """args with the method's formals bound by name: exact, then a unique partial name, then the unnamed ones in
    order (R 4.5.3: summary(factor(letters[1:4]), maxs = 5, 2) leaves 2 in the dots); a formal matched twice is
    R's error, under the method's call."""
    def twice(f):
        err = RError('formal argument "%s" matched by multiple actual arguments' % f,
                     Lang(sym(method), call.args))
        err.frames = ["summary"]
        raise err
    # (formals matched twice reported in the formals' order, R 4.5.3: maxsum before digits)
    for f in formals:
        if sum(1 for n, _ in args if n == f) > 1:
            twice(f)
    bound, rest = {}, []
    for n, v in args:
        if n in formals:
            bound[n] = v
        else:
            rest.append((n, v))
    open_ = [f for f in formals if f not in bound]
    left = []
    for n, v in rest:
        hits = [f for f in open_ if n not in (None, "", "object") and f.startswith(n)]
        if len(hits) == 1:
            if hits[0] in bound:
                twice(hits[0])
            bound[hits[0]] = v
        else:
            left.append((n, v))
    out = []
    free = [f for f in formals if f not in bound]
    for n, v in left:
        if n is None and free:
            bound[free.pop(0)] = v
        else:
            out.append((n, v))
    return out + list(bound.items())


def _factor_counts(obj, m):
    """summary.factor's (names, counts): the levels' counts; past m slots (an NA count takes one), the m - 1 most
    frequent, in decreasing order (ties in level order), and "(Other)" for the rest; then "NA's"."""
    from .factors import levels_of
    levels = levels_of(obj)
    counts = [0] * len(levels)
    nas = 0
    for e in obj.data:
        if e is None or e != e:
            nas += 1
        else:
            # (codes as tabulate reads them: truncated, and only those of a level counted; factor/ordered arithmetic
            # leaves doubles such as 0.5, R 4.5.3)
            k = int(e)
            if 1 <= k <= len(levels):
                counts[k - 1] += 1
    names, out = list(levels), counts
    slots = m - 1 if nas else m
    if not slots >= 0:
        # (R 4.5.3 errors for a negative maxsum, an NA count's slot included; refused)
        raise NotSupported("summary(maxsum =) below 0")
    n = len(levels)
    if n > slots:
        # (the levels in decreasing count dropped at positions slots, slots + 1, ... up to n, each truncated, as R 4.5.3
        # indexes them: maxsum = 2.7 keeps the first and the last)
        order = sorted(range(n), key=lambda i: -counts[i])
        # (slots + k for k = 0, 1, ..., the ones within the levels: at most n steps)
        # (as R's `:` counts them, a last step within 2^-23 of n counts: maxsum = 1 + 1e-7 drops both of two levels,
        # 1 + 1.2e-7 only the first)
        drop = {int(slots + k) for k in range(max(0, math.ceil(1 - slots)), math.floor(n - slots + 2.0 ** -23) + 1)}
        keep = [order[k - 1] for k in range(1, n + 1) if k not in drop]
        rest = [order[k - 1] for k in sorted(drop) if 1 <= k <= n]
        names = [levels[i] for i in keep] + ["(Other)"]
        out = [counts[i] for i in keep] + [sum(counts[i] for i in rest)]
    if nas:
        names, out = names + ["NA's"], out + [nas]
    return names, out


def _summary_factor(obj, maxsum):
    m = 100 if maxsum is MISSING else _number(maxsum, "summary(maxsum =)")
    names, out = _factor_counts(obj, m)
    # (no levels and no NA: integer(0), unnamed)
    return RVector("integer", out, {"names": RVector("character", names)} if out else None)


def _is_data_frame(v):
    from .values import RList
    cls = v.attrs.get("class") if isinstance(v, RList) and v.attrs else None
    return cls is not None and "data.frame" in cls.data


def _numeric_strings(vals, nas, d, scipen, shown=None):
    """format.summaryDefault's strings: the six values zapped and formatted together, an NA count apart (shown
    when nas is nonzero, or when shown is True: a printed summary whose last name is NA's)."""
    from . import fmt
    if shown is None:
        shown = bool(nas)
    # (the NA count is one of the values zapsmall scales to, R 4.5.3: summary(c(1e-12, 0, NA)) prints six 0s, as
    # its largest is the count 1, while summary(c(1e-12, 0)) keeps 2.5e-13 and the rest)
    counted = shown and nas is not None and nas == nas
    vals = zapsmall(list(vals) + [float(nas)], d + 4)[:-1] if counted else zapsmall(vals, d + 4)
    strs = fmt.format_real(vals, d, scipen)
    w = max(fmt.width(t) for t in strs)
    if not shown:
        return [t.rjust(w) for t in strs]
    # (the count formatted on its own at full precision, R 4.5.3: NA's 100001, 10000001 and 2.5 show whole, 1e+05
    # for 100000, 1e+00 at options(scipen = -5); a count set to NA shows blank)
    count = "" if nas is None else fmt.format_real([float(nas)], 15, scipen)[0]
    return [t.rjust(w) for t in strs] + [count]


def _summary_df(sess, df, digits, maxsum, qtype, call):
    """summary.data.frame: each column's summary as cells "name:value  ", the names and the values each padded
    to their widest, under its name indented by floor(names' width - nchar(name) / 2); a "table" of strings,
    NA where a column has fewer cells (digits = max(3, digits - 3) by default, maxsum = 7)."""
    from . import fmt
    if digits is MISSING:
        d = max(3, sess.options["digits"] - 3)
    elif digits is NULL:
        # (R 4.5.3: an explicit NULL formats at the session's digits, 1.234568 at 7)
        d = sess.options["digits"]
    else:
        d = _number(digits, "summary(digits =)")
        if not math.isfinite(d):
            # (R 4.5.3 errors in format(): "invalid value -2147483648 for 'digits' argument"; refused)
            raise NotSupported("summary(digits =) not finite")
        d = int(d)
    # (maxsum is read only for a factor column: R 4.5.3 takes a NULL one in a frame without any)
    m = 7 if maxsum is MISSING else maxsum
    cols, heads = [], []
    # (the peak: each column's copy as floats, one at a time, and every cell string; the cells' own widths are
    # reserved again, measured, when printed)
    longest = max([len(c.data) for c in df.data if isinstance(c, RVector)] + [0])
    with mem.reserve(0, "character", (longest, "double"), (9 * len(df.data), "character"),
                     extra_bytes=quantile_values_bytes(longest, 5)):
        return _summary_df_cells(sess, df, d, m, qtype, call, cols, heads)


def _signif12(x):
    """signif(x, 12) as R 4.5.3 computes it: x scaled by the power of ten (raised by repeated squaring, so 10^23 is
    1e23 rounded its own way) in double precision, rounded half to even, scaled back; past 10^308 in two steps
    (1.234567890135 keeps ...013, 1.000000000005 is 1, 2.234567890135e-12 keeps ...013)."""
    if x != x or x in (math.inf, -math.inf) or x == 0:
        return x
    k = 11 - math.floor(math.log10(abs(x)))
    if k > 308:
        p1, p2 = _pow10(k - 308), _pow10(308)
        return round(x * p1 * p2) / p2 / p1
    if k >= 0:
        p = _pow10(k)
        return round(x * p) / p
    p = _pow10(-k)
    return round(x / p) * p


def _pow10(n):
    """10.0 ** n by repeated squaring in double precision, as R raises a double to an integer power."""
    p, x = 1.0, 10.0
    while n:
        if n & 1:
            p *= x
        n >>= 1
        if n:
            x *= x
    return p


def _label_width(s):
    """A label's width as summary.data.frame pads it: a control character takes none (R 4.5.3: a level "a\n" is
    one column wide, though it prints escaped)."""
    from . import fmt
    return fmt.width(s) - sum(1 for c in s if ord(c) < 32 or ord(c) == 127)


def _summary_df_cells(sess, df, d, m, qtype, call, cols, heads):
    from . import fmt
    from .quantiles import quantile_type
    lengths = []
    for col, name in zip(df.data, df.attrs["names"].data):
        if _is_factor(col):
            names, counts = _factor_counts(col, m if isinstance(m, (int, float)) else _number(m, "summary(maxsum =)"))
            vals = [str(c) for c in counts]
            w = max([len(v) for v in vals] + [0])
            vals = [v.rjust(w) for v in vals]
        elif not isinstance(col, RVector) or (col.attrs and set(col.attrs) - {"names"}):
            raise NotSupported("summary() of a data frame with this kind of column")
        elif col.type == "logical":
            shown = [(k, c) for k, c in (("FALSE", col.data.count(False)), ("TRUE", col.data.count(True)),
                                         ("NA's", sum(1 for e in col.data if e is None))) if c]
            names, vals = ["Mode"] + [k for k, _ in shown], ["logical"] + [str(c) for _, c in shown]
        elif col.type in ("integer", "double"):
            keep = [float(e) for e in col.data if not _missing(e)]
            nas = len(col.data) - len(keep)
            # (quantile.type is read only for a numeric column: R 4.5.3 ignores a bad one in a logical frame)
            t = 7 if qtype is MISSING else quantile_type(qtype, call)
            q = quartiles(keep, t)
            mean = _ld_mean(lambda: iter(keep), len(keep), col.type == "double")
            names = list(SUMMARY_NAMES) + (["NA's"] if nas else [])
            # (each value kept to 12 significant digits whatever the digits, R 4.5.3: at options(digits = 17)
            # 1.234567890123457 shows as 1.2345678901199999)
            six = [e if e is None else _signif12(e) for e in (q[0], q[1], q[2], mean, q[3], q[4])]
            vals = _numeric_strings(six, nas, d, sess.options["scipen"])
        else:
            names, vals = ["Length", "Class", "Mode"], [str(len(col.data)), col.type, col.type]
        lengths.append(len(names))
        if not names:
            # (a summary of nothing, a factor without levels or NA: R 4.5.3 writes its one cell as "NULL:  ", shown
            # only when another column has rows)
            names, vals = ["NULL"], [""]
        # (the names padded to their widest as printed, escaped; the head indented by their widest with a control
        # character taking no width, R 4.5.3: levels "\n" and "x" print "\n:1" and "x :1" under " f")
        ew = max(fmt.width(fmt.escape_string(n, None)) for n in names)
        lw = max(_label_width(n) for n in names)
        vw = max(fmt.width(v) for v in vals)
        cols.append([n + " " * (ew - fmt.width(fmt.escape_string(n, None))) + ":" + v + " " * (vw - fmt.width(v)) + "  "
                     for n, v in zip(names, vals)])
        heads.append(" " * max(0, math.floor(lw - _label_width(name) / 2)) + name)
    nrow = max(lengths + [0])
    cols = [c[:nrow] for c in cols]
    data = []
    for c in cols:
        data.extend(c + [None] * (nrow - len(c)))
    from .values import RList
    attrs = {"dim": RVector("integer", [nrow, len(cols)])}
    if cols:
        # (no rows: NULL row names; no columns: no dimnames at all, R 4.5.3)
        attrs["dimnames"] = RList([RVector("character", [""] * nrow) if nrow else NULL, RVector("character", heads)])
    attrs["class"] = RVector("character", ["table"])
    return RVector("character", data, attrs)


def print_table(sess, v):
    """print() of a character "table" with dimnames (summary.data.frame's): unquoted, left-justified, NA blank,
    each column the width of its widest cell or head, in blocks narrower than the line (R 4.5.3 wraps a block that
    would fill it exactly)."""
    from . import fmt
    from .base import _print_reservation
    nrow, ncol = v.attrs["dim"].data
    if nrow == 0 or ncol == 0:
        # (R 4.5.3: summary(data.frame()) prints "< table of extent 0 x 0 >")
        sess.write_out("< table of extent %d x %d >\n" % (nrow, ncol))
        return
    rows, heads = ([fmt.escape_string(e, None) for e in x.data] for x in v.attrs["dimnames"].data)
    # (the strings as print shows them unquoted: a level "a\n" prints as a\n, R 4.5.3)
    cells = ["" if e is None else fmt.escape_string(e, None) for e in v.data]
    with _print_reservation(RVector("character", cells)):
        lab = max([fmt.width(r) for r in rows] + [0])
        widths = [max([fmt.width(heads[j])] + [fmt.width(cells[j * nrow + i]) for i in range(nrow)]) for j in range(ncol)]
        out, j = [], 0
        while j < ncol:
            k, used = j, lab
            while k < ncol and (k == j or used + 1 + widths[k] < sess.options["width"]):
                used += 1 + widths[k]
                k += 1
            pad = lambda t, w: t + " " * (w - fmt.width(t))
            out.append(" " * lab + "".join(" " + pad(heads[c], widths[c]) for c in range(j, k)) + "\n")
            for i in range(nrow):
                out.append(pad(rows[i], lab) + "".join(" " + pad(cells[c * nrow + i], widths[c]) for c in range(j, k)) + "\n")
            j = k
        sess.write_out("".join(out))


def print_summary_default(sess, v, digits=None):
    """print() of a summaryDefault value, print.summaryDefault's layout (digits = max(3, digits - 3), zdigits 4)."""
    from . import fmt
    from .base import _print_reservation
    names = v.attrs["names"].data if "names" in v.attrs else [""] * len(v.data)
    d = max(3, sess.options["digits"] - 3) if digits is None else digits
    opts = fmt.Options(d, sess.options["scipen"], sess.options["width"])
    with _print_reservation(RVector("character", ["x" * 24] * len(v.data), {"names": v.attrs.get("names")})):
        if v.type == "character":
            strs = ["NA" if s is None else s for s in v.data]
        elif v.type == "double":
            has_na = bool(names) and names[-1] == "NA's"
            if has_na:
                strs = _numeric_strings(v.data[:-1], v.data[-1], d, opts.scipen, True)
            else:
                vals = zapsmall(v.data, d + 4)
                strs = ["" if _missing(e) else s for e, s in zip(vals, fmt.format_real(vals, d, opts.scipen))]
        else:
            raise NotSupported("printing this summary")
        fmt._print_named(strs, names, sess.write_out, opts)


ENTRIES = {"median": median, "fivenum": fivenum, "summary": summary, **JOINED}
