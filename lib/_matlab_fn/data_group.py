"""groupcounts, groupsummary, grouptransform, groupfilter and pivot (lib/_matlab_fn/__init__.py: a file for each area,
loaded at its first call).

The rules are those of MathWorks' pages of these five functions, and for bins those of discretize's page.  What the pages
leave open is refused, or marked "not confirmed" where it is decided here.  Vectors need no table: the table's file is
loaded only by a call that has one."""

import numpy as np

import _matlab as _m
from _matlab import COLON, Cell, Char, Str, StrArr, ValueObj, _dims, _err, _istext, _text
from _matlab_fn import bi

METHODS = ("sum", "mean", "median", "mode", "var", "std", "min", "max", "range", "nummissing", "numunique", "nnz")
# a part of the date or time: (the built-in, its kind, the first number, the last)
PARTS = {"secondofminute": ("second", None, 0, 59), "minuteofhour": ("minute", None, 0, 59), "hourofday": ("hour", None, 0, 23),
         "dayofweek": ("day", "dayofweek", 1, 7), "dayname": ("day", "dayofweek", 1, 7), "dayofmonth": ("day", "dayofmonth", 1, 31),
         "dayofyear": ("day", "dayofyear", 1, 366), "weekofmonth": ("week", "weekofmonth", 1, 6),
         "weekofyear": ("week", "weekofyear", 1, 54), "monthname": ("month", None, 1, 12), "monthofyear": ("month", None, 1, 12),
         "quarterofyear": ("quarter", None, 1, 4)}
SPANS = ("second", "minute", "hour", "day", "week", "month", "quarter", "year", "decade", "century")
MS = {"second": 1000.0, "minute": 60000.0, "hour": 3600000.0, "day": 86400000.0, "year": 365.2425 * 86400000.0}


def kind_of(v):
    return getattr(v, "mclass", None) if isinstance(v, ValueObj) else None


def call(name, *args):
    return _m._B[name].call(1, list(args))


def col(xs):
    """a column of doubles"""
    return _m._box(np.array(xs, dtype=np.float64).reshape(1, -1))


def rows(v, k):
    """the rows k (from 0) of an array with two dimensions"""
    if type(v) is np.ndarray and v.ndim == 2 and v.dtype == np.float64:
        return _m._box(v[:, np.asarray(k, dtype=np.int64)])
    return _m.index(v, [col(np.asarray(k, dtype=np.float64) + 1.0), COLON])


def column(v, j):
    return v if _dims(v)[1] == 1 else _m.index(v, [COLON, float(j + 1)])


def is_function(v):
    return _m.class_(v) == "function_handle"


def is_table(v):
    return kind_of(v) == "table"


def tables():
    from _matlab_fn import tables_table
    return tables_table


def option(f, name, v):
    if type(v) in (bool, float) and v in (0, 1):
        return bool(v)
    raise _err("%s: %s must be true or false." % (f, name))


def parse(f, args, known):
    """(the arguments before the name-value pairs, {name: value})"""
    low = {k.lower(): k for k in known}
    name = lambda v: low.get((_text(v) or "").lower()) if _istext(v) else None
    at = next((i for i in range(len(args)) if (len(args) - i) % 2 == 0 and all(name(a) for a in args[i::2])), len(args))
    opts = {name(args[i]): args[i + 1] for i in range(at, len(args), 2)}
    for k, v in opts.items():
        if k == "IncludedEdge":
            opts[k] = _text(v).lower() if _istext(v) else ""
            if opts[k] not in ("left", "right"):
                raise _err("%s: IncludedEdge must be 'left' or 'right'." % f)
        elif k in ("IncludeMissingGroups", "IncludeEmptyGroups", "ReplaceValues", "IncludeTotals"):
            opts[k] = option(f, k, v)
    return list(args[:at]), opts


# ------------------------------------------------------------------ one grouping variable

class Key:
    """a grouping variable: each row's group as a number from 0 (-1: missing), of n groups in their order; value(codes)
    is the array of these groups' values and labels(codes) their texts"""

    def __init__(self, f, name, code, n, value, labels):
        self.f, self.name, self.code, self.n, self.value, self._labels = f, name, code, n, value, labels
        self.blank = False   # (its missing elements are empty texts of a cell array)

    def labels(self, codes):
        real = iter(self._labels([c for c in codes if c >= 0]))
        return ["<missing_%s>" % self.name if c < 0 else next(real) for c in codes]


def missing(v):
    """which elements of a column are missing"""
    t = type(v)
    if t in (Str, StrArr):
        return np.array([s is None for s in _m._strings_of(v)], dtype=bool)
    if t is Cell:
        return np.array([not x.text() for x in v.a], dtype=bool)
    if isinstance(v, ValueObj):
        return np.asarray(v.missing(), dtype=bool).reshape(-1)
    a = _m._arr(v).reshape(-1)
    return np.isnan(a) if a.dtype.kind in "fc" else np.zeros(a.size, dtype=bool)


def is_cellstr(v):
    return type(v) is Cell and all(type(x) is Char and len(_dims(x)) == 2 and _dims(x)[0] <= 1 for x in v.a)


def categories():
    from _matlab_fn import data_categorical
    return data_categorical


