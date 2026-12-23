"""merge() of two data frames, in rill-more: imported at its first call.  What it returns and refuses is R 4.5.3's as
black-box output shows it (rill-tests/df/test_12.R, test_76.R, test_84.R) and as the help page (?merge) says.

- Keys.  One key column is matched as match() matches it (?merge); several are matched as one text per row, their
  as.character() texts joined by a carriage return.  Where that text would match rows whose values differ (0.1 + 0.2
  and 0.3, NA and "NA", a return inside a string) merge() is refused.
- Rows.  Matched rows go by their key's first appearance in x, for each row of x its rows of y; then x's unmatched
  rows (all.x), then y's (all.y).  Rows of one key, and the unmatched rows, keep their own order: ?merge promises
  none, and R 4.5.3's differs from 9 rows on (design/rill.md section 14).  sort = TRUE then sorts stably: by the
  result's key columns when unmatched rows were added, else by what was matched (a factor's labels, several keys'
  joined text).
- Columns.  The keys from x (y's unmatched ones added as rbind() adds rows), the rest of x, the rest of y.

Refused: other classes than data.frame, no key columns with no rows (R gives a matrix), a key column given twice."""

import itertools

from . import collate, mem
from .dates import text_of
from .dfbind import _Column
from .dfops import CARRIED
from .eval import NotSupported, RError, method_call, plain_error
from .factors import is_factor, labels_of, levels_of
from .frames import (_auto_rows, _column_ok, _flag, _is_date_column, _is_time_column, _take, class_last, is_df, make_df,
                     nrow_of)
from .values import NULL, RList, RVector
from .vecops import _both_labels, _common, _incomparable_keys, _key

# (the position that stands for the row names among a frame's columns, and the name of their column in the result:
# "the name "row.names" or the number 0 specifies the row names", "an extra character column called Row.names", ?merge)
_ROWS = -1
_ROW_NAMES = "Row.names"
_NUMBERS = ("logical", "integer", "double")


def _frame(v):
    if not (isinstance(v, RList) and is_df(v)) or list(v.attrs["class"].data) != ["data.frame"]:
        raise NotSupported("merge() of anything but two plain data frames")
    if set(v.attrs) - {"names", "class", "row.names", *CARRIED}:
        raise NotSupported("merge() of a data frame with other attributes")
    if any(not _column_ok(c) and not _is_time_column(c) for c in v.data):
        raise NotSupported("merge() of a data frame with a column of this kind")
    if any(is_factor(c) and None in levels_of(c) for c in v.data):
        raise NotSupported("merge() of a data frame whose factors have NA as a level")
    return v


# ---------------------------------------------------------------- the arguments

def _not_unique(bad):
    # (test_87.R edge3-163 to edge3-169)
    return plain_error("'by' must specify %s" % ("a uniquely valid column" if bad == 1 else "uniquely valid columns"))


def _by(by, names):
    """The positions of the columns by names, _ROWS for the row names (test_12.R merge-error-by*, merge-by-flags)."""
    if by is NULL:
        return []
    if isinstance(by, RList) and not by.attrs:
        raise plain_error("'by' must specify one or more columns as numbers, names or logical")
    if not isinstance(by, RVector) or by.attrs and set(by.attrs) != {"names"}:
        raise NotSupported("merge(by =) of this kind")
    data = list(by.data)
    if not data and by.type != "logical":
        return []
    if by.type == "character":
        if "row.names" in data and "row.names" in names:
            raise NotSupported('merge() by "row.names" with a column of that name')
        # ("it must correspond uniquely to a named column in the input", ?merge)
        bad = sum(1 for s in data if s != "row.names" and names.count(s) != 1)
        if bad:
            raise _not_unique(bad)
        out = [_ROWS if s == "row.names" else names.index(s) for s in data]
    elif by.type == "logical":
        if len(data) != len(names):
            raise plain_error("'by' must match number of columns")
        if None in data:
            raise _not_unique(data.count(None))
        out = [j for j, e in enumerate(data) if e]
    elif by.type in _NUMBERS:
        if any(e is None or e != e for e in data):
            raise NotSupported("merge(by =) with a missing number")
        if any(e < 0 or e > len(names) for e in data):
            raise plain_error("'by' must match numbers of columns")
        if any(e != int(e) for e in data):
            raise NotSupported("merge(by =) with a number that isn't whole")
        out = [int(e) - 1 for e in data]
    else:
        raise NotSupported("merge(by =) of this kind")
    if len(set(out)) != len(out):
        raise NotSupported("merge() by a column given twice")
    return out


def _suffixes(v):
    if v is None:
        return ".x", ".y"
    if not isinstance(v, RVector) or v.type != "character" or len(v.data) != 2 or None in v.data:
        raise NotSupported("merge(suffixes =) other than two strings")
    return tuple(v.data)


