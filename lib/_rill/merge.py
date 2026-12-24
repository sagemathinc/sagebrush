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

Refused: other classes than data.frame, no key columns with no rows (R gives a matrix), a key column given twice, a
column without a name, a factor with NA as a level as a key."""

import collections
import contextlib
import itertools

from . import collate, mem
from .dates import text_of
from .dfbind import _Column
from .dfops import CARRIED
from .eval import NotSupported, RError, force_arg, method_call, plain_error
from .factors import is_factor, labels_of, levels_of
from .frames import (_auto_rows, _column_ok, _flag, _is_date_column, _is_time_column, _take, class_last, is_df, make_df,
                     make_unique, nrow_of, unique_bytes)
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
    return v


# ---------------------------------------------------------------- the arguments

def _not_unique(bad):
    # (test_87.R edge3-163 to edge3-169)
    return plain_error("'by' must specify %s" % ("a uniquely valid column" if bad == 1 else "uniquely valid columns"))


def _by(by, names):
    """The positions of the columns by names, _ROWS for the row names (test_12.R merge-error-by*, merge-by-flags).
    Nothing as long as by is built before by is known to be no longer than names."""
    if by is NULL:
        return []
    if isinstance(by, RList) and not by.attrs or \
            isinstance(by, RVector) and by.type in ("complex", "raw") and not by.attrs:
        # (an empty one too: test_89.R by-empty-of-a-wrong-type)
        raise plain_error("'by' must specify one or more columns as numbers, names or logical")
    if not isinstance(by, RVector) or by.attrs and set(by.attrs) != {"names"}:
        raise NotSupported("merge(by =) of this kind")
    data = by.data
    if not len(data) and by.type != "logical":
        return []
    if by.type == "character":
        # ("it must correspond uniquely to a named column in the input", ?merge; "row.names" is the row names' and such
        # a column's: by-row-names-beside-such-a-column)
        times = collections.Counter(names)
        times["row.names"] += 1
        bad = sum(1 for s in data if times.get(s) != 1)
        if bad:
            raise _not_unique(bad)
    elif by.type == "logical":
        if len(data) != len(names):
            raise plain_error("'by' must match number of columns")
        bad = sum(1 for e in data if e is None)
        if bad:
            raise _not_unique(bad)
    elif by.type in _NUMBERS:
        if any(e is not None and (e < 0 or e > len(names)) for e in data):
            raise plain_error("'by' must match numbers of columns")
        if any(e is None or e != e for e in data):
            # (by-missing-number)
            raise plain_error("missing value where TRUE/FALSE needed")
        if any(e != int(e) for e in data):
            raise NotSupported("merge(by =) with a number that isn't whole")
    else:
        raise NotSupported("merge(by =) of this kind")
    # (more than the columns and the row names: one of them twice)
    if len(data) <= len(names) + 1:
        if by.type == "character":
            at = {s: j for j, s in enumerate(names)}
            out = [at.get(s, _ROWS) for s in data]
        elif by.type == "logical":
            out = [j for j, e in enumerate(data) if e]
        else:
            out = [int(e) - 1 for e in data]
        if len(set(out)) == len(out):
            return out
    raise NotSupported("merge() by a column given twice")


def _suffixes(v):
    if v is None:
        return ".x", ".y"
    if not isinstance(v, RVector) or v.type != "character" or len(v.data) != 2 or None in v.data:
        raise NotSupported("merge(suffixes =) other than two strings")
    return tuple(v.data)


def _names(keys, rest_x, rest_y, suffixes, no_dups, unique=True):
    """The names of the columns of x and of y that aren't keys: those they share with a suffix each; with none shared,
    y's repeated ones numbered (unique; not without keys); then, with no.dups, the first column of y named as a key
    with y's suffix (?merge; test_12.R merge-by-xy; test_89.R repeated-names-in-y, suffixed-name-is-a-key)."""
    shared = set(rest_x) & set(rest_y)
    if shared:
        rest_x = [s + suffixes[0] if s in shared else s for s in rest_x]
        rest_y = [s + suffixes[1] if s in shared else s for s in rest_y]
    elif unique:
        rest_y = make_unique(rest_y)
    if no_dups:
        # (the first of that name alone: suffixed-name-is-a-key)
        first = {s: j for j, s in reversed(list(enumerate(rest_y)))}
        rest_y = list(rest_y)
        for j in {first[k] for k in keys if k in first}:
            rest_y[j] += suffixes[1]
    return rest_x, rest_y