def key_of(f, v, name=""):
    """the groups of a column's distinct values"""
    n, t = _dims(v)[0], type(v)
    if kind_of(v) == "categorical":
        code = np.where(np.isnan(v.a), 0, v.a).astype(np.int64) - 1
        value = lambda c: v._like([x + 1.0 if x >= 0 else np.nan for x in c], (len(c), 1))
        return Key(f, name, code, len(v.cats), value, lambda c: [v.cats[x] for x in c])
    if t in (Str, StrArr) or is_cellstr(v):
        gone = missing(v)
        text = [x.text() for x in v.a] if t is Cell else _m._strings_of(v)
        # (in the order of the UTF-16 codes, as sort's)
        a = ["" if g else s for s, g in zip(text, gone)]
        at = {s: i for i, s in enumerate(sorted({s for s, g in zip(a, gone) if not g}, key=_m._utf16_key))}
        code = np.array([-1 if g else at[s] for s, g in zip(a, gone)], dtype=np.int64)
        say = list(at)
        labels = lambda c: [say[x] for x in c]
    elif kind_of(v) in ("datetime", "duration") or _m._isnumlike(v) and t is not Char and _m.class_(v) != "char":
        a = np.asarray(v.a if isinstance(v, ValueObj) else _m._arr(v)).reshape(-1)
        if a.dtype.kind == "c":
            raise _err("%s: a grouping variable can't be complex in Sagebrush." % f)
        gone = missing(v)
        if a.dtype.kind == "b":
            # (both logical values are possible groups)
            return Key(f, name, a.astype(np.int64), 2, lambda c: _m._box(np.array(c, dtype=bool).reshape(1, -1)),
                       lambda c: [("false", "true")[x] for x in c])
        at, own = np.unique(a[~gone], return_inverse=True)
        code = np.full(n, -1, dtype=np.int64)
        code[~gone] = own.reshape(-1)

        def labels(c):
            if isinstance(v, ValueObj):
                raise _err("%s: names made of %s values are not supported in Sagebrush: group them in bins." % (f, kind_of(v)))
            return [categories()._number_name(at[x].item(), at.dtype.kind) for x in c]
    else:
        raise _err("%s: a grouping variable of class %s is not supported in Sagebrush." % (f, _m.class_(v)))
    first = np.zeros(len(at) + 1, dtype=np.int64)
    k = np.arange(n)[::-1]
    first[code[k]] = k   # (code -1, the missing ones, is the last place)
    key = Key(f, name, code, len(at), lambda c: rows(v, first[np.asarray(c, dtype=np.int64)]), labels)
    key.blank = t is Cell and bool(gone.any())
    return key


# ------------------------------------------------------------------ bins

def is_bins(b):
    if type(b) is Cell:
        return bool(b.a) and all(is_bins(x) for x in b.a)
    if type(b) is StrArr:
        return bool(b.a) and all(s is not None and s.lower() in PARTS or s in SPANS or s == "none" for s in b.a)
    if _istext(b):
        s = (_text(b) or "").lower()
        return s in PARTS or s in SPANS or s == "none"
    return kind_of(b) in ("datetime", "duration", "calendarDuration") or _m._isnumlike(b) and type(b) is not Char


def bin_list(b):
    """the binning methods of a groupbins argument"""
    if type(b) is Cell:
        return list(b.a)
    return [Str(s) for s in b.a] if type(b) is StrArr else [b]


def binned(f, vs, names, bins, opts):
    """the keys of the grouping variables vs, in bins (None: no argument); and which of them are bins"""
    if bins is None:
        if "IncludedEdge" in opts:
            raise _err("%s: IncludedEdge needs bins." % f)
        return [key_of(f, v, n) for v, n in zip(vs, names)], [False] * len(vs)
    if not is_bins(bins):
        raise _err("%s: the bins must be edges, the name of a time unit or 'none', or a cell array of these." % f)
    bs = bin_list(bins)
    if len(bs) != len(vs) and 1 not in (len(bs), len(vs)):
        raise _err("%s: there must be as many binning methods as grouping variables, or one." % f)
    m = max(len(bs), len(vs))
    pairs = list(zip(vs * m if len(vs) == 1 else vs, names * m if len(names) == 1 else names, bs * m if len(bs) == 1 else bs))
    out = [bin_key(f, v, n, b, opts.get("IncludedEdge") == "right") for v, n, b in pairs]
    return out, [not (_istext(b) and _text(b).lower() == "none") for _, _, b in pairs]


def bin_key(f, v, name, b, right):
    if _istext(b):
        unit = _text(b).lower()
        if unit == "none":
            return key_of(f, v, name)
        return time_key(f, v, name, unit, right)
    if isinstance(b, ValueObj):
        raise _err("%s: bins given as datetime or duration values are not supported in Sagebrush yet: use the name of a time unit." % f)
    if _m._numel(b) == 1:
        raise _err("%s: a number of bins is not supported in Sagebrush, as MATLAB doesn't say how it picks their edges: give the edges." % f)
    if not _m._isnumlike(v) or type(v) is Char:
        raise _err("%s: numeric bin edges need a numeric grouping variable, not %s." % (f, _m.class_(v)))
    x, e = _m._arr(v).reshape(-1), _m._arr(b).reshape(-1)
    if "c" in (x.dtype.kind, e.dtype.kind):
        raise _err("%s: bins of complex numbers are not supported." % f)
    # (the numbers in the labels are the edges as given)
    said = e.tolist()
    if np.float32 in (x.dtype, e.dtype):
        x, e = x.astype(np.float32), e.astype(np.float32)
    elif x.dtype.kind == "f" or e.dtype.kind == "f":
        x, e = x.astype(np.float64), e.astype(np.float64)
    n = len(e) - 1
    if not np.all(e[1:] > e[:-1]):
        raise _err("%s: the bin edges must increase." % f)
    code = np.searchsorted(e, x, side="left" if right else "right").astype(np.int64) - 1
    code[x == (e[0] if right else e[-1])] = 0 if right else n - 1
    # (outside the edges, and NaN: in no bin, which discretize's page says is an undefined element)
    code[~((x >= e[0]) & (x <= e[-1]))] = -1

    def names():
        s = [categories()._number_name(q, "f") for q in said]
        return ["%s%s, %s%s" % ("[" if not right or i == 0 else "(", s[i], s[i + 1], "]" if right or i == n - 1 else ")") for i in range(n)]
    return bins_key(f, "disc_" + name, code, n, names)


def bins_key(f, name, code, n, names):
    """the key of bins: their values are the elements of an ordinal categorical array (discretize's page; that a part of
    the date, such as a day's name, is ordinal too, and that a number like hourofday is categorical: not confirmed)"""
    made = []

    def cats():
        if not made:
            s = names()
            if len(set(s)) != len(s):
                raise _err(TWICE % f)
            made.append(s)
        return made[0]

    def value(c):
        return categories().Categorical([x + 1.0 if x >= 0 else np.nan for x in c], (len(c), 1), cats(), True)
    return Key(f, name, code, n, value, lambda c: [cats()[x] for x in c])


TWICE = "%s: two bins would have the same name."
SPLIT = "%s: '%s' bins across a change of the clock by a part of one are not supported in Sagebrush."