def _names(keys, rest_x, rest_y, suffixes, no_dups):
    """The names of the columns of x and of y that aren't keys: those they share with a suffix each, and with no.dups a
    column of y named as a key with y's (?merge; test_12.R merge-by-xy)."""
    shared, taken = set(rest_x) & set(rest_y), set(keys) if no_dups else ()
    return ([s + suffixes[0] if s in shared else s for s in rest_x],
            [s + suffixes[1] if s in shared or s in taken else s for s in rest_y])


# (what merge() holds for each column of x and of y beside its values: its positions, its name in the sets of names, its
# vectors.  240 bytes, measured with 5,000 key columns a side: test/rill.test.ts, merge() holds no more than it reserves)
_PLAN_BYTES = 512


def _new_names(keys, rest_x, rest_y, suffixes, no_dups):
    """A reservation for the text of the names that _names() gives a suffix, 4 bytes a character at most."""
    twice = {*rest_x, *(keys if no_dups else ())}
    n, chars = 0, 0
    for s in rest_y:
        if s in twice:
            n, chars = n + 1, chars + 2 * len(s) + len(suffixes[0]) + len(suffixes[1])
    return mem.reserve(0, "character", (2 * n, "character"), extra_bytes=4 * chars)


def _warn_repeated(sess, names):
    """R's warning about names given again: each one after its first is listed, v, v for a name given three times
    (repeated-names-warning-*)."""
    seen, twice = set(), []
    for s in names:
        if s in seen:
            twice.append(s)
        seen.add(s)
    if twice:
        quoted = ", ".join("\u2018%s\u2019" % s for s in twice)
        sess.warn("column name%s %s duplicated in the result" % (("s", quoted + " are") if len(twice) > 1 else
                                                                 ("", quoted + " is")), None, caller=False)


# ---------------------------------------------------------------- matching

def _column(df, j):
    if j == _ROWS:
        return RVector("character", [str(r) for r in df.attrs["row.names"].data])
    c = df.data[j]
    if c.attrs and "names" in c.attrs:
        c = RVector(c.type, c.data, {k: a for k, a in c.attrs.items() if k != "names"} or None)
    return c


def _one_key(a, b, inc):
    """What the rows of x and of y are matched by with one key column, None for a value that can't be matched."""
    if any(_is_time_column(c) and not _is_date_column(c) for c in (a, b)):
        raise NotSupported("merge() by a time difference")
    p, q = _both_labels(a, b)
    t, ps, qs = _common(p, q)
    keys = [[_key(e, t) for e in v] for v in (ps, qs)]
    for v, ks in zip((p, q), keys):
        # (match("0.3", c(0.1 + 0.2, 0.3)) finds the first alone: which row of the other R takes then isn't fitted)
        if t == "character" and v.type == "double" and len({_key(e, v.type) for e in v.data}) != len(set(ks)):
            raise NotSupported("merge() of strings and numbers that have the same text")
    if inc is not None:
        if not isinstance(inc, RVector) or inc.attrs or len(inc.data) != 1:
            raise NotSupported("merge(incomparables =) other than one value")
        bad = _incomparable_keys(inc, t)
        keys = [[None if k in bad else k for k in ks] for ks in keys]
    return keys


def _texts(a, b):
    """Two key columns, among several, as (texts, values) each: as.character() of the type they have together (TRUE
    beside 1 is "1", test_12.R merge-composite-logical-number), NA as "NA", and the values those texts stand for."""
    if _is_date_column(a) and _is_date_column(b):
        # (two Dates match by their day alone, with one key too: test_84.R hold2-78, several-keys-dates-by-day)
        both = [text_of(c) for c in (a, b)]
        return [(["NA" if s is None else s for s in v], v) for v in both]
    if _is_time_column(a) or _is_time_column(b):
        raise NotSupported("merge() by several columns, one a time difference or a date beside another kind")
    a, b = (RVector("character", labels_of(c)) if is_factor(c) else c for c in (a, b))
    if (a.type == "character") != (b.type == "character"):
        raise NotSupported("merge() by several columns, one with strings in one data frame and numbers in the other")
    from .base import coerce_elt
    t, *both = _common(a, b)
    return [(["NA" if e is None else coerce_elt(e, t, "character") for e in v], [_key(e, t) for e in v]) for v in both]


def _several_keys(xs, ys):
    """The rows' joined texts, x's and y's; refused where a text of both stands for different values."""
    parts = [_texts(a, b) for a, b in zip(xs, ys)]
    keys, values = [], []
    for side in (0, 1):
        # (the return: test_12.R merge-composite-cr, where "a\rb", "c" matches "a", "b\rc"; no space: a "a", "b c" isn't
        # an "a b", "c", several-keys-separator)
        keys.append(["\r".join(row) for row in zip(*(p[side][0] for p in parts))])
        values.append(zip(*(p[side][1] for p in parts)))
    shared, first = set(keys[0]) & set(keys[1]), {}
    for k, v in itertools.chain(zip(keys[0], values[0]), zip(keys[1], values[1])):
        if k in shared and first.setdefault(k, v) != v:
            raise NotSupported("merge() by several columns whose values differ and have the same text")
    return keys