# (what merge() holds for each column of x and of y beside its values: its positions, its name in the sets of names, its
# vectors.  240 bytes, measured with 5,000 key columns a side: test/rill.test.ts, merge() holds no more than it reserves)
_PLAN_BYTES = 512


def _new_names(keys, rest_x, rest_y, suffixes, no_dups):
    """A reservation for the text of the names that _names() makes, counted before one is made."""
    shared, lengths = set(rest_x) & set(rest_y), {len(k) for k in keys} if no_dups else ()
    n, total, last = 0, 0, len(suffixes[1])
    for s in rest_x:
        if s in shared:
            n, total = n + 1, total + len(s) + len(suffixes[0])
    for s in rest_y:
        size = len(s)
        if s in shared:
            size += last
            n, total = n + 1, total + size
        # (one as long as a key may be that key's name, and get the suffix once more)
        if size in lengths:
            n, total = n + 1, total + size + last
    numbered = 0
    if not shared and len(set(rest_y)) < len(rest_y):
        longest = max(map(len, rest_y))
        # (a numbered name can be a key's too)
        numbered = unique_bytes(len(rest_y), longest) + (4 * (longest + last + 8) * len(rest_y) if no_dups else 0)
    wide = 1 if all(s.isascii() for s in itertools.chain(rest_x, rest_y, suffixes)) else 4
    return mem.reserve(0, "character", (2 * n, "character"), extra_bytes=wide * total + numbered)


# (the copies of a repeated name's text that the warning makes: quoted, joined, in the message and in the condition)
_WARNING_COPIES = 6


def _warn_repeated(sess, names):
    """R's warning about names given again: each one after its first is listed, v, v for a name given three times
    (repeated-names-warning-*)."""
    seen, twice = set(), []
    for s in names:
        if s in seen:
            twice.append(s)
        seen.add(s)
    if not twice:
        return
    # (the quotes make every text 2 bytes a character at least)
    wide = 2 if all(s.isascii() for s in twice) else 4
    with mem.reserve(0, "character", (2 * len(twice), "character"),
                     extra_bytes=_WARNING_COPIES * wide * sum(len(s) + 4 for s in twice)):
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
        if not isinstance(inc, RVector) or set(inc.attrs or ()) - {"names"}:
            raise NotSupported("merge(incomparables =) of this kind")
        # (as the type of x's key, where match() takes the type both have together: 2.7 is 2 for whole numbers in x and
        # doubles in y, but not the other way round, incomparables-of-another-type)
        if p.type == "logical" and t == "integer" and inc.type == "double" and \
                any(e is not None and e == e and not e.is_integer() for e in inc.data):
            # (R excludes FALSE too then: incomparables-a-fraction-beside-a-logical-key)
            raise NotSupported("merge(incomparables =) of a fraction beside logical and integer keys")
        bad = _incomparable_keys(inc, p.type)
        out = [_key(e, p.type) in bad for e in p.data]
        if len(bad) > 1:
            # (R 4.5.3 still matches some of them, by their order: 5 for c(1L, 5L) on both sides, none for c(5L, 1L);
            # refused as in match())
            there = set(keys[1])
            if any(o and k in there for o, k in zip(out, keys[0])):
                raise NotSupported("merge() of a value among two or more incomparables")
        keys[0] = [None if o else k for o, k in zip(out, keys[0])]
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


def _joined_texts(parts):
    """A reservation for the rows' joined texts, their characters counted in the parts' texts."""
    lists = [side[0] for p in parts for side in p]
    wide = 1 if all(s.isascii() for v in lists for s in v) else 4
    return mem.reserve(0, "character", extra_bytes=wide * sum(len(s) + 1 for v in lists for s in v))


def _several_keys(parts):
    """The rows' joined texts, x's and y's; refused where a text of both stands for different values."""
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


