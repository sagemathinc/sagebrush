"""A3's summary() (design/rill.md §4) of a number, logical or character vector, NULL, a factor and a data frame,
and its printing, as R 4.5.3 shows them (rill-tests/inspect/).  Fitted to the oracle:

- a number vector's summary is its minimum, quartiles and maximum (quantile type 7: (1 - h) x[lo] + h x[hi], 300
  random vectors identical to the last bit), its mean (R's long double two-pass mean of the non-NA values,
  the shared kernel mean() uses), and the count of NA's when there are any.  It prints with 4 significant digits,
  written together, after rounding to 8 - ceiling(log10(m)) decimals, never fewer than 0, where m is the largest
  finite magnitude: 1e-10 beside 2 prints as 0.0, 1e-8 beside 1 survives.  The NA count is written on its own;
- a logical vector's is its mode and the counts of FALSE, TRUE and NA that aren't zero, a character vector's or
  NULL's its length, class and mode, as strings; a factor's the count of each level, then of NA's;
- a data frame's is a table of cells "label:value  " per column, labels padded to their widest, numbers written
  together and right-justified, factor counts likewise.  A column's name is indented by floor(lw - nchar/2), lw
  the width of its labels.  It prints as R prints a table: blank cells for the shorter columns, and blocks of
  columns that fit in the width.

summary() refuses what these don't cover: other arguments, other classes, an empty number vector (R prints its
values blank), a factor with more levels than R shows (maxsum: 100, or 7 in a data frame), other print digits.
"""

import math

from . import fmt, mem, summary
from .eval import NotSupported
from .values import NULL, RList, RVector

QUANTILE_NAMES = ["Min.", "1st Qu.", "Median", "Mean", "3rd Qu.", "Max."]
NA_NAME = "NA's"
SUMMARY_CLASS = ["summaryDefault", "table"]
# the levels a factor's summary shows before R folds the rest into (Other): summary.factor's maxsum, and
# summary.data.frame's
FACTOR_LEVELS = 100
DF_FACTOR_LEVELS = 7
# print.summaryDefault's digits beside the default 7 (rill-tests/inspect/); zapping keeps this many digits
SUMMARY_DIGITS = 4
ZAP_DIGITS = 8
EPS = 2.220446049250313e-16
# the most entries a vector's summary has (six statistics and the NA count), and the bounds a data frame's summary
# reserves before it formats anything: a cell's value (a number written with 4 significant digits, or a count) is
# at most VALUE_WIDTH characters
MOST = 7
VALUE_WIDTH = 24


def _factors():
    from . import factors
    return factors


def _frames():
    from . import frames
    return frames


def _classed(data, names, t):
    return RVector(t, data, {"names": RVector("character", names), "class": RVector("character", list(SUMMARY_CLASS))})


def is_summary_default(v):
    return isinstance(v, RVector) and v.attrs is not None and _class(v) == SUMMARY_CLASS and set(v.attrs) == {"names", "class"}


def is_summary_table(v):
    return isinstance(v, RVector) and v.attrs is not None and _class(v) == ["table"] and set(v.attrs) == {"dim", "dimnames", "class"}


def _class(v):
    c = v.attrs.get("class")
    return list(c.data) if c is not None else None


# ---------------------------------------------------------------- numbers

def _quantile(x, p):
    """Type 7's quantile p of the sorted values x."""
    n = len(x)
    index = (n - 1) * p
    lo = math.floor(index + 4 * EPS)
    hi = math.ceil(index - 4 * EPS)
    q = x[lo]
    h = index - lo
    if index > lo and x[hi] != q:
        q = (1 - h) * q + h * x[hi]
    return q


def _mean(x):
    """R's mean of the non-NA values: its long double two-pass mean, the shared kernel mean() uses
    (summary._ld_mean)."""
    return summary._ld_mean(lambda: iter(x), len(x))

def _number_summary(v):
    n = len(v.data)
    if n == 0:
        raise NotSupported("summary() of an empty number vector")
    # (inside the caller's reservation, which holds this sorted copy)
    vals = sorted(float(e) for e in v.data if e is not None and e == e)
    nas = n - len(vals)
    if vals:
        out = [_quantile(vals, 0), _quantile(vals, 0.25), _quantile(vals, 0.5), _mean(vals),
               _quantile(vals, 0.75), _quantile(vals, 1)]
    else:
        out = [None, None, None, math.nan, None, None]
    names = list(QUANTILE_NAMES)
    if nas:
        out.append(float(nas))
        names.append(NA_NAME)
    return out, names


def _zap(vals):
    """vals rounded as summary's printing rounds them first (module docstring)."""
    finite = [abs(x) for x in vals if x is not None and math.isfinite(x)]
    m = max(finite, default=0)
    d = max(0, ZAP_DIGITS - math.ceil(math.log10(m))) if m > 0 else ZAP_DIGITS
    return [round(x, d) if x is not None and math.isfinite(x) else x for x in vals]