def _matched(kx, ky):
    """(the matched rows of x in order, their partners in y by key, x's rows without a match, y's)."""
    there = set(ky)
    there.discard(None)
    code = {}
    for k in kx:
        if k in there and k not in code:
            code[k] = len(code) + 1
    cx, cy = [code.get(k, 0) for k in kx], [code.get(k, 0) for k in ky]
    ox, oy = (sorted(range(len(c)), key=c.__getitem__) for c in (cx, cy))
    partners = {}
    for j in oy:
        if cy[j]:
            partners.setdefault(ky[j], []).append(j)
    return [i for i in ox if cx[i]], partners, [i for i in ox if not cx[i]], [j for j in oy if not cy[j]]


# ---------------------------------------------------------------- the result

def _ranks(v):
    """Each element's place among v's distinct values: strings by R's collation, a factor by its codes, NA and NaN
    last and alike (test_12.R merge-na-nan-joins, merge-composite-na-nan-next-key)."""
    values = {e for e in v.data if e is not None and e == e}
    if v.type == "character":
        with collate.Sorting(lambda extra: mem.reserve(0, "character", (2 * len(values), "integer"), extra_bytes=extra),
                             values) as key:
            place = {}
            for _, same in itertools.groupby(sorted(((key(s), s) for s in values), key=lambda p: p[0]), lambda p: p[0]):
                n = len(place)
                place.update((s, n) for _, s in same)
    else:
        place = {e: k for k, e in enumerate(sorted(values))}
    return [place.get(e, len(place)) for e in v.data]


def _bound_rows(sess, a, b):
    """y's unmatched keys b below the keys a, as rbind() puts them (the first with rows gives the type and class)."""
    if not len(a.data):
        return b
    if is_factor(a) and not is_factor(b) and b.type != "character":
        raise NotSupported("merge() adding values that aren't strings to a factor")
    col = _Column(a, [b], len(a.data) + len(b.data))
    col.put(sess, 0, a)
    col.put(sess, len(a.data), b)
    return col.result()


def _reservation(rows, x, y, keys):
    """The result's cells in their widest storage, twice for the keys (put together, then sorted), its row names, and
    4 integers a row (its row of x and of y, its place in the order, its row name) and one a key (_ranks)."""
    columns = len(x.data) + len(y.data)
    levels = sum(len(levels_of(c)) for c in (*x.data, *y.data) if is_factor(c))
    return mem.reserve(rows * columns, "character", (rows * 2 * keys, "character"), (rows * (4 + keys), "integer"),
                       (levels, "character"), (2 * columns, "character"))


def _cross(x, y, suffixes):
    """Every row of x beside every row of y, x's running fastest (test_12.R merge-cross)."""
    nx, ny = nrow_of(x), nrow_of(y)
    if not nx or not ny:
        raise NotSupported("merge() without key columns of a data frame without rows")
    n = nx * ny
    with _new_names((), x.attrs["names"].data, y.attrs["names"].data, suffixes, False), _reservation(n, x, y, 0):
        nms = _names((), x.attrs["names"].data, y.attrs["names"].data, suffixes, False)
        xi, yi = list(range(nx)) * ny, [j for j in range(ny) for _ in range(nx)]
        cols = [_take(c, xi) for c in x.data] + [_take(c, yi) for c in y.data]
        # (the class before the row names, as without sort: test_86.R holdc-99)
        return make_df(cols, nms[0] + nms[1], _auto_rows(n))


def merge(sess, call, args):
    given = dict(args)
    x, y = _frame(given["x"]), _frame(given["y"])
    nx, ny = list(x.attrs["names"].data), list(y.attrs["names"].data)
    if None in nx or None in ny:
        raise NotSupported("merge() of a data frame with a missing column name")
    with mem.reserve(len(nx) + len(ny), "list", extra_bytes=_PLAN_BYTES * (len(nx) + len(ny))):
        return _merged(sess, call, given, x, y, nx, ny)