def _of_x(c, rows):
    """x's column c, no key, at rows, None for a row that only y has: a missing value there, and in a factor with NA
    among its levels that level, as its own missing values become then (y's stay missing values:
    test_89.R factor-with-an-na-level)."""
    out = _take(c, rows)
    if is_factor(c) and None in rows and None in levels_of(c):
        code = list(levels_of(c)).index(None) + 1
        out = RVector(out.type, [code if e is None else e for e in out.data], out.attrs)
    return out


def _same_named(columns, names, rows):
    """Refuses a column of x whose name an earlier one has, before rows that only y has are added, unless it keeps its
    type: R's added rows go by the names, and the later column gets the earlier one's type (a 2 beside "p" becomes
    "2"; same-names-of-two-types).  rows: x's in the result; with none a wider type isn't kept either (-without-rows,
    -no-row-kept)."""
    first = {}
    for c, s in zip(columns, names):
        d = first.setdefault(s, c)
        if d is not c and (set(c.attrs or ()) | set(d.attrs or ())) - {"names"} or d.type != c.type and \
                not (rows and d.type in _NUMBERS and c.type in _NUMBERS and _NUMBERS.index(d.type) < _NUMBERS.index(c.type)):
            raise NotSupported("merge() adding rows below two columns of one name and of different types")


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


def _all_named(*names):
    # (R calls a column of the result left without a name Var.1, Var.2, ...: empty-name-left)
    if any("" in s for s in names):
        raise NotSupported("merge() of a data frame with an empty column name")


def _cross(x, y, suffixes):
    """Every row of x beside every row of y, x's running fastest (test_12.R merge-cross)."""
    nx, ny = nrow_of(x), nrow_of(y)
    if not nx or not ny:
        raise NotSupported("merge() without key columns of a data frame without rows")
    n = nx * ny
    with _new_names((), x.attrs["names"].data, y.attrs["names"].data, suffixes, False), _reservation(n, x, y, 0):
        nms = _names((), x.attrs["names"].data, y.attrs["names"].data, suffixes, False, unique=False)
        _all_named(*nms)
        xi, yi = list(range(nx)) * ny, [j for j in range(ny) for _ in range(nx)]
        cols = [_take(c, xi) for c in x.data] + [_take(c, yi) for c in y.data]
        # (the class before the row names, as without sort: test_86.R holdc-99)
        return make_df(cols, [*nms[0], *nms[1]], _auto_rows(n))


def merge(sess, call, args):
    given = dict(args)
    x, y = _frame(given["x"]), _frame(force_arg(sess, given["y"]))
    nx, ny = x.attrs["names"].data, y.attrs["names"].data
    if None in nx or None in ny:
        raise NotSupported("merge() of a data frame with a missing column name")
    with mem.reserve(len(nx) + len(ny), "list", extra_bytes=_PLAN_BYTES * (len(nx) + len(ny))):
        merged = _merged(sess, call, given, x, y, list(nx), list(ny))
        # (invisible(TRUE) as sort = doesn't hide it)
        sess.visible = True
        return merged