def _number_strings(vals, opts):
    """The six statistics' strings, written together, right-justified to the widest."""
    strs = fmt.format_real(_zap(vals), SUMMARY_DIGITS, opts.scipen)
    w = max(fmt.width(s) for s in strs)
    return [s.rjust(w) for s in strs]


def _check_digits(opts):
    if opts.digits != 7:
        raise NotSupported("summary() with digits other than 7")


# ---------------------------------------------------------------- the others

def _logical_summary(v):
    counts = [("FALSE", sum(1 for e in v.data if e is False)), ("TRUE", sum(1 for e in v.data if e is True)),
              (NA_NAME, sum(1 for e in v.data if e is None))]
    names, data = ["Mode"], ["logical"]
    for nm, k in counts:
        if k:
            names.append(nm)
            data.append(str(k))
    return data, names


def _factor_counts(f, most):
    fa = _factors()
    lev = fa.levels_of(f)
    if len(lev) > most:
        raise NotSupported("summary() of a factor with more than %d levels: R folds the rest into (Other)" % most)
    counts = [0] * len(lev)
    nas = 0
    for c in f.data:
        if c is None:
            nas += 1
        else:
            counts[c - 1] += 1
    names = list(lev)
    if nas:
        counts.append(nas)
        names.append(NA_NAME)
    return counts, names


def _only_names(v):
    if v.attrs and set(v.attrs) != {"names"}:
        raise NotSupported("summary() of a vector with attributes other than names")


def summary_(sess, call, args):
    """summary(object): the summary of a vector, NULL, factor or data frame (module docstring)."""
    if len(args) != 1:
        raise NotSupported("summary() with arguments other than its object")
    x = args[0][1]
    fa, fr = _factors(), _frames()
    if x is NULL:
        with mem.reserve(3, "character", (3, "character"), (2, "character")):
            return _classed(["0", "NULL", "NULL"], ["Length", "Class", "Mode"], "character")
    if fr.is_df(x):
        return _df_summary(x, fmt.Options(sess.options["digits"], sess.options["scipen"], sess.options["width"]))
    if fa.is_factor(x):
        k = len(fa.levels_of(x)) + 1
        # (a count and a name per level, and the NA count: reserved before the counting)
        with mem.reserve(k, "integer", (k, "character")):
            counts, names = _factor_counts(x, FACTOR_LEVELS)
            return RVector("integer", counts, {"names": RVector("character", names)} if counts else None)
    if not isinstance(x, RVector):
        raise NotSupported("summary() of this kind of value")
    _only_names(x)
    if x.type in ("double", "integer"):
        # (the sorted copy, and the result: its values, names and class)
        with mem.reserve(len(x.data), "double", (MOST, "double"), (MOST, "character"), (2, "character")):
            data, names = _number_summary(x)
            return _classed(data, names, "double")
    if x.type == "logical":
        with mem.reserve(4, "character", (4, "character"), (2, "character")):
            data, names = _logical_summary(x)
            return _classed(data, names, "character")
    if x.type == "character":
        with mem.reserve(3, "character", (3, "character"), (2, "character")):
            return _classed([str(len(x.data)), "character", "character"], ["Length", "Class", "Mode"],
                            "character")
    raise NotSupported("summary() of a %s vector" % x.type)


# ---------------------------------------------------------------- data frames

def _cells(labels, values):
    w = max(fmt.width(s) for s in labels)
    return [fmt._pad(l, w, True) + ":" + s + "  " for l, s in zip(labels, values)], w


def _column(col, opts):
    """A data frame column's cells, and the width of their labels."""
    fa = _factors()
    if fa.is_factor(col):
        counts, names = _factor_counts(col, DF_FACTOR_LEVELS)
        if not counts:
            raise NotSupported("summary() of a data frame with a factor of no levels")
        strs = [str(k) for k in counts]
        w = max(len(s) for s in strs)
        return _cells(names, [s.rjust(w) for s in strs])
    if not isinstance(col, RVector):
        raise NotSupported("summary() of a data frame with this kind of column")
    _only_names(col)
    if col.type in ("double", "integer"):
        vals, names = _number_summary(col)
        strs = _number_strings(vals[:6], opts)
        if len(vals) > 6:
            strs.append(str(int(vals[6])))
        return _cells(names, strs)
    if col.type == "logical":
        data, names = _logical_summary(col)
        return _cells(names, data)
    if col.type == "character":
        return _cells(["Length", "Class", "Mode"], [str(len(col.data)), "character", "character"])
    raise NotSupported("summary() of a data frame with a %s column" % col.type)