def _merged(sess, call, given, x, y, nx, ny):
    by = given.get("by")
    if by is None:
        common = set(ny)
        by = RVector("character", [s for s in dict.fromkeys(nx) if s in common])
    # (by.x first, as its error shows: by-x-checked-first-*)
    bx, by_ = _by(given.get("by.x", by), nx), _by(given.get("by.y", by), ny)
    if len(bx) != len(by_):
        err = RError("'by.x' and 'by.y' specify different numbers of columns", method_call(call, "merge.data.frame"))
        err.frames = ["merge", "merge.data.frame"]
        raise err
    every = _flag(given["all"], "merge(all =)") if "all" in given else False
    all_x, all_y = (_flag(given[k], "merge(%s =)" % k) if k in given else every for k in ("all.x", "all.y"))
    sort = _flag(given["sort"], "merge(sort =)") if "sort" in given else True
    no_dups = _flag(given["no.dups"], "merge(no.dups =)") if "no.dups" in given else True
    suffixes = _suffixes(given.get("suffixes"))
    if not bx:
        return _cross(x, y, suffixes)
    inc = given.get("incomparables", NULL)
    if inc is not NULL and len(bx) > 1:
        # (FALSE too: incomparables-false-several-keys)
        err = RError("'incomparables' is supported only for merging on a single column",
                     method_call(call, "merge.data.frame"))
        err.frames = ["merge", "merge.data.frame"]
        raise err
    if isinstance(inc, RVector) and inc.type == "logical" and list(inc.data) == [False]:
        # ("For historical reasons, FALSE is equivalent to NULL", ?match)
        inc = NULL

    keys = [_ROW_NAMES if j == _ROWS else nx[j] for j in bx]
    left, right = ([j for j in range(len(names)) if j not in at] for names, at in ((nx, set(bx)), (ny, set(by_))))
    rest = [nx[j] for j in left], [ny[j] for j in right]
    if set(keys) & set(rest[0]) or _ROWS in bx and _ROW_NAMES in rest[1]:
        raise NotSupported("merge() of a data frame with another column named as a key")
    with _new_names(keys, *rest, suffixes, no_dups):
        return _joined(sess, x, y, bx, by_, inc, all_x, all_y, sort, keys, left, right,
                       _names(keys, *rest, suffixes, no_dups))


def _joined(sess, x, y, bx, by_, inc, all_x, all_y, sort, keys, left, right, named):
    """merge()'s rows and columns, its arguments read: keys at bx and by_, the other columns at left and right."""
    m, n = nrow_of(x), nrow_of(y)
    # (the matching's peak: each key column's text and value, the joined texts, the codes, positions and partners)
    texts = sum(sum(len(s) for s in c.data if s is not None) for f, at in ((x, bx), (y, by_))
                for c in (f.data[j] for j in at if j != _ROWS) if c.type == "character") if len(bx) > 1 else 0
    extra = sum(mem.text_extra(f.data[j]) for f, at in ((x, bx), (y, by_)) for j in at if j != _ROWS)
    with mem.reserve((m + n) * len(bx), "character", ((m + n) * len(bx), "character"), (m + n, "character"),
                     (6 * (m + n), "integer"), extra_bytes=2 * (texts + extra)):
        xs, ys = [_column(x, j) for j in bx], [_column(y, j) for j in by_]
        kx, ky = _several_keys(xs, ys) if len(bx) > 1 else _one_key(xs[0], ys[0], None if inc is NULL else inc)
        matched, partners, alone_x, alone_y = _matched(kx, ky)
        alone_x, alone_y = alone_x if all_x else [], alone_y if all_y else []
        rows = sum(len(partners[kx[i]]) for i in matched) + len(alone_x) + len(alone_y)
        with _reservation(rows, x, y, len(bx)):
            xi = [i for i in matched for _ in partners[kx[i]]] + alone_x
            yi = [j for i in matched for j in partners[kx[i]]] + [None] * len(alone_x) + alone_y
            cols = [_take(c, xi) for c in xs]
            if alone_y:
                cols = [_bound_rows(sess, c, _take(d, alone_y)) for c, d in zip(cols, ys)]
            order = range(rows)
            if sort:
                # (test_12.R merge-composite-outer-*, test_76.R merge-1: with unmatched rows by the columns, else by the
                # labels or the joined text)
                if alone_x or alone_y:
                    by_what = cols
                elif len(bx) > 1:
                    by_what = [RVector("character", [kx[i] for i in xi])]
                else:
                    by_what = [RVector("character", labels_of(cols[0])) if is_factor(cols[0]) else cols[0]]
                order = list(order)
                for v in reversed(by_what):
                    order.sort(key=_ranks(v).__getitem__)
                cols = [_take(c, order) for c in cols]
            xi += [None] * len(alone_y)
            xi, yi = [xi[k] for k in order], [yi[k] for k in order]
            cols += [_take(x.data[j], xi) for j in left] + [_take(y.data[j], yi) for j in right]
            names = [*keys, *named[0], *named[1]]
            _warn_repeated(sess, names)
            out = make_df(cols, names, _auto_rows(rows))
            return class_last(out) if sort else out  # (test_86.R holdc-99, holdc-100)


ENTRIES = {"merge": merge}