def _merged(sess, call, given, x, y, nx, ny):
    # (each argument is evaluated where it is read, once, in R's order; without key columns only by and suffixes, and
    # suffixes only for names that both frames have: merge-reads-*)
    def read(name, default=None):
        return force_arg(sess, given[name]) if name in given else default

    def flag(name, default):
        return _flag(read(name), "merge(%s =)" % name) if name in given else default

    def suffixes_for(xs, ys):
        return _suffixes(None if set(xs).isdisjoint(ys) else read("suffixes"))

    def both():
        common = set(ny)
        return read("by") if "by" in given else RVector("character", [s for s in dict.fromkeys(nx) if s in common])

    # (by.x first, as its error shows: by-x-checked-first-*)
    by = both() if "by.x" not in given else None
    bx = _by(read("by.x", by), nx)
    if by is None and "by.y" not in given:
        by = both()
    by_ = _by(read("by.y", by), ny)
    if len(bx) != len(by_):
        err = RError("'by.x' and 'by.y' specify different numbers of columns", method_call(call, "merge.data.frame"))
        err.frames = ["merge", "merge.data.frame"]
        raise err
    if not bx:
        return _cross(x, y, suffixes_for(nx, ny))
    inc = read("incomparables", NULL)
    if inc is not NULL and len(bx) > 1:
        # (FALSE too: incomparables-false-several-keys)
        err = RError("'incomparables' is supported only for merging on a single column",
                     method_call(call, "merge.data.frame"))
        err.frames = ["merge", "merge.data.frame"]
        raise err
    if isinstance(inc, RVector) and inc.type == "logical" and list(inc.data) == [False]:
        # ("For historical reasons, FALSE is equivalent to NULL", ?match)
        inc = NULL

    all_x = flag("all.x", None)
    every = flag("all", False) if all_x is None or "all.y" not in given else False
    if all_x is None:
        all_x = every
    all_y = flag("all.y", every)
    if any(j != _ROWS and is_factor(f.data[j]) and None in levels_of(f.data[j])
           for f, at in ((x, bx), (y, by_)) for j in at):
        raise NotSupported("merge() by a factor that has NA as a level")
    keys = [_ROW_NAMES if j == _ROWS else nx[j] for j in bx]
    left, right = ([j for j in range(len(names)) if j not in at] for names, at in ((nx, set(bx)), (ny, set(by_))))
    rest = [nx[j] for j in left], [ny[j] for j in right]
    suffixes = suffixes_for(*rest)
    no_dups = flag("no.dups", True)
    sort = flag("sort", True)
    with _new_names(keys, *rest, suffixes, no_dups):
        named = _names(keys, *rest, suffixes, no_dups)
        _all_named(*(rest if _ROWS in bx or _ROWS in by_ else named), keys)
        return _joined(sess, x, y, bx, by_, inc, all_x, all_y, sort, keys, left, right, named)


def _joined(sess, x, y, bx, by_, inc, all_x, all_y, sort, keys, left, right, named):
    """merge()'s rows and columns, its arguments read: keys at bx and by_, the other columns at left and right."""
    m, n = nrow_of(x), nrow_of(y)
    # (the matching's peak: each key column's text and value, the joined texts (their characters: _joined_texts), the
    # codes, positions and partners, and incomparables' values)
    extra = sum(mem.text_extra(f.data[j]) for f, at in ((x, bx), (y, by_)) for j in at if j != _ROWS)
    with mem.reserve((m + n) * len(bx), "character", ((m + n) * len(bx), "character"), (m + n, "character"),
                     (6 * (m + n), "integer"), (2 * len(inc.data) if isinstance(inc, RVector) else 0, "character"),
                     extra_bytes=2 * extra), contextlib.ExitStack() as held:
        xs, ys = [_column(x, j) for j in bx], [_column(y, j) for j in by_]
        if len(bx) > 1:
            parts = [_texts(a, b) for a, b in zip(xs, ys)]
            held.enter_context(_joined_texts(parts))
            kx, ky = _several_keys(parts)
        else:
            kx, ky = _one_key(xs[0], ys[0], None if inc is NULL else inc)
        matched, partners, alone_x, alone_y = _matched(kx, ky)
        alone_x, alone_y = alone_x if all_x else [], alone_y if all_y else []
        rows = sum(len(partners[kx[i]]) for i in matched) + len(alone_x) + len(alone_y)
        with _reservation(rows, x, y, len(bx)):
            xi = [i for i in matched for _ in partners[kx[i]]] + alone_x
            yi = [j for i in matched for j in partners[kx[i]]] + [None] * len(alone_x) + alone_y
            cols = [_take(c, xi) for c in xs]
            if alone_y:
                _same_named([*xs, *(x.data[j] for j in left)], [*keys, *named[0]], len(xi))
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
            cols += [_of_x(x.data[j], xi) for j in left] + [_take(y.data[j], yi) for j in right]
            names = [*keys, *named[0], *named[1]]
            _warn_repeated(sess, names)
            out = make_df(cols, names, _auto_rows(rows))
            return class_last(out) if sort else out  # (test_86.R holdc-99, holdc-100)


ENTRIES = {"merge": merge}