def _df_bound(df, names):
    """Bounds for a data frame's summary, in running scalars, before anything is formatted: the most cells a column
    has, the characters of every cell and header, and the largest number column (its sorted copy)."""
    fa = _factors()
    rows, chars, sorted_copy = 0, 0, 0
    for nm, col in zip(names, df.data):
        if fa.is_factor(col):
            lev = fa.levels_of(col)
            r = min(len(lev), DF_FACTOR_LEVELS) + 1
            label = max([4] + [fmt.width(l) for l in lev[:DF_FACTOR_LEVELS]])
        elif isinstance(col, RVector) and col.type in ("double", "integer"):
            r, label = MOST, 7
            sorted_copy = max(sorted_copy, len(col.data))
        elif isinstance(col, RVector) and col.type == "logical":
            r, label = 4, 5
        else:
            r, label = 3, 6
        cell = label + 1 + VALUE_WIDTH + 2
        rows = max(rows, r)
        chars += r * cell + 2 * cell + fmt.width("" if nm is None else nm)
    return rows, chars, sorted_copy


def _df_summary(df, opts):
    _check_digits(opts)
    if not df.data:
        # (a frame of no columns, whatever its rows: a table of extent 0 x 0, R 4.5.3)
        return RVector("character", [], {
            "dim": RVector("integer", [0, 0]),
            "dimnames": RList([RVector("character", []), RVector("character", [])]),
            "class": RVector("character", ["table"])})
    names = df.attrs["names"].data
    rows, chars, sorted_copy = _df_bound(df, names)
    k = len(df.data)
    # (the cells, the row and column names, the class and the dim, with their characters; and one number
    # column's sorted copy at a time: all bounded before any cell is formatted)
    with mem.reserve(rows * k, "character", (rows + k + 1, "character"), (2, "integer"),
                     (sorted_copy, "double"), extra_bytes=2 * chars):
        columns, headers = [], []
        for nm, col in zip(names, df.data):
            cells, lw = _column(col, opts)
            columns.append(cells)
            nm = "" if nm is None else nm
            headers.append(" " * max(0, math.floor(lw - fmt.width(nm) / 2)) + nm)
        rows = max(len(c) for c in columns)
        data = []
        for c in columns:
            data.extend(c + [None] * (rows - len(c)))
        return RVector("character", data, {
            "dim": RVector("integer", [rows, len(columns)]),
            "dimnames": RList([RVector("character", [""] * rows), RVector("character", headers)]),
            "class": RVector("character", ["table"])})


# ---------------------------------------------------------------- printing

def print_summary_default(v, write, opts):
    """print() of a vector's summary: its names over its values, unquoted, as a named vector prints."""
    names = v.attrs["names"].data
    if v.type == "double":
        _check_digits(opts)
        k = 6 if names[:6] == QUANTILE_NAMES else None
        if k is None:
            raise NotSupported("printing this summary")
        strs = [s.strip() for s in _number_strings(v.data[:k], opts)] + [str(int(x)) for x in v.data[k:]]
    else:
        strs = ["NA" if s is None else s for s in v.data]
    fmt._print_named(strs, names, write, opts)


def print_summary_table(v, write, opts):
    """print() of a data frame's summary: a header row of column names, then the cells, all left-justified, blank
    where a column is shorter; as many columns per block as fit in the width."""
    rows, k = v.attrs["dim"].data
    if rows == 0 or k == 0:
        write("< table of extent %d x %d >\n" % (rows, k))
        return
    headers = v.attrs["dimnames"].data[1].data
    cols = [["" if s is None else s for s in v.data[j * rows:(j + 1) * rows]] for j in range(k)]
    widths = [max([fmt.width(headers[j])] + [fmt.width(s) for s in cols[j]]) for j in range(k)]
    j = 0
    while j < k:
        end, used = j + 1, 1 + widths[j]
        while end < k and used + 1 + widths[end] < opts.width:
            used += 1 + widths[end]
            end += 1
        write("".join(" " + fmt._pad(headers[c], widths[c], True) for c in range(j, end)) + "\n")
        for r in range(rows):
            write("".join(" " + fmt._pad(cols[c][r], widths[c], True) for c in range(j, end)) + "\n")
        j = end


def print_reservation_chars(v):
    """The characters print() of a summary lays out, as a bound (each cell padded to the widest of its column,
    held twice: the lines and their join)."""
    if is_summary_table(v):
        rows, k = v.attrs["dim"].data
        w = max([len(s) for s in v.attrs["dimnames"].data[1].data] + [len(s) for s in v.data if s is not None] + [24])
        return 2 * (rows + 1) * k * (w + 1)
    w = max([len(s) for s in v.attrs["names"].data] + [24])
    return 4 * len(v.data) * (w + 1)