def time_key(f, v, name, unit, right):
    kind, title = kind_of(v), unit + "_" + name
    if kind not in ("datetime", "duration"):
        raise _err("%s: '%s' bins need datetime or duration values, not %s." % (f, unit, _m.class_(v)))
    if right:
        raise _err("%s: IncludedEdge='right' with a time unit is not supported in Sagebrush." % f)
    t = np.asarray(v.a, dtype=np.float64).reshape(-1)
    if np.isinf(t).any():
        raise _err("%s: infinite times in bins are not supported in Sagebrush." % f)
    ok = ~np.isnan(t)
    code = np.full(t.size, -1, dtype=np.int64)
    if kind == "duration":
        if unit not in MS:
            raise _err("%s: '%s' bins are for datetime values only." % (f, unit))
        size, x = MS[unit], t[ok]
        q = np.floor(x / size)
        lo, hi = (int(q.min()), int(q.max())) if q.size else (0, -1)
        if q.size and hi * size == x.max():
            raise _err("%s: the largest duration is a whole number of '%s' bins, and MATLAB doesn't say whether it begins a bin of its "
                       "own: this is not supported in Sagebrush." % (f, unit))
        code[ok] = q.astype(np.int64) - lo

        def names():
            s = v._like([k * size for k in range(lo, hi + 2)], (hi - lo + 2, 1)).texts(unit[0])
            return ["[%s, %s%s" % (s[i], s[i + 1], "]" if i == hi - lo else ")") for i in range(hi - lo + 1)]
        few(f, hi - lo + 1)
        return bins_key(f, title, code, hi - lo + 1, names)
    if unit in PARTS:
        g, part, lo, hi = PARTS[unit]
        x = _m._farr(call(g, *([v] if part is None else [v, Char(part)]))).reshape(-1)
        code[ok] = np.floor(x[ok]).astype(np.int64) - lo

        def names():
            if unit in ("dayname", "monthname"):
                import _matlab_datetime as d
                return list(d._DAYS if unit == "dayname" else d._MONTHS)
            return ["%d" % k for k in range(lo, hi + 1)]
        return bins_key(f, title, code, hi - lo + 1, names)
    if unit == "century":
        raise _err("%s: 'century' bins are not supported in Sagebrush." % f)
    import _matlab_datetime as d
    # (days and longer by the clock; hours, minutes and seconds by the time elapsed, from a whole one of the clock)
    x, off = d._wall(v)[ok], 0.0
    if v.tz is not None and unit in ("hour", "minute", "second") and x.size:
        clock = x
        off = x[0] - t[ok][0]
        x = t[ok] + off
        moved = np.mod(clock - x, MS[unit]) != 0
        if np.any(np.floor(clock[moved] / MS[unit]) != np.floor(x[moved] / MS[unit])):
            raise _err(SPLIT % (f, unit))
    if unit in ("day", "hour", "minute", "second"):
        q = np.floor(x / MS[unit])
    elif unit == "week":
        # (weeks begin on Sunday; 4 January 1970, day 3, was one)
        q = np.floor((np.floor(x / MS["day"]) + 4) / 7)
    else:
        y, mo = (_m._farr(call(g, v)).reshape(-1)[ok] for g in ("year", "month"))
        q = {"year": y, "decade": np.floor(y / 10), "quarter": y * 4 + np.floor((mo - 1) / 3), "month": y * 12 + mo - 1}[unit]
    lo, hi = (int(q.min()), int(q.max())) if q.size else (0, -1)
    few(f, hi - lo + 1)
    code[ok] = q.astype(np.int64) - lo
    # (the beginning of each bin, by the clock)
    starts = lambda: np.arange(lo, hi + 1.0) * MS[unit]
    if off or v.tz is not None and unit in ("hour", "minute", "second"):
        starts = lambda: d._zones.wall(np.arange(lo, hi + 1.0) * MS[unit] - off, v.tz)
        if np.any(np.mod(starts(), MS[unit])):
            raise _err(SPLIT % (f, unit))
        # (their names are categories, which differ. Said at once, also by a call that has no use for the names)
        if len(np.unique(starts())) != hi - lo + 1:
            raise _err(TWICE % f)

    def names():
        if unit in ("week", "decade"):
            raise _err("%s: the names of '%s' bins are not supported in Sagebrush yet." % (f, unit))
        k = list(range(lo, hi + 1))
        if unit == "year":
            return ["%04d" % x for x in k]
        if unit == "quarter":
            return ["Q%d %04d" % (x % 4 + 1, x // 4) for x in k]
        if unit == "month":
            return ["%s-%04d" % (d._MONTHS[x % 12][:3], x // 12) for x in k]
        return d.Datetime(starts(), (len(k), 1)).texts("dd-MMM-uuuu" if unit == "day" else "dd-MMM-uuuu HH:mm:ss")
    return bins_key(f, title, code, hi - lo + 1, names)


def few(f, n):
    # (discretize's page: past 65536 bins, wider ones are used; it doesn't say how wide)
    if n > 65536:
        raise _err("%s: more than 65536 bins of a time unit are not supported in Sagebrush, as MATLAB widens them by a rule it doesn't say." % f)


# ------------------------------------------------------------------ groups

class Groups:
    """the combinations of the keys' groups in their order, the first key's first, missing ones last.  of: each row's
    group (-1: left out); codes: for each key its group in each combination"""

    def __init__(self, f, keys, size, with_missing=True, with_empty=False):
        self.keys, self.size = keys, size
        code = [np.where(k.code < 0, k.n, k.code) for k in keys]
        use = np.ones(size, dtype=bool)
        if with_missing:
            if any(k.blank for k in keys):
                raise _err("%s: the place of an empty text's group among the others is not confirmed, and not supported in Sagebrush: use a string "
                           "array with missing, or IncludeMissingGroups=false." % f)
        else:
            for k in keys:
                use &= k.code >= 0
        self.left_out = int(size - use.sum())
        self.of = np.full(size, -1, dtype=np.int64)
        if with_empty:
            # (every combination of the possible groups)
            level = [k.n + (1 if with_missing and (k.code < 0).any() else 0) for k in keys]
            at = np.zeros(size, dtype=np.int64)
            for c, m in zip(code, level):
                at = at * m + c
            self.of[use] = at[use]
            total = 1
            for m in level:
                total *= m
            rest, self.codes = np.arange(total), []
            for m in reversed(level):
                self.codes.insert(0, rest % m if m else rest)
                rest = rest // max(m, 1)
        else:
            at, first = np.zeros(int(use.sum()), dtype=np.int64), np.zeros(0, dtype=np.int64)
            for c, k in zip(code, keys):
                _, first, at = np.unique(at * (k.n + 1) + c[use], return_index=True, return_inverse=True)
                at = at.reshape(-1)
            self.of[use] = at
            place = np.nonzero(use)[0][first]
            total = len(place) if keys else 1
            self.codes = [c[place] for c in code]
        self.codes = [np.where(c == k.n, -1, c) for c, k in zip(self.codes, keys)]
        self.n = total

    def members(self):
        return members(self.of, self.n)

    def counts(self):
        return np.bincount(self.of[self.of >= 0], minlength=self.n)

    def values(self):
        return [k.value(c.tolist()) for k, c in zip(self.keys, self.codes)]


def members(of, n):
    """the rows of each group, in the rows' order"""
    if not n:
        return []
    order = np.argsort(of, kind="stable")
    ends = np.cumsum(np.bincount(of + 1, minlength=n + 1))
    return [order[ends[g]:ends[g + 1]] for g in range(n)]


def in_groups(f, keys, size):
    """the groups of functions that keep the table's rows: their pages don't say what becomes of missing ones"""
    if any((k.code < 0).any() for k in keys):
        raise _err("%s: a missing value in a grouping variable, or one outside the bins, is not supported in Sagebrush: MATLAB's page "
                   "doesn't say whether these rows are a group." % f)
    return Groups(f, keys, size)


# ------------------------------------------------------------------ what is computed for each group

def bad(f, method, v):
    return _err("%s: the method '%s' is not supported for data of class %s in Sagebrush." % (f, method, _m.class_(v)))


def summary(f, method, v, groups):
    """a named method of each group's rows of v, each column by itself"""
    r = [summary1(f, method, column(v, j), groups) for j in range(_dims(v)[1])]
    return r[0] if len(r) == 1 else _m.hcat(r)


def summary1(f, method, v, groups):
    kind = kind_of(v)
    if type(v) is _m.Sparse or not (_m._isnumlike(v) or type(v) in (Str, StrArr) or is_cellstr(v) or kind in ("categorical", "datetime", "duration")):
        raise bad(f, method, v)
    if type(v) is Char:
        # (a character is never missing)
        if method == "nummissing":
            return col([0.0] * len(groups))
        raise bad(f, method, v)
    gone = missing(v)
    if method == "nummissing":
        return col([np.count_nonzero(gone[g]) for g in groups])
    if method == "numunique":
        code = key_of(f, v).code
        return col([np.unique(code[g][~gone[g]]).size for g in groups])
    if not _m._isnumlike(v) and kind is None:
        raise bad(f, method, v)
    if method == "nnz":
        if kind:
            raise bad(f, method, v)
        a = _m._arr(v).reshape(-1)
        return col([np.count_nonzero(a[g][~gone[g]]) for g in groups])
    if not groups:
        return col([])
    if method in ("sum", "mean", "min", "max", "range") and type(v) is np.ndarray and v.dtype == np.float64:
        return col(at_once(method, v.reshape(-1), gone, groups))
    wrap = lambda r: r
    if kind:
        if method not in ("mean", "median", "mode", "min", "max", "range", "std") + (("sum",) if kind == "duration" else ()) if kind != "categorical" \
                else method != "mode" and not (method in ("min", "max") and v.ordinal):
            raise bad(f, method, v)
        # (computed with the elements' numbers)
        x = v
        v = _m._box(np.asarray(x.a, dtype=np.float64).reshape(1, -1))
        if kind == "datetime" and method in ("range", "std"):
            import _matlab_datetime as d
            wrap = lambda r: d.Duration(_m._arr(r).reshape(-1), (len(groups), 1))
        else:
            wrap = lambda r: x._like(_m._arr(r).reshape(-1).tolist(), (len(groups), 1))
    out = []
    for g in groups:
        g = g[~gone[g]] if gone.any() else g
        if len(g):
            out.append(named(method, rows(v, g)))
        elif method == "sum":
            out.append(call("sum", rows(v, []), 1.0))
        elif _m.class_(v) in ("double", "single"):
            # (the page's example has NaN for mean; the others alike: not confirmed)
            out.append(call(_m.class_(v), np.nan))
        elif method == "mean":
            out.append(np.nan)
        else:
            raise _err("%s: '%s' of an empty group of class %s is not supported in Sagebrush." % (f, method, _m.class_(v)))
    return wrap(_m.vcat(out))


def at_once(method, a, gone, groups):
    """sum, mean, min, max and range of real doubles, all groups together (a call for each takes long for many groups)"""
    n = len(groups)
    at = np.concatenate(groups)
    of = np.repeat(np.arange(n), [len(g) for g in groups])
    of, x = of[~gone[at]], a[at[~gone[at]]]
    count = np.bincount(of, minlength=n)
    if method in ("sum", "mean"):
        total = np.bincount(of, weights=x, minlength=n).astype(np.float64)
        if method == "sum":
            return total
        out = np.full(n, np.nan)
        out[count > 0] = total[count > 0] / count[count > 0]
        return out
    x = x[np.lexsort((x, of))]
    end = np.cumsum(count)
    some = count > 0
    lo, hi = np.full(n, np.nan), np.full(n, np.nan)
    lo[some], hi[some] = x[(end - count)[some]], x[end[some] - 1]
    if method != "range":
        return lo if method == "min" else hi
    # (Inf - Inf is NaN)
    same = some & np.isinf(lo) & (lo == hi)
    hi[same] = np.nan
    return hi - lo


def named(method, x):
    if method == "range":
        return _m._B["minus"].call(1, [call("max", x), call("min", x)])
    return call(method, x)


def applied(f, func, args, height=(1,)):
    r = _m._fn_arg(func).call(1, args)
    d = _dims(r)
    if len(d) > 2 or d[0] not in height:
        raise _err("%s: the function must return %s for each group." % (f, "one row" if len(height) == 1 else "one row, or as many as the group has"))
    return r


def handled(f, func, parts, groups):
    """func of each group's rows of the columns in parts"""
    if not groups:
        return col([])
    return _m.vcat([applied(f, func, [rows(p, g) for p in parts]) for g in groups])


def method_list(f, m):
    ms = list(m.a) if type(m) is Cell else [Str(s) for s in m.a] if type(m) is StrArr else [m]
    out = []
    for x in ms:
        if is_function(x):
            out.append(x)
            continue
        s = (_text(x) or "").lower() if _istext(x) else None
        if s == "all":
            raise _err("%s: the method 'all' is not supported in Sagebrush, as MATLAB's page doesn't give the order of its results: list the methods." % f)
        if s not in METHODS:
            raise _err("%s: a method must be a function handle or one of %s." % (f, ", ".join(METHODS)))
        out.append(s)
    if not out:
        raise _err("%s: no method is given." % f)
    return out


def arity(func):
    if type(func) is _m.Builtin:
        return None   # (nargin of a built-in isn't known here)
    return int(_m._scalar(call("nargin", func)))


# ------------------------------------------------------------------ arrays

def vectors(f, g):
    """the grouping vectors in an array, or in a cell array of arrays; and whether they are given as one"""
    if type(g) is Cell and not (is_cellstr(g) and _dims(g)[1] == 1):
        if is_cellstr(g) and g.a:
            raise _err("%s: a cell array of texts that groups must be a column." % f)
        out = [x for v in g.a for x in vectors(f, v)[0]]
        if len({_dims(v)[0] for v in out}) > 1:
            raise _err("%s: the grouping vectors must have the same length." % f)
        if not out:
            raise _err("%s: there is no grouping vector." % f)
        return out, False
    d = _dims(g)
    if type(g) is _m.Sparse or len(d) > 2 or is_table(g):
        raise _err("%s: the grouping vectors must be full column vectors, or a matrix of them." % f)
    if d[1] == 0 or d[0] == 1 and d[1] > 1:
        raise _err("%s: a grouping vector must be a column, not %d-by-%d." % ((f,) + tuple(d)))
    return [column(g, j) for j in range(d[1])], d[1] == 1


def data(f, a, n):
    d = _dims(a)
    if len(d) > 2 or type(a) is _m.Sparse:
        raise _err("%s: the data must be a full column vector or matrix." % f)
    if d[0] != n:
        raise _err("%s: the data and the grouping vectors must have the same number of rows." % f)
    return a


def together(values, one):
    """a function's BG (that several are in a row of cells: not confirmed)"""
    return values[0] if one else Cell(values, (1, len(values)))


def results(nargout, *makers):
    """as many outputs as are asked for; each is made only then"""
    if nargout > len(makers):
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    out = [m() for m in makers[:max(nargout, 1)]]
    return out if nargout > 1 else out[0]


# ------------------------------------------------------------------ tables

def chosen(f, t, sel, what):
    """the places of the variables a selector names, in its order"""
    if is_function(sel):
        from _matlab_fn._table_data import chosen as by_function
        k = by_function(t, {"DataVariables": sel})
    else:
        k = t.var_places(sel)
    if len(set(k)) != len(k):
        raise _err("%s: %s names a variable twice." % (f, what))
    return k


def group_columns(f, t, sel, what="groupvars"):
    k = chosen(f, t, sel, what)
    if not k:
        raise _err("%s: %s names no variable." % (f, what))
    for j in k:
        if tuple(_dims(t.vars[j])) != (t.n, 1):
            raise _err("%s: the grouping variable '%s' must be a column." % (f, t.names[j]))
    return k, [t.vars[j] for j in k], [t.names[j] for j in k]


def data_columns(f, t, sel, but):
    """the variables a method is for: those named, or all that don't group"""
    k = [j for j in range(len(t.vars)) if j not in but] if sel is None else chosen(f, t, sel, "datavars")
    for j in k:
        if len(_dims(t.vars[j])) > 2 or is_table(t.vars[j]):
            raise _err("%s: the variable '%s' is a table or has more than two dimensions, which is not supported in Sagebrush." % (f, t.names[j]))
    return k


def one_column(f, t, j):
    if _dims(t.vars[j])[1] != 1:
        raise _err("%s: a function of the variable '%s', which has several columns, is not supported in Sagebrush: MATLAB's page doesn't say "
                   "whether it gets them together." % (f, t.names[j]))
    return t.vars[j]


def a_table(names, vars, n, row_names=None):
    T = tables()
    T.check_names(names, len(names), ("Row", "Variables"))
    return T.Table(vars, names, n, None if row_names is None else T.distinct_rows(row_names))


def appended(t, names, vars):
    """t with more variables at its end"""
    t = t.copy()
    for n, v in zip(names, vars):
        t.add_var(n, v)
    return t


# ------------------------------------------------------------------ groupcounts

def percent(f, g):
    if g.left_out:
        raise _err("%s: percentages with rows left out are not supported in Sagebrush: MATLAB's page doesn't say whether these rows count." % f)
    total = max(int(g.counts().sum()), 1)
    return col([100.0 * c / total for c in g.counts().tolist()])


@bi("groupcounts")
def groupcounts_(nargout, A, *args):
    """G = groupcounts(T, groupvars, groupbins, Name=Value), [B, BG, BP] = groupcounts(A, groupbins, Name=Value): the number
    of rows in each group"""
    f = "groupcounts"
    pos, opts = parse(f, args, ("IncludedEdge", "IncludeMissingGroups", "IncludeEmptyGroups"))
    t = is_table(A)
    if t and not pos:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(pos) > (2 if t else 1):
        raise _err("groupcounts: too many arguments, or a name that isn't IncludedEdge, IncludeMissingGroups or IncludeEmptyGroups.")
    bins = pos[-1] if len(pos) == (2 if t else 1) else None
    if t:
        _, vs, names = group_columns(f, A, pos[0])
    else:
        vs, one = vectors(f, A)
        names = [""] * len(vs)
    keys, _ = binned(f, vs, names, bins, opts)
    g = Groups(f, keys, _dims(vs[0])[0], opts.get("IncludeMissingGroups", True), opts.get("IncludeEmptyGroups", False))
    count = lambda: col(g.counts())
    if t:
        return results(nargout, lambda: a_table([k.name for k in keys] + ["GroupCount", "Percent"], g.values() + [count(), percent(f, g)], g.n))
    return results(nargout, count, lambda: together(g.values(), one and len(keys) == 1), lambda: percent(f, g))


# ------------------------------------------------------------------ groupsummary

@bi("groupsummary")
def groupsummary_(nargout, A, groupvars, *args):
    """G = groupsummary(T, groupvars, groupbins, method, datavars, Name=Value), [B, BG, BC] = groupsummary(A, groupvars,
    groupbins, method, Name=Value): methods applied to each group's rows"""
    f = "groupsummary"
    pos, opts = parse(f, args, ("IncludedEdge", "IncludeMissingGroups", "IncludeEmptyGroups", "VariableNamingRule"))
    t = is_table(A)
    bins = pos.pop(0) if pos and is_bins(pos[0]) else None
    if len(pos) > (2 if t else 1):
        raise _err("groupsummary: too many arguments, or an argument out of place.")
    if not t and not pos:
        raise _err("groupsummary: a method is needed for an array.", "MATLAB:minrhs")
    methods = method_list(f, pos[0]) if pos else []
    if t:
        but, vs, names = group_columns(f, A, groupvars)
    else:
        if "VariableNamingRule" in opts:
            raise _err("groupsummary: VariableNamingRule is for tables.")
        vs, one = vectors(f, groupvars)
        names = [""] * len(vs)
    keys, _ = binned(f, vs, names, bins, opts)
    size = _dims(vs[0])[0]
    g = Groups(f, keys, size, opts.get("IncludeMissingGroups", True), opts.get("IncludeEmptyGroups", False))
    groups = g.members()
    if t:
        return results(nargout, lambda: summary_table(f, A, but, methods, pos[1] if len(pos) > 1 else None, opts, g, groups))

    def values():
        if type(A) is Cell and not is_cellstr(A):
            # (one argument of the function in each cell, their columns taken together)
            parts = [data(f, x, size) for x in A.a]
            if not parts or not all(is_function(m) for m in methods) or len({_dims(p)[1] for p in parts}) != 1:
                raise _err("groupsummary: a cell array of data needs a function handle with an input for each cell, and as many columns in each.")
            sets = [[column(p, j) for p in parts] for j in range(_dims(parts[0])[1])]
        else:
            data(f, A, size)
            sets = [[column(A, j)] for j in range(_dims(A)[1])]
        if len(methods) > 1 and len(sets) > 1:
            raise _err("groupsummary: several methods for several columns are not supported in Sagebrush: MATLAB's page doesn't give the order "
                       "of the results. Use one call for each method.")
        out = [handled(f, m, p, groups) if is_function(m) else summary(f, m, p[0], groups) for m in methods for p in sets]
        return _m.hcat(out) if out else _m.zeros_(float(g.n), 0.0)
    return results(nargout, values, lambda: together(g.values(), one and len(keys) == 1), lambda: col(g.counts()))


def summary_table(f, t, but, methods, datavars, opts, g, groups):
    rule = opts.get("VariableNamingRule")
    rule = "numbered" if rule is None else _text(rule).lower() if _istext(rule) else ""
    if rule not in ("numbered", "methodname", "noprefix"):
        raise _err("groupsummary: VariableNamingRule must be 'numbered', 'methodname' or 'noprefix'.")
    names, vars = [k.name for k in g.keys] + ["GroupCount"], g.values() + [col(g.counts())]
    if methods:
        sets = None
        if type(datavars) is Cell and len(datavars.a) > 1 and all(is_function(m) for m in methods):
            # (a cell for each input; a cell array of names is that only where the function takes as many inputs)
            if not all(_istext(x) for x in datavars.a) or all(arity(m) == len(datavars.a) for m in methods):
                parts = [data_columns(f, t, x, ()) for x in datavars.a]
                if len({len(p) for p in parts}) != 1:
                    raise _err("groupsummary: each input of the function needs as many variables as the others.")
                sets = list(zip(*parts))
        if sets is None:
            sets = [(j,) for j in data_columns(f, t, datavars, but)]
        if len(methods) > 1 and len(sets) > 1:
            raise _err("groupsummary: several methods for several variables are not supported in Sagebrush: MATLAB's page doesn't give the order "
                       "of the results. Use one call for each method, or for each variable.")
        if len(methods) > 1 and rule == "noprefix":
            raise _err("groupsummary: 'noprefix' would give the results of several methods the same name.")
        k = 0
        for i, m in enumerate(methods):
            prefix = m
            if is_function(m):
                k += 1
                if rule == "numbered" and k != i + 1:
                    raise _err("groupsummary: a function handle after a named method is not supported in Sagebrush: MATLAB's page doesn't say "
                               "which number its result's name gets. Put the handles first, or use VariableNamingRule='methodname'.")
                prefix = "fun%d" % k if rule == "numbered" else _text(call("func2str", m))
            for s in sets:
                names.append(("" if rule == "noprefix" else prefix + "_") + "_".join(t.names[j] for j in s))
                vars.append(handled(f, m, [one_column(f, t, j) for j in s], groups) if is_function(m) else summary(f, m, t.vars[s[0]], groups))
    return a_table(names, vars, g.n)


# ------------------------------------------------------------------ grouptransform

FILLS = ("meanfill", "linearfill")
TRANSFORMS = {"zscore": ("zscore",), "norm": ("norm", 2.0), "meancenter": ("center", "mean"), "rescale": ("range",)}


def transformed(f, method, v, groups):
    """a column with method applied to each group's rows, at their places"""
    if not is_function(method) and (not _m._isnumlike(v) or _m.class_(v) not in ("double", "single") or type(v) is _m.Sparse or _m._arr(v).dtype.kind == "c"):
        raise bad(f, method, v)
    if not groups:
        return _m.cp(v)
    if method == "meancenter" and type(v) is np.ndarray and v.dtype == np.float64:
        a, mean = v.reshape(-1).copy(), at_once("mean", v.reshape(-1), missing(v), groups)
        a[np.concatenate(groups)] -= np.repeat(mean, [len(g) for g in groups])
        return _m._box(a.reshape(1, -1))
    out = []
    for g in groups:
        x = rows(v, g)
        if is_function(method):
            r = applied(f, method, [x], (1, len(g)))
            out.append(rows(r, [0] * len(g)) if _dims(r)[0] != len(g) else r)
        elif method in FILLS:
            out.append(filled(f, method, x))
        else:
            out.append(call("normalize", x, 1.0, *[Char(a) if type(a) is str else a for a in TRANSFORMS[method]]))
    back = np.empty(sum(len(g) for g in groups), dtype=np.int64)
    back[np.concatenate(groups)] = np.arange(len(back))
    return rows(_m.vcat(out), back)


def filled(f, method, x):
    gone = missing(x)
    if not gone.any() or gone.all():
        return x
    if method == "meanfill":
        a = np.array(_m._arr(x))
        a[:, gone] = _m._scalar(call("mean", rows(x, np.nonzero(~gone)[0])))
        return _m._box(a) if a.dtype == np.float64 else _m._canon(a)
    if gone[0] or gone[-1]:
        raise _err("grouptransform: 'linearfill' of a group that begins or ends with a missing value is not supported in Sagebrush: MATLAB's page "
                   "doesn't say how it is filled.")
    return call("fillmissing", x, Char("linear"))


@bi("grouptransform")
def grouptransform_(nargout, A, groupvars, *args):
    """G = grouptransform(T, groupvars, groupbins, method, datavars, Name=Value), [B, BG] = grouptransform(A, groupvars,
    groupbins, method, Name=Value): each group's data normalized, filled or changed by a function"""
    f = "grouptransform"
    pos, opts = parse(f, args, ("IncludedEdge", "ReplaceValues"))
    t = is_table(A)
    bins = pos.pop(0) if pos and is_bins(pos[0]) else None
    if not pos:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(pos) > (2 if t else 1):
        raise _err("grouptransform: too many arguments, or an argument out of place.")
    method = pos[0]
    if not is_function(method):
        method = _text(method).lower() if _istext(method) and _text(method) else ""
        if method not in TRANSFORMS and method not in FILLS:
            raise _err("grouptransform: the method must be a function handle or one of %s." % ", ".join(tuple(TRANSFORMS) + FILLS))
    replace = opts.get("ReplaceValues", True)
    if not t:
        vs, one = vectors(f, groupvars)
        keys, _ = binned(f, vs, [""] * len(vs), bins, opts)
        size = _dims(vs[0])[0]
        data(f, A, size)
        groups = in_groups(f, keys, size).members()

        def values():
            new = [transformed(f, method, column(A, j), groups) for j in range(_dims(A)[1])]
            return _m.hcat(([] if replace else [A]) + new) if new else _m.cp(A)
        return results(nargout, values, lambda: together([k.value(k.code.tolist()) for k in keys], one and len(keys) == 1))
    but, vs, names = group_columns(f, A, groupvars)
    keys, is_bin = binned(f, vs, names, bins, opts)
    groups = in_groups(f, keys, A.n).members()
    which = data_columns(f, A, pos[1] if len(pos) > 1 else None, but)

    def table():
        new = []
        for j in which:
            v = one_column(f, A, j) if is_function(method) else A.vars[j]
            r = [transformed(f, method, column(v, i), groups) for i in range(_dims(v)[1])]
            new.append(_m.hcat(r) if len(r) > 1 else r[0] if r else _m.cp(v))
        extra = [k for k, b in zip(keys, is_bin) if b]
        if not replace:
            if is_function(method) or extra:
                raise _err("grouptransform: ReplaceValues=false with a function handle or with bins is not supported in Sagebrush: MATLAB's page "
                           "doesn't give the new variables' names or order.")
            return appended(A, [method + "_" + A.names[j] for j in which], new)
        out = A.copy()
        for j, v in zip(which, new):
            out.vars[j] = v
        return appended(out, [k.name for k in extra], [k.value(k.code.tolist()) for k in extra])
    return results(nargout, table)


# ------------------------------------------------------------------ groupfilter

def kept(f, func, v, groups, size):
    """which rows func keeps: all or none of a group, or those it says"""
    out = np.zeros(size, dtype=bool)
    for g in groups:
        r = _m._fn_arg(func).call(1, [rows(v, g)])
        if _m.class_(r) != "logical" or tuple(_dims(r)) not in ((1, 1), (len(g), 1)):
            raise _err("groupfilter: the function must return a logical scalar, or a logical column with an element for each row of the group.")
        out[g] = _m._arr(r).reshape(-1)
    return out


@bi("groupfilter")
def groupfilter_(nargout, A, groupvars, *args):
    """G = groupfilter(T, groupvars, groupbins, method, datavars, IncludedEdge=side), [B, BG] = groupfilter(A, groupvars,
    groupbins, method, IncludedEdge=side): the rows for which a function of each group's data is true"""
    f = "groupfilter"
    pos, opts = parse(f, args, ("IncludedEdge",))
    t = is_table(A)
    bins = pos.pop(0) if pos and not is_function(pos[0]) else None
    if not pos:
        raise _err("groupfilter: the method, a function handle, is missing.", "MATLAB:minrhs")
    if not is_function(pos[0]) or len(pos) > (2 if t else 1):
        raise _err("groupfilter: the method must be a function handle%s." % (", followed by the data variables at most" if t else " and the last argument before IncludedEdge"))
    if t:
        but, vs, names = group_columns(f, A, groupvars)
        size = A.n
    else:
        vs, one = vectors(f, groupvars)
        names, size = [""] * len(vs), _dims(vs[0])[0]
        data(f, A, size)
    keys, is_bin = binned(f, vs, names, bins, opts)
    groups = in_groups(f, keys, size).members()
    cols = [one_column(f, A, j) for j in data_columns(f, A, pos[1] if len(pos) > 1 else None, but)] if t else \
        [column(A, j) for j in range(_dims(A)[1])]
    if not cols:
        raise _err("groupfilter: there is no data to apply the function to.")
    keep = np.ones(size, dtype=bool)
    for v in cols:
        keep &= kept(f, pos[0], v, groups, size)
    k = np.nonzero(keep)[0].tolist()
    if t:
        extra = [x for x, b in zip(keys, is_bin) if b]
        return results(nargout, lambda: appended(A.select(k, list(range(len(A.vars)))), [x.name for x in extra], [x.value(x.code[k].tolist()) for x in extra]))
    return results(nargout, lambda: rows(A, k), lambda: together([x.value(x.code[k].tolist()) for x in keys], one and len(keys) == 1))


# ------------------------------------------------------------------ pivot

PIVOT = ("Columns", "Rows", "DataVariable", "Method", "ColumnsBinMethod", "RowsBinMethod", "IncludedEdge", "OutputFormat", "IncludeTotals",
         "IncludeMissingGroups", "IncludeEmptyGroups", "RowLabelPlacement")


def word(opts, name, allowed):
    v = opts.get(name)
    if v is None:
        return allowed[0]
    s = (_text(v) or "").lower() if _istext(v) else ""
    if s not in allowed:
        raise _err("pivot: %s must be '%s' or '%s'." % ((name,) + allowed))
    return s


@bi("pivot")
def pivot_(nargout, T, *args):
    """P = pivot(T, Columns=colvars, Rows=rowvars, DataVariable=var, Method=method, ...): one method for each combination of the
    groups in the columns and the rows"""
    f = "pivot"
    if not is_table(T):
        raise _err("pivot: the first input must be a table, not %s." % _m.class_(T))
    pos, opts = parse(f, args, PIVOT)
    if pos:
        raise _err("pivot: after the table come pairs of a name and a value, the names being %s." % ", ".join(PIVOT))
    if "Columns" not in opts and "Rows" not in opts:
        raise _err("pivot: Columns or Rows must be given.")
    if "Columns" not in opts:
        raise _err("pivot: Rows without Columns is not supported in Sagebrush: MATLAB's page doesn't give the name of the variable with the "
                   "results. Use groupsummary.")
    with_missing, with_empty = opts.get("IncludeMissingGroups", True), opts.get("IncludeEmptyGroups", False)
    by_name = word(opts, "RowLabelPlacement", ("variable", "rownames")) == "rownames"
    nested = word(opts, "OutputFormat", ("nested", "flat")) == "nested"
    totals = opts.get("IncludeTotals", False)
    if "IncludedEdge" in opts and "ColumnsBinMethod" not in opts and "RowsBinMethod" not in opts:
        raise _err("pivot: IncludedEdge needs bins.")

    def side(name):
        if name not in opts:
            if name + "BinMethod" in opts:
                raise _err("pivot: %sBinMethod needs %s." % (name, name))
            return []
        _, vs, names = group_columns(f, T, opts[name], name)
        bins = opts.get(name + "BinMethod")
        return binned(f, vs, names, bins, {k: v for k, v in opts.items() if k == "IncludedEdge" and bins is not None})[0]
    ck, rk = side("Columns"), side("Rows")
    C, R = Groups(f, ck, T.n, with_missing, with_empty), Groups(f, rk, T.n, with_missing, with_empty)
    if not rk:
        R.of[:] = 0
    both = (C.of >= 0) & (R.of >= 0)
    if not both.all():
        # (rows without a group on one side: do they still make one on the other, and are they in the totals?)
        if totals or not with_empty and (np.unique(C.of[both]).size < C.n or np.unique(R.of[both]).size < R.n):
            raise _err("pivot: IncludeMissingGroups=false is not supported in Sagebrush with totals, or where a group has no other rows than "
                       "those left out.")
    method, v = pivot_method(f, T, opts)
    label = method if type(method) is str else None
    if totals and (label in (None, "none") or nested and len(ck) > 1 or rk and not by_name):
        raise _err("pivot: IncludeTotals is supported in Sagebrush only for a named method other than 'none', with RowLabelPlacement='rownames' if "
                   "there are Rows, and OutputFormat='flat' if there are several Columns.")
    m = C.n
    of = np.where(both, R.of * m + C.of, -1)
    cells = members(of, R.n * m)
    if totals:
        by_row, by_col = members(np.where(both, R.of, -1), R.n), members(np.where(both, C.of, -1), m)
        every = np.nonzero(both)[0]
    vars = []
    for c in range(m + (1 if totals else 0)):
        gs = [cells[r * m + c] for r in range(R.n)] if c < m else list(by_row)
        if totals and rk:
            gs.append(by_col[c] if c < m else every)
        vars.append(pivot_cells(f, method, v, gs))
    names = [k.labels(c.tolist()) for k, c in zip(ck, C.codes)]
    over = "Overall_%s" % label
    n = R.n + (1 if totals and rk else 0)
    row_names = None
    if rk and by_name:
        row_names = ["_".join(s) for s in zip(*[k.labels(c.tolist()) for k, c in zip(rk, R.codes)])] + ([over] if totals else [])
    elif by_name:
        raise _err("pivot: RowLabelPlacement='rownames' needs Rows.")
    left, left_names = (R.values(), [k.name for k in rk]) if rk and not by_name else ([], [])
    if nested and len(ck) > 1:
        top, inner = nest(names, vars, n)
    else:
        top, inner = ["_".join(s) for s in zip(*names)], vars
    return results(nargout, lambda: a_table(left_names + top + ([over] if totals else []), left + inner, n, row_names))


def nest(names, vars, n):
    """tables in tables: the first grouping variable's groups outside; the columns are in the groups' order"""
    if len(names) == 1:
        return list(names[0]), vars
    top, out, i = [], [], 0
    while i < len(vars):
        j = i
        while j < len(vars) and names[0][j] == names[0][i]:
            j += 1
        top.append(names[0][i])
        out.append(a_table(*nest([s[i:j] for s in names[1:]], vars[i:j], n), n))
        i = j
    return top, out


def pivot_method(f, t, opts):
    """(the method, the column it is for)"""
    v = None
    if "DataVariable" in opts:
        k = chosen(f, t, opts["DataVariable"], "DataVariable")
        if len(k) != 1:
            raise _err("pivot: DataVariable must name one variable.")
        v = one_column(f, t, data_columns(f, t, k_sub(k), ())[0])
    m = opts.get("Method")
    if m is None:
        number = v is not None and _m._isnumlike(v) and _m.class_(v) not in ("logical", "char")
        m = "sum" if number else "count"
    elif not is_function(m):
        m = (_text(m) or "").lower() if _istext(m) else ""
    if m == "percentage":
        raise _err("pivot: the method 'percentage' is not supported in Sagebrush: MATLAB's page doesn't say of what total.")
    if not is_function(m) and m not in METHODS + ("count", "none"):
        raise _err("pivot: the method must be a function handle, 'count', 'none' or one of %s." % ", ".join(METHODS))
    if v is None and m != "count":
        raise _err("pivot: this method needs a DataVariable.")
    if v is not None and m == "count":
        if (_m._isnumlike(v) or type(v) in (Str, StrArr) or is_cellstr(v) or isinstance(v, ValueObj)) and missing(v).any():
            raise _err("pivot: 'count' of a DataVariable with missing values is not supported in Sagebrush: MATLAB's page doesn't say whether they count.")
    return m, v


def k_sub(k):
    return col([j + 1 for j in k])


def pivot_cells(f, method, v, groups):
    if is_function(method):
        r = handled(f, method, [v], groups)
        if _dims(r)[1] != 1:
            raise _err("pivot: a function that returns several columns is not supported in Sagebrush.")
        return r
    if method == "count":
        return col([len(g) for g in groups])
    if method == "none":
        if any(len(g) != 1 for g in groups):
            raise _err("pivot: the method 'none' is supported in Sagebrush only where each combination of groups has exactly one row.")
        return rows(v, [int(g[0]) for g in groups])
    return summary(f, method, v, groups)
